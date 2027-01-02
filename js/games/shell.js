// 桌游外壳：统一提供「线下 / 联机」模式选择，并管理子视图生命周期

import { icon, escapeHtml, toast } from '../ui.js';
import { gamesTop } from './common.js';
import { gameFullscreenButtonHtml, bindGameFullscreen } from './fullscreen.js';
import { hasCloudRooms, normalizeRoomCode, isValidRoomCode } from './room.js';
import { parkShell } from './room-keeper.js';

/**
 * @param {object} opts
 * @param {string} opts.gameId
 * @param {string} opts.title
 * @param {string} opts.subtitle
 * @param {string} [opts.tag]
 * @param {boolean} [opts.allowBots]
 * @param {boolean} [opts.party]
 * @param {{ title?:string, desc?:string, bullets?:string[], icon?:string }} [opts.localInfo]
 * @param {{ title?:string, desc?:string, bullets?:string[], icon?:string }} [opts.onlineInfo]
 * @param {() => any|Promise<any>} opts.local
 * @param {() => any|Promise<any>} [opts.bots] 可选：单列一个「人机」入口（本机 1 人 + AI）
 * @param {object} [opts.botsInfo]
 * @param {(args:{ initialCode?:string }) => any|Promise<any>} opts.online
 * @param {string} [opts.initialRoom]
 */
export function createGameShell(opts) {
  const {
    gameId, title, subtitle = '', tag = '',
    allowBots = true, party = false,
    local, bots = null, online, initialRoom = '',
  } = opts;
  const cloud = hasCloudRooms();
  const localInfo = {
    title: '线下 / 本机',
    desc: '直接开始，不需要网络。',
    bullets: party
      ? ['本机传阅看牌', '主持人总览', '不提供人机']
      : (allowBots
        ? ['面对面同屏游玩', '可切换人机对战', '无需等待好友']
        : ['面对面同屏游玩', '无需等待好友']),
    icon: 'users',
    ...(opts.localInfo || {}),
  };
  const onlineInfo = {
    title: '联机房间',
    desc: '创建房间，把 6 位房间码发给同学即可一起玩。',
    bullets: party
      ? ['仅真人玩家加入', '身份私发到个人', '不提供人机']
      : (allowBots
        ? ['云端房间 / 房间码', '空位可人机补齐', '中途离房自动转 AI']
        : ['云端房间 / 房间码', '好友加入同一房间']),
    icon: 'link',
    ...(opts.onlineInfo || {}),
  };

  const botsInfo = {
    title: '人机对战',
    desc: '一个人也能玩：你操作自己的位置，其余由 AI 接管。',
    bullets: ['单人即开', 'AI 自动补位', '不需要网络'],
    icon: 'bot',
    ...(opts.botsInfo || {}),
  };

  let rootEl = null;
  let stageEl = null;
  let child = null;
  let childMode = '';
  let disposed = false;
  let switchHandler = null;
  let fsBinding = null;

  function chooserHtml() {
    const META = {
      local: { emoji: '🎯', eyebrow: 'OFFLINE / LOCAL', cta: '进入本机模式' },
      bots: { emoji: '🤖', eyebrow: 'VS AI', cta: '进入人机模式' },
      online: { emoji: '🌐', eyebrow: 'ONLINE ROOM', cta: '进入联机模式' },
    };
    const modeCard = (mode, info, accent) => `<button class="card game-mode-card game-mode-${mode}" type="button" data-mode="${mode}" style="--mode-tone:${accent}">
      <span class="game-mode-card-emoji">${META[mode].emoji}</span>
      <span class="eyebrow">${META[mode].eyebrow}</span>
      <h3>${escapeHtml(info.title)}</h3>
      <p>${escapeHtml(info.desc)}</p>
      <ul class="game-mode-bullets">
        ${info.bullets.map((b) => `<li>${icon('check')}<span>${escapeHtml(b)}</span></li>`).join('')}
      </ul>
      <span class="game-mode-cta">${icon(info.icon)}<span>${META[mode].cta}</span>${icon('next')}</span>
    </button>`;

    let heroText;
    if (party) {
      heroText = '聚会身份局支持线下围坐发牌，也支持真人开房在线私发身份；狼人杀、阿瓦隆、三国杀不提供人机。';
    } else if (bots) {
      heroText = '本机是同屏多人：几个人共用一台设备一起玩，开局前可以选人数；人机是你一个人对 AI；联机通过房间码邀请好友。';
    } else if (allowBots) {
      heroText = '本机模式直接开局，不需要网络（部分游戏可本机同屏或切换人机）；联机模式通过房间码邀请好友，缺位时由 AI 人机补齐。';
    } else {
      heroText = '本机模式直接开局，不需要网络；联机模式通过房间码邀请好友一起玩。';
    }

    return `<div class="games-page game-mode-page">
      ${gamesTop(title, subtitle, tag)}
      <section class="game-mode-hero card">
        <div class="game-mode-hero-main">
          <span class="eyebrow">SELECT MODE</span>
          <h2>选择游玩方式</h2>
          <p>${escapeHtml(heroText)}</p>
        </div>
        <span class="game-mode-cloud-pill ${cloud ? 'cloud' : 'local'}">${cloud ? '云端房间已启用' : '本机联机模式'}</span>
      </section>
      <div class="game-mode-grid${bots ? ' game-mode-grid-3' : ''}">
        ${modeCard('local', localInfo, '#6366f1')}
        ${bots ? modeCard('bots', botsInfo, '#f59e0b') : ''}
        ${modeCard('online', onlineInfo, '#0ea5e9')}
      </div>
      <div class="game-mode-note card">
        ${icon('info')}
        <div>
          <b>${cloud ? '联机使用云端房间 + 房间码' : '当前环境使用本机联机（同浏览器多标签页）'}</b>
          <p>${cloud
            ? '创建房间后生成 6 位房间码与邀请链接，好友在不同设备输入同一房间码即可加入；断线后可重新进入同一房间恢复。'
            : '本地开发或未配置云端时，房间通过 BroadcastChannel 在同一浏览器的多个标签页之间同步，方便双开测试。'}</p>
        </div>
      </div>
    </div>`;
  }

  function bindChooser() {
    if (!stageEl) return;
    stageEl.querySelectorAll('.game-mode-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        const raw = btn.dataset.mode;
        const mode = raw === 'online' || raw === 'bots' ? raw : 'local';
        enterMode(mode, '');
      });
    });
  }

  function showChooser() {
    if (disposed || !stageEl) return;
    child = null;
    childMode = '';
    stageEl.innerHTML = chooserHtml();
    bindChooser();
  }

  function teardownChild() {
    if (fsBinding) {
      try { fsBinding.destroy(); } catch (err) { console.error('[shell] fullscreen', err); }
      fsBinding = null;
    }
    if (child && typeof child.destroy === 'function') {
      try { child.destroy(); } catch (err) { console.error('[shell] destroy', err); }
    }
    child = null;
    childMode = '';
  }

  function injectSwitchButton() {
    if (!stageEl) return;
    const top = stageEl.querySelector('.games-top');
    if (!top) return;

    // 全屏按钮：放在「切换模式」左边，进去就能一键铺满整屏
    if (!top.querySelector('#game-fullscreen')) {
      top.insertAdjacentHTML('beforeend', gameFullscreenButtonHtml());
    }
    if (fsBinding) {
      try { fsBinding.destroy(); } catch (_) { /* ignore */ }
      fsBinding = null;
    }
    fsBinding = bindGameFullscreen(rootEl || stageEl, { target: stageEl });

    if (top.querySelector('#game-mode-switch')) return;
    const btn = document.createElement('button');
    btn.id = 'game-mode-switch';
    btn.type = 'button';
    btn.className = 'btn btn-ghost btn-sm shell-mode-btn';
    btn.innerHTML = `${icon('refresh')}<span>切换模式</span>`;
    btn.addEventListener('click', () => {
      teardownChild();
      showChooser();
      if (rootEl) window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    top.appendChild(btn);
  }

  async function enterMode(mode, code) {
    if (disposed || !stageEl) return;
    teardownChild();
    childMode = mode;
    stageEl.innerHTML = `<div class="games-page game-shell-loading card">${icon('refresh')}<span>正在进入${mode === 'online' ? '联机房间' : mode === 'bots' ? '人机模式' : '线下模式'}…</span></div>`;
    let view = null;
    try {
      view = mode === 'online'
        ? await online({ initialCode: code || '' })
        : mode === 'bots'
          ? await bots()
          : await local();
    } catch (err) {
      console.error('[shell] load', err);
      stageEl.innerHTML = `<div class="games-page">${gamesTop(title, subtitle, tag)}<div class="card game-shell-error">${icon('info')}<p>进入失败：${escapeHtml(err && err.message ? err.message : '未知错误')}</p><button class="btn btn-primary" id="game-shell-retry" type="button">返回模式选择</button></div></div>`;
      const retry = stageEl.querySelector('#game-shell-retry');
      if (retry) retry.addEventListener('click', () => showChooser());
      return;
    }
    if (disposed) {
      if (view && typeof view.destroy === 'function') { try { view.destroy(); } catch (_) { /* ignore */ } }
      return;
    }
    child = view || {};
    stageEl.innerHTML = child.html || '';
    try {
      if (typeof child.mount === 'function') await child.mount(stageEl);
    } catch (err) {
      console.error('[shell] mount', err);
      toast('页面初始化出错：' + (err && err.message ? err.message : '未知错误'), 'error');
    }
    injectSwitchButton();
  }

  // 房主在房间里，用户切去站内其他页面：不销毁子视图，整块 DOM 挪进屏幕外继续跑
  let parkedOnce = false;

  function tryPark() {
    if (parkedOnce || disposed || !child || typeof child.parkInfo !== 'function' || !rootEl) return false;
    let info = null;
    try { info = child.parkInfo(); } catch (err) { console.error('[shell] parkInfo', err); }
    if (!info || !info.canPark || !info.code) return false;
    const el = rootEl.querySelector('#game-shell');
    if (!el) return false;
    if (fsBinding) {
      try { fsBinding.destroy(); } catch (_) { /* ignore */ }
      fsBinding = null;
    }
    parkShell({ gameId, code: info.code, el, shell: api, child, title });
    parkedOnce = true;
    rootEl = null;
    stageEl = null;
    return true;
  }

  const api = {
    html: `<div class="games-page game-shell" id="game-shell"><div class="game-shell-stage" id="game-shell-stage"></div></div>`,
    async mount(page) {
      rootEl = page;
      stageEl = page.querySelector('#game-shell-stage');
      if (!stageEl) return;
      const initial = normalizeRoomCode(initialRoom);
      if (initial && isValidRoomCode(initial)) {
        await enterMode('online', initial);
      } else {
        showChooser();
      }
      switchHandler = () => {};
    },
    // 从托管容器里搬回来：恢复引用并重挂按钮，不重建房间连接
    resume(page) {
      rootEl = page;
      disposed = false;
      parkedOnce = false;
      stageEl = page.querySelector('#game-shell-stage') || stageEl;
      if (!stageEl) return;
      injectSwitchButton();
      if (child && typeof child.onHostResume === 'function') {
        try { child.onHostResume(); } catch (err) { console.error('[shell] resume', err); }
      }
    },
    parked() { return parkedOnce; },
    destroy() {
      if (tryPark()) return;
      disposed = true;
      teardownChild();
      rootEl = null;
      stageEl = null;
      switchHandler = null;
    },
  };
  return api;
}
