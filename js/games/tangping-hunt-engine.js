// 躺平发育 · 猎梦模式引擎
// 玩家亲自扮演「猎梦者」：不再自动涌鬼，而是操控一个猎梦者去拆别人的床。
// 守方（真人或 AI 宿舍）照常吃床的产币、建炮台、升级房门与床，用炮台打猎梦者。
// 两种玩法共用这套引擎：
//   - 单人反向塔防：你当猎梦者，对面是 1~3 间 AI 宿舍
//   - 同屏非对称：1 位真人当猎梦者，其余真人/AI 守床
import {
  W, H, MAX_ROOMS, TOTAL_NIGHTS,
  doorMaxHp, bedMaxHp, bedIncome, gunDamage, gunRange, gunRate, slowRange, slowFactor,
  roomGeometry, newState, addFloat, dist,
  applyTangpingAction, decideTangpingAiAction,
} from './tangping-rooms-engine.js';

export { W, H, roomGeometry };

export const HUNT = {
  maxHp: 820,
  atk: 24,
  atkInterval: 0.55,
  atkRange: 40,
  speed: 108,
  lives: 3,
  respawn: 5,
  prep: 10,
  nightSeconds: 40,
  towerDamageScale: 0.40,
  energyPerSecond: 1.1,
  energyDoor: 18,
  energyBed: 140,
};

export const HUNT_UPGRADES = [
  {
    id: 'hp', name: '梦体', emoji: '💜', baseCost: 70,
    desc: '+160 血量上限并回满 160 血',
  },
  {
    id: 'atk', name: '梦爪', emoji: '🪓', baseCost: 60,
    desc: '+9 每次伤害',
  },
  {
    id: 'spd', name: '梦步', emoji: '🌪️', baseCost: 50,
    desc: '+14 移动速度',
  },
];

export function huntUpgradeCost(hunter, id) {
  const def = HUNT_UPGRADES.find((u) => u.id === id);
  if (!def) return Infinity;
  const bought = (hunter.upgrades && hunter.upgrades[id]) || 0;
  return Math.round(def.baseCost * (1 + 0.32 * bought));
}

export function newHunter(variant = 'solo') {
  return {
    variant,
    x: W / 2,
    y: 120,
    hp: HUNT.maxHp,
    maxHp: HUNT.maxHp,
    atk: HUNT.atk,
    speed: HUNT.speed,
    atkCd: 0,
    tx: W / 2,
    ty: 120,
    alive: true,
    deadTimer: 0,
    lives: HUNT.lives,
    level: 1,
    energy: 40,
    energyTotal: 0,
    upgrades: { hp: 0, atk: 0, spd: 0 },
    kills: 0,
    doorsBroken: 0,
    bedsBroken: 0,
    moving: false,
    facing: 1,
    slow: 1,
  };
}

/**
 * 开一局猎梦模式。
 * @param {object} opts
 * @param {Array<{name?:string,color?:string,ai?:boolean}>} opts.defenders 守床宿舍（1~4 间）
 * @param {string} [opts.variant] solo | pvp
 */
export function newHuntState(opts = {}) {
  const defenders = (Array.isArray(opts.defenders) && opts.defenders.length)
    ? opts.defenders.slice(0, MAX_ROOMS)
    : [{ name: 'AI宿舍1', ai: true }];
  const base = newState({
    players: defenders,
    mode: opts.variant === 'pvp' ? 'local' : 'bots',
    difficulty: opts.difficulty,
  });
  const state = {
    ...base,
    game: 'hunt',
    variant: opts.variant === 'pvp' ? 'pvp' : 'solo',
    phase: 'prep',
    outcome: null,
    prep: HUNT.prep,
    night: 1,
    elapsed: 0,
    timeLeft: HUNT.nightSeconds * TOTAL_NIGHTS,
    ghosts: [],
    beams: [],
    floatTexts: [],
    hunter: newHunter(opts.variant === 'pvp' ? 'pvp' : 'solo'),
    decks: { broken: 0 },
    totalRooms: base.rooms.length,
    shake: 0,
    paused: false,
  };
  state.huntIncomeScale = 1.55;
  for (const room of state.rooms) { room.gold = 170; }
  state.hunter.x = W / 2;
  state.hunter.y = 96;
  state.hunter.tx = state.hunter.x;
  state.hunter.ty = state.hunter.y;
  return state;
}

function nearestTarget(room) {
  const geom = room.geom;
  if (room.doorHp > 0) return { x: geom.doorX, y: geom.doorY - 6, kind: 'door' };
  return { x: geom.bedX, y: geom.bedY - 34, kind: 'bed' };
}

function aliveRooms(state) {
  return state.rooms.filter((r) => r.alive);
}

function moveHunter(state, dt, input) {
  const hunter = state.hunter;
  let mx = 0;
  let my = 0;
  if (input) {
    mx = Number(input.x) || 0;
    my = Number(input.y) || 0;
  }
  if (!mx && !my) {
    const dx = hunter.tx - hunter.x;
    const dy = hunter.ty - hunter.y;
    const d = Math.hypot(dx, dy);
    if (d > 3) {
      mx = dx / d;
      my = dy / d;
    }
  } else {
    const len = Math.hypot(mx, my) || 1;
    mx /= len;
    my /= len;
    // 键盘操作时同步一下目标点，避免松手后又跑回旧目标
    hunter.tx = hunter.x;
    hunter.ty = hunter.y;
  }
  const speed = hunter.speed * hunter.slow;
  hunter.moving = !!(mx || my);
  hunter.x = Math.max(28, Math.min(W - 28, hunter.x + mx * speed * dt));
  hunter.y = Math.max(56, Math.min(H - 20, hunter.y + my * speed * dt));
  if (mx) hunter.facing = mx >= 0 ? 1 : -1;
}

function towerFire(state, dt) {
  const hunter = state.hunter;
  const beams = state.beams || (state.beams = []);
  let slow = 1;
  for (const room of state.rooms) {
    if (!room.alive) continue;
    for (const slot of room.slots) {
      const tw = slot.tower;
      if (!tw) continue;
      if (tw.type === 'gun') {
        const range = gunRange(tw.level);
        const cd = tw.cd || 0;
        const inRange = dist(slot.x, slot.y, hunter.x, hunter.y) <= range;
        tw.cd = Math.max(0, cd - dt);
        if (inRange && tw.cd <= 0 && hunter.alive) {
          tw.cd = gunRate(tw.level);
          tw.recoil = 0.85;
          tw.angle = Math.atan2(hunter.y - slot.y, hunter.x - slot.x);
          const dmg = Math.max(1, Math.round(gunDamage(tw.level) * HUNT.towerDamageScale));
          hurtHunter(state, dmg);
          beams.push({
            x1: slot.x + Math.cos(tw.angle) * 18,
            y1: slot.y + Math.sin(tw.angle) * 18,
            x2: hunter.x,
            y2: hunter.y,
            life: 0.14, max: 0.14,
          });
        }
      } else {
        if (dist(slot.x, slot.y, hunter.x, hunter.y) <= slowRange(tw.level)) {
          slow = Math.min(slow, slowFactor(tw.level));
        }
      }
    }
  }
  hunter.slow = slow;
}

function hurtHunter(state, dmg) {
  const hunter = state.hunter;
  if (!hunter.alive) return;
  hunter.hp -= dmg;
  if (hunter.hp <= 0) {
    hunter.hp = 0;
    hunter.alive = false;
    hunter.deadTimer = HUNT.respawn;
    hunter.lives -= 1;
    hunter.slow = 1;
    addFloat(state, '猎梦者被打散了', hunter.x, hunter.y - 20, '#f87171');
    if (hunter.lives <= 0) {
      state.phase = 'over';
      state.outcome = 'lose';
    }
  }
}

function hunterAttack(state, dt) {
  const hunter = state.hunter;
  if (!hunter.alive) return;
  hunter.atkCd = Math.max(0, hunter.atkCd - dt);
  let best = null;
  let bestD = Infinity;
  for (const room of state.rooms) {
    if (!room.alive) continue;
    const t = nearestTarget(room);
    const d = dist(hunter.x, hunter.y, t.x, t.y);
    if (d < bestD) { bestD = d; best = { room, t, d }; }
  }
  if (!best) return;
  if (bestD > HUNT.atkRange) return;
  hunter.facing = best.t.x >= hunter.x ? 1 : -1;
  if (hunter.atkCd > 0) return;
  hunter.atkCd = HUNT.atkInterval;
  const room = best.room;
  if (best.t.kind === 'door') {
    room.doorHp -= hunter.atk;
    addFloat(state, `-${hunter.atk}`, best.t.x, best.t.y - 14, '#fca5a5');
    if (room.doorHp <= 0) {
      room.doorHp = 0;
      hunter.doorsBroken += 1;
      hunter.energy += HUNT.energyDoor;
      addFloat(state, '房门被撕裂！', best.t.x, best.t.y - 30, '#fbbf24');
      state.shake = Math.min(1, (state.shake || 0) + 0.5);
    }
  } else {
    room.bedHp -= hunter.atk;
    addFloat(state, `-${hunter.atk}`, best.t.x, best.t.y - 14, '#f87171');
    if (room.bedHp <= 0) {
      room.bedHp = 0;
      room.alive = false;
      hunter.bedsBroken += 1;
      hunter.kills += 1;
      hunter.energy += HUNT.energyBed;
      state.decks.broken += 1;
      addFloat(state, `${room.name}的床被拆了`, room.geom.bedX, room.geom.bedY - 60, '#fbbf24');
      state.shake = Math.min(1, (state.shake || 0) + 0.8);
      if (aliveRooms(state).length === 0) {
        state.phase = 'over';
        state.outcome = 'win';
      }
    }
  }
}

function roomUpkeep(state, dt) {
  for (const room of state.rooms) {
    if (!room.alive) continue;
    room.gold += bedIncome(room.bedLevel) * (state.huntIncomeScale || 1) * dt;
  }
}

function aiDefenders(state, dt) {
  for (const room of state.rooms) {
    if (!room.alive || !room.isAI) continue;
    room.aiCd = Math.max(0, (room.aiCd || 0) - dt);
    if (room.aiCd > 0) continue;
    const action = decideRoomAi(state, room);
    if (action) {
      applyRoomAction(state, action);
      room.aiCd = 0.9 + Math.random() * 0.8;
    } else {
      room.aiCd = 0.7;
    }
  }
}

function decideRoomAi(state, room) {
  return decideTangpingAiAction(state, room.id);
}

export function applyRoomAction(state, action) {
  return applyTangpingAction(state, action);
}

/** 主循环：输入 = { x, y } 归一化方向（键盘），鼠标点击则用 hunter.tx/ty */
export function updateHunt(state, dt, input) {
  if (!state || state.phase === 'over' || state.paused) return;
  dt = Math.min(dt, 0.05);
  state.time += dt;
  state.elapsed += dt;
  if (state.shake > 0) state.shake = Math.max(0, state.shake - dt);

  if (state.phase === 'prep') {
    state.prep -= dt;
    roomUpkeep(state, dt);
    aiDefenders(state, dt);
    if (state.prep <= 0) {
      state.prep = 0;
      state.phase = 'wave';
    }
    return;
  }

  state.timeLeft = Math.max(0, state.timeLeft - dt);
  state.night = Math.min(TOTAL_NIGHTS, Math.floor((HUNT.nightSeconds * TOTAL_NIGHTS - state.timeLeft) / HUNT.nightSeconds) + 1);

  roomUpkeep(state, dt);
  aiDefenders(state, dt);

  const hunter = state.hunter;
  hunter.energy += HUNT.energyPerSecond * dt;

  if (!hunter.alive) {
    hunter.deadTimer = Math.max(0, hunter.deadTimer - dt);
    if (hunter.deadTimer <= 0 && hunter.lives > 0) {
      hunter.alive = true;
      hunter.hp = Math.round(hunter.maxHp * 0.62);
      hunter.x = W / 2;
      hunter.y = 96;
      hunter.tx = hunter.x;
      hunter.ty = hunter.y;
      addFloat(state, '猎梦者又凝回来了', hunter.x, hunter.y - 16, '#c4b5fd');
    }
  } else {
    moveHunter(state, dt, input);
    hunterAttack(state, dt);
  }

  towerFire(state, dt);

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

  if (state.timeLeft <= 0 && state.phase !== 'over') {
    state.phase = 'over';
    state.outcome = 'lose';
  }
}

export function applyHuntUpgrade(state, id) {
  if (!state || state.phase === 'over') return { ok: false, message: '本局已结束' };
  const hunter = state.hunter;
  const cost = huntUpgradeCost(hunter, id);
  if (hunter.energy < cost) return { ok: false, message: `梦力不足，需要 ${cost}` };
  hunter.energy -= cost;
  hunter.upgrades[id] = (hunter.upgrades[id] || 0) + 1;
  hunter.level += 1;
  if (id === 'hp') {
    hunter.maxHp += 160;
    hunter.hp = Math.min(hunter.maxHp, hunter.hp + 160);
  } else if (id === 'atk') {
    hunter.atk += 9;
  } else if (id === 'spd') {
    hunter.speed += 14;
  }
  addFloat(state, `猎梦者强化 · Lv.${hunter.level}`, hunter.x, hunter.y - 30, '#c4b5fd');
  return { ok: true };
}

export function huntSummary(state) {
  const h = state.hunter;
  return {
    bedsBroken: h.bedsBroken,
    doorsBroken: h.doorsBroken,
    totalRooms: state.totalRooms,
    lives: h.lives,
    level: h.level,
  };
}
