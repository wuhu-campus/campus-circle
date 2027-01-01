// 桌游全屏：给每款桌游页一个「全屏」按钮
//
//  - 优先用浏览器 Fullscreen API，把游戏外壳的内容区（#game-shell-stage）铺满整屏；
//  - 浏览器不支持或拒绝（iOS Safari、被 iframe 策略拦住、手势丢失）时，
//    退回 CSS 全屏：给同一个元素加 .is-fs-pseudo，fixed 铺满视口，Esc 退出。
//
// 用法（外壳 mount 之后）：
//   import { gameFullscreenButtonHtml, bindGameFullscreen } from './fullscreen.js';
//   top.insertAdjacentHTML('beforeend', gameFullscreenButtonHtml());
//   const fs = bindGameFullscreen(page, { target: stage, onChange: (on) => {...} });
//   ... 退出页面时 fs.destroy();

import { icon } from '../ui.js';

/** CSS 全屏（降级方案）的类名。 */
export const FS_PSEUDO_CLASS = 'is-fs-pseudo';

/** 页头里的全屏按钮（由外壳插进 .games-top）。 */
export function gameFullscreenButtonHtml() {
  return `<button class="btn btn-ghost btn-sm shell-fs-btn" id="game-fullscreen" type="button" aria-pressed="false" title="全屏玩（Esc 退出）">
    ${icon('frame')}<span>全屏</span>
  </button>`;
}

/**
 * 绑定全屏按钮。
 * @param {HTMLElement} page 页面根节点（用来找按钮）
 * @param {{ target?: HTMLElement, onChange?: (on:boolean)=>void }} [opts]
 * @returns {{ isOn:()=>boolean, enter:()=>Promise<void>, exit:()=>Promise<void>, toggle:()=>Promise<void>, destroy:()=>void }|null}
 */
export function bindGameFullscreen(page, opts = {}) {
  const target = opts.target || page.querySelector('#game-shell-stage');
  const btn = page.querySelector('#game-fullscreen');
  if (!target || !btn) return null;

  const labelEl = btn.querySelector('span');
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement || null;
  const isReal = () => fsEl() === target;
  const isPseudo = () => target.classList.contains(FS_PSEUDO_CLASS);
  const isOn = () => isReal() || isPseudo();

  let frame = 0;
  function notify(on) {
    // 尺寸变了（棋盘、牌桌多按容器宽度排版），让各游戏自己重排一次
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      window.dispatchEvent(new Event('resize'));
      if (typeof opts.onChange === 'function') {
        try { opts.onChange(on); } catch (err) { console.error('[fullscreen] onChange', err); }
      }
    });
  }

  function paint() {
    const on = isOn();
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.title = on ? '退出全屏（Esc）' : '全屏玩（Esc 退出）';
    if (labelEl) labelEl.textContent = on ? '退出全屏' : '全屏';
    document.body.classList.toggle('is-game-fs', on);
    notify(on);
  }

  async function enter() {
    if (isOn()) return;
    const req = target.requestFullscreen || target.webkitRequestFullscreen;
    if (req) {
      try {
        await req.call(target, { navigationUI: 'hide' });
        paint();
        return;
      } catch (_) {
        // 被浏览器拒绝（不支持、策略拦截、非用户手势）：退回 CSS 全屏
      }
    }
    target.classList.add(FS_PSEUDO_CLASS);
    paint();
  }

  async function exit() {
    if (isPseudo()) target.classList.remove(FS_PSEUDO_CLASS);
    if (isReal()) {
      const ex = document.exitFullscreen || document.webkitExitFullscreen;
      try { if (ex) await ex.call(document); } catch (_) { /* ignore */ }
    }
    // 兜底：万一浏览器没触发 fullscreenchange，这里也清一次样式
    document.body.classList.toggle('is-game-fs', isPseudo());
    paint();
  }

  function toggle() {
    return isOn() ? exit() : enter();
  }

  function onFsChange() {
    paint();
  }

  function onKeydown(e) {
    if (e.key !== 'Escape' && e.key !== 'Esc') return;
    // 真全屏由浏览器自己退出；CSS 全屏需要手动收
    if (isPseudo()) exit();
  }

  btn.addEventListener('click', toggle);
  document.addEventListener('fullscreenchange', onFsChange);
  document.addEventListener('webkitfullscreenchange', onFsChange);
  document.addEventListener('keydown', onKeydown);
  paint();

  return {
    isOn,
    enter,
    exit,
    toggle,
    destroy() {
      btn.removeEventListener('click', toggle);
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
      document.removeEventListener('keydown', onKeydown);
      cancelAnimationFrame(frame);
      if (isOn()) exit();
    },
  };
}
