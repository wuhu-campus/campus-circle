/* 校园圈 Service Worker：仅缓存静态资源，API/上传/WebSocket 始终走网络
 *
 * 2027-01-02「开源节流」提速改造：
 *  - 【开源】静态资源（JS/CSS/校徽/图标）改由 jsDelivr CDN 提供
 *    https://cdn.jsdelivr.net/gh/wuhu-campus/campus-circle@gh-pages/<路径>
 *    github.io 跨境 HTTP/1.1 实测一个 200KB 的 CSS 要 15 秒以上（还常被截断），
 *    同机 jsDelivr 1.5 秒拉完（HTTP/2 + brotli + 边缘节点 + CORS）。
 *    index.html 本体仍在 github.io（jsDelivr 给 html 返回 text/plain），
 *    所以浏览器发起的所有 CDN 请求都由这里托管：Cache Storage 里做缓存优先 + 后台静默更新，
 *    这样 CDN 的 5 分钟边缘缓存 / 7 天浏览器缓存都不会让旧版本卡住页面。
 *  - 【节流】发版（bump CACHE + BUILD）时，装新 SW 前先逐个 purge jsDelivr 上已缓存的旧文件
 *    （jsDelivr 的分支 URL 不认 ?v= 查询串，也不支持目录/通配 purge，只能一个文件一个文件清），
 *    再拉新版进缓存，避免「新 HTML 配旧 JS」。
 *  - 页面导航：本地有同一版本的 HTML 就直接用（回访秒开），同时后台静默更新；
 *    没有缓存或版本不符（刚发版）才走网络，最多等 2.5 秒，超时立刻用缓存兜底。
 *  - JS/CSS/manifest 等同源代码类：缓存优先 + 后台静默更新（stale-while-revalidate）。
 *  - 图片/字体：缓存优先并后台更新。
 *  - download/ 下载区（本地端 zip 之类的大文件）不经过 SW，交给浏览器原生下载。
 */
const CACHE = 'campus-circle-v87';
// 与 index.html 的 <meta name="cc-build"> 一致：发版时两个一起改。
// 不一致就说明手上这份 HTML 是旧版，导航退回网络优先，避免「旧页面配新资源」。
const BUILD = '20270103b';
const INDEX_URL = new URL('./index.html', self.location.href).href;
const BASE_PATH = new URL('./', self.location.href).pathname;
const NAV_TIMEOUT_MS = 2500;

// ---- jsDelivr CDN（静态资源） ----
const CDN_ORIGIN = 'https://cdn.jsdelivr.net';
const CDN_ROOT = '/gh/wuhu-campus/campus-circle@rel-20270103b/';
const CDN_BASE = CDN_ORIGIN + CDN_ROOT;
const PURGE_BASE = 'https://purge.jsdelivr.net' + CDN_ROOT;

// 预缓存分两批：
//   CORE 是启动必需的最小集合，install 里立刻缓存；
//   REST 是登录页/首页之后的其余文件，等页面主线程空闲、由 app.js 发
//   {type:'prefetch-rest'} 消息后再补——首次访问时它们不再和首屏抢带宽。
// 任何一批里单个文件失败都不会让整份预缓存作废。
const CORE_LOCAL = ['./', './index.html'];
const CORE_CDN = [
  'css/styles-20270103.css',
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
  'icon.svg',
  'icons/school-emblem.png',
];

// 发版后需要清掉边缘缓存的 CDN 文件清单（不含 sw.js 与 manifest.webmanifest，它们不走 CDN）。
// jsDelivr 的 gh 分支地址缓存键只看路径、不看 ?v=，且通配/目录 purge 不生效，只能逐文件清；
// 新增 js/css 模块时记得把相对路径补进来（新文件首次发布 CDN 上本来没有缓存，不补也不影响首发）。
const PURGE_FILES = [
  'css/games.css',
  'css/polish.css',
  'css/qq-theme.css',
  'css/styles.css',
  'css/styles-20270102.css',
  'css/styles-20270103.css',
  'icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/school-emblem.png',
  'js/api.js',
  'js/app.js',
  'js/components.js',
  'js/config.js',
  'js/context.js',
  'js/download-info.js',
  'js/games/ai-difficulty.js',
  'js/games/avalon-flow.js',
  'js/games/cards.js',
  'js/games/chess.js',
  'js/games/chess-online.js',
  'js/games/common.js',
  'js/games/doudizhu.js',
  'js/games/doudizhu-online.js',
  'js/games/fullscreen.js',
  'js/games/gomoku.js',
  'js/games/gomoku-online.js',
  'js/games/guandan.js',
  'js/games/guandan-engine.js',
  'js/games/guandan-online.js',
  'js/games/intlchess.js',
  'js/games/intlchess-online.js',
  'js/games/lobby.js',
  'js/games/online-clock.js',
  'js/games/online-common.js',
  'js/games/party.js',
  'js/games/party-online.js',
  'js/games/room.js',
  'js/games/room-keeper.js',
  'js/games/room-social.js',
  'js/games/sanguosha-engine.js',
  'js/games/sanguosha-game.js',
  'js/games/sanguosha-ornaments.js',
  'js/games/shell.js',
  'js/games/tangping.js',
  'js/games/tangping-boss.js',
  'js/games/tangping-difficulty.js',
  'js/games/tangping-draw.js',
  'js/games/tangping-draw-rooms.js',
  'js/games/tangping-engine.js',
  'js/games/tangping-hunt-engine.js',
  'js/games/tangping-hunt-stage.js',
  'js/games/tangping-items.js',
  'js/games/tangping-online.js',
  'js/games/tangping-rooms-engine.js',
  'js/games/tangping-stage.js',
  'js/games/tangping-stage-rooms.js',
  'js/games/werewolf-flow.js',
  'js/realtime.js',
  'js/runtime-config.js',
  'js/ui.js',
  'js/views/admin.js',
  'js/views/chat.js',
  'js/views/download.js',
  'js/views/games.js',
  'js/views/home.js',
  'js/views/login.js',
  'js/views/me.js',
  'js/views/personalize.js',
  'js/views/post.js',
  'js/views/user.js',
  'js/views/wallet.js',
];

// 缓存键统一成「源 + 路径」（丢掉 ?v= 之类的查询串）：
// 同一份文件无论页面用哪种写法请求，都命中同一条缓存记录。
function cdnUrl(rel) {
  return CDN_BASE + rel;
}

function isCdnAsset(url) {
  return url.origin === CDN_ORIGIN && url.pathname.startsWith(CDN_ROOT);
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
        const key = a.origin + a.pathname;
        if (skipExisting && (await cache.match(key))) return;
        const isCdn = a.origin === CDN_ORIGIN;
        const req = isCdn
          ? new Request(a.href, { cache: 'reload', mode: 'cors', credentials: 'omit' })
          : new Request(a.href, { cache: 'reload' });
        const res = await fetch(req);
        if (res && res.ok) await cache.put(key, res);
      } catch (_) { /* 单个失败不影响其它文件 */ }
    }));
  } catch (_) { /* ignore */ }
}

// 逐个文件清 jsDelivr 边缘缓存（no-cors 即可，purge 接口不回 CORS 头也能生效）。
// 12 路并发，70 来个文件一两秒跑完；任一失败忽略。
async function purgeCdn() {
  let i = 0;
  const worker = async () => {
    while (i < PURGE_FILES.length) {
      const rel = PURGE_FILES[i++];
      try {
        await fetch(PURGE_BASE + rel, { mode: 'no-cors', cache: 'no-store' });
      } catch (_) { /* ignore */ }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker(), worker(), worker(),
    worker(), worker(), worker(), worker(), worker(), worker()]);
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      // 只有「从旧版本升级」时才 purge：首次安装时 CDN 上没有旧缓存，不用白跑一轮。
      const keys = await caches.keys();
      const hasOld = keys.some((k) => k.indexOf('campus-circle-') === 0 && k !== CACHE);
      if (hasOld) await purgeCdn();
    } catch (_) { /* ignore */ }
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
  const key = url.origin + url.pathname;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(key);
    const network = fetch(new Request(url.origin + url.pathname, { mode: 'cors', credentials: 'omit', cache: 'no-store' }))
      .then((res) => {
        if (res && res.ok) cachePut(cache, key, res);
        return res;
      })
      .catch(() => null);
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
      const key = url.origin + url.pathname;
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
    const key = url.origin + url.pathname;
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
