// SPDX-License-Identifier: Apache-2.0
// Walkable roofs: picks buildings whose roof people can stand on and puts a
// stair beside each, so agents and lookouts can get up there.

import { type GameMap, LOW_MAX, type RoofInfo, inBounds, isBlocked, isRoad } from './map.ts';
import { dist } from './math.ts';
import { nextInt, seedRng, STREAM_SALTS } from './rng.ts';
import { LADDERS, ROOF_ACCESS_PCT, STAIRS } from '#theme/content/world.ts';
export { ROOF_ACCESS_PCT, STAIRS };

/**
 * Give some buildings walkable roofs with a stair beside them (two on big
 * ones). Uses its own random stream, so the streets come out as before.
 */
export function markRoofs(map: GameMap): void {
  const tiles = map.w * map.h;
  const roof = new Uint16Array(tiles);
  const stair = new Uint16Array(tiles);
  const ladder = new Uint8Array(tiles);
  const roofs: RoofInfo[] = [];
  const rng = seedRng((map.seed ^ STREAM_SALTS.roofs) >>> 0);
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
    // each stair is a flight along the wall where one fits, else a ladder
    const flights: number[][] = [];
    for (let k = 0; k < landings.length; k++) {
      // the flight whose top is nearest the landing picked, if any fits
      const lx = landings[k] % map.w;
      const ly = (landings[k] - lx) / map.w;
      const near = cands.map((tile) => [Math.abs((tile % map.w) - lx) + Math.abs(Math.floor(tile / map.w) - ly), tile]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      let flight: number[] | null = null;
      for (let c = 0; c < near.length && !flight; c++) if (!map.blocked[near[c][1]]) flight = layFlight(map, comp, start, stair, near[c][1], hgt, x0, y0, x1, y1);
      if (!flight) continue;
      for (let t = 1; t < flight.length; t++) {
        const tread = flight[t];
        const level = Math.floor((hgt * t) / flight.length);
        map.blocked[tread] = 1;
        map.height[tread] = level;
        if (map.low) map.low[tread] = level <= LOW_MAX ? 1 : 0;
        comp[tread] = start;
        roof[tread] = id;
      }
      landings[k] = flight[0];
      flights.push(flight);
    }
    for (const landing of landings) stair[landing] = id;
    // a stair with no flight is climbed in place: a ladder, or a fire escape on a tall building
    for (const landing of landings) if (!flights.some((flight) => flight[0] === landing)) ladder[landing] = hgt >= LADDERS.escapeFrom ? 2 : 1;
    roofs.push(flights.length ? { height: hgt, landings, flights } : { height: hgt, landings });
  }
  if (roofs.length === 0) return;
  map.roof = roof;
  map.stair = stair;
  map.roofs = roofs;
  if (ladder.some((kind) => kind)) map.ladder = ladder;
}

/**
 * A stair flight up to the roof of building `owner` (bounding box x0..x1,
 * y0..y1) whose top tread is the landing spot `top` (open, beside the wall):
 * treads run along the ring of tiles round the building, turning its corners
 * where they must, each one tile, against the wall, with open ground on its
 * other side, ending at a foot tile on open ground. Returns the foot then the
 * treads from the bottom one up, or null when the roof needs more than
 * STAIRS.most treads or no flight fits. Tries both ways round in a fixed order,
 * so it draws nothing from the random stream.
 */
function layFlight(map: GameMap, comp: Int32Array, owner: number, stair: Uint16Array, top: number, hgt: number, x0: number, y0: number, x1: number, y1: number): number[] | null {
  const treads = Math.ceil(hgt / STAIRS.rise) - 1;
  if (treads < 1 || treads > STAIRS.most) return null;
  // the ring just outside the box, clockwise from its north-west corner
  const ring: number[] = [];
  for (let x = x0 - 1; x <= x1 + 1; x++) ring.push(x, y0 - 1);
  for (let y = y0; y <= y1 + 1; y++) ring.push(x1 + 1, y);
  for (let x = x1; x >= x0 - 1; x--) ring.push(x, y1 + 1);
  for (let y = y1; y >= y0; y--) ring.push(x0 - 1, y);
  const count = ring.length / 2;
  let at = -1;
  for (let k = 0; k < count; k++) if (ring[2 * k + 1] * map.w + ring[2 * k] === top) at = k;
  if (at < 0 || treads + 1 > count) return null;
  const owned = (x: number, y: number): boolean => inBounds(map, x, y) && comp[y * map.w + x] === owner;
  const clear = (x: number, y: number): boolean => {
    if (x < 1 || y < 1 || x >= map.w - 1 || y >= map.h - 1) return false;
    const i = y * map.w + x;
    if (map.blocked[i] || isRoad(x, y, map) || (map.park && map.park[i])) return false;
    for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 1; xx++) if (stair[yy * map.w + xx]) return false;
    return true;
  };
  // against the wall (beside or diagonal to a building tile), open on the side away from it
  const againstWall = (x: number, y: number): boolean => {
    let beside = false;
    for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 1; xx++) if (owned(xx, yy)) beside = true;
    if (!beside) return false;
    const ox = x < x0 ? x - 1 : x > x1 ? x + 1 : x;
    const oy = y < y0 ? y - 1 : y > y1 ? y + 1 : y;
    return inBounds(map, ox, oy) && !map.blocked[oy * map.w + ox];
  };
  // a tread must not cut the open ground round it in two: the open tiles beside
  // it stay joined through the tiles round it (so no pocket is ever sealed off)
  const RING8 = [-1, -1, 0, -1, 1, -1, 1, 0, 1, 1, 0, 1, -1, 1, -1, 0];
  const keepsJoined = (x: number, y: number, planned: number[]): boolean => {
    const open: boolean[] = [];
    for (let r = 0; r < 8; r++) {
      const xx = x + RING8[2 * r];
      const yy = y + RING8[2 * r + 1];
      const i = yy * map.w + xx;
      open.push(inBounds(map, xx, yy) && !map.blocked[i] && !planned.includes(i));
    }
    // runs of open tiles round the ring; the side tiles (odd places) must share one
    let run = -1;
    let first = -1;
    const runOf: number[] = [];
    let runs = 0;
    for (let r = 0; r < 8; r++) {
      if (!open[r]) {
        run = -1;
        runOf.push(-1);
        continue;
      }
      if (run < 0) run = runs++;
      if (r === 0) first = run;
      runOf.push(run);
    }
    // the ring wraps: a run ending at the last place joins the one at the first
    if (open[7] && open[0]) for (let r = 0; r < 8; r++) if (runOf[r] === runOf[7]) runOf[r] = first;
    let shared = -2;
    for (let r = 1; r < 8; r += 2) {
      if (!open[r]) continue;
      if (shared === -2) shared = runOf[r];
      else if (runOf[r] !== shared) return false;
    }
    return true;
  };
  for (const way of [1, -1]) {
    const tiles: number[] = [];
    let ok = true;
    for (let j = 0; j <= treads && ok; j++) {
      const k = (((at - way * j) % count) + count) % count;
      const x = ring[2 * k];
      const y = ring[2 * k + 1];
      // the last one is the foot: open ground, needn't touch the wall
      ok = clear(x, y) && (j === treads || (againstWall(x, y) && keepsJoined(x, y, tiles)));
      tiles.push(y * map.w + x);
    }
    if (ok) return tiles.reverse();
  }
  return null;
}
