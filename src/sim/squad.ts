// SPDX-License-Identifier: Apache-2.0
// The player's agents when not under a direct order: guard and patrol duties,
// returning fire, taking cover, helping a squadmate who is in a fight, closing
// in (Pursue stance), and going back to their post once a fight is over.

import { BACK_TO_POST, DUTY, DUTY_REACH, HEIGHT, SQUAD_LINK, STANCES, THREAT } from '#theme/content/combat.ts';
import { squadSees } from './awareness.ts';
import { advanceOn, rangeAt, rushIn, seekCover, seekShot } from './cover.ts';
import { chasePoint } from './gangs.ts';
import { canHit, fireClear, fireLine, floorOf, isEnemy, shotPath } from './lineOfFire.ts';
import { longestReach } from './loadout.ts';
import { groundAtMm, tileOf } from './map.ts';
import { dist } from './math.ts';
import { sees } from './sight.ts';
import { inZone } from './mission.ts';
import { ringPoint } from './orders.ts';
import { boardThink, railThink, stopHere } from './riding.ts';
import { unitById } from './spawning.ts';
import { AGENT, DUTY_FIRE, DUTY_GUARD, DUTY_PATROL, HOSTILE, setPost, type Unit, ONCE_A_SECOND, TWICE_A_SECOND } from './unit.ts';
import type { World } from './worldState.ts';
import { charges } from './nerve.ts';

/** Can the unit land a shot on the spot (x, y) from where it stands, with some gun it carries? */
export function spotClear(world: World, unit: Unit, x: number, y: number): boolean {
  if (dist(unit.x, unit.y, x, y) > longestReach(unit)) return false;
  if (unit.layer) return shotPath(world.map, unit.x, unit.y, floorOf(world, unit) + HEIGHT.fire, x, y, groundAtMm(world.map, x, y) + HEIGHT.fire);
  return fireLine(world.map, tileOf(unit.x), tileOf(unit.y), tileOf(x), tileOf(y));
}

/** A shot this unit could take at the target, whoever the target is. */
export function canShoot(world: World, unit: Unit, target: Unit): boolean {
  if (target.hp <= 0 || unit.weapon < 0) return false;
  if (dist(unit.x, unit.y, target.x, target.y) > rangeAt(world, unit, target, longestReach(unit))) return false;
  return fireClear(world, unit, target);
}

/** Location orders. Returns true when the order has decided what the unit does this tick. */
export function dutyThink(world: World, unit: Unit): boolean {
  if (unit.duty === DUTY_FIRE) {
    // stay put while the spot (or something in the zone) can be shot at; else close in
    const target = unit.target ? unitById(world, unit.target) : undefined;
    const ok = (target && canShoot(world, unit, target)) || spotClear(world, unit, unit.dutyX, unit.dutyY);
    if (ok) {
      if (unit.moving && unit.chasing) stopHere(unit);
      unit.chasing = 0;
    } else if (!unit.moving && (world.tick + unit.id) % ONCE_A_SECOND === 0) chasePoint(world, unit, unit.dutyX, unit.dutyY);
    return true;
  }
  if (unit.duty === DUTY_GUARD) {
    const target = unit.target ? unitById(world, unit.target) : undefined;
    if (target && target.hp > 0 && canShoot(world, unit, target)) {
      if (unit.moving && unit.chasing) stopHere(unit);
      unit.chasing = 0;
      return true;
    }
    const away = dist(unit.x, unit.y, unit.dutyX, unit.dutyY);
    if ((world.tick + unit.id) % TWICE_A_SECOND !== 0) return true;
    if (away <= unit.dutyR + DUTY.leash) {
      // go after the nearest enemy in the guarded area that you can see
      let best: Unit | null = null;
      let bd = Infinity;
      for (const hostile of world.units) {
        if (hostile.hp <= 0 || !isEnemy(world, unit, hostile) || !inZone(unit, hostile)) continue;
        const distance = dist(unit.x, unit.y, hostile.x, hostile.y);
        if (distance < bd && sees(world, unit, hostile)) {
          best = hostile;
          bd = distance;
        }
      }
      if (best) {
        chasePoint(world, unit, best.x, best.y);
        return true;
      }
    }
    // nothing to fight: back to the post
    if (away > DUTY_REACH.home && (!unit.moving || unit.chasing)) {
      chasePoint(world, unit, unit.dutyX, unit.dutyY);
      unit.chasing = 0;
    }
    return true;
  }
  if (unit.duty === DUTY_PATROL) {
    if (unit.target) {
      // a fight: stop and have it out, then walk on
      if (unit.moving) stopHere(unit);
      unit.dutyT = world.tick;
      return true;
    }
    if (unit.moving || world.tick - unit.dutyT < DUTY.resume || (world.tick + unit.id) % 5 !== 0) return true;
    const [cx, cy] = ringPoint(world, unit.dutyX, unit.dutyY, unit.dutyLeg, unit.dutyR);
    // at (or stuck short of) the current point: on to the next one
    if (dist(unit.x, unit.y, cx, cy) < DUTY_REACH.point || unit.dutyT === -1) unit.dutyLeg = (unit.dutyLeg + 1) & 7;
    const [px, py] = ringPoint(world, unit.dutyX, unit.dutyY, unit.dutyLeg, unit.dutyR);
    chasePoint(world, unit, px, py);
    unit.chasing = 0;
    // a point it can't reach counts as passed next time round
    unit.dutyT = unit.moving ? -1000 : -1;
    return true;
  }
  return false;
}

export function agentThink(world: World, unit: Unit): void {
  if (unit.ride || unit.hold) return;
  // never placed by the player (a fresh squad, a test setup): where it stands is its post
  if (unit.postX < 0) setPost(unit, unit.x, unit.y);
  if (unit.board) return boardThink(world, unit);
  if (unit.rail) return railThink(world, unit);
  // carrying out a squad tactic (tactics.ts): it goes where that sends it, shooting as it goes
  if (unit.tactic) return;
  if (unit.duty && dutyThink(world, unit)) return;
  if (closeFight(world, unit)) return;
  if (unit.focus) {
    // attack order: close in until there is a clear shot
    const other = unitById(world, unit.focus);
    if (!other || other.hp <= 0) {
      unit.focus = 0;
      // the shared pace was set so the attackers arrive together; with the
      // target gone it would only slow later moves such as the walk back
      unit.pace = 0;
      if (unit.chasing) stopHere(unit);
      unit.chasing = 0;
    } else if (canHit(world, unit, other)) {
      // a charging Engage or Pursue agent keeps running at it (Covert never
      // moves on its own, so it stops where the shot opened up)
      if (STANCES[unit.stance].fireAtWill && rushIn(world, unit, other)) return;
      if (unit.chasing === 2) {
        if (!unit.moving) unit.chasing = 0;
      } else {
        if (unit.chasing && unit.moving) stopHere(unit);
        unit.chasing = 0;
        if (!unit.moving && STANCES[unit.stance].seekCover && !charges(unit)) seekCover(world, unit, other);
      }
    } else if ((!unit.moving || unit.chasing) && (world.tick + unit.id) % ONCE_A_SECOND === 0) chasePoint(world, unit, other.x, other.y);
    return;
  }
  if (unit.chasing === 2) {
    if (!unit.moving) unit.chasing = 0;
    return;
  }
  if (unit.chasing) {
    const target = unit.target ? unitById(world, unit.target) : undefined;
    if (target && canHit(world, unit, target)) stopHere(unit);
    if (!unit.moving) unit.chasing = 0;
    return;
  }
  const stance = STANCES[unit.stance];
  if (!unit.moving) {
    const target = unit.target ? unitById(world, unit.target) : undefined;
    if (target && target.hp > 0) {
      // Pursue closes to the gun's effective range; every stance takes cover,
      // Engage only near the post (Covert never gets here: no fire at will,
      // so no target of its own)
      if (stance.chase && canHit(world, unit, target) && rushIn(world, unit, target)) return;
      if (stance.chase && advanceOn(world, unit, target)) return;
      if (stance.seekCover && !charges(unit) && seekCover(world, unit, target, stance.leash)) return;
    } else if (stance.seekCover && !charges(unit) && unit.hurtTick >= 0 && world.tick - unit.hurtTick <= SQUAD_LINK.recent) {
      // shot at by someone it can't shoot back at: into cover, not after them
      const shooter = attackerOf(world, unit);
      if (shooter && seekCover(world, unit, shooter, stance.leash, false)) return;
    }
  }
  if (unit.moving || (world.tick + unit.id) % TWICE_A_SECOND !== 0) return;
  const cur = unit.target ? unitById(world, unit.target) : undefined;
  if (cur && cur.hp > 0 && canHit(world, unit, cur)) return;
  if (assistThink(world, unit)) return;
  if (stance.chase && closeOnNearest(world, unit)) return;
  backToPost(world, unit);
}

/**
 * Shooting it out with an enemy close by (not the one it was told to attack):
 * stand and fight. A move it set off on by itself (closing on its attack
 * target, a chase, a rush) stops here, so it doesn't walk past or into the
 * enemy and the two don't shove each other about. A move the player ordered
 * goes on. Returns true while that fight is on.
 */
function closeFight(world: World, unit: Unit): boolean {
  if (!unit.target || unit.target === unit.focus) return false;
  // a dead attack target is cleared up first (the focus branch does it)
  if (unit.focus && !(unitById(world, unit.focus)?.hp ?? 0)) return false;
  const target = unitById(world, unit.target);
  if (!target || target.hp <= 0 || dist(unit.x, unit.y, target.x, target.y) > THREAT.stand || !canHit(world, unit, target)) return false;
  if (unit.chasing) {
    if (unit.moving) stopHere(unit);
    unit.chasing = 0;
  }
  return true;
}

/** Pursue, idle: close in on the nearest hostile the squad can see. Returns true if it set off. */
function closeOnNearest(world: World, unit: Unit): boolean {
  let best: Unit | null = null;
  let bd = Infinity;
  for (const hostile of world.units) {
    if (hostile.kind !== HOSTILE || hostile.hp <= 0) continue;
    const distance = dist(unit.x, unit.y, hostile.x, hostile.y);
    if (distance < bd && squadSees(world, unit, hostile)) {
      best = hostile;
      bd = distance;
    }
  }
  if (!best) return false;
  chasePoint(world, unit, best.x, best.y);
  return unit.moving;
}

/** The nearest enemy shooting at the unit, if any. */
function attackerOf(world: World, unit: Unit): Unit | null {
  let best: Unit | null = null;
  let bd = Infinity;
  for (const foe of world.units) {
    if (foe.target !== unit.id || foe.hp <= 0 || !isEnemy(world, unit, foe)) continue;
    const distance = dist(unit.x, unit.y, foe.x, foe.y);
    if (distance < bd) {
      best = foe;
      bd = distance;
    }
  }
  return best;
}

/**
 * The fight is over (no target, no hit taken and no shot fired for
 * BACK_TO_POST.calm ticks): walk back to where the player last put the agent.
 * Walking back counts as a chase, so a fresh target in reach stops it.
 */
export function backToPost(world: World, unit: Unit): void {
  if (unit.loot.length || unit.pickup || unit.target) return;
  if ((unit.hurtTick >= 0 && world.tick - unit.hurtTick <= BACK_TO_POST.calm) || world.tick - unit.busyTick <= BACK_TO_POST.calm) return;
  if (dist(unit.x, unit.y, unit.postX, unit.postY) <= BACK_TO_POST.slack) return;
  chasePoint(world, unit, unit.postX, unit.postY);
}

/**
 * Squad link: an idle agent with no shot of its own moves up on the enemy that
 * a squadmate nearby is shooting at or being shot by, until it has a shot too.
 * Pursue goes as far as it takes; Engage only to a spot near its post (the
 * stance's leash), and stays put if there is none. Covert never does. Location
 * orders and train trips keep an agent where it was told to be.
 */
export function assistThink(world: World, unit: Unit): boolean {
  const reach = SQUAD_LINK.radius;
  if (reach <= 0 || unit.duty || unit.weapon < 0) return false;
  if (!STANCES[unit.stance].fireAtWill) return false;
  let best: Unit | null = null;
  let bd = Infinity;
  const consider = (enemy: Unit | undefined): void => {
    if (!enemy || enemy.hp <= 0 || enemy.ride || !isEnemy(world, unit, enemy)) return;
    const distance = dist(unit.x, unit.y, enemy.x, enemy.y);
    if (distance < bd) {
      best = enemy;
      bd = distance;
    }
  };
  for (const agent of world.units) {
    if (agent.kind !== AGENT || agent === unit || agent.hp <= 0 || dist(agent.x, agent.y, unit.x, unit.y) > reach) continue;
    const busy = world.tick - agent.busyTick <= SQUAD_LINK.recent;
    const hit = world.tick - agent.hurtTick <= SQUAD_LINK.recent;
    if (!busy && !hit) continue;
    if (busy && agent.target) consider(unitById(world, agent.target));
    if (hit) for (const foe of world.units) if (foe.target === agent.id && foe.kind !== AGENT) consider(foe);
  }
  if (!best) return false;
  const foe: Unit = best;
  const leash = STANCES[unit.stance].leash;
  if (leash > 0) return seekShot(world, unit, foe, leash);
  chasePoint(world, unit, foe.x, foe.y);
  return unit.chasing === 1;
}
