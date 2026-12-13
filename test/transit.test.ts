import { describe, expect, it } from 'vitest';
import { AGENT, RAIL_HEIGHT, ROAD_WIDTH, SKYWAY_HEIGHT, TRAIN, createWorld, generateMap, isRoad, issue, skyCarsAt, step, trainsAt } from '../src/sim/index.ts';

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
      expect(r.h).toBe(RAIL_HEIGHT);
      expect(s.h).toBe(SKYWAY_HEIGHT);
      expect(r.stations.length).toBeGreaterThanOrEqual(1);
      for (const t of [r, s]) {
        let pillars = 0;
        const len = t.vert ? m.h : m.w;
        for (let b = 1; b < len - 1; b++) {
          for (let a = t.c; a < t.c + ROAD_WIDTH; a++) expect(isRoad(t.vert ? a : b, t.vert ? b : a, m)).toBe(true);
          for (const a of [t.c - 1, t.c + ROAD_WIDTH]) {
            const i = t.vert ? b * m.w + a : a * m.w + b;
            if (m.blocked[i] && m.height[i] === t.h && !m.roof?.[i]) pillars++;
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
        expect(T(lane(c.x, c.y))).toBeGreaterThanOrEqual(r.c + 1);
        expect(T(lane(c.x, c.y))).toBeLessThanOrEqual(r.c + ROAD_WIDTH - 2);
        const p = prev.find((q) => q.id === c.id);
        if (!p) continue;
        const moved = Math.abs(along(c.x, c.y) - along(p.x, p.y));
        expect(moved).toBeLessThanOrEqual(TRAIN.speed);
        // a train standing still is at a station: the middle of the train at its middle
        if (moved === 0 && c.id % 10 === 0) {
          const front = along(c.x, c.y) - (c.h === 1 || c.h === 2 ? 1 : -1) * ((TRAIN.carLength + TRAIN.gap) >> 1);
          const k = stations.findIndex((s) => Math.abs(s - front) < 1000);
          expect(k).toBeGreaterThanOrEqual(0);
          stopped.add(k * 2 + (c.h === 1 || c.h === 2 ? 0 : 1));
        }
      }
      prev = now;
    }
    expect(seen).toBeGreaterThan(1000);
    // both ways stop at every station
    expect(stopped.size).toBe(stations.length * 2);
    const s = m.skyway!;
    const cars = skyCarsAt(m, 1234);
    expect(cars.length).toBeGreaterThan(4);
    for (const c of cars) {
      const a = s.vert ? c.x : c.y;
      expect(T(a)).toBeGreaterThanOrEqual(s.c);
      expect(T(a)).toBeLessThan(s.c + ROAD_WIDTH);
    }
    // same tick, same answer
    expect(skyCarsAt(m, 999)).toEqual(skyCarsAt(m, 999));
  });
});
