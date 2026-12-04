// The scanner: one key sends a pulse ringing out from the LARK. Whatever the wave touches is
// inked onto the chart; whatever lies inside the deep-read radius gives up its hidden trait
// (and its discovery). Each pulse costs a few hours of survey time.

export const BASE_SCAN_RANGE = 520;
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
