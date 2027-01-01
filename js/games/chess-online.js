// 中国象棋联机：房主权威走棋判定，缺位 / 离房由 AI 人机补齐

import { icon, escapeHtml, toast } from '../ui.js';
import { rulesDetails } from './common.js';
import { onlinePageHtml, setupOnlineRoom, seatChipHtml, seatSummaryText } from './online-common.js';
import { createSeatRoom } from './room.js';
import {
  RED, BLACK, createInitialBoard, legalMovesFrom, isInCheck, hasAnyLegalMove,
  moveNotation, chooseChessAiMove, boardHtml, boardGridSvg, other, sideName, rulesHtml,
} from './chess.js';
import { createClock, clockBarHtml, paintClockBar, clockView, formatClock } from './online-clock.js';

// 计时规则：每步 90 秒、每人 15 分钟，超时判负
const CLOCK_CFG = { stepMs: 90 * 1000, totalMs: 15 * 60 * 1000 };

function makeGame() {
  return {
    board: createInitialBoard(),
    turn: RED,
    moves: [],
    lastMove: null,
    checkSide: null,
    over: false,
    winner: null,
    reason: '',
  };
}

export function createChessOnline(opts = {}) {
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
  let clock = null;
  let clockTimer = null;
  let clockSeenAt = 0;
  let seqClock = 0;
  let lastClockPush = 0;
  let seqLobby = 0;
  let seqState = 0;
  let lastLobbySeq = 0;
  let lastStateSeq = 0;

  function mySeat() {
    if (!room || !lobby) return -1;
    const uid = room.conn.profile.uid;
    const found = lobby.seats.find((s) => s.type === 'human' && s.uid === uid);
    return found ? found.seat : -1;
  }
  function colorOfSeat(seat) { return seat === 0 ? RED : BLACK; }
  function seatOfColor(color) { return color === RED ? 0 : 1; }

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

  function clockSnapshot() {
    return clock ? clock.snapshot() : null;
  }

  /** 当前应显示的计时视图：房主用实时快照，客户端用收到的快照做本地插值。 */
  function clockData() {
    if (room && room.conn.isHost && clock) return clock.snapshot();
    return clockView(game && game.clock, clockSeenAt, Date.now());
  }

  function clockBar() {
    if (phase !== 'playing' || !game) return '';
    return clockBarHtml(clockData(), lobby ? lobby.seats : [], {
      myUid: room && room.conn.profile ? room.conn.profile.uid : '',
      stepLabel: '每步 90 秒',
      totalLabel: '每人 15 分钟',
    });
  }

  function paintClocks() {
    if (!rootEl || !game || phase !== 'playing') return;
    paintClockBar(rootEl, clockData());
  }

  function broadcast() {
    if (!room || !room.conn.active || !room.conn.isHost || !room.conn.link) return;
    lobby = buildLobby();
    room.conn.link.send('lobby', { lobby, seq: ++seqLobby });
    if (phase !== 'lobby' && game) {
      room.conn.link.send('state', { state: { ...game, clock: clockSnapshot() }, seq: ++seqState });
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
        <section class="card">${rulesDetails('中国象棋 · 规则速查', rulesHtml(), true)}</section>
      </div>`;
    }
    const seats = lobby.seats.map((occ) => {
      const isHostSeat = occ.type === 'human' && occ.uid === lobby.hostUid;
      const isMe = occ.type === 'human' && occ.uid === room.conn.profile.uid;
      const roleText = occ.seat === 0 ? '执红 · 先手' : '执黑 · 后手';
      const badge = occ.type === 'bot' ? 'AI 人机' : isHostSeat ? '房主' : '玩家';
      return `<div class="online-seat-card">${seatChipHtml(occ, { isMe, badge, sub: roleText })}</div>`;
    }).join('');
    const unseated = !room.conn.isHost && mySeat() < 0;
    const isHost = room.conn.isHost;
    const controls = isHost
      ? `<button class="btn btn-ghost btn-sm" id="xq-online-botfill" type="button">${icon('bot')}<span>${lobby.botFill ? '空位人机补齐：开' : '空位人机补齐：关'}</span></button>
         <button class="btn btn-primary" id="xq-online-start" type="button"${lobby.canStart ? '' : ' disabled'}>${icon('play')}<span>开始对局</span></button>`
      : `<span class="online-lobby-wait">${icon('info')} 等待房主开始对局…</span>`;
    return `<div class="online-lobby">
      <section class="card online-lobby-card">
        <div class="online-lobby-head">
          <span class="eyebrow">WAITING ROOM</span>
          <h2>中国象棋房间 · 等待开局</h2>
          <p>${isHost
            ? '好友输入房间码加入后接替黑方；开启人机补齐时空位由 AI 自动补上，对局中离房也会转由 AI 接管。'
            : '你已进入房间，房主开始对局后即可走棋。空位可由 AI 人机补齐。'}</p>
          <p class="online-clock-note">⏱ 本房计时：每步 90 秒、每人 15 分钟，步时或局时用完即判负。</p>
        </div>
        <div class="online-seat-grid two">${seats}</div>
        <p class="online-seat-summary">${icon('users')}<span>${seatSummaryText(lobby.seats, lobby.seats.length)}</span></p>
        ${unseated ? '<p class="online-warn">房间已满，当前暂时观战；有人离开后可补位。</p>' : ''}
        <div class="online-lobby-controls">${controls}</div>
      </section>
      <section class="card">${rulesDetails('中国象棋 · 规则速查', rulesHtml(), true)}</section>
    </div>`;
  }

  function statusText() {
    const me = mySeat();
    const meColor = me >= 0 ? colorOfSeat(me) : '';
    if (!game) return '等待对局数据…';
    if (game.over) {
      const winnerSeat = seatOfColor(game.winner);
      const occ = lobby.seats[winnerSeat];
      const who = occ ? occ.name : sideName(game.winner);
      if (me >= 0 && winnerSeat === me) return `你赢了！${game.reason}`;
      return `${who} 胜 · ${game.reason}`;
    }
    const turnSeat = seatOfColor(game.turn);
    const occ = lobby.seats[turnSeat];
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
      ...game,
      selected: sel.selected,
      legalMoves: sel.legalMoves,
    };
    const players = lobby ? lobby.seats.map((occ) => {
      const isMe = occ.type === 'human' && occ.uid === room.conn.profile.uid;
      const badge = occ.type === 'bot' ? 'AI 人机' : (occ.type === 'human' && occ.uid === lobby.hostUid ? '房主' : '玩家');
      const active = game && !game.over && game.turn === colorOfSeat(occ.seat);
      return `<div class="online-player ${active ? 'is-active' : ''}">
        ${seatChipHtml(occ, { isMe, badge, sub: occ.seat === 0 ? '红方' : '黑方', compact: true })}
      </div>`;
    }).join('') : '';
    const status = statusText();
    const logItems = (game.moves || []).slice(-24).map((m, i, arr) => {
      const idx = game.moves.length - arr.length + i + 1;
      return `<li class="xq-log-item"><span class="xq-log-no">${idx}</span>
        <span class="xq-log-side side-${m.side}">${m.side === RED ? '红' : '黑'}</span>
        <span class="xq-log-text">${escapeHtml(m.notation)}</span>
        ${m.capture ? '<span class="xq-log-cap">吃</span>' : ''}</li>`;
    }).join('');
    const resultOverlay = game && game.over
      ? `<div class="online-result-banner ${game.winner === game.turn ? '' : ''}">
          <b>${escapeHtml((lobby.seats[seatOfColor(game.winner)] || {}).name || sideName(game.winner))} 获胜 · ${escapeHtml(game.reason)}</b>
          ${isHost ? `<button class="btn btn-primary btn-sm" id="xq-online-restart" type="button">${icon('refresh')}<span>再来一局</span></button>` : '<span>等待房主重新开始…</span>'}
        </div>`
      : '';
    const controls = isHost
      ? `<button class="btn btn-ghost btn-sm" id="xq-online-restart" type="button">${icon('refresh')}<span>重新开始</span></button>
         <button class="btn btn-ghost btn-sm" id="xq-online-lobby" type="button">${icon('users')}<span>返回大厅</span></button>`
      : '<span class="online-lobby-wait">本局由房主控制开始与重开</span>';
    const dotClass = game && game.over ? 'over' : (game && game.turn === RED ? 'red' : 'black');
    return `<div class="online-game xq-online">
      <div class="online-players-bar">${players}</div>
      ${clockBar()}
      <div class="xq-layout">
        <section class="card xq-board-card">
          <div class="gm-toolbar">
            <div class="gm-modes"><span class="gm-mode active">${icon('link')}<span>联机对局</span></span></div>
            <span class="xq-mode-hint">${game ? `当前：${sideName(game.turn)}` : ''}</span>
          </div>
          <div class="xq-status-bar">
            <div class="xq-status-main">
              <span class="xq-turn-dot ${dotClass}"></span>
              <span class="xq-status-text ${game && game.checkSide === game.turn && !game.over ? 'check' : ''} ${game && game.over ? 'over' : ''}">${escapeHtml(status)}</span>
            </div>
            <span class="xq-move-count">${game ? `第 ${game.moves.length} 步` : ''}</span>
          </div>
          <div class="xq-board-wrap">
            <div class="xq-board ${!isHost && me < 0 ? 'is-readonly' : ''}" id="xq-online-board" role="grid" aria-label="中国象棋棋盘">${boardGridSvg()}${boardHtml(viewState)}</div>
            <span class="xq-river-text left" aria-hidden="true">楚河</span>
            <span class="xq-river-text right" aria-hidden="true">汉界</span>
          </div>
          ${resultOverlay}
          <div class="xq-controls">${controls}</div>
          <p class="games-note">${icon('info')} 联机模式：点击己方棋子查看合法落点，再点击绿点 / 红圈完成走棋；由房主统一判定将军与胜负。计时也由房主推进：每步 90 秒、每人 15 分钟，任一项用完即判负。</p>
        </section>
        <aside class="xq-side">
          <section class="card xq-log-card">
            <div class="xq-log-head">
              <h3>${icon('book')} 棋谱记录</h3>
              <span>${game ? `${game.moves.length} 步` : '0 步'}</span>
            </div>
            <ol class="xq-log" id="xq-online-log">${logItems}</ol>
          </section>
          <section class="card xq-rules-card">${rulesDetails('中国象棋 · 规则速查', rulesHtml(), true)}</section>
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
    const logEl = rootEl.querySelector('#xq-online-log');
    if (logEl) logEl.scrollTop = logEl.scrollHeight;
    paintClocks();
  }

  /** 房主侧：推进计时，超时判负，并按秒校正广播。 */
  function hostClockTick() {
    if (!room || !room.conn.isHost || phase !== 'playing' || !game || !clock) return;
    if (!game.over) {
      const timeout = clock.tick(Date.now());
      if (timeout) { endByTimeout(timeout); return; }
      const now = Date.now();
      if (now - lastClockPush >= 900) {
        lastClockPush = now;
        if (room.conn.link && room.conn.active) {
          room.conn.link.send('clock', { clock: clockSnapshot(), seq: ++seqClock });
        }
      }
    }
    paintClocks();
  }

  function endByTimeout(result) {
    if (!game || game.over) return;
    const loserSeat = result.expired === 1 ? 1 : 0;
    const winnerColor = loserSeat === 0 ? BLACK : RED;
    game.over = true;
    game.winner = winnerColor;
    game.reason = result.reason === 'total' ? '局时耗尽判负' : '步时超时判负';
    game.clock = clockSnapshot();
    clearBotTimer();
    publish();
    const me = mySeat();
    if (me >= 0) {
      const won = winnerColor === colorOfSeat(me);
      toast(won ? `对方${result.reason === 'total' ? '局时耗尽' : '步时超时'}，你赢了！` : `你的${result.reason === 'total' ? '局时耗尽' : '步时超时'}，本局判负`, won ? 'success' : 'error', 3400);
    }
  }

  function clearBotTimer() {
    if (botTimer) { clearTimeout(botTimer); botTimer = null; }
  }

  function scheduleBot() {
    clearBotTimer();
    if (!room || !room.conn.isHost || phase !== 'playing' || !game || game.over) return;
    const turnSeat = seatOfColor(game.turn);
    const occ = seatRoom.snapshot()[turnSeat];
    if (!occ || occ.type !== 'bot') return;
    botTimer = setTimeout(() => {
      botTimer = null;
      if (!room || !room.conn.active || !room.conn.isHost || phase !== 'playing' || !game || game.over) return;
      const curOcc = seatRoom.snapshot()[seatOfColor(game.turn)];
      if (!curOcc || curOcc.type !== 'bot') return;
      const move = chooseChessAiMove(game.board, game.turn);
      if (!move) return;
      tryHostMove(move.from, move.to);
    }, 420);
  }

  function tryHostMove(from, to) {
    if (!room || !room.conn.isHost) return { ok: false };
    if (phase !== 'playing' || !game || game.over) return { ok: false, message: '本局已结束' };
    if (clock) {
      const timeout = clock.tick(Date.now());
      if (timeout) { endByTimeout(timeout); return { ok: false, message: '本步已超时' }; }
    }
    const piece = game.board[from.y] && game.board[from.y][from.x];
    if (!piece) return { ok: false, message: '请选择己方棋子' };
    if (piece.side !== game.turn) return { ok: false, message: '还没轮到这一方走棋' };
    const legal = legalMovesFrom(game.board, from.x, from.y);
    if (!legal.some((m) => m.x === to.x && m.y === to.y)) return { ok: false, message: '不能走到这里' };
    const captured = game.board[to.y][to.x];
    game.board[to.y][to.x] = piece;
    game.board[from.y][from.x] = null;
    const notation = moveNotation(piece, from, to);
    game.moves.push({ side: piece.side, notation, capture: !!captured });
    game.lastMove = { from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y } };
    sel = { selected: null, legalMoves: [] };
    const mover = piece.side;
    const opp = other(mover);
    const oppInCheck = isInCheck(game.board, opp);
    const oppHasMove = hasAnyLegalMove(game.board, opp);
    game.turn = opp;
    game.checkSide = oppInCheck ? opp : null;
    if (!oppHasMove) {
      game.over = true;
      game.winner = mover;
      game.reason = oppInCheck ? '将死' : '困毙';
    } else {
      game.over = false;
      game.winner = null;
      game.reason = '';
    }
    clearBotTimer();
    if (clock) {
      if (game.over) clock.stop();
      else clock.start(seatOfColor(game.turn));
    }
    publish();
    if (!game.over) scheduleBot();
    if (game.over) {
      const me = mySeat();
      if (me >= 0) {
        const won = game.winner === colorOfSeat(me);
        toast(won ? `你赢了！${game.reason}` : `对方获胜（${game.reason}）`, won ? 'success' : 'error', 3000);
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
    clock = createClock(CLOCK_CFG);
    clock.start(0);
    clockSeenAt = Date.now();
    lastClockPush = 0;
    clearBotTimer();
    publish();
    scheduleBot();
    toast('对局开始，红方先行（每步 90 秒 · 每人 15 分钟）', 'success', 2200);
  }

  function restartGame() {
    if (!room || !room.conn.isHost) return;
    phase = 'playing';
    game = makeGame();
    sel = { selected: null, legalMoves: [] };
    clock = createClock(CLOCK_CFG);
    clock.start(0);
    clockSeenAt = Date.now();
    lastClockPush = 0;
    clearBotTimer();
    publish();
    scheduleBot();
    toast('棋盘已重置，红方先行，计时重新开始', 'success', 1900);
  }

  function backToLobby() {
    if (!room || !room.conn.isHost) return;
    clearBotTimer();
    if (clock) { clock.stop(); clock = null; }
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
    if (changed) {
      if (phase === 'playing' && game && !game.over) {
        const occ = seatRoom.snapshot()[seatOfColor(game.turn)];
        if (occ && occ.type === 'human') clearBotTimer();
      }
      publish();
    }
  }

  function selectLocal(x, y) {
    const piece = game.board[y] && game.board[y][x];
    if (!piece) return;
    const moves = legalMovesFrom(game.board, x, y);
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
        clockSeenAt = Date.now();
        sel = { selected: null, legalMoves: [] };
        render();
      } else if (msg.kind === 'clock' && msg.clock) {
        clockSeenAt = Date.now();
        if (game) game.clock = msg.clock;
        if (game && msg.clock.expired >= 0) render();
        else paintClocks();
      }
    }
  }

  function onClick(e) {
    if (!room || !room.conn.active || !room.conn.link) return;
    const conn = room.conn;
    const cell = e.target.closest('#xq-online-board .xq-cell');
    if (cell) {
      if (phase !== 'playing' || !game) return;
      if (game.over) { toast('本局已结束，等待房主重新开始', 'info', 1600); return; }
      const x = Number(cell.dataset.x);
      const y = Number(cell.dataset.y);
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
      return;
    }
    if (e.target.closest('#xq-online-start')) { if (conn.isHost) startGame(); return; }
    if (e.target.closest('#xq-online-restart')) { if (conn.isHost) restartGame(); return; }
    if (e.target.closest('#xq-online-lobby')) { if (conn.isHost) backToLobby(); return; }
    if (e.target.closest('#xq-online-botfill')) { if (conn.isHost) toggleBotFill(); return; }
  }

  function resetConnState() {
    clearBotTimer();
    if (hostTimer) { clearInterval(hostTimer); hostTimer = null; }
    if (clockTimer) { clearInterval(clockTimer); clockTimer = null; }
    clock = null;
    clockSeenAt = 0;
    seqClock = 0;
    lastClockPush = 0;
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
  }

  function onConnection(conn) {
    resetConnState();
    if (conn.isHost) {
      hostUid = conn.profile.uid;
      seatRoom = createSeatRoom({
        seatCount: 2, joinOrder: [0, 1], botFill: true, allowBots: true, minHumans: 1,
        botName: () => 'AI·象',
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
    // 双方都跑一个 250ms 的时钟刷新：房主推进并广播，客人只做本地插值展示
    clockTimer = setInterval(() => {
      if (!room || !room.conn.active) return;
      if (room.conn.isHost) hostClockTick();
      else paintClocks();
    }, 250);
  }

  return {
    html: onlinePageHtml('中国象棋', '红先黑后 · 联机房间 · 缺位人机补齐', '联机'),
    mount(root) {
      rootEl = root;
      room = setupOnlineRoom({
        root,
        gameId: 'chess',
        capacity: 2,
        initialCode,
        entry: {
          title: '中国象棋',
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
