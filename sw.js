/* 校园圈 Service Worker：仅缓存静态壳资源，API/上传/WebSocket 始终走网络
 *
 * 缓存策略（2027-01 提速改造）：
 *  - 页面导航：网络优先，但最多等 2.5 秒；超时/失败立刻用缓存里的 index.html，
 *    避免跨境链路慢时白屏等十几秒。
 *  - JS/CSS/manifest 等代码类：缓存优先 + 后台静默更新（stale-while-revalidate），
 *    上次访问过的模块直接从本地缓存秒出，不再每个文件都排一次网络往返；
 *    发版时 bump CACHE 版本号即可让旧缓存整体失效。
 *  - 图片/字体：缓存优先并后台更新。
 *  - download/ 下载区（本地端 zip 之类的大文件）不经过 SW，交给浏览器原生下载。
 */
const CACHE = 'campus-circle-v53';
const INDEX_URL = new URL('./index.html', self.location.href).href;
const BASE_PATH = new URL('./', self.location.href).pathname;
const NAV_TIMEOUT_MS = 2500;
const SHELL = [
  './',
  './index.html',
  './css/styles.css',
  './css/qq-theme.css',
  './css/games.css',
  './css/polish.css',
  './js/config.js',
  './js/runtime-config.js',
  './js/realtime.js',
  './js/app.js',
  './js/api.js',
  './js/ui.js',
  './js/context.js',
  './js/components.js',
  './js/download-info.js',
  './js/views/login.js',
  './js/views/home.js',
  './js/views/post.js',
  './js/views/chat.js',
  './js/views/me.js',
  './js/views/user.js',
  './js/views/personalize.js',
  './js/views/wallet.js',
  './js/views/admin.js',
  './js/views/download.js',
  './js/views/games.js',
  './js/games/common.js',
  './js/games/chess.js',
  './js/games/gomoku.js',
  './js/games/party.js',
  './js/games/sanguosha-ornaments.js',
    './js/games/werewolf-flow.js',
  './js/games/avalon-flow.js',
  './js/games/cards.js',
  './js/games/doudizhu.js',
  './js/games/guandan-engine.js',
  './js/games/guandan.js',
  './js/games/tangping-difficulty.js',
  './js/games/tangping.js',
  './js/games/tangping-engine.js',
  './js/games/tangping-draw.js',
  './js/games/tangping-stage.js',
  './js/games/tangping-rooms-engine.js',
  './js/games/tangping-draw-rooms.js',
  './js/games/tangping-stage-rooms.js',
  './js/games/tangping-hunt-engine.js',
  './js/games/tangping-hunt-stage.js',
  './js/games/shell.js',
  './js/games/room.js',
  './js/games/lobby.js',
  './js/games/online-common.js',
  './js/games/room-social.js',
  './js/games/chess-online.js',
  './js/games/gomoku-online.js',
  './js/games/doudizhu-online.js',
  './js/games/guandan-online.js',
  './js/games/tangping-online.js',
  './js/games/party-online.js',
  './icon.svg',
  './icons/school-emblem.png',
  './manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()).catch(() => {})
  );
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

  // 页面导航：网络优先，最多等 NAV_TIMEOUT_MS，超时用缓存（有缓存就不用干等）
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(INDEX_URL);
      const network = fetch(req).then((res) => {
        cachePut(cache, INDEX_URL, res);
        return res;
      });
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