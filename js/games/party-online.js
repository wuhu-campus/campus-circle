// 聚会身份桌游联机：仅真人房间，房主洗牌并将身份私发给对应玩家，不提供人机
// 自测用：URL 带 ?test=1 时，房主可以在大厅「一键补满测试席位」，把房间填满做满人流程回归。

import { icon, escapeHtml, toast } from '../ui.js';
import { rulesDetails, shuffle } from './common.js';
import { onlinePageHtml, setupOnlineRoom, seatChipHtml } from './online-common.js';
import { createSeatRoom } from './room.js';
import {
  PARTY_CONFIGS, SANGUOSHA_GENERALS, countRoles, campSummary, roleCardHtml,
  generalBrief, generalCardHtml, findGeneral,
} from './party.js';
import { miniOrnamentHtml } from './sanguosha-ornaments.js';

function generalHtmlOf(secret) {
  if (!secret || !secret.general) return '';
  return generalCardHtml(secret.general, secret.role);
}

export function createPartyOnline(gameId, opts = {}) {
  const initialCode = opts.initialCode || '';
  const cfg = PARTY_CONFIGS[gameId];
  if (!cfg) {
    return {
      html: `<div class="games-page"><div class="card">未知桌游</div></div>`,
      mount() {},
      destroy() {},
    };
  }

  let room = null;
  let rootEl = null;
  let seatRoom = null;
  let phase = 'lobby';
  let lobby = null;
  let hostGone = false;
  let hostUid = '';
  let hostTimer = null;
  let seqLobby = 0;
  let lastLobbySeq = 0;
  let useGenerals = !!cfg.supportsGenerals;
  let roomMode = cfg.defaultMode || (cfg.modes ? cfg.modes[0].id : '');
  let dealSeq = 0;
  let deal = null;
  let secrets = new Map();
  let mySecret = null;
  let revealed = false;
  let requestedSeq = 0;
  let lastDealSeqRendered = 0;

  // 测试席位（?test=1）：房主本地把剩余座位补成「测试玩家N」，用于满人流程自测
  const testMode = /[?&]test=1\b/.test(String(window.location.search || ''));

  function myUid() {
    return room ? room.conn.profile.uid : '';
  }

  // 玩法模式（仅部分游戏有，如三国杀身份局 / 乱斗）
  function modeCfg() {
    if (!cfg.modes) return null;
    return cfg.modes.find((m) => m.id === roomMode) || cfg.modes[0];
  }

  function modeLimits() {
    if (!cfg.modes) return { min: cfg.min, max: cfg.max };
    const m = modeCfg();
    return { min: m.min, max: m.max };
  }

  function isMelee() {
    return roomMode === 'melee';
  }

  function mySeat() {
    if (!room || !lobby) return -1;
    const uid = myUid();
    const found = lobby.seats.find((s) => s.type === 'human' && s.uid === uid);
    return found ? found.seat : -1;
  }

  function publicDeal() {
    if (!deal) return null;
    const n = deal.players.length;
    const entries = countRoles(cfg.deck(n, deal.mode || roomMode));
    return {
      seq: deal.seq,
      playerCount: n,
      mode: deal.mode || roomMode,
      useGenerals: deal.useGenerals,
      players: deal.players.map((p) => ({
        index: p.index, seat: p.seat, name: p.name, uid: p.uid, color: p.color || 0, test: !p.uid,
      })),
      camp: campSummary(entries),
      meta: cfg.previewMeta(n, deal.useGenerals, deal.mode || roomMode),
    };
  }

  function buildLobby() {
    const seats = seatRoom.snapshot();
    const humanCount = seats.filter((s) => s.type === 'human').length;
    const testCount = seats.filter((s) => s.type === 'test').length;
    const total = humanCount + testCount;
    const cap = seatRoom.seatCount || cfg.max;
    const lim = modeLimits();
    return {
      phase,
      seats,
      hostUid,
      min: lim.min,
      max: cap,
      mode: roomMode,
      modeLabel: cfg.modes ? (modeCfg().label || '') : '',
      humanCount,
      testCount,
      totalCount: total,
      canDeal: total >= lim.min && total <= cap,
      supportsGenerals: !!cfg.supportsGenerals,
      useGenerals: cfg.supportsGenerals ? useGenerals : false,
      dealt: phase === 'dealt' ? publicDeal() : null,
    };
  }

  function broadcastLobby() {
    if (!room || !room.conn.active || !room.conn.isHost || !room.conn.link) return;
    lobby = buildLobby();
    room.conn.link.send('lobby', { lobby, seq: ++seqLobby });
  }

  function sendSecretTo(uid) {
    if (!room || !room.conn.isHost || !room.conn.link) return;
    if (!deal || !uid || uid === hostUid) return;
    const secret = secrets.get(uid);
    if (!secret) return;
    room.conn.link.send('secret', { to: uid, secret });
  }

  function sendAllSecrets() {
    if (!room || !room.conn.isHost || !room.conn.link || !deal) return;
    for (const uid of secrets.keys()) {
      if (uid !== hostUid) sendSecretTo(uid);
    }
  }

  function publish() {
    if (room && room.conn.isHost) {
      lobby = buildLobby();
      broadcastLobby();
      try { if (room.conn.adv) room.conn.adv.update(); } catch (err) { console.error('[party-online] adv', err); }
    }
    render();
  }

  // ---------- 大厅视图 ----------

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
        <section class="card">${rulesDetails(cfg.title + ' · 规则助手', cfg.rulesHtml, true)}</section>
      </div>`;
    }
    const conn = room.conn;
    const isHost = conn.isHost;
    const count = lobby.humanCount;
    const testCount = lobby.testCount || 0;
    const total = lobby.totalCount != null ? lobby.totalCount : count;
    const lim = modeLimits();
    const enough = total >= lim.min;
    const seats = lobby.seats.map((occ) => {
      const isHostSeat = occ.type === 'human' && occ.uid === lobby.hostUid;
      const isMe = occ.type === 'human' && occ.uid === conn.profile.uid;
      const badge = isHostSeat ? '房主'
        : (occ.type === 'human' ? '玩家' : (occ.type === 'test' ? '测试席' : ''));
      if (occ.type === 'empty') {
        return `<div class="online-seat-card is-empty">${seatChipHtml(occ)}</div>`;
      }
      return `<div class="online-seat-card">${seatChipHtml(occ, {
        isMe,
        badge,
        sub: `${occ.seat + 1} 号位 · ${isHostSeat ? '主持发牌' : (occ.type === 'test' ? '不参与私发' : '等待发牌')}`,
        compact: true,
      })}</div>`;
    }).join('');

    const previewHtml = enough
      ? `<div class="party-preview party-online-preview">${buildPreview(cfg, total, lobby.useGenerals, lobby.mode || roomMode)}</div>`
      : `<div class="online-warn">${icon('info')} 当前已有 ${count} 名真人玩家，至少需要 ${lim.min} 人才能洗牌发牌；最多 ${lobby.max} 人。聚会${isMelee() ? '乱斗' : '身份'}局不提供人机。</div>`;

    let hostControls = '';
    if (isHost) {
      const generalToggle = cfg.supportsGenerals
        ? `<label class="party-check party-online-check">
            <input type="checkbox" id="party-online-generals" ${lobby.useGenerals ? 'checked' : ''}>
            <span><b>随机分配武将</b><small>从标准包 25 名武将中为每位玩家随机发一名不重复武将（含势力 / 体力上限 / 技能）</small></span>
          </label>`
        : '';
      const testTools = testMode
        ? `<div class="online-lobby-controls party-test-controls">
            <span class="online-lobby-wait">${icon('sparkles')} 测试席：${testCount} 个（仅房主本地占位、不接收身份私发）</span>
            <button class="btn btn-ghost btn-sm" id="party-online-testfill" type="button">${icon('users')}<span>一键补满测试席位</span></button>
            <button class="btn btn-ghost btn-sm" id="party-online-testclear" type="button"${testCount ? '' : ' disabled'}>${icon('trash')}<span>清空测试席位</span></button>
          </div>`
        : '';
      hostControls = `${generalToggle}${testTools}
        <div class="online-lobby-controls">
          <span class="online-lobby-wait">${icon('info')} 已加入 ${count} / ${lobby.max} 人${testCount ? `（含测试席 ${testCount}）` : ''}${enough ? '，可以发牌' : `，还需 ${lim.min - count} 人`}</span>
          <button class="btn btn-primary" id="party-online-deal" type="button"${lobby.canDeal ? '' : ' disabled'}>${icon('dice')}<span>洗牌并发牌</span></button>
        </div>`;
    } else {
      hostControls = `<div class="online-lobby-controls">
        <span class="online-lobby-wait">${icon('info')} 已加入 ${count} / ${lobby.max} 人，等待房主发牌${enough ? '' : `（至少 ${lim.min} 人）`}</span>
      </div>`;
    }

    const modePill = cfg.modes
      ? `<span class="party-mode-pill party-online-mode-pill">${isMelee() ? icon('trophy') : icon('crown')} ${escapeHtml(modeCfg().label)}</span>`
      : '';
    return `<div class="online-lobby party-online-lobby">
      <section class="card online-lobby-card">
        <div class="online-lobby-head">
          <span class="eyebrow">WAITING ROOM</span>
          <h2>${escapeHtml(cfg.title)}房间 · 真人${isMelee() ? '乱斗局' : '身份局'}</h2>
          ${modePill}
          <p>${isHost
            ? `本房间按 ${lobby.max} 人创建（${escapeHtml(modeCfg() ? modeCfg().label : '身份局')}），请等待真人玩家加入（至少 ${lim.min} 人即可洗牌）。${isMelee() ? '乱斗模式不分配身份，武将牌会单独私发到每位玩家的设备上。' : '身份会单独私发到每位玩家的设备上，其他玩家看不到你的身份。'}`
            : `你已进入房间，房主发牌后${isMelee() ? '武将牌' : '身份'}会私发到你的设备上。本房间仅支持真人玩家，不提供人机。`}</p>
        </div>
        <div class="online-seat-grid party">${seats}</div>
        ${previewHtml}
        ${hostControls}
      </section>
      <section class="card">${rulesDetails(cfg.title + ' · 规则助手', cfg.rulesHtml, true)}</section>
    </div>`;
  }

  function buildPreview(cfgObj, count, gen, mode) {
    const entries = countRoles(cfgObj.deck(count, mode));
    const chips = entries.map(({ role, count: n }) =>
      `<span class="party-role-chip tone-${role.tone || 'good'}"><b>${role.emoji || ''} ${escapeHtml(role.name)}</b><em>×${n}</em></span>`).join('');
    return `<div class="party-preview-head">
        <span>${mode === 'melee' ? '乱斗配置预览' : '身份配置预览'}</span>
        <span class="party-preview-total">${count} 人局</span>
      </div>
      <div class="party-role-chips">${chips}</div>
      <div class="party-camp-summary">${icon('users')} ${escapeHtml(campSummary(entries))}</div>
      <div class="party-preview-meta">${icon('info')} ${escapeHtml(cfgObj.previewMeta(count, gen, mode))}</div>`;
  }

  // ---------- 已发牌视图 ----------

  function overviewRowsHtml() {
    if (!deal) return '';
    return deal.players.map((p) => `<div class="party-host-item tone-${p.role.tone || 'good'}">
        <span class="party-host-seat">${p.seat}</span>
        <div class="party-host-main">
          <div class="party-host-name">${escapeHtml(p.name)}${p.uid ? '' : ' <em>测试席</em>'}</div>
          <div class="party-host-role">${p.role.emoji || ''} ${escapeHtml(p.role.name)}</div>
          ${p.general ? `<div class="party-host-general">${miniOrnamentHtml(findGeneral(p.general))}${icon('crown')} ${escapeHtml(generalBrief(p.general, p.role))}</div>` : ''}
        </div>
        <span class="party-host-camp">${escapeHtml(p.role.camp)}</span>
      </div>`).join('');
  }

  function dealtHtml() {
    const conn = room.conn;
    const isHost = conn.isHost;
    const uid = conn.profile.uid;
    const pub = lobby.dealt;
    if (!pub) {
      return `<div class="online-lobby"><section class="card online-lobby-card"><div class="online-waiting">${icon('refresh')}<span>正在同步牌局信息…</span></div></section></div>`;
    }
    const included = pub.players.some((p) => p.uid === uid);
    const syncOk = mySecret && mySecret.seq === pub.seq;
    const myPub = pub.players.find((p) => p.uid === uid);

    const meleeNow = (pub.mode || roomMode) === 'melee';
    let identityHtml = '';
    if (!included) {
      identityHtml = `<section class="card party-online-wait card">
        ${icon('info')}
        <div>
          <b>你未参与本局发牌</b>
          <p>你是在发牌之后加入房间的。等待房主重新洗牌发牌，届时会把你纳入本局并私发${meleeNow ? '武将牌' : '身份'}。</p>
        </div>
      </section>`;
    } else if (!syncOk) {
      identityHtml = `<section class="card party-online-wait card">
        ${icon('refresh')}
        <div>
          <b>正在接收你的${meleeNow ? '武将牌' : '身份牌'}…</b>
          <p>${meleeNow ? '武将牌' : '身份'}由房主单独私发到你的设备，若长时间未出现可点击下方按钮重新获取。</p>
          <button class="btn btn-ghost btn-sm" id="party-online-refresh-secret" type="button">${icon('refresh')}<span>重新获取</span></button>
        </div>
      </section>`;
    } else if (!revealed) {
      identityHtml = `<section class="card party-online-cover card">
        <span class="party-pass-emoji">${cfg.emoji}</span>
        <span class="eyebrow">${meleeNow ? 'SECRET LOADOUT' : 'SECRET IDENTITY'}</span>
        <h2>${meleeNow ? '你的武将牌已送达' : '你的身份牌已送达'}</h2>
        <p>${myPub ? `你是 ${myPub.seat} 号位 · ${escapeHtml(myPub.name)}。` : ''}请确认周围没有其他玩家偷看后，再点击查看${meleeNow ? '自己的武将牌（乱斗模式没有身份）' : '自己的身份牌'}。</p>
        <button class="btn btn-primary" id="party-online-reveal" type="button">${icon('eye')}<span>${meleeNow ? '查看我的武将' : '查看我的身份'}</span></button>
      </section>`;
    } else {
      const player = { role: mySecret.role, general: mySecret.general, name: mySecret.name, seat: mySecret.seat };
      identityHtml = `<section class="card party-online-identity">
        <div class="party-online-identity-head">
          <div>
            <span class="eyebrow">${meleeNow ? '你的武将 · 仅本人可见' : '你的身份 · 仅本人可见'}</span>
            <p class="party-online-identity-sub">${escapeHtml(mySecret.name)} · ${mySecret.seat} 号位${isHost ? ' · 房主' : ''}</p>
          </div>
          <button class="btn btn-ghost btn-sm" id="party-online-cover-btn" type="button">${icon('lock')}<span>遮住身份</span></button>
        </div>
        ${roleCardHtml(player, mySecret.extraHtml || '', generalHtmlOf(mySecret))}
      </section>`;
    }

    const playersHtml = pub.players.map((p) => `<div class="online-seat-card">
        ${seatChipHtml(
          { type: p.test ? 'test' : 'human', uid: p.uid, name: p.name, color: p.color },
          {
            isMe: !!p.uid && p.uid === uid,
            badge: p.test ? '测试席' : (p.uid === pub.hostUid ? '房主' : '玩家'),
            sub: `${p.seat} 号位`,
            compact: true,
          },
        )}
      </div>`).join('');

    let actionsHtml = '';
    if (isHost) {
      actionsHtml = `<div class="online-lobby-controls party-online-actions">
          <button class="btn btn-ghost btn-sm" id="party-online-resend" type="button">${icon('send')}<span>重新发送身份</span></button>
          <button class="btn btn-primary" id="party-online-redeal" type="button">${icon('refresh')}<span>重新洗牌发牌</span></button>
          <button class="btn btn-ghost" id="party-online-back" type="button">${icon('users')}<span>返回大厅</span></button>
        </div>`;
    } else {
      actionsHtml = `<div class="online-lobby-controls party-online-actions">
          <button class="btn btn-ghost btn-sm" id="party-online-refresh-secret" type="button">${icon('refresh')}<span>重新获取身份</span></button>
          <span class="online-lobby-wait">${icon('info')} 等待房主重新洗牌或返回大厅…</span>
        </div>`;
    }

    const hostOverview = isHost ? `<section class="card party-host-card party-online-host">
        <div class="party-card-head">
          <div>
            <span class="eyebrow">HOST OVERVIEW</span>
            <h2>${icon('shield')} ${meleeNow ? '主持人本局总览' : '主持人身份总览'}</h2>
            <p>仅房主可见：下面列出了本局所有玩家的${meleeNow ? '武将（乱斗没有身份）' : '真实身份与武将'}。</p>
          </div>
          <span class="party-mode-pill">${cfg.emoji} 仅房主可见</span>
        </div>
        <div class="party-warn">${icon('info')}<span>警告：此区域会显示所有玩家的真实身份，请确保只有主持人（房主）可见，切勿投屏或让其他玩家看到屏幕！</span></div>
        <div class="party-host-summary">${icon('users')} ${pub.playerCount} 人局 · ${escapeHtml(pub.camp)}</div>
        <div class="party-host-meta">${icon('info')} ${escapeHtml(pub.meta)}</div>
        <div class="party-host-list">${overviewRowsHtml()}</div>
      </section>` : '';

    return `<div class="online-game party-online party-online-${cfg.id}">
      <section class="card online-lobby-card party-online-summary">
        <div class="online-lobby-head">
          <span class="eyebrow">DEALT · ${meleeNow ? '武将已私发' : '身份已私发'}</span>
          <h2>${escapeHtml(cfg.title)} · ${pub.playerCount} 人${meleeNow ? '乱斗局' : '局'}</h2>
          <p>${isHost
            ? (meleeNow
              ? '洗牌已完成，武将牌已单独发送给每位参与者（乱斗模式不发身份）。你可以查看自己的武将与下方总览，也可以重新洗牌或返回大厅。'
              : '洗牌已完成，身份牌已单独发送给每位参与者。你可以查看自己的身份与下方的主持人总览，也可以重新洗牌或返回大厅。')
            : (meleeNow
              ? '武将牌已由房主单独发送到你的设备。乱斗模式没有身份，所有玩家互为对手。'
              : '身份牌已由房主单独发送到你的设备，只有你自己能看到自己的身份；其他玩家的身份对你保密。')}</p>
        </div>
        <div class="party-online-result-chips">
          <span class="party-result-chip">${icon('users')} ${pub.playerCount} 名玩家${pub.players.some((p) => p.test) ? `（含 ${pub.players.filter((p) => p.test).length} 个测试席）` : '真人'}</span>
          <span class="party-result-chip">${icon('dice')} ${escapeHtml(cfg.title)}</span>
          <span class="party-result-chip">${icon(meleeNow ? 'trophy' : 'lock')} ${meleeNow ? '乱斗 · 无身份各自为战' : '身份私发'} · 不提供人机</span>
        </div>
        <div class="online-seat-grid party">${playersHtml}</div>
        <div class="party-camp-summary party-online-camp">${icon('users')} ${escapeHtml(pub.camp)}</div>
        <div class="party-preview-meta">${icon('info')} ${escapeHtml(pub.meta)}</div>
        ${actionsHtml}
      </section>
      ${identityHtml}
      ${hostOverview}
      <section class="card">${rulesDetails(cfg.title + ' · 规则助手', cfg.rulesHtml, true)}</section>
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
    room.setBody(dealtHtml());
    if (lobby.dealt && lobby.dealt.seq !== lastDealSeqRendered) {
      lastDealSeqRendered = lobby.dealt.seq;
    }
  }

  // ---------- 房主逻辑 ----------

  function doDeal() {
    if (!room || !room.conn.isHost || !seatRoom) return;
    const snap = seatRoom.snapshot();
    // 发牌参与者：真人 + 测试席位（测试席位只为满人流程占位，不收私发）
    const humans = snap
      .filter((s) => s.type === 'human' || s.type === 'test')
      .sort((a, b) => a.seat - b.seat);
    const n = humans.length;
    const lim = modeLimits();
    if (n < lim.min) {
      toast(`至少需要 ${lim.min} 名真人玩家才能发牌`, 'info', 1800);
      return;
    }
    if (n > (seatRoom.seatCount || cfg.max)) {
      toast(`本房间最多 ${seatRoom.seatCount || cfg.max} 名玩家参与本局`, 'info', 1800);
      return;
    }
    const roles = shuffle(cfg.deck(n, roomMode).slice());
    let generals = null;
    if (cfg.supportsGenerals && useGenerals) {
      generals = shuffle(SANGUOSHA_GENERALS.slice()).slice(0, n);
    }
    const seq = ++dealSeq;
    const players = humans.map((h, i) => ({
      index: i,
      seat: i + 1,
      uid: h.type === 'test' ? '' : h.uid,
      name: h.name || `玩家${i + 1}`,
      color: h.color || 0,
      role: roles[i],
      general: generals ? generals[i].id : '',
    }));
    const nextSecrets = new Map();
    humans.forEach((h, i) => {
      if (h.type === 'test') return;
      const p = players[i];
      const extraHtml = cfg.extra(p, players, roomMode) || '';
      nextSecrets.set(p.uid, {
        seq,
        gameId,
        uid: p.uid,
        index: p.index,
        seat: p.seat,
        name: p.name,
        role: p.role,
        general: p.general,
        extraHtml,
      });
    });
    deal = { seq, players, mode: roomMode, useGenerals: cfg.supportsGenerals && useGenerals, secrets: nextSecrets };
    secrets = nextSecrets;
    phase = 'dealt';
    mySecret = secrets.get(hostUid) || null;
    revealed = false;
    publish();
    sendAllSecrets();
    toast(isMelee() ? '已洗牌并将武将私发给每位玩家（乱斗无身份）' : '已洗牌并将身份私发给每位玩家', 'success', 2200);
  }

  function backToLobby() {
    if (!room || !room.conn.isHost) return;
    phase = 'lobby';
    deal = null;
    secrets = new Map();
    mySecret = null;
    revealed = false;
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

  function onMessage(msg) {
    const conn = room.conn;
    if (!conn.active) return;
    if (conn.isHost) {
      if (msg.kind === 'hello' || msg.kind === 'request-state') {
        broadcastLobby();
        sendSecretTo(msg.from);
      } else if (msg.kind === 'request-secret') {
        sendSecretTo(msg.from);
      }
      return;
    }
    if (msg.kind === 'lobby' && msg.lobby) {
      if (typeof msg.seq === 'number' && msg.seq <= lastLobbySeq) return;
      lastLobbySeq = msg.seq || 0;
      lobby = msg.lobby;
      phase = lobby.phase || 'lobby';
      if (lobby.mode) roomMode = lobby.mode;
      hostGone = false;
      if (phase === 'lobby') {
        mySecret = null;
        revealed = false;
        requestedSeq = 0;
        lastDealSeqRendered = 0;
        render();
      } else if (phase === 'dealt') {
        const dealSeqNow = lobby.dealt ? lobby.dealt.seq : 0;
        if (!lobby.dealt || !lobby.dealt.players.some((p) => p.uid === conn.profile.uid)) {
          mySecret = null;
        } else if (!mySecret || mySecret.seq !== dealSeqNow) {
          if (requestedSeq !== dealSeqNow && conn.link) {
            requestedSeq = dealSeqNow;
            conn.link.send('request-secret');
          }
        }
        render();
      }
    } else if (msg.kind === 'secret' && msg.to === conn.profile.uid && msg.secret) {
      const sec = msg.secret;
      if (mySecret && mySecret.seq === sec.seq) return;
      mySecret = sec;
      revealed = false;
      render();
    }
  }

  function onChange(e) {
    if (!room || !room.conn.active) return;
    const input = e.target;
    if (!input || input.id !== 'party-online-generals') return;
    if (!room.conn.isHost || phase !== 'lobby') return;
    useGenerals = !!input.checked;
    publish();
  }

  function onClick(e) {
    if (!room || !room.conn.active || !room.conn.link) return;
    const conn = room.conn;
    if (e.target.closest('#party-online-deal')) {
      if (conn.isHost) doDeal();
      return;
    }
    if (e.target.closest('#party-online-redeal')) {
      if (conn.isHost) doDeal();
      return;
    }
    if (e.target.closest('#party-online-resend')) {
      if (conn.isHost) {
        sendAllSecrets();
        toast('已重新发送身份给每位参与者', 'success', 1600);
      }
      return;
    }
    if (e.target.closest('#party-online-back')) {
      if (conn.isHost) backToLobby();
      return;
    }
    if (e.target.closest('#party-online-testfill')) {
      if (conn.isHost && seatRoom && testMode) {
        const added = seatRoom.fillTestSeats();
        publish();
        toast(added ? `已补 ${added} 个测试席位，房间满员` : '房间已经满员了', added ? 'success' : 'info', 1800);
      }
      return;
    }
    if (e.target.closest('#party-online-testclear')) {
      if (conn.isHost && seatRoom && testMode) {
        const removed = seatRoom.clearTestSeats();
        publish();
        toast(removed ? `已清空 ${removed} 个测试席位` : '没有测试席位', 'info', 1600);
      }
      return;
    }
    if (e.target.closest('#party-online-reveal')) {
      revealed = true;
      render();
      return;
    }
    if (e.target.closest('#party-online-cover-btn')) {
      revealed = false;
      render();
      return;
    }
    if (e.target.closest('#party-online-refresh-secret')) {
      if (!conn.isHost && conn.link) {
        conn.link.send('request-secret');
        toast('正在重新获取身份牌…', 'info', 1500);
      }
      return;
    }
  }

  function resetConnState() {
    if (hostTimer) { clearInterval(hostTimer); hostTimer = null; }
    seatRoom = null;
    phase = 'lobby';
    lobby = null;
    hostGone = false;
    hostUid = '';
    seqLobby = 0;
    lastLobbySeq = 0;
    dealSeq = 0;
    deal = null;
    secrets = new Map();
    mySecret = null;
    revealed = false;
    requestedSeq = 0;
    lastDealSeqRendered = 0;
    useGenerals = !!cfg.supportsGenerals;
    roomMode = cfg.defaultMode || (cfg.modes ? cfg.modes[0].id : '');
  }

  function onConnection(conn) {
    resetConnState();
    if (conn.isHost) {
      hostUid = conn.profile.uid;
      // 玩法模式由建房时选择的模式决定（如三国杀身份局 / 乱斗）
      if (cfg.modes) {
        roomMode = (cfg.modes.find((m) => m.id === conn.roomMode) || cfg.modes[0]).id;
      }
      const lim = modeLimits();
      const roomSize = Math.min(lim.max, Math.max(lim.min, Number(conn.roomSize) || cfg.defaultCount || lim.max));
      conn.roomSize = roomSize;
      conn.capacity = roomSize;
      seatRoom = createSeatRoom({
        seatCount: roomSize,
        joinOrder: Array.from({ length: roomSize }, (_, i) => i),
        allowBots: false,
        botFill: false,
        allowTestSeats: testMode,
        allowEmptySeats: true,
        minHumans: lim.min,
      });
      seatRoom.setHost({ uid: conn.profile.uid, name: conn.profile.name, color: conn.profile.color });
      phase = 'lobby';
      lobby = buildLobby();
      broadcastLobby();
      render();
      hostTimer = setInterval(() => {
        if (!room || !room.conn.isHost) return;
        broadcastLobby();
        if (phase === 'dealt') sendAllSecrets();
      }, 1300);
    } else {
      lobby = null;
      phase = 'lobby';
      render();
    }
  }

  const rangeText = cfg.modes
    ? cfg.modes.map((m) => `${m.label} ${m.min}-${m.max} 人`).join(' / ')
    : `${cfg.min}-${cfg.max} 人`;
  const entryModes = cfg.modes
    ? cfg.modes.map((m) => ({
      id: m.id,
      label: m.label,
      desc: m.desc,
      sizeRange: { min: m.min, max: m.max, default: m.default },
    }))
    : null;

  return {
    html: onlinePageHtml(cfg.title, `${rangeText} · 真人房间 · 房主发牌 · 私发（不提供人机）`, '联机'),
    mount(root) {
      rootEl = root;
      room = setupOnlineRoom({
        root,
        gameId,
        capacity: cfg.max,
        initialCode,
        entry: {
          title: cfg.title,
          subtitle: `创建真人房间或输入 6 位房间码（${rangeText}），创建时可选定玩法模式与本房间人数；由房主洗牌并将${cfg.modes ? '身份 / 武将' : '身份'}私发到每位玩家设备；不提供人机。`,
          tag: '联机',
          allowBots: false,
          party: true,
          initialCode: '',
          modes: entryModes,
          sizeRange: { min: cfg.min, max: cfg.max, default: cfg.defaultCount },
        },
        onConnection,
        onMessage,
        advertise() {
          // 大厅展示：测试席位也算已占座，满人房在大厅显示为「满员」
          if (!seatRoom) return null;
          const snap = seatRoom.snapshot();
          const humans = snap.filter((s) => s.type === 'human');
          const tests = snap.filter((s) => s.type === 'test');
          if (!tests.length) return null;
          return {
            humans: humans.length + tests.length,
            players: snap.filter((s) => s.type !== 'empty').map((s) => ({ uid: s.uid, name: s.name })).slice(0, 12),
          };
        },
        onPeers(peers) {
          if (room && room.conn.isHost) syncHostGuests(peers);
        },
        onPeerLeave(peer) {
          if (!room || !room.conn.isHost || !seatRoom) return;
          const had = seatRoom.findHumanSeat(peer.uid) >= 0;
          const seat = seatRoom.removeGuest(peer.uid, false);
          if (had && seat >= 0) publish();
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
      root.addEventListener('change', onChange);
    },
    // 房主离开这一页时由桌游外壳判断能不能托管（房间还在跑到别的页面也不掉线）
    parkInfo() {
      if (!room || !room.conn.active || !room.conn.isHost) return null;
      const code = room.conn.code;
      if (!code) return null;
      return { canPark: true, code, gameId, phase };
    },
    onHostResume() {
      if (!room || !rootEl) return;
      render();
      toast(`已回到房间 ${room.conn.code || ''}`, 'success', 1800);
    },
    destroy() {
      resetConnState();
      if (rootEl) {
        rootEl.removeEventListener('click', onClick);
        rootEl.removeEventListener('change', onChange);
      }
      if (room) { room.close(); room = null; }
      rootEl = null;
    },
  };
}
