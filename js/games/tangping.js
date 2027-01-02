// 躺平发育 · 本机玩法入口
// 开局前先选「玩法」（竞争 / 合作多人床）和「人数」（真人 + AI）；
// 竞争走多房舞台（每人一间房），合作走单房舞台（N 个人挤一张大床、共享金币）。
import { icon, toast, escapeHtml } from '../ui.js';
import { gamesTop } from './common.js';
import { DIFFICULTIES, DIFFICULTY_ORDER, difficultyLabel } from './tangping-difficulty.js';
import {
  newState, updateTangping, applyTangpingAction, runTangpingAi,
  PLAYER_NAMES, MAX_ROOMS,
} from './tangping-rooms-engine.js';
import { multiLayoutHtml, mountMultiStage } from './tangping-stage-rooms.js';
import { SLEEPER_COLORS, TOTAL_NIGHTS } from './tangping-engine.js';
import {
  newHuntState, updateHunt, applyHuntUpgrade, applyRoomAction, HUNT,
} from './tangping-hunt-engine.js';
import { huntLayoutHtml, mountHuntStage } from './tangping-hunt-stage.js';

// 线下是同屏合玩：一台设备最多挤两个真人，剩下的位置一律用 AI 室友补
const HUMAN_MAX = 2;

const MODE_TEXT = {
  versus: {
    title: '竞争 · 各守一床',
    desc: '每人一间宿舍房，各花各的金币、各守各的门；全场只有一只猎梦在砸房，它一间一间地拆，谁的床先被拆谁就出局，剩下的人继续守。',
    sub: '竞争 · 各守一间房',
    label: '这一局几个真人玩',
    tag: '竞争',
  },
  coop: {
    title: '合作 · 各守一间房',
    desc: '每人一间宿舍房、各花各的金币，但胜负是团队的：全场一只猎梦一间间砸，谁的床被拆谁出局，只要还有一间撑着就接着打，把猎梦打死全队一起赢。',
    sub: '合作 · 各守一间房',
    label: '这一局几个真人玩',
    tag: '合作',
  },
  hunt: {
    title: '猎梦 · 你来拆床',
    desc: `反过来玩：你操控那个来拆床的猎梦者，守方是自动布防的 AI 宿舍。破门、啃床、用梦力升级，${TOTAL_NIGHTS} 个夜晚内拆光所有床就算赢。`,
    sub: '猎梦 · 反向塔防',
    label: '同屏真人守床',
    tag: '猎梦',
  },
};

function clamp(n, lo, hi) {
  const v = Math.round(Number(n) || 0);
  return Math.max(lo, Math.min(hi, v));
}

function playersFor(mode, humans, aiCount) {
  const list = [];
  for (let i = 0; i < humans; i++) {
    const solo = humans === 1 && aiCount === 0;
    list.push({
      name: solo ? '你' : (PLAYER_NAMES[i] || `${i + 1}号`),
      color: SLEEPER_COLORS[i % SLEEPER_COLORS.length],
      ai: false,
    });
  }
  for (let i = 0; i < aiCount; i++) {
    list.push({
      name: `AI室友${i + 1}`,
      color: SLEEPER_COLORS[(humans + i) % SLEEPER_COLORS.length],
      ai: true,
    });
  }
  return list.slice(0, MAX_ROOMS);
}

// 猎梦模式里「人数」指的是守床的宿舍有几间：真人守床 hd 位 + AI 宿舍 ha 间
function defendersFor(hd, ha) {
  const list = [];
  for (let i = 0; i < hd; i++) {
    list.push({
      name: hd + ha === 1 ? '守床 AI' : `守床${i + 1}号`,
      color: SLEEPER_COLORS[i % SLEEPER_COLORS.length],
      ai: false,
    });
  }
  for (let i = 0; i < ha; i++) {
    list.push({
      name: hd + ha === 1 ? '独栋宿舍' : `AI宿舍${i + 1}`,
      color: SLEEPER_COLORS[(hd + i) % SLEEPER_COLORS.length],
      ai: true,
    });
  }
  return list.slice(0, MAX_ROOMS);
}

export function render() {
  // 线下/人机合一是同一个设置页：真人数量与 AI 室友数量都在这一页自由搭配，
  // 所以默认不预设「只玩真人」或「只玩 AI」，而是 1 位真人 + 1 位 AI 室友，一键就能开。
  let playMode = 'versus';
  let humans = 1;
  let aiCount = 1;
  let hHd = 0;   // 猎梦模式：同屏真人守床数
  let hAi = 2;   // 猎梦模式：AI 宿舍数
  let stage = null;
  let difficulty = 'normal';
  let state = null;
  let rootEl = null;
  let destroyed = false;

  function totalSeat() {
    return humans + aiCount;
  }

  function huntRooms() {
    return hHd + hAi;
  }

  function normalize() {
    humans = clamp(humans, 1, HUMAN_MAX);
    aiCount = clamp(aiCount, 0, MAX_ROOMS - 1);
    if (humans + aiCount > MAX_ROOMS) aiCount = MAX_ROOMS - humans;
    hHd = 0;
    hAi = clamp(hAi, 0, MAX_ROOMS);
    if (hHd + hAi < 1) hAi = 1;
    if (hHd + hAi > MAX_ROOMS) hAi = MAX_ROOMS - hHd;
  }

  function setMode(next) {
    if (next === playMode) return;
    if (next === 'hunt') {
      if (hHd + hAi < 1) hAi = 2;
    } else if (playMode === 'hunt') {
      humans = clamp(humans, 1, HUMAN_MAX);
      if (playMode === 'hunt' && humans + aiCount < 1) aiCount = 1;
    }
    playMode = next;
  }

  // 预览 chip / 提示列表 / 开始按钮文案都抽出来：
  // 点击设置项时只做「就地更新」，不再把整块设置页 innerHTML 重建一遍
  // （以前每点一次就重绘，按钮在 pointerdown 与 pointerup 之间被换掉，click 会丢，表现就是「点一下没反应，要点两下」）
  function previewHtml() {
    normalize();
    const hunt = playMode === 'hunt';
    if (hunt) {
      return [
        '<span class="tp-preview-chip tp-chip-hunter"><i style="background:#a78bfa"></i>你 · 猎梦者<em>操控</em></span>',
        ...defendersFor(hHd, hAi).map((p, i) => `<span class="tp-preview-chip"><i style="background:${p.color}"></i>${escapeHtml(p.name)}${p.ai ? '<em>AI</em>' : ''}<em class="tp-chip-room">${i + 1} 号房</em></span>`),
      ].join('');
    }
    return playersFor(playMode, humans, aiCount)
      .map((p, i) => `<span class="tp-preview-chip"><i style="background:${p.color}"></i>${escapeHtml(p.name)}${p.ai ? '<em>AI</em>' : ''}<em class="tp-chip-room">${i + 1} 号房</em></span>`)
      .join('');
  }

  function tipsFor() {
    normalize();
    const hunt = playMode === 'hunt';
    const coop = playMode === 'coop';
    const tips = hunt
      ? [
        `这一局你是猎梦者：单人对 AI，${hAi} 间宿舍，限时 ${TOTAL_NIGHTS * HUNT.nightSeconds} 秒拆光所有床。`,
        `你有 ${HUNT.lives} 条命、${HUNT.maxHp} 点梦体：被打散一次扣一条命，5 秒后带着 62% 血重新凝回来。`,
        '单人反向塔防：AI 宿舍会自己建塔升门，别硬冲四座炮台中间。',
        '开着键盘 WASD 走位会顺手很多，点击地图也能走；贴到门/床旁边就会自动开拆。',
      ]
      : coop
        ? [
          '开局所有人先在走廊里：30 秒内用 WASD（2 号位用方向键）或点地板，走到任意一间空房门口再往里走一步就算上床，上床之后床才开始吐金币。',
          '每人一间房、各花各的金币：房门、炮台、床都是自己那一间的，别人管不了。',
          '但输赢是全队的：谁的床被拆谁出局，只要还有一间房亮着就接着打，把猎梦打死才算全队赢。',
          '房间从 1 号往右排、门牌就是房号；房间自己选——谁先躺进去，这间房就归谁。',
        ]
        : (humans === 1 && aiCount === 0
          ? [
            '单人挑战：开局在走廊里走进任意一间空房就上床（WASD 或点地板），躺下之后床才开始产币；这是你唯一的一间房，床被拆就结束。',
            '单人局没有队友帮忙，金币优先给炮台，床升到 2 级再考虑补减速塔。',
            '塔建错了可以点它再选「拆卸」，返还 60% 投入的金币，换个位置重摆。',
            '全场只有一只猎梦，轮次无尽：把它血量打空才算通关，中途它掉到 18% 会回去回血。',
          ]
          : [
            `每人一间房：真人 ${humans} 位${aiCount ? ` + ${aiCount} 位 AI 室友` : ''}，各自的金币、炮台、房门和床互不共用。`,
            '开局走廊 30 秒：房间自己选，各自走进任意一间空房上床，谁先躺下这间房就归谁、先开始攒金币。',
            '全场只有一只猎梦，它一间房一间房地砸；谁的床被拆谁就出局，剩下的人接着守。',
            '点一下自己那一列的空位就能建造，点「X号房」可切换正在看的房间。',
          ]);
    tips.push(`难度「${difficultyLabel(difficulty)}」：${DIFFICULTIES[difficulty].desc}`);
    return tips;
  }

  function startLabel() {
    return playMode === 'hunt' ? '放出猎梦者' : (playMode === 'coop' ? '一起躺下守房' : '开始守夜');
  }

  function setupHtml() {
    normalize();
    const txt = MODE_TEXT[playMode];
    const hunt = playMode === 'hunt';
    const humanBtns = [];
    for (let n = hunt ? 0 : 1; n <= HUMAN_MAX; n++) {
      const cur = hunt ? hHd : humans;
      const active = n === cur ? ' active' : '';
      const dis = hunt
        ? (n + hAi > MAX_ROOMS ? ' is-off' : '')
        : (n + aiCount > MAX_ROOMS ? ' is-off' : '');
      humanBtns.push(`<button class="tp-count-btn${active}${dis}" data-humans="${n}" type="button">
        <b>${n}</b><span>真人</span>
      </button>`);
    }
    const aiBtns = [];
    const aiMax = hunt ? MAX_ROOMS : MAX_ROOMS - 1;
    for (let n = 0; n <= aiMax; n++) {
      const cur = hunt ? hAi : aiCount;
      const active = n === cur ? ' active' : '';
      const dis = hunt
        ? (hHd + n < 1 || hHd + n > MAX_ROOMS ? ' is-off' : '')
        : (n > MAX_ROOMS - 1 || humans + n > MAX_ROOMS ? ' is-off' : '');
      aiBtns.push(`<button class="tp-count-btn${active}${dis}" data-ai="${n}" type="button">
        <b>${n}</b><span>AI</span>
      </button>`);
    }
    const preview = previewHtml();
    const coop = playMode === 'coop';
    const tips = tipsFor();
    const label = startLabel();
    return `<div class="games-page tp-page">
      ${gamesTop(`躺平发育 · ${txt.tag}`, `${txt.tag} · ${hunt ? `${huntRooms()} 间宿舍` : `${totalSeat()} 人 / ${totalSeat()} 间房`}`, '可玩')}
      <section class="card tp-setup">
        <div class="tp-setup-head">
          <span class="eyebrow">SAME SCREEN SETUP</span>
          <h2>${txt.title}</h2>
          <p>${txt.desc}</p>
        </div>
        <div class="tp-setup-count tp-setup-mode">
          <span class="tp-setup-label">玩法</span>
          <div class="tp-mode-row">
            <button class="tp-mode-btn${playMode === 'versus' ? ' active' : ''}" data-playmode="versus" type="button">
              <b>⚔️ 竞争</b><span>每人一间房 · 谁的床被拆谁出局</span>
            </button>
            <button class="tp-mode-btn${coop ? ' active' : ''}" data-playmode="coop" type="button">
              <b>🤝 合作（各守一间房）</b><span>每人一间房 · 各自金币 · 全队同输赢</span>
            </button>
            <button class="tp-mode-btn tp-mode-hunt${hunt ? ' active' : ''}" data-playmode="hunt" type="button">
              <b>🩸 猎梦</b><span>你来当猎梦者 · 反向塔防拆床</span>
            </button>
          </div>
        </div>
        <div class="tp-setup-count tp-setup-diff">
          <span class="tp-setup-label">难度</span>
          <div class="tp-diff-row">
            ${DIFFICULTY_ORDER.map((id) => {
              const d = DIFFICULTIES[id];
              return `<button class="tp-diff-btn${id === difficulty ? ' active' : ''}" data-diff="${id}" type="button">
                <b>${d.label}</b><span>${d.hint}</span>
              </button>`;
            }).join('')}
          </div>
        </div>
        ${hunt ? '' : `<div class="tp-setup-count">
          <span class="tp-setup-label">${txt.label}</span>
          <div class="tp-count-row">${humanBtns.join('')}</div>
        </div>`}
        <div class="tp-setup-count">
          <span class="tp-setup-label">${hunt ? 'AI 宿舍' : 'AI 室友'}</span>
          <div class="tp-count-row">${aiBtns.join('')}</div>
        </div>
        <div class="tp-setup-preview">${preview}</div>
        <div class="tp-setup-actions">
          <button class="btn btn-primary" id="tp-start" type="button">${icon('play')}<span>${label}</span></button>
          <button class="btn btn-ghost" id="tp-back" type="button">${icon('next')}<span>返回模式选择</span></button>
        </div>
        <ul class="tp-setup-tips">${tips.map((t) => `<li>${t}</li>`).join('')}</ul>
      </section>
    </div>`;
  }

  // 就地同步选中态：只改 class / 文本 / 预览，不动按钮节点。
  // 这样连点设置项时不会因为整块重绘而把正被按下的按钮换掉（那正是「点一下没反应」的来源）。
  function syncSetup() {
    if (!rootEl) return;
    normalize();
    const hunt = playMode === 'hunt';
    rootEl.querySelectorAll('.tp-mode-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.playmode === playMode);
    });
    rootEl.querySelectorAll('.tp-diff-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.diff === difficulty);
    });
    rootEl.querySelectorAll('[data-humans]').forEach((b) => {
      const n = Number(b.dataset.humans);
      b.classList.toggle('active', n === (hunt ? hHd : humans));
      b.classList.toggle('is-off', hunt ? (n + hAi > MAX_ROOMS) : (n + aiCount > MAX_ROOMS));
    });
    rootEl.querySelectorAll('[data-ai]').forEach((b) => {
      const n = Number(b.dataset.ai);
      b.classList.toggle('active', n === (hunt ? hAi : aiCount));
      b.classList.toggle('is-off', hunt
        ? (hHd + n < 1 || hHd + n > MAX_ROOMS)
        : (n > MAX_ROOMS - 1 || humans + n > MAX_ROOMS));
    });
    const pv = rootEl.querySelector('.tp-setup-preview');
    if (pv) pv.innerHTML = previewHtml();
    const tips = rootEl.querySelector('.tp-setup-tips');
    if (tips) tips.innerHTML = tipsFor().map((t) => `<li>${t}</li>`).join('');
    const startSpan = rootEl.querySelector('#tp-start span:last-child');
    if (startSpan) startSpan.textContent = startLabel();
    const txt = MODE_TEXT[playMode];
    const topP = rootEl.querySelector('.games-top p');
    if (topP) topP.textContent = `${txt.tag} · ${hunt ? `${huntRooms()} 间宿舍` : `${totalSeat()} 人 / ${totalSeat()} 间房`}`;
    const topH = rootEl.querySelector('.games-top h1');
    if (topH) topH.textContent = `躺平发育 · ${txt.tag}`;
  }

  function bindSetup() {
    if (!rootEl) return;
    rootEl.querySelectorAll('.tp-mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.playmode;
        setMode(next === 'coop' ? 'coop' : (next === 'hunt' ? 'hunt' : 'versus'));
        rootEl.innerHTML = setupHtml();
        bindSetup();
      });
    });
    rootEl.querySelectorAll('[data-humans]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.classList.contains('is-off')) {
          toast(`同屏最多 ${HUMAN_MAX} 位真人，想再多人就加 AI 室友`, 'info', 1600);
          return;
        }
        if (playMode === 'hunt') {
          hHd = clamp(btn.dataset.humans, 0, HUMAN_MAX);
          if (hHd + hAi < 1) hAi = 1;
          if (hHd + hAi > MAX_ROOMS) hAi = MAX_ROOMS - hHd;
        } else {
          humans = clamp(btn.dataset.humans, 1, HUMAN_MAX);
          if (humans + aiCount > MAX_ROOMS) aiCount = MAX_ROOMS - humans;
        }
        syncSetup();
      });
    });
    rootEl.querySelectorAll('[data-ai]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.classList.contains('is-off')) {
          toast(`这一局最多 ${MAX_ROOMS} 间房，先减掉一位真人或一间宿舍`, 'info', 1600);
          return;
        }
        if (playMode === 'hunt') {
          hAi = clamp(btn.dataset.ai, 0, MAX_ROOMS);
          if (hHd + hAi < 1) hAi = 1;
          if (hHd + hAi > MAX_ROOMS) hHd = clamp(MAX_ROOMS - hAi, 0, HUMAN_MAX);
        } else {
          aiCount = clamp(btn.dataset.ai, 0, MAX_ROOMS - 1);
          if (humans + aiCount > MAX_ROOMS) humans = clamp(MAX_ROOMS - aiCount, 1, HUMAN_MAX);
        }
        syncSetup();
      });
    });
    rootEl.querySelectorAll('[data-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        difficulty = btn.dataset.diff;
        syncSetup();
      });
    });
    const start = rootEl.querySelector('#tp-start');
    if (start) start.addEventListener('click', () => startGame());
    const back = rootEl.querySelector('#tp-back');
    if (back) back.addEventListener('click', () => {
      const sw = document.querySelector('#game-mode-switch');
      if (sw) sw.click();
    });
  }

  function showSetup() {
    if (destroyed || !rootEl) return;
    if (stage) { stage.destroy(); stage = null; }
    normalize();
    rootEl.innerHTML = setupHtml();
    bindSetup();
  }

  function changeConfigButton(label) {
    const top = rootEl.querySelector('.games-top');
    if (!top || top.querySelector('#tp-change-count')) return;
    const btn = document.createElement('button');
    btn.id = 'tp-change-count';
    btn.type = 'button';
    btn.className = 'btn btn-ghost btn-sm shell-mode-btn';
    btn.innerHTML = `${icon('users')}<span>${label}</span>`;
    btn.addEventListener('click', () => showSetup());
    top.appendChild(btn);
  }

  // 竞争 / 合作：都是一人一间房，区别在胜负口径（合作是全队同输赢）
  function startRooms(players, coop) {
    const solo = players.length === 1;
    const mode = aiCount > 0 && humans === 1 ? 'bots' : 'local';
    state = newState({ players, mode, difficulty, coop });
    const note = coop
      ? `合作 · ${players.length} 间房：开局先在走廊里，30 秒内走到自己房门上床，躺下才开始产币。金币各房独立，但输赢是全队的——谁的床被拆谁出局，只要还有一间亮着就接着打，把猎梦打死全队赢。`
      : (solo
        ? '单人挑战：开局先在走廊里走到自己房门上床（WASD 或点地板），躺下之后床才开始产币；这是你唯一的一间房，床被拆就结束。'
        : `竞争 · ${players.length} 间房：开局 30 秒内各自走到自己房门上床，谁先躺下谁先攒金币；全场只有一只猎梦轮流砸房，点自己那一列的空位建造，金币各房独立。`);
    rootEl.innerHTML = `<div class="games-page tp-page">
      ${gamesTop(`躺平发育 · ${coop ? '合作分房' : '竞争分房'}`, `${coop ? '合作' : '竞争'} · ${players.length} 间房 · ${difficultyLabel(difficulty)}`, '可玩')}
      ${multiLayoutHtml({ mode, note })}
    </div>`;
    changeConfigButton('换“玩法/人数”');
    stage = mountMultiStage({
      root: rootEl,
      state,
      showPause: true,
      showRestart: true,
      onStep(dt) {
        updateTangping(state, dt);
        runTangpingAi(state);
      },
      onAction(action) {
        return applyTangpingAction(state, action);
      },
      onPause(paused) {
        state.paused = paused;
        stage.refresh();
      },
      onRestart() {
        startGame();
        toast('新的一轮开始了', 'success', 1500);
      },
      onAgain() {
        startGame();
      },
      onOutcome(outcome) {
        if (outcome === 'win') {
          toast(coop ? '猎梦被打死了，全队都守住了！' : '猎梦被打死了，全宿舍安全！', 'success', 3000);
        } else {
          const alive = state.rooms.filter((r) => r.alive).length;
          toast(alive ? '活下来的房间也没守住最后一间……' : '全宿舍的床都被拆了……', 'error', 3000);
        }
      },
    });
  }

  // 猎梦：玩家操控猎梦者，守方是 AI（或同屏真人）宿舍
  function startHunt(defenders) {
    const variant = hHd > 0 ? 'pvp' : 'solo';
    state = newHuntState({ defenders, variant, difficulty });
    rootEl.innerHTML = `<div class="games-page tp-page">
      ${gamesTop('躺平发育 · 猎梦模式', `猎梦者 · ${defenders.length} 间宿舍 · ${difficultyLabel(difficulty)}`, '可玩')}
      ${huntLayoutHtml({ variant })}
    </div>`;
    changeConfigButton('换“玩法/人数”');
    stage = mountHuntStage({
      root: rootEl,
      state,
      variant,
      onStep(dt, dir) {
        updateHunt(state, dt, dir);
      },
      onAction(action) {
        return applyRoomAction(state, action);
      },
      onUpgrade(id) {
        return applyHuntUpgrade(state, id);
      },
      onPause(paused) {
        state.paused = paused;
      },
      onRestart() {
        startGame();
        toast('新的一夜，猎梦者又来了', 'success', 1500);
      },
      onAgain() {
        startGame();
      },
      onOutcome(outcome) {
        if (outcome === 'win') {
          toast(`${defenders.length} 间宿舍的床全被你拆了！`, 'success', 3000);
        } else if (state.hunter.lives <= 0) {
          toast('猎梦者被打散了……下次先绕开炮台再破门', 'error', 3000);
        } else {
          toast('天亮了，还有床没拆掉', 'error', 3000);
        }
      },
    });
  }

  function startGame() {
    if (destroyed || !rootEl) return;
    if (stage) { stage.destroy(); stage = null; }
    normalize();
    if (playMode === 'hunt') {
      startHunt(defendersFor(hHd, hAi));
      return;
    }
    const players = playersFor(playMode, humans, aiCount);
    startRooms(players, playMode === 'coop');
  }

  return {
    html: `<div class="games-page tp-page" id="tp-local-root"><div class="games-page game-shell-loading card">${icon('refresh')}<span>正在准备宿舍…</span></div></div>`,
    mount(page) {
      rootEl = page.querySelector('#tp-local-root') || page;
      showSetup();
    },
    destroy() {
      destroyed = true;
      if (stage) { stage.destroy(); stage = null; }
      rootEl = null;
    },
  };
}
