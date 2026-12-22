// SPDX-License-Identifier: Apache-2.0
// Where on its target a unit's gun points, in scene metres: the target's chest,
// on whatever floor it stands (the street, a hill, a roof). One place for it, so
// the figure's gun (liveFigures.ts) and the agent's own view (eyesOn.ts) tilt up
// or down to the same point.

import * as THREE from 'three';
import type { Unit, World } from '../../sim/index.ts';
import { standY } from '../height.ts';

/** Height on a target the gun points at: chest height on a person, metres. */
export const AIM_HEIGHT = 1.3;

/** The living unit this one shoots at, or undefined. */
export function targetOf(world: World, unit: Unit): Unit | undefined {
  return unit.target ? world.units.find((other) => other.id === unit.target && other.hp > 0) : undefined;
}

/** The point on `target` a gun is aimed at (into `out`). */
export function aimPoint(world: World, target: Unit, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(target.x / 1000, standY(world.map, target.layer, target.x, target.y) + AIM_HEIGHT, target.y / 1000);
}

/** How far up (+) or down (-) from `from` the point is, radians (never steeper than over half a metre across). */
export function pitchToward(from: THREE.Vector3, point: THREE.Vector3): number {
  return Math.atan2(point.y - from.y, Math.max(0.5, Math.hypot(point.x - from.x, point.z - from.z)));
}
