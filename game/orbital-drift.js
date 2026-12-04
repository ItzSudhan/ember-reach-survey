// Orbital drift: planets swing round their stars and moons round their planets as the days
// pass, so a target is never where it was. Also the gravity that bends the LARK's drift.

/** Where a body sits on a given day (stars, stations and free bodies stay put). */
export function positionOnDay(body, day, lookup) {
  if (!body.orbit) return { x: body.x, y: body.y };
  const parent = lookup(body.orbit.parent);
  const centre = parent.orbit ? positionOnDay(parent, day, lookup) : { x: parent.x, y: parent.y };
  const angle = body.orbit.phase + body.orbit.speed * day;
  return { x: centre.x + Math.cos(angle) * body.orbit.r, y: centre.y + Math.sin(angle) * body.orbit.r };
}

/** Moves every orbiting body to its place on `day`. Parents come before their moons in the list. */
export function advanceOrbits(sector, day) {
  const byId = sector.byId ?? (sector.byId = new Map(sector.bodies.map((b) => [b.id, b])));
  for (const body of sector.bodies) {
    if (!body.orbit) continue;
    const parent = byId.get(body.orbit.parent);
    const angle = body.orbit.phase + body.orbit.speed * day;
    body.x = parent.x + Math.cos(angle) * body.orbit.r;
    body.y = parent.y + Math.sin(angle) * body.orbit.r;
  }
}

/** Predicts where a body will be when a ship leaving now at `speed` would reach it. */
export function interceptPoint(sector, body, fromX, fromY, day, speed, secondsPerDay) {
  const byId = sector.byId ?? (sector.byId = new Map(sector.bodies.map((b) => [b.id, b])));
  const lookup = (id) => byId.get(id);
  let aim = { x: body.x, y: body.y };
  let arriveDay = day;
  for (let i = 0; i < 4; i++) {
    const dist = Math.hypot(aim.x - fromX, aim.y - fromY);
    arriveDay = day + dist / speed / secondsPerDay;
    aim = positionOnDay(body, arriveDay, lookup);
  }
  return { x: aim.x, y: aim.y, day: arriveDay };
}

const GRAVITY_REACH = 420;
const GRAVITY_CORE = 70;

/** The pull of every star (and gas giant) on a point, in units per second squared. */
export function gravityAt(sector, x, y) {
  let ax = 0;
  let ay = 0;
  for (const body of sector.bodies) {
    const gm = body.gm ?? (body.kind === 'gas' ? 1.6e5 : 0);
    if (!gm) continue;
    const dx = body.x - x;
    const dy = body.y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 > GRAVITY_REACH * GRAVITY_REACH) continue;
    const d = Math.sqrt(d2);
    const a = gm / Math.max(d2, GRAVITY_CORE * GRAVITY_CORE) * (1 - d / GRAVITY_REACH);
    ax += (dx / (d || 1)) * a;
    ay += (dy / (d || 1)) * a;
  }
  return { ax, ay };
}
