// 聊天：会话列表、好友申请、添加好友、私聊、群聊

import {
  icon, escapeHtml, avatarHtml, groupAvatarHtml, fmtChatTime, fmtClock, fmtRelative,
  toast, openModal, closeModal, confirmDialog, debounce, richText,
  bubbleClass, titleBadgeHtml, openImageViewer,
} from '../ui.js';
import { api, uploadFile } from '../api.js';
import { assetUrl } from '../config.js';
import { ctx } from '../context.js';
import { emptyState, mobileHeader } from '../components.js';

const EMOJIS = ['😀', '😂', '😊', '😍', '🤔', '😭', '😎', '😴', '👍', '👏', '🙏', '🎉', '❤️', '🔥', '📚', '🏀', '🍜', '🎮', '👀', '✨'];
const CHAT_MAX_UPLOAD = 25 * 1024 * 1024;

function fmtVoiceDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function audioExtForMime(mime) {
  const m = String(mime || '').toLowerCase();
  if (m.includes('ogg')) return 'ogg';
  if (m.includes('mp4') || m.includes('m4a') || m.includes('aac')) return 'm4a';
  if (m.includes('wav')) return 'wav';
  if (m.includes('mpeg') || m.includes('mp3')) return 'mp3';
  return 'webm';
}

function imageMimeForName(name) {
  const ext = String(name || '').toLowerCase().split('.').pop();
  const map = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
    webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif', svg: 'image/svg+xml',
  };
  return map[ext] || 'image/png';
}

function videoMimeForName(name) {
  const ext = String(name || '').toLowerCase().split('.').pop();
  const map = { mp4: 'video/mp4', m4v: 'video/x-m4v', webm: 'video/webm', mov: 'video/quicktime', ogv: 'video/ogg', mkv: 'video/x-matroska' };
  return map[ext] || 'video/mp4';
}

function ensureFileMime(file, kind) {
  if (!file || file.type) return file;
  const type = kind === 'image' ? imageMimeForName(file.name) : videoMimeForName(file.name);
  try {
    return new File([file], file.name || `${kind}_${Date.now()}`, { type });
  } catch (_) {
    return file;
  }
}

function messagePreviewBody(m) {
  if (!m) return '';
  if (m.type === 'image') return '[图片]';
  if (m.type === 'video') return '[视频]';
  if (m.type === 'voice') return '[语音]';
  if (m.type === 'transfer') {
    const t = m.transfer || {};
    return `[转账] ¥${t.amount || '0.00'}${t.status === 'received' ? ' · 已收款' : ''}`;
  }
  return String(m.text || '').replace(/\s+/g, ' ');
}

function msgPreview(c, meId) {
  const last = c.lastMessage;
  if (!last) return c.type === 'group' ? '群聊已创建，打个招呼吧' : '开始聊天吧';
  if (last.type === 'system') return last.text;
  const who = last.senderId === meId ? '我' : (c.type === 'group' && last.sender ? last.sender.nickname : '');
  return (who ? who + '：' : '') + messagePreviewBody(last);
}

function convItemHtml(c, activeId, meId) {
  return `<a class="conv-item ${c.id === activeId ? 'active' : ''}" href="#/chat/${escapeHtml(c.id)}" data-conv-id="${escapeHtml(c.id)}">
    <span class="conv-avatar">${groupAvatarHtml(c, 'md')}</span>
    <span class="conv-main">
      <span class="conv-row">
        <span class="conv-name">${escapeHtml(c.name)}${c.type === 'group' ? `<span class="group-tag">群</span>` : ''}</span>
        <span class="conv-time">${fmtChatTime(c.lastMessageAt)}</span>
      </span>
      <span class="conv-row">
        <span class="conv-preview">${escapeHtml(msgPreview(c, meId))}</span>
        ${c.unread > 0 ? `<span class="unread-badge">${c.unread > 99 ? '99+' : c.unread}</span>` : ''}
      </span>
    </span>
  </a>`;
}

function requestsHtml(incoming, outgoing) {
  const parts = [];
  if (incoming.length) {
    parts.push(`<div class="friend-req-block">
      <div class="friend-req-title">${icon('bell')} 好友申请 <span>${incoming.length}</span></div>
      ${incoming.map((r) => `<div class="friend-req-item">
        <a href="#/user/${escapeHtml(r.from.id)}">${avatarHtml(r.from, 'sm')}</a>
        <div class="friend-req-main">
          <div class="friend-req-name">${escapeHtml(r.from.nickname)}</div>
          <div class="friend-req-msg">${r.message ? escapeHtml(r.message) : '请求添加你为好友'}</div>
        </div>
        <div class="friend-req-actions">
          <button class="btn btn-primary btn-xs" data-accept-req="${escapeHtml(r.id)}">接受</button>
          <button class="btn btn-ghost btn-xs" data-reject-req="${escapeHtml(r.id)}">拒绝</button>
        </div>
      </div>`).join('')}
    </div>`);
  }
  if (outgoing && outgoing.length) {
    parts.push(`<div class="friend-req-outgoing">已发送 ${outgoing.length} 条好友申请，等待对方通过…</div>`);
  }
  return parts.join('');
}

function listBodyHtml(conversations, incoming, outgoing, activeId, meId) {
  const reqHtml = requestsHtml(incoming, outgoing);
  const convHtml = conversations.length
    ? conversations.map((c) => convItemHtml(c, activeId, meId)).join('')
    : `<div class="chat-list-empty">${icon('chat')}<p>还没有聊天会话</p><button class="btn btn-primary btn-sm" id="empty-add-friend">去添加好友</button></div>`;
  return reqHtml + `<div class="conv-list">${convHtml}</div>`;
}

function transferHtml(m, mine) {
  const t = m.transfer || {};
  const amount = t.amount || ((t.amountCents || 0) / 100).toFixed(2);
  const received = t.status === 'received';
  const canAccept = !mine && !received;
  const foot = received
    ? `<div class="transfer-foot received">${icon('check')}<span>已收款</span></div>`
    : canAccept
      ? `<button type="button" class="transfer-accept-btn" data-accept-transfer="${escapeHtml(m.id)}">${icon('check')}<span>确认收款</span></button>`
      : `<div class="transfer-foot">${icon('refresh')}<span>等待对方确认收款</span></div>`;
  return `<div class="msg-bubble msg-transfer-bubble ${received ? 'is-received' : ''}">
    <div class="transfer-head">
      <span class="transfer-ic">${icon('wallet')}</span>
      <span class="transfer-label">${received ? '转账 · 已收款' : '转账'}</span>
    </div>
    <div class="transfer-amount">¥${escapeHtml(amount)}</div>
    ${t.note ? `<div class="transfer-note">${escapeHtml(t.note)}</div>` : ''}
    ${foot}
  </div>`;
}

function bubbleHtml(m, mine) {
  const type = m.type || 'text';
  if (type === 'image' && m.media) {
    const src = assetUrl(m.media.url);
    return `<div class="msg-bubble msg-media-bubble msg-image-bubble">
      <button type="button" class="msg-image-btn" data-chat-image="${escapeHtml(src)}" aria-label="查看图片">
        <img class="msg-image" src="${escapeHtml(src)}" alt="${escapeHtml(m.media.name || '图片消息')}" loading="lazy">
      </button>
    </div>`;
  }
  if (type === 'video' && m.media) {
    return `<div class="msg-bubble msg-media-bubble msg-video-bubble">
      <video class="msg-video" src="${escapeHtml(assetUrl(m.media.url))}" controls preload="metadata" playsinline></video>
    </div>`;
  }
  if (type === 'voice' && m.media) {
    return `<div class="msg-bubble msg-voice-bubble" data-voice-mid="${escapeHtml(m.id)}" data-voice-url="${escapeHtml(assetUrl(m.media.url))}">
      <button type="button" class="voice-play-btn" data-voice-play="${escapeHtml(m.id)}" aria-label="播放语音">
        <span class="voice-play-ic">${icon('play')}</span>
        <span class="voice-wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>
        <span class="voice-dur">${fmtVoiceDuration(m.media.duration)}</span>
      </button>
    </div>`;
  }
  if (type === 'transfer' && m.transfer) {
    return transferHtml(m, mine);
  }
  return `<div class="msg-bubble">${escapeHtml(m.text || '').replace(/\n/g, '<br>')}</div>`;
}

function messageHtml(m, meId, conv) {
  if (m.type === 'system') {
    return `<div class="msg-system" data-mid="${escapeHtml(m.id)}"><span>${escapeHtml(m.text)}</span></div>`;
  }
  const mine = m.senderId === meId;
  const sender = m.sender || { nickname: '未知用户', color: 0, id: '' };
  // 自己的消息气泡由外层 .chat-page 的 bubble-* 决定；对方头像自动带对方头像框
  return `<div class="msg-row ${mine ? 'mine' : ''}" data-mid="${escapeHtml(m.id)}">
    ${mine ? '' : `<a class="msg-avatar" href="#/user/${escapeHtml(sender.id)}">${avatarHtml(sender, 'sm')}</a>`}
    <div class="msg-content">
      ${!mine && conv && conv.type === 'group' ? `<div class="msg-sender">${escapeHtml(sender.nickname)}</div>` : ''}
      ${bubbleHtml(m, mine)}
      <div class="msg-time">${fmtClock(m.createdAt)}</div>
    </div>
  </div>`;
}

function messagesHtml(msgs, meId, conv) {
  const parts = [];
  let prevTs = 0;
  for (const m of msgs) {
    if (!prevTs || m.createdAt - prevTs > 5 * 60 * 1000) {
      parts.push(`<div class="msg-time-sep"><span>${fmtChatTime(m.createdAt)}</span></div>`);
    }
    parts.push(messageHtml(m, meId, conv));
    prevTs = m.createdAt;
  }
  return parts.join('');
}

export async function renderChats(ctxArg, convId) {
  const me = ctxArg.state.user;
  let convs = [];
  let incoming = [];
  let outgoing = [];
  let conv = null;
  let messages = [];
  let paneError = '';

  try {
    const convRes = await api('/api/conversations');
    convs = convRes.conversations || [];
    ctxArg.state.conversations = convs;
    ctxArg.state.unread = convRes.totalUnread || 0;
    ctxArg.state.incomingRequests = convRes.incomingRequests || 0;
    ctxArg.updateNavBadges();
  } catch (err) {
    toast(err.message, 'error');
  }
  try {
    const reqRes = await api('/api/friends/requests');
    incoming = reqRes.incoming || [];
    outgoing = reqRes.outgoing || [];
  } catch (_) { /* ignore */ }

  if (convId) {
    try {
      const res = await api(`/api/conversations/${encodeURIComponent(convId)}/messages?limit=100`);
      messages = res.messages || [];
      conv = res.conversation;
    } catch (err) {
      paneError = err.message || '无法打开会话';
    }
  }

  const listBody = listBodyHtml(convs, incoming, outgoing, convId, me.id);

  const paneHtml = paneError
    ? emptyState('info', '无法打开会话', paneError, `<a class="btn btn-primary" href="#/chats">返回消息列表</a>`)
    : !conv
      ? `<div class="chat-empty">
          <div class="chat-empty-art">${icon('chat')}</div>
          <h3>选择一个会话开始聊天</h3>
          <p>添加好友私聊，或者拉上几个朋友组建群聊</p>
          <div class="chat-empty-actions">
            <button class="btn btn-primary btn-sm" id="btn-empty-add">${icon('users')}<span>添加好友</span></button>
            <button class="btn btn-ghost btn-sm" id="btn-empty-group">${icon('plus')}<span>发起群聊</span></button>
          </div>
        </div>`
      : `<div class="chat-head">
          <a class="icon-btn chat-back" href="#/chats" aria-label="返回消息列表">${icon('back')}</a>
          <div class="chat-peer">
            ${groupAvatarHtml(conv, 'sm')}
            <div class="chat-peer-info">
              <div class="chat-peer-name"><span class="chat-peer-name-text">${escapeHtml(conv.name)}</span>${conv.type === 'direct' && conv.avatarUser ? titleBadgeHtml(conv.avatarUser, 'title-badge-sm') : ''}${conv.type === 'group' ? ` <span class="group-tag">群聊 ${conv.memberCount} 人</span>` : ''}</div>
              <div class="chat-peer-sub">${conv.type === 'group'
                ? escapeHtml(conv.members.slice(0, 6).map((u) => u.nickname).join('、') + (conv.memberCount > 6 ? ' 等' : ''))
                : escapeHtml((conv.avatarUser && conv.avatarUser.accountLabel) || '')}</div>
            </div>
          </div>
          <div class="chat-head-actions">
            ${conv.type === 'group'
              ? `<button class="icon-btn" id="btn-group-info" title="群成员">${icon('users')}</button><button class="icon-btn danger-text" id="btn-leave-group" title="退出群聊">${icon('logout')}</button>`
              : `<a class="icon-btn" href="#/user/${escapeHtml(conv.peerId || '')}" title="查看资料">${icon('user')}</a>`}
          </div>
        </div>
        <div class="chat-messages" id="chat-messages">
          ${messages.length ? messagesHtml(messages, me.id, conv) : `<div class="msg-time-sep"><span>${conv.type === 'group' ? '群聊已创建，打个招呼吧' : '你们已经是好友了，开始聊天吧'}</span></div>`}
          <div class="chat-end" id="chat-end"></div>
        </div>
        <form class="chat-input-bar" id="chat-form" autocomplete="off">
          <button type="button" class="icon-btn" id="btn-chat-more" aria-label="更多功能" title="更多功能">${icon('plus')}</button>
          <button type="button" class="icon-btn" id="btn-emoji" aria-label="表情">${icon('smile')}</button>
          <textarea id="chat-input" rows="1" maxlength="2000" placeholder="输入消息…" enterkeyhint="send"></textarea>
          <button type="submit" class="btn btn-primary chat-send-btn" id="chat-send" aria-label="发送">${icon('send')}<span>发送</span></button>
          <div class="chat-tools-panel" id="chat-tools-panel" hidden>
            <button type="button" class="chat-tool-btn" data-chat-tool="image"><span class="chat-tool-ic">${icon('image')}</span><span>图片</span></button>
            <button type="button" class="chat-tool-btn" data-chat-tool="video"><span class="chat-tool-ic">${icon('video')}</span><span>视频</span></button>
            <button type="button" class="chat-tool-btn" data-chat-tool="voice"><span class="chat-tool-ic">${icon('mic')}</span><span>语音</span></button>
            <button type="button" class="chat-tool-btn" data-chat-tool="transfer"><span class="chat-tool-ic">${icon('wallet')}</span><span>转账</span></button>
          </div>
          <div class="emoji-panel" id="emoji-panel" hidden>
            ${EMOJIS.map((e) => `<button type="button" class="emoji-btn" data-emoji="${e}">${e}</button>`).join('')}
          </div>
          <div class="chat-recording-bar" id="chat-recording-bar" hidden>
            <span class="rec-dot"></span>
            <span class="rec-label">正在录音</span>
            <span class="rec-time" id="chat-recording-time">0:00 / 1:00</span>
            <button type="button" class="rec-btn cancel" id="chat-recording-cancel">取消</button>
            <button type="button" class="rec-btn send" id="chat-recording-send">${icon('send')}<span>发送</span></button>
          </div>
          <input type="file" id="chat-image-file" accept="image/*" hidden>
          <input type="file" id="chat-video-file" accept="video/*" hidden>
        </form>`;

  const html = `<div class="chat-page ${bubbleClass(me)} ${convId ? 'has-chat' : ''}">
    <aside class="card chat-list-pane">
      <div class="chat-list-head">
        <div>
          <h2>消息</h2>
          <p>好友私聊 · 群聊交友</p>
        </div>
        <div class="chat-head-actions">
          <button class="icon-btn" id="btn-add-friend" title="添加好友" aria-label="添加好友">${icon('users')}</button>
          <button class="icon-btn" id="btn-new-group" title="发起群聊" aria-label="发起群聊">${icon('plus')}</button>
        </div>
      </div>
      <div class="chat-list-body" id="chat-list-body">${listBody}</div>
    </aside>
    <section class="card chat-pane" id="chat-pane">${paneHtml}</section>
  </div>`;

  // 由 mount 回填，供 onWs 在视图挂载后调用
  const hooks = { appendMessage: null, updateMessage: null, reloadList: null, syncGroupHead: null, cleanup: null };

  return {
    html,
    destroy() {
      if (hooks.cleanup) hooks.cleanup();
    },
    onWs(data) {
      if (!data || !data.type) return false;
      if (data.type === 'message') {
        if (!convId || data.conversationId !== convId) return false;
        const page = document.getElementById('page');
        const messagesEl = page && page.querySelector('#chat-messages');
        if (!messagesEl || !hooks.appendMessage) return false;
        hooks.appendMessage(data.message, false);
        if (data.message && data.message.type === 'system' && hooks.syncGroupHead) hooks.syncGroupHead();
        // 先标记已读，再刷新会话状态与列表 DOM，避免列表残留未读角标
        api(`/api/conversations/${encodeURIComponent(convId)}/read`, { method: 'POST', silent: true })
          .then(() => ctx.refreshConversations())
          .then(() => { if (hooks.reloadList) hooks.reloadList(); })
          .catch(() => { if (hooks.reloadList) hooks.reloadList(); });
        return true;
      }
      if (data.type === 'message_updated') {
        if (!convId || data.conversationId !== convId) return false;
        if (!hooks.updateMessage || !data.message) return false;
        hooks.updateMessage(data.message);
        const t = data.message.transfer;
        if (t && t.status === 'received' && data.message.senderId === me.id) {
          toast(`对方已确认收款 ¥${t.amount}`, 'success', 3200);
        }
        if (hooks.reloadList) hooks.reloadList();
        return true;
      }
      if (['conversations_changed', 'friend_request', 'friend_accepted', 'friend_rejected'].includes(data.type)) {
        if (hooks.reloadList) hooks.reloadList();
      }
      return false;
    },
    mount(page) {
      const meId = me.id;
      const listEl = page.querySelector('#chat-list-body');
      const listBodyEl = listEl;

      async function reloadList() {
        if (!document.body.contains(listBodyEl)) return;
        try {
          const [reqRes] = await Promise.all([
            api('/api/friends/requests', { silent: true }),
            ctx.refreshConversations(),
          ]);
          const inc = reqRes.incoming || [];
          const out = reqRes.outgoing || [];
          listBodyEl.innerHTML = listBodyHtml(ctx.state.conversations || [], inc, out, convId, meId);
        } catch (_) { /* ignore */ }
      }
      hooks.reloadList = reloadList;

      // ---------- 列表事件 ----------
      listEl.addEventListener('click', async (e) => {
        const acc = e.target.closest('[data-accept-req]');
        if (acc) {
          e.preventDefault();
          acc.disabled = true;
          try {
            const res = await api(`/api/friends/requests/${acc.dataset.acceptReq}/accept`, { method: 'POST' });
            toast('已添加好友，可以开始聊天啦', 'success');
            await ctx.refreshConversations();
            if (res.conversationId) ctx.navigate('#/chat/' + res.conversationId);
            else reloadList();
          } catch (err) {
            toast(err.message, 'error');
            acc.disabled = false;
          }
          return;
        }
        const rej = e.target.closest('[data-reject-req]');
        if (rej) {
          e.preventDefault();
          rej.disabled = true;
          try {
            await api(`/api/friends/requests/${rej.dataset.rejectReq}/reject`, { method: 'POST' });
            toast('已拒绝该申请', 'info');
            await reloadList();
          } catch (err) {
            toast(err.message, 'error');
            rej.disabled = false;
          }
          return;
        }
        if (e.target.closest('#empty-add-friend')) {
          e.preventDefault();
          openAddFriendModal();
        }
      });

      // ---------- 头部按钮 ----------
      const addBtn = page.querySelector('#btn-add-friend');
      if (addBtn) addBtn.addEventListener('click', openAddFriendModal);
      const groupBtn = page.querySelector('#btn-new-group');
      if (groupBtn) groupBtn.addEventListener('click', openNewGroupModal);
      const emptyAdd = page.querySelector('#btn-empty-add');
      if (emptyAdd) emptyAdd.addEventListener('click', openAddFriendModal);
      const emptyGroup = page.querySelector('#btn-empty-group');
      if (emptyGroup) emptyGroup.addEventListener('click', openNewGroupModal);

      // ---------- 添加好友弹窗 ----------
      function openAddFriendModal() {
        const overlay = openModal(`
          <div class="modal-head">
            <h3>${icon('users')} 添加好友</h3>
            <button class="icon-btn" data-close aria-label="关闭">${icon('close')}</button>
          </div>
          <div class="modal-body">
            <div class="search-field">
              ${icon('search')}
              <input id="friend-search-input" placeholder="搜索昵称、账号编号或邮箱，找到更多同学…" maxlength="30" autocomplete="off">
            </div>
            <div class="friend-results" id="friend-results">
              <div class="loading-box"><span class="spinner"></span><span>正在搜索…</span></div>
            </div>
          </div>
        `, { className: 'modal-md', bottomSheet: true });
        const input = overlay.querySelector('#friend-search-input');
        const results = overlay.querySelector('#friend-results');

        function resultHtml(u) {
          let action = '';
          if (u.relation === 'friend') {
            action = `<a class="btn btn-ghost btn-xs" href="#/user/${escapeHtml(u.user.id)}">查看主页</a>`;
          } else if (u.relation === 'requested') {
            action = `<button class="btn btn-ghost btn-xs" disabled>已发送申请</button>`;
          } else if (u.relation === 'incoming') {
            action = `<button class="btn btn-primary btn-xs" data-modal-accept="${escapeHtml(u.pendingRequestId || '')}">接受申请</button>`;
          } else {
            action = `<button class="btn btn-primary btn-xs" data-add-friend="${escapeHtml(u.user.id)}">${icon('plus')}<span>加好友</span></button>`;
          }
          const relationTag = u.relation === 'friend' ? '<span class="rel-tag">已是好友</span>' : '';
          return `<div class="friend-result-item">
            ${avatarHtml(u.user, 'md')}
            <div class="friend-result-main">
              <div class="friend-result-name">${escapeHtml(u.user.nickname)} ${u.online ? '<span class="online-dot" title="在线"></span>' : ''} ${relationTag}</div>
              <div class="friend-result-sub">${escapeHtml(u.user.accountLabel)}${u.user.className ? ' · ' + escapeHtml(u.user.className) : ''} · ${u.stats.postCount || 0} 篇帖子</div>
            </div>
            <div class="friend-result-action">${action}</div>
          </div>`;
        }

        async function search() {
          const q = input.value.trim();
          results.innerHTML = '<div class="loading-box"><span class="spinner"></span><span>正在搜索…</span></div>';
          try {
            const res = await api('/api/users/search?q=' + encodeURIComponent(q));
            const list = res.users || [];
            if (!list.length) {
              results.innerHTML = `<div class="friend-empty">${icon('search')}<p>没有找到匹配的同学，换个关键词试试吧</p></div>`;
              return;
            }
            results.innerHTML = `<div class="friend-result-note">找到 ${list.length} 位同学</div>` + list.map(resultHtml).join('');
          } catch (err) {
            results.innerHTML = `<div class="friend-empty">${icon('info')}<p>${escapeHtml(err.message)}</p></div>`;
          }
        }

        const debounced = debounce(search, 300);
        input.addEventListener('input', debounced);
        results.addEventListener('click', async (e) => {
          const add = e.target.closest('[data-add-friend]');
          if (add) {
            e.preventDefault();
            if (add.disabled) return;
            add.disabled = true;
            try {
              const res = await api('/api/friends/requests', {
                method: 'POST',
                body: { userId: add.dataset.addFriend, message: '你好，想和你交个朋友' },
              });
              if (res.autoAccepted) {
                toast('对方也在找你，你们已成为好友！', 'success');
                closeModal();
                await ctx.refreshConversations();
                if (res.conversationId) ctx.navigate('#/chat/' + res.conversationId);
                else reloadList();
              } else {
                toast('好友申请已发送，等待对方通过', 'success');
                add.outerHTML = '<button class="btn btn-ghost btn-xs" disabled>已发送申请</button>';
              }
            } catch (err) {
              toast(err.message, 'error');
              add.disabled = false;
            }
            return;
          }
          const acc = e.target.closest('[data-modal-accept]');
          if (acc) {
            e.preventDefault();
            acc.disabled = true;
            try {
              const res = await api(`/api/friends/requests/${acc.dataset.modalAccept}/accept`, { method: 'POST' });
              toast('已添加好友', 'success');
              closeModal();
              await ctx.refreshConversations();
              if (res.conversationId) ctx.navigate('#/chat/' + res.conversationId);
              else reloadList();
            } catch (err) {
              toast(err.message, 'error');
              acc.disabled = false;
            }
          }
        });
        setTimeout(() => input.focus(), 120);
        search();
      }

      // ---------- 发起群聊弹窗 ----------
      async function openNewGroupModal() {
        const overlay = openModal(`
          <div class="modal-head">
            <h3>${icon('users')} 发起群聊</h3>
            <button class="icon-btn" data-close aria-label="关闭">${icon('close')}</button>
          </div>
          <form class="modal-body group-form" id="group-form">
            <div class="field">
              <label for="group-name">群聊名称</label>
              <input id="group-name" name="name" maxlength="20" placeholder="例如：周五篮球小分队" autocomplete="off">
            </div>
            <div class="field">
              <label>选择好友 <span class="label-hint" id="group-picked">已选 0 人</span></label>
              <div class="group-friends" id="group-friends">
                <div class="loading-box"><span class="spinner"></span><span>加载好友列表…</span></div>
              </div>
            </div>
            <div class="form-error" id="group-error" hidden></div>
            <div class="modal-foot">
              <button type="button" class="btn btn-ghost" data-close>取消</button>
              <button type="submit" class="btn btn-primary" id="group-submit">${icon('check')}<span>创建群聊</span></button>
            </div>
          </form>
        `, { className: 'modal-md', bottomSheet: true });
        const friendsBox = overlay.querySelector('#group-friends');
        const pickedLabel = overlay.querySelector('#group-picked');
        const errBox = overlay.querySelector('#group-error');
        const form = overlay.querySelector('#group-form');
        const submit = overlay.querySelector('#group-submit');
        let friends = [];
        try {
          const res = await api('/api/friends');
          friends = res.friends || [];
        } catch (err) {
          friendsBox.innerHTML = `<div class="friend-empty">${icon('info')}<p>${escapeHtml(err.message)}</p></div>`;
          return;
        }
        if (!friends.length) {
          friendsBox.innerHTML = `<div class="group-no-friends">${icon('users')}<p>你还没有好友，先去添加好友才能拉群哦</p></div>`;
          submit.disabled = true;
          return;
        }
        friendsBox.innerHTML = friends.map((f) => `<label class="group-friend-item">
          <input type="checkbox" name="member" value="${escapeHtml(f.user.id)}">
          ${avatarHtml(f.user, 'sm')}
          <span class="group-friend-main">
            <span class="group-friend-name">${escapeHtml(f.user.nickname)}</span>
            <span class="group-friend-sub">${escapeHtml(f.user.accountLabel)}</span>
          </span>
          <span class="check-mark">${icon('check')}</span>
        </label>`).join('');
        friendsBox.addEventListener('change', () => {
          const n = friendsBox.querySelectorAll('input[name="member"]:checked').length;
          pickedLabel.textContent = `已选 ${n} 人`;
        });
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          errBox.hidden = true;
          const name = form.elements.namedItem('name').value.trim();
          const memberIds = Array.from(friendsBox.querySelectorAll('input[name="member"]:checked')).map((x) => x.value);
          if (!name) { errBox.textContent = '请填写群聊名称'; errBox.hidden = false; return; }
          if (!memberIds.length) { errBox.textContent = '请至少选择 1 位好友'; errBox.hidden = false; return; }
          submit.disabled = true;
          try {
            const res = await api('/api/conversations/group', { method: 'POST', body: { name, memberIds } });
            closeModal();
            toast('群聊创建成功！', 'success');
            await ctx.refreshConversations();
            ctx.navigate('#/chat/' + res.conversation.id);
          } catch (err) {
            errBox.textContent = err.message;
            errBox.hidden = false;
            submit.disabled = false;
          }
        });
        setTimeout(() => overlay.querySelector('#group-name').focus(), 120);
      }

      // ---------- 聊天窗口 ----------
      const messagesEl = page.querySelector('#chat-messages');
      const input = page.querySelector('#chat-input');
      const form = page.querySelector('#chat-form');
      const sendBtn = page.querySelector('#chat-send');
      const moreBtn = page.querySelector('#btn-chat-more');
      const toolsPanel = page.querySelector('#chat-tools-panel');
      const imageFile = page.querySelector('#chat-image-file');
      const videoFile = page.querySelector('#chat-video-file');
      const recordingBar = page.querySelector('#chat-recording-bar');
      const recTimeEl = page.querySelector('#chat-recording-time');
      const recCancelBtn = page.querySelector('#chat-recording-cancel');
      const recSendBtn = page.querySelector('#chat-recording-send');
      let lastMsgTs = messages.length ? messages[messages.length - 1].createdAt : 0;

      function scrollToBottom() {
        if (!messagesEl) return;
        messagesEl.scrollTop = messagesEl.scrollHeight;
      }

      function appendMessage(m, forceScroll = false) {
        if (!messagesEl || !m) return;
        if (messagesEl.querySelector(`[data-mid="${CSS.escape(m.id)}"]`)) return;
        const nearBottom = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 140;
        const endEl = messagesEl.querySelector('#chat-end');
        let html = '';
        if (!lastMsgTs || m.createdAt - lastMsgTs > 5 * 60 * 1000) {
          html += `<div class="msg-time-sep"><span>${fmtChatTime(m.createdAt)}</span></div>`;
        }
        html += messageHtml(m, meId, conv);
        if (endEl) endEl.insertAdjacentHTML('beforebegin', html);
        else messagesEl.insertAdjacentHTML('beforeend', html);
        lastMsgTs = m.createdAt;
        if (forceScroll || nearBottom || m.senderId === meId) {
          requestAnimationFrame(scrollToBottom);
        }
      }
      hooks.appendMessage = appendMessage;

      function replaceMessage(m) {
        if (!messagesEl || !m || !m.id) return;
        const row = messagesEl.querySelector(`.msg-row[data-mid="${CSS.escape(m.id)}"]`);
        if (!row) return;
        row.outerHTML = messageHtml(m, meId, conv);
      }
      hooks.updateMessage = replaceMessage;

      // ---------- 图片 / 视频 / 语音发送 ----------
      let mediaBusy = false;
      async function sendMedia(type, rawFile, extra = {}, hint = '') {
        if (!rawFile) return;
        if (mediaBusy) { toast('正在上传，请稍候…', 'info'); return; }
        if (rawFile.size > CHAT_MAX_UPLOAD) {
          const label = type === 'image' ? '图片' : type === 'video' ? '视频' : '语音';
          toast(`${label}不能超过 25MB`, 'error');
          return;
        }
        const file = type === 'image' || type === 'video' ? ensureFileMime(rawFile, type) : rawFile;
        mediaBusy = true;
        if (hint) toast(hint, 'info', 1600);
        try {
          const up = await uploadFile(file);
          const media = Object.assign({
            url: up.url,
            name: up.name,
            size: up.size,
            mime: up.mime,
          }, extra);
          const res = await api(`/api/conversations/${encodeURIComponent(convId)}/messages`, {
            method: 'POST',
            body: { type, media },
          });
          appendMessage(res.message, true);
          markActiveRead();
        } catch (err) {
          toast(err.message || '发送失败', 'error');
        } finally {
          mediaBusy = false;
        }
      }

      // ---------- 语音录制 / 播放 ----------
      let voiceAudio = null;
      let playingVoiceMid = null;
      let recorder = null;
      let recStream = null;
      let recChunks = [];
      let recTimer = null;
      let recStartedAt = 0;
      let recCancelled = false;

      function ensureVoiceAudio() {
        if (!voiceAudio) {
          voiceAudio = new Audio();
          voiceAudio.preload = 'auto';
        }
        return voiceAudio;
      }

      function setVoiceUi(mid, playing) {
        if (!messagesEl) return;
        const bubble = messagesEl.querySelector(`.msg-voice-bubble[data-voice-mid="${CSS.escape(mid)}"]`);
        if (!bubble) return;
        bubble.classList.toggle('playing', !!playing);
        const btn = bubble.querySelector('.voice-play-btn');
        if (btn) btn.setAttribute('aria-label', playing ? '暂停语音' : '播放语音');
        const icEl = bubble.querySelector('.voice-play-ic');
        if (icEl) icEl.innerHTML = icon(playing ? 'pause' : 'play');
      }

      async function toggleVoice(mid) {
        if (!messagesEl) return;
        const bubble = messagesEl.querySelector(`.msg-voice-bubble[data-voice-mid="${CSS.escape(mid)}"]`);
        if (!bubble) return;
        const url = bubble.dataset.voiceUrl;
        const audio = ensureVoiceAudio();
        if (playingVoiceMid === mid && audio.src) {
          if (audio.paused) {
            try {
              await audio.play();
              setVoiceUi(mid, true);
            } catch (_) {
              setVoiceUi(mid, false);
              toast('语音播放失败', 'error');
            }
          } else {
            audio.pause();
            setVoiceUi(mid, false);
          }
          return;
        }
        if (playingVoiceMid) setVoiceUi(playingVoiceMid, false);
        audio.pause();
        audio.src = url;
        audio.currentTime = 0;
        playingVoiceMid = mid;
        audio.onended = () => { setVoiceUi(mid, false); playingVoiceMid = null; };
        audio.onerror = () => {
          setVoiceUi(mid, false);
          playingVoiceMid = null;
          toast('语音播放失败', 'error');
        };
        try {
          await audio.play();
          setVoiceUi(mid, true);
        } catch (_) {
          setVoiceUi(mid, false);
          playingVoiceMid = null;
          toast('语音播放失败，请稍后重试', 'error');
        }
      }

      function stopRecStream() {
        if (!recStream) return;
        try { recStream.getTracks().forEach((t) => t.stop()); } catch (_) { /* ignore */ }
        recStream = null;
      }

      function updateRecTime(ms) {
        if (!recTimeEl) return;
        const sec = Math.min(60, Math.floor(ms / 1000));
        recTimeEl.textContent = `${fmtVoiceDuration(sec)} / 1:00`;
      }

      function cleanupRecorder() {
        if (recTimer) { clearInterval(recTimer); recTimer = null; }
        stopRecStream();
        if (recordingBar) recordingBar.hidden = true;
        recorder = null;
        recChunks = [];
      }

      function stopRecording(cancelled) {
        if (!recorder) return;
        recCancelled = !!cancelled;
        try {
          if (recorder.state !== 'inactive') recorder.stop();
        } catch (_) {
          cleanupRecorder();
        }
      }

      async function startRecording() {
        if (recorder && recorder.state !== 'inactive') return;
        if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function' || typeof MediaRecorder === 'undefined') {
          toast('当前浏览器不支持语音录制', 'error');
          return;
        }
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch (_) {
          toast('无法使用麦克风，请检查录音权限', 'error');
          return;
        }
        const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/ogg', 'audio/mp4', 'audio/wav'];
        let preferred = '';
        for (const c of candidates) {
          try {
            if (MediaRecorder.isTypeSupported(c)) { preferred = c; break; }
          } catch (_) { /* ignore */ }
        }
        let rec = null;
        try {
          rec = preferred ? new MediaRecorder(stream, { mimeType: preferred }) : new MediaRecorder(stream);
        } catch (_) {
          try {
            rec = new MediaRecorder(stream);
          } catch (__) {
            try { stream.getTracks().forEach((t) => t.stop()); } catch (___) { /* ignore */ }
            toast('无法开始录音', 'error');
            return;
          }
        }
        recorder = rec;
        recStream = stream;
        recChunks = [];
        recCancelled = false;
        recStartedAt = Date.now();
        const mimeForBlob = rec.mimeType || preferred || 'audio/webm';
        rec.ondataavailable = (ev) => {
          if (ev.data && ev.data.size) recChunks.push(ev.data);
        };
        rec.onerror = () => {
          recCancelled = true;
          try { rec.stop(); } catch (_) { cleanupRecorder(); }
        };
        rec.onstop = () => {
          const elapsed = Date.now() - recStartedAt;
          const chunks = recChunks.slice();
          const wasCancelled = recCancelled;
          cleanupRecorder();
          if (wasCancelled) return;
          if (elapsed < 1000 || !chunks.length) {
            toast('录音时间太短，请至少说 1 秒', 'info');
            return;
          }
          const baseMime = String(mimeForBlob || 'audio/webm').split(';')[0].trim() || 'audio/webm';
          const blob = new Blob(chunks, { type: baseMime });
          const fileName = `voice_${Date.now()}.${audioExtForMime(baseMime)}`;
          let file;
          try {
            file = new File([blob], fileName, { type: baseMime });
          } catch (_) {
            file = blob;
            try { Object.defineProperty(file, 'name', { value: fileName }); } catch (__) { /* ignore */ }
          }
          const duration = Math.max(1, Math.min(60, Math.round(elapsed / 1000)));
          sendMedia('voice', file, { duration }, '正在发送语音…');
        };
        try {
          rec.start();
        } catch (_) {
          cleanupRecorder();
          toast('无法开始录音', 'error');
          return;
        }
        closePanels();
        if (recordingBar) recordingBar.hidden = false;
        updateRecTime(0);
        recTimer = setInterval(() => {
          const elapsed = Date.now() - recStartedAt;
          updateRecTime(elapsed);
          if (elapsed >= 60000 && rec && rec.state === 'recording') {
            try { rec.stop(); } catch (_) { /* ignore */ }
          }
        }, 200);
      }

      function cleanupChatMedia() {
        if (recorder) stopRecording(true);
        try {
          if (voiceAudio) {
            voiceAudio.onended = null;
            voiceAudio.onerror = null;
            voiceAudio.pause();
          }
        } catch (_) { /* ignore */ }
        playingVoiceMid = null;
        if (messagesEl) {
          try {
            messagesEl.querySelectorAll('video').forEach((v) => {
              try { v.pause(); } catch (_) { /* ignore */ }
            });
          } catch (_) { /* ignore */ }
        }
      }
      hooks.cleanup = cleanupChatMedia;

      if (recCancelBtn) recCancelBtn.addEventListener('click', () => stopRecording(true));
      if (recSendBtn) recSendBtn.addEventListener('click', () => stopRecording(false));

      if (imageFile) {
        imageFile.addEventListener('change', () => {
          const file = imageFile.files && imageFile.files[0];
          imageFile.value = '';
          if (!file) return;
          if (file.type && !file.type.startsWith('image/')) {
            toast('请选择图片文件', 'error');
            return;
          }
          closePanels();
          sendMedia('image', file, {}, '正在发送图片…');
        });
      }

      if (videoFile) {
        videoFile.addEventListener('change', () => {
          const file = videoFile.files && videoFile.files[0];
          videoFile.value = '';
          if (!file) return;
          if (file.type && !file.type.startsWith('video/')) {
            toast('请选择视频文件', 'error');
            return;
          }
          closePanels();
          sendMedia('video', file, {}, '正在发送视频…');
        });
      }

      // ---------- 转账 ----------
      function openTransferModal() {
        if (!conv) return;
        const overlay = openModal(`
          <div class="modal-head">
            <h3>${icon('wallet')} 发起转账</h3>
            <button class="icon-btn" data-close aria-label="关闭">${icon('close')}</button>
          </div>
          <form class="modal-body transfer-form" id="transfer-form" autocomplete="off">
            <div class="field">
              <label for="transfer-amount">转账金额（元）<span class="label-hint">0.01 - 20000</span></label>
              <div class="transfer-amount-field">
                <span>¥</span>
                <input id="transfer-amount" class="transfer-amount-input" inputmode="decimal" maxlength="8" placeholder="0.00" autocomplete="off">
              </div>
            </div>
            <div class="transfer-quick" id="transfer-quick">
              <button type="button" class="transfer-quick-btn" data-amount="5.20">5.20</button>
              <button type="button" class="transfer-quick-btn" data-amount="6.66">6.66</button>
              <button type="button" class="transfer-quick-btn" data-amount="13.14">13.14</button>
              <button type="button" class="transfer-quick-btn" data-amount="20.00">20.00</button>
            </div>
            <div class="field">
              <label for="transfer-note">转账说明 <span class="label-hint">选填，最多 60 字</span></label>
              <input id="transfer-note" maxlength="60" placeholder="例如：奶茶钱、班费…" autocomplete="off">
            </div>
            <div class="form-error" id="transfer-error" hidden></div>
            <div class="modal-foot">
              <button type="button" class="btn btn-ghost" data-close>取消</button>
              <button type="submit" class="btn btn-primary" id="transfer-submit">${icon('send')}<span>确认转账</span></button>
            </div>
          </form>
        `, { className: 'modal-sm', bottomSheet: true });
        if (!overlay) return;
        const tForm = overlay.querySelector('#transfer-form');
        const amountInput = overlay.querySelector('#transfer-amount');
        const noteInput = overlay.querySelector('#transfer-note');
        const errBox = overlay.querySelector('#transfer-error');
        const submitBtn = overlay.querySelector('#transfer-submit');
        const quick = overlay.querySelector('#transfer-quick');
        quick.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-amount]');
          if (!btn) return;
          amountInput.value = btn.dataset.amount;
          amountInput.focus();
        });
        tForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          errBox.hidden = true;
          const amount = amountInput.value.trim();
          const note = noteInput.value.trim();
          if (!/^(?:0|[1-9]\d{0,4})(?:\.\d{1,2})?$/.test(amount)) {
            errBox.textContent = '请输入正确的金额（最多两位小数）';
            errBox.hidden = false;
            return;
          }
          const cents = Math.round(Number(amount) * 100);
          if (cents < 1) { errBox.textContent = '转账金额至少 0.01 元'; errBox.hidden = false; return; }
          if (cents > 2000000) { errBox.textContent = '单笔转账金额不能超过 20000 元'; errBox.hidden = false; return; }
          if (Array.from(note).length > 60) { errBox.textContent = '转账说明最多 60 个字'; errBox.hidden = false; return; }
          if (submitBtn.dataset.busy === '1') return;
          submitBtn.dataset.busy = '1';
          submitBtn.disabled = true;
          try {
            const res = await api(`/api/conversations/${encodeURIComponent(convId)}/messages`, {
              method: 'POST',
              body: { type: 'transfer', transfer: { amount, note } },
            });
            closeModal();
            appendMessage(res.message, true);
            toast('转账已发送，等待对方确认收款', 'success');
            markActiveRead();
          } catch (err) {
            errBox.textContent = err.message || '转账发送失败';
            errBox.hidden = false;
            submitBtn.disabled = false;
            submitBtn.dataset.busy = '';
          }
        });
        setTimeout(() => amountInput.focus(), 120);
      }

      async function handleAcceptTransfer(btn) {
        if (!btn || btn.disabled) return;
        const mid = btn.dataset.acceptTransfer;
        const row = btn.closest('.msg-row');
        const amountEl = row ? row.querySelector('.transfer-amount') : null;
        const amountText = amountEl ? amountEl.textContent.replace('¥', '').trim() : '';
        const ok = await confirmDialog({
          title: '确认收款',
          text: `确认已收到这笔${amountText ? ' ¥' + amountText : ''} 转账吗？确认后对方会看到已收款。`,
          confirmText: '确认收款',
        });
        if (!ok) return;
        btn.disabled = true;
        try {
          const res = await api(`/api/conversations/${encodeURIComponent(convId)}/messages/${encodeURIComponent(mid)}/accept-transfer`, { method: 'POST' });
          replaceMessage(res.message);
          toast('已确认收款', 'success');
          try { await ctx.refreshConversations(); } catch (_) { /* ignore */ }
          if (hooks.reloadList) hooks.reloadList();
          markActiveRead();
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        }
      }

      if (messagesEl) {
        messagesEl.addEventListener('click', (e) => {
          const imgBtn = e.target.closest('[data-chat-image]');
          if (imgBtn) {
            e.preventDefault();
            openImageViewer(imgBtn.dataset.chatImage);
            return;
          }
          const voiceBtn = e.target.closest('[data-voice-play]');
          if (voiceBtn) {
            e.preventDefault();
            toggleVoice(voiceBtn.dataset.voicePlay);
            return;
          }
          const acc = e.target.closest('[data-accept-transfer]');
          if (acc) {
            e.preventDefault();
            handleAcceptTransfer(acc);
          }
        });
      }

      // 群成员变动（系统消息）时同步刷新聊天头部的人数与成员摘要
      async function syncGroupHead() {
        if (!conv || conv.type !== 'group') return;
        try {
          await ctx.refreshConversations();
          const fresh = (ctx.state.conversations || []).find((c) => c.id === convId);
          if (!fresh || !document.body.contains(page)) return;
          conv.members = fresh.members;
          conv.memberCount = fresh.memberCount;
          const nameEl = page.querySelector('.chat-peer-name');
          if (nameEl) nameEl.innerHTML = `${escapeHtml(fresh.name)} <span class="group-tag">群聊 ${fresh.memberCount} 人</span>`;
          const subEl = page.querySelector('.chat-peer-sub');
          if (subEl) subEl.textContent = fresh.members.slice(0, 6).map((u) => u.nickname).join('、') + (fresh.memberCount > 6 ? ' 等' : '');
        } catch (_) { /* ignore */ }
      }
      hooks.syncGroupHead = syncGroupHead;

      if (messagesEl) {
        requestAnimationFrame(scrollToBottom);
        // 进入会话即标记已读，并同步刷新列表中的未读角标
        api(`/api/conversations/${encodeURIComponent(convId)}/read`, { method: 'POST' })
          .then(() => ctx.refreshConversations())
          .then(() => { if (hooks.reloadList) hooks.reloadList(); })
          .catch(() => {});
      }

      // 表情面板 / 更多功能面板（互斥）
      const emojiBtn = page.querySelector('#btn-emoji');
      const emojiPanel = page.querySelector('#emoji-panel');
      function closePanels() {
        if (emojiPanel) emojiPanel.hidden = true;
        if (toolsPanel) toolsPanel.hidden = true;
      }
      if (moreBtn && toolsPanel) {
        moreBtn.addEventListener('click', () => {
          const willShow = toolsPanel.hidden;
          closePanels();
          toolsPanel.hidden = !willShow;
        });
      }
      if (toolsPanel) {
        toolsPanel.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-chat-tool]');
          if (!btn) return;
          const tool = btn.dataset.chatTool;
          closePanels();
          if (tool === 'image') {
            if (imageFile) imageFile.click();
          } else if (tool === 'video') {
            if (videoFile) videoFile.click();
          } else if (tool === 'voice') {
            startRecording();
          } else if (tool === 'transfer') {
            openTransferModal();
          }
        });
      }
      if (emojiBtn && emojiPanel) {
        emojiBtn.addEventListener('click', () => {
          const willShow = emojiPanel.hidden;
          closePanels();
          emojiPanel.hidden = !willShow;
        });
        emojiPanel.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-emoji]');
          if (!btn || !input) return;
          const emoji = btn.dataset.emoji;
          const start = input.selectionStart ?? input.value.length;
          const end = input.selectionEnd ?? input.value.length;
          input.value = input.value.slice(0, start) + emoji + input.value.slice(end);
          input.focus();
          const pos = start + emoji.length;
          try { input.setSelectionRange(pos, pos); } catch (_) {}
          autoResize();
        });
      }

      function autoResize() {
        if (!input) return;
        input.style.height = 'auto';
        input.style.height = Math.min(120, Math.max(24, input.scrollHeight)) + 'px';
      }

      if (input) {
        input.addEventListener('input', autoResize);
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
            e.preventDefault();
            if (form) form.requestSubmit();
          }
        });
        input.addEventListener('focus', closePanels);
      }

      if (form) {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const text = input.value.trim();
          if (!text) { input.focus(); return; }
          if (sendBtn.dataset.busy === '1') return;
          sendBtn.dataset.busy = '1';
          sendBtn.disabled = true;
          try {
            const res = await api(`/api/conversations/${encodeURIComponent(convId)}/messages`, {
              method: 'POST',
              body: { text },
            });
            appendMessage(res.message, true);
            input.value = '';
            autoResize();
            input.focus();
            markActiveRead();
          } catch (err) {
            toast(err.message, 'error');
          } finally {
            sendBtn.disabled = false;
            sendBtn.dataset.busy = '';
          }
        });
      }

      let readTimer = null;
      function markActiveRead() {
        if (readTimer) return;
        readTimer = setTimeout(async () => {
          readTimer = null;
          try {
            await api(`/api/conversations/${encodeURIComponent(convId)}/read`, { method: 'POST' });
            await ctx.refreshConversations();
            await reloadList();
          } catch (_) {}
        }, 400);
      }

      // 群信息 / 退出群聊
      const groupInfoBtn = page.querySelector('#btn-group-info');
      if (groupInfoBtn && conv) {
        groupInfoBtn.addEventListener('click', async () => {
          try {
            await ctx.refreshConversations();
            const fresh = (ctx.state.conversations || []).find((c) => c.id === convId);
            if (fresh) {
              conv.members = fresh.members;
              conv.memberCount = fresh.memberCount;
              conv.ownerId = fresh.ownerId;
            }
          } catch (_) { /* 使用已缓存数据 */ }
          openModal(`
            <div class="modal-head">
              <h3>${icon('users')} 群成员（${conv.memberCount}）</h3>
              <button class="icon-btn" data-close aria-label="关闭">${icon('close')}</button>
            </div>
            <div class="modal-body">
              <div class="group-info-name">${escapeHtml(conv.name)}</div>
              <div class="group-members">
                ${conv.members.map((u) => `<div class="group-member-item">
                  ${avatarHtml(u, 'sm')}
                  <span class="group-member-name">${escapeHtml(u.nickname)}</span>
                  ${u.id === conv.ownerId ? '<span class="owner-tag">群主</span>' : ''}
                  ${u.id === meId ? '<span class="me-tag">我</span>' : ''}
                </div>`).join('')}
              </div>
            </div>
          `, { className: 'modal-sm' });
        });
      }

      const leaveBtn = page.querySelector('#btn-leave-group');
      if (leaveBtn && conv) {
        leaveBtn.addEventListener('click', async () => {
          const ok = await confirmDialog({
            title: '退出群聊',
            text: `确定要退出群聊「${conv.name}」吗？退出后将不再接收该群消息。`,
            confirmText: '退出群聊',
            danger: true,
          });
          if (!ok) return;
          try {
            await api(`/api/conversations/${encodeURIComponent(convId)}/leave`, { method: 'POST' });
            toast('已退出群聊', 'success');
            await ctx.refreshConversations();
            ctx.navigate('#/chats');
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      }
    },
  };
}
