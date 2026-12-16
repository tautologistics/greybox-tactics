// SPDX-License-Identifier: Apache-2.0
// Speed ramps: people ease up to speed and slow down to a stop at the end of
// their route rather than jumping between standing, walking and running
// (Chris, 2026-12-15: no "instantaneous changes in a vector").
import { describe, expect, it } from 'vitest';
import { SPEED_RAMP } from '#theme/content/movement.ts';
import { AGENT, AGENT_SPEED, createWorld, type GameMap, type Unit } from '../src/sim/index.ts';
import { moveUnit } from '../src/sim/movement.ts';

function openMap(w: number, h: number): GameMap {
  return { w, h, seed: 0, blocked: new Uint8Array(w * h), height: new Uint8Array(w * h), spawnX: 1, spawnY: 1 };
}

/** Send one unit at `speed` (mm a tick) along a straight route; its speed each tick. */
function speeds(speed: number, length: number): number[] {
  const w = createWorld({ seed: 1, agents: 1, civilians: 0, incidents: false, size: 64 });
  const unit = w.units.find((u) => u.kind === AGENT) as Unit;
  Object.assign(unit, { x: 2500, y: 5500, speed, path: [2500 + length, 5500], pathIdx: 0, routeX: 2500, routeY: 5500, moving: true, layer: 0, legs: [], nowSpeed: 0 });
  const out: number[] = [];
  const map = openMap(64, 12);
  for (let t = 0; t < 400 && unit.pathIdx < unit.path.length; t++) {
    moveUnit(unit, map);
    out.push(unit.nowSpeed);
  }
  return out;
}

describe('speed ramps', () => {
  const up = Math.ceil(AGENT_SPEED / SPEED_RAMP.speedUp);
  const down = Math.ceil(AGENT_SPEED / SPEED_RAMP.slowDown);

  it('a runner speeds up to a full run and slows to a stop, never jumping', () => {
    const run = speeds(AGENT_SPEED, 30000);
    expect(run[0]).toBe(up);
    expect(Math.max(...run)).toBe(AGENT_SPEED);
    for (let i = 1; i < run.length; i++) {
      expect(run[i] - run[i - 1]).toBeLessThanOrEqual(up);
      expect(run[i - 1] - run[i]).toBeLessThanOrEqual(down);
    }
    // it comes in slowly, not at a full run
    expect(run[run.length - 1]).toBeLessThanOrEqual(down);
  });

  it('a walker reaches its pace sooner than a runner reaches theirs', () => {
    const walk = speeds(70, 20000);
    const run = speeds(AGENT_SPEED, 20000);
    expect(walk.indexOf(70)).toBeLessThan(run.indexOf(AGENT_SPEED));
  });

  it('takes longer than an instant start and stop, by about the time to speed up and slow down', () => {
    const ramped = speeds(AGENT_SPEED, 30000).length;
    const was = { ...SPEED_RAMP };
    SPEED_RAMP.speedUp = 0;
    SPEED_RAMP.slowDown = 0;
    const instant = speeds(AGENT_SPEED, 30000).length;
    Object.assign(SPEED_RAMP, was);
    expect(ramped).toBeGreaterThan(instant);
    expect(ramped - instant).toBeLessThanOrEqual(Math.ceil((was.speedUp + was.slowDown) / 2) + 2);
  });
});
