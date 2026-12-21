// SPDX-License-Identifier: Apache-2.0
// Vehicles: parking, traffic, stopping for people, driving and riding.
import { describe, expect, it } from 'vitest';
import {
  AGENT,
  CAR_HEIGHT,
  DRIVEN,
  HOSTILE,
  PARKED,
  ROAD_PERIOD,
  ROAD_WIDTH,
  TRAFFIC,
  createWorld,
  dist,
  hashWorld,
  isBlocked,
  isRoad,
  issue,
  restore,
  snapshot,
  step,
  type Vehicle,
  type World,
  setPost,
} from '../src/sim/index.ts';
import { VEHICLE } from '#theme/content/vehicles.ts';
import { AGENT_RADIUS } from '#theme/content/movement.ts';

/** How far (mm) the point (x, y) is from car v's body outline (0 inside it). */
function clearOfBody(v: { x: number; y: number; fx: number; fy: number }, x: number, y: number): number {
  const rx = x - v.x;
  const ry = y - v.y;
  const along = Math.abs(rx * v.fx + ry * v.fy) / 1024;
  const lat = Math.abs(rx * v.fy - ry * v.fx) / 1024;
  return Math.hypot(Math.max(0, along - VEHICLE.length / 2), Math.max(0, lat - VEHICLE.width / 2));
}

function run(w: World, ticks: number): void {
  for (let i = 0; i < ticks; i++) step(w);
}

function squad(w: World): number[] {
  return w.units.filter((u) => u.kind === AGENT).map((u) => u.id);
}

function nearestParked(w: World): Vehicle {
  const a = w.units.find((u) => u.kind === AGENT)!;
  return w.vehicles
    .filter((v) => v.mode === PARKED)
    .sort((p, q) => dist(p.x, p.y, a.x, a.y) - dist(q.x, q.y, a.x, a.y))[0];
}

describe('vehicles', () => {
  it('parks cars against the curb, out of the lanes and the crossings, as low cover', () => {
    const w = createWorld({ seed: 3, size: 192 });
    const parked = w.vehicles.filter((v) => v.mode === PARKED);
    expect(parked.length).toBeGreaterThan(10);
    for (const v of parked) {
      expect(v.cells.length).toBe(8);
      for (const i of v.cells) {
        const x = i % w.map.w;
        const y = (i - x) / w.map.w;
        expect(w.map.blocked[i]).toBe(1);
        expect(w.map.height[i]).toBe(CAR_HEIGHT);
        expect(w.map.low![i]).toBe(1);
        const px = x % ROAD_PERIOD;
        const py = y % ROAD_PERIOD;
        // on one road only, in its first two tiles
        expect(px < ROAD_WIDTH && py < ROAD_WIDTH).toBe(false);
        expect(px < ROAD_WIDTH ? px : py).toBeLessThan(2);
      }
    }
  });

  it('drives traffic round the streets without leaving the road or jamming', () => {
    const w = createWorld({ seed: 1, size: 192, civilians: 40, traffic: 15 });
    const cars = w.vehicles.filter((v) => v.mode === TRAFFIC);
    expect(cars.length).toBe(15);
    const travelled = new Map<number, number>();
    for (let t = 0; t < 2000; t++) {
      const before = cars.map((v) => [v.x, v.y]);
      step(w);
      cars.forEach((v, i) => {
        expect(isRoad(Math.floor(v.x / 1000), Math.floor(v.y / 1000))).toBe(true);
        travelled.set(v.id, (travelled.get(v.id) ?? 0) + dist(v.x, v.y, before[i][0], before[i][1]));
      });
    }
    // 100 s at up to 5.2 m/s, with stops for people and cars, and since
    // 2026-12-20 corners taken slowly, in goes at the tightest crossings
    // (each car went 110 to 410 m then); every car keeps going
    for (const v of cars) expect(travelled.get(v.id)!).toBeGreaterThan(90000);
    // (100 s of a city's traffic, planning its corners and turns: about 4 s)
  }, 30000);

  it('stops for someone standing in the lane', () => {
    const w = createWorld({ seed: 2, size: 192, civilians: 0, traffic: 6 });
    run(w, 20);
    // a car driving straight down its lane (one part way round a corner looks
    // along the bend it is driving, which may pass someone straight ahead by)
    const v = w.vehicles.find((c) => c.mode === TRAFFIC && c.speed > 0 && c.ri < c.route.length && !c.turnPlan.length && c.steer === 0)!;
    const a = w.units.find((u) => u.kind === AGENT)!;
    a.x = v.x + ((v.fx * 6) >> 10) * 1000 / 1;
    a.y = v.y + ((v.fy * 6) >> 10) * 1000 / 1;
    a.path = [];
    a.moving = false;
    setPost(a, a.x, a.y);
    let stopped = false;
    for (let t = 0; t < 30 && !stopped; t++) {
      step(w);
      stopped = v.speed === 0;
    }
    expect(stopped).toBe(true);
    expect(dist(v.x, v.y, a.x, a.y)).toBeGreaterThan(2000);
    // it never drives through them: after a wait it turns round and goes
    // another way, its body never touching them (in goes, its nose swinging
    // past them; Chris, 2026-12-15, cars turn round with front-wheel steering)
    const [fx, fy] = [v.fx, v.fy];
    let closest = Infinity;
    for (let t = 0; t < 600; t++) {
      step(w);
      a.moving = false;
      closest = Math.min(closest, clearOfBody(v, a.x, a.y));
    }
    expect(closest).toBeGreaterThan(AGENT_RADIUS);
    // heading somewhere else now
    expect(v.fx * fx + v.fy * fy).toBeLessThan(1024 * 1024);
  });

  it('never squeezes past a squad standing in the road; a queue behind turns round too', () => {
    const w = createWorld({ seed: 2, size: 192, civilians: 0, traffic: 0 });
    const us = w.units.filter((u) => u.kind === AGENT);
    const a = us[0];
    // a street through the middle of the squad, and two cars coming down it
    const r = Math.floor(a.y / (ROAD_PERIOD * 1000));
    const y = r * ROAD_PERIOD * 1000 + 3500;
    const x0 = Math.floor(a.x / (ROAD_PERIOD * 1000)) * ROAD_PERIOD * 1000 + 12000;
    us.forEach((u, i) => {
      u.x = x0 + i * 600;
      u.y = y - 1200 + (i & 1) * 2400;
      u.moving = false;
      u.path = [];
    });
    const cars = [x0 - 20000, x0 - 30000].map((x) => {
      issue(w, { t: 'place', what: 'car', x, y });
      return w.vehicles.at(-1)!;
    });
    for (const v of cars) {
      v.mode = TRAFFIC;
      v.route = [x0 + 60000, v.y];
      v.ri = 0;
    }
    let closest = Infinity;
    const turned = new Set<number>();
    for (let t = 0; t < 600; t++) {
      step(w);
      for (const u of us) {
        u.moving = false;
        for (const v of cars) closest = Math.min(closest, dist(v.x, v.y, u.x, u.y));
      }
      for (const v of cars) if (v.fx < 0) turned.add(v.id);
    }
    // both came up, waited short of the squad, then turned back
    expect(closest).toBeGreaterThan(2000);
    expect(closest).toBeLessThan(6000);
    expect(turned.size).toBe(2);
    expect(us.every((u) => u.hp > 0)).toBe(true);
  });

  it('sends traffic away from gunfire, faster', () => {
    const w = createWorld({ seed: 4, size: 192, civilians: 0, traffic: 10 });
    run(w, 10);
    const v = w.vehicles.find((c) => c.mode === TRAFFIC)!;
    const gx = v.x + ((v.fx * 12) >> 10) * 1000;
    const gy = v.y + ((v.fy * 12) >> 10) * 1000;
    issue(w, { t: 'event', kind: 0, x: gx, y: gy });
    run(w, 20);
    expect(v.flee).toBeGreaterThan(0);
    const d0 = dist(v.x, v.y, gx, gy);
    // it turns round in the street first, in goes (front-wheel steering, Chris
    // 2026-12-15; some 12 s), then drives off the other way
    run(w, 400);
    expect(dist(v.x, v.y, gx, gy)).toBeGreaterThan(d0 + 10000);
  });

  it('lets the squad climb into a car, drive it along the roads, and get out', () => {
    const w = createWorld({ seed: 1, size: 192, civilians: 10 });
    const ids = squad(w);
    const car = nearestParked(w);
    issue(w, { t: 'enter', ids, vehicle: car.id });
    for (let t = 0; t < 600 && car.riders.length < 4; t++) step(w);
    expect(car.riders.length).toBe(4);
    expect(car.mode).toBe(DRIVEN);
    expect(car.cells.length).toBe(0);
    const tx = car.x - 50000;
    const ty = car.y + 40000;
    issue(w, { t: 'move', ids, x: tx, y: ty, formation: 'line', spacing: 1500, together: false } as never);
    for (let t = 0; t < 1500 && car.ri < car.route.length; t++) {
      step(w);
      expect(isRoad(Math.floor(car.x / 1000), Math.floor(car.y / 1000))).toBe(true);
    }
    expect(car.ri).toBeGreaterThanOrEqual(car.route.length);
    expect(dist(car.x, car.y, tx, ty)).toBeLessThan(14000);
    for (const id of ids) {
      const u = w.units.find((x) => x.id === id)!;
      expect([u.x, u.y]).toEqual([car.x, car.y]);
    }
    issue(w, { t: 'exit', ids });
    step(w);
    expect(car.mode).toBe(PARKED);
    expect(car.cells.length).toBeGreaterThan(0);
    const spots = new Set<string>();
    for (const id of ids) {
      const u = w.units.find((x) => x.id === id)!;
      expect(u.ride).toBe(0);
      expect(isBlocked(w.map, Math.floor(u.x / 1000), Math.floor(u.y / 1000))).toBe(false);
      expect(dist(u.x, u.y, car.x, car.y)).toBeLessThan(5000);
      spots.add(`${Math.floor(u.x / 1000)},${Math.floor(u.y / 1000)}`);
    }
    expect(spots.size).toBeGreaterThan(1);
  });

  it('keeps riders aboard, shooting from the car while it soaks up the hits', () => {
    const w = createWorld({ seed: 1, size: 192, civilians: 0 });
    const ids = squad(w);
    const car = nearestParked(w);
    issue(w, { t: 'enter', ids, vehicle: car.id });
    for (let t = 0; t < 600 && car.riders.length < 4; t++) step(w);
    issue(w, { t: 'spawn', kind: HOSTILE, x: car.x + 6000, y: car.y });
    const h = w.units[w.units.length - 1];
    for (let t = 0; t < 200; t++) step(w);
    expect(h.hp).toBe(0);
    for (const id of ids) {
      const u = w.units.find((x) => x.id === id)!;
      expect(u.ride).toBe(car.id);
      expect(u.hp).toBeGreaterThan(u.maxHp * 0.9);
    }
  });

  it('round-trips traffic and a driven car through snapshot and restore', () => {
    const w = createWorld({ seed: 6, size: 192, traffic: 10 });
    const ids = squad(w);
    const car = nearestParked(w);
    issue(w, { t: 'enter', ids, vehicle: car.id });
    run(w, 120);
    issue(w, { t: 'move', ids, x: car.x + 40000, y: car.y, formation: 'line', spacing: 1500, together: false } as never);
    run(w, 30);
    const r = restore(snapshot(w));
    expect(hashWorld(r)).toBe(hashWorld(w));
    run(w, 200);
    run(r, 200);
    expect(hashWorld(r)).toBe(hashWorld(w));
    // the car's old spot is open again in the restored map
    expect(Array.from(r.map.blocked)).toEqual(Array.from(w.map.blocked));
  });
});
