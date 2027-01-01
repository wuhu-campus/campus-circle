// 三国杀武将像素立绘（Q 版）：用 canvas 现场画 36×44 的像素半身像，导出 data URI
//
// 为什么用代码画而不是挂 PNG：
//  · 25 张立绘如果做成图片，包体积至少多几 MB，首屏/离线缓存都要跟着变重；
//  · 像素风的关键是「硬边 + 有限调色板」，代码里画能保证 25 张风格完全统一；
//  · 每张只有一千字节左右（data URI 直接内联在武将牌上），随手改参数就能重画。
//
// Q 版画法：头几乎和身子一样大（头 18 宽 vs 肩 18 宽，头高 19 vs 身 17），
// 圆脑袋 + 开过眼角的大眼睛 + 腮红 + 两颗牙的小嘴；身子只留圆肩、窄小臂和腰带，
// 最后做一遍外描边（每个空格子的 4 邻居里有颜色就描黑），得到像素画该有的硬轮廓。

const W = 36;
const H = 44;

// 通用色
const OUTLINE = '#1b1512';
const SKIN = '#f5cea6';
const SKIN_SHADE = '#e0ac82';
const EYE = '#2b2320';
const EYE_LIGHT = '#fdf6ee';
const MOUTH = '#b8493f';
const BLUSH = '#f0a2a2';
const METAL = '#9aa7b4';
const METAL_DARK = '#6d7a88';
const CLOTH_LIGHT = '#eef3f8';
const WOOD = '#7b5638';

// 势力主色（袍子基调）
const KINGDOM_ROBE = { 魏: '#3f5f8d', 蜀: '#8a3a35', 吴: '#2f7560', 群: '#725a37' };

// 每位武将的立绘参数：头饰 / 胡须 / 袍色 / 点缀色 / 兵器
const LOOKS = {
  // ---------------- 魏 ----------------
  caocao: { gear: 'crown', beard: 'goatee', robe: '#3f5f8d', accent: '#e2bd63', prop: 'sword', hair: '#2a211d', extra: 'jade' },
  simayi: { gear: 'scholar', beard: 'goatee', robe: '#3d5075', accent: '#93abcb', prop: 'fan', hair: '#4a4650', cap: '#565264', extra: 'streamer' },
  xiahoudun: { gear: 'helmet', beard: 'short', robe: '#35495f', accent: '#c23f3a', prop: 'spear', hair: '#2a211d', eyepatch: true, extra: 'scar' },
  zhangliao: { gear: 'helmet', beard: 'short', robe: '#3f5f8d', accent: '#cbd4dc', prop: 'spear', hair: '#2a211d', extra: 'faceMask' },
  xuchu: { gear: 'topknot', beard: 'full', robe: '#455571', accent: '#9a8a63', prop: 'axe', hair: '#2a211d', extra: 'tiger' },
  guojia: { gear: 'scholar', beard: 'none', robe: '#5f7898', accent: '#e6edf4', prop: 'scroll', hair: '#2a211d', face: '#f0d3b6', extra: 'scrollBelt' },
  zhenji: { gear: 'twinbun', beard: 'none', robe: '#7786b4', accent: '#cbb4e6', prop: 'fan', hair: '#2a211d', fem: true, extra: 'hairpin' },

  // ---------------- 蜀 ----------------
  liubei: { gear: 'crown', beard: 'long', robe: '#8a3a35', accent: '#e2bd63', prop: 'sword', hair: '#2a211d', extra: 'capelet' },
  guanyu: { gear: 'scholar', beard: 'long', robe: '#2f8452', accent: '#c8452f', prop: 'halberd', hair: '#2a211d', beardColor: '#332b27', cap: '#2a5c42', face: '#e6a184', extra: 'redFace' },
  zhangfei: { gear: 'helmet', beard: 'full', robe: '#4a4550', accent: '#9aa7b4', prop: 'spear', hair: '#3a322b', face: '#e8bd92', beardColor: '#3a322b', extra: 'angry' },
  zhugeliang: { gear: 'scholar', beard: 'none', robe: '#eef3fa', accent: '#7f9dc2', prop: 'fan', hair: '#2a211d', cap: '#bcd6ec', extra: 'streamer' },
  zhaoyun: { gear: 'helmet', beard: 'none', robe: '#a4bbd2', accent: '#eef3f8', prop: 'spear', hair: '#2a211d', extra: 'bluePlume' },
  machao: { gear: 'helmet', beard: 'none', robe: '#dde7f1', accent: '#c8452f', prop: 'spear', hair: '#4a4650', extra: 'tigerHelm' },
  huangyueying: { gear: 'twinbun', beard: 'none', robe: '#c9a24a', accent: '#725a37', prop: 'scroll', hair: '#2a211d', fem: true, extra: 'gear' },

  // ---------------- 吴 ----------------
  sunquan: { gear: 'crown', beard: 'goatee', robe: '#2f7560', accent: '#e2bd63', prop: 'sword', hair: '#2a211d', beardColor: '#5b4573', eyes: '#3f8f6a', extra: 'greenEye' },
  ganning: { gear: 'helmet', beard: 'goatee', robe: '#358a6d', accent: '#c8452f', prop: 'sword', hair: '#2a211d', extra: 'bell' },
  lvmeng: { gear: 'helmet', beard: 'short', robe: '#2f7560', accent: '#9aa7b4', prop: 'spear', hair: '#2a211d', extra: 'scrollBelt' },
  huanggai: { gear: 'helmet', beard: 'long', robe: '#2b6759', accent: '#bf8f4f', prop: 'axe', hair: '#d3d8d4', beardColor: '#d3d8d4', extra: 'redSash' },
  zhouyu: { gear: 'scholar', beard: 'none', robe: '#3a7ba5', accent: '#eef3f8', prop: 'sword', hair: '#2a211d', extra: 'ribbon' },
  daqiao: { gear: 'twinbun', beard: 'none', robe: '#8bc0b0', accent: '#eef3f8', prop: 'fan', hair: '#2a211d', fem: true, extra: 'hairpin' },
  luxun: { gear: 'scholar', beard: 'none', robe: '#45998a', accent: '#cbb4e6', prop: 'scroll', hair: '#2a211d', cap: '#3d6f66', extra: 'flame' },
  sunshangxiang: { gear: 'twinbun', beard: 'none', robe: '#e08a8a', accent: '#f7dfae', prop: 'bow', hair: '#2a211d', fem: true, extra: 'quiver' },

  // ---------------- 群 ----------------
  huatuo: { gear: 'topknot', beard: 'long', robe: '#8a7757', accent: '#9fb884', prop: 'gourd', hair: '#e0e4e0', beardColor: '#e0e4e0', extra: 'herb' },
  lvbu: { gear: 'wing', beard: 'short', robe: '#8a3f3f', accent: '#e8bd45', prop: 'halberd', hair: '#2a211d', extra: 'goldBand' },
  diaochan: { gear: 'veil', beard: 'none', robe: '#bd77ab', accent: '#f6dceb', prop: 'fan', hair: '#2a211d', fem: true, extra: 'veilPin' },
};
// ---------------------------------------------------------------------------
// 像素画布工具
// ---------------------------------------------------------------------------
function makeGrid() {
  return new Array(W * H).fill(null);
}

function put(grid, x, y, color) {
  const xi = Math.round(x);
  const yi = Math.round(y);
  if (xi < 0 || yi < 0 || xi >= W || yi >= H || !color) return;
  grid[yi * W + xi] = color;
}

function box(grid, x, y, w, h, color) {
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) put(grid, x + i, y + j, color);
  }
}

// 圆/椭圆填充：Q 版全靠圆，硬画出圆角会像方块人
function ellipse(grid, cx, cy, rx, ry, color, clip) {
  const yMin = clip && clip.yMin !== undefined ? clip.yMin : 0;
  const yMax = clip && clip.yMax !== undefined ? clip.yMax : H - 1;
  for (let y = yMin; y <= yMax; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (x + 0.5 - cx) / rx;
      const dy = (y + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1) put(grid, x, y, color);
    }
  }
}

// 外描边：空格子里只要四邻有颜色，就描成深色，像素画立刻「立」起来
function outline(grid) {
  const snapshot = grid.slice();
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (snapshot[y * W + x]) continue;
      const near = snapshot[(y - 1) * W + x] || snapshot[(y + 1) * W + x]
        || (x > 0 ? snapshot[y * W + x - 1] : null) || (x < W - 1 ? snapshot[y * W + x + 1] : null);
      if (near) grid[y * W + x] = OUTLINE;
    }
  }
  return grid;
}

// ---------------------------------------------------------------------------
// 身体：圆肩袍子 + 小手 + 交领 + 腰带
// ---------------------------------------------------------------------------
function drawBody(grid, look) {
  const robe = look.robe;
  const dark = shade(robe, -0.16);
  const darker = shade(robe, -0.32);

  // 袍身：一个压扁的椭圆，肩线自然圆下去
  ellipse(grid, 18, 32, 8.6, 13, robe, { yMin: 26 });
  // 两只小手（比肩膀略暗，缩在身侧更 Q）
  ellipse(grid, 10.4, 34, 3, 4.6, dark, { yMin: 29 });
  ellipse(grid, 25.6, 34, 3, 4.6, dark, { yMin: 29 });
  // 肩甲（甲胄武将）或圆披肩（文臣）
  if (look.gear === 'helmet' || look.gear === 'wing') {
    ellipse(grid, 12.2, 28.6, 3.6, 2.8, METAL, { yMin: 26 });
    ellipse(grid, 23.8, 28.6, 3.6, 2.8, METAL, { yMin: 26 });
    box(grid, 9, 30, 3, 1, METAL_DARK);
    box(grid, 24, 30, 3, 1, METAL_DARK);
  } else {
    ellipse(grid, 12.2, 28.8, 3.4, 2.4, shade(robe, 0.24), { yMin: 26 });
    ellipse(grid, 23.8, 28.8, 3.4, 2.4, shade(robe, 0.24), { yMin: 26 });
  }
  // 交领：窄 V 白领 + 领内暗部，读起来才是衣襟
  for (let i = 0; i < 4; i++) {
    put(grid, 17 - i, 26 + i, CLOTH_LIGHT);
    put(grid, 18 + i, 26 + i, CLOTH_LIGHT);
  }
  for (let i = 1; i < 4; i++) {
    for (let x = 18 - i; x <= 17 + i; x++) put(grid, x, 26 + i, darker);
  }
  // 腰带
  box(grid, 10, 34, 16, 1, look.accent);
  box(grid, 10, 35, 16, 1, shade(look.accent, -0.22));
  // 下摆压暗，收个圆边
  ellipse(grid, 18, 43, 8, 4, darker, { yMin: 40 });
}

// ---------------------------------------------------------------------------
// 头：圆脑袋 + 大眼 + 腮红 + 小嘴 + 胡须
// ---------------------------------------------------------------------------
function drawHead(grid, look) {
  const hair = look.hair || '#2a211d';
  const beardColor = look.beardColor || hair;
  const skin = look.face || SKIN;
  const skinShade = shade(skin, -0.14);

  // 后发（比脸大一圈，天然留出一圈头发边）
  ellipse(grid, 18, 17, 9.4, 9.6, hair, { yMax: 24 });
  // 脸
  ellipse(grid, 18, 17.6, 8, 8.4, skin);
  // 下颌阴影
  ellipse(grid, 18, 21.5, 6.4, 3.2, skinShade, { yMin: 21, yMax: 23 });

  // 眼睛：3×3 大眼 + 高光，Q 版的关键
  const eyeColor = look.eyes || EYE;
  box(grid, 13, 16, 3, 3, eyeColor);
  box(grid, 20, 16, 3, 3, eyeColor);
  put(grid, 13, 16, EYE_LIGHT), put(grid, 20, 16, EYE_LIGHT);
  put(grid, 15, 18, EYE_LIGHT), put(grid, 22, 18, EYE_LIGHT);
  // 眉毛
  if (look.fem) {
    box(grid, 13, 14, 2, 1, shade(hair, 0.28));
    box(grid, 21, 14, 2, 1, shade(hair, 0.28));
  } else {
    box(grid, 12, 14, 3, 1, shade(hair, 0.12));
    box(grid, 21, 14, 3, 1, shade(hair, 0.12));
  }
  // 腮红
  box(grid, 11, 20, 2, 1, BLUSH);
  box(grid, 23, 20, 2, 1, BLUSH);
  // 小嘴
  put(grid, 17, 21, MOUTH), put(grid, 18, 21, MOUTH);
  put(grid, 16, 20, MOUTH), put(grid, 19, 20, MOUTH);

  // 独眼：左眼罩一块黑布，加一条布带
  if (look.eyepatch) {
    box(grid, 11, 15, 6, 4, '#2f2f38');
    box(grid, 11, 15, 6, 1, '#41414d');
    box(grid, 9, 15, 2, 1, '#2f2f38');
    put(grid, 12, 16, '#41414d');
  }

  // 胡须（Q 版都很短，别遮住脸）
  const beard = look.beard || 'none';
  if (beard === 'long') {
    box(grid, 15, 22, 6, 2, beardColor);
    box(grid, 16, 24, 4, 3, beardColor);
    box(grid, 17, 27, 2, 2, beardColor);
    put(grid, 14, 21, beardColor), put(grid, 21, 21, beardColor);
  } else if (beard === 'full') {
    // 圆鬍：只围住下巴，嘴和腮红要露出来才可爱
    ellipse(grid, 18, 24, 4.6, 2.4, beardColor, { yMin: 22, yMax: 26 });
    put(grid, 15, 20, beardColor), put(grid, 16, 20, beardColor);
    put(grid, 19, 20, beardColor), put(grid, 20, 20, beardColor);
  } else if (beard === 'goatee') {
    box(grid, 17, 22, 2, 2, beardColor);
    put(grid, 16, 20, beardColor), put(grid, 19, 20, beardColor);
  } else if (beard === 'short') {
    box(grid, 15, 23, 6, 1, beardColor);
    box(grid, 16, 24, 4, 1, beardColor);
  }

  // 刘海：压住额头中间，圆脸才不显秃
  const fringe = shade(hair, 0.06);
  box(grid, 13, 11, 10, 1, fringe);
  box(grid, 12, 12, 3, 1, fringe);
  box(grid, 21, 12, 3, 1, fringe);
  put(grid, 17, 12, fringe), put(grid, 18, 12, fringe);
  // 鬓角
  put(grid, 10, 13, hair), put(grid, 10, 14, hair);
  put(grid, 25, 13, hair), put(grid, 25, 14, hair);
  // 长发（女性垂到肩膀，一眼和男性区分）
  if (look.fem) {
    box(grid, 9, 15, 1, 9, hair);
    box(grid, 26, 15, 1, 9, hair);
    box(grid, 9, 24, 1, 4, shade(hair, 0.14));
    box(grid, 26, 24, 1, 4, shade(hair, 0.14));
  }
}

// ---------------------------------------------------------------------------
// 头饰
// ---------------------------------------------------------------------------
function drawGear(grid, look) {
  const hair = look.hair || '#2a211d';
  const accent = look.accent;
  switch (look.gear) {
    case 'crown': {
      // 冕：一块小横板 + 一排玉珠
      box(grid, 10, 5, 16, 2, '#2d3640');
      box(grid, 11, 4, 14, 1, '#3d4855');
      box(grid, 10, 6, 16, 1, accent);
      for (let x = 10; x <= 25; x += 3) put(grid, x, 7, accent);
      break;
    }
    case 'helmet': {
      // 兜鍪：圆顶 + 红缨 + 护颊
      ellipse(grid, 18, 12, 9, 7, METAL, { yMax: 13 });
      box(grid, 9, 13, 18, 1, METAL_DARK);
      box(grid, 17, 3, 2, 3, accent);
      put(grid, 17, 2, shade(accent, 0.2)), put(grid, 18, 2, shade(accent, 0.2));
      box(grid, 9, 14, 2, 3, METAL_DARK);
      box(grid, 25, 14, 2, 3, METAL_DARK);
      break;
    }
    case 'wing': {
      // 吕布：兜鍪 + 两根雉鸡翎向上外张
      ellipse(grid, 18, 12, 9, 7, METAL, { yMax: 13 });
      box(grid, 9, 13, 18, 1, METAL_DARK);
      for (let i = 0; i < 10; i++) {
        const dx = Math.round(i * 0.75);
        const dy = Math.round(i * 1.0);
        put(grid, 16 - dx, 6 - dy, i % 3 === 2 ? shade(accent, -0.24) : accent);
        put(grid, 19 + dx, 6 - dy, i % 3 === 2 ? shade(accent, -0.24) : accent);
      }
      break;
    }
    case 'scholar': {
      // 纶巾：圆布帽 + 后侧飘带（布色可配，白巾/青巾/绛巾各不同）
      const cloth = look.cap || CLOTH_LIGHT;
      ellipse(grid, 18, 11, 8.6, 6.6, cloth, { yMax: 13 });
      box(grid, 10, 12, 16, 1, shade(cloth, -0.24));
      box(grid, 14, 9, 8, 1, shade(cloth, -0.12));
      box(grid, 25, 9, 2, 5, accent);
      break;
    }
    case 'topknot': {
      // 发髻
      ellipse(grid, 18, 9, 2.8, 3.2, hair);
      box(grid, 17, 6, 2, 1, shade(hair, 0.24));
      box(grid, 16, 11, 4, 1, accent);
      break;
    }
    case 'twinbun': {
      // 双环髻
      ellipse(grid, 11, 9, 2.8, 2.8, hair);
      ellipse(grid, 25, 9, 2.8, 2.8, hair);
      put(grid, 11, 8, shade(hair, 0.3)), put(grid, 25, 8, shade(hair, 0.3));
      box(grid, 13, 11, 10, 1, hair);
      box(grid, 20, 7, 3, 1, accent);
      break;
    }
    case 'veil': {
      // 头纱：罩住头顶，两侧垂下薄纱
      ellipse(grid, 18, 12, 9.2, 7, shade(accent, -0.06), { yMax: 13 });
      box(grid, 9, 10, 1, 9, shade(accent, -0.12));
      box(grid, 26, 10, 1, 9, shade(accent, -0.12));
      box(grid, 14, 7, 8, 1, shade(accent, 0.26));
      break;
    }
    default: {
      box(grid, 13, 11, 10, 2, hair);
    }
  }
}

// ---------------------------------------------------------------------------
// 手里/身边的器物（Q 版要小，别抢脸）
// ---------------------------------------------------------------------------
function drawProp(grid, look) {
  const accent = look.accent;
  switch (look.prop) {
    case 'spear': {
      box(grid, 30, 16, 1, 26, WOOD);
      box(grid, 29, 11, 3, 5, METAL);
      box(grid, 30, 8, 1, 3, shade(METAL, 0.24));
      box(grid, 29, 14, 3, 1, accent);
      break;
    }
    case 'halberd': {
      box(grid, 30, 16, 1, 26, WOOD);
      box(grid, 30, 9, 1, 6, METAL);
      box(grid, 27, 12, 3, 5, METAL);
      put(grid, 27, 12, null), put(grid, 27, 16, null);
      box(grid, 29, 14, 3, 1, accent);
      break;
    }
    case 'sword': {
      box(grid, 31, 20, 2, 14, METAL);
      box(grid, 30, 19, 4, 1, accent);
      box(grid, 30, 34, 4, 1, WOOD);
      put(grid, 31, 19, shade(METAL, 0.3));
      break;
    }
    case 'axe': {
      // 大斧：短柄 + 一侧厚斧刃
      box(grid, 30, 20, 1, 18, WOOD);
      box(grid, 27, 20, 3, 5, METAL);
      box(grid, 27, 24, 4, 1, METAL);
      box(grid, 26, 21, 1, 3, shade(METAL, 0.24));
      box(grid, 29, 25, 2, 1, accent);
      break;
    }
    case 'fan': {
      // 羽扇：小扇形举在腰侧，外沿用点缀色收边，白袍上才看得见
      const dim = shade(CLOTH_LIGHT, -0.16);
      box(grid, 27, 27, 5, 3, CLOTH_LIGHT);
      box(grid, 28, 30, 3, 3, CLOTH_LIGHT);
      box(grid, 27, 27, 5, 1, shade(accent, 0.1));
      box(grid, 27, 30, 1, 3, shade(accent, 0.1));
      box(grid, 31, 30, 1, 3, shade(accent, 0.1));
      box(grid, 28, 29, 3, 1, dim);
      box(grid, 29, 33, 1, 5, WOOD);
      break;
    }
    case 'bow': {
      // 弓：C 形弓臂 + 一条直弦
      put(grid, 30, 15, WOOD), put(grid, 31, 16, WOOD), put(grid, 31, 17, WOOD);
      put(grid, 32, 18, WOOD), put(grid, 32, 19, WOOD);
      put(grid, 32, 28, WOOD), put(grid, 32, 29, WOOD);
      put(grid, 31, 31, WOOD), put(grid, 31, 32, WOOD), put(grid, 30, 33, WOOD);
      put(grid, 32, 22, WOOD), put(grid, 32, 23, WOOD), put(grid, 32, 24, WOOD);
      put(grid, 33, 22, accent), put(grid, 33, 24, accent);
      box(grid, 29, 17, 1, 15, '#eceff2');
      break;
    }
    case 'gourd': {
      // 药葫芦
      box(grid, 27, 28, 5, 4, '#d0a94f');
      box(grid, 28, 32, 3, 4, '#d0a94f');
      box(grid, 27, 28, 2, 1, shade('#d0a94f', 0.3));
      box(grid, 28, 26, 2, 2, WOOD);
      break;
    }
    case 'scroll': {
      // 竹简卷轴
      box(grid, 27, 29, 5, 4, '#e9dfc7');
      box(grid, 27, 29, 5, 1, '#c9b892');
      box(grid, 27, 32, 5, 1, '#c9b892');
      box(grid, 25, 28, 2, 6, WOOD);
      box(grid, 32, 28, 2, 6, WOOD);
      break;
    }
    default:
      break;
  }
}

// ---------------------------------------------------------------------------
// 专属特征：每位武将都要有一件别人没有的东西，缩到 36px 也能认人
// ---------------------------------------------------------------------------
function drawExtra(grid, look) {
  const accent = look.accent;
  switch (look.extra) {
    case 'jade': {
      // 曹操：胸前玉带钩
      box(grid, 16, 31, 3, 2, '#8fd7c4');
      put(grid, 16, 31, '#dcf6ee');
      box(grid, 17, 33, 1, 1, '#5c9d8c');
      break;
    }
    case 'streamer': {
      // 司马懿 / 诸葛亮：巾后垂下的飘带
      const cloth = look.cap || CLOTH_LIGHT;
      box(grid, 26, 11, 1, 5, shade(cloth, -0.12));
      box(grid, 27, 15, 1, 3, shade(cloth, -0.24));
      break;
    }
    case 'eyepatch':
    case 'scar': {
      // 夏侯惇：眼罩下的一道疤
      put(grid, 16, 20, '#b07a5a'), put(grid, 17, 21, '#b07a5a');
      break;
    }
    case 'faceMask': {
      // 张辽：只护住下颌，嘴还露在外面
      box(grid, 13, 22, 10, 1, METAL);
      box(grid, 13, 23, 3, 1, METAL_DARK);
      box(grid, 20, 23, 3, 1, METAL_DARK);
      put(grid, 13, 21, METAL), put(grid, 22, 21, METAL);
      break;
    }
    case 'tiger': {
      // 许褚：虎纹披肩
      box(grid, 8, 29, 9, 2, '#d98a45');
      put(grid, 9, 29, '#3a2a1e'), put(grid, 12, 30, '#3a2a1e'), put(grid, 16, 29, '#3a2a1e');
      box(grid, 8, 31, 9, 1, '#b06c34');
      break;
    }
    case 'scrollBelt': {
      // 郭嘉 / 吕蒙：腰上别一卷书
      box(grid, 12, 32, 6, 2, '#efe5cd');
      box(grid, 12, 32, 6, 1, '#cdbb95');
      box(grid, 14, 32, 1, 2, accent);
      break;
    }
    case 'hairpin': {
      // 甄姬 / 大乔：发间珠钗
      box(grid, 23, 8, 2, 1, accent);
      put(grid, 25, 8, '#f7e6b8');
      put(grid, 23, 9, accent);
      break;
    }
    case 'capelet': {
      // 刘备：白色披领
      box(grid, 8, 30, 2, 7, CLOTH_LIGHT);
      box(grid, 26, 30, 2, 7, CLOTH_LIGHT);
      box(grid, 8, 36, 2, 1, shade(CLOTH_LIGHT, -0.16));
      box(grid, 26, 36, 2, 1, shade(CLOTH_LIGHT, -0.16));
      break;
    }
    case 'redFace': {
      // 关羽：面如重枣，额上再压一条绿巾边
      box(grid, 12, 13, 12, 1, shade(look.cap || '#2a5c42', 0.1));
      break;
    }
    case 'angry': {
      // 张飞：豹头环眼（白眼球包黑瞳）+ 斜挑怒眉 + 脸上刀疤
      box(grid, 12, 15, 4, 3, '#f8f3e8');
      box(grid, 20, 15, 4, 3, '#f8f3e8');
      box(grid, 13, 16, 2, 2, '#2b2320');
      box(grid, 21, 16, 2, 2, '#2b2320');
      put(grid, 13, 16, EYE_LIGHT), put(grid, 21, 16, EYE_LIGHT);
      const brow = shade(look.hair, 0.16);
      put(grid, 11, 14, brow), put(grid, 12, 14, brow), put(grid, 13, 15, brow);
      put(grid, 24, 14, brow), put(grid, 23, 14, brow), put(grid, 22, 15, brow);
      put(grid, 22, 19, '#c08a68'), put(grid, 23, 20, '#c08a68');
      break;
    }
    case 'bluePlume': {
      // 赵云：银盔上的蓝缨
      box(grid, 17, 3, 2, 3, '#5a8fd0');
      put(grid, 16, 4, '#86b6ea'), put(grid, 19, 4, '#86b6ea');
      break;
    }
    case 'tigerHelm': {
      // 马超：白狮盔两侧的虎耳，比头盔亮一档才看得出
      box(grid, 8, 8, 2, 4, '#fdfeff');
      box(grid, 26, 8, 2, 4, '#fdfeff');
      put(grid, 8, 7, '#e3e9f1'), put(grid, 27, 7, '#e3e9f1');
      put(grid, 9, 10, '#c9d3df'), put(grid, 26, 10, '#c9d3df');
      break;
    }
    case 'gear': {
      // 黄月英：肩上转着的机关木轮
      const wood = '#a9743c';
      put(grid, 30, 25, wood), put(grid, 31, 26, wood), put(grid, 32, 25, wood);
      put(grid, 29, 27, wood), put(grid, 30, 28, wood), put(grid, 32, 27, wood);
      put(grid, 31, 29, wood), put(grid, 31, 27, '#e6c983');
      break;
    }
    case 'greenEye': {
      // 孙权：碧眼儿 + 紫髯，眼睛里再点一颗绿光
      put(grid, 14, 17, '#8fe0b4'), put(grid, 21, 17, '#8fe0b4');
      break;
    }
    case 'bell': {
      // 甘宁：腰间一串铃铛
      box(grid, 23, 36, 2, 2, '#e8c05a');
      put(grid, 23, 36, '#fff2bd');
      put(grid, 22, 37, '#e8c05a');
      break;
    }
    case 'redSash': {
      // 黄盖：胸前斜挂的红布（苦肉那把火气）
      box(grid, 10, 29, 2, 7, '#c8452f');
      box(grid, 9, 30, 1, 5, '#a33125');
      put(grid, 11, 28, '#a33125'), put(grid, 10, 29, '#e07a63');
      box(grid, 9, 36, 4, 1, '#a33125');
      break;
    }
    case 'ribbon': {
      // 周瑜：身后飘的红绸带
      box(grid, 26, 26, 1, 8, '#c8452f');
      box(grid, 27, 33, 1, 3, '#a33125');
      break;
    }
    case 'flame': {
      // 陆逊：肩头一簇火（夷陵那把火）
      put(grid, 25, 26, '#f0a03c'), put(grid, 26, 25, '#e8742b');
      put(grid, 25, 27, '#ffe3a6'), put(grid, 24, 27, '#e8742b');
      break;
    }
    case 'quiver': {
      // 孙尚香：背后箭袋，露三支箭羽
      box(grid, 8, 29, 3, 7, '#8a5a3a');
      box(grid, 8, 29, 3, 1, '#a5714a');
      put(grid, 9, 28, accent), put(grid, 10, 28, accent), put(grid, 11, 28, accent);
      break;
    }
    case 'herb': {
      // 华佗：腰间药囊
      box(grid, 8, 32, 3, 4, '#cfdcc2');
      box(grid, 9, 31, 1, 1, '#c8452f');
      put(grid, 8, 33, '#a9bd9a');
      break;
    }
    case 'goldBand': {
      // 吕布：束发金冠圈
      box(grid, 11, 12, 14, 1, accent);
      put(grid, 18, 11, shade(accent, 0.3));
      break;
    }
    case 'veilPin': {
      // 貂蝉：眉心花钿
      put(grid, 18, 14, '#c8452f');
      put(grid, 17, 14, '#e39a4e'), put(grid, 19, 14, '#e39a4e');
      break;
    }
    default:
      break;
  }
}

// 颜色明暗微调：amt > 0 变亮，< 0 变暗
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  if (amt >= 0) {
    r = Math.round(r + (255 - r) * amt);
    g = Math.round(g + (255 - g) * amt);
    b = Math.round(b + (255 - b) * amt);
  } else {
    r = Math.round(r * (1 + amt));
    g = Math.round(g * (1 + amt));
    b = Math.round(b * (1 + amt));
  }
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------------------
// 组装 + 导出
// ---------------------------------------------------------------------------
const cache = new Map();

function lookFor(id, kingdom) {
  const look = LOOKS[id];
  if (look) return look;
  // 没登记过的武将：用势力色给一个通用像，保证不会空着
  return {
    gear: 'topknot', beard: 'none', robe: KINGDOM_ROBE[kingdom] || '#5f6b7c', accent: '#93abcb', prop: 'none', hair: '#2a211d',
  };
}

export function portraitDataUrl(id, kingdom) {
  const key = String(id || '') + '|' + String(kingdom || '');
  const hit = cache.get(key);
  if (hit !== undefined) return hit;

  const look = lookFor(String(id || ''), kingdom);
  const grid = makeGrid();
  drawBody(grid, look);
  drawHead(grid, look);
  drawGear(grid, look);
  drawProp(grid, look);
  drawExtra(grid, look);
  outline(grid);

  let url = '';
  try {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx2d = canvas.getContext('2d');
    const img = ctx2d.createImageData(W, H);
    for (let i = 0; i < grid.length; i++) {
      const color = grid[i];
      if (!color) continue;
      const n = parseInt(color.slice(1), 16);
      img.data[i * 4] = (n >> 16) & 255;
      img.data[i * 4 + 1] = (n >> 8) & 255;
      img.data[i * 4 + 2] = n & 255;
      img.data[i * 4 + 3] = 255;
    }
    ctx2d.putImageData(img, 0, 0);
    url = canvas.toDataURL('image/png');
  } catch (_) {
    url = '';
  }

  cache.set(key, url);
  return url;
}

// 武将牌上用的立绘标签；画不出来（无 canvas）时返回空串，牌面其余部分照常显示
export function portraitHtml(ref, className = 'sgs-portrait') {
  const id = ref && typeof ref === 'object' ? ref.id : ref;
  const kingdom = ref && typeof ref === 'object' ? ref.kingdom : '';
  const url = portraitDataUrl(id, kingdom);
  if (!url) return '';
  return `<img class="${className}" src="${url}" width="${W}" height="${H}" alt="" decoding="async" aria-hidden="true">`;
}

// 给主持人的迷你头像（总览列表用）
export function miniPortraitHtml(ref) {
  return portraitHtml(ref, 'sgs-portrait sgs-portrait-sm');
}
