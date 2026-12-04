// Renders every scene in shots.json in real headless Chrome at 1280x800 and writes each as a
// JPEG under screenshots/, lowering the quality until it fits the 256 KiB cap. Fails on any
// console error. Run: node tools/take-shots.mjs [scene-name ...]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './chrome-cdp.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const shots = JSON.parse(readFileSync(join(root, 'shots.json'), 'utf8'));
const only = process.argv.slice(2);
const CAP = 256 * 1024;
mkdirSync(join(root, 'screenshots'), { recursive: true });

const chrome = await launch();
let failed = false;
let page = null;
try {
  // One tab for every shot: each new tab pays the software GPU's warm-up again.
  // A loaded machine can stall Chrome's DevTools link now and then: a shot that times out is
  // tried again in a fresh tab (the render itself is deterministic, so a retry is the same picture).
  async function capture(shot) {
    if (page) {
      page.errors.length = 0;
      await page.goto(shot.query);
    } else page = await chrome.open(shot.query);
    await page.waitFor('document.body.dataset.ready === "yes"', 60000);
    await chrome.sleep(200);
    let quality = 92;
    let bytes = await page.jpeg(quality);
    while (bytes.length > CAP && quality > 40) {
      quality -= 4;
      bytes = await page.jpeg(quality);
    }
    return { bytes, quality };
  }
  for (const shot of shots) {
    if (only.length && !only.some((o) => shot.name.includes(o))) continue;
    let result = null;
    for (let attempt = 1; !result; attempt++) {
      try {
        result = await capture(shot);
      } catch (err) {
        if (attempt >= 3) throw err;
        console.error(`${shot.name}: ${err.message}; trying again in a fresh tab`);
        page?.close().catch(() => null);
        page = null;
      }
    }
    const { bytes, quality } = result;
    writeFileSync(join(root, 'screenshots', shot.name), bytes);
    console.log(`${shot.name.padEnd(16)} ${shot.query.padEnd(28)} q${quality} ${(bytes.length / 1024).toFixed(0)} KiB${page.errors.length ? `  ERRORS: ${page.errors.join(' | ')}` : ''}`);
    if (page.errors.length) failed = true;
  }
  await page?.close();
} finally {
  await chrome.close();
}
if (failed) process.exitCode = 1;
