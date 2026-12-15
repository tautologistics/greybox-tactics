// Grenades: throwing frags and smoke at a spot, their flight and landing,
// people running clear of a landed frag, the blast, smoke clouds coming and
// going, and gang members lobbing a frag at agents who ducked out of sight.
// The tick's grenade pass runs just before combat, so a cloud that starts this
// tick already blocks this tick's shots.

import { AWARE, GRENADE, POLICE_RESPONSE, SMOKE, SUPPRESS } from '../content/combat.ts';
import { VEHICLE } from '../content/vehicles.ts';
import { EV_BOOM, carDamage } from './carDamage.ts';
import { addEvent } from './civilians.ts';
import { applyDamage } from './fighting.ts';
import { floorOf } from './lineOfFire.ts';
import { inBounds, tileCenter, tileOf } from './map.ts';
import { ONE, dist, idiv, normalize } from './math.ts';
import { routeUnit } from './movement.ts';
import { pathLength } from './path.ts';
import { stopHere } from './riding.ts';
import { nextInt } from './rng.ts';
import { unitById } from './spawning.ts';
import { AGENT, CIVILIAN, CIV_RUN, HOSTILE, POLICE, type Unit } from './unit.ts';
import { onCar } from './vehicle.ts';
import { FRAG, type World } from './worldState.ts';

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
      if (map.height[i] > floor + GRENADE.over) break;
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

/** (x, y) brought within GRENADE.range of the thrower, along the same line. */
function inReach(unit: Unit, x: number, y: number): [number, number] {
  const distance = dist(unit.x, unit.y, x, y);
  if (distance <= GRENADE.range) return [x, y];
  return [unit.x + idiv((x - unit.x) * GRENADE.range, distance), unit.y + idiv((y - unit.y) * GRENADE.range, distance)];
}

/** Can throw at all: alive, carrying one of that kind, not riding. */
export function canThrow(unit: Unit, kind: number): boolean {
  return unit.hp > 0 && unit.ride === 0 && (kind === FRAG ? unit.frags : unit.smokes) > 0;
}

/**
 * The unit throws a grenade of this kind at (x, y): brought within reach,
 * scattered by up to GRENADE.scatter percent of the distance, then stopped by
 * whatever it can't sail over. It leaves the hand GRENADE.windup ticks from
 * now (the thrower can't fire meanwhile). False if it can't throw.
 */
export function throwGrenade(world: World, unit: Unit, kind: number, x: number, y: number): boolean {
  if (!canThrow(unit, kind)) return false;
  [x, y] = inReach(unit, x, y);
  const distance = dist(unit.x, unit.y, x, y);
  const off = idiv(distance * GRENADE.scatter, 100);
  if (off > 0) {
    x += nextInt(world.rng, 2 * off + 1) - off;
    y += nextInt(world.rng, 2 * off + 1) - off;
  }
  if (!landingSpot(world, unit.x, unit.y, floorOf(world, unit), x, y, spot)) return false;
  if (kind === FRAG) unit.frags--;
  else unit.smokes--;
  const at = world.tick + GRENADE.windup;
  const lands = at + Math.max(6, idiv(dist(unit.x, unit.y, spot.x, spot.y), Math.max(1, GRENADE.speed)));
  world.throws.push({ id: world.nextThrow++, kind, by: unit.id, x0: unit.x, y0: unit.y, x: spot.x, y: spot.y, at, lands, goes: kind === FRAG ? lands + GRENADE.fuse : lands });
  if (!unit.reloading) unit.cooldown = Math.max(unit.cooldown, GRENADE.windup);
  if (!unit.moving || unit.hold) {
    const [fx, fy] = normalize(spot.x - unit.x, spot.y - unit.y);
    if (fx || fy) {
      unit.fx = fx;
      unit.fy = fy;
    }
  }
  unit.busyTick = world.tick;
  if (kind === FRAG && unit.kind !== POLICE) unit.wanted = world.tick + POLICE_RESPONSE.wanted;
  return true;
}

/** True if nothing solid (a building, wall, crate or car) stands between a
 *  blast at tile (x0, y0) and someone at tile (x1, y1): the ends don't count. */
export function blastReaches(world: World, x0: number, y0: number, x1: number, y1: number): boolean {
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
    if ((x !== x0 || y !== y0) && (!inBounds(map, x, y) || map.blocked[y * map.w + x])) return false;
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
 *  clear of it runs. */
function scatterFrom(world: World, gx: number, gy: number): void {
  const reach = GRENADE.radius + 1000;
  for (const unit of world.units) {
    if (unit.hp <= 0 || unit.ride || unit.layer || dist(unit.x, unit.y, gx, gy) >= reach) continue;
    if (unit.moving && dist(unit.goalX, unit.goalY, gx, gy) >= GRENADE.radius) continue;
    runClear(world, unit, gx, gy);
  }
}

/** A frag goes off at (x, y): hurts everyone on the street it reaches (less
 *  further out), cars nearby, rattles everyone close, and is heard far off. */
function blast(world: World, x: number, y: number, by: number): void {
  const thrower = unitById(world, by);
  const blame = thrower ?? ({ id: 0, kind: CIVILIAN, x, y } as Unit);
  const radius = GRENADE.radius;
  const tx = tileOf(x);
  const ty = tileOf(y);
  if (EV_BOOM >= 0) addEvent(world, EV_BOOM, x, y, !thrower || thrower.kind !== POLICE);
  for (const unit of world.units) {
    if (unit.hp <= 0 || unit.ride || unit.layer) continue;
    const distance = dist(unit.x, unit.y, x, y);
    if (distance < GRENADE.shock) unit.supp = Math.min(SUPPRESS.max, unit.supp + GRENADE.suppress);
    if (distance >= radius || !blastReaches(world, tx, ty, tileOf(unit.x), tileOf(unit.y))) continue;
    applyDamage(world, unit, blame, Math.max(1, idiv(GRENADE.damage * (radius - distance), radius)));
  }
  const carReach = radius + (VEHICLE.length >> 1);
  for (const car of world.vehicles) {
    if (car.wreck) continue;
    const distance = dist(car.x, car.y, x, y);
    if (distance < carReach || onCar(car, x, y, 0)) carDamage(world, car, Math.max(1, idiv(GRENADE.cars * (carReach - distance), carReach)), thrower ?? null);
  }
}

/** The tick's grenade pass: people scatter from frags that have just landed,
 *  frags go off, smoke grenades start their clouds, and clouds clear. */
export function grenadeStep(world: World): void {
  if (world.clouds.length) world.clouds = world.clouds.filter((cloud) => cloud.until > world.tick);
  if (!world.throws.length) return;
  for (const thrown of world.throws) {
    if (thrown.kind === FRAG && world.tick === thrown.lands + GRENADE.react && thrown.goes > world.tick) scatterFrom(world, thrown.x, thrown.y);
    if (world.tick !== thrown.goes) continue;
    if (thrown.kind === FRAG) blast(world, thrown.x, thrown.y, thrown.by);
    else world.clouds.push({ id: thrown.id, x: thrown.x, y: thrown.y, at: world.tick, until: world.tick + SMOKE.ticks });
  }
  world.throws = world.throws.filter((thrown) => thrown.goes > world.tick);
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
    if (!landingSpot(world, unit.x, unit.y, floor, ax, ay, spot) || dist(spot.x, spot.y, tx, ty) > 2000) continue;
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
  }
}

