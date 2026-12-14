// Cover: how much a wall or low obstacle protects someone from a shooter, the
// hit chance that results, and finding a covered spot nearby in a fight.

import { STAT_EFFECT } from '../content/agents.ts';
import { CLOSE_RANGE, COVER_PENALTY, COVER_SEEK_TILES, HEIGHT, LOOKOUT, SUPPRESS, WEAPONS } from '../content/combat.ts';
import { above, fireLine, floorOf } from './lineOfFire.ts';
import { reach, statDelta } from './loadout.ts';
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
export function coverAgainst(m: GameMap, tx: number, ty: number, sx: number, sy: number): number {
  const dx = sx - tx;
  const dy = sy - ty;
  const ax = dx < 0 ? -dx : dx;
  const ay = dy < 0 ? -dy : dy;
  if (ax <= 1 && ay <= 1) return 0; // point blank: no cover
  const stx = ax * 2 >= ay ? Math.sign(dx) : 0;
  const sty = ay * 2 >= ax ? Math.sign(dy) : 0;
  const level = (x: number, y: number): number => {
    if (!isBlocked(m, x, y)) return 0;
    if (x < 0 || y < 0 || x >= m.w || y >= m.h) return 0;
    return isOpaque(m, y * m.w + x) ? 2 : 1;
  };
  let c = level(tx + stx, ty + sty);
  if (stx !== 0 && sty !== 0 && c < 1) {
    if (level(tx + stx, ty) || level(tx, ty + sty)) c = 1;
  }
  return c;
}

/** Chance (0-100) that u's next shot at t hits. */
export function hitChance(w: World, u: Unit, t: Unit, weapon = u.weapon): number {
  const wk = WEAPONS[weapon];
  const d = dist(u.x, u.y, t.x, t.y);
  let acc = wk.accuracy - idiv(wk.falloff * d, 10000) - (u.moving ? wk.moving : 0) - (t.moving ? 5 : 0);
  if (wk.close && d < CLOSE_RANGE) acc -= idiv(wk.close * (CLOSE_RANGE - d), CLOSE_RANGE);
  const high = above(w, u, t);
  if (high) acc += HEIGHT.aim;
  if (u.post) acc -= LOOKOUT.aimPenalty;
  acc += STAT_EFFECT.aim * statDelta(u, 'aim');
  if (u.supp) acc -= idiv(SUPPRESS.aim * u.supp, SUPPRESS.max);
  // cover only helps a unit that has stopped behind it
  if (!t.moving) acc -= COVER_PENALTY[coverFrom(w, t, u, high)];
  return acc < 5 ? 5 : acc > 95 ? 95 : acc;
}

/** Cover t has against fire from u, across levels. */
export function coverFrom(w: World, t: Unit, u: Unit, high: boolean): number {
  const m = w.map;
  const tx = tileOf(t.x);
  const ty = tileOf(t.y);
  const ux = tileOf(u.x);
  const uy = tileOf(u.y);
  if (t.layer && t.layer !== u.layer) {
    // on a roof: the parapet is half cover against anyone lower down
    const ax = tx - ux;
    const ay = ty - uy;
    if ((ax < 0 ? -ax : ax) <= 1 && (ay < 0 ? -ay : ay) <= 1) return 0;
    return floorOf(w, u) < floorOf(w, t) ? 1 : 0;
  }
  if (t.layer) return 0; // same roof: open ground
  const c = coverAgainst(m, tx, ty, ux, uy);
  // fire from above comes over crates and low walls
  return high && c === 1 ? 0 : c;
}

/** Weapon range, stretched for a shooter with the high ground. */
export function rangeAt(w: World, u: Unit, t: Unit, range: number): number {
  return above(w, u, t) ? idiv(range * (100 + HEIGHT.range), 100) : range;
}

/** Another fighter is standing on, or heading for, this spot. */
export function spotTaken(w: World, u: Unit, x: number, y: number): boolean {
  for (const v of w.units) {
    if (v === u || v.kind === CIVILIAN || v.hp <= 0) continue;
    if (dist(v.x, v.y, x, y) < 800) return true;
    if (v.moving && dist(v.goalX, v.goalY, x, y) < 800) return true;
  }
  return false;
}

/**
 * Standing in the open in a fight: step to the nearest tile within a few metres
 * that has cover against t and still a clear shot at it. Returns true if it set off.
 */
export function seekCover(w: World, u: Unit, t: Unit): boolean {
  if ((w.tick + u.id) % 20 !== 0 || u.weapon < 0 || u.layer) return false;
  const m = w.map;
  const ux = tileOf(u.x);
  const uy = tileOf(u.y);
  const ttx = tileOf(t.x);
  const tty = tileOf(t.y);
  if (coverAgainst(m, ux, uy, ttx, tty) > 0) return false;
  const range = reach(u);
  const R = COVER_SEEK_TILES;
  let bx = 0;
  let by = 0;
  let bs = -1;
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      const x = ux + dx;
      const y = uy + dy;
      if (isBlocked(m, x, y)) continue;
      const c = coverAgainst(m, x, y, ttx, tty);
      if (c === 0) continue;
      const cx = tileCenter(x);
      const cy = tileCenter(y);
      if (dist(cx, cy, t.x, t.y) > range || !fireLine(m, x, y, ttx, tty)) continue;
      const score = c * 100 - (dx < 0 ? -dx : dx) * 10 - (dy < 0 ? -dy : dy) * 10;
      if (score <= bs || spotTaken(w, u, cx, cy)) continue;
      bs = score;
      bx = cx;
      by = cy;
    }
  }
  if (bs < 0) return false;
  u.goalFx = 0;
  u.goalFy = 0;
  u.repaths = 0;
  u.order = 0;
  if (!routeUnit(w, u, bx, by)) return false;
  // a long way round (the other side of a building) is not worth it in a firefight
  if (pathLength(u.x, u.y, u.path) > (R + 3) * TILE) {
    stopHere(u);
    return false;
  }
  u.speed = u.maxSpeed;
  u.chasing = 2;
  return true;
}
