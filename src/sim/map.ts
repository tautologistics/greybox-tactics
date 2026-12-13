// Graybox city map: a tile grid (1 tile = 1 m = 1000 mm) with blocked tiles and
// per-tile heights (decimetres; sight and fire use them across levels). Generated deterministically from
// a seed: a street grid, city blocks split into buildings with alleys, some
// hollow buildings with a door, a plaza, and street clutter.

import { dist } from './math.ts';
import { nextInt, seedRng, type RngState } from './rng.ts';

export const TILE = 1000;

export interface GameMap {
  w: number;
  h: number;
  seed: number;
  /** 1 = blocked. Index = y * w + x. */
  blocked: Uint8Array;
  /** Height in decimetres for blocked tiles. */
  height: Uint8Array;
  /** 1 = a low obstacle (crate, car, low wall): blocks walking but not sight or
   *  fire, and gives half cover. Missing = no low obstacles. */
  low?: Uint8Array;
  /** Spawn tile (a street intersection). */
  spawnX: number;
  spawnY: number;
  /** Walkable roofs: roof id (1-based) on each tile of a building whose roof can
   *  be reached. 0 = none. Missing = a city without roof access. */
  roof?: Uint16Array;
  /** Stair landings: a ground tile beside a building, walkable on the ground and
   *  on that roof (its id). 0 = not a landing. */
  stair?: Uint16Array;
  /** Per roof id - 1: height in decimetres and its landing tiles. */
  roofs?: RoofInfo[];
  /** Parked cars from generation: x, y, w, h in tiles, four numbers each. */
  cars?: number[];
  /** 1 = a stretch of the street grid taken into a merged block or a park: no
   *  longer road (no traffic, no lanes). Missing = every grid street is open. */
  closed?: Uint8Array;
  /** 1 = park ground (grass and paths), for drawing. */
  park?: Uint8Array;
  /** 1 = a raised walkway (its layer id in `roof`) passes over this open tile:
   *  walkable underneath on the ground and on top on the walkway. */
  deck?: Uint8Array;
  /** A raised railway along one street (see addWalkways). */
  rail?: Transit;
  /** A raised expressway along one street the other way. */
  skyway?: Transit;
}

/** A raised line along a whole street: vert = runs north-south; c = the
 *  street's first road column (or row); h = deck height in decimetres;
 *  stations: platform stretches along it, first and last tile (rail only),
 *  on the east (or south) side or the other. */
export interface Transit {
  vert: boolean;
  c: number;
  h: number;
  /** b0, b1: first and last tile along the street; east: which side; roof: its layer
   *  id; door: the platform tile at the middle, beside the track. */
  stations: { b0: number; b1: number; east: boolean; roof: number; door: number }[];
}

/** Height of a car in decimetres (a low obstacle: half cover, shot over). */
export const CAR_HEIGHT = 15;

export interface RoofInfo {
  height: number;
  landings: number[];
  /** A raised walkway or footbridge, not a building's roof. */
  walk?: boolean;
  /** A railway station's platform (also a walkway). */
  station?: boolean;
}

export function idx(m: GameMap, x: number, y: number): number {
  return y * m.w + x;
}

export function inBounds(m: GameMap, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < m.w && y < m.h;
}

/**
 * Blocked for a unit on `layer`: 0 = the ground, otherwise a roof id (walkable
 * on that roof's tiles and its stair landings).
 */
export function isBlocked(m: GameMap, x: number, y: number, layer = 0): boolean {
  if (!inBounds(m, x, y)) return true;
  const i = y * m.w + x;
  if (layer === 0) return m.blocked[i] === 1;
  return !m.roof || (m.roof[i] !== layer && m.stair![i] !== layer);
}

/** The layer a goal point is on: the roof id if it's on a walkable roof or a
 *  raised walkway (a point under a walkway counts as on it), else the ground. */
export function layerAt(m: GameMap, x: number, y: number): number {
  const tx = Math.floor(x / TILE);
  const ty = Math.floor(y / TILE);
  if (!m.roof || !inBounds(m, tx, ty)) return 0;
  const i = ty * m.w + tx;
  return m.blocked[i] || (m.deck && m.deck[i]) ? m.roof[i] : 0;
}

/** Height in decimetres of the floor a unit on `layer` stands on (0 = ground). */
export function layerHeight(m: GameMap, layer: number): number {
  return layer && m.roofs ? m.roofs[layer - 1].height : 0;
}

export function tileOf(mm: number): number {
  return Math.floor(mm / TILE);
}

export function tileCenter(t: number): number {
  return t * TILE + TILE / 2;
}

function fill(m: GameMap, x0: number, y0: number, w: number, h: number, hgt: number): void {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (!inBounds(m, x, y)) continue;
      m.blocked[y * m.w + x] = 1;
      m.height[y * m.w + x] = hgt;
    }
  }
}

function clear(m: GameMap, x0: number, y0: number, w: number, h: number): void {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (!inBounds(m, x, y)) continue;
      m.blocked[y * m.w + x] = 0;
      m.height[y * m.w + x] = 0;
    }
  }
}

export const ROAD_PERIOD = 26;
export const ROAD_WIDTH = 6;

/** A street tile. Pass the map to leave out streets closed by merged blocks and parks. */
export function isRoad(x: number, y: number, m?: GameMap): boolean {
  if (!(x % ROAD_PERIOD < ROAD_WIDTH || y % ROAD_PERIOD < ROAD_WIDTH)) return false;
  if (m && m.closed && x >= 0 && y >= 0 && x < m.w && y < m.h && m.closed[y * m.w + x]) return false;
  return true;
}

/** Merged blocks per 100 blocks, and one 2x2 park per this many blocks (at least one on a city of 16+). */
export const MERGE_PCT = 12;
export const PARK_EVERY = 30;

/**
 * Pick which blocks join up: pairs side by side become one long block, and a
 * square of four becomes a park, closing the streets between them. Block
 * (i, j) is the one whose corner crossing is (i * ROAD_PERIOD, j * ROAD_PERIOD).
 * Returns the cell of each block: -1 its own, else a merge id; and the merges.
 * Uses its own random stream. The spawn crossing's four blocks stay apart.
 */
interface Merge {
  i: number;
  j: number;
  /** Blocks across and down (2x1, 1x2 or 2x2). */
  bw: number;
  bh: number;
  park: boolean;
}
function planMerges(seed: number, nx: number, ny: number, si: number, sj: number): Merge[] {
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
  for (let n = 0, tries = 0; n < parks && tries < 200; tries++) {
    const i = nextInt(rng, nx);
    const j = nextInt(rng, ny);
    if (!free(i, j, 2, 2)) continue;
    take({ i, j, bw: 2, bh: 2, park: true });
    n++;
  }
  const pairs = Math.max(blocks >= 9 ? 1 : 0, Math.floor((blocks * MERGE_PCT) / 100));
  for (let n = 0, tries = 0; n < pairs && tries < 400; tries++) {
    const i = nextInt(rng, nx);
    const j = nextInt(rng, ny);
    const across = nextInt(rng, 2) === 0;
    const bw = across ? 2 : 1;
    const bh = across ? 1 : 2;
    if (!free(i, j, bw, bh)) continue;
    take({ i, j, bw, bh, park: false });
    n++;
  }
  return out;
}

/** A park: lawns, scattered trees, hedges, a pond, benches, and paths kept open across it. */
function park(m: GameMap, rng: RngState, x: number, y: number, w: number, h: number): void {
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (inBounds(m, xx, yy)) m.park![yy * m.w + xx] = 1;
  // two paths through the middle (kept clear), so nothing below may sit on them
  const px = x + (w >> 1) - 1;
  const py = y + (h >> 1) - 1;
  const onPath = (tx: number, ty: number): boolean => (tx >= px - 1 && tx <= px + 2) || (ty >= py - 1 && ty <= py + 2);
  // a pond in one quarter
  const qx = nextInt(rng, 2) ? x + 3 : px + 5;
  const qy = nextInt(rng, 2) ? y + 3 : py + 5;
  const pw = 5 + nextInt(rng, 5);
  const ph = 4 + nextInt(rng, 4);
  for (let yy = qy; yy < qy + ph; yy++)
    for (let xx = qx; xx < qx + pw; xx++) {
      // round the corners off
      const cx = Math.min(xx - qx, qx + pw - 1 - xx);
      const cy = Math.min(yy - qy, qy + ph - 1 - yy);
      if (cx + cy < 1 || onPath(xx, yy) || xx >= x + w - 1 || yy >= y + h - 1) continue;
      fill(m, xx, yy, 1, 1, 7);
    }
  // trees: tall, block sight, cover
  const trees = Math.floor((w * h) / 45);
  for (let i = 0; i < trees; i++) {
    const tx = x + 1 + nextInt(rng, w - 2);
    const ty = y + 1 + nextInt(rng, h - 2);
    if (onPath(tx, ty) || m.blocked[ty * m.w + tx]) continue;
    fill(m, tx, ty, 1, 1, 45 + nextInt(rng, 30));
  }
  // low hedges and benches: half cover
  const hedges = 3 + nextInt(rng, 3);
  for (let i = 0; i < hedges; i++) {
    const horiz = nextInt(rng, 2) === 0;
    const len = 3 + nextInt(rng, 5);
    const hx = x + 2 + nextInt(rng, Math.max(1, w - 4 - (horiz ? len : 0)));
    const hy = y + 2 + nextInt(rng, Math.max(1, h - 4 - (horiz ? 0 : len)));
    for (let k = 0; k < len; k++) {
      const tx = hx + (horiz ? k : 0);
      const ty = hy + (horiz ? 0 : k);
      if (!onPath(tx, ty) && !m.blocked[ty * m.w + tx]) fill(m, tx, ty, 1, 1, 10);
    }
  }
}

function building(m: GameMap, rng: RngState, x: number, y: number, w: number, h: number): void {
  const hgt = 30 + nextInt(rng, 170); // 3 m .. 20 m
  fill(m, x, y, w, h, hgt);
  // Some larger buildings are hollow with one door: interiors to path through.
  if (w >= 9 && h >= 9 && nextInt(rng, 3) === 0) {
    clear(m, x + 1, y + 1, w - 2, h - 2);
    // a pillar or two inside
    if (w >= 11 && h >= 11) fill(m, x + (w >> 1), y + (h >> 1), 1, 1, hgt);
    const side = nextInt(rng, 4);
    if (side === 0) clear(m, x + (w >> 1) - 1, y, 2, 1);
    else if (side === 1) clear(m, x + (w >> 1) - 1, y + h - 1, 2, 1);
    else if (side === 2) clear(m, x, y + (h >> 1) - 1, 1, 2);
    else clear(m, x + w - 1, y + (h >> 1) - 1, 1, 2);
  }
}

function splitLot(m: GameMap, rng: RngState, x: number, y: number, w: number, h: number, depth: number): void {
  const canSplitW = w >= 10;
  const canSplitH = h >= 10;
  if (depth >= 3 || (!canSplitW && !canSplitH) || (depth >= 2 && nextInt(rng, 2) === 0)) {
    building(m, rng, x, y, w, h);
    return;
  }
  const alley = nextInt(rng, 3) === 0 ? 0 : 2;
  if ((canSplitW && w >= h) || !canSplitH) {
    const cut = 4 + nextInt(rng, w - 8 - alley + 1);
    splitLot(m, rng, x, y, cut, h, depth + 1);
    splitLot(m, rng, x + cut + alley, y, w - cut - alley, h, depth + 1);
  } else {
    const cut = 4 + nextInt(rng, h - 8 - alley + 1);
    splitLot(m, rng, x, y, w, cut, depth + 1);
    splitLot(m, rng, x, y + cut + alley, w, h - cut - alley, depth + 1);
  }
}

function plaza(m: GameMap, rng: RngState, x: number, y: number, w: number, h: number): void {
  // pillars on a loose grid and a couple of low walls
  for (let py = y + 3; py < y + h - 2; py += 5) {
    for (let px = x + 3; px < x + w - 2; px += 5) {
      if (nextInt(rng, 3) !== 0) fill(m, px, py, 1, 1, 40);
    }
  }
  const walls = 2 + nextInt(rng, 2);
  for (let i = 0; i < walls; i++) {
    const horiz = nextInt(rng, 2) === 0;
    const len = 4 + nextInt(rng, 5);
    const wx = x + 1 + nextInt(rng, Math.max(1, w - (horiz ? len : 1) - 2));
    const wy = y + 1 + nextInt(rng, Math.max(1, h - (horiz ? 1 : len) - 2));
    fill(m, wx, wy, horiz ? len : 1, horiz ? 1 : len, 10);
  }
}

function clutter(m: GameMap, rng: RngState): void {
  // crates and parked cars go against the curb (the first two tiles of a road),
  // clear of the lanes and the crossings, so traffic can drive past them
  const count = Math.floor((m.w * m.h) / 220);
  const cars: number[] = [];
  for (let i = 0; i < count; i++) {
    const x = 1 + nextInt(rng, m.w - 2);
    const y = 1 + nextInt(rng, m.h - 2);
    if (!isRoad(x, y, m)) continue;
    const kind = nextInt(rng, 4);
    const px = x % ROAD_PERIOD;
    const py = y % ROAD_PERIOD;
    const onV = px < ROAD_WIDTH;
    const onH = py < ROAD_WIDTH;
    if (onV && onH) continue; // a crossing
    const cx = onV ? x - px + (kind === 0 ? px & 1 : 0) : x;
    const cy = onV ? y : y - py + (kind === 0 ? py & 1 : 0);
    const w = kind === 0 ? 1 : onV ? 2 : 4;
    const h = kind === 0 ? 1 : onV ? 4 : 2;
    let ok = true;
    for (let yy = cy; yy < cy + h && ok; yy++)
      for (let xx = cx; xx < cx + w && ok; xx++) {
        if (!inBounds(m, xx, yy) || xx < 1 || yy < 1 || !isRoad(xx, yy, m) || m.blocked[yy * m.w + xx]) ok = false;
        else if ((onV && yy % ROAD_PERIOD < ROAD_WIDTH) || (!onV && xx % ROAD_PERIOD < ROAD_WIDTH)) ok = false;
      }
    if (!ok) continue;
    fill(m, cx, cy, w, h, kind === 0 ? 10 : CAR_HEIGHT);
    if (kind !== 0) cars.push(cx, cy, w, h);
  }
  m.cars = cars;
  // sidewalk furniture against building walls (planters, bins, barriers): low
  // cover along the streets, never in front of an alley or a door
  const n = Math.floor((m.w * m.h) / 140);
  for (let i = 0; i < n; i++) {
    const x = 1 + nextInt(rng, m.w - 2);
    const y = 1 + nextInt(rng, m.h - 2);
    if (isRoad(x, y, m) || isBlocked(m, x, y)) continue;
    const px = x % ROAD_PERIOD;
    const py = y % ROAD_PERIOD;
    // which side the road is on; the building wall must be on the other side
    let wx = 0;
    let wy = 0;
    if (px === ROAD_WIDTH) wx = 1;
    else if (px === ROAD_PERIOD - 1) wx = -1;
    else if (py === ROAD_WIDTH) wy = 1;
    else if (py === ROAD_PERIOD - 1) wy = -1;
    else continue;
    const len = 1 + nextInt(rng, 2);
    let ok = true;
    for (let k = 0; k < len && ok; k++) {
      const tx = x + (wy !== 0 ? k : 0);
      const ty = y + (wx !== 0 ? k : 0);
      if (isBlocked(m, tx, ty) || !isBlocked(m, tx + wx, ty + wy)) ok = false;
    }
    if (ok) fill(m, x, y, wy !== 0 ? len : 1, wx !== 0 ? len : 1, 9);
  }
}

/** Make every walkable tile reachable from spawn; unreachable pockets become rubble. */
function enforceConnectivity(m: GameMap): void {
  const seen = new Uint8Array(m.w * m.h);
  const queue = new Int32Array(m.w * m.h);
  let head = 0;
  let tail = 0;
  const s = idx(m, m.spawnX, m.spawnY);
  seen[s] = 1;
  queue[tail++] = s;
  while (head < tail) {
    const c = queue[head++];
    const cx = c % m.w;
    const cy = (c - cx) / m.w;
    const nb = [cx + 1, cy, cx - 1, cy, cx, cy + 1, cx, cy - 1];
    for (let k = 0; k < 8; k += 2) {
      const nx = nb[k];
      const ny = nb[k + 1];
      if (isBlocked(m, nx, ny)) continue;
      const n = ny * m.w + nx;
      if (seen[n]) continue;
      seen[n] = 1;
      queue[tail++] = n;
    }
  }
  for (let i = 0; i < m.w * m.h; i++) {
    if (!m.blocked[i] && !seen[i]) {
      m.blocked[i] = 1;
      m.height[i] = 6;
    }
  }
}

export function generateMap(seed: number, w = 128, h = 128): GameMap {
  const m: GameMap = {
    w,
    h,
    seed,
    blocked: new Uint8Array(w * h),
    height: new Uint8Array(w * h),
    spawnX: 0,
    spawnY: 0,
  };
  const rng = seedRng((seed ^ 0x5eed_c17e) >>> 0);

  // the road intersection nearest the centre (spawn, and the plaza block)
  const mid = ROAD_PERIOD * Math.floor((w >> 1) / ROAD_PERIOD);
  const midY = ROAD_PERIOD * Math.floor((h >> 1) / ROAD_PERIOD);
  // some blocks join up into long blocks and parks, closing the streets between
  const nx = Math.ceil(w / ROAD_PERIOD);
  const ny = Math.ceil(h / ROAD_PERIOD);
  const merges = planMerges(seed, nx, ny, mid / ROAD_PERIOD, midY / ROAD_PERIOD);
  const merged = new Uint8Array(nx * ny);
  m.closed = new Uint8Array(w * h);
  m.park = new Uint8Array(w * h);
  for (const mg of merges) {
    for (let j = mg.j; j < mg.j + mg.bh; j++) for (let i = mg.i; i < mg.i + mg.bw; i++) merged[j * nx + i] = 1;
    const P = ROAD_PERIOD;
    const mark = (x0: number, y0: number, x1: number, y1: number): void => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (inBounds(m, x, y)) m.closed![y * w + x] = 1;
    };
    if (mg.bw === 2) mark((mg.i + 1) * P, mg.j * P + ROAD_WIDTH, (mg.i + 1) * P + ROAD_WIDTH, (mg.j + mg.bh) * P);
    if (mg.bh === 2) mark(mg.i * P + ROAD_WIDTH, (mg.j + 1) * P, (mg.i + mg.bw) * P, (mg.j + 1) * P + ROAD_WIDTH);
  }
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
      const centre = bx === mid && by === midY;
      if (!plazaPlaced && (centre || nextInt(rng, 9) === 0)) {
        plaza(m, rng, x0, y0, bw, bh);
        plazaPlaced = true;
      } else {
        splitLot(m, rng, x0, y0, bw, bh, 0);
      }
    }
  }

  // the merged lots: one long block split into buildings, or a park
  for (const mg of merges) {
    const x0 = mg.i * ROAD_PERIOD + ROAD_WIDTH + 1;
    const y0 = mg.j * ROAD_PERIOD + ROAD_WIDTH + 1;
    const x1 = Math.min((mg.i + mg.bw) * ROAD_PERIOD - 1, w - 2);
    const y1 = Math.min((mg.j + mg.bh) * ROAD_PERIOD - 1, h - 2);
    if (mg.park) park(m, rng, x0, y0, x1 - x0, y1 - y0);
    else splitLot(m, rng, x0, y0, x1 - x0, y1 - y0, 0);
  }

  clutter(m, rng);

  // outer wall
  fill(m, 0, 0, w, 1, 40);
  fill(m, 0, h - 1, w, 1, 40);
  fill(m, 0, 0, 1, h, 40);
  fill(m, w - 1, 0, 1, h, 40);

  // spawn at the intersection nearest the centre, kept clear
  m.spawnX = mid + (ROAD_WIDTH >> 1);
  m.spawnY = midY + (ROAD_WIDTH >> 1);
  clear(m, m.spawnX - 2, m.spawnY - 2, 5, 5);

  enforceConnectivity(m);
  // keep only cars that came through whole (the spawn clearing and the wall can cut one)
  const all = m.cars ?? [];
  const kept: number[] = [];
  for (let i = 0; i < all.length; i += 4) {
    let whole = true;
    for (let y = all[i + 1]; y < all[i + 1] + all[i + 3] && whole; y++)
      for (let x = all[i]; x < all[i] + all[i + 2] && whole; x++)
        if (!m.blocked[y * w + x] || m.height[y * w + x] !== CAR_HEIGHT) whole = false;
    if (whole) kept.push(all[i], all[i + 1], all[i + 2], all[i + 3]);
  }
  m.cars = kept;
  markLow(m);
  markRoofs(m);
  addWalkways(m, nx * ny);
  return m;
}

/** Chance (percent) that a building with a solid, square-ish roof gets stairs up. */
export const ROOF_ACCESS_PCT = 35;

/**
 * Give some buildings walkable roofs with a stair beside them (two on big
 * ones). Uses its own random stream, so the streets come out as before.
 */
function markRoofs(m: GameMap): void {
  const n = m.w * m.h;
  const roof = new Uint16Array(n);
  const stair = new Uint16Array(n);
  const roofs: RoofInfo[] = [];
  const rng = seedRng((m.seed ^ 0x700f_5eed) >>> 0);
  const comp = new Int32Array(n).fill(-1);
  const queue = new Int32Array(n);
  for (let s = 0; s < n; s++) {
    if (comp[s] >= 0 || !m.blocked[s] || (m.low && m.low[s]) || m.height[s] < 30) continue;
    // one building: connected blocked tiles of the same height
    const hgt = m.height[s];
    let head = 0;
    let tail = 0;
    queue[tail++] = s;
    comp[s] = s;
    let x0 = m.w;
    let y0 = m.h;
    let x1 = -1;
    let y1 = -1;
    while (head < tail) {
      const c = queue[head++];
      const cx = c % m.w;
      const cy = (c - cx) / m.w;
      if (cx < x0) x0 = cx;
      if (cx > x1) x1 = cx;
      if (cy < y0) y0 = cy;
      if (cy > y1) y1 = cy;
      const nb = [cx + 1, cy, cx - 1, cy, cx, cy + 1, cx, cy - 1];
      for (let k = 0; k < 8; k += 2) {
        if (!inBounds(m, nb[k], nb[k + 1])) continue;
        const q = nb[k + 1] * m.w + nb[k];
        if (comp[q] >= 0 || !m.blocked[q] || m.height[q] !== hgt) continue;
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
      const cx = c % m.w;
      const cy = (c - cx) / m.w;
      const nb = [cx + 1, cy, cx - 1, cy, cx, cy + 1, cx, cy - 1];
      for (let j = 0; j < 8; j += 2) {
        const gx = nb[j];
        const gy = nb[j + 1];
        if (isBlocked(m, gx, gy) || isRoad(gx, gy, m)) continue;
        const g = gy * m.w + gx;
        if (stair[g] || cands.includes(g)) continue;
        let near = false;
        for (let yy = gy - 1; yy <= gy + 1 && !near; yy++) for (let xx = gx - 1; xx <= gx + 1; xx++) if (inBounds(m, xx, yy) && stair[yy * m.w + xx]) near = true;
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
        const d = dist(c % m.w, Math.floor(c / m.w), first % m.w, Math.floor(first / m.w));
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
  m.roof = roof;
  m.stair = stair;
  m.roofs = roofs;
}

/** Footbridges between facing buildings: deck height (decimetres) at most,
 *  the lowest wall they join, and one bridge per this many blocks. */
export const WALK_HEIGHT = 50;
export const WALK_MIN_WALL = 60;
export const BRIDGE_EVERY = 20;
/** One long straight walkway along a street on a city of at least this many blocks. */
export const WALKWAY_MIN = 25;

/** Raised railway and expressway: deck heights (decimetres), the fewest blocks
 *  a city needs to get them, and a pillar every this many tiles. */
export const RAIL_HEIGHT = 60;
export const SKYWAY_HEIGHT = 90;
export const TRANSIT_MIN = 20;
export const PILLAR_EVERY = 12;

/**
 * A few footbridges, each straight across one street between two buildings
 * that face each other across it. Each is a layer of its own, like a roof:
 * the deck over the road, a stair head on the pavement at each end against the
 * wall, and a stair beside each head. Bigger cities also get one long
 * straight walkway along a street. Own random stream, so nothing else moves.
 */
function addWalkways(m: GameMap, blocks: number): void {
  const n = m.w * m.h;
  const rng = seedRng((m.seed ^ 0x0b71_d6e5) >>> 0);
  if (!m.roof) {
    m.roof = new Uint16Array(n);
    m.stair = new Uint16Array(n);
    m.roofs = [];
  }
  const roof = m.roof;
  const stair = m.stair!;
  const roofs = m.roofs!;
  const deck = new Uint8Array(n);
  const used = new Uint8Array(n); // walkways keep a few tiles apart
  const P = ROAD_PERIOD;
  const K = Math.floor((m.w - 1 - ROAD_WIDTH) / P) + 1;
  const L = Math.floor((m.h - 1 - ROAD_WIDTH) / P) + 1;
  type T = [number, number];
  interface Plan {
    decks: T[];
    heads: T[];
    landings: T[][]; // per head: the stair spots to choose from
  }
  const open = (x: number, y: number): boolean => inBounds(m, x, y) && x > 0 && y > 0 && x < m.w - 1 && y < m.h - 1;
  const free = (x: number, y: number): boolean => {
    const i = y * m.w + x;
    return !used[i] && !roof[i] && !stair[i] && !deck[i];
  };
  const fits = (p: Plan): T[] | null => {
    for (const [x, y] of p.decks) if (!open(x, y) || !isRoad(x, y, m) || !free(x, y)) return null;
    for (const [x, y] of p.heads) if (!open(x, y) || isRoad(x, y, m) || m.blocked[y * m.w + x] || !free(x, y) || (m.park && m.park[y * m.w + x])) return null;
    const picks: T[] = [];
    for (const opts of p.landings) {
      const ok = opts.filter(([x, y]) => open(x, y) && !isRoad(x, y, m) && !m.blocked[y * m.w + x] && free(x, y));
      if (!ok.length) return null;
      picks.push(ok[nextInt(rng, ok.length)]);
    }
    return picks;
  };
  const build = (p: Plan, picks: T[], hgt: number): void => {
    const id = roofs.length + 1;
    for (const [x, y] of p.decks) {
      roof[y * m.w + x] = id;
      deck[y * m.w + x] = 1;
    }
    for (const [x, y] of p.heads) {
      const i = y * m.w + x;
      roof[i] = id;
      m.blocked[i] = 1;
      m.height[i] = hgt;
      if (m.low) m.low[i] = 0;
    }
    for (const [x, y] of picks) stair[y * m.w + x] = id;
    for (const [x, y] of [...p.decks, ...p.heads, ...picks]) {
      for (let yy = y - 3; yy <= y + 3; yy++) for (let xx = x - 3; xx <= x + 3; xx++) if (inBounds(m, xx, yy)) used[yy * m.w + xx] = 1;
    }
    roofs.push({ height: hgt, landings: picks.map(([x, y]) => y * m.w + x), walk: true });
  };
  // (across, along) to (x, y): a north-south street runs along y
  const at = (vert: boolean, a: number, b: number): T => (vert ? [a, b] : [b, a]);
  const rect = (vert: boolean, a0: number, a1: number, b0: number, b1: number): T[] => {
    const out: T[] = [];
    for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) out.push(at(vert, a, b));
    return out;
  };

  // a raised railway along one whole street and an expressway along another the
  // other way, before the walkways so they keep clear of both. Each stands on
  // pillars on the pavement; the railway has stations, platforms reached by stairs.
  if (blocks >= TRANSIT_MIN) addTransit();
  function addTransit(): void {
    const trng = seedRng((m.seed ^ 0x7a1_c0de) >>> 0);
    const whole = (vert: boolean, c: number): boolean => {
      const len = vert ? m.h : m.w;
      if (c + ROAD_WIDTH >= (vert ? m.w : m.h) - 1) return false;
      for (let b = 1; b < len - 1; b++) for (let a = c; a < c + ROAD_WIDTH; a++) if (!isRoad(...at(vert, a, b), m)) return false;
      return true;
    };
    const pick = (vert: boolean): number => {
      const n = vert ? K : L;
      const opts: number[] = [];
      for (let k = 1; k < n; k++) if (whole(vert, k * P)) opts.push(k * P);
      return opts.length ? opts[nextInt(trng, opts.length)] : -1;
    };
    const railVert = nextInt(trng, 2) === 0;
    const railC = pick(railVert);
    const skyC = pick(!railVert);
    const line = (vert: boolean, c: number, h: number): Transit => {
      const len = vert ? m.h : m.w;
      // nothing else raised along this street
      for (let b = 0; b < len; b++) {
        for (let a = c - 2; a <= c + ROAD_WIDTH + 1; a++) {
          const [x, y] = at(vert, a, b);
          if (inBounds(m, x, y)) used[y * m.w + x] = 1;
        }
      }
      return { vert, c, h, stations: [] };
    };
    const pillars = (t: Transit): void => {
      const len = t.vert ? m.h : m.w;
      for (let b = PILLAR_EVERY >> 1; b < len - 1; b += PILLAR_EVERY) {
        for (const a of [t.c - 1, t.c + ROAD_WIDTH]) {
          const [x, y] = at(t.vert, a, b);
          if (!open(x, y)) continue;
          const i = y * m.w + x;
          if (isRoad(x, y, m) || m.blocked[i] || roof[i] || stair[i] || deck[i] || (m.park && m.park[i])) continue;
          m.blocked[i] = 1;
          m.height[i] = t.h;
          if (m.low) m.low[i] = 0;
        }
      }
    };
    const clearGround = ([x, y]: T): boolean => {
      const i = y * m.w + x;
      return open(x, y) && !isRoad(x, y, m) && !m.blocked[i] && !roof[i] && !stair[i];
    };
    if (railC >= 0) {
      const t = line(railVert, railC, RAIL_HEIGHT);
      // stations every other block: a platform on one side over the pavement
      // and the kerb lane, a stair head at each end and a stair beyond it
      const segs = Math.floor(((railVert ? m.h : m.w) - 1 - ROAD_WIDTH) / P);
      for (let l = 1; l < segs; l += 2) {
        const first = nextInt(trng, 2) === 1;
        // the long platform on either side, else a shorter one
        const tries: [boolean, number][] = [[first, 0], [!first, 0], [first, 3], [!first, 3]];
        for (const [east, cut] of tries) {
          const pave = east ? railC + ROAD_WIDTH : railC - 1;
          const kerb = east ? railC + ROAD_WIDTH - 1 : railC;
          // the whole pavement between two crossings, less a tile at each end for the stairs
          const b0 = l * P + ROAD_WIDTH + 1 + cut;
          const b1 = (l + 1) * P - 2 - cut;
          const decks = [...rect(railVert, pave, pave, b0 + 1, b1 - 1), ...rect(railVert, kerb, kerb, b0, b1)];
          if (decks.some(([x, y]) => !open(x, y) || (!isRoad(x, y, m) && m.blocked[y * m.w + x]) || (m.park && m.park[y * m.w + x]) || roof[y * m.w + x])) continue;
          const heads = [at(railVert, pave, b0), at(railVert, pave, b1)];
          const lands = [at(railVert, pave, b0 - 1), at(railVert, pave, b1 + 1)];
          // the street is marked used, so check the ends here rather than with fits
          if (!heads.every(clearGround) || !lands.every(clearGround)) continue;
          build({ decks, heads, landings: lands.map((x) => [x]) }, lands, RAIL_HEIGHT);
          roofs[roofs.length - 1].station = true;
          const [dx, dy] = at(railVert, kerb, (b0 + b1) >> 1);
          t.stations.push({ b0, b1, east, roof: roofs.length, door: dy * m.w + dx });
          break;
        }
      }
      pillars(t);
      m.rail = t;
    }
    if (skyC >= 0) {
      const t = line(!railVert, skyC, SKYWAY_HEIGHT);
      pillars(t);
      m.skyway = t;
    }
  }

  // footbridges: straight across one street between two buildings whose faces
  // sit right at the pavement, directly opposite each other. The deck spans the
  // road; at each end a stair head on the pavement against the wall, with a
  // stair beside it.
  const face = (x: number, y: number): number => {
    if (!open(x, y)) return 0;
    const i = y * m.w + x;
    if (!m.blocked[i] || (m.low && m.low[i]) || (m.park && m.park[i]) || roof[i]) return 0;
    return m.height[i];
  };
  const cands: { vert: boolean; c: number; b: number; hgt: number }[] = [];
  for (const vert of [true, false]) {
    const kMax = vert ? K : L;
    const lMax = vert ? L : K;
    for (let k = 1; k < kMax; k++) {
      for (let l = 0; l < lMax; l++) {
        const c = k * P;
        for (let b = l * P + ROAD_WIDTH + 3; b + 3 < (l + 1) * P; b++) {
          // the same building wall on each side, four tiles along, facing the street
          let lo = 255;
          let ok = true;
          for (const side of [c - 2, c + ROAD_WIDTH + 1]) {
            const h0 = face(...at(vert, side, b - 1));
            for (let d = -1; d <= 2 && ok; d++) {
              const h = face(...at(vert, side, b + d));
              if (!h || h !== h0) ok = false;
            }
            if (h0 < lo) lo = h0;
          }
          if (!ok || lo < WALK_MIN_WALL) continue;
          cands.push({ vert, c, b, hgt: Math.min(WALK_HEIGHT, lo - 15) });
        }
      }
    }
  }
  const bridges = blocks >= 9 ? Math.max(1, Math.floor(blocks / BRIDGE_EVERY)) : 0;
  let made = 0;
  while (made < bridges && cands.length) {
    const { vert, c, b, hgt } = cands.splice(nextInt(rng, cands.length), 1)[0];
    const p: Plan = {
      decks: rect(vert, c, c + ROAD_WIDTH - 1, b, b + 1),
      heads: [...rect(vert, c - 1, c - 1, b, b + 1), ...rect(vert, c + ROAD_WIDTH, c + ROAD_WIDTH, b, b + 1)],
      landings: [
        [at(vert, c - 1, b - 1), at(vert, c - 1, b + 2)],
        [at(vert, c + ROAD_WIDTH, b - 1), at(vert, c + ROAD_WIDTH, b + 2)],
      ],
    };
    const picks = fits(p);
    if (!picks) continue;
    build(p, picks, hgt);
    made++;
  }
  // one long straight walkway along a street, two blocks over a crossing,
  // its deck over the pavement and the kerb lane, so it ends on the pavement:
  // a stair head at each end and a stair beyond it
  if (blocks >= WALKWAY_MIN) {
    for (let tries = 0; tries < 200; tries++) {
      const vert = nextInt(rng, 2) === 0;
      const kMax = vert ? K : L;
      const lMax = vert ? L : K;
      if (kMax < 3 || lMax < 3) break;
      const k = 1 + nextInt(rng, kMax - 2);
      const l = nextInt(rng, lMax - 2);
      const c = k * P;
      // west/north kerb: pavement c - 1 and lane c; east/south: c + 5 and pavement c + 6
      const east = nextInt(rng, 2) === 1;
      const pave = east ? c + ROAD_WIDTH : c - 1;
      const kerb = east ? c + ROAD_WIDTH - 1 : c;
      const b0 = l * P + ROAD_WIDTH + 2;
      const b1 = (l + 2) * P - 3;
      const decks = [...rect(vert, pave, pave, b0 + 1, b1 - 1), ...rect(vert, kerb, kerb, b0, b1)];
      // the pavement under the deck: open (people walk under it), or street at the crossing
      if (decks.some(([x, y]) => !open(x, y) || (!isRoad(x, y, m) && m.blocked[y * m.w + x]) || (m.park && m.park[y * m.w + x]) || !free(x, y))) continue;
      if (decks.some(([x, y]) => !isRoad(x, y, m) && x !== at(vert, pave, 0)[0] && y !== at(vert, pave, 0)[1])) continue;
      const p: Plan = {
        decks: [],
        heads: [at(vert, pave, b0), at(vert, pave, b1)],
        landings: [[at(vert, pave, b0 - 1)], [at(vert, pave, b1 + 1)]],
      };
      const picks = fits(p);
      if (!picks) continue;
      p.decks = decks;
      build(p, picks, WALK_HEIGHT);
      break;
    }
  }
  if (deck.some((d) => d)) m.deck = deck;
  if (!roofs.length) {
    m.roof = undefined;
    m.stair = undefined;
    m.roofs = undefined;
  }
}

/** Obstacles up to this tall (decimetres) can be seen and shot over. */
export const LOW_MAX = 16;

function markLow(m: GameMap): void {
  m.low = new Uint8Array(m.w * m.h);
  for (let i = 0; i < m.w * m.h; i++) if (m.blocked[i] && m.height[i] <= LOW_MAX && m.height[i] > 6) m.low[i] = 1;
}

/** Blocks sight and fire: blocked and not a low obstacle. */
export function isOpaque(m: GameMap, i: number): boolean {
  return m.blocked[i] === 1 && !(m.low && m.low[i]);
}

/**
 * Nearest walkable tile to (tx, ty) by Chebyshev rings, scanning in a fixed
 * order so ties resolve deterministically.
 */
export function nearestWalkable(m: GameMap, tx: number, ty: number, layer = 0): [number, number] {
  if (layer && !m.roofs?.[layer - 1]) layer = 0;
  if (!isBlocked(m, tx, ty, layer)) return [tx, ty];
  const maxR = Math.max(m.w, m.h);
  for (let r = 1; r < maxR; r++) {
    let best = -1;
    let bestD = Infinity;
    for (let y = ty - r; y <= ty + r; y++) {
      for (let x = tx - r; x <= tx + r; x++) {
        if (Math.max(Math.abs(x - tx), Math.abs(y - ty)) !== r) continue;
        if (isBlocked(m, x, y, layer)) continue;
        const d = (x - tx) * (x - tx) + (y - ty) * (y - ty);
        if (d < bestD) {
          bestD = d;
          best = y * m.w + x;
        }
      }
    }
    if (best >= 0) return [best % m.w, Math.floor(best / m.w)];
  }
  return [m.spawnX, m.spawnY];
}

/** True if a circle of radius r (mm) at (x, y) overlaps no blocked tile (square test). */
export function circleFree(m: GameMap, x: number, y: number, r: number, layer = 0): boolean {
  const x0 = tileOf(x - r);
  const x1 = tileOf(x + r);
  const y0 = tileOf(y - r);
  const y1 = tileOf(y + r);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (isBlocked(m, tx, ty, layer)) return false;
  return true;
}

/** True if a circle of radius r can sweep from (x0,y0) to (x1,y1) without touching walls. */
export function segmentClear(m: GameMap, x0: number, y0: number, x1: number, y1: number, r: number, layer = 0): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.max(Math.abs(dx), Math.abs(dy));
  const steps = Math.max(1, Math.ceil(len / 200));
  for (let i = 0; i <= steps; i++) {
    const px = x0 + Math.trunc((dx * i) / steps);
    const py = y0 + Math.trunc((dy * i) / steps);
    if (!circleFree(m, px, py, r, layer)) return false;
  }
  return true;
}
