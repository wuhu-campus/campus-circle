// 国际象棋：8×8 标准棋盘，王车易位 / 吃过路兵 / 兵升变 / 将军判定，线下双人 + 三档人机

import { icon, escapeHtml, toast } from '../ui.js';
import { gamesTop, rulesDetails } from './common.js';

export const SIZE = 8;
export const WHITE = 'w';
export const BLACK = 'b';

const FILES = 'abcdefgh';

const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const NAME = { k: '王', q: '后', r: '车', b: '象', n: '马', p: '兵' };
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const LETTER = { k: 'K', q: 'Q', r: 'R', b: 'B', n: 'N', p: '' };

const KNIGHT_D = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const DIAG_D = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTH_D = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const KING_D = [...DIAG_D, ...ORTH_D];

export const INTL_DIFFICULTIES = [
  { id: 'easy', label: '简单', depth: 1, noise: 210, window: 150, delay: 360, note: '只看一步吃子与小便宜，常会漏掉陷阱' },
  { id: 'normal', label: '普通', depth: 2, noise: 45, window: 32, delay: 440, note: '会算你的应手，能抓漏、护子、抢中心' },
  { id: 'hard', label: '困难', depth: 3, noise: 0, window: 0, delay: 520, note: '三层搜索，会抢先手、设战术陷阱' },
];

export function findIntlDifficulty(id) {
  return INTL_DIFFICULTIES.find((d) => d.id === id) || INTL_DIFFICULTIES[1];
}

function inb(x, y) { return x >= 0 && x < SIZE && y >= 0 && y < SIZE; }
function other(side) { return side === WHITE ? BLACK : WHITE; }
export function sideName(side) { return side === WHITE ? '白方' : '黑方'; }
function squareName(x, y) { return FILES[x] + String(8 - y); }

const BACK_RANK = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];

export function createBoard() {
  const board = Array.from({ length: SIZE }, () => new Array(SIZE).fill(null));
  for (let x = 0; x < SIZE; x++) {
    board[0][x] = { side: BLACK, type: BACK_RANK[x] };
    board[1][x] = { side: BLACK, type: 'p' };
    board[6][x] = { side: WHITE, type: 'p' };
    board[7][x] = { side: WHITE, type: BACK_RANK[x] };
  }
  return board;
}

export function cloneBoard(board) {
  return board.map((row) => row.map((c) => (c ? { side: c.side, type: c.type } : null)));
}

export function newGame() {
  return {
    board: createBoard(),
    turn: WHITE,
    castling: { wK: true, wQ: true, bK: true, bQ: true },
    ep: null,
    halfmove: 0,
    fullmove: 1,
    moves: [],
    taken: [],
    lastMove: null,
    checkSide: null,
    over: false,
    winner: null,
    reason: '',
  };
}

function cloneState(state) {
  return {
    board: cloneBoard(state.board),
    turn: state.turn,
    castling: { ...state.castling },
    ep: state.ep ? { x: state.ep.x, y: state.ep.y } : null,
    halfmove: state.halfmove,
    fullmove: state.fullmove,
  };
}

// ---------------------------------------------------------------------------
// 攻击判定与走法生成
// ---------------------------------------------------------------------------

export function attacked(state, x, y, by) {
  const b = state.board;
  // 兵：白兵向上（y-1）吃子，所以攻方兵位于 y+1
  const pawnDir = by === WHITE ? 1 : -1;
  for (const dx of [-1, 1]) {
    const px = x + dx;
    const py = y + pawnDir;
    if (!inb(px, py)) continue;
    const c = b[py][px];
    if (c && c.side === by && c.type === 'p') return true;
  }
  for (const [dx, dy] of KNIGHT_D) {
    const px = x + dx;
    const py = y + dy;
    if (!inb(px, py)) continue;
    const c = b[py][px];
    if (c && c.side === by && c.type === 'n') return true;
  }
  for (const [dx, dy] of KING_D) {
    const px = x + dx;
    const py = y + dy;
    if (!inb(px, py)) continue;
    const c = b[py][px];
    if (c && c.side === by && c.type === 'k') return true;
  }
  for (const [dx, dy] of ORTH_D) {
    let px = x + dx;
    let py = y + dy;
    while (inb(px, py)) {
      const c = b[py][px];
      if (c) {
        if (c.side === by && (c.type === 'r' || c.type === 'q')) return true;
        break;
      }
      px += dx;
      py += dy;
    }
  }
  for (const [dx, dy] of DIAG_D) {
    let px = x + dx;
    let py = y + dy;
    while (inb(px, py)) {
      const c = b[py][px];
      if (c) {
        if (c.side === by && (c.type === 'b' || c.type === 'q')) return true;
        break;
      }
      px += dx;
      py += dy;
    }
  }
  return false;
}

export function findKing(state, side) {
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const c = state.board[y][x];
      if (c && c.side === side && c.type === 'k') return { x, y };
    }
  }
  return null;
}

export function isInCheck(state, side) {
  const king = findKing(state, side);
  if (!king) return false;
  return attacked(state, king.x, king.y, other(side));
}

function pseudoMoves(state, x, y) {
  const piece = state.board[y][x];
  if (!piece) return [];
  const side = piece.side;
  const out = [];
  const pushIfFree = (tx, ty) => {
    if (!inb(tx, ty)) return false;
    const t = state.board[ty][tx];
    if (t && t.side === side) return false;
    out.push({ x: tx, y: ty });
    return !t;
  };
  if (piece.type === 'p') {
    const dir = side === WHITE ? -1 : 1;
    const startRow = side === WHITE ? 6 : 1;
    const one = y + dir;
    if (inb(x, one) && !state.board[one][x]) {
      out.push({ x, y: one });
      const two = y + dir * 2;
      if (y === startRow && inb(x, two) && !state.board[two][x]) out.push({ x, y: two });
    }
    for (const dx of [-1, 1]) {
      const tx = x + dx;
      const ty = y + dir;
      if (!inb(tx, ty)) continue;
      const t = state.board[ty][tx];
      if (t && t.side !== side) out.push({ x: tx, y: ty });
      else if (!t && state.ep && state.ep.x === tx && state.ep.y === ty) out.push({ x: tx, y: ty });
    }
    return out;
  }
  if (piece.type === 'n') {
    for (const [dx, dy] of KNIGHT_D) pushIfFree(x + dx, y + dy);
    return out;
  }
  if (piece.type === 'k') {
    for (const [dx, dy] of KING_D) pushIfFree(x + dx, y + dy);
    const rank = side === WHITE ? 7 : 0;
    const foe = other(side);
    if (y === rank && x === 4) {
      const canK = state.castling[side + 'K'];
      const rookK = state.board[rank][7];
      if (canK && !state.board[rank][5] && !state.board[rank][6] && rookK && rookK.type === 'r' && rookK.side === side
        && !attacked(state, 4, rank, foe) && !attacked(state, 5, rank, foe) && !attacked(state, 6, rank, foe)) {
        out.push({ x: 6, y: rank, castle: 'K' });
      }
      const canQ = state.castling[side + 'Q'];
      const rookQ = state.board[rank][0];
      if (canQ && !state.board[rank][1] && !state.board[rank][2] && !state.board[rank][3] && rookQ && rookQ.type === 'r' && rookQ.side === side
        && !attacked(state, 4, rank, foe) && !attacked(state, 3, rank, foe) && !attacked(state, 2, rank, foe)) {
        out.push({ x: 2, y: rank, castle: 'Q' });
      }
    }
    return out;
  }
  const dirs = piece.type === 'b' ? DIAG_D : piece.type === 'r' ? ORTH_D : [...DIAG_D, ...ORTH_D];
  for (const [dx, dy] of dirs) {
    let tx = x + dx;
    let ty = y + dy;
    while (inb(tx, ty)) {
      const t = state.board[ty][tx];
      if (t) {
        if (t.side !== side) out.push({ x: tx, y: ty });
        break;
      }
      out.push({ x: tx, y: ty });
      tx += dx;
      ty += dy;
    }
  }
  return out;
}

/**
 * 落子（含吃过路兵、王车易位、兵升变），返回可撤销信息。
 * 会改动 board / turn / castling / ep / halfmove / fullmove。
 */
function doMove(state, mv) {
  const from = mv.from;
  const to = mv.to;
  const piece = state.board[from.y][from.x];
  const undo = {
    mv,
    piece,
    from,
    to,
    captured: state.board[to.y][to.x],
    epCaptured: null,
    epAt: null,
    rook: null,
    rookFrom: null,
    rookTo: null,
    castling: { ...state.castling },
    ep: state.ep ? { x: state.ep.x, y: state.ep.y } : null,
    halfmove: state.halfmove,
    fullmove: state.fullmove,
    promoted: false,
  };
  if (piece.type === 'p' && state.ep && to.x === state.ep.x && to.y === state.ep.y && !state.board[to.y][to.x]) {
    const cy = piece.side === WHITE ? to.y + 1 : to.y - 1;
    undo.epCaptured = state.board[cy][to.x];
    undo.epAt = { x: to.x, y: cy };
    state.board[cy][to.x] = null;
  }
  state.board[to.y][to.x] = piece;
  state.board[from.y][from.x] = null;
  if (piece.type === 'p' && (to.y === 0 || to.y === SIZE - 1)) {
    piece.type = mv.promo || 'q';
    undo.promoted = true;
  }
  if (piece.type === 'k' && Math.abs(to.x - from.x) === 2) {
    const rank = from.y;
    const rookFromX = to.x > from.x ? 7 : 0;
    const rookToX = to.x > from.x ? to.x - 1 : to.x + 1;
    undo.rook = state.board[rank][rookFromX];
    undo.rookFrom = { x: rookFromX, y: rank };
    undo.rookTo = { x: rookToX, y: rank };
    state.board[rank][rookToX] = undo.rook;
    state.board[rank][rookFromX] = null;
  }
  if (piece.type === 'k') {
    state.castling[piece.side + 'K'] = false;
    state.castling[piece.side + 'Q'] = false;
  }
  if (piece.type === 'r') {
    if (from.x === 0) state.castling[piece.side + 'Q'] = false;
    if (from.x === 7) state.castling[piece.side + 'K'] = false;
  }
  if (undo.captured && undo.captured.type === 'r') {
    if (undo.captured.side === WHITE) {
      if (to.x === 0 && to.y === 7) state.castling.wQ = false;
      if (to.x === 7 && to.y === 7) state.castling.wK = false;
    } else {
      if (to.x === 0 && to.y === 0) state.castling.bQ = false;
      if (to.x === 7 && to.y === 0) state.castling.bK = false;
    }
  }
  state.ep = null;
  if (piece.type === 'p' && Math.abs(to.y - from.y) === 2) {
    state.ep = { x: from.x, y: (from.y + to.y) / 2 };
  }
  if (piece.type === 'p' || undo.captured || undo.epCaptured) state.halfmove = 0;
  else state.halfmove += 1;
  if (state.turn === BLACK) state.fullmove += 1;
  state.turn = other(state.turn);
  return undo;
}

function undoMove(state, u) {
  const { from, to } = u;
  state.board[from.y][from.x] = u.piece;
  state.board[to.y][to.x] = u.captured || null;
  if (u.promoted) u.piece.type = 'p';
  if (u.epCaptured) state.board[u.epAt.y][u.epAt.x] = u.epCaptured;
  if (u.rook) {
    state.board[u.rookTo.y][u.rookTo.x] = null;
    state.board[u.rookFrom.y][u.rookFrom.x] = u.rook;
  }
  state.castling = u.castling;
  state.ep = u.ep;
  state.halfmove = u.halfmove;
  state.fullmove = u.fullmove;
  state.turn = other(state.turn);
}

/** 某棋子的全部合法落点（已过滤送将）。 */
export function legalMovesFrom(state, x, y) {
  const piece = state.board[y] && state.board[y][x];
  if (!piece) return [];
  const side = piece.side;
  const out = [];
  for (const mv of pseudoMoves(state, x, y)) {
    const u = doMove(state, { from: { x, y }, to: { x: mv.x, y: mv.y }, promo: 'q' });
    const bad = isInCheck(state, side);
    undoMove(state, u);
    if (!bad) out.push({ x: mv.x, y: mv.y, castle: mv.castle || '' });
  }
  return out;
}

export function allLegalMoves(state, side) {
  const out = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const c = state.board[y][x];
      if (!c || c.side !== side) continue;
      for (const mv of legalMovesFrom(state, x, y)) {
        out.push({ from: { x, y }, to: { x: mv.x, y: mv.y }, promo: 'q' });
      }
    }
  }
  return out;
}

export function hasAnyLegalMove(state, side) {
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const c = state.board[y][x];
      if (!c || c.side !== side) continue;
      if (legalMovesFrom(state, x, y).length) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// 记谱（接近标准 SAN）
// ---------------------------------------------------------------------------

function sanBase(state, from, to) {
  const piece = state.board[from.y][from.x];
  if (!piece) return '';
  const target = state.board[to.y][to.x];
  const isEp = piece.type === 'p' && state.ep && to.x === state.ep.x && to.y === state.ep.y && !target;
  const capture = !!target || isEp;
  if (piece.type === 'k' && Math.abs(to.x - from.x) === 2) {
    return to.x > from.x ? 'O-O' : 'O-O-O';
  }
  if (piece.type === 'p') {
    return capture ? `${FILES[from.x]}x${squareName(to.x, to.y)}` : squareName(to.x, to.y);
  }
  let ambiguous = false;
  let sameFile = false;
  let sameRank = false;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (x === from.x && y === from.y) continue;
      const c = state.board[y][x];
      if (!c || c.side !== piece.side || c.type !== piece.type) continue;
      if (!legalMovesFrom(state, x, y).some((m) => m.x === to.x && m.y === to.y)) continue;
      ambiguous = true;
      if (x === from.x) sameFile = true;
      if (y === from.y) sameRank = true;
    }
  }
  let dis = '';
  if (ambiguous) {
    if (!sameFile) dis = FILES[from.x];
    else if (!sameRank) dis = String(8 - from.y);
    else dis = FILES[from.x] + String(8 - from.y);
  }
  return `${LETTER[piece.type]}${dis}${capture ? 'x' : ''}${squareName(to.x, to.y)}`;
}

// ---------------------------------------------------------------------------
// 判和（子力不足 / 50 回合）
// ---------------------------------------------------------------------------

export function insufficientMaterial(state) {
  const rest = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const c = state.board[y][x];
      if (c && c.type !== 'k') rest.push({ ...c, x, y });
    }
  }
  if (rest.length === 0) return true;
  if (rest.length === 1) return rest[0].type === 'n' || rest[0].type === 'b';
  if (rest.length === 2) {
    const [a, b] = rest;
    if (a.type === 'b' && b.type === 'b' && a.side !== b.side && (a.x + a.y) % 2 === (b.x + b.y) % 2) return true;
    if (a.type === 'n' && b.type === 'n' && a.side !== b.side) return false;
  }
  return false;
}

// ---------------------------------------------------------------------------
// 落子 + 判定（线下 / 联机共用）
// ---------------------------------------------------------------------------

export function snapshot(state) {
  return {
    board: cloneBoard(state.board),
    turn: state.turn,
    castling: { ...state.castling },
    ep: state.ep ? { x: state.ep.x, y: state.ep.y } : null,
    halfmove: state.halfmove,
    fullmove: state.fullmove,
    moves: state.moves.slice(),
    taken: state.taken.slice(),
    lastMove: state.lastMove ? { from: { ...state.lastMove.from }, to: { ...state.lastMove.to } } : null,
    checkSide: state.checkSide,
    over: state.over,
    winner: state.winner,
    reason: state.reason,
  };
}

export function restore(state, snap) {
  if (!snap) return;
  state.board = snap.board;
  state.turn = snap.turn;
  state.castling = snap.castling;
  state.ep = snap.ep;
  state.halfmove = snap.halfmove;
  state.fullmove = snap.fullmove;
  state.moves = snap.moves;
  state.taken = snap.taken;
  state.lastMove = snap.lastMove;
  state.checkSide = snap.checkSide;
  state.over = snap.over;
  state.winner = snap.winner;
  state.reason = snap.reason;
}

export function applyMove(state, from, to) {
  if (state.over) return { ok: false, message: '本局已结束' };
  const piece = state.board[from.y] && state.board[from.y][from.x];
  if (!piece) return { ok: false, message: '请选择己方棋子' };
  if (piece.side !== state.turn) return { ok: false, message: `现在是${sideName(state.turn)}走棋` };
  const legal = legalMovesFrom(state, from.x, from.y);
  if (!legal.some((m) => m.x === to.x && m.y === to.y)) return { ok: false, message: '不能走到这里' };
  const target = state.board[to.y][to.x];
  const isEp = piece.type === 'p' && state.ep && to.x === state.ep.x && to.y === state.ep.y && !target;
  const captured = target || (isEp ? { side: other(piece.side), type: 'p' } : null);
  const movedType = piece.type;
  const mover = piece.side;
  const base = sanBase(state, from, to);
  const u = doMove(state, { from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y }, promo: 'q' });
  const promoted = !!u.promoted;
  if (captured) state.taken.push({ side: captured.side, type: captured.type });
  state.lastMove = { from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y } };
  const opp = other(mover);
  const oppInCheck = isInCheck(state, opp);
  const oppHasMove = hasAnyLegalMove(state, opp);
  let suffix = '';
  if (oppInCheck) suffix = oppHasMove ? '+' : '#';
  state.moves.push({
    side: mover,
    type: promoted ? 'q' : movedType,
    notation: base + (promoted ? '=Q' : '') + suffix,
    capture: !!captured,
  });
  state.checkSide = oppInCheck ? opp : null;
  state.over = false;
  state.winner = null;
  state.reason = '';
  if (!oppHasMove) {
    state.over = true;
    if (oppInCheck) {
      state.winner = mover;
      state.reason = '将死';
    } else {
      state.reason = '逼和（无子可动）';
    }
  } else if (state.halfmove >= 100) {
    state.over = true;
    state.reason = '50 回合规则判和';
  } else if (insufficientMaterial(state)) {
    state.over = true;
    state.reason = '子力不足判和';
  }
  return { ok: true, notation: base + (promoted ? '=Q' : '') + suffix, capture: !!captured, over: state.over };
}

// ---------------------------------------------------------------------------
// AI：negamax + alpha-beta，配局面评估
// ---------------------------------------------------------------------------

const PIECE_VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

function centerBias(x, y) {
  const cx = 3.5 - Math.abs(x - 3.5);
  const cy = 3.5 - Math.abs(y - 3.5);
  return cx + cy;
}

function evaluate(state, side) {
  let score = 0;
  let queens = 0;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const c = state.board[y][x];
      if (!c) continue;
      if (c.type === 'q') queens += 1;
      let v = PIECE_VALUE[c.type];
      if (c.type === 'p') {
        const advance = c.side === WHITE ? 6 - y : y - 1;
        v += advance * 12;
        const centerFile = x >= 3 && x <= 4 ? 8 : 0;
        v += centerFile;
      } else if (c.type === 'n' || c.type === 'b') {
        v += Math.round(centerBias(x, y) * 9);
      } else if (c.type === 'r') {
        const seventh = c.side === WHITE ? y === 1 : y === 6;
        if (seventh) v += 18;
      } else if (c.type === 'k') {
        const ownSide = c.side === WHITE ? y >= 6 : y <= 1;
        if (queens > 0 && !ownSide) v -= 32;
      }
      score += c.side === side ? v : -v;
    }
  }
  return score;
}

let searchNodes = 0;

function orderMoves(state, moves) {
  const scored = moves.map((mv) => {
    const victim = state.board[mv.to.y][mv.to.x];
    const attacker = state.board[mv.from.y][mv.from.x];
    let s = 0;
    if (victim) s += PIECE_VALUE[victim.type] * 10 - PIECE_VALUE[attacker.type];
    if (attacker.type === 'p' && (mv.to.y === 0 || mv.to.y === 7)) s += 800;
    return { mv, s };
  });
  scored.sort((a, b) => b.s - a.s);
  return scored.map((it) => it.mv);
}

function negamax(state, depth, alpha, beta) {
  searchNodes += 1;
  if (searchNodes > 160000) return evaluate(state, state.turn);
  const moves = allLegalMoves(state, state.turn);
  if (!moves.length) {
    if (isInCheck(state, state.turn)) return -90000 - depth * 10;
    return 0;
  }
  if (depth <= 0) return evaluate(state, state.turn);
  let best = -Infinity;
  for (const mv of orderMoves(state, moves)) {
    const u = doMove(state, mv);
    const val = -negamax(state, depth - 1, -beta, -alpha);
    undoMove(state, u);
    if (val > best) best = val;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

export function chooseIntlAiMove(state, side, difficulty = 'normal') {
  const cfg = findIntlDifficulty(difficulty);
  const sim = cloneState(state);
  sim.turn = side;
  const moves = allLegalMoves(sim, side);
  if (!moves.length) return null;
  searchNodes = 0;
  const scored = [];
  for (const mv of orderMoves(sim, moves)) {
    const u = doMove(sim, mv);
    let val = -negamax(sim, cfg.depth - 1, -Infinity, Infinity);
    undoMove(sim, u);
    val += (Math.random() - 0.5) * 2 * cfg.noise;
    scored.push({ mv, val });
  }
  scored.sort((a, b) => b.val - a.val);
  const top = scored[0];
  if (cfg.window > 0) {
    const pool = scored.filter((it) => top.val - it.val <= cfg.window);
    const pick = pool[Math.floor(Math.random() * pool.length)];
    return { from: { ...pick.mv.from }, to: { ...pick.mv.to } };
  }
  return { from: { ...top.mv.from }, to: { ...top.mv.to } };
}

// ---------------------------------------------------------------------------
// 渲染
// ---------------------------------------------------------------------------

export function boardHtml(view) {
  const flip = !!view.flip;
  const order = [0, 1, 2, 3, 4, 5, 6, 7];
  const rows = flip ? order.slice().reverse() : order;
  const cols = flip ? order.slice().reverse() : order;
  const legal = view.legalMoves || [];
  const cells = [];
  for (const y of rows) {
    for (const x of cols) {
      const piece = view.board[y][x];
      const light = (x + y) % 2 === 0;
      const isSel = !!view.selected && view.selected.x === x && view.selected.y === y;
      const target = legal.find((m) => m.x === x && m.y === y);
      const isLastFrom = !!view.lastMove && view.lastMove.from.x === x && view.lastMove.from.y === y;
      const isLastTo = !!view.lastMove && view.lastMove.to.x === x && view.lastMove.to.y === y;
      const isCheckedKing = !!view.checkSide && piece && piece.type === 'k' && piece.side === view.checkSide && !view.over;
      const cls = [
        'ic-sq',
        light ? 'light' : 'dark',
        isSel ? 'selected' : '',
        target ? 'legal' : '',
        isLastFrom ? 'last-from' : '',
        isLastTo ? 'last-to' : '',
        isCheckedKing ? 'in-check' : '',
      ].filter(Boolean).join(' ');
      const label = piece ? `${sideName(piece.side)}${NAME[piece.type]} ${squareName(x, y)}` : `空格 ${squareName(x, y)}`;
      let inner = '';
      if (piece) inner += `<span class="ic-piece side-${piece.side}">${GLYPH[piece.type]}</span>`;
      if (target) inner += piece ? '<span class="ic-ring"></span>' : '<span class="ic-dot"></span>';
      cells.push(`<button type="button" class="${cls}" data-x="${x}" data-y="${y}" aria-label="${escapeHtml(label)}">${inner}</button>`);
    }
  }
  return cells.join('');
}

export function boardShellHtml(view, opts = {}) {
  const flip = !!view.flip;
  const files = (flip ? 'hgfedcba' : 'abcdefgh').split('').map((f) => `<span>${f}</span>`).join('');
  const ranks = (flip ? '12345678' : '87654321').split('').map((r) => `<span>${r}</span>`).join('');
  const id = opts.id || 'ic-board';
  const label = opts.label || '国际象棋棋盘';
  return `<div class="ic-shell">
    <div class="ic-ranks" aria-hidden="true">${ranks}</div>
    <div class="ic-board" id="${id}" role="grid" aria-label="${escapeHtml(label)}">${boardHtml(view)}</div>
    <div class="ic-files" aria-hidden="true">${files}</div>
  </div>`;
}

function capturedHtml(state) {
  const byWhite = state.taken.filter((t) => t.side === BLACK);
  const byBlack = state.taken.filter((t) => t.side === WHITE);
  const scoreOf = (list) => list.reduce((sum, t) => sum + VALUE[t.type], 0);
  const wScore = scoreOf(byWhite);
  const bScore = scoreOf(byBlack);
  const diff = wScore - bScore;
  const chip = (t) => `<span class="ic-grave side-${t.side}">${GLYPH[t.type]}</span>`;
  return `<div class="ic-graves">
    <div class="ic-grave-row"><b class="ic-grave-side">白吃</b><span class="ic-grave-list">${byWhite.length ? byWhite.map(chip).join('') : '<i>暂无</i>'}</span></div>
    <div class="ic-grave-row"><b class="ic-grave-side">黑吃</b><span class="ic-grave-list">${byBlack.length ? byBlack.map(chip).join('') : '<i>暂无</i>'}</span></div>
    <span class="ic-adv ${diff === 0 ? '' : diff > 0 ? 'up' : 'down'}">${diff === 0 ? '子力持平' : `${diff > 0 ? '白方' : '黑方'} +${Math.abs(diff)}`}</span>
  </div>`;
}

function statusText(state) {
  if (state.over) {
    if (!state.winner) return `和棋 · ${state.reason}`;
    if (state.mode === 'ai') return state.winner === WHITE ? `你赢了！${state.reason}` : `AI 获胜 · ${state.reason}`;
    return `${sideName(state.winner)}胜 · ${state.reason}`;
  }
  if (state.mode === 'ai') {
    if (state.aiThinking) return 'AI 思考中…';
    if (state.checkSide === state.turn) return '你被将军！请应将';
    return state.turn === WHITE ? '轮到你走棋（白方）' : '轮到 AI 走棋（黑方）';
  }
  if (state.checkSide === state.turn) return `${sideName(state.turn)}被将军！请应将`;
  return `${sideName(state.turn)}走棋`;
}

export function rulesHtml() {
  return `
    <ul class="rules-list">
      <li><b>白先黑后：</b>白方在下、黑方在上，白方先走；点击自己的棋子查看可落点，再点击落点完成走子。</li>
      <li><b>走法要点：</b>王一步、后直线加斜线任意远、车走直线、象走斜线（不越子）、马走日（可越子）、兵向前一步，首步可走两格，斜前方吃子。</li>
      <li><b>特殊规则：</b>王车易位（王车未动、中间无子且王不经过被攻击格）、吃过路兵（对方兵首步走两格时，可斜吃其后一格）、兵到底线升变为后。</li>
      <li><b>胜负判定：</b>被将军且无法解将即「将死」判负；无子可动但不被将军即「逼和」判和。</li>
      <li><b>判和条件：</b>50 回合内无吃子无兵动、双方子力不足（只剩王 / 王加单马单象 等）。</li>
      <li><b>人机对战：</b>你执白棋先行，AI 执黑棋，可在「简单 / 普通 / 困难」三档随时切换。简单只看一步、常走漏；普通会算你的应手、抓漏护子；困难做三层搜索，会抢先手、设战术陷阱。切换难度不会打断当前对局。</li>
    </ul>`;
}

export function render() {
  const state = newGame();
  state.mode = 'pvp';
  state.difficulty = 'normal';
  state.past = [];
  state.selected = null;
  state.legalMoves = [];
  try {
    const saved = localStorage.getItem('cc_intlchess_diff');
    if (saved && INTL_DIFFICULTIES.some((d) => d.id === saved)) state.difficulty = saved;
  } catch (e) { /* 忽略隐私模式下的存储异常 */ }

  const html = `<div class="games-page ic-page">
    ${gamesTop('国际象棋', '8×8 标准棋盘 · 王车易位 / 吃过路兵 / 升变 · 双人 / 三档人机', '可玩')}
    <div class="ic-layout">
      <section class="card ic-board-card">
        <div class="gm-toolbar">
          <div class="gm-modes" role="group" aria-label="对局模式">
            <button class="gm-mode ic-mode active" data-mode="pvp" type="button">${icon('users')}<span>双人</span></button>
            <button class="gm-mode ic-mode" data-mode="ai" type="button">${icon('bot')}<span>人机</span></button>
          </div>
          <span class="ic-mode-hint" id="ic-mode-hint"></span>
        </div>
        <div class="ic-diff-row" id="ic-diff-row" hidden>
          <span class="ic-diff-label">${icon('settings')} AI 难度</span>
          <div class="gm-modes ic-diffs" role="group" aria-label="AI 难度">
            ${INTL_DIFFICULTIES.map((d) => `<button class="gm-mode ic-diff" data-diff="${d.id}" type="button">${d.label}</button>`).join('')}
          </div>
          <span class="ic-diff-note" id="ic-diff-note"></span>
        </div>
        <div class="ic-status-bar">
          <div class="ic-status-main">
            <span class="ic-turn-dot" id="ic-turn-dot"></span>
            <span class="ic-status-text" id="ic-status"></span>
          </div>
          <span class="ic-move-count" id="ic-move-count"></span>
        </div>
        ${boardShellHtml({ board: state.board }, { id: 'ic-board' })}
        <div id="ic-graves-host">${capturedHtml(state)}</div>
        <div class="ic-controls">
          <button class="btn btn-ghost btn-sm" id="ic-undo" type="button">${icon('undo')}<span>悔棋</span></button>
          <button class="btn btn-primary btn-sm" id="ic-restart" type="button">${icon('refresh')}<span>重新开始</span></button>
        </div>
        <p class="games-note" id="ic-mode-note"></p>
      </section>
      <aside class="ic-side">
        <section class="card ic-log-card">
          <div class="ic-log-head">
            <h3>${icon('book')} 棋谱记录</h3>
            <span id="ic-log-count">0 步</span>
          </div>
          <ol class="ic-log" id="ic-log"></ol>
        </section>
        <section class="card ic-rules-card">
          ${rulesDetails('国际象棋 · 规则速查', rulesHtml(), true)}
        </section>
      </aside>
    </div>
  </div>`;

  return {
    html,
    mount(page) {
      const boardEl = page.querySelector('#ic-board');
      const statusEl = page.querySelector('#ic-status');
      const turnDot = page.querySelector('#ic-turn-dot');
      const countEl = page.querySelector('#ic-move-count');
      const logEl = page.querySelector('#ic-log');
      const logCount = page.querySelector('#ic-log-count');
      const undoBtn = page.querySelector('#ic-undo');
      const restartBtn = page.querySelector('#ic-restart');
      const modeBtns = Array.from(page.querySelectorAll('.ic-mode'));
      const modeHintEl = page.querySelector('#ic-mode-hint');
      const modeNoteEl = page.querySelector('#ic-mode-note');
      const diffRow = page.querySelector('#ic-diff-row');
      const diffNoteEl = page.querySelector('#ic-diff-note');
      const diffBtns = Array.from(page.querySelectorAll('.ic-diff'));
      const gravesHost = page.querySelector('#ic-graves-host');

      function cancelAi() {
        if (state.aiTimer) {
          clearTimeout(state.aiTimer);
          state.aiTimer = null;
        }
        state.aiThinking = false;
      }

      function renderBoard() {
        // 只重绘 64 个格子，棋盘元素本身不重建（保住点击监听）
        boardEl.innerHTML = boardHtml(state);
      }

      function scheduleAi() {
        if (state.mode !== 'ai' || state.over || state.turn !== BLACK) return;
        cancelAi();
        state.aiThinking = true;
        paint();
        const cfg = findIntlDifficulty(state.difficulty);
        state.aiTimer = setTimeout(() => {
          state.aiTimer = null;
          state.aiThinking = false;
          if (state.mode !== 'ai' || state.over || state.turn !== BLACK) {
            paint();
            return;
          }
          const move = chooseIntlAiMove(state, BLACK, state.difficulty);
          if (!move) {
            paint();
            return;
          }
          state.past.push(snapshot(state));
          applyMove(state, move.from, move.to);
          state.selected = null;
          state.legalMoves = [];
          paint();
          afterMoveToast();
          if (!state.over && state.turn === BLACK) scheduleAi();
        }, cfg.delay);
      }

      function renderLog() {
        logEl.innerHTML = state.moves.map((m, i) => `<li class="ic-log-item">
          <span class="ic-log-no">${Math.floor(i / 2) + 1}${i % 2 === 0 ? '.' : '…'}</span>
          <span class="ic-log-side side-${m.side}">${m.side === WHITE ? '白' : '黑'}</span>
          <span class="ic-log-text">${escapeHtml(m.notation)}</span>
          ${m.capture ? '<span class="ic-log-cap">吃</span>' : ''}
        </li>`).join('');
        logCount.textContent = `${state.moves.length} 步`;
        if (state.moves.length) logEl.scrollTop = logEl.scrollHeight;
      }

      function paint() {
        renderBoard();
        statusEl.textContent = statusText(state);
        statusEl.classList.toggle('check', !state.over && state.checkSide === state.turn);
        statusEl.classList.toggle('over', state.over);
        turnDot.className = `ic-turn-dot ${state.over ? 'over' : state.turn === WHITE ? 'white' : 'black'}`;
        countEl.textContent = `第 ${state.fullmove} 回合 · 当前：${sideName(state.turn)}`;
        undoBtn.disabled = state.past.length === 0 || (state.mode === 'ai' && state.aiThinking);
        modeBtns.forEach((btn) => btn.classList.toggle('active', btn.dataset.mode === state.mode));
        const cfg = findIntlDifficulty(state.difficulty);
        const isAi = state.mode === 'ai';
        if (diffRow) diffRow.hidden = !isAi;
        diffBtns.forEach((btn) => btn.classList.toggle('active', btn.dataset.diff === state.difficulty));
        if (diffNoteEl) diffNoteEl.textContent = cfg.note;
        if (modeHintEl) modeHintEl.textContent = isAi ? `你执白 · AI 执黑 · ${cfg.label}` : '同一设备轮流走棋';
        if (modeNoteEl) {
          modeNoteEl.innerHTML = isAi
            ? `${icon('info')} 人机模式：你执白棋先行，AI 执黑棋（当前${cfg.label}：${cfg.note}）；悔棋一次会回退到你的回合。`
            : `${icon('info')} 双人模式：同一台设备白黑双方轮流走棋。点击棋子会显示所有合法落点，圆点表示可走、圆环表示可吃子。`;
        }
        gravesHost.innerHTML = capturedHtml(state);
        renderLog();
      }

      function afterMoveToast() {
        if (state.over) {
          if (!state.winner) {
            toast(`和棋 · ${state.reason}`, 'info', 3400);
          } else if (state.mode === 'ai') {
            toast(state.winner === WHITE ? `你赢了！${state.reason}` : `AI 获胜（${state.reason}）`, state.winner === WHITE ? 'success' : 'error', 3600);
          } else {
            toast(`${sideName(state.winner)}胜！${state.reason}`, 'success', 3600);
          }
        } else if (state.checkSide === state.turn) {
          toast(`${sideName(state.turn)}被将军！`, 'error', 2200);
        }
      }

      function selectPiece(x, y) {
        const moves = legalMovesFrom(state, x, y);
        state.selected = { x, y };
        state.legalMoves = moves;
        if (!moves.length) toast('这个棋子暂时无处可走', 'info', 1500);
        paint();
      }

      function onBoardClick(e) {
        const cell = e.target.closest('.ic-sq');
        if (!cell) return;
        const x = Number(cell.dataset.x);
        const y = Number(cell.dataset.y);
        if (state.over) {
          toast('本局已结束，点击「重新开始」再来一局吧', 'info', 1800);
          return;
        }
        if (state.mode === 'ai' && state.turn !== WHITE) {
          if (state.aiThinking) toast('AI 思考中，请稍候…', 'info', 1200);
          return;
        }
        const piece = state.board[y][x];
        if (state.selected) {
          const target = state.legalMoves.find((m) => m.x === x && m.y === y);
          if (target) {
            state.past.push(snapshot(state));
            const res = applyMove(state, state.selected, { x, y });
            state.selected = null;
            state.legalMoves = [];
            paint();
            if (!res.ok) toast(res.message || '无法走这一步', 'error', 1600);
            else afterMoveToast();
            if (res.ok && !state.over && state.mode === 'ai' && state.turn === BLACK) scheduleAi();
            return;
          }
          if (piece && piece.side === state.turn) {
            selectPiece(x, y);
            return;
          }
          state.selected = null;
          state.legalMoves = [];
          paint();
          return;
        }
        if (!piece) return;
        if (piece.side !== state.turn) {
          toast(`现在是${sideName(state.turn)}走棋`, 'info', 1500);
          return;
        }
        selectPiece(x, y);
      }

      function undo() {
        if (!state.past.length) {
          toast('还没有可以悔的棋', 'info', 1500);
          return;
        }
        cancelAi();
        let snap = state.past.pop();
        restore(state, snap);
        if (state.mode === 'ai') {
          while (state.past.length && state.turn !== WHITE) {
            snap = state.past.pop();
            restore(state, snap);
          }
          if (state.turn !== WHITE) state.turn = WHITE;
        }
        state.selected = null;
        state.legalMoves = [];
        paint();
      }

      function restart() {
        cancelAi();
        const mode = state.mode;
        const difficulty = state.difficulty;
        Object.assign(state, newGame());
        state.mode = mode;
        state.difficulty = difficulty;
        state.past = [];
        state.selected = null;
        state.legalMoves = [];
        paint();
        toast('棋盘已重置，白方先行', 'success', 1600);
      }

      function setMode(mode) {
        const next = mode === 'ai' ? 'ai' : 'pvp';
        if (next === state.mode) return;
        cancelAi();
        state.mode = next;
        state.selected = null;
        state.legalMoves = [];
        paint();
        if (next === 'ai' && !state.over && state.turn === BLACK) scheduleAi();
        toast(next === 'ai' ? `已切换为人机模式：你执白棋先行，AI 执黑棋（${findIntlDifficulty(state.difficulty).label}难度）` : '已切换为双人模式', 'info', 2000);
      }

      function setDifficulty(id) {
        const cfg = findIntlDifficulty(id);
        if (cfg.id === state.difficulty) return;
        state.difficulty = cfg.id;
        try { localStorage.setItem('cc_intlchess_diff', cfg.id); } catch (e) { /* 忽略 */ }
        if (state.mode === 'ai' && !state.over && state.turn === BLACK) scheduleAi();
        else paint();
        toast(`AI 难度已切换为「${cfg.label}」：${cfg.note}`, 'info', 2000);
      }

      boardEl.addEventListener('click', onBoardClick);
      undoBtn.addEventListener('click', undo);
      restartBtn.addEventListener('click', restart);
      modeBtns.forEach((btn) => btn.addEventListener('click', () => setMode(btn.dataset.mode)));
      diffBtns.forEach((btn) => btn.addEventListener('click', () => setDifficulty(btn.dataset.diff)));

      paint();
    },
    destroy() {
      if (state.aiTimer) {
        clearTimeout(state.aiTimer);
        state.aiTimer = null;
      }
      state.aiThinking = false;
    },
  };
}
