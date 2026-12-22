// SPDX-License-Identifier: Apache-2.0
// Core sim: maths, pathfinding, formations, determinism, the purity rules
// that keep the sim free of browser and floating-point state, and the basic
// rules of senses, combat, cover, loot, police, missions and the city.
import { AWARE, LOOKOUT, POLICE_RESPONSE, SUPPRESS, UNIT_TYPES, WEAPONS } from '#theme/content/combat.ts';
import { AGENT_BUILDS, capacity } from '#theme/content/agents.ts';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LEG } from '../src/sim/commands.ts';
import {
  fitKit,
  AGENT,
  HOSTILE,
  POLICE,
  MISSION_RUNNING,
  MISSION_EXTRACT,
  MISSION_WON,
  MISSION_LOST,
  EXTRACT_RADIUS,
  MISSION_GUARDS,
  unitById,
  heatOf,
  coverAgainst,
  fireLine,
  hitChance,
  addEvent,
  CALM,
  CIVILIAN,
  CURIOUS,
  FLEEING,
  dist,
  tileLine,
  updateVision,
  makeVision,
  createWorld,
  FORMATIONS,
  findPath,
  generateMap,
  hashWorld,
  hungarian,
  isBlocked,
  nearestWalkable,
  loadOf,
  capacityOf,
  layerAt,
  isqrt,
  cosDegrees,
  ONE,
  issue,
  legalizeSlots,
  makeReplay,
  nextInt,
  placeSlots,
  planMove,
  restore,
  runReplay,
  seedRng,
  segmentClear,
  slotOffsets,
  smoothPath,
  snapshot,
  step,
  tileCenter,
  tileOf,
  type GameMap,
  type World,
  districtAt,
  landmarkAt,
  isRoad,
  DOWNTOWN,
  MARKET,
  INDUSTRIAL,
  ARCOLOGY,
  CIVIC_SQUARE,
  CONTAINER_YARD,
  NIGHT_MARKET,
  ROAD_WIDTH,
} from '../src/sim/index.ts';

function openMap(w: number, h: number): GameMap {
  return {
    w,
    h,
    seed: 0,
    blocked: new Uint8Array(w * h),
    height: new Uint8Array(w * h),
    spawnX: 1,
    spawnY: 1,
  };
}

function wall(m: GameMap, x: number, y0: number, y1: number): void {
  for (let y = y0; y <= y1; y++) m.blocked[y * m.w + x] = 1;
}

function run(w: World, ticks: number): void {
  for (let i = 0; i < ticks; i++) step(w);
}

describe('math', () => {
  it('isqrt is exact', () => {
    const rng = seedRng(1);
    for (let i = 0; i < 5000; i++) {
      const n = nextInt(rng, 2_000_000_000);
      const r = isqrt(n);
      expect(r * r <= n && (r + 1) * (r + 1) > n).toBe(true);
    }
    expect(isqrt(0)).toBe(0);
    expect(isqrt(1)).toBe(1);
    expect(isqrt(16)).toBe(4);
  });

  it('cosDegrees is within 0.2% of the cosine at every whole degree', () => {
    for (let d = -360; d <= 360; d++) {
      const want = Math.cos((d * Math.PI) / 180) * ONE;
      expect(Math.abs(cosDegrees(d) - want)).toBeLessThan(ONE * 0.002 + 1);
    }
    expect(cosDegrees(0)).toBe(ONE);
    expect(cosDegrees(90)).toBe(0);
    expect(cosDegrees(180)).toBe(-ONE);
  });
});

describe('pathfinding', () => {
  it('routes around a wall and never cuts corners', () => {
    const m = openMap(20, 20);
    wall(m, 10, 0, 15);
    const p = findPath(m, 2, 2, 18, 2)!;
    expect(p).not.toBeNull();
    for (let i = 1; i < p.length; i++) {
      const a = p[i - 1];
      const b = p[i];
      const ax = a % m.w, ay = Math.floor(a / m.w), bx = b % m.w, by = Math.floor(b / m.w);
      expect(isBlocked(m, bx, by)).toBe(false);
      if (ax !== bx && ay !== by) {
        expect(isBlocked(m, bx, ay)).toBe(false);
        expect(isBlocked(m, ax, by)).toBe(false);
      }
    }
    // must pass below the wall end at y=15
    expect(p.some((t) => Math.floor(t / m.w) >= 16)).toBe(true);
  });

  it('returns null when the goal is sealed off', () => {
    const m = openMap(20, 20);
    wall(m, 10, 0, 19);
    expect(findPath(m, 2, 2, 18, 2)).toBeNull();
  });

  it('smoothed waypoints are all mutually visible in sequence', () => {
    const m = generateMap(7);
    const sx = m.spawnX, sy = m.spawnY;
    const [gx, gy] = nearestWalkable(m, 110, 110);
    const tiles = findPath(m, sx, sy, gx, gy)!;
    expect(tiles).not.toBeNull();
    const wp = smoothPath(m, tileCenter(sx), tileCenter(sy), tiles, tileCenter(gx), tileCenter(gy), 330);
    let px = tileCenter(sx), py = tileCenter(sy);
    for (let i = 0; i < wp.length; i += 2) {
      expect(segmentClear(m, px, py, wp[i], wp[i + 1], 330)).toBe(true);
      px = wp[i];
      py = wp[i + 1];
    }
    expect(wp.length / 2).toBeLessThan(tiles.length / 2);
  });

  it('generated maps are fully connected from spawn', () => {
    for (const seed of [1, 2, 3]) {
      const m = generateMap(seed);
      let walk = 0;
      for (let i = 0; i < m.w * m.h; i++) if (!m.blocked[i]) walk++;
      expect(walk).toBeGreaterThan(m.w * m.h * 0.35);
      // a few random walkable tiles must be reachable
      const rng = seedRng(seed);
      let checked = 0;
      while (checked < 5) {
        const x = nextInt(rng, m.w), y = nextInt(rng, m.h);
        if (isBlocked(m, x, y)) continue;
        expect(findPath(m, m.spawnX, m.spawnY, x, y, 100000)).not.toBeNull();
        checked++;
      }
    }
  });
});

describe('assignment', () => {
  function brute(cost: number[][]): number {
    const n = cost.length;
    let best = Infinity;
    const perm = [...Array(n).keys()];
    const go = (k: number): void => {
      if (k === n) {
        best = Math.min(best, perm.reduce((s, j, i) => s + cost[i][j], 0));
        return;
      }
      for (let i = k; i < n; i++) {
        [perm[k], perm[i]] = [perm[i], perm[k]];
        go(k + 1);
        [perm[k], perm[i]] = [perm[i], perm[k]];
      }
    };
    go(0);
    return best;
  }
  it('hungarian matches brute force on random matrices', () => {
    const rng = seedRng(42);
    for (let t = 0; t < 200; t++) {
      const n = 1 + nextInt(rng, 6);
      const cost = Array.from({ length: n }, () => Array.from({ length: n }, () => nextInt(rng, 10000)));
      const a = hungarian(cost);
      expect(new Set(a).size).toBe(n);
      expect(a.reduce((s, j, i) => s + cost[i][j], 0)).toBe(brute(cost));
    }
  });
});

describe('formations', () => {
  it('every formation gives n distinct, legal, walkable slots', () => {
    const m = generateMap(3);
    const cx = tileCenter(m.spawnX), cy = tileCenter(m.spawnY);
    for (const f of FORMATIONS) {
      for (const n of [1, 2, 4, 7, 12]) {
        const ideal = placeSlots(slotOffsets(f, n, 1500), cx, cy, 0, -1024);
        const legal = legalizeSlots(m, cx, cy, ideal, 350);
        expect(legal.length).toBe(n);
        const tiles = new Set(legal.map(([x, y]) => `${tileOf(x)},${tileOf(y)}`));
        expect(tiles.size).toBe(n);
        for (const [x, y] of legal) expect(isBlocked(m, tileOf(x), tileOf(y))).toBe(false);
      }
    }
  });

  it('a line ordered against a wall folds back to the reachable side', () => {
    const m = openMap(30, 30);
    wall(m, 15, 0, 29);
    // centre right next to the wall, facing the wall: half the line would be inside/behind it
    const cx = tileCenter(14), cy = tileCenter(15);
    const ideal = placeSlots(slotOffsets('line', 6, 1500), cx, cy, 1024, 0);
    const legal = legalizeSlots(m, cx, cy, ideal, 350);
    for (const [x] of legal) expect(tileOf(x)).toBeLessThan(15);
  });
});

describe('world', () => {
  it('a squad reaches its formation slots and takes the ordered facing', () => {
    const w = createWorld({ seed: 11, civilians: 0, incidents: false });
    const ids = w.units.filter((u) => u.kind === AGENT).map((u) => u.id);
    const tx = tileCenter(w.map.spawnX + 14);
    const ty = tileCenter(w.map.spawnY);
    const plan = planMove(w, ids, tx, ty, 'line', 1500, 1024, 0)!;
    issue(w, { t: 'move', ids, x: tx, y: ty, formation: 'line', spacing: 1500, fx: 1024, fy: 0, together: false });
    run(w, 400);
    plan.ids.forEach((id, i) => {
      const u = w.units[id - 1];
      expect(u.moving).toBe(false);
      const [sx, sy] = plan.slots[i];
      expect(Math.hypot(u.x - sx, u.y - sy)).toBeLessThan(800);
      expect(u.fx).toBe(1024);
    });
  });

  it('arrive-together makes the squad arrive within a few ticks of each other', () => {
    const w = createWorld({ seed: 5, civilians: 0, incidents: false });
    const ids = w.units.filter((u) => u.kind === AGENT).map((u) => u.id);
    // spread the squad out first
    issue(w, { t: 'move', ids, x: tileCenter(w.map.spawnX), y: tileCenter(w.map.spawnY), formation: 'spread', spacing: 3000, together: false });
    run(w, 200);
    const tx = tileCenter(w.map.spawnX);
    const ty = tileCenter(w.map.spawnY + 18);
    issue(w, { t: 'move', ids, x: tx, y: ty, formation: 'box', spacing: 1500, together: true });
    const arrivedAt = new Map<number, number>();
    for (let i = 0; i < 600 && arrivedAt.size < ids.length; i++) {
      step(w);
      for (const id of ids) if (!w.units[id - 1].moving && !arrivedAt.has(id)) arrivedAt.set(id, w.tick);
    }
    expect(arrivedAt.size).toBe(ids.length);
    const times = [...arrivedAt.values()];
    expect(Math.max(...times) - Math.min(...times)).toBeLessThanOrEqual(12);
  });

  it('queued waypoints are followed in order without stopping', () => {
    const w = createWorld({ seed: 1, civilians: 0, incidents: false });
    const ids = w.units.filter((u) => u.kind === AGENT).map((u) => u.id);
    const ax = tileCenter(80);
    const ay = tileCenter(55);
    const bx = tileCenter(80);
    const by = tileCenter(80);
    issue(w, { t: 'move', ids, x: ax, y: ay, formation: 'column', spacing: 1500, together: true });
    // where each unit's first-leg slot is
    const legA = new Map(ids.map((id) => [id, [w.units[id - 1].legs[0], w.units[id - 1].legs[1]]]));
    const plan = planMove(w, ids, bx, by, 'column', 1500, undefined, undefined, true)!;
    issue(w, { t: 'move', ids, x: bx, y: by, formation: 'column', spacing: 1500, together: true, queue: true });
    for (const id of ids) expect(w.units[id - 1].legs.length).toBe(2 * LEG);
    const nearA = new Set<number>();
    const arrivedAt = new Map<number, number>();
    for (let i = 0; i < 900 && arrivedAt.size < ids.length; i++) {
      step(w);
      for (const id of ids) {
        const u = w.units[id - 1];
        const [lx, ly] = legA.get(id)!;
        if (Math.hypot(u.x - lx, u.y - ly) < 1500) nearA.add(id);
        if (!u.moving && !arrivedAt.has(id)) {
          // nobody stops at the first waypoint
          expect(nearA.has(id)).toBe(true);
          arrivedAt.set(id, w.tick);
        }
      }
    }
    expect(arrivedAt.size).toBe(ids.length);
    expect(nearA.size).toBe(ids.length);
    plan.ids.forEach((id, i) => {
      const u = w.units[id - 1];
      expect(Math.hypot(u.x - plan.slots[i][0], u.y - plan.slots[i][1])).toBeLessThan(800);
    });
    const times = [...arrivedAt.values()];
    expect(Math.max(...times) - Math.min(...times)).toBeLessThanOrEqual(15);
  });

  it('a plain move after a route replaces the whole route', () => {
    const w = createWorld({ seed: 1, civilians: 0, incidents: false });
    const ids = w.units.filter((u) => u.kind === AGENT).map((u) => u.id);
    issue(w, { t: 'move', ids, x: tileCenter(80), y: tileCenter(55), formation: 'line', spacing: 1500, together: false });
    issue(w, { t: 'move', ids, x: tileCenter(80), y: tileCenter(80), formation: 'line', spacing: 1500, together: false, queue: true });
    issue(w, { t: 'move', ids, x: tileCenter(55), y: tileCenter(30), formation: 'line', spacing: 1500, together: false });
    for (const id of ids) expect(w.units[id - 1].legs.length).toBe(LEG);
  });

  it('no unit ever ends a tick inside a wall (on its own level)', () => {
    const w = createWorld({ seed: 9, civilians: 60 });
    const ids = w.units.filter((u) => u.kind === AGENT).map((u) => u.id);
    const rng = seedRng(99);
    for (let t = 0; t < 1500; t++) {
      if (t % 150 === 0) {
        const x = tileCenter(4 + nextInt(rng, w.map.w - 8));
        const y = tileCenter(4 + nextInt(rng, w.map.h - 8));
        issue(w, { t: 'move', ids, x, y, formation: FORMATIONS[t % 5], spacing: 1200, together: t % 300 === 0 });
      }
      step(w);
      for (const u of w.units) expect(isBlocked(w.map, tileOf(u.x), tileOf(u.y), u.layer)).toBe(false);
    }
  });
});

describe('determinism', () => {
  function scripted(seed: number): World {
    const w = createWorld({ seed, civilians: 40, hostiles: 8, police: true, mission: true });
    const ids = w.units.filter((u) => u.kind === AGENT).map((u) => u.id);
    const foe = w.units.find((u) => u.kind === HOSTILE)!.id;
    const orders: [number, number, number][] = [
      [10, 20, 30],
      [200, 90, 40],
      [450, 40, 100],
      [700, 100, 100],
    ];
    for (let t = 0; t < 1000; t++) {
      for (const [at, x, y] of orders) {
        if (t === at) issue(w, { t: 'move', ids, x: tileCenter(x), y: tileCenter(y), formation: 'wedge', spacing: 1400, together: true });
      }
      // a queued waypoint route as well
      if (t === 460) issue(w, { t: 'move', ids, x: tileCenter(70), y: tileCenter(100), formation: 'column', spacing: 1400, together: true, queue: true });
      // events that civilians react to
      if (t === 300) issue(w, { t: 'event', kind: 1, x: tileCenter(60), y: tileCenter(60) });
      if (t === 620) issue(w, { t: 'event', kind: 0, x: w.units[0].x + 8000, y: w.units[0].y });
      // stances and an attack order
      if (t === 150) issue(w, { t: 'stance', ids, stance: 0 });
      if (t === 800) issue(w, { t: 'stance', ids: ids.slice(0, 2), stance: 2 });
      if (t === 820) issue(w, { t: 'attack', ids: ids.slice(2), target: foe });
      step(w);
    }
    return w;
  }

  it('two identical runs produce the same hash', () => {
    expect(hashWorld(scripted(21))).toBe(hashWorld(scripted(21)));
    expect(hashWorld(scripted(21))).not.toBe(hashWorld(scripted(22)));
  });

  it('a replay of the command log reproduces the run exactly', () => {
    const w = scripted(33);
    const r = makeReplay(w);
    const again = runReplay(JSON.parse(JSON.stringify(r)));
    expect(hashWorld(again)).toBe(r.hash);
  });

  it('snapshot and restore mid-run continues identically', () => {
    const a = createWorld({ seed: 4, civilians: 30 });
    const ids = a.units.filter((u) => u.kind === AGENT).map((u) => u.id);
    issue(a, { t: 'move', ids, x: tileCenter(100), y: tileCenter(100), formation: 'column', spacing: 1200, together: false });
    run(a, 300);
    const b = restore(snapshot(a));
    expect(hashWorld(b)).toBe(hashWorld(a));
    run(a, 500);
    run(b, 500);
    expect(hashWorld(b)).toBe(hashWorld(a));
  });
});

describe('sim purity', () => {
  it('sim code uses no nondeterministic or engine-approximated APIs', () => {
    for (const dir of [join(__dirname, '..', 'src', 'sim'), join(__dirname, '..', 'themes', 'starter', 'content')]) {
    const banned = [
      /Math\.random/,
      /Date\.now/,
      /new Date/,
      /performance\.now/,
      /Math\.(sin|cos|tan|atan2?|asin|acos|exp|log|pow|cbrt|hypot)\b/,
      /\bdocument\b/,
      /\bwindow\b/,
      /from ['"]three['"]/,
    ];
      for (const f of readdirSync(dir)) {
        const src = readFileSync(join(dir, f), 'utf8').replace(/\/\/.*$/gm, '');
        for (const re of banned) expect(re.test(src), `${f} uses ${re}`).toBe(false);
      }
    }
  });
});

describe('senses', () => {
  it('agents see around them, not through buildings, and remember what they saw', () => {
    const w = createWorld({ seed: 5, civilians: 0, incidents: false });
    const m = w.map;
    const a = w.units[0];
    const ax = tileOf(a.x);
    const ay = tileOf(a.y);
    expect(w.vision.vis[ay * m.w + ax]).toBe(1);
    // every visible tile has a clear line from some agent, and none is behind a wall
    let checked = 0;
    for (let y = 0; y < m.h; y++) {
      for (let x = 0; x < m.w; x++) {
        if (!w.vision.vis[y * m.w + x] || m.blocked[y * m.w + x]) continue;
        const ok = w.units.some((u) => tileLine(m, tileOf(u.x), tileOf(u.y), x, y));
        if (ok) checked++;
      }
    }
    expect(checked).toBeGreaterThan(50);
    // far corner unseen
    expect(w.vision.seen[0]).toBe(0);
    // walk away: what was seen stays explored, no longer visible
    const ids = w.units.filter((u) => u.kind === AGENT).map((u) => u.id);
    const before = w.vision.seen.reduce((n, v) => n + v, 0);
    issue(w, { t: 'move', ids, x: tileCenter(ax + 40 < m.w ? ax + 40 : ax - 40), y: a.y, formation: 'column', spacing: 1400, together: false });
    for (let t = 0; t < 400; t++) step(w);
    const after = w.vision.seen.reduce((n, v) => n + v, 0);
    expect(after).toBeGreaterThan(before);
    expect(w.vision.seen[ay * m.w + ax]).toBe(1);
  });

  it('vision stays cheap enough for 12 agents', () => {
    const m = generateMap(9);
    const v = makeVision(m);
    const viewers: number[] = [];
    for (let i = 0; i < 12; i++) viewers.push(20 + i * 7, 30 + (i % 4) * 15);
    const t0 = performance.now();
    for (let i = 0; i < 50; i++) updateVision(m, v, viewers);
    expect((performance.now() - t0) / 50).toBeLessThan(8);
  });

  it('an explosion sends nearby civilians running and draws distant ones to look', () => {
    const w = createWorld({ seed: 11, civilians: 160, incidents: false });
    for (let t = 0; t < 40; t++) step(w);
    const civs = w.units.filter((u) => u.kind === CIVILIAN);
    // put the blast on open ground near the middle of the crowd
    const c = civs[0];
    const ex = c.x;
    const ey = c.y + 3000;
    const startD = new Map(civs.map((u) => [u.id, dist(u.x, u.y, ex, ey)]));
    addEvent(w, 1, ex, ey);
    const fleeing = civs.filter((u) => u.mood === FLEEING);
    const curious = civs.filter((u) => u.mood === CURIOUS);
    expect(fleeing.length).toBeGreaterThan(0);
    expect(curious.length).toBeGreaterThan(0);
    for (const u of fleeing) expect(startD.get(u.id)!).toBeLessThan(25000);
    for (let t = 0; t < 300; t++) step(w);
    // runners end up further away; onlookers closer, but outside the danger range
    const fled = fleeing.filter((u) => dist(u.x, u.y, ex, ey) > startD.get(u.id)!).length;
    expect(fled / fleeing.length).toBeGreaterThan(0.7);
    const looked = curious.filter((u) => dist(u.x, u.y, ex, ey) < startD.get(u.id)!).length;
    expect(looked / curious.length).toBeGreaterThan(0.6);
    for (const u of curious) expect(dist(u.x, u.y, ex, ey)).toBeGreaterThan(20000);
    // and everyone calms down eventually
    for (let t = 0; t < 1200; t++) step(w);
    expect(civs.filter((u) => u.mood !== CALM).length).toBeLessThan(civs.length / 10);
  });

  it('events are marked seen or only heard, with a fuzzed echo position', () => {
    const w = createWorld({ seed: 3, civilians: 0, incidents: false });
    const a = w.units[0];
    const near = addEvent(w, 0, a.x + 3000, a.y)!;
    expect(near.seen).toBe(1);
    expect(near.heard).toBe(1);
    // a gunshot well out of sight but within hearing
    const m = w.map;
    let far = null;
    for (let r = 30; r < 65 && !far; r += 5) {
      for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r]]) {
        const x = tileOf(a.x) + dx;
        const y = tileOf(a.y) + dy;
        if (x < 1 || y < 1 || x >= m.w - 1 || y >= m.h - 1) continue;
        if (w.vision.vis[y * m.w + x] || m.blocked[y * m.w + x]) continue;
        far = addEvent(w, 0, tileCenter(x), tileCenter(y));
        break;
      }
    }
    expect(far).not.toBeNull();
    expect(far!.seen).toBe(0);
    expect(far!.heard).toBe(1);
    expect(dist(far!.ex, far!.ey, far!.x, far!.y)).toBeLessThan(12000);
  });
});

describe('combat', () => {
  function skirmish(stance: number) {
    // no random test events: an alarm going off nearby would wake the patrol whatever the stance
    const w = createWorld({ seed: 7, agents: 4, civilians: 40, hostiles: 4, size: 128, incidents: false });
    const ag = w.units.filter((u) => u.kind === AGENT);
    const ho = w.units.filter((u) => u.kind === HOSTILE);
    issue(w, { t: 'stance', ids: ag.map((u) => u.id), stance });
    let spotted = -1;
    for (let i = 0; i < 2400; i++) {
      if (i % 100 === 0) {
        const h = ho.find((u) => u.hp > 0);
        const live = ag.filter((u) => u.hp > 0).map((u) => u.id);
        if (h && live.length) issue(w, { t: 'move', ids: live, x: h.x, y: h.y, formation: 'line', spacing: 1600, together: false });
      }
      step(w);
      if (spotted < 0 && ho.some((u) => u.alert)) spotted = w.tick;
      if (!ho.some((u) => u.hp > 0) || !ag.some((u) => u.hp > 0)) break;
    }
    return { w, ag, ho, spotted };
  }

  it('a squad that walks into a hostile patrol ends the fight with casualties', () => {
    const { w, ag, ho } = skirmish(1);
    const dead = [...ag, ...ho].filter((u) => u.hp <= 0).length;
    expect(dead).toBeGreaterThanOrEqual(4);
    expect(ho.every((u) => u.hp <= 0) || ag.every((u) => u.hp <= 0)).toBe(true);
    // the dead stay put and stop shooting
    for (const u of [...ag, ...ho]) if (u.hp <= 0) expect(u.moving).toBe(false);
    expect(w.shots.every((s) => w.units[s.from - 1].hp > 0 || w.tick - s.tick > 0)).toBe(true);
  });

  it('covert agents get much closer before the patrol notices them', () => {
    const covert = skirmish(0).spotted;
    const ready = skirmish(1).spotted;
    expect(ready).toBeGreaterThan(0);
    // never noticed at all counts as closer still
    expect(covert < 0 || covert > ready + 100).toBe(true);
  });

  it('an attack order makes the whole squad close in on and drop that target', () => {
    const w = createWorld({ seed: 7, agents: 4, civilians: 40, hostiles: 8, size: 128 });
    const ag = w.units.filter((u) => u.kind === AGENT);
    const tgt = w.units.filter((u) => u.kind === HOSTILE)[5];
    issue(w, { t: 'attack', ids: ag.map((u) => u.id), target: tgt.id });
    for (let i = 0; i < 1500 && tgt.hp > 0; i++) step(w);
    expect(tgt.hp).toBe(0);
    step(w);
    expect(ag.every((u) => u.focus === 0)).toBe(true);
  });

  it('hostile squads keep walking the streets when nothing is going on', () => {
    const w = createWorld({ seed: 5, agents: 1, civilians: 0, hostiles: 8, size: 192, incidents: false });
    const ho = w.units.filter((u) => u.kind === HOSTILE);
    const start = ho.map((u) => [u.x, u.y]);
    let movingTicks = 0;
    const T = 1200;
    for (let i = 0; i < T; i++) {
      step(w);
      if (ho.some((u) => u.moving)) movingTicks++;
    }
    expect(movingTicks / T).toBeGreaterThan(0.8);
    // each squad has wandered well away from where it started
    for (let g = 0; g < 2; g++) expect(dist(ho[g * 4].x, ho[g * 4].y, start[g * 4][0], start[g * 4][1])).toBeGreaterThan(15000);
  });

  it('gunfire is heard: shots make gunfire events', () => {
    const { w } = skirmish(1);
    expect(w.incidents.some((i) => i.kind === 0)).toBe(true);
  });
});

describe('cover', () => {
  /** Open 40x24 map with a low wall (x = 20, y 6..17) and a building block (x 8..11, y 2..5). */
  function coverMap(): GameMap {
    const m = openMap(40, 24);
    m.low = new Uint8Array(m.w * m.h);
    for (let y = 6; y <= 17; y++) {
      m.blocked[y * m.w + 20] = 1;
      m.height[y * m.w + 20] = 10;
      m.low[y * m.w + 20] = 1;
    }
    for (let y = 2; y <= 5; y++)
      for (let x = 8; x <= 11; x++) {
        m.blocked[y * m.w + x] = 1;
        m.height[y * m.w + x] = 60;
      }
    return m;
  }

  it('a low wall gives half cover from the far side only; a building edge gives full', () => {
    const m = coverMap();
    expect(coverAgainst(m, 19, 10, 30, 10)).toBe(1); // tucked behind the wall
    expect(coverAgainst(m, 19, 10, 5, 10)).toBe(0); // shooter on the same side
    expect(coverAgainst(m, 19, 10, 20, 11)).toBe(0); // point blank
    expect(coverAgainst(m, 12, 4, 2, 4)).toBe(2); // against the building, shooter beyond it
    expect(coverAgainst(m, 12, 6, 2, 0)).toBe(2); // the building's corner shields a diagonal shot
  });

  it('shots pass over low walls, not through buildings, and can lean round a corner', () => {
    const m = coverMap();
    expect(tileLine(m, 15, 10, 30, 10)).toBe(true);
    expect(tileLine(m, 2, 4, 20, 4)).toBe(false);
    // a unit just past the building's corner leans out to see along the street
    expect(fireLine(m, 12, 5, 2, 6)).toBe(true);
  });

  /** A world on the cover map with one agent and one hostile. */
  function duel(ax: number, ay: number, hx: number, hy: number): World {
    const w = createWorld({ seed: 1, agents: 1, civilians: 0, incidents: false, size: 64 });
    w.map = coverMap();
    w.vision = makeVision(w.map);
    const a = w.units[0];
    a.x = tileCenter(ax);
    a.y = tileCenter(ay);
    issue(w, { t: 'spawn', kind: HOSTILE, x: tileCenter(hx), y: tileCenter(hy) });
    return w;
  }

  it('cover lowers the chance to be hit', () => {
    const w = duel(19, 10, 30, 10);
    const [a, h] = w.units;
    const open = duel(17, 3, 30, 3);
    expect(hitChance(w, h, a)).toBeLessThan(hitChance(open, open.units[1], open.units[0]) - 15);
  });

  it('in a firefight an agent in the open steps behind nearby cover', () => {
    const w = duel(17, 12, 32, 12);
    const [a, h] = w.units;
    h.weapon = -1; // unarmed target so the agent survives to be checked
    h.inv = [];
    h.hp = h.maxHp = 100000;
    for (let i = 0; i < 120 && a.cover === 0; i++) step(w);
    expect(a.cover).toBe(1);
    expect(tileOf(a.x)).toBe(19);
    expect(a.target).toBe(h.id);
  });
});

describe('loot', () => {
  function field(): World {
    const w = createWorld({ seed: 2, agents: 1, civilians: 0, incidents: false, size: 64 });
    w.map = openMap(40, 24);
    w.vision = makeVision(w.map);
    const a = w.units[0];
    a.x = tileCenter(5);
    a.y = tileCenter(5);
    // looking east, where the gang members go (a view cone, sight.ts)
    Object.assign(a, { fx: 1024, fy: 0, lookX: 1024, lookY: 0 });
    return w;
  }

  it('a fallen hostile drops what it carried', () => {
    const w = field();
    issue(w, { t: 'spawn', kind: HOSTILE, x: tileCenter(10), y: tileCenter(10) });
    const h = w.units[1];
    h.inv = [3, 2];
    h.weapon = 3;
    h.frags = 1;
    h.hp = 1;
    const a = w.units[0];
    a.x = tileCenter(12);
    a.y = tileCenter(10);
    for (let i = 0; i < 200 && h.hp > 0; i++) step(w);
    expect(h.hp).toBe(0);
    expect(h.inv).toEqual([]);
    expect(h.weapon).toBe(-1);
    expect(w.drops.filter((d) => d.weapon >= 0).map((d) => d.weapon).sort()).toEqual([2, 3]);
    // and its grenade, as kit
    expect(w.drops.filter((d) => d.weapon < 0).map((d) => [d.kit, d.count])).toEqual([[0, 1]]);
    expect(h.frags).toBe(0);
  });

  it('an agent picks up a weapon by walking over it, or when sent for it', () => {
    const w = field();
    const a = w.units[0];
    a.inv = [1];
    a.weapon = 1;
    w.drops.push({ from: 0, id: w.nextDrop++, weapon: 2, ammo: 5, x: tileCenter(10), y: tileCenter(5), tick: 0 });
    w.drops.push({ from: 0, id: w.nextDrop++, weapon: 3, ammo: 6, x: tileCenter(20), y: tileCenter(15), tick: 0 });
    issue(w, { t: 'move', ids: [a.id], x: tileCenter(14), y: tileCenter(5), formation: 'line', spacing: 1500, together: false });
    for (let i = 0; i < 200; i++) step(w);
    expect(a.inv).toEqual([1, 2]);
    expect(a.weapon).toBe(1);
    issue(w, { t: 'pickup', ids: [a.id], drop: 2 });
    for (let i = 0; i < 300 && w.drops.length; i++) step(w);
    expect(a.inv).toEqual([1, 2, 3]);
    expect(w.drops).toEqual([]);
    expect(a.pickup).toBe(0);
  });

  it('an agent switches to the gun that suits the range', () => {
    for (const [hx, want] of [[30, 2], [8, 3]] as const) {
      const w = field();
      const a = w.units[0];
      a.inv = [3, 2];
      a.weapon = hx === 30 ? 3 : 2;
      issue(w, { t: 'spawn', kind: HOSTILE, x: tileCenter(hx), y: tileCenter(5) });
      const h = w.units[1];
      h.weapon = -1;
      h.inv = [];
      h.hp = h.maxHp = 100000;
      // the unarmed hostile wanders off, so look only at the opening moments
      for (let i = 0; i < 20 && a.weapon !== want; i++) step(w);
      expect(a.weapon).toBe(want);
    }
  });
});

describe('ammo', () => {
  function range(): World {
    const w = createWorld({ seed: 3, agents: 1, civilians: 0, incidents: false, size: 64 });
    w.map = openMap(40, 24);
    w.vision = makeVision(w.map);
    const a = w.units[0];
    a.x = tileCenter(5);
    a.y = tileCenter(5);
    Object.assign(a, { fx: 1024, fy: 0, lookX: 1024, lookY: 0 });
    issue(w, { t: 'spawn', kind: HOSTILE, x: tileCenter(12), y: tileCenter(5) });
    const h = w.units[1];
    h.weapon = -1;
    h.inv = [];
    h.hp = h.maxHp = 1000000;
    return w;
  }

  it('a gun runs dry after a magazine and reloads before firing again', () => {
    const w = range();
    const [a, h] = w.units;
    a.inv = [2];
    a.weapon = 2;
    const mag = WEAPONS[2].mag;
    let shots = 0;
    let reloadSeen = false;
    for (let i = 0; i < 400 && shots <= mag; i++) {
      h.x = tileCenter(12); // keep the target in place
      h.y = tileCenter(5);
      step(w);
      shots += w.shots.filter((s) => s.tick === w.tick - 1 && s.from === a.id).length;
      if (a.reloading) {
        reloadSeen = true;
        expect(shots).toBe(mag);
      }
    }
    expect(reloadSeen).toBe(true);
    expect(shots).toBe(mag + 1);
    expect(a.ammo[2]).toBe(mag - 1);
  });

  it('with the magazine empty an agent draws a loaded gun rather than reload', () => {
    const w = range();
    const [a] = w.units;
    a.inv = [3, 0];
    a.weapon = 3;
    a.ammo[3] = 0;
    for (let i = 0; i < 12; i++) step(w);
    expect(a.reloading).toBe(0);
    expect(a.weapon).toBe(0);
  });

  it('out of a fight agents top up every carried gun', () => {
    const w = createWorld({ seed: 3, agents: 1, civilians: 0, incidents: false, size: 64 });
    const a = w.units[0];
    a.inv = [1, 0];
    a.weapon = 1;
    a.ammo[1] = 3;
    a.ammo[0] = 1;
    for (let i = 0; i < 200; i++) step(w);
    expect(a.ammo[1]).toBe(WEAPONS[1].mag);
    expect(a.ammo[0]).toBe(WEAPONS[0].mag);
    expect(a.reloading).toBe(0);
  });

  it('a picked-up gun keeps the rounds it was dropped with', () => {
    const w = range();
    const [a] = w.units;
    w.units[1].hp = 0;
    w.drops.push({ from: 0, id: w.nextDrop++, weapon: 3, ammo: 2, x: a.x, y: a.y, tick: 0 });
    a.inv = [1];
    a.weapon = 1;
    step(w);
    expect(a.inv).toContain(3);
    expect(a.ammo[3]).toBe(2);
  });
});

describe('districts and landmarks', () => {
  it('a city has a downtown at its centre and every other district around it', () => {
    let all = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const m = generateMap(seed, 192, 192);
      expect(districtAt(m, m.spawnX + 4, m.spawnY + 4)).toBe(DOWNTOWN);
      const kinds = new Set(m.districts);
      if (kinds.size === 4) all++;
    }
    expect(all).toBeGreaterThanOrEqual(6);
  });

  it('districts build differently: downtown taller than the market, which has more, smaller buildings', () => {
    const stat = [0, 0, 0, 0].map(() => ({ h: 0, n: 0 }));
    for (let seed = 1; seed <= 6; seed++) {
      const m = generateMap(seed, 192, 192);
      for (let i = 0; i < m.w * m.h; i++) {
        if (!m.blocked[i] || m.height[i] < 30 || landmarkAt(m, i % m.w, Math.floor(i / m.w))) continue;
        const s = stat[districtAt(m, i % m.w, Math.floor(i / m.w))];
        s.h += m.height[i];
        s.n++;
      }
    }
    const mean = stat.map((s) => s.h / Math.max(1, s.n));
    expect(mean[DOWNTOWN]).toBeGreaterThan(mean[MARKET] * 1.6);
    expect(mean[INDUSTRIAL]).toBeLessThan(mean[DOWNTOWN]);
  });

  it('landmarks: a civic square, an arcology you can walk into, a container yard and a market lane closed to traffic', () => {
    const seen = new Set<number>();
    for (let seed = 1; seed <= 6; seed++) {
      const m = generateMap(seed, 192, 192);
      for (const l of m.landmarks!) {
        seen.add(l.kind);
        expect(landmarkAt(m, l.x + (l.w >> 1), l.y + (l.h >> 1))).toBe(l);
        let open = 0;
        for (let y = l.y + 2; y < l.y + l.h - 2; y++) for (let x = l.x + 2; x < l.x + l.w - 2; x++) if (!m.blocked[y * m.w + x]) open++;
        // room to move inside every one (rubble from cut-off pockets would fill it)
        expect(open).toBeGreaterThan(((l.w - 4) * (l.h - 4)) / 3);
        if (l.kind === NIGHT_MARKET) {
          // no traffic down the lane, and its aisle is clear end to end
          const vert = l.w === ROAD_WIDTH;
          for (let t = 0; t < (vert ? l.h : l.w); t++) {
            const x = vert ? l.x + 2 : l.x + t;
            const y = vert ? l.y + t : l.y + 2;
            expect(isRoad(x, y, m)).toBe(false);
            expect(m.blocked[y * m.w + x]).toBe(0);
          }
        }
      }
      // one of each at most
      const kinds = m.landmarks!.map((l) => l.kind);
      expect(new Set(kinds).size).toBe(kinds.length);
    }
    expect([...seen].sort()).toEqual([CIVIC_SQUARE, ARCOLOGY, CONTAINER_YARD, NIGHT_MARKET].sort());
  });

  it('traffic still finds its way with lanes and long blocks closing streets', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const w = createWorld({ seed, size: 192, civilians: 0, hostiles: 0, police: false, traffic: 30 });
      const prev = new Map(w.vehicles.map((v) => [v.id, [v.x, v.y]]));
      const went = new Map<number, number>();
      for (let t = 0; t < 400; t++) {
        step(w);
        for (const v of w.vehicles) {
          const p = prev.get(v.id);
          if (p) went.set(v.id, (went.get(v.id) ?? 0) + Math.abs(v.x - p[0]) + Math.abs(v.y - p[1]));
          prev.set(v.id, [v.x, v.y]);
          // ordinary traffic never turns into a lane or a closed street
          if (!v.wreck && v.role === 0) expect(isRoad(tileOf(v.x), tileOf(v.y), w.map)).toBe(true);
        }
      }
      // about half the cars cover 20 m in 20 s (the rest are parked, queued or waiting at crossings), as before districts
      expect([...went.values()].filter((d) => d > 20000).length).toBeGreaterThan(w.vehicles.length * 0.4);
    }
    // four whole cities for 20 s: the time is the machine's, not the code's
  }, 60000);
});

describe('narrow alleys', () => {
  function alley(n: number, width: number): World {
    const w = createWorld({ seed: 5, agents: n, civilians: 0, incidents: false, size: 64 });
    const m = openMap(48, 24);
    for (let x = 20; x < 30; x++) for (let y = 0; y < 24; y++) if (y < 11 || y > 10 + width) m.blocked[y * 48 + x] = 1;
    w.map = m;
    w.vision = makeVision(m);
    return w;
  }
  for (const width of [1, 2]) {
    it(`eight agents get through a ${width} m alley in a line, and two halves pass head-on`, () => {
      const w = alley(8, width);
      const us = w.units.filter((u) => u.kind === AGENT);
      us.forEach((u, i) => {
        u.x = tileCenter(8 + (i % 2));
        u.y = tileCenter(6 + i * 2);
      });
      issue(w, { t: 'move', ids: us.map((u) => u.id), x: tileCenter(40), y: tileCenter(12), formation: 'line', spacing: 1600, together: true });
      let t = 0;
      for (; t < 1000 && us.some((u) => u.moving); t++) step(w);
      expect(t).toBeLessThan(400);
      expect(us.every((u) => u.x > tileCenter(30))).toBe(true);
      // now half go back the way they came while the others come through to meet them
      const a = us.slice(0, 4);
      const b = us.slice(4);
      b.forEach((u, i) => {
        u.x = tileCenter(12);
        u.y = tileCenter(9 + i * 2);
      });
      issue(w, { t: 'move', ids: a.map((u) => u.id), x: tileCenter(10), y: tileCenter(12), formation: 'line', spacing: 1600, together: true });
      issue(w, { t: 'move', ids: b.map((u) => u.id), x: tileCenter(38), y: tileCenter(12), formation: 'line', spacing: 1600, together: true });
      for (t = 0; t < 1000 && us.some((u) => u.moving); t++) step(w);
      expect(t).toBeLessThan(400);
      expect(a.every((u) => u.x < tileCenter(20)) && b.every((u) => u.x > tileCenter(30))).toBe(true);
    });
  }
});

describe('police', () => {
  const P = POLICE_RESPONSE;
  function town(): World {
    return createWorld({ seed: 5, agents: 1, civilians: 0, incidents: false, police: true });
  }
  const cops = (w: World) => w.units.filter((u) => u.kind === POLICE && u.hp > 0);

  it('gunfire brings a squad after the delay, out of sight of the agents', () => {
    const w = town();
    const a = w.units[0];
    issue(w, { t: 'event', kind: 0, x: a.x, y: a.y });
    for (let i = 0; i < P.delay; i++) step(w);
    expect(cops(w).length).toBe(0);
    step(w);
    expect(cops(w).length).toBe(P.squad);
    for (const c of cops(w)) {
      expect(dist(c.x, c.y, a.x, a.y)).toBeGreaterThan(P.arriveMin - 3000);
    }
    // a second report from the same scene does not send another car
    issue(w, { t: 'event', kind: 0, x: a.x, y: a.y });
    for (let i = 0; i < P.delay + 10; i++) step(w);
    expect(w.squads.length).toBe(1);
  });

  it('police go after someone seen shooting and leave the others alone', () => {
    const w = createWorld({ seed: 5, agents: 2, civilians: 0, incidents: false, size: 64, police: true });
    w.map = openMap(40, 24);
    w.vision = makeVision(w.map);
    const [a, b] = w.units;
    a.x = tileCenter(5);
    a.y = tileCenter(5);
    b.x = tileCenter(5);
    b.y = tileCenter(15);
    a.hp = a.maxHp = b.hp = b.maxHp = 100000;
    // b holds its fire: shooting at the officer from close by would make it
    // the officer's first target (nearness raises its threat)
    b.stance = 0;
    issue(w, { t: 'spawn', kind: POLICE, x: tileCenter(15), y: tileCenter(10) });
    const c = w.units[2];
    w.squads.push({ group: 0, x: c.x, y: c.y, until: 100000, exitX: c.x, exitY: c.y, leaving: 0 });
    for (let i = 0; i < 40; i++) step(w);
    expect(c.alert).toBe(0);
    expect(w.shots.length).toBe(0);
    a.wanted = w.tick + P.wanted; // as if a had just fired
    const seen: typeof w.shots = [];
    for (let i = 0; i < 80; i++) {
      step(w);
      for (const sh of w.shots) if (sh.tick === w.tick - 1) seen.push(sh);
    }
    expect(c.alert).toBe(1);
    expect(seen.some((s) => s.from === c.id && s.to === a.id)).toBe(true);
    expect(seen.some((s) => s.to === b.id)).toBe(false);
  });

  it('police grow suspicious of Pursue agents, not Engage ones, and know a wanted agent by sight', () => {
    const setup = () => {
      const w = createWorld({ seed: 5, agents: 1, civilians: 0, incidents: false, size: 64, police: true });
      w.map = openMap(40, 24);
      w.vision = makeVision(w.map);
      const a = w.units[0];
      a.x = tileCenter(10);
      a.y = tileCenter(10);
      a.hp = a.maxHp = 100000;
      issue(w, { t: 'spawn', kind: POLICE, x: tileCenter(16), y: tileCenter(10) });
      const c = w.units[1];
      c.hp = c.maxHp = 100000;
      w.squads.push({ group: c.group, x: c.x, y: c.y, until: 100000, exitX: c.x, exitY: c.y, leaving: 0 });
      return { w, a, c };
    };
    // Engage (the default): carrying openly is not enough
    const r = setup();
    run(r.w, 300);
    expect(heatOf(r.w, r.c.group).meter).toBe(0);
    expect(r.c.alert).toBe(0);
    // Pursue: the meter climbs until they move in
    const g = setup();
    issue(g.w, { t: 'stance', ids: [g.a.id], stance: 2 });
    run(g.w, 20);
    expect(heatOf(g.w, g.c.group).meter).toBeGreaterThan(0);
    run(g.w, 600);
    expect(g.c.alert).toBe(1);
    // seen while wanted: still known once the wanted time runs out
    const k = setup();
    k.a.wanted = k.w.tick + 40;
    run(k.w, 40);
    expect(heatOf(k.w, k.c.group).meter).toBe(AWARE.max);
    // the agent holds its fire now, so is not wanted again; they still know it
    k.a.wanted = 0;
    k.a.cooldown = 100000;
    k.c.alert = 0;
    let t = 0;
    while (!k.c.alert && t++ < 12) step(k.w);
    expect(k.c.alert).toBe(1);
    expect(k.a.wanted).toBeLessThanOrEqual(k.w.tick); // moved in on sight, not on new shots
  });

  it('a quiet scene: the squad looks round, then leaves the map; its fallen stay', () => {
    const w = town();
    const a = w.units[0];
    issue(w, { t: 'event', kind: 2, x: a.x + 20000, y: a.y });
    for (let i = 0; i <= P.delay; i++) step(w);
    const squad = cops(w);
    squad[0].hp = 0; // one officer fell
    for (let i = 0; i < P.stay + 3000 && w.squads.length; i++) step(w);
    expect(w.squads.length).toBe(0);
    expect(cops(w).length).toBe(0);
    expect(w.units.filter((u) => u.kind === POLICE).length).toBe(1);
    expect(unitById(w, a.id)).toBe(a);
  });

  it('officers on a quiet scene move bystanders back behind the cordon', () => {
    const w = createWorld({ seed: 6, agents: 1, civilians: 0, incidents: false, size: 64, police: true });
    w.map = openMap(48, 48);
    w.vision = makeVision(w.map);
    const sx = tileCenter(24);
    const sy = tileCenter(24);
    for (let i = 0; i < 6; i++) issue(w, { t: 'spawn', kind: CIVILIAN, x: sx + (i - 3) * 1500, y: sy + 2000 });
    issue(w, { t: 'spawn', kind: POLICE, x: sx + 3000, y: sy });
    const c = w.units[w.units.length - 1];
    c.group = 1000;
    w.squads.push({ group: 1000, x: sx, y: sy, until: 100000, exitX: sx, exitY: sy, leaving: 0 });
    const civs = w.units.filter((u) => u.kind === CIVILIAN);
    for (let i = 0; i < 400; i++) step(w);
    for (const v of civs) expect(dist(v.x, v.y, sx, sy)).toBeGreaterThan(P.cordon - 2500);
  });

  it("police shots don't call more police", () => {
    const w = town();
    issue(w, { t: 'event', kind: 0, x: w.units[0].x, y: w.units[0].y });
    for (let i = 0; i <= P.delay; i++) step(w);
    const c = cops(w)[0];
    addEvent(w, 0, c.x + 60000, c.y, false);
    expect(w.dispatches.length).toBe(0);
  });
});

describe('mission', () => {
  const make = (seed = 7) => createWorld({ seed, civilians: 0, hostiles: 4, mission: true });
  const living = (w: World) => w.units.filter((u) => u.kind === AGENT && u.hp > 0);

  it('posts a tougher, guarded target far from the agents and extraction on their side', () => {
    for (const seed of [1, 2, 3, 9]) {
      const w = make(seed);
      const ms = w.mission!;
      const t = unitById(w, ms.target)!;
      expect(t.kind).toBe(HOSTILE);
      expect(t.maxHp).toBeGreaterThan(w.units.find((u) => u.kind === HOSTILE && u.group !== ms.group)!.maxHp);
      expect(w.units.filter((u) => u.group === ms.group && u.kind === HOSTILE).length).toBe(1 + MISSION_GUARDS);
      const sx = tileCenter(w.map.spawnX);
      const sy = tileCenter(w.map.spawnY);
      expect(dist(ms.postX, ms.postY, sx, sy)).toBeGreaterThan(45000);
      expect(dist(ms.ex, ms.ey, sx, sy)).toBeGreaterThanOrEqual(19000);
      expect(dist(ms.ex, ms.ey, ms.postX, ms.postY)).toBeGreaterThan(dist(ms.ex, ms.ey, sx, sy));
      expect(ms.state).toBe(MISSION_RUNNING);
    }
    expect(createWorld({ seed: 7, civilians: 0, hostiles: 4 }).mission).toBeNull();
  });

  it('the guards hold their post while the other squads patrol', () => {
    // practice alerts off: an alert near the post rightly draws the guards to look
    const w = createWorld({ seed: 7, civilians: 0, hostiles: 4, mission: true, incidents: false });
    const ms = w.mission!;
    run(w, 2000);
    for (const u of w.units) if (u.group === ms.group && u.hp > 0) expect(dist(u.x, u.y, ms.postX, ms.postY)).toBeLessThan(8000);
  });

  it('downing the target opens extraction and alerts its guards', () => {
    const w = make();
    const ms = w.mission!;
    unitById(w, ms.target)!.hp = 0;
    step(w);
    expect(ms.state).toBe(MISSION_EXTRACT);
    for (const u of w.units) if (u.group === ms.group && u.hp > 0) expect(u.alert).toBe(1);
  });

  it('wins only when every living agent is at extraction after the target is down', () => {
    const w = make();
    const ms = w.mission!;
    const ag = living(w);
    for (const [i, u] of ag.entries()) {
      u.x = ms.ex + (i - 1) * 800;
      u.y = ms.ey;
      u.path = [];
      u.moving = false;
    }
    step(w);
    expect(ms.state).toBe(MISSION_RUNNING); // target still up
    unitById(w, ms.target)!.hp = 0;
    ag[0].x = ms.ex + EXTRACT_RADIUS + 4000; // one straggler
    step(w);
    step(w);
    expect(ms.state).toBe(MISSION_EXTRACT);
    ag[0].hp = 0; // a fallen agent doesn't hold the squad back
    step(w);
    expect(ms.state).toBe(MISSION_WON);
    expect(ms.endTick).toBeGreaterThan(0);
  });

  it('loses when every agent is down, and the state survives snapshot and restore', () => {
    const w = make();
    run(w, 100);
    const b = restore(snapshot(w));
    expect(hashWorld(b)).toBe(hashWorld(w));
    for (const u of living(b)) u.hp = 0;
    step(b);
    expect(b.mission!.state).toBe(MISSION_LOST);
  });
});

describe('rooftops', () => {
  /** A roof on the first building with a landing next to one of its tiles, and that tile. */
  function roofSpot(w: World): { rid: number; landing: number; edge: number } {
    const m = w.map;
    for (let rid = 1; rid <= m.roofs!.length; rid++) {
      const g = m.roofs![rid - 1].landings[0];
      for (const d of [1, -1, m.w, -m.w]) if (m.roof![g + d] === rid) return { rid, landing: g, edge: g + d };
    }
    throw new Error('no roof');
  }

  it('some buildings get walkable roofs, each with a stair landing on open ground beside it', { timeout: 20000 }, () => {
    for (const seed of [1, 2, 3]) {
      const m = generateMap(seed, 192, 192);
      expect(m.roofs!.length).toBeGreaterThan(20);
      m.roofs!.forEach((r, k) => {
        const rid = k + 1;
        expect(r.height).toBeGreaterThanOrEqual(30);
        for (const g of r.landings) {
          const gx = g % m.w;
          const gy = (g - gx) / m.w;
          expect(isBlocked(m, gx, gy)).toBe(false); // walkable on the ground
          expect(isBlocked(m, gx, gy, rid)).toBe(false); // and on its roof
          expect([1, -1, m.w, -m.w].some((d) => m.roof![g + d] === rid)).toBe(true);
        }
      });
    }
    // the streets are unchanged by roof access (own random stream)
    const a = generateMap(5, 128, 128);
    const b = generateMap(5, 128, 128);
    expect(a.blocked.every((v, i) => v === b.blocked[i])).toBe(true);
  });

  it('a squad climbs to the middle of a roof and comes back down', () => {
    const w = createWorld({ seed: 1, size: 192, civilians: 20 });
    const m = w.map;
    const { rid } = roofSpot(w);
    const tiles: number[] = [];
    for (let i = 0; i < m.w * m.h; i++) if (m.roof![i] === rid) tiles.push(i);
    const mid = tiles[tiles.length >> 1];
    const gx = tileCenter(mid % m.w);
    const gy = tileCenter(Math.floor(mid / m.w));
    expect(layerAt(m, gx, gy)).toBe(rid);
    const ids = w.units.filter((u) => u.kind === AGENT).map((u) => u.id);
    issue(w, { t: 'move', ids, x: gx, y: gy, formation: 'box', spacing: 1400, together: true });
    run(w, 1500);
    for (const id of ids) {
      const u = unitById(w, id)!;
      expect(u.moving).toBe(false);
      expect(u.layer).toBe(rid);
      expect(isBlocked(m, tileOf(u.x), tileOf(u.y), rid)).toBe(false);
    }
    const b = restore(snapshot(w));
    expect(hashWorld(b)).toBe(hashWorld(w));
    issue(w, { t: 'move', ids, x: tileCenter(m.spawnX), y: tileCenter(m.spawnY), formation: 'box', spacing: 1400, together: true });
    run(w, 1800);
    for (const id of ids) {
      const u = unitById(w, id)!;
      expect(u.layer).toBe(0);
      expect(dist(u.x, u.y, tileCenter(m.spawnX), tileCenter(m.spawnY))).toBeLessThan(4000);
    }
    // civilians keep to the streets
    expect(w.units.filter((u) => u.kind === CIVILIAN).every((u) => u.layer === 0)).toBe(true);
  });

  it('sight lines rise and fall: a roof sees over a lower building that hides the ground', () => {
    const m = openMap(30, 3);
    // a 6 m building in the middle of the row
    for (let x = 12; x <= 14; x++) {
      m.blocked[1 * m.w + x] = 1;
      m.height[1 * m.w + x] = 60;
    }
    expect(tileLine(m, 2, 1, 25, 1)).toBe(false); // ground to ground: blocked
    expect(tileLine(m, 2, 1, 25, 1, 100 + 17, 17)).toBe(true); // from a 10 m roof: over it
    expect(tileLine(m, 2, 1, 25, 1, 40 + 17, 17)).toBe(false); // from a 4 m roof: still behind it
    // from a roof the view reaches further, and over lower buildings, with the
    // same slope as a line of fire: the ground just behind the building stays
    // hidden, further back it shows (2026-12-16, roof sight)
    const v = makeVision(m);
    updateVision(m, v, [2, 1], 10, [100], [16]);
    expect(v.vis[1 * m.w + 25]).toBe(1);
    expect(v.vis[1 * m.w + 17]).toBe(0);
    expect(tileLine(m, 2, 1, 17, 1, 100 + 17, 17)).toBe(false);
    updateVision(m, v, [2, 1], 26);
    expect(v.vis[1 * m.w + 25]).toBe(0);
  });

  it('the high ground aims better and reaches further; a roof parapet is half cover from below', () => {
    const w = createWorld({ seed: 1, size: 192, civilians: 0, hostiles: 4 });
    const m = w.map;
    // a tall roof
    let rid = 0;
    for (let k = 0; k < m.roofs!.length && !rid; k++) if (m.roofs![k].height >= 80 && !m.roofs![k].flights) rid = k + 1;
    const g = m.roofs![rid - 1].landings[0];
    let edge = -1;
    for (const d of [1, -1, m.w, -m.w]) if (m.roof![g + d] === rid) edge = g + d;
    const a = w.units.find((u) => u.kind === AGENT)!;
    const h = w.units.find((u) => u.kind === HOSTILE)!;
    a.x = tileCenter(edge % m.w);
    a.y = tileCenter(Math.floor(edge / m.w));
    a.layer = rid;
    // the hostile stands in the open, a few metres straight out from the stairs
    const step = g - edge;
    let ht = g;
    for (let k = 0; k < 6; k++) {
      const n = ht + step;
      if (isBlocked(m, n % m.w, Math.floor(n / m.w))) break;
      ht = n;
    }
    expect(ht).not.toBe(g);
    h.x = tileCenter(ht % m.w);
    h.y = tileCenter(Math.floor(ht / m.w));
    h.layer = 0;
    a.moving = h.moving = false;
    h.weapon = a.weapon;
    const up = hitChance(w, a, h);
    const down = hitChance(w, h, a);
    expect(up).toBeGreaterThan(down);
    // the same shooter on the ground at the landing does worse
    const roofA = { ...a };
    a.x = tileCenter(g % m.w);
    a.y = tileCenter(Math.floor(g / m.w));
    a.layer = 0;
    expect(hitChance(w, a, h)).toBeLessThan(up);
    Object.assign(a, roofA);
    // a roof target fired on from below has half cover from the parapet
    expect(hitChance(w, h, a)).toBeLessThan(hitChance(w, a, h) - 15);
  });
});

describe('enemies on roofs', () => {
  it('hostile squads post lookouts on their own nearby roofs, who hold them', () => {
    const w = createWorld({ seed: 1, size: 192, civilians: 0, hostiles: 16, mission: true, lookouts: true });
    const m = w.map;
    const look = w.units.filter((u) => u.post);
    const groups = new Set(w.units.filter((u) => u.kind === HOSTILE).map((u) => u.group));
    expect(look.length).toBeGreaterThanOrEqual(2);
    expect(look.length).toBeLessThanOrEqual(groups.size);
    expect(new Set(look.map((u) => u.layer)).size).toBe(look.length); // one per roof
    expect(new Set(look.map((u) => u.group)).size).toBe(look.length); // one per squad
    for (const u of look) {
      expect(u.kind).toBe(HOSTILE);
      expect(u.layer).toBeGreaterThan(0);
      expect(m.roof![tileOf(u.y) * m.w + tileOf(u.x)]).toBe(u.layer);
      expect(u.weapon).toBe(LOOKOUT.weapon);
    }
    // even once alerted, a lookout stays on its roof rather than chasing
    for (const u of look) {
      u.alert = 1;
      u.lastX = tileCenter(m.spawnX);
      u.lastY = tileCenter(m.spawnY);
      u.alertTick = 0;
    }
    run(w, 1200);
    for (const u of look) {
      expect(u.layer).toBeGreaterThan(0);
      expect(dist(u.x, u.y, u.postX, u.postY)).toBeLessThan(2000);
    }
    const b = restore(snapshot(w));
    expect(hashWorld(b)).toBe(hashWorld(w));
    // lookouts are an option: off by default, so existing worlds are unchanged
    expect(createWorld({ seed: 1, size: 192, hostiles: 8 }).units.some((u) => u.post)).toBe(false);
  });

  it('a lookout who sees an agent in the street warns its whole squad', () => {
    // the first city with a lookout posted
    let w = createWorld({ seed: 2, size: 192, civilians: 0, hostiles: 4, lookouts: true });
    for (let seed = 3; !w.units.some((u) => u.post) && seed < 20; seed++) w = createWorld({ seed, size: 192, civilians: 0, hostiles: 4, lookouts: true });
    const m = w.map;
    const lk = w.units.find((u) => u.post)!;
    const H = m.roofs![lk.layer - 1].height;
    const lx = tileOf(lk.x);
    const ly = tileOf(lk.y);
    // a street tile 15-22 m off that the lookout can see
    let spot = -1;
    for (let y = ly - 22; y <= ly + 22 && spot < 0; y++) {
      for (let x = lx - 22; x <= lx + 22; x++) {
        if (x < 1 || y < 1 || x >= m.w - 1 || y >= m.h - 1 || isBlocked(m, x, y)) continue;
        const d = Math.hypot(x - lx, y - ly);
        if (d < 15 || d > 22) continue;
        if (!tileLine(m, lx, ly, x, y, H + 17, 17)) continue;
        spot = y * m.w + x;
        break;
      }
    }
    expect(spot).toBeGreaterThan(0);
    const ags = w.units.filter((u) => u.kind === AGENT);
    ags.forEach((a, i) => {
      if (i) a.hp = 0;
    });
    const a = ags[0];
    a.x = tileCenter(spot % m.w);
    a.y = tileCenter(Math.floor(spot / m.w));
    // the lookout faces the agent
    const d = Math.hypot(a.x - lk.x, a.y - lk.y);
    lk.fx = Math.round(((a.x - lk.x) / d) * 1000);
    lk.fy = Math.round(((a.y - lk.y) / d) * 1000);
    run(w, 8);
    const squad = w.units.filter((u) => u.kind === HOSTILE && u.group === lk.group);
    expect(squad.length).toBeGreaterThan(1);
    expect(squad.every((u) => u.alert === 1)).toBe(true);
  });

  it('hostiles climb the stairs after an agent on a roof, and come back down', () => {
    const w = createWorld({ seed: 1, size: 192, civilians: 0, hostiles: 4 });
    const m = w.map;
    let rid = 0;
    for (let k = 0; k < m.roofs!.length && !rid; k++) if (m.roofs![k].height < 80) rid = k + 1;
    const tiles: number[] = [];
    for (let i = 0; i < m.w * m.h; i++) if (m.roof![i] === rid) tiles.push(i);
    const mid = tiles[tiles.length >> 1];
    const ags = w.units.filter((u) => u.kind === AGENT);
    ags.forEach((u, i) => {
      if (i) u.hp = 0;
    });
    const a = ags[0];
    a.x = tileCenter(mid % m.w);
    a.y = tileCenter(Math.floor(mid / m.w));
    a.layer = rid;
    a.weapon = -1; // unarmed, so it can't hold them off
    a.inv = [];
    const g = m.roofs![rid - 1].landings[0];
    const hs = w.units.filter((u) => u.kind === HOSTILE);
    hs.forEach((h, i) => {
      const [tx, ty] = nearestWalkable(m, (g % m.w) + 5 + i, Math.floor(g / m.w) + 5);
      h.x = tileCenter(tx);
      h.y = tileCenter(ty);
      h.path = [];
      h.moving = false;
      h.alert = 1;
      h.lastX = a.x;
      h.lastY = a.y;
      h.alertTick = 0;
    });
    let climbed = 0;
    for (let t = 0; t < 400; t++) {
      step(w);
      climbed = Math.max(climbed, hs.filter((h) => h.layer === rid).length);
    }
    expect(climbed).toBeGreaterThanOrEqual(2);
    expect(a.hp).toBe(0);
    run(w, 1200); // nothing left to find: off that roof and back on patrol
    // (a patrol route may cross another roof, so only the chased-onto one counts)
    expect(hs.every((h) => h.layer !== rid)).toBe(true);
  });
});

describe('agent builds and loadouts', () => {
  const squad = [{ build: 0 }, { build: 1 }, { build: 2 }, { build: 3 }];

  it('a kit is trimmed to what the build can carry, in order, without repeats', () => {
    const scout = AGENT_BUILDS.findIndex((b) => b.id === 'scout');
    const heavy = AGENT_BUILDS.findIndex((b) => b.id === 'heavy');
    expect(fitKit(scout, [2, 2, 0, 3])).toEqual([2, 0]);
    expect(fitKit(heavy, [3, 1, 0, 0])).toEqual([3, 1, 0]);
    expect(fitKit(99, [0])).toEqual([]);
  });

  it('a group attack closes in at the slowest member\'s pace', () => {
    const w = createWorld({ seed: 4, civilians: 0, hostiles: 4, squad: [{ build: 0 }, { build: 3 }] });
    const [scout, heavy] = w.units.filter((u) => u.kind === AGENT);
    expect(scout.maxSpeed).toBeGreaterThan(heavy.maxSpeed);
    const far = w.units.filter((u) => u.kind === HOSTILE).sort((a, b) => Math.hypot(b.x - scout.x, b.y - scout.y) - Math.hypot(a.x - scout.x, a.y - scout.y))[0];
    issue(w, { t: 'attack', ids: [scout.id, heavy.id], target: far.id });
    step(w);
    expect(scout.moving).toBe(true);
    expect(scout.speed).toBeLessThanOrEqual(heavy.maxSpeed);
    issue(w, { t: 'stop', ids: [scout.id] });
    expect(scout.pace).toBe(0);
  });

  it('long rifles lose accuracy up close and shotguns reach a little further', () => {
    const w = createWorld({ seed: 4, civilians: 0, squad: [{ build: 1, kit: [2] }], hostiles: 4 });
    const a = w.units.find((u) => u.kind === AGENT)!;
    const h = w.units.find((u) => u.kind === HOSTILE)!;
    const at = (d: number, weapon: number): number => {
      h.x = a.x + d;
      h.y = a.y;
      h.layer = a.layer;
      return hitChance(w, a, h, weapon);
    };
    expect(at(1500, 2)).toBeLessThan(at(12000, 2));
    expect(at(1500, 3)).toBeGreaterThan(at(1500, 2));
    expect(WEAPONS[3].range).toBeGreaterThan(10000);
  });

  it('every build spends the same points, and starts with a kit it can carry', () => {
    for (const b of AGENT_BUILDS) {
      const s = b.stats;
      expect(s.aim + s.speed + s.sight + s.tough + s.strength).toBe(15);
      expect(b.kit.reduce((n, k) => n + WEAPONS[k].kg, 0)).toBeLessThanOrEqual(capacity(b));
    }
  });

  it('builds change health, speed, aim and sight', () => {
    const w = createWorld({ seed: 4, civilians: 0, squad });
    const [scout, gunner, marks, heavy] = w.units.filter((u) => u.kind === AGENT);
    expect(scout.maxHp).toBeLessThan(gunner.maxHp);
    expect(heavy.maxHp).toBeGreaterThan(gunner.maxHp);
    expect(scout.maxSpeed).toBeGreaterThan(gunner.maxSpeed);
    expect(heavy.maxSpeed).toBeLessThan(gunner.maxSpeed);
    expect(marks.inv).toEqual([2]);
    // same spot, same target: the marksman hits more often than the scout
    const h = createWorld({ seed: 4, civilians: 0, hostiles: 1 }).units.find((u) => u.kind === HOSTILE)!;
    for (const a of [scout, marks]) {
      a.x = h.x - 8000;
      a.y = h.y;
      a.moving = false;
    }
    h.moving = false;
    expect(hitChance(w, marks, h, 0)).toBeGreaterThan(hitChance(w, scout, h, 0));
    // the scout sees further than the heavy from the same tile
    const seen = (u: typeof scout): number => {
      for (const v of w.units) if (v.kind === AGENT) v.hp = v === u ? v.maxHp : 0;
      u.x = tileCenter(w.map.spawnX);
      u.y = tileCenter(w.map.spawnY);
      run(w, 10); // vision refreshes every few ticks
      return w.vision.vis.reduce((n, v) => n + v, 0);
    };
    expect(seen(scout)).toBeGreaterThan(seen(heavy));
  });

  it('weight: a kit too heavy for the build is trimmed, pickups stop at capacity, and load slows', () => {
    // a scout (8 kg) asked to carry a rifle, shotgun and SMG keeps what fits, in order
    const w = createWorld({ seed: 4, civilians: 0, squad: [{ build: 0, kit: [2, 3, 1] }] });
    const s = w.units.find((u) => u.kind === AGENT)!;
    expect(s.inv).toEqual([2]);
    expect(loadOf(s)).toBeLessThanOrEqual(capacityOf(s));
    // walking over a shotgun: 6 + 4 kg won't fit, a pistol will
    w.drops.push({ from: 0, id: w.nextDrop++, weapon: 3, ammo: 6, x: s.x, y: s.y, tick: 0 });
    w.drops.push({ from: 0, id: w.nextDrop++, weapon: 0, ammo: 12, x: s.x, y: s.y, tick: 0 });
    const before = s.maxSpeed;
    step(w);
    expect(s.inv).toEqual([2, 0]);
    expect(w.drops.some((d) => d.weapon === 3)).toBe(true);
    // 7 of 8 kg is past the free half: the scout is slower now
    expect(s.maxSpeed).toBeLessThan(before);
    // a squad replays exactly
    const r = runReplay(makeReplay(w));
    expect(r.units.find((u) => u.kind === AGENT)!.build).toBe(0);
  });
});

describe('suppression', () => {
  it('fire at a unit rattles it, spoils its aim, and fades', () => {
    const w = createWorld({ seed: 4, civilians: 0, hostiles: 4, squad: [{ build: 1, kit: [1] }] });
    const a = w.units.find((u) => u.kind === AGENT)!;
    const h = w.units.find((u) => u.kind === HOSTILE)!;
    h.x = a.x + 6000;
    h.y = a.y;
    h.layer = a.layer;
    // the agent looks its way (a view cone, sight.ts)
    Object.assign(a, { fx: 1024, fy: 0, lookX: 1024, lookY: 0 });
    const calm = hitChance(w, h, a);
    h.supp = SUPPRESS.max;
    expect(hitChance(w, h, a)).toBeLessThan(calm);
    expect(calm - hitChance(w, h, a)).toBeLessThanOrEqual(SUPPRESS.aim);
    h.supp = 0;
    a.hp = a.maxHp = 100000; // keep the fight going
    let peak = 0;
    for (let i = 0; i < 60 && h.hp > 0; i++) {
      step(w);
      peak = Math.max(peak, h.supp);
    }
    expect(peak).toBeGreaterThan(WEAPONS[1].suppress);
    h.supp = 50;
    h.hp = 0; // out of the fight: only the fade acts
    run(w, 10);
    expect(h.supp).toBe(50 - 10 * SUPPRESS.decay);
  });

  it('gangs carry machine pistols, not the agents\' SMG', () => {
    expect(UNIT_TYPES[1].weapons).not.toContain(1);
    expect(WEAPONS[LOOKOUT.weapon].id).toBe('mpistol');
    expect(WEAPONS[1].damage).toBeGreaterThan(WEAPONS[4].damage);
  });
});
