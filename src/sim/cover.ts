// SPDX-License-Identifier: Apache-2.0
// Cover: how much a wall or low obstacle protects someone from a shooter, the
// hit chance that results, and finding a covered spot nearby in a fight.

import { STAT_EFFECT } from '#theme/content/agents.ts';
import { ADVANCE_TILES, CLOSE_RANGE, COVER_PENALTY, COVER_SEEK_TILES, HEIGHT, LOOKOUT, MAX_CHANCE, MIN_CHANCE, MOVING_TARGET, NERVE, POINT_BLANK, SPOT_TAKEN, SUPPRESS, WEAPONS } from '#theme/content/combat.ts';
import { hasHighGround, fireLine, floorOf } from './lineOfFire.ts';
import { longestReach, statDelta } from './loadout.ts';
import { type GameMap, TILE, isBlocked, isOpaque, tileCenter, tileOf } from './map.ts';
import { dist, idiv } from './math.ts';
import { routeUnit } from './movement.ts';
import { charges, pinned } from './nerve.ts';
import { pathLength } from './path.ts';
import { stopHere } from './riding.ts';
import { CIVILIAN, type Unit, ONCE_A_SECOND, TWICE_A_SECOND } from './unit.ts';
import type { World } from './worldState.ts';

export const COVERT = 0; // index of the Covert stance in STANCES

/**
 * Cover a unit on tile (tx, ty) has against fire from tile (sx, sy): 0 none,
 * 1 half (a low obstacle beside it on the shooter's side), 2 full (a wall).
 * Looks at the neighbouring tile towards the shooter; for a diagonal shot the
 * two side tiles count as half cover at most (a building corner).
 */
export function coverAgainst(map: GameMap, tx: number, ty: number, sx: number, sy: number): number {
  const dx = sx - tx;
  const dy = sy - ty;
  const ax = dx < 0 ? -dx : dx;
  const ay = dy < 0 ? -dy : dy;
  if (ax <= POINT_BLANK && ay <= POINT_BLANK) return 0; // point blank: no cover
  const stx = ax * 2 >= ay ? Math.sign(dx) : 0;
  const sty = ay * 2 >= ax ? Math.sign(dy) : 0;
  const level = (x: number, y: number): number => {
    if (!isBlocked(map, x, y)) return 0;
    if (x < 0 || y < 0 || x >= map.w || y >= map.h) return 0;
    return isOpaque(map, y * map.w + x) ? 2 : 1;
  };
  let cover = level(tx + stx, ty + sty);
  if (stx !== 0 && sty !== 0 && cover < 1) {
    if (level(tx + stx, ty) || level(tx, ty + sty)) cover = 1;
  }
  return cover;
}

/** Chance (0-100) that the unit's next shot at the target hits. */
export function hitChance(world: World, unit: Unit, target: Unit, weapon = unit.weapon): number {
  const wk = WEAPONS[weapon];
  const distance = dist(unit.x, unit.y, target.x, target.y);
  let acc = wk.accuracy - idiv(wk.falloff * distance, 10000) - (unit.moving ? wk.moving : 0) - (target.moving ? MOVING_TARGET : 0);
  if (wk.close && distance < CLOSE_RANGE) acc -= idiv(wk.close * (CLOSE_RANGE - distance), CLOSE_RANGE);
  const high = hasHighGround(world, unit, target);
  if (high) acc += HEIGHT.aim;
  if (unit.post) acc -= LOOKOUT.aimPenalty;
  acc += STAT_EFFECT.aim * statDelta(unit, 'aim');
  if (unit.supp) acc -= idiv(SUPPRESS.aim * unit.supp, SUPPRESS.max);
  // cover only helps a unit that has stopped behind it
  if (!target.moving) acc -= COVER_PENALTY[coverFrom(world, target, unit, high)];
  return acc < MIN_CHANCE ? MIN_CHANCE : acc > MAX_CHANCE ? MAX_CHANCE : acc;
}

/** Cover the target has against fire from the unit, across levels. */
export function coverFrom(world: World, target: Unit, unit: Unit, high: boolean): number {
  const map = world.map;
  const tx = tileOf(target.x);
  const ty = tileOf(target.y);
  const ux = tileOf(unit.x);
  const uy = tileOf(unit.y);
  if (target.layer && target.layer !== unit.layer) {
    // on a roof: the parapet is half cover against anyone lower down
    const ax = tx - ux;
    const ay = ty - uy;
    if ((ax < 0 ? -ax : ax) <= 1 && (ay < 0 ? -ay : ay) <= 1) return 0;
    return floorOf(world, unit) < floorOf(world, target) ? 1 : 0;
  }
  if (target.layer) return 0; // same roof: open ground
  const cover = coverAgainst(map, tx, ty, ux, uy);
  // fire from above comes over crates and low walls
  return high && cover === 1 ? 0 : cover;
}

/** Weapon range, stretched for a shooter with the high ground. */
export function rangeAt(world: World, unit: Unit, target: Unit, range: number): number {
  return hasHighGround(world, unit, target) ? idiv(range * (100 + HEIGHT.range), 100) : range;
}

/** Another fighter is standing on, or heading for, this spot. */
export function spotTaken(world: World, unit: Unit, x: number, y: number): boolean {
  for (const other of world.units) {
    if (other === unit || other.kind === CIVILIAN || other.hp <= 0) continue;
    if (dist(other.x, other.y, x, y) < SPOT_TAKEN) return true;
    if (other.moving && dist(other.goalX, other.goalY, x, y) < SPOT_TAKEN) return true;
  }
  return false;
}

/** May the unit stand at (x, y) on its own? Always with no leash; else within
 *  `leash` mm of the post the player gave it. */
export function withinLeash(unit: Unit, x: number, y: number, leash: number): boolean {
  return leash <= 0 || dist(x, y, unit.postX, unit.postY) <= leash;
}

/** Set off at full speed for (x, y) unless the way there is longer than
 *  `maxPath` mm; chasing 2 so it walks all the way. Returns true if it set off. */
function stepTo(world: World, unit: Unit, x: number, y: number, maxPath: number): boolean {
  unit.goalFx = 0;
  unit.goalFy = 0;
  unit.repaths = 0;
  unit.order = 0;
  if (!routeUnit(world, unit, x, y)) return false;
  // a long way round (the other side of a building) is not worth it in a firefight
  if (pathLength(unit.x, unit.y, unit.path) > maxPath) {
    stopHere(unit);
    return false;
  }
  unit.speed = unit.maxSpeed;
  unit.chasing = 2;
  return true;
}

/**
 * Charging (nerve at or above NERVE.charge) with a shot at the target: keep
 * running at it, firing on the move, until NERVE.rushTo mm off, rather than
 * stopping where the shot opened up (Chris, 2026-12-14: "completely
 * disregarding any risk to themselves, and just charging straight in").
 * Re-aims at the target twice a second. True while it is rushing in.
 */
export function rushIn(world: World, unit: Unit, target: Unit): boolean {
  if (!charges(unit) || pinned(unit) || unit.layer || target.layer || target.ride) return false;
  const now = dist(unit.x, unit.y, target.x, target.y);
  if (now <= NERVE.rushTo) return false;
  if ((world.tick + unit.id) % TWICE_A_SECOND !== 0) return unit.moving && unit.chasing === 2;
  const gx = target.x + idiv((unit.x - target.x) * NERVE.rushTo, Math.max(1, now));
  const gy = target.y + idiv((unit.y - target.y) * NERVE.rushTo, Math.max(1, now));
  return stepTo(world, unit, gx, gy, now * 2);
}

/**
 * Standing in the open in a fight: step to the nearest tile within a few metres
 * that has cover against the target and, if `needShot`, still a clear shot at it.
 * With a leash, only tiles within that distance of the unit's post count.
 * Returns true if it set off.
 */
export function seekCover(world: World, unit: Unit, target: Unit, leash = 0, needShot = true): boolean {
  if ((world.tick + unit.id) % ONCE_A_SECOND !== 0 || unit.weapon < 0 || unit.layer) return false;
  const map = world.map;
  const ux = tileOf(unit.x);
  const uy = tileOf(unit.y);
  const ttx = tileOf(target.x);
  const tty = tileOf(target.y);
  if (coverAgainst(map, ux, uy, ttx, tty) > 0) return false;
  const range = longestReach(unit);
  let bx = 0;
  let by = 0;
  let bs = -1;
  for (let dy = -COVER_SEEK_TILES; dy <= COVER_SEEK_TILES; dy++) {
    for (let dx = -COVER_SEEK_TILES; dx <= COVER_SEEK_TILES; dx++) {
      const x = ux + dx;
      const y = uy + dy;
      if (isBlocked(map, x, y)) continue;
      const cover = coverAgainst(map, x, y, ttx, tty);
      if (cover === 0) continue;
      const cx = tileCenter(x);
      const cy = tileCenter(y);
      if (!withinLeash(unit, cx, cy, leash)) continue;
      if (needShot && (dist(cx, cy, target.x, target.y) > range || !fireLine(map, x, y, ttx, tty))) continue;
      const score = cover * 100 - (dx < 0 ? -dx : dx) * 10 - (dy < 0 ? -dy : dy) * 10;
      if (score <= bs || spotTaken(world, unit, cx, cy)) continue;
      bs = score;
      bx = cx;
      by = cy;
    }
  }
  if (bs < 0) return false;
  return stepTo(world, unit, bx, by, (COVER_SEEK_TILES + 3) * TILE);
}

/**
 * Engage (never Covert, which agentThink keeps from moving on its own), with
 * no shot at an enemy a squadmate is fighting: move to
 * a spot within the leash of the post that has a clear shot at it, covered if
 * possible, nearest first. Returns true if it set off.
 */
export function seekShot(world: World, unit: Unit, foe: Unit, leash: number): boolean {
  if (unit.weapon < 0 || unit.layer) return false;
  const map = world.map;
  const reach = Math.ceil(leash / TILE);
  const px = tileOf(unit.postX);
  const py = tileOf(unit.postY);
  const ftx = tileOf(foe.x);
  const fty = tileOf(foe.y);
  const range = longestReach(unit);
  let bx = 0;
  let by = 0;
  let bs = -Infinity;
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const x = px + dx;
      const y = py + dy;
      if (isBlocked(map, x, y)) continue;
      const cx = tileCenter(x);
      const cy = tileCenter(y);
      if (!withinLeash(unit, cx, cy, leash) || dist(cx, cy, foe.x, foe.y) > range || !fireLine(map, x, y, ftx, fty)) continue;
      const score = coverAgainst(map, x, y, ftx, fty) * 100 - idiv(dist(cx, cy, unit.x, unit.y) * 10, TILE);
      if (score <= bs || spotTaken(world, unit, cx, cy)) continue;
      bs = score;
      bx = cx;
      by = cy;
    }
  }
  if (bs === -Infinity) return false;
  return stepTo(world, unit, bx, by, leash * 2 + 3 * TILE);
}

/**
 * Pursue: a target further off than the gun's effective range. Bound forward a
 * few metres at a time to the tile that best combines cover against the target,
 * a clear shot at it and ground gained, never closer than half the effective
 * range (decisions.md: "never closer than half that range"). With
 * nowhere better in reach, head straight for a point at that range.
 * Returns true if it set off.
 */
export function advanceOn(world: World, unit: Unit, target: Unit): boolean {
  if (unit.weapon < 0 || unit.layer) return false;
  const wk = WEAPONS[unit.weapon];
  const now = dist(unit.x, unit.y, target.x, target.y);
  if (now <= wk.effective) return false;
  if ((world.tick + unit.id) % ONCE_A_SECOND !== 0) return false;
  const map = world.map;
  const ux = tileOf(unit.x);
  const uy = tileOf(unit.y);
  const ttx = tileOf(target.x);
  const tty = tileOf(target.y);
  let bx = 0;
  let by = 0;
  let bs = -Infinity;
  for (let dy = -ADVANCE_TILES; dy <= ADVANCE_TILES; dy++) {
    for (let dx = -ADVANCE_TILES; dx <= ADVANCE_TILES; dx++) {
      const x = ux + dx;
      const y = uy + dy;
      if (isBlocked(map, x, y)) continue;
      const cx = tileCenter(x);
      const cy = tileCenter(y);
      const then = dist(cx, cy, target.x, target.y);
      // a bound has to gain real ground, and stop short of point blank
      if (then > now - 2 * TILE || then < idiv(wk.effective, 2)) continue;
      const gained = Math.min(now - then, now - wk.effective);
      const shot = fireLine(map, x, y, ttx, tty) ? 50 : 0;
      const score = coverAgainst(map, x, y, ttx, tty) * 100 + shot + idiv(gained * 15, TILE) - idiv(dist(cx, cy, unit.x, unit.y) * 5, TILE);
      if (score <= bs || spotTaken(world, unit, cx, cy)) continue;
      bs = score;
      bx = cx;
      by = cy;
    }
  }
  if (bs > -Infinity && stepTo(world, unit, bx, by, (ADVANCE_TILES + 4) * TILE)) return true;
  // open ground or walls all round: straight in, to just inside the effective range
  const keep = idiv(wk.effective * 8, 10);
  const gx = target.x + idiv((unit.x - target.x) * keep, Math.max(1, now));
  const gy = target.y + idiv((unit.y - target.y) * keep, Math.max(1, now));
  return stepTo(world, unit, gx, gy, now * 2);
}

/** Hit points a round from `wk` takes `distance` mm from the muzzle (before
 *  FIGHT_PACE): its full damage out to `effective`, falling evenly to
 *  `farDamage` percent of it at `range` (and no lower beyond). */
export function damageAt(wk: { damage: number; effective: number; range: number; farDamage: number }, distance: number): number {
  if (distance <= wk.effective || wk.range <= wk.effective) return wk.damage;
  const past = Math.min(distance, wk.range) - wk.effective;
  const lost = idiv((100 - wk.farDamage) * past, wk.range - wk.effective);
  return idiv(wk.damage * (100 - lost), 100);
}
