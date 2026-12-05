// The whole-sector plate: the entire Reach drawn small into a rectangle, with the four survey
// regions, the Veil (chevroned once the Lens opens it), hazards, charted bodies by survey state, unanswered echoes, the route
// flown so far and the ship. The minimap, the chart overlay (M) and the results screen all
// draw it; plateToWorld and worldToPlate turn clicks and hovers on it into chart points.
import { hexAlpha } from './planet-painter.js';
import { INK, font } from './palette.js';
import { TIER_BANDS } from './sector-generator.js';
import { rangeFor, reRouting } from './route-planner.js';
import { discoveryById, RARITY } from './discovery-table.js';
import { ECHO_SPREAD } from './scanner.js';
import { veilTexture } from './star-chart.js';

/** The scale and offset that fit the whole sector, centred, into `rect`. */
function plateFit(sector, rect) {
  const s = Math.min(rect.w / sector.width, rect.h / sector.height);
  return { s, ox: rect.x + (rect.w - sector.width * s) / 2, oy: rect.y + (rect.h - sector.height * s) / 2 };
}

/** The chart point under a screen point of a sector plate drawn into `rect` (for clicks on it). */
export function plateToWorld(sector, rect, x, y) {
  const { s, ox, oy } = plateFit(sector, rect);
  return { x: (x - ox) / s, y: (y - oy) / s, unitsPerPixel: 1 / s };
}

/** Where a chart point falls on a sector plate drawn into `rect`. */
export function worldToPlate(sector, rect, x, y) {
  const { s, ox, oy } = plateFit(sector, rect);
  return { x: ox + x * s, y: oy + y * s };
}

/**
 * Draws the whole sector into `rect`. With `detail` (the chart overlay and the results) the
 * regions, finds, stars and stations are named and the route carries a tick for each day.
 */
export function drawSectorPlate(ctx, expedition, rect, time, { detail = false, route = true } = {}) {
  const { sector, ship } = expedition;
  const { s, ox, oy } = plateFit(sector, rect);
  const P = (x, y) => ({ x: ox + x * s, y: oy + y * s });
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.w, rect.h);
  ctx.clip();
  ctx.fillStyle = INK.paperDeep;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  // Region tints: deeper is warmer.
  TIER_BANDS.forEach((band, i) => {
    const a = P(band.x0, 0);
    const b = P(band.x1, sector.height);
    ctx.fillStyle = ['rgba(60,90,140,0.16)', 'rgba(120,90,60,0.16)', 'rgba(150,70,50,0.18)', 'rgba(200,140,40,0.2)'][i];
    ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
    if (detail) {
      ctx.font = font(Math.max(10, 13 * (rect.w / 900)), { italic: true, bold: true });
      ctx.fillStyle = 'rgba(224,187,108,0.6)';
      ctx.textAlign = 'center';
      ctx.fillText(band.name, (a.x + b.x) / 2, a.y + 18);
      ctx.font = font(Math.max(9, 11 * (rect.w / 900)), { bold: true });
      ctx.fillStyle = 'rgba(243,231,200,0.5)';
      ctx.fillText(['COMMON FINDS', 'UNCOMMON FINDS', 'RARE FINDS', 'LEGENDARY WONDERS'][i], (a.x + b.x) / 2, b.y - 8);
    }
  });
  const tex = veilTexture(sector);
  const vp = P(tex.x0, 0);
  ctx.globalAlpha = expedition.veilOpen ? 0.5 : 0.95;
  ctx.drawImage(tex.canvas, vp.x, vp.y, tex.canvas.width * tex.scale * s, tex.canvas.height * tex.scale * s);
  ctx.globalAlpha = 1;
  if (expedition.veilOpen) {
    // Opened by the Lens: a column of chevrons down the band, pointing on into the Outer Reach.
    const mid = P((sector.veil.x0 + sector.veil.x1) / 2, 0).x;
    const size = Math.max(3, 9 * (rect.w / 900));
    ctx.strokeStyle = hexAlpha(INK.good, 0.8);
    ctx.lineWidth = Math.max(1, 2 * (rect.w / 900));
    for (let k = 1; k < 8; k++) {
      const cy = P(0, (sector.height * k) / 8).y;
      ctx.beginPath();
      ctx.moveTo(mid - size * 0.6, cy - size);
      ctx.lineTo(mid + size * 0.4, cy);
      ctx.lineTo(mid - size * 0.6, cy + size);
      ctx.stroke();
    }
  }
  const labels = [];
  for (const h of sector.hazards) {
    const p = P(h.x, h.y);
    ctx.fillStyle = h.kind === 'storm' ? 'rgba(127,230,255,0.22)' : 'rgba(200,190,170,0.2)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, h.r * s, 0, Math.PI * 2);
    ctx.fill();
    // Hazards are named last of all, centred on their cloud, wherever room is left.
    if (detail) labels.push({ x: p.x, y: p.y, text: h.kind === 'storm' ? 'ION STORM' : 'DEBRIS', font: font(10, { bold: true }), color: h.kind === 'storm' ? 'rgba(127,230,255,0.75)' : 'rgba(220,210,190,0.7)', rank: 0, centred: true });
  }
  ctx.strokeStyle = 'rgba(224,187,108,0.18)';
  ctx.lineWidth = 1;
  for (let gx = 500; gx < sector.width; gx += 500) {
    const a = P(gx, 0);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(a.x, a.y + sector.height * s);
    ctx.stroke();
  }
  for (let gy = 500; gy < sector.height; gy += 500) {
    const a = P(0, gy);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(a.x + sector.width * s, a.y);
    ctx.stroke();
  }
  for (const b of sector.bodies) {
    const stellar = b.kind === 'star' || b.kind === 'pulsar';
    if (!b.charted && !stellar) continue;
    const p = P(b.x, b.y);
    const d = b.discoveryId ? discoveryById(b.discoveryId) : null;
    const found = d && expedition.found.some((f) => f.id === d.id);
    if (stellar) {
      const r = detail ? 5 : 2.5;
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3);
      g.addColorStop(0, b.star.color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 3, 0, Math.PI * 2);
      ctx.fill();
    } else if (b.kind === 'station') {
      ctx.strokeStyle = INK.good;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(p.x - 3, p.y - 3, 6, 6);
    } else {
      ctx.fillStyle = b.look?.base ?? '#c8c0a8';
      ctx.beginPath();
      ctx.arc(p.x, p.y, detail ? Math.max(2.5, b.radius * s * 1.6) : 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    if (found) {
      ctx.strokeStyle = RARITY[d.rarity].color;
      ctx.lineWidth = detail ? 2 : 1.2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, detail ? 8 : 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (expedition.job?.starId === b.id && !expedition.ending) {
      // The open survey job's star, ringed in gold.
      ctx.strokeStyle = INK.gold;
      ctx.lineWidth = detail ? 1.5 : 1;
      ctx.setLineDash(detail ? [3, 3] : [2, 2]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, detail ? 11 : 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (detail && (stellar || b.kind === 'station' || found)) {
      labels.push({
        x: p.x,
        y: p.y,
        text: found ? d.name : stellar && !b.scanned ? `${b.name}  ?` : b.name,
        font: font(11, { italic: !stellar, bold: b.kind === 'station' }),
        color: found ? RARITY[d.rarity].color : stellar ? (b.scanned ? INK.cream : 'rgba(243,231,200,0.45)') : INK.gold,
        rank: found ? 10 + RARITY[d.rarity].rank : b.kind === 'station' ? 5 : b.scanned ? 2 : 1,
      });
    }
  }
  // Echoes still unanswered, as wedges on the plate (the minimap and chart overlay, not the results).
  if (!expedition.ending) {
    for (const e of expedition.echoes) {
      const o = P(e.x, e.y);
      ctx.beginPath();
      ctx.arc(o.x, o.y, e.dist * 1.2 * s, e.angle - ECHO_SPREAD, e.angle + ECHO_SPREAD);
      ctx.arc(o.x, o.y, e.dist * 0.8 * s, e.angle + ECHO_SPREAD, e.angle - ECHO_SPREAD, true);
      ctx.closePath();
      ctx.fillStyle = hexAlpha(INK.scan, e.strong ? 0.3 : 0.16);
      ctx.fill();
      ctx.strokeStyle = hexAlpha(INK.scan, e.strong ? 0.9 : 0.55);
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }
  // Names go on after every mark, the finds first, each beside its mark where it covers no other.
  labels.sort((a, b) => b.rank - a.rank);
  // Every named mark is kept clear too, so no name runs across a neighbour's ring.
  const placed = labels.filter((l) => !l.centred).map((l) => ({ x0: l.x - 7, y0: l.y - 7, x1: l.x + 7, y1: l.y + 7 }));
  // On the full chart a lead's or a wonder's wedge says so in its middle (names keep off it).
  if (!expedition.ending && detail) {
    ctx.save();
    ctx.font = font(10, { bold: true });
    ctx.textAlign = 'center';
    ctx.fillStyle = INK.scan;
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 3;
    for (const e of expedition.echoes) {
      if (!e.lead && !e.strong) continue;
      const o = P(e.x + Math.cos(e.angle) * e.dist, e.y + Math.sin(e.angle) * e.dist);
      const text = e.lead ? 'LEAD' : 'WONDER?';
      const w = ctx.measureText(text).width;
      ctx.fillText(text, o.x, o.y + 4);
      placed.push({ x0: o.x - w / 2, y0: o.y - 6, x1: o.x + w / 2, y1: o.y + 6 });
    }
    ctx.restore();
  }
  // Where a failed survey ended is the one note every name must give way to, so it is placed first.
  let endTag = null;
  if (expedition.ending && expedition.ending.reason !== 'returned' && detail) {
    const sp = P(ship.x, ship.y);
    const words = { late: 'DAY 45 PASSED HERE', lost: 'HULL BREACHED HERE', stranded: 'ADRIFT HERE' }[expedition.ending.reason];
    ctx.font = font(11, { bold: true });
    const w = ctx.measureText(words).width + 10;
    // Below, above, then either side of the cross: wherever it covers no other mark.
    const spots = [[-w / 2, 11], [-w / 2, -27], [11, -8], [-11 - w, -8]].map(([dx, dy]) => ({ x: Math.min(rect.x + rect.w - w - 4, Math.max(rect.x + 4, sp.x + dx)), y: sp.y + dy }));
    const free = spots.find((s) => !placed.some((o) => s.x < o.x1 && s.x + w > o.x0 && s.y < o.y1 && s.y + 16 > o.y0)) ?? spots[0];
    endTag = { words, w, x: free.x, y: free.y };
    placed.push({ x0: free.x, y0: free.y, x1: free.x + w, y1: free.y + 16 }, { x0: sp.x - 9, y0: sp.y - 9, x1: sp.x + 9, y1: sp.y + 9 });
  }
  for (const l of labels) {
    ctx.font = l.font;
    const w = ctx.measureText(l.text).width;
    const spots = l.centred
      ? [[-w / 2, 4], [-w / 2, -8], [-w / 2, 16]]
      : [[9, 4], [-9 - w, 4], [-w / 2, -10], [-w / 2, 17], [9, -7], [9, 15], [-9 - w, -7], [-9 - w, 15]];
    for (const [dx, dy] of spots) {
      const box = { x0: l.x + dx - 2, y0: l.y + dy - 10, x1: l.x + dx + w + 2, y1: l.y + dy + 3 };
      if (box.x0 < rect.x || box.x1 > rect.x + rect.w) continue;
      if (placed.some((o) => box.x0 < o.x1 && box.x1 > o.x0 && box.y0 < o.y1 && box.y1 > o.y0)) continue;
      placed.push(box);
      ctx.fillStyle = l.color;
      ctx.textAlign = 'left';
      ctx.fillText(l.text, l.x + dx, l.y + dy);
      break;
    }
  }
  if (route && expedition.track.length > 1) {
    ctx.strokeStyle = 'rgba(255,170,80,0.9)';
    ctx.lineWidth = detail ? 2.2 : 1.4;
    ctx.beginPath();
    expedition.track.forEach((t, i) => {
      const p = P(t.x, t.y);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    const sp = P(ship.x, ship.y);
    ctx.lineTo(sp.x, sp.y);
    ctx.stroke();
    if (detail) {
      // A tick at each new day of the voyage, so the route reads as time as well as distance.
      ctx.fillStyle = '#ffd9a0';
      let lastDay = 0;
      for (const t of expedition.track) {
        if (Math.floor(t.day) === lastDay) continue;
        lastDay = Math.floor(t.day);
        const p = P(t.x, t.y);
        ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
      }
    }
  }
  if (endTag) {
    // Where a failed survey ended: a red cross on the chart, named for how it ended.
    const sp = P(ship.x, ship.y);
    ctx.strokeStyle = INK.warn;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(sp.x - 7, sp.y - 7);
    ctx.lineTo(sp.x + 7, sp.y + 7);
    ctx.moveTo(sp.x + 7, sp.y - 7);
    ctx.lineTo(sp.x - 7, sp.y + 7);
    ctx.stroke();
    ctx.font = font(11, { bold: true });
    ctx.fillStyle = 'rgba(6,10,21,0.85)';
    ctx.fillRect(endTag.x, endTag.y, endTag.w, 16);
    ctx.fillStyle = INK.warn;
    ctx.textAlign = 'left';
    ctx.fillText(endTag.words, endTag.x + 5, endTag.y + 12);
  }
  if (!expedition.ending) {
    const sp = P(ship.x, ship.y);
    // The course plotted or flown right now, dashed in its drive's colour to a ringed end.
    // (A new pick made under way shows in place of the course it would replace.)
    const course = reRouting(expedition) ? null : expedition.course;
    const plan = course?.plan ?? expedition.plan?.[expedition.driveMode];
    const aim = plan?.aim;
    if (expedition.course && !course) {
      // The course still flown, faint, under the pick that would replace it.
      const was = expedition.course.plan;
      const ep = P(was.aim.x, was.aim.y);
      ctx.strokeStyle = hexAlpha(was.mode === 'burn' ? INK.burn : INK.drift, 0.4);
      ctx.lineWidth = detail ? 1.5 : 1;
      ctx.setLineDash(detail ? [2, 5] : [1, 3]);
      ctx.beginPath();
      ctx.moveTo(sp.x, sp.y);
      ctx.lineTo(ep.x, ep.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (aim) {
      const ap = P(aim.x, aim.y);
      const color = plan.mode === 'burn' ? INK.burn : INK.drift;
      ctx.strokeStyle = hexAlpha(color, 0.95);
      ctx.lineWidth = detail ? 2 : 1.2;
      ctx.setLineDash(detail ? [6, 4] : [3, 2]);
      ctx.beginPath();
      ctx.moveTo(sp.x, sp.y);
      ctx.lineTo(ap.x, ap.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(ap.x, ap.y, detail ? 7 : 3.5, 0, Math.PI * 2);
      ctx.stroke();
      // A voyage's further stops, stop to stop, numbered on the chart overlay.
      const voyage = expedition.voyage?.[plan.mode];
      if (voyage) {
        let from = ap;
        (course ? voyage.legs : voyage.legs.slice(1)).forEach((leg, i) => {
          const lp = P(leg.aim.x, leg.aim.y);
          ctx.strokeStyle = hexAlpha(leg.reachable && !leg.late ? color : INK.warn, 0.8);
          ctx.setLineDash(detail ? [4, 4] : [2, 2]);
          ctx.beginPath();
          ctx.moveTo(from.x, from.y);
          ctx.lineTo(lp.x, lp.y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(lp.x, lp.y, detail ? 7 : 3.5, 0, Math.PI * 2);
          ctx.stroke();
          if (detail) {
            ctx.font = font(10, { bold: true, mono: true });
            ctx.fillStyle = ctx.strokeStyle;
            ctx.textAlign = 'center';
            ctx.fillText(String(i + 2), lp.x, lp.y - 10);
            ctx.textAlign = 'left';
          }
          from = lp;
        });
      }
    }
    ctx.strokeStyle = hexAlpha(INK.burn, 0.7);
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, rangeFor(expedition.ledger, expedition.driveMode) * s, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.save();
    ctx.translate(sp.x, sp.y);
    ctx.rotate(ship.angle);
    ctx.fillStyle = INK.cream;
    ctx.beginPath();
    ctx.moveTo(7, 0);
    ctx.lineTo(-5, -4.5);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-5, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
  return { scale: s, ox, oy };
}
