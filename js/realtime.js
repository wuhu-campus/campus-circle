// Supabase Realtime 订阅层（零依赖、无需构建）。
//
// 手写 Phoenix 通道协议，替代本地版的手写 WebSocket：
//   ws(s)://<ref>.supabase.co/realtime/v1/websocket?apikey=<publishable>&vsn=1.0.0
//   join  -> { topic:"realtime:user:<uid>", event:"phx_join", payload:{ config:{ broadcast:{self:false} } } }
//   收事件 -> event==="broadcast" 时 msg.payload.payload 即服务端原始事件对象 { type, ... }
//   ？心跳 -> { topic:"phoenix", event:"heartbeat" }
//
// 服务端（campus-api）把所有事件都发到每个用户自己的 `user:<uid>` 频道，事件名统一 cc_event，
// 因此这里只订阅一个频道，收到后直接交给 app.js 的 handleWs，事件结构不变。

import { getSupabaseUrl, getPublishableKey } from './config.js';

/** 是否已配置 Supabase（未配置则前端继续用本地 WS）。 */
export function hasRealtime() {
  return !!(getSupabaseUrl() && getPublishableKey());
}

function realtimeSocketUrl() {
  const base = getSupabaseUrl();
  const key = getPublishableKey();
  const ws = base.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:').replace(/\/+$/, '');
  return `${ws}/realtime/v1/websocket?apikey=${encodeURIComponent(key)}&vsn=1.0.0`;
}

/**
 * 订阅当前用户频道。
 * @param {{userId:string, onEvent:(data:object)=>void, onOpen?:Function, onClose?:Function}} opts
 * @returns {{close:Function, alive:boolean}} 句柄，close() 后不再重连
 */
export function connectUserChannel(opts) {
  const { userId, onEvent } = opts;
  const handle = { alive: true };
  let sock = null;
  let heartbeat = null;
  let ref = 0;

  const send = (payload) => {
    try {
      if (sock && sock.readyState === 1) {
        ref += 1;
        sock.send(JSON.stringify({ ...payload, ref: String(ref) }));
      }
    } catch (_) { /* ignore */ }
  };

  const stopHeartbeat = () => {
    if (heartbeat) { clearInterval(heartbeat); heartbeat = null; }
  };

  const open = () => {
    let s;
    try {
      s = new WebSocket(realtimeSocketUrl());
    } catch (_) {
      scheduleClose();
      return;
    }
    sock = s;

    s.addEventListener('open', () => {
      if (sock !== s) return;
      s.send(JSON.stringify({
        topic: `realtime:user:${userId}`,
        event: 'phx_join',
        payload: { config: { broadcast: { self: false }, presence: { key: userId } } },
        ref: '1',
      }));
      stopHeartbeat();
      // Realtime 网关 60s 内无消息会断开，25s 心跳保活
      heartbeat = setInterval(() => {
        try {
          if (sock && sock.readyState === 1) {
            sock.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++ref) }));
          }
        } catch (_) { /* ignore */ }
      }, 25000);
      if (typeof opts.onOpen === 'function') { try { opts.onOpen(); } catch (_) { /* ignore */ } }
    });

    s.addEventListener('message', (ev) => {
      if (sock !== s) return;
      let msg;
      try { msg = JSON.parse(ev.data); } catch (_) { return; }
      if (!msg || !msg.event) return;
      if (msg.event === 'broadcast' && msg.payload && msg.payload.payload) {
        try { onEvent(msg.payload.payload); } catch (err) { console.error('[realtime]', err); }
        return;
      }
      if (msg.event === 'phx_error' || msg.event === 'phx_close') {
        try { s.close(); } catch (_) { /* ignore */ }
      }
    });

    s.addEventListener('close', () => {
      if (sock !== s) return;
      sock = null;
      stopHeartbeat();
      scheduleClose();
    });

    s.addEventListener('error', () => {
      try { s.close(); } catch (_) { /* ignore */ }
    });
  };

  const scheduleClose = () => {
    if (!handle.alive) return;
    if (typeof opts.onClose === 'function') { try { opts.onClose(); } catch (_) { /* ignore */ } }
  };

  handle.close = () => {
    handle.alive = false;
    stopHeartbeat();
    if (sock) {
      try { sock.close(); } catch (_) { /* ignore */ }
      sock = null;
    }
  };

  open();
  return handle;
}
