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

export function makeVision(m: GameMap): Vision {
  return { vis: new Uint8Array(m.w * m.h), seen: new Uint8Array(m.w * m.h), version: 0 };
}

function ray(m: GameMap, v: Vision, x0: number, y0: number, x1: number, y1: number, r2: number): void {
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    if (!inBounds(m, x, y)) return;
    const ddx = x - x0;
    const ddy = y - y0;
    if (ddx * ddx + ddy * ddy > r2) return;
    const i = y * m.w + x;
    v.vis[i] = 1;
    v.seen[i] = 1;
    if ((x !== x0 || y !== y0) && isOpaque(m, i)) return;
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

/** Recompute visibility from viewer tiles [tx, ty, ...]. */
export function updateVision(m: GameMap, v: Vision, viewers: number[], radius = VIEW_TILES): void {
  v.vis.fill(0);
  const r2 = radius * radius;
  for (let k = 0; k < viewers.length; k += 2) {
    const x0 = viewers[k];
    const y0 = viewers[k + 1];
    for (let d = -radius; d <= radius; d++) {
      ray(m, v, x0, y0, x0 + d, y0 - radius, r2);
      ray(m, v, x0, y0, x0 + d, y0 + radius, r2);
      ray(m, v, x0, y0, x0 - radius, y0 + d, r2);
      ray(m, v, x0, y0, x0 + radius, y0 + d, r2);
    }
  }
  v.version++;
}

/** True if nothing blocked lies strictly between two tiles. */
export function tileLine(m: GameMap, x0: number, y0: number, x1: number, y1: number): boolean {
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    if (x === x1 && y === y1) return true;
    if ((x !== x0 || y !== y0) && (!inBounds(m, x, y) || isOpaque(m, y * m.w + x))) return false;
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

/** Pack a 0/1 array into 32-bit words (for snapshots). */
export function packBits(a: Uint8Array): number[] {
  const out = new Array<number>((a.length + 31) >> 5).fill(0);
  for (let i = 0; i < a.length; i++) if (a[i]) out[i >> 5] |= 1 << (i & 31);
  return out.map((n) => n >>> 0);
}

export function unpackBits(words: number[], a: Uint8Array): void {
  for (let i = 0; i < a.length; i++) a[i] = (words[i >> 5] >>> (i & 31)) & 1;
}
