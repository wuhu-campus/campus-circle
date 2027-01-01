// 掼蛋规则引擎：两副牌 108 张、级牌 / 逢人配万能牌、牌型判定、压牌比较与候选出牌生成

const RANK_LABEL = {
  2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
  11: 'J', 12: 'Q', 13: 'K', 14: 'A',
};
const SUITS = ['S', 'H', 'C', 'D'];

const TYPE_LABEL = {
  single: '单张', pair: '对子', triple: '三张', full_house: '三带二',
  straight: '顺子', consecutive_pairs: '连对', steel_plate: '钢板',
  bomb: '炸弹', straight_flush: '同花顺', rocket: '天王炸',
};

// 顺子序列：A2345 最小，10JQKA 最大（共 10 种）
const STRAIGHTS = [[14, 2, 3, 4, 5]];
for (let start = 2; start <= 10; start++) {
  STRAIGHTS.push([start, start + 1, start + 2, start + 3, start + 4]);
}

export function createGuandanDeck() {
  const deck = [];
  for (let copy = 0; copy < 2; copy++) {
    for (const suit of SUITS) {
      for (let rank = 2; rank <= 14; rank++) {
        deck.push({
          id: `gd-${suit}-${rank}-${copy}`,
          suit,
          rank,
          label: RANK_LABEL[rank],
          joker: 0,
          deck: copy,
        });
      }
    }
    deck.push({ id: `gd-joker-s-${copy}`, suit: '', rank: 15, label: '小王', joker: 1, deck: copy });
    deck.push({ id: `gd-joker-b-${copy}`, suit: '', rank: 16, label: '大王', joker: 2, deck: copy });
  }
  return deck;
}

export function isWildCard(card, levelRank) {
  return !card.joker && card.suit === 'H' && card.rank === levelRank;
}

export function rankPower(rank, levelRank) {
  return rank === levelRank ? 15 : rank;
}

export function cardPower(card, levelRank) {
  if (card.joker) return card.joker === 2 ? 17 : 16;
  return rankPower(card.rank, levelRank);
}

export function sortGuandanHand(hand, levelRank) {
  return hand.sort((a, b) => {
    const d = cardPower(b, levelRank) - cardPower(a, levelRank);
    if (d) return d;
    return a.suit.localeCompare(b.suit) || a.id.localeCompare(b.id);
  });
}

export function isBombInfo(info) {
  return !!info && (info.type === 'bomb' || info.type === 'straight_flush' || info.type === 'rocket');
}

export function bombTier(info) {
  if (!info) return 0;
  if (info.type === 'rocket') return 99;
  if (info.type === 'straight_flush') return 5.5;
  if (info.type === 'bomb') return info.size;
  return 0;
}

function makeInfo(type, main, size, extra = {}) {
  return { type, main, size, label: TYPE_LABEL[type], ...extra };
}

function infoPriority(info) {
  if (!info) return -1;
  if (info.type === 'rocket') return 1e6;
  if (info.type === 'straight_flush') return 1e5 + info.main;
  if (info.type === 'bomb') return 1e4 + info.size * 100 + info.main;
  const base = {
    full_house: 1000, steel_plate: 900, consecutive_pairs: 800,
    straight: 700, triple: 300, pair: 200, single: 100,
  }[info.type] || 0;
  return base + info.main;
}

function evaluateCounts(counts, total, levelRank) {
  const entries = [];
  for (let i = 0; i < 13; i++) {
    if (counts[i] > 0) entries.push({ rank: i + 2, count: counts[i] });
  }
  if (total === 2) {
    if (entries.length === 1 && entries[0].count === 2) {
      return makeInfo('pair', rankPower(entries[0].rank, levelRank), 2);
    }
    return null;
  }
  if (total === 3) {
    if (entries.length === 1 && entries[0].count === 3) {
      return makeInfo('triple', rankPower(entries[0].rank, levelRank), 3);
    }
    return null;
  }
  if (total >= 4) {
    if (entries.length === 1 && entries[0].count === total) {
      return makeInfo('bomb', rankPower(entries[0].rank, levelRank), total);
    }
    if (total === 5 && entries.length === 2) {
      const triple = entries.find((e) => e.count === 3);
      const pair = entries.find((e) => e.count === 2);
      if (triple && pair) return makeInfo('full_house', rankPower(triple.rank, levelRank), 5);
    }
    if (total === 6 && entries.length === 3 && entries.every((e) => e.count === 2)) {
      if (entries[1].rank === entries[0].rank + 1 && entries[2].rank === entries[1].rank + 1) {
        return makeInfo('consecutive_pairs', entries[2].rank, 6);
      }
    }
    if (total === 6 && entries.length === 2 && entries.every((e) => e.count === 3)) {
      if (entries[1].rank === entries[0].rank + 1) {
        return makeInfo('steel_plate', entries[1].rank, 6);
      }
    }
  }
  return null;
}

// 判定一组牌的牌型；若多种解释并存，采用最强的合法解释（例如 3 张 + 2 张万能牌视为 5 张炸弹）
export function evaluateGuandan(cards, levelRank) {
  if (!Array.isArray(cards)) return null;
  const n = cards.length;
  if (n < 1 || n > 10) return null;
  const wilds = [];
  const jokers = [];
  for (const c of cards) {
    if (c.joker) jokers.push(c);
    else if (isWildCard(c, levelRank)) wilds.push(c);
  }
  const wildCount = wilds.length;

  if (n === 1) {
    const c = cards[0];
    if (c.joker) return makeInfo('single', c.joker === 2 ? 17 : 16, 1);
    return makeInfo('single', rankPower(c.rank, levelRank), 1);
  }

  if (n === 4 && jokers.length === 4) {
    return makeInfo('rocket', 99, 4);
  }
  if (jokers.length) {
    if (n === 2 && jokers.length === 2 && jokers[0].joker === jokers[1].joker) {
      return makeInfo('pair', jokers[0].joker === 2 ? 17 : 16, 2);
    }
    return null;
  }

  let best = null;
  const consider = (info) => {
    if (info && infoPriority(info) > infoPriority(best)) best = info;
  };

  // 顺子 / 同花顺（恰好 5 张）
  if (n === 5) {
    const natural = cards.filter((c) => !isWildCard(c, levelRank));
    const seenRanks = new Set();
    let dup = false;
    for (const c of natural) {
      if (seenRanks.has(c.rank)) dup = true;
      seenRanks.add(c.rank);
    }
    if (!dup) {
      const sameSuit = natural.length > 0 && natural.every((c) => c.suit === natural[0].suit);
      for (let idx = 0; idx < STRAIGHTS.length; idx++) {
        const seq = STRAIGHTS[idx];
        const seqSet = new Set(seq);
        let ok = true;
        for (const r of seenRanks) {
          if (!seqSet.has(r)) { ok = false; break; }
        }
        if (!ok) continue;
        const missing = 5 - natural.length;
        if (missing !== wildCount) continue;
        const high = idx === 0 ? 5 : idx + 5;
        if (sameSuit) {
          consider(makeInfo('straight_flush', high, 5, { seqIndex: idx }));
        } else {
          consider(makeInfo('straight', high, 5, { seqIndex: idx }));
        }
      }
    }
  }

  // 点数组合类牌型：枚举万能牌可能代表的点数
  const naturalCounts = new Array(13).fill(0);
  for (const c of cards) {
    if (isWildCard(c, levelRank)) continue;
    naturalCounts[c.rank - 2] += 1;
  }
  const testCounts = (counts) => {
    consider(evaluateCounts(counts, n, levelRank));
  };
  if (wildCount === 0) {
    testCounts(naturalCounts);
  } else if (wildCount === 1) {
    for (let r = 0; r < 13; r++) {
      const counts = naturalCounts.slice();
      counts[r] += 1;
      testCounts(counts);
    }
  } else if (wildCount === 2) {
    for (let r1 = 0; r1 < 13; r1++) {
      for (let r2 = r1; r2 < 13; r2++) {
        const counts = naturalCounts.slice();
        counts[r1] += 1;
        counts[r2] += 1;
        testCounts(counts);
      }
    }
  }
  return best;
}

export function canBeatGuandan(next, prev) {
  if (!next) return false;
  if (!prev) return true;
  if (next.type === 'rocket') return prev.type !== 'rocket';
  if (prev.type === 'rocket') return false;
  const nb = isBombInfo(next);
  const pb = isBombInfo(prev);
  if (nb || pb) {
    if (!nb) return false;
    if (!pb) return true;
    const nt = bombTier(next);
    const pt = bombTier(prev);
    if (nt !== pt) return nt > pt;
    if (next.type === 'straight_flush') return next.seqIndex > prev.seqIndex;
    if (next.type === 'bomb') return next.main > prev.main;
    return false;
  }
  if (next.type !== prev.type) return false;
  return next.main > prev.main;
}

function cardsKey(cards) {
  return cards.map((c) => c.id).sort().join('|');
}

function cardKeySet(cards) {
  return new Set(cards.map((c) => c.id));
}

// 生成手牌中所有主要合法牌型，供 AI 决策与提示使用
export function generateGuandanCandidates(hand, levelRank) {
  const out = [];
  const seen = new Set();
  const add = (cards) => {
    if (!cards || !cards.length) return;
    const ids = new Set();
    for (const c of cards) {
      if (ids.has(c.id)) return;
      ids.add(c.id);
    }
    const info = evaluateGuandan(cards, levelRank);
    if (!info) return;
    const key = cardsKey(cards);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ cards, info });
  };

  const wilds = hand.filter((c) => isWildCard(c, levelRank));
  const smallJokers = hand.filter((c) => c.joker === 1);
  const bigJokers = hand.filter((c) => c.joker === 2);
  const byRank = new Map();
  for (let r = 2; r <= 14; r++) byRank.set(r, []);
  for (const c of hand) {
    if (c.joker || isWildCard(c, levelRank)) continue;
    byRank.get(c.rank).push(c);
  }
  for (const arr of byRank.values()) arr.sort((a, b) => a.suit.localeCompare(b.suit) || a.id.localeCompare(b.id));
  const ranks = [];
  for (let r = 2; r <= 14; r++) ranks.push(r);
  const countOf = (r) => byRank.get(r).length;
  const wildSlice = (n) => wilds.slice(0, n);
  const rankCards = (r, n) => byRank.get(r).slice(0, n);

  // 单张
  for (const r of ranks) {
    const cnt = countOf(r);
    if (cnt > 0 && cnt < 4) add([byRank.get(r)[0]]);
  }
  if (wilds.length) add([wilds[0]]);
  if (smallJokers.length) add([smallJokers[0]]);
  if (bigJokers.length) add([bigJokers[0]]);

  // 对子
  for (const r of ranks) {
    const cnt = countOf(r);
    if (cnt === 2 || cnt === 3) add(rankCards(r, 2));
    if (cnt === 1 && wilds.length >= 1) add([byRank.get(r)[0], wilds[0]]);
  }
  if (wilds.length >= 2) add(wildSlice(2));
  if (smallJokers.length >= 2) add(smallJokers.slice(0, 2));
  if (bigJokers.length >= 2) add(bigJokers.slice(0, 2));

  // 三张
  for (const r of ranks) {
    const cnt = countOf(r);
    if (cnt === 3) add(rankCards(r, 3));
    if (cnt === 2 && wilds.length >= 1) add([...rankCards(r, 2), wilds[0]]);
    if (cnt === 1 && wilds.length >= 2) add([byRank.get(r)[0], ...wildSlice(2)]);
  }

  // 炸弹与四大天王
  for (const r of ranks) {
    const cnt = countOf(r);
    if (cnt >= 4) add(rankCards(r, cnt));
    if (cnt === 3 && wilds.length >= 1) {
      add([...rankCards(r, 3), wilds[0]]);
      if (wilds.length >= 2) add([...rankCards(r, 3), ...wildSlice(2)]);
    }
    if (cnt === 2 && wilds.length >= 2) add([...rankCards(r, 2), ...wildSlice(2)]);
  }
  if (smallJokers.length >= 2 && bigJokers.length >= 2) {
    add([...smallJokers.slice(0, 2), ...bigJokers.slice(0, 2)]);
  }

  // 三带二
  const tripleOptions = [];
  for (const r of ranks) {
    const cnt = countOf(r);
    if (cnt === 3) tripleOptions.push({ cards: rankCards(r, 3), rank: r, wildUsed: 0 });
    else if (cnt === 2 && wilds.length >= 1) tripleOptions.push({ cards: [...rankCards(r, 2), wilds[0]], rank: r, wildUsed: 1 });
    else if (cnt === 1 && wilds.length >= 2) tripleOptions.push({ cards: [byRank.get(r)[0], ...wildSlice(2)], rank: r, wildUsed: 2 });
  }
  for (const t of tripleOptions) {
    const usedIds = cardKeySet(t.cards);
    const remainingWilds = wilds.filter((c) => !usedIds.has(c.id));
    let pair = null;
    // 优先用自然对子
    for (const r of ranks) {
      if (r === t.rank) continue;
      const avail = byRank.get(r).filter((c) => !usedIds.has(c.id));
      if (avail.length >= 2 && avail.length < 4) { pair = avail.slice(0, 2); break; }
    }
    if (!pair) {
      for (const r of ranks) {
        if (r === t.rank) continue;
        const avail = byRank.get(r).filter((c) => !usedIds.has(c.id));
        if (avail.length >= 1 && remainingWilds.length >= 1) { pair = [avail[0], remainingWilds[0]]; break; }
      }
    }
    if (!pair && remainingWilds.length >= 2) pair = remainingWilds.slice(0, 2);
    if (pair) add([...t.cards, ...pair]);
  }

  // 顺子与同花顺
  const suitList = ['S', 'H', 'C', 'D'];
  for (const seq of STRAIGHTS) {
    // 普通顺子
    const picked = [];
    let missing = 0;
    for (const r of seq) {
      const arr = byRank.get(r);
      if (arr.length) picked.push(arr[0]);
      else missing += 1;
    }
    if (missing <= wilds.length) add([...picked, ...wildSlice(missing)]);
    // 同花顺
    for (const suit of suitList) {
      const flushPicked = [];
      let flushMissing = 0;
      for (const r of seq) {
        const arr = byRank.get(r);
        const card = arr.find((c) => c.suit === suit);
        if (card) flushPicked.push(card);
        else flushMissing += 1;
      }
      if (flushMissing <= wilds.length) add([...flushPicked, ...wildSlice(flushMissing)]);
    }
  }

  // 连对（三连对）
  for (let start = 2; start <= 12; start++) {
    const picked = [];
    let missing = 0;
    for (let r = start; r <= start + 2; r++) {
      const avail = byRank.get(r);
      const take = avail.slice(0, 2);
      picked.push(...take);
      missing += 2 - take.length;
    }
    if (missing <= wilds.length) add([...picked, ...wildSlice(missing)]);
  }

  // 钢板（两个连续三张）
  for (let start = 2; start <= 13; start++) {
    const picked = [];
    let missing = 0;
    for (let r = start; r <= start + 1; r++) {
      const avail = byRank.get(r);
      const take = avail.slice(0, 3);
      picked.push(...take);
      missing += 3 - take.length;
    }
    if (missing <= wilds.length) add([...picked, ...wildSlice(missing)]);
  }

  return out;
}

function analyzeCandidate(candidate, hand, levelRank) {
  const origin = new Map();
  for (const c of hand) {
    if (c.joker || isWildCard(c, levelRank)) continue;
    origin.set(c.rank, (origin.get(c.rank) || 0) + 1);
  }
  const used = new Map();
  let wildUsed = 0;
  for (const c of candidate.cards) {
    if (isWildCard(c, levelRank)) wildUsed += 1;
    else if (!c.joker) used.set(c.rank, (used.get(c.rank) || 0) + 1);
  }
  let breaksBomb = false;
  for (const [r, n] of used) {
    if ((origin.get(r) || 0) >= 4 && n < origin.get(r)) { breaksBomb = true; break; }
  }
  return { wildUsed, breaksBomb };
}

function leadScore(candidate, hand, levelRank) {
  if (candidate.cards.length === hand.length) return -1000000;
  const info = candidate.info;
  const { wildUsed, breaksBomb } = analyzeCandidate(candidate, hand, levelRank);
  let score = info.main * 1.05 - candidate.cards.length * 2.9 + wildUsed * 14;
  if (breaksBomb) score += 160;
  if (info.type === 'bomb') score += 650 + info.size * 20 + info.main;
  if (info.type === 'straight_flush') score += 760;
  if (info.type === 'rocket') score += 950;
  if (info.type === 'single' && info.main >= 16) score += 70;
  return score;
}

function beatScore(candidate, hand, levelRank) {
  const info = candidate.info;
  const { wildUsed, breaksBomb } = analyzeCandidate(candidate, hand, levelRank);
  let score = info.main + wildUsed * 6 + (breaksBomb ? 80 : 0);
  if (info.type === 'bomb') score += 500 + info.size * 12 + info.main;
  if (info.type === 'straight_flush') score += 560 + info.seqIndex;
  if (info.type === 'rocket') score += 950;
  score += candidate.cards.reduce((s, c) => s + (c.joker ? 15 : c.rank), 0) * 0.001;
  return score;
}

/** 出完这手后大致还要出几手（按不同点数粗算），困难档用它留手数。 */
function groupsAfter(candidate, hand) {
  const used = new Map();
  for (const c of candidate.cards) used.set(c.id, (used.get(c.id) || 0) + 1);
  const ranks = new Set();
  for (const c of hand) {
    if (used.get(c.id)) { used.set(c.id, used.get(c.id) - 1); continue; }
    ranks.add(c.joker ? 'J' + c.rank : c.rank);
  }
  return ranks.size;
}

/**
 * AI 选牌。
 * @param {object[]} hand
 * @param {number} levelRank
 * @param {{info:object,cards:object[]}|null} lastPlay
 * @param {{candidates?:object[], isTeammate?:boolean, danger?:boolean, level?:'easy'|'normal'|'hard'}} opts
 */
export function chooseGuandanMove(hand, levelRank, lastPlay, opts = {}) {
  const candidates = opts.candidates || generateGuandanCandidates(hand, levelRank);
  if (!candidates.length) return null;
  const level = opts.level || 'normal';

  // 简单：随手接牌，不刻意配合，也不轻易拆炸弹
  if (level === 'easy') {
    if (!lastPlay) {
      const low = [...candidates]
        .sort((a, b) => leadScore(a, hand, levelRank) - leadScore(b, hand, levelRank))
        .slice(0, 3);
      return low[Math.floor(Math.random() * low.length)];
    }
    if (opts.isTeammate) return null;
    const beats = candidates.filter((c) => canBeatGuandan(c.info, lastPlay.info) && !isBombInfo(c.info));
    if (!beats.length) return null;
    if (Math.random() < 0.25) return null; // 随手就过
    const low = [...beats]
      .sort((a, b) => beatScore(a, hand, levelRank) - beatScore(b, hand, levelRank))
      .slice(0, 3);
    return low[Math.floor(Math.random() * low.length)];
  }

  // 困难：先看能不能一把走完，领出时留手数，对手快走完时连炸弹也压
  if (level === 'hard') {
    const finish = lastPlay
      ? candidates.find((c) => c.cards.length === hand.length && canBeatGuandan(c.info, lastPlay.info))
      : candidates.find((c) => c.cards.length === hand.length);
    if (finish) return finish;
    if (lastPlay && opts.isTeammate) return null;
    if (!lastPlay) {
      let pool = opts.danger ? [...candidates] : candidates.filter((c) => !isBombInfo(c.info));
      if (!pool.length) pool = [...candidates];
      return [...pool].sort((a, b) => groupsAfter(a, hand) - groupsAfter(b, hand)
        || leadScore(a, hand, levelRank) - leadScore(b, hand, levelRank))[0];
    }
    const beats = candidates.filter((c) => canBeatGuandan(c.info, lastPlay.info));
    if (!beats.length) return null;
    const nonBomb = beats.filter((c) => !isBombInfo(c.info));
    const pool = opts.danger || !nonBomb.length ? beats : nonBomb;
    return [...pool].sort((a, b) => beatScore(a, hand, levelRank) - beatScore(b, hand, levelRank))[0];
  }

  if (!lastPlay) {
    return [...candidates].sort((a, b) => leadScore(a, hand, levelRank) - leadScore(b, hand, levelRank))[0];
  }
  const beats = candidates.filter((c) => canBeatGuandan(c.info, lastPlay.info));
  if (!beats.length) return null;
  const finish = beats.find((c) => c.cards.length === hand.length);
  if (finish) return finish;
  if (opts.isTeammate) return null;
  const nonBomb = beats.filter((c) => !isBombInfo(c.info));
  if (nonBomb.length) {
    return [...nonBomb].sort((a, b) => beatScore(a, hand, levelRank) - beatScore(b, hand, levelRank))[0];
  }
  if (!opts.danger) return null;
  return [...beats].sort((a, b) => beatScore(a, hand, levelRank) - beatScore(b, hand, levelRank))[0];
}
