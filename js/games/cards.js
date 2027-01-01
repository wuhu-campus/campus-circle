// 扑克牌公共渲染：斗地主与掼蛋共用牌面样式

import { escapeHtml } from '../ui.js';

export const SUITS = {
  S: { sym: '♠', red: false, name: '黑桃' },
  H: { sym: '♥', red: true, name: '红桃' },
  C: { sym: '♣', red: false, name: '梅花' },
  D: { sym: '♦', red: true, name: '方块' },
};

export function cardAria(card) {
  if (card.joker) return card.joker === 2 ? '大王' : '小王';
  const s = SUITS[card.suit] || { sym: '', name: '手牌' };
  return `${s.name}${card.label || ''}`;
}

export function cardColorCls(card) {
  if (!card) return '';
  if (card.joker) return card.joker === 2 ? 'pc-red' : 'pc-black';
  const suit = SUITS[card.suit];
  return suit && suit.red ? 'pc-red' : 'pc-black';
}

export function cardFaceHtml(card) {
  if (card.joker) {
    const big = card.joker === 2;
    return `<span class="pc-joker ${big ? 'pc-red' : 'pc-black'}">
      <b>${big ? '大' : '小'}</b><i>王</i><em>JOKER</em>
    </span>`;
  }
  const suit = SUITS[card.suit] || SUITS.S;
  const color = suit.red ? 'pc-red' : 'pc-black';
  return `<span class="pc-corner ${color}"><b>${escapeHtml(card.label || '')}</b><i>${suit.sym}</i></span>
    <span class="pc-center ${color}">${suit.sym}</span>`;
}

export function cardHtml(card, opts = {}) {
  const tag = opts.tag || 'button';
  const cls = ['pc-card', cardColorCls(card), opts.className || ''].filter(Boolean).join(' ');
  const attrs = [];
  if (tag === 'button') {
    attrs.push('type="button"');
    if (opts.disabled) attrs.push('disabled');
  }
  if (card && card.id != null) attrs.push(`data-card-id="${escapeHtml(card.id)}"`);
  if (opts.title) attrs.push(`title="${escapeHtml(opts.title)}"`);
  attrs.push(`aria-label="${escapeHtml(cardAria(card))}"`);
  const inner = cardFaceHtml(card);
  return `<${tag} class="${cls}" ${attrs.join(' ')}>${inner}</${tag}>`;
}

export function cardBackHtml(opts = {}) {
  const cls = ['pc-card', 'pc-back', opts.className || ''].filter(Boolean).join(' ');
  return `<span class="${cls}" aria-hidden="true"><span class="pc-back-pattern"></span></span>`;
}

// ---------------------------------------------------------------------------
// 手牌自适应间距：牌多时自动收紧重叠，牌少时自动放宽。
// 掼蛋 27 张在手牌区固定 -30px 重叠下会被裁掉一大半，只露出 6px 的左上角。
// 用法：手牌 innerHTML 写完后调用一次；窗口 resize 时可再调。
// ---------------------------------------------------------------------------
export function fitHandSpacing(handEl, opts = {}) {
  if (!handEl) return;
  const { minStep = 11, ratio = 0.42 } = opts;
  const cards = Array.from(handEl.querySelectorAll('[data-card-id]'));
  if (cards.length < 2) {
    cards.forEach((el) => { el.style.marginLeft = '0px'; });
    return;
  }
  const cw = cards[0].offsetWidth || 0;
  const avail = handEl.clientWidth || 0;
  if (!cw || !avail) return;
  const natural = Math.max(minStep, Math.round(cw * ratio));
  const fit = (avail - cw) / (cards.length - 1);
  const step = Math.max(minStep, Math.min(natural, Math.floor(fit)));
  const margin = step - cw;
  cards.forEach((el, i) => {
    el.style.marginLeft = i === 0 ? '0px' : `${margin}px`;
  });
}

// ---------------------------------------------------------------------------
// 手牌滑动多选：按住左键横向/纵向滑过一串牌，一次性选中（或取消）这一段
// 用法：
//   enableCardDragSelect(handEl, {            // 手牌容器常驻时
//     handSelector: '#ddz-hand',              // 或者：容器每次重绘都换新时，传选择器
//     enabled: () => true,                    // 当前是否允许选牌
//     selectedIds: () => new Set(),           // 返回当前已选 id 集合
//     setSelected: (set) => {},               // 写回新的选中集合
//     onCommit: () => {},                     // 拖动结束（刷新计数文案/重绘）
//   })
// 拖动时只切换卡片上的 .selected 类，不发重绘，松手后调 onCommit 统一刷新。
// ---------------------------------------------------------------------------

export function enableCardDragSelect(scopeEl, opts = {}) {
  let base = null; // 按下瞬间的选中集合
  let hand = scopeEl; // 本次拖动所在的手牌容器
  let anchorIdx = -1;
  let dragging = false;
  let moved = false;
  let startX = 0;
  let startY = 0;

  const resolveHand = (card) => {
    if (!opts.handSelector) return scopeEl.contains(card) ? scopeEl : null;
    return card.closest ? card.closest(opts.handSelector) : null;
  };
  const cardNodes = () => Array.from(hand.querySelectorAll('[data-card-id]'));
  const indexOfCard = (el) => (el ? cardNodes().indexOf(el) : -1);
  const cardAtPoint = (x, y) => {
    const hit = document.elementFromPoint(x, y);
    const card = hit && hit.closest ? hit.closest('[data-card-id]') : null;
    return card && hand.contains(card) ? card : null;
  };

  function paint(set) {
    hand.querySelectorAll('[data-card-id]').forEach((el) => {
      el.classList.toggle('selected', set.has(el.dataset.cardId));
    });
  }

  function applyRange(toIdx) {
    if (toIdx < 0 || anchorIdx < 0) return;
    const ids = cardNodes().map((el) => el.dataset.cardId);
    const a = Math.min(anchorIdx, toIdx);
    const b = Math.max(anchorIdx, toIdx);
    const next = new Set(base);
    for (let i = a; i <= b; i += 1) {
      const id = ids[i];
      if (!id) continue;
      if (base.has(id)) next.delete(id);
      else next.add(id);
    }
    opts.setSelected(next);
    paint(next);
  }

  function onMove(e) {
    if (!base) return;
    if (!moved) {
      if (Math.abs(e.clientX - startX) < 4 && Math.abs(e.clientY - startY) < 4) return;
      moved = true;
      hand.classList.add('drag-selecting');
      if (window.getSelection) window.getSelection().removeAllRanges();
    }
    const idx = indexOfCard(cardAtPoint(e.clientX, e.clientY));
    if (idx < 0) return;
    dragging = true;
    applyRange(idx);
  }

  function onUp() {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    hand.classList.remove('drag-selecting');
    base = null;
    anchorIdx = -1;
    if (dragging) {
      // 拖完紧跟的一次 click 要吞掉，否则会把手牌再点一下（等于反选）
      const swallow = (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        window.removeEventListener('click', swallow, true);
      };
      window.addEventListener('click', swallow, true);
      setTimeout(() => window.removeEventListener('click', swallow, true), 500);
      if (opts.onCommit) opts.onCommit();
    }
    dragging = false;
    moved = false;
  }

  scopeEl.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') return;
    if (e.button !== 0) return;
    if (opts.enabled && !opts.enabled()) return;
    const card = e.target.closest ? e.target.closest('[data-card-id]') : null;
    if (!card) return;
    const box = resolveHand(card);
    if (!box) return;
    hand = box;
    anchorIdx = indexOfCard(card);
    if (anchorIdx < 0) return;
    base = new Set(opts.selectedIds ? opts.selectedIds() : []);
    dragging = false;
    moved = false;
    startX = e.clientX;
    startY = e.clientY;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });
}
