// 躺平发育 · 宿舍道具箱（联机/共用）
// 四个一次性道具：花钱买一次效果、冷却全场共享；房主权威执行 item-* 动作，客人只发动作看快照。
// 这个模块只负责「显示 + 点击」：真实效果全在 tangping-engine.js 的 applyTangpingItem 里。

import { ITEMS, ITEM_ORDER, itemCdLeft, itemBuffLeft, walletGoldOf, walletBedOf } from './tangping-engine.js';

function itemPayload(state, editable) {
  return {
    editable: !!editable,
    gold: Math.floor(walletGoldOf(state)),
    phase: state.phase,
    bed: walletBedOf(state),
    cd: ITEM_ORDER.map((id) => Math.ceil(itemCdLeft(state, id))).join(','),
    buff: `${Math.ceil(itemBuffLeft(state, 'chill'))}/${Math.ceil(itemBuffLeft(state, 'overclock'))}`,
  };
}

function itemCardHtml(state, id, editable) {
  const def = ITEMS[id];
  const gold = walletGoldOf(state);
  const left = Math.ceil(itemCdLeft(state, id));
  const ready = left <= 0;
  const poor = def.cost > 0 && gold < def.cost;
  const needWave = (id === 'chill' || id === 'overclock') && state.phase !== 'wave';
  const disabled = !editable || !ready || poor || needWave;
  const hint = !ready ? '冷却中'
    : needWave ? '等猎梦下来'
      : def.cost > 0 ? `${def.cost} 金币` : '免费';
  return `<button class="tp-item-card${ready ? '' : ' cooling'}" data-item="${id}" type="button"${disabled ? ' disabled' : ''} title="${def.name}：${def.desc}">
      <span class="tp-item-emoji">${def.emoji}</span>
      <span class="tp-item-body"><b>${def.name}</b><span class="tp-item-hint">${hint}</span></span>
      ${ready ? '' : `<i class="tp-item-cd">${left}s</i>`}
    </button>`;
}

export function itemsBarHtml(state, { editable = true } = {}) {
  const bed = walletBedOf(state);
  const chill = Math.ceil(itemBuffLeft(state, 'chill'));
  const overclock = Math.ceil(itemBuffLeft(state, 'overclock'));
  const chips = [
    chill > 0 ? `<span class="tp-buff-chip chill">🧊 寒霜 ${chill}s</span>` : '',
    overclock > 0 ? `<span class="tp-buff-chip oc">⚡ 超频 ${overclock}s</span>` : '',
  ].join('');
  return `<div class="tp-items-head">
      <b>🧳 宿舍道具箱</b>
      <span>全队共用冷却${bed ? ` · 花费记在「${bed.name}」的钱包` : ''}</span>
    </div>
    <div class="tp-items-grid">${ITEM_ORDER.map((id) => itemCardHtml(state, id, editable)).join('')}</div>
    <div class="tp-items-foot">
      ${chips ? `<div class="tp-buff-row">${chips}</div>` : ''}
      <p class="tp-items-note">效果对全队生效，冷却也全队共用：抢修先看门还在不在，寒霜留给它啃床的那几秒，超频配齐炮台才划算。</p>
    </div>`;
}

/**
 * 挂在联机对局外壳里的道具栏：每 200ms 自己重算一次，靠签名避免整块重绘。
 * onUse(id) 由外层决定是本地执行还是发给房主。
 */
export function mountItemsBar({ root, state, onUse = null, canUse = () => true } = {}) {
  const host = root ? root.querySelector('#tp-items') : null;
  if (!host || !state) return { refresh() {}, destroy() {} };

  let lastSig = '';

  function render() {
    const payload = itemPayload(state, canUse());
    const sig = JSON.stringify(payload);
    if (sig === lastSig) return;
    lastSig = sig;
    host.innerHTML = itemsBarHtml(state, { editable: payload.editable });
  }

  function onClick(e) {
    const btn = e.target.closest('button[data-item]');
    if (!btn || btn.disabled) return;
    if (typeof onUse === 'function') onUse(btn.dataset.item);
    lastSig = '';
    render();
  }

  host.addEventListener('click', onClick);
  render();
  const timer = setInterval(render, 200);

  return {
    refresh() { lastSig = ''; render(); },
    destroy() {
      clearInterval(timer);
      host.removeEventListener('click', onClick);
      host.innerHTML = '';
    },
  };
}
