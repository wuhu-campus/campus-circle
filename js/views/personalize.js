// 装扮中心：主题配色、深浅模式、头像框、主页封面、个性称号、聊天气泡、氛围装饰

import {
  icon, escapeHtml, avatarHtml, toast, confirmDialog,
  normalizePrefs, DEFAULT_PREFS, PREF_THEMES, PREF_FRAMES, PREF_BANNERS, PREF_BUBBLES, PREF_EFFECTS, TITLE_PRESETS,
  applyPrefs, bannerClass, bubbleClass, titleBadgeHtml,
} from '../ui.js';
import { api } from '../api.js';

function themeName(id) {
  const t = PREF_THEMES.find((x) => x.id === id);
  return t ? t.name : '';
}

function bubbleName(id) {
  const b = PREF_BUBBLES.find((x) => x.id === id);
  return b ? b.name : '';
}

function effectName(id) {
  const e = PREF_EFFECTS.find((x) => x.id === id);
  return e ? e.name : '';
}

export async function renderPersonalize(ctxArg) {
  let user = ctxArg.state.user;
  try {
    const res = await api('/api/me', { silent: true });
    user = res.user;
    ctxArg.state.user = res.user;
    if (res.stats) ctxArg.state.stats = res.stats;
  } catch (err) {
    if (err && err.status === 401) {
      window.dispatchEvent(new CustomEvent('cc:unauthorized'));
      return { html: '' };
    }
    // 网络异常时沿用内存中的用户信息继续渲染
  }
  if (!user) {
    return {
      html: `<div class="card">${icon('info')} 请先登录后再设置装扮。</div>`,
    };
  }

  let saved = normalizePrefs(user.prefs);
  let draft = Object.assign({}, saved);
  let saving = false;
  const peer = { nickname: '同班同学', color: 4 };

  // 付费装饰：从钱包拉「已购清单 + 价格目录」，未购买的选项加锁并可原地购买
  let wallet = { owned: [], unlimited: false };
  let catalog = [];
  try {
    const pts = await api('/api/points', { silent: true });
    wallet = pts.wallet || wallet;
    catalog = pts.decorations || [];
  } catch (_) { /* 钱包不可用时按免费处理 */ }

  const decOf = (group, id) => catalog.find((d) => d.key === group + ':' + id) || null;
  const isLocked = (group, id) => {
    const d = decOf(group, id);
    if (!d) return false;
    if (wallet.unlimited) return false;
    return !(wallet.owned || []).includes(d.key);
  };
  const lockTagHtml = (group, id) => {
    const d = decOf(group, id);
    if (!d) return '';
    if (!isLocked(group, id)) return wallet.unlimited ? '' : `<span class="pz-owned-tag">已购</span>`;
    return `<span class="pz-price-tag">✦ ${d.points}</span><span class="pz-lock">${icon('lock')}</span>`;
  };

  const cleanDraft = () => normalizePrefs(draft);
  const isDirty = () => JSON.stringify(cleanDraft()) !== JSON.stringify(saved);
  const previewUser = () => Object.assign({}, user, { prefs: Object.assign({}, draft) });

  function controlsHtml() {
    const pu = Object.assign({}, user, { prefs: Object.assign({}, draft) });
    return `
      <section class="card pz-section">
        <div class="pz-sec-head">
          <div class="pz-sec-title"><span class="pz-sec-ico">${icon('palette')}</span><div><h2>主题配色</h2><p>选择你喜欢的整站主色调，按钮、标签和背景会一起换装</p></div></div>
        </div>
        <div class="pz-theme-grid">
          ${PREF_THEMES.map((t) => `<button type="button" class="pz-theme ${draft.theme === t.id ? 'active' : ''}" data-group="theme" data-value="${t.id}" style="--sw1:${t.color};--sw2:${t.color2}" aria-pressed="${draft.theme === t.id}">
            <span class="pz-theme-sw"><i></i><i></i><i></i></span>
            <span class="pz-theme-name">${escapeHtml(t.name)}</span>
            <span class="pz-check">${icon('check')}</span>
          </button>`).join('')}
        </div>
      </section>

      <section class="card pz-section">
        <div class="pz-sec-head">
          <div class="pz-sec-title"><span class="pz-sec-ico">${icon('sun')}</span><div><h2>显示模式</h2><p>白天用浅色清爽明亮，夜晚切深色柔和护眼</p></div></div>
        </div>
        <div class="pz-mode-row">
          <button type="button" class="pz-mode ${draft.mode === 'light' ? 'active' : ''}" data-group="mode" data-value="light" aria-pressed="${draft.mode === 'light'}">
            <span class="pz-mode-ico">${icon('sun')}</span>
            <span class="pz-mode-text"><b>浅色模式</b><small>明亮清爽 · 适合白天</small></span>
            <span class="pz-check">${icon('check')}</span>
          </button>
          <button type="button" class="pz-mode ${draft.mode === 'dark' ? 'active' : ''}" data-group="mode" data-value="dark" aria-pressed="${draft.mode === 'dark'}">
            <span class="pz-mode-ico">${icon('moon')}</span>
            <span class="pz-mode-text"><b>深色模式</b><small>低光护眼 · 适合夜晚</small></span>
            <span class="pz-check">${icon('check')}</span>
          </button>
        </div>
      </section>

      <section class="card pz-section">
        <div class="pz-sec-head">
          <div class="pz-sec-title"><span class="pz-sec-ico">${icon('frame')}</span><div><h2>头像框</h2><p>头像边框会出现在你的主页、帖子和聊天头像上</p></div></div>
        </div>
        <div class="pz-frame-grid">
          ${PREF_FRAMES.map((f) => {
            const fu = Object.assign({}, pu, { prefs: Object.assign({}, draft, { frame: f.id }) });
            return `<button type="button" class="pz-frame-tile ${draft.frame === f.id ? 'active' : ''} ${isLocked('frame', f.id) ? 'locked' : ''}" data-group="frame" data-value="${f.id}" aria-pressed="${draft.frame === f.id}">
              <span class="pz-frame-avatar">${avatarHtml(fu, 'md')}</span>
              <span class="pz-tile-name">${escapeHtml(f.name)}</span>
              ${lockTagHtml('frame', f.id)}
              <span class="pz-check">${icon('check')}</span>
            </button>`;
          }).join('')}
        </div>
      </section>

      <section class="card pz-section">
        <div class="pz-sec-head">
          <div class="pz-sec-title"><span class="pz-sec-ico">${icon('image')}</span><div><h2>主页封面</h2><p>你的「我的」页面和同学看到的主页顶部都会换上这张封面</p></div></div>
        </div>
        <div class="pz-banner-grid">
          ${PREF_BANNERS.map((b) => `<button type="button" class="pz-banner-tile ${draft.banner === b.id ? 'active' : ''} ${isLocked('banner', b.id) ? 'locked' : ''}" data-group="banner" data-value="${b.id}" aria-pressed="${draft.banner === b.id}">
            <span class="pz-banner-sw banner-${b.id}"><i class="pb-glow g1"></i><i class="pb-glow g2"></i><span class="pb-text">CAMPUS</span></span>
            <span class="pz-tile-name">${escapeHtml(b.name)}</span>
            ${lockTagHtml('banner', b.id)}
            <span class="pz-check">${icon('check')}</span>
          </button>`).join('')}
        </div>
      </section>

      <section class="card pz-section">
        <div class="pz-sec-head">
          <div class="pz-sec-title"><span class="pz-sec-ico">${icon('crown')}</span><div><h2>个性称号</h2><p>在你的昵称旁展示一枚专属称号徽章，留空则不显示</p></div></div>
        </div>
        <div class="pz-title-row">
          <div class="pz-title-input-wrap">
            <input id="pz-title" class="pz-title-input" type="text" maxlength="12" placeholder="输入个性称号，例如：摄影小达人" value="${escapeHtml(draft.title)}" autocomplete="off" aria-label="个性称号">
            <span class="pz-title-count"><b id="pz-title-count">${Array.from(draft.title).length}</b>/12</span>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" id="pz-title-clear">清空</button>
        </div>
        <div class="pz-presets" aria-label="推荐称号">
          ${TITLE_PRESETS.map((t) => `<button type="button" class="pz-preset ${draft.title === t ? 'active' : ''}" data-preset="${escapeHtml(t)}">${escapeHtml(t)}</button>`).join('')}
        </div>
        <p class="pz-sec-tip">${icon('info')} 最多 12 个字，会显示在个人主页、帖子卡片和私聊顶部。</p>
      </section>

      <section class="card pz-section">
        <div class="pz-sec-head">
          <div class="pz-sec-title"><span class="pz-sec-ico">${icon('chat')}</span><div><h2>聊天气泡</h2><p>你发出的消息会换上对应的气泡配色</p></div></div>
        </div>
        <div class="pz-bubble-grid">
          ${PREF_BUBBLES.map((b) => `<button type="button" class="pz-bubble-tile ${draft.bubble === b.id ? 'active' : ''}" data-group="bubble" data-value="${b.id}" aria-pressed="${draft.bubble === b.id}">
            <span class="pz-bubble-sw bubble-${b.id}"><span class="pz-bubble-demo">你好呀～</span></span>
            <span class="pz-tile-name">${escapeHtml(b.name)}</span>
            <span class="pz-check">${icon('check')}</span>
          </button>`).join('')}
        </div>
      </section>

      <section class="card pz-section">
        <div class="pz-sec-head">
          <div class="pz-sec-title"><span class="pz-sec-ico">${icon('sparkles')}</span><div><h2>氛围装饰</h2><p>给整个页面加上一层轻盈的动态氛围，只对你自己可见</p></div></div>
        </div>
        <div class="pz-effect-grid">
          ${PREF_EFFECTS.map((e) => `<button type="button" class="pz-effect-tile ${draft.effects === e.id ? 'active' : ''} ${isLocked('effects', e.id) ? 'locked' : ''}" data-group="effects" data-value="${e.id}" aria-pressed="${draft.effects === e.id}">
            <span class="pz-effect-emoji">${e.emoji}</span>
            <span class="pz-tile-name">${escapeHtml(e.name)}</span>
            ${lockTagHtml('effects', e.id)}
            <span class="pz-check">${icon('check')}</span>
          </button>`).join('')}
        </div>
      </section>
    `;
  }

  const html = `<div class="personalize-page">
    <header class="pz-top">
      <div class="pz-top-left">
        <a class="icon-btn pz-back" href="#/me" aria-label="返回我的" title="返回我的">${icon('back')}</a>
        <div class="pz-top-title">
          <h1>装扮中心</h1>
          <p>主题、头像框、封面、称号和气泡，打造独一无二的校园主页</p>
        </div>
      </div>
      <div class="pz-top-actions">
        <button class="btn btn-ghost pz-reset-btn" id="pz-reset" type="button" title="恢复默认装扮">${icon('refresh')}<span>恢复默认</span></button>
        <button class="btn btn-primary pz-save-btn" id="pz-save" type="button">${icon('check')}<span>保存装扮</span><i class="pz-dirty-dot" id="pz-dirty-dot" hidden></i></button>
      </div>
    </header>

    <div class="pz-layout">
      <aside class="pz-preview-col" aria-label="装扮实时预览">
        <div class="pz-preview-head">
          <span class="pz-preview-label">${icon('sparkles')} 实时预览</span>
          <span class="pz-preview-hint" id="pz-state-hint">已保存</span>
        </div>
        <div id="pz-preview" class="pz-preview"></div>
        <div class="pz-preview-tip">${icon('info')}<span>主题配色、深浅模式和氛围装饰仅自己可见；头像框、主页封面、个性称号与聊天气泡会展示给其他同学。</span></div>
      </aside>
      <div class="pz-controls" id="pz-controls">
        ${controlsHtml()}
      </div>
    </div>
  </div>`;

  return {
    html,
    mount(page) {
      const previewEl = page.querySelector('#pz-preview');
      const controlsEl = page.querySelector('#pz-controls');
      const hintEl = page.querySelector('#pz-state-hint');
      const saveBtn = page.querySelector('#pz-save');
      const resetBtn = page.querySelector('#pz-reset');
      const dirtyDot = page.querySelector('#pz-dirty-dot');

      function renderPreview() {
        if (!previewEl) return;
        const u = previewUser();
        previewEl.innerHTML = `
          <div class="card profile-card pz-profile-card">
            <div class="profile-banner ${bannerClass(u)}">
              <span class="pb-glow g1"></span><span class="pb-glow g2"></span><span class="pb-text">MY CAMPUS</span>
            </div>
            <div class="profile-main">
              <div class="profile-avatar-wrap">${avatarHtml(u, 'xl', 'profile-avatar')}</div>
              <div class="profile-info">
                <div class="profile-name-row">
                  <h1>${escapeHtml(u.nickname)}</h1>
                  ${titleBadgeHtml(u, 'title-badge-lg')}
                </div>
                <div class="profile-account">${escapeHtml(u.accountLabel || '')}</div>
                <p class="profile-bio">${escapeHtml(u.bio || '这个人很懒，什么都没有留下~')}</p>
                <div class="profile-tags">
                  ${u.school ? `<span class="meta-pill">🏫 ${escapeHtml(u.school)}</span>` : ''}
                  ${u.className ? `<span class="meta-pill">📖 ${escapeHtml(u.className)}</span>` : ''}
                </div>
              </div>
            </div>
          </div>
          <div class="card pz-chat-card ${bubbleClass(u)}">
            <div class="pz-chat-head">
              <span class="pz-chat-title">${icon('chat')} 聊天气泡预览</span>
              <span class="pz-chat-sub">${escapeHtml(themeName(draft.theme))} · ${escapeHtml(bubbleName(draft.bubble))}${draft.effects !== 'none' ? ' · ' + escapeHtml(effectName(draft.effects)) : ''}</span>
            </div>
            <div class="pz-chat-body">
              <div class="msg-row">
                <span class="pz-chat-avatar">${avatarHtml(peer, 'sm')}</span>
                <div class="msg-content">
                  <div class="msg-sender">${escapeHtml(peer.nickname)}</div>
                  <div class="msg-bubble">今天芜湖一中校园圈有什么新鲜事呀？</div>
                  <div class="msg-time">09:30</div>
                </div>
              </div>
              <div class="msg-row mine">
                <div class="msg-content">
                  <div class="msg-bubble">来看看我的新装扮！✨</div>
                  <div class="msg-time">09:31</div>
                </div>
              </div>
            </div>
          </div>`;
      }

      function updateDirty() {
        const dirty = isDirty();
        if (hintEl) {
          hintEl.textContent = saving ? '保存中…' : dirty ? '有未保存的修改' : '已保存';
          hintEl.classList.toggle('is-dirty', dirty && !saving);
        }
        if (dirtyDot) dirtyDot.hidden = !dirty;
        if (saveBtn) {
          saveBtn.classList.toggle('has-changes', dirty);
          saveBtn.disabled = saving;
        }
      }

      function applyDraft() {
        applyPrefs(draft);
        renderPreview();
        updateDirty();
      }

      function renderControls() {
        if (!controlsEl) return;
        controlsEl.innerHTML = controlsHtml();
      }

      // 选项点击（事件委托，控件重绘后依然有效）
      controlsEl.addEventListener('click', async (e) => {
        const groupBtn = e.target.closest('[data-group]');
        if (groupBtn) {
          const group = groupBtn.dataset.group;
          const value = groupBtn.dataset.value;
          if (!(group in DEFAULT_PREFS) || group === 'title') return;
          // 未购买的付费装饰：先买再用
          if (isLocked(group, value)) {
            const dec = decOf(group, value);
            if (!dec) return;
            const ok = await confirmDialog({
              title: '购买装饰',
              text: `「${dec.name}」需要 ${dec.points} 积分，确定购买吗？`,
              confirmText: `支付 ${dec.points} 积分`,
            });
            if (!ok) return;
            try {
              const res = await api('/api/points/decorations/buy', { method: 'POST', body: { key: dec.key } });
              wallet.owned = res.owned || wallet.owned;
              toast('购买成功，已为你选中该装饰', 'success');
              draft[group] = value;
              applyDraft();
              renderControls();
              if (typeof ctxArg.refreshMe === 'function') ctxArg.refreshMe();
            } catch (err) {
              toast(err.message || '购买失败', 'error');
            }
            return;
          }
          if (draft[group] === value) return;
          draft[group] = value;
          applyDraft();
          renderControls();
          return;
        }
        const presetBtn = e.target.closest('[data-preset]');
        if (presetBtn) {
          draft.title = presetBtn.dataset.preset || '';
          applyDraft();
          renderControls();
          return;
        }
        if (e.target.closest('#pz-title-clear')) {
          if (!draft.title) return;
          draft.title = '';
          applyDraft();
          renderControls();
        }
      });

      // 称号输入：只更新预览与状态，不重绘输入框，避免失去焦点
      controlsEl.addEventListener('input', (e) => {
        const input = e.target.closest('#pz-title');
        if (!input) return;
        const value = Array.from(String(input.value)).slice(0, 12).join('');
        if (input.value !== value) input.value = value;
        draft.title = value.replace(/\s+/g, ' ').trim();
        const countEl = controlsEl.querySelector('#pz-title-count');
        if (countEl) countEl.textContent = String(Array.from(value).length);
        controlsEl.querySelectorAll('[data-preset]').forEach((btn) => {
          btn.classList.toggle('active', btn.dataset.preset === draft.title);
        });
        renderPreview();
        updateDirty();
      });

      saveBtn.addEventListener('click', async () => {
        if (saving) return;
        if (!isDirty()) {
          toast('装扮没有变化，先挑一个喜欢的样式吧', 'info');
          return;
        }
        saving = true;
        updateDirty();
        try {
          const res = await api('/api/me', {
            method: 'PATCH',
            body: { prefs: cleanDraft() },
          });
          saved = normalizePrefs(res.user.prefs);
          draft = Object.assign({}, saved);
          ctxArg.state.user = res.user;
          if (res.stats) ctxArg.state.stats = res.stats;
          if (typeof ctxArg.updateSidebarUser === 'function') ctxArg.updateSidebarUser();
          applyPrefs(saved);
          saving = false;
          renderControls();
          renderPreview();
          updateDirty();
          toast('装扮已保存，去我的主页看看吧', 'success');
        } catch (err) {
          saving = false;
          updateDirty();
          toast(err.message || '保存失败，请稍后重试', 'error');
        }
      });

      resetBtn.addEventListener('click', () => {
        if (JSON.stringify(cleanDraft()) === JSON.stringify(DEFAULT_PREFS)) {
          toast('当前已是默认装扮', 'info');
          return;
        }
        draft = Object.assign({}, DEFAULT_PREFS);
        applyDraft();
        renderControls();
        toast('已恢复默认装扮，点击「保存装扮」后生效', 'info', 3200);
      });

      // 进入页面即按当前草稿（已保存装扮）应用并展示
      applyPrefs(draft);
      renderPreview();
      updateDirty();
    },
    destroy() {
      // 离开装扮中心时，未保存的修改自动还原为已保存的装扮
      if (ctxArg.state.user) {
        if (isDirty()) toast('未保存的装扮修改已自动还原', 'info', 2600);
        applyPrefs(ctxArg.state.user.prefs);
      }
    },
  };
}
