// The route planner: prices a course before you commit to it (fuel, days, hull lost to
// hazards on the line), in two drive modes, BURN (fast, thirsty) and DRIFT (slow, frugal),
// and flies the course once engaged. The range ring is how far the tank reaches in each mode.
import { interceptPoint } from './orbital-drift.js';

export const SECONDS_PER_DAY = 3;

export const DRIVE_MODES = {
  burn: { key: 'burn', label: 'BURN', speed: 300, accel: 420, fuelPerUnit: 0.045, debrisDps: 9 },
  drift: { key: 'drift', label: 'DRIFT', speed: 120, accel: 160, fuelPerUnit: 0.018, debrisDps: 2.5 },
};

export const STORM_DPS = 7;
export const VEIL_DPS = 11;

/** How far the fuel left would carry the LARK in a mode, in chart units. */
export function rangeFor(ledger, mode) {
  return ledger.fuel / DRIVE_MODES[mode].fuelPerUnit;
}

/**
 * The onward question every course raises: once there, is there fuel to get home? Prices the
 * frugal DRIFT leg from the course's end to Beacon Hollow against the tank left on arrival.
 */
export function homeLegAfter(expedition, plan) {
  const home = expedition.sector.home;
  const fuel = Math.hypot(home.x - plan.aim.x, home.y - plan.aim.y) * DRIVE_MODES.drift.fuelPerUnit;
  const left = expedition.ledger.fuel - plan.fuel;
  return { fuel, left, enough: left >= fuel };
}

/** Length of the part of segment a→b that lies inside a circle. */
function chordInCircle(ax, ay, bx, by, cx, cy, r) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return 0;
  const fx = ax - cx;
  const fy = ay - cy;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;
  const disc = b * b - 4 * len2 * c;
  if (disc <= 0) return 0;
  const s = Math.sqrt(disc);
  const t0 = Math.max(0, (-b - s) / (2 * len2));
  const t1 = Math.min(1, (-b + s) / (2 * len2));
  return t1 > t0 ? (t1 - t0) * Math.sqrt(len2) : 0;
}

/** Length of segment a→b inside the Veil's vertical band. */
function chordInBand(ax, bx, len, x0, x1) {
  if (ax === bx) return ax >= x0 && ax <= x1 ? len : 0;
  const lo = Math.min(ax, bx);
  const hi = Math.max(ax, bx);
  const inside = Math.max(0, Math.min(hi, x1) - Math.max(lo, x0));
  return (inside / (hi - lo)) * len;
}

/** Hull lost to every hazard the straight line crosses, listed by hazard. */
export function hazardsOnLine(sector, ax, ay, bx, by, mode, veilOpen) {
  const spec = DRIVE_MODES[mode];
  const len = Math.hypot(bx - ax, by - ay);
  const found = [];
  for (const h of sector.hazards) {
    const chord = chordInCircle(ax, ay, bx, by, h.x, h.y, h.r);
    if (chord <= 0) continue;
    const dps = h.kind === 'storm' ? STORM_DPS : spec.debrisDps;
    found.push({ label: h.label, hull: (chord / spec.speed) * dps });
  }
  const veilChord = chordInBand(ax, bx, len, sector.veil.x0, sector.veil.x1);
  if (veilChord > 0 && !veilOpen) found.push({ label: 'THE VEIL', hull: (veilChord / spec.speed) * VEIL_DPS });
  return found;
}

/** Seconds a trapezoid burn takes to cover a distance. */
function travelSeconds(dist, spec) {
  const rampDist = (spec.speed * spec.speed) / spec.accel;
  if (dist <= rampDist) return 2 * Math.sqrt(dist / spec.accel);
  return dist / spec.speed + spec.speed / spec.accel;
}

/**
 * Prices a course from the ship to a body (aiming where it will be on arrival) or to a point.
 * Returns the aim point, distance, fuel, days, hazards, hull and whether the tank reaches it.
 * `from` ({ x, y, day, fuel, hull }) prices a later leg of a voyage instead, from where and
 * when the leg before it ends, against what the tank and hull will hold by then.
 */
export function planRoute(expedition, target, mode, from = null) {
  const { sector, ledger } = expedition;
  const start = from ?? { x: expedition.ship.x, y: expedition.ship.y, day: ledger.day, fuel: ledger.fuel, hull: ledger.hull };
  const spec = DRIVE_MODES[mode];
  let aim = target.body ? interceptPoint(sector, target.body, start.x, start.y, start.day, spec.speed, SECONDS_PER_DAY) : { x: target.x, y: target.y };
  if (target.body) {
    // Stop at orbit distance, not inside the planet.
    const hot = target.body.kind === 'star' || target.body.kind === 'pulsar';
    const stand = target.body.radius + (hot ? 95 : 34);
    const dx = aim.x - start.x;
    const dy = aim.y - start.y;
    const d = Math.hypot(dx, dy);
    if (d > stand) aim = { x: aim.x - (dx / d) * stand, y: aim.y - (dy / d) * stand, day: aim.day };
  }
  const distance = Math.hypot(aim.x - start.x, aim.y - start.y);
  const fuel = distance * spec.fuelPerUnit;
  const days = travelSeconds(distance, spec) / SECONDS_PER_DAY;
  const hazards = hazardsOnLine(sector, start.x, start.y, aim.x, aim.y, mode, expedition.veilOpen);
  const hull = hazards.reduce((sum, h) => sum + h.hull, 0);
  return {
    mode,
    target,
    aim,
    distance,
    fuel,
    days,
    arriveDay: start.day + days,
    hazards,
    hull,
    reachable: fuel <= start.fuel + 0.01,
    late: start.day + days > ledger.dayLimit,
    fatal: hull >= start.hull,
  };
}

/** The most stops a voyage can queue after its first. */
export const MAX_STOPS = 4;

/**
 * Prices a voyage: the targets flown one after another in one mode, each leg from where the
 * one before it ends. `from` starts it somewhere other than the ship (the end of a course under
 * way). Returns the legs, the totals, the tank left at the end and the DRIFT leg home from there.
 */
export function planVoyage(expedition, targets, mode, from = null) {
  const { ledger, sector } = expedition;
  let at = from ?? { x: expedition.ship.x, y: expedition.ship.y, day: ledger.day, fuel: ledger.fuel, hull: ledger.hull };
  const legs = [];
  for (const target of targets) {
    const leg = planRoute(expedition, target, mode, at);
    legs.push(leg);
    at = { x: leg.aim.x, y: leg.aim.y, day: leg.arriveDay, fuel: at.fuel - leg.fuel, hull: at.hull - leg.hull };
  }
  const home = sector.home;
  const homeFuel = Math.hypot(home.x - at.x, home.y - at.y) * DRIVE_MODES.drift.fuelPerUnit;
  return {
    mode,
    legs,
    fuel: legs.reduce((s, l) => s + l.fuel, 0),
    days: legs.reduce((s, l) => s + l.days, 0),
    hull: legs.reduce((s, l) => s + l.hull, 0),
    endDay: at.day,
    fuelLeft: at.fuel,
    reachable: legs.every((l) => l.reachable),
    late: at.day > ledger.dayLimit,
    home: { fuel: homeFuel, enough: at.fuel >= homeFuel },
  };
}

/** Both prices at once, so the player can weigh fuel against days. */
export function planBothModes(expedition, target) {
  return { burn: planRoute(expedition, target, 'burn'), drift: planRoute(expedition, target, 'drift') };
}

/**
 * Whether the pilot has picked somewhere new while a course is flown: the pick is priced from
 * where the LARK is now, and SPACE re-routes to it.
 */
export function reRouting(expedition) {
  return Boolean(expedition.course && expedition.target && expedition.target !== expedition.course.plan.target);
}

/** Starts flying a priced route. */
export function engageCourse(expedition, plan) {
  const { ship } = expedition;
  expedition.course = {
    plan,
    mode: plan.mode,
    fromX: ship.x,
    fromY: ship.y,
    toX: plan.aim.x,
    toY: plan.aim.y,
    length: plan.distance,
    travelled: 0,
    speed: Math.hypot(ship.vx, ship.vy) * 0.3,
  };
}

/**
 * Flies one step of an engaged course: ramps up, cruises and flips for a braking burn.
 * Fuel is paid per unit flown at the mode's rate, so the price shown is the price paid.
 * Returns 'arrived', 'dry' (tank empty) or null while under way.
 */
export function stepCourse(expedition, dt, payFuel) {
  const { ship, course } = expedition;
  const spec = DRIVE_MODES[course.mode];
  const left = course.length - course.travelled;
  const brakeDist = (course.speed * course.speed) / (2 * spec.accel);
  let phase;
  if (left <= brakeDist + 1) {
    course.speed = Math.max(24, course.speed - spec.accel * dt);
    phase = 'brake';
  } else if (course.speed < spec.speed) {
    course.speed = Math.min(spec.speed, course.speed + spec.accel * dt);
    phase = 'accel';
  } else phase = 'cruise';
  const step = Math.min(left, course.speed * dt);
  const cost = step * spec.fuelPerUnit;
  const paid = payFuel(cost, course.mode);
  const flown = cost > 0 ? step * (paid / cost) : step;
  course.travelled += flown;
  const ux = (course.toX - course.fromX) / (course.length || 1);
  const uy = (course.toY - course.fromY) / (course.length || 1);
  ship.x = course.fromX + ux * course.travelled;
  ship.y = course.fromY + uy * course.travelled;
  ship.vx = ux * course.speed;
  ship.vy = uy * course.speed;
  const heading = Math.atan2(uy, ux);
  const wanted = phase === 'brake' ? heading + Math.PI : heading;
  ship.angle = turnToward(ship.angle, wanted, dt * 6);
  ship.flame = phase === 'cruise' ? (course.mode === 'burn' ? 0.35 : 0.15) : course.mode === 'burn' ? 1 : 0.55;
  if (paid + 1e-9 < cost) {
    expedition.course = null;
    return 'dry';
  }
  if (course.travelled >= course.length - 0.5) {
    expedition.course = null;
    ship.vx *= 0.1;
    ship.vy *= 0.1;
    return 'arrived';
  }
  return null;
}

export function turnToward(angle, wanted, maxStep) {
  let diff = wanted - angle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  if (Math.abs(diff) <= maxStep) return wanted;
  return angle + Math.sign(diff) * maxStep;
}
