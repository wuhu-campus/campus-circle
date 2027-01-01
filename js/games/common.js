// 桌游模块公共小工具：页头、规则折叠面板、洗牌

import { icon, escapeHtml } from '../ui.js';

export function gamesTop(title, subtitle, tag = '') {
  return `<div class="games-top">
    <a class="icon-btn" href="#/games" aria-label="返回桌游中心" title="返回桌游中心">${icon('back')}</a>
    <div class="games-top-title">
      <h1>${escapeHtml(title)}</h1>
      ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}
    </div>
    ${tag ? `<span class="games-top-tag">${escapeHtml(tag)}</span>` : ''}
  </div>`;
}

export function rulesDetails(title, bodyHtml, open = false) {
  return `<details class="rules-details"${open ? ' open' : ''}>
    <summary>${icon('book')}<span>${escapeHtml(title)}</span><span class="rules-chev">${icon('next')}</span></summary>
    <div class="rules-body">${bodyHtml}</div>
  </details>`;
}

export function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
