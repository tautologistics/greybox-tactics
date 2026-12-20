// SPDX-License-Identifier: Apache-2.0
// Stair flights: treads along a building's wall that rise a step at a time to
// its roof, walked one tread after another.
import { describe, expect, it } from 'vitest';
import { LADDERS, STAIRS } from '#theme/content/world.ts';
import { PUBLIC_STAIR, STAIR_LANDING, climbTicks, escapeAt } from '../src/sim/map.ts';
import { STAIR_PACE } from '#theme/content/movement.ts';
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
          // the foot is on the ground (raised ground in the raised quarter)
          const base = m.ground ? m.ground[foot] : 0;
          expect(floorAt(m, rid, foot % m.w, Math.floor(foot / m.w))).toBe(base);
          expect(treads.length).toBeLessThanOrEqual(STAIRS.most);
          let below = base;
          for (const tread of treads) {
            expect(m.blocked[tread]).toBe(1); // solid under the walker, so no one walks through
            expect(m.roof![tread]).toBe(rid);
            const level = m.level![tread];
            expect(level).toBeGreaterThan(below);
            expect(level - below).toBeLessThanOrEqual(STAIRS.rise);
            below = level;
          }
          // the top tread is beside the roof, at most a tread below it (a roof
          // joined by a bridge keeps its own height)
          const top = treads[treads.length - 1];
          expect([1, -1, m.w, -m.w].some((d) => m.roof![top + d] === rid && m.blocked[top + d] && !treads.includes(top + d) && m.level![top + d] - below <= STAIRS.rise && m.level![top + d] > below)).toBe(true);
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

/** The first building roof climbed by a ladder (kind 1) or fire escape (kind 2), and its landing. */
function firstClimb(m: GameMap, kind: number): { rid: number; landing: number } {
  for (let k = 0; k < m.roofs!.length; k++) for (const landing of m.roofs![k].landings) if (m.ladder?.[landing] === kind) return { rid: k + 1, landing };
  throw new Error('no ladder of kind ' + kind);
}

describe('ladders and fire escapes', () => {
  it('a stair with no flight is a ladder, or a fire escape on a tall building', () => {
    let ladders = 0;
    let escapes = 0;
    for (const seed of [1, 2, 3]) {
      const m = generateMap(seed, 192, 192);
      m.roofs!.forEach((roof) => {
        const feet = new Set((roof.flights ?? []).map((f) => f[0]));
        for (const landing of roof.landings) {
          const kind = m.ladder?.[landing] ?? 0;
          if (roof.walk || feet.has(landing)) expect(kind).toBe(0);
          // a tall one is a fire escape where there's room for one along the wall, else a ladder
          else if (m.level![landing] < LADDERS.escapeFrom) expect(kind).toBe(1);
          else expect(kind === 1 || (kind === 2 && !!escapeAt(m, landing))).toBe(true);
          if (kind === 1) ladders++;
          if (kind === 2) escapes++;
        }
      });
    }
    expect(ladders).toBeGreaterThan(0);
    expect(escapes).toBeGreaterThan(0);
  });

  for (const kind of [1, 2]) {
    it(`an agent climbs a ${kind === 1 ? 'ladder' : 'fire escape'} in place, rising steadily, and holds fire while it does`, () => {
      const w = createWorld({ seed: 2, size: 192, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false });
      const m = w.map;
      const { rid, landing } = firstClimb(m, kind);
      const height = m.roofs![rid - 1].height;
      const ticks = climbTicks(m, landing);
      // the climb is from the ground at the foot (raised ground in the raised quarter)
      const rise = height - (m.ground ? m.ground[landing] : 0);
      expect(ticks).toBe(kind === 1 ? Math.ceil((rise * LADDERS.ladderPerMetre) / 10) : escapeAt(m, landing)!.at.at(-1));
      let goal = -1;
      for (let i = 0; i < m.w * m.h && goal < 0; i++) if (m.roof![i] === rid && m.level![i] === height && Math.abs((i % m.w) - (landing % m.w)) + Math.abs(Math.floor(i / m.w) - Math.floor(landing / m.w)) > 3) goal = i;
      const agent = w.units.find((u) => u.kind === AGENT)!;
      agent.x = tileCenter(landing % m.w);
      agent.y = tileCenter(Math.floor(landing / m.w));
      issue(w, { t: 'move', ids: [agent.id], x: tileCenter(goal % m.w), y: tileCenter(Math.floor(goal / m.w)), formation: 'box', spacing: 1400, together: true });
      let climbing = 0;
      let last = -1;
      let rising = true;
      let at = { x: 0, y: 0 };
      run(w, 2000, () => {
        if (!agent.climb) return;
        climbing++;
        if (climbing === 1) at = { x: agent.x, y: agent.y };
        // in place, and steadily up
        expect(agent.x).toBe(at.x);
        expect(agent.y).toBe(at.y);
        const floor = floorOf(w, agent);
        if (floor < last) rising = false;
        last = floor;
        expect(agent.target).toBe(0);
      });
      expect(climbing).toBe(ticks);
      expect(rising).toBe(true);
      expect(agent.layer).toBe(rid);
      expect(floorOf(w, agent)).toBe(height);
    });
  }
});

describe('two on one ladder or fire escape', () => {
  const GAP = Math.ceil((LADDERS.climbGap * LADDERS.ladderPerMetre) / 10);
  /** Platforms of the climb at `landing` (climb positions), where two may pass. */
  const platforms = (m: GameMap, landing: number): Set<number> => new Set((escapeAt(m, landing)?.at ?? []).slice(1, -1).map((t) => t + 1));
  /** A roof tile of `rid` a few tiles from the landing, and a ground spot out from it. */
  function ends(m: GameMap, rid: number, landing: number): { roof: number; street: number } {
    const lx = landing % m.w;
    const ly = Math.floor(landing / m.w);
    const height = m.roofs![rid - 1].height;
    let roof = -1;
    for (let i = 0; i < m.w * m.h && roof < 0; i++) if (m.roof![i] === rid && m.level![i] === height && Math.abs((i % m.w) - lx) + Math.abs(Math.floor(i / m.w) - ly) > 3) roof = i;
    let street = -1;
    for (let r = 3; r < 12 && street < 0; r++)
      for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r]]) {
        const i = (ly + dy) * m.w + lx + dx;
        if (street < 0 && !isBlocked(m, lx + dx, ly + dy) && !m.stair![i] && !(m.deck && m.deck[i]) && findPath(m, lx, ly, lx + dx, ly + dy)?.length) street = i;
      }
    return { roof, street };
  }
  const at = (m: GameMap, i: number) => ({ x: tileCenter(i % m.w), y: tileCenter(Math.floor(i / m.w)) });

  for (const kind of [1, 2]) {
    const what = kind === 1 ? 'ladder' : 'fire escape';
    it(`two sent up one ${what} go one after the other, a body length apart, and both get up`, () => {
      const w = createWorld({ seed: 2, size: 192, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false });
      const m = w.map;
      const { rid, landing } = firstClimb(m, kind);
      const { roof } = ends(m, rid, landing);
      const [a, b] = w.units.filter((u) => u.kind === AGENT);
      const spot = at(m, landing);
      for (const u of [a, b]) Object.assign(u, { x: spot.x, y: spot.y, layer: 0 });
      b.x += 200;
      const goal = at(m, roof);
      issue(w, { t: 'move', ids: [a.id, b.id], x: goal.x, y: goal.y, formation: 'box', spacing: 1400, together: false });
      const pass = platforms(m, landing);
      let both = 0;
      run(w, 3000, () => {
        if (a.climb > 0 && b.climb > 0 && !pass.has(a.climb) && !pass.has(b.climb)) {
          both++;
          expect(Math.abs(a.climb - b.climb)).toBeGreaterThanOrEqual(GAP);
        }
      });
      expect(both).toBeGreaterThan(0);
      expect([a.layer, b.layer]).toEqual([rid, rid]);
      expect([a.climb, b.climb]).toEqual([0, 0]);
    });

    it(`turned back partway up a ${what} with someone behind, one of them gives way and neither passes the other`, () => {
      const w = createWorld({ seed: 2, size: 192, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false });
      const m = w.map;
      const { rid, landing } = firstClimb(m, kind);
      const { roof, street } = ends(m, rid, landing);
      const [a, b] = w.units.filter((u) => u.kind === AGENT);
      const spot = at(m, landing);
      for (const u of [a, b]) Object.assign(u, { x: spot.x, y: spot.y, layer: 0 });
      b.x += 200;
      const top = at(m, roof);
      issue(w, { t: 'move', ids: [a.id, b.id], x: top.x, y: top.y, formation: 'box', spacing: 1400, together: false });
      const pass = platforms(m, landing);
      // once both are on it, the one ahead is called back down
      let i = 0;
      for (; i < 3000 && !(a.climb > 0 && b.climb > 0 && !pass.has(a.climb) && !pass.has(b.climb)); i++) step(w);
      const ahead = a.climb > b.climb ? a : b;
      const behind = ahead === a ? b : a;
      const out = at(m, street);
      issue(w, { t: 'move', ids: [ahead.id], x: out.x, y: out.y, formation: 'box', spacing: 1400, together: false });
      const sign = Math.sign(ahead.climb - behind.climb);
      run(w, 3000, () => {
        if (ahead.climb > 0 && behind.climb > 0 && !pass.has(ahead.climb) && !pass.has(behind.climb)) {
          expect(Math.abs(ahead.climb - behind.climb)).toBeGreaterThanOrEqual(GAP);
          expect(Math.sign(ahead.climb - behind.climb)).toBe(sign);
        }
      });
      expect(ahead.layer).toBe(0);
      expect(behind.layer).toBe(rid);
      expect([ahead.climb, behind.climb]).toEqual([0, 0]);
    });

    it(`one going up and one coming down a ${what} never meet on it, and both get where they were going`, () => {
      const w = createWorld({ seed: 2, size: 192, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false });
      const m = w.map;
      const { rid, landing } = firstClimb(m, kind);
      const { roof, street } = ends(m, rid, landing);
      const [up, down] = w.units.filter((u) => u.kind === AGENT);
      const spot = at(m, landing);
      // one at the foot, one just come up and stood at the top
      Object.assign(up, { x: spot.x, y: spot.y, layer: 0 });
      Object.assign(down, { x: spot.x + 300, y: spot.y, layer: rid });
      const top = at(m, roof);
      const out = at(m, street);
      issue(w, { t: 'move', ids: [down.id], x: out.x, y: out.y, formation: 'box', spacing: 1400, together: false });
      issue(w, { t: 'move', ids: [up.id], x: top.x, y: top.y, formation: 'box', spacing: 1400, together: false });
      const pass = platforms(m, landing);
      run(w, 3000, () => {
        if (up.climb > 0 && down.climb > 0 && !pass.has(up.climb) && !pass.has(down.climb)) expect(Math.abs(up.climb - down.climb)).toBeGreaterThanOrEqual(GAP);
      });
      expect(up.layer).toBe(rid);
      expect(down.layer).toBe(0);
      expect([up.climb, down.climb]).toEqual([0, 0]);
      expect(Math.hypot(down.x - out.x, down.y - out.y), `${down.x},${down.y} ${out.x},${out.y} moving ${down.moving}`).toBeLessThan(1500);
    });
  }
});

describe('stair pace', () => {
  // Chris (2026-12-20) chose a cap on stairs over full run speed:
  // 1.5 m/s up, 2 m/s down (STAIR_PACE)
  it('a running agent climbs a public stair at 1.5 m/s and comes down at 2 m/s, slowing before it', () => {
    const w = createWorld({ seed: 1, size: 192, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false });
    const m = w.map;
    let foot = -1;
    let landing = -1;
    for (let i = 0; i < m.w * m.h && foot < 0; i++) {
      if (m.terrain![i] !== PUBLIC_STAIR || m.ground![i] !== STAIRS.rise) continue;
      for (const j of [i + 1, i - 1, i + m.w, i - m.w]) if (m.terrain![j] === STAIR_LANDING) [foot, landing] = [i, j];
    }
    expect(foot).toBeGreaterThan(0);
    const d = foot - landing;
    let head = foot;
    while (m.terrain![head + d] === PUBLIC_STAIR) head += d;
    const start = landing - 6 * d;
    const top = head + 3 * d;
    const agent = w.units.find((u) => u.kind === AGENT)!;
    agent.x = tileCenter(start % m.w);
    agent.y = tileCenter(Math.floor(start / m.w));
    const go = (to: number): { onStair: number; before: number } => {
      issue(w, { t: 'move', ids: [agent.id], x: tileCenter(to % m.w), y: tileCenter(Math.floor(to / m.w)), formation: 'box', spacing: 1400, together: false });
      let onStair = 0;
      let before = 0;
      run(w, 300, () => {
        const i = tileOf(agent.y) * m.w + tileOf(agent.x);
        if (m.terrain![i] === PUBLIC_STAIR) onStair = Math.max(onStair, agent.nowSpeed);
        else before = Math.max(before, agent.nowSpeed);
      });
      expect(tileOf(agent.y) * m.w + tileOf(agent.x)).toBe(to);
      return { onStair, before };
    };
    const up = go(top);
    expect(up.before).toBeGreaterThan(150);
    expect(up.onStair).toBeGreaterThan(0);
    expect(up.onStair).toBeLessThanOrEqual(STAIR_PACE.up);
    const down = go(start);
    expect(down.before).toBeGreaterThan(150);
    expect(down.onStair).toBeLessThanOrEqual(STAIR_PACE.down);
    expect(down.onStair).toBeGreaterThan(STAIR_PACE.up);
  });
});
