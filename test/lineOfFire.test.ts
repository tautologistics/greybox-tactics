// SPDX-License-Identifier: Apache-2.0
// Shots stop where the city is in the way: buildings and their corners, roof
// edges, cars in the street and crates out in the open; not the crate or car
// someone is crouched behind, and not a corner someone leans out past.
import { describe, expect, it } from 'vitest';
import { HEIGHT, SUPPRESS } from '#theme/content/combat.ts';
import { carBlocks, createWorld, fireClear, fireLean, type GameMap, makeVehicle, PARKED, shotPath, TRAFFIC } from '../src/sim/index.ts';
import { fireLine, lookOutLine, missStops } from '../src/sim/lineOfFire.ts';

const F = HEIGHT.fire;

function openMap(w: number, h: number): GameMap {
  return { w, h, seed: 0, blocked: new Uint8Array(w * h), height: new Uint8Array(w * h), low: new Uint8Array(w * h), spawnX: 1, spawnY: 1 };
}

/** Block tiles x0..x1, y0..y1 at this height (decimetres), low or not. */
function block(m: GameMap, x0: number, y0: number, x1: number, y1: number, height: number, low = false): void {
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      m.blocked[y * m.w + x] = 1;
      m.height[y * m.w + x] = height;
      m.low![y * m.w + x] = low ? 1 : 0;
    }
}

const mm = (tiles: number): number => Math.round(tiles * 1000);

describe('line of fire', () => {
  it('stops at a building, and at its corner even when the line only clips it', () => {
    const m = openMap(30, 30);
    block(m, 10, 10, 14, 14, 60);
    expect(shotPath(m, mm(5.5), mm(12.5), F, mm(20.5), mm(12.5), F)).toBe(false);
    // from (8.5, 8.5) toward (16.9, 15.5): passes just inside the corner tile (10, 10)
    expect(shotPath(m, mm(8.5), mm(9.5), F, mm(16.5), mm(11.2), F)).toBe(false);
    // the same line moved off the corner is clear
    expect(shotPath(m, mm(8.5), mm(8.5), F, mm(16.5), mm(9.9), F)).toBe(true);
  });

  it('squeezes through a corner point only when one side is open', () => {
    const m = openMap(20, 20);
    // exactly through the point (10, 10) where tiles (9, 9), (10, 9), (9, 10), (10, 10) meet
    block(m, 10, 9, 10, 9, 60);
    expect(shotPath(m, mm(8), mm(8), F, mm(12), mm(12), F)).toBe(true);
    block(m, 9, 10, 9, 10, 60);
    expect(shotPath(m, mm(8), mm(8), F, mm(12), mm(12), F)).toBe(false);
  });

  it('fires over a crate out in the open, but not through a car out in the open', () => {
    const m = openMap(30, 10);
    block(m, 12, 4, 12, 4, 10, true); // a crate, 1 m tall
    block(m, 16, 4, 17, 4, 15, true); // a parked car, 1.5 m tall
    expect(shotPath(m, mm(5.5), mm(4.5), F, mm(14.5), mm(4.5), F)).toBe(true);
    expect(shotPath(m, mm(5.5), mm(4.5), F, mm(25.5), mm(4.5), F)).toBe(false);
  });

  it('lets the person crouched by a car fire and be fired at over it', () => {
    const m = openMap(30, 10);
    block(m, 16, 4, 17, 4, 15, true);
    expect(shotPath(m, mm(15.5), mm(4.5), F, mm(25.5), mm(4.5), F)).toBe(true);
    expect(shotPath(m, mm(5.5), mm(4.5), F, mm(18.5), mm(4.5), F)).toBe(true);
  });

  it('from a roof: back from the edge the roof is in the way of a steep shot down', () => {
    const m = openMap(30, 10);
    block(m, 0, 0, 9, 9, 80); // an 8 m roof up to x = 10
    const roof = 80 + F;
    // standing 4 m back, aiming at someone 2 m from the wall's foot
    expect(shotPath(m, mm(6.5), mm(5.5), roof, mm(12), mm(5.5), F)).toBe(false);
    // at the edge, the same target
    expect(shotPath(m, mm(9.8), mm(5.5), roof, mm(12), mm(5.5), F)).toBe(true);
    // 4 m back, a target far out in the street
    expect(shotPath(m, mm(6.5), mm(5.5), roof, mm(29), mm(5.5), F)).toBe(true);
  });

  it('a driving car is in the way unless someone is beside it or in it', () => {
    const w = createWorld({ seed: 1, agents: 1, civilians: 0, incidents: false, size: 64 });
    w.map = openMap(40, 20);
    w.vehicles = [];
    const car = makeVehicle(77, mm(20), mm(10), 0, TRAFFIC);
    w.vehicles.push(car);
    expect(carBlocks(w, mm(10), mm(10), F, mm(30), mm(10), F, 0, 0)).toBe(true);
    // the car's own passenger, or someone tucked against it
    expect(carBlocks(w, mm(10), mm(10), F, mm(30), mm(10), F, 0, 77)).toBe(false);
    expect(carBlocks(w, mm(10), mm(10), F, mm(21.6), mm(10.5), F, 0, 0)).toBe(false);
    // over it from a roof
    expect(carBlocks(w, mm(10), mm(10), 80 + F, mm(30), mm(10), F, 0, 0)).toBe(false);
    // a parked car is in the map, not checked here
    car.mode = PARKED;
    car.cells = [10 * 40 + 20];
    expect(carBlocks(w, mm(10), mm(10), F, mm(30), mm(10), F, 0, 0)).toBe(false);
  });

  it('leans out past a building corner, and says which way it leaned', () => {
    const w = createWorld({ seed: 1, agents: 1, civilians: 0, incidents: false, size: 64 });
    w.map = openMap(30, 30);
    w.vehicles = [];
    block(w.map, 0, 0, 9, 9, 60);
    const [a] = w.units;
    // just south of the building's south-east corner tile row, target up the street east of it
    a.x = mm(9.5);
    a.y = mm(10.5);
    a.layer = 0;
    a.ride = 0;
    const b = { ...a, id: 999, x: mm(10.5), y: mm(1.5), target: 0 };
    expect(fireClear(w, a, b)).toBe(true);
    expect(Math.abs(fireLean.x) + Math.abs(fireLean.y)).toBeGreaterThan(0);
    // standing deeper behind the corner, no lean reaches
    a.x = mm(7.5);
    expect(fireClear(w, a, b)).toBe(false);
  });

  it('a target tucked behind a corner can only be hit while it is leaned out', () => {
    const w = createWorld({ seed: 1, agents: 1, civilians: 0, incidents: false, size: 64 });
    w.map = openMap(30, 30);
    w.vehicles = [];
    block(w.map, 0, 0, 9, 9, 60);
    const [a] = w.units;
    a.x = mm(10.5);
    a.y = mm(1.5);
    a.layer = 0;
    a.ride = 0;
    const hiding = { ...a, id: 999, x: mm(9.4), y: mm(10.5), target: 0, outUntil: 0 };
    expect(fireClear(w, a, hiding)).toBe(false);
    // fighting back doesn't expose it by itself
    hiding.target = a.id;
    expect(fireClear(w, a, hiding)).toBe(false);
    // leaned out 0.7 m east, past the corner
    hiding.outUntil = w.tick + 10;
    hiding.outX = 700;
    hiding.outY = 0;
    expect(fireClear(w, a, hiding)).toBe(true);
    expect(fireLean.tx).toBe(700);
  });

  it('a pillar hides who stands behind it until they lean out, and then the round goes where they lean', () => {
    const w = createWorld({ seed: 1, agents: 1, civilians: 0, incidents: false, size: 64 });
    w.map = openMap(30, 30);
    w.vehicles = [];
    block(w.map, 15, 10, 15, 10, 40); // a pillar, one tile, 4 m tall
    const [a] = w.units;
    a.x = mm(15.5);
    a.y = mm(3.5);
    a.layer = 0;
    a.ride = 0;
    // straight behind it, keeping its head down: no line, leaning or not
    const hiding = { ...a, id: 999, x: mm(15.5), y: mm(11.5), target: 0, outUntil: 0 };
    expect(fireClear(w, a, hiding)).toBe(false);
    // looking out, it would lean past the pillar's side
    expect(lookOutLine(w, hiding, a)).toBe(true);
    expect(Math.abs(fireLean.x) + Math.abs(fireLean.y)).toBeGreaterThan(600);
    hiding.outUntil = w.tick + 10;
    hiding.outX = fireLean.x;
    hiding.outY = fireLean.y;
    // out there it can be hit, and the round goes where it leaned
    expect(fireClear(w, a, hiding)).toBe(true);
    expect(fireLean.tx).toBe(hiding.outX);
    // and it has its own line out past the pillar
    expect(fireClear(w, hiding, a)).toBe(true);
    expect(Math.abs(fireLean.x) + Math.abs(fireLean.y)).toBeGreaterThan(600);
  });

  it('pinned down, a shooter fires only from where it stands, not leaning out', () => {
    const w = createWorld({ seed: 1, agents: 1, civilians: 0, incidents: false, size: 64 });
    w.map = openMap(30, 30);
    w.vehicles = [];
    block(w.map, 0, 0, 9, 9, 60);
    const [a] = w.units;
    a.x = mm(9.5);
    a.y = mm(10.5);
    a.layer = 0;
    a.ride = 0;
    const b = { ...a, id: 999, x: mm(10.5), y: mm(1.5), target: 0, outUntil: 0 };
    expect(fireClear(w, a, b)).toBe(true);
    a.supp = SUPPRESS.max;
    expect(fireClear(w, a, b)).toBe(false);
  });

  it('a miss stops on the face of the pillar it flies into', () => {
    const m = openMap(30, 30);
    block(m, 15, 10, 15, 10, 40);
    const end = { x: 0, y: 0 };
    missStops(m, mm(15.5), mm(3.5), mm(15.5), mm(14.5), end);
    expect(end.x).toBe(mm(15.5));
    expect(end.y).toBeGreaterThan(mm(9.9));
    expect(end.y).toBeLessThan(mm(10));
    // one that misses the pillar flies on
    missStops(m, mm(13.5), mm(3.5), mm(13.5), mm(14.5), end);
    expect(end.y).toBe(mm(14.5));
  });

  it('the street-tile check used to pick spots leans both ways too', () => {
    const m = openMap(30, 30);
    block(m, 0, 0, 9, 9, 60);
    expect(fireLine(m, 9, 10, 10, 1)).toBe(true);
    expect(fireLine(m, 5, 10, 10, 1)).toBe(false);
  });
});
