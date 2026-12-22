// SPDX-License-Identifier: Apache-2.0
// Awareness: what each side knows. The squad's shared sight for fog of war,
// how much gangs have noticed the squad (heat), and how alerts spread through a
// gang.

import { STAT_EFFECT } from '#theme/content/agents.ts';
import { AWARE, GANG_HABITS, POLICE_AWARE, REACTION, SQUAD_LINK, STANCES, UNIT_TYPES, ZONE } from '#theme/content/combat.ts';
import type { EventKind } from '#theme/content/events.ts';
import { senseIncident } from './civilians.ts';
import { COVERT } from './cover.ts';
import { wantedLevel } from './police.ts';
import { chasePoint } from './gangs.ts';
import { floorOf, isEnemy, viewBonus } from './lineOfFire.ts';
import { statDelta } from './loadout.ts';
import { TILE, tileOf } from './map.ts';
import { dist, idiv, normalize } from './math.ts';
import { sees, viewCone } from './sight.ts';
import { zoneLevelAt, zoneOf } from './mission.ts';
import { smokyTiles } from './smoke.ts';
import { unitById } from './spawning.ts';
import { AGENT, AGENT_SPEED, HOSTILE, POLICE, type Unit } from './unit.ts';
import { updateVision } from './vision.ts';
import type { Heat, Incident, World } from './worldState.ts';
import { VIEW_MM } from '#theme/content/crowd.ts';
export { VIEW_MM };

export function refreshVision(world: World): void {
  const viewers: number[] = [];
  const floors: number[] = [];
  const extra: number[] = [];
  const cones: number[] = [];
  for (const unit of world.units) {
    if (unit.kind !== AGENT || unit.hp <= 0) continue;
    viewers.push(tileOf(unit.x), tileOf(unit.y));
    cones.push(...viewCone(unit));
    const floor = floorOf(world, unit);
    floors.push(floor);
    extra.push(viewBonus(floor) + STAT_EFFECT.sight * statDelta(unit, 'sight'));
  }
  updateVision(world.map, world.vision, viewers, undefined, floors, extra, smokyTiles(world), cones);
  for (const inc of world.incidents) senseIncident(world, inc);
}

/** Spreads each unit's extra reaction delay by its id (a hash multiplier, engine). */
const STAGGER_MIX = 7;

/** Put a squad on alert, heading for (x, y). `known`: they saw or were hit by
 *  the agents, so they know them by sight for a while; a noise alone sends them
 *  to look without knowing who they're after. */
export function alertGroup(world: World, group: number, x: number, y: number, known = true, struck = false): void {
  // testing ground: a side told to hold back answers only when shot at
  if (!struck && world.posture[group < 1000 ? 0 : 1] === 0) return;
  // defenders set off by someone in their core are already braced for it
  const zone = zoneOf(world, group);
  const react = zone && zoneLevelAt(zone, x, y) >= 3 ? ZONE.reactPct : 100;
  for (const unit of world.units) {
    if ((unit.kind !== HOSTILE && unit.kind !== POLICE) || unit.group !== group || unit.hp <= 0) continue;
    if (!unit.alert) {
      unit.alert = 1;
      unit.maxSpeed = AGENT_SPEED;
      unit.speed = AGENT_SPEED;
      unit.order = 0;
      // a beat to take in what's happening before opening fire
      if (!unit.reloading) unit.cooldown = Math.max(unit.cooldown, idiv((REACTION.base + ((unit.id * STAGGER_MIX) % (REACTION.spread + 1))) * react, 100));
    }
    unit.lastX = x;
    unit.lastY = y;
    unit.alertTick = world.tick;
  }
  if (known && group < 1000) {
    // a hostile squad that's been set off knows the agents by sight for a
    // while: from first recognition, renewed each time the agents engage it
    // (shoot at or hit one of them); just seeing them again doesn't renew it
    const heat = heatOf(world, group);
    if (struck || heat.knownAt === undefined) {
      heat.meter = AWARE.max;
      heat.knownAt = world.tick;
    }
    heat.seen = world.tick;
    heat.x = x;
    heat.y = y;
  }
}

/** A hostile squad's awareness record (made on first use). */
export function heatOf(world: World, group: number): Heat {
  let heat = world.heat.find((heat) => heat.group === group);
  if (!heat) {
    heat = { group, meter: 0, seen: 0, x: 0, y: 0, fed: 0 };
    world.heat.push(heat);
  }
  return heat;
}

/** Watchful squads grow suspicious of Covert agents: those with a lookout posted, and the mission's guards. */
export function watchful(world: World, group: number): boolean {
  if (world.mission && world.mission.group === group) return true;
  for (const unit of world.units) if (unit.kind === HOSTILE && unit.group === group && unit.post && unit.hp > 0) return true;
  return false;
}

/**
 * Drain each squad's meter once it has stopped hunting and nobody sees the
 * agents. Recognition also wears off while they watch: `forget` after the squad
 * came to know the agents or was last engaged by them (AWARE for gangs,
 * POLICE_AWARE for police, where a wanted level holds it off). Covert doesn't
 * speed this up; it shortens the range they recognise from (covertRecognise).
 */
export function coolHeat(world: World): void {
  if (!world.heat.length) return;
  const hunting = new Set<number>();
  for (const unit of world.units) if ((unit.kind === HOSTILE || unit.kind === POLICE) && unit.hp > 0 && unit.alert) hunting.add(unit.group);
  // while there is a wanted level (any agent wanted, or points not yet drained)
  // police don't forget faces in view; out of sight they still cool as usual
  const anyWanted = wantedLevel(world) > 0;
  for (const heat of world.heat) {
    if (!heat.meter) continue;
    const police = heat.group >= 1000;
    const rules = police ? POLICE_AWARE : AWARE;
    if (heat.knownAt !== undefined && !(police && anyWanted) && world.tick - heat.knownAt > rules.forget) {
      heat.meter = Math.max(0, heat.meter - AWARE.decay);
      if (!heat.meter) heat.knownAt = undefined; // a stranger again
      continue;
    }
    if (hunting.has(heat.group) && heat.meter >= AWARE.know) continue;
    if (world.tick - heat.seen > AWARE.hold) heat.meter = Math.max(0, heat.meter - AWARE.decay);
    if (!heat.meter) heat.knownAt = undefined;
  }
}

export interface Awareness {
  /** 0 unseen, 1 suspicious, 2 known on sight (cooling off), 3 hunted. */
  level: number;
  /** The highest meter, 0..AWARE.max. */
  meter: number;
  /** The squad behind it (0 if none) and where it last saw the agents. */
  group: number;
  x: number;
  y: number;
  /** Level 2: ticks until Covert agents can pass that squad again. */
  left: number;
  /** The squad is police rather than a gang. */
  police: boolean;
}

/** The most alarmed gang's or police squad's awareness, for the HUD. */
export function awareness(world: World): Awareness {
  const out: Awareness = { level: 0, meter: 0, group: 0, x: 0, y: 0, left: 0, police: false };
  const hunting = new Set<number>();
  for (const unit of world.units) if ((unit.kind === HOSTILE || unit.kind === POLICE) && unit.hp > 0 && unit.alert) hunting.add(unit.group);
  const alive = new Map<number, boolean>();
  for (const unit of world.units) if ((unit.kind === HOSTILE || unit.kind === POLICE) && unit.hp > 0) alive.set(unit.group, unit.kind === POLICE);
  const anyWanted = wantedLevel(world) > 0;
  for (const heat of world.heat) {
    const group = heat.group;
    if (!heat.meter || !alive.has(group)) continue;
    const level = heat.meter >= AWARE.know ? (hunting.has(group) ? 3 : 2) : 1;
    if (level < out.level || (level === out.level && heat.meter <= out.meter)) continue;
    out.level = level;
    out.meter = heat.meter;
    out.group = group;
    out.x = heat.x;
    out.y = heat.y;
    if (level === 2) {
      // the meter starts to drain at whichever comes first: the end of the
      // memory after last seeing them, or forgetting (coolHeat; police don't
      // forget while there is a wanted level)
      let drainAt = heat.seen + AWARE.hold;
      const police = group >= 1000;
      if (heat.knownAt !== undefined && !(police && anyWanted)) drainAt = Math.min(drainAt, heat.knownAt + (police ? POLICE_AWARE : AWARE).forget);
      out.left = Math.max(0, drainAt - world.tick) + Math.ceil((heat.meter - AWARE.know + 1) / AWARE.decay);
    } else out.left = 0;
    out.police = !!alive.get(group);
  }
  return out;
}

/** Loud events put idle hostiles on alert and send them to look. */
export function hostilesHear(world: World, inc: Incident, kind: EventKind): void {
  if (!kind.gangsLook) return;
  const reach = idiv(kind.hear * GANG_HABITS.hearPct, 100);
  for (const unit of world.units) {
    if (unit.kind !== HOSTILE || unit.hp <= 0 || unit.alert) continue;
    if (dist(unit.x, unit.y, inc.x, inc.y) <= reach) alertGroup(world, unit.group, inc.x, inc.y, false);
  }
}

/** How far agent a can pick out an enemy. */
export function agentSight(agent: Unit): number {
  return UNIT_TYPES[0].spot + STAT_EFFECT.sight * statDelta(agent, 'sight') * TILE;
}

/** The unit sees the hostile, or a squadmate within the squad link does (and tells the others). */
export function squadSees(world: World, unit: Unit, hostile: Unit): boolean {
  const distance = dist(unit.x, unit.y, hostile.x, hostile.y);
  if (distance <= agentSight(unit) && sees(world, unit, hostile)) return true;
  const reach = SQUAD_LINK.radius;
  if (reach <= 0) return false;
  for (const agent of world.units) {
    if (agent.kind !== AGENT || agent === unit || agent.hp <= 0 || agent.ride || dist(agent.x, agent.y, unit.x, unit.y) > reach) continue;
    if (dist(agent.x, agent.y, hostile.x, hostile.y) <= agentSight(agent) && sees(world, agent, hostile)) return true;
  }
  return false;
}

/** Enemy gunfire within hearing turns idle agents towards it (not Covert ones,
 *  who keep up their act); Pursue ones go to look. */
export function hearShot(world: World, shooter: Unit): void {
  if (shooter.kind === AGENT || SQUAD_LINK.hear <= 0) return;
  for (const agent of world.units) {
    if (agent.kind !== AGENT || agent.hp <= 0 || agent.ride || agent.moving || agent.focus || agent.stance === COVERT || dist(agent.x, agent.y, shooter.x, shooter.y) > SQUAD_LINK.hear) continue;
    const cur = agent.target ? unitById(world, agent.target) : undefined;
    if (cur && cur.hp > 0) continue;
    [agent.fx, agent.fy] = normalize(shooter.x - agent.x, shooter.y - agent.y);
    if (STANCES[agent.stance].chase && !agent.duty && !agent.hold && !agent.board && !agent.rail && isEnemy(world, agent, shooter)) chasePoint(world, agent, shooter.x, shooter.y);
  }
}
