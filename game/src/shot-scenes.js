// Seeded screenshot scenes (?shot=<name>&seed=<n>): each one is built by letting the
// autopilot captain play the real game from the seed until the moment worth showing, then
// taking the next player actions a person would (pick a target, hold thrust, scan), so every
// screenshot is a true render of a real state of the game.
import { createExpedition, stepExpedition, selectTarget, scan } from './expedition.js';
import { createCaptain, runCaptain, captainControls } from './autopilot-captain.js';
import { createCamera } from './star-chart.js';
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

/** Plays the captain until a discovery of at least `minRank` lands after `minFinds` finds. */
function playToDiscovery(expedition, captain, minFinds, minRank, flightOnly = true) {
  let guard = 0;
  while (!expedition.ending && guard++ < 40000) {
    const keys = captainControls(expedition, captain, DT);
    stepExpedition(expedition, DT, keys);
    expedition.events.length = 0;
    const c = expedition.callout;
    if (c && c.t === 0 && expedition.found.length >= minFinds && RARITY[c.discovery.rarity].rank >= minRank && (!flightOnly || expedition.mode === 'flight')) return true;
  }
  return false;
}

/** The best next target for the cover: an unscanned world in range, priced in both modes. */
function pickShowcaseTarget(expedition) {
  const { ship, sector } = expedition;
  let best = null;
  for (const b of sector.bodies) {
    if (!b.charted || (b.scanned && b.kind !== 'station') || b.kind === 'moon') continue;
    const d = Math.hypot(b.x - ship.x, b.y - ship.y);
    if (d < 280 || d > 900) continue;
    for (const mode of ['burn', 'drift']) {
      const plan = planRoute(expedition, { body: b }, mode);
      if (!plan.reachable) continue;
      const score = -Math.abs(d - 560) + (mode === 'burn' ? 60 : 0) + (b.kind === 'gas' ? 40 : 0) + plan.hazards.length * 30 + (b.discoveryId ? 120 : 0);
      if (!best || score > best.score) best = { b, score, mode };
    }
  }
  return best;
}

function coverScene(seed) {
  const expedition = createExpedition(seed);
  const captain = createCaptain();
  playToDiscovery(expedition, captain, 8, 2);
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
  const ship = expedition.ship;
  const lead = expedition.plan?.[expedition.driveMode].aim ?? { x: ship.x + 200, y: ship.y };
  const camera = createCamera(ship.x + (lead.x - ship.x) * 0.45, ship.y + (lead.y - ship.y) * 0.45 - 30, 0.64);
  return { screen: 'flight', overlay: null, expedition, camera, time: expedition.time };
}

function surfaceScene(seed) {
  const expedition = createExpedition(seed);
  const captain = createCaptain();
  let guard = 0;
  while (!expedition.ending && guard++ < 40000) {
    const keys = captainControls(expedition, captain, DT);
    stepExpedition(expedition, DT, keys);
    expedition.events.length = 0;
    const s = expedition.surface;
    if (s && expedition.found.length >= 3 && s.sites.some((x) => x.kind === 'discovery') && RARITY[discoveryById(s.sites.find((x) => x.kind === 'discovery').discoveryId).rarity].rank >= 1) {
      const site = s.sites.find((x) => x.kind === 'discovery');
      if (site.done && expedition.callout) break;
    }
  }
  hold(expedition, IDLE, 0.4);
  return { screen: 'flight', overlay: null, expedition, camera: createCamera(0, 0, 1), time: expedition.time };
}

function codexScene(seed) {
  const expedition = createExpedition(seed);
  const captain = createCaptain();
  runCaptain(expedition, captain, 600, DT, (e) => e.ledger.day > 36 && e.mode === 'flight');
  return { screen: 'flight', overlay: 'codex', expedition, camera: createCamera(expedition.ship.x, expedition.ship.y, 0.7), time: expedition.time };
}

function chartScene(seed) {
  const expedition = createExpedition(seed);
  const captain = createCaptain();
  runCaptain(expedition, captain, 600, DT, (e) => e.ledger.day > 30 && e.mode === 'flight');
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

export function buildShotScene(name, seed) {
  const build = SCENES[name] ?? SCENES.cover;
  return { seed, ...build(seed) };
}

export { scan };
