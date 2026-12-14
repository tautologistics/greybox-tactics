// Movement: planning routes for orders (formations, waypoints, queued legs),
// walking along them each tick, staying on the right floor, keeping people from
// overlapping or clipping walls, and noticing when someone is stuck.

import { CROWD } from '../content/crowd.ts';
import { hungarian } from './assign.ts';
import { LEG, type MoveCmd } from './commands.ts';
import { type Formation, legalizeSlots, placeSlots, slotOffsets } from './formation.ts';
import { type GameMap, TILE, isBlocked, layerAt, nearestWalkable, tileCenter, tileOf } from './map.ts';
import { dist, idiv, isqrt, normalize } from './math.ts';
import { findPath, pathLength, smoothPath } from './path.ts';
import { unitById } from './spawning.ts';
import { AGENT, CIVILIAN, setPost, type Unit } from './unit.ts';
import type { World } from './worldState.ts';

export interface MovePlan {
  /** Order centre after snapping out of walls. */
  cx: number;
  cy: number;
  fx: number;
  fy: number;
  /** Unit ids in the order they were given. */
  ids: number[];
  /** Slot for each id (same order as ids). */
  slots: [number, number][];
}

/**
 * Pure: work out where each unit in a move order would end up. The client uses
 * this to draw an exact preview before the order is issued.
 */
export function planMove(
  world: World,
  ids: number[],
  x: number,
  y: number,
  formation: Formation,
  spacing: number,
  fxIn?: number,
  fyIn?: number,
  fromGoals = false,
): MovePlan | null {
  const units = ids.map((id) => unitById(world, id)).filter((person): person is Unit => !!person && person.hp > 0);
  // where each unit starts this leg from: its current goal when appending a waypoint
  const ox = (unit: Unit): number => (fromGoals && unit.moving ? unit.goalX : unit.x);
  const oy = (unit: Unit): number => (fromGoals && unit.moving ? unit.goalY : unit.y);
  if (units.length === 0) return null;
  const map = world.map;
  let cx = x;
  let cy = y;
  const gl = layerAt(map, x, y);
  if (isBlocked(map, tileOf(cx), tileOf(cy), gl)) {
    const [tx, ty] = nearestWalkable(map, tileOf(cx), tileOf(cy), gl);
    cx = tileCenter(tx);
    cy = tileCenter(ty);
  }
  let fx: number;
  let fy: number;
  if (fxIn !== undefined && fyIn !== undefined && (fxIn !== 0 || fyIn !== 0)) {
    [fx, fy] = normalize(fxIn, fyIn);
  } else {
    let sx = 0;
    let sy = 0;
    for (const other of units) {
      sx += ox(other);
      sy += oy(other);
    }
    const mx = idiv(sx, units.length);
    const my = idiv(sy, units.length);
    if (dist(mx, my, cx, cy) < 500) [fx, fy] = [units[0].fx, units[0].fy];
    else [fx, fy] = normalize(cx - mx, cy - my);
  }
  const count = units.length;
  const widest = units.reduce((most, person) => Math.max(most, person.radius), 0);
  const ideal = count === 1 ? ([[cx, cy]] as [number, number][]) : placeSlots(slotOffsets(formation, count, spacing), cx, cy, fx, fy);
  const legal = legalizeSlots(map, cx, cy, ideal, widest, Math.max(2 * widest + 150, idiv(spacing * 4, 5)), gl);
  // assign slots to units minimising total straight-line distance
  const cost = units.map((person) => legal.map(([sx, sy]) => dist(ox(person), oy(person), sx, sy)));
  const assign = hungarian(cost);
  return {
    cx,
    cy,
    fx,
    fy,
    ids: units.map((person) => person.id),
    slots: units.map((_, i) => legal[assign[i]]),
  };
}

export function routeUnit(world: World, unit: Unit, gx: number, gy: number): boolean {
  const map = world.map;
  let sx = tileOf(unit.x);
  let sy = tileOf(unit.y);
  if (isBlocked(map, sx, sy, unit.layer)) [sx, sy] = nearestWalkable(map, sx, sy, unit.layer);
  const ground = unit.kind === CIVILIAN;
  const gl = ground ? 0 : layerAt(map, gx, gy);
  let gtx = tileOf(gx);
  let gty = tileOf(gy);
  if (isBlocked(map, gtx, gty, gl)) {
    [gtx, gty] = nearestWalkable(map, gtx, gty, gl);
    gx = tileCenter(gtx);
    gy = tileCenter(gty);
  }
  world.stats.pathsThisTick++;
  world.stats.pathsTotal++;
  const tiles = findPath(map, sx, sy, gtx, gty, unit.kind !== CIVILIAN ? 40000 : 4000, undefined, unit.layer, gl, ground);
  if (!tiles) {
    unit.path = [];
    unit.moving = false;
    return false;
  }
  unit.path = smoothPath(map, unit.x, unit.y, tiles, gx, gy, unit.radius - 20);
  unit.pathIdx = 0;
  unit.goalX = gx;
  unit.goalY = gy;
  unit.legs = [gx, gy, unit.path.length, 0];
  unit.moving = true;
  unit.bestDist = Infinity;
  unit.noProgress = 0;
  return true;
}

/** Append a leg from the unit's current goal to (gx, gy). False if unreachable. */
export function appendLeg(world: World, unit: Unit, gx: number, gy: number): boolean {
  const map = world.map;
  const sl = layerAt(map, unit.goalX, unit.goalY);
  let sx = tileOf(unit.goalX);
  let sy = tileOf(unit.goalY);
  if (isBlocked(map, sx, sy, sl)) [sx, sy] = nearestWalkable(map, sx, sy, sl);
  const gl = layerAt(map, gx, gy);
  let gtx = tileOf(gx);
  let gty = tileOf(gy);
  if (isBlocked(map, gtx, gty, gl)) {
    [gtx, gty] = nearestWalkable(map, gtx, gty, gl);
    gx = tileCenter(gtx);
    gy = tileCenter(gty);
  }
  world.stats.pathsThisTick++;
  world.stats.pathsTotal++;
  const tiles = findPath(map, sx, sy, gtx, gty, 40000, undefined, sl, gl);
  if (!tiles) return false;
  const seg = smoothPath(map, unit.goalX, unit.goalY, tiles, gx, gy, unit.radius - 20);
  for (const coord of seg) unit.path.push(coord);
  unit.goalX = gx;
  unit.goalY = gy;
  unit.legs.push(gx, gy, unit.path.length, 0);
  return true;
}

/**
 * Re-route to the current leg's target after getting stuck, keeping the
 * later legs of the route.
 */
export function rerouteKeepingLegs(world: World, unit: Unit): void {
  let at = 0;
  while (at < unit.legs.length && unit.legs[at + 2] <= unit.pathIdx) at += LEG;
  if (at >= unit.legs.length) {
    routeUnit(world, unit, unit.goalX, unit.goalY);
    return;
  }
  const tail = unit.path.slice(unit.legs[at + 2]);
  const later = unit.legs.slice(at + LEG);
  const oldEnd = unit.legs[at + 2];
  const holdHere = unit.legs[at + 3];
  const finalX = unit.goalX;
  const finalY = unit.goalY;
  if (!routeUnit(world, unit, unit.legs[at], unit.legs[at + 1])) return;
  unit.legs[3] = holdHere;
  const base = unit.path.length;
  for (const coord of tail) unit.path.push(coord);
  for (let i = 0; i < later.length; i += LEG) unit.legs.push(later[i], later[i + 1], later[i + 2] - oldEnd + base, later[i + 3]);
  if (later.length) {
    unit.goalX = finalX;
    unit.goalY = finalY;
  }
}

export function applyMove(world: World, move: MoveCmd): void {
  const plan = planMove(world, move.ids, move.x, move.y, move.formation, move.spacing, move.fx, move.fy, !!move.queue);
  if (!plan) return;
  const routed: Unit[] = [];
  plan.ids.forEach((id, i) => {
    const unit = unitById(world, id)!;
    const [sx, sy] = plan.slots[i];
    unit.order = 0;
    unit.goalFx = plan.fx;
    unit.goalFy = plan.fy;
    unit.speed = unit.maxSpeed;
    unit.chasing = 0;
    unit.pace = 0;
    if (unit.kind === AGENT) {
      unit.focus = 0;
      unit.duty = 0;
    }
    setPost(unit, sx, sy);
    if (move.queue && unit.moving && unit.path.length > 0) {
      if (appendLeg(world, unit, sx, sy) && move.hold) unit.legs[unit.legs.length - 1] = 1;
      routed.push(unit); // (an unreachable leg keeps the existing route)
      return;
    }
    // a fresh route ends a wait at a hold point (queued after one, it waits on)
    if (!move.queue && unit.hold === 2) unit.hold = 0;
    unit.repaths = 0;
    if (routeUnit(world, unit, sx, sy)) {
      if (move.hold) unit.legs[3] = 1;
      routed.push(unit);
    }
  });
  if (move.together && routed.length > 1) {
    // Target arrival = when the longest route finishes at full speed.
    const ticks = routed.reduce((most, other) => Math.max(most, Math.ceil(remaining(other) / other.maxSpeed)), 1);
    const order = world.nextOrder++;
    for (const unit of routed) {
      unit.order = order;
      unit.arriveBy = world.tick + ticks;
    }
    paceToArriveTogether(world);
  }
}

export function remaining(unit: Unit): number {
  return pathLength(unit.x, unit.y, unit.path, unit.pathIdx);
}

/**
 * Arrive-together: each member re-paces every tick to hit the group's target
 * tick, so pushes and detours self-correct. Anyone behind schedule runs flat
 * out. The target never moves, which avoids slow units holding up fast ones
 * behind them in a feedback loop.
 */
export function paceToArriveTogether(world: World): void {
  for (const unit of world.units) {
    if (!unit.order || !unit.moving || unit.hold) continue;
    const left = unit.arriveBy - world.tick;
    if (left <= 0) {
      unit.speed = unit.maxSpeed;
      continue;
    }
    unit.speed = Math.max(40, Math.min(unit.maxSpeed, Math.ceil(remaining(unit) / left)));
  }
}

/** The leg ending at path index i, if it is a hold point still to be honoured. */
export function holdLegAt(unit: Unit, i: number): number {
  for (let at = 0; at < unit.legs.length; at += LEG) if (unit.legs[at + 2] === i && unit.legs[at + 3]) return at;
  return -1;
}

export function moveUnit(unit: Unit): void {
  if (!unit.moving || unit.pathIdx >= unit.path.length || unit.hp <= 0 || unit.hold) return;
  let budget = unit.speed;
  let moved = false;
  let dxTotal = 0;
  let dyTotal = 0;
  while (budget > 0 && unit.pathIdx < unit.path.length) {
    const tx = unit.path[unit.pathIdx];
    const ty = unit.path[unit.pathIdx + 1];
    const dx = tx - unit.x;
    const dy = ty - unit.y;
    const length = isqrt(dx * dx + dy * dy);
    const last = unit.pathIdx + 2 >= unit.path.length;
    if (length <= budget) {
      unit.x = tx;
      unit.y = ty;
      dxTotal += dx;
      dyTotal += dy;
      budget -= length;
      unit.pathIdx += 2;
      unit.bestDist = Infinity;
      unit.noProgress = 0;
      moved = true;
      if (last) break;
      const hk = holdLegAt(unit, unit.pathIdx);
      if (hk >= 0) {
        // a hold point: wait here until released
        unit.legs[hk + 3] = 0;
        unit.hold = 2;
        break;
      }
    } else {
      const sx = idiv(dx * budget, length);
      const sy = idiv(dy * budget, length);
      unit.x += sx;
      unit.y += sy;
      dxTotal += sx;
      dyTotal += sy;
      budget = 0;
      moved = true;
    }
  }
  if (moved && (dxTotal !== 0 || dyTotal !== 0)) {
    const [fx, fy] = normalize(dxTotal, dyTotal);
    // turn smoothly: blend towards the new heading
    const bx = unit.fx + fx;
    const by = unit.fy + fy;
    if (bx !== 0 || by !== 0) [unit.fx, unit.fy] = normalize(bx, by);
  }
}

/**
 * Keep a unit's level in step with where it stands: on a roof tile it's on
 * that roof, on open ground it's on the ground, and on a stair landing it takes
 * the level its route goes to next (staying put keeps the level it came on).
 */
export function updateLayer(map: GameMap, unit: Unit): void {
  if (!map.roof) return;
  const tx = tileOf(unit.x);
  const ty = tileOf(unit.y);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return;
  const i = ty * map.w + tx;
  if (map.blocked[i]) {
    if (map.roof[i]) unit.layer = map.roof[i];
    return;
  }
  // under or on a raised walkway: stays at the level it's on
  if (map.deck && map.deck[i]) {
    if (unit.layer !== map.roof[i]) unit.layer = 0;
    return;
  }
  const stair = map.stair![i];
  if (!stair) {
    unit.layer = 0;
    return;
  }
  if (!unit.moving || unit.pathIdx >= unit.path.length) return;
  const nx = tileOf(unit.path[unit.pathIdx]);
  const ny = tileOf(unit.path[unit.pathIdx + 1]);
  const ni = ny * map.w + nx;
  if (ni === i) return;
  unit.layer = (map.blocked[ni] || (map.deck && map.deck[ni])) && map.roof[ni] === stair ? stair : 0;
}

export function separate(world: World): void {
  const us = world.units;
  const count = us.length;
  for (let i = 0; i < count; i++) {
    const agent = us[i];
    if (agent.hp <= 0 || agent.ride) continue;
    for (let j = i + 1; j < count; j++) {
      const other = us[j];
      if (other.hp <= 0 || other.ride || other.layer !== agent.layer) continue;
      const minD = agent.radius + other.radius;
      const dx = other.x - agent.x;
      if (dx > minD || dx < -minD) continue;
      const dy = other.y - agent.y;
      if (dy > minD || dy < -minD) continue;
      const d2 = dx * dx + dy * dy;
      if (d2 >= minD * minD) continue;
      let gap = isqrt(d2);
      let nx = dx;
      let ny = dy;
      if (gap === 0) {
        nx = ((agent.id * 7 + other.id * 13) % 3) - 1 || 1;
        ny = 1;
        gap = isqrt(nx * nx + ny * ny);
      }
      const overlap = minD - gap;
      // weights: who yields more. Idle units and civilians step aside.
      const wa = (agent.moving ? 1 : 2) * (agent.kind === CIVILIAN ? 3 : 1);
      const wb = (other.moving ? 1 : 2) * (other.kind === CIVILIAN ? 3 : 1);
      const pushA = idiv(overlap * wa, wa + wb);
      const pushB = overlap - pushA;
      agent.x -= idiv(nx * pushA, gap);
      agent.y -= idiv(ny * pushA, gap);
      other.x += idiv(nx * pushB, gap);
      other.y += idiv(ny * pushB, gap);
    }
  }
}

export function pushOutOfWalls(map: GameMap, unit: Unit): void {
  const radius = unit.radius;
  for (let pass = 0; pass < 2; pass++) {
    const tx = tileOf(unit.x);
    const ty = tileOf(unit.y);
    for (let yy = ty - 1; yy <= ty + 1; yy++) {
      for (let xx = tx - 1; xx <= tx + 1; xx++) {
        if (!isBlocked(map, xx, yy, unit.layer)) continue;
        const x0 = xx * TILE;
        const y0 = yy * TILE;
        const cx = unit.x < x0 ? x0 : unit.x > x0 + TILE ? x0 + TILE : unit.x;
        const cy = unit.y < y0 ? y0 : unit.y > y0 + TILE ? y0 + TILE : unit.y;
        const dx = unit.x - cx;
        const dy = unit.y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 >= radius * radius) continue;
        if (d2 === 0) {
          // centre inside the tile: leave by the nearest face
          const left = unit.x - x0;
          const right = x0 + TILE - unit.x;
          const top = unit.y - y0;
          const bottom = y0 + TILE - unit.y;
          const mn = Math.min(left, right, top, bottom);
          if (mn === left) unit.x = x0 - radius;
          else if (mn === right) unit.x = x0 + TILE + radius;
          else if (mn === top) unit.y = y0 - radius;
          else unit.y = y0 + TILE + radius;
        } else {
          const gap = isqrt(d2);
          const push = radius - gap;
          unit.x += idiv(dx * push, gap) + (dx > 0 ? 1 : dx < 0 ? -1 : 0);
          unit.y += idiv(dy * push, gap) + (dy > 0 ? 1 : dy < 0 ? -1 : 0);
        }
      }
    }
  }
}

export function checkProgress(world: World, unit: Unit): void {
  if (!unit.moving || unit.hold) return;
  if (unit.pathIdx >= unit.path.length) {
    finishRoute(unit);
    return;
  }
  const tx = unit.path[unit.pathIdx];
  const ty = unit.path[unit.pathIdx + 1];
  const distance = dist(unit.x, unit.y, tx, ty);
  if (distance + 30 < unit.bestDist) {
    unit.bestDist = distance;
    unit.noProgress = 0;
    return;
  }
  unit.noProgress++;
  const goalD = dist(unit.x, unit.y, unit.goalX, unit.goalY);
  // crowded at the destination: close enough counts
  if (goalD < 700 && unit.noProgress > 15) {
    finishRoute(unit);
    return;
  }
  // crowded at an intermediate waypoint: carry on with the next leg
  if (unit.noProgress > 15 && skipCrowdedWaypoint(unit)) return;
  if (unit.noProgress > 30) {
    if (unit.repaths >= 4) {
      finishRoute(unit);
      return;
    }
    unit.repaths++;
    rerouteKeepingLegs(world, unit);
  }
}

export function skipCrowdedWaypoint(unit: Unit): boolean {
  for (let at = 0; at + LEG < unit.legs.length; at += LEG) {
    if (unit.legs[at + 2] <= unit.pathIdx) continue;
    if (dist(unit.x, unit.y, unit.legs[at], unit.legs[at + 1]) < 900) {
      unit.pathIdx = unit.legs[at + 2];
      unit.bestDist = Infinity;
      unit.noProgress = 0;
      if (unit.legs[at + 3]) {
        // close enough to a hold point counts as there
        unit.legs[at + 3] = 0;
        unit.hold = 2;
      }
      return true;
    }
    return false;
  }
  return false;
}

export function finishRoute(unit: Unit): void {
  // the route's last point was a hold point: wait for release before any order queued next
  if (unit.legs.length >= LEG && unit.legs[unit.legs.length - 1]) unit.hold = 2;
  unit.moving = false;
  unit.path = [];
  unit.legs = [];
  unit.pathIdx = 0;
  unit.speed = unit.maxSpeed;
  unit.order = 0;
  if (unit.goalFx !== 0 || unit.goalFy !== 0) {
    unit.fx = unit.goalFx;
    unit.fy = unit.goalFy;
  }
}

/** Each person's own walking pace (fixed by who they are, no dice). */
export function ownPace(unit: Unit, base: number): number {
  const spread = CROWD.paceSpread;
  return idiv(base * (100 - spread + (hashInt(Math.imul(unit.id, 2654435761)) % (2 * spread + 1))), 100);
}

/** Integer hash for choices that must not consume the world RNG. */
export function hashInt(value: number): number {
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  return (value ^ (value >>> 16)) >>> 0;
}

export function clampToMap(world: World, value: number, max: number): number {
  return value < TILE ? TILE : value > max - TILE ? max - TILE : value;
}
