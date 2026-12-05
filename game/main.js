// Boots the atlas: sizes the canvas to the window (a 1280x800 frame, letterboxed), runs the
// loop, routes keys and clicks to the current screen (title, flight, surface, help, codex,
// chart, result), hurries the clock while T is held under way and, with
// ?shot=<scene>&seed=<n>, freezes a seeded scene for screenshots.
import { createExpedition, stepExpedition, selectTarget, plotWayHome, queueStop, dropLastStop, clearTarget, engage, toggleDriveMode, scan, land, liftOff, fileSurvey } from './expedition.js';
import { refuelAndRepair, buyRumour, fitTank, takeJob } from './station-trade.js';
import { drawFlightHud, drawCallout, drawControlsStrip, drawTopBar, drawReadout, drawLogPanel, LAYOUT } from './hud.js';
import { drawFlightChart, bodyScreenRadius, edgeMarkerHits, coversName, nameShown } from './star-chart.js';
import { plateToWorld, worldToPlate } from './sector-plate.js';
import { createCamera, followShip, screenToWorld, worldToScreen, VIEW_W, VIEW_H } from './chart-camera.js';
import { drawSurface, drawRoverPanel, drawSurfaceCartouche, SURFACE_CONTROLS } from './surface-view.js';
import { drawTitle, drawHelpOverlay, drawCodex, drawChartOverlay, drawResults, CHART_PLATE } from './screens.js';
import { createInput } from './input.js';
import { createSoundBoard } from './sound-board.js';
import { buildShotScene } from './shot-scenes.js';
import { INK, font } from './palette.js';
import { planRoute, reRouting, DRIVE_MODES } from './route-planner.js';

const canvas = document.getElementById('atlas');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const frame = { scale: 1, offX: 0, offY: 0, dpr: 1 };
const input = createInput(canvas, () => frame);
const sound = createSoundBoard();

const game = {
  screen: 'title',
  overlay: null,
  seed: Number(params.get('seed') ?? 7),
  expedition: null,
  camera: null,
  time: 0,
  paused: false,
  frozen: false,
  strain: 0, // 0..1: how hard a hazard is shaking the LARK right now
  newBest: false, // the survey just filed beat this browser's best on the sector
  hoverId: null, // the world whose price the pointer shows now (a tick sounds when it changes)
  view: null, // which screen was drawn last (title, flight, surface, result), to fade on a change
  fade: 0, // 1 → 0: a dark veil lifting off a screen just entered
  resultAt: 0, // game.time when the results opened, for their count-up
  gradeRung: false, // the grade's sound has played on these results
};

// The best survey filed on each sector, kept in this browser only (a convenience: the game
// plays the same without it, in a private window or with storage blocked).
const BEST_KEY = 'atlas-of-the-ember-reach:best';

function loadBests() {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

function bestFor(seed) {
  const b = loadBests()[seed];
  return b && Number.isFinite(b.score) ? b : null;
}

/** Records a filed survey; returns true when it is the best this browser has seen on the sector. */
function recordSurvey(seed, ending) {
  const before = bestFor(seed);
  if (before && before.score >= ending.score) return false;
  try {
    const all = loadBests();
    all[seed] = { score: ending.score, grade: ending.grade };
    localStorage.setItem(BEST_KEY, JSON.stringify(all));
  } catch {
    // Storage blocked: the record simply is not kept.
  }
  return true;
}

function newExpedition(seed) {
  game.seed = seed;
  game.expedition = createExpedition(seed);
  game.newBest = false;
  const ship = game.expedition.ship;
  // Start already looking out from Beacon Hollow toward the Reach (see cameraFocus).
  game.camera = createCamera(ship.x + 350, ship.y, 0.6);
}

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  frame.dpr = dpr;
  frame.scale = Math.min(w / VIEW_W, h / VIEW_H);
  frame.offX = (w - VIEW_W * frame.scale) / 2;
  frame.offY = (h - VIEW_H * frame.scale) / 2;
}

// ---- input ------------------------------------------------------------------------------

const HUD_RECTS = [
  { x: 0, y: 0, w: VIEW_W, h: LAYOUT.top },
  { x: LAYOUT.left.x, y: 70, w: LAYOUT.left.w, h: 700 },
  { x: LAYOUT.right.x, y: 70, w: LAYOUT.right.w, h: 700 },
  { x: 0, y: LAYOUT.strip, w: VIEW_W, h: VIEW_H - LAYOUT.strip },
];

const overHud = (pt) => HUD_RECTS.some((r) => pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h);

/** The body a screen point picks on the flight chart: an edge chevron's, or the nearest drawn within 16 px. */
function bodyAt(pt) {
  const exp = game.expedition;
  // A chevron at the chart's edge stands for a star or station beyond it.
  const marker = edgeMarkerHits().find((m) => m.body && Math.hypot(m.x - pt.x, m.y - pt.y) < 22);
  if (marker) return { body: marker.body, marker };
  let best = null;
  for (const b of exp.sector.bodies) {
    const stellar = b.kind === 'star' || b.kind === 'pulsar';
    if (!b.charted && !stellar) continue;
    const p = worldToScreen(game.camera, b.x, b.y);
    const d = Math.hypot(p.x - pt.x, p.y - pt.y) - bodyScreenRadius(b, game.camera.zoom);
    if (d < 16 && (!best || d < best.d)) best = { body: b, d };
  }
  return best;
}

function clickChart(click) {
  const exp = game.expedition;
  if (click.button === 2) return clearTarget(exp);
  if (overHud(click)) return;
  const hit = bodyAt(click);
  // An echo's chevron plots a course to the middle of its wedge.
  const echo = hit ? null : edgeMarkerHits().find((m) => m.point && Math.hypot(m.x - click.x, m.y - click.y) < 22);
  const target = hit ? { body: hit.body } : echo ? { ...echo.point } : screenToWorld(game.camera, click.x, click.y);
  // A shift-click adds a stop to the voyage instead of plotting afresh.
  if (click.shift) queueStop(exp, target);
  else selectTarget(exp, target);
}

/**
 * What a screen point picks on the sector chart (M): the star, station or charted world within
 * 14 px, else that point of the sector itself; null off the plate.
 */
function plateAt(pt) {
  const exp = game.expedition;
  const w = plateToWorld(exp.sector, CHART_PLATE, pt.x, pt.y);
  let best = null;
  for (const b of exp.sector.bodies) {
    const stellar = b.kind === 'star' || b.kind === 'pulsar';
    if (!stellar && !b.charted) continue;
    const d = Math.hypot(b.x - w.x, b.y - w.y) / w.unitsPerPixel;
    if (d < 14 && (!best || d < best.d)) best = { body: b, d };
  }
  if (best) return best;
  // Off any mark, the point of the sector itself (into an echo's wedge, say).
  const inside = w.x >= 0 && w.y >= 0 && w.x <= exp.sector.width && w.y <= exp.sector.height;
  return inside ? { x: w.x, y: w.y } : null;
}

/** On the sector chart: the mark under the pointer ringed and priced, as on the flight chart. */
function drawPlateHover(exp) {
  const pick = plateAt(input.mouse);
  if (!pick?.body || pick.body === exp.docked) return;
  const p = worldToPlate(exp.sector, CHART_PLATE, pick.body.x, pick.body.y);
  const plate = { x0: CHART_PLATE.x, x1: CHART_PLATE.x + CHART_PLATE.w, y0: CHART_PLATE.y, y1: CHART_PLATE.y + CHART_PLATE.h - 24 };
  drawPriceRing(exp, { body: pick.body }, p, 11, plate, pick.body.name);
}

/**
 * Under the pointer, before any click: a ring on the world and what a trip there would cost in
 * each drive, so fuel is weighed by just looking around the chart.
 */
function drawHover(exp) {
  const m = input.mouse;
  const hit = overHud(m) ? null : bodyAt(m);
  const shown = hit && hit.body !== exp.target?.body && hit.body !== exp.course?.plan.target.body && exp.docked !== hit.body;
  // An echo's chevron is priced as the point in the middle of its wedge.
  const echo = !hit && !overHud(m) ? edgeMarkerHits().find((mk) => mk.point && Math.hypot(mk.x - m.x, mk.y - m.y) < 22) : null;
  // A faint tick each time the pointer comes to a new world's price.
  const id = shown ? hit.body.id : echo ? `echo:${Math.round(echo.point.x)},${Math.round(echo.point.y)}` : null;
  if (id !== game.hoverId && id !== null) sound.play({ type: 'hover' });
  game.hoverId = id;
  if (echo) return drawPriceRing(exp, { ...echo.point }, echo, 16, null, echo.point.name);
  if (!shown) return;
  const b = hit.body;
  const p = hit.marker ?? worldToScreen(game.camera, b.x, b.y);
  // A world the chart left unnamed (crowded out, or under the HUD) is named on its price tag.
  drawPriceRing(exp, { body: b }, p, hit.marker ? 16 : bodyScreenRadius(b, game.camera.zoom) + 10, null, nameShown(b) ? '' : b.name);
}

/** Where the plotted course, or the whole voyage, leaves the LARK in a drive mode: the next stop's start. */
function voyageEnd(exp, mode) {
  const v = exp.voyage?.[mode];
  if (v) {
    const last = v.legs[v.legs.length - 1];
    return { x: last.aim.x, y: last.aim.y, day: v.endDay, fuel: v.fuelLeft, hull: exp.ledger.hull - v.hull };
  }
  const c = reRouting(exp) ? null : exp.course;
  if (c) {
    // Under way: from the end of the course flown, with the fuel the rest of it will leave.
    const left = exp.ledger.fuel - (c.length - c.travelled) * DRIVE_MODES[c.mode].fuelPerUnit;
    return { x: c.toX, y: c.toY, day: c.plan.arriveDay, fuel: left, hull: exp.ledger.hull };
  }
  const plan = exp.plan[mode];
  return { x: plan.aim.x, y: plan.aim.y, day: plan.arriveDay, fuel: exp.ledger.fuel - plan.fuel, hull: exp.ledger.hull - plan.hull };
}

/**
 * A dashed gold ring of radius `r` round screen point `p`, and the trip's fuel in both drives
 * on a tag kept inside `bounds` (the open chart by default), headed by `name` if given.
 */
function drawPriceRing(exp, target, p, r, bounds = null, name = '') {
  const avoidNames = !bounds; // the flight chart's names are known; the sector chart's are not
  bounds ??= { x0: 316, x1: 966, y0: 76, y1: 700 };
  const m = input.mouse;
  // With SHIFT held the world would be added as the voyage's next stop, so it is priced from
  // where the voyage ends, not from where the LARK is.
  const asStop = input.shiftHeld() && exp.target;
  const burn = planRoute(exp, target, 'burn', asStop ? voyageEnd(exp, 'burn') : null);
  const drift = planRoute(exp, target, 'drift', asStop ? voyageEnd(exp, 'drift') : null);
  if (asStop) name = `${name ? `${name} AS ` : ''}STOP ${exp.stops.length + 2}`;
  ctx.save();
  ctx.strokeStyle = INK.gold;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 4]);
  ctx.lineDashOffset = -game.time * 20;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  // Each drive's price in its own colour, red when the tank cannot pay it.
  const parts = [
    ...(name ? [{ text: `${name.toUpperCase()}  ·  `, color: INK.cream }] : []),
    { text: `BURN −${Math.round(burn.fuel)}`, color: burn.reachable ? INK.burn : INK.warn },
    { text: '  ·  ', color: INK.goldDim },
    { text: `DRIFT −${Math.round(drift.fuel)} FUEL`, color: drift.reachable ? INK.drift : INK.warn },
  ];
  ctx.font = font(12, { bold: true, mono: true });
  const w = ctx.measureText(parts.map((s) => s.text).join('')).width + 14;
  // Below right of the pointer; on the flight chart, another corner of it if that hides a name.
  const corners = avoidNames ? [[14, 18], [14, -40], [-w - 14, 18], [-w - 14, -40]] : [[14, 18]];
  const spots = corners.map(([dx, dy]) => ({ x: Math.max(bounds.x0, Math.min(bounds.x1 - w, m.x + dx)), y: Math.max(bounds.y0, Math.min(bounds.y1, m.y + dy)) }));
  const { x, y } = spots.find((s) => !coversName(s.x, s.y, s.x + w, s.y + 20)) ?? spots[0];
  ctx.fillStyle = 'rgba(6,10,21,0.88)';
  ctx.fillRect(x, y, w, 20);
  let tx = x + 7;
  for (const s of parts) {
    ctx.fillStyle = s.color;
    ctx.fillText(s.text, tx, y + 14);
    tx += ctx.measureText(s.text).width;
  }
  ctx.restore();
}

function handleInput() {
  const presses = input.takePresses();
  const clicks = input.takeClicks();
  const wheel = input.takeWheel();
  if (presses.length || clicks.length) sound.wake();
  const exp = game.expedition;
  if (game.screen === 'title') {
    for (const key of presses) {
      if (key === 'ArrowLeft') newExpedition(Math.max(1, game.seed - 1));
      if (key === 'ArrowRight') newExpedition(game.seed + 1);
      if (key === 'Enter' || key === 'Space') game.screen = 'flight';
    }
    if (clicks.length) game.screen = 'flight';
    return;
  }
  if (game.screen === 'result') {
    for (const key of presses) {
      if (key === 'Enter') {
        newExpedition(game.seed + 1);
        game.screen = 'flight';
      }
      if (key === 'KeyR') {
        newExpedition(game.seed);
        game.screen = 'flight';
      }
      if (key === 'KeyC') game.overlay = game.overlay === 'codex' ? null : 'codex';
      if (key === 'Escape') game.overlay = null;
    }
    return;
  }
  // On the sector chart a click on a star, station or charted world plots a course there.
  if (game.overlay === 'chart' && exp.mode === 'flight') {
    for (const click of clicks) {
      if (click.button !== 0) continue;
      const pick = plateAt(click);
      if (pick) {
        const target = pick.body ? { body: pick.body } : { x: pick.x, y: pick.y };
        // Shift-clicks chain a voyage stop by stop with the chart left open; a plain click plots and closes it.
        if (click.shift) queueStop(exp, target);
        else {
          selectTarget(exp, target);
          game.overlay = null;
        }
      }
    }
    clicks.length = 0; // handled here: none of them falls through to the flight chart below
  }
  for (const key of presses) {
    if (game.overlay) {
      if (key === 'Escape' || (key === 'KeyH' && game.overlay === 'help') || (key === 'KeyC' && game.overlay === 'codex') || (key === 'KeyM' && game.overlay === 'chart')) game.overlay = null;
      else if (key === 'KeyH') game.overlay = 'help';
      else if (key === 'KeyC') game.overlay = 'codex';
      else if (key === 'KeyM') game.overlay = 'chart';
      else if (key === 'Backspace' && game.overlay === 'chart') dropLastStop(exp);
      continue;
    }
    switch (key) {
      case 'KeyH': game.overlay = 'help'; break;
      case 'KeyC': game.overlay = 'codex'; break;
      case 'KeyM': if (exp.mode === 'flight') game.overlay = 'chart'; break;
      case 'KeyP': game.paused = !game.paused; break;
      case 'KeyN': sound.toggleMute(); break;
      case 'Space': engage(exp); break;
      case 'KeyF': case 'Tab': toggleDriveMode(exp); break;
      case 'KeyE': scan(exp); break;
      case 'KeyL': if (exp.mode === 'surface') liftOff(exp); else land(exp, { explain: true }); break;
      case 'KeyR': refuelAndRepair(exp, { explain: true }); break;
      case 'KeyB': buyRumour(exp); break;
      case 'KeyU': fitTank(exp); break;
      case 'KeyJ': takeJob(exp); break;
      case 'KeyG': {
        // The way home in one key (by a station first if the tank cannot make it), or with SHIFT
        // home as the voyage's last stop.
        if (exp.docked?.home || exp.mode !== 'flight') break;
        if (input.shiftHeld()) queueStop(exp, { body: exp.sector.home });
        else plotWayHome(exp);
        break;
      }
      case 'Enter': fileSurvey(exp); break;
      case 'Escape': clearTarget(exp); break;
      case 'Backspace': dropLastStop(exp); break;
      default: break;
    }
  }
  if (!game.overlay && exp.mode === 'flight') {
    for (const click of clicks) clickChart(click);
    if (wheel) game.camera.targetZoom = Math.max(0.3, Math.min(1.5, game.camera.targetZoom * (wheel > 0 ? 0.88 : 1.14)));
  }
}

// ---- update & draw ----------------------------------------------------------------------

/** What the camera frames beside the ship: a plotted course's end, or at home the way out. */
function cameraFocus(exp) {
  if (exp.course) return null;
  const plan = exp.plan?.[exp.driveMode];
  if (plan) return plan.aim;
  if (exp.docked?.home) return { x: exp.ship.x + 700, y: exp.ship.y };
  return null;
}

// The results open over RESULT_REVEAL_SECONDS: lines tick in, the points count up, then the
// grade lands (at GRADE_LANDS of the way, matching drawResults).
const RESULT_REVEAL_SECONDS = 1.8;
const HURRY = 4;
const GRADE_LANDS = 0.72;

function resultReveal() {
  return game.frozen ? 1 : (game.time - game.resultAt) / RESULT_REVEAL_SECONDS;
}

/** Every change of screen (casting off, landing, lifting off, the results) eases in from dark. */
function trackView() {
  const view = game.screen === 'flight' ? game.expedition.mode : game.screen;
  if (view === game.view) return;
  game.view = view;
  game.fade = 1;
  if (view === 'result') {
    game.resultAt = game.time;
    game.gradeRung = false;
  }
}

function update(dt) {
  game.time += dt;
  const exp = game.expedition;
  game.fade = Math.max(0, game.fade - dt * 2.4);
  trackView();
  if (game.screen === 'result' && !game.gradeRung && resultReveal() >= GRADE_LANDS) {
    game.gradeRung = true;
    sound.play({ type: 'grade', grade: exp.ending.grade });
  }
  if (game.screen === 'title') {
    game.camera.x = exp.ship.x + Math.sin(game.time * 0.1) * 300 + 300;
    game.camera.y = exp.ship.y + Math.cos(game.time * 0.08) * 120;
    return;
  }
  if (game.screen !== 'flight' || game.paused || game.overlay) {
    sound.engine(0); // the hum stops with the clock
    exp.hurry = false;
    return;
  }
  // Holding T on a plotted course runs the clock HURRY times as fast, in as many whole steps, so
  // nothing on the way (a hazard, an arrival, a find) is skipped over.
  const controls = input.controls();
  exp.hurry = exp.mode === 'flight' && Boolean(exp.course) && input.hurryHeld();
  const steps = exp.hurry ? HURRY : 1;
  for (let i = 0; i < steps && !exp.ending; i++) stepExpedition(exp, dt, controls);
  for (const ev of exp.events) sound.play(ev);
  exp.events.length = 0;
  sound.engine(exp.mode === 'flight' ? exp.ship.flame : 0);
  if (exp.mode === 'flight') followShip(game.camera, exp.ship, dt * steps, cameraFocus(exp));
  const hurting = exp.mode === 'flight' && exp.hazardNow;
  game.strain = hurting ? Math.min(1, game.strain + dt * 4) : Math.max(0, game.strain - dt * 2.5);
  if (exp.ending) {
    game.screen = 'result';
    game.overlay = null;
    game.newBest = recordSurvey(exp.seed, exp.ending);
  }
  trackView(); // a landing, lift-off or ending inside this step fades from its very first frame
}

function drawStrainGlow(strain, time) {
  // Centred on the open chart between the HUD cards, so the glow shows where the player looks.
  const g = ctx.createRadialGradient(641, 400, 170, 641, 400, 430);
  g.addColorStop(0, 'rgba(255,106,85,0)');
  g.addColorStop(1, `rgba(255,106,85,${(0.26 + 0.1 * Math.sin(time * 7)) * strain})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
}

function drawPauseBadge() {
  const exp = game.expedition;
  ctx.save();
  ctx.fillStyle = 'rgba(6,10,21,0.45)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const w = 460;
  const h = 96;
  const x = VIEW_W / 2 - w / 2;
  const y = VIEW_H / 2 - h / 2 - 20;
  ctx.fillStyle = 'rgba(9,14,28,0.94)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = INK.gold;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.textAlign = 'center';
  ctx.font = font(30, { bold: true });
  ctx.fillStyle = INK.gold;
  ctx.fillText('PAUSED', VIEW_W / 2, y + 44);
  ctx.font = font(14, { italic: true });
  ctx.fillStyle = INK.creamDim;
  const left = Math.max(0, Math.ceil(exp.ledger.dayLimit - exp.ledger.day));
  ctx.fillText(`The clock is stopped with ${left} days left on the contract  ·  P to resume`, VIEW_W / 2, y + 74);
  ctx.restore();
}

function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(frame.dpr * frame.scale, 0, 0, frame.dpr * frame.scale, frame.offX * frame.dpr, frame.offY * frame.dpr);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, VIEW_W, VIEW_H);
  ctx.clip();
  const exp = game.expedition;
  if (game.screen === 'title') {
    drawFlightChart(ctx, exp, game.camera, game.time);
    drawTitle(ctx, game.seed, game.time, game.frozen ? null : bestFor(game.seed));
  } else if (game.screen === 'result') {
    drawFlightChart(ctx, exp, game.camera, game.time);
    if (game.overlay === 'codex') drawCodex(ctx, exp);
    else drawResults(ctx, exp, game.time, { newBest: game.newBest, reveal: resultReveal() });
  } else if (exp.mode === 'surface') {
    drawSurface(ctx, exp, game.time);
    drawTopBar(ctx, exp);
    drawRoverPanel(ctx, exp, LAYOUT.left.x, 78, LAYOUT.left.w, 230);
    drawSurfaceCartouche(ctx, exp, LAYOUT.left.x, 640, LAYOUT.left.w - 16, 120);
    drawReadout(ctx, exp, LAYOUT.right.x, 78, LAYOUT.right.w, 236);
    drawLogPanel(ctx, exp.log, LAYOUT.right.x, 330, LAYOUT.right.w, 430);
    drawCallout(ctx, exp, null);
    drawControlsStrip(ctx, SURFACE_CONTROLS);
  } else {
    // Inside a storm or debris the chart judders (the HUD holds still) and the edges glow red.
    const jolt = game.strain * 3;
    ctx.save();
    ctx.translate(Math.sin(game.time * 53) * jolt, Math.cos(game.time * 47) * jolt);
    drawFlightChart(ctx, exp, game.camera, game.time, { markers: true });
    ctx.restore();
    if (game.strain > 0) drawStrainGlow(game.strain, game.time);
    if (!game.frozen && !game.overlay) drawHover(exp);
    drawFlightHud(ctx, exp, game.camera, game.time);
  }
  if (game.screen !== 'title') {
    if (game.overlay === 'help') drawHelpOverlay(ctx);
    if (game.overlay === 'codex' && game.screen !== 'result') drawCodex(ctx, exp);
    if (game.overlay === 'chart') {
      drawChartOverlay(ctx, exp, game.time);
      if (!game.frozen && exp.mode === 'flight') drawPlateHover(exp);
    }
    if (game.paused && !game.overlay) drawPauseBadge();
  }
  if (game.fade > 0 && !game.frozen) {
    ctx.fillStyle = `rgba(3,5,12,${0.85 * game.fade * game.fade})`;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }
  ctx.restore();
}

let last = performance.now();
function loop(now) {
  const dt = Math.min(1 / 30, (now - last) / 1000);
  last = now;
  if (!game.frozen) {
    handleInput();
    update(dt);
  }
  draw();
  requestAnimationFrame(loop);
}

window.addEventListener('resize', resize);
resize();
const shot = params.get('shot');
if (shot) {
  // A seeded scene for the screenshots: the game's own state, built by playing it, then
  // frozen and drawn once (a still frame needs no loop).
  const options = {
    find: params.get('find'),
    zoom: params.has('zoom') ? Number(params.get('zoom')) : undefined,
    day: params.has('day') ? Number(params.get('day')) : undefined,
    pulse: params.has('pulse') ? Number(params.get('pulse')) : undefined,
  };
  Object.assign(game, buildShotScene(shot, game.seed, options));
  if (params.has('strain')) game.strain = Number(params.get('strain'));
  game.frozen = true;
  draw();
  window.addEventListener('resize', draw);
  document.body.dataset.ready = 'yes';
} else {
  newExpedition(game.seed);
  requestAnimationFrame(loop);
}
