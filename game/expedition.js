// The expedition: one survey run of the LARK from Beacon Hollow and back. It owns the rules
// that tie the other systems together: time passing, courses flown, station-keeping, hazards,
// scans and their echoes, the discoveries and what they change, docking, landing, the
// contract and the ending. What credits buy at a station, and the jobs that earn them, are in
// station-trade.js.
import { generateSector, bodyById, tierOfX } from './sector-generator.js';
import { advanceOrbits } from './orbital-drift.js';
import { createShip, applyManualThrust, integrateDrift, recordTrail, shipSpeed } from './thrust-model.js';
import { createLedger, START_FUEL, START_HULL, spendFuel, addFuel, raiseTank, damageHull, repairHull, passDays, earnCredits, fuelPercent } from './fuel-ledger.js';
import { planBothModes, planVoyage, engageCourse, stepCourse, SECONDS_PER_DAY, DRIVE_MODES, STORM_DPS, VEIL_DPS, MAX_STOPS, planRoute, rangeFor, reRouting } from './route-planner.js';
import { firePulse, stepPulses, readBody, scanRanges, listenForEcho, rememberEcho, compassBearing, SCAN_DAYS } from './scanner.js';
import { createLog, writeLog } from './captains-log.js';
import { discoveryById, isWonder, RARITY, DISCOVERY_COUNT, CONTRACT_WONDERS } from './discovery-table.js';
import { generateSurface } from './planet-surface.js';
import { createRover, driveRover, siteUnderRover, atLander } from './rover.js';
import { settleJob } from './station-trade.js';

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
    stops: [], // a voyage: targets queued after the current one, flown in turn
    voyage: null, // the whole voyage priced in each mode, while stops are queued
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
    job: null, // a station's survey job, taken with J: { stationName, starId, starName, pay }
    jobsDone: 0,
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

/** What a find changes about the next move, in a few words for its callout (null when it only pays). */
export function nextMoveOf(gain, before, after) {
  if (gain.veil) return 'THE VEIL PARTS: THE OUTER REACH IS OPEN';
  if ((gain.tank || gain.fuel) && Math.round(after.burn) > Math.round(before.burn)) return `BURN RANGE ${Math.round(before.burn)} → ${Math.round(after.burn)}`;
  if (gain.scan) return `SCAN REACH ${Math.round(before.scan)} → ${Math.round(after.scan)}`;
  if (gain.lead) return `LEAD: A WONDER ~${gain.lead.dist} TO THE ${gain.lead.bearing}`;
  if (gain.reveal) return `${gain.reveal} MORE WORLDS ON THE CHART`;
  if (gain.days) return `THE CLOCK RUNS BACK ${gain.days} DAYS`;
  return null;
}

/** How many leads the survey's finds gave, and how many of their wonders it went on to find. */
export function leadsRunDown(expedition) {
  const leads = expedition.found.map((f) => f.gain.lead).filter(Boolean);
  const followed = leads.filter((lead) => {
    const host = bodyById(expedition.sector, lead.hostId);
    return host && expedition.found.some((f) => f.id === host.discoveryId);
  });
  return { given: leads.length, followed: followed.length };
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

/** The trade station the tank can reach on the least fuel (by DRIFT), with that plan, or null. */
export function nearestFuel(expedition) {
  let best = null;
  for (const b of expedition.sector.bodies) {
    if (b.kind !== 'station' || b.home || !b.charted || expedition.docked === b) continue;
    const plan = planRoute(expedition, { body: b }, 'drift');
    if (plan.reachable && (!best || plan.fuel < best.plan.fuel)) best = { station: b, plan };
  }
  return best;
}

// ---- player actions -----------------------------------------------------------------------

/**
 * G: plots the way home to Beacon Hollow, or, when the tank cannot make it from here (and this
 * is no station to refuel at), the nearest station to refuel at first. Returns the body plotted.
 */
export function plotWayHome(expedition) {
  if (expedition.mode !== 'flight' || expedition.ending || expedition.docked?.home) return null;
  const reach = routeHome(expedition);
  const short = !reach.burn.reachable && !reach.drift.reachable && !expedition.docked;
  const fuel = short ? nearestFuel(expedition) : null;
  const body = fuel ? fuel.station : expedition.sector.home;
  selectTarget(expedition, { body });
  if (fuel) writeLog(expedition.log, expedition.ledger.day, `Home is beyond the tank: plotted ${body.name} to refuel first.`, 'warn');
  return body;
}

/** Points the planner at a body or a spot on the chart and prices both drive modes. A new target drops any voyage. */
export function selectTarget(expedition, target) {
  if (expedition.mode !== 'flight' || expedition.ending) return;
  expedition.target = target;
  expedition.plan = planBothModes(expedition, target);
  expedition.stops = [];
  expedition.voyage = null;
}

export function clearTarget(expedition) {
  expedition.target = null;
  expedition.plan = null;
  expedition.stops = [];
  expedition.voyage = null;
}

/**
 * Adds a stop to the voyage (shift-click): flown after the current target and any stops before
 * it. With nothing plotted yet it simply plots. Returns false when the voyage is full.
 */
export function queueStop(expedition, target) {
  if (expedition.mode !== 'flight' || expedition.ending) return false;
  if (!expedition.target) {
    selectTarget(expedition, target);
    return true;
  }
  if (expedition.stops.length >= MAX_STOPS) return false;
  // The same world twice in a row is no leg at all.
  const last = expedition.stops.at(-1) ?? expedition.target;
  if (target.body && last.body === target.body) return false;
  expedition.stops.push(target);
  refreshVoyage(expedition);
  return true;
}

/** Takes back the voyage's last stop (BACKSPACE), leaving the rest of it priced. */
export function dropLastStop(expedition) {
  if (expedition.stops.length === 0) return false;
  expedition.stops.pop();
  refreshVoyage(expedition);
  return true;
}

/**
 * Re-prices the voyage in both modes: from the ship through the target and every stop, or,
 * under way, from where the course will end, against the fuel it will leave.
 */
function refreshVoyage(expedition) {
  if (expedition.stops.length === 0) {
    expedition.voyage = null;
    return;
  }
  const { ledger } = expedition;
  const course = reRouting(expedition) ? null : expedition.course;
  const from = course
    ? { x: course.toX, y: course.toY, day: course.plan.arriveDay, fuel: ledger.fuel - (course.length - course.travelled) * DRIVE_MODES[course.mode].fuelPerUnit, hull: ledger.hull }
    : null;
  const targets = course ? expedition.stops : [expedition.target, ...expedition.stops];
  expedition.voyage = { burn: planVoyage(expedition, targets, 'burn', from), drift: planVoyage(expedition, targets, 'drift', from) };
}

export function toggleDriveMode(expedition) {
  expedition.driveMode = expedition.driveMode === 'burn' ? 'drift' : 'burn';
  if (expedition.target) expedition.plan = planBothModes(expedition, expedition.target);
  refreshVoyage(expedition);
}

export function setDriveMode(expedition, mode) {
  expedition.driveMode = mode;
  if (expedition.target) expedition.plan = planBothModes(expedition, expedition.target);
  refreshVoyage(expedition);
}

/** Commits to the priced route in the chosen mode. */
export function engage(expedition) {
  if (!expedition.plan || expedition.mode !== 'flight' || expedition.ending) return false;
  const plan = expedition.plan[expedition.driveMode];
  if (plan.distance < 4) return false;
  if (expedition.ledger.fuel <= 0) {
    // With the tanks dry no course can be flown; say so once, however often SPACE is pressed.
    const text = 'Tanks dry: no course can be flown. Scan for a fuel find, or wait for the rescue beacon.';
    if (expedition.log.entries.at(-1)?.text !== text) writeLog(expedition.log, expedition.ledger.day, text, 'warn');
    return false;
  }
  engageCourse(expedition, plan);
  const where = plan.target.body ? plan.target.body.name : plan.target.name ? `the ${plan.target.name.toLowerCase()}` : 'open space';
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

/** Fuel a landing burns; lift-off takes LIFTOFF_FUEL more. */
export const LANDING_FUEL = 4;
export const LIFTOFF_FUEL = 3;

/** Sends the rover down to an orbited world. `explain` logs why a landing is refused (the player asked). */
export function land(expedition, { explain = false } = {}) {
  const body = expedition.orbiting;
  if (!body || !body.landable || expedition.course || expedition.mode !== 'flight') return false;
  const { ledger } = expedition;
  if (ledger.fuel < LANDING_FUEL) {
    if (explain) writeLog(expedition.log, ledger.day, `Landing on ${body.name} needs ${LANDING_FUEL} fuel; we hold ${ledger.fuel.toFixed(1)}.`, 'warn');
    return false;
  }
  spendFuel(ledger, LANDING_FUEL, `Landing on ${body.name}`);
  passDays(ledger, 0.5, `Landing on ${body.name}`);
  expedition.mode = 'surface';
  // A world remembers its rover sites: what was taken stays taken on the next landing.
  expedition.surfaces[body.id] ??= generateSurface(body, expedition.seed);
  expedition.surface = expedition.surfaces[body.id];
  expedition.rover = createRover(expedition.surface);
  body.charted = true;
  // The readout turns back to the world underfoot (its surface signal, what it gave), read or not:
  // standing on it, the rover knows what it is.
  if (expedition.readout?.bodyId !== body.id) {
    const d = body.discoveryId ? discoveryById(body.discoveryId) : null;
    const shown = d && expedition.found.some((f) => f.id === d.id) ? d : null;
    const echo = expedition.echoes.find((e) => e.fromId === body.id) ?? null;
    expedition.readout = { ...readBody(body, shown), bodyId: body.id, t: 0, signal: Boolean(d && !shown && d.where === 'surface'), echo, lead: leadOf(expedition, shown) };
  }
  writeLog(expedition.log, ledger.day, `Landed on ${body.name}. Rover deployed.`, 'info');
  expedition.events.push({ type: 'land' });
  return true;
}

export function liftOff(expedition) {
  if (expedition.mode !== 'surface') return false;
  const { ledger, rover, surface } = expedition;
  if (!atLander(rover, surface)) passDays(ledger, 0.5, 'Rover winched home');
  spendFuel(ledger, LIFTOFF_FUEL, 'Lift-off');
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
  const at = GRADES.findIndex((g) => score >= g.min);
  const grade = GRADES[at].grade;
  // The grade above this one and how far off it is, for the results to aim the next run at.
  const next = at > 0 ? { grade: GRADES[at - 1].grade, short: GRADES[at - 1].min - score } : null;
  return { reason, lines, score, grade, next, keep, day: ledger.day, wonders };
}

/** Survey grades, best first, with the score each one starts at. */
export const GRADES = [
  { grade: 'S', min: 2800 },
  { grade: 'A', min: 2000 },
  { grade: 'B', min: 1300 },
  { grade: 'C', min: 700 },
  { grade: 'D', min: -Infinity },
];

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
  if (e.lead) {
    // A lead: the find's data hold a bearing to the nearest wonder still unread, from anywhere.
    const echo = listenForEcho(expedition, body, null, { reach: Infinity, wondersOnly: true });
    if (echo) {
      echo.lead = true;
      rememberEcho(expedition, echo);
      gain.lead = { dist: Math.round(echo.dist / 50) * 50, bearing: echo.bearing, hostId: echo.hostId };
      expedition.events.push({ type: 'lead' });
      writeLog(log, ledger.day, `Its data point to another wonder ~${gain.lead.dist} out to the ${echo.bearing}.`, 'info');
    } else {
      // Every unread wonder is already heard: the data agree with the nearest such echo, which
      // becomes the lead (now with a true bearing from here).
      const away = (b) => Math.hypot(b.x - body.x, b.y - body.y);
      const heard = expedition.echoes
        .map((h) => ({ h, host: bodyById(expedition.sector, h.hostId) }))
        .filter(({ host }) => host && !host.scanned && host !== body && isWonder(discoveryById(host.discoveryId)) && !expedition.found.some((f) => f.id === host.discoveryId))
        .sort((a, b) => away(a.host) - away(b.host))[0];
      if (heard) {
        heard.h.lead = true;
        const bearing = compassBearing(Math.atan2(heard.host.y - body.y, heard.host.x - body.x));
        gain.lead = { dist: Math.round(away(heard.host) / 50) * 50, bearing, hostId: heard.host.id };
        expedition.events.push({ type: 'lead' });
        writeLog(log, ledger.day, `Its data agree with an echo already heard: a wonder ~${gain.lead.dist} out to the ${bearing}.`, 'info');
      } else {
        writeLog(log, ledger.day, 'Its data point nowhere new: no wonder is left unread.', 'info');
      }
    }
  }
  // Each find gets its moment: one that lands while another is still showing waits its turn.
  const after = { burn: rangeFor(ledger, 'burn'), drift: rangeFor(ledger, 'drift'), scan: scanRanges(expedition).chart };
  const callout = { discovery, body, t: 0, x, y, before, after, next: nextMoveOf(gain, before, after) };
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
  if (firstTime) settleJob(expedition, body);
  if (firstTime && body.kind !== 'station') {
    earnCredits(expedition.ledger, 8, `Scan of ${body.name}`);
    // A plain world still listens: one echo per pulse, toward the nearest unread find.
    if (!discovery && pulse && !pulse.echoed) echo = listenForEcho(expedition, body, pulse);
    if (echo) {
      pulse.echoed = true;
      rememberEcho(expedition, echo);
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
    expedition.readout = { ...readBody(body, shown), bodyId: body.id, t: 0, signal: Boolean(discovery && !shown), echo, lead: leadOf(expedition, shown) };
  }
}

/** The lead a find gave when it was made ({ dist, bearing }), if it gave one. */
function leadOf(expedition, discovery) {
  return (discovery && expedition.found.find((f) => f.id === discovery.id)?.gain.lead) || null;
}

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
    // Where this course goes: the pilot may have picked a new target since engaging it.
    const bound = expedition.course.plan.target;
    const result = stepCourse(expedition, dt, (amount) => {
      const paid = spendFuel(ledger, amount, `${DRIVE_MODES[mode].label} to ${bound.body?.name ?? 'a point'}`);
      ledger.distance[mode] += paid / DRIVE_MODES[mode].fuelPerUnit;
      return paid;
    });
    if (result === 'arrived') {
      const body = bound.body;
      writeLog(expedition.log, ledger.day, body ? `Arrived at ${body.name}.` : 'Reached the plotted point. Holding drift.', 'info');
      // Arrived: hold station at the stand-off the planner chose (outside a star's heat) until the pilot moves.
      if (body) expedition.hold = { bodyId: body.id, dx: ship.x - body.x, dy: ship.y - body.y };
      expedition.events.push({ type: 'arrive' });
      if (expedition.target && expedition.target !== bound) {
        // A target picked on the way and not yet engaged stays plotted, priced from here.
        expedition.plan = planBothModes(expedition, expedition.target);
      } else if (expedition.stops.length > 0) {
        // On a voyage the next stop is plotted at once; SPACE flies on when the pilot is ready.
        const next = expedition.stops.shift();
        expedition.target = next;
        expedition.plan = planBothModes(expedition, next);
        const more = expedition.stops.length;
        writeLog(expedition.log, ledger.day, `Next stop: ${next.body ? next.body.name : 'a plotted point'}${more ? ` (${more} more after)` : ''}.`, 'info');
      } else {
        clearTarget(expedition);
      }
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
  if (expedition.target && (!expedition.course || reRouting(expedition))) expedition.plan = planBothModes(expedition, expedition.target);
  refreshVoyage(expedition);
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
  // Docked, the LARK sits inside the station's shields: a storm round the station costs nothing.
  if (expedition.docked) {
    expedition.hazardNow = null;
    return;
  }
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
  // Adrift with dry tanks, the LARK still has a last move: a scan that deep-reads a comet or a
  // fuel skim nearby refills her. The beacon waits while a pulse is still out there.
  if (!dry) expedition.strandedClock = 0;
  else if (expedition.pulses.length === 0) expedition.strandedClock += dt;
  if (expedition.strandedClock > STRANDED_GRACE) endExpedition(expedition, 'stranded');
}

/** Seconds adrift on dry tanks (no pulse out) before the rescue beacon ends the survey. */
export const STRANDED_GRACE = 8;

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
      expedition.readout = { ...readBody(body, discovery), bodyId: body.id, t: 0, signal: false, lead: leadOf(expedition, discovery) };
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
