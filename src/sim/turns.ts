// SPDX-License-Identifier: Apache-2.0
// Turn-based play (opts.turns; .context/turn-based.md). The same world, map,
// units, guns, cover and hit chance as the real-time game; what changes is who
// may act when. Sides take turns, the squad first; each unit has TURNS.ap
// action points a turn. One action runs at a time, over ticks, so it is seen
// (a walk, a burst, a grenade's flight); between actions nothing moves.

import { canStep } from './path.ts';
import { FRAG } from './worldState.ts';
import { TURNS, WEAPONS } from '#theme/content/combat.ts';
import { hitChance } from './cover.ts';
import { shoot } from './fighting.ts';
import { canThrow, throwGrenade } from './grenades.ts';
import { clearLine } from './lineOfFire.ts';
import { TILE, inBounds, isBlocked, tileCenter, tileOf } from './map.ts';
import { dist, idiv, normalize } from './math.ts';
import { routeUnit } from './movement.ts';
import { stopHere } from './riding.ts';
import { unitById } from './spawning.ts';
import { AGENT, HOSTILE, type Unit } from './unit.ts';
import type { World } from './worldState.ts';

/** Sides: the squad, then the gangs. */
export const SIDE_SQUAD = 0;
export const SIDE_GANGS = 1;

/** The game's end: still on, won (every gang member down), lost (every agent down). */
export const TURNS_ON = 0;
export const TURNS_WON = 1;
export const TURNS_LOST = 2;

/** Action kinds under way. */
export const ACT_MOVE = 1;
export const ACT_SHOOT = 2;
export const ACT_THROW = 3;
export const ACT_WAIT = 4;

export interface TurnAct {
  kind: number;
  unit: number;
  target: number;
  /** Rounds left to fire (shoot), or ticks without headway (move); tick the next is due, or the action ends (throw, wait). */
  left: number;
  next: number;
  /** The nearest the walker has come to its goal, mm (move). */
  x: number;
  y: number;
}

export interface TurnState {
  side: number;
  round: number;
  act: TurnAct | null;
  state: number;
  /** 1 once the pause before a gang member's action has run. */
  rested: number;
}

/** Which side a unit fights on, or -1 (civilians, police: not in turn play). */
export function sideOf(unit: Unit): number {
  return unit.kind === AGENT ? SIDE_SQUAD : unit.kind === HOSTILE ? SIDE_GANGS : -1;
}

/** Everyone on a side gets their points; overwatch set on their last turn ends. */
function refill(world: World, side: number): void {
  for (const unit of world.units) {
    if (sideOf(unit) !== side || unit.hp <= 0) continue;
    unit.ap = TURNS.ap;
    unit.watch = 0;
    // guns are kept loaded in this slice (no reload action)
    for (let w = 0; w < unit.ammo.length; w++) unit.ammo[w] = WEAPONS[w].mag;
  }
}

/** Start turn play: the squad moves first. */
export function startTurns(world: World): void {
  world.turn = { side: SIDE_SQUAD, round: 1, act: null, state: TURNS_ON, rested: 0 };
  for (const unit of world.units) {
    unit.ap = 0;
    unit.watch = 0;
    if (unit.moving) stopHere(unit);
  }
  refill(world, SIDE_SQUAD);
}

/** Path cost (mm) from the unit's tile to every tile it could reach within
 *  `most` mm, by the walking rules (path.ts canStep): 8 ways, a diagonal 1414;
 *  on the street (layer 0). -1 where it can't. Indexed by map tile. */
export function reachFrom(world: World, unit: Unit, most: number): Int32Array {
  const map = world.map;
  const cost = new Int32Array(map.w * map.h).fill(-1);
  const sx = tileOf(unit.x);
  const sy = tileOf(unit.y);
  if (!inBounds(map, sx, sy)) return cost;
  const start = sy * map.w + sx;
  cost[start] = 0;
  // a plain list kept sorted by cost: the area is small (a few hundred tiles)
  const open: number[] = [start];
  const taken = new Set<number>();
  for (const other of world.units) if (other !== unit && other.hp > 0 && !other.ride) taken.add(tileOf(other.y) * map.w + tileOf(other.x));
  while (open.length) {
    let bi = 0;
    for (let k = 1; k < open.length; k++) if (cost[open[k]] < cost[open[bi]] || (cost[open[k]] === cost[open[bi]] && open[k] < open[bi])) bi = k;
    const i = open[bi];
    open.splice(bi, 1);
    const x = i % map.w;
    const y = (i / map.w) | 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx;
        const ny = y + dy;
        // the same step rule as every walk (path.ts canStep): walls, rises and
        // drops of more than a step, stairs only along their treads, no cut corners
        if (!canStep(map, 0, x, y, dx, dy)) continue;
        const j = ny * map.w + nx;
        const c = cost[i] + (dx && dy ? 1414 : 1000);
        if (c > most || (cost[j] >= 0 && cost[j] <= c)) continue;
        // others stand in the way: pass no one, stop on no one
        if (taken.has(j)) continue;
        if (cost[j] < 0) open.push(j);
        cost[j] = c;
      }
  }
  return cost;
}

/** Points a move to tile (tx, ty) costs the unit: 1 or 2, 0 if out of reach. */
export function moveCost(world: World, unit: Unit, tx: number, ty: number, reach?: Int32Array): number {
  if (!inBounds(world.map, tx, ty)) return 0;
  const cost = (reach ?? reachFrom(world, unit, TURNS.move * 2))[ty * world.map.w + tx];
  if (cost <= 0) return 0;
  return cost <= TURNS.move ? 1 : 2;
}

/** The chance (%) the unit's shot at `target` hits now, or 0 if it can't take one. */
export function shotChance(world: World, unit: Unit, target: Unit, penalty = 0): number {
  if (unit.weapon < 0 || target.hp <= 0 || unit.layer !== target.layer) return 0;
  if (dist(unit.x, unit.y, target.x, target.y) > WEAPONS[unit.weapon].range || !clearLine(world, unit, target)) return 0;
  return Math.max(1, hitChance(world, unit, target) - penalty);
}

/** Can the unit act now: its side's turn, nothing under way, points left, alive, game on? */
function canAct(world: World, unit: Unit | undefined): unit is Unit {
  const turn = world.turn;
  return !!turn && !!unit && turn.state === TURNS_ON && !turn.act && unit.hp > 0 && unit.ap > 0 && sideOf(unit) === turn.side;
}

/** Order: walk to (x, y) mm, if within reach (1 or 2 points). */
export function turnMove(world: World, id: number, x: number, y: number): boolean {
  const unit = unitById(world, id);
  if (!canAct(world, unit)) return false;
  const points = moveCost(world, unit, tileOf(x), tileOf(y));
  if (!points || points > unit.ap) return false;
  if (!routeUnit(world, unit, tileCenter(tileOf(x)), tileCenter(tileOf(y)), 0)) return false;
  unit.speed = unit.maxSpeed;
  unit.ap -= points;
  world.turn!.act = { kind: ACT_MOVE, unit: unit.id, target: 0, left: 0, next: world.tick + 2, x: Infinity, y: 0 };
  return true;
}

/** Order: fire a burst at the target (uses every point left). */
export function turnShoot(world: World, id: number, target: number): boolean {
  const unit = unitById(world, id);
  const foe = unitById(world, target);
  if (!canAct(world, unit) || !foe || sideOf(foe) === sideOf(unit) || sideOf(foe) < 0 || !shotChance(world, unit, foe)) return false;
  unit.ap = 0;
  beginBurst(world, unit, foe);
  return true;
}

function beginBurst(world: World, unit: Unit, foe: Unit, penalty = 0): void {
  unit.target = foe.id;
  [unit.fx, unit.fy] = normalize(foe.x - unit.x || 1, foe.y - unit.y);
  unit.watchPenalty = penalty;
  world.turn!.act = { kind: ACT_SHOOT, unit: unit.id, target: foe.id, left: TURNS.burst[unit.weapon] ?? 1, next: world.tick + TURNS.gap, x: 0, y: 0 };
}

/** Order: watch for any enemy that moves in sight (uses every point left). */
export function turnWatch(world: World, id: number): boolean {
  const unit = unitById(world, id);
  if (!canAct(world, unit)) return false;
  unit.ap = 0;
  unit.watch = 1;
  return true;
}

/** Order: throw a frag at (x, y): 1 point, and it ends the unit's turn. */
export function turnThrow(world: World, id: number, x: number, y: number): boolean {
  const unit = unitById(world, id);
  if (!canAct(world, unit) || !canThrow(unit, FRAG)) return false;
  if (!throwGrenade(world, unit, FRAG, x, y)) return false;
  unit.ap = 0;
  const flying = world.throws[world.throws.length - 1];
  world.turn!.act = { kind: ACT_THROW, unit: unit.id, target: 0, left: 0, next: flying ? flying.goes + 4 : world.tick + 20, x: 0, y: 0 };
  return true;
}

/** Order: end the side's turn (any points left are dropped). */
export function turnEnd(world: World): void {
  const turn = world.turn;
  if (!turn || turn.act || turn.state !== TURNS_ON) return;
  for (const unit of world.units) if (sideOf(unit) === turn.side) unit.ap = 0;
  turn.side = turn.side === SIDE_SQUAD ? SIDE_GANGS : SIDE_SQUAD;
  if (turn.side === SIDE_SQUAD) turn.round++;
  refill(world, turn.side);
}

/** Overwatch: a watching unit of the other side fires at the first enemy it sees moving. */
function reactionFire(world: World, mover: Unit): boolean {
  for (const unit of world.units) {
    if (!unit.watch || unit.hp <= 0 || sideOf(unit) === sideOf(mover) || sideOf(unit) < 0) continue;
    if (!shotChance(world, unit, mover, TURNS.watchPenalty)) continue;
    unit.watch = 0;
    // the mover stops where it was seen
    if (mover.moving) stopHere(mover);
    beginBurst(world, unit, mover, TURNS.watchPenalty);
    return true;
  }
  return false;
}

/** The action under way, a tick of it. */
function runAct(world: World, act: TurnAct): void {
  const turn = world.turn!;
  const unit = unitById(world, act.unit);
  if (act.kind === ACT_MOVE) {
    // there (the route walked to its end, or within a step of its goal), stopped,
    // down, or stuck (no headway for TURNS.stall ticks: someone in the way)
    // headway: the nearest it has come to its goal (act.x), and ticks since that last improved
    if (unit && unit.hp > 0) {
      const away = dist(unit.x, unit.y, unit.goalX, unit.goalY);
      if (away < act.x - 50) {
        act.x = away;
        act.left = 0;
      } else act.left++;
    }
    if (!unit || unit.hp <= 0 || !unit.moving || unit.pathIdx >= unit.path.length || dist(unit.x, unit.y, unit.goalX, unit.goalY) <= TURNS.arrive || act.left > TURNS.stall) {
      if (unit && unit.moving) stopHere(unit);
      turn.act = null;
      return;
    }
    // a watcher on the other side who sees the walker fires (and the walk stops there)
    if ((world.tick & 1) === 0) reactionFire(world, unit);
    return;
  }
  if (act.kind === ACT_SHOOT) {
    const foe = unitById(world, act.target);
    if (!unit || unit.hp <= 0 || !foe || foe.hp <= 0 || act.left <= 0) {
      if (unit) unit.target = 0;
      turn.act = null;
      return;
    }
    if (world.tick < act.next) return;
    if (unit.ammo[unit.weapon] <= 0) unit.ammo[unit.weapon] = WEAPONS[unit.weapon].mag;
    shoot(world, unit, foe, unit.watchPenalty);
    act.left--;
    act.next = world.tick + TURNS.gap;
    return;
  }
  if (world.tick >= act.next) turn.act = null;
}

/** Has the game ended? */
function checkEnd(world: World): void {
  const turn = world.turn!;
  let squad = 0;
  let gangs = 0;
  for (const unit of world.units) {
    if (unit.hp <= 0) continue;
    if (sideOf(unit) === SIDE_SQUAD) squad++;
    else if (sideOf(unit) === SIDE_GANGS) gangs++;
  }
  if (!squad) turn.state = TURNS_LOST;
  else if (!gangs) turn.state = TURNS_WON;
}

/** The gangs' turn: the next gang member with points acts; none left, the turn ends. */
function gangsAct(world: World): void {
  const turn = world.turn!;
  for (const unit of world.units) {
    if (sideOf(unit) !== SIDE_GANGS || unit.hp <= 0 || unit.ap <= 0) continue;
    gangMember(world, unit);
    if (turn.act) return;
    // it did nothing that takes time: it is done
    unit.ap = 0;
  }
  turnEnd(world);
}

/** Agents a gang member can see (in shot range or not), nearest first. */
function agentsSeen(world: World, unit: Unit): Unit[] {
  return world.units
    .filter((agent) => agent.kind === AGENT && agent.hp > 0 && agent.layer === unit.layer && clearLine(world, unit, agent))
    .sort((a, b) => dist(a.x, a.y, unit.x, unit.y) - dist(b.x, b.y, unit.x, unit.y) || a.id - b.id);
}

/** One gang member's next action: shoot if the chance is good, else move to cover
 *  that has a shot (one point), else close in on what it knows, else stay put. */
function gangMember(world: World, unit: Unit): void {
  const seen = agentsSeen(world, unit);
  if (seen.length) unit.alert = Math.max(unit.alert, 1);
  let best: Unit | null = null;
  let bc = 0;
  for (const agent of seen) {
    const c = shotChance(world, unit, agent);
    if (c > bc) [best, bc] = [agent, c];
  }
  if (best && (bc >= TURNS.aiShoot || unit.ap < 2)) {
    turnShoot(world, unit.id, best.id);
    return;
  }
  if (!unit.alert) return;
  // the agent to work against: the nearest seen, else the nearest at all
  const foe =
    seen[0] ??
    world.units.filter((agent) => agent.kind === AGENT && agent.hp > 0).sort((a, b) => dist(a.x, a.y, unit.x, unit.y) - dist(b.x, b.y, unit.x, unit.y) || a.id - b.id)[0];
  if (!foe) return;
  const reach = reachFrom(world, unit, TURNS.move);
  const map = world.map;
  let pick = -1;
  let ps = -Infinity;
  const r = idiv(TURNS.move, TILE) + 1;
  const ux = tileOf(unit.x);
  const uy = tileOf(unit.y);
  for (let y = uy - r; y <= uy + r; y++)
    for (let x = ux - r; x <= ux + r; x++) {
      if (!inBounds(map, x, y)) continue;
      const i = y * map.w + x;
      if (reach[i] <= 0) continue;
      // cover against the foe from here (a wall or crate beside it, between them),
      // a shot at it, and closer is better
      const fx = tileOf(foe.x);
      const fy = tileOf(foe.y);
      const sx = Math.sign(fx - x);
      const sy = Math.sign(fy - y);
      const cover = (sx && isBlocked(map, x + sx, y, 0) ? 2 : 0) + (sy && isBlocked(map, x, y + sy, 0) ? 2 : 0);
      const near = dist(x, y, fx, fy);
      const score = cover * 6 - near + (near <= idiv(WEAPONS[Math.max(0, unit.weapon)].range, TILE) ? 4 : 0) - (i % 7) * 0.01;
      if (score > ps) [pick, ps] = [i, score];
    }
  if (pick < 0) return;
  turnMove(world, unit.id, tileCenter(pick % map.w), tileCenter((pick / map.w) | 0));
}

/** The tick in turn play: the action under way, the gangs choosing theirs
 *  (a pause before each, so it can be followed), the end. */
export function turnStep(world: World): void {
  const turn = world.turn;
  if (!turn || turn.state !== TURNS_ON) return;
  if (turn.act) runAct(world, turn.act);
  checkEnd(world);
  if (turn.state !== TURNS_ON || turn.act) return;
  if (turn.side === SIDE_GANGS) {
    if (!turn.rested) {
      turn.rested = 1;
      turn.act = { kind: ACT_WAIT, unit: 0, target: 0, left: 0, next: world.tick + TURNS.pause, x: 0, y: 0 };
    } else {
      turn.rested = 0;
      gangsAct(world);
    }
  }
}

/** Is anything under way that the world must tick for? */
export function turnBusy(world: World): boolean {
  const turn = world.turn;
  return !!turn && turn.state === TURNS_ON && (!!turn.act || turn.side === SIDE_GANGS);
}
