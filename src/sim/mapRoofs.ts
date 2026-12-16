// SPDX-License-Identifier: Apache-2.0
// Walkable roofs: picks buildings whose roof people can stand on and puts a
// stair beside each, so agents and lookouts can get up there.

import { type GameMap, type RoofInfo, inBounds, isBlocked, isRoad } from './map.ts';
import { dist } from './math.ts';
import { nextInt, seedRng } from './rng.ts';

/** Chance (percent) that a building with a solid, square-ish roof gets stairs up. */
export const ROOF_ACCESS_PCT = 44;

/**
 * Give some buildings walkable roofs with a stair beside them (two on big
 * ones). Uses its own random stream, so the streets come out as before.
 */
export function markRoofs(map: GameMap): void {
  const tiles = map.w * map.h;
  const roof = new Uint16Array(tiles);
  const stair = new Uint16Array(tiles);
  const roofs: RoofInfo[] = [];
  const rng = seedRng((map.seed ^ 0x700f_5eed) >>> 0);
  const comp = new Int32Array(tiles).fill(-1);
  const queue = new Int32Array(tiles);
  for (let start = 0; start < tiles; start++) {
    if (comp[start] >= 0 || !map.blocked[start] || (map.low && map.low[start]) || map.height[start] < 30) continue;
    // one building: connected blocked tiles of the same height
    const hgt = map.height[start];
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    comp[start] = start;
    let x0 = map.w;
    let y0 = map.h;
    let x1 = -1;
    let y1 = -1;
    while (head < tail) {
      const tile = queue[head++];
      const cx = tile % map.w;
      const cy = (tile - cx) / map.w;
      if (cx < x0) x0 = cx;
      if (cx > x1) x1 = cx;
      if (cy < y0) y0 = cy;
      if (cy > y1) y1 = cy;
      const nb = [cx + 1, cy, cx - 1, cy, cx, cy + 1, cx, cy - 1];
      for (let dir = 0; dir < 8; dir += 2) {
        if (!inBounds(map, nb[dir], nb[dir + 1])) continue;
        const next = nb[dir + 1] * map.w + nb[dir];
        if (comp[next] >= 0 || !map.blocked[next] || map.height[next] !== hgt) continue;
        comp[next] = start;
        queue[tail++] = next;
      }
    }
    const area = tail;
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;
    // solid (not a hollow ring), at least 4 by 4, not the city wall
    if (bw < 4 || bh < 4 || area < 16 || area * 100 < bw * bh * 85 || area > 600) continue;
    if (nextInt(rng, 100) >= ROOF_ACCESS_PCT) continue;
    // landing spots: open, off the road, not beside another landing
    const cands: number[] = [];
    for (let index = 0; index < tail; index++) {
      const tile = queue[index];
      const cx = tile % map.w;
      const cy = (tile - cx) / map.w;
      const nb = [cx + 1, cy, cx - 1, cy, cx, cy + 1, cx, cy - 1];
      for (let j = 0; j < 8; j += 2) {
        const gx = nb[j];
        const gy = nb[j + 1];
        if (isBlocked(map, gx, gy) || isRoad(gx, gy, map)) continue;
        const landing = gy * map.w + gx;
        if (stair[landing] || cands.includes(landing)) continue;
        let near = false;
        for (let yy = gy - 1; yy <= gy + 1 && !near; yy++) for (let xx = gx - 1; xx <= gx + 1; xx++) if (inBounds(map, xx, yy) && stair[yy * map.w + xx]) near = true;
        if (!near) cands.push(landing);
      }
    }
    if (cands.length === 0) continue;
    cands.sort((a, b) => a - b);
    const id = roofs.length + 1;
    const first = cands[nextInt(rng, cands.length)];
    const landings = [first];
    if (area >= 80) {
      // a second stair on the far side
      let best = -1;
      let bestD = -1;
      for (const tile of cands) {
        const distance = dist(tile % map.w, Math.floor(tile / map.w), first % map.w, Math.floor(first / map.w));
        if (distance > bestD) {
          bestD = distance;
          best = tile;
        }
      }
      if (bestD >= 6) landings.push(best);
    }
    for (let index = 0; index < tail; index++) roof[queue[index]] = id;
    for (const landing of landings) stair[landing] = id;
    roofs.push({ height: hgt, landings });
  }
  if (roofs.length === 0) return;
  map.roof = roof;
  map.stair = stair;
  map.roofs = roofs;
}
