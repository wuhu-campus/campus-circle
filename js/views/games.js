// 桌游中心：首页入口 #/games 与各桌游路由分发（统一提供线下 / 联机模式选择）

import { icon, escapeHtml, toast, avatarHtml } from '../ui.js';
import { emptyState } from '../components.js';
import { gamesTop } from '../games/common.js';
import { copyText, normalizeRoomCode } from '../games/room.js';
import { takeParkedShell, peekParkedShell } from '../games/room-keeper.js';
import { watchLobby, gameMeta, GAME_ORDER, roomAgeText } from '../games/lobby.js';

// ---------------------------------------------------------------------------
// 棋牌引擎按需加载
// 原来这里把 6 款游戏的线下版 + 6 个联机版全部静态 import：只是打开「桌游中心」这张卡片列表，
// 也要先下载完 762KB / 38 个模块的棋牌规则代码，手机上首屏要等好几秒。
// 现在每款游戏都写成 () => import(...)，点进具体游戏（或选到联机模式）才拉对应模块。
// ---------------------------------------------------------------------------
const GAME_SPECS = {
  chess: {
    title: '中国象棋',
    subtitle: '红先黑后 · 完整走法校验 · 双人 / 三档人机',
    local: () => import('../games/chess.js'),
    online: () => import('../games/chess-online.js'),
    createOnline: (mod, code) => mod.createChessOnline({ initialCode: code }),
  },
  intlchess: {
    title: '国际象棋',
    subtitle: '8×8 标准棋盘 · 易位 / 吃过路兵 / 升变 · 双人 / 三档人机',
    local: () => import('../games/intlchess.js'),
    online: () => import('../games/intlchess-online.js'),
    createOnline: (mod, code) => mod.createIntlChessOnline({ initialCode: code }),
  },
  gomoku: {
    title: '五子棋',
    subtitle: '15×15 标准棋盘 · 双人 / 三档人机',
    local: () => import('../games/gomoku.js'),
    online: () => import('../games/gomoku-online.js'),
    createOnline: (mod, code) => mod.createGomokuOnline({ initialCode: code }),
  },
  doudizhu: {
    title: '斗地主',
    subtitle: '经典三人扑克 · 1 人 + 2 AI · 三档难度',
    local: () => import('../games/doudizhu.js'),
    online: () => import('../games/doudizhu-online.js'),
    createOnline: (mod, code) => mod.createDoudizhuOnline({ initialCode: code }),
  },
  guandan: {
    title: '掼蛋',
    subtitle: '四人两副牌 · 你与对家搭档 vs 两位 AI · 三档难度',
    local: () => import('../games/guandan.js'),
    online: () => import('../games/guandan-online.js'),
    createOnline: (mod, code) => mod.createGuandanOnline({ initialCode: code }),
  },
  tangping: {
    title: '躺平发育',
    subtitle: '多人分房塔防 · 本机同屏 / 联机',
    local: () => import('../games/tangping.js'),
    online: () => import('../games/tangping-online.js'),
    createOnline: (mod, code) => mod.createTangpingOnline({ initialCode: code }),
  },
};

const GAME_CARDS = [
  {
    id: 'chess',
    title: '中国象棋',
    emoji: '♟️',
    tone: '#d97706',
    playable: true,
    desc: '完整走法校验，支持将军 / 将死 / 困毙判定、悔棋与棋谱记录；可线下双人、人机对战或开房联机，空位 AI 补齐。',
    meta: [
      { icon: 'users', text: '线下 / 人机 / 联机' },
      { icon: 'refresh', text: '悔棋重开' },
    ],
    cta: '选择模式',
  },
  {
    id: 'intlchess',
    title: '国际象棋',
    emoji: '♞',
    tone: '#2563eb',
    playable: true,
    desc: '8×8 标准棋盘，完整实现王车易位、吃过路兵与兵升变，含将军 / 将死 / 逼和 / 子力不足判和；可线下双人、三档人机或开房联机，空位 AI 补齐。',
    meta: [
      { icon: 'users', text: '线下 / 人机 / 联机' },
      { icon: 'crown', text: '完整规则' },
    ],
    cta: '选择模式',
  },
  {
    id: 'gomoku',
    title: '五子棋',
    emoji: '⚫',
    tone: '#0ea5e9',
    playable: true,
    desc: '15×15 标准棋盘，支持本机双人 / 人机与房间码联机，空位与离房由 AI 补齐，自动判定五连与平局。',
    meta: [
      { icon: 'users', text: '双人 / 人机 / 联机' },
      { icon: 'bot', text: 'AI 补齐' },
    ],
    cta: '选择模式',
  },
  {
    id: 'doudizhu',
    title: '斗地主',
    emoji: '🃏',
    tone: '#16a34a',
    playable: true,
    desc: '经典 54 张三人扑克，支持单人对抗 AI 或房间码三人联机；空位与中途离房由 AI 接管，完整牌型与倍数结算。',
    meta: [
      { icon: 'users', text: '人机 / 三人联机' },
      { icon: 'sparkles', text: '智能提示' },
    ],
    cta: '选择模式',
  },
  {
    id: 'guandan',
    title: '掼蛋',
    emoji: '♠️',
    tone: '#0d9488',
    playable: true,
    desc: '四人两副牌 108 张，与对家搭档对抗对手；支持单人 + 3 AI 或四人联机，空位由 AI 补齐，含级牌、逢人配与升级。',
    meta: [
      { icon: 'users', text: '人机 / 四人联机' },
      { icon: 'bot', text: '对家 AI' },
    ],
    cta: '选择模式',
  },
  {
    id: 'tangping',
    title: '躺平发育',
    emoji: '🛏️',
    tone: '#6366f1',
    playable: true,
    desc: '塔防生存小游戏：每人一间宿舍房，躺床产金币、建炮台守门，撑过 6 夜猛鬼。本机同屏开局前选玩法（竞争分房 / 合作多人床 / 猎梦反向塔防），同屏真人至多 2 位，其余位置由 AI 室友补（合计 1~4 人，单人就是 1 真人 + AI 室友）；也能开房联机一起守。',
    meta: [
      { icon: 'shield', text: '塔防生存' },
      { icon: 'users', text: '本机 1~2 真人同屏 + AI' },
      { icon: 'bot', text: 'AI 室友可混搭' },
    ],
    cta: '选择模式',
  },
  {
    id: 'werewolf',
    title: '狼人杀',
    emoji: '🐺',
    tone: '#8b5cf6',
    playable: false,
    desc: '6-12 人身份发牌，自动配置狼人 / 神职 / 村民，支持狼队友视野与主持人总览；可线下传阅或真人开房私发身份（不提供人机）。',
    meta: [
      { icon: 'users', text: '6-12 人' },
      { icon: 'lock', text: '线下 / 联机私发' },
    ],
    cta: '选择模式',
  },
  {
    id: 'avalon',
    title: '阿瓦隆',
    emoji: '🏰',
    tone: '#ec4899',
    playable: false,
    desc: '5-10 人阵营发牌，内置任务人数表、角色视野提示与主持人身份总览；支持线下传阅或真人开房私发身份（不提供人机）。',
    meta: [
      { icon: 'users', text: '5-10 人' },
      { icon: 'book', text: '线下 / 联机私发' },
    ],
    cta: '选择模式',
  },
  {
    id: 'sanguosha',
    title: '三国杀',
    emoji: '⚔️',
    tone: '#ef4444',
    playable: false,
    desc: '4-8 人身份局，自动分配主公 / 忠臣 / 反贼 / 内奸，可选随机标准包武将；支持线下传阅或真人开房私发身份（不提供人机）。',
    meta: [
      { icon: 'users', text: '4-8 人' },
      { icon: 'crown', text: '线下 / 联机私发' },
    ],
    cta: '选择模式',
  },
];

const PLAYABLE_IDS = new Set(['chess', 'intlchess', 'gomoku', 'doudizhu', 'guandan', 'tangping']);
const PARTY_IDS = new Set(['werewolf', 'avalon', 'sanguosha']);
const LOBBY_IDS = new Set(['rooms', 'lobby']);
const PLAYABLE_COUNT = GAME_CARDS.filter((g) => g.playable).length;
const PARTY_COUNT = GAME_CARDS.filter((g) => !g.playable).length;

// 在线房间大厅的状态文案
const LOBBY_STATUS_TEXT = {
  connecting: ['正在连接房间大厅…', 'connecting'],
  live: ['云端实时同步', 'live'],
  local: ['本机联机（仅本浏览器）', 'local'],
  reconnecting: ['大厅重连中…', 'connecting'],
};

const LOBBY_TAG_TEXT = {
  connecting: ['同步中', 'connecting'],
  live: ['云端实时', 'live'],
  local: ['本机联机', 'local'],
  reconnecting: ['重连中', 'connecting'],
};

function lobbyStatusPill(status) {
  const [text, cls] = LOBBY_STATUS_TEXT[status] || ['正在同步…', 'connecting'];
  return `<span class="games-lobby-pill ${cls}"><i></i><span>${escapeHtml(text)}</span></span>`;
}

/** 实时在线人数胶囊（与状态胶囊并排）。 */
function lobbyOnlineChip(count, names) {
  const n = Math.max(1, Number(count) || 1);
  const tip = names && names.length
    ? `此刻在桌游中心：${names.slice(0, 8).join('、')}${names.length > 8 ? ` 等 ${names.length} 人` : ''}`
    : '此刻在桌游中心的人（近 20 秒内有动作才算在线）';
  return `<span class="games-lobby-online" title="${escapeHtml(tip)}"><i></i><b>${n}</b><span>人在线</span></span>`;
}

/** 顶部概览里的实时在线人数格子。 */
function hubOnlineStatHtml() {
  return `<div class="games-stat games-stat-live" aria-live="polite">
          <b id="games-online-count">1</b><span id="games-online-label">人在桌游中心</span>
        </div>`;
}

function hubLobbyBannerHtml() {
  return `<a class="card games-lobby-banner" href="#/games/rooms">
    <span class="games-lobby-banner-orb" aria-hidden="true"></span>
    <span class="games-lobby-banner-main">
      <span class="games-lobby-banner-tag" id="games-lobby-banner-live">${icon('refresh')}<span>同步中</span></span>
      <b id="games-lobby-banner-count">正在统计在线房间…</b>
      <small id="games-lobby-banner-desc">实时查看同学正开着的房间，房主掉线自动解散</small>
    </span>
    <span class="games-lobby-banner-cta">在线房间 ${icon('next')}</span>
  </a>`;
}

function hubBannerBinding(page) {
  const countEl = page.querySelector('#games-lobby-banner-count');
  const descEl = page.querySelector('#games-lobby-banner-desc');
  const liveEl = page.querySelector('#games-lobby-banner-live');
  const statEl = page.querySelector('#games-online-count');
  const statLabel = page.querySelector('#games-online-label');
  let online = 1;
  let roomsNow = [];
  let watcher = null;

  function paintCount() {
    if (!countEl) return;
    const parts = [];
    parts.push(`${online} 人在桌游中心`);
    parts.push(roomsNow.length ? `${roomsNow.length} 个房间正在等人` : '还没有人开房');
    countEl.textContent = parts.join(' · ');
  }

  function paintOnline(names) {
    if (statEl) statEl.textContent = String(online);
    if (statLabel) {
      statLabel.textContent = roomsNow.length
        ? `人在桌游中心 · ${roomsNow.length} 个房间`
        : '人在桌游中心';
    }
    if (countEl) countEl.title = Array.isArray(names) && names.length
      ? `此刻在桌游中心：${names.slice(0, 8).join('、')}${names.length > 8 ? ` 等 ${names.length} 人` : ''}`
      : '';
  }

  watcher = watchLobby({
    onStatus(status) {
      if (!liveEl) return;
      const [text, cls] = LOBBY_TAG_TEXT[status] || LOBBY_TAG_TEXT.connecting;
      liveEl.className = `games-lobby-banner-tag ${cls}`;
      liveEl.innerHTML = `${icon(cls === 'local' ? 'users' : 'link')}<span>${escapeHtml(text)}</span>`;
    },
    onOnline(count, names) {
      online = Math.max(1, Number(count) || 1);
      paintOnline(names);
      paintCount();
    },
    onRooms(rooms) {
      roomsNow = Array.isArray(rooms) ? rooms : [];
      paintCount();
      paintOnline();
      if (descEl) {
        if (!roomsNow.length) {
          descEl.textContent = '点进去看看，或者自己开一间，同学就能在大厅看到你的房间';
        } else {
          const top = roomsNow.slice(0, 2)
            .map((r) => `${gameMeta(r.game).title}·${(r.host && r.host.name) || '同学'}`)
            .join(' / ');
          descEl.textContent = `正在开：${top}${roomsNow.length > 2 ? ` 等 ${roomsNow.length} 间` : ''}`;
        }
      }
    },
  });
  return {
    close() { if (watcher) { watcher.close(); watcher = null; } },
  };
}

function hubHtml() {
  const cards = GAME_CARDS.map((g) => `<a class="card games-card ${g.playable ? 'is-playable' : 'is-party'}" href="#/games/${g.id}" style="--game-tone:${g.tone}">
      <div class="games-card-top">
        <span class="games-card-emoji">${g.emoji}</span>
        <span class="games-card-tag">${g.playable ? `${icon('check')} 可玩 · 联机` : `${icon('dice')} 聚会 · 联机`}</span>
      </div>
      <h3>${escapeHtml(g.title)}</h3>
      <p>${escapeHtml(g.desc)}</p>
      <div class="games-card-meta">
        ${g.meta.map((m) => `<span>${icon(m.icon)} ${escapeHtml(m.text)}</span>`).join('')}
      </div>
      <span class="games-card-cta">${escapeHtml(g.cta)} ${icon('next')}</span>
    </a>`).join('');

  return `<div class="games-page games-hub">
    <section class="games-hub-hero">
      <span class="games-hero-orb orb-1" aria-hidden="true"></span>
      <span class="games-hero-orb orb-2" aria-hidden="true"></span>
      <span class="games-hero-emoji ge-1" aria-hidden="true">♟️</span>
      <span class="games-hero-emoji ge-2" aria-hidden="true">🃏</span>
      <span class="games-hero-emoji ge-3" aria-hidden="true">🛏️</span>
      <div class="games-hub-head">
        <span class="eyebrow">CAMPUS GAMES</span>
        <h1>桌游中心 <span>课间来一局</span></h1>
        <p>每款桌游都提供「线下 / 联机」两种模式：象棋、五子棋、斗地主、掼蛋、躺平发育支持本机人机与房间码联机（缺位由 AI 补齐）；狼人杀、阿瓦隆、三国杀支持线下发牌或真人房间私发身份，不提供人机。开好房会出现在在线房间大厅，房主掉线即自动解散。</p>
        <div class="games-hub-stats" aria-label="桌游中心概览">
          ${hubOnlineStatHtml()}
          <div class="games-stat"><b>${PLAYABLE_COUNT}</b><span>款可玩 · 支持人机</span></div>
          <div class="games-stat"><b>${PARTY_COUNT}</b><span>款聚会身份局</span></div>
          <div class="games-stat"><b>${GAME_CARDS.length}</b><span>款均支持联机</span></div>
        </div>
      </div>
    </section>

    ${hubLobbyBannerHtml()}

    <div class="games-section-head">
      <h2>${icon('dice')} 选择桌游</h2>
      <span>点击卡片进入</span>
    </div>
    <div class="games-grid">${cards}</div>

    <div class="games-online-note card">
      ${icon('info')}
      <div>
        <b>玩法说明</b>
        <p>进入任意桌游后先选择「线下 / 本机」或「联机房间」：线下模式无需网络，可本机同屏或切换人机；联机模式创建房间后把 6 位房间码 / 邀请链接发给同学即可加入。象棋、五子棋、斗地主、掼蛋与躺平发育空位由 AI 人机补齐，中途离房自动转 AI；狼人杀、阿瓦隆、三国杀仅限真人玩家，身份单独私发到个人设备。</p>
      </div>
    </div>
  </div>`;
}

async function localShell(gameId, initialRoom) {
  const spec = GAME_SPECS[gameId];
  // 外壳 + 线下引擎 + 联机引擎并行下载，三者都到位再渲染模式选择页
  const [shellMod, localMod, onlineMod] = await Promise.all([
    import('../games/shell.js'),
    spec.local(),
    spec.online(),
  ]);
  const localInfo = {
    title: gameId === 'tangping' ? '本机 / 同屏模式' : '线下 / 本机模式',
    desc: gameId === 'tangping'
      ? '本机同屏：开局前先选玩法与人数——竞争各守一间房、合作几个人挤一张多人床共享金币、猎梦则是你当猎梦者去拆 AI 宿舍的床；同屏真人至多 2 位，剩下的位置由 AI 室友补，单人玩就是 1 位真人 + N 位 AI 室友。'
      : '不需要网络，直接在本机开局；可本机同屏或切换人机对战。',
    bullets: gameId === 'tangping'
      ? ['竞争 / 合作多人床 / 猎梦反向塔防 三种玩法', '真人与 AI 人数自选（合计 1~4）', '无需等待好友']
      : (gameId === 'doudizhu' || gameId === 'guandan'
        ? ['本机与 AI 对战', '完整规则判定', '无需等待好友']
        : ['面对面同屏游玩', '可切换三档人机', '无需等待好友']),
    icon: 'users',
  };
  return shellMod.createGameShell({
    gameId,
    title: spec.title,
    subtitle: spec.subtitle,
    tag: gameId === 'tangping' ? '本机' : '线下',
    allowBots: true,
    localInfo,
    onlineInfo: {
      title: '联机房间模式',
      desc: '创建云端房间并分享 6 位房间码，好友加入后一起玩；空位 AI 补齐。',
      bullets: gameId === 'tangping'
        ? ['房间码邀请好友', '合作建造守夜', '空位 AI 守夜助手']
        : (gameId === 'doudizhu'
          ? ['三人房间 · 缺位 AI', '离房自动转 AI', '房主权威发牌']
          : (gameId === 'guandan'
            ? ['四人组队 · 缺位 AI', '离房自动转 AI', '房主权威发牌']
            : ['房间码邀请好友', '空位可人机补齐', '离房自动转 AI'])),
      icon: 'link',
    },
    local: () => localMod.render(),
    online: ({ initialCode }) => spec.createOnline(onlineMod, initialCode),
    initialRoom: initialRoom || '',
  });
}

async function partyShell(gameId, initialRoom) {
  const [shellMod, partyMod, onlineMod] = await Promise.all([
    import('../games/shell.js'),
    import('../games/party.js'),
    import('../games/party-online.js'),
  ]);
  const cfg = partyMod.PARTY_CONFIGS[gameId];
  const modeText = cfg.modes
    ? cfg.modes.map((m) => `${m.label} ${m.min}-${m.max} 人`).join(' / ')
    : `${cfg.min}-${cfg.max} 人`;
  return shellMod.createGameShell({
    gameId,
    title: cfg.title,
    subtitle: `${modeText} · 线下传阅 / 联机私发（不提供人机）`,
    tag: '聚会',
    allowBots: false,
    party: true,
    localInfo: {
      title: '线下聚会发牌',
      desc: '同一台设备依次传阅查看身份，适合面对面围坐一起玩。',
      bullets: ['本机传阅看牌', '主持人总览', '不提供人机'],
      icon: 'users',
    },
    onlineInfo: {
      title: '联机真人房间',
      desc: '创建房间并分享 6 位房间码，房主洗牌后把身份私发到每个人设备。',
      bullets: ['仅真人玩家加入', '身份私发到个人', '不提供人机'],
      icon: 'link',
    },
    local: () => partyMod.renderParty(gameId),
    online: ({ initialCode }) => onlineMod.createPartyOnline(gameId, { initialCode }),
    initialRoom: initialRoom || '',
  });
}

// ---------------------------------------------------------------------------
// 在线房间大厅 #/games/rooms
// ---------------------------------------------------------------------------

function lobbyPageHtml() {
  return `<div class="games-page games-lobby">
    ${gamesTop('在线房间', '实时同步正在开的桌游房间 · 房主留在站内房间不散', '实时')}
    <section class="games-lobby-hero card">
      <div class="games-lobby-hero-main">
        <div id="lobby-pill-wrap">${lobbyStatusPill('connecting')}</div>
        <h2 id="lobby-count">正在统计在线房间…</h2>
        <p>这里列出全校此刻正在开的房间，旁边的「N 人在线」是此刻待在桌游中心的人数（近 20 秒内有动作就算在线，自己也在里面）。房主只要还留在校园圈网站里（切到首页、帖子、聊天都算），房间就一直挂着；房主关掉网站或断网约 20 秒，房间才会解散并从列表消失，不会留下点进去没人的「幽灵房间」。</p>
      </div>
      <div class="games-lobby-hero-actions">
        <button class="btn btn-ghost btn-sm" id="lobby-refresh" type="button">${icon('refresh')}<span>刷新</span></button>
        <a class="btn btn-primary btn-sm" href="#/games">${icon('plus')}<span>去开一间</span></a>
      </div>
    </section>
    <div id="lobby-body"></div>
    <div class="games-online-note card">
      ${icon('info')}
      <div>
        <b>房间什么时候会解散？</b>
        <p>联机房间靠房主的浏览器维持，没有常驻服务器。房主只要还在校园圈里（去首页、帖子、聊天等页面都行，房间会在后台继续托管，右下角有「返回房间」浮标），房间就一直在列表里；只有房主关掉网站或断网约 20 秒后，大厅才会把房间撤掉。想再玩需要房主重新开房并分享新的房间码。</p>
      </div>
    </div>
  </div>`;
}

function lobbyFiltersHtml(rooms, active) {
  const counts = {};
  rooms.forEach((r) => { counts[r.game] = (counts[r.game] || 0) + 1; });
  const chips = [`<button class="games-lobby-chip${active === 'all' ? ' is-active' : ''}" type="button" data-filter="all">全部<b>${rooms.length}</b></button>`];
  GAME_ORDER.forEach((id) => {
    const meta = gameMeta(id);
    const n = counts[id] || 0;
    const cls = ['games-lobby-chip'];
    if (active === id) cls.push('is-active');
    if (!n) cls.push('is-idle');
    chips.push(`<button class="${cls.join(' ')}" type="button" data-filter="${id}">${meta.emoji}${escapeHtml(meta.title)}<b>${n}</b></button>`);
  });
  return `<div class="games-lobby-filters" id="lobby-filters">${chips.join('')}</div>`;
}

function lobbyRoomCardHtml(r) {
  const meta = gameMeta(r.game);
  const capacity = Number(r.capacity) || meta.capacity;
  const humans = Math.max(1, Number(r.humans) || 1);
  const full = humans >= capacity;
  const code = normalizeRoomCode(r.code);
  const hostName = (r.host && r.host.name) || '同学';
  const hostColor = r.host && Number.isInteger(r.host.color) ? r.host.color : 0;
  const hostUid = (r.host && r.host.uid) || '';
  const players = (Array.isArray(r.players) ? r.players : [])
    .filter((p) => p && typeof p.name === 'string' && p.uid !== hostUid);
  const others = players.length
    ? `同桌：${escapeHtml(players.slice(0, 3).map((p) => p.name).join('、'))}${players.length > 3 ? ' 等' : ''}`
    : '还没有其他玩家加入';
  return `<article class="card games-lobby-room${full ? ' is-full' : ''}" style="--game-tone:${meta.tone}">
    <div class="games-lobby-room-head">
      <span class="games-lobby-emoji">${meta.emoji}</span>
      <div class="games-lobby-room-title">
        <b>${escapeHtml(meta.title)}</b>
        <small>${avatarHtml({ nickname: hostName, color: hostColor }, 'sm')}<span>房主 ${escapeHtml(hostName)}</span></small>
      </div>
      <span class="games-lobby-badge ${full ? 'full' : 'open'}">${full ? '满员' : '可加入'}</span>
    </div>
    <div class="games-lobby-code">
      <span>房间码</span>
      <b>${escapeHtml(code)}</b>
    </div>
    <div class="games-lobby-meta">
      <span>${icon('users')}<i>${humans}/${capacity} 人</i></span>
      <span class="games-lobby-age" data-age="${escapeHtml(code)}">${icon('history')}<i>${escapeHtml(roomAgeText(r))}</i></span>
      <span class="games-lobby-mode ${r.mode === 'local' ? 'local' : 'cloud'}">${r.mode === 'local' ? '本机' : '云端'}</span>
    </div>
    <p class="games-lobby-people">${others}</p>
    <div class="games-lobby-actions">
      <a class="btn btn-primary btn-sm" href="#/games/${encodeURIComponent(r.game)}?room=${encodeURIComponent(code)}">${icon('next')}<span>${full ? '进房间看看' : '加入房间'}</span></a>
      <button class="btn btn-ghost btn-sm" type="button" data-copy="${escapeHtml(code)}">${icon('link')}<span>复制房间码</span></button>
    </div>
  </article>`;
}

function createLobbyPage(query) {
  const rawFilter = String((query && query.game) || '');
  let filter = GAME_ORDER.includes(rawFilter) ? rawFilter : 'all';
  let rooms = [];
  let status = 'connecting';
  let onlineCount = 1;
  let onlineNames = [];
  let watcher = null;
  let pageEl = null;
  let ageTimer = null;

  const emptyHtml = () => emptyState(
    'dice',
    filter === 'all' ? '暂时没有在线房间' : '这个桌游还没有人开房',
    '房主一开房就会出现在这里；房主关掉网站或断网，房间才会解散。',
    `<a class="btn btn-primary" href="#/games">去桌游中心开局</a>`,
  );

  function paintStatus() {
    if (!pageEl) return;
    const wrap = pageEl.querySelector('#lobby-pill-wrap');
    if (wrap) wrap.innerHTML = `${lobbyStatusPill(status)}${lobbyOnlineChip(onlineCount, onlineNames)}`;
  }

  function paint() {
    if (!pageEl) return;
    paintStatus();
    const countEl = pageEl.querySelector('#lobby-count');
    if (countEl) {
      const people = `<span class="games-lobby-count-online">${Math.max(1, onlineCount)} 人在线</span>`;
      countEl.innerHTML = rooms.length
        ? `<b>${rooms.length}</b> 个房间正在等你 ${people}`
        : `现在还没有人开房 · ${people}`;
    }
    const body = pageEl.querySelector('#lobby-body');
    if (!body) return;
    const list = filter === 'all' ? rooms : rooms.filter((r) => r.game === filter);
    body.innerHTML = `${lobbyFiltersHtml(rooms, filter)}
      <div class="games-lobby-grid">${list.length ? list.map(lobbyRoomCardHtml).join('') : emptyHtml()}</div>`;
  }

  function refreshAges() {
    if (!pageEl || !rooms.length) return;
    pageEl.querySelectorAll('[data-age]').forEach((el) => {
      const code = normalizeRoomCode(el.dataset.age);
      const found = rooms.find((r) => normalizeRoomCode(r.code) === code);
      const target = el.querySelector('i');
      if (found && target) target.textContent = roomAgeText(found);
    });
  }

  function bind() {
    if (!pageEl) return;
    const body = pageEl.querySelector('#lobby-body');
    if (body) {
      body.addEventListener('click', async (ev) => {
        const target = ev.target;
        const chip = target && target.closest ? target.closest('[data-filter]') : null;
        if (chip) {
          const next = String(chip.dataset.filter || 'all');
          filter = next === filter ? 'all' : next;
          paint();
          return;
        }
        const copyBtn = target && target.closest ? target.closest('[data-copy]') : null;
        if (copyBtn) {
          const code = normalizeRoomCode(copyBtn.dataset.copy);
          const ok = await copyText(code);
          toast(ok ? `已复制房间码 ${code}` : `房间码：${code}`, 'success', 1600);
        }
      });
    }
    const refresh = pageEl.querySelector('#lobby-refresh');
    if (refresh) {
      refresh.addEventListener('click', () => {
        if (watcher) watcher.refresh();
        toast('正在刷新在线房间…', '', 1400);
      });
    }
  }

  return {
    html: lobbyPageHtml(),
    mount(page) {
      pageEl = page;
      bind();
      paint();
      watcher = watchLobby({
        onStatus(next) {
          status = next || 'connecting';
          paintStatus();
        },
        onOnline(count, names) {
          onlineCount = Math.max(1, Number(count) || 1);
          onlineNames = Array.isArray(names) ? names : [];
          paintStatus();
          paint();
        },
        onRooms(list) {
          rooms = Array.isArray(list) ? list : [];
          paint();
        },
      });
      ageTimer = setInterval(refreshAges, 15000);
    },
    destroy() {
      if (watcher) { try { watcher.close(); } catch (_) { /* ignore */ } watcher = null; }
      if (ageTimer) { clearInterval(ageTimer); ageTimer = null; }
      pageEl = null;
      rooms = [];
    },
  };
}

export async function renderGames(ctx, id, query) {
  const key = String(id || '').trim();
  if (!key) {
    let banner = null;
    return {
      html: hubHtml(),
      mount(page) {
        banner = hubBannerBinding(page);
      },
      destroy() {
        if (banner) { banner.close(); banner = null; }
      },
    };
  }
  if (LOBBY_IDS.has(key)) return createLobbyPage(query);
  const initialRoom = query && query.room ? String(query.room) : '';
  // 房主之前离开这一页但房间还在托管：直接把原视图搬回来，不重建连接
  if (initialRoom) {
    let parked = takeParkedShell(key, initialRoom);
    if (!parked) {
      // 极端情况下（同一游戏有多份模块副本/代码大小写差异）key 没命中，
      // 只要这个游戏还有托管中的房间、房号也对得上，就直接接回来，别再新建一间自己加入自己。
      const peeked = peekParkedShell(key);
      if (peeked && peeked.code === String(initialRoom).toUpperCase()) {
        parked = takeParkedShell(key, peeked.code);
      }
    }
    if (parked) {
      const shell = parked.shell;
      return {
        html: '',
        mount(page) {
          page.appendChild(parked.el);
          shell.resume(page);
          toast(`已回到托管中的房间 ${parked.code}`, 'success', 2000);
        },
        destroy() {
          // 再次离开：还能托管就继续托管，否则彻底收掉
          try { shell.destroy(); } catch (err) { console.error('[games] destroy', err); }
        },
      };
    }
  }
  // 进到具体桌游才下载对应引擎；未收录的 id 直接走「不存在」，不再白拉一堆模块
  if (PLAYABLE_IDS.has(key)) return await localShell(key, initialRoom);
  if (PARTY_IDS.has(key)) return await partyShell(key, initialRoom);
  return {
    html: `<div class="games-page">
      ${gamesTop('未找到桌游', '这个桌游可能已经下架，或链接输入有误')}
      <div class="card">${emptyState('dice', '这个桌游不存在', '返回桌游中心，看看其他可以玩的桌游吧～', `<a class="btn btn-primary" href="#/games">返回桌游中心</a>`)}</div>
    </div>`,
  };
}
