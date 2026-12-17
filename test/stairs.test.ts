// SPDX-License-Identifier: Apache-2.0
// Stair flights: treads along a building's wall that rise a step at a time to
// its roof, walked one tread after another.
import { describe, expect, it } from 'vitest';
import { STAIRS } from '#theme/content/world.ts';
import { floorOf } from '../src/sim/lineOfFire.ts';
import { AGENT, createWorld, findPath, floorAt, generateMap, isBlocked, issue, step, tileCenter, tileOf, type GameMap, type World } from '../src/sim/index.ts';

const run = (w: World, n: number, each?: () => void): void => {
  for (let i = 0; i < n; i++) {
    step(w);
    each?.();
  }
};

/** The first roof with a flight, and that flight. */
function firstFlight(m: GameMap): { rid: number; flight: number[] } {
  for (let k = 0; k < m.roofs!.length; k++) if (m.roofs![k].flights) return { rid: k + 1, flight: m.roofs![k].flights![0] };
  throw new Error('no flight');
}

describe('stair flights', () => {
  it('rise from the ground to the roof a step at a time, along the wall', () => {
    let flights = 0;
    let ladders = 0;
    for (const seed of [1, 2, 3]) {
      const m = generateMap(seed, 192, 192);
      m.roofs!.forEach((roof, k) => {
        const rid = k + 1;
        if (roof.walk) return;
        ladders += roof.landings.length - (roof.flights?.length ?? 0);
        for (const flight of roof.flights ?? []) {
          flights++;
          const [foot, ...treads] = flight;
          expect(roof.landings).toContain(foot);
          expect(m.blocked[foot]).toBe(0);
          expect(floorAt(m, rid, foot % m.w, Math.floor(foot / m.w))).toBe(0);
          expect(treads.length).toBeLessThanOrEqual(STAIRS.most);
          let below = 0;
          for (const tread of treads) {
            expect(m.blocked[tread]).toBe(1); // solid under the walker, so no one walks through
            expect(m.roof![tread]).toBe(rid);
            const level = m.level![tread];
            expect(level).toBeGreaterThan(below);
            expect(level - below).toBeLessThanOrEqual(STAIRS.rise);
            below = level;
          }
          expect(roof.height - below).toBeLessThanOrEqual(STAIRS.rise);
          // the top tread is beside the roof; the ones below are too far down to step across
          const top = treads[treads.length - 1];
          expect([1, -1, m.w, -m.w].some((d) => m.roof![top + d] === rid && m.level![top + d] === roof.height)).toBe(true);
        }
      });
    }
    // most stairs are flights; the tallest roofs keep a ladder
    expect(flights).toBeGreaterThan(ladders);
    expect(ladders).toBeGreaterThan(0);
  });

  it('a route up goes from the foot through every tread in turn', () => {
    const m = generateMap(2, 192, 192);
    const { rid, flight } = firstFlight(m);
    const top = flight[flight.length - 1];
    let roofTile = -1;
    for (const d of [1, -1, m.w, -m.w]) if (m.roof![top + d] === rid && m.level![top + d] === m.roofs![rid - 1].height) roofTile = top + d;
    const foot = flight[0];
    const nodes = findPath(m, foot % m.w, Math.floor(foot / m.w), roofTile % m.w, Math.floor(roofTile / m.w), 20000, undefined, 0, rid)!;
    expect(nodes).not.toBeNull();
    const plane = m.w * m.h;
    const tiles = nodes.map((n) => n % plane);
    for (let t = 1; t < flight.length; t++) expect(tiles).toContain(flight[t]);
    expect(tiles.indexOf(flight[flight.length - 1])).toBeGreaterThan(tiles.indexOf(flight[1]));
    // and the bottom tread can't step straight onto the roof beside it
    const bottom = flight[1];
    for (const d of [1, -1, m.w, -m.w]) {
      const n = bottom + d;
      if (m.roof![n] !== rid || m.level![n] !== m.roofs![rid - 1].height) continue;
      const short = findPath(m, bottom % m.w, Math.floor(bottom / m.w), n % m.w, Math.floor(n / m.w), 20000, undefined, rid, rid)!;
      expect(short.length).toBeGreaterThan(flight.length - 1);
    }
  });

  it('an agent walks up the treads, rising as it goes, and stands on the roof', () => {
    const w = createWorld({ seed: 2, size: 192, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false });
    const m = w.map;
    const { rid, flight } = firstFlight(m);
    const roofTiles: number[] = [];
    for (let i = 0; i < m.w * m.h; i++) if (m.roof![i] === rid && m.level![i] === m.roofs![rid - 1].height) roofTiles.push(i);
    const goal = roofTiles[roofTiles.length >> 1];
    const agent = w.units.find((u) => u.kind === AGENT)!;
    const foot = flight[0];
    agent.x = tileCenter(foot % m.w);
    agent.y = tileCenter(Math.floor(foot / m.w));
    issue(w, { t: 'move', ids: [agent.id], x: tileCenter(goal % m.w), y: tileCenter(Math.floor(goal / m.w)), formation: 'box', spacing: 1400, together: true });
    const floors = new Set<number>();
    run(w, 600, () => floors.add(floorOf(w, agent)));
    expect(agent.layer).toBe(rid);
    expect(isBlocked(m, tileOf(agent.x), tileOf(agent.y), rid)).toBe(false);
    expect(floorOf(w, agent)).toBe(m.roofs![rid - 1].height);
    // on the way it stood on treads part way up
    const between = [...floors].filter((f) => f > 0 && f < m.roofs![rid - 1].height);
    expect(between.length).toBeGreaterThanOrEqual(flight.length - 2);
  });
});
