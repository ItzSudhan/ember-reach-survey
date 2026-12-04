// The expedition: one survey run of the LARK from Beacon Hollow and back. It owns the rules
// that tie the other systems together: time passing, courses flown, station-keeping, hazards,
// scans and their echoes, the discoveries and what they change, docking (refits and rumours),
// landing, the contract and the ending.
import { generateSector, bodyById, tierOfX } from './sector-generator.js';
import { advanceOrbits } from './orbital-drift.js';
import { createShip, applyManualThrust, integrateDrift, recordTrail, shipSpeed } from './thrust-model.js';
import { createLedger, START_FUEL, START_HULL, spendFuel, addFuel, raiseTank, damageHull, repairHull, passDays, earnCredits, spendCredits, fuelPercent } from './fuel-ledger.js';
import { planBothModes, engageCourse, stepCourse, SECONDS_PER_DAY, DRIVE_MODES, STORM_DPS, VEIL_DPS, planRoute, rangeFor } from './route-planner.js';
import { firePulse, stepPulses, readBody, scanRanges, listenForEcho, SCAN_DAYS } from './scanner.js';
import { createLog, writeLog } from './captains-log.js';
import { discoveryById, isWonder, RARITY, DISCOVERY_COUNT, CONTRACT_WONDERS } from './discovery-table.js';
import { generateSurface } from './planet-surface.js';
import { createRover, driveRover, siteUnderRover, atLander } from './rover.js';

export const ORBIT_REACH = 70;
export const DOCK_REACH = 64;

export function createExpedition(seed) {
  const sector = generateSector(seed);
  advanceOrbits(sector, 1);
  const home = sector.home;
  const ship = createShip(home.x + 46, home.y + 6);
  const expedition = {
    seed,
    sector,
    ship,
    ledger: createLedger(),
    log: createLog(),
    mode: 'flight',
    driveMode: 'burn',
    target: null,
    plan: null,
    course: null,
    pulses: [],
    scanCooldown: 0,
    scanBonus: 0,
    veilOpen: false,
    found: [],
    readout: null,
    echoes: [],
    rumours: 0,
    tankFits: 0,
    hold: null, // station-keeping: { bodyId, dx, dy } while the LARK rides beside a world
    callout: null,
    calloutQueue: [],
    docked: home,
    orbiting: null,
    surface: null,
    surfaces: {},
    rover: null,
    track: [{ x: ship.x, y: ship.y, day: 1, fuel: START_FUEL, hull: START_HULL }],
    trackClock: 0,
    hazardNow: null,
    strandedClock: 0,
    events: [],
    flashes: [],
    ending: null,
    time: 0,
  };
  writeLog(expedition.log, 1, 'Cast off from Beacon Hollow. Contract: chart 6 wonders, home by Day 45.', 'info');
  return expedition;
}

// ---- queries ------------------------------------------------------------------------------

export function wondersFound(expedition) {
  return expedition.found.filter((f) => isWonder(discoveryById(f.id))).length;
}

export function chartedCount(expedition) {
  return expedition.sector.bodies.filter((b) => b.charted && b.kind !== 'star').length;
}

export function discoveryProgress(expedition) {
  return { found: expedition.found.length, total: DISCOVERY_COUNT, wonders: wondersFound(expedition), contract: CONTRACT_WONDERS };
}

/** Price of the way home from here in each mode, so the HUD can warn before it is too late. */
export function routeHome(expedition) {
  const target = { body: expedition.sector.home };
  return { burn: planRoute(expedition, target, 'burn'), drift: planRoute(expedition, target, 'drift') };
}

// ---- player actions -----------------------------------------------------------------------

/** Points the planner at a body or a spot on the chart and prices both drive modes. */
export function selectTarget(expedition, target) {
  if (expedition.mode !== 'flight' || expedition.ending) return;
  expedition.target = target;
  expedition.plan = planBothModes(expedition, target);
}

export function clearTarget(expedition) {
  expedition.target = null;
  expedition.plan = null;
}

export function toggleDriveMode(expedition) {
  expedition.driveMode = expedition.driveMode === 'burn' ? 'drift' : 'burn';
  if (expedition.target) expedition.plan = planBothModes(expedition, expedition.target);
}

export function setDriveMode(expedition, mode) {
  expedition.driveMode = mode;
  if (expedition.target) expedition.plan = planBothModes(expedition, expedition.target);
}

/** Commits to the priced route in the chosen mode. */
export function engage(expedition) {
  if (!expedition.plan || expedition.mode !== 'flight' || expedition.ending) return false;
  const plan = expedition.plan[expedition.driveMode];
  if (plan.distance < 4) return false;
  engageCourse(expedition, plan);
  const where = plan.target.body ? plan.target.body.name : 'open space';
  writeLog(expedition.log, expedition.ledger.day, `Course for ${where}: ${DRIVE_MODES[plan.mode].label}, ${Math.round(plan.fuel)} fuel, ${plan.days.toFixed(1)} days.`, plan.reachable ? 'info' : 'warn');
  expedition.docked = null;
  expedition.events.push({ type: 'engage', mode: plan.mode });
  return true;
}

export function scan(expedition) {
  if (expedition.mode !== 'flight' || expedition.ending) return false;
  const pulse = firePulse(expedition);
  if (!pulse) return false;
  passDays(expedition.ledger, SCAN_DAYS, 'Scan pulse');
  expedition.events.push({ type: 'scan' });
  return true;
}

/** Buys fuel then repairs at a docked station, as far as the credits go. */
export function refuelAndRepair(expedition) {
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
  if (bought + fixed <= 0) return false;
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
  echo.born = expedition.time;
  echo.rumour = true;
  expedition.echoes.push(echo);
  if (expedition.echoes.length > MAX_ECHOES) expedition.echoes.shift();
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

export function land(expedition) {
  const body = expedition.orbiting;
  if (!body || !body.landable || expedition.course || expedition.mode !== 'flight') return false;
  const { ledger } = expedition;
  if (ledger.fuel < 4) return false;
  spendFuel(ledger, 4, `Landing on ${body.name}`);
  passDays(ledger, 0.5, `Landing on ${body.name}`);
  expedition.mode = 'surface';
  // A world remembers its rover sites: what was taken stays taken on the next landing.
  expedition.surfaces[body.id] ??= generateSurface(body, expedition.seed);
  expedition.surface = expedition.surfaces[body.id];
  expedition.rover = createRover(expedition.surface);
  body.charted = true;
  writeLog(expedition.log, ledger.day, `Landed on ${body.name}. Rover deployed.`, 'info');
  expedition.events.push({ type: 'land' });
  return true;
}

export function liftOff(expedition) {
  if (expedition.mode !== 'surface') return false;
  const { ledger, rover, surface } = expedition;
  if (!atLander(rover, surface)) passDays(ledger, 0.5, 'Rover winched home');
  spendFuel(ledger, 3, 'Lift-off');
  passDays(ledger, 0.3, 'Lift-off');
  const body = bodyById(expedition.sector, surface.bodyId);
  if (surface.sites.every((s) => s.done || s.kind !== 'discovery')) body.surfaceDone = true;
  expedition.mode = 'flight';
  expedition.surface = null;
  expedition.rover = null;
  writeLog(expedition.log, ledger.day, `Lifted off ${body.name}.`, 'info');
  expedition.events.push({ type: 'liftoff' });
  return true;
}

/** Ends the survey; reason: 'returned' | 'late' | 'lost' | 'stranded'. */
export function endExpedition(expedition, reason) {
  if (expedition.ending) return;
  expedition.course = null;
  expedition.ending = scoreExpedition(expedition, reason);
  expedition.mode = 'ended';
  const words = {
    returned: 'Docked at Beacon Hollow. Survey filed.',
    late: 'Day 45 passed beyond reach of home. The contract lapsed.',
    lost: 'Hull breached. The black box carries what we found.',
    stranded: 'Tanks dry, drifting. A rescue tug will follow the beacon.',
  }[reason];
  writeLog(expedition.log, expedition.ledger.day, words, reason === 'returned' ? 'info' : 'warn');
  expedition.events.push({ type: 'end', reason });
}

export function scoreExpedition(expedition, reason) {
  const { ledger } = expedition;
  const findValue = expedition.found.reduce((sum, f) => sum + discoveryById(f.id).value, 0);
  const keep = reason === 'returned' ? 1 : reason === 'late' ? 0.75 : 0.5;
  const wonders = wondersFound(expedition);
  const lines = [
    { label: `Discoveries (${expedition.found.length} of ${DISCOVERY_COUNT})`, value: Math.round(findValue * keep) },
    { label: `Bodies charted (${chartedCount(expedition)})`, value: chartedCount(expedition) * 5 },
    { label: `Contract: ${wonders} / ${CONTRACT_WONDERS} wonders`, value: wonders >= CONTRACT_WONDERS ? 400 : wonders * 40 },
    { label: 'Home before Day 45', value: reason === 'returned' ? 200 + Math.round(Math.max(0, ledger.dayLimit - ledger.day) * 8) : 0 },
    { label: 'Fuel and hull spare', value: reason === 'returned' ? Math.round((ledger.fuel + ledger.hull) / 2) : 0 },
  ];
  const score = lines.reduce((s, l) => s + l.value, 0);
  const grade = score >= 2800 ? 'S' : score >= 2000 ? 'A' : score >= 1300 ? 'B' : score >= 700 ? 'C' : 'D';
  return { reason, lines, score, grade, keep, day: ledger.day, wonders };
}

// ---- discoveries ----------------------------------------------------------------------------

/** Applies a find: credits, its effect on fuel, hull, range, scanner or chart, the log and the callout. */
export function applyDiscovery(expedition, body, discovery, x, y) {
  if (expedition.found.some((f) => f.id === discovery.id)) return;
  const { ledger, log } = expedition;
  // How far the LARK could reach before the find: the chart shows the old ring beside the new.
  const before = { burn: rangeFor(ledger, 'burn'), drift: rangeFor(ledger, 'drift'), scan: scanRanges(expedition).chart };
  // gain keeps what the find actually gave (a full tank takes less), for the results screen.
  const gain = {};
  expedition.found.push({ id: discovery.id, bodyId: body.id, day: ledger.day, x, y, gain });
  earnCredits(ledger, discovery.value, discovery.name);
  const e = discovery.effect;
  if (e.maxFuel) {
    raiseTank(ledger, e.maxFuel);
    gain.tank = e.maxFuel;
  }
  if (e.fuel) gain.fuel = Math.round(addFuel(ledger, e.fuel, discovery.name));
  if (e.hull) gain.hull = Math.round(repairHull(ledger, e.hull, discovery.name));
  if (e.scanRange) {
    expedition.scanBonus += e.scanRange;
    gain.scan = e.scanRange;
  }
  if (e.days) {
    passDays(ledger, e.days, discovery.name);
    gain.days = -e.days;
  }
  if (e.unlockVeil) {
    expedition.veilOpen = true;
    gain.veil = true;
  }
  if (e.reveal) gain.reveal = revealNearest(expedition, x, y, e.reveal);
  const wonder = isWonder(discovery);
  // A burst of the find's colour on the chart where it was made.
  expedition.flashes.push({ x, y, t: 0, bodyId: body.id, find: discovery.rarity });
  writeLog(log, ledger.day, `${discovery.name} on ${body.name}. ${discovery.effectText}.`, wonder ? 'wonder' : 'find', discovery.rarity);
  // Each find gets its moment: one that lands while another is still showing waits its turn.
  const after = { burn: rangeFor(ledger, 'burn'), drift: rangeFor(ledger, 'drift'), scan: scanRanges(expedition).chart };
  const callout = { discovery, body, t: 0, x, y, before, after };
  if (expedition.callout) expedition.calloutQueue.push(callout);
  else expedition.callout = callout;
  expedition.events.push({ type: 'discovery', rarity: discovery.rarity });
  if (wonder && wondersFound(expedition) === CONTRACT_WONDERS) writeLog(log, ledger.day, 'Contract met: six wonders charted. Now get home.', 'wonder', 'legendary');
}

function revealNearest(expedition, x, y, count) {
  const hidden = expedition.sector.bodies.filter((b) => !b.charted).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
  const revealed = hidden.slice(0, count);
  for (const body of revealed) {
    body.charted = true;
    expedition.flashes.push({ x: body.x, y: body.y, t: 0, bodyId: body.id });
  }
  return revealed.length;
}

function deepScan(expedition, body, pulse = null) {
  body.charted = true;
  const discovery = body.discoveryId ? discoveryById(body.discoveryId) : null;
  const firstTime = !body.scanned;
  const knownBefore = Boolean(discovery && expedition.found.some((f) => f.id === discovery.id));
  body.scanned = true;
  // An echo is answered once the world it points at has been read.
  expedition.echoes = expedition.echoes.filter((e) => e.hostId !== body.id);
  let echo = null;
  if (firstTime && body.kind !== 'station') {
    earnCredits(expedition.ledger, 8, `Scan of ${body.name}`);
    // A plain world still listens: one echo per pulse, toward the nearest unread find.
    if (!discovery && pulse && !pulse.echoed) echo = listenForEcho(expedition, body, pulse);
    if (echo) {
      pulse.echoed = true;
      echo.born = expedition.time;
      expedition.echoes.push(echo);
      if (expedition.echoes.length > MAX_ECHOES) expedition.echoes.shift();
      expedition.events.push({ type: 'echo', strong: echo.strong });
      const strength = echo.strong ? 'a strong signal (a wonder)' : 'a faint signal';
      writeLog(expedition.log, expedition.ledger.day, `Echo at ${body.name}: ${strength} ~${Math.round(echo.dist / 10) * 10} out to the ${echo.bearing}.`, 'info');
    }
  }
  if (discovery && discovery.where === 'orbit' && !expedition.found.some((f) => f.id === discovery.id)) {
    applyDiscovery(expedition, body, discovery, body.x, body.y);
    body.name = body.kind === 'star' || body.kind === 'pulsar' || body.orbit ? body.name : discovery.name;
  } else if (discovery && discovery.where === 'surface' && !body.surfaceDone && firstTime) {
    writeLog(expedition.log, expedition.ledger.day, `Surface signal on ${body.name}: land the rover to reach it.`, 'info');
  }
  // The readout shows news: a first reading or a find. Re-reading an old find changes nothing.
  // A plain reading from the same pulse does not push a fresh find off the panel.
  const shown = discovery && (discovery.where === 'orbit' || expedition.found.some((f) => f.id === discovery.id)) ? discovery : null;
  const findOnPanel = expedition.readout?.discovery && expedition.readout.t < 3;
  if ((firstTime || (discovery && !knownBefore)) && (shown || discovery || !findOnPanel)) {
    expedition.readout = { ...readBody(body, shown), bodyId: body.id, t: 0, signal: Boolean(discovery && !shown), echo };
  }
}

const MAX_ECHOES = 6;

// ---- the step -----------------------------------------------------------------------------

/** Advances the expedition by dt seconds with the pilot's current controls. */
export function stepExpedition(expedition, dt, controls) {
  if (expedition.ending) return;
  expedition.time += dt;
  if (expedition.callout) expedition.callout.t += dt;
  const waiting = expedition.calloutQueue.length > 0;
  if (expedition.callout && expedition.callout.t > (waiting ? 2.5 : 4.5)) expedition.callout = expedition.calloutQueue.shift() ?? null;
  if (expedition.readout) expedition.readout.t += dt;
  for (const f of expedition.flashes) f.t += dt;
  expedition.flashes = expedition.flashes.filter((f) => f.t < 3);
  if (expedition.mode === 'surface') return stepSurface(expedition, dt, controls);
  stepFlight(expedition, dt, controls);
}

function stepFlight(expedition, dt, controls) {
  const { ship, ledger, sector } = expedition;
  passDays(ledger, dt / SECONDS_PER_DAY);
  advanceOrbits(sector, ledger.day);
  const manual = controls.thrust || controls.retro || controls.left || controls.right;
  if (expedition.course && manual) {
    expedition.course = null;
    writeLog(expedition.log, ledger.day, 'Autopilot off: hand flying.', 'info');
  }
  if (expedition.course) {
    expedition.hold = null;
    const mode = expedition.course.mode;
    const result = stepCourse(expedition, dt, (amount) => {
      const paid = spendFuel(ledger, amount, `${DRIVE_MODES[mode].label} burn`);
      ledger.distance[mode] += paid / DRIVE_MODES[mode].fuelPerUnit;
      return paid;
    });
    if (result === 'arrived') {
      const body = expedition.target?.body;
      writeLog(expedition.log, ledger.day, body ? `Arrived at ${body.name}.` : 'Reached the plotted point. Holding drift.', 'info');
      // Arrived: hold station at the stand-off the planner chose (outside a star's heat) until the pilot moves.
      if (body) expedition.hold = { bodyId: body.id, dx: ship.x - body.x, dy: ship.y - body.y };
      expedition.events.push({ type: 'arrive' });
      clearTarget(expedition);
    } else if (result === 'dry') {
      writeLog(expedition.log, ledger.day, 'Tanks dry mid-course. Drifting.', 'warn');
    }
  } else if (!manual && holdStation(expedition, dt)) {
    ship.flame = 0;
    ship.retro = 0;
  } else {
    expedition.hold = null;
    applyManualThrust(ship, controls, dt, (amount) => spendFuel(ledger, amount, 'Hand thrust'));
    integrateDrift(ship, sector, dt);
    ledger.distance.manual += shipSpeed(ship) * dt * (ship.flame > 0 ? 1 : 0);
  }
  recordTrail(ship, dt);
  expedition.trackClock += dt;
  if (expedition.trackClock > 0.4) {
    expedition.trackClock = 0;
    const last = expedition.track[expedition.track.length - 1];
    if (Math.hypot(last.x - ship.x, last.y - ship.y) > 12) expedition.track.push({ x: ship.x, y: ship.y, day: ledger.day, fuel: ledger.fuel, hull: ledger.hull });
  }
  applyHazards(expedition, dt);
  stepPulses(expedition, dt, (body, depth, pulse) => {
    if (depth === 'deep') {
      if (body.kind !== 'station') pulse.found += 1;
      deepScan(expedition, body, pulse);
    } else if (!body.charted) {
      body.charted = true;
      pulse.charted += 1;
      expedition.flashes.push({ x: body.x, y: body.y, t: 0, bodyId: body.id });
    }
  });
  if (expedition.target && !expedition.course) expedition.plan = planBothModes(expedition, expedition.target);
  findNeighbours(expedition);
  checkEnding(expedition, dt);
}

/**
 * Station-keeping: with hands off the controls, a LARK in orbit of a world (or docked) keeps
 * its place beside it, riding the world round its star instead of falling into the star.
 * Any drift left over eases out. Returns false when there is nothing to hold on to.
 */
function holdStation(expedition, dt) {
  const { ship, sector } = expedition;
  const near = expedition.orbiting ?? expedition.docked;
  if (!expedition.hold && near) expedition.hold = { bodyId: near.id, dx: ship.x - near.x, dy: ship.y - near.y };
  const body = expedition.hold && bodyById(sector, expedition.hold.bodyId);
  if (!body) {
    expedition.hold = null;
    return false;
  }
  const hold = expedition.hold;
  hold.dx += ship.vx * dt;
  hold.dy += ship.vy * dt;
  const ease = Math.max(0, 1 - 3 * dt);
  ship.vx *= ease;
  ship.vy *= ease;
  ship.x = body.x + hold.dx;
  ship.y = body.y + hold.dy;
  return true;
}

function applyHazards(expedition, dt) {
  const { ship, ledger, sector } = expedition;
  let now = null;
  const speed = shipSpeed(ship);
  for (const h of sector.hazards) {
    if (Math.hypot(ship.x - h.x, ship.y - h.y) > h.r) continue;
    const dps = h.kind === 'storm' ? STORM_DPS : (DRIVE_MODES.burn.debrisDps * Math.min(1.4, speed / DRIVE_MODES.burn.speed));
    damageHull(ledger, dps * dt, h.label);
    now = h.label;
  }
  if (ship.x > sector.veil.x0 && ship.x < sector.veil.x1 && !expedition.veilOpen) {
    damageHull(ledger, VEIL_DPS * dt, 'THE VEIL');
    now = 'THE VEIL';
  }
  for (const b of sector.bodies) {
    if ((b.kind === 'star' || b.kind === 'pulsar') && Math.hypot(ship.x - b.x, ship.y - b.y) < b.radius + 34) {
      damageHull(ledger, 14 * dt, 'Stellar heat');
      now = 'STELLAR HEAT';
    }
  }
  if (now && now !== expedition.hazardNow) {
    writeLog(expedition.log, ledger.day, `${now}: hull taking damage.`, 'warn');
    expedition.events.push({ type: 'hazard' });
  }
  expedition.hazardNow = now;
}

function findNeighbours(expedition) {
  const { ship, sector } = expedition;
  const slow = shipSpeed(ship) < 140 && !expedition.course;
  let orbiting = null;
  let best = Infinity;
  for (const b of sector.bodies) {
    // Only a charted world can be orbited (and named in the prompt); a scan charts what is this close.
    if (b.kind === 'star' || b.kind === 'pulsar' || b.kind === 'station' || !b.charted) continue;
    const d = Math.hypot(b.x - ship.x, b.y - ship.y) - b.radius;
    if (d < ORBIT_REACH && d < best) {
      best = d;
      orbiting = b;
    }
  }
  expedition.orbiting = slow ? orbiting : null;
  const wasDocked = expedition.docked;
  expedition.docked = null;
  if (slow) {
    for (const b of sector.bodies) {
      if (b.kind === 'station' && Math.hypot(b.x - ship.x, b.y - ship.y) < DOCK_REACH) expedition.docked = b;
    }
  }
  if (expedition.docked && expedition.docked !== wasDocked) {
    writeLog(expedition.log, expedition.ledger.day, `Docked at ${expedition.docked.name}.`, 'info');
    expedition.events.push({ type: 'dock' });
  }
}

function checkEnding(expedition, dt) {
  const { ledger, ship } = expedition;
  if (ledger.hull <= 0) return endExpedition(expedition, 'lost');
  if (ledger.day >= ledger.dayLimit) return endExpedition(expedition, expedition.docked?.home ? 'returned' : 'late');
  const dry = ledger.fuel <= 0.05 && !expedition.docked && !expedition.course && shipSpeed(ship) < 12;
  expedition.strandedClock = dry ? expedition.strandedClock + dt : 0;
  if (expedition.strandedClock > 3) endExpedition(expedition, 'stranded');
}

/** At Beacon Hollow the captain may file the survey and end the run early. */
export function fileSurvey(expedition) {
  if (!expedition.docked?.home || expedition.ending) return false;
  if (expedition.found.length === 0) return false;
  endExpedition(expedition, 'returned');
  return true;
}

function stepSurface(expedition, dt, controls) {
  const { ledger, rover, surface } = expedition;
  passDays(ledger, dt / SECONDS_PER_DAY / 6);
  driveRover(rover, surface, controls, dt);
  const site = siteUnderRover(rover, surface);
  if (site) {
    site.done = true;
    site.doneAt = expedition.time; // the surface view raises the find from this moment
    const body = bodyById(expedition.sector, surface.bodyId);
    if (site.kind === 'discovery') {
      const discovery = discoveryById(site.discoveryId);
      applyDiscovery(expedition, body, discovery, body.x, body.y);
      body.surfaceDone = true;
      expedition.readout = { ...readBody(body, discovery), bodyId: body.id, t: 0, signal: false };
    } else {
      const r = site.reward;
      if (r.fuel) addFuel(ledger, r.fuel, site.label);
      if (r.credits) earnCredits(ledger, r.credits, site.label);
      if (r.hull) repairHull(ledger, r.hull, site.label);
      writeLog(expedition.log, ledger.day, `${site.text} (${body.name}).`, 'fuel');
      expedition.events.push({ type: 'pickup' });
    }
  }
  if (ledger.day >= ledger.dayLimit) endExpedition(expedition, 'late');
}

export { fuelPercent, tierOfX, RARITY };
