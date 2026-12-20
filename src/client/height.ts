// SPDX-License-Identifier: Apache-2.0
// Where things stand vertically, in metres, for drawing and picking. Reads the
// sim's roof and stair layers; never writes sim state.

import { STAIRS } from '#theme/content/world.ts';
import { climbFloor, floorAt, layerHeight, PUBLIC_STAIR, STAIR_LANDING, steps, type GameMap, type Unit } from '../sim/index.ts';
import { climberAt } from './escapeRoute.ts';

/** Height of an accessible roof's top under a world point (metres), or 0. */
export function roofTop(map: GameMap, x: number, z: number): number {
  if (!map.roof) return 0;
  const tx = Math.floor(x);
  const ty = Math.floor(z);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return 0;
  const roof = map.roof[ty * map.w + tx];
  return roof ? floorAt(map, roof, tx, ty) / 10 : 0;
}

/** Height of the open ground under a world point (metres): the raised quarter's
 *  ground, its ramps and stairs, or 0. Tile by tile, not eased. */
export function groundTop(map: GameMap, x: number, z: number): number {
  if (!map.ground) return 0;
  const tx = Math.floor(x);
  const ty = Math.floor(z);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return 0;
  return map.ground[ty * map.w + tx] / 10;
}

/** The walkable floor under a world point (metres): an accessible roof's top, else the ground. */
export function floorTop(map: GameMap, x: number, z: number): number {
  return roofTop(map, x, z) || groundTop(map, x, z);
}

/** A ladder: a one-tile climb, its landing standing at its layer's full height. */
function isLadder(map: GameMap, i: number, layer: number): boolean {
  return !!map.stair && map.stair[i] === layer && !map.roof![i] && (!!(map.ladder && map.ladder[i]) || floorAt(map, layer, i % map.w, Math.floor(i / map.w)) === layerHeight(map, layer));
}

/** On `layer` at tile (tx, ty): its floor there, and the floor a step away is
 *  joined to it (same layer, no more than a step up or down). */
function joinedFloor(map: GameMap, layer: number, tx: number, ty: number, from: number, fromI: number): number {
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return from;
  const i = ty * map.w + tx;
  const on = layer ? map.roof![i] === layer || (!map.roof![i] && map.stair![i] === layer) : !map.blocked[i];
  if (!on) return from;
  // a public stair joins only along its run: the street beside a tread is not under it
  if (!layer && map.terrain && !steps(map, 0, fromI, i)) return from;
  const floor = floorAt(map, layer, tx, ty);
  return floor - from > STAIRS.step || from - floor > STAIRS.step ? from : floor;
}

/** Floor height (metres) under a point on `layer`, eased between tile centres
 *  where the floor steps (stair treads, ramps), flat elsewhere. */
function easedFloor(map: GameMap, layer: number, x: number, y: number): number {
  const tx = Math.floor(x / 1000);
  const ty = Math.floor(y / 1000);
  const here = floorAt(map, layer, tx, ty);
  const fx = x / 1000 - tx - 0.5;
  const fy = y / 1000 - ty - 0.5;
  const sideX = joinedFloor(map, layer, tx + (fx < 0 ? -1 : 1), ty, here, ty * map.w + tx);
  const sideY = joinedFloor(map, layer, tx, ty + (fy < 0 ? -1 : 1), here, ty * map.w + tx);
  return (here + Math.abs(fx) * (sideX - here) + Math.abs(fy) * (sideY - here)) / 10;
}

/** How far up the stairs at tile i a point is (0 at the foot, 1 at the roof). */
function stairFrac(map: GameMap, i: number, layer: number, x: number, y: number): number {
  const tx = i % map.w;
  const ty = (i - tx) / map.w;
  const fx = x / 1000 - tx;
  const fy = y / 1000 - ty;
  let lowest = 0.5;
  if (map.roof![i + 1] === layer && tx + 1 < map.w) lowest = fx;
  else if (tx > 0 && map.roof![i - 1] === layer) lowest = 1 - fx;
  else if (map.roof![i + map.w] === layer) lowest = fy;
  else if (map.roof![i - map.w] === layer) lowest = 1 - fy;
  return lowest < 0 ? 0 : lowest > 1 ? 1 : lowest;
}

/** Height (metres) a unit on this layer stands at, at sim point (x, y) in mm. */
export function standY(map: GameMap, layer: number, x: number, y: number): number {
  if (!layer || !map.roof || !map.stair) return map.ground ? easedFloor(map, 0, x, y) : 0;
  const deckHeight = layerHeight(map, layer) / 10;
  const tx = Math.floor(x / 1000);
  const ty = Math.floor(y / 1000);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return deckHeight;
  const i = ty * map.w + tx;
  // a building's ladder or fire escape: climbed in place (unitY), so off it a unit is at the top
  if (map.ladder && map.ladder[i] && map.stair[i] === layer && !map.roof[i]) return floorAt(map, layer, tx, ty) / 10;
  if (isLadder(map, i, layer)) return deckHeight * stairFrac(map, i, layer, x, y);
  return map.level ? easedFloor(map, layer, x, y) : deckHeight;
}

/** The way down from a public stair's tread at tile i: the in-line neighbour a
 *  tread lower (the landing for the foot), as a tile offset, or 0. */
export function treadDown(map: GameMap, i: number): number {
  const ground = map.ground!;
  const terrain = map.terrain!;
  const x = i % map.w;
  for (const d of [1, -1, map.w, -map.w]) {
    const o = i + d;
    if (o < 0 || o >= map.w * map.h || ((d === 1 || d === -1) && Math.floor(o / map.w) !== Math.floor(i / map.w))) continue;
    if ((terrain[o] === PUBLIC_STAIR || terrain[o] === STAIR_LANDING) && ground[o] < ground[i] && (d !== -1 || x > 0)) return d;
  }
  return 0;
}

/** Height (metres) of a public stair's tread under sim point (x, y), drawn as two
 *  half-tread steps: the half towards its way down a quarter rise below the
 *  tread's height, the other a quarter above (as the ground's drawing has them). */
function treadY(map: GameMap, i: number, x: number, y: number): number {
  const d = treadDown(map, i);
  const high = map.ground![i];
  if (!d) return high / 10;
  const tx = i % map.w;
  const ty = (i - tx) / map.w;
  const fx = x / 1000 - tx;
  const fy = y / 1000 - ty;
  const lower = d === 1 ? fx >= 0.5 : d === -1 ? fx < 0.5 : d === map.w ? fy >= 0.5 : fy < 0.5;
  const quarter = (high - map.ground![i + d]) / 4;
  return (lower ? high - quarter : high + quarter) / 10;
}

/** A building stair flight's tread: its flight (index into the map's flights,
 *  counted across roofs), roof, the floor of the tread below it and its own
 *  (decimetres) and the way down (tile offset). */
interface FlightTread {
  flight: number;
  roof: number;
  below: number;
  top: number;
  down: number;
}

/** Per map: each tread of a building's stair flights by tile, and each tile of
 *  a flight, its foot included, with the flight it belongs to. */
const flightTreads = new WeakMap<GameMap, { treads: Map<number, FlightTread>; onFlight: Map<number, number> }>();

function treadsOf(map: GameMap): { treads: Map<number, FlightTread>; onFlight: Map<number, number> } {
  let found = flightTreads.get(map);
  if (found) return found;
  const treads = new Map<number, FlightTread>();
  const onFlight = new Map<number, number>();
  const ground = (i: number): number => (map.ground ? map.ground[i] : 0);
  const floor = (i: number): number => (map.level ? map.level[i] : ground(i) + map.height[i]);
  let n = 0;
  (map.roofs ?? []).forEach((roof, r) => {
    for (const flight of roof.flights ?? []) {
      onFlight.set(flight[0], n);
      for (let k = 1; k < flight.length; k++) {
        const tile = flight[k];
        const prev = flight[k - 1];
        treads.set(tile, { flight: n, roof: r + 1, below: k > 1 ? floor(prev) : ground(prev), top: floor(tile), down: prev - tile });
        onFlight.set(tile, n);
      }
      n++;
    }
  });
  found = { treads, onFlight };
  flightTreads.set(map, found);
  return found;
}

/** Height (metres) of a building stair's tread under sim point (x, y), as the
 *  flight is drawn (view/stairs.ts addFlight): each tread two half steps, the
 *  half towards the tread below halfway between the two floors, the other at
 *  the tread's own floor. For a unit on that roof's level or standing on the
 *  flight itself or at its foot (whatever level it is on at that moment, so
 *  the floor under a planted foot doesn't change as the unit's level changes
 *  at the foot). Null anywhere else. Until 2026-12-20 a foot took the whole
 *  tread's height, one 0.6 m riser a metre where two 0.3 m steps are drawn,
 *  half the steps standing in the air over the lower half step, and coming
 *  down a wall stair the leg behind folded to under 0.45 m hip to ankle at
 *  every step. */
function flightTreadY(map: GameMap, layer: number, x: number, y: number, own: number): number | null {
  if (!map.roofs || !map.roof) return null;
  const tx = Math.floor(x / 1000);
  const ty = Math.floor(y / 1000);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return null;
  const { treads, onFlight } = treadsOf(map);
  const tread = treads.get(ty * map.w + tx);
  if (!tread || (tread.roof !== layer && onFlight.get(own) !== tread.flight)) return null;
  const d = tread.down;
  const fx = x / 1000 - tx;
  const fy = y / 1000 - ty;
  const lower = d === 1 ? fx >= 0.5 : d === -1 ? fx < 0.5 : d === map.w ? fy >= 0.5 : fy < 0.5;
  return (lower ? (tread.top + tread.below) / 2 : tread.top) / 10;
}

/**
 * Height (metres) a unit's foot lands at, at sim point (x, y), for a unit on tile
 * `own`. On open ground a foot over a tile the unit could not walk to from its
 * own, a tile at a time within 3 tiles (the street beside a stair's tread, the
 * raised ground over it), lands on the edge of the nearest tile it could
 * instead, and a stair's tread is its two drawn half-steps. So a foot planned
 * a stride ahead up a flight lands on the tread there; before 2026-12-18 a
 * point more than one tile away took the own tile's height, and feet planned
 * two tiles up a stair came down a metre below the tread or above it.
 */
export function footY(map: GameMap, layer: number, x: number, y: number, own: number): number {
  // A unit up on a roof, a walkway or a building's stair whose foot reaches
  // a tile that isn't part of that layer (the street at the foot of the
  // flight, beside its landing) stands on that tile's own ground there. The
  // layer's height is only where the layer is: a runner turning off a wall
  // stair's foot had a foot sent 8.8 m up to the roof's height over the
  // street (2026-12-19).
  const tread = flightTreadY(map, layer, x, y, own);
  if (tread !== null) return tread;
  if (layer && map.roof && map.stair) {
    const tx = Math.floor(x / 1000);
    const ty = Math.floor(y / 1000);
    const i = ty * map.w + tx;
    if (tx >= 0 && ty >= 0 && tx < map.w && ty < map.h && !map.blocked[i] && map.roof[i] !== layer && !(map.stair[i] === layer && !map.roof[i])) return footY(map, 0, x, y, i);
  }
  if (layer || !map.ground || !map.terrain) return standY(map, layer, x, y);
  [x, y] = footSpot(map, x, y, own);
  const i = Math.floor(y / 1000) * map.w + Math.floor(x / 1000);
  if (map.terrain[i] === PUBLIC_STAIR) return treadY(map, i, x, y);
  return easedFloor(map, 0, x, y);
}

/** How far (tiles, each way) around a walker's tile footY looks for tiles it
 *  can walk to. */
const NEAR = 3;
const SIDE = NEAR * 2 + 1;
/** Per map, per tile: for each tile of the square NEAR around it, how many
 *  steps (steps(), a tile at a time, without leaving the square) a walker
 *  takes to get there, plus one; 0 where it can't. The ground never changes,
 *  so each is worked out once. */
const reachCache = new WeakMap<GameMap, Map<number, Uint8Array>>();

function reachFrom(map: GameMap, from: number): Uint8Array {
  let byTile = reachCache.get(map);
  if (!byTile) reachCache.set(map, (byTile = new Map()));
  const known = byTile.get(from);
  if (known) return known;
  const ox = from % map.w;
  const oy = (from - ox) / map.w;
  const reach = new Uint8Array(SIDE * SIDE);
  const queue = [from];
  reach[NEAR * SIDE + NEAR] = 1;
  while (queue.length) {
    const at = queue.shift()!;
    const ax = at % map.w;
    const ay = (at - ax) / map.w;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = ax + dx;
      const ny = ay + dy;
      if (nx < 0 || ny < 0 || nx >= map.w || ny >= map.h || Math.abs(nx - ox) > NEAR || Math.abs(ny - oy) > NEAR) continue;
      const k = (ny - oy + NEAR) * SIDE + (nx - ox + NEAR);
      if (reach[k] || !steps(map, 0, at, ny * map.w + nx)) continue;
      reach[k] = reach[(ay - oy + NEAR) * SIDE + (ax - ox + NEAR)] + 1;
      queue.push(ny * map.w + nx);
    }
  }
  byTile.set(from, reach);
  return reach;
}

/** The tile a walker on tile `from` gets to that is nearest point (x, y) (mm):
 *  the tile under the point when it can walk there straight, a tile at a time
 *  within NEAR tiles and in no more steps than the tiles between (a foot goes
 *  straight; the raised ground beside a stair's tread is three steps round by
 *  the top, not one), else the nearest it can so. */
function walkTo(map: GameMap, from: number, x: number, y: number): number {
  const ox = from % map.w;
  const oy = (from - ox) / map.w;
  const reach = reachFrom(map, from);
  const tx = Math.floor(x / 1000);
  const ty = Math.floor(y / 1000);
  const straight = (k: number, cx: number, cy: number): boolean => reach[k] > 0 && reach[k] - 1 <= Math.abs(cx - ox) + Math.abs(cy - oy);
  if (Math.abs(tx - ox) <= NEAR && Math.abs(ty - oy) <= NEAR && straight((ty - oy + NEAR) * SIDE + (tx - ox + NEAR), tx, ty)) return ty * map.w + tx;
  let best = from;
  let bestD = Infinity;
  for (let k = 0; k < reach.length; k++) {
    const cx = ox + (k % SIDE) - NEAR;
    const cy = oy + Math.floor(k / SIDE) - NEAR;
    if (!straight(k, cx, cy)) continue;
    // distance from the point to the tile's square
    const ex = Math.max(cx * 1000 - x, 0, x - (cx * 1000 + 1000));
    const ey = Math.max(cy * 1000 - y, 0, y - (cy * 1000 + 1000));
    const d = ex * ex + ey * ey;
    if (d < bestD) {
      bestD = d;
      best = cy * map.w + cx;
    }
  }
  return best;
}

/** Where a foot of a unit on tile `own` can come down nearest sim point
 *  (x, y) (mm), on open ground: the point itself on a tile the unit could
 *  walk to (as footY), else the nearest point of the nearest tile it could. */
export function footSpot(map: GameMap, x: number, y: number, own: number): [number, number] {
  const at = walkTo(map, own, x, y);
  if (at === Math.floor(y / 1000) * map.w + Math.floor(x / 1000)) return [x, y];
  const ax = at % map.w;
  const ay = (at - ax) / map.w;
  return [Math.min(Math.max(x, ax * 1000 + 10), ax * 1000 + 990), Math.min(Math.max(y, ay * 1000 + 10), ay * 1000 + 990)];
}

/** Height (metres) a unit stands at, drawn at sim point (x, y) in mm: partway
 *  up while it climbs a ladder or fire escape, else as standY. */
export function unitY(map: GameMap, unit: Unit, x: number, y: number): number {
  if (unit.climb > 0) return climberAt(map, unit)?.y ?? climbFloor(map, unit, Math.floor(unit.x / 1000), Math.floor(unit.y / 1000)) / 10;
  return standY(map, unit.layer, x, y);
}

/**
 * Height for a point on a route: roof tiles sit on their roof; a stair landing
 * is halfway up when the route goes on or off that roof from it.
 */
export function routeY(map: GameMap, x: number, y: number, prevRoof: number, nextRoof: number): number {
  if (!map.roof || !map.stair) return 0;
  const tx = Math.floor(x / 1000);
  const ty = Math.floor(y / 1000);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return 0;
  const i = ty * map.w + tx;
  const roof = map.roof[i];
  if (roof && (map.blocked[i] || (map.deck && map.deck[i]))) return floorAt(map, roof, tx, ty) / 10;
  const stair = map.stair[i];
  if (stair && (stair === prevRoof || stair === nextRoof) && isLadder(map, i, stair)) return floorAt(map, stair, tx, ty) / 20;
  return floorAt(map, 0, tx, ty) / 10;
}

/** The roof id a route point stands on (blocked roof tile or walkway deck), or 0. */
export function routeRoof(map: GameMap, x: number, y: number): number {
  if (!map.roof) return 0;
  const tx = Math.floor(x / 1000);
  const ty = Math.floor(y / 1000);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return 0;
  const i = ty * map.w + tx;
  return map.blocked[i] || (map.deck && map.deck[i]) ? map.roof[i] : 0;
}

/** Does the segment from (ax,ay,az) to just short of (bx,by,bz) pass through the box? */
export function segHitsBox(ax: number, ay: number, az: number, bx: number, by: number, bz: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
  let t0 = 0;
  let t1 = 0.97;
  const origin = [ax, ay, az];
  const direction = [bx - ax, by - ay, bz - az];
  const lo = [x0, y0, z0];
  const hi = [x1, y1, z1];
  for (let axis = 0; axis < 3; axis++) {
    if (Math.abs(direction[axis]) < 1e-9) {
      if (origin[axis] < lo[axis] || origin[axis] > hi[axis]) return false;
      continue;
    }
    let ta = (lo[axis] - origin[axis]) / direction[axis];
    let tb = (hi[axis] - origin[axis]) / direction[axis];
    if (ta > tb) [ta, tb] = [tb, ta];
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return false;
  }
  return true;
}
