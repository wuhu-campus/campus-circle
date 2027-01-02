// 下载/安装页：手机版（安卓 / 苹果，装到桌面就是 App）+ 电脑版（本地接入入口）
//
// 口径：
//  · 安卓 / 苹果都不用去应用商店，也不下载 APK/IPA：把本站「添加到主屏幕」即可，
//    打开后全屏无地址栏、有独立图标，和装的 App 一样用；数据当然还是线上同一个校园圈。
//  · 电脑版是「本地接入入口」：页面从本机跑，数据仍在线上（见下文）。
//  · 本地入口包在 zip 里，见 tools/build-local-package.mjs。

import { icon, toast } from '../ui.js';
import { mobileHeader } from '../components.js';
import { LOCAL_PACKAGE, LOCAL_PACKAGE_URL } from '../download-info.js';

const STYLE = `<style>
  .dl-page { display: flex; flex-direction: column; gap: 14px; }
  .dl-lead { margin: 0; color: var(--text-2, #5b6474); font-size: 14px; line-height: 1.7; }
  .dl-hero { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; }
  .dl-hero-text { flex: 1 1 260px; min-width: 0; }
  .dl-hero-text h2 { margin: 0 0 6px; font-size: 20px; }
  .dl-meta { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .dl-chip { display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px; border-radius: 999px;
    background: rgba(0, 153, 255, .10); color: #0b74c4; font-size: 12px; font-weight: 600; }
  .dl-btn { display: inline-flex; align-items: center; gap: 8px; padding: 11px 20px; border-radius: 12px;
    background: linear-gradient(135deg, #0099ff, #0a6ee0); color: #fff; font-weight: 700; text-decoration: none;
    box-shadow: 0 8px 20px rgba(0, 130, 220, .28); cursor: pointer; border: 0; font-size: 14px; }
  .dl-btn:hover { filter: brightness(1.05); }
  .dl-btn[disabled] { opacity: .6; cursor: default; }
  .dl-btn.ghost { background: rgba(15, 23, 42, .06); color: #16358f; box-shadow: none; font-weight: 600; }
  .dl-steps { display: grid; gap: 12px; }
  .dl-step { display: flex; gap: 12px; align-items: flex-start; }
  .dl-step-no { flex: 0 0 26px; height: 26px; border-radius: 8px; background: rgba(0, 153, 255, .12);
    color: #0b74c4; font-weight: 700; font-size: 13px; display: flex; align-items: center; justify-content: center; }
  .dl-step-body b { display: block; margin-bottom: 2px; font-size: 14px; }
  .dl-step-body span { font-size: 13px; color: var(--text-2, #5b6474); line-height: 1.65; }
  .dl-code { display: inline-block; padding: 1px 6px; border-radius: 6px; background: rgba(15, 23, 42, .07);
    font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 12px; }
  .dl-list { margin: 8px 0 0; padding-left: 18px; font-size: 13px; line-height: 1.85; color: var(--text-2, #5b6474); }
  .dl-note { margin-top: 10px; padding: 10px 12px; border-radius: 10px; background: rgba(255, 176, 32, .12);
    font-size: 13px; line-height: 1.7; }
  .dl-note.ok { background: rgba(0, 170, 120, .10); }
  .dl-phones { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); }
  .dl-phone { display: flex; flex-direction: column; gap: 10px; }
  .dl-phone-head { display: flex; align-items: center; gap: 10px; }
  .dl-phone-head .dl-os-icon { width: 38px; height: 38px; border-radius: 10px; display: flex; align-items: center;
    justify-content: center; font-size: 20px; background: rgba(15, 23, 42, .06); }
  .dl-phone-head b { font-size: 15px; display: block; }
  .dl-phone-head small { color: var(--text-2, #5b6474); font-size: 12px; }
  .dl-phone.now { outline: 2px solid rgba(0, 153, 255, .35); outline-offset: 2px; }
  .dl-tagline { font-size: 12px; color: #0b74c4; font-weight: 600; }
  .dl-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
</style>`;

function isIOS() {
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  // iPadOS 13+ 伪装成 macOS：有触摸点才算
  return /Macintosh/.test(ua) && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1;
}
function isAndroid() {
  return /Android/i.test(navigator.userAgent || '');
}
function isStandalone() {
  try {
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
  } catch (_) { /* ignore */ }
  return !!navigator.standalone;
}
function isWeChat() {
  return /MicroMessenger/i.test(navigator.userAgent || '');
}
function siteUrl() {
  return new URL('./', location.href).href;
}

export async function renderDownload() {
  const pkg = LOCAL_PACKAGE;
  const ios = isIOS();
  const android = isAndroid();
  const installed = isStandalone();
  const wechat = isWeChat();
  // 本地入口（server.mjs）里注入的标记：这时候页面本身就在本机跑，不需要再下载一次自己
  const LOCAL_ENTRY = !!window.CC_LOCAL_ENTRY;
  const canPrompt = !!(window.__ccInstallPrompt && typeof window.__ccInstallPrompt.prompt === 'function');

  const iosSteps = `<div class="dl-steps">
    <div class="dl-step"><span class="dl-step-no">1</span><div class="dl-step-body">
      <b>用 Safari 打开本站</b>
      <span>必须 Safari（微信 / QQ / 抖音里点开的要先按右上角「在浏览器中打开」）。</span></div></div>
    <div class="dl-step"><span class="dl-step-no">2</span><div class="dl-step-body">
      <b>点底部「分享」按钮</b>
      <span>就是方框加向上箭头的那个图标。</span></div></div>
    <div class="dl-step"><span class="dl-step-no">3</span><div class="dl-step-body">
      <b>选「添加到主屏幕」→ 添加</b>
      <span>桌面上会出现校园圈图标，点开就是全屏的，没有地址栏。</span></div></div>
  </div>`;

  const androidSteps = `<div class="dl-steps">
    <div class="dl-step"><span class="dl-step-no">1</span><div class="dl-step-body">
      <b>用 Chrome 打开本站</b>
      <span>系统浏览器 / 微信内打开都不行，要 Chrome（或 Edge、三星浏览器）。</span></div></div>
    <div class="dl-step"><span class="dl-step-no">2</span><div class="dl-step-body">
      <b>右上角 ⋮ 菜单 →「安装应用」</b>
      <span>部分机型写作「添加到主屏幕」，图标在桌面出现即完成。</span></div></div>
  </div>`;

  const html = `<div class="dl-page">
    ${mobileHeader('安装 / 下载')}
    ${STYLE}
    <section class="card">
      <div class="dl-hero">
        <div class="dl-hero-text">
          <h2>${icon('download')} 装到手机上用</h2>
          <p class="dl-lead">安卓和苹果都不用去应用商店、也不用下载安装包：把本站「添加到主屏幕」，打开后是全屏的、有独立图标，和装的 App 一样。
            数据还是线上同一个校园圈——手机上发的贴，电脑端立刻能看到。</p>
          <div class="dl-meta">
            <span class="dl-chip">安卓 · Chrome 安装</span>
            <span class="dl-chip">苹果 · Safari 添加</span>
            <span class="dl-chip">全屏无地址栏</span>
            <span class="dl-chip">同一个校园圈</span>
          </div>
        </div>
      </div>
      <div class="dl-note ok" id="dl-installed-note" ${installed ? '' : 'hidden'}>
        ${icon('check')} 你已经是「桌面图标模式」打开本站了，说明手机版已经装好。
      </div>
      <div class="dl-actions" style="margin-top:12px">
        <button class="dl-btn" id="dl-install-btn" type="button" ${canPrompt && !installed ? '' : 'hidden'}>
          ${icon('download')}<span>安装到手机</span>
        </button>
        <button class="dl-btn ghost" id="dl-copy-link" type="button">${icon('link')}<span>复制本站链接</span></button>
      </div>
    </section>

    <section class="dl-phones">
      <div class="card dl-phone ${android ? 'now' : ''}">
        <div class="dl-phone-head">
          <span class="dl-os-icon">🤖</span>
          <span><b>安卓版</b><small>Android 手机 / 平板</small></span>
        </div>
        ${android ? `<div class="dl-tagline">你正在安卓设备上，按下面两步就能装</div>` : ''}
        ${androidSteps}
      </div>
      <div class="card dl-phone ${ios ? 'now' : ''}">
        <div class="dl-phone-head">
          <span class="dl-os-icon">🍎</span>
          <span><b>苹果版</b><small>iPhone / iPad</small></span>
        </div>
        ${ios ? `<div class="dl-tagline">你正在 iPhone / iPad 上，按下面三步就能装</div>` : ''}
        ${iosSteps}
      </div>
    </section>

    ${wechat ? `<div class="card"><div class="dl-note">
      ${icon('info')} 你现在是在微信里打开的：安卓 / 苹果都装不了，请点右上角「…」→「在浏览器打开」，再按上面的步骤安装。
    </div></div>` : ''}

    <section class="card">
      <div class="dl-hero">
        <div class="dl-hero-text">
          <h2>${icon('monitor')} 电脑版 · 本地入口</h2>
          <p class="dl-lead">在电脑上装一个入口：页面从本机打开（不经过 CDN 和 github.io，校园网慢也能秒开），
          但账号、帖子、聊天、积分还是线上那一份——和手机端进的是同一个校园圈。</p>
          <div class="dl-meta">
            <span class="dl-chip">版本 ${pkg.version}</span>
            <span class="dl-chip">${pkg.sizeText}</span>
            <span class="dl-chip">Node.js ${pkg.node}</span>
            <span class="dl-chip">数据在线上</span>
          </div>
        </div>
        ${LOCAL_ENTRY
          ? `<div class="dl-note ok">${icon('check')} 你现在就是在本机入口里打开的（已经装好了）。想再装到别的电脑，去网页端「安装 / 下载」下载同一个包。</div>`
          : `<a class="dl-btn" href="${LOCAL_PACKAGE_URL}" download>
          ${icon('download')}<span>下载本地入口</span>
        </a>`}
      </div>
    </section>

    <section class="card">
      <h3 style="margin:0 0 12px;font-size:16px">${icon('info')} 桌面版三步接进来</h3>
      <div class="dl-steps">
        <div class="dl-step">
          <span class="dl-step-no">1</span>
          <div class="dl-step-body">
            <b>装 Node.js ${pkg.node}</b>
            <span>到 nodejs.org 下载 LTS 版安装即可，装完在终端里 <span class="dl-code">node -v</span> 能看到版本号就成功。</span>
          </div>
        </div>
        <div class="dl-step">
          <span class="dl-step-no">2</span>
          <div class="dl-step-body">
            <b>解压并启动</b>
            <span>Windows 双击目录里的 <span class="dl-code">启动.cmd</span>；macOS / Linux 执行 <span class="dl-code">./start.sh</span>。启动后浏览器会自动打开。</span>
          </div>
        </div>
        <div class="dl-step">
          <span class="dl-step-no">3</span>
          <div class="dl-step-body">
            <b>用原来的账号登进去</b>
            <span>地址是 <span class="dl-code">http://127.0.0.1:${pkg.port}</span>，填你的账号编号 + 密码即可；还没有号就点「首次进入」，现场发一个。</span>
          </div>
        </div>
      </div>
      <ul class="dl-list">
        <li><b>server.mjs</b>：本机静态服务，把页面从本机发出去，并把接口指向线上校园圈（零第三方依赖）</li>
        <li><b>public/</b>：完整前端（首页、文件库、聊天、桌游中心、签到装扮等）</li>
        <li><b>启动.cmd / start.sh</b>：双击就启动，自动开浏览器</li>
        <li><b>使用说明.txt</b>：启动、换端口、登录、常见问题</li>
      </ul>
      <div class="dl-note ok">
        ${icon('shield')} 包里不含任何数据：不建第二个站、不发新账号、不占你硬盘。删掉文件夹就等于卸载，线上内容一点不受影响。
      </div>
    </section>
  </div>`;

  return {
    html,
    mount(page) {
      const installBtn = page.querySelector('#dl-install-btn');
      if (installBtn) {
        installBtn.addEventListener('click', async () => {
          const evt = window.__ccInstallPrompt;
          if (!evt || typeof evt.prompt !== 'function') {
            toast('请用 Chrome 的菜单「安装应用」', 'info');
            return;
          }
          try {
            await evt.prompt();
            const choice = await evt.userChoice;
            if (choice && choice.outcome === 'accepted') {
              toast('已开始安装，桌面图标马上出现', 'success');
              window.__ccInstallPrompt = null;
              installBtn.hidden = true;
            } else {
              toast('已取消，随时可以再点一次', 'info');
            }
          } catch (_) {
            toast('安装没成功，试试 Chrome 菜单里的「安装应用」', 'error');
          }
        });
      }

      const copyBtn = page.querySelector('#dl-copy-link');
      if (copyBtn) {
        copyBtn.addEventListener('click', async () => {
          const url = siteUrl();
          try {
            await navigator.clipboard.writeText(url);
            toast('链接已复制，发到手机上打开即可', 'success');
          } catch (_) {
            toast(url, 'info');
          }
        });
      }
    },
  };
}
