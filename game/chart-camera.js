// The chart camera: the 1280x800 view, where it looks in the sector and how far it is zoomed,
// how it eases after the LARK, and the conversions between chart points and screen pixels.

export const VIEW_W = 1280;
export const VIEW_H = 800;

export function createCamera(x, y, zoom = 0.8) {
  return { x, y, zoom, targetZoom: zoom };
}

/**
 * Eases the camera after the ship, leading its drift. With a `focus` (a plotted course's end, say)
 * it frames the ship and the focus together, so the trip being priced is on screen.
 */
export function followShip(camera, ship, dt, focus = null) {
  const k = Math.min(1, dt * 3);
  let tx = ship.x + ship.vx * 0.35;
  let ty = ship.y + ship.vy * 0.35;
  if (focus) {
    // Halfway, but never so far that the ship leaves the open middle of the chart.
    const dx = (focus.x - ship.x) * 0.5;
    const dy = (focus.y - ship.y) * 0.5;
    const reach = 280 / camera.zoom;
    const d = Math.hypot(dx, dy);
    const s = d > reach ? reach / d : 1;
    tx += dx * s;
    ty += dy * s;
  }
  camera.x += (tx - camera.x) * k;
  camera.y += (ty - camera.y) * k;
  camera.zoom += (camera.targetZoom - camera.zoom) * Math.min(1, dt * 5);
}

export function worldToScreen(camera, x, y) {
  return { x: (x - camera.x) * camera.zoom + VIEW_W / 2, y: (y - camera.y) * camera.zoom + VIEW_H / 2 };
}

export function screenToWorld(camera, x, y) {
  return { x: (x - VIEW_W / 2) / camera.zoom + camera.x, y: (y - VIEW_H / 2) / camera.zoom + camera.y };
}
