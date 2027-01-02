// 房间托管：房主离开桌游页（去首页 / 帖子 / 聊天）后，房间不掉线
// 做法：不销毁桌游子视图，把它的 DOM 整个挪进屏幕外的隐藏容器，
// 定时器、Realtime 连接、大厅广播继续跑；站内右下角留一个「托管中」浮标，点一下回来。
// 同时负责「房间满员」的全局弹窗提醒（房主在别的页面也能看到）。

import { icon, escapeHtml } from '../ui.js';

const parked = new Map(); // key = `${gameId}:${CODE}`
let holderEl = null;
let chipEl = null;
let fullEl = null;
let fullKey = '';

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
  if (holderEl && document.body.contains(holderEl)) return holderEl;
  holderEl = document.createElement('div');
  holderEl.id = 'cc-room-holder';
  holderEl.setAttribute('aria-hidden', 'true');
  holderEl.style.cssText = 'position:fixed;left:-30000px;top:0;width:1280px;height:960px;overflow:hidden;pointer-events:none;opacity:0.01;';
  document.body.appendChild(holderEl);
  return holderEl;
}

export function gameRoomKey(gameId, code) {
  return `${String(gameId || '')}:${String(code || '').toUpperCase()}`;
}

export function parkShell(entry) {
  const key = gameRoomKey(entry.gameId, entry.code);
  const old = parked.get(key);
  if (old && old.el !== entry.el) {
    try { old.shell.destroy(); } catch (err) { console.error('[keeper] drop old', err); }
  }
  ensureHolder().appendChild(entry.el);
  parked.set(key, {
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
  const key = gameRoomKey(gameId, code);
  const entry = parked.get(key);
  if (!entry) return null;
  parked.delete(key);
  renderChip();
  return entry;
}

export function peekParkedShell(gameId) {
  for (const entry of parked.values()) {
    if (entry.gameId === gameId) return entry;
  }
  return null;
}

export function dropParkedShell(key, { destroy = true } = {}) {
  const entry = parked.get(key);
  if (!entry) return;
  parked.delete(key);
  if (destroy) {
    try { entry.shell.destroy(); } catch (err) { console.error('[keeper] destroy', err); }
  }
  renderChip();
}

function roomHref(entry) {
  return `#/games/${encodeURIComponent(entry.gameId)}?room=${encodeURIComponent(entry.code)}`;
}

function renderChip() {
  ensureStyles();
  if (!parked.size) {
    if (chipEl && chipEl.parentNode) chipEl.parentNode.removeChild(chipEl);
    chipEl = null;
    return;
  }
  const list = Array.from(parked.values());
  if (!chipEl || !document.body.contains(chipEl)) {
    chipEl = document.createElement('div');
    chipEl.id = 'cc-room-chip';
    chipEl.className = 'cc-room-chip';
    document.body.appendChild(chipEl);
  }
  chipEl.innerHTML = `<div class="cc-room-chip-head">${icon('users')}<b>${parked.size > 1 ? `${parked.size} 间房间托管中` : '房间托管中'}</b></div>
    <div class="cc-room-chip-list">
      ${list.map((entry) => `<div class="cc-room-chip-row" data-room-key="${escapeHtml(entry.key)}">
        <span class="cc-room-chip-code">${escapeHtml(entry.code)}</span>
        <a class="cc-room-chip-go" href="${roomHref(entry)}">返回房间</a>
        <button class="cc-room-chip-close" type="button" data-close-key="${escapeHtml(entry.key)}" aria-label="解散房间">×</button>
      </div>`).join('')}
    </div>
    <p class="cc-room-chip-note">房主留在校园圈里房间就不掉线</p>`;
  chipEl.querySelectorAll('[data-close-key]').forEach((btn) => {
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
  ensureStyles();
  const key = gameRoomKey(opts.gameId, opts.code);
  if (fullEl && fullKey === key && document.body.contains(fullEl)) return;
  closeRoomFull();
  fullKey = key;
  fullEl = document.createElement('div');
  fullEl.className = 'cc-room-full';
  fullEl.innerHTML = `<div class="cc-room-full-card" role="alertdialog" aria-label="房间已满员">
      <span class="cc-room-full-emoji">🎉</span>
      <span class="eyebrow">ROOM FULL</span>
      <h2>房间已满员 ${Number(opts.humans) || Number(opts.capacity) || 0} / ${Number(opts.capacity) || 0}</h2>
      <p>${escapeHtml(opts.title || '桌游房间')} · 房间码 <b>${escapeHtml(String(opts.code || '').toUpperCase())}</b>${opts.parked ? '（当前在后台托管）' : ''}，可以开始发牌 / 开局了。</p>
      <div class="cc-room-full-actions">
        <a class="btn btn-primary" href="#/games/${encodeURIComponent(opts.gameId)}?room=${encodeURIComponent(String(opts.code || '').toUpperCase())}">${icon('users')}<span>回到房间</span></a>
        <button class="btn btn-ghost" type="button" data-full-close>知道了</button>
      </div>
    </div>`;
  document.body.appendChild(fullEl);
  fullEl.querySelector('[data-full-close]').addEventListener('click', () => closeRoomFull());
  fullEl.addEventListener('click', (e) => {
    if (e.target === fullEl) closeRoomFull();
  });
}

export function closeRoomFull() {
  if (fullEl && fullEl.parentNode) fullEl.parentNode.removeChild(fullEl);
  fullEl = null;
  fullKey = '';
}

export function resetRoomFull(code) {
  if (!fullKey) return;
  if (!code || fullKey.endsWith(':' + String(code).toUpperCase())) closeRoomFull();
}

export function hasParked(gameId) {
  return !!peekParkedShell(gameId);
}
