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
export function roadNodes(m: GameMap): [number, number] {
  let k = 0;
  while (k * ROAD_PERIOD + ROAD_WIDTH <= m.w - 1) k++;
  let l = 0;
  while (l * ROAD_PERIOD + ROAD_WIDTH <= m.h - 1) l++;
  return [k, l];
}

/** Lane centre across the road for heading h on road r (x for north/south roads, y otherwise). */
function lane(r: number, h: number): number {
  return r * P + (h === 2 || h === 3 ? 3000 : 5000);
}

const MID = 4000;

/** The next crossing ahead of a car at (x, y) heading h, or null. */
function nextNode(w: World, x: number, y: number, h: number): [number, number] | null {
  const [K, L] = roadNodes(w.map);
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

function hasNode(w: World, k: number, l: number): boolean {
  const [K, L] = roadNodes(w.map);
  if (k < 0 || l < 0 || k >= K || l >= L) return false;
  // a crossing a park took over is gone
  return isRoad(k * ROAD_PERIOD + (ROAD_WIDTH >> 1), l * ROAD_PERIOD + (ROAD_WIDTH >> 1), w.map);
}

/** The street from crossing (k, l) one step in heading d is there and open. */
function linkOpen(w: World, k: number, l: number, d: number): boolean {
  const k2 = k + DX[d];
  const l2 = l + DY[d];
  if (!hasNode(w, k, l) || !hasNode(w, k2, l2)) return false;
  // the tile halfway along the street between them
  const vert = (d & 1) === 0;
  const half = ROAD_PERIOD >> 1;
  const tx = vert ? k * ROAD_PERIOD + (ROAD_WIDTH >> 1) : Math.min(k, k2) * ROAD_PERIOD + ROAD_WIDTH + (half - (ROAD_WIDTH >> 1));
  const ty = vert ? Math.min(l, l2) * ROAD_PERIOD + ROAD_WIDTH + (half - (ROAD_WIDTH >> 1)) : l * ROAD_PERIOD + (ROAD_WIDTH >> 1);
  return isRoad(tx, ty, w.map);
}

/** A lane point (mm) is on an open street. */
function onOpenRoad(w: World, x: number, y: number): boolean {
  return isRoad(tileOf(x), tileOf(y), w.map);
}

/** Waypoints through crossing (k, l), arriving heading hin, leaving hout. */
function turnPoints(k: number, l: number, hin: number, hout: number): number[] {
  const vin = (hin & 1) === 0;
  const vout = (hout & 1) === 0;
  if (hin === hout) return vin ? [lane(k, hin), l * P + MID] : [k * P + MID, lane(l, hin)];
  if (vin && vout) return [lane(k, hin), l * P + MID, lane(k, hout), l * P + MID];
  if (!vin && !vout) return [k * P + MID, lane(l, hin), k * P + MID, lane(l, hout)];
  return vin ? [lane(k, hin), lane(l, hout)] : [lane(k, hout), lane(l, hin)];
}

// ---------------------------------------------------------------- set up

/** Parked cars from the map's generation, already stamped into it. */
export function parkedFromMap(w: World): Vehicle[] {
  const m = w.map;
  const out: Vehicle[] = [];
  const cars = m.cars ?? [];
  for (let i = 0; i < cars.length; i += 4) {
    const [x, y, cw, ch] = [cars[i], cars[i + 1], cars[i + 2], cars[i + 3]];
    const vertical = ch > cw;
    const v = makeVehicle(w.nextVehicle++, x * TILE + cw * 500, y * TILE + ch * 500, vertical ? 2 : 3, PARKED);
    v.paint = (x * 7 + y * 3) % 6;
    for (let yy = y; yy < y + ch; yy++) for (let xx = x; xx < x + cw; xx++) v.cells.push(yy * m.w + xx);
    out.push(v);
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
export function arrivalCar(w: World, x: number, y: number, from: number, role: number, paint: number): Vehicle | null {
  const [K, L] = roadNodes(w.map);
  if (K < 2 || L < 2) return null;
  let best: [number, number, number] | null = null;
  let bd = Infinity;
  for (let tries = 0; tries < 24; tries++) {
    const vert = nextInt(w.rng, 2) === 0;
    const h = vert ? nextInt(w.rng, 2) * 2 : 1 + nextInt(w.rng, 2) * 2;
    const rr = nextInt(w.rng, vert ? K : L);
    const seg = nextInt(w.rng, Math.max(1, (vert ? L : K) - 1));
    const along = seg * P + 6000 + nextInt(w.rng, P - 10000) + 2000;
    const cx = vert ? lane(rr, h) : along;
    const cy = vert ? along : lane(rr, h);
    if (!onOpenRoad(w, cx, cy)) continue;
    const d = Math.abs(dist(cx, cy, x, y) - from);
    if (d < bd && !w.vehicles.some((o) => dist(o.x, o.y, cx, cy) < 7000)) {
      bd = d;
      best = [cx, cy, h];
    }
  }
  if (!best) return null;
  const v = makeVehicle(w.nextVehicle++, best[0], best[1], best[2], DRIVEN);
  v.role = role;
  v.paint = paint;
  if (!planDrive(w, v, x, y)) {
    w.nextVehicle--;
    return null;
  }
  v.unload = 1;
  w.vehicles.push(v);
  return v;
}

/** Whether (x, y) lies on the car's body, give or take `pad` mm. */
export function onCar(v: Vehicle, x: number, y: number, pad = 0): boolean {
  const rx = x - v.x;
  const ry = y - v.y;
  const along = Math.abs(rx * v.fx + ry * v.fy) / ONE;
  const lat = Math.abs(rx * v.fy - ry * v.fx) / ONE;
  return along <= (VEHICLE.length >> 1) + pad && lat <= (VEHICLE.width >> 1) + pad;
}

/** Put n traffic cars on random lanes, away from the squad's spawn and each other. */
export function spawnTraffic(w: World, n: number): void {
  const [K, L] = roadNodes(w.map);
  if (K < 2 || L < 2) return;
  const sx = tileCenter(w.map.spawnX);
  const sy = tileCenter(w.map.spawnY);
  for (let tries = 0, made = 0; made < n && tries < n * 30; tries++) {
    const vert = nextInt(w.trng, 2) === 0;
    const h = vert ? nextInt(w.trng, 2) * 2 : 1 + nextInt(w.trng, 2) * 2;
    const r = nextInt(w.trng, vert ? K : L);
    const seg = nextInt(w.trng, vert ? L - 1 : K - 1);
    const along = seg * P + 6000 + nextInt(w.trng, P - 10000) + 2000;
    const x = vert ? lane(r, h) : along;
    const y = vert ? along : lane(r, h);
    if (dist(x, y, sx, sy) < 30000 || !onOpenRoad(w, x, y)) continue;
    if (w.vehicles.some((o) => dist(o.x, o.y, x, y) < 9000)) continue;
    const v = makeVehicle(w.nextVehicle++, x, y, h, TRAFFIC);
    v.paint = nextInt(w.trng, 6);
    w.vehicles.push(v);
    made++;
  }
}

/** Testing ground: a traffic car on the lane nearest (x, y), if that's open road and clear of other cars. */
export function placeCar(w: World, x: number, y: number): Vehicle | null {
  const [K, L] = roadNodes(w.map);
  if (K < 2 || L < 2) return null;
  const rv = Math.max(0, Math.min(K - 1, Math.round((x - MID) / P)));
  const rh = Math.max(0, Math.min(L - 1, Math.round((y - MID) / P)));
  const vert = Math.abs(x - (rv * P + MID)) <= Math.abs(y - (rh * P + MID));
  const hs = vert ? [0, 2] : [1, 3];
  const r = vert ? rv : rh;
  const h = Math.abs((vert ? x : y) - lane(r, hs[0])) <= Math.abs((vert ? x : y) - lane(r, hs[1])) ? hs[0] : hs[1];
  const cx = vert ? lane(r, h) : x;
  const cy = vert ? y : lane(r, h);
  if (!onOpenRoad(w, cx, cy) || w.vehicles.some((o) => dist(o.x, o.y, cx, cy) < 6000)) return null;
  const v = makeVehicle(w.nextVehicle++, cx, cy, h, TRAFFIC);
  v.paint = nextInt(w.rng, 6);
  w.vehicles.push(v);
  return v;
}

// ---------------------------------------------------------------- map stamp

export function stamp(w: World, v: Vehicle): void {
  const m = w.map;
  v.cells = [];
  const along = (v.fx < 0 ? -v.fx : v.fx) > (v.fy < 0 ? -v.fy : v.fy);
  const hx = (along ? VEHICLE.length : VEHICLE.width) >> 1;
  const hy = (along ? VEHICLE.width : VEHICLE.length) >> 1;
  for (let ty = tileOf(v.y - hy); ty <= tileOf(v.y + hy); ty++)
    for (let tx = tileOf(v.x - hx); tx <= tileOf(v.x + hx); tx++) {
      const cx = tileCenter(tx);
      const cy = tileCenter(ty);
      if (cx < v.x - hx || cx >= v.x + hx || cy < v.y - hy || cy >= v.y + hy) continue;
      if (tx < 1 || ty < 1 || tx >= m.w - 1 || ty >= m.h - 1) continue;
      const i = ty * m.w + tx;
      if (m.blocked[i]) continue;
      v.cells.push(i);
    }
  applyCells(m, v.cells);
}

export function applyCells(m: GameMap, cells: number[]): void {
  for (const i of cells) {
    m.blocked[i] = 1;
    m.height[i] = CAR_HEIGHT;
    if (m.low) m.low[i] = 1;
  }
}

export function unstamp(w: World, v: Vehicle): void {
  const m = w.map;
  for (const i of v.cells) {
    m.blocked[i] = 0;
    m.height[i] = 0;
    if (m.low) m.low[i] = 0;
  }
  v.cells = [];
}

export function vehicleById(w: World, id: number): Vehicle | undefined {
  return w.vehicles.find((v) => v.id === id);
}

// ---------------------------------------------------------------- driving

/** Plan a drive along the roads to the road point nearest (tx, ty). False if there is no road. */
export function planDrive(w: World, v: Vehicle, tx: number, ty: number): boolean {
  const [K, L] = roadNodes(w.map);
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
    const open = vert ? linkOpen(w, road, seg, 2) : linkOpen(w, seg, road, 1);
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
          if (!linkOpen(w, k, l, h)) continue;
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
  const vVert = Math.abs(v.fy) >= Math.abs(v.fx);
  const cRoad = vVert ? Math.max(0, Math.min(K - 1, Math.floor(v.x / P))) : Math.max(0, Math.min(L - 1, Math.floor(v.y / P)));
  const cAlong = vVert ? v.y : v.x;
  const route: number[] = [];
  const at = (vert: boolean, r: number, h: number, a: number): void => {
    if (vert) route.push(lane(r, h), a);
    else route.push(a, lane(r, h));
  };
  if (vVert === tVert && cRoad === tRoad && straightOpen(w, vVert, cRoad, cAlong, tAlong)) {
    const h = vVert ? (tAlong < cAlong ? 0 : 2) : tAlong < cAlong ? 3 : 1;
    at(vVert, cRoad, h, cAlong);
    at(vVert, cRoad, h, tAlong);
    return setRoute(v, route, h);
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
    const sx = vVert ? lane(cRoad, h0) : cAlong;
    const sy = vVert ? cAlong : lane(cRoad, h0);
    const start = nextNode(w, sx, sy, h0);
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
        if (!linkOpen(w, k, l, d)) continue;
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
  return setRoute(v, route, best.hf);
}

/** Every street stretch between two points along one road is open. */
function straightOpen(w: World, vert: boolean, road: number, a: number, b: number): boolean {
  const lo = Math.floor(Math.min(a, b) / P);
  const hi = Math.floor(Math.max(a, b) / P);
  for (let s = lo; s <= hi; s++) {
    // only the stretches actually driven along: from crossing s towards s + 1
    const from = s * P + MID;
    const to = (s + 1) * P + MID;
    if (Math.max(a, b) <= from || Math.min(a, b) >= to) continue;
    if (!(vert ? linkOpen(w, road, s, 2) : linkOpen(w, s, road, 1))) return false;
  }
  return true;
}

function setRoute(v: Vehicle, route: number[], h: number): boolean {
  v.route = route;
  v.ri = 0;
  v.h = h;
  v.wait = 0;
  return true;
}

/** Traffic: on to the next crossing, picking a way out of it. */
function planTraffic(w: World, v: Vehicle): void {
  let node = nextNode(w, v.x, v.y, v.h);
  // turned round inside a crossing whose street ahead is closed: choose at this crossing
  if (node && !linkOpen(w, node[0] - DX[v.h], node[1] - DY[v.h], v.h)) {
    const here: [number, number] = [node[0] - DX[v.h], node[1] - DY[v.h]];
    node = hasNode(w, here[0], here[1]) ? here : null;
  }
  const back = (v.h + 2) & 3;
  if (!node) {
    // dead end: turn round where it stands
    const vert = (v.h & 1) === 0;
    const r = vert ? Math.floor(v.x / P) : Math.floor(v.y / P);
    setRoute(v, vert ? [lane(r, back), v.y] : [v.x, lane(r, back)], back);
    return;
  }
  const [k, l] = node;
  const opts: number[] = [];
  for (const h of [v.h, (v.h + 1) & 3, (v.h + 3) & 3]) if (linkOpen(w, k, l, h)) opts.push(h);
  let out = back;
  if (opts.length && v.flee > 0) {
    // the way that ends furthest from the trouble
    let bd = -1;
    for (const h of opts) {
      const d = dist((k + DX[h]) * P + MID, (l + DY[h]) * P + MID, v.fleeX, v.fleeY);
      if (d > bd) {
        bd = d;
        out = h;
      }
    }
  } else if (opts.length) {
    // straight on twice as often as a turn
    const weights = opts.map((h) => (h === v.h ? 2 : 1));
    let pick = nextInt(w.trng, weights.reduce((a, b) => a + b, 0));
    for (let i = 0; i < opts.length; i++) {
      pick -= weights[i];
      if (pick < 0) {
        out = opts[i];
        break;
      }
    }
  }
  setRoute(v, turnPoints(k, l, v.h, out), out);
}

/** What is in the way ahead: 0 nothing, 1 a car in the lane, 2 someone on foot
 *  (or a car held up by someone on foot, which counts the same: squeezing
 *  past it would only lead into them). */
function blockedAhead(w: World, v: Vehicle, fx: number, fy: number): number {
  let out = 0;
  for (const o of w.vehicles) {
    if (o === v) continue;
    const rx = o.x - v.x;
    const ry = o.y - v.y;
    const along = (rx * fx + ry * fy) / ONE;
    if (along <= 0 || along > VEHICLE.carAhead) continue;
    const lat = Math.abs(rx * fy - ry * fx) / ONE;
    if (lat < 1700) {
      if (o.foot > 0) return 2;
      out = 1;
    }
  }
  for (const u of w.units) {
    if (u.hp <= 0 || u.ride || u.layer || (v.ram >> u.kind) & 1) continue;
    const rx = u.x - v.x;
    const ry = u.y - v.y;
    const along = (rx * fx + ry * fy) / ONE;
    if (along <= 0 || along > VEHICLE.footAhead) continue;
    const lat = Math.abs(rx * fy - ry * fx) / ONE;
    if (lat < 1300) return 2;
  }
  return out;
}

/** Turn round in the road and head back the way it came. */
function turnRound(v: Vehicle): void {
  const now = Math.abs(v.fy) > Math.abs(v.fx) ? (v.fy < 0 ? 0 : 2) : v.fx > 0 ? 1 : 3;
  const back = (now + 2) & 3;
  const vert = (now & 1) === 0;
  const r = vert ? Math.floor(v.x / P) : Math.floor(v.y / P);
  setRoute(v, vert ? [lane(r, back), v.y] : [v.x, lane(r, back)], back);
}

function scare(w: World, v: Vehicle): void {
  for (const inc of w.incidents) {
    const fear = EVENT_KINDS[inc.kind]?.fear ?? 0;
    if (!fear || w.tick - inc.tick > 40) continue;
    if (dist(inc.x, inc.y, v.x, v.y) > fear + VEHICLE.fearExtra) continue;
    const fresh = v.flee <= 0;
    v.flee = VEHICLE.fleeFor;
    v.fleeX = inc.x;
    v.fleeY = inc.y;
    // heading towards it: turn round now
    // the way it is moving now (v.h is where its route ends up, maybe round a corner)
    const now = Math.abs(v.fy) > Math.abs(v.fx) ? (v.fy < 0 ? 0 : 2) : v.fx > 0 ? 1 : 3;
    const toward = (inc.x - v.x) * DX[now] + (inc.y - v.y) * DY[now] > 0;
    if (fresh && toward) turnRound(v);
    return;
  }
}

export function stepVehicles(w: World): void {
  for (const v of w.vehicles) {
    if (v.mode === PARKED) continue;
    if (v.mode === TRAFFIC) {
      if (v.flee > 0) v.flee--;
      if ((w.tick + v.id) % 10 === 0) scare(w, v);
      if (v.ri >= v.route.length) planTraffic(w, v);
    }
    if (v.ri >= v.route.length) {
      v.speed = 0;
      continue;
    }
    const tx = v.route[v.ri];
    const ty = v.route[v.ri + 1];
    const [fx, fy] = normalize(tx - v.x, ty - v.y);
    const what = blockedAhead(w, v, fx, fy);
    // a car may squeeze past another car after a wait, never past people
    const stuck = what === 2 || (what === 1 && v.past <= 0);
    // a held driver keeps the car standing until released
    const held = v.mode === DRIVEN && v.riders.length > 0 && !!w.units.find((x) => x.id === v.riders[0])?.hold;
    const want = stuck || held ? 0 : v.mode === DRIVEN ? VEHICLE.drive : v.flee > 0 ? VEHICLE.flee : VEHICLE.cruise;
    v.speed = v.speed < want ? Math.min(want, v.speed + VEHICLE.accel) : Math.max(want, v.speed - VEHICLE.accel * 2);
    if (what === 2) {
      v.speed = 0;
      v.wait = 0;
      // ordinary traffic gives up and goes another way; anyone else waits
      if (++v.foot > VEHICLE.turnAfter && v.mode === TRAFFIC && v.role === CAR_ORDINARY) {
        v.foot = 0;
        turnRound(v);
      }
    } else if (stuck) {
      v.speed = 0;
      v.foot = 0;
      if (++v.wait > VEHICLE.waitPast) {
        v.past = VEHICLE.pastFor;
        v.wait = 0;
      }
    } else {
      v.wait = 0;
      v.foot = 0;
    }
    if (v.past > 0) v.past--;
    let budget = v.speed;
    while (budget > 0 && v.ri < v.route.length) {
      const wx = v.route[v.ri];
      const wy = v.route[v.ri + 1];
      const d = dist(v.x, v.y, wx, wy);
      if (d <= budget) {
        v.x = wx;
        v.y = wy;
        budget -= d;
        v.ri += 2;
      } else {
        const [dx, dy] = normalize(wx - v.x, wy - v.y);
        v.x += Math.trunc((dx * budget) / ONE);
        v.y += Math.trunc((dy * budget) / ONE);
        budget = 0;
      }
      // face along the road; a short sideways hop (changing lanes) keeps the facing
      if (v.ri < v.route.length || d > budget) {
        const nx = v.route[Math.min(v.ri, v.route.length - 2)];
        const ny = v.route[Math.min(v.ri, v.route.length - 2) + 1];
        const [ax, ay] = normalize(nx - v.x, ny - v.y);
        const seg = dist(v.x, v.y, nx, ny);
        const across = Math.abs(v.fx * ax + v.fy * ay) < (ONE * ONE) >> 1;
        if ((ax || ay) && !(across && seg < 2600)) {
          v.fx = ax;
          v.fy = ay;
        }
      }
    }
    if (v.mode === DRIVEN && v.ri >= v.route.length) v.speed = 0;
    for (const id of v.riders) {
      const u = w.units.find((x) => x.id === id);
      if (!u) continue;
      u.x = v.x;
      u.y = v.y;
      u.fx = v.fx;
      u.fy = v.fy;
    }
  }
}

/** A walkable spot beside a car for the i-th person getting out. */
export function exitSpot(w: World, v: Vehicle, i: number): [number, number] {
  const side = i & 1 ? 1 : -1;
  const ox = v.x + (((-v.fy * 2200) / ONE) | 0) * side + (((v.fx * ((i >> 1) * 1200 - 600)) / ONE) | 0);
  const oy = v.y + (((v.fx * 2200) / ONE) | 0) * side + (((v.fy * ((i >> 1) * 1200 - 600)) / ONE) | 0);
  const [tx, ty] = nearestWalkable(w.map, tileOf(ox), tileOf(oy));
  return [tileCenter(tx), tileCenter(ty)];
}
