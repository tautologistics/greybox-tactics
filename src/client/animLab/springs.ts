// SPDX-License-Identifier: Apache-2.0
// Second-order spring smoothing for animation targets: each body part chases
// where it should be with a stiffness (Hz), a damping ratio and a response
// (anticipation or overshoot), so motion has weight instead of snapping.
// The formulation is the common "second-order system" used for procedural
// animation (frequency f, damping z, response r).

import * as THREE from 'three';

/** How a spring behaves. f: stiffness as a natural frequency in Hz (higher
 *  settles faster). z: damping ratio (0 wobbles forever, 1 settles without
 *  overshoot). r: response (0 eases in, 1 follows at once, above 1 overshoots,
 *  below 0 anticipates by moving the wrong way first). */
export interface SpringTune {
  f: number;
  z: number;
  r: number;
}

/** A point that follows a moving target through a second-order spring. */
export class SpringPoint {
  readonly value = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  private readonly lastTarget = new THREE.Vector3();
  private readonly targetVelocity = new THREE.Vector3();
  private started = false;

  /** Jump straight to a point with no motion (on start or after a teleport). */
  reset(at: THREE.Vector3): void {
    this.value.copy(at);
    this.lastTarget.copy(at);
    this.velocity.set(0, 0, 0);
    this.started = true;
  }

  /** Push the point, as a recoil or a blow does: adds to its velocity (m/s). */
  kick(push: THREE.Vector3): void {
    this.velocity.add(push);
  }

  /** Move toward `target` over `dt` seconds. */
  update(target: THREE.Vector3, dt: number, tune: SpringTune): THREE.Vector3 {
    if (!this.started) this.reset(target);
    if (dt <= 0) return this.value;
    const k1 = tune.z / (Math.PI * tune.f);
    const k2 = 1 / ((2 * Math.PI * tune.f) ** 2);
    const k3 = (tune.r * tune.z) / (2 * Math.PI * tune.f);
    // stays stable when a frame is long next to the spring's own period
    const k2Stable = Math.max(k2, (dt * dt) / 2 + (dt * k1) / 2, dt * k1);
    this.targetVelocity.subVectors(target, this.lastTarget).divideScalar(dt);
    this.lastTarget.copy(target);
    this.value.addScaledVector(this.velocity, dt);
    // acceleration = (target + k3 * targetVelocity - value - k1 * velocity) / k2
    const accel = new THREE.Vector3()
      .copy(target)
      .addScaledVector(this.targetVelocity, k3)
      .sub(this.value)
      .addScaledVector(this.velocity, -k1)
      .divideScalar(k2Stable);
    this.velocity.addScaledVector(accel, dt);
    return this.value;
  }
}
