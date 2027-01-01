// 桌游联机房间基础设施：云端 Supabase Realtime 频道 + 本机 BroadcastChannel 回退

import { state as appState } from '../context.js';
import { CONFIG } from '../config.js';
import { icon, escapeHtml, toast } from '../ui.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_RE = /^[A-Z0-9]{6}$/;

// 读取 Supabase 云端配置（window.CAMPUS_CONFIG 优先，其次 config.js 的 CONFIG）。
// 未配置或本地开发时返回空值，房间自动退回同浏览器 BroadcastChannel 本机联机。
function runtimeOption(key) {
  try {
    if (typeof window !== 'undefined' && window.CAMPUS_CONFIG && typeof window.CAMPUS_CONFIG === 'object'
      && Object.prototype.hasOwnProperty.call(window.CAMPUS_CONFIG, key)) {
      return window.CAMPUS_CONFIG[key];
    }
  } catch (_) { /* ignore */ }
  return CONFIG[key];
}
function cloudConfig() {
  return {
    url: String(runtimeOption('supabaseUrl') || '').trim().replace(/\/+$/, ''),
    key: String(runtimeOption('publishableKey') || ''),
  };
}

export function hasCloudRooms() {
  const { url, key } = cloudConfig();
  return !!(url && key);
}

export function generateRoomCode() {
  let out = '';
  try {
    const arr = new Uint32Array(6);
    crypto.getRandomValues(arr);
    for (let i = 0; i < 6; i++) out += CODE_CHARS[arr[i] % CODE_CHARS.length];
  } catch (_) {
    for (let i = 0; i < 6; i++) out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return out;
}

export function normalizeRoomCode(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export function isValidRoomCode(code) {
  return CODE_RE.test(normalizeRoomCode(code));
}

function tabId() {
  try {
    let id = sessionStorage.getItem('cc_tab_uid');
    if (!id) {
      id = Math.random().toString(36).slice(2, 8);
      sessionStorage.setItem('cc_tab_uid', id);
    }
    return id;
  } catch (_) {
    return Math.random().toString(36).slice(2, 8);
  }
}

export function meProfile() {
  const u = appState.user || {};
  const base = String(u.id || u.qq || u.nickname || 'player');
  const uid = hasCloudRooms() ? `u:${base}` : `u:${base}:${tabId()}`;
  const name = Array.from(String(u.nickname || u.name || '玩家')).slice(0, 12).join('') || '玩家';
  const color = Number.isInteger(u.color) ? ((u.color % 8) + 8) % 8 : 0;
  // userId 用于房间里的「看主页 / 加好友」，未登录游客为空串
  const userId = u.id != null && String(u.id) !== '' ? String(u.id) : '';
  return { uid, name, color, avatar: String(u.avatar || ''), userId };
}

export function inviteUrl(gameId, code) {
  const base = `${location.origin}${location.pathname}`;
  return `${base}#/games/${gameId}?room=${encodeURIComponent(code)}`;
}

export async function copyText(text) {
  const s = String(text || '');
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(s);
      return true;
    }
  } catch (_) { /* fallback */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = s;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (_) {
    return false;
  }
}

// ---------------------------------------------------------------------------
// 传输层
// ---------------------------------------------------------------------------

function cloudSocketUrl() {
  const { url: base, key } = cloudConfig();
  const ws = base.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:').replace(/\/+$/, '');
  return `${ws}/realtime/v1/websocket?apikey=${encodeURIComponent(key)}&vsn=1.0.0`;
}

function createCloudTransport({ topic, eventName, profile, onMessage, onOpen, onStatus }) {
  let alive = true;
  let sock = null;
  let heartbeat = null;
  let retryTimer = null;
  let joinFallback = null;
  let ref = 0;
  let joined = false;
  let everOpened = false;
  let retryDelay = 900;
  const queue = [];

  const stopHeartbeat = () => {
    if (heartbeat) { clearInterval(heartbeat); heartbeat = null; }
    if (joinFallback) { clearTimeout(joinFallback); joinFallback = null; }
  };

  const sendRaw = (obj) => {
    try {
      if (sock && sock.readyState === 1) {
        ref += 1;
        sock.send(JSON.stringify({ ...obj, ref: String(ref) }));
      }
    } catch (_) { /* ignore */ }
  };

  const markJoined = (wasReconnect) => {
    if (joined) return;
    joined = true;
    retryDelay = 900;
    if (joinFallback) { clearTimeout(joinFallback); joinFallback = null; }
    if (typeof onStatus === 'function') onStatus('connected');
    if (typeof onOpen === 'function') onOpen(wasReconnect);
    while (queue.length) sendRaw(queue.shift());
  };

  const scheduleRetry = () => {
    if (!alive || retryTimer) return;
    if (typeof onStatus === 'function') onStatus('reconnecting');
    const delay = retryDelay;
    retryDelay = Math.min(5000, Math.round(retryDelay * 1.6));
    retryTimer = setTimeout(() => {
      retryTimer = null;
      connect();
    }, delay);
  };

  const connect = () => {
    if (!alive) return;
    if (typeof onStatus === 'function') onStatus(everOpened ? 'reconnecting' : 'connecting');
    let s;
    try {
      s = new WebSocket(cloudSocketUrl());
    } catch (_) {
      scheduleRetry();
      return;
    }
    sock = s;
    joined = false;
    const joinRef = String(++ref);

    s.addEventListener('open', () => {
      if (sock !== s) return;
      try {
        s.send(JSON.stringify({
          topic,
          event: 'phx_join',
          payload: { config: { broadcast: { self: false, ack: false }, presence: { key: profile.uid } } },
          ref: joinRef,
        }));
      } catch (_) { /* ignore */ }
      stopHeartbeat();
      heartbeat = setInterval(() => {
        try {
          if (sock === s && s.readyState === 1) {
            s.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++ref) }));
          }
        } catch (_) { /* ignore */ }
      }, 25000);
      joinFallback = setTimeout(() => {
        joinFallback = null;
        if (sock === s && !joined) {
          const wasReconnect = everOpened;
          everOpened = true;
          markJoined(wasReconnect);
        }
      }, 2200);
    });

    s.addEventListener('message', (ev) => {
      if (sock !== s) return;
      let msg;
      try { msg = JSON.parse(ev.data); } catch (_) { return; }
      if (!msg || !msg.event) return;
      if (msg.event === 'phx_reply' && String(msg.ref) === joinRef) {
        if (msg.payload && msg.payload.status === 'ok') {
          const wasReconnect = everOpened;
          everOpened = true;
          markJoined(wasReconnect);
        } else {
          try { s.close(); } catch (_) { /* ignore */ }
        }
        return;
      }
      if (msg.event === 'broadcast') {
        const data = msg.payload && msg.payload.payload;
        if (data && typeof data === 'object' && typeof onMessage === 'function') {
          try { onMessage(data); } catch (err) { console.error('[room]', err); }
        }
        return;
      }
      if (msg.event === 'phx_error' || msg.event === 'phx_close') {
        try { s.close(); } catch (_) { /* ignore */ }
      }
    });

    s.addEventListener('close', () => {
      if (sock !== s) return;
      sock = null;
      joined = false;
      stopHeartbeat();
      scheduleRetry();
    });

    s.addEventListener('error', () => {
      try { s.close(); } catch (_) { /* ignore */ }
    });
  };

  connect();

  return {
    mode: 'cloud',
    send(data) {
      if (!alive) return;
      const frame = { topic, event: 'broadcast', payload: { type: 'broadcast', event: eventName, payload: data } };
      if (joined && sock && sock.readyState === 1) sendRaw(frame);
      else {
        if (queue.length >= 40) queue.shift();
        queue.push(frame);
      }
    },
    close() {
      alive = false;
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      stopHeartbeat();
      if (sock) {
        try { sock.close(); } catch (_) { /* ignore */ }
        sock = null;
      }
    },
  };
}

function createLocalTransport({ name, onMessage, onOpen, onStatus }) {
  let alive = true;
  let bc = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      bc = new BroadcastChannel(name);
      bc.onmessage = (ev) => {
        if (!alive) return;
        const data = ev.data;
        if (data && typeof data === 'object' && typeof onMessage === 'function') {
          try { onMessage(data); } catch (err) { console.error('[room]', err); }
        }
      };
    } catch (_) { bc = null; }
  }
  if (typeof onStatus === 'function') onStatus('local');
  setTimeout(() => { if (alive && typeof onOpen === 'function') onOpen(false); }, 0);
  return {
    mode: 'local',
    send(data) {
      if (!alive || !bc) return;
      try { bc.postMessage(data); } catch (_) { /* ignore */ }
    },
    close() {
      alive = false;
      if (bc) { try { bc.close(); } catch (_) { /* ignore */ } bc = null; }
    },
  };
}

// ---------------------------------------------------------------------------
// 通用广播通道：给「在线房间大厅」这类不需要座位/心跳语义的场景用
// ---------------------------------------------------------------------------

/**
 * 打开一个纯广播通道（云端 Realtime 频道，连不上时自动退回本机 BroadcastChannel）。
 * 与 createRoomLink 的区别：不做成员心跳、不管座位，只负责「发得出去、收得到」。
 * @param {object} opts
 * @param {string} opts.topic 频道名，可不带 realtime: 前缀
 * @param {string} [opts.event] 事件名，默认 cc_lobby
 * @param {{uid:string,name?:string,color?:number}} [opts.profile]
 * @param {(data:object)=>void} [opts.onMessage]
 * @param {()=>void} [opts.onOpen]
 * @param {(s:'connecting'|'live'|'local'|'reconnecting')=>void} [opts.onStatus]
 */
export function openBroadcastChannel(opts) {
  const {
    topic, event = 'cc_lobby', profile = { uid: 'anon' },
    onMessage, onOpen, onStatus,
  } = opts;
  const fullTopic = String(topic || '').startsWith('realtime:') ? String(topic) : `realtime:${topic}`;
  let mode = hasCloudRooms() ? 'cloud' : 'local';
  let transport = null;
  let opened = false;
  let closed = false;
  let fallbackTimer = null;

  const report = (s) => {
    if (closed) return;
    if (typeof onStatus === 'function') {
      try { onStatus(s); } catch (err) { console.error('[channel]', err); }
    }
  };
  const emitOpen = () => {
    if (closed || opened) return;
    opened = true;
    if (typeof onOpen === 'function') {
      try { onOpen(); } catch (err) { console.error('[channel]', err); }
    }
  };
  const handle = (data) => {
    if (closed) return;
    if (typeof onMessage === 'function') {
      try { onMessage(data); } catch (err) { console.error('[channel]', err); }
    }
  };

  const openLocal = () => {
    transport = createLocalTransport({
      name: fullTopic,
      onMessage: handle,
      onOpen: () => { mode = 'local'; report('local'); emitOpen(); },
      onStatus: (s) => { if (s === 'local') report('local'); },
    });
  };

  if (hasCloudRooms()) {
    transport = createCloudTransport({
      topic: fullTopic, eventName: event, profile,
      onMessage: handle,
      onOpen: () => { mode = 'cloud'; report('live'); emitOpen(); },
      onStatus: (s) => {
        if (s === 'connected') report('live');
        else if (s === 'reconnecting') report('reconnecting');
        else if (s === 'connecting') report(opened ? 'reconnecting' : 'connecting');
      },
    });
    // 与房间连接同样的兜底：10 秒连不上云端就退回本机通道，别让页面一直转圈
    fallbackTimer = setTimeout(() => {
      fallbackTimer = null;
      if (closed || opened) return;
      try { transport.close(); } catch (_) { /* ignore */ }
      openLocal();
    }, 10000);
  } else {
    openLocal();
  }

  return {
    get mode() { return mode; },
    send(data) {
      if (closed || !transport) return;
      transport.send(data);
    },
    close() {
      if (closed) return;
      closed = true;
      if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
      if (transport) {
        try { transport.close(); } catch (_) { /* ignore */ }
        transport = null;
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 房间连接：成员心跳、上下线、断线提示
// ---------------------------------------------------------------------------

export function createRoomLink(opts) {
  const {
    gameId, code, role, profile,
    onMessage, onPeers, onStatus, onHostLeft, onPeerLeave,
  } = opts;
  const roomCode = normalizeRoomCode(code);
  const me = {
    uid: profile.uid,
    name: profile.name,
    color: profile.color || 0,
    avatar: profile.avatar || '',
    userId: String(profile.userId || ''),
  };
  const isHost = role === 'host';
  const peers = new Map();
  const selfPeer = { ...me, role, lastSeen: Date.now(), firstSeen: Date.now(), isHost };
  peers.set(me.uid, selfPeer);
  let closed = false;
  let hostStale = false;
  let pingTimer = null;
  let cleanupTimer = null;
  let lastPeersKey = '';
  let lastStatus = '';
  const topic = `realtime:cc_game:${gameId}:${roomCode}`;
  const eventName = 'cc_game';
  let transport = null;
  let mode = hasCloudRooms() ? 'cloud' : 'local';

  const emitPeers = (force = false) => {
    const list = Array.from(peers.values())
      .filter((p) => !p.removed)
      .sort((a, b) => {
        if (a.role === 'host' && b.role !== 'host') return -1;
        if (b.role === 'host' && a.role !== 'host') return 1;
        return (a.firstSeen || 0) - (b.firstSeen || 0);
      })
      .map((p) => ({
        uid: p.uid,
        name: p.name,
        color: p.color,
        avatar: p.avatar || '',
        userId: p.userId || '',
        role: p.role,
        isHost: p.role === 'host',
        isMe: p.uid === me.uid,
      }));
    const key = list.map((p) => `${p.uid}:${p.role}:${p.name}:${p.avatar || ''}:${p.userId || ''}`).join('|');
    if (!force && key === lastPeersKey) return;
    lastPeersKey = key;
    if (typeof onPeers === 'function') {
      try { onPeers(list); } catch (err) { console.error('[room]', err); }
    }
  };

  const setStatus = (s) => {
    if (s === lastStatus) return;
    lastStatus = s;
    if (typeof onStatus === 'function') {
      try { onStatus(s); } catch (err) { console.error('[room]', err); }
    }
  };

  const touchPeer = (msg) => {
    if (!msg || !msg.me || !msg.me.uid) return;
    if (msg.from && msg.from !== msg.me.uid) return;
    const now = Date.now();
    const uid = msg.me.uid;
    if (uid === me.uid) return;
    const prev = peers.get(uid);
    if (prev && prev.removed) return;
    const next = {
      uid,
      name: String(msg.me.name || '玩家').slice(0, 12),
      color: Number.isInteger(msg.me.color) ? msg.me.color : 0,
      avatar: String(msg.me.avatar || ''),
      userId: String(msg.me.userId || ''),
      role: msg.role === 'host' ? 'host' : 'guest',
      lastSeen: now,
      firstSeen: prev ? prev.firstSeen : now,
    };
    peers.set(uid, next);
    if (!prev) emitPeers(true);
    else if (prev.role !== next.role || prev.name !== next.name || (prev.avatar || '') !== (next.avatar || '')
      || (prev.userId || '') !== (next.userId || '')) emitPeers(true);
    if (next.role === 'host' && hostStale) {
      hostStale = false;
      setStatus('connected');
    }
  };

  const dropPeer = (uid) => {
    const p = peers.get(uid);
    if (!p || p.uid === me.uid) return;
    peers.delete(uid);
    emitPeers(true);
    if (p.role === 'host') {
      if (typeof onHostLeft === 'function') {
        try { onHostLeft(p); } catch (err) { console.error('[room]', err); }
      }
      return;
    }
    if (typeof onPeerLeave === 'function') {
      try { onPeerLeave(p); } catch (err) { console.error('[room]', err); }
    }
  };

  const baseMessage = (kind, extra = {}) => ({
    v: 1, kind, game: gameId, room: roomCode, from: me.uid, role,
    me: { uid: me.uid, name: me.name, color: me.color, avatar: me.avatar || '', userId: me.userId || '' },
    ts: Date.now(),
    ...extra,
  });

  const send = (kind, extra = {}) => {
    if (closed || !transport) return;
    transport.send(baseMessage(kind, extra));
  };

  const handleRaw = (msg) => {
    if (closed || !msg || typeof msg !== 'object') return;
    if (msg.room && msg.room !== roomCode) return;
    if (msg.from === me.uid) return;
    if (msg.kind === 'ping' || msg.kind === 'hello') {
      touchPeer(msg);
      if (msg.kind === 'hello' && typeof onMessage === 'function') {
        try { onMessage(msg); } catch (err) { console.error('[room]', err); }
      }
      return;
    }
    if (msg.kind === 'leave') {
      touchPeer(msg);
      dropPeer(msg.from);
      return;
    }
    touchPeer(msg);
    if (typeof onMessage === 'function') {
      try { onMessage(msg); } catch (err) { console.error('[room]', err); }
    }
  };

  const startPing = () => {
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = setInterval(() => {
      if (closed) return;
      send('ping');
    }, 1800);
  };

  const cleanup = () => {
    const now = Date.now();
    let changed = false;
    for (const [uid, p] of Array.from(peers.entries())) {
      if (uid === me.uid) continue;
      const limit = p.role === 'host' ? 5200 : 6200;
      if (now - p.lastSeen > limit) {
        if (p.role === 'host') {
          if (!hostStale) {
            hostStale = true;
            setStatus('host-offline');
          }
          p.stale = true;
          changed = true;
        } else {
          peers.delete(uid);
          changed = true;
          if (typeof onPeerLeave === 'function') {
            try { onPeerLeave(p); } catch (err) { console.error('[room]', err); }
          }
        }
      }
    }
    if (changed) emitPeers(true);
  };

  // 云端频道在部分网络/浏览器里根本连不上（WS 直接被拦），
  // 这种时候不能让房间永远停在「正在连接」，10 秒内没连上就自动退回本机联机通道。
  let cloudOpened = false;
  let cloudFallbackTimer = null;

  function makeLocalTransport() {
    return createLocalTransport({
      name: `${topic}`,
      onMessage: handleRaw,
      onOpen: () => {
        if (closed) return;
        emitPeers(true);
        send('hello');
        startPing();
      },
      onStatus: (s) => {
        if (closed) return;
        // 本机 BroadcastChannel 没有握手过程，直接算已连通
        if (s === 'local') setStatus('connected');
      },
    });
  }

  // 先置为 connecting，再建立通道：各通道会在建立过程中回调最终状态，
  // 本机通道（BroadcastChannel）没有握手，会立刻回调 connected。
  // 如果反过来在通道建立之后再 setStatus('connecting')，会把本机的 connected
  // 覆盖掉，页面就会永远停在「正在连接房间…」。
  setStatus('connecting');

  if (hasCloudRooms()) {
    transport = createCloudTransport({
      topic, eventName, profile: me,
      onMessage: handleRaw,
      onOpen: (wasReconnect) => {
        if (closed) return;
        cloudOpened = true;
        emitPeers(true);
        send('hello');
        startPing();
        if (wasReconnect) send('request-state');
      },
      onStatus: (s) => {
        if (closed) return;
        if (s === 'connected' || s === 'connecting' || s === 'reconnecting') {
          if (s === 'connected') setStatus('connected');
          else if (lastStatus !== 'host-offline' || s !== 'reconnecting') setStatus(s);
        }
      },
    });
    cloudFallbackTimer = setTimeout(() => {
      cloudFallbackTimer = null;
      if (closed || cloudOpened) return;
      try { transport.close(); } catch (_) { /* ignore */ }
      transport = makeLocalTransport();
      mode = 'local';
      setStatus('connected');
    }, 10000);
  } else {
    transport = makeLocalTransport();
  }

  cleanupTimer = setInterval(cleanup, 1200);

  return {
    mode,
    me,
    role,
    isHost,
    code: roomCode,
    send,
    alive() { return !closed; },
    peersList() {
      return Array.from(peers.values())
        .filter((p) => !p.removed && !p.stale)
        .sort((a, b) => (a.role === 'host' ? -1 : 0) - (b.role === 'host' ? -1 : 0) || (a.firstSeen || 0) - (b.firstSeen || 0))
        .map((p) => ({ uid: p.uid, name: p.name, color: p.color, avatar: p.avatar || '', role: p.role, isHost: p.role === 'host', isMe: p.uid === me.uid }));
    },
    hostPeer() {
      return Array.from(peers.values()).find((p) => p.role === 'host') || null;
    },
    close(notify = true) {
      if (closed) return;
      if (notify) {
        try { send('leave'); } catch (_) { /* ignore */ }
      }
      closed = true;
      if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
      if (cleanupTimer) { clearInterval(cleanupTimer); cleanupTimer = null; }
      if (cloudFallbackTimer) { clearTimeout(cloudFallbackTimer); cloudFallbackTimer = null; }
      if (transport) transport.close();
    },
  };
}

// ---------------------------------------------------------------------------
// 座位管理（房主权威）：人类入座、机器人补位、离房转 AI
// ---------------------------------------------------------------------------

export function createSeatRoom(opts) {
  const seatCount = opts.seatCount;
  const joinOrder = opts.joinOrder || Array.from({ length: seatCount }, (_, i) => i);
  const allowBots = opts.allowBots !== false;
  const allowTestSeats = !!opts.allowTestSeats;
  const allowEmptySeats = !!opts.allowEmptySeats;
  const minHumans = opts.minHumans || 1;
  const botNameFn = opts.botName || ((seat) => `AI·${seat + 1}`);
  const testNameFn = opts.testName || ((seat) => `测试玩家${seat + 1}`);
  let botFill = allowBots && opts.botFill !== false;
  const seats = Array.from({ length: seatCount }, () => null);

  const botOcc = (seat) => ({ type: 'bot', uid: '', name: botNameFn(seat), color: seat % 8, avatar: '' });
  const testOcc = (seat) => ({ type: 'test', uid: `test:${seat}`, name: testNameFn(seat), color: seat % 8, avatar: '' });

  function fillBots() {
    if (!allowBots || !botFill) return;
    for (let s = 0; s < seatCount; s++) if (!seats[s]) seats[s] = botOcc(s);
  }
  function removeBots() {
    if (!allowBots || botFill) return;
    for (let s = 0; s < seatCount; s++) if (seats[s] && seats[s].type === 'bot') seats[s] = null;
  }
  function hostSeat() { return joinOrder[0]; }
  function setHost(profile) {
    const s = hostSeat();
    seats[s] = { type: 'human', uid: profile.uid, name: profile.name, color: profile.color || 0, avatar: profile.avatar || '' };
    fillBots();
  }
  function findHumanSeat(uid) {
    for (let s = 0; s < seatCount; s++) {
      if (seats[s] && seats[s].type === 'human' && seats[s].uid === uid) return s;
    }
    return -1;
  }
  function addGuest(profile) {
    if (findHumanSeat(profile.uid) >= 0) return findHumanSeat(profile.uid);
    for (const s of joinOrder) {
      if (s === hostSeat()) continue;
      const occ = seats[s];
      if (!occ || occ.type !== 'human') {
        seats[s] = { type: 'human', uid: profile.uid, name: profile.name, color: profile.color || 0, avatar: profile.avatar || '' };
        fillBots();
        return s;
      }
    }
    return -1;
  }
  function removeGuest(uid, active = false) {
    const s = findHumanSeat(uid);
    if (s < 0) return -1;
    if (active && allowBots) seats[s] = botOcc(s);
    else {
      seats[s] = null;
      fillBots();
    }
    return s;
  }
  function countHumans() {
    return seats.reduce((n, occ) => n + (occ && occ.type === 'human' ? 1 : 0), 0);
  }
  function countTest() {
    return seats.reduce((n, occ) => n + (occ && occ.type === 'test' ? 1 : 0), 0);
  }
  // 测试席位：只在本地房主一侧占位，用来把房间补满做满人流程自测，没有任何网络连接、也不收牌
  function addTestSeat() {
    if (!allowTestSeats) return -1;
    for (const s of joinOrder) {
      if (s === hostSeat()) continue;
      if (!seats[s]) { seats[s] = testOcc(s); return s; }
    }
    return -1;
  }
  function fillTestSeats() {
    if (!allowTestSeats) return 0;
    let added = 0;
    while (addTestSeat() >= 0) added++;
    return added;
  }
  function clearTestSeats() {
    let removed = 0;
    for (let s = 0; s < seatCount; s++) {
      if (seats[s] && seats[s].type === 'test') { seats[s] = null; removed++; }
    }
    return removed;
  }
  function isFull() {
    return seats.every((occ) => !!occ);
  }
  function canStart() {
    if (countHumans() < minHumans) return false;
    if (allowBots && botFill) { fillBots(); return true; }
    if (allowEmptySeats) return true;
    return seats.every((occ) => occ && occ.type === 'human');
  }
  function snapshot() {
    return seats.map((occ, i) => {
      if (!occ) return { seat: i, type: 'empty', uid: '', name: '', color: 0, avatar: '' };
      return { seat: i, type: occ.type, uid: occ.uid || '', name: occ.name, color: occ.color || 0, avatar: occ.avatar || '' };
    });
  }
  function setBotFill(flag) {
    if (!allowBots) return;
    botFill = !!flag;
    if (botFill) fillBots(); else removeBots();
  }

  return {
    seatCount,
    joinOrder,
    allowBots,
    allowTestSeats,
    allowEmptySeats,
    minHumans,
    get botFill() { return botFill; },
    hostSeat,
    setHost,
    addGuest,
    removeGuest,
    findHumanSeat,
    countHumans,
    countTest,
    addTestSeat,
    fillTestSeats,
    clearTestSeats,
    isFull,
    canStart,
    snapshot,
    setBotFill,
  };
}

// ---------------------------------------------------------------------------
// 大厅/入口通用 UI 片段
// ---------------------------------------------------------------------------

export function roomEntryHtml({ title, subtitle, tag = '联机', allowBots = true, party = false, sizeRange = null, modes = null }) {
  const cloud = hasCloudRooms();
  const modeList = Array.isArray(modes) ? modes.filter((m) => m && m.id) : [];
  const firstRange = modeList.length ? (modeList[0].sizeRange || sizeRange) : sizeRange;
  const hasSize = !!(firstRange && Number(firstRange.max) > Number(firstRange.min));
  const sizeMin = hasSize ? Number(firstRange.min) : 0;
  const sizeMax = hasSize ? Number(firstRange.max) : 0;
  const sizeDefault = hasSize
    ? Math.min(sizeMax, Math.max(sizeMin, Number(firstRange.default) || sizeMin))
    : 0;
  const botNote = party
    ? '聚会身份房仅支持真人玩家加入，不提供人机。'
    : (allowBots ? '联机空位支持人机补齐，房主也可在房间内切换。' : '');
  const modeBlock = modeList.length > 1
    ? `<div class="room-entry-modes">
          <label>玩法模式 <span class="label-hint">两种模式的人数下限不同</span></label>
          <div class="room-entry-mode-row" role="group" aria-label="玩法模式">
            ${modeList.map((m, i) => `<button type="button" class="room-entry-mode${i === 0 ? ' is-active' : ''}" data-mode="${escapeHtml(m.id)}" data-min="${Number(m.sizeRange && m.sizeRange.min) || 0}" data-max="${Number(m.sizeRange && m.sizeRange.max) || 0}" data-default="${Number(m.sizeRange && m.sizeRange.default) || 0}">
              <b>${escapeHtml(m.label || m.id)}</b>
              <small>${escapeHtml(m.desc || '')}${m.sizeRange ? ` · ${m.sizeRange.min}-${m.sizeRange.max} 人` : ''}</small>
            </button>`).join('')}
          </div>
        </div>`
    : '';
  const sizeBlock = hasSize
    ? `<div class="room-entry-size">
          <label>本房间人数 <span class="label-hint" id="room-size-range">${sizeMin} - ${sizeMax} 人</span></label>
          <div class="party-stepper" role="group" aria-label="本房间人数">
            <button type="button" class="party-step-btn" id="room-size-minus" aria-label="减少人数">−</button>
            <b class="party-count-value" id="room-size-value">${sizeDefault}</b>
            <button type="button" class="party-step-btn" id="room-size-plus" aria-label="增加人数">+</button>
          </div>
          <span class="room-entry-size-hint" id="room-size-hint">按所选人数生成座位，房间进满 ${sizeDefault} 人即止</span>
        </div>`
    : '';
  return `<div class="room-entry">
    <div class="room-entry-hero">
      <span class="eyebrow">ONLINE ROOM</span>
      <h2>${escapeHtml(title)} · 房间码联机</h2>
      <p>${escapeHtml(subtitle || '')}${botNote ? ` ${escapeHtml(botNote)}` : ''}</p>
      <a class="room-entry-hero-link" href="#/games/rooms">${icon('grid')}<span>先看看在线房间大厅</span>${icon('next')}</a>
    </div>
    <div class="room-entry-grid">
      <section class="card room-entry-card">
        <div class="room-entry-icon">🏠</div>
        <span class="eyebrow">CREATE ROOM</span>
        <h3>创建房间</h3>
        <p>生成 6 位房间码，把房间码或邀请链接发给好友即可加入。</p>
        ${modeBlock}
        ${sizeBlock}
        <button class="btn btn-primary btn-block" id="room-create" type="button">${icon('plus')}<span>创建房间</span></button>
      </section>
      <section class="card room-entry-card">
        <div class="room-entry-icon">🔑</div>
        <span class="eyebrow">JOIN ROOM</span>
        <h3>加入房间</h3>
        <p>输入好友分享的 6 位房间码，马上进入同一房间。</p>
        <div class="room-join-row">
          <input id="room-join-code" class="room-code-input" type="text" maxlength="6" autocomplete="off" spellcheck="false" placeholder="ABC123" aria-label="房间码">
          <button class="btn btn-primary" id="room-join" type="button">加入</button>
        </div>
      </section>
    </div>
    <div class="room-entry-note card">
      ${icon('info')}
      <div>
        <b>${cloud ? '云端房间已启用' : '当前为本机联机模式'}</b>
        <p>${cloud
    ? '房间通过云端 Realtime 同步，好友在不同设备输入同一房间码即可加入。'
    : '未检测到云端配置：房间通过同一浏览器的多个标签页互联，方便本地双开测试；线上部署后会自动切换为云端房间。'}</p>
      </div>
    </div>
  </div>`;
}

export function bindRoomEntry(root, { onCreate, onJoin, initialCode, sizeRange, modes }) {
  const createBtn = root.querySelector('#room-create');
  const joinBtn = root.querySelector('#room-join');
  const input = root.querySelector('#room-join-code');
  if (initialCode && input) input.value = normalizeRoomCode(initialCode);
  // 玩法模式（只有三国杀这类「多玩法」的房间才渲染）：切换模式会同步换掉人数区间
  const modeBtns = Array.from(root.querySelectorAll('.room-entry-mode'));
  const modeState = {
    id: modeBtns.length
      ? (modeBtns.find((b) => b.classList.contains('is-active')) || modeBtns[0]).dataset.mode || ''
      : '',
  };
  const parseRange = (btn) => ({
    min: Number(btn.dataset.min) || 0,
    max: Number(btn.dataset.max) || 0,
    def: Number(btn.dataset.default) || 0,
  });
  // 人数选择（只有聚会身份局这类「人数可变」的房间才渲染）
  let sizeMin = sizeRange ? Number(sizeRange.min) : 0;
  let sizeMax = sizeRange ? Number(sizeRange.max) : 0;
  if (modeBtns.length) {
    const r = parseRange(modeBtns.find((b) => b.dataset.mode === modeState.id) || modeBtns[0]);
    sizeMin = r.min;
    sizeMax = r.max;
  }
  const valueEl = root.querySelector('#room-size-value');
  const hintEl = root.querySelector('#room-size-hint');
  const rangeEl = root.querySelector('#room-size-range');
  const minusBtn = root.querySelector('#room-size-minus');
  const plusBtn = root.querySelector('#room-size-plus');
  const currentDefault = () => {
    if (!modeBtns.length) return Number(sizeRange && sizeRange.default) || sizeMin;
    const btn = modeBtns.find((b) => b.dataset.mode === modeState.id) || modeBtns[0];
    return parseRange(btn).def || parseRange(btn).min;
  };
  const sizeState = {
    value: valueEl
      ? Math.min(sizeMax, Math.max(sizeMin, currentDefault()))
      : 0,
  };
  const syncSize = () => {
    if (valueEl) valueEl.textContent = String(sizeState.value);
    if (minusBtn) minusBtn.disabled = sizeState.value <= sizeMin;
    if (plusBtn) plusBtn.disabled = sizeState.value >= sizeMax;
    if (rangeEl) rangeEl.textContent = `${sizeMin} - ${sizeMax} 人`;
    if (hintEl) {
      hintEl.textContent = sizeState.value <= sizeMin
        ? `按 ${sizeState.value} 人生成座位（最少 ${sizeMin} 人开局）`
        : `按 ${sizeState.value} 人生成座位，房间进满 ${sizeState.value} 人即止`;
    }
  };
  modeBtns.forEach((btn) => btn.addEventListener('click', () => {
    if (modeState.id === btn.dataset.mode) return;
    modeState.id = btn.dataset.mode;
    modeBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
    const r = parseRange(btn);
    sizeMin = r.min;
    sizeMax = r.max;
    if (valueEl) {
      // 原来的数还在新区间就保留，否则回到该模式的默认人数
      const keep = sizeState.value >= sizeMin && sizeState.value <= sizeMax;
      sizeState.value = keep ? sizeState.value : (r.def || sizeMin);
    }
    syncSize();
  }));
  if (minusBtn) minusBtn.addEventListener('click', () => {
    sizeState.value = Math.max(sizeMin, sizeState.value - 1);
    syncSize();
  });
  if (plusBtn) plusBtn.addEventListener('click', () => {
    sizeState.value = Math.min(sizeMax, sizeState.value + 1);
    syncSize();
  });
  syncSize();
  if (createBtn) {
    createBtn.addEventListener('click', () => {
      if (typeof onCreate === 'function') {
        onCreate(sizeState.value || undefined, modeState.id || undefined);
      }
    });
  }
  const doJoin = () => {
    if (!input) return;
    const v = normalizeRoomCode(input.value);
    if (!CODE_RE.test(v)) {
      toast('请输入 6 位房间码', 'error', 1800);
      input.focus();
      return;
    }
    if (typeof onJoin === 'function') onJoin(v);
  };
  if (joinBtn) joinBtn.addEventListener('click', doJoin);
  if (input) {
    input.addEventListener('input', () => {
      const pos = input.selectionStart;
      input.value = input.value.toUpperCase();
      try { input.setSelectionRange(pos, pos); } catch (_) { /* ignore */ }
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); doJoin(); }
    });
  }
}

export function roomShellHtml({ code }) {
  return `<div class="room-top card">
      <div class="room-code-box">
        <span class="eyebrow">房间码 ROOM CODE</span>
        <b class="room-code" id="room-code-value">${escapeHtml(code)}</b>
      </div>
      <div class="room-top-actions">
        <button class="btn btn-ghost btn-sm" id="room-copy-code" type="button">${icon('link')}<span>复制房间码</span></button>
        <button class="btn btn-ghost btn-sm" id="room-copy-link" type="button">${icon('send')}<span>复制邀请链接</span></button>
        <button class="btn btn-ghost btn-sm room-leave-btn" id="room-leave" type="button">${icon('logout')}<span>离开房间</span></button>
      </div>
      <div class="room-status-line">
        <span class="room-status-dot" id="room-status-dot"></span>
        <span class="room-status-text" id="room-status-text">正在连接房间…</span>
        <span class="room-mode-pill" id="room-mode-pill"></span>
      </div>
    </div>
    <div class="room-social" id="room-social"></div>
    <div class="room-body" id="room-body"></div>`;
}

export function bindRoomShell(root, { code, gameId, onLeave }) {
  const refs = {
    body: root.querySelector('#room-body'),
    statusDot: root.querySelector('#room-status-dot'),
    statusText: root.querySelector('#room-status-text'),
    modePill: root.querySelector('#room-mode-pill'),
  };
  const copyCode = root.querySelector('#room-copy-code');
  const copyLink = root.querySelector('#room-copy-link');
  const leaveBtn = root.querySelector('#room-leave');
  if (copyCode) copyCode.addEventListener('click', async () => {
    const ok = await copyText(code);
    toast(ok ? `已复制房间码 ${code}` : `房间码：${code}`, 'success', 1600);
  });
  if (copyLink) copyLink.addEventListener('click', async () => {
    const url = inviteUrl(gameId, code);
    const ok = await copyText(url);
    toast(ok ? '已复制邀请链接' : `邀请链接：${url}`, 'success', 1800);
  });
  if (leaveBtn) leaveBtn.addEventListener('click', () => {
    if (typeof onLeave === 'function') onLeave();
  });
  return refs;
}

export function setRoomStatus(refs, state, mode) {
  if (!refs) return;
  const cloud = mode === 'cloud';
  if (refs.modePill) {
    refs.modePill.textContent = cloud ? '云端房间' : '本机联机';
    refs.modePill.className = `room-mode-pill ${cloud ? 'cloud' : 'local'}`;
  }
  const map = {
    connecting: ['正在连接房间…', 'connecting'],
    connected: [cloud ? '已连接云端房间' : '已连接本机房间（同浏览器标签页）', 'connected'],
    reconnecting: ['网络重连中，请稍候…', 'connecting'],
    'host-offline': ['房主连接中断，正在等待房主重连…', 'warn'],
    error: ['房间连接失败，请离开房间后重试', 'error'],
    closed: ['已离开房间', 'error'],
  };
  const item = map[state] || [state || '', 'connecting'];
  if (refs.statusText) refs.statusText.textContent = item[0];
  if (refs.statusDot) refs.statusDot.className = `room-status-dot ${item[1]}`;
}
