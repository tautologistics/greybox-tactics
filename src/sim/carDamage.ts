// Car damage: wrecks, fires and explosions, people bailing out of a burning
// car, and cars running people over.

import { POLICE_RESPONSE, STANCES } from '../content/combat.ts';
import { EVENT_KINDS } from '../content/events.ts';
import { EMS, VEHICLE } from '../content/vehicles.ts';
import { addEvent } from './civilians.ts';
import { hurt } from './fighting.ts';
import { TILE, nearestWalkable, tileCenter, tileOf } from './map.ts';
import { ONE, dist, idiv, normalize } from './math.ts';
import { clampToMap } from './movement.ts';
import { stopHere, unloadCar } from './riding.ts';
import { addUnit, unitById } from './spawning.ts';
import { AGENT, CIVILIAN, FLEEING, HOSTILE, POLICE, type Unit } from './unit.ts';
import { DRIVEN, PARKED, TRAFFIC, type Vehicle, exitSpot, onCar, stamp } from './vehicle.ts';
import type { World } from './worldState.ts';

export const EV_FIRE = EVENT_KINDS.findIndex((k) => k.id === 'fire');

export const EV_CRASH = EVENT_KINDS.findIndex((k) => k.id === 'crash');

export const EV_BOOM = EVENT_KINDS.findIndex((k) => k.id === 'explosion');

/** Damage a car directly (scenarios and tests). */
export function damageCar(w: World, v: Vehicle, dmg: number, by: Unit | null = null): void {
  carDamage(w, v, dmg, by);
}

/** Wear a car down; at VEHICLE.burnAt it catches fire. */
export function carDamage(w: World, v: Vehicle, dmg: number, src: Unit | null): void {
  if (v.wreck || dmg <= 0) return;
  v.hp = Math.max(0, v.hp - dmg);
  if (src) v.by = src.id;
  if (!v.burn && v.hp <= VEHICLE.burnAt) igniteCar(w, v);
}

/** It stops where it is and becomes an obstacle (cover). */
export function parkCar(w: World, v: Vehicle): void {
  if (v.mode !== PARKED) {
    v.mode = PARKED;
    stamp(w, v);
  }
  v.route = [];
  v.ri = 0;
  v.speed = 0;
  v.flee = 0;
}

export function igniteCar(w: World, v: Vehicle): void {
  v.burn = 1;
  bailOut(w, v);
  if (EV_FIRE >= 0) addEvent(w, EV_FIRE, v.x, v.y, false);
}

/** Everyone gets out of a car that's on fire; a traffic car's driver runs for it. */
export function bailOut(w: World, v: Vehicle): void {
  if (v.unload) unloadCar(w, v);
  const riders = v.riders.map((id) => unitById(w, id)).filter((u): u is Unit => !!u);
  v.riders = [];
  riders.forEach((u, i) => {
    u.ride = 0;
    [u.x, u.y] = exitSpot(w, v, i);
    u.goalX = u.x;
    u.goalY = u.y;
    stopHere(u);
  });
  if (v.mode === TRAFFIC) {
    const [cx, cy] = exitSpot(w, v, 0);
    const c = addUnit(w, CIVILIAN, cx, cy);
    const [dx, dy] = normalize(c.x - v.x || 1, c.y - v.y);
    c.mood = FLEEING;
    c.react = 1;
    c.rx = clampToMap(w, c.x + idiv(dx * 25000, ONE), w.map.w * TILE);
    c.ry = clampToMap(w, c.y + idiv(dy * 25000, ONE), w.map.h * TILE);
  }
  parkCar(w, v);
}

/** Burning cars burn on, then blow up. */
export function carFires(w: World): void {
  for (const v of w.vehicles) {
    if (!v.burn || v.wreck) continue;
    v.burn++;
    // the fire keeps drawing a crowd (and the fire crew)
    if (v.burn % 160 === 0 && EV_FIRE >= 0) addEvent(w, EV_FIRE, v.x, v.y, false);
    if (v.burn >= VEHICLE.burnFor) explodeCar(w, v);
  }
}

export function explodeCar(w: World, v: Vehicle): void {
  v.wreck = 1;
  v.wreckAt = w.tick;
  v.burn = 0;
  v.hp = 0;
  const by = v.by ? unitById(w, v.by) : undefined;
  const blame = by ?? ({ id: 0, kind: CIVILIAN, x: v.x, y: v.y } as Unit);
  if (EV_BOOM >= 0) addEvent(w, EV_BOOM, v.x, v.y);
  // anyone still inside is thrown out, badly hurt
  const inside = v.riders.map((id) => unitById(w, id)).filter((u): u is Unit => !!u);
  v.riders = [];
  inside.forEach((u, i) => {
    u.ride = 0;
    [u.x, u.y] = exitSpot(w, v, i);
    u.goalX = u.x;
    u.goalY = u.y;
    stopHere(u);
    if (u.hp > 0) hurt(w, u, blame, VEHICLE.blastInside);
  });
  parkCar(w, v);
  const R = VEHICLE.blast;
  for (const u of w.units) {
    if (u.hp <= 0 || u.ride || u.layer || inside.includes(u)) continue;
    const d = dist(u.x, u.y, v.x, v.y);
    if (d >= R) continue;
    hurt(w, u, blame, idiv(VEHICLE.blastDamage * (R - d), R));
  }
  for (const o of w.vehicles) {
    if (o === v || o.wreck) continue;
    const d = dist(o.x, o.y, v.x, v.y);
    if (d < R + (VEHICLE.length >> 1)) carDamage(w, o, idiv(VEHICLE.blastCars * (R + (VEHICLE.length >> 1) - d), R), by ?? null);
  }
}

// ---------------------------------------------------------------- running people over

export const RAM_ENEMIES = (1 << HOSTILE) | (1 << POLICE);

export const RAM_ANYONE = RAM_ENEMIES | (1 << CIVILIAN);

/** Each driven car learns who its driver's stance lets it run over. */
export function setRams(w: World): void {
  for (const v of w.vehicles) {
    v.ram = 0;
    if (v.mode !== DRIVEN || !v.riders.length) continue;
    const d = unitById(w, v.riders[0]);
    if (!d || d.kind !== AGENT) continue;
    const r = STANCES[d.stance]?.runOver ?? 0;
    v.ram = r >= 2 ? RAM_ANYONE : r === 1 ? RAM_ENEMIES : 0;
  }
}

/** A squad car going fast enough hurts whoever its driver's stance lets it hit. */
export function runOvers(w: World): void {
  for (const v of w.vehicles) {
    if (!v.ram || v.mode !== DRIVEN || v.speed < VEHICLE.hitSpeed) continue;
    const driver = unitById(w, v.riders[0]);
    if (!driver) continue;
    for (const u of w.units) {
      if (u.hp <= 0 || u.ride || u.layer || !((v.ram >> u.kind) & 1) || !onCar(v, u.x, u.y, 400)) continue;
      hurt(w, u, driver, idiv(v.speed * VEHICLE.hitDamage, 100));
      // thrown aside, off the car's path
      const side = (u.x - v.x) * v.fy - (u.y - v.y) * v.fx >= 0 ? 1 : -1;
      const [tx, ty] = nearestWalkable(w.map, tileOf(u.x + idiv(v.fy * 2200 * side, ONE)), tileOf(u.y - idiv(v.fx * 2200 * side, ONE)));
      u.x = tileCenter(tx);
      u.y = tileCenter(ty);
      stopHere(u);
      driver.wanted = w.tick + POLICE_RESPONSE.wanted;
      if (EV_CRASH >= 0) addEvent(w, EV_CRASH, u.x, u.y);
      v.speed = idiv(v.speed * VEHICLE.hitKeepPct, 100);
      carDamage(w, v, VEHICLE.hitSelf, null);
      if (v.mode !== DRIVEN) break;
    }
  }
}

// ---------------------------------------------------------------- arriving by car

/** Gunfire close to (x, y) lately: crews hold back. */
export function unsafe(w: World, x: number, y: number): boolean {
  const gun = 0; // EVENT_KINDS[0] is gunfire
  for (const inc of w.incidents) {
    if ((inc.kind === gun || inc.kind === EV_BOOM) && w.tick - inc.tick < EMS.safeFor && dist(inc.x, inc.y, x, y) <= EMS.safeReach) return true;
  }
  return false;
}
