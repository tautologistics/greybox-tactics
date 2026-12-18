// SPDX-License-Identifier: Apache-2.0
// The raised quarter: one corner of a big city, whole blocks and the streets
// between them, stands a few metres higher behind a retaining wall. The
// streets that cross its edge ramp down over their last block, public stairs
// climb the wall beside the edge blocks, and its parks grow brush. Everything
// else (walking, sight, fire, roofs) reads the ground height and needs nothing
// of its own. Own random stream, so nothing else moves.

import { BRUSH, type GameMap, PUBLIC_STAIR, RAMP, STAIR_LANDING, ROAD_PERIOD, ROAD_WIDTH, inBounds, isRoad } from './map.ts';
import type { Merge } from './mapPlan.ts';
import { nextInt, seedRng, STREAM_SALTS } from './rng.ts';
import { STAIRS, TERRAIN } from '#theme/content/world.ts';
export { TERRAIN };

/** A ramp is one block long: the street between two crossings. */
const RAMP_TILES = ROAD_PERIOD - ROAD_WIDTH;

/**
 * Raise one corner quarter of a city at least TERRAIN.minSize across: picks a
 * corner (from the four, in an order drawn from its stream) whose blocks no
 * merged block or park straddles and that keeps clear of the spawn, preferring
 * one with park ground in it. Call after the lots, the clutter and the spawn
 * clearing, before the connectivity pass.
 */
export function raiseQuarter(map: GameMap, nx: number, ny: number, merges: Merge[]): void {
  const k = TERRAIN.blocks;
  if (map.w < TERRAIN.minSize || map.h < TERRAIN.minSize || nx < k + 2 || ny < k + 2) return;
  const rng = seedRng((map.seed ^ STREAM_SALTS.terrain) >>> 0);
  const first = nextInt(rng, 4);
  type Pick = { left: boolean; top: boolean; x0: number; y0: number; x1: number; y1: number; park: boolean };
  const picks: Pick[] = [];
  for (let n = 0; n < 4; n++) {
    const corner = (first + n) % 4;
    const left = (corner & 1) === 0;
    const top = (corner & 2) === 0;
    const i0 = left ? 0 : nx - k;
    const j0 = top ? 0 : ny - k;
    // no merged block or park across the edge
    const straddles = merges.some((mg) => {
      const inI = mg.i < i0 + k && mg.i + mg.bw > i0;
      const inJ = mg.j < j0 + k && mg.j + mg.bh > j0;
      const allI = mg.i >= i0 && mg.i + mg.bw <= i0 + k;
      const allJ = mg.j >= j0 && mg.j + mg.bh <= j0 + k;
      return inI && inJ && !(allI && allJ);
    });
    if (straddles) continue;
    // the boundary street stays low; the quarter starts at the pavement past it
    const x0 = left ? 0 : i0 * ROAD_PERIOD + ROAD_WIDTH;
    const x1 = left ? k * ROAD_PERIOD : map.w;
    const y0 = top ? 0 : j0 * ROAD_PERIOD + ROAD_WIDTH;
    const y1 = top ? k * ROAD_PERIOD : map.h;
    if (map.spawnX >= x0 - 3 && map.spawnX < x1 + 3 && map.spawnY >= y0 - 3 && map.spawnY < y1 + 3) continue;
    let park = false;
    if (map.park) for (let y = y0; y < y1 && !park; y++) for (let x = x0; x < x1; x++) if (map.park[y * map.w + x]) park = true;
    picks.push({ left, top, x0, y0, x1, y1, park });
  }
  const pick = picks.find((p) => p.park) ?? picks[0];
  if (!pick) return;
  const { left, top, x0, y0, x1, y1 } = pick;
  const tiles = map.w * map.h;
  const ground = new Uint16Array(tiles);
  const terrain = new Uint8Array(tiles);
  map.ground = ground;
  map.terrain = terrain;
  map.quarter = { x0, y0, x1, y1 };
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) ground[y * map.w + x] = TERRAIN.rise;

  // ramps: each street that crosses the edge slopes down over its last block,
  // the pavement and blocks either side standing at full height (the cut's walls)
  const edgeX = left ? x1 : x0; // first low column past the edge, or the first raised one
  const edgeY = top ? y1 : y0;
  const slope = (d: number): number => Math.floor((TERRAIN.rise * d) / (RAMP_TILES + 1));
  for (let y = y0; y < y1; y++) {
    if (y % ROAD_PERIOD >= ROAD_WIDTH) continue;
    for (let d = 1; d <= RAMP_TILES; d++) {
      const x = left ? edgeX - d : edgeX + d - 1;
      if (!inBounds(map, x, y) || !isRoad(x, y, map)) continue;
      ground[y * map.w + x] = slope(d);
      terrain[y * map.w + x] = RAMP;
    }
  }
  for (let x = x0; x < x1; x++) {
    if (x % ROAD_PERIOD >= ROAD_WIDTH) continue;
    for (let d = 1; d <= RAMP_TILES; d++) {
      const y = top ? edgeY - d : edgeY + d - 1;
      if (!inBounds(map, x, y) || !isRoad(x, y, map)) continue;
      ground[y * map.w + x] = slope(d);
      terrain[y * map.w + x] = RAMP;
    }
  }

  // public stairs: along the pavement at the top of the wall, beside each edge
  // block, the foot tread a step above the street below
  const treads = Math.ceil(TERRAIN.rise / STAIRS.rise) - 1;
  const layStair = (vert: boolean, across: number, low: number, b0: number): void => {
    // `across`: the pavement line on top; `low`: the street line below it;
    // b0: where the pavement beside this block starts along the wall
    const at = (along: number, line: number): number => (vert ? along * map.w + line : line * map.w + along);
    const span = RAMP_TILES;
    const start = b0 + ((span - treads) >> 1);
    const up = nextInt(rng, 2) === 0; // climbing towards higher `along`
    // the landing below the foot tread, cut down to the street: walkers come in
    // off the street beside it, turn, and climb straight up the treads
    const landing = up ? start - 1 : start + treads;
    for (let t = -2; t <= treads + 1; t++) {
      const along = start + t;
      const i = at(along, across);
      if (along < 1 || along >= (vert ? map.h : map.w) - 1 || map.blocked[i] || terrain[i]) return;
    }
    if (map.blocked[at(landing, low)] || terrain[at(landing, low)]) return;
    ground[at(landing, across)] = 0;
    terrain[at(landing, across)] = STAIR_LANDING;
    for (let t = 0; t < treads; t++) {
      const along = up ? start + t : start + treads - 1 - t;
      const i = at(along, across);
      ground[i] = STAIRS.rise * (t + 1);
      terrain[i] = PUBLIC_STAIR;
    }
  };
  const k0 = left ? 0 : nx - TERRAIN.blocks;
  const l0 = top ? 0 : ny - TERRAIN.blocks;
  for (let n = 0; n < TERRAIN.blocks; n++) {
    // the wall across x (the quarter's left or right side), beside block row l0 + n
    const by = (l0 + n) * ROAD_PERIOD + ROAD_WIDTH;
    if (by + RAMP_TILES <= y1 && by >= y0) layStair(true, left ? x1 - 1 : x0, left ? x1 : x0 - 1, by);
    // the wall across y, beside block column k0 + n; the corner block, with
    // both walls on its pavement, gets only the other one (two would shut off
    // the bit of pavement round the corner between them)
    const corner = left ? n === TERRAIN.blocks - 1 : n === 0;
    const bx = (k0 + n) * ROAD_PERIOD + ROAD_WIDTH;
    if (!corner && bx + RAMP_TILES <= x1 && bx >= x0) layStair(false, top ? y1 - 1 : y0, top ? y1 : y0 - 1, bx);
  }

  // brush on the park grass: small clumps, each with clear ground all round it
  // so no clump closes a path or walls in a patch of grass
  if (!map.park) return;
  const size = TERRAIN.brushSize;
  const clear = (x: number, y: number): boolean => {
    if (!inBounds(map, x, y)) return false;
    const i = y * map.w + x;
    return !map.blocked[i] && !terrain[i];
  };
  for (let y = y0 + 1; y < y1 - 1; y++) {
    for (let x = x0 + 1; x < x1 - 1; x++) {
      const i = y * map.w + x;
      if (!map.park[i] || map.blocked[i] || isRoad(x, y, map) || nextInt(rng, TERRAIN.brushEvery * size) !== 0) continue;
      const cw = 1 + nextInt(rng, size);
      const ch = 1 + nextInt(rng, size);
      let fits = true;
      for (let yy = y - 1; yy <= y + ch && fits; yy++)
        for (let xx = x - 1; xx <= x + cw && fits; xx++) {
          if (!clear(xx, yy)) fits = false;
          else if (yy >= y && yy < y + ch && xx >= x && xx < x + cw && !map.park[yy * map.w + xx]) fits = false;
        }
      if (!fits) continue;
      for (let yy = y; yy < y + ch; yy++)
        for (let xx = x; xx < x + cw; xx++) {
          const j = yy * map.w + xx;
          map.blocked[j] = 1;
          map.height[j] = TERRAIN.brushHeight;
          terrain[j] = BRUSH;
        }
    }
  }
}
