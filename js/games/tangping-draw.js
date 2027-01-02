// 躺平发育 Canvas 绘制层（本地与联机共用）
// 全部美术资源都是「预渲染贴图」：每个 sprite 只画一次到离屏 canvas，之后每帧只做 drawImage，
// 这样既能在高 DPI（canvas 实际 1600×1000）下保持清晰锐利，又把逐帧的矢量重绘成本降到最低。

import {
  W, H, DOOR_X, DOOR_Y, BED_X, BED_Y, LANE_L, LANE_R, JOIN_Y,
  doorMaxHp, bedMaxHp, gunRange, slowRange, bedMaxHpFor, bedMaxOf, bossStatsFor, slotHalf,
} from './tangping-engine.js';
import { bossTier, BOSS } from './tangping-boss.js';

// ---------- 贴图缓存 ----------

const SPRITE_SCALE = 3; // 贴图预渲染倍率（逻辑像素 → 贴图像素）
const spriteCache = new Map();

function sprite(key, w, h, paint, scale = SPRITE_SCALE) {
  const hit = spriteCache.get(key);
  if (hit) return hit;
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(w * scale));
  cv.height = Math.max(1, Math.round(h * scale));
  const g = cv.getContext('2d');
  g.scale(scale, scale);
  paint(g, w, h);
  const rec = { canvas: cv, w, h };
  spriteCache.set(key, rec);
  return rec;
}

// 以「左上角 (x, y) + 逻辑宽高」贴图
function blit(ctx, spr, x, y, w = spr.w, h = spr.h) {
  ctx.drawImage(spr.canvas, x, y, w, h);
}

// 以「中心点 + 尺寸」贴图，可旋转
function blitAt(ctx, spr, cx, cy, w = spr.w, h = spr.h, rot = 0, alpha = 1) {
  if (alpha <= 0) return;
  const oldAlpha = ctx.globalAlpha;
  if (alpha !== 1) ctx.globalAlpha = oldAlpha * alpha;
  if (!rot) {
    ctx.drawImage(spr.canvas, cx - w / 2, cy - h / 2, w, h);
  } else {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.drawImage(spr.canvas, -w / 2, -h / 2, w, h);
    ctx.restore();
  }
  if (alpha !== 1) ctx.globalAlpha = oldAlpha;
}

function rrPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function grad(g, x0, y0, x1, y1, stops) {
  const lg = g.createLinearGradient(x0, y0, x1, y1);
  for (const [p, c] of stops) lg.addColorStop(p, c);
  return lg;
}

function rg(g, x, y, r0, r1, stops) {
  const rgrad = g.createRadialGradient(x, y, r0, x, y, r1);
  for (const [p, c] of stops) rgrad.addColorStop(p, c);
  return rgrad;
}

// ---------- 背景（天空 / 通道 / 卧室 / 地板）----------

function paintBackground(g) {
  // 夜空
  g.fillStyle = grad(g, 0, 0, 0, H, [[0, '#070c19'], [0.5, '#0d1730'], [1, '#17233f']]);
  g.fillRect(0, 0, W, H);

  // 星野
  const stars = [
    [38, 30, 1.5, 0.5], [96, 74, 1.1, 0.35], [152, 26, 1.3, 0.4], [206, 62, 0.9, 0.3],
    [268, 38, 1.2, 0.5], [318, 88, 1.0, 0.28], [370, 24, 1.4, 0.42], [442, 66, 1.1, 0.32],
    [506, 30, 1.3, 0.45], [556, 92, 0.9, 0.25], [598, 44, 1.2, 0.38], [648, 24, 1.0, 0.3],
    [742, 70, 1.2, 0.34], [774, 34, 0.9, 0.28], [66, 118, 1.0, 0.24], [230, 112, 0.9, 0.22],
    [424, 106, 1.1, 0.26], [562, 126, 0.8, 0.2], [712, 112, 1.0, 0.24],
  ];
  for (const [sx, sy, sr, sa] of stars) {
    g.fillStyle = `rgba(226,232,240,${sa})`;
    g.beginPath();
    g.arc(sx, sy, sr, 0, Math.PI * 2);
    g.fill();
  }

  // 月亮（带环形山与光晕）
  g.fillStyle = rg(g, 692, 54, 10, 74, [[0, 'rgba(253,230,138,0.34)'], [0.45, 'rgba(253,230,138,0.12)'], [1, 'rgba(253,230,138,0)']]);
  g.beginPath();
  g.arc(692, 54, 74, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = rg(g, 686, 46, 2, 28, [[0, '#fef9c3'], [0.6, '#fde68a'], [1, '#f4cf6a']]);
  g.beginPath();
  g.arc(692, 54, 24, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(202,168,84,0.28)';
  g.beginPath();
  g.arc(684, 47, 5.5, 0, Math.PI * 2);
  g.arc(697, 62, 3.6, 0, Math.PI * 2);
  g.arc(699, 45, 2.4, 0, Math.PI * 2);
  g.fill();

  // 远景树影与教学楼轮廓
  g.fillStyle = 'rgba(9,16,32,0.85)';
  g.beginPath();
  g.moveTo(0, 148);
  g.lineTo(48, 130); g.lineTo(96, 146); g.lineTo(150, 128); g.lineTo(206, 144);
  g.lineTo(268, 126); g.lineTo(330, 142); g.lineTo(392, 128); g.lineTo(452, 144);
  g.lineTo(516, 126); g.lineTo(580, 142); g.lineTo(646, 128); g.lineTo(712, 144);
  g.lineTo(800, 128); g.lineTo(800, 176); g.lineTo(0, 176);
  g.closePath();
  g.fill();
  g.fillStyle = 'rgba(15,25,46,0.9)';
  g.fillRect(0, 168, W, 56);
  for (let i = 0; i < 26; i++) {
    const wx = 12 + i * 30;
    const on = (i * 7) % 5 < 2;
    g.fillStyle = on ? 'rgba(250,204,21,0.5)' : 'rgba(30,41,59,0.9)';
    g.fillRect(wx, 180, 12, 9);
    if (on) {
      g.fillStyle = 'rgba(250,204,21,0.14)';
      g.fillRect(wx - 2, 178, 16, 14);
    }
  }

  // 草地 / 场地底
  g.fillStyle = grad(g, 0, 190, 0, H, [[0, '#132034'], [0.6, '#141f36'], [1, '#101a2e']]);
  g.fillRect(0, 190, W, H - 190);

  // 两条通道 + 汇合走廊（石板路）
  const laneStops = [[0, 'rgba(148,163,184,0.20)'], [0.5, 'rgba(148,163,184,0.13)'], [1, 'rgba(148,163,184,0.17)']];
  const paintLane = (x, y, w, h, rr) => {
    g.fillStyle = grad(g, x, y, x, y + h, laneStops);
    rrPath(g, x, y, w, h, rr);
    g.fill();
    g.strokeStyle = 'rgba(191,219,254,0.16)';
    g.lineWidth = 1.6;
    g.stroke();
  };
  paintLane(LANE_L - 36, -12, 72, JOIN_Y + 46, 20);
  paintLane(LANE_R - 36, -12, 72, JOIN_Y + 46, 20);
  paintLane(LANE_L - 36, JOIN_Y - 36, LANE_R - LANE_L + 72, 72, 20);
  paintLane(DOOR_X - 36, JOIN_Y - 36, 72, DOOR_Y - JOIN_Y - 6, 16);
  // 门口台阶与门洞阴影：让房门像是嵌在墙里的开口，而不是漂在石板上
  g.fillStyle = rg(g, DOOR_X, DOOR_Y - 2, 20, 60, [[0, 'rgba(2,6,23,0.55)'], [0.6, 'rgba(2,6,23,0.28)'], [1, 'rgba(2,6,23,0)']]);
  rrPath(g, DOOR_X - 60, DOOR_Y - 26, 120, 46, 14);
  g.fill();
  g.fillStyle = grad(g, 0, DOOR_Y + 2, 0, DOOR_Y + 16, [[0, '#1f2b3f'], [1, '#111a2b']]);
  rrPath(g, DOOR_X - 50, DOOR_Y + 2, 100, 12, 4);
  g.fill();
  g.strokeStyle = 'rgba(191,219,254,0.22)';
  g.lineWidth = 1.2;
  rrPath(g, DOOR_X - 50, DOOR_Y + 2, 100, 12, 4);
  g.stroke();

  // 石板缝
  g.strokeStyle = 'rgba(148,163,184,0.18)';
  g.lineWidth = 1;
  for (let y = 20; y < JOIN_Y; y += 26) {
    g.beginPath(); g.moveTo(LANE_L - 32, y); g.lineTo(LANE_L + 32, y); g.stroke();
    g.beginPath(); g.moveTo(LANE_R - 32, y); g.lineTo(LANE_R + 32, y); g.stroke();
  }
  // 通道中线（残破的引导虚线）
  g.strokeStyle = 'rgba(191,219,254,0.13)';
  g.lineWidth = 2.4;
  g.setLineDash([9, 13]);
  g.beginPath();
  g.moveTo(LANE_L, 0); g.lineTo(LANE_L, JOIN_Y); g.lineTo(DOOR_X, JOIN_Y + 4);
  g.moveTo(LANE_R, 0); g.lineTo(LANE_R, JOIN_Y); g.lineTo(DOOR_X, JOIN_Y + 4);
  g.stroke();
  g.setLineDash([]);

  // 通道顶端的裂隙门（猛鬼出生点）
  for (const laneX of [LANE_L, LANE_R]) {
    g.fillStyle = rg(g, laneX, 2, 4, 40, [[0, 'rgba(139,92,246,0.40)'], [0.6, 'rgba(91,33,182,0.14)'], [1, 'rgba(91,33,182,0)']]);
    g.beginPath();
    g.ellipse(laneX, 2, 34, 26, 0, 0, Math.PI * 2);
    g.fill();
    // 门洞
    g.fillStyle = rg(g, laneX, 0, 2, 26, [[0, '#05070f'], [0.7, '#150a2c'], [1, '#2b1250']]);
    rrPath(g, laneX - 26, -20, 52, 34, 12);
    g.fill();
    g.strokeStyle = 'rgba(167,139,250,0.55)';
    g.lineWidth = 1.6;
    g.stroke();
    // 边缘尖刺
    g.strokeStyle = 'rgba(196,181,253,0.5)';
    g.lineWidth = 1.2;
    for (let i = 0; i < 5; i++) {
      const px = laneX - 20 + i * 10;
      g.beginPath();
      g.moveTo(px, 12);
      g.lineTo(px + 3, 4);
      g.stroke();
    }
  }

  // 卧室：木地板 + 地毯
  const roomTop = DOOR_Y + 10;
  g.fillStyle = grad(g, 0, roomTop, 0, H, [[0, 'rgba(58,44,34,0.92)'], [1, 'rgba(33,26,20,0.96)']]);
  g.fillRect(30, roomTop, W - 60, H - roomTop - 6);
  // 木纹
  g.strokeStyle = 'rgba(15,23,42,0.20)';
  g.lineWidth = 1;
  for (let y = roomTop + 12; y < H - 8; y += 14) {
    g.beginPath(); g.moveTo(30, y); g.lineTo(W - 30, y); g.stroke();
  }
  g.strokeStyle = 'rgba(120,90,66,0.16)';
  for (let i = 0; i < 14; i++) {
    const px = 40 + i * 56;
    g.beginPath(); g.moveTo(px, roomTop + 2); g.lineTo(px, H - 8); g.stroke();
  }
  // 地毯
  g.fillStyle = 'rgba(30,58,95,0.55)';
  rrPath(g, BED_X - 150, BED_Y - 62, 300, 130, 18);
  g.fill();
  g.strokeStyle = 'rgba(96,165,250,0.30)';
  g.lineWidth = 2;
  g.stroke();
  g.strokeStyle = 'rgba(96,165,250,0.14)';
  g.lineWidth = 1.2;
  rrPath(g, BED_X - 140, BED_Y - 52, 280, 110, 14);
  g.stroke();

  // 卧室墙角光晕
  g.fillStyle = rg(g, DOOR_X, roomTop + 10, 10, 210, [[0, 'rgba(250,204,21,0.10)'], [1, 'rgba(250,204,21,0)']]);
  g.fillRect(30, roomTop, W - 60, 220);

  // 落地灯（右下角，给卧室一点暖光）
  g.fillStyle = rg(g, 578, 424, 4, 62, [[0, 'rgba(251,191,36,0.26)'], [1, 'rgba(251,191,36,0)']]);
  g.beginPath();
  g.ellipse(578, 424, 62, 46, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#334155';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(578, 430); g.lineTo(578, 396);
  g.stroke();
  g.fillStyle = grad(g, 0, 380, 0, 401, [[0, '#fde68a'], [1, '#d97706']]);
  g.beginPath();
  g.moveTo(566, 400); g.lineTo(590, 400); g.lineTo(586, 380); g.lineTo(570, 380);
  g.closePath();
  g.fill();
  g.fillStyle = 'rgba(148,163,184,0.6)';
  g.beginPath();
  g.ellipse(578, 430, 9, 3.4, 0, 0, Math.PI * 2);
  g.fill();

  // 书包（左下角）
  g.fillStyle = 'rgba(2,6,23,0.35)';
  g.beginPath(); g.ellipse(244, 432, 22, 7, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = grad(g, 0, 402, 0, 432, [[0, '#1d4ed8'], [1, '#1e3a8a']]);
  rrPath(g, 222, 404, 44, 30, 10);
  g.fill();
  g.strokeStyle = 'rgba(2,6,23,0.5)';
  g.lineWidth = 1.4;
  g.stroke();
  g.fillStyle = '#0f172a';
  g.fillRect(236, 408, 16, 8);
  g.fillStyle = 'rgba(226,232,240,0.55)';
  g.fillRect(228, 418, 32, 2.4);

  // 地上摊着的练习册
  g.save();
  g.translate(268, 448);
  g.rotate(-0.22);
  g.fillStyle = '#e2e8f0';
  rrPath(g, 0, 0, 34, 24, 3);
  g.fill();
  g.strokeStyle = 'rgba(148,163,184,0.8)';
  g.lineWidth = 1;
  g.stroke();
  g.fillStyle = 'rgba(96,165,250,0.5)';
  g.fillRect(3, 3, 28, 3);
  g.restore();

  // 墙面（门所在的那堵墙）
  g.fillStyle = grad(g, 0, DOOR_Y - 16, 0, DOOR_Y + 6, [[0, '#1b2740'], [1, '#0d1526']]);
  g.fillRect(30, DOOR_Y - 16, W - 60, 22);
  g.strokeStyle = 'rgba(148,163,184,0.22)';
  g.lineWidth = 1;
  for (let x = 38; x < W - 34; x += 22) {
    g.beginPath(); g.moveTo(x, DOOR_Y - 15); g.lineTo(x, DOOR_Y + 5); g.stroke();
  }
  g.fillStyle = 'rgba(148,163,184,0.20)';
  g.fillRect(30, DOOR_Y + 4, W - 60, 2);

  // 墙体边缘高光
  g.strokeStyle = 'rgba(96,165,250,0.30)';
  g.lineWidth = 2;
  rrPath(g, 30, roomTop, W - 60, H - roomTop - 6, 10);
  g.stroke();

  // 暗角，让画面重心更集中
  g.fillStyle = rg(g, W / 2, H / 2, 240, 560, [[0, 'rgba(2,6,23,0)'], [0.55, 'rgba(2,6,23,0.12)'], [1, 'rgba(2,6,23,0.55)']]);
  g.fillRect(0, 0, W, H);
}

function bgLayer() {
  return sprite('bg', W, H, paintBackground, 2);
}

// ---------- 建造位 ----------

function slotSprite(selected, occupied) {
  const key = `slot:${selected ? 1 : 0}:${occupied ? 1 : 0}`;
  return sprite(key, 72, 72, (g) => {
    const S = 72;
    const x0 = 2, y0 = 2, d = S - 4, x1 = x0 + d, y1 = y0 + d;
    const rad = 9;
    // 格子底面（地板上的空地）
    g.fillStyle = occupied
      ? grad(g, 0, y0, 0, y1, [[0, 'rgba(20,32,52,0.95)'], [1, 'rgba(10,18,32,0.95)']])
      : grad(g, 0, y0, 0, y1, [[0, 'rgba(37,55,84,0.55)'], [1, 'rgba(17,28,47,0.5)']]);
    rrPath(g, x0, y0, d, d, rad);
    g.fill();
    // 方格：4×4 细分线
    g.strokeStyle = occupied ? 'rgba(148,163,184,0.14)' : 'rgba(148,163,184,0.32)';
    g.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const vx = x0 + (d * i) / 4;
      g.beginPath(); g.moveTo(vx, y0 + 4); g.lineTo(vx, y1 - 4); g.stroke();
      const hy = y0 + (d * i) / 4;
      g.beginPath(); g.moveTo(x0 + 4, hy); g.lineTo(x1 - 4, hy); g.stroke();
    }
    // 虚线边
    g.setLineDash([7, 5]);
    g.lineWidth = selected ? 2.6 : 1.8;
    g.strokeStyle = selected ? '#60a5fa' : (occupied ? 'rgba(148,163,184,0.45)' : 'rgba(147,197,253,0.6)');
    rrPath(g, x0 + 0.5, y0 + 0.5, d - 1, d - 1, rad);
    g.stroke();
    g.setLineDash([]);
    // 四角锚点
    g.strokeStyle = selected ? 'rgba(147,197,253,0.95)' : 'rgba(148,163,184,0.6)';
    g.lineWidth = 2.6;
    g.lineCap = 'round';
    const L = 10;
    for (const [ax, ay, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
      g.beginPath();
      g.moveTo(ax + sx * L, ay); g.lineTo(ax, ay); g.lineTo(ax, ay + sy * L);
      g.stroke();
    }
    if (selected) {
      g.fillStyle = rg(g, S / 2, S / 2, d * 0.34, d * 0.62, [[0, 'rgba(96,165,250,0)'], [1, 'rgba(96,165,250,0.26)']]);
      rrPath(g, x0 - 2, y0 - 2, d + 4, d + 4, rad + 2);
      g.fill();
    }
  });
}

function plusSprite() {
  return sprite('plus', 20, 20, (g) => {
    g.strokeStyle = 'rgba(203,213,225,0.85)';
    g.lineWidth = 3;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(10, 3); g.lineTo(10, 17);
    g.moveTo(3, 10); g.lineTo(17, 10);
    g.stroke();
  });
}

// ---------- 炮台 ----------

function gunBaseSprite(level) {
  return sprite(`gunbase:${level}`, 56, 56, (g) => {
    const cx = 28, cy = 28;
    // 地面投影
    g.fillStyle = rg(g, cx, cy + 6, 6, 24, [[0, 'rgba(2,6,23,0.55)'], [1, 'rgba(2,6,23,0)']]);
    g.beginPath(); g.ellipse(cx, cy + 7, 22, 12, 0, 0, Math.PI * 2); g.fill();
    // 八角基座
    g.fillStyle = grad(g, cx, cy - 18, cx, cy + 18, [[0, '#64748b'], [0.45, '#3f4c60'], [1, '#1e293b']]);
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const px = cx + Math.cos(a) * 17, py = cy + Math.sin(a) * 17;
      if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(15,23,42,0.85)';
    g.lineWidth = 1.6;
    g.stroke();
    // 甲板
    g.fillStyle = grad(g, cx, cy - 12, cx, cy + 12, [[0, '#94a3b8'], [1, '#475569']]);
    g.beginPath(); g.arc(cx, cy, 12.5, 0, Math.PI * 2); g.fill();
    // 铆钉
    g.fillStyle = 'rgba(226,232,240,0.65)';
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      g.beginPath(); g.arc(cx + Math.cos(a) * 14.2, cy + Math.sin(a) * 14.2, 1.3, 0, Math.PI * 2); g.fill();
    }
    // 等级配色灯（1 蓝 → 5 炽白）
    const tier = ['#60a5fa', '#38bdf8', '#a78bfa', '#fb923c', '#fef08a'][Math.max(0, Math.min(4, level - 1))];
    g.strokeStyle = tier;
    g.lineWidth = 2;
    g.beginPath(); g.arc(cx, cy, 12.5, 0, Math.PI * 2); g.stroke();
    g.fillStyle = tier;
    g.beginPath(); g.arc(cx, cy, 3.4, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.beginPath(); g.arc(cx - 1, cy - 1.2, 1.2, 0, Math.PI * 2); g.fill();
  });
}

// 炮管贴图：中心为旋转轴，向右为炮口方向
function gunBarrelSprite(level) {
  return sprite(`gunbarrel:${level}`, 46, 24, (g) => {
    const cy = 12;
    const len = 30 + Math.min(3, level - 1) * 2;
    // 炮管主体
    g.fillStyle = grad(g, 0, cy - 5, 0, cy + 5, [[0, '#e2e8f0'], [0.45, '#94a3b8'], [1, '#475569']]);
    rrPath(g, 6, cy - 5, len, 10, 4);
    g.fill();
    g.strokeStyle = 'rgba(15,23,42,0.8)';
    g.lineWidth = 1.2;
    g.stroke();
    // 炮口制退器
    g.fillStyle = grad(g, 0, cy - 6, 0, cy + 6, [[0, '#cbd5e1'], [1, '#334155']]);
    rrPath(g, 6 + len - 7, cy - 6.5, 8, 13, 3);
    g.fill();
    g.strokeStyle = 'rgba(15,23,42,0.75)';
    g.stroke();
    // 高光
    g.fillStyle = 'rgba(248,250,252,0.55)';
    g.fillRect(9, cy - 4, len - 6, 1.6);
    // 等级环（越高级炮管越亮）
    const tier = ['#60a5fa', '#38bdf8', '#a78bfa', '#fb923c', '#fef08a'][Math.max(0, Math.min(4, level - 1))];
    g.fillStyle = tier;
    g.fillRect(16, cy - 5.6, 3, 11.2);
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.fillRect(16, cy - 5.6, 3, 4);
  });
}

function muzzleSprite() {
  return sprite('muzzle', 34, 34, (g) => {
    const cx = 17, cy = 17;
    g.fillStyle = rg(g, cx, cy, 1, 17, [[0, 'rgba(255,255,220,0.95)'], [0.4, 'rgba(253,224,71,0.6)'], [1, 'rgba(253,224,71,0)']]);
    g.beginPath(); g.arc(cx, cy, 17, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const rad = i % 2 === 0 ? 11 : 4;
      const px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad;
      if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.closePath();
    g.fill();
  });
}

// ---------- 减速塔 ----------

function slowSprite(level) {
  return sprite(`slow:${level}`, 60, 60, (g) => {
    const cx = 30, cy = 30;
    // 寒气底座
    g.fillStyle = rg(g, cx, cy + 4, 4, 26, [[0, 'rgba(56,189,248,0.30)'], [1, 'rgba(56,189,248,0)']]);
    g.beginPath(); g.arc(cx, cy + 2, 26, 0, Math.PI * 2); g.fill();
    g.fillStyle = grad(g, cx, cy - 16, cx, cy + 18, [[0, 'rgba(224,242,254,0.95)'], [0.5, 'rgba(125,211,252,0.85)'], [1, 'rgba(2,132,199,0.85)']]);
    g.strokeStyle = 'rgba(8,47,73,0.7)';
    g.lineWidth = 1.4;
    // 冰晶主体（六棱）
    g.beginPath();
    g.moveTo(cx, cy - 18);
    g.lineTo(cx + 11, cy - 6);
    g.lineTo(cx + 11, cy + 8);
    g.lineTo(cx, cy + 18);
    g.lineTo(cx - 11, cy + 8);
    g.lineTo(cx - 11, cy - 6);
    g.closePath();
    g.fill();
    g.stroke();
    // 内部高光面
    g.fillStyle = 'rgba(255,255,255,0.45)';
    g.beginPath();
    g.moveTo(cx, cy - 16);
    g.lineTo(cx + 2.4, cy - 3);
    g.lineTo(cx + 9, cy - 4);
    g.closePath();
    g.fill();
    // 环绕冰锥
    const shards = 3 + Math.min(2, level - 1);
    for (let i = 0; i < shards; i++) {
      const a = (i / shards) * Math.PI * 2 + 0.4;
      const rx = cx + Math.cos(a) * 19, ry = cy + Math.sin(a) * 15;
      g.fillStyle = 'rgba(186,230,253,0.92)';
      g.beginPath();
      g.moveTo(rx, ry - 5);
      g.lineTo(rx + 3.2, ry + 2.5);
      g.lineTo(rx - 3.2, ry + 2.5);
      g.closePath();
      g.fill();
      g.strokeStyle = 'rgba(14,116,144,0.55)';
      g.lineWidth = 0.9;
      g.stroke();
    }
    // 核心冷光
    g.fillStyle = rg(g, cx, cy, 0.5, 9, [[0, 'rgba(255,255,255,0.95)'], [1, 'rgba(125,211,252,0)']]);
    g.beginPath(); g.arc(cx, cy, 9, 0, Math.PI * 2); g.fill();
  });
}

// ---------- 房门 ----------

function doorSprite(tier) {
  // tier: 0 完好 1 裂纹 2 破损 3 濒碎
  // 贴图是「正视图」的门板：78 宽 × 96 高，绘制时按底边对齐墙线，别再用 3:1 的扁条
  return sprite(`door:${tier}`, 78, 96, (g) => {
    const x = 6, y = 6, w = 66, h = 84;

    // 门洞投影
    g.fillStyle = 'rgba(2,6,23,0.62)';
    rrPath(g, x - 5, y - 5, w + 10, h + 11, 8);
    g.fill();

    // 石质门套
    g.fillStyle = grad(g, 0, y - 4, 0, y + h + 4, [[0, '#8a5a26'], [0.55, '#6b431c'], [1, '#391d09']]);
    rrPath(g, x - 4, y - 4, w + 8, h + 8, 7);
    g.fill();
    g.strokeStyle = 'rgba(18,10,4,0.85)';
    g.lineWidth = 1;
    g.stroke();

    // 门楣（横梁）
    g.fillStyle = grad(g, x - 6, y - 11, x + w + 6, y - 11, [[0, '#9a6528'], [1, '#5c3410']]);
    rrPath(g, x - 6, y - 11, w + 12, 10, 3);
    g.fill();
    g.strokeStyle = 'rgba(18,10,4,0.8)';
    g.stroke();

    // 门板
    g.fillStyle = grad(g, x, y, x, y + h, [[0, '#c4761d'], [0.5, '#9a4a10'], [1, '#6d3208']]);
    rrPath(g, x, y, w, h, 3.5);
    g.fill();
    g.strokeStyle = 'rgba(38,18,6,0.9)';
    g.lineWidth = 1.2;
    g.stroke();

    // 竖向木纹（门是立着的，纹路要上下走）
    g.strokeStyle = 'rgba(69,26,3,0.28)';
    g.lineWidth = 0.8;
    for (let i = 1; i < 7; i++) {
      const px = x + (w / 7) * i;
      g.beginPath();
      g.moveTo(px, y + 1.6);
      g.lineTo(px + (i % 2 ? 0.7 : -0.7), y + h - 1.6);
      g.stroke();
    }

    // 两块内凹门板
    for (const [py, ph] of [[y + 10, h * 0.4], [y + h * 0.56, h * 0.3]]) {
      g.fillStyle = 'rgba(55,24,5,0.26)';
      rrPath(g, x + 8, py, w - 16, ph, 3);
      g.fill();
      g.strokeStyle = 'rgba(255,214,150,0.18)';
      g.lineWidth = 0.9;
      rrPath(g, x + 8, py, w - 16, ph, 3);
      g.stroke();
    }

    // 上下铁箍
    g.fillStyle = 'rgba(71,85,105,0.92)';
    g.fillRect(x + 3, y + 4, w - 6, 3);
    g.fillRect(x + 3, y + h - 7, w - 6, 3);
    g.fillStyle = 'rgba(226,232,240,0.55)';
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      g.arc(x + 10 + k * 15, y + 5.5, 0.85, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.arc(x + 10 + k * 15, y + h - 5.5, 0.85, 0, Math.PI * 2);
      g.fill();
    }

    // 左侧合页（三枚）
    g.fillStyle = 'rgba(100,116,139,0.95)';
    for (let i = 0; i < 3; i++) {
      rrPath(g, x - 1, y + 10 + i * 28, 5, 6, 1.4);
      g.fill();
    }

    // 右侧把手 + 锁片
    g.fillStyle = '#b98a2e';
    rrPath(g, x + w - 12, y + h * 0.5 - 1.5, 9, 3, 1.5);
    g.fill();
    g.fillStyle = '#fbbf24';
    g.beginPath();
    g.arc(x + w - 6.5, y + h * 0.5, 2.4, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.beginPath();
    g.arc(x + w - 7.2, y + h * 0.5 - 0.8, 0.9, 0, Math.PI * 2);
    g.fill();

    // 猫眼
    g.fillStyle = 'rgba(15,23,42,0.85)';
    g.beginPath();
    g.arc(x + w * 0.5, y + 18, 1.2, 0, Math.PI * 2);
    g.fill();

    // 裂纹 / 破损
    if (tier >= 1) {
      g.strokeStyle = 'rgba(10,8,7,0.72)';
      g.lineWidth = 1.1;
      g.beginPath();
      g.moveTo(x + 14, y + 8);
      g.lineTo(x + 20, y + 20);
      g.lineTo(x + 14, y + 30);
      g.stroke();
      g.beginPath();
      g.moveTo(x + 52, y + 6);
      g.lineTo(x + 46, y + 18);
      g.lineTo(x + 52, y + 28);
      g.stroke();
    }
    if (tier >= 2) {
      g.fillStyle = 'rgba(10,8,7,0.66)';
      g.beginPath();
      g.moveTo(x + 28, y + 6);
      g.lineTo(x + 42, y + 16);
      g.lineTo(x + 34, y + 26);
      g.lineTo(x + 22, y + 14);
      g.closePath();
      g.fill();
      g.strokeStyle = 'rgba(10,8,7,0.8)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x + 42, y + 16); g.lineTo(x + 54, y + 10);
      g.moveTo(x + 34, y + 26); g.lineTo(x + 30, y + 40);
      g.stroke();
      // 破口透出的灯光
      g.fillStyle = 'rgba(251,191,36,0.32)';
      g.beginPath();
      g.moveTo(x + 29, y + 8);
      g.lineTo(x + 39, y + 15);
      g.lineTo(x + 31, y + 24);
      g.closePath();
      g.fill();
    }
    if (tier >= 3) {
      g.fillStyle = 'rgba(0,0,0,0.55)';
      g.beginPath();
      g.moveTo(x + 12, y + 8);
      g.lineTo(x + 24, y + 24);
      g.lineTo(x + 12, y + 40);
      g.lineTo(x + 4, y + 22);
      g.closePath();
      g.fill();
      g.fillStyle = 'rgba(248,113,113,0.5)';
      g.beginPath();
      g.arc(x + 50, y + 60, 4.4, 0, Math.PI * 2);
      g.fill();
      // 门板下缘豁口
      g.fillStyle = 'rgba(6,10,18,0.85)';
      g.beginPath();
      g.moveTo(x + w - 16, y + h);
      g.lineTo(x + w - 4, y + h - 16);
      g.lineTo(x + w, y + h);
      g.closePath();
      g.fill();
    }
  });
}

function doorBrokenSprite() {
  // 破门：同样是 78 宽 × 96 高的正视图，中间只剩门洞和残板
  return sprite('doorbroken', 78, 96, (g) => {
    const x = 6, y = 6, w = 66, h = 84;
    // 门洞：里面是卧室的暖光
    g.fillStyle = '#07101f';
    rrPath(g, x - 2, y - 2, w + 4, h + 4, 6);
    g.fill();
    g.fillStyle = rg(g, x + w / 2, y + h * 0.72, 3, 78, [[0, 'rgba(251,191,36,0.55)'], [0.55, 'rgba(180,83,9,0.18)'], [1, 'rgba(120,53,15,0)']]);
    rrPath(g, x - 2, y - 2, w + 4, h + 4, 6);
    g.fill();

    // 残留门套（石质）：左右立柱 + 断掉的门楣
    g.fillStyle = grad(g, 0, y - 6, 0, y + h + 6, [[0, '#334155'], [1, '#0f172a']]);
    rrPath(g, x - 5, y - 4, 9, h + 8, 4);
    g.fill();
    rrPath(g, x + w - 4, y - 4, 9, h + 8, 4);
    g.fill();
    rrPath(g, x - 5, y - 8, w * 0.42, 8, 3);
    g.fill();
    rrPath(g, x + w * 0.62, y - 8, w * 0.42 + 5, 8, 3);
    g.fill();
    g.strokeStyle = 'rgba(148,163,184,0.3)';
    g.lineWidth = 1.1;
    g.stroke();

    // 门板从左侧合页上斜挂着（没完全掉）
    g.save();
    g.translate(x - 1, y + 6);
    g.rotate(0.34);
    g.fillStyle = grad(g, 0, 0, 0, 34, [[0, '#a4530f'], [1, '#6a3008']]);
    rrPath(g, 0, 0, 18, 34, 3);
    g.fill();
    g.strokeStyle = 'rgba(38,18,6,0.85)';
    g.lineWidth = 1;
    g.stroke();
    g.fillStyle = 'rgba(100,116,139,0.95)';
    g.fillRect(2, 4, 5, 4);
    g.fillRect(2, 16, 5, 4);
    g.restore();

    // 门轴铆片
    g.fillStyle = 'rgba(100,116,139,0.9)';
    g.fillRect(x + 4, y + 8, 8, 3.6);

    // 断裂的木条从右上侧垂下
    g.fillStyle = '#78350f';
    for (const [bx, by, bw, bh, rot] of [[x + 42, y + 4, 6, 26, -0.24], [x + 50, y + 3, 5, 34, -0.12], [x + 22, y + 66, 11, 5, 0.5]]) {
      g.save();
      g.translate(bx, by);
      g.rotate(rot);
      g.fillRect(0, 0, bw, bh);
      g.restore();
    }

    // 地上散落的木屑
    g.fillStyle = '#92400e';
    for (const [bx, by, bw, bh, rot] of [[x + 16, y + h - 8, 14, 4, -0.18], [x + 34, y + h - 3, 11, 3.4, 0.12],
      [x + 48, y + h - 12, 13, 3.2, -0.1], [x + 40, y + h + 2, 8, 3, 0.3]]) {
      g.save();
      g.translate(bx, by);
      g.rotate(rot);
      g.fillRect(0, 0, bw, bh);
      g.restore();
    }
  });
}

// ---------- 床 ----------

// 床体：200×110，内部布局（左=床头）
//   木框 6..194 / 14..104    床垫 12..188 / 20..96
//   枕头 20..66 / 28..84     被子从 76 开始（被子是独立贴图，方便按血量换色）
function bedBaseSprite() {
  return sprite('bedbase', 200, 110, (g) => {
    // 地面投影
    g.fillStyle = rg(g, 100, 66, 20, 96, [[0, 'rgba(2,6,23,0.55)'], [1, 'rgba(2,6,23,0)']]);
    g.beginPath();
    g.ellipse(100, 74, 94, 42, 0, 0, Math.PI * 2);
    g.fill();
    // 床头板（略高出床垫）
    g.fillStyle = grad(g, 0, 6, 0, 60, [[0, '#a16207'], [0.5, '#854d0e'], [1, '#5b3208']]);
    rrPath(g, 4, 8, 26, 96, 10);
    g.fill();
    g.strokeStyle = 'rgba(41,20,8,0.75)';
    g.lineWidth = 1.6;
    g.stroke();
    // 床尾板
    g.fillStyle = grad(g, 0, 8, 0, 108, [[0, '#92400e'], [1, '#4a2409']]);
    rrPath(g, 172, 14, 26, 88, 10);
    g.fill();
    g.strokeStyle = 'rgba(41,20,8,0.75)';
    g.stroke();
    // 木框主体
    g.fillStyle = grad(g, 0, 16, 0, 106, [[0, '#7c4a22'], [0.6, '#5b3416'], [1, '#3f2413']]);
    rrPath(g, 8, 16, 186, 88, 12);
    g.fill();
    g.strokeStyle = 'rgba(28,16,8,0.8)';
    g.lineWidth = 1.8;
    g.stroke();
    // 床垫
    g.fillStyle = grad(g, 0, 22, 0, 94, [[0, '#f1f5f9'], [0.5, '#dbe3ee'], [1, '#a9b6c8']]);
    rrPath(g, 14, 22, 174, 74, 10);
    g.fill();
    g.strokeStyle = 'rgba(148,163,184,0.55)';
    g.lineWidth = 1;
    g.stroke();
    // 床单褶皱
    g.strokeStyle = 'rgba(148,163,184,0.35)';
    g.beginPath();
    g.moveTo(72, 30); g.quadraticCurveTo(120, 40, 180, 32);
    g.moveTo(72, 86); g.quadraticCurveTo(126, 76, 182, 84);
    g.stroke();
    // 枕头（凹形）
    g.fillStyle = grad(g, 0, 24, 0, 90, [[0, '#ffffff'], [0.6, '#eef2f7'], [1, '#c7d2e0']]);
    rrPath(g, 20, 28, 46, 56, 14);
    g.fill();
    g.strokeStyle = 'rgba(148,163,184,0.55)';
    g.lineWidth = 1.2;
    g.stroke();
    g.fillStyle = 'rgba(148,163,184,0.22)';
    g.beginPath();
    g.ellipse(43, 56, 13, 9, 0, 0, Math.PI * 2);
    g.fill();
  });
}

// 被子：112×70，左缘是翻折的被口
function blanketSprite(tier) {
  const cols = [
    ['#7dd3fc', '#3b82f6', '#1d4ed8'],
    ['#fdba74', '#f97316', '#c2410c'],
    ['#fca5a5', '#ef4444', '#991b1b'],
  ][Math.max(0, Math.min(2, tier))];
  return sprite(`blanket:${tier}`, 112, 70, (g) => {
    // 被面
    g.fillStyle = grad(g, 0, 0, 0, 70, [[0, cols[0]], [0.45, cols[1]], [1, cols[2]]]);
    rrPath(g, 8, 2, 102, 60, 12);
    g.fill();
    // 被子厚度（前沿）
    g.fillStyle = 'rgba(2,6,23,0.34)';
    rrPath(g, 8, 50, 102, 16, 10);
    g.fill();
    g.fillStyle = grad(g, 0, 50, 0, 66, [[0, cols[2]], [1, 'rgba(2,6,23,0.55)']]);
    rrPath(g, 8, 50, 102, 12, 9);
    g.fill();
    // 翻折的被口
    g.fillStyle = grad(g, 0, 0, 24, 0, [[0, cols[0]], [1, cols[1]]]);
    rrPath(g, 2, 4, 22, 56, 9);
    g.fill();
    g.strokeStyle = 'rgba(2,6,23,0.25)';
    g.lineWidth = 1.2;
    g.stroke();
    // 绗缝格纹
    g.strokeStyle = 'rgba(255,255,255,0.16)';
    g.lineWidth = 1.1;
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.moveTo(26 + i * 18, 6);
      g.lineTo(40 + i * 18, 52);
      g.stroke();
    }
    // 褶皱
    g.strokeStyle = 'rgba(255,255,255,0.26)';
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(26, 14); g.quadraticCurveTo(62, 22, 106, 13);
    g.moveTo(26, 34); g.quadraticCurveTo(66, 42, 106, 32);
    g.stroke();
    // 顶部亮边
    g.strokeStyle = 'rgba(255,255,255,0.4)';
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(12, 6);
    g.quadraticCurveTo(58, 1, 106, 8);
    g.stroke();
  });
}

// 躺着的学生：64×64，头部中心 (32,34)
function sleeperSprite() {
  return sprite('sleeper', 64, 64, (g) => {
    // 脖子 / 肩
    g.fillStyle = '#f5c6a0';
    g.beginPath();
    g.ellipse(34, 50, 13, 9, 0, 0, Math.PI * 2);
    g.fill();
    // 头
    g.fillStyle = grad(g, 22, 18, 40, 50, [[0, '#ffe0c2'], [1, '#f3c39c']]);
    g.beginPath();
    g.ellipse(32, 34, 14.5, 15, 0, 0, Math.PI * 2);
    g.fill();
    // 头发（睡觉压乱的刘海）
    g.fillStyle = grad(g, 0, 16, 0, 34, [[0, '#2b3444'], [1, '#161d27']]);
    g.beginPath();
    g.arc(32, 32, 14.8, Math.PI * 1.02, Math.PI * 2.02);
    g.quadraticCurveTo(46, 22, 40, 17);
    g.quadraticCurveTo(34, 12, 24, 17);
    g.quadraticCurveTo(18, 22, 17, 32);
    g.closePath();
    g.fill();
    // 呆毛
    g.strokeStyle = '#1f2733';
    g.lineWidth = 2.4;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(28, 17); g.quadraticCurveTo(24, 8, 31, 7);
    g.stroke();
    // 闭眼
    g.strokeStyle = '#4a3225';
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(23, 36); g.quadraticCurveTo(25.5, 38.6, 28, 36);
    g.moveTo(36, 36); g.quadraticCurveTo(38.5, 38.6, 41, 36);
    g.stroke();
    // 腮红 + 嘴
    g.fillStyle = 'rgba(244,114,182,0.32)';
    g.beginPath(); g.ellipse(22, 41, 3.6, 2.2, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(42, 41, 3.6, 2.2, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(120,72,50,0.7)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(30, 43); g.quadraticCurveTo(32, 44.6, 34, 43);
    g.stroke();
    // 睡觉的 Z
    g.fillStyle = 'rgba(191,219,254,0.92)';
    g.font = 'bold 9px system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText('z', 50, 20);
    g.font = 'bold 12px system-ui, sans-serif';
    g.fillText('Z', 55, 11);
  });
}

// ---------- emoji 版床与躺平小人（回到原版的观感） ----------

const EMOJI_FONT = (size) => `${Math.round(size)}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji","Segoe UI Symbol",system-ui,sans-serif`;

export function emojiGlyph(ctx, ch, x, y, size, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.font = EMOJI_FONT(size);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(ch, x, y);
  ctx.restore();
}

/**
 * emoji 版床：🛏️ 是床体，😴 是躺平的小人，💤/💰 是零碎的符号
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cx 床中心 x
 * @param {number} cy 床中心 y
 * @param {number} w 床宽（与旧贴图 200 宽对齐，用来算 emoji 字号与小人位置）
 */
export function drawEmojiBed(ctx, cx, cy, w, opts = {}) {
  const size = Math.max(46, opts.size || w * 0.9);
  const alpha = opts.alpha == null ? 1 : opts.alpha;
  const t = opts.time || 0;
  // flat：只把「床」压扁（多房版要把床塞进两格地板），床上的人（😴）保持原来比例，别跟着被压成饼
  const flat = Math.max(0.35, Math.min(1, opts.flat == null ? 1 : opts.flat));
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = rg(ctx, cx, cy + size * 0.3 * flat, size * 0.2, size * 0.6 * flat,
    [[0, 'rgba(2,6,23,0.45)'], [1, 'rgba(2,6,23,0)']]);
  ctx.beginPath();
  ctx.ellipse(cx, cy + size * 0.3 * flat, size * 0.52, size * 0.2 * flat, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  if (flat < 0.999) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, flat);
    ctx.translate(-cx, -cy);
    emojiGlyph(ctx, '🛏️', cx, cy, size, alpha);
    ctx.restore();
  } else {
    emojiGlyph(ctx, '🛏️', cx, cy, size, alpha);
  }
  const sleeperSize = opts.sleeperSize || size * 0.2;
  const sleepers = opts.sleepers || [{ x: cx - w * 0.27, y: cy + size * 0.03 - (1 - flat) * size * 0.16 }];
  for (const s of sleepers) emojiGlyph(ctx, '😴', s.x, s.y, sleeperSize, alpha);
  if (opts.zz === true && sleepers.length) {
    const head = sleepers[0];
    for (let i = 0; i < 2; i++) {
      const k = (t * 0.55 + i * 0.5) % 1;
      emojiGlyph(ctx, i ? 'Z' : 'z', head.x + sleeperSize * 0.9 + i * sleeperSize * 0.2,
        head.y - sleeperSize * 0.78 - k * sleeperSize * 0.3,
        sleeperSize * (0.34 + i * 0.12), alpha * (0.85 - k * 0.5));
    }
  }
  if (opts.coin) {
    const bob = Math.sin(t * 4) * 2;
    emojiGlyph(ctx, '💰',
      opts.coinX != null ? opts.coinX : cx + w * 0.34,
      (opts.coinY != null ? opts.coinY : cy - size * 0.4) + bob,
      opts.coinSize || Math.max(12, w * 0.13), alpha * 0.95);
  }
}

function coinSprite() {
  return sprite('coin', 18, 18, (g) => {
    g.fillStyle = rg(g, 9, 9, 1, 9, [[0, '#fef9c3'], [0.6, '#fbbf24'], [1, '#b45309']]);
    g.beginPath(); g.arc(9, 9, 8, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(146,64,14,0.8)';
    g.lineWidth = 1;
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.beginPath(); g.arc(6.4, 6.2, 2.6, 0, Math.PI * 2); g.fill();
  });
}

// ---------- 猛鬼 ----------

function hexA(hex, a) {
  const h = String(hex).replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

const GHOST_TIERS = [
  { body: ['#ffffff', '#e4edf9', '#93a6be'], eye: '#04060c', pupil: '#bfe6ff', glow: 'rgba(160,200,240,0.34)', brow: 0, mouth: 'o' },
  { body: ['#dff6ff', '#9fd2ea', '#4f8fae'], eye: '#03111a', pupil: '#7fe9ff', glow: 'rgba(90,200,236,0.42)', brow: 1, mouth: 'jag' },
  { body: ['#ece5ff', '#b7a4f4', '#5d46b4'], eye: '#0a0420', pupil: '#d5c2ff', glow: 'rgba(140,110,240,0.48)', brow: 2, mouth: 'jag' },
  { body: ['#ffe3e8', '#f096a8', '#ad2e49'], eye: '#1c020c', pupil: '#ffc2d0', glow: 'rgba(255,110,140,0.52)', brow: 2, mouth: 'fangs' },
];

function ghostTierFor(night, maxHp) {
  if (night >= 6) return 3;
  if (night >= 4) return 2;
  if (night >= 2) return 1;
  return maxHp > 60 ? 2 : 0;
}

// 猛鬼：64×80，底部中心 (32,68)
function ghostSprite(tier, variant, flash) {
  const key = `ghost:${tier}:${variant}:${flash ? 1 : 0}`;
  return sprite(key, 64, 80, (g) => {
    const t = GHOST_TIERS[Math.max(0, Math.min(3, tier))];
    const cx = 32;
    const bot = 68;
    const hy = bot - 43;
    const sway = (variant % 2 === 0 ? -1 : 1) * 2;
    const raw = t.body;
    const col = flash ? ['#ffffff', '#f4f7fd', '#dfe7f4'] : raw;
    const ink = flash ? 'rgba(28,38,58,0.55)' : 'rgba(6,11,20,0.42)';

    // 外发光
    g.fillStyle = rg(g, cx, hy + 2, 4, 32, [[0, flash ? 'rgba(255,255,255,0.5)' : t.glow], [1, 'rgba(0,0,0,0)']]);
    g.beginPath();
    g.arc(cx, hy + 2, 32, 0, Math.PI * 2);
    g.fill();

    // 轮廓：半圆头 + 收腰 + 破布下摆
    g.beginPath();
    g.moveTo(cx - 20, bot - 12);
    g.lineTo(cx - 20, hy);
    g.arc(cx, hy, 20, Math.PI, Math.PI * 2);
    g.lineTo(cx + 20, bot - 12);
    const xs = [cx + 20, cx + 11, cx + 2, cx - 7, cx - 15, cx - 20];
    const ys = [bot - 12, bot + 1, bot - 8, bot + 2, bot - 7, bot - 12];
    for (let i = 1; i < xs.length; i++) {
      const mx = (xs[i - 1] + xs[i]) / 2;
      g.quadraticCurveTo(mx + sway, (ys[i - 1] + ys[i]) / 2 + 5, xs[i], ys[i]);
    }
    g.closePath();

    // 填充：上亮下沉，下摆渐隐
    const bg = g.createLinearGradient(0, hy - 20, 0, bot + 4);
    bg.addColorStop(0, col[0]);
    bg.addColorStop(0.42, col[1]);
    bg.addColorStop(1, hexA(col[2], 0.9));
    g.fillStyle = bg;
    g.fill();
    g.strokeStyle = ink;
    g.lineWidth = 1.6;
    g.stroke();

    // 头顶受光 + 右侧暗部（做出体积）
    g.fillStyle = 'rgba(255,255,255,0.26)';
    g.beginPath();
    g.ellipse(cx - 8, hy - 8, 7, 9, -0.34, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = hexA(raw[2], 0.16);
    g.beginPath();
    g.ellipse(cx + 12, hy + 12, 9, 13, 0.2, 0, Math.PI * 2);
    g.fill();

    // 眼窝（深）+ 发光瞳
    const eyeY = hy - 1;
    [-1, 1].forEach((s) => {
      const ex = cx + s * 8.4;
      g.fillStyle = t.eye;
      g.beginPath();
      g.ellipse(ex, eyeY, 5.2, 6.8, s * 0.14, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = rg(g, ex, eyeY + 0.7, 0.4, 3.6, [[0, '#ffffff'], [0.34, t.pupil], [1, hexA(t.pupil, 0)]]);
      g.beginPath();
      g.arc(ex, eyeY + 0.7, 3.6, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.95)';
      g.beginPath();
      g.arc(ex - 1.1, eyeY - 1.5, 1, 0, Math.PI * 2);
      g.fill();
    });

    // 怒眉（高阶更狠）
    if (t.brow) {
      g.strokeStyle = t.eye;
      g.lineWidth = t.brow >= 2 ? 2.8 : 2.2;
      g.lineCap = 'round';
      const by = hy - 11;
      const tilt = t.brow >= 2 ? 4.6 : 3.2;
      g.beginPath();
      g.moveTo(cx - 13, by - 2.6);
      g.lineTo(cx - 4.6, by - 2.6 + tilt);
      g.moveTo(cx + 13, by - 2.6);
      g.lineTo(cx + 4.6, by - 2.6 + tilt);
      g.stroke();
    }

    // 凹陷的双颊
    g.fillStyle = hexA(raw[2], 0.22);
    [-1, 1].forEach((s) => {
      g.beginPath();
      g.ellipse(cx + s * 13, hy + 7, 3.4, 5.6, s * 0.16, 0, Math.PI * 2);
      g.fill();
    });

    // 嘴
    const my = hy + 8.5;
    if (t.mouth === 'o') {
      g.fillStyle = t.eye;
      g.beginPath();
      g.ellipse(cx, my, 3.8, 5, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = hexA(t.pupil, 0.28);
      g.beginPath();
      g.ellipse(cx, my + 1.2, 2.2, 3, 0, 0, Math.PI * 2);
      g.fill();
    } else {
      const w = t.mouth === 'fangs' ? 11 : 9;
      const h = t.mouth === 'fangs' ? 10.5 : 7.5;
      g.fillStyle = t.eye;
      g.beginPath();
      g.moveTo(cx - w, my - 2.6);
      g.quadraticCurveTo(cx, my + h + 3.5, cx + w, my - 2.6);
      g.quadraticCurveTo(cx, my + 1.2, cx - w, my - 2.6);
      g.closePath();
      g.fill();
      g.fillStyle = hexA(t.pupil, 0.16);
      g.beginPath();
      g.ellipse(cx, my + h * 0.4, w * 0.6, h * 0.3, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#ffffff';
      const teeth = t.mouth === 'fangs' ? 4 : 3;
      for (let i = 0; i < teeth; i++) {
        const tx = cx - w + 2 + (i * (2 * w - 4)) / (teeth - 1);
        const tw = t.mouth === 'fangs' ? 2.3 : 1.8;
        const th = 3.6 + (i % 2) * 1.5;
        g.beginPath();
        g.moveTo(tx - tw, my - 1.4);
        g.lineTo(tx + tw, my - 1.4);
        g.lineTo(tx, my - 1.4 + th);
        g.closePath();
        g.fill();
      }
    }

    // 下摆内侧暗线，把「身体」与「飘动的布」分开
    g.strokeStyle = hexA(raw[2], 0.3);
    g.lineWidth = 1.1;
    g.beginPath();
    g.moveTo(cx - 18, bot - 16);
    g.quadraticCurveTo(cx, bot - 11, cx + 18, bot - 16);
    g.stroke();
  });
}

function impactSprite() {
  return sprite('impact', 26, 26, (g) => {
    g.fillStyle = rg(g, 13, 13, 0.5, 13, [[0, 'rgba(255,255,255,0.95)'], [0.45, 'rgba(253,224,71,0.7)'], [1, 'rgba(253,224,71,0)']]);
    g.beginPath(); g.arc(13, 13, 13, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = 1.4;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      g.beginPath();
      g.moveTo(13 + Math.cos(a) * 4, 13 + Math.sin(a) * 4);
      g.lineTo(13 + Math.cos(a) * 10, 13 + Math.sin(a) * 10);
      g.stroke();
    }
  });
}

// ---------- 主绘制 ----------

export function drawTangpingScene(ctx, state) {
  const bg = bgLayer();
  blit(ctx, bg, 0, 0, W, H);

  drawAmbient(ctx, state);
  drawLanes(ctx, state);
  drawRoom(ctx, state);
  drawSlotsAndTowers(ctx, state);
  drawGhosts(ctx, state);
  drawEffects(ctx, state);
  drawFloats(ctx, state);
  drawBanner(ctx, state);
}

// 夜色氛围：月光光束、雾、萤火
function drawAmbient(ctx, state) {
  const t = state.time || 0;
  ctx.save();
  // 月光斜射
  const beam = ctx.createLinearGradient(660, 40, 300, 300);
  beam.addColorStop(0, 'rgba(253,230,138,0.10)');
  beam.addColorStop(1, 'rgba(253,230,138,0)');
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(660, 30);
  ctx.lineTo(716, 30);
  ctx.lineTo(380, 300);
  ctx.lineTo(250, 300);
  ctx.closePath();
  ctx.fill();
  // 低空薄雾
  const mist = ctx.createLinearGradient(0, 200, 0, 300);
  mist.addColorStop(0, 'rgba(148,163,184,0)');
  mist.addColorStop(0.5, 'rgba(148,163,184,0.07)');
  mist.addColorStop(1, 'rgba(148,163,184,0)');
  ctx.fillStyle = mist;
  ctx.fillRect(0, 200, W, 100);
  // 萤火
  for (let i = 0; i < 7; i++) {
    const a = t * 0.5 + i * 1.7;
    const px = 60 + ((i * 137) % 680) + Math.sin(a) * 22;
    const py = 210 + ((i * 83) % 80) + Math.cos(a * 0.8) * 12;
    const al = 0.25 + 0.25 * Math.sin(t * 2 + i);
    ctx.fillStyle = `rgba(253,230,138,${al.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(px, py, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// 通道地面：猛鬼出生裂隙的脉动
function drawLanes(ctx, state) {
  const t = state.time || 0;
  const pulse = 0.4 + 0.25 * Math.sin(t * 3);
  for (const laneX of [LANE_L, LANE_R]) {
    ctx.fillStyle = `rgba(167,139,250,${(0.06 + pulse * 0.10).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(laneX, 8, 26 + pulse * 8, 18 + pulse * 5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

// 墙体 + 房门
function drawRoom(ctx, state) {
  const doorMax = doorMaxHp(state.doorLevel);
  const ratio = Math.max(0, state.doorHp / doorMax);
  const tier = ratio > 0.75 ? 0 : ratio > 0.45 ? 1 : ratio > 0.18 ? 2 : 3;
  const spr = state.doorHp > 0 ? doorSprite(tier) : doorBrokenSprite();
  // 门贴图是正视图（78×96），按底边压在墙线上画，宽度固定，高度按原比例，不再拉成扁条
  const doorW = 92;
  const doorH = Math.round((doorW * spr.h) / spr.w);
  blitAt(ctx, spr, DOOR_X, DOOR_Y + 2 - doorH / 2, doorW, doorH);

  // 门血条（贴在门下方）
  if (state.doorHp > 0) {
    drawBar(ctx, DOOR_X - 52, DOOR_Y + 13, 104, 6, ratio, {
      low: ratio <= 0.25, mid: ratio <= 0.5,
    });
    label(ctx, `Lv.${state.doorLevel} 房门`, DOOR_X, DOOR_Y + 31, '#fde68a', 11);
  } else {
    label(ctx, '房门已破 · 可重装', DOOR_X, DOOR_Y + 31, '#f87171', 11);
  }

  // 床
  if (state.beds) {
    // 合作 · 一房多床：每张床自己的等级/血量/主人，拆掉的床只剩残骸
    const now = state.time || 0;
    for (const bed of state.beds) {
      const max = bedMaxOf(state, bed);
      const ratio = Math.max(0, bed.hp / max);
      const tier = ratio > 0.5 ? 0 : ratio > 0.25 ? 1 : 2;
      const w = bed.w;
      const h = bed.h;
      const labelY = bed.y + h * 0.5 - 8;
      if (!bed.alive) {
        drawEmojiBed(ctx, bed.x, bed.y, w, { alpha: 0.4, sleepers: [], zz: false, size: Math.max(46, w * 0.82) });
        label(ctx, `${bed.name} · 出局`, bed.x, labelY, '#f87171', 10);
        continue;
      }
      if (!bed.occupied) {
        drawEmojiBed(ctx, bed.x, bed.y, w, { alpha: 0.42, sleepers: [], zz: false, size: Math.max(46, w * 0.82) });
        label(ctx, '空床 · 待入住', bed.x, labelY, '#94a3b8', 10);
        continue;
      }
      drawEmojiBed(ctx, bed.x, bed.y, w, {
        time: now,
        sleeperSize: Math.max(18, w * 0.2),
        coin: true,
        coinX: bed.x + w * 0.34,
        coinY: bed.y - h * 0.34,
        coinSize: Math.max(12, w * 0.13),
      });
      drawBar(ctx, bed.x - w * 0.38, bed.y - h * 0.5 - 9, w * 0.76, 6, ratio, { low: ratio <= 0.25, mid: ratio <= 0.5 });
      label(ctx, `${bed.name} · Lv.${bed.level}`, bed.x, labelY, bed.color, 10);
      if (state.activeBed === bed.id) {
        ctx.save();
        ctx.strokeStyle = 'rgba(56,189,248,0.9)';
        ctx.lineWidth = 2;
        rrPath(ctx, bed.x - w * 0.5 - 3, bed.y - h * 0.5 - 3, w + 6, h + 6, 8);
        ctx.stroke();
        ctx.restore();
      }
    }
    return;
  }
  const bedMax = bedMaxHpFor(state, state.bedLevel);
  const bedRatio = Math.max(0, state.bedHp / bedMax);
  const bedTier = bedRatio > 0.5 ? 0 : bedRatio > 0.25 ? 1 : 2;
  const crew = state.coop && state.sleepers ? state.sleepers.length : 0;
  if (crew > 1) {
    // 合作 · 多人床：床跟着人数一起变宽，一排脑袋从被子里冒出来
    const bedW = 200 + 46 * (crew - 1);
    const bedH = 110 + 6 * (crew - 1);
    const inner = bedW * 0.58;
    const gap = crew > 1 ? inner / (crew - 1) : 0;
    const heads = [];
    for (let i = 0; i < crew; i++) heads.push({ x: BED_X - inner / 2 + gap * i, y: BED_Y - 6 });
    drawEmojiBed(ctx, BED_X, BED_Y + 2, bedW, {
      time: state.time || 0,
      sleeperSize: Math.min(46, bedW * 0.16),
      sleepers: heads,
      coin: true,
      coinX: BED_X + bedW * 0.36,
      coinY: BED_Y - 26,
      coinSize: 16,
    });
    // 同床名单
    const names = state.sleepers.map((p) => p.name).join(' · ');
    label(ctx, `👥 ${names}`, BED_X, BED_Y - 46, '#93c5fd', 11);
    drawBar(ctx, BED_X - bedW * 0.33, BED_Y + 62, bedW * 0.66, 8, bedRatio, { low: bedRatio <= 0.25, mid: bedRatio <= 0.5 });
    label(ctx, `多人床 Lv.${state.bedLevel} · ${Math.ceil(Math.max(0, state.bedHp))}/${bedMax} · ${crew} 人同床`, BED_X, BED_Y + 78, '#cbd5e1', 11);
    return;
  }
  drawEmojiBed(ctx, BED_X, BED_Y + 2, 200, {
    time: state.time || 0,
    sleeperSize: 34,
    coin: true,
    coinX: BED_X + 68,
    coinY: BED_Y - 30,
    coinSize: 16,
  });

  drawBar(ctx, BED_X - 66, BED_Y + 62, 132, 8, bedRatio, { low: bedRatio <= 0.25, mid: bedRatio <= 0.5 });
  label(ctx, `床 Lv.${state.bedLevel} · ${Math.ceil(Math.max(0, state.bedHp))}/${bedMax}`, BED_X, BED_Y + 78, '#cbd5e1', 11);
}

function drawBar(ctx, x, y, w, h, ratio, mode = {}) {
  ctx.fillStyle = 'rgba(2,6,23,0.78)';
  rrPath(ctx, x, y, w, h, h / 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(148,163,184,0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();
  const fill = Math.max(h * 0.6, w * Math.max(0, Math.min(1, ratio)));
  const c1 = mode.low ? '#f87171' : mode.mid ? '#fbbf24' : '#34d399';
  const c2 = mode.low ? '#b91c1c' : mode.mid ? '#d97706' : '#059669';
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, c1);
  g.addColorStop(1, c2);
  ctx.fillStyle = g;
  rrPath(ctx, x, y, fill, h, h / 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  rrPath(ctx, x + 1, y + 1, Math.max(0, fill - 2), Math.max(1, h * 0.4), h / 4);
  ctx.fill();
}

function label(ctx, text, x, y, color = '#cbd5e1', size = 11, weight = 'bold') {
  ctx.font = `${weight} ${size}px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(2,6,23,0.55)';
  ctx.fillText(text, x + 0.6, y + 0.6);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function drawSlotsAndTowers(ctx, state) {
  const t = state.time || 0;
  // 先画所有减速塔的范围，再画实体
  for (const slot of state.slots) {
    if (slot.tower && slot.tower.type === 'slow') {
      const r = slowRange(slot.tower.level);
      ctx.fillStyle = 'rgba(56,189,248,0.07)';
      ctx.beginPath(); ctx.arc(slot.x, slot.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(56,189,248,0.26)';
      ctx.setLineDash([6, 7]);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.setLineDash([]);
      // 范围内飘落的雪花
      for (let i = 0; i < 8; i++) {
        const a = t * 0.6 + i * 0.9;
        const rr2 = 14 + ((i * 37) % Math.max(18, r - 20));
        const px = slot.x + Math.cos(a) * rr2;
        const py = slot.y + Math.sin(a * 0.8 + i) * rr2 * 0.6;
        ctx.fillStyle = 'rgba(186,230,253,0.35)';
        ctx.beginPath(); ctx.arc(px, py, 1.4, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  for (const slot of state.slots) {
    const selected = state.selectedSlot === slot.id;
    const cell = slotHalf(slot) * 2;
    blitAt(ctx, slotSprite(selected, !!slot.tower), slot.x, slot.y, cell, cell);
    if (!slot.tower) {
      blitAt(ctx, plusSprite(), slot.x, slot.y, 18, 18, 0, 0.9);
      continue;
    }
    const tw = slot.tower;
    if (tw.type === 'gun') {
      blitAt(ctx, gunBaseSprite(tw.level), slot.x, slot.y);
      const angle = tw.angle == null ? -Math.PI / 2 : tw.angle;
      const recoil = (tw.recoil || 0) * 5;
      const bx = slot.x + Math.cos(angle) * -recoil;
      const by = slot.y + Math.sin(angle) * -recoil;
      blitAt(ctx, gunBarrelSprite(tw.level), bx, by, 46, 24, angle);
      if ((tw.recoil || 0) > 0.55) {
        blitAt(ctx, muzzleSprite(), bx + Math.cos(angle) * 30, by + Math.sin(angle) * 30, 26, 26, angle, tw.recoil);
      }
    } else {
      blitAt(ctx, slowSprite(tw.level), slot.x, slot.y);
    }
    // 等级徽章
    const badgeX = slot.x + 19, badgeY = slot.y - 19;
    ctx.fillStyle = 'rgba(2,6,23,0.75)';
    ctx.beginPath(); ctx.arc(badgeX, badgeY, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fde047';
    ctx.beginPath(); ctx.arc(badgeX, badgeY, 7.5, 0, Math.PI * 2); ctx.fill();
    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#1e293b';
    ctx.fillText(String(tw.level), badgeX, badgeY + 0.5);
  }

  // 选中炮台的射程圈
  if (state.selectedSlot != null) {
    const slot = state.slots.find((s) => s.id === state.selectedSlot);
    if (slot && slot.tower && slot.tower.type === 'gun') {
      ctx.strokeStyle = 'rgba(96,165,250,0.5)';
      ctx.setLineDash([5, 6]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(slot.x, slot.y, gunRange(slot.tower.level), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}

function drawGhosts(ctx, state) {
  const t = state.time || 0;
  for (const g of state.ghosts) {
    const isBoss = !!g.boss;
    const wob = Math.sin(t * 4.6 + g.wobble) * (isBoss ? 2.4 : 3.2);
    const bx = g.x + wob;
    const by = g.y;
    const tier = isBoss ? bossTier(g.level || state.night) : ghostTierFor(state.night, g.maxHp);
    const variant = Math.floor((g.wobble * 10) % 3);
    const spr = ghostSprite(tier, variant, g.flash > 0);
    const bob = Math.sin(t * 3 + g.wobble) * (isBoss ? 1.4 : 2);
    const back = isBoss ? 34 : 26;
    const fw = isBoss ? 92 : 64;
    const fh = isBoss ? 116 : 80;
    const healing = g.state === 'heal' || g.state === 'retreat';
    // 撤退 / 回血：紫光包裹，一眼就能看出它要缩回去了
    if (healing) {
      const glow = ctx.createRadialGradient(bx, by - back, 6, bx, by - back, 62);
      glow.addColorStop(0, 'rgba(167,139,250,0.45)');
      glow.addColorStop(1, 'rgba(167,139,250,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(bx, by - back, 62, 0, Math.PI * 2);
      ctx.fill();
    }
    blitAt(ctx, spr, bx, by - back + bob, fw, fh, 0, healing ? 0.86 : 1);
    // 血条：猎梦的是加宽 + 描边的 BOSS 血条，老板的压迫感靠它撑
    const ratio = Math.max(0, g.hp / g.maxHp);
    if (isBoss) {
      const bw = 92;
      const bxp = bx - bw / 2;
      const byp = by - back - fh / 2 - 16 + bob;
      ctx.fillStyle = 'rgba(2,6,23,0.72)';
      rrPath(ctx, bxp - 2, byp - 2, bw + 4, 12, 6);
      ctx.fill();
      drawBar(ctx, bxp, byp, bw, 8, ratio, { low: ratio <= 0.25, mid: ratio <= 0.5 });
      label(ctx, `猎梦 Lv.${g.level || state.night}${healing ? ' · 回血中' : ''}`, bx, byp - 12, healing ? '#c4b5fd' : '#e9d5ff', 11);
      if (ratio <= BOSS.retreatAt + 0.02 && !healing) {
        label(ctx, '要跑了！', bx, byp + 20, '#fca5a5', 11);
      }
      // 缩回裂隙里看不见本体时，在顶部给个回血提示
      if (healing && by < -14) {
        const glow = ctx.createRadialGradient(bx, 16, 4, bx, 16, 46);
        glow.addColorStop(0, 'rgba(167,139,250,0.5)');
        glow.addColorStop(1, 'rgba(167,139,250,0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(bx, 16, 46, 0, Math.PI * 2);
        ctx.fill();
        label(ctx, `猎梦在裂隙里回血 ${Math.round(ratio * 100)}%`, bx, 30, '#c4b5fd', 12);
      }
    } else {
      drawBar(ctx, bx - 16, by - 60 + bob, 32, 4, ratio, { low: ratio <= 0.25, mid: ratio <= 0.5 });
    }
    // 减速标记
    if (g.slowFactor < 1) {
      ctx.fillStyle = 'rgba(125,211,252,0.9)';
      ctx.font = '11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('❄', bx + (isBoss ? 34 : 24), by - 40);
    }
  }
}

function drawEffects(ctx, state) {
  for (const beam of state.beams) {
    const alpha = Math.max(0, beam.life / beam.max);
    const g = ctx.createLinearGradient(beam.x1, beam.y1, beam.x2, beam.y2);
    g.addColorStop(0, `rgba(253,224,71,${(alpha * 0.35).toFixed(3)})`);
    g.addColorStop(1, `rgba(254,240,138,${alpha.toFixed(3)})`);
    ctx.strokeStyle = g;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(beam.x1, beam.y1);
    ctx.lineTo(beam.x2, beam.y2);
    ctx.stroke();
    ctx.strokeStyle = `rgba(255,255,255,${(alpha * 0.8).toFixed(3)})`;
    ctx.lineWidth = 1;
    ctx.stroke();
    blitAt(ctx, impactSprite(), beam.x2, beam.y2, 24, 24, 0, alpha);
  }
}

function drawFloats(ctx, state) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const ft of state.floatTexts) {
    const a = Math.max(0, Math.min(1, ft.life));
    ctx.globalAlpha = a;
    ctx.font = 'bold 13px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = 'rgba(2,6,23,0.6)';
    ctx.fillText(ft.text, ft.x + 1, ft.y + 1);
    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, ft.x, ft.y);
  }
  ctx.globalAlpha = 1;
}

function drawBanner(ctx, state) {
  if (state.phase !== 'prep') return;
  const secs = Math.ceil(Math.max(0, state.prep));
  const boss = bossStatsFor(state, state.night);
  const w = 400, h = 82, x = W / 2 - w / 2, y = 12;
  ctx.fillStyle = 'rgba(8,15,30,0.86)';
  rrPath(ctx, x, y, w, h, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(96,165,250,0.5)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  // 顶部高光
  ctx.fillStyle = 'rgba(96,165,250,0.12)';
  rrPath(ctx, x + 2, y + 2, w - 4, h / 2, 14);
  ctx.fill();

  label(ctx, `第 ${state.night} 轮准备中 · ${secs} 秒`, W / 2, y + 22, '#fde68a', 19);
  label(ctx, `猎梦 ${Math.round(boss.hp)} 血 · 拆房 ${Math.round(boss.atk)}/下 · 掉到 ${Math.round(BOSS.retreatAt * 100)}% 会缩回去回血`, W / 2, y + 46, '#e2e8f0', 12, '600');
  label(ctx, '先把炮台与房门铺好，火力够猛才追得上它回血的速度', W / 2, y + 66, '#94a3b8', 11, '500');
}

// ---------- 供多人分房渲染复用（一口气导出，避免外部重复实现美术） ----------
export const TP_SPRITES = {
  sprite,
  blit,
  blitAt,
  rrPath,
  grad,
  rg,
  label,
  drawBar,
  slotSprite,
  plusSprite,
  gunBaseSprite,
  gunBarrelSprite,
  muzzleSprite,
  slowSprite,
  doorSprite,
  doorBrokenSprite,
  bedBaseSprite,
  blanketSprite,
  sleeperSprite,
  coinSprite,
  drawEmojiBed,
  emojiGlyph,
  slotHalf,
  ghostSprite,
  ghostTierFor,
  impactSprite,
};

