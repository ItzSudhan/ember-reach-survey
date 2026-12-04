// The fuel ledger: the LARK's hard resources (fuel, hull, the day count, survey credits) and
// a running record of every gain and cost, so the HUD can show where the fuel went.

export const DAY_LIMIT = 45;
export const START_FUEL = 100;
export const START_HULL = 100;

export function createLedger() {
  return {
    fuel: START_FUEL,
    maxFuel: START_FUEL,
    hull: START_HULL,
    maxHull: START_HULL,
    day: 1,
    dayLimit: DAY_LIMIT,
    credits: 40,
    earned: 0,
    fuelBurned: 0,
    hullLost: 0,
    distance: { burn: 0, drift: 0, manual: 0 },
    entries: [],
  };
}

function record(ledger, kind, amount, reason) {
  // Merge a running cost (a burn, a storm) into one line instead of one line a frame, even
  // when two running costs interleave (thrust while a storm eats the hull).
  const recent = ledger.entries.slice(-4).reverse();
  const same = recent.find((e) => e.kind === kind && e.reason === reason && Math.sign(e.amount) === Math.sign(amount) && ledger.day - e.day < 1.5);
  if (same) {
    same.amount += amount;
    same.day = ledger.day;
    return;
  }
  ledger.entries.push({ kind, amount, reason, day: ledger.day });
  if (ledger.entries.length > 40) ledger.entries.shift();
}

/** Spends fuel; returns how much was actually available. */
export function spendFuel(ledger, amount, reason) {
  const spent = Math.min(ledger.fuel, Math.max(0, amount));
  ledger.fuel -= spent;
  ledger.fuelBurned += spent;
  if (spent > 0) record(ledger, 'fuel', -spent, reason);
  return spent;
}

export function addFuel(ledger, amount, reason) {
  const added = Math.min(ledger.maxFuel - ledger.fuel, Math.max(0, amount));
  ledger.fuel += added;
  if (added > 0) record(ledger, 'fuel', added, reason);
  return added;
}

export function raiseTank(ledger, amount) {
  ledger.maxFuel += amount;
}

export function damageHull(ledger, amount, reason) {
  const lost = Math.min(ledger.hull, Math.max(0, amount));
  ledger.hull -= lost;
  ledger.hullLost += lost;
  if (lost > 0) record(ledger, 'hull', -lost, reason);
  return lost;
}

export function repairHull(ledger, amount, reason) {
  const fixed = Math.min(ledger.maxHull - ledger.hull, Math.max(0, amount));
  ledger.hull += fixed;
  if (fixed > 0) record(ledger, 'hull', fixed, reason);
  return fixed;
}

export function passDays(ledger, days, reason) {
  ledger.day += days;
  if (reason && Math.abs(days) >= 0.05) record(ledger, 'day', days, reason);
}

export function earnCredits(ledger, amount, reason) {
  ledger.credits += amount;
  ledger.earned += amount;
  record(ledger, 'credits', amount, reason);
}

export function spendCredits(ledger, amount, reason) {
  if (ledger.credits < amount) return false;
  ledger.credits -= amount;
  record(ledger, 'credits', -amount, reason);
  return true;
}

export function daysLeft(ledger) {
  return Math.max(0, ledger.dayLimit - ledger.day);
}

/** Day shown on the HUD: whole days, starting at Day 1. */
export function dayNumber(ledger) {
  return Math.floor(ledger.day);
}

export function fuelPercent(ledger) {
  return Math.round((ledger.fuel / ledger.maxFuel) * 100);
}
