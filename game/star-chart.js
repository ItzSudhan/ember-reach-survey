// The star chart: the flight view of the sector drawn as an atlas plate. Paper and graticule,
// the four survey regions, the Veil nebula, ion storms and debris, orbits, every charted
// body with its name and survey mark, the BURN and DRIFT range rings, the priced route line,
// scan pulses, the drift trail and the LARK. Also the whole-sector plate used by the
// minimap, the chart overlay and the results screen.
import { drawBody, hexAlpha } from './planet-painter.js';
import { drawShip, drawTrail, drawVelocityTick } from './ship-painter.js';
import { INK, font } from './palette.js';
import { createRng, createValueNoise } from './seeded-random.js';
import { TIER_BANDS } from './sector-generator.js';
import { rangeFor, DRIVE_MODES } from './route-planner.js';
import { discoveryById, RARITY } from './discovery-table.js';
import { scanRanges, ECHO_SPREAD } from './scanner.js';

export const VIEW_W = 1280;
export const VIEW_H = 800;

export function createCamera(x, y, zoom = 0.8) {
  return { x, y, zoom, targetZoom: zoom };
}

/** Eases the camera toward the ship, leading a little along its drift. */
/**
 * Eases the camera after the ship, leading its drift. With a `focus` (a plotted course's end, say)
 * it frames the ship and the focus together, so the trip being priced is on screen.
 */
export function followShip(camera, ship, dt, focus = null) {
  const k = Math.min(1, dt * 3);
  let tx = ship.x + ship.vx * 0.35;
  let ty = ship.y + ship.vy * 0.35;
  if (focus) {
    // Halfway, but never so far that the ship leaves the open middle of the chart.
    const dx = (focus.x - ship.x) * 0.5;
    const dy = (focus.y - ship.y) * 0.5;
    const reach = 280 / camera.zoom;
    const d = Math.hypot(dx, dy);
    const s = d > reach ? reach / d : 1;
    tx += dx * s;
    ty += dy * s;
  }
  camera.x += (tx - camera.x) * k;
  camera.y += (ty - camera.y) * k;
  camera.zoom += (camera.targetZoom - camera.zoom) * Math.min(1, dt * 5);
}

export function worldToScreen(camera, x, y) {
  return { x: (x - camera.x) * camera.zoom + VIEW_W / 2, y: (y - camera.y) * camera.zoom + VIEW_H / 2 };
}

export function screenToWorld(camera, x, y) {
  return { x: (x - VIEW_W / 2) / camera.zoom + camera.x, y: (y - VIEW_H / 2) / camera.zoom + camera.y };
}

// ---- cached art: paper grain, background stars and the Veil -------------------------------

const cache = new Map();

function paperTexture() {
  if (cache.has('paper')) return cache.get('paper');
  const c = new OffscreenCanvas(256, 256);
  const g = c.getContext('2d');
  const img = g.createImageData(256, 256);
  const rng = createRng('paper');
  for (let i = 0; i < img.data.length; i += 4) {
    const v = rng.next();
    img.data[i] = 200;
    img.data[i + 1] = 180;
    img.data[i + 2] = 130;
    img.data[i + 3] = v < 0.5 ? 0 : Math.floor((v - 0.5) * 22);
  }
  g.putImageData(img, 0, 0);
  cache.set('paper', c);
  return c;
}

function veilTexture(sector) {
  const key = `veil:${sector.seed}`;
  if (cache.has(key)) return cache.get(key);
  const pad = 260;
  const scale = 4;
  const w = Math.ceil((sector.veil.x1 - sector.veil.x0 + pad * 2) / scale);
  const h = Math.ceil(sector.height / scale);
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext('2d');
  const img = g.createImageData(w, h);
  const noise = createValueNoise(sector.veil.seed);
  const mid = (sector.veil.x1 - sector.veil.x0) / 2 + pad;
  const half = (sector.veil.x1 - sector.veil.x0) / 2;
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const wx = px * scale;
      const wy = py * scale;
      const n = noise.fractal(wx / 180, wy / 180, 5);
      const edge = Math.abs(wx - mid) - half - (n - 0.5) * 320;
      let a = edge < 0 ? 0.55 + n * 0.45 : Math.max(0, 1 - edge / 160) * n;
      a *= 0.75 + noise.sample(wx / 60, wy / 60) * 0.5;
      const i = (py * w + px) * 4;
      const t = noise.sample(wx / 400 + 9, wy / 400);
      img.data[i] = 150 + t * 90;
      img.data[i + 1] = 60 + n * 70;
      img.data[i + 2] = 220;
      img.data[i + 3] = Math.max(0, Math.min(255, a * 190));
    }
  }
  g.putImageData(img, 0, 0);
  const out = { canvas: c, x0: sector.veil.x0 - pad, scale };
  cache.set(key, out);
  return out;
}

function starField(sector) {
  const key = `stars:${sector.seed}`;
  if (cache.has(key)) return cache.get(key);
  const rng = createRng(`stars:${sector.seed}`);
  const stars = [];
  for (let i = 0; i < 1400; i++) stars.push({ x: rng.range(-400, sector.width + 400), y: rng.range(-400, sector.height + 400), m: rng.next() ** 3, tint: rng.pick(['#fff4dc', '#dce8ff', '#ffe0c0', '#ffffff']) });
  cache.set(key, stars);
  return stars;
}

function debrisRocks(hazard) {
  const key = `debris:${hazard.seed}`;
  if (cache.has(key)) return cache.get(key);
  const rng = createRng(hazard.seed);
  const rocks = [];
  for (let i = 0; i < 70; i++) {
    const a = rng.range(0, Math.PI * 2);
    const d = Math.sqrt(rng.next()) * hazard.r;
    rocks.push({ x: hazard.x + Math.cos(a) * d, y: hazard.y + Math.sin(a) * d, r: rng.range(1.5, 5), s: rng.range(0, 6) });
  }
  cache.set(key, rocks);
  return rocks;
}

// ---- layers ------------------------------------------------------------------------------

function drawPaper(ctx, camera, sector, time) {
  ctx.fillStyle = INK.paper;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const vg = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, 200, VIEW_W / 2, VIEW_H / 2, 820);
  vg.addColorStop(0, 'rgba(30,44,80,0.55)');
  vg.addColorStop(1, 'rgba(0,0,0,0.5)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const pat = ctx.createPattern(paperTexture(), 'repeat');
  ctx.fillStyle = pat;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  // Background stars with a little parallax.
  const par = 0.55;
  for (const s of starField(sector)) {
    const x = (s.x - camera.x) * camera.zoom * par + VIEW_W / 2;
    const y = (s.y - camera.y) * camera.zoom * par + VIEW_H / 2;
    if (x < -2 || y < -2 || x > VIEW_W + 2 || y > VIEW_H + 2) continue;
    const tw = 0.6 + 0.4 * Math.sin(time * 2 + s.x);
    ctx.globalAlpha = (0.25 + s.m * 0.75) * tw;
    ctx.fillStyle = s.tint;
    const r = 0.6 + s.m * 1.6;
    ctx.fillRect(x - r / 2, y - r / 2, r, r);
  }
  ctx.globalAlpha = 1;
}

function drawGraticule(ctx, camera, sector) {
  const step = 500;
  ctx.save();
  ctx.strokeStyle = INK.goldFaint;
  ctx.lineWidth = 1;
  ctx.font = font(11, { mono: true });
  ctx.fillStyle = 'rgba(224,187,108,0.45)';
  for (let gx = 0; gx <= sector.width; gx += step) {
    const a = worldToScreen(camera, gx, 0);
    const b = worldToScreen(camera, gx, sector.height);
    if (a.x < -10 || a.x > VIEW_W + 10) continue;
    ctx.beginPath();
    ctx.moveTo(a.x, Math.max(0, a.y));
    ctx.lineTo(b.x, Math.min(VIEW_H, b.y));
    ctx.stroke();
    ctx.fillText(`${gx / 100}h`, a.x + 4, Math.max(a.y, 0) + 74);
  }
  for (let gy = 0; gy <= sector.height; gy += step) {
    const a = worldToScreen(camera, 0, gy);
    const b = worldToScreen(camera, sector.width, gy);
    if (a.y < -10 || a.y > VIEW_H + 10) continue;
    ctx.beginPath();
    ctx.moveTo(Math.max(0, a.x), a.y);
    ctx.lineTo(Math.min(VIEW_W, b.x), b.y);
    ctx.stroke();
  }
  // The sector's edge, ruled twice like a plate border.
  const tl = worldToScreen(camera, 0, 0);
  const br = worldToScreen(camera, sector.width, sector.height);
  ctx.strokeStyle = INK.goldDim;
  ctx.lineWidth = 2;
  ctx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
  ctx.restore();
}

function drawRegions(ctx, camera, sector) {
  ctx.save();
  ctx.textAlign = 'center';
  for (const band of TIER_BANDS) {
    const p = worldToScreen(camera, (band.x0 + band.x1) / 2, 170);
    ctx.font = font(Math.max(14, 34 * camera.zoom), { italic: true });
    ctx.fillStyle = 'rgba(224,187,108,0.22)';
    ctx.fillText(band.name.split('').join(' '), p.x, p.y);
    const q = worldToScreen(camera, (band.x0 + band.x1) / 2, sector.height - 140);
    ctx.fillText(band.name.split('').join(' '), q.x, q.y);
  }
  ctx.restore();
}

function drawVeil(ctx, camera, sector, veilOpen, time) {
  const tex = veilTexture(sector);
  const p = worldToScreen(camera, tex.x0, 0);
  const w = tex.canvas.width * tex.scale * camera.zoom;
  const h = tex.canvas.height * tex.scale * camera.zoom;
  if (p.x > VIEW_W || p.x + w < 0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = veilOpen ? 0.45 : 0.85 + Math.sin(time * 0.8) * 0.05;
  ctx.drawImage(tex.canvas, p.x, p.y, w, h);
  ctx.restore();
}

/** The Veil's name and state, written up its band (placed after the ring labels, which matter more). */
function drawVeilLabel(ctx, camera, sector, veilOpen) {
  const mid = worldToScreen(camera, (sector.veil.x0 + sector.veil.x1) / 2, camera.y);
  if (mid.x < 316 || mid.x > 966) return;
  ctx.save();
  const text = veilOpen ? 'VEIL OPENED BY THE LENS' : 'THE VEIL  ·  HULL −11/s';
  ctx.font = font(16, { bold: true });
  const half = ctx.measureText(text).width / 2 + 6;
  // Written up the band, at the first height where it is not under the callout or a price tag.
  const bandHalf = ((sector.veil.x1 - sector.veil.x0) / 2) * camera.zoom;
  let spot = null;
  for (const dx of [0, -bandHalf * 0.6, bandHalf * 0.6]) {
    const sweep = Array.from({ length: 69 }, (_, i) => 80 + i * 10);
    for (const y of [mid.y - 120, mid.y + 120, ...sweep]) {
      const yy = Math.min(VIEW_H - 40 - half, Math.max(72 + half, y));
      const xx = mid.x + dx;
      if (!overlapsBlock(xx - 12, yy - half, xx + 12, yy + half)) {
        spot = { x: xx, y: yy };
        break;
      }
    }
    if (spot) break;
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = veilOpen ? INK.good : '#f3c6ff';
  if (spot) {
    labelBlocks.push({ x0: spot.x - 12, y0: spot.y - half, x1: spot.x + 12, y1: spot.y + half });
    ctx.translate(spot.x, spot.y);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(text, 0, 0);
  } else {
    // No room up the band: write it across the band instead, on a dark slip.
    for (let y = 90; y < VIEW_H - 50; y += 10) {
      const x = Math.max(316 + half, Math.min(966 - half, mid.x));
      if (overlapsBlock(x - half, y - 12, x + half, y + 8)) continue;
      labelBlocks.push({ x0: x - half, y0: y - 12, x1: x + half, y1: y + 8 });
      ctx.fillStyle = 'rgba(6,10,21,0.75)';
      ctx.fillRect(x - half, y - 15, half * 2, 21);
      ctx.fillStyle = veilOpen ? INK.good : '#f3c6ff';
      ctx.fillText(text, x, y);
      break;
    }
  }
  ctx.restore();
}

function drawHazards(ctx, camera, sector, time) {
  for (const h of sector.hazards) {
    const p = worldToScreen(camera, h.x, h.y);
    const r = h.r * camera.zoom;
    if (p.x + r < 0 || p.x - r > VIEW_W || p.y + r < 0 || p.y - r > VIEW_H) continue;
    ctx.save();
    if (h.kind === 'storm') {
      const g = ctx.createRadialGradient(p.x, p.y, r * 0.1, p.x, p.y, r);
      g.addColorStop(0, 'rgba(120,220,255,0.28)');
      g.addColorStop(0.7, 'rgba(110,90,255,0.16)');
      g.addColorStop(1, 'rgba(110,90,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(127,230,255,0.45)';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * (0.3 + i * 0.17), time * (0.6 + i * 0.2) + i, time * (0.6 + i * 0.2) + i + 2.2);
        ctx.stroke();
      }
      if (Math.sin(time * 7 + h.seed) > 0.6) {
        ctx.strokeStyle = 'rgba(220,250,255,0.9)';
        ctx.beginPath();
        let lx = p.x + Math.cos(time * 3 + h.seed) * r * 0.5;
        let ly = p.y + Math.sin(time * 3 + h.seed) * r * 0.5;
        ctx.moveTo(lx, ly);
        for (let k = 0; k < 5; k++) {
          lx += Math.cos(k * 2.1 + h.seed) * r * 0.12;
          ly += Math.sin(k * 1.7 + h.seed) * r * 0.12;
          ctx.lineTo(lx, ly);
        }
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = '#8f8676';
      for (const rock of debrisRocks(h)) {
        const q = worldToScreen(camera, rock.x, rock.y);
        ctx.beginPath();
        ctx.arc(q.x, q.y, Math.max(1, rock.r * camera.zoom), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = h.kind === 'storm' ? 'rgba(127,230,255,0.55)' : 'rgba(200,190,170,0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = font(12, { bold: true });
    ctx.textAlign = 'center';
    ctx.fillStyle = h.kind === 'storm' ? INK.storm : '#d8cfbd';
    ctx.fillText(`${h.label}  −HULL`, p.x, p.y - r - 6);
    ctx.restore();
  }
}

function drawOrbits(ctx, camera, sector) {
  ctx.save();
  ctx.strokeStyle = 'rgba(224,187,108,0.22)';
  ctx.setLineDash([2, 5]);
  ctx.lineWidth = 1;
  const byId = sector.byId;
  for (const b of sector.bodies) {
    if (!b.orbit || !b.charted) continue;
    const parent = byId.get(b.orbit.parent);
    const p = worldToScreen(camera, parent.x, parent.y);
    const r = b.orbit.r * camera.zoom;
    if (p.x + r < 0 || p.x - r > VIEW_W || p.y + r < 0 || p.y - r > VIEW_H) continue;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/** Screen radius of a body: true to scale, but never too small to read as a place. */
export function bodyScreenRadius(body, zoom) {
  // Like a printed atlas, worlds are drawn a little larger than their orbits would allow.
  const stellar = body.kind === 'star' || body.kind === 'pulsar';
  const min = body.kind === 'moon' ? 4 : stellar ? 9 : 8;
  return Math.max(min, body.radius * zoom * (stellar ? 1 : 1.3));
}

function surveyMark(ctx, expedition, body, x, y, r) {
  const d = body.discoveryId ? discoveryById(body.discoveryId) : null;
  const found = d && expedition.found.some((f) => f.id === d.id);
  ctx.save();
  if (found) {
    const color = RARITY[d.rarity].color;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r + 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = color;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      ctx.fillRect(x + Math.cos(a) * (r + 7) - 2, y + Math.sin(a) * (r + 7) - 2, 4, 4);
    }
  } else if (body.scanned && d && d.where === 'surface') {
    ctx.fillStyle = INK.scan;
    ctx.font = font(12, { bold: true });
    ctx.textAlign = 'center';
    ctx.fillText('▼ SURFACE SIGNAL', x, y - r - 10);
  } else if (!body.scanned && body.kind !== 'star') {
    ctx.strokeStyle = 'rgba(243,231,200,0.6)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(x, y, r + 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = INK.cream;
    ctx.font = font(14, { bold: true });
    ctx.textAlign = 'center';
    ctx.fillText('?', x + r + 10, y - r - 2);
  }
  ctx.restore();
}

function drawBodies(ctx, expedition, camera, time, labelled) {
  const { sector } = expedition;
  for (const b of sector.bodies) {
    const stellar = b.kind === 'star' || b.kind === 'pulsar';
    if (!b.charted && !stellar) continue;
    const p = worldToScreen(camera, b.x, b.y);
    const r = bodyScreenRadius(b, camera.zoom);
    if (p.x + r * 5 < 0 || p.x - r * 5 > VIEW_W || p.y + r * 5 < 0 || p.y - r * 5 > VIEW_H) continue;
    ctx.save();
    if (stellar && !b.scanned) ctx.globalAlpha = 0.75;
    drawBody(ctx, b, p.x, p.y, r, time);
    ctx.restore();
    surveyMark(ctx, expedition, b, p.x, p.y, r);
    if (!labelled) continue;
    ctx.save();
    ctx.font = font(b.kind === 'station' ? 15 : stellar ? 15 : 13, { italic: !stellar && b.kind !== 'station', bold: stellar || b.kind === 'station' });
    ctx.fillStyle = b.kind === 'station' ? INK.gold : stellar ? hexAlpha(b.star.color, 0.95) : INK.cream;
    // A docked LARK sits off the station's right side; its name then goes on the left.
    const shipHere = expedition.docked === b;
    ctx.textAlign = shipHere ? 'right' : 'left';
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 4;
    const lx = shipHere ? p.x - r - 8 : p.x + r + 8;
    const ly = p.y + (stellar ? r + 18 : 4);
    ctx.fillText(b.name, lx, ly);
    if (stellar && !b.scanned) {
      ctx.font = font(11, { bold: true });
      ctx.fillStyle = 'rgba(243,231,200,0.55)';
      ctx.fillText('UNCHARTED SYSTEM', lx, ly + 14);
    } else if (b.kind === 'station') {
      ctx.font = font(11, { bold: true });
      ctx.fillStyle = INK.good;
      ctx.fillText(b.home ? 'HOME · FREE REFIT' : `FUEL ${b.fuelPrice}₡`, lx, ly + 14);
    }
    ctx.restore();
  }
}

function drawFlashes(ctx, expedition, camera) {
  for (const f of expedition.flashes) {
    const p = worldToScreen(camera, f.x, f.y);
    const k = f.t / 3;
    ctx.save();
    if (f.find) {
      // A find: rays of its rarity's colour burst out and fade, rarer finds throwing more.
      const color = RARITY[f.find].color;
      const rays = 8 + RARITY[f.find].rank * 4;
      const ease = 1 - (1 - Math.min(1, f.t / 1.2)) ** 3;
      ctx.strokeStyle = hexAlpha(color, 0.9 * (1 - k));
      ctx.lineWidth = 2;
      for (let i = 0; i < rays; i++) {
        const a = (i / rays) * Math.PI * 2 + 0.2;
        const r0 = 18 + ease * 26;
        const r1 = r0 + 10 + ease * 30 * (i % 2 ? 0.6 : 1);
        ctx.beginPath();
        ctx.moveTo(p.x + Math.cos(a) * r0, p.y + Math.sin(a) * r0);
        ctx.lineTo(p.x + Math.cos(a) * r1, p.y + Math.sin(a) * r1);
        ctx.stroke();
      }
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 16 + ease * 50, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      continue;
    }
    ctx.strokeStyle = `rgba(95,240,210,${1 - k})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 10 + k * 30, 0, Math.PI * 2);
    ctx.stroke();
    if (f.t < 2) {
      ctx.fillStyle = `rgba(95,240,210,${1 - f.t / 2})`;
      ctx.font = font(11, { bold: true });
      ctx.textAlign = 'center';
      ctx.fillText('CHARTED', p.x, p.y + 30 + k * 10);
    }
    ctx.restore();
  }
}

// Screen rectangles the chart's ring labels must keep clear of this frame: the discovery
// callout, the route's cost tag and the labels already placed.
let labelBlocks = [];

// Lines a label must not sit on (the planned route), as screen segments.
let labelLines = [];

function overlapsBlock(x0, y0, x1, y1) {
  if (labelBlocks.some((b) => x0 < b.x1 && x1 > b.x0 && y0 < b.y1 && y1 > b.y0)) return true;
  // A line crosses the box if any of its points, sampled every 6 px, lies inside.
  return labelLines.some(({ a, b }) => {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 6);
    for (let i = 0; i <= n; i++) {
      const x = a.x + ((b.x - a.x) * i) / n;
      const y = a.y + ((b.y - a.y) * i) / n;
      if (x > x0 && x < x1 && y > y0 && y < y1) return true;
    }
    return false;
  });
}

/** A point on a ring, inside the open chart, where a label `w` wide fits without covering anything. */
function ringLabelPoint(cx, cy, r, w = 200, dy = 0) {
  for (let deg = -60; deg < 300; deg += 15) {
    const a = (deg * Math.PI) / 180;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    const x0 = x - w / 2;
    const y0 = y + dy - 10;
    if (x0 < 316 || x0 + w > 966 || y0 < 72 || y0 + 20 > 764) continue;
    if (overlapsBlock(x0, y0, x0 + w, y0 + 20)) continue;
    labelBlocks.push({ x0, y0, x1: x0 + w, y1: y0 + 20 });
    return { x, y };
  }
  return null;
}

function drawRangeRings(ctx, expedition, camera) {
  const { ship, ledger } = expedition;
  const p = worldToScreen(camera, ship.x, ship.y);
  ctx.save();
  // A find that changed the tank grows the rings from where they were, leaving the old one as a ghost.
  const c = expedition.callout;
  const before = c?.before && expedition.mode === 'flight' ? c.before : null;
  for (const mode of ['drift', 'burn']) {
    const now = rangeFor(ledger, mode);
    const was = before ? before[mode] : now;
    // Only the find's own effect counts (fuel burned since then is not the find's doing).
    const grew = before ? c.after[mode] - was > 5 : false;
    const k = grew ? 1 - (1 - Math.min(1, c.t / 0.6)) ** 3 : 1;
    const r = (was + (now - was) * k) * camera.zoom;
    const color = mode === 'burn' ? INK.burn : INK.drift;
    const chosen = expedition.driveMode === mode;
    if (grew) {
      ctx.strokeStyle = hexAlpha(color, 0.35);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([2, 5]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, was * camera.zoom, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = font(11, { bold: true });
      const wasText = `WAS ${Math.round(was)}`;
      const gw = ctx.measureText(wasText).width + 8;
      const gp = ringLabelPoint(p.x, p.y, was * camera.zoom, gw);
      if (gp) {
        ctx.fillStyle = 'rgba(6,10,21,0.8)';
        ctx.fillRect(gp.x - gw / 2, gp.y - 8, gw, 16);
        ctx.fillStyle = hexAlpha(color, 0.8);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(wasText, gp.x, gp.y);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
      }
    }
    ctx.strokeStyle = hexAlpha(color, chosen ? 0.85 : 0.45);
    ctx.lineWidth = chosen ? 2.2 : 1.4;
    ctx.setLineDash(mode === 'drift' ? [10, 7] : [16, 5]);
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    const text = grew
      ? `${DRIVE_MODES[mode].label} RANGE ${Math.round(was)} → ${Math.round(c.after[mode])}  ·  ${c.discovery.name.toUpperCase()}`
      : `${DRIVE_MODES[mode].label} RANGE ${Math.round(now)}  ·  ${Math.round(ledger.fuel)} FUEL`;
    ctx.font = font(12, { bold: true });
    const w = ctx.measureText(text).width + 10;
    const lp = ringLabelPoint(p.x, p.y, r, w);
    if (lp) {
      ctx.fillStyle = 'rgba(6,10,21,0.85)';
      ctx.fillRect(lp.x - w / 2, lp.y - 9, w, 18);
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, lp.x, lp.y);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    }
  }
  ctx.restore();
}

/** Where the discovery callout sits on screen (in flight it leaves room for the leader line). */
export function calloutBox(flight) {
  const w = 430;
  return { x: VIEW_W / 2 - w / 2 - (flight ? 20 : 0), y: 86, w, h: 128 };
}

/** The route's cost tag: its lines and where it sits, so ring labels can keep clear of it. */
function routeTag(ctx, expedition, camera) {
  const plan = expedition.plan?.[expedition.driveMode];
  if (expedition.course || !plan) return null;
  const color = plan.mode === 'burn' ? INK.burn : INK.drift;
  const from = worldToScreen(camera, expedition.ship.x, expedition.ship.y);
  const to = worldToScreen(camera, plan.aim.x, plan.aim.y);
  const lines = [
    { text: `${DRIVE_MODES[plan.mode].label}  ·  −${Math.round(plan.fuel)} FUEL  ·  ${plan.days.toFixed(1)} DAYS`, color },
    { text: `ARRIVE DAY ${Math.floor(plan.arriveDay)}${plan.reachable ? '' : '  ·  NOT ENOUGH FUEL'}`, color: plan.reachable && !plan.late ? INK.cream : INK.warn },
  ];
  for (const hz of plan.hazards) lines.push({ text: `${hz.label}  −${Math.ceil(hz.hull)} HULL`, color: INK.warn });
  ctx.save();
  ctx.font = font(13, { bold: true, mono: true });
  const w = Math.max(...lines.map((l) => ctx.measureText(l.text).width)) + 18;
  ctx.restore();
  const h = lines.length * 18 + 10;
  const tx = Math.max(310, Math.min(970 - w, (from.x + to.x) / 2 - w / 2));
  const ty = Math.max(70, Math.min(740 - h, (from.y + to.y) / 2 - h - 12));
  return { lines, color, x: tx, y: ty, w, h };
}

/** The priced route: line to the intercept point, a cost tag and the arrival marker. */
function drawRoute(ctx, expedition, camera, tag) {
  const course = expedition.course;
  const plan = course ? course.plan : expedition.plan?.[expedition.driveMode];
  if (!plan) return;
  const color = plan.mode === 'burn' ? INK.burn : INK.drift;
  const from = course ? worldToScreen(camera, expedition.ship.x, expedition.ship.y) : worldToScreen(camera, expedition.ship.x, expedition.ship.y);
  const to = worldToScreen(camera, plan.aim.x, plan.aim.y);
  ctx.save();
  ctx.strokeStyle = plan.reachable ? color : INK.warn;
  ctx.lineWidth = 2.5;
  ctx.setLineDash([10, 6]);
  ctx.lineDashOffset = -expedition.time * 30;
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
  ctx.setLineDash([]);
  // Where the target is now versus where it will be: orbital drift made visible.
  const body = plan.target.body;
  if (body && !course) {
    const now = worldToScreen(camera, body.x, body.y);
    ctx.strokeStyle = 'rgba(243,231,200,0.5)';
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    ctx.moveTo(now.x, now.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(to.x, to.y, 9, 0, Math.PI * 2);
  ctx.moveTo(to.x - 14, to.y);
  ctx.lineTo(to.x + 14, to.y);
  ctx.moveTo(to.x, to.y - 14);
  ctx.lineTo(to.x, to.y + 14);
  ctx.stroke();
  if (course || !tag) {
    ctx.restore();
    return;
  }
  // Cost tag at the middle of the line.
  ctx.font = font(13, { bold: true, mono: true });
  ctx.fillStyle = 'rgba(6,10,21,0.9)';
  ctx.fillRect(tag.x, tag.y, tag.w, tag.h);
  ctx.strokeStyle = tag.color;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(tag.x + 0.5, tag.y + 0.5, tag.w - 1, tag.h - 1);
  tag.lines.forEach((l, i) => {
    ctx.fillStyle = l.color;
    ctx.fillText(l.text, tag.x + 9, tag.y + 20 + i * 18);
  });
  ctx.restore();
}

/**
 * Echoes: each is a wedge of the chart, out from the world that heard it, where an unread find
 * lies. Sonar ripples run outward through the wedge; a strong echo (a wonder) is drawn bolder.
 */
function drawEchoes(ctx, expedition, camera, time) {
  if (expedition.echoes.length === 0) return;
  // World names are drawn later, on top: an echo's label keeps clear of where they will go.
  const names = [];
  ctx.save();
  ctx.font = font(13, { italic: true });
  for (const b of expedition.sector.bodies) {
    if (!b.charted && b.kind !== 'star' && b.kind !== 'pulsar') continue;
    const p = worldToScreen(camera, b.x, b.y);
    const r = bodyScreenRadius(b, camera.zoom);
    if (p.x < 300 || p.x > 980 || p.y < 60 || p.y > 760) continue;
    names.push({ x0: p.x - r, y0: p.y - r - 2, x1: p.x + r + 12 + ctx.measureText(b.name).width, y1: p.y + r + 20 });
  }
  ctx.restore();
  for (const e of expedition.echoes) {
    const o = worldToScreen(camera, e.x, e.y);
    // A new echo runs out from the world that heard it, then settles into its wedge.
    const grow = 1 - (1 - Math.min(1, (expedition.time - (e.born ?? -9)) / 0.9)) ** 3;
    const r0 = e.dist * 0.8 * camera.zoom * grow;
    const r1 = e.dist * 1.2 * camera.zoom * grow;
    const a0 = e.angle - ECHO_SPREAD;
    const a1 = e.angle + ECHO_SPREAD;
    const ink = e.strong ? 1 : 0.65;
    ctx.save();
    ctx.beginPath();
    ctx.arc(o.x, o.y, r1, a0, a1);
    ctx.arc(o.x, o.y, r0, a1, a0, true);
    ctx.closePath();
    ctx.fillStyle = hexAlpha(INK.scan, (0.13 + 0.04 * Math.sin(time * 2)) * ink);
    ctx.fill();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = hexAlpha(INK.scan, 0.85 * ink);
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const k = (time * 0.4 + i / 3) % 1;
      ctx.strokeStyle = hexAlpha(INK.scan, 0.75 * (1 - k) * ink);
      ctx.beginPath();
      ctx.arc(o.x, o.y, r0 + (r1 - r0) * k, a0 + 0.02, a1 - 0.02);
      ctx.stroke();
    }
    const dx = Math.cos(e.angle);
    const dy = Math.sin(e.angle);
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = hexAlpha(INK.scan, 0.5 * ink);
    ctx.setLineDash([2, 6]);
    ctx.beginPath();
    ctx.moveTo(o.x + dx * 14, o.y + dy * 14);
    ctx.lineTo(o.x + dx * r0, o.y + dy * r0);
    ctx.stroke();
    ctx.setLineDash([]);
    const text = e.rumour ? 'RUMOUR · A WONDER HERE ?' : `${e.strong ? 'STRONG ECHO · A WONDER' : 'FAINT ECHO'}  ~${Math.round(e.dist / 10) * 10}`;
    ctx.font = font(11, { bold: true });
    const w = ctx.measureText(text).width + 10;
    // Anywhere inside the wedge will do: middle first, then toward its ends and sides.
    const spots = [];
    for (const rf of [0.5, 0.3, 0.7, 0.1, 0.9]) for (const af of [0, -0.6, 0.6]) spots.push([r0 + (r1 - r0) * rf, e.angle + af * ECHO_SPREAD]);
    // Failing that, just past either end of the wedge, on its bearing.
    spots.push([r1 + 14, e.angle], [Math.max(20, r0 - 14), e.angle], [r1 + 30, e.angle]);
    for (const [r, a] of spots) {
      const x = o.x + Math.cos(a) * r;
      const y = o.y + Math.sin(a) * r;
      if (x - w / 2 < 316 || x + w / 2 > 966 || y < 82 || y > 740) continue;
      if (overlapsBlock(x - w / 2, y - 8, x + w / 2, y + 8)) continue;
      if (names.some((n) => x - w / 2 < n.x1 && x + w / 2 > n.x0 && y - 8 < n.y1 && y + 8 > n.y0)) continue;
      labelBlocks.push({ x0: x - w / 2, y0: y - 8, x1: x + w / 2, y1: y + 8 });
      ctx.fillStyle = 'rgba(6,20,24,0.8)';
      ctx.fillRect(x - w / 2, y - 8, w, 16);
      ctx.fillStyle = hexAlpha(INK.scan, 0.6 + 0.4 * ink);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x, y);
      break;
    }
    ctx.restore();
  }
}

function drawPulses(ctx, expedition, camera) {
  for (const pulse of expedition.pulses) {
    const p = worldToScreen(camera, pulse.x, pulse.y);
    const r = pulse.r * camera.zoom;
    const fade = pulse.r >= pulse.chartR ? Math.max(0, 1 - (pulse.age - pulse.chartR / 820) / 0.6) : 1;
    ctx.save();
    const g = ctx.createRadialGradient(p.x, p.y, Math.max(0, r - 50), p.x, p.y, r);
    g.addColorStop(0, 'rgba(95,240,210,0)');
    g.addColorStop(1, `rgba(95,240,210,${0.22 * fade})`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `rgba(95,240,210,${0.95 * fade})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = `rgba(95,240,210,${0.5 * fade})`;
    ctx.setLineDash([4, 6]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.min(r, pulse.deepR * camera.zoom), 0, Math.PI * 2);
    ctx.stroke();
    // Name the wave where it can be read: on the ring, toward the open middle of the chart.
    ctx.font = font(12, { bold: true });
    const text = `SCAN PULSE  ·  ${pulse.found} READ  ·  ${pulse.charted} NEWLY CHARTED`;
    const w = ctx.measureText(text).width + 12;
    const lp = fade > 0.3 && r > 60 ? ringLabelPoint(p.x, p.y, r, w, 21) : null;
    if (lp) {
      ctx.fillStyle = `rgba(6,20,24,${0.85 * fade})`;
      ctx.fillRect(lp.x - w / 2, lp.y + 12, w, 18);
      ctx.fillStyle = `rgba(95,240,210,${fade})`;
      ctx.textAlign = 'center';
      ctx.fillText(text, lp.x, lp.y + 25);
    }
    ctx.restore();
  }
}

/** Draws the whole flight view of the chart; `markers` adds the edge chevrons (live flight only). */
export function drawFlightChart(ctx, expedition, camera, time, { markers = false } = {}) {
  const { sector, ship } = expedition;
  drawPaper(ctx, camera, sector, time);
  // Chart labels must not hide under the callout or the route's price.
  const tag = routeTag(ctx, expedition, camera);
  labelBlocks = [];
  if (expedition.callout && expedition.mode === 'flight') {
    const c = calloutBox(true);
    labelBlocks.push({ x0: c.x, y0: c.y, x1: c.x + c.w, y1: c.y + c.h });
  }
  if (tag) labelBlocks.push({ x0: tag.x, y0: tag.y, x1: tag.x + tag.w, y1: tag.y + tag.h });
  const plan = expedition.course ? expedition.course.plan : expedition.plan?.[expedition.driveMode];
  labelLines = plan ? [{ a: worldToScreen(camera, ship.x, ship.y), b: worldToScreen(camera, plan.aim.x, plan.aim.y) }] : [];
  drawGraticule(ctx, camera, sector);
  drawRegions(ctx, camera, sector);
  drawVeil(ctx, camera, sector, expedition.veilOpen, time);
  drawHazards(ctx, camera, sector, time);
  drawOrbits(ctx, camera, sector);
  drawRangeRings(ctx, expedition, camera);
  drawEchoes(ctx, expedition, camera, time);
  drawPulses(ctx, expedition, camera);
  drawVeilLabel(ctx, camera, sector, expedition.veilOpen);
  drawBodies(ctx, expedition, camera, time, true);
  drawFlashes(ctx, expedition, camera);
  drawRoute(ctx, expedition, camera, tag);
  const toScreen = (x, y) => worldToScreen(camera, x, y);
  drawTrail(ctx, ship.trail, toScreen);
  const p = toScreen(ship.x, ship.y);
  drawVelocityTick(ctx, ship, p.x, p.y, camera.zoom);
  // The LARK is drawn at a fixed screen length, larger than its scale, so it reads at any zoom.
  drawShip(ctx, ship, p.x, p.y, SHIP_SCREEN_LENGTH, time, expedition.course?.mode ?? 'burn');
  if (markers) drawEdgeMarkers(ctx, expedition, camera);
  else edgeMarkers = [];
}

const SHIP_SCREEN_LENGTH = 62;

// ---- edge markers: what lies past the frame -----------------------------------------------

// The chart between the HUD cards, above the context prompt.
const OPEN_CHART = { x0: 316, y0: 74, x1: 966, y1: 726 };
let edgeMarkers = [];

/** The markers drawn this frame, for clicks: [{ x, y, body }]. */
export function edgeMarkerHits() {
  return edgeMarkers;
}

/**
 * Stars and stations beyond the frame but within DRIFT reach of the fuel aboard get a chevron on
 * the edge of the open chart, with name and distance: somewhere to go, even from an empty view.
 */
function drawEdgeMarkers(ctx, expedition, camera) {
  edgeMarkers = [];
  const { ship, sector, ledger } = expedition;
  const reach = Math.max(rangeFor(ledger, 'drift'), 600);
  const cx = (OPEN_CHART.x0 + OPEN_CHART.x1) / 2;
  const cy = (OPEN_CHART.y0 + OPEN_CHART.y1) / 2;
  const candidates = sector.bodies
    .filter((b) => b.kind === 'star' || b.kind === 'pulsar' || (b.kind === 'station' && b.charted))
    .map((b) => ({ b, p: worldToScreen(camera, b.x, b.y), d: Math.hypot(b.x - ship.x, b.y - ship.y) }))
    // Off the open chart (a body peeking out from under a card still counts as on it).
    .filter(({ p, d }) => d < reach && (p.x < OPEN_CHART.x0 - 30 || p.x > OPEN_CHART.x1 + 30 || p.y < OPEN_CHART.y0 - 30 || p.y > OPEN_CHART.y1 + 30))
    .sort((a, b) => a.d - b.d)
    .slice(0, 6);
  ctx.save();
  for (const { b, p, d } of candidates) {
    // Where the line from the chart's middle to the body leaves the open chart.
    const dx = p.x - cx;
    const dy = p.y - cy;
    const t = Math.min(
      dx > 0 ? (OPEN_CHART.x1 - 18 - cx) / dx : dx < 0 ? (OPEN_CHART.x0 + 18 - cx) / dx : Infinity,
      dy > 0 ? (OPEN_CHART.y1 - 18 - cy) / dy : dy < 0 ? (OPEN_CHART.y0 + 18 - cy) / dy : Infinity,
    );
    const x = cx + dx * t;
    const y = cy + dy * t;
    const a = Math.atan2(dy, dx);
    // Name and distance sit on the inner side of the chevron; skip one that would cover another.
    ctx.font = font(11, { bold: true });
    const label = `${b.name.toUpperCase()}  ${Math.round(d)}`;
    const w = ctx.measureText(label).width + 8;
    const tx = x - Math.cos(a) * 18;
    const ty = y - Math.sin(a) * 18 + 4;
    const box = { x0: dx > 0 ? tx - w + 4 : tx - 4, y0: ty - 11, x1: (dx > 0 ? tx - w + 4 : tx - 4) + w, y1: ty + 4 };
    // Markers come last and give way to every label already on the chart.
    const crowded = edgeMarkers.some((m) => Math.hypot(m.x - x, m.y - y) < 34 || (box.x0 < m.box.x1 && box.x1 > m.box.x0 && box.y0 < m.box.y1 && box.y1 > m.box.y0));
    if (crowded || edgeMarkers.length >= 4 || overlapsBlock(Math.min(box.x0, x - 12), Math.min(box.y0, y - 10), Math.max(box.x1, x + 12), Math.max(box.y1, y + 10))) continue;
    labelBlocks.push(box);
    const color = b.kind === 'station' ? INK.gold : b.scanned ? hexAlpha(b.star.color, 0.95) : INK.cream;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(12, 0);
    ctx.lineTo(-4, -8);
    ctx.lineTo(0, 0);
    ctx.lineTo(-4, 8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.textAlign = dx > 0 ? 'right' : 'left';
    ctx.fillStyle = 'rgba(6,10,21,0.7)';
    ctx.fillRect(box.x0, box.y0, w, 15);
    ctx.fillStyle = color;
    ctx.fillText(label, tx, ty);
    edgeMarkers.push({ x, y, body: b, box });
  }
  ctx.restore();
}

/** The scan's deep-read radius around the ship, shown faintly while a target is picked. */
export function deepReadRadius(expedition) {
  return scanRanges(expedition).deep;
}

// ---- the whole-sector plate ----------------------------------------------------------------

/**
 * Draws the whole sector into a rectangle: regions, the Veil, hazards, charted bodies by
 * survey state, the route flown so far and the ship. Used by the minimap, the chart
 * overlay (M) and the results screen.
 */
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
  if (expedition.ending && expedition.ending.reason !== 'returned' && detail) {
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
    const words = { late: 'DAY 45 PASSED HERE', lost: 'HULL BREACHED HERE', stranded: 'ADRIFT HERE' }[expedition.ending.reason];
    ctx.font = font(11, { bold: true });
    const w = ctx.measureText(words).width + 10;
    // Below, above, then either side of the cross: wherever it covers no other name.
    const spots = [[-w / 2, 11], [-w / 2, -27], [11, -8], [-11 - w, -8]].map(([dx, dy]) => ({ x: Math.min(rect.x + rect.w - w - 4, Math.max(rect.x + 4, sp.x + dx)), y: sp.y + dy }));
    const free = spots.find((s) => !placed.some((o) => s.x < o.x1 && s.x + w > o.x0 && s.y < o.y1 && s.y + 16 > o.y0)) ?? spots[0];
    ctx.fillStyle = 'rgba(6,10,21,0.85)';
    ctx.fillRect(free.x, free.y, w, 16);
    ctx.fillStyle = INK.warn;
    ctx.textAlign = 'left';
    ctx.fillText(words, free.x + 5, free.y + 12);
  }
  if (!expedition.ending) {
    const sp = P(ship.x, ship.y);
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
