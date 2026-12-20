// SPDX-License-Identifier: Apache-2.0
// Aiming while moving: the chest turns at most AIM.twistFree off the hips. A
// gun aimed further round than that from the way the figure goes turns the
// hips toward it too, so it sidesteps and, with the gun straight behind,
// backpedals facing it. One rule for the figures in play (liveFigures.ts) and
// the lab's aim station (aimStation.ts), so the lab shows what the game does.
// Chris (2026-12-20): "their whole body will twist 180 degrees backwards,
// which is not physically possible".

import * as THREE from 'three';
import { AIM } from '#theme/content/combat.ts';

const UP = new THREE.Vector3(0, 1, 0);

/** How fast the hips turn toward or away from where the gun points (rad/s). */
export const HIP_TURN = 6;

/** The angle (rad) to turn `a` by about UP (applyAxisAngle) to point along `b`, -pi to pi. */
export function turnTo(a: THREE.Vector3, b: THREE.Vector3): number {
  return Math.atan2(a.z * b.x - a.x * b.z, a.x * b.x + a.z * b.z);
}

/** The torso's twist limit off the hips (rad). */
export function twistLimit(): number {
  return (AIM.twistFree * Math.PI) / 180;
}

/**
 * The hips' new turn off the way the figure travels (rad, about UP), eased at
 * HIP_TURN from `hipOff`: none while the chest, facing `torsoWant`, is within
 * the twist limit of the way it goes; past it the hips come round, slowly at
 * first (a sidestep, the chest still twisted the most), all the way at
 * straight behind, where it backpedals facing the gun. `aiming` false (gun
 * down, standing, or turning on the spot) lets the hips come back to the way
 * it goes.
 */
export function hipTurn(travel: THREE.Vector3, torsoWant: THREE.Vector3, hipOff: number, dt: number, aiming: boolean): number {
  const twist = twistLimit();
  let off = 0;
  if (aiming) {
    const want = turnTo(travel, torsoWant);
    off = Math.sign(want) * Math.max(0, ((Math.abs(want) - twist) * Math.PI) / (Math.PI - twist));
  }
  // The hips always turn the short way round to where they are wanted. With
  // the gun straight behind, wanted half a turn either side is the same way
  // to face: as the gun swung past behind the hips used to wind on round the
  // way they were going, and then, a little past it, spin most of a turn
  // back through the front, where a small turn the other way and the chest's
  // own twist were all it needed (Chris's recording, 2026-12-20).
  const step = Math.max(-HIP_TURN * dt, Math.min(HIP_TURN * dt, wrap(off - hipOff)));
  return wrap(hipOff + step);
}

/** An angle brought into -pi to pi. */
function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Turn `chest` (in place) back to within the twist limit of the hips' `heading`. */
export function clampChest(heading: THREE.Vector3, chest: THREE.Vector3): THREE.Vector3 {
  const twist = twistLimit();
  const twisted = turnTo(heading, chest);
  if (Math.abs(twisted) > twist) chest.copy(heading).applyAxisAngle(UP, Math.sign(twisted) * twist);
  return chest;
}
