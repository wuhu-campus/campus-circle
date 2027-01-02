// 我的：个人资料、签到与等级、我的库（帖子 / 文件库 / 下载 / 收藏 / 点赞 / 历史）

import {
  icon, escapeHtml, avatarHtml, fmtRelative, fmtSize,
  toast, openModal, closeModal, confirmDialog,
  bannerClass, titleBadgeHtml, levelBadgeHtml, roleBadgeHtml, roleOf, canModerate,
} from '../ui.js';
import { api, uploadFile, triggerDownload, protectedDownload } from '../api.js';
import { ctx } from '../context.js';
import { postCardHtml, bindPostActions, emptyState, mobileHeader } from '../components.js';

const LIB_TABS = [
  { id: 'posts', label: '帖子', icon: 'compose' },
  { id: 'files', label: '文件库', icon: 'folder' },
  { id: 'downloads', label: '下载', icon: 'download' },
  { id: 'favorites', label: '收藏', icon: 'star' },
  { id: 'likes', label: '点赞', icon: 'heart' },
  { id: 'history', label: '历史', icon: 'history' },
];

function dateText(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`;
}

function localDateKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function weekStripHtml(checkin) {
  const dates = new Set(Array.isArray(checkin.dates) ? checkin.dates : []);
  const todayStr = localDateKey(new Date());
  if (checkin.lastDate) dates.add(checkin.lastDate);
  const weekLabels = ['日', '一', '二', '三', '四', '五', '六'];
  const cells = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = localDateKey(d);
    const on = dates.has(key);
    const isToday = key === todayStr;
    const label = i === 0 ? '今天' : '周' + weekLabels[d.getDay()];
    cells.push(`<div class="checkin-day ${on ? 'on' : ''} ${isToday ? 'today' : ''}">
      <span>${label}</span>
      <i>${on ? icon('check') : d.getDate()}</i>
    </div>`);
  }
  return `<div class="checkin-week">${cells.join('')}</div>`;
}

export async function renderMe(ctxArg, query = {}) {
  const validTabs = LIB_TABS.map((t) => t.id);
  const tab = validTabs.includes(query.tab) ? query.tab : 'posts';
  let meRes, postsRes, dlRes, histRes, favRes, likesRes;
  try {
    [meRes, postsRes, dlRes, histRes, favRes, likesRes] = await Promise.all([
      api('/api/me', { silent: true }),
      api('/api/me/posts', { silent: true }),
      api('/api/me/downloads', { silent: true }),
      api('/api/me/history', { silent: true }),
      api('/api/me/favorites', { silent: true }),
      api('/api/me/likes', { silent: true }),
    ]);
  } catch (err) {
    if (err.status === 401) window.dispatchEvent(new CustomEvent('cc:unauthorized'));
    return {
      html: `${mobileHeader('我的')}<div class="card">${emptyState('info', '加载失败', err.message || '请稍后重试', `<a class="btn btn-primary" href="#/me">重新加载</a>`)}</div>`,
    };
  }

  const user = meRes.user;
  const stats = meRes.stats || {};
  ctxArg.state.user = user;
  ctxArg.state.stats = stats;

  const allMy = postsRes.posts || [];
  const posts = allMy.filter((p) => p.kind !== 'file');
  const files = allMy.filter((p) => p.kind === 'file');
  const downloads = dlRes.downloads || [];
  const history = histRes.history || [];
  const favorites = (favRes.favorites || []).map((f) => f.post).filter(Boolean);
  const likes = likesRes.likes || [];

  const levelInfo = meRes.levelInfo || {
    level: Number(user.level) || 1,
    title: user.levelTitle || '校园萌新',
    exp: Number(user.exp) || 0,
    minExp: 0,
    nextExp: null,
    nextTitle: null,
    progress: 100,
    isMax: true,
  };
  const checkin = meRes.checkin || {
    lastDate: '', streak: 0, total: 0, checkedToday: false, nextStreak: 1, nextReward: 10, nextPoints: 5, dates: [],
  };
  const rules = Object.assign({ post: 10, file: 15, comment: 2, checkinBase: 10, checkinWeekBonus: 20 }, meRes.expRules || {});

  const bio = user.bio || '这个人很懒，什么都没有留下~';
  const joinedText = user.createdAt ? dateText(user.createdAt) + '加入' : '';
  const hasOwner = !!meRes.hasOwner;
  const isMod = canModerate(user);

  const profileHtml = `<section class="card profile-card${roleOf(user) === 'member' ? '' : ' profile-card-' + roleOf(user)}">
    <div class="profile-banner ${bannerClass(user)}"><span class="pb-glow g1"></span><span class="pb-glow g2"></span><span class="pb-text">CAMPUS CIRCLE</span></div>
    <div class="profile-main">
      <div class="profile-avatar-wrap">
        ${avatarHtml(user, 'xl', 'profile-avatar')}
        <button class="profile-avatar-edit" id="me-avatar-edit" title="更换头像" aria-label="更换头像">${icon('camera')}</button>
      </div>
      <div class="profile-info">
        <div class="profile-name-row">
          <h1>${escapeHtml(user.nickname)}</h1>
          ${roleBadgeHtml(user, 'role-badge-lg')}
          ${levelBadgeHtml(user, 'level-badge-lg')}
          ${titleBadgeHtml(user, 'title-badge-lg')}
          <span class="qq-badge">${icon('shield')} ${user.email ? '邮箱已验证' : (user.hasPassword ? '账号密码' : '待绑定邮箱')}</span>
        </div>
        <div class="profile-account">${escapeHtml(user.accountLabel || '')}${user.email ? ' · ' + escapeHtml(user.email) : ''}${user.phone ? ' · ' + escapeHtml(user.phone) : ''}</div>
        <p class="profile-bio">${escapeHtml(bio)}</p>
        <div class="profile-tags">
          ${user.school ? `<span class="meta-pill">🏫 ${escapeHtml(user.school)}</span>` : ''}
          ${user.className ? `<span class="meta-pill">📖 ${escapeHtml(user.className)}</span>` : ''}
          <span class="meta-pill">${user.gender === '男' ? '♂' : user.gender === '女' ? '♀' : '🙂'} ${escapeHtml(user.gender || '保密')}</span>
          ${joinedText ? `<span class="meta-pill">🗓 ${escapeHtml(joinedText)}</span>` : ''}
        </div>
      </div>
      <div class="profile-actions">
        <a class="btn btn-deco" href="#/personalize">${icon('palette')}<span>装扮中心</span></a>
        <a class="btn btn-ghost" href="#/download">${icon('download')}<span>本地入口</span></a>
        ${roleOf(user) === 'owner' ? `<a class="btn btn-owner" href="#/admin">${icon('crown')}<span>圈主管理</span></a>` : ''}
        ${roleOf(user) === 'owner' ? '' : (hasOwner ? '' : `<button class="btn btn-owner" id="me-claim-owner">${icon('crown')}<span>认领圈主</span></button>`)}
        <button class="btn btn-primary" id="me-edit">${icon('edit')}<span>编辑资料</span></button>
        <button class="btn btn-ghost" id="me-password">${icon('lock')}<span>${user.hasPassword ? '修改密码' : '设置密码'}</span></button>
        <button class="btn btn-ghost" id="me-email">${icon('link')}<span>${user.email ? '改绑邮箱' : '绑定邮箱'}</span></button>
        <button class="btn btn-ghost" id="me-export">${icon('download')}<span>导出数据</span></button>
        <button class="btn btn-ghost" id="me-feedback">${icon('comment')}<span>反馈</span></button>
        <button class="btn btn-ghost danger-text" id="me-logout">${icon('logout')}<span>退出登录</span></button>
      </div>
    </div>
    <div class="profile-stats">
      <a class="pstat" href="#/me?tab=posts"><b id="stat-posts">${posts.length}</b><span>我的帖子</span></a>
      <a class="pstat" href="#/me?tab=files"><b id="stat-files">${files.length}</b><span>文件库</span></a>
      <div class="pstat"><b>${stats.likeReceived || 0}</b><span>获赞</span></div>
      <div class="pstat"><b>${stats.friendCount || 0}</b><span>好友</span></div>
      <a class="pstat" href="#/me?tab=favorites"><b id="stat-favorites">${favorites.length}</b><span>收藏</span></a>
    </div>
  </section>`;

  const remainExp = levelInfo.nextExp ? Math.max(0, levelInfo.nextExp - levelInfo.exp) : 0;
  const levelHtml = `<section class="card level-card" aria-label="等级信息">
    <div class="level-head">
      <span class="level-shield">${icon('trophy')}</span>
      <div class="level-title-wrap">
        <span class="eyebrow">LEVEL ${levelInfo.level}</span>
        <h3>${escapeHtml(levelInfo.title)}</h3>
      </div>
      <span class="level-exp">${levelInfo.exp} <small>EXP</small></span>
    </div>
    <div class="level-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${levelInfo.progress}"><span style="width:${Math.max(0, Math.min(100, levelInfo.progress))}%"></span></div>
    <div class="level-bar-meta">
      <span>Lv.${levelInfo.level}</span>
      <span>${levelInfo.isMax ? '已达到最高等级 · 校园神话' : `距离 Lv.${levelInfo.level + 1}「${escapeHtml(levelInfo.nextTitle || '')}」还差 ${remainExp} 经验`}</span>
    </div>
    <div class="exp-rules">
      <span class="exp-rule">${icon('compose')} 发帖 +${rules.post}</span>
      <span class="exp-rule">${icon('folder')} 文件库 +${rules.file}</span>
      <span class="exp-rule">${icon('comment')} 评论 +${rules.comment}</span>
      <span class="exp-rule">${icon('calendar')} 签到 +${rules.checkinBase}</span>
      <span class="exp-rule">${icon('sparkles')} 连签 7 天额外 +${rules.checkinWeekBonus}</span>
    </div>
  </section>`;

  const checkinHtml = `<section class="card checkin-card" aria-label="每日签到">
    <div class="checkin-head">
      <div>
        <span class="eyebrow">DAILY CHECK-IN</span>
        <h3>${icon('calendar')} 每日签到</h3>
      </div>
      <button class="btn ${checkin.checkedToday ? 'btn-ghost checkin-done' : 'btn-primary'} btn-sm" id="me-checkin" type="button" ${checkin.checkedToday ? 'disabled' : ''}>
        ${checkin.checkedToday ? `${icon('check')}<span>今日已签到</span>` : `${icon('calendar')}<span>签到 +${checkin.nextPoints} 积分</span>`}
      </button>
    </div>
    <div class="checkin-stats">
      <span>连续签到 <b>${checkin.streak}</b> 天</span>
      <span>累计签到 <b>${checkin.total}</b> 天</span>
      <span class="checkin-tip">连签越多，单日积分越多（每满 7 天额外奖励）</span>
    </div>
    ${weekStripHtml(checkin)}
  </section>`;

  const levelCheckinHtml = `<div class="level-checkin-grid">${levelHtml}${checkinHtml}</div>`;

  // 积分钱包入口：余额 + 签到 / 转账 / 我的装饰，圈主显示 ∞
  const walletCardHtml = (u) => {
    const unlimited = u.unlimitedPoints === true;
    const balance = unlimited ? '∞' : String(Math.max(0, Number(u.points) || 0));
    return `<section class="card wallet-card" aria-label="我的积分">
    <div class="wallet-head">
      <div class="wallet-title"><span class="wallet-ico">✦</span><div><span class="eyebrow">WALLET</span><h3>我的积分</h3></div></div>
      <div class="wallet-balance"><b>${balance}</b><span>积分${unlimited ? ' · 圈主无限' : ''}</span></div>
    </div>
    <div class="wallet-actions">
      <a class="wallet-act" href="#/wallet?tab=checkin"><span class="wa-ico">📅</span><b>签到</b><small>每日领积分</small></a>
      <a class="wallet-act" href="#/wallet?tab=transfer"><span class="wa-ico">🔁</span><b>转账</b><small>给同学转积分</small></a>
      <a class="wallet-act" href="#/wallet?tab=decor"><span class="wa-ico">🎨</span><b>装饰</b><small>购买个性装扮</small></a>
      <a class="wallet-act" href="#/wallet?tab=txns"><span class="wa-ico">🧾</span><b>流水</b><small>收支明细</small></a>
    </div>
  </section>`;
  };

  const tabCounts = {
    posts: posts.length,
    files: files.length,
    downloads: downloads.length,
    favorites: favorites.length,
    likes: likes.length,
    history: history.length,
  };

  const tabsHtml = `<nav class="lib-tabs" aria-label="我的库">
    ${LIB_TABS.map((t) => `<a class="lib-tab ${tab === t.id ? 'active' : ''}" href="#/me?tab=${t.id}">${icon(t.icon)}<span>${t.label}</span><em>${tabCounts[t.id]}</em></a>`).join('')}
  </nav>`;

  let contentHtml = '';
  if (tab === 'posts') {
    contentHtml = `<div class="me-content plain" id="me-content">
      ${posts.length
        ? `<div class="post-list" id="me-post-list">${posts.map((p) => postCardHtml(p, { allowDelete: true, canModerate: isMod })).join('')}</div>`
        : emptyState('compose', '还没有发布过帖子', '去首页分享你的第一条校园动态吧～', `<button class="btn btn-primary" id="me-empty-compose">${icon('plus')}<span>去发帖</span></button>`)}
    </div>`;
  } else if (tab === 'files') {
    contentHtml = `<div class="me-content plain" id="me-content">
      ${files.length
        ? `<div class="post-list" id="me-post-list">${files.map((p) => postCardHtml(p, { allowDelete: true, canModerate: isMod })).join('')}</div>`
        : emptyState('folder', '文件库还是空的', '可以发布一个空文件库再慢慢添加资料，也可以上传课件、学习资料或模板；支持个人编辑或共享编辑', `<button class="btn btn-primary" id="me-empty-file" type="button">${icon('plus')}<span>发布文件库</span></button>`)}
    </div>`;
  } else if (tab === 'downloads') {
    contentHtml = `<div class="me-content lib-pane" id="me-content">
      <div class="me-section-head">
        <h3>${icon('download')} 下载记录</h3>
        ${downloads.length ? `<button class="btn btn-ghost btn-sm danger-text" id="me-clear-downloads">${icon('trash')}<span>清空记录</span></button>` : ''}
      </div>
      ${downloads.length
        ? `<div class="record-list" id="me-download-list">${downloads.map((d) => `<div class="record-item" data-download-id="${escapeHtml(d.id)}">
            <span class="record-icon">${icon('file')}</span>
            <div class="record-main">
              <div class="record-name">${escapeHtml(d.attachmentName || '附件')}</div>
              <div class="record-meta"><span>${fmtSize(d.size)}</span><span>·</span><span>${fmtRelative(d.createdAt)}</span><span>·</span><span>来自《${escapeHtml(d.postTitle || '内容已删除')}》</span></div>
            </div>
            <div class="record-actions">
              <button class="btn btn-primary btn-xs" data-redownload="${escapeHtml(d.url)}" data-filename="${escapeHtml(d.attachmentName || '')}">${icon('download')}<span>重新下载</span></button>
              <button class="icon-btn" data-del-download="${escapeHtml(d.id)}" title="删除记录" aria-label="删除记录">${icon('trash')}</button>
            </div>
          </div>`).join('')}</div>`
        : emptyState('download', '还没有下载记录', '在帖子或文件库详情页下载附件后，会记录在这里，方便随时再次下载', `<a class="btn btn-primary" href="#/home?kind=file">去文件库看看</a>`)}
    </div>`;
  } else if (tab === 'favorites') {
    contentHtml = `<div class="me-content plain" id="me-content">
      ${favorites.length
        ? `<div class="post-list" id="me-post-list">${favorites.map((p) => postCardHtml(p, { canModerate: isMod })).join('')}</div>`
        : emptyState('star', '还没有收藏', '看到喜欢的帖子或资料，点一下收藏按钮就会出现在这里', `<a class="btn btn-primary" href="#/home">去逛逛</a>`)}
    </div>`;
  } else if (tab === 'likes') {
    contentHtml = `<div class="me-content plain" id="me-content">
      ${likes.length
        ? `<div class="post-list" id="me-post-list">${likes.map((p) => postCardHtml(p, { canModerate: isMod })).join('')}</div>`
        : emptyState('heart', '还没有点赞过内容', '给喜欢的帖子或文件库点个赞，它们会收进这里', `<a class="btn btn-primary" href="#/home">去逛逛</a>`)}
    </div>`;
  } else {
    contentHtml = `<div class="me-content lib-pane" id="me-content">
      <div class="me-section-head">
        <h3>${icon('history')} 浏览历史</h3>
        ${history.length ? `<button class="btn btn-ghost btn-sm danger-text" id="me-clear-history">${icon('trash')}<span>清空历史</span></button>` : ''}
      </div>
      ${history.length
        ? `<div class="record-list" id="me-history-list">${history.map((h) => {
            const p = h.post;
            return `<div class="record-item history-item" data-history-id="${escapeHtml(h.id)}">
              <span class="record-icon history-icon">${icon('eye')}</span>
              <a class="record-main" href="#/post/${escapeHtml(h.postId)}">
                <div class="record-name">${escapeHtml(p ? p.title : '内容已删除')}</div>
                <div class="record-meta">
                  ${p && p.kind === 'file' ? `<span class="chip-inline kind-inline">${icon('folder')} 文件库</span><span>·</span>` : ''}
                  ${p && p.category ? `<span class="chip-inline" style="--chip:${escapeHtml(p.category.color)}">${p.category.emoji || ''} ${escapeHtml(p.category.name)}</span><span>·</span>` : ''}
                  <span>${p && p.author ? escapeHtml(p.author.nickname) : '未知作者'}</span><span>·</span><span>${fmtRelative(h.viewedAt)}浏览</span>
                </div>
              </a>
              <div class="record-actions">
                <button class="icon-btn" data-del-history="${escapeHtml(h.id)}" title="删除记录" aria-label="删除记录">${icon('trash')}</button>
              </div>
            </div>`;
          }).join('')}</div>`
        : emptyState('history', '还没有浏览历史', '看过的帖子与文件库会自动出现在这里，方便找回感兴趣的内容', `<a class="btn btn-primary" href="#/home">去首页看看</a>`)}
    </div>`;
  }

  const libraryHtml = `<section class="card library-card" aria-label="我的库">
    <div class="library-head">
      <div class="library-title">
        <span class="library-icon">${icon('book')}</span>
        <div>
          <h2>我的库</h2>
          <p>帖子、文件库、下载、收藏、点赞和浏览历史，统一收在这里</p>
        </div>
      </div>
      <div class="library-quick">
        <button class="btn btn-primary btn-sm" id="lib-new-content" type="button">${icon('plus')}<span>发布内容</span></button>
      </div>
    </div>
    ${tabsHtml}
    <div class="library-body">${contentHtml}</div>
  </section>`;

  const localClientHtml = `<section class="card local-client-card" aria-label="本地入口">
    <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:center;justify-content:space-between">
      <div style="flex:1 1 240px;min-width:0">
        <h2 style="margin:0 0 4px;font-size:16px;display:flex;align-items:center;gap:8px">${icon('download')}<span>本地入口</span></h2>
        <p style="margin:0;font-size:13px;line-height:1.7;color:var(--text-2,#5b6474)">在电脑上装一个入口：页面从本机秒开，账号和帖子还是线上同一个校园圈，用原来的账号编号 + 密码登录即可。</p>
      </div>
      <a class="btn btn-primary btn-sm" href="#/download">${icon('download')}<span>获取本地入口</span></a>
    </div>
  </section>`;

  const html = `<div class="me-page">
    ${mobileHeader('我的', `<a class="icon-btn" href="#/personalize" aria-label="装扮中心" title="装扮中心">${icon('palette')}</a><button class="icon-btn" id="me-top-edit" aria-label="编辑资料">${icon('edit')}</button>`)}
    ${profileHtml}
    ${walletCardHtml(user)}
    ${levelCheckinHtml}
    ${libraryHtml}
    ${localClientHtml}
  </div>`;

  function openEditModal() {
    let avatarUrl = user.avatar || null;
    let color = Number.isInteger(user.color) ? user.color : 0;
    let uploading = false;
    const palette = Array.from({ length: 8 }, (_, i) => i);
    const overlay = openModal(`
      <div class="modal-head">
        <h3>${icon('edit')} 编辑个人资料</h3>
        <button class="icon-btn" data-close aria-label="关闭">${icon('close')}</button>
      </div>
      <form class="modal-body profile-form" id="edit-profile-form" novalidate>
        <div class="avatar-edit-row">
          <div class="avatar-preview" id="edit-avatar-preview"></div>
          <div class="avatar-edit-actions">
            <div class="upload-row">
              <label class="upload-btn">${icon('camera')}<span>上传头像</span><input type="file" id="edit-avatar-file" accept="image/*" hidden></label>
              <button type="button" class="btn btn-ghost btn-sm" id="edit-avatar-reset">使用文字头像</button>
            </div>
            <span class="label-hint">支持 JPG / PNG / WebP，单个文件 ≤ 25MB</span>
          </div>
        </div>
        <div class="field">
          <label>文字头像底色</label>
          <div class="color-picker" id="edit-colors">
            ${palette.map((c) => `<button type="button" class="color-dot av-c${c} ${c === color ? 'active' : ''}" data-color="${c}" aria-label="底色 ${c + 1}"></button>`).join('')}
          </div>
        </div>
        <div class="field">
          <label for="edit-nickname">昵称</label>
          <input id="edit-nickname" name="nickname" maxlength="16" value="${escapeHtml(user.nickname)}" autocomplete="off">
        </div>
        <div class="field">
          <label for="edit-bio">个性签名 <span class="label-hint">最多 80 字</span></label>
          <textarea id="edit-bio" name="bio" rows="2" maxlength="80" placeholder="介绍一下自己吧～">${escapeHtml(user.bio || '')}</textarea>
        </div>
        <div class="field-row">
          <div class="field grow">
            <label for="edit-school">学校</label>
            <input id="edit-school" name="school" maxlength="30" value="${escapeHtml(user.school || '')}" placeholder="例如：芜湖一中">
          </div>
          <div class="field grow">
            <label for="edit-class">班级</label>
            <input id="edit-class" name="className" maxlength="20" value="${escapeHtml(user.className || '')}" placeholder="例如：高二(3)班">
          </div>
        </div>
        <div class="field">
          <label for="edit-gender">性别</label>
          <select id="edit-gender" name="gender">
            ${['男', '女', '保密'].map((g) => `<option value="${g}" ${user.gender === g ? 'selected' : ''}>${g}</option>`).join('')}
          </select>
        </div>
        <div class="form-error" id="edit-error" hidden></div>
        <div class="modal-foot">
          <button type="button" class="btn btn-ghost" data-close>取消</button>
          <button type="submit" class="btn btn-primary" id="edit-submit">${icon('check')}<span>保存修改</span></button>
        </div>
      </form>
    `, { className: 'modal-md', bottomSheet: true });

    const preview = overlay.querySelector('#edit-avatar-preview');
    const fileInput = overlay.querySelector('#edit-avatar-file');
    const errBox = overlay.querySelector('#edit-error');
    const submitBtn = overlay.querySelector('#edit-submit');
    const form = overlay.querySelector('#edit-profile-form');
    const nickInput = overlay.querySelector('#edit-nickname');

    function refreshPreview() {
      preview.innerHTML = avatarHtml({ nickname: nickInput.value.trim() || '?', avatar: avatarUrl, color, prefs: user.prefs }, 'xl');
    }
    function showErr(msg) { errBox.textContent = msg; errBox.hidden = false; }
    refreshPreview();

    overlay.querySelector('#edit-colors').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-color]');
      if (!btn) return;
      color = Number(btn.dataset.color);
      overlay.querySelectorAll('.color-dot').forEach((d) => d.classList.toggle('active', Number(d.dataset.color) === color));
      refreshPreview();
    });
    nickInput.addEventListener('input', refreshPreview);

    fileInput.addEventListener('change', async () => {
      const file = (fileInput.files || [])[0];
      fileInput.value = '';
      if (!file) return;
      if (!file.type.startsWith('image/')) { showErr('请选择图片文件作为头像'); return; }
      if (file.size > 25 * 1024 * 1024) { showErr('头像图片不能超过 25MB'); return; }
      errBox.hidden = true;
      uploading = true;
      preview.innerHTML = `<div class="avatar avatar-xl uploading-avatar"><span class="spinner light"></span></div>`;
      try {
        const res = await uploadFile(file);
        avatarUrl = res.url;
        toast('头像上传成功，记得点击保存', 'success');
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        uploading = false;
        refreshPreview();
      }
    });

    overlay.querySelector('#edit-avatar-reset').addEventListener('click', () => {
      avatarUrl = null;
      refreshPreview();
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errBox.hidden = true;
      if (uploading) { showErr('头像正在上传，请稍候再保存'); return; }
      const nickname = nickInput.value.trim();
      const bioVal = overlay.querySelector('#edit-bio').value.trim();
      const school = overlay.querySelector('#edit-school').value.trim();
      const className = overlay.querySelector('#edit-class').value.trim();
      const gender = overlay.querySelector('#edit-gender').value;
      if (!nickname) { showErr('昵称不能为空'); nickInput.focus(); return; }
      submitBtn.disabled = true;
      const original = submitBtn.innerHTML;
      submitBtn.innerHTML = '<span class="spinner light"></span><span>保存中…</span>';
      try {
        const res = await api('/api/me', {
          method: 'PATCH',
          body: { nickname, bio: bioVal, school, className, gender, color, avatar: avatarUrl || '' },
        });
        ctxArg.state.user = res.user;
        closeModal();
        toast('资料已更新', 'success');
        if (typeof ctx.updateSidebarUser === 'function') ctx.updateSidebarUser();
        ctx.refreshMe();
        ctx.navigate('#/me?tab=' + tab);
      } catch (err) {
        showErr(err.message);
        submitBtn.disabled = false;
        submitBtn.innerHTML = original;
      }
    });
  }

  // ---- 反馈：写反馈 + 我的反馈（圈主在「圈主管理」里能看到并处理） ----
  const FB_CATS = [
    { id: 'bug', label: '问题报错' },
    { id: 'feature', label: '功能建议' },
    { id: 'report', label: '内容举报' },
    { id: 'other', label: '其他' },
  ];
  const FB_STATUS = { open: '待处理', done: '已处理', rejected: '不采纳' };

  function fbItemHtml(f) {
    const st = FB_STATUS[f.status] || '待处理';
    return `<li class="fb-item">
      <div class="fb-item-head">
        <span class="fb-cat">${escapeHtml(f.categoryLabel || '其他')}</span>
        <span class="fb-status fb-${escapeHtml(f.status)}">${escapeHtml(st)}</span>
        <span class="fb-time">${escapeHtml(fmtRelative(f.createdAt))}</span>
      </div>
      <div class="fb-body">${escapeHtml(f.content || '')}</div>
      ${f.contact ? `<div class="fb-meta">联系方式：${escapeHtml(f.contact)}</div>` : ''}
      ${f.adminNote ? `<div class="fb-note">${icon('info')}<span>回复：${escapeHtml(f.adminNote)}</span></div>` : ''}
    </li>`;
  }

  function openFeedbackModal() {
    const overlay = openModal(`
      <div class="modal-head">
        <h3>${icon('comment')} 反馈</h3>
        <button class="icon-btn" data-close aria-label="关闭">${icon('close')}</button>
      </div>
      <div class="modal-body">
        <div class="seg-tabs fb-tabs">
          <button class="seg-tab active" data-fbtab="write">写反馈</button>
          <button class="seg-tab" data-fbtab="list">我的反馈 <span id="fb-count"></span></button>
        </div>
        <form class="profile-form" id="fb-form" novalidate>
          <div class="field">
            <label for="fb-category">类型</label>
            <select id="fb-category">
              ${FB_CATS.map((c) => `<option value="${c.id}">${c.label}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="fb-content">内容</label>
            <textarea id="fb-content" rows="5" maxlength="500" placeholder="遇到的问题 / 想要的功能，写清在哪一步、看到什么，圈主更好处理"></textarea>
            <small class="field-hint"><span id="fb-len">0</span>/500，至少 4 个字</small>
          </div>
          <div class="field">
            <label for="fb-contact">联系方式（选填）</label>
            <input id="fb-contact" maxlength="40" placeholder="QQ / 微信，方便圈主找你对一下">
          </div>
          <div class="demo-note" id="fb-error" hidden>${icon('info')}<span></span></div>
          <div class="modal-foot">
            <button class="btn btn-ghost" type="button" data-close>取消</button>
            <button class="btn btn-primary" type="submit" id="fb-submit">${icon('send')} 提交反馈</button>
          </div>
        </form>
        <div id="fb-list" hidden>
          <ul class="fb-list" id="fb-items"></ul>
          <div class="fb-empty" id="fb-empty" hidden>还没有提交过反馈</div>
        </div>
      </div>
    `, { className: 'modal-md' });
    if (!overlay) return;

    const form = overlay.querySelector('#fb-form');
    const listBox = overlay.querySelector('#fb-list');
    const items = overlay.querySelector('#fb-items');
    const empty = overlay.querySelector('#fb-empty');
    const errBox = overlay.querySelector('#fb-error');
    const submitBtn = overlay.querySelector('#fb-submit');
    const contentInput = overlay.querySelector('#fb-content');
    const lenLabel = overlay.querySelector('#fb-len');
    const countLabel = overlay.querySelector('#fb-count');

    contentInput.addEventListener('input', () => { lenLabel.textContent = String(contentInput.value.trim().length); });

    async function loadMine() {
      try {
        const res = await api('/api/feedback/mine', { silent: true });
        const rows = res.feedback || [];
        const open = rows.filter((f) => f.status === 'open').length;
        countLabel.textContent = rows.length ? `(${open ? open + ' 条待处理 / ' : ''}${rows.length})` : '';
        items.innerHTML = rows.map(fbItemHtml).join('');
        empty.hidden = rows.length > 0;
      } catch (err) {
        empty.hidden = false;
        empty.textContent = err.message || '读取反馈失败';
      }
    }

    overlay.querySelectorAll('[data-fbtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        overlay.querySelectorAll('[data-fbtab]').forEach((b) => b.classList.toggle('active', b === btn));
        const write = btn.dataset.fbtab === 'write';
        form.hidden = !write;
        listBox.hidden = write;
        if (!write) loadMine();
      });
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const content = contentInput.value.trim();
      const contact = overlay.querySelector('#fb-contact').value.trim();
      const category = overlay.querySelector('#fb-category').value;
      if (content.length < 4) {
        errBox.hidden = false;
        errBox.querySelector('span').textContent = '反馈内容至少 4 个字';
        return;
      }
      errBox.hidden = true;
      submitBtn.disabled = true;
      try {
        await api('/api/feedback', { method: 'POST', body: { category, content, contact } });
        toast('反馈已提交，圈主会看到', 'success');
        contentInput.value = '';
        overlay.querySelector('#fb-contact').value = '';
        lenLabel.textContent = '0';
        submitBtn.disabled = false;
        overlay.querySelector('[data-fbtab="list"]').click();
      } catch (err) {
        errBox.hidden = false;
        errBox.querySelector('span').textContent = err.message || '提交失败，请稍后重试';
        submitBtn.disabled = false;
      }
    });

    loadMine();
  }

  function openPasswordModal() {
    const hasPassword = !!user.hasPassword;
    const overlay = openModal(`
      <div class="modal-head">
        <h3>${icon('lock')} ${hasPassword ? '修改密码' : '设置密码'}</h3>
        <button class="icon-btn" data-close aria-label="关闭">${icon('close')}</button>
      </div>
      <form class="modal-body profile-form" id="password-form" novalidate>
        ${hasPassword ? `<div class="field">
          <label for="pwd-current">当前密码</label>
          <input id="pwd-current" name="currentPassword" type="password" maxlength="64" autocomplete="current-password" placeholder="请输入当前使用的密码">
        </div>` : `<div class="demo-note">${icon('info')}<span>当前账号还没有密码。设置后即可用「账号 ${escapeHtml(String(user.accountNo || '—'))} + 密码」登录。</span></div>`}
        <div class="field">
          <label for="pwd-new">新密码 <span class="label-hint">6-64 位</span></label>
          <input id="pwd-new" name="newPassword" type="password" maxlength="64" autocomplete="new-password" placeholder="请输入新密码">
        </div>
        <div class="field">
          <label for="pwd-confirm">确认新密码</label>
          <input id="pwd-confirm" name="confirmPassword" type="password" maxlength="64" autocomplete="new-password" placeholder="请再次输入新密码">
        </div>
        <div class="form-error" id="pwd-error" hidden></div>
        <div class="modal-foot">
          <button type="button" class="btn btn-ghost" data-close>取消</button>
          <button type="submit" class="btn btn-primary" id="pwd-submit">${icon('check')}<span>${hasPassword ? '确认修改' : '设置密码'}</span></button>
        </div>
      </form>
    `, { className: 'modal-sm', bottomSheet: true });

    const form = overlay.querySelector('#password-form');
    const errBox = overlay.querySelector('#pwd-error');
    const submitBtn = overlay.querySelector('#pwd-submit');
    const currentInput = overlay.querySelector('#pwd-current');
    const newInput = overlay.querySelector('#pwd-new');
    const confirmInput = overlay.querySelector('#pwd-confirm');

    function showErr(msg) {
      errBox.textContent = msg;
      errBox.hidden = false;
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errBox.hidden = true;
      const currentPassword = currentInput ? currentInput.value : '';
      const newPassword = newInput.value;
      const confirm = confirmInput.value;
      if (hasPassword && !currentPassword) {
        showErr('请输入当前密码');
        currentInput.focus();
        return;
      }
      const len = Array.from(newPassword).length;
      if (len < 6 || len > 64) {
        showErr('密码需为 6-64 位');
        newInput.focus();
        return;
      }
      if (!newPassword.trim()) {
        showErr('密码不能全为空格');
        newInput.focus();
        return;
      }
      if (newPassword !== confirm) {
        showErr('两次输入的新密码不一致');
        confirmInput.focus();
        return;
      }
      submitBtn.disabled = true;
      const original = submitBtn.innerHTML;
      submitBtn.innerHTML = '<span class="spinner light"></span><span>保存中…</span>';
      try {
        const res = await api('/api/auth/password', {
          method: 'POST',
          body: { currentPassword, newPassword },
        });
        ctxArg.state.user = res.user;
        closeModal();
        toast(hasPassword ? '密码已修改' : '密码设置成功，下次可用账号 + 密码登录', 'success');
        if (typeof ctx.updateSidebarUser === 'function') ctx.updateSidebarUser();
        if (typeof ctx.refreshMe === 'function') ctx.refreshMe();
        ctx.navigate('#/me?tab=' + tab);
      } catch (err) {
        showErr(err.message);
        submitBtn.disabled = false;
        submitBtn.innerHTML = original;
      }
    });

    setTimeout(() => {
      if (currentInput) currentInput.focus();
      else newInput.focus();
    }, 120);
  }

  // 绑定 / 改绑邮箱：邮箱 + 验证码（未配置发信服务时验证码直接回显）
  function openEmailModal() {
    const current = user.email || '';
    const overlay = openModal(`
      <div class="modal-head">
        <h3>${icon('link')} ${current ? '改绑邮箱' : '绑定邮箱'}</h3>
        <button class="icon-btn" data-close aria-label="关闭">${icon('close')}</button>
      </div>
      <form class="modal-body profile-form" id="email-form" novalidate>
        <div class="demo-note">${icon('info')}<span>绑定后可用邮箱找回密码，别人也能用邮箱找到你。当前${current ? '已绑定 ' + escapeHtml(current) : '还没有绑定邮箱'}。</span></div>
        <div class="field">
          <label for="bind-email">邮箱</label>
          <input id="bind-email" name="email" type="email" maxlength="64" autocomplete="email" placeholder="例如 xiaoman@qq.com" value="${escapeHtml(current)}">
        </div>
        <div class="field">
          <label for="bind-code">验证码</label>
          <div class="field-inline">
            <input id="bind-code" name="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="6 位验证码">
            <button type="button" class="btn btn-ghost" id="bind-code-btn">获取验证码</button>
          </div>
          <p class="field-tip" id="bind-code-tip" hidden></p>
        </div>
        <div class="form-error" id="email-error" hidden></div>
        <div class="modal-foot">
          <button type="button" class="btn btn-ghost" data-close>取消</button>
          <button type="submit" class="btn btn-primary" id="email-submit">${icon('check')}<span>保存邮箱</span></button>
        </div>
      </form>
    `, { className: 'modal-sm', bottomSheet: true });

    const form = overlay.querySelector('#email-form');
    const errBox = overlay.querySelector('#email-error');
    const emailInput = overlay.querySelector('#bind-email');
    const codeInput = overlay.querySelector('#bind-code');
    const codeBtn = overlay.querySelector('#bind-code-btn');
    const codeTip = overlay.querySelector('#bind-code-tip');
    const submitBtn = overlay.querySelector('#email-submit');

    function showErr(msg) {
      errBox.textContent = msg;
      errBox.hidden = false;
    }

    codeBtn.addEventListener('click', async () => {
      errBox.hidden = true;
      const email = emailInput.value.trim();
      if (!email) {
        showErr('请先填写邮箱');
        emailInput.focus();
        return;
      }
      codeBtn.disabled = true;
      codeBtn.textContent = '发送中…';
      try {
        const res = await api('/api/auth/bind-code', { method: 'POST', body: { email }, silent: true });
        codeTip.hidden = false;
        if (res.devCode) {
          codeTip.textContent = `未配置发信服务，本次验证码：${res.devCode}（${Math.round((res.expiresIn || 600) / 60)} 分钟内有效）`;
          codeInput.value = res.devCode;
        } else {
          codeTip.textContent = res.message || '验证码已发送，请查收邮箱';
        }
        toast('验证码已发送', 'success');
        let left = 60;
        const timer = setInterval(() => {
          left -= 1;
          if (left <= 0) {
            clearInterval(timer);
            codeBtn.disabled = false;
            codeBtn.textContent = '重新获取';
          } else {
            codeBtn.textContent = `${left}s 后重发`;
          }
        }, 1000);
      } catch (err) {
        showErr(err.message || '验证码发送失败');
        codeBtn.disabled = false;
        codeBtn.textContent = '获取验证码';
      }
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errBox.hidden = true;
      const email = emailInput.value.trim();
      const code = codeInput.value.trim();
      if (!email) {
        showErr('请填写邮箱');
        emailInput.focus();
        return;
      }
      if (!/^\d{6}$/.test(code)) {
        showErr('请输入 6 位验证码');
        codeInput.focus();
        return;
      }
      submitBtn.disabled = true;
      const original = submitBtn.innerHTML;
      submitBtn.innerHTML = '<span class="spinner light"></span><span>保存中…</span>';
      try {
        const res = await api('/api/me/email', { method: 'POST', body: { email, code } });
        ctxArg.state.user = res.user;
        closeModal();
        toast('邮箱已绑定', 'success');
        if (typeof ctx.updateSidebarUser === 'function') ctx.updateSidebarUser();
        if (typeof ctx.refreshMe === 'function') ctx.refreshMe();
        ctx.navigate('#/me?tab=' + tab);
      } catch (err) {
        showErr(err.message);
        submitBtn.disabled = false;
        submitBtn.innerHTML = original;
      }
    });

    setTimeout(() => emailInput.focus(), 120);
  }

  return {
    html,
    mount(page) {
      ['#me-edit', '#me-avatar-edit', '#me-top-edit'].forEach((sel) => {
        const btn = page.querySelector(sel);
        if (btn) btn.addEventListener('click', openEditModal);
      });
      const pwdBtn = page.querySelector('#me-password');
      if (pwdBtn) pwdBtn.addEventListener('click', openPasswordModal);
      const emailBtn = page.querySelector('#me-email');
      if (emailBtn) emailBtn.addEventListener('click', openEmailModal);
      const fbBtn = page.querySelector('#me-feedback');
      if (fbBtn) fbBtn.addEventListener('click', openFeedbackModal);

      const checkinBtn = page.querySelector('#me-checkin');
      if (checkinBtn) {
        checkinBtn.addEventListener('click', async () => {
          if (checkinBtn.disabled) return;
          checkinBtn.disabled = true;
          try {
            const res = await api('/api/checkin', { method: 'POST' });
            if (res.user) {
              ctxArg.state.user = res.user;
              if (typeof ctx.updateSidebarUser === 'function') ctx.updateSidebarUser();
            }
            if (res.alreadyChecked) {
              toast('今天已经签到过啦，明天再来吧～', 'info');
            } else {
              const bits = [];
              if (res.pointsGained) bits.push(`积分 +${res.pointsGained}`);
              if (res.reward) bits.push(`经验 +${res.reward}`);
              toast(`签到成功，${bits.join('、')}，已连续签到 ${res.streak} 天`, 'success', 3000);
              if (res.levelUp && res.levelInfo) {
                toast(`等级提升至 Lv.${res.levelInfo.level} · ${res.levelInfo.title}`, 'success', 3800);
              }
            }
            ctx.refreshMe();
            ctx.navigate('#/me?tab=' + tab);
          } catch (err) {
            toast(err.message, 'error');
            checkinBtn.disabled = false;
          }
        });
      }

      const exportBtn = page.querySelector('#me-export');
      if (exportBtn) {
        exportBtn.addEventListener('click', async () => {
          try {
            await protectedDownload('/api/me/export', 'campus-circle-export.json');
            toast('已开始导出个人数据（JSON 文件）', 'success');
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      }

      const logoutBtn = page.querySelector('#me-logout');
      if (logoutBtn) logoutBtn.addEventListener('click', () => ctx.logout());

      const claimBtn = page.querySelector('#me-claim-owner');
      if (claimBtn) {
        claimBtn.addEventListener('click', async () => {
          const ok = await confirmDialog({
            title: '认领圈主',
            text: '认领后你将获得圈主权限：删除帖子、设置置顶、查看与创建账号、注销账号、设置管理员。确认认领吗？',
            confirmText: '认领',
          });
          if (!ok) return;
          claimBtn.disabled = true;
          try {
            await api('/api/admin/claim-owner', { method: 'POST' });
            toast('已认领圈主，欢迎回来！', 'success');
            ctx.refreshMe();
            ctx.navigate('#/me');
          } catch (err) {
            toast(err.message, 'error');
          } finally {
            claimBtn.disabled = false;
          }
        });
      }

      const openCompose = (kind) => ctx.openComposer({
        kind,
        onCreated: (post) => ctx.navigate('#/post/' + post.id),
      });
      const newContentBtn = page.querySelector('#lib-new-content');
      if (newContentBtn) newContentBtn.addEventListener('click', () => openCompose(tab === 'files' ? 'file' : 'post'));
      const emptyCompose = page.querySelector('#me-empty-compose');
      if (emptyCompose) emptyCompose.addEventListener('click', () => openCompose('post'));
      const emptyFile = page.querySelector('#me-empty-file');
      if (emptyFile) emptyFile.addEventListener('click', () => openCompose('file'));

      const postList = page.querySelector('#me-post-list');
      if (postList) {
        bindPostActions(postList, {
          allowDelete: tab === 'posts' || tab === 'files',
          canModerate: isMod,
          onDeleted() {
            ctx.refreshCategories();
            ctx.refreshMe();
            ctx.navigate('#/me?tab=' + tab);
          },
          onFavoriteChanged(id, res) {
            ctx.refreshMe();
            if (tab === 'favorites' && !res.favorited) ctx.navigate('#/me?tab=favorites');
          },
          onLikeChanged(id, res) {
            if (tab === 'likes' && !res.liked) ctx.navigate('#/me?tab=likes');
          },
          onDownloaded() {
            ctx.refreshMe();
            if (tab === 'downloads') ctx.navigate('#/me?tab=downloads');
          },
        });
      }

      const content = page.querySelector('#me-content');
      if (content && tab === 'downloads') {
        content.addEventListener('click', async (e) => {
          const redl = e.target.closest('[data-redownload]');
          if (redl) {
            triggerDownload(redl.dataset.redownload, redl.dataset.filename || '');
            toast('已开始重新下载', 'success');
            return;
          }
          const del = e.target.closest('[data-del-download]');
          if (del) {
            try {
              await api(`/api/me/downloads/${encodeURIComponent(del.dataset.delDownload)}`, { method: 'DELETE' });
              toast('已删除该下载记录', 'success');
              ctx.refreshMe();
              ctx.navigate('#/me?tab=downloads');
            } catch (err) {
              toast(err.message, 'error');
            }
            return;
          }
          if (e.target.closest('#me-clear-downloads')) {
            const ok = await confirmDialog({
              title: '清空下载记录',
              text: '确定要清空全部下载记录吗？已下载到本地的文件不受影响。',
              confirmText: '清空', danger: true,
            });
            if (!ok) return;
            try {
              await api('/api/me/downloads', { method: 'DELETE' });
              toast('下载记录已清空', 'success');
              ctx.refreshMe();
              ctx.navigate('#/me?tab=downloads');
            } catch (err) {
              toast(err.message, 'error');
            }
          }
        });
      }

      if (content && tab === 'history') {
        content.addEventListener('click', async (e) => {
          const del = e.target.closest('[data-del-history]');
          if (del) {
            e.preventDefault();
            try {
              await api(`/api/me/history/${encodeURIComponent(del.dataset.delHistory)}`, { method: 'DELETE' });
              toast('已删除该浏览记录', 'success');
              ctx.refreshMe();
              ctx.navigate('#/me?tab=history');
            } catch (err) {
              toast(err.message, 'error');
            }
            return;
          }
          if (e.target.closest('#me-clear-history')) {
            const ok = await confirmDialog({
              title: '清空浏览历史',
              text: '确定要清空全部浏览历史吗？此操作无法撤销。',
              confirmText: '清空', danger: true,
            });
            if (!ok) return;
            try {
              await api('/api/me/history', { method: 'DELETE' });
              toast('浏览历史已清空', 'success');
              ctx.refreshMe();
              ctx.navigate('#/me?tab=history');
            } catch (err) {
              toast(err.message, 'error');
            }
          }
        });
      }
    },
  };
}
