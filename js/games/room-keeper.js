// 房间托管：房主离开桌游页（去首页 / 帖子 / 聊天）后，房间不掉线
// 做法：不销毁桌游子视图，把它的 DOM 整个挪进屏幕外的隐藏容器，
// 定时器、Realtime 连接、大厅广播继续跑；站内右下角留一个「托管中」浮标，点一下回来。
// 同时负责「房间满员」的全局弹窗提醒（房主在别的页面也能看到）。

import { icon, escapeHtml } from '../ui.js';

// 状态统一放在 window 上的一份单例里：本站首页/桌游页现在会同时出现
// 「同源模块」和「jsDelivr CDN 模块」两套图（漏网时同一个文件可能各装一份），
// 各自模块级变量会各存各的 Map，导致「托管了但点回来找不到房间」。
// 只要把 Map / 浮标节点挂到 window 上共享，多份实例也只会有一份托管状态。
const REG_KEY = '__ccRoomKeeperReg';
function reg() {
  const g = typeof window !== 'undefined' ? window : globalThis;
  if (!g[REG_KEY]) {
    g[REG_KEY] = { parked: new Map(), holder: null, chip: null, full: null, fullKey: '' };
  }
  return g[REG_KEY];
}

// 样式内联注入：托管浮标 / 满员弹窗是 body 级 UI，不依赖 games.css 是否已加载
const STYLE_ID = 'cc-room-keeper-style';
const CSS = `
.cc-room-chip{position:fixed;right:14px;bottom:18px;z-index:2147482000;width:min(268px,calc(100vw - 28px));
  padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.97);color:#111827;
  border:1px solid rgba(17,24,39,.08);box-shadow:0 12px 32px rgba(15,23,42,.18);font-size:12px;line-height:1.5}
.cc-room-chip-head{display:flex;align-items:center;gap:6px;font-weight:800;font-size:12.5px;margin-bottom:6px}
.cc-room-chip-head svg{width:14px;height:14px}
.cc-room-chip-list{display:flex;flex-direction:column;gap:6px}
.cc-room-chip-row{display:flex;align-items:center;gap:8px}
.cc-room-chip-code{font-family:ui-monospace,Menlo,Consolas,monospace;font-weight:800;letter-spacing:.08em;font-size:12.5px;color:#0f172a}
.cc-room-chip-go{flex:1;text-align:center;padding:5px 8px;border-radius:9px;background:#2563eb;color:#fff;
  font-weight:700;text-decoration:none;font-size:12px}
.cc-room-chip-close{width:22px;height:22px;border:none;border-radius:50%;background:rgba(17,24,39,.07);
  color:#6b7280;font-size:14px;line-height:1;cursor:pointer}
.cc-room-chip-note{margin:7px 0 0;font-size:11px;color:#6b7280}
.cc-room-full{position:fixed;inset:0;z-index:2147482100;display:flex;align-items:center;justify-content:center;
  padding:20px;background:rgba(15,23,42,.5);backdrop-filter:blur(3px)}
.cc-room-full-card{width:min(360px,100%);padding:22px 20px 18px;border-radius:20px;background:#fff;text-align:center;
  box-shadow:0 24px 60px rgba(15,23,42,.32);animation:ccRoomFullIn .18s ease-out}
.cc-room-full-emoji{display:block;font-size:34px;line-height:1;margin-bottom:8px}
.cc-room-full-card .eyebrow{font-size:10.5px;letter-spacing:.14em;font-weight:800;color:#94a3b8}
.cc-room-full-card h2{margin:6px 0 8px;font-size:19px;line-height:1.35;color:#0f172a}
.cc-room-full-card p{margin:0 0 16px;font-size:12.5px;line-height:1.6;color:#475569}
.cc-room-full-actions{display:flex;gap:8px;justify-content:center}
@keyframes ccRoomFullIn{from{opacity:0;transform:translateY(10px) scale(.97)}to{opacity:1;transform:none}}
@media (max-width:640px){.cc-room-chip{right:10px;bottom:calc(14px + env(safe-area-inset-bottom,0px))}}
`;

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = CSS;
  document.head.appendChild(st);
}

function ensureHolder() {
  const r = reg();
  if (r.holder && document.body.contains(r.holder)) return r.holder;
  r.holder = document.createElement('div');
  r.holder.id = 'cc-room-holder';
  r.holder.setAttribute('aria-hidden', 'true');
  r.holder.style.cssText = 'position:fixed;left:-30000px;top:0;width:1280px;height:960px;overflow:hidden;pointer-events:none;opacity:0.01;';
  document.body.appendChild(r.holder);
  return r.holder;
}

export function gameRoomKey(gameId, code) {
  return `${String(gameId || '')}:${String(code || '').toUpperCase()}`;
}

export function parkShell(entry) {
  const r = reg();
  const key = gameRoomKey(entry.gameId, entry.code);
  const old = r.parked.get(key);
  if (old && old.el !== entry.el) {
    try { old.shell.destroy(); } catch (err) { console.error('[keeper] drop old', err); }
  }
  ensureHolder().appendChild(entry.el);
  r.parked.set(key, {
    key,
    gameId: entry.gameId,
    code: String(entry.code || '').toUpperCase(),
    el: entry.el,
    shell: entry.shell,
    child: entry.child,
    title: entry.title || '',
    parkedAt: Date.now(),
  });
  renderChip();
  return key;
}

export function takeParkedShell(gameId, code) {
  const r = reg();
  const key = gameRoomKey(gameId, code);
  const entry = r.parked.get(key);
  if (!entry) return null;
  r.parked.delete(key);
  renderChip();
  return entry;
}

export function peekParkedShell(gameId) {
  for (const entry of reg().parked.values()) {
    if (entry.gameId === gameId) return entry;
  }
  return null;
}

export function dropParkedShell(key, { destroy = true } = {}) {
  const r = reg();
  const entry = r.parked.get(key);
  if (!entry) return;
  r.parked.delete(key);
  if (destroy) {
    try { entry.shell.destroy(); } catch (err) { console.error('[keeper] destroy', err); }
  }
  renderChip();
}

function roomHref(entry) {
  return `#/games/${encodeURIComponent(entry.gameId)}?room=${encodeURIComponent(entry.code)}`;
}

function renderChip() {
  const r = reg();
  ensureStyles();
  if (!r.parked.size) {
    if (r.chip && r.chip.parentNode) r.chip.parentNode.removeChild(r.chip);
    r.chip = null;
    return;
  }
  const list = Array.from(r.parked.values());
  if (!r.chip || !document.body.contains(r.chip)) {
    // 别的模块实例可能已经建过同 id 的浮标，直接复用，避免同屏出现两个
    r.chip = document.getElementById('cc-room-chip') || document.createElement('div');
    r.chip.id = 'cc-room-chip';
    r.chip.className = 'cc-room-chip';
    if (!r.chip.parentNode) document.body.appendChild(r.chip);
  }
  r.chip.innerHTML = `<div class="cc-room-chip-head">${icon('users')}<b>${r.parked.size > 1 ? `${r.parked.size} 间房间托管中` : '房间托管中'}</b></div>
    <div class="cc-room-chip-list">
      ${list.map((entry) => `<div class="cc-room-chip-row" data-room-key="${escapeHtml(entry.key)}">
        <span class="cc-room-chip-code">${escapeHtml(entry.code)}</span>
        <a class="cc-room-chip-go" href="${roomHref(entry)}">返回房间</a>
        <button class="cc-room-chip-close" type="button" data-close-key="${escapeHtml(entry.key)}" aria-label="解散房间">×</button>
      </div>`).join('')}
    </div>
    <p class="cc-room-chip-note">房主留在校园圈里房间就不掉线</p>`;
  r.chip.querySelectorAll('[data-close-key]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropParkedShell(btn.dataset.closeKey);
    });
  });
}

// ---------------------------------------------------------------------------
// 房间满员提醒
// ---------------------------------------------------------------------------

export function notifyRoomFull(opts) {
  const r = reg();
  ensureStyles();
  const key = gameRoomKey(opts.gameId, opts.code);
  const existing = r.full && document.body.contains(r.full) ? r.full : document.getElementById('cc-room-full');
  if (existing && r.fullKey === key) return;
  closeRoomFull();
  r.fullKey = key;
  r.full = document.createElement('div');
  r.full.id = 'cc-room-full';
  r.full.className = 'cc-room-full';
  r.full.innerHTML = `<div class="cc-room-full-card" role="alertdialog" aria-label="房间已满员">
      <span class="cc-room-full-emoji">🎉</span>
      <span class="eyebrow">ROOM FULL</span>
      <h2>房间已满员 ${Number(opts.humans) || Number(opts.capacity) || 0} / ${Number(opts.capacity) || 0}</h2>
      <p>${escapeHtml(opts.title || '桌游房间')} · 房间码 <b>${escapeHtml(String(opts.code || '').toUpperCase())}</b>${opts.parked ? '（当前在后台托管）' : ''}，可以开始发牌 / 开局了。</p>
      <div class="cc-room-full-actions">
        <a class="btn btn-primary" href="#/games/${encodeURIComponent(opts.gameId)}?room=${encodeURIComponent(String(opts.code || '').toUpperCase())}">${icon('users')}<span>回到房间</span></a>
        <button class="btn btn-ghost" type="button" data-full-close>知道了</button>
      </div>
    </div>`;
  document.body.appendChild(r.full);
  r.full.querySelector('[data-full-close]').addEventListener('click', () => closeRoomFull());
  r.full.addEventListener('click', (e) => {
    if (e.target === r.full) closeRoomFull();
  });
}

export function closeRoomFull() {
  const r = reg();
  const el = (r.full && r.full.parentNode) ? r.full : document.getElementById('cc-room-full');
  if (el && el.parentNode) el.parentNode.removeChild(el);
  r.full = null;
  r.fullKey = '';
}

export function resetRoomFull(code) {
  const r = reg();
  if (!r.fullKey) return;
  if (!code || r.fullKey.endsWith(':' + String(code).toUpperCase())) closeRoomFull();
}

export function hasParked(gameId) {
  return !!peekParkedShell(gameId);
}
