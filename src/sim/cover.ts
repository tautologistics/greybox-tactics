// Cover: how much a wall or low obstacle protects someone from a shooter, the
// hit chance that results, and finding a covered spot nearby in a fight.

import { STAT_EFFECT } from '../content/agents.ts';
import { CLOSE_RANGE, COVER_PENALTY, COVER_SEEK_TILES, HEIGHT, LOOKOUT, SUPPRESS, WEAPONS } from '../content/combat.ts';
import { hasHighGround, fireLine, floorOf } from './lineOfFire.ts';
import { longestReach, statDelta } from './loadout.ts';
import { type GameMap, TILE, isBlocked, isOpaque, tileCenter, tileOf } from './map.ts';
import { dist, idiv } from './math.ts';
import { routeUnit } from './movement.ts';
import { pathLength } from './path.ts';
import { stopHere } from './riding.ts';
import { CIVILIAN, type Unit } from './unit.ts';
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
  if (ax <= 1 && ay <= 1) return 0; // point blank: no cover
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
  let acc = wk.accuracy - idiv(wk.falloff * distance, 10000) - (unit.moving ? wk.moving : 0) - (target.moving ? 5 : 0);
  if (wk.close && distance < CLOSE_RANGE) acc -= idiv(wk.close * (CLOSE_RANGE - distance), CLOSE_RANGE);
  const high = hasHighGround(world, unit, target);
  if (high) acc += HEIGHT.aim;
  if (unit.post) acc -= LOOKOUT.aimPenalty;
  acc += STAT_EFFECT.aim * statDelta(unit, 'aim');
  if (unit.supp) acc -= idiv(SUPPRESS.aim * unit.supp, SUPPRESS.max);
  // cover only helps a unit that has stopped behind it
  if (!target.moving) acc -= COVER_PENALTY[coverFrom(world, target, unit, high)];
  return acc < 5 ? 5 : acc > 95 ? 95 : acc;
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
    if (dist(other.x, other.y, x, y) < 800) return true;
    if (other.moving && dist(other.goalX, other.goalY, x, y) < 800) return true;
  }
  return false;
}

/**
 * Standing in the open in a fight: step to the nearest tile within a few metres
 * that has cover against the target and still a clear shot at it. Returns true if it set off.
 */
export function seekCover(world: World, unit: Unit, target: Unit): boolean {
  if ((world.tick + unit.id) % 20 !== 0 || unit.weapon < 0 || unit.layer) return false;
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
      if (dist(cx, cy, target.x, target.y) > range || !fireLine(map, x, y, ttx, tty)) continue;
      const score = cover * 100 - (dx < 0 ? -dx : dx) * 10 - (dy < 0 ? -dy : dy) * 10;
      if (score <= bs || spotTaken(world, unit, cx, cy)) continue;
      bs = score;
      bx = cx;
      by = cy;
    }
  }
  if (bs < 0) return false;
  unit.goalFx = 0;
  unit.goalFy = 0;
  unit.repaths = 0;
  unit.order = 0;
  if (!routeUnit(world, unit, bx, by)) return false;
  // a long way round (the other side of a building) is not worth it in a firefight
  if (pathLength(unit.x, unit.y, unit.path) > (COVER_SEEK_TILES + 3) * TILE) {
    stopHere(unit);
    return false;
  }
  unit.speed = unit.maxSpeed;
  unit.chasing = 2;
  return true;
}
