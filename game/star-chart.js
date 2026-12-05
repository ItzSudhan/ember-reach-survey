// The star chart: the flight view of the sector drawn as an atlas plate. Paper and graticule,
// the four survey regions, the Veil nebula (with a lane of chevrons once the Lens opens it),
// ion storms and debris, orbits, every charted
// body with its name and survey mark, the BURN and DRIFT range rings, the priced route line,
// scan pulses, echo wedges, the drift trail, the LARK and chevrons for what lies past the frame.
// Every label keeps clear of the others and of the world names. The camera lives in
// chart-camera.js and the small whole-sector plate in sector-plate.js.
import { drawBody, hexAlpha } from './planet-painter.js';
import { drawShip, drawTrail, drawVelocityTick } from './ship-painter.js';
import { INK, font } from './palette.js';
import { createRng, createValueNoise } from './seeded-random.js';
import { TIER_BANDS } from './sector-generator.js';
import { rangeFor, DRIVE_MODES, reRouting } from './route-planner.js';
import { discoveryById, RARITY } from './discovery-table.js';
import { scanRanges, ECHO_SPREAD } from './scanner.js';
import { VIEW_W, VIEW_H, worldToScreen } from './chart-camera.js';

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

/** The Veil nebula painted once per sector (the flight chart and the sector plate both draw it). */
export function veilTexture(sector) {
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
  if (veilOpen) drawVeilPassage(ctx, camera, sector, time);
}

/** Once the Lens has opened it, the Veil carries rows of chevrons drifting through to the Outer Reach. */
function drawVeilPassage(ctx, camera, sector, time) {
  const a = worldToScreen(camera, sector.veil.x0, 0);
  const b = worldToScreen(camera, sector.veil.x1, sector.height);
  const step = 38;
  const rows = 120 * camera.zoom;
  ctx.save();
  ctx.strokeStyle = INK.good;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  const drift = (time * 18) % step;
  for (let y = a.y + ((rows - (a.y % rows)) % rows); y < Math.min(b.y, VIEW_H); y += rows) {
    if (y < 60) continue;
    for (let x = a.x + drift; x < b.x - 8; x += step) {
      // Brightest in the middle of the band, fading at its edges.
      const k = (x - a.x) / (b.x - a.x);
      ctx.globalAlpha = 0.75 * Math.sin(Math.PI * k);
      ctx.beginPath();
      ctx.moveTo(x - 5, y - 7);
      ctx.lineTo(x + 3, y);
      ctx.lineTo(x - 5, y + 7);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** The Veil's name and state, written up its band (placed after the ring labels, which matter more). */
function drawVeilLabel(ctx, camera, sector, veilOpen) {
  // Centred on the part of the band the open chart shows, so a band half behind the HUD is named too.
  const left = Math.max(OPEN_CHART.x0, worldToScreen(camera, sector.veil.x0, camera.y).x);
  const right = Math.min(OPEN_CHART.x1, worldToScreen(camera, sector.veil.x1, camera.y).x);
  if (right - left < 30) return;
  const mid = { x: (left + right) / 2, y: worldToScreen(camera, 0, camera.y).y };
  ctx.save();
  const text = veilOpen ? 'VEIL OPENED BY THE LENS' : 'THE VEIL  ·  HULL −11/s';
  ctx.font = font(16, { bold: true });
  const half = ctx.measureText(text).width / 2 + 6;
  // Written up the band, at the first height where it is not under the callout or a price tag.
  const bandHalf = (right - left) / 2;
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

function drawHazards(ctx, camera, sector, time, names) {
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
    // Over the hazard's top, slid along it (or under it) to stay in the open chart, clear of the HUD;
    // where a world's name will sit there, under it or just inside its top edge instead.
    const text = `${h.label}  −HULL`;
    const w = ctx.measureText(text).width;
    const lx = Math.max(OPEN_CHART.x0 + w / 2 + 4, Math.min(OPEN_CHART.x1 - w / 2 - 4, p.x));
    const top = p.y - r - 6;
    const under = p.y + r + 18;
    const inOpen = (y) => y - 12 >= OPEN_CHART.y0 && y + 3 <= OPEN_CHART.y1;
    const rows = [top, under, p.y - r + 22].filter(inOpen);
    // Never under the callout or another label (a fragment peeking out reads as a fault).
    const clear = rows.filter((y) => !hitsAny(labelBlocks, lx - w / 2, y - 12, lx + w / 2, y + 3));
    const ly = clear.find((y) => !hitsAny(names, lx - w / 2, y - 12, lx + w / 2, y + 3)) ?? clear[0];
    if (ly !== undefined && Math.abs(lx - p.x) < r + w / 2) {
      ctx.fillText(text, lx, ly);
      labelBlocks.push({ x0: lx - w / 2, y0: ly - 12, x1: lx + w / 2, y1: ly + 3 });
    }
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
    // Its words go on with the names (see signalTag), where they can dodge them.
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
  // Every drawn world's disc on screen, so a name moved aside can keep off them.
  const discs = [];
  for (const b of sector.bodies) {
    if (!b.charted && b.kind !== 'star' && b.kind !== 'pulsar') continue;
    const p = worldToScreen(camera, b.x, b.y);
    discs.push({ b, x: p.x, y: p.y, r: bodyScreenRadius(b, camera.zoom) + 4 });
  }
  // The LARK too: a name beside it goes to its other side when that side is free.
  const lark = worldToScreen(camera, expedition.ship.x, expedition.ship.y);
  discs.push({ b: null, x: lark.x, y: lark.y, r: 24 });
  const card = expedition.callout && expedition.mode === 'flight' ? calloutBox(true, Boolean(expedition.callout.next)) : null;
  // Every world first, then every name, so no world drawn later lands on an earlier one's name.
  const shown = [];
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
    shown.push({ b, p, r, stellar });
  }
  if (!labelled) return;
  // Stars' and stations' names first (two lines, and they never move aside), then the worlds'.
  const firm = (s) => (s.stellar || s.b.kind === 'station' ? 0 : 1);
  shown.sort((a, c) => firm(a) - firm(c));
  for (const { b, p, r, stellar } of shown) {
    ctx.save();
    ctx.font = font(b.kind === 'station' ? 15 : stellar ? 15 : 13, { italic: !stellar && b.kind !== 'station', bold: stellar || b.kind === 'station' });
    ctx.fillStyle = b.kind === 'station' ? INK.gold : stellar ? hexAlpha(b.star.color, 0.95) : INK.cream;
    // A docked LARK sits off the station's right side; its name then goes underneath, centred
    // (on the left it would run under the captain's log at the start of every survey).
    const shipHere = expedition.docked === b;
    const nw = ctx.measureText(b.name).width;
    const jobHere = stellar && !b.scanned && expedition.job?.starId === b.id;
    const second = jobHere ? 190 : stellar && !b.scanned ? 112 : b.kind === 'station' ? 96 : 0;
    const bw = Math.max(nw, second);
    // A world under a HUD column, the top bar or the prompt along the bottom keeps its name to
    // itself: only a scrap would show through (an edge marker names it instead).
    const nameTop = p.y + (stellar ? r + 18 : 4) - 13;
    const nameBottom = nameTop + 17 + (jobHere ? 28 : second ? 14 : 0);
    const underHud = p.x < OPEN_CHART.x0 - 6 || p.x > OPEN_CHART.x1 + 6 || p.y < OPEN_CHART.y0 - 10;
    // A world low on the chart, whose name would run under the prompt, has it set above instead.
    const lift = !shipHere && !underHud && nameBottom > OPEN_CHART.y1 + 6 && p.y < OPEN_CHART.y1 + 24;
    if (!shipHere && (underHud || p.x + r + 8 + bw < OPEN_CHART.x0 || p.x - r > OPEN_CHART.x1 || nameBottom < OPEN_CHART.y0 - 12 || (nameTop > OPEN_CHART.y1 + 4 && !lift))) {
      ctx.restore();
      continue;
    }
    // A name that would run under the HUD cards on the right, or across a neighbouring world,
    // goes on the world's left instead, if the world itself is in the open and the name would
    // cover no other world there.
    const fx0 = p.x - r - 8 - bw;
    const fy = p.y + (stellar ? r + 18 : 4);
    // ...or across a name already set (its second line too).
    const tall = jobHere ? 32 : second ? 18 : 4;
    const blocked = (x0, x1, y = fy) => discs.some((d) => d.b !== b && x0 < d.x + d.r && x1 > d.x - d.r && y - 13 < d.y + d.r && y + 4 > d.y - d.r)
      || hitsAny(nameBlocks, x0, y - 13, x1, y + tall);
    const inOpen = p.x > OPEN_CHART.x0 && p.x < OPEN_CHART.x1;
    const crowded = p.x + r + 8 + bw > OPEN_CHART.x1 || blocked(p.x + r + 8, p.x + r + 8 + bw);
    const flip = !shipHere && inOpen && crowded && fx0 > OPEN_CHART.x0 && !blocked(fx0, p.x - r - 8);
    // Hemmed in on both sides, a plain world's name goes centred underneath it when that is clear.
    // (Nudged back inside the open chart, so long as it still sits under the world.)
    const ux = Math.min(Math.max(p.x, OPEN_CHART.x0 + nw / 2 + 4), OPEN_CHART.x1 - nw / 2 - 4);
    const uy = [p.y + r + 15, p.y + r + 26].find((y) => !blocked(ux - nw / 2, ux + nw / 2, y));
    const liftX = Math.min(Math.max(p.x, OPEN_CHART.x0 + bw / 2 + 4), OPEN_CHART.x1 - bw / 2 - 4);
    const liftY = p.y - r - 8 - tall;
    if (lift && blocked(liftX - bw / 2, liftX + bw / 2, liftY)) {
      ctx.restore();
      continue;
    }
    const under = !lift && !shipHere && !flip && !second && inOpen && crowded && Math.abs(ux - p.x) < nw / 2 - 6 && uy !== undefined;
    // A moon with nowhere clear to put its name goes unnamed (a pointer names it) rather than lay it
    // across its planet.
    if (b.kind === 'moon' && crowded && !flip && !under && !lift && !shipHere) {
      ctx.restore();
      continue;
    }
    const centred = shipHere || under || lift;
    ctx.textAlign = centred ? 'center' : flip ? 'right' : 'left';
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 4;
    const lx = lift ? liftX : under ? ux : shipHere ? p.x : flip ? p.x - r - 8 : p.x + r + 8;
    const ly = lift ? liftY : under ? uy : p.y + (stellar ? r + 18 : shipHere ? r + 30 : 4);
    const x0 = centred ? lx - bw / 2 : flip ? lx - bw : lx;
    // Nor does a name half hidden under the discovery callout show its scraps around the card.
    if (card && !shipHere && x0 < card.x + card.w + 4 && x0 + bw > card.x - 4 && ly - 13 < card.y + card.h + 4 && ly + tall > card.y - 4) {
      ctx.restore();
      continue;
    }
    ctx.fillText(b.name, lx, ly);
    namedIds.add(b.id);
    // (A name set under its world gets a wider berth: a label beside it would read as one phrase.)
    const pad = under ? 14 : 0;
    nameBlocks.push({ x0: x0 - pad, y0: ly - 13, x1: x0 + bw + pad, y1: ly + (jobHere ? 32 : second ? 18 : 4) });
    if (stellar && !b.scanned) {
      ctx.font = font(11, { bold: true });
      ctx.fillStyle = 'rgba(243,231,200,0.55)';
      ctx.fillText('UNCHARTED SYSTEM', lx, ly + 14);
      if (jobHere) {
        // The open job's star: what reading it pays, and for whom.
        ctx.fillStyle = INK.gold;
        ctx.fillText(`JOB FOR ${expedition.job.stationName.toUpperCase()}  +${expedition.job.pay}₡`, lx, ly + 28);
      }
    } else if (b.kind === 'station') {
      ctx.font = font(11, { bold: true });
      ctx.fillStyle = INK.good;
      ctx.fillText(b.home ? 'HOME · FREE REFIT' : `FUEL ${b.fuelPrice}₡`, lx, ly + 14);
    }
    ctx.restore();
  }
  for (const s of shown) signalTag(ctx, expedition, s, discs);
}

/**
 * A world read with a find still on its surface says so over itself, or under itself when a
 * name or another world sits above; with both taken, a lone ▼ marks it.
 */
function signalTag(ctx, expedition, { b, p, r }, discs) {
  const d = b.discoveryId ? discoveryById(b.discoveryId) : null;
  if (!b.scanned || !d || d.where !== 'surface' || expedition.found.some((f) => f.id === d.id)) return;
  ctx.save();
  ctx.fillStyle = INK.scan;
  ctx.font = font(12, { bold: true });
  ctx.textAlign = 'center';
  ctx.shadowColor = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur = 4;
  const text = '▼ SURFACE SIGNAL';
  const w = ctx.measureText(text).width + 4;
  const taken = (y) => {
    const box = [p.x - w / 2, y - 12, p.x + w / 2, y + 3];
    return hitsAny(nameBlocks, ...box) || discs.some((o) => o.b !== b && box[0] < o.x + o.r && box[2] > o.x - o.r && box[1] < o.y + o.r && box[3] > o.y - o.r);
  };
  const y = [p.y - r - 10, p.y + r + 22].find((row) => !taken(row));
  if (y === undefined) ctx.fillText('▼', p.x, p.y - r - 10);
  else {
    ctx.fillText(text, p.x, y);
    nameBlocks.push({ x0: p.x - w / 2, y0: y - 12, x1: p.x + w / 2, y1: y + 3 });
  }
  ctx.restore();
}

function drawFlashes(ctx, expedition, camera) {
  const said = [];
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
    // Worlds charted side by side by one pulse share a single word, not a pile of them.
    const ty = p.y + 30 + k * 10;
    if (f.t < 2 && !hitsAny(said, p.x - 30, ty - 10, p.x + 30, ty + 2) && !hitsAny(nameBlocks, p.x - 30, ty - 10, p.x + 30, ty + 2)) {
      said.push({ x0: p.x - 30, y0: ty - 10, x1: p.x + 30, y1: ty + 2 });
      ctx.fillStyle = `rgba(95,240,210,${1 - f.t / 2})`;
      ctx.font = font(11, { bold: true });
      ctx.textAlign = 'center';
      ctx.fillText('CHARTED', p.x, ty);
    }
    ctx.restore();
  }
}

// Screen rectangles the chart's ring labels must keep clear of this frame: the discovery
// callout, the route's cost tag and the labels already placed.
let labelBlocks = [];

// Lines a label must not sit on (the planned route), as screen segments.
let labelLines = [];

// World and station names as drawn this frame, for the LARK's drift label to keep off.
let nameBlocks = [];

// Bodies whose names the flight chart drawn last wrote (a pointer names the rest).
const namedIds = new Set();

/** Whether the flight chart drawn last wrote this body's name beside it. */
export function nameShown(body) {
  return namedIds.has(body.id);
}

/** Whether a screen box would cover a world's or station's name on the flight chart drawn last. */
export function coversName(x0, y0, x1, y1) {
  return nameBlocks.some((b) => x0 < b.x1 && x1 > b.x0 && y0 < b.y1 && y1 > b.y0);
}

function overlapsBlock(x0, y0, x1, y1) {
  if (labelBlocks.some((b) => x0 < b.x1 && x1 > b.x0 && y0 < b.y1 && y1 > b.y0)) return true;
  return labelLines.some((line) => segmentCrosses(line, x0, y0, x1, y1));
}

/** A point on a ring, inside the open chart, where a label `w` wide fits without covering anything. */
function ringLabelPoint(cx, cy, r, w = 200, dy = 0, keepOff = []) {
  for (let deg = -60; deg < 300; deg += 15) {
    const a = (deg * Math.PI) / 180;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    const x0 = x - w / 2;
    const y0 = y + dy - 10;
    // In the open chart, above the context prompt.
    if (x0 < 316 || x0 + w > 966 || y0 < 72 || y0 + 20 > 730) continue;
    if (overlapsBlock(x0, y0, x0 + w, y0 + 20) || hitsAny(keepOff, x0, y0, x0 + w, y0 + 20)) continue;
    labelBlocks.push({ x0, y0, x1: x0 + w, y1: y0 + 20 });
    return { x, y };
  }
  return null;
}

function hitsAny(boxes, x0, y0, x1, y1) {
  return boxes.some((n) => x0 < n.x1 && x1 > n.x0 && y0 < n.y1 && y1 > n.y0);
}

/**
 * World names are drawn late, on top of the chart's washes and rings: labels drawn before them
 * (hazards, echoes, the scan pulse) keep clear of where each world and its name will go.
 */
function namesToCome(ctx, expedition, camera) {
  const names = [];
  ctx.save();
  ctx.font = font(13, { italic: true });
  for (const b of expedition.sector.bodies) {
    if (!b.charted && b.kind !== 'star' && b.kind !== 'pulsar') continue;
    const p = worldToScreen(camera, b.x, b.y);
    const r = bodyScreenRadius(b, camera.zoom);
    if (p.x < 300 || p.x > 980 || p.y < 60 || p.y > 760) continue;
    const nw = ctx.measureText(b.name).width;
    // A star's name and its UNCHARTED SYSTEM line sit under it; a station's fuel line under its name.
    if (b.kind === 'star' || b.kind === 'pulsar') names.push({ x0: p.x - r, y0: p.y - r - 2, x1: p.x + r + 12 + Math.max(nw * 1.15, b.scanned ? 0 : 112), y1: p.y + r + (b.scanned ? 24 : 38) });
    // A plain world against the HUD cards: its name goes to its left or underneath, so keep both.
    else if (b.kind !== 'station' && p.x + r + 8 + nw > OPEN_CHART.x1) names.push({ x0: p.x - r - 8 - nw, y0: p.y - r - 2, x1: OPEN_CHART.x1, y1: p.y + r + 30 });
    else names.push({ x0: p.x - r, y0: p.y - r - 2, x1: p.x + r + 12 + Math.max(nw, b.kind === 'station' ? 96 : 0), y1: p.y + r + (b.kind === 'station' ? 24 : 20) });
  }
  ctx.restore();
  return names;
}

function drawRangeRings(ctx, expedition, camera, names) {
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
      const gp = ringLabelPoint(p.x, p.y, was * camera.zoom, gw, 0, names);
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
    const lp = ringLabelPoint(p.x, p.y, r, w, 0, names);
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
export function calloutBox(flight, tall = false) {
  const w = 430;
  // A find that changes the next move has a line more, saying how.
  return { x: VIEW_W / 2 - w / 2 - (flight ? 20 : 0), y: 86, w, h: tall ? 152 : 128 };
}

/** The route's cost tag: its lines and where it sits, so ring labels can keep clear of it. */
function routeTag(ctx, expedition, camera) {
  const plan = expedition.plan?.[expedition.driveMode];
  if ((expedition.course && !reRouting(expedition)) || !plan) return null;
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
  // Above the middle of the line first; failing that, below it, to its sides, or further along,
  // wherever the tag hides the fewest worlds, names and the LARK (and does not sit on the line).
  const obstacles = tagObstacles(expedition, camera);
  const line = { a: from, b: to };
  const spots = TAG_SPOTS.map(([t, side], i) => {
    const mx = from.x + (to.x - from.x) * t;
    const my = from.y + (to.y - from.y) * t;
    const x = Math.max(310, Math.min(970 - w, side === 'left' ? mx - w - 18 : side === 'right' ? mx + 18 : mx - w / 2));
    const y = Math.max(70, Math.min(740 - h, side === 'above' ? my - h - 12 : side === 'high' ? my - h - 64 : side === 'below' ? my + 12 : side === 'low' ? my + 64 : my - h / 2));
    const hits = obstacles.reduce((n, o) => n + (x < o.x1 && x + w > o.x0 && y < o.y1 && y + h > o.y0 ? o.weight ?? 1 : 0), 0);
    return { i, x, y, score: hits + (segmentCrosses(line, x, y, x + w, y + h) ? 0.5 : 0) };
  });
  let best = spots.reduce((a, b) => (b.score < a.score ? b : a));
  // The spot it held last frame keeps it while no other is strictly better: no hopping as worlds drift.
  if (spots[lastTagSpot]?.score === best.score) best = spots[lastTagSpot];
  lastTagSpot = best.i;
  return { lines, color, x: best.x, y: best.y, w, h };
}

let lastTagSpot = 0;

// Where along the route (0 the LARK, 1 the aim) and on which side the cost tag may sit, best first.
const TAG_SPOTS = [[0.5, 'above'], [0.5, 'below'], [0.5, 'right'], [0.5, 'left'], [0.35, 'above'], [0.65, 'above'], [0.35, 'below'], [0.65, 'below'], [0.5, 'high'], [0.5, 'low']];

/** Screen boxes the route's cost tag should keep off: every drawn world with its name, the LARK and the callout. */
function tagObstacles(expedition, camera) {
  const boxes = [];
  for (const b of expedition.sector.bodies) {
    const stellar = b.kind === 'star' || b.kind === 'pulsar';
    if (!b.charted && !stellar) continue;
    const p = worldToScreen(camera, b.x, b.y);
    const r = bodyScreenRadius(b, camera.zoom);
    if (p.x + r < 280 || p.x - r > 1000 || p.y + r < 40 || p.y - r > 780) continue;
    const nameW = b.name.length * 8;
    boxes.push(stellar
      ? { x0: p.x - r, y0: p.y - r, x1: Math.max(p.x + r, p.x + r + 8 + nameW + 40), y1: p.y + r + 36 }
      : { x0: p.x - r - 6, y0: p.y - r - 16, x1: p.x + r + 14 + nameW, y1: p.y + r + 8 });
  }
  const s = worldToScreen(camera, expedition.ship.x, expedition.ship.y);
  // Hiding the LARK itself is worse than hiding any one world.
  boxes.push({ x0: s.x - 32, y0: s.y - 18, x1: s.x + 32, y1: s.y + 18, weight: 3 });
  if (expedition.callout && expedition.mode === 'flight') {
    const c = calloutBox(true, Boolean(expedition.callout.next));
    boxes.push({ x0: c.x, y0: c.y, x1: c.x + c.w, y1: c.y + c.h });
  }
  return boxes;
}

/** Whether the segment a→b passes through the box (sampled every 6 px). */
function segmentCrosses({ a, b }, x0, y0, x1, y1) {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 6));
  for (let i = 0; i <= n; i++) {
    const x = a.x + ((b.x - a.x) * i) / n;
    const y = a.y + ((b.y - a.y) * i) / n;
    if (x > x0 && x < x1 && y > y0 && y < y1) return true;
  }
  return false;
}

/** The priced route: line to the intercept point, a cost tag and the arrival marker. */
function drawRoute(ctx, expedition, camera, tag) {
  const turning = reRouting(expedition);
  const course = turning ? null : expedition.course;
  const plan = course ? course.plan : expedition.plan?.[expedition.driveMode];
  if (!plan) return;
  const color = plan.mode === 'burn' ? INK.burn : INK.drift;
  const from = worldToScreen(camera, expedition.ship.x, expedition.ship.y);
  const to = worldToScreen(camera, plan.aim.x, plan.aim.y);
  ctx.save();
  if (turning) {
    // The course still being flown, faint under the new pick it would give way to.
    const was = expedition.course.plan;
    const end = worldToScreen(camera, was.aim.x, was.aim.y);
    ctx.strokeStyle = hexAlpha(was.mode === 'burn' ? INK.burn : INK.drift, 0.35);
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 8]);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
  }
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
 * A voyage's later legs: thinner dashes from stop to stop past the plotted course, each stop
 * ringed and numbered in the order it will be flown, red from the first the tank cannot reach.
 */
function drawVoyage(ctx, expedition, camera) {
  const course = reRouting(expedition) ? null : expedition.course;
  const mode = course?.mode ?? expedition.driveMode;
  const voyage = expedition.voyage?.[mode];
  if (!voyage) return;
  // Before casting off the first leg is the plotted course itself, drawn by drawRoute.
  const legs = course ? voyage.legs : voyage.legs.slice(1);
  const first = course ? course.plan.aim : voyage.legs[0].aim;
  const color = mode === 'burn' ? INK.burn : INK.drift;
  ctx.save();
  let from = worldToScreen(camera, first.x, first.y);
  legs.forEach((leg, i) => {
    const to = worldToScreen(camera, leg.aim.x, leg.aim.y);
    const ok = leg.reachable && !leg.late;
    ctx.strokeStyle = hexAlpha(ok ? color : INK.warn, 0.75);
    ctx.lineWidth = 1.8;
    ctx.setLineDash([6, 6]);
    ctx.lineDashOffset = -expedition.time * 20;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(6,10,21,0.9)';
    ctx.beginPath();
    ctx.arc(to.x, to.y, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = ok ? color : INK.warn;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.font = font(11, { bold: true, mono: true });
    ctx.fillStyle = ok ? color : INK.warn;
    ctx.textAlign = 'center';
    ctx.fillText(String(i + 2), to.x, to.y + 4);
    from = to;
  });
  ctx.restore();
}

/**
 * Echoes: each is a wedge of the chart, out from the world that heard it, where an unread find
 * lies. Sonar ripples run outward through the wedge; a strong echo (a wonder) is drawn bolder.
 */
function drawEchoes(ctx, expedition, camera, time, names) {
  if (expedition.echoes.length === 0) return;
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
    const text = e.rumour ? 'RUMOUR · A WONDER HERE ?' : `${e.lead ? 'LEAD · A WONDER' : e.strong ? 'STRONG ECHO · A WONDER' : 'FAINT ECHO'}  ~${Math.round(e.dist / 10) * 10}`;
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
      if (hitsAny(names, x - w / 2, y - 8, x + w / 2, y + 8)) continue;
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

function drawPulses(ctx, expedition, camera, names) {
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
    // What the wave has done so far: worlds read, and worlds put on the chart for the first time.
    const did = [`${pulse.found} READ`, pulse.charted > 0 && `${pulse.charted} NEWLY CHARTED`].filter(Boolean);
    const text = ['SCAN PULSE', ...did].join('  ·  ');
    const w = ctx.measureText(text).width + 12;
    const lp = fade > 0.3 && r > 60 ? ringLabelPoint(p.x, p.y, r, w, 21, names) : null;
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
  nameBlocks = [];
  namedIds.clear();
  if (expedition.callout && expedition.mode === 'flight') {
    const c = calloutBox(true, Boolean(expedition.callout.next));
    labelBlocks.push({ x0: c.x - 6, y0: c.y - 6, x1: c.x + c.w + 6, y1: c.y + c.h + 8 });
  }
  if (tag) labelBlocks.push({ x0: tag.x, y0: tag.y, x1: tag.x + tag.w, y1: tag.y + tag.h });
  const plan = expedition.course && !reRouting(expedition) ? expedition.course.plan : expedition.plan?.[expedition.driveMode];
  labelLines = plan ? [{ a: worldToScreen(camera, ship.x, ship.y), b: worldToScreen(camera, plan.aim.x, plan.aim.y) }] : [];
  drawGraticule(ctx, camera, sector);
  drawRegions(ctx, camera, sector);
  drawVeil(ctx, camera, sector, expedition.veilOpen, time);
  // Every label drawn before the worlds keeps clear of where their names will go.
  const names = namesToCome(ctx, expedition, camera);
  const lark = worldToScreen(camera, ship.x, ship.y);
  drawHazards(ctx, camera, sector, time, [...names, { x0: lark.x - 34, y0: lark.y - 22, x1: lark.x + 34, y1: lark.y + 22 }]);
  drawOrbits(ctx, camera, sector);
  drawRangeRings(ctx, expedition, camera, names);
  drawEchoes(ctx, expedition, camera, time, names);
  drawPulses(ctx, expedition, camera, names);
  drawVeilLabel(ctx, camera, sector, expedition.veilOpen);
  drawBodies(ctx, expedition, camera, time, true);
  drawFlashes(ctx, expedition, camera);
  drawVoyage(ctx, expedition, camera);
  drawRoute(ctx, expedition, camera, tag);
  const toScreen = (x, y) => worldToScreen(camera, x, y);
  // Edge markers take their places first (they are drawn last, over everything); then the
  // trail's and the drift vector's names each claim a free box in the open chart.
  if (markers) placeEdgeMarkers(ctx, expedition, camera);
  else edgeMarkers = [];
  // The LARK and its flame (trailing behind it) are drawn last; no name may sit under them.
  const tail = { x: lark.x - Math.cos(ship.angle) * 62, y: lark.y - Math.sin(ship.angle) * 62 };
  const larkBox = { x0: Math.min(lark.x, tail.x) - 30, y0: Math.min(lark.y, tail.y) - 24, x1: Math.max(lark.x, tail.x) + 30, y1: Math.max(lark.y, tail.y) + 24 };
  const claim = (x0, y0, x1, y1) => {
    if (hitsAny([larkBox], x0, y0, x1, y1)) return false;
    if (x0 < OPEN_CHART.x0 || x1 > OPEN_CHART.x1 || y0 < OPEN_CHART.y0 || y1 > OPEN_CHART.y1) return false;
    if (overlapsBlock(x0, y0, x1, y1) || coversName(x0, y0, x1, y1)) return false;
    labelBlocks.push({ x0, y0, x1, y1 });
    return true;
  };
  drawTrail(ctx, ship.trail, toScreen, claim);
  const p = toScreen(ship.x, ship.y);
  drawVelocityTick(ctx, ship, p.x, p.y, camera.zoom, claim);
  // The LARK is drawn at a fixed screen length, larger than its scale, so it reads at any zoom.
  drawShip(ctx, ship, p.x, p.y, SHIP_SCREEN_LENGTH, time, expedition.course?.mode ?? 'burn');
  drawEdgeMarkers(ctx);
}

const SHIP_SCREEN_LENGTH = 62;

// ---- edge markers: what lies past the frame -----------------------------------------------

// The chart between the HUD cards, above the context prompt.
const OPEN_CHART = { x0: 316, y0: 74, x1: 966, y1: 726 };
let edgeMarkers = [];

/** The markers drawn this frame, for clicks: [{ x, y, body }] for a star or station, [{ x, y, point }] for an echo. */
export function edgeMarkerHits() {
  return edgeMarkers;
}

/**
 * Stars and stations beyond the frame but within DRIFT reach of the fuel aboard get a chevron on
 * the edge of the open chart, with name and distance: somewhere to go, even from an empty view.
 */
function placeEdgeMarkers(ctx, expedition, camera) {
  edgeMarkers = [];
  const { ship, sector, ledger } = expedition;
  const reach = Math.max(rangeFor(ledger, 'drift'), 600);
  const cx = (OPEN_CHART.x0 + OPEN_CHART.x1) / 2;
  const cy = (OPEN_CHART.y0 + OPEN_CHART.y1) / 2;
  // Off the open chart (a body peeking out from under a card still counts as on it).
  const off = (p) => p.x < OPEN_CHART.x0 - 30 || p.x > OPEN_CHART.x1 + 30 || p.y < OPEN_CHART.y0 - 30 || p.y > OPEN_CHART.y1 + 30;
  // The open job's star always gets its chevron first, however far: the job sends you there.
  const jobId = expedition.job?.starId;
  const stars = sector.bodies
    .filter((b) => b.kind === 'star' || b.kind === 'pulsar' || (b.kind === 'station' && b.charted))
    .map((b) => ({ b, p: worldToScreen(camera, b.x, b.y), d: Math.hypot(b.x - ship.x, b.y - ship.y) }))
    .filter(({ b, p, d }) => (d < reach || b.id === jobId) && off(p))
    .sort((a, b) => (b.b.id === jobId) - (a.b.id === jobId) || a.d - b.d)
    .slice(0, 6)
    .map(({ b, p, d }) => {
      const job = expedition.job?.starId === b.id;
      const color = b.kind === 'station' || job ? INK.gold : b.scanned ? hexAlpha(b.star.color, 0.95) : INK.cream;
      return { p, body: b, label: `${b.name.toUpperCase()}  ${Math.round(d)}${job ? '  · JOB' : ''}`, color };
    });
  // An echo, lead or rumour whose wedge lies past the frame: a teal chevron toward the wedge's
  // middle, the newest first, in whatever room the stars and stations leave.
  const echoes = expedition.echoes.slice().reverse()
    .map((e) => {
      const x = e.x + Math.cos(e.angle) * e.dist;
      const y = e.y + Math.sin(e.angle) * e.dist;
      return { e, point: { x, y }, p: worldToScreen(camera, x, y) };
    })
    .filter(({ p }) => off(p))
    .slice(0, 2)
    .map(({ e, point, p }) => {
      const kind = e.rumour ? 'RUMOUR' : e.lead ? 'LEAD' : e.strong ? 'STRONG ECHO' : 'ECHO';
      // A course plotted from the chevron is named for what it chases.
      point.name = e.rumour ? 'Rumoured wonder' : e.lead ? 'Lead to a wonder' : e.strong ? 'Strong echo' : 'Faint echo';
      return { p, point, label: `${kind}  ~${Math.round(Math.hypot(point.x - ship.x, point.y - ship.y) / 10) * 10}`, color: INK.scan };
    });
  ctx.save();
  for (const { p, body, point, label, color } of [...stars, ...echoes]) {
    // Where the line from the chart's middle to the body leaves the open chart.
    const dx = p.x - cx;
    const dy = p.y - cy;
    const edgeT = Math.min(
      dx > 0 ? (OPEN_CHART.x1 - 18 - cx) / dx : dx < 0 ? (OPEN_CHART.x0 + 18 - cx) / dx : Infinity,
      dy > 0 ? (OPEN_CHART.y1 - 18 - cy) / dy : dy < 0 ? (OPEN_CHART.y0 + 18 - cy) / dy : Infinity,
    );
    const a = Math.atan2(dy, dx);
    ctx.font = font(11, { bold: true });
    const w = ctx.measureText(label).width + 8;
    // Up to four stars and stations; an echo may take a fifth place.
    if (edgeMarkers.length >= (body ? 4 : 5)) continue;
    // The job's chevron, if something sits on the edge, steps in along its bearing until clear.
    const steps = body && body.id === jobId ? [1, 0.9, 0.8, 0.7, 0.6] : [1];
    for (const k of steps) {
      const x = cx + dx * edgeT * k;
      const y = cy + dy * edgeT * k;
      // Name and distance sit on the inner side of the chevron; skip one that would cover another.
      const tx = x - Math.cos(a) * 18;
      const ty = y - Math.sin(a) * 18 + 4;
      const box = { x0: dx > 0 ? tx - w + 4 : tx - 4, y0: ty - 11, x1: (dx > 0 ? tx - w + 4 : tx - 4) + w, y1: ty + 4 };
      // Markers come last and give way to every label already on the chart.
      const crowded = edgeMarkers.some((m) => Math.hypot(m.x - x, m.y - y) < 34 || (box.x0 < m.box.x1 && box.x1 > m.box.x0 && box.y0 < m.box.y1 && box.y1 > m.box.y0));
      const span = [Math.min(box.x0, x - 12), Math.min(box.y0, y - 10), Math.max(box.x1, x + 12), Math.max(box.y1, y + 10)];
      if (crowded || overlapsBlock(...span) || coversName(...span)) continue;
      labelBlocks.push(box);
      edgeMarkers.push({ x, y, body: body ?? null, point: point ?? null, box, a, label, color, tx, ty, w, right: dx > 0 });
      break;
    }
  }
  ctx.restore();
}

/** Paints the markers placed this frame, over the LARK and everything else on the chart. */
function drawEdgeMarkers(ctx) {
  ctx.save();
  ctx.font = font(11, { bold: true });
  for (const m of edgeMarkers) {
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.rotate(m.a);
    ctx.fillStyle = m.color;
    ctx.beginPath();
    ctx.moveTo(12, 0);
    ctx.lineTo(-4, -8);
    ctx.lineTo(0, 0);
    ctx.lineTo(-4, 8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.textAlign = m.right ? 'right' : 'left';
    ctx.fillStyle = 'rgba(6,10,21,0.7)';
    ctx.fillRect(m.box.x0, m.box.y0, m.w, 15);
    ctx.fillStyle = m.color;
    ctx.fillText(m.label, m.tx, m.ty);
  }
  ctx.restore();
}

/** The scan's deep-read radius around the ship, shown faintly while a target is picked. */
export function deepReadRadius(expedition) {
  return scanRanges(expedition).deep;
}

