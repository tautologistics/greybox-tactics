// SPDX-License-Identifier: Apache-2.0
// The mission and gang zones: the target to eliminate, extraction, and the
// turf each gang guards with its alarm level.

import { LOOKOUT, MISSION_PICK, STANCES, ZONE } from '#theme/content/combat.ts';
import { EVENT_KINDS } from '#theme/content/events.ts';
import { alertGroup } from './awareness.ts';
import { addEvent } from './civilians.ts';
import { isEnemy } from './lineOfFire.ts';
import { tileCenter, tileOf } from './map.ts';
import { dist, idiv } from './math.ts';
import { nextInt } from './rng.ts';
import { addUnit, crossings, unitById } from './spawning.ts';
import { canShoot } from './squad.ts';
import { AGENT, HOSTILE, POLICE, type Unit } from './unit.ts';
import { EXTRACT_RADIUS, MISSION_EXTRACT, MISSION_GUARDS, MISSION_LOST, MISSION_RUNNING, MISSION_WON, TARGET_HP_PCT, type World, type Zone } from './worldState.ts';

/**
 * Post the target and its guards at a crossing far from the agents (one of the
 * farthest few, picked by the seed), and put extraction on a crossing on the
 * agents' side of the city but clear of where they start.
 */
/** The mission target's own squad number, above any gang squad's (engine bookkeeping). */
export const TARGET_GROUP = 900;

export function setupMission(world: World): void {
  const map = world.map;
  const all = crossings(map);
  if (all.length === 0) return;
  const far = all
    .map((cell) => ({ c: cell, d: dist(cell[0], cell[1], map.spawnX, map.spawnY) }))
    .sort((a, b) => b.d - a.d || a.c[1] - b.c[1] || a.c[0] - b.c[0]);
  const pick = far[nextInt(world.rng, Math.min(MISSION_PICK.targetFrom, far.length))].c;
  const group = TARGET_GROUP;
  const px = tileCenter(pick[0]);
  const py = tileCenter(pick[1]);
  const target = addUnit(world, HOSTILE, px, py);
  target.group = group;
  target.maxHp = target.hp = idiv(target.hp * TARGET_HP_PCT, 100);
  for (let i = 0; i < MISSION_GUARDS; i++) {
    const corner = (i + 1) & 3;
    const guard = addUnit(world, HOSTILE, px + ((corner & 1) * 2 - 1) * 1400, py + ((corner >> 1) * 2 - 1) * 1400);
    guard.group = group;
  }
  // extraction: away from the target, as near the start as possible but not on it
  const span = dist(pick[0], pick[1], map.spawnX, map.spawnY);
  const near = all
    .filter((cell) => dist(cell[0], cell[1], map.spawnX, map.spawnY) >= MISSION_PICK.extractAway && dist(cell[0], cell[1], pick[0], pick[1]) * 2 >= span)
    .map((cell) => ({ c: cell, d: dist(cell[0], cell[1], map.spawnX, map.spawnY) }))
    .sort((first, second) => first.d - second.d || first.c[1] - second.c[1] || first.c[0] - second.c[0]);
  const best: [number, number] = near.length ? near[nextInt(world.rng, Math.min(MISSION_PICK.extractFrom, near.length))].c : [map.spawnX, map.spawnY];
  world.mission = { target: target.id, group, postX: px, postY: py, ex: tileCenter(best[0]), ey: tileCenter(best[1]), state: MISSION_RUNNING, endTick: -1 };
}

/** Advance the mission: target down opens extraction; all agents there wins; all agents down loses. */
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
  if (alive === 0) {
    ms.state = MISSION_LOST;
    ms.endTick = world.tick;
    return;
  }
  if (ms.state === MISSION_RUNNING) {
    const target = unitById(world, ms.target);
    if (target && target.hp > 0) return;
    ms.state = MISSION_EXTRACT;
    // the target's people raise the alarm
    const tx = target ? target.x : ms.postX;
    const ty = target ? target.y : ms.postY;
    const alarm = EVENT_KINDS.findIndex((kind) => kind.id === 'alarm');
    if (alarm >= 0) addEvent(world, alarm, tx, ty);
    alertGroup(world, ms.group, tx, ty);
    return;
  }
  if (home === alive) {
    ms.state = MISSION_WON;
    ms.endTick = world.tick;
  }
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
    if (target.hp <= 0 || (target.kind !== HOSTILE && target.kind !== POLICE) || !inZone(unit, target)) continue;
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
