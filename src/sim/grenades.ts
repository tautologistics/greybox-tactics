// SPDX-License-Identifier: Apache-2.0
// Grenades and charges: throwing frags, smoke, flashbangs and sticky bombs at
// a spot, their flight and landing, banking off a wall in the way and
// bouncing off walls, cars and people as they roll, a sticky bomb sticking to the wall it hits
// or to whoever or whatever it comes down on, agents walking to a spot to
// plant a timed or remote charge and walking back, people running clear of a
// landed frag, the blasts, a
// flashbang's daze, smoke clouds coming and going, and gang members lobbing a
// frag at agents who ducked out of sight.
// The tick's grenade pass runs just before combat, so a cloud that starts this
// tick already blocks this tick's shots.

import { AWARE, CHARGE, LASSO, FLASH, GRENADE, GRENADE_ROLL, HEIGHT, NERVE, POLICE_RESPONSE, SMOKE, STICKY, SUPPRESS, TRIP, TRIP_EDGE, TRIP_PICK, WALL_GAP } from '#theme/content/combat.ts';
import { VEHICLE } from '#theme/content/vehicles.ts';
import { EV_BOOM, carDamage } from './carDamage.ts';
import { addEvent } from './civilians.ts';
import { applyDamage } from './fighting.ts';
import { floorOf } from './lineOfFire.ts';
import { noteAttack } from './police.ts';
import { inBounds, isBlocked, tileCenter, tileOf, topAt } from './map.ts';
import { ONE, dist, idiv, normalize } from './math.ts';
import { legSpeed, routeUnit } from './movement.ts';
import { pathLength } from './path.ts';
import { stopHere } from './riding.ts';
import { nextInt } from './rng.ts';
import { unitById } from './spawning.ts';
import { AGENT, CIVILIAN, CIV_RUN, HOSTILE, POLICE, setPost, type Unit } from './unit.ts';
import { onCar, vehicleById } from './vehicle.ts';
import { smokeBlocks } from './smoke.ts';
import { fixtureBlast } from './fixtures.ts';
import { CHARGE_REMOTE, CHARGE_TIMED, FLASHBANG, FRAG, NEVER, PROXIMITY, SMOKE_GRENADE, STICKY_BOMB, TRIPWIRE, type Throw, type World } from './worldState.ts';

/** Where a grenade thrown from (x0, y0) on a floor this high (decimetres) at
 *  (x, y) comes down: (x, y) itself, or, if something taller than GRENADE.over
 *  above that floor is in the way or the spot is not open street, the last
 *  open street tile before it. False if it never crosses open street (a throw
 *  along a roof). Writes the spot to `out`. */
export function landingSpot(world: World, x0: number, y0: number, floor: number, x: number, y: number, out: { x: number; y: number }): boolean {
  const map = world.map;
  let tx = tileOf(x0);
  let ty = tileOf(y0);
  const tx1 = tileOf(x);
  const ty1 = tileOf(y);
  const dx = Math.abs(tx1 - tx);
  const dy = -Math.abs(ty1 - ty);
  const sx = tx < tx1 ? 1 : -1;
  const sy = ty < ty1 ? 1 : -1;
  let err = dx + dy;
  let openX = -1;
  let openY = -1;
  for (;;) {
    if (!inBounds(map, tx, ty)) break;
    const i = ty * map.w + tx;
    if (map.blocked[i]) {
      // sails over crates, cars and low walls, not over buildings
      if (topAt(map, i) > floor + GRENADE.over) break;
    } else if (map.ground && map.ground[i] > floor + GRENADE.over) {
      // nor up over a retaining wall: raised ground too high above the thrower
      break;
    } else {
      openX = tx;
      openY = ty;
      if (tx === tx1 && ty === ty1) {
        out.x = x;
        out.y = y;
        return true;
      }
    }
    if (tx === tx1 && ty === ty1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      tx += sx;
    }
    if (e2 <= dx) {
      err += dx;
      ty += sy;
    }
  }
  if (openX < 0) return false;
  out.x = tileCenter(openX);
  out.y = tileCenter(openY);
  return true;
}

const spot = { x: 0, y: 0 };
const rest = { x: 0, y: 0 };
const bank = { x: 0, y: 0 };
const corners: number[] = [];

/** Where a grenade that came down at (x0, y0) rolling toward (x, y) stops:
 *  there, or short of the first tile it can't roll onto (anything blocked:
 *  a crate, car, wall or building), in the middle of the last open tile it
 *  reached, or where it came down if that was the first. Writes to `out`. */
export function rollTo(world: World, x0: number, y0: number, x: number, y: number, out: { x: number; y: number }): void {
  const map = world.map;
  let tx = tileOf(x0);
  let ty = tileOf(y0);
  const tx1 = tileOf(x);
  const ty1 = tileOf(y);
  const dx = Math.abs(tx1 - tx);
  const dy = -Math.abs(ty1 - ty);
  const sx = tx < tx1 ? 1 : -1;
  const sy = ty < ty1 ? 1 : -1;
  let err = dx + dy;
  out.x = x0;
  out.y = y0;
  let first = true;
  for (;;) {
    if (!first) {
      if (!inBounds(map, tx, ty) || map.blocked[ty * map.w + tx]) return;
      out.x = tileCenter(tx);
      out.y = tileCenter(ty);
    }
    if (tx === tx1 && ty === ty1) {
      out.x = x;
      out.y = y;
      return;
    }
    first = false;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      tx += sx;
    }
    if (e2 <= dx) {
      err += dx;
      ty += sy;
    }
  }
}

/** How far apart the points are that wallSpot looks at along a throw, mm:
 *  short enough not to skip the corner of a tile (a sampling step: engine). */
const WALL_LOOK = 50;

/** Which face of its tile wallSpot last met: 0 an east or west face (the
 *  grenade was crossing x), 1 a north or south face (crossing y). */
let hitFace = 0;

/** Where a grenade thrown from (x0, y0) on a floor this high (decimetres) at
 *  (x, y) hits a wall: going along the line every WALL_LOOK mm, the first
 *  tile it enters, other than the one it starts in, that is taller than
 *  GRENADE.over above that floor, or is the aimed-at tile and blocked at all
 *  (a crate or low wall that was clicked). Writes the point WALL_GAP in front
 *  of the face it goes in through to `out` and sets hitFace. False if it
 *  meets none (it comes down as any grenade does). */
export function wallSpot(world: World, x0: number, y0: number, floor: number, x: number, y: number, out: { x: number; y: number }): boolean {
  const map = world.map;
  const ex = x - x0;
  const ey = y - y0;
  const length = Math.max(1, dist(x0, y0, x, y));
  const tx0 = tileOf(x0);
  const ty0 = tileOf(y0);
  const tx1 = tileOf(x);
  const ty1 = tileOf(y);
  let px = tx0;
  for (let along = 0; ; along = Math.min(length, along + WALL_LOOK)) {
    const tx = tileOf(x0 + idiv(ex * along, length));
    const ty = tileOf(y0 + idiv(ey * along, length));
    if (!inBounds(map, tx, ty)) return false;
    const i = ty * map.w + tx;
    const wall = map.blocked[i] ? (tx === tx1 && ty === ty1) || topAt(map, i) > floor + GRENADE.over : !!map.ground && map.ground[i] > floor + GRENADE.over;
    if ((tx !== tx0 || ty !== ty0) && wall) {
      // the face it went in through: across x if the column changed, else across y
      hitFace = tx !== px ? 0 : 1;
      const share = hitFace === 0 ? idiv(((ex > 0 ? tx * 1000 : (tx + 1) * 1000) - x0) * ONE, ex) : idiv(((ey > 0 ? ty * 1000 : (ty + 1) * 1000) - y0) * ONE, ey);
      const back = Math.max(0, idiv(share * length, ONE) - WALL_GAP);
      out.x = x0 + idiv(ex * back, length);
      out.y = y0 + idiv(ey * back, length);
      return true;
    }
    if (along >= length) return false;
    px = tx;
  }
}

/** The way a grenade that banked off a wall goes on from it (out of ONE),
 *  set by bankOff. */
const away = { x: 0, y: 0 };

/** A grenade (not a sticky bomb) thrown from (x0, y0) on a floor this high
 *  (decimetres) at (x, y) that meets a wall on the way (wallSpot: something
 *  taller than GRENADE.over, or the aimed-at tile if it is blocked at all)
 *  banks off it: it hits the face at `hit`, and drops back off it, turned
 *  back off that face, GRENADE.wallBack percent of the way it had still to go
 *  (at most GRENADE.wallBackMax, short of anything blocked), to `down`. Sets
 *  `away` to the way it is then going. False if it meets no wall, or the
 *  spot in front of the face is not open street (a wall seen from a roof). */
function bankOff(world: World, x0: number, y0: number, floor: number, x: number, y: number, hit: { x: number; y: number }, down: { x: number; y: number }): boolean {
  if (!wallSpot(world, x0, y0, floor, x, y, hit)) return false;
  const map = world.map;
  const tx = tileOf(hit.x);
  const ty = tileOf(hit.y);
  if (!inBounds(map, tx, ty) || map.blocked[ty * map.w + tx]) return false;
  const left = Math.max(0, dist(x0, y0, x, y) - dist(x0, y0, hit.x, hit.y));
  const back = Math.min(GRENADE.wallBackMax, idiv(left * GRENADE.wallBack, 100));
  let [ax, ay] = normalize(x - x0, y - y0);
  if (hitFace === 0) ax = -ax;
  else ay = -ay;
  away.x = ax;
  away.y = ay;
  rollTo(world, hit.x, hit.y, hit.x + idiv(ax * back, ONE), hit.y + idiv(ay * back, ONE), down);
  return true;
}

/** Where a grenade (not a sticky bomb) thrown from (x0, y0) on a floor this
 *  high at (x, y) first comes down: off a wall it banks off (bankOff), or
 *  where landingSpot puts it. Writes to `out`; false if there is no throw. */
export function comesDown(world: World, x0: number, y0: number, floor: number, x: number, y: number, out: { x: number; y: number }): boolean {
  return bankOff(world, x0, y0, floor, x, y, bank, out) || landingSpot(world, x0, y0, floor, x, y, out);
}

/** How far a rolling grenade goes between looks for something in its way, mm: a sampling
 *  step (engine), short enough not to skip a tile. */
const ROLL_STEP = 100;

/** The roll's design numbers are the theme's (GRENADE_ROLL). */
const ROLL_BOUNCES = GRENADE_ROLL.bounces;
const FEET = GRENADE_ROLL.feet;

/** Something a rolling grenade can't roll through at (x, y): off the map, a
 *  blocked tile (a building, wall, crate or parked car) or a car on the move. */
function solidAt(world: World, x: number, y: number): boolean {
  const map = world.map;
  const tx = tileOf(x);
  const ty = tileOf(y);
  if (!inBounds(map, tx, ty) || map.blocked[ty * map.w + tx]) return true;
  for (const car of world.vehicles) if (onCar(car, x, y, 0)) return true;
  return false;
}

/**
 * A grenade rolling from (x0, y0) the way (ax, ay) (out of ONE) for `length`
 * mm, looking every ROLL_STEP mm. Where the next step would take it into
 * something solid (solidAt) it bounces: the part of its way across that
 * face turns back (both parts at a corner), and it keeps GRENADE.rebound
 * percent of the way it had left. A living person on foot at ground level
 * whose feet it rolls into (within FEET of their middle, rolling toward
 * them) turns it back off them the same way. People and cars are where they
 * are as it starts to roll. Writes each place it bounced, x then y, to
 * `corners` and where it stops to `out`; it stops at the next thing after
 * ROLL_BOUNCES bounces.
 */
export function rollOn(world: World, x0: number, y0: number, ax: number, ay: number, length: number, corners: number[], out: { x: number; y: number }): void {
  let x = x0;
  let y = y0;
  let left = length;
  corners.length = 0;
  while (left > 0) {
    const step = Math.min(ROLL_STEP, left);
    const nx = x + idiv(ax * step, ONE);
    const ny = y + idiv(ay * step, ONE);
    let bounced = false;
    if (solidAt(world, nx, ny)) {
      if (corners.length >= 2 * ROLL_BOUNCES) break;
      const acrossX = solidAt(world, nx, y);
      const acrossY = solidAt(world, x, ny);
      if (acrossX || !acrossY) ax = -ax;
      if (acrossY || !acrossX) ay = -ay;
      bounced = true;
    } else {
      for (const unit of world.units) {
        if (unit.hp <= 0 || unit.layer || unit.ride) continue;
        const rx = x - unit.x;
        const ry = y - unit.y;
        // only on the way in: one that came down at someone's feet rolls away from them
        if (dist(nx, ny, unit.x, unit.y) > FEET || rx * ax + ry * ay >= 0) continue;
        if (corners.length >= 2 * ROLL_BOUNCES) {
          left = 0;
          break;
        }
        const [px, py] = normalize(rx, ry);
        const along = idiv(ax * px + ay * py, ONE);
        ax -= idiv(2 * along * px, ONE);
        ay -= idiv(2 * along * py, ONE);
        bounced = true;
        break;
      }
      if (left === 0) break;
    }
    if (bounced) {
      corners.push(x, y);
      left = idiv(left * GRENADE.rebound, 100);
      continue;
    }
    x = nx;
    y = ny;
    left -= step;
  }
  out.x = x;
  out.y = y;
}

const looked = { x: 0, y: 0 };

/** How far a throw from (x0, y0) toward (x, y) gets before a wall stops it
 *  (wallSpot), mm; the whole way if none does. */
function clearReach(world: World, x0: number, y0: number, floor: number, x: number, y: number): number {
  return wallSpot(world, x0, y0, floor, x, y, looked) ? dist(x0, y0, looked.x, looked.y) : dist(x0, y0, x, y);
}

/**
 * Leaning out from behind a corner to throw, as to fire: a unit on foot at
 * ground level whose throw at (x, y) a wall stops first leans HEIGHT.lean to
 * one side or the other, onto open ground, if from there the throw gets at
 * least LEAN_GAIN further before a wall stops it (the further side if both
 * do). The lean's offset from where it stands, mm; [0, 0] to throw from
 * where it stands. A throw at a wall itself leans only to get a clearer line
 * to that wall.
 */
function leanToThrow(world: World, unit: Unit, floor: number, x: number, y: number): [number, number] {
  if (unit.layer || unit.ride) return [0, 0];
  const standing = clearReach(world, unit.x, unit.y, floor, x, y);
  if (standing >= dist(unit.x, unit.y, x, y)) return [0, 0];
  const [ux, uy] = normalize(x - unit.x, y - unit.y);
  const sideX = idiv(-uy * HEIGHT.lean, ONE);
  const sideY = idiv(ux * HEIGHT.lean, ONE);
  let best = standing + LEAN_GAIN;
  let bx = 0;
  let by = 0;
  for (const side of [1, -1]) {
    const sx = unit.x + sideX * side;
    const sy = unit.y + sideY * side;
    if (isBlocked(world.map, tileOf(sx), tileOf(sy))) continue;
    const reach = clearReach(world, sx, sy, floor, x, y);
    if (reach >= best) {
      best = reach + 1;
      bx = sideX * side;
      by = sideY * side;
    }
  }
  return [bx, by];
}

/** Tossed underhand: it comes down at (x, y) within GRENADE.underhand of
 *  where it left the hand at (x0, y0), with no blocked tile at all on the way
 *  for a low arc to clear (not even a crate). */
function tossable(world: World, x0: number, y0: number, x: number, y: number): boolean {
  if (dist(x0, y0, x, y) > GRENADE.underhand) return false;
  const map = world.map;
  let tx = tileOf(x0);
  let ty = tileOf(y0);
  const tx1 = tileOf(x);
  const ty1 = tileOf(y);
  const dx = Math.abs(tx1 - tx);
  const dy = -Math.abs(ty1 - ty);
  const sx = tx < tx1 ? 1 : -1;
  const sy = ty < ty1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    if (!inBounds(map, tx, ty) || map.blocked[ty * map.w + tx]) return false;
    if (tx === tx1 && ty === ty1) return true;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      tx += sx;
    }
    if (e2 <= dx) {
      err += dx;
      ty += sy;
    }
  }
}

/** How much further a throw has to get from a lean before an agent leans out to throw, mm (the theme's). */
const LEAN_GAIN = GRENADE_ROLL.leanGain;

/** How far a grenade of this kind can be thrown, mm: each its own, by weight
 *  (GRENADE.range for a frag, SMOKE.range, FLASH.range, STICKY.range). */
export function throwRange(kind: number): number {
  return kind === SMOKE_GRENADE ? SMOKE.range : kind === FLASHBANG ? FLASH.range : kind === STICKY_BOMB ? STICKY.range : GRENADE.range;
}

/** (x, y) brought within that kind's throw range of the thrower, along the same line. */
function inReach(unit: Unit, kind: number, x: number, y: number): [number, number] {
  const range = throwRange(kind);
  const distance = dist(unit.x, unit.y, x, y);
  if (distance <= range) return [x, y];
  return [unit.x + idiv((x - unit.x) * range, distance), unit.y + idiv((y - unit.y) * range, distance)];
}

/** Can throw at all: alive, carrying one of that kind, not riding. */
export function canThrow(unit: Unit, kind: number): boolean {
  return unit.hp > 0 && unit.ride === 0 && unit.dazed === 0 && unit.climb === 0 && carried(unit, kind) > 0;
}

/** How many grenades of this kind the unit carries. */
export function carried(unit: Unit, kind: number): number {
  return kind === FRAG ? unit.frags : kind === FLASHBANG ? unit.flashes : kind === STICKY_BOMB ? unit.stickies : unit.smokes;
}

/**
 * The unit throws a grenade of this kind at (x, y): brought within reach,
 * scattered by up to GRENADE.scatter percent of the distance, then stopped by
 * whatever it can't sail over. It leaves the hand GRENADE.windup ticks from
 * now (the thrower can't fire meanwhile). False if it can't throw.
 */
export function throwGrenade(world: World, unit: Unit, kind: number, x: number, y: number): boolean {
  if (!canThrow(unit, kind)) return false;
  [x, y] = inReach(unit, kind, x, y);
  const distance = dist(unit.x, unit.y, x, y);
  const off = idiv(distance * GRENADE.scatter, 100);
  if (off > 0) {
    x += nextInt(world.rng, 2 * off + 1) - off;
    y += nextInt(world.rng, 2 * off + 1) - off;
  }
  const floor = floorOf(world, unit);
  // from behind a corner it leans out to throw, as to fire (leanToThrow)
  const [lx, ly] = leanToThrow(world, unit, floor, x, y);
  const ox = unit.x + lx;
  const oy = unit.y + ly;
  const onWall = kind === STICKY_BOMB && wallSpot(world, ox, oy, floor, x, y, spot);
  // anything else banks off a wall it meets (bank), or comes down short of it
  const banked = kind !== STICKY_BOMB && bankOff(world, ox, oy, floor, x, y, bank, spot);
  if (!onWall && !banked && !landingSpot(world, ox, oy, floor, x, y, spot)) return false;
  const at = world.tick + GRENADE.windup;
  const flown = banked ? dist(ox, oy, bank.x, bank.y) : dist(ox, oy, spot.x, spot.y);
  const bankT = banked ? at + Math.max(6, idiv(flown, Math.max(1, GRENADE.speed))) : -1;
  const touch = banked ? bankT + GRENADE.drop : at + Math.max(6, idiv(flown, Math.max(1, GRENADE.speed)));
  const noBank = { bankX: 0, bankY: 0, bankT: -1, path: [] as number[] };
  const under = !onWall && !banked && tossable(world, ox, oy, spot.x, spot.y) ? 1 : 0;
  if (kind === STICKY_BOMB) {
    // no bounce or roll: it sticks to the wall it hits or where it comes down (stickStep)
    unit.stickies--;
    world.throws.push({ id: world.nextThrow++, kind, by: unit.id, x0: ox, y0: oy, downX: spot.x, downY: spot.y, touch, x: spot.x, y: spot.y, at, lands: touch, goes: touch + STICKY.fuse, on: 0, car: 0, ox: 0, oy: 0, wall: onWall ? 1 : 0, ...noBank, under, reach: 0, layer: 0 });
    afterThrow(world, unit, lx, ly);
    return true;
  }
  // it bounces and rolls on a little, mostly the way it was going (back off the wall if it banked)
  const thrown = flown + (banked ? dist(bank.x, bank.y, spot.x, spot.y) : 0);
  const roll = idiv(thrown * GRENADE.roll * (1 + nextInt(world.rng, 3)), 300);
  const [ax, ay] = banked ? [away.x, away.y] : normalize(spot.x - ox, spot.y - oy);
  const side = nextInt(world.rng, 51) - 25;
  const [rx, ry] = normalize(ax * 100 - ay * side, ay * 100 + ax * side);
  rollOn(world, spot.x, spot.y, rx, ry, roll, corners, rest);
  if (kind === FRAG) unit.frags--;
  else if (kind === FLASHBANG) unit.flashes--;
  else unit.smokes--;
  // when it reaches each bounce and where it stops, rolling at GRENADE.rollSpeed
  const path: number[] = [];
  const speed = Math.max(1, GRENADE.rollSpeed);
  let px = spot.x;
  let py = spot.y;
  let rolled = 0;
  for (let i = 0; i < corners.length; i += 2) {
    rolled += dist(px, py, corners[i], corners[i + 1]);
    px = corners[i];
    py = corners[i + 1];
    path.push(px, py, touch + idiv(rolled, speed));
  }
  const lands = touch + idiv(rolled + dist(px, py, rest.x, rest.y), speed);
  world.throws.push({ id: world.nextThrow++, kind, by: unit.id, x0: ox, y0: oy, downX: spot.x, downY: spot.y, touch, x: rest.x, y: rest.y, at, lands, goes: kind === FRAG ? lands + GRENADE.fuse : kind === FLASHBANG ? lands + FLASH.fuse : lands, on: 0, car: 0, ox: 0, oy: 0, wall: 0, bankX: banked ? bank.x : 0, bankY: banked ? bank.y : 0, bankT, path, under, reach: 0, layer: 0 });
  afterThrow(world, unit, lx, ly);
  return true;
}

/** After any throw: the thrower can't fire during the windup, turns to face
 *  the throw if standing, and is busy; anything but smoke makes them wanted.
 *  One that leaned out to throw (lx, ly) stays out, seen and shot at as if
 *  leaning out to fire, through the windup and NERVE.linger ticks more. */
function afterThrow(world: World, unit: Unit, lx: number, ly: number): void {
  if (lx || ly) {
    unit.outUntil = world.tick + GRENADE.windup + NERVE.linger;
    unit.outX = lx;
    unit.outY = ly;
  }
  const last = world.throws[world.throws.length - 1];
  if (!unit.reloading) unit.cooldown = Math.max(unit.cooldown, GRENADE.windup);
  if (!unit.moving || unit.hold) {
    // toward the wall it banked off, if it did, else where it comes down
    const [fx, fy] = last.bankT >= 0 ? normalize(last.bankX - last.x0, last.bankY - last.y0) : normalize(spot.x - last.x0, spot.y - last.y0);
    if (fx || fy) {
      unit.fx = fx;
      unit.fy = fy;
    }
  }
  unit.busyTick = world.tick;
  if (last.kind !== SMOKE_GRENADE) noteAttack(world, unit, false);
}

/** True if nothing solid (a building, wall, crate or car) stands between a
 *  blast at tile (x0, y0) and someone at tile (x1, y1): the ends don't count. */
export function blastReaches(world: World, x0: number, y0: number, x1: number, y1: number, layer = 0): boolean {
  const map = world.map;
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    if (x === x1 && y === y1) return true;
    if ((x !== x0 || y !== y0) && (layer ? isBlocked(map, x, y, layer) : !inBounds(map, x, y) || map.blocked[y * map.w + x])) return false;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

/** Run from a frag on the ground at (gx, gy) to GRENADE.radius and a bit
 *  beyond, on the street, unless the way out is a long way round. */
function runClear(world: World, unit: Unit, gx: number, gy: number): void {
  let [ax, ay] = normalize(unit.x - gx, unit.y - gy);
  if (!ax && !ay) {
    ax = -unit.fx;
    ay = -unit.fy;
  }
  const away = GRENADE.radius + 1500;
  const x = gx + idiv(ax * away, ONE);
  const y = gy + idiv(ay * away, ONE);
  unit.goalFx = 0;
  unit.goalFy = 0;
  unit.repaths = 0;
  unit.order = 0;
  if (!routeUnit(world, unit, x, y)) return;
  if (pathLength(unit.x, unit.y, unit.path) > 3 * GRENADE.radius) {
    stopHere(unit);
    return;
  }
  unit.speed = unit.kind === CIVILIAN ? Math.max(unit.maxSpeed, CIV_RUN) : unit.maxSpeed;
  if (unit.kind !== CIVILIAN) unit.chasing = 2;
}

/** Everyone on the street near a landed frag who isn't already heading
 *  clear of it runs (but not `carrier`, who has a sticky bomb on them). */
function scatterFrom(world: World, gx: number, gy: number, carrier: number): void {
  const reach = GRENADE.radius + 1000;
  for (const unit of world.units) {
    if (unit.hp <= 0 || unit.ride || unit.layer || unit.id === carrier || dist(unit.x, unit.y, gx, gy) >= reach) continue;
    if (unit.moving && dist(unit.goalX, unit.goalY, gx, gy) >= GRENADE.radius) continue;
    runClear(world, unit, gx, gy);
  }
}

/** How hard a blast hits: at the centre (people, cars), how far it reaches
 *  people, and how far it rattles them. */
interface BlastSize {
  damage: number;
  radius: number;
  cars: number;
  shock: number;
}

/** A frag's or a sticky bomb's blast. */
const FRAG_BLAST: BlastSize = { damage: 0, radius: 0, cars: 0, shock: 0 };

/** A blast at (x, y): hurts everyone on the street it reaches (less further
 *  out), cars nearby, rattles everyone close, and is heard far off. */
function blast(world: World, x: number, y: number, by: number, size: BlastSize, layer = 0): void {
  const thrower = unitById(world, by);
  const blame = thrower ?? ({ id: 0, kind: CIVILIAN, x, y } as Unit);
  const radius = size.radius;
  const tx = tileOf(x);
  const ty = tileOf(y);
  if (EV_BOOM >= 0) addEvent(world, EV_BOOM, x, y, !thrower || thrower.kind !== POLICE);
  for (const unit of world.units) {
    // one set on a roof or deck (layer) hurts those on that level only
    if (unit.hp <= 0 || unit.ride || unit.layer !== layer) continue;
    const distance = dist(unit.x, unit.y, x, y);
    if (distance < size.shock) unit.supp = Math.min(SUPPRESS.max, unit.supp + GRENADE.suppress);
    if (distance >= radius || !blastReaches(world, tx, ty, tileOf(unit.x), tileOf(unit.y), layer)) continue;
    applyDamage(world, unit, blame, Math.max(1, idiv(size.damage * (radius - distance), radius)));
  }
  if (layer) return;
  const carReach = radius + (VEHICLE.length >> 1);
  for (const car of world.vehicles) {
    if (car.wreck) continue;
    const distance = dist(car.x, car.y, x, y);
    if (distance < carReach || onCar(car, x, y, 0)) carDamage(world, car, Math.max(1, idiv(size.cars * (carReach - distance), carReach)), thrower ?? null);
  }
  if (world.fixtures.length) fixtureBlast(world, x, y, size.cars, radius, thrower ?? null, (fx, fy) => blastReaches(world, tx, ty, fx, fy));
}

/** A flashbang goes off at (x, y): a bang heard as far as an explosion, and
 *  everyone on the street within FLASH.radius who has a clear line to it is
 *  dazed, longer the closer they are, and pinned down. */
function flashbang(world: World, x: number, y: number, by: number): void {
  const thrower = unitById(world, by);
  if (EV_BOOM >= 0) addEvent(world, EV_BOOM, x, y, !thrower || thrower.kind !== POLICE);
  const tx = tileOf(x);
  const ty = tileOf(y);
  for (const unit of world.units) {
    if (unit.hp <= 0 || unit.ride || unit.layer) continue;
    const distance = dist(unit.x, unit.y, x, y);
    if (distance >= FLASH.radius || !blastReaches(world, tx, ty, tileOf(unit.x), tileOf(unit.y)) || smokeBlocks(world, x, y, unit.x, unit.y)) continue;
    const ticks = FLASH.ticks - idiv(FLASH.ticks * (100 - FLASH.edge) * distance, 100 * FLASH.radius);
    unit.dazed = Math.max(unit.dazed, ticks);
    unit.supp = Math.min(SUPPRESS.max, unit.supp + FLASH.suppress);
    unit.target = 0;
    unit.outUntil = 0;
  }
}

/** The tick's grenade pass: people scatter from frags that have just landed,
 *  frags go off, smoke grenades start their clouds, and clouds clear. */
export function grenadeStep(world: World): void {
  if (world.clouds.length) world.clouds = world.clouds.filter((cloud) => cloud.until > world.tick);
  plantStep(world);
  if (!world.throws.length) return;
  FRAG_BLAST.damage = GRENADE.damage;
  FRAG_BLAST.radius = GRENADE.radius;
  FRAG_BLAST.cars = GRENADE.cars;
  FRAG_BLAST.shock = GRENADE.shock;
  for (const thrown of world.throws) {
    if (thrown.kind === STICKY_BOMB) stickStep(world, thrown);
    else if (thrown.kind === TRIPWIRE || thrown.kind === PROXIMITY) tripStep(world, thrown);
    if ((thrown.kind === FRAG || thrown.kind === STICKY_BOMB) && world.tick === thrown.lands + GRENADE.react && thrown.goes > world.tick) scatterFrom(world, thrown.x, thrown.y, thrown.on);
    // a remote charge detonated this tick has goes = this tick
    if (thrown.goes > world.tick) continue;
    if (thrown.kind === FRAG || thrown.kind === STICKY_BOMB) blast(world, thrown.x, thrown.y, thrown.by, FRAG_BLAST);
    else if (thrown.kind === CHARGE_TIMED || thrown.kind === CHARGE_REMOTE) chargeBlast(world, thrown);
    else if (thrown.kind === TRIPWIRE || thrown.kind === PROXIMITY) tripBlast(world, thrown);
    else if (thrown.kind === FLASHBANG) flashbang(world, thrown.x, thrown.y, thrown.by);
    else world.clouds.push({ id: thrown.id, x: thrown.x, y: thrown.y, at: world.tick, until: world.tick + SMOKE.ticks });
  }
  world.throws = world.throws.filter((thrown) => thrown.goes > world.tick);
}

/** A charge goes off: a bigger blast than a frag's, and its planter is wanted. */
function chargeBlast(world: World, thrown: Throw): void {
  blast(world, thrown.x, thrown.y, thrown.by, CHARGE);
  const planter = unitById(world, thrown.by);
  if (planter) noteAttack(world, planter, false);
}

/** A tripwire or proximity mine goes off: TRIP's blast, and its planter is wanted. */
function tripBlast(world: World, thrown: Throw): void {
  blast(world, thrown.x, thrown.y, thrown.by, TRIP, thrown.layer);
  const planter = unitById(world, thrown.by);
  if (planter) noteAttack(world, planter, false);
}

/** Is anyone on a tripwire mine's line: on foot on its level (the street, or
 *  the roof or deck it is set on; not climbing), (agents only
 *  while TRIP.anyone is 1), alive, between the face and the end of its line
 *  (its reach, TRIP.length for one from before reach was kept), and within
 *  TRIP.near of the line. */
export function onTripLine(world: World, thrown: Throw): boolean {
  for (const unit of world.units) {
    if (unit.hp <= 0 || unit.ride || unit.layer !== thrown.layer || unit.climb || (unit.kind === AGENT && !TRIP.anyone)) continue;
    const rx = unit.x - thrown.x;
    const ry = unit.y - thrown.y;
    const along = idiv(rx * thrown.ox + ry * thrown.oy, ONE);
    const across = Math.abs(idiv(rx * thrown.oy - ry * thrown.ox, ONE));
    if (along >= -TRIP.near && along <= (thrown.reach || TRIP.length) && across <= TRIP.near) return true;
  }
  return false;
}

/** Is anyone near a proximity mine: on foot on its level (not climbing),
 *  alive (agents only while TRIP.anyone is 1), within its reach (TRIP.ring
 *  if none was kept) of it. */
export function inProximity(world: World, thrown: Throw): boolean {
  const reach = thrown.reach || TRIP.ring;
  for (const unit of world.units) {
    if (unit.hp <= 0 || unit.ride || unit.layer !== thrown.layer || unit.climb || (unit.kind === AGENT && !TRIP.anyone)) continue;
    if (dist(unit.x, unit.y, thrown.x, thrown.y) <= reach) return true;
  }
  return false;
}

/** A tripwire or proximity mine each tick: until it is live (touch) it
 *  waits, and on the tick it would go live with someone on the line (or
 *  near) it waits a tick more; once live, the first person on the line (or
 *  near) sets it off TRIP.fuse ticks later. */
function tripStep(world: World, thrown: Throw): void {
  if (thrown.goes !== NEVER) return;
  const someone = thrown.kind === PROXIMITY ? inProximity(world, thrown) : onTripLine(world, thrown);
  if (world.tick <= thrown.touch) {
    if (world.tick === thrown.touch && someone) thrown.touch++;
    return;
  }
  if (someone) thrown.goes = world.tick + TRIP.fuse;
}

/** The four ways out of a tile: +x, -x, +y, -y. */
const SIDES: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Where a tripwire mine goes for a tap at (x, y): on the face of something
 *  standing on the street (a building, crate or low wall) with open street in
 *  front of it. If the tapped tile is blocked, its face nearest the tap that
 *  has open street in front; if it is open, its edge nearest the tap (within
 *  TRIP_PICK) with something blocked behind it. Writes to `out` the point
 *  WALL_GAP in front of the face, across from the tap (kept TRIP_EDGE from
 *  the ends of the face), and the way the trip line runs out from the face
 *  (dx, dy: -1, 0 or 1). False if there is no such face. */
export function tripSpot(world: World, x: number, y: number, out: { x: number; y: number; dx: number; dy: number }, layer = 0): boolean {
  const map = world.map;
  const tx = tileOf(x);
  const ty = tileOf(y);
  if (!inBounds(map, tx, ty)) return false;
  // on a roof or deck (layer), its edge is the face: a parapet or a rail
  const solid = isBlocked(map, tx, ty, layer);
  let best = -1;
  let bd = solid ? Infinity : TRIP_PICK + 1;
  for (let side = 0; side < 4; side++) {
    const [sx, sy] = SIDES[side];
    const nx = tx + sx;
    const ny = ty + sy;
    if (!inBounds(map, nx, ny) || isBlocked(map, nx, ny, layer) === solid) continue;
    const edge = sx > 0 ? (tx + 1) * 1000 - x : sx < 0 ? x - tx * 1000 : sy > 0 ? (ty + 1) * 1000 - y : y - ty * 1000;
    if (edge < bd) {
      bd = edge;
      best = side;
    }
  }
  if (best < 0) return false;
  const [sx, sy] = SIDES[best];
  // out from the face is away from whichever side of it is blocked
  out.dx = solid ? sx : 0 - sx;
  out.dy = solid ? sy : 0 - sy;
  if (sx) {
    out.x = (sx > 0 ? tx + 1 : tx) * 1000 + out.dx * WALL_GAP;
    out.y = Math.min((ty + 1) * 1000 - TRIP_EDGE, Math.max(ty * 1000 + TRIP_EDGE, y));
  } else {
    out.y = (sy > 0 ? ty + 1 : ty) * 1000 + out.dy * WALL_GAP;
    out.x = Math.min((tx + 1) * 1000 - TRIP_EDGE, Math.max(tx * 1000 + TRIP_EDGE, x));
  }
  return true;
}

const tripAt = { x: 0, y: 0, dx: 0, dy: 0 };

/** Can a proximity mine go at (x, y) on `layer` (0 the street): in the map,
 *  on floor someone can stand on there (open street, or that roof's or
 *  deck's walkable floor), and with no wall face for a tripwire mine there
 *  (tripSpot), since a tap at a wall sets a tripwire mine. */
export function proximitySpot(world: World, x: number, y: number, layer = 0): boolean {
  const map = world.map;
  const tx = tileOf(x);
  const ty = tileOf(y);
  if (!inBounds(map, tx, ty) || isBlocked(map, tx, ty, layer)) return false;
  return !tripSpot(world, x, y, { x: 0, y: 0, dx: 0, dy: 0 }, layer);
}

/**
 * A sticky bomb: one that hit a wall stays on it. Otherwise, as it comes
 * down it sticks to the nearest living person
 * (not the thrower) within STICKY.grab of where it hits, or else to a car it
 * hits; from then on it goes where they go. A person's bomb stays with their
 * body; one whose person or car has gone (taken off the map) stays put.
 */
function stickStep(world: World, thrown: Throw): void {
  if (thrown.wall) return;
  if (world.tick === thrown.touch) {
    let best: Unit | null = null;
    let bd: number = STICKY.grab;
    for (const unit of world.units) {
      if (unit.hp <= 0 || unit.id === thrown.by || unit.layer) continue;
      const distance = dist(unit.x, unit.y, thrown.downX, thrown.downY);
      if (distance <= bd) {
        best = unit;
        bd = distance;
      }
    }
    if (best) thrown.on = best.id;
    else
      for (const car of world.vehicles) {
        if (!onCar(car, thrown.downX, thrown.downY, 0)) continue;
        const rx = thrown.downX - car.x;
        const ry = thrown.downY - car.y;
        thrown.car = car.id;
        thrown.ox = idiv(rx * car.fx + ry * car.fy, ONE);
        thrown.oy = idiv(rx * car.fy - ry * car.fx, ONE);
        break;
      }
  }
  if (world.tick < thrown.touch) return;
  if (thrown.on) {
    const host = unitById(world, thrown.on);
    if (host) {
      thrown.x = host.x;
      thrown.y = host.y;
    }
  } else if (thrown.car) {
    const car = vehicleById(world, thrown.car);
    if (car) {
      thrown.x = car.x + idiv(thrown.ox * car.fx + thrown.oy * car.fy, ONE);
      thrown.y = car.y + idiv(thrown.ox * car.fy - thrown.oy * car.fx, ONE);
    }
  }
}

/** Can plant a charge (mode 1 or 2) or a mine (mode 3 tripwire, 4
 *  proximity): alive, on foot, not dazed, carrying one. */
export function canPlant(unit: Unit, mode = 1): boolean {
  return unit.hp > 0 && unit.ride === 0 && unit.dazed === 0 && unit.climb === 0 && (mode >= 3 ? unit.trips : unit.charges) > 0;
}

/** How near the spot a planter stops, and how many ticks setting it takes. */
function plantReach(mode: number): number {
  return mode >= 3 ? TRIP.reach : CHARGE.reach;
}
function plantTicks(mode: number): number {
  return mode >= 3 ? TRIP.plant : CHARGE.plant;
}

/** The plant order: of the agents named, the one carrying a charge who is
 *  nearest the spot walks there to plant it (mode 1 timed, 2 remote); a
 *  timed one's timer is `timer` ticks if given (within CHARGE.timerMin and
 *  CHARGE.timerMax), else CHARGE.timer. Mode 3 is a tripwire mine: the
 *  spot is the wall face tripSpot finds for (x, y), and `timer` is its trip
 *  line's length, mm (within TRIP.lengthMin and TRIP.lengthMax; 0 for
 *  TRIP.length). False if none can, there
 *  is no such face, or there is no way there. */
export function orderPlant(world: World, ids: number[], mode: number, x: number, y: number, timer = 0, layer = 0): boolean {
  // only a mine goes on a roof or deck; a charge goes on the street
  if (mode !== 3) layer = 0;
  if (mode === 3) {
    // on a wall face a tripwire mine; on open ground a proximity mine (4)
    if (tripSpot(world, x, y, tripAt, layer)) {
      x = tripAt.x;
      y = tripAt.y;
    } else if (proximitySpot(world, x, y, layer)) mode = 4;
    else return false;
  }
  let best: Unit | null = null;
  let bd = Infinity;
  for (const id of ids) {
    const unit = unitById(world, id);
    if (!unit || unit.kind !== AGENT || !canPlant(unit, mode)) continue;
    const distance = dist(unit.x, unit.y, x, y);
    if (distance < bd) {
      best = unit;
      bd = distance;
    }
  }
  if (!best) return false;
  // where to walk back to once it is set: where they stand now
  const backX = best.x;
  const backY = best.y;
  if (bd > plantReach(mode) || best.layer !== layer) {
    best.goalFx = 0;
    best.goalFy = 0;
    best.repaths = 0;
    best.order = 0;
    if (!routeUnit(world, best, x, y)) return false;
    best.speed = legSpeed(best);
    best.plantBackX = backX;
    best.plantBackY = backY;
  } else {
    best.plantBackX = -1;
    best.plantBackY = -1;
  }
  best.plant = mode;
  best.plantTimer =
    timer <= 0 ? 0 : mode === 3 ? Math.min(TRIP.lengthMax, Math.max(TRIP.lengthMin, timer)) : mode === 4 ? Math.min(TRIP.ringMax, Math.max(TRIP.ringMin, timer)) : Math.min(CHARGE.timerMax, Math.max(CHARGE.timerMin, timer));
  best.plantX = x;
  best.plantY = y;
  best.plantLayer = layer;
  best.planting = 0;
  return true;
}

/** Stop going to plant a charge (and forget walking back). */
export function callOffPlant(unit: Unit): void {
  unit.plant = 0;
  unit.planting = 0;
  unit.plantBackX = -1;
  unit.plantBackY = -1;
  unit.plantTimer = 0;
  unit.plantLayer = 0;
}

/**
 * Agents with a charge or tripwire mine to plant: once within CHARGE.reach
 * (TRIP.reach for a mine) of the spot they
 * stop and start setting it (CHARGE.plant ticks, unable to fire); then it is
 * down, timed (going off its timer, or CHARGE.timer, ticks later) or waiting to be
 * detonated. Someone who can't get there (stopped short), is moved off the
 * spot while setting it, is dazed, gets in a car or falls gives it up.
 */
function plantStep(world: World): void {
  for (const unit of world.units) {
    if (!unit.plant) continue;
    if (unit.hp <= 0 || unit.ride || unit.dazed || unit.climb) {
      callOffPlant(unit);
      continue;
    }
    const near = unit.layer === unit.plantLayer && dist(unit.x, unit.y, unit.plantX, unit.plantY) <= plantReach(unit.plant);
    if (unit.planting) {
      if (!near) callOffPlant(unit);
      else if (world.tick >= unit.planting) setCharge(world, unit);
      continue;
    }
    if (near) {
      stopHere(unit);
      unit.planting = world.tick + plantTicks(unit.plant);
      if (!unit.reloading) unit.cooldown = Math.max(unit.cooldown, plantTicks(unit.plant));
      const [fx, fy] = normalize(unit.plantX - unit.x, unit.plantY - unit.y);
      if (fx || fy) {
        unit.fx = fx;
        unit.fy = fy;
      }
      unit.busyTick = world.tick;
    } else if (!unit.moving) callOffPlant(unit);
  }
}

/** The charge is set at the spot, and the planter walks back to where they
 *  were when ordered to plant it (if they had to go somewhere to plant it). */
function setCharge(world: World, unit: Unit): void {
  const timed = unit.plant === 1;
  const x = unit.plantX;
  const y = unit.plantY;
  if (unit.plant === 3) {
    // a tripwire mine: on the face, live TRIP.arm ticks on
    if (!tripSpot(world, x, y, tripAt, unit.plantLayer)) {
      callOffPlant(unit);
      return;
    }
    world.throws.push({ id: world.nextThrow++, kind: TRIPWIRE, by: unit.id, x0: x, y0: y, downX: x, downY: y, touch: world.tick + TRIP.arm, x: tripAt.x, y: tripAt.y, at: world.tick, lands: world.tick, goes: NEVER, on: 0, car: 0, ox: tripAt.dx * ONE, oy: tripAt.dy * ONE, wall: 1, bankX: 0, bankY: 0, bankT: -1, path: [], under: 0, reach: unit.plantTimer || TRIP.length, layer: unit.plantLayer });
    unit.trips--;
  } else if (unit.plant === 4) {
    // a proximity mine: on the ground there, live TRIP.arm ticks on
    if (!proximitySpot(world, x, y, unit.plantLayer)) {
      callOffPlant(unit);
      return;
    }
    world.throws.push({ id: world.nextThrow++, kind: PROXIMITY, by: unit.id, x0: x, y0: y, downX: x, downY: y, touch: world.tick + TRIP.arm, x, y, at: world.tick, lands: world.tick, goes: NEVER, on: 0, car: 0, ox: 0, oy: 0, wall: 0, bankX: 0, bankY: 0, bankT: -1, path: [], under: 0, reach: unit.plantTimer || TRIP.ring, layer: unit.plantLayer });
    unit.trips--;
  } else {
    const timer = unit.plantTimer || CHARGE.timer;
    world.throws.push({ id: world.nextThrow++, kind: timed ? CHARGE_TIMED : CHARGE_REMOTE, by: unit.id, x0: x, y0: y, downX: x, downY: y, touch: world.tick, x, y, at: world.tick, lands: world.tick, goes: timed ? world.tick + timer : NEVER, on: 0, car: 0, ox: 0, oy: 0, wall: 0, bankX: 0, bankY: 0, bankT: -1, path: [], under: 0, reach: 0, layer: 0 });
    unit.charges--;
  }
  const backX = unit.plantBackX;
  const backY = unit.plantBackY;
  callOffPlant(unit);
  if (backX < 0) return;
  unit.repaths = 0;
  if (!routeUnit(world, unit, backX, backY)) return;
  unit.speed = legSpeed(unit);
  setPost(unit, backX, backY);
}

/** The player sets off every remote charge their agents have planted: they
 *  go off this tick. */
export function detonate(world: World): void {
  // any agent still standing can set them off, whoever planted them, alive or not
  // (Chris, 2026-12-20: "as long as it's an active agent, a trigger should be able to
  // be activated by, regardless if the person [who] set it is no longer alive")
  if (!world.units.some((unit) => unit.kind === AGENT && unit.hp > 0)) return;
  for (const thrown of world.throws) {
    const planter = unitById(world, thrown.by);
    if (thrown.kind === CHARGE_REMOTE && (!planter || planter.kind === AGENT)) thrown.goes = world.tick;
  }
}

/**
 * An alerted gang member with a frag and no shot lobs it at where its squad
 * last saw an agent or was shot at by one, if that was in the last
 * GRENADE.recent ticks and the squad knows the agents by sight, between
 * GRENADE.minThrow and GRENADE.range away, with no friend near the spot and
 * no other gang frag already on its way there. If a building is in the way
 * it tries a spot a little to either side. True if it threw.
 */
export function gangThrow(world: World, unit: Unit): boolean {
  if (!unit.frags || !unit.alert || unit.ride || unit.layer || (world.tick + unit.id) % 20 !== 0) return false;
  // where the squad last saw an agent (or was shot at by one), not a noise
  const heat = world.heat.find((entry) => entry.group === unit.group);
  if (!heat || heat.meter < AWARE.know || world.tick - heat.seen > GRENADE.recent) return false;
  const tx = heat.x;
  const ty = heat.y;
  const distance = dist(unit.x, unit.y, tx, ty);
  if (distance < GRENADE.minThrow || distance > GRENADE.range) return false;
  for (const thrown of world.throws) {
    const other = unitById(world, thrown.by);
    if (thrown.kind === FRAG && other && other.kind === HOSTILE && dist(thrown.x, thrown.y, tx, ty) < 2 * GRENADE.radius) return false;
  }
  const [nx, ny] = normalize(ty - unit.y, unit.x - tx);
  const floor = floorOf(world, unit);
  for (const side of [0, 1500, -1500, 3000, -3000]) {
    const ax = tx + idiv(nx * side, ONE);
    const ay = ty + idiv(ny * side, ONE);
    if (!comesDown(world, unit.x, unit.y, floor, ax, ay, spot) || dist(spot.x, spot.y, tx, ty) > 2000) continue;
    let friendNear = false;
    for (const other of world.units) {
      if (other.kind === HOSTILE && other.hp > 0 && dist(other.x, other.y, spot.x, spot.y) < GRENADE.radius + 1000) {
        friendNear = true;
        break;
      }
    }
    if (friendNear) return false;
    return throwGrenade(world, unit, FRAG, ax, ay);
  }
  return false;
}

/** The throw order: of the agents named, the one carrying that kind who is
 *  nearest the spot throws it (one grenade per order). */
export function orderThrow(world: World, ids: number[], kind: number, x: number, y: number): boolean {
  let best: Unit | null = null;
  let bd = Infinity;
  for (const id of ids) {
    const unit = unitById(world, id);
    if (!unit || unit.kind !== AGENT || !canThrow(unit, kind)) continue;
    const distance = dist(unit.x, unit.y, x, y);
    if (distance < bd) {
      best = unit;
      bd = distance;
    }
  }
  return !!best && throwGrenade(world, best, kind, x, y);
}

/** Testing ground: every agent back to a full set of grenades. */
export function restock(world: World): void {
  for (const unit of world.units) {
    if (unit.kind !== AGENT) continue;
    unit.frags = GRENADE.agent;
    unit.smokes = SMOKE.agent;
    unit.flashes = FLASH.agent;
    unit.stickies = STICKY.agent;
    unit.charges = CHARGE.agent;
    unit.trips = TRIP.agent;
    unit.lassos = LASSO.agent;
  }
}

