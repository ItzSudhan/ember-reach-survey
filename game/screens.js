// Full-screen pages: the title with the HOW TO PLAY card, the help overlay, the codex of the
// 24 discoveries, the whole-sector chart (M) and the expedition result with score, grade,
// the route flown and every find.
import { INK, font, drawPanel, wrapText } from './palette.js';
import { DISCOVERIES, RARITY, DISCOVERY_COUNT, CONTRACT_WONDERS, discoveryById } from './discovery-table.js';
import { TIER_BANDS } from './sector-generator.js';
import { drawSectorPlate } from './sector-plate.js';
import { VIEW_W, VIEW_H } from './chart-camera.js';
import { drawLogPanel, drawControlsStrip } from './hud.js';
import { wondersFound, chartedCount, leadsRunDown } from './expedition.js';
import { drawShip } from './ship-painter.js';
import { drawBody, hexAlpha } from './planet-painter.js';

export const HOW_TO_PLAY = [
  ['PLOT', 'Point at a world to see its fuel price; click it (or a station, a point, an edge chevron, a star on the sector chart M). The planner prices the trip before you commit: fuel, days, hull lost to hazards, and whether you could still get home. SHIFT+CLICK chains stops into a voyage priced end to end; a pick made under way is priced as a re-route.'],
  ['BURN OR DRIFT', 'BURN is fast and thirsty, DRIFT slow and frugal. F switches, SPACE engages, holding T hurries the clock along the way. The two rings round the LARK show how far the tank reaches in each.'],
  ['SCAN', 'E sends a pulse. The wave charts what it touches; worlds inside the inner ring give up their hidden trait and their discovery. A plain world may hear an ECHO: a teal wedge where an unread find lies.'],
  ['DISCOVER', 'Finds change the next move: comet ice and gas skims refill the tank and widen the range ring, buoys and arks chart hidden worlds, the Veil Lens opens the nebula wall, and the richest finds hold a lead toward the next wonder. The codex (C) tells where the rest lie and what each would pay.'],
  ['LAND', 'A ▼ SURFACE SIGNAL means the find is on the ground: orbit, press L, drive the rover onto the beacons, return to the pad and lift off.'],
  ['SURVIVE', 'Dock at stations and spend credits: R refuels and repairs, U fits a bigger tank, B buys a rumour of a wonder, J takes a survey job (pay for reading a star). Ion storms, debris, star heat and the Veil eat hull. Fly by hand with W A S D.'],
  ['THE CONTRACT', 'Chart 6 wonders (rare or legendary) and dock at Beacon Hollow before Day 45 (G plots the way home), then press ENTER to file the survey. The clock runs in flight; P, M, C and H stop it while you think.'],
  ['THE SCORE', 'Finds pay by rarity; charted bodies, the contract, days to spare and fuel and hull brought home add to it. Lost or late, you keep only part of the finds. Grades run S to D.'],
];

function dim(ctx, alpha = 0.78) {
  ctx.fillStyle = `rgba(4,7,15,${alpha})`;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
}

/** The how-to-play card at (x, y), `w` wide and at least `h` tall (taller if its text needs it). */
function drawHowTo(ctx, x, y, w, h) {
  ctx.save();
  ctx.font = font(14);
  const rows = HOW_TO_PLAY.map(([head, body]) => ({ head, lines: wrapText(ctx, body, w - 160) }));
  const needed = 34 + rows.reduce((s, r) => s + Math.max(1, r.lines.length) * 18 + 12, 0) - 4;
  drawPanel(ctx, x, y, w, Math.max(h, needed), 'HOW TO PLAY');
  let cy = y + 34;
  for (const { head, lines } of rows) {
    ctx.font = font(13, { bold: true });
    ctx.fillStyle = INK.gold;
    ctx.fillText(head, x + 18, cy);
    ctx.font = font(14);
    ctx.fillStyle = INK.cream;
    lines.forEach((l, i) => ctx.fillText(l, x + 140, cy + i * 18));
    cy += Math.max(1, lines.length) * 18 + 12;
  }
  ctx.restore();
}

/** best: { grade, score } of the best survey filed on this sector in this browser, or null. */
export function drawTitle(ctx, seed, time, best = null) {
  dim(ctx, 0.55);
  ctx.save();
  // The chart behind the masthead sinks further, so the name reads clean.
  const shade = ctx.createLinearGradient(0, 40, 0, 240);
  shade.addColorStop(0, 'rgba(6,10,21,0.75)');
  shade.addColorStop(0.75, 'rgba(6,10,21,0.6)');
  shade.addColorStop(1, 'rgba(6,10,21,0)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 40, VIEW_W, 200);
  ctx.textAlign = 'center';
  ctx.font = font(15, { bold: true });
  ctx.fillStyle = INK.goldDim;
  ctx.fillText('A   S U R V E Y   O F   T H E   U N C H A R T E D', VIEW_W / 2, 92);
  ctx.font = font(60, { bold: true });
  const titleW = ctx.measureText('Atlas of the Ember Reach').width;
  ctx.fillStyle = INK.cream;
  ctx.shadowColor = 'rgba(255,180,80,0.5)';
  ctx.shadowBlur = 24;
  ctx.fillText('Atlas of the Ember Reach', VIEW_W / 2, 158);
  ctx.shadowBlur = 0;
  ctx.strokeStyle = INK.gold;
  ctx.beginPath();
  ctx.moveTo(VIEW_W / 2 - 300, 180);
  ctx.lineTo(VIEW_W / 2 + 300, 180);
  ctx.stroke();
  ctx.font = font(18, { italic: true });
  ctx.fillStyle = INK.creamDim;
  ctx.fillText('Fly the survey cutter LARK past the edge of the known chart. Every route has a price.', VIEW_W / 2, 210);
  ctx.restore();
  // The LARK climbs in from the left, its nose clear of the first letter.
  drawShip(ctx, { angle: -0.25, flame: 0.9, retro: 0 }, VIEW_W / 2 - titleW / 2 - 52, 136, 64, time, 'burn');
  drawHowTo(ctx, 190, 246, 900, 430);
  ctx.save();
  ctx.textAlign = 'center';
  const blink = 0.6 + Math.sin(time * 3) * 0.4;
  ctx.font = font(22, { bold: true });
  ctx.fillStyle = `rgba(224,187,108,${blink})`;
  ctx.fillText('PRESS ENTER OR CLICK TO CAST OFF', VIEW_W / 2, 716);
  ctx.font = font(14, { mono: true });
  ctx.fillStyle = INK.creamDim;
  const record = best ? `   ·   best here: ${best.grade} ${best.score}` : '';
  ctx.fillText(`sector seed ${seed}${record}   ·   ← → choose another sector`, VIEW_W / 2, 744);
  ctx.restore();
  drawControlsStrip(ctx, 'ENTER cast off  ·  ← → sector seed  ·  in flight: H how to play  ·  C codex  ·  M sector chart  ·  P pause');
}

export function drawHelpOverlay(ctx) {
  dim(ctx);
  // A solid card under the panel, so no chart lettering shows through the rules.
  ctx.fillStyle = 'rgba(7,11,22,0.96)';
  ctx.fillRect(190, 150, 900, 430);
  drawHowTo(ctx, 190, 150, 900, 430);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = font(16, { bold: true });
  ctx.fillStyle = INK.gold;
  ctx.fillText('PRESS H OR ESC TO RETURN TO THE CHART', VIEW_W / 2, 620);
  ctx.restore();
}

function regionOf(d) {
  return TIER_BANDS[d.tier].name;
}

// How a rumour names the kind of body a find is carried by.
const HOST_WORDS = {
  comet: 'a comet', derelict: 'a derelict', ice: 'an ice world', gas: 'a gas giant', rocky: 'a rocky world',
  ocean: 'an ocean world', hot: 'a scorched world', buoy: 'a drifting buoy', eddy: 'a time eddy', spindle: 'a crystal spindle',
  rogue: 'a starless rogue', pulsar: 'a pulsar', engine: 'a vast machine', orrery: 'a vast machine',
};

/** What an uncharted find would pay, in a word or two, from its effect. */
function rumouredPay(d) {
  const e = d.effect;
  if (e.maxFuel) return 'A BIGGER TANK';
  if (e.unlockVeil) return 'A WAY THROUGH THE VEIL';
  if (e.reveal) return e.hull ? 'HULL AND A STAR MAP' : e.reveal > 20 ? 'THE WHOLE MAP' : 'A STAR MAP';
  if (e.fuel) return 'FUEL';
  if (e.hull) return 'HULL PLATING';
  if (e.scanRange) return 'A LONGER SCAN';
  if (e.days) return 'DAYS BACK';
  if (e.lead) return `${d.value}₡ AND A LEAD`;
  return `${d.value}₡ OF DATA`;
}

/** The codex: all 24 discoveries, found ones in full, the rest as rumours with a hint. */
export function drawCodex(ctx, expedition) {
  dim(ctx, 1);
  ctx.save();
  ctx.font = font(40, { bold: true });
  ctx.fillStyle = INK.cream;
  ctx.fillText('Codex of Discoveries', 28, 54);
  const titleW = ctx.measureText('Codex of Discoveries').width;
  ctx.font = font(15, { bold: true, mono: true });
  ctx.fillStyle = INK.scan;
  ctx.fillText(`DISCOVERED ${expedition.found.length} / ${DISCOVERY_COUNT}  ·  WONDERS ${wondersFound(expedition)} / ${CONTRACT_WONDERS}  ·  CHARTED ${chartedCount(expedition)} BODIES`, 28 + titleW + 24, 50);
  ctx.restore();
  const cols = 4;
  const cw = 228;
  const ch = 110;
  const gx = 30;
  const gy = 76;
  DISCOVERIES.forEach((d, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = gx + col * (cw + 8);
    const y = gy + row * (ch + 4);
    const f = expedition.found.find((ff) => ff.id === d.id);
    const color = RARITY[d.rarity].color;
    ctx.save();
    ctx.fillStyle = f ? 'rgba(14,20,38,0.95)' : 'rgba(10,14,26,0.8)';
    ctx.fillRect(x, y, cw, ch);
    ctx.strokeStyle = f ? color : 'rgba(224,187,108,0.25)';
    ctx.lineWidth = f ? 2 : 1;
    ctx.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
    ctx.font = font(10, { bold: true });
    ctx.fillStyle = color;
    ctx.fillText(`${RARITY[d.rarity].label}${RARITY[d.rarity].wonder ? ' · WONDER' : ''}`, x + 10, y + 16);
    ctx.textAlign = 'right';
    ctx.fillStyle = INK.goldDim;
    ctx.fillText(`#${String(i + 1).padStart(2, '0')}`, x + cw - 10, y + 16);
    ctx.textAlign = 'left';
    // The host world's portrait in the card's corner (a dashed blank while still uncharted).
    const px = x + cw - 32;
    const py = y + ch - 32;
    const host = f ? expedition.sector.bodies.find((b) => b.id === f.bodyId) : null;
    if (host) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x + cw - 72, y + 44, 70, ch - 46);
      ctx.clip();
      const stellar = host.kind === 'star' || host.kind === 'pulsar';
      drawBody(ctx, host, px, py, stellar ? 10 : host.look?.rings ? 13 : 18, expedition.time);
      ctx.restore();
    } else {
      ctx.strokeStyle = 'rgba(243,231,200,0.18)';
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.arc(px, py, 16, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (f) {
      ctx.font = font(15, { bold: true, italic: true });
      ctx.fillStyle = INK.cream;
      ctx.fillText(d.name, x + 10, y + 36);
      ctx.font = font(11, { bold: true });
      ctx.fillStyle = INK.good;
      wrapText(ctx, d.effectText, cw - 76).slice(0, 3).forEach((l, k) => ctx.fillText(l, x + 10, y + 54 + k * 14));
      ctx.font = font(11, { italic: true });
      ctx.fillStyle = INK.creamDim;
      const where = host && host.name !== d.name && host.name.length < 14 ? ` · ${host.name}` : '';
      ctx.fillText(`Day ${Math.floor(f.day)}${where} · +${d.value}₡`, x + 10, y + ch - 10);
    } else {
      ctx.font = font(15, { bold: true });
      ctx.fillStyle = 'rgba(243,231,200,0.35)';
      ctx.fillText('? ? ?  uncharted', x + 10, y + 38);
      ctx.font = font(11, { italic: true });
      ctx.fillStyle = 'rgba(243,231,200,0.5)';
      ctx.fillText(`Rumoured in ${regionOf(d).toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())}`, x + 10, y + 60);
      // What the rumour says to look for, and what the find would pay: enough to plan by.
      ctx.fillText(`${d.where === 'surface' ? 'Land on' : 'Scan'} ${HOST_WORDS[d.host] ?? d.host}`, x + 10, y + 76);
      ctx.font = font(11, { bold: true });
      ctx.fillStyle = hexAlpha(INK.good, 0.6);
      ctx.fillText(`PAYS ${rumouredPay(d)}`, x + 10, y + ch - 10);
    }
    ctx.restore();
  });
  drawLogPanel(ctx, expedition.log, 980, 86, 286, 670);
  drawControlsStrip(ctx, 'C or ESC return to the chart  ·  found discoveries show their effect; the rest, where to look and what they would pay');
}

/** The whole sector at once, with a legend, beside the captain's log so far. */
export function drawChartOverlay(ctx, expedition, time) {
  // Solid, as are the codex and the results: through a lighter dim the HUD's lettering shows
  // behind the log and the key.
  dim(ctx, 1);
  ctx.save();
  ctx.font = font(40, { bold: true });
  ctx.fillStyle = INK.cream;
  ctx.fillText('Sector Chart', 28, 50);
  const titleW = ctx.measureText('Sector Chart').width;
  ctx.font = font(14, { italic: true });
  ctx.fillStyle = INK.creamDim;
  ctx.fillText('The further from Beacon Hollow, the rarer the finds. The Veil guards the Outer Reach.', 28 + titleW + 22, 46);
  ctx.font = font(14, { bold: true, mono: true });
  ctx.fillStyle = INK.scan;
  ctx.textAlign = 'right';
  ctx.fillText(`DAY ${Math.floor(expedition.ledger.day)} · ${expedition.found.length} / ${DISCOVERY_COUNT} FOUND`, 1252, 46);
  ctx.restore();
  drawPanel(ctx, CHART_PLATE.x - 10, CHART_PLATE.y - 10, CHART_PLATE.w + 20, CHART_PLATE.h + 20, null);
  drawSectorPlate(ctx, expedition, CHART_PLATE, time, { detail: true });
  drawChartKey(ctx, expedition, 20, 652, 934, 114);
  drawLogPanel(ctx, expedition.log, 966, 66, 294, 700);
  drawControlsStrip(ctx, 'CLICK a star, station or point to plot  ·  SHIFT+CLICK add a stop  ·  BACKSPACE take it back  ·  M or ESC return');
}

/** Where the sector chart (M) draws its plate: main.js turns clicks on it into courses. */
export const CHART_PLATE = { x: 30, y: 76, w: 914, h: 552 };

/** The plate's key, drawn with the plate's own marks, and the voyage so far in figures. */
function drawChartKey(ctx, expedition, x, y, w, h) {
  drawPanel(ctx, x, y, w, h, 'KEY');
  const L = expedition.ledger;
  ctx.save();
  ctx.font = font(13, { bold: true });
  ctx.textBaseline = 'middle';
  const row = y + 38;
  let cx = x + 20;
  const item = (draw, text) => {
    draw(cx, row);
    ctx.fillStyle = INK.cream;
    ctx.fillText(text, cx + 30, row);
    cx += 30 + ctx.measureText(text).width + 22;
  };
  item((ix, iy) => {
    ctx.strokeStyle = INK.gold;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(ix, iy);
    ctx.lineTo(ix + 22, iy);
    ctx.stroke();
  }, 'Route flown');
  item((ix, iy) => {
    ['common', 'uncommon', 'rare', 'legendary'].forEach((r, k) => {
      ctx.strokeStyle = RARITY[r].color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ix + 3 + k * 6, iy, 5, 0, Math.PI * 2);
      ctx.stroke();
    });
  }, 'Find, by rarity');
  item((ix, iy) => {
    ctx.strokeStyle = INK.good;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(ix + 6, iy - 5, 10, 10);
  }, 'Station');
  item((ix, iy) => {
    ctx.fillStyle = hexAlpha(INK.scan, 0.3);
    ctx.strokeStyle = INK.scan;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(ix, iy + 8);
    ctx.lineTo(ix + 24, iy - 8);
    ctx.lineTo(ix + 24, iy + 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }, 'Echo or lead');
  item((ix, iy) => {
    ctx.fillStyle = 'rgba(130,190,230,0.35)';
    ctx.beginPath();
    ctx.arc(ix + 11, iy, 9, 0, Math.PI * 2);
    ctx.fill();
  }, 'Storm or debris: hull');
  item((ix, iy) => {
    ctx.fillStyle = 'rgba(170,80,200,0.6)';
    ctx.fillRect(ix + 4, iy - 9, 14, 18);
  }, 'The Veil');
  // The voyage so far, in figures.
  ctx.font = font(14, { bold: true, mono: true });
  ctx.fillStyle = INK.goldDim;
  const figures = [
    `FLOWN ${Math.round(L.distance.burn)} BURN · ${Math.round(L.distance.drift)} DRIFT`,
    `FUEL BURNED ${Math.round(L.fuelBurned)}`,
    `HULL LOST ${Math.round(L.hullLost)}`,
    `WONDERS ${wondersFound(expedition)} / ${CONTRACT_WONDERS}`,
  ];
  ctx.fillText(figures.join('   ·   '), x + 20, y + h - 26);
  ctx.restore();
}

const ENDING_TITLE = {
  returned: 'Survey Filed at Beacon Hollow',
  late: 'Contract Lapsed: Day 45 Passed',
  lost: 'Hull Breached: Black Box Recovered',
  stranded: 'Tanks Dry: Adrift in the Reach',
};

/** The results screen: grade, score lines, route flown and every find. */
export function drawResults(ctx, expedition, time, { newBest = false, reveal = 1 } = {}) {
  const end = expedition.ending;
  // `reveal` runs 0 → 1 as the screen opens: the score lines tick in one by one while the
  // points count up, then the grade lands. A still frame (reveal 1) shows it all.
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const tally = 1 - (1 - clamp01(reveal / 0.75)) ** 3;
  const gradeIn = clamp01((reveal - 0.72) / 0.2);
  dim(ctx, 1);
  ctx.save();
  ctx.font = font(15, { bold: true });
  ctx.fillStyle = INK.goldDim;
  ctx.fillText('EXPEDITION RESULT', 30, 26);
  if (newBest) {
    ctx.fillStyle = RARITY.legendary.color;
    ctx.fillText(`✦ BEST SURVEY OF SECTOR ${expedition.seed} SO FAR`, 220, 26);
  }
  ctx.font = font(44, { bold: true });
  ctx.fillStyle = end.reason === 'returned' ? INK.cream : INK.warn;
  ctx.fillText(ENDING_TITLE[end.reason], 28, 72);
  ctx.restore();

  drawPanel(ctx, 20, 100, 400, 400, 'SURVEY SCORE');
  ctx.save();
  if (gradeIn > 0) {
    // The grade stamps down: it lands a little large and settles.
    ctx.save();
    const k = 1 + 0.35 * (1 - gradeIn) ** 2;
    ctx.translate(68, 178);
    ctx.scale(k, k);
    ctx.globalAlpha = gradeIn;
    ctx.font = font(96, { bold: true });
    ctx.fillStyle = end.grade === 'S' || end.grade === 'A' ? RARITY.legendary.color : INK.cream;
    ctx.fillText(end.grade, -28, 32);
    ctx.restore();
  }
  ctx.font = font(40, { bold: true, mono: true });
  ctx.fillStyle = INK.cream;
  ctx.fillText(String(Math.round(end.score * tally)), 150, 170);
  ctx.font = font(13, { bold: true });
  ctx.fillStyle = INK.goldDim;
  ctx.fillText('POINTS', 152, 194);
  if (gradeIn > 0) {
    ctx.globalAlpha = gradeIn;
    ctx.font = font(13, { italic: true });
    ctx.fillStyle = INK.creamDim;
    ctx.fillText(end.next ? `${end.next.short} short of ${'SA'.includes(end.next.grade) ? 'an' : 'a'} ${end.next.grade}` : 'The top grade', 152, 214);
    ctx.globalAlpha = 1;
  }
  ctx.font = font(14, { mono: true });
  end.lines.forEach((l, i) => {
    const y = 248 + i * 24;
    ctx.globalAlpha = clamp01(reveal * 9 - i);
    ctx.fillStyle = INK.creamDim;
    ctx.fillText(l.label, 40, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = l.value > 0 ? INK.good : 'rgba(243,231,200,0.4)';
    ctx.fillText(`+${l.value}`, 400, y);
    ctx.textAlign = 'left';
  });
  ctx.globalAlpha = 1;
  ctx.font = font(13, { italic: true });
  ctx.fillStyle = INK.creamDim;
  const L = expedition.ledger;
  const jobs = expedition.jobsDone ? ` · ${expedition.jobsDone} job${expedition.jobsDone > 1 ? 's' : ''} done` : '';
  ctx.fillText(`Day ${Math.floor(end.day)} · ${Math.round(L.fuelBurned)} fuel burned · ${Math.round(L.hullLost)} hull lost${jobs}`, 40, 368);
  ctx.fillText(`Flown: ${Math.round(L.distance.burn)} on BURN, ${Math.round(L.distance.drift)} on DRIFT`, 40, 385);
  const leads = leadsRunDown(expedition);
  if (end.keep < 1) ctx.fillText(`Only ${Math.round(end.keep * 100)}% of the find value reached home.`, 40, 402);
  else if (leads.given) ctx.fillText(`Leads: ${leads.followed} of ${leads.given} run down to their wonder.`, 40, 402);
  ctx.restore();
  drawVoyageGraph(ctx, expedition, 40, 428, 360, 56);

  drawPanel(ctx, 436, 100, 824, 400, 'ROUTE TRAVELLED');
  drawSectorPlate(ctx, expedition, { x: 446, y: 112, w: 804, h: 380 }, time, { detail: true });

  drawPanel(ctx, 20, 520, 830, 236, `FINDS  ${expedition.found.length} / ${DISCOVERY_COUNT}`);
  if (!drawTurningPoints(ctx, expedition, 866, 520, 394, 236)) drawLogPanel(ctx, expedition.log, 866, 520, 394, 236);
  ctx.save();
  const finds = expedition.found.map((f) => ({ f, d: discoveryById(f.id) })).sort((a, b) => RARITY[b.d.rarity].rank - RARITY[a.d.rarity].rank);
  finds.slice(0, 14).forEach(({ f, d }, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = 40 + col * 405;
    const y = 548 + row * 29;
    ctx.fillStyle = RARITY[d.rarity].color;
    ctx.beginPath();
    ctx.moveTo(x, y - 5);
    ctx.lineTo(x + 6, y + 1);
    ctx.lineTo(x, y + 7);
    ctx.lineTo(x - 6, y + 1);
    ctx.fill();
    ctx.font = font(15, { bold: true, italic: true });
    ctx.fillText(d.name, x + 14, y + 6);
    ctx.font = font(12, { mono: true });
    ctx.fillStyle = INK.creamDim;
    ctx.fillText(`D${Math.floor(f.day)} +${d.value}₡`, x + 300, y + 6);
  });
  if (finds.length === 0) {
    ctx.font = font(16, { italic: true });
    ctx.fillStyle = INK.creamDim;
    ctx.fillText('No discoveries were logged on this run.', 40, 570);
  }
  ctx.restore();
  drawControlsStrip(ctx, 'ENTER new expedition on the next sector  ·  R fly this sector again  ·  C codex');
}

/**
 * Fuel and hull across the 45 days of the contract, from the route's own record, with a mark
 * on the day line for each find: the climbs in the fuel line are refits and finds that paid.
 */
function drawVoyageGraph(ctx, expedition, x, y, w, h) {
  const L = expedition.ledger;
  const points = [...expedition.track.filter((t) => t.fuel !== undefined), { day: L.day, fuel: L.fuel, hull: L.hull }];
  const topFuel = Math.max(L.maxFuel, ...points.map((p) => p.fuel));
  const X = (day) => x + ((Math.min(day, L.dayLimit) - 1) / (L.dayLimit - 1)) * w;
  const Y = (v) => y + h - 3 - v * (h - 6);
  ctx.save();
  ctx.fillStyle = 'rgba(224,187,108,0.06)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = INK.goldFaint;
  ctx.lineWidth = 1;
  for (let d = 5; d < L.dayLimit; d += 5) {
    ctx.beginPath();
    ctx.moveTo(X(d), y);
    ctx.lineTo(X(d), y + h);
    ctx.stroke();
  }
  const line = (key, scale, color, width) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(X(p.day), Y(p[key] / scale)) : ctx.moveTo(X(p.day), Y(p[key] / scale))));
    ctx.stroke();
  };
  line('hull', L.maxHull, 'rgba(243,231,200,0.45)', 1.2);
  line('fuel', topFuel, INK.burn, 1.8);
  for (const f of expedition.found) {
    const d = discoveryById(f.id);
    const fx = X(f.day);
    ctx.fillStyle = RARITY[d.rarity].color;
    ctx.beginPath();
    ctx.moveTo(fx, y + h - 4);
    ctx.lineTo(fx + 4, y + h);
    ctx.lineTo(fx, y + h + 4);
    ctx.lineTo(fx - 4, y + h);
    ctx.fill();
  }
  // The key sits above the plot, clear of the lines.
  ctx.font = font(10, { bold: true });
  ctx.fillStyle = INK.burn;
  ctx.fillText('— FUEL', x, y - 5);
  ctx.fillStyle = 'rgba(243,231,200,0.6)';
  ctx.fillText('— HULL', x + 50, y - 5);
  ctx.fillStyle = INK.goldDim;
  ctx.textAlign = 'right';
  ctx.fillText(`DAY 1 TO ${L.dayLimit}  ·  ◆ A FIND`, x + w, y - 5);
  ctx.restore();
}

/** Short words for what a find gave, e.g. "+30 FUEL · SCAN +90". */
function gainTag(gain) {
  const parts = [];
  if (gain.veil) parts.push('VEIL OPENED');
  if (gain.tank) parts.push(`TANK +${gain.tank}`);
  if (gain.fuel) parts.push(`+${gain.fuel} FUEL`);
  if (gain.hull) parts.push(`+${gain.hull} HULL`);
  if (gain.scan) parts.push(`SCAN +${gain.scan}`);
  if (gain.reveal) parts.push(`${gain.reveal} CHARTED`);
  if (gain.days) parts.push(`${gain.days} DAYS BACK`);
  return parts.join(' · ');
}

/**
 * The finds that changed the voyage (fuel, hull, range, the Veil, the chart, a lead the survey
 * ran down to its wonder) in day order,
 * with the day the contract was met and the sum of what the finds paid back.
 * Returns false when no find changed anything, so the caller shows the log instead.
 */
function drawTurningPoints(ctx, expedition, x, y, w, h) {
  // A lead counts when the survey went on to find the wonder it pointed at.
  const ranDown = (lead) => {
    const host = lead && expedition.sector.bodies.find((b) => b.id === lead.hostId);
    return host && expedition.found.some((f) => f.id === host.discoveryId);
  };
  const tagOf = (gain) => [gainTag(gain), ranDown(gain.lead) && `LEAD ${gain.lead.bearing} → FOUND`].filter(Boolean).join(' · ');
  const rows = expedition.found
    .filter((f) => f.gain && tagOf(f.gain))
    .map((f) => ({ day: f.day, d: discoveryById(f.id), tag: tagOf(f.gain) }));
  if (rows.length === 0) return false;
  const met = expedition.log.entries.find((e) => e.text.startsWith('Contract met'));
  if (met) rows.push({ day: met.day + 0.01, contract: true, tag: `${CONTRACT_WONDERS} OF ${CONTRACT_WONDERS}` });
  rows.sort((a, b) => a.day - b.day);
  const total = { fuel: 0, hull: 0, reveal: 0 };
  for (const f of expedition.found) for (const k of Object.keys(total)) total[k] += f.gain?.[k] ?? 0;

  drawPanel(ctx, x, y, w, h, 'FINDS THAT CHANGED THE ROUTE');
  ctx.save();
  const shown = rows.slice(0, 9);
  const step = Math.min(25, (h - 70) / Math.max(1, shown.length - 1));
  shown.forEach((r, i) => {
    const ry = y + 34 + i * step;
    ctx.font = font(11, { bold: true, mono: true });
    ctx.fillStyle = INK.goldDim;
    ctx.fillText(`D${String(Math.floor(r.day)).padStart(2, '0')}`, x + 14, ry);
    ctx.font = font(12, { bold: true, mono: true });
    ctx.textAlign = 'right';
    ctx.fillStyle = r.contract ? RARITY.legendary.color : INK.good;
    ctx.fillText(r.tag, x + w - 14, ry);
    const tagW = ctx.measureText(r.tag).width;
    ctx.textAlign = 'left';
    const name = r.contract ? 'Contract met' : r.d.name;
    const room = w - 48 - 14 - tagW - 12;
    let size = 14;
    ctx.font = font(size, { bold: true, italic: true });
    while (size > 10 && ctx.measureText(name).width > room) ctx.font = font(--size, { bold: true, italic: true });
    ctx.fillStyle = r.contract ? RARITY.legendary.color : RARITY[r.d.rarity].color;
    ctx.fillText(name, x + 48, ry);
  });
  ctx.font = font(12, { italic: true });
  ctx.fillStyle = INK.creamDim;
  const more = rows.length > shown.length ? ` (+${rows.length - shown.length} more)` : '';
  const paid = [total.fuel && `${total.fuel} fuel`, total.hull && `${total.hull} hull`, total.reveal && `${total.reveal} worlds charted`].filter(Boolean).join(', ');
  ctx.fillText(paid ? `Finds paid back ${paid}.${more}` : more.trim(), x + 14, y + h - 14);
  ctx.restore();
  return true;
}
