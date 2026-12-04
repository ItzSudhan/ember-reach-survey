// Keyboard and mouse: held keys for flying and driving, a queue of presses for one-shot
// commands, and clicks and wheel turns mapped from the window into the 1280x800 frame.

export function createInput(canvas, frame) {
  const held = new Set();
  const presses = [];
  const clicks = [];
  let wheel = 0;
  const mouse = { x: 0, y: 0 };

  const toFrame = (ev) => {
    const rect = canvas.getBoundingClientRect();
    const f = frame();
    return { x: (ev.clientX - rect.left - f.offX) / f.scale, y: (ev.clientY - rect.top - f.offY) / f.scale };
  };

  window.addEventListener('keydown', (ev) => {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(ev.code)) ev.preventDefault();
    if (!ev.repeat) presses.push(ev.code);
    held.add(ev.code);
  });
  window.addEventListener('keyup', (ev) => held.delete(ev.code));
  window.addEventListener('blur', () => held.clear());
  canvas.addEventListener('mousedown', (ev) => {
    const p = toFrame(ev);
    clicks.push({ ...p, button: ev.button, shift: ev.shiftKey });
  });
  canvas.addEventListener('mousemove', (ev) => Object.assign(mouse, toFrame(ev)));
  canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
  canvas.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    wheel += Math.sign(ev.deltaY);
  }, { passive: false });

  return {
    mouse,
    /** The flying and driving keys held right now. */
    controls() {
      return {
        thrust: held.has('KeyW') || held.has('ArrowUp'),
        retro: held.has('KeyS') || held.has('ArrowDown'),
        left: held.has('KeyA') || held.has('ArrowLeft'),
        right: held.has('KeyD') || held.has('ArrowRight'),
      };
    },
    /** Whether T is held (under way, the clock then runs faster). */
    hurryHeld() {
      return held.has('KeyT');
    },
    /** Whether either SHIFT key is down (a click then adds a voyage stop). */
    shiftHeld() {
      return held.has('ShiftLeft') || held.has('ShiftRight');
    },
    takePresses() {
      return presses.splice(0);
    },
    takeClicks() {
      return clicks.splice(0);
    },
    takeWheel() {
      const w = wheel;
      wheel = 0;
      return w;
    },
  };
}
