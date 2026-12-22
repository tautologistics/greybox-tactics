// SPDX-License-Identifier: Apache-2.0
// Fighting: choosing a target, firing (bursts, cooldowns, suppression),
// damage, and the tick's combat pass for everyone who carries a gun.

import { lassoBusy } from './lasso.ts';
import { AIM, CARRY_AWAY, CARRY_LOW, CARRY_UP, CLIMB_SETTLE, DUTY, ENEMY_RAMP, FIGHT_PACE, GUN_NOISE_MERGE, MIN_CHANCE, MISS, NERVE, POLICE_CROWD, POLICE_HEAT, POLICE_RESPONSE, REPICK_TICKS, SQUAD_LINK, STANCES, SUPPRESS, SWITCH_TICKS, THREAT, TOPUP_AFTER, WEAPONS } from '#theme/content/combat.ts';
import { RAIL_RIDE, VEHICLE } from '#theme/content/vehicles.ts';
import { agentSight, alertGroup, hearShot } from './awareness.ts';
import { carDamage } from './carDamage.ts';
import { addEvent } from './civilians.ts';
import { coverAgainst, damageAt, hitChance, rangeAt } from './cover.ts';
import { canHit, fireClear, fireLean, floorOf, isEnemy, lookOutLine, missStops, viewBonus } from './lineOfFire.ts';
import { bestWeapon, dropWeapons, longestReach, startReload, topUp } from './loadout.ts';
import { TILE, tileOf } from './map.ts';
import { ONE, dist, idiv, normalize, turnToward } from './math.ts';
import { inView, sees } from './sight.ts';
import { inZone, zoneTarget } from './mission.ts';
import { lookFor, peekEvery, pinned } from './nerve.ts';
import { addWantedPts, earnWanted, noteAttack, policeHoldsFire } from './police.ts';
import { stopHere } from './riding.ts';
import { nextInt } from './rng.ts';
import { unitById } from './spawning.ts';
import { spotClear } from './squad.ts';
import { trainState } from './transit.ts';
import { AGENT, CIVILIAN, DUTY_FIRE, DUTY_GUARD, HOSTILE, POLICE, TICK_HZ, type Unit, climbing, typeOf } from './unit.ts';
import { onCar, vehicleById } from './vehicle.ts';
import type { World } from './worldState.ts';

/** How far this unit picks out someone to shoot at: its type's sight (an agent's own,
 *  with its sight stat) plus the extra a roof gives. */
export function shootSight(world: World, unit: Unit): number {
  const own = unit.kind === AGENT ? agentSight(unit) : typeOf(unit.kind).spot;
  return own + viewBonus(floorOf(world, unit)) * TILE;
}

/**
 * The unit can tell where the target is, so it may choose it: the target is aiming at
 * it (the muzzle gives it away), or within its sight, or, for an agent, within the sight
 * of a squadmate inside the squad link (it calls the target out). The caller has already
 * checked the line of fire. Without this, a long gun could choose targets past anyone's
 * sight. Stance and recognition are left to isEnemy.
 */
export function seesToShoot(world: World, unit: Unit, target: Unit, distance: number): boolean {
  // one aiming at it gives itself away; else it must be in sight and in view
  if (target.target === unit.id || (distance <= shootSight(world, unit) && inView(unit, target.x, target.y))) return true;
  if (unit.kind !== AGENT || SQUAD_LINK.radius <= 0) return false;
  for (const mate of world.units) {
    if (mate.kind !== AGENT || mate === unit || mate.hp <= 0 || mate.ride || dist(mate.x, mate.y, unit.x, unit.y) > SQUAD_LINK.radius) continue;
    if (dist(mate.x, mate.y, target.x, target.y) <= shootSight(world, mate) && sees(world, mate, target)) return true;
  }
  return false;
}

export function pickTarget(world: World, unit: Unit): Unit | null {
  if ((unit.kind === HOSTILE || unit.kind === POLICE) && !unit.alert) return null;
  if (unit.kind === AGENT && unit.duty === DUTY_FIRE) return zoneTarget(world, unit);
  let zoneOnly = false;
  if (unit.kind === AGENT && !unit.focus && !STANCES[unit.stance].fireAtWill) {
    // covert: hold fire even when shot at (Chris, 2026-12-14: a covert agent
    // never answers fire or breaks cover on its own), except at enemies inside
    // an area you were told to guard
    if (unit.duty !== DUTY_GUARD) return null;
    zoneOnly = true;
  }
  if (unit.focus) {
    const other = unitById(world, unit.focus);
    if (other && canHit(world, unit, other)) {
      // the order holds unless an enemy close by outweighs it (Chris,
      // 2026-12-18: nearness is part of the calculation, not a hard rule);
      // Covert fires at the ordered target only
      if (unit.kind === AGENT && !STANCES[unit.stance].fireAtWill) return other;
      const rival = nearRival(world, unit, other);
      if (rival) {
        if (rival.id !== unit.target) unit.picked = world.tick;
        return rival;
      }
      return other;
    }
    // covert with an attack order: the order is the only licence to fire, so
    // while the ordered target can't be hit, nobody else gets shot either
    if (unit.kind === AGENT && !STANCES[unit.stance].fireAtWill) return null;
  }
  // keep shooting the same target between re-evaluations (once a second) so fire doesn't flicker
  if (unit.target && world.tick - unit.picked < REPICK_TICKS) {
    const foe = unitById(world, unit.target);
    if (foe && canHit(world, unit, foe)) return foe;
  }
  unit.picked = world.tick;
  const tactics = typeOf(unit.kind).tactics;
  let best: Unit | null = null;
  let bs = -Infinity;
  const range = longestReach(unit);
  for (const target of world.units) {
    if (target.hp <= 0 || !isEnemy(world, unit, target) || (zoneOnly && !inZone(unit, target))) continue;
    const distance = dist(unit.x, unit.y, target.x, target.y);
    if (distance > rangeAt(world, unit, target, range) || !fireClear(world, unit, target) || !seesToShoot(world, unit, target, distance)) continue;
    const score = targetScore(tactics, target, unit, distance);
    if (score > bs) {
      best = target;
      bs = score;
    }
  }
  return best;
}

/** A candidate's score: tactics x threat (nearness included) less
 *  (100 - tactics) x distance (mm) / 10. */
function targetScore(tactics: number, target: Unit, unit: Unit, distance: number): number {
  return tactics * nearThreat(threatPosedBy(target, unit), distance) - idiv((100 - tactics) * distance, 10);
}

/** Threat raised for nearness: within THREAT.near mm it grows steadily, up to
 *  1 + THREAT.nearMul times at point blank. Someone close is harder to miss,
 *  and harder for them to miss you. */
export function nearThreat(threat: number, distance: number): number {
  if (distance >= THREAT.near) return threat;
  return threat + idiv(threat * THREAT.nearMul * (THREAT.near - distance), THREAT.near);
}

/** While an attack order's target can be hit: an enemy within THREAT.near
 *  that the unit could shoot now whose score beats the ordered target's, with
 *  the order adding THREAT.order % to that target's threat. Null if none. */
function nearRival(world: World, unit: Unit, ordered: Unit): Unit | null {
  const tactics = typeOf(unit.kind).tactics;
  const od = dist(unit.x, unit.y, ordered.x, ordered.y);
  let bs = tactics * nearThreat(idiv(threatPosedBy(ordered, unit) * (100 + THREAT.order), 100), od) - idiv((100 - tactics) * od, 10);
  let best: Unit | null = null;
  const range = longestReach(unit);
  for (const target of world.units) {
    if (target === ordered || target.hp <= 0) continue;
    const dx = target.x - unit.x;
    const dy = target.y - unit.y;
    if (dx > THREAT.near || dx < -THREAT.near || dy > THREAT.near || dy < -THREAT.near) continue;
    const distance = dist(unit.x, unit.y, target.x, target.y);
    if (distance >= THREAT.near || !isEnemy(world, unit, target) || distance > rangeAt(world, unit, target, range) || !fireClear(world, unit, target) || !seesToShoot(world, unit, target, distance)) continue;
    const score = targetScore(tactics, target, unit, distance);
    if (score > bs) {
      best = target;
      bs = score;
    }
  }
  return best;
}

/** How dangerous the target is to the unit: firepower per second, more if it is shooting at the unit
 *  or nearly dead (one more hit removes its gun from the fight). */
export function threatPosedBy(target: Unit, unit: Unit): number {
  if (target.weapon < 0) return 0;
  const wk = WEAPONS[target.weapon];
  // damage x shots a second x 100: 2175 (long rifle) to 18000 (machine pistol) with the built-in table
  let threat = idiv(damageAt(wk, dist(target.x, target.y, unit.x, unit.y)) * wk.rate * THREAT.mul, THREAT.div);
  if (target.target === unit.id) threat += idiv(threat, THREAT.onMe);
  if (target.hp * THREAT.hurtBelow < target.maxHp) threat += idiv(threat, THREAT.hurt);
  return threat;
}

/** Ticks a minute. */
const TICKS_A_MINUTE = 60 * TICK_HZ;

/** The gap from one shot to the next, in thousandths of a tick: the gun's
 *  rate (shots a minute) with FIGHT_PACE.rate applied. */
export function shotGap(wk: { rate: number }): number {
  return idiv(TICKS_A_MINUTE * 1000 * 100, Math.max(1, wk.rate * FIGHT_PACE.rate));
}

/** Set the unit's cooldown so its next shot comes one shot gap after this
 *  one. Gaps come in whole ticks; the part of a tick left over is carried to
 *  the next gap, so 1.25 ticks fires 1, 1, 1, 2 ticks apart. A unit acts on
 *  the tick after its cooldown reaches zero (see resolveCombat), so a gap of
 *  n ticks is a cooldown of n - 1. At most one shot a tick (1200 a minute). */
export function startShotGap(unit: Unit, wk: { rate: number }): void {
  const total = shotGap(wk) + unit.shotCarry;
  const ticks = Math.max(1, idiv(total, 1000));
  unit.shotCarry = Math.max(0, total - ticks * 1000);
  unit.cooldown = ticks - 1;
}

/** Suppression a shot adds: slower fire adds more per shot, so a burst still
 *  pins a target as hard per second whatever FIGHT_PACE.rate is. */
export function shotSuppress(wk: { suppress: number }): number {
  return idiv(wk.suppress * 100, Math.max(1, FIGHT_PACE.rate));
}

/** Enemy toughness and damage percent at this world's mission number (ENEMY_RAMP). */
export function enemyRamp(world: World): { toughness: number; damage: number } {
  const lv = world.opts.level ?? 0;
  if (lv <= 0) return { toughness: 100, damage: 100 };
  const up = (lv - 1) * ENEMY_RAMP.step;
  return {
    toughness: Math.max(ENEMY_RAMP.min, Math.min(ENEMY_RAMP.max, ENEMY_RAMP.toughness + up)),
    damage: Math.max(ENEMY_RAMP.min, Math.min(ENEMY_RAMP.max, ENEMY_RAMP.damage + up)),
  };
}

/** Hundredths of a hit point a weapon hit takes, with FIGHT_PACE applied
 *  (toughness only for fighters) and the mission's enemy ramp (enemies'
 *  toughness, their hits on agents). Kept in hundredths so a light, fast gun's
 *  small hits add up exactly (see woundFrom) instead of each rounding to 1. */
export function hitDamage(world: World, wk: { damage: number; effective: number; range: number; farDamage: number }, target: Unit, src: Unit): number {
  let damage = damageAt(wk, dist(src.x, src.y, target.x, target.y)) * FIGHT_PACE.damage;
  const ramp = enemyRamp(world);
  if (target.kind === AGENT) {
    damage = idiv(damage * 100, Math.max(1, idiv(FIGHT_PACE.toughness * FIGHT_PACE.agents, 100)));
    if (src.kind === HOSTILE || src.kind === POLICE) damage = idiv(damage * ramp.damage, 100);
  } else if (target.kind === HOSTILE || target.kind === POLICE) {
    damage = idiv(damage * 100, Math.max(1, FIGHT_PACE.toughness));
    if (src.kind === AGENT) damage = idiv(damage * 100, Math.max(1, ramp.toughness));
  }
  return Math.max(0, damage);
}

/**
 * Burst guard: gunfire landing faster than a fighter can take it (several guns
 * on one target, a lucky run of hits) loses most of its bite past FIGHT_PACE.burst
 * percent of their health in one short span, as if they dived for cover. Focus fire
 * still wins, but a full-health fighter goes down in a couple of seconds only
 * in rare cases. Works in hundredths of a hit point, as hitDamage gives them.
 */
export function burstGuard(world: World, target: Unit, dmg: number): number {
  if (target.kind !== AGENT && target.kind !== HOSTILE && target.kind !== POLICE) return dmg;
  if (world.tick - target.burstT >= FIGHT_PACE.span) {
    target.burstT = world.tick;
    target.burst = 0;
  }
  const cap = target.maxHp * (target.kind === AGENT ? FIGHT_PACE.burst : FIGHT_PACE.burstOthers);
  const free = Math.max(0, Math.min(dmg, cap - target.burst));
  const over = dmg - free;
  target.burst += dmg;
  return free + idiv(over * FIGHT_PACE.burstCut, 100);
}

/** Whole hit points from a hit's hundredths: the part of a point left over
 *  waits on the target (hurtCarry) for its next hit, so small hits add up. */
export function woundFrom(target: Unit, hundredths: number): number {
  const total = hundredths + target.hurtCarry;
  const whole = idiv(total, 100);
  target.hurtCarry = total - whole * 100;
  return whole;
}

export function applyDamage(world: World, target: Unit, src: Unit, dmg: number): void {
  // aboard a train: the carriage stops most of it (and takes no harm)
  if (target.ride < 0 && dmg > 0) dmg = Math.max(1, idiv(dmg * RAIL_RIDE.passThrough, 100));
  if (target.ride > 0) {
    // the car takes most of it
    const car = vehicleById(world, target.ride);
    if (car && !car.wreck) {
      const pass = idiv(dmg * VEHICLE.passThrough, 100);
      carDamage(world, car, dmg - pass, src);
      dmg = pass;
    }
  }
  target.hp = Math.max(0, target.hp - dmg);
  target.hurtTick = world.tick;
  if (target.kind === AGENT) world.squadHurtTick = world.tick;
  if (target.kind === HOSTILE || target.kind === POLICE) alertGroup(world, target.group, src.x, src.y, src.kind === AGENT, true);
  if (target.kind === POLICE && src.kind !== POLICE) src.wanted = world.tick + POLICE_RESPONSE.wanted;
  if (src.kind === AGENT && world.opts.police) earnWanted(world, target);
  if (target.hp === 0) {
    stopHere(target);
    target.target = 0;
    target.focus = 0;
    target.chasing = 0;
    target.pickup = 0;
    dropWeapons(world, target);
  }
}

/** Where a miss stops (missStops writes it; read straight after). */
const missEnd = { x: 0, y: 0 };

export function shoot(world: World, unit: Unit, target: Unit, penalty = 0): void {
  const wk = WEAPONS[unit.weapon];
  // the muzzle has walked up through a run of fire; `penalty` points off (turn play's overwatch)
  let chance = Math.max(MIN_CHANCE, hitChance(world, unit, target) - idiv(unit.climbed, 10) - penalty);
  if (unit.ride > 0) {
    const car = vehicleById(world, unit.ride);
    if (car && car.speed > 0) chance = idiv(chance * VEHICLE.driveBy, 100);
  } else if (unit.ride < 0) {
    const train = trainState(world.map, -unit.ride - 1, world.tick);
    if (train && train.stop < 0) chance = idiv(chance * RAIL_RIDE.rideBy, 100);
  }
  const hit = nextInt(world.rng, 100) < chance;
  startShotGap(unit, wk);
  unit.climbed += wk.climb * 10;
  unit.ammo[unit.weapon]--;
  unit.busyTick = world.tick;
  noteAttack(world, unit, target.kind === POLICE);
  if (target.kind === POLICE) addWantedPts(world, unit, POLICE_HEAT.shotOfficer);
  // the round leaves from where the gun is and goes to where the target's body
  // is: either leaning out, if that is how the line is clear
  fireClear(world, unit, target);
  const lx = fireLean.tx;
  const ly = fireLean.ty;
  let x1 = target.x + lx;
  let y1 = target.y + ly;
  const x0 = unit.x + fireLean.x;
  const y0 = unit.y + fireLean.y;
  if (!hit) {
    x1 += nextInt(world.rng, 2 * MISS.scatter + 1) - MISS.scatter;
    y1 += nextInt(world.rng, 2 * MISS.scatter + 1) - MISS.scatter;
    // on the street a miss stops in the pillar, wall or crate it flies into
    if (!unit.layer && !target.layer && unit.ride >= 0 && target.ride >= 0) {
      missStops(world.map, x0, y0, x1, y1, missEnd);
      x1 = missEnd.x;
      y1 = missEnd.y;
    }
  }
  world.shots.push({ tick: world.tick, from: unit.id, to: target.id, x0, y0, x1, y1, lx, ly, hit: hit ? 1 : 0, weapon: unit.weapon });
  // fired leaning out: it stays out till the next shot is due, and a moment
  // more; fired standing: it isn't leaning
  if (fireLean.x || fireLean.y) {
    unit.outUntil = world.tick + unit.cooldown + NERVE.linger;
    unit.outX = fireLean.x;
    unit.outY = fireLean.y;
  } else unit.outUntil = 0;
  target.supp = Math.min(SUPPRESS.max, target.supp + shotSuppress(wk));
  if (hit) applyDamage(world, target, unit, woundFrom(target, burstGuard(world, target, hitDamage(world, wk, target, unit))));
  else {
    // a near miss tells gangs and police alike where the shooter is
    if (target.kind === HOSTILE || target.kind === POLICE) alertGroup(world, target.group, unit.x, unit.y, unit.kind === AGENT, true);
    // a stray round that lands on a car dents it
    for (const otherCar of world.vehicles) {
      if (otherCar.wreck || otherCar.id === unit.ride || !onCar(otherCar, x1, y1, MISS.carHit)) continue;
      carDamage(world, otherCar, damageAt(wk, dist(unit.x, unit.y, x1, y1)), unit);
      break;
    }
  }
  gunNoise(world, unit);
  hearShot(world, unit);
}

/** Fire here with nothing to aim at: put a round into the spot. Rattles and
 *  alerts anyone near where it lands. False if no carried gun can reach it. */
export function fireAtSpot(world: World, unit: Unit): boolean {
  if (!spotClear(world, unit, unit.dutyX, unit.dutyY)) return false;
  const distance = dist(unit.x, unit.y, unit.dutyX, unit.dutyY);
  if (WEAPONS[unit.weapon].range < distance) {
    // draw a gun that reaches, the fullest first
    let weapon = -1;
    for (const carried of unit.inv) if (WEAPONS[carried].range >= distance && (weapon < 0 || unit.ammo[carried] > unit.ammo[weapon])) weapon = carried;
    if (weapon < 0) return false;
    unit.weapon = weapon;
    unit.cooldown = SWITCH_TICKS;
    return true;
  }
  if (unit.ammo[unit.weapon] <= 0) {
    startReload(unit, unit.weapon);
    return true;
  }
  // the gun has to be up and swung onto the spot first (carryStep)
  if (!bearsOn(unit, unit.dutyX, unit.dutyY)) {
    unit.busyTick = world.tick;
    return true;
  }
  const wk = WEAPONS[unit.weapon];
  startShotGap(unit, wk);
  unit.ammo[unit.weapon]--;
  unit.busyTick = world.tick;
  const sc = DUTY.splash;
  const x1 = unit.dutyX + nextInt(world.rng, sc + 1) - (sc >> 1);
  const y1 = unit.dutyY + nextInt(world.rng, sc + 1) - (sc >> 1);
  world.shots.push({ tick: world.tick, from: unit.id, to: 0, x0: unit.x, y0: unit.y, x1, y1, lx: 0, ly: 0, hit: 0, weapon: unit.weapon });
  let onPolice = false;
  for (const other of world.units) {
    if (other.hp <= 0 || (other.kind !== HOSTILE && other.kind !== POLICE) || dist(other.x, other.y, x1, y1) > sc) continue;
    other.supp = Math.min(SUPPRESS.max, other.supp + shotSuppress(wk));
    if (other.kind === POLICE) onPolice = true;
    alertGroup(world, other.group, unit.x, unit.y);
  }
  noteAttack(world, unit, onPolice);
  if (onPolice) addWantedPts(world, unit, POLICE_HEAT.shotOfficer);
  // Fire here on a car: rounds that land on it wear it down until it burns
  for (const car of world.vehicles) {
    if (car.wreck || car.id === unit.ride || !onCar(car, x1, y1, sc >> 1)) continue;
    carDamage(world, car, damageAt(wk, dist(unit.x, unit.y, x1, y1)), unit);
    break;
  }
  gunNoise(world, unit);
  return true;
}

/** Someone down who a paramedic should see to: hurt civilians and officers, and the dead (not agents). */
export function casualty(unit: Unit): boolean {
  if (unit.kind === AGENT || unit.tended || unit.ride || unit.job) return false;
  if (unit.hp <= 0) return true;
  return (unit.kind === CIVILIAN || unit.kind === POLICE) && unit.hp < unit.maxHp;
}

/** One gunfire event per burst and place, not one per shot. */
export function gunNoise(world: World, unit: Unit): void {
  const wk = WEAPONS[unit.weapon];
  if (wk.noise >= 0) {
    // one gunfire event per burst and place, not one per shot
    for (const inc of world.incidents) {
      if (inc.kind === wk.noise && world.tick - inc.tick < GUN_NOISE_MERGE.ticks && dist(inc.x, inc.y, unit.x, unit.y) < GUN_NOISE_MERGE.reach) return;
    }
    addEvent(world, wk.noise, unit.x, unit.y, unit.kind !== POLICE);
  }
}

/**
 * Behind cover with no shot: now and then (more often the bolder it is) lean
 * out towards the nearest foe it could trade shots with if that foe showed
 * itself, and stay out a while (longer the bolder). Out, it can be hit; that
 * is what lets two fighters behind cover start a fight. Not while moving,
 * reloading, pinned down or off the street; Covert agents never look out.
 */
export function lookOut(world: World, unit: Unit): void {
  if (unit.moving || unit.reloading || unit.layer || unit.ride || unit.weapon < 0 || unit.outUntil > world.tick || pinned(unit)) return;
  if (unit.kind === AGENT ? !unit.focus && !STANCES[unit.stance].fireAtWill : !unit.alert) return;
  if ((world.tick + unit.id) % peekEvery(unit) !== 0) return;
  const reach = longestReach(unit);
  let best: Unit | null = null;
  let bd = Infinity;
  let bx = 0;
  let by = 0;
  for (const foe of world.units) {
    if (foe.hp <= 0 || !isEnemy(world, unit, foe)) continue;
    const distance = dist(unit.x, unit.y, foe.x, foe.y);
    if (distance >= bd || distance > rangeAt(world, unit, foe, reach) || !lookOutLine(world, unit, foe)) continue;
    best = foe;
    bd = distance;
    bx = fireLean.x;
    by = fireLean.y;
  }
  if (!best) return;
  unit.outUntil = world.tick + lookFor(unit);
  unit.outX = bx;
  unit.outY = by;
}

/** How the unit carries its gun with nothing to shoot at: an agent as its
 *  stance says; a gang member or officer put away until alerted, then up. */
export function restCarry(unit: Unit): number {
  if (unit.kind === AGENT) return STANCES[unit.stance].carry;
  return unit.alert ? CARRY_UP : CARRY_AWAY;
}

/** Ticks to bring the gun from one carry to a higher one: from put away the
 *  gun's `draw` (part of it to only reach pointed down), from pointed down AIM.raise. */
export function raiseTicks(wk: { draw: number }, from: number, to: number): number {
  if (from === CARRY_LOW) return AIM.raise;
  return to === CARRY_UP ? wk.draw : Math.max(1, wk.draw - AIM.raise);
}

/** cos and sin of the angle a gun swings in one tick, scaled by ONE: integer
 *  Taylor terms, so every machine gets the same numbers (no engine trig). */
export function swingStep(swing: number): [number, number] {
  // the angle in 1/ONE radians: degrees a second x pi / 180 / ticks a second
  // at most about 50 degrees a tick (1000 a second), where the terms still hold
  const a = Math.min(900, idiv(swing * ONE * 31416, 180 * 10000 * TICK_HZ));
  const a2 = idiv(a * a, ONE);
  const a3 = idiv(a2 * a, ONE);
  const a4 = idiv(a2 * a2, ONE);
  return [ONE - idiv(a2, 2) + idiv(a4, 24), a - idiv(a3, 6)];
}

/** Swing the unit's aim one tick toward (tx, ty) at the gun's swing rate.
 *  True once it points there (within one tick's swing, when it snaps on). */
export function swingAim(unit: Unit, swing: number, tx: number, ty: number): boolean {
  const [bx, by] = normalize(tx - unit.x, ty - unit.y);
  const [c, sn] = swingStep(swing);
  // the short way round; straight behind, by the unit's id
  const [ax, ay, there] = turnToward(unit.aimX, unit.aimY, bx, by, c, sn, unit.id % 2 === 0);
  unit.aimX = ax;
  unit.aimY = ay;
  return there;
}

/**
 * Each tick, before the cooldown: bring the gun up, or put it back down, and
 * swing it toward what the unit means to shoot. Wanting to shoot (a target, or
 * a Fire here spot) means up; otherwise the stance's or side's carry, lowered
 * only after AIM.lower ticks with no target or shot. A gun coming up starts
 * pointing the way the unit faces.
 */
function carryStep(world: World, unit: Unit): void {
  const wk = WEAPONS[unit.weapon];
  const foe = unit.target ? unitById(world, unit.target) : undefined;
  const aimAt = foe && foe.hp > 0 ? foe : null;
  const spot = !aimAt && unit.kind === AGENT && unit.duty === DUTY_FIRE;
  const want = aimAt || spot ? CARRY_UP : restCarry(unit);
  if (unit.carry < want) {
    if (!unit.raising || unit.raiseTo !== want) {
      unit.raising = raiseTicks(wk, unit.carry, want);
      unit.raiseTo = want;
    }
    if (--unit.raising <= 0) {
      unit.raising = 0;
      unit.carry = want;
      if (want === CARRY_UP) {
        // it comes up pointing where the unit looks (round the corner it is watching)
        unit.aimX = unit.lookX || unit.lookY ? unit.lookX : unit.fx;
        unit.aimY = unit.lookX || unit.lookY ? unit.lookY : unit.fy;
      }
    }
  } else {
    unit.raising = 0;
    if (unit.carry > want && world.tick - unit.busyTick >= AIM.lower) unit.carry = want;
  }
  if (unit.carry !== CARRY_UP) return;
  if (!aimAt && !spot) {
    // nothing to shoot at: the gun points where the unit looks (look.ts)
    unit.aimX = unit.lookX || unit.lookY ? unit.lookX : unit.fx;
    unit.aimY = unit.lookX || unit.lookY ? unit.lookY : unit.fy;
    return;
  }
  if (aimAt) swingAim(unit, wk.swing, aimAt.x, aimAt.y);
  else swingAim(unit, wk.swing, unit.dutyX, unit.dutyY);
  // standing, the body turns with the gun
  if (!unit.moving || unit.hold) {
    unit.fx = unit.aimX;
    unit.fy = unit.aimY;
  }
}

/** The gun is up and points at (tx, ty): it can fire. */
export function bearsOn(unit: Unit, tx: number, ty: number): boolean {
  if (unit.carry !== CARRY_UP) return false;
  const [bx, by] = normalize(tx - unit.x, ty - unit.y);
  return unit.aimX === bx && unit.aimY === by;
}

/** Ticks a shot record is kept, for the drawing (tracers, flashes, hit reactions) to find it:
 *  engine bookkeeping, not a design number. */
const SHOT_KEEP = 6;
/** A unit topping up a spare gun looks for a target every this many ticks (spread by unit id), not
 *  every tick: a work budget. */
const TOPUP_LOOK_EVERY = 10;

export function resolveCombat(world: World): void {
  if (world.shots.length) world.shots = world.shots.filter((shot) => world.tick - shot.tick < SHOT_KEEP);
  for (const unit of world.units) {
    // suppression wears off, except while dazed by a flashbang (FLASH)
    if (unit.climbed) unit.climbed -= Math.max(1, idiv(unit.climbed * CLIMB_SETTLE, 100));
    if (unit.dazed > 0) unit.dazed--;
    else if (unit.supp) unit.supp = Math.max(0, unit.supp - SUPPRESS.decay);
    // back into cover: on the move, reloading, pinned down, dead or off the street
    if (unit.outUntil && (unit.moving || unit.reloading || unit.hp <= 0 || unit.layer || unit.ride || pinned(unit))) unit.outUntil = 0;
    if (unit.hp <= 0 || unit.weapon < 0) continue;
    carryStep(world, unit);
    if (unit.cooldown > 0) {
      unit.cooldown--;
      if (unit.cooldown === 0 && unit.reloading) {
        unit.ammo[unit.reloading - 1] = WEAPONS[unit.reloading - 1].mag;
        unit.reloading = 0;
      }
      // a top-up of a spare gun stops when a fight starts
      if (unit.reloading && unit.reloading - 1 !== unit.weapon && (world.tick + unit.id) % TOPUP_LOOK_EVERY === 0 && pickTarget(world, unit)) {
        unit.cooldown = 0;
        unit.reloading = 0;
      }
      continue;
    }
    // dazed by a flashbang (can't see to aim) or climbing (hands full): no
    // target and no shot; stopped on a fire escape's platform it can shoot
    if (unit.dazed > 0 || climbing(unit) || unit.tether || lassoBusy(unit)) {
      unit.target = 0;
      continue;
    }
    const target = pickTarget(world, unit);
    unit.target = target ? target.id : 0;
    unit.cover = target && !unit.moving ? coverAgainst(world.map, tileOf(unit.x), tileOf(unit.y), tileOf(target.x), tileOf(target.y)) : 0;
    if (!target) {
      if (unit.duty === DUTY_FIRE && unit.kind === AGENT && fireAtSpot(world, unit)) continue;
      lookOut(world, unit);
      if (world.tick - unit.busyTick >= TOPUP_AFTER) topUp(unit);
      continue;
    }
    unit.busyTick = world.tick;
    const weapon = unit.inv.length > 1 ? bestWeapon(world, unit, target) : unit.weapon;
    if (unit.ammo[unit.weapon] <= 0 && (weapon < 0 || weapon === unit.weapon)) {
      // hand gun empty and no loaded gun that reaches: reload (else draw that gun)
      startReload(unit, unit.weapon);
      continue;
    }
    if (weapon >= 0 && weapon !== unit.weapon) {
      // swapping guns takes a moment
      unit.weapon = weapon;
      unit.cooldown = SWITCH_TICKS;
      continue;
    }
    const distance = dist(unit.x, unit.y, target.x, target.y);
    if (rangeAt(world, unit, target, WEAPONS[unit.weapon].range) < distance) {
      // the gun in hand doesn't reach and no loaded one does: draw an empty
      // one that reaches, so it gets reloaded instead of the unit standing idle
      if (weapon < 0) {
        const reaches = unit.inv.find((carried) => carried !== unit.weapon && rangeAt(world, unit, target, WEAPONS[carried].range) >= distance);
        if (reaches !== undefined) {
          unit.weapon = reaches;
          unit.cooldown = SWITCH_TICKS;
        }
      }
      continue;
    }
    // police hold back from shooting near bystanders; gangs don't
    if (unit.kind === POLICE && policeHoldsFire(world, unit, target)) {
      unit.cooldown = POLICE_CROWD.pause;
      continue;
    }
    // the gun has to be up and swung onto the target first (carryStep, next tick)
    if (!bearsOn(unit, target.x, target.y)) continue;
    shoot(world, unit, target);
  }
}
