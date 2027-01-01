// 中国象棋：完整走法判定、将军 / 将死 / 困毙、悔棋与棋谱记录（本机双人）

import { icon, escapeHtml, toast } from '../ui.js';
import { gamesTop, rulesDetails } from './common.js';

export const ROWS = 10;
export const COLS = 9;
export const RED = 'r';
export const BLACK = 'b';

const PIECE_NAMES = {
  r: { k: '帅', a: '仕', b: '相', n: '马', r: '车', c: '炮', p: '兵' },
  b: { k: '将', a: '士', b: '象', n: '马', r: '车', c: '炮', p: '卒' },
};
const RED_NUM = ['九', '八', '七', '六', '五', '四', '三', '二', '一'];
const BLACK_NUM = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

export function other(side) { return side === RED ? BLACK : RED; }
export function sideName(side) { return side === RED ? '红方' : '黑方'; }
function inBounds(x, y) { return x >= 0 && x < COLS && y >= 0 && y < ROWS; }
function inPalace(side, x, y) {
  if (x < 3 || x > 5) return false;
  return side === RED ? (y >= 7 && y <= 9) : (y >= 0 && y <= 2);
}

export function createInitialBoard() {
  const b = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  const place = (y, x, side, type) => { b[y][x] = { side, type }; };
  const back = ['r', 'n', 'b', 'a', 'k', 'a', 'b', 'n', 'r'];
  for (let x = 0; x < COLS; x++) {
    place(0, x, BLACK, back[x]);
    place(9, x, RED, back[x]);
  }
  place(2, 1, BLACK, 'c'); place(2, 7, BLACK, 'c');
  place(7, 1, RED, 'c'); place(7, 7, RED, 'c');
  for (const x of [0, 2, 4, 6, 8]) {
    place(3, x, BLACK, 'p');
    place(6, x, RED, 'p');
  }
  return b;
}

export function cloneBoard(board) {
  return board.map((row) => row.map((cell) => (cell ? { side: cell.side, type: cell.type } : null)));
}

function addLanding(board, side, x, y, out) {
  if (!inBounds(x, y)) return;
  const target = board[y][x];
  if (!target || target.side !== side) out.push({ x, y });
}

function pseudoMovesFrom(board, x, y) {
  const piece = board[y][x];
  if (!piece) return [];
  const { side, type } = piece;
  const out = [];

  if (type === 'k') {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (inPalace(side, nx, ny)) addLanding(board, side, nx, ny, out);
    }
  } else if (type === 'a') {
    for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (inPalace(side, nx, ny)) addLanding(board, side, nx, ny, out);
    }
  } else if (type === 'b') {
    for (const [dx, dy] of [[2, 2], [2, -2], [-2, 2], [-2, -2]]) {
      const nx = x + dx, ny = y + dy;
      if (!inBounds(nx, ny)) continue;
      if (side === RED && ny < 5) continue; // 相不过河
      if (side === BLACK && ny > 4) continue; // 象不过河
      if (board[y + dy / 2][x + dx / 2]) continue; // 塞象眼
      addLanding(board, side, nx, ny, out);
    }
  } else if (type === 'n') {
    const steps = [[2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]];
    for (const [dx, dy] of steps) {
      const nx = x + dx, ny = y + dy;
      if (!inBounds(nx, ny)) continue;
      const lx = Math.abs(dx) === 2 ? x + dx / 2 : x;
      const ly = Math.abs(dy) === 2 ? y + dy / 2 : y;
      if (board[ly][lx]) continue; // 蹩马腿
      addLanding(board, side, nx, ny, out);
    }
  } else if (type === 'r') {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      let nx = x + dx, ny = y + dy;
      while (inBounds(nx, ny)) {
        const target = board[ny][nx];
        if (!target) {
          out.push({ x: nx, y: ny });
        } else {
          if (target.side !== side) out.push({ x: nx, y: ny });
          break;
        }
        nx += dx; ny += dy;
      }
    }
  } else if (type === 'c') {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      let nx = x + dx, ny = y + dy;
      let jumped = false;
      while (inBounds(nx, ny)) {
        const target = board[ny][nx];
        if (!jumped) {
          if (!target) out.push({ x: nx, y: ny });
          else jumped = true;
        } else if (target) {
          if (target.side !== side) out.push({ x: nx, y: ny });
          break;
        }
        nx += dx; ny += dy;
      }
    }
  } else if (type === 'p') {
    const forward = side === RED ? -1 : 1;
    addLanding(board, side, x, y + forward, out);
    const crossed = side === RED ? y <= 4 : y >= 5;
    if (crossed) {
      addLanding(board, side, x - 1, y, out);
      addLanding(board, side, x + 1, y, out);
    }
  }
  return out;
}

function findKing(board, side) {
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const p = board[y][x];
      if (p && p.side === side && p.type === 'k') return { x, y };
    }
  }
  return null;
}

function kingsFacing(board) {
  const rk = findKing(board, RED);
  const bk = findKing(board, BLACK);
  if (!rk || !bk || rk.x !== bk.x) return false;
  const top = Math.min(rk.y, bk.y);
  const bottom = Math.max(rk.y, bk.y);
  for (let y = top + 1; y < bottom; y++) {
    if (board[y][rk.x]) return false;
  }
  return true;
}

function isSquareAttacked(board, x, y, bySide) {
  for (let py = 0; py < ROWS; py++) {
    for (let px = 0; px < COLS; px++) {
      const p = board[py][px];
      if (!p || p.side !== bySide) continue;
      if (p.type === 'k' && px === x) {
        // 将帅照面同样视为将军
        const top = Math.min(py, y);
        const bottom = Math.max(py, y);
        let clear = true;
        for (let yy = top + 1; yy < bottom; yy++) {
          if (board[yy][px]) { clear = false; break; }
        }
        if (clear) return true;
      }
      const moves = pseudoMovesFrom(board, px, py);
      for (const mv of moves) {
        if (mv.x === x && mv.y === y) return true;
      }
    }
  }
  return false;
}

export function isInCheck(board, side) {
  const king = findKing(board, side);
  if (!king) return true;
  if (kingsFacing(board)) return true;
  return isSquareAttacked(board, king.x, king.y, other(side));
}

function leavesOwnKingSafe(board, from, to, side) {
  const moving = board[from.y][from.x];
  const captured = board[to.y][to.x];
  board[to.y][to.x] = moving;
  board[from.y][from.x] = null;
  const safe = !isInCheck(board, side);
  board[from.y][from.x] = moving;
  board[to.y][to.x] = captured;
  return safe;
}

export function legalMovesFrom(board, x, y) {
  const piece = board[y][x];
  if (!piece) return [];
  const result = [];
  for (const mv of pseudoMovesFrom(board, x, y)) {
    if (leavesOwnKingSafe(board, { x, y }, mv, piece.side)) result.push(mv);
  }
  return result;
}

export function hasAnyLegalMove(board, side) {
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const p = board[y][x];
      if (!p || p.side !== side) continue;
      if (legalMovesFrom(board, x, y).length) return true;
    }
  }
  return false;
}

function fileLabel(side, x) {
  return side === RED ? RED_NUM[x] : BLACK_NUM[x];
}

export function moveNotation(piece, from, to) {
  const name = PIECE_NAMES[piece.side][piece.type];
  const ff = fileLabel(piece.side, from.x);
  const tf = fileLabel(piece.side, to.x);
  const forward = piece.side === RED ? to.y < from.y : to.y > from.y;
  const dir = forward ? '进' : '退';
  if (from.x === to.x) return `${name}${ff}${dir}${Math.abs(to.y - from.y)}`;
  if (from.y === to.y) return `${name}${ff}平${tf}`;
  return `${name}${ff}${dir}${tf}`;
}

const PIECE_VALUE = { k: 12000, r: 900, c: 450, n: 400, b: 200, a: 200, p: 100 };
const MATE_SCORE = 90000;

// 三档人机难度：简单=只看一步偶尔走漏，普通=算你的应手，困难=三层搜索 + 护子争先
export const CHESS_DIFFICULTIES = [
  { id: 'easy', label: '简单', depth: 1, noise: 160, window: 120, delay: 320, note: '只看眼前一步，偶尔会白送子' },
  { id: 'normal', label: '普通', depth: 2, noise: 20, window: 18, delay: 380, note: '会算你的应手，能抓漏、会护子' },
  { id: 'hard', label: '困难', depth: 3, noise: 0, window: 0, delay: 420, note: '三层搜索，会抢先手、设陷阱、保子争先' },
];

export function findChessDifficulty(id) {
  return CHESS_DIFFICULTIES.find((d) => d.id === id) || CHESS_DIFFICULTIES[1];
}

// 位置分：越靠近对方九宫、越靠中路越有价值（side 用本方视角换算“前进格数”）
function positionalBonus(piece, x, y) {
  const adv = piece.side === RED ? ROWS - 1 - y : y;
  const center = Math.abs(x - 4);
  switch (piece.type) {
    case 'p': {
      let s = adv * 5;
      if (adv >= 5) s += (adv - 4) * 9 + (center <= 1 ? 14 : center === 2 ? 5 : 0);
      return s;
    }
    case 'n': return 24 - center * 6 + Math.min(adv, 7) * 3;
    case 'c': return 16 - center * 5 + Math.min(adv, 6) * 2;
    case 'r': return 12 - center * 2 + Math.min(adv, 6) * 2;
    case 'b': return adv <= 2 ? 14 : -10;
    case 'a': return adv <= 2 ? 12 : -8;
    case 'k': return adv <= 1 ? 10 : -14;
    default: return 0;
  }
}

function evaluateBoard(board, side) {
  let score = 0;
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const piece = board[y][x];
      if (!piece) continue;
      const value = PIECE_VALUE[piece.type] + positionalBonus(piece, x, y);
      score += piece.side === side ? value : -value;
    }
  }
  return score;
}

// 生成一方所有合法着法，吃子按子力从大到小排前面（提高剪枝效率）
function generateMoves(board, side) {
  const list = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const piece = board[y][x];
      if (!piece || piece.side !== side) continue;
      for (const mv of legalMovesFrom(board, x, y)) {
        const target = board[mv.y][mv.x];
        list.push({ from: { x, y }, to: { x: mv.x, y: mv.y }, cap: target ? target.type : null });
      }
    }
  }
  list.sort((a, b) => (b.cap ? PIECE_VALUE[b.cap] : 0) - (a.cap ? PIECE_VALUE[a.cap] : 0));
  return list;
}

// 负极大值搜索（alpha-beta），原地走子/回退，避免大量克隆棋盘
function negamax(board, side, depth, alpha, beta) {
  if (depth <= 0) return evaluateBoard(board, side);
  const moves = generateMoves(board, side);
  if (!moves.length) return -(MATE_SCORE - (4 - depth));
  let best = -Infinity;
  for (const mv of moves) {
    const moving = board[mv.from.y][mv.from.x];
    const captured = board[mv.to.y][mv.to.x];
    board[mv.to.y][mv.to.x] = moving;
    board[mv.from.y][mv.from.x] = null;
    const value = -negamax(board, other(side), depth - 1, -beta, -alpha);
    board[mv.from.y][mv.from.x] = moving;
    board[mv.to.y][mv.to.x] = captured;
    if (value > best) best = value;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

export function chooseChessAiMove(board, side = BLACK, difficulty = 'normal') {
  const cfg = findChessDifficulty(difficulty);
  const work = cloneBoard(board);
  const moves = generateMoves(work, side);
  if (!moves.length) return null;
  const scored = [];
  for (const mv of moves) {
    const moving = work[mv.from.y][mv.from.x];
    const captured = work[mv.to.y][mv.to.x];
    work[mv.to.y][mv.to.x] = moving;
    work[mv.from.y][mv.from.x] = null;
    let value = -negamax(work, other(side), Math.max(0, cfg.depth - 1), -Infinity, Infinity);
    work[mv.from.y][mv.from.x] = moving;
    work[mv.to.y][mv.to.x] = captured;
    value += Math.random() * cfg.noise;
    scored.push({ from: mv.from, to: mv.to, score: value });
  }
  scored.sort((a, b) => b.score - a.score);
  // 只在「与最优解分数相差不超过 window」的着法里随机挑，避免低难度瞎走丢子
  const best = scored[0].score;
  const pool = scored.filter((m) => m.score >= best - cfg.window);
  const pick = pool[Math.floor(Math.random() * pool.length)];
  return { from: { ...pick.from }, to: { ...pick.to } };
}

function newState() {
  return {
    board: createInitialBoard(),
    turn: RED,
    mode: 'pvp',
    difficulty: 'normal',
    aiTimer: null,
    aiThinking: false,
    selected: null,
    legalMoves: [],
    past: [],
    moves: [],
    lastMove: null,
    checkSide: null,
    over: false,
    winner: null,
    reason: '',
  };
}

// 棋盘线：9 条竖线 + 10 条横线 + 楚河汉界断线 + 双方九宫斜线 + 外框双线 + 兵炮位标记
// 坐标系 0..9 × 0..10，每格 1 单位，交叉点落在格心 (x+0.5, y+0.5)
export function boardGridSvg() {
  const pt = (i) => i + 0.5;
  const svg = [];
  for (let y = 0; y < ROWS; y++) {
    svg.push(`<line x1="0.5" y1="${pt(y)}" x2="8.5" y2="${pt(y)}"/>`);
  }
  for (let x = 0; x < COLS; x++) {
    if (x === 0 || x === COLS - 1) {
      svg.push(`<line x1="${pt(x)}" y1="0.5" x2="${pt(x)}" y2="9.5"/>`);
    } else {
      svg.push(`<line x1="${pt(x)}" y1="0.5" x2="${pt(x)}" y2="4.5"/>`);
      svg.push(`<line x1="${pt(x)}" y1="5.5" x2="${pt(x)}" y2="9.5"/>`);
    }
  }
  // 九宫斜线（黑方 0~2 行、红方 7~9 行，列 3~5）
  for (const top of [0, 7]) {
    const y1 = pt(top);
    const y2 = pt(top + 2);
    svg.push(`<line x1="3.5" y1="${y1}" x2="5.5" y2="${y2}"/>`);
    svg.push(`<line x1="5.5" y1="${y1}" x2="3.5" y2="${y2}"/>`);
  }
  // 外框（在棋线外侧再勾一圈，传统棋盘的“双线边”）
  svg.push('<rect x="0.16" y="0.16" width="8.68" height="9.68"/>');

  // 兵/卒与炮位的十字标记
  const marks = [];
  const addMark = (x, y) => {
    const px = pt(x);
    const py = pt(y);
    const gap = 0.45;
    const len = 0.1;
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        if (x === 0 && sx === -1) continue;
        if (x === COLS - 1 && sx === 1) continue;
        const cx = px + sx * gap;
        const cy = py + sy * gap;
        marks.push(`<path d="M${cx + sx * len} ${cy}H${cx}V${cy + sy * len}"/>`);
      }
    }
  };
  for (const x of [0, 2, 4, 6, 8]) { addMark(x, 3); addMark(x, 6); }
  for (const x of [1, 7]) { addMark(x, 2); addMark(x, 7); }
  return `<svg class="xq-grid" viewBox="0 0 9 10" preserveAspectRatio="none" aria-hidden="true" fill="none">
      <g stroke="currentColor" stroke-width="0.034" stroke-linecap="square">${svg.join('')}</g>
      <g stroke="currentColor" stroke-width="0.028" stroke-linecap="square" opacity="0.72">${marks.join('')}</g>
    </svg>`;
}

export function boardHtml(state) {
  const cells = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const piece = state.board[y][x];
      const isSel = !!state.selected && state.selected.x === x && state.selected.y === y;
      const isLegal = state.legalMoves.some((m) => m.x === x && m.y === y);
      const isLastFrom = !!state.lastMove && state.lastMove.from.x === x && state.lastMove.from.y === y;
      const isLastTo = !!state.lastMove && state.lastMove.to.x === x && state.lastMove.to.y === y;
      const isCheckedKing = !!state.checkSide && piece && piece.type === 'k' && piece.side === state.checkSide && !state.over;
      const inRiverGap = x >= 1 && x <= 7 && (y === 4 || y === 5);
      const cls = [
        'xq-cell',
        inRiverGap ? 'river-gap' : '',
        isSel ? 'selected' : '',
        isLegal ? 'legal' : '',
        isLastFrom ? 'last-from' : '',
        isLastTo ? 'last-to' : '',
        isCheckedKing ? 'in-check' : '',
      ].filter(Boolean).join(' ');
      const label = piece
        ? `${sideName(piece.side)}${PIECE_NAMES[piece.side][piece.type]}`
        : `第 ${y + 1} 行第 ${x + 1} 列`;
      let inner = '';
      if (piece) inner += `<span class="xq-piece side-${piece.side}">${PIECE_NAMES[piece.side][piece.type]}</span>`;
      if (isLegal) inner += piece ? '<span class="xq-capture"></span>' : '<span class="xq-dot"></span>';
      cells.push(`<button type="button" class="${cls}" data-x="${x}" data-y="${y}" aria-label="${escapeHtml(label)}">${inner}</button>`);
    }
  }
  return cells.join('');
}

function statusText(state) {
  if (state.over) {
    if (state.mode === 'ai') return state.winner === RED ? `你赢了！${state.reason}` : `AI 获胜 · ${state.reason}`;
    return `${sideName(state.winner)}胜 · ${state.reason}`;
  }
  if (state.mode === 'ai') {
    if (state.aiThinking) return 'AI 思考中…';
    if (state.checkSide === state.turn) return '你被将军！请应将';
    return state.turn === RED ? '轮到你走棋（红方）' : '轮到 AI 走棋（黑方）';
  }
  if (state.checkSide === state.turn) return `${sideName(state.turn)}被将军！请应将`;
  return `${sideName(state.turn)}走棋`;
}

export function rulesHtml() {
  return `
    <ul class="rules-list">
      <li><b>红先黑后：</b>红方在下、黑方在上，红方先走；点击自己的棋子查看可落点，再点击落点完成走子。</li>
      <li><b>走法要点：</b>车走直线、马走日（蹩马腿）、相/象走田（塞象眼、不过河）、炮翻山吃子、兵/卒过河前只向前、过河后可横走。</li>
      <li><b>九宫限制：</b>帅/将和仕/士只能在九宫内活动；将帅不能在同一直线上直接照面。</li>
      <li><b>胜负判定：</b>被将军且无法解将即「将死」判负；无子可动即「困毙」同样判负。</li>
      <li><b>本机双人：</b>同一台设备上红黑双方轮流走棋，支持悔棋与棋谱记录。</li>
      <li><b>人机对战：</b>你执红棋先行，AI 执黑棋，可在「简单 / 普通 / 困难」三档随时切换。简单只看一步、偶尔走漏；普通会算你的应手、抓漏护子；困难做三层搜索，会抢先手、设陷阱。切换难度不会打断当前对局。</li>
    </ul>`;
}

export function render() {
  const state = newState();
  try {
    const savedDiff = localStorage.getItem('cc_chess_diff');
    if (savedDiff && CHESS_DIFFICULTIES.some((d) => d.id === savedDiff)) state.difficulty = savedDiff;
  } catch (e) { /* 忽略隐私模式下的存储异常 */ }
  const html = `<div class="games-page xq-page">
    ${gamesTop('中国象棋', '红先黑后 · 完整走法校验 · 双人 / 三档人机', '可玩')}
    <div class="xq-layout">
      <section class="card xq-board-card">
        <div class="gm-toolbar">
          <div class="gm-modes" role="group" aria-label="对局模式">
            <button class="gm-mode xq-mode active" data-mode="pvp" type="button">${icon('users')}<span>双人</span></button>
            <button class="gm-mode xq-mode" data-mode="ai" type="button">${icon('bot')}<span>人机</span></button>
          </div>
          <span class="xq-mode-hint" id="xq-mode-hint"></span>
        </div>
        <div class="xq-diff-row" id="xq-diff-row" hidden>
          <span class="xq-diff-label">${icon('settings')} AI 难度</span>
          <div class="gm-modes xq-diffs" role="group" aria-label="AI 难度">
            ${CHESS_DIFFICULTIES.map((d) => `<button class="gm-mode xq-diff" data-diff="${d.id}" type="button">${d.label}</button>`).join('')}
          </div>
          <span class="xq-diff-note" id="xq-diff-note"></span>
        </div>
        <div class="xq-status-bar">
          <div class="xq-status-main">
            <span class="xq-turn-dot" id="xq-turn-dot"></span>
            <span class="xq-status-text" id="xq-status"></span>
          </div>
          <span class="xq-move-count" id="xq-move-count"></span>
        </div>
        <div class="xq-board-wrap">
          <div class="xq-board" id="xq-board" role="grid" aria-label="中国象棋棋盘"></div>
          <span class="xq-river-text left" aria-hidden="true">楚河</span>
          <span class="xq-river-text right" aria-hidden="true">汉界</span>
        </div>
        <div class="xq-controls">
          <button class="btn btn-ghost btn-sm" id="xq-undo" type="button">${icon('undo')}<span>悔棋</span></button>
          <button class="btn btn-primary btn-sm" id="xq-restart" type="button">${icon('refresh')}<span>重新开始</span></button>
        </div>
        <p class="games-note" id="xq-mode-note">${icon('info')} 同一台设备红黑双方轮流走棋。点击棋子会显示所有合法落点，绿点表示可走、红圈表示可吃子。</p>
      </section>
      <aside class="xq-side">
        <section class="card xq-log-card">
          <div class="xq-log-head">
            <h3>${icon('book')} 棋谱记录</h3>
            <span id="xq-log-count">0 步</span>
          </div>
          <ol class="xq-log" id="xq-log"></ol>
        </section>
        <section class="card xq-rules-card">
          ${rulesDetails('中国象棋 · 规则速查', rulesHtml(), true)}
        </section>
      </aside>
    </div>
  </div>`;

  return {
    html,
    mount(page) {
      const boardEl = page.querySelector('#xq-board');
      const statusEl = page.querySelector('#xq-status');
      const turnDot = page.querySelector('#xq-turn-dot');
      const countEl = page.querySelector('#xq-move-count');
      const logEl = page.querySelector('#xq-log');
      const logCount = page.querySelector('#xq-log-count');
      const undoBtn = page.querySelector('#xq-undo');
      const restartBtn = page.querySelector('#xq-restart');
      const modeBtns = Array.from(page.querySelectorAll('.xq-mode'));
      const modeHintEl = page.querySelector('#xq-mode-hint');
      const modeNoteEl = page.querySelector('#xq-mode-note');
      const diffRow = page.querySelector('#xq-diff-row');
      const diffNoteEl = page.querySelector('#xq-diff-note');
      const diffBtns = Array.from(page.querySelectorAll('.xq-diff'));
      const gridSvg = boardGridSvg();

      function cancelAi() {
        if (state.aiTimer) {
          clearTimeout(state.aiTimer);
          state.aiTimer = null;
        }
        state.aiThinking = false;
      }

      function scheduleAi() {
        if (state.mode !== 'ai' || state.over || state.turn !== BLACK) return;
        cancelAi();
        state.aiThinking = true;
        render();
        const cfg = findChessDifficulty(state.difficulty);
        state.aiTimer = setTimeout(() => {
          state.aiTimer = null;
          state.aiThinking = false;
          if (state.mode !== 'ai' || state.over || state.turn !== BLACK) {
            render();
            return;
          }
          const move = chooseChessAiMove(state.board, BLACK, state.difficulty);
          if (!move) {
            render();
            return;
          }
          applyMove(move.from, move.to);
        }, cfg.delay);
      }

      function renderLog() {
        logEl.innerHTML = state.moves.map((m, i) => `<li class="xq-log-item">
          <span class="xq-log-no">${i + 1}</span>
          <span class="xq-log-side side-${m.side}">${m.side === RED ? '红' : '黑'}</span>
          <span class="xq-log-text">${escapeHtml(m.notation)}</span>
          ${m.capture ? '<span class="xq-log-cap">吃</span>' : ''}
        </li>`).join('');
        logCount.textContent = `${state.moves.length} 步`;
        if (state.moves.length) logEl.scrollTop = logEl.scrollHeight;
      }

      function render() {
        boardEl.innerHTML = gridSvg + boardHtml(state);
        statusEl.textContent = statusText(state);
        statusEl.classList.toggle('check', !state.over && state.checkSide === state.turn);
        statusEl.classList.toggle('over', state.over);
        turnDot.className = `xq-turn-dot ${state.over ? 'over' : state.turn === RED ? 'red' : 'black'}`;
        countEl.textContent = `当前：${sideName(state.turn)}`;
        undoBtn.disabled = state.past.length === 0;
        modeBtns.forEach((btn) => btn.classList.toggle('active', btn.dataset.mode === state.mode));
        const cfg = findChessDifficulty(state.difficulty);
        const isAi = state.mode === 'ai';
        // 难度行常显：双人模式下也能先把档位挑好，切到人机立刻生效
        if (diffRow) diffRow.hidden = false;
        diffBtns.forEach((btn) => btn.classList.toggle('active', btn.dataset.diff === state.difficulty));
        if (diffNoteEl) diffNoteEl.textContent = isAi ? cfg.note : `${cfg.note}（切到人机模式后生效）`;
        if (modeHintEl) modeHintEl.textContent = isAi ? `你执红棋 · AI 执黑棋 · ${cfg.label}` : '同一设备轮流走棋';
        if (modeNoteEl) {
          modeNoteEl.innerHTML = isAi
            ? `${icon('info')} 人机模式：你执红棋先行，AI 执黑棋（当前${cfg.label}：${cfg.note}）；悔棋一次会回退到你的回合。`
            : `${icon('info')} 双人模式：同一台设备红黑双方轮流走棋。点击棋子会显示所有合法落点，绿点表示可走、红圈表示可吃子。`;
        }
        renderLog();
      }

      function selectPiece(x, y) {
        const moves = legalMovesFrom(state.board, x, y);
        state.selected = { x, y };
        state.legalMoves = moves;
        if (!moves.length) toast('这个棋子暂时无处可走', 'info', 1500);
        render();
      }

      function applyMove(from, to) {
        const piece = state.board[from.y][from.x];
        const captured = state.board[to.y][to.x];
        state.past.push({
          board: cloneBoard(state.board),
          turn: state.turn,
          moves: state.moves.slice(),
          lastMove: state.lastMove ? { from: { ...state.lastMove.from }, to: { ...state.lastMove.to } } : null,
          checkSide: state.checkSide,
          over: state.over,
          winner: state.winner,
          reason: state.reason,
        });
        state.board[to.y][to.x] = piece;
        state.board[from.y][from.x] = null;
        const notation = moveNotation(piece, from, to);
        state.moves.push({ side: piece.side, notation, capture: !!captured });
        state.lastMove = { from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y } };
        state.selected = null;
        state.legalMoves = [];

        const mover = piece.side;
        const opp = other(mover);
        const oppInCheck = isInCheck(state.board, opp);
        const oppHasMove = hasAnyLegalMove(state.board, opp);
        state.turn = opp;
        state.checkSide = oppInCheck ? opp : null;
        if (!oppHasMove) {
          state.over = true;
          state.winner = mover;
          state.reason = oppInCheck ? '将死' : '困毙';
        } else {
          state.over = false;
          state.winner = null;
          state.reason = '';
        }
        render();
        if (state.over) {
          if (state.mode === 'ai') {
            toast(state.winner === RED ? `你赢了！${state.reason}` : `AI 获胜（${state.reason}）`, state.winner === RED ? 'success' : 'error', 3600);
          } else {
            toast(`${sideName(mover)}胜！${state.reason}`, 'success', 3600);
          }
        } else if (state.checkSide === state.turn) {
          toast(`${sideName(state.turn)}被将军！`, 'error', 2200);
        }
        if (!state.over && state.mode === 'ai' && state.turn === BLACK) scheduleAi();
      }

      function onBoardClick(e) {
        const cell = e.target.closest('.xq-cell');
        if (!cell) return;
        const x = Number(cell.dataset.x);
        const y = Number(cell.dataset.y);
        if (state.over) {
          toast('本局已结束，点击「重新开始」再来一局吧', 'info', 1800);
          return;
        }
        if (state.mode === 'ai' && state.turn !== RED) {
          if (state.aiThinking) toast('AI 思考中，请稍候…', 'info', 1200);
          return;
        }
        const piece = state.board[y][x];
        if (state.selected) {
          const target = state.legalMoves.find((m) => m.x === x && m.y === y);
          if (target) {
            applyMove(state.selected, { x, y });
            return;
          }
          if (piece && piece.side === state.turn) {
            selectPiece(x, y);
            return;
          }
          state.selected = null;
          state.legalMoves = [];
          render();
          return;
        }
        if (!piece) return;
        if (piece.side !== state.turn) {
          toast(`现在是${sideName(state.turn)}走棋`, 'info', 1500);
          return;
        }
        selectPiece(x, y);
      }

      function popSnap() {
        const snap = state.past.pop();
        if (!snap) return;
        state.board = snap.board;
        state.turn = snap.turn;
        state.moves = snap.moves;
        state.lastMove = snap.lastMove;
        state.checkSide = snap.checkSide;
        state.over = snap.over;
        state.winner = snap.winner;
        state.reason = snap.reason;
        state.selected = null;
        state.legalMoves = [];
      }

      function undo() {
        if (!state.past.length) {
          toast('还没有可以悔的棋', 'info', 1500);
          return;
        }
        cancelAi();
        popSnap();
        if (state.mode === 'ai') {
          while (state.past.length && state.turn !== RED) popSnap();
          if (state.turn !== RED) state.turn = RED;
        }
        render();
      }

      function restart() {
        cancelAi();
        const mode = state.mode;
        const difficulty = state.difficulty;
        Object.assign(state, newState());
        state.mode = mode;
        state.difficulty = difficulty;
        render();
        toast('棋盘已重置，红方先行', 'success', 1600);
      }

      function setMode(mode) {
        const next = mode === 'ai' ? 'ai' : 'pvp';
        if (next === state.mode) return;
        cancelAi();
        state.mode = next;
        state.selected = null;
        state.legalMoves = [];
        render();
        if (next === 'ai' && !state.over && state.turn === BLACK) scheduleAi();
        toast(next === 'ai' ? `已切换为人机模式：你执红棋先行，AI 执黑棋（${findChessDifficulty(state.difficulty).label}难度）` : '已切换为双人模式', 'info', 2000);
      }

      function onModeClick(e) {
        const btn = e.target.closest('.xq-mode');
        if (!btn) return;
        setMode(btn.dataset.mode);
      }

      function setDifficulty(id) {
        const cfg = findChessDifficulty(id);
        if (cfg.id === state.difficulty) return;
        state.difficulty = cfg.id;
        try { localStorage.setItem('cc_chess_diff', cfg.id); } catch (e) { /* 忽略 */ }
        if (state.mode === 'ai' && !state.over && state.turn === BLACK) {
          scheduleAi();
        } else {
          render();
        }
        toast(`AI 难度已切换为「${cfg.label}」：${cfg.note}`, 'info', 2000);
      }

      function onDiffClick(e) {
        const btn = e.target.closest('.xq-diff');
        if (!btn) return;
        setDifficulty(btn.dataset.diff);
      }

      boardEl.addEventListener('click', onBoardClick);
      undoBtn.addEventListener('click', undo);
      restartBtn.addEventListener('click', restart);
      modeBtns.forEach((btn) => btn.addEventListener('click', onModeClick));
      diffBtns.forEach((btn) => btn.addEventListener('click', onDiffClick));

      render();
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
