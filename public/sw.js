/* 校园圈 Service Worker：仅缓存静态壳资源，API/上传/WebSocket 始终走网络
 *
 * 缓存策略（2027-01 提速改造）：
 *  - 页面导航：本地有同一版本的 HTML 就直接用（回访秒开），同时后台静默更新；
 *    没有缓存或版本不符（刚发版）才走网络，最多等 2.5 秒，超时立刻用缓存兜底，
 *    避免跨境链路慢时白屏等十几秒。
 *  - JS/CSS/manifest 等代码类：缓存优先 + 后台静默更新（stale-while-revalidate），
 *    上次访问过的模块直接从本地缓存秒出，不再每个文件都排一次网络往返；
 *    发版时 bump CACHE 版本号即可让旧缓存整体失效。
 *  - 图片/字体：缓存优先并后台更新。
 *  - download/ 下载区（本地端 zip 之类的大文件）不经过 SW，交给浏览器原生下载。
 */
const CACHE = 'campus-circle-v82';
// 与 index.html 的 <meta name="cc-build"> 一致：发版时两个一起改。
// 不一致就说明手上这份 HTML 是旧版，导航退回网络优先，避免「旧页面配新资源」。
const BUILD = '20270102b';
const INDEX_URL = new URL('./index.html', self.location.href).href;
const BASE_PATH = new URL('./', self.location.href).pathname;
const NAV_TIMEOUT_MS = 2500;
// 预缓存分两批（2027-01-01 第三轮提速）：
//   CORE 是启动必需的最小集合，install 里立刻缓存，保证「装完就能离线打开」；
//   REST 是登录页/首页之后的其余十个文件，等页面主线程空闲、由 app.js 发
//   {type:'prefetch-rest'} 消息后再补——首次访问时它们不再和首屏抢跨境带宽。
// 两批合起来仍是原来那 19 个文件；任何一批里单个文件失败都不会让整份预缓存作废。
const CORE_SHELL = [
  './',
  './index.html',
  './css/styles-20270102.css',
  './js/config.js',
  './js/runtime-config.js',
  './js/app.js',
];
const REST_SHELL = [
  './css/qq-theme.css',
  './css/polish.css',
  './js/realtime.js',
  './js/api.js',
  './js/ui.js',
  './js/context.js',
  './js/components.js',
  './js/download-info.js',
  './js/views/login.js',
  './js/views/home.js',
  './icon.svg',
  './icons/school-emblem.png',
  './manifest.webmanifest',
];

// 逐个 add 并吞掉单文件失败：某个资源 404 也不会让整份预缓存作废。
// 用 cache:'reload' 绕开浏览器 HTTP 缓存——GitHub Pages 给静态文件 10 分钟 max-age，
// 发版后前 10 分钟里「新 HTML + 旧 app.js」会一直被旧缓存喂住；这里强制取网络最新。
function precache(urls, skipExisting) {
  return caches.open(CACHE).then((cache) => Promise.all(urls.map(async (url) => {
    try {
      if (skipExisting && (await cache.match(url))) return;
      await cache.add(new Request(url, { cache: 'reload' }));
    } catch (_) { /* 单个失败不影响其它文件 */ }
  }))).catch(() => {});
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache(CORE_SHELL).then(() => self.skipWaiting()).catch(() => {}));
});

// 页面空闲时会发这条消息，把剩余文件补进缓存（离线可用性不减，只是推迟到不挡首屏的时候）。
// 同时兜底补齐 CORE：发版节奏快的时候 install 可能被下一次更新打断，
// 这一步保证「CORE 缺了也能在空闲时补回来」，离线可用性不会被版本更替吃掉。
self.addEventListener('message', (event) => {
  const data = event && event.data;
  if (!data || data.type !== 'prefetch-rest') return;
  event.waitUntil(Promise.all([
    precache(CORE_SHELL, true),
    precache(REST_SHELL, true),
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

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (isBackendPath(url.pathname)) return;
  if (isDownloadPath(url.pathname)) return;

  // 页面导航：默认直接吐本地那份 HTML（秒开），后台静默拉新版覆盖。
  // 之前是「网络优先 + 最多等 2.5 秒」，等于老用户每次打开都要先把 1KB 的 HTML
  // 从跨境链路拉一遍（实测 TTFB 1.3 秒左右）才见到页面。回访本来就该是 0 等待。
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

  // 代码类资源：缓存优先 + 后台更新。
  // 之前是「网络优先」，等于每个模块（首屏十来个文件）都要排一次网络往返，
  // 网络一慢就整体迟钝；现在本地有就直接用，同时后台悄悄拉新版覆盖缓存。
  if (/\.(?:js|mjs|css|json|webmanifest)$/i.test(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(req);
      const network = fetch(req).then((res) => {
        if (res && res.ok && res.type === 'basic') cachePut(cache, req, res);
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

  // 其余静态资源（图片/字体）：缓存优先并后台更新
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req);
    const network = fetch(req).then((res) => {
      if (res && res.ok && res.type === 'basic') cachePut(cache, req, res);
      return res;
    });
    if (cached) {
      event.waitUntil(network.then(() => {}).catch(() => {}));
      return cached;
    }
    return network.catch(() => Response.error());
  })());
});
