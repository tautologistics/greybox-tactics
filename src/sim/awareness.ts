// Awareness: what each side knows. The squad's shared sight for fog of war,
// how much gangs have noticed the squad (heat), and how alerts spread through a
// gang.

import { STAT_EFFECT } from '../content/agents.ts';
import { AWARE, REACTION, SQUAD_LINK, STANCES, UNIT_TYPES, ZONE } from '../content/combat.ts';
import type { EventKind } from '../content/events.ts';
import { senseIncident } from './civilians.ts';
import { COVERT } from './cover.ts';
import { chase } from './gangs.ts';
import { clearLine, floorOf, isEnemy, viewBonus } from './lineOfFire.ts';
import { statDelta } from './loadout.ts';
import { TILE, tileOf } from './map.ts';
import { dist, idiv, normalize } from './math.ts';
import { zoneLevelAt, zoneOf } from './mission.ts';
import { unitById } from './spawning.ts';
import { AGENT, AGENT_SPEED, HOSTILE, POLICE, type Unit } from './unit.ts';
import { updateVision } from './vision.ts';
import type { Heat, Incident, World } from './worldState.ts';

/** Civilians notice danger by sight up to this far. */
export const VIEW_MM = 60000;

export function refreshVision(w: World): void {
  const viewers: number[] = [];
  const floors: number[] = [];
  const extra: number[] = [];
  for (const u of w.units) {
    if (u.kind !== AGENT || u.hp <= 0) continue;
    viewers.push(tileOf(u.x), tileOf(u.y));
    const f = floorOf(w, u);
    floors.push(f);
    extra.push(viewBonus(f) + STAT_EFFECT.sight * statDelta(u, 'sight'));
  }
  updateVision(w.map, w.vision, viewers, undefined, floors, extra);
  for (const inc of w.incidents) senseIncident(w, inc);
}

/** A hostile squad takes an agent for one of the squad: any agent not in Covert
 *  stance or who fired lately, and anyone once the squad knows them by sight. */
export function knowsAgent(w: World, group: number, a: Unit): boolean {
  if (a.stance !== COVERT || a.wanted > w.tick) return true;
  const h = w.heat.find((t) => t.group === group);
  return !!h && h.meter >= AWARE.know;
}

/** Put a squad on alert, heading for (x, y). `known`: they saw or were hit by
 *  the agents, so they know them by sight for a while; a noise alone sends them
 *  to look without knowing who they're after. */
export function alertGroup(w: World, group: number, x: number, y: number, known = true, struck = false): void {
  // testing ground: a side told to hold back answers only when shot at
  if (!struck && w.posture[group < 1000 ? 0 : 1] === 0) return;
  // defenders set off by someone in their core are already braced for it
  const z = zoneOf(w, group);
  const react = z && zoneLevelAt(z, x, y) >= 3 ? ZONE.reactPct : 100;
  for (const v of w.units) {
    if ((v.kind !== HOSTILE && v.kind !== POLICE) || v.group !== group || v.hp <= 0) continue;
    if (!v.alert) {
      v.alert = 1;
      v.maxSpeed = AGENT_SPEED;
      v.speed = AGENT_SPEED;
      v.order = 0;
      // a beat to take in what's happening before opening fire
      if (!v.reloading) v.cooldown = Math.max(v.cooldown, idiv((REACTION.base + ((v.id * 7) % (REACTION.spread + 1))) * react, 100));
    }
    v.lastX = x;
    v.lastY = y;
    v.alertTick = w.tick;
  }
  if (known && group < 1000) {
    // a hostile squad that's been set off knows the agents by sight for a while
    const h = heatOf(w, group);
    h.meter = AWARE.max;
    h.seen = w.tick;
    h.x = x;
    h.y = y;
  }
}

/** A hostile squad's awareness record (made on first use). */
export function heatOf(w: World, group: number): Heat {
  let h = w.heat.find((t) => t.group === group);
  if (!h) {
    h = { group, meter: 0, seen: 0, x: 0, y: 0, fed: 0 };
    w.heat.push(h);
  }
  return h;
}

/** Watchful squads grow suspicious of Covert agents: those with a lookout posted, and the mission's guards. */
export function watchful(w: World, group: number): boolean {
  if (w.mission && w.mission.group === group) return true;
  for (const v of w.units) if (v.kind === HOSTILE && v.group === group && v.post && v.hp > 0) return true;
  return false;
}

/** Drain each squad's meter once it has stopped hunting and nobody sees the agents. */
export function coolHeat(w: World): void {
  if (!w.heat.length) return;
  const hunting = new Set<number>();
  for (const v of w.units) if ((v.kind === HOSTILE || v.kind === POLICE) && v.hp > 0 && v.alert) hunting.add(v.group);
  for (const h of w.heat) {
    if (!h.meter) continue;
    if (hunting.has(h.group) && h.meter >= AWARE.know) continue;
    if (w.tick - h.seen > AWARE.hold) h.meter = Math.max(0, h.meter - AWARE.decay);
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
export function awareness(w: World): Awareness {
  const out: Awareness = { level: 0, meter: 0, group: 0, x: 0, y: 0, left: 0, police: false };
  const hunting = new Set<number>();
  for (const v of w.units) if ((v.kind === HOSTILE || v.kind === POLICE) && v.hp > 0 && v.alert) hunting.add(v.group);
  const alive = new Map<number, boolean>();
  for (const v of w.units) if ((v.kind === HOSTILE || v.kind === POLICE) && v.hp > 0) alive.set(v.group, v.kind === POLICE);
  for (const h of w.heat) {
    const g = h.group;
    if (!h.meter || !alive.has(g)) continue;
    const level = h.meter >= AWARE.know ? (hunting.has(g) ? 3 : 2) : 1;
    if (level < out.level || (level === out.level && h.meter <= out.meter)) continue;
    out.level = level;
    out.meter = h.meter;
    out.group = g;
    out.x = h.x;
    out.y = h.y;
    out.left = level === 2 ? Math.max(0, AWARE.hold - (w.tick - h.seen)) + Math.ceil((h.meter - AWARE.know + 1) / AWARE.decay) : 0;
    out.police = !!alive.get(g);
  }
  return out;
}

/** Loud events put idle hostiles on alert and send them to look. */
export function hostilesHear(w: World, inc: Incident, k: EventKind): void {
  if (k.fear <= 0) return;
  const reach = idiv(k.hear * 6, 10);
  for (const u of w.units) {
    if (u.kind !== HOSTILE || u.hp <= 0 || u.alert) continue;
    if (dist(u.x, u.y, inc.x, inc.y) <= reach) alertGroup(w, u.group, inc.x, inc.y, false);
  }
}

/** How far agent a can pick out an enemy. */
export function agentSight(a: Unit): number {
  return UNIT_TYPES[0].spot + STAT_EFFECT.sight * statDelta(a, 'sight') * TILE;
}

/** u sees h, or a squadmate within the squad link does (and tells the others). */
export function squadSees(w: World, u: Unit, h: Unit): boolean {
  const d = dist(u.x, u.y, h.x, h.y);
  if (d <= agentSight(u) && clearLine(w, u, h)) return true;
  const r = SQUAD_LINK.radius;
  if (r <= 0) return false;
  for (const a of w.units) {
    if (a.kind !== AGENT || a === u || a.hp <= 0 || a.ride || dist(a.x, a.y, u.x, u.y) > r) continue;
    if (dist(a.x, a.y, h.x, h.y) <= agentSight(a) && clearLine(w, a, h)) return true;
  }
  return false;
}

/** Enemy gunfire within hearing turns idle agents towards it; Aggressive ones go to look. */
export function hearShot(w: World, s: Unit): void {
  if (s.kind === AGENT || SQUAD_LINK.hear <= 0) return;
  for (const a of w.units) {
    if (a.kind !== AGENT || a.hp <= 0 || a.ride || a.moving || a.focus || dist(a.x, a.y, s.x, s.y) > SQUAD_LINK.hear) continue;
    const cur = a.target ? unitById(w, a.target) : undefined;
    if (cur && cur.hp > 0) continue;
    [a.fx, a.fy] = normalize(s.x - a.x, s.y - a.y);
    if (STANCES[a.stance].chase && !a.duty && !a.hold && !a.board && !a.rail && isEnemy(w, a, s)) chase(w, a, s.x, s.y);
  }
}
