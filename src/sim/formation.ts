// SPDX-License-Identifier: Apache-2.0
// Formation slot layout and legalisation against the map.
// Offsets are (right, forward) in mm; they are rotated by the order's facing.

import { ONE, idiv } from './math.ts';
import { isBlocked, nearestWalkable, segmentClear, tileCenter, tileOf, type GameMap } from './map.ts';

export const FORMATIONS = ['line', 'wedge', 'column', 'box', 'spread'] as const;
export type Formation = (typeof FORMATIONS)[number];

export interface Offset {
  right: number;
  forward: number;
}

export function slotOffsets(kind: Formation, count: number, spacing: number): Offset[] {
  const out: Offset[] = [];
  if (count <= 0) return out;
  switch (kind) {
    case 'line':
      for (let i = 0; i < count; i++) out.push({ right: idiv((2 * i - (count - 1)) * spacing, 2), forward: 0 });
      break;
    case 'column':
      for (let i = 0; i < count; i++) out.push({ right: 0, forward: idiv((count - 1 - 2 * i) * spacing, 2) });
      break;
    case 'wedge': {
      for (let i = 0; i < count; i++) {
        const rank = (i + 1) >> 1;
        const side = i % 2 === 1 ? -1 : 1;
        out.push({ right: side * rank * spacing, forward: -idiv(rank * spacing * 4, 5) });
      }
      break;
    }
    case 'box': {
      let cols = 1;
      while (cols * cols < count) cols++;
      const rows = Math.ceil(count / cols);
      for (let i = 0; i < count; i++) {
        const row = Math.floor(i / cols);
        const inRow = row === rows - 1 ? count - row * cols : cols;
        const col = i - row * cols;
        out.push({ right: idiv((2 * col - (inRow - 1)) * spacing, 2), forward: idiv((rows - 1 - 2 * row) * spacing, 2) });
      }
      break;
    }
    case 'spread':
      for (let i = 0; i < count; i++) {
        out.push({ right: (2 * i - (count - 1)) * spacing, forward: i % 2 === 0 ? idiv(spacing, 2) : -idiv(spacing, 2) });
      }
      break;
  }
  // centre forward offsets on zero so the order point is the formation centre
  let sum = 0;
  for (const offset of out) sum += offset.forward;
  const mean = idiv(sum, count);
  for (const offset of out) offset.forward -= mean;
  return out;
}

/** World positions (mm) of ideal slots. (fx, fy) is a facing of length ONE. */
export function placeSlots(offs: Offset[], cx: number, cy: number, fx: number, fy: number): [number, number][] {
  // right vector = (-fy, fx)
  return offs.map((offset) => [cx + idiv(offset.right * -fy + offset.forward * fx, ONE), cy + idiv(offset.right * fx + offset.forward * fy, ONE)]);
}

/** How many tiles the slot search may reach: at least `least`, else `perSlot` a slot (a work budget, engine). */
const SLOT_SEARCH = { least: 64, perSlot: 40 };

/**
 * Move slots that land in walls, behind walls from the centre, or too close to
 * another slot, to the nearest free spot that is reachable from the centre.
 * Valid ideal slots are kept first; the rest are relocated around them, keeping
 * at least minSep mm between slots where possible. Returns slots in order.
 */
export function legalizeSlots(
  map: GameMap,
  cx: number,
  cy: number,
  slots: [number, number][],
  radius: number,
  minSep = 900,
  layer = 0,
): [number, number][] {
  const [ctx, cty] = nearestWalkable(map, tileOf(cx), tileOf(cy), layer);
  // BFS order of tiles around the centre (connected to it)
  const limit = Math.max(SLOT_SEARCH.least, slots.length * SLOT_SEARCH.perSlot);
  const order: number[] = [];
  const seen = new Set<number>();
  const start = cty * map.w + ctx;
  seen.add(start);
  order.push(start);
  for (let head = 0; head < order.length && order.length < limit; head++) {
    const tile = order[head];
    const x = tile % map.w;
    const y = (tile - x) / map.w;
    const nb = [x + 1, y, x - 1, y, x, y + 1, x, y - 1];
    for (let dir = 0; dir < 8; dir += 2) {
      if (isBlocked(map, nb[dir], nb[dir + 1], layer)) continue;
      const next = nb[dir + 1] * map.w + nb[dir];
      if (seen.has(next)) continue;
      seen.add(next);
      order.push(next);
    }
  }
  const centreBlocked = isBlocked(map, tileOf(cx), tileOf(cy), layer);
  const anchorX = centreBlocked ? tileCenter(ctx) : cx;
  const anchorY = centreBlocked ? tileCenter(cty) : cy;
  const sep2 = minSep * minSep;
  const placed: [number, number][] = [];
  const out: ([number, number] | null)[] = slots.map(() => null);
  const farEnough = (x: number, y: number, sep: number): boolean => {
    for (const [px, py] of placed) {
      const dx = px - x;
      const dy = py - y;
      if (dx * dx + dy * dy < sep) return false;
    }
    return true;
  };
  // pass 1: keep ideal slots that are legal
  slots.forEach(([sx, sy], i) => {
    const tx = tileOf(sx);
    const ty = tileOf(sy);
    if (isBlocked(map, tx, ty, layer) || !seen.has(ty * map.w + tx)) return;
    if (!segmentClear(map, anchorX, anchorY, sx, sy, radius, layer)) return;
    if (!farEnough(sx, sy, sep2)) return;
    placed.push([sx, sy]);
    out[i] = [sx, sy];
  });
  // pass 2: relocate the rest to the nearest tile centre that keeps spacing
  slots.forEach(([sx, sy], i) => {
    if (out[i]) return;
    let best = -1;
    let bestD = Infinity;
    for (const sep of [sep2, 1]) {
      for (const tile of order) {
        const x = tileCenter(tile % map.w);
        const y = tileCenter(Math.floor(tile / map.w));
        if (!farEnough(x, y, sep)) continue;
        const dx = x - sx;
        const dy = y - sy;
        const distanceSq = dx * dx + dy * dy;
        if (distanceSq < bestD) {
          bestD = distanceSq;
          best = tile;
        }
      }
      if (best >= 0) break;
    }
    if (best < 0) best = start;
    const point: [number, number] = [tileCenter(best % map.w), tileCenter(Math.floor(best / map.w))];
    placed.push(point);
    out[i] = point;
  });
  return out as [number, number][];
}
