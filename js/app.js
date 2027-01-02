// 校园圈前端入口：登录态、Shell 布局、hash 路由、WebSocket 推送

import {
  icon, escapeHtml, avatarHtml, toast, confirmDialog, applyPrefs, clearPrefs, brandMarkHtml,
} from './ui.js';
import { api, setToken, clearToken, getToken, clearApiCache, seedApiCache, hasApiCache } from './api.js';
import { wsUrl } from './config.js';
import { hasRealtime, connectUserChannel } from './realtime.js';
import { state, ctx } from './context.js';
import { emptyState } from './components.js';
import { renderLogin, bindLogin } from './views/login.js';
import { renderHome } from './views/home.js';

// 手机版（PWA）安装支持：Chrome / Edge 会抛出 beforeinstallprompt，
// 这里先接住，下载页的「安装到手机」按钮再把它弹出来。
// iOS 没有这个事件，靠 Safari「分享 → 添加到主屏幕」，见 views/download.js。
if (typeof window !== 'undefined') {
  window.__ccInstallPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    window.__ccInstallPrompt = e;
    try { window.dispatchEvent(new Event('cc:install-available')); } catch (_) { /* ignore */ }
  });
  window.addEventListener('appinstalled', () => { window.__ccInstallPrompt = null; });
}

// 视图按路由懒加载
// 原来 10 个 views 全是静态 import，等于「打开首页就要先下完聊天/详情/我的/钱包/后台」——
// 首屏 18 个模块 313KB（gzip 约 100KB），弱网下要多等好几轮往返。
// 现在只有启动必需的登录页（未登录）与首页（已登录）静态引入，其余在点到对应路由时才 import。
const VIEW_LOADERS = {
  post: () => import('./views/post.js'),
  chat: () => import('./views/chat.js'),
  me: () => import('./views/me.js'),
  user: () => import('./views/user.js'),
  personalize: () => import('./views/personalize.js'),
  wallet: () => import('./views/wallet.js'),
  admin: () => import('./views/admin.js'),
  download: () => import('./views/download.js'),
};
const viewModules = new Map();
// 动态 import 偶发失败（切网、跨境链路抖动、GPS 之类的浏览器扩展拦截）时自动重试一次，
// 弱网下「一次抖动 = 整页错误」很难看，重试一次基本都能过。
function importWithRetry(load, tries = 2) {
  const attempt = (left) => load().catch((err) => {
    if (left > 1) return new Promise((r) => setTimeout(r, 260)).then(() => attempt(left - 1));
    throw err;
  });
  return attempt(tries);
}
function loadView(name) {
  if (!viewModules.has(name)) {
    // 失败要把缓存里的 rejected promise 删掉，否则一次网络抖动就永久卡在这条路由上；
    // 删掉后下一次进入会自动重新下载，配合 renderRoute 里的重试，页面总能显示出来。
    const p = importWithRetry(VIEW_LOADERS[name]).catch((err) => {
      viewModules.delete(name);
      throw err;
    });
    viewModules.set(name, p);
  }
  return viewModules.get(name);
}
// 发布面板在左下角「发布内容」按钮里，点的时候再下载详情页模块
function openComposerLazy(opts = {}) {
  loadView('post')
    .then((mod) => mod.openComposer(opts))
    .catch((err) => toast('发布面板加载失败：' + ((err && err.message) || '请重试'), 'error'));
}
// 桌游模块（棋类、斗地主、掼蛋、躺平发育、聚会身份局 + 各联机版）体积约 400KB，
// 首页/聊天/我的都用不到，改成进入桌游路由时再动态 import，首屏少下这一大坨。
let gamesModulePromise = null;
let gamesCssPromise = null;
function loadGamesModule() {
  if (!gamesModulePromise) {
    gamesModulePromise = importWithRetry(() => import('./views/games.js')).catch((err) => {
      gamesModulePromise = null; // 同上：失败不缓存，下次进入重新下载
      throw err;
    });
  }
  return gamesModulePromise;
}
// 桌游专属样式（约 47KB）不再阻塞首屏，进桌游页时才插入 <link>
function ensureGamesCss() {
  if (gamesCssPromise) return gamesCssPromise;
  gamesCssPromise = new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    // 带版本参数：桌游样式改版（本轮加了全屏布局）后能立刻拿到新样式，不被旧的 HTTP/SW 缓存顶住
    link.href = new URL('../css/games.css?v=20270102a', import.meta.url).href;
    link.onload = () => resolve(true);
    link.onerror = () => resolve(false);
    document.head.appendChild(link);
  });
  return gamesCssPromise;
}

// ---------------------------------------------------------------------------
// 预取（2027-01-01 第三轮提速）
// 桌游页要同时下 games.css + 桌游模块（首次约 120KB gzip，跨境链路上 0.8–1.5 秒），
// 冷点进去必然「先转圈再有画面」。改成：鼠标悬停/键盘聚焦/按下导航项的那一刻就开下，
// 真点进去时资源通常已经躺在缓存里；空闲时（且网络不省流）再补一次兜底预取。
// 只提前下载、不提前渲染，任何页面结构与样式都不受影响。
// ---------------------------------------------------------------------------
function networkIsFast() {
  try {
    const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!c) return true;
    if (c.saveData) return false;
    const t = String(c.effectiveType || '');
    return !t || t === '4g' || t === 'wifi' || t === 'ethernet';
  } catch (_) { return true; }
}

let gamesWarmState = 0; // 0 未开始 / 1 进行中 / 2 完成
function warmGames() {
  if (gamesWarmState === 2) return;
  gamesWarmState = 1;
  const cssOk = ensureGamesCss().catch(() => false);
  const modOk = loadGamesModule().then(
    () => { gamesWarmState = 2; },
    () => { gamesWarmState = 0; } // 失败就允许下次再试
  );
  return Promise.all([cssOk, modOk]);
}

function warmView(name) {
  if (!VIEW_LOADERS[name]) return Promise.resolve();
  return loadView(name).catch(() => {});
}

// 把「桌游」「聊天」「发布」这三处最重的资源挂在悬停/聚焦/按下上：
// 悬停到点按之间通常有 150–400ms，弱网也能覆盖掉大半等待。
function bindPrefetchHints(root) {
  if (!root) return;
  const map = { games: () => warmGames(), chats: warmView('chat'), chat: () => warmView('chat') };
  root.querySelectorAll('a[data-nav]').forEach((el) => {
    const key = el.dataset.nav;
    const warm = key === 'games' ? warmGames : map[key];
    if (!warm) return;
    const fire = () => { try { warm(); } catch (_) { /* ignore */ } };
    ['pointerenter', 'focus', 'pointerdown', 'touchstart'].forEach((ev) => {
      el.addEventListener(ev, fire, { passive: true, once: false });
    });
  });
  // 发布面板（post.js）也是点开才下载，先挂上悬停预取
  const composeBtn = document.getElementById('side-compose-btn');
  if (composeBtn) {
    ['pointerenter', 'focus', 'pointerdown'].forEach((ev) => {
      composeBtn.addEventListener(ev, () => warmView('post'), { passive: true });
    });
  }
}

function warmHeavyOnIdle() {
  if (!networkIsFast()) return;
  const run = () => {
    if (document.body.dataset.route === 'boot') return;
    warmGames();
    askSwPrefetchRest();
  };
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 4000 });
  else setTimeout(run, 2800);
}

// 首屏与 SW 的首次预缓存都要抢带宽：让 SW 只先缓存启动必需的 6 个文件，
// 剩下的等页面空闲了再让它补（见 sw.js 的 prefetch-rest 消息）。
function askSwPrefetchRest() {
  if (!('serviceWorker' in navigator)) return;
  const send = () => {
    navigator.serviceWorker.ready
      .then((reg) => { if (reg.active) reg.active.postMessage({ type: 'prefetch-rest' }); })
      .catch(() => {});
  };
  if ('requestIdleCallback' in window) window.requestIdleCallback(send, { timeout: 8000 });
  else setTimeout(send, 4000);
}

let booted = false;
let loginErrorMsg = '';
let currentView = null;
let currentRoute = null;
let renderSeq = 0;
let fastShell = false;

// ============================================================================
// 账号快照：上次进入时的 user/stats 落到本地，
// 再打开站点时先用它把 Shell 和页面画出来，/api/me 回来后再校准 —— 网络慢也不白屏空等
// ============================================================================
const USER_SNAPSHOT_KEY = 'cc_user_snapshot';

function saveUserSnapshot() {
  try {
    if (!state.user) { localStorage.removeItem(USER_SNAPSHOT_KEY); return; }
    localStorage.setItem(USER_SNAPSHOT_KEY, JSON.stringify({ t: Date.now(), user: state.user, stats: state.stats || null }));
  } catch (_) { /* ignore */ }
}

function readUserSnapshot() {
  try {
    const raw = localStorage.getItem(USER_SNAPSHOT_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || !obj.user || !obj.user.id) return null;
    if (Date.now() - Number(obj.t || 0) > 7 * 24 * 3600 * 1000) return null;
    return obj;
  } catch (_) { return null; }
}

function clearUserSnapshot() {
  try { localStorage.removeItem(USER_SNAPSHOT_KEY); } catch (_) { /* ignore */ }
}

let ws = null;
let wsRetryTimer = null;
let wsPingTimer = null;
let wsRetryDelay = 1500;
let wsClosedByUs = false;

// ============================================================================
// 路由解析
// ============================================================================

function parseHash(hashArg) {
  let raw = String(typeof hashArg === 'string' ? hashArg : location.hash).replace(/^#/, '');
  if (!raw) raw = '/home';
  if (!raw.startsWith('/')) raw = '/' + raw;
  const qi = raw.indexOf('?');
  const pathPart = qi >= 0 ? raw.slice(0, qi) : raw;
  const queryPart = qi >= 0 ? raw.slice(qi + 1) : '';
  const query = {};
  new URLSearchParams(queryPart).forEach((v, k) => { query[k] = v; });
  const segs = pathPart.split('/').filter(Boolean).map((s) => {
    try { return decodeURIComponent(s); } catch (_) { return s; }
  });
  return { name: segs[0] || 'home', id: segs[1] || '', query };
}

// 登录成功后要去的目标：如果当前是深链（如桌游邀请 #/games/chess?room=XXXXXX）就回深链，否则回首页
// 深链会先被记进 sessionStorage——因为没登录时 boot 会把地址换成 #/login，hash 就丢了
function deepLinkTarget() {
  try {
    const saved = sessionStorage.getItem('cc_deeplink');
    const hash = saved || location.hash;
    const r = parseHash(hash);
    if (r.name && r.name !== 'home' && r.name !== 'login') {
      sessionStorage.removeItem('cc_deeplink');
      return hash;
    }
  } catch (_) { /* ignore */ }
  return '#/home';
}

function navigate(hash) {
  if (!hash) return;
  const target = hash.startsWith('#') ? hash : '#' + hash;
  if (location.hash === target) {
    renderRoute();
  } else {
    location.hash = target;
  }
}

// ============================================================================
// Shell（桌面侧栏 + 移动底部导航）
// ============================================================================

const NAV_ITEMS = [
  { key: 'home', href: '#/home', icon: 'home', label: '首页' },
  { key: 'games', href: '#/games', icon: 'dice', label: '桌游' },
  { key: 'chats', href: '#/chats', icon: 'chat', label: '聊天' },
  { key: 'me', href: '#/me', icon: 'user', label: '我的' },
];

const LEGACY_CATEGORY_MAP = {
  campus: 'other', club: 'other', treehole: 'confession', sports: 'other',
  food: 'other', game: 'other', market: 'trade',
};

function resolveCategoryId(id) {
  const raw = String(id || '').trim();
  if (!raw) return '';
  if (LEGACY_CATEGORY_MAP[raw]) return LEGACY_CATEGORY_MAP[raw];
  return raw;
}

function buildShell() {
  const app = document.getElementById('app');
  const sideLinks = NAV_ITEMS.map((it) => `<a class="side-link" href="${it.href}" data-nav="${it.key}">${icon(it.icon)}<span>${it.label}</span>${it.key === 'chats' ? '<span class="nav-badge" data-badge="chat" hidden></span>' : ''}</a>`).join('');
  const bottomLinks = NAV_ITEMS.map((it) => `<a class="bn-item" href="${it.href}" data-nav="${it.key}">${icon(it.icon)}<span>${it.label}</span>${it.key === 'chats' ? '<span class="nav-badge" data-badge="chat" hidden></span>' : ''}</a>`).join('');
  app.innerHTML = `<div class="shell">
    <aside class="sidebar" id="sidebar" aria-label="侧边导航">
      <a class="side-brand" href="#/home">
        ${brandMarkHtml()}
        <span class="side-brand-text"><b>芜湖一中校园圈</b><small>${typeof window !== 'undefined' && window.CC_LOCAL_ENTRY ? '本地入口 · 数据在线上' : '芜湖一中 · EST. 1765'}</small></span>
      </a>
      <button class="btn btn-primary side-compose" id="side-compose-btn" type="button">${icon('plus')}<span>发布内容</span></button>
      <nav class="side-nav">${sideLinks}</nav>
      <a class="side-link side-deco-link" href="#/personalize" data-nav="personalize">${icon('palette')}<span>装扮中心</span><span class="side-deco-tag">NEW</span></a>
      <a class="side-link side-dl-link" href="#/download" data-nav="download">${icon('download')}<span>本地入口</span><span class="side-deco-tag">接入</span></a>
      <div class="side-spacer"></div>
      <div class="side-user" id="side-user" role="button" tabindex="0" aria-label="我的主页"></div>
    </aside>
    <main class="main" id="page" tabindex="-1"></main>
    <nav class="bottom-nav" aria-label="底部导航">${bottomLinks}</nav>
  </div>`;

  const composeBtn = document.getElementById('side-compose-btn');
  if (composeBtn) {
    composeBtn.addEventListener('click', () => {
      const opts = { onCreated: (post) => navigate('#/post/' + post.id) };
      if (currentRoute && currentRoute.name === 'home') {
        const cid = resolveCategoryId(currentRoute.query.category || '');
        if (cid) opts.categoryId = cid;
        if (currentRoute.query.kind === 'file') opts.kind = 'file';
      } else if (currentRoute && currentRoute.name === 'category' && currentRoute.id) {
        opts.categoryId = resolveCategoryId(currentRoute.id);
      } else if (currentRoute && currentRoute.name === 'me' && currentRoute.query.tab === 'files') {
        opts.kind = 'file';
      }
      openComposerLazy(opts);
    });
  }
  updateSidebarUser();
  updateNavBadges();
  try { bindPrefetchHints(app.querySelector('.shell') || app); } catch (_) { /* ignore */ }
}

function updateSidebarUser() {  const box = document.getElementById('side-user');
  if (!box || !state.user) return;
  const u = state.user;
  box.innerHTML = `${avatarHtml(u, 'sm')}
    <div class="side-user-info">
      <span class="side-user-name">${escapeHtml(u.nickname)}</span>
      <span class="side-user-sub side-user-lv">Lv.${Number(u.level) || 1} · ${escapeHtml(u.levelTitle || '校园萌新')}</span>
    </div>
    <button class="icon-btn side-logout" id="side-logout" type="button" title="退出登录" aria-label="退出登录">${icon('logout')}</button>`;
  const logoutBtn = box.querySelector('#side-logout');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      ctx.logout();
    });
  }
}

function bindSideUserOnce() {
  const box = document.getElementById('side-user');
  if (!box || box.dataset.bound === '1') return;
  box.dataset.bound = '1';
  box.addEventListener('click', (e) => {
    if (e.target.closest('#side-logout')) return;
    navigate('#/me');
  });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate('#/me'); }
  });
}

function updateNavBadges() {
  const total = (state.unread || 0) + (state.incomingRequests || 0);
  document.querySelectorAll('[data-badge="chat"]').forEach((el) => {
    if (total > 0) {
      el.textContent = total > 99 ? '99+' : String(total);
      el.hidden = false;
    } else {
      el.hidden = true;
    }
  });
}

function updateShellNav(route) {
  const map = {
    home: 'home', post: 'home',
    games: 'games',
    chats: 'chats', chat: 'chats', me: 'me', user: 'me', personalize: 'personalize',
    download: 'download',
  };
  const key = map[route.name] || '';
  document.querySelectorAll('[data-nav]').forEach((el) => {
    el.classList.toggle('active', el.dataset.nav === key);
  });
}

// ============================================================================
// 登录页
// ============================================================================

function renderLoginView() {  renderSeq++;
  if (currentView && typeof currentView.destroy === 'function') {
    try { currentView.destroy(); } catch (_) { /* ignore */ }
  }
  currentView = null;
  currentRoute = null;
  closeWs(true);
  clearPrefs();
  document.body.dataset.route = 'login';
  document.body.classList.remove('chat-open');
  const app = document.getElementById('app');
  app.innerHTML = renderLogin(loginErrorMsg);
  loginErrorMsg = '';
  bindLogin(app, handleLoginSuccess);
}

// 登录页表单是否还没被用户填写（用于配置迟到时安全补渲染，避免清掉已输入内容）
function loginFormUntouched() {
  const form = document.getElementById('password-login-form');
  if (!form) return true;
  const inputs = form.querySelectorAll('input');
  for (const i of inputs) if (i.value) return false;
  return true;
}

async function handleLoginSuccess(res) {
  if (res && res.token) setToken(res.token);

  // 登录响应里已带完整用户信息：先据此立刻进首页，账号统计与会话列表在后台补，
  // 避免“登录中…”按钮干等两三秒以上。
  if (res && res.user) {
    state.user = res.user;
    applyPrefs(state.user.prefs || {});
    state.profileCache.clear();
    clearApiCache();
    saveUserSnapshot();
    buildShell();
    bindSideUserOnce();
    navigate(deepLinkTarget());
    refreshConversations();
    connectWs();
  }

  let me = null;
  try {
    me = await api('/api/me', { silent: true });
  } catch (err) {
    toast('已登录，但读取账号信息失败：' + ((err && err.message) || '请刷新重试'), 'error');
    return;
  }
  if (!me || !me.user) return;

  state.user = me.user;
  state.stats = me.stats;
  saveUserSnapshot();
  if (!res || !res.user) {
    // 没有登录响应用户信息时（例如走了别的入口），用 /api/me 的结果补一次进入
    applyPrefs(state.user.prefs);
    state.profileCache.clear();
    buildShell();
    bindSideUserOnce();
    refreshConversations();
    connectWs();
    const h = location.hash;
    if (!h || h === '#' || h === '#/' || h === '#/login') navigate('#/home');
    else renderRoute();
  }
}

function handleUnauthorized() {
  if (!booted) return;
  const wasLoggedIn = !!state.user;
  clearToken();
  state.user = null;
  state.stats = null;
  state.conversations = [];
  state.unread = 0;
  state.incomingRequests = 0;
  state.profileCache.clear();
  closeWs(true);
  clearPrefs();
  clearApiCache();
  clearUserSnapshot();
  if (wasLoggedIn) toast('登录状态已失效，请重新登录', 'error');
  if (location.hash && location.hash !== '#/home') {
    try { history.replaceState(null, '', location.pathname); } catch (_) { /* ignore */ }
  }
  renderLoginView();
}

// ============================================================================
// 路由渲染
// ============================================================================

async function renderRoute() {
  if (!booted) return;
  if (!state.user) {
    renderLoginView();
    return;
  }
  const route = parseHash();
  if (route.name === 'login') {
    navigate('#/home');
    return;
  }
  currentRoute = route;
  const seq = ++renderSeq;
  if (currentView && typeof currentView.destroy === 'function') {
    try { currentView.destroy(); } catch (_) { /* ignore */ }
  }
  currentView = null;

  document.body.dataset.route = route.name;
  document.body.classList.toggle('chat-open', route.name === 'chat');
  updateShellNav(route);

  const page = document.getElementById('page');
  if (!page) return;
  window.scrollTo(0, 0);

  // 若 400ms 内新视图还没渲染出来，先把主区域换成加载骨架，
  // 否则用户会看到上一页的内容停在那里，误以为「点错页」或「页面没内容」。
  const loadingTimer = setTimeout(() => {
    if (seq !== renderSeq) return;
    const p = document.getElementById('page');
    if (p) p.innerHTML = '<div class="card page-loading"><span class="spinner"></span><span>加载中…</span></div>';
  }, 400);

  let view;
  try {
    switch (route.name) {
      case 'home':
        view = await renderHome(ctx, route.query);
        break;
      case 'categories': {
        // 旧分类页已并入首页，兼容旧链接并保留筛选参数
        const rawCat = route.query.category || '';
        const cid = rawCat ? resolveCategoryId(rawCat) : '';
        const qs = new URLSearchParams();
        if (cid) qs.set('category', cid);
        if (route.query.tab === 'hot') qs.set('tab', 'hot');
        if (route.query.kind === 'file' || route.query.kind === 'post') qs.set('kind', route.query.kind);
        if (route.query.q) qs.set('q', route.query.q);
        navigate('#/home' + (qs.toString() ? '?' + qs.toString() : ''));
        return;
      }
      case 'category': {
        const cid = resolveCategoryId(route.id);
        const qs = new URLSearchParams();
        if (cid) qs.set('category', cid);
        if (route.query.tab === 'hot') qs.set('tab', 'hot');
        if (route.query.kind === 'file' || route.query.kind === 'post') qs.set('kind', route.query.kind);
        if (route.query.q) qs.set('q', route.query.q);
        navigate('#/home' + (qs.toString() ? '?' + qs.toString() : ''));
        return;
      }
      case 'games': {
        // 桌游样式 + 模块按需加载（并发进行，二者都就绪后再渲染）
        const [, gamesMod] = await Promise.all([ensureGamesCss(), loadGamesModule()]);
        view = await gamesMod.renderGames(ctx, route.id, route.query);
        break;
      }
      case 'post': {
        const mod = await loadView('post');
        view = await mod.renderDetail(ctx, route.id);
        break;
      }
      case 'chats': {
        const mod = await loadView('chat');
        view = await mod.renderChats(ctx, '');
        break;
      }
      case 'chat': {
        const mod = await loadView('chat');
        view = await mod.renderChats(ctx, route.id);
        break;
      }
      case 'me': {
        const mod = await loadView('me');
        view = await mod.renderMe(ctx, route.query);
        break;
      }
      case 'user': {
        const mod = await loadView('user');
        view = await mod.renderUser(ctx, route.id);
        break;
      }
      case 'personalize': {
        const mod = await loadView('personalize');
        view = await mod.renderPersonalize(ctx);
        break;
      }
      case 'wallet': {
        const mod = await loadView('wallet');
        view = await mod.renderWallet(ctx, route.query);
        break;
      }
      case 'admin': {
        const mod = await loadView('admin');
        view = await mod.renderAdmin(ctx, route.query);
        break;
      }
      case 'download': {
        const mod = await loadView('download');
        view = await mod.renderDownload(ctx);
        break;
      }
      default:
        navigate('#/home');
        return;
    }
  } catch (err) {
    console.error('[route]', err);
    // 已经把动态模块重试过一次还失败，就别只留一句「加载失败」——
    // 给一个原地重试按钮（重拉当前路由，不清空登录态），页面总能显示出来
    view = {
      html: `<div class="card page-error">${emptyState('info', '页面加载失败', err.message || '请稍后重试', `
        <button class="btn btn-primary" type="button" data-retry-route>重新加载本页</button>
        <a class="btn btn-ghost" href="#/home">返回首页</a>`)}</div>`,
    };
  }

  if (seq !== renderSeq) return;
  if (!state.user) return;
  if (document.body.dataset.route !== route.name) return;

  clearTimeout(loadingTimer);
  page.innerHTML = view.html;
  currentView = view;
  const retryBtn = page.querySelector('[data-retry-route]');
  if (retryBtn) {
    retryBtn.addEventListener('click', () => {
      page.innerHTML = '<div class="card page-loading"><span class="spinner"></span><span>重新加载中…</span></div>';
      renderRoute();
    });
  }
  if (typeof view.mount === 'function') {
    try {
      await view.mount(page);
    } catch (err) {
      console.error('[mount]', err);
      toast('页面初始化出错：' + (err && err.message ? err.message : '未知错误'), 'error');
    }
  }
}

// ============================================================================
// WebSocket
// ============================================================================

function closeWs(silent = true) {
  wsClosedByUs = true;
  if (wsRetryTimer) { clearTimeout(wsRetryTimer); wsRetryTimer = null; }
  if (wsPingTimer) { clearInterval(wsPingTimer); wsPingTimer = null; }
  if (ws) {
    try { ws.onclose = null; ws.close(); } catch (_) { /* ignore */ }
    ws = null;
  }
  if (!silent) wsRetryDelay = 1500;
}

function scheduleWsRetry() {
  if (wsRetryTimer || wsClosedByUs || !state.user) return;
  const delay = wsRetryDelay;
  wsRetryDelay = Math.min(15000, Math.round(wsRetryDelay * 1.7));
  wsRetryTimer = setTimeout(() => {
    wsRetryTimer = null;
    if (!state.user || ws) return;
    connectWs();
  }, delay);
}

function connectWs() {
  if (!state.user) return;
  closeWs(true);
  wsClosedByUs = false;

  // 云端：订阅 Supabase Realtime 的用户频道（服务端广播，事件结构与本地 WS 一致）
  if (hasRealtime()) {
    ws = connectUserChannel({
      userId: state.user.id,
      onEvent: (data) => handleWs(data),
      onOpen: () => {
        wsRetryDelay = 1500;
        refreshConversations();
      },
      onClose: () => {
        if (wsClosedByUs || !state.user) return;
        ws = null;
        scheduleWsRetry();
      },
    });
    return;
  }

  // 本地：同源手写 WebSocket（node server.js）
  let sock;
  try {
    sock = new WebSocket(wsUrl('/ws'));
  } catch (_) {
    scheduleWsRetry();
    return;
  }
  ws = sock;
  sock.addEventListener('open', () => {
    if (ws !== sock) return;
    wsRetryDelay = 1500;
    if (wsPingTimer) clearInterval(wsPingTimer);
    wsPingTimer = setInterval(() => {
      if (ws && ws.readyState === 1) {
        try { ws.send(JSON.stringify({ type: 'ping' })); } catch (_) { /* ignore */ }
      }
    }, 25000);
    refreshConversations();
  });
  sock.addEventListener('message', (ev) => {
    if (ws !== sock) return;
    let data;
    try { data = JSON.parse(ev.data); } catch (_) { return; }
    handleWs(data);
  });
  sock.addEventListener('close', () => {
    if (ws !== sock) return;
    ws = null;
    if (wsPingTimer) { clearInterval(wsPingTimer); wsPingTimer = null; }
    if (!wsClosedByUs && state.user) scheduleWsRetry();
  });
  sock.addEventListener('error', () => {
    try { sock.close(); } catch (_) { /* ignore */ }
  });
}

function excerptText(text, max = 28) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  const chars = Array.from(clean);
  return chars.length > max ? chars.slice(0, max).join('') + '…' : clean;
}

function messagePreviewText(msg) {
  if (!msg) return '';
  if (msg.type === 'system') return msg.text || '';
  if (msg.type === 'image') return '[图片]';
  if (msg.type === 'video') return '[视频]';
  if (msg.type === 'voice') return '[语音]';
  if (msg.type === 'transfer') {
    const t = msg.transfer || {};
    return `[转账] ¥${t.amount || '0.00'}${t.status === 'received' ? ' · 已收款' : ''}`;
  }
  return msg.text || '';
}

function handleWs(data) {
  if (!data || !data.type) return;
  if (data.type === 'pong') return;

  let handled = false;
  if (currentView && typeof currentView.onWs === 'function') {
    try { handled = currentView.onWs(data) === true; } catch (err) { console.error('[ws-view]', err); }
  }

  switch (data.type) {
    case 'notice':
      toast(data.text || '你有新的消息通知', 'info', 3600);
      refreshConversations();
      break;
    case 'friend_request':
      toast(`收到来自 ${(data.request && data.request.from && data.request.from.nickname) || '同学'} 的好友申请`, 'info', 3400);
      refreshConversations();
      break;
    case 'friend_accepted':
      toast(`${(data.user && data.user.nickname) || '对方'} 通过了你的好友申请，可以开始聊天啦`, 'success', 3400);
      refreshConversations();
      refreshMe();
      break;
    case 'friend_rejected':
      refreshConversations();
      break;
    case 'conversations_changed':
      refreshConversations();
      break;
    case 'message': {
      const mine = !!(data.message && data.message.senderId && state.user && data.message.senderId === state.user.id);
      if (!handled) {
        refreshConversations();
        if (!mine && data.message) {
          const convName = (data.conversation && data.conversation.name) || '新消息';
          const preview = messagePreviewText(data.message);
          toast(`${convName}：${excerptText(preview)}`, 'message', 3200);
        }
      }
      break;
    }
    case 'message_updated': {
      if (!handled) {
        refreshConversations();
        const t = data.message && data.message.transfer;
        if (t && t.status === 'received' && state.user && data.message.senderId === state.user.id) {
          const convName = (data.conversation && data.conversation.name) || '聊天';
          toast(`${convName}：对方已确认收款 ¥${t.amount}`, 'success', 3200);
        }
      }
      break;
    }
    default:
      break;
  }
}

// ============================================================================
// 全局上下文方法
// ============================================================================

async function refreshCategories() {
  try {
    // 栏目列表变动极少：缓存 1 分钟并落本地，切页/重开都不必等接口
    const res = await api('/api/categories', { silent: true, cacheMs: 60000, persist: true, retries: 2 });
    state.categories = res.categories || [];
    return state.categories;
  } catch (_) {
    return state.categories;
  }
}

// 会话列表会被 WS 事件成串触发：800ms 内的多次刷新合并成一次，避免同一秒打十几次接口
let convRefreshTimer = null;
let convRefreshAt = 0;

async function refreshConversations({ force = false } = {}) {
  if (!state.user) return;
  const now = Date.now();
  if (!force && now - convRefreshAt < 800) {
    if (!convRefreshTimer) {
      convRefreshTimer = setTimeout(() => {
        convRefreshTimer = null;
        refreshConversations({ force: true });
      }, 800);
    }
    return;
  }
  convRefreshAt = now;
  try {
    const res = await api('/api/conversations', { silent: true, cacheMs: 3000, retries: 1 });
    state.conversations = res.conversations || [];
    state.unread = res.totalUnread || 0;
    state.incomingRequests = res.incomingRequests || 0;
    updateNavBadges();
  } catch (err) {
    if (err && err.status === 401) handleUnauthorized();
  }
}

async function refreshMe() {
  if (!state.user) return;
  try {
    const res = await api('/api/me', { silent: true, retries: 2 });
    applyPrefs(res.user.prefs);
    state.user = res.user;
    state.stats = res.stats;
    saveUserSnapshot();
    updateSidebarUser();
  } catch (err) {
    if (err && err.status === 401) handleUnauthorized();
  }
}

async function logout() {
  const ok = await confirmDialog({
    title: '退出登录',
    text: '确定要退出当前账号吗？',
    confirmText: '退出登录',
    danger: true,
  });
  if (!ok) return;
  try {
    await api('/api/auth/logout', { method: 'POST', silent: true });
  } catch (_) { /* ignore */ }
  clearToken();
  state.user = null;
  state.stats = null;
  state.conversations = [];
  state.unread = 0;
  state.incomingRequests = 0;
  state.profileCache.clear();
  closeWs(true);
  clearPrefs();
  clearApiCache();
  clearUserSnapshot();
  loginErrorMsg = '';
  if (location.hash || location.search) {
    try { history.replaceState(null, '', location.pathname); } catch (_) { /* ignore */ }
  }
  renderLoginView();
  toast('已退出登录', 'success');
}

ctx.navigate = navigate;
ctx.refreshMe = refreshMe;
ctx.refreshCategories = refreshCategories;
ctx.refreshConversations = refreshConversations;
ctx.logout = logout;
ctx.openComposer = openComposerLazy;
ctx.updateNavBadges = updateNavBadges;
ctx.updateSidebarUser = updateSidebarUser;

// ============================================================================
// 启动
// ============================================================================

function registerSw() {
  if (!('serviceWorker' in navigator)) return;
  const secure = typeof window.isSecureContext === 'boolean'
    ? window.isSecureContext
    : location.protocol === 'https:';
  if (!secure) return;
  try {
    // Service Worker 必须同源注册：app.js 本体可能来自 jsDelivr CDN（import.meta.url 是 CDN 地址），
    // 所以这里按页面地址解析，拿到的始终是站点自己的 ./sw.js。
    const swUrl = new URL('./sw.js', location.href).href;
    navigator.serviceWorker.register(swUrl, { updateViaCache: 'none' })
      .then((reg) => { try { reg.update(); } catch (_) { /* ignore */ } })
      .catch(() => { /* ignore */ });
  } catch (_) { /* ignore */ }
}

async function boot() {
  let deepLinkHash = '';
  try {
    const route = parseHash();
    // 记住深链（例如桌游邀请链接 #/games/chess?room=ABCDEF），登录后要回到这个页面
    if (route.name && route.name !== 'home' && route.name !== 'login') {
      deepLinkHash = location.hash;
      sessionStorage.setItem('cc_deeplink', deepLinkHash);
    }
    if (route.query.token) {
      setToken(route.query.token);
    }
    if (route.query.login_error) {
      loginErrorMsg = route.query.login_error;
    }
    // 只清掉 hash 里的 token / 错误参数，其它 hash（桌游房间邀请链接）必须原样保留
    if (route.query.token || route.query.login_error) {
      const kept = new URLSearchParams(route.query);
      kept.delete('token');
      kept.delete('login_error');
      const qs = kept.toString();
      const path = '/' + route.name + (route.id ? '/' + route.id : '');
      history.replaceState(null, '', location.pathname + location.search + '#' + path + (qs ? '?' + qs : ''));
    }
  } catch (_) { /* ignore */ }
  const entryTarget = deepLinkHash || sessionStorage.getItem('cc_deeplink') || '#/home';

  // 0 秒出壳：本地有 token 且存过账号快照时，直接用快照把 Shell 与当前页面画出来，
  // /api/me 只在后台校准账号信息。网络再慢也不会卡在启动画面（原来最多要白等 6 秒）。
  const snapshot = getToken() ? readUserSnapshot() : null;
  if (snapshot) {
    state.user = snapshot.user;
    state.stats = snapshot.stats;
    try { applyPrefs(state.user.prefs || {}); } catch (_) { /* ignore */ }
    fastShell = true;
  }

  // 进站一次拿齐：面板配置 + 登录态 + 首屏 feed + 未读会话。
  // 云端冷启动（1.5–2.5 秒）是每「个」请求都要付一次的固定成本，
  // 原来打开首页要打 4 个接口（config / me / feed / conversations），
  // 并行也只是各自各付一次；合并成一个 /api/boot 后整页只付一次冷启动。
  const bootLimit = entryTarget.startsWith('#/home') ? 20 : 1;
  const feedPath = '/api/feed?tab=latest&limit=' + bootLimit;
  const bootData = api('/api/boot?tab=latest&limit=' + bootLimit, { silent: true, retries: 2 })
    .catch(() => null)
    .then((b) => {
      if (!b) return {};
      // 顺手把 feed / conversations 塞进缓存：首页与聊天角标复用同一份，不再多发请求
      if (b.feed) seedApiCache(feedPath, b.feed, true);
      if (b.conversations) seedApiCache('/api/conversations', b.conversations, false);
      return b;
    });

  const applyConfig = (cfg) => {
    if (!cfg) return cfg;
    state.authConfig = cfg;
    // 登录页已渲染但当时还没拿到配置（少了密码/邀请码字段）时，补一次渲染
    if (!state.user && document.body.dataset.route === 'login' && loginFormUntouched()) {
      renderLoginView();
    }
    return cfg;
  };

  const cfgTask = bootData.then((b) => {
    if (b.config) return applyConfig(b.config);
    // 聚合接口没给（老服务端或偶发失败）时退回单独取
    return api('/api/auth/config', { silent: true, cacheMs: 5 * 60 * 1000, persist: true, retries: 1 })
      .then(applyConfig).catch(() => null);
  });

  let meNetworkError = false;
  let meStatus = 0;
  const meTask = bootData.then((b) => {
    if (b.me && b.me.user) return b.me;
    // 聚合整体失败：退回单取 /api/me，保留原来的「网络抖动 vs 登录失效」判定
    if (!b.config) {
      return api('/api/me', { silent: true, cacheMs: 15000, persist: true, retries: 2 }).catch((err) => {
        meStatus = (err && err.status) || 0;
        meNetworkError = !meStatus;
        return null;
      });
    }
    // 聚合成功但没登录态：拿着 token 却没拿到 = 会话已失效
    if (getToken()) { meStatus = 401; meNetworkError = false; }
    return null;
  });

  // 本地还存着 token 却拿不到 /api/me（多半是网络抖动，而不是登录失效）：
  // 后台再补几轮，成功就自动进站，避免用户被莫名其妙踢回登录页。
  const retryMeForSession = (attempt) => {
    if (state.user || !getToken()) return;
    const wait = 4000 * attempt;
    setTimeout(() => {
      if (state.user || !getToken()) return;
      api('/api/me', { silent: true, retries: 2 }).then((me) => {
        if (me && me.user) {
          enterAsUser(me);
        } else if (attempt < 4) {
          retryMeForSession(attempt + 1);
        }
      }).catch(() => {
        if (attempt < 4) retryMeForSession(attempt + 1);
      });
    }, wait);
  };

  const enterAsUser = (me) => {
    state.user = me.user;
    state.stats = me.stats;
    applyPrefs(state.user.prefs || {});
    saveUserSnapshot();
    buildShell();
    bindSideUserOnce();
    navigate(entryTarget);
    refreshConversations();
    connectWs();
  };

  if (fastShell) {
    // 壳和页面已经画好，这里只做后台校准：
    // 账号信息变了就刷新侧栏；token 真失效了才回登录页。
    meTask.then((me) => {
      if (me && me.user) {
        state.user = me.user;
        state.stats = me.stats;
        applyPrefs(state.user.prefs || {});
        saveUserSnapshot();
        updateSidebarUser();
        updateNavBadges();
        refreshConversations();
        return;
      }
      if (meNetworkError) { retryMeForSession(1); return; }
      if (meStatus === 401) handleUnauthorized();
    });
  } else {
    const meQuick = await Promise.race([
      meTask,
      new Promise((resolve) => setTimeout(() => resolve(undefined), 2500)),
    ]);

    if (meQuick === undefined) {
      // 登录态接口太慢：先出登录页，等它回来再自动进入
      meTask.then((me) => {
        if (me && me.user) enterAsUser(me);
        else retryMeForSession(1);
      });
      state.user = null;
    } else if (meQuick && meQuick.user) {
      state.user = meQuick.user;
      state.stats = meQuick.stats;
      saveUserSnapshot();
    } else {
      state.user = null;
      if (meNetworkError) retryMeForSession(1);
    }
  }

  if (state.user) {
    applyPrefs(state.user.prefs);
    buildShell();
    bindSideUserOnce();
  }

  booted = true;
  window.addEventListener('hashchange', renderRoute);
  window.addEventListener('cc:unauthorized', handleUnauthorized);
  window.addEventListener('online', () => { if (state.user && !ws) connectWs(); });

  // 滚动期间临时关掉吸顶栏/卡片的毛玻璃：毛玻璃要每帧对它背后的内容做一次高斯模糊，
  // 滚动时背后是持续变化的列表，这一层就变成「每帧重算」的固定开销，笔记本核显上直接掉帧。
  // 停下来 180ms 再复原，视觉上几乎无感，滚动手感明显变顺。
  let scrollIdleTimer = 0;
  window.addEventListener('scroll', () => {
    if (!scrollIdleTimer) document.body.classList.add('cc-scrolling');
    clearTimeout(scrollIdleTimer);
    scrollIdleTimer = setTimeout(() => {
      scrollIdleTimer = 0;
      document.body.classList.remove('cc-scrolling');
    }, 180);
  }, { passive: true });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.user) {
      if (!ws) connectWs();
      refreshConversations();
    }
  });

  // 先把页面画出来（首页自身会并行拉栏目与内容），会话列表与实时连接随后补。
  // 例外：本地没有可用的 feed 缓存时（刚登录 / 刚清过缓存），等聚合接口回来再进站——
  // 它本身就带着 feed，先渲染反而会再发一次同样的请求，冷启动时白多等一两秒。
  if (state.user && !hasApiCache(feedPath, 60000, true)) {
    await Promise.race([bootData, new Promise((r) => setTimeout(r, 4000))]);
  }
  await renderRoute();
  if (state.user) {
    refreshConversations();
    connectWs();
  }
  registerSw();
  // 首屏画完、主线程空闲之后，才去补桌游资源与 SW 的其余预缓存，
  // 避免它们和首屏抢跨境带宽（手机上就是「页面出来了但滚动发涩」的根源之一）
  warmHeavyOnIdle();
  // 手机上（安卓 / 苹果）空闲后提示一次「装到桌面」，不确定要不要装的同学就点掉，7 天不再打扰
  import('./install-tip.js').then((m) => m.initInstallTip && m.initInstallTip()).catch(() => {});
}

boot().catch((err) => {
  console.error('[boot]', err);
  const app = document.getElementById('app');
  if (app) {
    app.innerHTML = `<div class="card page-error">${emptyState('info', '页面加载失败', (err && err.message) || '请刷新页面重试', `<button class="btn btn-primary" onclick="location.reload()">刷新页面</button>`)}</div>`;
  }
});
