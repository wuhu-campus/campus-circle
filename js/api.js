// 轻量 API 封装（Bearer token 会话；接口基址从 config.js 读取）

import { apiUrl, assetUrl, apiCredentials } from './config.js';

const TOKEN_KEY = 'cc_session_token';

// 请求超时（毫秒）：云端函数冷启动 + 校园网波动时偶有长时间无响应，
// 没有超时会让“登录中…”“保存中…”这类按钮永久卡住，所以统一兜底。
const TIMEOUT_API_MS = 25000;
const TIMEOUT_UPLOAD_MS = 120000;
const TIMEOUT_DOWNLOAD_MS = 60000;

function timeoutSignal(ms) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  const ctrl = new AbortController();
  setTimeout(() => ctrl.abort(), ms);
  return ctrl.signal;
}

function isTimeoutError(err) {
  return !!err && (err.name === 'AbortError' || err.name === 'TimeoutError' || err.code === 20);
}

// 网络层重试：云端有时会握手卡死（连接建不起来但也不报错），
// 单次请求失败往往重试一两次就能成功，所以对「超时 / 连接失败」自动重试。
// 只重试网络层错误；HTTP 状态码错误（4xx/5xx）不重试，避免重复提交。
// 2027-01 提速改造后，云端接口正常耗时 0.5–1 秒（冷启动最慢约 2.5 秒），
// 所以把单次超时放宽到 7 秒：正常请求一次就回，不再出现「刚发出去 4 秒就判超时、
// 白等一轮重试」的假超时；真卡死的链路最多试 2 次（7s + 10s）。
const RETRY_TIMEOUTS_MS = [7000, 10000];

function retryTimeouts(depth) {
  const n = Number(depth);
  if (!n || n < 1) return RETRY_TIMEOUTS_MS;
  if (n >= RETRY_TIMEOUTS_MS.length) return RETRY_TIMEOUTS_MS;
  return RETRY_TIMEOUTS_MS.slice(0, n);
}

async function fetchWithRetry(url, opts, { timeouts = RETRY_TIMEOUTS_MS, onRetry } = {}) {
  let lastErr = null;
  for (let i = 0; i < timeouts.length; i++) {
    try {
      return await fetch(url, { ...opts, signal: timeoutSignal(timeouts[i]) });
    } catch (err) {
      lastErr = err;
      if (isTimeoutError(err) === false && !(err instanceof TypeError)) break;
      if (i < timeouts.length - 1) {
        if (typeof onRetry === 'function') { try { onRetry(i + 1); } catch (_) { /* ignore */ } }
        await new Promise((r) => setTimeout(r, 300 * (i + 1)));
      }
    }
  }
  throw lastErr;
}

// ============================================================================
// GET 结果缓存 + 请求去重
// ----------------------------------------------------------------------------
// 校园网/跨境链路差的时候，单次接口往返可能要几秒到几十秒；
// 但同一个列表在几秒内被重复请求（切页、WS 事件触发刷新）时结果几乎不变。
// 因此：GET 可带 cacheMs（内存缓存，可选 persist 落到 localStorage 供「重新打开页面」秒开），
// 同一 URL 的并发请求共用一个 Promise；任何写操作成功即清空缓存，保证不会看到自己改之前的数据。
// 网络失败时，若本地有旧数据（哪怕已过期）就先拿旧数据顶上，别让页面一直转圈。
// ============================================================================
const CACHE_PREFIX = 'cc_api_cache:';
const memCache = new Map();
const inflight = new Map();

export function clearApiCache() {
  memCache.clear();
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(CACHE_PREFIX)) keys.push(k);
    }
    for (const k of keys) localStorage.removeItem(k);
  } catch (_) { /* ignore */ }
}

function readCache(key, ttl, persist) {
  const now = Date.now();
  const mem = memCache.get(key);
  if (mem && now - mem.t <= ttl) return mem;
  if (!persist) return null;
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (obj && typeof obj.t === 'number' && now - obj.t <= ttl) {
      memCache.set(key, obj);
      return obj;
    }
  } catch (_) { /* ignore */ }
  return null;
}

// 忽略有效期，用于网络失败时兜底（过期总比白屏好）
function readStaleCache(key, persist) {
  const mem = memCache.get(key);
  if (mem) return mem;
  if (!persist) return null;
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (obj && obj.data !== undefined) {
      memCache.set(key, obj);
      return obj;
    }
  } catch (_) { /* ignore */ }
  return null;
}

function writeCache(key, data, persist) {
  const entry = { t: Date.now(), data };
  memCache.set(key, entry);
  if (!persist) return;
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
  } catch (_) {
    // 配额满了：清掉旧的再试一次；仍失败就只保留内存缓存
    try {
      clearApiCache();
      localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
    } catch (_) { /* ignore */ }
  }
}

// 判断某个 GET 结果是否还在有效期内（用于启动阶段决定「直接画缓存」还是「等聚合接口」）
export function hasApiCache(path, ttl, persist = false) {
  try {
    return !!readCache(String(path), ttl, persist);
  } catch (_) {
    return false;
  }
}

// 把「一次聚合请求」里顺带拿到的数据预先塞进 GET 缓存，让后续同一 URL 的请求直接命中，
// 不再多发一次往返（/api/boot 里的 feed / conversations 就是这么复用的）。
export function seedApiCache(path, data, persist = false) {
  if (!path || data === undefined || data === null) return;
  writeCache(String(path), data, !!persist);
}

// ---- 会话 token 持久化（纯 Bearer；不依赖 Cookie）----
export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (_) { return ''; }
}
export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch (_) { /* ignore */ }
}
export function clearToken() { setToken(''); }

function bearerHeaders() {
  const t = getToken();
  return t ? { Authorization: 'Bearer ' + t } : {};
}

export async function api(path, {
  method = 'GET', body, silent = false, cacheMs = 0, persist = false, retries = 0,
} = {}) {
  const key = String(path || '');
  const isGet = String(method).toUpperCase() === 'GET';

  if (isGet) {
    if (cacheMs > 0) {
      const hit = readCache(key, cacheMs, persist);
      if (hit) return hit.data;
    }
    const running = inflight.get(key);
    if (running) return running;
  } else {
    // 写操作：先清缓存（避免读到写之前的列表），再发请求
    clearApiCache();
  }

  const task = requestApi(key, { method, body, silent, cacheMs, persist, retries });
  if (isGet) {
    inflight.set(key, task);
    const drop = () => inflight.delete(key);
    task.then(drop, drop);
  }
  return task;
}

async function requestApi(path, { method, body, silent, cacheMs, persist, retries }) {
  const isGet = String(method).toUpperCase() === 'GET';
  const opts = {
    method,
    credentials: apiCredentials(),
    headers: { ...bearerHeaders() },
  };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetchWithRetry(apiUrl(path), opts, { timeouts: retryTimeouts(retries) });
  } catch (err) {
    // 网络不通：有旧数据就先顶上，别让页面空转
    if (isGet && cacheMs > 0) {
      const stale = readStaleCache(path, persist);
      if (stale) return stale.data;
    }
    if (isTimeoutError(err)) throw new Error('请求超时（网络较慢），请稍后重试');
    throw new Error('网络连接失败，请检查网络后重试');
  }
  let data = null;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    try { data = await res.json(); } catch (_) { data = null; }
  } else {
    try { data = await res.text(); } catch (_) { data = null; }
  }
  if (res.status === 401) {
    clearToken();
    if (!silent) window.dispatchEvent(new CustomEvent('cc:unauthorized'));
  }
  if (!res.ok) {
    const err = new Error((data && data.error) || `请求失败（${res.status}）`);
    err.status = res.status;
    throw err;
  }
  if (isGet && cacheMs > 0) writeCache(path, data, persist);
  return data;
}

export async function uploadFile(file) {
  const name = file.name || 'file';
  let res;
  try {
    res = await fetch(apiUrl('/api/upload'), {
      method: 'POST',
      credentials: apiCredentials(),
      headers: {
        ...bearerHeaders(),
        'Content-Type': file.type || 'application/octet-stream',
        'X-File-Name': encodeURIComponent(name),
      },
      body: file,
      signal: timeoutSignal(TIMEOUT_UPLOAD_MS),
    });
  } catch (err) {
    if (isTimeoutError(err)) throw new Error('上传超时，请检查网络后重试');
    throw new Error('网络连接失败，上传未完成');
  }
  let data = null;
  try { data = await res.json(); } catch (_) { data = null; }
  if (res.status === 401) {
    clearToken();
    window.dispatchEvent(new CustomEvent('cc:unauthorized'));
  }
  if (!res.ok) {
    const err = new Error((data && data.error) || '上传失败');
    err.status = res.status;
    throw err;
  }
  return data;
}

// 触发浏览器下载并登记到「我的下载」。
// 跨域 Storage 附件：拼 `?download=<文件名>`，由 Storage 返回 Content-Disposition: attachment
// （跨域时 `<a download>` 属性会被忽略，需靠响应头强制下载）。
export function triggerDownload(url, filename) {
  let href = assetUrl(url);
  if (filename && /^https?:\/\//i.test(href) && !/[?&]download=/.test(href)) {
    href += (href.includes('?') ? '&' : '?') + 'download=' + encodeURIComponent(filename);
  }
  const a = document.createElement('a');
  a.href = href;
  if (filename) a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { if (a.parentNode) a.parentNode.removeChild(a); }, 100);
}

// 受保护接口下载：先经 fetch 携带会话凭证取 blob，再用 objectURL 触发下载。
// 用于需要登录态的接口（如 /api/me/export）；跨域时普通 <a> 导航不会带 Bearer，
// Cookie 导航也受 SameSite 限制，因此必须走 fetch。
export async function protectedDownload(path, filename) {
  let res;
  try {
    res = await fetch(apiUrl(path), { credentials: apiCredentials(), headers: { ...bearerHeaders() }, signal: timeoutSignal(TIMEOUT_DOWNLOAD_MS) });
  } catch (err) {
    if (isTimeoutError(err)) throw new Error('下载超时，请稍后重试');
    throw new Error('网络连接失败，请检查网络后重试');
  }
  if (res.status === 401) {
    clearToken();
    window.dispatchEvent(new CustomEvent('cc:unauthorized'));
    throw new Error('登录已过期，请重新登录');
  }
  if (!res.ok) throw new Error('下载失败，请稍后重试');
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename || 'download';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    if (a.parentNode) a.parentNode.removeChild(a);
    URL.revokeObjectURL(objectUrl);
  }, 100);
}
