// 掼蛋联机：四人两副牌，房主权威发牌 / 出牌 / 升级结算，缺位与离房由 AI 接管

import { icon, escapeHtml, toast } from '../ui.js';
import { rulesDetails, shuffle, seatAvatarHtml } from './common.js';
import { onlinePageHtml, setupOnlineRoom, seatChipHtml, seatSummaryText } from './online-common.js';
import { createSeatRoom } from './room.js';
import { cardHtml, cardBackHtml, enableCardDragSelect, fitHandSpacing } from './cards.js';
import {
  createGuandanDeck, sortGuandanHand, isWildCard, evaluateGuandan,
  canBeatGuandan, generateGuandanCandidates, chooseGuandanMove, isBombInfo,
} from './guandan-engine.js';
import { rulesHtml } from './guandan.js';

const LEVEL_LABEL = {
  2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
  11: 'J', 12: 'Q', 13: 'K', 14: 'A',
};
const SEAT_AVATARS = ['🙋', '🧑‍🎓', '👧', '🧑‍🎤'];

function levelText(rank) {
  return LEVEL_LABEL[rank] || String(rank);
}
function teamOf(seat) { return seat % 2; }
function activeSeats(state) {
  return [0, 1, 2, 3].filter((p) => state.hands[p].length > 0);
}
function nextActiveSeat(state, from) {
  for (let i = 1; i <= 4; i++) {
    const p = (from + i) % 4;
    if (state.hands[p].length > 0) return p;
  }
  return -1;
}
function makeGame() {
  return {
    phase: 'play',
    hands: [[], [], [], []],
    levels: [2, 2],
    activeTeam: 0,
    levelRank: 2,
    round: 1,
    leader: 0,
    current: 0,
    lastPlay: null,
    passes: 0,
    finished: [],
    actions: ['', '', '', ''],
    log: [],
    roundResult: null,
    matchWinner: null,
    stats: { rounds: 0, wins: 0, losses: 0 },
    roundSeq: 1,
  };
}

export function createGuandanOnline(opts = {}) {
  const initialCode = opts.initialCode || '';
  let room = null;
  let rootEl = null;
  let seatRoom = null;
  let phase = 'lobby';
  let game = null;
  let lobby = null;
  let selected = new Set();
  let hostGone = false;
  let hostUid = '';
  let hostTimer = null;
  let botTimer = null;
  let seqLobby = 0;
  let seqState = 0;
  let lastLobbySeq = 0;
  let lastStateSeq = 0;
  let lastOverSeq = 0;
  let resizeHandler = null;

  function mySeat() {
    if (!room || !lobby) return -1;
    const uid = room.conn.profile.uid;
    const found = lobby.seats.find((s) => s.type === 'human' && s.uid === uid);
    return found ? found.seat : -1;
  }
  function occOf(seat) {
    if (lobby && lobby.seats[seat]) return lobby.seats[seat];
    return { seat, type: 'bot', uid: '', name: `AI·座位${seat + 1}`, color: seat % 8 };
  }
  function nameOf(seat) { return occOf(seat).name || `座位 ${seat + 1}`; }
  function shortName(seat) {
    if (mySeat() === seat) return '你';
    return Array.from(nameOf(seat)).slice(0, 6).join('');
  }
  function isMyTeammate(seat) {
    const me = mySeat();
    return me >= 0 && seat !== me && teamOf(seat) === teamOf(me);
  }
  function relTeamLabel(team) {
    const me = mySeat();
    if (me >= 0) return teamOf(me) === team ? '我方' : '对方';
    return team === 0 ? 'A 队' : 'B 队';
  }
  function relRoleLabel(seat) {
    const me = mySeat();
    if (me < 0) return `座位 ${seat + 1}`;
    if (seat === me) return '你';
    if (isMyTeammate(seat)) return '搭档';
    return '对手';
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

  function addLog(text) {
    if (!game) return;
    game.log.unshift(text);
    if (game.log.length > 50) game.log.length = 50;
  }

  function clearBotTimer() {
    if (botTimer) { clearTimeout(botTimer); botTimer = null; }
  }

  // ---------- 大厅 ----------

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
        <section class="card">${rulesDetails('掼蛋 · 规则速查', rulesHtml(), true)}</section>
      </div>`;
    }
    const seatRoles = ['1 号位 · 先手', '2 号位 · 右家', '3 号位 · 对家', '4 号位 · 左家'];
    const seats = lobby.seats.map((occ) => {
      const isHostSeat = occ.type === 'human' && occ.uid === lobby.hostUid;
      const isMe = occ.type === 'human' && occ.uid === room.conn.profile.uid;
      const badge = occ.type === 'bot' ? 'AI 人机' : isHostSeat ? '房主' : '玩家';
      const team = teamOf(occ.seat);
      return `<div class="online-seat-card">${seatChipHtml(occ, {
        isMe, badge,
        sub: `${seatRoles[occ.seat]} · ${mySeat() >= 0 ? (teamOf(mySeat()) === team ? '我方' : '对方') : (team === 0 ? 'A 队' : 'B 队')}`,
      })}</div>`;
    }).join('');
    const unseated = !room.conn.isHost && mySeat() < 0;
    const isHost = room.conn.isHost;
    const controls = isHost
      ? `<button class="btn btn-ghost btn-sm" id="gd-online-botfill" type="button">${icon('bot')}<span>${lobby.botFill ? '空位人机补齐：开' : '空位人机补齐：关'}</span></button>
         <button class="btn btn-primary" id="gd-online-start" type="button"${lobby.canStart ? '' : ' disabled'}>${icon('play')}<span>开始比赛</span></button>`
      : `<span class="online-lobby-wait">${icon('info')} 等待房主开始比赛…</span>`;
    return `<div class="online-lobby">
      <section class="card online-lobby-card">
        <div class="online-lobby-head">
          <span class="eyebrow">WAITING ROOM</span>
          <h2>掼蛋房间 · 等待开局</h2>
          <p>${isHost
            ? '四人两副牌，座位 0 与 2 一队、1 与 3 一队，首位加入的客人会坐到你的对家。开启人机补齐时空位由 AI 补齐，对局中离房也会转由 AI 接管。'
            : '你已进入房间，房主开始比赛后即可出牌。空位可由 AI 人机补齐。'}</p>
        </div>
        <div class="online-seat-grid four">${seats}</div>
        <p class="online-seat-summary">${icon('users')}<span>${seatSummaryText(lobby.seats, lobby.seats.length)}</span></p>
        ${unseated ? '<p class="online-warn">房间已满，当前暂时观战；有人离开后可补位。</p>' : ''}
        <div class="online-lobby-controls">${controls}</div>
      </section>
      <section class="card">${rulesDetails('掼蛋 · 规则速查', rulesHtml(), true)}</section>
    </div>`;
  }

  // ---------- 对局视图 ----------

  function seatStatusText(seat) {
    if (game.phase === 'over') {
      const pos = game.finished.indexOf(seat);
      return pos >= 0 ? `第 ${pos + 1} 名` : '';
    }
    if (game.hands[seat].length === 0) return '已出完';
    if (game.current === seat) return occOf(seat).type === 'bot' ? '思考中…' : '行动中';
    return '等待';
  }

  function renderSeatHtml(seat) {
    const occ = occOf(seat);
    const team = teamOf(seat);
    const role = relRoleLabel(seat);
    const active = game.phase === 'play' && game.current === seat && game.hands[seat].length > 0;
    const action = game.actions[seat] || '';
    const count = game.hands[seat].length;
    const backs = Array.from({ length: Math.min(3, Math.max(0, count)) }, () => cardBackHtml({ className: 'pc-xs' })).join('');
    const avatarCell = occ.type === 'bot'
      ? seatAvatarHtml(null, { bot: true, cls: 'gd-avatar' })
      : seatAvatarHtml({ nickname: occ.name, color: occ.color, avatar: occ.avatar || '' }, { cls: 'gd-avatar has-photo' });
    return `<div class="gd-seat-info">
        ${avatarCell}
        <div class="gd-seat-name">
          <b>${escapeHtml(nameOf(seat))}${occ.type === 'bot' ? ' · AI' : ''}</b>
          <span class="gd-role ${team === (mySeat() >= 0 ? teamOf(mySeat()) : 0) ? 'us' : 'them'}">${role} · ${relTeamLabel(team)}</span>
        </div>
      </div>
      <div class="gd-seat-mid">
        <div class="gd-mini-backs">${backs}</div>
        <span class="gd-count-badge">${count} 张</span>
      </div>
      <div class="gd-seat-foot">
        <span class="gd-turn-chip ${active ? 'active' : ''}">${seatStatusText(seat)}</span>
        ${action ? `<span class="gd-action-bubble">${escapeHtml(action)}</span>` : ''}
      </div>`;
  }

  function renderCenter() {
    const me = mySeat();
    const bottom = me >= 0 ? me : 0;
    const r = game.roundResult;
    if (game.phase === 'over' && r) {
      const medals = ['🥇', '🥈', '🥉', '4️⃣'];
      const rows = r.finishOrder.map((seat, idx) => `<div class="gd-rank-item ${teamOf(seat) === (me >= 0 ? teamOf(me) : 0) ? 'us' : 'them'}">
          <span class="gd-rank-medal">${medals[idx]}</span>
          <span class="gd-rank-name">${escapeHtml(shortName(seat))}</span>
          <span class="gd-rank-team">${relTeamLabel(teamOf(seat))}</span>
        </div>`).join('');
      const title = r.matchOver
        ? `${relTeamLabel(r.matchWinner)}赢得整场比赛！`
        : `${relTeamLabel(r.winnerTeam)}本局获胜${r.doubleDown ? ' · 双下' : ''}`;
      const sub = r.matchOver
        ? `级牌 ${levelText(r.oldLevel)} → ${levelText(r.newLevel)}（A）`
        : `级牌 ${levelText(r.oldLevel)} → ${levelText(r.newLevel)} · 升级 +${r.inc}${r.doubleDown ? ' · 双下' : ''}`;
      return `<div class="gd-result ${teamOf(r.finishOrder[0]) === (me >= 0 ? teamOf(me) : 0) ? 'us' : 'them'}">
        <div class="gd-result-title">${icon('trophy')} ${escapeHtml(title)}</div>
        <div class="gd-result-sub">${escapeHtml(sub)}</div>
        <div class="gd-rank-list">${rows}</div>
        <div class="gd-result-foot">${relTeamLabel(0)}胜 ${game.stats.wins} 局 · ${relTeamLabel(1)}胜 ${game.stats.losses} 局</div>
      </div>`;
    }
    const last = game.lastPlay;
    let status = '';
    if (me >= 0 && game.current === me) {
      status = game.hands[me].length === 0
        ? '你已出完手牌，等待本局结束'
        : (last ? `轮到你出牌 · 需管上 ${shortName(last.player)} 的${last.info.label}` : '轮到你自由领出');
    } else if (me < 0) {
      status = `观战中 · ${nameOf(game.current)} 行动中`;
    } else {
      const occ = occOf(game.current);
      status = `${nameOf(game.current)} ${occ.type === 'bot' ? '思考中' : '行动中'}…`;
    }
    const trickHtml = last
      ? `<div class="gd-trick-label"><b>${escapeHtml(shortName(last.player))}</b> 出牌 · ${escapeHtml(last.info.label)}</div>
         <div class="gd-trick-cards">${last.cards.map((c) => cardHtml(c, { tag: 'div', className: 'pc-xs' })).join('')}</div>`
      : `<div class="gd-trick-empty">${me >= 0 && game.hands[bottom].length === 0 ? '等待其他玩家出牌……' : '桌面暂无牌，自由领出'}</div>`;
    return `<div class="gd-status-line"><span class="gd-status-dot ${me >= 0 && game.current === me ? 'your-turn' : 'thinking'}"></span><span class="gd-status-text">${escapeHtml(status)}</span></div>
      <div class="gd-trick">${trickHtml}</div>`;
  }

  function hintText() {
    const me = mySeat();
    if (game.phase === 'over') {
      const r = game.roundResult;
      if (r && r.matchOver) {
        return `${icon('trophy')} ${relTeamLabel(r.matchWinner)}率先升到 A，赢得整场比赛！${room.conn.isHost ? '点击「重新比赛」开启新比赛。' : '等待房主开始新比赛…'}`;
      }
      if (r) {
        return `${icon('info')} 本局结束：${relTeamLabel(r.winnerTeam)}升级 +${r.inc}，下一局将打 ${levelText(r.newLevel)}。${room.conn.isHost ? '' : '等待房主开始下一局…'}`;
      }
    }
    if (me < 0) return `${icon('info')} 当前观战中，等待空位后可参与出牌。`;
    if (game.hands[me].length === 0) return `${icon('info')} 你已经出完手牌，正在等待搭档和对手决出本局名次……`;
    if (game.current !== me) {
      return `${icon('info')} ${escapeHtml(nameOf(game.current))} 正在行动，请稍候……`;
    }
    if (selected.size) {
      return `${icon('info')} 已选择 ${selected.size} 张牌${game.lastPlay ? `，需要管上 ${escapeHtml(shortName(game.lastPlay.player))} 的${escapeHtml(game.lastPlay.info.label)}` : '，可自由领出'}。`;
    }
    if (game.lastPlay) {
      return `${icon('info')} 需要管上 ${escapeHtml(nameOf(game.lastPlay.player))} 的${escapeHtml(game.lastPlay.info.label)}，或点击「不要」。`;
    }
    return `${icon('info')} 你是本轮先手，点击手牌选择后点击「出牌」。`;
  }

  function gameHtml() {
    if (!lobby || !game) {
      return `<div class="online-game gd-online"><section class="card online-lobby-card"><div class="online-waiting">${icon('refresh')}<span>正在同步牌局数据…</span></div></section></div>`;
    }
    const conn = room.conn;
    const isHost = conn.isHost;
    const me = mySeat();
    const bottom = me >= 0 ? me : 0;
    const right = (bottom + 1) % 4;
    const top = (bottom + 2) % 4;
    const left = (bottom + 3) % 4;
    const activeTeam = game.activeTeam;
    const myTeam = me >= 0 ? teamOf(me) : 0;

    const hudHtml = `<div class="gd-hud-team ${activeTeam === myTeam ? 'active' : ''}">
        <span>${relTeamLabel(myTeam)}级牌</span><b>${levelText(game.levels[myTeam])}</b>
      </div>
      <div class="gd-hud-round">
        <span>第 ${game.round} 局 · 本局打 <b>${levelText(game.levelRank)}</b></span>
        <small>♥${levelText(game.levelRank)} 为逢人配</small>
      </div>
      <div class="gd-hud-team ${activeTeam === 1 - myTeam ? 'active' : ''}">
        <span>${relTeamLabel(1 - myTeam)}级牌</span><b>${levelText(game.levels[1 - myTeam])}</b>
      </div>`;

    const humanRole = me < 0
      ? '观战中'
      : (game.finished.includes(me) && game.phase === 'over'
        ? `第 ${game.finished.indexOf(me) + 1} 名`
        : (game.hands[me].length === 0 ? '已出完' : relRoleLabel(me)));
    const humanActive = me >= 0 && game.phase === 'play' && game.current === me;
    const humanHeadHtml = `<div class="gd-human-id">
        ${me >= 0
          ? seatAvatarHtml({ nickname: occOf(me).name, color: occOf(me).color, avatar: occOf(me).avatar || '' }, { cls: 'gd-avatar has-photo' })
          : '<span class="gd-avatar">👀</span>'}
        <b>${escapeHtml(me >= 0 ? nameOf(me) : '观战中')}${me >= 0 && occOf(me).uid === lobby.hostUid ? ' · 房主' : ''}</b>
        <span class="gd-role ${me >= 0 ? 'us' : ''}">${humanRole}</span>
      </div>
      <div class="gd-human-meta">
        <span class="gd-count-badge">${me >= 0 ? game.hands[me].length : 0} 张</span>
        <span class="gd-turn-chip ${humanActive ? 'active' : ''}">${humanActive ? '轮到你出牌' : game.phase === 'over' ? '本局结束' : '等待中'}</span>
      </div>`;

    let handHtml = '';
    if (me < 0) {
      handHtml = '<div class="gd-empty-hand">观战中，无法查看手牌</div>';
    } else if (game.hands[me].length) {
      const canSelect = game.phase === 'play' && game.current === me && game.hands[me].length > 0;
      handHtml = game.hands[me].map((c) => {
        const sel = selected.has(c.id);
        const wild = isWildCard(c, game.levelRank);
        const cls = `gd-card${sel ? ' selected' : ''}${canSelect ? '' : ' locked'}${wild ? ' pc-wild' : ''}`;
        return cardHtml(c, {
          className: cls,
          title: wild ? '逢人配：可代替除大小王外的任意牌' : undefined,
        });
      }).join('');
    } else {
      handHtml = '<div class="gd-empty-hand">你已出完所有手牌</div>';
    }

    let actionsHtml = '';
    if (game.phase === 'play') {
      const myTurn = me >= 0 && game.current === me && game.hands[me].length > 0;
      const canPass = myTurn && game.lastPlay && game.lastPlay.player !== me;
      actionsHtml = `<button class="btn btn-ghost" data-act="hint" type="button"${myTurn ? '' : ' disabled'}>${icon('sparkles')}<span>提示</span></button>
        <button class="btn btn-ghost" data-act="pass" type="button"${canPass ? '' : ' disabled'}>不要</button>
        <button class="btn btn-primary" data-act="play" type="button"${myTurn ? '' : ' disabled'}>${icon('play')}<span>出牌</span></button>`;
    } else if (game.phase === 'over') {
      const r = game.roundResult;
      if (r && r.matchOver) {
        actionsHtml = `<span class="gd-result-text ${r.matchWinner === myTeam ? 'win' : 'lose'}">${r.matchWinner === myTeam ? '我方赢得整场比赛！' : `${relTeamLabel(r.matchWinner)}赢得整场比赛`}</span>
          ${isHost
            ? `<button class="btn btn-primary" data-act="new-match" type="button">${icon('refresh')}<span>重新比赛</span></button>
               <button class="btn btn-ghost" data-act="lobby" type="button">${icon('users')}<span>返回大厅</span></button>`
            : '<span class="online-lobby-wait">等待房主开始新比赛…</span>'}`;
      } else if (r) {
        actionsHtml = `<span class="gd-result-text ${r.winnerTeam === myTeam ? 'win' : 'lose'}">${relTeamLabel(r.winnerTeam)}本局获胜 · 升级 +${r.inc}</span>
          ${isHost
            ? `<button class="btn btn-ghost" data-act="new-match" type="button">重置比赛</button>
               <button class="btn btn-primary" data-act="next-round" type="button">${icon('play')}<span>下一局（打 ${levelText(r.newLevel)}）</span></button>
               <button class="btn btn-ghost" data-act="lobby" type="button">${icon('users')}<span>返回大厅</span></button>`
            : '<span class="online-lobby-wait">等待房主开始下一局…</span>'}`;
      }
    }

    const logHtml = game.log.length
      ? game.log.map((line) => `<li class="gd-log-item">${escapeHtml(line)}</li>`).join('')
      : '<li class="gd-log-empty">还没有记录，快开始对局吧～</li>';

    return `<div class="online-game gd-online">
      <div class="online-players-bar">
        ${lobby.seats.map((occ) => {
          const isMe = occ.type === 'human' && occ.uid === conn.profile.uid;
          const badge = occ.type === 'bot' ? 'AI 人机' : (occ.uid === lobby.hostUid ? '房主' : '玩家');
          const active = game.phase === 'play' && game.current === occ.seat;
          const rel = ['下家', '右家', '对家', '左家'][(occ.seat - bottom + 4) % 4] || '';
          return `<div class="online-player ${active ? 'is-active' : ''}">${seatChipHtml(occ, { isMe, badge, sub: rel, compact: true })}</div>`;
        }).join('')}
        ${isHost ? `<button class="btn btn-ghost btn-sm" data-act="lobby" type="button">${icon('users')}<span>返回大厅</span></button>` : ''}
      </div>
      <div class="gd-layout">
        <section class="card gd-table-card">
          <div class="gd-hud">${hudHtml}</div>
          <div class="gd-table">
            <div class="gd-seat gd-seat-top ${game.phase === 'play' && game.current === top ? 'is-active' : ''}" id="gd-seat-top">${renderSeatHtml(top)}</div>
            <div class="gd-seat gd-seat-left ${game.phase === 'play' && game.current === left ? 'is-active' : ''}" id="gd-seat-left">${renderSeatHtml(left)}</div>
            <div class="gd-center" id="gd-center">${renderCenter()}</div>
            <div class="gd-seat gd-seat-right ${game.phase === 'play' && game.current === right ? 'is-active' : ''}" id="gd-seat-right">${renderSeatHtml(right)}</div>
            <div class="gd-human-head" id="gd-human-head">${humanHeadHtml}</div>
            <div class="gd-hand-wrap"><div class="gd-hand" id="gd-hand" aria-label="你的手牌">${handHtml}</div></div>
          </div>
          <div class="gd-actions" id="gd-actions">${actionsHtml}</div>
          <p class="games-note" id="gd-hint">${hintText()}</p>
        </section>
        <aside class="gd-side">
          <section class="card gd-rules-card">${rulesDetails('掼蛋 · 规则速查', rulesHtml(), true)}</section>
          <section class="card gd-log-card">
            <div class="gd-log-head"><h3>${icon('history')} 对局记录</h3><span>第 ${game.round} 局</span></div>
            <ul class="gd-log" id="gd-log">${logHtml}</ul>
          </section>
        </aside>
      </div>
    </div>`;
  }

  function maybeRoundToast() {
    if (!game || game.phase !== 'over' || !game.roundResult) return;
    const seq = game.roundSeq || 0;
    if (seq === lastOverSeq) return;
    lastOverSeq = seq;
    const r = game.roundResult;
    const me = mySeat();
    if (r.matchOver) {
      const win = me >= 0 && r.matchWinner === teamOf(me);
      toast(`${relTeamLabel(r.matchWinner)}率先升到 A，赢得整场比赛！`, me >= 0 ? (win ? 'success' : 'error') : 'info', 3400);
    } else {
      const win = me >= 0 && r.winnerTeam === teamOf(me);
      toast(`${relTeamLabel(r.winnerTeam)}本局获胜，升级 +${r.inc}，下局打 ${levelText(r.newLevel)}`, me >= 0 ? (win ? 'success' : 'info') : 'info', 3000);
    }
  }

  function render() {
    if (!room || !rootEl || !room.conn.active) return;
    if (hostGone && !room.conn.isHost) {
      room.setBody(`<div class="room-notice card">${icon('info')}<div><b>房主已离开房间</b><p>请离开房间后重新创建或加入新的房间。</p></div></div>`);
      return;
    }
    if (phase === 'lobby' || !lobby) {
      room.setBody(lobbyHtml());
      return;
    }
    if (!game) {
      room.setBody(`<div class="online-game gd-online"><section class="card online-lobby-card"><div class="online-waiting">${icon('refresh')}<span>正在同步牌局数据…</span></div></section></div>`);
      return;
    }
    room.setBody(gameHtml());
    fitHandSpacing(rootEl.querySelector('#gd-hand'), { minStep: 10 });
    maybeRoundToast();
  }

  // ---------- 房主权威逻辑 ----------

  function dealRound(incrementRound = true) {
    if (!room || !room.conn.isHost || !game) return;
    clearBotTimer();
    const deck = shuffle(createGuandanDeck());
    const hands = [[], [], [], []];
    for (let i = 0; i < deck.length; i++) hands[i % 4].push(deck[i]);
    for (let p = 0; p < 4; p++) sortGuandanHand(hands[p], game.levelRank);
    game.phase = 'play';
    game.hands = hands;
    game.finished = [];
    game.lastPlay = null;
    game.passes = 0;
    game.actions = ['', '', '', ''];
    game.roundResult = null;
    game.aiThinking = false;
    if (incrementRound) game.round += 1;
    game.roundSeq = (game.roundSeq || 0) + 1;
    game.current = game.leader;
    game.log = [];
    selected.clear();
    addLog(`第 ${game.round} 局开始，本局打 ${levelText(game.levelRank)}，${shortName(game.current)} 先出牌`);
    publish();
    scheduleAi();
  }

  function endRound() {
    clearBotTimer();
    game.phase = 'over';
    for (let seat = 0; seat < 4; seat++) {
      if (!game.finished.includes(seat)) game.finished.push(seat);
    }
    const first = game.finished[0];
    const winnerTeam = teamOf(first);
    const partner = (first + 2) % 4;
    const partnerPos = game.finished.indexOf(partner);
    const inc = partnerPos === 1 ? 3 : partnerPos === 2 ? 2 : 1;
    const doubleDown = partnerPos === 1;
    const oldLevel = game.levels[winnerTeam];
    const newLevel = Math.min(14, oldLevel + inc);
    game.levels[winnerTeam] = newLevel;
    game.activeTeam = winnerTeam;
    game.levelRank = newLevel;
    game.leader = first;
    const matchOver = newLevel >= 14;
    if (matchOver) game.matchWinner = winnerTeam;
    game.stats.rounds += 1;
    if (winnerTeam === 0) game.stats.wins += 1;
    else game.stats.losses += 1;
    game.roundResult = {
      finishOrder: [...game.finished],
      winnerTeam,
      partnerPos,
      inc,
      doubleDown,
      oldLevel,
      newLevel,
      matchOver,
      matchWinner: matchOver ? winnerTeam : null,
      nextLevelRank: newLevel,
    };
    addLog(`本局结束：${relTeamLabel(winnerTeam)}获胜${doubleDown ? '（双下）' : ''}，级牌 ${levelText(oldLevel)} → ${levelText(newLevel)}`);
    if (matchOver) addLog(`${relTeamLabel(winnerTeam)}率先升到 A，赢得整场比赛`);
    publish();
  }

  function playCards(player, cards, info) {
    const ids = new Set(cards.map((c) => c.id));
    game.hands[player] = game.hands[player].filter((c) => !ids.has(c.id));
    game.lastPlay = { player, cards, info };
    game.passes = 0;
    game.actions = ['', '', '', ''];
    if (isBombInfo(info)) {
      game.actions[player] = `出了 ${info.label}！`;
      addLog(`${shortName(player)} 出了${info.label}（${cards.length} 张）`);
    } else {
      game.actions[player] = `出了 ${info.label}`;
      addLog(`${shortName(player)} 出了 ${info.label}（${cards.length} 张）`);
    }
    if (game.hands[player].length === 0) {
      game.finished.push(player);
      const pos = game.finished.length;
      addLog(`${shortName(player)} 出完手牌，获得第 ${pos} 名`);
      const team = teamOf(player);
      const teamDone = game.finished.includes(team) && game.finished.includes(team + 2);
      if (teamDone || game.finished.length >= 3) {
        endRound();
        return;
      }
      game.current = nextActiveSeat(game, player);
      selected.clear();
      publish();
      scheduleAi();
      return;
    }
    game.current = nextActiveSeat(game, player);
    selected.clear();
    publish();
    scheduleAi();
  }

  function passTurn(player) {
    if (!game.lastPlay || game.lastPlay.player === player) return;
    game.actions[player] = '不要';
    addLog(`${shortName(player)} 不要`);
    game.passes += 1;
    const lastPlayer = game.lastPlay.player;
    const others = [0, 1, 2, 3].filter((s) => s !== lastPlayer && game.hands[s].length > 0).length;
    if (game.passes >= others) {
      let leader;
      if (game.hands[lastPlayer].length > 0) {
        leader = lastPlayer;
      } else {
        const partner = (lastPlayer + 2) % 4;
        if (game.hands[partner].length > 0) {
          leader = partner;
          addLog(`${shortName(partner)} 接风，获得出牌权`);
        } else {
          leader = nextActiveSeat(game, lastPlayer);
        }
      }
      game.lastPlay = null;
      game.passes = 0;
      game.current = leader;
      game.actions = ['', '', '', ''];
      addLog(`${shortName(leader)} 获得新一轮出牌权`);
    } else {
      game.current = nextActiveSeat(game, player);
    }
    if (player === mySeat()) selected.clear();
    publish();
    scheduleAi();
  }

  function hostPlay(seat, cardIds) {
    if (!game || game.phase !== 'play') return { ok: false, message: '本局已结束' };
    if (game.current !== seat) return { ok: false, message: '还没轮到你出牌' };
    const idSet = new Set(cardIds || []);
    const cards = game.hands[seat].filter((c) => idSet.has(c.id));
    if (!cards.length) return { ok: false, message: '请先点击手牌选择要出的牌' };
    const info = evaluateGuandan(cards, game.levelRank);
    if (!info) return { ok: false, message: '所选的牌不符合掼蛋牌型，请重新选择' };
    if (game.lastPlay && !canBeatGuandan(info, game.lastPlay.info)) {
      return { ok: false, message: `管不上上家的${game.lastPlay.info.label}，请重新选择` };
    }
    if (seat === mySeat()) selected.clear();
    playCards(seat, cards, info);
    return { ok: true };
  }

  function hostPass(seat) {
    if (!game || game.phase !== 'play') return { ok: false, message: '本局已结束' };
    if (game.current !== seat) return { ok: false, message: '还没轮到你出牌' };
    if (!game.lastPlay || game.lastPlay.player === seat) {
      return { ok: false, message: '你是本轮先手，必须出牌' };
    }
    passTurn(seat);
    return { ok: true };
  }

  function scheduleAi() {
    clearBotTimer();
    if (!room || !room.conn.isHost || phase !== 'playing' || !game || game.phase !== 'play') return;
    let p = game.current;
    if (p < 0) return;
    if (game.hands[p].length === 0) {
      game.current = nextActiveSeat(game, p);
      p = game.current;
      if (p < 0) return;
      broadcast();
    }
    const occ = seatRoom.snapshot()[p];
    if (!occ || occ.type !== 'bot') return;
    const roundSeq = game.roundSeq;
    botTimer = setTimeout(() => {
      botTimer = null;
      if (!room || !room.conn.active || !room.conn.isHost || phase !== 'playing') return;
      if (!game || game.phase !== 'play' || game.current !== p || game.roundSeq !== roundSeq) return;
      const cur = seatRoom.snapshot()[p];
      if (!cur || cur.type !== 'bot') return;
      const hand = game.hands[p];
      if (!hand.length) {
        game.current = nextActiveSeat(game, p);
        publish();
        scheduleAi();
        return;
      }
      const last = game.lastPlay;
      const teammateLast = !!last && last.player !== p && teamOf(last.player) === teamOf(p);
      const oppCounts = [0, 1, 2, 3]
        .filter((s) => teamOf(s) !== teamOf(p))
        .map((s) => game.hands[s].length);
      const minOpp = oppCounts.length ? Math.min(...oppCounts) : 27;
      const danger = minOpp <= 3 || hand.length <= 4 || (last && last.cards.length >= 5);
      const move = chooseGuandanMove(hand, game.levelRank, last, { isTeammate: teammateLast, danger });
      if (move) playCards(p, move.cards, move.info);
      else if (!hostPass(p).ok) {
        const lead = chooseGuandanMove(hand, game.levelRank, null, {});
        if (lead) playCards(p, lead.cards, lead.info);
      }
    }, 560);
  }

  function startMatch() {
    if (!room || !room.conn.isHost) return;
    if (!seatRoom.canStart()) {
      toast('还需要至少一名玩家或开启人机补齐', 'info', 1800);
      return;
    }
    clearBotTimer();
    game = makeGame();
    game.round = 0;
    phase = 'playing';
    selected.clear();
    lastOverSeq = 0;
    dealRound(true);
    toast('比赛开始，请先出牌', 'success', 1600);
  }

  function nextRound() {
    if (!room || !room.conn.isHost || !game || game.phase !== 'over') return;
    if (game.roundResult && game.roundResult.matchOver) return;
    dealRound(true);
  }

  function newMatch() {
    if (!room || !room.conn.isHost) return;
    clearBotTimer();
    game = makeGame();
    game.round = 0;
    phase = 'playing';
    selected.clear();
    lastOverSeq = 0;
    dealRound(true);
    toast('已重置比赛，重新开始第 1 局', 'success', 1600);
  }

  function backToLobby() {
    if (!room || !room.conn.isHost) return;
    clearBotTimer();
    phase = 'lobby';
    game = null;
    selected.clear();
    lastOverSeq = 0;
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
      if (phase === 'playing' && game && game.phase === 'play') {
        const occ = seatRoom.snapshot()[game.current];
        if (occ && occ.type === 'human') clearBotTimer();
      }
      publish();
    }
  }

  function doHint(seat) {
    if (!game || game.phase !== 'play' || game.current !== seat) return;
    const hand = game.hands[seat];
    if (!hand.length) return;
    const candidates = generateGuandanCandidates(hand, game.levelRank);
    let move;
    if (!game.lastPlay) {
      move = chooseGuandanMove(hand, game.levelRank, null, { candidates });
    } else {
      const beats = candidates.filter((c) => canBeatGuandan(c.info, game.lastPlay.info));
      if (!beats.length) {
        toast('没有能管上的牌，可以选择「不要」', 'info', 1800);
        return;
      }
      move = chooseGuandanMove(hand, game.levelRank, game.lastPlay, {
        candidates, isTeammate: false, danger: true,
      });
    }
    if (!move) {
      toast('暂时没有合适的牌可出', 'info', 1600);
      return;
    }
    selected = new Set(move.cards.map((c) => c.id));
    toast(`已为你选中：${move.info.label}`, 'info', 1400);
    render();
  }

  function notify(uid, text) {
    if (!room || !room.conn.link || !room.conn.isHost) return;
    room.conn.link.send('notice', { to: uid, text });
  }

  function sendAction(action) {
    if (!room || !room.conn.link) return;
    selected.clear();
    room.conn.link.send('action', { action });
    render();
  }

  function onMessage(msg) {
    const conn = room.conn;
    if (!conn.active) return;
    if (conn.isHost) {
      if (msg.kind === 'hello' || msg.kind === 'request-state') {
        broadcast();
      } else if (msg.kind === 'action' && msg.action) {
        const seat = seatRoom.findHumanSeat(msg.from);
        if (seat < 0 || !game) return;
        const action = msg.action;
        let res = { ok: true };
        if (action.type === 'play') {
          if (game.phase !== 'play' || game.current !== seat) return;
          res = hostPlay(seat, action.cardIds || []);
        } else if (action.type === 'pass') {
          if (game.phase !== 'play' || game.current !== seat) return;
          res = hostPass(seat);
        }
        if (res && res.ok === false && res.message) notify(msg.from, res.message);
      }
    } else {
      if (msg.kind === 'lobby' && msg.lobby) {
        if (typeof msg.seq === 'number' && msg.seq <= lastLobbySeq) return;
        lastLobbySeq = msg.seq || 0;
        lobby = msg.lobby;
        phase = lobby.phase || 'lobby';
        hostGone = false;
        if (phase === 'lobby') { game = null; selected.clear(); lastOverSeq = 0; }
        render();
        if (phase === 'playing' && !game) conn.link.send('request-state');
      } else if (msg.kind === 'state' && msg.state) {
        if (typeof msg.seq === 'number' && msg.seq <= lastStateSeq) return;
        lastStateSeq = msg.seq || 0;
        game = msg.state;
        const me = mySeat();
        if (me >= 0) {
          const valid = new Set(game.hands[me].map((c) => c.id));
          for (const id of Array.from(selected)) {
            if (!valid.has(id)) selected.delete(id);
          }
        } else {
          selected.clear();
        }
        render();
      } else if (msg.kind === 'notice' && msg.to === conn.profile.uid) {
        toast(String(msg.text || ''), 'info', 1800);
      }
    }
  }

  function onClick(e) {
    if (!room || !room.conn.active || !room.conn.link) return;
    const conn = room.conn;

    const cardEl = e.target.closest('#gd-hand .pc-card');
    if (cardEl) {
      if (!game || game.phase !== 'play') return;
      const seat = mySeat();
      if (seat < 0) { toast('观战中，无法出牌', 'info', 1400); return; }
      if (game.current !== seat || game.hands[seat].length === 0) {
        toast(game.hands[seat].length === 0 ? '你已经出完手牌了' : '还没轮到你出牌，请稍候', 'info', 1300);
        return;
      }
      const id = cardEl.dataset.cardId;
      if (!id) return;
      if (selected.has(id)) selected.delete(id);
      else selected.add(id);
      render();
      return;
    }

    const btn = e.target.closest('button[data-act]');
    if (btn && !btn.disabled) {
      const act = btn.dataset.act;
      if (conn.isHost) {
        if (act === 'lobby') { backToLobby(); return; }
        if (act === 'next-round') { nextRound(); return; }
        if (act === 'new-match') { newMatch(); return; }
        if (act === 'start') { startMatch(); return; }
        if (act === 'botfill') { toggleBotFill(); return; }
        const seat = mySeat();
        if (seat < 0 || !game) return;
        let res = { ok: true };
        if (act === 'play') res = hostPlay(seat, Array.from(selected));
        else if (act === 'pass') res = hostPass(seat);
        else if (act === 'hint') { doHint(seat); return; }
        if (res && res.ok === false && res.message) toast(res.message, 'info', 1700);
        return;
      }
      const seat = mySeat();
      if (seat < 0) { toast('观战中，无法操作', 'info', 1400); return; }
      if (!game) return;
      if (act === 'play') {
        if (game.phase === 'play' && game.current === seat) sendAction({ type: 'play', cardIds: Array.from(selected) });
        return;
      }
      if (act === 'pass') {
        if (game.phase === 'play' && game.current === seat) sendAction({ type: 'pass' });
        return;
      }
      if (act === 'hint') { doHint(seat); return; }
    }

    if (e.target.closest('#gd-online-start')) { if (conn.isHost) startMatch(); return; }
    if (e.target.closest('#gd-online-botfill')) { if (conn.isHost) toggleBotFill(); return; }
  }

  function resetConnState() {
    clearBotTimer();
    if (hostTimer) { clearInterval(hostTimer); hostTimer = null; }
    seatRoom = null;
    phase = 'lobby';
    game = null;
    lobby = null;
    selected = new Set();
    hostGone = false;
    hostUid = '';
    seqLobby = 0;
    seqState = 0;
    lastLobbySeq = 0;
    lastStateSeq = 0;
    lastOverSeq = 0;
  }

  function onConnection(conn) {
    resetConnState();
    if (conn.isHost) {
      hostUid = conn.profile.uid;
      seatRoom = createSeatRoom({
        seatCount: 4, joinOrder: [0, 2, 1, 3], botFill: true, allowBots: true, minHumans: 1,
        botName: (seat) => ['', 'AI·阿远', 'AI·小柚', 'AI·阿岚'][seat] || `AI·座位${seat + 1}`,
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
    html: onlinePageHtml('掼蛋', '四人两副牌 · 联机房间 · 缺位人机补齐', '联机'),
    mount(root) {
      rootEl = root;
      room = setupOnlineRoom({
        root,
        gameId: 'guandan',
        capacity: 4,
        initialCode,
        entry: {
          title: '掼蛋',
          subtitle: '创建房间或输入 6 位房间码，四人两副牌组队对抗；空位可由 AI 人机补齐。',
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
          const activeNow = phase === 'playing' && !!game && game.phase === 'play';
          const seat = seatRoom.removeGuest(peer.uid, activeNow);
          if (had && seat >= 0) {
            if (activeNow && game.current === seat) {
              const occ = seatRoom.snapshot()[game.current];
              if (occ && occ.type === 'bot') scheduleAi();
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
      // 按住左键滑过一串手牌即可连选
      enableCardDragSelect(root, {
        handSelector: '#gd-hand',
        enabled: () => !!game && game.phase === 'play' && mySeat() >= 0 && game.current === mySeat(),
        selectedIds: () => selected,
        setSelected: (set) => { selected = set; },
        onCommit: () => { render(); },
      });
      resizeHandler = () => fitHandSpacing(rootEl && rootEl.querySelector('#gd-hand'), { minStep: 10 });
      window.addEventListener('resize', resizeHandler);
    },
    destroy() {
      resetConnState();
      if (resizeHandler) {
        window.removeEventListener('resize', resizeHandler);
        resizeHandler = null;
      }
      if (rootEl) rootEl.removeEventListener('click', onClick);
      if (room) { room.close(); room = null; }
      rootEl = null;
    },
  };
}
