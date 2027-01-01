// 联机房间的「成员 + 聊天 + 加好友」面板
// 挂在房间壳（room-shell）下面，所有联机桌游共用：
//  - 成员：来自房间连接的心跳 peers，点「主页」跳到 #/user/<id>，点「加好友」直接发好友申请
//  - 聊天：独立广播频道 cc_chat:<房间码>，不占游戏消息通道，任何游戏里都能说话
import { icon, escapeHtml, avatarHtml, toast } from '../ui.js';
import { api } from '../api.js';
import { openBroadcastChannel } from './room.js';

const MAX_CHAT = 60;

// uid 形如 u:<userId>（云端房间）或 u:<id>:<tabId>（本机联机），只有云端那条能反查到真实用户
function userIdFromUid(uid) {
  const m = /^u:([^:]+)$/.exec(String(uid || ''));
  return m ? m[1] : '';
}

function clockText(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function mountRoomSocial(opts) {
  const {
    root, code, gameId, profile = {}, getPeers = null,
  } = opts;
  const host = root.querySelector('#room-social');
  if (!host) return { destroy() {}, updateMembers() {} };

  host.innerHTML = `<div class="room-social card" data-rs="v2">
    <div class="room-social-head">
      <span class="rs-title">${icon('users')}<span>房间成员</span><b id="rs-count">1</b><span>人</span><em class="rs-live" id="rs-live">连接中…</em></span>
      <button class="btn btn-ghost btn-sm rs-chat-toggle" id="rs-chat-toggle" type="button">
        ${icon('chat')}<span id="rs-chat-label">房间聊天</span><em class="rs-unread" id="rs-unread" hidden>0</em>
      </button>
    </div>
    <div class="rs-members" id="rs-members"></div>
    <div class="rs-chat" id="rs-chat" hidden>
      <div class="rs-msgs" id="rs-msgs"><p class="rs-empty">房间里的人都能看到这里的消息，打个招呼吧。</p></div>
      <form class="rs-form" id="rs-form">
        <input id="rs-input" maxlength="120" autocomplete="off" placeholder="在房间里说点什么…" aria-label="房间聊天输入框" />
        <button class="btn btn-primary btn-sm" id="rs-send" type="submit">${icon('send')}<span>发送</span></button>
      </form>
    </div>
  </div>`;

  const el = {
    count: host.querySelector('#rs-count'),
    live: host.querySelector('#rs-live'),
    members: host.querySelector('#rs-members'),
    toggle: host.querySelector('#rs-chat-toggle'),
    label: host.querySelector('#rs-chat-label'),
    unread: host.querySelector('#rs-unread'),
    chat: host.querySelector('#rs-chat'),
    msgs: host.querySelector('#rs-msgs'),
    form: host.querySelector('#rs-form'),
    input: host.querySelector('#rs-input'),
  };

  let destroyed = false;
  let unread = 0;
  let opened = false;
  const msgs = [];

  const me = {
    uid: String(profile.uid || ''),
    name: String(profile.name || '玩家'),
    color: Number.isInteger(profile.color) ? profile.color : 0,
    avatar: String(profile.avatar || ''),
    userId: String(profile.userId || ''),
  };

  const channel = openBroadcastChannel({
    topic: `cc_chat:${code}`,
    event: 'cc_chat',
    profile: { uid: me.uid, name: me.name, color: me.color },
    onMessage: (data) => {
      if (destroyed || !data || data.kind !== 'chat') return;
      if (data.uid === me.uid) return;
      pushMessage({
        uid: String(data.uid || ''),
        name: String(data.name || '玩家').slice(0, 12),
        color: Number.isInteger(data.color) ? data.color : 0,
        avatar: String(data.avatar || ''),
        userId: String(data.userId || ''),
        text: String(data.text || '').slice(0, 120),
        ts: Number(data.ts) || Date.now(),
      });
    },
    onStatus: (status) => {
      if (destroyed || !el.live) return;
      if (status === 'live') {
        el.live.textContent = '云端实时';
        el.live.className = 'rs-live is-cloud';
      } else if (status === 'local') {
        el.live.textContent = '本机同步';
        el.live.className = 'rs-live is-local';
      } else {
        el.live.textContent = status === 'reconnecting' ? '重连中…' : '连接中…';
        el.live.className = 'rs-live';
      }
    },
  });

  function renderMessages() {
    if (!el.msgs) return;
    if (!msgs.length) {
      el.msgs.innerHTML = '<p class="rs-empty">房间里的人都能看到这里的消息，打个招呼吧。</p>';
      return;
    }
    const nearBottom = el.msgs.scrollHeight - el.msgs.scrollTop - el.msgs.clientHeight < 60;
    el.msgs.innerHTML = msgs.map((m) => {
      const mine = m.uid === me.uid;
      return `<div class="rs-msg${mine ? ' is-me' : ''}">
        ${mine ? '' : avatarHtml({ nickname: m.name, color: m.color, avatar: m.avatar }, 'xs')}
        <div class="rs-bubble">
          <div class="rs-meta"><b style="color:${mine ? '' : 'var(--text)'}">${mine ? '我' : escapeHtml(m.name)}</b><time>${clockText(m.ts)}</time></div>
          <div class="rs-text">${escapeHtml(m.text)}</div>
        </div>
      </div>`;
    }).join('');
    if (nearBottom || opened) el.msgs.scrollTop = el.msgs.scrollHeight;
  }

  function pushMessage(msg) {
    if (!msg.text) return;
    msgs.push(msg);
    if (msgs.length > MAX_CHAT) msgs.splice(0, msgs.length - MAX_CHAT);
    renderMessages();
    if (!opened) {
      unread += 1;
      if (el.unread) {
        el.unread.hidden = false;
        el.unread.textContent = String(Math.min(99, unread));
      }
      el.toggle?.classList.add('has-unread');
    }
  }

  function send(text) {
    const value = String(text || '').trim();
    if (!value) return false;
    const payload = {
      kind: 'chat',
      uid: me.uid,
      name: me.name,
      color: me.color,
      avatar: me.avatar,
      userId: me.userId,
      text: value.slice(0, 120),
      ts: Date.now(),
    };
    try { channel.send(payload); } catch (err) { console.error('[chat]', err); }
    pushMessage({ ...payload, uid: me.uid });
    return true;
  }

  function memberHtml(peer) {
    const uid = String(peer.uid || '');
    const isMe = peer.isMe || uid === me.uid;
    const userId = peer.userId || userIdFromUid(uid);
    const badge = peer.isHost ? '<em class="rs-badge">房主</em>' : '';
    const actions = (isMe || !userId)
      ? (isMe ? '<span class="rs-self">我</span>' : '<span class="rs-self">未登录账号</span>')
      : `<span class="rs-actions">
          <button class="rs-link" data-profile="${escapeHtml(userId)}" type="button">${icon('user')}<span>主页</span></button>
          <button class="rs-link" data-friend="${escapeHtml(userId)}" data-name="${escapeHtml(peer.name || '')}" type="button">${icon('plus')}<span>加好友</span></button>
        </span>`;
    return `<div class="rs-member${isMe ? ' is-me' : ''}">
      ${avatarHtml({ nickname: peer.name || '玩家', color: Number.isInteger(peer.color) ? peer.color : 0, avatar: peer.avatar || '' }, 'sm')}
      <div class="rs-member-info">
        <b>${escapeHtml(peer.name || '玩家')}${badge}</b>
        <small>${isMe ? '这是你' : (peer.isHost ? '房主 · 掉线即解散' : '房间成员')}</small>
      </div>
      ${actions}
    </div>`;
  }

  function updateMembers() {
    if (destroyed || !el.members) return;
    let list = [];
    try {
      list = typeof getPeers === 'function' ? (getPeers() || []) : [];
    } catch (err) {
      console.error('[social]', err);
    }
    if (!Array.isArray(list) || !list.length) list = [{ uid: me.uid, name: me.name, color: me.color, avatar: me.avatar, isMe: true }];
    if (el.count) el.count.textContent = String(list.length);
    el.members.innerHTML = list.map(memberHtml).join('');
  }

  async function addFriend(userId, name) {
    if (!userId) return;
    try {
      const res = await api('/api/friends/requests', { method: 'POST', body: { userId, message: '' } });
      if (res && res.autoAccepted) toast(`${name || '对方'}也在找你，你们已成为好友！`, 'success', 2600);
      else toast(`已向${name || '对方'}发送好友申请`, 'success', 2400);
    } catch (err) {
      toast(err.message || '加好友失败，请稍后再试', 'error', 2600);
    }
  }

  el.members?.addEventListener('click', (ev) => {
    const profileBtn = ev.target.closest('[data-profile]');
    if (profileBtn) {
      const id = profileBtn.dataset.profile;
      if (id) location.hash = `#/user/${encodeURIComponent(id)}`;
      return;
    }
    const friendBtn = ev.target.closest('[data-friend]');
    if (friendBtn) {
      addFriend(friendBtn.dataset.friend, friendBtn.dataset.name);
    }
  });

  el.toggle?.addEventListener('click', () => {
    opened = !opened;
    if (el.chat) el.chat.hidden = !opened;
    if (el.label) el.label.textContent = opened ? '收起聊天' : '房间聊天';
    el.toggle.classList.toggle('is-open', opened);
    if (opened) {
      unread = 0;
      if (el.unread) {
        el.unread.hidden = true;
        el.unread.textContent = '0';
      }
      el.toggle.classList.remove('has-unread');
      renderMessages();
      setTimeout(() => el.input?.focus(), 30);
    }
  });

  el.form?.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (send(el.input?.value)) {
      if (el.input) el.input.value = '';
    }
  });

  updateMembers();
  renderMessages();

  return {
    updateMembers,
    send,
    destroy() {
      destroyed = true;
      try { channel.close(); } catch (_) { /* ignore */ }
      host.innerHTML = '';
    },
  };
}
