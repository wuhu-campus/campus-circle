// 躺平发育 · 多人分房渲染
// 单房（联机）仍走 tangping-draw.js 的经典场景，这里只负责 2~4 人同屏的分列宿舍。
import { W, H, doorMaxHp, bedMaxHp, gunRange, slowRange, CORRIDOR_FLOOR, CORRIDOR_TOP } from './tangping-rooms-engine.js';
import { TP_SPRITES as S } from './tangping-draw.js';
import { bossTier } from './tangping-boss.js';

const {
  sprite, blit, blitAt, rrPath, grad, rg, label, drawBar,
  slotSprite, plusSprite, gunBaseSprite, gunBarrelSprite, muzzleSprite, slowSprite,
  doorSprite, doorBrokenSprite, bedBaseSprite, blanketSprite, sleeperSprite, coinSprite,
  drawEmojiBed, emojiGlyph, slotHalf,
  ghostSprite, ghostTierFor, impactSprite,
} = S;

const NEON = '#60a5fa';

// ---------- 背景：按人数切列烘焙一次 ----------
function multiBg(count) {
  return sprite(`mbg:${count}`, W, H, (g) => {
    // 夜色底
    g.fillStyle = grad(g, 0, 0, 0, H, [[0, '#080f1e'], [0.45, '#0b1426'], [1, '#0d1830']]);
    g.fillRect(0, 0, W, H);
    // 星点
    for (let i = 0; i < 40; i++) {
      const x = ((i * 197) % W) + 0.5;
      const y = ((i * 83) % 120) + 6;
      const a = 0.08 + ((i * 37) % 100) / 420;
      g.fillStyle = `rgba(226,232,240,${a.toFixed(3)})`;
      g.beginPath();
      g.arc(x, y, (i % 3 === 0) ? 1.1 : 0.7, 0, Math.PI * 2);
      g.fill();
    }

    const colW = W / count;
    const doorY = 292;
    for (let i = 0; i < count; i++) {
      const cx = colW * (i + 0.5);
      const left = i * colW;
      const laneW = Math.min(118, colW - 52);

      // 通道（猛鬼走廊）
      const laneGrad = grad(g, 0, -10, 0, doorY, [[0, '#101a2e'], [0.7, '#0e1728'], [1, '#111c30']]);
      g.fillStyle = laneGrad;
      rrPath(g, cx - laneW / 2, -12, laneW, doorY + 14, 14);
      g.fill();
      // 通道地砖横纹
      g.strokeStyle = 'rgba(148,163,184,0.10)';
      g.lineWidth = 1;
      for (let y = 12; y < doorY; y += 22) {
        g.beginPath();
        g.moveTo(cx - laneW / 2 + 6, y);
        g.lineTo(cx + laneW / 2 - 6, y);
        g.stroke();
      }
      // 通道两侧墙边
      g.strokeStyle = 'rgba(96,165,250,0.22)';
      g.lineWidth = 1.6;
      for (const sx of [cx - laneW / 2, cx + laneW / 2]) {
        g.beginPath();
        g.moveTo(sx, -8);
        g.lineTo(sx, doorY + 2);
        g.stroke();
      }

      // 通道两侧墙体（避免宽列时两侧发空）
      const wallL = left + 7;
      const wallR = left + colW - 7;
      const laneL = cx - laneW / 2;
      const laneR = cx + laneW / 2;
      for (const [wx, ww] of [[wallL, laneL - wallL], [laneR, wallR - laneR]]) {
        if (ww < 8) continue;
        g.fillStyle = grad(g, 0, 0, 0, doorY, [[0, '#0c1526'], [1, '#101a2d']]);
        rrPath(g, wx, -8, ww, doorY + 10, 8);
        g.fill();
        // 砖缝
        g.strokeStyle = 'rgba(148,163,184,0.07)';
        g.lineWidth = 1;
        for (let y = 6; y < doorY; y += 26) {
          g.beginPath();
          g.moveTo(wx + 3, y);
          g.lineTo(wx + ww - 3, y);
          g.stroke();
        }
        g.strokeStyle = 'rgba(96,165,250,0.10)';
        g.lineWidth = 1.4;
        rrPath(g, wx, -8, ww, doorY + 10, 8);
        g.stroke();
      }

      // 室内地面
      const fg = grad(g, 0, doorY, 0, H, [[0, '#141e33'], [0.5, '#101828'], [1, '#0b1220']]);
      g.fillStyle = fg;
      rrPath(g, left + 7, doorY - 4, colW - 14, H - doorY - 4, 12);
      g.fill();
      // 地板木纹
      g.strokeStyle = 'rgba(148,163,184,0.08)';
      g.lineWidth = 1;
      for (let y = doorY + 26; y < H - 10; y += 26) {
        g.beginPath();
        g.moveTo(left + 11, y);
        g.lineTo(left + colW - 11, y);
        g.stroke();
      }
      // 墙体高光
      g.strokeStyle = 'rgba(96,165,250,0.20)';
      g.lineWidth = 2;
      rrPath(g, left + 7, doorY - 4, colW - 14, H - doorY - 4, 12);
      g.stroke();

      // 列之间的隔断
      if (i < count - 1) {
        g.strokeStyle = 'rgba(148,163,184,0.16)';
        g.lineWidth = 1.4;
        g.setLineDash([7, 8]);
        g.beginPath();
        g.moveTo(left + colW, 0);
        g.lineTo(left + colW, H);
        g.stroke();
        g.setLineDash([]);
      }
    }

    // 整体暗角
    g.fillStyle = rg(g, W / 2, H / 2, 260, 560, [[0, 'rgba(2,6,23,0)'], [0.6, 'rgba(2,6,23,0.16)'], [1, 'rgba(2,6,23,0.62)']]);
    g.fillRect(0, 0, W, H);
  }, 2);
}

// ---------- 单个房间 ----------
function paintGrid(ctx, geom, active) {
  const g = geom.grid;
  if (!g) return;
  const { gx, gy, cell, cols, rows } = g;
  const gw = cell * cols;
  const gh = cell * rows;
  ctx.save();
  // 整张方格网只画一次：横竖格线都是连续的一根，不会因为逐格描边而出现双线
  ctx.strokeStyle = active ? 'rgba(147,197,253,0.30)' : 'rgba(147,197,253,0.20)';
  ctx.lineWidth = 1;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  for (let c = 1; c < cols; c++) {
    const x = gx + c * cell + 0.5;
    ctx.moveTo(x, gy);
    ctx.lineTo(x, gy + gh);
  }
  for (let r = 1; r < rows; r++) {
    const y = gy + r * cell + 0.5;
    ctx.moveTo(gx, y);
    ctx.lineTo(gx + gw, y);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  // 外框实线，把整块方格收齐
  ctx.strokeStyle = active ? 'rgba(147,197,253,0.5)' : 'rgba(147,197,253,0.32)';
  ctx.lineWidth = 1.4;
  rrPath(ctx, gx + 0.5, gy + 0.5, gw - 1, gh - 1, 6);
  ctx.stroke();
  ctx.restore();
}

function drawRoomBody(ctx, state, room) {
  const geom = room.geom;
  const t = state.time || 0;
  const active = state.activeRoom === room.id;

  // 自己的房：底部一条彩色地脚线
  ctx.fillStyle = room.color;
  ctx.globalAlpha = active ? 0.55 : 0.28;
  ctx.fillRect(geom.left + 9, H - 12, geom.colW - 18, 3);
  ctx.globalAlpha = 1;

  // 地板方格网先铺好，门/床/炮台都落在这张网的格子里
  paintGrid(ctx, geom, active);

  // 门：简约的一格宽横条，铺在墙线上（宽度=地板一格的宽度，高度按贴图原比例）
  const doorMax = doorMaxHp(room.doorLevel);
  const dRatio = Math.max(0, room.doorHp / doorMax);
  const dTier = dRatio > 0.75 ? 0 : dRatio > 0.45 ? 1 : dRatio > 0.18 ? 2 : 3;
  const dSpr = room.doorHp > 0 ? doorSprite(dTier) : doorBrokenSprite();
  const cell = geom.grid ? geom.grid.cell : 58;
  const doorW = Math.max(38, Math.round(cell));
  const doorH = Math.round((doorW * dSpr.h) / dSpr.w);
  blitAt(ctx, dSpr, geom.doorX, geom.doorY + 8 - doorH / 2, doorW, doorH);
  const corridor = state.phase === 'corridor';
  if (room.doorHp > 0 && !corridor) {
    drawBar(ctx, geom.doorX - doorW * 0.5, geom.doorY + 12, doorW, 4.5, dRatio, {
      low: dRatio <= 0.25, mid: dRatio <= 0.5,
    });
    label(ctx, `Lv.${room.doorLevel} 房门`, geom.doorX, geom.doorY + 24, '#fde68a', 9);
  } else if (room.doorHp <= 0) {
    label(ctx, '门破了', geom.doorX, geom.doorY + 24, '#f87171', 9);
  }

  // 床（emoji 版：🛏️ + 😴）—— 固定占地板最下面一排中间的两格；
  // 床的宽高严格等于「两格 × 一格」，左右边正好压在格线上；床上的人（😴）保持原比例
  const bedMax = bedMaxHp(room.bedLevel);
  const bRatio = Math.max(0, room.bedHp / bedMax);
  const bedSize = geom.bedW;                                   // = 2 * cell
  const bedFlat = Math.max(0.42, Math.min(0.92, (cell * 1.04) / (bedSize * 0.86)));
  const sleeperSize = Math.max(18, Math.round(cell * 0.44));
  drawEmojiBed(ctx, geom.bedX, geom.bedY, bedSize, {
    size: bedSize,
    flat: bedFlat,
    time: t,
    sleeperSize,
    sleepers: corridor ? [] : [{ x: geom.bedX - bedSize * 0.27, y: geom.bedY - bedSize * 0.02 }],
    coin: true,
    coinX: geom.bedX + bedSize * 0.4,
    coinY: geom.bedY - bedSize * 0.42,
    coinSize: Math.max(11, Math.round(cell * 0.18)),
  });
  drawBar(ctx, geom.bedX - geom.bedW * 0.45, geom.bedBottom + 5, geom.bedW * 0.9, 6, bRatio, {
    low: bRatio <= 0.25, mid: bRatio <= 0.5,
  });
  label(ctx, `床 Lv.${room.bedLevel}`, geom.bedX, geom.bedBottom + 19, '#cbd5e1', 10);

  // 出局：盖一层灰
  if (!room.alive) {
    ctx.fillStyle = 'rgba(69,10,10,0.45)';
    rrPath(ctx, geom.left + 7, geom.doorY - 4, geom.colW - 14, H - geom.doorY - 4, 12);
    ctx.fill();
    label(ctx, '已出局', geom.cx, geom.bedY - 6, '#fca5a5', 15);
  }
}

function drawSlotsOf(ctx, state, room) {
  const t = state.time || 0;
  const ss = room.slots[0] ? room.slots[0].r / 27 : 1;

  // 减速范围先铺
  for (const slot of room.slots) {
    const tw = slot.tower;
    if (!tw || tw.type !== 'slow') continue;
    const r = slowRange(tw.level);
    ctx.fillStyle = 'rgba(56,189,248,0.07)';
    ctx.beginPath(); ctx.arc(slot.x, slot.y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(56,189,248,0.24)';
    ctx.setLineDash([6, 7]);
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.setLineDash([]);
    for (let i = 0; i < 6; i++) {
      const a = t * 0.6 + i * 0.9;
      const rr2 = 12 + ((i * 37) % Math.max(16, r - 22));
      const px = slot.x + Math.cos(a) * rr2;
      const py = slot.y + Math.sin(a * 0.8 + i) * rr2 * 0.6;
      ctx.fillStyle = 'rgba(186,230,253,0.32)';
      ctx.beginPath(); ctx.arc(px, py, 1.3, 0, Math.PI * 2); ctx.fill();
    }
  }

  const sel = state.selected;
  for (const slot of room.slots) {
    const selected = !!sel && sel.roomId === room.id && sel.slotId === slot.id;
    const cell = slotHalf(slot) * 2;
    blitAt(ctx, slotSprite(selected, !!slot.tower), slot.x, slot.y, cell, cell);
    const tw = slot.tower;
    if (!tw) {
      blitAt(ctx, plusSprite(), slot.x, slot.y, 18 * (cell / 64), 18 * (cell / 64), 0, room.isAI ? 0.35 : 0.9);
      continue;
    }
    if (tw.type === 'gun') {
      blitAt(ctx, gunBaseSprite(tw.level), slot.x, slot.y, 56 * ss, 56 * ss);
      const angle = tw.angle == null ? -Math.PI / 2 : tw.angle;
      const recoil = (tw.recoil || 0) * 5;
      const bx = slot.x + Math.cos(angle) * -recoil;
      const by = slot.y + Math.sin(angle) * -recoil;
      blitAt(ctx, gunBarrelSprite(tw.level), bx, by, 46 * ss, 24 * ss, angle);
      if ((tw.recoil || 0) > 0.55) {
        blitAt(ctx, muzzleSprite(), bx + Math.cos(angle) * 30 * ss, by + Math.sin(angle) * 30 * ss,
          26 * ss, 26 * ss, angle, tw.recoil);
      }
    } else {
      blitAt(ctx, slowSprite(tw.level), slot.x, slot.y, 60 * ss, 60 * ss);
    }
    // 等级徽章
    const badgeX = slot.x + 19 * ss;
    const badgeY = slot.y - 19 * ss;
    ctx.fillStyle = 'rgba(2,6,23,0.75)';
    ctx.beginPath(); ctx.arc(badgeX, badgeY, 9 * ss, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fde047';
    ctx.beginPath(); ctx.arc(badgeX, badgeY, 7.5 * ss, 0, Math.PI * 2); ctx.fill();
    ctx.font = `bold ${Math.round(10 * ss)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#1e293b';
    ctx.fillText(String(tw.level), badgeX, badgeY + 0.5);
  }

  // 选中炮台的射程圈
  if (sel && sel.roomId === room.id) {
    const slot = room.slots.find((s) => s.id === sel.slotId);
    if (slot && slot.tower && slot.tower.type === 'gun') {
      ctx.strokeStyle = 'rgba(96,165,250,0.5)';
      ctx.setLineDash([5, 6]);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(slot.x, slot.y, gunRange(slot.tower.level), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}

function drawRoomChip(ctx, state, room) {
  const geom = room.geom;
  const x = geom.left + 12;
  const y = 14;
  const active = state.activeRoom === room.id;
  const w = Math.min(geom.colW - 24, 96);
  ctx.fillStyle = 'rgba(8,15,30,0.72)';
  rrPath(ctx, x, y - 8, w, 20, 9);
  ctx.fill();
  ctx.strokeStyle = active ? 'rgba(96,165,250,0.65)' : 'rgba(148,163,184,0.25)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  // 颜色点
  ctx.fillStyle = room.alive ? room.color : '#475569';
  ctx.beginPath(); ctx.arc(x + 9, y + 2, 3.4, 0, Math.PI * 2); ctx.fill();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 10px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillStyle = room.alive ? '#e2e8f0' : '#94a3b8';
  const tag = room.isAI ? 'AI' : '';
  ctx.fillText(`${room.name}${tag ? ' ' + tag : ''}`, x + 17, y + 2);
  // 金币
  ctx.textAlign = 'right';
  ctx.fillStyle = '#fde047';
  ctx.fillText(`${Math.floor(room.gold)}`, x + w - 6, y + 2);
}

// ---------- 开局走廊（30 秒找房上床） ----------
function drawSleeper(ctx, room, s, t, isMine) {
  const bob = Math.sin(t * 8 + (s.step || 0)) * (s.bump > 0 ? 1.2 : 2.2);
  const x = s.x;
  const y = s.y + bob;
  const skin = '#fde3c8';
  const line = 'rgba(2,6,23,0.55)';

  // 影子
  ctx.fillStyle = 'rgba(2,6,23,0.45)';
  ctx.beginPath();
  ctx.ellipse(x, y + 19, 10, 3.6, 0, 0, Math.PI * 2);
  ctx.fill();

  // 两条腿
  ctx.fillStyle = '#c7a07a';
  ctx.strokeStyle = line;
  ctx.lineWidth = 1;
  const legSwing = Math.sin(t * 8 + (s.step || 0)) * 1.6;
  for (const dir of [-1, 1]) {
    rrPath(ctx, x + dir * 4 - 2.4, y + 12 + (dir > 0 ? legSwing : -legSwing) * 0.4, 4.8, 7, 2.2);
    ctx.fill();
    ctx.stroke();
  }

  // 睡衣身体（略呈梯形，肩比腰宽一点）
  ctx.fillStyle = room.color;
  rrPath(ctx, x - 7, y - 2, 14, 15, 5.5);
  ctx.fill();
  ctx.strokeStyle = line;
  ctx.lineWidth = 1.1;
  ctx.stroke();
  // 衣领
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  rrPath(ctx, x - 3.4, y - 1.2, 6.8, 2.6, 1.3);
  ctx.fill();
  // 睡衣扣子
  ctx.fillStyle = 'rgba(15,23,42,0.28)';
  for (let i = 0; i < 2; i++) {
    ctx.beginPath();
    ctx.arc(x, y + 4 + i * 4.6, 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  // 两条胳膊（跟着走路轻微摆）
  const armSwing = Math.sin(t * 8 + (s.step || 0) + 1.2) * 1.4;
  ctx.fillStyle = room.color;
  for (const dir of [-1, 1]) {
    rrPath(ctx, x + dir * 8.6 - 2, y + 1 + (dir > 0 ? armSwing : -armSwing), 4, 8.4, 2);
    ctx.fill();
    ctx.stroke();
  }

  // 头
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.arc(x, y - 9, 6.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = line;
  ctx.lineWidth = 1.1;
  ctx.stroke();
  // 头发（额前留一撮刘海）
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(x, y - 10.4, 6.3, Math.PI * 1.02, Math.PI * 1.98);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x - 1.6, y - 12.4, 3.2, Math.PI * 0.9, Math.PI * 2.05);
  ctx.fill();
  // 眼睛 + 嘴
  ctx.fillStyle = '#0f172a';
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(x + dir * 2.1, y - 8.6, 0.85, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(15,23,42,0.75)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.arc(x, y - 6.4, 1.6, Math.PI * 0.15, Math.PI * 0.85);
  ctx.stroke();

  // 自己的小人：脚下光圈
  if (isMine) {
    ctx.strokeStyle = 'rgba(96,165,250,0.85)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(x, y + 19, 13, 5.4, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}

// ---------- 开局走廊（30 秒找房上床）：整张画布切成走廊 + 门 ----------
export function drawCorridor(ctx, state) {
  const t = state.time || 0;
  const total = state.corridorTotal || 30;
  const left = Math.max(0, state.corridor);
  const ratio = Math.max(0, Math.min(1, left / total));
  const ceilY = CORRIDOR_TOP;      // 天花板下沿
  const wallY = CORRIDOR_FLOOR;    // 走廊尽头（门就开在这面墙上）

  ctx.save();
  // 走廊地
  ctx.fillStyle = grad(ctx, 0, 0, 0, H, [[0, '#070d1a'], [1, '#0b1322']]);
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = grad(ctx, 0, ceilY, 0, wallY, [[0, '#16233a'], [0.6, '#111c30'], [1, '#0d1728']]);
  ctx.fillRect(0, ceilY, W, wallY - ceilY);
  // 地砖
  ctx.strokeStyle = 'rgba(148,163,184,0.09)';
  ctx.lineWidth = 1;
  for (let x = 34; x < W; x += 54) {
    ctx.beginPath();
    ctx.moveTo(x, ceilY + 4);
    ctx.lineTo(x, wallY - 2);
    ctx.stroke();
  }
  for (let y = ceilY + 30; y < wallY; y += 30) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  // 天花板 + 灯
  ctx.fillStyle = 'rgba(8,13,24,0.96)';
  ctx.fillRect(0, 0, W, ceilY);
  for (let x = 74; x < W; x += 150) {
    const glow = ctx.createRadialGradient(x, ceilY - 6, 6, x, ceilY - 6, 96);
    glow.addColorStop(0, 'rgba(253,224,71,0.20)');
    glow.addColorStop(1, 'rgba(253,224,71,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, ceilY - 6, 96, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(253,224,71,0.75)';
    rrPath(ctx, x - 18, ceilY - 8, 36, 5, 2.5);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(96,165,250,0.18)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, ceilY);
  ctx.lineTo(W, ceilY);
  ctx.stroke();

  // 走廊尽头的墙 + 每间房的门（门贴图按「正视图」站在墙角，底边压在地面线上）
  ctx.fillStyle = 'rgba(4,7,14,0.96)';
  ctx.fillRect(0, wallY, W, H - wallY);
  ctx.fillStyle = grad(ctx, 0, wallY, 0, H, [[0, '#0d1626'], [1, '#070c16']]);
  ctx.fillRect(0, wallY + 2, W, H - wallY - 2);
  ctx.strokeStyle = 'rgba(96,165,250,0.16)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, wallY + 1);
  ctx.lineTo(W, wallY + 1);
  ctx.stroke();

  for (const room of state.rooms) {
    const geom = room.geom;
    const mine = !room.isAI;
    const sleeping = room.sleeper && room.sleeper.inBed;
    // 简约的门：一格宽的横条，压在走廊尽头那条地面线上
    const dw = Math.max(38, Math.round(geom.grid ? geom.grid.cell : 58));
    const dSpr = room.doorHp > 0 ? doorSprite(0) : doorBrokenSprite();
    const dh = Math.round((dw * dSpr.h) / dSpr.w);
    const barCy = wallY - dh * 0.5 - 3;
    const doorTop = barCy - dh / 2;

    // 自己的房：门条外面套一圈脉动光圈，提示「就进这扇门」
    if (mine) {
      const pulse = 0.3 + 0.3 * Math.sin(t * 3.2);
      ctx.strokeStyle = `rgba(96,165,250,${(0.45 + pulse * 0.5).toFixed(2)})`;
      ctx.lineWidth = 2.6;
      rrPath(ctx, geom.doorX - dw / 2 - 6, doorTop - 6, dw + 12, dh + 12, 8);
      ctx.stroke();
    }
    blitAt(ctx, dSpr, geom.doorX, barCy, dw, dh);

    // 门上的房号牌
    const plateY = doorTop - 11;
    ctx.fillStyle = mine ? room.color : 'rgba(51,65,85,0.95)';
    rrPath(ctx, geom.doorX - 25, plateY - 8, 50, 15, 7);
    ctx.fill();
    label(ctx, `${room.name}房`, geom.doorX, plateY, mine ? '#0b1220' : '#cbd5e1', 10);
    label(ctx, mine ? '你的门' : 'AI', geom.doorX, barCy + dh / 2 + 10, mine ? '#fde68a' : '#94a3b8', 10);
    // 门后（房间里）的一行提示
    label(ctx, sleeping ? '🌙 已经躺下了' : '🛏️ 床在里面', geom.doorX, Math.min(H - 16, barCy + dh / 2 + 28),
      sleeping ? '#86efac' : 'rgba(148,163,184,0.75)', 10);
  }

  // 走廊里的小人
  for (const room of state.rooms) {
    const s = room.sleeper;
    if (!s || s.inBed) continue;
    drawSleeper(ctx, room, s, t, !room.isAI);
  }

  // 顶部倒数
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cx = W / 2;
  ctx.fillStyle = 'rgba(2,6,23,0.8)';
  rrPath(ctx, cx - 152, 42, 304, 40, 12);
  ctx.fill();
  ctx.strokeStyle = ratio < 0.3 ? 'rgba(248,113,113,0.7)' : 'rgba(96,165,250,0.55)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.font = 'bold 19px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillStyle = ratio < 0.3 ? '#fca5a5' : '#f8fafc';
  ctx.fillText(`走廊倒数 ${Math.ceil(left)}s`, cx, 56);
  ctx.font = '11px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('WASD 或点地板 · 走进任意一间空房就上床', cx, 73);
  ctx.fillStyle = 'rgba(148,163,184,0.25)';
  rrPath(ctx, cx - 110, 78, 220, 3, 1.5);
  ctx.fill();
  ctx.fillStyle = ratio < 0.3 ? '#f87171' : '#60a5fa';
  rrPath(ctx, cx - 110, 78, 220 * ratio, 3, 1.5);
  ctx.fill();
  ctx.restore();
}

// ---------- 主入口 ----------
export function drawMultiScene(ctx, state) {
  const rooms = state.rooms || [];
  if (!rooms.length) return;
  const count = rooms.length;
  const t = state.time || 0;

  ctx.save();
  ctx.clearRect(0, 0, W, H);
  if ((state.shake || 0) > 0.05) {
    const s = state.shake;
    ctx.translate((Math.random() - 0.5) * s * 6, (Math.random() - 0.5) * s * 6);
  }

  blit(ctx, multiBg(count), 0, 0);

  // 出生裂隙脉动
  const pulse = 0.4 + 0.25 * Math.sin(t * 3);
  for (const room of rooms) {
    const geom = room.geom;
    if (!room.alive) continue;
    ctx.fillStyle = `rgba(167,139,250,${(0.04 + pulse * 0.06).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(geom.laneX, 2, 20 + pulse * 6, 13 + pulse * 4, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  if (state.phase === 'corridor') {
    // 开局走廊：整张图就是走廊，房间在门后面还没亮起来
    drawCorridor(ctx, state);
  } else {
    for (const room of rooms) {
      drawRoomBody(ctx, state, room);
      drawSlotsOf(ctx, state, room);
    }
  }

  // 猎梦（全场只有这一只）
  const gs = Math.max(0.6, Math.min(0.86, rooms[0].geom.colW / 320));
  for (const g of state.ghosts) {
    const isBoss = !!g.boss;
    const wob = Math.sin(t * 4.6 + g.wobble) * 2.4;
    const bx = g.x + wob;
    const by = g.y;
    const tier = isBoss ? bossTier(g.level || state.night) : ghostTierFor(state.night, g.maxHp);
    const variant = Math.floor((g.wobble * 10) % 3);
    const spr = ghostSprite(tier, variant, g.flash > 0);
    const bob = Math.sin(t * 3 + g.wobble) * 1.4;
    const healing = g.state === 'heal' || g.state === 'retreat';
    const fw = 92 * gs;
    const fh = 116 * gs;
    if (healing) {
      const glow = ctx.createRadialGradient(bx, by - 34 * gs, 6, bx, by - 34 * gs, 58 * gs);
      glow.addColorStop(0, 'rgba(167,139,250,0.45)');
      glow.addColorStop(1, 'rgba(167,139,250,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(bx, by - 34 * gs, 58 * gs, 0, Math.PI * 2);
      ctx.fill();
    }
    blitAt(ctx, spr, bx, by - 34 * gs + bob, fw, fh, 0, healing ? 0.86 : 1);
    const ratio = Math.max(0, g.hp / g.maxHp);
    const bw = 92 * gs;
    const bxp = bx - bw / 2;
    const byp = by - 34 * gs - fh / 2 - 14 + bob;
    if (isBoss) {
      ctx.fillStyle = 'rgba(2,6,23,0.72)';
      rrPath(ctx, bxp - 2, byp - 2, bw + 4, 11, 5);
      ctx.fill();
    }
    drawBar(ctx, bxp, byp, bw, isBoss ? 7 : 4, ratio, {
      low: ratio <= 0.25, mid: ratio <= 0.5,
    });
    if (isBoss) {
      label(ctx, `猎梦 Lv.${g.level || state.night}${healing ? ' · 回血中' : ''}`, bx, byp - 11, healing ? '#c4b5fd' : '#e9d5ff', 10);
      if (healing && by < -14) {
        const glow0 = ctx.createRadialGradient(bx, 14, 4, bx, 14, 34);
        glow0.addColorStop(0, 'rgba(167,139,250,0.5)');
        glow0.addColorStop(1, 'rgba(167,139,250,0)');
        ctx.fillStyle = glow0;
        ctx.beginPath();
        ctx.arc(bx, 14, 34, 0, Math.PI * 2);
        ctx.fill();
        label(ctx, `回血 ${Math.round(ratio * 100)}%`, bx, 30, '#c4b5fd', 10);
      }
    }
  }

  // 炮线
  for (const beam of state.beams) {
    const alpha = Math.max(0, beam.life / beam.max);
    const bg2 = ctx.createLinearGradient(beam.x1, beam.y1, beam.x2, beam.y2);
    bg2.addColorStop(0, `rgba(253,224,71,${(alpha * 0.35).toFixed(3)})`);
    bg2.addColorStop(1, `rgba(254,240,138,${alpha.toFixed(3)})`);
    ctx.strokeStyle = bg2;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(beam.x1, beam.y1);
    ctx.lineTo(beam.x2, beam.y2);
    ctx.stroke();
    ctx.strokeStyle = `rgba(255,255,255,${(alpha * 0.8).toFixed(3)})`;
    ctx.lineWidth = 1;
    ctx.stroke();
    blitAt(ctx, impactSprite(), beam.x2, beam.y2, 20, 20, 0, alpha);
  }

  // 飘字
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const ft of state.floatTexts) {
    const a = Math.max(0, Math.min(1, ft.life));
    ctx.globalAlpha = a;
    ctx.font = 'bold 12px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = 'rgba(2,6,23,0.6)';
    ctx.fillText(ft.text, ft.x + 1, ft.y + 1);
    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, ft.x, ft.y);
  }
  ctx.globalAlpha = 1;

  // 房号金币卡已由页面上方的「房间数据板」承担，画面里不再重复画，把顶部留给猎梦裂隙

  ctx.restore();
}
