// Headless logic test: a seeded autopilot captain flies whole expeditions on several seeds.
// Checks the sector, the fuel and day accounting, discoveries and their effects, and that
// every run reaches a scored ending. Run: node tests/expedition-autopilot.test.mjs
import assert from 'node:assert/strict';
import { createExpedition, nearestFuel, plotWayHome, selectTarget, queueStop, dropLastStop, engage, scan, land, stepExpedition, applyDiscovery, wondersFound, leadsRunDown, STRANDED_GRACE, GRADES } from '../game/expedition.js';
import { buyRumour, rumourPrice, fitTank, tankPrice, jobOffer, takeJob, JOB_MIN_DISTANCE } from '../game/station-trade.js';
import { listenForEcho, rememberEcho, ECHO_SPREAD } from '../game/scanner.js';
import { driveRover, SITE_RADIUS } from '../game/rover.js';
import { createCaptain, runCaptain } from '../game/autopilot-captain.js';
import { DISCOVERIES, discoveryById, isWonder } from '../game/discovery-table.js';
import { planRoute, DRIVE_MODES, rangeFor, homeLegAfter, MAX_STOPS, reRouting } from '../game/route-planner.js';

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

// 3d. A plain world read for the first time hears an echo: a wedge that holds the nearest unread
// find, said to be strong only for a wonder; reading that world answers the echo.
{
  const e = createExpedition(11);
  const plain = e.sector.bodies.find((b) => !b.discoveryId && b.kind !== 'station' && b.kind !== 'star' && !b.home);
  const echo = listenForEcho(e, plain);
  check(echo, 'a plain world hears an echo');
  const host = e.sector.bodies.find((b) => b.id === echo.hostId);
  const truth = Math.atan2(host.y - plain.y, host.x - plain.x);
  const off = Math.abs(Math.atan2(Math.sin(truth - echo.angle), Math.cos(truth - echo.angle)));
  const d = Math.hypot(host.x - plain.x, host.y - plain.y);
  check(off < ECHO_SPREAD && d > echo.dist * 0.8 && d < echo.dist * 1.2, 'the find lies inside the echo wedge');
  check(echo.strong === ['rare', 'legendary'].includes(discoveryById(host.discoveryId).rarity), 'strong only for a wonder');
  const closer = e.sector.bodies.filter((b) => b.discoveryId && b !== plain && Math.hypot(b.x - plain.x, b.y - plain.y) < d - 1e-6);
  check(closer.length === 0, 'it points at the nearest unread find');
  e.echoes.push(echo);
  check(listenForEcho(e, plain)?.hostId !== echo.hostId, 'a second echo never points at the same find');
  // Fly a pulse over the plain world: the echo is logged, and reading the host clears it.
  const f = createExpedition(11);
  const p2 = f.sector.bodies.find((b) => b.id === plain.id);
  f.ship.x = p2.x;
  f.ship.y = p2.y + 40;
  f.ship.vx = 0;
  f.ship.vy = 0;
  f.docked = null;
  f.hold = null;
  scan(f);
  for (let t = 0; t < 1.5; t += 1 / 30) stepExpedition(f, 1 / 30, { thrust: false, retro: false, left: false, right: false });
  check(f.echoes.length === 1, `one echo per pulse (got ${f.echoes.length})`);
  check(f.log.entries.some((l) => l.text.startsWith('Echo at')), 'the echo is written in the log');
  const h2 = f.sector.bodies.find((b) => b.id === f.echoes[0].hostId);
  f.ship.x = h2.x;
  f.ship.y = h2.y + 40;
  f.hold = null; // a teleport, not a flight: let go of the world held before
  for (let t = 0; t < 1.5; t += 1 / 30) stepExpedition(f, 1 / 30, { thrust: false, retro: false, left: false, right: false });
  scan(f);
  for (let t = 0; t < 1.5; t += 1 / 30) stepExpedition(f, 1 / 30, { thrust: false, retro: false, left: false, right: false });
  check(!f.echoes.some((x) => x.hostId === h2.id), 'reading the world the echo points at answers it');
}

// 3f. Station-keeping: after arriving at an inner planet the LARK rides beside it for days,
// hands off, instead of falling into the star; a touch of thrust lets go.
{
  const e = createExpedition(37);
  const star = e.sector.bodies.find((b) => b.kind === 'star' && Math.hypot(b.x - e.ship.x, b.y - e.ship.y) < 900 && e.sector.bodies.some((p) => p.orbit?.parent === b.id && p.orbit.r < 130));
  const inner = e.sector.bodies.find((p) => p.orbit?.parent === star.id && p.orbit.r < 130);
  selectTarget(e, { body: inner });
  engage(e);
  const idle = { thrust: false, retro: false, left: false, right: false };
  let guard = 0;
  while (e.course && guard++ < 20000) stepExpedition(e, 1 / 30, idle);
  check(e.hold?.bodyId === inner.id, 'arriving at a world holds station on it');
  const hull = e.ledger.hull;
  for (let t = 0; t < 9; t += 1 / 30) stepExpedition(e, 1 / 30, idle);
  check(Math.hypot(e.ship.x - inner.x, e.ship.y - inner.y) < inner.radius + 70, 'three days on, still beside the world');
  check(e.ledger.hull === hull, 'and no hull lost to the star');
  stepExpedition(e, 1 / 30, { ...idle, thrust: true });
  check(e.hold === null, 'thrust lets go of the hold');
  // A course to a star stops outside its heat and holds there.
  const s = createExpedition(37);
  const sun = s.sector.bodies.find((b) => b.kind === 'star' && Math.hypot(b.x - s.ship.x, b.y - s.ship.y) > 300 && Math.hypot(b.x - s.ship.x, b.y - s.ship.y) < 1500);
  selectTarget(s, { body: sun });
  engage(s);
  guard = 0;
  while (s.course && guard++ < 20000) stepExpedition(s, 1 / 30, idle);
  const hullAtStar = s.ledger.hull;
  for (let t = 0; t < 9; t += 1 / 30) stepExpedition(s, 1 / 30, idle);
  check(s.ledger.hull === hullAtStar && Math.hypot(s.ship.x - sun.x, s.ship.y - sun.y) > sun.radius + 34, 'parked off a star, the LARK keeps out of its heat');
}

// 3e. A docked LARK can buy a rumour: an echo toward the nearest unread wonder, dearer each time.
{
  const e = createExpedition(12);
  e.ledger.credits = 200;
  check(e.docked?.home, 'starts docked at home');
  check(rumourPrice(e) === 50, 'first rumour costs 50');
  check(buyRumour(e), 'a rumour is bought');
  const r = e.echoes[0];
  const host = e.sector.bodies.find((b) => b.id === r.hostId);
  const wonders = e.sector.bodies.filter((b) => b.discoveryId && ['rare', 'legendary'].includes(discoveryById(b.discoveryId).rarity));
  const home = e.docked;
  const nearest = wonders.sort((a, b) => Math.hypot(a.x - home.x, a.y - home.y) - Math.hypot(b.x - home.x, b.y - home.y))[0];
  check(r.rumour && r.strong && host === nearest, 'it points at the nearest wonder');
  check(e.ledger.credits === 150 && rumourPrice(e) === 80, 'credits paid, and the next costs more');
  check(buyRumour(e) && e.echoes[1].hostId !== r.hostId, 'a second rumour names another wonder');
  e.ledger.credits = 10;
  check(!buyRumour(e) && e.echoes.length === 2, 'no rumour without the credits');
  e.docked = null;
  e.ledger.credits = 500;
  check(!buyRumour(e), 'rumours are sold only at a station');
  // A bigger tank: credits for range, dearer each fitting, four at most.
  const t = createExpedition(12);
  t.ledger.credits = 2000;
  const range = rangeFor(t.ledger, 'drift');
  check(tankPrice(t) === 150 && fitTank(t), 'a tank is fitted at home for 150');
  check(t.ledger.maxFuel === 120 && t.ledger.fuel === 120 && rangeFor(t.ledger, 'drift') > range, 'it comes full and widens the range ring');
  check(t.ledger.credits === 1850 && tankPrice(t) === 225, 'paid, and the next costs more');
  for (let i = 0; i < 5; i++) fitTank(t);
  check(t.tankFits === 4 && tankPrice(t) === null && t.ledger.maxFuel === 180, 'four fittings at most');
}

// 3g. Dry tanks: the rescue beacon waits STRANDED_GRACE seconds (and for any pulse still out),
// so a last scan that deep-reads a comet can still refill the LARK.
{
  const idle = { thrust: false, retro: false, left: false, right: false };
  const adrift = (seed, at) => {
    const e = createExpedition(seed);
    Object.assign(e.ship, { x: at.x, y: at.y, vx: 0, vy: 0 });
    e.docked = null;
    e.hold = null;
    e.ledger.fuel = 0;
    return e;
  };
  // The emptiest point of the chart, far from every star's pull.
  const stars = createExpedition(9).sector.bodies.filter((b) => b.kind === 'star' || b.kind === 'pulsar');
  let empty = null;
  for (let x = 200; x < 5000; x += 100) {
    for (let y = 200; y < 3000; y += 100) {
      const gap = Math.min(...stars.map((s) => Math.hypot(s.x - x, s.y - y)));
      if (!empty || gap > empty.gap) empty = { x, y, gap };
    }
  }
  const lost = adrift(9, empty);
  for (let t = 0; t < 5; t += 1 / 30) stepExpedition(lost, 1 / 30, idle);
  check(!lost.ending && lost.strandedClock > 4, 'five seconds dry: the beacon is not lit yet');
  for (let t = 0; t < 4; t += 1 / 30) stepExpedition(lost, 1 / 30, idle);
  check(lost.ending?.reason === 'stranded', `past ${STRANDED_GRACE}s dry: stranded`);
  const comet = createExpedition(9).sector.bodies.find((b) => b.discoveryId === 'comet-ice');
  const saved = adrift(9, { x: comet.x + 60, y: comet.y });
  for (let t = 0; t < 6; t += 1 / 30) stepExpedition(saved, 1 / 30, idle);
  check(scan(saved), 'a dry ship can still scan');
  for (let t = 0; t < 2; t += 1 / 30) stepExpedition(saved, 1 / 30, idle);
  check(!saved.ending && saved.ledger.fuel >= 29 && saved.strandedClock === 0, 'a last scan reads the comet and the tank refills');
}

// 3h. A voyage: shift-clicked stops chain into legs, each priced from where the last one ends,
// and on arrival the next stop is plotted, ready for SPACE.
{
  const idle = { thrust: false, retro: false, left: false, right: false };
  const e = createExpedition(12);
  const home = e.sector.home;
  const near = e.sector.bodies
    .filter((b) => b.kind !== 'star' && b.kind !== 'pulsar' && b.kind !== 'station')
    .sort((a, b) => Math.hypot(a.x - home.x, a.y - home.y) - Math.hypot(b.x - home.x, b.y - home.y))
    .slice(0, 3);
  check(queueStop(e, { body: near[0] }) && e.target?.body === near[0] && e.stops.length === 0, 'a first shift-click just plots');
  queueStop(e, { body: near[1] });
  queueStop(e, { body: near[2] });
  const v = e.voyage.burn;
  check(v.legs.length === 3 && e.stops.length === 2, 'three legs priced');
  const gap = Math.hypot(v.legs[1].aim.x - v.legs[0].aim.x, v.legs[1].aim.y - v.legs[0].aim.y);
  check(Math.abs(v.legs[1].distance - gap) < 1e-6, 'the second leg starts where the first ends');
  check(Math.abs(v.fuel - v.legs.reduce((s, l) => s + l.fuel, 0)) < 1e-9 && Math.abs(v.fuelLeft - (e.ledger.fuel - v.fuel)) < 1e-9, 'totals and the tank left add up');
  check(Math.abs(v.legs[2].arriveDay - v.endDay) < 1e-9 && v.endDay > v.legs[0].arriveDay, 'days run on leg to leg');
  engage(e);
  let guard = 0;
  while (e.course && guard++ < 20000) stepExpedition(e, 1 / 30, idle);
  check(e.target?.body === near[1] && e.stops.length === 1 && e.plan, 'arriving plots the next stop');
  check(e.log.entries.some((l) => l.text.startsWith('Next stop:')), 'and the log says so');
  engage(e);
  guard = 0;
  while (e.course && guard++ < 20000) stepExpedition(e, 1 / 30, idle);
  stepExpedition(e, 1 / 30, idle);
  check(e.target?.body === near[2] && e.stops.length === 0 && e.voyage === null, 'the last stop is a plain course');
  check(!queueStop(e, { body: near[2] }), 'the same world twice in a row is refused');
  for (let i = 0; i < MAX_STOPS + 2; i++) queueStop(e, { body: near[i % 3] });
  check(e.stops.length === MAX_STOPS, `a voyage holds at most ${MAX_STOPS} more stops`);
  const longer = e.voyage.burn.fuel;
  check(dropLastStop(e) && e.stops.length === MAX_STOPS - 1 && e.voyage.burn.legs.length === MAX_STOPS && e.voyage.burn.fuel < longer, 'BACKSPACE takes back the last stop and re-prices the rest');
  while (dropLastStop(e));
  check(e.stops.length === 0 && e.voyage === null && e.target?.body === near[2] && !dropLastStop(e), 'with no stops left the plotted course stays');
  selectTarget(e, { body: near[0] });
  check(e.stops.length === 0 && e.voyage === null, 'a plain click drops the voyage');
}

// 3i. A new pick made under way is priced from where the LARK is; the course flown keeps its own
// end until SPACE re-routes, and arriving there leaves the new pick plotted.
{
  const idle = { thrust: false, retro: false, left: false, right: false };
  const e = createExpedition(12);
  const home = e.sector.home;
  const near = e.sector.bodies
    .filter((b) => b.kind !== 'star' && b.kind !== 'pulsar' && b.kind !== 'station')
    .sort((a, b) => Math.hypot(a.x - home.x, a.y - home.y) - Math.hypot(b.x - home.x, b.y - home.y))
    .slice(0, 3);
  selectTarget(e, { body: near[0] });
  engage(e);
  for (let i = 0; i < 10; i++) stepExpedition(e, 1 / 30, idle);
  check(e.course && !reRouting(e), 'under way to the first pick');
  selectTarget(e, { body: near[1] });
  check(reRouting(e) && e.plan.burn.target.body === near[1] && e.course.plan.target.body === near[0], 'a pick made under way is a re-route, the course unchanged');
  let guard = 0;
  while (e.course && guard++ < 20000) stepExpedition(e, 1 / 30, idle);
  check(e.log.entries.some((l) => l.text === `Arrived at ${near[0].name}.`), 'arriving names the world the course went to');
  check(e.target?.body === near[1] && e.plan && e.hold?.bodyId === near[0].id, 'holding off it, with the new pick still plotted');
  engage(e);
  for (let i = 0; i < 10; i++) stepExpedition(e, 1 / 30, idle);
  selectTarget(e, { body: near[2] });
  engage(e);
  check(e.course.plan.target.body === near[2] && !reRouting(e), 'SPACE re-routes to the new pick');
}

// 3j. With home out of reach, the ledger names the trade station the tank can still reach on the
// least fuel, or none when the tank is too low for any.
{
  const e = createExpedition(12);
  const stations = e.sector.bodies.filter((b) => b.kind === 'station' && !b.home);
  const pick = nearestFuel(e);
  const cheapest = Math.min(...stations.map((s) => planRoute(e, { body: s }, 'drift').fuel));
  check(pick && !pick.station.home && Math.abs(pick.plan.fuel - cheapest) < 1e-9, 'the cheapest station to reach by DRIFT is named');
  e.docked = null;
  check(plotWayHome(e) === e.sector.home && e.target.body === e.sector.home, 'G plots home while the tank can make it');
  const far = e.sector.bodies.filter((b) => b.kind !== 'star' && b.kind !== 'pulsar' && b.kind !== 'station').sort((a, b) => b.x - a.x)[0];
  Object.assign(e.ship, { x: far.x + 60, y: far.y, vx: 0, vy: 0 });
  e.ledger.fuel = Math.min(planRoute(e, { body: e.sector.home }, 'drift').fuel - 1, planRoute(e, { body: pick.station }, 'drift').fuel + 400);
  const refuel = nearestFuel(e);
  check(refuel && plotWayHome(e) === refuel.station && e.log.entries.at(-1).text.includes('refuel first'), 'and the nearest station first when it cannot');
  e.ledger.fuel = 1;
  check(nearestFuel(e) === null, 'and none when the tank cannot reach any');
}

// 3k. A station's survey job names the nearest unread star a fair way out; taking it (J) and then
// reading that star with a scan pays the job once.
{
  const idle = { thrust: false, retro: false, left: false, right: false };
  const e = createExpedition(12);
  const offer = jobOffer(e);
  const star = offer && e.sector.bodies.find((b) => b.id === offer.starId);
  check(star && !star.scanned && Math.hypot(star.x - e.docked.x, star.y - e.docked.y) >= JOB_MIN_DISTANCE && offer.pay > 0, 'home posts a job for an unread star a fair way out');
  check(takeJob(e) && e.job?.starId === star.id && jobOffer(e) === null && !takeJob(e), 'J takes it, one job at a time');
  e.docked = null;
  Object.assign(e.ship, { x: star.x + star.radius + 70, y: star.y, vx: 0, vy: 0 });
  const before = e.ledger.credits;
  scan(e);
  for (let i = 0; i < 90 && e.job; i++) stepExpedition(e, 1 / 30, idle);
  check(e.job === null && star.scanned && e.log.entries.some((l) => l.text.startsWith('Job done')), 'reading the star settles the job');
  check(e.ledger.credits >= before + offer.pay && e.jobsDone === 1, `and pays its ${offer.pay}₡, counted for the results`);
}

// 3l. A rare find's data hold a lead: an echo, from any distance, toward the nearest wonder still
// unread. A second lead points at a different wonder; with none left, there is no lead.
{
  const e = createExpedition(12);
  const from = e.sector.bodies.find((b) => b.kind === 'ice');
  const wonderHost = (id) => {
    const b = e.sector.bodies.find((x) => x.id === id);
    return b && !b.scanned && isWonder(discoveryById(b.discoveryId));
  };
  applyDiscovery(e, from, discoveryById('auroral-crown'), from.x, from.y);
  const lead = e.echoes.at(-1);
  check(lead?.lead && lead.fromId === from.id && wonderHost(lead.hostId), 'a rare find gives a lead to an unread wonder');
  check(e.log.entries.some((l) => l.text.startsWith('Its data point to another wonder')), 'and the log says which way');
  check(e.found.at(-1).gain.lead?.bearing === lead.bearing && e.found.at(-1).gain.lead.dist > 0, 'the find keeps its lead for the readout');
  applyDiscovery(e, from, discoveryById('glow-ocean'), from.x, from.y);
  const second = e.echoes.at(-1);
  check(second?.lead && second !== lead && second.hostId !== lead.hostId && wonderHost(second.hostId), 'a second lead points at another wonder');
  const tally = leadsRunDown(e);
  const host = e.sector.bodies.find((b) => b.id === second.hostId);
  applyDiscovery(e, host, discoveryById(host.discoveryId), host.x, host.y);
  check(tally.given === 2 && leadsRunDown(e).followed === tally.followed + 1, 'finding the wonder a lead pointed at runs it down');
  for (const b of e.sector.bodies) if (b.discoveryId && isWonder(discoveryById(b.discoveryId))) b.scanned = true;
  const count = e.echoes.length;
  applyDiscovery(e, from, discoveryById('ember-rogue'), from.x, from.y);
  check(e.echoes.length === count, 'with every wonder read there is no lead');
}

// 3o. When the only unread wonder is already heard, a find's lead takes over that echo.
{
  const e = createExpedition(14);
  const wonders = e.sector.bodies.filter((b) => b.discoveryId && isWonder(discoveryById(b.discoveryId)));
  const last = wonders[wonders.length - 1];
  for (const b of wonders) if (b !== last) b.scanned = true;
  const from = e.sector.bodies.find((b) => b.kind === 'ice' && b !== last);
  const heard = listenForEcho(e, e.sector.home, null, { reach: Infinity, wondersOnly: true });
  rememberEcho(e, heard);
  const count = e.echoes.length;
  applyDiscovery(e, from, discoveryById('auroral-crown'), from.x, from.y);
  check(heard.hostId === last.id && e.echoes.length === count && heard.lead, 'the heard echo becomes the lead');
  check(e.found.at(-1).gain.lead?.hostId === last.id && e.log.entries.some((l) => l.text.startsWith('Its data agree with an echo already heard: a wonder')), 'with a bearing from the find');
}

// 3p. Landing on a world already read turns the readout back to it, with its surface signal.
{
  const e = createExpedition(37);
  const world = e.sector.bodies.find((b) => b.landable && b.discoveryId && discoveryById(b.discoveryId).where === 'surface');
  world.scanned = true;
  e.docked = null;
  e.orbiting = world;
  e.readout = { title: 'elsewhere', bodyId: e.sector.home.id, t: 5 };
  check(land(e) && e.mode === 'surface' && e.readout.bodyId === world.id && e.readout.signal && e.readout.t === 0, 'landing shows the world underfoot');
}

// 3q. A find's callout says what it changes for the next move: the Veil, the range ring.
{
  const e = createExpedition(37);
  const from = e.sector.bodies.find((b) => b.kind === 'ice');
  applyDiscovery(e, from, discoveryById('veil-lens'), from.x, from.y);
  check(e.callout.next === 'THE VEIL PARTS: THE OUTER REACH IS OPEN', 'the Veil Lens says the Outer Reach is open');
  e.ledger.fuel = 20;
  applyDiscovery(e, from, discoveryById('sleeping-engine'), from.x, from.y);
  const engine = e.calloutQueue.at(-1);
  check(/^BURN RANGE \d+ → \d+$/.test(engine.next) && engine.after.burn > engine.before.burn, `a tank find grows the range ring (${engine.next})`);
}

// 3r. The rover drives up to the rover card's corner but never under it, and every site stays in reach.
{
  const e = createExpedition(37);
  const world = e.sector.bodies.find((b) => b.landable);
  world.scanned = true;
  e.docked = null;
  e.orbiting = world;
  land(e);
  const rover = e.rover;
  rover.x = 400;
  rover.y = 200;
  rover.angle = Math.PI; // due west, into the card
  for (let i = 0; i < 120; i++) driveRover(rover, e.surface, { thrust: true }, 1 / 60);
  check(rover.x >= 350 && rover.y === 200, `the rover stops at the card's edge (x ${rover.x.toFixed(0)})`);
  check(e.surface.sites.every((s) => s.x >= 350 - SITE_RADIUS + 1 || (s.y > 335 && s.y < 610)), 'every site is reachable outside the corners');
}

// 3s. Docked at a station inside an ion storm, the station's shields keep the hull whole.
{
  const e = createExpedition(37);
  const storm = e.sector.hazards.find((h) => h.kind === 'storm');
  const station = e.sector.bodies.find((b) => b.kind === 'station' && !b.home);
  station.x = storm.x;
  station.y = storm.y;
  e.ship.x = storm.x;
  e.ship.y = storm.y;
  e.docked = station;
  const hull = e.ledger.hull;
  for (let t = 0; t < 3; t += 1 / 30) stepExpedition(e, 1 / 30, { thrust: false, retro: false, left: false, right: false });
  check(e.docked === station && e.ledger.hull === hull, `docked in a storm, no hull lost (${hull} → ${e.ledger.hull.toFixed(1)})`);
}

// 3t. Landing on a world never scanned, the readout still names the world underfoot, without
// marking it read.
{
  const e = createExpedition(12);
  const world = e.sector.bodies.find((b) => b.landable && !b.scanned);
  e.docked = null;
  e.ship.x = world.x;
  e.ship.y = world.y;
  e.orbiting = world;
  check(land(e) && e.readout?.bodyId === world.id && e.readout.title === world.name && !world.scanned, `landing on unread ${world.name} puts it on the readout`);
}

// 3n. With the tanks dry no course engages, and pressing SPACE again does not repeat the warning.
{
  const e = createExpedition(12);
  e.docked = null;
  e.ledger.fuel = 0;
  selectTarget(e, { x: e.ship.x + 300, y: e.ship.y });
  const before = e.log.entries.length;
  check(!engage(e) && !engage(e) && !e.course, 'a dry tank flies no course');
  check(e.log.entries.length === before + 1 && e.log.entries.at(-1).text.startsWith('Tanks dry'), 'and says so once');
}

// 3m. A course plotted from an echo's edge chevron is a point that carries the echo's name.
{
  const e = createExpedition(12);
  selectTarget(e, { x: e.ship.x + 300, y: e.ship.y + 40, name: 'Rumoured wonder' });
  check(engage(e) && e.log.entries.at(-1).text.startsWith('Course for the rumoured wonder:'), 'the log names what the course chases');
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
  const { next, grade, score } = exp.ending;
  check(grade === 'S' ? next === null : next.short > 0 && next.short === GRADES.find((g) => g.grade === next.grade).min - score, `seed ${seed}: the next grade is ${next?.short} points off`);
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
