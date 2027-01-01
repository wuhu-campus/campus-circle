// 躺平发育规则引擎：状态、波次模拟、建造升级动作与人机助手（本地与联机共用）
import { scaleWave, difficultyGold, difficultyOf } from './tangping-difficulty.js';

export const W = 800;
export const H = 500;
export const TOTAL_NIGHTS = 6;
export const DOOR_X = 400;
export const DOOR_Y = 288;
export const BED_X = 400;
export const BED_Y = 402;
export const LANE_L = 100;
export const LANE_R = 700;
export const JOIN_Y = 250;

export const SLOTS = [
  { id: 1, x: 170, y: 330 },
  { id: 2, x: 630, y: 330 },
  { id: 3, x: 282, y: 322 },
  { id: 4, x: 518, y: 322 },
  { id: 5, x: 170, y: 434 },
  { id: 6, x: 630, y: 434 },
  { id: 7, x: 240, y: 462 },
  { id: 8, x: 560, y: 462 },
];

export const TOWER_DEFS = {
  gun: {
    name: '炮台', emoji: '🔫', cost: 50, maxLevel: 5,
    baseDamage: 14, damageGrow: 1.5, baseRange: 203, rangeGrow: 15,
    baseRate: 0.58, rateGrow: 0.87,
  },
  slow: {
    name: '减速塔', emoji: '❄️', cost: 60, maxLevel: 5,
    baseRange: 174, rangeGrow: 13, baseSlow: 0.62, slowGrow: 0.9,
  },
};

export function gunDamage(level) {
  return Math.round(TOWER_DEFS.gun.baseDamage * TOWER_DEFS.gun.damageGrow ** (level - 1));
}
export function gunRange(level) {
  return TOWER_DEFS.gun.baseRange + (level - 1) * TOWER_DEFS.gun.rangeGrow;
}
export function gunRate(level) {
  return TOWER_DEFS.gun.baseRate * TOWER_DEFS.gun.rateGrow ** (level - 1);
}
export function slowRange(level) {
  return TOWER_DEFS.slow.baseRange + (level - 1) * TOWER_DEFS.slow.rangeGrow;
}
export function slowFactor(level) {
  return Math.max(0.28, TOWER_DEFS.slow.baseSlow ** level);
}
export function towerUpgradeCost(tower) {
  return Math.round(40 + tower.level * 35);
}

/** 房间地板起点：比门框再靠下一点，门外通道一律不能建塔 */
export const ROOM_INNER_TOP = DOOR_Y + 12;
export const SELL_RATIO = 0.6;

export function slotInsideRoom(slot) {
  return !!slot && slot.y >= ROOM_INNER_TOP;
}

export function towerSellValue(tower) {
  if (!tower) return 0;
  const def = TOWER_DEFS[tower.type];
  const invested = tower.invested || def.cost;
  return Math.max(1, Math.round(invested * SELL_RATIO));
}
export function doorMaxHp(level) {
  return 335 + (level - 1) * 250;
}
export function bedMaxHp(level) {
  return 215 + (level - 1) * 170;
}
export function bedIncome(level) {
  return 2.78 + (level - 1) * 1.88;
}
export function doorUpgradeCost(level) {
  return 50 * level;
}
export function bedUpgradeCost(level) {
  return 60 * level;
}
// 房门被攻破后可以在准备阶段花金币重新装门（比升级便宜，回复过半血量）
export function doorRebuildCost(level) {
  return Math.round(doorUpgradeCost(level) * 0.8);
}

export function waveConfig(night) {
  return {
    count: 3 + night * 2,
    hp: Math.round(45 * 1.36 ** (night - 1)),
    speed: 26 + night * 2.6,
    atk: 4.2 + night * 1.35,
    interval: 1.05,
    spawnGap: Math.max(0.5, 1.0 - night * 0.045),
  };
}

// ---------- 合作（多人床）缩放 ----------
// 一张床挤进 N 个人：床更厚、产币更快，但涌进来的猛鬼也更多更硬。
export const SLEEPER_COLORS = ['#f59e0b', '#38bdf8', '#c084fc', '#34d399'];

export function bedMaxHpFor(state, level = state ? state.bedLevel : 1) {
  const scale = state && state.coopScale ? state.coopScale : 1;
  return Math.round(bedMaxHp(level) * scale);
}

export function bedIncomeFor(state, level = state ? state.bedLevel : 1) {
  const scale = state && state.incomeScale ? state.incomeScale : 1;
  return bedIncome(level) * scale;
}

export function waveConfigFor(state, night) {
  const cfg = waveConfig(night);
  const diff = state && state.difficulty ? state.difficulty : 'normal';
  if (!state || !state.coop) return scaleWave(cfg, diff);
  const countScale = state.waveCountScale || 1;
  const hpScale = state.waveHpScale || 1;
  return scaleWave({
    ...cfg,
    count: Math.round(cfg.count * countScale),
    hp: Math.round(cfg.hp * hpScale),
  }, diff);
}

export function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

export function rulesHtml() {
  return `<ul class="rules-list">
    <li><b>目标：</b>守住 6 个夜晚。猛鬼从地图上方左右两条通道涌入，先攻击房门，门被攻破后攻击床；床的生命归零即失败。</li>
    <li><b>躺平产币：</b>床会持续自动产出金币，升级床可以同时提高产币速度和生命上限。</li>
    <li><b>建造：</b>建造位都在房间地板内侧，门外通道不能建塔（点了会提示）。点击圆形建造位再选「炮台」或「减速塔」：炮台自动攻击射程内最近的猛鬼，减速塔持续降低范围内猛鬼的移动速度。</li>
    <li><b>升级 / 拆卸：</b>点击已有建筑的建造位可以查看并升级，也可以点「拆卸」把它卖掉，返还 60% 已投入金币（含升级花费），拆完可以换个位置重摆。升级房门提高门的生命，升级床提高产币与床的生命；所有建筑最高 5 级。</li>
    <li><b>修缮：</b>每守住一夜，房门自动回复 25% 上限；房门被攻破后，可以在下方花金币「重装房门」把防线扛回来。</li>
    <li><b>波次：</b>每夜开始前有几秒准备时间，打退全部猛鬼后进入下一夜并获得清场奖励。第 6 夜结束后获胜。</li>
    <li><b>操作：</b>点击建造位选择位置；「暂停」可以随时停下思考；顶部按钮可重新开始。联机模式中空位可由 AI 守夜助手帮忙建造与升级。</li>
  </ul>`;
}

export function newState(opts = {}) {
  const rawSleepers = Array.isArray(opts.sleepers) ? opts.sleepers.slice(0, 4) : [];
  const sleepers = rawSleepers.map((p, i) => ({
    name: (p && p.name) || `${i + 1}号`,
    color: (p && p.color) || SLEEPER_COLORS[i % SLEEPER_COLORS.length],
    ai: !!(p && p.ai),
  }));
  const crew = Math.max(1, sleepers.length);
  const coop = !!opts.coop && crew > 1;
  const diff = difficultyOf(opts.difficulty).id;
  const state = {
    phase: 'prep', // prep | wave | over
    outcome: null, // win | lose
    night: 1,
    difficulty: diff,
    prep: coop ? 8 : 4,
    gold: (coop ? 132 + 18 * (crew - 1) : 106) + difficultyGold(diff),
    doorLevel: 1,
    doorHp: doorMaxHp(1),
    bedLevel: 1,
    bedHp: bedMaxHp(1),
    slots: SLOTS.map((s) => ({ ...s, tower: null })),
    selectedSlot: null,
    ghosts: [],
    beams: [],
    spawnLeft: 0,
    spawnTimer: 0,
    spawnedThisWave: 0,
    totalThisWave: 0,
    killed: 0,
    totalKills: 0,
    escaped: 0,
    time: 0,
    paused: false,
    shake: 0,
    floatTexts: [],
    // 合作（多人床）：一张床 N 个人一起躺
    coop,
    sleepers,
    coopScale: 1 + 0.55 * (crew - 1),
    incomeScale: 1 + 0.32 * (crew - 1),
    waveCountScale: 1 + 0.42 * (crew - 1),
    waveHpScale: 1 + 0.18 * (crew - 1),
    aiSeats: [],
  };
  state.bedHp = bedMaxHpFor(state, 1);
  if (coop) {
    state.aiSeats = sleepers
      .map((s, i) => ({ index: i, name: s.name, aiCd: 0.5 + i * 0.35 }))
      .filter((seat) => sleepers[seat.index].ai);
  }
  return state;
}

export function addFloat(state, text, x, y, color = '#fde047') {
  if (!state.floatTexts) state.floatTexts = [];
  state.floatTexts.push({ text, x, y, life: 1.0, color });
  if (state.floatTexts.length > 40) state.floatTexts.splice(0, state.floatTexts.length - 40);
}

function startWave(state) {
  const cfg = waveConfigFor(state, state.night);
  state.phase = 'wave';
  state.prep = 0;
  state.ghosts = [];
  state.spawnLeft = cfg.count;
  state.totalThisWave = cfg.count;
  state.spawnedThisWave = 0;
  state.spawnTimer = 0.4;
  state.killed = 0;
  state.escaped = 0;
  state.beams = [];
}

function endGame(state, outcome, hooks) {
  if (state.phase === 'over') return;
  state.phase = 'over';
  state.outcome = outcome;
  if (hooks && typeof hooks.onEnd === 'function') {
    try { hooks.onEnd(outcome, state); } catch (err) { console.error('[tangping]', err); }
  }
}

function spawnGhost(state) {
  const cfg = waveConfigFor(state, state.night);
  const laneLeft = Math.random() < 0.5;
  const laneX = laneLeft ? LANE_L : LANE_R;
  state.ghosts.push({
    x: laneX + (Math.random() - 0.5) * 26,
    y: -26,
    lane: laneLeft ? 'L' : 'R',
    hp: cfg.hp,
    maxHp: cfg.hp,
    speed: cfg.speed,
    atk: cfg.atk,
    interval: cfg.interval,
    atkTimer: 0.4 + Math.random() * 0.3,
    slowFactor: 1,
    state: 'lane',
    wobble: Math.random() * Math.PI * 2,
    reward: Math.round(6 + state.night * 2),
    flash: 0,
  });
  state.spawnLeft -= 1;
  state.spawnedThisWave += 1;
}

function applyDamage(state, ghost, dmg) {
  ghost.hp -= dmg;
  ghost.flash = 0.12;
  if (ghost.hp <= 0) {
    const idx = state.ghosts.indexOf(ghost);
    if (idx >= 0) state.ghosts.splice(idx, 1);
    state.killed += 1;
    state.totalKills += 1;
    state.gold += ghost.reward;
    addFloat(state, `+${ghost.reward}`, ghost.x, ghost.y - 16, '#fde047');
  }
}

function updateGhosts(state, dt, hooks) {
  for (let i = state.ghosts.length - 1; i >= 0; i--) {
    const g = state.ghosts[i];
    if (!g) continue;
    if (g.flash > 0) g.flash -= dt;
    let factor = 1;
    for (const slot of state.slots) {
      if (slot.tower && slot.tower.type === 'slow') {
        if (dist(g.x, g.y, slot.x, slot.y) <= slowRange(slot.tower.level)) {
          factor = Math.min(factor, slowFactor(slot.tower.level));
        }
      }
    }
    if (g.state === 'attackDoor' && state.doorHp <= 0) g.state = 'toBed';
    if (g.state === 'attackBed' && state.bedHp <= 0) {
      endGame(state, 'lose', hooks);
      return;
    }
    if (g.state === 'lane') {
      g.y += g.speed * factor * dt;
      if (g.y >= JOIN_Y) {
        g.y = JOIN_Y;
        g.state = 'toDoorX';
      }
    } else if (g.state === 'toDoorX') {
      const dir = Math.sign(DOOR_X - g.x);
      if (dir === 0) {
        g.state = state.doorHp > 0 ? 'toDoor' : 'toBed';
      } else {
        g.x += dir * g.speed * factor * dt;
        if ((dir > 0 && g.x >= DOOR_X) || (dir < 0 && g.x <= DOOR_X)) {
          g.x = DOOR_X;
          g.state = state.doorHp > 0 ? 'toDoor' : 'toBed';
        }
      }
    } else if (g.state === 'toDoor') {
      const stopY = DOOR_Y - 20;
      if (state.doorHp <= 0) {
        g.state = 'toBed';
      } else if (g.y < stopY) {
        g.y += g.speed * factor * dt;
        if (g.y >= stopY) g.y = stopY;
      } else {
        g.y = stopY;
        g.state = 'attackDoor';
      }
    } else if (g.state === 'attackDoor') {
      if (state.doorHp <= 0) {
        g.state = 'toBed';
      } else {
        g.atkTimer -= dt;
        if (g.atkTimer <= 0) {
          g.atkTimer = g.interval;
          state.doorHp = Math.max(0, state.doorHp - g.atk);
          state.shake = 0.18;
          addFloat(state, `-${Math.round(g.atk)}`, DOOR_X + (Math.random() - 0.5) * 40, DOOR_Y - 8, '#fca5a5');
          if (state.doorHp <= 0) {
            addFloat(state, '房门被攻破！', DOOR_X, DOOR_Y - 30, '#f87171');
          }
        }
      }
    } else if (g.state === 'toBed') {
      const dirY = Math.sign(BED_Y - 30 - g.y);
      const dirX = Math.sign(BED_X - g.x);
      const move = g.speed * factor * dt;
      if (Math.abs(BED_X - g.x) > 2) g.x += dirX * Math.min(move, Math.abs(BED_X - g.x));
      if (Math.abs(BED_Y - 30 - g.y) > 2) g.y += dirY * Math.min(move, Math.abs(BED_Y - 30 - g.y));
      if (dist(g.x, g.y, BED_X, BED_Y - 30) <= 6) {
        g.state = 'attackBed';
      }
    } else if (g.state === 'attackBed') {
      if (state.bedHp <= 0) {
        endGame(state, 'lose', hooks);
        return;
      }
      g.atkTimer -= dt;
      if (g.atkTimer <= 0) {
        g.atkTimer = g.interval;
        state.bedHp = Math.max(0, state.bedHp - g.atk);
        state.shake = 0.25;
        addFloat(state, `-${Math.round(g.atk)}`, BED_X + (Math.random() - 0.5) * 50, BED_Y - 20, '#fca5a5');
        if (state.bedHp <= 0) {
          endGame(state, 'lose', hooks);
          return;
        }
      }
    }
  }
}

function updateTowers(state, dt) {
  for (const slot of state.slots) {
    const tw = slot.tower;
    if (!tw || tw.type !== 'gun') continue;
    tw.cd -= dt;
    if (tw.cd > 0) continue;
    const range = gunRange(tw.level);
    let target = null;
    let bestDist = Infinity;
    for (const g of state.ghosts) {
      if (g.y < -10) continue;
      const d = dist(slot.x, slot.y, g.x, g.y);
      if (d <= range) {
        const threat = (g.state === 'attackBed' ? 0 : g.state === 'attackDoor' ? 100 : 200) + d * 0.1;
        if (threat < bestDist) {
          bestDist = threat;
          target = g;
        }
      }
    }
    if (target) {
      tw.cd = gunRate(tw.level);
      tw.angle = Math.atan2(target.y - slot.y, target.x - slot.x);
      tw.recoil = 1;
      state.beams.push({ x1: slot.x, y1: slot.y, x2: target.x, y2: target.y, life: 0.12, max: 0.12 });
      applyDamage(state, target, gunDamage(tw.level));
    }
  }
  for (const slot of state.slots) {
    const tw = slot.tower;
    if (tw && tw.recoil) tw.recoil = Math.max(0, tw.recoil - dt * 6);
  }
}

function updateWave(state, dt, hooks) {
  if (state.phase === 'prep') {
    state.prep -= dt;
    if (state.prep <= 0) startWave(state);
    return;
  }
  if (state.phase !== 'wave') return;
  if (state.spawnLeft > 0) {
    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0) {
      spawnGhost(state);
      state.spawnTimer = waveConfigFor(state, state.night).spawnGap;
    }
  }
  updateGhosts(state, dt, hooks);
  if (state.phase !== 'wave') return;
  updateTowers(state, dt);
  if (state.spawnLeft <= 0 && state.ghosts.filter((g) => g.hp > 0).length === 0) {
    const bonus = 25 + state.night * 10;
    state.gold += bonus;
    addFloat(state, `第 ${state.night} 夜守住！+${bonus} 金币`, W / 2, 150, '#86efac');
    if (state.night >= TOTAL_NIGHTS) {
      endGame(state, 'win', hooks);
    } else {
      state.night += 1;
      state.phase = 'prep';
      state.prep = 7;
      state.spawnLeft = 0;
      state.beams = [];
      // 连夜修缮：每守住一夜，房门回复 25% 上限，夜里掉的血不至于一直吃老本
      if (state.doorLevel > 0) {
        const doorMax = doorMaxHp(state.doorLevel);
        if (state.doorHp > 0 && state.doorHp < doorMax) {
          state.doorHp = Math.min(doorMax, state.doorHp + doorMax * 0.25);
          addFloat(state, '房门修缮 +25%', DOOR_X, DOOR_Y - 26, '#7dd3fc');
        }
      }
    }
  }
}

export function updateTangping(state, dt, hooks = {}) {
  if (state.phase === 'over') return;
  dt = Math.min(dt, 0.05);
  state.time += dt;
  if (state.shake > 0) state.shake = Math.max(0, state.shake - dt);
  state.gold += bedIncomeFor(state, state.bedLevel) * dt;
  if (state.coop && state.aiSeats && state.aiSeats.length) {
    for (const seat of state.aiSeats) {
      if (seat.aiCd > 0) seat.aiCd = Math.max(0, seat.aiCd - dt);
    }
  }
  updateWave(state, dt, hooks);
  for (let i = state.beams.length - 1; i >= 0; i--) {
    state.beams[i].life -= dt;
    if (state.beams[i].life <= 0) state.beams.splice(i, 1);
  }
  for (let i = state.floatTexts.length - 1; i >= 0; i--) {
    const ft = state.floatTexts[i];
    ft.y -= 22 * dt;
    ft.life -= dt;
    if (ft.life <= 0) state.floatTexts.splice(i, 1);
  }
}

// ---------- 建造 / 升级动作 ----------

export function applyTangpingAction(state, action) {
  if (!action || typeof action !== 'object') return { ok: false, message: '无效操作' };
  if (state.phase === 'over') return { ok: false, message: '本局已结束' };
  const act = action.type || action.act;
  const slotId = Number(action.slotId);
  const selected = state.slots.find((s) => s.id === slotId) || null;

  if (act === 'build-gun' || act === 'build-slow') {
    if (!selected) return { ok: false, message: '请先选择建造位' };
    if (!slotInsideRoom(selected)) return { ok: false, message: '门外不能建造，塔要放在房间里' };
    if (selected.tower) return { ok: false, message: '该位置已有建筑' };
    const type = act === 'build-gun' ? 'gun' : 'slow';
    const def = TOWER_DEFS[type];
    if (state.gold < def.cost) return { ok: false, message: `金币不足，${def.name}需要 ${def.cost} 金币` };
    state.gold -= def.cost;
    selected.tower = {
      type, level: 1, cd: 0.15, angle: -Math.PI / 2, recoil: 0, invested: def.cost,
    };
    addFloat(state, `${def.emoji}${def.name} Lv.1`, selected.x, selected.y - 34, '#93c5fd');
    return { ok: true };
  }
  if (act === 'upgrade-tower') {
    if (!selected || !selected.tower) return { ok: false, message: '这里没有可升级的建筑' };
    const tw = selected.tower;
    const def = TOWER_DEFS[tw.type];
    if (tw.level >= def.maxLevel) return { ok: false, message: '建筑已满级' };
    const cost = towerUpgradeCost(tw);
    if (state.gold < cost) return { ok: false, message: `金币不足，升级需要 ${cost} 金币` };
    state.gold -= cost;
    tw.level += 1;
    tw.invested = (tw.invested || def.cost) + cost;
    addFloat(state, `${def.name} Lv.${tw.level}`, selected.x, selected.y - 34, '#86efac');
    return { ok: true };
  }
  if (act === 'sell-tower') {
    if (!selected || !selected.tower) return { ok: false, message: '这里没有可拆卸的建筑' };
    const tw = selected.tower;
    const def = TOWER_DEFS[tw.type];
    const refund = towerSellValue(tw);
    selected.tower = null;
    state.gold += refund;
    addFloat(state, `拆卸${def.name} 返还 +${refund}`, selected.x, selected.y - 34, '#fbbf24');
    return { ok: true, refund };
  }
  if (act === 'upgrade-door') {
    if (state.doorLevel >= 8) return { ok: false, message: '房门已满级' };
    if (state.doorHp <= 0) return { ok: false, message: '房门已被攻破，本局无法修复' };
    const cost = doorUpgradeCost(state.doorLevel);
    if (state.gold < cost) return { ok: false, message: `金币不足，升级房门需要 ${cost} 金币` };
    state.gold -= cost;
    const oldMax = doorMaxHp(state.doorLevel);
    state.doorLevel += 1;
    state.doorHp = Math.min(doorMaxHp(state.doorLevel), state.doorHp + (doorMaxHp(state.doorLevel) - oldMax));
    addFloat(state, `房门 Lv.${state.doorLevel}`, DOOR_X, DOOR_Y - 26, '#fbbf24');
    return { ok: true };
  }
  if (act === 'rebuild-door') {
    if (state.doorHp > 0) return { ok: false, message: '房门还在，不需要重装' };
    const cost = doorRebuildCost(state.doorLevel);
    if (state.gold < cost) return { ok: false, message: `金币不足，重装房门需要 ${cost} 金币` };
    state.gold -= cost;
    state.doorHp = Math.round(doorMaxHp(state.doorLevel) * 0.55);
    addFloat(state, `房门重装 · ${state.doorHp}`, DOOR_X, DOOR_Y - 26, '#86efac');
    return { ok: true };
  }
  if (act === 'upgrade-bed') {
    if (state.bedLevel >= 8) return { ok: false, message: '床已满级' };
    const cost = bedUpgradeCost(state.bedLevel);
    if (state.gold < cost) return { ok: false, message: `金币不足，升级床需要 ${cost} 金币` };
    state.gold -= cost;
    const oldMax = bedMaxHp(state.bedLevel);
    state.bedLevel += 1;
    state.bedHp = Math.min(bedMaxHp(state.bedLevel), state.bedHp + (bedMaxHp(state.bedLevel) - oldMax));
    addFloat(state, `床 Lv.${state.bedLevel}`, BED_X, BED_Y - 46, '#86efac');
    return { ok: true };
  }
  return { ok: false, message: '无效操作' };
}

// 人机守夜助手：按金币情况自动建塔 / 升级；每次调用最多执行一个动作
export function decideTangpingAiAction(state) {
  if (!state || state.phase === 'over' || state.paused) return null;
  const gold = state.gold;
  const towers = state.slots.filter((s) => s.tower);
  const guns = towers.filter((s) => s.tower.type === 'gun');
  const slows = towers.filter((s) => s.tower.type === 'slow');
  const empty = state.slots.filter((s) => !s.tower);
  // 新塔优先落在门口走廊附近（离汇合点最近的一排），比原来随手放中间更有效
  const focus = empty.slice().sort((a, b) =>
    Math.hypot(a.x - DOOR_X, a.y - JOIN_Y) - Math.hypot(b.x - DOOR_X, b.y - JOIN_Y))[0];
  const gunCost = TOWER_DEFS.gun.cost;
  const slowCost = TOWER_DEFS.slow.cost;

  // 门被破了先补门，否则猛鬼直接啃床
  if (state.doorHp <= 0 && gold >= doorRebuildCost(state.doorLevel)) {
    return { type: 'rebuild-door' };
  }
  // 1. 先把炮台铺起来：前两座最救命
  if (guns.length < 2 && focus && gold >= gunCost) {
    return { type: 'build-gun', slotId: focus.id };
  }
  // 2. 第二座炮台到位后，把床推到 2 级（便宜的产币翻倍）
  if (state.bedLevel < 2 && gold >= bedUpgradeCost(state.bedLevel)) {
    return { type: 'upgrade-bed' };
  }
  // 3. 炮台补到 3 座
  if (guns.length < 3 && focus && gold >= gunCost) {
    return { type: 'build-gun', slotId: focus.id };
  }
  // 4. 一座减速塔放在炮台旁边拖时间
  if (slows.length < 1 && guns.length >= 3 && focus && gold >= slowCost) {
    return { type: 'build-slow', slotId: focus.id };
  }
  // 5. 门掉到七成就补级，别等被破
  if (state.doorHp > 0 && state.doorLevel < 8 && gold >= doorUpgradeCost(state.doorLevel)
    && state.doorHp <= doorMaxHp(state.doorLevel) * 0.7) {
    return { type: 'upgrade-door' };
  }
  // 6. 炮台铺到 4 座
  if (guns.length < 4 && focus && gold >= gunCost) {
    return { type: 'build-gun', slotId: focus.id };
  }
  // 7. 炮台按等级从低到高升级，再补减速塔和床
  const gunUp = guns
    .filter((s) => s.tower.level < TOWER_DEFS.gun.maxLevel && gold >= towerUpgradeCost(s.tower))
    .sort((a, b) => a.tower.level - b.tower.level);
  if (gunUp.length) return { type: 'upgrade-tower', slotId: gunUp[0].id };
  if (state.bedLevel < 5 && gold >= bedUpgradeCost(state.bedLevel)) return { type: 'upgrade-bed' };
  const slowUp = slows
    .filter((s) => s.tower.level < TOWER_DEFS.slow.maxLevel && gold >= towerUpgradeCost(s.tower));
  if (slowUp.length && slows[0].tower.level < 3) return { type: 'upgrade-tower', slotId: slowUp[0].id };
  // 8. 收尾：床、门继续堆
  if (state.bedLevel < 8 && gold >= bedUpgradeCost(state.bedLevel)) return { type: 'upgrade-bed' };
  if (state.doorLevel < 8 && state.doorHp > 0 && gold >= doorUpgradeCost(state.doorLevel)) return { type: 'upgrade-door' };
  return null;
}

/**
 * 合作（多人床）里的 AI 室友：共用同一个金币池，
 * 每个 AI 座位各自冷却，每次调用最多出一个动作，避免一帧把金币花光。
 */
export function runTangpingCoopAi(state) {
  if (!state || !state.coop || state.phase === 'over' || state.paused) return null;
  const seats = state.aiSeats || [];
  for (const seat of seats) {
    if (seat.aiCd > 0) continue;
    const action = decideTangpingAiAction(state);
    if (!action) {
      seat.aiCd = 0.8;
      continue;
    }
    const res = applyTangpingAction(state, action);
    seat.aiCd = res.ok ? 0.7 + Math.random() * 0.6 : 0.5;
    if (res.ok) return action;
  }
  return null;
}
