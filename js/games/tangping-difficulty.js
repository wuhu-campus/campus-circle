// 躺平发育 · 难度档位
// 单机（人机/单人）、竞争分房、合作多人床共用一套；只在「开局前」选择，
// 引擎侧的差异全部落在波次（数量/血量/攻击/速度）与开局金币上，塔与门的数值不动。

export const DIFFICULTIES = {
  easy: {
    id: 'easy',
    label: '简单',
    short: '简单',
    hint: '鬼 −30% · 血 −28% · 多 40 金币',
    desc: '鬼少三成、血薄三成，开局多 40 金币；第一次玩或想轻松躺平选这个。',
    count: 0.7,
    hp: 0.72,
    atk: 0.75,
    speed: 0.9,
    gold: 40,
  },
  normal: {
    id: 'normal',
    label: '普通',
    short: '普通',
    hint: '标准数值 · 6 夜守到底',
    desc: '默认档位：按当前平衡数值打，6 个夜晚要动脑铺塔才守得住。',
    count: 1,
    hp: 1,
    atk: 1,
    speed: 1,
    gold: 0,
  },
  hard: {
    id: 'hard',
    label: '噩梦',
    short: '噩梦',
    hint: '鬼 +35% · 血 +40% · 更凶',
    desc: '鬼多三成半、血厚四成、拆门更疼；塔铺不满基本撑不到第 6 夜。',
    count: 1.35,
    hp: 1.4,
    atk: 1.2,
    speed: 1.06,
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

// 把一个波次配置按难度缩放；普通档原样返回（不产生新对象，省得每帧都新建）
export function scaleWave(cfg, id) {
  const d = difficultyOf(id);
  if (d.id === 'normal') return cfg;
  return {
    ...cfg,
    count: Math.max(3, Math.round(cfg.count * d.count)),
    hp: Math.max(10, Math.round(cfg.hp * d.hp)),
    atk: Math.round(cfg.atk * d.atk * 10) / 10,
    speed: Math.round(cfg.speed * d.speed * 10) / 10,
  };
}
