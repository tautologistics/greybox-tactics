// SPDX-License-Identifier: Apache-2.0
// Movement: planning routes for orders (formations, waypoints, queued legs),
// walking along them each tick, staying on the right floor, keeping people from
// overlapping or clipping walls, and noticing when someone is stuck.

import { CROWD } from '#theme/content/crowd.ts';
import { ARRIVE_MIN_PACE, FORMATION, SPEED_RAMP, STAIR_PACE, TURN_LOOK, TURN_STRETCH, TURNS } from '#theme/content/movement.ts';
import { AIM, CARRY_UP } from '#theme/content/combat.ts';
import { LADDERS } from '#theme/content/world.ts';
import { hungarian } from './assign.ts';
import { LEG, type MoveCmd } from './commands.ts';
import { type Formation, legalizeSlots, placeSlots, slotOffsets } from './formation.ts';
import { type GameMap, TILE, circleFree, climbTicks, escapeAt, floorAt, isBlocked, layerAt, nearestWalkable, tileCenter, tileOf } from './map.ts';
import { cosDegrees, dist, idiv, isqrt, normalize, ONE } from './math.ts';
import { findPath, pathLength, smoothPath } from './path.ts';
import { unitById } from './spawning.ts';
import { AGENT, AGENT_SPEED, CIVILIAN, legSpeed, setPost, type Unit } from './unit.ts';
import type { World } from './worldState.ts';

/** Agents within this many mm of where they are sent keep the first one's facing: too close to
 *  tell a direction (engine). */
const FACING_MIN = 500;
/** How many tiles a route search may expand before giving up: work budgets (engine). */
const PATH_BUDGET = { fighter: 40000, civilian: 4000 };
/** Stuck walkers: progress is getting `gain` mm closer than ever to the next waypoint; after
 *  `crowded` ticks without it, a walker within `atGoal` mm of its goal is done and one within
 *  `atLeg` mm of a leg's end skips on; after `replan` ticks it plans again, at most `replans`
 *  times. Keeps walkers from jamming (engine). */
const STUCK = { gain: 30, crowded: 15, atGoal: 700, atLeg: 900, replan: 30, replans: 4 };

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
    if (dist(mx, my, cx, cy) < FACING_MIN) [fx, fy] = [units[0].fx, units[0].fy];
    else [fx, fy] = normalize(cx - mx, cy - my);
  }
  const count = units.length;
  const widest = units.reduce((most, person) => Math.max(most, person.radius), 0);
  const ideal = count === 1 ? ([[cx, cy]] as [number, number][]) : placeSlots(slotOffsets(formation, count, spacing), cx, cy, fx, fy);
  const legal = legalizeSlots(map, cx, cy, ideal, widest, Math.max(2 * widest + FORMATION.slotGap, idiv(spacing * FORMATION.slotGapPct, 100)), gl);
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

export function routeUnit(world: World, unit: Unit, gx: number, gy: number, goalLayer?: number): boolean {
  const map = world.map;
  let sx = tileOf(unit.x);
  let sy = tileOf(unit.y);
  if (isBlocked(map, sx, sy, unit.layer)) [sx, sy] = nearestWalkable(map, sx, sy, unit.layer);
  const ground = unit.kind === CIVILIAN;
  const gl = ground ? 0 : (goalLayer ?? layerAt(map, gx, gy));
  let gtx = tileOf(gx);
  let gty = tileOf(gy);
  if (isBlocked(map, gtx, gty, gl)) {
    [gtx, gty] = nearestWalkable(map, gtx, gty, gl);
    gx = tileCenter(gtx);
    gy = tileCenter(gty);
  }
  world.stats.pathsThisTick++;
  world.stats.pathsTotal++;
  const tiles = findPath(map, sx, sy, gtx, gty, unit.kind !== CIVILIAN ? PATH_BUDGET.fighter : PATH_BUDGET.civilian, undefined, unit.layer, gl, ground);
  if (!tiles) {
    unit.path = [];
    unit.moving = false;
    return false;
  }
  unit.path = smoothPath(map, unit.x, unit.y, tiles, gx, gy, unit.radius - 20);
  unit.pathIdx = 0;
  unit.routeX = unit.x;
  unit.routeY = unit.y;
  // a new route: on its first step, see whether it goes back the way it was going
  if (unit.turn === 0) unit.turn = -2;
  unit.goalX = gx;
  unit.goalY = gy;
  unit.legs = [gx, gy, unit.path.length, 0, 0];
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
  const tiles = findPath(map, sx, sy, gtx, gty, PATH_BUDGET.fighter, undefined, sl, gl);
  if (!tiles) return false;
  const seg = smoothPath(map, unit.goalX, unit.goalY, tiles, gx, gy, unit.radius - 20);
  for (const coord of seg) unit.path.push(coord);
  unit.goalX = gx;
  unit.goalY = gy;
  unit.legs.push(gx, gy, unit.path.length, 0, 0);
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
    // on the way to a fire escape's platform: still to its landing, on the level it set out for
    const layer = unit.perch && world.map.stair ? world.map.stair[unit.perchAt] : 0;
    routeUnit(world, unit, unit.goalX, unit.goalY, unit.perch ? (unit.layer === layer ? layer : 0) : undefined);
    return;
  }
  const tail = unit.path.slice(unit.legs[at + 2]);
  const later = unit.legs.slice(at + LEG);
  const oldEnd = unit.legs[at + 2];
  const holdHere = unit.legs[at + 3];
  const runHere = unit.legs[at + 4];
  const finalX = unit.goalX;
  const finalY = unit.goalY;
  if (!routeUnit(world, unit, unit.legs[at], unit.legs[at + 1])) return;
  unit.legs[3] = holdHere;
  unit.legs[4] = runHere;
  const base = unit.path.length;
  for (const coord of tail) unit.path.push(coord);
  for (let i = 0; i < later.length; i += LEG) unit.legs.push(later[i], later[i + 1], later[i + 2] - oldEnd + base, later[i + 3], later[i + 4]);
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
      if (appendLeg(world, unit, sx, sy)) {
        if (move.hold) unit.legs[unit.legs.length - LEG + 3] = 1;
        if (move.run) unit.legs[unit.legs.length - LEG + 4] = 1;
      }
      unit.speed = legSpeed(unit);
      routed.push(unit); // (an unreachable leg keeps the existing route)
      return;
    }
    // a fresh route ends a wait at a hold point (queued after one, it waits on)
    if (!move.queue && unit.hold === 2) unit.hold = 0;
    unit.repaths = 0;
    if (routeUnit(world, unit, sx, sy)) {
      if (move.hold) unit.legs[3] = 1;
      if (move.run) unit.legs[4] = 1;
      unit.speed = legSpeed(unit);
      routed.push(unit);
    }
  });
  if (move.together && routed.length > 1) {
    // Target arrival = when the longest route finishes at full speed.
    const ticks = routed.reduce((most, other) => Math.max(most, ticksToArrive(other, legSpeed(other))), 1);
    const order = world.nextOrder++;
    for (const unit of routed) {
      unit.order = order;
      unit.arriveBy = world.tick + ticks;
    }
    paceToArriveTogether(world);
  }
}

export { legSpeed };

/** The player sets these agents to walk or run on their move orders: one
 *  on its way changes pace now, unless arriving together paces it. */
export function setPace(world: World, ids: number[], walk: boolean): void {
  for (const id of ids) {
    const unit = unitById(world, id);
    if (!unit || unit.kind !== AGENT) continue;
    unit.walking = walk ? 1 : 0;
    if (unit.moving && !unit.order && !unit.chasing) unit.speed = legSpeed(unit);
  }
}

/** These agents run the last leg of their routes (the one just ordered). */
export function hurry(world: World, ids: number[]): void {
  for (const id of ids) {
    const unit = unitById(world, id);
    if (!unit || unit.kind !== AGENT || !unit.moving || unit.legs.length < LEG) continue;
    unit.legs[unit.legs.length - LEG + 4] = 1;
    if (!unit.order) unit.speed = legSpeed(unit);
  }
  // arriving together: the group's target time is set again at the faster pace
  const orders = new Set<number>();
  for (const id of ids) {
    const unit = unitById(world, id);
    if (unit && unit.order) orders.add(unit.order);
  }
  for (const order of orders) {
    const group = world.units.filter((unit) => unit.order === order && unit.moving);
    const ticks = group.reduce((most, unit) => Math.max(most, ticksToArrive(unit, legSpeed(unit))), 1);
    for (const unit of group) unit.arriveBy = world.tick + ticks;
  }
  paceToArriveTogether(world);
}

/**
 * Ticks to walk the rest of the route at `pace`, counting the time lost
 * speeding up from the speed it moves at now and slowing down at the end
 * (SPEED_RAMP): arrive-together's target time comes from this, so a group
 * set off from standing is not behind schedule from the first tick.
 */
export function ticksToArrive(unit: Unit, pace: number): number {
  const up = SPEED_RAMP.speedUp > 0 ? Math.ceil(AGENT_SPEED / SPEED_RAMP.speedUp) : 0;
  const down = SPEED_RAMP.slowDown > 0 ? Math.ceil(AGENT_SPEED / SPEED_RAMP.slowDown) : 0;
  const gap = Math.max(0, pace - unit.nowSpeed);
  // speeding up by `up` a tick takes gap / up ticks and covers less ground
  // than the full pace would by half that gap; slowing down the same way
  const lostUp = up > 0 ? idiv(gap * gap, 2 * up * pace) : 0;
  const lostDown = down > 0 ? idiv(pace, 2 * down) : 0;
  return Math.ceil(remaining(unit) / pace) + lostUp + lostDown + (up || down ? 1 : 0);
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
      unit.speed = legSpeed(unit);
      continue;
    }
    // braking at the end (SPEED_RAMP.slowDown) costs about speed / (2 * down)
    // ticks more than the pace alone, and more for a faster walker, so leave
    // that time out of what is left or the fast ones come in last
    const down = SPEED_RAMP.slowDown > 0 ? Math.ceil(AGENT_SPEED / SPEED_RAMP.slowDown) : 0;
    const brake = down > 0 ? Math.ceil(unit.speed / (2 * down)) : 0;
    unit.speed = Math.max(ARRIVE_MIN_PACE, Math.min(legSpeed(unit), Math.ceil(remaining(unit) / Math.max(1, left - brake))));
  }
}

/** True if a leg of the route, not its last, ends at path index i. */
function legEndsAt(unit: Unit, i: number): boolean {
  for (let at = 0; at + LEG < unit.legs.length; at += LEG) if (unit.legs[at + 2] === i) return true;
  return false;
}

/** The leg ending at path index i, if it is a hold point still to be honoured. */
export function holdLegAt(unit: Unit, i: number): number {
  for (let at = 0; at < unit.legs.length; at += LEG) if (unit.legs[at + 2] === i && unit.legs[at + 3]) return at;
  return -1;
}

/**
 * How far before a corner to start turning, mm: the distance covered in
 * TURNS.lookAhead ticks at the unit's speed, capped at TURNS.max; the full
 * amount for a right angle or less, shrinking as the turn closes toward a
 * U-turn by TURNS.shrink percent of (1 + cos turn) (a sharp turn about is a
 * different move: a plant and push-off, not a curve). `cos` is the cosine of
 * the turn, scaled by ONE. The animation lab's Corners loop uses the same rule.
 */
export function turnReach(unit: Unit, cos: number): number {
  const reach = Math.min(TURNS.max, unit.speed * TURNS.lookAhead);
  return cos >= 0 ? reach : idiv(reach * (100 * ONE + TURNS.shrink * cos), 100 * ONE);
}

/** Street level with no stairs or deck over it, and not a stair's tread:
 *  where a corner can be cut without changing what level the route is on.
 *  (Until 2026-12-19 a wall stair's treads counted, so a route turning at the
 *  corner of a flight that wraps round a building was rounded across the
 *  building's roof, the runner drawn up on it for a moment.) */
function plainGround(map: GameMap, x: number, y: number): boolean {
  const tx = tileOf(x);
  const ty = tileOf(y);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return false;
  const i = ty * map.w + tx;
  return !(map.stair && map.stair[i]) && !(map.deck && map.deck[i]) && !(map.level && map.level[i]) && layerAt(map, x, y) === 0;
}

/**
 * One step of rounding the corner at waypoint W (wx, wy), between the stretch
 * in from (px, py) and the stretch out to (nx, ny), using up to `budget` mm.
 * Returns the mm used, 0 when the unit should walk this step straight
 * instead (not near the corner yet, no curve here, knocked off the curve, or
 * the curve would cut into a blocked tile), or -1 when it has come round and
 * should go on to the next waypoint.
 *
 * The curve is the arc of a circle that meets both stretches `turnReach`
 * before and after the corner, so the unit leaves the straight and joins the
 * next one heading along it, without a kink at either end.
 */
/** The curve a unit takes round the corner at waypoint W, between the
 *  stretch in from P and the stretch out to N (see roundCorner), or null where
 *  the corner isn't rounded: nearly straight, too sharp (TURNS.pivotOver), too
 *  short a reach or radius, or no room at its middle for a body. */
function cornerArc(map: GameMap, unit: Unit, px: number, py: number, wx: number, wy: number, nx: number, ny: number) {
  const ax = wx - px;
  const ay = wy - py;
  const bx = nx - wx;
  const by = ny - wy;
  const inLength = isqrt(ax * ax + ay * ay);
  const outLength = isqrt(bx * bx + by * by);
  if (inLength === 0 || outLength === 0) return null;
  const [ix, iy] = normalize(ax, ay);
  const [ox, oy] = normalize(bx, by);
  const cos = idiv(ix * ox + iy * oy, ONE);
  const cross = idiv(ix * oy - iy * ox, ONE);
  // nearly straight on: nothing to round
  if (Math.abs(cross) < 20 && cos > 0) return null;
  // too sharp to curve round (TURNS.pivotOver): turned at the corner
  if (cos < cosDegrees(TURNS.pivotOver)) return null;
  // each corner may use up to half of the stretches either side of it, so
  // two curves never overlap
  const reach = Math.min(turnReach(unit, cos), idiv(inLength, 2), idiv(outLength, 2));
  if (reach < 50) return null;
  // where the curve leaves the way in (t1) and joins the way out (t2)
  const t1x = wx - idiv(ix * reach, ONE);
  const t1y = wy - idiv(iy * reach, ONE);
  const t2x = wx + idiv(ox * reach, ONE);
  const t2y = wy + idiv(oy * reach, ONE);
  // the circle's centre: off t1 square to the way in, on the inside, at the
  // radius that makes it touch the way out at t2: reach / tan(half the turn),
  // so a slight bend is a wide, gentle curve and a sharp one a tight one
  const side = cross > 0 ? 1 : -1;
  const sx = -iy * side;
  const sy = ix * side;
  const radius = idiv(reach * (ONE + cos), Math.abs(cross));
  if (radius < 20) return null;
  const cx = t1x + idiv(sx * radius, ONE);
  const cy = t1y + idiv(sy * radius, ONE);
  // the middle of the curve, nearest the inside of the corner: if a body
  // there would touch a wall, there's no room to cut this corner at all
  const [mx, my] = normalize(wx - cx, wy - cy);
  if (!circleFree(map, cx + idiv(mx * radius, ONE), cy + idiv(my * radius, ONE), unit.radius - 20)) return null;
  return { ix, iy, ox, oy, t1x, t1y, t2x, t2y, cx, cy, radius, side };
}

/** Points (x, y pairs, mm) along the way a unit will go from where it stands,
 *  about `cap` mm of it: its route's waypoints, each corner it will round
 *  (cornerArc) drawn as its curve. Read only, for the drawn figure's feet to
 *  plan along; the curve is the one the unit is given now, at its speed now. */
export function routeAhead(map: GameMap, unit: Unit, cap: number): number[] {
  const out = [unit.x, unit.y];
  let x = unit.x;
  let y = unit.y;
  let total = 0;
  const add = (ax: number, ay: number): void => {
    total += dist(x, y, ax, ay);
    out.push(ax, ay);
    x = ax;
    y = ay;
  };
  for (let i = unit.pathIdx; i + 1 < unit.path.length && total < cap; i += 2) {
    const wx = unit.path[i];
    const wy = unit.path[i + 1];
    if (i + 3 < unit.path.length && plainGround(map, wx, wy) && plainGround(map, unit.path[i + 2], unit.path[i + 3])) {
      const px = i >= 2 ? unit.path[i - 2] : unit.routeX;
      const py = i >= 2 ? unit.path[i - 1] : unit.routeY;
      const arc = cornerArc(map, unit, px, py, wx, wy, unit.path[i + 2], unit.path[i + 3]);
      if (arc) {
        // the curve from t1 to t2 in eight pieces, past where the unit is on it
        const { t1x, t1y, t2x, t2y, cx, cy, radius } = arc;
        const [chx, chy] = normalize(t2x - t1x, t2y - t1y);
        const at = (unit.x - t1x) * chx + (unit.y - t1y) * chy;
        for (let k = 0; k <= 8; k++) {
          const [ux, uy] = normalize(t1x - cx + idiv((t2x - t1x) * k, 8), t1y - cy + idiv((t2y - t1y) * k, 8));
          const sx = cx + idiv(ux * radius, ONE);
          const sy = cy + idiv(uy * radius, ONE);
          if (i > unit.pathIdx || (sx - t1x) * chx + (sy - t1y) * chy > at) add(sx, sy);
        }
        continue;
      }
    }
    add(wx, wy);
  }
  return out;
}

function roundCorner(
  map: GameMap,
  unit: Unit,
  px: number,
  py: number,
  wx: number,
  wy: number,
  nx: number,
  ny: number,
  budget: number,
): number {
  const arc = cornerArc(map, unit, px, py, wx, wy, nx, ny);
  if (!arc) return 0;
  const { ix, iy, ox, oy, t1x, t1y, t2x, t2y, cx, cy, radius, side } = arc;
  const before = idiv((t1x - unit.x) * ix + (t1y - unit.y) * iy, ONE);
  // come round: on along the next stretch (only checked once past where the
  // curve starts: far back on a stretch at a slant to the next, it can look
  // past t2 already)
  if (before <= 0 && (unit.x - t2x) * ox + (unit.y - t2y) * oy >= 0) return -1;
  if (before > 0) {
    // still on the straight: walk it up to where the curve starts, then curve
    if (before > budget) return 0;
    if (!circleFree(map, t1x, t1y, unit.radius - 20)) return 0;
    unit.x = t1x;
    unit.y = t1y;
    return Math.max(1, before);
  }
  const rx = unit.x - cx;
  const ry = unit.y - cy;
  const off = isqrt(rx * rx + ry * ry);
  // knocked well off the curve (a squad mate, a wall): walk straight for now
  if (Math.abs(off - radius) > 250 || off === 0) return 0;
  const lx = t2x - unit.x;
  const ly = t2y - unit.y;
  const left = isqrt(lx * lx + ly * ly);
  let x: number;
  let y: number;
  let used: number;
  if (left <= budget) {
    x = t2x;
    y = t2y;
    used = left;
  } else {
    // along the circle: a step along its tangent, pulled back onto it
    const [tx, ty] = normalize(-ry * side, rx * side);
    const [ux, uy] = normalize(rx + idiv(tx * budget, ONE), ry + idiv(ty * budget, ONE));
    x = cx + idiv(ux * radius, ONE);
    y = cy + idiv(uy * radius, ONE);
    used = budget;
  }
  // the inside of a corner is where its wall is: never curve into it, with
  // the same clearance the route keeps from walls
  if (!circleFree(map, x, y, unit.radius - 20)) return 0;
  unit.x = x;
  unit.y = y;
  return Math.max(1, used);
}

/**
 * Whether the waypoint at path index i is a corner too sharp to round
 * (TURNS.pivotOver), where the unit stops and turns round: on plain ground,
 * not its route's last point, and not a hold point (it stops there anyway).
 */
export function sharpCornerAt(map: GameMap, unit: Unit, i: number): boolean {
  if (i + 3 >= unit.path.length || holdLegAt(unit, i + 2) >= 0) return false;
  const wx = unit.path[i];
  const wy = unit.path[i + 1];
  const nx = unit.path[i + 2];
  const ny = unit.path[i + 3];
  const px = i >= 2 ? unit.path[i - 2] : unit.routeX;
  const py = i >= 2 ? unit.path[i - 1] : unit.routeY;
  if ((wx === px && wy === py) || (wx === nx && wy === ny)) return false;
  if (dist(px, py, wx, wy) < TURN_STRETCH || dist(wx, wy, nx, ny) < TURN_STRETCH) return false;
  if (!plainGround(map, wx, wy) || !plainGround(map, nx, ny)) return false;
  const [ix, iy] = normalize(wx - px, wy - py);
  const [ox, oy] = normalize(nx - wx, ny - wy);
  return idiv(ix * ox + iy * oy, ONE) < cosDegrees(TURNS.pivotOver);
}

/** Ticks a unit stands turning round once stopped: a runner's pivot, or a
 *  walker stepping round (by its pace, TURNS.pivotAbove). */
export function turnTicks(unit: Unit): number {
  return unit.speed > TURNS.pivotAbove ? TURNS.pivotTicks : TURNS.stepRoundTicks;
}

/** Turn its facing a step from the way it came (turnX, turnY) toward
 *  (ox, oy), round the side the turn goes, `done` of `total` ticks in. */
function faceRound(unit: Unit, ox: number, oy: number, done: number, total: number): void {
  const ix = unit.turnX;
  const iy = unit.turnY;
  if (ix === 0 && iy === 0) return;
  const cross = idiv(ix * oy - iy * ox, ONE);
  // the way round: square to the way in, on the side it turns to (right
  // about for a turn exactly back)
  const side = cross >= 0 ? 1 : -1;
  const sx = -iy * side;
  const sy = ix * side;
  const across = 2 * Math.min(done, total - done);
  const fx = ix * (total - done) + ox * done + sx * across;
  const fy = iy * (total - done) + oy * done + sy * across;
  if (fx !== 0 || fy !== 0) [unit.fx, unit.fy] = normalize(fx, fy);
}

/** Ground left before the unit must stand still (its route's end, a hold
 *  point or, given the map, a corner too sharp to round), counted no further
 *  than `cap`. */
function groundToStop(unit: Unit, cap: number, map?: GameMap): number {
  let x = unit.x;
  let y = unit.y;
  let total = 0;
  for (let i = unit.pathIdx; i + 1 < unit.path.length; i += 2) {
    total += dist(x, y, unit.path[i], unit.path[i + 1]);
    if (total >= cap || holdLegAt(unit, i + 2) >= 0 || (map && sharpCornerAt(map, unit, i))) return total;
    x = unit.path[i];
    y = unit.path[i + 1];
  }
  return total;
}

/**
 * The fastest a unit may pass waypoint `i` (mm a tick), or Infinity: a corner
 * that is not rounded (roundCorner rounds only on plain ground at both ends)
 * is taken no faster than turns its velocity by TURNS.cornerSwing; one
 * turning past TURNS.pivotOver is a sharp corner (sharpCornerAt) and is
 * stopped on instead. The route finder's own short zigzags (a stretch under
 * TURN_STRETCH) are not corners.
 */
function cornerSpeedAt(map: GameMap, unit: Unit, i: number): number {
  if (i + 3 >= unit.path.length || holdLegAt(unit, i + 2) >= 0) return Infinity;
  const wx = unit.path[i];
  const wy = unit.path[i + 1];
  const nx = unit.path[i + 2];
  const ny = unit.path[i + 3];
  if (plainGround(map, wx, wy) && plainGround(map, nx, ny)) return Infinity;
  const px = i >= 2 ? unit.path[i - 2] : unit.routeX;
  const py = i >= 2 ? unit.path[i - 1] : unit.routeY;
  if ((wx === px && wy === py) || (wx === nx && wy === ny)) return Infinity;
  if (dist(px, py, wx, wy) < TURN_STRETCH || dist(wx, wy, nx, ny) < TURN_STRETCH) return Infinity;
  const [ix, iy] = normalize(wx - px, wy - py);
  const [ox, oy] = normalize(nx - wx, ny - wy);
  // sin(half the turn) = sqrt((1 - cos turn) / 2), scaled by ONE
  const half = isqrt(((ONE - idiv(ix * ox + iy * oy, ONE)) * ONE) >> 1);
  return half > 0 ? idiv(TURNS.cornerSwing * ONE, 2 * half) : Infinity;
}

/** The fastest a unit may go now and still slow, by `down` a tick, to each
 *  unrounded corner's speed (cornerSpeedAt) by the time it gets there,
 *  looking no further than `cap` mm. */
function cornerCap(map: GameMap, unit: Unit, down: number, cap: number): number {
  let x = unit.x;
  let y = unit.y;
  let total = 0;
  let most = Infinity;
  for (let i = unit.pathIdx; i + 1 < unit.path.length && total < cap; i += 2) {
    total += dist(x, y, unit.path[i], unit.path[i + 1]);
    const at = cornerSpeedAt(map, unit, i);
    if (at !== Infinity) most = Math.min(most, isqrt(at * at + 2 * down * total));
    x = unit.path[i];
    y = unit.path[i + 1];
  }
  return most;
}

/**
 * The fastest (mm a tick) one may go now given the floor along the way:
 * `floor(s)` is its height (mm) `s` mm ahead. Where the floor over the next
 * STAIR_PACE.look mm from a point climbs (or drops) more than STAIR_PACE.grade
 * percent, that point is taken no faster than STAIR_PACE.up (or .down), and
 * the pace now is slow enough to get down to it by then slowing `down` a tick.
 * Points every STAIR_PACE.step mm, no further than `cap` mm ahead. Infinity
 * where nothing ahead is that steep. The animation lab's walkers keep to it too.
 */
export function stairCap(floor: (s: number) => number, down: number, cap: number): number {
  const { look, grade, step, lead } = STAIR_PACE;
  let most = Infinity;
  for (let s = 0; s <= cap + lead; s += step) {
    const rise = floor(s + look) - floor(s);
    const pace = rise * 100 > grade * look ? STAIR_PACE.up : -rise * 100 > grade * look ? STAIR_PACE.down : Infinity;
    if (pace !== Infinity) most = Math.min(most, isqrt(pace * pace + 2 * down * Math.max(0, s - lead)));
  }
  return most;
}

/** stairCap along a unit's route, on the floor of the level it is on (its
 *  roof, walkway or stair, or the ground): skipped on a map with no heights. */
function stairCapFor(map: GameMap, unit: Unit, down: number, cap: number): number {
  if (!map.ground && !map.level) return Infinity;
  return stairCap((s) => {
    const [x, y] = pointAlong(unit, s);
    return floorAt(map, unit.layer, Math.floor(x / TILE), Math.floor(y / TILE)) * 100;
  }, down, cap);
}

/** The fastest a unit may go with its gun up and aimed off the way it is going:
 *  no limit within AIM.twistFree degrees, AIM.backpedal at AIM.twistBack and
 *  beyond, and in between in step with the cosine of the angle (a sidestep at a
 *  right angle about half way). Infinity with the gun not up. */
export function aimPace(unit: Unit): number {
  if (unit.carry !== CARRY_UP || unit.pathIdx >= unit.path.length) return Infinity;
  const [tx, ty] = pointAlong(unit, TURN_LOOK);
  if (tx === unit.x && ty === unit.y) return Infinity;
  const [gx, gy] = normalize(tx - unit.x, ty - unit.y);
  return aimPaceAt(idiv(unit.aimX * gx + unit.aimY * gy, ONE));
}

/** The pace (mm a tick) allowed with the gun aimed `c` (cosine, ONE = straight
 *  ahead) off the way it goes: full speed (Infinity) within AIM.twistFree,
 *  AIM.backpedal from AIM.twistBack round, and evenly between. The animation
 *  lab's aim station runs at this too. */
export function aimPaceAt(c: number): number {
  const free = cosDegrees(AIM.twistFree);
  const back = cosDegrees(AIM.twistBack);
  if (c >= free) return Infinity;
  if (c <= back) return AIM.backpedal;
  return AIM.backpedal + idiv((AGENT_SPEED - AIM.backpedal) * (c - back), free - back);
}

/**
 * This tick's speed: up toward `speed` by SPEED_RAMP.speedUp's rate, down by
 * slowDown's, and never faster than it can still stop in before the route's
 * end, a hold point or (given the map) a corner too sharp to round, and no
 * faster than stairs ahead allow (stairCap). It always
 * keeps at least one tick's slowing so it gets there.
 */
export function rampSpeed(unit: Unit, map?: GameMap): number {
  const up = SPEED_RAMP.speedUp > 0 ? Math.ceil(AGENT_SPEED / SPEED_RAMP.speedUp) : Infinity;
  const down = SPEED_RAMP.slowDown > 0 ? Math.ceil(AGENT_SPEED / SPEED_RAMP.slowDown) : Infinity;
  let want = Math.min(unit.speed, aimPace(unit));
  if (down !== Infinity) {
    // slowing by `down` each tick, k ticks cover down * k(k+1)/2: the most
    // k that fits in the ground left sets the speed now, so the last step in
    // is no faster than `down`
    const stopIn = groundToStop(unit, idiv(want * want, 2 * down) + want, map);
    const k = idiv(isqrt(down * (down + 8 * stopIn)) - down, 2 * down);
    want = Math.min(want, Math.max(down, k * down));
    // and slow enough for any corner ahead it can't round
    if (map) want = Math.min(want, Math.max(down, cornerCap(map, unit, down, idiv(want * want, 2 * down) + want)));
    // and to stair pace on stairs ahead (STAIR_PACE)
    if (map && want > Math.min(STAIR_PACE.up, STAIR_PACE.down)) want = Math.min(want, stairCapFor(map, unit, down, idiv(want * want, 2 * down) + want));
  }
  const now = unit.nowSpeed;
  return now < want ? Math.min(want, now + up) : Math.max(want, now - down);
}


/** The point `ahead` mm along the unit's route from where it stands (its
 *  route's end if that is nearer). */
function pointAlong(unit: Unit, ahead: number): [number, number] {
  let x = unit.x;
  let y = unit.y;
  let left = ahead;
  for (let i = unit.pathIdx; i + 1 < unit.path.length; i += 2) {
    const px = unit.path[i];
    const py = unit.path[i + 1];
    const d = dist(x, y, px, py);
    if (d >= left && d > 0) return [x + idiv((px - x) * left, d), y + idiv((py - y) * left, d)];
    left -= d;
    x = px;
    y = py;
  }
  return [x, y];
}

/**
 * Turning round (TURNS.pivotOver; Chris, 2026-12-15: past some threshold a
 * 180 means leaning, squatting slightly and putting a foot out to push off).
 * At a sharp corner it has braked into (sharpCornerAt), or when a new route
 * sets off further round from the way it is moving than pivotOver (judged
 * once, on the route's first step): it brakes first at SPEED_RAMP.slowDown's rate, carried on the
 * way it was going (stopping short of a wall), then stands turnTicks turning
 * to face its next point, and sets off from a stand. True while it is
 * braking or turning (it doesn't follow its route this tick).
 */
function turnRound(unit: Unit, map: GameMap): boolean {
  // the way it is to go: toward a point TURN_LOOK along its route, so a
  // waypoint it was pushed a little past (a crowd, a squad mate) doesn't
  // read as a turn back
  const [tx, ty] = pointAlong(unit, TURN_LOOK);
  const [ox, oy] = tx === unit.x && ty === unit.y ? [unit.turnX, unit.turnY] : normalize(tx - unit.x, ty - unit.y);
  if (unit.turn === -2) {
    // a new route's first step: does it go back the way it was going?
    unit.turn = 0;
    if (unit.nowSpeed > 0 && (unit.turnX !== 0 || unit.turnY !== 0) && idiv(ox * unit.turnX + oy * unit.turnY, ONE) < cosDegrees(TURNS.pivotOver)) unit.turn = -1;
  }
  if (unit.turn === 0) return false;
  if (unit.turn === -1) {
    const down = SPEED_RAMP.slowDown > 0 ? Math.ceil(AGENT_SPEED / SPEED_RAMP.slowDown) : unit.nowSpeed;
    unit.nowSpeed = Math.max(0, unit.nowSpeed - down);
    const nx = unit.x + idiv(unit.turnX * unit.nowSpeed, ONE);
    const ny = unit.y + idiv(unit.turnY * unit.nowSpeed, ONE);
    if (unit.nowSpeed > 0 && unit.layer === 0 && plainGround(map, nx, ny) && circleFree(map, nx, ny, unit.radius - 20)) {
      unit.x = nx;
      unit.y = ny;
      return true;
    }
    unit.nowSpeed = 0;
    unit.turn = turnTicks(unit);
  }
  unit.nowSpeed = 0;
  unit.turn--;
  const total = turnTicks(unit);
  faceRound(unit, ox, oy, total - unit.turn, total);
  if (unit.turn === 0) {
    // round: off along the way out, from a stand
    unit.turnX = ox;
    unit.turnY = oy;
    unit.fx = ox;
    unit.fy = oy;
    unit.bestDist = Infinity;
    unit.noProgress = 0;
  }
  return true;
}

export function moveUnit(unit: Unit, map?: GameMap, units?: Unit[]): void {
  // on a ladder or fire escape: nothing else until it reaches where it's
  // climbing to; at an end it steps off, at a platform it stays
  if (unit.climb > 0) {
    unit.nowSpeed = 0;
    if (unit.hp <= 0 || unit.climb === unit.climbTo) return;
    const dir = unit.climb < unit.climbTo ? 1 : -1;
    const i = map ? tileOf(unit.y) * map.w + tileOf(unit.x) : -1;
    const ticks = map ? climbTicks(map, i) : 0;
    let by = dir;
    if (map && units) {
      const other = climbBlocker(map, units, unit, i, unit.climb, unit.climbTo);
      if (other) {
        // Someone in the way: following, it waits for the gap to open. Met
        // head on between platforms, one has to give way: the one with the
        // higher id backs off to the last platform or end behind it, and the
        // other comes on, keeping the gap.
        const headOn = Math.sign(other.climbTo - other.climb) === -dir;
        if (!headOn) return;
        if (unit.id < other.id) {
          if (dir * (other.climb - unit.climb) <= CLIMB_GAP) return;
        } else by = -dir;
      }
    }
    unit.climb += by;
    if (by !== dir) {
      // backed off all the way: off at the end it came on at, to wait there
      if (unit.climb === 1 || unit.climb === ticks + 1) {
        unit.layer = unit.climb === 1 ? 0 : map!.stair![i];
        unit.climb = 0;
        unit.climbTo = 0;
      }
      return;
    }
    if (unit.climb !== unit.climbTo) return;
    if (unit.climb === 1 || unit.climb === ticks + 1) {
      unit.climb = 0;
      unit.climbTo = 0;
    }
    return;
  }
  if (!unit.moving || unit.pathIdx >= unit.path.length || unit.hp <= 0 || unit.hold) {
    unit.nowSpeed = 0;
    if (!unit.hold) unit.turn = 0;
    return;
  }
  // at the foot or top of a ladder or fire escape it is about to climb, with
  // someone on it in the way: it waits there
  if (map && units && waitingToClimb(map, units, unit)) {
    unit.nowSpeed = 0;
    return;
  }
  if (map && turnRound(unit, map)) return;
  unit.nowSpeed = rampSpeed(unit, map);
  let budget = unit.nowSpeed;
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
    // Round the corner onto the next stretch: on the ground only (stairs and
    // decks change level at their waypoints), and not at a hold point, where
    // it must stop.
    // Not while stuck either (no closer to the corner for half a second;
    // the far half of a curve moves away from it for a tick or three): then
    // it walks straight at the corner as before.
    if (map && !last && unit.layer === 0 && unit.noProgress < 10 && holdLegAt(unit, unit.pathIdx + 2) < 0) {
      const nx = unit.path[unit.pathIdx + 2];
      const ny = unit.path[unit.pathIdx + 3];
      if (plainGround(map, tx, ty) && plainGround(map, nx, ny)) {
        const bx = unit.x;
        const by = unit.y;
        // the stretch in starts at the previous waypoint, or where it stands
        // on the first one
        const px = unit.pathIdx >= 2 ? unit.path[unit.pathIdx - 2] : unit.routeX;
        const py = unit.pathIdx >= 2 ? unit.path[unit.pathIdx - 1] : unit.routeY;
        const used = roundCorner(map, unit, px, py, tx, ty, nx, ny, budget);
        if (used === -1) {
          unit.pathIdx += 2;
          unit.bestDist = Infinity;
          unit.noProgress = 0;
          if (unit.walking && !unit.order && legEndsAt(unit, unit.pathIdx)) unit.speed = legSpeed(unit);
          continue;
        }
        if (used > 0) {
          dxTotal += unit.x - bx;
          dyTotal += unit.y - by;
          budget -= used;
          moved = true;
          continue;
        }
      }
    }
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
      // on to the next leg of a player's route: walked or run as that leg was ordered
      if (unit.walking && !unit.order && legEndsAt(unit, unit.pathIdx)) unit.speed = legSpeed(unit);
      if (map && sharpCornerAt(map, unit, unit.pathIdx - 2)) {
        // braked into a corner too sharp to round: stand and turn round here
        unit.turn = turnTicks(unit);
        break;
      }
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
    unit.turnX = fx;
    unit.turnY = fy;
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
export function updateLayer(map: GameMap, unit: Unit, units: Unit[] = []): void {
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
  // civilians route on the ground only (findRoute): crossing a landing on the
  // way to a spot under a walkway isn't climbing onto it
  if (unit.kind === CIVILIAN) {
    unit.layer = 0;
    return;
  }
  const ticks = climbTicks(map, i);
  const layer = layerNext(map, unit, i);
  // stopped on a fire escape's platform with nowhere to go off it: down
  if (layer < 0) return;
  if (ticks) {
    // a ladder or fire escape is climbed from one end to the other; on it
    // already (turning back partway, or leaving a platform) it climbs on from
    // where it is
    const end = layer ? ticks + 1 : 1;
    if (unit.climb > 0) {
      unit.climbTo = end;
      unit.layer = layer;
      return;
    }
    if (layer === unit.layer) return;
    const from = layer ? 1 : ticks + 1;
    // someone on it in the way: it waits at this end (moveUnit holds it)
    if (climbBlocker(map, units, unit, i, from, end)) return;
    unit.climb = from;
    unit.climbTo = end;
  }
  unit.layer = layer;
}

/** On stair landing `i`, the level a unit's route takes it to next: its roof
 *  (the next waypoint off the tile is on it), else the ground; -1 when the
 *  route doesn't leave the tile (and it isn't partway up a climb). */
function layerNext(map: GameMap, unit: Unit, i: number): number {
  const stair = map.stair![i];
  // the next waypoint off this tile: onto the roof, or out on the ground
  let ni = i;
  for (let k = unit.pathIdx; k < unit.path.length && ni === i; k += 2) ni = tileOf(unit.path[k + 1]) * map.w + tileOf(unit.path[k]);
  if (ni === i && !(climbTicks(map, i) && unit.climb > 0)) return -1;
  return ni !== i && (map.blocked[ni] || (map.deck && map.deck[ni])) && map.roof![ni] === stair ? stair : 0;
}

/** How far apart (climb ticks) two people keep on one ladder or fire escape:
 *  LADDERS.climbGap decimetres at ladder pace, one below the other's feet. */
const CLIMB_GAP = Math.ceil((LADDERS.climbGap * LADDERS.ladderPerMetre) / 10);

/** A fire escape's platforms, where two on it can pass each other. */
function passingAt(map: GameMap, i: number, at: number): boolean {
  const escape = escapeAt(map, i);
  if (!escape) return false;
  for (let k = 1; k + 1 < escape.at.length; k++) if (escape.at[k] + 1 === at) return true;
  return false;
}

/**
 * Whoever, on the ladder or fire escape at landing `i`, is in the way of
 * `unit` going from climb position `from` to `to`: one coming the other way
 * anywhere ahead, or one going the same way less than CLIMB_GAP ahead. A ladder
 * is one person wide, so nobody passes on it; a fire escape's platforms are
 * wide enough to pass on, so someone stood on one is in nobody's way. The
 * same rule holds stepping on at an end and at every step after, so two never
 * meet on a climb and never overlap on it.
 */
export function climbBlocker(map: GameMap, units: Unit[], unit: Unit, i: number, from: number, to: number): Unit | null {
  const dir = Math.sign(to - from);
  if (!dir) return null;
  for (const other of units) {
    if (other === unit || other.hp <= 0 || other.ride || other.climb <= 0) continue;
    if (tileOf(other.y) * map.w + tileOf(other.x) !== i || passingAt(map, i, other.climb)) continue;
    const ahead = dir * (other.climb - from);
    if (ahead < 0) continue;
    if (Math.sign(other.climbTo - other.climb) === -dir || ahead <= CLIMB_GAP) return other;
  }
  return null;
}

/** On a stair landing, about to climb its ladder or fire escape with someone
 *  on it in the way (climbBlocker): it waits at the end it is at. */
export function waitingToClimb(map: GameMap, units: Unit[], unit: Unit): boolean {
  if (!map.stair || unit.climb > 0 || !unit.moving || unit.kind === CIVILIAN) return false;
  const tx = tileOf(unit.x);
  const ty = tileOf(unit.y);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return false;
  const i = ty * map.w + tx;
  const ticks = map.stair[i] ? climbTicks(map, i) : 0;
  if (!ticks) return false;
  const layer = layerNext(map, unit, i);
  if (layer < 0 || layer === unit.layer) return false;
  return climbBlocker(map, units, unit, i, layer ? 1 : ticks + 1, layer ? ticks + 1 : 1) !== null;
}

/**
 * Sent to a fire escape's platform (`perch`): once it reaches the escape's
 * landing, it steps on from the end it came to and climbs to that platform.
 * Stopped anywhere else first, the order lapses.
 */
export function startPerch(map: GameMap, unit: Unit, units: Unit[] = []): void {
  if (!unit.perch || unit.climb || unit.hp <= 0 || unit.ride) return;
  const landing = unit.perchAt;
  const escape = escapeAt(map, landing);
  const lx = landing % map.w;
  const ly = (landing - lx) / map.w;
  const dx = unit.x - tileCenter(lx);
  const dy = unit.y - tileCenter(ly);
  const near = tileOf(unit.x) === lx && tileOf(unit.y) === ly && (!unit.moving || dx * dx + dy * dy <= PERCH_REACH * PERCH_REACH);
  if (!escape || !near) {
    if (!escape || !unit.moving) unit.perch = 0;
    return;
  }
  const layer = map.stair![landing];
  const top = escape.at[escape.at.length - 1];
  const from = (unit.layer === layer ? top : 0) + 1;
  const to = escape.at[unit.perch - 1] + 1;
  // someone on it in the way: it waits here, still sent there
  if (climbBlocker(map, units, unit, landing, from, to)) return;
  unit.climb = from;
  unit.climbTo = to;
  unit.layer = layer;
  unit.x = tileCenter(lx);
  unit.y = tileCenter(ly);
  unit.path = [];
  unit.pathIdx = 0;
  unit.moving = false;
  unit.perch = 0;
}

/** How close (mm) to its landing's centre a unit sent to a platform steps on. */
const PERCH_REACH = 400;

export function separate(world: World): void {
  const us = world.units;
  const count = us.length;
  for (let i = 0; i < count; i++) {
    const agent = us[i];
    // someone on a ladder or fire escape is off the street: nobody shoves them off it
    if (agent.hp <= 0 || agent.ride || agent.climb) continue;
    for (let j = i + 1; j < count; j++) {
      const other = us[j];
      if (other.hp <= 0 || other.ride || other.climb || other.layer !== agent.layer) continue;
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
  // climbing isn't being stuck
  if (!unit.moving || unit.hold || unit.turn || unit.climb) return;
  // nor is waiting for a ladder to clear
  if (waitingToClimb(world.map, world.units, unit)) {
    unit.noProgress = 0;
    return;
  }
  if (unit.pathIdx >= unit.path.length) {
    finishRoute(unit);
    return;
  }
  const tx = unit.path[unit.pathIdx];
  const ty = unit.path[unit.pathIdx + 1];
  const distance = dist(unit.x, unit.y, tx, ty);
  if (distance + STUCK.gain < unit.bestDist) {
    unit.bestDist = distance;
    unit.noProgress = 0;
    return;
  }
  unit.noProgress++;
  const goalD = dist(unit.x, unit.y, unit.goalX, unit.goalY);
  // crowded at the destination: close enough counts
  if (goalD < STUCK.atGoal && unit.noProgress > STUCK.crowded) {
    finishRoute(unit);
    return;
  }
  // crowded at an intermediate waypoint: carry on with the next leg
  if (unit.noProgress > STUCK.crowded && skipCrowdedWaypoint(unit)) return;
  if (unit.noProgress > STUCK.replan) {
    if (unit.repaths >= STUCK.replans) {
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
    if (dist(unit.x, unit.y, unit.legs[at], unit.legs[at + 1]) < STUCK.atLeg) {
      unit.pathIdx = unit.legs[at + 2];
      unit.bestDist = Infinity;
      unit.noProgress = 0;
      if (unit.walking && !unit.order) unit.speed = legSpeed(unit);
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
  if (unit.legs.length >= LEG && unit.legs[unit.legs.length - LEG + 3]) unit.hold = 2;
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
