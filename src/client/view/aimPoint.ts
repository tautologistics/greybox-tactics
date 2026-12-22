// SPDX-License-Identifier: Apache-2.0
// Where on its target a unit's gun points, in scene metres: the target's chest,
// on whatever floor it stands (the street, a hill, a roof). One place for it, so
// the figure's gun (liveFigures.ts) and the agent's own view (eyesOn.ts) tilt up
// or down to the same point.

import * as THREE from 'three';
import { AGENT, DUTY_FIRE, type Unit, type World } from '../../sim/index.ts';
import { standY } from '../height.ts';

/** Height on a target the gun points at: chest height on a person, metres. */
export const AIM_HEIGHT = 1.3;

/** Height above the street that a shot at a spot (Fire here) is aimed at and lands, metres. */
export const SPOT_HEIGHT = 0.4;

/** The living unit this one shoots at, or undefined. */
export function targetOf(world: World, unit: Unit): Unit | undefined {
  return unit.target ? world.units.find((other) => other.id === unit.target && other.hp > 0) : undefined;
}

/** The point on `target` a gun is aimed at (into `out`). */
export function aimPoint(world: World, target: Unit, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(target.x / 1000, standY(world.map, target.layer, target.x, target.y) + AIM_HEIGHT, target.y / 1000);
}

/**
 * Where the unit's gun is aimed, whatever it shoots at (into `out`), or null
 * when it is aimed at nothing: its target's chest, else, for an agent on Fire
 * here (chapter 3), the spot it fires on. The figure's gun, the agent view and
 * the tracers all go by this one point, so none of them is left level while
 * the shots go down (Chris, 2026-12-22, firing from a roof into a Fire here
 * ring: "the gun is pointed straight out ahead").
 */
export function aimedAt(world: World, unit: Unit, out = new THREE.Vector3()): THREE.Vector3 | null {
  const target = targetOf(world, unit);
  if (target) return aimPoint(world, target, out);
  if (unit.kind === AGENT && unit.duty === DUTY_FIRE) return out.set(unit.dutyX / 1000, standY(world.map, 0, unit.dutyX, unit.dutyY) + SPOT_HEIGHT, unit.dutyY / 1000);
  return null;
}

/** How far up (+) or down (-) from `from` the point is, radians (never steeper than over half a metre across). */
export function pitchToward(from: THREE.Vector3, point: THREE.Vector3): number {
  return Math.atan2(point.y - from.y, Math.max(0.5, Math.hypot(point.x - from.x, point.z - from.z)));
}

/** Scanning with no one to aim at, how the eyes go up and down (Chris, 2026-12-22:
 *  "looking up at buildings that could have agents on top, something to check once
 *  in a while. But ... looking down at the street, looking for threats is more
 *  ... common"): mostly down at the street a little way out (further out the
 *  higher the eyes are), and every `every` seconds a glance up at the roofs for
 *  `up` seconds. Ticks of the sim clock, so it holds still while paused. */
export const SCAN = {
  /** Where the eyes rest on the street: this far out, plus the eyes' height above it (m). */
  out: 12,
  /** Never looking further down than this while scanning (radians). */
  steepest: (40 * Math.PI) / 180,
  /** The glance up: how far up (radians), how long (s), how often (s). */
  upAngle: (18 * Math.PI) / 180,
  up: 1.5,
  every: 9,
};

/** The scanning tilt (radians, + up) for eyes `above` metres over the street, at sim
 *  time `seconds`; `phase` (seconds, e.g. from the unit's id) spreads the squad's glances
 *  apart. `glance` false: no glances up (in a fight, gun up: Chris, 2026-12-22, "that
 *  scanning behavior may be continuing while during an engagement"). */
export function scanPitch(above: number, seconds: number, phase: number, glance = true): number {
  const t = (((seconds + phase) % SCAN.every) + SCAN.every) % SCAN.every;
  if (glance && t < SCAN.up) return SCAN.upAngle;
  const h = Math.max(0, above);
  return -Math.min(SCAN.steepest, Math.atan2(h, SCAN.out + h));
}
