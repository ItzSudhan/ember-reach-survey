// Headless logic test: a seeded autopilot captain flies whole expeditions on several seeds.
// Checks the sector, the fuel and day accounting, discoveries and their effects, and that
// every run reaches a scored ending. Run: node tests/expedition-autopilot.test.mjs
import assert from 'node:assert/strict';
import { createExpedition, selectTarget, engage, stepExpedition, applyDiscovery, wondersFound } from '../game/expedition.js';
import { createCaptain, runCaptain } from '../game/autopilot-captain.js';
import { DISCOVERIES, discoveryById } from '../game/discovery-table.js';
import { planRoute, DRIVE_MODES, rangeFor, homeLegAfter } from '../game/route-planner.js';

let checks = 0;
const check = (cond, msg) => {
  assert.ok(cond, msg);
  checks++;
};

// 1. Every discovery has exactly one host in the sector, for several seeds.
for (const seed of [1, 2, 3, 7, 42, 'reach']) {
  const exp = createExpedition(seed);
  for (const d of DISCOVERIES) {
    const hosts = exp.sector.bodies.filter((b) => b.discoveryId === d.id);
    check(hosts.length === 1, `seed ${seed}: ${d.id} has ${hosts.length} hosts`);
    if (d.tier === 3) check(hosts[0].x > exp.sector.veil.x1, `seed ${seed}: legendary ${d.id} lies beyond the Veil`);
  }
}

// 2. The route price is the price paid: fly a priced course and compare the ledger.
{
  const exp = createExpedition(5);
  const target = exp.sector.bodies.find((b) => b.kind === 'station' && !b.home);
  exp.ledger.fuel = 100;
  for (const mode of ['burn', 'drift']) {
    const e = createExpedition(5);
    const t = e.sector.bodies.find((b) => b.id === target.id);
    e.driveMode = mode;
    selectTarget(e, { body: t });
    const plan = e.plan[mode];
    const fuelBefore = e.ledger.fuel;
    const dayBefore = e.ledger.day;
    check(plan.fuel > 0 && plan.days > 0, `${mode}: route has a price`);
    engage(e);
    let guard = 0;
    while (e.course && guard++ < 10000) stepExpedition(e, 1 / 60, { thrust: false, retro: false, left: false, right: false });
    const paid = fuelBefore - e.ledger.fuel;
    const took = e.ledger.day - dayBefore;
    if (plan.reachable) {
      check(Math.abs(paid - plan.fuel) < 1.0, `${mode}: paid ${paid.toFixed(2)} fuel vs priced ${plan.fuel.toFixed(2)}`);
      check(Math.abs(took - plan.days) < 0.25, `${mode}: took ${took.toFixed(2)} days vs priced ${plan.days.toFixed(2)}`);
    }
  }
  const e = createExpedition(5);
  const burn = planRoute(e, { body: e.sector.bodies.find((b) => b.id === target.id) }, 'burn');
  const drift = planRoute(e, { body: e.sector.bodies.find((b) => b.id === target.id) }, 'drift');
  check(burn.fuel > drift.fuel * 2 && burn.days < drift.days, 'BURN costs more fuel and fewer days than DRIFT');
  check(Math.abs(rangeFor(e.ledger, 'burn') - e.ledger.fuel / DRIVE_MODES.burn.fuelPerUnit) < 1e-6, 'range ring matches the fuel left');
}

// 3. Discoveries change the next move: a fuel cache widens the range, the Veil Lens opens the Veil.
{
  const e = createExpedition(9);
  e.ledger.fuel = 40;
  const before = rangeFor(e.ledger, 'burn');
  const comet = e.sector.bodies.find((b) => b.discoveryId === 'comet-ice');
  applyDiscovery(e, comet, discoveryById('comet-ice'), comet.x, comet.y);
  check(rangeFor(e.ledger, 'burn') > before + 400, 'comet ice extends the burn range ring');
  check(!e.veilOpen, 'Veil starts closed');
  const spindle = e.sector.bodies.find((b) => b.discoveryId === 'veil-lens');
  applyDiscovery(e, spindle, discoveryById('veil-lens'), spindle.x, spindle.y);
  check(e.veilOpen, 'Veil Lens opens the Veil');
  const hiddenBefore = e.sector.bodies.filter((b) => !b.charted).length;
  const buoy = e.sector.bodies.find((b) => b.discoveryId === 'survey-buoy');
  applyDiscovery(e, buoy, discoveryById('survey-buoy'), buoy.x, buoy.y);
  check(e.sector.bodies.filter((b) => !b.charted).length === hiddenBefore - 5, 'survey buoy charts 5 hidden bodies');
  check(e.log.entries.some((l) => l.text.includes('Veil Lens Relic')), 'finds are written in the log');
  // Each find keeps what it actually gave, for the results screen's turning points.
  const gains = Object.fromEntries(e.found.map((f) => [f.id, f.gain]));
  check(gains['comet-ice'].fuel === 30, 'comet ice records +30 fuel');
  check(gains['veil-lens'].veil === true, 'the lens records the Veil opening');
  check(gains['survey-buoy'].reveal === 5, 'the buoy records 5 bodies charted');
  const full = createExpedition(9);
  const comet2 = full.sector.bodies.find((b) => b.discoveryId === 'comet-ice');
  applyDiscovery(full, comet2, discoveryById('comet-ice'), comet2.x, comet2.y);
  check(full.found[0].gain.fuel === 0, 'a full tank records no fuel gained');
}

// 3b. The callout carries the range before and after the find (the chart draws both rings), and
// finds that land together queue up instead of wiping each other out.
{
  const e = createExpedition(9);
  e.ledger.fuel = 20;
  const lane = e.sector.bodies.find((b) => b.discoveryId === 'skimming-lane');
  const glass = e.sector.bodies.find((b) => b.discoveryId === 'glass-rain');
  applyDiscovery(e, lane, discoveryById('skimming-lane'), lane.x, lane.y);
  const c = e.callout;
  check(Math.abs(c.before.burn - 20 / DRIVE_MODES.burn.fuelPerUnit) < 1e-6, 'callout remembers the burn range before the find');
  check(Math.abs(c.after.burn - c.before.burn - 40 / DRIVE_MODES.burn.fuelPerUnit) < 1e-6, 'and the range the +40 fuel gave');
  applyDiscovery(e, glass, discoveryById('glass-rain'), glass.x, glass.y);
  check(e.callout.discovery.id === 'skimming-lane' && e.calloutQueue.length === 1, 'a second find waits behind the first');
  for (let t = 0; t < 2.6; t += 1 / 30) stepExpedition(e, 1 / 30, { thrust: false, retro: false, left: false, right: false });
  check(e.callout?.discovery.id === 'glass-rain' && e.calloutQueue.length === 0, 'then takes the stage');
}

// 3c. The planner prices the leg home from the end of a course against the tank left there.
{
  const e = createExpedition(4);
  const far = e.sector.bodies.filter((b) => b.kind !== 'star' && b.kind !== 'pulsar').sort((a, b) => b.x - a.x)[0];
  const plan = planRoute(e, { body: far }, 'drift');
  const leg = homeLegAfter(e, plan);
  const home = e.sector.home;
  check(Math.abs(leg.fuel - Math.hypot(plan.aim.x - home.x, plan.aim.y - home.y) * DRIVE_MODES.drift.fuelPerUnit) < 1e-6, 'home leg priced by DRIFT from the course end');
  check(Math.abs(leg.left - (e.ledger.fuel - plan.fuel)) < 1e-6, 'against the fuel left on arrival');
  check(leg.enough === leg.left >= leg.fuel, 'and says whether it is enough');
}

// 4. The seeded captain plays whole expeditions to a scored ending.
const results = [];
for (const seed of [1, 2, 3, 4, 5, 6]) {
  const exp = createExpedition(seed);
  const captain = createCaptain();
  runCaptain(exp, captain, 60 * 6);
  check(exp.ending, `seed ${seed}: expedition ended`);
  const L = exp.ledger;
  check(L.fuel >= 0 && L.fuel <= L.maxFuel + 1e-9, `seed ${seed}: fuel stays within the tank`);
  check(L.hull >= 0 && L.hull <= L.maxHull, `seed ${seed}: hull within bounds`);
  check(exp.found.length >= 4, `seed ${seed}: found ${exp.found.length} discoveries`);
  check(exp.track.length > 20, `seed ${seed}: route recorded`);
  check(exp.ending.score === exp.ending.lines.reduce((s, l) => s + l.value, 0), `seed ${seed}: score adds up`);
  check(new Set(exp.found.map((f) => f.id)).size === exp.found.length, `seed ${seed}: no discovery counted twice`);
  results.push(`seed ${seed}: ${exp.ending.reason.padEnd(8)} day ${L.day.toFixed(1).padStart(4)}  finds ${String(exp.found.length).padStart(2)}/24  wonders ${wondersFound(exp)}  fuel burned ${Math.round(L.fuelBurned)}  hull lost ${Math.round(L.hullLost)}  score ${exp.ending.score} (${exp.ending.grade})`);
}

// 5. Same seed, same expedition.
{
  const a = createExpedition(11);
  const b = createExpedition(11);
  runCaptain(a, createCaptain(), 90);
  runCaptain(b, createCaptain(), 90);
  check(JSON.stringify(a.ledger) === JSON.stringify(b.ledger) && a.found.length === b.found.length, 'deterministic for a seed');
}

console.log(results.join('\n'));
console.log(`ok: ${checks} checks passed`);
