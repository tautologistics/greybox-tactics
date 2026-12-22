// SPDX-License-Identifier: Apache-2.0
// The mission and gang zones: the target to eliminate, extraction, and the
// turf each gang guards with its alarm level.

import { LOOKOUT, MISSION_PICK, SABOTAGE_TARGETS, STANCES, WARD, ZONE } from '#theme/content/combat.ts';
import { EVENT_KINDS } from '#theme/content/events.ts';
import { alertGroup } from './awareness.ts';
import { addEvent } from './civilians.ts';
import { addBuilding, addDevice, buildingNear, deviceSpot, fixtureById } from './fixtures.ts';
import { isEnemy, offLimits } from './lineOfFire.ts';
import { tileCenter, tileOf } from './map.ts';
import { dist, idiv } from './math.ts';
import { nextInt } from './rng.ts';
import { addUnit, crossings, unitById } from './spawning.ts';
import { canShoot } from './squad.ts';
import { AGENT, CIVILIAN, CIV_RUN, CIV_SPEED, HOSTILE, POLICE, type Unit, WARD_HELD, WARD_WITH } from './unit.ts';
import { CAR_ORDINARY, PARKED, type Vehicle } from './vehicle.ts';
import { ownPace, routeUnit } from './movement.ts';
import { EXTRACT_RADIUS, MISSION_EXTRACT, MISSION_GUARDS, MISSION_LOST, MISSION_RUNNING, MISSION_WON, TARGET_HP_PCT, type World, type Zone } from './worldState.ts';

/** The mission target's own squad number, above any gang squad's (engine bookkeeping). */
export const TARGET_GROUP = 900;

/** Mission kinds (MISSION_KINDS, in this order). */
export const KIND_ELIMINATE = 0;
export const KIND_ESCORT = 1;
export const KIND_RESCUE = 2;
export const KIND_SABOTAGE = 3;
export const KIND_SUBDUE = 4;

/** Sabotage targets (SABOTAGE_TARGETS, in this order). */
export const SABOTAGE_VEHICLE = 0;
export const SABOTAGE_DEVICE = 1;
export const SABOTAGE_BUILDING = 2;

/** Post guards round (px, py), the mission's squad. */
function postGuards(world: World, px: number, py: number): void {
  for (let i = 0; i < MISSION_GUARDS; i++) {
    const corner = (i + 1) & 3;
    const guard = addUnit(world, HOSTILE, px + ((corner & 1) * 2 - 1) * 1400, py + ((corner >> 1) * 2 - 1) * 1400);
    guard.group = TARGET_GROUP;
  }
}

/** Someone in the squad's charge, at (x, y): tougher than a passer-by, calm. */
function addWard(world: World, x: number, y: number, ward: number, follow: number): Unit {
  const unit = addUnit(world, CIVILIAN, x, y);
  unit.maxHp = unit.hp = idiv(unit.hp * WARD.hpPct, 100);
  unit.ward = ward;
  unit.follow = follow;
  unit.idle = 0;
  return unit;
}

/**
 * Set up the mission (Chris, 2026-12-21: more kinds than eliminate). Every
 * kind has a guarded post at one of the crossings farthest from the agents
 * (picked by the seed) and an extraction point, and ends with every living
 * agent, and anyone in the squad's charge, at extraction:
 * - eliminate: the target is posted there with its guards; extraction on the
 *   agents' side of the city, clear of the start; it opens once the target is down.
 * - escort: the client starts with the squad; extraction is at the far post,
 *   and the guards wait half way, on the crossing nearest the middle.
 * - rescue: the hostage is held at the post with its guards; extraction as
 *   for eliminate, open once an agent reaches the hostage, who then goes with them.
 * - sabotage: something to destroy near the far post, guarded (SABOTAGE_TARGETS,
 *   picked by the seed unless opts.sabotage names one): the parked car nearest
 *   it, a device set against a wall near it, or the building nearest it (a
 *   fixture, fixtures.ts); if that kind has none there, the next that has.
 *   Extraction as for eliminate, open once it is destroyed.
 * - subdue: someone unarmed is posted with the guards, to be taken alive:
 *   caught on an agent's lasso (lasso.ts) the deed is done; extraction as for
 *   eliminate, and they must be in it with the agents. They are the mission's
 *   ward from the start, so agents never fire on them and their death loses.
 * A ward's death loses the mission, as losing every agent does.
 */
export function setupMission(world: World): void {
  const map = world.map;
  const all = crossings(map);
  if (all.length === 0) return;
  const kind = world.opts.missionKind;
  const far = all
    .map((cell) => ({ c: cell, d: dist(cell[0], cell[1], map.spawnX, map.spawnY) }))
    .sort((a, b) => b.d - a.d || a.c[1] - b.c[1] || a.c[0] - b.c[0]);
  const pick = far[nextInt(world.rng, Math.min(MISSION_PICK.targetFrom, far.length))].c;
  let px = tileCenter(pick[0]);
  let py = tileCenter(pick[1]);
  // extraction: away from the post, as near the start as possible but not on it
  const span = dist(pick[0], pick[1], map.spawnX, map.spawnY);
  const near = all
    .filter((cell) => dist(cell[0], cell[1], map.spawnX, map.spawnY) >= MISSION_PICK.extractAway && dist(cell[0], cell[1], pick[0], pick[1]) * 2 >= span)
    .map((cell) => ({ c: cell, d: dist(cell[0], cell[1], map.spawnX, map.spawnY) }))
    .sort((first, second) => first.d - second.d || first.c[1] - second.c[1] || first.c[0] - second.c[0]);
  const best: [number, number] = near.length ? near[nextInt(world.rng, Math.min(MISSION_PICK.extractFrom, near.length))].c : [map.spawnX, map.spawnY];
  let ex = tileCenter(best[0]);
  let ey = tileCenter(best[1]);
  let target = 0;
  let ward = 0;
  let car = 0;
  let fixture = 0;
  let state = MISSION_RUNNING;
  if (kind === KIND_ESCORT) {
    // the far post is where the client is going; the guards wait half way
    ex = px;
    ey = py;
    const mx = (pick[0] + map.spawnX) / 2;
    const my = (pick[1] + map.spawnY) / 2;
    let mid = pick;
    let md = Infinity;
    for (const cell of all) {
      const d = dist(cell[0], cell[1], mx, my);
      if (d < md) [mid, md] = [cell, d];
    }
    px = tileCenter(mid[0]);
    py = tileCenter(mid[1]);
    postGuards(world, px, py);
    const lead = world.units.find((unit) => unit.kind === AGENT && unit.hp > 0);
    const start = lead ?? { x: tileCenter(map.spawnX), y: tileCenter(map.spawnY), id: 0 };
    ward = addWard(world, start.x, start.y + 1500, WARD_WITH, lead ? lead.id : 0).id;
    state = MISSION_EXTRACT;
  } else if (kind === KIND_SABOTAGE) {
    const first = world.opts.sabotage >= 0 ? world.opts.sabotage : nextInt(world.rng, SABOTAGE_TARGETS.length);
    for (let k = 0; k < SABOTAGE_TARGETS.length && !car && !fixture; k++) {
      const aim = (first + k) % SABOTAGE_TARGETS.length;
      if (aim === SABOTAGE_VEHICLE) {
        // the parked car nearest the far crossing, with its guards round it
        let chosen: Vehicle | null = null;
        let cd = Infinity;
        for (const vehicle of world.vehicles) {
          if (vehicle.mode !== PARKED || vehicle.role !== CAR_ORDINARY || vehicle.wreck) continue;
          const d = dist(vehicle.x, vehicle.y, px, py);
          if (d < cd) [chosen, cd] = [vehicle, d];
        }
        if (chosen) {
          car = chosen.id;
          px = chosen.x;
          py = chosen.y;
        }
      } else if (aim === SABOTAGE_DEVICE) {
        const spot = deviceSpot(world, pick[0], pick[1]);
        if (spot) {
          const device = addDevice(world, spot[0], spot[1]);
          fixture = device.id;
          px = device.x;
          py = device.y;
        }
      } else {
        // guards stand on the crossing beside it, where its doors face
        const cells = buildingNear(world, pick[0], pick[1]);
        if (cells) fixture = addBuilding(world, cells).id;
      }
    }
    postGuards(world, px, py);
  } else if (kind === KIND_RESCUE) {
    postGuards(world, px, py);
    ward = addWard(world, px, py, WARD_HELD, 0).id;
  } else if (kind === KIND_SUBDUE) {
    const unit = addUnit(world, HOSTILE, px, py);
    unit.group = TARGET_GROUP;
    unit.maxHp = unit.hp = idiv(unit.hp * TARGET_HP_PCT, 100);
    unit.inv = [];
    unit.weapon = -1;
    unit.frags = 0;
    target = unit.id;
    ward = unit.id;
    postGuards(world, px, py);
  } else {
    const unit = addUnit(world, HOSTILE, px, py);
    unit.group = TARGET_GROUP;
    unit.maxHp = unit.hp = idiv(unit.hp * TARGET_HP_PCT, 100);
    target = unit.id;
    postGuards(world, px, py);
  }
  world.mission = { kind, target, ward, car, fixture, group: TARGET_GROUP, postX: px, postY: py, ex, ey, state, endTick: -1 };
}

/** Is the mission's deed done (the target down, the hostage freed, the car destroyed)? */
function deedDone(world: World): boolean {
  const ms = world.mission!;
  if (ms.kind === KIND_RESCUE) {
    const hostage = unitById(world, ms.ward);
    return !!hostage && hostage.ward === WARD_WITH;
  }
  if (ms.kind === KIND_SABOTAGE) {
    if (ms.fixture) {
      const thing = fixtureById(world, ms.fixture);
      return !thing || thing.wreck > 0;
    }
    const car = world.vehicles.find((vehicle) => vehicle.id === ms.car);
    return !car || car.wreck > 0;
  }
  const target = unitById(world, ms.target);
  if (ms.kind === KIND_SUBDUE) return !!target && target.tether > 0;
  return !target || target.hp <= 0;
}

/** Advance the mission: the deed done opens extraction; every living agent
 *  and the ward there wins; every agent down, or the ward, loses. */
export function updateMission(world: World): void {
  const ms = world.mission;
  if (!ms || ms.state >= MISSION_WON) return;
  let alive = 0;
  let home = 0;
  for (const unit of world.units) {
    if (unit.kind !== AGENT || unit.hp <= 0) continue;
    alive++;
    if (dist(unit.x, unit.y, ms.ex, ms.ey) <= EXTRACT_RADIUS) home++;
  }
  const ward = ms.ward ? unitById(world, ms.ward) : undefined;
  if (alive === 0 || (ms.ward && (!ward || ward.hp <= 0))) {
    ms.state = MISSION_LOST;
    ms.endTick = world.tick;
    return;
  }
  if (ms.state === MISSION_RUNNING) {
    if (!deedDone(world)) return;
    ms.state = MISSION_EXTRACT;
    // the post's people raise the alarm
    const target = ms.target ? unitById(world, ms.target) : undefined;
    const tx = target ? target.x : ms.postX;
    const ty = target ? target.y : ms.postY;
    const alarm = EVENT_KINDS.findIndex((kind) => kind.id === 'alarm');
    if (alarm >= 0) addEvent(world, alarm, tx, ty);
    alertGroup(world, ms.group, tx, ty);
    return;
  }
  if (home === alive && (!ward || dist(ward.x, ward.y, ms.ex, ms.ey) <= EXTRACT_RADIUS)) {
    ms.state = MISSION_WON;
    ms.endTick = world.tick;
  }
}

/**
 * Someone in the squad's charge. Held, they stay put until an agent comes
 * within WARD.free of them, then go with that agent. Going with the squad,
 * they keep near the agent they follow (the nearest living one if theirs is
 * down), heading after them once WARD.far away and running once WARD.run
 * behind; on the ground only (they don't climb). They don't take fright:
 * passers-by's reactions (civilianThink) are not theirs.
 */
export function wardThink(world: World, unit: Unit): void {
  if (unit.hp <= 0 || unit.ride) return;
  if (unit.ward === WARD_HELD) {
    for (const agent of world.units) {
      if (agent.kind !== AGENT || agent.hp <= 0 || agent.ride || agent.layer) continue;
      if (dist(agent.x, agent.y, unit.x, unit.y) <= WARD.free) {
        unit.ward = WARD_WITH;
        unit.follow = agent.id;
        break;
      }
    }
    return;
  }
  let lead = unit.follow ? unitById(world, unit.follow) : undefined;
  if (!lead || lead.hp <= 0 || lead.kind !== AGENT) {
    lead = undefined;
    let bd = Infinity;
    for (const agent of world.units) {
      if (agent.kind !== AGENT || agent.hp <= 0) continue;
      const d = dist(agent.x, agent.y, unit.x, unit.y);
      if (d < bd) [lead, bd] = [agent, d];
    }
    unit.follow = lead ? lead.id : 0;
  }
  if (!lead) return;
  const d = dist(lead.x, lead.y, unit.x, unit.y);
  if (d <= WARD.near) {
    if (unit.moving) {
      unit.moving = false;
      unit.path = [];
    }
    return;
  }
  if (unit.moving && d <= WARD.far) return;
  if ((world.tick + unit.id) % WARD.repath !== 0 && unit.moving) return;
  if (routeUnit(world, unit, lead.x, lead.y)) unit.speed = ownPace(unit, d > WARD.run ? CIV_RUN : CIV_SPEED);
}

/** The mission's compound, and the first few gang squads without a lookout hold hideouts. */
export function makeZones(world: World): void {
  if (world.mission) world.zones.push({ group: world.mission.group, x: world.mission.postX, y: world.mission.postY });
  const starts = new Map<number, Unit>();
  for (const unit of world.units) if (unit.kind === HOSTILE && unit.group && unit.group < TARGET_GROUP && !starts.has(unit.group)) starts.set(unit.group, unit);
  const groups = [...starts.keys()].sort((a, b) => a - b);
  let made = 0;
  for (let gi = 0; gi < groups.length && made < world.opts.hideouts; gi++) {
    // lookouts go to every LOOKOUT.every-th group from the first; hideouts take the others
    if (world.opts.lookouts && gi % LOOKOUT.every === 0) continue;
    const shooter = starts.get(groups[gi])!;
    world.zones.push({ group: groups[gi], x: tileCenter(tileOf(shooter.x)), y: tileCenter(tileOf(shooter.y)) });
    made++;
  }
}

export function zoneOf(world: World, group: number): Zone | undefined {
  for (const zone of world.zones) if (zone.group === group) return zone;
  return undefined;
}

/** How deep (x, y) is in zone z: 0 outside, 1 keep out, 2 warning, 3 too close. */
export function zoneLevelAt(zone: Zone, x: number, y: number): number {
  const distance = dist(x, y, zone.x, zone.y);
  if (distance > ZONE.radius) return 0;
  if (distance > idiv(ZONE.radius * ZONE.warnPct, 100)) return 1;
  if (distance > idiv(ZONE.radius * ZONE.corePct, 100)) return 2;
  return 3;
}

/** The deepest zone level any living agent on foot stands at, and which zone. */
export function zoneAlarm(world: World): { level: number; zone: Zone | null } {
  let level = 0;
  let zone: Zone | null = null;
  for (const z of world.zones) {
    if (!world.units.some((other) => other.kind === HOSTILE && other.group === z.group && other.hp > 0)) continue;
    for (const agent of world.units) {
      if (agent.kind !== AGENT || agent.hp <= 0) continue;
      const agentLevel = zoneLevelAt(z, agent.x, agent.y);
      if (agentLevel > level) {
        level = agentLevel;
        zone = z;
      }
    }
  }
  return { level, zone };
}

/** Is the target inside the unit's fire or guard zone? */
export function inZone(unit: Unit, target: Unit): boolean {
  return dist(target.x, target.y, unit.dutyX, unit.dutyY) <= unit.dutyR;
}

/** Fire here: the nearest hostile or officer in the zone, alerted or not; failing
 *  that, whoever is shooting at the unit if its stance fires at will; else none (and
 *  combat fires at the spot itself). */
export function zoneTarget(world: World, unit: Unit): Unit | null {
  let best: Unit | null = null;
  let bd = Infinity;
  for (const target of world.units) {
    if (target.hp <= 0 || (target.kind !== HOSTILE && target.kind !== POLICE) || !inZone(unit, target) || offLimits(world, unit, target)) continue;
    const distance = dist(unit.x, unit.y, target.x, target.y);
    if (distance < bd && canShoot(world, unit, target)) {
      best = target;
      bd = distance;
    }
  }
  if (best || !STANCES[unit.stance].fireAtWill) return best;
  for (const target of world.units) {
    if (target.target !== unit.id || target.hp <= 0 || !isEnemy(world, unit, target)) continue;
    const distance = dist(unit.x, unit.y, target.x, target.y);
    if (distance < bd && canShoot(world, unit, target)) {
      best = target;
      bd = distance;
    }
  }
  return best;
}
