// SPDX-License-Identifier: Apache-2.0
// Turning round in play: past TURNS.pivotOver a person doesn't swing round on
// the spot at speed. They brake, stand while they turn (a runner's pivot, a
// walker stepping round, the animation lab's two turns), then set off from a
// stand (Chris, 2026-12-15: "past some threshold, doing a 180 means leaning,
// squatting slightly and putting a foot out to push off").
import { describe, expect, it } from 'vitest';
import { SPEED_RAMP, TURNS } from '#theme/content/movement.ts';
import { AGENT, AGENT_SPEED, createWorld, type GameMap, type Unit } from '../src/sim/index.ts';
import { checkProgress, moveUnit, routeUnit } from '../src/sim/movement.ts';

function openMap(w: number, h: number): GameMap {
  return { w, h, seed: 0, blocked: new Uint8Array(w * h), height: new Uint8Array(w * h), spawnX: 1, spawnY: 1 };
}

interface Tick {
  x: number;
  y: number;
  speed: number;
  turn: number;
  fx: number;
}

/** One unit at `speed` (mm a tick) along `path` from (x, y); each tick. */
function walk(speed: number, x: number, y: number, path: number[], ticks = 600): { ticks: Tick[]; unit: Unit } {
  const w = createWorld({ seed: 1, agents: 1, civilians: 0, incidents: false, size: 64 });
  const unit = w.units.find((u) => u.kind === AGENT) as Unit;
  Object.assign(unit, { x, y, speed, path, pathIdx: 0, routeX: x, routeY: y, moving: true, layer: 0, legs: [], nowSpeed: 0, turn: 0, turnX: 0, turnY: 0 });
  const map = openMap(64, 64);
  const out: Tick[] = [];
  for (let t = 0; t < ticks && unit.moving && unit.pathIdx < unit.path.length; t++) {
    moveUnit(unit, map);
    out.push({ x: unit.x, y: unit.y, speed: unit.nowSpeed, turn: unit.turn, fx: unit.fx });
  }
  return { ticks: out, unit };
}

/** The longest run of ticks standing still (turning, as it is on its route). */
function standing(ticks: Tick[]): number {
  let best = 0;
  let run = 0;
  for (const t of ticks) {
    run = t.speed === 0 ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

describe('turning round', () => {
  const down = Math.ceil(AGENT_SPEED / SPEED_RAMP.slowDown);

  it('a runner brakes into a hairpin corner, stands to pivot, and sets off from a stand', () => {
    // east 12 m, then straight back west 8 m
    const { ticks } = walk(AGENT_SPEED, 5000, 30000, [17000, 30000, 9000, 30000]);
    const at = ticks.findIndex((t) => t.turn > 0);
    expect(at).toBeGreaterThan(0);
    // came in slowly, not at a full run
    expect(ticks[at].speed).toBeLessThanOrEqual(down);
    expect(ticks[at].x).toBe(17000);
    expect(standing(ticks)).toBe(TURNS.pivotTicks);
    // faced back west by the end of the turn, without passing through nothing
    const after = ticks[at + TURNS.pivotTicks];
    expect(after.fx).toBeLessThan(-900);
    // and sets off from a stand
    expect(ticks[at + TURNS.pivotTicks + 1].speed).toBeLessThanOrEqual(Math.ceil(AGENT_SPEED / SPEED_RAMP.speedUp));
  });

  it('a walker stops and steps round, for longer', () => {
    const { ticks } = walk(70, 5000, 30000, [12000, 30000, 6000, 30000]);
    expect(standing(ticks)).toBe(TURNS.stepRoundTicks);
  });

  it('a right-angle corner is run round without stopping', () => {
    const { ticks } = walk(AGENT_SPEED, 5000, 30000, [17000, 30000, 17000, 45000]);
    expect(ticks.some((t) => t.turn > 0)).toBe(false);
    expect(Math.min(...ticks.slice(10, -12).map((t) => t.speed))).toBeGreaterThan(80);
  });

  it('a runner sent back the way it came carries on as it brakes, then pivots', () => {
    const w = createWorld({ seed: 1, agents: 1, civilians: 0, incidents: false, size: 64 });
    w.map = openMap(64, 64);
    const unit = w.units.find((u) => u.kind === AGENT) as Unit;
    Object.assign(unit, { x: 5000, y: 30000, layer: 0, turn: 0, turnX: 0, turnY: 0, nowSpeed: 0, hold: 0 });
    expect(routeUnit(w, unit, 40000, 30000)).toBe(true);
    unit.speed = AGENT_SPEED;
    for (let t = 0; t < 60; t++) moveUnit(unit, w.map);
    expect(unit.nowSpeed).toBe(AGENT_SPEED);
    const x0 = unit.x;
    // sent back west
    expect(routeUnit(w, unit, 2000, 30000)).toBe(true);
    unit.speed = AGENT_SPEED;
    const xs: number[] = [];
    let stood = 0;
    for (let t = 0; t < 80; t++) {
      moveUnit(unit, w.map);
      checkProgress(w, unit);
      xs.push(unit.x);
      if (unit.nowSpeed === 0) stood++;
    }
    // it slid on east about a metre before it could turn
    const furthest = Math.max(...xs);
    expect(furthest - x0).toBeGreaterThan(500);
    expect(furthest - x0).toBeLessThan(1400);
    expect(stood).toBe(TURNS.pivotTicks);
    // and is now on its way west
    expect(unit.x).toBeLessThan(furthest - 1000);
    expect(unit.moving).toBe(true);
  });
});
