// 躺平发育联机：房主运行权威模拟并广播快照，队友共同建造升级；空位由 AI 守夜助手补齐

import { icon, escapeHtml, toast } from '../ui.js';
import { rulesDetails } from './common.js';
import { onlinePageHtml, setupOnlineRoom, seatChipHtml, seatSummaryText } from './online-common.js';
import { createSeatRoom } from './room.js';
import {
  newState, updateTangping, applyTangpingAction, decideTangpingAiAction, runTangpingCoopAi, rulesHtml,
} from './tangping-engine.js';
import { tangpingLayoutHtml, mountTangpingStage } from './tangping-stage.js';
import { mountItemsBar } from './tangping-items.js?v=1';
import { DIFFICULTIES, DIFFICULTY_ORDER, difficultyLabel } from './tangping-difficulty.js';

function snapshotOf(state) {
  return {
    phase: state.phase,
    outcome: state.outcome,
    difficulty: state.difficulty,
    night: state.night,
    prep: state.prep,
    gold: state.gold,
    doorLevel: state.doorLevel,
    doorHp: state.doorHp,
    bedLevel: state.bedLevel,
    bedHp: state.bedHp,
    bedMode: !!state.bedMode,
    bedCount: state.bedCount || 0,
    beds: state.beds ? state.beds.map((b) => ({ ...b })) : null,
    slots: state.slots.map((s) => ({ id: s.id, x: s.x, y: s.y, tower: s.tower ? { ...s.tower } : null })),
    ghosts: state.ghosts.map((g) => ({ ...g })),
    beams: state.beams.map((b) => ({ ...b })),
    pushed: state.pushed,
    killed: state.killed,
    totalKills: state.totalKills,
    bossHpScale: state.bossHpScale,
    bossAtkScale: state.bossAtkScale,
    time: state.time,
    paused: state.paused,
    shake: state.shake,
    floatTexts: state.floatTexts.map((f) => ({ ...f })),
    // 道具箱：冷却 + 限时增益，客人的道具栏就是照这份快照画的
    items: state.items
      ? { cd: { ...(state.items.cd || {}) }, buffs: { ...(state.items.buffs || {}) } }
      : null,
  };
}

export function createTangpingOnline(opts = {}) {
  const initialCode = opts.initialCode || '';
  let room = null;
  let rootEl = null;
  let seatRoom = null;
  let phase = 'lobby';
  let lobby = null;
  let hostGone = false;
  let hostUid = '';
  let hostTimer = null;
  let snapTimer = null;
  let aiTimer = null;
  let seqLobby = 0;
  let seqState = 0;
  let lastLobbySeq = 0;
  let lastStateSeq = 0;
  let stage = null;
  let itemsBar = null;
  let stageMounted = false;
  let prevSnapPhase = '';
  let difficulty = 'normal';

  const state = newState({ difficulty });

  // 联机合作 · 一房多床：每个真人/AI 座位对应一张床、一份自己的金币
  const BED_COLORS = ['#6366f1', '#0ea5e9', '#f43f5e', '#f59e0b', '#10b981', '#a855f7', '#ec4899', '#14b8a6'];

  function seatSleepers() {
    const seats = seatRoom ? seatRoom.snapshot() : [];
    const map = new Map();
    const sleepers = [];
    seats.forEach((occ, seat) => {
      if (!occ || occ.type === 'empty') return;
      const key = occ.type === 'bot' ? `bot:${seat}` : `uid:${occ.uid}`;
      map.set(key, sleepers.length);
      sleepers.push({
        name: occ.name || (occ.type === 'bot' ? `AI·守夜${seat + 1}号` : `队友${seat + 1}`),
        color: BED_COLORS[((Number(occ.color) || 0) % 8 + 8) % 8],
        ai: occ.type === 'bot',
      });
    });
    return { sleepers, map };
  }

  function freshState() {
    if (!seatRoom) return newState({ difficulty });
    const { sleepers } = seatSleepers();
    if (!sleepers.length) return newState({ difficulty });
    return newState({
      coop: true,
      bedMode: true,
      bedCount: Math.max(2, sleepers.length),
      sleepers,
      difficulty,
    });
  }

  function myBed() {
    if (!room || !room.conn) return -1;
    const idx = seatSleepers().map.get(`uid:${room.conn.profile.uid}`);
    return idx == null ? -1 : idx;
  }

  function mySeat() {
    if (!room || !lobby) return -1;
    const uid = room.conn.profile.uid;
    const found = lobby.seats.find((s) => s.type === 'human' && s.uid === uid);
    return found ? found.seat : -1;
  }

  function buildLobby() {
    return {
      phase,
      seats: seatRoom.snapshot(),
      botFill: seatRoom.botFill,
      canStart: seatRoom.canStart(),
      hostUid,
      allowBots: true,
      difficulty,
    };
  }

  function broadcastLobby() {
    if (!room || !room.conn.active || !room.conn.isHost || !room.conn.link) return;
    lobby = buildLobby();
    room.conn.link.send('lobby', { lobby, seq: ++seqLobby });
  }

  function broadcastState() {
    if (!room || !room.conn.active || !room.conn.isHost || !room.conn.link) return;
    room.conn.link.send('state', { state: snapshotOf(state), seq: ++seqState });
  }

  function broadcastAll() {
    if (!room || !room.conn.active || !room.conn.isHost) return;
    broadcastLobby();
    if (phase === 'playing') broadcastState();
  }

  function publish() {
    if (room && room.conn.isHost) {
      lobby = buildLobby();
      broadcastLobby();
    }
    render();
  }

  function clearTimers() {
    if (hostTimer) { clearInterval(hostTimer); hostTimer = null; }
    if (snapTimer) { clearInterval(snapTimer); snapTimer = null; }
    if (aiTimer) { clearInterval(aiTimer); aiTimer = null; }
  }

  function clearRunTimers() {
    if (snapTimer) { clearInterval(snapTimer); snapTimer = null; }
    if (aiTimer) { clearInterval(aiTimer); aiTimer = null; }
  }

  function destroyStage() {
    if (itemsBar) {
      try { itemsBar.destroy(); } catch (err) { console.error('[tangping-online]', err); }
      itemsBar = null;
    }
    if (stage) {
      try { stage.destroy(); } catch (err) { console.error('[tangping-online]', err); }
      stage = null;
    }
    stageMounted = false;
  }

  // ---------- 大厅 / 对局外壳 ----------

  function playersBarHtml() {
    if (!lobby) return '';
    const conn = room.conn;
    const isHost = conn.isHost;
    const aiOn = lobby.seats.some((s) => s.type === 'bot');
    const seatsHtml = lobby.seats.map((occ) => {
      const isMe = occ.type === 'human' && occ.uid === conn.profile.uid;
      const badge = occ.type === 'bot' ? 'AI 守夜助手' : (occ.uid === lobby.hostUid ? '房主' : '队友');
      const sub = occ.type === 'bot' ? '自动建塔 / 升级' : (occ.uid === lobby.hostUid ? '可暂停 / 重开' : '可建造 / 升级');
      return `<div class="online-player">${seatChipHtml(occ, { isMe, badge, sub, compact: true })}</div>`;
    }).join('');
    return `${seatsHtml}
      <span class="tp-online-ai ${aiOn ? 'on' : 'off'}">${icon('bot')}<span>守夜助手：${aiOn ? '已开启' : '未开启'}</span></span>
      ${isHost ? `<button class="btn btn-ghost btn-sm" id="tp-online-lobby" type="button">${icon('users')}<span>返回大厅</span></button>` : ''}`;
  }

  function updatePlayersBar() {
    if (!rootEl) return;
    const bar = rootEl.querySelector('#tp-online-players');
    if (bar) bar.innerHTML = playersBarHtml();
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
        <section class="card">${rulesDetails('躺平发育 · 玩法速查', rulesHtml(), true)}</section>
      </div>`;
    }
    const isHost = room.conn.isHost;
    const seats = lobby.seats.map((occ, idx) => {
      const isHostSeat = occ.type === 'human' && occ.uid === lobby.hostUid;
      const isMe = occ.type === 'human' && occ.uid === room.conn.profile.uid;
      const badge = occ.type === 'bot' ? 'AI 守夜助手' : isHostSeat ? '房主' : '队友';
      const sub = occ.type === 'bot'
        ? '自动建塔升级'
        : isHostSeat ? '负责模拟 · 可暂停 / 重开' : `${idx + 1} 号位 · 共同守夜`;
      return `<div class="online-seat-card">${seatChipHtml(occ, { isMe, badge, sub })}</div>`;
    }).join('');
    const unseated = !isHost && mySeat() < 0;
    const diffId = isHost ? difficulty : (lobby.difficulty || 'normal');
    const diff = DIFFICULTIES[diffId] || DIFFICULTIES.normal;
    const diffBlock = isHost
      ? `<div class="tp-setup-count tp-setup-diff">
          <span class="tp-setup-label">难度（房主选择，开局后全场统一）</span>
          <div class="tp-diff-row">
            ${DIFFICULTY_ORDER.map((id) => {
              const d = DIFFICULTIES[id];
              return `<button class="tp-diff-btn${id === diffId ? ' active' : ''}" data-diff="${id}" data-online-diff="${id}" type="button">
                <b>${d.label}</b><span>${d.hint}</span>
              </button>`;
            }).join('')}
          </div>
        </div>`
      : `<p class="online-seat-summary">${icon('info')}<span>难度：${difficultyLabel(diffId)} · ${diff.desc}（由房主选择）</span></p>`;
    const controls = isHost
      ? `<button class="btn btn-ghost btn-sm" id="tp-online-botfill" type="button">${icon('bot')}<span>${lobby.botFill ? '空位人机守夜助手：开' : '空位人机守夜助手：关'}</span></button>
         <button class="btn btn-primary" id="tp-online-start" type="button"${lobby.canStart ? '' : ' disabled'}>${icon('play')}<span>开始守夜</span></button>`
      : `<span class="online-lobby-wait">${icon('info')} 等待房主开始守夜…</span>`;
    return `<div class="online-lobby">
      <section class="card online-lobby-card">
        <div class="online-lobby-head">
          <span class="eyebrow">WAITING ROOM</span>
          <h2>躺平发育房间 · 合作守夜</h2>
          <p>${isHost
            ? '最多 4 人一起合作守夜：同一间宿舍摆几张床，每人一张床、各自的金币互不共用，房门和炮台位是大家共用的；猎梦先破门再一张一张地拆床，拆光所有床才算输。房主运行模拟、选难度并控制暂停 / 重开。'
            : '你已进入房间，房主开始后你就能用自己的金币建造炮台、减速塔并升级房门与自己的床。每人一张床、各自金币，难度由房主统一选择。'}</p>
        </div>
        <div class="online-seat-grid four">${seats}</div>
        <p class="online-seat-summary">${icon('users')}<span>${seatSummaryText(lobby.seats, lobby.seats.length)}</span></p>
        ${unseated ? '<p class="online-warn">房间已满，当前暂时观战；有人离开后可补位。</p>' : ''}
        ${diffBlock}
        <div class="online-lobby-controls">${controls}</div>
      </section>
      <section class="card">${rulesDetails('躺平发育 · 玩法速查', rulesHtml(), true)}</section>
    </div>`;
  }

  function gameHtml() {
    const isHost = room.conn.isHost;
    return `<div class="online-game tp-online">
      <div class="online-players-bar" id="tp-online-players">${playersBarHtml()}</div>
      ${tangpingLayoutHtml({
        showPause: isHost,
        showRestart: isHost,
        note: isHost
          ? '联机模式（房主）：你负责运行模拟，可暂停 / 重开；每人一张床、各自金币，房门与炮台位共用，空位由 AI 守夜助手用自己的钱补位。'
          : '联机模式：点建造位用你自己那张床的金币建造或升级，切换床看下方名字条；暂停与重开由房主控制。',
        buildExtraHtml: '<div class="tp-items-host" id="tp-items"></div>',
      })}
    </div>`;
  }

  function render() {
    if (!room || !rootEl || !room.conn.active) return;
    if (hostGone && !room.conn.isHost) {
      destroyStage();
      room.setBody(`<div class="room-notice card">${icon('info')}<div><b>房主已离开房间</b><p>请离开房间后重新创建或加入新的房间。</p></div></div>`);
      return;
    }
    if (phase === 'lobby' || !lobby) {
      destroyStage();
      room.setBody(lobbyHtml());
      return;
    }
    if (!stageMounted) {
      room.setBody(gameHtml());
      mountGameStage();
    } else {
      updatePlayersBar();
    }
  }

  function applySnapshot(snap) {
    if (!snap) return;
    const keepSel = state.selectedSlot;
    const prevPhase = state.phase;
    Object.assign(state, snap);
    if (snap.phase === 'over') state.selectedSlot = null;
    else if (prevPhase === 'over' && snap.phase === 'prep') state.selectedSlot = null;
    else state.selectedSlot = keepSel;
    if (state.floatTexts == null) state.floatTexts = [];
    // 多床：客人始终操作「自己那张床」
    const mine = myBed();
    if (state.beds && mine >= 0) state.activeBed = mine;
    prevSnapPhase = snap.phase;
    if (stage) stage.refresh();
  }

  function mountGameStage() {
    const isHost = room.conn.isHost;
    const conn = room.conn;
    stage = mountTangpingStage({
      root: rootEl,
      state,
      showPause: isHost,
      showRestart: isHost,
      waitHostOverlay: !isHost,
      canEdit: () => isHost || mySeat() >= 0,
      onStep(dt) {
        if (isHost && phase === 'playing') {
          updateTangping(state, dt);
          // 本机暂停/结束状态由快照广播同步给客人
        }
      },
      onAction(action) {
        if (isHost) {
          // 房主建房也只花自己那张床的钱
          const mine = myBed();
          const res = applyTangpingAction(state, mine >= 0 ? { ...action, bed: mine } : action);
          if (res.ok) broadcastState();
          return res;
        }
        if (mySeat() < 0) return { ok: false, message: '观战中，无法操作' };
        const bed = myBed();
        conn.link.send('action', { action: bed >= 0 ? { ...action, bed } : action });
        return { ok: true };
      },
      onPause(nextPaused) {
        if (!isHost) return;
        state.paused = !!nextPaused;
        broadcastState();
      },
      onRestart() {
        if (!isHost) return;
        Object.assign(state, freshState());
        const mine = myBed();
        if (state.beds && mine >= 0) state.activeBed = mine;
        if (stage) stage.resetUi();
        if (stage) stage.refresh();
        broadcastState();
        toast('游戏已重置，新的一轮开始', 'success', 1600);
      },
      onAgain() {
        if (!isHost) return;
        Object.assign(state, freshState());
        const mine = myBed();
        if (state.beds && mine >= 0) state.activeBed = mine;
        if (stage) stage.resetUi();
        if (stage) stage.refresh();
        broadcastState();
      },
    });
    stageMounted = true;
    itemsBar = mountItemsBar({
      root: rootEl,
      state,
      canUse: () => phase === 'playing' && state.phase !== 'over' && !state.paused
        && (isHost || mySeat() >= 0),
      onUse(itemId) {
        if (state.phase === 'over') return;
        const act = { type: `item-${itemId}` };
        if (isHost) {
          // 道具费记在房主自己那张床上，效果落全场
          const mine = myBed();
          const res = applyTangpingAction(state, mine >= 0 ? { ...act, bed: mine } : act);
          if (res && res.ok) broadcastState();
          else if (res && res.message) toast(res.message, 'info', 1700);
          if (stage) stage.refresh();
          if (itemsBar) itemsBar.refresh();
          return;
        }
        if (mySeat() < 0) { toast('观战中，无法使用道具', 'info', 1700); return; }
        const bed = myBed();
        conn.link.send('action', { action: bed >= 0 ? { ...act, bed } : act });
        if (itemsBar) itemsBar.refresh();
      },
    });
  }

  // ---------- 房主逻辑 ----------

  function runAiHelper() {
    if (!room || !room.conn.isHost || phase !== 'playing') return;
    if (!lobby) return;
    const hasBot = lobby.seats.some((s) => s.type === 'bot');
    if (!hasBot) return;
    if (state.phase === 'over' || state.paused) return;
    if (state.beds) {
      // 多床：AI 守夜助手各花各自床位的金币
      const done = runTangpingCoopAi(state);
      if (done) broadcastState();
      return;
    }
    const action = decideTangpingAiAction(state);
    if (action) {
      const res = applyTangpingAction(state, action);
      if (res.ok) broadcastState();
    }
  }

  function startTimers() {
    clearRunTimers();
    snapTimer = setInterval(() => {
      if (room && room.conn.isHost && phase === 'playing') broadcastState();
    }, 125);
    aiTimer = setInterval(() => {
      runAiHelper();
    }, 800);
  }

  function startGame() {
    if (!room || !room.conn.isHost) return;
    if (!seatRoom.canStart()) {
      toast('还需要至少一名玩家或开启人机助手', 'info', 1800);
      return;
    }
    Object.assign(state, freshState());
    const mine = myBed();
    if (state.beds && mine >= 0) state.activeBed = mine;
    phase = 'playing';
    destroyStage();
    stageMounted = false;
    lobby = buildLobby();
    room.setBody(gameHtml());
    mountGameStage();
    broadcastLobby();
    broadcastState();
    startTimers();
    toast(`守夜开始！每人一张床、各花各的钱，难度「${difficultyLabel(difficulty)}」`, 'success', 2000);
  }

  function backToLobby() {
    if (!room || !room.conn.isHost) return;
    clearRunTimers();
    destroyStage();
    phase = 'lobby';
    Object.assign(state, freshState());
    publish();
  }

  function toggleBotFill() {
    if (!room || !room.conn.isHost || phase !== 'lobby') return;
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
      if (phase === 'lobby') publish();
      else {
        lobby = buildLobby();
        broadcastAll();
        updatePlayersBar();
      }
    }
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
        broadcastAll();
      } else if (msg.kind === 'action' && msg.action) {
        if (phase !== 'playing') return;
        const seat = seatRoom.findHumanSeat(msg.from);
        if (seat < 0) return;
        if (state.phase === 'over') {
          notify(msg.from, '本局已结束，等待房主重新开始');
          return;
        }
        const bed = seatSleepers().map.get(`uid:${msg.from}`);
        const res = applyTangpingAction(state, bed == null ? msg.action : { ...msg.action, bed });
        if (res.ok) broadcastState();
        else if (res.message) notify(msg.from, res.message);
      }
    } else {
      if (msg.kind === 'lobby' && msg.lobby) {
        if (typeof msg.seq === 'number' && msg.seq <= lastLobbySeq) return;
        lastLobbySeq = msg.seq || 0;
        lobby = msg.lobby;
        phase = lobby.phase || 'lobby';
        hostGone = false;
        if (phase === 'lobby') {
          destroyStage();
          render();
        } else if (stageMounted) {
          updatePlayersBar();
        } else {
          render();
        }
        if (phase === 'playing' && !stageMounted) conn.link.send('request-state');
      } else if (msg.kind === 'state' && msg.state) {
        if (typeof msg.seq === 'number' && msg.seq <= lastStateSeq) return;
        lastStateSeq = msg.seq || 0;
        if (phase !== 'playing') {
          phase = 'playing';
          if (!stageMounted) render();
        }
        applySnapshot(msg.state);
      } else if (msg.kind === 'notice' && msg.to === conn.profile.uid) {
        toast(String(msg.text || ''), 'info', 1800);
      }
    }
  }

  function onClick(e) {
    if (!room || !room.conn.active) return;
    const conn = room.conn;
    if (e.target.closest('#tp-online-start')) { if (conn.isHost) startGame(); return; }
    if (e.target.closest('#tp-online-botfill')) { if (conn.isHost) toggleBotFill(); return; }
    if (e.target.closest('#tp-online-lobby')) { if (conn.isHost) backToLobby(); return; }
    const diffBtn = e.target.closest('[data-online-diff]');
    if (diffBtn) {
      if (!conn.isHost || phase !== 'lobby') return;
      const next = diffBtn.dataset.onlineDiff;
      if (next === difficulty) return;
      difficulty = next;
      publish();
      render();
      return;
    }
  }

  function resetConnState() {
    clearTimers();
    destroyStage();
    seatRoom = null;
    phase = 'lobby';
    lobby = null;
    hostGone = false;
    hostUid = '';
    seqLobby = 0;
    seqState = 0;
    lastLobbySeq = 0;
    lastStateSeq = 0;
    prevSnapPhase = '';
    Object.assign(state, freshState());
  }

  function onConnection(conn) {
    resetConnState();
    if (conn.isHost) {
      hostUid = conn.profile.uid;
      seatRoom = createSeatRoom({
        seatCount: 4, joinOrder: [0, 1, 2, 3], botFill: true, allowBots: true, minHumans: 1,
        botName: (seat) => `AI·守夜${seat + 1}号`,
      });
      seatRoom.setHost({ uid: conn.profile.uid, name: conn.profile.name, color: conn.profile.color });
      phase = 'lobby';
      lobby = buildLobby();
      broadcastLobby();
      render();
      hostTimer = setInterval(() => {
        if (!room || !room.conn.isHost) return;
        if (phase === 'lobby') broadcastLobby();
        else broadcastAll();
      }, 1300);
    } else {
      lobby = null;
      phase = 'lobby';
      render();
    }
  }

  return {
    html: onlinePageHtml('躺平发育', '合作塔防生存 · 联机房间 · 缺位 AI 守夜助手', '联机'),
    mount(root) {
      rootEl = root;
      room = setupOnlineRoom({
        root,
        gameId: 'tangping',
        capacity: 4,
        initialCode,
        entry: {
          title: '躺平发育',
          subtitle: '创建房间或输入 6 位房间码，与好友合作守夜；空位由 AI 守夜助手自动建塔升级。',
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
          const seat = seatRoom.removeGuest(peer.uid, phase === 'playing');
          if (had && seat >= 0) {
            if (phase === 'lobby') publish();
            else {
              lobby = buildLobby();
              broadcastAll();
              updatePlayersBar();
            }
          }
        },
        onHostLeft() {
          if (!room || room.conn.isHost) return;
          hostGone = true;
          toast('房主已离开房间', 'error', 2200);
          destroyStage();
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
