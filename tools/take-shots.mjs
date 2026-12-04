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
try {
  for (const shot of shots) {
    if (only.length && !only.some((o) => shot.name.includes(o))) continue;
    const page = await chrome.open(shot.query);
    await page.waitFor('document.body.dataset.ready === "yes"', 60000);
    await chrome.sleep(200);
    let quality = 92;
    let bytes = await page.jpeg(quality);
    while (bytes.length > CAP && quality > 40) {
      quality -= 4;
      bytes = await page.jpeg(quality);
    }
    writeFileSync(join(root, 'screenshots', shot.name), bytes);
    console.log(`${shot.name.padEnd(16)} ${shot.query.padEnd(28)} q${quality} ${(bytes.length / 1024).toFixed(0)} KiB${page.errors.length ? `  ERRORS: ${page.errors.join(' | ')}` : ''}`);
    if (page.errors.length) failed = true;
    page.close();
  }
} finally {
  await chrome.close();
}
if (failed) process.exitCode = 1;
