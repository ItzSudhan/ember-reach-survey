// Seeded screenshot scenes (?shot=<name>&seed=<n>): each one is built by letting the
// autopilot captain play the real game from the seed until the moment worth showing, then
// taking the next player actions a person would (pick a target, hold thrust, scan), so every
// screenshot is a true render of a real state of the game.
import { createExpedition, stepExpedition, selectTarget, scan } from './expedition.js';
import { createCaptain, runCaptain, captainControls } from './autopilot-captain.js';
import { createCamera } from './chart-camera.js';
import { discoveryById, RARITY } from './discovery-table.js';
import { planRoute } from './route-planner.js';

const DT = 1 / 30;
const IDLE = { thrust: false, retro: false, left: false, right: false };

function hold(expedition, keys, seconds) {
  for (let t = 0; t < seconds; t += DT) {
    stepExpedition(expedition, DT, keys);
    expedition.events.length = 0;
  }
}

/**
 * Plays the captain until a discovery lands: the one named `find` if given, otherwise the
 * first of at least `minRank` after `minFinds` finds.
 */
function playToDiscovery(expedition, captain, minFinds, minRank, find = null, mode = 'flight') {
  let guard = 0;
  while (!expedition.ending && guard++ < 60000) {
    const keys = captainControls(expedition, captain, DT);
    stepExpedition(expedition, DT, keys);
    expedition.events.length = 0;
    const c = expedition.callout;
    if (!c || c.t !== 0 || expedition.mode !== mode) continue;
    if (find ? c.discovery.id === find : expedition.found.length >= minFinds && RARITY[c.discovery.rarity].rank >= minRank) return true;
  }
  return false;
}

/** True when the straight line a→b passes through a star's heat (a careless captain's course). */
function lineGrazesStar(sector, a, b, target) {
  for (const s of sector.bodies) {
    if ((s.kind !== 'star' && s.kind !== 'pulsar') || s === target) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy || 1;
    // Only the stretch after the first 120 units: the ship may well start in a star's system.
    const t0 = Math.min(1, 120 / Math.sqrt(len2));
    const t = Math.max(t0, Math.min(1, ((s.x - a.x) * dx + (s.y - a.y) * dy) / len2));
    if (Math.hypot(a.x + dx * t - s.x, a.y + dy * t - s.y) < s.radius + 70) return true;
  }
  return false;
}

/** The best next target for the cover: an unscanned world in range, priced in both modes. */
function pickShowcaseTarget(expedition) {
  const { ship, sector } = expedition;
  let best = null;
  for (const b of sector.bodies) {
    if (!b.charted || b.kind === 'moon') continue;
    const d = Math.hypot(b.x - ship.x, b.y - ship.y);
    if (d < 280 || d > 900) continue;
    const lowFuel = expedition.ledger.fuel < expedition.ledger.maxFuel * 0.4;
    for (const mode of ['burn', 'drift']) {
      const plan = planRoute(expedition, { body: b }, mode);
      if (!plan.reachable) continue;
      if (lineGrazesStar(sector, ship, plan.aim, b)) continue;
      const fresh = !b.scanned && b.kind !== 'star';
      const score = -Math.abs(d - 560) + (mode === 'burn' ? 60 : 0) + (b.kind === 'gas' ? 40 : 0) + plan.hazards.length * 30
        + (fresh ? 200 : 0) + (fresh && b.discoveryId ? 120 : 0) + (b.kind === 'station' && lowFuel ? 260 : 0);
      if (!best || score > best.score) best = { b, score, mode };
    }
  }
  return best;
}

function coverScene(seed, options) {
  const expedition = createExpedition(seed);
  const captain = createCaptain();
  playToDiscovery(expedition, captain, 8, 2, options.find);
  // The captain just read a wonder; the pulse is still ringing out. Pick the next world,
  // price it, and lean on the throttle toward it.
  const pick = pickShowcaseTarget(expedition);
  if (pick) {
    expedition.driveMode = pick.mode;
    selectTarget(expedition, { body: pick.b });
  }
  const aim = expedition.plan?.[expedition.driveMode].aim;
  if (aim) expedition.ship.angle = Math.atan2(aim.y - expedition.ship.y, aim.x - expedition.ship.x) - 0.35;
  hold(expedition, { ...IDLE, thrust: true }, 0.55);
  hold(expedition, { ...IDLE, thrust: true, right: true }, 0.1);
  hold(expedition, { ...IDLE, thrust: true }, 0.15);
  // Optionally pulse again on the way out (E), and catch the wave `pulse` seconds later.
  if (options.pulse) {
    // Fly on for `coast` seconds; the scanner recharges as a player would wait for it, then fires.
    hold(expedition, { ...IDLE, thrust: true }, options.coast ?? 0);
    while (expedition.scanCooldown > 0) hold(expedition, { ...IDLE, thrust: true }, DT);
    scan(expedition);
    hold(expedition, { ...IDLE, thrust: true }, options.pulse);
  }
  const ship = expedition.ship;
  const lead = expedition.plan?.[expedition.driveMode].aim ?? { x: ship.x + 200, y: ship.y };
  const camera = createCamera(ship.x + (lead.x - ship.x) * 0.45, ship.y + (lead.y - ship.y) * 0.45 - 30, options.zoom ?? 0.6);
  return { screen: 'flight', overlay: null, expedition, camera, time: expedition.time };
}

function surfaceScene(seed, options) {
  const expedition = createExpedition(seed);
  const captain = createCaptain();
  playToDiscovery(expedition, captain, 3, 1, options.find, 'surface');
  // Roll on past the find so the site shows behind the rover, as the callout settles.
  hold(expedition, { ...IDLE, thrust: true }, 1.1);
  return { screen: 'flight', overlay: null, expedition, camera: createCamera(0, 0, 1), time: expedition.time };
}

function codexScene(seed, options) {
  const expedition = createExpedition(seed);
  const captain = createCaptain();
  const day = options.day ?? 36;
  runCaptain(expedition, captain, 900, DT, (e) => e.ledger.day > day && e.mode === 'flight');
  return { screen: 'flight', overlay: 'codex', expedition, camera: createCamera(expedition.ship.x, expedition.ship.y, 0.7), time: expedition.time };
}

function chartScene(seed, options) {
  const expedition = createExpedition(seed);
  const captain = createCaptain();
  const day = options.day ?? 30;
  runCaptain(expedition, captain, 900, DT, (e) => e.ledger.day > day && e.mode === 'flight');
  return { screen: 'flight', overlay: 'chart', expedition, camera: createCamera(expedition.ship.x, expedition.ship.y, 0.7), time: expedition.time };
}

function resultScene(seed) {
  const expedition = createExpedition(seed);
  const captain = createCaptain();
  runCaptain(expedition, captain, 900, DT);
  return { screen: 'result', overlay: null, expedition, camera: createCamera(expedition.ship.x, expedition.ship.y, 0.7), time: expedition.time };
}

function titleScene(seed) {
  const expedition = createExpedition(seed);
  const camera = createCamera(expedition.ship.x + 300, expedition.ship.y, 0.72);
  return { screen: 'title', overlay: null, expedition, camera, time: 1 };
}

const SCENES = { cover: coverScene, surface: surfaceScene, codex: codexScene, chart: chartScene, result: resultScene, title: titleScene };

/** options: find (a discovery id to stop at), zoom (cover camera), day (codex and chart). */
export function buildShotScene(name, seed, options = {}) {
  const build = SCENES[name] ?? SCENES.cover;
  return { seed, ...build(seed, options) };
}

export { scan };
