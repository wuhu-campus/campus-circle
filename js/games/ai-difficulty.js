// 人机难度：除象棋外，还有几个人机对局（五子棋 / 斗地主 / 掼蛋）共用这一套三档设置
//
// 这里只负责「UI + 记档」：
//   - 每个游戏用 readAiLevel(gameId) 读出上次选的档位（localStorage: cc_ai_level:<gameId>）
//   - aiLevelRowHtml(gameId) 输出一行「AI 难度：简单 / 普通 / 困难」按钮，样式与象棋那行一致
//   - 具体强弱由各游戏自己的 AI 函数按 level 实现
//
// 用法（各游戏 render 里）：
//   const diff = bindAiLevelRow(page, 'gomoku', (level) => { state.level = level; ... });
//   diff.sync(state.level);   // 渲染后同步选中态与说明文案

import { icon } from '../ui.js';

export const AI_LEVELS = [
  { id: 'easy', label: '简单' },
  { id: 'normal', label: '普通' },
  { id: 'hard', label: '困难' },
];

/** 每款游戏的档位说明（按钮旁边那行小字）。 */
const LEVEL_NOTES = {
  gomoku: {
    easy: '只看眼前一两步，偶尔漏防你的活三',
    normal: '会封冲四、堵活三，接近一般人水平',
    hard: '会抢先做成五、必封你的活四，还算得清你下一手',
  },
  doudizhu: {
    easy: '出牌随意，很少配合队友，不轻易用炸弹',
    normal: '会压牌、会喂队友，关键时刻用炸弹',
    hard: '按剩牌算张数、留手数抢先手，对手快走完必压',
  },
  guandan: {
    easy: '随手接牌，不太讲究与对家的配合',
    normal: '会配合对家、留炸弹防身',
    hard: '控手数抢头游，按对手剩牌决定压不压',
  },
};

export function findAiLevel(gameId, id) {
  const notes = LEVEL_NOTES[gameId] || {};
  const found = AI_LEVELS.find((l) => l.id === id) || AI_LEVELS[1];
  return { ...found, note: notes[found.id] || '' };
}

/** 读取上次选的档位，读不到就回退到「普通」。 */
export function readAiLevel(gameId) {
  try {
    const saved = localStorage.getItem(`cc_ai_level:${gameId}`);
    if (saved && AI_LEVELS.some((l) => l.id === saved)) return saved;
  } catch (_) { /* 隐私模式下忽略 */ }
  return 'normal';
}

export function saveAiLevel(gameId, id) {
  try { localStorage.setItem(`cc_ai_level:${gameId}`, id); } catch (_) { /* 忽略 */ }
}

/** 一行难度按钮（默认隐藏，由各游戏按是否有 AI 显示/隐藏）。 */
export function aiLevelRowHtml(gameId, opts = {}) {
  const label = opts.label || 'AI 难度';
  const hidden = opts.hidden !== false;
  const buttons = AI_LEVELS
    .map((l) => `<button class="gm-mode ai-diff" data-ai-diff="${l.id}" type="button">${l.label}</button>`)
    .join('');
  return `<div class="ai-diff-row" id="ai-diff-row"${hidden ? ' hidden' : ''}>
    <span class="ai-diff-label">${icon('settings')} ${label}</span>
    <div class="gm-modes ai-diffs" role="group" aria-label="${label}">${buttons}</div>
    <span class="ai-diff-note" id="ai-diff-note"></span>
  </div>`;
}

/**
 * 绑定难度行。
 * @param {ParentNode} page 页面根节点
 * @param {string} gameId
 * @param {(level:string, cfg:object)=>void} onChange 切换档位回调
 * @returns {{sync:(level:string)=>void, show:(visible:boolean)=>void, row:Element|null}}
 */
export function bindAiLevelRow(page, gameId, onChange) {
  const row = page.querySelector('#ai-diff-row');
  const noteEl = page.querySelector('#ai-diff-note');
  const btns = Array.from(page.querySelectorAll('[data-ai-diff]'));

  const sync = (level) => {
    const id = findAiLevel(gameId, level).id;
    btns.forEach((btn) => btn.classList.toggle('active', btn.dataset.aiDiff === id));
    if (noteEl) noteEl.textContent = findAiLevel(gameId, id).note;
  };

  btns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.aiDiff;
      saveAiLevel(gameId, id);
      sync(id);
      if (typeof onChange === 'function') onChange(id, findAiLevel(gameId, id));
    });
  });

  return {
    row,
    sync,
    show(visible) { if (row) row.hidden = !visible; },
  };
}
