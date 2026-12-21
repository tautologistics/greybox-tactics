// SPDX-License-Identifier: Apache-2.0
// Driving: planning a route for a car the squad drives, picking random turns
// for traffic, and the per-tick step that moves every car along its lane,
// stops it for people and cars ahead, and turns it away from trouble.

import { EVENT_KINDS } from '#theme/content/events.ts';
import { TRAFFIC_HABITS, VEHICLE } from '#theme/content/vehicles.ts';
import { DRIVE_MARGIN, FINE_STEP, FOLLOW_MARGIN, LIVE_NODES, bodyFits, bodyOff, carStep, planTurn } from './carTurn.ts';
import { ROAD_WIDTH, TILE, isRoad } from './map.ts';
import { ONE, dist, isqrt, normalize } from './math.ts';
import { nextInt } from './rng.ts';
import { BLOCK_MM, HEADING_DX, HEADING_DY, ROAD_MIDDLE_MM, hasNode, laneCentre, linkOpen, nextNode, roadNodes, straightOpen, turnPoints } from './roadNetwork.ts';
import { CAR_ORDINARY, DRIVEN, PARKED, TRAFFIC, type Vehicle } from './vehicle.ts';
import type { World } from './world.ts';

/** Plan a drive along the roads to the road point nearest (tx, ty). False if there is no road. */
export function planDrive(world: World, car: Vehicle, tx: number, ty: number): boolean {
  const [columns, rows] = roadNodes(world.map);
  if (columns < 2 || rows < 2) return false;
  // where the target lands on the road grid
  let bk = 0;
  let bkd = Infinity;
  for (let col = 0; col < columns; col++) {
    const offset = Math.abs(tx - (col * BLOCK_MM + 3000));
    if (offset < bkd) {
      bkd = offset;
      bk = col;
    }
  }
  let bl = 0;
  let bld = Infinity;
  for (let row = 0; row < rows; row++) {
    const offset = Math.abs(ty - (row * BLOCK_MM + 3000));
    if (offset < bld) {
      bld = offset;
      bl = row;
    }
  }
  // the nearer of the two streets, unless that stretch is closed
  const pick = (vert: boolean): [number, number, number] | null => {
    const road = vert ? bk : bl;
    const along = vert ? Math.max(ROAD_MIDDLE_MM, Math.min((rows - 1) * BLOCK_MM + ROAD_MIDDLE_MM, ty)) : Math.max(ROAD_MIDDLE_MM, Math.min((columns - 1) * BLOCK_MM + ROAD_MIDDLE_MM, tx));
    const seg = Math.max(0, Math.min((vert ? rows : columns) - 2, Math.floor(along / BLOCK_MM)));
    const open = vert ? linkOpen(world, road, seg, 2) : linkOpen(world, seg, road, 1);
    return open ? [road, along, seg] : null;
  };
  let tVert = bkd <= bld;
  let got = pick(tVert) ?? pick(!tVert);
  if (got && !pick(tVert)) tVert = !tVert;
  if (!got) {
    // both closed (a park): stop at the nearest crossing that still has a way out
    let bn: [number, number, boolean, number] | null = null;
    let bnd = Infinity;
    for (let row = 0; row < rows; row++)
      for (let col = 0; col < columns; col++) {
        const distance = dist(tx, ty, col * BLOCK_MM + ROAD_MIDDLE_MM, row * BLOCK_MM + ROAD_MIDDLE_MM);
        if (distance >= bnd) continue;
        for (let heading = 0; heading < 4; heading++) {
          if (!linkOpen(world, col, row, heading)) continue;
          const vert = (heading & 1) === 0;
          bn = [col, row, vert, vert ? (heading === 2 ? row : row - 1) : heading === 1 ? col : col - 1];
          bnd = distance;
          break;
        }
      }
    if (!bn) return false;
    tVert = bn[2];
    got = [tVert ? bn[0] : bn[1], tVert ? bn[1] * BLOCK_MM + ROAD_MIDDLE_MM : bn[0] * BLOCK_MM + ROAD_MIDDLE_MM, bn[3]];
  }
  const [tRoad, tAlong, tSeg] = got;
  // where the car is: on the road its body lies along
  const vVert = Math.abs(car.fy) >= Math.abs(car.fx);
  const cRoad = vVert ? Math.max(0, Math.min(columns - 1, Math.floor(car.x / BLOCK_MM))) : Math.max(0, Math.min(rows - 1, Math.floor(car.y / BLOCK_MM)));
  const cAlong = vVert ? car.y : car.x;
  const route: number[] = [];
  const at = (vert: boolean, onRoad: number, heading: number, alongMm: number): void => {
    if (vert) route.push(laneCentre(onRoad, heading), alongMm);
    else route.push(alongMm, laneCentre(onRoad, heading));
  };
  if (vVert === tVert && cRoad === tRoad && straightOpen(world, vVert, cRoad, cAlong, tAlong)) {
    const heading = vVert ? (tAlong < cAlong ? 0 : 2) : tAlong < cAlong ? 3 : 1;
    at(vVert, cRoad, heading, cAlong);
    at(vVert, cRoad, heading, tAlong);
    return setRoute(car, route, heading);
  }
  // breadth-first over crossings from the node ahead each way the car can face
  const ends: [number, number][] = tVert
    ? [
        [tRoad, tSeg],
        [tRoad, tSeg + 1],
      ]
    : [
        [tSeg, tRoad],
        [tSeg + 1, tRoad],
      ];
  let best: { cost: number; h0: number; path: [number, number][]; hf: number } | null = null;
  // Set off the way the car faces: a car only turns round by steering (a
  // three-point turn in a street, carTurn.ts), so a route starting behind it
  // costs that turn. Behind it only if there is no way on ahead.
  const facing = Math.abs(car.fy) >= Math.abs(car.fx) ? (car.fy < 0 ? 0 : 2) : car.fx > 0 ? 1 : 3;
  const starts = vVert === ((facing & 1) === 0) ? [facing, (facing + 2) & 3] : vVert ? [0, 2] : [1, 3];
  for (const h0 of starts) {
    if (best && h0 !== starts[0]) break;
    const sx = vVert ? laneCentre(cRoad, h0) : cAlong;
    const sy = vVert ? cAlong : laneCentre(cRoad, h0);
    const start = nextNode(world, sx, sy, h0);
    if (!start) continue;
    const c0 = vVert ? Math.abs(cAlong - (start[1] * BLOCK_MM + ROAD_MIDDLE_MM)) : Math.abs(cAlong - (start[0] * BLOCK_MM + ROAD_MIDDLE_MM));
    const prev = new Int32Array(columns * rows).fill(-2);
    const hops = new Int32Array(columns * rows).fill(-1);
    const queue = [start[1] * columns + start[0]];
    prev[queue[0]] = -1;
    hops[queue[0]] = 0;
    for (let qi = 0; qi < queue.length; qi++) {
      const node = queue[qi];
      const col = node % columns;
      const row = (node - col) / columns;
      for (let heading = 0; heading < 4; heading++) {
        const k2 = col + HEADING_DX[heading];
        const l2 = row + HEADING_DY[heading];
        if (!linkOpen(world, col, row, heading)) continue;
        const n2 = l2 * columns + k2;
        if (prev[n2] !== -2) continue;
        prev[n2] = node;
        hops[n2] = hops[node] + 1;
        queue.push(n2);
      }
    }
    for (const [ek, el] of ends) {
      const node = el * columns + ek;
      if (hops[node] < 0) continue;
      const eAlong = tVert ? el * BLOCK_MM + ROAD_MIDDLE_MM : ek * BLOCK_MM + ROAD_MIDDLE_MM;
      const cost = c0 + hops[node] * BLOCK_MM + Math.abs(tAlong - eAlong);
      if (best && cost >= best.cost) continue;
      const path: [number, number][] = [];
      for (let back = node; back >= 0; back = prev[back]) path.unshift([back % columns, (back - (back % columns)) / columns]);
      const hf = tVert ? (tAlong < eAlong ? 0 : 2) : tAlong < eAlong ? 3 : 1;
      best = { cost, h0, path, hf };
    }
  }
  if (!best) return false;
  at(vVert, cRoad, best.h0, cAlong);
  const dirTo = (from: [number, number], to: [number, number]): number =>
    to[1] < from[1] ? 0 : to[0] > from[0] ? 1 : to[1] > from[1] ? 2 : 3;
  for (let i = 0; i < best.path.length; i++) {
    const hin = i === 0 ? best.h0 : dirTo(best.path[i - 1], best.path[i]);
    const hout = i === best.path.length - 1 ? best.hf : dirTo(best.path[i], best.path[i + 1]);
    route.push(...turnPoints(best.path[i][0], best.path[i][1], hin, hout));
  }
  at(tVert, tRoad, best.hf, tAlong);
  return setRoute(car, route, best.hf);
}

export function setRoute(car: Vehicle, route: number[], heading: number): boolean {
  car.route = route;
  car.ri = 0;
  car.heading = heading;
  car.wait = 0;
  // a new route: any turn it was part way through is dropped (the driver
  // plans afresh from where it stands)
  car.turnPlan = [];
  car.turnIdx = 0;
  car.turnAt = 0;
  car.turnRetry = 0;
  car.turnStall = 0;
  car.turnSkip = -1;
  return true;
}

/** Traffic: on to the next crossing, picking a way out of it. */
export function planTraffic(world: World, car: Vehicle): void {
  let node = nextNode(world, car.x, car.y, car.heading);
  // turned round inside a crossing whose street ahead is closed: choose at this crossing
  if (node && !linkOpen(world, node[0] - HEADING_DX[car.heading], node[1] - HEADING_DY[car.heading], car.heading)) {
    const here: [number, number] = [node[0] - HEADING_DX[car.heading], node[1] - HEADING_DY[car.heading]];
    node = hasNode(world, here[0], here[1]) ? here : null;
  }
  const back = (car.heading + 2) & 3;
  if (!node) {
    // dead end: turn round where it stands
    setRoute(car, backLane(car, car.heading, back), back);
    return;
  }
  const [k, l] = node;
  const out = chooseWayOut(world, car, k, l, car.heading);
  setRoute(car, [...turnPoints(k, l, car.heading, out), ...exitPoint(k, l, out)], out);
}

/** The way out of crossing (k, l) for a car coming in heading `inHeading`:
 *  one of the open streets on (straight on twice as often as a turn), the one
 *  ending furthest from trouble when fleeing, back the way it came only where
 *  nothing else is open. */
function chooseWayOut(world: World, car: Vehicle, k: number, l: number, inHeading: number): number {
  const back = (inHeading + 2) & 3;
  const opts: number[] = [];
  for (const heading of [inHeading, (inHeading + 1) & 3, (inHeading + 3) & 3]) if (linkOpen(world, k, l, heading)) opts.push(heading);
  let out = back;
  if (opts.length && car.flee > 0) {
    // the way that ends furthest from the trouble
    let bd = -1;
    for (const heading of opts) {
      const distance = dist((k + HEADING_DX[heading]) * BLOCK_MM + ROAD_MIDDLE_MM, (l + HEADING_DY[heading]) * BLOCK_MM + ROAD_MIDDLE_MM, car.fleeX, car.fleeY);
      if (distance > bd) {
        bd = distance;
        out = heading;
      }
    }
  } else if (opts.length) {
    // straight on twice as often as a turn
    const weights = opts.map((heading) => (heading === inHeading ? 2 : 1));
    let pick = nextInt(world.trng, weights.reduce((sum, weight) => sum + weight, 0));
    for (let i = 0; i < opts.length; i++) {
      pick -= weights[i];
      if (pick < 0) {
        out = opts[i];
        break;
      }
    }
  }
  return out;
}

/** blockedAhead looks this often (mm) along the way it is about to drive. */
const AHEAD_PIECE = 250;

/** Whether the point (x, y) is in the way of the car's front half as it
 *  drives along `poses` (x y fx fy each, facing the way it moves, AHEAD_PIECE
 *  apart), up to `reach` mm ahead of its middle: within `side` mm either side
 *  of its middle line, and no further in front of its middle than its half
 *  length plus the clearance that leaves beside it (side less half its width).
 *  So a car swinging its nose round a bend sees someone its nose would sweep,
 *  and on a straight it sees the same lane ahead as before. */
function inWay(poses: number[], x: number, y: number, side: number, reach: number): boolean {
  const front = (VEHICLE.length >> 1) + Math.max(0, side - (VEHICLE.width >> 1));
  const last = Math.max(0, reach - front);
  for (let k = 0; k * 4 < poses.length && k * AHEAD_PIECE <= last; k++) {
    const rx = x - poses[k * 4];
    const ry = y - poses[k * 4 + 1];
    const fx = poses[k * 4 + 2];
    const fy = poses[k * 4 + 3];
    const along = (rx * fx + ry * fy) / ONE;
    if (along > 0 && along <= front && Math.abs(rx * fy - ry * fx) / ONE < side) return true;
  }
  return false;
}

/** What is in the way ahead along the way it is about to drive: the moves
 *  `way` (gear, steering, mm, three numbers each, as a turn plan) for as long
 *  as they go the way the first goes, then straight on. 0 nothing, 1 a car,
 *  2 someone on foot (or a car held up by someone on foot, which counts the
 *  same: squeezing past it would only lead into them). */
export function blockedAhead(world: World, car: Vehicle, way: number[]): number {
  const gear = way[0];
  const poses: number[] = [];
  let [x, y, fx, fy] = [car.x, car.y, car.fx, car.fy];
  let m = 0;
  let left = way[2];
  for (let s = 0; s <= VEHICLE.carAhead; s += AHEAD_PIECE) {
    // (facing the way it moves: backing up, it looks behind)
    poses.push(x, y, gear > 0 ? fx : -fx, gear > 0 ? fy : -fy);
    for (let piece = AHEAD_PIECE; piece > 0; ) {
      const on = m < way.length && way[m] === gear;
      const go = on ? Math.min(piece, Math.max(1, left)) : piece;
      [x, y, fx, fy] = carStep(x, y, fx, fy, gear * go, on ? way[m + 1] : 0);
      piece -= go;
      if (on && (left -= go) <= 0) {
        m += 3;
        left = m < way.length ? way[m + 2] : 0;
      }
    }
  }
  let out = 0;
  // (nothing further than this from it can be in its way)
  const near = VEHICLE.carAhead + VEHICLE.length;
  for (const otherCar of world.vehicles) {
    if (otherCar === car || Math.abs(otherCar.x - car.x) > near || Math.abs(otherCar.y - car.y) > near) continue;
    if (!inWay(poses, otherCar.x, otherCar.y, TRAFFIC_HABITS.carSide, VEHICLE.carAhead)) continue;
    if (otherCar.foot > 0) return 2;
    out = 1;
  }
  for (const unit of world.units) {
    if (unit.hp <= 0 || unit.ride || unit.layer || (car.ram >> unit.kind) & 1) continue;
    if (Math.abs(unit.x - car.x) > near || Math.abs(unit.y - car.y) > near) continue;
    if (inWay(poses, unit.x, unit.y, TRAFFIC_HABITS.footSide, VEHICLE.footAhead)) return 2;
  }
  return out;
}

/** Turn round in the road and head back the way it came: its route is the
 *  other lane, TURN_BACK mm behind it, which the driver reaches by turning
 *  round in goes (steerAndPace). */
export function turnRound(car: Vehicle, world?: World): void {
  const now = Math.abs(car.fy) > Math.abs(car.fx) ? (car.fy < 0 ? 0 : 2) : car.fx > 0 ? 1 : 3;
  const back = (now + 2) & 3;
  // Back to the crossing behind, where there is room to turn: a street is too
  // narrow for a car to turn round in (the driver plans it, backing up first)
  // and on from there along a street that is open (straight on if it is)
  const node = world ? nextNode(world, car.x, car.y, back) : null;
  if (node && hasNode(world!, node[0], node[1])) {
    const out = chooseWayOut(world!, car, node[0], node[1], back);
    setRoute(car, [...turnPoints(node[0], node[1], back, out), ...exitPoint(node[0], node[1], out)], out);
  } else setRoute(car, backLane(car, now, back), back);
}

/** A point on the lane out of crossing (col, row) heading `out`, EXIT_ON mm
 *  past its middle: a route through a crossing goes on to it, so a driver
 *  plans its way round the crossing onto that lane. */
function exitPoint(col: number, row: number, out: number): number[] {
  const vert = (out & 1) === 0;
  return vert ? [laneCentre(col, out), row * BLOCK_MM + ROAD_MIDDLE_MM + HEADING_DY[out] * EXIT_ON] : [col * BLOCK_MM + ROAD_MIDDLE_MM + HEADING_DX[out] * EXIT_ON, laneCentre(row, out)];
}

/** How far past a crossing's middle a route through it goes on (mm). */
const EXIT_ON = 12000;

/** How far behind a car turning round its new route starts (mm). */
const TURN_BACK = 10000;

/** The point on the lane heading `back` TURN_BACK mm behind a car going `now`. */
function backLane(car: Vehicle, now: number, back: number): number[] {
  const vert = (now & 1) === 0;
  const road = vert ? Math.floor(car.x / BLOCK_MM) : Math.floor(car.y / BLOCK_MM);
  return vert ? [laneCentre(road, back), car.y + HEADING_DY[back] * TURN_BACK] : [car.x + HEADING_DX[back] * TURN_BACK, laneCentre(road, back)];
}

export function fleeIncidents(world: World, car: Vehicle): void {
  for (const inc of world.incidents) {
    const fear = EVENT_KINDS[inc.kind]?.fear ?? 0;
    if (!fear || world.tick - inc.tick > 40) continue;
    if (dist(inc.x, inc.y, car.x, car.y) > fear + VEHICLE.fearExtra) continue;
    const fresh = car.flee <= 0;
    car.flee = VEHICLE.fleeFor;
    car.fleeX = inc.x;
    car.fleeY = inc.y;
    // heading towards it: turn round now
    // the way it is moving now (car.heading is where its route ends up, maybe round a corner)
    const now = Math.abs(car.fy) > Math.abs(car.fx) ? (car.fy < 0 ? 0 : 2) : car.fx > 0 ? 1 : 3;
    const toward = (inc.x - car.x) * HEADING_DX[now] + (inc.y - car.y) * HEADING_DY[now] > 0;
    if (fresh && toward) turnRound(car, world);
    return;
  }
}

export function stepVehicles(world: World): void {
  for (const car of world.vehicles) {
    if (car.mode === PARKED) continue;
    if (car.mode === TRAFFIC) {
      if (car.flee > 0) car.flee--;
      if ((world.tick + car.id) % 10 === 0) fleeIncidents(world, car);
      if (car.ri >= car.route.length) planTraffic(world, car);
    }
    if (car.ri >= car.route.length) {
      car.speed = 0;
      continue;
    }
    passWaypoints(car);
    if (car.ri >= car.route.length) {
      // the end of the route: brake to a stop where it is
      car.speed = Math.max(0, car.speed - VEHICLE.brake);
      moveCar(world, car);
      ridersFollow(world, car);
      continue;
    }
    const [aimX, aimY] = steerPoint(car);
    // looking along the move it is making, or round the bend it is steering
    const what = blockedAhead(world, car, car.turnPlan.length ? [car.turnPlan[car.turnIdx], car.turnPlan[car.turnIdx + 1], car.turnPlan[car.turnIdx + 2] - car.turnAt, ...car.turnPlan.slice(car.turnIdx + 3)] : [car.gear, car.steer, VEHICLE.carAhead]);
    // a car may squeeze past another car after a wait, never past people
    const stuck = what === 2 || (what === 1 && car.past <= 0);
    // a held driver keeps the car standing until released
    const held = car.mode === DRIVEN && car.riders.length > 0 && !!world.units.find((other) => other.id === car.riders[0])?.hold;
    let want = stuck || held ? 0 : car.mode === DRIVEN ? VEHICLE.drive : car.flee > 0 ? VEHICLE.flee : VEHICLE.cruise;
    want = Math.min(want, steerAndPace(world, car, aimX, aimY));
    car.speed = car.speed < want ? Math.min(want, car.speed + VEHICLE.accel) : Math.max(want, car.speed - VEHICLE.brake);
    if (what === 2) {
      car.speed = 0;
      car.wait = 0;
      // ordinary traffic gives up and goes another way; anyone else waits
      if (++car.foot > VEHICLE.turnAfter && car.mode === TRAFFIC && car.role === CAR_ORDINARY) {
        car.foot = 0;
        turnRound(car, world);
      }
    } else if (stuck) {
      car.speed = 0;
      car.foot = 0;
      if (++car.wait > VEHICLE.waitPast) {
        car.past = VEHICLE.pastFor;
        car.wait = 0;
      }
    } else {
      car.wait = 0;
      car.foot = 0;
    }
    if (car.past > 0) car.past--;
    moveCar(world, car);
    passWaypoints(car);
    if (car.mode === DRIVEN && car.ri >= car.route.length && car.speed <= VEHICLE.brake) car.speed = 0;
    ridersFollow(world, car);
  }
}

function ridersFollow(world: World, car: Vehicle): void {
  for (const id of car.riders) {
    const unit = world.units.find((other) => other.id === id);
    if (!unit) continue;
    unit.x = car.x;
    unit.y = car.y;
    unit.fx = car.fx;
    unit.fy = car.fy;
  }
}

// ---- Steering (Chris, 2026-12-15: "The cars currently behave more like a
// hovercar, magically doing 180s and shifting sideways. I'd like to explore
// proper driving mechanics with just a front-wheel steering and the need to do
// K-turns or U-turns. Acceleration rates and braking ... will need to be
// addressed.") A car only ever moves along the way it faces, forward or back,
// and turns by steering: its facing turns by the distance it moves times how
// sharply it steers, never more sharply than its full lock (VEHICLE.turnRadius),
// and the wheel turns from straight to full lock over VEHICLE.steerTicks. A
// driver steers for a point a little way ahead along its route (pursuit), and
// slows for bends to the speed it can hold them at (VEHICLE.lateral). Where the
// way it has to go is behind it, or the road ahead runs out, it turns round
// the way people do in a narrow street: forward on full lock until its front
// nears the edge of the road, then back on the other lock until its back does,
// and so on, until it faces the way it has to go.

/** The way of the route ROUTE_WAY_PAST mm beyond the point a driver steers for
 *  is the way a car turning round (or taking a corner in goes) is to face. */
const ROUTE_WAY_PAST = 2000;

/** The way (length ONE) of the stretch of route `ahead` mm on from the car
 *  (the last stretch if the route is shorter). */
function routeWay(car: Vehicle, ahead: number): [number, number, number, number] {
  let x = car.x;
  let y = car.y;
  let left = ahead;
  let way: [number, number, number, number] = [car.fx, car.fy, car.x, car.y];
  for (let i = car.ri; i + 1 < car.route.length; i += 2) {
    const px = car.route[i];
    const py = car.route[i + 1];
    const d = dist(x, y, px, py);
    if (d > 0) way = [...normalize(px - x, py - y), px, py];
    if (d >= left) return way;
    left -= d;
    x = px;
    y = py;
  }
  return way;
}

/** The next corner on the route within PLAN_AT mm (a waypoint where it turns
 *  by more than 30 degrees, those within CORNER_JOIN mm of each other taken as
 *  one): the index of the waypoint after it, the way out (length ONE) and a
 *  point on the line out; null if none. */
function cornerAhead(car: Vehicle): [number, number, number, number, number, number, number, number] | null {
  let total = 0;
  let x = car.x;
  let y = car.y;
  for (let i = car.ri; i + 3 < car.route.length; i += 2) {
    total += dist(x, y, car.route[i], car.route[i + 1]);
    if (total > PLAN_AT) return null;
    if (dist(x, y, car.route[i], car.route[i + 1]) === 0) continue;
    const [ix, iy] = normalize(car.route[i] - x, car.route[i + 1] - y);
    const [ox, oy] = normalize(car.route[i + 2] - car.route[i], car.route[i + 3] - car.route[i + 1]);
    if (ix * ox + iy * oy < (ONE * ONE * 866) / 1000) {
      // a corner: take in the points close after it, all part of the one turn
      // (a turn across the road's two lanes, a U-turn), to the last of them
      let k = i;
      while (k + 3 < car.route.length && dist(car.route[k], car.route[k + 1], car.route[k + 2], car.route[k + 3]) < CORNER_JOIN) k += 2;
      // the way out: along the stretch leaving the turn's last point, or where
      // the route ends there, the lane heading the route leaves the car on;
      // the route goes on from the point that stretch leads to
      const last = k + 2 >= car.route.length;
      const [wx, wy] = last ? [HEADING_DX[car.heading] * ONE, HEADING_DY[car.heading] * ONE] : normalize(car.route[k + 2] - car.route[k], car.route[k + 3] - car.route[k + 1]);
      return [last ? k : k + 2, wx, wy, car.route[k], car.route[k + 1], i, ix, iy];
    }
    x = car.route[i];
    y = car.route[i + 1];
  }
  return null;
}

/** The heading (0 north, 1 east, 2 south, 3 west) nearest a way (fx, fy). */
function headingOf(fx: number, fy: number): number {
  return Math.abs(fy) >= Math.abs(fx) ? (fy < 0 ? 0 : 2) : fx > 0 ? 1 : 3;
}

/** A turn at a crossing starts this far before it (mm), on the lane in. */
const TURN_START = 5000;
/** A car within this far of that place (mm), facing within about 5 degrees of
 *  along its lane (ONE times the cosine), takes the crossing's moves. */
const START_SLACK = 400;
const START_SQUARE = 1020;

/** Where a turn at crossing (col, row) coming in heading `hin` starts: its lane,
 *  TURN_START short of the crossing. */
function turnStart(col: number, row: number, hin: number): [number, number] {
  const near = (n: number): number => n * BLOCK_MM;
  const far = (n: number): number => n * BLOCK_MM + ROAD_WIDTH * TILE;
  if (hin === 0) return [laneCentre(col, 0), far(row) + TURN_START];
  if (hin === 2) return [laneCentre(col, 2), near(row) - TURN_START];
  if (hin === 1) return [near(col) - TURN_START, laneCentre(row, 1)];
  return [far(col) + TURN_START, laneCentre(row, 3)];
}

/** Each crossing turn's moves from its start (turnStart, facing the way in)
 *  onto the lane out, kept by everything planTurn reads in working them out:
 *  the way in and out, where the start and the lane out sit, the car's size
 *  and steering, and within PLAN_AROUND tiles of the start the road, the map's
 *  edge and what blocks next to the road (further from the road nothing of the
 *  car can reach). So every crossing alike (most of a city's are) shares one
 *  set, a car parked or wrecked nearby makes a new one, and the moves are
 *  always exactly what planTurn gives for the map as it is (replays and saves
 *  stay in step, whatever this process worked out before). */
const crossingPlans = new Map<string, number[] | null>();
/** crossingPlans is emptied past this many sets. */
const MOST_PLANS = 4096;
/** How far round a turn's start (tiles) its moves can reach: planTurn's REACH
 *  and half a car's length. */
const PLAN_AROUND = 19;
/** Per map, per crossing turn: the tiles round its start as they were when its
 *  moves were last looked up, and those moves (checked tile by tile each time,
 *  so a change anywhere there looks them up again). */
const turnsSeen = new WeakMap<object, Map<string, { tiles: Uint8Array; plan: number[] | null }>>();

export function crossingPlan(world: World, col: number, row: number, hin: number, hout: number): number[] | null {
  const [sx, sy] = turnStart(col, row, hin);
  const params = `${hin},${hout},${VEHICLE.turnRadius},${VEHICLE.axleBack},${VEHICLE.wheelBase},${VEHICLE.track},${VEHICLE.length},${VEHICLE.width}`;
  let seen = turnsSeen.get(world.map);
  if (!seen) {
    seen = new Map();
    turnsSeen.set(world.map, seen);
  }
  const here = `${col},${row},${params}`;
  const had = seen.get(here);
  if (had && sameTiles(world, sx, sy, had.tiles)) return had.plan;
  const tiles = tilesAround(world, sx, sy);
  const ox = HEADING_DX[hout] * ONE;
  const oy = HEADING_DY[hout] * ONE;
  const vert = (hout & 1) === 0;
  const px = vert ? laneCentre(col, hout) : col * BLOCK_MM + ROAD_MIDDLE_MM;
  const py = vert ? row * BLOCK_MM + ROAD_MIDDLE_MM : laneCentre(row, hout);
  const key = `${params},${sx % TILE},${sy % TILE},${px - sx},${py - sy},${placesKey(tiles)}`;
  let plan = crossingPlans.get(key);
  if (plan === undefined) {
    plan = planTurn(world, sx, sy, HEADING_DX[hin] * ONE, HEADING_DY[hin] * ONE, ox, oy, px, py, true);
    if (crossingPlans.size >= MOST_PLANS) crossingPlans.clear();
    crossingPlans.set(key, plan);
  }
  seen.set(here, { tiles, plan });
  return plan;
}

/** Each tile within PLAN_AROUND of (x, y), row by row: 0 off the map, 1 road,
 *  2 road blocked, 3 off the road and blocked, 4 off the road and open. */
function tileCode(world: World, xx: number, yy: number): number {
  const map = world.map;
  if (xx < 0 || yy < 0 || xx >= map.w || yy >= map.h) return 0;
  const road = isRoad(xx, yy, map);
  const blocked = map.blocked[yy * map.w + xx];
  return road ? (blocked ? 2 : 1) : blocked ? 3 : 4;
}

function tilesAround(world: World, x: number, y: number): Uint8Array {
  const tx = Math.floor(x / TILE);
  const ty = Math.floor(y / TILE);
  const side = 2 * PLAN_AROUND + 1;
  const out = new Uint8Array(side * side);
  for (let r = 0; r < side; r++) for (let c = 0; c < side; c++) out[r * side + c] = tileCode(world, tx - PLAN_AROUND + c, ty - PLAN_AROUND + r);
  return out;
}

function sameTiles(world: World, x: number, y: number, tiles: Uint8Array): boolean {
  const tx = Math.floor(x / TILE);
  const ty = Math.floor(y / TILE);
  const side = 2 * PLAN_AROUND + 1;
  for (let r = 0; r < side; r++) for (let c = 0; c < side; c++) if (tiles[r * side + c] !== tileCode(world, tx - PLAN_AROUND + c, ty - PLAN_AROUND + r)) return false;
  return true;
}

/** The tiles as the car's moves see them, one letter a tile: off the road,
 *  only whether it blocks matters, and only next to the road (no part of the
 *  car reaches further). */
function placesKey(tiles: Uint8Array): string {
  const side = 2 * PLAN_AROUND + 1;
  let out = '';
  for (let r = 0; r < side; r++)
    for (let c = 0; c < side; c++) {
      const v = tiles[r * side + c];
      if (v !== 3) {
        out += 'xrBb.'[v];
        continue;
      }
      let nearRoad = false;
      for (let dr = -1; dr <= 1 && !nearRoad; dr++)
        for (let dc = -1; dc <= 1 && !nearRoad; dc++) {
          const rr = r + dr;
          const cc = c + dc;
          const w = rr >= 0 && cc >= 0 && rr < side && cc < side ? tiles[rr * side + cc] : 0;
          nearRoad = w === 1 || w === 2;
        }
      out += nearRoad ? 'b' : '.';
    }
  return out;
}

/** The moves keep the whole car on open road from where it is now. */
function pathFits(world: World, car: Vehicle, plan: number[]): boolean {
  let [x, y, fx, fy] = [car.x, car.y, car.fx, car.fy];
  // a car brushing the curb as it starts may move off it, never further on
  // (held to the check a car making planned moves is held to)
  let off = bodyOff(world, x, y, fx, fy, false, FOLLOW_MARGIN);
  for (let k = 0; k < plan.length; k += 3) {
    for (let s = 0; s < plan[k + 2]; s += FINE_STEP) {
      [x, y, fx, fy] = carStep(x, y, fx, fy, plan[k] * Math.min(FINE_STEP, plan[k + 2] - s), plan[k + 1]);
      const now = bodyOff(world, x, y, fx, fy, false, FOLLOW_MARGIN);
      if (now > off) return false;
      off = now;
    }
  }
  return true;
}

/** A driver plans its way round a corner this far ahead along its route (mm). */
const PLAN_AT = 16000;
/** Corner waypoints closer than this together are one corner (mm). */
const CORNER_JOIN = 4000;

/** Room a driver wants on the way it steers before it moves on (mm). */
/** A car's plans keep clear of people on foot within this far of it (mm). */
const PEOPLE_NEAR = 16000;
/** Steering a car tries, either side of where it would steer, to keep on the road (lock / STEER_TRIES apart). */
const STEER_TRIES = 8;
/** Rolling on into a move on another lock, the wheel's swing takes no more than this (mm). */
const SWING_MM = 800;
/** The step (mm) a room check moves along its arc. */
const ROOM_STEP = 250;
const ROOM_AHEAD = 1500;

/** Ticks before a car that found no way to turn round looks again. */
const TURN_RETRY = 20;

/** Full steering lock, in ONE per metre. */
function fullLock(): number {
  return Math.floor((ONE * 1000) / Math.max(1, VEHICLE.turnRadius));
}

/** Waypoints the car has reached or gone by: within 1.5 m (the first also
 *  within 3.5 m, a lane spot beside the car), or behind the line across the
 *  route at it. */
function passWaypoints(car: Vehicle): void {
  // making planned moves (round a corner, or turning round), the route waits
  // until they are done
  if (car.turnPlan.length) return;
  while (car.ri < car.route.length) {
    const wx = car.route[car.ri];
    const wy = car.route[car.ri + 1];
    const near = dist(car.x, car.y, wx, wy);
    if (near <= (car.ri === 0 ? 3500 : 1500)) {
      car.ri += 2;
      continue;
    }
    if (car.ri >= 2) {
      const px = car.route[car.ri - 2];
      const py = car.route[car.ri - 1];
      if ((car.x - wx) * (wx - px) + (car.y - wy) * (wy - py) > 0 && near < 6000) {
        car.ri += 2;
        continue;
      }
    }
    break;
  }
}

/** The point the driver steers for: VEHICLE.look mm plus VEHICLE.lookTicks of
 *  its speed along the route ahead (its last point if that is nearer). */
function steerPoint(car: Vehicle): [number, number] {
  let left = VEHICLE.look + car.speed * VEHICLE.lookTicks;
  let x = car.x;
  let y = car.y;
  for (let i = car.ri; i + 1 < car.route.length; i += 2) {
    const px = car.route[i];
    const py = car.route[i + 1];
    const d = dist(x, y, px, py);
    if (d >= left && d > 0) return [x + Math.trunc(((px - x) * left) / d), y + Math.trunc(((py - y) * left) / d)];
    left -= d;
    x = px;
    y = py;
  }
  return [x, y];
}

/** Room to move `ahead` mm the way it is going (gear), on its present steering
 *  plus VEHICLE.edge to spare. */
function roomToMove(world: World, car: Vehicle, ahead: number, steer = car.steer, gear = car.gear, margin = 0, edge = VEHICLE.edge): boolean {
  // the same rule as each step it drives (moveCar): never further off the
  // road than it was, checked along the arc in short steps
  const far = ahead + edge;
  let [x, y, fx, fy] = [car.x, car.y, car.fx, car.fy];
  let off = bodyOff(world, x, y, fx, fy, false, margin);
  for (let done = 0; done < far; ) {
    const s = Math.min(ROOM_STEP, far - done);
    [x, y, fx, fy] = carStep(x, y, fx, fy, gear * s, steer);
    done += s;
    const now = bodyOff(world, x, y, fx, fy, false, margin);
    if (now > off) return false;
    off = now;
  }
  return true;
}

/** Set the steering and gear toward (ax, ay), and return the fastest it may go
 *  now (mm a tick): slow enough for the bend it is on and the corners ahead,
 *  for the end of a squad car's route, and shuffling when turning round. */
function steerAndPace(world: World, car: Vehicle, ax: number, ay: number): number {
  const lock = fullLock();
  // seen from its rear axle, the point it turns about (pure pursuit's own)
  const bx = car.x - Math.trunc((car.fx * VEHICLE.axleBack) / ONE);
  const by = car.y - Math.trunc((car.fy * VEHICLE.axleBack) / ONE);
  const dx = ax - bx;
  const dy = ay - by;
  const d = Math.max(1, dist(bx, by, ax, ay));
  const sin = Math.trunc((car.fx * dy - car.fy * dx) / d);
  const cos = Math.trunc((car.fx * dx + car.fy * dy) / d);
  // The way to go is behind it, or stopped where steering for its route would
  // take it off the road (a corner too tight for its circle): plan moves that
  // leave it facing along its route there (a turn round, or a corner taken in
  // two or three goes)
  if (car.turnRetry > 0) car.turnRetry--;
  // its last move refused (steering a way that would take it further off the
  // road): look for a way on from here, whatever else is true
  const stalled = car.turnStall > 0 && !car.turnPlan.length && !car.turnRetry;
  car.turnStall = 0;
  if (!car.turnPlan.length && !car.turnRetry) {
    // a corner coming up: plan the moves that take it round onto the way out
    // (driven in one sweep where there is room, swinging wide where needed,
    // in goes where the crossing is too tight for its circle)
    const corner = cornerAhead(car);
    let plan: number[] | null | undefined;
    let skipTo = -1;
    if (corner) {
      const [j, ox, oy, px, py, i, ix, iy] = corner;
      const hin = headingOf(ix, iy);
      const hout = headingOf(ox, oy);
      const col = Math.floor(car.route[i] / BLOCK_MM);
      const row = Math.floor(car.route[i + 1] / BLOCK_MM);
      const [sx, sy] = turnStart(col, row, hin);
      const along = Math.trunc(((sx - car.x) * HEADING_DX[hin] + (sy - car.y) * HEADING_DY[hin]));
      // reaching the place a turn at this crossing starts from (this step
      // takes it there): the crossing's own moves for it, worked out once from
      // there; it counts the little way still to go to that place before the
      // first (only from on the lane, facing along it: from anywhere else the
      // crossing's moves would take it some other way round)
      if (along <= Math.max(START_SLACK, SWING_MM + car.speed)) {
        const side = Math.abs((car.x - sx) * HEADING_DY[hin] - (car.y - sy) * HEADING_DX[hin]);
        const square = car.fx * HEADING_DX[hin] + car.fy * HEADING_DY[hin] >= START_SQUARE;
        const known = along >= -START_SLACK && side <= START_SLACK && square ? crossingPlan(world, col, row, hin, hout) : null;
        // (rolling up to that place: on straight to it first, so the wheel
        // swings over to the first move's lock as between two of its moves)
        const lead = along > 0 ? [1, 0, along, ...(known ?? [])] : known;
        if (known && known.length && lead && pathFits(world, car, lead)) plan = lead;
        else if (car.speed > 0) {
          // elsewhere, its moves round are planned standing still, from where
          // it really stops with its wheel where it is (planned on the move,
          // it would roll on past their start while the wheel swings over)
          car.gear = car.gear || 1;
          return 0;
        } else plan = planTurn(world, car.x, car.y, car.fx, car.fy, ox, oy, px, py, true, peopleNear(world, car), LIVE_NODES);
        skipTo = j;
      }
    }
    const pursuitSteer = Math.max(-lock, Math.min(lock, Math.trunc((2000 * sin) / d)));
    if (plan === undefined && (stalled || cos < -(ONE >> 2) || (car.speed === 0 && (!bodyFits(world, car.x, car.y, car.fx, car.fy) || (!roomToMove(world, car, ROOM_AHEAD, 0, 1) && !roomToMove(world, car, ROOM_AHEAD, pursuitSteer, 1)))))) {
      // a turn round is planned standing still, from where it really stops
      // with its wheel where it is (planned on the move, it would roll on
      // past the start while the wheel swings over)
      if (car.speed > 0) {
        car.gear = car.gear || 1;
        return 0;
      }
      const [gx, gy, px, py] = routeWay(car, VEHICLE.look + ROUTE_WAY_PAST);
      plan = planTurn(world, car.x, car.y, car.fx, car.fy, gx, gy, px, py, cos < -(ONE >> 2), peopleNear(world, car), LIVE_NODES);
    }
    if (plan && plan.length) {
      car.turnPlan = plan;
      car.turnIdx = 0;
      car.turnAt = 0;
      car.turnSkip = skipTo;
    } else if (plan !== undefined) car.turnRetry = TURN_RETRY;
  }
  // No way round found yet with the way to go behind it: back straight up
  // toward it while there is room (into the crossing behind, where there is
  // room to turn), looking again now and then
  if (!car.turnPlan.length && car.turnRetry > 0 && cos < -(ONE >> 2)) {
    const rate0 = Math.max(1, Math.ceil(lock / Math.max(1, VEHICLE.steerTicks)));
    car.steer = car.steer < 0 ? Math.min(0, car.steer + rate0) : Math.max(0, car.steer - rate0);
    if (car.gear > 0 && car.speed > 0) return 0;
    car.gear = -1;
    const stopIn = Math.floor((car.speed * car.speed) / (2 * VEHICLE.brake)) + car.speed;
    return car.steer === 0 && roomToMove(world, car, Math.max(stopIn, ROOM_AHEAD), 0, -1) ? Math.min(VEHICLE.shuffle, VEHICLE.reverse) : 0;
  }
  let wantSteer: number;
  let most: number;
  let ramping = false;
  if (car.turnPlan.length) {
    const gear = car.turnPlan[car.turnIdx];
    wantSteer = car.turnPlan[car.turnIdx + 1];
    const left = car.turnPlan[car.turnIdx + 2] - car.turnAt;
    // stopped at the end of this move: on to the next (the plan done, it drives on)
    if (left <= VEHICLE.brake && car.speed === 0) {
      car.turnIdx += 3;
      car.turnAt = 0;
      if (car.turnIdx >= car.turnPlan.length) finishPlan(car);
      else if (!pathFits(world, car, car.turnPlan.slice(car.turnIdx))) {
        // where it stopped is not quite where the plan has it: the rest no
        // longer keeps to the road from here, so it plans again from here
        dropPlan(car);
      }
      return 0;
    }
    if (car.gear !== gear) {
      // change direction only once stopped
      if (car.speed > 0) return 0;
      car.gear = gear;
    }
    // forward round a corner at turning speed, slower on full lock; back up slowly;
    // stopping at the end of a move only where the next goes the other way
    const next = car.turnIdx + 3 < car.turnPlan.length ? car.turnPlan[car.turnIdx + 3] : 0;
    // (it stops at the end of this move where the next goes the other way, or
    // in a plan in goes, where the next is on another lock: stopsAfter)
    const stopNext = next !== 0 && stopsAfter(car.turnPlan, car.turnIdx);
    // Rolling on from one move into the next on another lock, the wheel
    // swings over steadily along the last SWING_MM/2 of the one and the first
    // SWING_MM/2 of the other, by distance however it slows meanwhile, so the
    // bend it drives comes out where the plan has it (planPace keeps it slow
    // enough for the wheel to swing that fast)
    const half = SWING_MM >> 1;
    if (car.speed > 0) {
      const cur = wantSteer;
      if (next === car.gear && !stopNext && left < half) {
        wantSteer = cur + Math.trunc(((car.turnPlan[car.turnIdx + 4] - cur) * (half - left)) / SWING_MM);
        ramping = true;
      } else if (car.turnIdx >= 3 && !stopsAfter(car.turnPlan, car.turnIdx - 3) && car.turnAt < half) {
        const prev = car.turnPlan[car.turnIdx - 2];
        wantSteer = prev + Math.trunc(((cur - prev) * (half + Math.max(-half, car.turnAt))) / SWING_MM);
        ramping = true;
      }
    }
    most = planPace(car.turnPlan, car.turnIdx, left);
    if (left <= car.speed && ((next !== 0 && !stopNext) || (next === 0 && car.gear > 0))) {
      // runs on into the next move without stopping (what it drives past the
      // end of this one counts toward the next), or at the end of its last,
      // going forward, drives on along its route
      car.turnIdx += 3;
      car.turnAt = -left;
      if (car.turnIdx >= car.turnPlan.length) finishPlan(car);
    }
    // the wheel goes over before it moves off
    if (car.speed === 0 && car.steer !== wantSteer) most = 0;
    // something now in the way (a car parked since): look again (the plan
    // itself keeps to open road, and may start brushing the curb)
    // (stopped, the wheel goes over to the move's own before it sets off)
    // (only as far as this move goes: the plan itself turns or stops at its end)
    const ahead = Math.max(1, Math.min(Math.floor((car.speed * car.speed) / (2 * VEHICLE.brake)) + car.speed, left));
    if (!roomToMove(world, car, ahead, car.speed === 0 ? wantSteer : car.steer, gear, DRIVE_MARGIN, 0)) {
      most = 0;
      if (car.speed === 0) dropPlan(car);
    }
  } else {
    car.gear = 1;
    // pursuit: the curvature that brings it through the point it steers for
    wantSteer = Math.max(-lock, Math.min(lock, Math.trunc((2000 * sin) / d)));
    most = Infinity;
    // no faster than it holds the bend it is steering round
    if (car.steer) most = isqrt(Math.floor((VEHICLE.lateral * ONE * 1000) / Math.abs(car.steer)));
    // and slowing in time for corners ahead it will take on full lock
    const corner = VEHICLE.turnSpeed;
    let total = dist(car.x, car.y, car.route[car.ri], car.route[car.ri + 1]);
    for (let i = car.ri; i + 3 < car.route.length && total < 40000; i += 2) {
      const [ix, iy] = normalize(car.route[i] - (i >= 2 ? car.route[i - 2] : car.x), car.route[i + 1] - (i >= 2 ? car.route[i - 1] : car.y));
      const [ox, oy] = normalize(car.route[i + 2] - car.route[i], car.route[i + 3] - car.route[i + 1]);
      if ((ix || iy) && (ox || oy) && ix * ox + iy * oy < (ONE * ONE * 8) / 10) most = Math.min(most, isqrt(corner * corner + 2 * VEHICLE.brake * total));
      total += dist(car.route[i], car.route[i + 1], car.route[i + 2], car.route[i + 3]);
    }
    // and arriving where its moves round the next corner start no faster than
    // their first lets it go (planPace)
    const next = cornerAhead(car);
    if (next) {
      const [, ox, oy, , , i, ix, iy] = next;
      const hin = headingOf(ix, iy);
      const col = Math.floor(car.route[i] / BLOCK_MM);
      const row = Math.floor(car.route[i + 1] / BLOCK_MM);
      const [sx, sy] = turnStart(col, row, hin);
      const known = crossingPlan(world, col, row, hin, headingOf(ox, oy));
      if (known && known.length) {
        const along = (sx - car.x) * HEADING_DX[hin] + (sy - car.y) * HEADING_DY[hin];
        // (a plan in goes starts standing: it stops there to turn the wheel)
        const entry = stopsAfter([1, 0, 1, ...known], 0) ? 0 : planPace(known, 0, known[2]);
        most = Math.min(most, isqrt(entry * entry + 2 * VEHICLE.brake * Math.max(0, along)));

      }
    }
    // a squad car stops at the end of its route
    if (car.mode === DRIVEN) {
      let left = dist(car.x, car.y, car.route[car.ri], car.route[car.ri + 1]);
      for (let i = car.ri; i + 3 < car.route.length; i += 2) left += dist(car.route[i], car.route[i + 1], car.route[i + 2], car.route[i + 3]);
      most = Math.min(most, Math.max(VEHICLE.brake, isqrt(2 * VEHICLE.brake * left)));
    }
    // the road ahead runs out within its stopping distance (or ROOM_AHEAD):
    // brake, and stopped, it plans its way round (above)
    const stopIn = Math.floor((car.speed * car.speed) / (2 * VEHICLE.brake)) + car.speed;
    // steering for its route would run it off the road within its stopping
    // distance: it steers the least amount off that which keeps it on (away
    // from the curb it is drifting toward), and with none, it brakes
    const reach = Math.max(stopIn, ROOM_AHEAD);
    if (!roomToMove(world, car, reach, wantSteer)) {
      let found = NaN;
      for (let k = 1; k <= STEER_TRIES && Number.isNaN(found); k++) {
        for (const s of [wantSteer + Math.trunc((k * lock) / STEER_TRIES), wantSteer - Math.trunc((k * lock) / STEER_TRIES)]) {
          if (Number.isNaN(found) && Math.abs(s) <= lock && roomToMove(world, car, reach, s)) found = s;
        }
      }
      if (Number.isNaN(found)) most = 0;
      else wantSteer = found;
    }
  }
  // the wheel turns at its own pace (or swings over between two moves along
  // the way, as above)
  if (ramping) car.steer = wantSteer;
  const rate = Math.max(1, Math.ceil(lock / Math.max(1, VEHICLE.steerTicks)));
  car.steer = car.steer < wantSteer ? Math.min(wantSteer, car.steer + rate) : Math.max(wantSteer, car.steer - rate);
  return most;
}

/** People on foot near the car that it would stop for (blockedAhead), x y
 *  each: its plans keep clear of them. */
function peopleNear(world: World, car: Vehicle): number[] {
  const out: number[] = [];
  for (const unit of world.units) {
    if (unit.hp <= 0 || unit.ride || unit.layer || (car.ram >> unit.kind) & 1) continue;
    if (dist(unit.x, unit.y, car.x, car.y) < PEOPLE_NEAR) out.push(unit.x, unit.y);
  }
  return out;
}

/** Its planned moves done: on along its route, from the way out of the corner
 *  where they took it round one. */
function finishPlan(car: Vehicle): void {
  car.turnPlan = [];
  car.turnIdx = 0;
  car.turnAt = 0;
  car.gear = 1;
  if (car.turnSkip >= 0) car.ri = Math.max(car.ri, car.turnSkip);
  car.turnSkip = -1;
}

/** How fast it grips a bend on steering `steer` (mm a tick). */
function grip(steer: number): number {
  return steer ? isqrt(Math.floor((VEHICLE.lateral * ONE * 1000) / Math.abs(steer))) : Infinity;
}

/** The fastest a car may go `left` mm before the end of move `idx` of `plan`:
 *  forward, as fast as its grip holds the bend, slowing in time for each bend
 *  further on, to a stop where it changes direction, and slow enough that where
 *  the wheel swings over to the next move's lock as it rolls on, the swing
 *  takes no more than SWING_MM (the bend it drives stays close to the plan's);
 *  back, slowly. */
function planPace(plan: number[], idx: number, left: number): number {
  const gear = plan[idx];
  let pace = gear > 0 ? Math.min(VEHICLE.drive, grip(plan[idx + 1])) : Math.min(VEHICLE.shuffle, VEHICLE.reverse);
  const rate = Math.max(1, Math.ceil(fullLock() / Math.max(1, VEHICLE.steerTicks)));
  let d = Math.max(0, left);
  for (let m = idx; d < PLAN_AT; m += 3) {
    const n = m + 3;
    // the speed it may cross into the next move at (a plan ending going
    // forward drives on; going back, it stops)
    let cap: number;
    if (n >= plan.length) cap = gear > 0 ? Infinity : 0;
    else if (stopsAfter(plan, m)) cap = 0;
    else {
      const ticks = Math.ceil(Math.abs(plan[n + 1] - plan[m + 1]) / rate);
      cap = Math.min(grip(plan[n + 1]), ticks ? Math.max(VEHICLE.shuffle, Math.floor(SWING_MM / ticks)) : Infinity);
    }
    if (cap !== Infinity) pace = Math.min(pace, isqrt(cap * cap + 2 * VEHICLE.brake * d));
    if (n >= plan.length || cap === 0) break;
    d += plan[n + 2];
  }
  return pace;
}

/** Whether a car making `plan` stops at the end of move `m` before the next:
 *  where the next goes the other way; and in a plan in goes (one that backs
 *  up anywhere), where the next is on another lock, so that each go is driven
 *  on one lock, the wheel turned while it stands (Chris, 2026-12-21). */
function stopsAfter(plan: number[], m: number): boolean {
  const n = m + 3;
  if (n >= plan.length) return false;
  if (plan[n] !== plan[m]) return true;
  if (plan[n + 1] === plan[m + 1]) return false;
  for (let k = 0; k < plan.length; k += 3) if (plan[k] < 0) return true;
  return false;
}

/** Give up the moves it was making and plan again from where it stands, at
 *  once; or after a while where the plan it gave up had not got anywhere (a
 *  plan that fails as it starts would fail again from the same place). */
function dropPlan(car: Vehicle): void {
  // (still waiting to look again after a plan that got nowhere: just stop)
  if (!car.turnPlan.length && car.turnRetry > 0) return;
  const fresh = car.turnPlan.length > 0 && car.turnIdx === 0 && car.turnAt <= 0;
  car.turnSkip = -1;
  car.turnPlan = [];
  car.turnIdx = 0;
  car.turnAt = 0;
  car.turnRetry = fresh ? TURN_RETRY : 0;
  car.turnStall = fresh ? 0 : 1;
}

/** Move the car its speed along the way it faces (back if in reverse),
 *  turning its facing by the distance moved times its steering. */
function moveCar(world: World, car: Vehicle): void {
  if (car.speed <= 0) return;
  // (turning about its rear axle, carStep)
  const [nx, ny, fx, fy] = carStep(car.x, car.y, car.fx, car.fy, car.gear * car.speed, car.steer);
  // never further off the road than it already is: a car brushing the edge may
  // come back onto the road, but no move takes it further off (it stops, and
  // the driver plans its way on from there)
  // (held a little inside that while making planned moves, DRIVE_MARGIN)
  const margin = car.turnPlan.length ? DRIVE_MARGIN : 0;
  if (bodyOff(world, nx, ny, fx, fy, false, margin) > bodyOff(world, car.x, car.y, car.fx, car.fy, false, margin)) {
    car.speed = 0;
    // a planned move that no longer fits, or steering that would take it off:
    // plan again from here
    dropPlan(car);
    return;
  }
  car.x = nx;
  car.y = ny;
  car.fx = fx;
  car.fy = fy;
  if (car.turnPlan.length) car.turnAt += car.speed;
}
