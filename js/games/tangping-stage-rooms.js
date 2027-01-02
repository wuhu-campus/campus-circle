// 躺平发育 · 多人同屏舞台（线下 2~4 人 / 人机室友共用）
import { icon, toast } from '../ui.js';
import { rulesDetails } from './common.js';
import { difficultyLabel } from './tangping-difficulty.js';
import {
  W, H, TOTAL_NIGHTS, TOWER_DEFS, rulesHtml,
  gunDamage, gunRange, gunRate, slowRange, slowFactor,
  towerUpgradeCost, towerSellValue, doorMaxHp, bedMaxHp, bedIncome,
  doorUpgradeCost, bedUpgradeCost, doorRebuildCost, bossOf, slotHalf,
  corridorInput, corridorWalkTo, CORRIDOR_TIME,
} from './tangping-rooms-engine.js';
import { drawMultiScene } from './tangping-draw-rooms.js';

export function multiLayoutHtml({ mode = 'local', tipHtml = '', note: noteText = '' } = {}) {
  const bots = mode === 'bots';
  const note = noteText || (bots
    ? '开局在走廊里花 30 秒挑一间空房并上床（WASD 或点地板走位），房间自己选，躺下后这间房就归你、床才产币；全场只有一只猎梦在砸房，AI 室友会自己建塔升级。点击自己房间的空位建造，别人的房间不能操作。'
    : '2~4 人共用这台设备（同屏真人至多 2 位，其余位由 AI 室友补）：开局走廊 30 秒，房间自己选，走进任意一间空房就上床，谁先躺下这间房就归谁、先开始攒金币；全场只有一只猎梦，它一间房一间房地砸。点自己那一列的空位建造，金币各房独立，谁的床被拆谁出局。');
  return `<div class="tp-layout">
    <section class="card tp-main-card">
      <div class="tp-hud" id="tp-hud">
        <div class="tp-hud-item"><span>轮次</span><b id="tp-night">第 1 轮</b></div>
        <div class="tp-hud-item"><span>猎梦</span><b id="tp-boss">还没下楼</b></div>
        <div class="tp-hud-item"><span>守住</span><b id="tp-alive">1 / 1</b></div>
        <div class="tp-hud-item"><span>难度</span><b id="tp-diff">普通</b></div>
        <div class="tp-hud-btns">
          <button class="btn btn-ghost btn-sm" id="tp-pause" type="button">${icon('pause')}<span>暂停</span></button>
          <button class="btn btn-ghost btn-sm" id="tp-restart" type="button">${icon('refresh')}<span>重开</span></button>
        </div>
      </div>
      <div class="tp-team" id="tp-team"></div>
      <div class="tp-stage">
        <canvas id="tp-canvas" width="1600" height="1000" aria-label="躺平发育游戏画面"></canvas>
        <div class="tp-phase-chip" id="tp-phase-chip"></div>
        <div class="tp-overlay" id="tp-overlay" hidden></div>
      </div>
      <div class="tp-build" id="tp-build"></div>
      <p class="games-note" id="tp-hint">${icon('info')} ${note}</p>
    </section>
    <aside class="tp-side">
      <section class="card tp-rules-card">${rulesDetails('躺平发育 · 玩法速查', rulesHtml(), true)}</section>
      <section class="card tp-tip-card">
        <h3>${icon('sparkles')} 小提示</h3>
        <ul class="tp-tips">
          <li>开局先在走廊里：30 秒内把小人走进任意一间空房就上床（1 号位 WASD、2 号位方向键，也可以直接点地板）——房间自己选，谁先躺进去归谁，躺下之后床才开始吐金币。</li>
          <li>全场只有一只猎梦，它一间房一间房砸过去；炮台够得到的都能开火，隔壁房的火力也能帮上忙。</li>
          <li>开局 162 金币：先摆两座炮台，再把床升到 2 级让产币滚起来。</li>
          <li>点一下自己那一列的空位就能建造；顶上一排房间数据卡同步显示每间房的金币、产币、门和床，点哪张就切到哪间房。</li>
          <li>它血掉到 18% 就爬回顶部回血，每被击退一轮每间房都有金币奖励；只有把它打死才全队算赢。</li>
        </ul>
      </section>
      ${tipHtml}
    </aside>
  </div>`;
}

export function mountMultiStage(opts) {
  const {
    root,
    state,
    onStep = null,
    onAction = null,
    onPause = null,
    onRestart = null,
    onAgain = null,
    onOutcome = null,
    canEditRoom = (room) => !room.isAI && room.alive,
    showPause = true,
    showRestart = true,
  } = opts;

  const canvas = root.querySelector('#tp-canvas');
  const el = {
    night: root.querySelector('#tp-night'),
    boss: root.querySelector('#tp-boss'),
    alive: root.querySelector('#tp-alive'),
    diff: root.querySelector('#tp-diff'),
    pause: root.querySelector('#tp-pause'),
    restart: root.querySelector('#tp-restart'),
    phaseChip: root.querySelector('#tp-phase-chip'),
    overlay: root.querySelector('#tp-overlay'),
    build: root.querySelector('#tp-build'),
    bar: root.querySelector('#tp-team'),
  };
  const ctx = canvas ? canvas.getContext('2d') : null;
  if (ctx) ctx.setTransform(2, 0, 0, 2, 0, 0);

  let raf = 0;
  let lastTs = 0;
  let lastPanelSig = '';
  let lastBarSig = '';
  let lastOverlayKey = '';
  let lastPauseLabel = '';
  let destroyed = false;

  const activeRoom = () => state.rooms[state.activeRoom] || state.rooms[0];
  // 走廊里点地板走的是「自己的小人」：房是自己选的，小人可能已经换到别的房里
  function mySleeperRoom() {
    const act = state.rooms[state.activeRoom];
    if (act && !act.isAI && act.sleeper && !act.sleeper.inBed) return act;
    const awake = state.rooms
      .filter((r) => !r.isAI && r.sleeper && !r.sleeper.inBed)
      .sort((a, b) => (a.playerIdx || 0) - (b.playerIdx || 0));
    return awake[0] || state.rooms.filter((r) => !r.isAI)[0] || null;
  }
  const selectedSlot = () => {
    if (!state.selected) return null;
    const room = state.rooms[state.selected.roomId];
    if (!room) return null;
    return room.slots.find((s) => s.id === state.selected.slotId) || null;
  };

  function setActive(roomId) {
    if (!state.rooms[roomId]) return;
    state.activeRoom = roomId;
    if (state.selected && state.selected.roomId !== roomId) state.selected = null;
    lastPanelSig = '';
    lastBarSig = '';
  }

  // 每间房一张数据卡：金币、产币、门/床同步显示，点一下切换正在看的房间
  function teamHtml() {
    // 房间自己选、还可能中途换人，所以「你 / 队友」按人的序号排，不按房间号
    const humans = state.rooms
      .filter((r) => !r.isAI)
      .sort((a, b) => (a.playerIdx || 0) - (b.playerIdx || 0));
    const corridor = state.phase === 'corridor';
    return state.rooms.map((room, i) => {
      const active = state.activeRoom === room.id;
      const mine = !room.isAI;
      const seat = mine
        ? (humans.indexOf(room) === 0 ? '👤 你' : '👤 队友')
        : '🤖 AI';
      const doorMax = doorMaxHp(room.doorLevel);
      const bedMax = bedMaxHp(room.bedLevel);
      const doorPct = Math.max(0, Math.min(100, Math.round((room.doorHp / doorMax) * 100)));
      const bedPct = Math.max(0, Math.min(100, Math.round((room.bedHp / bedMax) * 100)));
      const lying = !!(room.sleeper && room.sleeper.inBed);
      const tag = !room.alive
        ? '<em class="tp-tcard-out">出局</em>'
        : (corridor
          ? (lying ? '<em class="tp-tcard-ok">已上床</em>' : '<em class="tp-tcard-wait">走廊中</em>')
          : '');
      const gold = Math.floor(room.gold);
      const income = bedIncome(room.bedLevel);
      return `<button class="tp-tcard${active ? ' active' : ''}${room.alive ? '' : ' dead'}" data-room="${room.id}" type="button" title="查看 ${i + 1} 号房（${room.name}）">
        <div class="tp-tcard-top">
          <i style="background:${room.color}"></i>
          <b>${i + 1}号房</b>
          <em class="tp-tcard-seat${mine ? '' : ' ai'}">${seat}</em>
          ${tag}
        </div>
        <div class="tp-tcard-gold">🪙 ${gold}<small>${room.alive ? `+${income.toFixed(1)}/秒` : '床没了'}</small></div>
        <div class="tp-tcard-bars">
          <span class="tp-tbar door"><i style="width:${doorPct}%"></i></span>
          <span class="tp-tbar bed"><i style="width:${bedPct}%"></i></span>
        </div>
        <div class="tp-tcard-sub">🚪${Math.ceil(Math.max(0, room.doorHp))}·L${room.doorLevel} <i>|</i> 🛏️${Math.ceil(Math.max(0, room.bedHp))}·L${room.bedLevel}</div>
      </button>`;
    }).join('');
  }

  function barSig() {
    return state.rooms.map((r) => [
      r.id, r.alive ? 1 : 0, Math.floor(r.gold), r.doorLevel, r.bedLevel,
      Math.ceil(r.doorHp), Math.ceil(r.bedHp),
      r.sleeper && r.sleeper.inBed ? 1 : 0,
      state.activeRoom === r.id ? 1 : 0,
    ].join(':')).join('|') + `#${state.phase}`;
  }

  function buildPanelHtml() {
    const room = activeRoom();
    if (!room) return '';
    if (state.phase === 'corridor') {
      const s = room.sleeper;
      const inBed = !!(s && s.inBed);
      const mine = !room.isAI;
      return `<div class="tp-build-main"><div class="tp-corridor-hint">
        <b>${inBed ? '🛏️ 已经躺好了' : (mine ? `挑一间空房躺进去（这间是 ${room.name}房）` : `${room.name}房 · AI 室友正在往里走`)}</b>
        <span>${inBed
          ? '上床之后床就开始吐金币了；全员躺好猎梦就下楼，30 秒到点还没躺下的人会被自动塞进房'
          : (mine ? '走廊倒数 30 秒：WASD 走位（2 号位用方向键），也可以直接点地板走过去；房间自己选，走到任意一间空房门口再往里走一步就上床，已经有人躺下的房进不去' : 'AI 室友会自己走到自己的房门口上床')}</span>
      </div></div>`;
    }
    const editable = canEditRoom(room);
    const dis = (cond) => (cond || !editable ? ' disabled' : '');
    const slot = selectedSlot();
    const head = `<div class="tp-room-head"><i style="background:${room.color}"></i>
      <b>${room.name}的房</b>
      <span>🪙 ${Math.floor(room.gold)} · 🚪 Lv.${room.doorLevel} · 🛏️ Lv.${room.bedLevel}</span>
      ${room.isAI ? '<em>AI 室友自动防守</em>' : ''}</div>`;

    let slotHtml = '<div class="tp-build-info"><b>建造位</b><span>点自己房间地板上的方格建造或升级</span></div>';
    if (slot) {
      if (!slot.tower) {
        const c1 = TOWER_DEFS.gun.cost;
        const c2 = TOWER_DEFS.slow.cost;
        slotHtml = `<div class="tp-build-info"><b>建造位 ${slot.id}</b><span>选择要建造的建筑</span></div>
          <div class="tp-build-actions">
            <button class="btn btn-primary btn-sm" data-tp="build-gun" type="button"${dis(room.gold < c1)}>🔫 炮台 · ${c1} 金币</button>
            <button class="btn btn-ghost btn-sm" data-tp="build-slow" type="button"${dis(room.gold < c2)}>❄️ 减速塔 · ${c2} 金币</button>
            <button class="btn btn-ghost btn-sm" data-tp="deselect" type="button">取消选中</button>
          </div>`;
      } else {
        const def = TOWER_DEFS[slot.tower.type];
        const lv = slot.tower.level;
        const maxed = lv >= def.maxLevel;
        const cost = towerUpgradeCost(slot.tower);
        const stat = slot.tower.type === 'gun'
          ? `伤害 ${gunDamage(lv)} · 射程 ${gunRange(lv)} · 间隔 ${gunRate(lv).toFixed(2)}s`
          : `减速 ${Math.round((1 - slowFactor(lv)) * 100)}% · 范围 ${slowRange(lv)}`;
        slotHtml = `<div class="tp-build-info"><b>${def.emoji} ${def.name} Lv.${lv}</b><span>${stat}</span></div>
          <div class="tp-build-actions">
            <button class="btn btn-primary btn-sm" data-tp="upgrade-tower" type="button"${dis(maxed || room.gold < cost)}>${maxed ? '已满级' : `升级 · ${cost} 金币`}</button>
            <button class="btn btn-ghost btn-sm tp-sell" data-tp="sell-tower" type="button"${dis(false)}>🧹 拆卸返还 ${towerSellValue(slot.tower)} 金币</button>
            <button class="btn btn-ghost btn-sm" data-tp="deselect" type="button">取消选中</button>
          </div>`;
      }
    }

    const doorMax = doorMaxHp(room.doorLevel);
    const doorCost = doorUpgradeCost(room.doorLevel);
    const bedCost = bedUpgradeCost(room.bedLevel);
    const doorMaxed = room.doorLevel >= 8;
    const bedMaxed = room.bedLevel >= 8;
    const doorBroken = room.doorHp <= 0;
    const rebuildCost = doorRebuildCost(room.doorLevel);
    const doorBtn = doorBroken
      ? `<button class="btn btn-primary btn-sm" data-tp="rebuild-door" type="button"${dis(room.gold < rebuildCost)}>🚪 重装房门 ${rebuildCost} 金币 <small>回复 ${Math.round(doorMax * 0.55)} 血</small></button>`
      : `<button class="btn btn-ghost btn-sm" data-tp="upgrade-door" type="button"${dis(doorMaxed || room.gold < doorCost)}>🚪 升级房门 ${doorMaxed ? '已满级' : `${doorCost} 金币`} <small>Lv.${room.doorLevel} · ${doorMax}</small></button>`;
    const bedBtn = `<button class="btn btn-ghost btn-sm" data-tp="upgrade-bed" type="button"${dis(bedMaxed || room.gold < bedCost)}>🛏️ 升级床 ${bedMaxed ? '已满级' : `${bedCost} 金币`} <small>Lv.${room.bedLevel} · +${bedIncome(room.bedLevel + 1).toFixed(1)}/秒</small></button>`;

    return `<div class="tp-build-main">${head}${slotHtml}</div>
      <div class="tp-build-side">${doorBtn}${bedBtn}</div>`;
  }

  function panelSig() {
    const room = activeRoom();
    if (!room) return '';
    const slot = selectedSlot();
    const tw = slot && slot.tower;
    return [
      state.activeRoom,
      state.selected ? `${state.selected.roomId}:${state.selected.slotId}` : '-',
      tw ? `${tw.type}${tw.level}` : 'empty',
      room.alive ? 1 : 0,
      room.doorLevel, room.bedLevel,
      room.doorHp > 0 ? 1 : 0,
      room.gold >= TOWER_DEFS.gun.cost,
      room.gold >= TOWER_DEFS.slow.cost,
      tw ? room.gold >= towerUpgradeCost(tw) : 0,
      room.gold >= doorUpgradeCost(room.doorLevel),
      room.gold >= doorRebuildCost(room.doorLevel),
      room.gold >= bedUpgradeCost(room.bedLevel),
      canEditRoom(room) ? 1 : 0,
      state.phase === 'over' ? 1 : 0,
    ].join('|');
  }

  function summaryHtml() {
    return state.rooms.map((r) => {
      const tag = r.alive ? '守住' : '出局';
      return `<li><i style="background:${r.color}"></i><b>${r.name}</b> ${r.isAI ? '（AI）' : ''} · ${tag} · 门 Lv.${r.doorLevel} 床 Lv.${r.bedLevel}</li>`;
    }).join('');
  }

  function renderOverlay() {
    if (!el.overlay) return;
    if (state.phase !== 'over' || !state.outcome) {
      if (!el.overlay.hidden) el.overlay.hidden = true;
      lastOverlayKey = '';
      return;
    }
    const win = state.outcome === 'win';
    const key = `${state.outcome}|${state.night}|${state.totalKills}`;
    if (key === lastOverlayKey) return;
    lastOverlayKey = key;
    const me = state.rooms[0];
    const selfOut = me && !me.alive;
    const title = win
      ? (selfOut ? '你出局了 · 室友把猎梦打死了' : '全宿舍把猎梦打死了！')
      : '所有床都被拆了';
    const desc = win
      ? (selfOut
        ? `你的床先被拆了，但室友一路撑到第 ${state.night} 轮，把猎梦打死（全场击退它 ${state.pushed} 次）。`
        : `一路撑到第 ${state.night} 轮才把猎梦打死，中途把它打退回血 ${state.pushed} 次。`)
      : `撑到第 ${state.night} 轮，全场把它打退回血 ${state.pushed} 次，最后一间房也没扛住。`;
    el.overlay.hidden = false;
    el.overlay.innerHTML = `<div class="tp-overlay-card ${win ? 'win' : 'lose'}">
      <span class="tp-overlay-emoji">${win ? (selfOut ? '😴' : '🌅') : '💀'}</span>
      <h3>${title}</h3>
      <p>${desc}</p>
      <ul class="tp-result-list">${summaryHtml()}</ul>
      <button class="btn btn-primary" id="tp-again" type="button">${icon('refresh')}<span>再来一局</span></button>
    </div>`;
    const again = el.overlay.querySelector('#tp-again');
    if (again) again.addEventListener('click', () => {
      if (typeof onAgain === 'function') onAgain();
      else if (typeof onRestart === 'function') onRestart();
    });
  }

  function updateDom() {
    if (el.night) {
      el.night.textContent = `第 ${state.night} 轮`;
      if (el.diff) el.diff.textContent = difficultyLabel(state.difficulty);
      if (el.alive) {
        const up = state.rooms.filter((r) => r.alive).length;
        el.alive.textContent = `${up} / ${state.rooms.length}`;
      }
      if (el.boss) {
        const boss = bossOf(state);
        if (!boss) {
          el.boss.textContent = state.phase === 'over' ? '已结束' : '还没下楼';
        } else if (boss.state === 'retreat' || boss.state === 'heal') {
          el.boss.textContent = `回血 ${Math.max(0, Math.round((boss.hp / boss.maxHp) * 100))}%`;
        } else {
          el.boss.textContent = `${Math.max(0, Math.round((boss.hp / boss.maxHp) * 100))}%`;
        }
      }
    }
    if (el.pause) {
      const pauseLabel = state.paused ? '继续' : '暂停';
      if (pauseLabel !== lastPauseLabel) {
        lastPauseLabel = pauseLabel;
        el.pause.innerHTML = `${icon(state.paused ? 'play' : 'pause')}<span>${pauseLabel}</span>`;
      }
    }
    if (el.bar) {
      const sig = barSig();
      if (sig !== lastBarSig) {
        lastBarSig = sig;
        el.bar.innerHTML = teamHtml();
      }
    }
    if (el.phaseChip) {
      if (state.phase === 'corridor') {
        const me = state.rooms[state.activeRoom] || state.rooms[0];
        const s = me && me.sleeper;
        const lying = !!(s && s.inBed);
        el.phaseChip.textContent = `走廊倒数 ${Math.ceil(Math.max(0, state.corridor))}s · ${lying ? `${me.name}房已上床` : `找到 ${me ? me.name : '自己'}房并上床`}`;
        el.phaseChip.className = 'tp-phase-chip prep';
      } else if (state.phase === 'wave') {
        const boss = bossOf(state);
        if (!boss) {
          el.phaseChip.textContent = `第 ${state.night} 轮`;
        } else if (boss.state === 'retreat' || boss.state === 'heal') {
          el.phaseChip.textContent = `第 ${state.night} 轮 · 猎梦缩回去回血 ${Math.max(0, Math.round((boss.hp / boss.maxHp) * 100))}%`;
        } else {
          const room = state.rooms[boss.roomId];
          el.phaseChip.textContent = `第 ${state.night} 轮 · 猎梦 ${Math.max(0, Math.round((boss.hp / boss.maxHp) * 100))}%${room ? ` · 在砸${room.name}的房` : ''}`;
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
  }

  function draw() {
    if (!ctx) return;
    ctx.save();
    drawMultiScene(ctx, state);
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

  function dispatchAction(action) {
    if (typeof onAction === 'function') {
      const res = onAction(action);
      if (res && res.ok === false && res.message) toast(res.message, 'info', 1600);
    }
  }

  function onCanvasClick(e) {
    if (state.phase === 'over') return;
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) * (W / rect.width);
    const y = (e.clientY - rect.top) * (H / rect.height);
    if (state.phase === 'corridor') {
      // 走廊阶段：点地板就是「往那儿走」。房间自己选，点哪儿都往哪儿走
      const room = mySleeperRoom();
      if (!room) return;
      if (room.sleeper && room.sleeper.inBed) return;
      corridorWalkTo(state, room.id, x, y);
      return;
    }
    for (const room of state.rooms) {
      const geom = room.geom;
      if (x < geom.left - 12 || x > geom.right + 12 || y > H + 12) continue;
      // 点击吸附：先找最近的建造格，格子外再给 10px 容差。
      // 以前严格判定 |dx|<=half 且 |dy|<=half，手稍微偏一点就整下点击落空，
      // 表现就是「点了没反应，得再点一次」。
      let best = null;
      let bestD = Infinity;
      for (const slot of room.slots) {
        const grab = slotHalf(slot) + 10;
        const dx = Math.abs(x - slot.x);
        const dy = Math.abs(y - slot.y);
        if (dx > grab || dy > grab) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = slot; }
      }
      if (best) {
        if (room.isAI) {
          setActive(room.id);
          toast('这间房是 AI 室友在守，你管不了他的塔', 'info', 1600);
          return;
        }
        if (!room.alive) {
          setActive(room.id);
          toast(`${room.name}的床已经被拆了`, 'info', 1600);
          return;
        }
        setActive(room.id);
        const same = state.selected && state.selected.roomId === room.id && state.selected.slotId === best.id;
        state.selected = same ? null : { roomId: room.id, slotId: best.id };
        lastPanelSig = '';
        updateDom();
        return;
      }
      // 点房间空白处：切换当前房间
      setActive(room.id);
      updateDom();
      return;
    }
  }

  function onBarClick(e) {
    const btn = e.target.closest('button[data-room]');
    if (!btn) return;
    setActive(Number(btn.dataset.room));
    updateDom();
  }

  function onBuildClick(e) {
    const btn = e.target.closest('button[data-tp]');
    if (!btn || btn.disabled) return;
    const room = activeRoom();
    const act = btn.dataset.tp;
    const slot = selectedSlot();
    if (act === 'deselect') {
      state.selected = null;
    } else if (act === 'build-gun' || act === 'build-slow') {
      if (!slot) {
        toast('先在房间里点一下要建造的空位，再选炮台', 'info', 1600);
        return;
      }
      if (slot.tower) return;
      dispatchAction({ type: act, roomId: room.id, slotId: slot.id });
    } else if (act === 'upgrade-tower' || act === 'sell-tower') {
      if (!slot) {
        toast('先点一下那台炮台，再选升级/拆卸', 'info', 1600);
        return;
      }
      if (!slot.tower) return;
      dispatchAction({ type: act, roomId: room.id, slotId: slot.id });
    } else if (act === 'upgrade-door' || act === 'rebuild-door') {
      dispatchAction({ type: act, roomId: room.id });
    } else if (act === 'upgrade-bed') {
      dispatchAction({ type: act, roomId: room.id });
    }
    lastPanelSig = '';
    updateDom();
    draw();
  }

  function togglePause() {
    if (state.phase === 'over') return;
    if (typeof onPause === 'function') onPause(!state.paused);
    else state.paused = !state.paused;
    updateDom();
    draw();
  }

  function onKey(e) {
    if (!showPause) return;
    if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
    if (e.code === 'Space' && state.phase !== 'over') {
      e.preventDefault();
      togglePause();
    }
  }

  // 走廊走位：1 号位 WASD，2 号位方向键（同屏合玩一人一套键）
  const held = { 0: new Set(), 1: new Set() };
  function humanRooms() {
    return state.rooms
      .filter((r) => !r.isAI)
      .sort((a, b) => (a.playerIdx || 0) - (b.playerIdx || 0));
  }
  function pushWalkDir(which) {
    const room = humanRooms()[which];
    if (!room) return;
    const keys = held[which];
    let dx = 0;
    let dy = 0;
    if (which === 0) {
      if (keys.has('KeyA')) dx -= 1;
      if (keys.has('KeyD')) dx += 1;
      if (keys.has('KeyW')) dy -= 1;
      if (keys.has('KeyS')) dy += 1;
    } else {
      if (keys.has('ArrowLeft')) dx -= 1;
      if (keys.has('ArrowRight')) dx += 1;
      if (keys.has('ArrowUp')) dy -= 1;
      if (keys.has('ArrowDown')) dy += 1;
    }
    corridorInput(state, room.id, dx, dy);
  }
  function onWalkKey(e, down) {
    if (state.phase !== 'corridor') return;
    if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
    const p1 = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
    const p2 = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
    const which = p1.includes(e.code) ? 0 : (p2.includes(e.code) ? 1 : -1);
    if (which < 0) return;
    e.preventDefault();
    if (down) held[which].add(e.code);
    else held[which].delete(e.code);
    pushWalkDir(which);
  }
  const onWalkDown = (e) => onWalkKey(e, true);
  const onWalkUp = (e) => onWalkKey(e, false);

  if (canvas) canvas.addEventListener('click', onCanvasClick);
  if (el.bar) el.bar.addEventListener('click', onBarClick);
  if (el.build) el.build.addEventListener('click', onBuildClick);
  if (el.pause) el.pause.addEventListener('click', () => { if (showPause) togglePause(); });
  if (el.restart) el.restart.addEventListener('click', () => {
    if (showRestart && typeof onRestart === 'function') onRestart();
  });
  if (showPause) window.addEventListener('keydown', onKey);
  window.addEventListener('keydown', onWalkDown);
  window.addEventListener('keyup', onWalkUp);

  let warnedOver = false;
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
    if (state.phase === 'over' && !warnedOver) {
      warnedOver = true;
      if (typeof onOutcome === 'function') onOutcome(state.outcome);
    }
  }

  updateDom();
  draw();
  raf = requestAnimationFrame(frame);

  return {
    refresh() {
      lastPanelSig = '';
      lastBarSig = '';
      updateDom();
      draw();
      renderOverlay();
    },
    destroy() {
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      if (canvas) canvas.removeEventListener('click', onCanvasClick);
      if (el.bar) el.bar.removeEventListener('click', onBarClick);
      if (el.build) el.build.removeEventListener('click', onBuildClick);
      if (showPause) window.removeEventListener('keydown', onKey);
      window.removeEventListener('keydown', onWalkDown);
      window.removeEventListener('keyup', onWalkUp);
    },
  };
}
