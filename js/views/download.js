// 下载本地端：把「校园圈」整个搬到自己的电脑上跑（Node.js 零依赖版）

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
</style>`;

export async function renderDownload() {
  const pkg = LOCAL_PACKAGE;
  const html = `<div class="dl-page">
    ${mobileHeader('下载本地端')}
    ${STYLE}
    <section class="card">
      <div class="dl-hero">
        <div class="dl-hero-text">
          <h2>${icon('download')} 下载本地端</h2>
          <p class="dl-lead">本地端就是把整个校园圈搬到自己的电脑上跑：前端页面 + 本机服务 + 本机数据，一条命令启动，不需要联网也不需要服务器。适合教室断网演示、自己搭一个小站，或者想离线玩桌游。</p>
          <div class="dl-meta">
            <span class="dl-chip">版本 ${pkg.version}</span>
            <span class="dl-chip">${pkg.sizeText}</span>
            <span class="dl-chip">Node.js ${pkg.node}</span>
            <span class="dl-chip">数据只存在本机</span>
          </div>
        </div>
        <a class="dl-btn" href="${LOCAL_PACKAGE_URL}" download>
          ${icon('download')}<span>下载本地端压缩包</span>
        </a>
      </div>
    </section>

    <section class="card">
      <h3 style="margin:0 0 12px;font-size:16px">${icon('info')} 三步跑起来</h3>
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
            <span>Windows 双击目录里的 <span class="dl-code">start.bat</span>；macOS / Linux 在该目录执行 <span class="dl-code">node server.js</span>。</span>
          </div>
        </div>
        <div class="dl-step">
          <span class="dl-step-no">3</span>
          <div class="dl-step-body">
            <b>浏览器打开 <span class="dl-code">http://localhost:${pkg.port}</span></b>
            <span>第一次打开用「演示模式」创建你自己的账号；整个站点的数据都写在本机 <span class="dl-code">data/db.json</span>，和线上完全隔离。</span>
          </div>
        </div>
      </div>
    </section>

    <section class="card">
      <h3 style="margin:0 0 10px;font-size:16px">${icon('file')} 压缩包里有什么</h3>
      <ul class="dl-list">
        <li><b>public/</b>：完整前端（首页、文件库、聊天、桌游中心、签到装扮等）</li>
        <li><b>server.js + lib/</b>：本机服务，零依赖，不需要 npm install</li>
        <li><b>使用说明.txt</b>：启动、改端口、重置数据、常见问题</li>
        <li><b>Dockerfile / docker-compose.yml</b>：想用容器跑的可以直接 <span class="dl-code">docker compose up -d</span></li>
      </ul>
      <div class="dl-note">
        ${icon('shield')} 本地端是独立实例：账号、帖子、图片都存在你自己电脑上，不会和线上校园圈同步。
        想清空重来，删掉 <span class="dl-code">data/</span> 与 <span class="dl-code">uploads/</span> 两个目录再启动即可。端口被占用时用 <span class="dl-code">PORT=3210 node server.js</span> 换一个。
      </div>
    </section>
  </div>`;

  return { html };
}
