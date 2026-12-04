// Station trade: what the LARK's credits buy while docked. A refit (fuel, then hull, as far as
// the money goes), a rumour (an echo toward the nearest unread wonder, dearer each time) and a
// bigger tank (more range for the rest of the survey). Every credit spent on one is a credit
// not spent on the others, and refits and fittings cost half a day.
import { addFuel, raiseTank, repairHull, passDays, spendCredits } from './fuel-ledger.js';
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
