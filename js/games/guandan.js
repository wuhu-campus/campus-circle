// 掼蛋：四人两副牌，你与对家搭档对抗两位 AI；级牌、逢人配、炸弹与升级结算

import { icon, escapeHtml, toast } from '../ui.js';
import { gamesTop, rulesDetails, shuffle, seatAvatarHtml } from './common.js';
import { cardHtml, cardBackHtml, enableCardDragSelect, fitHandSpacing } from './cards.js';
import { state as appState } from '../context.js';
import {
  createGuandanDeck, sortGuandanHand, isWildCard, evaluateGuandan,
  canBeatGuandan, generateGuandanCandidates, chooseGuandanMove,
  isBombInfo,
} from './guandan-engine.js';
import { aiLevelRowHtml, bindAiLevelRow, readAiLevel, findAiLevel } from './ai-difficulty.js';

const NAMES = ['你', 'AI·阿远（右家）', '搭档 AI·小柚（对家）', 'AI·阿岚（左家）'];
const SHORT_NAMES = ['你', '阿远', '小柚', '阿岚'];
const AVATARS = ['🙋', '🧑‍🎓', '👧', '🧑‍🎤'];
const LEVEL_LABEL = {
  2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
  11: 'J', 12: 'Q', 13: 'K', 14: 'A',
};
const SEAT_PLACEMENT = { 0: 'bottom', 1: 'right', 2: 'top', 3: 'left' };

function levelText(rank) {
  return LEVEL_LABEL[rank] || String(rank);
}

function teamOf(seat) {
  return seat % 2;
}

function teamLabel(team) {
  return team === 0 ? '我方' : '对方';
}

export function rulesHtml() {
  return `<ul class="rules-list">
    <li><b>基本目标：</b>四人两副牌共 108 张，每人 27 张，对家两两搭档：你（下方）与「小柚」（上方）为我方，左右两家为对方。先出完手牌的一方升级，先升到 A 的队伍获胜。</li>
    <li><b>级牌与逢人配：</b>每局有一个级牌点数（从 2 开始）。级牌在单张、对子、三张等牌型中大小仅次于大小王；红桃级牌为「逢人配」万能牌，可代替除大小王外的任意牌（牌面有金色「配」标记），也可当普通级牌使用。</li>
    <li><b>牌型：</b>单张、对子、三张、三带二、顺子（恰好 5 张连续单牌，A 可作 1 组成 A2345，或作大组成 10JQKA）、连对（3 对连续对子）、钢板（2 个连续三张）、炸弹（4 张及以上同点数）、同花顺（5 张同花色顺子）、四大天王（大小王各两张）。</li>
    <li><b>大小：</b>普通牌型需同类型且张数相同才能压过，级牌在顺子 / 连对 / 钢板中按牌面自然点数参与。炸弹可压普通牌：4 张炸弹 &lt; 5 张炸弹 &lt; 同花顺 &lt; 6 张炸弹 &lt; 7 张炸弹 &lt; 8 张炸弹…… &lt; 四大天王。</li>
    <li><b>出牌流程：</b>轮流领出或压牌，也可以选择「不要」；其余在场玩家都不要时，由最后出牌者重新领出。若出完牌的玩家其余人都不要，则其搭档「接风」领出。</li>
    <li><b>升级：</b>头游与搭档包揽前两名（双下）升 3 级，搭档第 3 名升 2 级，搭档末游升 1 级；升级方成为下一局打级方，先升到 A 即赢得整场比赛。</li>
    <li><b>操作：</b>点击手牌选中 / 取消，再点击「出牌」；「提示」会按当前规则自动选出一手牌；「不要」在需要压牌时可用。</li>
    <li><b>AI 难度：</b>「简单」随手接牌、不讲究配合；「普通」会喂对家、留炸弹防身；「困难」会按对手剩牌算压不压、领出时留手数抢头游。牌桌上方可随时切换，下一手立即生效。</li>
  </ul>`;
}

function newState() {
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
    selected: new Set(),
    actions: ['', '', '', ''],
    log: [],
    roundResult: null,
    matchWinner: null,
    stats: { rounds: 0, wins: 0, losses: 0 },
    level: readAiLevel('guandan'),
    aiThinking: false,
  };
}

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

function seatStatusText(state, player) {
  if (state.phase === 'over') {
    const pos = state.finished.indexOf(player);
    return pos >= 0 ? `第 ${pos + 1} 名` : '';
  }
  if (state.hands[player].length === 0) return '已出完';
  if (state.current === player) return state.aiThinking ? '思考中…' : '行动中';
  return '等待';
}

function renderSeatHtml(state, player) {
  const role = player === 2 ? '搭档' : (player === 0 ? '你' : '对手');
  const team = teamOf(player);
  const active = state.phase === 'play' && state.current === player && state.hands[player].length > 0;
  const action = state.actions[player] || '';
  const count = state.hands[player].length;
  const backs = Array.from({ length: Math.min(3, Math.max(0, count)) }, () => cardBackHtml({ className: 'pc-xs' })).join('');
  return `<div class="gd-seat-info">
      ${seatAvatarHtml(null, { bot: true, cls: 'gd-avatar' })}
      <div class="gd-seat-name">
        <b>${escapeHtml(NAMES[player])}</b>
        <span class="gd-role ${team === 0 ? 'us' : 'them'}">${role} · ${teamLabel(team)}</span>
      </div>
    </div>
    <div class="gd-seat-mid">
      <div class="gd-mini-backs">${backs}</div>
      <span class="gd-count-badge">${count} 张</span>
    </div>
    <div class="gd-seat-foot">
      <span class="gd-turn-chip ${active ? 'active' : ''}">${seatStatusText(state, player)}</span>
      ${action ? `<span class="gd-action-bubble">${escapeHtml(action)}</span>` : ''}
    </div>`;
}

function hintText(state) {
  if (state.phase === 'over') {
    if (state.roundResult && state.roundResult.matchOver) {
      const winner = state.roundResult.matchWinner;
      return `${icon('trophy')} ${teamLabel(winner)}率先升到 A，赢得整场比赛！点击「重新开始」开启新比赛。`;
    }
    if (state.roundResult) {
      return `${icon('info')} 本局结束：${teamLabel(state.roundResult.winnerTeam)}升级 +${state.roundResult.inc}，下一局将打 ${levelText(state.roundResult.newLevel)}。`;
    }
  }
  if (state.hands[0].length === 0) {
    return `${icon('info')} 你已经出完手牌，正在等待搭档和对手决出本局名次……`;
  }
  if (state.current !== 0) {
    return `${icon('info')} ${escapeHtml(NAMES[state.current])} 正在思考，请稍候……`;
  }
  if (state.selected.size) {
    return `${icon('info')} 已选择 ${state.selected.size} 张牌${state.lastPlay ? `，需要管上 ${escapeHtml(SHORT_NAMES[state.lastPlay.player])} 的${escapeHtml(state.lastPlay.info.label)}` : '，可自由领出'}。`;
  }
  if (state.lastPlay) {
    return `${icon('info')} 需要管上 ${escapeHtml(NAMES[state.lastPlay.player])} 的${escapeHtml(state.lastPlay.info.label)}，或点击「不要」。`;
  }
  return `${icon('info')} 你是本轮先手，点击手牌选择后点击「出牌」。`;
}

export function render() {
  const state = newState();
  let timer = null;
  let resizeHandler = null;
  const html = `<div class="games-page gd-page">
    ${gamesTop('掼蛋', '四人两副牌 · 你与对家搭档 vs 两位 AI · 三档难度', '可玩')}
    <div class="gd-layout">
      <section class="card gd-table-card">
        <div class="gd-hud" id="gd-hud"></div>
        ${aiLevelRowHtml('guandan', { hidden: false })}
        <div class="gd-table">
          <div class="gd-seat gd-seat-top" id="gd-seat-2"></div>
          <div class="gd-seat gd-seat-left" id="gd-seat-3"></div>
          <div class="gd-center" id="gd-center"></div>
          <div class="gd-seat gd-seat-right" id="gd-seat-1"></div>
          <div class="gd-human-head" id="gd-human-head"></div>
          <div class="gd-hand-wrap">
            <div class="gd-hand" id="gd-hand" aria-label="你的手牌"></div>
          </div>
        </div>
        <div class="gd-actions" id="gd-actions"></div>
        <p class="games-note" id="gd-hint">${icon('info')} 点击手牌选择，再点击「出牌」；不确定时可以用「提示」。</p>
      </section>
      <aside class="gd-side">
        <section class="card gd-rules-card">${rulesDetails('掼蛋 · 规则速查', rulesHtml(), true)}</section>
        <section class="card gd-tip-card">
          <h3>${icon('sparkles')} 小提示</h3>
          <ul class="gd-tips">
            <li>红桃级牌是「逢人配」，可以补顺子、凑炸弹或同花顺，尽量留到关键回合使用。</li>
            <li>级牌在单张、对子、三张里比 A 还大，但组成顺子时仍按牌面点数计算。</li>
            <li>搭档出牌后通常选择「不要」让搭档继续领出；如果搭档只剩最后几张牌，更不要压他的牌。</li>
            <li>对手只剩 1～3 张时，优先用大牌或炸弹拦住，别让对手轻易跑掉。</li>
          </ul>
        </section>
        <section class="card gd-log-card">
          <div class="gd-log-head"><h3>${icon('history')} 对局记录</h3><span id="gd-round">第 1 局</span></div>
          <ul class="gd-log" id="gd-log"></ul>
        </section>
      </aside>
    </div>
  </div>`;

  return {
    html,
    mount(page) {
      const el = {
        hud: page.querySelector('#gd-hud'),
        seat2: page.querySelector('#gd-seat-2'),
        seat1: page.querySelector('#gd-seat-1'),
        seat3: page.querySelector('#gd-seat-3'),
        center: page.querySelector('#gd-center'),
        humanHead: page.querySelector('#gd-human-head'),
        hand: page.querySelector('#gd-hand'),
        actions: page.querySelector('#gd-actions'),
        hint: page.querySelector('#gd-hint'),
        log: page.querySelector('#gd-log'),
        round: page.querySelector('#gd-round'),
      };

      const diff = bindAiLevelRow(page, 'guandan', (level, cfg) => {
        state.level = level;
        render();
        toast(`AI 难度已切换为「${cfg.label}」：${cfg.note}`, 'info', 2200);
      });

      function clearTimer() {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        state.aiThinking = false;
      }

      function addLog(text) {
        state.log.unshift(text);
        if (state.log.length > 50) state.log.length = 50;
      }

      function dealRound(incrementRound = true) {
        clearTimer();
        const deck = shuffle(createGuandanDeck());
        const hands = [[], [], [], []];
        for (let i = 0; i < deck.length; i++) hands[i % 4].push(deck[i]);
        for (let p = 0; p < 4; p++) sortGuandanHand(hands[p], state.levelRank);
        state.phase = 'play';
        state.hands = hands;
        state.selected = new Set();
        state.finished = [];
        state.lastPlay = null;
        state.passes = 0;
        state.actions = ['', '', '', ''];
        state.roundResult = null;
        state.aiThinking = false;
        if (incrementRound) state.round += 1;
        state.current = state.leader;
        state.log = [];
        addLog(`第 ${state.round} 局开始，本局打 ${levelText(state.levelRank)}，${SHORT_NAMES[state.current]} 先出牌`);
        render();
        if (state.current !== 0) scheduleAi();
      }

      function endRound() {
        clearTimer();
        state.phase = 'over';
        state.aiThinking = false;
        for (let seat = 0; seat < 4; seat++) {
          if (!state.finished.includes(seat)) state.finished.push(seat);
        }
        const first = state.finished[0];
        const winnerTeam = teamOf(first);
        const partner = (first + 2) % 4;
        const partnerPos = state.finished.indexOf(partner);
        const inc = partnerPos === 1 ? 3 : partnerPos === 2 ? 2 : 1;
        const doubleDown = partnerPos === 1;
        const oldLevel = state.levels[winnerTeam];
        const newLevel = Math.min(14, oldLevel + inc);
        state.levels[winnerTeam] = newLevel;
        state.activeTeam = winnerTeam;
        state.levelRank = newLevel;
        state.leader = first;
        const matchOver = newLevel >= 14;
        if (matchOver) state.matchWinner = winnerTeam;
        state.stats.rounds += 1;
        if (winnerTeam === 0) state.stats.wins += 1;
        else state.stats.losses += 1;
        state.roundResult = {
          finishOrder: [...state.finished],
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
        addLog(`本局结束：${teamLabel(winnerTeam)}获胜${doubleDown ? '（双下）' : ''}，级牌 ${levelText(oldLevel)} → ${levelText(newLevel)}`);
        if (matchOver) addLog(`${teamLabel(winnerTeam)}率先升到 A，赢得整场比赛`);
        render();
        if (matchOver) {
          toast(`${teamLabel(winnerTeam)}率先升到 A，赢得整场比赛！`, winnerTeam === 0 ? 'success' : 'error', 3600);
        } else {
          toast(`${teamLabel(winnerTeam)}本局获胜，升级 +${inc}，下局打 ${levelText(newLevel)}`, winnerTeam === 0 ? 'success' : 'info', 3200);
        }
      }

      function playCards(player, cards, info) {
        const ids = new Set(cards.map((c) => c.id));
        state.hands[player] = state.hands[player].filter((c) => !ids.has(c.id));
        state.lastPlay = { player, cards, info };
        state.passes = 0;
        state.actions = ['', '', '', ''];
        if (isBombInfo(info)) {
          state.actions[player] = `出了 ${info.label}！`;
          addLog(`${SHORT_NAMES[player]} 出了${info.label}（${cards.length} 张）`);
        } else {
          state.actions[player] = `出了 ${info.label}`;
          addLog(`${SHORT_NAMES[player]} 出了 ${info.label}（${cards.length} 张）`);
        }
        if (state.hands[player].length === 0) {
          state.finished.push(player);
          const pos = state.finished.length;
          addLog(`${SHORT_NAMES[player]} 出完手牌，获得第 ${pos} 名`);
          const team = teamOf(player);
          const teamDone = state.finished.includes(team) && state.finished.includes(team + 2);
          if (teamDone || state.finished.length >= 3) {
            endRound();
            return;
          }
          state.current = nextActiveSeat(state, player);
          state.selected.clear();
          render();
          if (state.current !== 0) scheduleAi();
          return;
        }
        state.current = nextActiveSeat(state, player);
        state.selected.clear();
        render();
        if (state.current !== 0) scheduleAi();
      }

      function passTurn(player) {
        if (!state.lastPlay || state.lastPlay.player === player) return;
        state.actions[player] = '不要';
        addLog(`${SHORT_NAMES[player]} 不要`);
        state.passes += 1;
        const lastPlayer = state.lastPlay.player;
        const others = [0, 1, 2, 3].filter((s) => s !== lastPlayer && state.hands[s].length > 0).length;
        if (state.passes >= others) {
          let leader;
          if (state.hands[lastPlayer].length > 0) {
            leader = lastPlayer;
          } else {
            const partner = (lastPlayer + 2) % 4;
            if (state.hands[partner].length > 0) {
              leader = partner;
              addLog(`${SHORT_NAMES[partner]} 接风，获得出牌权`);
            } else {
              leader = nextActiveSeat(state, lastPlayer);
            }
          }
          state.lastPlay = null;
          state.passes = 0;
          state.current = leader;
          state.actions = ['', '', '', ''];
          addLog(`${SHORT_NAMES[leader]} 获得新一轮出牌权`);
        } else {
          state.current = nextActiveSeat(state, player);
        }
        if (player === 0) state.selected.clear();
        render();
        if (state.current !== 0) scheduleAi();
      }

      function scheduleAi() {
        if (state.phase !== 'play' || state.current === 0) return;
        const player = state.current;
        if (state.hands[player].length === 0) {
          state.current = nextActiveSeat(state, player);
          if (state.current <= 0) { render(); return; }
        }
        clearTimer();
        state.aiThinking = true;
        render();
        const think = state.level === 'hard' ? 700 : state.level === 'easy' ? 420 : 560;
        timer = setTimeout(() => {
          timer = null;
          state.aiThinking = false;
          if (state.phase !== 'play' || state.current === 0) { render(); return; }
          const p = state.current;
          const hand = state.hands[p];
          if (!hand.length) {
            state.current = nextActiveSeat(state, p);
            render();
            if (state.current !== 0) scheduleAi();
            return;
          }
          const last = state.lastPlay;
          const isTeammate = !!last && last.player !== p && teamOf(last.player) === teamOf(p);
          const oppCounts = [0, 1, 2, 3]
            .filter((s) => teamOf(s) !== teamOf(p))
            .map((s) => state.hands[s].length);
          const minOpp = Math.min(...oppCounts);
          const danger = minOpp <= 3 || hand.length <= 4 || (last && last.cards.length >= 5);
          const move = chooseGuandanMove(hand, state.levelRank, last, {
            isTeammate, danger, level: state.level,
          });
          if (move) playCards(p, move.cards, move.info);
          else passTurn(p);
        }, think);
      }

      function onHandClick(e) {
        const cardEl = e.target.closest('.pc-card');
        if (!cardEl) return;
        if (state.phase !== 'play') return;
        if (state.current !== 0 || state.hands[0].length === 0) {
          toast(state.hands[0].length === 0 ? '你已经出完手牌了' : '还没轮到你出牌，请稍候', 'info', 1300);
          return;
        }
        const id = cardEl.dataset.cardId;
        if (!id) return;
        if (state.selected.has(id)) state.selected.delete(id);
        else state.selected.add(id);
        render();
      }

      function onPlay() {
        if (state.phase !== 'play' || state.current !== 0) return;
        const hand = state.hands[0];
        const cards = hand.filter((c) => state.selected.has(c.id));
        if (!cards.length) {
          toast('请先点击手牌选择要出的牌', 'info', 1600);
          return;
        }
        const info = evaluateGuandan(cards, state.levelRank);
        if (!info) {
          toast('所选的牌不符合掼蛋牌型，请重新选择', 'error', 1900);
          return;
        }
        if (state.lastPlay && !canBeatGuandan(info, state.lastPlay.info)) {
          toast(`管不上上家的${state.lastPlay.info.label}，请重新选择`, 'error', 1900);
          return;
        }
        state.selected.clear();
        playCards(0, cards, info);
      }

      function onPass() {
        if (state.phase !== 'play' || state.current !== 0) return;
        if (!state.lastPlay || state.lastPlay.player === 0) {
          toast('你是本轮先手，必须出牌', 'info', 1700);
          return;
        }
        passTurn(0);
      }

      function onHint() {
        if (state.phase !== 'play' || state.current !== 0) return;
        const hand = state.hands[0];
        if (!hand.length) return;
        const candidates = generateGuandanCandidates(hand, state.levelRank);
        let move;
        if (!state.lastPlay) {
          move = chooseGuandanMove(hand, state.levelRank, null, { candidates });
        } else {
          const beats = candidates.filter((c) => canBeatGuandan(c.info, state.lastPlay.info));
          if (!beats.length) {
            toast('没有能管上的牌，可以选择「不要」', 'info', 1800);
            return;
          }
          move = chooseGuandanMove(hand, state.levelRank, state.lastPlay, {
            candidates, isTeammate: false, danger: true,
          });
        }
        if (!move) {
          toast('暂时没有合适的牌可出', 'info', 1600);
          return;
        }
        state.selected = new Set(move.cards.map((c) => c.id));
        toast(`已为你选中：${move.info.label}`, 'info', 1400);
        render();
      }

      function onActionsClick(e) {
        const btn = e.target.closest('button[data-act]');
        if (!btn || btn.disabled) return;
        const act = btn.dataset.act;
        if (act === 'play') onPlay();
        else if (act === 'pass') onPass();
        else if (act === 'hint') onHint();
        else if (act === 'next-round') {
          state.roundResult = null;
          dealRound(true);
        } else if (act === 'new-match') {
          newMatch();
        }
      }

      function newMatch() {
        clearTimer();
        state.levels = [2, 2];
        state.activeTeam = 0;
        state.levelRank = 2;
        state.round = 0;
        state.leader = 0;
        state.matchWinner = null;
        state.stats = { rounds: 0, wins: 0, losses: 0 };
        dealRound(true);
      }

      function renderCenter() {
        const r = state.roundResult;
        if (state.phase === 'over' && r) {
          const medals = ['🥇', '🥈', '🥉', '4️⃣'];
          const rows = r.finishOrder.map((seat, idx) => `<div class="gd-rank-item ${teamOf(seat) === 0 ? 'us' : 'them'}">
              <span class="gd-rank-medal">${medals[idx]}</span>
              <span class="gd-rank-name">${escapeHtml(SHORT_NAMES[seat])}</span>
              <span class="gd-rank-team">${teamLabel(teamOf(seat))}</span>
            </div>`).join('');
          const title = r.matchOver
            ? `${teamLabel(r.matchWinner)}赢得整场比赛！`
            : `${teamLabel(r.winnerTeam)}本局获胜${r.doubleDown ? ' · 双下' : ''}`;
          const sub = r.matchOver
            ? `级牌 ${levelText(r.oldLevel)} → ${levelText(r.newLevel)}（A）`
            : `级牌 ${levelText(r.oldLevel)} → ${levelText(r.newLevel)} · 升级 +${r.inc}${r.doubleDown ? ' · 双下' : ''}`;
          return `<div class="gd-result ${teamOf(r.finishOrder[0]) === 0 ? 'us' : 'them'}">
            <div class="gd-result-title">${icon('trophy')} ${escapeHtml(title)}</div>
            <div class="gd-result-sub">${escapeHtml(sub)}</div>
            <div class="gd-rank-list">${rows}</div>
            <div class="gd-result-foot">我方胜 ${state.stats.wins} 局 · 对方胜 ${state.stats.losses} 局</div>
          </div>`;
        }
        const last = state.lastPlay;
        let status = '';
        if (state.current === 0) {
          status = state.hands[0].length === 0
            ? '你已出完手牌，等待本局结束'
            : (last ? `轮到你出牌 · 需管上 ${SHORT_NAMES[last.player]} 的${last.info.label}` : '轮到你自由领出');
        } else {
          status = `${NAMES[state.current]} 思考中…`;
        }
        const trickHtml = last
          ? `<div class="gd-trick-label"><b>${escapeHtml(SHORT_NAMES[last.player])}</b> 出牌 · ${escapeHtml(last.info.label)}</div>
             <div class="gd-trick-cards">${last.cards.map((c) => cardHtml(c, { tag: 'div', className: 'pc-xs' })).join('')}</div>`
          : `<div class="gd-trick-empty">${state.hands[0].length === 0 ? '等待其他玩家出牌……' : '桌面暂无牌，自由领出'}</div>`;
        return `<div class="gd-status-line"><span class="gd-status-dot ${state.current === 0 ? 'your-turn' : 'thinking'}"></span><span class="gd-status-text">${escapeHtml(status)}</span></div>
          <div class="gd-trick">${trickHtml}</div>`;
      }

      function render() {
        // HUD
        el.hud.innerHTML = `<div class="gd-hud-team ${state.activeTeam === 0 ? 'active' : ''}">
            <span>我方级牌</span><b>${levelText(state.levels[0])}</b>
          </div>
          <div class="gd-hud-round">
            <span>第 ${state.round} 局 · 本局打 <b>${levelText(state.levelRank)}</b></span>
            <small>♥${levelText(state.levelRank)} 为逢人配</small>
          </div>
          <div class="gd-hud-team ${state.activeTeam === 1 ? 'active' : ''}">
            <span>对方级牌</span><b>${levelText(state.levels[1])}</b>
          </div>`;

        // 其他座位
        el.seat2.innerHTML = renderSeatHtml(state, 2);
        el.seat1.innerHTML = renderSeatHtml(state, 1);
        el.seat3.innerHTML = renderSeatHtml(state, 3);
        el.seat2.classList.toggle('is-active', state.phase === 'play' && state.current === 2);
        el.seat1.classList.toggle('is-active', state.phase === 'play' && state.current === 1);
        el.seat3.classList.toggle('is-active', state.phase === 'play' && state.current === 3);

        // 中央
        el.center.innerHTML = renderCenter();

        // 玩家信息
        const humanRole = state.finished.includes(0) && state.phase === 'over'
          ? `第 ${state.finished.indexOf(0) + 1} 名`
          : (state.hands[0].length === 0 ? '已出完' : '我方');
        el.humanHead.innerHTML = `<div class="gd-human-id">
            ${seatAvatarHtml(appState.user, { cls: 'gd-avatar has-photo' })}
            <b>${escapeHtml(appState.user && appState.user.nickname ? appState.user.nickname : '你')}</b>
            <span class="gd-role us">${humanRole}</span>
          </div>
          <div class="gd-human-meta">
            <span class="gd-count-badge">${state.hands[0].length} 张</span>
            <span class="gd-turn-chip ${state.phase === 'play' && state.current === 0 ? 'active' : ''}">${state.phase === 'play' && state.current === 0 ? '轮到你出牌' : state.phase === 'over' ? '本局结束' : '等待中'}</span>
          </div>`;

        // 手牌
        const canSelect = state.phase === 'play' && state.current === 0 && state.hands[0].length > 0;
        if (state.hands[0].length) {
          el.hand.innerHTML = state.hands[0].map((c) => {
            const selected = state.selected.has(c.id);
            const wild = isWildCard(c, state.levelRank);
            const cls = `gd-card${selected ? ' selected' : ''}${canSelect ? '' : ' locked'}${wild ? ' pc-wild' : ''}`;
            return cardHtml(c, {
              className: cls,
              title: wild ? '逢人配：可代替除大小王外的任意牌' : undefined,
            });
          }).join('');
        } else {
          el.hand.innerHTML = '<div class="gd-empty-hand">你已出完所有手牌</div>';
        }
        fitHandSpacing(el.hand, { minStep: 10 });

        // 操作栏
        if (state.phase === 'play') {
          const myTurn = state.current === 0 && state.hands[0].length > 0;
          const canPass = myTurn && state.lastPlay && state.lastPlay.player !== 0;
          el.actions.innerHTML = `<button class="btn btn-ghost" data-act="hint" type="button"${myTurn ? '' : ' disabled'}>${icon('sparkles')}<span>提示</span></button>
            <button class="btn btn-ghost" data-act="pass" type="button"${canPass ? '' : ' disabled'}>不要</button>
            <button class="btn btn-primary" data-act="play" type="button"${myTurn ? '' : ' disabled'}>${icon('play')}<span>出牌</span></button>`;
        } else {
          const r = state.roundResult;
          if (r && r.matchOver) {
            const win = r.matchWinner === 0;
            el.actions.innerHTML = `<span class="gd-result-text ${win ? 'win' : 'lose'}">${win ? '我方赢得整场比赛！' : '对方赢得整场比赛'}</span>
              <button class="btn btn-primary" data-act="new-match" type="button">${icon('refresh')}<span>重新开始</span></button>`;
          } else if (r) {
            const win = r.winnerTeam === 0;
            el.actions.innerHTML = `<span class="gd-result-text ${win ? 'win' : 'lose'}">${win ? '本局我方获胜' : '本局对方获胜'} · 升级 +${r.inc}</span>
              <button class="btn btn-ghost" data-act="new-match" type="button">重置比赛</button>
              <button class="btn btn-primary" data-act="next-round" type="button">${icon('play')}<span>下一局（打 ${levelText(r.newLevel)}）</span></button>`;
          }
        }

        // 提示
        if (state.phase === 'play') {
          const base = hintText(state);
          el.hint.innerHTML = base;
        } else {
          el.hint.innerHTML = hintText(state);
        }

        // 记录
        el.log.innerHTML = state.log.length
          ? state.log.map((line) => `<li class="gd-log-item">${escapeHtml(line)}</li>`).join('')
          : '<li class="gd-log-empty">还没有记录，快开始对局吧～</li>';
        el.round.textContent = `第 ${state.round} 局`;
        diff.sync(state.level);
      }

      el.hand.addEventListener('click', onHandClick);
      el.actions.addEventListener('click', onActionsClick);
      // 按住左键滑过一串手牌即可连选
      enableCardDragSelect(el.hand, {
        enabled: () => state.phase === 'play' && state.current === 0 && state.hands[0].length > 0,
        selectedIds: () => state.selected,
        setSelected: (set) => { state.selected = set; },
        onCommit: () => render(),
      });

      newMatch();
      resizeHandler = () => fitHandSpacing(el.hand, { minStep: 10 });
      window.addEventListener('resize', resizeHandler);
    },
    destroy() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (resizeHandler) {
        window.removeEventListener('resize', resizeHandler);
        resizeHandler = null;
      }
      state.aiThinking = false;
    },
  };
}
