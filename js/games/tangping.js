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
import {
  newState as newSingleState,
  updateTangping as updateSingleTangping,
  applyTangpingAction as applySingleTangpingAction,
  runTangpingCoopAi,
  SLEEPER_COLORS,
  COOP_BEDS_MAX,
  TOTAL_NIGHTS,
} from './tangping-engine.js';
import { tangpingLayoutHtml, mountTangpingStage } from './tangping-stage.js';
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
    title: '合作 · 一房多床',
    desc: '同一间宿舍里摆几张床，一人一张、各自金币互不共用；房门和炮台位是大家共用的，猎梦一只，谁有钱谁铺塔，床被拆的人出局，其余人接着守。',
    sub: '合作 · 一房多床',
    label: '这一局几个真人玩',
    tag: '合作',
  },
  hunt: {
    title: '猎梦 · 你来拆床',
    desc: `反过来玩：你操控那个来拆床的猎梦者，守方是自动布防的 AI 宿舍（也可以留真人同屏守床）。破门、啃床、用梦力升级，${TOTAL_NIGHTS} 个夜晚内拆光所有床就算赢。`,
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

function coopRulesHtml(crew, beds) {
  return `<ul class="rules-list">
    <li><b>合作 · 一房多床：</b>这间宿舍摆了 ${beds} 张床，${crew} 位室友一人一张（空床可以先空着）。每人都有自己的金币，点哪张床就用那张床的钱包，互不串钱。</li>
    <li><b>共用防线：</b>房门、建造位上的炮台和减速塔是整间房共用的，谁都能建、谁都能升级，花的是「当前操作床位」的钱。点床上的蓝框或下方名字条可以切换正在操作的床。</li>
    <li><b>床各升各的：</b>每张床单独升级（每级产币更快、血量更厚），床被拆掉就等于那个人出局，其他人继续守。</li>
    <li><b>只有一只猎梦：</b>它先啃房门，门破了就一张床一张床地啃，轮次没有上限，只有把它血打空才算赢；所有床都被拆才失败。</li>
    <li><b>AI 室友：</b>AI 各花各的金币自动建塔、升床、补门，不会动你的钱。</li>
  </ul>`;
}

export function render() {
  // 线下/人机合一是同一个设置页：真人数量与 AI 室友数量都在这一页自由搭配，
  // 所以默认不预设「只玩真人」或「只玩 AI」，而是 1 位真人 + 1 位 AI 室友，一键就能开。
  let playMode = 'versus';
  let humans = 1;
  let aiCount = 1;
  let hHd = 0;   // 猎梦模式：同屏真人守床数
  let hAi = 2;   // 猎梦模式：AI 宿舍数
  let beds = 3;  // 合作模式：这一间房里摆几张床（2~4）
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
    // 合作 · 一房多床：床位可选，人不满就先空着（不用再强制补 AI）
    beds = clamp(beds, 2, COOP_BEDS_MAX);
    if (playMode === 'coop') {
      // 人多过床位时把床位补到够用（最多 4 张），不悄悄砍掉真人
      const seats = humans + aiCount;
      if (seats > beds) beds = Math.min(COOP_BEDS_MAX, seats);
      if (humans > beds) humans = beds;
      if (humans + aiCount > beds) aiCount = Math.max(0, beds - humans);
    }
    hHd = clamp(hHd, 0, HUMAN_MAX);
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
        : (n > MAX_ROOMS - 1 || humans + n > MAX_ROOMS || (playMode === 'coop' && humans + n > beds) ? ' is-off' : '');
      aiBtns.push(`<button class="tp-count-btn${active}${dis}" data-ai="${n}" type="button">
        <b>${n}</b><span>AI</span>
      </button>`);
    }
    const bedBtns = [];
    for (let n = 2; n <= COOP_BEDS_MAX; n++) {
      const active = n === beds ? ' active' : '';
      const dis = n < humans + aiCount ? ' is-off' : '';
      bedBtns.push(`<button class="tp-count-btn${active}${dis}" data-beds="${n}" type="button">
        <b>${n}</b><span>张床</span>
      </button>`);
    }
    const defenders = hunt ? defendersFor(hHd, hAi) : [];
    const preview = hunt
      ? [
        `<span class="tp-preview-chip tp-chip-hunter"><i style="background:#a78bfa"></i>你 · 猎梦者<em>操控</em></span>`,
        ...defenders.map((p, i) => `<span class="tp-preview-chip"><i style="background:${p.color}"></i>${escapeHtml(p.name)}${p.ai ? '<em>AI</em>' : ''}<em class="tp-chip-room">${i + 1} 号房</em></span>`),
      ].join('')
      : (() => {
        const list = playersFor(playMode === 'coop' ? 'coop' : 'versus', humans, aiCount);
        const chips = list.map((p, i) => `<span class="tp-preview-chip"><i style="background:${p.color}"></i>${escapeHtml(p.name)}${p.ai ? '<em>AI</em>' : ''}${playMode === 'coop' ? `<em class="tp-chip-bed">${i + 1} 号床</em>` : `<em class="tp-chip-room">${i + 1} 号房</em>`}</span>`);
        if (playMode === 'coop') {
          for (let i = list.length; i < beds; i++) {
            chips.push(`<span class="tp-preview-chip tp-chip-empty"><i style="background:#475569"></i>空床<em class="tp-chip-bed">${i + 1} 号床</em></span>`);
          }
        }
        return chips.join('');
      })();
    const coop = playMode === 'coop';
    const tips = hunt
      ? [
        `这一局你是猎梦者：${huntRooms()} 间宿舍（真人守床 ${hHd} 位${hAi ? ` + AI ${hAi} 间` : ''}），限时 ${TOTAL_NIGHTS * HUNT.nightSeconds} 秒拆光所有床。`,
        `你有 ${HUNT.lives} 条命、${HUNT.maxHp} 点梦体：被打散一次扣一条命，5 秒后带着 62% 血重新凝回来。`,
        hHd > 0 ? '同屏非对称：真人守床可以点右侧面板建塔、升门、升床，你负责绕火力、破门、啃床。' : '单人反向塔防：AI 宿舍会自己建塔升门，别硬冲四座炮台中间。',
        '开着键盘 WASD 走位会顺手很多，点击地图也能走；贴到门/床旁边就会自动开拆。',
      ]
      : coop
        ? [
          `一房 ${beds} 张床、${totalSeat()} 位室友${beds > totalSeat() ? `（还有 ${beds - totalSeat()} 张空床，可以空着开局）` : ''}：每人开局 ${96} 金币，各自花在自己那张床的建造和升级上。`,
          '金币不再共享：谁想建塔就切到自己的床，AI 也只花自己的钱，不会动你的钱包。',
          '房门、炮台位是共用的；猎梦先啃门，门破了就一张床一张床地拆，被拆的人出局、其他人接着守。',
        ]
        : (humans === 1 && aiCount === 0
          ? [
            '单人挑战：你一个人守一间宿舍房，开局 106 金币，先把两座炮台铺在门内侧的建造位（门外走廊不能建塔）。',
            '单人局没有队友帮忙，金币优先给炮台，床升到 2 级再考虑补减速塔。',
            '塔建错了可以点它再选「拆卸」，返还 60% 投入的金币，换个位置重摆。',
            '全场只有一只猎梦，轮次无尽：把它血量打空才算通关，中途它掉到 18% 会回去回血。',
          ]
          : [
            `每人一间房：真人 ${humans} 位${aiCount ? ` + ${aiCount} 位 AI 室友` : ''}，各自的金币、炮台、房门和床互不共用。`,
            '全场只有一只猎梦，它一间房一间房地砸；谁的床被拆谁就出局，剩下的人接着守。',
            '点一下自己那一列的空位就能建造，点「X号房」可切换正在看的房间。',
          ]);
    tips.push(`难度「${difficultyLabel(difficulty)}」：${DIFFICULTIES[difficulty].desc}`);
    const headTag = hunt ? '猎梦者视角' : (coop ? `${beds} 张床` : '各守一间房');
    const startLabel = hunt ? '放出猎梦者' : (coop ? '一起躺平' : '开始守夜');
    return `<div class="games-page tp-page">
      ${gamesTop(`躺平发育 · ${txt.tag}`, `${txt.tag} · ${hunt ? `${huntRooms()} 间宿舍` : (coop ? `${totalSeat()} 人 / ${beds} 张床` : headTag)}`, '可玩')}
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
              <b>🤝 合作（一房多床）</b><span>每人一张床 · 各自金币一起守</span>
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
        <div class="tp-setup-count">
          <span class="tp-setup-label">${hunt ? '同屏真人守床' : txt.label}</span>
          <div class="tp-count-row">${humanBtns.join('')}</div>
        </div>
        <div class="tp-setup-count">
          <span class="tp-setup-label">${hunt ? 'AI 宿舍' : 'AI 室友'}</span>
          <div class="tp-count-row">${aiBtns.join('')}</div>
        </div>
        ${coop ? `<div class="tp-setup-count tp-setup-beds">
          <span class="tp-setup-label">每房床数</span>
          <div class="tp-count-row">${bedBtns.join('')}</div>
        </div>` : ''}
        <div class="tp-setup-preview">${preview}</div>
        <div class="tp-setup-actions">
          <button class="btn btn-primary" id="tp-start" type="button">${icon('play')}<span>${startLabel}</span></button>
          <button class="btn btn-ghost" id="tp-back" type="button">${icon('next')}<span>返回模式选择</span></button>
        </div>
        <ul class="tp-setup-tips">${tips.map((t) => `<li>${t}</li>`).join('')}</ul>
      </section>
    </div>`;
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
        if (btn.classList.contains('is-off')) return;
        if (playMode === 'hunt') {
          hHd = clamp(btn.dataset.humans, 0, HUMAN_MAX);
          if (hHd + hAi < 1) hAi = 1;
          if (hHd + hAi > MAX_ROOMS) hAi = MAX_ROOMS - hHd;
        } else {
          humans = clamp(btn.dataset.humans, 1, HUMAN_MAX);
          if (humans + aiCount > MAX_ROOMS) aiCount = MAX_ROOMS - humans;
          if (playMode === 'coop' && humans + aiCount > beds) aiCount = Math.max(0, beds - humans);
        }
        rootEl.innerHTML = setupHtml();
        bindSetup();
      });
    });
    rootEl.querySelectorAll('[data-ai]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.classList.contains('is-off')) return;
        if (playMode === 'hunt') {
          hAi = clamp(btn.dataset.ai, 0, MAX_ROOMS);
          if (hHd + hAi < 1) hAi = 1;
          if (hHd + hAi > MAX_ROOMS) hHd = clamp(MAX_ROOMS - hAi, 0, HUMAN_MAX);
        } else {
          aiCount = clamp(btn.dataset.ai, 0, MAX_ROOMS - 1);
          if (humans + aiCount > MAX_ROOMS) humans = clamp(MAX_ROOMS - aiCount, 1, HUMAN_MAX);
          if (playMode === 'coop' && humans + aiCount > beds) aiCount = Math.max(0, beds - humans);
        }
        rootEl.innerHTML = setupHtml();
        bindSetup();
      });
    });
    rootEl.querySelectorAll('[data-beds]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.classList.contains('is-off')) return;
        beds = clamp(btn.dataset.beds, 2, COOP_BEDS_MAX);
        rootEl.innerHTML = setupHtml();
        bindSetup();
      });
    });
    rootEl.querySelectorAll('[data-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        difficulty = btn.dataset.diff;
        rootEl.innerHTML = setupHtml();
        bindSetup();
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

  // 合作（一房多床）：单房舞台，每人一张床、各自金币
  function startCoop(players) {
    const crew = players.length;
    const bedCount = Math.max(crew, beds);
    state = newSingleState({ coop: true, bedMode: true, bedCount, sleepers: players, difficulty });
    const emptyBeds = bedCount - crew;
    rootEl.innerHTML = `<div class="games-page tp-page">
      ${gamesTop('躺平发育 · 合作一房多床', `合作 · ${crew} 人 / ${bedCount} 张床 · ${difficultyLabel(difficulty)}`, '可玩')}
      ${tangpingLayoutHtml({
        note: `一房 ${bedCount} 张床${emptyBeds ? `（${emptyBeds} 张空着）` : ''}，每人自己的金币：切到哪张床就花哪张床的钱。房门和炮台位共用，所有床都被拆才算输。`,
        hudExtraHtml: `<div class="tp-hud-item"><span>床位</span><b id="tp-bedcount">${crew} / ${bedCount}</b></div>`,
        rulesHtmlText: coopRulesHtml(crew, bedCount),
        tips: [
          `每个人开局 ${96} 金币，各花各的：AI 只花自己的钱，不会动你的钱包。`,
          '点床上的蓝框或下方名字条切换「当前操作的床」，金币、产币、床位血量都跟着这张床走。',
          '房门和炮台位共用，钱不够可以等人先铺；床被拆掉只是那个人出局，其他人继续守。',
        ],
      })}
    </div>`;
    changeConfigButton('换“玩法/人数/床数”');
    stage = mountTangpingStage({
      root: rootEl,
      state,
      showPause: true,
      showRestart: true,
      onStep(dt) {
        updateSingleTangping(state, dt);
        runTangpingCoopAi(state);
      },
      onAction(action) {
        return applySingleTangpingAction(state, action);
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
          toast('猎梦被打死了，宿舍守住了！', 'success', 3000);
        } else {
          toast('所有床都被拆了……下次各自先把炮台铺起来', 'error', 3000);
        }
      },
    });
  }

  // 竞争：一人一间房（含 AI 室友各自守房）
  function startVersus(players) {
    const solo = players.length === 1;
    const mode = aiCount > 0 && humans === 1 ? 'bots' : 'local';
    state = newState({ players, mode, difficulty });
    const note = solo
      ? '单人挑战：这是你唯一的一间房，点方格建造位建造，金币只属于你，床被拆就结束。'
      : `真人和 AI 各守一间房（共 ${players.length} 间）：全场只有一只猎梦轮流砸房，点自己那一列的空位建造，金币各房独立。`;
    rootEl.innerHTML = `<div class="games-page tp-page">
      ${gamesTop('躺平发育 · 竞争分房', `竞争 · ${players.length} 间房 · ${difficultyLabel(difficulty)}`, '可玩')}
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
          toast('猎梦被打死了，全宿舍安全！', 'success', 3000);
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
    if (playMode === 'coop') startCoop(players);
    else startVersus(players);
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
