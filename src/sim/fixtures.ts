// SPDX-License-Identifier: Apache-2.0
// Fixtures: things that stand still and can be destroyed, a sabotage
// mission's device or building. One record for any of them: its kind, where
// it stands, the tiles it covers, its health, and when it was destroyed. Blasts
// hurt every fixture the same way (fixtureBlast), each kind by its own reach.

import { FIXTURE } from '#theme/content/combat.ts';
import { EVENT_KINDS } from '#theme/content/events.ts';
import { addEvent } from './civilians.ts';
import { TILE, inBounds, isRoad, tileCenter, tileOf } from './map.ts';
import { dist, idiv } from './math.ts';
import type { Unit } from './unit.ts';
import type { World } from './worldState.ts';

/** Fixture kinds. */
export const FIX_DEVICE = 0;
export const FIX_BUILDING = 1;

export interface Fixture {
  id: number;
  kind: number;
  /** Its middle, mm. */
  x: number;
  y: number;
  /** Map tiles it covers: a device's tile (stamped blocked, low), a building's footprint. */
  cells: number[];
  hp: number;
  maxHp: number;
  /** Tick it was destroyed (0: standing). */
  wreck: number;
  /** Unit id that last hurt it (0: no one). */
  by: number;
}

const EV_BOOM = EVENT_KINDS.findIndex((kind) => kind.id === 'explosion');
const EV_FIRE = EVENT_KINDS.findIndex((kind) => kind.id === 'fire');

/** Stamp a device's tile into the map: blocked, low, FIXTURE.deviceHeight tall. */
export function applyFixture(world: World, fixture: Fixture): void {
  if (fixture.kind !== FIX_DEVICE) return;
  const map = world.map;
  for (const i of fixture.cells) {
    map.blocked[i] = 1;
    map.height[i] = FIXTURE.deviceHeight;
    if (map.low) map.low[i] = 1;
  }
}

/** A device on tile (tx, ty). */
export function addDevice(world: World, tx: number, ty: number): Fixture {
  const fixture: Fixture = { id: world.nextFixture++, kind: FIX_DEVICE, x: tileCenter(tx), y: tileCenter(ty), cells: [ty * world.map.w + tx], hp: FIXTURE.deviceHp, maxHp: FIXTURE.deviceHp, wreck: 0, by: 0 };
  world.fixtures.push(fixture);
  applyFixture(world, fixture);
  return fixture;
}

/** A building whose footprint is `cells`. */
export function addBuilding(world: World, cells: number[]): Fixture {
  const w = world.map.w;
  let sx = 0;
  let sy = 0;
  for (const i of cells) {
    sx += i % w;
    sy += (i / w) | 0;
  }
  const fixture: Fixture = {
    id: world.nextFixture++,
    kind: FIX_BUILDING,
    x: idiv(sx * TILE, cells.length) + (TILE >> 1),
    y: idiv(sy * TILE, cells.length) + (TILE >> 1),
    cells: [...cells],
    hp: FIXTURE.buildingHp + FIXTURE.buildingPerTile * cells.length,
    maxHp: FIXTURE.buildingHp + FIXTURE.buildingPerTile * cells.length,
    wreck: 0,
    by: 0,
  };
  world.fixtures.push(fixture);
  return fixture;
}

export function fixtureById(world: World, id: number): Fixture | undefined {
  return world.fixtures.find((fixture) => fixture.id === id);
}

/** How far (mm) the point (x, y) is from the nearest of the fixture's tiles (0 on one). */
export function fixtureDistance(world: World, fixture: Fixture, x: number, y: number): number {
  const w = world.map.w;
  let best = Infinity;
  for (const i of fixture.cells) {
    const x0 = (i % w) * TILE;
    const y0 = ((i / w) | 0) * TILE;
    const dx = x < x0 ? x0 - x : x > x0 + TILE ? x - x0 - TILE : 0;
    const dy = y < y0 ? y0 - y : y > y0 + TILE ? y - y0 - TILE : 0;
    const d = dx === 0 ? dy : dy === 0 ? dx : dist(0, 0, dx, dy);
    if (d < best) best = d;
  }
  return best;
}

/** Damage a fixture directly (scenarios and tests). */
export function damageFixture(world: World, fixture: Fixture, dmg: number, by: Unit | null = null): void {
  fixtureDamage(world, fixture, dmg, by);
}

/** Wear a fixture down; at no health left it is destroyed: a bang and a fire. */
export function fixtureDamage(world: World, fixture: Fixture, dmg: number, src: Unit | null): void {
  if (fixture.wreck || dmg <= 0) return;
  fixture.hp = Math.max(0, fixture.hp - dmg);
  if (src) fixture.by = src.id;
  if (fixture.hp > 0) return;
  fixture.wreck = world.tick || 1;
  if (EV_BOOM >= 0) addEvent(world, EV_BOOM, fixture.x, fixture.y, false);
  if (EV_FIRE >= 0) addEvent(world, EV_FIRE, fixture.x, fixture.y, false);
}

/** A blast at (x, y) on the street, `cars` damage at its middle and reaching
 *  people `radius` mm: a device takes it as a car does (out to radius plus half
 *  a tile); a building only within FIXTURE.buildingReach of its walls. Both
 *  less further out. `reaches` says whether the blast gets to a tile (walls
 *  in between stop it), for devices. */
export function fixtureBlast(world: World, x: number, y: number, cars: number, radius: number, src: Unit | null, reaches: (tx: number, ty: number) => boolean): void {
  for (const fixture of world.fixtures) {
    if (fixture.wreck) continue;
    const reach = fixture.kind === FIX_DEVICE ? radius + (TILE >> 1) : FIXTURE.buildingReach;
    const distance = fixture.kind === FIX_DEVICE ? dist(fixture.x, fixture.y, x, y) : fixtureDistance(world, fixture, x, y);
    if (distance >= reach) continue;
    if (fixture.kind === FIX_DEVICE && !reaches(tileOf(fixture.x), tileOf(fixture.y))) continue;
    fixtureDamage(world, fixture, Math.max(1, idiv(cars * (reach - distance), reach)), src);
  }
}

const SIDES = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Tiles within `near` tiles of (tx, ty), nearest first (ties by row, then column). */
function around(world: World, tx: number, ty: number, near: number): [number, number][] {
  const out: [number, number, number][] = [];
  for (let y = ty - near; y <= ty + near; y++)
    for (let x = tx - near; x <= tx + near; x++) if (inBounds(world.map, x, y) && x > 0 && y > 0 && x < world.map.w - 1 && y < world.map.h - 1) out.push([x, y, (x - tx) * (x - tx) + (y - ty) * (y - ty)]);
  out.sort((a, b) => a[2] - b[2] || a[1] - b[1] || a[0] - b[0]);
  return out.map((cell) => [cell[0], cell[1]]);
}

/** A tile for a device near (tx, ty): open street level ground off the road,
 *  backed by a tall wall on one side and open on the other three, so it stands
 *  against a building and never closes a way through. Null if there is none. */
export function deviceSpot(world: World, tx: number, ty: number): [number, number] | null {
  const map = world.map;
  const open = (x: number, y: number) => {
    const i = y * map.w + x;
    return !map.blocked[i] && !(map.roof && map.stair && map.stair[i]) && !(map.deck && map.deck[i]) && !(map.ground && map.ground[i]) && !(map.terrain && map.terrain[i]);
  };
  for (const [x, y] of around(world, tx, ty, FIXTURE.deviceNear)) {
    if (!open(x, y) || isRoad(x, y, map)) continue;
    for (const [dx, dy] of SIDES) {
      const wall = (y + dy) * map.w + x + dx;
      if (!map.blocked[wall] || (map.low && map.low[wall]) || map.height[wall] < FIXTURE.buildingMin) continue;
      if (!open(x - dx, y - dy) || !open(x + dy, y + dx) || !open(x - dy, y - dx)) continue;
      // the tiles round it stay open beside it too, so no path is squeezed shut
      if (!open(x - dx + dy, y - dy + dx) || !open(x - dx - dy, y - dy - dx)) continue;
      return [x, y];
    }
  }
  return null;
}

/** The footprint of a building near (tx, ty): the tall wall tiles joined to
 *  the nearest one of the same height, between FIXTURE.footMin and footMax
 *  of them; the nearest such building. Null if there is none. */
export function buildingNear(world: World, tx: number, ty: number): number[] | null {
  const map = world.map;
  const taken = new Uint8Array(map.w * map.h);
  const solid = (i: number) => map.blocked[i] && !(map.low && map.low[i]) && map.height[i] >= FIXTURE.buildingMin;
  for (const [x, y] of around(world, tx, ty, FIXTURE.buildingNear)) {
    const start = y * map.w + x;
    if (taken[start] || !solid(start)) continue;
    const height = map.height[start];
    const cells: number[] = [];
    const todo = [start];
    taken[start] = 1;
    while (todo.length) {
      const i = todo.pop()!;
      cells.push(i);
      const cx = i % map.w;
      const cy = (i / map.w) | 0;
      for (const [dx, dy] of SIDES) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (!inBounds(map, nx, ny)) continue;
        const j = ny * map.w + nx;
        if (taken[j] || !solid(j) || map.height[j] !== height) continue;
        taken[j] = 1;
        todo.push(j);
      }
    }
    if (cells.length >= FIXTURE.footMin && cells.length <= FIXTURE.footMax) return cells.sort((a, b) => a - b);
  }
  return null;
}
