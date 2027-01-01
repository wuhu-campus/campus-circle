// 校园圈前端配置入口：后端 API / WebSocket 基址与地址解析
//
// 默认全部留空 = 与后端同源（node server.js 本机运行行为保持不变）。
// 前端部署到独立静态托管、后端在独立域名或网关时：
//   方式 1：直接修改下方 CONFIG 中的 apiBase / wsBase；
//   方式 2：在页面加载本模块前设置 window.CAMPUS_CONFIG = { apiBase, wsBase }（优先级更高）。
//
// 示例：
//   apiBase: 'https://api.example.com'（同源反向代理路径如 '/backend' 也可）
//   wsBase:  'wss://api.example.com' 或 'https://api.example.com'（http/https 自动转为 ws/wss）
// 末尾斜杠会自动去掉；仅支持原生 ES Module，无需构建工具。

export const CONFIG = {
  apiBase: '',
  wsBase: '',
  // Supabase 项目地址与公开（publishable/anon）密钥；供 Realtime 客户端使用。
  // 前端静态托管后通过 window.CAMPUS_CONFIG 注入，或直接改这里。
  supabaseUrl: '',
  publishableKey: '',
};

function runtimeConfig() {
  const injected = typeof window !== 'undefined' ? window.CAMPUS_CONFIG : null;
  return injected && typeof injected === 'object' ? injected : {};
}

function readOption(key) {
  const injected = runtimeConfig();
  if (Object.prototype.hasOwnProperty.call(injected, key)) return injected[key];
  return CONFIG[key];
}

export function normalizeBase(value) {
  const s = String(value === undefined || value === null ? '' : value).trim();
  if (!s) return '';
  return s.replace(/\/+$/, '');
}

export function getApiBase() {
  return normalizeBase(readOption('apiBase'));
}

export function getWsBase() {
  let base = normalizeBase(readOption('wsBase'));
  if (!base) return '';
  const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  if (/^https?:\/\//i.test(base)) {
    base = base.replace(/^http/i, 'ws');
  } else if (base.startsWith('//')) {
    base = wsProto + base;
  } else if (base.startsWith('/')) {
    base = wsProto + '//' + location.host + base;
  } else if (!/^wss?:\/\//i.test(base)) {
    base = wsProto + '//' + base;
  }
  return base.replace(/\/+$/, '');
}

// Supabase 项目 REST/Realtime 基址（https://<ref>.supabase.co）
export function getSupabaseUrl() {
  return normalizeBase(readOption('supabaseUrl'));
}

// 前端公开密钥（publishable / anon，非 service secret）
export function getPublishableKey() {
  return String(readOption('publishableKey') || '');
}
export function apiUrl(path) {
  const s = String(path || '');
  if (!s) return s;
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(s)) return s;
  const base = getApiBase();
  if (!base) return s;
  return base + (s.startsWith('/') ? s : '/' + s);
}

// 后端返回的资源地址（/uploads/...、/api/...）：跨域部署时拼上 API 基址；
// 绝对地址（http/https/data/blob 等）与未配置基址时原样返回。
export function assetUrl(url) {
  const s = String(url || '');
  if (!s) return s;
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(s)) return s;
  const base = getApiBase();
  if (!base) return s;
  if (s.startsWith('/uploads/') || s.startsWith('/api/')) return base + s;
  return s;
}

// WebSocket 地址：未配置 wsBase 时按页面协议推得同源 ws/wss 地址
export function wsUrl(path = '/ws') {
  const s = String(path || '');
  if (/^wss?:\/\//i.test(s)) return s;
  let origin = getWsBase();
  if (!origin) {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    origin = `${proto}//${location.host}`;
  }
  if (/^https?:\/\//i.test(origin)) origin = origin.replace(/^http/i, 'ws');
  if (!s) return origin;
  return origin + (s.startsWith('/') ? s : '/' + s);
}

export function isCrossOriginApi() {
  const base = getApiBase();
  if (!base) return false;
  if (base.startsWith('//')) return true;
  try {
    const target = new URL(base, location.href);
    return target.origin !== location.origin;
  } catch (_) {
    return false;
  }
}

// 同源请求保持 same-origin；跨域采用纯 Bearer（Authorization header），不携带 Cookie，
// 避免 CORS `Access-Control-Allow-Origin: *` 与凭据请求冲突。
export function apiCredentials() {
  return isCrossOriginApi() ? 'omit' : 'same-origin';
}
