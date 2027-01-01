// 联机房间的「成员 + 聊天 + 加好友」面板
// 挂在房间壳（room-shell）下面，所有联机桌游共用：
//  - 成员：来自房间连接的心跳 peers，点「主页」跳到 #/user/<id>，点「加好友」直接发好友申请
//  - 聊天：独立广播频道 cc_chat:<房间码>，不占游戏消息通道，任何游戏里都能说话
import { icon, escapeHtml, avatarHtml, toast } from '../ui.js';
import { api } from '../api.js';
import { openBroadcastChannel } from './room.js';

const MAX_CHAT = 60;

// 对局进行中常用的快捷语（点一下就发，不用打字）
const QUICK_WORDS = ['快点啦', '好牌！', '厉害了', '让让我', '这把稳了', '再来一局'];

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

  // 对局进行中的浮动聊天入口：房间面板在页面顶部，一旦开局（尤其手机窄屏 / 全屏玩）
  // 就滚出视野，所以额外挂一个固定在右下角的「房间聊天」气泡，任何时候都能发言。
  const floatWrap = document.createElement('div');
  floatWrap.className = 'rs-fab-wrap';
  floatWrap.id = 'rs-fab-wrap';
  floatWrap.innerHTML = `
    <div class="rs-pop" id="rs-pop" hidden>
      <div class="rs-pop-head">
        <b>${icon('chat')}<span>房间聊天</span><em>${escapeHtml(code)}</em></b>
        <button class="rs-pop-close" id="rs-pop-close" type="button" aria-label="收起聊天">${icon('close')}</button>
      </div>
      <div class="rs-pop-msgs" id="rs-pop-msgs"><p class="rs-empty">对局中也能聊，房里的人都看得到。</p></div>
      <div class="rs-quick" id="rs-quick">
        ${QUICK_WORDS.map((w) => `<button type="button" class="rs-quick-btn" data-quick="${escapeHtml(w)}">${escapeHtml(w)}</button>`).join('')}
      </div>
      <form class="rs-form rs-pop-form" id="rs-pop-form">
        <input id="rs-pop-input" maxlength="120" autocomplete="off" enterkeyhint="send" placeholder="发言…（Enter 发送）" aria-label="房间聊天输入框" />
        <button class="btn btn-primary btn-sm" id="rs-pop-send" type="submit" aria-label="发送">${icon('send')}</button>
      </form>
    </div>
    <button class="rs-fab" id="rs-fab" type="button" aria-label="打开房间聊天">
      ${icon('chat')}<em class="rs-unread" id="rs-fab-unread" hidden>0</em>
    </button>`;
  document.body.appendChild(floatWrap);
  const fab = {
    wrap: floatWrap,
    pop: floatWrap.querySelector('#rs-pop'),
    close: floatWrap.querySelector('#rs-pop-close'),
    msgs: floatWrap.querySelector('#rs-pop-msgs'),
    quick: floatWrap.querySelector('#rs-quick'),
    form: floatWrap.querySelector('#rs-pop-form'),
    input: floatWrap.querySelector('#rs-pop-input'),
    btn: floatWrap.querySelector('#rs-fab'),
    unread: floatWrap.querySelector('#rs-fab-unread'),
  };
  // 游戏里的牌桌有自己的指针/键盘监听（拖选牌、数字选牌、空格出牌），
  // 聊天窗口的点击和输入不能漏到牌桌上去。
  ['pointerdown', 'mousedown', 'touchstart'].forEach((ev) => {
    floatWrap.addEventListener(ev, (e) => e.stopPropagation());
  });
  ['keydown', 'keyup', 'keypress'].forEach((ev) => {
    floatWrap.addEventListener(ev, (e) => e.stopPropagation());
  });

  let destroyed = false;
  let unread = 0;
  let opened = false;
  let popOpen = false;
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
    const paint = (box, hint) => {
      if (!box) return;
      if (!msgs.length) {
        box.innerHTML = `<p class="rs-empty">${hint}</p>`;
        return;
      }
      const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
      box.innerHTML = msgs.map((m) => {
        const mine = m.uid === me.uid;
        return `<div class="rs-msg${mine ? ' is-me' : ''}">
        ${mine ? '' : avatarHtml({ nickname: m.name, color: m.color, avatar: m.avatar }, 'xs')}
        <div class="rs-bubble">
          <div class="rs-meta"><b style="color:${mine ? '' : 'var(--text)'}">${mine ? '我' : escapeHtml(m.name)}</b><time>${clockText(m.ts)}</time></div>
          <div class="rs-text">${escapeHtml(m.text)}</div>
        </div>
      </div>`;
      }).join('');
      if (nearBottom || opened || popOpen) box.scrollTop = box.scrollHeight;
    };
    paint(el.msgs, '房间里的人都能看到这里的消息，打个招呼吧。');
    paint(fab.msgs, '对局中也能聊，房里的人都看得到。');
  }

  function pushMessage(msg) {
    if (!msg.text) return;
    msgs.push(msg);
    if (msgs.length > MAX_CHAT) msgs.splice(0, msgs.length - MAX_CHAT);
    renderMessages();
    if (opened || popOpen) return;
    unread += 1;
    if (el.unread) {
      el.unread.hidden = false;
      el.unread.textContent = String(Math.min(99, unread));
    }
    el.toggle?.classList.add('has-unread');
    if (fab.unread) {
      fab.unread.hidden = false;
      fab.unread.textContent = String(Math.min(99, unread));
    }
    // 气泡抖一下 + 浮出最后一条内容，玩到一半也能瞥见队友说了什么
    if (fab.btn) {
      fab.btn.classList.add('is-ping');
      setTimeout(() => fab.btn?.classList.remove('is-ping'), 900);
    }
    if (!popOpen) {
      let tip = fab.wrap.querySelector('.rs-fab-tip');
      if (!tip) {
        tip = document.createElement('div');
        tip.className = 'rs-fab-tip';
        fab.wrap.appendChild(tip);
      }
      const mine = msg.uid === me.uid;
      tip.textContent = `${mine ? '我' : msg.name}：${msg.text}`.slice(0, 48);
      tip.classList.add('is-show');
      clearTimeout(pushMessage._tipTimer);
      pushMessage._tipTimer = setTimeout(() => tip.classList.remove('is-show'), 2600);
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

  const clearUnread = () => {
    unread = 0;
    if (el.unread) {
      el.unread.hidden = true;
      el.unread.textContent = '0';
    }
    if (fab.unread) {
      fab.unread.hidden = true;
      fab.unread.textContent = '0';
    }
    el.toggle?.classList.remove('has-unread');
  };

  el.toggle?.addEventListener('click', () => {
    opened = !opened;
    if (el.chat) el.chat.hidden = !opened;
    if (el.label) el.label.textContent = opened ? '收起聊天' : '房间聊天';
    el.toggle.classList.toggle('is-open', opened);
    if (opened) {
      clearUnread();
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

  // 气泡可拖动：牌桌按钮多（出牌 / 提示 / 不要），挡住就随手拖开，位置记住。
  // 位置用「距右 / 距下」锚定：面板始终向左上展开，不会撑出右边框。
  const POS_KEY = `cc_chat_fab:${code}`;
  let suppressClick = false;
  let dragState = null;
  const applyPos = (rightPx, bottomPx) => {
    fab.wrap.style.right = `${Math.round(rightPx)}px`;
    fab.wrap.style.bottom = `${Math.round(bottomPx)}px`;
    fab.wrap.style.left = 'auto';
    fab.wrap.style.top = 'auto';
  };
  try {
    const saved = sessionStorage.getItem(POS_KEY);
    if (saved) {
      const pos = JSON.parse(saved);
      if (pos && Number.isFinite(pos.r) && Number.isFinite(pos.b)) applyPos(pos.r, pos.b);
    }
  } catch (_) { /* ignore */ }

  function onFabDown(ev) {
    if (ev.button !== undefined && ev.button !== 0) return;
    const rect = fab.wrap.getBoundingClientRect();
    dragState = {
      x0: ev.clientX,
      y0: ev.clientY,
      right: window.innerWidth - rect.right,
      bottom: window.innerHeight - rect.bottom,
      moved: false,
    };
    suppressClick = false;
  }
  function onWinMove(ev) {
    if (!dragState) return;
    const dx = ev.clientX - dragState.x0;
    const dy = ev.clientY - dragState.y0;
    if (!dragState.moved && Math.abs(dx) + Math.abs(dy) < 7) return;
    dragState.moved = true;
    const rect = fab.wrap.getBoundingClientRect();
    const maxRight = Math.max(6, window.innerWidth - rect.width - 6);
    const maxBottom = Math.max(6, window.innerHeight - rect.height - 6);
    applyPos(
      Math.min(maxRight, Math.max(6, dragState.right - dx)),
      Math.min(maxBottom, Math.max(6, dragState.bottom - dy)),
    );
  }
  function onWinUp() {
    if (!dragState) return;
    if (dragState.moved) {
      suppressClick = true;
      const rect = fab.wrap.getBoundingClientRect();
      try {
        sessionStorage.setItem(POS_KEY, JSON.stringify({
          r: window.innerWidth - rect.right,
          b: window.innerHeight - rect.bottom,
        }));
      } catch (_) { /* ignore */ }
    }
    dragState = null;
  }
  fab.btn?.addEventListener('pointerdown', onFabDown);
  window.addEventListener('pointermove', onWinMove);
  window.addEventListener('pointerup', onWinUp);
  window.addEventListener('pointercancel', onWinUp);
  const onWinResize = () => { if (popOpen) placePop(); };
  window.addEventListener('resize', onWinResize);

  // ---- 浮动聊天（对局进行中也随时能发言）----
  // 面板脱离气泡布局、按视口摆位：无论气泡被拖到哪里，面板都整块留在屏幕内
  function placePop() {
    if (!popOpen || !fab.pop || !fab.btn) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const fr = fab.btn.getBoundingClientRect();
    const pw = Math.min(324, vw - 24);
    const ph = Math.min(Math.round(vh * 0.62), 460);
    let left = Math.min(Math.max(8, fr.right - pw), Math.max(8, vw - pw - 8));
    let top = fr.top - ph - 10;
    if (top < 8) top = Math.min(fr.bottom + 10, Math.max(8, vh - ph - 8));
    fab.pop.style.left = `${Math.round(left)}px`;
    fab.pop.style.top = `${Math.round(Math.max(8, top))}px`;
    fab.pop.style.width = `${Math.round(pw)}px`;
    fab.pop.style.maxHeight = `${ph}px`;
  }

  function setPop(open) {
    popOpen = !!open;
    if (!fab.pop) return;
    fab.pop.hidden = !popOpen;
    fab.btn?.classList.toggle('is-open', popOpen);
    fab.wrap.classList.toggle('is-open', popOpen);
    if (popOpen) {
      clearUnread();
      renderMessages();
      placePop();
      setTimeout(() => fab.input?.focus(), 40);
    }
  }

  fab.btn?.addEventListener('click', () => {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    setPop(!popOpen);
  });
  fab.close?.addEventListener('click', () => setPop(false));

  fab.quick?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-quick]');
    if (!btn) return;
    send(btn.dataset.quick || '');
    btn.classList.add('is-sent');
    setTimeout(() => btn.classList.remove('is-sent'), 500);
  });

  fab.form?.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (send(fab.input?.value) && fab.input) fab.input.value = '';
  });

  // 打字时的 Esc 收起聊天，别顺手退出房间
  fab.input?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      setPop(false);
    }
  });

  updateMembers();
  renderMessages();

  return {
    updateMembers,
    send,
    openChat() { setPop(true); },
    destroy() {
      destroyed = true;
      try { channel.close(); } catch (_) { /* ignore */ }
      clearTimeout(pushMessage._tipTimer);
      window.removeEventListener('pointermove', onWinMove);
      window.removeEventListener('pointerup', onWinUp);
      window.removeEventListener('pointercancel', onWinUp);
      window.removeEventListener('resize', onWinResize);
      try { floatWrap.remove(); } catch (_) { /* ignore */ }
      host.innerHTML = '';
    },
  };
}
