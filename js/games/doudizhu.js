// 斗地主：54 张牌，1 名玩家 + 2 名 AI，叫地主、完整牌型校验、提示与结算

import { icon, escapeHtml, toast } from '../ui.js';
import { gamesTop, rulesDetails, shuffle, seatAvatarHtml } from './common.js';
import { aiLevelRowHtml, bindAiLevelRow, readAiLevel, findAiLevel } from './ai-difficulty.js';
import { cardHtml, cardBackHtml, enableCardDragSelect, fitHandSpacing } from './cards.js';
import { state as appState } from '../context.js';

const RANK_LABEL = {
  3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
  11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2',
};
const SUITS = ['S', 'H', 'C', 'D'];
const NAMES = ['你', '左家 AI·小满', '右家 AI·阿澈'];
const SHORT_NAMES = ['你', '左家', '右家'];

export function isBombInfo(info) {
  return info && (info.type === 'bomb' || info.type === 'rocket');
}

export function createDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (let rank = 3; rank <= 15; rank++) {
      deck.push({ id: `ddz-${suit}-${rank}`, suit, rank, label: RANK_LABEL[rank], joker: 0 });
    }
  }
  deck.push({ id: 'ddz-joker-1', suit: '', rank: 16, label: '小王', joker: 1 });
  deck.push({ id: 'ddz-joker-2', suit: '', rank: 17, label: '大王', joker: 2 });
  return deck;
}

export function sortHand(hand) {
  return hand.sort((a, b) => b.rank - a.rank || a.suit.localeCompare(b.suit));
}

function cardName(card) {
  if (card.joker) return card.joker === 2 ? '大王' : '小王';
  return card.label;
}

export function patternLabel(type, extra = '') {
  const map = {
    single: '单张', pair: '对子', triple: '三张', triple_single: '三带一',
    triple_pair: '三带二', straight: '顺子', straight_pairs: '连对',
    airplane: '飞机', airplane_single: '飞机带单', airplane_pairs: '飞机带对',
    four_two_single: '四带二', four_two_pairs: '四带两对', bomb: '炸弹', rocket: '王炸',
  };
  return map[type] || type;
}

// 解析牌型；大小王分别为 16、17，2 为 15，其余按牌面点数
export function parsePattern(cards) {
  const n = cards.length;
  if (!n) return null;
  const counts = new Map();
  for (const c of cards) counts.set(c.rank, (counts.get(c.rank) || 0) + 1);
  const groups = Array.from(counts.entries()).sort((a, b) => a[0] - b[0]);
  const ranks = groups.map((g) => g[0]);
  const info = (type, main, extra = {}) => ({
    type, main, count: n, label: patternLabel(type), ...extra,
  });

  if (n === 1) return info('single', ranks[0]);
  if (n === 2) {
    if (counts.has(16) && counts.has(17)) return info('rocket', 100, { count: 2 });
    if (groups.length === 1) return info('pair', ranks[0]);
    return null;
  }
  if (n === 3) return groups.length === 1 ? info('triple', ranks[0]) : null;
  if (n === 4) {
    if (groups.length === 1) return info('bomb', ranks[0]);
    const triple = groups.find((g) => g[1] === 3);
    if (triple) return info('triple_single', triple[0]);
    return null;
  }
  if (n === 5) {
    const triple = groups.find((g) => g[1] === 3);
    const pair = groups.find((g) => g[1] === 2);
    if (triple && pair && groups.length === 2) return info('triple_pair', triple[0]);
    if (groups.every((g) => g[1] === 1) && ranks[ranks.length - 1] <= 14) {
      let ok = true;
      for (let i = 1; i < ranks.length; i++) if (ranks[i] !== ranks[i - 1] + 1) ok = false;
      if (ok) return info('straight', ranks[ranks.length - 1], { seqLen: n });
    }
    return null;
  }

  // 顺子（至少 5 张，不含 2 与王）
  if (n >= 5 && groups.every((g) => g[1] === 1) && ranks[ranks.length - 1] <= 14) {
    let ok = true;
    for (let i = 1; i < ranks.length; i++) if (ranks[i] !== ranks[i - 1] + 1) ok = false;
    if (ok) return info('straight', ranks[ranks.length - 1], { seqLen: n });
  }
  // 连对（至少 3 对）
  if (n >= 6 && n % 2 === 0 && groups.every((g) => g[1] === 2) && ranks[ranks.length - 1] <= 14) {
    let ok = true;
    for (let i = 1; i < ranks.length; i++) if (ranks[i] !== ranks[i - 1] + 1) ok = false;
    if (ok) return info('straight_pairs', ranks[ranks.length - 1], { seqLen: groups.length });
  }

  // 连续三张的公共检测：要求每个点数恰好 3 张（不拆炸弹）
  const findTripleRuns = (k) => {
    const out = [];
    for (let start = 3; start + k - 1 <= 14; start++) {
      let ok = true;
      for (let r = start; r < start + k; r++) {
        if (counts.get(r) !== 3) { ok = false; break; }
      }
      if (ok) out.push(start);
    }
    return out;
  };

  // 飞机不带翅膀
  if (n >= 6 && n % 3 === 0) {
    const k = n / 3;
    if (k >= 2) {
      const runs = findTripleRuns(k);
      if (runs.length) return info('airplane', runs[runs.length - 1] + k - 1, { seqLen: k });
    }
  }
  // 飞机带单 / 带对
  if (n >= 8) {
    if (n % 4 === 0) {
      const k = n / 4;
      if (k >= 2) {
        for (const start of findTripleRuns(k)) {
          const rest = new Map(counts);
          for (let r = start; r < start + k; r++) rest.delete(r);
          let total = 0;
          let ok = true;
          for (const v of rest.values()) {
            if (v >= 3) { ok = false; break; }
            total += v;
          }
          if (ok && total === k) return info('airplane_single', start + k - 1, { seqLen: k });
        }
      }
    }
    if (n % 5 === 0) {
      const k = n / 5;
      if (k >= 2) {
        for (const start of findTripleRuns(k)) {
          const rest = new Map(counts);
          for (let r = start; r < start + k; r++) rest.delete(r);
          let total = 0;
          let ok = true;
          for (const v of rest.values()) {
            if (v !== 2) { ok = false; break; }
            total += v;
          }
          if (ok && total === 2 * k) return info('airplane_pairs', start + k - 1, { seqLen: k });
        }
      }
    }
  }
  // 四带二（两张单牌） / 四带两对
  if (n === 6 || n === 8) {
    const quad = groups.find((g) => g[1] === 4);
    if (quad) {
      const rest = new Map(counts);
      rest.delete(quad[0]);
      if (n === 6) {
        let total = 0;
        for (const v of rest.values()) total += v;
        if (total === 2) return info('four_two_single', quad[0]);
      } else {
        const vals = Array.from(rest.values());
        if (vals.length === 2 && vals.every((v) => v === 2)) return info('four_two_pairs', quad[0]);
      }
    }
  }
  return null;
}

export function canBeat(play, prev) {
  if (!prev) return true;
  if (play.type === 'rocket') return prev.type !== 'rocket';
  if (prev.type === 'rocket') return false;
  const playBomb = play.type === 'bomb';
  const prevBomb = prev.type === 'bomb';
  if (playBomb || prevBomb) {
    if (!playBomb) return false;
    if (!prevBomb) return true;
    return play.main > prev.main;
  }
  if (play.type !== prev.type) return false;
  if (['straight', 'straight_pairs'].includes(play.type) && play.count !== prev.count) return false;
  if (['airplane', 'airplane_single', 'airplane_pairs'].includes(play.type) && play.seqLen !== prev.seqLen) return false;
  return play.main > prev.main;
}

function cardsKey(cards) {
  return cards.map((c) => c.id).sort().join('|');
}

// 生成手牌中所有可能出的牌（用于 AI 与提示）
export function generateCandidates(hand) {
  const out = [];
  const seen = new Set();
  const add = (cards) => {
    if (!cards || !cards.length) return;
    const info = parsePattern(cards);
    if (!info) return;
    const key = cardsKey(cards);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ cards, info });
  };

  const byRank = new Map();
  for (const c of hand) {
    if (!byRank.has(c.rank)) byRank.set(c.rank, []);
    byRank.get(c.rank).push(c);
  }
  for (const arr of byRank.values()) arr.sort((a, b) => a.suit.localeCompare(b.suit));
  const sortedRanks = Array.from(byRank.keys()).sort((a, b) => a - b);
  const countOf = (r) => (byRank.get(r) || []).length;
  const hasRocket = countOf(16) >= 1 && countOf(17) >= 1;

  // 单张
  for (const r of sortedRanks) {
    if (r >= 16 && hasRocket) continue;
    if (r <= 15 && countOf(r) === 4) continue; // 保留炸弹
    add([byRank.get(r)[0]]);
  }
  // 对子
  for (const r of sortedRanks) {
    if (r <= 15 && (countOf(r) === 2 || countOf(r) === 3)) add(byRank.get(r).slice(0, 2));
    if (r >= 16 && countOf(r) >= 2) add(byRank.get(r).slice(0, 2));
  }
  // 三张
  for (const r of sortedRanks) {
    if (r <= 15 && countOf(r) === 3) add(byRank.get(r).slice(0, 3));
  }
  // 炸弹与王炸
  for (const r of sortedRanks) {
    if (r <= 15 && countOf(r) === 4) add(byRank.get(r).slice(0, 4));
  }
  if (hasRocket) add([byRank.get(16)[0], byRank.get(17)[0]]);

  // 三带一 / 三带二
  const triples = sortedRanks.filter((r) => r <= 14 && countOf(r) === 3);
  const pickKickers = (excludeRank, need, size) => {
    const picked = [];
    for (const r of sortedRanks) {
      if (r === excludeRank) continue;
      const cnt = countOf(r);
      if (size === 1) {
        if (r <= 15 && cnt === 4) continue;
        if (r >= 16 && hasRocket) continue;
        if (cnt >= 1) picked.push(byRank.get(r)[0]);
      } else {
        if (r <= 15 && cnt === 4) continue;
        if (cnt >= 2) picked.push(...byRank.get(r).slice(0, 2));
        else continue;
      }
      if (picked.length >= need) break;
    }
    return picked.length >= need ? picked.slice(0, need) : null;
  };
  for (const t of triples) {
    const body = byRank.get(t).slice(0, 3);
    const single = pickKickers(t, 1, 1);
    if (single) add([...body, ...single]);
    const pair = pickKickers(t, 2, 2);
    if (pair) add([...body, ...pair]);
  }

  // 顺子
  for (let start = 3; start <= 10; start++) {
    for (let len = 5; start + len - 1 <= 14; len++) {
      const picked = [];
      let ok = true;
      for (let r = start; r < start + len; r++) {
        if (countOf(r) === 0 || countOf(r) === 4) { ok = false; break; }
        picked.push(byRank.get(r)[0]);
      }
      if (ok) add(picked);
    }
  }
  // 连对
  for (let start = 3; start <= 12; start++) {
    for (let len = 3; start + len - 1 <= 14; len++) {
      const picked = [];
      let ok = true;
      for (let r = start; r < start + len; r++) {
        if (countOf(r) < 2 || countOf(r) === 4) { ok = false; break; }
        picked.push(...byRank.get(r).slice(0, 2));
      }
      if (ok) add(picked);
    }
  }
  // 飞机
  for (let start = 3; start <= 13; start++) {
    for (let k = 2; start + k - 1 <= 14; k++) {
      const body = [];
      let ok = true;
      for (let r = start; r < start + k; r++) {
        if (countOf(r) !== 3) { ok = false; break; }
        body.push(...byRank.get(r));
      }
      if (!ok) break;
      add(body);
      const bodyIds = new Set(body.map((c) => c.id));
      const rest = hand.filter((c) => !bodyIds.has(c.id)).sort((a, b) => a.rank - b.rank);
      // 带单：优先不带炸弹，且每个点数最多取 2 张
      const wings = [];
      const usedPerRank = new Map();
      for (const c of rest) {
        const cnt = usedPerRank.get(c.rank) || 0;
        if (countOf(c.rank) === 4) continue;
        if (cnt >= 2) continue;
        wings.push(c);
        usedPerRank.set(c.rank, cnt + 1);
        if (wings.length >= k) break;
      }
      if (wings.length >= k) add([...body, ...wings.slice(0, k)]);
      // 带对
      const pairs = [];
      for (const r of sortedRanks) {
        if (countOf(r) >= 2 && countOf(r) !== 4 && r <= 15) {
          const arr = byRank.get(r).filter((c) => !bodyIds.has(c.id));
          if (arr.length >= 2) pairs.push(arr[0], arr[1]);
        }
        if (pairs.length >= 2 * k) break;
      }
      if (pairs.length >= 2 * k) add([...body, ...pairs.slice(0, 2 * k)]);
    }
  }
  // 四带二
  for (const r of sortedRanks) {
    if (r > 15 || countOf(r) !== 4) continue;
    const quad = byRank.get(r);
    const rest = hand.filter((c) => c.rank !== r).sort((a, b) => a.rank - b.rank);
    const singles = [];
    const used = new Map();
    for (const c of rest) {
      const cnt = used.get(c.rank) || 0;
      if (cnt >= 2 || countOf(c.rank) === 4 || (c.rank >= 16 && hasRocket)) continue;
      singles.push(c);
      used.set(c.rank, cnt + 1);
      if (singles.length >= 2) break;
    }
    if (singles.length >= 2) add([...quad, ...singles.slice(0, 2)]);
    const pairs = [];
    for (const rr of sortedRanks) {
      if (rr === r || rr > 15 || countOf(rr) < 2 || countOf(rr) === 4) continue;
      const arr = byRank.get(rr).slice(0, 2);
      pairs.push(...arr);
      if (pairs.length >= 4) break;
    }
    if (pairs.length >= 4) add([...quad, ...pairs.slice(0, 4)]);
  }
  return out;
}

export function leadScore(candidate, hand) {
  const info = candidate.info;
  if (candidate.cards.length === hand.length) return -100000;
  let score = info.main * 1.1 - candidate.cards.length * 2.6;
  if (info.type === 'bomb') score += 600 + info.main;
  if (info.type === 'rocket') score += 900;
  if (info.type === 'single' && info.main >= 16) score += 60;
  if (info.type === 'single' && info.main === 15) score += 12;
  if (info.type === 'pair' && info.main >= 15) score += 25;
  return score;
}

export function beatScore(candidate) {
  const info = candidate.info;
  let score = info.main;
  if (info.type === 'bomb') score += 400 + info.main;
  if (info.type === 'rocket') score += 900;
  score += candidate.cards.reduce((s, c) => s + c.rank, 0) * 0.001;
  return score;
}

export function chooseLeadMove(candidates, hand) {
  if (!candidates.length) return null;
  return [...candidates].sort((a, b) => leadScore(a, hand) - leadScore(b, hand))[0];
}

export function chooseBeatMove(candidates, hand) {
  if (!candidates.length) return null;
  const finish = candidates.find((c) => c.cards.length === hand.length);
  if (finish) return finish;
  const nonBomb = candidates.filter((c) => !isBombInfo(c.info));
  const pool = nonBomb.length ? nonBomb : candidates;
  return [...pool].sort((a, b) => beatScore(a) - beatScore(b))[0];
}

export function aiWantBid(hand, level = 'normal') {
  let score = 0;
  const counts = new Map();
  for (const c of hand) counts.set(c.rank, (counts.get(c.rank) || 0) + 1);
  score += (counts.get(17) || 0) * 2.2;
  score += (counts.get(16) || 0) * 1.8;
  score += (counts.get(15) || 0) * 0.72;
  score += (counts.get(14) || 0) * 0.34;
  for (const [r, v] of counts) if (r <= 15 && v === 4) score += 2.0;
  const lv = findAiLevel('doudizhu', level).id;
  if (lv === 'easy') return score >= 3.8;   // 保守：牌不够硬就不叫
  if (lv === 'hard') return score >= 2.3;   // 激进：牌型顺就叫，抢地主拿底牌
  return score >= 2.8;
}

/** 手牌「手数」估计：还要出几手才能走完（按不同点数粗算，用于困难档留手数）。 */
function handGroupsAfter(candidate, hand) {
  const used = new Map();
  for (const c of candidate.cards) used.set(c.id, (used.get(c.id) || 0) + 1);
  const rankSet = new Set();
  for (const c of hand) {
    if (used.get(c.id)) { used.set(c.id, used.get(c.id) - 1); continue; }
    rankSet.add(c.rank);
  }
  return rankSet.size;
}

/**
 * AI 出牌决策。
 * @param {object} state
 * @param {number} player 1 或 2
 * @param {'easy'|'normal'|'hard'} level 难度
 */
export function decideAiMove(state, player, level = 'normal') {
  const lv = findAiLevel('doudizhu', level).id;
  const hand = state.hands[player];
  const last = state.lastPlay;
  const candidates = generateCandidates(hand);
  if (!candidates.length) return null;

  const isLandlord = player === state.landlord;
  const lastPlayer = last ? last.player : -1;
  const lastIsTeammate = !!last && !isLandlord && state.landlord !== lastPlayer && lastPlayer !== player;
  const opponents = isLandlord ? [0, 1, 2].filter((s) => s !== state.landlord) : [state.landlord];
  const oppMin = Math.min(...opponents.map((s) => state.hands[s].length));

  // 一把走完永远优先
  const finish = candidates.find((c) => c.cards.length === hand.length && (!last || canBeat(c.info, last.info)));
  if (finish && !(last && lastIsTeammate)) return finish;

  // 简单：先出小牌、清牌随意，不用炸弹，也不主动配合
  if (lv === 'easy') {
    if (last && lastIsTeammate) return null;
    const safe = candidates.filter((c) => !isBombInfo(c.info));
    if (!safe.length) return null;
    if (last) {
      const beats = safe.filter((c) => canBeat(c.info, last.info));
      if (!beats.length) return null;
      if (Math.random() < 0.3) return null; // 随手就过
      const low = [...beats].sort((a, b) => beatScore(a) - beatScore(b)).slice(0, 3);
      return low[Math.floor(Math.random() * low.length)];
    }
    const low = [...safe].sort((a, b) => leadScore(a, hand) - leadScore(b, hand)).slice(0, 3);
    return low[Math.floor(Math.random() * low.length)];
  }

  // 困难：能压就压、留手数、对手快走完时连炸弹也照打
  if (lv === 'hard') {
    if (last && lastIsTeammate) return null;
    if (!last) {
      let pool = oppMin <= 2 ? [...candidates] : candidates.filter((c) => !isBombInfo(c.info));
      if (!pool.length) pool = [...candidates];
      // 对手只剩 1 张时别甩单张给他走
      if (oppMin <= 1) {
        const multi = pool.filter((c) => c.cards.length > 1);
        if (multi.length) pool = multi;
      }
      return [...pool].sort((a, b) => handGroupsAfter(a, hand) - handGroupsAfter(b, hand)
        || leadScore(a, hand) - leadScore(b, hand))[0];
    }
    const beats = candidates.filter((c) => canBeat(c.info, last.info));
    if (!beats.length) return null;
    const nonBomb = beats.filter((c) => !isBombInfo(c.info));
    const pool = oppMin <= 4 || !nonBomb.length ? beats : nonBomb;
    return [...pool].sort((a, b) => beatScore(a) - beatScore(b))[0];
  }

  // 普通：原有关键牌与配合逻辑
  if (!last) {
    return chooseLeadMove(candidates, hand);
  }
  if (lastIsTeammate) {
    return candidates.find((c) => c.cards.length === hand.length && canBeat(c.info, last.info)) || null;
  }
  const beats = candidates.filter((c) => canBeat(c.info, last.info));
  if (!beats.length) return null;
  const nonBomb = beats.filter((c) => !isBombInfo(c.info));
  if (nonBomb.length) return chooseBeatMove(nonBomb, hand);
  if (oppMin <= 2 || last.cards.length >= 4 || hand.length <= 5) {
    return chooseBeatMove(beats, hand);
  }
  return null;
}

export function rulesHtml() {
  return `<ul class="rules-list">
    <li><b>基本目标：</b>三人使用一副 54 张牌（含大小王），每人 17 张，留 3 张底牌。地主先出牌，先出完手牌的一方获胜：地主出完则地主胜，任意一位农民出完则两位农民共同获胜。</li>
    <li><b>叫地主：</b>你优先选择「叫地主」或「不叫」；若不叫，由两位 AI 依次决定，先叫者成为地主并拿走 3 张底牌。无人叫地主则重新发牌。</li>
    <li><b>牌型：</b>支持单张、对子、三张、三带一、三带二、顺子（≥5 张连续单牌）、连对（≥3 对连续对子）、飞机（连续三张，可带等量单牌或对子）、四带二、四带两对、炸弹与王炸。</li>
    <li><b>大小：</b>3 &lt; 4 &lt; … &lt; 10 &lt; J &lt; Q &lt; K &lt; A &lt; 2 &lt; 小王 &lt; 大王。普通牌型必须同类型且张数相同才能压过；炸弹可压任意普通牌，王炸最大。</li>
    <li><b>倍数：</b>每出一个炸弹或王炸，本局倍数翻倍；春天 / 反春也会翻倍。AI 会配合队友：农民队友出牌时通常选择「不要」让队友继续领出。</li>
    <li><b>AI 难度：</b>「简单」出牌随意、防守松、不爱用炸弹；「普通」会压牌、会喂队友；「困难」按各方剩牌算张数、尽量留手数抢先手，对手只剩几张时不惜炸弹拦截。可在牌桌上方随时切换，下一手立即生效。</li>
    <li><b>操作：</b>点击手牌选中或取消，点击「出牌」打出；「提示」自动帮你选出一手可出的牌；「不要」仅在有上家出牌时可用。</li>
  </ul>`;
}

function newState() {
  return {
    phase: 'bid',
    hands: [[], [], []],
    bottom: [],
    landlord: -1,
    current: 0,
    bidTurn: 0,
    lastPlay: null,
    passCount: 0,
    selected: new Set(),
    actions: ['', '', ''],
    log: [],
    multiplier: 1,
    bombs: 0,
    playCounts: [0, 0, 0],
    round: 0,
    level: readAiLevel('doudizhu'),
    result: null,
    stats: { wins: 0, losses: 0 },
    aiThinking: false,
  };
}

function seatStatus(state, player) {
  if (state.phase === 'bid') return state.bidTurn === player ? '思考中…' : '';
  if (state.phase === 'over') return state.result && state.result.winner === player ? '已出完' : '';
  if (state.current === player) return state.aiThinking ? '思考中…' : '行动中';
  return '';
}

function renderSeatHtml(state, player) {
  const role = state.landlord < 0 ? '' : (state.landlord === player ? '地主' : '农民');
  const active = (state.phase === 'play' && state.current === player) || (state.phase === 'bid' && state.bidTurn === player);
  const action = state.actions[player] || '';
  const count = state.hands[player].length;
  const backs = Array.from({ length: Math.min(4, Math.max(0, count)) }, () => cardBackHtml({ className: 'pc-xs' })).join('');
  return `<div class="ddz-seat-info">
      ${seatAvatarHtml(null, { bot: true, cls: 'ddz-avatar' })}
      <div class="ddz-seat-name">
        <b>${escapeHtml(NAMES[player])}</b>
        <span class="ddz-role ${role === '地主' ? 'landlord' : ''}">${role || '待定'}</span>
      </div>
    </div>
    <div class="ddz-seat-mid">
      <div class="ddz-mini-backs">${backs}</div>
      <span class="ddz-count-badge">剩 ${count} 张</span>
    </div>
    <div class="ddz-seat-foot">
      <span class="ddz-turn-chip ${active ? 'active' : ''}">${seatStatus(state, player) || (active ? '行动中' : '等待')}</span>
      ${action ? `<span class="ddz-action-bubble">${escapeHtml(action)}</span>` : ''}
    </div>`;
}

export function render() {
  const state = newState();
  let timer = null;
  let resizeHandler = null;
  const html = `<div class="games-page ddz-page">
    ${gamesTop('斗地主', '经典三人扑克 · 1 名玩家 + 2 名 AI · 三档难度', '可玩')}
    <div class="ddz-layout">
      <section class="card ddz-table-card">
        <div class="ddz-table">
          <div class="ddz-seat ddz-seat-left" id="ddz-seat-1"></div>
          <div class="ddz-seat ddz-seat-right" id="ddz-seat-2"></div>
          <div class="ddz-center">
            <div class="ddz-bottom-row">
              <span class="ddz-bottom-label">底牌</span>
              <div class="ddz-bottom-cards" id="ddz-bottom"></div>
            </div>
            <div class="ddz-status-row">
              <span class="ddz-status-dot" id="ddz-status-dot"></span>
              <span class="ddz-status-text" id="ddz-status"></span>
              <span class="ddz-multiplier" id="ddz-multiplier"></span>
            </div>
            <div class="ddz-trick" id="ddz-trick"></div>
          </div>
          <div class="ddz-human-head" id="ddz-human-head"></div>
          <div class="ddz-hand-wrap">
            <div class="ddz-hand" id="ddz-hand" aria-label="你的手牌"></div>
          </div>
        </div>
        ${aiLevelRowHtml('doudizhu', { hidden: false })}
        <div class="ddz-actions" id="ddz-actions"></div>
        <p class="games-note" id="ddz-hint">${icon('info')} 点击手牌选择，再点击「出牌」；不确定时可以用「提示」。</p>
      </section>
      <aside class="ddz-side">
        <section class="card ddz-rules-card">${rulesDetails('斗地主 · 规则速查', rulesHtml(), true)}</section>
        <section class="card ddz-tip-card">
          <h3>${icon('sparkles')} 小提示</h3>
          <ul class="ddz-tips">
            <li>先看底牌和手牌强度再决定是否叫地主，王、2、炸弹越多越值得叫。</li>
            <li>作为农民时，队友出牌后尽量让队友继续领出，不要压队友的牌。</li>
            <li>留意对手剩余张数，对手只剩 1～2 张时优先用大牌或炸弹拦截。</li>
            <li>顺子、连对和飞机可以一次出掉很多牌，是快速跑牌的好帮手。</li>
          </ul>
        </section>
        <section class="card ddz-log-card">
          <div class="ddz-log-head"><h3>${icon('history')} 对局记录</h3><span id="ddz-round">第 1 局</span></div>
          <ul class="ddz-log" id="ddz-log"></ul>
        </section>
      </aside>
    </div>
  </div>`;

  return {
    html,
    mount(page) {
      const el = {
        seat1: page.querySelector('#ddz-seat-1'),
        seat2: page.querySelector('#ddz-seat-2'),
        bottom: page.querySelector('#ddz-bottom'),
        status: page.querySelector('#ddz-status'),
        statusDot: page.querySelector('#ddz-status-dot'),
        multiplier: page.querySelector('#ddz-multiplier'),
        trick: page.querySelector('#ddz-trick'),
        humanHead: page.querySelector('#ddz-human-head'),
        hand: page.querySelector('#ddz-hand'),
        actions: page.querySelector('#ddz-actions'),
        hint: page.querySelector('#ddz-hint'),
        log: page.querySelector('#ddz-log'),
        round: page.querySelector('#ddz-round'),
      };

      const diff = bindAiLevelRow(page, 'doudizhu', (level, cfg) => {
        state.level = level;
        render();
        toast(`AI 难度已切换为「${cfg.label}」：${cfg.note}`, 'info', 2200);
      });

      function clearTimer() {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        state.aiThinking = false;
      }

      function addLog(text) {
        state.log.unshift(text);
        if (state.log.length > 40) state.log.length = 40;
      }

      function deal(incrementRound = true) {
        clearTimer();
        const deck = shuffle(createDeck());
        const hands = [[], [], []];
        for (let i = 0; i < 51; i++) hands[i % 3].push(deck[i]);
        const bottom = deck.slice(51);
        for (let i = 0; i < 3; i++) sortHand(hands[i]);
        const keepStats = state.stats;
        const prevRound = state.round;
        const keepLevel = state.level;
        Object.assign(state, newState());
        state.stats = keepStats;
        state.round = incrementRound ? prevRound + 1 : Math.max(1, prevRound);
        state.level = keepLevel;
        state.hands = hands;
        state.bottom = bottom;
        state.log = [];
        addLog('已发牌，等待你决定是否叫地主');
        render();
      }

      function setLandlord(player) {
        clearTimer();
        state.landlord = player;
        state.hands[player].push(...state.bottom);
        sortHand(state.hands[player]);
        state.phase = 'play';
        state.current = player;
        state.lastPlay = null;
        state.passCount = 0;
        state.selected.clear();
        state.actions = ['', '', ''];
        state.actions[player] = '叫地主';
        addLog(`${NAMES[player]} 成为地主，获得底牌`);
        render();
        toast(player === 0 ? '你成为地主，请先出牌！' : `${NAMES[player]} 成为地主`, 'info', 2200);
        if (player !== 0) scheduleAi();
      }

      function scheduleAiBid(step) {
        clearTimer();
        state.bidTurn = step;
        render();
        timer = setTimeout(() => {
          timer = null;
          if (state.phase !== 'bid' || state.bidTurn !== step) { render(); return; }
          const ai = step;
          if (aiWantBid(state.hands[ai], state.level)) {
            state.actions[ai] = '叫地主';
            setLandlord(ai);
          } else {
            state.actions[ai] = '不叫';
            addLog(`${SHORT_NAMES[ai]} 不叫地主`);
            if (ai === 1) {
              scheduleAiBid(2);
            } else {
              state.bidTurn = 0;
              render();
              toast('两位 AI 都不叫，重新发牌', 'info', 2000);
              deal(false);
            }
          }
        }, step === 1 ? 460 : 420);
      }

      function endGame(winner) {
        clearTimer();
        state.phase = 'over';
        state.aiThinking = false;
        const landlordWin = winner === state.landlord;
        if (landlordWin && state.playCounts[1] === 0 && state.playCounts[2] === 0) {
          state.multiplier *= 2;
          addLog('春天！倍数翻倍');
        }
        if (!landlordWin && state.playCounts[state.landlord] <= 1) {
          state.multiplier *= 2;
          addLog('反春！倍数翻倍');
        }
        const humanWin = state.landlord === 0 ? winner === 0 : winner !== state.landlord;
        state.result = { winner, landlordWin, humanWin };
        if (humanWin) state.stats.wins += 1;
        else state.stats.losses += 1;
        addLog(`${SHORT_NAMES[winner]} 出完手牌，${landlordWin ? '地主' : '农民'}获胜`);
        render();
        const msg = humanWin
          ? (state.landlord === 0 ? '你作为地主获胜！' : '农民阵营获胜，你赢了！')
          : (state.landlord === 0 ? '地主落败，本局你输了' : '地主获胜，本局你输了');
        toast(msg, humanWin ? 'success' : 'error', 3200);
      }

      function playCards(player, cards, info) {
        const ids = new Set(cards.map((c) => c.id));
        state.hands[player] = state.hands[player].filter((c) => !ids.has(c.id));
        state.lastPlay = { player, cards, info };
        state.passCount = 0;
        state.playCounts[player] += 1;
        state.actions = ['', '', ''];
        state.actions[player] = `出了 ${info.label}`;
        if (info.type === 'bomb' || info.type === 'rocket') {
          state.multiplier *= 2;
          state.bombs += 1;
          addLog(`${SHORT_NAMES[player]} 出了${info.label}，倍数 ×2`);
        } else {
          addLog(`${SHORT_NAMES[player]} 出了 ${info.label}（${cards.length} 张）`);
        }
        if (state.hands[player].length === 0) {
          endGame(player);
          return;
        }
        state.current = (player + 1) % 3;
        render();
        if (state.current !== 0) scheduleAi();
      }

      function passTurn(player) {
        if (!state.lastPlay || state.lastPlay.player === player) return;
        state.actions[player] = '不要';
        addLog(`${SHORT_NAMES[player]} 不要`);
        state.passCount += 1;
        if (state.passCount >= 2) {
          const leader = state.lastPlay.player;
          state.lastPlay = null;
          state.passCount = 0;
          state.current = leader;
          state.actions = ['', '', ''];
          addLog(`${SHORT_NAMES[leader]} 获得新一轮出牌权`);
        } else {
          state.current = (state.current + 1) % 3;
        }
        render();
        if (state.current !== 0) scheduleAi();
      }

      function scheduleAi() {
        if (state.phase !== 'play' || state.current === 0) return;
        clearTimer();
        state.aiThinking = true;
        render();
        timer = setTimeout(() => {
          timer = null;
          state.aiThinking = false;
          if (state.phase !== 'play' || state.current === 0) { render(); return; }
          const player = state.current;
          const move = decideAiMove(state, player, state.level);
          if (move) playCards(player, move.cards, move.info);
          else passTurn(player);
        }, 620);
      }

      function chooseHumanHint() {
        if (state.phase !== 'play' || state.current !== 0) return null;
        const hand = state.hands[0];
        const candidates = generateCandidates(hand);
        if (!state.lastPlay) return chooseLeadMove(candidates, hand);
        const beats = candidates.filter((c) => canBeat(c.info, state.lastPlay.info));
        return chooseBeatMove(beats, hand);
      }

      function onCallLandlord() {
        if (state.phase !== 'bid' || state.bidTurn !== 0) return;
        state.actions[0] = '叫地主';
        addLog('你叫地主');
        setLandlord(0);
      }

      function onPassBid() {
        if (state.phase !== 'bid' || state.bidTurn !== 0) return;
        state.actions[0] = '不叫';
        addLog('你不叫地主');
        scheduleAiBid(1);
      }

      function onPlay() {
        if (state.phase !== 'play' || state.current !== 0) return;
        const cards = state.hands[0].filter((c) => state.selected.has(c.id));
        if (!cards.length) {
          toast('请先点击手牌选择要出的牌', 'info', 1600);
          return;
        }
        const info = parsePattern(cards);
        if (!info) {
          toast('所选的牌不符合斗地主牌型，请重新选择', 'error', 1900);
          return;
        }
        if (state.lastPlay && !canBeat(info, state.lastPlay.info)) {
          toast(`管不上上家的${state.lastPlay.info.label}，请重新选择`, 'error', 1900);
          return;
        }
        state.selected.clear();
        playCards(0, cards, info);
      }

      function onPass() {
        if (state.phase !== 'play' || state.current !== 0) return;
        if (!state.lastPlay || state.lastPlay.player === 0) {
          toast('你是本轮先手，必须出牌', 'info', 1700);
          return;
        }
        passTurn(0);
      }

      function onHint() {
        if (state.phase !== 'play' || state.current !== 0) return;
        const move = chooseHumanHint();
        if (!move) {
          toast(state.lastPlay ? '没有能管上的牌，可以选择「不要」' : '没有可出的牌', 'info', 1800);
          return;
        }
        state.selected = new Set(move.cards.map((c) => c.id));
        toast(`已为你选中：${move.info.label}`, 'info', 1400);
        render();
      }

      function onHandClick(e) {
        const cardEl = e.target.closest('.pc-card');
        if (!cardEl) return;
        if (state.phase !== 'play') return;
        if (state.current !== 0) {
          toast('还没轮到你出牌，请稍候', 'info', 1300);
          return;
        }
        const id = cardEl.dataset.cardId;
        if (!id) return;
        if (state.selected.has(id)) state.selected.delete(id);
        else state.selected.add(id);
        render();
      }

      function onActionsClick(e) {
        const btn = e.target.closest('button[data-act]');
        if (!btn || btn.disabled) return;
        const act = btn.dataset.act;
        if (act === 'call') onCallLandlord();
        else if (act === 'pass-bid') onPassBid();
        else if (act === 'play') onPlay();
        else if (act === 'pass') onPass();
        else if (act === 'hint') onHint();
        else if (act === 'restart') {
          deal(true);
          toast('已重新发牌，请决定是否叫地主', 'info', 1600);
        }
      }

      function render() {
        el.seat1.innerHTML = renderSeatHtml(state, 1);
        el.seat2.innerHTML = renderSeatHtml(state, 2);
        el.seat1.classList.toggle('is-active', state.phase === 'bid' ? state.bidTurn === 1 : state.phase === 'play' && state.current === 1);
        el.seat2.classList.toggle('is-active', state.phase === 'bid' ? state.bidTurn === 2 : state.phase === 'play' && state.current === 2);

        // 底牌
        if (state.landlord < 0) {
          el.bottom.innerHTML = Array.from({ length: 3 }, () => cardBackHtml({ className: 'pc-sm' })).join('');
        } else {
          el.bottom.innerHTML = state.bottom.map((c) => cardHtml(c, { tag: 'div', className: 'pc-sm' })).join('');
        }

        // 状态
        let statusText = '';
        let dotCls = 'ddz-status-dot';
        if (state.phase === 'bid') {
          if (state.bidTurn === 0) {
            statusText = '轮到你决定：是否叫地主？';
            dotCls += ' your-turn';
          } else {
            statusText = `等待 ${NAMES[state.bidTurn]} 决定是否叫地主…`;
            dotCls += ' thinking';
          }
        } else if (state.phase === 'over') {
          statusText = state.result.humanWin ? '本局获胜！' : '本局结束';
          dotCls += state.result.humanWin ? ' win' : ' over';
        } else if (state.current === 0) {
          statusText = state.lastPlay
            ? `轮到你出牌 · 需大过 ${SHORT_NAMES[state.lastPlay.player]} 的${state.lastPlay.info.label}`
            : '轮到你自由出牌';
          dotCls += ' your-turn';
        } else {
          statusText = `${NAMES[state.current]} 思考中…`;
          dotCls += ' thinking';
        }
        el.status.textContent = statusText;
        el.statusDot.className = dotCls;
        el.multiplier.textContent = state.landlord >= 0 ? `倍数 ×${state.multiplier}` : '';

        // 桌面上一手牌
        if (state.lastPlay) {
          const lp = state.lastPlay;
          el.trick.innerHTML = `<div class="ddz-trick-label"><b>${escapeHtml(SHORT_NAMES[lp.player])}</b> 出牌 · ${escapeHtml(lp.info.label)}</div>
            <div class="ddz-trick-cards">${lp.cards.map((c) => cardHtml(c, { tag: 'div', className: 'pc-xs' })).join('')}</div>`;
        } else {
          el.trick.innerHTML = `<div class="ddz-trick-empty">${state.phase === 'bid' ? '等待叫地主……' : state.phase === 'over' ? '本局已结束' : '桌面暂无牌，自由领出'}</div>`;
        }

        // 玩家信息
        const humanRole = state.landlord < 0 ? '待定' : (state.landlord === 0 ? '地主' : '农民');
        const humanActive = state.phase === 'play' && state.current === 0;
        el.humanHead.innerHTML = `<div class="ddz-human-id">
            ${seatAvatarHtml(appState.user, { cls: 'ddz-avatar has-photo' })}
            <b>${escapeHtml(appState.user && appState.user.nickname ? appState.user.nickname : '你')}</b>
            <span class="ddz-role ${humanRole === '地主' ? 'landlord' : ''}">${humanRole}</span>
          </div>
          <div class="ddz-human-meta">
            <span class="ddz-count-badge">剩 ${state.hands[0].length} 张</span>
            <span class="ddz-turn-chip ${humanActive ? 'active' : ''}">${state.phase === 'bid' && state.bidTurn === 0 ? '等待你叫地主' : humanActive ? '轮到你出牌' : state.phase === 'over' ? '本局结束' : '等待中'}</span>
          </div>`;

        // 手牌
        const canSelect = state.phase === 'play' && state.current === 0;
        if (state.hands[0].length) {
          el.hand.innerHTML = state.hands[0].map((c) => {
            const selected = state.selected.has(c.id);
            const cls = `ddz-card${selected ? ' selected' : ''}${canSelect ? '' : ' locked'}`;
            return cardHtml(c, { className: cls, title: cardName(c) });
          }).join('');
        } else {
          el.hand.innerHTML = '<div class="ddz-empty-hand">手牌已出完</div>';
        }
        fitHandSpacing(el.hand);

        // 操作栏
        if (state.phase === 'bid') {
          const disabled = state.bidTurn !== 0 ? ' disabled' : '';
          el.actions.innerHTML = `<button class="btn btn-primary" id="ddz-call" data-act="call" type="button"${disabled}>叫地主</button>
            <button class="btn btn-ghost" id="ddz-pass-bid" data-act="pass-bid" type="button"${disabled}>不叫</button>`;
        } else if (state.phase === 'play') {
          const myTurn = state.current === 0;
          const canPass = myTurn && state.lastPlay && state.lastPlay.player !== 0;
          el.actions.innerHTML = `<button class="btn btn-ghost" data-act="hint" type="button"${myTurn ? '' : ' disabled'}>${icon('sparkles')}<span>提示</span></button>
            <button class="btn btn-ghost" data-act="pass" type="button"${canPass ? '' : ' disabled'}>不要</button>
            <button class="btn btn-primary" data-act="play" type="button"${myTurn ? '' : ' disabled'}>${icon('play')}<span>出牌</span></button>`;
        } else {
          const r = state.result;
          const resultText = r.humanWin ? '你赢了本局！' : '本局惜败';
          el.actions.innerHTML = `<span class="ddz-result-text ${r.humanWin ? 'win' : 'lose'}">${resultText} · 总战绩 ${state.stats.wins} 胜 ${state.stats.losses} 负</span>
            <button class="btn btn-primary" data-act="restart" type="button">${icon('refresh')}<span>再来一局</span></button>`;
        }

        // 提示文案
        if (state.phase === 'bid') {
          el.hint.innerHTML = `${icon('info')} 叫地主后你会拿走 3 张底牌并先出牌；不叫则由两位 AI 依次决定。`;
        } else if (state.phase === 'over') {
          el.hint.innerHTML = `${icon('info')} 点击「再来一局」重新发牌；本局倍数 ×${state.multiplier}，共出现 ${state.bombs} 个炸弹/王炸。`;
        } else if (state.current === 0) {
          const n = state.selected.size;
          el.hint.innerHTML = `${icon('info')} 已选择 ${n} 张牌${state.lastPlay ? `，需要大过 ${escapeHtml(SHORT_NAMES[state.lastPlay.player])} 的${escapeHtml(state.lastPlay.info.label)}` : '，可自由领出'}。`;
        } else {
          el.hint.innerHTML = `${icon('info')} ${escapeHtml(NAMES[state.current])} 正在思考，请稍候……`;
        }

        // 记录
        el.log.innerHTML = state.log.length
          ? state.log.map((line) => `<li class="ddz-log-item">${escapeHtml(line)}</li>`).join('')
          : '<li class="ddz-log-empty">还没有记录，快开始对局吧～</li>';
        el.round.textContent = `第 ${state.round} 局`;
        diff.sync(state.level);
      }

      el.hand.addEventListener('click', onHandClick);
      el.actions.addEventListener('click', onActionsClick);
      // 按住左键滑过一串手牌即可连选（松手后再刷新一次文案）
      enableCardDragSelect(el.hand, {
        enabled: () => state.phase === 'play' && state.current === 0 && state.hands[0].length > 0,
        selectedIds: () => state.selected,
        setSelected: (set) => { state.selected = set; },
        onCommit: () => render(),
      });

      deal(true);
      resizeHandler = () => fitHandSpacing(el.hand);
      window.addEventListener('resize', resizeHandler);
    },
    destroy() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (resizeHandler) {
        window.removeEventListener('resize', resizeHandler);
        resizeHandler = null;
      }
      state.aiThinking = false;
    },
  };
}
