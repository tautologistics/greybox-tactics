// SPDX-License-Identifier: Apache-2.0
// Squad tactics: take cover, advance, fall back and flank. Every one is the
// same thing with different weights: each unit rates the open spots around it
// (rateSpot) against the enemies its side knows about, and the group shares
// the best spots out so no two head for the same one. Take cover is done at
// once. Advance and fall back go in bounds: one half moves while the other
// stays and covers it, then they swap, until the tactic has done its job. A
// flank sends half the group round to the enemy's side while the rest take
// cover. Agents get them as orders; gangs and police choose them for
// themselves (sideTactics) from how the fight is going and their nerve.

import { SIDE_TACTICS, SQUAD_PLANS, TACTICS, TAKE_COVER } from '#theme/content/combat.ts';
import type { CoverCmd } from './commands.ts';
import { coverAgainst } from './cover.ts';
import { fireLine, isEnemy } from './lineOfFire.ts';
import { longestReach } from './loadout.ts';
import { TILE, isBlocked, tileCenter, tileOf } from './map.ts';
import { dist, idiv, isqrt, normalize, ONE } from './math.ts';
import { sees } from './sight.ts';
import { legSpeed, routeUnit } from './movement.ts';
import { nerveOf } from './nerve.ts';
import { pathLength } from './path.ts';
import { stopHere } from './riding.ts';
import { unitById } from './spawning.ts';
import { AGENT, CIVILIAN, HOSTILE, POLICE, armed, setPost, TACTIC_ADVANCE, TACTIC_FALL_BACK, TACTIC_FLANK, type Unit } from './unit.ts';
import type { World } from './worldState.ts';

/** The weights a tactic rates spots by (TACTICS and TAKE_COVER, combat.ts). */
interface Profile {
  reach: number;
  perTile: number;
  cover: number;
  exposed: number;
  shot: number;
  nearer: number;
  further: number;
  keepOff: number;
  flank: number;
  bare: number;
  /** Score for each tile nearer the tactic's goal (Unit.tacticGoalX/Y), when it has one. */
  goal: number;
}

/** Where an enemy is, or a spot weighed as though one stood there (a plan's spot). */
type Threat = Pick<Unit, 'x' | 'y' | 'layer'>;

/** Take cover's weights: nearest, heavily away from danger (TAKE_COVER). */
function coverProfile(): Profile {
  const c = TAKE_COVER;
  return { reach: c.reach, perTile: c.perTile, cover: c.cover, exposed: c.exposed, shot: c.shot, nearer: -c.closer, further: c.away, keepOff: c.keepOff, flank: 0, bare: 0, goal: 0 };
}

function profileOf(tactic: number): Profile {
  if (tactic === TACTIC_ADVANCE) return TACTICS.advance;
  if (tactic === TACTIC_FALL_BACK) return TACTICS.fallBack;
  if (tactic === TACTIC_FLANK) return TACTICS.flank;
  return coverProfile();
}

/** The tactic's goal is pulled toward (advance, fall back) rather than weighed as an enemy (take cover, flank). */
const pulled = (tactic: number): boolean => tactic === TACTIC_ADVANCE || tactic === TACTIC_FALL_BACK;

/** The unit's tactic has a goal spot. */
const hasGoal = (unit: Unit): boolean => unit.tacticGoalX >= 0;

/** The enemies to weigh a spot against: those known, and a goal weighed as an enemy (take cover round a spot, flank it). */
function threatsFor(world: World, unit: Unit, tactic: number): Threat[] {
  const known: Threat[] = knownThreats(world, unit);
  if (hasGoal(unit) && !pulled(tactic)) known.push({ x: unit.tacticGoalX, y: unit.tacticGoalY, layer: 0 });
  return known;
}

/** Directions used to rate a spot when no enemy is known: the eight around it, far off. */
const AROUND = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/**
 * The enemies a unit's side knows about, nearest first (at most
 * TAKE_COVER.maxThreats within TAKE_COVER.threatReach tiles). For an agent:
 * those in the squad's sight now or shooting at an agent. For a gang member
 * or officer: those its squad is shooting at or being shot by, and those it
 * can see itself.
 */
export function knownThreats(world: World, unit: Unit): Unit[] {
  const map = world.map;
  const reach = TAKE_COVER.threatReach * TILE;
  const found: { unit: Unit; d: number }[] = [];
  for (const other of world.units) {
    if (other.hp <= 0 || other === unit || !isEnemy(world, unit, other)) continue;
    const d = dist(unit.x, unit.y, other.x, other.y);
    if (d > reach) continue;
    let known: boolean;
    if (unit.kind === AGENT) {
      const tx = tileOf(other.x);
      const ty = tileOf(other.y);
      const inSight = tx >= 0 && ty >= 0 && tx < map.w && ty < map.h && world.vision.vis[ty * map.w + tx] === 1;
      known = inSight || (other.target > 0 && unitById(world, other.target)?.kind === AGENT);
    } else {
      known = squadFights(world, unit, other) || sees(world, unit, other);
    }
    if (known) found.push({ unit: other, d });
  }
  // nearest first, ties by id, so the same world always weighs the same enemies
  found.sort((a, b) => a.d - b.d || a.unit.id - b.unit.id);
  return found.slice(0, TAKE_COVER.maxThreats).map((f) => f.unit);
}

/** Someone in this unit's squad is shooting at `other`, or being shot at by it. */
function squadFights(world: World, unit: Unit, other: Unit): boolean {
  const mate = other.target ? unitById(world, other.target) : undefined;
  if (mate && mate.kind === unit.kind && mate.group === unit.group) return true;
  for (const m of world.units) if (m.hp > 0 && m.kind === unit.kind && m.group === unit.group && m.target === other.id) return true;
  return false;
}

/** Whether tile (x, y) is closer than keepOff to a weighed enemy, and closer to it than the unit
 *  is now: such a spot is never picked, so nobody runs up beside an enemy. */
function besideThreat(unit: Unit, x: number, y: number, threats: Threat[], keepOff: number): boolean {
  const cx = tileCenter(x);
  const cy = tileCenter(y);
  for (const threat of threats) {
    const there = dist(cx, cy, threat.x, threat.y);
    if (there < keepOff * TILE && there < dist(unit.x, unit.y, threat.x, threat.y)) return true;
  }
  return false;
}

/**
 * How good tile (x, y) is for this unit under a tactic's weights: cover and
 * shots against each threat, less the walk, plus or minus how much nearer the
 * threats it is, plus for a flank how far round their side it comes and how
 * open they are to it. `cx, cy` is the middle of the group (mm), for the flank.
 */
function rateSpot(world: World, unit: Unit, x: number, y: number, threats: Threat[], range: number, p: Profile, gx: number, gy: number, pull: boolean): number {
  const map = world.map;
  const walk = Math.max(Math.abs(x - tileOf(unit.x)), Math.abs(y - tileOf(unit.y)));
  let score = -walk * p.perTile;
  // sent toward a spot: each tile nearer it than the unit is now
  if (pull && hasGoal(unit)) score += Math.trunc(((dist(unit.x, unit.y, unit.tacticGoalX, unit.tacticGoalY) - dist(tileCenter(x), tileCenter(y), unit.tacticGoalX, unit.tacticGoalY)) * p.goal) / TILE);
  if (threats.length === 0) {
    // nobody known yet: the spot with the most sides shielded
    for (const [dx, dy] of AROUND) score += coverAgainst(map, x, y, x + dx * 8, y + dy * 8) * p.cover;
    return score;
  }
  const sx = tileCenter(x);
  const sy = tileCenter(y);
  // how much nearer (negative) or further (positive) the spot is from the threats, averaged, in mm
  let further = 0;
  for (const threat of threats) further += dist(sx, sy, threat.x, threat.y) - dist(unit.x, unit.y, threat.x, threat.y);
  further = Math.trunc(further / threats.length);
  score += Math.trunc((further < 0 ? -further * p.nearer : further * p.further) / TILE);
  for (const threat of threats) {
    const tx = tileOf(threat.x);
    const ty = tileOf(threat.y);
    const cover = threat.layer ? 0 : coverAgainst(map, x, y, tx, ty);
    const clear = fireLine(map, x, y, tx, ty);
    score += cover * p.cover;
    if (cover === 0 && clear) score -= p.exposed;
    const inRange = clear && dist(sx, sy, threat.x, threat.y) <= range;
    if (inRange) score += p.shot;
    if (p.flank) {
      // round to its side: the angle at the threat between the spot and the
      // group, counted up to a right angle
      const ax = sx - threat.x;
      const ay = sy - threat.y;
      const bx = gx - threat.x;
      const by = gy - threat.y;
      const la = isqrt(ax * ax + ay * ay);
      const lb = isqrt(bx * bx + by * by);
      if (la > 0 && lb > 0) {
        const cos = Math.trunc(((ax * bx + ay * by) * ONE) / (la * lb));
        score += idiv(p.flank * Math.min(ONE, ONE - cos), ONE);
      }
    }
    if (p.bare && inRange && !threat.layer && coverAgainst(map, tx, ty, x, y) === 0) score += p.bare;
  }
  return score;
}

/** Another fighter (not one of this group) stands on or is heading for the spot. */
function heldByOther(world: World, ids: Set<number>, x: number, y: number): boolean {
  for (const other of world.units) {
    if (ids.has(other.id) || other.hp <= 0 || other.kind === CIVILIAN) continue;
    if (dist(other.x, other.y, x, y) < TAKE_COVER.held) return true;
    if (other.moving && dist(other.goalX, other.goalY, x, y) < TAKE_COVER.held) return true;
  }
  return false;
}

/** The middle of a group (mm). */
function middleOf(units: Unit[]): [number, number] {
  let x = 0;
  let y = 0;
  for (const u of units) {
    x += u.x;
    y += u.y;
  }
  return [Math.trunc(x / units.length), Math.trunc(y / units.length)];
}

/**
 * Send one unit to the best free spot under `profile`; returns the tile it
 * took (where it stands, if that is best), or null if it found none.
 */
function sendToSpot(world: World, unit: Unit, ids: Set<number>, claimed: number[][], profile: Profile, gx: number, gy: number, tactic: number): number[] | null {
  const map = world.map;
  const ux = tileOf(unit.x);
  const uy = tileOf(unit.y);
  const threats = threatsFor(world, unit, tactic);
  const pull = pulled(tactic);
  const range = longestReach(unit);
  const spots: { x: number; y: number; score: number }[] = [];
  for (let dy = -profile.reach; dy <= profile.reach; dy++) {
    for (let dx = -profile.reach; dx <= profile.reach; dx++) {
      const x = ux + dx;
      const y = uy + dy;
      if (x < 0 || y < 0 || x >= map.w || y >= map.h || isBlocked(map, x, y)) continue;
      if (claimed.some(([cx, cy]) => Math.max(Math.abs(cx - x), Math.abs(cy - y)) < TAKE_COVER.apart)) continue;
      if (heldByOther(world, ids, tileCenter(x), tileCenter(y))) continue;
      if (besideThreat(unit, x, y, threats, profile.keepOff)) continue;
      spots.push({ x, y, score: rateSpot(world, unit, x, y, threats, range, profile, gx, gy, pull) });
    }
  }
  // best first; ties go to the nearer tile, then to the lower row and column
  spots.sort((a, b) => b.score - a.score || Math.abs(a.x - ux) + Math.abs(a.y - uy) - (Math.abs(b.x - ux) + Math.abs(b.y - uy)) || a.y - b.y || a.x - b.x);
  // face the nearest known enemy once there
  const facing = threats[0];
  for (const spot of spots.slice(0, TAKE_COVER.tries)) {
    const tx = tileCenter(spot.x);
    const ty = tileCenter(spot.y);
    unit.order = 0;
    unit.chasing = 0;
    unit.pace = 0;
    unit.focus = 0;
    unit.duty = 0;
    unit.repaths = 0;
    if (unit.hold === 2) unit.hold = 0;
    const [fx, fy] = facing && (facing.x !== tx || facing.y !== ty) ? normalize(facing.x - tx, facing.y - ty) : [0, 0];
    unit.goalFx = fx;
    unit.goalFy = fy;
    if (spot.x === ux && spot.y === uy) {
      // already the best spot: stay, and make it its post
      stopHere(unit);
      setPost(unit, unit.x, unit.y);
      return [spot.x, spot.y];
    }
    if (!routeUnit(world, unit, tx, ty)) continue;
    if (pathLength(unit.x, unit.y, unit.path) > TAKE_COVER.maxPath * TILE) {
      stopHere(unit);
      continue;
    }
    // run there
    unit.legs[4] = 1;
    unit.speed = legSpeed(unit);
    setPost(unit, tx, ty);
    return [spot.x, spot.y];
  }
  return null;
}

/** On foot on the street, alive: someone a tactic can move. */
function canMove(unit: Unit | undefined): unit is Unit {
  // no one without a gun is sent forward, round or back with the squad
  return !!unit && unit.hp > 0 && !unit.ride && !unit.layer && unit.kind !== CIVILIAN && armed(unit);
}

/** Send each of `movers` in turn (lowest id first) to its best spot, keeping clear of
 *  `claimed` and of each other; returns how many set off. */
function moveHalf(world: World, movers: Unit[], ids: Set<number>, claimed: number[][], profile: Profile, gx: number, gy: number, tactic: number): number {
  let went = 0;
  for (const unit of movers) {
    const before = [tileOf(unit.x), tileOf(unit.y)];
    const took = sendToSpot(world, unit, ids, claimed, profile, gx, gy, tactic);
    if (!took) continue;
    claimed.push(took);
    if (took[0] !== before[0] || took[1] !== before[1]) went++;
  }
  return went;
}

/**
 * Give a tactic to a group (the take-cover order, from the player or a side
 * choosing for itself). 0 takes cover at once. Advance and fall back send
 * every other unit (by id) now, the rest covering them; a flank sends every
 * other unit round while the rest take cover.
 */
export function applyTactic(world: World, ids: number[], tactic: number, goal?: [number, number]): void {
  const group = [...ids].sort((a, b) => a - b).map((id) => unitById(world, id)).filter(canMove);
  if (!group.length) return;
  const set = new Set(group.map((u) => u.id));
  const [gx, gy] = middleOf(group);
  const claimed: number[][] = [];
  for (const unit of group) {
    unit.tactic = 0;
    unit.bound = 0;
    unit.bounds = 0;
    // a goal spot (a squad plan's): toward it, or round it as though an enemy stood there
    [unit.tacticGoalX, unit.tacticGoalY] = goal ?? [-1, -1];
  }
  if (!tactic) {
    moveHalf(world, group, set, claimed, coverProfile(), gx, gy, 0);
    for (const unit of group) unit.tacticGoalX = unit.tacticGoalY = -1;
    return;
  }
  const movers: Unit[] = [];
  const cover: Unit[] = [];
  group.forEach((unit, i) => {
    unit.tactic = tactic;
    unit.tacticSet = group[0].id;
    unit.bound = group.length > 1 && i % 2 ? 1 : 0;
    (unit.bound ? cover : movers).push(unit);
  });
  // the ones covering hold their tiles (a flank's take cover first)
  for (const unit of cover) claimed.push([tileOf(unit.x), tileOf(unit.y)]);
  if (tactic === TACTIC_FLANK) {
    claimed.length = 0;
    moveHalf(world, cover, set, claimed, coverProfile(), gx, gy, 0);
  }
  moveHalf(world, movers, set, claimed, profileOf(tactic), gx, gy, tactic);
  for (const unit of movers) unit.bounds = 1;
}

/** The take-cover order (and the other tactics, `tactic` set). */
export function applyTakeCover(world: World, command: CoverCmd): void {
  applyTactic(
    world,
    command.ids.filter((id) => unitById(world, id)?.kind === AGENT),
    command.tactic ?? 0,
  );
}

/** End a group's tactic: each stays where it is, its post there. */
function endTactic(world: World, group: Unit[]): void {
  for (const unit of group) {
    unit.tactic = 0;
    unit.tacticSet = 0;
    unit.bound = 0;
    unit.bounds = 0;
    unit.tacticAt = world.tick;
    unit.tacticGoalX = unit.tacticGoalY = -1;
  }
}

/** Everyone in the group is within SQUAD_PLANS.near tiles of the goal. */
export function atGoal(group: Unit[], x: number, y: number): boolean {
  return group.every((u) => dist(u.x, u.y, x, y) <= SQUAD_PLANS.near * TILE);
}

/** The tactic has done its job (or run its course). */
function tacticDone(world: World, group: Unit[], tactic: number): boolean {
  const most = Math.max(...group.map((u) => u.bounds));
  // toward a spot: there, or as far as it goes
  if (pulled(tactic) && hasGoal(group[0])) return most >= SQUAD_PLANS.bounds || atGoal(group, group[0].tacticGoalX, group[0].tacticGoalY);
  if (tactic === TACTIC_FLANK) return most >= TACTICS.flank.bounds;
  const profile = tactic === TACTIC_ADVANCE ? TACTICS.advance : TACTICS.fallBack;
  if (most >= profile.bounds) return true;
  const threatsOf = group.map((u) => knownThreats(world, u));
  if (threatsOf.every((t) => t.length === 0)) return true;
  if (tactic === TACTIC_ADVANCE) {
    // everyone has a shot at someone it knows of
    return group.every((u, i) => {
      const range = longestReach(u);
      return threatsOf[i].some((t) => dist(u.x, u.y, t.x, t.y) <= range && fireLine(world.map, tileOf(u.x), tileOf(u.y), tileOf(t.x), tileOf(t.y)));
    });
  }
  // fall back: nobody known within clearAt of anyone
  const clear = profile.clearAt * TILE;
  return group.every((u, i) => threatsOf[i].every((t) => dist(u.x, u.y, t.x, t.y) > clear));
}

/** How often (ticks) a group under a tactic is looked at. */
const TACTIC_EVERY = 5;

/**
 * Each group under a tactic: once the half that was moving has got where it
 * was going, the tactic ends if it has done its job; otherwise the halves swap
 * and the other half moves. One who falls, gets in a car or climbs off the
 * street drops out of it.
 */
export function tacticStep(world: World): void {
  if (world.tick % TACTIC_EVERY !== 0) return;
  const sets = new Map<number, Unit[]>();
  for (const unit of world.units) {
    if (!unit.tactic) continue;
    if (!canMove(unit)) {
      endTactic(world, [unit]);
      continue;
    }
    const list = sets.get(unit.tacticSet);
    if (list) list.push(unit);
    else sets.set(unit.tacticSet, [unit]);
  }
  for (const group of sets.values()) {
    const movers = group.filter((u) => u.bound === 0);
    if (movers.some((u) => u.moving)) continue;
    const tactic = group[0].tactic;
    if (tacticDone(world, group, tactic)) {
      endTactic(world, group);
      continue;
    }
    // swap: the half that covered moves, the half that moved covers
    if (group.length > 1) for (const unit of group) unit.bound ^= 1;
    const next = group.filter((u) => u.bound === 0);
    const claimed = group.filter((u) => u.bound === 1).map((u) => [tileOf(u.x), tileOf(u.y)]);
    const [gx, gy] = middleOf(group);
    const went = moveHalf(world, next, new Set(group.map((u) => u.id)), claimed, profileOf(tactic), gx, gy, tactic);
    for (const unit of next) unit.bounds++;
    // nowhere better for anyone to go: it has gone as far as it can
    if (!went && group.every((u) => !u.moving)) endTactic(world, group);
  }
}

/** Squads of a kind (gangs or police) with someone alive, and how many fell. */
function squadsOf(world: World, kind: number): Map<number, { alive: Unit[]; down: number }> {
  const squads = new Map<number, { alive: Unit[]; down: number }>();
  for (const unit of world.units) {
    if (unit.kind !== kind) continue;
    let squad = squads.get(unit.group);
    if (!squad) squads.set(unit.group, (squad = { alive: [], down: 0 }));
    if (unit.hp > 0) squad.alive.push(unit);
    else squad.down++;
  }
  return squads;
}

/**
 * Gangs and police choose tactics for themselves (SIDE_TACTICS): a squad in a
 * fight with agents, with no tactic under way and none just ended, falls back
 * when it has lost too many and its nerve won't hold; flanks when it is enough
 * and bold enough and the agents it knows mostly have cover from it; advances
 * when it is bold and outnumbers them. Otherwise each fights as it always has.
 */
export function sideTactics(world: World): void {
  const s = SIDE_TACTICS;
  if (world.tick % s.every !== 0) return;
  for (const kind of [HOSTILE, POLICE]) {
    for (const [, squad] of squadsOf(world, kind)) {
      const ready = squad.alive.filter((u) => canMove(u) && !u.post);
      if (!ready.length || squad.alive.some((u) => u.tactic || (u.tacticAt >= 0 && world.tick - u.tacticAt < s.rest))) continue;
      // in a fight with agents: someone is shooting at one
      const foes = new Set<Unit>();
      for (const u of squad.alive) {
        const target = u.target ? unitById(world, u.target) : undefined;
        if (target && target.kind === AGENT && target.hp > 0) foes.add(target);
      }
      if (!foes.size) continue;
      const nerve = idiv(ready.reduce((sum, u) => sum + nerveOf(u), 0), ready.length);
      const total = squad.alive.length + squad.down;
      const ids = ready.map((u) => u.id);
      if (squad.down * 100 >= total * s.lossPct && nerve < s.holdNerve) {
        applyTactic(world, ids, TACTIC_FALL_BACK);
        continue;
      }
      if (ready.length >= s.flankFrom && nerve >= s.flankNerve) {
        // the agents it is fighting mostly have cover from where it stands
        let covered = 0;
        for (const foe of foes) {
          const behind = ready.filter((u) => !foe.layer && coverAgainst(world.map, tileOf(foe.x), tileOf(foe.y), tileOf(u.x), tileOf(u.y)) > 0).length;
          if (behind * 2 > ready.length) covered++;
        }
        if (covered * 2 > foes.size) {
          applyTactic(world, ids, TACTIC_FLANK);
          continue;
        }
      }
      if (nerve >= s.advanceNerve && squad.alive.length * 100 >= foes.size * s.outnumberPct) applyTactic(world, ids, TACTIC_ADVANCE);
    }
  }
}
