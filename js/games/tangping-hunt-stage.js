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
    hint: root.querySelector('#ht-hint'),
    upgHint: root.querySelector('#ht-upg-hint'),
  };
  const ctx = canvas ? canvas.getContext('2d') : null;
  if (ctx) ctx.setTransform(2, 0, 0, 2, 0, 0);

  let raf = 0;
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

    // 顶部状态条
    const barW = 320;
    const barX = W / 2 - barW / 2;
    ctx.fillStyle = 'rgba(8,15,30,0.82)';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(barX, 8, barW, 30, 12) : ctx.rect(barX, 8, barW, 30);
    ctx.fill();
    const total = TOTAL_NIGHTS * HUNT.nightSeconds;
    const ratio = Math.max(0, state.timeLeft / total);
    drawBar(ctx, barX + 10, 18, barW - 150, 10, ratio, { low: ratio <= 0.2, mid: ratio <= 0.45 });
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 12px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`第 ${state.night}/${TOTAL_NIGHTS} 夜 · 剩 ${Math.ceil(state.timeLeft)}s`, barX + 12, 34);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fca5a5';
    ctx.fillText(`已拆 ${h.bedsBroken}/${state.totalRooms} 床`, barX + barW - 12, 23);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';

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

  function roomsPanelHtml() {
    if (!el.rooms) return '';
    const cards = state.rooms.map((room) => {
      const edit = isPvp && !room.isAI && room.alive && state.phase !== 'over';
      const slots = room.slots.map((slot) => {
        const txt = slotChip(slot.tower);
        const can = edit && (!slot.tower ? room.gold >= TOWER_DEFS[buildType].cost : true);
        return `<button class="ht-slot${slot.tower ? ' is-built' : ''}" data-room="${room.id}" data-slot="${slot.id}" type="button"${can ? '' : ' disabled'}>${slot.id}·${txt}</button>`;
      }).join('');
      const doorCost = doorUpgradeCost(room.doorLevel);
      const bedCost = bedUpgradeCost(room.bedLevel);
      const rebuild = room.doorHp <= 0 ? doorRebuildCost(room.doorLevel) : 0;
      return `<div class="ht-room${room.alive ? '' : ' is-dead'}">
        <div class="ht-room-head">
          <b style="color:${room.color}">${escapeHtml(room.name)}</b>
          <span>${room.isAI ? 'AI 宿舍' : '真人守床'}</span>
          <em>${room.alive ? `🪙${Math.floor(room.gold)}` : '床已被拆'}</em>
        </div>
        <div class="ht-room-bars">
          <span>门 ${room.doorHp > 0 ? `${Math.ceil(room.doorHp)}/${doorMaxHp(room.doorLevel)} Lv.${room.doorLevel}` : '已破'}</span>
          <span>床 ${Math.ceil(Math.max(0, room.bedHp))}/${bedMaxHp(room.bedLevel)} Lv.${room.bedLevel}</span>
        </div>
        <div class="ht-slots">${slots}</div>
        ${edit ? `<div class="ht-room-actions">
          <button class="btn btn-ghost btn-xs" data-door="${room.id}" type="button"${room.gold >= doorCost && room.doorHp > 0 && room.doorLevel < 8 ? '' : ' disabled'}>升门 ${doorCost}</button>
          <button class="btn btn-ghost btn-xs" data-rebuild="${room.id}" type="button"${rebuild && room.gold >= rebuild ? '' : ' disabled'}>重装门 ${rebuild || '*'}</button>
          <button class="btn btn-ghost btn-xs" data-bed="${room.id}" type="button"${room.gold >= bedCost && room.bedLevel < 8 ? '' : ' disabled'}>升床 ${bedCost}</button>
        </div>` : ''}
      </div>`;
    }).join('');
    const toggle = isPvp ? `<div class="ht-build-toggle">
      <span>点击空位建造：</span>
      <button class="ht-type${buildType === 'gun' ? ' active' : ''}" data-buildtype="gun" type="button">🔫 炮台 ${TOWER_DEFS.gun.cost}</button>
      <button class="ht-type${buildType === 'slow' ? ' active' : ''}" data-buildtype="slow" type="button">❄️ 减速 ${TOWER_DEFS.slow.cost}</button>
    </div>` : '';
    return toggle + cards;
  }

  function upgradePanelHtml() {
    const h = state.hunter;
    return HUNT_UPGRADES.map((u) => {
      const cost = huntUpgradeCost(h, u.id);
      const level = (h.upgrades[u.id] || 0);
      const can = h.energy >= cost && state.phase !== 'over';
      return `<button class="ht-upg" data-upgrade="${u.id}" type="button"${can ? '' : ' disabled'}>
        <span class="ht-upg-emoji">${u.emoji}</span>
        <span class="ht-upg-name">${u.name}${level ? ` ×${level}` : ''}</span>
        <span class="ht-upg-cost">${cost} 梦力</span>
      </button>`;
    }).join('');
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
    if (el.upgrade) {
      const html = upgradePanelHtml();
      if (el.upgrade.dataset.sig !== html) {
        el.upgrade.dataset.sig = html;
        el.upgrade.innerHTML = html;
      }
    }
    if (el.rooms) {
      const html = roomsPanelHtml();
      if (el.rooms.dataset.sig !== html) {
        el.rooms.dataset.sig = html;
        el.rooms.innerHTML = html;
      }
    }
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
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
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
      el.rooms.dataset.sig = '';
      updateDom();
      return;
    }
    const doorBtn = ev.target.closest('[data-door]');
    if (doorBtn && !doorBtn.disabled) {
      const roomId = Number(doorBtn.dataset.door);
      if (typeof onAction === 'function') onAction({ type: 'upgrade-door', roomId });
      return;
    }
    const rebuildBtn = ev.target.closest('[data-rebuild]');
    if (rebuildBtn && !rebuildBtn.disabled) {
      const roomId = Number(rebuildBtn.dataset.rebuild);
      if (typeof onAction === 'function') onAction({ type: 'rebuild-door', roomId });
      return;
    }
    const bedBtn = ev.target.closest('[data-bed]');
    if (bedBtn && !bedBtn.disabled) {
      const roomId = Number(bedBtn.dataset.bed);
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

  updateDom();
  raf = requestAnimationFrame(frame);

  return {
    draw,
    updateDom,
    destroy() {
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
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
        <div class="tp-hint" id="ht-hint">点击地图移动猎梦者，贴到房门/床附近会自动开拆；也可以用 WASD / 方向键走位。</div>
        <div class="tp-overlay" id="ht-overlay" hidden></div>
      </div>
      <div class="ht-upgrade-bar" id="ht-upgrade"></div>
      <p class="tp-tip-line">${pvp
    ? '同屏非对称：一位真人操控猎梦者，其余玩家守床，可在右侧面板建造与升级。'
    : '单人反向塔防：你操控猎梦者，对面是会自己布防的 AI 宿舍。'}</p>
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
