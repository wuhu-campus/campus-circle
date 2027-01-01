// 他人主页：资料、关系操作（加好友 / 发消息 / 接受 / 删除好友）与 TA 的帖子

import {
  icon, escapeHtml, avatarHtml, toast, confirmDialog, openModal, closeModal,
  bannerClass, titleBadgeHtml, levelBadgeHtml,
} from '../ui.js';
import { api } from '../api.js';
import { ctx } from '../context.js';
import { postCardHtml, bindPostActions, emptyState, mobileHeader, openTipDialog, openTransferDialog } from '../components.js';

export async function renderUser(ctxArg, id) {
  let data;
  try {
    data = await api('/api/users/' + encodeURIComponent(id), { silent: true });
  } catch (err) {
    if (err.status === 401) window.dispatchEvent(new CustomEvent('cc:unauthorized'));
    return {
      html: `${mobileHeader('同学主页', `<a class="icon-btn" href="#/home" aria-label="首页">${icon('home')}</a>`)}
      <div class="card">${emptyState('user', '找不到这位同学', err.message || '用户可能不存在', `<a class="btn btn-primary" href="#/home">返回首页</a>`)}</div>`,
    };
  }

  if (data.relation === 'self') {
    return {
      html: `${mobileHeader('我的主页')}
      <div class="card">${emptyState('user', '这是你自己呀', '正在打开「我的」页面…', `<a class="btn btn-primary" href="#/me">前往我的主页</a>`)}</div>`,
      mount() { ctx.navigate('#/me'); },
    };
  }

  const user = data.user;
  const stats = data.stats || {};
  const posts = data.posts || [];
  const relation = data.relation || 'none';
  const selfId = encodeURIComponent(id);

  let actionsHtml = '';
  if (relation === 'friend') {
    actionsHtml = `<button class="btn btn-primary" id="user-chat">${icon('chat')}<span>发消息</span></button>
      <button class="btn btn-ghost danger-text" id="user-remove-friend">${icon('trash')}<span>删除好友</span></button>`;
  } else if (relation === 'requested') {
    actionsHtml = `<button class="btn btn-ghost" disabled>${icon('check')}<span>已发送好友申请</span></button>`;
  } else if (relation === 'incoming') {
    actionsHtml = `<button class="btn btn-primary" id="user-accept">${icon('check')}<span>接受好友申请</span></button>
      <button class="btn btn-ghost" id="user-reject">${icon('close')}<span>拒绝</span></button>`;
  } else {
    actionsHtml = `<button class="btn btn-primary" id="user-add-friend">${icon('plus')}<span>加为好友</span></button>`;
  }
  // 任何关系下都能给 TA 打赏 / 转积分（好友关系把这两个放在最前面）
  const pointsActions = `<button class="btn btn-ghost points-btn" id="user-tip">${icon('gift') || '✦'}<span>打赏</span></button>
    <button class="btn btn-ghost points-btn" id="user-transfer">${icon('send')}<span>转积分</span></button>`;
  actionsHtml = relation === 'friend' ? (pointsActions + actionsHtml) : (actionsHtml + pointsActions);

  const html = `<div class="user-page">
    <header class="mobile-top">
      <div class="mobile-top-left">
        <button class="icon-btn" id="user-back" aria-label="返回">${icon('back')}</button>
        <h2 class="mobile-top-title">同学主页</h2>
      </div>
      <div class="mobile-top-right"><a class="icon-btn" href="#/home" aria-label="首页">${icon('home')}</a></div>
    </header>

    <section class="card user-hero">
      <div class="profile-banner user-banner ${bannerClass(user)}"><span class="pb-glow g1"></span><span class="pb-glow g2"></span><span class="pb-text">CLASSMATE</span></div>
      <div class="user-main">
        <div class="user-avatar-wrap">
          ${avatarHtml(user, 'xl')}
          ${stats.online ? '<span class="online-pill"><i class="online-dot"></i>在线</span>' : ''}
        </div>
        <div class="user-info">
          <div class="profile-name-row">
            <h1>${escapeHtml(user.nickname)}</h1>
            ${levelBadgeHtml(user, 'level-badge-lg')}
            ${titleBadgeHtml(user, 'title-badge-lg')}
            ${relation === 'friend' ? '<span class="rel-tag">好友</span>' : ''}
          </div>
          <div class="profile-account">${escapeHtml(user.accountLabel || '')}</div>
          <p class="profile-bio">${escapeHtml(user.bio || '这个人很懒，什么都没有留下~')}</p>
          <div class="profile-tags">
            ${user.school ? `<span class="meta-pill">🏫 ${escapeHtml(user.school)}</span>` : ''}
            ${user.className ? `<span class="meta-pill">📖 ${escapeHtml(user.className)}</span>` : ''}
            <span class="meta-pill">${user.gender === '男' ? '♂' : user.gender === '女' ? '♀' : '🙂'} ${escapeHtml(user.gender || '保密')}</span>
            <span class="meta-pill level-pill">${icon('trophy')} 经验 ${Number(user.exp) || 0}</span>
          </div>
        </div>
        <div class="profile-actions user-actions">${actionsHtml}</div>
      </div>
      <div class="profile-stats">
        <div class="pstat"><b>${stats.postCount || 0}</b><span>帖子/资料</span></div>
        <div class="pstat"><b>${stats.fileCount || 0}</b><span>文件库</span></div>
        <div class="pstat"><b>${stats.likeReceived || 0}</b><span>获赞</span></div>
        <div class="pstat"><b>${stats.friendCount || 0}</b><span>好友</span></div>
      </div>
    </section>

    <div class="feed-head user-posts-head">
      <div class="feed-tabs"><span class="feed-tab active">${icon('compose')} TA 的帖子</span></div>
      <span class="feed-count">共 <b>${posts.length}</b> 篇</span>
    </div>

    <div class="post-list" id="user-post-list">
      ${posts.length ? posts.map((p) => postCardHtml(p)).join('') : emptyState('compose', 'TA 还没有发过帖子', '过段时间再来看看吧～')}
    </div>
    <button class="fab" id="user-fab" aria-label="发帖">${icon('plus')}</button>
  </div>`;

  function rerender() {
    ctx.navigate('#/user/' + selfId);
  }

  function openGreetingModal() {
    const overlay = openModal(`
      <div class="modal-head">
        <h3>${icon('users')} 加好友</h3>
        <button class="icon-btn" data-close aria-label="关闭">${icon('close')}</button>
      </div>
      <form class="modal-body" id="greeting-form" novalidate>
        <div class="greeting-target">
          ${avatarHtml(user, 'md')}
          <div>
            <b>${escapeHtml(user.nickname)}</b>
            <span>${escapeHtml(user.accountLabel || '')}</span>
          </div>
        </div>
        <div class="field">
          <label for="greeting-input">打招呼 <span class="label-hint">选填，最多 60 字</span></label>
          <textarea id="greeting-input" rows="2" maxlength="60" placeholder="你好，想和你交个朋友～">你好，想和你交个朋友～</textarea>
        </div>
        <div class="form-error" id="greeting-error" hidden></div>
        <div class="modal-foot">
          <button type="button" class="btn btn-ghost" data-close>取消</button>
          <button type="submit" class="btn btn-primary" id="greeting-submit">${icon('send')}<span>发送申请</span></button>
        </div>
      </form>
    `, { className: 'modal-sm', bottomSheet: true });
    const form = overlay.querySelector('#greeting-form');
    const input = overlay.querySelector('#greeting-input');
    const errBox = overlay.querySelector('#greeting-error');
    const submit = overlay.querySelector('#greeting-submit');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errBox.hidden = true;
      const message = input.value.trim();
      submit.disabled = true;
      try {
        const res = await api('/api/friends/requests', {
          method: 'POST',
          body: { userId: user.id, message },
        });
        closeModal();
        if (res.autoAccepted) {
          toast('对方也在找你，你们已成为好友！', 'success');
          await ctx.refreshConversations();
          if (res.conversationId) ctx.navigate('#/chat/' + res.conversationId);
          else rerender();
        } else {
          toast('好友申请已发送，等待对方通过', 'success');
          rerender();
        }
      } catch (err) {
        errBox.textContent = err.message;
        errBox.hidden = false;
        submit.disabled = false;
      }
    });
    setTimeout(() => input.focus(), 120);
  }

  return {
    html,
    mount(page) {
      const back = page.querySelector('#user-back');
      if (back) {
        back.addEventListener('click', () => {
          if (history.length > 1) history.back();
          else ctx.navigate('#/home');
        });
      }

      const fab = page.querySelector('#user-fab');
      if (fab) {
        fab.addEventListener('click', () => ctx.openComposer({
          onCreated: (post) => ctx.navigate('#/post/' + post.id),
        }));
      }

      const userPostList = page.querySelector('#user-post-list');
      if (userPostList) bindPostActions(userPostList);

      const chatBtn = page.querySelector('#user-chat');
      if (chatBtn) {
        chatBtn.addEventListener('click', async () => {
          if (data.conversationId) { ctx.navigate('#/chat/' + data.conversationId); return; }
          chatBtn.disabled = true;
          try {
            const res = await api('/api/conversations/direct', { method: 'POST', body: { userId: user.id } });
            ctx.navigate('#/chat/' + res.conversation.id);
          } catch (err) {
            toast(err.message, 'error');
            chatBtn.disabled = false;
          }
        });
      }

      const addBtn = page.querySelector('#user-add-friend');
      if (addBtn) addBtn.addEventListener('click', openGreetingModal);

      const tipBtn = page.querySelector('#user-tip');
      if (tipBtn) {
        tipBtn.addEventListener('click', () => {
          if (tipBtn.dataset.busy === '1') return;
          tipBtn.dataset.busy = '1';
          openTipDialog({ toUser: user, onDone: () => { tipBtn.dataset.busy = ''; ctx.refreshMe(); } })
            .then((overlay) => {
              if (!overlay) tipBtn.dataset.busy = '';
              else overlay.addEventListener('click', (e) => {
                if (e.target === overlay || e.target.closest('[data-close]')) tipBtn.dataset.busy = '';
              });
            });
        });
      }

      const transferBtn = page.querySelector('#user-transfer');
      if (transferBtn) {
        transferBtn.addEventListener('click', () => {
          if (transferBtn.dataset.busy === '1') return;
          transferBtn.dataset.busy = '1';
          openTransferDialog({ toUser: user, onDone: () => { transferBtn.dataset.busy = ''; ctx.refreshMe(); } })
            .then((overlay) => {
              if (!overlay) transferBtn.dataset.busy = '';
              else overlay.addEventListener('click', (e) => {
                if (e.target === overlay || e.target.closest('[data-close]')) transferBtn.dataset.busy = '';
              });
            });
        });
      }

      const removeBtn = page.querySelector('#user-remove-friend');
      if (removeBtn) {
        removeBtn.addEventListener('click', async () => {
          const ok = await confirmDialog({
            title: '删除好友',
            text: `确定要删除好友「${user.nickname}」吗？删除后对方将从你的好友列表中移除。`,
            confirmText: '删除好友', danger: true,
          });
          if (!ok) return;
          try {
            await api('/api/friends/' + encodeURIComponent(user.id), { method: 'DELETE' });
            toast('已删除好友', 'success');
            await ctx.refreshConversations();
            rerender();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      }

      const acceptBtn = page.querySelector('#user-accept');
      if (acceptBtn) {
        acceptBtn.addEventListener('click', async () => {
          if (!data.pendingRequestId) return;
          acceptBtn.disabled = true;
          try {
            const res = await api(`/api/friends/requests/${encodeURIComponent(data.pendingRequestId)}/accept`, { method: 'POST' });
            toast('已添加好友，可以开始聊天啦', 'success');
            await ctx.refreshConversations();
            if (res.conversationId) ctx.navigate('#/chat/' + res.conversationId);
            else rerender();
          } catch (err) {
            toast(err.message, 'error');
            acceptBtn.disabled = false;
          }
        });
      }

      const rejectBtn = page.querySelector('#user-reject');
      if (rejectBtn) {
        rejectBtn.addEventListener('click', async () => {
          if (!data.pendingRequestId) return;
          rejectBtn.disabled = true;
          try {
            await api(`/api/friends/requests/${encodeURIComponent(data.pendingRequestId)}/reject`, { method: 'POST' });
            toast('已拒绝该好友申请', 'info');
            await ctx.refreshConversations();
            rerender();
          } catch (err) {
            toast(err.message, 'error');
            rejectBtn.disabled = false;
          }
        });
      }
    },
  };
}
