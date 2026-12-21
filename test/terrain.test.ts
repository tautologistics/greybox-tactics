// SPDX-License-Identifier: Apache-2.0
// The raised quarter: a corner of a big city a few metres up behind a
// retaining wall, with street ramps, public stairs and brush in its parks.
import { describe, expect, it } from 'vitest';
import { LOW_MAX, STAIRS, TERRAIN } from '#theme/content/world.ts';
import { BRUSH, PUBLIC_STAIR, RAMP, STAIR_LANDING, type GameMap, steps } from '../src/sim/map.ts';
import { findPath } from '../src/sim/path.ts';
import { fireLine, shotPath } from '../src/sim/lineOfFire.ts';
import { makeVision, tileLine, updateVision } from '../src/sim/vision.ts';
import { HEIGHT } from '#theme/content/combat.ts';
import { AGENT, createWorld, generateMap, issue, step, tileOf } from '../src/sim/index.ts';
import { footY } from '../src/client/height.ts';
import * as THREE from 'three';
import { LiveFigures } from '../src/client/view/liveFigures.ts';
import { unitPose } from '../src/client/view/units.ts';
import { FOOT } from '../src/client/animLab/figure.ts';

const inQuarter = (m: GameMap, x: number, y: number): boolean => {
  const q = m.quarter!;
  return x >= q.x0 && x < q.x1 && y >= q.y0 && y < q.y1;
};

/** A low street tile right below the wall and a raised tile a few tiles in from it, both open. */
function acrossTheWall(m: GameMap): { low: [number, number]; high: [number, number]; edge: [number, number] } {
  const q = m.quarter!;
  const left = q.x0 === 0;
  // walk along the wall across x, beside block pavement (not a ramp or stair)
  const ex = left ? q.x1 - 1 : q.x0;
  const out = left ? 1 : -1;
  for (let y = q.y0 + 8; y < q.y1 - 8; y++) {
    const edge = y * m.w + ex;
    if (m.blocked[edge] || m.terrain![edge] || m.ground![edge] !== TERRAIN.rise) continue;
    const low = edge + out;
    if (m.blocked[low] || m.ground![low]) continue;
    // a raised tile straight in from the wall, open, with open raised ground between
    for (let d = 4; d <= 8; d++) {
      const hx = ex - out * d;
      let clear = true;
      for (let k = 0; k <= d; k++) if (m.blocked[y * m.w + ex - out * k] || m.ground![y * m.w + ex - out * k] !== TERRAIN.rise) clear = false;
      if (clear) return { low: [ex + out, y], high: [hx, y], edge: [ex, y] };
    }
  }
  throw new Error('no clear spot across the wall');
}

describe('raised quarter layout', () => {
  it('only on big cities: a 128 city stays flat', () => {
    for (const seed of [1, 2, 3]) {
      const m = generateMap(seed, 128, 128);
      expect(m.ground).toBeUndefined();
      expect(m.quarter).toBeUndefined();
    }
  });

  it('raises one corner of whole blocks, with ramps, stairs and a wall walkers cannot step', () => {
    for (const seed of [1, 2, 3, 4]) {
      const m = generateMap(seed, 192, 192);
      const q = m.quarter!;
      expect(q).toBeDefined();
      // a corner
      expect(q.x0 === 0 || q.x1 === m.w).toBe(true);
      expect(q.y0 === 0 || q.y1 === m.h).toBe(true);
      expect(inQuarter(m, m.spawnX, m.spawnY)).toBe(false);
      let ramps = 0;
      let stairs = 0;
      for (let y = 0; y < m.h; y++) {
        for (let x = 0; x < m.w; x++) {
          const i = y * m.w + x;
          const kind = m.terrain![i];
          if (!inQuarter(m, x, y)) {
            expect(m.ground![i]).toBe(0);
            continue;
          }
          if (kind === RAMP) ramps++;
          else if (kind === PUBLIC_STAIR) stairs++;
          else if (kind === STAIR_LANDING) expect(m.ground![i]).toBe(0);
          else expect(m.ground![i]).toBe(TERRAIN.rise);
        }
      }
      expect(ramps).toBeGreaterThan(0);
      expect(stairs).toBeGreaterThan(0);
      // a ramp climbs in steps a walker can take, from the street below to the top
      for (let i = 0; i < m.w * m.h; i++) {
        if (m.terrain![i] !== RAMP) continue;
        for (const j of [i + 1, i - 1, i + m.w, i - m.w]) if (m.terrain![j] === RAMP && !m.blocked[i] && !m.blocked[j]) expect(steps(m, 0, i, j)).toBe(true);
      }
      // the wall: from the street below, no step up onto the pavement on top
      const { low, edge } = acrossTheWall(m);
      expect(steps(m, 0, low[1] * m.w + low[0], edge[1] * m.w + edge[0])).toBe(false);
    }
  });

  it('a public stair is walked onto from its landing and off at its head, only along the stair', () => {
    let seen = 0;
    for (const seed of [1, 2, 3]) {
      const m = generateMap(seed, 192, 192);
      for (let i = 0; i < m.w * m.h; i++) {
        if (m.terrain![i] !== PUBLIC_STAIR || m.ground![i] !== STAIRS.rise) continue;
        seen++;
        const near = [i + 1, i - 1, i + m.w, i - m.w];
        // the foot tread: one way on, from the landing in line with the treads
        const landing = near.find((j) => m.terrain![j] === STAIR_LANDING)!;
        expect(landing).toBeDefined();
        const ahead = i + (i - landing);
        expect(m.terrain![ahead]).toBe(PUBLIC_STAIR);
        for (const j of near) expect(steps(m, 0, j, i)).toBe(j === landing || j === ahead);
        // the landing is level with the street beside it, which walkers come in from
        expect([landing + 1, landing - 1, landing + m.w, landing - m.w].some((j) => !m.blocked[j] && m.ground![j] === 0 && !m.terrain![j] && steps(m, 0, j, landing))).toBe(true);
        // never across a corner onto a tread
        for (const j of [i + m.w + 1, i + m.w - 1, i - m.w + 1, i - m.w - 1]) expect(steps(m, 0, j, i)).toBe(false);
      }
    }
    expect(seen).toBeGreaterThan(5);
  });

  it('a foot on a stair lands on its half-step treads, never on the street or the wall beside them', () => {
    let seen = 0;
    for (const seed of [1, 2, 3]) {
      const m = generateMap(seed, 192, 192);
      for (let i = 0; i < m.w * m.h; i++) {
        if (m.terrain![i] !== PUBLIC_STAIR) continue;
        const tx = i % m.w;
        const ty = (i - tx) / m.w;
        const down = [i + 1, i - 1, i + m.w, i - m.w].find((j) => (m.terrain![j] === PUBLIC_STAIR || m.terrain![j] === STAIR_LANDING) && m.ground![j] < m.ground![i]);
        if (down === undefined) continue;
        seen++;
        const quarter = (m.ground![i] - m.ground![down]) / 40;
        const high = m.ground![i] / 10 + quarter;
        const half = m.ground![i] / 10 - quarter;
        const dx = (down % m.w) - tx;
        const dy = Math.floor(down / m.w) - ty;
        const mm = (fx: number, fy: number): [number, number] => [(tx + fx) * 1000, (ty + fy) * 1000];
        // the half towards the way down stands half a rise below the other
        expect(footY(m, 0, ...mm(0.5 + dx * 0.3, 0.5 + dy * 0.3), i)).toBeCloseTo(half, 5);
        expect(footY(m, 0, ...mm(0.5 - dx * 0.3, 0.5 - dy * 0.3), i)).toBeCloseTo(high, 5);
        // over the tiles either side (street, raised ground) a foot stays on the tread
        for (const [sx, sy] of [[dy, dx], [-dy, -dx]]) {
          const y = footY(m, 0, ...mm(0.5 + sx * 0.9, 0.5 + sy * 0.9), i);
          expect(y).toBeGreaterThanOrEqual(half - 1e-6);
          expect(y).toBeLessThanOrEqual(high + 1e-6);
        }
      }
    }
    expect(seen).toBeGreaterThan(20);
  });

  it('a public stair climbs the wall a tread at a time, its foot a step above the street', () => {
    let seen = 0;
    for (const seed of [1, 2, 3]) {
      const m = generateMap(seed, 192, 192);
      for (let i = 0; i < m.w * m.h; i++) {
        if (m.terrain![i] !== PUBLIC_STAIR || m.ground![i] !== STAIRS.rise) continue;
        seen++;
        // walk up from the foot: each next tread STAIRS.rise higher, till the top
        let at = i;
        let height = STAIRS.rise;
        for (let guard = 0; guard < 20 && height < TERRAIN.rise; guard++) {
          const next = [at + 1, at - 1, at + m.w, at - m.w].find((j) => m.ground![j] === height + STAIRS.rise && (m.terrain![j] === PUBLIC_STAIR || !m.terrain![j]));
          expect(next).toBeDefined();
          at = next!;
          height += STAIRS.rise;
        }
        expect(height).toBe(TERRAIN.rise);
        // the foot is a step above its landing, which is level with the street
        expect([i + 1, i - 1, i + m.w, i - m.w].some((j) => m.terrain![j] === STAIR_LANDING && m.ground![j] === 0)).toBe(true);
      }
    }
    expect(seen).toBeGreaterThan(5);
  });

  it('grows brush in its parks: low, blocked, half cover', () => {
    let brush = 0;
    for (const seed of [2, 3, 4]) {
      const m = generateMap(seed, 192, 192);
      for (let i = 0; i < m.w * m.h; i++) {
        if (m.terrain![i] !== BRUSH) continue;
        brush++;
        expect(m.park![i]).toBe(1);
        expect(m.blocked[i]).toBe(1);
        expect(m.low![i]).toBe(1);
        expect(m.height[i]).toBeLessThanOrEqual(LOW_MAX);
      }
    }
    expect(brush).toBeGreaterThan(50);
  });

  it('roofs up there stand on the raised ground; no walkway or railway on it', () => {
    for (const seed of [1, 2]) {
      const m = generateMap(seed, 192, 192);
      let raisedRoofs = 0;
      for (let i = 0; i < m.w * m.h; i++) {
        const id = m.roof![i];
        if (id && m.ground![i] && m.deck && m.deck[i]) throw new Error('walkway deck on raised ground');
        if (!id || !m.blocked[i] || !m.ground![i] || m.roofs![id - 1].walk) continue;
        if (m.terrain![i]) continue;
        if (m.level![i] !== m.roofs![id - 1].height) continue;
        raisedRoofs++;
        expect(m.roofs![id - 1].height).toBe(m.ground![i] + m.height[i]);
      }
      expect(raisedRoofs).toBeGreaterThan(0);
      for (const line of [m.rail, m.skyway]) {
        if (!line) continue;
        for (let along = 0; along < m.w; along++) for (let across = line.road; across < line.road + 6; across++) {
          const [x, y] = line.vert ? [across, along] : [along, across];
          expect(m.ground![y * m.w + x]).toBe(0);
        }
      }
    }
  });

  it('every open tile up there can be walked to from the spawn', () => {
    const m = generateMap(1, 192, 192);
    const q = m.quarter!;
    // a handful of raised open tiles spread over the quarter
    let tried = 0;
    for (let y = q.y0 + 3; y < q.y1 - 3; y += 11) {
      for (let x = q.x0 + 3; x < q.x1 - 3; x += 11) {
        const i = y * m.w + x;
        if (m.blocked[i]) continue;
        tried++;
        expect(findPath(m, m.spawnX, m.spawnY, x, y, 200000)).not.toBeNull();
      }
    }
    expect(tried).toBeGreaterThan(5);
  });
});

describe('raised quarter: walking, sight and fire', () => {
  it('the wall blocks sight from the street below; from on top the street is in view', () => {
    const m = generateMap(1, 192, 192);
    const { low, high, edge } = acrossTheWall(m);
    // standing in the street right under the wall: the ground a few tiles in is out of sight
    expect(tileLine(m, low[0], low[1], high[0], high[1])).toBe(false);
    const fromBelow = makeVision(m);
    updateVision(m, fromBelow, [low[0], low[1]]);
    expect(fromBelow.vis[high[1] * m.w + high[0]]).toBe(0);
    // from the top of the wall, the street below is in sight (from further
    // back the wall's own edge hides its foot, as it should)
    const fromAbove = makeVision(m);
    updateVision(m, fromAbove, [edge[0], edge[1]], undefined, [TERRAIN.rise]);
    expect(fromAbove.vis[low[1] * m.w + low[0]]).toBe(1);
    expect(fromAbove.vis[low[1] * m.w + low[0] + (low[0] - edge[0]) * 3]).toBe(1);
    // two people on the raised ground see each other over its flat top
    const q = m.quarter!;
    expect(tileLine(m, high[0], high[1], high[0] + (q.x0 === 0 ? -3 : 3), high[1])).toBe(m.blocked[high[1] * m.w + high[0] + (q.x0 === 0 ? -1 : 1)] === 0 && m.blocked[high[1] * m.w + high[0] + (q.x0 === 0 ? -2 : 2)] === 0);
  });

  it('a shot from the street below into the quarter hits the wall; along the top it is clear', () => {
    const m = generateMap(1, 192, 192);
    const { low, high, edge } = acrossTheWall(m);
    const c = (t: number): number => t * 1000 + 500;
    expect(shotPath(m, c(low[0]), c(low[1]), HEIGHT.fire, c(high[0]), c(high[1]), TERRAIN.rise + HEIGHT.fire)).toBe(false);
    expect(fireLine(m, low[0], low[1], high[0], high[1])).toBe(false);
    // on top, from the edge to the tile further in
    expect(fireLine(m, edge[0], edge[1], high[0], high[1])).toBe(true);
    // from the edge down into the street below
    expect(shotPath(m, c(edge[0]), c(edge[1]), TERRAIN.rise + HEIGHT.fire, c(low[0] + (low[0] - edge[0]) * 3), c(low[1]), HEIGHT.fire)).toBe(true);
  });

  it('an agent walks from the street up into the quarter, by a ramp or a stair', () => {
    const w = createWorld({ seed: 1, size: 192, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false });
    const m = w.map;
    const { high } = acrossTheWall(m);
    const agent = w.units.find((u) => u.kind === AGENT)!;
    issue(w, { t: 'move', ids: [agent.id], x: high[0] * 1000 + 500, y: high[1] * 1000 + 500, formation: 'line', spacing: 1500, together: false });
    let wasUp = false;
    for (let t = 0; t < 6000 && (agent.moving || t < 5); t++) {
      step(w);
      const i = tileOf(agent.y) * m.w + tileOf(agent.x);
      if (m.ground![i] === TERRAIN.rise) wasUp = true;
    }
    expect(wasUp).toBe(true);
    expect(Math.abs(tileOf(agent.x) - high[0]) + Math.abs(tileOf(agent.y) - high[1])).toBeLessThanOrEqual(1);
    expect(m.ground![tileOf(agent.y) * m.w + tileOf(agent.x)]).toBe(TERRAIN.rise);
  });
  it('an agent takes a public stair from its landing, straight up the treads, and back down the same way', () => {
    const w = createWorld({ seed: 1, size: 192, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false });
    const m = w.map;
    const foot = [...m.terrain!.keys()].find((i) => m.terrain![i] === PUBLIC_STAIR && m.ground![i] === STAIRS.rise)!;
    const near = (i: number): number[] => [i + 1, i - 1, i + m.w, i - m.w];
    const landing = near(foot).find((j) => m.terrain![j] === STAIR_LANDING)!;
    const d = foot - landing;
    let head = foot;
    while (m.terrain![head + d] === PUBLIC_STAIR) head += d;
    const top = head + d;
    const street = near(landing).find((j) => j !== foot && !m.blocked[j] && m.ground![j] === 0 && !m.terrain![j])!;
    // start a few tiles along the street from the landing, the way the stair climbs
    const start = street + d * -4;
    const agent = w.units.find((u) => u.kind === AGENT)!;
    for (const u of w.units) if (u !== agent) u.hp = 0;
    const walk = (from: number, to: number): number[] => {
      agent.x = (from % m.w) * 1000 + 500;
      agent.y = Math.floor(from / m.w) * 1000 + 500;
      issue(w, { t: 'move', ids: [agent.id], x: (to % m.w) * 1000 + 500, y: Math.floor(to / m.w) * 1000 + 500, formation: 'line', spacing: 1500, together: false });
      const tiles = [from];
      for (let t = 0; t < 3000 && (agent.moving || t < 5); t++) {
        step(w);
        const i = tileOf(agent.y) * m.w + tileOf(agent.x);
        if (i !== tiles[tiles.length - 1]) tiles.push(i);
      }
      return tiles;
    };
    for (const [from, to] of [
      [start, top],
      [top, start],
    ]) {
      const tiles = walk(from, to);
      expect(tiles[tiles.length - 1]).toBe(to);
      // every tile to the next a walker could step, and onto or off a tread only along the stair
      for (let k = 1; k < tiles.length; k++) expect(steps(m, 0, tiles[k - 1], tiles[k]), `${tiles[k - 1]} to ${tiles[k]}`).toBe(true);
      // the foot tread is met from the landing (going up) or left onto it (going down)
      const at = tiles.indexOf(foot);
      expect(at).toBeGreaterThan(0);
      expect(from === start ? tiles[at - 1] : tiles[at + 1]).toBe(landing);
    }
  });

  it('an agent walking or running up and down a public stair sets each foot in the middle of a tread, at its own pace', () => {
    // Chris (2026-12-18): foot placement on a higher or lower surface "should
    // check whether the front and back edge ... is within a small enough
    // distance that it should try to center the foot on it"
    const w = createWorld({ seed: 1, size: 192, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false });
    const m = w.map;
    const foot = [...m.terrain!.keys()].find((i) => m.terrain![i] === PUBLIC_STAIR && m.ground![i] === STAIRS.rise)!;
    const near = (i: number): number[] => [i + 1, i - 1, i + m.w, i - m.w];
    const landing = near(foot).find((j) => m.terrain![j] === STAIR_LANDING)!;
    const d = foot - landing;
    let head = foot;
    while (m.terrain![head + d] === PUBLIC_STAIR) head += d;
    const top = head + d;
    const street = near(landing).find((j) => j !== foot && !m.blocked[j] && m.ground![j] === 0 && !m.terrain![j])!;
    const start = street + d * -4;
    const agent = w.units.find((u) => u.kind === AGENT)!;
    for (const u of w.units) if (u !== agent) u.hp = 0;
    const live = new LiveFigures(new THREE.Scene());
    // a point two tiles up the flight is on its tread, not at the height of the tile below
    const tx = (i: number): number => (i % m.w) * 1000 + 500;
    const ty = (i: number): number => Math.floor(i / m.w) * 1000 + 500;
    expect(footY(m, 0, tx(foot + 2 * d), ty(foot + 2 * d), foot)).toBeCloseTo(footY(m, 0, tx(foot + 2 * d), ty(foot + 2 * d), foot + 2 * d), 6);
    for (const [walk, from, to] of [[true, start, top], [true, top, start], [false, start, top], [false, top, start]] as const) {
      issue(w, { t: 'pace', ids: [agent.id], walk });
      agent.x = tx(from);
      agent.y = ty(from);
      issue(w, { t: 'move', ids: [agent.id], x: tx(to), y: ty(to), formation: 'line', spacing: 1500, together: false });
      const was = [false, false];
      const onTreads: number[] = [];
      const offs: number[] = [];
      let worstMiss = 0;
      for (let t = 0; t < 3000 && (agent.moving || t < 5); t++) {
        const prev = new Float64Array(w.units.length * 2);
        w.units.forEach((u, i) => {
          prev[i * 2] = u.x;
          prev[i * 2 + 1] = u.y;
        });
        step(w);
        for (let f = 1; f <= 3; f++) {
          live.choose(w, () => true, 40, 40);
          w.units.forEach((u, i) => live.drive(w, u, unitPose(w, u, i, prev, f / 3), 1 / 60, 0xffffff, 0));
          live.finish(w);
          const fig = (live as unknown as { figures: Map<number, { walker: { feet: { swinging: boolean; planted: THREE.Vector3 }[] }; figure: { solved: { end: THREE.Vector3; target: THREE.Vector3 }[] } }> }).figures.get(agent.id)!;
          for (const leg of fig.figure.solved.slice(0, 2)) worstMiss = Math.max(worstMiss, leg.end.distanceTo(leg.target));
          fig.walker.feet.forEach((ft, k) => {
            if (was[k] && !ft.swinging) {
              const tile = Math.floor(ft.planted.z) * m.w + Math.floor(ft.planted.x);
              if (m.terrain![tile] === PUBLIC_STAIR) onTreads.push(ft.planted.y);
              if (m.terrain![tile] === PUBLIC_STAIR) {
                // the middle of the sole within 3 cm of the middle of a half tread, along the flight
                const run = Math.abs(d) === 1 ? ft.planted.x : ft.planted.z;
                const sign = d === 1 || d === m.w ? 1 : -1;
                const goingUp = from === start;
                const middle = run + (goingUp ? sign : -sign) * (FOOT.toe - FOOT.heel) / 2;
                offs.push(Math.abs((((middle % 0.5) + 0.5) % 0.5) - 0.25));
              }
            }
            was[k] = ft.swinging;
          });
        }
      }
      // all but the first steps onto the flight within 3 cm; those, taken
      // coming round onto it at an angle (placed along the way the body
      // goes, not along the flight), up to 22 cm, the heel at the edge
      expect(offs.filter((o) => o > 0.03).length).toBeLessThanOrEqual(2);
      expect(Math.max(...offs)).toBeLessThan(0.22);
      // a half tread (0.3 m up) a step, walking or running: a run is slowed
      // to the stair pace (1.5 m/s up, 2 m/s down; Chris, 2026-12-20,
      // "Capped"), where until then it took two treads a step at 4.4 m/s
      const rise = 0.3;
      const steps = onTreads.slice(1).map((y, k) => Math.abs(y - onTreads[k]));
      expect(onTreads.length).toBeGreaterThan(walk ? 15 : 7);
      expect(steps.filter((s) => Math.abs(s - rise) < 0.01).length).toBeGreaterThan(steps.length * 0.6);
      expect(Math.max(...steps)).toBeLessThan(rise + 0.16);
      expect(worstMiss).toBeLessThan(0.3);
    }
  });
});

describe('raised quarter drawing', () => {
  it('draws no face of the ground in the plane of a building wall standing on it', async () => {
    // Chris, 2026-12-21: the raised quarter's edges and the stairs on it
    // flickered where the ground's faces lay in the plane of a building's
    // walls (or a flight's steps, drawn from street level through the ground)
    const { terrainGeometry } = await import('../src/client/view/ground.ts');
    let checked = 0;
    for (const seed of [1, 2]) {
      const m = generateMap(seed, 192, 192);
      const geo = terrainGeometry(m);
      if (!geo) continue;
      const pos = geo.getAttribute('position');
      const faces = geo.groups[1];
      const treads = new Set<number>();
      for (const roof of m.roofs ?? []) for (const flight of roof.flights ?? []) for (let k = 1; k < flight.length; k++) treads.add(flight[k]);
      const building = (x: number, y: number): boolean => {
        const i = y * m.w + x;
        return x >= 0 && y >= 0 && x < m.w && y < m.h && m.blocked[i] === 1 && m.roof![i] > 0 && !treads.has(i);
      };
      for (let v = faces.start; v < faces.start + faces.count; v += 6) {
        const xs = [0, 1, 2, 3, 4, 5].map((k) => pos.getX(v + k));
        const zs = [0, 1, 2, 3, 4, 5].map((k) => pos.getZ(v + k));
        const ys = [0, 1, 2, 3, 4, 5].map((k) => pos.getY(v + k));
        const top = Math.max(...ys);
        // only the faces on a tile edge (a stair's inner risers are inside its tile)
        const alongX = xs.every((x) => Math.abs(x - xs[0]) < 1e-6) && Number.isInteger(xs[0]);
        const alongZ = zs.every((z) => Math.abs(z - zs[0]) < 1e-6) && Number.isInteger(zs[0]);
        if (!alongX && !alongZ) continue;
        const sides: [number, number][] = alongX
          ? [[xs[0] - 1, Math.floor(Math.min(...zs))], [xs[0], Math.floor(Math.min(...zs))]]
          : [[Math.floor(Math.min(...xs)), zs[0] - 1], [Math.floor(Math.min(...xs)), zs[0]]];
        for (const [x, y] of sides) {
          if (!building(x, y)) continue;
          checked++;
          expect(top).toBeLessThanOrEqual(m.ground![y * m.w + x] / 10 + 1e-6);
        }
      }
    }
    expect(checked).toBeGreaterThan(10);
  });

  it("draws a building's flight on the raised ground from that ground, its sides in from the tile edges", async () => {
    // until 2026-12-21 each step was a box from street level up, its sides on
    // the tile's edges, in the plane of the raised ground's own faces there
    const { Stairs } = await import('../src/client/view/stairs.ts');
    let raised = 0;
    for (const seed of [1, 2, 3]) {
      const m = generateMap(seed, 192, 192);
      if (!m.ground) continue;
      const stairs = new Stairs();
      stairs.build(m, new THREE.Group());
      const inner = stairs as unknown as { pieceTile: number[]; pieceMatrix: THREE.Matrix4[] };
      const treads = new Set<number>();
      for (const roof of m.roofs ?? []) for (const flight of roof.flights ?? []) for (let k = 1; k < flight.length; k++) treads.add(flight[k]);
      const pos = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      const size = new THREE.Vector3();
      inner.pieceTile.forEach((tile, i) => {
        if (!treads.has(tile) || !m.ground![tile]) return;
        inner.pieceMatrix[i].decompose(pos, quat, size);
        // the steps (axis-aligned, a tile across), not the posts and rails
        if (Math.abs(quat.w) < 0.9999 || size.y < 0.3 || Math.max(size.x, size.z) < 0.5) return;
        raised++;
        const g = m.ground![tile] / 10;
        expect(pos.y - size.y / 2).toBeGreaterThan(g - 0.1);
        const tx = tile % m.w;
        const ty = Math.floor(tile / m.w);
        // across the flight, its sides at least 2 cm in from the tile's edges
        const [lo, hi] = size.x >= 0.9 ? [pos.x - size.x / 2 - tx, pos.x + size.x / 2 - tx] : [pos.z - size.z / 2 - ty, pos.z + size.z / 2 - ty];
        expect(lo).toBeGreaterThan(0.02);
        expect(hi).toBeLessThan(0.98);
      });
    }
    expect(raised).toBeGreaterThan(0);
  });
});
