// 线下聚会桌游工具：狼人杀 / 阿瓦隆 / 三国杀 身份分配、传阅查看与主持人总览

import { icon, escapeHtml, toast, openModal, closeModal } from '../ui.js';
import { gamesTop, rulesDetails, shuffle } from './common.js';
import { nameOrnamentHtml, miniOrnamentHtml } from './sanguosha-ornaments.js';
import { openWerewolfFlow } from './werewolf-flow.js';
import { openAvalonFlow } from './avalon-flow.js';
import { openSanguoshaFlow } from './sanguosha-game.js';

// ============================================================================
// 通用工具
// ============================================================================

function truncateChars(str, max) {
  return Array.from(String(str || '')).slice(0, max).join('');
}

function parseNames(raw, count) {
  const tokens = String(raw || '')
    .split(/[\s,，、;；]+/)
    .map((s) => truncateChars(s.trim(), 12))
    .filter(Boolean)
    .slice(0, count);
  const names = [];
  for (let i = 0; i < count; i++) {
    names.push(tokens[i] || `玩家${i + 1}`);
  }
  return names;
}

function who(player) {
  return `<b>${escapeHtml(player.name)}</b>（${player.seat} 号位）`;
}

function nameList(players) {
  return players.map(who).join('、');
}

export function countRoles(roleDeck) {
  const map = new Map();
  for (const role of roleDeck) {
    if (!map.has(role.id)) map.set(role.id, { role, count: 0 });
    map.get(role.id).count++;
  }
  return Array.from(map.values());
}

export function campSummary(entries) {
  const map = new Map();
  for (const { role, count } of entries) {
    const key = role.short || role.camp;
    map.set(key, (map.get(key) || 0) + count);
  }
  return Array.from(map.entries()).map(([name, count]) => `${name} ${count} 人`).join(' · ');
}

export function roleCardHtml(player, extraHtml, generalHtml = '') {
  const role = player.role;
  return `<div class="party-role-card tone-${role.tone || 'good'}">
    <div class="party-role-top">
      <span class="party-role-emoji">${role.emoji || '🎭'}</span>
      <div class="party-role-names">
        <span class="eyebrow">你的身份</span>
        <h2>${escapeHtml(role.name)}</h2>
      </div>
      <span class="party-camp-badge">${escapeHtml(role.camp)}</span>
    </div>
    ${generalHtml}
    <p class="party-role-desc">${escapeHtml(role.desc)}</p>
    ${extraHtml || ''}
  </div>`;
}

// ============================================================================
// 狼人杀
// ============================================================================

const WEREWOLF_ROLES = {
  wolf: {
    id: 'wolf', name: '狼人', emoji: '🐺', camp: '狼人阵营', short: '狼人', tone: 'evil',
    desc: '每晚与狼队友共同选择一名玩家袭击；白天隐藏身份、混淆视听，努力存活到狼人数量不少于好人。',
  },
  seer: {
    id: 'seer', name: '预言家', emoji: '🔮', camp: '好人阵营', short: '好人', tone: 'good',
    desc: '每晚可以查验一名玩家的阵营（好人或狼人），白天带领好人找出狼人。',
  },
  witch: {
    id: 'witch', name: '女巫', emoji: '🧪', camp: '好人阵营', short: '好人', tone: 'good',
    desc: '拥有解药和毒药各一瓶（常见规则：同一晚最多使用一瓶），可以救下被袭击的玩家或毒杀一名玩家。',
  },
  hunter: {
    id: 'hunter', name: '猎人', emoji: '🏹', camp: '好人阵营', short: '好人', tone: 'good',
    desc: '出局时可以开枪带走一名玩家（被女巫毒杀时通常不能开枪，以现场约定为准）。',
  },
  guard: {
    id: 'guard', name: '守卫', emoji: '🛡️', camp: '好人阵营', short: '好人', tone: 'good',
    desc: '每晚可以守护一名玩家免受狼人袭击，不能连续两晚守护同一人（以现场约定为准）。',
  },
  villager: {
    id: 'villager', name: '村民', emoji: '👤', camp: '好人阵营', short: '好人', tone: 'good',
    desc: '没有夜间技能，依靠发言、逻辑与投票帮助好人找出所有狼人。',
  },
};

const WEREWOLF_DECKS = {
  6: ['wolf', 'wolf', 'seer', 'witch', 'villager', 'villager'],
  7: ['wolf', 'wolf', 'seer', 'witch', 'hunter', 'villager', 'villager'],
  8: ['wolf', 'wolf', 'wolf', 'seer', 'witch', 'hunter', 'villager', 'villager'],
  9: ['wolf', 'wolf', 'wolf', 'seer', 'witch', 'hunter', 'villager', 'villager', 'villager'],
  10: ['wolf', 'wolf', 'wolf', 'seer', 'witch', 'hunter', 'guard', 'villager', 'villager', 'villager'],
  11: ['wolf', 'wolf', 'wolf', 'wolf', 'seer', 'witch', 'hunter', 'guard', 'villager', 'villager', 'villager'],
  12: ['wolf', 'wolf', 'wolf', 'wolf', 'seer', 'witch', 'hunter', 'guard', 'villager', 'villager', 'villager', 'villager'],
};

function werewolfDeck(count) {
  return (WEREWOLF_DECKS[count] || WEREWOLF_DECKS[8]).map((id) => WEREWOLF_ROLES[id]);
}

function werewolfExtra(player, players) {
  if (player.role.id !== 'wolf') return '';
  const mates = players.filter((p) => p.role.id === 'wolf' && p.index !== player.index);
  const body = mates.length
    ? `你的狼队友：${nameList(mates)}。夜晚请与队友统一袭击目标，白天注意隐藏身份。`
    : '本局只有你一名狼人，没有狼队友。';
  return `<div class="party-extra">
    <div class="party-extra-title">${icon('eye')} 狼人额外视野</div>
    <p>${body}</p>
  </div>`;
}

const WEREWOLF_RULES = `
  <ul class="rules-list">
    <li><b>阵营目标：</b>狼人阵营要淘汰所有神职或所有村民（屠边），或存活到狼人数量不少于好人；好人阵营要找出并投票放逐所有狼人。工具会按这个判定自动结算胜负。</li>
    <li><b>夜晚流程：</b>狼人睁眼互认并选择袭击目标 → 预言家查验一名玩家 → 女巫决定解药 / 毒药 → 守卫守护一名玩家。设备按这个顺序传阅，每一步都先出「交给谁」的遮挡页。</li>
    <li><b>白天流程：</b>公布夜间出局 → 存活玩家按座位顺序逐人传阅投票（每人一页，可弃票）→ 收齐后公布票数与放逐结果 → 猎人可开枪。</li>
    <li><b>人数配置：</b>6-12 人局由工具自动分配狼人、神职与村民；本局在场角色决定夜晚有几步任务（没有守卫就没有守卫环节）。</li>
    <li><b>线下主持：</b>本工具负责发牌、夜晚任务、逐人投票与胜负结算；发言与讨论仍请按现场约定执行，主持人可随时查看身份总览。</li>
  </ul>`;

// ============================================================================
// 阿瓦隆
// ============================================================================

const AVALON_ROLES = {
  merlin: {
    id: 'merlin', name: '梅林', emoji: '🧙', camp: '好人阵营', short: '好人', tone: 'good',
    desc: '好人方的核心智者。你知道除莫德雷德以外的所有坏人是谁，但必须隐藏身份，避免被刺客认出并刺杀。',
  },
  percival: {
    id: 'percival', name: '派西维尔', emoji: '🛡️', camp: '好人阵营', short: '好人', tone: 'good',
    desc: '你知道梅林和莫甘娜分别是谁（但无法分辨两人），要保护真正的梅林并引导好人。',
  },
  loyal: {
    id: 'loyal', name: '忠臣', emoji: '⚔️', camp: '好人阵营', short: '好人', tone: 'good',
    desc: '亚瑟王的忠诚追随者，没有特殊视野，通过发言与投票帮助好人完成 3 次任务。',
  },
  morgana: {
    id: 'morgana', name: '莫甘娜', emoji: '🕷️', camp: '坏人阵营', short: '坏人', tone: 'evil',
    desc: '坏人方的伪装者。你会在派西维尔的视野中假冒梅林，干扰好人判断。',
  },
  assassin: {
    id: 'assassin', name: '刺客', emoji: '🗡️', camp: '坏人阵营', short: '坏人', tone: 'evil',
    desc: '坏人方的终结者。游戏结束时若坏人任务失败，你可以刺杀梅林；成功刺杀则坏人直接获胜。',
  },
  mordred: {
    id: 'mordred', name: '莫德雷德', emoji: '👑', camp: '坏人阵营', short: '坏人', tone: 'evil',
    desc: '莫甘娜之子。你不会出现在梅林的视野中，是隐藏最深的坏人。',
  },
  oberon: {
    id: 'oberon', name: '奥伯伦', emoji: '🌫️', camp: '坏人阵营', short: '坏人', tone: 'evil',
    desc: '独行的坏人。你不知道其他坏人是谁，其他坏人也不知道你；但你仍可在任务中投出破坏牌。',
  },
};

const AVALON_DECKS = {
  5: ['merlin', 'percival', 'loyal', 'morgana', 'assassin'],
  6: ['merlin', 'percival', 'loyal', 'loyal', 'morgana', 'assassin'],
  7: ['merlin', 'percival', 'loyal', 'loyal', 'morgana', 'assassin', 'oberon'],
  8: ['merlin', 'percival', 'loyal', 'loyal', 'loyal', 'morgana', 'assassin', 'mordred'],
  9: ['merlin', 'percival', 'loyal', 'loyal', 'loyal', 'loyal', 'morgana', 'assassin', 'mordred'],
  10: ['merlin', 'percival', 'loyal', 'loyal', 'loyal', 'loyal', 'morgana', 'assassin', 'mordred', 'oberon'],
};

const AVALON_QUESTS = {
  5: [2, 3, 2, 3, 3],
  6: [2, 3, 4, 3, 4],
  7: [2, 3, 3, 4, 4],
  8: [3, 4, 4, 5, 5],
  9: [3, 4, 5, 5, 5],
  10: [3, 4, 5, 5, 5],
};

function avalonDeck(count) {
  return (AVALON_DECKS[count] || AVALON_DECKS[7]).map((id) => AVALON_ROLES[id]);
}

function avalonQuests(count) {
  return AVALON_QUESTS[count] || AVALON_QUESTS[7];
}

function avalonExtra(player, players) {
  const roleId = player.role.id;
  if (roleId === 'merlin') {
    const evil = players.filter((p) => p.role.camp === '坏人阵营' && p.role.id !== 'mordred' && p.index !== player.index);
    return `<div class="party-extra">
      <div class="party-extra-title">${icon('eye')} 梅林的额外视野</div>
      <p>${evil.length ? `你感应到的坏人：${nameList(evil)}。` : '你没有感应到任何坏人的气息。'}其中不包含莫德雷德，请牢记他们，但不要过早暴露自己。</p>
    </div>`;
  }
  if (roleId === 'percival') {
    const pair = players.filter((p) => (p.role.id === 'merlin' || p.role.id === 'morgana') && p.index !== player.index);
    return `<div class="party-extra">
      <div class="party-extra-title">${icon('eye')} 派西维尔的额外视野</div>
      <p>你看到 ${nameList(pair)}。他们分别是梅林与莫甘娜，但你无法分辨谁是谁，请用心判断并保护真正的梅林。</p>
    </div>`;
  }
  if (roleId === 'oberon') {
    return `<div class="party-extra">
      <div class="party-extra-title">${icon('eye')} 奥伯伦的额外视野</div>
      <p>你是独行的坏人：你不知道其他坏人是谁，其他坏人也不知道你。你仍可以在任务中投出破坏牌。</p>
    </div>`;
  }
  if (player.role.camp === '坏人阵营') {
    const mates = players.filter((p) => p.role.camp === '坏人阵营' && p.role.id !== 'oberon' && p.index !== player.index);
    return `<div class="party-extra">
      <div class="party-extra-title">${icon('eye')} 坏人互认视野</div>
      <p>${mates.length ? `你的坏人队友：${nameList(mates)}。` : '本局你没有可见的坏人队友。'}奥伯伦不在此列，你们也不知道谁是奥伯伦。</p>
    </div>`;
  }
  return '';
}

function avalonRulesHtml() {
  return `
    <ul class="rules-list">
      <li><b>胜利条件：</b>好人阵营成功完成 3 次任务即获胜；坏人阵营让 3 次任务失败即获胜（任务失败后若刺客成功刺杀梅林，坏人同样获胜）。</li>
      <li><b>任务人数：</b>5 人 2/3/2/3/3，6 人 2/3/4/3/4，7 人 2/3/3/4/4，8 人 3/4/4/5/5，9 人 3/4/4/5/5，10 人 3/4/5/5/5。</li>
      <li><b>第 4 轮特殊规则：</b>7 人及以上局，第 4 轮任务需要出现 <b>2 张破坏牌</b> 才算任务失败。</li>
      <li><b>基本流程：</b>每轮由队长选择任务成员 → 全体投票是否同意 → 任务成员秘密投出成功 / 破坏牌 → 统计任务成败（共 5 轮）。</li>
      <li><b>视野规则：</b>梅林看到除莫德雷德外的所有坏人（含奥伯伦）；派西维尔看到梅林与莫甘娜但无法分辨；坏人互认但看不见奥伯伦，奥伯伦也看不见其他坏人。</li>
      <li><b>刺杀环节：</b>若坏人任务失败，刺客可刺杀梅林，成功则坏人翻盘。本工具会按人数推进整局流程：队长提名、全员逐人投票、队员轮流投任务牌、任务结算与刺杀判定。</li>
    </ul>`;
}

// ============================================================================
// 三国杀
// ============================================================================

const SANGUOSHA_IDENTITIES = {
  lord: {
    id: 'lord', name: '主公', emoji: '👑', camp: '主公方', short: '主公方', tone: 'lord',
    desc: '明面上的领袖。你的目标是消灭所有反贼和内奸；你的身份公开，体力和上限通常 +1（以现场规则为准）。',
  },
  loyalist: {
    id: 'loyalist', name: '忠臣', emoji: '🛡️', camp: '主公方', short: '主公方', tone: 'loyal',
    desc: '全力保护主公，帮助主公消灭反贼和内奸。主公存活到最后时，忠臣与主公一同获胜。',
  },
  rebel: {
    id: 'rebel', name: '反贼', emoji: '⚔️', camp: '反贼阵营', short: '反贼', tone: 'rebel',
    desc: '你的唯一目标是杀死主公。只要主公阵亡且场上没有内奸单独获胜，反贼立即获胜。',
  },
  renegade: {
    id: 'renegade', name: '内奸', emoji: '🎭', camp: '内奸阵营', short: '内奸', tone: 'renegade',
    desc: '先帮助主公清除反贼，再与主公单挑并击败主公，成为最后的幸存者才能获胜。',
  },
};

// 无身份乱斗：没有主公/忠臣/反贼/内奸，各自为战，最后存活者获胜
const SANGUOSHA_MELEE = {
  id: 'melee', name: '乱斗', emoji: '⚔️', camp: '自由混战', short: '自由混战', tone: 'melee',
  desc: '本局不分配身份：没有主公、忠臣、反贼、内奸之分，所有玩家各自为战。击败其他所有玩家、成为最后存活的人即获胜；座位相邻的玩家视为与你距离 1。',
};

const SANGUOSHA_DECKS = {
  4: ['lord', 'loyalist', 'rebel', 'renegade'],
  5: ['lord', 'loyalist', 'rebel', 'rebel', 'renegade'],
  6: ['lord', 'loyalist', 'rebel', 'rebel', 'rebel', 'renegade'],
  7: ['lord', 'loyalist', 'loyalist', 'rebel', 'rebel', 'rebel', 'renegade'],
  8: ['lord', 'loyalist', 'loyalist', 'rebel', 'rebel', 'rebel', 'rebel', 'renegade'],
};

// 标准包 25 名武将：势力 / 体力上限 / 技能（技能描述按标准包原文精简）
export const SANGUOSHA_GENERALS = [
  // 魏
  {
    id: 'caocao', name: '曹操', kingdom: '魏', hp: 4,
    skills: [
      { name: '奸雄', tag: '常规技', desc: '当你受到伤害后，你可以获得对你造成伤害的牌。' },
      { name: '护驾', tag: '主公技', desc: '当你需要使用或打出一张【闪】时，你可以令其他魏势力角色选择是否打出一张【闪】，视为由你使用或打出。' },
    ],
  },
  {
    id: 'simayi', name: '司马懿', kingdom: '魏', hp: 3,
    skills: [
      { name: '反馈', tag: '常规技', desc: '当你受到伤害后，你可以获得伤害来源的一张牌（手牌或装备区的牌）。' },
      { name: '鬼才', tag: '常规技', desc: '在一名角色的判定牌生效前，你可以打出一张手牌代替之。' },
    ],
  },
  {
    id: 'xiahoudun', name: '夏侯惇', kingdom: '魏', hp: 4,
    skills: [
      { name: '刚烈', tag: '常规技', desc: '当你受到伤害后，你可以进行一次判定：若结果不为红桃，则伤害来源选择一项：弃置两张手牌，或受到你造成的 1 点伤害。' },
    ],
  },
  {
    id: 'zhangliao', name: '张辽', kingdom: '魏', hp: 4,
    skills: [
      { name: '突袭', tag: '常规技', desc: '摸牌阶段，你可以放弃摸牌，改为获得至多两名角色的各一张手牌。' },
    ],
  },
  {
    id: 'xuchu', name: '许褚', kingdom: '魏', hp: 4,
    skills: [
      { name: '裸衣', tag: '常规技', desc: '摸牌阶段，你可以少摸一张牌；若如此做，本回合你使用的【杀】或【决斗】造成的伤害 +1。' },
    ],
  },
  {
    id: 'guojia', name: '郭嘉', kingdom: '魏', hp: 3,
    skills: [
      { name: '天妒', tag: '常规技', desc: '当你的判定牌生效后，你可以获得此牌。' },
      { name: '遗计', tag: '常规技', desc: '当你受到 1 点伤害后，你可以观看牌堆顶的两张牌，然后将其中任意张交给任意角色。' },
    ],
  },
  {
    id: 'zhenji', name: '甄姬', kingdom: '魏', hp: 3,
    skills: [
      { name: '倾国', tag: '常规技', desc: '你可以将一张黑色手牌当【闪】使用或打出。' },
      { name: '洛神', tag: '常规技', desc: '回合开始阶段，你可以进行判定：若结果为黑色，你获得此牌并重复此流程，直到出现红色。' },
    ],
  },
  // 蜀
  {
    id: 'liubei', name: '刘备', kingdom: '蜀', hp: 4,
    skills: [
      { name: '仁德', tag: '常规技', desc: '出牌阶段，你可以将任意张手牌交给其他角色；若你于此阶段内给出的牌张数不少于两张，则你回复 1 点体力。' },
      { name: '激将', tag: '主公技', desc: '当你需要使用或打出一张【杀】时，你可以令其他蜀势力角色选择是否打出一张【杀】，视为由你使用或打出。' },
    ],
  },
  {
    id: 'guanyu', name: '关羽', kingdom: '蜀', hp: 4,
    skills: [
      { name: '武圣', tag: '常规技', desc: '你可以将一张红色牌当【杀】使用或打出。' },
    ],
  },
  {
    id: 'zhangfei', name: '张飞', kingdom: '蜀', hp: 4,
    skills: [
      { name: '咆哮', tag: '锁定技', desc: '你使用【杀】无次数限制。' },
    ],
  },
  {
    id: 'zhugeliang', name: '诸葛亮', kingdom: '蜀', hp: 3,
    skills: [
      { name: '观星', tag: '常规技', desc: '回合开始阶段，你可以观看牌堆顶的至多 5 张牌，然后以任意顺序放回牌堆顶或牌堆底。' },
      { name: '空城', tag: '锁定技', desc: '若你没有手牌，你不能成为【杀】或【决斗】的目标。' },
    ],
  },
  {
    id: 'zhaoyun', name: '赵云', kingdom: '蜀', hp: 4,
    skills: [
      { name: '龙胆', tag: '常规技', desc: '你可以将一张【杀】当【闪】、一张【闪】当【杀】使用或打出。' },
    ],
  },
  {
    id: 'machao', name: '马超', kingdom: '蜀', hp: 4,
    skills: [
      { name: '马术', tag: '锁定技', desc: '你与其他角色的距离 -1。' },
      { name: '铁骑', tag: '常规技', desc: '当你使用【杀】指定目标后，你可以进行判定：若结果为红色，该角色不能使用【闪】响应此【杀】。' },
    ],
  },
  {
    id: 'huangyueying', name: '黄月英', kingdom: '蜀', hp: 3,
    skills: [
      { name: '集智', tag: '常规技', desc: '当你使用一张非延时类锦囊牌时，你可以摸一张牌。' },
      { name: '奇才', tag: '锁定技', desc: '你使用锦囊牌无距离限制。' },
    ],
  },
  // 吴
  {
    id: 'sunquan', name: '孙权', kingdom: '吴', hp: 4,
    skills: [
      { name: '制衡', tag: '常规技', desc: '出牌阶段限一次，你可以弃置任意张牌，然后摸等量的牌。' },
      { name: '救援', tag: '主公技', desc: '其他吴势力角色对你使用【桃】时，你额外回复 1 点体力。' },
    ],
  },
  {
    id: 'ganning', name: '甘宁', kingdom: '吴', hp: 4,
    skills: [
      { name: '奇袭', tag: '常规技', desc: '你可以将一张黑色牌当【过河拆桥】使用。' },
    ],
  },
  {
    id: 'lvmeng', name: '吕蒙', kingdom: '吴', hp: 4,
    skills: [
      { name: '克己', tag: '常规技', desc: '若你于出牌阶段内未使用或打出过【杀】，你可以跳过弃牌阶段。' },
    ],
  },
  {
    id: 'huanggai', name: '黄盖', kingdom: '吴', hp: 4,
    skills: [
      { name: '苦肉', tag: '常规技', desc: '出牌阶段，你可以失去 1 点体力，然后摸两张牌。' },
    ],
  },
  {
    id: 'zhouyu', name: '周瑜', kingdom: '吴', hp: 3,
    skills: [
      { name: '英姿', tag: '常规技', desc: '摸牌阶段，你可以额外摸一张牌。' },
      { name: '反间', tag: '常规技', desc: '出牌阶段限一次，你可以令一名其他角色选择一种花色，然后展示你的一张手牌并交给该角色；若花色与其所选不同，你对其造成 1 点伤害。' },
    ],
  },
  {
    id: 'daqiao', name: '大乔', kingdom: '吴', hp: 3,
    skills: [
      { name: '国色', tag: '常规技', desc: '你可以将一张方块牌当【乐不思蜀】使用。' },
      { name: '流离', tag: '常规技', desc: '当你成为【杀】的目标时，你可以弃置一张牌，将此【杀】转移给你攻击范围内的一名其他角色（不能是此【杀】的使用者）。' },
    ],
  },
  {
    id: 'luxun', name: '陆逊', kingdom: '吴', hp: 3,
    skills: [
      { name: '谦逊', tag: '锁定技', desc: '你不能成为【顺手牵羊】和【乐不思蜀】的目标。' },
      { name: '连营', tag: '常规技', desc: '当你失去最后的手牌时，你可以摸一张牌。' },
    ],
  },
  {
    id: 'sunshangxiang', name: '孙尚香', kingdom: '吴', hp: 3,
    skills: [
      { name: '结姻', tag: '常规技', desc: '出牌阶段限一次，你可以弃置两张手牌并选择一名已受伤的男性角色，你与其各回复 1 点体力。' },
      { name: '枭姬', tag: '常规技', desc: '当你失去装备区里的一张牌时，你可以摸两张牌。' },
    ],
  },
  // 群
  {
    id: 'huatuo', name: '华佗', kingdom: '群', hp: 3,
    skills: [
      { name: '青囊', tag: '常规技', desc: '出牌阶段限一次，你可以弃置一张手牌，令一名已受伤的角色回复 1 点体力。' },
      { name: '急救', tag: '常规技', desc: '你的回合外，你可以将一张红色牌当【桃】使用。' },
    ],
  },
  {
    id: 'lvbu', name: '吕布', kingdom: '群', hp: 4,
    skills: [
      { name: '无双', tag: '锁定技', desc: '当你使用【杀】指定目标后，该角色需依次使用两张【闪】才能抵消此【杀】；当你使用【决斗】时，目标角色需依次打出两张【杀】才能响应。' },
    ],
  },
  {
    id: 'diaochan', name: '貂蝉', kingdom: '群', hp: 3,
    skills: [
      { name: '离间', tag: '常规技', desc: '出牌阶段限一次，你可以弃置一张牌并选择两名男性角色，令其中一名视为对另一名使用一张【决斗】。' },
      { name: '闭月', tag: '常规技', desc: '结束阶段，你可以摸一张牌。' },
    ],
  },
];

// 武将名列表（发牌文案、规则说明复用）
export const GENERALS = SANGUOSHA_GENERALS.map((g) => g.name);

const GENERAL_INDEX = new Map();
for (const g of SANGUOSHA_GENERALS) {
  GENERAL_INDEX.set(g.id, g);
  GENERAL_INDEX.set(g.name, g);
}

const KINGDOM_KEYS = { 魏: 'wei', 蜀: 'shu', 吴: 'wu', 群: 'qun' };

// 兼容三种入参：武将对象 / 武将 id / 武将名
export function findGeneral(ref) {
  if (!ref) return null;
  if (typeof ref === 'object') {
    return GENERAL_INDEX.get(ref.id) || GENERAL_INDEX.get(ref.name) || null;
  }
  return GENERAL_INDEX.get(String(ref)) || null;
}

// 体力上限：主公身份 +1
export function generalHp(general, role) {
  const base = (general && general.hp) || 4;
  const bonus = role && role.id === 'lord' ? 1 : 0;
  return { base, bonus, max: base + bonus };
}

// 紧凑文案：魏 · 5 血 · 奸雄 / 护驾（非主公标注主公技未启用）
export function generalBrief(ref, role) {
  const g = findGeneral(ref);
  if (!g) return '';
  const { max } = generalHp(g, role);
  const isLord = !!(role && role.id === 'lord');
  const skills = (g.skills || []);
  const names = skills.map((s) => s.name).join(' / ');
  const lordSkillIdle = !isLord && skills.some((s) => s.tag === '主公技');
  return `${g.kingdom ? `${g.kingdom} · ` : ''}${max} 血${names ? ` · ${names}` : ''}${lordSkillIdle ? '（主公技未启用）' : ''}`;
}

// 武将牌：势力、体力、技能一览
export function generalCardHtml(ref, role) {
  const g = findGeneral(ref);
  if (!g) return '';
  const { base, bonus, max } = generalHp(g, role);
  const isLord = !!(role && role.id === 'lord');
  const hearts = Array.from({ length: max }, (_, i) => `<i class="sgs-heart${i >= base ? ' is-bonus' : ''}"></i>`).join('');
  const skills = (g.skills || []).map((s) => {
    const lordOnly = s.tag === '主公技';
    return `<li class="sgs-skill${lordOnly && !isLord ? ' is-inactive' : ''}">
        <div class="sgs-skill-top">
          <span class="sgs-skill-name">${escapeHtml(s.name)}</span>
          <span class="sgs-skill-tag${lordOnly ? ' is-lord' : ''}${s.tag === '锁定技' ? ' is-lock' : ''}">${escapeHtml(s.tag)}</span>
        </div>
        <p class="sgs-skill-desc">${escapeHtml(s.desc)}</p>
      </li>`;
  }).join('');
  const hpNote = bonus
    ? `基础体力上限 ${base}，主公身份 +1，本局上限 ${max}`
    : `体力上限 ${base}`;
  const lordSkillHint = !isLord && (g.skills || []).some((s) => s.tag === '主公技')
    ? `<p class="sgs-general-hint">${icon('info')} 主公技只在你成为主公时生效，本局你的主公技不启用。</p>`
    : '';
  return `<div class="sgs-general k-${KINGDOM_KEYS[g.kingdom] || 'qun'}">
    <div class="sgs-general-head">
      <div class="sgs-general-title">
        <span class="sgs-general-label">${icon('crown')} 你的武将</span>
        ${nameOrnamentHtml(g, escapeHtml(g.name))}
      </div>
      <div class="sgs-general-meta">
        <span class="sgs-kingdom sgs-kingdom-inline">${escapeHtml(g.kingdom || '群')}</span>
        <div class="sgs-general-hp" role="img" aria-label="体力上限 ${max} 点">
          <span class="sgs-hearts">${hearts}</span>
          <span class="sgs-hp-text">${max} / ${max}</span>
        </div>
      </div>
    </div>
    <div class="sgs-general-note">${escapeHtml(hpNote)}</div>
    <div class="sgs-skill-head">技能 · ${(g.skills || []).length} 项</div>
    <ul class="sgs-skills">${skills}</ul>
    ${lordSkillHint}
  </div>`;
}

function sanguoshaDeck(count, mode) {
  if (mode === 'melee') return Array.from({ length: count }, () => SANGUOSHA_MELEE);
  return (SANGUOSHA_DECKS[count] || SANGUOSHA_DECKS[6]).map((id) => SANGUOSHA_IDENTITIES[id]);
}

// 三国杀的两种玩法：身份局（4-8 人）/ 乱斗（无身份，3-8 人）
const SANGUOSHA_MODES = [
  {
    id: 'identity', label: '身份局', desc: '主公 / 忠臣 / 反贼 / 内奸',
    min: 4, max: 8, default: 6,
  },
  {
    id: 'melee', label: '乱斗', desc: '无身份，各自为战，最后存活者获胜',
    min: 3, max: 8, default: 4,
  },
];

function sanguoshaExtra(player, players, mode) {
  if (mode === 'melee' || (player.role && player.role.id === 'melee')) {
    return `<div class="party-extra">
      <div class="party-extra-title">${icon('trophy')} 乱斗规则提示</div>
      <p>本局没有身份：其他玩家全都是你的对手，击败所有人并活到最后即获胜。没有主公加成，主公技一律不启用；请按实体卡牌正常进行回合。</p>
    </div>`;
  }
  if (player.role.id === 'lord') {
    return `<div class="party-extra">
      <div class="party-extra-title">${icon('eye')} 身份提示</div>
      <p>主公身份公开：请向其他玩家亮明你的主公身份；其他玩家的身份需要保密。主公体力上限 +1 已计入上方武将牌。</p>
    </div>`;
  }
  return `<div class="party-extra">
    <div class="party-extra-title">${icon('eye')} 身份提示</div>
    <p>你的身份对其他玩家保密，请牢记自己的胜利目标，不要轻易暴露身份。</p>
  </div>`;
}

const SANGUOSHA_RULES = `
  <ul class="rules-list">
    <li><b>玩法模式：</b>身份局（4-8 人，按人数分主公 / 忠臣 / 反贼 / 内奸）或乱斗模式（3-8 人，不发身份，所有玩家各自为战，最后存活者获胜）；可在发牌设置或创建房间时切换。</li>
    <li><b>身份配置：</b>4 人局 1 主 1 忠 1 反 1 内；5 人局 1 主 1 忠 2 反 1 内；6 人局 1 主 1 忠 3 反 1 内；7 人局 1 主 2 忠 3 反 1 内；8 人局 1 主 2 忠 4 反 1 内。</li>
    <li><b>乱斗模式：</b>不分配任何身份，也没有主公加成（无人体力 +1，主公技一律不启用）；所有人互为对手，活到最后的人获胜。3 人即可开局，最多 8 人。</li>
    <li><b>胜利条件：</b>主公 / 忠臣消灭所有反贼和内奸获胜；反贼杀死主公即获胜；内奸需要先清除其他人，最后单挑击败主公并存活获胜。</li>
    <li><b>主公明置：</b>主公身份公开，主公体力上限 +1（武将牌上已按主公身份把体力补足并标出）；其余身份隐藏。</li>
    <li><b>武将分配：</b>开启后从标准包 25 名武将中随机分配不重复武将：曹操、司马懿、夏侯惇、张辽、许褚、郭嘉、甄姬、刘备、关羽、张飞、诸葛亮、赵云、马超、黄月英、孙权、甘宁、吕蒙、黄盖、周瑜、大乔、陆逊、孙尚香、华佗、吕布、貂蝉。</li>
    <li><b>体力与技能：</b>武将牌上标明势力、体力上限与全部技能（含技能类型与完整描述）；主公技只在该玩家为主公时生效，非主公玩家的主公技会标注为不启用。</li>
    <li><b>回合流程：</b>发牌后点「开始流程」进入回合制：<b>判定阶段</b>（结算判定区里的乐不思蜀 / 兵粮寸断 / 闪电）→ <b>摸牌阶段</b>（摸 2 张，兵粮寸断跳过）→ <b>出牌阶段</b>（用牌、出【杀】、装备、放锦囊，乐不思蜀跳过）→ <b>弃牌阶段</b>（手牌数超过体力则弃到等于体力），然后轮到下一位存活角色。</li>
    <li><b>牌堆：</b>精简标准包 103 张——【杀】30、【闪】15、【桃】8，决斗 / 过河拆桥 / 顺手牵羊 / 无中生有 / 南蛮入侵 / 万箭齐发 / 桃园结义 / 五谷丰登，延时锦囊 乐不思蜀 / 兵粮寸断 / 闪电，以及武器 8 把（含诸葛连弩连杀、青釭剑无视防具）、防具（八卦阵判定、仁王盾挡黑杀、白银狮子减伤）、进攻 / 防御坐骑。</li>
    <li><b>技能说明：</b>武将技能由界面提示名称与描述，但需要玩家按桌面口算结算（例如奸雄收牌、武圣转化、咆哮连杀），工具不自动执行技能。</li>
    <li><b>使用说明：</b>本工具负责身份、武将、体力、牌堆与回合阶段流转；涉及技能改写规则的场合，请由主持人手动增删牌或改体力并口头说明。</li>
  </ul>`;

// ============================================================================
// 三个聚会游戏配置
// ============================================================================

export const PARTY_CONFIGS = {
  werewolf: {
    id: 'werewolf',
    title: '狼人杀',
    subtitle: '6-12 人线下聚会 · 身份分牌 / 狼队友视野 / 主持人总览',
    emoji: '🐺',
    min: 6,
    max: 12,
    defaultCount: 8,
    namesPlaceholder: '选填：小明, 小红, 阿杰（逗号或空格分隔）',
    deck: werewolfDeck,
    extra: werewolfExtra,
    rulesHtml: WEREWOLF_RULES,
    previewMeta(count) {
      const deck = werewolfDeck(count);
      const wolves = deck.filter((r) => r.id === 'wolf').length;
      const gods = deck.filter((r) => ['seer', 'witch', 'hunter', 'guard'].includes(r.id)).length;
      const villagers = deck.filter((r) => r.id === 'villager').length;
      return `狼人 ${wolves} · 神职 ${gods} · 村民 ${villagers}｜${wolves >= 3 ? '本局为 3 狼及以上配置' : '本局为 2 狼配置'}`;
    },
    guide: [
      '点击「开始发牌」后，设备会依次交给每位玩家单独查看身份，请勿让其他人偷看。',
      '看完身份点「完成，进入夜晚流程」，工具会按在场角色排出今晚的任务顺序：狼人 → 预言家 → 女巫 → 守卫，每一步都先出遮挡页。',
      '天亮公布出局名单后进入投票：存活玩家按座位顺序逐人传阅投票，收齐后统一公布票数与放逐结果，平票会自动给出重投入口。',
      '猎人出局会自动弹出开枪页；胜负（屠边 / 狼人达到人数）由工具判定，需要主持全局时可点「主持人身份总览」。',
    ],
  },
  avalon: {
    id: 'avalon',
    title: '阿瓦隆',
    subtitle: '5-10 人线下聚会 · 阵营分牌 / 任务人数表 / 视野提示',
    emoji: '🏰',
    min: 5,
    max: 10,
    defaultCount: 7,
    namesPlaceholder: '选填：亚瑟, 梅林, 兰斯洛特（逗号或空格分隔）',
    deck: avalonDeck,
    extra: avalonExtra,
    rulesHtml: avalonRulesHtml(),
    previewMeta(count) {
      const quests = avalonQuests(count);
      const special = count >= 7 ? '（第 4 轮需 2 张破坏牌）' : '';
      return `任务人数：${quests.join(' / ')}${special}`;
    },
    guide: [
      '按当前人数自动分配角色与任务人数，7 人及以上第 4 轮任务需要 2 张破坏牌。',
      '传阅时派西维尔会看到两名玩家，但不会告知谁是梅林、谁是莫甘娜。',
      '看完身份点「完成，进入第 1 轮任务」，工具会按人数排出手提流程：队长提名 → 全员逐人传阅投票 → 任务队员轮流投任务牌 → 公布本轮成败。',
      '连续 5 次否决任务队伍，坏人直接获胜；好人完成 3 次任务后进入刺客刺杀环节，刺中梅林则坏人翻盘。',
    ],
  },
  sanguosha: {
    id: 'sanguosha',
    title: '三国杀',
    subtitle: '3-8 人 · 身份局 4 人起 / 乱斗（无身份）3 人起 · 身份分牌 / 随机武将 / 主持人总览',
    emoji: '⚔️',
    min: 4,
    max: 8,
    defaultCount: 6,
    modes: SANGUOSHA_MODES,
    defaultMode: 'identity',
    namesPlaceholder: '选填：刘备, 曹操, 孙权（逗号或空格分隔）',
    deck: sanguoshaDeck,
    extra: sanguoshaExtra,
    rulesHtml: SANGUOSHA_RULES,
    supportsGenerals: true,
    previewMeta(count, useGenerals, mode) {
      if (mode === 'melee') {
        return `乱斗模式：${count} 人各自为战 · ${useGenerals ? '随机分配标准包 25 名武将（不重复，含势力 / 体力上限 / 技能）' : '不分配武将'} · 无身份、无主公加成，最后存活者获胜`;
      }
      return `共 ${count} 名玩家 · ${useGenerals ? '随机分配标准包 25 名武将（不重复，含势力 / 体力上限 / 技能）' : '不分配武将，仅发身份牌'}`;
    },
    guide: [
      '先选玩法：身份局按人数分主公、忠臣、反贼、内奸，主公身份明置且体力上限 +1；乱斗模式不发身份，3 人即可开局，所有人互为对手。',
      '勾选「随机分配武将」可为每位玩家发一名不重复的标准包武将，武将牌上会写清势力、体力上限与技能。',
      '主公技只对主公生效，非主公玩家（包括乱斗模式的所有人）的主公技在武将牌上会标注「不启用」，请勿误用。',
      '身份与武将分配后点「开始流程」，工具会用自带牌堆按「判定 → 摸牌 → 出牌 → 弃牌」推进整局：轮到谁就先把设备交给谁，响应【杀】【决斗】时也会叫对应的玩家看牌。',
      '技能按标准包原文显示，但需要你们自己口算结算；遇到技能改规则的情况，由主持人手动处理后再继续流程。',
    ],
  },
};

export function buildPreviewHtml(cfg, count, useGenerals, mode) {
  const entries = countRoles(cfg.deck(count, mode));
  const chips = entries.map(({ role, count: n }) =>
    `<span class="party-role-chip tone-${role.tone || 'good'}"><b>${role.emoji || ''} ${escapeHtml(role.name)}</b><em>×${n}</em></span>`).join('');
  return `<div class="party-preview-head">
      <span>${mode === 'melee' ? '乱斗配置预览' : '身份配置预览'}</span>
      <span class="party-preview-total">${count} 人局</span>
    </div>
    <div class="party-role-chips">${chips}</div>
    <div class="party-camp-summary">${icon('users')} ${escapeHtml(campSummary(entries))}</div>
    <div class="party-preview-meta">${icon('info')} ${escapeHtml(cfg.previewMeta(count, useGenerals, mode))}</div>`;
}

export function renderParty(gameId) {
  const cfg = PARTY_CONFIGS[gameId];
  if (!cfg) {
    return {
      html: `<div class="games-page"><div class="card">${gamesTop('未知桌游', '')}</div></div>`,
      mount() {},
      destroy() {},
    };
  }

  const state = {
    count: cfg.defaultCount,
    mode: cfg.defaultMode || (cfg.modes ? cfg.modes[0].id : ''),
    useGenerals: !!cfg.supportsGenerals,
    players: null,
  };
  const modeCfgOf = (id) => (cfg.modes ? (cfg.modes.find((m) => m.id === id) || cfg.modes[0]) : null);
  const modeLimits = () => (cfg.modes
    ? modeCfgOf(state.mode)
    : { min: cfg.min, max: cfg.max });

  let modalOpen = false;
  let activeOverlay = null;
  let passIndex = 0;
  let passStage = 'cover';

  const html = `<div class="games-page party-page party-${cfg.id}">
    ${gamesTop(cfg.title, cfg.subtitle, '聚会工具')}
    <div class="party-layout">
      <div class="party-main">
        <section class="card party-setup-card" id="party-setup">
          <div class="party-card-head">
            <div>
              <span class="eyebrow">SETUP</span>
              <h2>${icon('users')} 发牌设置</h2>
              <p>设置玩家人数，选择是否填写昵称，然后洗牌分配身份。</p>
            </div>
            <span class="party-mode-pill">${cfg.emoji} 线下聚会</span>
          </div>

          ${cfg.modes ? `<div class="party-field">
            <label>玩法模式 <span class="label-hint">身份局与乱斗人数下限不同</span></label>
            <div class="party-mode-switch" role="group" aria-label="玩法模式">
              ${cfg.modes.map((m) => `<button type="button" class="party-mode-btn${m.id === state.mode ? ' is-active' : ''}" data-mode="${m.id}">
                  <b>${escapeHtml(m.label)}</b><small>${escapeHtml(m.desc)} · ${m.min}-${m.max} 人</small>
                </button>`).join('')}
            </div>
          </div>` : ''}

          <div class="party-field">
            <label>玩家人数 <span class="label-hint" id="party-count-range">${modeLimits().min} - ${modeLimits().max} 人</span></label>
            <div class="party-count-row">
              <div class="party-stepper" role="group" aria-label="玩家人数">
                <button type="button" class="party-step-btn" id="party-minus" aria-label="减少人数">−</button>
                <span class="party-count-value" id="party-count">${state.count}</span>
                <button type="button" class="party-step-btn" id="party-plus" aria-label="增加人数">+</button>
              </div>
              <span class="party-count-hint" id="party-count-hint">当前为 ${state.count} 人局，可点击 − / + 调整人数</span>
            </div>
          </div>

          <div class="party-field">
            <label for="party-names">玩家昵称 <span class="label-hint">选填，留空自动补「玩家1、玩家2…」</span></label>
            <input id="party-names" type="text" maxlength="240" autocomplete="off" placeholder="${escapeHtml(cfg.namesPlaceholder)}">
            <span class="party-input-tip">用逗号、顿号或空格分隔；每个昵称最多 12 个字，超出人数部分会被忽略。</span>
          </div>

          ${cfg.supportsGenerals ? `<div class="party-field">
            <label class="party-check">
              <input type="checkbox" id="party-generals" ${state.useGenerals ? 'checked' : ''}>
              <span><b>随机分配武将</b><small>从标准包 25 名武将中为每位玩家随机发一名不重复武将（含势力 / 体力上限 / 技能）</small></span>
            </label>
          </div>` : ''}

          <div class="party-preview" id="party-preview">${buildPreviewHtml(cfg, state.count, state.useGenerals, state.mode)}</div>

          <button type="button" class="btn btn-primary btn-block party-deal-btn" id="party-deal">
            ${icon('dice')}<span>洗牌并发牌</span>
          </button>
        </section>

        <section class="card party-result-card" id="party-result" hidden>
          <div class="party-result-head">
            <span class="party-result-icon">${icon('check')}</span>
            <div>
              <span class="eyebrow">DEALT</span>
              <h2>身份已分配完成</h2>
              <p id="party-result-status">所有玩家都已查看身份，现在可以开始游戏啦！</p>
            </div>
          </div>
          <div class="party-result-summary" id="party-result-summary"></div>
          <div class="party-result-actions">
            ${cfg.id === 'werewolf' ? `<button type="button" class="btn btn-primary" id="party-werewolf-flow">${icon('moon')}<span>开始流程 · 进入夜晚</span></button>` : ''}
            ${cfg.id === 'avalon' ? `<button type="button" class="btn btn-primary" id="party-avalon-flow">${icon('dice')}<span>开始流程 · 进入第 1 轮任务</span></button>` : ''}
            ${cfg.id === 'sanguosha' ? `<button type="button" class="btn btn-primary" id="party-sanguosha-flow">${icon('play')}<span>开始流程 · 回合（判定/摸牌/出牌/弃牌）</span></button>` : ''}
            <button type="button" class="btn ${cfg.id === 'werewolf' || cfg.id === 'avalon' || cfg.id === 'sanguosha' ? 'btn-ghost' : 'btn-primary'}" id="party-host">${icon('shield')}<span>主持人身份总览</span></button>
            <button type="button" class="btn btn-ghost" id="party-reopen-pass">${icon('eye')}<span>重新传阅身份</span></button>
            <button type="button" class="btn btn-ghost" id="party-redeal">${icon('refresh')}<span>重新发牌</span></button>
            <button type="button" class="btn btn-ghost" id="party-reset">${icon('undo')}<span>返回设置</span></button>
          </div>
          <p class="games-note">${icon('info')} 「重新发牌」会重新洗牌并分配身份；「主持人身份总览」会显示全部真实身份，请只让主持人查看。</p>
        </section>

        <p class="games-note party-foot-note">${icon('info')} ${escapeHtml(cfg.title)}聚会工具仅用于线下发牌与规则提示，不会进行在线联机对战。</p>
      </div>

      <aside class="party-side">
        <section class="card party-rules-card">
          ${rulesDetails(cfg.title + ' · 规则助手', cfg.rulesHtml, true)}
        </section>
        <section class="card party-guide-card">
          <h3>${icon('sparkles')} 使用小贴士</h3>
          <ul class="party-guide-list">
            ${cfg.guide.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
          </ul>
        </section>
      </aside>
    </div>
  </div>`;

  return {
    html,
    mount(page) {
      const setupEl = page.querySelector('#party-setup');
      const resultEl = page.querySelector('#party-result');
      const previewEl = page.querySelector('#party-preview');
      const countEl = page.querySelector('#party-count');
      const countHintEl = page.querySelector('#party-count-hint');
      const minusBtn = page.querySelector('#party-minus');
      const plusBtn = page.querySelector('#party-plus');
      const namesInput = page.querySelector('#party-names');
      const generalsInput = page.querySelector('#party-generals');
      const modeBtns = Array.from(page.querySelectorAll('.party-mode-btn'));
      const rangeEl = page.querySelector('#party-count-range');
      const dealBtn = page.querySelector('#party-deal');
      const resultStatusEl = page.querySelector('#party-result-status');
      const resultSummaryEl = page.querySelector('#party-result-summary');
      const hostBtn = page.querySelector('#party-host');
      const reopenBtn = page.querySelector('#party-reopen-pass');
      const redealBtn = page.querySelector('#party-redeal');
      const resetBtn = page.querySelector('#party-reset');

      function refreshSetup() {
        const lim = modeLimits();
        state.count = Math.max(lim.min, Math.min(lim.max, state.count));
        countEl.textContent = String(state.count);
        countHintEl.textContent = `当前为 ${state.count} 人局，可点击 − / + 调整人数`;
        minusBtn.disabled = state.count <= lim.min;
        plusBtn.disabled = state.count >= lim.max;
        if (rangeEl) rangeEl.textContent = `${lim.min} - ${lim.max} 人`;
        modeBtns.forEach((btn) => btn.classList.toggle('is-active', btn.dataset.mode === state.mode));
        previewEl.innerHTML = buildPreviewHtml(cfg, state.count, state.useGenerals, state.mode);
      }

      function setCount(next) {
        const lim = modeLimits();
        state.count = Math.max(lim.min, Math.min(lim.max, next));
        refreshSetup();
      }

      function setMode(id) {
        if (!cfg.modes || state.mode === id) return;
        state.mode = id;
        const m = modeCfgOf(id);
        // 切模式时把人数落到新模式区间内：原来的数仍在区间就保留，否则用该模式默认人数
        state.count = (state.count >= m.min && state.count <= m.max) ? state.count : m.default;
        refreshSetup();
      }

      function closeActiveModal() {
        if (modalOpen) closeModal();
        modalOpen = false;
        activeOverlay = null;
      }

      function trackOverlay(overlay) {
        modalOpen = true;
        activeOverlay = overlay;
        overlay.addEventListener('mousedown', (e) => {
          if (e.target === overlay) { modalOpen = false; activeOverlay = null; }
        });
        overlay.addEventListener('click', (e) => {
          if (e.target.closest('[data-close]')) { modalOpen = false; activeOverlay = null; }
        });
        document.addEventListener('keydown', function onPartyEsc(e) {
          if (!overlay.isConnected) {
            document.removeEventListener('keydown', onPartyEsc, true);
            return;
          }
          if (e.key === 'Escape') { modalOpen = false; activeOverlay = null; }
        }, true);
      }

      function updateResultSummary() {
        if (!state.players) return;
        const n = state.players.length;
        const modeNote = state.mode === 'melee' ? '乱斗 · 无身份各自为战' : '身份已隐藏，仅本人可查看';
        resultSummaryEl.innerHTML = `<span class="party-result-chip">${icon('users')} ${n} 名玩家</span>
          <span class="party-result-chip">${icon('dice')} ${escapeHtml(cfg.title)}</span>
          <span class="party-result-chip">${icon(state.mode === 'melee' ? 'trophy' : 'lock')} ${escapeHtml(modeNote)}</span>`;
      }

      function applyDeal(names) {
        const roles = shuffle(cfg.deck(names.length, state.mode).slice());
        let generals = null;
        if (cfg.supportsGenerals && state.useGenerals) {
          generals = shuffle(SANGUOSHA_GENERALS.slice()).slice(0, names.length);
        }
        state.players = names.map((name, i) => ({
          index: i,
          seat: i + 1,
          name,
          role: roles[i],
          general: generals ? generals[i].id : '',
        }));
        passIndex = 0;
        passStage = 'cover';
        setupEl.hidden = true;
        resultEl.hidden = false;
        resultStatusEl.textContent = state.mode === 'melee'
          ? '请按顺序传阅设备，每位玩家查看自己的武将牌（乱斗模式不发身份）。'
          : '请按顺序传阅设备，每位玩家查看自己的身份牌。';
        updateResultSummary();
      }

      function generalHtml(player) {
        if (!player.general) return '';
        return generalCardHtml(player.general, player.role);
      }

      function openPassModal(startIndex = 0) {
        if (!state.players || !state.players.length) return;
        passIndex = startIndex;
        passStage = 'cover';
        modalOpen = false;
        activeOverlay = null;
        const overlay = openModal('', { className: 'modal-md party-pass-modal' });
        if (!overlay) return;
        trackOverlay(overlay);
        const modalEl = overlay.querySelector('.modal');

        function renderPass() {
          const players = state.players;
          const total = players.length;
          const player = players[passIndex];

          if (passStage === 'done') {
            modalEl.innerHTML = `<div class="modal-head party-modal-head">
                <h3>${icon('sparkles')} 发牌完成</h3>
                <button class="icon-btn" data-close aria-label="关闭">${icon('close')}</button>
              </div>
              <div class="modal-body party-pass-body">
                <div class="party-done">
                  <span class="party-done-icon">${icon('check')}</span>
                  <span class="eyebrow">ALL SET</span>
                  <h2>所有玩家都已查看身份</h2>
                  <p>把设备收好，现在可以开始 ${escapeHtml(cfg.title)} 啦！</p>
                  <div class="party-done-actions">
                    <button type="button" class="btn btn-primary btn-block" id="party-start-game">${icon('check')}<span>${cfg.id === 'werewolf' ? '完成，进入夜晚流程' : cfg.id === 'avalon' ? '完成，进入第 1 轮任务' : '完成，开始游戏'}</span></button>
                    <button type="button" class="btn btn-ghost btn-block" id="party-replay-pass">${icon('eye')}<span>再看一遍</span></button>
                  </div>
                </div>
              </div>`;
            const startBtn = modalEl.querySelector('#party-start-game');
            const replayBtn = modalEl.querySelector('#party-replay-pass');
            startBtn.addEventListener('click', () => {
              closeActiveModal();
              if (cfg.id === 'werewolf') {
                resultStatusEl.textContent = '身份确认完毕，正在进入夜晚流程：狼人 → 预言家 → 女巫 → 守卫，然后按人数依次投票。';
                openWerewolfFlow(state.players, {
                  onRestart: () => {
                    const names = state.players.map((p) => p.name);
                    applyDeal(names);
                    openPassModal(0);
                  },
                });
                return;
              }
              if (cfg.id === 'avalon') {
                resultStatusEl.textContent = '身份确认完毕，正在进入任务流程：队长提名 → 全员逐人投票 → 队员轮流投任务牌，共 5 轮任务。';
                openAvalonFlow(state.players, {
                  quests: avalonQuests(state.players.length),
                  onRestart: () => {
                    const names = state.players.map((p) => p.name);
                    applyDeal(names);
                    openPassModal(0);
                  },
                });
                return;
              }
              resultStatusEl.textContent = '传阅已完成，祝你们玩得开心，游戏开始！';
              toast('身份确认完毕，游戏开始！', 'success', 2200);
            });
            replayBtn.addEventListener('click', () => {
              passIndex = 0;
              passStage = 'cover';
              renderPass();
            });
            return;
          }

          if (passStage === 'cover') {
            modalEl.innerHTML = `<div class="modal-head party-modal-head">
                <h3>${icon('lock')} 传阅发牌 · 第 ${passIndex + 1} / ${total} 位</h3>
                <button class="icon-btn" data-close aria-label="关闭">${icon('close')}</button>
              </div>
              <div class="modal-body party-pass-body">
                <div class="party-pass-cover">
                  <span class="party-pass-emoji">${cfg.emoji}</span>
                  <span class="eyebrow">PASS THE PHONE</span>
                  <h2>请把设备交给</h2>
                  <div class="party-pass-name">${escapeHtml(player.name)}</div>
                  <span class="party-pass-seat">${player.seat} 号位</span>
                  <p>确认周围没有其他玩家偷看后，再查看${state.mode === 'melee' ? '自己的武将牌' : '自己的身份牌'}。</p>
                  <button type="button" class="btn btn-primary btn-block" id="party-reveal-btn">${icon('eye')}<span>我准备好了，查看${state.mode === 'melee' ? '武将牌' : '身份'}</span></button>
                </div>
              </div>`;
            const revealBtn = modalEl.querySelector('#party-reveal-btn');
            revealBtn.addEventListener('click', () => {
              passStage = 'reveal';
              renderPass();
            });
            return;
          }

          const isLast = passIndex >= total - 1;
          const extraHtml = cfg.extra(player, players);
          modalEl.innerHTML = `<div class="modal-head party-modal-head">
              <h3>${icon('shield')} ${state.mode === 'melee' ? '武将牌' : '身份牌'} · ${escapeHtml(player.name)}</h3>
              <button class="icon-btn" data-close aria-label="关闭">${icon('close')}</button>
            </div>
            <div class="modal-body party-pass-body">
              <div class="party-pass-step">第 ${passIndex + 1} / ${total} 位 · 仅限本人查看，看完请立即传给下一位</div>
              ${roleCardHtml(player, extraHtml, generalHtml(player))}
              <div class="party-pass-actions">
                <button type="button" class="btn btn-primary btn-block" id="party-pass-next">
                  ${icon(isLast ? 'check' : 'next')}<span>${isLast ? '我记住了，完成发牌' : '我记住了，交给下一位'}</span>
                </button>
                <button type="button" class="btn btn-ghost btn-sm btn-block" id="party-pass-cover">
                  ${icon('lock')}<span>先遮住身份</span>
                </button>
              </div>
            </div>`;
          const nextBtn = modalEl.querySelector('#party-pass-next');
          const coverBtn = modalEl.querySelector('#party-pass-cover');
          nextBtn.addEventListener('click', () => {
            if (isLast) {
              passStage = 'done';
            } else {
              passIndex++;
              passStage = 'cover';
            }
            renderPass();
          });
          coverBtn.addEventListener('click', () => {
            passStage = 'cover';
            renderPass();
          });
        }

        renderPass();
      }

      function openHostModal() {
        if (!state.players || !state.players.length) return;
        modalOpen = false;
        activeOverlay = null;
        const players = state.players;
        const entries = countRoles(cfg.deck(players.length, state.mode));
        const rows = players.map((p) => `<div class="party-host-item tone-${p.role.tone || 'good'}">
            <span class="party-host-seat">${p.seat}</span>
            <div class="party-host-main">
              <div class="party-host-name">${escapeHtml(p.name)}</div>
              <div class="party-host-role">${p.role.emoji || ''} ${escapeHtml(p.role.name)}</div>
              ${p.general ? `<div class="party-host-general">${miniOrnamentHtml(findGeneral(p.general))}${icon('crown')} ${escapeHtml(generalBrief(p.general, p.role))}</div>` : ''}
            </div>
            <span class="party-host-camp">${escapeHtml(p.role.camp)}</span>
          </div>`).join('');
        const overlay = openModal(`
          <div class="modal-head">
            <h3>${icon('shield')} 主持人身份总览</h3>
            <button class="icon-btn" data-close aria-label="关闭">${icon('close')}</button>
          </div>
          <div class="modal-body party-host-body">
            <div class="party-warn">${icon('info')}<span>警告：此页会显示所有玩家的真实身份，请确保只有主持人可见，切勿让其他玩家看到屏幕！</span></div>
            <div class="party-host-summary">${icon('users')} ${players.length} 人局 · ${escapeHtml(campSummary(entries))}</div>
            ${cfg.id === 'avalon' ? `<div class="party-host-meta">${icon('info')} ${escapeHtml(cfg.previewMeta(players.length, false))}</div>` : ''}
            <div class="party-host-list">${rows}</div>
            <div class="modal-foot">
              <button type="button" class="btn btn-ghost" data-close>关闭总览</button>
            </div>
          </div>
        `, { className: 'modal-md party-host-modal' });
        if (!overlay) return;
        trackOverlay(overlay);
      }

      minusBtn.addEventListener('click', () => setCount(state.count - 1));
      plusBtn.addEventListener('click', () => setCount(state.count + 1));
      modeBtns.forEach((btn) => btn.addEventListener('click', () => setMode(btn.dataset.mode)));
      if (generalsInput) {
        generalsInput.addEventListener('change', () => {
          state.useGenerals = !!generalsInput.checked;
          previewEl.innerHTML = buildPreviewHtml(cfg, state.count, state.useGenerals, state.mode);
        });
      }

      dealBtn.addEventListener('click', () => {
        const names = parseNames(namesInput.value, state.count);
        applyDeal(names);
        openPassModal(0);
      });

      hostBtn.addEventListener('click', openHostModal);
      const flowBtn = page.querySelector('#party-werewolf-flow');
      if (flowBtn && cfg.id === 'werewolf') {
        flowBtn.addEventListener('click', () => {
          if (!state.players) return;
          openWerewolfFlow(state.players, {
            onHost: openHostModal,
            onRestart: () => {
              const names = state.players.map((p) => p.name);
              applyDeal(names);
              openPassModal(0);
            },
          });
        });
      }
      const avalonBtn = page.querySelector('#party-avalon-flow');
      if (avalonBtn && cfg.id === 'avalon') {
        avalonBtn.addEventListener('click', () => {
          if (!state.players) return;
          openAvalonFlow(state.players, {
            quests: avalonQuests(state.players.length),
            onRestart: () => {
              const names = state.players.map((p) => p.name);
              applyDeal(names);
              openPassModal(0);
            },
          });
        });
      }
      const sgsBtn = page.querySelector('#party-sanguosha-flow');
      if (sgsBtn && cfg.id === 'sanguosha') {
        sgsBtn.addEventListener('click', () => {
          if (!state.players) return;
          openSanguoshaFlow(state.players, {
            mode: state.mode,
            generalOf: (id) => findGeneral(id),
            onRestart: () => {
              const names = state.players.map((p) => p.name);
              applyDeal(names);
              openPassModal(0);
            },
          });
        });
      }
      reopenBtn.addEventListener('click', () => openPassModal(0));      redealBtn.addEventListener('click', () => {
        if (!state.players) return;
        const names = state.players.map((p) => p.name);
        applyDeal(names);
        openPassModal(0);
        toast('已重新洗牌并发牌', 'success', 1800);
      });
      resetBtn.addEventListener('click', () => {
        resultEl.hidden = true;
        setupEl.hidden = false;
        state.players = null;
        refreshSetup();
      });

      refreshSetup();
    },
    destroy() {
      if (modalOpen && activeOverlay && activeOverlay.isConnected) closeModal();
      modalOpen = false;
      activeOverlay = null;
    },
  };
}
