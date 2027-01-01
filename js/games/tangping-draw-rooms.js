// 躺平发育 · 多人分房渲染
// 单房（联机）仍走 tangping-draw.js 的经典场景，这里只负责 2~4 人同屏的分列宿舍。
import { W, H, doorMaxHp, bedMaxHp, gunRange, slowRange } from './tangping-rooms-engine.js';
import { TP_SPRITES as S } from './tangping-draw.js';
import { bossTier } from './tangping-boss.js';

const {
  sprite, blit, blitAt, rrPath, grad, rg, label, drawBar,
  slotSprite, plusSprite, gunBaseSprite, gunBarrelSprite, muzzleSprite, slowSprite,
  doorSprite, doorBrokenSprite, bedBaseSprite, blanketSprite, sleeperSprite, coinSprite,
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
function drawRoomBody(ctx, state, room) {
  const geom = room.geom;
  const t = state.time || 0;
  const sd = geom.doorW / 96;      // 门贴图缩放
  const sb = geom.bedW / 200;      // 床贴图缩放
  const active = state.activeRoom === room.id;

  // 自己的房：底部一条彩色地脚线
  ctx.fillStyle = room.color;
  ctx.globalAlpha = active ? 0.55 : 0.28;
  ctx.fillRect(geom.left + 9, H - 12, geom.colW - 18, 3);
  ctx.globalAlpha = 1;

  // 门
  const doorMax = doorMaxHp(room.doorLevel);
  const dRatio = Math.max(0, room.doorHp / doorMax);
  const dTier = dRatio > 0.75 ? 0 : dRatio > 0.45 ? 1 : dRatio > 0.18 ? 2 : 3;
  const dSpr = room.doorHp > 0 ? doorSprite(dTier) : doorBrokenSprite();
  blitAt(ctx, dSpr, geom.doorX, geom.doorY - 4, dSpr.w * sd, dSpr.h * sd);
  if (room.doorHp > 0) {
    drawBar(ctx, geom.doorX - 52 * sd, geom.doorY + 13 * sd, 104 * sd, 6 * sd, dRatio, {
      low: dRatio <= 0.25, mid: dRatio <= 0.5,
    });
    label(ctx, `Lv.${room.doorLevel} 房门`, geom.doorX, geom.doorY + 26 * sd, '#fde68a', 10);
  } else {
    label(ctx, '门破了', geom.doorX, geom.doorY + 26 * sd, '#f87171', 10);
  }

  // 床
  const bedMax = bedMaxHp(room.bedLevel);
  const bRatio = Math.max(0, room.bedHp / bedMax);
  const bTier = bRatio > 0.5 ? 0 : bRatio > 0.25 ? 1 : 2;
  blitAt(ctx, bedBaseSprite(), geom.bedX, geom.bedY + 2 * sb, 200 * sb, 110 * sb);
  blitAt(ctx, sleeperSprite(), geom.bedX - 57 * sb, geom.bedY + 3 * sb, 64 * sb, 64 * sb);
  blitAt(ctx, blanketSprite(bTier), geom.bedX + 32 * sb, geom.bedY + 4 * sb, 112 * sb, 70 * sb);
  blitAt(ctx, coinSprite(), geom.bedX + 64 * sb, geom.bedY - 28 * sb, 16 * sb, 16 * sb, 0,
    0.85 + 0.15 * Math.sin(t * 4));
  drawBar(ctx, geom.bedX - 66 * sb, geom.bedY + 62 * sb, 132 * sb, 8 * sb, bRatio, {
    low: bRatio <= 0.25, mid: bRatio <= 0.5,
  });
  label(ctx, `床 Lv.${room.bedLevel}`, geom.bedX, Math.min(geom.bedY + 76 * sb, H - 16), '#cbd5e1', 10);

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
    blitAt(ctx, slotSprite(selected, !!slot.tower), slot.x, slot.y, 76 * ss, 76 * ss);
    const tw = slot.tower;
    if (!tw) {
      blitAt(ctx, plusSprite(), slot.x, slot.y, 20 * ss, 20 * ss, 0, room.isAI ? 0.35 : 0.9);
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

  for (const room of rooms) {
    drawRoomBody(ctx, state, room);
    drawSlotsOf(ctx, state, room);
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

  for (const room of rooms) drawRoomChip(ctx, state, room);

  ctx.restore();
}
