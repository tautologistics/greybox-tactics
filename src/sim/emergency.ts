// SPDX-License-Identifier: Apache-2.0
// Emergency services: ambulances for the wounded and fire engines for burning
// cars, from the call to the crew driving away.

import { EMS, PAINT_AMBULANCE, PAINT_FIRE, TRAFFIC_HABITS, VEHICLE } from '#theme/content/vehicles.ts';
import { gunfireNear } from './carDamage.ts';
import { casualty } from './fighting.ts';
import { nearestWalkable, tileCenter, tileOf } from './map.ts';
import { dist, idiv, normalize } from './math.ts';
import { routeUnit } from './movement.ts';
import { stopHere } from './riding.ts';
import { addUnit, unitById } from './spawning.ts';
import { AGENT_SPEED, CIVILIAN, TWICE_A_SECOND, type Unit } from './unit.ts';
import { PARKED, type Vehicle, arrivalCar, unstamp, vehicleById, CAR_AMBULANCE, CAR_FIRE } from './vehicle.ts';
import type { EmsCall, World } from './worldState.ts';

export function crewOf(world: World, call: EmsCall): Unit[] {
  const out: Unit[] = [];
  for (const unit of world.units) if (unit.job && unit.group === -call.car) out.push(unit);
  return out;
}

/** Calls in, vehicles out, crews at work, and home again. */
export function emsStep(world: World): void {
  if (world.opts.ems && world.tick % TWICE_A_SECOND === 0) {
    // new calls: a burning car, or people down away from any open call
    for (const otherCar of world.vehicles) {
      if (!otherCar.burn || otherCar.wreck || world.calls.some((call) => call.kind === 1 && call.target === otherCar.id)) continue;
      world.calls.push({ kind: 1, target: otherCar.id, x: otherCar.x, y: otherCar.y, state: 0, due: world.tick + EMS.fireDelay, car: 0, work: 0, since: 0 });
    }
    for (const unit of world.units) {
      if (!casualty(unit)) continue;
      if (world.calls.some((call) => call.kind === 2 && call.state < 3 && dist(call.x, call.y, unit.x, unit.y) <= EMS.scene)) continue;
      world.calls.push({ kind: 2, target: 0, x: unit.x, y: unit.y, state: 0, due: world.tick + EMS.ambulanceDelay, car: 0, work: 0, since: 0 });
    }
  }
  for (let i = 0; i < world.calls.length; i++) {
    const call = world.calls[i];
    if (call.state === 0) {
      if (world.tick < call.due) continue;
      const fireOut = call.kind === 1 && (() => {
        const car = vehicleById(world, call.target);
        return !car || !car.burn || car.wreck;
      })();
      if (fireOut) {
        world.calls.splice(i--, 1);
        continue;
      }
      let out = 0;
      for (const call of world.calls) if (call.state === 1 || call.state === 2) out++;
      if (out >= EMS.max || gunfireNear(world, call.x, call.y)) {
        call.due = world.tick + TRAFFIC_HABITS.retry;
        continue;
      }
      const car = arrivalCar(world, call.x, call.y, VEHICLE.arriveFrom, call.kind === 1 ? CAR_FIRE : CAR_AMBULANCE, call.kind === 1 ? PAINT_FIRE : PAINT_AMBULANCE);
      if (!car) {
        world.calls.splice(i--, 1);
        continue;
      }
      call.car = car.id;
      call.state = 1;
      call.since = world.tick;
      for (const unit of crewCar(world, car, CIVILIAN, EMS.crew, -car.id)) {
        unit.job = call.kind;
        unit.maxSpeed = unit.speed = AGENT_SPEED;
      }
      continue;
    }
    if (call.state === 1) continue; // driving: unloadCar moves it on
    const crew = crewOf(world, call).filter((other) => other.hp > 0);
    const car = vehicleById(world, call.car);
    if (call.state === 2) {
      let done = !crew.length || world.tick - call.since > EMS.maxOnScene;
      if (!done && call.kind === 1) done = fightFire(world, call, crew);
      else if (!done) done = tendCasualties(world, call, crew);
      if (done) {
        call.state = 3;
        call.since = world.tick;
        for (const unit of crew) {
          unit.goalX = unit.x;
          unit.goalY = unit.y;
        }
      }
      continue;
    }
    // leaving: linger, then walk back to the vehicle and drive off together
    if (world.tick - call.since < EMS.linger) continue;
    const home = !car || car.wreck || car.burn;
    let aboard = true;
    for (const unit of crew) {
      if (home) break;
      if (dist(unit.x, unit.y, car.x, car.y) > VEHICLE.board) {
        aboard = false;
        if (!unit.moving) {
          const [tx, ty] = nearestWalkable(world.map, tileOf(car.x), tileOf(car.y));
          routeUnit(world, unit, tileCenter(tx), tileCenter(ty));
          unit.speed = unit.maxSpeed;
        }
      }
    }
    if (!aboard && world.tick - call.since < EMS.linger + TRAFFIC_HABITS.crewWait) continue;
    // off they go (the fallen stay, like anyone else)
    const ids = new Set(crew.map((other) => other.id));
    world.units = world.units.filter((other) => !ids.has(other.id));
    if (car && !car.wreck && !car.burn) {
      if (car.mode === PARKED) unstamp(world, car);
      world.vehicles = world.vehicles.filter((vehicle) => vehicle !== car);
    }
    world.calls.splice(i--, 1);
  }
}

/** Firefighters close in and spray; true once the fire is out (or it blew). */
export function fightFire(world: World, call: EmsCall, crew: Unit[]): boolean {
  const car = vehicleById(world, call.target);
  if (!car || !car.burn || car.wreck) return true;
  if (gunfireNear(world, car.x, car.y)) return false;
  for (const unit of crew) {
    const distance = dist(unit.x, unit.y, car.x, car.y);
    if (distance <= EMS.sprayReach) {
      if (unit.moving) stopHere(unit);
      [unit.fx, unit.fy] = normalize(car.x - unit.x, car.y - unit.y);
      call.work++;
    } else if (!unit.moving) {
      const [tx, ty] = nearestWalkable(world.map, tileOf(car.x + idiv((unit.x - car.x) * 2, 3)), tileOf(car.y + idiv((unit.y - car.y) * 2, 3)));
      routeUnit(world, unit, tileCenter(tx), tileCenter(ty));
      unit.speed = unit.maxSpeed;
    }
  }
  if (call.work < EMS.douse) return false;
  // out in time: a burnt-out shell, no blast
  car.burn = 0;
  car.wreck = 1;
  car.wreckAt = world.tick;
  car.hp = 0;
  return true;
}

/** Paramedics go to each casualty in turn; true once all near the call are seen to. */
export function tendCasualties(world: World, call: EmsCall, crew: Unit[]): boolean {
  if (gunfireNear(world, call.x, call.y)) return false;
  const left: Unit[] = [];
  for (const unit of world.units) if (casualty(unit) && dist(unit.x, unit.y, call.x, call.y) <= EMS.scene) left.push(unit);
  if (!left.length) return true;
  for (const medic of crew) {
    let target = medic.care ? unitById(world, medic.care) : undefined;
    if (!target || !casualty(target)) {
      medic.care = 0;
      let bd = Infinity;
      target = undefined;
      for (const other of left) {
        if (crew.some((crewmate) => crewmate !== medic && crewmate.care === other.id)) continue;
        const distance = dist(medic.x, medic.y, other.x, other.y);
        if (distance < bd) {
          bd = distance;
          target = other;
        }
      }
      if (!target) continue;
      medic.care = target.id;
      medic.careT = 0;
    }
    if (dist(medic.x, medic.y, target.x, target.y) > EMS.tendReach) {
      if (!medic.moving) {
        const [tx, ty] = nearestWalkable(world.map, tileOf(target.x), tileOf(target.y));
        routeUnit(world, medic, tileCenter(tx), tileCenter(ty));
        medic.speed = medic.maxSpeed;
      }
      continue;
    }
    if (medic.moving) stopHere(medic);
    [medic.fx, medic.fy] = normalize(target.x - medic.x, target.y - medic.y);
    if (++medic.careT < EMS.tend) continue;
    // patched up, or covered over
    target.tended = 1;
    if (target.hp > 0) target.hp = target.maxHp;
    medic.care = 0;
  }
  return false;
}

/** Put a squad into a car bringing it. */
export function crewCar(world: World, car: Vehicle, kind: number, count: number, group: number): Unit[] {
  car.group = group;
  const out: Unit[] = [];
  for (let index = 0; index < count; index++) {
    const unit = addUnit(world, kind, car.x, car.y);
    unit.group = group;
    unit.ride = car.id;
    unit.x = car.x;
    unit.y = car.y;
    car.riders.push(unit.id);
    out.push(unit);
  }
  return out;
}
