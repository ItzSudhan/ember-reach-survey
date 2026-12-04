// The surface rover: drives from the lander to the sites below on a battery that drains with
// distance (faster on steep ground), reaches each site by parking on it, and must get back
// to the lander before the battery dies or it is left behind.
import { slopeAt, SURFACE_W, SURFACE_H } from './planet-surface.js';

export const ROVER_SPEED = 150;
export const ROVER_TURN = 3;
export const BATTERY_PER_UNIT = 0.034;
export const SITE_RADIUS = 34;
const RIGHT_CARDS = 342;
const BOTTOM_STRIP = 50;

export function createRover(surface) {
  return { x: surface.lander.x, y: surface.lander.y + 40, angle: -Math.PI / 2, speed: 0, battery: 100, tracks: [], trackClock: 0, wheel: 0 };
}

/** Drives one step from the keys (up/down move, left/right turn). */
export function driveRover(rover, surface, controls, dt) {
  if (controls.left) rover.angle -= ROVER_TURN * dt;
  if (controls.right) rover.angle += ROVER_TURN * dt;
  const want = rover.battery <= 0 ? 0 : controls.thrust ? ROVER_SPEED : controls.retro ? -ROVER_SPEED * 0.5 : 0;
  rover.speed += (want - rover.speed) * Math.min(1, dt * 4);
  const slope = slopeAt(surface, rover.x, rover.y);
  const grip = Math.max(0.45, 1 - slope * 1.6);
  const step = rover.speed * grip * dt;
  // The scan readout and the log cover the ground's right side top to bottom: the rover stops at
  // their edge. (The rover card on the left covers only the top corner, far from any site.)
  rover.x = Math.max(16, Math.min(SURFACE_W - RIGHT_CARDS, rover.x + Math.cos(rover.angle) * step));
  // And it stays clear of the controls strip along the bottom.
  rover.y = Math.max(110, Math.min(SURFACE_H - BOTTOM_STRIP, rover.y + Math.sin(rover.angle) * step));
  rover.battery = Math.max(0, rover.battery - Math.abs(step) * BATTERY_PER_UNIT * (1 + slope * 2));
  rover.wheel += step * 0.2;
  rover.trackClock += Math.abs(step);
  if (rover.trackClock > 7) {
    rover.trackClock = 0;
    rover.tracks.push({ x: rover.x, y: rover.y, a: rover.angle });
    if (rover.tracks.length > 400) rover.tracks.shift();
  }
}

/** The site the rover is parked on, if any and not yet taken. */
export function siteUnderRover(rover, surface) {
  return surface.sites.find((s) => !s.done && Math.hypot(s.x - rover.x, s.y - rover.y) < SITE_RADIUS) ?? null;
}

export function atLander(rover, surface) {
  return Math.hypot(rover.x - surface.lander.x, rover.y - surface.lander.y) < 52;
}

/** Steers toward a point, used by the autopilot captain and the screenshot scenes. */
export function steerRoverToward(rover, x, y) {
  const want = Math.atan2(y - rover.y, x - rover.x);
  let diff = want - rover.angle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return { left: diff < -0.08, right: diff > 0.08, thrust: Math.abs(diff) < 1.2, retro: false };
}
