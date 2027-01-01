// 狼人杀线下流程：身份确认之后接着走 —— 夜晚各角色轮流行动 → 天亮结算 → 按人数依次投票 → 判定胜负 → 下一夜
// 设备在玩家手里传阅：每一步都先出「遮挡页」说明交给谁，再出「任务页」操作，避免旁人偷看

import { icon, escapeHtml, openModal, closeModal, toast } from '../ui.js';

const NIGHT_ORDER = [
  { id: 'wolf', label: '狼人' },
  { id: 'seer', label: '预言家' },
  { id: 'witch', label: '女巫' },
  { id: 'guard', label: '守卫' },
];

const GOD_ROLES = ['seer', 'witch', 'hunter', 'guard'];

function seatLabel(player) {
  return `${player.seat} 号 ${player.name}`;
}

export function openWerewolfFlow(players, options = {}) {
  if (!players || players.length < 4) return;
  const overlay = openModal('', { className: 'modal-md ww-modal' });
  if (!overlay) return;
  const modalEl = overlay.querySelector('.modal');
  const byIndex = (idx) => players.find((p) => p.index === idx);

  const state = {
    round: 0,
    phase: 'night-cover',
    alive: new Set(players.map((p) => p.index)),
    antidote: true,
    poison: true,
    night: null,
    queue: [],
    step: 0,
    sub: '',
    pick: null,
    seerView: null,
    voteQueue: [],
    voteIndex: 0,
    ballots: [],
    shootQueue: [],
    shootIndex: 0,
    shootFrom: '',
    log: [],
    over: null,
  };

  const alivePlayers = () => players.filter((p) => state.alive.has(p.index)).sort((a, b) => a.seat - b.seat);
  const aliveOfRole = (roleId) => alivePlayers().filter((p) => p.role.id === roleId);

  function nightSteps() {
    const roles = new Set(alivePlayers().map((p) => p.role.id));
    const steps = [];
    if (roles.has('wolf')) steps.push('wolf');
    if (roles.has('seer')) steps.push('seer');
    if (roles.has('witch') && (state.antidote || state.poison)) steps.push('witch');
    if (roles.has('guard')) steps.push('guard');
    return steps;
  }

  function beginNight() {
    state.round += 1;
    state.night = { wolfTarget: null, saved: false, poison: null, guard: null, seer: null };
    state.queue = nightSteps();
    state.step = 0;
    state.sub = '';
    state.pick = null;
    state.seerView = null;
    if (!state.queue.length) {
      // 理论上不会发生（夜里没有可行动角色时直接进白天）
      toDawn();
      return;
    }
    state.phase = 'night-cover';
    render();
  }

  function stepRole() {
    return state.queue[state.step] || '';
  }

  function nextStep() {
    state.pick = null;
    state.sub = '';
    state.seerView = null;
    state.step += 1;
    if (state.step >= state.queue.length) {
      toDawn();
      return;
    }
    state.phase = 'night-cover';
    render();
  }

  function killPlayer(idx, by) {
    if (!state.alive.has(idx)) return false;
    const player = byIndex(idx);
    state.alive.delete(idx);
    state.log.push(`第 ${state.round} 夜 · ${seatLabel(player)} 出局${by === 'poison' ? '（女巫毒）' : ''}`);
    if (player.role.id === 'hunter' && by !== 'poison') state.shootQueue.push(idx);
    return true;
  }

  function toDawn() {
    const night = state.night;
    const deaths = [];
    if (night.wolfTarget != null && !night.saved && night.guard !== night.wolfTarget) deaths.push(night.wolfTarget);
    if (night.poison != null && !deaths.includes(night.poison)) deaths.push(night.poison);
    deaths.forEach((idx) => killPlayer(idx, idx === night.poison ? 'poison' : 'wolf'));
    state.shootFrom = state.shootQueue.length ? 'dawn' : '';
    state.phase = 'dawn';
    render();
  }

  function judge() {
    const alive = alivePlayers();
    const wolves = alive.filter((p) => p.role.id === 'wolf');
    const good = alive.filter((p) => p.role.id !== 'wolf');
    const gods = good.filter((p) => GOD_ROLES.includes(p.role.id));
    const villagers = good.filter((p) => p.role.id === 'villager');
    if (!wolves.length) return { winner: 'good', title: '好人阵营获胜', text: '所有狼人都已出局。' };
    if (wolves.length >= good.length) {
      return { winner: 'wolf', title: '狼人阵营获胜', text: `存活狼人 ${wolves.length} 人，已不少于好人 ${good.length} 人。` };
    }
    if (!gods.length) return { winner: 'wolf', title: '狼人阵营获胜', text: '神职全部出局（屠神）。' };
    if (!villagers.length) return { winner: 'wolf', title: '狼人阵营获胜', text: '村民全部出局（屠民）。' };
    return null;
  }

  function afterDeaths() {
    const result = judge();
    if (result) {
      state.over = result;
      state.phase = 'over';
      render();
      return true;
    }
    return false;
  }

  function startVote() {
    state.voteQueue = alivePlayers().map((p) => p.index);
    state.voteIndex = 0;
    state.ballots = [];
    state.pick = null;
    state.phase = 'vote-cover';
    render();
  }

  function tally() {
    const counts = new Map();
    state.ballots.forEach((b) => {
      if (b.target == null) return;
      counts.set(b.target, (counts.get(b.target) || 0) + 1);
    });
    const max = counts.size ? Math.max(...counts.values()) : 0;
    const top = [...counts.entries()].filter(([, n]) => n === max).map(([idx]) => idx);
    return { counts, max, top };
  }

  function applyVoteOut(idx) {
    const player = byIndex(idx);
    state.alive.delete(idx);
    state.log.push(`第 ${state.round} 天 · ${seatLabel(player)} 被投票放逐`);
    if (player.role.id === 'hunter') state.shootQueue.push(idx);
    state.shootFrom = state.shootQueue.length ? 'vote' : '';
    if (state.shootQueue.length) {
      state.shootIndex = 0;
      state.phase = 'shoot';
      render();
      return;
    }
    if (afterDeaths()) return;
    state.phase = 'vote-done';
    render();
  }

  // ---------------- 渲染 ----------------
  function head(title, sub) {
    return `<div class="modal-head ww-head">
      <div class="ww-head-main">
        <span class="eyebrow">${escapeHtml(sub || `第 ${state.round} 夜`)}</span>
        <h3>${title}</h3>
      </div>
      <button class="icon-btn" data-close aria-label="关闭">${icon('close')}</button>
    </div>`;
  }

  function nightProgress() {
    return `<div class="ww-steps">${NIGHT_ORDER.map((item) => {
      const idx = state.queue.indexOf(item.id);
      if (idx < 0) return '';
      const cls = idx < state.step ? 'is-done' : idx === state.step ? 'is-now' : '';
      return `<span class="ww-step ${cls}">${idx < state.step ? '✓ ' : ''}${escapeHtml(item.label)}</span>`;
    }).filter(Boolean).join('<i class="ww-step-arrow"></i>')}</div>`;
  }

  function targetsHtml(list, currentPick, extra = '') {
    const items = list.map((p) => `<button type="button" class="ww-target${currentPick === p.index ? ' is-pick' : ''}" data-idx="${p.index}">
        <span class="ww-seat">${p.seat}</span><span class="ww-name">${escapeHtml(p.name)}</span>
      </button>`).join('');
    return `<div class="ww-targets">${items}${extra}</div>`;
  }

  function bindTargets() {
    modalEl.querySelectorAll('.ww-target[data-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.pick = Number(btn.dataset.idx);
        render();
      });
    });
  }

  function render() {
    const body = (() => {
      switch (state.phase) {
        case 'night-cover': return coverView();
        case 'night-act': return actView();
        case 'dawn': return dawnView();
        case 'shoot': return shootView();
        case 'vote-cover': return voteCoverView();
        case 'vote-act': return voteActView();
        case 'vote-tally': return tallyView();
        case 'vote-done': return nightDoneView();
        case 'over': return overView();
        default: return '';
      }
    })();
    modalEl.innerHTML = body;
    bindCommon();
  }

  function bindCommon() {
    bindTargets();
    // 夜间的遮挡页 → 任务页
    const actBtn = modalEl.querySelector('#ww-act');
    if (actBtn) {
      actBtn.addEventListener('click', () => {
        state.pick = null;
        state.phase = 'night-act';
        render();
      });
    }
    // 投票遮挡页 → 投票页
    const voteGo = modalEl.querySelector('#ww-vote-go');
    if (voteGo) {
      voteGo.addEventListener('click', () => {
        state.pick = null;
        state.phase = 'vote-act';
        render();
      });
    }
    // 结束后重新发牌
    const restart = modalEl.querySelector('#ww-restart');
    if (restart) {
      restart.addEventListener('click', () => {
        closeModal();
        if (options.onRestart) options.onRestart();
      });
    }
  }

  // —— 夜晚：遮挡页
  function coverView() {
    const role = stepRole();
    const meta = NIGHT_ORDER.find((item) => item.id === role) || { label: '？' };
    const actors = aliveOfRole(role);
    const brief = role === 'wolf'
      ? `狼人请睁眼：${actors.map((p) => seatLabel(p)).join('、')}，请与队友统一本轮袭击目标。`
      : role === 'seer' ? '预言家请睁眼，准备查验一名玩家的身份。'
        : role === 'witch' ? '女巫请睁眼，先看今晚的伤亡，再决定是否用药。'
          : '守卫请睁眼，选择今晚要守护的玩家。';
    return `${head(`第 ${state.round} 夜 · ${escapeHtml(meta.label)}行动`, `第 ${state.round} 夜 · 步骤 ${state.step + 1} / ${state.queue.length}`)}
      <div class="modal-body ww-body">
        ${nightProgress()}
        <div class="ww-cover">
          <span class="ww-cover-emoji">${role === 'wolf' ? '🐺' : role === 'seer' ? '🔮' : role === 'witch' ? '🧪' : '🛡️'}</span>
          <span class="eyebrow">PASS THE PHONE</span>
          <h2>请把设备交给${escapeHtml(meta.label)}</h2>
          <p class="ww-cover-note">${escapeHtml(brief)}</p>
          <p class="ww-cover-tip">其他人请闭眼，不要偷看屏幕。</p>
          <button type="button" class="btn btn-primary btn-block ww-go" id="ww-act">${icon('eye')}<span>我是${escapeHtml(meta.label)}，查看本次任务</span></button>
        </div>
      </div>`;
  }

  // —— 夜晚：任务页
  function actView() {
    const role = stepRole();
    if (role === 'wolf') return wolfAct();
    if (role === 'seer') return seerAct();
    if (role === 'witch') return witchAct();
    return guardAct();
  }

  function actFrame(title, inner, footer) {
    return `${head(`${escapeHtml(title)}`, `第 ${state.round} 夜 · 步骤 ${state.step + 1} / ${state.queue.length}`)}
      <div class="modal-body ww-body">
        ${nightProgress()}
        <div class="ww-card">${inner}</div>
        ${footer}
      </div>`;
  }

  function wolfAct() {
    const wolves = aliveOfRole('wolf');
    const targets = alivePlayers().filter((p) => p.role.id !== 'wolf');
    const inner = `<p class="ww-lead">狼队友：<b>${wolves.map((p) => escapeHtml(seatLabel(p))).join('、')}</b>。统一目标后由第一个狼人点选，其余狼人确认即可。</p>
      ${targetsHtml(targets, state.pick)}`;
    const footer = `<button type="button" class="btn btn-primary btn-block" id="ww-confirm"${state.pick == null ? ' disabled' : ''}>
        ${icon('check')}<span>${state.pick == null ? '请先选择袭击目标' : `确认袭击 ${escapeHtml(seatLabel(byIndex(state.pick)))}`}</span></button>`;
    setTimeout(() => {
      const btn = modalEl.querySelector('#ww-confirm');
      if (btn) btn.addEventListener('click', () => {
        state.night.wolfTarget = state.pick;
        nextStep();
      });
    }, 0);
    return actFrame('狼人 · 选择袭击目标', inner, footer);
  }

  function seerAct() {
    if (state.seerView) {
      const target = byIndex(state.seerView.target);
      const isWolf = state.seerView.isWolf;
      const inner = `<div class="ww-reveal tone-${isWolf ? 'evil' : 'good'}">
          <span class="ww-reveal-emoji">${isWolf ? '🐺' : '👤'}</span>
          <h3>${escapeHtml(seatLabel(target))}</h3>
          <p class="ww-reveal-camp">${isWolf ? '是狼人' : '是好人'}</p>
          <p class="ww-reveal-note">记住这个结果，白天想清楚怎么用最少的暴露带出信息。</p>
        </div>`;
      const footer = `<button type="button" class="btn btn-primary btn-block" id="ww-seer-ok">${icon('check')}<span>我知道了</span></button>`;
      setTimeout(() => {
        const btn = modalEl.querySelector('#ww-seer-ok');
        if (btn) btn.addEventListener('click', nextStep);
      }, 0);
      return actFrame('预言家 · 查验结果', inner, footer);
    }
    const me = aliveOfRole('seer')[0];
    const targets = alivePlayers().filter((p) => p.index !== me.index);
    const inner = `<p class="ww-lead">选择一名玩家查验阵营，结果只有你能看到。</p>${targetsHtml(targets, state.pick)}`;
    const footer = `<button type="button" class="btn btn-primary btn-block" id="ww-confirm"${state.pick == null ? ' disabled' : ''}>
        ${icon('search')}<span>${state.pick == null ? '请先选择查验对象' : `查验 ${escapeHtml(seatLabel(byIndex(state.pick)))}`}</span></button>`;
    setTimeout(() => {
      const btn = modalEl.querySelector('#ww-confirm');
      if (btn) btn.addEventListener('click', () => {
        const target = byIndex(state.pick);
        state.seerView = { target: target.index, isWolf: target.role.id === 'wolf' };
        state.night.seer = target.index;
        render();
      });
    }, 0);
    return actFrame('预言家 · 查验', inner, footer);
  }

  function witchAct() {
    if (!state.sub) state.sub = state.night.wolfTarget != null && state.antidote ? 'save' : 'poison';
    if (state.sub === 'save') {
      const victim = byIndex(state.night.wolfTarget);
      const inner = `<div class="ww-victim">${icon('bell')}<span>狼人今晚袭击了 <b>${escapeHtml(seatLabel(victim))}</b></span></div>
        <p class="ww-lead">解药还剩 1 瓶，是否使用？每一局只能救一次。</p>`;
      const footer = `<div class="ww-actions">
          <button type="button" class="btn btn-primary btn-block" id="ww-save">${icon('heart')}<span>使用解药救下 ${escapeHtml(victim.name)}</span></button>
          <button type="button" class="btn btn-ghost btn-block" id="ww-nosave">${icon('close')}<span>不用解药</span></button>
        </div>`;
      setTimeout(() => {
        const save = modalEl.querySelector('#ww-save');
        const no = modalEl.querySelector('#ww-nosave');
        if (save) save.addEventListener('click', () => {
          state.night.saved = true;
          state.antidote = false;
          toast('解药已使用', 'success', 1600);
          state.sub = state.poison ? 'poison' : '';
          if (!state.sub) nextStep(); else render();
        });
        if (no) no.addEventListener('click', () => {
          state.sub = state.poison ? 'poison' : '';
          if (!state.sub) nextStep(); else render();
        });
      }, 0);
      return actFrame('女巫 · 解药', inner, footer);
    }

    const targets = alivePlayers();
    const inner = `<p class="ww-lead">毒药还剩 1 瓶，可选择一名玩家下毒，也可以不用。同一晚按常见规则只用一瓶。</p>${targetsHtml(targets, state.pick)}`;
    const footer = `<div class="ww-actions">
        <button type="button" class="btn btn-primary btn-block" id="ww-poison"${state.pick == null ? ' disabled' : ''}>
          ${icon('star')}<span>${state.pick == null ? '请先选择下毒目标' : `对 ${escapeHtml(seatLabel(byIndex(state.pick)))} 下毒`}</span></button>
        <button type="button" class="btn btn-ghost btn-block" id="ww-nopoison">${icon('close')}<span>不用毒药</span></button>
      </div>`;
    setTimeout(() => {
      const btn = modalEl.querySelector('#ww-poison');
      const no = modalEl.querySelector('#ww-nopoison');
      if (btn) btn.addEventListener('click', () => {
        state.night.poison = state.pick;
        state.poison = false;
        toast('毒药已使用', 'success', 1600);
        nextStep();
      });
      if (no) no.addEventListener('click', nextStep);
    }, 0);
    return actFrame('女巫 · 毒药', inner, footer);
  }

  function guardAct() {
    const me = aliveOfRole('guard')[0];
    const prev = state.guardPrev;
    const targets = alivePlayers().filter((p) => p.index !== prev);
    const inner = `<p class="ww-lead">选择今晚守护的玩家（可以守自己${prev != null ? `，但不能连续两晚守 ${escapeHtml(byIndex(prev).name)}` : ''}）。</p>
      ${targetsHtml(targets, state.pick)}`;
    const footer = `<div class="ww-actions">
        <button type="button" class="btn btn-primary btn-block" id="ww-confirm"${state.pick == null ? ' disabled' : ''}>
          ${icon('shield')}<span>${state.pick == null ? '请先选择守护对象' : `守护 ${escapeHtml(seatLabel(byIndex(state.pick)))}`}</span></button>
        <button type="button" class="btn btn-ghost btn-block" id="ww-noguard">${icon('close')}<span>今晚空守</span></button>
      </div>`;
    setTimeout(() => {
      const btn = modalEl.querySelector('#ww-confirm');
      const no = modalEl.querySelector('#ww-noguard');
      if (btn) btn.addEventListener('click', () => {
        state.night.guard = state.pick;
        state.guardPrev = state.pick;
        nextStep();
      });
      if (no) no.addEventListener('click', () => {
        state.guardPrev = null;
        nextStep();
      });
    }, 0);
    return actFrame(`守卫 · 守护（${me.seat} 号位）`, inner, footer);
  }

  // —— 天亮
  function dawnView() {
    const latest = state.log.slice(-3).reverse();
    const dead = latest.filter((l) => l.startsWith(`第 ${state.round} 夜`));
    const inner = dead.length
      ? `<div class="ww-dawn">${dead.map((l) => `<div class="ww-dawn-row">${icon('bell')}<span>${escapeHtml(l.split(' · ')[1])}</span></div>`).join('')}</div>`
      : `<div class="ww-dawn is-peaceful">${icon('sun')}<span>昨晚是平安夜，没有人出局。</span></div>`;
    const hasShoot = state.shootQueue.length > 0;
    const footer = `<button type="button" class="btn btn-primary btn-block" id="ww-daun-next">
        ${icon(hasShoot ? 'target' : 'vote')}<span>${hasShoot ? '猎人出局，先开枪' : `进入第 ${state.round} 天投票`}</span></button>`;
    setTimeout(() => {
      const btn = modalEl.querySelector('#ww-daun-next');
      if (btn) btn.addEventListener('click', () => {
        if (hasShoot) {
          state.shootIndex = 0;
          state.shootFrom = 'dawn';
          state.phase = 'shoot';
          render();
        } else startVote();
      });
    }, 0);
    return `${head(`第 ${state.round} 天 · 天亮`, `公布昨晚结果`)}
      <div class="modal-body ww-body"><div class="ww-card">${inner}</div>${footer}</div>`;
  }

  // —— 猎人开枪
  function shootView() {
    const hunterIdx = state.shootQueue[state.shootIndex];
    const hunter = byIndex(hunterIdx);
    const targets = alivePlayers().filter((p) => p.index !== hunterIdx);
    const inner = `<p class="ww-lead"><b>${escapeHtml(seatLabel(hunter))}</b> 是猎人，出局时可以开枪带走一名玩家。</p>
      ${targetsHtml(targets, state.pick)}`;
    const footer = `<div class="ww-actions">
        <button type="button" class="btn btn-primary btn-block" id="ww-shoot"${state.pick == null ? ' disabled' : ''}>
          ${icon('send')}<span>${state.pick == null ? '请先选择开枪目标' : `开枪带走 ${escapeHtml(seatLabel(byIndex(state.pick)))}`}</span></button>
        <button type="button" class="btn btn-ghost btn-block" id="ww-noshoot">${icon('close')}<span>放弃开枪</span></button>
      </div>`;
    setTimeout(() => {
      const shoot = modalEl.querySelector('#ww-shoot');
      const no = modalEl.querySelector('#ww-noshoot');
      const advance = () => {
        state.pick = null;
        state.shootIndex += 1;
        if (state.shootIndex < state.shootQueue.length) { render(); return; }
        state.shootQueue = [];
        if (afterDeaths()) return;
        if (state.shootFrom === 'vote') {
          state.phase = 'vote-done';
          render();
        } else startVote();
      };
      if (shoot) shoot.addEventListener('click', () => {
        const victim = byIndex(state.pick);
        state.alive.delete(victim.index);
        state.log.push(`${seatLabel(victim)} 被猎人开枪带走`);
        toast(`${victim.name} 被开枪带走`, 'error', 2200);
        advance();
      });
      if (no) no.addEventListener('click', advance);
    }, 0);
    return `${head('猎人开枪', `第 ${state.round} 天 · ${seatLabel(hunter)} 出局`)}
      <div class="modal-body ww-body"><div class="ww-card">${inner}</div>${footer}</div>`;
  }

  // —— 投票：逐人传阅
  function voteCoverView() {
    const voter = byIndex(state.voteQueue[state.voteIndex]);
    return `${head(`第 ${state.round} 天 · 投票`, `第 ${state.voteIndex + 1} / ${state.voteQueue.length} 位`)}
      <div class="modal-body ww-body">
        <div class="ww-progress"><span class="ww-progress-bar" style="width:${Math.round(((state.voteIndex) / state.voteQueue.length) * 100)}%"></span></div>
        <div class="ww-cover">
          <span class="ww-cover-emoji">🗳️</span>
          <span class="eyebrow">PASS THE PHONE</span>
          <h2>请把设备交给 ${escapeHtml(voter.name)}</h2>
          <p class="ww-cover-note">${voter.seat} 号位 · 存活 ${alivePlayers().length} 人，本轮按座位顺序依次投票</p>
          <p class="ww-cover-tip">投票结果全部收齐后才公开，先投完的人不要说出自己的票。</p>
          <button type="button" class="btn btn-primary btn-block" id="ww-vote-go">${icon('check')}<span>我来投票</span></button>
        </div>
      </div>`;
  }

  function voteActView() {
    const voter = byIndex(state.voteQueue[state.voteIndex]);
    const targets = alivePlayers().filter((p) => p.index !== voter.index);
    const inner = `<p class="ww-lead"><b>${escapeHtml(seatLabel(voter))}</b> 正在投票，选择一名要放逐的玩家，或弃票。</p>${targetsHtml(targets, state.pick)}`;
    const footer = `<div class="ww-actions">
        <button type="button" class="btn btn-primary btn-block" id="ww-vote-cast">
          ${icon('check')}<span>${state.pick == null ? '投出弃票' : `投给 ${escapeHtml(seatLabel(byIndex(state.pick)))}`}</span></button>
        <button type="button" class="btn btn-ghost btn-block" id="ww-abstain">${icon('close')}<span>弃票</span></button>
      </div>`;
    setTimeout(() => {
      const cast = modalEl.querySelector('#ww-vote-cast');
      const abstain = modalEl.querySelector('#ww-abstain');
      const record = (target) => {
        state.ballots.push({ voter: voter.index, target });
        state.voteIndex += 1;
        state.pick = null;
        if (state.voteIndex >= state.voteQueue.length) {
          state.phase = 'vote-tally';
        } else {
          state.phase = 'vote-cover';
        }
        render();
      };
      if (cast) cast.addEventListener('click', () => record(state.pick));
      if (abstain) abstain.addEventListener('click', () => record(null));
    }, 0);
    return `${head(`第 ${state.round} 天 · 投票`, `第 ${state.voteIndex + 1} / ${state.voteQueue.length} 位`)}
      <div class="modal-body ww-body">
        <div class="ww-progress"><span class="ww-progress-bar" style="width:${Math.round((state.voteIndex / state.voteQueue.length) * 100)}%"></span></div>
        <div class="ww-card">${inner}</div>${footer}
      </div>`;
  }

  function tallyView() {
    const { counts, max, top } = tally();
    const abstain = state.ballots.filter((b) => b.target == null).length;
    const rows = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([idx, n]) => {
        const p = byIndex(idx);
        return `<div class="ww-tally-row${n === max && max > 0 ? ' is-top' : ''}">
            <span class="ww-tally-name">${escapeHtml(seatLabel(p))}</span>
            <span class="ww-tally-bar"><i style="width:${max ? Math.round((n / max) * 100) : 0}%"></i></span>
            <span class="ww-tally-num">${n} 票</span>
          </div>`;
      }).join('');
    let inner;
    let footer;
    if (!counts.size || max === 0) {
      inner = `<div class="ww-dawn is-peaceful">${icon('sun')}<span>全部弃票，本轮无人出局。</span></div>`;
      footer = `<button type="button" class="btn btn-primary btn-block" id="ww-noout">${icon('moon')}<span>进入第 ${state.round + 1} 夜</span></button>`;
      setTimeout(() => {
        const btn = modalEl.querySelector('#ww-noout');
        if (btn) btn.addEventListener('click', () => { beginNight(); });
      }, 0);
    } else if (top.length > 1) {
      inner = `<div class="ww-dawn">${icon('bell')}<span>${top.map((i) => escapeHtml(seatLabel(byIndex(i)))).join('、')} 同为 ${max} 票，出现平票。</span></div>
        <div class="ww-tally">${rows}</div>`;
      footer = `<div class="ww-actions">
          <button type="button" class="btn btn-primary btn-block" id="ww-revote">${icon('refresh')}<span>平票重投一轮</span></button>
          <button type="button" class="btn btn-ghost btn-block" id="ww-tie-none">${icon('close')}<span>本轮无人出局</span></button>
        </div>`;
      setTimeout(() => {
        const re = modalEl.querySelector('#ww-revote');
        const none = modalEl.querySelector('#ww-tie-none');
        if (re) re.addEventListener('click', () => {
          const voters = alivePlayers().filter((p) => !top.includes(p.index));
          state.voteQueue = (voters.length ? voters : alivePlayers()).map((p) => p.index);
          state.voteIndex = 0;
          state.ballots = [];
          state.phase = 'vote-cover';
          render();
        });
        if (none) none.addEventListener('click', () => { beginNight(); });
      }, 0);
    } else {
      const out = byIndex(top[0]);
      inner = `<div class="ww-dawn">${icon('bell')}<span><b>${escapeHtml(seatLabel(out))}</b> 以 ${max} 票被放逐。</span></div>
        <div class="ww-tally">${rows}</div>`;
      footer = `<button type="button" class="btn btn-primary btn-block" id="ww-exile">${icon('check')}<span>确认放逐，查看结果</span></button>`;
      setTimeout(() => {
        const btn = modalEl.querySelector('#ww-exile');
        if (btn) btn.addEventListener('click', () => applyVoteOut(out.index));
      }, 0);
    }
    return `${head(`第 ${state.round} 天 · 投票结果`, `共 ${state.ballots.length} 票，弃票 ${abstain}`)}
      <div class="modal-body ww-body"><div class="ww-card">${inner}</div>${footer}</div>`;
  }

  function nightDoneView() {
    const latest = state.log.slice(-2);
    const footer = `<button type="button" class="btn btn-primary btn-block" id="ww-next-night">${icon('moon')}<span>进入第 ${state.round + 1} 夜</span></button>`;
    setTimeout(() => {
      const btn = modalEl.querySelector('#ww-next-night');
      if (btn) btn.addEventListener('click', () => beginNight());
    }, 0);
    return `${head(`第 ${state.round} 天 · 结果`, '记录已更新')}
      <div class="modal-body ww-body">
        <div class="ww-card">
          ${latest.map((l) => `<div class="ww-dawn-row">${icon('bell')}<span>${escapeHtml(l)}</span></div>`).join('')}
          <p class="ww-lead">存活 ${alivePlayers().length} 人：${alivePlayers().map((p) => `${p.seat} 号 ${escapeHtml(p.name)}`).join('、')}</p>
        </div>
        ${footer}
      </div>`;
  }

  function overView() {
    const over = state.over || { title: '', text: '' };
    const identities = players.map((p) => `<div class="ww-id-row${state.alive.has(p.index) ? '' : ' is-out'}">
        <span class="ww-id-seat">${p.seat}</span>
        <span class="ww-id-name">${escapeHtml(p.name)}</span>
        <span class="ww-id-role tone-${p.role.tone || 'good'}">${p.role.emoji || ''} ${escapeHtml(p.role.name)}</span>
        <span class="ww-id-state">${state.alive.has(p.index) ? '存活' : '出局'}</span>
      </div>`).join('');
    return `${head('本局结束', '全部身份已公开')}
      <div class="modal-body ww-body">
        <div class="ww-over is-${over.winner}">
          <span class="ww-over-emoji">${over.winner === 'wolf' ? '🐺' : '🕊️'}</span>
          <h3>${escapeHtml(over.title)}</h3>
          <p>${escapeHtml(over.text)}</p>
        </div>
        <div class="ww-ids">${identities}</div>
        <details class="ww-log"><summary>查看过程记录（${state.log.length} 条）</summary>
          <ul>${state.log.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>
        </details>
        <div class="ww-actions">
          <button type="button" class="btn btn-ghost btn-block" id="ww-restart">${icon('refresh')}<span>重新发牌再来一局</span></button>
          <button type="button" class="btn btn-primary btn-block" data-close>${icon('check')}<span>收好设备</span></button>
        </div>
      </div>`;
  }

  beginNight();
}
