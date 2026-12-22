// SPDX-License-Identifier: Apache-2.0
// Fog of war: what the player's agents can see now, and what they have ever
// seen. Tile grid, integer rays from each agent to the edge of its view square:
// at street level a ray stops at the first building (whose wall is seen); from
// a roof or other height each tile gets the same sloped test as a line of fire.

import { inBounds, isOpaque, topAt, type GameMap } from './map.ts';
import { isqrt } from './math.ts';
import { HEIGHT } from '#theme/content/combat.ts';
import { VIEW_TILES } from '#theme/content/world.ts';
export { VIEW_TILES };

export interface Vision {
  /** 1 = visible now. */
  vis: Uint8Array;
  /** 1 = seen at some point. */
  seen: Uint8Array;
  /** Bumped whenever vis changes, so renderers know to redraw. */
  version: number;
}

export function makeVision(map: GameMap): Vision {
  return { vis: new Uint8Array(map.w * map.h), seen: new Uint8Array(map.w * map.h), version: 0 };
}

/** Eye height (decimetres) above the floor: the theme's HEIGHT.eye. */
export const EYE = HEIGHT.eye;

function castSightRay(map: GameMap, vision: Vision, x0: number, y0: number, x1: number, y1: number, r2: number, smoke: Uint8Array | null): void {
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    if (!inBounds(map, x, y)) return;
    const ddx = x - x0;
    const ddy = y - y0;
    if (ddx * ddx + ddy * ddy > r2) return;
    const i = y * map.w + x;
    vision.vis[i] = 1;
    vision.seen[i] = 1;
    // at street level every building blocks the view; its wall is seen
    if ((x !== x0 || y !== y0) && isOpaque(map, i)) return;
    // the edge of a smoke cloud is seen, nothing in or past it
    if (smoke && smoke[i] && (x !== x0 || y !== y0)) return;
    if (x === x1 && y === y1) return;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

/**
 * From above the street (a roof, a walkway, a train) each tile in reach is
 * tested on its own with the same sloped line as a line of fire (tileLine):
 * seen when a person standing on it, eye height above its floor (a
 * building's top, or the street), could be seen from this eye over
 * everything between. Smoke between stops the view, as at street level.
 */
function seeFromAbove(map: GameMap, vision: Vision, x0: number, y0: number, reach: number, floor: number, smoke: Uint8Array | null, cone: Cone): void {
  const r2 = reach * reach;
  const eye = floor + EYE;
  for (let ty = Math.max(0, y0 - reach); ty <= Math.min(map.h - 1, y0 + reach); ty++) {
    for (let tx = Math.max(0, x0 - reach); tx <= Math.min(map.w - 1, x0 + reach); tx++) {
      const ddx = tx - x0;
      const ddy = ty - y0;
      if (ddx * ddx + ddy * ddy > r2 || !coneHas(cone, ddx, ddy)) continue;
      const i = ty * map.w + tx;
      if (vision.vis[i]) continue;
      const top = isOpaque(map, i) ? topAt(map, i) : map.ground ? map.ground[i] : 0;
      if (smoke && smokeBetween(map, smoke, x0, y0, tx, ty)) continue;
      if (!tileLine(map, x0, y0, tx, ty, eye, top + EYE)) continue;
      vision.vis[i] = 1;
      vision.seen[i] = 1;
    }
  }
}

/** True if a smoky tile lies strictly between two tiles. */
function smokeBetween(map: GameMap, smoke: Uint8Array, x0: number, y0: number, x1: number, y1: number): boolean {
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    if (x === x1 && y === y1) return false;
    if ((x !== x0 || y !== y0) && smoke[y * map.w + x]) return true;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

/** A viewer's view cone: look direction (length ONE), the cosine (scaled by
 *  ONE) of half its angle, and the radius in tiles it sees all round (sight.ts
 *  viewCone). Without one a viewer sees all round. */
type Cone = [number, number, number, number] | null;

/** (dx, dy) tiles off the viewer lies in its cone (or there is none). */
function coneHas(cone: Cone, dx: number, dy: number): boolean {
  if (!cone) return true;
  const d2 = dx * dx + dy * dy;
  if (d2 <= cone[3] * cone[3]) return true;
  return dx * cone[0] + dy * cone[1] >= cone[2] * isqrt(d2);
}

/**
 * Recompute visibility from viewer tiles [tx, ty, ...]. `floors` gives each
 * viewer's floor height in decimetres (0 = ground, the default), `extra`
 * each viewer's extra view radius in tiles (from a roof), `smoke` the
 * tiles inside smoke clouds (smokyTiles), which stop sight, and `cones` each
 * viewer's view cone, four numbers each (look x, look y, cosine of the half
 * angle, all-round tiles; sight.ts viewCone): tiles outside it are not seen
 * beyond the all-round radius.
 */
export function updateVision(map: GameMap, vision: Vision, viewers: number[], radius = VIEW_TILES, floors?: number[], extra?: number[], smoke: Uint8Array | null = null, cones?: number[]): void {
  vision.vis.fill(0);
  for (let at = 0; at < viewers.length; at += 2) {
    const x0 = viewers[at];
    const y0 = viewers[at + 1];
    const floor = floors ? floors[at >> 1] : 0;
    const reach = radius + (extra ? extra[at >> 1] : 0);
    const r2 = reach * reach;
    const k = (at >> 1) * 4;
    const cone: Cone = cones ? [cones[k], cones[k + 1], cones[k + 2], cones[k + 3]] : null;
    const near2 = cone ? Math.min(r2, cone[3] * cone[3]) : r2;
    if (floor > 0 || nearRaised(map, x0, y0, reach)) {
      seeFromAbove(map, vision, x0, y0, reach, floor, smoke, cone);
      continue;
    }
    // a ray outside the cone sees only the all-round radius
    const ray = (x1: number, y1: number) => castSightRay(map, vision, x0, y0, x1, y1, coneHas(cone, x1 - x0, y1 - y0) ? r2 : near2, smoke);
    for (let offset = -reach; offset <= reach; offset++) {
      ray(x0 + offset, y0 - reach);
      ray(x0 + offset, y0 + reach);
      ray(x0 - reach, y0 + offset);
      ray(x0 + reach, y0 + offset);
    }
  }
  vision.version++;
}

/** The raised quarter's ground is within `reach` tiles of (x0, y0): flat
 *  street-level rays would see straight through its wall, so the sloped test
 *  decides there. */
function nearRaised(map: GameMap, x0: number, y0: number, reach: number): boolean {
  const q = map.quarter;
  if (!q) return false;
  // the ramps' feet and the stairs' foot treads lie just inside the quarter
  return x0 >= q.x0 - reach - 1 && x0 < q.x1 + reach + 1 && y0 >= q.y0 - reach - 1 && y0 < q.y1 + reach + 1;
}

/**
 * True if nothing blocked lies strictly between two tiles. With eye heights
 * (decimetres above the ground) the line rises or falls between the two, and a
 * tile blocks only if it stands at least as tall as the line where it crosses.
 * Left out, each end's height is eye height above the ground there, and on
 * raised ground (the raised quarter) the ground itself blocks like a wall.
 */
export function tileLine(map: GameMap, x0: number, y0: number, x1: number, y1: number, h0 = EYE, h1 = EYE): boolean {
  if (map.ground && h0 === EYE && h1 === EYE && inBounds(map, x0, y0) && inBounds(map, x1, y1))
    return slopedLine(map, x0, y0, x1, y1, map.ground[y0 * map.w + x0] + EYE, map.ground[y1 * map.w + x1] + EYE);
  if (h0 !== EYE || h1 !== EYE) return slopedLine(map, x0, y0, x1, y1, h0, h1);
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    if (x === x1 && y === y1) return true;
    if ((x !== x0 || y !== y0) && (!inBounds(map, x, y) || isOpaque(map, y * map.w + x))) return false;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

function slopedLine(map: GameMap, x0: number, y0: number, x1: number, y1: number, h0: number, h1: number): boolean {
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  const steps = Math.max(dx, -dy) || 1;
  let err = dx + dy;
  for (let step = 0; ; ) {
    if (x === x1 && y === y1) return true;
    if (x !== x0 || y !== y0) {
      if (!inBounds(map, x, y)) return false;
      const i = y * map.w + x;
      const sightHeight = h0 + Math.trunc(((h1 - h0) * step) / steps);
      if (isOpaque(map, i) && topAt(map, i) >= sightHeight) return false;
      if (map.ground && map.ground[i] >= sightHeight) return false;
    }
    const e2 = 2 * err;
    let moved = false;
    if (e2 >= dy) {
      err += dy;
      x += sx;
      moved = true;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
      moved = true;
    }
    if (moved) step++;
  }
}

/** Pack a 0/1 array into 32-bit words (for snapshots). */
export function packBits(bits: Uint8Array): number[] {
  const out = new Array<number>((bits.length + 31) >> 5).fill(0);
  for (let i = 0; i < bits.length; i++) if (bits[i]) out[i >> 5] |= 1 << (i & 31);
  return out.map((word) => word >>> 0);
}

export function unpackBits(words: number[], bits: Uint8Array): void {
  for (let i = 0; i < bits.length; i++) bits[i] = (words[i >> 5] >>> (i & 31)) & 1;
}
