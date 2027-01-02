// 通用 UI 工具：图标、头像、时间格式化、弹窗、Toast

import { assetUrl } from './config.js';

export function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ICON_PATHS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h5v-6h4v6h5V9.5"/>',
  grid: '<rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/>',
  chat: '<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l1.8-3.6A8.5 8.5 0 1 1 21 11.5z"/><path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9"/><path d="M16 3.1a4 4 0 0 1 0 7.8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
  comment: '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  download: '<path d="M12 3v12m0 0 4.5-4.5M12 15l-4.5-4.5M4 20h16"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  next: '<path d="m9 18 6-6-6-6"/>',
  send: '<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3z"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3M8 21h8"/>',
  wallet: '<path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-2"/><path d="M21 12h-5a2.5 2.5 0 0 0 0 5h5z"/>',
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="7" y="5" width="3.5" height="14" rx="1" fill="currentColor" stroke="none"/><rect x="13.5" y="5" width="3.5" height="14" rx="1" fill="currentColor" stroke="none"/>',
  paperclip: '<path d="m21.4 11.1-9.2 9.2a5.5 5.5 0 0 1-7.8-7.8l9.2-9.2a3.7 3.7 0 0 1 5.2 5.2L9.6 18a1.8 1.8 0 0 1-2.6-2.6l8.5-8.5"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<path d="m20 6-11 11-5-5"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
  smile: '<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><path d="M9 9h.01M15 9h.01"/>',
  sparkles: '<path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  monitor: '<rect x="2.5" y="4" width="19" height="12.5" rx="2"/><path d="M8.5 20.5h7M12 16.5v4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
  refresh: '<path d="M21 12a9 9 0 0 1-9 9 9 9 0 0 1-7.5-4"/><path d="M3 12a9 9 0 0 1 9-9 9 9 0 0 1 7.5 4"/><path d="M21 3v5h-5M3 21v-5h5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  compose: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M2 12h2.5M19.5 12H22M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18h1.2a2.2 2.2 0 0 0 1.5-3.8 1.6 1.6 0 0 1 1.2-2.7H18a3.8 3.8 0 0 0 3-6.1A9 9 0 0 0 12 3z"/><circle cx="7.8" cy="10.2" r="1"/><circle cx="12" cy="7.2" r="1"/><circle cx="16.4" cy="10" r="1"/>',
  crown: '<path d="m3 7 4.6 4L12 4l4.4 7L21 7l-1.8 11H4.8z"/><path d="M5 21h14"/>',
  frame: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="10" r="3"/><path d="M6.5 19c1-2.4 3-3.6 5.5-3.6s4.5 1.2 5.5 3.6"/>',
  star: '<path d="m12 2.8 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.6l-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9z"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  pin: '<path d="M12 17v5"/><path d="M9 3h6l-1 7 3 3H7l3-3-1-7z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/><path d="m9 15 2 2 4-4"/>',
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v4a5 5 0 0 1-10 0z"/><path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3"/>',
  dice: '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="15.5" cy="8.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="8.5" cy="15.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r="1.1" fill="currentColor" stroke="none"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  bot: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V4M8 4h8"/><circle cx="9" cy="14" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="14" r="1.2" fill="currentColor" stroke="none"/>',
};

export function icon(name, cls = '') {
  const body = ICON_PATHS[name] || ICON_PATHS.info;
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

// 静态资源域名：图片等资源走 CDN，html 里的 <img src> 不会跟着模块走，所以这里写成绝对地址。
// 用 import.meta.url 反推当前这份模块所在的根目录（CDN 上是发版标签、本地开发是 localhost），
// 这样每次发版换标签时图片自动跟着换，不会像写死 @gh-pages 那样拿到旧标签/未预热的副本。
const ASSET_ROOT = new URL('../', import.meta.url).href;
export const ASSET_BASE = ASSET_ROOT;
export const EMBLEM_URL = `${ASSET_BASE}icons/school-emblem.png`;

// 学校品牌标记：统一使用校徽图片
export function brandMarkHtml(size = 'md', extra = '') {
  const sizeCls = size && size !== 'md' ? ` brand-mark-${size}` : '';
  const cls = `brand-mark${sizeCls}${extra ? ' ' + extra : ''}`;
  return `<span class="${cls}"><img src="${EMBLEM_URL}" alt="芜湖一中校徽" draggable="false"></span>`;
}

// 简单的 QQ 企鹅风格标志
export function qqLogo(size = 44) {
  return `<svg class="qq-logo" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true">
    <defs>
      <linearGradient id="qbg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#38bdf8"/><stop offset="1" stop-color="#2563eb"/>
      </linearGradient>
    </defs>
    <rect x="2" y="2" width="60" height="60" rx="18" fill="url(#qbg)"/>
    <ellipse cx="32" cy="34" rx="16" ry="19" fill="#fff"/>
    <ellipse cx="32" cy="39" rx="10" ry="12" fill="#e8eefc"/>
    <path d="M17 30c-5 3-7 9-4 12 2 2 5 1 7-1M47 30c5 3 7 9 4 12-2 2-5 1-7-1" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>
    <ellipse cx="32" cy="46" rx="12" ry="8" fill="#fff"/>
    <ellipse cx="26" cy="27" rx="2.6" ry="3.6" fill="#1e293b"/>
    <ellipse cx="38" cy="27" rx="2.6" ry="3.6" fill="#1e293b"/>
    <circle cx="26.8" cy="25.8" r="1" fill="#fff"/>
    <circle cx="38.8" cy="25.8" r="1" fill="#fff"/>
    <path d="M26 33c2.5-2 9.5-2 12 0-1 3-4 4-6 4s-5-1-6-4z" fill="#fbbf24"/>
    <path d="M29 51c2 1.6 4 1.6 6 0" fill="none" stroke="#fbbf24" stroke-width="2.4" stroke-linecap="round"/>
  </svg>`;
}

// ---------------- 个性化装扮：元数据 / 规范化 / 应用 ----------------

export const DEFAULT_PREFS = Object.freeze({
  theme: 'indigo',
  mode: 'light',
  frame: 'none',
  banner: 'aurora',
  title: '',
  bubble: 'classic',
  effects: 'none',
});

export const PREF_THEMES = [
  { id: 'indigo', name: '校徽蓝', color: '#0099ff', color2: '#12b7f5' },
  { id: 'sakura', name: '樱花粉黛', color: '#ec4899', color2: '#fb7185' },
  { id: 'mint', name: '薄荷青柠', color: '#10b981', color2: '#2dd4bf' },
  { id: 'ocean', name: '深海蔚蓝', color: '#0ea5e9', color2: '#3b82f6' },
  { id: 'sunset', name: '落日橘光', color: '#f97316', color2: '#fb7185' },
  { id: 'lemon', name: '柠檬奶黄', color: '#c28300', color2: '#f59e0b' },
];

export const PREF_FRAMES = [
  { id: 'none', name: '无边框', color: 'transparent' },
  { id: 'gold', name: '鎏金', color: '#f5b301' },
  { id: 'neon', name: '霓虹', color: '#22d3ee' },
  { id: 'sakura', name: '樱花', color: '#fb7185' },
  { id: 'ocean', name: '海浪', color: '#0ea5e9' },
  { id: 'leaf', name: '青叶', color: '#22c55e' },
  { id: 'flame', name: '烈焰', color: '#f97316' },
  { id: 'galaxy', name: '星环', color: '#8b5cf6' },
];

export const PREF_BANNERS = [
  { id: 'aurora', name: '极光', color: '#12b7f5', color2: '#3b7bff' },
  { id: 'sakura', name: '樱吹雪', color: '#f472b6', color2: '#fda4af' },
  { id: 'ocean', name: '碧海', color: '#0ea5e9', color2: '#2563eb' },
  { id: 'sunset', name: '晚霞', color: '#f97316', color2: '#ec4899' },
  { id: 'forest', name: '森野', color: '#059669', color2: '#84cc16' },
  { id: 'galaxy', name: '银河', color: '#312e81', color2: '#7c3aed' },
  { id: 'candy', name: '糖果', color: '#f472b6', color2: '#60a5fa' },
  { id: 'midnight', name: '午夜', color: '#0f172a', color2: '#1d4ed8' },
];

export const PREF_BUBBLES = [
  { id: 'classic', name: '经典渐变', color: '#12b7f5', color2: '#008cff' },
  { id: 'candy', name: '棉花糖', color: '#f472b6', color2: '#fb7185' },
  { id: 'mint', name: '薄荷汽水', color: '#10b981', color2: '#2dd4bf' },
  { id: 'ocean', name: '海盐蓝', color: '#0ea5e9', color2: '#3b82f6' },
  { id: 'sunset', name: '蜜桃落日', color: '#f97316', color2: '#fb7185' },
  { id: 'galaxy', name: '星河紫', color: '#6d28d9', color2: '#2563eb' },
];

export const PREF_EFFECTS = [
  { id: 'none', name: '关闭', emoji: '🌙' },
  { id: 'petals', name: '樱花瓣', emoji: '🌸' },
  { id: 'stars', name: '闪耀星光', emoji: '✨' },
  { id: 'bubbles', name: '梦幻气泡', emoji: '🫧' },
  { id: 'snow', name: '冬日飘雪', emoji: '❄️' },
];

export const TITLE_PRESETS = ['摄影小达人', '篮球场常驻', '干饭第一名', '学习搭子', '夜猫子', '校园百事通', '元气满满', '佛系青年'];

const PREF_IDS = {
  theme: PREF_THEMES.map((x) => x.id),
  mode: ['light', 'dark'],
  frame: PREF_FRAMES.map((x) => x.id),
  banner: PREF_BANNERS.map((x) => x.id),
  bubble: PREF_BUBBLES.map((x) => x.id),
  effects: PREF_EFFECTS.map((x) => x.id),
};

export function normalizePrefs(input) {
  const src = input && typeof input === 'object' ? input : {};
  const out = {};
  for (const key of Object.keys(PREF_IDS)) {
    out[key] = PREF_IDS[key].includes(src[key]) ? src[key] : DEFAULT_PREFS[key];
  }
  const rawTitle = src.title === null || src.title === undefined ? '' : String(src.title).trim();
  out.title = Array.from(rawTitle).slice(0, 12).join('');
  return out;
}

export function userPrefs(user) {
  return normalizePrefs(user && user.prefs);
}

export function bannerClass(user) {
  return 'banner-' + userPrefs(user).banner;
}

export function bubbleClass(user) {
  return 'bubble-' + userPrefs(user).bubble;
}

export function titleBadgeHtml(user, extra = '') {
  const title = userPrefs(user).title;
  if (!title) return '';
  return `<span class="title-badge ${extra}">${icon('sparkles')}<span class="title-badge-text">${escapeHtml(title)}</span></span>`;
}

export function levelBadgeHtml(user, extra = '') {
  if (!user) return '';
  const lv = Number(user.level) || 1;
  const title = user.levelTitle || '校园萌新';
  const exp = Number(user.exp) || 0;
  return `<span class="level-badge lv-${Math.min(9, Math.max(1, lv))} ${extra}" title="经验值 ${exp}">Lv.${lv} ${escapeHtml(title)}</span>`;
}

// ---------- 角色（圈主 / 管理员）----------

export const ROLE_META = {
  owner: { label: '圈主', icon: 'crown', hint: '圈主 · 可管理账号、置顶与内容' },
  admin: { label: '管理员', icon: 'shield', hint: '管理员 · 可置顶与删除内容' },
};

export function roleOf(user) {
  const r = user && user.role ? String(user.role) : '';
  return r === 'owner' || r === 'admin' ? r : 'member';
}

export function canModerate(user) {
  const r = roleOf(user);
  return r === 'owner' || r === 'admin';
}

export function isOwnerUser(user) {
  return roleOf(user) === 'owner';
}

/** 角色标识：圈主金色皇冠、管理员紫色盾牌，普通成员不显示。 */
export function roleBadgeHtml(user, extra = '') {
  const role = roleOf(user);
  if (role === 'member') return '';
  const meta = ROLE_META[role];
  return `<span class="role-badge role-${role} ${extra}" title="${escapeHtml(meta.hint)}">${icon(meta.icon)}<span>${meta.label}</span></span>`;
}

const FX_CHARS = {
  petals: ['🌸', '🌸', '💮', '🌷'],
  snow: ['❄', '❄', '✻', '❅'],
  stars: ['✦', '✧', '⋆', '✦'],
};

let fxCurrent = '';

function ensureFxLayer() {
  let layer = document.getElementById('fx-layer');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'fx-layer';
    layer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(layer);
  }
  return layer;
}

export function renderFxLayer(effect) {
  const fx = PREF_EFFECTS.some((x) => x.id === effect) ? effect : 'none';
  if (fxCurrent === fx && document.getElementById('fx-layer')) return;
  fxCurrent = fx;
  const layer = ensureFxLayer();
  layer.className = fx === 'none' ? '' : 'fx-' + fx;
  if (fx === 'none') {
    layer.innerHTML = '';
    return;
  }
  // 粒子数量按屏幕大小分档：小屏上 20+ 个常驻无限动画元素是掉帧主因，
  // 减半后视觉密度几乎不变，GPU 合成压力直接降一半以上。
  const base = fx === 'stars' ? 26 : fx === 'bubbles' ? 18 : 22;
  const screenArea = (typeof window !== 'undefined' ? window.innerWidth * window.innerHeight : 0) || 0;
  const scale = screenArea && screenArea < 420 * 720 ? 0.45 : (screenArea && screenArea < 900 * 1000 ? 0.7 : 1);
  const count = Math.max(8, Math.round(base * scale));
  const parts = [];
  for (let i = 0; i < count; i++) {
    const left = (Math.random() * 100).toFixed(1);
    const dur = (fx === 'stars' ? 2.8 + Math.random() * 3.2 : 10 + Math.random() * 12).toFixed(2);
    const delay = (-Math.random() * 20).toFixed(2);
    const size = (fx === 'bubbles' ? 12 + Math.random() * 26 : fx === 'stars' ? 9 + Math.random() * 12 : 12 + Math.random() * 14).toFixed(1);
    const drift = ((Math.random() * 2 - 1) * 110).toFixed(1);
    const rot = ((Math.random() * 2 - 1) * 420).toFixed(0);
    const y = (Math.random() * 100).toFixed(1);
    let content = '';
    if (fx === 'bubbles') content = '';
    else {
      const list = FX_CHARS[fx] || FX_CHARS.petals;
      content = list[i % list.length];
    }
    parts.push(`<span class="fx-p" style="--x:${left}vw;--y:${y}vh;--dur:${dur}s;--delay:${delay}s;--size:${size}px;--drift:${drift}px;--rot:${rot}deg">${content}</span>`);
  }
  layer.innerHTML = parts.join('');
}

export function applyPrefs(prefs) {
  const p = normalizePrefs(prefs);
  const root = document.documentElement;
  root.dataset.theme = p.theme;
  root.dataset.mode = p.mode;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    const t = PREF_THEMES.find((x) => x.id === p.theme);
    meta.setAttribute('content', p.mode === 'dark' ? '#12162a' : (t ? t.color : '#0099ff'));
  }
  renderFxLayer(p.effects);
  return p;
}

export function clearPrefs() {
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.mode;
  renderFxLayer('none');
}

export function avatarHtml(user, size = 'md', extra = '') {
  const pref = user ? userPrefs(user) : DEFAULT_PREFS;
  const role = roleOf(user);
  const roleCls = role === 'member' ? '' : ` avatar-role-${role}`;
  const frameCls = pref.frame !== 'none' ? ' frame-' + pref.frame : '';
  const cls = `avatar avatar-${size}${frameCls}${roleCls} ${extra}`.trim();
  if (!user) {
    return `<span class="${cls} av-c0">?</span>`;
  }
  if (user.avatar) {
    return `<img class="${cls}" src="${escapeHtml(assetUrl(user.avatar))}" alt="${escapeHtml(user.nickname || '')}" loading="lazy">`;
  }
  const color = Number.isInteger(user.color) ? ((user.color % 8) + 8) % 8 : 0;
  const ch = Array.from(String(user.nickname || '?'))[0] || '?';
  return `<span class="${cls} av-c${color}">${escapeHtml(ch)}</span>`;
}

export function groupAvatarHtml(conv, size = 'md') {
  if (conv && conv.type === 'direct' && conv.avatarUser) {
    return avatarHtml(conv.avatarUser, size);
  }
  const color = conv && Number.isInteger(conv.color) ? conv.color % 8 : 0;
  const ch = Array.from(String((conv && conv.name) || '群'))[0] || '群';
  return `<span class="avatar avatar-${size} av-c${color} group-avatar">${escapeHtml(ch)}</span>`;
}

const pad2 = (n) => String(n).padStart(2, '0');

export function fmtRelative(ts) {
  if (!ts) return '';
  const now = Date.now();
  const diff = now - ts;
  if (diff < 60 * 1000) return '刚刚';
  if (diff < 60 * 60 * 1000) return Math.floor(diff / 60000) + ' 分钟前';
  if (diff < 24 * 60 * 60 * 1000) return Math.floor(diff / 3600000) + ' 小时前';
  if (diff < 48 * 60 * 60 * 1000) return '昨天';
  const d = new Date(ts);
  const nowD = new Date(now);
  if (d.getFullYear() === nowD.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日`;
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function fmtFullTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function fmtClock(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function fmtChatTime(ts) {
  if (!ts) return '';
  const now = Date.now();
  const diff = now - ts;
  if (diff < 24 * 60 * 60 * 1000 && new Date(ts).getDate() === new Date(now).getDate()) return fmtClock(ts);
  if (diff < 48 * 60 * 60 * 1000) return '昨天 ' + fmtClock(ts);
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${fmtClock(ts)}`;
}

export function fmtSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}

export function debounce(fn, ms = 250) {
  let timer = null;
  return function (...args) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; fn.apply(this, args); }, ms);
  };
}

// 文本渲染：转义 + 换行 + #话题 高亮
export function richText(text) {
  const escaped = escapeHtml(text || '');
  return escaped
    .replace(/(^|\s)(#([^#\s]{1,16})#?)/g, (m, sp, whole, tag) => `${sp}<span class="tag-link">#${tag}</span>`)
    .replace(/\n/g, '<br>');
}

export function highlight(text, q) {
  const safe = escapeHtml(text || '');
  if (!q) return safe;
  const escQ = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try {
    return safe.replace(new RegExp('(' + escQ + ')', 'gi'), '<mark>$1</mark>');
  } catch (_) {
    return safe;
  }
}

// ---------------- Toast ----------------
export function toast(message, type = '', ms = 2600) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast toast-' + (type || 'default');
  el.textContent = message;
  root.appendChild(el);
  while (root.children.length > 3) root.removeChild(root.firstChild);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 260);
  }, ms);
}

// ---------------- Modal ----------------
let modalCloser = null;

export function openModal(html, options = {}) {
  const root = document.getElementById('modal-root');
  if (!root) return null;
  closeModal();
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay' + (options.bottomSheet ? ' bottom-sheet' : '');
  overlay.innerHTML = `<div class="modal ${options.className || ''}" role="dialog" aria-modal="true">${html}</div>`;
  root.appendChild(overlay);
  document.body.classList.add('modal-open');
  requestAnimationFrame(() => overlay.classList.add('show'));

  const onBackdrop = (e) => { if (e.target === overlay) closeModal(); };
  overlay.addEventListener('mousedown', onBackdrop);
  const onKey = (e) => { if (e.key === 'Escape') closeModal(); };
  document.addEventListener('keydown', onKey);
  modalCloser = () => {
    document.removeEventListener('keydown', onKey);
    overlay.removeEventListener('mousedown', onBackdrop);
    overlay.classList.remove('show');
    document.body.classList.remove('modal-open');
    setTimeout(() => { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); }, 180);
  };
  // 支持 data-close 按钮
  overlay.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-close]');
    if (btn) closeModal();
  });
  return overlay;
}

export function closeModal() {
  if (modalCloser) {
    const fn = modalCloser;
    modalCloser = null;
    fn();
  }
}

export function confirmDialog({ title, text, confirmText = '确定', cancelText = '取消', danger = false }) {
  return new Promise((resolve) => {
    const overlay = openModal(`
      <div class="modal-head">
        <h3>${escapeHtml(title)}</h3>
        <button class="icon-btn" data-close aria-label="关闭">${icon('close')}</button>
      </div>
      <div class="modal-body"><p class="confirm-text">${escapeHtml(text || '')}</p></div>
      <div class="modal-foot">
        <button class="btn btn-ghost" data-act="cancel">${escapeHtml(cancelText)}</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="ok">${escapeHtml(confirmText)}</button>
      </div>
    `, { className: 'modal-sm' });
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
      closeModal();
    };
    overlay.querySelector('[data-act="cancel"]').addEventListener('click', () => finish(false));
    overlay.querySelector('[data-act="ok"]').addEventListener('click', () => finish(true));
    overlay.querySelector('[data-close]').addEventListener('click', () => finish(false));
    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) finish(false); });
  });
}

export function openImageViewer(src) {
  const overlay = openModal(`
    <button class="image-viewer-close" data-close aria-label="关闭">${icon('close')}</button>
    <img class="image-viewer-img" src="${escapeHtml(assetUrl(src))}" alt="查看图片">
  `, { className: 'modal-image' });
  return overlay;
}
