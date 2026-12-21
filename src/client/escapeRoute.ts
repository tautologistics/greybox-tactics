// SPDX-License-Identifier: Apache-2.0
// Where a climber is on a ladder or fire escape, in metres, for drawing. The
// sim only keeps how far along the climb a unit is (Unit.climb) and its height
// (escapeHeight); the shape of a fire escape against its wall, and the way up
// it, are laid out here, the same for its drawing (stairs.ts) and its climbers.

import { LADDERS } from '#theme/content/world.ts';
import { climbTicks, escapeAt, type Escape, type GameMap, type Unit } from '../sim/index.ts';

/** A fire escape across, out from its wall (m): its platforms' depth; the
 *  middle of the lane next to the wall and of the outer one, where flights go
 *  in turn; the plane of a ladder's rails, and where its climber's hips are. */
export const ESCAPE_DEPTH = 1.6;
export const INNER_LANE = 0.4;
export const OUTER_LANE = 1.2;
export const LADDER_PLANE = 0.1;
export const ON_LADDER = 0.52;
/** Along the wall (m, from the landing's middle): where every flight's near
 *  end is, and how far short of the far end its far end stops (room to turn). */
export const FLIGHT_NEAR = 0.2;
export const FLIGHT_SHORT = 1.2;
/** Each step's rise on a flight, about (m). */
export const TREAD_RISE = 0.2;

/** A lane and its run along the wall for flight `f` (1 = the first, from the
 *  top of the ladder): odd ones out along the outer lane, even ones back along
 *  the inner one, ending by the roof. */
export function flightRun(escape: Escape, f: number): { o: number; from: number; to: number } {
  const far = escape.width - FLIGHT_SHORT;
  return f % 2 ? { o: OUTER_LANE, from: FLIGHT_NEAR, to: far } : { o: INNER_LANE, from: far, to: FLIGHT_NEAR };
}

/** A point on a climb: across the wall `s`, out from it `o`, height `y` (m
 *  above the ground at the landing), and what it's doing there. */
export interface RoutePoint {
  s: number;
  o: number;
  y: number;
  /** On the ladder; stepping round on a platform; up or down a flight. */
  mode: 'ladder' | 'turn' | 'flight';
  /** The flight (1 = first) being turned onto or climbed; 0 on the ladder. */
  flight: number;
}

/** Where a climber `pos` ticks from the bottom of fire escape `escape` is (as
 *  escapeHeight, but in metres and along the way). */
export function escapeRoute(escape: Escape, pos: number): RoutePoint {
  const { stops, at } = escape;
  const last = at[at.length - 1];
  const p = Math.max(0, Math.min(last, pos));
  if (p <= at[1]) return { s: 0, o: ON_LADDER, y: (stops[1] * p) / at[1] / 10, mode: 'ladder', flight: 0 };
  let k = 1;
  while (k < at.length - 2 && p > at[k + 1]) k++;
  // flight k, from stop k to stop k + 1: first round from where the last one left off
  const run = flightRun(escape, k);
  const prev = k === 1 ? { s: 0, o: ON_LADDER } : (() => {
    const before = flightRun(escape, k - 1);
    return { s: before.to, o: before.o };
  })();
  const turnEnd = at[k] + LADDERS.turnTicks;
  if (p <= turnEnd) {
    const t = (p - at[k]) / LADDERS.turnTicks;
    return { s: prev.s + (run.from - prev.s) * t, o: prev.o + (run.o - prev.o) * t, y: stops[k] / 10, mode: 'turn', flight: k };
  }
  const t = (p - turnEnd) / (at[k + 1] - turnEnd);
  return { s: run.from + (run.to - run.from) * t, o: run.o, y: (stops[k] + (stops[k + 1] - stops[k]) * t) / 10, mode: 'flight', flight: k };
}

/** The platforms' ends along the wall (m, from the landing's middle). */
export const PLATFORM_FROM = -0.45;
export function platformTo(escape: Escape): number {
  return escape.width - 0.55;
}

/** Flight `f`'s treads: its run, its low end's height and rise (m above the
 *  ground at the landing), how many steps up (`steps`, of about TREAD_RISE
 *  each), each tread's depth along the run, and which way the run goes (+1,
 *  -1 along the wall). Tread i (0 to steps) is flat at low + rise x i / steps
 *  from i - 1/2 to i + 1/2 treads along the run: tread 0 is the platform it
 *  leaves from, tread `steps` the one it comes up to. The drawing (stairs.ts)
 *  and the feet (escapeFloor) both read it from here. */
export function flightTreads(escape: Escape, f: number): { o: number; from: number; to: number; low: number; rise: number; steps: number; depth: number; way: number } {
  const run = flightRun(escape, f);
  const low = escape.stops[f] / 10;
  const rise = (escape.stops[f + 1] - escape.stops[f]) / 10;
  const steps = Math.max(1, Math.round(rise / TREAD_RISE));
  return { ...run, low, rise, steps, depth: Math.abs(run.to - run.from) / steps, way: run.to > run.from ? 1 : -1 };
}

/** The step under a point `s` along flight `f`'s run (m above the ground at
 *  the landing): treads of about TREAD_RISE each, flat beyond its ends. */
export function flightStep(escape: Escape, f: number, s: number): number {
  const t = flightTreads(escape, f);
  const along = Math.max(0, Math.min(1, (s - t.from) / (t.to - t.from)));
  return t.low + (t.rise * Math.min(t.steps, Math.floor(along * t.steps + 0.5))) / t.steps;
}

/** Stop `k`'s square at the end of the lane the flight below came up (at the
 *  first stop, the top of the drop ladder): its lane `o` and its ends along
 *  the wall. It starts where that flight's top tread starts, so the square and
 *  the tread are one floor at one height. */
export function arrivalSquare(escape: Escape, k: number): { o: number; a: number; b: number } {
  if (k <= 1) return { o: INNER_LANE, a: PLATFORM_FROM, b: FLIGHT_NEAR + 0.35 };
  const t = flightTreads(escape, k - 1);
  const edge = t.to - (t.way * t.depth) / 2;
  return t.way > 0 ? { o: t.o, a: edge, b: platformTo(escape) } : { o: t.o, a: PLATFORM_FROM, b: edge };
}

/** How far above the body's floor a foot may find the floor it stands on (m). */
const FOOT_REACH = 0.75;

/**
 * The floor of fire escape `escape` under a point `s` along the wall and `o`
 * out from it (m above the ground at the landing), for someone whose body is
 * at `near`: of every floor there (a platform, the square at a lane's end, a
 * flight's tread, as stairs.ts draws them), the highest the foot could stand
 * on, no more than FOOT_REACH above the body. Read from the escape's shape
 * alone, the same wherever the climber is in its climb (on a flight, turning
 * on a platform, between the two), so a foot never finds one floor one frame
 * and another the next under the same spot (Chris's recordings, 2026-12-21:
 * the long step onto a platform and dips).
 */
export function escapeFloor(escape: Escape, s: number, o: number, near: number): number {
  const lane = o < ESCAPE_DEPTH / 2 ? INNER_LANE : OUTER_LANE;
  const at = Math.max(PLATFORM_FROM, Math.min(platformTo(escape), s));
  const last = escape.stops.length - 1;
  let best = -Infinity;
  let lowest = Infinity;
  const consider = (h: number): void => {
    lowest = Math.min(lowest, h);
    if (h <= near + FOOT_REACH && h > best) best = h;
  };
  for (let k = 1; k <= last; k++) {
    if (k < last && flightRun(escape, k).o === lane) consider(escape.stops[k] / 10);
    const square = arrivalSquare(escape, k);
    if (square.o === lane && at >= square.a - 1e-6 && at <= square.b + 1e-6) consider(escape.stops[k] / 10);
  }
  for (let f = 1; f < last; f++) {
    const t = flightTreads(escape, f);
    if (t.o === lane && at >= Math.min(t.from, t.to) - 1e-6 && at <= Math.max(t.from, t.to) + 1e-6) consider(flightStep(escape, f, at));
  }
  if (best > -Infinity) return best;
  return lowest < Infinity ? lowest : near;
}

/** The direction from a landing to the building wall its ladder or escape
 *  climbs (the neighbour that is its roof). */
export function wallOf(map: GameMap, landing: number): [number, number] {
  const escape = escapeAt(map, landing);
  if (escape) return [escape.wx, escape.wy];
  const layer = map.stair ? map.stair[landing] : 0;
  const x = landing % map.w;
  const y = (landing - x) / map.w;
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx >= 0 && ny >= 0 && nx < map.w && ny < map.h && map.roof && map.roof[ny * map.w + nx] === layer && map.blocked[ny * map.w + nx]) return [dx, dy];
  }
  return [0, -1];
}

/** A unit on a ladder or fire escape, as drawn. */
export interface Climber {
  /** World point (m) of its feet (hips over them), and the ground at the landing. */
  x: number;
  y: number;
  z: number;
  ground: number;
  /** The way it faces: into the wall on a ladder, the way it goes otherwise. */
  yaw: number;
  mode: RoutePoint['mode'];
  flight: number;
  /** Towards the wall, unit (x, z). */
  wx: number;
  wz: number;
  /** On a ladder: the foot of its rails on the wall (world, m), and how far
   *  up it the climber has risen. */
  ladderX: number;
  ladderZ: number;
  risen: number;
  /** The fire escape, if it is on one (for the step under each foot). */
  escape?: Escape;
}

/** Where a climbing unit is drawn, `alpha` of the way from the last sim tick
 *  to this one; null when it isn't climbing. */
export function climberAt(map: GameMap, unit: Unit, alpha = 1): Climber | null {
  if (unit.climb <= 0) return null;
  const tx = Math.floor(unit.x / 1000);
  const ty = Math.floor(unit.y / 1000);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return null;
  const landing = ty * map.w + tx;
  const ticks = climbTicks(map, landing);
  if (!ticks || !map.stair || !map.stair[landing]) return null;
  // eased between ticks: last tick it was a step back the way it is going
  const dir = Math.sign(unit.climbTo - unit.climb);
  const pos = Math.max(0, Math.min(ticks, unit.climb - 1 - dir * (1 - alpha)));
  const ground = map.ground ? map.ground[landing] / 10 : 0;
  const escape = escapeAt(map, landing);
  const [wx, wz] = wallOf(map, landing);
  const ax = escape ? escape.ax : -wz;
  const az = escape ? escape.ay : wx;
  let point: RoutePoint;
  if (escape) {
    point = escapeRoute(escape, pos);
    // stopped at the top of the ladder: stood on the platform by the first flight
    if (!dir && point.mode === 'ladder' && pos >= escape.at[1]) point = escapeRoute(escape, escape.at[1] + LADDERS.turnTicks);
  } else {
    const top = (map.level ? map.level[landing] : map.roofs![map.stair[landing] - 1].height) / 10 - ground;
    point = { s: 0, o: ON_LADDER, y: (top * pos) / ticks, mode: 'ladder', flight: 0 };
  }
  const cx = tx + 0.5;
  const cz = ty + 0.5;
  const toWorld = (s: number, o: number): [number, number] => [cx + wx * (0.5 - o) + ax * s, cz + wz * (0.5 - o) + az * s];
  const [x, z] = toWorld(point.s, point.o);
  const [ladderX, ladderZ] = toWorld(0, LADDER_PLANE);
  let yaw = Math.atan2(wx, wz);
  if (point.mode !== 'ladder' && escape) {
    // the way it goes: along the flight, or round from one lane to the next
    const ahead = escapeRoute(escape, pos + Math.max(0.5, Math.abs(dir)) * (dir < 0 ? -1 : 1));
    const [nx, nz] = toWorld(ahead.s, ahead.o);
    if (Math.hypot(nx - x, nz - z) > 1e-4) yaw = Math.atan2(nx - x, nz - z);
  }
  return { x, y: ground + point.y, z, ground, yaw, mode: point.mode, flight: point.flight, wx, wz, ladderX, ladderZ, risen: point.y, escape };
}

/** Height (m) of the floor under world point (fx, fz) for a climber on a
 *  fire escape (escapeFloor); its own height on a ladder. */
export function climberFloor(map: GameMap, climber: Climber, fx: number, fz: number): number {
  const escape = climber.escape;
  if (!escape || climber.mode === 'ladder') return climber.y;
  const lx = escape.landing % map.w;
  const ly = (escape.landing - lx) / map.w;
  const s = (fx - (lx + 0.5)) * escape.ax + (fz - (ly + 0.5)) * escape.ay;
  // out from the wall: the wall's face is half a tile from the landing's middle
  const o = 0.5 - ((fx - (lx + 0.5)) * escape.wx + (fz - (ly + 0.5)) * escape.wy);
  return climber.ground + escapeFloor(escape, s, o, climber.y - climber.ground);
}
