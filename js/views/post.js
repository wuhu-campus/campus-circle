// 帖子 / 文件库详情 + 发帖弹窗（帖子 / 文件库）

import {
  icon, escapeHtml, avatarHtml, fmtRelative, fmtFullTime, fmtSize, richText, titleBadgeHtml,
  roleBadgeHtml, canModerate, openModal, closeModal, toast, confirmDialog, openImageViewer,
} from '../ui.js';
import { api, uploadFile, triggerDownload } from '../api.js';
import { assetUrl } from '../config.js';
import { ctx } from '../context.js';
import { categoryChip, tagsHtml, kindBadgeHtml, emptyState, libraryModeBadgeHtml, openTipDialog } from '../components.js';

// ============================================================================
// 发布弹窗：帖子 / 文件库
// ============================================================================

function stripExt(name) {
  return String(name || '').replace(/\.[A-Za-z0-9]{1,8}$/, '').trim();
}

export function openComposer(opts = {}) {
  if (!ctx.state.user) { ctx.navigate('#/login'); return; }
  const categories = ctx.state.categories || [];
  const hasCat = (id) => categories.some((c) => c.id === id);
  let defaultCat = opts.categoryId || '';
  if (!hasCat(defaultCat)) defaultCat = opts.kind === 'file' ? 'resource' : 'study';
  if (!hasCat(defaultCat)) defaultCat = categories[0] ? categories[0].id : 'other';
  let kind = opts.kind === 'file' ? 'file' : 'post';
  const options = categories.map((c) =>
    `<option value="${escapeHtml(c.id)}" ${c.id === defaultCat ? 'selected' : ''}>${c.emoji || ''} ${escapeHtml(c.name)}</option>`).join('');

  const overlay = openModal(`
    <div class="modal-head">
      <h3>${icon('compose')} 发布内容</h3>
      <button class="icon-btn" data-close aria-label="关闭">${icon('close')}</button>
    </div>
    <form class="modal-body composer-form" id="composer-form" novalidate>
      <div class="kind-switch" role="group" aria-label="发布类型">
        <button type="button" class="kind-opt" data-kind="post">
          ${icon('compose')}<span><b>帖子</b><small>分享动态、经验、提问或表白</small></span>
        </button>
        <button type="button" class="kind-opt" data-kind="file">
          ${icon('folder')}<span><b>文件库</b><small>上传可下载的资料、课件或模板</small></span>
        </button>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="comp-cat">栏目</label>
          <select id="comp-cat" name="categoryId">${options}</select>
        </div>
        <div class="field grow">
          <label for="comp-tags">话题标签 <span class="label-hint">空格分隔，最多 3 个</span></label>
          <input id="comp-tags" name="tags" maxlength="60" placeholder="例如：学习方法 期末复习">
        </div>
      </div>
      <div class="field">
        <label for="comp-title">标题</label>
        <input id="comp-title" name="title" maxlength="60" placeholder="起一个吸引人的标题吧" autocomplete="off">
      </div>
      <div class="field">
        <label for="comp-content" id="comp-content-label">正文</label>
        <textarea id="comp-content" name="content" rows="6" maxlength="8000" placeholder="分享你的校园新鲜事、经验或心情…"></textarea>
      </div>
      <div class="field comp-price-field" id="comp-price-field">
        <label for="comp-price">付费解锁 <span class="label-hint">选填，留空或 0 为免费；1~200 积分</span></label>
        <div class="comp-price-row">
          <input id="comp-price" name="pointsPrice" type="number" min="0" max="200" step="1" value="0" inputmode="numeric">
          <span class="comp-price-unit">积分</span>
          <span class="comp-price-tip" id="comp-price-tip">免费发布</span>
        </div>
      </div>
      <div class="field comp-lib-field" id="comp-lib-mode-field" hidden>
        <label>编辑方式</label>
        <div class="lib-mode-switch" role="group" aria-label="文件库编辑方式">
          <button type="button" class="lib-mode-opt" data-mode="personal">
            ${icon('lock')}<span><b>个人编辑</b><small>只有创建者可以添加文件、更换封面</small></span>
          </button>
          <button type="button" class="lib-mode-opt" data-mode="shared">
            ${icon('users')}<span><b>共享编辑</b><small>所有登录同学都可以往文件库添加文件、更换封面</small></span>
          </button>
        </div>
      </div>
      <div class="field comp-lib-field" id="comp-cover-field" hidden>
        <label>文件库封面 <span class="label-hint">选填，支持图片，单个 ≤ 25MB</span></label>
        <div class="comp-cover-row">
          <div class="comp-cover-preview" id="comp-cover-preview"></div>
          <label class="upload-btn" id="comp-cover-label">${icon('image')}<span>选择封面</span><input type="file" id="comp-cover" accept="image/*" hidden></label>
        </div>
      </div>
      <div class="field">
        <label id="comp-upload-label">图片与附件 <span class="label-hint" id="comp-upload-hint">图片最多 4 张，附件 1 个，单个文件 ≤ 25MB</span></label>
        <div class="upload-row">
          <label class="upload-btn" id="comp-images-label">${icon('image')}<span>添加图片</span><input type="file" id="comp-images" accept="image/*" multiple hidden></label>
          <label class="upload-btn" id="comp-file-label">${icon('paperclip')}<span id="comp-file-label-text">添加附件</span><input type="file" id="comp-file" hidden></label>
        </div>
        <div class="comp-images" id="comp-images-preview"></div>
        <div class="comp-file" id="comp-file-preview"></div>
      </div>
      <div class="form-error" id="comp-error" hidden></div>
      <div class="modal-foot">
        <button type="button" class="btn btn-ghost" data-close>取消</button>
        <button type="submit" class="btn btn-primary" id="comp-submit">${icon('send')}<span>发布</span></button>
      </div>
    </form>
  `, { className: 'modal-md', bottomSheet: true });

  const form = overlay.querySelector('#composer-form');
  const errBox = overlay.querySelector('#comp-error');
  const imagesPreview = overlay.querySelector('#comp-images-preview');
  const filePreview = overlay.querySelector('#comp-file-preview');
  const imagesInput = overlay.querySelector('#comp-images');
  const fileInput = overlay.querySelector('#comp-file');
  const coverInput = overlay.querySelector('#comp-cover');
  const coverPreview = overlay.querySelector('#comp-cover-preview');
  const modeField = overlay.querySelector('#comp-lib-mode-field');
  const coverField = overlay.querySelector('#comp-cover-field');
  const submitBtn = overlay.querySelector('#comp-submit');
  const titleEl = form.elements.namedItem('title');
  const contentEl = form.elements.namedItem('content');
  const contentLabel = overlay.querySelector('#comp-content-label');
  const imagesLabel = overlay.querySelector('#comp-images-label');
  const fileLabelText = overlay.querySelector('#comp-file-label-text');
  const uploadLabel = overlay.querySelector('#comp-upload-label');
  const uploadHint = overlay.querySelector('#comp-upload-hint');
  const priceField = overlay.querySelector('#comp-price-field');
  const priceInput = overlay.querySelector('#comp-price');
  const priceTip = overlay.querySelector('#comp-price-tip');

  let images = [];
  let attachment = null;
  let files = [];
  let cover = null;
  let libraryMode = 'personal';
  let uploading = 0;
  let pendingImages = 0;
  let pendingFiles = 0;
  let pendingCover = 0;

  function showErr(msg) {
    errBox.textContent = msg;
    errBox.hidden = false;
    errBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function applyKind(next) {
    kind = next === 'file' ? 'file' : 'post';
    const isFile = kind === 'file';
    overlay.querySelectorAll('.kind-opt').forEach((btn) => {
      const on = btn.dataset.kind === kind;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    modeField.hidden = !isFile;
    coverField.hidden = !isFile;
    if (priceField) priceField.hidden = isFile;
    if (isFile) {
      contentLabel.innerHTML = '正文说明 <span class="label-hint">选填，可补充资料用途或使用说明</span>';
      contentEl.rows = 4;
      contentEl.placeholder = '简单说明这份资料的用途、适用年级或使用方法（选填）…';
      imagesLabel.hidden = true;
      imagesPreview.hidden = true;
      fileLabelText.textContent = '添加资料文件（选填）';
      fileInput.multiple = true;
      uploadLabel.firstChild.textContent = '文件库资料 ';
      uploadHint.textContent = '可以先不传文件，发布空文件库后再添加（单个 ≤ 25MB，最多 50 个）';
      titleEl.placeholder = '例如：高一数学错题本模板（可打印）';
    } else {
      contentLabel.textContent = '正文';
      contentEl.rows = 6;
      contentEl.placeholder = '分享你的校园新鲜事、经验或心情…';
      imagesLabel.hidden = false;
      imagesPreview.hidden = false;
      fileLabelText.textContent = '添加附件';
      fileInput.multiple = false;
      uploadLabel.firstChild.textContent = '图片与附件 ';
      uploadHint.textContent = '图片最多 4 张，附件 1 个，单个文件 ≤ 25MB';
      titleEl.placeholder = '起一个吸引人的标题吧';
    }
    renderCover();
    renderAttachment();
  }

  function syncModeButtons() {
    overlay.querySelectorAll('.lib-mode-opt').forEach((btn) => {
      const on = btn.dataset.mode === libraryMode;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function renderImages() {
    const parts = images.map((img, i) => `<div class="comp-img">
        <img src="${escapeHtml(assetUrl(img.url))}" alt="">
        <button type="button" class="comp-img-x" data-remove-img="${i}" aria-label="移除图片">${icon('close')}</button>
      </div>`);
    for (let i = 0; i < pendingImages; i++) {
      parts.push(`<div class="comp-img uploading"><span class="spinner"></span></div>`);
    }
    imagesPreview.innerHTML = parts.join('');
    imagesPreview.querySelectorAll('[data-remove-img]').forEach((btn) => {
      btn.addEventListener('click', () => {
        images.splice(Number(btn.dataset.removeImg), 1);
        renderImages();
      });
    });
  }

  function renderCover() {
    if (!cover && pendingCover === 0) {
      coverPreview.innerHTML = '';
      return;
    }
    const parts = [];
    if (cover) {
      parts.push(`<div class="comp-cover-img">
        <img src="${escapeHtml(assetUrl(cover.url))}" alt="封面预览">
        <button type="button" class="comp-img-x" id="comp-remove-cover" aria-label="移除封面">${icon('close')}</button>
      </div>`);
    }
    if (pendingCover > 0) {
      parts.push(`<div class="comp-cover-img uploading"><span class="spinner"></span></div>`);
    }
    coverPreview.innerHTML = parts.join('');
    const rm = coverPreview.querySelector('#comp-remove-cover');
    if (rm) rm.addEventListener('click', () => { cover = null; renderCover(); });
  }

  function renderAttachment() {
    if (kind === 'file') {
      const parts = files.map((f, i) => `<div class="comp-file-item">
          <span class="att-icon">${icon('file')}</span>
          <span class="att-info"><span class="att-name">${escapeHtml(f.name)}</span><span class="att-size">${fmtSize(f.size)} · 文件库资料</span></span>
          <button type="button" class="icon-btn" data-remove-lib-file="${i}" aria-label="移除文件">${icon('close')}</button>
        </div>`);
      for (let i = 0; i < pendingFiles; i++) {
        parts.push(`<div class="comp-file-item uploading"><span class="spinner"></span><span class="att-name">正在上传文件…</span></div>`);
      }
      filePreview.innerHTML = parts.join('');
      filePreview.querySelectorAll('[data-remove-lib-file]').forEach((btn) => {
        btn.addEventListener('click', () => {
          files.splice(Number(btn.dataset.removeLibFile), 1);
          renderAttachment();
        });
      });
      return;
    }
    if (pendingFiles > 0) {
      filePreview.innerHTML = `<div class="comp-file-item uploading"><span class="spinner"></span><span class="att-name">正在上传附件…</span></div>`;
      return;
    }
    if (!attachment) {
      filePreview.innerHTML = '';
      return;
    }
    filePreview.innerHTML = `<div class="comp-file-item">
      <span class="att-icon">${icon('file')}</span>
      <span class="att-info"><span class="att-name">${escapeHtml(attachment.name)}</span><span class="att-size">${fmtSize(attachment.size)} · 附件</span></span>
      <button type="button" class="icon-btn" id="comp-remove-file" aria-label="移除附件">${icon('close')}</button>
    </div>`;
    const rm = filePreview.querySelector('#comp-remove-file');
    if (rm) rm.addEventListener('click', () => { attachment = null; renderAttachment(); });
  }

  overlay.querySelectorAll('.kind-opt').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.kind === kind) return;
      applyKind(btn.dataset.kind);
    });
  });

  if (priceInput && priceTip) {
    priceInput.addEventListener('input', () => {
      const n = Math.max(0, Math.min(200, parseInt(priceInput.value, 10) || 0));
      priceTip.textContent = n > 0 ? `付费帖：解锁需 ${n} 积分解锁，收益归你` : '免费发布';
      priceTip.classList.toggle('is-paid', n > 0);
    });
  }

  overlay.querySelectorAll('.lib-mode-opt').forEach((btn) => {
    btn.addEventListener('click', () => {
      libraryMode = btn.dataset.mode === 'shared' ? 'shared' : 'personal';
      syncModeButtons();
    });
  });

  imagesInput.addEventListener('change', async () => {
    const selected = Array.from(imagesInput.files || []);
    imagesInput.value = '';
    if (!selected.length) return;
    const room = 4 - images.length - pendingImages;
    if (room <= 0) { toast('最多上传 4 张图片', 'error'); return; }
    const take = selected.slice(0, room);
    if (selected.length > room) toast('最多上传 4 张图片，已自动选取前 ' + room + ' 张', 'info');
    for (const file of take) {
      if (!file.type.startsWith('image/')) { toast('只能选择图片文件', 'error'); continue; }
      if (file.size > 25 * 1024 * 1024) { toast(`图片「${file.name}」超过 25MB`, 'error'); continue; }
      pendingImages++;
      uploading++;
      renderImages();
      try {
        const res = await uploadFile(file);
        images.push(res);
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        pendingImages--;
        uploading--;
        renderImages();
      }
    }
  });

  fileInput.addEventListener('change', async () => {
    const selected = Array.from(fileInput.files || []);
    fileInput.value = '';
    if (!selected.length) return;
    if (kind === 'post') {
      const file = selected[0];
      if (file.size > 25 * 1024 * 1024) { toast('附件不能超过 25MB', 'error'); return; }
      uploading++;
      pendingFiles++;
      renderAttachment();
      try {
        const res = await uploadFile(file);
        attachment = res;
        errBox.hidden = true;
        renderAttachment();
      } catch (err) {
        attachment = null;
        renderAttachment();
        toast(err.message, 'error');
      } finally {
        uploading--;
        pendingFiles--;
        renderAttachment();
      }
      return;
    }
    const room = 50 - files.length - pendingFiles;
    if (room <= 0) { toast('文件库最多保存 50 个文件', 'error'); return; }
    const take = selected.slice(0, room);
    if (selected.length > room) toast(`最多还能添加 ${room} 个文件，已自动选取前 ${room} 个`, 'info');
    for (const file of take) {
      if (file.size > 25 * 1024 * 1024) { toast(`文件「${file.name}」超过 25MB`, 'error'); continue; }
      uploading++;
      pendingFiles++;
      renderAttachment();
      try {
        const res = await uploadFile(file);
        files.push(res);
        errBox.hidden = true;
        if (!titleEl.value.trim()) {
          const autoTitle = stripExt(res.name).slice(0, 60);
          if (autoTitle.length >= 2) titleEl.value = autoTitle;
        }
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        uploading--;
        pendingFiles--;
        renderAttachment();
      }
    }
  });

  coverInput.addEventListener('change', async () => {
    const file = (coverInput.files || [])[0];
    coverInput.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast('封面只能选择图片文件', 'error'); return; }
    if (file.size > 25 * 1024 * 1024) { toast('封面图片不能超过 25MB', 'error'); return; }
    uploading++;
    pendingCover++;
    renderCover();
    try {
      const res = await uploadFile(file);
      cover = res;
      errBox.hidden = true;
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      uploading--;
      pendingCover--;
      renderCover();
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.hidden = true;
    const title = titleEl.value.trim();
    const content = contentEl.value.trim();
    const categoryId = form.elements.namedItem('categoryId').value;
    const tags = Array.from(new Set(
      form.elements.namedItem('tags').value.split(/[\s,，#]+/).map((s) => s.trim()).filter(Boolean)
    )).slice(0, 3);
    if (Array.from(title).length < 2) { showErr('标题至少需要 2 个字'); titleEl.focus(); return; }
    if (Array.from(title).length > 60) { showErr('标题最多 60 个字'); return; }
    if (kind === 'post' && !content) { showErr('帖子正文不能为空'); contentEl.focus(); return; }
    if (uploading > 0 || pendingImages > 0 || pendingFiles > 0 || pendingCover > 0) {
      showErr('图片、封面或附件还在上传中，请稍候再发布');
      return;
    }

    const payload = {
      kind,
      title,
      content,
      categoryId,
      tags,
      pointsPrice: kind === 'post' && priceInput
        ? Math.max(0, Math.min(200, parseInt(priceInput.value, 10) || 0))
        : 0,
      images: kind === 'file' ? [] : images.map((x) => x.url),
      attachment: kind === 'file' ? (files[0] || null) : attachment,
    };
    if (kind === 'file') {
      payload.files = files;
      payload.cover = cover ? cover.url : null;
      payload.libraryMode = libraryMode;
    }

    submitBtn.disabled = true;
    const original = submitBtn.innerHTML;
    submitBtn.innerHTML = '<span class="spinner light"></span><span>发布中…</span>';
    try {
      const res = await api('/api/posts', {
        method: 'POST',
        body: payload,
      });
      closeModal();
      const expText = res.expGained ? `，经验 +${res.expGained}` : '';
      toast((kind === 'file' ? '文件库发布成功' : '发布成功') + expText + '！', 'success');
      if (res.levelUp && res.levelInfo) {
        toast(`等级提升至 Lv.${res.levelInfo.level} · ${res.levelInfo.title}`, 'success', 3600);
      }
      ctx.refreshCategories();
      ctx.refreshMe();
      if (opts.onCreated) opts.onCreated(res.post);
      else ctx.navigate('#/post/' + res.post.id);
    } catch (err) {
      showErr(err.message);
      submitBtn.disabled = false;
      submitBtn.innerHTML = original;
    }
  });

  applyKind(kind);
  syncModeButtons();
}

// ============================================================================
// 详情页（帖子 / 文件库）
// ============================================================================

function commentsHtml(comments) {
  if (!comments || !comments.length) {
    return `<div class="comments-empty">还没有评论，来抢沙发吧～</div>`;
  }
  return comments.map((c) => `<div class="comment-item" data-comment-id="${escapeHtml(c.id)}">
      <a href="#/user/${escapeHtml(c.author.id)}">${avatarHtml(c.author, 'sm')}</a>
      <div class="comment-main">
        <div class="comment-head">
          <a class="comment-name" href="#/user/${escapeHtml(c.author.id)}">${escapeHtml(c.author.nickname)}</a>
          <span class="comment-time" title="${fmtFullTime(c.createdAt)}">${fmtRelative(c.createdAt)}</span>
          ${c.canDelete ? `<button class="comment-del" data-del-comment="${escapeHtml(c.id)}" aria-label="删除评论">${icon('trash')}</button>` : ''}
        </div>
        <div class="comment-text">${richText(c.content)}</div>
      </div>
    </div>`).join('');
}

export async function renderDetail(ctxArg, id) {
  let post;
  try {
    const res = await api('/api/posts/' + encodeURIComponent(id));
    post = res.post;
  } catch (err) {
    return {
      html: `<div class="detail-page">
        <div class="detail-top"><a class="icon-btn" href="#/home" aria-label="返回">${icon('back')}</a><span class="detail-top-title">内容详情</span></div>
        <div class="card">${emptyState('file', '内容不见了', err.message || '内容可能已被删除', `<a class="btn btn-primary" href="#/home">返回首页</a>`)}</div>
      </div>`,
    };
  }

  const isFile = post.kind === 'file';
  const moderator = canModerate(ctxArg.state.user);
  const canDeletePost = !!post.mine || moderator;
  const author = post.author || { nickname: '未知用户', color: 0, id: '' };
  let comments = post.comments || [];
  let commentCount = post.commentCount || comments.length;
  const files = isFile
    ? (Array.isArray(post.files) ? post.files : (post.attachment ? [post.attachment] : []))
    : [];
  const canEdit = isFile && !!post.canEdit;
  const isShared = post.libraryMode === 'shared';

  const imagesHtml = !isFile && post.images && post.images.length
    ? `<div class="detail-images n${Math.min(4, post.images.length)}">${post.images.map((src) => {
      const url = assetUrl(src);
      return `<button type="button" class="detail-img" data-view-image="${escapeHtml(url)}"><img src="${escapeHtml(url)}" alt="帖子图片" loading="lazy"></button>`;
    }).join('')}</div>`
    : '';

  const attachmentHtml = !isFile && post.attachment ? `<div class="detail-attachment">
      <div class="att-icon">${icon('file')}</div>
      <div class="att-info">
        <div class="att-name">${escapeHtml(post.attachment.name)}</div>
        <div class="att-size">${fmtSize(post.attachment.size)} · 附件资料 · 可下载</div>
      </div>
      <button class="btn btn-primary btn-sm" id="detail-download">${icon('download')}<span>下载</span></button>
    </div>` : '';

  const coverHtml = isFile && post.cover ? `<div class="detail-cover">
      <button type="button" class="detail-cover-btn" data-view-image="${escapeHtml(assetUrl(post.cover))}" aria-label="查看文件库封面">
        <img src="${escapeHtml(assetUrl(post.cover))}" alt="文件库封面">
      </button>
    </div>` : '';

  const libraryFilesHtml = files.map((f) => {
    const uploaderName = f.uploader && f.uploader.nickname ? f.uploader.nickname : (author.nickname || '创建者');
    const timeText = f.createdAt ? fmtRelative(f.createdAt) : '';
    return `<div class="library-file" data-file-id="${escapeHtml(f.id || '')}">
        <span class="lf-icon">${icon('file')}</span>
        <span class="lf-info">
          <span class="lf-name">${escapeHtml(f.name)}</span>
          <span class="lf-meta">${fmtSize(f.size || 0)} · 由 ${escapeHtml(uploaderName)} 上传${timeText ? ' · ' + timeText : ''}</span>
        </span>
        <span class="lf-actions">
          <button type="button" class="btn btn-primary btn-sm lf-download" data-file-id="${escapeHtml(f.id || '')}" data-file-url="${escapeHtml(assetUrl(f.url))}" data-file-name="${escapeHtml(f.name)}">${icon('download')}<span>下载</span></button>
          ${f.canDelete ? `<button type="button" class="icon-btn lf-delete" data-remove-file="${escapeHtml(f.id || '')}" data-file-name="${escapeHtml(f.name)}" title="删除文件" aria-label="删除文件">${icon('trash')}</button>` : ''}
        </span>
      </div>`;
  }).join('');

  const libraryHtml = isFile ? `<div class="library-summary">
      ${libraryModeBadgeHtml(post.libraryMode)}
      <span class="library-summary-count">${icon('folder')}<span>${files.length ? `${files.length} 个文件` : '空文件库'}</span></span>
      ${canEdit ? `<div class="library-cover-actions">
        <label class="btn btn-ghost btn-sm library-upload-btn">${icon('image')}<span>${post.cover ? '更换封面' : '设置封面'}</span><input type="file" id="detail-cover-input" accept="image/*" hidden></label>
        ${post.cover ? `<button type="button" class="btn btn-ghost btn-sm danger-text" id="detail-cover-remove">${icon('trash')}<span>移除封面</span></button>` : ''}
      </div>` : ''}
    </div>
    <section class="detail-library" id="detail-library" aria-label="文件库文件列表">
      <div class="library-files-head">
        <div class="library-files-title">
          <h3>${icon('folder')} 文件列表 <span class="file-count-pill">${files.length}</span></h3>
          <p>${isShared ? '共享编辑：所有登录同学都可以添加文件、更换封面' : '个人编辑：只有创建者可以添加文件、更换封面'}</p>
        </div>
        ${canEdit ? `<label class="btn btn-primary btn-sm library-add-btn">${icon('plus')}<span>添加文件</span><input type="file" id="detail-file-input" multiple hidden></label>` : ''}
      </div>
      <div class="library-files-list">
        ${libraryFilesHtml || `<div class="library-empty">
          <span class="library-empty-icon">${icon('folder')}</span>
          <b>这个文件库还是空的</b>
          <p>${canEdit ? '点击「添加文件」上传资料，同学们就能直接下载了' : (isShared ? '登录后可以往这个共享文件库添加文件' : '仅创建者可以往这个文件库添加文件')}</p>
        </div>`}
      </div>
    </section>` : '';

  const contentHtml = post.content ? `<div class="detail-content">${richText(post.content)}</div>` : '';
  const locked = post.locked === true;
  const price = Number(post.pointsPrice) || 0;
  const paywallHtml = locked ? `<div class="paywall">
      <div class="paywall-ico">🔒</div>
      <h3>这是一篇付费内容</h3>
      <p class="paywall-price"><b>${price}</b> 积分 <span>解锁后可永久查看全文${isFile ? '并下载全部文件' : ''}</span></p>
      <p class="paywall-meta">解锁积分全部转给作者${author.nickname ? ' · ' + escapeHtml(author.nickname) : ''}</p>
      ${post.canUnlock
        ? `<button type="button" class="btn btn-primary paywall-btn" id="detail-unlock">${icon('key') || '🔑'}<span>支付 ${price} 积分解锁</span></button>`
        : `<button type="button" class="btn btn-primary paywall-btn" disabled id="detail-unlock">${icon('lock')}<span>积分不足，还差 ${Number(post.balanceShort) || price} 积分</span></button>`}
      <a class="btn btn-ghost btn-sm paywall-recharge" href="#/wallet?tab=checkin">去签到领积分</a>
    </div>` : '';

  const html = `<div class="detail-page">
    <div class="detail-top">
      <a class="icon-btn" href="#/home" aria-label="返回首页">${icon('back')}</a>
      <span class="detail-top-title">${isFile ? '文件库详情' : '帖子详情'}</span>
      ${canDeletePost ? `<span class="detail-top-actions">
        ${moderator ? `<button class="btn btn-ghost btn-sm${post.pinned ? ' pinned-on' : ''}" id="detail-pin" data-pinned="${post.pinned ? '1' : '0'}">${icon('pin')}<span>${post.pinned ? '取消置顶' : '置顶'}</span></button>`
          : (post.mine ? `<button class="btn btn-ghost btn-sm${post.pinned ? ' pinned-on' : ''}" id="detail-pin" data-pinned="${post.pinned ? '1' : '0'}" data-paid="1">${icon('pin')}<span>${post.pinned ? '取消置顶' : '置顶'}</span></button>` : '')}
        <button class="btn btn-ghost btn-sm danger-text" id="detail-delete">${icon('trash')}<span>删除</span></button>
      </span>` : '<span></span>'}
    </div>

    <article class="card post-detail${isFile ? ' file-kind' : ''}">
      ${coverHtml}
      <div class="post-head">
        <a class="author" href="#/user/${escapeHtml(author.id)}">
          ${avatarHtml(author, 'md')}
          <span class="author-meta">
            <span class="author-name"><span class="author-name-text">${escapeHtml(author.nickname)}</span>${roleBadgeHtml(author, 'role-badge-sm')}${titleBadgeHtml(author, 'title-badge-sm')}</span>
            <span class="post-time">${fmtFullTime(post.createdAt)}</span>
          </span>
        </a>
        <span class="post-head-tags">${kindBadgeHtml(post.kind)}${categoryChip(post.category)}</span>
      </div>
      <h1 class="detail-title">${escapeHtml(post.title)}</h1>
      ${locked ? paywallHtml : ''}
      ${isFile && !locked ? libraryHtml : ''}
      ${locked ? '' : contentHtml}
      ${isFile || locked ? '' : imagesHtml}
      ${locked ? '' : attachmentHtml}
      ${!locked && price > 0 ? `<div class="paid-badge">${icon('lock')} 付费内容 · ${price} 积分 · 已解锁</div>` : ''}
      ${tagsHtml(post.tags)}
      <div class="detail-actions">
        <button class="detail-act like-btn ${post.liked ? 'active' : ''}" data-like="${escapeHtml(post.id)}">
          ${icon('heart')}<span class="like-count">${post.likeCount || 0}</span><span>点赞</span>
        </button>
        <button class="detail-act fav-btn ${post.favorited ? 'active' : ''}" data-fav="${escapeHtml(post.id)}">
          ${icon('star')}<span class="fav-count">${post.favoriteCount || 0}</span><span>收藏</span>
        </button>
        <a class="detail-act" href="#comments-anchor" id="detail-jump-comments">${icon('comment')}<span id="detail-comment-count">${commentCount}</span><span>评论</span></a>
        <span class="detail-act static">${icon('eye')}<span>${post.views || 0}</span><span>浏览</span></span>
      </div>
      ${!post.mine ? `<div class="tip-bar" id="tip-bar">
        <button type="button" class="btn btn-primary btn-sm tip-btn" id="detail-tip">${'✦'}<span>${post.myTip ? `再打赏（已打赏 ${post.myTip}）` : '打赏'}</span></button>
        <span class="tip-bar-num">累计获打赏 <b>${Number(post.tipTotal) || 0}</b> 积分${Number(post.tipCount) ? ` · ${Number(post.tipCount)} 人次` : ''}</span>
      </div>` : (Number(post.tipTotal) ? `<div class="tip-bar static"><span class="tip-bar-num">累计获打赏 <b>${Number(post.tipTotal)}</b> 积分 · ${Number(post.tipCount) || 0} 人次</span></div>` : '')}
    </article>

    <section class="card comments-card" id="comments-anchor">
      <div class="comments-head">
        <h3>${icon('comment')} 评论 <span id="comments-total">${commentCount}</span></h3>
      </div>
      <form class="comment-form" id="comment-form">
        ${avatarHtml(ctxArg.state.user, 'sm')}
        <textarea id="comment-input" rows="2" maxlength="800" placeholder="友善评论，分享你的想法…"></textarea>
        <button class="btn btn-primary btn-sm" type="submit" id="comment-submit">${icon('send')}<span>发送</span></button>
      </form>
      <div class="comments-list" id="comments-list">${commentsHtml(comments)}</div>
    </section>
  </div>`;

  return {
    html,
    mount(page) {
      const unlockBtn = page.querySelector('#detail-unlock');
      if (unlockBtn && !unlockBtn.disabled) {
        unlockBtn.addEventListener('click', async () => {
          if (unlockBtn.dataset.busy === '1') return;
          unlockBtn.dataset.busy = '1';
          const raw = unlockBtn.innerHTML;
          unlockBtn.innerHTML = '<span class="spinner light"></span><span>支付中…</span>';
          try {
            const res = await api('/api/posts/' + post.id + '/unlock', { method: 'POST' });
            toast(res.spent ? '已支付 ' + res.spent + ' 积分，内容已解锁' : '内容已解锁', 'success', 2600);
            ctx.refreshMe();
            ctx.navigate('#/post/' + post.id);
          } catch (err) {
            unlockBtn.innerHTML = raw;
            unlockBtn.dataset.busy = '';
            toast(err.message || '解锁失败，请稍后重试', 'error');
          }
        });
      }

      const likeBtn = page.querySelector('[data-like]');
      if (likeBtn) {
        likeBtn.addEventListener('click', async () => {
          if (likeBtn.dataset.busy === '1') return;
          likeBtn.dataset.busy = '1';
          try {
            const res = await api(`/api/posts/${post.id}/like`, { method: 'POST' });
            likeBtn.classList.toggle('active', !!res.liked);
            likeBtn.querySelector('.like-count').textContent = String(res.likeCount);
          } catch (err) {
            toast(err.message, 'error');
          } finally {
            likeBtn.dataset.busy = '';
          }
        });
      }

      const favBtn = page.querySelector('[data-fav]');
      if (favBtn) {
        favBtn.addEventListener('click', async () => {
          if (favBtn.dataset.busy === '1') return;
          favBtn.dataset.busy = '1';
          try {
            const res = await api(`/api/posts/${post.id}/favorite`, { method: 'POST' });
            favBtn.classList.toggle('active', !!res.favorited);
            favBtn.querySelector('.fav-count').textContent = String(res.favoriteCount);
            if (res.favorited) toast('已收藏，可在「我的 - 我的库 - 收藏」查看', 'success', 2200);
            else toast('已取消收藏', 'info', 1800);
            ctx.refreshMe();
          } catch (err) {
            toast(err.message, 'error');
          } finally {
            favBtn.dataset.busy = '';
          }
        });
      }

      const tipBtn = page.querySelector('#detail-tip');
      if (tipBtn) {
        tipBtn.addEventListener('click', () => {
          if (tipBtn.dataset.busy === '1') return;
          tipBtn.dataset.busy = '1';
          openTipDialog({
            post,
            onDone: () => {
              tipBtn.dataset.busy = '';
              ctx.refreshMe();
              ctx.navigate('#/post/' + post.id);
            },
          }).then((overlay) => {
            if (!overlay) tipBtn.dataset.busy = '';
            overlay && overlay.addEventListener('click', (e) => {
              if (e.target === overlay || e.target.closest('[data-close]')) tipBtn.dataset.busy = '';
            });
          });
        });
      }

      const commentsList = page.querySelector('#comments-list');
      const totalEl = page.querySelector('#comments-total');
      const countEl = page.querySelector('#detail-comment-count');

      function refreshComments(list) {
        comments = list || [];
        commentCount = comments.length;
        commentsList.innerHTML = commentsHtml(comments);
        if (totalEl) totalEl.textContent = String(commentCount);
        if (countEl) countEl.textContent = String(commentCount);
      }

      page.querySelectorAll('[data-view-image]').forEach((btn) => {
        btn.addEventListener('click', () => openImageViewer(btn.dataset.viewImage));
      });

      const libraryEl = page.querySelector('#detail-library');
      if (libraryEl) {
        libraryEl.addEventListener('click', async (e) => {
          const dl = e.target.closest('.lf-download');
          if (dl) {
            if (dl.disabled) return;
            dl.disabled = true;
            try {
              await api('/api/me/downloads', { method: 'POST', body: { postId: post.id, fileId: dl.dataset.fileId } });
              triggerDownload(dl.dataset.fileUrl, dl.dataset.fileName || '附件');
              toast('已开始下载，可在「我的 - 我的库 - 下载」查看', 'success');
              ctx.refreshMe();
            } catch (err) {
              toast(err.message, 'error');
            } finally {
              dl.disabled = false;
            }
            return;
          }
          const rm = e.target.closest('[data-remove-file]');
          if (rm) {
            const ok = await confirmDialog({
              title: '删除文件',
              text: `确定要从文件库中删除「${rm.dataset.fileName || '这个文件'}」吗？删除后无法恢复。`,
              confirmText: '删除',
              danger: true,
            });
            if (!ok) return;
            try {
              await api(`/api/posts/${post.id}/files/${encodeURIComponent(rm.dataset.removeFile)}`, { method: 'DELETE' });
              toast('文件已删除', 'success');
              ctx.refreshCategories();
              ctx.refreshMe();
              ctx.navigate('#/post/' + post.id);
            } catch (err) {
              toast(err.message, 'error');
            }
          }
        });

        const fileInput = page.querySelector('#detail-file-input');
        if (fileInput) {
          let adding = false;
          fileInput.addEventListener('change', async () => {
            const selected = Array.from(fileInput.files || []);
            fileInput.value = '';
            if (!selected.length || adding) return;
            adding = true;
            let added = 0;
            try {
              for (const file of selected) {
                if (file.size > 25 * 1024 * 1024) {
                  toast(`文件「${file.name}」超过 25MB`, 'error');
                  continue;
                }
                try {
                  const up = await uploadFile(file);
                  await api(`/api/posts/${post.id}/files`, { method: 'POST', body: { file: up } });
                  added++;
                } catch (err) {
                  toast(err.message, 'error');
                }
              }
            } finally {
              adding = false;
            }
            if (added > 0) {
              toast(`已添加 ${added} 个文件`, 'success');
              ctx.refreshCategories();
              ctx.refreshMe();
              ctx.navigate('#/post/' + post.id);
            }
          });
        }
      }

      const coverInput = page.querySelector('#detail-cover-input');
      if (coverInput) {
        coverInput.addEventListener('change', async () => {
          const file = (coverInput.files || [])[0];
          coverInput.value = '';
          if (!file) return;
          if (!file.type.startsWith('image/')) { toast('封面只能选择图片文件', 'error'); return; }
          if (file.size > 25 * 1024 * 1024) { toast('封面图片不能超过 25MB', 'error'); return; }
          try {
            const up = await uploadFile(file);
            await api(`/api/posts/${post.id}/cover`, { method: 'POST', body: { cover: up.url } });
            toast('封面已更新', 'success');
            ctx.navigate('#/post/' + post.id);
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      }

      const coverRemove = page.querySelector('#detail-cover-remove');
      if (coverRemove) {
        coverRemove.addEventListener('click', async () => {
          const ok = await confirmDialog({ title: '移除封面', text: '确定要移除这个文件库的封面吗？', confirmText: '移除', danger: true });
          if (!ok) return;
          try {
            await api(`/api/posts/${post.id}/cover`, { method: 'POST', body: { cover: null } });
            toast('封面已移除', 'success');
            ctx.navigate('#/post/' + post.id);
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      }

      const jump = page.querySelector('#detail-jump-comments');
      if (jump) {
        jump.addEventListener('click', (e) => {
          e.preventDefault();
          const target = page.querySelector('#comments-anchor');
          if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          const input = page.querySelector('#comment-input');
          if (input) setTimeout(() => input.focus(), 320);
        });
      }

      const dlBtn = page.querySelector('#detail-download');
      if (dlBtn && post.attachment) {
        dlBtn.addEventListener('click', async () => {
          try {
            dlBtn.disabled = true;
            await api('/api/me/downloads', { method: 'POST', body: { postId: post.id } });
            triggerDownload(post.attachment.url, post.attachment.name);
            toast('已开始下载，可在「我的 - 我的库 - 下载」查看', 'success');
            ctx.refreshMe();
          } catch (err) {
            toast(err.message, 'error');
          } finally {
            dlBtn.disabled = false;
          }
        });
      }

      const pinBtn = page.querySelector('#detail-pin');
      if (pinBtn) {
        const paid = pinBtn.dataset.paid === '1';
        const syncPin = (next) => {
          pinBtn.dataset.pinned = next ? '1' : '0';
          pinBtn.classList.toggle('pinned-on', next);
          const label = pinBtn.querySelector('span');
          if (label) label.textContent = next ? '取消置顶' : '置顶';
          post.pinned = next;
        };
        const submitPin = async (body, okMsg) => {
          pinBtn.dataset.busy = '1';
          try {
            const res = await api(`/api/posts/${post.id}/pin`, { method: 'POST', body });
            syncPin(!!body.pinned);
            toast(okMsg, 'success');
            if (res && res.post) ctx.refreshCategories();
            if (paid) ctx.refreshMe();
            return true;
          } catch (err) {
            toast(err.message, 'error');
            return false;
          } finally {
            pinBtn.dataset.busy = '';
          }
        };
        pinBtn.addEventListener('click', async () => {
          if (pinBtn.dataset.busy === '1' || pinBtn.dataset.choosing === '1') return;
          const next = pinBtn.dataset.pinned !== '1';
          // 取消置顶 / 免费置顶（圈主、管理员）
          if (!next) { await submitPin({ pinned: false }, '已取消置顶'); return; }
          if (!paid) { await submitPin({ pinned: true }, '已置顶，同学们打开首页就能看到'); return; }

          // 作者付费置顶：先选天数
          let catalog = null;
          try { catalog = await api('/api/points', { silent: true }); } catch (_) { catalog = null; }
          const plans = (catalog && catalog.pinPlans) || [];
          if (!plans.length) { toast('置顶价目暂时不可用，请稍后重试', 'error'); return; }
          const wallet = (catalog && catalog.wallet) || {};
          const balanceTip = wallet.unlimited ? '圈主无限积分，可直接置顶' : `当前余额 ${Number(wallet.balance) || 0} 积分`;
          pinBtn.dataset.choosing = '1';
          const overlay = openModal(`<div class="pin-choose">
            <h3>${icon('pin')} 置顶这条内容</h3>
            <p class="pin-choose-tip">按天数购买，到点自动下架 · ${escapeHtml(balanceTip)}</p>
            <div class="pin-plans">${plans.map((p) => `<button type="button" class="pin-plan" data-plan="${escapeHtml(p.id)}">
              <b>${escapeHtml(String(p.days))} 天</b><span>${Number(p.points || p.price) || 0} 积分</span>
            </button>`).join('')}</div>
            <div class="pin-choose-actions">
              <a class="btn btn-ghost" href="#/wallet?tab=checkin" data-close>去签到领积分</a>
              <button type="button" class="btn btn-ghost" data-close>取消</button>
            </div>
          </div>`);
          if (!overlay) { pinBtn.dataset.choosing = ''; return; }
          overlay.querySelectorAll('[data-plan]').forEach((b) => {
            b.addEventListener('click', async () => {
              closeModal();
              pinBtn.dataset.choosing = '';
              await submitPin({ pinned: true, planId: b.dataset.plan }, '置顶成功，已按购买时长上线');
            });
          });
          overlay.addEventListener('click', (e) => {
            if (e.target === overlay || e.target.closest('[data-close]')) pinBtn.dataset.choosing = '';
          });
        });
      }

      const delBtn = page.querySelector('#detail-delete');
      if (delBtn) {
        delBtn.addEventListener('click', async () => {
          const ok = await confirmDialog({
            title: '删除内容', text: '确定要删除这条内容吗？删除后无法恢复，相关收藏与历史也会一并清理。', confirmText: '删除', danger: true,
          });
          if (!ok) return;
          try {
            await api(`/api/posts/${post.id}`, { method: 'DELETE' });
            toast('已删除', 'success');
            ctx.refreshCategories();
            ctx.refreshMe();
            ctx.navigate('#/home');
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      }

      const form = page.querySelector('#comment-form');
      const input = page.querySelector('#comment-input');
      const submit = page.querySelector('#comment-submit');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const content = input.value.trim();
        if (!content) { toast('评论内容不能为空', 'error'); input.focus(); return; }
        if (submit.disabled) return;
        submit.disabled = true;
        try {
          const res = await api(`/api/posts/${post.id}/comments`, { method: 'POST', body: { content } });
          refreshComments(res.comments);
          input.value = '';
          const expText = res.expGained ? `，经验 +${res.expGained}` : '';
          toast('评论成功' + expText, 'success');
          if (res.levelUp && res.levelInfo) {
            toast(`等级提升至 Lv.${res.levelInfo.level} · ${res.levelInfo.title}`, 'success', 3600);
          }
          ctx.refreshMe();
        } catch (err) {
          toast(err.message, 'error');
        } finally {
          submit.disabled = false;
        }
      });

      commentsList.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-del-comment]');
        if (!btn) return;
        const ok = await confirmDialog({ title: '删除评论', text: '确定删除这条评论吗？', confirmText: '删除', danger: true });
        if (!ok) return;
        try {
          const res = await api(`/api/posts/${post.id}/comments/${btn.dataset.delComment}`, { method: 'DELETE' });
          refreshComments(res.comments);
          toast('评论已删除', 'success');
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    },
  };
}
