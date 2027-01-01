// 躺平发育规则引擎：状态、唯一的猎梦、建造升级动作与人机助手（本地与联机共用）
// 一局只有一只猎梦：它破门、啃床，血掉到三成就爬回裂隙回血，回满再更凶地下来；轮次无尽，把它打死才算赢。
import { difficultyGold, difficultyOf } from './tangping-difficulty.js';
import { BOSS, bossStats, bossPushGold, bossScaleFor } from './tangping-boss.js';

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

// ---------- 宿舍道具箱（联机里由房主权威执行，客人只发动作看快照） ----------
// 四种道具：一次买一次用，冷却全场共享；效果都落在「全场」，不是只帮自己那张床。
export const ITEMS = {
  repair: {
    id: 'repair', name: '应急抢修', emoji: '🧰', cost: 40, cd: 45,
    desc: '房门回 35% 上限血；门破了就救血最少的床（+30% 上限）',
  },
  chill: {
    id: 'chill', name: '寒霜符', emoji: '🧊', cost: 55, cd: 60, dur: 5,
    desc: '猎梦被冻 5 秒，移动速度只剩 30%（撤退路上也能冻）',
  },
  overclock: {
    id: 'overclock', name: '炮台超频', emoji: '⚡', cost: 70, cd: 75, dur: 9,
    desc: '全场炮台 9 秒内射速提升到 1.9 倍',
  },
  supply: {
    id: 'supply', name: '空投补给', emoji: '🎁', cost: 0, cd: 100, gold: 90,
    desc: '立刻给自己这张床空投 90 金币（免费，但冷却最长）',
  },
};
export const ITEM_ORDER = ['repair', 'chill', 'overclock', 'supply'];

export function itemStateInit() {
  return { cd: {}, buffs: { chill: 0, overclock: 0 } };
}

export function itemCdLeft(state, id) {
  if (!state || !state.items || !state.items.cd) return 0;
  return Math.max(0, state.items.cd[id] || 0);
}

export function itemBuffLeft(state, key) {
  if (!state || !state.items || !state.items.buffs) return 0;
  return Math.max(0, state.items.buffs[key] || 0);
}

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

/** 建造格半边长：建造位画成方格，点格子内任意位置都能建造/升级 */
export function slotHalf(slot) {
  return ((slot && slot.r) || 26) + 6;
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

// ---------- 合作（多人床）缩放 ----------
// 一张床挤进 N 个人：床更厚、产币更快，猎梦也跟着变厚（人多了塔也多，BOSS 不能太软）。
export const SLEEPER_COLORS = ['#f59e0b', '#38bdf8', '#c084fc', '#34d399'];

export function bedMaxHpFor(state, level = state ? state.bedLevel : 1) {
  const scale = state && state.coopScale ? state.coopScale : 1;
  return Math.round(bedMaxHp(level) * scale);
}

export function bedIncomeFor(state, level = state ? state.bedLevel : 1) {
  const scale = state && state.incomeScale ? state.incomeScale : 1;
  return bedIncome(level) * scale;
}

// ---------- 合作 · 一房多床（每人一张床、各自金币） ----------
export const COOP_BEDS_MAX = 4;

// 房间里 N 张床并排放：床数越多床越小，保证都在门内地板上
export function coopBedLayout(count) {
  const n = Math.max(1, Math.min(COOP_BEDS_MAX, Math.round(count) || 1));
  const w = n === 1 ? 208 : n === 2 ? 178 : n === 3 ? 150 : 128;
  const h = n === 1 ? 88 : n === 2 ? 84 : n === 3 ? 70 : 58;
  const gap = 12;
  const total = n * w + (n - 1) * gap;
  const left = W / 2 - total / 2;
  return Array.from({ length: n }, (_, i) => ({ x: left + w / 2 + i * (w + gap), y: 456, w, h }));
}

// 多床模式的建造位：全部上移到床位上方，避免和床叠在一起
export function coopSlotLayout() {
  const xs = [150, 300, 500, 650];
  const ys = [330, 386];
  const out = [];
  for (const y of ys) for (const x of xs) out.push({ id: out.length + 1, x, y, r: 22 });
  return out;
}

export function bedMaxOf(state, bed) {
  return bedMaxHp(bed ? bed.level : 1);
}

export function bedIncomeOf(state, bed) {
  return bedIncome(bed ? bed.level : 1);
}

export function aliveBeds(state) {
  if (!state || !state.beds) return [];
  return state.beds.filter((b) => b.occupied && b.alive);
}

// 当前钱包：多床模式按「当前操作床位」；老的单床/联机模式仍是共用一个 gold
export function walletBedOf(state, by) {
  if (!state || !state.beds) return null;
  const idx = by == null ? (state.activeBed || 0) : Number(by);
  const bed = state.beds[idx];
  if (bed && bed.occupied && bed.alive) return bed;
  return aliveBeds(state)[0] || null;
}

export function walletGoldOf(state, by) {
  if (!state || !state.beds) return state ? state.gold : 0;
  const bed = walletBedOf(state, by);
  return bed ? bed.gold : 0;
}

function spendGoldFrom(state, by, amount) {
  if (!state.beds) {
    if (state.gold < amount) return false;
    state.gold -= amount;
    return true;
  }
  const bed = walletBedOf(state, by);
  if (!bed || bed.gold < amount) return false;
  bed.gold -= amount;
  return true;
}

function gainGoldTo(state, by, amount) {
  if (!state.beds) {
    state.gold += amount;
    return;
  }
  if (by == null) aliveBeds(state).forEach((b) => { b.gold += amount; });
  else {
    const bed = walletBedOf(state, by);
    if (bed) bed.gold += amount;
  }
}

// 当前这一轮猎梦该有的身板（画面与 HUD 都读这里）
export function bossStatsFor(state, round = state ? state.night : 1) {
  return bossStats({
    round,
    difficulty: state ? state.difficulty : 'normal',
    hpScale: (state && state.bossHpScale) || 1,
    atkScale: (state && state.bossAtkScale) || 1,
  });
}

export function bossOf(state) {
  if (!state || !state.ghosts) return null;
  return state.ghosts.find((g) => g && g.boss) || null;
}

export function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

export function rulesHtml() {
  return `<ul class="rules-list">
    <li><b>唯一的猎梦：</b>一整局只有一只猎梦。它从地图上方左右两条通道下来，先啃房门，门破了就啃床；床的生命归零即失败。不会再涌出一群小猛鬼。</li>
    <li><b>掉血就跑：</b>猎梦的血被打到 18% 就会掉头爬回上方裂隙回血，回满之后更厚、爪子更疼地再下来一轮——轮次没有上限，不会再「撑过 6 夜」就结束。</li>
    <li><b>怎么赢：</b>只有把它打死才算赢。它撤退的路上还能继续打，火力够猛就能在它爬到裂隙前把最后两成血打光。</li>
    <li><b>击退奖励：</b>每把它打退一轮，金币池会进一笔「击退奖励」，轮次越靠后给得越多，用来补炮台、升门和升床。</li>
    <li><b>躺平产币：</b>床会持续自动产出金币，升级床可以同时提高产币速度和生命上限。</li>
    <li><b>建造：</b>建造位都画成方格、都在房间地板内侧，门外通道不能建塔（点了会提示）。点击方格建造位再选「炮台」或「减速塔」：炮台自动攻击射程内的猎梦，减速塔持续降低范围内猎梦的移动速度。</li>
    <li><b>升级 / 拆卸：</b>点击已有建筑的建造位可以查看并升级，也可以点「拆卸」把它卖掉，返还 60% 已投入金币（含升级花费），拆完可以换个位置重摆。升级房门提高门的生命，升级床提高产币与床的生命；所有建筑最高 5 级。</li>
    <li><b>修缮：</b>猎梦被击退、回血的那几秒里，房门会自动回复 12% 上限；房门被攻破后，可以在下方花金币「重装房门」把防线扛回来。</li>
    <li><b>难度：</b>单机（竞争 / 合作）在开局前自选简单 / 普通 / 噩梦，只影响猎梦的血量、爪子、移速和回血速度；联机由房主在大厅统一选。</li>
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
  const coop = !!opts.coop;
  // 合作 · 一房多床：床位可选（2~4），人不满时剩下的床空着也能开局
  const bedMode = !!opts.bedMode && coop;
  const bedCount = Math.max(crew, Math.min(COOP_BEDS_MAX, Math.round(opts.bedCount || crew) || crew));
  const diff = difficultyOf(opts.difficulty).id;
  const bossScale = bedMode
    ? bossScaleFor({ crew: 1, rooms: crew })
    : bossScaleFor({ crew: coop ? crew : 1, rooms: 1 });
  const perBedGold = 96 + difficultyGold(diff);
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
    slots: (bedMode ? coopSlotLayout() : SLOTS.map((s) => ({ ...s }))).map((s) => ({ ...s, tower: null })),
    selectedSlot: null,
    ghosts: [],
    beams: [],
    killed: 0,
    totalKills: 0,
    pushed: 0,          // 把猎梦打退了几轮（回血次数）
    bossLane: 'L',
    escaped: 0,
    time: 0,
    paused: false,
    shake: 0,
    floatTexts: [],
    // 道具箱：各道具冷却 + 寒霜/超频两个限时增益
    items: itemStateInit(),
    // 合作（多人床）：一张床 N 个人一起躺
    coop,
    sleepers,
    coopScale: bedMode ? 1 : 1 + 0.55 * (crew - 1),
    incomeScale: bedMode ? 1 : 1 + 0.32 * (crew - 1),
    bossHpScale: bossScale.hpScale,
    bossAtkScale: bossScale.atkScale,
    aiSeats: [],
    // 合作 · 一房多床
    bedMode,
    bedCount,
    beds: bedMode
      ? coopBedLayout(bedCount).map((lay, i) => {
        const p = sleepers[i] || null;
        return {
          id: i,
          occupied: !!p,
          owner: p ? i : null,
          name: p ? p.name : '空床',
          color: p ? p.color : '#64748b',
          ai: p ? !!p.ai : false,
          alive: true,
          gold: p ? perBedGold : 0,
          level: 1,
          hp: bedMaxHp(1),
          x: lay.x,
          y: lay.y,
          w: lay.w,
          h: lay.h,
        };
      })
      : null,
    activeBed: bedMode ? Math.max(0, sleepers.findIndex((s) => !s.ai)) : 0,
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

// 猎梦登场：整局只维护这一只，回血归来时原地重置数值
function spawnBoss(state, lane) {
  const stats = bossStatsFor(state, state.night);
  state.phase = 'wave';
  state.prep = 0;
  state.beams = [];
  state.killed = 0;
  state.escaped = 0;
  state.bossLane = lane || (Math.random() < 0.5 ? 'L' : 'R');
  state.ghosts = [{
    boss: true,
    lane: state.bossLane,
    x: state.bossLane === 'L' ? LANE_L : LANE_R,
    y: -26,
    level: state.night,
    hp: stats.hp,
    maxHp: stats.hp,
    atk: stats.atk,
    speed: stats.speed,
    interval: stats.interval,
    healRate: stats.healRate,
    atkTimer: 0.7,
    slowFactor: 1,
    state: 'lane',
    wobble: 1.2,
    flash: 0,
    healTimer: 0,
  }];
  addFloat(state, `第 ${state.night} 轮 · 猎梦下来了`, W / 2, 104, '#c4b5fd');
}

function endGame(state, outcome, hooks) {
  if (state.phase === 'over') return;
  state.phase = 'over';
  state.outcome = outcome;
  if (hooks && typeof hooks.onEnd === 'function') {
    try { hooks.onEnd(outcome, state); } catch (err) { console.error('[tangping]', err); }
  }
}

// 被打到三成血：掉头爬回裂隙回血，顺手把这一轮的击退奖励发了
function startRetreat(state, boss) {
  if (boss.state === 'retreat' || boss.state === 'heal') return;
  const gold = bossPushGold(state.night);
  gainGoldTo(state, null, gold);
  state.pushed += 1;
  boss.state = 'retreat';
  boss.atkTimer = 0;
  addFloat(state, `猎梦缩回去回血 · +${gold} 金币`, boss.x, boss.y - 26, '#fbbf24');
  // 被击退的间隙顺手把门修一修，别让一局里门永远补不回来
  if (state.doorHp > 0) {
    const doorMax = doorMaxHp(state.doorLevel);
    if (state.doorHp < doorMax) {
      state.doorHp = Math.min(doorMax, state.doorHp + doorMax * 0.12);
      addFloat(state, '房门修缮 +12%', DOOR_X, DOOR_Y - 26, '#7dd3fc');
    }
  }
}

function healBoss(state, boss, dt) {
  boss.healTimer = Math.max(0, boss.healTimer - dt);
  boss.hp = Math.min(boss.maxHp, boss.hp + boss.maxHp * boss.healRate * dt);
  if (boss.healTimer > 0 || boss.hp < boss.maxHp - 0.5) return;
  // 血回满：轮次 +1，数值整体抬一档，换个通道再下来
  state.night += 1;
  const stats = bossStatsFor(state, state.night);
  boss.level = state.night;
  boss.maxHp = stats.hp;
  boss.hp = stats.hp;
  boss.atk = stats.atk;
  boss.speed = stats.speed;
  boss.interval = stats.interval;
  boss.healRate = stats.healRate;
  boss.lane = boss.lane === 'L' ? 'R' : 'L';
  boss.x = boss.lane === 'L' ? LANE_L : LANE_R;
  boss.y = -26;
  boss.state = 'lane';
  boss.atkTimer = 0.6;
  boss.flash = 0;
  addFloat(state, `第 ${state.night} 轮 · 猎梦又下来了`, W / 2, 104, '#c4b5fd');
}

function bossSlowFactor(state, boss) {
  let factor = 1;
  for (const slot of state.slots) {
    const tw = slot.tower;
    if (!tw || tw.type !== 'slow') continue;
    if (dist(boss.x, boss.y, slot.x, slot.y) <= slowRange(tw.level)) {
      factor = Math.min(factor, slowFactor(tw.level));
    }
  }
  return factor;
}

function bossHitsDoor(state, boss, dt) {
  boss.atkTimer -= dt;
  if (boss.atkTimer > 0) return;
  boss.atkTimer = boss.interval;
  state.doorHp = Math.max(0, state.doorHp - boss.atk);
  state.shake = 0.18;
  addFloat(state, `-${Math.round(boss.atk)}`, DOOR_X + (Math.random() - 0.5) * 40, DOOR_Y - 8, '#fca5a5');
  if (state.doorHp <= 0) addFloat(state, '房门被攻破！', DOOR_X, DOOR_Y - 30, '#f87171');
}

// 多床模式：猎梦当前盯着的床；没咬住的就近选一张没被拆的
function bedTargetOf(state, boss) {
  if (!state.beds) return null;
  const held = boss.bedId != null ? state.beds[boss.bedId] : null;
  if (held && held.alive && held.hp > 0) return held;
  const cands = aliveBeds(state).filter((b) => b.hp > 0);
  if (!cands.length) return null;
  const pick = cands.slice().sort((a, b) => Math.abs(a.x - DOOR_X) - Math.abs(b.x - DOOR_X))[0];
  boss.bedId = pick.id;
  return pick;
}

function bossHitsBed(state, boss, dt, hooks) {
  boss.atkTimer -= dt;
  if (boss.atkTimer > 0) return;
  boss.atkTimer = boss.interval;
  if (state.beds) {
    const bed = bedTargetOf(state, boss);
    if (!bed) { endGame(state, 'lose', hooks); return; }
    bed.hp = Math.max(0, bed.hp - boss.atk);
    state.shake = 0.25;
    addFloat(state, `-${Math.round(boss.atk)}`, bed.x + (Math.random() - 0.5) * 40, bed.y - 20, '#fca5a5');
    if (bed.hp <= 0) {
      bed.alive = false;
      boss.bedId = null;
      addFloat(state, `${bed.name} 的床被拆了`, bed.x, bed.y - 44, '#f87171');
      if (!aliveBeds(state).length) endGame(state, 'lose', hooks);
    }
    return;
  }
  state.bedHp = Math.max(0, state.bedHp - boss.atk);
  state.shake = 0.25;
  addFloat(state, `-${Math.round(boss.atk)}`, BED_X + (Math.random() - 0.5) * 50, BED_Y - 20, '#fca5a5');
  if (state.bedHp <= 0) endGame(state, 'lose', hooks);
}

function applyDamage(state, boss, dmg, hooks) {
  if (!boss || boss.hp <= 0) return;
  boss.hp -= dmg;
  boss.flash = 0.12;
  if (boss.hp > 0) return;
  // 猎梦被打死：这一局到此为止，赢了
  boss.hp = 0;
  state.ghosts = state.ghosts.filter((g) => g !== boss);
  state.killed = 1;
  state.totalKills = 1;
  state.shake = 0.6;
  addFloat(state, '猎梦被打死了！', boss.x, boss.y - 34, '#fde047');
  endGame(state, 'win', hooks);
}

function updateBoss(state, dt, hooks) {
  const boss = bossOf(state);
  if (!boss) return;
  if (boss.flash > 0) boss.flash -= dt;

  if (boss.state === 'heal') {
    healBoss(state, boss, dt);
    return;
  }

  const factor = bossSlowFactor(state, boss);
  boss.slowFactor = factor;
  // 寒霜符：被冻住时脚步只剩三成
  const chill = itemBuffLeft(state, 'chill') > 0 ? 0.3 : 1;
  boss.chill = chill < 1 ? 1 : 0;

  if (boss.state === 'retreat') {
    const laneX = boss.lane === 'L' ? LANE_L : LANE_R;
    const sp = BOSS.retreatSpeed * (0.55 + 0.45 * factor) * chill;
    boss.y -= sp * dt;
    const dx = laneX - boss.x;
    if (Math.abs(dx) > 1) boss.x += Math.sign(dx) * Math.min(Math.abs(dx), sp * dt);
    if (boss.y <= -28) {
      boss.y = -28;
      boss.state = 'heal';
      boss.healTimer = BOSS.restTime;
    }
    return;
  }

  // 血掉到三成就掉头跑，回去把血补满再来
  if (boss.hp > 0 && boss.hp <= boss.maxHp * BOSS.retreatAt) {
    startRetreat(state, boss);
    return;
  }

  if (boss.state === 'attackDoor' && state.doorHp <= 0) boss.state = 'toBed';
  if (boss.state === 'attackBed' && (!state.beds && state.bedHp <= 0)) {
    endGame(state, 'lose', hooks);
    return;
  }

  const move = boss.speed * factor * chill * dt;
  if (boss.state === 'lane') {
    boss.y += move;
    if (boss.y >= JOIN_Y) {
      boss.y = JOIN_Y;
      boss.state = 'toDoorX';
    }
  } else if (boss.state === 'toDoorX') {
    const dir = Math.sign(DOOR_X - boss.x);
    if (dir === 0) {
      boss.state = state.doorHp > 0 ? 'toDoor' : 'toBed';
    } else {
      boss.x += dir * move;
      if ((dir > 0 && boss.x >= DOOR_X) || (dir < 0 && boss.x <= DOOR_X)) {
        boss.x = DOOR_X;
        boss.state = state.doorHp > 0 ? 'toDoor' : 'toBed';
      }
    }
  } else if (boss.state === 'toDoor') {
    const stopY = DOOR_Y - 20;
    if (state.doorHp <= 0) {
      boss.state = 'toBed';
    } else if (boss.y < stopY) {
      boss.y += move;
      if (boss.y >= stopY) boss.y = stopY;
    } else {
      boss.y = stopY;
      boss.state = 'attackDoor';
    }
  } else if (boss.state === 'attackDoor') {
    bossHitsDoor(state, boss, dt);
  } else if (boss.state === 'toBed') {
    const bed = state.beds ? bedTargetOf(state, boss) : null;
    if (state.beds && !bed) {
      if (!aliveBeds(state).length) endGame(state, 'lose', hooks);
      return;
    }
    const tx = bed ? bed.x : BED_X;
    const ty = (bed ? bed.y : BED_Y) - 30;
    if (Math.abs(tx - boss.x) > 2) boss.x += Math.sign(tx - boss.x) * Math.min(move, Math.abs(tx - boss.x));
    if (Math.abs(ty - boss.y) > 2) boss.y += Math.sign(ty - boss.y) * Math.min(move, Math.abs(ty - boss.y));
    if (dist(boss.x, boss.y, tx, ty) <= 6) boss.state = 'attackBed';
  } else if (boss.state === 'attackBed') {
    bossHitsBed(state, boss, dt, hooks);
  }
}

function updateTowers(state, dt, hooks) {
  const boss = bossOf(state);
  for (const slot of state.slots) {
    const tw = slot.tower;
    if (!tw || tw.type !== 'gun') continue;
    tw.cd -= dt;
    if (tw.cd > 0) continue;
    if (!boss || boss.y < -10 || boss.hp <= 0) continue;
    if (dist(slot.x, slot.y, boss.x, boss.y) > gunRange(tw.level)) continue;
    tw.cd = gunRate(tw.level) * (itemBuffLeft(state, 'overclock') > 0 ? 0.53 : 1);
    tw.angle = Math.atan2(boss.y - slot.y, boss.x - slot.x);
    tw.recoil = 1;
    state.beams.push({ x1: slot.x, y1: slot.y, x2: boss.x, y2: boss.y, life: 0.12, max: 0.12 });
    applyDamage(state, boss, gunDamage(tw.level), hooks);
  }
  for (const slot of state.slots) {
    const tw = slot.tower;
    if (tw && tw.recoil) tw.recoil = Math.max(0, tw.recoil - dt * 6);
  }
}

function updateFight(state, dt, hooks) {
  if (state.phase === 'prep') {
    state.prep -= dt;
    if (state.prep <= 0) spawnBoss(state, null);
    return;
  }
  if (state.phase !== 'wave') return;
  updateBoss(state, dt, hooks);
  if (state.phase !== 'wave') return;
  updateTowers(state, dt, hooks);
}

export function updateTangping(state, dt, hooks = {}) {
  if (state.phase === 'over') return;
  dt = Math.min(dt, 0.05);
  state.time += dt;
  // 道具：冷却与限时增益在这儿走表
  if (state.items) {
    const cds = state.items.cd;
    if (cds) for (const k in cds) if (cds[k] > 0) cds[k] = Math.max(0, cds[k] - dt);
    const buffs = state.items.buffs;
    if (buffs) for (const k in buffs) if (buffs[k] > 0) buffs[k] = Math.max(0, buffs[k] - dt);
  }
  if (state.shake > 0) state.shake = Math.max(0, state.shake - dt);
  if (state.beds) {
    for (const bed of state.beds) {
      if (bed.occupied && bed.alive) bed.gold += bedIncomeOf(state, bed) * dt;
    }
  } else {
    state.gold += bedIncomeFor(state, state.bedLevel) * dt;
  }
  if (state.coop && state.aiSeats && state.aiSeats.length) {
    for (const seat of state.aiSeats) {
      if (seat.aiCd > 0) seat.aiCd = Math.max(0, seat.aiCd - dt);
    }
  }
  updateFight(state, dt, hooks);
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

// ---------- 道具动作 ----------
/**
 * 用一件道具：冷却全场共享、费用记在「当前操作那张床」的钱包上、效果落全场。
 * 房主/单机直接调用；联机客人把它当普通 action 发给房主，由房主执行后广播快照。
 */
export function applyTangpingItem(state, id, by = null) {
  const def = ITEMS[id];
  if (!def) return { ok: false, message: '无效道具' };
  if (!state || state.phase === 'over') return { ok: false, message: '本局已结束' };
  if (!state.items) state.items = itemStateInit();
  const left = itemCdLeft(state, id);
  if (left > 0) return { ok: false, message: `${def.name}还在冷却（${Math.ceil(left)}s）` };
  const boss = bossOf(state);
  if ((id === 'chill' || id === 'overclock') && (state.phase !== 'wave' || !boss)) {
    return { ok: false, message: '猎梦还没下来，先留着这个道具' };
  }
  if (walletGoldOf(state, by) < def.cost) {
    return { ok: false, message: `金币不足，${def.name}需要 ${def.cost} 金币` };
  }

  if (id === 'repair') {
    const doorMax = doorMaxHp(state.doorLevel);
    // 门还在且真的掉了血：先修门
    if (state.doorHp > 0 && state.doorHp < doorMax - 0.5) {
      const heal = Math.round(doorMax * 0.35);
      spendGoldFrom(state, by, def.cost);
      state.doorHp = Math.min(doorMax, Math.round(state.doorHp + heal));
      state.items.cd[id] = def.cd;
      addFloat(state, `🧰 抢修房门 +${heal}`, DOOR_X, DOOR_Y - 26, '#7dd3fc');
      return { ok: true, item: id };
    }
    // 门满血或已经被破：改成救血最少的那张床
    if (state.beds) {
      const hurt = aliveBeds(state).filter((b) => b.hp > 0 && b.hp < bedMaxOf(state, b) - 0.5);
      const target = hurt.sort((a, b) => (a.hp / bedMaxOf(state, a)) - (b.hp / bedMaxOf(state, b)))[0];
      if (!aliveBeds(state).length) return { ok: false, message: '床都被拆了，抢修也没用了' };
      if (!target) return { ok: false, message: '房门和床都是满血，抢修先留着' };
      const max = bedMaxOf(state, target);
      const heal = Math.round(max * 0.3);
      spendGoldFrom(state, by, def.cost);
      target.hp = Math.min(max, Math.round(target.hp + heal));
      state.items.cd[id] = def.cd;
      addFloat(state, `🧰 抢修${target.name}的床 +${heal}`, target.x, target.y - 46, '#7dd3fc');
      return { ok: true, item: id };
    }
    if (state.bedHp <= 0) return { ok: false, message: '床已经被拆了，抢修也没用了' };
    const max = bedMaxHpFor(state, state.bedLevel);
    if (state.bedHp >= max - 0.5) return { ok: false, message: '房门和床都是满血，抢修先留着' };
    const heal = Math.round(max * 0.3);
    spendGoldFrom(state, by, def.cost);
    state.bedHp = Math.min(max, Math.round(state.bedHp + heal));
    state.items.cd[id] = def.cd;
    addFloat(state, `🧰 抢修床 +${heal}`, BED_X, BED_Y - 46, '#7dd3fc');
    return { ok: true, item: id };
  }

  if (id === 'chill') {
    spendGoldFrom(state, by, def.cost);
    state.items.cd[id] = def.cd;
    state.items.buffs.chill = Math.max(state.items.buffs.chill || 0, def.dur);
    addFloat(state, `🧊 寒霜符 · 猎梦被冻 ${def.dur}s`, boss.x, boss.y - 30, '#93c5fd');
    return { ok: true, item: id };
  }

  if (id === 'overclock') {
    spendGoldFrom(state, by, def.cost);
    state.items.cd[id] = def.cd;
    state.items.buffs.overclock = Math.max(state.items.buffs.overclock || 0, def.dur);
    addFloat(state, `⚡ 炮台超频 ${def.dur}s`, DOOR_X, DOOR_Y - 44, '#fbbf24');
    return { ok: true, item: id };
  }

  // 空投补给：免费的应急钱，冷却最长
  spendGoldFrom(state, by, def.cost);
  state.items.cd[id] = def.cd;
  gainGoldTo(state, by, def.gold);
  const wallet = walletBedOf(state, by);
  addFloat(state, `🎁 空投 +${def.gold} 金币`,
    wallet ? wallet.x : BED_X, (wallet ? wallet.y : BED_Y) - 40, '#fde047');
  return { ok: true, item: id };
}

export function applyTangpingAction(state, action) {
  if (!action || typeof action !== 'object') return { ok: false, message: '无效操作' };
  if (state.phase === 'over') return { ok: false, message: '本局已结束' };
  const act = action.type || action.act;
  const slotId = Number(action.slotId);
  const selected = state.slots.find((s) => s.id === slotId) || null;
  // 多床合作：动作按「谁的床」扣钱；老模式 by=null，还是共用一个钱包
  const by = state.beds ? (action.bed != null ? Number(action.bed) : state.activeBed) : null;

  if (act === 'build-gun' || act === 'build-slow') {
    if (!selected) return { ok: false, message: '请先选择建造位' };
    if (!slotInsideRoom(selected)) return { ok: false, message: '门外不能建造，塔要放在房间里' };
    if (selected.tower) return { ok: false, message: '该位置已有建筑' };
    const type = act === 'build-gun' ? 'gun' : 'slow';
    const def = TOWER_DEFS[type];
    if (walletGoldOf(state, by) < def.cost) return { ok: false, message: `金币不足，${def.name}需要 ${def.cost} 金币` };
    spendGoldFrom(state, by, def.cost);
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
    if (walletGoldOf(state, by) < cost) return { ok: false, message: `金币不足，升级需要 ${cost} 金币` };
    spendGoldFrom(state, by, cost);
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
    gainGoldTo(state, by, refund);
    addFloat(state, `拆卸${def.name} 返还 +${refund}`, selected.x, selected.y - 34, '#fbbf24');
    return { ok: true, refund };
  }
  if (act === 'upgrade-door') {
    if (state.doorLevel >= 8) return { ok: false, message: '房门已满级' };
    if (state.doorHp <= 0) return { ok: false, message: '房门已被攻破，本局无法修复' };
    const cost = doorUpgradeCost(state.doorLevel);
    if (walletGoldOf(state, by) < cost) return { ok: false, message: `金币不足，升级房门需要 ${cost} 金币` };
    spendGoldFrom(state, by, cost);
    const oldMax = doorMaxHp(state.doorLevel);
    state.doorLevel += 1;
    state.doorHp = Math.min(doorMaxHp(state.doorLevel), state.doorHp + (doorMaxHp(state.doorLevel) - oldMax));
    addFloat(state, `房门 Lv.${state.doorLevel}`, DOOR_X, DOOR_Y - 26, '#fbbf24');
    return { ok: true };
  }
  if (act === 'rebuild-door') {
    if (state.doorHp > 0) return { ok: false, message: '房门还在，不需要重装' };
    const cost = doorRebuildCost(state.doorLevel);
    if (walletGoldOf(state, by) < cost) return { ok: false, message: `金币不足，重装房门需要 ${cost} 金币` };
    spendGoldFrom(state, by, cost);
    state.doorHp = Math.round(doorMaxHp(state.doorLevel) * 0.55);
    addFloat(state, `房门重装 · ${state.doorHp}`, DOOR_X, DOOR_Y - 26, '#86efac');
    return { ok: true };
  }
  if (act === 'upgrade-bed') {
    if (state.beds) {
      const bed = walletBedOf(state, by);
      if (!bed) return { ok: false, message: '没有可以升级的床' };
      if (bed.level >= 8) return { ok: false, message: `${bed.name} 的床已满级` };
      const cost = bedUpgradeCost(bed.level);
      if (walletGoldOf(state, by) < cost) return { ok: false, message: `金币不足，升级床需要 ${cost} 金币` };
      spendGoldFrom(state, by, cost);
      const oldMax = bedMaxOf(state, bed);
      bed.level += 1;
      const newMax = bedMaxOf(state, bed);
      bed.hp = Math.min(newMax, bed.hp + (newMax - oldMax));
      addFloat(state, `${bed.name} 的床 Lv.${bed.level}`, bed.x, bed.y - 46, '#86efac');
      return { ok: true };
    }
    if (state.bedLevel >= 8) return { ok: false, message: '床已满级' };
    const cost = bedUpgradeCost(state.bedLevel);
    if (walletGoldOf(state, by) < cost) return { ok: false, message: `金币不足，升级床需要 ${cost} 金币` };
    spendGoldFrom(state, by, cost);
    const oldMax = bedMaxHp(state.bedLevel);
    state.bedLevel += 1;
    state.bedHp = Math.min(bedMaxHp(state.bedLevel), state.bedHp + (bedMaxHp(state.bedLevel) - oldMax));
    addFloat(state, `床 Lv.${state.bedLevel}`, BED_X, BED_Y - 46, '#86efac');
    return { ok: true };
  }
  // 道具：与建造升级走同一条动作通道（联机里客人发、房主执行）
  if (typeof act === 'string' && act.indexOf('item-') === 0) {
    return applyTangpingItem(state, act.slice(5), by);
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
 * 合作里的 AI 室友：多床模式每人自己的金币、自己的床，各花各的钱；
 * 老的单床共享模式仍然共用同一个金币池。每个座位各自冷却，一次只出一个动作。
 */
export function runTangpingCoopAi(state) {
  if (!state || !state.coop || state.phase === 'over' || state.paused) return null;
  const seats = state.aiSeats || [];
  for (const seat of seats) {
    if (seat.aiCd > 0) continue;
    let action = null;
    let by = null;
    if (state.beds) {
      const bed = state.beds[seat.index];
      if (!bed || !bed.alive || !bed.occupied) { seat.aiCd = 0.8; continue; }
      by = bed.id;
      // 用「这张床的钱包 + 这张床的等级」做决策，互不串钱
      const view = Object.create(state);
      view.gold = bed.gold;
      view.bedLevel = bed.level;
      view.beds = null;
      action = decideTangpingAiAction(view);
    } else {
      action = decideTangpingAiAction(state);
    }
    if (!action) {
      seat.aiCd = 0.8;
      continue;
    }
    const res = applyTangpingAction(state, by == null ? action : { ...action, bed: by });
    seat.aiCd = res.ok ? 0.7 + Math.random() * 0.6 : 0.5;
    if (res.ok) return action;
  }
  return null;
}
