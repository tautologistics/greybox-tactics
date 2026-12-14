// Line of fire: who counts as an enemy, whether a shot can get from one person
// to another past walls, roofs, raised decks and passing trains, and the
// height advantage of shooting from above.

import { HEIGHT } from '../content/combat.ts';
import { rangeAt } from './cover.ts';
import { longestReach } from './loadout.ts';
import { type GameMap, isBlocked, layerHeight, tileOf } from './map.ts';
import { dist, idiv } from './math.ts';
import { gangRecognises } from './gangs.ts';
import { policeFoe, policeKnows, policeRecognises } from './police.ts';
import { type Mover, TRAIN, trainsAt } from './transit.ts';
import { AGENT, CIVILIAN, HOSTILE, POLICE, type Unit } from './unit.ts';
import { vehicleById } from './vehicle.ts';
import { tileLine } from './vision.ts';
import type { World } from './worldState.ts';

export function isEnemy(world: World, shooter: Unit, target: Unit): boolean {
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
  return unit.layer ? layerHeight(world.map, unit.layer) : 0;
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
  const hw = 1300;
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
    if (Math.max(h0, h1) >= line.height && Math.min(h0, h1) <= line.height + 30) return true;
  }
  return false;
}

/**
 * Line of fire between two tiles, letting either end lean one tile sideways
 * (around a corner or over a wall edge). A unit tucked against a wall can
 * shoot and be shot this way, and the wall then gives it full cover.
 */
export function fireLine(map: GameMap, ax: number, ay: number, bx: number, by: number): boolean {
  if (tileLine(map, ax, ay, bx, by)) return true;
  const dx = bx - ax;
  const dy = by - ay;
  const side = (dx < 0 ? -dx : dx) >= (dy < 0 ? -dy : dy);
  const ox = side ? 0 : 1;
  const oy = side ? 1 : 0;
  for (let i = -1; i <= 1; i++) {
    const lax = ax + ox * i;
    const lay = ay + oy * i;
    if (i !== 0 && isBlocked(map, lax, lay)) continue;
    for (let j = -1; j <= 1; j++) {
      if (i === 0 && j === 0) continue;
      const lbx = bx + ox * j;
      const lby = by + oy * j;
      if (j !== 0 && isBlocked(map, lbx, lby)) continue;
      if (tileLine(map, lax, lay, lbx, lby)) return true;
    }
  }
  return false;
}

/** A clear line of fire from shooter to target (walls, levels and train carriages). */
export function fireClear(world: World, shooter: Unit, target: Unit): boolean {
  if (trainBlocks(world, shooter, target)) return false;
  // across levels there's no leaning round corners: the sloped line decides
  if (shooter.layer || target.layer || shooter.ride < 0 || target.ride < 0) return clearLine(world, shooter, target);
  return fireLine(world.map, tileOf(shooter.x), tileOf(shooter.y), tileOf(target.x), tileOf(target.y));
}

/** In weapon range with a clear line of fire. */
export function canHit(world: World, unit: Unit, target: Unit): boolean {
  // an attack order makes its target an enemy, even an officer who isn't after you yet
  if (target.hp <= 0 || unit.weapon < 0 || (!isEnemy(world, unit, target) && unit.focus !== target.id)) return false;
  if (dist(unit.x, unit.y, target.x, target.y) > rangeAt(world, unit, target, longestReach(unit))) return false;
  return fireClear(world, unit, target);
}
