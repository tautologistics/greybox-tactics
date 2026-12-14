// Gang behaviour: patrols, lookouts, growing suspicion of the squad, chasing
// and hunting, calling the rest of the gang, and backup arriving by car.

import { AWARE, GANG, GANG_WORD, HOSTILES_SEEK_COVER, LOOKOUT, PACE, STANCES, SUPPRESS, UNIT_TYPES, ZONE } from '../content/combat.ts';
import { GANG_BACKUP, PAINT_GANG, VEHICLE } from '../content/vehicles.ts';
import { alertGroup, heatOf, watchful } from './awareness.ts';
import { COVERT, seekCover } from './cover.ts';
import { crewCar } from './emergency.ts';
import { canHit, clearLine, floorOf, viewBonus } from './lineOfFire.ts';
import { TILE, isBlocked, isRoad, tileCenter, tileOf } from './map.ts';
import { ONE, dist, idiv, normalize } from './math.ts';
import { zoneLevelAt, zoneOf } from './mission.ts';
import { applyMove, routeUnit } from './movement.ts';
import { groupCentre } from './police.ts';
import { stopHere, trainArrival } from './riding.ts';
import { nextInt } from './rng.ts';
import { randomWalkableTile, unitById } from './spawning.ts';
import { AGENT, HOSTILE, POLICE, type Unit } from './unit.ts';
import { arrivalCar, CAR_GANG } from './vehicle.ts';
import type { Heat, World } from './worldState.ts';

/** A lookout holds its roof: shoot what it can hit, otherwise go back to the post. */
export function lookoutThink(w: World, u: Unit): void {
  if (u.alert) {
    const t = u.target ? unitById(w, u.target) : undefined;
    if (t && canHit(w, u, t)) {
      u.lastX = t.x;
      u.lastY = t.y;
      u.alertTick = w.tick;
      if (u.moving) stopHere(u);
      return;
    }
    if (w.tick - u.alertTick > GANG.search) u.alert = 0;
  }
  if (u.moving || (w.tick + u.id) % 20 !== 0) return;
  if (dist(u.x, u.y, u.postX, u.postY) > 1500) {
    if (routeUnit(w, u, u.postX, u.postY)) u.speed = u.maxSpeed;
  }
}

// ---------------------------------------------------------------- mission

/** The target's guards and hideout gangs hold their ground rather than walking the streets. */
export function holdsPost(w: World, u: Unit): boolean {
  return zoneOf(w, u.group) !== undefined;
}

// ---------------------------------------------------------------- guarded zones

/** Agents a gang member is shooting at this tick (derived from state, so not saved). */
export const gangTargets = new WeakMap<World, { tick: number; ids: Set<number> }>();

export function gangFighting(w: World, a: Unit): boolean {
  let c = gangTargets.get(w);
  if (!c || c.tick !== w.tick) {
    const ids = new Set<number>();
    for (const u of w.units) if (u.kind === HOSTILE && u.hp > 0 && u.alert && u.target) ids.add(u.target);
    c = { tick: w.tick, ids };
    gangTargets.set(w, c);
  }
  return c.ids.has(a.id);
}

/** Corrupt police: officers and gang members who come across the other side fighting
 *  the agents join in against them. */
export function allies(w: World): void {
  if (!w.opts.corrupt || w.tick % 10 !== 0) return;
  const R = ALLY_REACH;
  const done = new Set<number>();
  for (const u of w.units) {
    if (u.hp <= 0 || !u.alert || !u.target || (u.kind !== POLICE && u.kind !== HOSTILE)) continue;
    const t = unitById(w, u.target);
    if (!t || t.kind !== AGENT || t.hp <= 0) continue;
    const other = u.kind === POLICE ? HOSTILE : POLICE;
    for (const v of w.units) {
      if (v.kind !== other || v.hp <= 0 || v.alert || v.ride || done.has(v.group)) continue;
      if (dist(u.x, u.y, v.x, v.y) > R) continue;
      done.add(v.group);
      alertGroup(w, v.group, t.x, t.y);
    }
  }
}

/** How near (mm) a fight must be for the other side to join in, with corrupt police. */
export const ALLY_REACH = 25000;

/** Testing ground: sides told to hunt go after the nearest agent. */
export function hunt(w: World): void {
  if (w.tick % 20 !== 0 || (w.posture[0] !== 2 && w.posture[1] !== 2)) return;
  const done = new Set<number>();
  for (const u of w.units) {
    if (u.hp <= 0 || u.ride || done.has(u.group)) continue;
    if (!(u.kind === HOSTILE && w.posture[0] === 2) && !(u.kind === POLICE && w.posture[1] === 2)) continue;
    done.add(u.group);
    let best: Unit | null = null;
    let bd = Infinity;
    for (const a of w.units) {
      if (a.kind !== AGENT || a.hp <= 0) continue;
      const d = dist(u.x, u.y, a.x, a.y);
      if (d < bd) {
        bd = d;
        best = a;
      }
    }
    if (best) alertGroup(w, u.group, best.x, best.y, true, true);
  }
}

export function chase(w: World, u: Unit, x: number, y: number): void {
  u.goalFx = 0;
  u.goalFy = 0;
  u.repaths = 0;
  u.order = 0;
  if (routeUnit(w, u, x, y)) {
    u.speed = u.pace ? Math.min(u.maxSpeed, u.pace) : u.maxSpeed;
    u.chasing = 1;
  }
}

/**
 * What a hostile makes of the agents it can see (each agent's stance sets how
 * far off it is noticed). One it recognises sets the squad off: any agent once
 * the squad is hunting or knows them by sight, and otherwise anyone not in
 * Covert stance or who fired lately. A Covert agent passes for someone on the
 * street, except to a watchful squad, whose meter fills while it watches one.
 */
export function hostileWatch(w: World, u: Unit): void {
  // a lookout on watch makes less of its height than one already alerted
  const bonus = viewBonus(floorOf(w, u));
  const base = UNIT_TYPES[1].spot + (u.post && !u.alert ? idiv(bonus * LOOKOUT.spotPct, 100) : bonus) * TILE;
  const h = heatOf(w, u.group);
  const keen = watchful(w, u.group);
  const nest = zoneOf(w, u.group);
  let sus: Unit | null = null;
  let gain = 0;
  let known: Unit | null = null;
  let kd = Infinity;
  for (const a of w.units) {
    if (a.kind !== AGENT || a.hp <= 0 || a.ride) continue;
    const d = dist(u.x, u.y, a.x, a.y);
    const lvl = nest ? zoneLevelAt(nest, a.x, a.y) : 0;
    let reach = idiv(base * STANCES[a.stance].noticed, 100);
    if (lvl >= 1) reach = idiv(reach * ZONE.reachPct, 100);
    if (d > reach || d >= kd) continue;
    // too close to a guarded zone's heart: attacked on sight, Covert or not
    const knows = lvl >= 3 || h.meter >= AWARE.know || a.stance !== COVERT || a.wanted > w.tick;
    if (!knows && !keen && lvl === 0) continue;
    // a wide forward view, except at very close range
    if (d > GANG.closeNotice && u.fx * (a.x - u.x) + u.fy * (a.y - u.y) < -idiv(d * ONE, 3)) continue;
    if (!clearLine(w, u, a)) continue;
    if (knows) {
      known = a;
      kd = d;
      continue;
    }
    let g = AWARE.gainFar + idiv((AWARE.gainNear - AWARE.gainFar) * (reach - d), Math.max(1, reach));
    if (lvl === 1) g = idiv(g * ZONE.gainOuterPct, 100);
    else if (lvl === 2) g = idiv(g * ZONE.gainWarnPct, 100);
    if (g > gain) {
      gain = g;
      sus = a;
    }
  }
  if (known) {
    alertGroup(w, u.group, known.x, known.y);
    return;
  }
  if (!sus) return;
  h.seen = w.tick;
  h.x = sus.x;
  h.y = sus.y;
  // one look per squad every few ticks, however many are watching
  if (w.tick - h.fed < 4 && h.fed) return;
  h.fed = w.tick;
  h.meter = Math.min(AWARE.max, h.meter + gain);
  if (h.meter >= AWARE.max) alertGroup(w, u.group, sus.x, sus.y);
}

/** A suspicious squad stops to look at what it saw, and its leader goes over. */
export function suspiciousThink(w: World, u: Unit, h: Heat): void {
  const d = dist(u.x, u.y, h.x, h.y);
  if (isLeader(w, u) && !holdsPost(w, u) && d > AWARE.investigate && (w.tick + u.id) % 40 === 0) {
    const ids: number[] = [];
    for (const v of w.units) {
      if (v.kind !== u.kind || v.group !== u.group || v.hp <= 0 || v.post) continue;
      v.maxSpeed = PACE.patrol;
      ids.push(v.id);
    }
    applyMove(w, { t: 'move', ids, x: h.x, y: h.y, formation: 'wedge', spacing: 1600, together: true });
    return;
  }
  if (u.moving && d <= AWARE.investigate) stopHere(u);
  if (!u.moving && d > 0) {
    const [fx, fy] = normalize(h.x - u.x, h.y - u.y);
    if (fx || fy) {
      u.fx = fx;
      u.fy = fy;
    }
  }
  u.idle = Math.max(u.idle, 20);
}

/** A road tile 20-60 m away for the next leg of a patrol. */
export function patrolTile(w: World, cx: number, cy: number): [number, number] | null {
  const m = w.map;
  for (let tries = 0; tries < 24; tries++) {
    const x = cx - 60 + nextInt(w.rng, 121);
    const y = cy - 60 + nextInt(w.rng, 121);
    if (x < 2 || y < 2 || x >= m.w - 2 || y >= m.h - 2) continue;
    if (!isRoad(x, y, m) || isBlocked(m, x, y)) continue;
    const d = dist(x, y, cx, cy);
    if (d >= 20 && d <= 60) return [x, y];
  }
  return randomWalkableTile(w, cx, cy, 24);
}

export function isLeader(w: World, u: Unit): boolean {
  for (const v of w.units) if (v.kind === u.kind && v.group === u.group && v.hp > 0 && !v.post) return v.id === u.id;
  return false;
}

export function hostileThink(w: World, u: Unit): void {
  if (u.ride) return; // on the way in a car
  if ((w.tick + u.id) % 4 === 0) {
    hostileWatch(w, u);
  }
  if (u.post) return lookoutThink(w, u);
  if (!u.alert) {
    const h = heatOf(w, u.group);
    if (h.meter >= AWARE.suspect) return suspiciousThink(w, u, h);
    // patrol: the squad's leader picks somewhere new when the squad is idle
    if (u.moving) return;
    if (u.idle > 0) {
      u.idle--;
      return;
    }
    if (!isLeader(w, u)) return;
    const home = zoneOf(w, u.group);
    if (home) {
      // drift back to the post if a chase pulled the squad away
      u.idle = 60 + nextInt(w.rng, 60);
      if (dist(u.x, u.y, home.x, home.y) > 6000) {
        const ids = w.units.filter((v) => v.kind === HOSTILE && v.group === u.group && v.hp > 0 && !v.post).map((v) => v.id);
        applyMove(w, { t: 'move', ids, x: home.x, y: home.y, formation: 'wedge', spacing: 1600, together: true });
      }
      return;
    }
    // keep walking the streets: a short look round, then off to another road
    u.idle = 10 + nextInt(w.rng, 30);
    const t = patrolTile(w, tileOf(u.x), tileOf(u.y));
    if (!t) return;
    const ids: number[] = [];
    for (const v of w.units) {
      if (v.kind !== HOSTILE || v.group !== u.group || v.hp <= 0 || v.post) continue;
      v.maxSpeed = PACE.patrol;
      ids.push(v.id);
    }
    applyMove(w, { t: 'move', ids, x: tileCenter(t[0]), y: tileCenter(t[1]), formation: 'wedge', spacing: 1600, together: true });
    return;
  }
  // alerted: hold and shoot while something is in range, else go to where it was last seen
  const t = u.target ? unitById(w, u.target) : undefined;
  if (t && canHit(w, u, t)) {
    u.lastX = t.x;
    u.lastY = t.y;
    u.alertTick = w.tick;
    if (u.chasing === 2) {
      if (!u.moving) u.chasing = 0;
      return;
    }
    if (u.moving) stopHere(u);
    u.chasing = 0;
    if (HOSTILES_SEEK_COVER) seekCover(w, u, t);
    return;
  }
  if (u.moving) return;
  const nest = zoneOf(w, u.group);
  if (w.tick - u.alertTick > (nest ? idiv(GANG.search * ZONE.huntPct, 100) : GANG.search)) {
    // nothing for 25 s: back to patrolling
    u.alert = 0;
    u.maxSpeed = PACE.patrol;
    u.idle = 60 + nextInt(w.rng, 100);
    return;
  }
  if (u.supp >= SUPPRESS.pin) return; // pinned down: hold rather than push on
  if ((w.tick + u.id) % 20 !== 0) return;
  if (nest && dist(u.lastX, u.lastY, nest.x, nest.y) > ZONE.radius + ZONE.leash) {
    // defenders don't follow far from home: wait at the edge of the zone
    if (dist(u.x, u.y, nest.x, nest.y) > ZONE.radius) chase(w, u, nest.x, nest.y);
    return;
  }
  if (dist(u.x, u.y, u.lastX, u.lastY) > 2500) chase(w, u, u.lastX, u.lastY);
}

// ---------------------------------------------------------------- police

/** Gangs that know the agents pass word to squads nearby; word arrives after a delay. */
export function gangWord(w: World): void {
  const G = GANG_WORD;
  if (w.warns.length) {
    let n = 0;
    for (let i = 0; i < w.warns.length; i++) {
      const q = w.warns[i];
      if (q.due > w.tick) continue;
      w.warns.splice(i--, 1);
      if (!groupCentre(w, q.group)) continue;
      const h = heatOf(w, q.group);
      if (h.meter < G.meter) h.meter = G.meter;
      h.seen = w.tick;
      h.x = q.x;
      h.y = q.y;
      if (q.hunt) alertGroup(w, q.group, q.x, q.y);
      n++;
    }
    if (n) {
      w.wordAt = w.tick;
      w.wordN = n;
    }
  }
  if (!G.reach || w.tick % 10 !== 0) return;
  const groups = new Set<number>();
  const hunting = new Set<number>();
  for (const v of w.units) {
    if (v.kind !== HOSTILE || v.hp <= 0 || !v.group || v.group >= 1000) continue;
    groups.add(v.group);
    if (v.alert) hunting.add(v.group);
  }
  for (const h of w.heat) {
    if (!groups.has(h.group) || h.meter < AWARE.know || w.tick - h.seen > AWARE.hold) continue;
    if (w.tick - (h.told ?? -100000) < G.every) continue;
    h.told = w.tick;
    const hunt = hunting.has(h.group);
    for (const g of groups) {
      if (g === h.group || w.warns.some((q) => q.group === g)) continue;
      const other = w.heat.find((t) => t.group === g);
      const knows = other && other.meter >= G.meter && w.tick - other.seen <= AWARE.hold;
      if (knows && (!hunt || hunting.has(g))) continue;
      const c = groupCentre(w, g)!;
      const d = dist(c[0], c[1], h.x, h.y);
      if (d > G.reach) continue;
      w.warns.push({ group: g, x: h.x, y: h.y, due: w.tick + G.delay, hunt: hunt && d <= G.help ? 1 : 0 });
    }
  }
}

/** Gangs hunting the squad call backup: a car of gang members now and then. */
export function gangBackup(w: World): void {
  const B = GANG_BACKUP;
  if (!w.opts.arrivals || !B.every || w.backups >= B.max || w.tick % 10 !== 0) return;
  let lead: Unit | null = null;
  for (const v of w.units) {
    if (v.kind !== HOSTILE || v.hp <= 0 || !v.alert || v.ride || !v.group || v.group >= 1000) continue;
    const h = w.heat.find((t) => t.group === v.group);
    if (h && h.meter >= AWARE.know) {
      lead = v;
      break;
    }
  }
  if (!lead) {
    w.backupAt = 0;
    return;
  }
  if (!w.backupAt) w.backupAt = w.tick + B.every;
  if (w.tick < w.backupAt) return;
  w.backupAt = w.tick + B.every;
  const group = w.nextGang;
  // by train when one stops near the fight, else by car
  let crew = trainArrival(w, HOSTILE, B.squad, group, lead.lastX, lead.lastY);
  if (!crew.length) {
    const car = arrivalCar(w, lead.lastX, lead.lastY, VEHICLE.arriveFrom, CAR_GANG, PAINT_GANG);
    if (!car) return;
    crew = crewCar(w, car, HOSTILE, B.squad, group);
  }
  w.backups++;
  w.nextGang++;
  for (const u of crew) {
    u.lastX = lead.lastX;
    u.lastY = lead.lastY;
  }
  const h = heatOf(w, group);
  h.meter = AWARE.max;
  h.seen = w.tick;
  h.x = lead.lastX;
  h.y = lead.lastY;
}
