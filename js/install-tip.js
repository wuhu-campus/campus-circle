// 手机安装提示条：安卓（Chrome）提示「安装到桌面」，苹果（Safari）提示「分享 → 添加到主屏幕」
//
// 为什么做这个：安卓 / 苹果版不是去应用商店下安装包，而是把本站装到桌面（PWA）。
// 但绝大多数同学不知道 Chrome 菜单里有「安装应用」，所以在合适的时机提示一次。
//
// 规则：
//  · 只在手机端、且当前不是「桌面图标模式」时出现；
//  · 点「以后再说」后 7 天内不再打扰；装好后 beforeinstallprompt 不再触发，自然消失；
//  · 首屏画完再等几秒（跟首屏抢带宽没意义），不阻塞任何渲染。

const KEY = 'cc-install-tip-at';
const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;
const STYLE_ID = 'cc-install-tip-style';

function isStandalone() {
  try {
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
  } catch (_) { /* ignore */ }
  return !!navigator.standalone;
}

function detectPlatform() {
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua)) return 'ios';
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return 'ios'; // iPadOS 伪装成 macOS
  if (/Android/i.test(ua)) return 'android';
  return '';
}

function recentlyDismissed() {
  try {
    const t = Number(localStorage.getItem(KEY) || 0);
    return t && Date.now() - t < SEVEN_DAYS;
  } catch (_) {
    return false;
  }
}

function dismiss() {
  try { localStorage.setItem(KEY, String(Date.now())); } catch (_) { /* ignore */ }
}

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .cc-itip { position: fixed; left: 12px; right: 12px; z-index: 60;
      bottom: calc(70px + env(safe-area-inset-bottom, 0px));
      display: flex; align-items: center; gap: 10px; padding: 11px 12px;
      border-radius: 14px; background: rgba(255,255,255,.97); color: #16358f;
      box-shadow: 0 12px 30px rgba(15, 35, 90, .18); border: 1px solid rgba(22, 53, 143, .12);
      animation: cc-itip-in .28s ease-out both; }
    @keyframes cc-itip-in { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
    .cc-itip-ico { flex: 0 0 34px; height: 34px; border-radius: 10px; background: rgba(0,153,255,.12);
      display: flex; align-items: center; justify-content: center; font-size: 18px; }
    .cc-itip-txt { flex: 1 1 auto; min-width: 0; }
    .cc-itip-txt b { display: block; font-size: 13.5px; line-height: 1.35; }
    .cc-itip-txt span { display: block; font-size: 12px; color: #5b6474; line-height: 1.45; margin-top: 1px; }
    .cc-itip-go { flex: 0 0 auto; border: 0; border-radius: 10px; padding: 8px 14px; font-size: 13px;
      font-weight: 700; color: #fff; background: linear-gradient(135deg, #0099ff, #0a6ee0); cursor: pointer; }
    .cc-itip-x { flex: 0 0 auto; width: 26px; height: 26px; border: 0; border-radius: 8px; background: transparent;
      color: #8a93a5; font-size: 16px; line-height: 1; cursor: pointer; }
    @media (min-width: 768px) { .cc-itip { display: none; } }
  `;
  document.head.appendChild(style);
}

export function initInstallTip() {
  const platform = detectPlatform();
  if (!platform || isStandalone() || recentlyDismissed()) return;
  if (document.querySelector('.cc-itip')) return;

  const isIOS = platform === 'ios';
  const title = isIOS ? '把校园圈装到手机桌面' : '把校园圈装到桌面';
  const desc = isIOS
    ? '点底部「分享」→ 添加到主屏幕，全屏用、像 App 一样'
    : '装好后从桌面图标打开，全屏无地址栏';

  const show = () => {
    if (isStandalone() || document.querySelector('.cc-itip')) return;
    ensureStyle();
    const el = document.createElement('div');
    el.className = 'cc-itip';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', title);
    el.innerHTML = `
      <span class="cc-itip-ico">📱</span>
      <span class="cc-itip-txt"><b>${title}</b><span>${desc}</span></span>
      <button class="cc-itip-go" type="button">${isIOS ? '看步骤' : '安装'}</button>
      <button class="cc-itip-x" type="button" aria-label="关闭">×</button>`;

    const close = () => { dismiss(); el.remove(); };
    el.querySelector('.cc-itip-x').addEventListener('click', close);

    el.querySelector('.cc-itip-go').addEventListener('click', async () => {
      const evt = window.__ccInstallPrompt;
      if (!isIOS && evt && typeof evt.prompt === 'function') {
        try {
          await evt.prompt();
          const choice = await evt.userChoice;
          if (choice && choice.outcome === 'accepted') {
            window.__ccInstallPrompt = null;
            el.remove();
            return;
          }
        } catch (_) { /* 落到下面的步骤页 */ }
      }
      // 拿不到原生弹窗（iOS / Chrome 还没给权限）就去安装页看分步说明
      el.remove();
      location.hash = '#/download';
    });

    document.body.appendChild(el);
  };

  // 首屏画完再等一会儿：别和首屏资源抢带宽
  setTimeout(show, 6000);
}
