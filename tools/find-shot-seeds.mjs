// Searches seeds for good screenshot moments, by playing the autopilot captain headless:
// a rare-or-better orbital find made with the tank part-empty (the cover), a landing that
// reaches an uncommon-or-better surface find (the surface shot) and a strong finished run
// (the result). Run: node tools/find-shot-seeds.mjs [from] [to]
import { createExpedition, stepExpedition, wondersFound } from '../game/src/expedition.js';
import { createCaptain, captainControls } from '../game/src/autopilot-captain.js';
import { RARITY, discoveryById } from '../game/src/discovery-table.js';

const from = Number(process.argv[2] ?? 1);
const to = Number(process.argv[3] ?? 30);
const DT = 1 / 30;

for (let seed = from; seed <= to; seed++) {
  const e = createExpedition(seed);
  const c = createCaptain();
  const covers = [];
  const surfaces = [];
  let guard = 0;
  while (!e.ending && guard++ < 60000) {
    stepExpedition(e, DT, captainControls(e, c, DT));
    e.events.length = 0;
    const call = e.callout;
    if (call && call.t === 0) {
      const rank = RARITY[call.discovery.rarity].rank;
      if (e.mode === 'flight' && rank >= 2) covers.push(`${call.discovery.id}@D${Math.floor(e.ledger.day)} f${Math.round(e.ledger.fuel)} n${e.found.length}`);
      if (e.mode === 'surface' && rank >= 1) surfaces.push(`${call.discovery.id}@D${Math.floor(e.ledger.day)} n${e.found.length}`);
    }
  }
  const end = e.ending;
  console.log(`seed ${String(seed).padStart(3)}  ${end ? `${end.reason.padEnd(8)} ${end.grade} ${String(end.score).padStart(4)}` : 'no end'}  finds ${e.found.length} wonders ${wondersFound(e)}`);
  if (covers.length) console.log(`    cover:   ${covers.join(', ')}`);
  if (surfaces.length) console.log(`    surface: ${surfaces.join(', ')}`);
}

export { discoveryById };
