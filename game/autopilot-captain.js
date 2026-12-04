// The autopilot captain: a simple seeded player that flies a whole expedition by the same
// rules and keys a person uses. The logic test runs it to the end, and the screenshot scenes
// run it to a moment mid-survey so every picture is a real state of the game.
import { selectTarget, engage, scan, land, liftOff, fileSurvey, setDriveMode, routeHome, stepExpedition } from './expedition.js';
import { refuelAndRepair } from './station-trade.js';
import { planRoute, DRIVE_MODES } from './route-planner.js';
import { discoveryById } from './discovery-table.js';
import { steerRoverToward, atLander } from './rover.js';

const GUESS_BY_TIER = [30, 60, 130, 260];
const NO_KEYS = { thrust: false, retro: false, left: false, right: false };

export function createCaptain() {
  return { think: 0, scannedHere: null, lastPick: null, goingHome: false };
}

function worth(body) {
  if (body.kind === 'station') return 0;
  // An unscanned star is a system nobody has charted yet: worth a look for what orbits it.
  if (body.kind === 'star' || body.kind === 'pulsar') return body.scanned ? 0 : body.discoveryId ? GUESS_BY_TIER[body.tier] : 25 + body.tier * 20;
  if (body.scanned) {
    const d = body.discoveryId && discoveryById(body.discoveryId);
    if (d && d.where === 'surface' && !body.surfaceDone) return d.value;
    return 0;
  }
  return body.discoveryId ? GUESS_BY_TIER[body.tier] : 10;
}

function nearestRefuel(expedition, fromX, fromY) {
  let best = null;
  for (const b of expedition.sector.bodies) {
    if (b.kind !== 'station') continue;
    const d = Math.hypot(b.x - fromX, b.y - fromY);
    if (!best || d < best.d) best = { body: b, d };
  }
  return best;
}

/** Picks the next body worth the fuel and days, keeping enough in the tank to reach a station. */
function chooseTarget(expedition, captain) {
  const { sector, ledger, ship } = expedition;
  const daysLeft = ledger.dayLimit - ledger.day;
  const mode = ledger.fuel < 45 || daysLeft > 30 ? 'drift' : 'burn';
  let best = null;
  for (const body of sector.bodies) {
    if (!body.charted || body === captain.lastPick) continue;
    const value = worth(body);
    if (value <= 0) continue;
    if (!expedition.veilOpen && (body.x > sector.veil.x0) !== (ship.x > sector.veil.x0)) continue;
    const plan = planRoute(expedition, { body }, mode);
    const station = nearestRefuel(expedition, plan.aim.x, plan.aim.y);
    const reserve = station.d * DRIVE_MODES.drift.fuelPerUnit * 1.15;
    if (plan.fuel + reserve > ledger.fuel || plan.hull > ledger.hull - 25) continue;
    const score = value / (plan.days + 0.6) - plan.hull * 2;
    if (!best || score > best.score) best = { body, plan, score, mode };
  }
  return best;
}

/** One decision tick: returns the keys to hold for this step. */
export function captainControls(expedition, captain, dt) {
  if (expedition.ending) return NO_KEYS;
  if (expedition.mode === 'surface') return roverControls(expedition);
  if (expedition.course) return NO_KEYS;
  captain.think -= dt;
  if (captain.think > 0) return NO_KEYS;
  captain.think = 0.2;
  const { ledger } = expedition;

  if (expedition.docked && (ledger.fuel < ledger.maxFuel - 5 || ledger.hull < 85)) refuelAndRepair(expedition);
  if (expedition.docked?.home && captain.goingHome) {
    fileSurvey(expedition);
    return NO_KEYS;
  }
  const picked = captain.lastPick;
  const nearPick = picked && Math.hypot(picked.x - expedition.ship.x, picked.y - expedition.ship.y) < picked.radius + 150 ? picked : null;
  const here = expedition.orbiting ?? nearPick;
  if (here && captain.scannedHere !== here.id) {
    captain.scannedHere = here.id;
    scan(expedition);
    return NO_KEYS;
  }
  if (here && here.landable && here.scanned && here.discoveryId && !here.surfaceDone && discoveryById(here.discoveryId).where === 'surface') {
    if (land(expedition)) return NO_KEYS;
  }

  const home = routeHome(expedition);
  const daysLeft = ledger.dayLimit - ledger.day;
  if (captain.goingHome || home.burn.days > daysLeft - 4) {
    captain.goingHome = true;
    const mode = home.drift.days < daysLeft - 1.5 && home.drift.reachable ? 'drift' : 'burn';
    setDriveMode(expedition, mode);
    selectTarget(expedition, { body: expedition.sector.home });
    engage(expedition);
    return NO_KEYS;
  }

  const pick = chooseTarget(expedition, captain);
  if (pick) {
    captain.lastPick = pick.body;
    setDriveMode(expedition, pick.mode);
    selectTarget(expedition, { body: pick.body });
    engage(expedition);
    return NO_KEYS;
  }
  // Nothing worth it in reach: ping the dark, then head for fuel.
  if (scan(expedition)) return NO_KEYS;
  const station = nearestRefuel(expedition, expedition.ship.x, expedition.ship.y);
  if (station && !expedition.docked && ledger.fuel < ledger.maxFuel * 0.6) {
    setDriveMode(expedition, 'drift');
    selectTarget(expedition, { body: station.body });
    if (engage(expedition)) return NO_KEYS;
  }
  if (expedition.docked && !expedition.docked.home) {
    captain.goingHome = true;
  }
  if (expedition.docked?.home) fileSurvey(expedition);
  return NO_KEYS;
}

function roverControls(expedition) {
  const { rover, surface } = expedition;
  const open = surface.sites.filter((s) => !s.done);
  // The signal first, then whatever is nearest, while the battery can still bring it home.
  const cost = (s) => Math.hypot(s.x - rover.x, s.y - rover.y) - (s.kind === 'discovery' ? 400 : 0);
  const goal = open.length && rover.battery > 30 ? open.sort((a, b) => cost(a) - cost(b))[0] : surface.lander;
  if (goal === surface.lander && atLander(rover, surface)) {
    liftOff(expedition);
    return NO_KEYS;
  }
  if (rover.battery <= 0) {
    liftOff(expedition);
    return NO_KEYS;
  }
  return steerRoverToward(rover, goal.x, goal.y);
}

/** Runs the captain for a number of seconds of game time at a fixed step. */
export function runCaptain(expedition, captain, seconds, dt = 1 / 30, stopWhen = null) {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    if (expedition.ending) break;
    const keys = captainControls(expedition, captain, dt);
    stepExpedition(expedition, dt, keys);
    expedition.events.length = 0;
    if (stopWhen && stopWhen(expedition)) break;
  }
}
