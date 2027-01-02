// 本地入口：在自己电脑上打开「同一个」校园圈（页面在本机跑，数据仍在线上）

import { icon } from '../ui.js';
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
    box-shadow: 0 8px 20px rgba(0, 130, 220, .28); }
  .dl-btn:hover { filter: brightness(1.05); }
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
</style>`;

export async function renderDownload() {
  const pkg = LOCAL_PACKAGE;
  const html = `<div class="dl-page">
    ${mobileHeader('本地入口')}
    ${STYLE}
    <section class="card">
      <div class="dl-hero">
        <div class="dl-hero-text">
          <h2>${icon('download')} 本地入口</h2>
          <p class="dl-lead">这是「进校园圈」的另一条路：装到电脑上以后，页面从本机打开（不经过 CDN 和 github.io，校园网慢也能秒开），
          但账号、帖子、聊天、图片、积分还是线上那一份——你在这里发的贴，手机打开网页端立刻能看到。</p>
          <div class="dl-meta">
            <span class="dl-chip">版本 ${pkg.version}</span>
            <span class="dl-chip">${pkg.sizeText}</span>
            <span class="dl-chip">Node.js ${pkg.node}</span>
            <span class="dl-chip">数据在线上 · 同一个校园圈</span>
          </div>
        </div>
        <a class="dl-btn" href="${LOCAL_PACKAGE_URL}" download>
          ${icon('download')}<span>下载本地入口</span>
        </a>
      </div>
    </section>

    <section class="card">
      <h3 style="margin:0 0 12px;font-size:16px">${icon('info')} 三步接进来</h3>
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
            <span>地址是 <span class="dl-code">http://127.0.0.1:${pkg.port}</span>，填你的账号编号 + 密码即可；还没有号就点「首次进入」，现场发一个。进的就是同一个校园圈，不用再建号。</span>
          </div>
        </div>
      </div>
    </section>

    <section class="card">
      <h3 style="margin:0 0 10px;font-size:16px">${icon('file')} 压缩包里有什么</h3>
      <ul class="dl-list">
        <li><b>server.mjs</b>：本机静态服务，把页面从本机发出去，并把接口指向线上校园圈（零第三方依赖）</li>
        <li><b>public/</b>：完整前端（首页、文件库、聊天、桌游中心、签到装扮等）</li>
        <li><b>启动.cmd / start.sh</b>：双击就启动，自动开浏览器</li>
        <li><b>使用说明.txt</b>：启动、换端口、登录、常见问题</li>
      </ul>
      <div class="dl-note ok">
        ${icon('shield')} 包里不含任何数据：不建第二个站、不发新账号、不占你硬盘。删掉文件夹就等于卸载，线上内容一点不受影响。
      </div>
      <div class="dl-note">
        ${icon('info')} 断网时页面打得开但发帖/聊天会失败（数据在线上）；端口被占用会自动往后找空端口，也可以 <span class="dl-code">node server.mjs --port 3210</span> 指定。
      </div>
    </section>
  </div>`;

  return { html };
}
