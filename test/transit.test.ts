// SPDX-License-Identifier: Apache-2.0
// The raised railway and expressway, and units riding trains.
import { describe, expect, it } from 'vitest';
import { AGENT, RAIL_HEIGHT, ROAD_WIDTH, SKYWAY_HEIGHT, TRAIN, createWorld, generateMap, hashWorld, isRoad, issue, restore, skyCarsAt, snapshot, step, tileCenter, tileOf, trainState, trainsAt } from '../src/sim/index.ts';

const T = (mm: number): number => Math.floor(mm / 1000);

describe('raised railway and expressway', () => {
  it('runs along whole open streets, one each way, on pillars, on cities big enough', () => {
    expect(generateMap(1, 80, 80).rail).toBeUndefined();
    for (const seed of [1, 2, 3, 4, 5]) {
      const m = generateMap(seed, 128, 128);
      const r = m.rail!;
      const s = m.skyway!;
      expect(r).toBeDefined();
      expect(s).toBeDefined();
      expect(r.vert).not.toBe(s.vert);
      expect(r.height).toBe(RAIL_HEIGHT);
      expect(s.height).toBe(SKYWAY_HEIGHT);
      expect(r.stations.length).toBeGreaterThanOrEqual(1);
      for (const t of [r, s]) {
        let pillars = 0;
        const len = t.vert ? m.h : m.w;
        for (let b = 1; b < len - 1; b++) {
          for (let a = t.road; a < t.road + ROAD_WIDTH; a++) expect(isRoad(t.vert ? a : b, t.vert ? b : a, m)).toBe(true);
          for (const a of [t.road - 1, t.road + ROAD_WIDTH]) {
            const i = t.vert ? b * m.w + a : a * m.w + b;
            if (m.blocked[i] && m.height[i] === t.height && !m.roof?.[i]) pillars++;
          }
        }
        expect(pillars).toBeGreaterThan(6);
      }
    }
  });

  it('has stations with a stair at each end, reachable on foot', () => {
    const w = createWorld({ seed: 2, size: 128, civilians: 0, traffic: 0, hostiles: 0 });
    const m = w.map;
    const id = m.roofs!.findIndex((r) => r.station) + 1;
    expect(id).toBeGreaterThan(0);
    expect(m.roofs![id - 1].height).toBe(RAIL_HEIGHT);
    expect(m.roofs![id - 1].landings.length).toBe(2);
    let mid = -1;
    for (let i = 0; i < m.w * m.h && mid < 0; i++) if (m.deck![i] && m.roof![i] === id && !isRoad(i % m.w, (i / m.w) | 0, m)) mid = i;
    const agent = w.units.find((u) => u.kind === AGENT)!;
    issue(w, { t: 'move', ids: [agent.id], x: (mid % m.w) * 1000 + 500, y: Math.floor(mid / m.w) * 1000 + 500, formation: 'line', spacing: 1500, together: false });
    for (let t = 0; t < 3000 && (agent.moving || t < 5); t++) step(w);
    expect(agent.layer).toBe(id);
  });

  it('runs trains along the track that stop at each station, and cars along the expressway', () => {
    const m = generateMap(2, 128, 128);
    const r = m.rail!;
    const lane = (x: number, y: number): number => (r.vert ? x : y);
    const along = (x: number, y: number): number => (r.vert ? y : x);
    const stations = r.stations.map((s) => ((s.b0 + s.b1 + 1) * 1000) >> 1);
    let seen = 0;
    const stopped = new Set<number>();
    let prev = trainsAt(m, 0);
    for (let tick = 1; tick < 6000; tick++) {
      const now = trainsAt(m, tick);
      for (const c of now) {
        seen++;
        // over the two middle lanes of the street, under the deck
        expect(T(lane(c.x, c.y))).toBeGreaterThanOrEqual(r.road + 1);
        expect(T(lane(c.x, c.y))).toBeLessThanOrEqual(r.road + ROAD_WIDTH - 2);
        const p = prev.find((q) => q.id === c.id);
        if (!p) continue;
        const moved = Math.abs(along(c.x, c.y) - along(p.x, p.y));
        expect(moved).toBeLessThanOrEqual(TRAIN.speed);
        // a train standing still is at a station: the middle of the train at its middle
        if (moved === 0 && c.id % 10 === 0) {
          const front = along(c.x, c.y) - (c.heading === 1 || c.heading === 2 ? 1 : -1) * ((TRAIN.carLength + TRAIN.gap) >> 1);
          const ln = c.heading === 1 || c.heading === 2 ? 0 : 1;
          // only at a platform beside its own track
          const k = stations.findIndex((s, i) => Math.abs(s - front) < 1000 && r.stations[i].east === (ln === 1));
          expect(k).toBeGreaterThanOrEqual(0);
          stopped.add(k * 2 + ln);
        }
      }
      prev = now;
    }
    expect(seen).toBeGreaterThan(1000);
    // each way stops at every platform on its side, and nowhere else
    expect([...stopped].sort((a, b) => a - b)).toEqual(r.stations.map((p, k) => k * 2 + (p.east ? 1 : 0)));
    expect(r.stations.some((p) => p.east) && r.stations.some((p) => !p.east)).toBe(true);
    const s = m.skyway!;
    const cars = skyCarsAt(m, 1234);
    expect(cars.length).toBeGreaterThan(4);
    for (const c of cars) {
      const a = s.vert ? c.x : c.y;
      expect(T(a)).toBeGreaterThanOrEqual(s.road);
      expect(T(a)).toBeLessThan(s.road + ROAD_WIDTH);
    }
    // same tick, same answer
    expect(skyCarsAt(m, 999)).toEqual(skyCarsAt(m, 999));
  });

  it('drives expressway cars smoothly end to end, never popping in mid-road', () => {
    const m = generateMap(12345, 192, 192);
    const s = m.skyway!;
    const len = (s.vert ? m.h : m.w) * 1000;
    const along = (c: { x: number; y: number }): number => (s.vert ? c.y : c.x);
    const inside = (a: number): boolean => a >= 0 && a < len;
    const reach = new Map<number, [number, number]>();
    let prev = new Map(skyCarsAt(m, 0).map((c) => [c.id, c]));
    for (let tick = 1; tick < 2000; tick++) {
      const now = skyCarsAt(m, tick);
      for (const c of now) {
        const a = along(c);
        const p = prev.get(c.id);
        expect(p).toBeDefined();
        const b = along(p!);
        // a car that is on the map now was on the map, or just off its edge, a tick ago
        if (inside(a) && Math.abs(a - b) < len / 2) expect(Math.abs(a - b)).toBeLessThanOrEqual(1000);
        if (inside(a) && Math.abs(a - b) >= len / 2) expect(inside(b)).toBe(false);
        const r = reach.get(c.id) ?? [len, 0];
        if (inside(a)) reach.set(c.id, [Math.min(r[0], a), Math.max(r[1], a)]);
      }
      prev = new Map(now.map((c) => [c.id, c]));
    }
    // every car covers the whole length of the road, not one block of it
    expect(reach.size).toBeGreaterThan(4);
    for (const [lo, hi] of reach.values()) expect(hi - lo).toBeGreaterThan(len - 2000);
  });
});

describe('riding trains', () => {
  const setup = () => {
    const w = createWorld({ seed: 2, size: 192, civilians: 0, traffic: 0, hostiles: 0, police: false });
    const m = w.map;
    const ids = w.units.filter((u) => u.kind === AGENT).map((u) => u.id);
    return { w, m, ids };
  };
  const door = (m: ReturnType<typeof generateMap>, k: number): [number, number] => {
    const d = m.rail!.stations[k].door;
    return [(d % m.w) * 1000 + 500, Math.floor(d / m.w) * 1000 + 500];
  };

  it('walks agents to the platform, boards the next train, and gets off near where they are sent', () => {
    const { w, m, ids } = setup();
    expect(m.rail!.stations.length).toBeGreaterThanOrEqual(3);
    // a station in the middle of the line: trains either way have stations ahead
    issue(w, { t: 'board', ids, station: m.rail!.stations.length >> 1 });
    let t = 0;
    for (; t < 6000 && !ids.every((id) => w.units.find((u) => u.id === id)!.ride < 0); t++) step(w);
    const us = ids.map((id) => w.units.find((u) => u.id === id)!);
    expect(us.every((u) => u.ride < 0)).toBe(true);
    // all on the same train, which still has stations ahead
    const lane = -us[0].ride - 1;
    expect(us.every((u) => u.ride === us[0].ride)).toBe(true);
    const st = trainState(m, lane, w.tick)!;
    expect(st.ahead.length).toBeGreaterThan(0);
    // riders go with the train, the squad together in one carriage
    for (let i = 0; i < 40; i++) step(w);
    expect(us.every((u) => u.x === us[0].x && u.y === us[0].y)).toBe(true);
    expect(us.every((u) => Math.abs((m.rail!.vert ? u.x : u.y) - (m.rail!.road * 1000 + (lane === 0 ? 2000 : 4000))) < 10)).toBe(true);
    // sent to beyond the last station ahead: off there, then on foot to the spot
    const last = trainState(m, lane, w.tick)!.ahead.at(-1)!;
    const [lx, ly] = door(m, last);
    // a street-level spot about 9 m off the line (not a roof or a walkway),
    // on the side with room (the line may run along the city's edge)
    const off = (m.rail!.vert ? lx : ly) + 12000 < (m.rail!.vert ? m.w : m.h) * 1000 ? 9000 : -9000;
    const tx = tileOf(m.rail!.vert ? lx + off : lx);
    const ty = tileOf(m.rail!.vert ? ly : ly + off);
    let [ox, oy] = [tx, ty];
    let bestD = Infinity;
    for (let y = ty - 8; y <= ty + 8; y++)
      for (let x = tx - 8; x <= tx + 8; x++) {
        const i = y * m.w + x;
        if (m.blocked[i] || (m.deck && m.deck[i])) continue;
        const d = (x - tx) ** 2 + (y - ty) ** 2;
        if (d < bestD) [bestD, ox, oy] = [d, x, y];
      }
    const gx = tileCenter(ox);
    const gy = tileCenter(oy);
    issue(w, { t: 'move', ids, x: gx, y: gy, formation: 'line', spacing: 1500, together: false });
    for (t = 0; t < 4000 && us.some((u) => u.ride < 0); t++) step(w);
    expect(us.every((u) => u.ride === 0)).toBe(true);
    expect(us.every((u) => u.layer === m.rail!.stations[last].roof)).toBe(true);
    expect(us.every((u) => Math.abs(u.x - lx) + Math.abs(u.y - ly) < 4000)).toBe(true);
    for (t = 0; t < 2000 && us.some((u) => u.moving); t++) step(w);
    expect(us.every((u) => u.layer === 0 && Math.abs(u.x - gx) + Math.abs(u.y - gy) < 6000)).toBe(true);
  });

  it('gets off at the next station on Exit, and replays the same', () => {
    const { w, m, ids } = setup();
    issue(w, { t: 'board', ids: [ids[0]], station: 1, lane: 0 });
    const u = w.units.find((v) => v.id === ids[0])!;
    for (let t = 0; t < 6000 && u.ride >= 0; t++) step(w);
    expect(u.ride).toBe(-1);
    // a snapshot mid-ride, once the train is moving, carries on the same
    for (let t = 0; t < 200; t++) step(w);
    expect(trainState(m, 0, w.tick)!.stop).toBe(-1);
    const copy = restore(snapshot(w));
    issue(w, { t: 'exit', ids: [ids[0]] });
    issue(copy, { t: 'exit', ids: [ids[0]] });
    const next = trainState(m, 0, w.tick)!.ahead[0];
    for (let t = 0; t < 3000 && u.ride < 0; t++) step(w);
    expect(u.ride).toBe(0);
    expect(u.layer).toBe(m.rail!.stations[next].roof);
    while (copy.tick < w.tick) step(copy);
    expect(hashWorld(copy)).toBe(hashWorld(w));
  });
});
