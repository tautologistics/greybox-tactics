// Fighting: choosing a target, firing (bursts, cooldowns, suppression),
// damage, and the tick's combat pass for everyone who carries a gun.

import { DUTY, ENEMY_RAMP, FIGHT_PACE, POLICE_RESPONSE, STANCES, SUPPRESS, SWITCH_TICKS, TOPUP_AFTER, WEAPONS } from '../content/combat.ts';
import { RAIL_RIDE, VEHICLE } from '../content/vehicles.ts';
import { alertGroup, hearShot } from './awareness.ts';
import { carDamage } from './carDamage.ts';
import { addEvent } from './civilians.ts';
import { coverAgainst, hitChance, rangeAt } from './cover.ts';
import { canHit, fireClear, isEnemy } from './lineOfFire.ts';
import { bestWeapon, dropWeapons, reach, startReload, topUp } from './loadout.ts';
import { tileOf } from './map.ts';
import { dist, idiv, normalize } from './math.ts';
import { inZone, zoneTarget } from './mission.ts';
import { earnWanted } from './police.ts';
import { stopHere } from './riding.ts';
import { nextInt } from './rng.ts';
import { unitById } from './spawning.ts';
import { spotClear } from './squad.ts';
import { trainState } from './transit.ts';
import { AGENT, CIVILIAN, DUTY_FIRE, DUTY_GUARD, HOSTILE, POLICE, type Unit, typeOf } from './unit.ts';
import { onCar, vehicleById } from './vehicle.ts';
import type { World } from './worldState.ts';

export function pickTarget(w: World, u: Unit): Unit | null {
  if ((u.kind === HOSTILE || u.kind === POLICE) && !u.alert) return null;
  if (u.kind === AGENT && u.duty === DUTY_FIRE) return zoneTarget(w, u);
  let zoneOnly = false;
  if (u.kind === AGENT && !u.focus && !STANCES[u.stance].fireAtWill) {
    // covert: hold fire unless the squad has been shot at in the last 10 s,
    // except at enemies inside an area you were told to guard
    if (w.squadHurtTick < 0 || w.tick - w.squadHurtTick > 200) {
      if (u.duty !== DUTY_GUARD) return null;
      zoneOnly = true;
    }
  }
  if (u.focus) {
    const f = unitById(w, u.focus);
    if (f && canHit(w, u, f)) return f;
  }
  // keep shooting the same target between re-evaluations so fire doesn't flicker
  if (u.target && (w.tick + u.id) % 20 !== 0) {
    const t = unitById(w, u.target);
    if (t && canHit(w, u, t)) return t;
  }
  const tactics = typeOf(u.kind).tactics;
  let best: Unit | null = null;
  let bs = -Infinity;
  const range = reach(u);
  for (const t of w.units) {
    if (t.hp <= 0 || !isEnemy(w, u, t) || (zoneOnly && !inZone(u, t))) continue;
    const d = dist(u.x, u.y, t.x, t.y);
    if (d > rangeAt(w, u, t, range) || !fireClear(w, u, t)) continue;
    const s = tactics * threat(t, u) - idiv((100 - tactics) * d, 10);
    if (s > bs) {
      best = t;
      bs = s;
    }
  }
  return best;
}

/** How dangerous t is to u: firepower per second, more if it is shooting at u
 *  or nearly dead (one more hit removes its gun from the fight). */
export function threat(t: Unit, u: Unit): number {
  if (t.weapon < 0) return 0;
  const wk = WEAPONS[t.weapon];
  let v = idiv(wk.damage * 2000, wk.cooldown); // ~1500-2300
  if (t.target === u.id) v += idiv(v, 2);
  if (t.hp * 3 < t.maxHp) v += idiv(v, 3);
  return v;
}

/** Ticks until the next shot, with FIGHT_PACE.rate applied. */
export function gunCooldown(wk: { cooldown: number }): number {
  return Math.max(1, idiv(wk.cooldown * 100, Math.max(1, FIGHT_PACE.rate)));
}

/** Suppression a shot adds: slower fire adds more per shot, so a burst still
 *  pins a target as hard per second whatever FIGHT_PACE.rate is. */
export function shotSuppress(wk: { suppress: number }): number {
  return idiv(wk.suppress * 100, Math.max(1, FIGHT_PACE.rate));
}

/** Enemy toughness and damage percent at this world's mission number (ENEMY_RAMP). */
export function enemyRamp(w: World): { toughness: number; damage: number } {
  const lv = w.opts.level ?? 0;
  if (lv <= 0) return { toughness: 100, damage: 100 };
  const up = (lv - 1) * ENEMY_RAMP.step;
  return {
    toughness: Math.max(10, Math.min(ENEMY_RAMP.max, ENEMY_RAMP.toughness + up)),
    damage: Math.max(10, Math.min(ENEMY_RAMP.max, ENEMY_RAMP.damage + up)),
  };
}

/** Hit points a weapon hit takes, with FIGHT_PACE applied (toughness only for
 *  fighters) and the mission's enemy ramp (enemies' toughness, their hits on agents). */
export function hitDamage(w: World, wk: { damage: number }, t: Unit, src: Unit): number {
  let d = wk.damage * FIGHT_PACE.damage;
  const ramp = enemyRamp(w);
  if (t.kind === AGENT) {
    d = idiv(d, Math.max(1, idiv(FIGHT_PACE.toughness * FIGHT_PACE.agents, 100)));
    if (src.kind === HOSTILE || src.kind === POLICE) d = idiv(d * ramp.damage, 100);
  } else if (t.kind === HOSTILE || t.kind === POLICE) {
    d = idiv(d, Math.max(1, FIGHT_PACE.toughness));
    if (src.kind === AGENT) d = idiv(d * 100, Math.max(1, ramp.toughness));
  } else d = idiv(d, 100);
  return Math.max(1, d);
}

/**
 * Burst guard: gunfire landing faster than a fighter can take it (several guns
 * on one target, a lucky run of hits) loses most of its bite past FIGHT_PACE.burst
 * percent of their health in one short span, as if they dived for cover. Focus fire
 * still wins, but a full-health fighter goes down in a couple of seconds only
 * in rare cases.
 */
export function burstGuard(w: World, t: Unit, dmg: number): number {
  if (t.kind !== AGENT && t.kind !== HOSTILE && t.kind !== POLICE) return dmg;
  if (w.tick - t.burstT >= FIGHT_PACE.span) {
    t.burstT = w.tick;
    t.burst = 0;
  }
  const cap = idiv(t.maxHp * (t.kind === AGENT ? FIGHT_PACE.burst : FIGHT_PACE.burstOthers), 100);
  const free = Math.max(0, Math.min(dmg, cap - t.burst));
  const over = dmg - free;
  t.burst += dmg;
  return Math.max(1, free + idiv(over * FIGHT_PACE.burstCut, 100));
}

export function hurt(w: World, t: Unit, src: Unit, dmg: number): void {
  // aboard a train: the carriage stops most of it (and takes no harm)
  if (t.ride < 0) dmg = Math.max(1, idiv(dmg * RAIL_RIDE.passThrough, 100));
  if (t.ride > 0) {
    // the car takes most of it
    const v = vehicleById(w, t.ride);
    if (v && !v.wreck) {
      const pass = idiv(dmg * VEHICLE.passThrough, 100);
      carDamage(w, v, dmg - pass, src);
      dmg = pass;
    }
  }
  t.hp = Math.max(0, t.hp - dmg);
  t.hurtTick = w.tick;
  if (t.kind === AGENT) w.squadHurtTick = w.tick;
  if (t.kind === HOSTILE || t.kind === POLICE) alertGroup(w, t.group, src.x, src.y, src.kind === AGENT, true);
  if (src.kind === AGENT && w.opts.police) earnWanted(w, t);
  if (t.hp === 0) {
    stopHere(t);
    t.target = 0;
    t.focus = 0;
    t.chasing = 0;
    t.pickup = 0;
    dropWeapons(w, t);
  }
}

export function fire(w: World, u: Unit, t: Unit): void {
  const wk = WEAPONS[u.weapon];
  let chance = hitChance(w, u, t);
  if (u.ride > 0) {
    const car = vehicleById(w, u.ride);
    if (car && car.speed > 0) chance = idiv(chance * VEHICLE.driveBy, 100);
  } else if (u.ride < 0) {
    const t = trainState(w.map, -u.ride - 1, w.tick);
    if (t && t.stop < 0) chance = idiv(chance * RAIL_RIDE.rideBy, 100);
  }
  const hit = nextInt(w.rng, 100) < chance;
  u.cooldown = gunCooldown(wk);
  u.ammo[u.weapon]--;
  u.busyTick = w.tick;
  if (u.kind !== POLICE) u.wanted = w.tick + POLICE_RESPONSE.wanted;
  if (!u.moving || u.hold) [u.fx, u.fy] = normalize(t.x - u.x, t.y - u.y);
  let x1 = t.x;
  let y1 = t.y;
  if (!hit) {
    x1 += nextInt(w.rng, 2401) - 1200;
    y1 += nextInt(w.rng, 2401) - 1200;
  }
  w.shots.push({ tick: w.tick, from: u.id, to: t.id, x0: u.x, y0: u.y, x1, y1, hit: hit ? 1 : 0, weapon: u.weapon });
  t.supp = Math.min(SUPPRESS.max, t.supp + shotSuppress(wk));
  if (hit) hurt(w, t, u, burstGuard(w, t, hitDamage(w, wk, t, u)));
  else {
    if (t.kind === HOSTILE) alertGroup(w, t.group, u.x, u.y, u.kind === AGENT, true);
    // a stray round that lands on a car dents it
    for (const v of w.vehicles) {
      if (v.wreck || v.id === u.ride || !onCar(v, x1, y1, 200)) continue;
      carDamage(w, v, wk.damage, u);
      break;
    }
  }
  gunNoise(w, u);
  hearShot(w, u);
}

/** Fire here with nothing to aim at: put a round into the spot. Rattles and
 *  alerts anyone near where it lands. False if no carried gun can reach it. */
export function fireAtSpot(w: World, u: Unit): boolean {
  if (!spotClear(w, u, u.dutyX, u.dutyY)) return false;
  const d = dist(u.x, u.y, u.dutyX, u.dutyY);
  if (WEAPONS[u.weapon].range < d) {
    // draw a gun that reaches, the fullest first
    let k = -1;
    for (const g of u.inv) if (WEAPONS[g].range >= d && (k < 0 || u.ammo[g] > u.ammo[k])) k = g;
    if (k < 0) return false;
    u.weapon = k;
    u.cooldown = SWITCH_TICKS;
    return true;
  }
  if (u.ammo[u.weapon] <= 0) {
    startReload(u, u.weapon);
    return true;
  }
  const wk = WEAPONS[u.weapon];
  u.cooldown = gunCooldown(wk);
  u.ammo[u.weapon]--;
  u.busyTick = w.tick;
  u.wanted = w.tick + POLICE_RESPONSE.wanted;
  if (!u.moving) [u.fx, u.fy] = normalize(u.dutyX - u.x, u.dutyY - u.y);
  const sc = DUTY.splash;
  const x1 = u.dutyX + nextInt(w.rng, sc + 1) - (sc >> 1);
  const y1 = u.dutyY + nextInt(w.rng, sc + 1) - (sc >> 1);
  w.shots.push({ tick: w.tick, from: u.id, to: 0, x0: u.x, y0: u.y, x1, y1, hit: 0, weapon: u.weapon });
  for (const v of w.units) {
    if (v.hp <= 0 || (v.kind !== HOSTILE && v.kind !== POLICE) || dist(v.x, v.y, x1, y1) > sc) continue;
    v.supp = Math.min(SUPPRESS.max, v.supp + shotSuppress(wk));
    if (v.kind === HOSTILE) alertGroup(w, v.group, u.x, u.y);
  }
  // Fire here on a car: rounds that land on it wear it down until it burns
  for (const v of w.vehicles) {
    if (v.wreck || v.id === u.ride || !onCar(v, x1, y1, sc >> 1)) continue;
    carDamage(w, v, wk.damage, u);
    break;
  }
  gunNoise(w, u);
  return true;
}

// ---------------------------------------------------------------- car damage

/** Someone down who a paramedic should see to: hurt civilians and officers, and the dead (not agents). */
export function casualty(u: Unit): boolean {
  if (u.kind === AGENT || u.tended || u.ride || u.job) return false;
  if (u.hp <= 0) return true;
  return (u.kind === CIVILIAN || u.kind === POLICE) && u.hp < u.maxHp;
}

/** One gunfire event per burst and place, not one per shot. */
export function gunNoise(w: World, u: Unit): void {
  const wk = WEAPONS[u.weapon];
  if (wk.noise >= 0) {
    // one gunfire event per burst and place, not one per shot
    for (const inc of w.incidents) {
      if (inc.kind === wk.noise && w.tick - inc.tick < 30 && dist(inc.x, inc.y, u.x, u.y) < 12000) return;
    }
    addEvent(w, wk.noise, u.x, u.y, u.kind !== POLICE);
  }
}

export function combat(w: World): void {
  if (w.shots.length) w.shots = w.shots.filter((s) => w.tick - s.tick < 6);
  for (const u of w.units) {
    if (u.supp) u.supp = Math.max(0, u.supp - SUPPRESS.decay);
    if (u.hp <= 0 || u.weapon < 0) continue;
    if (u.cooldown > 0) {
      u.cooldown--;
      if (u.cooldown === 0 && u.reloading) {
        u.ammo[u.reloading - 1] = WEAPONS[u.reloading - 1].mag;
        u.reloading = 0;
      }
      // a top-up of a spare gun stops when a fight starts
      if (u.reloading && u.reloading - 1 !== u.weapon && (w.tick + u.id) % 10 === 0 && pickTarget(w, u)) {
        u.cooldown = 0;
        u.reloading = 0;
      }
      continue;
    }
    const t = pickTarget(w, u);
    u.target = t ? t.id : 0;
    u.cover = t && !u.moving ? coverAgainst(w.map, tileOf(u.x), tileOf(u.y), tileOf(t.x), tileOf(t.y)) : 0;
    if (!t) {
      if (u.duty === DUTY_FIRE && u.kind === AGENT && fireAtSpot(w, u)) continue;
      if (w.tick - u.busyTick >= TOPUP_AFTER) topUp(u);
      continue;
    }
    u.busyTick = w.tick;
    const k = u.inv.length > 1 ? bestWeapon(w, u, t) : u.weapon;
    if (u.ammo[u.weapon] <= 0 && (k < 0 || k === u.weapon)) {
      // hand gun empty and no loaded gun that reaches: reload (else draw that gun)
      startReload(u, u.weapon);
      continue;
    }
    if (k >= 0 && k !== u.weapon) {
      // swapping guns takes a moment
      u.weapon = k;
      u.cooldown = SWITCH_TICKS;
      continue;
    }
    if (rangeAt(w, u, t, WEAPONS[u.weapon].range) >= dist(u.x, u.y, t.x, t.y)) fire(w, u, t);
  }
}
