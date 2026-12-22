// SPDX-License-Identifier: Apache-2.0
// Gang behaviour: patrols, lookouts, growing suspicion of the squad, chasing
// and hunting, calling the rest of the gang, and backup arriving by car.

import { ALLY_REACH, AWARE, GANG, GANG_HABITS, GANG_WORD, HOSTILES_SEEK_COVER, LOOKOUT, PACE, STANCES, UNIT_TYPES, ZONE } from '#theme/content/combat.ts';
import { GANG_BACKUP, PAINT_GANG, VEHICLE } from '#theme/content/vehicles.ts';
import { alertGroup, heatOf, watchful } from './awareness.ts';
import { COVERT, rushIn, seekCover } from './cover.ts';
import { crewCar } from './emergency.ts';
import { gangThrow } from './grenades.ts';
import { canHit, clearLine, floorOf, viewBonus } from './lineOfFire.ts';
import { TILE, isBlocked, isRoad, tileCenter, tileOf } from './map.ts';
import { ONE, dist, idiv, normalize } from './math.ts';
import { zoneLevelAt, zoneOf } from './mission.ts';
import { applyMove, routeUnit } from './movement.ts';
import { groupCentre } from './police.ts';
import { stopHere, trainArrival } from './riding.ts';
import { nextInt } from './rng.ts';
import { randomWalkableTile, unitById } from './spawning.ts';
import { AGENT, HOSTILE, ONCE_A_SECOND, POLICE, TWICE_A_SECOND, type Unit, armed } from './unit.ts';
import { arrivalCar, CAR_GANG } from './vehicle.ts';
import type { Heat, World } from './worldState.ts';
import { charges, holdsBack, pinned } from './nerve.ts';
export { ALLY_REACH };

/** A lookout holds its roof: shoot what it can hit, otherwise go back to the post. */
export function lookoutThink(world: World, unit: Unit): void {
  if (unit.alert) {
    const target = unit.target ? unitById(world, unit.target) : undefined;
    if (target && canHit(world, unit, target)) {
      unit.lastX = target.x;
      unit.lastY = target.y;
      unit.alertTick = world.tick;
      if (unit.moving) stopHere(unit);
      return;
    }
    if (world.tick - unit.alertTick > GANG.search) unit.alert = 0;
  }
  if (unit.moving || (world.tick + unit.id) % ONCE_A_SECOND !== 0) return;
  if (dist(unit.x, unit.y, unit.postX, unit.postY) > GANG_HABITS.postLeash) {
    if (routeUnit(world, unit, unit.postX, unit.postY)) unit.speed = unit.maxSpeed;
  }
}

/** The target's guards and hideout gangs hold their ground rather than walking the streets. */
export function holdsPost(world: World, unit: Unit): boolean {
  return zoneOf(world, unit.group) !== undefined;
}

/** Agents a gang member is shooting at this tick (derived from state, so not saved). */
export const gangTargets = new WeakMap<World, { tick: number; ids: Set<number> }>();

export function gangFighting(world: World, agent: Unit): boolean {
  let cache = gangTargets.get(world);
  if (!cache || cache.tick !== world.tick) {
    const ids = new Set<number>();
    for (const unit of world.units) if (unit.kind === HOSTILE && unit.hp > 0 && unit.alert && unit.target) ids.add(unit.target);
    cache = { tick: world.tick, ids };
    gangTargets.set(world, cache);
  }
  return cache.ids.has(agent.id);
}

/** Corrupt police: officers and gang members who come across the other side fighting
 *  the agents join in against them. */
export function joinCorruptAllies(world: World): void {
  if (!world.opts.corrupt || world.tick % TWICE_A_SECOND !== 0) return;
  const done = new Set<number>();
  for (const unit of world.units) {
    if (unit.hp <= 0 || !unit.alert || !unit.target || (unit.kind !== POLICE && unit.kind !== HOSTILE)) continue;
    const target = unitById(world, unit.target);
    if (!target || target.kind !== AGENT || target.hp <= 0) continue;
    const other = unit.kind === POLICE ? HOSTILE : POLICE;
    for (const candidate of world.units) {
      if (candidate.kind !== other || candidate.hp <= 0 || candidate.alert || candidate.ride || done.has(candidate.group)) continue;
      if (dist(unit.x, unit.y, candidate.x, candidate.y) > ALLY_REACH) continue;
      done.add(candidate.group);
      alertGroup(world, candidate.group, target.x, target.y);
    }
  }
}

/** Testing ground: sides told to hunt go after the nearest agent. */
export function huntNearestAgents(world: World): void {
  if (world.tick % 20 !== 0 || (world.posture[0] !== 2 && world.posture[1] !== 2)) return;
  const done = new Set<number>();
  for (const unit of world.units) {
    if (unit.hp <= 0 || unit.ride || done.has(unit.group)) continue;
    if (!(unit.kind === HOSTILE && world.posture[0] === 2) && !(unit.kind === POLICE && world.posture[1] === 2)) continue;
    done.add(unit.group);
    let best: Unit | null = null;
    let bd = Infinity;
    for (const agent of world.units) {
      if (agent.kind !== AGENT || agent.hp <= 0) continue;
      const distance = dist(unit.x, unit.y, agent.x, agent.y);
      if (distance < bd) {
        bd = distance;
        best = agent;
      }
    }
    if (best) alertGroup(world, unit.group, best.x, best.y, true, true);
  }
}

export function chasePoint(world: World, unit: Unit, x: number, y: number): void {
  unit.goalFx = 0;
  unit.goalFy = 0;
  unit.repaths = 0;
  unit.order = 0;
  if (routeUnit(world, unit, x, y)) {
    unit.speed = unit.pace ? Math.min(unit.maxSpeed, unit.pace) : unit.maxSpeed;
    unit.chasing = 1;
  }
}

/**
 * What a hostile makes of the agents it can see (each agent's stance sets how
 * far off it is noticed). One it recognises sets the squad off: any agent once
 * the squad is hunting or knows them by sight, and otherwise anyone not in
 * Covert stance or who fired lately. A Covert agent passes for someone on the
 * street, except to a watchful squad, whose meter fills while it watches one.
 */
export function hostileWatch(world: World, unit: Unit): void {
  const heat = heatOf(world, unit.group);
  const keen = watchful(world, unit.group);
  const nest = zoneOf(world, unit.group);
  let sus: Unit | null = null;
  let gain = 0;
  let known: Unit | null = null;
  let kd = Infinity;
  for (const agent of world.units) {
    if (agent.kind !== AGENT || agent.hp <= 0 || agent.ride) continue;
    const distance = dist(unit.x, unit.y, agent.x, agent.y);
    const lvl = nest ? zoneLevelAt(nest, agent.x, agent.y) : 0;
    const reach = gangReach(world, unit, agent, lvl);
    if (distance > reach || distance >= kd) continue;
    const remembered = heat.meter >= AWARE.know;
    const knows = gangRecognises(world, unit, agent, distance, lvl, reach);
    // remembered but too far to be sure: no suspicion either, so watching from afar can't renew it
    if (!knows && remembered) continue;
    if (!knows && !keen && lvl === 0) continue;
    // a wide forward view, except at very close range
    if (distance > GANG.closeNotice && unit.fx * (agent.x - unit.x) + unit.fy * (agent.y - unit.y) < -idiv(distance * ONE, GANG_HABITS.blindCos)) continue;
    if (!clearLine(world, unit, agent)) continue;
    if (knows) {
      known = agent;
      kd = distance;
      continue;
    }
    let gained = AWARE.gainFar + idiv((AWARE.gainNear - AWARE.gainFar) * (reach - distance), Math.max(1, reach));
    if (lvl === 1) gained = idiv(gained * ZONE.gainOuterPct, 100);
    else if (lvl === 2) gained = idiv(gained * ZONE.gainWarnPct, 100);
    if (gained > gain) {
      gain = gained;
      sus = agent;
    }
  }
  if (known) {
    alertGroup(world, unit.group, known.x, known.y);
    return;
  }
  if (!sus) return;
  heat.seen = world.tick;
  heat.x = sus.x;
  heat.y = sus.y;
  // one look per squad every few ticks, however many are watching
  if (world.tick - heat.fed < 4 && heat.fed) return;
  heat.fed = world.tick;
  heat.meter = Math.min(AWARE.max, heat.meter + gain);
  if (heat.meter >= AWARE.max) {
    heat.knownAt = world.tick;
    alertGroup(world, unit.group, sus.x, sus.y);
  }
}

/**
 * A gang member busy with something else (hunting a noise or an event it
 * doesn't tie to anyone it knows) watches that, not the faces around it
 * (Chris, 2026-12-14: "kind of like tunnel vision"). Looking into a suspicious
 * agent is not a distraction: that agent is what it's watching.
 */
export function gangDistracted(world: World, unit: Unit): boolean {
  if (!unit.alert) return false;
  const heat = world.heat.find((entry) => entry.group === unit.group);
  return !heat || heat.meter < AWARE.know;
}

/** How far this gang member notices that agent: its sight (with height), the
 *  agent's stance, its guarded zone, and whether it's distracted. `lvl` is the
 *  agent's depth in the member's zone. */
export function gangReach(world: World, unit: Unit, agent: Unit, lvl: number): number {
  // a lookout on watch makes less of its height than one already alerted
  const bonus = viewBonus(floorOf(world, unit));
  const base = UNIT_TYPES[1].spot + (unit.post && !unit.alert ? idiv(bonus * LOOKOUT.spotPct, 100) : bonus) * TILE;
  let reach = idiv(base * STANCES[agent.stance].noticed, 100);
  if (lvl >= 1) reach = idiv(reach * ZONE.reachPct, 100);
  if (gangDistracted(world, unit)) reach = idiv(reach * AWARE.distractedPct, 100);
  return reach;
}

/**
 * The member takes this agent for an enemy from where it stands: the agent is
 * in the core of its zone, not Covert, wanted, or a face the squad knows. A
 * face it already knew (knownAt set) is placed only within covertRecognise of
 * the usual reach until it's forgotten; suspicion that has just reached `know`
 * still places them from the usual reach. Used both for spotting and for
 * choosing whom to shoot, so a remembered Covert agent isn't fired on from
 * further than they'd be recognised.
 */
export function gangRecognises(world: World, unit: Unit, agent: Unit, distance?: number, lvl?: number, reach?: number): boolean {
  if (agent.stance !== COVERT || agent.fired > world.tick) return true;
  const nest = zoneOf(world, unit.group);
  const depth = lvl ?? (nest ? zoneLevelAt(nest, agent.x, agent.y) : 0);
  if (depth >= 3) return true;
  const heat = world.heat.find((entry) => entry.group === unit.group);
  if (!heat || heat.meter < AWARE.know) return false;
  if (heat.knownAt === undefined) return true;
  const far = distance ?? dist(unit.x, unit.y, agent.x, agent.y);
  return far <= idiv((reach ?? gangReach(world, unit, agent, depth)) * AWARE.covertRecognise, 100);
}

/** A suspicious squad stops to look at what it saw, and its leader goes over. */
export function suspiciousThink(world: World, unit: Unit, heat: Heat): void {
  const distance = dist(unit.x, unit.y, heat.x, heat.y);
  if (isLeader(world, unit) && !holdsPost(world, unit) && distance > AWARE.investigate && (world.tick + unit.id) % GANG_HABITS.suspectEvery === 0) {
    const ids: number[] = [];
    for (const other of world.units) {
      if (other.kind !== unit.kind || other.group !== unit.group || other.hp <= 0 || other.post) continue;
      other.maxSpeed = PACE.patrol;
      ids.push(other.id);
    }
    applyMove(world, { t: 'move', ids, x: heat.x, y: heat.y, formation: 'wedge', spacing: GANG_HABITS.spacing, together: true });
    return;
  }
  if (unit.moving && distance <= AWARE.investigate) stopHere(unit);
  if (!unit.moving && distance > 0) {
    const [fx, fy] = normalize(heat.x - unit.x, heat.y - unit.y);
    if (fx || fy) {
      unit.fx = fx;
      unit.fy = fy;
    }
  }
  unit.idle = Math.max(unit.idle, 20);
}

/** How many road tiles a patrol leg's search tries before falling back (a work budget, engine). */
const PATROL_TRIES = 24;

/** A road tile 20-60 m away (GANG_HABITS) for the next leg of a patrol. */
export function patrolTile(world: World, cx: number, cy: number): [number, number] | null {
  const map = world.map;
  const far = GANG_HABITS.legFar;
  for (let tries = 0; tries < PATROL_TRIES; tries++) {
    const x = cx - far + nextInt(world.rng, 2 * far + 1);
    const y = cy - far + nextInt(world.rng, 2 * far + 1);
    if (x < 2 || y < 2 || x >= map.w - 2 || y >= map.h - 2) continue;
    if (!isRoad(x, y, map) || isBlocked(map, x, y)) continue;
    const distance = dist(x, y, cx, cy);
    if (distance >= GANG_HABITS.legNear && distance <= far) return [x, y];
  }
  return randomWalkableTile(world, cx, cy, GANG_HABITS.legFallback);
}

export function isLeader(world: World, unit: Unit): boolean {
  for (const other of world.units) if (other.kind === unit.kind && other.group === unit.group && other.hp > 0 && !other.post) return other.id === unit.id;
  return false;
}

export function hostileThink(world: World, unit: Unit): void {
  if (unit.ride) return; // on the way in a car
  if ((world.tick + unit.id) % 4 === 0) {
    hostileWatch(world, unit);
  }
  if (unit.post) return lookoutThink(world, unit);
  if (!unit.alert) {
    const heat = heatOf(world, unit.group);
    if (heat.meter >= AWARE.suspect) return suspiciousThink(world, unit, heat);
    // patrol: the squad's leader picks somewhere new when the squad is idle
    if (unit.moving) return;
    if (unit.idle > 0) {
      unit.idle--;
      return;
    }
    if (!isLeader(world, unit)) return;
    const home = zoneOf(world, unit.group);
    if (home) {
      // drift back to the post if a chase pulled the squad away
      unit.idle = GANG_HABITS.zoneWait.least + nextInt(world.rng, GANG_HABITS.zoneWait.spread);
      if (dist(unit.x, unit.y, home.x, home.y) > GANG_HABITS.zoneLeash) {
        const ids = world.units.filter((other) => other.kind === HOSTILE && other.group === unit.group && other.hp > 0 && !other.post).map((other) => other.id);
        applyMove(world, { t: 'move', ids, x: home.x, y: home.y, formation: 'wedge', spacing: GANG_HABITS.spacing, together: true });
      }
      return;
    }
    // keep walking the streets: a short look round, then off to another road
    unit.idle = GANG_HABITS.leaderWait.least + nextInt(world.rng, GANG_HABITS.leaderWait.spread);
    const tile = patrolTile(world, tileOf(unit.x), tileOf(unit.y));
    if (!tile) return;
    const ids: number[] = [];
    for (const other of world.units) {
      if (other.kind !== HOSTILE || other.group !== unit.group || other.hp <= 0 || other.post) continue;
      other.maxSpeed = PACE.patrol;
      ids.push(other.id);
    }
    applyMove(world, { t: 'move', ids, x: tileCenter(tile[0]), y: tileCenter(tile[1]), formation: 'wedge', spacing: GANG_HABITS.spacing, together: true });
    return;
  }
  // alerted with no gun (the one a subdue mission wants alive): it never closes
  // in on a fight it can't take part in, nor follows a squad tactic; it holds
  // where it is, behind its guards (Chris, 2026-12-22: the unarmed target ran
  // up to the squad once the shooting started)
  // (it still stands down after the search time, below)
  if (!armed(unit)) {
    if (unit.moving && (unit.chasing || unit.tactic)) stopHere(unit);
    unit.chasing = 0;
    unit.tactic = 0;
  }
  // alerted: hold and shoot while something is in range, else go to where it was last seen
  const target = unit.target ? unitById(world, unit.target) : undefined;
  // carrying out a squad tactic (tactics.ts): it moves where that sends it, shooting as it goes
  if (unit.tactic) {
    if (target && canHit(world, unit, target)) {
      unit.lastX = target.x;
      unit.lastY = target.y;
      unit.alertTick = world.tick;
    }
    return;
  }
  if (target && canHit(world, unit, target)) {
    unit.lastX = target.x;
    unit.lastY = target.y;
    unit.alertTick = world.tick;
    if (rushIn(world, unit, target)) return;
    if (unit.chasing === 2) {
      if (!unit.moving) unit.chasing = 0;
      return;
    }
    if (unit.moving) stopHere(unit);
    unit.chasing = 0;
    if (HOSTILES_SEEK_COVER && !charges(unit)) seekCover(world, unit, target);
    return;
  }
  // no shot at the agent it was fighting: a frag at where it last saw them
  gangThrow(world, unit);
  if (unit.moving) return;
  const nest = zoneOf(world, unit.group);
  if (world.tick - unit.alertTick > (nest ? idiv(GANG.search * ZONE.huntPct, 100) : GANG.search)) {
    // nothing for 25 s: back to patrolling
    unit.alert = 0;
    unit.maxSpeed = PACE.patrol;
    unit.idle = GANG_HABITS.calmIdle.least + nextInt(world.rng, GANG_HABITS.calmIdle.spread);
    return;
  }
  // pinned down, too careful to push in on a foe it can't hit, or with no gun: hold
  if (pinned(unit) || holdsBack(unit) || !armed(unit)) return;
  if ((world.tick + unit.id) % 20 !== 0) return;
  if (nest && dist(unit.lastX, unit.lastY, nest.x, nest.y) > ZONE.radius + ZONE.leash) {
    // defenders don't follow far from home: wait at the edge of the zone
    if (dist(unit.x, unit.y, nest.x, nest.y) > ZONE.radius) chasePoint(world, unit, nest.x, nest.y);
    return;
  }
  if (dist(unit.x, unit.y, unit.lastX, unit.lastY) > GANG_HABITS.lastSeen) chasePoint(world, unit, unit.lastX, unit.lastY);
}

/** Gangs that know the agents pass word to squads nearby; word arrives after a delay. */
export function gangWord(world: World): void {
  if (world.warns.length) {
    let count = 0;
    for (let i = 0; i < world.warns.length; i++) {
      const warning = world.warns[i];
      if (warning.due > world.tick) continue;
      world.warns.splice(i--, 1);
      if (!groupCentre(world, warning.group)) continue;
      const heat = heatOf(world, warning.group);
      if (heat.meter < GANG_WORD.meter) heat.meter = GANG_WORD.meter;
      heat.knownAt ??= world.tick; // knows them by word from now
      heat.seen = world.tick;
      heat.x = warning.x;
      heat.y = warning.y;
      if (warning.hunt) alertGroup(world, warning.group, warning.x, warning.y);
      count++;
    }
    if (count) {
      world.wordAt = world.tick;
      world.wordN = count;
    }
  }
  if (!GANG_WORD.reach || world.tick % TWICE_A_SECOND !== 0) return;
  const groups = new Set<number>();
  const hunting = new Set<number>();
  for (const unit of world.units) {
    if (unit.kind !== HOSTILE || unit.hp <= 0 || !unit.group || unit.group >= 1000) continue;
    groups.add(unit.group);
    if (unit.alert) hunting.add(unit.group);
  }
  for (const heat of world.heat) {
    if (!groups.has(heat.group) || heat.meter < AWARE.know || world.tick - heat.seen > AWARE.hold) continue;
    if (world.tick - (heat.told ?? -100000) < GANG_WORD.every) continue;
    heat.told = world.tick;
    const hunt = hunting.has(heat.group);
    for (const group of groups) {
      if (group === heat.group || world.warns.some((warning) => warning.group === group)) continue;
      const other = world.heat.find((heat) => heat.group === group);
      const knows = other && other.meter >= GANG_WORD.meter && world.tick - other.seen <= AWARE.hold;
      if (knows && (!hunt || hunting.has(group))) continue;
      const cell = groupCentre(world, group)!;
      const distance = dist(cell[0], cell[1], heat.x, heat.y);
      if (distance > GANG_WORD.reach) continue;
      world.warns.push({ group: group, x: heat.x, y: heat.y, due: world.tick + GANG_WORD.delay, hunt: hunt && distance <= GANG_WORD.help ? 1 : 0 });
    }
  }
}

/** Gangs hunting the squad call backup: a car of gang members now and then. */
export function gangBackup(world: World): void {
  if (!world.opts.arrivals || !GANG_BACKUP.every || world.backups >= GANG_BACKUP.max || world.tick % 10 !== 0) return;
  let lead: Unit | null = null;
  for (const other of world.units) {
    if (other.kind !== HOSTILE || other.hp <= 0 || !other.alert || other.ride || !other.group || other.group >= 1000) continue;
    const heat = world.heat.find((heat) => heat.group === other.group);
    if (heat && heat.meter >= AWARE.know) {
      lead = other;
      break;
    }
  }
  if (!lead) {
    world.backupAt = 0;
    return;
  }
  if (!world.backupAt) world.backupAt = world.tick + GANG_BACKUP.every;
  if (world.tick < world.backupAt) return;
  world.backupAt = world.tick + GANG_BACKUP.every;
  const group = world.nextGang;
  // by train when one stops near the fight, else by car
  let crew = trainArrival(world, HOSTILE, GANG_BACKUP.squad, group, lead.lastX, lead.lastY);
  if (!crew.length) {
    const car = arrivalCar(world, lead.lastX, lead.lastY, VEHICLE.arriveFrom, CAR_GANG, PAINT_GANG);
    if (!car) return;
    crew = crewCar(world, car, HOSTILE, GANG_BACKUP.squad, group);
  }
  world.backups++;
  world.nextGang++;
  for (const unit of crew) {
    unit.lastX = lead.lastX;
    unit.lastY = lead.lastY;
  }
  const heat = heatOf(world, group);
  heat.meter = AWARE.max;
  heat.knownAt = world.tick;
  heat.seen = world.tick;
  heat.x = lead.lastX;
  heat.y = lead.lastY;
}
