// SPDX-License-Identifier: Apache-2.0
// Line of fire: who counts as an enemy, whether a shot can get from one person
// to another past buildings, roof edges, raised walkways, crates, cars and
// passing trains, and the height advantage of shooting from above.
//
// A shot is a straight line from the shooter's gun to the target's chest
// (HEIGHT.fire above each one's floor), followed exactly through every map
// tile it crosses, the two ends' own tiles included: on a roof, that is the
// roof itself, so a shooter back from the edge can't fire down steeply past
// it. Each tile it crosses stops it if the line passes below the tile's top
// there. Crates, low walls and cars next to either end don't: the person
// behind one fires over it, or is fired at over it, and it gives them half
// cover instead (cover.ts). On the street a shooter may lean out to one side
// to fire around a corner, and a target that is itself firing can be hit
// leaning out the same way. Smoke clouds stop sight and shots alike
// (smoke.ts). All integer arithmetic: positions in mm, heights
// in decimetres.

import { HEIGHT, OVER_NEAR } from '#theme/content/combat.ts';
import { rangeAt } from './cover.ts';
import { longestReach } from './loadout.ts';
import { CAR_HEIGHT, type GameMap, climbTicks, escapeAt, escapeHeight, floorAt, groundAtMm, isBlocked, TILE, tileCenter, tileOf, topAt } from './map.ts';
import { VEHICLE } from '#theme/content/vehicles.ts';
import { STAIRS } from '#theme/content/world.ts';
import { dist, idiv, normalize, ONE } from './math.ts';
import { gangRecognises } from './gangs.ts';
import { pinned } from './nerve.ts';
import { smokeBlocks } from './smoke.ts';
import { policeFoe, policeKnows, policeRecognises } from './police.ts';
import { type Mover, TRAIN, trainsAt } from './transit.ts';
import { AGENT, CIVILIAN, HOSTILE, POLICE, type Unit } from './unit.ts';
import { onCar, vehicleById } from './vehicle.ts';
import { tileLine } from './vision.ts';
import type { World } from './worldState.ts';

/**
 * Never a target, whatever the order (Chris, 2026-12-22: an agent shot dead the
 * target he had just caught on the lasso): a captive on the lasso fights no one
 * and no one fires on them; agents never fire on anyone in the squad's charge or
 * to be taken alive (the mission's ward). Every way a shooter comes to fire at
 * someone (picking a target, an attack order, a Fire here zone, keeping on at the
 * last target) asks this first, so no order can get round it.
 */
export function offLimits(world: World, shooter: Unit, target: Unit): boolean {
  if (shooter.tether || target.tether) return true;
  return shooter.kind === AGENT && !!world.mission && world.mission.ward === target.id;
}

export function isEnemy(world: World, shooter: Unit, target: Unit): boolean {
  if (offLimits(world, shooter, target)) return false;
  // someone in the squad's charge is fair game to a gang that has woken up
  if (target.ward && shooter.kind === HOSTILE) return shooter.alert > 0 && !shooter.ride;
  if (shooter.kind === CIVILIAN || target.kind === CIVILIAN) return false;
  // from a car only agents shoot (passengers, or anyone once it stops); those inside can be shot at, the car taking most of it
  if (shooter.ride && !firesFromCar(world, shooter)) return false;
  if (target.ride > 0 && !vehicleById(world, target.ride)) return false;
  // police go after anyone seen shooting, and those wanted fight back
  if (shooter.kind === POLICE) return target.kind !== POLICE && (policeFoe(world, target) || policeRecognises(world, shooter, target));
  // agents fight police only while wanted, or when an officer is going after
  // them: shooting at an agent, or out hunting agents its squad recognises
  // (Chris, 2026-12-14: recognition alone is no reason to open fire)
  if (target.kind === POLICE && shooter.kind === AGENT) return policeFoe(world, shooter) || policeEngaging(world, target, shooter);
  if (target.kind === POLICE) return policeFoe(world, shooter) || policeKnows(world, target.group, shooter);
  if (shooter.kind === HOSTILE && target.kind === AGENT) return (world.posture[0] !== 0 || shooter.alert > 0) && gangRecognises(world, shooter, target);
  return shooter.kind === AGENT && target.kind === HOSTILE;
}

/** The officer is going after agents: shooting at one, or alerted and hunting
 *  agents its squad knows by sight. */
export function policeEngaging(world: World, officer: Unit, agent: Unit): boolean {
  if (!officer.alert) return false;
  if (officer.target) {
    const aim = world.units.find((unit) => unit.id === officer.target);
    if (aim && aim.kind === AGENT) return true;
  }
  return policeKnows(world, officer.group, agent);
}

/** An agent in a car may shoot: a passenger, or the driver once it has stopped. */
export function firesFromCar(world: World, shooter: Unit): boolean {
  // anyone aboard a train shoots out of its windows
  if (shooter.ride < 0) return true;
  if (shooter.kind !== AGENT) return false;
  const car = vehicleById(world, shooter.ride);
  return !!car && !car.wreck && (car.riders[0] !== shooter.id || car.speed === 0);
}

/** Height (decimetres) of the floor a unit stands on. */
export function floorOf(world: World, unit: Unit): number {
  if (unit.ride < 0) return world.map.rail?.height ?? 0;
  const tx = tileOf(unit.x);
  const ty = tileOf(unit.y);
  if (unit.climb > 0) return climbFloor(world.map, unit, tx, ty);
  return floorAt(world.map, unit.layer, tx, ty);
}

/** On a ladder or fire escape: the height it has reached (`unit.climb`, ticks
 *  from the ground end + 1): evenly up a ladder; on a fire escape as
 *  escapeHeight has it. */
export function climbFloor(map: GameMap, unit: Unit, tx: number, ty: number): number {
  const i = ty * map.w + tx;
  const ticks = climbTicks(map, i);
  const stair = map.stair ? map.stair[i] : 0;
  if (!ticks || !stair) return floorAt(map, unit.layer, tx, ty);
  const low = floorAt(map, 0, tx, ty);
  const pos = Math.min(Math.max(unit.climb - 1, 0), ticks);
  const escape = escapeAt(map, i);
  if (escape) return low + escapeHeight(escape, pos);
  return low + Math.floor(((floorAt(map, stair, tx, ty) - low) * pos) / ticks);
}

/** Extra view radius (tiles) from a floor this high. */
export function viewBonus(floor: number): number {
  return Math.min(HEIGHT.viewMax, idiv(floor, HEIGHT.viewPer));
}

/** True when the shooter stands high enough above the target to have the high ground. */
export function hasHighGround(world: World, shooter: Unit, target: Unit): boolean {
  return floorOf(world, shooter) - floorOf(world, target) >= HEIGHT.rise;
}

export function clearLine(world: World, shooter: Unit, target: Unit): boolean {
  // nobody sees into, out of or through a smoke cloud
  if (smokeBlocks(world, shooter.x, shooter.y, target.x, target.y)) return false;
  if (!shooter.layer && !target.layer && shooter.ride >= 0 && target.ride >= 0) return tileLine(world.map, tileOf(shooter.x), tileOf(shooter.y), tileOf(target.x), tileOf(target.y));
  return tileLine(world.map, tileOf(shooter.x), tileOf(shooter.y), tileOf(target.x), tileOf(target.y), floorOf(world, shooter) + HEIGHT.eye, floorOf(world, target) + HEIGHT.eye);
}

/** Train carriages this tick (worked out once a tick: a pure function of map and tick). */
export let carsMemo: { m: GameMap | null; tick: number; cars: Mover[] } = { m: null, tick: -1, cars: [] };

export function carriages(world: World): Mover[] {
  if (!world.map.rail) return [];
  if (carsMemo.m !== world.map || carsMemo.tick !== world.tick) carsMemo = { m: world.map, tick: world.tick, cars: trainsAt(world.map, world.tick) };
  return carsMemo.cars;
}

/** A carriage's body (3 m tall on the deck) stands in the line of fire from shooter to target.
 *  Those aboard that carriage shoot out of it and are shot through it. */
export function trainBlocks(world: World, shooter: Unit, target: Unit): boolean {
  const cars = carriages(world);
  if (!cars.length) return false;
  const line = world.map.rail!;
  const hl = TRAIN.carLength >> 1;
  const hw = TRAIN.carWidth >> 1;
  const ha = floorOf(world, shooter) + HEIGHT.eye;
  const hb = floorOf(world, target) + HEIGHT.eye;
  const dx = target.x - shooter.x;
  const dy = target.y - shooter.y;
  for (const carriage of cars) {
    const ex = line.vert ? hw : hl;
    const ey = line.vert ? hl : hw;
    const x0 = carriage.x - ex;
    const x1 = carriage.x + ex;
    const y0 = carriage.y - ey;
    const y1 = carriage.y + ey;
    const inside = (unit: Unit): boolean => unit.x >= x0 && unit.x <= x1 && unit.y >= y0 && unit.y <= y1;
    if (inside(shooter) || inside(target)) continue;
    // the part of the line (in thousandths) that crosses the box
    let t0 = 0;
    let t1 = 1000;
    const slab = (start: number, delta: number, lo: number, hi: number): boolean => {
      if (delta === 0) return start >= lo && start <= hi;
      let u0 = idiv((lo - start) * 1000, delta);
      let u1 = idiv((hi - start) * 1000, delta);
      if (u0 > u1) [u0, u1] = [u1, u0];
      t0 = Math.max(t0, u0);
      t1 = Math.min(t1, u1);
      return t0 <= t1;
    };
    if (!slab(shooter.x, dx, x0, x1) || !slab(shooter.y, dy, y0, y1)) continue;
    const h0 = ha + idiv((hb - ha) * t0, 1000);
    const h1 = ha + idiv((hb - ha) * t1, 1000);
    if (Math.max(h0, h1) >= line.height && Math.min(h0, h1) <= line.height + TRAIN.carHeight) return true;
  }
  return false;
}

/** A position on a line, as the fraction `num / den` of the way along. */
interface Along {
  num: number;
  den: number;
}

/** The line, at `at` of the way from height `ha` to `hb`, passes below `top`. */
function below(ha: number, hb: number, at: Along, top: number): boolean {
  return (ha - top) * at.den + (hb - ha) * at.num < 0;
}

/** The line, at `at` of the way from height `ha` to `hb`, is at or above `level`. */
function atOrAbove(ha: number, hb: number, at: Along, level: number): boolean {
  return (ha - level) * at.den + (hb - ha) * at.num >= 0;
}

/** The tile stops a line that runs from `from` to `to` of the way along,
 *  rising or falling from height `ha` to `hb` overall: a building, roof or
 *  pillar the line passes below the top of; a crate, low wall or parked car
 *  likewise unless it is within OVER_NEAR tiles of an end (tiles (ax, ay) and (bx, by)); a
 *  raised walkway's deck the line passes through. Off the map stops it. */
function tileStops(map: GameMap, tx: number, ty: number, from: Along, to: Along, ha: number, hb: number, ax: number, ay: number, bx: number, by: number): boolean {
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return true;
  const i = ty * map.w + tx;
  if (map.blocked[i]) {
    if (map.low && map.low[i]) {
      const nearA = Math.abs(tx - ax) <= OVER_NEAR && Math.abs(ty - ay) <= OVER_NEAR;
      const nearB = Math.abs(tx - bx) <= OVER_NEAR && Math.abs(ty - by) <= OVER_NEAR;
      if (nearA || nearB) return false;
    }
    const top = topAt(map, i);
    if (ha === hb) return ha < top;
    return below(ha, hb, from, top) || below(ha, hb, to, top);
  }
  if (map.deck && map.deck[i] && map.roof && map.roof[i]) {
    // through the deck's thickness: one end of this stretch at or above its
    // underside and the other at or below its top (or one inside it)
    const top = floorAt(map, map.roof[i], tx, ty);
    const under = top - HEIGHT.deck;
    const fromAbove = atOrAbove(ha, hb, from, under);
    const toAbove = atOrAbove(ha, hb, to, under);
    const fromOver = !below(ha, hb, from, top + 1);
    const toOver = !below(ha, hb, to, top + 1);
    return (fromAbove || toAbove) && !(fromOver && toOver);
  }
  if (map.ground && map.ground[i]) {
    // raised ground: the line passes below its surface (a retaining wall, a
    // ramp's side, a stair) where it is lower than the ground there
    const top = map.ground[i];
    if (ha === hb) return ha < top;
    return below(ha, hb, from, top) || below(ha, hb, to, top);
  }
  return false;
}

/**
 * A shot's straight path from (ax, ay) at height ha to (bx, by) at height hb
 * (mm; decimetres above the ground) clears the map: buildings, roof edges,
 * pillars, raised walkways, and crates, low walls and parked cars that aren't
 * next to either end. Every tile the line crosses is checked, both ends'
 * tiles included. Where it passes exactly through a tile corner it squeezes
 * between the two tiles beside it unless both stop it.
 */
export function shotPath(map: GameMap, ax: number, ay: number, ha: number, bx: number, by: number, hb: number): boolean {
  let tx = tileOf(ax);
  let ty = tileOf(ay);
  const endX = tileOf(bx);
  const endY = tileOf(by);
  const dx = bx - ax;
  const dy = by - ay;
  const sx = dx > 0 ? 1 : -1;
  const sy = dy > 0 ? 1 : -1;
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  // the next tile edge across each way, as a distance (mm) along that axis
  // from the start; the fraction of the way along is that over adx (or ady)
  let edgeX = adx ? Math.abs((dx > 0 ? (tx + 1) * TILE : tx * TILE) - ax) : 0;
  let edgeY = ady ? Math.abs((dy > 0 ? (ty + 1) * TILE : ty * TILE) - ay) : 0;
  const startX = tx;
  const startY = ty;
  const from: Along = { num: 0, den: 1 };
  const to: Along = { num: 0, den: 1 };
  for (let guard = 0; guard < map.w + map.h + 4; guard++) {
    const last = tx === endX && ty === endY;
    // where the line leaves this tile: across x first, across y first, or exactly at a corner
    let crossX = false;
    let crossY = false;
    if (last) {
      to.num = 1;
      to.den = 1;
    } else if (!ady || (adx && edgeX * ady < edgeY * adx)) {
      to.num = edgeX;
      to.den = adx;
      crossX = true;
    } else if (!adx || edgeY * adx < edgeX * ady) {
      to.num = edgeY;
      to.den = ady;
      crossY = true;
    } else {
      to.num = edgeX;
      to.den = adx;
      crossX = true;
      crossY = true;
    }
    if (tileStops(map, tx, ty, from, to, ha, hb, startX, startY, endX, endY)) return false;
    if (last) return true;
    if (crossX && crossY) {
      // a corner: blocked only if the tiles on both sides of it stop the line there
      if (tileStops(map, tx + sx, ty, to, to, ha, hb, startX, startY, endX, endY) && tileStops(map, tx, ty + sy, to, to, ha, hb, startX, startY, endX, endY)) return false;
    }
    if (crossX) {
      tx += sx;
      edgeX += TILE;
    }
    if (crossY) {
      ty += sy;
      edgeY += TILE;
    }
    from.num = to.num;
    from.den = to.den;
  }
  return true;
}

/** How many halvings missStops takes to find where a round stops (a round
 *  a few dozen metres long is placed to within a few centimetres). */
const STOP_STEPS = 10;

/** Where a missed round from (ax, ay) towards (bx, by), both at fire height
 *  on the street, stops: (bx, by) if nothing on the map is in the way, else
 *  the farthest point along it with a clear path, which is on the face of
 *  the pillar, wall or crate it hits. Written to `out`. */
export function missStops(map: GameMap, ax: number, ay: number, bx: number, by: number, out: { x: number; y: number }): void {
  out.x = bx;
  out.y = by;
  // fire height above the ground at each end (raised ground)
  const ha = groundAtMm(map, ax, ay) + HEIGHT.fire;
  const hb = groundAtMm(map, bx, by) + HEIGHT.fire;
  if (shotPath(map, ax, ay, ha, bx, by, hb)) return;
  // the clear part of a straight path only grows towards its start
  let clear = 0;
  let blocked = 1024;
  for (let step = 0; step < STOP_STEPS; step++) {
    const mid = (clear + blocked) >> 1;
    const x = ax + idiv((bx - ax) * mid, 1024);
    const y = ay + idiv((by - ay) * mid, 1024);
    if (shotPath(map, ax, ay, ha, x, y, ha + idiv((hb - ha) * mid, 1024))) clear = mid;
    else blocked = mid;
  }
  out.x = ax + idiv((bx - ax) * clear, 1024);
  out.y = ay + idiv((by - ay) * clear, 1024);
}

/** A car on the street (driving, or stopped without being parked into the
 *  map) stands in the line from (ax, ay) at ha to (bx, by) at hb below its
 *  roof. Cars someone at either end rides in, and cars either end is next to
 *  (it fires over the bonnet, or is fired at over it), don't count. */
export function carBlocks(world: World, ax: number, ay: number, ha: number, bx: number, by: number, hb: number, skipA: number, skipB: number): boolean {
  const hl = VEHICLE.length >> 1;
  const hw = VEHICLE.width >> 1;
  const reach = hl + TILE;
  const minX = Math.min(ax, bx) - reach;
  const maxX = Math.max(ax, bx) + reach;
  const minY = Math.min(ay, by) - reach;
  const maxY = Math.max(ay, by) + reach;
  for (const car of world.vehicles) {
    if (car.x < minX || car.x > maxX || car.y < minY || car.y > maxY) continue;
    if (car.cells.length || car.id === skipA || car.id === skipB) continue;
    if (onCar(car, ax, ay, TILE) || onCar(car, bx, by, TILE)) continue;
    // both ends in the car's own frame: along its length and across it
    const a0 = idiv((ax - car.x) * car.fx + (ay - car.y) * car.fy, ONE);
    const c0 = idiv((ax - car.x) * car.fy - (ay - car.y) * car.fx, ONE);
    const a1 = idiv((bx - car.x) * car.fx + (by - car.y) * car.fy, ONE);
    const c1 = idiv((bx - car.x) * car.fy - (by - car.y) * car.fx, ONE);
    // the part of the line (in thousandths) inside the car's outline
    let t0 = 0;
    let t1 = 1000;
    const slab = (start: number, delta: number, half: number): boolean => {
      if (delta === 0) return start >= -half && start <= half;
      let u0 = idiv((-half - start) * 1000, delta);
      let u1 = idiv((half - start) * 1000, delta);
      if (u0 > u1) [u0, u1] = [u1, u0];
      t0 = Math.max(t0, u0);
      t1 = Math.min(t1, u1);
      return t0 <= t1;
    };
    if (!slab(a0, a1 - a0, hl) || !slab(c0, c1 - c0, hw)) continue;
    const h0 = ha + idiv((hb - ha) * t0, 1000);
    const h1 = ha + idiv((hb - ha) * t1, 1000);
    if (Math.min(h0, h1) < groundAtMm(world.map, car.x, car.y) + CAR_HEIGHT) return true;
  }
  return false;
}

/** The last clear line fireClear found: where it was fired from, as the
 *  shooter's offset (mm) from where it stands (x, y), and where it reached
 *  the target, as the target's offset (tx, ty); 0 for an end that didn't lean
 *  out. Set by each call; read straight after (shoot), never kept between
 *  ticks. */
export const fireLean = { x: 0, y: 0, tx: 0, ty: 0 };

/** The ways to try a line on the street, leaning out or not: the shooter
 *  standing, then leaning either side; then, where the target may lean (only
 *  when picking spots and looking out for a shot), each of those against the
 *  target leaning either side. -1, 0 and 1 for each end, along the line's
 *  left side. */
const LEANS: [number, number][] = [
  [0, 0],
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

/** Some way of leaning (LEANS) gives a clear shot on the street from (ax, ay)
 *  to (bx, by), both at fire height: the map's obstacles, and cars when
 *  `world` is given. The shooter may stand (unless `mustLean`) and may lean
 *  (if `shooterLeans`); the target may lean if `targetLeans`. Each end leans
 *  out only to a spot on open ground. Sets fireLean to both ends' offsets for
 *  the way found. */
function leanedPath(map: GameMap, world: World | null, ax: number, ay: number, bx: number, by: number, shooterLeans: boolean, targetLeans: boolean, mustLean: boolean, skipA: number, skipB: number): boolean {
  // the line's left side, HEIGHT.lean long (worked out once a lean is tried)
  let lx = 0;
  let ly = 0;
  for (const [i, j] of LEANS) {
    if (j !== 0 && !targetLeans) break;
    if ((i === 0 && mustLean) || (i !== 0 && !shooterLeans)) continue;
    if ((i !== 0 || j !== 0) && lx === 0 && ly === 0) {
      const [ux, uy] = normalize(bx - ax, by - ay);
      lx = idiv(-uy * HEIGHT.lean, ONE);
      ly = idiv(ux * HEIGHT.lean, ONE);
    }
    const sx = ax + lx * i;
    const sy = ay + ly * i;
    const ex = bx + lx * j;
    const ey = by + ly * j;
    if (i !== 0 && isBlocked(map, tileOf(sx), tileOf(sy))) continue;
    if (j !== 0 && isBlocked(map, tileOf(ex), tileOf(ey))) continue;
    // each end at fire height above the ground it stands on (raised ground);
    // a lean stays on that ground, never out over a drop
    const ha = groundAtMm(map, ax, ay) + HEIGHT.fire;
    const hb = groundAtMm(map, bx, by) + HEIGHT.fire;
    if (i !== 0 && Math.abs(groundAtMm(map, sx, sy) + HEIGHT.fire - ha) > STAIRS.step) continue;
    if (j !== 0 && Math.abs(groundAtMm(map, ex, ey) + HEIGHT.fire - hb) > STAIRS.step) continue;
    if (!shotPath(map, sx, sy, ha, ex, ey, hb)) continue;
    if (world && carBlocks(world, sx, sy, ha, ex, ey, hb, skipA, skipB)) continue;
    fireLean.x = sx - ax;
    fireLean.y = sy - ay;
    fireLean.tx = ex - bx;
    fireLean.ty = ey - by;
    return true;
  }
  return false;
}

/**
 * Line of fire between two street tiles, for picking spots to shoot from
 * (cover, guard spots): from tile centre to tile centre at fire height, either
 * end leaning out. Cars on the street are left out (they move).
 */
export function fireLine(map: GameMap, ax: number, ay: number, bx: number, by: number): boolean {
  return leanedPath(map, null, tileCenter(ax), tileCenter(ay), tileCenter(bx), tileCenter(by), true, true, false, 0, 0);
}

/** Looking out for a shot: leaning out one way or the other (not standing
 *  where it is), the unit would have a line on the street to the foe if the
 *  foe stood up or leaned out too. Sets fireLean (x, y: where it would lean). */
export function lookOutLine(world: World, unit: Unit, foe: Unit): boolean {
  fireLean.x = 0;
  fireLean.y = 0;
  fireLean.tx = 0;
  fireLean.ty = 0;
  if (unit.layer || foe.layer || unit.ride || foe.ride || trainBlocks(world, unit, foe) || smokeBlocks(world, unit.x, unit.y, foe.x, foe.y)) return false;
  return leanedPath(world.map, world, unit.x, unit.y, foe.x, foe.y, true, true, true, 0, 0);
}

/** A clear line of fire from shooter to target, gun to chest: buildings, roof
 *  edges, walkways, crates and cars (not those next to either end), train
 *  carriages. The target is where its body is: leaned out from cover if it is
 *  out (outUntil), else where it stands. On the street the shooter may lean
 *  out to fire, unless pinned down; across levels (roofs, walkways, trains)
 *  it can't. Sets fireLean (tx, ty: the target's lean, if it was out). */
export function fireClear(world: World, shooter: Unit, target: Unit): boolean {
  fireLean.x = 0;
  fireLean.y = 0;
  fireLean.tx = 0;
  fireLean.ty = 0;
  if (trainBlocks(world, shooter, target) || smokeBlocks(world, shooter.x, shooter.y, target.x, target.y)) return false;
  const skipA = shooter.ride > 0 ? shooter.ride : 0;
  const skipB = target.ride > 0 ? target.ride : 0;
  if (shooter.layer || target.layer || shooter.ride < 0 || target.ride < 0) {
    const ha = floorOf(world, shooter) + HEIGHT.fire;
    const hb = floorOf(world, target) + HEIGHT.fire;
    return shotPath(world.map, shooter.x, shooter.y, ha, target.x, target.y, hb) && !carBlocks(world, shooter.x, shooter.y, ha, target.x, target.y, hb, skipA, skipB);
  }
  const out = target.outUntil > world.tick;
  const ox = out ? target.outX : 0;
  const oy = out ? target.outY : 0;
  if (!leanedPath(world.map, world, shooter.x, shooter.y, target.x + ox, target.y + oy, !pinned(shooter), false, false, skipA, skipB)) return false;
  fireLean.tx = ox;
  fireLean.ty = oy;
  return true;
}

/** In weapon range with a clear line of fire. */
export function canHit(world: World, unit: Unit, target: Unit): boolean {
  // an attack order makes its target an enemy, even an officer who isn't after you yet
  if (target.hp <= 0 || unit.weapon < 0 || offLimits(world, unit, target) || (!isEnemy(world, unit, target) && unit.focus !== target.id)) return false;
  if (dist(unit.x, unit.y, target.x, target.y) > rangeAt(world, unit, target, longestReach(unit))) return false;
  return fireClear(world, unit, target);
}
