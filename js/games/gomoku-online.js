// 五子棋联机：房主权威棋盘，缺位 / 离房由 AI 人机补齐

import { icon, escapeHtml, toast } from '../ui.js';
import { rulesDetails } from './common.js';
import { onlinePageHtml, setupOnlineRoom, seatChipHtml, seatSummaryText } from './online-common.js';
import { createSeatRoom } from './room.js';
import {
  SIZE, EMPTY, BLACK, WHITE, emptyBoard, checkWin, chooseAiMove, boardHtml,
  otherStone, inBounds, stoneName, rulesHtml,
} from './gomoku.js';

function makeGame() {
  return { board: emptyBoard(), turn: BLACK, history: [], result: null };
}

export function createGomokuOnline(opts = {}) {
  const initialCode = opts.initialCode || '';
  let room = null;
  let rootEl = null;
  let seatRoom = null;
  let phase = 'lobby';
  let game = null;
  let lobby = null;
  let hostGone = false;
  let hostUid = '';
  let hostTimer = null;
  let botTimer = null;
  let seqLobby = 0;
  let seqState = 0;
  let lastLobbySeq = 0;
  let lastStateSeq = 0;
  let searchTimer = null;

  function mySeat() {
    if (!room || !lobby) return -1;
    const uid = room.conn.profile.uid;
    const found = lobby.seats.find((s) => s.type === 'human' && s.uid === uid);
    return found ? found.seat : -1;
  }

  function colorOfSeat(seat) { return seat === 0 ? BLACK : WHITE; }
  function seatOfColor(color) { return color === BLACK ? 0 : 1; }

  function buildLobby() {
    return {
      phase,
      seats: seatRoom.snapshot(),
      botFill: seatRoom.botFill,
      canStart: seatRoom.canStart(),
      hostUid,
      allowBots: true,
    };
  }

  function broadcast() {
    if (!room || !room.conn.active || !room.conn.isHost || !room.conn.link) return;
    if (room.conn.isHost) {
      lobby = buildLobby();
      room.conn.link.send('lobby', { lobby, seq: ++seqLobby });
      if (phase !== 'lobby' && game) {
        room.conn.link.send('state', { state: game, seq: ++seqState });
      }
    }
  }

  function publish() {
    if (room && room.conn.isHost) {
      lobby = buildLobby();
      broadcast();
    }
    render();
  }

  function lobbyHtml() {
    if (!lobby) {
      return `<div class="online-lobby">
        <section class="card online-lobby-card">
          <div class="online-lobby-head">
            <span class="eyebrow">ONLINE ROOM</span>
            <h2>正在连接房主…</h2>
            <p>正在等待房主广播房间信息。若长时间没有响应，请检查房间码是否正确，或离开房间后重试。</p>
          </div>
          <div class="online-waiting">${icon('refresh')}<span>等待房主响应…</span></div>
        </section>
        <section class="card">${rulesDetails('五子棋 · 规则速查', rulesHtml(), true)}</section>
      </div>`;
    }
    const seats = lobby.seats.map((occ) => {
      const isHostSeat = occ.type === 'human' && occ.uid === lobby.hostUid;
      const isMe = occ.type === 'human' && occ.uid === room.conn.profile.uid;
      const roleText = occ.seat === 0 ? '执黑 · 先手' : '执白 · 后手';
      const badge = occ.type === 'bot' ? 'AI 人机' : isHostSeat ? '房主' : '玩家';
      return `<div class="online-seat-card">
        ${seatChipHtml(occ, { isMe, badge, sub: roleText })}
      </div>`;
    }).join('');
    const unseated = !room.conn.isHost && mySeat() < 0;
    const isHost = room.conn.isHost;
    const controls = isHost
      ? `<button class="btn btn-ghost btn-sm" id="gm-online-botfill" type="button">${icon('bot')}<span>${lobby.botFill ? '空位人机补齐：开' : '空位人机补齐：关'}</span></button>
         <button class="btn btn-primary" id="gm-online-start" type="button"${lobby.canStart ? '' : ' disabled'}>${icon('play')}<span>开始对局</span></button>`
      : `<span class="online-lobby-wait">${icon('info')} 等待房主开始对局…</span>`;
    return `<div class="online-lobby">
      <section class="card online-lobby-card">
        <div class="online-lobby-head">
          <span class="eyebrow">WAITING ROOM</span>
          <h2>五子棋房间 · 等待开局</h2>
          <p>${isHost
            ? '好友输入房间码加入后会替换空位；开启人机补齐时空位由 AI 自动补上，对局中离房也会转由 AI 接管。'
            : '你已进入房间，房主开始对局后即可落子。空位可由 AI 人机补齐。'}</p>
        </div>
        <div class="online-seat-grid two">${seats}</div>
        <p class="online-seat-summary">${icon('users')}<span>${seatSummaryText(lobby.seats, lobby.seats.length)}</span></p>
        ${unseated ? '<p class="online-warn">房间已满，当前暂时观战；有人离开后可补位。</p>' : ''}
        <div class="online-lobby-controls">${controls}</div>
      </section>
      <section class="card">${rulesDetails('五子棋 · 规则速查', rulesHtml(), true)}</section>
    </div>`;
  }

  function gameStatusText() {
    const me = mySeat();
    const meColor = me >= 0 ? colorOfSeat(me) : 0;
    if (!game) return '等待对局数据…';
    if (game.result) {
      if (game.result.winner === EMPTY) return '棋盘已满，平局！';
      const winnerSeat = seatOfColor(game.result.winner);
      const occ = lobby.seats[winnerSeat];
      const who = occ ? occ.name : stoneName(game.result.winner);
      if (me >= 0 && winnerSeat === me) return `你赢了！${stoneName(game.result.winner)}五子连珠`;
      return `${who} 获胜 · ${stoneName(game.result.winner)}五子连珠`;
    }
    const turnSeat = seatOfColor(game.turn);
    const occ = lobby.seats[turnSeat];
    if (occ && occ.type === 'bot') return `${occ.name}（AI）思考中…`;
    if (me >= 0 && turnSeat === me) return `轮到你落子（${stoneName(game.turn)}）`;
    return `等待 ${occ ? occ.name : stoneName(game.turn)} 落子（${stoneName(game.turn)}）`;
  }

  function gameHtml() {
    const me = mySeat();
    const isHost = room.conn.isHost;
    const status = gameStatusText();
    const players = lobby ? lobby.seats.map((occ) => {
      const isMe = occ.type === 'human' && occ.uid === room.conn.profile.uid;
      const badge = occ.type === 'bot' ? 'AI 人机' : (occ.type === 'human' && occ.uid === lobby.hostUid ? '房主' : '玩家');
      const active = game && !game.result && game.turn === colorOfSeat(occ.seat);
      return `<div class="online-player ${active ? 'is-active' : ''}">
        ${seatChipHtml(occ, { isMe, badge, sub: occ.seat === 0 ? '黑棋' : '白棋', compact: true })}
      </div>`;
    }).join('') : '';
    const resultOverlay = game && game.result
      ? `<div class="online-result-banner ${game.result.winner === EMPTY ? 'draw' : ''}">
          <b>${game.result.winner === EMPTY ? '平局' : `${escapeHtml((lobby.seats[seatOfColor(game.result.winner)] || {}).name || stoneName(game.result.winner))} 获胜`}</b>
          ${isHost ? `<button class="btn btn-primary btn-sm" id="gm-online-restart" type="button">${icon('refresh')}<span>再来一局</span></button>` : '<span>等待房主重新开始…</span>'}
        </div>`
      : '';
    const controls = isHost
      ? `<button class="btn btn-ghost btn-sm" id="gm-online-restart" type="button">${icon('refresh')}<span>重新开始</span></button>
         <button class="btn btn-ghost btn-sm" id="gm-online-lobby" type="button">${icon('users')}<span>返回大厅</span></button>`
      : '<span class="online-lobby-wait">本局由房主控制开始与重开</span>';
    const dotPlayer = game && game.result ? (game.result.winner || BLACK) : (game ? game.turn : BLACK);
    return `<div class="online-game gm-online">
      <div class="online-players-bar">${players}</div>
      <div class="gm-layout">
        <section class="card gm-board-card">
          <div class="gm-toolbar">
            <div class="gm-modes"><span class="gm-mode active">${icon('link')}<span>联机对局</span></span></div>
            <span class="gm-move-count">${game ? `第 ${game.history.length} 手` : ''}</span>
          </div>
          <div class="gm-status-bar">
            <span class="gm-turn-stone ${dotPlayer === BLACK ? 'black' : 'white'} ${game && game.result ? 'done' : ''}"></span>
            <span class="gm-status-text ${game && game.result ? 'win' : ''}">${escapeHtml(status)}</span>
          </div>
          <div class="gm-board-wrap">
            <div class="gm-board ${!isHost && me < 0 ? 'is-readonly' : ''}" id="gm-online-board" role="grid" aria-label="五子棋棋盘">${game ? boardHtml(game) : ''}</div>
          </div>
          ${resultOverlay}
          <div class="gm-controls">${controls}</div>
          <p class="games-note">${icon('info')} 联机模式：房主权威判定落子与胜负；当前轮到 ${escapeHtml(lobby && game ? ((lobby.seats[seatOfColor(game.turn)] || {}).name || stoneName(game.turn)) : '')}。</p>
        </section>
        <aside class="gm-side">
          <section class="card gm-rules-card">${rulesDetails('五子棋 · 规则速查', rulesHtml(), true)}</section>
        </aside>
      </div>
    </div>`;
  }

  function render() {
    if (!room || !rootEl) return;
    if (!room.conn.active) return;
    if (hostGone && !room.conn.isHost) {
      room.setBody(`<div class="room-notice card">${icon('info')}<div><b>房主已离开房间</b><p>请离开房间后重新创建或加入新的房间。</p></div></div>`);
      return;
    }
    if (phase === 'lobby' || !lobby) {
      room.setBody(lobbyHtml());
    } else {
      room.setBody(gameHtml());
    }
  }

  function clearBotTimer() {
    if (botTimer) { clearTimeout(botTimer); botTimer = null; }
  }

  function scheduleBot() {
    clearBotTimer();
    if (!room || !room.conn.isHost || phase !== 'playing' || !game || game.result) return;
    const turnSeat = seatOfColor(game.turn);
    const occ = seatRoom.snapshot()[turnSeat];
    if (!occ || occ.type !== 'bot') return;
    botTimer = setTimeout(() => {
      botTimer = null;
      if (!room || !room.conn.active || !room.conn.isHost || phase !== 'playing' || !game || game.result) return;
      const curOcc = seatRoom.snapshot()[seatOfColor(game.turn)];
      if (!curOcc || curOcc.type !== 'bot') return;
      const move = chooseAiMove(game.board, game.turn);
      if (!move) {
        game.result = { winner: EMPTY, line: [] };
        publish();
        return;
      }
      tryHostMove(seatOfColor(game.turn), move.x, move.y);
    }, 360);
  }

  function tryHostMove(seat, x, y) {
    if (!room || !room.conn.isHost) return { ok: false };
    if (phase !== 'playing' || !game || game.result) return { ok: false, message: '本局已结束' };
    const color = colorOfSeat(seat);
    if (color !== game.turn) return { ok: false, message: '还没轮到你落子' };
    if (!inBounds(x, y) || game.board[y][x] !== EMPTY) return { ok: false, message: '这里不能落子' };
    game.board[y][x] = color;
    game.history.push({ x, y, player: color });
    const line = checkWin(game.board, x, y, color);
    if (line) game.result = { winner: color, line };
    else if (game.history.length >= SIZE * SIZE) game.result = { winner: EMPTY, line: [] };
    else game.turn = otherStone(color);
    clearBotTimer();
    publish();
    if (!game.result) scheduleBot();
    return { ok: true };
  }

  function startGame() {
    if (!room || !room.conn.isHost) return;
    if (!seatRoom.canStart()) {
      toast('还需要至少一名玩家或开启人机补齐', 'info', 1800);
      return;
    }
    phase = 'playing';
    game = makeGame();
    clearBotTimer();
    publish();
    scheduleBot();
    toast('对局开始，黑棋先行', 'success', 1600);
  }

  function restartGame() {
    if (!room || !room.conn.isHost) return;
    phase = 'playing';
    game = makeGame();
    clearBotTimer();
    publish();
    scheduleBot();
    toast('棋盘已重置，黑棋先行', 'success', 1600);
  }

  function backToLobby() {
    if (!room || !room.conn.isHost) return;
    clearBotTimer();
    phase = 'lobby';
    game = null;
    publish();
  }

  function toggleBotFill() {
    if (!room || !room.conn.isHost) return;
    if (phase === 'playing') return;
    seatRoom.setBotFill(!seatRoom.botFill);
    publish();
  }

  function syncHostGuests(peers) {
    if (!room || !room.conn.isHost || !seatRoom) return;
    let changed = false;
    for (const p of peers) {
      if (!p || p.uid === room.conn.profile.uid) continue;
      if (seatRoom.findHumanSeat(p.uid) < 0) {
        const seat = seatRoom.addGuest({ uid: p.uid, name: p.name, color: p.color });
        if (seat >= 0) changed = true;
      }
    }
    if (changed) {
      if (phase === 'playing' && game && !game.result) {
        const turnSeat = seatOfColor(game.turn);
        const occ = seatRoom.snapshot()[turnSeat];
        if (occ && occ.type === 'human') clearBotTimer();
      }
      publish();
    }
  }

  function onMessage(msg) {
    const conn = room.conn;
    if (!conn.active) return;
    if (conn.isHost) {
      if (msg.kind === 'hello' || msg.kind === 'request-state') {
        broadcast();
      } else if (msg.kind === 'action' && msg.action && msg.action.type === 'move') {
        const seat = seatRoom.findHumanSeat(msg.from);
        if (seat < 0) return;
        const res = tryHostMove(seat, Number(msg.action.x), Number(msg.action.y));
        if (res && res.ok === false && res.message) {
          // 仅本地提示，避免广播噪声
        }
      }
    } else {
      if (msg.kind === 'lobby' && msg.lobby) {
        if (typeof msg.seq === 'number' && msg.seq <= lastLobbySeq) return;
        lastLobbySeq = msg.seq || 0;
        lobby = msg.lobby;
        phase = lobby.phase || 'lobby';
        hostGone = false;
        if (phase === 'lobby') game = null;
        render();
        if (phase === 'playing' && !game) conn.link.send('request-state');
      } else if (msg.kind === 'state' && msg.state) {
        if (typeof msg.seq === 'number' && msg.seq <= lastStateSeq) return;
        lastStateSeq = msg.seq || 0;
        game = msg.state;
        render();
      }
    }
  }

  function onClick(e) {
    if (!room || !room.conn.active || !room.conn.link) return;
    const conn = room.conn;
    const cell = e.target.closest('#gm-online-board .gm-cell');
    if (cell) {
      if (phase !== 'playing' || !game) return;
      if (game.result) {
        toast('本局已结束，等待房主重新开始', 'info', 1600);
        return;
      }
      const x = Number(cell.dataset.x);
      const y = Number(cell.dataset.y);
      if (conn.isHost) {
        const seat = mySeat();
        const res = tryHostMove(seat, x, y);
        if (res && res.ok === false && res.message) toast(res.message, 'info', 1500);
      } else {
        const seat = mySeat();
        if (seat < 0) { toast('当前观战中，无法落子', 'info', 1500); return; }
        if (game.turn !== colorOfSeat(seat)) { toast('还没轮到你落子', 'info', 1500); return; }
        if (game.board[y][x] !== EMPTY) return;
        conn.link.send('action', { action: { type: 'move', x, y } });
      }
      return;
    }
    if (e.target.closest('#gm-online-start')) { if (conn.isHost) startGame(); return; }
    if (e.target.closest('#gm-online-restart')) { if (conn.isHost) restartGame(); return; }
    if (e.target.closest('#gm-online-lobby')) { if (conn.isHost) backToLobby(); return; }
    if (e.target.closest('#gm-online-botfill')) { if (conn.isHost) toggleBotFill(); return; }
  }

  function resetConnState() {
    clearBotTimer();
    if (hostTimer) { clearInterval(hostTimer); hostTimer = null; }
    if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
    seatRoom = null;
    phase = 'lobby';
    game = null;
    lobby = null;
    hostGone = false;
    hostUid = '';
    seqLobby = 0;
    seqState = 0;
    lastLobbySeq = 0;
    lastStateSeq = 0;
  }

  function onConnection(conn) {
    resetConnState();
    if (conn.isHost) {
      hostUid = conn.profile.uid;
      seatRoom = createSeatRoom({
        seatCount: 2, joinOrder: [0, 1], botFill: true, allowBots: true, minHumans: 1,
        botName: () => 'AI·阿弈',
      });
      seatRoom.setHost({ uid: conn.profile.uid, name: conn.profile.name, color: conn.profile.color });
      phase = 'lobby';
      lobby = buildLobby();
      broadcast();
      render();
      hostTimer = setInterval(() => broadcast(), 1300);
    } else {
      lobby = null;
      phase = 'lobby';
      game = null;
      render();
      searchTimer = setTimeout(() => {
        searchTimer = null;
        if (room && room.conn.active && !room.conn.isHost && !lobby) render();
      }, 2200);
    }
  }

  return {
    html: onlinePageHtml('五子棋', '15×15 标准棋盘 · 联机房间 · 缺位人机补齐', '联机'),
    mount(root) {
      rootEl = root;
      room = setupOnlineRoom({
        root,
        gameId: 'gomoku',
        capacity: 2,
        initialCode,
        entry: {
          title: '五子棋',
          subtitle: '创建房间或输入 6 位房间码，与好友在线对弈；空位可由 AI 人机补齐。',
          tag: '联机',
          allowBots: true,
          party: false,
          initialCode: '',
        },
        onConnection,
        onMessage,
        onPeers(peers) {
          if (room && room.conn.isHost) syncHostGuests(peers);
        },
        onPeerLeave(peer) {
          if (!room || !room.conn.isHost || !seatRoom) return;
          const had = seatRoom.findHumanSeat(peer.uid) >= 0;
          const seat = seatRoom.removeGuest(peer.uid, phase === 'playing' && !!game && !game.result);
          if (had && seat >= 0) {
            if (phase === 'playing' && game && !game.result) {
              const turnSeat = seatOfColor(game.turn);
              const occ = seatRoom.snapshot()[turnSeat];
              if (occ && occ.type === 'bot') scheduleBot();
            }
            publish();
          }
        },
        onHostLeft() {
          if (!room || room.conn.isHost) return;
          hostGone = true;
          toast('房主已离开房间', 'error', 2200);
          render();
        },
        onClosed() {
          resetConnState();
        },
      });
      room.mount();
      root.addEventListener('click', onClick);
    },
    destroy() {
      resetConnState();
      if (rootEl) rootEl.removeEventListener('click', onClick);
      if (room) { room.close(); room = null; }
      rootEl = null;
    },
  };
}
