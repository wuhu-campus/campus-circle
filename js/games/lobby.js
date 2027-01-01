// 桌游在线房间大厅：房主广播「我这儿有个房间」，大厅实时汇总当前所有房间
//
// 生命周期约定：房间=房主的浏览器标签页。房主每 6 秒广播一次 announce，
// 超过 15 秒没收到就判定房主掉线，房间自动解散并从列表移除（无需服务端存储）。

import { state as appState } from '../context.js';
import { openBroadcastChannel, hasCloudRooms, normalizeRoomCode } from './room.js';

const TOPIC = 'realtime:cc_game_lobby';
const EVENT = 'cc_lobby';
const ANNOUNCE_EVERY = 6000; // 房主广播间隔
const ROOM_TTL = 15000; // 大厅判定房间掉线的阈值
const PRUNE_EVERY = 2000;
const MIN_ANNOUNCE_GAP = 1200; // 同一个房主两次广播的最小间隔，避免 hello 风暴打爆频道

// 在线人数：每个进桌游中心的人每 7 秒在同一个频道里报一次「我还在」，
// 20 秒内没再报过就算离开。不写数据库、不需要服务端，房主靠 6 秒一次的 announce 顺带报活。
const PRESENCE_EVERY = 7000;
const PRESENCE_TTL = 20000;

/** 当前浏览器标签页的身份：登录了就按账号算，没登录按标签页算（同一个人多开也只算一次）。 */
function selfIdentity() {
  const u = (appState && appState.user) || null;
  const uid = String((u && (u.id || u.userId)) || '');
  const name = String((u && (u.nickname || u.name)) || '同学').slice(0, 12);
  if (uid) return { uid: `u:${uid}`, name, signedIn: true };
  let anon = '';
  try { anon = sessionStorage.getItem('cc_lobby_anon') || ''; } catch (_) { /* ignore */ }
  if (!anon) {
    anon = `a:${Math.random().toString(36).slice(2, 10)}`;
    try { sessionStorage.setItem('cc_lobby_anon', anon); } catch (_) { /* ignore */ }
  }
  return { uid: anon, name, signedIn: false };
}

// 与 views/games.js 的 GAME_CARDS 对应的展示信息（图标 / 名称 / 主色 / 默认容量）
export const GAME_META = {
  chess: { title: '中国象棋', emoji: '♟️', tone: '#d97706', capacity: 2 },
  gomoku: { title: '五子棋', emoji: '⚫', tone: '#0ea5e9', capacity: 2 },
  doudizhu: { title: '斗地主', emoji: '🃏', tone: '#16a34a', capacity: 3 },
  guandan: { title: '掼蛋', emoji: '🀄', tone: '#0d9488', capacity: 4 },
  tangping: { title: '躺平发育', emoji: '🛏️', tone: '#6366f1', capacity: 4 },
  werewolf: { title: '狼人杀', emoji: '🐺', tone: '#8b5cf6', capacity: 12 },
  avalon: { title: '阿瓦隆', emoji: '🗡️', tone: '#ec4899', capacity: 10 },
  sanguosha: { title: '三国杀', emoji: '🀄', tone: '#ef4444', capacity: 8 },
};

export const GAME_ORDER = ['chess', 'gomoku', 'doudizhu', 'guandan', 'tangping', 'werewolf', 'avalon', 'sanguosha'];

export function gameMeta(gameId) {
  return GAME_META[gameId] || { title: String(gameId || '桌游'), emoji: '🎲', tone: '#6366f1', capacity: 2 };
}

/** 房间存在时长文案（房主时钟可疑时回退到本机首次看到的时间）。 */
export function roomAgeText(room) {
  const now = Date.now();
  let ts = Number(room && room.createdAt) || 0;
  const firstSeen = Number(room && room.firstSeen) || 0;
  if (!ts || ts > now + 5 * 60 * 1000 || ts < now - 12 * 60 * 60 * 1000) ts = firstSeen || now;
  const diff = Math.max(0, now - ts);
  if (diff < 60 * 1000) return '刚开局';
  if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)} 分钟前开局`;
  return `${Math.floor(diff / 3600000)} 小时前开局`;
}

// ---------------------------------------------------------------------------
// 房主端：房间广告
// ---------------------------------------------------------------------------

/**
 * 开始为一间房打广告（只有房主调用）。
 * @param {object} opts
 * @param {string} opts.gameId
 * @param {string} opts.code
 * @param {{uid:string,name:string,color?:number}} opts.host
 * @param {() => {humans?:number,capacity?:number,mode?:string,createdAt?:number,players?:string[]}} opts.getSnapshot
 * @returns {{update:Function, close:Function, alive:Function}}
 */
export function startRoomAdvertiser(opts) {
  const { gameId, code, host, getSnapshot } = opts;
  const roomCode = normalizeRoomCode(code);
  let chan = null;
  let closed = false;
  let timer = null;
  let helloReply = null;
  let lastAnnounce = 0;

  const buildRoom = () => {
    const snap = (typeof getSnapshot === 'function' ? getSnapshot() : null) || {};
    const meta = gameMeta(gameId);
    const capacity = Number.isInteger(snap.capacity) && snap.capacity > 0 ? snap.capacity : meta.capacity;
    const humans = Number.isInteger(snap.humans) && snap.humans > 0 ? snap.humans : 1;
    return {
      code: roomCode,
      game: gameId,
      title: meta.title,
      emoji: meta.emoji,
      humans: Math.min(humans, capacity),
      capacity,
      host: { uid: host.uid, name: host.name, color: Number.isInteger(host.color) ? host.color : 0 },
      players: Array.isArray(snap.players)
        ? snap.players
          .filter((p) => p && typeof p.name === 'string')
          .slice(0, 12)
          .map((p) => ({ uid: String(p.uid || ''), name: String(p.name).slice(0, 12) }))
        : [],
      mode: snap.mode === 'local' ? 'local' : 'cloud',
      createdAt: Number(snap.createdAt) || Date.now(),
    };
  };

  const announce = (force = false) => {
    if (closed || !chan) return;
    const now = Date.now();
    if (!force && now - lastAnnounce < MIN_ANNOUNCE_GAP) return;
    lastAnnounce = now;
    chan.send({ t: 'announce', room: buildRoom(), ts: now });
  };

  // 有观众刚进大厅会发 hello，房主错开一小段随机延迟回应，避免所有房主同时喊
  const replyHello = () => {
    if (closed || helloReply) return;
    helloReply = setTimeout(() => {
      helloReply = null;
      announce(true);
    }, 120 + Math.round(Math.random() * 480));
  };

  chan = openBroadcastChannel({
    topic: TOPIC,
    event: EVENT,
    profile: { uid: host.uid, name: host.name, color: host.color },
    onMessage(data) {
      if (!data || closed) return;
      if (data.t === 'hello') replyHello();
    },
    onOpen() {
      if (closed) return;
      announce(true);
      if (!timer) timer = setInterval(() => announce(true), ANNOUNCE_EVERY);
    },
  });

  return {
    alive() { return !closed; },
    update() { announce(false); },
    close() {
      if (closed) return;
      closed = true;
      if (helloReply) { clearTimeout(helloReply); helloReply = null; }
      if (timer) { clearInterval(timer); timer = null; }
      const ch = chan;
      chan = null;
      // 先喊一声「解散」，再留一点时间把帧发出去才断开
      try { ch && ch.send({ t: 'close', code: roomCode, game: gameId, ts: Date.now() }); } catch (_) { /* ignore */ }
      setTimeout(() => { try { ch && ch.close(); } catch (_) { /* ignore */ } }, 400);
    },
  };
}

// ---------------------------------------------------------------------------
// 观众端：大厅看板（全应用共用一个连接）
// ---------------------------------------------------------------------------

let shared = null;

function createBoard() {
  const rooms = new Map(); // code -> { room, firstSeen, lastSeen }
  const online = new Map(); // uid -> { name, isHost, lastSeen }
  const me = selfIdentity();
  const subs = new Set();
  let chan = null;
  let status = hasCloudRooms() ? 'connecting' : 'local';
  let pruneTimer = null;
  let helloHeartbeat = null;
  let helloTimers = [];
  let lastSig = '';
  let lastOnlineCount = -1;
  let closed = false;

  const snapshot = () => Array.from(rooms.values())
    .map((e) => ({ ...e.room, firstSeen: e.firstSeen, lastSeen: e.lastSeen }))
    .sort((a, b) => (b.humans || 0) - (a.humans || 0) || (a.firstSeen || 0) - (b.firstSeen || 0));

  const sigOf = (list) => list
    .map((r) => `${r.code}:${r.humans}/${r.capacity}:${r.host ? r.host.name : ''}:${r.mode}`)
    .join('|');

  const emitRooms = () => {
    const list = snapshot();
    lastSig = sigOf(list);
    subs.forEach((sub) => {
      if (typeof sub.onRooms !== 'function') return;
      try { sub.onRooms(list); } catch (err) { console.error('[lobby]', err); }
    });
    return list;
  };

  const emitStatus = (next) => {
    if (status === next) return;
    status = next;
    subs.forEach((sub) => {
      if (typeof sub.onStatus !== 'function') return;
      try { sub.onStatus(next); } catch (err) { console.error('[lobby]', err); }
    });
  };

  // --- 在线人数 -------------------------------------------------------------
  const touchOnline = (uid, name, isHost) => {
    const id = String(uid || '');
    if (!id) return;
    const prev = online.get(id);
    online.set(id, {
      name: String(name || (prev && prev.name) || '同学').slice(0, 12),
      isHost: !!(isHost || (prev && prev.isHost)),
      lastSeen: Date.now(),
    });
  };

  /** 掉线判定：超过 PRESENCE_TTL 没报活就移出在线名单。 */
  const pruneOnline = () => {
    const now = Date.now();
    for (const [id, entry] of online) {
      if (now - entry.lastSeen > PRESENCE_TTL) online.delete(id);
    }
  };

  const onlinePeople = () => Array.from(online.values())
    .sort((a, b) => (b.isHost ? 1 : 0) - (a.isHost ? 1 : 0) || b.lastSeen - a.lastSeen)
    .map((e) => e.name);

  const emitOnline = (force = false) => {
    pruneOnline();
    const count = online.size;
    if (!force && count === lastOnlineCount) return;
    lastOnlineCount = count;
    const names = onlinePeople();
    subs.forEach((sub) => {
      if (typeof sub.onOnline !== 'function') return;
      try { sub.onOnline(count, names); } catch (err) { console.error('[lobby]', err); }
    });
  };

  const prune = () => {
    if (closed) return;
    const now = Date.now();
    let changed = false;
    for (const [code, entry] of Array.from(rooms.entries())) {
      if (now - entry.lastSeen > ROOM_TTL) {
        rooms.delete(code);
        changed = true;
      }
    }
    if (changed) emitRooms();
    emitOnline();
  };

  const handle = (msg) => {
    if (closed || !msg || typeof msg !== 'object') return;
    // 任何带 uid 的消息都算「这个人还在桌游中心」
    if (msg.uid) touchOnline(msg.uid, msg.name, false);
    if (msg.t === 'announce' && msg.room && msg.room.code) {
      const code = normalizeRoomCode(msg.room.code);
      if (!code) return;
      const host = msg.room.host || null;
      if (host && host.uid) touchOnline(host.uid, host.name, true);
      const prev = rooms.get(code);
      rooms.set(code, {
        room: { ...msg.room, code },
        firstSeen: prev ? prev.firstSeen : Date.now(),
        lastSeen: Date.now(),
      });
      // 只有人数/容量/房主变了才重绘，纯心跳不刷新列表
      const nextSig = sigOf(snapshot());
      if (!prev || nextSig !== lastSig) emitRooms();
      emitOnline();
      return;
    }
    if (msg.t === 'close' && msg.code) {
      if (rooms.delete(normalizeRoomCode(msg.code))) emitRooms();
      if (msg.uid) online.delete(String(msg.uid));
    }
    emitOnline();
  };

  const sayHello = () => {
    if (closed || !chan) return;
    chan.send({ t: 'hello', ts: Date.now() });
  };

  /** 报活：自己「人还在这儿」，顺带把昵称带上去给人数气泡用。 */
  const sayHi = () => {
    touchOnline(me.uid, me.name, false);
    if (closed || !chan) { emitOnline(); return; }
    chan.send({ t: 'hi', uid: me.uid, name: me.name, signedIn: me.signedIn, ts: Date.now() });
    emitOnline();
  };

  const start = () => {
    chan = openBroadcastChannel({
      topic: TOPIC,
      event: EVENT,
      profile: { uid: me.uid, name: me.name },
      onMessage: handle,
      onOpen() {
        if (closed) return;
        // 刚进大厅喊一声 hello，让已经开着的房主重新报一遍；同时报一次「我也在」
        sayHello();
        sayHi();
        helloTimers.push(setTimeout(sayHello, 1500), setTimeout(sayHello, 4000));
        if (!helloHeartbeat) helloHeartbeat = setInterval(sayHi, PRESENCE_EVERY);
      },
      onStatus(s) {
        if (s === 'live') emitStatus('live');
        else if (s === 'local') emitStatus('local');
        else if (s === 'reconnecting') emitStatus('reconnecting');
        else emitStatus('connecting');
      },
    });
    // 云端连不上时不阻塞人数展示：先把自己算成 1 人
    touchOnline(me.uid, me.name, false);
    emitOnline(true);
    pruneTimer = setInterval(prune, PRUNE_EVERY);
  };

  const stop = () => {
    if (closed || subs.size) return;
    closed = true;
    if (pruneTimer) { clearInterval(pruneTimer); pruneTimer = null; }
    if (helloHeartbeat) { clearInterval(helloHeartbeat); helloHeartbeat = null; }
    helloTimers.forEach((t) => clearTimeout(t));
    helloTimers = [];
    const ch = chan;
    chan = null;
    try { ch && ch.close(); } catch (_) { /* ignore */ }
    rooms.clear();
    online.clear();
    subs.clear();
    if (shared === board) shared = null;
  };

  const board = {
    get status() { return status; },
    get size() { return rooms.size; },
    get online() { pruneOnline(); return online.size; },
    onlineNames() { pruneOnline(); return onlinePeople(); },
    list() { return snapshot(); },
    subscribe(sub) {
      subs.add(sub);
      if (typeof sub.onStatus === 'function') {
        try { sub.onStatus(status); } catch (_) { /* ignore */ }
      }
      if (typeof sub.onRooms === 'function') {
        try { sub.onRooms(snapshot()); } catch (_) { /* ignore */ }
      }
      if (typeof sub.onOnline === 'function') {
        try { sub.onOnline(online.size, onlinePeople()); } catch (_) { /* ignore */ }
      }
      return () => { subs.delete(sub); if (!subs.size) setTimeout(stop, 2500); };
    },
    /** 手动喊一声 hello 重新拉取房间（刷新按钮）。 */
    refresh() { sayHello(); sayHi(); },
  };

  start();
  return board;
}

/**
 * 订阅在线房间看板。多个页面/组件共用一个连接，最后一个退订 2.5 秒后自动断开。
 * @param {{onRooms?:(rooms:Array)=>void, onStatus?:(s:string)=>void, onOnline?:(count:number, names:string[])=>void}} sub
 * @returns {{close:Function, refresh:Function, list:Function, online:Function}}
 */
export function watchLobby(sub = {}) {
  if (!shared) shared = createBoard();
  const off = shared.subscribe(sub);
  return {
    close: off,
    refresh() { if (shared) shared.refresh(); },
    list() { return shared ? shared.list() : []; },
    online() { return shared ? shared.online : 1; },
  };
}

/** 在线人数文案：给桌游中心/大厅共用，0 人时也不显示「0」。 */
export function onlineCountText(count) {
  const n = Math.max(1, Number(count) || 1);
  return `${n} 人在线`;
}
