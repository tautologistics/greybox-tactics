// SPDX-License-Identifier: Apache-2.0
// Driving: planning a route for a car the squad drives, picking random turns
// for traffic, and the per-tick step that moves every car along its lane,
// stops it for people and cars ahead, and turns it away from trouble.

import { EVENT_KINDS } from '#theme/content/events.ts';
import { TRAFFIC_HABITS, VEHICLE } from '#theme/content/vehicles.ts';
import { ONE, dist, normalize } from './math.ts';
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
  for (const h0 of vVert ? [0, 2] : [1, 3]) {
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
    const vert = (car.heading & 1) === 0;
    const road = vert ? Math.floor(car.x / BLOCK_MM) : Math.floor(car.y / BLOCK_MM);
    setRoute(car, vert ? [laneCentre(road, back), car.y] : [car.x, laneCentre(road, back)], back);
    return;
  }
  const [k, l] = node;
  const opts: number[] = [];
  for (const heading of [car.heading, (car.heading + 1) & 3, (car.heading + 3) & 3]) if (linkOpen(world, k, l, heading)) opts.push(heading);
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
    const weights = opts.map((heading) => (heading === car.heading ? 2 : 1));
    let pick = nextInt(world.trng, weights.reduce((sum, weight) => sum + weight, 0));
    for (let i = 0; i < opts.length; i++) {
      pick -= weights[i];
      if (pick < 0) {
        out = opts[i];
        break;
      }
    }
  }
  setRoute(car, turnPoints(k, l, car.heading, out), out);
}

/** What is in the way ahead: 0 nothing, 1 a car in the lane, 2 someone on foot
 *  (or a car held up by someone on foot, which counts the same: squeezing
 *  past it would only lead into them). */
export function blockedAhead(world: World, car: Vehicle, fx: number, fy: number): number {
  let out = 0;
  for (const otherCar of world.vehicles) {
    if (otherCar === car) continue;
    const rx = otherCar.x - car.x;
    const ry = otherCar.y - car.y;
    const along = (rx * fx + ry * fy) / ONE;
    if (along <= 0 || along > VEHICLE.carAhead) continue;
    const lat = Math.abs(rx * fy - ry * fx) / ONE;
    if (lat < TRAFFIC_HABITS.carSide) {
      if (otherCar.foot > 0) return 2;
      out = 1;
    }
  }
  for (const unit of world.units) {
    if (unit.hp <= 0 || unit.ride || unit.layer || (car.ram >> unit.kind) & 1) continue;
    const rx = unit.x - car.x;
    const ry = unit.y - car.y;
    const along = (rx * fx + ry * fy) / ONE;
    if (along <= 0 || along > VEHICLE.footAhead) continue;
    const lat = Math.abs(rx * fy - ry * fx) / ONE;
    if (lat < TRAFFIC_HABITS.footSide) return 2;
  }
  return out;
}

/** Turn round in the road and head back the way it came. */
export function turnRound(car: Vehicle): void {
  const now = Math.abs(car.fy) > Math.abs(car.fx) ? (car.fy < 0 ? 0 : 2) : car.fx > 0 ? 1 : 3;
  const back = (now + 2) & 3;
  const vert = (now & 1) === 0;
  const road = vert ? Math.floor(car.x / BLOCK_MM) : Math.floor(car.y / BLOCK_MM);
  setRoute(car, vert ? [laneCentre(road, back), car.y] : [car.x, laneCentre(road, back)], back);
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
    if (fresh && toward) turnRound(car);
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
    const tx = car.route[car.ri];
    const ty = car.route[car.ri + 1];
    const [fx, fy] = normalize(tx - car.x, ty - car.y);
    const what = blockedAhead(world, car, fx, fy);
    // a car may squeeze past another car after a wait, never past people
    const stuck = what === 2 || (what === 1 && car.past <= 0);
    // a held driver keeps the car standing until released
    const held = car.mode === DRIVEN && car.riders.length > 0 && !!world.units.find((other) => other.id === car.riders[0])?.hold;
    const want = stuck || held ? 0 : car.mode === DRIVEN ? VEHICLE.drive : car.flee > 0 ? VEHICLE.flee : VEHICLE.cruise;
    car.speed = car.speed < want ? Math.min(want, car.speed + VEHICLE.accel) : Math.max(want, car.speed - VEHICLE.accel * TRAFFIC_HABITS.brake);
    if (what === 2) {
      car.speed = 0;
      car.wait = 0;
      // ordinary traffic gives up and goes another way; anyone else waits
      if (++car.foot > VEHICLE.turnAfter && car.mode === TRAFFIC && car.role === CAR_ORDINARY) {
        car.foot = 0;
        turnRound(car);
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
    let budget = car.speed;
    while (budget > 0 && car.ri < car.route.length) {
      const wx = car.route[car.ri];
      const wy = car.route[car.ri + 1];
      const distance = dist(car.x, car.y, wx, wy);
      if (distance <= budget) {
        car.x = wx;
        car.y = wy;
        budget -= distance;
        car.ri += 2;
      } else {
        const [dx, dy] = normalize(wx - car.x, wy - car.y);
        car.x += Math.trunc((dx * budget) / ONE);
        car.y += Math.trunc((dy * budget) / ONE);
        budget = 0;
      }
      // face along the road; a short sideways hop (changing lanes) keeps the facing
      if (car.ri < car.route.length || distance > budget) {
        const nx = car.route[Math.min(car.ri, car.route.length - 2)];
        const ny = car.route[Math.min(car.ri, car.route.length - 2) + 1];
        const [ax, ay] = normalize(nx - car.x, ny - car.y);
        const seg = dist(car.x, car.y, nx, ny);
        const across = Math.abs(car.fx * ax + car.fy * ay) < (ONE * ONE) >> 1;
        if ((ax || ay) && !(across && seg < TRAFFIC_HABITS.hop)) {
          car.fx = ax;
          car.fy = ay;
        }
      }
    }
    if (car.mode === DRIVEN && car.ri >= car.route.length) car.speed = 0;
    for (const id of car.riders) {
      const unit = world.units.find((other) => other.id === id);
      if (!unit) continue;
      unit.x = car.x;
      unit.y = car.y;
      unit.fx = car.fx;
      unit.fy = car.fy;
    }
  }
}
