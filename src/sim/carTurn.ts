// SPDX-License-Identifier: Apache-2.0
// Turning a car round where it can't drive round in one go (Chris, 2026-12-15:
// "the need to do K-turns or U-turns"). A car moves only along the way it
// faces, forward or back, and turns by steering, never more sharply than its
// full lock. planTurn searches the short moves such a car can make (a metre
// forward or back, on either lock or straight) for the shortest series that
// leaves it facing the way it has to go with room to drive off, keeping its
// body on open road. In a wide crossing that is a U-turn; in a street, a
// three-point turn, or more points where the street is narrow; with no room
// at all it backs up or pulls forward to where there is. Pure integer maths.

import { VEHICLE } from '#theme/content/vehicles.ts';
import { TILE, isRoad } from './map.ts';
import { ONE, cosDegrees, normalize } from './math.ts';
import type { World } from './world.ts';

/** How far inside its outline (mm) a car's body is checked against the road's
 *  edge as it drives; its plans keep PLAN_MARGIN further in, so a car that
 *  drives a plan a little off the line it was planned on still keeps to the road. */
const BODY_SLACK = 150;
export const PLAN_MARGIN = 100;
/** A car making planned moves is held to a body this much inside its usual
 *  check (mm, negative): its plans keep PLAN_MARGIN out, and between the two is
 *  room for the little it drives off its plan, and for a corner of the curb its
 *  plan's checks fell between. */
export const FOLLOW_MARGIN = -100;
/** ... and the drive step itself checks the moves as they are driven a little
 *  looser still (mm), so that where its checks fall between those of the
 *  plan's (each a few cm apart, FINE_STEP), a corner of the curb they skim
 *  never stops it. */
export const DRIVE_MARGIN = FOLLOW_MARGIN - 50;
/** How often (mm) a plan's first move, and the rest of a plan as it is taken
 *  up (driving.ts pathFits), are checked against FOLLOW_MARGIN. */
export const FINE_STEP = 50;
/** A car's plans keep its body this far (mm) from anyone on foot. */
const PEOPLE_CLEAR = 400;
/** Facings the search tells apart (every 15 degrees). */
const BINS = 24;
/** Position cells the search tells apart (mm). */
const CELL = 500;
/** A straight move's length (mm); each move is checked every SAMPLE_GAP or
 *  less along it (between two checks a curb corner can be skimmed by at most
 *  a few cm, well inside the room between PLAN_MARGIN and DRIVE_MARGIN). */
const ARC = 1000;
const SAMPLE_GAP = 460;
/** The search keeps within this far of where the car starts (mm), and looks
 *  at no more than MOST_NODES places. */
const REACH = 16000;
const MOST_NODES = 30000;
/** A car planning where it stands, as it drives, looks at no more than this
 *  many: a way round that takes more is not worth the pause in play (it looks
 *  again a second later, maybe from somewhere better). A crossing's own moves,
 *  worked out once, may look at up to MOST_NODES. */
export const LIVE_NODES = 8000;
/** planTurn looks for a sweep forward only where the way to go is within this
 *  many degrees of the way the car faces, among at most SWEEP_NODES places. */
const SWEEP_WITHIN = 120;
const SWEEP_NODES = 3000;
/** Costs, in tenths of a metre: a metre forward, a metre back, changing
 *  direction (stopping and starting), and turning the wheel to another place. */
const COST_FORWARD = 10;
const COST_BACK = 14;
const COST_GEAR = 25;
const COST_WHEEL = 1;
/** Done once facing within this many degrees of the way to go, with this much
 *  room straight ahead (mm). */
const DONE_WITHIN = 15;
const DONE_ROOM = 2000;
/** ... and within this far of the line it is to drive along (mm). */
const DONE_OFF = 600;

const DIRS: [number, number][] = [];
for (let k = 0; k < BINS; k++) DIRS.push([cosDegrees(k * (360 / BINS)), cosDegrees(90 - k * (360 / BINS))]);

function binOf(fx: number, fy: number): number {
  let best = 0;
  let bd = -Infinity;
  for (let k = 0; k < BINS; k++) {
    const d = fx * DIRS[k][0] + fy * DIRS[k][1];
    if (d > bd) {
      bd = d;
      best = k;
    }
  }
  return best;
}

/** Per map, 1 for each road tile (isRoad with the map: streets a park or a
 *  merged block closed are not road), worked out once: roads never change
 *  once the map is made, and the drive and planning checks look at it often. */
const roadMasks = new WeakMap<object, Uint8Array>();
function roadMask(map: World['map']): Uint8Array {
  let mask = roadMasks.get(map);
  if (!mask) {
    mask = new Uint8Array(map.w * map.h);
    for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) mask[y * map.w + x] = isRoad(x, y, map) ? 1 : 0;
    roadMasks.set(map, mask);
  }
  return mask;
}

/** A car at (x, y) facing (fx, fy) stands clear on the road: its four wheels
 *  and its middle on road tiles, and its body (corners and sides, a little inside its
 *  outline) clear of anything blocked (a parked car, a building) and inside
 *  the map. Its body may hang over the curb, as a real car's does. */
export function bodyFits(world: World, x: number, y: number, fx: number, fy: number): boolean {
  return bodyOff(world, x, y, fx, fy, true) === 0;
}

/** How many of a car's check points (bodyFits: four wheels and its middle,
 *  six points of its body) are off the road or on something blocked; with `first`, stops at the
 *  first; `margin` (mm) moves every point that much further out (or in). */
export function bodyOff(world: World, x: number, y: number, fx: number, fy: number, first = false, margin = 0): number {
  const map = world.map;
  const road = roadMask(map);
  const pts = checkPoints(margin);
  const w = map.w;
  let off = 0;
  for (let p = 0; p < pts.length; p += 3) {
    const a = pts[p];
    const b = pts[p + 1];
    const cx = x + Math.trunc((fx * a - fy * b) / ONE);
    const cy = y + Math.trunc((fy * a + fx * b) / ONE);
    const tx = Math.floor(cx / TILE);
    const ty = Math.floor(cy / TILE);
    if (tx < 0 || ty < 0 || tx >= w || ty >= map.h || (pts[p + 2] ? !road[ty * w + tx] : map.blocked[ty * w + tx])) {
      off++;
      if (first) return off;
    }
  }
  return off;
}

/** bodyOff's check points for a margin, along and across from the car's
 *  middle, and 1 for a point that must be on road (else clear of anything
 *  blocked): the four wheels and the middle first (the likeliest to be off,
 *  so a check that stops at the first finds it soonest), then the body's
 *  corners and sides. Worked out once for each margin and car size. */
let pointsMade: { size: number[]; byMargin: Map<number, number[]> } | null = null;
function checkPoints(margin: number): number[] {
  const m = pointsMade;
  if (!m || m.size[0] !== VEHICLE.length || m.size[1] !== VEHICLE.width || m.size[2] !== VEHICLE.wheelBase || m.size[3] !== VEHICLE.axleBack || m.size[4] !== VEHICLE.track) {
    pointsMade = { size: [VEHICLE.length, VEHICLE.width, VEHICLE.wheelBase, VEHICLE.axleBack, VEHICLE.track], byMargin: new Map() };
  }
  let pts = pointsMade!.byMargin.get(margin);
  if (!pts) {
    const hl = (VEHICLE.length >> 1) - BODY_SLACK + margin;
    const hw = (VEHICLE.width >> 1) - BODY_SLACK + margin;
    const front = VEHICLE.wheelBase - VEHICLE.axleBack + margin;
    const back = VEHICLE.axleBack + margin;
    const tw = (VEHICLE.track >> 1) + margin;
    // (its middle over the road too, so it never cuts across the corner of a
    // block with its wheels either side of the curb's corner)
    pts = [front, tw, 1, front, -tw, 1, -back, tw, 1, -back, -tw, 1, 0, 0, 1, hl, hw, 0, hl, -hw, 0, -hl, hw, 0, -hl, -hw, 0, 0, hw, 0, 0, -hw, 0];
    pointsMade!.byMargin.set(margin, pts);
  }
  return pts;
}

/** Whether (x, y) is within PEOPLE_CLEAR of the body of a car at (cx, cy)
 *  facing (fx, fy). */
function nearBody(cx: number, cy: number, fx: number, fy: number, x: number, y: number): boolean {
  const rx = x - cx;
  const ry = y - cy;
  return Math.abs(rx * fx + ry * fy) / ONE <= (VEHICLE.length >> 1) + PEOPLE_CLEAR && Math.abs(rx * fy - ry * fx) / ONE <= (VEHICLE.width >> 1) + PEOPLE_CLEAR;
}

/** carStep works its turn out in this many parts of the facing's unit. */
const TURN_FINE = 64;

/** Where a car ends up moving `step` mm (negative: back) on steering `steer`
 *  (ONE per metre) from (x, y) facing (fx, fy): it moves along its facing half
 *  way through the turn, then finishes turning (the drive step, driving.ts). */
export function carStep(x: number, y: number, fx: number, fy: number, step: number, steer: number): [number, number, number, number] {
  // (the turn in 1/TURN_FINE of the facing's own unit, rounded: whole units
  // would lose up to one a step, a degree or so over a long bend)
  const turn = Math.round((step * steer * TURN_FINE) / 1000);
  const half = Math.round(turn / 2);
  const fine = ONE * TURN_FINE;
  const [hx, hy] = normalize(fx - Math.round((fy * half) / fine), fy + Math.round((fx * half) / fine));
  const [nfx, nfy] = normalize(fx - Math.round((fy * turn) / fine), fy + Math.round((fx * turn) / fine));
  // the rear axle moves along the way the car faces (only the front wheels
  // steer); the middle of the car is axleBack in front of it
  const a = VEHICLE.axleBack;
  const rx = x - Math.trunc((fx * a) / ONE) + Math.trunc((hx * step) / ONE);
  const ry = y - Math.trunc((fy * a) / ONE) + Math.trunc((hy * step) / ONE);
  return [rx + Math.trunc((nfx * a) / ONE), ry + Math.trunc((nfy * a) / ONE), nfx, nfy];
}

/** The moves (gear 1 or -1, steering, mm, three numbers each) that turn the car
 *  to face (gx, gy) (length ONE) with room to drive off, the shortest by
 *  distance with a cost for each change of direction; null if there is none
 *  within REACH. Each move's path keeps the whole body on open road. */
export function planTurn(world: World, x0: number, y0: number, fx0: number, fy0: number, gx: number, gy: number, lx = x0, ly = y0, onLine = false, avoid: number[] = [], most = MOST_NODES): number[] | null {
  // One sweep forward where there is room, steering as it goes (a corner
  // driven round); else in goes, forward and back, each go one arc on one lock
  // set while it stands (Chris, 2026-12-21: "Wheels should be turned before
  // the car moves to get the tightest arc throughout the whole forward or
  // backward movement"). A sweep is looked for only where the way to go is
  // within SWEEP_WITHIN degrees of the way it faces (further round, a street
  // has no room to sweep in, and the search would only use up its places).
  if (fx0 * gx + fy0 * gy >= cosDegrees(SWEEP_WITHIN) * ONE) {
    const sweep = searchMoves(world, x0, y0, fx0, fy0, gx, gy, lx, ly, onLine, avoid, Math.min(most, SWEEP_NODES), false);
    if (sweep) return sweep;
  }
  return searchMoves(world, x0, y0, fx0, fy0, gx, gy, lx, ly, onLine, avoid, most, true);
}

/** planTurn's search: with `goes`, moves forward and back, each go (a run of
 *  moves one way) one move kind kept throughout (straight or full lock; no
 *  half lock); without, forward moves only, any lock, changing as it goes. */
function searchMoves(world: World, x0: number, y0: number, fx0: number, fy0: number, gx: number, gy: number, lx: number, ly: number, onLine: boolean, avoid: number[], most: number, goes: boolean): number[] | null {
  // people on foot to keep clear of (x y each), less any already that close
  // to it where it stands (nothing it does keeps clear of them)
  const keep: number[] = [];
  for (let k = 0; k < avoid.length; k += 2) if (!nearBody(x0, y0, fx0, fy0, avoid[k], avoid[k + 1])) keep.push(avoid[k], avoid[k + 1]);
  const moves = movesFor();
  const within = cosDegrees(DONE_WITHIN);
  const span = Math.floor(REACH / CELL);
  const side = 2 * span + 1;
  const xs: number[] = [x0];
  const ys: number[] = [y0];
  const parent: number[] = [-1];
  const via: number[] = [-1];
  const costs: number[] = [0];
  // The lattice is turned to the car's own facing, so each node is a pose the
  // car really reaches by the moves to it (no rounding to the nearest facing,
  // which would leave it driving a little off the path it planned)
  const b0 = binOf(fx0, fy0);
  const rc = Math.trunc((fx0 * DIRS[b0][0] + fy0 * DIRS[b0][1]) / ONE);
  const rs = Math.trunc((DIRS[b0][0] * fy0 - DIRS[b0][1] * fx0) / ONE);
  const turnX = (x: number, y: number): number => Math.trunc((x * rc - y * rs) / ONE);
  const turnY = (x: number, y: number): number => Math.trunc((x * rs + y * rc) / ONE);
  const bins: number[] = [b0];
  const best = new Map<number, number>();
  // (in goes, a place is told apart by the move it got there by too: what it
  // may do next depends on it)
  const kinds = moves.length + 1;
  const keyOf = (x: number, y: number, bin: number, last: number): number => {
    const rx = Math.floor((x - x0) / CELL) + span;
    const ry = Math.floor((y - y0) / CELL) + span;
    if (rx < 0 || ry < 0 || rx >= side || ry >= side) return -1;
    const at = (rx * side + ry) * BINS + bin;
    return goes ? at * kinds + last + 1 : at;
  };
  best.set(keyOf(x0, y0, bins[0], -1), 0);
  // a car already a little over the road's edge (brushing the curb) may move
  // off it: from where it starts its first move may go no further off (as the
  // drive step allows, driving.ts moveCar)
  const startOff = bodyOff(world, x0, y0, fx0, fy0, false, PLAN_MARGIN);
  // (the executor holds a car making planned moves to FOLLOW_MARGIN)
  const startOn = bodyOff(world, x0, y0, fx0, fy0, false, FOLLOW_MARGIN);
  // the facing at a node: its facing on the lattice, turned as the start is
  const fxOf = (n: number): number => (n === 0 ? fx0 : turnX(DIRS[bins[n]][0], DIRS[bins[n]][1]));
  const fyOf = (n: number): number => (n === 0 ? fy0 : turnY(DIRS[bins[n]][0], DIRS[bins[n]][1]));
  // A* toward the goal: at least the arc its full lock needs to come round to
  // the goal's facing, and at least the way to the line, at a forward metre's cost
  // (the goal's facing in the lattice's own turn)
  const goalBin = binOf(Math.trunc((gx * rc + gy * rs) / ONE), Math.trunc((gy * rc - gx * rs) / ONE));
  const perBin = Math.floor((VEHICLE.turnRadius * 2618 * COST_FORWARD) / 10000000);
  const guess = (n: number): number => {
    let db = Math.abs(bins[n] - goalBin);
    if (db > BINS / 2) db = BINS - db;
    const turnCost = Math.max(0, db - 2) * perBin;
    const off = onLine ? Math.max(0, Math.abs(Math.trunc(((xs[n] - lx) * gy - (ys[n] - ly) * gx) / ONE)) - DONE_OFF) : 0;
    return Math.max(turnCost, Math.floor((off * COST_FORWARD) / 1000));
  };
  const buckets: number[][] = [];
  buckets[guess(0)] = [0];
  const done = (n: number): boolean => {
    const fx = fxOf(n);
    const fy = fyOf(n);
    if (fx * gx + fy * gy < within * ONE) return false;
    // on the line through (lx, ly) along (gx, gy), where asked
    if (onLine && Math.abs(Math.trunc(((xs[n] - lx) * gy - (ys[n] - ly) * gx) / ONE)) > DONE_OFF) return false;
    // room to drive off straight ahead
    for (let s = 500; s <= DONE_ROOM; s += 500) if (bodyOff(world, xs[n] + Math.trunc((fx * s) / ONE), ys[n] + Math.trunc((fy * s) / ONE), fx, fy, true, PLAN_MARGIN)) return false;
    return true;
  };
  for (let c = 0; c < buckets.length; c++) {
    const bucket = buckets[c];
    if (!bucket) continue;
    for (let b = 0; b < bucket.length; b++) {
      const n = bucket[b];
      if (costs[n] + guess(n) !== c) continue;
      const g0 = costs[n];
      if (done(n)) return pathTo(n, parent, via, moves);
      if (xs.length >= most) return null;
      const lastMove = via[n];
      for (let m = 0; m < moves.length; m++) {
        const move = moves[m];
        if (goes) {
          // each go one arc: on full lock or straight, kept until it stops
          // to go the other way
          if (Math.abs(move.notch) === 1) continue;
          if (lastMove >= 0 && moves[lastMove].gear === move.gear && lastMove !== m) continue;
        } else if (move.gear < 0) continue;
        let x = xs[n];
        let y = ys[n];
        let ok = true;
        // the move's path from this facing, worked out once, turned as the
        // start is; from the start it may go no further off the road than it is
        // (brushing the curb), anywhere else it keeps to open road
        const path = move.paths[bins[n]];
        // (and from the start, no further off by the drive step's own measure)
        let off = n === 0 ? startOff : 0;
        let on = startOn;
        for (let k = 0; k < move.sub && ok; k++) {
          const px = x + turnX(path[k * 4], path[k * 4 + 1]);
          const py = y + turnY(path[k * 4], path[k * 4 + 1]);
          const pfx = turnX(path[k * 4 + 2], path[k * 4 + 3]);
          const pfy = turnY(path[k * 4 + 2], path[k * 4 + 3]);
          const now = bodyOff(world, px, py, pfx, pfy, off === 0, PLAN_MARGIN);
          ok = now <= off;
          off = now;
          for (let p = 0; ok && p < keep.length; p += 2) ok = !nearBody(px, py, pfx, pfy, keep[p], keep[p + 1]);
        }
        // from the start, also no further off by the measure the drive step
        // holds it to, checked finely along the move from its true pose
        if (ok && n === 0) {
          let [sx, sy, sfx, sfy] = [x0, y0, fx0, fy0];
          for (let s = 0; s < move.length && ok; s += FINE_STEP) {
            [sx, sy, sfx, sfy] = carStep(sx, sy, sfx, sfy, move.gear * Math.min(FINE_STEP, move.length - s), move.steer);
            const nowOn = bodyOff(world, sx, sy, sfx, sfy, false, FOLLOW_MARGIN);
            ok = nowOn <= on;
            on = nowOn;
          }
        }
        if (!ok) continue;
        const ex = path[(move.sub - 1) * 4];
        const ey = path[(move.sub - 1) * 4 + 1];
        x += turnX(ex, ey);
        y += turnY(ex, ey);
        const bin = move.endBin[bins[n]];
        const key = keyOf(x, y, bin, m);
        if (key < 0) continue;
        let cost = g0 + Math.floor(((move.gear > 0 ? COST_FORWARD : COST_BACK) * move.length) / 1000);
        if (lastMove >= 0) {
          const last = moves[lastMove];
          if (last.gear !== move.gear) cost += COST_GEAR;
          else if (last.notch !== move.notch) cost += COST_WHEEL * Math.abs(last.notch - move.notch);
        } else if (move.gear < 0) cost += COST_GEAR;
        const had = best.get(key);
        if (had !== undefined && had <= cost) continue;
        best.set(key, cost);
        const id = xs.length;
        xs.push(x);
        ys.push(y);
        parent.push(n);
        via.push(m);
        costs.push(cost);
        bins.push(bin);
        (buckets[cost + guess(id)] ??= []).push(id);
      }
    }
  }
  return null;
}

/** One move the search tries: gear, steering (and its notch, -2 to 2: full
 *  lock, half, straight), length (mm: a lock or half-lock move turns the car
 *  exactly one facing of the lattice, 15 degrees), and for each facing of the
 *  lattice its path (`sub` poses, x y fx fy from where it starts, the last
 *  where it ends) and the facing it ends on. */
interface Move {
  gear: number;
  steer: number;
  notch: number;
  length: number;
  sub: number;
  paths: number[][];
  endBin: number[];
}

let movesMade: { radius: number; axle: number; moves: Move[] } | null = null;

function movesFor(): Move[] {
  if (movesMade && movesMade.radius === VEHICLE.turnRadius && movesMade.axle === VEHICLE.axleBack) return movesMade.moves;
  const lock = Math.floor((ONE * 1000) / Math.max(1, VEHICLE.turnRadius));
  const half = lock >> 1;
  // a full-lock move as long as turns 15 degrees, a half-lock one twice that
  const arc = Math.floor((VEHICLE.turnRadius * 2618) / 10000);
  const kinds: [number, number, number, number][] = [
    [1, 0, 0, ARC],
    [1, half, 1, 2 * arc],
    [1, -half, -1, 2 * arc],
    [1, lock, 2, arc],
    [1, -lock, -2, arc],
    [-1, 0, 0, ARC],
    [-1, lock, 2, arc],
    [-1, -lock, -2, arc],
  ];
  const moves = kinds.map(([gear, steer, notch, length]): Move => {
    const paths: number[][] = [];
    const endBin: number[] = [];
    const sub = Math.max(1, Math.ceil(length / SAMPLE_GAP));
    for (let k = 0; k < BINS; k++) {
      let [x, y, fx, fy] = [0, 0, DIRS[k][0], DIRS[k][1]];
      const path: number[] = [];
      for (let s = 0; s < sub; s++) {
        // (the last step takes it to the move's end, whatever was rounded off)
        const step = s < sub - 1 ? Math.trunc(length / sub) : length - (sub - 1) * Math.trunc(length / sub);
        [x, y, fx, fy] = carStep(x, y, fx, fy, gear * step, steer);
        path.push(x, y, fx, fy);
      }
      paths.push(path);
      endBin.push(binOf(fx, fy));
    }
    return { gear, steer, notch, length, sub, paths, endBin };
  });
  movesMade = { radius: VEHICLE.turnRadius, axle: VEHICLE.axleBack, moves };
  return moves;
}

/** The moves from the start to node `n`, runs of the same move joined. */
function pathTo(n: number, parent: number[], via: number[], moves: Move[]): number[] {
  const steps: number[] = [];
  for (let at = n; parent[at] >= 0; at = parent[at]) steps.unshift(via[at]);
  const out: number[] = [];
  for (const m of steps) {
    const { gear, steer, length } = moves[m];
    const last = out.length - 3;
    if (last >= 0 && out[last] === gear && out[last + 1] === steer) out[last + 2] += length;
    else out.push(gear, steer, length);
  }
  return out;
}
