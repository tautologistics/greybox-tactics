// SPDX-License-Identifier: Apache-2.0
// Car damage: wrecks, fires and explosions, people bailing out of a burning
// car, and cars running people over.

import { POLICE_HEAT, POLICE_RESPONSE, STANCES } from '#theme/content/combat.ts';
import { EVENT_KINDS } from '#theme/content/events.ts';
import { EMS, TRAFFIC_HABITS, VEHICLE } from '#theme/content/vehicles.ts';
import { addEvent } from './civilians.ts';
import { addWantedPts, noteAttack } from './police.ts';
import { applyDamage } from './fighting.ts';
import { TILE, nearestWalkable, tileCenter, tileOf } from './map.ts';
import { ONE, dist, idiv, normalize } from './math.ts';
import { clampToMap } from './movement.ts';
import { stopHere, unloadCar } from './riding.ts';
import { addUnit, unitById } from './spawning.ts';
import { AGENT, CIVILIAN, FLEEING, HOSTILE, POLICE, setPost, type Unit } from './unit.ts';
import { CAR_POLICE, DRIVEN, PARKED, TRAFFIC, type Vehicle, exitSpot, onCar, stamp } from './vehicle.ts';
import type { World } from './worldState.ts';

export const EV_FIRE = EVENT_KINDS.findIndex((kind) => kind.id === 'fire');

export const EV_CRASH = EVENT_KINDS.findIndex((kind) => kind.id === 'crash');

export const EV_BOOM = EVENT_KINDS.findIndex((kind) => kind.id === 'explosion');

/** Damage a car directly (scenarios and tests). */
export function damageCar(world: World, car: Vehicle, dmg: number, by: Unit | null = null): void {
  carDamage(world, car, dmg, by);
}

/** Wear a car down; at VEHICLE.burnAt it catches fire. */
export function carDamage(world: World, car: Vehicle, dmg: number, src: Unit | null): void {
  if (car.wreck || dmg <= 0) return;
  car.hp = Math.max(0, car.hp - dmg);
  if (src) car.by = src.id;
  // firing on a police car is firing on the police
  if (car.role === CAR_POLICE && src && src.kind !== POLICE) {
    src.wanted = world.tick + POLICE_RESPONSE.wanted;
    addWantedPts(world, src, POLICE_HEAT.hitPoliceCar);
  }
  if (!car.burn && car.hp <= VEHICLE.burnAt) igniteCar(world, car);
}

/** It stops where it is and becomes an obstacle (cover). */
export function parkCar(world: World, car: Vehicle): void {
  if (car.mode !== PARKED) {
    car.mode = PARKED;
    stamp(world, car);
  }
  car.route = [];
  car.ri = 0;
  car.speed = 0;
  car.flee = 0;
}

export function igniteCar(world: World, car: Vehicle): void {
  car.burn = 1;
  bailOut(world, car);
  if (EV_FIRE >= 0) addEvent(world, EV_FIRE, car.x, car.y, false);
}

/** Everyone gets out of a car that's on fire; a traffic car's driver runs for it. */
export function bailOut(world: World, car: Vehicle): void {
  if (car.unload) unloadCar(world, car);
  const riders = car.riders.map((id) => unitById(world, id)).filter((unit): unit is Unit => !!unit);
  car.riders = [];
  riders.forEach((unit, i) => {
    unit.ride = 0;
    [unit.x, unit.y] = exitSpot(world, car, i);
    unit.goalX = unit.x;
    unit.goalY = unit.y;
    stopHere(unit);
    setPost(unit, unit.x, unit.y);
  });
  if (car.mode === TRAFFIC) {
    const [cx, cy] = exitSpot(world, car, 0);
    const unit = addUnit(world, CIVILIAN, cx, cy);
    const [dx, dy] = normalize(unit.x - car.x || 1, unit.y - car.y);
    unit.mood = FLEEING;
    unit.react = 1;
    unit.rx = clampToMap(world, unit.x + idiv(dx * TRAFFIC_HABITS.bailRun, ONE), world.map.w * TILE);
    unit.ry = clampToMap(world, unit.y + idiv(dy * TRAFFIC_HABITS.bailRun, ONE), world.map.h * TILE);
  }
  parkCar(world, car);
}

/** Burning cars burn on, then blow up. */
export function carFires(world: World): void {
  for (const car of world.vehicles) {
    if (!car.burn || car.wreck) continue;
    car.burn++;
    // the fire keeps drawing a crowd (and the fire crew)
    if (car.burn % TRAFFIC_HABITS.fireEvery === 0 && EV_FIRE >= 0) addEvent(world, EV_FIRE, car.x, car.y, false);
    if (car.burn >= VEHICLE.burnFor) explodeCar(world, car);
  }
}

export function explodeCar(world: World, car: Vehicle): void {
  car.wreck = 1;
  car.wreckAt = world.tick;
  car.burn = 0;
  car.hp = 0;
  const by = car.by ? unitById(world, car.by) : undefined;
  const blame = by ?? ({ id: 0, kind: CIVILIAN, x: car.x, y: car.y } as Unit);
  if (EV_BOOM >= 0) addEvent(world, EV_BOOM, car.x, car.y);
  // anyone still inside is thrown out, badly hurt
  const inside = car.riders.map((id) => unitById(world, id)).filter((other): other is Unit => !!other);
  car.riders = [];
  inside.forEach((other, i) => {
    other.ride = 0;
    [other.x, other.y] = exitSpot(world, car, i);
    other.goalX = other.x;
    other.goalY = other.y;
    stopHere(other);
    if (other.hp > 0) applyDamage(world, other, blame, VEHICLE.blastInside);
  });
  parkCar(world, car);
  const blastRadius = VEHICLE.blast;
  for (const unit of world.units) {
    if (unit.hp <= 0 || unit.ride || unit.layer || inside.includes(unit)) continue;
    const distance = dist(unit.x, unit.y, car.x, car.y);
    if (distance >= blastRadius) continue;
    applyDamage(world, unit, blame, idiv(VEHICLE.blastDamage * (blastRadius - distance), blastRadius));
  }
  for (const otherCar of world.vehicles) {
    if (otherCar === car || otherCar.wreck) continue;
    const distance = dist(otherCar.x, otherCar.y, car.x, car.y);
    if (distance < blastRadius + (VEHICLE.length >> 1)) carDamage(world, otherCar, idiv(VEHICLE.blastCars * (blastRadius + (VEHICLE.length >> 1) - distance), blastRadius), by ?? null);
  }
}

// ---------------------------------------------------------------- running people over

export const RAM_ENEMIES = (1 << HOSTILE) | (1 << POLICE);

export const RAM_ANYONE = RAM_ENEMIES | (1 << CIVILIAN);

/** Each driven car learns who its driver's stance lets it run over. */
export function setRams(world: World): void {
  for (const car of world.vehicles) {
    car.ram = 0;
    if (car.mode !== DRIVEN || !car.riders.length) continue;
    const driver = unitById(world, car.riders[0]);
    if (!driver || driver.kind !== AGENT) continue;
    const runOverRule = STANCES[driver.stance]?.runOver ?? 0;
    car.ram = runOverRule >= 2 ? RAM_ANYONE : runOverRule === 1 ? RAM_ENEMIES : 0;
  }
}

/** A squad car going fast enough hurts whoever its driver's stance lets it hit. */
export function runOvers(world: World): void {
  for (const car of world.vehicles) {
    if (!car.ram || car.mode !== DRIVEN || car.speed < VEHICLE.hitSpeed) continue;
    const driver = unitById(world, car.riders[0]);
    if (!driver) continue;
    for (const unit of world.units) {
      if (unit.hp <= 0 || unit.ride || unit.layer || !((car.ram >> unit.kind) & 1) || !onCar(car, unit.x, unit.y, 400)) continue;
      applyDamage(world, unit, driver, idiv(car.speed * VEHICLE.hitDamage, 100));
      // thrown aside, off the car's path
      const side = (unit.x - car.x) * car.fy - (unit.y - car.y) * car.fx >= 0 ? 1 : -1;
      const [tx, ty] = nearestWalkable(world.map, tileOf(unit.x + idiv(car.fy * 2200 * side, ONE)), tileOf(unit.y - idiv(car.fx * 2200 * side, ONE)));
      unit.x = tileCenter(tx);
      unit.y = tileCenter(ty);
      stopHere(unit);
      noteAttack(world, driver, unit.kind === POLICE);
      if (EV_CRASH >= 0) addEvent(world, EV_CRASH, unit.x, unit.y);
      car.speed = idiv(car.speed * VEHICLE.hitKeepPct, 100);
      carDamage(world, car, VEHICLE.hitSelf, null);
      if (car.mode !== DRIVEN) break;
    }
  }
}

/** Gunfire close to (x, y) lately: crews hold back. */
export function gunfireNear(world: World, x: number, y: number): boolean {
  const gun = 0; // EVENT_KINDS[0] is gunfire
  for (const inc of world.incidents) {
    if ((inc.kind === gun || inc.kind === EV_BOOM) && world.tick - inc.tick < EMS.safeFor && dist(inc.x, inc.y, x, y) <= EMS.safeReach) return true;
  }
  return false;
}
