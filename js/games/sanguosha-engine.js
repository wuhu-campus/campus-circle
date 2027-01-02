// 三国杀 · 牌堆与结算规则（纯逻辑，不碰 DOM，方便单独做冒烟测试）
//
// 标准包精简版：保留【杀 / 闪 / 桃】、常用即时锦囊、延时锦囊与装备三件套（武器 / 防具 / 坐骑），
// 花色点数按真实牌堆的方式均匀铺开，判定阶段（乐不思蜀 ♥、兵粮寸断 ♣、闪电 ♠2-9）才有意义。

export const SUITS = [
  { key: 'spade', glyph: '♠', red: false },
  { key: 'club', glyph: '♣', red: false },
  { key: 'heart', glyph: '♥', red: true },
  { key: 'diamond', glyph: '♦', red: true },
];

export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

// type: basic 基本牌 / trick 即时锦囊 / delay 延时锦囊 / equip 装备
// sub:  weapon | armor | horseAtk | horseDef
export const CARD_DEFS = [
  { name: '杀', type: 'basic', target: 'other', count: 30, text: '出牌阶段对你攻击范围内的一名角色使用，造成 1 点伤害；每回合限用一张。' },
  { name: '闪', type: 'basic', target: '', count: 15, text: '当你需要使用或打出【闪】时使用，抵消一次【杀】。' },
  { name: '桃', type: 'basic', target: 'self', count: 8, text: '出牌阶段对自己使用，回复 1 点体力；有人濒死时也可对濒死角色使用。' },

  { name: '决斗', type: 'trick', count: 3, target: 'other', text: '指定一名其他角色，双方轮流打出【杀】，先不出【杀】的一方受到 1 点伤害。' },
  { name: '过河拆桥', type: 'trick', count: 6, target: 'other', text: '弃置一名其他角色的一张牌（手牌、装备或判定区）。' },
  { name: '顺手牵羊', type: 'trick', count: 5, target: 'other', text: '获得距离 1 以内一名其他角色的一张牌。' },
  { name: '无中生有', type: 'trick', count: 4, target: 'self', text: '摸两张牌。' },
  { name: '南蛮入侵', type: 'trick', count: 3, target: 'all-others', text: '其他所有角色依次打出【杀】，否则受到 1 点伤害。' },
  { name: '万箭齐发', type: 'trick', count: 1, target: 'all-others', text: '其他所有角色依次打出【闪】，否则受到 1 点伤害。' },
  { name: '桃园结义', type: 'trick', count: 1, target: 'all', text: '所有角色各回复 1 点体力。' },
  { name: '五谷丰登', type: 'trick', count: 2, target: 'all', text: '亮出与存活人数等量的牌，每人各取一张（本工具简化为每人摸一张）。' },

  { name: '乐不思蜀', type: 'delay', count: 3, target: 'other', text: '置于目标判定区。目标回合判定阶段判定：不为 ♥ 则跳过出牌阶段。' },
  { name: '兵粮寸断', type: 'delay', count: 2, target: 'other', text: '置于目标判定区（距离 1 以内）。判定：不为 ♣ 则跳过摸牌阶段。' },
  { name: '闪电', type: 'delay', count: 2, target: 'self', text: '置于自己判定区。判定：♠2-9 则受到 3 点雷电伤害，否则移动到下家判定区。' },

  { name: '诸葛连弩', type: 'equip', sub: 'weapon', range: 1, count: 1, text: '攻击范围 1；出牌阶段你使用【杀】无次数限制。' },
  { name: '青釭剑', type: 'equip', sub: 'weapon', range: 2, count: 1, text: '攻击范围 2；你的【杀】无视目标防具。' },
  { name: '雌雄双股剑', type: 'equip', sub: 'weapon', range: 2, count: 1, text: '攻击范围 2。' },
  { name: '青龙偃月刀', type: 'equip', sub: 'weapon', range: 3, count: 1, text: '攻击范围 3。' },
  { name: '丈八蛇矛', type: 'equip', sub: 'weapon', range: 3, count: 1, text: '攻击范围 3。' },
  { name: '贯石斧', type: 'equip', sub: 'weapon', range: 3, count: 1, text: '攻击范围 3。' },
  { name: '方天画戟', type: 'equip', sub: 'weapon', range: 4, count: 1, text: '攻击范围 4。' },
  { name: '麒麟弓', type: 'equip', sub: 'weapon', range: 5, count: 1, text: '攻击范围 5。' },

  { name: '八卦阵', type: 'equip', sub: 'armor', count: 2, text: '需要使用【闪】时先判定，红色则视为打出一张【闪】。' },
  { name: '仁王盾', type: 'equip', sub: 'armor', count: 1, text: '黑色的【杀】对你无效。' },
  { name: '白银狮子', type: 'equip', sub: 'armor', count: 1, text: '你受到伤害时，伤害 -1（至少 1 点）。' },

  { name: '的卢', type: 'equip', sub: 'horseDef', count: 1, text: '防御坐骑：其他角色计算与你的距离 +1。' },
  { name: '绝影', type: 'equip', sub: 'horseDef', count: 1, text: '防御坐骑：其他角色计算与你的距离 +1。' },
  { name: '爪黄飞电', type: 'equip', sub: 'horseDef', count: 1, text: '防御坐骑：其他角色计算与你的距离 +1。' },
  { name: '赤兔', type: 'equip', sub: 'horseAtk', count: 1, text: '进攻坐骑：你计算与其他角色的距离 -1。' },
  { name: '大宛', type: 'equip', sub: 'horseAtk', count: 1, text: '进攻坐骑：你计算与其他角色的距离 -1。' },
  { name: '紫骍', type: 'equip', sub: 'horseAtk', count: 1, text: '进攻坐骑：你计算与其他角色的距离 -1。' },
];

const DEF_BY_NAME = new Map(CARD_DEFS.map((d) => [d.name, d]));

export function cardDef(name) {
  return DEF_BY_NAME.get(name) || null;
}

export function shuffle(list, rng = Math.random) {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr;
}

// 生成一副牌：花色 4 种轮流铺、点数 A~K 循环，保证判定分布接近真实牌堆
export function buildDeck(rng = Math.random) {
  const deck = [];
  let n = 0;
  CARD_DEFS.forEach((def) => {
    for (let i = 0; i < def.count; i++) {
      const suit = SUITS[n % 4];
      const rank = RANKS[n % 13];
      deck.push({
        uid: 'c' + (n + 1),
        name: def.name,
        type: def.type,
        sub: def.sub || '',
        range: def.range || 0,
        suit: suit.key,
        glyph: suit.glyph,
        red: suit.red,
        rank,
        num: (n % 13) + 1,
      });
      n++;
    }
  });
  return shuffle(deck, rng);
}

export function isRed(card) {
  return !!card && card.red === true;
}

// ---------- 距离与攻击范围 ----------

function aliveList(players) {
  return players.filter((p) => p.alive).sort((a, b) => a.seat - b.seat);
}

// 座位距离：按存活玩家围成一圈，取顺/逆两方向的较小值
export function seatDistance(players, fromIndex, toIndex) {
  const list = aliveList(players);
  const a = list.findIndex((p) => p.index === fromIndex);
  const b = list.findIndex((p) => p.index === toIndex);
  if (a < 0 || b < 0 || a === b) return 0;
  const n = list.length;
  const d = Math.abs(a - b);
  return Math.min(d, n - d);
}

// 实际距离：-1 马减、对方 +1 马加，最小 1
export function effectiveDistance(players, from, to) {
  let d = seatDistance(players, from.index, to.index);
  if (d <= 0) return 0;
  if (from.equip && from.equip.horseAtk) d -= 1;
  if (to.equip && to.equip.horseDef) d += 1;
  return Math.max(1, d);
}

export function attackRange(player) {
  const w = player && player.equip ? player.equip.weapon : null;
  return w && w.range ? w.range : 1;
}

// ---------- 判定区 ----------

export const DELAY_TYPES = {
  乐不思蜀: { skip: 'play', pass: 'heart', desc: '判定 ♥ 则失效，否则跳过出牌阶段' },
  兵粮寸断: { skip: 'draw', pass: 'club', desc: '判定 ♣ 则失效，否则跳过摸牌阶段' },
  闪电: { thunder: true, desc: '判定 ♠2-9 则受到 3 点雷电伤害，否则移动到下家判定区' },
};

export function judgeResult(card) {
  return {
    red: !!card.red,
    suit: card.suit,
    num: card.num,
    rank: card.rank,
    glyph: card.glyph,
  };
}

// 延时锦囊判定：返回 { cleared: 是否解除, skip: 跳过的阶段 | '', thunder: 是否触发闪电伤害 }
export function resolveDelay(card, judged) {
  if (card.name === '乐不思蜀') {
    return { cleared: judged.suit === 'heart', skip: judged.suit === 'heart' ? '' : 'play' };
  }
  if (card.name === '兵粮寸断') {
    return { cleared: judged.suit === 'club', skip: judged.suit === 'club' ? '' : 'draw' };
  }
  if (card.name === '闪电') {
    const hit = judged.suit === 'spade' && judged.num >= 2 && judged.num <= 9;
    return { cleared: hit, thunder: hit, skip: '' };
  }
  return { cleared: true, skip: '' };
}

// ---------- 出牌合法性 ----------

export function cardTargetKind(card) {
  const def = cardDef(card.name);
  return def ? (def.target || '') : '';
}

export function canPlayCard(card) {
  const def = cardDef(card.name);
  if (!def) return false;
  if (card.name === '闪') return false; // 闪只能响应
  return true;
}
