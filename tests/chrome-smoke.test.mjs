// Real-browser smoke test: opens the game in headless Chrome, casts off from the title,
// plots a course by clicking a world, engages it, scans, flies by hand, opens the codex,
// the chart and the help card, and fails on any console error or uncaught exception.
// Every ?shot= scene is loaded as well. Run: node tests/chrome-smoke.test.mjs
import assert from 'node:assert/strict';
import { launch } from '../tools/chrome-cdp.mjs';

const chrome = await launch({ port: 8141, debugPort: 9341 });
const problems = [];
try {
  const page = await chrome.open('?seed=28');
  await chrome.sleep(800);
  await page.key('Enter');
  await chrome.sleep(400);
  const state = () => page.evaluate('document.title');
  assert.ok((await state()).includes('Atlas'), 'page title');
  // Click the planet nearest the middle of the chart to plot a course, then engage.
  await page.click(640, 300);
  await chrome.sleep(300);
  await page.key('KeyF');
  await page.key('Space');
  await chrome.sleep(1500);
  await page.key('KeyE');
  await chrome.sleep(1200);
  await page.key('KeyW', 'w', 600);
  await page.key('KeyA', 'a', 300);
  await page.key('KeyS', 's', 400);
  for (const k of ['KeyC', 'KeyC', 'KeyM', 'KeyM', 'KeyH', 'KeyH']) {
    await page.key(k);
    await chrome.sleep(250);
  }
  await page.key('KeyE');
  await chrome.sleep(1500);
  problems.push(...page.errors.map((e) => `play: ${e}`));
  page.close();

  for (const scene of ['title', 'cover', 'surface', 'codex', 'chart', 'result']) {
    const shot = await chrome.open(`?shot=${scene}&seed=28`);
    await shot.waitFor('document.body.dataset.ready === "yes"', 60000);
    problems.push(...shot.errors.map((e) => `${scene}: ${e}`));
    shot.close();
  }
} finally {
  await chrome.close();
}
assert.deepEqual(problems, [], `console errors:\n${problems.join('\n')}`);
console.log('ok: headless Chrome played the game and loaded every shot scene with no console errors');
