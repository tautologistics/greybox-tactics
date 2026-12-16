// SPDX-License-Identifier: Apache-2.0
// City planning on the block grid, before any tile is laid: which district each
// block belongs to, which neighbouring blocks merge into one big lot or a park,
// where market lanes run, and which blocks get a landmark.

import { DOWNTOWN, type GameMap, HOUSING, INDUSTRIAL, MARKET, ROAD_PERIOD, ROAD_WIDTH, inBounds } from './map.ts';
import { nextInt, seedRng } from './rng.ts';

/** Merged blocks per 100 blocks, and one 2x2 park per this many blocks (at least one on a city of 16+). */
export const MERGE_PCT = 12;

export const PARK_EVERY = 30;

/** Blocks per district seed (more seeds on bigger cities), and the most seeds. */
export const DISTRICT_BLOCKS = 7;

export const DISTRICT_MAX = 8;

/**
 * Give every block a district: Downtown around the centre crossing, then
 * Industrial, Market and Housing seeds scattered over the city; each block
 * takes the nearest seed, give or take a little, so the edges come out ragged.
 * Own random stream.
 */
export function planDistricts(seed: number, nx: number, ny: number, si: number, sj: number): Uint8Array {
  const rng = seedRng((seed ^ 0x0d15_7c75) >>> 0);
  const blocks = nx * ny;
  const seeds = Math.max(2, Math.min(DISTRICT_MAX, Math.round(blocks / DISTRICT_BLOCKS)));
  const order = [INDUSTRIAL, MARKET, HOUSING, HOUSING, INDUSTRIAL, MARKET, HOUSING];
  const sx = [Math.min(nx - 1, si)];
  const sy = [Math.min(ny - 1, sj)];
  const kind = [DOWNTOWN];
  for (let seedIndex = 1; seedIndex < seeds; seedIndex++) {
    // away from downtown's middle, so it keeps a core
    let i = 0;
    let j = 0;
    for (let attempt = 0; attempt < 20; attempt++) {
      i = nextInt(rng, nx);
      j = nextInt(rng, ny);
      if (Math.abs(i - sx[0]) + Math.abs(j - sy[0]) >= 2) break;
    }
    sx.push(i);
    sy.push(j);
    kind.push(order[(seedIndex - 1) % order.length]);
  }
  const out = new Uint8Array(blocks);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      let best = 0;
      let bestD = 1 << 30;
      for (let seedIndex = 0; seedIndex < seeds; seedIndex++) {
        // downtown stays compact: it counts as a little further off
        const score = ((i - sx[seedIndex]) * (i - sx[seedIndex]) + (j - sy[seedIndex]) * (j - sy[seedIndex])) * 4 + nextInt(rng, 4) + (seedIndex === 0 ? 3 : 0);
        if (score < bestD) {
          bestD = score;
          best = seedIndex;
        }
      }
      out[j * nx + i] = kind[best];
    }
  return out;
}

/**
 * Pick which blocks join up: pairs side by side become one long block, and a
 * square of four becomes a park, closing the streets between them. Block
 * (i, j) is the one whose corner crossing is (i * ROAD_PERIOD, j * ROAD_PERIOD).
 * Returns the cell of each block: -1 its own, else a merge id; and the merges.
 * Uses its own random stream. The spawn crossing's four blocks stay apart.
 */
export interface Merge {
  i: number;
  j: number;
  /** Blocks across and down (2x1, 1x2 or 2x2). */
  bw: number;
  bh: number;
  park: boolean;
}

export function planMerges(seed: number, nx: number, ny: number, si: number, sj: number, dk: Uint8Array): Merge[] {
  const rng = seedRng((seed ^ 0x3e9e_b10c) >>> 0);
  const used = new Uint8Array(nx * ny);
  // the spawn crossing's blocks and the edge blocks (the city wall cuts them) stay as they are
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      if ((i === si || i === si - 1) && (j === sj || j === sj - 1)) used[j * nx + i] = 1;
      if (i === nx - 1 || j === ny - 1) used[j * nx + i] = 1;
    }
  const out: Merge[] = [];
  const free = (i: number, j: number, bw: number, bh: number): boolean => {
    for (let y = j; y < j + bh; y++) for (let x = i; x < i + bw; x++) if (x >= nx || y >= ny || used[y * nx + x]) return false;
    return true;
  };
  const take = (mg: Merge): void => {
    // a merge's neighbours stay plain, so two never touch and no street is lost twice over
    for (let y = mg.j - 1; y <= mg.j + mg.bh; y++)
      for (let x = mg.i - 1; x <= mg.i + mg.bw; x++) if (x >= 0 && y >= 0 && x < nx && y < ny) used[y * nx + x] = 1;
    out.push(mg);
  };
  const blocks = nx * ny;
  const parks = blocks >= 16 ? Math.max(1, Math.floor(blocks / PARK_EVERY)) : 0;
  for (let placed = 0, tries = 0; placed < parks && tries < 400; tries++) {
    const i = nextInt(rng, nx);
    const j = nextInt(rng, ny);
    if (!free(i, j, 2, 2)) continue;
    // parks mostly among the housing blocks
    if (dk[j * nx + i] !== HOUSING && nextInt(rng, 3) !== 0) continue;
    take({ i, j, bw: 2, bh: 2, park: true });
    placed++;
  }
  const pairs = Math.max(blocks >= 9 ? 1 : 0, Math.floor((blocks * MERGE_PCT) / 100));
  for (let placed = 0, tries = 0; placed < pairs && tries < 800; tries++) {
    const i = nextInt(rng, nx);
    const j = nextInt(rng, ny);
    const across = nextInt(rng, 2) === 0;
    const bw = across ? 2 : 1;
    const bh = across ? 1 : 2;
    if (!free(i, j, bw, bh)) continue;
    // long blocks mostly in industry (big sheds and yards), seldom among market stalls
    const district = dk[j * nx + i];
    if (district === MARKET ? nextInt(rng, 4) !== 0 : district !== INDUSTRIAL && nextInt(rng, 2) === 0) continue;
    take({ i, j, bw, bh, park: false });
    placed++;
  }
  return out;
}

/** Smallest city (blocks) to get an arcology and a container yard. */
export const LANDMARK_BLOCKS = 25;

/** Market blocks per lane closed to traffic (at least one where two market blocks meet). */
export const MARKET_LANE_BLOCKS = 4;

export interface Lane {
  vert: boolean;
  x: number;
  y: number;
  len: number;
}

/**
 * Pick street stretches between two market blocks to close to traffic (marking
 * them in m.closed) as market lanes. A crossing keeps at least two open
 * streets, the spawn crossing all of its own, and no edge street is taken.
 * Own random stream.
 */
export function planLanes(map: GameMap, seed: number, nx: number, ny: number, si: number, sj: number, merged: Uint8Array): Lane[] {
  const rng = seedRng((seed ^ 0x1a9e_5a11) >>> 0);
  const period = ROAD_PERIOD;
  const dk = map.districts!;
  let columns = 0;
  while (columns * period + ROAD_WIDTH <= map.w - 1) columns++;
  let rows = 0;
  while (rows * period + ROAD_WIDTH <= map.h - 1) rows++;
  const open = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < map.w && y < map.h && !map.closed![y * map.w + x];
  // the street from crossing (col, row) to the next one right (or down) is open
  const linkOpen = (col: number, row: number, vert: boolean): boolean => {
    const k2 = vert ? col : col + 1;
    const l2 = vert ? row + 1 : row;
    if (col < 0 || row < 0 || k2 >= columns || l2 >= rows) return false;
    const half = (period + ROAD_WIDTH) >> 1;
    return vert ? open(col * period + 2, row * period + half) : open(col * period + half, row * period + 2);
  };
  const degree = (col: number, row: number): number =>
    (linkOpen(col, row, true) ? 1 : 0) + (linkOpen(col, row - 1, true) ? 1 : 0) + (linkOpen(col, row, false) ? 1 : 0) + (linkOpen(col - 1, row, false) ? 1 : 0);
  const market = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < nx && j < ny && dk[j * nx + i] === MARKET && !merged[j * nx + i];
  let blocks = 0;
  for (let block = 0; block < nx * ny; block++) if (dk[block] === MARKET) blocks++;
  // candidates: the vertical street at column col, between blocks col-1 and col, from crossing row to row+1, and across likewise
  const cands: [boolean, number, number][] = [];
  for (let row = 0; row < rows; row++)
    for (let col = 1; col < columns; col++) {
      if (row + 1 < rows && market(col - 1, row) && market(col, row)) cands.push([true, col, row]);
      if (col + 1 < columns && row >= 1 && market(col, row - 1) && market(col, row)) cands.push([false, col, row]);
    }
  const want = blocks >= 2 ? Math.max(1, Math.floor(blocks / MARKET_LANE_BLOCKS)) : 0;
  const out: Lane[] = [];
  while (out.length < want && cands.length) {
    const [vert, k, l] = cands.splice(nextInt(rng, cands.length), 1)[0];
    const k2 = vert ? k : k + 1;
    const l2 = vert ? l + 1 : l;
    // not the edge, not the spawn crossing, and both ends keep two other ways out
    if (vert ? k >= columns - 1 : l >= rows - 1) continue;
    if ((k === si && l === sj) || (k2 === si && l2 === sj)) continue;
    if (!linkOpen(k, l, vert) || degree(k, l) < 3 || degree(k2, l2) < 3) continue;
    const x = vert ? k * period : k * period + ROAD_WIDTH;
    const y = vert ? l * period + ROAD_WIDTH : l * period;
    const len = period - ROAD_WIDTH;
    for (let yy = y; yy < y + (vert ? len : ROAD_WIDTH); yy++) for (let xx = x; xx < x + (vert ? ROAD_WIDTH : len); xx++) if (inBounds(map, xx, yy)) map.closed![yy * map.w + xx] = 1;
    out.push({ vert, x, y, len });
  }
  return out;
}

/**
 * Where the arcology and the container yard go: the arcology on a downtown
 * block next to the centre (not the plaza's), the yard on an industrial long
 * block if there is one, else an industrial block. -1 = none. Own random stream.
 */
export function planSpecials(seed: number, nx: number, ny: number, si: number, sj: number, dk: Uint8Array, merged: Uint8Array, merges: Merge[]): { arcology: number; yard: number; yardMerge: number } {
  const out = { arcology: -1, yard: -1, yardMerge: -1 };
  if (nx * ny < LANDMARK_BLOCKS) return out;
  const rng = seedRng((seed ^ 0x7a2c_0b1d) >>> 0);
  const inner = (i: number, j: number): boolean => i >= 1 && j >= 1 && i < nx - 1 && j < ny - 1;
  let best = 1 << 30;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const block = j * nx + i;
      if (!inner(i, j) || merged[block] || dk[block] !== DOWNTOWN || (i === si && j === sj)) continue;
      const score = (i - si) * (i - si) + (j - sj) * (j - sj) + nextInt(rng, 2);
      if (score < best) {
        best = score;
        out.arcology = block;
      }
    }
  const longs: number[] = [];
  for (let index = 0; index < merges.length; index++) if (!merges[index].park && dk[merges[index].j * nx + merges[index].i] === INDUSTRIAL) longs.push(index);
  if (longs.length) out.yardMerge = longs[nextInt(rng, longs.length)];
  else {
    const singles: number[] = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (inner(i, j) && !merged[j * nx + i] && dk[j * nx + i] === INDUSTRIAL && !(i === si && j === sj)) singles.push(j * nx + i);
    if (singles.length) out.yard = singles[nextInt(rng, singles.length)];
  }
  return out;
}
