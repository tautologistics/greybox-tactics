// SPDX-License-Identifier: Apache-2.0
// Fire escapes: a drop ladder and zigzag flights along a tall building's wall,
// climbed from one end to the other, with platforms an agent can be sent to.
import { describe, expect, it } from 'vitest';
import { LADDERS } from '#theme/content/world.ts';
import { climbTicks, escapeAt, escapeHeight, type Escape } from '../src/sim/map.ts';
import { escapeStops } from '../src/sim/mapEscapes.ts';
import { floorOf } from '../src/sim/lineOfFire.ts';
import { climbing } from '../src/sim/unit.ts';
import { AGENT, createWorld, generateMap, issue, step, tileCenter, tileOf, type World } from '../src/sim/index.ts';

const run = (w: World, n: number, until?: () => boolean): number => {
  for (let i = 0; i < n; i++) {
    step(w);
    if (until?.()) return i + 1;
  }
  return n;
};

describe('fire escape layout', () => {
  it('splits a height into a drop ladder and an even number of storeys', () => {
    for (let height = LADDERS.escapeFrom; height <= 250; height += 5) {
      const stops = escapeStops(height);
      if (!stops.length) continue;
      expect(stops[0]).toBe(0);
      expect(stops[1]).toBeGreaterThanOrEqual(LADDERS.firstLow);
      expect(stops[1]).toBeLessThanOrEqual(LADDERS.firstHigh);
      expect((stops.length - 2) % 2).toBe(0);
      expect(stops.at(-1)).toBe(height);
      for (let k = 2; k < stops.length; k++) {
        expect(stops[k] - stops[k - 1]).toBeGreaterThanOrEqual(LADDERS.storeyLow - 1);
        expect(stops[k] - stops[k - 1]).toBeLessThanOrEqual(LADDERS.storeyHigh + 1);
      }
    }
    expect(escapeStops(120).length).toBeGreaterThan(0);
  });

  it('runs along the wall over open ground, wide enough to turn on', () => {
    let count = 0;
    for (const seed of [1, 2, 3]) {
      const m = generateMap(seed, 192, 192);
      for (const escape of m.escapes ?? []) {
        count++;
        const { landing, wx, wy, ax, ay, width } = escape;
        expect(m.ladder![landing]).toBe(2);
        expect(width).toBeGreaterThanOrEqual(LADDERS.escapeLeast);
        expect(width).toBeLessThanOrEqual(LADDERS.escapeWidth);
        expect(Math.abs(wx) + Math.abs(wy)).toBe(1);
        expect(ax * wx + ay * wy).toBe(0);
        const layer = m.stair![landing];
        const lx = landing % m.w;
        const ly = (landing - lx) / m.w;
        for (let k = 0; k < width; k++) {
          const x = lx + ax * k;
          const y = ly + ay * k;
          expect(m.blocked[y * m.w + x]).toBe(0);
          expect(m.roof![(y + wy) * m.w + x + wx]).toBe(layer);
        }
        expect(escape.stops.at(-1)).toBe(m.level![landing] - (m.ground ? m.ground[landing] : 0));
        expect(climbTicks(m, landing)).toBe(escape.at.at(-1));
        // the height climbed only ever rises, and meets each stop on time
        let last = 0;
        for (let pos = 0; pos <= escape.at.at(-1)!; pos++) {
          const height = escapeHeight(escape, pos);
          expect(height).toBeGreaterThanOrEqual(last);
          last = height;
        }
        escape.at.forEach((at, k) => expect(escapeHeight(escape, at)).toBe(escape.stops[k]));
      }
    }
    expect(count).toBeGreaterThan(0);
  });
});

describe('fire escape platforms', () => {
  const setUp = (): { w: World; escape: Escape; roofTile: number } => {
    const w = createWorld({ seed: 2, size: 192, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false });
    const escape = w.map.escapes![0];
    const m = w.map;
    const layer = m.stair![escape.landing];
    let roofTile = -1;
    const lx = escape.landing % m.w;
    const ly = Math.floor(escape.landing / m.w);
    for (let i = 0; i < m.w * m.h && roofTile < 0; i++) if (m.roof![i] === layer && m.blocked[i] && m.level![i] === m.level![escape.landing] && Math.abs((i % m.w) - lx) + Math.abs(Math.floor(i / m.w) - ly) === 3) roofTile = i;
    return { w, escape, roofTile };
  };

  it('an agent sent to a platform walks over, climbs to it, and stops there, free to shoot', () => {
    const { w, escape } = setUp();
    const m = w.map;
    const agent = w.units.find((u) => u.kind === AGENT)!;
    const lx = escape.landing % m.w;
    const ly = Math.floor(escape.landing / m.w);
    // a few tiles out from the wall, on the ground
    agent.x = tileCenter(lx - escape.wx * 3);
    agent.y = tileCenter(ly - escape.wy * 3);
    agent.layer = 0;
    issue(w, { t: 'perch', ids: [agent.id], landing: escape.landing, stop: 2 });
    run(w, 1500, () => agent.climb > 0 && agent.climb === agent.climbTo);
    expect(agent.climb).toBe(escape.at[2] + 1);
    expect(agent.moving).toBe(false);
    expect(tileOf(agent.x)).toBe(lx);
    expect(tileOf(agent.y)).toBe(ly);
    expect(floorOf(w, agent)).toBe(escape.stops[2]);
    // it stays put
    run(w, 40);
    expect(agent.climb).toBe(escape.at[2] + 1);
    expect(climbing(agent)).toBe(false);
    // sent to the platform below, it climbs down from where it is
    issue(w, { t: 'perch', ids: [agent.id], landing: escape.landing, stop: 1 });
    const took = run(w, 500, () => agent.climb === escape.at[1] + 1);
    expect(took).toBe(escape.at[2] - escape.at[1]);
    // the roof is no platform: that order does nothing
    issue(w, { t: 'perch', ids: [agent.id], landing: escape.landing, stop: escape.stops.length - 1 });
    run(w, 5);
    expect(agent.climb).toBe(escape.at[1] + 1);
  });

  it('from a platform a move order climbs on up to the roof, or back down to the ground', () => {
    const { w, escape, roofTile } = setUp();
    const m = w.map;
    const layer = m.stair![escape.landing];
    const agent = w.units.find((u) => u.kind === AGENT)!;
    const lx = escape.landing % m.w;
    const ly = Math.floor(escape.landing / m.w);
    agent.x = tileCenter(lx);
    agent.y = tileCenter(ly);
    issue(w, { t: 'perch', ids: [agent.id], landing: escape.landing, stop: 2 });
    run(w, 1500, () => agent.climb > 0 && agent.climb === agent.climbTo);
    expect(roofTile).toBeGreaterThanOrEqual(0);
    issue(w, { t: 'move', ids: [agent.id], x: tileCenter(roofTile % m.w), y: tileCenter(Math.floor(roofTile / m.w)), formation: 'box', spacing: 1400, together: true });
    run(w, 1500, () => agent.climb === 0 && !agent.moving);
    expect(agent.layer).toBe(layer);
    expect(tileOf(agent.x) + tileOf(agent.y) * m.w).toBe(roofTile);
    // and back down to a spot on the street
    issue(w, { t: 'perch', ids: [agent.id], landing: escape.landing, stop: 1 });
    run(w, 1500, () => agent.climb > 0 && agent.climb === agent.climbTo);
    expect(floorOf(w, agent)).toBe(escape.stops[1]);
    const gx = lx - escape.wx * 3;
    const gy = ly - escape.wy * 3;
    issue(w, { t: 'move', ids: [agent.id], x: tileCenter(gx), y: tileCenter(gy), formation: 'box', spacing: 1400, together: true });
    run(w, 1500, () => agent.climb === 0 && !agent.moving);
    expect(agent.layer).toBe(0);
    expect(floorOf(w, agent)).toBe(0);
  });
});
