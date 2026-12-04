// The LARK's hand flying: turn, main thrust and retro thrust, a little fuel per second of
// burn, and free coasting that gravity bends. Also keeps the drift trail the chart draws.
import { gravityAt } from './orbital-drift.js';

export const TURN_RATE = 3.4; // radians per second
export const MAIN_THRUST = 190; // units per second squared
export const RETRO_THRUST = 110;
export const MANUAL_FUEL_PER_SECOND = 4.2;
export const TRAIL_LENGTH = 90;

export function createShip(x, y) {
  return { x, y, vx: 0, vy: 0, angle: 0, flame: 0, retro: 0, trail: [], trailClock: 0 };
}

/**
 * Applies the pilot's keys for one step. `payFuel(amount)` returns the fuel actually paid;
 * with an empty tank the engine coughs and gives nothing.
 */
export function applyManualThrust(ship, controls, dt, payFuel) {
  if (controls.left) ship.angle -= TURN_RATE * dt;
  if (controls.right) ship.angle += TURN_RATE * dt;
  ship.flame = 0;
  ship.retro = 0;
  if (controls.thrust || controls.retro) {
    const want = MANUAL_FUEL_PER_SECOND * dt * (controls.thrust ? 1 : 0.6);
    const paid = payFuel(want);
    const power = want > 0 ? paid / want : 0;
    if (power <= 0) return;
    if (controls.thrust) {
      ship.vx += Math.cos(ship.angle) * MAIN_THRUST * power * dt;
      ship.vy += Math.sin(ship.angle) * MAIN_THRUST * power * dt;
      ship.flame = power;
    } else {
      // Retro thrusters fire against the current drift.
      const speed = Math.hypot(ship.vx, ship.vy);
      if (speed > 1) {
        const cut = Math.min(speed, RETRO_THRUST * power * dt);
        ship.vx -= (ship.vx / speed) * cut;
        ship.vy -= (ship.vy / speed) * cut;
      }
      ship.retro = power;
    }
  }
}

/** Coasts one step: gravity bends the drift and the ship keeps its momentum. */
export function integrateDrift(ship, sector, dt) {
  const g = gravityAt(sector, ship.x, ship.y);
  ship.vx += g.ax * dt;
  ship.vy += g.ay * dt;
  const speed = Math.hypot(ship.vx, ship.vy);
  const cap = 420;
  if (speed > cap) {
    ship.vx *= cap / speed;
    ship.vy *= cap / speed;
  }
  ship.x += ship.vx * dt;
  ship.y += ship.vy * dt;
  ship.x = Math.max(20, Math.min(sector.width - 20, ship.x));
  ship.y = Math.max(20, Math.min(sector.height - 20, ship.y));
}

/** Leaves a breadcrumb behind the ship every few hundredths of a second. */
export function recordTrail(ship, dt) {
  ship.trailClock += dt;
  if (ship.trailClock < 0.05) return;
  ship.trailClock = 0;
  const last = ship.trail[ship.trail.length - 1];
  if (last && Math.hypot(last.x - ship.x, last.y - ship.y) < 2) return;
  ship.trail.push({ x: ship.x, y: ship.y, hot: ship.flame > 0.3 });
  if (ship.trail.length > TRAIL_LENGTH) ship.trail.shift();
}

export function shipSpeed(ship) {
  return Math.hypot(ship.vx, ship.vy);
}
