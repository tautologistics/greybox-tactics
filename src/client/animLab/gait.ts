// Foot placement for walking and running: each foot stays planted on the
// ground until its turn to step, then swings along a curve (heel up and back
// first, then forward and down, like half a water drop) to a spot ahead of
// where the body will be. The body's height bobs with the steps and rises or
// sinks with the ground under the feet, so stairs need no special motion.

import * as THREE from 'three';
import { BODY } from './figure.ts';

/** The floor a walker treads on. */
export interface Ground {
  /** Floor height at a point. */
  height(x: number, z: number): number;
  /** Move a planned footfall to a sensible spot (the middle of a stair tread,
   *  not the one the other foot stands on). */
  snap?(foot: THREE.Vector3, heading: THREE.Vector3, other: THREE.Vector3): void;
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
  /** How high and far back the heel comes up just after the foot leaves the
   *  ground, as a share of the lift: 0 lifts straight up, 1 kicks the heel up
   *  behind as runners do. */
  kick: number;
  /** How far the foot reaches out ahead before it comes down, as a share of
   *  one step. */
  reach: number;
  /** How far the pelvis sits below standing height, metres: bent knees. */
  crouch: number;
}

interface Foot {
  planted: THREE.Vector3;
  /** 0 to 1 through the current stance while planted. */
  stance: number;
  from: THREE.Vector3;
  /** Where the current swing will land, chosen at lift-off. */
  target: THREE.Vector3;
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
      return { planted: at.clone(), stance: 0.5, from: at.clone(), target: at.clone(), swinging: false, at };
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
      const wasSwinging = foot.swinging;
      if (swingingNow && !wasSwinging) foot.from.copy(foot.at);
      foot.swinging = swingingNow;
      // Land ahead of where the body will be when the foot comes down by half
      // the ground the body covers while the foot is planted (duty x stride),
      // so the foot passes under the hips mid-stance. Half a stride, as
      // before, put a running foot down far in front and left the hips
      // trailing over the back foot.
      const timeLeft = swingingNow ? ((swing - local) * cycleLength) / Math.max(0.01, tune.speed) : 0;
      const landing = body
        .clone()
        .addScaledVector(heading, tune.speed * timeLeft + tune.stride * tune.duty * (swingingNow ? 1 : 0))
        .addScaledVector(right, (i === 0 ? -1 : 1) * BODY.hipHalf);
      landing.y = ground.height(landing.x, landing.z);
      ground.snap?.(landing, heading, this.feet[1 - i].at);
      // The landing is chosen at lift-off. Later it may only follow the body
      // sideways round a bend at the same floor height: switching to another
      // tread mid-swing made the foot sink into a step and pop up onto it.
      if (swingingNow && !wasSwinging) foot.target.copy(landing);
      else if (swingingNow && Math.abs(landing.y - foot.target.y) < 1e-6) foot.target.copy(landing);
      if (swingingNow) landing.copy(foot.target);
      if (swingingNow) {
        const t = local / swing;
        swingCurve(foot.from, landing, heading, Math.min(1, 0.5 * t + 0.5 * t * t * (3 - 2 * t)), tune, foot.at);
        foot.planted.copy(landing);
      } else {
        // the last swing frame can stop just short of the landing: finish it
        if (wasSwinging) foot.at.copy(foot.planted);
        foot.stance = tune.speed > 0.01 ? (local - swing) / Math.max(0.01, 1 - swing) : 0.5;
        // standing still: feet settle under the hips
        if (tune.speed <= 0.01) foot.at.lerp(landing, Math.min(1, dt * 4));
      }
    }
    // Walking vaults over the planted leg, so the pelvis is highest mid-stance;
    // running compresses into the planted leg, so it is lowest mid-stance and
    // highest in the air between steps.
    let support = 0;
    for (const foot of this.feet) if (!foot.swinging) support = Math.max(support, Math.sin(Math.PI * foot.stance));
    const rise = tune.duty >= 0.5 ? support : 1 - support;
    // The floor under the body: where the feet stand, or for a swinging foot
    // where it will land, so a foot lifted high doesn't lift the hips too.
    const standsOn = (foot: Foot): number => (foot.swinging ? foot.target.y : foot.at.y);
    const floor = (standsOn(this.feet[0]) + standsOn(this.feet[1])) / 2;
    const pelvis = body.clone();
    pelvis.y = Math.max(floor, ground.height(body.x, body.z)) + BODY.stand - tune.crouch + tune.bob * (2 * rise - 1);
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
      this.feet[i].target.copy(at);
      this.feet[i].swinging = false;
    }
  }
}

/** Where a swinging foot is, `t` (0 to 1) of the way from lift-off to landing.
 *  The foot passes through three set points between lift-off and landing, so
 *  their heights are what you see (a single cubic curve stays well below its
 *  control points, which kept the running foot low):
 *  - a quarter of the way: the heel kicked up behind, high when running
 *    (kick 1), barely when walking; the foot has hardly moved forward yet;
 *  - half way: brought through under the body, still high;
 *  - three quarters: reached a little past the landing spot, low, before it
 *    comes back and down onto it.
 *  A climb to a higher landing (a stair) is added from the first point on so
 *  the toe clears the edge; a drop to a lower one keeps the foot high until
 *  it has passed the edge it leaves. */
function swingCurve(from: THREE.Vector3, to: THREE.Vector3, heading: THREE.Vector3, t: number, tune: GaitTune, out: THREE.Vector3): void {
  const climb = Math.max(0, to.y - from.y);
  const drop = Math.max(0, from.y - to.y);
  const along = (share: number): THREE.Vector3 => from.clone().lerp(to, share);
  const kicked = along(0.12 - 0.1 * tune.kick).addScaledVector(UP, tune.lift * (0.5 + 3 * tune.kick * tune.kick) + climb * 0.6);
  kicked.y = Math.max(kicked.y, from.y + tune.lift * (0.5 + 3 * tune.kick * tune.kick) + climb * 0.6);
  const through = along(0.5).addScaledVector(UP, tune.lift * (1 + 1.5 * tune.kick) + climb);
  through.y = Math.max(through.y, Math.max(from.y, to.y) + tune.lift * (1 + 1.5 * tune.kick));
  const reached = to
    .clone()
    .addScaledVector(heading, tune.reach * tune.stride)
    .addScaledVector(UP, tune.lift * 0.6 + drop * 0.7);
  CURVE.points = [from, kicked, through, reached, to];
  CURVE.getPoint(Math.max(0, Math.min(1, t)), out);
}

/** One curve object reused for every swing (centripetal: no loops or overshoot
 *  between close points). */
const CURVE = new THREE.CatmullRomCurve3([], false, 'centripetal');
