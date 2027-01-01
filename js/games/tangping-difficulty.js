// 躺平发育 · 难度档位
// 一整局只有一只猎梦，所以难度差异全部落在它身上：血量、拆房伤害、移速、回血速度，
// 再加一点开局金币。炮台 / 房门 / 床的数值不动，换难度不会改变建造手感。
// 单机（竞争 / 合作多人床）在开局前自选；联机由房主在大厅统一选，队友跟着房主打。

export const DIFFICULTIES = {
  easy: {
    id: 'easy',
    label: '简单',
    short: '简单',
    hint: '猎梦 −28% 血 · −20% 爪子 · 多 40 金币',
    desc: '猎梦血更薄、爪子更软、回血还慢，开局多 40 金币；第一次玩或想轻松躺平选这个。',
    bossHp: 0.72,
    bossAtk: 0.8,
    bossSpeed: 0.9,
    bossHeal: 0.85,
    gold: 40,
  },
  normal: {
    id: 'normal',
    label: '普通',
    short: '普通',
    hint: '标准数值 · 一直打到把猎梦打死',
    desc: '默认档位：猎梦每回一轮都会更厚更凶，铺好炮台、把它撤退时的最后一截血打光才算赢。',
    bossHp: 1,
    bossAtk: 1,
    bossSpeed: 1,
    bossHeal: 1,
    gold: 0,
  },
  hard: {
    id: 'hard',
    label: '噩梦',
    short: '噩梦',
    hint: '猎梦 +38% 血 · +20% 爪子 · 回血更快',
    desc: '猎梦血厚三成半、爪子更疼、回血更快，塔铺不满往往撑不到它被打死那一轮。',
    bossHp: 1.38,
    bossAtk: 1.2,
    bossSpeed: 1.06,
    bossHeal: 1.25,
    gold: 0,
  },
};

export const DIFFICULTY_ORDER = ['easy', 'normal', 'hard'];

export function difficultyOf(id) {
  return DIFFICULTIES[id] || DIFFICULTIES.normal;
}

export function difficultyLabel(id) {
  return difficultyOf(id).label;
}

export function difficultyGold(id) {
  return difficultyOf(id).gold || 0;
}

/**
 * 按难度缩放一波「猎梦」参数：血量 / 攻击 / 移速跟随难度倍率。
 * 波次数量、出手间隔、生成节奏保持房间规则算出来的值，换难度不改变建造手感。
 */
export function scaleWave(wave, difficulty = 'normal') {
  const d = difficultyOf(typeof difficulty === 'string' ? difficulty : (difficulty && difficulty.id));
  const src = wave || {};
  return {
    ...src,
    hp: Math.max(1, Math.round((src.hp || 1) * (d.bossHp || 1))),
    atk: Number(((src.atk || 0) * (d.bossAtk || 1)).toFixed(2)),
    speed: Number(((src.speed || 0) * (d.bossSpeed || 1)).toFixed(2)),
  };
}
