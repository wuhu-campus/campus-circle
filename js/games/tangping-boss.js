// 躺平发育 · 猎梦者（全局唯一的 BOSS）
// 一整局只有这一只猎梦：它从裂隙下来破门、啃床；血量掉到阈值就掉头爬回去回血，
// 回满之后带着更厚的血量再下来。轮次不设上限——只有把它打死才算赢，床被拆就算输。
import { difficultyOf } from './tangping-difficulty.js';

export const BOSS = {
  hpBase: 1000,        // 第 1 轮的血量（普通难度）
  atkBase: 10,        // 每一下拆门/啃床的伤害
  hpGrow: 1.12,       // 每回一轮，血量 ×1.12（塔的成长要能追得上，才不会永远打不死）
  atkGrow: 1.16,      // 每回一轮，爪子 ×1.16（撑到后期不补门，门一定先碎）
  speed: 66,          // 下通道的移动速度
  retreatSpeed: 96,   // 撤退回血时的爬走速度（慢爬，够火力把这截血打光）
  interval: 0.85,     // 出手间隔
  retreatAt: 0.18,    // 血量掉到 18% 就掉头回血（最后一截是留给你抢人头的）
  healRate: 0.75,     // 在裂隙每秒回多少上限血
  restTime: 1.4,      // 回到裂隙后先喘口气，再开始涨血
  pushGold: 48,       // 把它打退一轮的奖励
  pushGoldGrow: 14,   // 每多一轮，击退奖励 +14
  coopHpScale: 0.32,  // 同床每多 1 人：猎梦血量 +32%
  coopAtkScale: 0.12, // 同床每多 1 人：猎梦爪子 +12%
  roomHpScale: 0.1,   // 同屏每多 1 间房：猎梦血量 +10%
  roomAtkScale: 0.06, // 同屏每多 1 间房：猎梦爪子 +6%
};

export function bossStats({ round = 1, difficulty = 'normal', hpScale = 1, atkScale = 1 } = {}) {
  const d = difficultyOf(difficulty);
  const r = Math.max(1, Math.round(round));
  return {
    round: r,
    hp: Math.max(80, Math.round(BOSS.hpBase * BOSS.hpGrow ** (r - 1) * (d.bossHp || 1) * hpScale)),
    atk: Math.round(BOSS.atkBase * BOSS.atkGrow ** (r - 1) * (d.bossAtk || 1) * atkScale * 10) / 10,
    speed: BOSS.speed * (d.bossSpeed || 1),
    healRate: BOSS.healRate * (d.bossHeal || 1),
    interval: BOSS.interval,
  };
}

// 把它打退一轮给的金币：轮次越往后越多，撑到后期才有钱补塔
export function bossPushGold(round) {
  return Math.round(BOSS.pushGold + BOSS.pushGoldGrow * (Math.max(1, Math.round(round)) - 1));
}

// 形象分档：轮次越高越凶（0 白 → 1 青 → 2 紫 → 3 血紫）
export function bossTier(round) {
  const r = Math.max(1, Math.round(round));
  if (r >= 8) return 3;
  if (r >= 5) return 2;
  if (r >= 3) return 1;
  return 0;
}

// 同床人数 / 同屏房间数带来的额外身板
export function bossScaleFor({ crew = 1, rooms = 1 } = {}) {
  return {
    hpScale: 1 + BOSS.coopHpScale * Math.max(0, crew - 1) + BOSS.roomHpScale * Math.max(0, rooms - 1),
    atkScale: 1 + BOSS.coopAtkScale * Math.max(0, crew - 1) + BOSS.roomAtkScale * Math.max(0, rooms - 1),
  };
}
