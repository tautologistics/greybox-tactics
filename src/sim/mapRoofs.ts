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
  const n = map.w * map.h;
  const roof = new Uint16Array(n);
  const stair = new Uint16Array(n);
  const roofs: RoofInfo[] = [];
  const rng = seedRng((map.seed ^ 0x700f_5eed) >>> 0);
  const comp = new Int32Array(n).fill(-1);
  const queue = new Int32Array(n);
  for (let s = 0; s < n; s++) {
    if (comp[s] >= 0 || !map.blocked[s] || (map.low && map.low[s]) || map.height[s] < 30) continue;
    // one building: connected blocked tiles of the same height
    const hgt = map.height[s];
    let head = 0;
    let tail = 0;
    queue[tail++] = s;
    comp[s] = s;
    let x0 = map.w;
    let y0 = map.h;
    let x1 = -1;
    let y1 = -1;
    while (head < tail) {
      const c = queue[head++];
      const cx = c % map.w;
      const cy = (c - cx) / map.w;
      if (cx < x0) x0 = cx;
      if (cx > x1) x1 = cx;
      if (cy < y0) y0 = cy;
      if (cy > y1) y1 = cy;
      const nb = [cx + 1, cy, cx - 1, cy, cx, cy + 1, cx, cy - 1];
      for (let k = 0; k < 8; k += 2) {
        if (!inBounds(map, nb[k], nb[k + 1])) continue;
        const q = nb[k + 1] * map.w + nb[k];
        if (comp[q] >= 0 || !map.blocked[q] || map.height[q] !== hgt) continue;
        comp[q] = s;
        queue[tail++] = q;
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
    for (let k = 0; k < tail; k++) {
      const c = queue[k];
      const cx = c % map.w;
      const cy = (c - cx) / map.w;
      const nb = [cx + 1, cy, cx - 1, cy, cx, cy + 1, cx, cy - 1];
      for (let j = 0; j < 8; j += 2) {
        const gx = nb[j];
        const gy = nb[j + 1];
        if (isBlocked(map, gx, gy) || isRoad(gx, gy, map)) continue;
        const g = gy * map.w + gx;
        if (stair[g] || cands.includes(g)) continue;
        let near = false;
        for (let yy = gy - 1; yy <= gy + 1 && !near; yy++) for (let xx = gx - 1; xx <= gx + 1; xx++) if (inBounds(map, xx, yy) && stair[yy * map.w + xx]) near = true;
        if (!near) cands.push(g);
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
      for (const c of cands) {
        const d = dist(c % map.w, Math.floor(c / map.w), first % map.w, Math.floor(first / map.w));
        if (d > bestD) {
          bestD = d;
          best = c;
        }
      }
      if (bestD >= 6) landings.push(best);
    }
    for (let k = 0; k < tail; k++) roof[queue[k]] = id;
    for (const g of landings) stair[g] = id;
    roofs.push({ height: hgt, landings });
  }
  if (roofs.length === 0) return;
  map.roof = roof;
  map.stair = stair;
  map.roofs = roofs;
}
