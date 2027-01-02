// 三国杀 · 回合流程（判定 → 摸牌 → 出牌 → 弃牌）
//
// 线下同屏传阅：每一步都先出「交给谁」的遮挡页，再展示该玩家自己的手牌，
// 避免一桌人同时看到手牌。牌堆、距离、延时锦囊判定全部本地计算，
// 技能按标准包原文提示但不自动结算（需要玩家自己口算，界面会列出当前武将技能）。

import { icon, escapeHtml, openModal, closeModal, toast } from '../ui.js';
import {
  buildDeck, shuffle, cardDef, effectiveDistance, attackRange, resolveDelay, isRed,
} from './sanguosha-engine.js';

const PHASES = [
  { id: 'judge', label: '判定' },
  { id: 'draw', label: '摸牌' },
  { id: 'play', label: '出牌' },
  { id: 'discard', label: '弃牌' },
];

function cardFaceHtml(card, opts = {}) {
  const red = card.red ? ' is-red' : '';
  const sel = opts.sel ? ' is-sel' : '';
  const disabled = opts.disabled ? ' is-off' : '';
  const tag = opts.tag ? `<span class="sgs-card-tag">${escapeHtml(opts.tag)}</span>` : '';
  return `<button type="button" class="sgs-card${red}${sel}${disabled}" data-uid="${card.uid}"${opts.disabled ? ' disabled' : ''}>
    <span class="sgs-card-corner"><b>${escapeHtml(card.rank)}</b><i>${card.glyph}</i></span>
    <span class="sgs-card-name">${escapeHtml(card.name)}</span>
    ${tag}
  </button>`;
}

function hpDots(hp, max) {
  let out = '';
  for (let i = 0; i < max; i++) out += `<i class="sgs-hp-dot${i < hp ? ' is-on' : ''}"></i>`;
  return out;
}

/**
 * 打开三国杀回合流程。
 * @param {Array} players 发牌得到的玩家 [{index, seat, name, role, general}]
 * @param {{ generalOf?: (id:string)=>any, onRestart?: ()=>void, mode?: string }} options
 */
export function openSanguoshaFlow(players, options = {}) {
  if (!players || players.length < 3) return;
  const overlay = openModal('', { className: 'modal-md sgs-modal' });
  if (!overlay) return;
  const modalEl = overlay.querySelector('.modal');
  const generalOf = typeof options.generalOf === 'function' ? options.generalOf : () => null;

  const seatOrder = players.slice().sort((a, b) => a.seat - b.seat).map((p) => p.index);
  const state = {
    deck: buildDeck(),
    discard: [],
    log: [],
    round: 1,
    turnIdx: 0,
    seatOrder,
    played: [],
    phase: '',
    ask: null,
    sel: '',
    selTarget: null,
    closed: false,
    over: null,
    pending: null,
  };

  // ---------------- 玩家初始化 ----------------
  const gplayers = players.map((p) => {
    const g = generalOf(p.general) || null;
    const isLord = p.role && p.role.id === 'lord';
    const base = g ? g.hp : 4;
    const maxHp = base + (isLord ? 1 : 0);
    return {
      index: p.index,
      seat: p.seat,
      name: p.name,
      role: p.role,
      general: g,
      maxHp,
      hp: maxHp,
      hand: [],
      equip: { weapon: null, armor: null, horseAtk: null, horseDef: null },
      judge: [],
      alive: true,
    };
  });
  const byIndex = (idx) => gplayers.find((p) => p.index === idx);
  const alive = () => gplayers.filter((p) => p.alive).sort((a, b) => a.seat - b.seat);
  const isMelee = options.mode === 'melee' || (gplayers[0] && gplayers[0].role && gplayers[0].role.id === 'melee');

  function log(text) {
    state.log.push(text);
    if (state.log.length > 40) state.log.shift();
  }

  function takeCard() {
    if (!state.deck.length) {
      if (!state.discard.length) return null;
      state.deck = shuffle(state.discard);
      state.discard = [];
      log('牌堆用尽，弃牌堆重新洗入牌堆。');
    }
    return state.deck.pop();
  }

  function drawCards(player, n) {
    const got = [];
    for (let i = 0; i < n; i++) {
      const c = takeCard();
      if (!c) break;
      player.hand.push(c);
      got.push(c);
    }
    return got;
  }

  function discardCards(cards) {
    cards.forEach((c) => state.discard.push(c));
  }

  function removeFromHand(player, card) {
    const i = player.hand.findIndex((c) => c.uid === card.uid);
    if (i >= 0) player.hand.splice(i, 1);
    return i >= 0;
  }

  // ---------------- 交互原语 ----------------
  function render() {
    if (state.closed || !modalEl) return;
    modalEl.innerHTML = viewHtml();
    bind();
  }

  function resolveAsk(value) {
    const ask = state.ask;
    state.ask = null;
    state.sel = '';
    state.selTarget = null;
    if (ask && ask.resolve) ask.resolve(value);
  }

  function ask(spec) {
    return new Promise((res) => {
      state.ask = Object.assign({}, spec, { resolve: res });
      render();
    });
  }

  function notice({ title, body, cards = [], cta = '继续', extra = '' }) {
    return ask({ kind: 'notice', title, body, cards, cta, extra });
  }

  function cover(player, title, body, cta = '我是' + player.name + '，继续') {
    return ask({ kind: 'cover', player, title, body, cta });
  }

  // ---------------- 受伤 / 濒死 / 死亡 ----------------
  async function damage(source, target, amount, kind = '') {
    if (!target.alive) return;
    let dmg = amount;
    const armor = target.equip.armor;
    if (armor && armor.name === '白银狮子' && dmg > 1) dmg -= 1;
    target.hp -= dmg;
    log(`${target.name} 受到 ${dmg} 点${kind ? kind : ''}伤害（${target.hp} / ${target.maxHp}）`);
    render();
    if (target.hp <= 0) await dying(target, source);
  }

  async function heal(player, n = 1) {
    if (player.hp >= player.maxHp) return;
    player.hp = Math.min(player.maxHp, player.hp + n);
    log(`${player.name} 回复 ${n} 点体力（${player.hp} / ${player.maxHp}）`);
  }

  async function dying(target, source) {
    const order = alive();
    const start = order.findIndex((p) => p.index === target.index);
    const queue = start >= 0 ? order.slice(start).concat(order.slice(0, start)) : order;
    for (const helper of queue) {
      while (target.hp <= 0) {
        const peaches = helper.hand.filter((c) => c.name === '桃');
        if (!peaches.length) break;
        const picked = await askResponse(helper, '桃', `${target.name} 濒死（${target.hp} / ${target.maxHp}），是否使用【桃】救援？`, { canDecline: helper.index !== target.index });
        if (!picked) break;
        removeFromHand(helper, picked);
        discardCards([picked]);
        target.hp += 1;
        log(`${helper.name} 使用【桃】救援 ${target.name}（${target.hp} / ${target.maxHp}）`);
        render();
      }
      if (target.hp > 0) break;
    }
    if (target.hp > 0) return;
    target.alive = false;
    log(`💀 ${target.name} 阵亡${source && source.index !== target.index ? `（${source.name} 击杀）` : ''}，手牌与装备全部弃置`);
    discardCards(target.hand.concat(Object.values(target.equip).filter(Boolean), target.judge));
    target.hand = [];
    target.equip = { weapon: null, armor: null, horseAtk: null, horseDef: null };
    target.judge = [];
    checkWin();
    render();
  }

  function checkWin() {
    const list = alive();
    if (!list.length) { state.over = { title: '全灭', text: '场上已无人存活。' }; return; }
    if (isMelee) {
      if (list.length === 1) state.over = { title: `${list[0].name} 获胜`, text: '乱斗模式：最后存活者获胜。' };
      return;
    }
    const lord = gplayers.find((p) => p.role && p.role.id === 'lord');
    const rebels = list.filter((p) => p.role && p.role.id === 'rebel');
    const renegades = list.filter((p) => p.role && p.role.id === 'renegade');
    if (!lord.alive) {
      if (!rebels.length && renegades.length === 1 && list.length === 1) {
        state.over = { title: '内奸获胜', text: '主公阵亡，且场上只剩内奸一人。' };
      } else {
        state.over = { title: '反贼获胜', text: '主公阵亡，反贼达成胜利条件。' };
      }
      return;
    }
    if (!rebels.length && !renegades.length) {
      state.over = { title: '主公方获胜', text: '反贼与内奸全部出局，主公与忠臣获胜。' };
      return;
    }
    if (list.length === 1 && renegades.length === 1) {
      state.over = { title: '内奸获胜', text: '其他角色全部出局，内奸最终单挑成功。' };
    }
  }

  // ---------------- 响应 ----------------
  async function askResponse(player, need, reason, opts = {}) {
    const candidates = player.hand.filter((c) => c.name === need);
    if (!candidates.length) return null;
    await cover(player, `请把设备交给 ${player.name}`, reason);
    const picked = await ask({
      kind: 'response',
      player,
      need,
      prompt: reason,
      canDecline: opts.canDecline !== false,
    });
    return picked || null;
  }

  // ---------------- 出牌结算 ----------------
  async function shaAgainst(source, target, card) {
    const armor = target.equip.armor;
    const pierce = source.equip.weapon && source.equip.weapon.name === '青釭剑';
    if (armor && armor.name === '仁王盾' && !pierce && !isRed(card)) {
      log(`${target.name} 的【仁王盾】：黑色【杀】无效。`);
      await notice({ title: '仁王盾', body: `${target.name} 装备【仁王盾】，这张黑色【杀】对其无效。` });
      return;
    }
    if (armor && armor.name === '八卦阵' && !pierce) {
      const judged = takeCard();
      if (judged) {
        state.discard.push(judged);
        log(`${target.name} 【八卦阵】判定：${judged.rank}${judged.glyph}`);
        await notice({
          title: '八卦阵判定',
          body: `${target.name} 装备【八卦阵】。判定牌：${judged.rank}${judged.glyph} —— ${judged.red ? '红色，视为打出【闪】' : '黑色，判定失败'}。`,
          cards: [judged],
        });
        if (judged.red) return;
      }
    }
    const dodge = await askResponse(target, '闪', `${source.name} 对你使用【杀】，是否打出【闪】？`);
    if (dodge) {
      removeFromHand(target, dodge);
      discardCards([dodge]);
      log(`${target.name} 打出【闪】，抵消了【杀】。`);
      return;
    }
    await damage(source, target, 1);
  }

  async function useCard(player, card, targetIndex) {
    const def = cardDef(card.name);
    const target = targetIndex != null ? byIndex(targetIndex) : null;
    removeFromHand(player, card);
    log(`${player.name} 使用【${card.name}】${target ? `→ ${target.name}` : ''}`);

    if (card.type === 'equip') {
      const key = card.sub;
      const old = player.equip[key];
      if (old) discardCards([old]);
      player.equip[key] = card;
      log(`${player.name} 装备【${card.name}】`);
      render();
      return;
    }
    discardCards([card]);

    switch (card.name) {
      case '杀': {
        state.played.push(card);
        await shaAgainst(player, target, card);
        break;
      }
      case '桃':
        await heal(player, 1);
        break;
      case '无中生有': {
        const got = drawCards(player, 2);
        await notice({ title: '无中生有', body: `${player.name} 摸两张牌。`, cards: got });
        break;
      }
      case '桃园结义': {
        for (const p of alive()) await heal(p, 1);
        await notice({ title: '桃园结义', body: '所有存活角色各回复 1 点体力。' });
        break;
      }
      case '五谷丰登': {
        for (const p of alive()) drawCards(p, 1);
        await notice({ title: '五谷丰登', body: `所有存活角色（${alive().length} 人）各摸一张牌。` });
        break;
      }
      case '决斗': {
        let attacker = player;
        let defender = target;
        let turnIsSource = false;
        log(`【决斗】${player.name} vs ${target.name}`);
        while (true) {
          const responder = turnIsSource ? attacker : defender;
          const foe = turnIsSource ? defender : attacker;
          const need = await askResponse(responder, '杀', `【决斗】：请打出一张【杀】，否则受到 ${foe.name} 造成的 1 点伤害。`);
          if (!need) {
            await damage(foe, responder, 1);
            break;
          }
          removeFromHand(responder, need);
          discardCards([need]);
          log(`${responder.name} 打出【杀】`);
          turnIsSource = !turnIsSource;
        }
        break;
      }
      case '过河拆桥': {
        const picked = await pickTargetCard(target, '选择要弃置的一张牌');
        if (picked) {
          discardOne(target, picked);
          log(`${player.name} 弃置了 ${target.name} 的【${picked.name}】`);
        }
        break;
      }
      case '顺手牵羊': {
        const picked = await pickTargetCard(target, '选择要获得的一张牌');
        if (picked) {
          takeOne(target, picked, player);
          log(`${player.name} 获得 ${target.name} 的一张【${picked.name}】`);
        }
        break;
      }
      case '南蛮入侵': {
        for (const p of alive()) {
          if (p.index === player.index) continue;
          const a = await askResponse(p, '杀', `${player.name} 使用【南蛮入侵】，请打出一张【杀】，否则受到 1 点伤害。`);
          if (a) { removeFromHand(p, a); discardCards([a]); log(`${p.name} 打出【杀】`); }
          else await damage(player, p, 1, '南蛮');
          if (state.over) return;
        }
        break;
      }
      case '万箭齐发': {
        for (const p of alive()) {
          if (p.index === player.index) continue;
          const a = await askResponse(p, '闪', `${player.name} 使用【万箭齐发】，请打出一张【闪】，否则受到 1 点伤害。`);
          if (a) { removeFromHand(p, a); discardCards([a]); log(`${p.name} 打出【闪】`); }
          else await damage(player, p, 1, '万箭');
          if (state.over) return;
        }
        break;
      }
      case '乐不思蜀':
      case '兵粮寸断':
      case '闪电': {
        target.judge.push(card);
        log(`【${card.name}】置于 ${target.name} 的判定区`);
        await notice({ title: card.name, body: `【${card.name}】已置于 ${target.name} 的判定区，其回合判定阶段处理。` });
        break;
      }
      default:
        break;
    }
    render();
  }

  function zoneCards(player) {
    const zones = [];
    player.hand.forEach((c) => zones.push({ zone: 'hand', card: c }));
    Object.entries(player.equip).forEach(([k, c]) => { if (c) zones.push({ zone: k, card: c }); });
    player.judge.forEach((c) => zones.push({ zone: 'judge', card: c }));
    return zones;
  }

  function pickTargetCard(target, prompt) {
    return ask({ kind: 'pick-target-card', player: target, prompt, zones: zoneCards(target) });
  }

  function discardOne(target, picked) {
    if (picked.zone === 'hand') removeFromHand(target, picked.card);
    else if (picked.zone === 'judge') target.judge = target.judge.filter((c) => c.uid !== picked.card.uid);
    else target.equip[picked.zone] = null;
    discardCards([picked.card]);
  }

  function takeOne(target, picked, to) {
    if (picked.zone === 'hand') removeFromHand(target, picked.card);
    else if (picked.zone === 'judge') target.judge = target.judge.filter((c) => c.uid !== picked.card.uid);
    else target.equip[picked.zone] = null;
    to.hand.push(picked.card);
  }

  // ---------------- 回合流程 ----------------
  function canUseSha(player) {
    const unlimited = player.equip.weapon && player.equip.weapon.name === '诸葛连弩';
    return unlimited || state.played.length === 0;
  }

  function shaTargets(player) {
    const range = attackRange(player);
    return alive().filter((p) => {
      if (p.index === player.index) return false;
      return effectiveDistance(gplayers, player, p) <= range;
    });
  }

  function trickTargets(player, card) {
    const kind = (cardDef(card.name) || {}).target || '';
    if (kind === 'self') return [player];
    if (kind === 'all' || kind === 'all-others') return null;
    let list = alive().filter((p) => p.index !== player.index);
    if (card.name === '顺手牵羊') list = list.filter((p) => effectiveDistance(gplayers, player, p) <= 1);
    if (card.name === '兵粮寸断') list = list.filter((p) => effectiveDistance(gplayers, player, p) <= 1);
    return list;
  }

  async function judgePhase(player) {
    state.phase = 'judge';
    render();
    if (!player.judge.length) return { skipDraw: false, skipPlay: false };
    let skipDraw = false;
    let skipPlay = false;
    for (const delay of player.judge.slice()) {
      const judged = takeCard();
      if (!judged) break;
      const r = resolveDelay(delay, judged);
      player.judge = player.judge.filter((c) => c.uid !== delay.uid);
      state.discard.push(judged);
      log(`【${delay.name}】判定：${judged.rank}${judged.glyph}`);
      if (delay.name === '闪电') {
        if (r.thunder) {
          state.discard.push(delay);
          await notice({
            title: '闪电命中',
            body: `判定牌 ${judged.rank}${judged.glyph} 是 ♠2-9，${player.name} 受到 3 点雷电伤害！`,
            cards: [judged],
          });
          await damage(null, player, 3, '雷电');
          if (state.over) return { skipDraw, skipPlay };
        } else {
          // 交给下一位存活角色的判定区
          const order = alive();
          const i = order.findIndex((p) => p.index === player.index);
          const next = order[(i + 1) % order.length];
          next.judge.push(delay);
          log(`闪电移动到 ${next.name} 的判定区`);
          await notice({
            title: '闪电未命中',
            body: `判定牌 ${judged.rank}${judged.glyph}，【闪电】移动到 ${next.name} 的判定区。`,
            cards: [judged],
          });
        }
        continue;
      }
      state.discard.push(delay);
      if (r.skip === 'play') skipPlay = true;
      if (r.skip === 'draw') skipDraw = true;
      await notice({
        title: `【${delay.name}】判定`,
        body: `判定牌 ${judged.rank}${judged.glyph}：${r.cleared ? '生效条件不满足，延时锦囊失效' : (r.skip === 'play' ? '跳过出牌阶段' : '跳过摸牌阶段')}。`,
        cards: [judged],
      });
      if (state.over) return { skipDraw, skipPlay };
    }
    return { skipDraw, skipPlay };
  }

  async function drawPhase(player, skip) {
    state.phase = 'draw';
    render();
    if (skip) {
      await notice({ title: '摸牌阶段', body: `${player.name} 被【兵粮寸断】影响，本回合跳过摸牌。` });
      return;
    }
    const got = drawCards(player, 2);
    log(`${player.name} 摸 ${got.length} 张牌`);
    await notice({ title: '摸牌阶段', body: `${player.name} 摸 ${got.length} 张牌，当前手牌 ${player.hand.length} 张。`, cards: got });
  }

  async function playPhase(player, skip) {
    state.phase = 'play';
    render();
    if (skip) {
      await notice({ title: '出牌阶段', body: `${player.name} 被【乐不思蜀】影响，本回合跳过出牌阶段。` });
      return;
    }
    while (!state.over) {
      const action = await ask({ kind: 'play', player });
      if (!action) break;
      if (action.end) break;
      if (action.card.name === '杀' && !canUseSha(player)) {
        toast('本回合已经出过【杀】了（装备【诸葛连弩】才能连续出）', 'error', 2200);
        continue;
      }
      await useCard(player, action.card, action.target);
      render();
    }
  }

  async function discardPhase(player) {
    state.phase = 'discard';
    render();
    const need = player.hand.length - Math.max(0, player.hp);
    if (need <= 0) return;
    state.discardSel = [];
    const picked = await ask({ kind: 'discard', player, need });
    if (!picked || !picked.length) return;
    picked.forEach((c) => removeFromHand(player, c));
    discardCards(picked);
    log(`${player.name} 弃置 ${picked.length} 张牌（${picked.map((c) => c.name).join('、')}）`);
    await notice({ title: '弃牌阶段', body: `${player.name} 弃置 ${picked.length} 张牌，手牌剩 ${player.hand.length} 张。` });
  }

  async function runTurn(player) {
    state.phase = 'start';
    state.played = [];
    await cover(player, `第 ${state.round} 轮 · 轮到 ${player.name}`, '请把设备交给该玩家，回合开始后先进入判定阶段。');
    render();
    const judge = await judgePhase(player);
    if (state.over) return;
    await drawPhase(player, judge.skipDraw);
    if (state.over) return;
    await playPhase(player, judge.skipPlay);
    if (state.over) return;
    await discardPhase(player);
  }

  function nextPlayer() {
    const order = alive();
    if (!order.length) return null;
    const cur = gplayers[state.turnIdx];
    const i = order.findIndex((p) => p.index === cur.index);
    if (i < 0) {
      const after = order.find((p) => p.seat > cur.seat);
      return after || order[0];
    }
    if (i === order.length - 1) state.round += 1;
    return order[(i + 1) % order.length];
  }

  async function runGame() {
    let player = gplayers.find((p) => p.role && p.role.id === 'lord') || alive()[0];
    while (!state.over && !state.closed) {
      state.turnIdx = player.index;
      await runTurn(player);
      if (state.over || state.closed) break;
      player = nextPlayer();
      if (!player) break;
    }
    render();
  }

  // ---------------- 视图 ----------------
  function phaseBar() {
    return `<div class="sgs-phase-bar">${PHASES.map((p) => `<span class="sgs-phase${state.phase === p.id ? ' is-now' : ''}">${p.label}</span>`).join('<i class="sgs-phase-arrow"></i>')}</div>`;
  }

  function seatStrip() {
    return `<div class="sgs-seats">${gplayers.map((p) => {
      const now = state.turnIdx === p.index && !state.over;
      const roleTxt = p.role && p.role.name ? p.role.name : '乱斗';
      const roleCls = p.role && p.role.tone ? p.role.tone : 'melee';
      const equips = Object.values(p.equip).filter(Boolean).map((c) => `<span class="sgs-eq">${escapeHtml(c.name)}</span>`).join('');
      const judge = p.judge.map((c) => `<span class="sgs-jd">${escapeHtml(c.name)}</span>`).join('');
      return `<div class="sgs-seat${p.alive ? '' : ' is-dead'}${now ? ' is-now' : ''}">
        <div class="sgs-seat-top">
          <span class="sgs-seat-no">${p.seat}</span>
          <b>${escapeHtml(p.name)}</b>
          <span class="sgs-seat-role tone-${roleCls}">${escapeHtml(roleTxt)}</span>
        </div>
        <div class="sgs-seat-hp">${hpDots(Math.max(0, p.hp), p.maxHp)}<em>${Math.max(0, p.hp)}/${p.maxHp}</em></div>
        <div class="sgs-seat-meta">手牌 ${p.hand.length}${p.general ? ` · ${escapeHtml(p.general.name)}` : ''}${p.alive ? '' : ' · 已阵亡'}</div>
        ${equips ? `<div class="sgs-seat-eq">${equips}</div>` : ''}
        ${judge ? `<div class="sgs-seat-jd">${judge}</div>` : ''}
      </div>`;
    }).join('')}</div>`;
  }

  function handHtml(player, opts = {}) {
    if (!player.hand.length) return '<p class="sgs-hand-empty">手里没有牌。</p>';
    return `<div class="sgs-hand">${player.hand.map((c) => cardFaceHtml(c, {
      sel: state.sel === c.uid,
      disabled: opts.disabledUids && !opts.disabledUids.has(c.uid),
      tag: opts.tagOf ? opts.tagOf(c) : '',
    })).join('')}</div>`;
  }

  function head(title, sub) {
    return `<div class="modal-head sgs-head">
      <div class="sgs-head-main">
        <span class="eyebrow">${escapeHtml(sub || `第 ${state.round} 轮`)}</span>
        <h3>${title}</h3>
      </div>
      <button class="icon-btn" id="sgs-quit" aria-label="关闭">${icon('close')}</button>
    </div>`;
  }

  function logHtml() {
    if (!state.log.length) return '';
    return `<ul class="sgs-log">${state.log.slice(-5).reverse().map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>`;
  }

  function shell(title, sub, body) {
    return `${head(title, sub)}
      <div class="modal-body sgs-body">
        ${phaseBar()}
        ${body}
        ${seatStrip()}
        ${logHtml()}
      </div>`;
  }

  function viewHtml() {
    const a = state.ask;
    if (state.over) {
      return shell(`${icon('trophy')} ${escapeHtml(state.over.title)}`, 'GAME OVER', `
        <div class="sgs-over">
          <p>${escapeHtml(state.over.text)}</p>
          <div class="sgs-over-actions">
            <button type="button" class="btn btn-primary" id="sgs-restart">${icon('refresh')}<span>重新发牌再来一局</span></button>
            <button type="button" class="btn btn-ghost" id="sgs-close">${icon('check')}<span>结束</span></button>
          </div>
        </div>`);
    }
    if (!a) {
      return shell('三国杀 · 回合流程', '', `<div class="sgs-wait">${icon('refresh')} 正在结算…</div>`);
    }
    if (a.kind === 'cover') {
      return shell(`${icon('lock')} ${escapeHtml(a.title)}`, 'PASS THE DEVICE', `
        <div class="sgs-cover">
          <span class="sgs-cover-emoji">⚔️</span>
          <div class="sgs-cover-name">${escapeHtml(a.player.name)}</div>
          <span class="sgs-cover-seat">${a.player.seat} 号位 · ${escapeHtml((a.player.role && a.player.role.name) || '乱斗')}</span>
          <p>${escapeHtml(a.body || '')}</p>
          <button type="button" class="btn btn-primary btn-block" id="sgs-go">${icon('eye')}<span>${escapeHtml(a.cta || '继续')}</span></button>
        </div>`);
    }
    if (a.kind === 'notice') {
      const cards = (a.cards || []).length ? `<div class="sgs-hand">${a.cards.map((c) => cardFaceHtml(c, { disabled: true })).join('')}</div>` : '';
      return shell(`${escapeHtml(a.title)}`, `第 ${state.round} 轮`, `
        <div class="sgs-notice">
          <p>${escapeHtml(a.body)}</p>
          ${cards}
          ${a.extra || ''}
          <button type="button" class="btn btn-primary btn-block" id="sgs-next">${icon('next')}<span>${escapeHtml(a.cta || '继续')}</span></button>
        </div>`);
    }
    if (a.kind === 'response') {
      const p = a.player;
      return shell(`${icon('shield')} ${escapeHtml(p.name)} · 响应【${a.need}】`, `${p.seat} 号位 · 手牌 ${p.hand.length}`, `
        <div class="sgs-play-head">
          <p>${escapeHtml(a.prompt)}</p>
          ${p.general ? `<div class="sgs-skillline">${icon('sparkles')} ${escapeHtml(p.general.name)}：${(p.general.skills || []).map((s) => escapeHtml(s.name)).join(' · ') || '无'}（技能请按桌面口算）</div>` : ''}
        </div>
        ${handHtml(p, { tagOf: (c) => (c.name === a.need ? '可用' : '') })}
        <div class="sgs-actions">
          <button type="button" class="btn btn-primary" id="sgs-confirm"${state.sel ? '' : ' disabled'}>${icon('check')}<span>打出【${a.need}】</span></button>
          <button type="button" class="btn btn-ghost" id="sgs-decline">${icon('close')}<span>不使用</span></button>
        </div>`);
    }
    if (a.kind === 'pick-target-card') {
      const zones = a.zones || [];
      const chip = (z) => {
        const label = z.zone === 'hand' ? '手牌' : z.zone === 'judge' ? '判定区' : '装备';
        return `<button type="button" class="sgs-zone-card" data-cardzone="${z.zone}" data-uid="${z.card.uid}">
          <span class="sgs-zone-tag">${label}</span>
          <span class="sgs-zone-name">${escapeHtml(z.card.name)} <i>${z.card.rank}${z.card.glyph}</i></span>
        </button>`;
      };
      const handCards = zones.filter((z) => z.zone === 'hand');
      const others = zones.filter((z) => z.zone !== 'hand');
      return shell(`${icon('eye')} 选择 ${escapeHtml(a.player.name)} 的一张牌`, `共 ${zones.length} 张`, `
        <div class="sgs-notice">
          <p>${escapeHtml(a.prompt)}</p>
          ${others.length ? `<div class="sgs-zones">${others.map(chip).join('')}</div>` : ''}
          <div class="sgs-zones sgs-zones-hand">${handCards.map(() => `<button type="button" class="sgs-zone-card sgs-zone-blind" data-cardzone="hand" data-uid="blind">
            <span class="sgs-zone-tag">手牌</span><span class="sgs-zone-name">随机一张（背面）</span></button>`).join('')}</div>
          <div class="sgs-actions"><button type="button" class="btn btn-ghost" id="sgs-decline">${icon('close')}<span>取消</span></button></div>
        </div>`);
    }
    if (a.kind === 'discard') {
      const p = a.player;
      const need = a.need;
      const selCount = (state.discardSel || []).length;
      return shell(`${icon('trash')} ${escapeHtml(p.name)} · 弃牌阶段`, `需弃 ${Math.max(0, need - selCount)} 张`, `
        <div class="sgs-play-head">
          <p>手牌 ${p.hand.length} 张，体力 ${Math.max(0, p.hp)} 点，需要弃置 ${need} 张。</p>
        </div>
        <div class="sgs-hand">${p.hand.map((c) => cardFaceHtml(c, { sel: (state.discardSel || []).some((x) => x.uid === c.uid) })).join('')}</div>
        <div class="sgs-actions">
          <button type="button" class="btn btn-primary" id="sgs-discard-ok"${selCount === need ? '' : ' disabled'}>${icon('check')}<span>弃置 ${need} 张</span></button>
          <button type="button" class="btn btn-ghost" id="sgs-discard-auto"><span>自动弃最右边</span></button>
        </div>`);
    }
    if (a.kind === 'play') {
      const p = a.player;
      const sel = p.hand.find((c) => c.uid === state.sel) || null;
      const needTarget = sel ? (() => {
        const kind = (cardDef(sel.name) || {}).target || '';
        return kind === 'other';
      })() : false;
      const targets = sel && needTarget ? (sel.name === '杀' ? shaTargets(p) : trickTargets(p, sel)) || [] : [];
      const targetHtml = sel && needTarget ? `<div class="sgs-targets">${(targets || []).map((t) => `<button type="button" class="sgs-target${state.selTarget === t.index ? ' is-pick' : ''}" data-target="${t.index}">
          <span class="sgs-seat-no">${t.seat}</span><b>${escapeHtml(t.name)}</b><em>${Math.max(0, t.hp)}/${t.maxHp}</em>
        </button>`).join('') || '<span class="sgs-target-empty">没有合法目标</span>'}</div>` : '';
      const shaLeft = canUseSha(p) ? '可以出【杀】' : '本回合已出过【杀】';
      const range = attackRange(p);
      return shell(`${icon('play')} ${escapeHtml(p.name)} · 出牌阶段`, `${p.seat} 号位 · 手牌 ${p.hand.length} · 距离内 ${shaTargets(p).length} 人`, `
        <div class="sgs-play-head">
          <p>点击手牌选择要使用的牌，再点目标角色；装备牌直接装备。<span class="sgs-hint">攻击范围 ${range} · ${shaLeft}</span></p>
          ${p.general ? `<div class="sgs-skillline">${icon('sparkles')} ${escapeHtml(p.general.name)}（${escapeHtml(p.general.kingdom || '')} ${p.maxHp} 体力）：${(p.general.skills || []).map((s) => escapeHtml(s.name)).join(' · ') || '无'}（技能请按桌面口算）</div>` : ''}
        </div>
        ${handHtml(p)}
        ${targetHtml}
        <div class="sgs-actions">
          <button type="button" class="btn btn-primary" id="sgs-use"${sel && (!needTarget || state.selTarget != null) ? '' : ' disabled'}>${icon('check')}<span>${sel ? `使用【${escapeHtml(sel.name)}】` : '使用所选牌'}</span></button>
          <button type="button" class="btn btn-ghost" id="sgs-end">${icon('next')}<span>结束出牌</span></button>
        </div>`);
    }
    return shell('三国杀', '', `<div class="sgs-wait">…</div>`);
  }

  // ---------------- 事件绑定 ----------------
  function bind() {
    const q = (sel) => modalEl.querySelector(sel);
    const quit = q('#sgs-quit');
    if (quit) quit.addEventListener('click', () => { state.closed = true; closeModal(); });

    const a = state.ask;
    const go = q('#sgs-go');
    if (go) go.addEventListener('click', () => resolveAsk(true));
    const next = q('#sgs-next');
    if (next) next.addEventListener('click', () => resolveAsk(true));

    if (a && (a.kind === 'play' || a.kind === 'response' || a.kind === 'discard')) {
      modalEl.querySelectorAll('.sgs-card[data-uid]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const uid = btn.dataset.uid;
          if (a.kind === 'discard') {
            state.discardSel = state.discardSel || [];
            const card = a.player.hand.find((c) => c.uid === uid);
            if (!card) return;
            const i = state.discardSel.findIndex((c) => c.uid === uid);
            if (i >= 0) state.discardSel.splice(i, 1);
            else if (state.discardSel.length < a.need) state.discardSel.push(card);
            render();
            return;
          }
          if (a.kind === 'response') {
            const card = a.player.hand.find((c) => c.uid === uid);
            if (!card || card.name !== a.need) return;
          }
          state.sel = state.sel === uid ? '' : uid;
          state.selTarget = null;
          render();
        });
      });
      modalEl.querySelectorAll('.sgs-target[data-target]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.selTarget = Number(btn.dataset.target);
          render();
        });
      });
      const confirm = q('#sgs-confirm');
      if (confirm) confirm.addEventListener('click', () => {
        const card = a.player.hand.find((c) => c.uid === state.sel);
        resolveAsk(card || null);
      });
      const use = q('#sgs-use');
      if (use) use.addEventListener('click', () => {
        const card = a.player.hand.find((c) => c.uid === state.sel);
        if (!card) return;
        const kind = (cardDef(card.name) || {}).target || '';
        if (kind === 'other' && state.selTarget == null) return;
        const target = kind === 'other' ? state.selTarget : (card.type === 'equip' || kind === 'self' ? a.player.index : null);
        resolveAsk({ card, target });
      });
      const end = q('#sgs-end');
      if (end) end.addEventListener('click', () => resolveAsk({ end: true }));
      const auto = q('#sgs-discard-auto');
      if (auto) auto.addEventListener('click', () => {
        const sel = a.player.hand.slice(-a.need);
        resolveAsk(sel);
      });
      const ok = q('#sgs-discard-ok');
      if (ok) ok.addEventListener('click', () => resolveAsk((state.discardSel || []).slice()));
    }

    if (a && a.kind === 'pick-target-card') {
      modalEl.querySelectorAll('[data-cardzone]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const zone = btn.dataset.cardzone;
          const uid = btn.dataset.uid;
          if (uid === 'blind') {
            const hand = a.zones.filter((z) => z.zone === 'hand');
            if (!hand.length) { resolveAsk(null); return; }
            const pick = hand[Math.floor(Math.random() * hand.length)];
            resolveAsk(pick);
            return;
          }
          const found = a.zones.find((z) => z.zone === zone && z.card.uid === uid);
          resolveAsk(found || null);
        });
      });
    }

    const anyDecline = q('#sgs-decline');
    if (anyDecline) anyDecline.addEventListener('click', () => resolveAsk(null));

    const restart = q('#sgs-restart');
    if (restart) restart.addEventListener('click', () => {
      state.closed = true;
      closeModal();
      if (options.onRestart) options.onRestart();
    });
    const closeBtn = q('#sgs-close');
    if (closeBtn) closeBtn.addEventListener('click', () => { state.closed = true; closeModal(); });
  }

  document.addEventListener('keydown', function onEsc(e) {
    if (e.key !== 'Escape') return;
    if (!modalEl || !modalEl.isConnected) {
      document.removeEventListener('keydown', onEsc, true);
      return;
    }
    state.closed = true;
    resolveAsk(null);
  }, true);

  render();
  runGame().catch((err) => {
    console.error('[sanguosha] flow', err);
    toast('回合流程出错：' + ((err && err.message) || '未知错误'), 'error');
  });
}
