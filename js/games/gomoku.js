// 五子棋：15×15 标准棋盘，双人对弈 / 三档难度人机，五连胜负与平局判定、悔棋重开

import { icon, escapeHtml, toast } from '../ui.js';
import { gamesTop, rulesDetails } from './common.js';
import { aiLevelRowHtml, bindAiLevelRow, readAiLevel, findAiLevel } from './ai-difficulty.js';

export const SIZE = 15;
export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = 2;
const DIRS = [[1, 0], [0, 1], [1, 1], [1, -1]];
const STAR_POINTS = new Set(['3,3', '11,3', '3,11', '11,11', '7,7']);

export function inBounds(x, y) { return x >= 0 && x < SIZE && y >= 0 && y < SIZE; }
export function emptyBoard() { return Array.from({ length: SIZE }, () => Array(SIZE).fill(EMPTY)); }
export function stoneName(player) { return player === BLACK ? '黑棋' : '白棋'; }
export function otherStone(player) { return player === BLACK ? WHITE : BLACK; }

export function checkWin(board, x, y, player) {
  for (const [dx, dy] of DIRS) {
    const cells = [{ x, y }];
    for (const sign of [1, -1]) {
      let nx = x + dx * sign;
      let ny = y + dy * sign;
      while (inBounds(nx, ny) && board[ny][nx] === player) {
        cells.push({ x: nx, y: ny });
        nx += dx * sign;
        ny += dy * sign;
      }
    }
    if (cells.length >= 5) return cells;
  }
  return null;
}

function lineScore(count, openEnds) {
  if (count >= 5) return 1000000;
  if (count === 4) return openEnds === 2 ? 100000 : openEnds === 1 ? 12000 : 0;
  if (count === 3) return openEnds === 2 ? 9000 : openEnds === 1 ? 900 : 0;
  if (count === 2) return openEnds === 2 ? 500 : openEnds === 1 ? 80 : 0;
  if (count === 1) return openEnds === 2 ? 20 : openEnds === 1 ? 5 : 0;
  return 0;
}

// 假设 player 落在 (x,y) 后，四个方向形成的棋型总分
function pointScore(board, x, y, player) {
  let total = 0;
  let maxScore = 0;
  for (const [dx, dy] of DIRS) {
    let count = 1;
    let openEnds = 0;
    for (const sign of [1, -1]) {
      let nx = x + dx * sign;
      let ny = y + dy * sign;
      while (inBounds(nx, ny) && board[ny][nx] === player) {
        count++;
        nx += dx * sign;
        ny += dy * sign;
      }
      if (inBounds(nx, ny) && board[ny][nx] === EMPTY) openEnds++;
    }
    const score = lineScore(count, openEnds);
    total += score;
    if (score > maxScore) maxScore = score;
  }
  return maxScore + total * 0.2;
}

function hasNeighbor(board, x, y, radius = 2) {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (!dx && !dy) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (inBounds(nx, ny) && board[ny][nx] !== EMPTY) return true;
    }
  }
  return false;
}

const WIN_SCORE = 500000; // pointScore 里「连五」那一档的量级，用来判断一步成五

function neighborsAll(board, radius = 2) {
  const out = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (board[y][x] !== EMPTY) continue;
      if (!hasNeighbor(board, x, y, radius)) continue;
      out.push({ x, y });
    }
  }
  return out;
}

/** 某一方在盘面上的最强一手（困难档判断「对手下一步的杀招」用）。 */
function bestPointScore(board, player) {
  const cells = neighborsAll(board, 2);
  let best = 0;
  for (const c of cells) {
    const s = pointScore(board, c.x, c.y, player);
    if (s > best) best = s;
  }
  return best;
}

/**
 * AI 选点。
 * @param {number[][]} board
 * @param {number} player 执哪色
 * @param {'easy'|'normal'|'hard'} level 难度
 */
export function chooseAiMove(board, player = WHITE, level = 'normal') {
  const me = player === BLACK ? BLACK : WHITE;
  const foe = me === BLACK ? WHITE : BLACK;
  let hasStone = false;
  for (let y = 0; y < SIZE && !hasStone; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (board[y][x] !== EMPTY) { hasStone = true; break; }
    }
  }
  if (!hasStone) return { x: 7, y: 7 };

  const pool = neighborsAll(board, 2);
  if (!pool.length) {
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if (board[y][x] === EMPTY) return { x, y };
      }
    }
    return null;
  }

  const lv = findAiLevel('gomoku', level).id;
  const weight = lv === 'easy'
    ? { attack: 1, defense: 0.35 }
    : (lv === 'hard' ? { attack: 1.15, defense: 1 } : { attack: 1.15, defense: 1 });
  const candidates = pool.map(({ x, y }) => {
    const attack = pointScore(board, x, y, me);
    const defense = pointScore(board, x, y, foe);
    return { x, y, attack, defense, score: attack * weight.attack + defense * weight.defense };
  });
  candidates.sort((a, b) => b.score - a.score);

  // 简单：只看自己进攻，防守很弱，且常在不同落点之间犹豫
  if (lv === 'easy') {
    const top = candidates.slice(0, 5);
    return top[Math.floor(Math.random() * top.length)];
  }

  // 困难：按「成五 → 自己的活四 → 封对手的活四 → 攻守兼备」的战法顺序走
  if (lv === 'hard') {
    const wins = candidates.filter((c) => c.attack >= WIN_SCORE);
    if (wins.length) return wins[Math.floor(Math.random() * wins.length)];
    const blocks = candidates.filter((c) => c.defense >= WIN_SCORE);
    if (blocks.length) return blocks[Math.floor(Math.random() * blocks.length)];

    // 我自己能做出活三 —— 先手在我，逼对手来堵，别急着替他防
    const myFour = candidates.filter((c) => c.attack >= 100000);
    if (myFour.length) {
      myFour.sort((a, b) => (b.attack + b.defense) - (a.attack + a.defense));
      return myFour[0];
    }
    // 对手能做出活四 —— 必须堵住那个点，顺便挑一个攻守都还行的
    const foeFour = candidates.filter((c) => c.defense >= 100000);
    if (foeFour.length) {
      foeFour.sort((a, b) => b.attack - a.attack);
      return foeFour[0];
    }

    // 其余局面：先按普通档的攻守评分取最优，分数咬得紧的那几手再算一层
    // 「我下这步 → 对手最强应手 → 那时谁的威胁手数更多」，避免同分随手乱走
    const threatCount = (player) => neighborsAll(board, 1)
      .filter((p) => pointScore(board, p.x, p.y, player) >= 9000).length;
    const rated = candidates.slice(0, 12).map((c) => {
      const pair = Math.min(c.attack, c.defense);
      board[c.y][c.x] = me;
      const mine = threatCount(me);
      board[c.y][c.x] = EMPTY;
      return {
        x: c.x,
        y: c.y,
        attack: c.attack,
        defense: c.defense,
        score: c.attack * 1.15 + c.defense + pair * 0.4 + (mine >= 2 ? 4000 : 0),
      };
    });
    rated.sort((a, b) => b.score - a.score);
    if (rated.length <= 1) return rated[0] || candidates[0];
    const cutoff = rated[0].score * 0.97;
    const shortlist = rated.filter((c) => c.score >= cutoff).slice(0, 3);

    let best = null;
    for (const c of shortlist) {
      board[c.y][c.x] = me;
      let reply = null;
      for (const p of neighborsAll(board, 1)) {
        const s = pointScore(board, p.x, p.y, foe) * 1.15 + pointScore(board, p.x, p.y, me);
        if (!reply || s > reply.s) reply = { x: p.x, y: p.y, s };
      }
      let after = threatCount(me);
      if (reply) {
        board[reply.y][reply.x] = foe;
        after = threatCount(me) - threatCount(foe);
        board[reply.y][reply.x] = EMPTY;
      }
      board[c.y][c.x] = EMPTY;
      const score = c.score + after * 300;
      if (!best || score > best.score) best = { x: c.x, y: c.y, score };
    }
    return best || rated[0];
  }

  // 普通：会封冲四、堵活三，但只看当前这一手、也不盯着自己的活三做文章，
  // 落点在「评分接近最优」的几手里随机，所以偶尔会放掉你的一步好棋（人性化的失误空间）
  const topScore = candidates[0].score;
  const near = candidates.filter((c) => c.score >= topScore * 0.92);
  return near[Math.floor(Math.random() * near.length)];
}

export function rulesHtml() {
  return `
    <ul class="rules-list">
      <li><b>基本规则：</b>黑棋先行，双方轮流在 15×15 棋盘的空交叉点落子，先在横、竖、斜任意方向连成 5 子（含 5 子以上）的一方获胜。</li>
      <li><b>平局：</b>棋盘全部落满仍未分出胜负时判为平局。</li>
      <li><b>双人模式：</b>黑白双方在同一台设备上轮流落子。</li>
      <li><b>人机模式：</b>你执黑棋先行，AI 执白棋。人机分「简单 / 普通 / 困难」三档：简单只看眼前、防守很弱；普通会封冲四、堵活三；困难会先算成五、必封你的杀招，还会算你下完之后的应手。切档不会打断当前对局。</li>
      <li><b>操作：</b>点击棋盘交叉点落子；支持悔棋（人机模式一次悔两步回到你的回合）与重新开始。</li>
    </ul>`;
}

function newState() {
  return {
    board: emptyBoard(),
    turn: BLACK,
    mode: 'pvp',
    level: readAiLevel('gomoku'),
    history: [],
    result: null,
    aiTimer: null,
    aiThinking: false,
    aiMove: null,
  };
}

export function boardHtml(state) {
  const winKeys = new Set((state.result && state.result.line ? state.result.line : []).map((c) => `${c.x},${c.y}`));
  const last = state.history.length ? state.history[state.history.length - 1] : null;
  const cells = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const v = state.board[y][x];
      const key = `${x},${y}`;
      const cls = [
        'gm-cell',
        STAR_POINTS.has(key) ? 'star' : '',
        winKeys.has(key) ? 'win' : '',
        last && last.x === x && last.y === y ? 'last' : '',
        v === BLACK ? 'has-black' : v === WHITE ? 'has-white' : '',
      ].filter(Boolean).join(' ');
      const inner = v === EMPTY ? '' : `<span class="gm-stone ${v === BLACK ? 'black' : 'white'}"></span>`;
      const label = v === EMPTY ? `空位 ${x + 1},${y + 1}` : `${stoneName(v)} ${x + 1},${y + 1}`;
      cells.push(`<button type="button" class="${cls}" data-x="${x}" data-y="${y}" aria-label="${escapeHtml(label)}">${inner}</button>`);
    }
  }
  return cells.join('');
}

export function render() {
  const state = newState();
  const html = `<div class="games-page gm-page">
    ${gamesTop('五子棋', '15×15 标准棋盘 · 双人 / 三档人机', '可玩')}
    <div class="gm-layout">
      <section class="card gm-board-card">
        <div class="gm-toolbar">
          <div class="gm-modes" role="group" aria-label="对局模式">
            <button class="gm-mode active" data-mode="pvp" type="button">${icon('users')}<span>双人</span></button>
            <button class="gm-mode" data-mode="ai" type="button">${icon('bot')}<span>人机</span></button>
          </div>
          <span class="gm-move-count" id="gm-move-count">第 0 手</span>
        </div>
        ${aiLevelRowHtml('gomoku')}
        <div class="gm-status-bar">
          <span class="gm-turn-stone black" id="gm-turn-stone"></span>
          <span class="gm-status-text" id="gm-status"></span>
        </div>
        <div class="gm-board-wrap">
          <div class="gm-board" id="gm-board" role="grid" aria-label="五子棋棋盘"></div>
        </div>
        <div class="gm-controls">
          <button class="btn btn-ghost btn-sm" id="gm-undo" type="button">${icon('undo')}<span>悔棋</span></button>
          <button class="btn btn-primary btn-sm" id="gm-restart" type="button">${icon('refresh')}<span>重新开始</span></button>
        </div>
        <p class="games-note" id="gm-mode-hint">${icon('info')} 双人模式：黑棋先行，双方轮流点击棋盘落子。</p>
      </section>
      <aside class="gm-side">
        <section class="card gm-rules-card">
          ${rulesDetails('五子棋 · 规则速查', rulesHtml(), true)}
        </section>
        <section class="card gm-tip-card">
          <h3>${icon('sparkles')} 小提示</h3>
          <ul class="gm-tips">
            <li>进攻时多制造「活三」「活四」，让对手顾此失彼。</li>
            <li>防守时优先封堵对手的两端开口，别只堵一头。</li>
            <li>人机模式中 AI 落子约有 0.3 秒思考延迟，期间请稍候。</li>
          </ul>
        </section>
      </aside>
    </div>
  </div>`;

  return {
    html,
    mount(page) {
      const boardEl = page.querySelector('#gm-board');
      const statusEl = page.querySelector('#gm-status');
      const turnStoneEl = page.querySelector('#gm-turn-stone');
      const moveCountEl = page.querySelector('#gm-move-count');
      const hintEl = page.querySelector('#gm-mode-hint');
      const undoBtn = page.querySelector('#gm-undo');
      const restartBtn = page.querySelector('#gm-restart');
      const modeBtns = Array.from(page.querySelectorAll('.gm-mode[data-mode]'));
      const diff = bindAiLevelRow(page, 'gomoku', (level, cfg) => {
        state.level = level;
        if (state.mode === 'ai' && !state.result && state.turn === WHITE) scheduleAi();
        else render();
        toast(`AI 难度已切换为「${cfg.label}」：${cfg.note}`, 'info', 2200);
      });

      function cancelAi() {
        if (state.aiTimer) {
          clearTimeout(state.aiTimer);
          state.aiTimer = null;
        }
        state.aiThinking = false;
        state.aiMove = null;
      }

      function statusText() {
        if (state.result) {
          if (state.result.winner === EMPTY) return '棋盘已满，平局！';
          if (state.mode === 'ai') {
            return state.result.winner === BLACK ? '你赢了！黑棋五子连珠' : 'AI 获胜，白棋五子连珠';
          }
          return `${stoneName(state.result.winner)}获胜！五子连珠`;
        }
        if (state.mode === 'ai') {
          if (state.aiThinking) return 'AI 思考中…';
          return state.turn === BLACK ? '轮到你落子（黑棋）' : '轮到 AI 落子（白棋）';
        }
        return `轮到${stoneName(state.turn)}落子`;
      }

      function render() {
        boardEl.innerHTML = boardHtml(state);
        statusEl.textContent = statusText();
        statusEl.classList.toggle('win', !!state.result);
        const dotPlayer = state.result
          ? (state.result.winner || BLACK)
          : state.turn;
        turnStoneEl.className = `gm-turn-stone ${dotPlayer === BLACK ? 'black' : 'white'} ${state.result ? 'done' : ''}`;
        moveCountEl.textContent = `第 ${state.history.length} 手`;
        undoBtn.disabled = state.history.length === 0;
        modeBtns.forEach((btn) => btn.classList.toggle('active', btn.dataset.mode === state.mode));
        const cfg = findAiLevel('gomoku', state.level);
        // 难度行常显（与其他单机桌游同一位置：模式行下方、棋盘之前）
        diff.show(true);
        diff.sync(state.level, { ai: state.mode === 'ai' });
        hintEl.innerHTML = state.mode === 'ai'
          ? `${icon('info')} 人机模式：你执黑棋先行，AI 执白棋（当前${cfg.label}：${cfg.note}）；悔棋一次会回退到你的回合。`
          : `${icon('info')} 双人模式：黑棋先行，双方轮流点击棋盘落子（已选${cfg.label}：${cfg.note}，切到人机后生效）。`;
        hintEl.dataset.mode = state.mode;
      }

      function announce(result) {
        if (!result) return;
        if (result.winner === EMPTY) {
          toast('棋盘已满，本局平局！', 'info', 3000);
        } else if (state.mode === 'ai') {
          toast(result.winner === BLACK ? '五子连珠，你赢了！' : 'AI 五子连珠，本局你输了', result.winner === BLACK ? 'success' : 'error', 3200);
        } else {
          toast(`${stoneName(result.winner)}五子连珠，获胜！`, 'success', 3200);
        }
      }

      function scheduleAi() {
        if (state.mode !== 'ai' || state.result || state.turn !== WHITE) return;
        cancelAi();
        state.aiThinking = true;
        render();
        const delay = state.level === 'hard' ? 460 : state.level === 'easy' ? 220 : 320;
        state.aiTimer = setTimeout(() => {
          state.aiTimer = null;
          state.aiThinking = false;
          if (state.mode !== 'ai' || state.result || state.turn !== WHITE) {
            render();
            return;
          }
          const move = chooseAiMove(state.board, WHITE, state.level);
          state.aiMove = move;
          render();
          if (move) placeStone(move.x, move.y, WHITE);
          else render();
        }, delay);
      }

      function placeStone(x, y, player) {
        if (state.result) return false;
        if (!inBounds(x, y) || state.board[y][x] !== EMPTY) return false;
        if (player !== state.turn) return false;
        state.board[y][x] = player;
        state.history.push({ x, y, player });
        const line = checkWin(state.board, x, y, player);
        if (line) {
          state.result = { winner: player, line };
        } else if (state.history.length >= SIZE * SIZE) {
          state.result = { winner: EMPTY, line: [] };
        } else {
          state.turn = player === BLACK ? WHITE : BLACK;
        }
        state.aiMove = null;
        render();
        if (state.result) {
          announce(state.result);
        } else if (state.mode === 'ai' && state.turn === WHITE) {
          scheduleAi();
        }
        return true;
      }

      function onBoardClick(e) {
        const cell = e.target.closest('.gm-cell');
        if (!cell) return;
        if (state.result) {
          toast('本局已结束，点击「重新开始」再来一局吧', 'info', 1800);
          return;
        }
        if (state.mode === 'ai' && state.turn === WHITE) {
          if (state.aiThinking) toast('AI 思考中，请稍候…', 'info', 1200);
          return;
        }
        const x = Number(cell.dataset.x);
        const y = Number(cell.dataset.y);
        if (state.board[y][x] !== EMPTY) return;
        placeStone(x, y, state.turn);
      }

      function popOne() {
        const last = state.history.pop();
        if (!last) return;
        state.board[last.y][last.x] = EMPTY;
        state.turn = last.player;
      }

      function undo() {
        if (!state.history.length) {
          toast('还没有落子可以悔棋', 'info', 1500);
          return;
        }
        cancelAi();
        state.result = null;
        if (state.mode === 'ai') {
          popOne();
          while (state.history.length && state.turn !== BLACK) popOne();
          // 若回退后轮到白棋（理论上不会出现），补回一步保持玩家回合
          if (state.turn !== BLACK) state.turn = BLACK;
        } else {
          popOne();
        }
        render();
      }

      function restart() {
        cancelAi();
        const mode = state.mode;
        const level = state.level;
        Object.assign(state, newState());
        state.mode = mode;
        state.level = level;
        render();
        toast('棋盘已重置，黑棋先行', 'success', 1600);
      }

      function setMode(mode) {
        const next = mode === 'ai' ? 'ai' : 'pvp';
        if (next === state.mode) return;
        cancelAi();
        state.mode = next;
        render();
        if (next === 'ai' && !state.result && state.turn === WHITE) scheduleAi();
        toast(next === 'ai'
          ? `已切换为人机模式：你执黑，AI 执白（${findAiLevel('gomoku', state.level).label}难度）`
          : '已切换为双人模式', 'info', 2000);
      }

      function onModeClick(e) {
        const btn = e.target.closest('.gm-mode[data-mode]');
        if (!btn) return;
        setMode(btn.dataset.mode);
      }

      boardEl.addEventListener('click', onBoardClick);
      undoBtn.addEventListener('click', undo);
      restartBtn.addEventListener('click', restart);
      modeBtns.forEach((btn) => btn.addEventListener('click', onModeClick));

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
