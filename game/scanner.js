// The scanner: one key sends a pulse ringing out from the LARK. Whatever the wave touches is
// inked onto the chart; whatever lies inside the deep-read radius gives up its hidden trait
// (and its discovery). Each pulse costs a few hours of survey time. A plain world read for the
// first time can still hear an echo: a rough bearing to the nearest unread world with a find.
import { createRng } from './seeded-random.js';
import { discoveryById, isWonder } from './discovery-table.js';

export const BASE_SCAN_RANGE = 520;
export const ECHO_REACH = 1200;
export const ECHO_SPREAD = 0.22; // half-width of the echo's wedge, radians
export const MAX_ECHOES = 6; // the chart keeps the newest few; older ones fade off it
const COMPASS = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
export const BASE_DEEP_RANGE = 210;
export const WAVE_SPEED = 820;
export const SCAN_DAYS = 0.3;
export const SCAN_COOLDOWN = 1.1;

export function scanRanges(expedition) {
  const bonus = expedition.scanBonus;
  return { chart: BASE_SCAN_RANGE + bonus, deep: BASE_DEEP_RANGE + bonus * 0.5 };
}

/** Sends a pulse from the ship. Returns null while the scanner recharges. */
export function firePulse(expedition) {
  if (expedition.scanCooldown > 0) return null;
  const { ship } = expedition;
  const ranges = scanRanges(expedition);
  const pulse = { x: ship.x, y: ship.y, r: 0, chartR: ranges.chart, deepR: ranges.deep, touched: new Set(), age: 0, found: 0, charted: 0 };
  expedition.pulses.push(pulse);
  expedition.scanCooldown = SCAN_COOLDOWN;
  return pulse;
}

/**
 * Grows every live pulse and reports each body as the wave reaches it:
 * onTouch(body, 'deep' | 'chart', pulse).
 */
export function stepPulses(expedition, dt, onTouch) {
  for (const pulse of expedition.pulses) {
    pulse.age += dt;
    pulse.r = Math.min(pulse.chartR, pulse.r + WAVE_SPEED * dt);
    for (const body of expedition.sector.bodies) {
      if (pulse.touched.has(body.id)) continue;
      const d = Math.hypot(body.x - pulse.x, body.y - pulse.y) - body.radius;
      if (d > pulse.r) continue;
      pulse.touched.add(body.id);
      onTouch(body, d <= pulse.deepR ? 'deep' : 'chart', pulse);
    }
  }
  // A pulse lingers a moment at full size so the ring can fade out.
  expedition.pulses = expedition.pulses.filter((p) => p.r < p.chartR || p.age < p.chartR / WAVE_SPEED + 0.6);
  expedition.scanCooldown = Math.max(0, expedition.scanCooldown - dt);
}

/**
 * Listens from `body` for the nearest unread world within ECHO_REACH that still hides a find
 * (one no other echo points at). The echo gives a wedge, not a point: the bearing is off by up
 * to a third of the wedge and the distance by up to 8%, both fixed per pair of worlds. It says
 * whether the signal is strong (a wonder) or faint. Returns null when nothing is heard.
 */
export function listenForEcho(expedition, body, pulse = null, { reach = ECHO_REACH, wondersOnly = false } = {}) {
  const heard = new Set(expedition.echoes.map((e) => e.hostId));
  const found = new Set(expedition.found.map((f) => f.id));
  // Worlds this same pulse is about to read need no echo.
  const readNow = (b) => pulse && Math.hypot(b.x - pulse.x, b.y - pulse.y) - b.radius <= pulse.deepR;
  let host = null;
  let best = reach;
  for (const b of expedition.sector.bodies) {
    if (!b.discoveryId || b.scanned || b === body || heard.has(b.id) || found.has(b.discoveryId) || readNow(b)) continue;
    if (wondersOnly && !isWonder(discoveryById(b.discoveryId))) continue;
    const d = Math.hypot(b.x - body.x, b.y - body.y);
    if (d < best) {
      host = b;
      best = d;
    }
  }
  if (!host) return null;
  const rng = createRng(`echo:${body.id}>${host.id}`);
  const angle = Math.atan2(host.y - body.y, host.x - body.x) + rng.range(-1, 1) * ECHO_SPREAD * 0.33;
  const dist = best * rng.range(0.92, 1.08);
  const strong = isWonder(discoveryById(host.discoveryId));
  const bearing = compassBearing(angle);
  return { hostId: host.id, fromId: body.id, x: body.x, y: body.y, angle, dist, strong, bearing, day: expedition.ledger.day };
}

/** The chart's eight-point compass word for an angle (east is 0, south is down the chart). */
export function compassBearing(angle) {
  return COMPASS[((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8];
}

/** The readout a deep scan gives for a body, before any discovery is applied. */
export function readBody(body, discovery) {
  const lines = [];
  const kindLabel = {
    star: 'STAR', pulsar: 'PULSAR', rocky: 'ROCKY WORLD', ice: 'ICE WORLD', gas: 'GAS GIANT', ocean: 'OCEAN WORLD', hot: 'MOLTEN WORLD', moon: 'MOON',
    station: 'STATION', comet: 'COMET', derelict: 'DERELICT', buoy: 'SIGNAL BUOY', eddy: 'GRAVITY EDDY', spindle: 'CRYSTAL SPINDLE', rogue: 'ROGUE WORLD', engine: 'MEGASTRUCTURE', orrery: 'RING STRUCTURE',
  }[body.kind] ?? body.kind.toUpperCase();
  lines.push(body.reading);
  if (body.landable) lines.push('Landable: rover sites below');
  return { title: body.name, kind: kindLabel, lines, discovery };
}

/** Puts a heard echo on the chart (it grows in from now), keeping only the newest few. */
export function rememberEcho(expedition, echo) {
  echo.born = expedition.time;
  expedition.echoes.push(echo);
  if (expedition.echoes.length > MAX_ECHOES) expedition.echoes.shift();
}
