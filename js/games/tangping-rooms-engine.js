// 躺平发育规则引擎：1~4 间宿舍房一起守一只猎梦（本地同屏 / 人机室友 / 联机房间共用同一套模拟）
// 全局只有一只猎梦：它一间房一间房地砸门、啃床；血掉到三成就爬回顶部裂隙回血，回满更凶地再下来。
// 轮次无尽——把它打死才算赢，所有床都被拆才算输。
import { difficultyGold, difficultyOf } from './tangping-difficulty.js';
import { BOSS, bossStats, bossPushGold, bossScaleFor } from './tangping-boss.js';

export const W = 800;
export const H = 500;
export const TOTAL_NIGHTS = 6;
export const MAX_ROOMS = 4;

// 开局走廊：30 秒内自己走到房门、上床；躺下之后床才开始产币
export const CORRIDOR_TIME = 30;
export const CORRIDOR_TOP = 118;      // 走廊天花板
export const CORRIDOR_FLOOR = 284;    // 走廊地面（房门就在这条线上）
export const CORRIDOR_Y = 194;        // 走廊中线（小人站在这里）
export const CORRIDOR_SPEED = 108;    // 走位速度 px/s
export const LIE_DELAY = 1.8;         // 全员上床后隔多久放猎梦

// 单房（经典）布局常量
export const DOOR_X = 400;
export const DOOR_Y = 288;
export const BED_X = 400;
export const BED_Y = 402;
export const LANE_L = 100;
export const LANE_R = 700;
export const JOIN_Y = 250;

export const PLAYER_COLORS = ['#f59e0b', '#38bdf8', '#c084fc', '#34d399'];
export const PLAYER_NAMES = ['1号', '2号', '3号', '4号'];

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

export const SELL_RATIO = 0.6;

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
// 房门被攻破后可以在准备阶段花金币重新装门：代价比升级更贵（1.5 倍，破门要付学费），只回复过半数血量
export function doorRebuildCost(level) {
  return Math.round(doorUpgradeCost(level) * 1.5);
}

// 谁的金币能看见：合作模式全队公开；竞争（含单人 vs AI）只公开「自己」那一间
export function goldVisible(state, room) {
  if (!state || state.coop) return true;
  const humans = state.rooms.filter((r) => !r.isAI);
  if (!humans.length) return !room.isAI;
  const me = humans.reduce((a, b) => ((a.playerIdx ?? 0) <= (b.playerIdx ?? 0) ? a : b));
  return room.playerIdx === me.playerIdx;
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

/**
 * 每间房的几何布局。
 * count=1 时保持原来的「左右两条通道汇合到中间房门」经典布局；
 * count>1 时按人数把地图竖向切成 count 列，每列一间独立宿舍房。
 */
export function slotInsideRoom(slot, geom) {
  const top = geom && geom.innerTop != null ? geom.innerTop : 304;
  return !!slot && slot.y >= top;
}

/** 建造格半边长：建造位画成方格，点格子内任意位置都能建造/升级 */
export function slotHalf(slot) {
  return ((slot && slot.r) || 26) + 6;
}

/**
 * 房间地板铺成方格网：
 * - 门内地面整块铺满方格，格子数按房间净宽自适应（窄房格子略小，宽房格子略大）；
 * - 床固定占最下面一排中间的两格（`bedCells` 这两格不生成建造位，被床本身盖住）；
 * - 其余每一格都是建造位，格内点哪都能建造/升级。
 */
export function floorPlan(left, right, innerTop, innerBottom) {
  const x0 = Math.round(left + 16);
  const x1 = Math.round(right - 16);
  const y0 = Math.round(innerTop + 24);      // 让开房门血条/门牌那一带
  const y1 = Math.round(innerBottom - 26);   // 底部留给床血条与门牌
  const spanW = Math.max(96, x1 - x0);
  const spanH = Math.max(72, y1 - y0);
  const target = Math.max(38, Math.min(52, Math.round(spanW / 4)));

  // 格子的两个硬约束（决定「规整」）：
  //  1) 边长取「偶数整数」：格子严丝合缝、格中心不落在半像素上，家具正好压在格线上；
  //  2) 列数取「偶数」：正中一条格线就是房间中轴 —— 床正好占中轴两侧的两格（床居中），
  //     房门也以这条中轴为中心（宽度 = 一格），和上方走廊、猛鬼通道对齐。
  let cols = Math.max(2, Math.floor(spanW / target));
  if (cols % 2 === 1) cols += 1;
  const rowsGuess = Math.max(2, Math.floor(spanH / target));
  let cell = Math.max(24, Math.floor(Math.min(spanW / cols, spanH / rowsGuess) / 2) * 2);
  while (cols > 2 && cols * cell > spanW) cell -= 2;   // 别超宽
  let rows = Math.max(2, Math.floor(spanH / cell));
  cell = Math.max(24, Math.floor(cell / 2) * 2);
  while (rows > 2 && rows * cell > spanH) rows -= 1;
  const gx = x0 + Math.floor((spanW - cell * cols) / 2);
  const gy = y0 + Math.floor((spanH - cell * rows) / 2);

  const bedRow = rows - 1;
  const bedC0 = Math.max(0, cols / 2 - 1);            // 正中两格 = 床
  const bedC1 = bedC0 + 1;
  const r = Math.max(12, cell / 2 - 6);
  const slots = [];
  let id = 0;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (row === bedRow && (col === bedC0 || col === bedC1)) continue;  // 被床占掉的两格
      id += 1;
      slots.push({ id, x: gx + cell * (col + 0.5), y: gy + cell * (row + 0.5), r, col, row });
    }
  }
  return {
    cols, rows, cell, gx, gy,
    slots,
    bedRow, bedC0, bedC1,
    // 门中心 = 房间中轴（正中那条格线），门宽正好一格；床正好压在这条线两侧的两格里
    doorCx: gx + (cell * cols) / 2,
    bedCells: [{ col: bedC0, row: bedRow }, { col: bedC1, row: bedRow }],
    bedX: gx + cell * (bedC0 + 1),
    bedY: gy + cell * (bedRow + 0.5),
    bedW: cell * 2,
    bedTop: gy + cell * bedRow,
    bedBottom: gy + cell * (bedRow + 1),
  };
}

export function roomGeometry(index, count = 1) {
  const n = Math.max(1, Math.min(MAX_ROOMS, Math.round(count) || 1));
  if (n === 1) {
    // 单房：地板铺在两侧墙之间（整块房间地面），同样铺满方格
    const plan = floorPlan(40, W - 40, DOOR_Y + 12, 492);
    return {
      index: 0, count: 1, colW: W, cx: DOOR_X, left: 40, right: W - 40,
      doorX: plan.doorCx, doorY: DOOR_Y, doorW: plan.cell,
      bedX: plan.bedX, bedY: plan.bedY, bedW: plan.bedW,
      bedTop: plan.bedTop, bedBottom: plan.bedBottom,
      laneX: DOOR_X, laneW: 68, funnel: true, lanes: [LANE_L, LANE_R], joinY: JOIN_Y,
      innerTop: DOOR_Y + 12,
      slots: plan.slots,
      grid: plan,
    };
  }
  const colW = W / n;
  const cx = colW * (index + 0.5);
  const doorY = 292;
  const innerTop = doorY + 12;
  const left = Math.round(index * colW + 7);
  const right = Math.round((index + 1) * colW - 7);
  const plan = floorPlan(left, right, innerTop, 492);
  return {
    index, count: n, colW, cx, left, right,
    // 门开在中轴上：中心 = 正中那条格线，宽度 = 一格，和上方走廊/猛鬼通道对齐
    doorX: plan.doorCx, doorY, doorW: plan.cell,
    bedX: plan.bedX, bedY: plan.bedY, bedW: plan.bedW,
    bedTop: plan.bedTop, bedBottom: plan.bedBottom,
    innerTop,
    laneX: cx, laneW: Math.min(288, colW - 56), funnel: false, lanes: [cx], joinY: doorY,
    slots: plan.slots,
    grid: plan,
  };
}

/**
 * 开一局。
 * @param {object} [opts]
 * @param {Array<{name?:string,color?:string,ai?:boolean}>} [opts.players] 1~4 位室友
 * @param {string} [opts.mode] local | bots | online
 */
export function newState(opts = {}) {
  const raw = Array.isArray(opts.players) && opts.players.length
    ? opts.players
    : [{ name: PLAYER_NAMES[0], ai: false }];
  const players = raw.slice(0, MAX_ROOMS).map((p, i) => ({
    name: (p && p.name) || PLAYER_NAMES[i],
    color: (p && p.color) || PLAYER_COLORS[i % PLAYER_COLORS.length],
    ai: !!(p && p.ai),
  }));
  const count = players.length;
  const multi = count > 1;
  const diff = difficultyOf(opts.difficulty).id;
  const bossScale = bossScaleFor({ crew: 1, rooms: count });
  const startGold = (multi ? 162 : 106) + difficultyGold(diff);
  const rooms = players.map((p, i) => {
    const geom = roomGeometry(i, count);
    return {
      id: i,
      playerIdx: i,       // 这间房现在归几号玩家（房是自己选的，躺进去会跟原房主对调）
      name: p.name,
      color: p.color,
      isAI: p.ai,
      alive: true,
      inBed: false,       // 走廊阶段自己走上床之前不产币、不能建造
      gold: startGold,
      doorLevel: 1,
      doorHp: doorMaxHp(1),
      bedLevel: 1,
      bedHp: bedMaxHp(1),
      geom,
      slots: geom.slots.map((s) => ({ id: s.id, x: s.x, y: s.y, r: s.r, tower: null })),
      killed: 0,
      totalKills: 0,
      aiCd: 0.3 + i * 0.25,
      sleeper: {
        playerIdx: i,
        x: 46 + i * 30 + (i % 2 ? 8 : 0),
        y: CORRIDOR_Y + (i % 2 ? 16 : 0),
        inBed: false,
        dir: { x: 0, y: 0 },
        walkTo: null,
        delay: p.ai ? 0.9 + i * 0.55 + Math.random() * 1.2 : 0,
        step: 0,
        bump: 0,
      },
    };
  });
  return {
    mode: opts.mode || 'local',
    coop: !!opts.coop,
    phase: 'corridor', // corridor | wave | over
    outcome: null, // win | lose
    night: 1,
    difficulty: diff,
    corridor: CORRIDOR_TIME,
    corridorTotal: CORRIDOR_TIME,
    allInBedFor: -1,   // 全员上床后开始倒数，用来提前放猎梦
    prep: 0,
    rooms,
    ghosts: [],
    beams: [],
    floatTexts: [],
    selected: null, // { roomId, slotId }
    activeRoom: 0,
    totalKills: 0,
    pushed: 0,          // 把猎梦打退了几轮（回血次数）
    bossLane: 'L',
    bossHpScale: bossScale.hpScale,
    bossAtkScale: bossScale.atkScale,
    time: 0,
    paused: false,
    shake: 0,
  };
}

export function addFloat(state, text, x, y, color = '#fde047') {
  if (!state.floatTexts) state.floatTexts = [];
  state.floatTexts.push({ text, x, y, life: 1.0, color });
  if (state.floatTexts.length > 48) state.floatTexts.splice(0, state.floatTexts.length - 48);
}

// 猎梦登场：整局只维护这一只；它停在某一间房的通道口，回血归来时原地重置数值
function spawnBoss(state, room, lane) {
  const stats = bossStatsFor(state, state.night);
  const geom = room.geom;
  state.phase = 'wave';
  state.prep = 0;
  state.beams = [];
  const left = Math.random() < 0.5;
  state.bossLane = lane || (geom.funnel ? (left ? 'L' : 'R') : 'C');
  state.ghosts = [{
    boss: true,
    roomId: room.id,
    lane: state.bossLane,
    x: geom.funnel ? (state.bossLane === 'L' ? LANE_L : LANE_R) : geom.laneX,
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
  addFloat(state, `第 ${state.night} 轮 · 猎梦下来了 · 目标 ${roomLabel(state, room)}`, W / 2, 104, '#c4b5fd');
}


function nextAliveRoom(state) {
  return state.rooms.find((r) => r.alive) || null;
}

function aliveRooms(state) {
  return (state.rooms || []).filter((r) => r && r.alive);
}

function roomLabel(state, room) {
  const i = state.rooms.indexOf(room);
  return (i >= 0 ? `${i + 1} 号房` : '房间');
}

// 猎梦每轮挑一间房咬：不再永远盯着 1 号房，谁的床都可能被砸（尽量不连着咬同一间）
function pickBossRoom(state, excludeId = null) {
  const alive = aliveRooms(state);
  if (!alive.length) return null;
  const pool = (alive.length > 1 && excludeId != null) ? alive.filter((r) => r.id !== excludeId) : alive;
  const list = pool.length ? pool : alive;
  return list[Math.floor(Math.random() * list.length)];
}

// ---------- 开局走廊：30 秒内自己走到房门上床 ----------

/** 真人操作：按住方向键时给一个方向（dx/dy ∈ -1..1） */
export function corridorInput(state, roomId, dx, dy) {
  const room = state && state.rooms && state.rooms[roomId];
  if (!room || !room.sleeper || room.sleeper.inBed || state.phase !== 'corridor') return false;
  room.sleeper.dir = { x: Math.max(-1, Math.min(1, dx || 0)), y: Math.max(-1, Math.min(1, dy || 0)) };
  room.sleeper.walkTo = null;
  return true;
}

/** 点地图走位：朝点到的位置走过去（同一条走廊，随便哪扇门都可以往里走） */
export function corridorWalkTo(state, roomId, x, y) {
  const room = state && state.rooms && state.rooms[roomId];
  if (!room || !room.sleeper || room.sleeper.inBed || state.phase !== 'corridor') return false;
  const g = room.geom;
  room.sleeper.walkTo = {
    x: Math.max(24, Math.min(W - 24, x)),
    y: Math.max(CORRIDOR_TOP + 24, Math.min(g.doorY + 24, y)),
  };
  room.sleeper.dir = { x: 0, y: 0 };
  return true;
}

export function corridorSleeper(state, roomId) {
  const room = state && state.rooms && state.rooms[roomId];
  return room && room.sleeper ? room.sleeper : null;
}

function lieDown(state, room) {
  const s = room.sleeper;
  if (!s || s.inBed) return;
  s.inBed = true;
  s.dir = { x: 0, y: 0 };
  s.walkTo = null;
  room.inBed = true;
  addFloat(state, `${room.name} 上床了`, room.geom.doorX, room.geom.doorY - 34, room.color);
}

/** 站在哪扇门前（门宽范围内且已经走到门线上） */
function roomAtDoor(state, s) {
  let best = null;
  let bestD = Infinity;
  for (const r of state.rooms) {
    const g = r.geom;
    if (s.y < g.doorY - 6) continue;
    const d = Math.abs(s.x - g.doorX);
    if (d > g.doorW / 2 + 3) continue;
    if (d < bestD) { bestD = d; best = r; }
  }
  return best;
}

/** 房是自己选的：躺进别人的空房时，两间房的人身份（房主名字、颜色、AI、金币、小人）整体对调 */
function swapRoomIdentity(a, b) {
  const keep = { name: a.name, color: a.color, isAI: a.isAI, playerIdx: a.playerIdx, gold: a.gold, sleeper: a.sleeper };
  a.name = b.name; a.color = b.color; a.isAI = b.isAI; a.playerIdx = b.playerIdx;
  a.gold = b.gold; a.sleeper = b.sleeper;
  b.name = keep.name; b.color = keep.color; b.isAI = keep.isAI; b.playerIdx = keep.playerIdx;
  b.gold = keep.gold; b.sleeper = keep.sleeper;
  // 被换走的小人还站在原来那间房门口，别让它继续往那扇门里钻
  if (a.sleeper) { a.sleeper.walkTo = null; a.sleeper.dir = { x: 0, y: 0 }; }
}

/** 走进一间房：空房就直接躺下当房主；已经有人躺着的房进不去 */
function enterRoom(state, from, target) {
  const s = from.sleeper;
  if (!s || s.inBed) return;
  if (!target.sleeper || target.sleeper.inBed) {
    if (s.bump <= 0) {
      s.bump = 0.8;
      addFloat(state, `${target.name}房已经有人了`, s.x, target.geom.doorY - 46, '#fca5a5');
    }
    s.y = target.geom.doorY - 40;
    return;
  }
  swapRoomIdentity(from, target);
  if (!target.isAI && state.activeRoom === from.id) state.activeRoom = target.id;
  if (state.selected && state.selected.roomId === from.id) state.selected = null;
  lieDown(state, target);
}

function moveSleeper(state, room, s, dt) {
  if (!s || s.inBed || s.delay > 0) return;
  const geom = room.geom;
  let dx = 0;
  let dy = 0;
  if (room.isAI) {
    // AI 室友自己找门：先横着走到自己那间房的门口，再往里走
    const gap = geom.doorX - s.x;
    if (Math.abs(gap) > 4) dx = Math.sign(gap);
    else if (s.y < geom.doorY - 4) dy = 1;
  } else {
    dx = s.dir.x;
    dy = s.dir.y;
    if (!dx && !dy && s.walkTo) {
      const tx = s.walkTo.x - s.x;
      const ty = s.walkTo.y - s.y;
      if (Math.hypot(tx, ty) <= 3) s.walkTo = null;
      else { dx = tx; dy = ty; }
    }
  }
  const len = Math.hypot(dx, dy);
  if (!len) return;
  const step = CORRIDOR_SPEED * dt * (s.bump > 0 ? 0.35 : 1);
  s.x += (dx / len) * step;
  s.y += (dy / len) * step;
  s.step += dt * (s.bump > 0 ? 3 : 7);
  s.x = Math.max(24, Math.min(W - 24, s.x));
  s.y = Math.max(CORRIDOR_TOP + 24, Math.min(geom.doorY + 26, s.y));

  // 房间自己选：走到哪扇门就是哪间房，不限定「自己的门」
  const target = roomAtDoor(state, s);
  if (target && target !== room) {
    enterRoom(state, room, target);
    if (s.bump > 0) s.bump = Math.max(0, s.bump - dt);
    return;
  }
  if (target === room) {
    lieDown(state, room);
    return;
  }
  if (s.bump > 0) s.bump = Math.max(0, s.bump - dt);
}

function updateCorridor(state, dt, hooks) {
  state.corridor = Math.max(0, state.corridor - dt);
  for (const room of state.rooms) {
    const s = room.sleeper;
    if (!s) continue;
    if (s.delay > 0) s.delay = Math.max(0, s.delay - dt);
    moveSleeper(state, room, s, dt);
  }
  const pending = state.rooms.filter((r) => r.sleeper && !r.sleeper.inBed).length;
  if (!pending) {
    // 全员都躺好了：不用等到 30 秒，隔一下就把猎梦放出来
    if (state.allInBedFor < 0) state.allInBedFor = 0;
    state.allInBedFor += dt;
    if (state.allInBedFor >= LIE_DELAY) startFirstWave(state, hooks);
    return;
  }
  if (state.corridor <= 0) {
    // 到点还没上床的一律自动躺下，猎梦准时下楼
    for (const room of state.rooms) lieDown(state, room);
    startFirstWave(state, hooks);
  }
}

function startFirstWave(state, hooks) {
  const first = pickBossRoom(state);
  if (!first) {
    endGame(state, 'lose', hooks);
    return;
  }
  spawnBoss(state, first, null);
}

function endGame(state, outcome, hooks) {
  if (state.phase === 'over') return;
  state.phase = 'over';
  state.outcome = outcome;
  state.selected = null;
  if (hooks && typeof hooks.onEnd === 'function') {
    try { hooks.onEnd(outcome, state); } catch (err) { console.error('[tangping]', err); }
  }
}

function destroyRoom(state, room, hooks) {
  if (!room.alive) return;
  room.alive = false;
  room.bedHp = 0;
  room.slots.forEach((slot) => { slot.tower = null; });
  state.shake = 0.3;
  addFloat(state, `${room.name}的床被拆了`, room.geom.bedX, room.geom.bedY - 52, '#f87171');
  const boss = bossOf(state);
  if (boss) {
    // 拆完这张床就爬回顶部回血，再换一间房接着砸
    boss.state = 'retreat';
    boss.atkTimer = 0;
  }
  if (!state.rooms.some((r) => r.alive)) endGame(state, 'lose', hooks);
}

// 被打到三成血：掉头爬回顶部裂隙回血；顺手把击退奖励发给每间还在的房，门也修一点
function startRetreat(state, boss) {
  if (boss.state === 'retreat' || boss.state === 'heal') return;
  const gold = bossPushGold(state.night);
  state.pushed += 1;
  for (const room of state.rooms) {
    if (!room.alive) continue;
    room.gold += gold;
    const doorMax = doorMaxHp(room.doorLevel);
    if (room.doorHp > 0 && room.doorHp < doorMax) {
      room.doorHp = Math.min(doorMax, room.doorHp + doorMax * 0.12);
    }
  }
  addFloat(state, `猎梦缩回去回血 · 每间房 +${gold}`, boss.x, boss.y - 26, '#fbbf24');
  boss.state = 'retreat';
  boss.atkTimer = 0;
}

function healBoss(state, boss, dt, hooks) {
  boss.healTimer = Math.max(0, boss.healTimer - dt);
  boss.hp = Math.min(boss.maxHp, boss.hp + boss.maxHp * boss.healRate * dt);
  if (boss.healTimer > 0 || boss.hp < boss.maxHp - 0.5) return;
  // 血回满：轮次 +1，数值抬一档，换到另一间还活着的房再下来（每轮换房，谁都得守）
  state.night += 1;
  const room = pickBossRoom(state, boss.roomId);
  if (!room) {
    endGame(state, 'lose', hooks);
    return;
  }
  const stats = bossStatsFor(state, state.night);
  boss.level = state.night;
  boss.maxHp = stats.hp;
  boss.hp = stats.hp;
  boss.atk = stats.atk;
  boss.speed = stats.speed;
  boss.interval = stats.interval;
  boss.healRate = stats.healRate;
  boss.roomId = room.id;
  const geom = room.geom;
  if (geom.funnel) {
    boss.lane = boss.lane === 'L' ? 'R' : 'L';
    boss.x = boss.lane === 'L' ? LANE_L : LANE_R;
  } else {
    boss.lane = 'C';
    boss.x = geom.laneX;
  }
  boss.y = -26;
  boss.state = 'lane';
  boss.atkTimer = 0.6;
  boss.flash = 0;
  addFloat(state, `第 ${state.night} 轮 · 猎梦下来了 · 目标 ${roomLabel(state, room)}`, W / 2, 104, '#c4b5fd');
}

function bossSlowFactor(state, boss) {
  let factor = 1;
  for (const room of state.rooms) {
    if (!room.alive) continue;
    for (const slot of room.slots) {
      const tw = slot.tower;
      if (!tw || tw.type !== 'slow') continue;
      if (dist(boss.x, boss.y, slot.x, slot.y) <= slowRange(tw.level)) {
        factor = Math.min(factor, slowFactor(tw.level));
      }
    }
  }
  return factor;
}

function bossHitsDoor(state, boss, room, dt) {
  boss.atkTimer -= dt;
  if (boss.atkTimer > 0) return;
  boss.atkTimer = boss.interval;
  const geom = room.geom;
  room.doorHp = Math.max(0, room.doorHp - boss.atk);
  state.shake = 0.18;
  addFloat(state, `-${Math.round(boss.atk)}`, geom.doorX + (Math.random() - 0.5) * 40, geom.doorY - 8, '#fca5a5');
  if (room.doorHp <= 0) addFloat(state, '房门被攻破！', geom.doorX, geom.doorY - 30, '#f87171');
}

function bossHitsBed(state, boss, room, dt, hooks) {
  boss.atkTimer -= dt;
  if (boss.atkTimer > 0) return;
  boss.atkTimer = boss.interval;
  const geom = room.geom;
  room.bedHp = Math.max(0, room.bedHp - boss.atk);
  state.shake = 0.25;
  addFloat(state, `-${Math.round(boss.atk)}`, geom.bedX + (Math.random() - 0.5) * 50, geom.bedY - 20, '#fca5a5');
  if (room.bedHp <= 0) destroyRoom(state, room, hooks);
}

function applyDamage(state, boss, dmg, hooks) {
  if (!boss || boss.hp <= 0) return;
  boss.hp -= dmg;
  boss.flash = 0.12;
  if (boss.hp > 0) return;
  // 猎梦被打死：全队的床都保住，赢
  boss.hp = 0;
  state.ghosts = state.ghosts.filter((g) => g !== boss);
  state.totalKills += 1;
  state.shake = 0.6;
  addFloat(state, '猎梦被打死了！', boss.x, boss.y - 34, '#fde047');
  endGame(state, 'win', hooks);
}

function updateBoss(state, dt, hooks) {
  const boss = bossOf(state);
  if (!boss) return;
  if (boss.flash > 0) boss.flash -= dt;

  if (boss.state === 'heal') {
    healBoss(state, boss, dt, hooks);
    return;
  }

  let room = state.rooms[boss.roomId];
  if (!room || !room.alive) {
    if (!nextAliveRoom(state)) {
      endGame(state, 'lose', hooks);
      return;
    }
    boss.state = 'retreat';
  }
  room = state.rooms[boss.roomId];
  const geom = room ? room.geom : null;

  const factor = bossSlowFactor(state, boss);
  boss.slowFactor = factor;

  if (boss.state === 'retreat') {
    const laneX = geom ? (geom.funnel ? (boss.lane === 'L' ? LANE_L : LANE_R) : geom.laneX) : boss.x;
    const sp = BOSS.retreatSpeed * (0.55 + 0.45 * factor);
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

  const move = boss.speed * factor * dt;
  if (boss.state === 'lane') {
    boss.y += move;
    const endY = geom.funnel ? geom.joinY : geom.doorY - 26;
    if (boss.y >= endY) {
      boss.y = endY;
      boss.state = geom.funnel ? 'toDoorX' : (room.doorHp > 0 ? 'toDoor' : 'toBed');
    }
  } else if (boss.state === 'toDoorX') {
    const dir = Math.sign(geom.doorX - boss.x);
    if (dir === 0) {
      boss.state = room.doorHp > 0 ? 'toDoor' : 'toBed';
    } else {
      boss.x += dir * move;
      if ((dir > 0 && boss.x >= geom.doorX) || (dir < 0 && boss.x <= geom.doorX)) {
        boss.x = geom.doorX;
        boss.state = room.doorHp > 0 ? 'toDoor' : 'toBed';
      }
    }
  } else if (boss.state === 'toDoor') {
    const stopY = geom.doorY - 20;
    if (room.doorHp <= 0) {
      boss.state = 'toBed';
    } else if (boss.y < stopY) {
      boss.y += move;
      if (boss.y >= stopY) boss.y = stopY;
    } else {
      boss.y = stopY;
      boss.state = 'attackDoor';
    }
  } else if (boss.state === 'attackDoor') {
    if (room.doorHp <= 0) {
      boss.state = 'toBed';
    } else {
      bossHitsDoor(state, boss, room, dt);
    }
  } else if (boss.state === 'toBed') {
    const tx = geom.bedX;
    const ty = geom.bedY - 30;
    if (Math.abs(tx - boss.x) > 2) boss.x += Math.sign(tx - boss.x) * Math.min(move, Math.abs(tx - boss.x));
    if (Math.abs(ty - boss.y) > 2) boss.y += Math.sign(ty - boss.y) * Math.min(move, Math.abs(ty - boss.y));
    if (dist(boss.x, boss.y, tx, ty) <= 6) boss.state = 'attackBed';
  } else if (boss.state === 'attackBed') {
    if (room.bedHp <= 0) {
      destroyRoom(state, room, hooks);
      return;
    }
    bossHitsBed(state, boss, room, dt, hooks);
  }
}

function updateTowers(state, dt, hooks) {
  const boss = bossOf(state);
  for (const room of state.rooms) {
    if (!room.alive) continue;
    for (const slot of room.slots) {
      const tw = slot.tower;
      if (!tw || tw.type !== 'gun') continue;
      tw.cd -= dt;
      if (tw.cd > 0) continue;
      if (!boss || boss.y < -10 || boss.hp <= 0) continue;
      // 一只猎梦：谁的炮台够得到就打，隔壁房的火力也能帮忙
      if (dist(slot.x, slot.y, boss.x, boss.y) > gunRange(tw.level)) continue;
      tw.cd = gunRate(tw.level);
      tw.angle = Math.atan2(boss.y - slot.y, boss.x - slot.x);
      tw.recoil = 1;
      state.beams.push({ x1: slot.x, y1: slot.y, x2: boss.x, y2: boss.y, life: 0.12, max: 0.12 });
      applyDamage(state, boss, gunDamage(tw.level), hooks);
    }
  }
  for (const room of state.rooms) {
    for (const slot of room.slots) {
      const tw = slot.tower;
      if (tw && tw.recoil) tw.recoil = Math.max(0, tw.recoil - dt * 6);
    }
  }
}

function updateFight(state, dt, hooks) {
  if (state.phase === 'corridor') {
    updateCorridor(state, dt, hooks);
    return;
  }
  if (state.phase !== 'wave') return;
  updateBoss(state, dt, hooks);
  if (state.phase !== 'wave') return;
  updateTowers(state, dt, hooks);
}

export function updateTangping(state, dt, hooks = {}) {
  if (!state || state.phase === 'over') return;
  dt = Math.min(dt, 0.05);
  state.time += dt;
  if (state.shake > 0) state.shake = Math.max(0, state.shake - dt);
  for (const room of state.rooms) {
    if (!room.alive || !room.inBed) continue;
    room.gold += bedIncome(room.bedLevel) * dt;
    if (room.isAI && room.aiCd > 0) room.aiCd -= dt;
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

function roomPrefix(state, room) {
  return state.rooms.length > 1 ? `${room.name}：` : '';
}

export function applyTangpingAction(state, action) {
  if (!action || typeof action !== 'object') return { ok: false, message: '无效操作' };
  if (state.phase === 'over') return { ok: false, message: '本局已结束' };
  const act = action.type || action.act;
  const roomId = Number.isInteger(action.roomId) ? action.roomId : 0;
  const room = state.rooms[roomId];
  if (!room) return { ok: false, message: '房间不存在' };
  const pre = roomPrefix(state, room);
  if (!room.alive) return { ok: false, message: `${room.name}的床已经被拆了` };
  if (!room.inBed) return { ok: false, message: '先走到自己房门上床，躺下才能建造' };
  const slotId = Number(action.slotId);
  const selected = room.slots.find((s) => s.id === slotId) || null;

  if (act === 'build-gun' || act === 'build-slow') {
    if (!selected) return { ok: false, message: '请先选择建造位' };
    if (!slotInsideRoom(selected, room.geom)) return { ok: false, message: '门外不能建造，塔要放在房间里' };
    if (selected.tower) return { ok: false, message: '该位置已有建筑' };
    const type = act === 'build-gun' ? 'gun' : 'slow';
    const def = TOWER_DEFS[type];
    if (room.gold < def.cost) return { ok: false, message: `${pre}金币不足，${def.name}需要 ${def.cost} 金币` };
    room.gold -= def.cost;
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
    if (room.gold < cost) return { ok: false, message: `${pre}金币不足，升级需要 ${cost} 金币` };
    room.gold -= cost;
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
    room.gold += refund;
    addFloat(state, `拆卸${def.name} 返还 +${refund}`, selected.x, selected.y - 34, '#fbbf24');
    return { ok: true, refund };
  }
  if (act === 'upgrade-door') {
    if (room.doorLevel >= 8) return { ok: false, message: '房门已满级' };
    if (room.doorHp <= 0) return { ok: false, message: '房门已被攻破，先重装房门' };
    const cost = doorUpgradeCost(room.doorLevel);
    if (room.gold < cost) return { ok: false, message: `${pre}金币不足，升级房门需要 ${cost} 金币` };
    room.gold -= cost;
    room.doorLevel += 1;
    // 升级 = 换上一扇新门：血量直接回满（不再只补新旧上限的差额）
    room.doorHp = doorMaxHp(room.doorLevel);
    addFloat(state, `房门 Lv.${room.doorLevel} · 满血`, room.geom.doorX, room.geom.doorY - 24, '#86efac');
    return { ok: true };
  }
  if (act === 'rebuild-door') {
    if (room.doorHp > 0) return { ok: false, message: '房门还在，不需要重装' };
    const cost = doorRebuildCost(room.doorLevel);
    if (room.gold < cost) return { ok: false, message: `${pre}金币不足，重装房门需要 ${cost} 金币` };
    room.gold -= cost;
    room.doorHp = Math.round(doorMaxHp(room.doorLevel) * 0.55);
    addFloat(state, `房门重装 · ${room.doorHp}`, room.geom.doorX, room.geom.doorY - 24, '#86efac');
    return { ok: true };
  }
  if (act === 'upgrade-bed') {
    if (room.bedLevel >= 8) return { ok: false, message: '床已满级' };
    const cost = bedUpgradeCost(room.bedLevel);
    if (room.gold < cost) return { ok: false, message: `${pre}金币不足，升级床需要 ${cost} 金币` };
    room.gold -= cost;
    const oldMax = bedMaxHp(room.bedLevel);
    room.bedLevel += 1;
    room.bedHp = Math.min(bedMaxHp(room.bedLevel), room.bedHp + (bedMaxHp(room.bedLevel) - oldMax));
    addFloat(state, `床 Lv.${room.bedLevel}`, room.geom.bedX, room.geom.bedY - 52, '#86efac');
    return { ok: true };
  }
  return { ok: false, message: '无效操作' };
}

// ---------- 人机室友 ----------

function decideRoomAiAction(state, room) {
  if (!room || !room.alive) return null;
  const gold = room.gold;
  const geom = room.geom;
  const towers = room.slots.filter((s) => s.tower);
  const guns = towers.filter((s) => s.tower.type === 'gun');
  const slows = towers.filter((s) => s.tower.type === 'slow');
  const empty = room.slots.filter((s) => !s.tower);
  // 新塔优先落在自家门口那一排，先拦住进门的猛鬼
  const focus = empty.slice().sort((a, b) =>
    Math.hypot(a.x - geom.doorX, a.y - geom.doorY) - Math.hypot(b.x - geom.doorX, b.y - geom.doorY))[0];
  const gunCost = TOWER_DEFS.gun.cost;
  const slowCost = TOWER_DEFS.slow.cost;

  // 门被破了先补门，否则猛鬼直接啃床
  if (room.doorHp <= 0 && gold >= doorRebuildCost(room.doorLevel)) {
    return { type: 'rebuild-door', roomId: room.id };
  }
  if (guns.length < 2 && focus && gold >= gunCost) {
    return { type: 'build-gun', roomId: room.id, slotId: focus.id };
  }
  if (room.bedLevel < 2 && gold >= bedUpgradeCost(room.bedLevel)) {
    return { type: 'upgrade-bed', roomId: room.id };
  }
  if (guns.length < 3 && focus && gold >= gunCost) {
    return { type: 'build-gun', roomId: room.id, slotId: focus.id };
  }
  if (slows.length < 1 && empty.length && gold >= slowCost) {
    return { type: 'build-slow', roomId: room.id, slotId: focus.id };
  }
  if (room.doorHp > 0 && room.doorLevel < 8 && gold >= doorUpgradeCost(room.doorLevel)
    && room.doorHp <= doorMaxHp(room.doorLevel) * 0.7) {
    return { type: 'upgrade-door', roomId: room.id };
  }
  if (guns.length < 4 && focus && gold >= gunCost) {
    return { type: 'build-gun', roomId: room.id, slotId: focus.id };
  }
  const gunUp = guns
    .filter((s) => s.tower.level < TOWER_DEFS.gun.maxLevel && gold >= towerUpgradeCost(s.tower))
    .sort((a, b) => a.tower.level - b.tower.level);
  if (gunUp.length) return { type: 'upgrade-tower', roomId: room.id, slotId: gunUp[0].id };
  if (room.bedLevel < 5 && gold >= bedUpgradeCost(room.bedLevel)) return { type: 'upgrade-bed', roomId: room.id };
  const slowUp = slows
    .filter((s) => s.tower.level < TOWER_DEFS.slow.maxLevel && gold >= towerUpgradeCost(s.tower));
  if (slowUp.length && slowUp[0].tower.level < 3) {
    return { type: 'upgrade-tower', roomId: room.id, slotId: slowUp[0].id };
  }
  if (room.bedLevel < 8 && gold >= bedUpgradeCost(room.bedLevel)) return { type: 'upgrade-bed', roomId: room.id };
  if (room.doorLevel < 8 && room.doorHp > 0 && gold >= doorUpgradeCost(room.doorLevel)) {
    return { type: 'upgrade-door', roomId: room.id };
  }
  return null;
}

/** 给指定房间出主意（联机守夜助手与人机室友共用）。 */
export function decideTangpingAiAction(state, roomId = 0) {
  if (!state || state.phase === 'over' || state.paused) return null;
  const room = state.rooms[roomId];
  if (!room) return null;
  return decideRoomAiAction(state, room);
}

/** 驱动所有 AI 室友；每次调用最多执行一个动作，按房间冷却错峰，避免一帧全花完金币。 */
export function runTangpingAi(state) {
  if (!state || state.phase === 'over' || state.paused) return null;
  for (const room of state.rooms) {
    if (!room.isAI || !room.alive) continue;
    if (room.aiCd > 0) continue;
    const action = decideRoomAiAction(state, room);
    if (!action) {
      room.aiCd = 0.6;
      continue;
    }
    const res = applyTangpingAction(state, action);
    room.aiCd = res.ok ? 0.5 + Math.random() * 0.6 : 0.35;
    if (res.ok) return action;
  }
  return null;
}

export function rulesHtml() {
  return `<ul class="rules-list">
    <li><b>开局走廊 30 秒：</b>开局所有人都在走廊里，30 秒内用 WASD（2 号位用方向键）或直接点地板，把自己的小人走到任意一间空房的门口再往里走一步就算上床——房间自己选，谁先躺下这间房就归谁（同一间房只能躺一个人）；到 30 秒还没躺下的人，会被自动塞进自己小人当时所在的那间房。</li>
    <li><b>躺下才产币：</b>上床之后床才开始吐金币，也就是说谁先挑到房间、躺下，谁就多攒几十块——抢在别人前面躺好是实打实的优势。</li>
    <li><b>唯一的猎梦：</b>不管几间房，全场只有一只猎梦。它一间房一间房地砸门、啃床，谁的床被拆谁就出局；所有床都被拆才算失败。每回满血再下来时会换一间房下手，不会一直死盯 1 号房——谁的床都可能被砸，屏幕上方会打出这一轮的目标房。</li>
    <li><b>掉血就跑：</b>猎梦的血被打到 18% 就爬回顶部裂隙回血，回满之后更厚更凶地再下来一轮，轮次没有上限——不会再「撑过 6 夜」就结束。</li>
    <li><b>怎么赢：</b>把它打死才算全队胜利。它撤退的路上还能继续打，火力够猛就能在它爬到裂隙前把最后一截血打光。</li>
    <li><b>击退奖励：</b>每把它打退一轮，每间还在的房都会进一笔「击退奖励」，门也顺手修 12%，轮次越靠后给得越多。</li>
    <li><b>躺平产币：</b>每张床都会持续自动吐出金币，产出的金币只归这张床的主人花；升级床能同时提高产币速度和床的血量上限。</li>
    <li><b>床位归属：</b>每张床头上都有归属牌——👤 真人 / 🤖 AI + 名字 + 该房颜色；开局走廊里空床写「空床 · 可抢」，谁先躺进去就归谁。竞争模式下只显示自己那间房的金币，别人的金币数被打码，合作模式才全队公开。</li>
    <li><b>建造：</b>房间地板整块铺满方格，床固定占掉最下面一排中间的两格，其余每一格都能建塔；门外通道不能建。点击任意一格再选「炮台」或「减速塔」：炮台自动攻击射程内的猎梦，减速塔持续拖慢范围内的猎梦。</li>
    <li><b>升级 / 拆卸：</b>点击已有建筑的建造位可以升级，也可以点「拆卸」卖掉它，返还 60% 已投入金币（含升级花费）。下方按钮升级房门（换一扇更大的新门，血量直接回满）和床。门被砸破后只能「重装房门」，重装比升级贵一半、只回 55% 血——别让门破了。建筑最高 5 级，门和床最高 8 级。</li>
    <li><b>一起打：</b>猎梦站在哪间房门口，就由那间房扛；谁的炮台够得到都能开火，隔壁房的火力也能帮上忙。</li>
    <li><b>玩法：</b>线下同屏由 1~2 位真人共用一台设备（其余房间由 AI 室友补），各守一间房；人机模式里 AI 室友会自己建塔升级；联机模式由房主控制暂停、重开与难度。</li>
  </ul>`;
}
