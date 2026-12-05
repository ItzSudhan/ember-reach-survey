// The flight HUD, laid out as instrument cards round the chart: the resource bar (fuel, hull,
// day, credits, discoveries, wonders), the captain's log, the fuel ledger with the price of
// the way home, the route planner's BURN and DRIFT prices, the scan readout, the sector
// minimap, the context prompt, the discovery callout (with what the find changes for the next
// move) and the controls strip.
import { calloutBox } from './star-chart.js';
import { drawSectorPlate } from './sector-plate.js';
import { worldToScreen, VIEW_W, VIEW_H } from './chart-camera.js';
import { INK, font, drawPanel, wrapText, drawGauge } from './palette.js';
import { RARITY, discoveryById, DISCOVERY_COUNT, CONTRACT_WONDERS } from './discovery-table.js';
import { DRIVE_MODES, homeLegAfter, reRouting } from './route-planner.js';
import { wondersFound, routeHome, nearestFuel, STRANDED_GRACE, LANDING_FUEL } from './expedition.js';
import { rumourPrice, tankPrice, jobOffer, TANK_STEP } from './station-trade.js';
import { scanRanges } from './scanner.js';
import { drawBody, hexAlpha } from './planet-painter.js';

export const LAYOUT = {
  top: 60,
  left: { x: 10, w: 296 },
  right: { x: 974, w: 296 },
  strip: 772,
};

export function drawTopBar(ctx, expedition) {
  const { ledger } = expedition;
  ctx.save();
  const g = ctx.createLinearGradient(0, 0, 0, LAYOUT.top);
  g.addColorStop(0, 'rgba(6,10,21,0.97)');
  g.addColorStop(1, 'rgba(10,16,32,0.93)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, VIEW_W, LAYOUT.top);
  ctx.strokeStyle = INK.panelEdge;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, LAYOUT.top - 0.5);
  ctx.lineTo(VIEW_W, LAYOUT.top - 0.5);
  ctx.stroke();
  // Emblem.
  ctx.strokeStyle = INK.gold;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(30, 30, 18, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(30, 30, 25, 8, -0.4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = INK.gold;
  ctx.beginPath();
  ctx.arc(30, 30, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = font(17, { bold: true });
  ctx.fillStyle = INK.cream;
  ctx.fillText('ATLAS OF THE EMBER REACH', 62, 26);
  ctx.font = font(12, { italic: true });
  ctx.fillStyle = INK.goldDim;
  ctx.fillText(`survey cutter LARK  ·  sector seed ${expedition.seed}`, 62, 45);

  const found = expedition.found.length;
  const wonders = wondersFound(expedition);
  const gauges = [
    { w: 158, label: 'FUEL', f: ledger.fuel / ledger.maxFuel, text: `${Math.round(ledger.fuel)}/${ledger.maxFuel}`, color: INK.burn, warn: 0.25 },
    { w: 118, label: 'HULL', f: ledger.hull / ledger.maxHull, text: `${Math.round(ledger.hull)}%`, color: '#e6d3a6', warn: 0.25 },
    { w: 136, label: 'DAY', f: 1 - ledger.day / ledger.dayLimit, text: `${Math.floor(ledger.day)} / ${ledger.dayLimit}`, color: INK.drift, warn: 0.15 },
    { w: 126, label: 'CREDITS', f: Math.min(1, ledger.credits / 400), text: `₡${Math.round(ledger.credits)}`, color: INK.gold, warn: -1 },
    { w: 178, label: 'DISCOVERED', f: found / DISCOVERY_COUNT, text: `${found} / ${DISCOVERY_COUNT}`, color: INK.scan, warn: -1 },
    // The contract asks for CONTRACT_WONDERS; past it the gauge says so with a tick.
    { w: 152, label: 'WONDERS', f: wonders / CONTRACT_WONDERS, text: `${wonders} / ${CONTRACT_WONDERS}${wonders >= CONTRACT_WONDERS ? ' ✓' : ''}`, color: RARITY.legendary.color, warn: -1 },
  ];
  let gx = 326;
  for (const g of gauges) {
    drawGauge(ctx, gx, 10, g.w, g.label, g.f, g.text, g.color, g.warn);
    gx += g.w + 12;
  }
  ctx.restore();
}

const TONE_COLOR = { info: 'rgba(243,231,200,0.78)', warn: INK.warn, fuel: INK.good, find: INK.cream, wonder: RARITY.legendary.color };

/** The captain's log card: newest entries at the bottom, finds in their rarity colour. */
export function drawLogPanel(ctx, log, x, y, w, h, title = "CAPTAIN'S LOG") {
  drawPanel(ctx, x, y, w, h, title);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 6, y + 12, w - 12, h - 18);
  ctx.clip();
  ctx.font = font(13);
  const blocks = [];
  let used = 0;
  // Newest at the bottom; only whole entries, so no half-cut line sits under the title.
  for (let i = log.entries.length - 1; i >= 0; i--) {
    const e = log.entries[i];
    // Wrapped in the weight it is drawn in: finds are bold and run wider.
    ctx.font = font(13, { bold: e.tone === 'wonder' || e.tone === 'find' });
    const lines = wrapText(ctx, e.text, w - 62);
    const height = lines.length * 16 + 5;
    if (used + height > h - 26) break;
    blocks.unshift({ e, lines, height });
    used += height;
  }
  // A full panel shares its leftover sliver out between the entries instead of a gap on top.
  const full = blocks.length < log.entries.length;
  const gap = full && blocks.length > 1 ? Math.min(6, (h - 26 - used) / (blocks.length - 1)) : 0;
  let cy = y + h - 10 - used - gap * (blocks.length - 1) + 13;
  for (const { e, lines, height } of blocks) {
    ctx.font = font(11, { bold: true, mono: true });
    ctx.fillStyle = INK.goldDim;
    ctx.fillText(`D${String(e.day).padStart(2, '0')}`, x + 14, cy);
    const color = e.rarity ? RARITY[e.rarity].color : TONE_COLOR[e.tone];
    if (e.tone === 'find' || e.tone === 'wonder') {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x + 46, cy - 9);
      ctx.lineTo(x + 50, cy - 5);
      ctx.lineTo(x + 46, cy - 1);
      ctx.lineTo(x + 42, cy - 5);
      ctx.fill();
    }
    ctx.font = font(13, { bold: e.tone === 'wonder' || e.tone === 'find' });
    ctx.fillStyle = color;
    lines.forEach((line, i) => ctx.fillText(line, x + 56, cy + i * 16));
    cy += height + gap;
  }
  ctx.restore();
}

function drawLedgerPanel(ctx, expedition, x, y, w, h) {
  drawPanel(ctx, x, y, w, h, 'FUEL LEDGER');
  const { ledger } = expedition;
  ctx.save();
  const home = routeHome(expedition);
  ctx.font = font(12, { bold: true });
  ctx.fillStyle = INK.goldDim;
  ctx.fillText('WAY HOME TO BEACON HOLLOW', x + 14, y + 28);
  if (!expedition.docked?.home && expedition.mode === 'flight') {
    ctx.textAlign = 'right';
    ctx.fillText('[G] PLOT', x + w - 14, y + 28);
    ctx.textAlign = 'left';
  }
  ctx.font = font(13, { bold: true, mono: true });
  if (expedition.docked?.home) {
    // Already home: nothing to price, only how long the contract has left to run.
    ctx.fillStyle = INK.good;
    ctx.fillText('DOCKED AT HOME', x + 14, y + 46);
    ctx.fillStyle = INK.creamDim;
    ctx.fillText(`${Math.max(0, Math.ceil(ledger.dayLimit - ledger.day))} days left on the contract`, x + 14, y + 63);
  } else {
    const homeLine = (mode, yy) => {
      const p = home[mode];
      ctx.fillStyle = p.reachable && !p.late ? (mode === 'burn' ? INK.burn : INK.drift) : INK.warn;
      // Fuel, days, and the day it would dock: the contract's clock beside the tank.
      ctx.fillText(`${DRIVE_MODES[mode].label.padEnd(5)} −${String(Math.round(p.fuel)).padStart(3)} fuel ${p.days.toFixed(1).padStart(5)} d  D${Math.floor(p.arriveDay)}`, x + 14, yy);
    };
    homeLine('burn', y + 46);
    homeLine('drift', y + 63);
  }
  // Home out of reach on the fuel aboard: where the tank can still be filled, if anywhere.
  let top = y + 73;
  if (!expedition.docked?.home && !home.burn.reachable && !home.drift.reachable) {
    // Docked at a station already, the answer is here.
    const here = expedition.docked;
    const fuel = here ? null : nearestFuel(expedition);
    ctx.font = font(12, { bold: true });
    ctx.fillStyle = here ? INK.good : fuel ? INK.gold : INK.warn;
    let line = here ? `[R] REFUEL HERE AT ${here.fuelPrice}₡ A UNIT` : fuel ? `REFUEL FIRST: ${fuel.station.name.toUpperCase()}  −${Math.ceil(fuel.plan.fuel)} FUEL` : 'NO STATION IN REACH: SKIM A GIANT OR MINE ICE';
    if (fuel && ctx.measureText(line).width > w - 28) line = line.slice(0, -5);
    ctx.fillText(line, x + 14, y + 83);
    top += 17;
  }
  ctx.strokeStyle = INK.goldFaint;
  ctx.beginPath();
  ctx.moveTo(x + 12, top);
  ctx.lineTo(x + w - 12, top);
  ctx.stroke();
  const rows = ledger.entries.filter((e) => e.kind !== 'day' && Math.abs(e.amount) >= 0.5).slice(-Math.floor((h - 15 - (top - y)) / 17));
  ctx.font = font(12, { mono: true });
  rows.forEach((e, i) => {
    const yy = top + 19 + i * 17;
    const unit = e.kind === 'fuel' ? 'fuel' : e.kind === 'hull' ? 'hull' : '₡';
    const sign = e.amount >= 0 ? '+' : '−';
    ctx.fillStyle = e.amount >= 0 ? INK.good : e.kind === 'hull' ? INK.warn : INK.burn;
    ctx.fillText(`${sign}${String(Math.round(Math.abs(e.amount))).padStart(3)} ${unit.padEnd(4)}`, x + 14, yy);
    ctx.fillStyle = INK.creamDim;
    let reason = e.reason;
    while (ctx.measureText(reason).width > w - 112 && reason.length > 4) reason = reason.slice(0, -2);
    ctx.fillText(reason === e.reason ? reason : `${reason}…`, x + 100, yy);
  });
  ctx.restore();
}

function drawRouteCard(ctx, expedition, x, y, w, h) {
  drawPanel(ctx, x, y, w, h, 'ROUTE PLANNER', expedition.driveMode === 'burn' ? INK.burn : INK.drift);
  ctx.save();
  // A new pick made under way is priced like any plotted course (SPACE re-routes to it).
  const course = reRouting(expedition) ? null : expedition.course;
  if (course) {
    const left = course.length - course.travelled;
    const spec = DRIVE_MODES[course.mode];
    ctx.font = font(15, { bold: true });
    ctx.fillStyle = course.mode === 'burn' ? INK.burn : INK.drift;
    ctx.fillText(`UNDER WAY  ·  ${spec.label}`, x + 14, y + 32);
    ctx.font = font(17, { italic: true });
    ctx.fillStyle = INK.cream;
    ctx.fillText(course.plan.target.body ? course.plan.target.body.name : course.plan.target.name ?? 'Open space', x + 14, y + 56);
    ctx.font = font(14, { mono: true });
    ctx.fillStyle = INK.creamDim;
    ctx.fillText(`${Math.round(left)} to go  ·  −${Math.round(left * spec.fuelPerUnit)} fuel`, x + 14, y + 82);
    ctx.fillText(`arrive day ${Math.floor(course.plan.arriveDay)}`, x + 14, y + 101);
    const f = course.travelled / course.length;
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(x + 14, y + 114, w - 28, 8);
    ctx.fillStyle = course.mode === 'burn' ? INK.burn : INK.drift;
    ctx.fillRect(x + 14, y + 114, (w - 28) * f, 8);
    ctx.font = font(12, { bold: true });
    const next = expedition.stops[0];
    if (next) {
      // On a voyage: where it goes after this, and whether the tank sees the whole of it through.
      const v = expedition.voyage?.[course.mode];
      ctx.fillStyle = v && v.reachable && !v.late ? INK.cream : INK.warn;
      const more = expedition.stops.length > 1 ? `  +${expedition.stops.length - 1} MORE` : '';
      ctx.fillText(`THEN ${(next.body ? next.body.name : next.name ?? 'A POINT').toUpperCase()}${more}`, x + 14, y + 137);
      ctx.fillStyle = INK.goldDim;
      ctx.fillText(v ? `VOYAGE ENDS DAY ${Math.floor(v.endDay)}  ·  TANK ${Math.max(0, Math.round(v.fuelLeft))}` : '', x + 14, y + 153);
    } else {
      ctx.fillStyle = INK.goldDim;
      ctx.fillText('ANY THRUST KEY TAKES THE HELM', x + 14, y + 145);
    }
    // Holding T hurries the clock along the course.
    ctx.fillStyle = expedition.hurry ? INK.gold : INK.goldDim;
    ctx.fillText(expedition.hurry ? '▶▶ HURRYING  ·  CLOCK ×4' : 'HOLD [T] TO HURRY THE CLOCK', x + 14, y + (next ? 168 : 162));
    ctx.restore();
    return;
  }
  const plan = expedition.plan;
  if (!plan) {
    ctx.font = font(14, { italic: true });
    ctx.fillStyle = INK.creamDim;
    wrapText(ctx, 'Click a world, a station or any point of the chart to price a course in fuel and days.', w - 28).forEach((l, i) => ctx.fillText(l, x + 14, y + 34 + i * 18));
    ctx.font = font(12, { bold: true });
    if (expedition.job) {
      ctx.fillStyle = INK.gold;
      ctx.fillText(`OPEN JOB: READ ${expedition.job.starName.toUpperCase()} FOR ${expedition.job.pay}₡`, x + 14, y + h - 42);
    }
    ctx.fillStyle = INK.goldDim;
    ctx.fillText(`DRIVE: ${DRIVE_MODES[expedition.driveMode].label}   [F] SWITCH`, x + 14, y + h - 18);
    ctx.restore();
    return;
  }
  const target = plan.burn.target.body;
  ctx.font = font(18, { italic: true });
  ctx.fillStyle = INK.cream;
  ctx.fillText(target ? target.name : plan.burn.target.name ?? 'Chosen point', x + 14, y + 32);
  ctx.font = font(11, { bold: true });
  ctx.fillStyle = INK.goldDim;
  ctx.fillText('MODE        FUEL     DAYS   HULL', x + 14, y + 54);
  ['burn', 'drift'].forEach((mode, i) => {
    const p = plan[mode];
    const yy = y + 76 + i * 26;
    const chosen = expedition.driveMode === mode;
    const color = mode === 'burn' ? INK.burn : INK.drift;
    if (chosen) {
      ctx.fillStyle = mode === 'burn' ? 'rgba(255,157,66,0.16)' : 'rgba(120,200,255,0.16)';
      ctx.fillRect(x + 8, yy - 17, w - 16, 24);
      ctx.strokeStyle = color;
      ctx.strokeRect(x + 8.5, yy - 16.5, w - 17, 23);
    }
    ctx.font = font(15, { bold: true, mono: true });
    ctx.fillStyle = p.reachable ? color : INK.warn;
    ctx.fillText(`${DRIVE_MODES[mode].label.padEnd(6)}  −${String(Math.round(p.fuel)).padStart(3)}  ${p.days.toFixed(1).padStart(5)}  ${p.hull > 0.5 ? `−${Math.ceil(p.hull)}` : '  0'}`, x + 14, yy);
  });
  const p = plan[expedition.driveMode];
  ctx.font = font(12, { bold: true });
  const voyage = expedition.voyage?.[expedition.driveMode];
  if (voyage) {
    // A voyage of several stops: its totals in the chosen drive, and the leg home from its end.
    const ok = voyage.reachable && !voyage.late;
    ctx.fillStyle = ok ? INK.good : INK.warn;
    const lack = !voyage.reachable ? '  ·  SHORT OF FUEL' : voyage.late ? '  ·  PAST DAY 45' : '';
    ctx.fillText(`VOYAGE OF ${voyage.legs.length}: −${Math.round(voyage.fuel)} FUEL  ·  ${voyage.days.toFixed(1)} D${lack}`, x + 14, y + 128);
    ctx.fillStyle = ok && voyage.home.enough ? INK.creamDim : INK.warn;
    ctx.fillText(`TANK AT THE END ${Math.max(0, Math.round(voyage.fuelLeft))}  ·  ${voyage.home.enough ? '✓' : '✗'} HOME ${Math.ceil(voyage.home.fuel)}`, x + 14, y + 146);
    ctx.fillStyle = INK.goldDim;
    ctx.fillText('[SPACE] ENGAGE  [BKSP] UNDO  [ESC] CLEAR', x + 14, y + h - 14);
    ctx.restore();
    return;
  }
  const strands = p.reachable && target !== expedition.sector.home && !homeLegAfter(expedition, p).enough;
  ctx.fillStyle = p.reachable ? (p.late ? INK.warn : strands ? INK.gold : INK.good) : INK.warn;
  ctx.fillText(p.reachable ? (p.late ? 'ARRIVES AFTER DAY 45' : `TANK AFTER: ${Math.round(expedition.ledger.fuel - p.fuel)} FUEL`) : 'OUT OF RANGE: NOT ENOUGH FUEL', x + 14, y + 128);
  // And from there? The leg home, priced against what the tank will hold on arrival.
  if (p.reachable && target !== expedition.sector.home) {
    const leg = homeLegAfter(expedition, p);
    ctx.fillStyle = leg.enough ? INK.creamDim : INK.warn;
    ctx.fillText(leg.enough ? `✓ THEN HOME BY DRIFT: ${Math.ceil(leg.fuel)} FUEL` : `✗ THEN HOME NEEDS ${Math.ceil(leg.fuel)} FUEL: REFUEL`, x + 14, y + 146);
  }
  ctx.fillStyle = INK.goldDim;
  ctx.fillText('[SPACE] ENGAGE   [F] BURN / DRIFT', x + 14, y + h - 14);
  ctx.restore();
}

export function drawReadout(ctx, expedition, x, y, w, h) {
  drawPanel(ctx, x, y, w, h, 'SCAN READOUT', INK.scan);
  ctx.save();
  const ranges = scanRanges(expedition);
  const r = expedition.readout;
  if (!r) {
    ctx.font = font(14, { italic: true });
    ctx.fillStyle = INK.creamDim;
    wrapText(ctx, 'Press E to pulse. The wave charts what it touches and reads the hidden trait of worlds inside the inner ring.', w - 28).forEach((l, i) => ctx.fillText(l, x + 14, y + 34 + i * 18));
  } else {
    // A portrait of the body read, in scan brackets, in the panel's lower right.
    const body = expedition.sector.bodies.find((b) => b.id === r.bodyId);
    if (body) {
      const px = x + w - 54;
      const py = y + h - 66;
      const pr = body.kind === 'star' || body.kind === 'pulsar' ? 16 : body.look?.rings ? 19 : 26;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x + w - 112, y + h - 124, 106, 96);
      ctx.clip();
      drawBody(ctx, body, px, py, pr, expedition.time);
      ctx.restore();
      ctx.strokeStyle = INK.scan;
      ctx.lineWidth = 1.5;
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const cx = px + sx * 44;
        const cy = py + sy * 40;
        ctx.beginPath();
        ctx.moveTo(cx - sx * 10, cy);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx, cy - sy * 10);
        ctx.stroke();
      }
    }
    ctx.font = font(11, { bold: true });
    ctx.fillStyle = INK.scan;
    ctx.fillText(r.kind, x + 14, y + 28);
    ctx.font = font(19, { italic: true, bold: true });
    ctx.fillStyle = INK.cream;
    ctx.fillText(r.title, x + 14, y + 50);
    ctx.font = font(13);
    ctx.fillStyle = INK.creamDim;
    let cy = y + 70;
    for (const line of r.lines) {
      ctx.fillText(line, x + 14, cy);
      cy += 17;
    }
    if (r.discovery) {
      const d = r.discovery;
      const color = RARITY[d.rarity].color;
      cy += 4;
      ctx.fillStyle = color;
      ctx.font = font(11, { bold: true });
      ctx.fillText(`◆ ${RARITY[d.rarity].label} DISCOVERY  ·  +${d.value}₡`, x + 14, cy);
      ctx.font = font(15, { bold: true });
      ctx.fillText(d.name, x + 14, cy + 19);
      ctx.font = font(12, { bold: true });
      ctx.fillStyle = INK.good;
      const effect = wrapText(ctx, d.effectText, w - 132);
      effect.forEach((l, i) => ctx.fillText(l, x + 14, cy + 37 + i * 15));
      if (r.lead) {
        // Where the find's data point: the next move it suggests.
        const ly = cy + 37 + effect.length * 15 + 10;
        ctx.fillStyle = INK.scan;
        ctx.font = font(13, { bold: true });
        ctx.fillText('◎ LEAD · A WONDER', x + 14, ly);
        ctx.font = font(12, { bold: true });
        ctx.fillStyle = INK.creamDim;
        ctx.fillText(`~${r.lead.dist} out to the ${r.lead.bearing}`, x + 14, ly + 17);
      }
    } else if (r.signal) {
      ctx.fillStyle = INK.scan;
      ctx.font = font(14, { bold: true });
      ctx.fillText('▼ SURFACE SIGNAL', x + 14, cy + 6);
      ctx.font = font(12, { bold: true });
      ctx.fillStyle = INK.creamDim;
      ctx.fillText(expedition.mode === 'surface' ? 'Drive the rover onto its ▼ beacon' : 'Orbit it and press L to land the rover', x + 14, cy + 24);
    } else {
      ctx.fillStyle = INK.creamDim;
      ctx.font = font(12, { italic: true });
      ctx.fillText('Nothing hidden here  ·  +8₡ survey data', x + 14, cy + 6);
      if (r.echo) {
        ctx.fillStyle = INK.scan;
        ctx.font = font(13, { bold: true });
        ctx.fillText(`◎ ${r.echo.strong ? 'STRONG ECHO' : 'FAINT ECHO'}`, x + 14, cy + 28);
        ctx.font = font(12, { bold: true });
        ctx.fillStyle = INK.creamDim;
        ctx.fillText(`${r.echo.strong ? 'A wonder' : 'A find'} ~${Math.round(r.echo.dist / 10) * 10} to the ${r.echo.bearing}`, x + 14, cy + 46);
      }
    }
  }
  ctx.font = font(11, { bold: true, mono: true });
  ctx.fillStyle = expedition.scanCooldown > 0 ? INK.goldDim : INK.scan;
  ctx.fillText(`${expedition.scanCooldown > 0 ? 'RECHARGING' : 'SCAN READY [E]'}  ·  RANGE ${Math.round(ranges.chart)}  ·  DEEP ${Math.round(ranges.deep)}`, x + 14, y + h - 12);
  ctx.restore();
}

function drawMinimap(ctx, expedition, x, y, w, h, time) {
  drawPanel(ctx, x, y, w, h, 'SECTOR CHART  [M]');
  drawSectorPlate(ctx, expedition, { x: x + 8, y: y + 14, w: w - 16, h: h - 22 }, time);
}

function contextPrompt(expedition) {
  const { docked, orbiting, ledger } = expedition;
  if (expedition.hazardNow) return { text: `⚠ ${expedition.hazardNow}: HULL TAKING DAMAGE`, color: INK.warn };
  if (expedition.strandedClock > 0) {
    const left = Math.max(1, Math.ceil(STRANDED_GRACE - expedition.strandedClock));
    const scanNow = expedition.scanCooldown > 0 ? 'SCAN RECHARGING' : '[E] SCAN FOR A FUEL FIND';
    return { text: `TANKS DRY  ·  ${scanNow}  ·  RESCUE BEACON LIT IN ${left}s`, color: INK.warn };
  }
  if (docked?.home && expedition.found.length > 0) return { text: 'DOCKED AT BEACON HOLLOW  ·  [R] FREE REFIT  ·  [ENTER] FILE THE SURVEY AND END', color: INK.good };
  if (docked?.home && expedition.plan) return { text: 'DOCKED AT BEACON HOLLOW  ·  [SPACE] CAST OFF ON THE PLOTTED COURSE', color: INK.good };
  if (docked?.home) return { text: 'DOCKED AT BEACON HOLLOW  ·  FREE REFIT [R]  ·  CLICK A WORLD TO PLOT A COURSE', color: INK.good };
  if (docked) return { text: `DOCKED AT ${docked.name.toUpperCase()}  ·  [R] REFUEL ${docked.fuelPrice}₡ & REPAIR ${docked.repairPrice}₡ PER POINT`, color: INK.good };
  // A course already plotted onward (the next stop of a voyage, say) goes at the end of the line.
  const turning = reRouting(expedition);
  const next = (!expedition.course || turning) && expedition.target;
  const onward = next ? `  ·  [SPACE] ${turning ? 'RE-ROUTE' : 'ON'} TO ${(next.body ? next.body.name : 'THE POINT').toUpperCase()}` : '';
  if (orbiting?.landable && ledger.fuel < LANDING_FUEL) return { text: `ORBITING ${orbiting.name.toUpperCase()}  ·  LANDING NEEDS ${LANDING_FUEL} FUEL  ·  [E] SCAN${onward}`, color: INK.warn };
  if (orbiting?.landable) return { text: `ORBITING ${orbiting.name.toUpperCase()}  ·  [L] LAND${onward ? '' : ' THE ROVER'}  ·  [E] SCAN${onward}`, color: INK.scan };
  if (orbiting) return { text: `ORBITING ${orbiting.name.toUpperCase()}  ·  [E] SCAN${onward}`, color: INK.scan };
  const held = expedition.hold && expedition.sector.bodies.find((b) => b.id === expedition.hold.bodyId);
  if (held && !expedition.course) return { text: `HOLDING OFF ${held.name.toUpperCase()}  ·  [E] SCAN THE SYSTEM  ·  ${onward ? onward.slice(5) : 'ANY THRUST KEY LETS GO'}`, color: INK.scan };
  if (turning) {
    const bound = expedition.course.plan.target.body;
    return { text: `UNDER WAY TO ${bound ? bound.name.toUpperCase() : 'A POINT'}${onward}  ·  [ESC] KEEP THE COURSE`, color: INK.gold };
  }
  if (ledger.fuel < 15) return { text: 'FUEL LOW: find a comet, skim a giant or dock at a station', color: INK.warn };
  return null;
}

function drawPrompt(ctx, expedition) {
  const prompt = contextPrompt(expedition);
  if (!prompt) return;
  ctx.save();
  // Docked, a second line offers a rumour: credits for knowing where a wonder lies.
  // Docked, a second line offers what credits buy besides fuel: a rumour, a bigger tank.
  if (expedition.docked && !expedition.hazardNow) {
    const credits = expedition.ledger.credits;
    const rumour = rumourPrice(expedition);
    const tank = tankPrice(expedition);
    const offers = [{ text: `[B] RUMOUR OF A WONDER ${rumour}₡`, ok: credits >= rumour }];
    if (tank !== null) offers.push({ text: `[U] TANK +${TANK_STEP} ${tank}₡`, ok: credits >= tank });
    const job = jobOffer(expedition);
    if (job) offers.push({ text: `[J] JOB: READ ${job.starName.toUpperCase()} +${job.pay}₡`, ok: true });
    ctx.font = font(12, { bold: true });
    const gap = '   ·   ';
    const ow = ctx.measureText(offers.map((o) => o.text).join(gap)).width + 20;
    const oy = LAYOUT.strip - 62;
    ctx.fillStyle = 'rgba(6,10,21,0.85)';
    ctx.fillRect(VIEW_W / 2 - ow / 2, oy, ow, 20);
    let ox = VIEW_W / 2 - ow / 2 + 10;
    offers.forEach((o, i) => {
      if (i) {
        ctx.fillStyle = INK.goldDim;
        ctx.fillText(gap, ox, oy + 14);
        ox += ctx.measureText(gap).width;
      }
      ctx.fillStyle = o.ok ? INK.scan : 'rgba(95,240,210,0.45)';
      ctx.fillText(o.text, ox, oy + 14);
      ox += ctx.measureText(o.text).width;
    });
  }
  ctx.font = font(15, { bold: true });
  const w = ctx.measureText(prompt.text).width + 30;
  const x = VIEW_W / 2 - w / 2;
  const y = LAYOUT.strip - 40;
  ctx.fillStyle = 'rgba(6,10,21,0.9)';
  ctx.fillRect(x, y, w, 28);
  ctx.strokeStyle = prompt.color;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, 27);
  ctx.fillStyle = prompt.color;
  ctx.textAlign = 'center';
  ctx.fillText(prompt.text, VIEW_W / 2, y + 19);
  ctx.restore();
}

/** The discovery callout: a card that pops in over the chart with a leader to the find. */
export function drawCallout(ctx, expedition, camera) {
  const c = expedition.callout;
  if (!c) return;
  const d = c.discovery;
  const color = RARITY[d.rarity].color;
  const appear = Math.min(1, c.t / 0.25);
  const fade = c.t > 4 ? Math.max(0, 1 - (c.t - 4) / 0.5) : 1;
  const { x, y, w, h } = calloutBox(Boolean(camera), Boolean(c.next));
  ctx.save();
  ctx.globalAlpha = fade;
  if (camera && expedition.mode === 'flight') {
    const p = worldToScreen(camera, c.x, c.y);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y + h);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 26 + Math.sin(c.t * 6) * 3, 0, Math.PI * 2);
    ctx.stroke();
  }
  const s = 0.85 + appear * 0.15;
  ctx.translate(x + w / 2, y + h / 2);
  ctx.scale(s, s);
  ctx.translate(-(x + w / 2), -(y + h / 2));
  const glow = ctx.createRadialGradient(x + w / 2, y + h / 2, 10, x + w / 2, y + h / 2, w * 0.7);
  glow.addColorStop(0, 'rgba(255,220,150,0.18)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - 60, y - 40, w + 120, h + 80);
  ctx.fillStyle = 'rgba(8,12,24,0.95)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 6.5, y + 6.5, w - 13, h - 13);
  ctx.textAlign = 'center';
  ctx.font = font(13, { bold: true });
  ctx.fillStyle = color;
  ctx.fillText(`✦  DISCOVERY  ·  ${RARITY[d.rarity].label}  ✦`, x + w / 2, y + 28);
  ctx.font = font(27, { bold: true, italic: true });
  ctx.fillStyle = INK.cream;
  ctx.fillText(d.name, x + w / 2, y + 62);
  ctx.font = font(14, { bold: true });
  ctx.fillStyle = INK.good;
  ctx.fillText(d.effectText, x + w / 2, y + 88);
  // What it changes for the next move, on a slip of its own.
  const next = c.next;
  if (next) {
    ctx.font = font(13, { bold: true, mono: true });
    const nw = ctx.measureText(`▶ ${next}`).width + 20;
    ctx.fillStyle = hexAlpha(INK.scan, 0.14);
    ctx.fillRect(x + w / 2 - nw / 2, y + 98, nw, 22);
    ctx.fillStyle = INK.scan;
    ctx.fillText(`▶ ${next}`, x + w / 2, y + 114);
  }
  ctx.font = font(13, { italic: true });
  ctx.fillStyle = INK.creamDim;
  ctx.fillText(`on ${c.body.name}  ·  +${d.value}₡  ·  entered in the captain's log`, x + w / 2, y + (next ? 138 : 110));
  ctx.restore();
}

export function drawControlsStrip(ctx, text) {
  ctx.save();
  ctx.fillStyle = 'rgba(6,10,21,0.95)';
  ctx.fillRect(0, LAYOUT.strip, VIEW_W, VIEW_H - LAYOUT.strip);
  ctx.strokeStyle = INK.panelEdge;
  ctx.beginPath();
  ctx.moveTo(0, LAYOUT.strip + 0.5);
  ctx.lineTo(VIEW_W, LAYOUT.strip + 0.5);
  ctx.stroke();
  ctx.font = font(13, { bold: true });
  ctx.fillStyle = INK.gold;
  ctx.textAlign = 'center';
  ctx.fillText(text, VIEW_W / 2, LAYOUT.strip + 19);
  ctx.restore();
}

export const FLIGHT_CONTROLS = 'CLICK plot course  ·  SHIFT+CLICK add a stop  ·  SPACE engage  ·  F burn/drift  ·  W A S D thrust  ·  E scan  ·  L land  ·  R refuel  ·  G home  ·  M chart  ·  C codex  ·  H help';

/** Draws the whole flight HUD over the chart. */
export function drawFlightHud(ctx, expedition, camera, time) {
  const { left, right } = LAYOUT;
  drawLogPanel(ctx, expedition.log, left.x, 78, left.w, 438);
  drawLedgerPanel(ctx, expedition, left.x, 530, left.w, 232);
  drawRouteCard(ctx, expedition, right.x, 78, right.w, 176);
  drawReadout(ctx, expedition, right.x, 268, right.w, 236);
  drawMinimap(ctx, expedition, right.x, 518, right.w, 244, time);
  drawTopBar(ctx, expedition);
  drawPrompt(ctx, expedition);
  drawCallout(ctx, expedition, camera);
  drawControlsStrip(ctx, FLIGHT_CONTROLS);
}

export { discoveryById };
