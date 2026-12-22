// SPDX-License-Identifier: Apache-2.0
// What a unit can notice (rules book chapter 1, Sight and the view cone): a
// wide cone round where it looks (look.ts), and all round close up. Every check
// of "does this unit see that one" goes through here, together with the line of
// sight; the squad's fog of war (vision.ts) uses the same cone per agent.

import { ONE, cosDegrees, idiv, isqrt } from './math.ts';
import { clearLine } from './lineOfFire.ts';
import { typeOf, type Unit } from './unit.ts';
import type { World } from './worldState.ts';

export interface View {
  /** The cone's angle across, whole degrees. */
  angle: number;
  /** Cosine (scaled by ONE) of half the cone's angle. */
  cos: number;
  /** Closer than this (mm) it notices all round. */
  near: number;
}

/** The unit's field of view. One place for it, so an upgrade (augmented
 *  vision, ideas.md) can widen or lengthen one unit's view later. */
export function viewOf(unit: Unit): View {
  const type = typeOf(unit.kind);
  return { angle: type.cone, cos: cosDegrees(idiv(type.cone, 2)), near: type.near };
}

/** The way the unit looks (look.ts), or the way it faces before it has looked. */
export function lookOf(unit: Unit): [number, number] {
  return unit.lookX || unit.lookY ? [unit.lookX, unit.lookY] : [unit.fx, unit.fy];
}

/** (x, y) mm is in the unit's field of view (not whether a wall is in the way). */
export function inView(unit: Unit, x: number, y: number): boolean {
  // riding a car or a train it sees out of every window
  if (unit.ride) return true;
  const dx = x - unit.x;
  const dy = y - unit.y;
  const d2 = dx * dx + dy * dy;
  const view = viewOf(unit);
  if (d2 <= view.near * view.near) return true;
  const [lx, ly] = lookOf(unit);
  // the cosine of the angle off the look, times ONE times the distance
  return dx * lx + dy * ly >= view.cos * isqrt(d2);
}

/** The viewer notices the target: in its field of view, with a clear line of sight. */
export function sees(world: World, viewer: Unit, target: Unit): boolean {
  return inView(viewer, target.x, target.y) && clearLine(world, viewer, target);
}

/** For the fog of war: each agent's look and view as whole numbers (look x, look y,
 *  cosine of the half angle, all-round radius in tiles). */
export function viewCone(unit: Unit): [number, number, number, number] {
  const [lx, ly] = lookOf(unit);
  const view = viewOf(unit);
  // riding, it sees out of every window (inView)
  return [lx, ly, unit.ride ? -ONE : view.cos, idiv(view.near, 1000)];
}
