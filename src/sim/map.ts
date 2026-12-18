// SPDX-License-Identifier: Apache-2.0
// The city map as the rest of the game sees it: a tile grid (1 tile = 1 m =
// 1000 mm) with blocked tiles, per-tile heights in decimetres (sight and fire
// use them across levels), districts, landmarks, roofs and raised decks, and the
// questions everything else asks of it (is this tile blocked, which floor is
// this, is a circle free here). Building the map lives in the mapGen files.

import { CAR_HEIGHT, LADDERS, LOW_MAX, STAIRS } from '#theme/content/world.ts';
export { CAR_HEIGHT, LOW_MAX };
export const TILE = 1000;

export interface GameMap {
  w: number;
  h: number;
  seed: number;
  /** 1 = blocked. Index = y * w + x. */
  blocked: Uint8Array;
  /** Height in decimetres for blocked tiles. */
  height: Uint8Array;
  /** 1 = a low obstacle (crate, car, low wall): blocks walking but not sight,
   *  blocks fire only away from both ends (lineOfFire.ts shotPath), and gives
   *  half cover. Missing = no low obstacles. */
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
  /** At a building's stair landing that has no flight: 1 for a ladder, 2 for
   *  a fire escape (LADDERS), both climbed in place. Missing = none. */
  ladder?: Uint8Array;
  /** The fire escapes (ladder kind 2), one per such landing (see mapEscapes.ts). */
  escapes?: Escape[];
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
  /** District of each city block (see DISTRICTS), blocks across = ceil(w / ROAD_PERIOD). */
  districts?: Uint8Array;
  /** One-off places: their kind (LANDMARKS) and the tiles they cover. */
  landmarks?: Landmark[];
  /** Floor height in decimetres of the layer tile at each tile: a roof's top,
   *  a walkway's deck, a stair tread. 0 where no layer is. Missing = each layer
   *  is flat at its RoofInfo height (see floorAt). */
  level?: Uint16Array;
  /** Height in decimetres of the ground itself at each tile (raised ground,
   *  ramps). Blocked tiles' `height` stands on it. Missing = flat at 0. */
  ground?: Uint16Array;
  /** What shapes the ground at each tile: RAMP, PUBLIC_STAIR or BRUSH (0 =
   *  plain ground or a building). Missing = no terrain. */
  terrain?: Uint8Array;
  /** The raised quarter's tiles, x0..x1 by y0..y1 (end exclusive), if any. */
  quarter?: { x0: number; y0: number; x1: number; y1: number };
}

/** terrain: a street ramp down from the raised quarter. */
export const RAMP = 1;
/** terrain: a tread of a public stair along the retaining wall. */
export const PUBLIC_STAIR = 2;
/** terrain: brush (blocked, low: half cover). */
export const BRUSH = 3;
/** terrain: the level landing at a public stair's foot, cut down to the street
 *  below, where a walker turns from the street onto the stair. */
export const STAIR_LANDING = 4;

/** Height in decimetres of the ground under sim point (x, y) in mm (0 off the map or where it is flat). */
export function groundAtMm(map: GameMap, x: number, y: number): number {
  if (!map.ground) return 0;
  const tx = Math.floor(x / TILE);
  const ty = Math.floor(y / TILE);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return 0;
  return map.ground[ty * map.w + tx];
}

/** City districts. Each block belongs to one; it sets how its lots are cut and built. */
export const DOWNTOWN = 0;

export const HOUSING = 1;

export const MARKET = 2;

export const INDUSTRIAL = 3;

export const DISTRICTS = ['Downtown', 'Housing blocks', 'Market', 'Industrial'];

/** Landmarks: at most one of each per city. */
export const CIVIC_SQUARE = 0;

export const ARCOLOGY = 1;

export const CONTAINER_YARD = 2;

export const NIGHT_MARKET = 3;

export const LANDMARKS = ['Civic square', 'Arcology', 'Container yard', 'Night market'];

export interface Landmark {
  kind: number;
  /** Tiles: corner and size. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The district at a tile (Downtown on a map without districts). */
export function districtAt(map: GameMap, tx: number, ty: number): number {
  if (!map.districts) return DOWNTOWN;
  const nx = Math.ceil(map.w / ROAD_PERIOD);
  const i = Math.min(nx - 1, Math.max(0, Math.floor(tx / ROAD_PERIOD)));
  const j = Math.min(Math.ceil(map.h / ROAD_PERIOD) - 1, Math.max(0, Math.floor(ty / ROAD_PERIOD)));
  return map.districts[j * nx + i];
}

/** The landmark covering a tile, or undefined. */
export function landmarkAt(map: GameMap, tx: number, ty: number): Landmark | undefined {
  for (const landmark of map.landmarks ?? []) if (tx >= landmark.x && ty >= landmark.y && tx < landmark.x + landmark.w && ty < landmark.y + landmark.h) return landmark;
  return undefined;
}

/** A raised line along a whole street: vert = runs north-south; road = the
 *  street's first road column (or row); height = deck height in decimetres;
 *  stations: platforms along it, first and last tile (rail only), on the east
 *  (or south) side or the other. A station has a platform on each side; each
 *  is its own entry, and only the train on the track beside it stops there
 *  (east: the second track, the one running against the street). */
export interface Transit {
  vert: boolean;
  road: number;
  height: number;
  /** b0, b1: first and last tile along the street; east: which side; roof: its layer
   *  id; door: the platform tile at the middle, beside the track. */
  stations: { b0: number; b1: number; east: boolean; roof: number; door: number }[];
  /** A short line (the testing ground's): the trains never leave the map but turn
   *  round at each end, crossing to the other track. */
  shuttle?: boolean;
}

/** A fire escape up a building's wall from its landing: a drop ladder to the
 *  first platform, then flights of steps that zigzag between platforms, one
 *  way along the wall and back, up to the roof. */
export interface Escape {
  /** The landing tile it starts from (and ends beside, at the roof). */
  landing: number;
  /** One tile step from the landing towards the building's wall. */
  wx: number;
  wy: number;
  /** One tile step along the wall, the way the escape spans. */
  ax: number;
  ay: number;
  /** Tiles it spans along the wall, the landing's included. */
  width: number;
  /** Height (decimetres above the ground at the landing) of each stop: the
   *  ground, the top of the ladder, each platform, the roof. */
  stops: number[];
  /** Ticks from the ground to reach each stop (LADDERS). */
  at: number[];
}

export interface RoofInfo {
  height: number;
  landings: number[];
  /** Stair flights up to it: each lists the foot (on the ground, also in
   *  `landings`) then the treads from the bottom one up. */
  flights?: number[][];
  /** A raised walkway or footbridge, not a building's roof. */
  walk?: boolean;
  /** Joined by a roof bridge to this roof id, whose layer its tiles, stairs
   *  and landings now belong to; it has none of its own. */
  joined?: number;
  /** A railway station's platform (also a walkway). */
  station?: boolean;
}

export function tileIndex(map: GameMap, x: number, y: number): number {
  return y * map.w + x;
}

export function inBounds(map: GameMap, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < map.w && y < map.h;
}

/**
 * Blocked for a unit on `layer`: 0 = the ground, otherwise a roof id (walkable
 * on that roof's tiles and its stair landings).
 */
export function isBlocked(map: GameMap, x: number, y: number, layer = 0): boolean {
  if (!inBounds(map, x, y)) return true;
  const i = y * map.w + x;
  if (layer === 0) return map.blocked[i] === 1;
  return !map.roof || (map.roof[i] !== layer && map.stair![i] !== layer);
}

/** The layer a goal point is on: the roof id if it's on a walkable roof or a
 *  raised walkway (a point under a walkway counts as on it), else the ground. */
export function layerAt(map: GameMap, x: number, y: number): number {
  const tx = Math.floor(x / TILE);
  const ty = Math.floor(y / TILE);
  if (!map.roof || !inBounds(map, tx, ty)) return 0;
  const i = ty * map.w + tx;
  return map.blocked[i] || (map.deck && map.deck[i]) ? map.roof[i] : 0;
}

/** Height in decimetres of a layer's main floor (0 = ground). Where a unit
 *  stands, ask floorAt: a layer's floor and the ground can vary tile by tile. */
export function layerHeight(map: GameMap, layer: number): number {
  return layer && map.roofs ? map.roofs[layer - 1].height : 0;
}

/** Height in decimetres of the floor on `layer` at tile (tx, ty): the ground's
 *  own height on layer 0, else the layer's floor there (its tread on a stair). */
export function floorAt(map: GameMap, layer: number, tx: number, ty: number): number {
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return layer ? layerHeight(map, layer) : 0;
  const i = ty * map.w + tx;
  if (!layer) return map.ground ? map.ground[i] : 0;
  if (map.level && map.roof && (map.roof[i] === layer || (!map.roof[i] && map.stair && map.stair[i] === layer))) return map.level[i];
  return layerHeight(map, layer);
}

/** Height in decimetres of a blocked tile's top above the map's zero: the
 *  ground under it plus its own height. */
export function topAt(map: GameMap, i: number): number {
  return map.ground ? map.ground[i] + map.height[i] : map.height[i];
}

/** Height (decimetres above the ground) of a climber `pos` ticks along fire
 *  escape `escape`: up the ladder evenly, then on each flight a turn on the
 *  platform (LADDERS.turnTicks) at its height, then up the steps evenly. */
export function escapeHeight(escape: Escape, pos: number): number {
  const { stops, at } = escape;
  let k = 1;
  while (k < at.length - 1 && pos > at[k]) k++;
  if (pos <= 0) return 0;
  if (k === 1) return Math.floor((stops[1] * Math.min(pos, at[1])) / at[1]);
  const turn = at[k - 1] + LADDERS.turnTicks;
  if (pos <= turn) return stops[k - 1];
  return stops[k - 1] + Math.floor(((stops[k] - stops[k - 1]) * (Math.min(pos, at[k]) - turn)) / (at[k] - turn));
}

/** The fire escape whose landing is tile `i`, if any. */
export function escapeAt(map: GameMap, i: number): Escape | undefined {
  if (!map.escapes) return undefined;
  for (const escape of map.escapes) if (escape.landing === i) return escape;
  return undefined;
}

/** Fill `level` from each layer's height: roof, walkway and platform tiles, and
 *  stair landings (which stand at their layer's height, as units on them do). */
/** Ticks to climb the ladder or fire escape at landing tile `i` from one end
 *  to the other (LADDERS); 0 where there is none. */
export function climbTicks(map: GameMap, i: number): number {
  const kind = map.ladder ? map.ladder[i] : 0;
  if (!kind || !map.stair || !map.roofs) return 0;
  const escape = kind === 2 ? escapeAt(map, i) : undefined;
  if (escape) return escape.at[escape.at.length - 1];
  const top = map.level ? map.level[i] : map.roofs[map.stair[i] - 1].height;
  const height = top - (map.ground ? map.ground[i] : 0);
  return Math.max(1, Math.ceil((height * (kind === 2 ? LADDERS.escapePerMetre : LADDERS.ladderPerMetre)) / 10));
}

export function fillLevels(map: GameMap): void {
  if (!map.roof || !map.roofs) return;
  const level = new Uint16Array(map.w * map.h);
  for (let i = 0; i < level.length; i++) {
    const id = map.roof[i] || (map.stair ? map.stair[i] : 0);
    if (id) level[i] = map.roofs[id - 1].height;
  }
  // a flight's foot is on the ground and each tread stands as high as it is
  for (const roof of map.roofs) {
    for (const flight of roof.flights ?? []) {
      level[flight[0]] = map.ground ? map.ground[flight[0]] : 0;
      for (let k = 1; k < flight.length; k++) level[flight[k]] = topAt(map, flight[k]);
    }
  }
  map.level = level;
}

export function tileOf(mm: number): number {
  return Math.floor(mm / TILE);
}

export function tileCenter(tile: number): number {
  return tile * TILE + TILE / 2;
}

export const ROAD_PERIOD = 26;

export const ROAD_WIDTH = 6;

/** A street tile. Pass the map to leave out streets closed by merged blocks and parks. */
export function isRoad(x: number, y: number, map?: GameMap): boolean {
  if (!(x % ROAD_PERIOD < ROAD_WIDTH || y % ROAD_PERIOD < ROAD_WIDTH)) return false;
  if (map && map.closed && x >= 0 && y >= 0 && x < map.w && y < map.h && map.closed[y * map.w + x]) return false;
  return true;
}

/** Blocks sight and fire: blocked and not a low obstacle. */
export function isOpaque(map: GameMap, i: number): boolean {
  return map.blocked[i] === 1 && !(map.low && map.low[i]);
}

/**
 * Nearest walkable tile to (tx, ty) by Chebyshev rings, scanning in a fixed
 * order so ties resolve deterministically.
 */
export function nearestWalkable(map: GameMap, tx: number, ty: number, layer = 0): [number, number] {
  if (layer && !map.roofs?.[layer - 1]) layer = 0;
  if (!isBlocked(map, tx, ty, layer)) return [tx, ty];
  const maxR = Math.max(map.w, map.h);
  for (let ring = 1; ring < maxR; ring++) {
    let best = -1;
    let bestD = Infinity;
    for (let y = ty - ring; y <= ty + ring; y++) {
      for (let x = tx - ring; x <= tx + ring; x++) {
        if (Math.max(Math.abs(x - tx), Math.abs(y - ty)) !== ring) continue;
        if (isBlocked(map, x, y, layer)) continue;
        const distanceSq = (x - tx) * (x - tx) + (y - ty) * (y - ty);
        if (distanceSq < bestD) {
          bestD = distanceSq;
          best = y * map.w + x;
        }
      }
    }
    if (best >= 0) return [best % map.w, Math.floor(best / map.w)];
  }
  return [map.spawnX, map.spawnY];
}

/** Can a walker on `layer` go from tile a to the neighbouring tile b: is the
 *  change in floor height at most a step (STAIRS.step)? A public stair's
 *  treads are walked onto and off only along the stair, never from the side or
 *  across a corner. Flat maps always can. */
export function steps(map: GameMap, layer: number, a: number, b: number): boolean {
  const floors = layer ? map.level : map.ground;
  if (!floors) return true;
  const rise = floors[b] - floors[a];
  if (rise > STAIRS.step || rise < -STAIRS.step) return false;
  const terrain = layer ? undefined : map.terrain;
  if (terrain && a !== b && (terrain[a] === PUBLIC_STAIR || terrain[b] === PUBLIC_STAIR)) return alongStair(map, terrain, a, b);
  return true;
}

/** Is the move from tile a to neighbouring tile b, one of them a public stair's
 *  tread, along that stair (the way its treads run)? */
function alongStair(map: GameMap, terrain: Uint8Array, a: number, b: number): boolean {
  const d = b - a;
  const across = d === 1 || d === -1;
  if (!across && d !== map.w && d !== -map.w) return false;
  const tread = terrain[a] === PUBLIC_STAIR ? a : b;
  const x = tread % map.w;
  const runsAcross = (x + 1 < map.w && terrain[tread + 1] === PUBLIC_STAIR) || (x > 0 && terrain[tread - 1] === PUBLIC_STAIR);
  return across === runsAcross;
}

/** True if a circle of radius r (mm) at (x, y) overlaps no blocked tile (square
 *  test). A tile whose floor is more than a step above or below the floor under
 *  the circle's centre counts as blocked: a wall at that height. */
export function circleFree(map: GameMap, x: number, y: number, radius: number, layer = 0): boolean {
  const x0 = tileOf(x - radius);
  const x1 = tileOf(x + radius);
  const y0 = tileOf(y - radius);
  const y1 = tileOf(y + radius);
  const floors = layer ? map.level : map.ground;
  const cx = tileOf(x);
  const cy = tileOf(y);
  const centre = floors && inBounds(map, cx, cy) ? cy * map.w + cx : -1;
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (isBlocked(map, tx, ty, layer)) return false;
      if (centre >= 0 && !steps(map, layer, centre, ty * map.w + tx)) return false;
    }
  }
  return true;
}

/** True if a circle of radius r can sweep from (x0,y0) to (x1,y1) without touching walls. */
export function segmentClear(map: GameMap, x0: number, y0: number, x1: number, y1: number, radius: number, layer = 0): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.max(Math.abs(dx), Math.abs(dy));
  const steps = Math.max(1, Math.ceil(len / 200));
  for (let i = 0; i <= steps; i++) {
    const px = x0 + Math.trunc((dx * i) / steps);
    const py = y0 + Math.trunc((dy * i) / steps);
    if (!circleFree(map, px, py, radius, layer)) return false;
  }
  return true;
}
