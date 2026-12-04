// Station trade: what the LARK's credits buy while docked. A refit (fuel, then hull, as far as
// the money goes), a rumour (an echo toward the nearest unread wonder, dearer each time) and a
// bigger tank (more range for the rest of the survey). Every credit spent on one is a credit
// not spent on the others, and refits and fittings cost half a day. Stations also post survey
// jobs, which earn the credits.
import { addFuel, raiseTank, repairHull, passDays, spendCredits, earnCredits } from './fuel-ledger.js';
import { listenForEcho, rememberEcho } from './scanner.js';
import { writeLog } from './captains-log.js';

/**
 * Buys fuel then repairs at a docked station, as far as the credits go. `explain` logs why
 * nothing was bought (the player asked; the autopilot does not need telling).
 */
export function refuelAndRepair(expedition, { explain = false } = {}) {
  const station = expedition.docked;
  if (!station) return false;
  const { ledger } = expedition;
  let bought = 0;
  let fixed = 0;
  const fuelWanted = Math.floor(ledger.maxFuel - ledger.fuel);
  const fuelAfford = station.fuelPrice ? Math.min(fuelWanted, Math.floor(ledger.credits / station.fuelPrice)) : fuelWanted;
  if (fuelAfford > 0 && (station.fuelPrice === 0 || spendCredits(ledger, fuelAfford * station.fuelPrice, `Fuel at ${station.name}`))) bought = addFuel(ledger, fuelAfford, `Refuel at ${station.name}`);
  const hullWanted = Math.floor(ledger.maxHull - ledger.hull);
  const hullAfford = station.repairPrice ? Math.min(hullWanted, Math.floor(ledger.credits / station.repairPrice)) : hullWanted;
  if (hullAfford > 0 && (station.repairPrice === 0 || spendCredits(ledger, hullAfford * station.repairPrice, `Repairs at ${station.name}`))) fixed = repairHull(ledger, hullAfford, `Repairs at ${station.name}`);
  if (bought + fixed <= 0) {
    if (explain && fuelWanted + hullWanted <= 0) writeLog(expedition.log, ledger.day, 'Tanks full and hull sound: nothing to refit.', 'info');
    else if (explain) writeLog(expedition.log, ledger.day, `${station.name} sells fuel at ${station.fuelPrice}₡ and hull at ${station.repairPrice}₡ a point; we hold ${Math.floor(ledger.credits)}₡.`, 'warn');
    return false;
  }
  passDays(ledger, 0.5, `Refit at ${station.name}`);
  writeLog(expedition.log, ledger.day, `Refit at ${station.name}: +${Math.round(bought)} fuel, +${Math.round(fixed)} hull.`, 'fuel');
  expedition.events.push({ type: 'refuel' });
  return true;
}

// A station's rumour: credits spent on knowing where to go instead of on fuel to get there.
export const RUMOUR_BASE_PRICE = 50;
export const RUMOUR_PRICE_STEP = 30;

export function rumourPrice(expedition) {
  return RUMOUR_BASE_PRICE + RUMOUR_PRICE_STEP * expedition.rumours;
}

/**
 * Buys a rumour at a docked station: an echo toward the nearest wonder not yet read, from
 * anywhere in the sector. Each one costs more than the last. Returns true when bought.
 */
export function buyRumour(expedition) {
  const station = expedition.docked;
  if (!station || expedition.mode !== 'flight') return false;
  const { ledger } = expedition;
  const price = rumourPrice(expedition);
  const echo = listenForEcho(expedition, station, null, { reach: Infinity, wondersOnly: true });
  if (!echo) {
    writeLog(expedition.log, ledger.day, `No rumours left at ${station.name}: every wonder is read or heard.`, 'info');
    return false;
  }
  if (!spendCredits(ledger, price, `Rumour at ${station.name}`)) {
    writeLog(expedition.log, ledger.day, `A rumour costs ${price}₡ at ${station.name}; we hold ${Math.floor(ledger.credits)}₡.`, 'warn');
    return false;
  }
  expedition.rumours += 1;
  echo.rumour = true;
  rememberEcho(expedition, echo);
  writeLog(expedition.log, ledger.day, `Rumour bought at ${station.name} for ${price}₡: a wonder ~${Math.round(echo.dist / 50) * 50} out to the ${echo.bearing}.`, 'info');
  expedition.events.push({ type: 'echo', strong: true });
  return true;
}

// A survey job: a station pays for the reading of a star system it names, the nearest unread one
// a fair way out. One job at a time, paid when a scan reads that star: a reason to go one way
// rather than another, worth fuel and tanks later.
export const JOB_MIN_DISTANCE = 650;

/** The job the docked station offers now, or null (none while another job is open). */
export function jobOffer(expedition) {
  const station = expedition.docked;
  if (!station || expedition.job || expedition.mode !== 'flight') return null;
  let best = null;
  for (const b of expedition.sector.bodies) {
    if ((b.kind !== 'star' && b.kind !== 'pulsar') || b.scanned) continue;
    const d = Math.hypot(b.x - station.x, b.y - station.y);
    if (d >= JOB_MIN_DISTANCE && (!best || d < best.d)) best = { star: b, d };
  }
  if (!best) return null;
  return { stationName: station.name, starId: best.star.id, starName: best.star.name, pay: 5 * Math.round((30 + best.d * 0.06 + 20 * best.star.tier) / 5) };
}

/** Takes the docked station's job (J). Returns true when taken. */
export function takeJob(expedition) {
  const { ledger } = expedition;
  if (expedition.job) {
    writeLog(expedition.log, ledger.day, `Still on ${expedition.job.stationName}'s job: read ${expedition.job.starName} first.`, 'info');
    return false;
  }
  const offer = jobOffer(expedition);
  if (!offer) {
    if (expedition.docked) writeLog(expedition.log, ledger.day, `${expedition.docked.name} has no survey work: every star near enough is read.`, 'info');
    return false;
  }
  expedition.job = offer;
  writeLog(expedition.log, ledger.day, `Job taken at ${offer.stationName}: read the ${offer.starName} system for ${offer.pay}₡.`, 'info');
  expedition.events.push({ type: 'echo', strong: false });
  return true;
}

/** Pays the open job if `body` is its star (called when a scan first reads a body). */
export function settleJob(expedition, body) {
  const job = expedition.job;
  if (!job || job.starId !== body.id) return false;
  earnCredits(expedition.ledger, job.pay, `Job for ${job.stationName}`);
  writeLog(expedition.log, expedition.ledger.day, `Job done: ${job.starName} read for ${job.stationName}, +${job.pay}₡.`, 'fuel');
  expedition.job = null;
  expedition.jobsDone += 1;
  expedition.events.push({ type: 'pickup' });
  return true;
}

// A bigger tank, fitted at a station: credits turned into range for the rest of the survey.
export const TANK_STEP = 20;
export const TANK_MAX_FITS = 4;

/** The next tank fitting's price, or null when the LARK has taken all it can. */
export function tankPrice(expedition) {
  return expedition.tankFits >= TANK_MAX_FITS ? null : 150 + 75 * expedition.tankFits;
}

/** Fits a bigger tank at a docked station (it comes filled). Returns true when fitted. */
export function fitTank(expedition) {
  const station = expedition.docked;
  if (!station || expedition.mode !== 'flight') return false;
  const { ledger } = expedition;
  const price = tankPrice(expedition);
  if (price === null) {
    writeLog(expedition.log, ledger.day, 'The LARK carries all the tank she can.', 'info');
    return false;
  }
  if (!spendCredits(ledger, price, `Tank at ${station.name}`)) {
    writeLog(expedition.log, ledger.day, `A bigger tank costs ${price}₡ at ${station.name}; we hold ${Math.floor(ledger.credits)}₡.`, 'warn');
    return false;
  }
  expedition.tankFits += 1;
  raiseTank(ledger, TANK_STEP);
  addFuel(ledger, TANK_STEP, `Tank at ${station.name}`);
  passDays(ledger, 0.5, `Tank fitted at ${station.name}`);
  writeLog(expedition.log, ledger.day, `Tank fitted at ${station.name} for ${price}₡: ${Math.round(ledger.maxFuel)} fuel now fills her.`, 'fuel');
  expedition.events.push({ type: 'refuel' });
  return true;
}
