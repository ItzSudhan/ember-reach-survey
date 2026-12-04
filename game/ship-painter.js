// Draws the survey cutter LARK: a fork-nosed needle with a scanner halo amidships and swept
// aft vanes, its main flame (long and white-hot on BURN, a soft blue on DRIFT), retro jets,
// the drift trail behind it and the velocity tick that shows where it is sliding.
import { INK, font } from './palette.js';

/** The hull outline, nose along +x, in units of the ship's length. */
function hullPath(ctx, L) {
  ctx.beginPath();
  ctx.moveTo(L * 0.62, -L * 0.09); // upper prong tip
  ctx.lineTo(L * 0.2, -L * 0.07);
  ctx.lineTo(L * 0.12, -L * 0.04);
  ctx.lineTo(L * 0.62, -L * 0.02); // fork notch
  ctx.lineTo(L * 0.62, L * 0.02);
  ctx.lineTo(L * 0.12, L * 0.04);
  ctx.lineTo(L * 0.2, L * 0.07);
  ctx.lineTo(L * 0.62, L * 0.09); // lower prong tip
  ctx.lineTo(L * 0.18, L * 0.12);
  ctx.lineTo(-L * 0.18, L * 0.12);
  ctx.lineTo(-L * 0.4, L * 0.32); // aft vane
  ctx.lineTo(-L * 0.46, L * 0.3);
  ctx.lineTo(-L * 0.36, L * 0.1);
  ctx.lineTo(-L * 0.4, 0);
  ctx.lineTo(-L * 0.36, -L * 0.1);
  ctx.lineTo(-L * 0.46, -L * 0.3);
  ctx.lineTo(-L * 0.4, -L * 0.32);
  ctx.lineTo(-L * 0.18, -L * 0.12);
  ctx.lineTo(L * 0.18, -L * 0.12);
  ctx.closePath();
}

export function drawFlame(ctx, L, power, mode, time) {
  if (power <= 0.01) return;
  const flicker = 0.82 + Math.sin(time * 47) * 0.1 + Math.sin(time * 31) * 0.08;
  const len = L * (0.5 + power * 1.25) * flicker;
  const hot = mode !== 'drift';
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createLinearGradient(-L * 0.4, 0, -L * 0.4 - len, 0);
  g.addColorStop(0, hot ? 'rgba(255,250,225,1)' : 'rgba(220,245,255,1)');
  g.addColorStop(0.25, hot ? 'rgba(255,170,60,0.9)' : 'rgba(120,200,255,0.85)');
  g.addColorStop(1, hot ? 'rgba(255,80,20,0)' : 'rgba(60,120,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(-L * 0.38, -L * 0.09);
  ctx.quadraticCurveTo(-L * 0.4 - len * 0.5, -L * 0.16, -L * 0.4 - len, 0);
  ctx.quadraticCurveTo(-L * 0.4 - len * 0.5, L * 0.16, -L * 0.38, L * 0.09);
  ctx.closePath();
  ctx.fill();
  const glow = ctx.createRadialGradient(-L * 0.45, 0, 0, -L * 0.45, 0, L * 0.55);
  glow.addColorStop(0, hot ? 'rgba(255,190,90,0.55)' : 'rgba(120,200,255,0.45)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(-L * 0.45, 0, L * 0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawRetro(ctx, L, power, time) {
  if (power <= 0.01) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = `rgba(200,240,255,${0.6 + Math.sin(time * 40) * 0.2})`;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(L * 0.5, side * L * 0.1);
    ctx.lineTo(L * (0.75 + power * 0.25), side * L * 0.2);
    ctx.lineTo(L * 0.5, side * L * 0.14);
    ctx.fill();
  }
  ctx.restore();
}

/** Draws the LARK at screen (x, y), facing `angle`, `L` pixels long. */
export function drawShip(ctx, ship, x, y, L, time, mode = 'burn') {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ship.angle);
  drawFlame(ctx, L, ship.flame, mode, time);
  drawRetro(ctx, L, ship.retro, time);
  // Scanner halo behind the hull.
  ctx.strokeStyle = 'rgba(95,240,210,0.85)';
  ctx.lineWidth = Math.max(1.5, L * 0.045);
  ctx.beginPath();
  ctx.ellipse(-L * 0.02, 0, L * 0.1, L * 0.26, 0, 0, Math.PI * 2);
  ctx.stroke();
  hullPath(ctx, L);
  const hull = ctx.createLinearGradient(0, -L * 0.15, 0, L * 0.15);
  hull.addColorStop(0, '#fff6df');
  hull.addColorStop(0.5, '#e6d3a6');
  hull.addColorStop(1, '#9c875a');
  ctx.fillStyle = hull;
  ctx.fill();
  ctx.strokeStyle = '#3a2c14';
  ctx.lineWidth = Math.max(1, L * 0.025);
  ctx.stroke();
  // Spine stripe and cockpit.
  ctx.fillStyle = '#c0582c';
  ctx.fillRect(-L * 0.3, -L * 0.025, L * 0.42, L * 0.05);
  ctx.fillStyle = '#2b5f78';
  ctx.beginPath();
  ctx.ellipse(L * 0.16, 0, L * 0.06, L * 0.045, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** The drift trail: hot orange where the engine burned, faint blue where it coasted. */
export function drawTrail(ctx, trail, toScreen, fits = () => true) {
  if (trail.length < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  const pts = trail.map((t) => toScreen(t.x, t.y));
  // A soft wake under the line, then the line, then exhaust puffs that thin out with age.
  for (const pass of ['wake', 'core']) {
    for (let i = 1; i < pts.length; i++) {
      const f = i / pts.length;
      const hot = trail[i].hot;
      if (pass === 'wake') {
        ctx.strokeStyle = hot ? `rgba(255,140,60,${f * 0.18})` : `rgba(120,200,255,${f * 0.14})`;
        ctx.lineWidth = 4 + f * 10;
      } else {
        ctx.strokeStyle = hot ? `rgba(255,170,80,${f * 0.85})` : `rgba(140,210,255,${f * 0.75})`;
        ctx.lineWidth = 0.8 + f * 2.4;
      }
      ctx.beginPath();
      ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
      ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
    }
  }
  for (let i = pts.length - 3; i > 0; i -= 4) {
    const f = i / pts.length;
    ctx.fillStyle = trail[i].hot ? `rgba(255,215,150,${f * 0.9})` : `rgba(200,235,255,${f * 0.8})`;
    ctx.beginPath();
    ctx.arc(pts[i].x, pts[i].y, 1 + f * 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  // Name it once, about a third of the way back where it is still bright, beside the first point
  // of it where the name fits (`fits` tests a screen box), well clear of the LARK.
  const tip = pts[pts.length - 1];
  if (pts.length > 12) {
    ctx.font = font(11, { bold: true, italic: true });
    const w = ctx.measureText('DRIFT TRAIL').width;
    let spot = null;
    for (const at of [0.62, 0.5, 0.74, 0.38, 0.86, 0.26]) {
      const q = pts[Math.floor(pts.length * at)];
      if (Math.hypot(q.x - tip.x, q.y - tip.y) < 70) continue;
      // Beside the trail, or above or below it where it runs level.
      const spots = [{ x: q.x + 10, y: q.y + 4 }, { x: q.x - 10 - w, y: q.y + 4 }, { x: q.x - w / 2, y: q.y - 9 }, { x: q.x - w / 2, y: q.y + 17 }];
      // (A little berth all round, so it never reads as a line of some name it sits against.)
      spot = spots.find((s) => fits(s.x - 8, s.y - 16, s.x + w + 8, s.y + 8));
      if (spot) break;
    }
    if (spot) {
      ctx.fillStyle = 'rgba(243,231,200,0.8)';
      ctx.shadowColor = 'rgba(0,0,0,0.9)';
      ctx.shadowBlur = 4;
      ctx.fillText('DRIFT TRAIL', spot.x, spot.y);
    }
  }
  ctx.restore();
}

/**
 * A tick from the ship along its velocity, labelled with its speed: drift you can read. The label
 * sits past the arrow, or beside the tick when `fits` (a screen box test) says that spot is taken.
 */
export function drawVelocityTick(ctx, ship, x, y, scale, fits = () => true) {
  const speed = Math.hypot(ship.vx, ship.vy);
  if (speed < 6) return;
  const len = Math.min(90, speed * 0.32) * Math.max(0.6, scale);
  const ux = ship.vx / speed;
  const uy = ship.vy / speed;
  ctx.save();
  ctx.strokeStyle = 'rgba(243,231,200,0.7)';
  ctx.setLineDash([3, 4]);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(x + ux * 22, y + uy * 22);
  ctx.lineTo(x + ux * (22 + len), y + uy * (22 + len));
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = INK.cream;
  const tx = x + ux * (26 + len);
  const ty = y + uy * (26 + len);
  ctx.beginPath();
  ctx.moveTo(tx + ux * 6, ty + uy * 6);
  ctx.lineTo(tx - uy * 4, ty + ux * 4);
  ctx.lineTo(tx + uy * 4, ty - ux * 4);
  ctx.fill();
  ctx.font = 'bold 11px Menlo, monospace';
  ctx.fillStyle = 'rgba(243,231,200,0.85)';
  const text = `DRIFT VECTOR ${Math.round(speed)}/s`;
  const w = ctx.measureText(text).width;
  // Past the arrow first, then centred to either side of the tick's middle.
  const mx = x + ux * (22 + len / 2);
  const my = y + uy * (22 + len / 2);
  const spots = [
    { x: ux >= 0 ? tx + ux * 12 + 4 : tx + ux * 12 - 4 - w, y: ty + uy * 12 + 4 },
    { x: mx - uy * 18 - w / 2, y: my + ux * 18 + 4 },
    { x: mx + uy * 18 - w / 2, y: my - ux * 18 + 4 },
    { x: mx - uy * 34 - w / 2, y: my + ux * 34 + 4 },
    { x: mx + uy * 34 - w / 2, y: my - ux * 34 + 4 },
  ];
  // With every spot taken (by the route's price, a name, the callout) the arrow goes unnamed.
  const spot = spots.find((s) => fits(s.x - 2, s.y - 10, s.x + w + 2, s.y + 3));
  if (spot) {
    ctx.textAlign = 'left';
    ctx.fillText(text, spot.x, spot.y);
  }
  ctx.restore();
}
