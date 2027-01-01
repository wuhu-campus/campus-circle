// 人机难度：所有「单机 / 人机」桌游共用这一套三档设置（象棋、国际象棋、五子棋、斗地主、掼蛋）
//
// 统一口径（重要，别各写一套）：
//   - 出现页面：一律在对局页（进入游戏后的页面），不藏在设置弹窗或对局前页面里
//   - 出现位置：卡片顶部第一块内容——「双人 / 人机」模式行下方、状态条与棋盘/牌桌之前
//   - 常显：双人模式下也显示，说明文案补一句「切到人机后生效」，避免用户以为没有难度选项
//   - 外观：统一用 .ai-diff-row / .ai-diff-label / .ai-diffs / .ai-diff / .ai-diff-note
//
// 这里只负责「UI + 记档」：
//   - 每个游戏用 readAiLevel(gameId) 读出上次选的档位（localStorage: cc_ai_level:<gameId>）
//   - aiLevelRowHtml(gameId) 输出一行「AI 难度：简单 / 普通 / 困难」按钮
//   - 具体强弱由各游戏自己的 AI 函数按 level 实现
//
// 用法（各游戏 render 里）：
//   const diff = bindAiLevelRow(page, 'gomoku', (level) => { state.level = level; ... });
//   diff.sync(state.level, { ai: state.mode === 'ai' });   // 渲染后同步选中态、说明与「切到人机后生效」提示

import { icon } from '../ui.js';

export const AI_LEVELS = [
  { id: 'easy', label: '简单' },
  { id: 'normal', label: '普通' },
  { id: 'hard', label: '困难' },
];

/** 每款游戏的档位说明（按钮旁边那行小字）。 */
const LEVEL_NOTES = {
  chess: {
    easy: '只看眼前一步，偶尔会白送子',
    normal: '会算你的应手，能抓漏、会护子',
    hard: '三层搜索，会抢先手、设陷阱、保子争先',
  },
  intlchess: {
    easy: '只看一步、常走漏，适合熟悉规则',
    normal: '会算你的应手、抓漏护子',
    hard: '三层搜索，会抢先手、设战术陷阱',
  },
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

/** 老版本的档位记档键，升级时自动迁移到统一的 cc_ai_level:<gameId>。 */
const LEGACY_KEYS = {
  chess: 'cc_chess_diff',
  intlchess: 'cc_intlchess_diff',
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
    const legacyKey = LEGACY_KEYS[gameId];
    const legacy = legacyKey ? localStorage.getItem(legacyKey) : null;
    if (legacy && AI_LEVELS.some((l) => l.id === legacy)) {
      localStorage.setItem(`cc_ai_level:${gameId}`, legacy);
      return legacy;
    }
  } catch (_) { /* 隐私模式下忽略 */ }
  return 'normal';
}

export function saveAiLevel(gameId, id) {
  try { localStorage.setItem(`cc_ai_level:${gameId}`, id); } catch (_) { /* 忽略 */ }
}

/** 一行难度按钮：默认常显（只有显式 hidden: true 才隐藏，避免又变成「只在人机模式出现」）。 */
export function aiLevelRowHtml(gameId, opts = {}) {
  const label = opts.label || 'AI 难度';
  const hidden = opts.hidden === true;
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
 * @returns {{sync:(level:string, opts?:{ai?:boolean})=>void, show:(visible:boolean)=>void, row:Element|null}}
 */
export function bindAiLevelRow(page, gameId, onChange) {
  const row = page.querySelector('#ai-diff-row');
  const noteEl = page.querySelector('#ai-diff-note');
  const btns = Array.from(page.querySelectorAll('[data-ai-diff]'));

  /** ai=false 表示当前是双人模式：说明后面补一句，告诉用户切到人机就生效。 */
  const sync = (level, opts = {}) => {
    const cfg = findAiLevel(gameId, level);
    btns.forEach((btn) => btn.classList.toggle('active', btn.dataset.aiDiff === cfg.id));
    if (noteEl) {
      const tail = opts.ai === false ? '（切到人机模式后生效）' : '';
      noteEl.textContent = `${cfg.note}${tail}`;
    }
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
