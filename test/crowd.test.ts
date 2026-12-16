// SPDX-License-Identifier: Apache-2.0
// Civilian crowds: walking pace, errands, onlookers round a body, fleeing shots.
import { describe, expect, it } from 'vitest';
import { CROWD } from '#theme/content/crowd.ts';
import {
  CIVILIAN,
  addEvent,
  createWorld,
  dist,
  hashWorld,
  isBlocked,
  issue,
  restore,
  ROAD_PERIOD,
  snapshot,
  step,
  tileCenter,
  tileOf,
  type Unit,
  type World,
} from '../src/sim/index.ts';

const run = (w: World, n: number) => {
  for (let i = 0; i < n; i++) step(w);
};

function city(extra: object = {}): World {
  return createWorld({ seed: 11, size: 128, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false, ...extra });
}

function spawn(w: World, kind: number, x: number, y: number): Unit {
  issue(w, { t: 'spawn', kind, x, y });
  step(w);
  return w.units[w.units.length - 1];
}

/** A street scene: a body in the middle of a road and `n` people along the same road. */
function scene(n: number) {
  const w = city();
  const ty = ROAD_PERIOD + 3; // the middle of the second east-west road
  const tx = 60;
  const body = spawn(w, CIVILIAN, tileCenter(tx), tileCenter(ty));
  body.hp = 0;
  const people: Unit[] = [];
  for (let k = 0; k < n; k++) {
    const off = (k % 2 ? 1 : -1) * (8 + (k >> 1) * 2);
    if (isBlocked(w.map, tx + off, ty)) continue;
    people.push(spawn(w, CIVILIAN, tileCenter(tx + off), tileCenter(ty + (k % 3) - 1)));
  }
  return { w, body, people };
}

describe('crowds', () => {
  it('people walk at their own pace and run errands down the street', () => {
    const w = createWorld({ seed: 3, size: 128, civilians: 40, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false });
    const start = new Map(w.units.map((u) => [u.id, [u.x, u.y]]));
    const speeds = new Set<number>();
    let far = 0;
    for (let i = 0; i < 1600; i++) {
      step(w);
      for (const u of w.units) if (u.kind === CIVILIAN && u.moving) speeds.add(u.speed);
    }
    for (const u of w.units) {
      if (u.kind !== CIVILIAN) continue;
      const [x, y] = start.get(u.id)!;
      if (dist(x, y, u.x, u.y) > CROWD.errandMin * 1000) far++;
    }
    expect(speeds.size).toBeGreaterThan(8);
    expect(far).toBeGreaterThan(8);
  });

  it('a body draws a ring of onlookers who face it, no more than the cap', () => {
    const { w, body, people } = scene(16);
    expect(people.length).toBeGreaterThan(CROWD.cap);
    run(w, 500);
    const looking = w.units.filter((u) => u.gawk === body.id);
    expect(looking.length).toBeGreaterThanOrEqual(3);
    expect(looking.length).toBeLessThanOrEqual(CROWD.cap);
    const there = looking.filter((u) => !u.moving);
    expect(there.length).toBeGreaterThanOrEqual(2);
    for (const u of there) {
      const d = dist(u.x, u.y, body.x, body.y);
      expect(d).toBeGreaterThan(CROWD.near - 1500);
      expect(d).toBeLessThan(CROWD.far + 2500);
      // facing it
      expect((body.x - u.x) * u.fx + (body.y - u.y) * u.fy).toBeGreaterThan(0);
    }
  });

  it('shots nearby send the onlookers running', () => {
    const { w, body } = scene(12);
    run(w, 500);
    const looking = w.units.filter((u) => u.gawk === body.id && u.hp > 0);
    expect(looking.length).toBeGreaterThan(0);
    addEvent(w, 0, body.x, body.y);
    run(w, 5);
    expect(looking.filter((u) => u.mood !== 0).length).toBeGreaterThanOrEqual(Math.ceil(looking.length / 2));
  });

  it('onlookers survive a save and load', () => {
    const { w } = scene(10);
    run(w, 300);
    const w2 = restore(snapshot(w));
    w2.map = w.map;
    w2.vision = w.vision;
    expect(hashWorld(w2)).toBe(hashWorld(w));
    run(w, 200);
    run(w2, 200);
    expect(hashWorld(w2)).toBe(hashWorld(w));
  });
});
