// SPDX-License-Identifier: Apache-2.0
// A figure climbing a ladder in the city, as the animation lab's ladder
// station poses it (animLab/stations.ts LadderStation), at any height.

import * as THREE from 'three';
import type { PoseTargets } from '../animLab/figure.ts';
import { torso } from '../animLab/stations.ts';

const UP = new THREE.Vector3(0, 1, 0);
/** Rung spacing (m), as drawn (stairs.ts addLadder). */
const RUNG_GAP = 0.3;

/**
 * Pose targets for a climber on the ladder whose rails stand on the wall at
 * `foot` (at the ground), the wall the way `toWall` (unit, along the ground),
 * risen `risen` metres. Each move lifts a hand and the opposite foot two
 * rungs; the lower hand and lower foot move, so the hips rise 0.3 m a move.
 */
export function ladderTargets(foot: THREE.Vector3, toWall: THREE.Vector3, risen: number, lean: number): PoseTargets {
  const u = Math.max(0, risen) / RUNG_GAP;
  const k = Math.floor(u);
  const t = u - k;
  const ease = t * t * (3 - 2 * t);
  // rung held by a limb that starts on rung `start` and moves on moves of parity `parity`
  const rung = (start: number, parity: number): { y: number; out: number } => {
    const movesBefore = parity === 0 ? Math.ceil(k / 2) : Math.floor(k / 2);
    const from = start + 2 * movesBefore;
    if (k % 2 === parity) return { y: (from + 2 * ease) * RUNG_GAP, out: Math.sin(Math.PI * t) * 0.12 };
    return { y: from * RUNG_GAP, out: 0 };
  };
  const hR = rung(5, 0);
  const fL = rung(0, 0);
  const hL = rung(6, 1);
  const fR = rung(1, 1);
  const facing = toWall.clone().setY(0).normalize();
  const right = new THREE.Vector3().crossVectors(facing, UP).normalize();
  // local (across, up, out from the wall) to world
  const at = (x: number, y: number, z: number): THREE.Vector3 => foot.clone().addScaledVector(right, x).addScaledVector(UP, y).addScaledVector(facing, -z);
  const pelvis = at(0, (fL.y + fR.y) / 2 + 0.7, 0.42);
  const [chest, head] = torso(pelvis, facing, right, 0.08 * lean, 0);
  const footAt = (side: number, hold: { y: number; out: number }): THREE.Vector3 => at(side * 0.13, hold.y, 0.18 + hold.out);
  const handAt = (side: number, hold: { y: number; out: number }): THREE.Vector3 => at(side * 0.16, hold.y + 0.02, 0.05 + hold.out);
  // knees forward and a little out; elbows down and out
  const pole = (base: THREE.Vector3, x: number, y: number, z: number): THREE.Vector3 => base.clone().addScaledVector(right, x).addScaledVector(UP, y).addScaledVector(facing, -z);
  return {
    pelvis,
    chest,
    head,
    facing,
    footL: footAt(-1, fL),
    footR: footAt(1, fR),
    handL: handAt(-1, hL),
    handR: handAt(1, hR),
    kneePoleL: pole(pelvis, -0.35, -0.3, -1),
    kneePoleR: pole(pelvis, 0.35, -0.3, -1),
    elbowPoleL: pole(chest, -0.6, -0.6, 0.3),
    elbowPoleR: pole(chest, 0.6, -0.6, 0.3),
  };
}
