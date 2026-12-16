// SPDX-License-Identifier: Apache-2.0
// Where things stand vertically, in metres, for drawing and picking. Reads the
// sim's roof and stair layers; never writes sim state.

import { layerHeight, type GameMap } from '../sim/index.ts';

/** Height of an accessible roof's top under a world point (metres), or 0. */
export function roofTop(map: GameMap, x: number, z: number): number {
  if (!map.roof) return 0;
  const tx = Math.floor(x);
  const ty = Math.floor(z);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return 0;
  const roof = map.roof[ty * map.w + tx];
  return roof ? layerHeight(map, roof) / 10 : 0;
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
  if (!layer || !map.roof || !map.stair) return 0;
  const deckHeight = layerHeight(map, layer) / 10;
  const tx = Math.floor(x / 1000);
  const ty = Math.floor(y / 1000);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return deckHeight;
  const i = ty * map.w + tx;
  if (map.stair[i] === layer) return deckHeight * stairFrac(map, i, layer, x, y);
  return deckHeight;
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
  if (roof && (map.blocked[i] || (map.deck && map.deck[i]))) return layerHeight(map, roof) / 10;
  const stair = map.stair[i];
  if (stair && (stair === prevRoof || stair === nextRoof)) return layerHeight(map, stair) / 20;
  return 0;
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
