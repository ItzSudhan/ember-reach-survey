// The landing view: a world's ground seen from above, hill-shaded from its own height field
// in the planet's colours (seas on ocean worlds), the lander on its pad, the rover with its
// tracks, the three rover sites with their beacons, the rover card with battery and the
// cost of reaching each site, and the landfall cartouche naming the world in large letters.
import { INK, font, drawPanel, drawGauge } from './palette.js';
import { groundHeight, SURFACE_W, SURFACE_H } from './planet-surface.js';
import { RARITY, discoveryById } from './discovery-table.js';
import { BATTERY_PER_UNIT, atLander } from './rover.js';
import { hexAlpha } from './planet-painter.js';
import { calloutBox } from './star-chart.js';

const terrainCache = new Map();

// The ground left open between the rover card and the log, where site labels must stay.
const OPEN_GROUND = { x0: 316, x1: 964 };

function parseColor(css) {
  const m = css.match(/hsl\(([-\d.]+),\s*([\d.]+)%,\s*([\d.]+)%\)/);
  if (!m) return [128, 128, 128];
  const h = ((Number(m[1]) % 360) + 360) % 360 / 360;
  const s = Number(m[2]) / 100;
  const l = Number(m[3]) / 100;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue = (t) => {
    let u = t;
    if (u < 0) u += 1;
    if (u > 1) u -= 1;
    if (u < 1 / 6) return p + (q - p) * 6 * u;
    if (u < 1 / 2) return q;
    if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
    return p;
  };
  return [hue(h + 1 / 3) * 255, hue(h) * 255, hue(h - 1 / 3) * 255];
}

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Renders the ground once per landing into an offscreen canvas at half resolution. */
function terrainImage(surface) {
  const key = `${surface.bodyId}:${surface.noiseSeed}`;
  if (terrainCache.has(key)) return terrainCache.get(key);
  const W = SURFACE_W / 2;
  const H = SURFACE_H / 2;
  const canvas = new OffscreenCanvas(W, H);
  const g = canvas.getContext('2d');
  const img = g.createImageData(W, H);
  const dark = parseColor(surface.look.dark);
  const base = parseColor(surface.look.base);
  const light = parseColor(surface.look.light);
  const sea = surface.kind === 'ocean';
  const heights = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) heights[y * W + x] = groundHeight(surface, x * 2, y * 2);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const h = heights[y * W + x];
      const hx = heights[y * W + Math.min(W - 1, x + 1)] - heights[y * W + Math.max(0, x - 1)];
      const hy = heights[Math.min(H - 1, y + 1) * W + x] - heights[Math.max(0, y - 1) * W + x];
      const shade = Math.max(-0.5, Math.min(0.5, -(hx + hy) * 9));
      let c = h < 0.5 ? mix(dark, base, Math.max(0, (h - 0.15) / 0.35)) : mix(base, light, Math.min(1, (h - 0.5) / 0.35));
      if (sea && h < 0.41) {
        const depth = Math.max(0, Math.min(1, (0.41 - h) / 0.2));
        c = mix([60, 170, 190], [14, 50, 110], depth);
      } else {
        c = c.map((v) => v * (1 + shade));
      }
      const i = (y * W + x) * 4;
      img.data[i] = Math.max(0, Math.min(255, c[0]));
      img.data[i + 1] = Math.max(0, Math.min(255, c[1]));
      img.data[i + 2] = Math.max(0, Math.min(255, c[2]));
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  terrainCache.set(key, canvas);
  return canvas;
}

function drawLander(ctx, surface, rover, time) {
  const { x, y } = surface.lander;
  ctx.save();
  ctx.strokeStyle = 'rgba(224,187,108,0.8)';
  ctx.setLineDash([6, 5]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, 52, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = '#2a2418';
  ctx.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * 10, y + Math.sin(a) * 10);
    ctx.lineTo(x + Math.cos(a) * 30, y + Math.sin(a) * 30);
    ctx.stroke();
  }
  ctx.fillStyle = '#e6d3a6';
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    if (i === 0) ctx.moveTo(x + Math.cos(a) * 20, y + Math.sin(a) * 20);
    else ctx.lineTo(x + Math.cos(a) * 20, y + Math.sin(a) * 20);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#3a2c14';
  ctx.stroke();
  ctx.fillStyle = '#c0582c';
  ctx.fillRect(x - 12, y - 3, 24, 6);
  ctx.fillStyle = Math.sin(time * 4) > 0 ? '#9fffe0' : '#1f5a50';
  ctx.beginPath();
  ctx.arc(x, y, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = font(13, { bold: true });
  ctx.textAlign = 'center';
  if (atLander(rover, surface)) {
    // The rover is parked on the pad and covers the near label: say it below, on a plate.
    const text = 'ON THE PAD  ·  [L] LIFT OFF';
    const w = ctx.measureText(text).width + 16;
    ctx.fillStyle = 'rgba(6,10,21,0.8)';
    ctx.fillRect(x - w / 2, y + 84, w, 20);
    ctx.fillStyle = INK.good;
    ctx.fillText(text, x, y + 99);
  } else {
    // Shadowed like the site labels, so it reads over a crater rim too.
    ctx.fillStyle = INK.gold;
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 4;
    ctx.fillText('LANDER', x, y + 70);
  }
  ctx.restore();
}

// The shapes of the surface finds once the rover has reached them (the crystal caverns use the
// shard cluster drawn in siteGlyph). Each takes the site's centre, its rarity colour and the time.
const FIND_GLYPHS = {
  'kelp-shallows'(ctx, x, y, color, time) {
    // A tide pool with fronds swaying up out of it.
    ctx.fillStyle = 'rgba(40,120,140,0.85)';
    ctx.beginPath();
    ctx.ellipse(x, y + 6, 30, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineCap = 'round';
    for (let i = 0; i < 7; i++) {
      const bx = x - 21 + i * 7;
      const sway = Math.sin(time * 2 + i) * 5;
      ctx.strokeStyle = i % 2 ? '#7fe0a0' : hexAlpha(color, 0.95);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(bx, y + 6);
      ctx.quadraticCurveTo(bx + sway - 6, y - 14, bx + sway, y - 30 - (i % 3) * 7);
      ctx.stroke();
    }
  },
  'basalt-spires'(ctx, x, y, color) {
    // Hexagonal columns seen from above, their tops catching the light.
    const cols = [[0, 0, 13], [-22, 6, 10], [20, 8, 11], [-10, -18, 9], [12, -16, 10], [-4, 20, 8]];
    for (const [dx, dy, r] of cols) {
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3 + 0.5;
        ctx.lineTo(x + dx + Math.cos(a) * r, y + dy + Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fillStyle = '#3c3a40';
      ctx.fill();
      ctx.strokeStyle = hexAlpha(color, 0.9);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = 'rgba(230,220,210,0.35)';
      ctx.beginPath();
      ctx.arc(x + dx - r * 0.25, y + dy - r * 0.25, r * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
  },
  'tidal-springs'(ctx, x, y, color, time) {
    // Steaming vents: rings in the ground and puffs drifting off them.
    for (const [dx, dy] of [[-10, 4], [12, -2], [0, 12]]) {
      ctx.strokeStyle = hexAlpha(color, 0.9);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x + dx, y + dy, 6, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let i = 0; i < 6; i++) {
      const k = (time * 0.6 + i / 6) % 1;
      ctx.fillStyle = `rgba(240,250,255,${0.55 * (1 - k)})`;
      ctx.beginPath();
      ctx.arc(x + Math.sin(i * 2.3) * 10 + k * 12, y - k * 46, 5 + k * 9, 0, Math.PI * 2);
      ctx.fill();
    }
  },
  'fossil-riverbeds'(ctx, x, y, color) {
    // A dry channel winding through, with a coiled shell laid bare in its bed.
    ctx.strokeStyle = 'rgba(40,25,15,0.6)';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - 40, y + 14);
    ctx.bezierCurveTo(x - 14, y - 20, x + 10, y + 26, x + 40, y - 10);
    ctx.stroke();
    ctx.strokeStyle = '#efe3c8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let t = 0; t < 4 * Math.PI; t += 0.2) ctx.lineTo(x + Math.cos(t) * t * 1.5, y + Math.sin(t) * t * 1.5);
    ctx.stroke();
    ctx.strokeStyle = hexAlpha(color, 0.9);
    ctx.lineWidth = 1;
    for (let k = 0; k < 8; k++) {
      const t = 1.5 + k * 1.3;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(t) * t * 1.1, y + Math.sin(t) * t * 1.1);
      ctx.lineTo(x + Math.cos(t) * t * 1.9, y + Math.sin(t) * t * 1.9);
      ctx.stroke();
    }
  },
  'dust-plains'(ctx, x, y, color, time) {
    // A dust devil turning over the oxidiser crust.
    ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      ctx.strokeStyle = i === 0 ? hexAlpha(color, 0.9) : `rgba(230,200,160,${0.7 - i * 0.12})`;
      ctx.lineWidth = 3 - i * 0.5;
      ctx.beginPath();
      for (let t = 0; t < 5.5; t += 0.15) {
        const r = 4 + t * (5 + i * 1.5);
        ctx.lineTo(x + Math.cos(t + time * 3 + i) * r, y - t * 3 + Math.sin(t + time * 3 + i) * r * 0.45);
      }
      ctx.stroke();
    }
  },
};

function siteGlyph(ctx, site, time) {
  const { x, y } = site;
  if (site.kind === 'discovery' && site.done) {
    // The find itself, unearthed, in its rarity's glow: each surface find has its own shape.
    const color = RARITY[discoveryById(site.discoveryId).rarity].color;
    const glow = ctx.createRadialGradient(x, y, 0, x, y, 70);
    glow.addColorStop(0, hexAlpha(color, 0.55 + Math.sin(time * 3) * 0.1));
    glow.addColorStop(1, hexAlpha(color, 0));
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, 70, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(20,12,10,0.55)';
    ctx.beginPath();
    ctx.ellipse(x, y + 8, 34, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    const paint = FIND_GLYPHS[site.discoveryId];
    if (paint) {
      paint(ctx, x, y, color, time);
      return;
    }
    const shards = [[-24, 22, -0.5], [-13, 38, -0.25], [-3, 52, -0.05], [9, 42, 0.18], [20, 28, 0.42], [-7, 24, 0.5], [14, 18, -0.6]];
    for (const [dx, tall, lean] of shards) {
      const bx = x + dx;
      const by = y + 8;
      const tx = bx + Math.sin(lean) * tall;
      const ty = by - Math.cos(lean) * tall;
      const half = 4 + tall * 0.09;
      const g = ctx.createLinearGradient(bx, by, tx, ty);
      g.addColorStop(0, hexAlpha(color, 0.75));
      g.addColorStop(1, '#ffffff');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(bx - half, by);
      ctx.lineTo(tx - half * 0.5, ty + half);
      ctx.lineTo(tx, ty);
      ctx.lineTo(tx + half * 0.5, ty + half);
      ctx.lineTo(bx + half, by);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = hexAlpha(color, 0.9);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    return;
  }
  if (site.kind === 'discovery') {
    const d = discoveryById(site.discoveryId);
    const color = RARITY[d.rarity].color;
    ctx.fillStyle = color;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + 0.3;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * 4, y + Math.sin(a) * 4);
      ctx.lineTo(x + Math.cos(a + 0.18) * 18, y + Math.sin(a + 0.18) * 18);
      ctx.lineTo(x + Math.cos(a - 0.18) * 18, y + Math.sin(a - 0.18) * 18);
      ctx.fill();
    }
    return;
  }
  if (site.kind === 'ice') {
    ctx.fillStyle = '#dff8ff';
    for (let i = 0; i < 5; i++) ctx.fillRect(x - 12 + i * 5, y - 6 - (i % 2) * 6, 4, 12 + (i % 2) * 6);
  } else if (site.kind === 'ore') {
    ctx.fillStyle = '#b07a3a';
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.arc(x - 9 + i * 6, y + (i % 2) * 5 - 2, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.strokeStyle = '#9a958a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x - 14, y + 6);
    ctx.lineTo(x + 10, y - 8);
    ctx.moveTo(x - 4, y - 10);
    ctx.lineTo(x + 6, y + 10);
    ctx.stroke();
  }
}

/** `now` is the expedition's clock, against which a site's moment of collection is measured. */
/** Every site's beacon and label; `keepOff` is a card (the discovery callout) labels go under instead of behind. */
function drawSites(ctx, surface, rover, time, now, keepOff = null) {
  for (const site of surface.sites) {
    ctx.save();
    const color = site.kind === 'discovery' ? INK.scan : INK.gold;
    const since = site.done && site.doneAt !== undefined ? now - site.doneAt : Infinity;
    if (since < 1.6) {
      // The moment it is taken: a ring of the find's colour (gold for a cache) runs out and fades.
      const ring = site.kind === 'discovery' ? RARITY[discoveryById(site.discoveryId).rarity].color : INK.gold;
      const k = since / 1.6;
      ctx.strokeStyle = hexAlpha(ring, 1 - k);
      ctx.lineWidth = 3 * (1 - k) + 1;
      ctx.beginPath();
      ctx.arc(site.x, site.y, 24 + (1 - (1 - k) ** 3) * 90, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (!site.done) {
      const p = (time % 1.6) / 1.6;
      ctx.strokeStyle = color;
      ctx.globalAlpha = 1 - p;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(site.x, site.y, 18 + p * 40, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(site.x, site.y, 30, 0, Math.PI * 2);
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // A find rises out of the ground over half a second.
    const rise = Math.min(1, since / 0.5);
    if (rise < 1) {
      ctx.save();
      ctx.translate(site.x, site.y + 8);
      ctx.scale(1, 0.2 + 0.8 * (1 - (1 - rise) ** 2));
      ctx.translate(-site.x, -(site.y + 8));
      siteGlyph(ctx, site, time);
      ctx.restore();
    } else siteGlyph(ctx, site, time);
    ctx.font = font(14, { bold: true });
    ctx.textAlign = 'center';
    ctx.fillStyle = site.done ? INK.good : color;
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 4;
    const label = site.done ? (site.kind === 'discovery' ? `✓ ${discoveryById(site.discoveryId).name}` : `✓ ${site.label}`) : site.kind === 'discovery' ? '▼ SURFACE SIGNAL ?' : site.label;
    // Labels slide sideways to stay on the open ground between the side panels, and go under
    // the site when the rover is parked over the spot above it.
    const w = ctx.measureText(label).width + 16;
    const lx = Math.max(OPEN_GROUND.x0 + w / 2, Math.min(OPEN_GROUND.x1 - w / 2, site.x));
    const above = site.y - (site.done && site.kind === 'discovery' ? 62 : 40);
    const roverOn = (y) => Math.abs(rover.x - lx) < w / 2 + 26 && rover.y > y - 16 - 26 && rover.y < y + 6 + 26;
    const underCard = (y) => keepOff && lx + w / 2 > keepOff.x && lx - w / 2 < keepOff.x + keepOff.w && y - 16 < keepOff.y + keepOff.h + 4 && y + 6 > keepOff.y;
    const below = (roverOn(above) || underCard(above)) && site.y + 70 < SURFACE_H - 40;
    const ly = below ? site.y + 50 : above;
    if (site.done && site.kind === 'discovery') {
      // A find's name on a dark slip, so it reads over the ground and the ring of its taking.
      ctx.save();
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(6,10,21,0.62)';
      ctx.beginPath();
      ctx.roundRect(lx - w / 2, ly - 16, w, 22, 6);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillText(label, lx, ly);
    if (!site.done) {
      const cost = Math.hypot(site.x - rover.x, site.y - rover.y) * BATTERY_PER_UNIT;
      ctx.font = font(12, { bold: true, mono: true });
      ctx.fillStyle = INK.creamDim;
      const text = `~${Math.ceil(cost)}% battery`;
      const cw = ctx.measureText(text).width + 8;
      // Under the beacon, or under the label when that has gone below too.
      ctx.fillText(text, Math.max(OPEN_GROUND.x0 + cw / 2, Math.min(OPEN_GROUND.x1 - cw / 2, site.x)), site.y + (below ? 68 : 48));
    }
    ctx.restore();
  }
}

function drawRover(ctx, rover, time) {
  ctx.save();
  const S = 1.6; // the rover is drawn at 1.6x its 34-unit plan so it reads at a glance
  ctx.fillStyle = 'rgba(20,14,8,0.45)';
  for (const t of rover.tracks) {
    const nx = -Math.sin(t.a) * 12 * S;
    const ny = Math.cos(t.a) * 12 * S;
    ctx.fillRect(t.x + nx - 2, t.y + ny - 2, 4, 4);
    ctx.fillRect(t.x - nx - 2, t.y - ny - 2, 4, 4);
  }
  ctx.translate(rover.x, rover.y);
  ctx.rotate(rover.angle);
  // Headlight cone.
  const g = ctx.createLinearGradient(20, 0, 150, 0);
  g.addColorStop(0, 'rgba(255,245,200,0.4)');
  g.addColorStop(1, 'rgba(255,245,200,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(22, -9);
  ctx.lineTo(150, -44);
  ctx.lineTo(150, 44);
  ctx.lineTo(22, 9);
  ctx.fill();
  ctx.scale(S, S);
  // Drop shadow, then six wheels on two rocker arms.
  ctx.fillStyle = 'rgba(10,6,4,0.4)';
  ctx.fillRect(-17, -13, 36, 30);
  ctx.strokeStyle = '#4a4034';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-13, -12);
  ctx.lineTo(13, -12);
  ctx.moveTo(-13, 12);
  ctx.lineTo(13, 12);
  ctx.stroke();
  for (const wx of [-13, 0, 13]) {
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#1b1712';
      ctx.fillRect(wx - 4.5, side * 12 - 3.5, 9, 7);
      // Tread bars that roll with the wheel.
      ctx.fillStyle = '#4b4236';
      const phase = ((rover.wheel * 3 + wx) % 3 + 3) % 3;
      for (let k = 0; k < 3; k++) ctx.fillRect(wx - 4.5 + ((k * 3 + phase) % 9), side * 12 - 3.5, 1.2, 7);
    }
  }
  // Body: cream hull, rust stripe, solar deck, mast camera and dish.
  ctx.fillStyle = '#e6d3a6';
  ctx.strokeStyle = '#3a2c14';
  ctx.lineWidth = 1.2;
  ctx.fillRect(-15, -8, 28, 16);
  ctx.strokeRect(-15, -8, 28, 16);
  ctx.fillStyle = '#2d4560';
  ctx.fillRect(-14, -7, 14, 14);
  ctx.strokeStyle = 'rgba(160,200,230,0.55)';
  ctx.lineWidth = 0.6;
  for (let k = 1; k < 4; k++) {
    ctx.beginPath();
    ctx.moveTo(-14 + k * 3.5, -7);
    ctx.lineTo(-14 + k * 3.5, 7);
    ctx.moveTo(-14, -7 + k * 3.5);
    ctx.lineTo(0, -7 + k * 3.5);
    ctx.stroke();
  }
  ctx.fillStyle = '#c0582c';
  ctx.fillRect(1, -8, 4, 16);
  ctx.fillStyle = '#2b5f78';
  ctx.fillRect(8, -5, 6, 10);
  ctx.fillStyle = '#fff3cf';
  ctx.fillRect(13, -5, 2, 3);
  ctx.fillRect(13, 2, 2, 3);
  ctx.strokeStyle = INK.scan;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(-7, 0, 4.5, time * 2, time * 2 + 4);
  ctx.stroke();
  ctx.restore();
}

/** Draws the ground, sites, lander and rover. */
export function drawSurface(ctx, expedition, time) {
  const { surface, rover } = expedition;
  ctx.drawImage(terrainImage(surface), 0, 0, SURFACE_W, SURFACE_H);
  ctx.save();
  // Boulders lie on dry ground only (a sea world's rocks are under water).
  const rocks = surface.kind === 'ocean' ? surface.rocks.filter((r) => groundHeight(surface, r.x, r.y) >= 0.43) : surface.rocks;
  ctx.fillStyle = 'rgba(30,20,10,0.35)';
  for (const r of rocks) {
    ctx.beginPath();
    ctx.arc(r.x + 2, r.y + 2, r.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(240,225,200,0.5)';
  for (const r of rocks) {
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.r * 0.8, 0, Math.PI * 2);
    ctx.fill();
  }
  const vg = ctx.createRadialGradient(640, 420, 300, 640, 420, 820);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,10,0.55)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, SURFACE_W, SURFACE_H);
  ctx.restore();
  drawLander(ctx, surface, rover, time);
  drawSites(ctx, surface, rover, time, expedition.time, expedition.callout ? calloutBox(false, Boolean(expedition.callout.next)) : null);
  drawRover(ctx, rover, time);
}

/** The plate's cartouche, as an atlas names each plate: which world this is, in large letters. */
export function drawSurfaceCartouche(ctx, expedition, x, y, w, h) {
  const { surface } = expedition;
  const body = expedition.sector.bodies.find((b) => b.id === surface.bodyId);
  drawPanel(ctx, x, y, w, h, 'LANDFALL', INK.gold);
  ctx.save();
  ctx.font = font(13, { bold: true });
  ctx.fillStyle = INK.goldDim;
  ctx.fillText('S U R F A C E   O F', x + 16, y + 34);
  let size = 46;
  ctx.font = font(size, { bold: true });
  while (size > 26 && ctx.measureText(surface.name).width > w - 32) ctx.font = font(--size, { bold: true });
  ctx.fillStyle = INK.cream;
  ctx.fillText(surface.name, x + 16, y + 80);
  ctx.font = font(13, { italic: true });
  ctx.fillStyle = INK.creamDim;
  const taken = surface.sites.filter((s) => s.done).length;
  ctx.fillText(`${body?.reading ?? ''}  ·  ${taken} of ${surface.sites.length} sites taken`, x + 16, y + h - 16);
  ctx.restore();
}

/** The rover card: battery, each site and what it takes to reach it. */
export function drawRoverPanel(ctx, expedition, x, y, w, h) {
  const { rover, surface } = expedition;
  drawPanel(ctx, x, y, w, h, `ROVER ON ${surface.name.toUpperCase()}`, INK.scan);
  drawGauge(ctx, x + 14, y + 18, w - 28, 'BATTERY', rover.battery / 100, `${Math.round(rover.battery)}%`, INK.scan);
  ctx.save();
  ctx.font = font(12, { bold: true });
  ctx.fillStyle = INK.goldDim;
  ctx.fillText('SITES', x + 14, y + 70);
  surface.sites.forEach((site, i) => {
    const yy = y + 90 + i * 20;
    ctx.font = font(13, { bold: true });
    ctx.fillStyle = site.done ? INK.good : site.kind === 'discovery' ? INK.scan : INK.cream;
    const name = site.kind === 'discovery' ? (site.done ? discoveryById(site.discoveryId).name : 'Surface signal') : site.label.toLowerCase().replace(/^./, (c) => c.toUpperCase());
    ctx.fillText(`${site.done ? '✓' : '○'} ${name}`, x + 14, yy);
    // What each site pays, right-aligned: the reason to spend battery on it.
    const r = site.reward ?? {};
    const pays = site.kind === 'discovery' ? (site.done ? RARITY[discoveryById(site.discoveryId).rarity].label : '???')
      : r.fuel ? `+${r.fuel} FUEL` : r.credits ? `+${r.credits}₡` : r.hull ? `+${r.hull} HULL` : '';
    ctx.font = font(11, { bold: true, mono: true });
    ctx.textAlign = 'right';
    ctx.fillStyle = site.done ? INK.goldDim : INK.gold;
    ctx.fillText(pays, x + w - 14, yy);
    ctx.textAlign = 'left';
  });
  const home = Math.hypot(rover.x - surface.lander.x, rover.y - surface.lander.y) * BATTERY_PER_UNIT;
  ctx.font = font(12, { bold: true, mono: true });
  ctx.fillStyle = home > rover.battery ? INK.warn : INK.scan;
  ctx.fillText(`BACK TO LANDER  ~${Math.ceil(home)}% BATTERY`, x + 14, y + 90 + surface.sites.length * 20 + 12);
  ctx.font = font(12, { italic: true });
  ctx.fillStyle = INK.creamDim;
  ctx.fillText('Park on a beacon to take it. Steep ground', x + 14, y + h - 30);
  ctx.fillText('drains the battery. Back to the pad to lift off.', x + 14, y + h - 14);
  ctx.restore();
}

export const SURFACE_CONTROLS = 'W / ↑ drive  ·  S / ↓ reverse  ·  A D / ← → steer  ·  park on a beacon to collect  ·  L lift off (at the lander)  ·  C codex  ·  H how to play';
