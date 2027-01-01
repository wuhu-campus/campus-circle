// 斗地主联机：房主权威发牌 / 叫地主 / 出牌结算，缺位与离房由 AI 接管

import { icon, escapeHtml, toast } from '../ui.js';
import { rulesDetails, shuffle, seatAvatarHtml } from './common.js';
import { onlinePageHtml, setupOnlineRoom, seatChipHtml, seatSummaryText } from './online-common.js';
import { createSeatRoom } from './room.js';
import { cardHtml, cardBackHtml, cardAria, enableCardDragSelect, fitHandSpacing } from './cards.js';
import {
  createDeck, sortHand, parsePattern, canBeat, generateCandidates,
  chooseLeadMove, chooseBeatMove, aiWantBid, decideAiMove, rulesHtml,
} from './doudizhu.js';

function makeGame(round) {
  return {
    phase: 'bid',
    hands: [[], [], []],
    bottom: [],
    landlord: -1,
    current: 0,
    bidTurn: 0,
    lastPlay: null,
    passCount: 0,
    actions: ['', '', ''],
    log: [],
    multiplier: 1,
    bombs: 0,
    playCounts: [0, 0, 0],
    round,
    result: null,
  };
}

export function createDoudizhuOnline(opts = {}) {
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
  let lastResultShown = '';
  let resizeHandler = null;

  function mySeat() {
    if (!room || !lobby) return -1;
    const uid = room.conn.profile.uid;
    const found = lobby.seats.find((s) => s.type === 'human' && s.uid === uid);
    return found ? found.seat : -1;
  }
  function occOf(seat) {
    if (lobby && lobby.seats[seat]) return lobby.seats[seat];
    return { seat, type: 'bot', uid: '', name: `AI·${seat}`, color: seat % 8 };
  }
  function nameOf(seat) { return occOf(seat).name || `座位 ${seat + 1}`; }
  function shortName(seat) {
    const n = nameOf(seat);
    return Array.from(n).slice(0, 6).join('');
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
    if (game.log.length > 40) game.log.length = 40;
  }

  function clearBotTimer() {
    if (botTimer) { clearTimeout(botTimer); botTimer = null; }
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
        <section class="card">${rulesDetails('斗地主 · 规则速查', rulesHtml(), true)}</section>
      </div>`;
    }
    const seatRoles = ['1 号位 · 先叫地主', '2 号位 · 左家', '3 号位 · 右家'];
    const seats = lobby.seats.map((occ) => {
      const isHostSeat = occ.type === 'human' && occ.uid === lobby.hostUid;
      const isMe = occ.type === 'human' && occ.uid === room.conn.profile.uid;
      const badge = occ.type === 'bot' ? 'AI 人机' : isHostSeat ? '房主' : '玩家';
      return `<div class="online-seat-card">${seatChipHtml(occ, { isMe, badge, sub: seatRoles[occ.seat] || '' })}</div>`;
    }).join('');
    const unseated = !room.conn.isHost && mySeat() < 0;
    const isHost = room.conn.isHost;
    const controls = isHost
      ? `<button class="btn btn-ghost btn-sm" id="ddz-online-botfill" type="button">${icon('bot')}<span>${lobby.botFill ? '空位人机补齐：开' : '空位人机补齐：关'}</span></button>
         <button class="btn btn-primary" id="ddz-online-start" type="button"${lobby.canStart ? '' : ' disabled'}>${icon('play')}<span>开始发牌</span></button>`
      : `<span class="online-lobby-wait">${icon('info')} 等待房主开始发牌…</span>`;
    return `<div class="online-lobby">
      <section class="card online-lobby-card">
        <div class="online-lobby-head">
          <span class="eyebrow">WAITING ROOM</span>
          <h2>斗地主房间 · 等待开局</h2>
          <p>${isHost
            ? '三人局：好友加入会接替对应空位；开启人机补齐时空位由 AI 补齐，对局中离房也会转由 AI 接管。'
            : '你已进入房间，房主开始发牌后即可叫地主与出牌。空位可由 AI 人机补齐。'}</p>
        </div>
        <div class="online-seat-grid three">${seats}</div>
        <p class="online-seat-summary">${icon('users')}<span>${seatSummaryText(lobby.seats, lobby.seats.length)}</span></p>
        ${unseated ? '<p class="online-warn">房间已满，当前暂时观战；有人离开后可补位。</p>' : ''}
        <div class="online-lobby-controls">${controls}</div>
      </section>
      <section class="card">${rulesDetails('斗地主 · 规则速查', rulesHtml(), true)}</section>
    </div>`;
  }

  function seatHtml(seat) {
    const occ = occOf(seat);
    const role = game.landlord < 0 ? '' : (game.landlord === seat ? '地主' : '农民');
    const isActive = (game.phase === 'play' && game.current === seat) || (game.phase === 'bid' && game.bidTurn === seat);
    const action = game.actions[seat] || '';
    const count = game.hands[seat].length;
    const backs = Array.from({ length: Math.min(4, Math.max(0, count)) }, () => cardBackHtml({ className: 'pc-xs' })).join('');
    const status = game.phase === 'bid'
      ? (game.bidTurn === seat ? (occ.type === 'bot' ? '思考中…' : '等待叫地主') : '')
      : game.phase === 'over'
        ? (game.result && game.result.winner === seat ? '已出完' : '')
        : (game.current === seat ? (occ.type === 'bot' ? '思考中…' : '行动中') : '');
    const avatarCell = occ.type === 'bot'
      ? seatAvatarHtml(null, { bot: true, cls: 'ddz-avatar' })
      : seatAvatarHtml({ nickname: occ.name, color: occ.color, avatar: occ.avatar || '' }, { cls: 'ddz-avatar has-photo' });
    return `<div class="ddz-seat-info">
        ${avatarCell}
        <div class="ddz-seat-name">
          <b>${escapeHtml(nameOf(seat))}</b>
          <span class="ddz-role ${role === '地主' ? 'landlord' : ''}">${role || '待定'}${occ.type === 'bot' ? ' · AI' : ''}</span>
        </div>
      </div>
      <div class="ddz-seat-mid">
        <div class="ddz-mini-backs">${backs}</div>
        <span class="ddz-count-badge">剩 ${count} 张</span>
      </div>
      <div class="ddz-seat-foot">
        <span class="ddz-turn-chip ${isActive ? 'active' : ''}">${status || (isActive ? '行动中' : '等待')}</span>
        ${action ? `<span class="ddz-action-bubble">${escapeHtml(action)}</span>` : ''}
      </div>`;
  }

  function resultInfo() {
    if (!game || game.phase !== 'over' || !game.result) return { myWin: false, valid: false };
    const seat = mySeat();
    const landlordWin = game.result.landlordWin;
    if (seat < 0) return { myWin: false, valid: true, text: landlordWin ? '地主获胜' : '农民获胜' };
    const myWin = seat === game.landlord ? landlordWin : !landlordWin;
    const msg = myWin
      ? (seat === game.landlord ? '你作为地主获胜！' : '农民阵营获胜，你赢了！')
      : (seat === game.landlord ? '地主落败，本局你输了' : '地主获胜，本局你输了');
    return { myWin, valid: true, text: msg };
  }

  function maybeResultToast() {
    if (!game || game.phase !== 'over' || !game.result) return;
    const key = `${game.round}|${game.result.winner}|${game.result.landlordWin ? 1 : 0}`;
    if (key === lastResultShown) return;
    lastResultShown = key;
    const info = resultInfo();
    if (!info.valid || mySeat() < 0) return;
    toast(info.text, info.myWin ? 'success' : 'error', 3200);
  }

  function gameHtml() {
    if (!lobby || !game) {
      return `<div class="online-game ddz-online"><section class="card online-lobby-card"><div class="online-waiting">${icon('refresh')}<span>正在同步牌局数据…</span></div></section></div>`;
    }
    const conn = room.conn;
    const isHost = conn.isHost;
    const me = mySeat();
    const bottomSeat = me >= 0 ? me : 0;
    const leftSeat = (bottomSeat + 1) % 3;
    const rightSeat = (bottomSeat + 2) % 3;

    const bottomHtml = game.landlord < 0
      ? Array.from({ length: 3 }, () => cardBackHtml({ className: 'pc-sm' })).join('')
      : game.bottom.map((c) => cardHtml(c, { tag: 'div', className: 'pc-sm' })).join('');

    let statusText = '';
    let dotCls = 'ddz-status-dot';
    if (game.phase === 'bid') {
      if (me >= 0 && game.bidTurn === me) {
        statusText = '轮到你决定：是否叫地主？';
        dotCls += ' your-turn';
      } else {
        statusText = `等待 ${nameOf(game.bidTurn)} 决定是否叫地主…`;
        dotCls += ' thinking';
      }
    } else if (game.phase === 'over') {
      const info = resultInfo();
      statusText = me >= 0 ? (info.myWin ? '本局获胜！' : '本局结束') : (info.text || '本局结束');
      dotCls += info.myWin ? ' win' : ' over';
    } else if (me >= 0 && game.current === me) {
      statusText = game.lastPlay
        ? `轮到你出牌 · 需大过 ${shortName(game.lastPlay.player)} 的${game.lastPlay.info.label}`
        : '轮到你自由出牌';
      dotCls += ' your-turn';
    } else {
      const occ = occOf(game.current);
      statusText = `${nameOf(game.current)} ${occ.type === 'bot' ? '思考中' : '行动中'}…`;
      dotCls += ' thinking';
    }

    let trickHtml = '';
    if (game.lastPlay) {
      const lp = game.lastPlay;
      trickHtml = `<div class="ddz-trick-label"><b>${escapeHtml(shortName(lp.player))}</b> 出牌 · ${escapeHtml(lp.info.label)}</div>
        <div class="ddz-trick-cards">${lp.cards.map((c) => cardHtml(c, { tag: 'div', className: 'pc-xs' })).join('')}</div>`;
    } else {
      trickHtml = `<div class="ddz-trick-empty">${game.phase === 'bid' ? '等待叫地主……' : game.phase === 'over' ? '本局已结束' : '桌面暂无牌，自由领出'}</div>`;
    }

    const role = game.landlord < 0 ? '待定' : (game.landlord === bottomSeat ? '地主' : '农民');
    const humanActive = game.phase === 'play' && game.current === bottomSeat;
    const myOcc = occOf(bottomSeat);
    const headHtml = me < 0
      ? `<div class="ddz-human-id"><span class="ddz-avatar">👀</span><b>观战中</b><span class="ddz-role">暂未入座</span></div>
         <div class="ddz-human-meta"><span class="ddz-turn-chip">等待空位</span></div>`
      : `<div class="ddz-human-id">
            ${seatAvatarHtml({ nickname: myOcc.name, color: myOcc.color, avatar: myOcc.avatar || '' }, { cls: 'ddz-avatar has-photo' })}
            <b>${escapeHtml(nameOf(bottomSeat))}${myOcc.uid === lobby.hostUid ? ' · 房主' : ''}</b>
            <span class="ddz-role ${role === '地主' ? 'landlord' : ''}">${role}</span>
          </div>
          <div class="ddz-human-meta">
            <span class="ddz-count-badge">剩 ${game.hands[bottomSeat].length} 张</span>
            <span class="ddz-turn-chip ${humanActive ? 'active' : ''}">${game.phase === 'bid' && game.bidTurn === bottomSeat ? '等待你叫地主' : humanActive ? '轮到你出牌' : game.phase === 'over' ? '本局结束' : '等待中'}</span>
          </div>`;

    let handHtml = '';
    if (me < 0) {
      handHtml = '<div class="ddz-empty-hand">观战中，无法查看手牌</div>';
    } else if (game.hands[me].length) {
      const canSelect = game.phase === 'play' && game.current === me;
      handHtml = game.hands[me].map((c) => {
        const isSel = selected.has(c.id);
        const cls = `ddz-card${isSel ? ' selected' : ''}${canSelect ? '' : ' locked'}`;
        return cardHtml(c, { className: cls, title: cardAria(c) });
      }).join('');
    } else {
      handHtml = '<div class="ddz-empty-hand">手牌已出完</div>';
    }

    let actionsHtml = '';
    if (game.phase === 'bid') {
      const canBid = me >= 0 && game.bidTurn === me;
      const disabled = canBid ? '' : ' disabled';
      actionsHtml = `<button class="btn btn-primary" id="ddz-online-call" data-act="call" type="button"${disabled}>叫地主</button>
        <button class="btn btn-ghost" id="ddz-online-pass-bid" data-act="pass-bid" type="button"${disabled}>不叫</button>`;
    } else if (game.phase === 'play') {
      const myTurn = me >= 0 && game.current === me;
      const canPass = myTurn && game.lastPlay && game.lastPlay.player !== me;
      actionsHtml = `<button class="btn btn-ghost" data-act="hint" type="button"${myTurn ? '' : ' disabled'}>${icon('sparkles')}<span>提示</span></button>
        <button class="btn btn-ghost" data-act="pass" type="button"${canPass ? '' : ' disabled'}>不要</button>
        <button class="btn btn-primary" data-act="play" type="button"${myTurn ? '' : ' disabled'}>${icon('play')}<span>出牌</span></button>`;
    } else if (game.phase === 'over') {
      const info = resultInfo();
      const resultText = me >= 0
        ? (info.myWin ? '你赢了本局！' : '本局惜败')
        : (info.text || '本局结束');
      actionsHtml = `<span class="ddz-result-text ${info.myWin ? 'win' : 'lose'}">${resultText}</span>
        ${isHost
          ? `<button class="btn btn-primary" data-act="restart" type="button">${icon('refresh')}<span>再来一局</span></button>
             <button class="btn btn-ghost" data-act="lobby" type="button">${icon('users')}<span>返回大厅</span></button>`
          : '<span class="online-lobby-wait">等待房主重新开始…</span>'}`;
    }

    let hintHtml = '';
    if (game.phase === 'bid') {
      hintHtml = `${icon('info')} 叫地主后拿走 3 张底牌并先出牌；不叫则由下一位玩家决定，三人都不叫会重新发牌。`;
    } else if (game.phase === 'over') {
      hintHtml = `${icon('info')} 本局倍数 ×${game.multiplier}，共出现 ${game.bombs} 个炸弹/王炸。`;
    } else if (me >= 0 && game.current === me) {
      hintHtml = `${icon('info')} 已选择 ${selected.size} 张牌${game.lastPlay ? `，需要大过 ${escapeHtml(shortName(game.lastPlay.player))} 的${escapeHtml(game.lastPlay.info.label)}` : '，可自由领出'}。`;
    } else {
      hintHtml = `${icon('info')} ${escapeHtml(nameOf(game.current))} 正在行动，请稍候……`;
    }

    const logHtml = game.log.length
      ? game.log.map((line) => `<li class="ddz-log-item">${escapeHtml(line)}</li>`).join('')
      : '<li class="ddz-log-empty">还没有记录，快开始对局吧～</li>';

    return `<div class="online-game ddz-online">
      <section class="card ddz-table-card">
        <div class="ddz-table">
          <div class="ddz-seat ddz-seat-left ${(game.phase === 'bid' && game.bidTurn === leftSeat) || (game.phase === 'play' && game.current === leftSeat) ? 'is-active' : ''}">${seatHtml(leftSeat)}</div>
          <div class="ddz-seat ddz-seat-right ${(game.phase === 'bid' && game.bidTurn === rightSeat) || (game.phase === 'play' && game.current === rightSeat) ? 'is-active' : ''}">${seatHtml(rightSeat)}</div>
          <div class="ddz-center">
            <div class="ddz-bottom-row">
              <span class="ddz-bottom-label">底牌</span>
              <div class="ddz-bottom-cards">${bottomHtml}</div>
            </div>
            <div class="ddz-status-row">
              <span class="${dotCls}"></span>
              <span class="ddz-status-text">${escapeHtml(statusText)}</span>
              <span class="ddz-multiplier">${game.landlord >= 0 ? `倍数 ×${game.multiplier}` : ''}</span>
            </div>
            <div class="ddz-trick">${trickHtml}</div>
          </div>
          <div class="ddz-human-head">${headHtml}</div>
          <div class="ddz-hand-wrap"><div class="ddz-hand" id="ddz-online-hand" aria-label="你的手牌">${handHtml}</div></div>
        </div>
        <div class="ddz-actions" id="ddz-online-actions">${actionsHtml}</div>
        <p class="games-note" id="ddz-online-hint">${hintHtml}</p>
      </section>
      <aside class="ddz-side">
        <section class="card ddz-rules-card">${rulesDetails('斗地主 · 规则速查', rulesHtml(), true)}</section>
        <section class="card ddz-log-card">
          <div class="ddz-log-head"><h3>${icon('history')} 对局记录</h3><span>第 ${game.round} 局</span></div>
          <ul class="ddz-log" id="ddz-online-log">${logHtml}</ul>
        </section>
      </aside>
    </div>`;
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
    room.setBody(gameHtml());
    fitHandSpacing(rootEl.querySelector('#ddz-online-hand'));
    maybeResultToast();
  }

  // ---------- 房主权威逻辑 ----------

  function deal(incrementRound = true) {
    if (!room || !room.conn.isHost) return;
    clearBotTimer();
    const deck = shuffle(createDeck());
    const hands = [[], [], []];
    for (let i = 0; i < 51; i++) hands[i % 3].push(deck[i]);
    const bottom = deck.slice(51);
    for (let i = 0; i < 3; i++) sortHand(hands[i]);
    const prevRound = game ? game.round : 0;
    const round = incrementRound ? prevRound + 1 : Math.max(1, prevRound);
    game = makeGame(round);
    game.hands = hands;
    game.bottom = bottom;
    phase = 'playing';
    selected.clear();
    addLog(!incrementRound
      ? '无人叫地主，已重新发牌'
      : (prevRound > 0 ? '已重新发牌，等待叫地主' : '已发牌，等待叫地主'));
    publish();
    scheduleBot();
  }

  function setLandlord(player) {
    clearBotTimer();
    game.landlord = player;
    game.hands[player].push(...game.bottom);
    sortHand(game.hands[player]);
    game.phase = 'play';
    game.current = player;
    game.lastPlay = null;
    game.passCount = 0;
    game.actions = ['', '', ''];
    game.actions[player] = '叫地主';
    addLog(`${shortName(player)} 成为地主，获得底牌`);
    selected.clear();
    publish();
    scheduleBot();
  }

  function hostBidAction(seat, call) {
    if (!game || game.phase !== 'bid' || game.bidTurn !== seat) return { ok: false, message: '当前不能叫地主' };
    if (call) {
      game.actions[seat] = '叫地主';
      addLog(`${shortName(seat)} 叫地主`);
      setLandlord(seat);
    } else {
      game.actions[seat] = '不叫';
      addLog(`${shortName(seat)} 不叫地主`);
      if (game.bidTurn >= 2) {
        addLog('三人都不叫，重新发牌');
        deal(false);
      } else {
        game.bidTurn += 1;
        selected.clear();
        publish();
        scheduleBot();
      }
    }
    return { ok: true };
  }

  function endGame(winner) {
    clearBotTimer();
    game.phase = 'over';
    const landlordWin = winner === game.landlord;
    const farmers = [0, 1, 2].filter((s) => s !== game.landlord);
    if (landlordWin && farmers.every((s) => game.playCounts[s] === 0)) {
      game.multiplier *= 2;
      addLog('春天！倍数翻倍');
    }
    if (!landlordWin && game.playCounts[game.landlord] <= 1) {
      game.multiplier *= 2;
      addLog('反春！倍数翻倍');
    }
    game.result = { winner, landlordWin };
    addLog(`${shortName(winner)} 出完手牌，${landlordWin ? '地主' : '农民'}获胜`);
    selected.clear();
    publish();
  }

  function playCards(player, cards, info) {
    const ids = new Set(cards.map((c) => c.id));
    game.hands[player] = game.hands[player].filter((c) => !ids.has(c.id));
    game.lastPlay = { player, cards, info };
    game.passCount = 0;
    game.playCounts[player] += 1;
    game.actions = ['', '', ''];
    game.actions[player] = `出了 ${info.label}`;
    if (info.type === 'bomb' || info.type === 'rocket') {
      game.multiplier *= 2;
      game.bombs += 1;
      addLog(`${shortName(player)} 出了${info.label}，倍数 ×2`);
    } else {
      addLog(`${shortName(player)} 出了 ${info.label}（${cards.length} 张）`);
    }
    if (game.hands[player].length === 0) {
      endGame(player);
      return;
    }
    game.current = (player + 1) % 3;
    selected.clear();
    publish();
    scheduleBot();
  }

  function hostPlay(seat, cardIds) {
    if (!game || game.phase !== 'play' || game.current !== seat) return { ok: false, message: '还没轮到你出牌' };
    const idSet = new Set(cardIds || []);
    const cards = game.hands[seat].filter((c) => idSet.has(c.id));
    if (!cards.length) return { ok: false, message: '请先点击手牌选择要出的牌' };
    const info = parsePattern(cards);
    if (!info) return { ok: false, message: '所选的牌不符合斗地主牌型，请重新选择' };
    if (game.lastPlay && !canBeat(info, game.lastPlay.info)) {
      return { ok: false, message: `管不上上家的${game.lastPlay.info.label}，请重新选择` };
    }
    selected.clear();
    playCards(seat, cards, info);
    return { ok: true };
  }

  function passTurn(player) {
    if (!game || !game.lastPlay || game.lastPlay.player === player) return { ok: false, message: '你是本轮先手，必须出牌' };
    game.actions[player] = '不要';
    addLog(`${shortName(player)} 不要`);
    game.passCount += 1;
    if (game.passCount >= 2) {
      const leader = game.lastPlay.player;
      game.lastPlay = null;
      game.passCount = 0;
      game.current = leader;
      game.actions = ['', '', ''];
      addLog(`${shortName(leader)} 获得新一轮出牌权`);
    } else {
      game.current = (game.current + 1) % 3;
    }
    selected.clear();
    publish();
    scheduleBot();
    return { ok: true };
  }

  function hostPass(seat) {
    if (!game || game.phase !== 'play' || game.current !== seat) return { ok: false, message: '还没轮到你出牌' };
    if (!game.lastPlay || game.lastPlay.player === seat) return { ok: false, message: '你是本轮先手，必须出牌' };
    return passTurn(seat);
  }

  function scheduleBot() {
    clearBotTimer();
    if (!room || !room.conn.isHost || phase !== 'playing' || !game) return;
    if (game.phase === 'bid') {
      const seat = game.bidTurn;
      const occ = seatRoom.snapshot()[seat];
      if (!occ || occ.type !== 'bot') return;
      botTimer = setTimeout(() => {
        botTimer = null;
        if (!room || !room.conn.active || !room.conn.isHost || phase !== 'playing' || !game || game.phase !== 'bid' || game.bidTurn !== seat) return;
        const cur = seatRoom.snapshot()[seat];
        if (!cur || cur.type !== 'bot') return;
        hostBidAction(seat, aiWantBid(game.hands[seat]));
      }, seat === 1 ? 520 : 460);
    } else if (game.phase === 'play') {
      const seat = game.current;
      const occ = seatRoom.snapshot()[seat];
      if (!occ || occ.type !== 'bot') return;
      botTimer = setTimeout(() => {
        botTimer = null;
        if (!room || !room.conn.active || !room.conn.isHost || phase !== 'playing' || !game || game.phase !== 'play' || game.current !== seat) return;
        const cur = seatRoom.snapshot()[seat];
        if (!cur || cur.type !== 'bot') return;
        const move = decideAiMove(game, seat);
        if (move) {
          playCards(seat, move.cards, move.info);
          return;
        }
        const pr = passTurn(seat);
        if (!pr.ok) {
          const hand = game.hands[seat];
          const lead = decideAiMove({ ...game, lastPlay: null }, seat)
            || chooseLeadMove(generateCandidates(hand), hand);
          if (lead) playCards(seat, lead.cards, lead.info);
        }
      }, 660);
    }
  }

  function startGame() {
    if (!room || !room.conn.isHost) return;
    if (!seatRoom.canStart()) {
      toast('还需要至少一名玩家或开启人机补齐', 'info', 1800);
      return;
    }
    selected.clear();
    deal(true);
    toast('开始发牌，请决定是否叫地主', 'success', 1600);
  }

  function backToLobby() {
    if (!room || !room.conn.isHost) return;
    clearBotTimer();
    phase = 'lobby';
    game = null;
    selected.clear();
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
      if (phase === 'playing' && game) {
        const activeSeat = game.phase === 'bid' ? game.bidTurn : (game.phase === 'play' ? game.current : -1);
        if (activeSeat >= 0) {
          const occ = seatRoom.snapshot()[activeSeat];
          if (occ && occ.type === 'human') clearBotTimer();
        }
      }
      publish();
    }
  }

  function doHint(seat) {
    if (!game || game.phase !== 'play' || game.current !== seat) return;
    const hand = game.hands[seat];
    const candidates = generateCandidates(hand);
    let move = null;
    if (!game.lastPlay) move = chooseLeadMove(candidates, hand);
    else {
      const beats = candidates.filter((c) => canBeat(c.info, game.lastPlay.info));
      move = chooseBeatMove(beats, hand);
    }
    if (!move) {
      toast(game.lastPlay ? '没有能管上的牌，可以选择「不要」' : '没有可出的牌', 'info', 1800);
      return;
    }
    selected = new Set(move.cards.map((c) => c.id));
    toast(`已为你选中：${move.info.label}`, 'info', 1400);
    render();
  }

  function sendAction(action) {
    if (!room || !room.conn.link) return;
    selected.clear();
    room.conn.link.send('action', { action });
    render();
  }

  function notify(uid, text) {
    if (!room || !room.conn.link || !room.conn.isHost) return;
    room.conn.link.send('notice', { to: uid, text });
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
        if (action.type === 'bid') {
          if (game.phase !== 'bid' || game.bidTurn !== seat) return;
          res = hostBidAction(seat, !!action.call);
        } else if (action.type === 'play') {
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
        if (phase === 'lobby') { game = null; selected.clear(); }
        render();
        if (phase === 'playing' && !game) conn.link.send('request-state');
      } else if (msg.kind === 'state' && msg.state) {
        if (typeof msg.seq === 'number' && msg.seq <= lastStateSeq) return;
        lastStateSeq = msg.seq || 0;
        game = msg.state;
        selected.clear();
        render();
      } else if (msg.kind === 'notice' && msg.to === conn.profile.uid) {
        toast(String(msg.text || ''), 'info', 1800);
      }
    }
  }

  function onClick(e) {
    if (!room || !room.conn.active || !room.conn.link) return;
    const conn = room.conn;

    const cardEl = e.target.closest('#ddz-online-hand .pc-card');
    if (cardEl) {
      if (!game || game.phase !== 'play') return;
      const seat = mySeat();
      if (seat < 0) { toast('观战中，无法出牌', 'info', 1400); return; }
      if (game.current !== seat) { toast('还没轮到你出牌，请稍候', 'info', 1300); return; }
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
        if (act === 'restart') { deal(true); return; }
        if (act === 'lobby') { backToLobby(); return; }
        if (act === 'start') { startGame(); return; }
        if (act === 'botfill') { toggleBotFill(); return; }
        const seat = mySeat();
        if (seat < 0 || !game) return;
        let res = { ok: true };
        if (act === 'call') res = hostBidAction(seat, true);
        else if (act === 'pass-bid') res = hostBidAction(seat, false);
        else if (act === 'play') res = hostPlay(seat, Array.from(selected));
        else if (act === 'pass') res = hostPass(seat);
        else if (act === 'hint') { doHint(seat); return; }
        if (res && res.ok === false && res.message) toast(res.message, 'info', 1600);
        return;
      }
      const seat = mySeat();
      if (seat < 0) { toast('观战中，无法操作', 'info', 1400); return; }
      if (!game) return;
      if (act === 'call') { if (game.phase === 'bid' && game.bidTurn === seat) sendAction({ type: 'bid', call: true }); return; }
      if (act === 'pass-bid') { if (game.phase === 'bid' && game.bidTurn === seat) sendAction({ type: 'bid', call: false }); return; }
      if (act === 'play') { if (game.phase === 'play' && game.current === seat) sendAction({ type: 'play', cardIds: Array.from(selected) }); return; }
      if (act === 'pass') { if (game.phase === 'play' && game.current === seat) sendAction({ type: 'pass' }); return; }
      if (act === 'hint') { doHint(seat); return; }
    }

    if (e.target.closest('#ddz-online-start')) { if (conn.isHost) startGame(); return; }
    if (e.target.closest('#ddz-online-botfill')) { if (conn.isHost) toggleBotFill(); return; }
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
    lastResultShown = '';
  }

  function onConnection(conn) {
    resetConnState();
    if (conn.isHost) {
      hostUid = conn.profile.uid;
      seatRoom = createSeatRoom({
        seatCount: 3, joinOrder: [0, 1, 2], botFill: true, allowBots: true, minHumans: 1,
        botName: (seat) => (seat === 1 ? 'AI·小满' : 'AI·阿澈'),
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
    html: onlinePageHtml('斗地主', '经典三人扑克 · 联机房间 · 缺位人机补齐', '联机'),
    mount(root) {
      rootEl = root;
      room = setupOnlineRoom({
        root,
        gameId: 'doudizhu',
        capacity: 3,
        initialCode,
        entry: {
          title: '斗地主',
          subtitle: '创建房间或输入 6 位房间码，三人联机叫地主；空位可由 AI 人机补齐。',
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
          const activeNow = phase === 'playing' && !!game && game.phase !== 'over';
          const seat = seatRoom.removeGuest(peer.uid, activeNow);
          if (had && seat >= 0) {
            if (activeNow) {
              const activeSeat = game.phase === 'bid' ? game.bidTurn : (game.phase === 'play' ? game.current : -1);
              if (activeSeat >= 0) {
                const occ = seatRoom.snapshot()[activeSeat];
                if (occ && occ.type === 'bot') scheduleBot();
              }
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
      // 按住左键滑过一串手牌即可连选（容器每次重绘都换新，用选择器定位）
      enableCardDragSelect(root, {
        handSelector: '#ddz-online-hand',
        enabled: () => !!game && game.phase === 'play' && mySeat() >= 0 && game.current === mySeat(),
        selectedIds: () => selected,
        setSelected: (set) => { selected = set; },
        onCommit: () => { render(); },
      });
      resizeHandler = () => fitHandSpacing(rootEl && rootEl.querySelector('#ddz-online-hand'));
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
