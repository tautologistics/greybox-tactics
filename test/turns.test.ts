// SPDX-License-Identifier: Apache-2.0
// Rounded turns: a unit following a route curves onto the next stretch a
// little before each corner instead of pivoting on the waypoint, more when
// running than walking, and never into a wall.
import { describe, expect, it } from 'vitest';
import { AGENT, createWorld, type GameMap, type Unit } from '../src/sim/index.ts';
import { moveUnit } from '../src/sim/movement.ts';

function openMap(w: number, h: number): GameMap {
  return { w, h, seed: 0, blocked: new Uint8Array(w * h), height: new Uint8Array(w * h), spawnX: 1, spawnY: 1 };
}

/** Walk one unit at `speed` (mm a tick) along `route` on `map`; returns where
 *  it stood after each tick. */
function walk(map: GameMap, speed: number, route: number[]): { x: number; y: number }[] {
  const w = createWorld({ seed: 1, agents: 1, civilians: 0, incidents: false, size: 64 });
  const unit = w.units.find((u) => u.kind === AGENT) as Unit;
  unit.x = route[0];
  unit.y = route[1];
  unit.speed = speed;
  unit.path = route.slice(2);
  unit.pathIdx = 0;
  unit.routeX = route[0];
  unit.routeY = route[1];
  unit.moving = true;
  unit.layer = 0;
  unit.legs = [];
  const at: { x: number; y: number }[] = [];
  for (let t = 0; t < 400 && unit.pathIdx < unit.path.length; t++) {
    moveUnit(unit, map);
    at.push({ x: unit.x, y: unit.y });
  }
  return at;
}

const nearest = (at: { x: number; y: number }[], x: number, y: number) =>
  Math.min(...at.map((p) => Math.hypot(p.x - x, p.y - y)));

// east 5 m, then south 7 m: the corner is at (10.5, 5.5) m
const CORNER = [5500, 5500, 10500, 5500, 10500, 12500];

describe('rounded turns', () => {
  it('a running unit curves round a right-angle corner over several ticks, never touching it', () => {
    const at = walk(openMap(20, 20), 220, CORNER);
    expect(nearest(at, 10500, 5500)).toBeGreaterThan(150);
    // the heading turns a little at a time: several ticks are neither due
    // east nor due south
    let between = 0;
    for (let i = 1; i < at.length; i++) {
      const dx = at[i].x - at[i - 1].x;
      const dy = at[i].y - at[i - 1].y;
      if (dx > 20 && dy > 20) between++;
    }
    expect(between).toBeGreaterThanOrEqual(3);
    expect(at[at.length - 1]).toEqual({ x: 10500, y: 12500 });
  });

  it('a walker cuts the corner less than a runner', () => {
    const run = nearest(walk(openMap(20, 20), 220, CORNER), 10500, 5500);
    const stroll = nearest(walk(openMap(20, 20), 70, CORNER), 10500, 5500);
    expect(stroll).toBeGreaterThan(0);
    expect(stroll).toBeLessThan(run);
  });

  it('never cuts into a wall on the inside of the corner', () => {
    const map = openMap(20, 20);
    // the tile inside the turn, south-west of the corner tile
    map.blocked[6 * 20 + 9] = 1;
    const at = walk(map, 220, CORNER);
    for (const p of at) expect(map.blocked[Math.floor(p.y / 1000) * 20 + Math.floor(p.x / 1000)]).toBe(0);
    expect(at[at.length - 1]).toEqual({ x: 10500, y: 12500 });
  });

  it('turning right round (a U-turn) is not rounded: it goes out to the waypoint and straight back', () => {
    const at = walk(openMap(20, 20), 220, [5500, 5500, 10500, 5500, 5500, 5500]);
    // never off the line, and out within a tick's travel of the waypoint
    for (const p of at) expect(p.y).toBe(5500);
    expect(Math.max(...at.map((p) => p.x))).toBeGreaterThan(10500 - 220);
  });
});
