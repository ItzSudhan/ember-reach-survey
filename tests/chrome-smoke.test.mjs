// Real-browser smoke test: opens the game in headless Chrome, casts off from the title,
// plots a course by clicking a world, engages it, scans, flies by hand, opens the codex,
// the chart and the help card, and fails on any console error or uncaught exception.
// Every ?shot= scene is loaded as well. Run: node tests/chrome-smoke.test.mjs
import assert from 'node:assert/strict';
import { launch } from '../tools/chrome-cdp.mjs';

const started = Date.now();
const step = (what) => console.error(`  ${((Date.now() - started) / 1000).toFixed(1).padStart(5)}s  ${what}`);

const chrome = await launch({ port: 8141, debugPort: 9341 });
const problems = [];
try {
  step('chrome up');
  const page = await chrome.open('?seed=28');
  await chrome.sleep(800);
  await page.key('Enter');
  await chrome.sleep(400);
  assert.ok((await page.evaluate('document.title')).includes('Atlas'), 'page title');
  // Docked at home: ask for a rumour and a bigger tank (40 credits buys neither; the log says so).
  await page.key('KeyB');
  await page.key('KeyU');
  step('cast off');
  // Point at the chart (the hover prices what is under the pointer), then click the planet
  // nearest the middle of the chart to plot a course, and engage.
  await page.move(640, 300);
  await chrome.sleep(200);
  await page.click(640, 300);
  await chrome.sleep(300);
  await page.key('KeyF');
  await page.key('Space');
  await chrome.sleep(1500);
  await page.key('KeyE');
  await chrome.sleep(1200);
  step('course engaged and scanned');
  await page.key('KeyW', 'w', 600);
  await page.key('KeyA', 'a', 300);
  await page.key('KeyS', 's', 400);
  step('hand flown');
  for (const k of ['KeyC', 'KeyC', 'KeyM', 'KeyM', 'KeyH', 'KeyH', 'KeyP', 'KeyP']) {
    await page.key(k);
    await chrome.sleep(250);
  }
  step('codex, chart and help opened and closed');
  // Plot from the sector chart: a click on open space there sets a course to that point.
  await page.key('KeyM');
  await chrome.sleep(250);
  await page.move(330, 420);
  await chrome.sleep(150);
  await page.click(330, 420);
  await chrome.sleep(250);
  step('plotted from the sector chart');
  await page.key('KeyE');
  await chrome.sleep(1500);
  problems.push(...page.errors.map((e) => `play: ${e}`));
  page.errors.length = 0;

  // Every screenshot scene, loaded in the same tab one after another.
  for (const scene of ['title', 'cover', 'surface', 'codex', 'chart', 'result']) {
    await page.goto(`?shot=${scene}&seed=28`);
    await page.waitFor('document.body.dataset.ready === "yes"', 60000);
    problems.push(...page.errors.map((e) => `${scene}: ${e}`));
    page.errors.length = 0;
    step(`shot scene ${scene}`);
  }
  await page.close();
} finally {
  await chrome.close();
}
assert.deepEqual(problems, [], `console errors:\n${problems.join('\n')}`);
console.log('ok: headless Chrome played the game and loaded every shot scene with no console errors');
