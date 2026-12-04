// Paints every kind of body on the chart as a place: lit planets with terminators, gas-giant
// bands and storm spots, rings that pass behind and in front, atmospheres, aurora, craters,
// ocean clouds, lava cracks, stars with glow and spikes, a sweeping pulsar, stations,
// comets with tails, derelict hulls, buoys, eddies, crystal spindles and the great relics.

const TAU = Math.PI * 2;

/** '#rrggbb' to an rgba() string with the given alpha. */
export function hexAlpha(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function litSphere(ctx, x, y, r, look) {
  const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.45, r * 0.1, x, y, r);
  g.addColorStop(0, look.light);
  g.addColorStop(0.45, look.base);
  g.addColorStop(1, look.dark);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

function terminator(ctx, x, y, r) {
  const g = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.05)');
  g.addColorStop(1, 'rgba(2,4,12,0.72)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

function atmosphere(ctx, x, y, r, color) {
  const g = ctx.createRadialGradient(x, y, r * 0.92, x, y, r * 1.35);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r * 1.35, 0, TAU);
  ctx.fill();
}

function ringHalf(ctx, x, y, r, look, front) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(look.ringAngle);
  ctx.beginPath();
  if (front) ctx.rect(-r * 3, 0, r * 6, r * 3);
  else ctx.rect(-r * 3, -r * 3, r * 6, r * 3);
  ctx.clip();
  for (const [scale, width, alpha] of [[1.55, r * 0.16, 0.55], [1.85, r * 0.22, 0.42], [2.15, r * 0.08, 0.5]]) {
    ctx.strokeStyle = `rgba(235,215,170,${alpha})`;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * scale, r * scale * look.ringTilt, 0, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}

function planetDetails(ctx, x, y, r, body, time) {
  const look = body.look;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.clip();
  if (body.kind === 'gas') {
    for (const band of look.bands) {
      ctx.fillStyle = band.light ? 'rgba(255,245,220,0.22)' : 'rgba(60,30,10,0.22)';
      ctx.fillRect(x - r, y + band.y * r - band.w * r, r * 2, band.w * r * 2);
    }
    if (look.spot) {
      ctx.fillStyle = 'rgba(190,80,40,0.55)';
      ctx.beginPath();
      ctx.ellipse(x + look.spot.x * r, y + look.spot.y * r, look.spot.r * r * 1.6, look.spot.r * r, 0, 0, TAU);
      ctx.fill();
    }
  }
  for (const c of look.craters ?? []) {
    if (c.land) {
      ctx.fillStyle = 'rgba(120,170,90,0.75)';
      ctx.beginPath();
      ctx.ellipse(x + c.x * r, y + c.y * r, c.r * r * 1.4, c.r * r, 0.4, 0, TAU);
      ctx.fill();
      continue;
    }
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.arc(x + c.x * r, y + c.y * r, c.r * r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,220,0.25)';
    ctx.lineWidth = Math.max(0.6, r * 0.04);
    ctx.beginPath();
    ctx.arc(x + c.x * r, y + c.y * r, c.r * r, Math.PI * 0.9, Math.PI * 1.7);
    ctx.stroke();
  }
  if (body.kind === 'ocean') {
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    for (const cl of look.clouds) {
      const a = cl.a + time * 0.05;
      ctx.beginPath();
      ctx.ellipse(x + Math.cos(a) * cl.d * r, y + Math.sin(a) * cl.d * r * 0.6, cl.r * r * 1.5, cl.r * r * 0.5, 0, 0, TAU);
      ctx.fill();
    }
  }
  if (body.kind === 'hot' || body.kind === 'rogue') {
    ctx.strokeStyle = 'rgba(255,170,60,0.85)';
    ctx.lineWidth = Math.max(1, r * 0.07);
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = i * 1.3 + 0.4;
      ctx.moveTo(x + Math.cos(a) * r * 0.1, y + Math.sin(a) * r * 0.1);
      ctx.lineTo(x + Math.cos(a + 0.3) * r * 0.6, y + Math.sin(a + 0.3) * r * 0.6);
      ctx.lineTo(x + Math.cos(a + 0.1) * r * 0.95, y + Math.sin(a + 0.1) * r * 0.95);
    }
    ctx.stroke();
  }
  if (body.kind === 'ice') {
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.beginPath();
    ctx.ellipse(x, y - r * 0.85, r * 0.7, r * 0.3, 0, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function aurora(ctx, x, y, r, time) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 3; i++) {
    const wob = Math.sin(time * 2 + i) * 0.08;
    ctx.strokeStyle = i === 1 ? 'rgba(200,120,255,0.55)' : 'rgba(110,255,170,0.6)';
    ctx.lineWidth = r * 0.12;
    ctx.beginPath();
    ctx.ellipse(x, y - r * (0.78 + i * 0.07), r * (0.62 + wob), r * 0.22, 0, Math.PI, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(x, y + r * (0.8 + i * 0.06), r * (0.55 - wob), r * 0.2, 0, 0, Math.PI);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawPlanet(ctx, body, x, y, r, time) {
  const look = body.look;
  if (look.atmosphere) atmosphere(ctx, x, y, r, look.atmosphere);
  if (look.rings) ringHalf(ctx, x, y, r, look, false);
  litSphere(ctx, x, y, r, look);
  planetDetails(ctx, x, y, r, body, time);
  terminator(ctx, x, y, r);
  if (look.aurora) aurora(ctx, x, y, r, time);
  if (look.rings) ringHalf(ctx, x, y, r, look, true);
}

export function drawStar(ctx, body, x, y, r, time) {
  const s = body.star;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const glow = ctx.createRadialGradient(x, y, r * 0.3, x, y, r * 5);
  glow.addColorStop(0, s.color);
  glow.addColorStop(0.25, hexAlpha(s.color, 0.35));
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, r * 5, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;
  // Atlas spikes.
  ctx.strokeStyle = s.color;
  ctx.lineWidth = 1.2;
  ctx.globalAlpha = 0.7;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4 * (body.kind === 'pulsar' ? 0 : 1);
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r * 1.1, y + Math.sin(a) * r * 1.1);
    ctx.lineTo(x + Math.cos(a) * r * 3.2, y + Math.sin(a) * r * 3.2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  if (body.kind === 'pulsar') {
    const a = time * 1.6;
    for (const side of [0, Math.PI]) {
      const g = ctx.createLinearGradient(x, y, x + Math.cos(a + side) * r * 22, y + Math.sin(a + side) * r * 22);
      g.addColorStop(0, 'rgba(210,190,255,0.85)');
      g.addColorStop(1, 'rgba(210,190,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a + side - 0.06) * r * 22, y + Math.sin(a + side - 0.06) * r * 22);
      ctx.lineTo(x + Math.cos(a + side + 0.06) * r * 22, y + Math.sin(a + side + 0.06) * r * 22);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
  const core = ctx.createRadialGradient(x, y, 0, x, y, r);
  core.addColorStop(0, s.core);
  core.addColorStop(0.6, s.color);
  core.addColorStop(1, 'rgba(255,255,255,0.2)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

function drawStation(ctx, body, x, y, r, time) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(time * 0.3);
  ctx.strokeStyle = '#e8d9b0';
  ctx.lineWidth = Math.max(1.5, r * 0.22);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.stroke();
  ctx.lineWidth = Math.max(1, r * 0.1);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3);
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    ctx.stroke();
  }
  ctx.fillStyle = '#c9b27a';
  ctx.fillRect(-r * 0.3, -r * 0.3, r * 0.6, r * 0.6);
  for (let i = 0; i < 8; i++) {
    const a = (i * TAU) / 8;
    ctx.fillStyle = (Math.floor(time * 2) + i) % 3 === 0 ? '#9fffe0' : '#ffcf6a';
    ctx.fillRect(Math.cos(a) * r - 1.5, Math.sin(a) * r - 1.5, 3, 3);
  }
  ctx.restore();
}

function drawComet(ctx, body, x, y, r) {
  const a = body.look.tail;
  ctx.save();
  const tx = x + Math.cos(a) * r * 11;
  const ty = y + Math.sin(a) * r * 11;
  const g = ctx.createLinearGradient(x, y, tx, ty);
  g.addColorStop(0, 'rgba(190,240,255,0.8)');
  g.addColorStop(1, 'rgba(190,240,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x + Math.cos(a + Math.PI / 2) * r, y + Math.sin(a + Math.PI / 2) * r);
  ctx.lineTo(tx + Math.cos(a + Math.PI / 2) * r * 3, ty + Math.sin(a + Math.PI / 2) * r * 3);
  ctx.lineTo(tx - Math.cos(a + Math.PI / 2) * r * 3, ty - Math.sin(a + Math.PI / 2) * r * 3);
  ctx.lineTo(x - Math.cos(a + Math.PI / 2) * r, y - Math.sin(a + Math.PI / 2) * r);
  ctx.fill();
  ctx.fillStyle = '#eaffff';
  ctx.beginPath();
  ctx.arc(x, y, r * 0.7, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawDerelict(ctx, body, x, y, r, time) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(body.look.spin + time * 0.08);
  ctx.fillStyle = '#7d7a70';
  ctx.strokeStyle = '#2a2822';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-r * 1.4, -r * 0.35);
  ctx.lineTo(r * 0.6, -r * 0.5);
  ctx.lineTo(r * 1.3, -r * 0.1);
  ctx.lineTo(r * 0.9, r * 0.2);
  ctx.lineTo(r * 1.1, r * 0.55);
  ctx.lineTo(-r * 0.2, r * 0.45);
  ctx.lineTo(-r * 0.5, r * 0.8);
  ctx.lineTo(-r * 1.3, r * 0.4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#4a4740';
  ctx.fillRect(-r * 0.9, -r * 0.15, r * 1.2, r * 0.3);
  ctx.fillStyle = Math.sin(time * 4) > 0 ? '#ff5a3a' : '#5a1a10';
  ctx.fillRect(r * 0.8, -r * 0.2, 3, 3);
  ctx.restore();
}

function drawBuoy(ctx, x, y, r, time) {
  ctx.save();
  ctx.strokeStyle = '#ffd27a';
  ctx.lineWidth = 1.5;
  const p = (time % 1.5) / 1.5;
  ctx.globalAlpha = 1 - p;
  ctx.beginPath();
  ctx.arc(x, y, r + p * r * 3, 0, TAU);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#ffd27a';
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r * 0.7, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r * 0.7, y);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x, y - r * 2);
  ctx.stroke();
  ctx.restore();
}

function drawEddy(ctx, x, y, r, time) {
  ctx.save();
  ctx.strokeStyle = 'rgba(160,210,255,0.7)';
  ctx.lineWidth = 1.4;
  for (let arm = 0; arm < 3; arm++) {
    ctx.beginPath();
    for (let t = 0; t < 1; t += 0.04) {
      const a = arm * (TAU / 3) + t * 5 - time * 0.8;
      const d = r * (0.15 + t * 1.1);
      const px = x + Math.cos(a) * d;
      const py = y + Math.sin(a) * d;
      if (t === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.fillStyle = '#e6f2ff';
  ctx.beginPath();
  ctx.arc(x, y, r * 0.12, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawSpindle(ctx, x, y, r, time) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.4);
  g.addColorStop(0, 'rgba(140,255,240,0.6)');
  g.addColorStop(1, 'rgba(140,255,240,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r * 2.4, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.sin(time * 0.7) * 0.2);
  ctx.fillStyle = '#bff8ff';
  ctx.strokeStyle = '#3fbfd0';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.5);
  ctx.lineTo(r * 0.45, 0);
  ctx.lineTo(0, r * 1.5);
  ctx.lineTo(-r * 0.45, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.5);
  ctx.lineTo(0, r * 1.5);
  ctx.stroke();
  ctx.restore();
}

function drawEngine(ctx, x, y, r, time) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(time * 0.05);
  ctx.strokeStyle = '#d9a95a';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (let i = 0; i <= 6; i++) {
    const a = (i * TAU) / 6;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.stroke();
  for (let i = 0; i < 6; i++) {
    const a = (i * TAU) / 6;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    ctx.lineTo(Math.cos(a) * r * 0.45, Math.sin(a) * r * 0.45);
    ctx.stroke();
  }
  ctx.restore();
  const pulse = 0.75 + Math.sin(time * 3) * 0.25;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 0.7);
  g.addColorStop(0, `rgba(255,240,200,${pulse})`);
  g.addColorStop(0.5, 'rgba(255,150,60,0.6)');
  g.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.7, 0, TAU);
  ctx.fill();
}

function drawOrrery(ctx, x, y, r, time) {
  ctx.save();
  ctx.strokeStyle = '#e8c070';
  for (let i = 0; i < 4; i++) {
    const rr = r * (0.35 + i * 0.22);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(x, y, rr, rr * (0.45 + i * 0.12), i * 0.6, 0, TAU);
    ctx.stroke();
    const a = time * (0.9 - i * 0.18) + i * 2;
    ctx.fillStyle = ['#9fd8ff', '#ffb46a', '#c9f59a', '#f0a0ff'][i];
    const ex = Math.cos(a) * rr;
    const ey = Math.sin(a) * rr * (0.45 + i * 0.12);
    const rot = i * 0.6;
    ctx.beginPath();
    ctx.arc(x + ex * Math.cos(rot) - ey * Math.sin(rot), y + ex * Math.sin(rot) + ey * Math.cos(rot), 3.2, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = '#ffe8b0';
  ctx.beginPath();
  ctx.arc(x, y, r * 0.16, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/** Draws one body at screen position (x, y) with screen radius r. */
export function drawBody(ctx, body, x, y, r, time) {
  switch (body.kind) {
    case 'star':
    case 'pulsar':
      return drawStar(ctx, body, x, y, r, time);
    case 'station':
      return drawStation(ctx, body, x, y, r, time);
    case 'comet':
      return drawComet(ctx, body, x, y, r);
    case 'derelict':
      return drawDerelict(ctx, body, x, y, r, time);
    case 'buoy':
      return drawBuoy(ctx, x, y, r, time);
    case 'eddy':
      return drawEddy(ctx, x, y, r, time);
    case 'spindle':
      return drawSpindle(ctx, x, y, r, time);
    case 'engine':
      return drawEngine(ctx, x, y, r, time);
    case 'orrery':
      return drawOrrery(ctx, x, y, r, time);
    default:
      return drawPlanet(ctx, body, x, y, r, time);
  }
}
