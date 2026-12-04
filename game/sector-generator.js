// Draws a whole Ember Reach sector from a seed: star systems with orbiting planets and moons,
// stations, comets, derelicts and anomalies, ion storms and debris fields, and the Veil, the
// nebula wall in front of the Outer Reach. Every discovery in the table gets a host body, and
// rarer hosts are placed further from Beacon Hollow.
import { createRng } from './seeded-random.js';
import { DISCOVERIES, PLAIN_READINGS } from './discovery-table.js';

export const SECTOR_W = 5000;
export const SECTOR_H = 3000;
export const HOME = { x: 470, y: 1500 };
export const VEIL = { x0: 3640, x1: 3900 };
// x bands of the four survey tiers (the Veil sits between tier 2 and tier 3).
export const TIER_BANDS = [
  { x0: 150, x1: 1700, name: 'THE HOLLOW' },
  { x0: 1700, x1: 2780, name: 'THE EMBER REACH' },
  { x0: 2780, x1: 3640, name: 'THE DEEP REACH' },
  { x0: 3900, x1: 4880, name: 'THE OUTER REACH' },
];

const STAR_TYPES = [
  { type: 'yellow', label: 'Yellow dwarf', color: '#ffd98a', core: '#fff6dc', radius: 30, gm: 1.15e6 },
  { type: 'red', label: 'Red dwarf', color: '#ff8a5c', core: '#ffe0c8', radius: 24, gm: 0.8e6 },
  { type: 'blue', label: 'Blue giant', color: '#8fc8ff', core: '#f0f8ff', radius: 40, gm: 1.6e6 },
  { type: 'white', label: 'White dwarf', color: '#e8ecff', core: '#ffffff', radius: 18, gm: 0.9e6 },
];
const PULSAR = { type: 'pulsar', label: 'Pulsar', color: '#b9a8ff', core: '#ffffff', radius: 16, gm: 1.4e6 };

const PLANET_KINDS = {
  rocky: { radius: [15, 21], landable: true },
  ice: { radius: [18, 24], landable: false },
  gas: { radius: [30, 40], landable: false },
  ocean: { radius: [19, 25], landable: true },
  hot: { radius: [14, 19], landable: false },
  moon: { radius: [7, 9], landable: false },
};

const SYLLABLES_A = ['Os', 'Var', 'Quil', 'Teb', 'Mar', 'Hesk', 'Ind', 'Sol', 'Bry', 'Cael', 'Dun', 'Eph', 'Fen', 'Gal', 'Ith', 'Kor', 'Lum', 'Nev', 'Orr', 'Pell', 'Rhe', 'Sab', 'Thal', 'Ul', 'Vey', 'Wick', 'Yss', 'Zan'];
const SYLLABLES_B = ['sery', 'nath', 'lon', 'row', 'ara', 'ith', 'ova', 'mere', 'ax', 'enne', 'ul', 'oria', 'is', 'ane', 'orn', 'ette', 'ais', 'und', 'eth', 'ira'];
const ROMAN = ['I', 'II', 'III', 'IV', 'V'];

function makeName(rng, used) {
  for (let tries = 0; tries < 50; tries++) {
    const name = rng.pick(SYLLABLES_A) + rng.pick(SYLLABLES_B);
    if (!used.has(name)) {
      used.add(name);
      return name;
    }
  }
  return 'Nameless';
}

function tierOfX(x) {
  if (x >= VEIL.x1) return 3;
  if (x >= TIER_BANDS[2].x0) return 2;
  if (x >= TIER_BANDS[1].x0) return 1;
  return 0;
}

function far(points, x, y, minDist) {
  return points.every((p) => Math.hypot(p.x - x, p.y - y) >= minDist);
}

function placeInBand(rng, band, avoid, minDist, margin = 220) {
  for (let tries = 0; tries < 400; tries++) {
    const x = rng.range(band.x0 + 60, band.x1 - 60);
    const y = rng.range(margin, SECTOR_H - margin);
    if (far(avoid, x, y, minDist) && Math.hypot(x - HOME.x, y - HOME.y) > 420) return { x, y };
  }
  return { x: (band.x0 + band.x1) / 2, y: rng.range(margin, SECTOR_H - margin) };
}

/** Visual traits of a planet: its colours, rings, atmosphere, aurora, craters, bands or clouds. */
export function rollPlanetLook(rng, kind) {
  const look = { rings: false, atmosphere: null, aurora: false, craters: [], bands: [], clouds: [] };
  const hueShift = rng.range(-14, 14);
  const hsl = (h, s, l) => `hsl(${(h + hueShift + 360) % 360}, ${s}%, ${l}%)`;
  if (kind === 'rocky') {
    const h = rng.pick([18, 28, 8, 36]);
    look.base = hsl(h, 48, 44);
    look.dark = hsl(h, 40, 22);
    look.light = hsl(h + 8, 55, 66);
    look.atmosphere = rng.chance(0.5) ? 'rgba(255,190,140,0.35)' : null;
  } else if (kind === 'ice') {
    look.base = hsl(195, 45, 74);
    look.dark = hsl(205, 40, 42);
    look.light = hsl(190, 70, 92);
    look.atmosphere = 'rgba(170,230,255,0.35)';
  } else if (kind === 'gas') {
    const h = rng.pick([32, 20, 200, 280, 45]);
    look.base = hsl(h, 55, 58);
    look.dark = hsl(h - 10, 45, 32);
    look.light = hsl(h + 10, 70, 80);
    look.rings = rng.chance(0.55);
    look.ringTilt = rng.range(0.22, 0.42);
    look.ringAngle = rng.range(-0.5, 0.5);
    for (let i = 0; i < 7; i++) look.bands.push({ y: rng.range(-0.9, 0.9), w: rng.range(0.05, 0.16), light: rng.chance(0.5) });
    look.atmosphere = 'rgba(255,230,190,0.25)';
    look.spot = rng.chance(0.6) ? { x: rng.range(-0.4, 0.4), y: rng.range(-0.5, 0.5), r: rng.range(0.12, 0.2) } : null;
  } else if (kind === 'ocean') {
    look.base = hsl(208, 62, 44);
    look.dark = hsl(220, 60, 22);
    look.light = hsl(170, 60, 60);
    look.atmosphere = 'rgba(140,210,255,0.45)';
    for (let i = 0; i < 6; i++) look.clouds.push({ a: rng.range(0, Math.PI * 2), d: rng.range(0, 0.7), r: rng.range(0.15, 0.32) });
    for (let i = 0; i < 3; i++) look.craters.push({ x: rng.range(-0.6, 0.6), y: rng.range(-0.6, 0.6), r: rng.range(0.14, 0.3), land: true });
  } else if (kind === 'hot') {
    look.base = hsl(12, 70, 34);
    look.dark = hsl(0, 60, 14);
    look.light = hsl(36, 100, 62);
    look.atmosphere = 'rgba(255,120,60,0.4)';
  } else {
    look.base = hsl(30, 8, 52);
    look.dark = hsl(30, 8, 26);
    look.light = hsl(30, 10, 76);
  }
  if (kind === 'rocky' || kind === 'moon' || kind === 'hot') {
    const count = kind === 'moon' ? 4 : 7;
    for (let i = 0; i < count; i++) look.craters.push({ x: rng.range(-0.7, 0.7), y: rng.range(-0.7, 0.7), r: rng.range(0.08, 0.22) });
  }
  return look;
}

function makePlanet(rng, id, kind, star, orbitR, name, tier) {
  const spec = PLANET_KINDS[kind];
  return {
    id,
    name,
    kind,
    tier,
    radius: rng.range(spec.radius[0], spec.radius[1]),
    landable: spec.landable,
    orbit: { parent: star.id, r: orbitR, phase: rng.range(0, Math.PI * 2), speed: 0.07 * Math.pow(100 / orbitR, 1.5) },
    x: star.x,
    y: star.y,
    look: rollPlanetLook(rng, kind),
    discoveryId: null,
    reading: rng.pick(PLAIN_READINGS[kind] ?? PLAIN_READINGS.default),
    charted: false,
    scanned: false,
    surfaceDone: false,
  };
}

function changeKind(rng, body, kind) {
  const spec = PLANET_KINDS[kind];
  body.kind = kind;
  body.radius = rng.range(spec.radius[0], spec.radius[1]);
  body.landable = spec.landable;
  body.look = rollPlanetLook(rng, kind);
  body.reading = rng.pick(PLAIN_READINGS[kind] ?? PLAIN_READINGS.default);
}

const FREE_BODY_INFO = {
  comet: { label: 'Comet', radius: 9 },
  derelict: { label: 'Derelict', radius: 12 },
  buoy: { label: 'Signal buoy', radius: 7 },
  eddy: { label: 'Gravity eddy', radius: 26 },
  spindle: { label: 'Crystal spindle', radius: 16 },
  rogue: { label: 'Rogue world', radius: 22 },
  engine: { label: 'Megastructure', radius: 30 },
  orrery: { label: 'Ring structure', radius: 34 },
};

/** Builds the full sector for a seed. Pure data: no drawing and no DOM. */
export function generateSector(seed) {
  const rng = createRng(`sector:${seed}`);
  const used = new Set();
  const bodies = [];
  const systems = [];
  let nextId = 1;
  const newId = () => `b${nextId++}`;

  // Home: Beacon Hollow station beside the Hollow Sun.
  const homeStar = { id: newId(), name: 'Hollow Sun', kind: 'star', star: STAR_TYPES[0], tier: 0, x: HOME.x - 150, y: HOME.y + 210, radius: 30, gm: STAR_TYPES[0].gm, charted: true, scanned: true, discoveryId: null, reading: 'Home star, steady and mild', look: null };
  bodies.push(homeStar);
  systems.push({ star: homeStar, planets: [] });
  const homeStation = { id: newId(), name: 'Beacon Hollow', kind: 'station', tier: 0, x: HOME.x, y: HOME.y, radius: 16, home: true, charted: true, scanned: true, discoveryId: null, reading: 'Home port: free refuel and repairs', fuelPrice: 0, repairPrice: 0 };
  bodies.push(homeStation);
  const homeRock = makePlanet(rng, newId(), 'rocky', homeStar, 120, 'Hollow I', 0);
  homeRock.charted = true;
  bodies.push(homeRock);
  systems[0].planets.push(homeRock);

  // Star systems per tier.
  const starPoints = [{ x: homeStar.x, y: homeStar.y }];
  const perTier = [3, 4, 4, 3];
  for (let tier = 0; tier < 4; tier++) {
    for (let n = 0; n < perTier[tier]; n++) {
      // Systems stay one orbit-width clear of the Veil so no world swings into it.
      const band = tier === 3 ? { x0: VEIL.x1 + 300, x1: TIER_BANDS[3].x1 } : tier === 2 ? { x0: TIER_BANDS[2].x0, x1: VEIL.x0 - 280 } : TIER_BANDS[tier];
      const pos = placeInBand(rng, band, starPoints, 560, 330);
      starPoints.push(pos);
      const starType = tier === 3 && n === 0 ? PULSAR : tier >= 2 && rng.chance(0.3) ? STAR_TYPES[2] : rng.pick(STAR_TYPES);
      const name = makeName(rng, used);
      const star = { id: newId(), name, kind: starType.type === 'pulsar' ? 'pulsar' : 'star', star: starType, tier, x: pos.x, y: pos.y, radius: starType.radius, gm: starType.gm, charted: true, scanned: false, discoveryId: null, reading: starType.label, look: null };
      bodies.push(star);
      const system = { star, planets: [] };
      systems.push(system);
      const count = rng.int(2, 3);
      let orbitR = rng.range(105, 125);
      for (let p = 0; p < count; p++) {
        const kind = rng.pick(['rocky', 'rocky', 'ice', 'gas', 'ocean', 'hot', 'gas', 'ocean']);
        const planet = makePlanet(rng, newId(), kind, star, orbitR, `${name} ${ROMAN[p]}`, tier);
        bodies.push(planet);
        system.planets.push(planet);
        orbitR += rng.range(72, 92);
      }
    }
  }

  // Free bodies that host the anomalies and wrecks of the discovery table.
  const freePoints = starPoints.slice();
  const freeBody = (kind, tier, name) => {
    const pos = placeInBand(rng, TIER_BANDS[tier], freePoints, 300, 260);
    freePoints.push(pos);
    const info = FREE_BODY_INFO[kind];
    const body = { id: newId(), name, kind, tier, x: pos.x, y: pos.y, radius: info.radius, charted: false, scanned: false, discoveryId: null, reading: info.label, look: { spin: rng.range(0, Math.PI * 2) } };
    if (kind === 'comet') body.look.tail = rng.range(0, Math.PI * 2);
    if (kind === 'rogue') body.look = { ...rollPlanetLook(rng, 'hot'), spin: 0 };
    bodies.push(body);
    return body;
  };
  freeBody('comet', 0, `Comet ${makeName(rng, used)}`);
  freeBody('comet', 1, `Comet ${makeName(rng, used)}`);
  freeBody('comet', 2, `Comet ${makeName(rng, used)}`);
  freeBody('derelict', 0, 'Derelict contact');
  freeBody('derelict', 2, 'Large derelict');
  freeBody('buoy', 1, 'Old signal');
  freeBody('eddy', 1, 'Gravity eddy');
  freeBody('spindle', 2, 'Crystal spindle');
  freeBody('rogue', 2, `Rogue ${makeName(rng, used)}`);
  freeBody('engine', 3, 'Megastructure');
  freeBody('orrery', 3, 'Ring structure');

  // Stations past home: one mid-sector, one at the Veil's edge. Fuel costs more further out.
  const stationA = { id: newId(), name: 'Tollgate Spire', kind: 'station', tier: 1, ...placeInBand(rng, TIER_BANDS[1], freePoints, 320, 400), radius: 14, charted: true, scanned: true, discoveryId: null, reading: 'Trade post: fuel 1 credit, hull 2 credits', fuelPrice: 1, repairPrice: 2 };
  freePoints.push(stationA);
  bodies.push(stationA);
  const stationB = { id: newId(), name: 'Last Lamp', kind: 'station', tier: 2, ...placeInBand(rng, TIER_BANDS[2], freePoints, 320, 400), radius: 14, charted: true, scanned: true, discoveryId: null, reading: 'Edge station: fuel 2 credits, hull 3 credits', fuelPrice: 2, repairPrice: 3 };
  freePoints.push(stationB);
  bodies.push(stationB);

  // Gas giants keep a small moon.
  for (const system of systems) {
    for (const planet of system.planets.slice()) {
      if (planet.kind !== 'gas') continue;
      const moon = makePlanet(rng, newId(), 'moon', planet, planet.radius + 26, `${planet.name}a`, planet.tier);
      moon.orbit.speed = 0.55;
      bodies.push(moon);
    }
  }

  // Give every discovery a host of the right kind and tier, converting a planet when needed.
  const order = DISCOVERIES.slice().sort((a, b) => b.tier - a.tier);
  for (const d of order) {
    let host = null;
    if (d.host === 'pulsar') host = bodies.find((b) => b.kind === 'pulsar' && !b.discoveryId);
    for (let spread = 0; !host && spread < 4; spread++) {
      const options = bodies.filter((b) => b.kind === d.host && !b.discoveryId && Math.abs(b.tier - d.tier) <= spread && (d.tier < 3 || b.tier === 3));
      if (options.length) host = rng.pick(options);
    }
    if (!host && PLANET_KINDS[d.host]) {
      for (let spread = 0; !host && spread < 4; spread++) {
        const options = bodies.filter((b) => PLANET_KINDS[b.kind] && b.kind !== 'moon' && b.orbit && !b.discoveryId && b !== homeRock && Math.abs(b.tier - d.tier) <= spread && (d.tier < 3 || b.tier === 3));
        if (options.length) {
          host = rng.pick(options);
          changeKind(rng, host, d.host);
        }
      }
    }
    if (host) host.discoveryId = d.id;
  }
  for (const b of bodies) if (b.discoveryId === 'auroral-crown') b.look.aurora = true;
  for (const b of bodies) b.tier = b.tier ?? tierOfX(b.x);

  const hazards = [];
  const hazardBand = (tier, kind, r) => {
    const pos = placeInBand(rng, TIER_BANDS[tier], starPoints.concat(hazards), 380, 300);
    hazards.push({ kind, x: pos.x, y: pos.y, r, seed: rng.int(1, 1e6), label: kind === 'storm' ? 'ION STORM' : 'DEBRIS FIELD' });
  };
  hazardBand(1, 'storm', rng.range(150, 190));
  hazardBand(1, 'debris', rng.range(120, 150));
  hazardBand(2, 'storm', rng.range(170, 210));
  hazardBand(2, 'storm', rng.range(140, 180));
  hazardBand(0, 'debris', rng.range(110, 130));

  // Everything close to home starts on the chart.
  for (const b of bodies) if (Math.hypot(b.x - HOME.x, b.y - HOME.y) < 700) b.charted = true;

  return { seed, width: SECTOR_W, height: SECTOR_H, home: homeStation, bodies, systems, hazards, veil: { ...VEIL, seed: rng.int(1, 1e6) } };
}

export function bodyById(sector, id) {
  return sector.bodies.find((b) => b.id === id) ?? null;
}

export { tierOfX };
