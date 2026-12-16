// SPDX-License-Identifier: Apache-2.0
// Fog of war: what the player's agents can see now, and what they have ever
// seen. Tile grid, integer rays from each agent to the edge of its view square,
// stopping at the first blocked tile (which is itself seen, so walls show).

import { inBounds, isOpaque, type GameMap } from './map.ts';

export const VIEW_TILES = 28;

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

/** Eye height (decimetres) above the floor; matches HEIGHT.eye in the combat data. */
export const EYE = 17;

function castSightRay(map: GameMap, vision: Vision, x0: number, y0: number, x1: number, y1: number, r2: number, floor: number, smoke: Uint8Array | null): void {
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
    // from a roof, only buildings taller than the roof block the view
    if ((x !== x0 || y !== y0) && isOpaque(map, i) && map.height[i] > floor) return;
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
 * Recompute visibility from viewer tiles [tx, ty, ...]. `floors` gives each
 * viewer's floor height in decimetres (0 = ground, the default), `extra`
 * each viewer's extra view radius in tiles (from a roof), and `smoke` the
 * tiles inside smoke clouds (smokyTiles), which stop sight.
 */
export function updateVision(map: GameMap, vision: Vision, viewers: number[], radius = VIEW_TILES, floors?: number[], extra?: number[], smoke: Uint8Array | null = null): void {
  vision.vis.fill(0);
  for (let at = 0; at < viewers.length; at += 2) {
    const x0 = viewers[at];
    const y0 = viewers[at + 1];
    const floor = floors ? floors[at >> 1] : 0;
    const reach = radius + (extra ? extra[at >> 1] : 0);
    const r2 = reach * reach;
    for (let offset = -reach; offset <= reach; offset++) {
      castSightRay(map, vision, x0, y0, x0 + offset, y0 - reach, r2, floor, smoke);
      castSightRay(map, vision, x0, y0, x0 + offset, y0 + reach, r2, floor, smoke);
      castSightRay(map, vision, x0, y0, x0 - reach, y0 + offset, r2, floor, smoke);
      castSightRay(map, vision, x0, y0, x0 + reach, y0 + offset, r2, floor, smoke);
    }
  }
  vision.version++;
}

/**
 * True if nothing blocked lies strictly between two tiles. With eye heights
 * (decimetres above the ground) the line rises or falls between the two, and a
 * tile blocks only if it stands at least as tall as the line where it crosses.
 */
export function tileLine(map: GameMap, x0: number, y0: number, x1: number, y1: number, h0 = EYE, h1 = EYE): boolean {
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
      if (isOpaque(map, i) && map.height[i] >= sightHeight) return false;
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
