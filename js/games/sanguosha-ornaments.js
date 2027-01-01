// 武将名牌装饰：不画人物立绘，只在名字两侧生成成对的像素纹章（每位武将一套专属）
// 全部 12×12 像素栅格 → 内联 SVG（按行游程合并），整 2 倍放大、随牌面配色自适应

const SIZE = 12;

// main = 归属势力/本人主色，accent = 专属辅色，art = 纹章图形
const ORNAMENTS = {
  // ---------------- 魏 ----------------
  caocao: { main: '#3f5f8d', accent: '#e2bd63', art: 'jade' },
  simayi: { main: '#3d5075', accent: '#93abcb', art: 'fret' },
  xiahoudun: { main: '#35495f', accent: '#c23f3a', art: 'crescent' },
  zhangliao: { main: '#3f5f8d', accent: '#cbd4dc', art: 'spear' },
  xuchu: { main: '#455571', accent: '#9a8a63', art: 'tiger' },
  guojia: { main: '#5f7898', accent: '#e6edf4', art: 'scroll' },
  zhenji: { main: '#7786b4', accent: '#cbb4e6', art: 'bloom' },

  // ---------------- 蜀 ----------------
  liubei: { main: '#8a3a35', accent: '#e2bd63', art: 'twinblade' },
  guanyu: { main: '#2f8452', accent: '#c8452f', art: 'halberd' },
  zhangfei: { main: '#4a4550', accent: '#9aa7b4', art: 'serpent' },
  zhugeliang: { main: '#5f7fa6', accent: '#bcd6ec', art: 'fan' },
  zhaoyun: { main: '#6d8ba8', accent: '#eef3f8', art: 'silverlance' },
  machao: { main: '#8f9fb2', accent: '#c8452f', art: 'lionhelm' },
  huangyueying: { main: '#c9a24a', accent: '#725a37', art: 'gear' },

  // ---------------- 吴 ----------------
  sunquan: { main: '#2f7560', accent: '#e2bd63', art: 'eye' },
  ganning: { main: '#358a6d', accent: '#c8452f', art: 'bell' },
  lvmeng: { main: '#2f7560', accent: '#9aa7b4', art: 'bamboo' },
  huanggai: { main: '#2b6759', accent: '#bf8f4f', art: 'sash' },
  zhouyu: { main: '#3a7ba5', accent: '#eef3f8', art: 'ribbon' },
  daqiao: { main: '#8bc0b0', accent: '#eef3f8', art: 'roundfan' },
  luxun: { main: '#45998a', accent: '#cbb4e6', art: 'flame' },
  sunshangxiang: { main: '#e08a8a', accent: '#f7dfae', art: 'bow' },

  // ---------------- 群 ----------------
  huatuo: { main: '#8a7757', accent: '#9fb884', art: 'gourd' },
  lvbu: { main: '#8a3f3f', accent: '#e8bd45', art: 'plume' },
  diaochan: { main: '#bd77ab', accent: '#f6dceb', art: 'dian' },
};

// ---------- 12×12 栅格绘制工具 ----------
const index = (x, y) => y * SIZE + x;

function blank() {
  return new Array(SIZE * SIZE).fill(null);
}

function put(grid, x, y, color) {
  const cx = Math.round(x);
  const cy = Math.round(y);
  if (cx < 0 || cy < 0 || cx >= SIZE || cy >= SIZE) return;
  grid[index(cx, cy)] = color;
}

function clear(grid, cx, cy, r) {
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= r * r) grid[index(x, y)] = null;
    }
  }
}

function hLine(grid, x1, x2, y, color, thick = 1) {
  const from = Math.round(Math.min(x1, x2));
  const to = Math.round(Math.max(x1, x2));
  for (let y2 = Math.round(y); y2 < Math.round(y) + thick; y2++) {
    for (let x = from; x <= to; x++) put(grid, x, y2, color);
  }
}

function vLine(grid, x, y1, y2, color, thick = 1) {
  const from = Math.round(Math.min(y1, y2));
  const to = Math.round(Math.max(y1, y2));
  for (let x2 = Math.round(x); x2 < Math.round(x) + thick; x2++) {
    for (let y = from; y <= to; y++) put(grid, x2, y, color);
  }
}

function line(grid, x1, y1, x2, y2, color) {
  const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)) * 2;
  for (let i = 0; i <= steps; i++) {
    const t = steps ? i / steps : 0;
    put(grid, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, color);
  }
}

// 加粗斜线：同一条线画 thick 遍，逐遍右下偏移，得到 2~3px 的实心笔画
function stroke(grid, x1, y1, x2, y2, color, thick = 2) {
  for (let k = 0; k < thick; k++) line(grid, x1 + k * 0.75, y1 + k * 0.55, x2 + k * 0.75, y2 + k * 0.55, color);
}

function box(grid, x, y, w, h, color) {
  hLine(grid, x, x + w - 1, y, color);
  hLine(grid, x, x + w - 1, y + h - 1, color);
  vLine(grid, x, y, y + h - 1, color);
  vLine(grid, x + w - 1, y, y + h - 1, color);
}

function disc(grid, cx, cy, r, color) {
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= r * r) put(grid, x, y, color);
    }
  }
}

function ring(grid, cx, cy, r, color, weight = 0.55) {
  const outer = (r + weight) ** 2;
  const inner = (r - weight) ** 2;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = dx * dx + dy * dy;
      if (d <= outer && d >= inner) put(grid, x, y, color);
    }
  }
}

function arc(grid, cx, cy, r, a0, a1, color) {
  const steps = Math.max(28, Math.round(r * 14));
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    put(grid, cx + Math.cos(a) * r, cy + Math.sin(a) * r, color);
  }
}

// 圆角方块（印章风）
function chip(grid, x, y, w, h, color) {
  box(grid, x, y, w, h, color);
  put(grid, x, y, color);
  put(grid, x + w - 1, y, color);
  put(grid, x, y + h - 1, color);
  put(grid, x + w - 1, y + h - 1, color);
}

// ---------- 25 套专属纹章（笔画一律加粗，小尺寸下才立得住） ----------
const ART = {
  // 玉璧：宽边玉环 + 中心孔
  jade(g, m, a) { ring(g, 6, 6, 4.2, a, 1.35); disc(g, 6, 6, 0.9, m); },
  // 回纹章：双层方框 + 内方，司马家的案头纹
  fret(g, m, a) {
    box(g, 1, 1, 10, 10, a);
    box(g, 2, 2, 8, 8, a);
    box(g, 4, 4, 4, 4, m);
    put(g, 5, 5, m); put(g, 6, 5, m); put(g, 5, 6, m); put(g, 6, 6, m);
  },
  // 月牙：厚月牙 + 斜疤
  crescent(g, m, a) {
    // 眼罩：斜放的方罩 + 两侧绑带
    stroke(g, 4, 2, 8, 6, a, 3); stroke(g, 8, 2, 4, 6, a, 3);
    stroke(g, 1, 1, 10, 10, m, 2); stroke(g, 1, 10, 10, 1, m, 2);
    disc(g, 6, 5, 1.6, m);
  },
  // 长枪：枪杆 + 护手 + 枪缨
  spear(g, m, a) {
    // 面甲：整块铁护片 + 两道横护条
    box(g, 2, 2, 8, 8, m); box(g, 3, 3, 6, 6, m);
    hLine(g, 3, 8, 5, a, 2);
    hLine(g, 3, 8, 8, a, 1);
    put(g, 1, 6, m); put(g, 10, 6, m);
  },
  // 虎纹：肩甲上三道粗斑纹
  tiger(g, m, a) {
    hLine(g, 1, 10, 1, a, 2);
    [2, 5, 8].forEach((x) => vLine(g, x, 4, 10, m, 2));
    hLine(g, 1, 10, 10, m, 1);
  },
  // 书卷：卷轴两端加两行字
  scroll(g, m, a) {
    box(g, 2, 2, 8, 8, a);
    vLine(g, 1, 1, 10, m, 2);
    hLine(g, 4, 7, 4, m); hLine(g, 4, 7, 6, m); hLine(g, 4, 7, 8, m);
  },
  // 珠花：四向实心珠 + 花心
  bloom(g, m, a) {
    // 珠花：上下左右四瓣贴着花心
    [[5, 4], [7, 6], [5, 8], [3, 6]].forEach(([cx, cy]) => disc(g, cx + 0.5, cy + 0.5, 1.5, m));
    disc(g, 6, 6, 1.5, a);
    disc(g, 6, 6, 0.6, m);
  },
  // 双股剑：两把成对的剑
  twinblade(g, m, a) {
    // 双股剑：两把并立的剑（剑身 + 剑格）
    vLine(g, 3, 1, 7, m, 2); vLine(g, 7, 1, 7, a, 2);
    hLine(g, 1, 5, 8, m, 2); hLine(g, 5, 9, 8, a, 2);
    vLine(g, 3, 9, 10, m, 2); vLine(g, 7, 9, 10, a, 2);
  },
  // 偃月刀：刀杆 + 半月刃
  halberd(g, m, a) {
    // 偃月刀：月牙刃（实心挖口）+ 刀杆
    disc(g, 4.4, 4.4, 4.2, a);
    clear(g, 7.4, 4.4, 3.4);
    vLine(g, 8, 1, 10, m, 2);
    hLine(g, 6, 11, 9, m, 2);
  },
  // 蛇矛：矛身带蛇形纹
  serpent(g, m, a) {
    // 蛇矛：竖杆 + 蛇形矛头
    vLine(g, 6, 5, 11, m, 2);
    stroke(g, 3, 3, 6, 1, m, 2); stroke(g, 6, 1, 9, 3, m, 2); stroke(g, 9, 3, 6, 4, m, 2);
    put(g, 6, 0, a);
  },
  // 羽扇：扇面加五根扇骨
  fan(g, m, a) {
    // 羽扇：实心扇面 + 三根扇骨
    for (let y = 2; y <= 9; y++) {
      const half = Math.round((9 - y) * 0.7) + 1;
      hLine(g, 6 - half, 5 + half, y, m);
    }
    for (let k = -1; k <= 1; k++) line(g, 6, 9, 6 + k * 2.6, 2, a);
    vLine(g, 5, 9, 11, a, 2);
  },
  // 亮银枪：银杆 + 三缕白缨
  silverlance(g, m, a) {
    // 亮银枪：枪尖三角 + 长杆 + 白缨
    vLine(g, 5, 4, 11, m, 2);
    hLine(g, 4, 7, 1, a, 2);
    hLine(g, 5, 6, 2, a, 1);
    hLine(g, 2, 9, 6, a, 2);
  },
  // 白狮盔：盔顶 + 双耳 + 盔檐
  lionhelm(g, m, a) {
    // 白狮盔：厚盔顶 + 窄檐 + 双耳 + 红缨
    disc(g, 6, 8.4, 4.6, m);
    clear(g, 6, 11.2, 5.2);
    hLine(g, 2, 9, 9, m, 2);
    disc(g, 3, 3.4, 1.4, a); disc(g, 8, 3.4, 1.4, a);
    vLine(g, 5, 0, 3, a, 2);
  },
  // 机关轮：木轮 + 四齿 + 交叉辐条
  gear(g, m, a) {
    ring(g, 6, 6, 3.6, m, 1.1);
    [[5, 0], [5, 10], [0, 5], [10, 5]].forEach(([x, y]) => { put(g, x, y, m); put(g, x + 1, y, m); put(g, x, y + 1, m); });
    stroke(g, 4, 4, 8, 8, a, 1); stroke(g, 8, 4, 4, 8, a, 1);
    disc(g, 6, 6, 0.9, a);
  },
  // 碧眼：杏仁眼 + 碧瞳
  eye(g, m, a) {
    ring(g, 6, 6, 4, m, 0.75);
    disc(g, 6, 6, 1.7, a);
    disc(g, 6, 6, 0.7, m);
    hLine(g, 4, 7, 1, a, 2);
  },
  // 腰铃：铃身 + 铃舌 + 系点
  bell(g, m, a) {
    disc(g, 6, 7.4, 3.9, m);
    clear(g, 6, 11.4, 4.2);
    hLine(g, 2, 9, 7, m, 2);
    put(g, 5, 1, m); put(g, 6, 1, m);
    hLine(g, 5, 6, 9, a, 2);
  },
  // 竹简：三道简 + 编绳
  bamboo(g, m, a) {
    [1, 5, 9].forEach((x) => vLine(g, x, 2, 9, m, 2));
    hLine(g, 1, 10, 4, a); hLine(g, 1, 10, 7, a);
  },
  // 斜披红：两道粗斜布 + 结
  sash(g, m, a) {
    stroke(g, 1, 10, 8, 2, a, 3);
    stroke(g, 4, 11, 10, 4, m, 2);
    disc(g, 5.2, 6.4, 1.2, m);
  },
  // 红绸：粗 S 形绸带
  ribbon(g, m, a) {
    // 红绸：两道起伏的绸带
    for (let x = 0; x < SIZE; x++) {
      put(g, x, 3 + Math.round(1.6 * Math.sin(x / 1.9)), a);
      put(g, x, 4 + Math.round(1.6 * Math.sin(x / 1.9)), a);
      put(g, x, 8 + Math.round(1.6 * Math.sin(x / 1.9 + 1.6)), m);
      put(g, x, 9 + Math.round(1.6 * Math.sin(x / 1.9 + 1.6)), m);
    }
  },
  // 团扇：扇面 + 扇柄 + 扇箍
  roundfan(g, m, a) {
    disc(g, 6, 4.6, 4.2, m);
    arc(g, 6, 4.6, 2.6, -2.6, -0.5, a);
    hLine(g, 2, 9, 8, a, 2);
    vLine(g, 5, 9, 11, a, 2);
  },
  // 火苗：实心三重焰
  flame(g, m, a) {
    disc(g, 6, 8.4, 2.6, m);
    line(g, 6, 1, 3, 6, m); line(g, 6, 1, 8, 6, m);
    stroke(g, 6, 9, 5, 5, a, 1); stroke(g, 7, 9, 8, 5, a, 1);
    put(g, 5, 2, a);
  },
  // 弓：厚弓身 + 弓弦 + 箭
  bow(g, m, a) {
    // 弓：厚弓身（双弧）+ 弓弦
    arc(g, 10, 6, 6.4, Math.PI * 0.62, Math.PI * 1.38, m);
    arc(g, 9.2, 6, 5.6, Math.PI * 0.64, Math.PI * 1.36, m);
    vLine(g, 4, 1, 10, a);
    hLine(g, 4, 8, 6, a, 1);
    hLine(g, 2, 8, 5, a, 1);
    hLine(g, 2, 8, 7, a, 1);
  },
  // 药葫芦：双球 + 系带
  gourd(g, m, a) {
    disc(g, 6, 8.4, 3.1, m);
    disc(g, 6, 3.2, 2.1, m);
    hLine(g, 3, 8, 5, a, 2);
    put(g, 6, 0, a);
  },
  // 双雉翎：两根粗翎 + 金箍
  plume(g, m, a) {
    // 双雉翎：两根向上外翻的长翎 + 金箍
    stroke(g, 4, 10, 4, 3, a, 2); stroke(g, 4, 3, 1, 0, a, 2);
    stroke(g, 7, 10, 7, 3, a, 2); stroke(g, 7, 3, 10, 0, a, 2);
    hLine(g, 3, 8, 10, m, 2);
  },
  // 花钿：眉心四点花瓣 + 花心
  dian(g, m, a) {
    [[5, 1], [8, 4], [5, 7], [2, 4]].forEach(([x, y]) => {
      put(g, x, y, m); put(g, x + 1, y, m); put(g, x, y + 1, m); put(g, x + 1, y + 1, m);
    });
    disc(g, 5.5, 4.5, 1.1, a);
    hLine(g, 4, 7, 11, a);
  },
};

function artGrid(look) {
  const grid = blank();
  const draw = ART[look.art] || ART.jade;
  draw(grid, look.main, look.accent);
  return grid;
}

// 行游程合并成 SVG path，控制 DOM 体积
function rowsToPaths(grid) {
  const byColor = new Map();
  for (let y = 0; y < SIZE; y++) {
    let x = 0;
    while (x < SIZE) {
      const color = grid[index(x, y)];
      if (!color) { x += 1; continue; }
      let end = x;
      while (end + 1 < SIZE && grid[index(end + 1, y)] === color) end += 1;
      const w = end - x + 1;
      if (!byColor.has(color)) byColor.set(color, []);
      byColor.get(color).push(`M${x} ${y}h${w}v1h-${w}z`);
      x = end + 1;
    }
  }
  let markup = '';
  byColor.forEach((rects, color) => {
    markup += `<path fill="${color}" d="${rects.join('')}"/>`;
  });
  return markup;
}

const cache = new Map();

function svg(look, className) {
  const key = `${look.art}|${look.main}|${look.accent}|${className}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const markup = `<svg class="${className}" viewBox="0 0 ${SIZE} ${SIZE}" shape-rendering="crispEdges" aria-hidden="true">${rowsToPaths(artGrid(look))}</svg>`;
  cache.set(key, markup);
  return markup;
}

function lookOf(general) {
  return (general && ORNAMENTS[general.id]) || { main: '#64748b', accent: '#c8b06a', art: 'jade' };
}

// 牌面名牌：左右一对纹章夹住名字
export function nameOrnamentHtml(general, name) {
  const look = lookOf(general);
  return `<span class="sgs-nameplate">${svg(look, 'sgs-orn')}<b class="sgs-general-name">${name}</b>${svg(look, 'sgs-orn is-flip')}</span>`;
}

// 主持人总览行里的迷你纹章
export function miniOrnamentHtml(general) {
  const look = lookOf(general);
  return `<span class="sgs-orn-mini">${svg(look, 'sgs-orn')}</span>`;
}

export { ORNAMENTS };
