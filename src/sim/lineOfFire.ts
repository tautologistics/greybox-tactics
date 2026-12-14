// Line of fire: who counts as an enemy, whether a shot can get from one person
// to another past walls, roofs, raised decks and passing trains, and the
// height advantage of shooting from above.

import { HEIGHT } from '../content/combat.ts';
import { knowsAgent } from './awareness.ts';
import { rangeAt } from './cover.ts';
import { reach } from './loadout.ts';
import { type GameMap, isBlocked, layerHeight, tileOf } from './map.ts';
import { dist, idiv } from './math.ts';
import { policeFoe, policeKnows } from './police.ts';
import { type Mover, TRAIN, trainsAt } from './transit.ts';
import { AGENT, CIVILIAN, HOSTILE, POLICE, type Unit } from './unit.ts';
import { vehicleById } from './vehicle.ts';
import { tileLine } from './vision.ts';
import type { World } from './worldState.ts';

export function isEnemy(w: World, a: Unit, b: Unit): boolean {
  if (a.kind === CIVILIAN || b.kind === CIVILIAN) return false;
  // from a car only agents shoot (passengers, or anyone once it stops); those inside can be shot at, the car taking most of it
  if (a.ride && !firesFromCar(w, a)) return false;
  if (b.ride > 0 && !vehicleById(w, b.ride)) return false;
  // police go after anyone seen shooting, and those wanted fight back
  if (a.kind === POLICE) return b.kind !== POLICE && (policeFoe(w, b) || policeKnows(w, a.group, b));
  if (b.kind === POLICE) return policeFoe(w, a) || policeKnows(w, b.group, a);
  if (a.kind === HOSTILE && b.kind === AGENT) return (w.posture[0] !== 0 || a.alert > 0) && knowsAgent(w, a.group, b);
  return a.kind === AGENT && b.kind === HOSTILE;
}

/** An agent in a car may shoot: a passenger, or the driver once it has stopped. */
export function firesFromCar(w: World, a: Unit): boolean {
  // anyone aboard a train shoots out of its windows
  if (a.ride < 0) return true;
  if (a.kind !== AGENT) return false;
  const v = vehicleById(w, a.ride);
  return !!v && !v.wreck && (v.riders[0] !== a.id || v.speed === 0);
}

/** Height (decimetres) of the floor a unit stands on. */
export function floorOf(w: World, u: Unit): number {
  if (u.ride < 0) return w.map.rail?.h ?? 0;
  return u.layer ? layerHeight(w.map, u.layer) : 0;
}

/** Extra view radius (tiles) from a floor this high. */
export function viewBonus(floor: number): number {
  return Math.min(HEIGHT.viewMax, idiv(floor, HEIGHT.viewPer));
}

/** True when a stands high enough above b to have the high ground. */
export function above(w: World, a: Unit, b: Unit): boolean {
  return floorOf(w, a) - floorOf(w, b) >= HEIGHT.rise;
}

export function clearLine(w: World, a: Unit, b: Unit): boolean {
  if (!a.layer && !b.layer && a.ride >= 0 && b.ride >= 0) return tileLine(w.map, tileOf(a.x), tileOf(a.y), tileOf(b.x), tileOf(b.y));
  return tileLine(w.map, tileOf(a.x), tileOf(a.y), tileOf(b.x), tileOf(b.y), floorOf(w, a) + HEIGHT.eye, floorOf(w, b) + HEIGHT.eye);
}

/** Train carriages this tick (worked out once a tick: a pure function of map and tick). */
export let carsMemo: { m: GameMap | null; tick: number; cars: Mover[] } = { m: null, tick: -1, cars: [] };

export function carriages(w: World): Mover[] {
  if (!w.map.rail) return [];
  if (carsMemo.m !== w.map || carsMemo.tick !== w.tick) carsMemo = { m: w.map, tick: w.tick, cars: trainsAt(w.map, w.tick) };
  return carsMemo.cars;
}

/** A carriage's body (3 m tall on the deck) stands in the line of fire from a to b.
 *  Those aboard that carriage shoot out of it and are shot through it. */
export function trainBlocks(w: World, a: Unit, b: Unit): boolean {
  const cars = carriages(w);
  if (!cars.length) return false;
  const r = w.map.rail!;
  const hl = TRAIN.carLength >> 1;
  const hw = 1300;
  const ha = floorOf(w, a) + HEIGHT.eye;
  const hb = floorOf(w, b) + HEIGHT.eye;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const c of cars) {
    const ex = r.vert ? hw : hl;
    const ey = r.vert ? hl : hw;
    const x0 = c.x - ex;
    const x1 = c.x + ex;
    const y0 = c.y - ey;
    const y1 = c.y + ey;
    const inside = (u: Unit): boolean => u.x >= x0 && u.x <= x1 && u.y >= y0 && u.y <= y1;
    if (inside(a) || inside(b)) continue;
    // the part of the line (in thousandths) that crosses the box
    let t0 = 0;
    let t1 = 1000;
    const slab = (p: number, d: number, lo: number, hi: number): boolean => {
      if (d === 0) return p >= lo && p <= hi;
      let u0 = idiv((lo - p) * 1000, d);
      let u1 = idiv((hi - p) * 1000, d);
      if (u0 > u1) [u0, u1] = [u1, u0];
      t0 = Math.max(t0, u0);
      t1 = Math.min(t1, u1);
      return t0 <= t1;
    };
    if (!slab(a.x, dx, x0, x1) || !slab(a.y, dy, y0, y1)) continue;
    const h0 = ha + idiv((hb - ha) * t0, 1000);
    const h1 = ha + idiv((hb - ha) * t1, 1000);
    if (Math.max(h0, h1) >= r.h && Math.min(h0, h1) <= r.h + 30) return true;
  }
  return false;
}

/**
 * Line of fire between two tiles, letting either end lean one tile sideways
 * (around a corner or over a wall edge). A unit tucked against a wall can
 * shoot and be shot this way, and the wall then gives it full cover.
 */
export function fireLine(m: GameMap, ax: number, ay: number, bx: number, by: number): boolean {
  if (tileLine(m, ax, ay, bx, by)) return true;
  const dx = bx - ax;
  const dy = by - ay;
  const side = (dx < 0 ? -dx : dx) >= (dy < 0 ? -dy : dy);
  const ox = side ? 0 : 1;
  const oy = side ? 1 : 0;
  for (let i = -1; i <= 1; i++) {
    const lax = ax + ox * i;
    const lay = ay + oy * i;
    if (i !== 0 && isBlocked(m, lax, lay)) continue;
    for (let j = -1; j <= 1; j++) {
      if (i === 0 && j === 0) continue;
      const lbx = bx + ox * j;
      const lby = by + oy * j;
      if (j !== 0 && isBlocked(m, lbx, lby)) continue;
      if (tileLine(m, lax, lay, lbx, lby)) return true;
    }
  }
  return false;
}

/** A clear line of fire from a to b (walls, levels and train carriages). */
export function fireClear(w: World, a: Unit, b: Unit): boolean {
  if (trainBlocks(w, a, b)) return false;
  // across levels there's no leaning round corners: the sloped line decides
  if (a.layer || b.layer || a.ride < 0 || b.ride < 0) return clearLine(w, a, b);
  return fireLine(w.map, tileOf(a.x), tileOf(a.y), tileOf(b.x), tileOf(b.y));
}

/** In weapon range with a clear line of fire. */
export function canHit(w: World, u: Unit, t: Unit): boolean {
  // an attack order makes its target an enemy, even an officer who isn't after you yet
  if (t.hp <= 0 || u.weapon < 0 || (!isEnemy(w, u, t) && u.focus !== t.id)) return false;
  if (dist(u.x, u.y, t.x, t.y) > rangeAt(w, u, t, reach(u))) return false;
  return fireClear(w, u, t);
}
