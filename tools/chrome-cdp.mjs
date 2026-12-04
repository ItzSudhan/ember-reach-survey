// A tiny Chrome DevTools Protocol driver (Node 22, standard library only): launches headless
// Chrome, serves game/ with serve.ts, opens pages, records console errors and exceptions,
// sends keys and clicks, and captures JPEG screenshots.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, ms, what) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const v = await fn();
      if (v) return v;
    } catch {
      // not up yet
    }
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** Starts the game server and headless Chrome; returns { open(url), close() }. */
export async function launch({ width = 1280, height = 800, port = 8139, debugPort = 9339 } = {}) {
  const server = spawn(process.execPath, ['serve.ts', '--port', String(port)], { cwd: root, stdio: 'ignore' });
  const profile = mkdtempSync(join(tmpdir(), 'atlas-chrome-'));
  // The game is canvas 2D only, so Chrome's CPU raster draws it; ATLAS_GPU=swiftshader asks for
  // the emulated GPU instead (much slower on a busy machine, the same picture).
  const raster = process.env.ATLAS_GPU === 'swiftshader' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--disable-gpu'];
  const chrome = spawn(CHROME, [
    '--headless=new', ...raster, '--no-first-run', '--no-default-browser-check',
    '--hide-scrollbars', '--mute-audio', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, `--window-size=${width},${height}`, 'about:blank',
  ], { stdio: 'ignore' });
  await waitFor(() => fetch(`http://127.0.0.1:${port}/index.html`).then((r) => r.ok), 10000, 'game server');
  await waitFor(() => fetch(`http://127.0.0.1:${debugPort}/json/version`).then((r) => r.ok), 15000, 'chrome');
  const base = `http://localhost:${port}/`;

  async function open(query) {
    const info = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(info.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.onopen = res;
      ws.onerror = rej;
    });
    let id = 0;
    const pending = new Map();
    const errors = [];
    const logs = [];
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
        return;
      }
      if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
      if (msg.method === 'Runtime.consoleAPICalled') {
        const text = msg.params.args.map((a) => a.value ?? a.description).join(' ');
        logs.push(`${msg.params.type}: ${text}`);
        if (msg.params.type === 'error' || msg.params.type === 'warning') errors.push(text);
      }
      if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') errors.push(msg.params.entry.text);
    };
    // Every call gets an answer or a timeout: a call lost in a navigation must not hang the run.
    const send = (method, params = {}, timeoutMs = 45000) => new Promise((res, rej) => {
      const n = ++id;
      const timer = setTimeout(() => {
        pending.delete(n);
        rej(new Error(`${method} timed out`));
      }, timeoutMs);
      pending.set(n, { res: (v) => { clearTimeout(timer); res(v); }, rej: (e) => { clearTimeout(timer); rej(e); } });
      ws.send(JSON.stringify({ id: n, method, params }));
    });
    await send('Runtime.enable');
    await send('Log.enable');
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: base + query });
    await send('Page.bringToFront');
    const evaluate = async (expression, timeoutMs = 20000) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs)).result.value;
    await waitFor(() => evaluate('document.readyState === "complete"'), 90000, 'page load');
    return {
      /** Loads another query of the game in this same tab (one renderer, one warm GPU context). */
      async goto(nextQuery) {
        await send('Page.navigate', { url: base + nextQuery });
        await sleep(200);
        await waitFor(() => evaluate(`location.search === ${JSON.stringify(nextQuery)} && document.readyState === "complete"`), 90000, `load of ${nextQuery}`);
      },
      errors,
      logs,
      send,
      evaluate,
      waitFor: (expr, ms = 30000) => waitFor(() => evaluate(expr), ms, expr),
      async key(code, key = code, holdMs = 0) {
        await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key, windowsVirtualKeyCode: KEYCODES[code] ?? 0 });
        if (holdMs) await sleep(holdMs);
        await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: KEYCODES[code] ?? 0 });
      },
      async move(x, y) {
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      },
      async click(x, y, button = 'left') {
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: 1 });
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: 1 });
      },
      async jpeg(quality) {
        // A busy compositor can refuse a capture now and then; give it a few tries.
        for (let attempt = 0; ; attempt++) {
          try {
            const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality, clip: { x: 0, y: 0, width, height, scale: 1 } });
            return Buffer.from(shot.data, 'base64');
          } catch (err) {
            if (attempt >= 4) throw err;
            await send('Page.bringToFront');
            await sleep(400);
          }
        }
      },
      // Park the tab on a blank page (stopping the game's loop) and let go of it.
      async close() {
        await send('Page.navigate', { url: 'about:blank' }).catch(() => null);
        ws.close();
      },
    };
  }

  return {
    open,
    sleep,
    async close() {
      chrome.kill('SIGTERM');
      server.kill('SIGTERM');
      await sleep(300);
      try {
        rmSync(profile, { recursive: true, force: true });
      } catch {
        // Chrome may still hold a file for a moment.
      }
    },
  };
}

const KEYCODES = { Enter: 13, Space: 32, KeyE: 69, KeyF: 70, KeyW: 87, KeyA: 65, KeyD: 68, KeyS: 83, KeyL: 76, KeyM: 77, KeyC: 67, KeyH: 72, KeyR: 82, Escape: 27 };
