// Planet surfaces: when the LARK lands, the world below becomes a seeded patch of ground,
// with its own colours, craters, ridges and boulders, a lander pad and three rover sites:
// the world's surface discovery (if it has one) and two lesser finds (ice, ore or wreckage).
import { createRng, createValueNoise } from './seeded-random.js';

export const SURFACE_W = 1280;
export const SURFACE_H = 800;

const SITE_KINDS = [
  { kind: 'ice', label: 'ICE SEAM', reward: { fuel: 14 }, text: 'Ice seam cracked: +14 fuel' },
  { kind: 'ore', label: 'ORE OUTCROP', reward: { credits: 35 }, text: 'Ore samples bagged: +35 credits' },
  { kind: 'wreck', label: 'PROBE WRECK', reward: { hull: 10 }, text: 'Old probe stripped: +10 hull' },
];

/** Builds the ground, the obstacles and the rover sites of one landing. */
export function generateSurface(body, seed) {
  const rng = createRng(`surface:${seed}:${body.id}`);
  const noiseSeed = rng.int(1, 1e9);
  const look = body.look;
  const craters = [];
  for (let i = 0; i < 16; i++) craters.push({ x: rng.range(40, SURFACE_W - 40), y: rng.range(120, SURFACE_H - 60), r: rng.range(18, 70) });
  const rocks = [];
  for (let i = 0; i < 70; i++) rocks.push({ x: rng.range(10, SURFACE_W - 10), y: rng.range(100, SURFACE_H - 10), r: rng.range(2, 7), a: rng.range(0, 6.28) });
  const lander = { x: SURFACE_W * 0.5, y: SURFACE_H * 0.56 };
  const sites = [];
  const spots = rng.shuffle([
    { x: 420, y: 300 }, { x: 860, y: 290 }, { x: 410, y: 600 }, { x: 870, y: 610 }, { x: 640, y: 680 }, { x: 400, y: 450 }, { x: 880, y: 450 },
  ]);
  let spot = 0;
  const jitter = (p) => ({ x: p.x + rng.range(-40, 40), y: p.y + rng.range(-25, 25) });
  if (body.discoveryId && !body.surfaceDone) {
    sites.push({ ...jitter(spots[spot++]), kind: 'discovery', label: 'SIGNAL', discoveryId: body.discoveryId, done: false });
  }
  const extras = rng.shuffle(SITE_KINDS).slice(0, body.discoveryId ? 2 : 3);
  for (const extra of extras) sites.push({ ...jitter(spots[spot++]), kind: extra.kind, label: extra.label, reward: extra.reward, text: extra.text, done: false });
  // Keep craters off the sites and the lander pad. A sea world keeps none: its water has long
  // since filled and smoothed them (they are still rolled, so the seed's sequence is the same).
  const clear = [lander, ...sites];
  const keptCraters = body.kind === 'ocean' ? [] : craters.filter((c) => clear.every((p) => Math.hypot(p.x - c.x, p.y - c.y) > c.r + 40));
  return {
    bodyId: body.id,
    name: body.name,
    kind: body.kind,
    look,
    noiseSeed,
    noise: createValueNoise(noiseSeed),
    craters: keptCraters,
    rocks,
    lander,
    sites,
    ridgeAngle: rng.range(-0.6, 0.6),
    sky: body.kind === 'ocean' ? 'sea' : 'dust',
  };
}

/** Height of the ground at a point, 0..1, from craters and fractal noise. */
export function groundHeight(surface, x, y) {
  let h = surface.noise.fractal(x / 260, y / 260, 4);
  for (const c of surface.craters) {
    const d = Math.hypot(x - c.x, y - c.y) / c.r;
    if (d < 1) h -= (1 - d * d) * 0.28;
    else if (d < 1.3) h += (1.3 - d) * 0.35;
  }
  return h;
}

/** Slope at a point: steep ground slows the rover and drains its battery faster. */
export function slopeAt(surface, x, y) {
  const e = 6;
  const dx = groundHeight(surface, x + e, y) - groundHeight(surface, x - e, y);
  const dy = groundHeight(surface, x, y + e) - groundHeight(surface, x, y - e);
  return Math.hypot(dx, dy) / (2 * e) * 100;
}
