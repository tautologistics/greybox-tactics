// Foot placement for walking and running: each foot stays planted on the
// ground until its turn to step, then swings in an arc to a spot ahead of
// where the body will be. The body's height bobs with the steps and rises or
// sinks with the ground under the feet, so stairs need no special motion.

import * as THREE from 'three';
import { BODY } from './figure.ts';

/** The floor a walker treads on. */
export interface Ground {
  /** Floor height at a point. */
  height(x: number, z: number): number;
  /** Move a planned footfall to a sensible spot (the middle of a stair tread). */
  snap?(foot: THREE.Vector3, heading: THREE.Vector3): void;
}

/** How a walker moves, from the lab's sliders and the station. */
export interface GaitTune {
  /** Metres per second along the path. */
  speed: number;
  /** Length of one step (one foot's swing), metres. */
  stride: number;
  /** Share of a step cycle each foot spends on the ground: above 0.5 walks
   *  (both feet down for a moment), below 0.5 runs (both off the ground). */
  duty: number;
  /** How high a swinging foot lifts, metres. */
  lift: number;
  /** How far the pelvis rises and falls each step, metres. */
  bob: number;
}

interface Foot {
  planted: THREE.Vector3;
  from: THREE.Vector3;
  swinging: boolean;
  /** Where the foot is drawn this frame. */
  at: THREE.Vector3;
}

const UP = new THREE.Vector3(0, 1, 0);

/** Steps two feet under a body that moves along a path. */
export class Walker {
  /** Step cycles done; each foot swings once per cycle. */
  phase = 0;
  readonly feet: [Foot, Foot];

  constructor(start: THREE.Vector3, heading: THREE.Vector3) {
    const right = new THREE.Vector3().crossVectors(heading, UP).normalize();
    const make = (side: number): Foot => {
      const at = start.clone().addScaledVector(right, side * BODY.hipHalf);
      return { planted: at.clone(), from: at.clone(), swinging: false, at };
    };
    this.feet = [make(-1), make(1)];
  }

  /** Move the feet for a body at `body` (on the ground) heading `heading`, and
   *  return the pelvis position to use. */
  update(dt: number, body: THREE.Vector3, heading: THREE.Vector3, tune: GaitTune, ground: Ground): THREE.Vector3 {
    const cycleLength = Math.max(0.2, tune.stride * 2);
    this.phase += (tune.speed * dt) / cycleLength;
    const right = new THREE.Vector3().crossVectors(heading, UP).normalize();
    const swing = 1 - tune.duty;
    for (let i = 0; i < 2; i++) {
      const foot = this.feet[i];
      // each foot's place in its own cycle, the two half a cycle apart
      const local = (((this.phase + i * 0.5) % 1) + 1) % 1;
      const swingingNow = local < swing && tune.speed > 0.01;
      if (swingingNow && !foot.swinging) foot.from.copy(foot.at);
      foot.swinging = swingingNow;
      // land half a stride ahead of where the body will be when the foot comes down
      const timeLeft = swingingNow ? ((swing - local) * cycleLength) / Math.max(0.01, tune.speed) : 0;
      const landing = body
        .clone()
        .addScaledVector(heading, tune.speed * timeLeft + tune.stride * 0.5 * (swingingNow ? 1 : 0))
        .addScaledVector(right, (i === 0 ? -1 : 1) * BODY.hipHalf);
      landing.y = ground.height(landing.x, landing.z);
      ground.snap?.(landing, heading);
      if (swingingNow) {
        const t = local / swing;
        const ease = t * t * (3 - 2 * t);
        foot.at.lerpVectors(foot.from, landing, ease);
        foot.at.y += Math.sin(Math.PI * t) * tune.lift + Math.max(0, landing.y - foot.from.y) * Math.sin(Math.PI * Math.min(1, t * 1.5)) * 0.5;
        foot.planted.copy(landing);
      } else if (tune.speed <= 0.01 && !foot.swinging) {
        // standing still: feet settle under the hips
        foot.at.lerp(landing, Math.min(1, dt * 4));
      }
    }
    // the pelvis rides above the feet: lowest when both are down, highest mid-stride
    const floor = (this.feet[0].at.y + this.feet[1].at.y) / 2;
    const bob = tune.bob * Math.cos(this.phase * Math.PI * 4);
    const pelvis = body.clone();
    pelvis.y = Math.max(floor, ground.height(body.x, body.z)) + BODY.stand - tune.bob + bob;
    // never higher than the legs reach
    const lowestFoot = Math.min(this.feet[0].at.y, this.feet[1].at.y);
    pelvis.y = Math.min(pelvis.y, lowestFoot + (BODY.thigh + BODY.shin) * 0.97 + BODY.ankle);
    return pelvis;
  }

  /** Put both feet under the body at once (after a jump back to the start). */
  reset(body: THREE.Vector3, heading: THREE.Vector3, ground: Ground): void {
    const right = new THREE.Vector3().crossVectors(heading, UP).normalize();
    for (let i = 0; i < 2; i++) {
      const at = body.clone().addScaledVector(right, (i === 0 ? -1 : 1) * BODY.hipHalf);
      at.y = ground.height(at.x, at.z);
      this.feet[i].at.copy(at);
      this.feet[i].planted.copy(at);
      this.feet[i].swinging = false;
    }
  }
}
