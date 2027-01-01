// 躺平发育 · 猎梦模式舞台（Canvas + 操作 + 面板）
// 玩家用鼠标/手指点击移动猎梦者，或用 WASD / 方向键操控；守方在右侧面板上建塔升级。
import { icon, toast, escapeHtml } from '../ui.js';
import {
  W, H, TOTAL_NIGHTS,
  doorMaxHp, bedMaxHp, doorUpgradeCost, bedUpgradeCost, doorRebuildCost,
  TOWER_DEFS, towerUpgradeCost,
} from './tangping-rooms-engine.js';
import { drawMultiScene } from './tangping-draw-rooms.js';
import { TP_SPRITES as S } from './tangping-draw.js';
import {
  HUNT, HUNT_UPGRADES, huntUpgradeCost, huntSummary,
} from './tangping-hunt-engine.js';

const { sprite, blit, blitAt, label, drawBar, ghostSprite, ghostTierFor } = S;
console.log('[hunt-stage] v3');

export function huntRulesHtml(variant) {
  const solo = variant !== 'pvp';
  return `<ul class="rules-list">
    <li><b>猎梦模式：</b>你不再是守床的人，而是那个来拆床的猎梦者。${solo
    ? '对面是 AI 宿舍，会自动建塔、升床、补门。'
    : '这一局你操控猎梦者，其余玩家守床（会自己建塔，也能手动建）。'}</li>
    <li><b>怎么赢：</b>在 ${TOTAL_NIGHTS} 个夜晚（${TOTAL_NIGHTS * HUNT.nightSeconds} 秒）内拆光全部宿舍的床。先破房门（Hp 归零才能啃床），床血归零这间就出局。</li>
    <li><b>怎么输：</b>时间耗尽还有床没拆，或者命数（${HUNT.lives} 条）被打空。</li>
    <li><b>操作：</b>点击地图移动，或 WASD / 方向键走位；贴到房门/床附近会自动开拆。炮台的黄线就是在打你，减速塔会拖慢脚步。</li>
    <li><b>梦力：</b>站着不动也在长，破门 +${HUNT.energyDoor}、拆床 +${HUNT.energyBed}。用梦力升级梦体（血）/ 梦爪（伤害）/ 梦步（速度）。</li>
    <li><b>打法：</b>别在四座炮台中间硬耗，绕到火力弱的一侧破门；先拆一间最弱的，梦力滚起来再回去啃硬的。</li>
  </ul>`;
}

function slotChip(tw) {
  if (!tw) return '空';
  const def = TOWER_DEFS[tw.type];
  return `${def.emoji}Lv.${tw.level}`;
}

export function mountHuntStage(opts) {
  const {
    root, state, variant = 'solo',
    onStep = null,
    onAction = null,
    onUpgrade = null,
    onPause = null,
    onRestart = null,
    onAgain = null,
    onOutcome = null,
  } = opts;
  const isPvp = variant === 'pvp';
  const canvas = root.querySelector('#ht-canvas');
  const el = {
    clock: root.querySelector('#ht-clock'),
    night: root.querySelector('#ht-night'),
    beds: root.querySelector('#ht-beds'),
    hp: root.querySelector('#ht-hp'),
    energy: root.querySelector('#ht-energy'),
    lives: root.querySelector('#ht-lives'),
    level: root.querySelector('#ht-level'),
    upgrade: root.querySelector('#ht-upgrade'),
    rooms: root.querySelector('#ht-rooms'),
    pause: root.querySelector('#ht-pause'),
    restart: root.querySelector('#ht-restart'),
    overlay: root.querySelector('#ht-overlay'),
    upgHint: root.querySelector('#ht-upg-hint'),
  };
  const ctx = canvas ? canvas.getContext('2d') : null;
  if (ctx) ctx.setTransform(2, 0, 0, 2, 0, 0);

  let raf = 0;
  let watchdog = 0;
  let lastTickAt = 0;
  let lastTs = 0;
  let destroyed = false;
  let lastOverlayKey = '';
  let lastPauseLabel = '';
  let buildType = 'gun';
  const keys = { up: false, down: false, left: false, right: false };

  function inputVector() {
    const x = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    const y = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
    if (!x && !y) return null;
    return { x, y };
  }

  function toLogical(ev) {
    const rect = canvas.getBoundingClientRect();
    const x = ((ev.clientX - rect.left) / rect.width) * W;
    const y = ((ev.clientY - rect.top) / rect.height) * H;
    return { x: Math.max(10, Math.min(W - 10, x)), y: Math.max(30, Math.min(H - 10, y)) };
  }

  function onCanvasPointer(ev) {
    if (state.phase === 'over' || state.paused) return;
    if (!state.hunter.alive) return;
    const p = toLogical(ev);
    state.hunter.tx = p.x;
    state.hunter.ty = p.y;
  }

  function onKeyDown(ev) {
    const map = {
      KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
      KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
    };
    const k = map[ev.code];
    if (k) {
      keys[k] = true;
      ev.preventDefault();
    }
    if (ev.code === 'Space') {
      ev.preventDefault();
      togglePause();
    }
  }

  function onKeyUp(ev) {
    const map = {
      KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
      KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
    };
    const k = map[ev.code];
    if (k) keys[k] = false;
  }

  function togglePause() {
    state.paused = !state.paused;
    if (typeof onPause === 'function') onPause(state.paused);
    updateDom();
  }

  function draw() {
    if (!ctx) return;
    drawMultiScene(ctx, state);

    const h = state.hunter;
    const t = state.time || 0;
    // 猎梦者的落点
    if (h.alive) {
      const dx = h.tx - h.x;
      const dy = h.ty - h.y;
      if (Math.hypot(dx, dy) > 6) {
        ctx.strokeStyle = 'rgba(196,181,253,0.45)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 5]);
        ctx.beginPath();
        ctx.arc(h.tx, h.ty, 9 + Math.sin(t * 6) * 2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    if (h.alive) {
      const tier = Math.min(3, 1 + Math.floor(h.level / 3));
      const spr = ghostSprite(tier, 1, false);
      const bob = Math.sin(t * 5) * 2.4;
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = '#a78bfa';
      ctx.beginPath();
      ctx.ellipse(h.x, h.y + 12, 22, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      blitAt(ctx, spr, h.x, h.y - 34 + bob, 58, 74);
      // 猎梦者光环
      ctx.strokeStyle = 'rgba(167,139,250,0.5)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(h.x, h.y, 26 + Math.sin(t * 4) * 3, 0, Math.PI * 2);
      ctx.stroke();
      drawBar(ctx, h.x - 26, h.y - 50 + bob, 52, 5, h.hp / h.maxHp, {
        low: h.hp / h.maxHp <= 0.25, mid: h.hp / h.maxHp <= 0.5,
      });
      label(ctx, `猎梦者 Lv.${h.level}`, h.x, h.y - 62 + bob, '#c4b5fd', 11);
    } else if (state.phase !== 'over') {
      label(ctx, `猎梦者正在凝聚 · ${Math.ceil(h.deadTimer)}s`, W / 2, H / 2 - 10, '#c4b5fd', 13);
    }

    // 剩余时间/夜晚等在 HUD 上已经有了，画布里只保留准备期提示，避免压住房间名牌和床的标签。

    if (state.phase === 'prep') {
      ctx.fillStyle = 'rgba(8,15,30,0.8)';
      const bw = 340;
      const bh = 52;
      const bx = W / 2 - bw / 2;
      const by = 44;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(bx, by, bw, bh, 14) : ctx.rect(bx, by, bw, bh);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#c4b5fd';
      ctx.font = 'bold 14px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillText(`猎梦者即将出笼 · ${Math.ceil(state.prep)} 秒`, W / 2, by + 20);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '11px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillText(`守方先布防：${state.rooms.length} 间宿舍正在建炮台`, W / 2, by + 38);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    }
  }

  // 面板只建一次骨架，之后每帧只改文本/禁用态。
  // 之前整块 innerHTML 重建会每帧换掉按钮节点，点建造经常点空、也白费性能。
  function buildPanels() {
    if (el.upgrade) {
      el.upgrade.innerHTML = HUNT_UPGRADES.map((u) => `<button class="ht-upg" data-upgrade="${u.id}" type="button">
        <span class="ht-upg-emoji">${u.emoji}</span>
        <span class="ht-upg-name" data-upg-name="${u.id}">${u.name}</span>
        <span class="ht-upg-cost" data-upg-cost="${u.id}"></span>
      </button>`).join('');
    }
    if (!el.rooms) return;
    const toggle = isPvp ? `<div class="ht-build-toggle">
      <span>点击空位建造：</span>
      <button class="ht-type" data-buildtype="gun" type="button">🔫 炮台 ${TOWER_DEFS.gun.cost}</button>
      <button class="ht-type" data-buildtype="slow" type="button">❄️ 减速 ${TOWER_DEFS.slow.cost}</button>
    </div>` : '';
    const cards = state.rooms.map((room, i) => `<div class="ht-room" data-room="${i}">
      <div class="ht-room-head">
        <b style="color:${room.color}">${escapeHtml(room.name)}</b>
        <span>${room.isAI ? 'AI 宿舍' : '真人守床'}</span>
        <em data-gold="${i}"></em>
      </div>
      <div class="ht-room-bars">
        <span data-door="${i}"></span>
        <span data-bed="${i}"></span>
      </div>
      <div class="ht-slots">${room.slots.map((slot) => `<button class="ht-slot" data-room="${i}" data-slot="${slot.id}" type="button"></button>`).join('')}</div>
      <div class="ht-room-actions" data-actions="${i}"${isPvp ? '' : ' hidden'}>
        <button class="btn btn-ghost btn-xs" data-dordup="${i}" type="button">升门</button>
        <button class="btn btn-ghost btn-xs" data-rebuild="${i}" type="button">重装门</button>
        <button class="btn btn-ghost btn-xs" data-bedup="${i}" type="button">升床</button>
      </div>
    </div>`).join('');
    el.rooms.innerHTML = toggle + cards;
  }

  function syncPanels() {
    const h = state.hunter;
    if (el.upgrade) {
      for (const u of HUNT_UPGRADES) {
        const btn = el.upgrade.querySelector(`[data-upgrade="${u.id}"]`);
        if (!btn) continue;
        const cost = huntUpgradeCost(h, u.id);
        const level = h.upgrades[u.id] || 0;
        const name = el.upgrade.querySelector(`[data-upg-name="${u.id}"]`);
        const costEl = el.upgrade.querySelector(`[data-upg-cost="${u.id}"]`);
        if (name) name.textContent = level ? `${u.name} ×${level}` : u.name;
        if (costEl) costEl.textContent = `${cost} 梦力`;
        btn.disabled = !(h.energy >= cost && state.phase !== 'over');
      }
    }
    if (!el.rooms) return;
    el.rooms.querySelectorAll('.ht-type').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.buildtype === buildType);
    });
    state.rooms.forEach((room, i) => {
      const card = el.rooms.querySelector(`.ht-room[data-room="${i}"]`);
      if (!card) return;
      const edit = isPvp && !room.isAI && room.alive && state.phase !== 'over';
      card.classList.toggle('is-dead', !room.alive);
      const gold = el.rooms.querySelector(`[data-gold="${i}"]`);
      if (gold) gold.textContent = room.alive ? `🪙${Math.floor(room.gold)}` : '床已被拆';
      const doorEl = el.rooms.querySelector(`[data-door="${i}"]`);
      if (doorEl) {
        doorEl.textContent = room.doorHp > 0
          ? `门 ${Math.ceil(room.doorHp)}/${doorMaxHp(room.doorLevel)} Lv.${room.doorLevel}`
          : '门 已破';
      }
      const bedEl = el.rooms.querySelector(`[data-bed="${i}"]`);
      if (bedEl) {
        bedEl.textContent = `床 ${Math.ceil(Math.max(0, room.bedHp))}/${bedMaxHp(room.bedLevel)} Lv.${room.bedLevel}`;
      }
      room.slots.forEach((slot) => {
        const btn = el.rooms.querySelector(`.ht-slot[data-room="${i}"][data-slot="${slot.id}"]`);
        if (!btn) return;
        btn.textContent = `${slot.id}·${slotChip(slot.tower)}`;
        btn.classList.toggle('is-built', !!slot.tower);
        btn.disabled = !(edit && (!slot.tower
          ? room.gold >= TOWER_DEFS[buildType].cost
          : slot.tower.level < TOWER_DEFS[slot.tower.type].maxLevel));
      });
      const actions = el.rooms.querySelector(`[data-actions="${i}"]`);
      if (actions) actions.hidden = !edit;
      const doorUp = el.rooms.querySelector(`[data-dordup="${i}"]`);
      if (doorUp) {
        const cost = doorUpgradeCost(room.doorLevel);
        doorUp.textContent = `升门 ${cost}`;
        doorUp.disabled = !(edit && room.doorHp > 0 && room.doorLevel < 8 && room.gold >= cost);
      }
      const rebuild = el.rooms.querySelector(`[data-rebuild="${i}"]`);
      if (rebuild) {
        const cost = doorRebuildCost(room.doorLevel);
        rebuild.textContent = `重装门 ${cost}`;
        rebuild.disabled = !(edit && room.doorHp <= 0 && room.gold >= cost);
      }
      const bedUp = el.rooms.querySelector(`[data-bedup="${i}"]`);
      if (bedUp) {
        const cost = bedUpgradeCost(room.bedLevel);
        bedUp.textContent = `升床 ${cost}`;
        bedUp.disabled = !(edit && room.bedLevel < 8 && room.gold >= cost);
      }
    });
  }

  function updateDom() {
    const h = state.hunter;
    if (el.clock) el.clock.textContent = `${Math.ceil(state.timeLeft)}s`;
    if (el.night) el.night.textContent = `${state.night} / ${TOTAL_NIGHTS}`;
    if (el.beds) el.beds.textContent = `${h.bedsBroken} / ${state.totalRooms}`;
    if (el.hp) el.hp.textContent = `${Math.ceil(Math.max(0, h.hp))} / ${h.maxHp}`;
    if (el.energy) el.energy.textContent = `${Math.floor(h.energy)}`;
    if (el.lives) el.lives.textContent = `${Math.max(0, h.lives)}`;
    if (el.level) el.level.textContent = `Lv.${h.level}`;
    syncPanels();
    if (el.pause) {
      const txt = state.paused ? '继续' : '暂停';
      if (txt !== lastPauseLabel) {
        lastPauseLabel = txt;
        el.pause.innerHTML = `${icon(state.paused ? 'play' : 'pause')}<span>${txt}</span>`;
      }
    }
  }

  function renderOverlay() {
    if (!el.overlay) return;
    if (state.phase !== 'over') {
      if (!el.overlay.hidden) el.overlay.hidden = true;
      return;
    }
    const key = `${state.outcome}|${state.hunter.bedsBroken}|${state.timeLeft.toFixed(0)}`;
    if (key === lastOverlayKey) return;
    lastOverlayKey = key;
    const win = state.outcome === 'win';
    const sum = huntSummary(state);
    el.overlay.hidden = false;
    el.overlay.innerHTML = `<div class="tp-overlay-card ${win ? 'win' : 'lose'}">
        <span class="tp-overlay-emoji">${win ? '🩸' : '🌅'}</span>
        <h3>${win ? '猎梦成功，所有床都拆了' : (state.hunter.lives <= 0 ? '猎梦者被打散' : '天亮了，守方守住了')}</h3>
        <p>${win
    ? `你拆掉了 ${sum.totalRooms} 间宿舍的床，破门 ${sum.doorsBroken} 扇，猎梦者升到 Lv.${sum.level}。`
    : `还剩 ${sum.totalRooms - sum.bedsBroken} 间床没拆掉，已破门 ${sum.doorsBroken} 扇。切火力弱的一侧破门、早点升梦爪会更快。`}</p>
        <button class="btn btn-primary" id="ht-again" type="button">${icon('refresh')}<span>再猎一次</span></button>
      </div>`;
    if (typeof onOutcome === 'function') {
      try { onOutcome(state.outcome); } catch (err) { console.error('[hunt]', err); }
    }
  }

  function frame(ts) {
    if (destroyed) return;
    raf = requestAnimationFrame(frame);
    tick(ts);
  }

  // 后台标签页 / 被遮挡时浏览器会把 requestAnimationFrame 完全停掉，
  // 这里用定时器兜底：只要有一阵子没跑过帧，就用定时器补上，避免整局卡住不动。
  function tick(ts) {
    if (destroyed) return;
    lastTickAt = performance.now();
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;
    if (!state.paused && state.phase !== 'over' && typeof onStep === 'function') {
      try { onStep(dt, inputVector()); } catch (err) { console.error('[hunt]', err); }
    }
    draw();
    updateDom();
    renderOverlay();
  }

  function onPanelClick(ev) {
    const slotBtn = ev.target.closest('[data-slot]');
    if (slotBtn && !slotBtn.disabled) {
      const roomId = Number(slotBtn.dataset.room);
      const slotId = Number(slotBtn.dataset.slot);
      const room = state.rooms[roomId];
      const slot = room && room.slots.find((s) => s.id === slotId);
      if (!room || !slot) return;
      const action = slot.tower
        ? { type: 'upgrade-tower', roomId, slotId }
        : { type: buildType === 'slow' ? 'build-slow' : 'build-gun', roomId, slotId };
      if (typeof onAction === 'function') {
        const res = onAction(action);
        if (res && res.ok === false) toast(res.message || '操作失败', 'error', 1600);
      }
      return;
    }
    const typeBtn = ev.target.closest('[data-buildtype]');
    if (typeBtn) {
      buildType = typeBtn.dataset.buildtype === 'slow' ? 'slow' : 'gun';
      updateDom();
      return;
    }
    const doorBtn = ev.target.closest('[data-dordup]');
    if (doorBtn && !doorBtn.disabled) {
      const roomId = Number(doorBtn.dataset.dordup);
      if (typeof onAction === 'function') onAction({ type: 'upgrade-door', roomId });
      return;
    }
    const rebuildBtn = ev.target.closest('[data-rebuild]');
    if (rebuildBtn && !rebuildBtn.disabled) {
      const roomId = Number(rebuildBtn.dataset.rebuild);
      if (typeof onAction === 'function') onAction({ type: 'rebuild-door', roomId });
      return;
    }
    const bedBtn = ev.target.closest('[data-bedup]');
    if (bedBtn && !bedBtn.disabled) {
      const roomId = Number(bedBtn.dataset.bedup);
      if (typeof onAction === 'function') onAction({ type: 'upgrade-bed', roomId });
      return;
    }
    const upgBtn = ev.target.closest('[data-upgrade]');
    if (upgBtn && !upgBtn.disabled) {
      if (typeof onUpgrade === 'function') {
        const res = onUpgrade(upgBtn.dataset.upgrade);
        if (res && res.ok === false) toast(res.message || '梦力不够', 'error', 1600);
      }
    }
  }

  if (canvas) canvas.addEventListener('pointerdown', onCanvasPointer);
  if (el.upgrade) el.upgrade.addEventListener('click', onPanelClick);
  if (el.rooms) el.rooms.addEventListener('click', onPanelClick);
  if (el.pause) el.pause.addEventListener('click', togglePause);
  if (el.restart) el.restart.addEventListener('click', () => {
    if (typeof onRestart === 'function') onRestart();
  });
  if (el.overlay) el.overlay.addEventListener('click', (ev) => {
    if (ev.target.closest('#ht-again') && typeof onAgain === 'function') onAgain();
  });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  buildPanels();
  updateDom();
  raf = requestAnimationFrame(frame);
  watchdog = window.setInterval(() => {
    if (destroyed) return;
    if (performance.now() - lastTickAt < 80) return;
    tick(performance.now());
  }, 60);

  // 调试用：?tpdebug=1 时可以在控制台里 window.__tpHunt.step(秒) 快进本局
  // （后台标签页会被浏览器节流到 1 帧/秒，做端到端验证时靠它跳时间）
  if (/[?&]tpdebug=1/.test(window.location.search)) {
    window.__tpHunt = {
      state,
      step(seconds = 1) {
        const n = Math.max(1, Math.round(seconds * 20));
        for (let i = 0; i < n; i++) tick(performance.now() + i * 50);
      },
    };
  }

  return {
    draw,
    updateDom,
    destroy() {
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      if (watchdog) window.clearInterval(watchdog);
      watchdog = 0;
      if (canvas) canvas.removeEventListener('pointerdown', onCanvasPointer);
      if (el.upgrade) el.upgrade.removeEventListener('click', onPanelClick);
      if (el.rooms) el.rooms.removeEventListener('click', onPanelClick);
      if (el.pause) el.pause.removeEventListener('click', togglePause);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    },
  };
}

export function huntLayoutHtml({ variant = 'solo' } = {}) {
  const pvp = variant === 'pvp';
  return `<div class="tp-layout ht-layout">
    <section class="card tp-main-card">
      <div class="tp-hud" id="ht-hud">
        <div class="tp-hud-item"><span>剩余</span><b id="ht-clock">0s</b></div>
        <div class="tp-hud-item"><span>夜晚</span><b id="ht-night">1 / 6</b></div>
        <div class="tp-hud-item"><span>已拆床</span><b id="ht-beds">0 / 0</b></div>
        <div class="tp-hud-item"><span>猎梦者</span><b id="ht-hp">0 / 0</b></div>
        <div class="tp-hud-item"><span>梦力</span><b id="ht-energy">0</b></div>
        <div class="tp-hud-item"><span>命数</span><b id="ht-lives">3</b></div>
        <div class="tp-hud-item"><span>等级</span><b id="ht-level">Lv.1</b></div>
        <div class="tp-hud-btns">
          <button class="btn btn-ghost btn-sm" id="ht-pause" type="button">${icon('pause')}<span>暂停</span></button>
          <button class="btn btn-ghost btn-sm" id="ht-restart" type="button">${icon('refresh')}<span>重开</span></button>
        </div>
      </div>
      <div class="tp-stage">
        <canvas id="ht-canvas" width="1600" height="1000" aria-label="猎梦模式战场"></canvas>
        <div class="tp-overlay" id="ht-overlay" hidden></div>
      </div>
      <div class="ht-upgrade-bar" id="ht-upgrade"></div>
      <p class="tp-tip-line">${pvp
    ? '同屏非对称：点击地图或 WASD 走位，贴到房门 / 床会自动开拆；守床玩家在右侧面板建塔、升门、升床。'
    : '单人反向塔防：点击地图或 WASD / 方向键走位，贴到房门 / 床会自动开拆；对面是会自己布防的 AI 宿舍。'}</p>
    </section>
    <aside class="tp-side">
      <section class="card ht-rooms-card">
        <h3>${icon('rss')} ${pvp ? '守床方的宿舍' : 'AI 宿舍布防'}</h3>
        <div id="ht-rooms"></div>
      </section>
      <section class="card tp-rules-card">${rulesDetails('猎梦模式 · 玩法速查', huntRulesHtml(variant), true)}</section>
      <section class="card tp-tip-card">
        <h3>${icon('sparkles')} 小提示</h3>
        <ul class="tp-tips">
          <li>炮台只会打射程内的猎梦者，绕到没塔的一侧破门最省血。</li>
          <li>减速塔会让你慢下来，路过时尽量贴着边缘走。</li>
          <li>破门会掉梦力，早点升「梦爪」拆得更快；血见底就升「梦体」。</li>
        </ul>
      </section>
    </aside>
  </div>`;
}

function rulesDetails(title, bodyHtml, open = false) {
  return `<details ${open ? 'open' : ''}><summary>${title}</summary>${bodyHtml}</details>`;
}
