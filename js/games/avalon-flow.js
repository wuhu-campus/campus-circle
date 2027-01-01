// 阿瓦隆线下流程：身份确认之后接着走 —— 每轮队长提名任务成员 → 按人数逐人传阅投票 → 队员轮流投任务牌 → 结算任务
// 设备在玩家手里传阅：每一步都先出「遮挡页」说明交给谁，再出「操作页」，避免旁人偷看
// 复用狼人杀流程的 ww-* 样式，不新增 CSS

import { icon, escapeHtml, openModal, closeModal, toast } from '../ui.js';

const MAX_REJECTS = 5;          // 连续 5 次否决 → 坏人获胜
const WIN_QUESTS = 3;           // 任一阵营完成 3 次任务

function seatLabel(player) {
  return `${player.seat} 号 ${player.name}`;
}

export function openAvalonFlow(players, options = {}) {
  if (!players || players.length < 5) return;
  const quests = options.quests && options.quests.length === 5 ? options.quests : [2, 3, 3, 4, 4];
  const overlay = openModal('', { className: 'modal-md ww-modal' });
  if (!overlay) return;
  const modalEl = overlay.querySelector('.modal');
  const byIndex = (idx) => players.find((p) => p.index === idx);
  const order = players.slice().sort((a, b) => a.seat - b.seat);

  const state = {
    round: 1,               // 第几轮任务（1..5）
    phase: 'leader-cover',
    team: [],               // 本轮提名的玩家 index
    voteIndex: 0,           // 当前投票人（按座位顺序）
    votes: [],              // { voter, approve }
    rejections: 0,          // 本轮已否决次数（通过后清零）
    score: { success: 0, fail: 0 },
    teamIndex: 0,           // 当前投任务牌的队员
    teamVotes: [],          // { voter, fail }
    results: [],            // 每轮任务结果 success / fail
    log: [],
    over: null,
    assassin: '',           // 刺客刺杀结果
  };

  const questSize = () => quests[Math.min(state.round, quests.length) - 1];
  const failNeed = () => (players.length >= 7 && state.round === 4 ? 2 : 1);
  const leaderPlayer = () => order[(state.round - 1 + state.rejections) % order.length];
  const teamPlayers = () => state.team.map(byIndex).filter(Boolean).sort((a, b) => a.seat - b.seat);

  // ---------------- 流程 ----------------
  function beginRound() {
    state.team = [];
    state.voteIndex = 0;
    state.votes = [];
    state.rejections = 0;
    state.teamIndex = 0;
    state.teamVotes = [];
    state.phase = 'leader-cover';
    render();
  }

  function startVote() {
    state.voteIndex = 0;
    state.votes = [];
    state.phase = 'vote-cover';
    render();
  }

  function recordVote(voter, approve) {
    state.votes.push({ voter, approve });
    state.voteIndex += 1;
    if (state.voteIndex >= order.length) {
      const { passed } = voteResult();
      if (!passed) {
        state.rejections += 1;
        state.log.push(`第 ${state.round} 轮 · 提名被否决（本轮第 ${state.rejections} / ${MAX_REJECTS} 次）`);
      }
      state.phase = 'vote-tally';
    } else {
      state.phase = 'vote-cover';
    }
    render();
  }

  function voteResult() {
    const approve = state.votes.filter((v) => v.approve).length;
    const reject = state.votes.length - approve;
    return { approve, reject, passed: approve > reject };
  }

  function afterVoteTally() {
    const { passed } = voteResult();
    if (!passed) return;
    state.rejections = 0;
    state.teamIndex = 0;
    state.teamVotes = [];
    state.log.push(`第 ${state.round} 轮 · 队伍通过（${teamPlayers().map((p) => p.name).join('、')}）`);
  }

  function recordQuestVote(voter, fail) {
    state.teamVotes.push({ voter, fail });
    state.teamIndex += 1;
    state.phase = state.teamIndex >= state.team.length ? 'quest-tally' : 'team-cover';
    if (state.phase === 'quest-tally') settleQuest();
    render();
  }

  function settleQuest() {
    const fails = state.teamVotes.filter((v) => v.fail).length;
    const need = failNeed();
    const failed = fails >= need;
    if (failed) state.score.fail += 1;
    else state.score.success += 1;
    state.results[state.round - 1] = failed ? 'fail' : 'success';
    state.log.push(`第 ${state.round} 轮任务${failed ? '失败' : '成功'}（破坏牌 ${fails} 张，需 ${need} 张才算失败）｜好人 ${state.score.success} · 坏人 ${state.score.fail}`);
  }

  function finish(result) {
    state.over = result;
    state.phase = 'over';
    render();
  }

  function nextRoundOrEnd() {
    if (state.score.fail >= WIN_QUESTS) {
      finish({ winner: 'evil', title: '坏人阵营获胜', text: `坏人已让 ${state.score.fail} 次任务失败，亚瑟的远征彻底失败。` });
      return;
    }
    if (state.score.success >= WIN_QUESTS) {
      const assassin = players.find((p) => p.role.id === 'assassin');
      if (assassin) {
        state.phase = 'assassin-cover';
        toast('好人完成 3 次任务，刺客可以刺杀梅林', 'success', 2400);
        render();
        return;
      }
      finish({ winner: 'good', title: '好人阵营获胜', text: `好人成功完成 ${state.score.success} 次任务。` });
      return;
    }
    if (state.round >= 5) {
      finish({ winner: state.score.success > state.score.fail ? 'good' : 'evil', title: state.score.success > state.score.fail ? '好人阵营获胜' : '坏人阵营获胜', text: '5 轮任务已全部结束。' });
      return;
    }
    state.round += 1;
    beginRound();
  }

  function resolveAssassin(targetIdx) {
    const target = byIndex(targetIdx);
    const isMerlin = target.role.id === 'merlin';
    state.assassin = `${target.name}${isMerlin ? ' 正是梅林' : ' 不是梅林'}`;
    state.log.push(`刺客刺杀 ${seatLabel(target)}：${isMerlin ? '命中梅林，坏人翻盘获胜' : '刺杀失败，好人获胜'}`);
    finish(isMerlin
      ? { winner: 'evil', title: '坏人阵营获胜', text: `刺客成功刺杀梅林（${seatLabel(target)}），坏人翻盘。` }
      : { winner: 'good', title: '好人阵营获胜', text: `刺客刺杀了 ${seatLabel(target)}，但他不是梅林，好人守住 3 次任务。` });
  }

  // ---------------- 渲染 ----------------
  function head(title, sub) {
    return `<div class="modal-head ww-head">
      <div class="ww-head-main">
        <span class="eyebrow">${escapeHtml(sub || '')}</span>
        <h3>${title}</h3>
      </div>
      <button class="icon-btn" data-close aria-label="关闭">${icon('close')}</button>
    </div>`;
  }

  function scoreTrack() {
    const dots = quests.map((size, i) => {
      const round = i + 1;
      const res = state.results[i];
      const cls = res === 'success' ? 'is-done' : res === 'fail' ? 'is-now' : round === state.round ? 'is-now' : '';
      const mark = res === 'success' ? '✓ ' : res === 'fail' ? '✕ ' : '';
      return `<span class="ww-step ${cls}">${mark}${round}轮·${size}人</span>`;
    }).join('<i class="ww-step-arrow"></i>');
    return `<div class="ww-steps">${dots}</div>
      <p class="ww-lead" style="margin:6px 0 0">好人成功 <b>${state.score.success}</b> 次 · 坏人成功 <b>${state.score.fail}</b> 次 · 任一方到 3 次即结束</p>`;
  }

  function targetsHtml(list, picked, mode = 'single') {
    const items = list.map((p) => {
      const on = mode === 'multi' ? state.team.includes(p.index) : picked === p.index;
      return `<button type="button" class="ww-target${on ? ' is-pick' : ''}" data-act="${mode === 'multi' ? 'pick' : 'assassinate'}" data-idx="${p.index}">
        <span class="ww-seat">${p.seat}</span><span class="ww-name">${escapeHtml(p.name)}</span>
      </button>`;
    }).join('');
    return `<div class="ww-targets">${items}</div>`;
  }

  function coverView({ emoji, eyebrow, title, note, tip, act, label, iconName = 'eye' }) {
    return `<div class="ww-cover">
      <span class="ww-cover-emoji">${emoji}</span>
      <span class="eyebrow">${escapeHtml(eyebrow || 'PASS THE PHONE')}</span>
      <h2>${escapeHtml(title)}</h2>
      <p class="ww-cover-note">${escapeHtml(note)}</p>
      <p class="ww-cover-tip">${escapeHtml(tip)}</p>
      <button type="button" class="btn btn-primary btn-block ww-go" data-act="${act}">${icon(iconName)}<span>${escapeHtml(label)}</span></button>
    </div>`;
  }

  function render() {
    modalEl.innerHTML = body();
  }

  function body() {
    switch (state.phase) {
      case 'leader-cover': return leaderCover();
      case 'leader-pick': return leaderPick();
      case 'vote-cover': return voteCover();
      case 'vote-act': return voteAct();
      case 'vote-tally': return voteTally();
      case 'team-cover': return teamCover();
      case 'team-act': return teamAct();
      case 'quest-tally': return questTally();
      case 'assassin-cover': return assassinCover();
      case 'assassin-act': return assassinAct();
      case 'over': return overView();
      default: return '';
    }
  }

  function roundHead(sub) {
    return head(`第 ${state.round} 轮任务 · 需要 ${questSize()} 人`, sub);
  }

  // —— 队长提名：遮挡页
  function leaderCover() {
    const leader = leaderPlayer();
    const note = `本轮由 ${seatLabel(leader)} 担任队长，需要选出 ${questSize()} 名队员。第 ${state.round} 轮任务需 ${failNeed()} 张破坏牌才算失败。`;
    return `${roundHead(state.rejections ? `本轮已被否决 ${state.rejections} / ${MAX_REJECTS} 次 · 换队长` : '队长提名')}
      <div class="modal-body ww-body">
        ${scoreTrack()}
        ${coverView({
      emoji: '🛡️',
      title: `请把设备交给 ${leader.name}`,
      note,
      tip: '其他人请勿查看屏幕，队长提名时也不要给出建议。',
      act: 'go-lead',
      label: '我是队长，开始提名队员',
    })}
      </div>`;
  }

  function leaderPick() {
    const leader = leaderPlayer();
    const size = questSize();
    const full = state.team.length === size;
    const inner = `<p class="ww-lead"><b>${escapeHtml(seatLabel(leader))}</b> 正在提名，点选 ${size} 名队员（已选 <b>${state.team.length}</b> / ${size}）。</p>
      ${targetsHtml(order, null, 'multi')}
      <p class="ww-lead" style="margin:8px 0 0;color:var(--text-3)">本轮任务需出现 ${failNeed()} 张破坏牌才算失败，选人时留意队伍里可能混进坏人。</p>`;
    const footer = `<div class="ww-actions">
        <button type="button" class="btn btn-primary btn-block" data-act="lead-confirm"${full ? '' : ' disabled'}>
          ${icon('check')}<span>${full ? '提名完成，进入全员投票' : `还需选 ${size - state.team.length} 人`}</span></button>
        <button type="button" class="btn btn-ghost btn-block" data-act="lead-clear">${icon('refresh')}<span>重新选人</span></button>
      </div>`;
    return `${roundHead('队长提名 · 选择任务成员')}
      <div class="modal-body ww-body">
        <div class="ww-card">${inner}</div>${footer}
      </div>`;
  }

  // —— 全员投票：逐人传阅
  function voteCover() {
    const voter = order[state.voteIndex];
    return `${roundHead(`投票 · 第 ${state.voteIndex + 1} / ${order.length} 位`)}
      <div class="modal-body ww-body">
        <div class="ww-progress"><span class="ww-progress-bar" style="width:${Math.round((state.voteIndex / order.length) * 100)}%"></span></div>
        ${coverView({
      emoji: '🗳️',
      title: `请把设备交给 ${voter.name}`,
      note: `${voter.seat} 号位 · 队长 ${leaderPlayer().name} 提名了 ${teamPlayers().map((p) => p.name).join('、')}`,
      tip: '投票结果全部收齐后才公开，先投完的人不要说出自己的选择。',
      act: 'go-vote',
      label: '我来投票',
      iconName: 'check',
    })}
      </div>`;
  }

  function voteAct() {
    const voter = order[state.voteIndex];
    const inner = `<p class="ww-lead"><b>${escapeHtml(seatLabel(voter))}</b> 正在投票，是否同意这支出征队伍？</p>
      <div class="ww-card" style="margin-bottom:8px">
        <div class="ww-lead" style="margin:0">${teamPlayers().map((p) => `${p.seat} 号 ${escapeHtml(p.name)}`).join('、')}</div>
      </div>
      <p class="ww-lead" style="margin:0;color:var(--text-3)">同意票多于反对票则队伍出发；平票或反对更多则本次提名作废，换下一位队长。连续 5 次否决，坏人直接获胜。</p>`;
    const footer = `<div class="ww-actions">
        <button type="button" class="btn btn-primary btn-block" data-act="approve">${icon('check')}<span>同意，让他们出发</span></button>
        <button type="button" class="btn btn-ghost btn-block" data-act="reject">${icon('close')}<span>反对这次提名</span></button>
      </div>`;
    return `${roundHead(`投票 · 第 ${state.voteIndex + 1} / ${order.length} 位`)}
      <div class="modal-body ww-body">
        <div class="ww-progress"><span class="ww-progress-bar" style="width:${Math.round((state.voteIndex / order.length) * 100)}%"></span></div>
        <div class="ww-card">${inner}</div>${footer}
      </div>`;
  }

  function voteTally() {
    const { approve, reject, passed } = voteResult();
    const max = Math.max(approve, reject, 1);
    const rows = `<div class="ww-tally">
        <div class="ww-tally-row${approve >= reject ? ' is-top' : ''}">
          <span class="ww-tally-name">同意出发</span>
          <span class="ww-tally-bar"><i style="width:${Math.round((approve / max) * 100)}%"></i></span>
          <span class="ww-tally-num">${approve} 票</span>
        </div>
        <div class="ww-tally-row${reject > approve ? ' is-top' : ''}">
          <span class="ww-tally-name">反对</span>
          <span class="ww-tally-bar"><i style="width:${Math.round((reject / max) * 100)}%"></i></span>
          <span class="ww-tally-num">${reject} 票</span>
        </div>
      </div>`;
    const banner = passed
      ? `<div class="ww-dawn is-peaceful">${icon('check')}<span>队伍通过，${teamPlayers().length} 名队员出发执行任务。</span></div>`
      : `<div class="ww-dawn">${icon('bell')}<span>本次提名被否决（本轮第 ${state.rejections} / ${MAX_REJECTS} 次）。</span></div>`;
    const footer = passed
      ? `<button type="button" class="btn btn-primary btn-block" data-act="team-start">${icon('send')}<span>队伍出发，开始投任务牌</span></button>`
      : state.rejections >= MAX_REJECTS
        ? `<button type="button" class="btn btn-primary btn-block" data-act="to-over">${icon('shield')}<span>查看最终结果</span></button>`
        : `<button type="button" class="btn btn-primary btn-block" data-act="next-leader">${icon('next')}<span>换下一位队长重新提名</span></button>`;
    return `${roundHead(`投票结果 · 共 ${state.votes.length} 票`)}
      <div class="modal-body ww-body"><div class="ww-card">${banner}${rows}</div>${footer}</div>`;
  }

  // —— 任务阶段：队员轮流投牌
  function teamCover() {
    const member = teamPlayers()[state.teamIndex];
    return `${roundHead(`任务执行 · 第 ${state.teamIndex + 1} / ${teamPlayers().length} 位`)}
      <div class="modal-body ww-body">
        <div class="ww-progress"><span class="ww-progress-bar" style="width:${Math.round((state.teamIndex / teamPlayers().length) * 100)}%"></span></div>
        ${coverView({
      emoji: '🗡️',
      title: `请把设备交给 ${member.name}`,
      note: `${member.seat} 号位 · 你是本轮任务队员，需要秘密投出一张任务牌。`,
      tip: '好人只能投「成功」，坏人可以投「破坏」。投牌结果收齐后才公布。',
      act: 'go-quest',
      label: '我来投任务牌',
    })}
      </div>`;
  }

  function teamAct() {
    const member = teamPlayers()[state.teamIndex];
    const evil = member.role.camp === '坏人阵营';
    const inner = `<p class="ww-lead"><b>${escapeHtml(seatLabel(member))}</b> 请投出本轮任务牌，这一步只有你自己能看到。</p>
      <div class="ww-lead" style="margin:0;color:var(--text-3)">${evil
        ? '你是坏人阵营：可以投「成功」伪装，也可以投「破坏」破坏任务。'
        : '你是好人阵营：只能投「成功」，破坏任务对好人没有任何好处。'}</div>`;
    const footer = evil
      ? `<div class="ww-actions">
          <button type="button" class="btn btn-primary btn-block" data-act="quest-ok">${icon('check')}<span>投出「成功」牌</span></button>
          <button type="button" class="btn btn-ghost btn-block" data-act="quest-fail">${icon('close')}<span>投出「破坏」牌</span></button>
        </div>`
      : `<button type="button" class="btn btn-primary btn-block" data-act="quest-ok">${icon('check')}<span>投出「成功」牌</span></button>`;
    return `${roundHead(`任务执行 · 第 ${state.teamIndex + 1} / ${teamPlayers().length} 位`)}
      <div class="modal-body ww-body">
        <div class="ww-progress"><span class="ww-progress-bar" style="width:${Math.round((state.teamIndex / teamPlayers().length) * 100)}%"></span></div>
        <div class="ww-card">${inner}</div>${footer}
      </div>`;
  }

  function questTally() {
    const fails = state.teamVotes.filter((v) => v.fail).length;
    const need = failNeed();
    const failed = fails >= need;
    const banner = failed
      ? `<div class="ww-dawn">${icon('bell')}<span>第 ${state.round} 轮任务<b>失败</b>：出现 ${fails} 张破坏牌（需 ${need} 张）。</span></div>`
      : `<div class="ww-dawn is-peaceful">${icon('check')}<span>第 ${state.round} 轮任务<b>成功</b>，破坏牌 ${fails} 张，未达 ${need} 张。</span></div>`;
    const end = state.score.success >= WIN_QUESTS || state.score.fail >= WIN_QUESTS || state.round >= 5;
    const label = state.score.success >= WIN_QUESTS
      ? '好人完成 3 次任务，进入刺杀环节'
      : state.score.fail >= WIN_QUESTS
        ? '查看最终结果'
        : `进入第 ${state.round + 1} 轮任务`;
    const footer = `<button type="button" class="btn btn-primary btn-block" data-act="next-round">${icon(end ? 'shield' : 'next')}<span>${escapeHtml(label)}</span></button>`;
    return `${head(`第 ${state.round} 轮任务 · 结算`, `好人 ${state.score.success} 次成功 / 坏人 ${state.score.fail} 次成功`)}
      <div class="modal-body ww-body">
        ${scoreTrack()}
        <div class="ww-card">${banner}
          <p class="ww-lead" style="margin:8px 0 0">队员：${teamPlayers().map((p) => `${p.seat} 号 ${escapeHtml(p.name)}`).join('、')}｜本轮破坏牌 ${fails} 张</p>
        </div>
        ${footer}
      </div>`;
  }

  // —— 刺杀
  function assassinCover() {
    const assassin = players.find((p) => p.role.id === 'assassin');
    return `${head('刺杀环节', '好人已完成 3 次任务')}
      <div class="modal-body ww-body">
        ${scoreTrack()}
        ${coverView({
      emoji: '🗡️',
      title: `请把设备交给刺客 ${assassin.name}`,
      note: `${assassin.seat} 号位 · 好人已经完成 3 次任务，但刺客还有最后一次机会。`,
      tip: '其他人请勿提示，刺客需要自己判断谁是梅林。',
      act: 'assassin-go',
      label: '我是刺客，选择刺杀目标',
    })}
      </div>`;
  }

  function assassinAct() {
    const assassin = players.find((p) => p.role.id === 'assassin');
    const targets = order.filter((p) => p.index !== assassin.index);
    const inner = `<p class="ww-lead"><b>${escapeHtml(assassin.name)}</b> 请选择刺杀目标：刺中梅林，坏人翻盘获胜；刺错人，好人获胜。</p>${targetsHtml(targets, null, 'single')}`;
    return `${head('刺客刺杀', '点击一名玩家完成刺杀')}
      <div class="modal-body ww-body"><div class="ww-card">${inner}</div></div>`;
  }

  function overView() {
    const over = state.over || { winner: 'good', title: '', text: '' };
    const results = (state.results || []);
    const ids = players.map((p) => `<div class="ww-id-row">
        <span class="ww-id-seat">${p.seat}</span>
        <span class="ww-id-name">${escapeHtml(p.name)}</span>
        <span class="ww-id-role tone-${p.role.tone || 'good'}">${p.role.emoji || ''} ${escapeHtml(p.role.name)}</span>
        <span class="ww-id-state">${escapeHtml(p.role.camp.replace('阵营', ''))}</span>
      </div>`).join('');
    return `${head('本局结束', '全部身份已公开')}
      <div class="modal-body ww-body">
        <div class="ww-over is-${over.winner === 'evil' ? 'wolf' : 'good'}">
          <span class="ww-over-emoji">${over.winner === 'evil' ? '🕷️' : '🕊️'}</span>
          <h3>${escapeHtml(over.title)}</h3>
          <p>${escapeHtml(over.text)}</p>
          <p>好人 ${state.score.success} 次成功 · 坏人 ${state.score.fail} 次成功${state.assassin ? ` · 刺客结果：${escapeHtml(state.assassin)}` : ''}</p>
        </div>
        <div class="ww-ids">${ids}</div>
        <details class="ww-log"><summary>查看过程记录（${state.log.length} 条）</summary>
          <ul>${state.log.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>
        </details>
        <div class="ww-actions">
          <button type="button" class="btn btn-ghost btn-block" data-act="restart">${icon('refresh')}<span>重新发牌再来一局</span></button>
          <button type="button" class="btn btn-primary btn-block" data-close>${icon('check')}<span>收好设备</span></button>
        </div>
      </div>`;
  }

  // ---------------- 交互 ----------------
  modalEl.addEventListener('click', (evt) => {
    const btn = evt.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    const idx = btn.dataset.idx != null ? Number(btn.dataset.idx) : null;
    switch (act) {
      case 'go-lead':
        state.team = [];
        state.phase = 'leader-pick';
        render();
        break;
      case 'pick': {
        if (idx == null) return;
        if (state.team.includes(idx)) state.team = state.team.filter((i) => i !== idx);
        else if (state.team.length < questSize()) state.team = state.team.concat(idx);
        render();
        break;
      }
      case 'lead-clear':
        state.team = [];
        render();
        break;
      case 'lead-confirm':
        if (state.team.length !== questSize()) return;
        startVote();
        break;
      case 'go-vote':
        state.phase = 'vote-act';
        render();
        break;
      case 'approve':
        recordVote(order[state.voteIndex].index, true);
        break;
      case 'reject':
        recordVote(order[state.voteIndex].index, false);
        break;
      case 'team-start':
        afterVoteTally();
        state.phase = 'team-cover';
        render();
        break;
      case 'next-leader':
        state.team = [];
        state.voteIndex = 0;
        state.votes = [];
        state.phase = 'leader-cover';
        render();
        break;
      case 'to-over':
        finish({ winner: 'evil', title: '坏人阵营获胜', text: `连续 ${MAX_REJECTS} 次否决了任务队伍，按规则坏人直接获胜。` });
        break;
      case 'go-quest':
        state.phase = 'team-act';
        render();
        break;
      case 'quest-ok':
        recordQuestVote(teamPlayers()[state.teamIndex].index, false);
        break;
      case 'quest-fail':
        recordQuestVote(teamPlayers()[state.teamIndex].index, true);
        break;
      case 'next-round':
        nextRoundOrEnd();
        break;
      case 'assassin-go':
        state.phase = 'assassin-act';
        render();
        break;
      case 'assassinate':
        if (idx == null) return;
        resolveAssassin(idx);
        break;
      case 'restart':
        closeModal();
        if (options.onRestart) options.onRestart();
        break;
      default:
        break;
    }
  });

  render();
}
