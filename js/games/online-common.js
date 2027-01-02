// 联机桌游公共外壳：模式页内的房间入口、房间壳生命周期、通用玩家展示

import { icon, escapeHtml, toast, avatarHtml } from '../ui.js';
import { gamesTop } from './common.js';
import {
  generateRoomCode, normalizeRoomCode, isValidRoomCode, hasCloudRooms,
  meProfile, roomEntryHtml, bindRoomEntry, roomShellHtml, bindRoomShell,
  setRoomStatus, createRoomLink,
} from './room.js';
import { startRoomAdvertiser } from './lobby.js';
import { notifyRoomFull, resetRoomFull } from './room-keeper.js';
import { mountRoomSocial } from './room-social.js?v=6';

export function onlinePageHtml(title, subtitle, tag = '联机') {
  return `<div class="games-page online-page">
    ${gamesTop(title, subtitle, tag)}
    <div class="room-root" id="room-root"></div>
  </div>`;
}

export function seatChipHtml(occ, opts = {}) {
  const {
    active = false, isMe = false, extra = '', sub = '', compact = false, badge = '',
  } = opts;
  if (!occ || occ.type === 'empty') {
    return `<div class="room-seat is-empty${compact ? ' compact' : ''}">
      <span class="room-seat-avatar empty">+</span>
      <div class="room-seat-info"><b>空位</b><small>等待加入</small></div>
    </div>`;
  }
  const isBot = occ.type === 'bot';
  const isTest = occ.type === 'test';
  const user = { nickname: occ.name, color: Number.isInteger(occ.color) ? occ.color : 0, avatar: occ.avatar || '' };
  const badgeHtml = badge || (isBot ? 'AI 人机' : (isTest ? '测试席' : ''));
  const cls = ['room-seat', isBot ? 'is-bot' : (isTest ? 'is-test' : 'is-human'), active ? 'is-active' : '', isMe ? 'is-me' : '', compact ? 'compact' : ''].filter(Boolean).join(' ');
  return `<div class="${cls}">
    ${avatarHtml(user, compact ? 'sm' : 'md', isBot ? 'bot' : '')}
    <div class="room-seat-info">
      <b>${escapeHtml(occ.name)}${isMe ? ' <em class="room-me-tag">我</em>' : ''}</b>
      <small>${badgeHtml ? `<span class="room-seat-badge">${escapeHtml(badgeHtml)}</span>` : ''}${sub ? escapeHtml(sub) : ''}</small>
    </div>
    ${extra}
  </div>`;
}

export function peerChipHtml(peer, opts = {}) {
  const occ = { type: 'human', uid: peer.uid, name: peer.name, color: peer.color, avatar: peer.avatar || '' };
  return seatChipHtml(occ, opts);
}

// 统一的「人数」文案：真人 h / 容量 N 人（有 AI 时额外标注）
export function seatSummaryText(seats, capacity) {
  const list = Array.isArray(seats) ? seats : [];
  const humans = list.filter((s) => s.type === 'human').length;
  const bots = list.filter((s) => s.type === 'bot').length;
  const cap = Number(capacity) || list.length;
  return `真人 ${humans} / ${cap} 人${bots ? ` · AI 补位 ${bots}` : ''}`;
}

/**
 * 创建联机房间控制器：管理入口页 / 房间壳 / 连接生命周期。
 */
export function setupOnlineRoom(cfg) {
  const {
    root, gameId, initialCode = '', capacity = 2,
    entry, advertise,
    onConnection, onMessage, onPeers, onStatus, onHostLeft, onPeerLeave, onClosed,
  } = cfg;
  const roomRoot = root.querySelector('#room-root');
  const conn = {
    code: '', role: '', isHost: false, profile: meProfile(),
    link: null, mode: hasCloudRooms() ? 'cloud' : 'local', refs: null, active: false,
    peers: [], capacity, createdAt: 0, adv: null, roomSize: 0, roomMode: '',
    social: null,
  };
  let destroyed = false;
  let fullNotified = false;

  // 大厅展示快照：默认按在线 peers 算人数，各游戏可用 advertise 覆盖口径
  // （例如聚会游戏把「测试席位」也算进人数，满人房在大厅就显示满员）
  function buildAdvertiseSnapshot() {
    const base = {
      humans: conn.peers.length || 1,
      capacity: conn.capacity,
      mode: conn.mode,
      createdAt: conn.createdAt,
      players: conn.peers.map((p) => ({ uid: p.uid, name: p.name })).slice(0, 12),
    };
    if (typeof advertise === 'function') {
      try {
        const over = advertise(conn);
        if (over && typeof over === 'object') return { ...base, ...over };
      } catch (err) { console.error('[online] advertise', err); }
    }
    return base;
  }

  // 房间满员时给房主弹窗；房主此刻可能正在站内别的页面（房间在后台托管），所以弹窗挂在 body 上
  function checkRoomFull(snap) {
    if (!conn.isHost || !conn.active) return;
    const capacity = Number(conn.capacity) || 0;
    if (!capacity) return;
    const humans = Number(snap && snap.humans) || 0;
    if (humans >= capacity) {
      if (fullNotified) return;
      fullNotified = true;
      notifyRoomFull({
        gameId,
        code: conn.code,
        title: (entry && entry.title) || '',
        capacity,
        humans,
        parked: !document.body.contains(root),
      });
    } else if (fullNotified) {
      fullNotified = false;
      resetRoomFull(conn.code);
    }
  }

  // 房间内的成员 / 聊天 / 加好友面板（所有联机游戏共用）
  function stopSocial() {
    if (!conn.social) return;
    try { conn.social.destroy(); } catch (err) { console.error('[online]', err); }
    conn.social = null;
  }

  // 房主把房间挂到「在线房间大厅」；离开 / 掉线后停止广播，房间随之解散
  function stopAdvertiser() {
    if (!conn.adv) return;
    try { conn.adv.close(); } catch (err) { console.error('[online]', err); }
    conn.adv = null;
  }

  function showEntry() {
    if (destroyed || !roomRoot) return;
    stopAdvertiser();
    stopSocial();
    conn.active = false;
    if (conn.link) {
      try { conn.link.close(false); } catch (_) { /* ignore */ }
      conn.link = null;
    }
    conn.code = '';
    conn.role = '';
    conn.isHost = false;
    conn.refs = null;
    conn.peers = [];
    conn.createdAt = 0;
    conn.roomSize = 0;
    conn.roomMode = '';
    conn.capacity = capacity;
    roomRoot.innerHTML = roomEntryHtml({
      title: entry.title,
      subtitle: entry.subtitle,
      tag: entry.tag,
      allowBots: entry.allowBots !== false,
      party: !!entry.party,
      sizeRange: entry.sizeRange || null,
      modes: entry.modes || null,
    });
    bindRoomEntry(roomRoot, {
      onCreate: (size, mode) => startRoom(generateRoomCode(), 'host', size, mode),
      onJoin: (code) => startRoom(code, 'guest'),
      initialCode: entry.initialCode || '',
      sizeRange: entry.sizeRange || null,
      modes: entry.modes || null,
    });
    if (typeof entry.onMounted === 'function') entry.onMounted(roomRoot);
  }

  function startRoom(rawCode, role, roomSize = 0, roomMode = '') {
    if (destroyed || !roomRoot) return;
    const code = normalizeRoomCode(rawCode);
    if (!isValidRoomCode(code)) {
      toast('请输入 6 位房间码', 'error', 1800);
      return;
    }
    if (conn.link) {
      try { conn.link.close(false); } catch (_) { /* ignore */ }
      conn.link = null;
    }
    stopAdvertiser();
    conn.active = true;
    conn.code = code;
    conn.role = role === 'host' ? 'host' : 'guest';
    conn.isHost = conn.role === 'host';
    conn.roomSize = conn.isHost && roomSize ? Number(roomSize) : (conn.roomSize || 0);
    conn.roomMode = conn.isHost && roomMode ? String(roomMode) : (conn.roomMode || '');
    if (conn.isHost && conn.roomSize) conn.capacity = conn.roomSize;
    conn.createdAt = Date.now();
    conn.peers = [];
    fullNotified = false;
    resetRoomFull();
    roomRoot.innerHTML = roomShellHtml({ code });
    conn.refs = bindRoomShell(root, {
      code, gameId,
      onLeave: () => {
        const wasHost = conn.isHost;
        if (conn.link) {
          try { conn.link.close(true); } catch (_) { /* ignore */ }
          conn.link = null;
        }
        conn.active = false;
        showEntry();
        if (typeof onClosed === 'function') {
          try { onClosed({ wasHost }); } catch (err) { console.error('[online]', err); }
        }
      },
    });
    setRoomStatus(conn.refs, 'connecting', conn.mode);
    // 注意：createRoomLink 会在构造过程中同步回调 onStatus，
    // 所以 link 必须先声明（用 let 置 null），否则回调里访问 link 会撞上 TDZ。
    let link = null;
    link = createRoomLink({
      gameId, code, role: conn.role, profile: conn.profile,
      onMessage: (msg) => {
        if (destroyed || conn.link !== link) return;
        if (typeof onMessage === 'function') {
          try { onMessage(msg, conn); } catch (err) { console.error('[online]', err); }
        }
      },
      onPeers: (peers) => {
        if (destroyed || conn.link !== link) return;
        conn.peers = Array.isArray(peers) ? peers : [];
        if (conn.adv) conn.adv.update();
        if (conn.social) conn.social.updateMembers();
        try { checkRoomFull(buildAdvertiseSnapshot()); } catch (err) { console.error('[online] full', err); }
        if (typeof onPeers === 'function') {
          try { onPeers(peers, conn); } catch (err) { console.error('[online]', err); }
        }
      },
      onStatus: (status) => {
        if (destroyed || conn.link !== link) return;
        setRoomStatus(conn.refs, status, conn.mode);
        if (typeof onStatus === 'function') {
          try { onStatus(status, conn); } catch (err) { console.error('[online]', err); }
        }
      },
      onHostLeft: (peer) => {
        if (destroyed || conn.link !== link) return;
        if (typeof onHostLeft === 'function') {
          try { onHostLeft(peer, conn); } catch (err) { console.error('[online]', err); }
        }
      },
      onPeerLeave: (peer) => {
        if (destroyed || conn.link !== link) return;
        if (typeof onPeerLeave === 'function') {
          try { onPeerLeave(peer, conn); } catch (err) { console.error('[online]', err); }
        }
      },
    });
    conn.link = link;
    conn.mode = link.mode;
    // 房间社交面板：成员（可看主页 / 加好友）+ 独立频道的房间聊天
    try {
      conn.social = mountRoomSocial({
        root, code, gameId, profile: conn.profile, getPeers: () => conn.peers,
      });
    } catch (err) {
      console.error('[online] social', err);
      conn.social = null;
    }
    // 房主把房间挂到大厅（只有房主广播，其他人是观众）
    if (conn.isHost) {
      conn.adv = startRoomAdvertiser({
        gameId,
        code,
        host: conn.profile,
        getSnapshot: () => {
          const snap = buildAdvertiseSnapshot();
          checkRoomFull(snap);
          return snap;
        },
      });
    }
    if (typeof onConnection === 'function') {
      try { onConnection(conn); } catch (err) { console.error('[online]', err); }
    }
  }

  function mount() {
    if (!roomRoot) return;
    const initial = normalizeRoomCode(initialCode);
    if (initial && isValidRoomCode(initial)) {
      conn.profile = meProfile();
      startRoom(initial, 'guest');
    } else {
      showEntry();
    }
  }

  return {
    conn,
    mount,
    showEntry,
    startRoom,
    bodyEl() { return root.querySelector('#room-body'); },
    setBody(html) {
      const body = root.querySelector('#room-body');
      if (body) body.innerHTML = html;
      return body;
    },
    close() {
      destroyed = true;
      stopAdvertiser();
      stopSocial();
      conn.active = false;
      if (conn.link) {
        try { conn.link.close(true); } catch (_) { /* ignore */ }
        conn.link = null;
      }
    },
  };
}
