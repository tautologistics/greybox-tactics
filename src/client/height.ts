// SPDX-License-Identifier: Apache-2.0
// Where things stand vertically, in metres, for drawing and picking. Reads the
// sim's roof and stair layers; never writes sim state.

import { STAIRS } from '#theme/content/world.ts';
import { climbFloor, floorAt, layerHeight, PUBLIC_STAIR, STAIR_LANDING, steps, type GameMap, type Unit } from '../sim/index.ts';
import { climberAt } from './escapeRoute.ts';

/** Height of an accessible roof's top under a world point (metres), or 0. */
export function roofTop(map: GameMap, x: number, z: number): number {
  if (!map.roof) return 0;
  const tx = Math.floor(x);
  const ty = Math.floor(z);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return 0;
  const roof = map.roof[ty * map.w + tx];
  return roof ? floorAt(map, roof, tx, ty) / 10 : 0;
}

/** Height of the open ground under a world point (metres): the raised quarter's
 *  ground, its ramps and stairs, or 0. Tile by tile, not eased. */
export function groundTop(map: GameMap, x: number, z: number): number {
  if (!map.ground) return 0;
  const tx = Math.floor(x);
  const ty = Math.floor(z);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return 0;
  return map.ground[ty * map.w + tx] / 10;
}

/** The walkable floor under a world point (metres): an accessible roof's top, else the ground. */
export function floorTop(map: GameMap, x: number, z: number): number {
  return roofTop(map, x, z) || groundTop(map, x, z);
}

/** A ladder: a one-tile climb, its landing standing at its layer's full height. */
function isLadder(map: GameMap, i: number, layer: number): boolean {
  return !!map.stair && map.stair[i] === layer && !map.roof![i] && (!!(map.ladder && map.ladder[i]) || floorAt(map, layer, i % map.w, Math.floor(i / map.w)) === layerHeight(map, layer));
}

/** On `layer` at tile (tx, ty): its floor there, and the floor a step away is
 *  joined to it (same layer, no more than a step up or down). */
function joinedFloor(map: GameMap, layer: number, tx: number, ty: number, from: number, fromI: number): number {
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return from;
  const i = ty * map.w + tx;
  const on = layer ? map.roof![i] === layer || (!map.roof![i] && map.stair![i] === layer) : !map.blocked[i];
  if (!on) return from;
  // a public stair joins only along its run: the street beside a tread is not under it
  if (!layer && map.terrain && !steps(map, 0, fromI, i)) return from;
  const floor = floorAt(map, layer, tx, ty);
  return floor - from > STAIRS.step || from - floor > STAIRS.step ? from : floor;
}

/** Floor height (metres) under a point on `layer`, eased between tile centres
 *  where the floor steps (stair treads, ramps), flat elsewhere. */
function easedFloor(map: GameMap, layer: number, x: number, y: number): number {
  const tx = Math.floor(x / 1000);
  const ty = Math.floor(y / 1000);
  const here = floorAt(map, layer, tx, ty);
  const fx = x / 1000 - tx - 0.5;
  const fy = y / 1000 - ty - 0.5;
  const sideX = joinedFloor(map, layer, tx + (fx < 0 ? -1 : 1), ty, here, ty * map.w + tx);
  const sideY = joinedFloor(map, layer, tx, ty + (fy < 0 ? -1 : 1), here, ty * map.w + tx);
  return (here + Math.abs(fx) * (sideX - here) + Math.abs(fy) * (sideY - here)) / 10;
}

/** How far up the stairs at tile i a point is (0 at the foot, 1 at the roof). */
function stairFrac(map: GameMap, i: number, layer: number, x: number, y: number): number {
  const tx = i % map.w;
  const ty = (i - tx) / map.w;
  const fx = x / 1000 - tx;
  const fy = y / 1000 - ty;
  let lowest = 0.5;
  if (map.roof![i + 1] === layer && tx + 1 < map.w) lowest = fx;
  else if (tx > 0 && map.roof![i - 1] === layer) lowest = 1 - fx;
  else if (map.roof![i + map.w] === layer) lowest = fy;
  else if (map.roof![i - map.w] === layer) lowest = 1 - fy;
  return lowest < 0 ? 0 : lowest > 1 ? 1 : lowest;
}

/** Height (metres) a unit on this layer stands at, at sim point (x, y) in mm. */
export function standY(map: GameMap, layer: number, x: number, y: number): number {
  if (!layer || !map.roof || !map.stair) return map.ground ? easedFloor(map, 0, x, y) : 0;
  const deckHeight = layerHeight(map, layer) / 10;
  const tx = Math.floor(x / 1000);
  const ty = Math.floor(y / 1000);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return deckHeight;
  const i = ty * map.w + tx;
  // a building's ladder or fire escape: climbed in place (unitY), so off it a unit is at the top
  if (map.ladder && map.ladder[i] && map.stair[i] === layer && !map.roof[i]) return floorAt(map, layer, tx, ty) / 10;
  if (isLadder(map, i, layer)) return deckHeight * stairFrac(map, i, layer, x, y);
  return map.level ? easedFloor(map, layer, x, y) : deckHeight;
}

/** The way down from a public stair's tread at tile i: the in-line neighbour a
 *  tread lower (the landing for the foot), as a tile offset, or 0. */
export function treadDown(map: GameMap, i: number): number {
  const ground = map.ground!;
  const terrain = map.terrain!;
  const x = i % map.w;
  for (const d of [1, -1, map.w, -map.w]) {
    const o = i + d;
    if (o < 0 || o >= map.w * map.h || ((d === 1 || d === -1) && Math.floor(o / map.w) !== Math.floor(i / map.w))) continue;
    if ((terrain[o] === PUBLIC_STAIR || terrain[o] === STAIR_LANDING) && ground[o] < ground[i] && (d !== -1 || x > 0)) return d;
  }
  return 0;
}

/** Height (metres) of a public stair's tread under sim point (x, y), drawn as two
 *  half-tread steps: the half towards its way down a quarter rise below the
 *  tread's height, the other a quarter above (as the ground's drawing has them). */
function treadY(map: GameMap, i: number, x: number, y: number): number {
  const d = treadDown(map, i);
  const high = map.ground![i];
  if (!d) return high / 10;
  const tx = i % map.w;
  const ty = (i - tx) / map.w;
  const fx = x / 1000 - tx;
  const fy = y / 1000 - ty;
  const lower = d === 1 ? fx >= 0.5 : d === -1 ? fx < 0.5 : d === map.w ? fy >= 0.5 : fy < 0.5;
  const quarter = (high - map.ground![i + d]) / 4;
  return (lower ? high - quarter : high + quarter) / 10;
}

/**
 * Height (metres) a unit's foot lands at, at sim point (x, y), for a unit on tile
 * `own`. On open ground a foot over a tile the unit could not step onto from
 * its own (the street beside a stair's tread, the raised ground over it) lands
 * on its own tile's edge instead, and a stair's tread is its two drawn half-steps.
 */
export function footY(map: GameMap, layer: number, x: number, y: number, own: number): number {
  if (layer || !map.ground || !map.terrain) return standY(map, layer, x, y);
  let tx = Math.floor(x / 1000);
  let ty = Math.floor(y / 1000);
  const ox = own % map.w;
  const oy = (own - ox) / map.w;
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h || Math.abs(tx - ox) > 1 || Math.abs(ty - oy) > 1 || !steps(map, 0, own, ty * map.w + tx)) {
    x = Math.min(Math.max(x, ox * 1000 + 10), ox * 1000 + 990);
    y = Math.min(Math.max(y, oy * 1000 + 10), oy * 1000 + 990);
    tx = ox;
    ty = oy;
  }
  const i = ty * map.w + tx;
  if (map.terrain[i] === PUBLIC_STAIR) return treadY(map, i, x, y);
  return easedFloor(map, 0, x, y);
}

/** Height (metres) a unit stands at, drawn at sim point (x, y) in mm: partway
 *  up while it climbs a ladder or fire escape, else as standY. */
export function unitY(map: GameMap, unit: Unit, x: number, y: number): number {
  if (unit.climb > 0) return climberAt(map, unit)?.y ?? climbFloor(map, unit, Math.floor(unit.x / 1000), Math.floor(unit.y / 1000)) / 10;
  return standY(map, unit.layer, x, y);
}

/**
 * Height for a point on a route: roof tiles sit on their roof; a stair landing
 * is halfway up when the route goes on or off that roof from it.
 */
export function routeY(map: GameMap, x: number, y: number, prevRoof: number, nextRoof: number): number {
  if (!map.roof || !map.stair) return 0;
  const tx = Math.floor(x / 1000);
  const ty = Math.floor(y / 1000);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return 0;
  const i = ty * map.w + tx;
  const roof = map.roof[i];
  if (roof && (map.blocked[i] || (map.deck && map.deck[i]))) return floorAt(map, roof, tx, ty) / 10;
  const stair = map.stair[i];
  if (stair && (stair === prevRoof || stair === nextRoof) && isLadder(map, i, stair)) return floorAt(map, stair, tx, ty) / 20;
  return floorAt(map, 0, tx, ty) / 10;
}

/** The roof id a route point stands on (blocked roof tile or walkway deck), or 0. */
export function routeRoof(map: GameMap, x: number, y: number): number {
  if (!map.roof) return 0;
  const tx = Math.floor(x / 1000);
  const ty = Math.floor(y / 1000);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return 0;
  const i = ty * map.w + tx;
  return map.blocked[i] || (map.deck && map.deck[i]) ? map.roof[i] : 0;
}

/** Does the segment from (ax,ay,az) to just short of (bx,by,bz) pass through the box? */
export function segHitsBox(ax: number, ay: number, az: number, bx: number, by: number, bz: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
  let t0 = 0;
  let t1 = 0.97;
  const origin = [ax, ay, az];
  const direction = [bx - ax, by - ay, bz - az];
  const lo = [x0, y0, z0];
  const hi = [x1, y1, z1];
  for (let axis = 0; axis < 3; axis++) {
    if (Math.abs(direction[axis]) < 1e-9) {
      if (origin[axis] < lo[axis] || origin[axis] > hi[axis]) return false;
      continue;
    }
    let ta = (lo[axis] - origin[axis]) / direction[axis];
    let tb = (hi[axis] - origin[axis]) / direction[axis];
    if (ta > tb) [ta, tb] = [tb, ta];
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return false;
  }
  return true;
}
