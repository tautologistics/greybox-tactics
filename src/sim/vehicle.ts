// Cars. Parked cars come from the map (stamped into it as low obstacles, so they
// give half cover); traffic drives the street grid in lanes, stops for people
// and cars ahead, and flees gunfire; the squad can climb into any car and drive
// it along the roads. Pure integer maths, like the rest of the sim.
//
// Street layout (see map.ts): a road is ROAD_WIDTH tiles wide every ROAD_PERIOD
// tiles, both ways. Across a road the first two tiles are the curb (parked cars),
// then one lane each way: southbound and westbound nearer the curb, northbound
// and eastbound further out. Crossings are the nodes of the road graph.

import type { World } from './world.ts';
import { CAR_HEIGHT, ROAD_PERIOD, ROAD_WIDTH, TILE, isRoad, nearestWalkable, tileCenter, tileOf, type GameMap } from './map.ts';
import { dist, normalize, ONE } from './math.ts';
import { nextInt } from './rng.ts';
import { VEHICLE } from '../content/vehicles.ts';
import { EVENT_KINDS } from '../content/events.ts';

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
  h: number;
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
  /** CAR_ORDINARY, CAR_POLICE, CAR_GANG, CAR_FIRE or CAR_AMBULANCE. */
  role: number;
  /** Police or gang car: the squad's group, and 1 while still bringing it. */
  group: number;
  unload: number;
}

const P = ROAD_PERIOD * TILE;
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

/** Crossings across (k) and down (l) that lie inside the outer wall. */
export function roadNodes(map: GameMap): [number, number] {
  let k = 0;
  while (k * ROAD_PERIOD + ROAD_WIDTH <= map.w - 1) k++;
  let l = 0;
  while (l * ROAD_PERIOD + ROAD_WIDTH <= map.h - 1) l++;
  return [k, l];
}

/** Lane centre across the road for heading h on road r (x for north/south roads, y otherwise). */
function laneCentre(r: number, h: number): number {
  return r * P + (h === 2 || h === 3 ? 3000 : 5000);
}

const MID = 4000;

/** The next crossing ahead of a car at (x, y) heading h, or null. */
function nextNode(world: World, x: number, y: number, h: number): [number, number] | null {
  const [K, L] = roadNodes(world.map);
  let k: number;
  let l: number;
  if (h === 0) {
    k = Math.floor(x / P);
    l = y >= 6000 ? Math.floor((y - 6000) / P) : -1;
  } else if (h === 2) {
    k = Math.floor(x / P);
    l = Math.ceil(y / P);
  } else if (h === 1) {
    k = Math.ceil(x / P);
    l = Math.floor(y / P);
  } else {
    k = x >= 6000 ? Math.floor((x - 6000) / P) : -1;
    l = Math.floor(y / P);
  }
  return k >= 0 && l >= 0 && k < K && l < L ? [k, l] : null;
}

function hasNode(world: World, k: number, l: number): boolean {
  const [K, L] = roadNodes(world.map);
  if (k < 0 || l < 0 || k >= K || l >= L) return false;
  // a crossing a park took over is gone
  return isRoad(k * ROAD_PERIOD + (ROAD_WIDTH >> 1), l * ROAD_PERIOD + (ROAD_WIDTH >> 1), world.map);
}

/** The street from crossing (k, l) one step in heading d is there and open. */
function linkOpen(world: World, k: number, l: number, d: number): boolean {
  const k2 = k + DX[d];
  const l2 = l + DY[d];
  if (!hasNode(world, k, l) || !hasNode(world, k2, l2)) return false;
  // the tile halfway along the street between them
  const vert = (d & 1) === 0;
  const half = ROAD_PERIOD >> 1;
  const tx = vert ? k * ROAD_PERIOD + (ROAD_WIDTH >> 1) : Math.min(k, k2) * ROAD_PERIOD + ROAD_WIDTH + (half - (ROAD_WIDTH >> 1));
  const ty = vert ? Math.min(l, l2) * ROAD_PERIOD + ROAD_WIDTH + (half - (ROAD_WIDTH >> 1)) : l * ROAD_PERIOD + (ROAD_WIDTH >> 1);
  return isRoad(tx, ty, world.map);
}

/** A lane point (mm) is on an open street. */
function onOpenRoad(world: World, x: number, y: number): boolean {
  return isRoad(tileOf(x), tileOf(y), world.map);
}

/** Waypoints through crossing (k, l), arriving heading hin, leaving hout. */
function turnPoints(k: number, l: number, hin: number, hout: number): number[] {
  const vin = (hin & 1) === 0;
  const vout = (hout & 1) === 0;
  if (hin === hout) return vin ? [laneCentre(k, hin), l * P + MID] : [k * P + MID, laneCentre(l, hin)];
  if (vin && vout) return [laneCentre(k, hin), l * P + MID, laneCentre(k, hout), l * P + MID];
  if (!vin && !vout) return [k * P + MID, laneCentre(l, hin), k * P + MID, laneCentre(l, hout)];
  return vin ? [laneCentre(k, hin), laneCentre(l, hout)] : [laneCentre(k, hout), laneCentre(l, hin)];
}

// ---------------------------------------------------------------- set up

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

function makeVehicle(id: number, x: number, y: number, h: number, mode: number): Vehicle {
  return {
    id,
    x,
    y,
    fx: DX[h] * ONE,
    fy: DY[h] * ONE,
    mode,
    h,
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
    role: CAR_ORDINARY,
    group: 0,
    unload: 0,
  };
}

/** A police or gang car bringing a squad: on a lane `from` mm away from (x, y)
 *  along the road grid, routed to it. Null if there are no roads to use. */
export function arrivalCar(world: World, x: number, y: number, from: number, role: number, paint: number): Vehicle | null {
  const [K, L] = roadNodes(world.map);
  if (K < 2 || L < 2) return null;
  let best: [number, number, number] | null = null;
  let bd = Infinity;
  for (let tries = 0; tries < 24; tries++) {
    const vert = nextInt(world.rng, 2) === 0;
    const h = vert ? nextInt(world.rng, 2) * 2 : 1 + nextInt(world.rng, 2) * 2;
    const rr = nextInt(world.rng, vert ? K : L);
    const seg = nextInt(world.rng, Math.max(1, (vert ? L : K) - 1));
    const along = seg * P + 6000 + nextInt(world.rng, P - 10000) + 2000;
    const cx = vert ? laneCentre(rr, h) : along;
    const cy = vert ? along : laneCentre(rr, h);
    if (!onOpenRoad(world, cx, cy)) continue;
    const d = Math.abs(dist(cx, cy, x, y) - from);
    if (d < bd && !world.vehicles.some((otherCar) => dist(otherCar.x, otherCar.y, cx, cy) < 7000)) {
      bd = d;
      best = [cx, cy, h];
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

/** Put n traffic cars on random lanes, away from the squad's spawn and each other. */
export function spawnTraffic(world: World, n: number): void {
  const [K, L] = roadNodes(world.map);
  if (K < 2 || L < 2) return;
  const sx = tileCenter(world.map.spawnX);
  const sy = tileCenter(world.map.spawnY);
  for (let tries = 0, made = 0; made < n && tries < n * 30; tries++) {
    const vert = nextInt(world.trng, 2) === 0;
    const h = vert ? nextInt(world.trng, 2) * 2 : 1 + nextInt(world.trng, 2) * 2;
    const r = nextInt(world.trng, vert ? K : L);
    const seg = nextInt(world.trng, vert ? L - 1 : K - 1);
    const along = seg * P + 6000 + nextInt(world.trng, P - 10000) + 2000;
    const x = vert ? laneCentre(r, h) : along;
    const y = vert ? along : laneCentre(r, h);
    if (dist(x, y, sx, sy) < 30000 || !onOpenRoad(world, x, y)) continue;
    if (world.vehicles.some((otherCar) => dist(otherCar.x, otherCar.y, x, y) < 9000)) continue;
    const car = makeVehicle(world.nextVehicle++, x, y, h, TRAFFIC);
    car.paint = nextInt(world.trng, 6);
    world.vehicles.push(car);
    made++;
  }
}

/** Testing ground: a traffic car on the lane nearest (x, y), if that's open road and clear of other cars. */
export function placeCar(world: World, x: number, y: number): Vehicle | null {
  const [K, L] = roadNodes(world.map);
  if (K < 2 || L < 2) return null;
  const rv = Math.max(0, Math.min(K - 1, Math.round((x - MID) / P)));
  const rh = Math.max(0, Math.min(L - 1, Math.round((y - MID) / P)));
  const vert = Math.abs(x - (rv * P + MID)) <= Math.abs(y - (rh * P + MID));
  const hs = vert ? [0, 2] : [1, 3];
  const r = vert ? rv : rh;
  const h = Math.abs((vert ? x : y) - laneCentre(r, hs[0])) <= Math.abs((vert ? x : y) - laneCentre(r, hs[1])) ? hs[0] : hs[1];
  const cx = vert ? laneCentre(r, h) : x;
  const cy = vert ? y : laneCentre(r, h);
  if (!onOpenRoad(world, cx, cy) || world.vehicles.some((otherCar) => dist(otherCar.x, otherCar.y, cx, cy) < 6000)) return null;
  const car = makeVehicle(world.nextVehicle++, cx, cy, h, TRAFFIC);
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

// ---------------------------------------------------------------- driving

/** Plan a drive along the roads to the road point nearest (tx, ty). False if there is no road. */
export function planDrive(world: World, car: Vehicle, tx: number, ty: number): boolean {
  const [K, L] = roadNodes(world.map);
  if (K < 2 || L < 2) return false;
  // where the target lands on the road grid
  let bk = 0;
  let bkd = Infinity;
  for (let k = 0; k < K; k++) {
    const d = Math.abs(tx - (k * P + 3000));
    if (d < bkd) {
      bkd = d;
      bk = k;
    }
  }
  let bl = 0;
  let bld = Infinity;
  for (let l = 0; l < L; l++) {
    const d = Math.abs(ty - (l * P + 3000));
    if (d < bld) {
      bld = d;
      bl = l;
    }
  }
  // the nearer of the two streets, unless that stretch is closed
  const pick = (vert: boolean): [number, number, number] | null => {
    const road = vert ? bk : bl;
    const along = vert ? Math.max(MID, Math.min((L - 1) * P + MID, ty)) : Math.max(MID, Math.min((K - 1) * P + MID, tx));
    const seg = Math.max(0, Math.min((vert ? L : K) - 2, Math.floor(along / P)));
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
    for (let l = 0; l < L; l++)
      for (let k = 0; k < K; k++) {
        const d = dist(tx, ty, k * P + MID, l * P + MID);
        if (d >= bnd) continue;
        for (let h = 0; h < 4; h++) {
          if (!linkOpen(world, k, l, h)) continue;
          const vert = (h & 1) === 0;
          bn = [k, l, vert, vert ? (h === 2 ? l : l - 1) : h === 1 ? k : k - 1];
          bnd = d;
          break;
        }
      }
    if (!bn) return false;
    tVert = bn[2];
    got = [tVert ? bn[0] : bn[1], tVert ? bn[1] * P + MID : bn[0] * P + MID, bn[3]];
  }
  const [tRoad, tAlong, tSeg] = got;
  // where the car is: on the road its body lies along
  const vVert = Math.abs(car.fy) >= Math.abs(car.fx);
  const cRoad = vVert ? Math.max(0, Math.min(K - 1, Math.floor(car.x / P))) : Math.max(0, Math.min(L - 1, Math.floor(car.y / P)));
  const cAlong = vVert ? car.y : car.x;
  const route: number[] = [];
  const at = (vert: boolean, r: number, h: number, a: number): void => {
    if (vert) route.push(laneCentre(r, h), a);
    else route.push(a, laneCentre(r, h));
  };
  if (vVert === tVert && cRoad === tRoad && straightOpen(world, vVert, cRoad, cAlong, tAlong)) {
    const h = vVert ? (tAlong < cAlong ? 0 : 2) : tAlong < cAlong ? 3 : 1;
    at(vVert, cRoad, h, cAlong);
    at(vVert, cRoad, h, tAlong);
    return setRoute(car, route, h);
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
    const c0 = vVert ? Math.abs(cAlong - (start[1] * P + MID)) : Math.abs(cAlong - (start[0] * P + MID));
    const prev = new Int32Array(K * L).fill(-2);
    const hops = new Int32Array(K * L).fill(-1);
    const q = [start[1] * K + start[0]];
    prev[q[0]] = -1;
    hops[q[0]] = 0;
    for (let qi = 0; qi < q.length; qi++) {
      const n = q[qi];
      const k = n % K;
      const l = (n - k) / K;
      for (let d = 0; d < 4; d++) {
        const k2 = k + DX[d];
        const l2 = l + DY[d];
        if (!linkOpen(world, k, l, d)) continue;
        const n2 = l2 * K + k2;
        if (prev[n2] !== -2) continue;
        prev[n2] = n;
        hops[n2] = hops[n] + 1;
        q.push(n2);
      }
    }
    for (const [ek, el] of ends) {
      const n = el * K + ek;
      if (hops[n] < 0) continue;
      const eAlong = tVert ? el * P + MID : ek * P + MID;
      const cost = c0 + hops[n] * P + Math.abs(tAlong - eAlong);
      if (best && cost >= best.cost) continue;
      const path: [number, number][] = [];
      for (let p = n; p >= 0; p = prev[p]) path.unshift([p % K, (p - (p % K)) / K]);
      const hf = tVert ? (tAlong < eAlong ? 0 : 2) : tAlong < eAlong ? 3 : 1;
      best = { cost, h0, path, hf };
    }
  }
  if (!best) return false;
  at(vVert, cRoad, best.h0, cAlong);
  const dirTo = (a: [number, number], b: [number, number]): number =>
    b[1] < a[1] ? 0 : b[0] > a[0] ? 1 : b[1] > a[1] ? 2 : 3;
  for (let i = 0; i < best.path.length; i++) {
    const hin = i === 0 ? best.h0 : dirTo(best.path[i - 1], best.path[i]);
    const hout = i === best.path.length - 1 ? best.hf : dirTo(best.path[i], best.path[i + 1]);
    route.push(...turnPoints(best.path[i][0], best.path[i][1], hin, hout));
  }
  at(tVert, tRoad, best.hf, tAlong);
  return setRoute(car, route, best.hf);
}

/** Every street stretch between two points along one road is open. */
function straightOpen(world: World, vert: boolean, road: number, a: number, b: number): boolean {
  const lo = Math.floor(Math.min(a, b) / P);
  const hi = Math.floor(Math.max(a, b) / P);
  for (let s = lo; s <= hi; s++) {
    // only the stretches actually driven along: from crossing s towards s + 1
    const from = s * P + MID;
    const to = (s + 1) * P + MID;
    if (Math.max(a, b) <= from || Math.min(a, b) >= to) continue;
    if (!(vert ? linkOpen(world, road, s, 2) : linkOpen(world, s, road, 1))) return false;
  }
  return true;
}

function setRoute(car: Vehicle, route: number[], h: number): boolean {
  car.route = route;
  car.ri = 0;
  car.h = h;
  car.wait = 0;
  return true;
}

/** Traffic: on to the next crossing, picking a way out of it. */
function planTraffic(world: World, car: Vehicle): void {
  let node = nextNode(world, car.x, car.y, car.h);
  // turned round inside a crossing whose street ahead is closed: choose at this crossing
  if (node && !linkOpen(world, node[0] - DX[car.h], node[1] - DY[car.h], car.h)) {
    const here: [number, number] = [node[0] - DX[car.h], node[1] - DY[car.h]];
    node = hasNode(world, here[0], here[1]) ? here : null;
  }
  const back = (car.h + 2) & 3;
  if (!node) {
    // dead end: turn round where it stands
    const vert = (car.h & 1) === 0;
    const r = vert ? Math.floor(car.x / P) : Math.floor(car.y / P);
    setRoute(car, vert ? [laneCentre(r, back), car.y] : [car.x, laneCentre(r, back)], back);
    return;
  }
  const [k, l] = node;
  const opts: number[] = [];
  for (const h of [car.h, (car.h + 1) & 3, (car.h + 3) & 3]) if (linkOpen(world, k, l, h)) opts.push(h);
  let out = back;
  if (opts.length && car.flee > 0) {
    // the way that ends furthest from the trouble
    let bd = -1;
    for (const h of opts) {
      const d = dist((k + DX[h]) * P + MID, (l + DY[h]) * P + MID, car.fleeX, car.fleeY);
      if (d > bd) {
        bd = d;
        out = h;
      }
    }
  } else if (opts.length) {
    // straight on twice as often as a turn
    const weights = opts.map((h) => (h === car.h ? 2 : 1));
    let pick = nextInt(world.trng, weights.reduce((a, b) => a + b, 0));
    for (let i = 0; i < opts.length; i++) {
      pick -= weights[i];
      if (pick < 0) {
        out = opts[i];
        break;
      }
    }
  }
  setRoute(car, turnPoints(k, l, car.h, out), out);
}

/** What is in the way ahead: 0 nothing, 1 a car in the lane, 2 someone on foot
 *  (or a car held up by someone on foot, which counts the same: squeezing
 *  past it would only lead into them). */
function blockedAhead(world: World, car: Vehicle, fx: number, fy: number): number {
  let out = 0;
  for (const otherCar of world.vehicles) {
    if (otherCar === car) continue;
    const rx = otherCar.x - car.x;
    const ry = otherCar.y - car.y;
    const along = (rx * fx + ry * fy) / ONE;
    if (along <= 0 || along > VEHICLE.carAhead) continue;
    const lat = Math.abs(rx * fy - ry * fx) / ONE;
    if (lat < 1700) {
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
    if (lat < 1300) return 2;
  }
  return out;
}

/** Turn round in the road and head back the way it came. */
function turnRound(car: Vehicle): void {
  const now = Math.abs(car.fy) > Math.abs(car.fx) ? (car.fy < 0 ? 0 : 2) : car.fx > 0 ? 1 : 3;
  const back = (now + 2) & 3;
  const vert = (now & 1) === 0;
  const r = vert ? Math.floor(car.x / P) : Math.floor(car.y / P);
  setRoute(car, vert ? [laneCentre(r, back), car.y] : [car.x, laneCentre(r, back)], back);
}

function fleeIncidents(world: World, car: Vehicle): void {
  for (const inc of world.incidents) {
    const fear = EVENT_KINDS[inc.kind]?.fear ?? 0;
    if (!fear || world.tick - inc.tick > 40) continue;
    if (dist(inc.x, inc.y, car.x, car.y) > fear + VEHICLE.fearExtra) continue;
    const fresh = car.flee <= 0;
    car.flee = VEHICLE.fleeFor;
    car.fleeX = inc.x;
    car.fleeY = inc.y;
    // heading towards it: turn round now
    // the way it is moving now (v.h is where its route ends up, maybe round a corner)
    const now = Math.abs(car.fy) > Math.abs(car.fx) ? (car.fy < 0 ? 0 : 2) : car.fx > 0 ? 1 : 3;
    const toward = (inc.x - car.x) * DX[now] + (inc.y - car.y) * DY[now] > 0;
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
    car.speed = car.speed < want ? Math.min(want, car.speed + VEHICLE.accel) : Math.max(want, car.speed - VEHICLE.accel * 2);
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
      const d = dist(car.x, car.y, wx, wy);
      if (d <= budget) {
        car.x = wx;
        car.y = wy;
        budget -= d;
        car.ri += 2;
      } else {
        const [dx, dy] = normalize(wx - car.x, wy - car.y);
        car.x += Math.trunc((dx * budget) / ONE);
        car.y += Math.trunc((dy * budget) / ONE);
        budget = 0;
      }
      // face along the road; a short sideways hop (changing lanes) keeps the facing
      if (car.ri < car.route.length || d > budget) {
        const nx = car.route[Math.min(car.ri, car.route.length - 2)];
        const ny = car.route[Math.min(car.ri, car.route.length - 2) + 1];
        const [ax, ay] = normalize(nx - car.x, ny - car.y);
        const seg = dist(car.x, car.y, nx, ny);
        const across = Math.abs(car.fx * ax + car.fy * ay) < (ONE * ONE) >> 1;
        if ((ax || ay) && !(across && seg < 2600)) {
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

/** A walkable spot beside a car for the i-th person getting out. */
export function exitSpot(world: World, car: Vehicle, i: number): [number, number] {
  const side = i & 1 ? 1 : -1;
  const ox = car.x + (((-car.fy * 2200) / ONE) | 0) * side + (((car.fx * ((i >> 1) * 1200 - 600)) / ONE) | 0);
  const oy = car.y + (((car.fx * 2200) / ONE) | 0) * side + (((car.fy * ((i >> 1) * 1200 - 600)) / ONE) | 0);
  const [tx, ty] = nearestWalkable(world.map, tileOf(ox), tileOf(oy));
  return [tileCenter(tx), tileCenter(ty)];
}
