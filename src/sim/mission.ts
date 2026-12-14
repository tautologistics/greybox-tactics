// The mission and gang zones: the target to eliminate, extraction, and the
// turf each gang guards with its alarm level.

import { LOOKOUT, STANCES, ZONE } from '../content/combat.ts';
import { EVENT_KINDS } from '../content/events.ts';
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
export function setupMission(w: World): void {
  const m = w.map;
  const all = crossings(m);
  if (all.length === 0) return;
  const far = all
    .map((c) => ({ c, d: dist(c[0], c[1], m.spawnX, m.spawnY) }))
    .sort((a, b) => b.d - a.d || a.c[1] - b.c[1] || a.c[0] - b.c[0]);
  const pick = far[nextInt(w.rng, Math.min(4, far.length))].c;
  const group = 900;
  const px = tileCenter(pick[0]);
  const py = tileCenter(pick[1]);
  const target = addUnit(w, HOSTILE, px, py);
  target.group = group;
  target.maxHp = target.hp = idiv(target.hp * TARGET_HP_PCT, 100);
  for (let i = 0; i < MISSION_GUARDS; i++) {
    const a = (i + 1) & 3;
    const g = addUnit(w, HOSTILE, px + ((a & 1) * 2 - 1) * 1400, py + ((a >> 1) * 2 - 1) * 1400);
    g.group = group;
  }
  // extraction: away from the target, as near the start as possible but not on it
  const span = dist(pick[0], pick[1], m.spawnX, m.spawnY);
  const near = all
    .filter((c) => dist(c[0], c[1], m.spawnX, m.spawnY) >= 20 && dist(c[0], c[1], pick[0], pick[1]) * 2 >= span)
    .map((c) => ({ c, d: dist(c[0], c[1], m.spawnX, m.spawnY) }))
    .sort((p, q) => p.d - q.d || p.c[1] - q.c[1] || p.c[0] - q.c[0]);
  const best: [number, number] = near.length ? near[nextInt(w.rng, Math.min(3, near.length))].c : [m.spawnX, m.spawnY];
  w.mission = { target: target.id, group, postX: px, postY: py, ex: tileCenter(best[0]), ey: tileCenter(best[1]), state: MISSION_RUNNING, endTick: -1 };
}

/** Advance the mission: target down opens extraction; all agents there wins; all agents down loses. */
export function updateMission(w: World): void {
  const ms = w.mission;
  if (!ms || ms.state >= MISSION_WON) return;
  let alive = 0;
  let home = 0;
  for (const u of w.units) {
    if (u.kind !== AGENT || u.hp <= 0) continue;
    alive++;
    if (dist(u.x, u.y, ms.ex, ms.ey) <= EXTRACT_RADIUS) home++;
  }
  if (alive === 0) {
    ms.state = MISSION_LOST;
    ms.endTick = w.tick;
    return;
  }
  if (ms.state === MISSION_RUNNING) {
    const t = unitById(w, ms.target);
    if (t && t.hp > 0) return;
    ms.state = MISSION_EXTRACT;
    // the target's people raise the alarm
    const tx = t ? t.x : ms.postX;
    const ty = t ? t.y : ms.postY;
    const alarm = EVENT_KINDS.findIndex((k) => k.id === 'alarm');
    if (alarm >= 0) addEvent(w, alarm, tx, ty);
    alertGroup(w, ms.group, tx, ty);
    return;
  }
  if (home === alive) {
    ms.state = MISSION_WON;
    ms.endTick = w.tick;
  }
}

/** The mission's compound, and the first few gang squads without a lookout hold hideouts. */
export function makeZones(w: World): void {
  if (w.mission) w.zones.push({ group: w.mission.group, x: w.mission.postX, y: w.mission.postY });
  const starts = new Map<number, Unit>();
  for (const u of w.units) if (u.kind === HOSTILE && u.group && u.group < 900 && !starts.has(u.group)) starts.set(u.group, u);
  const groups = [...starts.keys()].sort((a, b) => a - b);
  let made = 0;
  for (let gi = 0; gi < groups.length && made < w.opts.hideouts; gi++) {
    // lookouts go to every LOOKOUT.every-th group from the first; hideouts take the others
    if (w.opts.lookouts && gi % LOOKOUT.every === 0) continue;
    const s = starts.get(groups[gi])!;
    w.zones.push({ group: groups[gi], x: tileCenter(tileOf(s.x)), y: tileCenter(tileOf(s.y)) });
    made++;
  }
}

export function zoneOf(w: World, group: number): Zone | undefined {
  for (const z of w.zones) if (z.group === group) return z;
  return undefined;
}

/** How deep (x, y) is in zone z: 0 outside, 1 keep out, 2 warning, 3 too close. */
export function zoneLevelAt(z: Zone, x: number, y: number): number {
  const d = dist(x, y, z.x, z.y);
  if (d > ZONE.radius) return 0;
  if (d > idiv(ZONE.radius * ZONE.warnPct, 100)) return 1;
  if (d > idiv(ZONE.radius * ZONE.corePct, 100)) return 2;
  return 3;
}

/** The deepest zone level any living agent on foot stands at, and which zone. */
export function zoneAlarm(w: World): { level: number; zone: Zone | null } {
  let level = 0;
  let zone: Zone | null = null;
  for (const z of w.zones) {
    if (!w.units.some((d) => d.kind === HOSTILE && d.group === z.group && d.hp > 0)) continue;
    for (const a of w.units) {
      if (a.kind !== AGENT || a.hp <= 0) continue;
      const l = zoneLevelAt(z, a.x, a.y);
      if (l > level) {
        level = l;
        zone = z;
      }
    }
  }
  return { level, zone };
}

/** Is t inside u's fire or guard zone? */
export function inZone(u: Unit, t: Unit): boolean {
  return dist(t.x, t.y, u.dutyX, u.dutyY) <= u.dutyR;
}

/** Fire here: the nearest hostile or officer in the zone, alerted or not; failing
 *  that, whoever is shooting at u if its stance fires at will; else none (and
 *  combat fires at the spot itself). */
export function zoneTarget(w: World, u: Unit): Unit | null {
  let best: Unit | null = null;
  let bd = Infinity;
  for (const t of w.units) {
    if (t.hp <= 0 || (t.kind !== HOSTILE && t.kind !== POLICE) || !inZone(u, t)) continue;
    const d = dist(u.x, u.y, t.x, t.y);
    if (d < bd && canShoot(w, u, t)) {
      best = t;
      bd = d;
    }
  }
  if (best || !STANCES[u.stance].fireAtWill) return best;
  for (const t of w.units) {
    if (t.target !== u.id || t.hp <= 0 || !isEnemy(w, u, t)) continue;
    const d = dist(u.x, u.y, t.x, t.y);
    if (d < bd && canShoot(w, u, t)) {
      best = t;
      bd = d;
    }
  }
  return best;
}
