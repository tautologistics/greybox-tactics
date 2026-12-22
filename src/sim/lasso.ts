// SPDX-License-Identifier: Apache-2.0
// The shock lasso (LASSO): an agent fires a crackling loop round someone's
// chest and arms, and the captive is pulled along behind them, unable to
// fight, until the line snaps or is let go. One link, holder to captive
// (Unit.towing and Unit.tether), whoever the captive is.

import { LASSO, STANCES } from '#theme/content/combat.ts';
import { clearLine, isEnemy } from './lineOfFire.ts';
import { dist, idiv, normalize } from './math.ts';
import { sees } from './sight.ts';
import { routeUnit } from './movement.ts';
import { nextInt } from './rng.ts';
import { stopHere } from './riding.ts';
import { unitById } from './spawning.ts';
import { AGENT, CIVILIAN, HOSTILE, type Unit } from './unit.ts';
import type { World } from './worldState.ts';

/** Is this unit's line hand busy: holding a captive or aiming the lasso? (No firing then.) */
export function lassoBusy(unit: Unit): boolean {
  return unit.towing > 0 || unit.lassoT > 0;
}

/** Can `unit` be caught: alive, on foot, not already caught, not an agent? */
function catchable(unit: Unit | undefined): unit is Unit {
  return !!unit && unit.hp > 0 && !unit.ride && !unit.tether && unit.kind !== AGENT && !unit.climb;
}

/** Order: of the agents named, the nearest with a lasso left goes after `target`. */
export function orderLasso(world: World, ids: number[], target: number): void {
  const prey = unitById(world, target);
  if (!catchable(prey)) return;
  let best: Unit | null = null;
  let bd = Infinity;
  for (const id of ids) {
    const unit = unitById(world, id);
    if (!unit || unit.kind !== AGENT || unit.hp <= 0 || unit.ride || unit.lassos <= 0 || unit.towing) continue;
    const d = dist(unit.x, unit.y, prey.x, prey.y);
    if (d < bd) [best, bd] = [unit, d];
  }
  if (!best) return;
  best.lassoAt = prey.id;
  best.lassoT = 0;
  best.lassoWait = 0;
}

/** Let the line go: the captive is stunned a moment, then themselves again. */
export function release(world: World, holder: Unit): void {
  const captive = holder.towing ? unitById(world, holder.towing) : undefined;
  holder.towing = 0;
  if (!captive || captive.tether !== holder.id) return;
  captive.tether = 0;
  captive.dazed = Math.max(captive.dazed, LASSO.stun);
  if (captive.moving) stopHere(captive);
}

/** Order: the agents named let go of whoever they hold. */
export function orderRelease(world: World, ids: number[]): void {
  for (const id of ids) {
    const unit = unitById(world, id);
    if (unit && unit.kind === AGENT) {
      unit.lassoAt = 0;
      unit.lassoT = 0;
      if (unit.towing) release(world, unit);
    }
  }
}

/** The chance (%) a loop fired from `d` mm lands. */
export function lassoChance(d: number): number {
  if (d <= LASSO.near) return LASSO.hitNear;
  if (d >= LASSO.range) return LASSO.hitFar;
  return LASSO.hitNear - idiv((LASSO.hitNear - LASSO.hitFar) * (d - LASSO.near), LASSO.range - LASSO.near);
}

/** Fire the loop at the prey: one lasso used, and drawn; caught or missed. */
function fire(world: World, unit: Unit, prey: Unit): void {
  unit.lassos--;
  const hit = nextInt(world.rng, 100) < lassoChance(dist(unit.x, unit.y, prey.x, prey.y));
  world.zaps.push({ by: unit.id, to: prey.id, at: world.tick, hit: hit ? 1 : 0, x: prey.x, y: prey.y });
  if (!hit) {
    // fire again shortly while lassos last
    unit.lassoWait = world.tick + LASSO.again;
    if (unit.lassos <= 0) unit.lassoAt = 0;
    return;
  }
  unit.lassoAt = 0;
  unit.towing = prey.id;
  prey.tether = unit.id;
  prey.dazed = Math.max(prey.dazed, LASSO.stun);
  prey.target = 0;
  prey.plant = 0;
  if (prey.moving) stopHere(prey);
}

/** An agent going after someone with the lasso: close in to range with a clear line, stop, aim, fire. */
function chase(world: World, unit: Unit): void {
  const prey = unitById(world, unit.lassoAt);
  if (unit.hp <= 0 || unit.ride || unit.towing || unit.lassos <= 0 || !catchable(prey) || prey.layer !== unit.layer) {
    unit.lassoAt = 0;
    unit.lassoT = 0;
    return;
  }
  if (unit.lassoT > 0) {
    if (--unit.lassoT === 0) fire(world, unit, prey);
    return;
  }
  if (world.tick < unit.lassoWait || unit.climb) return;
  const d = dist(unit.x, unit.y, prey.x, prey.y);
  if (d <= LASSO.range && clearLine(world, unit, prey)) {
    if (unit.moving) stopHere(unit);
    unit.lassoT = LASSO.windup;
    [unit.fx, unit.fy] = normalize(prey.x - unit.x || 1, prey.y - unit.y);
    return;
  }
  if (!unit.moving || (world.tick + unit.id) % LASSO.repath === 0) routeUnit(world, unit, prey.x, prey.y);
}

/** A captive pulled along behind the one holding the line; the line snaps
 *  when they are too far apart or the holder can't keep hold. */
function tow(world: World, captive: Unit): void {
  const holder = unitById(world, captive.tether);
  if (!holder || holder.towing !== captive.id) {
    captive.tether = 0;
    return;
  }
  const d = dist(holder.x, holder.y, captive.x, captive.y);
  if (captive.hp <= 0 || holder.hp <= 0 || holder.ride || holder.climb || holder.layer !== captive.layer || captive.ride || d > LASSO.snap) {
    release(world, holder);
    return;
  }
  captive.target = 0;
  // stunned or not, the line pulls them
  if (d <= LASSO.leash) {
    if (captive.moving) stopHere(captive);
    return;
  }
  if (!captive.moving || (world.tick + captive.id) % LASSO.repath === 0) {
    if (routeUnit(world, captive, holder.x, holder.y)) captive.speed = d > LASSO.run ? holder.maxSpeed : idiv(holder.maxSpeed * 2, 3);
  }
}

/** An agent in the Subdue stance picks someone to go after: the nearest
 *  enemy it can see within LASSO.seek that no other agent is after. */
function subdueLook(world: World, unit: Unit): void {
  if (unit.lassoAt || unit.towing || unit.lassos <= 0 || unit.ride || unit.climb || unit.hp <= 0) return;
  if ((world.tick + unit.id) % LASSO.look !== 0) return;
  let best: Unit | null = null;
  let bd = LASSO.seek + 1;
  for (const other of world.units) {
    if (!catchable(other) || other.kind === CIVILIAN || other.layer !== unit.layer) continue;
    const d = dist(unit.x, unit.y, other.x, other.y);
    // any gang member (the one to take alive too), an officer only when the agent would fight them
    if (d >= bd || (other.kind !== HOSTILE && !isEnemy(world, unit, other)) || !sees(world, unit, other)) continue;
    if (world.units.some((agent) => agent !== unit && agent.kind === AGENT && agent.lassoAt === other.id)) continue;
    [best, bd] = [other, d];
  }
  if (!best) return;
  unit.lassoAt = best.id;
  unit.lassoT = 0;
  unit.lassoWait = 0;
}

/** The tick's lasso pass: Subdue agents choosing who to go after, agents going
 *  after someone, then captives pulled along; old loops cleared. */
export function lassoStep(world: World): void {
  if (world.zaps.length) world.zaps = world.zaps.filter((zap) => world.tick - zap.at < LASSO.show);
  for (const unit of world.units) if (unit.kind === AGENT && STANCES[unit.stance]?.lasso) subdueLook(world, unit);
  for (const unit of world.units) {
    if (unit.lassoAt) chase(world, unit);
    if (unit.tether) tow(world, unit);
  }
}
