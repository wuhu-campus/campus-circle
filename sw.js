/* 校园圈 Service Worker：仅缓存静态资源，API/上传/WebSocket 始终走网络
 *
 * 2027-01-02「开源节流」提速改造：
 *  - 【开源】静态资源（JS/CSS/校徽/图标）改由 jsDelivr CDN 提供
 *    https://cdn.jsdelivr.net/gh/wuhu-campus/campus-circle@rel-xxx/<路径>（按发版标签固定版本，内容不变、无需 purge）
 *    github.io 跨境 HTTP/1.1 实测一个 200KB 的 CSS 要 15 秒以上（还常被截断），
 *    同机 jsDelivr 1.5 秒拉完（HTTP/2 + brotli + 边缘节点 + CORS）。
 *    index.html 本体仍在 github.io（jsDelivr 给 html 返回 text/plain），
 *    所以浏览器发起的所有 CDN 请求都由这里托管：Cache Storage 里做缓存优先 + 后台静默更新，
 *    这样 CDN 的 5 分钟边缘缓存 / 7 天浏览器缓存都不会让旧版本卡住页面。
 *  - 【节流】发版时换新标签 rel-xxx 即可（jsDelivr 分支地址不认 ?v= 且 purge 有严格限流，故不用分支地址）；
 *    主线路被掐连接时自动换 gcore 线路，再退回同源 github.io。
 *  - 页面导航：本地有同一版本的 HTML 就直接用（回访秒开），同时后台静默更新；
 *    没有缓存或版本不符（刚发版）才走网络，最多等 2.5 秒，超时立刻用缓存兜底。
 *  - JS/CSS/manifest 等同源代码类：缓存优先 + 后台静默更新（stale-while-revalidate）。
 *  - 图片/字体：缓存优先并后台更新。
 *  - download/ 下载区（本地端 zip 之类的大文件）不经过 SW，交给浏览器原生下载。
 */
const CACHE = 'campus-circle-v109';
// 与 index.html 的 <meta name="cc-build"> 一致：发版时两个一起改。
// 不一致就说明手上这份 HTML 是旧版，导航退回网络优先，避免「旧页面配新资源」。
const BUILD = '20270104l';
const INDEX_URL = new URL('./index.html', self.location.href).href;
const BASE_PATH = new URL('./', self.location.href).pathname;
const NAV_TIMEOUT_MS = 2500;

// ---- jsDelivr CDN（静态资源，按发版标签固定版本） ----
// 标签 rel-xxx 指向装着本套静态文件的提交；内容永不变，所以不需要 purge。
// 两条线路：主线路 cdn.jsdelivr.net 偶发被掐连接（ERR_CONNECTION_CLOSED），失败立刻换 gcore 线路，
// 再不行才退回同源 github.io 的同一路径。
const CDN_ORIGIN = 'https://cdn.jsdelivr.net';
const CDN_MIRROR = 'https://gcore.jsdelivr.net';
const CDN_ROOT = '/gh/wuhu-campus/campus-circle@rel-20270104l/';
const CDN_BASE = CDN_ORIGIN + CDN_ROOT;
const CDN_MIRROR_BASE = CDN_MIRROR + CDN_ROOT;

// 预缓存分两批：
//   CORE 是启动必需的最小集合，install 里立刻缓存；
//   REST 是登录页/首页之后的其余文件，等页面主线程空闲、由 app.js 发
//   {type:'prefetch-rest'} 消息后再补——首次访问时它们不再和首屏抢带宽。
// 任何一批里单个文件失败都不会让整份预缓存作废。
const CORE_LOCAL = ['./', './index.html'];
const CORE_CDN = [
  'css/styles-20270103f.css',
  'js/config.js',
  'js/runtime-config.js',
  'js/app.js',
];
const REST_LOCAL = ['./manifest.webmanifest'];
// manifest 必须留在同源（里面的 start_url / icons 相对路径按同源解析）
const REST_CDN = [
  'css/qq-theme.css',
  'css/polish.css',
  'js/realtime.js',
  'js/api.js',
  'js/ui.js',
  'js/context.js',
  'js/components.js',
  'js/download-info.js',
  'js/views/login.js',
  'js/views/home.js',
  'js/install-tip.js',
  'icon.svg',
  'icons/school-emblem.png',
];

// 缓存键统一成「源 + 路径」（丢掉 ?v= 之类的查询串）：
// 同一份文件无论页面用哪种写法请求，都命中同一条缓存记录。
function cdnUrl(rel) {
  return CDN_BASE + rel;
}

function isCdnAsset(url) {
  return (url.origin === CDN_ORIGIN || url.origin === CDN_MIRROR) && url.pathname.startsWith(CDN_ROOT);
}

// 缓存键带上 BUILD：每次发版等于换一套全新的缓存命名空间。
// 否则「新的 app.js + 上一次缓存里的旧 ui.js」会在模块层撞出
// “does not provide an export named ...” 这种致命错配，页面直接卡在启动画面。
function versionedKey(base, pathname) {
  return base + pathname + '?b=' + BUILD;
}

function shellUrls() {
  return [
    ...CORE_LOCAL.map((u) => new URL(u, self.location.href).href),
    ...CORE_CDN.map(cdnUrl),
  ];
}

function restUrls() {
  return [
    ...REST_LOCAL.map((u) => new URL(u, self.location.href).href),
    ...REST_CDN.map(cdnUrl),
  ];
}

// 逐个拉取并吞掉单文件失败：某个资源 404 也不会让整份预缓存作废。
// 用 cache:'reload' 绕开浏览器 HTTP 缓存；CDN 资源按 cors 模式拉（jsDelivr 返回 ACAO *），
// 这样存进 Cache Storage 的是可正常回给页面的响应。
async function precache(urls, skipExisting) {
  try {
    const cache = await caches.open(CACHE);
    await Promise.all(urls.map(async (url) => {
      try {
        const a = new URL(url, self.location.href);
        const isCdn = a.origin === CDN_ORIGIN || a.origin === CDN_MIRROR;
        // 本源的 HTML（./ 与 index.html）不参与版本命名空间：导航要靠它能直接命中。
        const key = isCdn ? versionedKey(CDN_ORIGIN, a.pathname) : a.origin + a.pathname;
        if (skipExisting && (await cache.match(key))) return;
        const req = isCdn
          ? new Request(a.href, { cache: 'reload', mode: 'cors', credentials: 'omit' })
          : new Request(a.href, { cache: 'reload' });
        const res = await fetch(req);
        if (res && res.ok) await cache.put(key, res);
      } catch (_) { /* 单个失败不影响其它文件 */ }
    }));
  } catch (_) { /* ignore */ }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    await precache(shellUrls());
    try { await self.skipWaiting(); } catch (_) { /* ignore */ }
  })().catch(() => {}));
});

// 页面空闲时会发这条消息，把剩余文件补进缓存（离线可用性不减，只是推迟到不挡首屏的时候）。
// 同时兜底补齐 CORE：发版节奏快的时候 install 可能被下一次更新打断，
// 这一步保证「CORE 缺了也能在空闲时补回来」，离线可用性不会被版本更替吃掉。
self.addEventListener('message', (event) => {
  const data = event && event.data;
  if (!data || data.type !== 'prefetch-rest') return;
  event.waitUntil(Promise.all([
    precache(shellUrls(), true),
    precache(restUrls(), true),
  ]));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .catch(() => {})
  );
});

function isBackendPath(pathname) {
  const rel = pathname.startsWith(BASE_PATH) ? pathname.slice(BASE_PATH.length) : pathname.replace(/^\/+/, '');
  return rel.startsWith('api/') || rel.startsWith('uploads/') || rel.startsWith('auth/');
}

// 下载区（本地端 zip 等大文件）不经过 Service Worker：让浏览器自己走原生下载，
// 既不占 Cache Storage，也不会被缓存成旧包
function isDownloadPath(pathname) {
  const rel = pathname.startsWith(BASE_PATH) ? pathname.slice(BASE_PATH.length) : pathname.replace(/^\/+/, '');
  return rel.startsWith('download/');
}

// 把 promise 限制在 ms 内：超时就先用兜底值，后台请求继续跑（结果照样写缓存）
function withTimeout(promise, ms, fallback) {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      Promise.resolve().then(fallback).then(resolve, () => resolve(Response.error()));
    }, ms);
    promise.then((value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    }, () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      Promise.resolve().then(fallback).then(resolve, () => resolve(Response.error()));
    });
  });
}

function cachePut(cache, key, res) {
  if (!res || !res.ok) return;
  try { cache.put(key, res.clone()).catch(() => {}); } catch (_) { /* ignore */ }
}

// CDN 资源：缓存优先 + 后台静默更新；CDN 和缓存都拿不到时退回同源 github.io 的同一路径。
function serveCdn(event, url) {
  const key = versionedKey(CDN_ORIGIN, url.pathname);
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(key);
    const network = (async () => {
      for (const base of [CDN_ORIGIN, CDN_MIRROR]) {
        try {
          const res = await fetch(new Request(base + url.pathname, { mode: 'cors', credentials: 'omit', cache: 'no-store' }));
          if (res && res.ok) { cachePut(cache, key, res); return res; }
        } catch (_) { /* 换下一条线路 */ }
      }
      return null;
    })();
    if (cached) {
      event.waitUntil(network.then(() => {}).catch(() => {}));
      return cached;
    }
    const res = await network;
    if (res && res.ok) return res;
    // 兜底：同源 github.io 上同一份文件（慢，但总比白屏好）
    const rel = url.pathname.slice(CDN_ROOT.length);
    try {
      const fallback = await fetch(self.location.origin + BASE_PATH + rel, { cache: 'no-store' });
      if (fallback && fallback.ok) return fallback;
    } catch (_) { /* ignore */ }
    return Response.error();
  })());
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // 跨域的 jsDelivr 静态资源：由 SW 托管缓存（见文件头说明）
  if (url.origin !== self.location.origin) {
    if (isCdnAsset(url)) serveCdn(event, url);
    return;
  }
  if (isBackendPath(url.pathname)) return;
  if (isDownloadPath(url.pathname)) return;

  // 页面导航：默认直接吐本地那份 HTML（秒开），后台静默拉新版覆盖。
  // 加 BUILD 版本校验：一旦发版，本地 HTML 的 cc-build 与新版 SW 不一致，
  // 就会退回网络优先，避免「旧 HTML 配新资源」的错配。
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = (await cache.match(INDEX_URL)) || (await cache.match(new URL('./', self.location.href).href));
      const network = fetch(req).then((res) => {
        cachePut(cache, INDEX_URL, res);
        return res;
      });
      if (cached) {
        try {
          const html = await cached.clone().text();
          const m = html.match(/name="cc-build" content="([^"]+)"/);
          if (m && m[1] === BUILD) {
            event.waitUntil(network.then(() => {}).catch(() => {}));
            return cached;
          }
        } catch (_) { /* 读不出来就按老的网络优先走 */ }
      }
      if (!cached) return network.catch(() => Response.error());
      return withTimeout(network, NAV_TIMEOUT_MS, () => cached);
    })());
    return;
  }

  // 同源代码类资源：缓存优先 + 后台更新（键统一去查询串）。
  if (/\.(?:js|mjs|css|json|webmanifest)$/i.test(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const key = versionedKey(url.origin, url.pathname);
      const cached = await cache.match(key);
      const network = fetch(req).then((res) => {
        if (res && res.ok && res.type === 'basic') cachePut(cache, key, res);
        return res;
      });
      if (cached) {
        event.waitUntil(network.then(() => {}).catch(() => {}));
        return cached;
      }
      return network.catch(() => Response.error());
    })());
    return;
  }

  // 其余同源静态资源（图片/字体）：缓存优先并后台更新
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = versionedKey(url.origin, url.pathname);
    const cached = await cache.match(key);
    const network = fetch(req).then((res) => {
      if (res && res.ok && res.type === 'basic') cachePut(cache, key, res);
      return res;
    });
    if (cached) {
      event.waitUntil(network.then(() => {}).catch(() => {}));
      return cached;
    }
    return network.catch(() => Response.error());
  })());
});
