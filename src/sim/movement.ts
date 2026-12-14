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
import { AGENT, CIVILIAN, type Unit } from './unit.ts';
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
  w: World,
  ids: number[],
  x: number,
  y: number,
  formation: Formation,
  spacing: number,
  fxIn?: number,
  fyIn?: number,
  fromGoals = false,
): MovePlan | null {
  const units = ids.map((id) => unitById(w, id)).filter((u): u is Unit => !!u && u.hp > 0);
  // where each unit starts this leg from: its current goal when appending a waypoint
  const ox = (u: Unit): number => (fromGoals && u.moving ? u.goalX : u.x);
  const oy = (u: Unit): number => (fromGoals && u.moving ? u.goalY : u.y);
  if (units.length === 0) return null;
  const m = w.map;
  let cx = x;
  let cy = y;
  const gl = layerAt(m, x, y);
  if (isBlocked(m, tileOf(cx), tileOf(cy), gl)) {
    const [tx, ty] = nearestWalkable(m, tileOf(cx), tileOf(cy), gl);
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
    for (const u of units) {
      sx += ox(u);
      sy += oy(u);
    }
    const mx = idiv(sx, units.length);
    const my = idiv(sy, units.length);
    if (dist(mx, my, cx, cy) < 500) [fx, fy] = [units[0].fx, units[0].fy];
    else [fx, fy] = normalize(cx - mx, cy - my);
  }
  const n = units.length;
  const r = units.reduce((a, u) => Math.max(a, u.radius), 0);
  const ideal = n === 1 ? ([[cx, cy]] as [number, number][]) : placeSlots(slotOffsets(formation, n, spacing), cx, cy, fx, fy);
  const legal = legalizeSlots(m, cx, cy, ideal, r, Math.max(2 * r + 150, idiv(spacing * 4, 5)), gl);
  // assign slots to units minimising total straight-line distance
  const cost = units.map((u) => legal.map(([sx, sy]) => dist(ox(u), oy(u), sx, sy)));
  const assign = hungarian(cost);
  return {
    cx,
    cy,
    fx,
    fy,
    ids: units.map((u) => u.id),
    slots: units.map((_, i) => legal[assign[i]]),
  };
}

export function routeUnit(w: World, u: Unit, gx: number, gy: number): boolean {
  const m = w.map;
  let sx = tileOf(u.x);
  let sy = tileOf(u.y);
  if (isBlocked(m, sx, sy, u.layer)) [sx, sy] = nearestWalkable(m, sx, sy, u.layer);
  const ground = u.kind === CIVILIAN;
  const gl = ground ? 0 : layerAt(m, gx, gy);
  let gtx = tileOf(gx);
  let gty = tileOf(gy);
  if (isBlocked(m, gtx, gty, gl)) {
    [gtx, gty] = nearestWalkable(m, gtx, gty, gl);
    gx = tileCenter(gtx);
    gy = tileCenter(gty);
  }
  w.stats.pathsThisTick++;
  w.stats.pathsTotal++;
  const tiles = findPath(m, sx, sy, gtx, gty, u.kind !== CIVILIAN ? 40000 : 4000, undefined, u.layer, gl, ground);
  if (!tiles) {
    u.path = [];
    u.moving = false;
    return false;
  }
  u.path = smoothPath(m, u.x, u.y, tiles, gx, gy, u.radius - 20);
  u.pathIdx = 0;
  u.goalX = gx;
  u.goalY = gy;
  u.legs = [gx, gy, u.path.length, 0];
  u.moving = true;
  u.bestDist = Infinity;
  u.noProgress = 0;
  return true;
}

/** Append a leg from the unit's current goal to (gx, gy). False if unreachable. */
export function appendLeg(w: World, u: Unit, gx: number, gy: number): boolean {
  const m = w.map;
  const sl = layerAt(m, u.goalX, u.goalY);
  let sx = tileOf(u.goalX);
  let sy = tileOf(u.goalY);
  if (isBlocked(m, sx, sy, sl)) [sx, sy] = nearestWalkable(m, sx, sy, sl);
  const gl = layerAt(m, gx, gy);
  let gtx = tileOf(gx);
  let gty = tileOf(gy);
  if (isBlocked(m, gtx, gty, gl)) {
    [gtx, gty] = nearestWalkable(m, gtx, gty, gl);
    gx = tileCenter(gtx);
    gy = tileCenter(gty);
  }
  w.stats.pathsThisTick++;
  w.stats.pathsTotal++;
  const tiles = findPath(m, sx, sy, gtx, gty, 40000, undefined, sl, gl);
  if (!tiles) return false;
  const seg = smoothPath(m, u.goalX, u.goalY, tiles, gx, gy, u.radius - 20);
  for (const v of seg) u.path.push(v);
  u.goalX = gx;
  u.goalY = gy;
  u.legs.push(gx, gy, u.path.length, 0);
  return true;
}

/**
 * Re-route to the current leg's target after getting stuck, keeping the
 * later legs of the route.
 */
export function rerouteKeepingLegs(w: World, u: Unit): void {
  let k = 0;
  while (k < u.legs.length && u.legs[k + 2] <= u.pathIdx) k += LEG;
  if (k >= u.legs.length) {
    routeUnit(w, u, u.goalX, u.goalY);
    return;
  }
  const tail = u.path.slice(u.legs[k + 2]);
  const later = u.legs.slice(k + LEG);
  const oldEnd = u.legs[k + 2];
  const holdHere = u.legs[k + 3];
  const finalX = u.goalX;
  const finalY = u.goalY;
  if (!routeUnit(w, u, u.legs[k], u.legs[k + 1])) return;
  u.legs[3] = holdHere;
  const base = u.path.length;
  for (const v of tail) u.path.push(v);
  for (let i = 0; i < later.length; i += LEG) u.legs.push(later[i], later[i + 1], later[i + 2] - oldEnd + base, later[i + 3]);
  if (later.length) {
    u.goalX = finalX;
    u.goalY = finalY;
  }
}

export function applyMove(w: World, c: MoveCmd): void {
  const plan = planMove(w, c.ids, c.x, c.y, c.formation, c.spacing, c.fx, c.fy, !!c.queue);
  if (!plan) return;
  const routed: Unit[] = [];
  plan.ids.forEach((id, i) => {
    const u = unitById(w, id)!;
    const [sx, sy] = plan.slots[i];
    u.order = 0;
    u.goalFx = plan.fx;
    u.goalFy = plan.fy;
    u.speed = u.maxSpeed;
    u.chasing = 0;
    u.pace = 0;
    if (u.kind === AGENT) {
      u.focus = 0;
      u.duty = 0;
    }
    if (c.queue && u.moving && u.path.length > 0) {
      if (appendLeg(w, u, sx, sy) && c.hold) u.legs[u.legs.length - 1] = 1;
      routed.push(u); // (an unreachable leg keeps the existing route)
      return;
    }
    // a fresh route ends a wait at a hold point (queued after one, it waits on)
    if (!c.queue && u.hold === 2) u.hold = 0;
    u.repaths = 0;
    if (routeUnit(w, u, sx, sy)) {
      if (c.hold) u.legs[3] = 1;
      routed.push(u);
    }
  });
  if (c.together && routed.length > 1) {
    // Target arrival = when the longest route finishes at full speed.
    const ticks = routed.reduce((a, u) => Math.max(a, Math.ceil(remaining(u) / u.maxSpeed)), 1);
    const order = w.nextOrder++;
    for (const u of routed) {
      u.order = order;
      u.arriveBy = w.tick + ticks;
    }
    pace(w);
  }
}

export function remaining(u: Unit): number {
  return pathLength(u.x, u.y, u.path, u.pathIdx);
}

/**
 * Arrive-together: each member re-paces every tick to hit the group's target
 * tick, so pushes and detours self-correct. Anyone behind schedule runs flat
 * out. The target never moves, which avoids slow units holding up fast ones
 * behind them in a feedback loop.
 */
export function pace(w: World): void {
  for (const u of w.units) {
    if (!u.order || !u.moving || u.hold) continue;
    const left = u.arriveBy - w.tick;
    if (left <= 0) {
      u.speed = u.maxSpeed;
      continue;
    }
    u.speed = Math.max(40, Math.min(u.maxSpeed, Math.ceil(remaining(u) / left)));
  }
}

/** The leg ending at path index i, if it is a hold point still to be honoured. */
export function holdLegAt(u: Unit, i: number): number {
  for (let k = 0; k < u.legs.length; k += LEG) if (u.legs[k + 2] === i && u.legs[k + 3]) return k;
  return -1;
}

export function moveUnit(u: Unit): void {
  if (!u.moving || u.pathIdx >= u.path.length || u.hp <= 0 || u.hold) return;
  let budget = u.speed;
  let moved = false;
  let dxTotal = 0;
  let dyTotal = 0;
  while (budget > 0 && u.pathIdx < u.path.length) {
    const tx = u.path[u.pathIdx];
    const ty = u.path[u.pathIdx + 1];
    const dx = tx - u.x;
    const dy = ty - u.y;
    const d = isqrt(dx * dx + dy * dy);
    const last = u.pathIdx + 2 >= u.path.length;
    if (d <= budget) {
      u.x = tx;
      u.y = ty;
      dxTotal += dx;
      dyTotal += dy;
      budget -= d;
      u.pathIdx += 2;
      u.bestDist = Infinity;
      u.noProgress = 0;
      moved = true;
      if (last) break;
      const hk = holdLegAt(u, u.pathIdx);
      if (hk >= 0) {
        // a hold point: wait here until released
        u.legs[hk + 3] = 0;
        u.hold = 2;
        break;
      }
    } else {
      const sx = idiv(dx * budget, d);
      const sy = idiv(dy * budget, d);
      u.x += sx;
      u.y += sy;
      dxTotal += sx;
      dyTotal += sy;
      budget = 0;
      moved = true;
    }
  }
  if (moved && (dxTotal !== 0 || dyTotal !== 0)) {
    const [fx, fy] = normalize(dxTotal, dyTotal);
    // turn smoothly: blend towards the new heading
    const bx = u.fx + fx;
    const by = u.fy + fy;
    if (bx !== 0 || by !== 0) [u.fx, u.fy] = normalize(bx, by);
  }
}

/**
 * Keep a unit's level in step with where it stands: on a roof tile it's on
 * that roof, on open ground it's on the ground, and on a stair landing it takes
 * the level its route goes to next (staying put keeps the level it came on).
 */
export function updateLayer(m: GameMap, u: Unit): void {
  if (!m.roof) return;
  const tx = tileOf(u.x);
  const ty = tileOf(u.y);
  if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h) return;
  const i = ty * m.w + tx;
  if (m.blocked[i]) {
    if (m.roof[i]) u.layer = m.roof[i];
    return;
  }
  // under or on a raised walkway: stays at the level it's on
  if (m.deck && m.deck[i]) {
    if (u.layer !== m.roof[i]) u.layer = 0;
    return;
  }
  const s = m.stair![i];
  if (!s) {
    u.layer = 0;
    return;
  }
  if (!u.moving || u.pathIdx >= u.path.length) return;
  const nx = tileOf(u.path[u.pathIdx]);
  const ny = tileOf(u.path[u.pathIdx + 1]);
  const ni = ny * m.w + nx;
  if (ni === i) return;
  u.layer = (m.blocked[ni] || (m.deck && m.deck[ni])) && m.roof[ni] === s ? s : 0;
}

export function separate(w: World): void {
  const us = w.units;
  const n = us.length;
  for (let i = 0; i < n; i++) {
    const a = us[i];
    if (a.hp <= 0 || a.ride) continue;
    for (let j = i + 1; j < n; j++) {
      const b = us[j];
      if (b.hp <= 0 || b.ride || b.layer !== a.layer) continue;
      const minD = a.radius + b.radius;
      const dx = b.x - a.x;
      if (dx > minD || dx < -minD) continue;
      const dy = b.y - a.y;
      if (dy > minD || dy < -minD) continue;
      const d2 = dx * dx + dy * dy;
      if (d2 >= minD * minD) continue;
      let d = isqrt(d2);
      let nx = dx;
      let ny = dy;
      if (d === 0) {
        nx = ((a.id * 7 + b.id * 13) % 3) - 1 || 1;
        ny = 1;
        d = isqrt(nx * nx + ny * ny);
      }
      const overlap = minD - d;
      // weights: who yields more. Idle units and civilians step aside.
      const wa = (a.moving ? 1 : 2) * (a.kind === CIVILIAN ? 3 : 1);
      const wb = (b.moving ? 1 : 2) * (b.kind === CIVILIAN ? 3 : 1);
      const pushA = idiv(overlap * wa, wa + wb);
      const pushB = overlap - pushA;
      a.x -= idiv(nx * pushA, d);
      a.y -= idiv(ny * pushA, d);
      b.x += idiv(nx * pushB, d);
      b.y += idiv(ny * pushB, d);
    }
  }
}

export function pushOutOfWalls(m: GameMap, u: Unit): void {
  const r = u.radius;
  for (let pass = 0; pass < 2; pass++) {
    const tx = tileOf(u.x);
    const ty = tileOf(u.y);
    for (let yy = ty - 1; yy <= ty + 1; yy++) {
      for (let xx = tx - 1; xx <= tx + 1; xx++) {
        if (!isBlocked(m, xx, yy, u.layer)) continue;
        const x0 = xx * TILE;
        const y0 = yy * TILE;
        const cx = u.x < x0 ? x0 : u.x > x0 + TILE ? x0 + TILE : u.x;
        const cy = u.y < y0 ? y0 : u.y > y0 + TILE ? y0 + TILE : u.y;
        const dx = u.x - cx;
        const dy = u.y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        if (d2 === 0) {
          // centre inside the tile: leave by the nearest face
          const left = u.x - x0;
          const right = x0 + TILE - u.x;
          const top = u.y - y0;
          const bottom = y0 + TILE - u.y;
          const mn = Math.min(left, right, top, bottom);
          if (mn === left) u.x = x0 - r;
          else if (mn === right) u.x = x0 + TILE + r;
          else if (mn === top) u.y = y0 - r;
          else u.y = y0 + TILE + r;
        } else {
          const d = isqrt(d2);
          const push = r - d;
          u.x += idiv(dx * push, d) + (dx > 0 ? 1 : dx < 0 ? -1 : 0);
          u.y += idiv(dy * push, d) + (dy > 0 ? 1 : dy < 0 ? -1 : 0);
        }
      }
    }
  }
}

export function checkProgress(w: World, u: Unit): void {
  if (!u.moving || u.hold) return;
  if (u.pathIdx >= u.path.length) {
    arrive(u);
    return;
  }
  const tx = u.path[u.pathIdx];
  const ty = u.path[u.pathIdx + 1];
  const d = dist(u.x, u.y, tx, ty);
  if (d + 30 < u.bestDist) {
    u.bestDist = d;
    u.noProgress = 0;
    return;
  }
  u.noProgress++;
  const goalD = dist(u.x, u.y, u.goalX, u.goalY);
  // crowded at the destination: close enough counts
  if (goalD < 700 && u.noProgress > 15) {
    arrive(u);
    return;
  }
  // crowded at an intermediate waypoint: carry on with the next leg
  if (u.noProgress > 15 && skipCrowdedWaypoint(u)) return;
  if (u.noProgress > 30) {
    if (u.repaths >= 4) {
      arrive(u);
      return;
    }
    u.repaths++;
    rerouteKeepingLegs(w, u);
  }
}

export function skipCrowdedWaypoint(u: Unit): boolean {
  for (let k = 0; k + LEG < u.legs.length; k += LEG) {
    if (u.legs[k + 2] <= u.pathIdx) continue;
    if (dist(u.x, u.y, u.legs[k], u.legs[k + 1]) < 900) {
      u.pathIdx = u.legs[k + 2];
      u.bestDist = Infinity;
      u.noProgress = 0;
      if (u.legs[k + 3]) {
        // close enough to a hold point counts as there
        u.legs[k + 3] = 0;
        u.hold = 2;
      }
      return true;
    }
    return false;
  }
  return false;
}

export function arrive(u: Unit): void {
  // the route's last point was a hold point: wait for release before any order queued next
  if (u.legs.length >= LEG && u.legs[u.legs.length - 1]) u.hold = 2;
  u.moving = false;
  u.path = [];
  u.legs = [];
  u.pathIdx = 0;
  u.speed = u.maxSpeed;
  u.order = 0;
  if (u.goalFx !== 0 || u.goalFy !== 0) {
    u.fx = u.goalFx;
    u.fy = u.goalFy;
  }
}

/** Each person's own walking pace (fixed by who they are, no dice). */
export function ownPace(u: Unit, base: number): number {
  const s = CROWD.paceSpread;
  return idiv(base * (100 - s + (mix(Math.imul(u.id, 2654435761)) % (2 * s + 1))), 100);
}

/** Integer hash for choices that must not consume the world RNG. */
export function mix(n: number): number {
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return (n ^ (n >>> 16)) >>> 0;
}

export function clampToMap(w: World, v: number, max: number): number {
  return v < TILE ? TILE : v > max - TILE ? max - TILE : v;
}
