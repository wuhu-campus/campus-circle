// 躺平发育共享舞台：HUD、画布、建造面板、输入与渲染循环（本地与联机共用）

import { icon, toast } from '../ui.js';
import { rulesDetails } from './common.js';
import { difficultyLabel } from './tangping-difficulty.js';
import {
  W, H, TOTAL_NIGHTS, DOOR_X, DOOR_Y, BED_X, BED_Y,
  TOWER_DEFS, rulesHtml,
  gunDamage, gunRange, gunRate, slowRange, slowFactor,
  towerUpgradeCost, towerSellValue, doorMaxHp, bedMaxHp, bedIncome,
  doorUpgradeCost, bedUpgradeCost, doorRebuildCost, dist, slotHalf,
  bedMaxHpFor, bedIncomeFor, bossOf, bedMaxOf, bedIncomeOf, walletBedOf, walletGoldOf, aliveBeds,
} from './tangping-engine.js';
import { drawTangpingScene } from './tangping-draw.js';

export function tangpingLayoutHtml({
  showPause = true,
  showRestart = true,
  note = '点击地图上的方格建造位建造或升级建筑，房门和床的升级在下方操作。',
  hudExtraHtml = '',
  tipHtml = '',
  rulesHtmlText = rulesHtml(),
  tips = null,
  buildExtraHtml = '',
} = {}) {
  return `<div class="tp-layout">
    <section class="card tp-main-card">
      <div class="tp-hud" id="tp-hud">
        <div class="tp-hud-item"><span>轮次</span><b id="tp-night">第 1 轮</b></div>
        <div class="tp-hud-item tp-hud-gold"><span id="tp-gold-label">金币</span><b id="tp-gold">70</b></div>
        <div class="tp-hud-item"><span>产币</span><b id="tp-income">+2.2/秒</b></div>
        <div class="tp-hud-item"><span>房门</span><b id="tp-door">260 / 260</b></div>
        <div class="tp-hud-item"><span id="tp-bed-label">床</span><b id="tp-bed">160 / 160</b></div>
        <div class="tp-hud-item"><span>难度</span><b id="tp-diff">普通</b></div>
        ${hudExtraHtml}
        <div class="tp-hud-btns">
          ${showPause ? `<button class="btn btn-ghost btn-sm" id="tp-pause" type="button">${icon('pause')}<span>暂停</span></button>` : ''}
          ${showRestart ? `<button class="btn btn-ghost btn-sm" id="tp-restart" type="button">${icon('refresh')}<span>重开</span></button>` : ''}
        </div>
      </div>
      <div class="tp-team" id="tp-team" hidden></div>
      <div class="tp-stage">
        <canvas id="tp-canvas" width="1600" height="1000" aria-label="躺平发育游戏画面"></canvas>
        <div class="tp-phase-chip" id="tp-phase-chip"></div>
        <div class="tp-overlay" id="tp-overlay" hidden></div>
      </div>
      <div class="tp-build" id="tp-build"></div>
      ${buildExtraHtml}
      <p class="games-note" id="tp-hint">${icon('info')} ${note}</p>
    </section>
    <aside class="tp-side">
      <section class="card tp-rules-card">${rulesDetails('躺平发育 · 玩法速查', rulesHtmlText, true)}</section>
      <section class="card tp-tip-card">
        <h3>${icon('sparkles')} 小提示</h3>
        <ul class="tp-tips">
          ${(tips && tips.length ? tips : [
            '全场只有一只猎梦，开局先把 2 座炮台摆在门口两侧，再把床升到 2 级，产币才滚得起来。',
            '它的血打到 18% 就掉头爬回去补血，撤退那段路还在挨枪——火力够猛就能在它爬到裂隙前收掉。',
            '每把它打退一轮都会给一笔击退奖励，轮次越靠后给得越多，别把金币全砸在门上。',
            '房门掉到七成就补一级；它一旦开始啃床，床血掉得比你补门快得多。',
          ]).map((t) => `<li>${t}</li>`).join('')}
        </ul>
      </section>
      ${tipHtml}
    </aside>
  </div>`;
}

export function mountTangpingStage(opts) {
  const {
    root, state,
    onStep = null,
    onAction = null,
    onSelectSlot = null,
    canEdit = () => true,
    showPause = true,
    showRestart = true,
    onPause = null,
    onRestart = null,
    onAgain = null,
    waitHostOverlay = false,
    onOutcome = null,
  } = opts;

  const canvas = root.querySelector('#tp-canvas');
  const el = {
    night: root.querySelector('#tp-night'),
    gold: root.querySelector('#tp-gold'),
    income: root.querySelector('#tp-income'),
    door: root.querySelector('#tp-door'),
    bed: root.querySelector('#tp-bed'),
    diff: root.querySelector('#tp-diff'),
    pause: root.querySelector('#tp-pause'),
    restart: root.querySelector('#tp-restart'),
    phaseChip: root.querySelector('#tp-phase-chip'),
    overlay: root.querySelector('#tp-overlay'),
    build: root.querySelector('#tp-build'),
    hint: root.querySelector('#tp-hint'),
    hud: root.querySelector('#tp-hud'),
    team: root.querySelector('#tp-team'),
    goldLabel: root.querySelector('#tp-gold-label'),
    bedLabel: root.querySelector('#tp-bed-label'),
  };
  const ctx = canvas ? canvas.getContext('2d') : null;
  if (ctx) ctx.setTransform(2, 0, 0, 2, 0, 0);

  let raf = 0;
  let lastTs = 0;
  let lastPanelSig = '';
  let lastOverlayKey = '';
  let lastPauseLabel = '';
  let prevPhase = state.phase;
  let destroyed = false;

  function addFloat(text, x, y, color = '#fde047') {
    state.floatTexts.push({ text, x, y, life: 1.0, color });
  }

  function buildPanelHtml() {
    if (!el.build) return '';
    const editable = !!canEdit();
    const selected = state.selectedSlot != null ? state.slots.find((s) => s.id === state.selectedSlot) : null;
    const dis = (cond) => (cond || !editable ? ' disabled' : '');
    // 多床合作：所有按钮都按「当前操作这张床」自己的金币判断
    const activeBed = state.beds ? walletBedOf(state) : null;
    const gold = state.beds ? walletGoldOf(state) : state.gold;
    const slotHtml = selected ? (() => {
      if (!selected.tower) {
        const c1 = TOWER_DEFS.gun.cost;
        const c2 = TOWER_DEFS.slow.cost;
        return `<div class="tp-build-info"><b>建造位 ${selected.id}</b><span>选择要建造的建筑</span></div>
          <div class="tp-build-actions">
            <button class="btn btn-primary btn-sm" data-tp="build-gun" type="button"${dis(gold < c1)}>🔫 炮台 · ${c1} 金币</button>
            <button class="btn btn-ghost btn-sm" data-tp="build-slow" type="button"${dis(gold < c2)}>❄️ 减速塔 · ${c2} 金币</button>
            <button class="btn btn-ghost btn-sm" data-tp="deselect" type="button">取消选中</button>
          </div>`;
      }
      const def = TOWER_DEFS[selected.tower.type];
      const lv = selected.tower.level;
      const maxed = lv >= def.maxLevel;
      const cost = towerUpgradeCost(selected.tower);
      const stat = selected.tower.type === 'gun'
        ? `伤害 ${gunDamage(lv)} · 射程 ${gunRange(lv)} · 间隔 ${gunRate(lv).toFixed(2)}s`
        : `减速 ${Math.round((1 - slowFactor(lv)) * 100)}% · 范围 ${slowRange(lv)}`;
      return `<div class="tp-build-info"><b>${def.emoji} ${def.name} Lv.${lv}</b><span>${stat}</span></div>
        <div class="tp-build-actions">
          <button class="btn btn-primary btn-sm" data-tp="upgrade-tower" type="button"${dis(maxed || gold < cost)}>${maxed ? '已满级' : `升级 · ${cost} 金币`}</button>
          <button class="btn btn-ghost btn-sm tp-sell" data-tp="sell-tower" type="button"${dis(false)}>🧹 拆卸返还 ${towerSellValue(selected.tower)} 金币</button>
          <button class="btn btn-ghost btn-sm" data-tp="deselect" type="button">取消选中</button>
        </div>`;
    })() : `<div class="tp-build-info"><b>建造位</b><span>${activeBed ? `当前操作：${activeBed.name}（金币 ${Math.floor(activeBed.gold)}）` : '点击地图上的方格空位或已有建筑'}</span></div>`;

    const doorMax = doorMaxHp(state.doorLevel);
    const bedLevel = activeBed ? activeBed.level : state.bedLevel;
    const doorCost = doorUpgradeCost(state.doorLevel);
    const bedCost = bedUpgradeCost(bedLevel);
    const doorMaxed = state.doorLevel >= 8;
    const bedMaxed = bedLevel >= 8;
    const doorBroken = state.doorHp <= 0;
    const rebuildCost = doorRebuildCost(state.doorLevel);
    const bedIncomeNext = activeBed ? bedIncomeOf(state, { level: bedLevel + 1 }) : bedIncomeFor(state, state.bedLevel + 1);
    const bedName = activeBed ? `${activeBed.name} 的床` : state.coop ? '多人床' : '床';
    const doorBtn = doorBroken
      ? `<button class="btn btn-primary btn-sm" data-tp="rebuild-door" type="button"${dis(gold < rebuildCost)}>🚪 重装房门 ${rebuildCost} 金币 <small>回复 ${Math.round(doorMax * 0.55)} 血</small></button>`
      : `<button class="btn btn-ghost btn-sm" data-tp="upgrade-door" type="button"${dis(doorMaxed || gold < doorCost)}>🚪 升级房门 ${doorMaxed ? '已满级' : `${doorCost} 金币`} <small>Lv.${state.doorLevel} · ${doorMax}</small></button>`;
    return `<div class="tp-build-main">${slotHtml}</div>
      <div class="tp-build-side">
        ${doorBtn}
        <button class="btn btn-ghost btn-sm" data-tp="upgrade-bed" type="button"${dis(bedMaxed || gold < bedCost)}>🛏️ 升级${bedName} ${bedMaxed ? '已满级' : `${bedCost} 金币`} <small>Lv.${bedLevel} · +${bedIncomeNext.toFixed(1)}/秒</small></button>
      </div>`;
  }

  function panelSig() {
    const sel = state.slots.find((s) => s.id === state.selectedSlot);
    const tw = sel && sel.tower;
    const towerCost = tw ? towerUpgradeCost(tw) : 0;
    const activeBed = state.beds ? walletBedOf(state) : null;
    const gold = state.beds ? walletGoldOf(state) : state.gold;
    const bedLevel = activeBed ? activeBed.level : state.bedLevel;
    const base = [
      state.selectedSlot,
      tw ? `${tw.type}${tw.level}` : 'empty',
      state.doorLevel, bedLevel,
      activeBed ? `${activeBed.id}:${Math.floor(activeBed.gold)}` : '',
      state.doorHp > 0 ? 1 : 0,
      gold >= TOWER_DEFS.gun.cost,
      gold >= TOWER_DEFS.slow.cost,
      tw ? gold >= towerCost : false,
      gold >= doorUpgradeCost(state.doorLevel),
      gold >= doorRebuildCost(state.doorLevel),
      gold >= bedUpgradeCost(bedLevel),
      canEdit() ? 1 : 0,
    ].join('|');
    return base;
  }

  function renderOverlay() {
    if (!el.overlay) return;
    if (state.phase !== 'over' || !state.outcome) {
      if (!el.overlay.hidden) el.overlay.hidden = true;
      lastOverlayKey = '';
      return;
    }
    const win = state.outcome === 'win';
    const key = `${state.outcome}|${state.night}|${state.totalKills}|${waitHostOverlay ? 'w' : 'b'}`;
    if (key === lastOverlayKey) return;
    lastOverlayKey = key;
    el.overlay.hidden = false;
    const crew = state.coop ? (state.sleepers || []).length : 0;
    const bedAlive = state.beds ? aliveBeds(state).length : 0;
    const winTitle = state.beds
      ? `${bedAlive}/${state.bedCount} 张床把猎梦打死了！`
      : state.coop ? `${crew} 人把猎梦打死了！` : '猎梦被打死了！';
    const loseTitle = state.beds
      ? `${state.bedCount} 张床全被拆了`
      : state.coop ? `${crew} 人的床被拆了` : '床被猎梦拆了';
    const winDesc = state.beds
      ? `一房 ${state.bedCount} 张床、各管各的金币，一路撑到第 ${state.night} 轮才把它打死，中途把它打退回血 ${state.pushed} 次。`
      : state.coop
        ? `一张多人床挤着 ${crew} 个人，一路撑到第 ${state.night} 轮才把它打死，中途把它打退回血 ${state.pushed} 次。`
        : `一路撑到第 ${state.night} 轮，终于把猎梦打死，中途把它打退回血 ${state.pushed} 次。`;
    const loseDesc = state.beds
      ? `最后一张床也没守住，坚持到第 ${state.night} 轮，全场把它打退回血 ${state.pushed} 次。每人先把 2 座炮台铺在门口、轮流升床会更稳。`
      : state.coop
        ? `多人床没能撑住，坚持到第 ${state.night} 轮，全场把它打退回血 ${state.pushed} 次。多铺两座炮台、早点升床会更稳。`
        : `坚持到第 ${state.night} 轮，把它打退回血 ${state.pushed} 次，最后一轮没扛住。`;
    const timeoutBtn = waitHostOverlay
      ? '<p class="tp-overlay-wait">等待房主重新开始…</p>'
      : '<button class="btn btn-primary" id="tp-again" type="button">' + icon('refresh') + '<span>再来一局</span></button>';
    el.overlay.innerHTML = `<div class="tp-overlay-card ${win ? 'win' : 'lose'}">
        <span class="tp-overlay-emoji">${win ? '🌅' : '💀'}</span>
        <h3>${win ? winTitle : loseTitle}</h3>
        <p>${win ? winDesc : loseDesc}</p>
        ${timeoutBtn}
      </div>`;
    const again = el.overlay.querySelector('#tp-again');
    if (again) again.addEventListener('click', () => {
      if (typeof onAgain === 'function') onAgain();
      else if (typeof onRestart === 'function') onRestart();
    });
  }

  function teamHtml() {
    if (!state.beds) return '';
    return state.beds.map((bed) => {
      const cls = ['tp-team-chip'];
      if (state.activeBed === bed.id) cls.push('active');
      if (!bed.occupied) cls.push('empty');
      if (!bed.alive) cls.push('dead');
      const hp = Math.max(0, Math.ceil(bed.hp));
      const max = bedMaxOf(state, bed);
      return `<button type="button" class="${cls.join(' ')}" data-bed="${bed.id}"${bed.occupied && bed.alive ? '' : ' disabled'}>
        <i style="background:${bed.color}"></i>
        <b>${bed.name}</b>
        <span>🪙 ${Math.floor(bed.gold)}</span>
        <span class="tp-team-hp">🛏️ ${hp}/${max} · Lv.${bed.level}</span>
      </button>`;
    }).join('');
  }

  function updateDom() {
    if (!el.night) return;
    const activeBed = state.beds ? walletBedOf(state) : null;
    const goldLabel = el.goldLabel;
    const bedLabel = el.bedLabel;
    if (goldLabel) goldLabel.textContent = activeBed ? `${activeBed.name} 金币` : '金币';
    if (bedLabel) bedLabel.textContent = activeBed ? `${activeBed.name} 的床` : '床';
    el.night.textContent = `第 ${state.night} 轮`;
    el.gold.textContent = String(Math.floor(state.beds ? walletGoldOf(state) : state.gold));
    el.income.textContent = `+${(activeBed ? bedIncomeOf(state, activeBed) : bedIncomeFor(state, state.bedLevel)).toFixed(1)}/秒`;
    el.door.textContent = `${Math.ceil(Math.max(0, state.doorHp))} / ${doorMaxHp(state.doorLevel)}`;
    el.bed.textContent = activeBed
      ? `${Math.ceil(Math.max(0, activeBed.hp))} / ${bedMaxOf(state, activeBed)}`
      : `${Math.ceil(Math.max(0, state.bedHp))} / ${bedMaxHpFor(state, state.bedLevel)}`;
    if (el.team) {
      const key = state.beds
        ? state.beds.map((b) => `${b.id}:${b.alive ? 1 : 0}:${b.occupied ? 1 : 0}:${Math.floor(b.gold)}:${Math.ceil(b.hp)}:${b.level}:${state.activeBed === b.id ? 1 : 0}`).join(',')
        : '';
      const wantHidden = !state.beds;
      if (el.team.hidden !== wantHidden || el.team.dataset.key !== key) {
        el.team.hidden = wantHidden;
        el.team.dataset.key = key;
        el.team.innerHTML = teamHtml();
      }
    }
    if (el.diff) el.diff.textContent = difficultyLabel(state.difficulty);
    if (el.pause) {
      const pauseLabel = state.paused ? '继续' : '暂停';
      if (pauseLabel !== lastPauseLabel) {
        lastPauseLabel = pauseLabel;
        el.pause.innerHTML = `${icon(state.paused ? 'play' : 'pause')}<span>${pauseLabel}</span>`;
      }
    }
    if (el.phaseChip) {
      if (state.phase === 'prep') {
        el.phaseChip.textContent = `准备 ${Math.ceil(Math.max(0, state.prep))}s`;
        el.phaseChip.className = 'tp-phase-chip prep';
      } else if (state.phase === 'wave') {
        const boss = bossOf(state);
        if (!boss) {
          el.phaseChip.textContent = `第 ${state.night} 轮`;
        } else if (boss.state === 'retreat' || boss.state === 'heal') {
          el.phaseChip.textContent = `第 ${state.night} 轮 · 猎梦缩回去回血 ${Math.max(0, Math.round((boss.hp / boss.maxHp) * 100))}%`;
        } else {
          el.phaseChip.textContent = `第 ${state.night} 轮 · 猎梦 ${Math.max(0, Math.round((boss.hp / boss.maxHp) * 100))}%`;
        }
        el.phaseChip.className = 'tp-phase-chip wave';
      } else {
        el.phaseChip.textContent = state.outcome === 'win' ? '守夜成功' : '防线失守';
        el.phaseChip.className = `tp-phase-chip ${state.outcome === 'win' ? 'win' : 'lose'}`;
      }
    }
    if (el.build) {
      const sig = panelSig();
      if (sig !== lastPanelSig) {
        lastPanelSig = sig;
        el.build.innerHTML = buildPanelHtml();
      }
    }
    if (state.phase !== prevPhase) {
      if (state.phase === 'over' && state.outcome) {
        if (typeof onOutcome === 'function') onOutcome(state.outcome);
        else if (state.outcome === 'win') toast('猎梦被打死了，躺平成功！', 'success', 3200);
        else toast('床被猎梦拆了……下次多铺两座炮台吧！', 'error', 3200);
      }
      prevPhase = state.phase;
    }
  }

  function draw() {
    if (!ctx) return;
    ctx.save();
    if (state.shake > 0) {
      const s = state.shake * 10;
      ctx.translate((Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
    }
    drawTangpingScene(ctx, state);
    ctx.restore();
    if (state.paused && state.phase !== 'over') {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 26px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('已暂停', W / 2, H / 2 - 8);
      ctx.font = '14px system-ui, sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText('按空格或点击「继续」恢复游戏', W / 2, H / 2 + 26);
    }
  }

  function refresh() {
    updateDom();
    draw();
    renderOverlay();
  }

  function dispatchAction(action) {
    if (typeof onAction === 'function') {
      const res = onAction(action);
      if (res && res.ok === false && res.message) toast(res.message, 'info', 1500);
    }
  }

  function onCanvasClick(e) {
    if (state.phase === 'over' || !canEdit()) return;
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) * (W / rect.width);
    const y = (e.clientY - rect.top) * (H / rect.height);
    let hit = null;
    let bestD = Infinity;
    for (const slot of state.slots) {
      // 吸附：格子外再给 10px 容差，取最近的一个；严格方框判定会让手一抖就落空
      const grab = slotHalf(slot) + 10;
      const dx = Math.abs(x - slot.x);
      const dy = Math.abs(y - slot.y);
      if (dx > grab || dy > grab) continue;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; hit = slot; }
    }
    if (hit) {
      const next = state.selectedSlot === hit.id ? null : hit.id;
      if (typeof onSelectSlot === 'function') onSelectSlot(next);
      else state.selectedSlot = next;
      lastPanelSig = '';
      refresh();
      return;
    }
    // 多床合作：点某张床就切到这张床操作
    if (state.beds) {
      const bed = state.beds.find((b) => b.occupied && b.alive
        && Math.abs(x - b.x) <= b.w / 2 + 6 && Math.abs(y - b.y) <= b.h / 2 + 8);
      if (bed && state.activeBed !== bed.id) {
        state.activeBed = bed.id;
        lastPanelSig = '';
        refresh();
      }
    }
  }

  function onTeamClick(e) {
    const btn = e.target.closest('button[data-bed]');
    if (!btn || btn.disabled || !state.beds) return;
    const id = Number(btn.dataset.bed);
    if (state.activeBed === id) return;
    state.activeBed = id;
    lastPanelSig = '';
    refresh();
  }

  function onBuildClick(e) {
    const btn = e.target.closest('button[data-tp]');
    if (!btn || btn.disabled) return;
    const act = btn.dataset.tp;
    const selected = state.selectedSlot != null ? state.slots.find((s) => s.id === state.selectedSlot) : null;
    if (act === 'deselect') {
      if (typeof onSelectSlot === 'function') onSelectSlot(null);
      else state.selectedSlot = null;
    } else if (act === 'build-gun' || act === 'build-slow') {
      if (!selected || selected.tower) return;
      dispatchAction({ type: act, slotId: selected.id });
    } else if (act === 'upgrade-tower' || act === 'sell-tower') {
      if (!selected || !selected.tower) return;
      dispatchAction({ type: act, slotId: selected.id });
    } else if (act === 'upgrade-door' || act === 'rebuild-door') {
      dispatchAction({ type: act });
    } else if (act === 'upgrade-bed') {
      dispatchAction({ type: act });
    }
    lastPanelSig = '';
    refresh();
  }

  function togglePause() {
    if (state.phase === 'over') return;
    if (typeof onPause === 'function') onPause(!state.paused);
    else state.paused = !state.paused;
    refresh();
  }

  function onPauseClick() {
    if (!showPause) return;
    togglePause();
  }

  function onRestartClick() {
    if (!showRestart) return;
    if (typeof onRestart === 'function') onRestart();
  }

  function onKey(e) {
    if (!showPause) return;
    if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
    if (e.code === 'Space' && state.phase !== 'over') {
      e.preventDefault();
      togglePause();
    }
  }

  if (canvas) canvas.addEventListener('click', onCanvasClick);
  if (el.team) el.team.addEventListener('click', onTeamClick);
  if (el.build) el.build.addEventListener('click', onBuildClick);
  if (el.pause) el.pause.addEventListener('click', onPauseClick);
  if (el.restart) el.restart.addEventListener('click', onRestartClick);
  if (showPause) window.addEventListener('keydown', onKey);

  function frame(ts) {
    if (destroyed) return;
    raf = requestAnimationFrame(frame);
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    if (!state.paused && state.phase !== 'over' && typeof onStep === 'function') {
      try { onStep(dt); } catch (err) { console.error('[tangping]', err); }
    }
    draw();
    updateDom();
    renderOverlay();
  }

  refresh();
  raf = requestAnimationFrame(frame);

  return {
    refresh,
    resetUi() {
      lastPanelSig = '';
      lastOverlayKey = '';
      lastPauseLabel = '';
    },
    draw,
    updateDom,
    renderOverlay,
    destroy() {
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      if (canvas) canvas.removeEventListener('click', onCanvasClick);
      if (el.team) el.team.removeEventListener('click', onTeamClick);
      if (el.build) el.build.removeEventListener('click', onBuildClick);
      if (el.pause) el.pause.removeEventListener('click', onPauseClick);
      if (el.restart) el.restart.removeEventListener('click', onRestartClick);
      if (showPause) window.removeEventListener('keydown', onKey);
    },
  };
}
