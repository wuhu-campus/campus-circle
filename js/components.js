// 复用组件：帖子卡片、栏目标签、附件胶囊、空状态

import { icon, escapeHtml, avatarHtml, fmtRelative, fmtSize, highlight, toast, confirmDialog, titleBadgeHtml, roleBadgeHtml, brandMarkHtml, openModal, closeModal } from './ui.js';
import { api, triggerDownload } from './api.js';
import { assetUrl } from './config.js';

export function categoryChip(cat) {
  if (!cat) return '';
  return `<a class="chip chip-cat" href="#/home?category=${encodeURIComponent(cat.id)}" style="--chip:${escapeHtml(cat.color || '#6366f1')}">${cat.emoji || ''} ${escapeHtml(cat.name)}</a>`;
}

export function tagsHtml(tags) {
  if (!tags || !tags.length) return '';
  return `<div class="post-tags">${tags.map((t) => `<span class="tag">#${escapeHtml(t)}</span>`).join('')}</div>`;
}

export function attachmentPill(att, clickable = false) {
  if (!att) return '';
  const inner = `<span class="att-icon">${icon('file')}</span>
    <span class="att-info"><span class="att-name">${escapeHtml(att.name)}</span><span class="att-size">${fmtSize(att.size)} · ${clickable ? '点击下载' : '点击查看并下载'}</span></span>
    <span class="att-action">${clickable ? icon('download') : icon('next')}</span>`;
  if (clickable) {
    return `<button class="attachment-pill" data-download-post="${att.postId || ''}">${inner}</button>`;
  }
  return `<div class="attachment-pill static">${inner}</div>`;
}

export function kindBadgeHtml(kind) {
  if (kind !== 'file') return '';
  return `<span class="kind-badge">${icon('folder')}<span>文件库</span></span>`;
}

export function libraryModeBadgeHtml(mode) {
  const shared = mode === 'shared';
  return `<span class="lib-mode-badge${shared ? ' shared' : ' personal'}">${icon(shared ? 'users' : 'lock')}<span>${shared ? '共享编辑' : '个人编辑'}</span></span>`;
}

export function postCardHtml(post, { query = '', allowDelete = false, canModerate = false } = {}) {
  const author = post.author || { nickname: '未知用户', color: 0 };
  const q = query || '';
  const isFile = post.kind === 'file';
  const files = isFile
    ? (Array.isArray(post.files) ? post.files : (post.attachment ? [post.attachment] : []))
    : [];
  let imagesHtml = '';
  if (!isFile && post.images && post.images.length) {
    const n = Math.min(4, post.images.length);
    imagesHtml = `<div class="post-images n${n}">${post.images.slice(0, 4).map((src) =>
      `<span class="post-img"><img src="${escapeHtml(assetUrl(src))}" alt="帖子图片" loading="lazy"></span>`).join('')}</div>`;
  }
  const coverHtml = isFile && post.cover
    ? `<span class="post-card-cover"><img src="${escapeHtml(assetUrl(post.cover))}" alt="文件库封面" loading="lazy"></span>`
    : '';
  const libraryHtml = isFile
    ? `<div class="post-library-box">
        <div class="post-library-top">
          ${libraryModeBadgeHtml(post.libraryMode)}
          <span class="post-library-count">${icon('folder')}<span>${files.length ? `${files.length} 个文件` : '空文件库'}</span></span>
        </div>
        ${files.length
          ? `<div class="post-library-file">${icon('file')}<span>${escapeHtml(files[0].name)}${files.length > 1 ? ` 等 ${files.length} 个文件` : ''}</span></div>`
          : `<div class="post-library-empty">${icon('paperclip')}<span>还没有文件，点进文件库添加资料</span></div>`}
      </div>`
    : '';
  const attHtml = !isFile && post.attachment ? `<div class="post-att">${attachmentPill(post.attachment, false)}</div>` : '';
  const excerptHtml = post.excerpt ? `<p class="post-excerpt">${highlight(post.excerpt, q)}</p>` : '';
  const paidChip = Number(post.pointsPrice) > 0
    ? `<span class="paid-chip ${post.locked ? 'locked' : 'unlocked'}">${post.locked ? '🔒' : '✦'} 付费 ${Number(post.pointsPrice)} 积分${post.locked ? ' · 解锁后可查看' : ' · 已解锁'}</span>`
    : '';
  const tipChip = Number(post.tipTotal) > 0
    ? `<span class="tip-chip" title="${Number(post.tipCount) || 0} 人次打赏">✦ 获打赏 ${Number(post.tipTotal)}</span>`
    : '';
  const quickDl = isFile ? (files.length === 1 ? files[0] : null) : post.attachment;
  const dlBtn = quickDl
    ? `<button class="act-btn dl-btn" data-download-post="${escapeHtml(post.id)}" data-dl-url="${escapeHtml(quickDl.url)}" data-dl-name="${escapeHtml(quickDl.name)}" aria-label="下载附件" title="下载附件">${icon('download')}<span>下载</span></button>`
    : '';
  const pinBtn = canModerate
    ? `<button class="act-btn pin-btn ${post.pinned ? 'active' : ''} ml-auto" data-pin-post="${escapeHtml(post.id)}" data-pinned="${post.pinned ? '1' : '0'}" aria-label="${post.pinned ? '取消置顶' : '设为置顶'}" title="${post.pinned ? '取消置顶' : '设为置顶'}">${icon('pin')}<span>${post.pinned ? '已置顶' : '置顶'}</span></button>`
    : '';
  const canDelete = allowDelete && (post.mine || canModerate);
  const shareCls = pinBtn ? '' : ' ml-auto';
  return `<article class="card post-card${isFile ? ' file-kind' : ''}" data-post-id="${escapeHtml(post.id)}">
    <div class="post-head">
      <a class="author" href="#/user/${escapeHtml(author.id)}">
        ${avatarHtml(author, 'sm')}
        <span class="author-meta">
          <span class="author-name"><span class="author-name-text">${highlight(author.nickname || '', q)}</span>${roleBadgeHtml(author, 'role-badge-sm')}${titleBadgeHtml(author, 'title-badge-sm')}</span>
          <span class="post-time">${fmtRelative(post.createdAt)}</span>
        </span>
      </a>
      <span class="post-head-tags">${kindBadgeHtml(post.kind)}${categoryChip(post.category)}</span>
    </div>
    <a class="post-main" href="#/post/${escapeHtml(post.id)}">
      ${coverHtml}
      <h3 class="post-title">${highlight(post.title, q)}</h3>
      ${paidChip}
      ${tipChip}
      ${excerptHtml}
      ${imagesHtml}
      ${libraryHtml}
      ${attHtml}
      ${tagsHtml(post.tags)}
    </a>
    <div class="post-foot">
      <button class="act-btn like-btn ${post.liked ? 'active' : ''}" data-like="${escapeHtml(post.id)}" aria-label="点赞" title="点赞">
        ${icon('heart')}<span class="like-count">${post.likeCount || 0}</span>
      </button>
      <button class="act-btn fav-btn ${post.favorited ? 'active' : ''}" data-fav="${escapeHtml(post.id)}" aria-label="收藏" title="收藏">
        ${icon('star')}<span class="fav-count">${post.favoriteCount || 0}</span>
      </button>
      <a class="act-btn" href="#/post/${escapeHtml(post.id)}">${icon('comment')}<span>${post.commentCount || 0}</span></a>
      <span class="act-btn static">${icon('eye')}<span>${post.views || 0}</span></span>
      ${dlBtn}
      ${pinBtn}
      ${canDelete ? `<button class="act-btn danger${shareCls}" data-delete-post="${escapeHtml(post.id)}">${icon('trash')}<span>删除</span></button>` : ''}
    </div>
  </article>`;
}

export function mobileHeader(title, rightHtml = '', sub = '') {
  return `<header class="mobile-top">
    <div class="mobile-top-left">${brandMarkHtml('sm')}<div><h2 class="mobile-top-title">${escapeHtml(title)}</h2>${sub ? `<span class="mobile-top-sub">${escapeHtml(sub)}</span>` : ''}</div></div>
    <div class="mobile-top-right">${rightHtml}</div>
  </header>`;
}

export function emptyState(iconName, title, desc = '', actionHtml = '') {
  return `<div class="empty-state">
    <div class="empty-icon">${icon(iconName)}</div>
    <h4>${escapeHtml(title)}</h4>
    ${desc ? `<p>${escapeHtml(desc)}</p>` : ''}
    ${actionHtml}
  </div>`;
}

export function loadingHtml(text = '加载中…') {
  return `<div class="loading-box"><span class="spinner"></span><span>${escapeHtml(text)}</span></div>`;
}

// 绑定帖子卡片上的点赞 / 收藏 / 下载 / 删除（事件委托，只在容器上绑定一次即可）
export function bindPostActions(root, {
  allowDelete = false,
  canModerate = false,
  onDeleted = null,
  onPinned = null,
  onFavoriteChanged = null,
  onLikeChanged = null,
  onDownloaded = null,
} = {}) {
  root.addEventListener('click', async (e) => {
    const likeBtn = e.target.closest('[data-like]');
    if (likeBtn) {
      e.preventDefault();
      e.stopPropagation();
      if (likeBtn.dataset.busy === '1') return;
      likeBtn.dataset.busy = '1';
      const id = likeBtn.dataset.like;
      try {
        const res = await api(`/api/posts/${id}/like`, { method: 'POST' });
        document.querySelectorAll(`[data-like="${CSS.escape(id)}"]`).forEach((btn) => {
          btn.classList.toggle('active', !!res.liked);
          const cnt = btn.querySelector('.like-count');
          if (cnt) cnt.textContent = String(res.likeCount);
        });
        if (onLikeChanged) onLikeChanged(id, res);
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        likeBtn.dataset.busy = '';
      }
      return;
    }

    const favBtn = e.target.closest('[data-fav]');
    if (favBtn) {
      e.preventDefault();
      e.stopPropagation();
      if (favBtn.dataset.busy === '1') return;
      favBtn.dataset.busy = '1';
      const id = favBtn.dataset.fav;
      try {
        const res = await api(`/api/posts/${id}/favorite`, { method: 'POST' });
        document.querySelectorAll(`[data-fav="${CSS.escape(id)}"]`).forEach((btn) => {
          btn.classList.toggle('active', !!res.favorited);
          const cnt = btn.querySelector('.fav-count');
          if (cnt) cnt.textContent = String(res.favoriteCount);
          btn.title = res.favorited ? '已收藏，点击取消收藏' : '收藏';
        });
        if (res.favorited) toast('已收藏，可在「我的 - 我的库 - 收藏」查看', 'success', 2200);
        else toast('已取消收藏', 'info', 1800);
        if (onFavoriteChanged) onFavoriteChanged(id, res);
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        favBtn.dataset.busy = '';
      }
      return;
    }

    const dlBtn = e.target.closest('[data-download-post]');
    if (dlBtn) {
      e.preventDefault();
      e.stopPropagation();
      const id = dlBtn.dataset.downloadPost;
      if (!id || dlBtn.dataset.busy === '1') return;
      const url = dlBtn.dataset.dlUrl || '';
      const name = dlBtn.dataset.dlName || '';
      dlBtn.dataset.busy = '1';
      try {
        await api('/api/me/downloads', { method: 'POST', body: { postId: id } });
        if (url) triggerDownload(url, name || '附件');
        toast('已开始下载，可在「我的 - 我的库 - 下载」查看', 'success');
        if (onDownloaded) onDownloaded(id);
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        dlBtn.dataset.busy = '';
      }
      return;
    }

    if (canModerate) {
      const pinBtn = e.target.closest('[data-pin-post]');
      if (pinBtn) {
        e.preventDefault();
        e.stopPropagation();
        if (pinBtn.dataset.busy === '1') return;
        pinBtn.dataset.busy = '1';
        const id = pinBtn.dataset.pinPost;
        const next = pinBtn.dataset.pinned !== '1';
        try {
          const res = await api(`/api/posts/${id}/pin`, { method: 'POST', body: { pinned: next } });
          document.querySelectorAll(`[data-pin-post="${CSS.escape(id)}"]`).forEach((btn) => {
            btn.dataset.pinned = next ? '1' : '0';
            btn.classList.toggle('active', next);
            const label = btn.querySelector('span');
            if (label) label.textContent = next ? '已置顶' : '置顶';
            btn.title = next ? '取消置顶' : '设为置顶';
          });
          toast(next ? '已置顶，同学们打开首页就能看到' : '已取消置顶', 'success');
          if (onPinned) onPinned(id, res.post);
        } catch (err) {
          toast(err.message, 'error');
        } finally {
          pinBtn.dataset.busy = '';
        }
        return;
      }
    }

    if (allowDelete) {
      const delBtn = e.target.closest('[data-delete-post]');
      if (delBtn) {
        e.preventDefault();
        e.stopPropagation();
        const id = delBtn.dataset.deletePost;
        const ok = await confirmDialog({
          title: '删除内容',
          text: '确定要删除这条内容吗？删除后无法恢复，相关收藏与历史也会一并清理。',
          confirmText: '删除',
          danger: true,
        });
        if (!ok) return;
        try {
          await api(`/api/posts/${id}`, { method: 'DELETE' });
          toast('已删除', 'success');
          if (onDeleted) onDeleted(id);
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    }
  });
}

// ---------------- 积分打赏 / 转账（帖子详情页与同学主页共用） ----------------

/**
 * 打赏弹窗：帖子打赏给作者（传 post）或主页打赏给同学（传 toUser）。
 * 只负责发请求与刷新回调，余额不足时引导去签到。
 */
export async function openTipDialog({ post = null, toUser = null, onDone = null } = {}) {
  let catalog = null;
  try { catalog = await api('/api/points', { silent: true }); } catch (_) { catalog = null; }
  const tipSpec = (catalog && catalog.tip) || { min: 1, max: 200, presets: [5, 10, 20, 50] };
  const wallet = (catalog && catalog.wallet) || {};
  const balance = Number(wallet.balance) || 0;
  const unlimited = !!wallet.unlimited;
  const targetName = post ? (post.author && post.author.nickname) || '作者' : (toUser && toUser.nickname) || '同学';
  const title = post ? `打赏「${post.title}」` : `打赏 ${targetName}`;
  const presets = Array.isArray(tipSpec.presets) && tipSpec.presets.length ? tipSpec.presets : [5, 10, 20, 50];

  let amount = presets[0];
  let note = '';
  const overlay = openModal(`<div class="tip-choose">
    <div class="tip-choose-head">
      <h3>✦ ${escapeHtml(title)}</h3>
      <button class="icon-btn" data-close aria-label="关闭">${icon('close')}</button>
    </div>
    <p class="tip-choose-tip">打赏的积分直接进 ${escapeHtml(targetName)} 的余额 · ${unlimited ? '圈主无限积分' : `我的余额 ${balance} 积分`}</p>
    <div class="tip-amounts">${presets.map((p, i) => `<button type="button" class="tip-amount${i === 0 ? ' active' : ''}" data-tip-amount="${Number(p)}">${Number(p)}</button>`).join('')}
      <label class="tip-custom"><span>自定义</span><input id="tip-custom-input" type="number" min="${Number(tipSpec.min) || 1}" max="${Number(tipSpec.max) || 200}" step="1" inputmode="numeric" placeholder="${Number(tipSpec.min) || 1}~${Number(tipSpec.max) || 200}"></label>
    </div>
    <input id="tip-note" class="tip-note" type="text" maxlength="40" placeholder="给它加句话（可选）">
    <div class="tip-choose-foot">
      <a class="btn btn-ghost btn-sm" href="#/wallet?tab=checkin" data-close>去签到领积分</a>
      <button type="button" class="btn btn-primary btn-sm" id="tip-submit">${icon('send')}<span>打赏 ${amount} 积分</span></button>
    </div>
  </div>`);
  if (!overlay) return null;

  const submitBtn = overlay.querySelector('#tip-submit');
  const customInput = overlay.querySelector('#tip-custom-input');
  const noteInput = overlay.querySelector('#tip-note');
  const syncLabel = () => { submitBtn.querySelector('span').textContent = `打赏 ${amount} 积分`; };

  overlay.querySelectorAll('[data-tip-amount]').forEach((b) => {
    b.addEventListener('click', () => {
      amount = Number(b.dataset.tipAmount) || 0;
      overlay.querySelectorAll('[data-tip-amount]').forEach((x) => x.classList.toggle('active', x === b));
      if (customInput) customInput.value = '';
      syncLabel();
    });
  });
  if (customInput) {
    customInput.addEventListener('input', () => {
      const n = Math.trunc(Number(customInput.value) || 0);
      if (n) {
        amount = n;
        overlay.querySelectorAll('[data-tip-amount]').forEach((x) => x.classList.remove('active'));
        syncLabel();
      }
    });
  }
  if (noteInput) noteInput.addEventListener('input', () => { note = noteInput.value.trim(); });

  submitBtn.addEventListener('click', async () => {
    if (submitBtn.dataset.busy === '1') return;
    const min = Number(tipSpec.min) || 1;
    const max = Number(tipSpec.max) || 200;
    if (!amount || amount < min || amount > max) { toast(`单次打赏需在 ${min}~${max} 积分之间`, 'error'); return; }
    if (!unlimited && amount > balance) { toast(`积分不足，还差 ${amount - balance}，先去签到领积分吧`, 'error'); return; }
    submitBtn.dataset.busy = '1';
    submitBtn.disabled = true;
    const raw = submitBtn.innerHTML;
    submitBtn.innerHTML = '<span class="spinner light"></span><span>打赏中…</span>';
    try {
      const res = await api('/api/points/tip', {
        method: 'POST',
        body: post ? { postId: post.id, amount, note } : { toUserId: toUser.id, amount, note },
      });
      toast(`已打赏 ${Number(res.amount) || amount} 积分给 ${targetName}`, 'success', 2600);
      closeModal();
      if (onDone) onDone(res);
    } catch (err) {
      submitBtn.innerHTML = raw;
      submitBtn.disabled = false;
      submitBtn.dataset.busy = '';
      toast(err.message || '打赏失败，请稍后重试', 'error');
    }
  });
  return overlay;
}

/** 给某位同学转积分（复用钱包转账接口，弹窗里直接填金额） */
export async function openTransferDialog({ toUser, onDone = null } = {}) {
  let catalog = null;
  try { catalog = await api('/api/points', { silent: true }); } catch (_) { catalog = null; }
  const spec = (catalog && catalog.transfer) || { min: 1, max: 1000 };
  const wallet = (catalog && catalog.wallet) || {};
  const balance = Number(wallet.balance) || 0;
  const unlimited = !!wallet.unlimited;
  const overlay = openModal(`<div class="tip-choose">
    <div class="tip-choose-head">
      <h3>✦ 转积分给 ${escapeHtml(toUser.nickname)}</h3>
      <button class="icon-btn" data-close aria-label="关闭">${icon('close')}</button>
    </div>
    <p class="tip-choose-tip">账号 ${Number(toUser.accountNo) || '—'} · ${unlimited ? '圈主无限积分' : `我的余额 ${balance} 积分`}</p>
    <div class="tip-amounts">
      <label class="tip-custom"><span>数量</span><input id="transfer-amount" type="number" min="${Number(spec.min) || 1}" max="${Number(spec.max) || 1000}" step="1" inputmode="numeric" placeholder="${Number(spec.min) || 1}~${Number(spec.max) || 1000}" autofocus></label>
    </div>
    <input id="transfer-memo" class="tip-note" type="text" maxlength="40" placeholder="备注（可选）">
    <div class="tip-choose-foot">
      <button type="button" class="btn btn-ghost btn-sm" data-close>取消</button>
      <button type="button" class="btn btn-primary btn-sm" id="transfer-submit">${icon('send')}<span>确认转账</span></button>
    </div>
  </div>`);
  if (!overlay) return null;
  const input = overlay.querySelector('#transfer-amount');
  const memoInput = overlay.querySelector('#transfer-memo');
  const submitBtn = overlay.querySelector('#transfer-submit');
  submitBtn.addEventListener('click', async () => {
    if (submitBtn.dataset.busy === '1') return;
    const amount = Math.trunc(Number(input.value) || 0);
    const min = Number(spec.min) || 1;
    const max = Number(spec.max) || 1000;
    if (!amount || amount < min || amount > max) { toast(`单次转账需在 ${min}~${max} 积分之间`, 'error'); return; }
    if (!unlimited && amount > balance) { toast(`积分不足，还差 ${amount - balance}`, 'error'); return; }
    submitBtn.dataset.busy = '1';
    submitBtn.disabled = true;
    const raw = submitBtn.innerHTML;
    submitBtn.innerHTML = '<span class="spinner light"></span><span>转账中…</span>';
    try {
      const res = await api('/api/points/transfer', {
        method: 'POST',
        body: { toUserId: toUser.id, amount, memo: (memoInput && memoInput.value.trim()) || '' },
      });
      toast(`已转 ${Number(res.amount) || amount} 积分给 ${toUser.nickname}`, 'success', 2600);
      closeModal();
      if (onDone) onDone(res);
    } catch (err) {
      submitBtn.innerHTML = raw;
      submitBtn.disabled = false;
      submitBtn.dataset.busy = '';
      toast(err.message || '转账失败，请稍后重试', 'error');
    }
  });
  return overlay;
}
