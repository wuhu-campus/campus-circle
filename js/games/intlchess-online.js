// 国际象棋联机：房主权威走棋判定，缺位 / 离房由 AI 人机补齐

import { icon, escapeHtml, toast } from '../ui.js';
import { rulesDetails } from './common.js';
import { onlinePageHtml, setupOnlineRoom, seatChipHtml, seatSummaryText } from './online-common.js';
import { createSeatRoom } from './room.js';
import {
  WHITE, BLACK, newGame, applyMove, legalMovesFrom,
  chooseIntlAiMove, boardHtml, boardShellHtml, sideName, rulesHtml,
} from './intlchess.js';

function makeGame() {
  const g = newGame();
  return g;
}

function colorOfSeat(seat) { return seat === 0 ? WHITE : BLACK; }
function seatOfColor(color) { return color === WHITE ? 0 : 1; }

export function createIntlChessOnline(opts = {}) {
  const initialCode = opts.initialCode || '';
  let room = null;
  let rootEl = null;
  let seatRoom = null;
  let phase = 'lobby';
  let game = null;
  let lobby = null;
  let sel = { selected: null, legalMoves: [] };
  let hostGone = false;
  let hostUid = '';
  let hostTimer = null;
  let botTimer = null;
  let seqLobby = 0;
  let seqState = 0;
  let lastLobbySeq = 0;
  let lastStateSeq = 0;
  let clickBoundEl = null;

  function mySeat() {
    if (!room || !lobby) return -1;
    const uid = room.conn.profile.uid;
    const found = lobby.seats.find((s) => s.type === 'human' && s.uid === uid);
    return found ? found.seat : -1;
  }

  function myFlip() {
    // 执黑的一方看到的是翻转棋盘（黑方在下）
    return mySeat() === 1;
  }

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
    lobby = buildLobby();
    room.conn.link.send('lobby', { lobby, seq: ++seqLobby });
    if (phase !== 'lobby' && game) {
      room.conn.link.send('state', { state: game, seq: ++seqState });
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
        <section class="card">${rulesDetails('国际象棋 · 规则速查', rulesHtml(), true)}</section>
      </div>`;
    }
    const seats = lobby.seats.map((occ) => {
      const isHostSeat = occ.type === 'human' && occ.uid === lobby.hostUid;
      const isMe = occ.type === 'human' && occ.uid === room.conn.profile.uid;
      const roleText = occ.seat === 0 ? '执白 · 先手' : '执黑 · 后手';
      const badge = occ.type === 'bot' ? 'AI 人机' : isHostSeat ? '房主' : '玩家';
      return `<div class="online-seat-card">${seatChipHtml(occ, { isMe, badge, sub: roleText })}</div>`;
    }).join('');
    const unseated = !room.conn.isHost && mySeat() < 0;
    const isHost = room.conn.isHost;
    const controls = isHost
      ? `<button class="btn btn-ghost btn-sm" id="ic-online-botfill" type="button">${icon('bot')}<span>${lobby.botFill ? '空位人机补齐：开' : '空位人机补齐：关'}</span></button>
         <button class="btn btn-primary" id="ic-online-start" type="button"${lobby.canStart ? '' : ' disabled'}>${icon('play')}<span>开始对局</span></button>`
      : `<span class="online-lobby-wait">${icon('info')} 等待房主开始对局…</span>`;
    return `<div class="online-lobby">
      <section class="card online-lobby-card">
        <div class="online-lobby-head">
          <span class="eyebrow">WAITING ROOM</span>
          <h2>国际象棋房间 · 等待开局</h2>
          <p>${isHost
            ? '好友输入房间码加入后接替黑方；开启人机补齐时空位由 AI 自动补上，对局中离房也会转由 AI 接管。'
            : '你已进入房间，房主开始对局后即可走棋。空位可由 AI 人机补齐。'}</p>
        </div>
        <div class="online-seat-grid two">${seats}</div>
        <p class="online-seat-summary">${icon('users')}<span>${seatSummaryText(lobby.seats, lobby.seats.length)}</span></p>
        ${unseated ? '<p class="online-warn">房间已满，当前暂时观战；有人离开后可补位。</p>' : ''}
        <div class="online-lobby-controls">${controls}</div>
      </section>
      <section class="card">${rulesDetails('国际象棋 · 规则速查', rulesHtml(), true)}</section>
    </div>`;
  }

  function statusText() {
    const me = mySeat();
    const meColor = me >= 0 ? colorOfSeat(me) : '';
    if (!game) return '等待对局数据…';
    if (game.over) {
      const occ = lobby.seats[seatOfColor(game.winner)];
      if (!game.winner) return `和棋 · ${game.reason}`;
      const who = occ ? occ.name : sideName(game.winner);
      if (me >= 0 && game.winner === meColor) return `你赢了！${game.reason}`;
      return `${who} 胜 · ${game.reason}`;
    }
    const occ = lobby.seats[seatOfColor(game.turn)];
    if (occ && occ.type === 'bot') return `${occ.name}（AI）思考中…`;
    if (me >= 0 && game.turn === meColor) {
      if (game.checkSide === game.turn) return '你被将军！请应将';
      return `轮到你走棋（${sideName(game.turn)}）`;
    }
    if (game.checkSide === game.turn) return `${occ ? occ.name : sideName(game.turn)} 被将军！`;
    return `等待 ${occ ? occ.name : sideName(game.turn)} 走棋（${sideName(game.turn)}）`;
  }

  function gameHtml() {
    const isHost = room.conn.isHost;
    const me = mySeat();
    const viewState = {
      board: game.board,
      selected: sel.selected,
      legalMoves: sel.legalMoves,
      lastMove: game.lastMove,
      checkSide: game.checkSide,
      over: game.over,
      flip: myFlip(),
    };
    const players = lobby ? lobby.seats.map((occ) => {
      const isMe = occ.type === 'human' && occ.uid === room.conn.profile.uid;
      const badge = occ.type === 'bot' ? 'AI 人机' : (occ.type === 'human' && occ.uid === lobby.hostUid ? '房主' : '玩家');
      const active = game && !game.over && game.turn === colorOfSeat(occ.seat);
      return `<div class="online-player ${active ? 'is-active' : ''}">
        ${seatChipHtml(occ, { isMe, badge, sub: occ.seat === 0 ? '白方' : '黑方', compact: true })}
      </div>`;
    }).join('') : '';
    const status = statusText();
    const moves = (game && game.moves) || [];
    const logItems = moves.slice(-24).map((m, i, arr) => {
      const idx = moves.length - arr.length + i + 1;
      return `<li class="ic-log-item"><span class="ic-log-no">${Math.floor(idx / 2) + 1}${idx % 2 ? '.' : '…'}</span>
        <span class="ic-log-side side-${m.side}">${m.side === WHITE ? '白' : '黑'}</span>
        <span class="ic-log-text">${escapeHtml(m.notation)}</span>
        ${m.capture ? '<span class="ic-log-cap">吃</span>' : ''}</li>`;
    }).join('');
    const resultName = game && game.over && game.winner ? ((lobby.seats[seatOfColor(game.winner)] || {}).name || sideName(game.winner)) : '';
    const resultOverlay = game && game.over
      ? `<div class="online-result-banner">
          <b>${game.winner ? `${escapeHtml(resultName)} 获胜 · ${escapeHtml(game.reason)}` : `和棋 · ${escapeHtml(game.reason)}`}</b>
          ${isHost ? `<button class="btn btn-primary btn-sm" id="ic-online-restart" type="button">${icon('refresh')}<span>再来一局</span></button>` : '<span>等待房主重新开始…</span>'}
        </div>`
      : '';
    const controls = isHost
      ? `<button class="btn btn-ghost btn-sm" id="ic-online-restart" type="button">${icon('refresh')}<span>重新开始</span></button>
         <button class="btn btn-ghost btn-sm" id="ic-online-lobby" type="button">${icon('users')}<span>返回大厅</span></button>`
      : '<span class="online-lobby-wait">本局由房主控制开始与重开</span>';
    const dotClass = game && game.over ? 'over' : (game && game.turn === WHITE ? 'white' : 'black');
    return `<div class="online-game ic-online">
      <div class="online-players-bar">${players}</div>
      <div class="ic-layout">
        <section class="card ic-board-card">
          <div class="gm-toolbar">
            <div class="gm-modes"><span class="gm-mode active">${icon('link')}<span>联机对局</span></span></div>
            <span class="ic-mode-hint">${game ? `当前：${sideName(game.turn)}` : ''}</span>
          </div>
          <div class="ic-status-bar">
            <div class="ic-status-main">
              <span class="ic-turn-dot ${dotClass}"></span>
              <span class="ic-status-text ${game && game.checkSide === game.turn && !game.over ? 'check' : ''} ${game && game.over ? 'over' : ''}">${escapeHtml(status)}</span>
            </div>
            <span class="ic-move-count">${game ? `第 ${game.fullmove} 回合 · ${game.moves.length} 步` : ''}</span>
          </div>
          ${boardShellHtml(viewState, { id: 'ic-online-board' })}
          ${resultOverlay}
          <div class="ic-controls">${controls}</div>
          <p class="games-note">${icon('info')} 联机模式：点击己方棋子查看合法落点，再点击圆点 / 圆环完成走棋；由房主统一判定将军与胜负。执黑的一方棋盘会自动翻转。</p>
        </section>
        <aside class="ic-side">
          <section class="card ic-log-card">
            <div class="ic-log-head">
              <h3>${icon('book')} 棋谱记录</h3>
              <span>${moves.length} 步</span>
            </div>
            <ol class="ic-log" id="ic-online-log">${logItems}</ol>
          </section>
          <section class="card ic-rules-card">${rulesDetails('国际象棋 · 规则速查', rulesHtml(), true)}</section>
        </aside>
      </div>
    </div>`;
  }

  function render() {
    if (!room || !rootEl || !room.conn.active) return;
    if (hostGone && !room.conn.isHost) {
      room.setBody(`<div class="room-notice card">${icon('info')}<div><b>房主已离开房间</b><p>请离开房间后重新创建或加入新的房间。</p></div></div>`);
      return;
    }
    if (phase === 'lobby' || !lobby) room.setBody(lobbyHtml());
    else room.setBody(gameHtml());
    const logEl = rootEl.querySelector('#ic-online-log');
    if (logEl) logEl.scrollTop = logEl.scrollHeight;
    bindBoard();
  }

  function clearBotTimer() {
    if (botTimer) { clearTimeout(botTimer); botTimer = null; }
  }

  function scheduleBot() {
    clearBotTimer();
    if (!room || !room.conn.isHost || phase !== 'playing' || !game || game.over) return;
    const occ = seatRoom.snapshot()[seatOfColor(game.turn)];
    if (!occ || occ.type !== 'bot') return;
    botTimer = setTimeout(() => {
      botTimer = null;
      if (!room || !room.conn.active || !room.conn.isHost || phase !== 'playing' || !game || game.over) return;
      const cur = seatRoom.snapshot()[seatOfColor(game.turn)];
      if (!cur || cur.type !== 'bot') return;
      const move = chooseIntlAiMove(game, game.turn, 'hard');
      if (!move) return;
      tryHostMove(move.from, move.to);
    }, 460);
  }

  function tryHostMove(from, to) {
    if (!room || !room.conn.isHost) return { ok: false };
    if (phase !== 'playing' || !game || game.over) return { ok: false, message: '本局已结束' };
    const res = applyMove(game, from, to);
    if (!res.ok) return res;
    sel = { selected: null, legalMoves: [] };
    clearBotTimer();
    publish();
    if (!game.over) scheduleBot();
    if (game.over) {
      const me = mySeat();
      if (me >= 0) {
        const won = game.winner === colorOfSeat(me);
        toast(game.winner ? (won ? `你赢了！${game.reason}` : `对方获胜（${game.reason}）`) : `和棋 · ${game.reason}`, game.winner ? (won ? 'success' : 'error') : 'info', 3000);
      }
    }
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
    sel = { selected: null, legalMoves: [] };
    clearBotTimer();
    publish();
    scheduleBot();
    toast('对局开始，白方先行', 'success', 1600);
  }

  function restartGame() {
    if (!room || !room.conn.isHost) return;
    phase = 'playing';
    game = makeGame();
    sel = { selected: null, legalMoves: [] };
    clearBotTimer();
    publish();
    scheduleBot();
    toast('棋盘已重置，白方先行', 'success', 1600);
  }

  function backToLobby() {
    if (!room || !room.conn.isHost) return;
    clearBotTimer();
    phase = 'lobby';
    game = null;
    sel = { selected: null, legalMoves: [] };
    publish();
  }

  function toggleBotFill() {
    if (!room || !room.conn.isHost || phase === 'playing') return;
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
    if (changed) publish();
  }

  function selectLocal(x, y) {
    const piece = game.board[y] && game.board[y][x];
    if (!piece) return;
    const moves = legalMovesFrom(game, x, y);
    sel = { selected: { x, y }, legalMoves: moves };
    if (!moves.length) toast('这个棋子暂时无处可走', 'info', 1500);
    render();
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
        if (game && game.turn !== colorOfSeat(seat)) return;
        const from = msg.action.from || {};
        const to = msg.action.to || {};
        tryHostMove({ x: Number(from.x), y: Number(from.y) }, { x: Number(to.x), y: Number(to.y) });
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
        sel = { selected: null, legalMoves: [] };
        render();
      }
    }
  }

  function onBoardClick(e) {
    const conn = room && room.conn;
    if (!conn || !conn.active || !conn.link) return;
    if (phase !== 'playing' || !game) return;
    if (game.over) { toast('本局已结束，等待房主重新开始', 'info', 1600); return; }
    const x = Number(e.currentTarget.dataset.x);
    const y = Number(e.currentTarget.dataset.y);
    const seat = mySeat();
    if (seat < 0) { toast('当前观战中，无法走棋', 'info', 1500); return; }
    const myColor = colorOfSeat(seat);
    if (game.turn !== myColor) {
      toast(`现在是${sideName(game.turn)}走棋`, 'info', 1500);
      return;
    }
    const piece = game.board[y] && game.board[y][x];
    if (sel.selected) {
      const target = sel.legalMoves.find((m) => m.x === x && m.y === y);
      if (target) {
        if (conn.isHost) {
          tryHostMove(sel.selected, { x, y });
        } else {
          conn.link.send('action', { action: { type: 'move', from: { ...sel.selected }, to: { x, y } } });
          sel = { selected: null, legalMoves: [] };
          render();
        }
        return;
      }
      if (piece && piece.side === game.turn) { selectLocal(x, y); return; }
      sel = { selected: null, legalMoves: [] };
      render();
      return;
    }
    if (!piece) return;
    if (piece.side !== game.turn) { toast(`现在是${sideName(game.turn)}走棋`, 'info', 1500); return; }
    selectLocal(x, y);
  }

  // 每次 setBody 都会重建 DOM，因此把点击监听挂到棋盘容器上（容器重建后重挂）
  function bindBoard() {
    const el = rootEl && rootEl.querySelector('#ic-online-board');
    if (!el || el === clickBoundEl) return;
    el.addEventListener('click', (e) => {
      const cell = e.target.closest('.ic-sq');
      if (!cell) return;
      onBoardClick({ currentTarget: cell });
    });
    clickBoundEl = el;
  }

  function onClick(e) {
    if (!room || !room.conn.active) return;
    const conn = room.conn;
    if (e.target.closest('#ic-online-start')) { if (conn.isHost) startGame(); return; }
    if (e.target.closest('#ic-online-restart')) { if (conn.isHost) restartGame(); return; }
    if (e.target.closest('#ic-online-lobby')) { if (conn.isHost) backToLobby(); return; }
    if (e.target.closest('#ic-online-botfill')) { if (conn.isHost) toggleBotFill(); return; }
  }

  function resetConnState() {
    clearBotTimer();
    if (hostTimer) { clearInterval(hostTimer); hostTimer = null; }
    seatRoom = null;
    phase = 'lobby';
    game = null;
    lobby = null;
    sel = { selected: null, legalMoves: [] };
    hostGone = false;
    hostUid = '';
    seqLobby = 0;
    seqState = 0;
    lastLobbySeq = 0;
    lastStateSeq = 0;
    clickBoundEl = null;
  }

  function onConnection(conn) {
    resetConnState();
    if (conn.isHost) {
      hostUid = conn.profile.uid;
      seatRoom = createSeatRoom({
        seatCount: 2, joinOrder: [0, 1], botFill: true, allowBots: true, minHumans: 1,
        botName: () => 'AI·棋',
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
    }
  }

  return {
    html: onlinePageHtml('国际象棋', '白先黑后 · 联机房间 · 缺位人机补齐', '联机'),
    mount(root) {
      rootEl = root;
      room = setupOnlineRoom({
        root,
        gameId: 'intlchess',
        capacity: 2,
        initialCode,
        entry: {
          title: '国际象棋',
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
          const seat = seatRoom.removeGuest(peer.uid, phase === 'playing' && !!game && !game.over);
          if (had && seat >= 0) {
            if (phase === 'playing' && game && !game.over) {
              const occ = seatRoom.snapshot()[seatOfColor(game.turn)];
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
