// SPDX-License-Identifier: Apache-2.0
// Two-bone inverse kinematics (hip-knee-ankle, shoulder-elbow-wrist): where
// the middle joint goes so the limb reaches a target, bending toward a pole,
// within a limit on how far the joint may fold.

import * as THREE from 'three';

/** Where the middle joint and the end of a two-bone limb go.
 *  root: the shoulder or hip. target: where the hand or foot should be.
 *  pole: a point the knee or elbow bends toward. a, b: upper and lower bone
 *  lengths. maxBendDeg: the joint never folds further than this (180 would be
 *  folded flat), so a target too close is pushed out to what the joint allows.
 *  Returns [middle joint, end] positions; the end falls short of a target out
 *  of reach. */
export function solveTwoBone(
  root: THREE.Vector3,
  target: THREE.Vector3,
  pole: THREE.Vector3,
  a: number,
  b: number,
  maxBendDeg: number,
): [THREE.Vector3, THREE.Vector3] {
  const toTarget = new THREE.Vector3().subVectors(target, root);
  let reach = toTarget.length();
  // law of cosines: the shortest reach the bend limit allows
  const interior = Math.PI - (Math.min(179, Math.max(0, maxBendDeg)) * Math.PI) / 180;
  const minReach = Math.sqrt(a * a + b * b - 2 * a * b * Math.cos(interior));
  const maxReach = (a + b) * 0.9999;
  const dir = reach > 1e-6 ? toTarget.clone().divideScalar(reach) : new THREE.Vector3(0, -1, 0);
  reach = Math.min(maxReach, Math.max(minReach, reach));
  const end = root.clone().addScaledVector(dir, reach);
  // angle at the root between the limb's line and the upper bone
  const cosRoot = (a * a + reach * reach - b * b) / (2 * a * reach);
  const rootAngle = Math.acos(Math.min(1, Math.max(-1, cosRoot)));
  // the bend plane: the direction toward the pole, square to the limb's line
  const toPole = new THREE.Vector3().subVectors(pole, root);
  const bendDir = toPole.addScaledVector(dir, -toPole.dot(dir));
  if (bendDir.lengthSq() < 1e-9) bendDir.set(0, 0, 1).addScaledVector(dir, -dir.z);
  bendDir.normalize();
  const middle = root
    .clone()
    .addScaledVector(dir, a * Math.cos(rootAngle))
    .addScaledVector(bendDir, a * Math.sin(rootAngle));
  return [middle, end];
}
