// SPDX-License-Identifier: Apache-2.0
// Hold: held agents and hold points on a route wait until released.
import { describe, expect, it } from 'vitest';
import {
  AGENT,
  createWorld,
  dist,
  hashWorld,
  issue,
  makeVision,
  restore,
  snapshot,
  step,
  tileCenter,
  type GameMap,
  type Unit,
  type World,
} from '../src/sim/index.ts';

function openMap(w: number, h: number): GameMap {
  return { w, h, seed: 0, blocked: new Uint8Array(w * h), height: new Uint8Array(w * h), spawnX: 1, spawnY: 1 };
}

function run(w: World, ticks: number): void {
  for (let i = 0; i < ticks; i++) step(w);
}

/** Two agents side by side on an open 48x24 map. */
function field(): { w: World; a: Unit; b: Unit } {
  const w = createWorld({ seed: 5, agents: 2, civilians: 0, incidents: false, size: 64 });
  w.map = openMap(48, 24);
  w.vision = makeVision(w.map);
  const [a, b] = w.units.filter((u) => u.kind === AGENT);
  a.x = tileCenter(4);
  a.y = tileCenter(10);
  b.x = tileCenter(4);
  b.y = tileCenter(14);
  return { w, a, b };
}

const move = (ids: number[], tx: number, ty: number, extra: object = {}) =>
  ({ t: 'move', ids, x: tileCenter(tx), y: tileCenter(ty), formation: 'line', spacing: 1500, together: false, ...extra }) as const;

describe('hold', () => {
  it('a held agent keeps its new route but stays put until released', () => {
    const { w, a } = field();
    issue(w, { t: 'hold', ids: [a.id], on: true });
    issue(w, move([a.id], 30, 10));
    const x0 = a.x;
    run(w, 60);
    expect(a.x).toBe(x0);
    expect(a.moving).toBe(true);
    expect(a.hold).toBe(1);
    issue(w, { t: 'hold', ids: [a.id], on: false });
    run(w, 200);
    expect(dist(a.x, a.y, tileCenter(30), tileCenter(10))).toBeLessThan(1500);
  });

  it('a hold point on a route stops the agent there until released, then it goes on', () => {
    const { w, a } = field();
    issue(w, move([a.id], 14, 10, { hold: true }));
    issue(w, move([a.id], 24, 10, { queue: true }));
    issue(w, move([a.id], 24, 18, { queue: true }));
    run(w, 200);
    expect(a.hold).toBe(2);
    expect(dist(a.x, a.y, tileCenter(14), tileCenter(10))).toBeLessThan(1500);
    const at = [a.x, a.y];
    run(w, 60);
    expect([a.x, a.y]).toEqual(at);
    issue(w, { t: 'hold', ids: [a.id], on: false });
    run(w, 300);
    expect(a.hold).toBe(0);
    expect(dist(a.x, a.y, tileCenter(24), tileCenter(18))).toBeLessThan(1500);
  });

  it('a hold point at the end of a route holds back a waypoint queued after arriving', () => {
    const { w, a } = field();
    issue(w, move([a.id], 12, 10, { hold: true }));
    run(w, 150);
    expect(a.moving).toBe(false);
    expect(a.hold).toBe(2);
    issue(w, move([a.id], 20, 10, { queue: true }));
    run(w, 60);
    expect(dist(a.x, a.y, tileCenter(12), tileCenter(10))).toBeLessThan(1500);
    issue(w, { t: 'hold', ids: [a.id], on: false });
    run(w, 150);
    expect(dist(a.x, a.y, tileCenter(20), tileCenter(10))).toBeLessThan(1500);
  });

  it('two agents released together set off together', () => {
    const { w, a, b } = field();
    issue(w, move([a.id], 20, 10, { hold: true }));
    issue(w, move([b.id], 14, 14, { hold: true }));
    issue(w, move([a.id], 30, 10, { queue: true }));
    issue(w, move([b.id], 30, 14, { queue: true }));
    run(w, 300);
    expect(a.hold).toBe(2);
    expect(b.hold).toBe(2);
    issue(w, { t: 'hold', ids: [a.id, b.id], on: false });
    run(w, 5);
    expect(a.hold + b.hold).toBe(0);
    run(w, 200);
    expect(dist(a.x, a.y, tileCenter(30), tileCenter(10))).toBeLessThan(1500);
    expect(dist(b.x, b.y, tileCenter(30), tileCenter(14))).toBeLessThan(1500);
  });

  it('hold survives a snapshot', () => {
    const { w, a } = field();
    issue(w, { t: 'hold', ids: [a.id], on: true });
    const r = restore(snapshot(w));
    expect(r.units.find((u) => u.id === a.id)!.hold).toBe(1);
    expect(hashWorld(r)).toBe(hashWorld(w));
  });
});
