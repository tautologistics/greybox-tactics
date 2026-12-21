// SPDX-License-Identifier: Apache-2.0
// Cars: what a car is (parked, in traffic or driven by the squad; ordinary,
// police, gang, fire engine or ambulance), creating and placing them, and
// stamping a parked car into the map as a low obstacle so it gives half cover.
// Routes and driving live in roadNetwork.ts and driving.ts. Pure integer maths,
// like the rest of the sim.

import { TRAFFIC_HABITS, VEHICLE } from '#theme/content/vehicles.ts';
import { planDrive } from './driving.ts';
import { CAR_HEIGHT, type GameMap, TILE, nearestWalkable, tileCenter, tileOf } from './map.ts';
import { ONE, dist } from './math.ts';
import { nextInt } from './rng.ts';
import { BLOCK_MM, HEADING_DX, HEADING_DY, ROAD_MIDDLE_MM, laneCentre, onOpenRoad, roadNodes } from './roadNetwork.ts';
import type { World } from './world.ts';

/** How many lane spots traffic placement (per car) and an arriving car try (work budgets, engine). */
const CAR_TRIES = { traffic: 30, arrival: 24 };

export const PARKED = 0;

export const TRAFFIC = 1;

export const DRIVEN = 2;

/** What a car is for (Vehicle.role). Only ordinary cars take the squad aboard; police and gang
 *  cars bring a crew; fire engines and ambulances answer emergencies. */
export const CAR_ORDINARY = 0;

export const CAR_POLICE = 1;

export const CAR_GANG = 2;

export const CAR_FIRE = 3;

export const CAR_AMBULANCE = 4;

export interface Vehicle {
  id: number;
  /** Centre, mm. */
  x: number;
  y: number;
  /** Facing, length ONE. */
  fx: number;
  fy: number;
  /** PARKED, TRAFFIC or DRIVEN. */
  mode: number;
  /** Lane heading after the current route: 0 north, 1 east, 2 south, 3 west. */
  heading: number;
  speed: number;
  /** Waypoints, x y pairs, and the index of the next. */
  route: number[];
  ri: number;
  /** Unit ids aboard; the first drives. */
  riders: number[];
  /** Map tiles it holds while parked (blocked, as a low obstacle). */
  cells: number[];
  /** Ticks stuck behind something, and ticks left squeezing past. */
  wait: number;
  past: number;
  /** Ticks held up by someone on foot in the road (or by a car that is):
   *  never squeezed past; traffic turns round after a while. */
  foot: number;
  /** Ticks left fleeing, and what from. */
  flee: number;
  fleeX: number;
  fleeY: number;
  /** Paint for renderers. */
  paint: number;
  /** Body strength (VEHICLE.hp new); 0 once wrecked. */
  hp: number;
  /** Ticks it has been burning (0 = not on fire). */
  burn: number;
  /** 1 once burnt out or blown up: a dead shell, cover only. */
  wreck: number;
  /** The tick it became a wreck. */
  wreckAt: number;
  /** Unit id that last damaged it (for blame), 0 if none. */
  by: number;
  /** Bit k set: the driver runs over people of unit kind k (set each tick by the world). */
  ram: number;
  /** Steering: how sharply it turns, in ONE per metre (ONE * 1000 / radius in
   *  mm), positive toward +y from its facing (see driving.ts). */
  steer: number;
  /** 1 driving forward, -1 backing up. */
  gear: number;
  /** Turning round (carTurn.ts planTurn): its moves, three numbers each (gear,
   *  steering, mm), empty when driving normally; the move it is on (index of
   *  its first number), how far into it (mm), and ticks before it looks again
   *  for a way to turn round where it found none. */
  turnPlan: number[];
  turnIdx: number;
  turnAt: number;
  turnRetry: number;
  /** 1 when its last move was refused (it would have gone further off the
   *  road): the driver plans its way on from where it stands. */
  turnStall: number;
  /** Where its route goes on from once the moves round a corner are done (the
   *  index of the waypoint after the corner), or -1: the route waits at the
   *  corner until then, so a turn given up part way is planned again round
   *  the same corner. */
  turnSkip: number;
  /** CAR_ORDINARY, CAR_POLICE, CAR_GANG, CAR_FIRE or CAR_AMBULANCE. */
  role: number;
  /** Police or gang car: the squad's group, and 1 while still bringing it. */
  group: number;
  unload: number;
}

/** Parked cars from the map's generation, already stamped into it. */
export function parkedFromMap(world: World): Vehicle[] {
  const map = world.map;
  const out: Vehicle[] = [];
  const cars = map.cars ?? [];
  for (let i = 0; i < cars.length; i += 4) {
    const [x, y, cw, ch] = [cars[i], cars[i + 1], cars[i + 2], cars[i + 3]];
    const vertical = ch > cw;
    const car = makeVehicle(world.nextVehicle++, x * TILE + cw * 500, y * TILE + ch * 500, vertical ? 2 : 3, PARKED);
    car.paint = (x * 7 + y * 3) % 6;
    for (let yy = y; yy < y + ch; yy++) for (let xx = x; xx < x + cw; xx++) car.cells.push(yy * map.w + xx);
    out.push(car);
  }
  return out;
}

export function makeVehicle(id: number, x: number, y: number, heading: number, mode: number): Vehicle {
  return {
    id,
    x,
    y,
    fx: HEADING_DX[heading] * ONE,
    fy: HEADING_DY[heading] * ONE,
    mode,
    heading: heading,
    speed: 0,
    route: [],
    ri: 0,
    riders: [],
    cells: [],
    wait: 0,
    past: 0,
    foot: 0,
    flee: 0,
    fleeX: 0,
    fleeY: 0,
    paint: 0,
    hp: VEHICLE.hp,
    burn: 0,
    wreck: 0,
    wreckAt: 0,
    by: 0,
    ram: 0,
    steer: 0,
    gear: 1,
    turnPlan: [],
    turnIdx: 0,
    turnAt: 0,
    turnRetry: 0,
    turnStall: 0,
    turnSkip: -1,
    role: CAR_ORDINARY,
    group: 0,
    unload: 0,
  };
}

/** A police or gang car bringing a squad: on a lane `from` mm away from (x, y)
 *  in a straight line (the lane spot nearest that distance), routed to it by road. Null if there are no roads to use. */
export function arrivalCar(world: World, x: number, y: number, from: number, role: number, paint: number): Vehicle | null {
  const [columns, rows] = roadNodes(world.map);
  if (columns < 2 || rows < 2) return null;
  let best: [number, number, number] | null = null;
  let bd = Infinity;
  for (let tries = 0; tries < CAR_TRIES.arrival; tries++) {
    const vert = nextInt(world.rng, 2) === 0;
    const heading = vert ? nextInt(world.rng, 2) * 2 : 1 + nextInt(world.rng, 2) * 2;
    const rr = nextInt(world.rng, vert ? columns : rows);
    const seg = nextInt(world.rng, Math.max(1, (vert ? rows : columns) - 1));
    const along = seg * BLOCK_MM + 6000 + nextInt(world.rng, BLOCK_MM - 10000) + 2000;
    const cx = vert ? laneCentre(rr, heading) : along;
    const cy = vert ? along : laneCentre(rr, heading);
    if (!onOpenRoad(world, cx, cy)) continue;
    const miss = Math.abs(dist(cx, cy, x, y) - from);
    if (miss < bd && !world.vehicles.some((otherCar) => dist(otherCar.x, otherCar.y, cx, cy) < TRAFFIC_HABITS.arriveApart)) {
      bd = miss;
      best = [cx, cy, heading];
    }
  }
  if (!best) return null;
  const car = makeVehicle(world.nextVehicle++, best[0], best[1], best[2], DRIVEN);
  car.role = role;
  car.paint = paint;
  if (!planDrive(world, car, x, y)) {
    world.nextVehicle--;
    return null;
  }
  car.unload = 1;
  world.vehicles.push(car);
  return car;
}

/** Whether (x, y) lies on the car's body, give or take `pad` mm. */
export function onCar(car: Vehicle, x: number, y: number, pad = 0): boolean {
  const rx = x - car.x;
  const ry = y - car.y;
  const along = Math.abs(rx * car.fx + ry * car.fy) / ONE;
  const lat = Math.abs(rx * car.fy - ry * car.fx) / ONE;
  return along <= (VEHICLE.length >> 1) + pad && lat <= (VEHICLE.width >> 1) + pad;
}

/** Put this many traffic cars on random lanes, away from the squad's spawn and each other. */
export function spawnTraffic(world: World, count: number): void {
  const [columns, rows] = roadNodes(world.map);
  if (columns < 2 || rows < 2) return;
  const sx = tileCenter(world.map.spawnX);
  const sy = tileCenter(world.map.spawnY);
  for (let tries = 0, made = 0; made < count && tries < count * CAR_TRIES.traffic; tries++) {
    const vert = nextInt(world.trng, 2) === 0;
    const heading = vert ? nextInt(world.trng, 2) * 2 : 1 + nextInt(world.trng, 2) * 2;
    const road = nextInt(world.trng, vert ? columns : rows);
    const seg = nextInt(world.trng, vert ? rows - 1 : columns - 1);
    const along = seg * BLOCK_MM + 6000 + nextInt(world.trng, BLOCK_MM - 10000) + 2000;
    const x = vert ? laneCentre(road, heading) : along;
    const y = vert ? along : laneCentre(road, heading);
    if (dist(x, y, sx, sy) < TRAFFIC_HABITS.startAway || !onOpenRoad(world, x, y)) continue;
    if (world.vehicles.some((otherCar) => dist(otherCar.x, otherCar.y, x, y) < TRAFFIC_HABITS.apart)) continue;
    const car = makeVehicle(world.nextVehicle++, x, y, heading, TRAFFIC);
    car.paint = nextInt(world.trng, 6);
    world.vehicles.push(car);
    made++;
  }
}

/** Testing ground: a traffic car on the lane nearest (x, y), if that's open road and clear of other cars. */
export function placeCar(world: World, x: number, y: number): Vehicle | null {
  const [columns, rows] = roadNodes(world.map);
  if (columns < 2 || rows < 2) return null;
  const rv = Math.max(0, Math.min(columns - 1, Math.round((x - ROAD_MIDDLE_MM) / BLOCK_MM)));
  const rh = Math.max(0, Math.min(rows - 1, Math.round((y - ROAD_MIDDLE_MM) / BLOCK_MM)));
  const vert = Math.abs(x - (rv * BLOCK_MM + ROAD_MIDDLE_MM)) <= Math.abs(y - (rh * BLOCK_MM + ROAD_MIDDLE_MM));
  const hs = vert ? [0, 2] : [1, 3];
  const road = vert ? rv : rh;
  const heading = Math.abs((vert ? x : y) - laneCentre(road, hs[0])) <= Math.abs((vert ? x : y) - laneCentre(road, hs[1])) ? hs[0] : hs[1];
  const cx = vert ? laneCentre(road, heading) : x;
  const cy = vert ? y : laneCentre(road, heading);
  if (!onOpenRoad(world, cx, cy) || world.vehicles.some((otherCar) => dist(otherCar.x, otherCar.y, cx, cy) < 6000)) return null;
  const car = makeVehicle(world.nextVehicle++, cx, cy, heading, TRAFFIC);
  car.paint = nextInt(world.rng, 6);
  world.vehicles.push(car);
  return car;
}

// ---------------------------------------------------------------- map stamp

export function stamp(world: World, car: Vehicle): void {
  const map = world.map;
  car.cells = [];
  const along = (car.fx < 0 ? -car.fx : car.fx) > (car.fy < 0 ? -car.fy : car.fy);
  const hx = (along ? VEHICLE.length : VEHICLE.width) >> 1;
  const hy = (along ? VEHICLE.width : VEHICLE.length) >> 1;
  for (let ty = tileOf(car.y - hy); ty <= tileOf(car.y + hy); ty++)
    for (let tx = tileOf(car.x - hx); tx <= tileOf(car.x + hx); tx++) {
      const cx = tileCenter(tx);
      const cy = tileCenter(ty);
      if (cx < car.x - hx || cx >= car.x + hx || cy < car.y - hy || cy >= car.y + hy) continue;
      if (tx < 1 || ty < 1 || tx >= map.w - 1 || ty >= map.h - 1) continue;
      const i = ty * map.w + tx;
      if (map.blocked[i]) continue;
      car.cells.push(i);
    }
  applyCells(map, car.cells);
}

export function applyCells(map: GameMap, cells: number[]): void {
  for (const i of cells) {
    map.blocked[i] = 1;
    map.height[i] = CAR_HEIGHT;
    if (map.low) map.low[i] = 1;
  }
}

export function unstamp(world: World, car: Vehicle): void {
  const map = world.map;
  for (const i of car.cells) {
    map.blocked[i] = 0;
    map.height[i] = 0;
    if (map.low) map.low[i] = 0;
  }
  car.cells = [];
}

export function vehicleById(world: World, id: number): Vehicle | undefined {
  return world.vehicles.find((car) => car.id === id);
}

/** A walkable spot beside a car for the i-th person getting out. */
export function exitSpot(world: World, car: Vehicle, i: number): [number, number] {
  const side = i & 1 ? 1 : -1;
  const along = (i >> 1) * TRAFFIC_HABITS.exitAlong - TRAFFIC_HABITS.exitBack;
  const ox = car.x + (((-car.fy * TRAFFIC_HABITS.exitSide) / ONE) | 0) * side + (((car.fx * along) / ONE) | 0);
  const oy = car.y + (((car.fx * TRAFFIC_HABITS.exitSide) / ONE) | 0) * side + (((car.fy * along) / ONE) | 0);
  const [tx, ty] = nearestWalkable(world.map, tileOf(ox), tileOf(oy));
  return [tileCenter(tx), tileCenter(ty)];
}
