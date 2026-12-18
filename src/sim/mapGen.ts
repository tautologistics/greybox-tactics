// SPDX-License-Identifier: Apache-2.0
// Making a city from a seed: lays the street grid, plans districts and merged
// blocks, fills each block with lots, then adds roofs, footbridges and raised
// transit. The same seed always makes the same city, because every step draws
// from its own seeded random stream; adding a step never moves the others.

import { ARCOLOGY, CAR_HEIGHT, CIVIC_SQUARE, CONTAINER_YARD, type GameMap, LOW_MAX, NIGHT_MARKET, ROAD_PERIOD, ROAD_WIDTH, fillLevels, inBounds, isBlocked, steps, tileIndex } from './map.ts';
import { arcology, buildPark, buildPlaza, clearArea, clutter, containerYard, fillArea, marketLane, splitLot } from './mapLots.ts';
import { planDistricts, planLanes, planMerges, planSpecials } from './mapPlan.ts';
import { addWalkways } from './mapRaised.ts';
import { layEscapes } from './mapEscapes.ts';
import { addRoofBridges, markRoofs } from './mapRoofs.ts';
import { raiseQuarter } from './mapTerrain.ts';
import { nextInt, seedRng, STREAM_SALTS } from './rng.ts';
import { CITY_HEIGHTS } from '#theme/content/world.ts';

/** Make every walkable tile reachable from spawn on foot (no step up or down
 *  bigger than STAIRS.step, so a retaining wall is no way through); unreachable
 *  pockets become rubble. */
export function enforceConnectivity(map: GameMap): void {
  const seen = new Uint8Array(map.w * map.h);
  const queue = new Int32Array(map.w * map.h);
  let head = 0;
  let tail = 0;
  const start = tileIndex(map, map.spawnX, map.spawnY);
  seen[start] = 1;
  queue[tail++] = start;
  while (head < tail) {
    const tile = queue[head++];
    const cx = tile % map.w;
    const cy = (tile - cx) / map.w;
    const nb = [cx + 1, cy, cx - 1, cy, cx, cy + 1, cx, cy - 1];
    for (let dir = 0; dir < 8; dir += 2) {
      const nx = nb[dir];
      const ny = nb[dir + 1];
      if (isBlocked(map, nx, ny)) continue;
      const next = ny * map.w + nx;
      if (seen[next] || !steps(map, 0, tile, next)) continue;
      seen[next] = 1;
      queue[tail++] = next;
    }
  }
  for (let i = 0; i < map.w * map.h; i++) {
    if (!map.blocked[i] && !seen[i]) {
      map.blocked[i] = 1;
      map.height[i] = CITY_HEIGHTS.rubble;
    }
  }
}

/** Extras for a map. rail: always lay one raised railway, with a station on
 *  every block it passes and no expressway, even on a map too small for one
 *  (the testing ground). */
export interface MapExtras {
  rail?: boolean;
}

export function generateMap(seed: number, w = 128, h = 128, extras: MapExtras = {}): GameMap {
  const map: GameMap = {
    w,
    h,
    seed,
    blocked: new Uint8Array(w * h),
    height: new Uint8Array(w * h),
    spawnX: 0,
    spawnY: 0,
  };
  const rng = seedRng((seed ^ STREAM_SALTS.lots) >>> 0);

  // the road intersection nearest the centre (spawn, and the plaza block)
  const mid = ROAD_PERIOD * Math.floor((w >> 1) / ROAD_PERIOD);
  const midY = ROAD_PERIOD * Math.floor((h >> 1) / ROAD_PERIOD);
  // some blocks join up into long blocks and parks, closing the streets between
  const nx = Math.ceil(w / ROAD_PERIOD);
  const ny = Math.ceil(h / ROAD_PERIOD);
  const si = mid / ROAD_PERIOD;
  const sj = midY / ROAD_PERIOD;
  const dk = planDistricts(seed, nx, ny, si, sj);
  map.districts = dk;
  map.landmarks = [];
  const merges = planMerges(seed, nx, ny, si, sj, dk);
  const merged = new Uint8Array(nx * ny);
  map.closed = new Uint8Array(w * h);
  map.park = new Uint8Array(w * h);
  for (const mg of merges) {
    for (let j = mg.j; j < mg.j + mg.bh; j++) for (let i = mg.i; i < mg.i + mg.bw; i++) merged[j * nx + i] = 1;
    const period = ROAD_PERIOD;
    const mark = (x0: number, y0: number, x1: number, y1: number): void => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (inBounds(map, x, y)) map.closed![y * w + x] = 1;
    };
    if (mg.bw === 2) mark((mg.i + 1) * period, mg.j * period + ROAD_WIDTH, (mg.i + 1) * period + ROAD_WIDTH, (mg.j + mg.bh) * period);
    if (mg.bh === 2) mark(mg.i * period + ROAD_WIDTH, (mg.j + 1) * period, (mg.i + mg.bw) * period, (mg.j + 1) * period + ROAD_WIDTH);
  }
  const lanes = planLanes(map, seed, nx, ny, si, sj, merged);
  const special = planSpecials(seed, nx, ny, si, sj, dk, merged, merges);
  // blocks between roads
  let plazaPlaced = false;
  for (let by = 0; by < h; by += ROAD_PERIOD) {
    for (let bx = 0; bx < w; bx += ROAD_PERIOD) {
      if (merged[(by / ROAD_PERIOD) * nx + bx / ROAD_PERIOD]) continue;
      const x0 = bx + ROAD_WIDTH + 1; // +1 sidewalk
      const y0 = by + ROAD_WIDTH + 1;
      const x1 = Math.min(bx + ROAD_PERIOD - 1, w - 2); // -1 sidewalk
      const y1 = Math.min(by + ROAD_PERIOD - 1, h - 2);
      const bw = x1 - x0;
      const bh = y1 - y0;
      if (bw < 6 || bh < 6) continue;
      const block = (by / ROAD_PERIOD) * nx + bx / ROAD_PERIOD;
      const centre = bx === mid && by === midY;
      if (block === special.arcology) {
        arcology(map, rng, x0, y0, bw, bh);
        map.landmarks.push({ kind: ARCOLOGY, x: x0, y: y0, w: bw, h: bh });
      } else if (block === special.yard) {
        containerYard(map, rng, x0, y0, bw, bh);
        map.landmarks.push({ kind: CONTAINER_YARD, x: x0, y: y0, w: bw, h: bh });
      } else if (!plazaPlaced && (centre || nextInt(rng, 9) === 0)) {
        buildPlaza(map, rng, x0, y0, bw, bh);
        plazaPlaced = true;
        map.landmarks.push({ kind: CIVIC_SQUARE, x: x0, y: y0, w: bw, h: bh });
      } else {
        splitLot(map, rng, x0, y0, bw, bh, 0, dk[block]);
      }
    }
  }

  // the merged lots: one long block split into buildings, or a park
  for (let index = 0; index < merges.length; index++) {
    const mg = merges[index];
    const x0 = mg.i * ROAD_PERIOD + ROAD_WIDTH + 1;
    const y0 = mg.j * ROAD_PERIOD + ROAD_WIDTH + 1;
    const x1 = Math.min((mg.i + mg.bw) * ROAD_PERIOD - 1, w - 2);
    const y1 = Math.min((mg.j + mg.bh) * ROAD_PERIOD - 1, h - 2);
    if (mg.park) buildPark(map, rng, x0, y0, x1 - x0, y1 - y0);
    else if (index === special.yardMerge) {
      containerYard(map, rng, x0, y0, x1 - x0, y1 - y0);
      map.landmarks.push({ kind: CONTAINER_YARD, x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    } else splitLot(map, rng, x0, y0, x1 - x0, y1 - y0, 0, dk[mg.j * nx + mg.i]);
  }
  for (let index = 0; index < lanes.length; index++) {
    const lane = lanes[index];
    marketLane(map, rng, lane.vert, lane.x, lane.y, lane.len);
    if (index === 0) map.landmarks.push({ kind: NIGHT_MARKET, x: lane.x, y: lane.y, w: lane.vert ? ROAD_WIDTH : lane.len, h: lane.vert ? lane.len : ROAD_WIDTH });
  }

  clutter(map, rng);

  // outer wall
  fillArea(map, 0, 0, w, 1, CITY_HEIGHTS.wall);
  fillArea(map, 0, h - 1, w, 1, CITY_HEIGHTS.wall);
  fillArea(map, 0, 0, 1, h, CITY_HEIGHTS.wall);
  fillArea(map, w - 1, 0, 1, h, CITY_HEIGHTS.wall);

  // spawn at the intersection nearest the centre, kept clear
  map.spawnX = mid + (ROAD_WIDTH >> 1);
  map.spawnY = midY + (ROAD_WIDTH >> 1);
  clearArea(map, map.spawnX - 2, map.spawnY - 2, 5, 5);
  // one corner a few metres up, with ramps, stairs and brush
  raiseQuarter(map, nx, ny, merges);

  enforceConnectivity(map);
  // keep only cars that came through whole (the spawn clearing and the wall can cut one)
  const all = map.cars ?? [];
  const kept: number[] = [];
  for (let i = 0; i < all.length; i += 4) {
    let whole = true;
    for (let y = all[i + 1]; y < all[i + 1] + all[i + 3] && whole; y++)
      for (let x = all[i]; x < all[i] + all[i + 2] && whole; x++)
        if (!map.blocked[y * w + x] || map.height[y * w + x] !== CAR_HEIGHT) whole = false;
    if (whole) kept.push(all[i], all[i + 1], all[i + 2], all[i + 3]);
  }
  map.cars = kept;
  markLow(map);
  markRoofs(map);
  addWalkways(map, nx * ny, !!extras.rail);
  fillLevels(map);
  addRoofBridges(map, nx * ny);
  layEscapes(map);
  return map;
}

export function markLow(map: GameMap): void {
  map.low = new Uint8Array(map.w * map.h);
  for (let i = 0; i < map.w * map.h; i++) if (map.blocked[i] && map.height[i] <= LOW_MAX && map.height[i] > CITY_HEIGHTS.lowFrom) map.low[i] = 1;
}
