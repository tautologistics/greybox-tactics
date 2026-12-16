// SPDX-License-Identifier: Apache-2.0
// Turning round at speed, and turning round from a stand. A pivot turn is a
// runner's sharp change of direction, used by the shuttle run at each end and
// by the corners station at corners too sharp to round: the body starts to
// turn as it brakes, the foot on the ground catches it while the other steps
// out past it, so by the time that foot lands the body is half turned and
// leaning to its side; then it turns the rest of the way on both feet, set low
// like a sprinter, and launches off the back foot. A stop turn is how someone
// walking turns round: they stop, then step round on the spot.

import * as THREE from 'three';
import { BODY, type PoseTargets } from './figure.ts';
import type { Walker } from './gait.ts';
import { type MoveTune, swingingHands, torso } from './stations.ts';

const UP = new THREE.Vector3(0, 1, 0);

/** Share of Pivot time spent catching (the first half of the turn, while the
 *  free foot steps out), at the least. */
const CATCH_SHARE = 0.45;
/** Hardest braking (m/s²) in the catch: a faster catch takes longer than its
 *  share of Pivot time, so the body isn't stopped dead. */
const CATCH_DECEL = 8;
/** Where the catching foot comes down: this share of the catch's run ahead
 *  of the hips. */
const PLANT_AHEAD = 0.85;
/** How high (metres) the free foot lifts as it steps out. */
const STEP_LIFT = 0.14;
/** Where the hips end as it sets to go: this share of the way from the
 *  front foot (the one that caught) to the back one. */
const SET_OVER = 0.3;
/** The lean toward the way out as it sets to go (radians, at Lean 1). */
const SET_LEAN = 0.45;
/** Heels raised (radians) at the middle of the turn on both feet. */
const BALL_PITCH = 0.35;
/** The most of its full length (hip to ankle) the foot that steps out may be
 *  from its hip as the turn ends and the body rises to go: it lands closer
 *  than Step out if it would be further, so that knee stays bent to push off. */
const BENT_REACH = 0.86;
/** Share of the catch over which the catching foot settles flat. */
const SETTLE = 0.25;
/** Speed (m/s) a launch starts from. */
export const PUSH_SPEED = 0.4;
/** A stop turn: seconds for each of its three steps, and how high a foot lifts. */
const STOP_STEP = 0.3;
const STOP_LIFT = 0.07;

/** 0 below 0, 1 above 1, eased between. */
export function smooth(x: number): number {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
}

/** Of a turn of `angle` radians (signed, + turns left about up), the foot on
 *  the side it turns to: 0 left, 1 right. */
function insideFoot(angle: number): number {
  return angle > 0 ? 0 : 1;
}

/** The settings a pivot turn reads. */
export interface PivotTune {
  /** Seconds the turn takes, catch and turn (the catch takes longer from a
   *  high speed). */
  pivot: number;
  /** How far behind the catching foot, along the way out, the other foot
   *  lands, metres. */
  stepOut: number;
  /** Extra drop of the hips, metres. */
  squat: number;
  /** Lean into the way out, 1 = as designed. */
  lean: number;
}

/** How long (seconds) the catch takes from `speed`, and how far (metres) the
 *  body travels in it, slowing evenly to a stop. */
export function catchOf(speed: number, pivot: number): { time: number; distance: number } {
  const time = Math.max(CATCH_SHARE * Math.max(0.05, pivot), speed / CATCH_DECEL);
  return { time, distance: (speed * time) / 2 };
}

/**
 * One pivot turn. Catch: the foot on the inside of the turn is down (or about
 * to land) and holds; the body carries on over it, slowing to a stop, and
 * turns quickly at first, half the turn by the time the other foot, swinging
 * up and through, lands past it, set out behind it along the way out and a
 * hip's width across. The lean grows to the body's side as it turns side-on,
 * toward the way out. Turn: both feet down, on the balls of the feet, body and
 * feet keep turning the second half, the hips moving over the front foot, low
 * and leaning into the way out, then rising to go.
 */
export class PivotTurn {
  /** The foot that catches (0 left, 1 right). */
  plantFoot = 0;
  /** Seconds in, and the catch's and the turn's lengths. */
  private time = 0;
  private catchTime = 0;
  private turnTime = 0;
  /** The signed turn (radians, + left) and the ways in and out. */
  private angle = Math.PI;
  readonly inDir = new THREE.Vector3(1, 0, 0);
  readonly outDir = new THREE.Vector3(-1, 0, 0);
  private readonly feetFrom = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly feetTo = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly pelvisFrom = new THREE.Vector3();
  private catchDistance = 0;
  /** Backward lean carried in from braking (radians), eased out in the catch. */
  private leanFrom = 0;
  /** The forward lean (radians) beyond the run's own at the last pose, for
   *  the launch to ease out of. */
  leanOut = 0;

  /**
   * Start a turn from running along `inDir` at `speed`, the hips at `pelvis`.
   * `angle` is the turn (signed, + left); null for an about-turn either way,
   * toward the foot that is down. `crouch` is the run's knee bend (metres
   * the hips sit below standing), which the turn rises back to as it ends.
   */
  start(walker: Walker, pelvis: THREE.Vector3, speed: number, inDir: THREE.Vector3, angle: number | null, tune: PivotTune, backLean: number, crouch: number): void {
    this.time = 0;
    const timing = catchOf(speed, tune.pivot);
    this.catchTime = timing.time;
    this.catchDistance = timing.distance;
    this.turnTime = (1 - CATCH_SHARE) * Math.max(0.05, tune.pivot);
    this.inDir.copy(inDir).setY(0).normalize();
    const feet = walker.feet;
    const landing = (i: number): THREE.Vector3 => (feet[i].swinging ? feet[i].target : feet[i].planted).clone().setY(0);
    if (angle === null) {
      // the foot coming down catches (or, both down, the one in front: the
      // one behind is about to lift); the body turns toward its side
      const swinging = feet.map((foot) => foot.swinging);
      const along = (i: number): number => landing(i).dot(this.inDir);
      this.plantFoot = swinging[0] !== swinging[1] ? (swinging[1] ? 1 : 0) : along(1) > along(0) ? 1 : 0;
      this.angle = this.plantFoot === 0 ? Math.PI : -Math.PI;
    } else {
      this.angle = angle;
      this.plantFoot = insideFoot(angle);
    }
    this.outDir.copy(this.inDir).applyAxisAngle(UP, this.angle);
    const free = 1 - this.plantFoot;
    for (let i = 0; i < 2; i++) this.feetFrom[i].copy(feet[i].at);
    // the catching foot comes down most of the catch's run ahead of the hips,
    // on its own side, and the body carries on over it to a stop
    const across = new THREE.Vector3().crossVectors(this.inDir, UP).normalize();
    const side = landing(this.plantFoot).sub(pelvis).dot(across) >= 0 ? 1 : -1;
    const plant = this.feetTo[this.plantFoot]
      .copy(pelvis)
      .setY(0)
      .addScaledVector(this.inDir, PLANT_AHEAD * this.catchDistance)
      .addScaledVector(across, side * BODY.hipHalf);
    // the free foot lands behind the catching one along the way out, on its
    // own side of the body as it will face
    // as far as Step out, but no further than leaves that knee bent where the
    // hips end, set over the front foot and back up at the run's height
    const rightOut = new THREE.Vector3().crossVectors(this.outDir, UP).normalize();
    const freeSide = free === 1 ? 1 : -1;
    const longest = BENT_REACH * (BODY.thigh + BODY.shin);
    const hipHeight = BODY.stand - crouch - BODY.ankle;
    let stepOut = Math.max(0, tune.stepOut);
    for (;;) {
      this.feetTo[free].copy(plant).addScaledVector(this.outDir, -stepOut).addScaledVector(rightOut, freeSide * 2 * BODY.hipHalf);
      const hip = plant.clone().lerp(this.feetTo[free], SET_OVER).addScaledVector(rightOut, freeSide * BODY.hipHalf);
      const flat = hip.distanceTo(this.feetTo[free]);
      if (stepOut <= 0 || flat * flat + hipHeight * hipHeight <= longest * longest) break;
      stepOut = Math.max(0, stepOut - 0.01);
    }
    this.pelvisFrom.copy(pelvis);
    this.leanFrom = backLean;
  }

  /** Whether the turn is over (call finish next). */
  get done(): boolean {
    return this.time >= this.catchTime + this.turnTime;
  }

  /** Share of the turn made by `t` seconds in: quick at first, half at the
   *  end of the catch, the rest easing to a stop, with no pause between. */
  private turned(t: number): number {
    if (t < this.catchTime) {
      const c = t / this.catchTime;
      return 0.5 * c * (1.5 - 0.5 * c);
    }
    const k = Math.min(1, (t - this.catchTime) / this.turnTime);
    // the catch ends turning at 0.25 of the turn per catch length; carry
    // that rate on, then ease to a stop (a cubic with those ends)
    const b0 = Math.min(3, (0.5 * this.turnTime) / this.catchTime);
    return 0.5 + 0.5 * (b0 * k + (3 - 2 * b0) * k * k + (b0 - 2) * k * k * k);
  }

  /** The pose `dt` seconds on. `run` gives the knee bend and forward lean. */
  update(dt: number, walker: Walker, run: MoveTune, tune: PivotTune): PoseTargets {
    this.time += dt;
    const t = Math.min(this.time, this.catchTime + this.turnTime);
    const catching = Math.min(1, t / this.catchTime);
    const turning = Math.max(0, (t - this.catchTime) / this.turnTime);
    const heading = this.inDir.clone().applyAxisAngle(UP, this.angle * this.turned(t));
    const right = new THREE.Vector3().crossVectors(heading, UP).normalize();
    const freeIndex = 1 - this.plantFoot;
    const plantTo = this.feetTo[this.plantFoot];
    const freeTo = this.feetTo[freeIndex];
    // the catching foot settles flat where it came down, then stays
    const settle = smooth(catching / SETTLE);
    const plant = this.feetFrom[this.plantFoot].clone().lerp(plantTo, settle);
    plant.y = this.feetFrom[this.plantFoot].y * (1 - settle);
    // the free foot lifts and comes through on its own side, then reaches
    // across to land: along the way first, across late, so the feet never cross
    const reach = smooth(catching);
    const start = this.feetFrom[freeIndex].clone().setY(0);
    const across = new THREE.Vector3().crossVectors(this.inDir, UP).normalize();
    const out = 1 - (1 - reach) * (1 - reach);
    const free = start.clone().lerp(freeTo, out);
    free.addScaledVector(across, freeTo.clone().sub(start).dot(across) * (reach * reach * reach - out));
    free.y = catching < 1 ? Math.max(this.feetFrom[freeIndex].y * (1 - reach), STEP_LIFT * Math.sin(Math.PI * catching)) : 0;
    // hips: carried on over the catching foot, slowing evenly to a stop (and
    // across to between the feet); then over the front foot, set to go
    const carried = this.pelvisFrom.clone().setY(0).addScaledVector(this.inDir, this.catchDistance);
    const middle = plantTo.clone().lerp(freeTo, 0.5);
    carried.addScaledVector(across, middle.clone().sub(carried).dot(across));
    const set = plantTo.clone().lerp(freeTo, SET_OVER);
    const low = BODY.stand - run.crouch - tune.squat;
    const pelvis = turning === 0 ? this.pelvisFrom.clone().setY(0).lerp(carried, 1 - (1 - catching) * (1 - catching)) : carried.clone().lerp(set, smooth(turning));
    pelvis.y = turning === 0 ? this.pelvisFrom.y + (low - this.pelvisFrom.y) * smooth(catching) : low + tune.squat * smooth(turning);
    // lean: braking's lean back eases out; the lean toward the way out grows
    // as the body turns side-on to it (to the side, not back), then sets
    const toward = tune.lean * SET_LEAN * smooth(t / (this.catchTime + 0.5 * this.turnTime));
    const back = this.leanFrom * (1 - smooth(catching));
    this.leanOut = toward * this.outDir.dot(heading) - back;
    const forward = run.lean * 0.04 + this.leanOut;
    const [chest, head] = torso(pelvis, heading, right, forward, toward * this.outDir.dot(right));
    // hands up and in front, ready to drive
    const hand = (side: number): THREE.Vector3 => chest.clone().addScaledVector(heading, 0.18).addScaledVector(right, side * (BODY.shoulderHalf + 0.02)).addScaledVector(UP, -0.36);
    const feet = walker.feet;
    feet[this.plantFoot].at.copy(plant);
    feet[freeIndex].at.copy(free);
    // turning on the balls of the feet once both are down
    const onBalls = BALL_PITCH * Math.sin(Math.PI * turning);
    for (const foot of feet) foot.pitch = onBalls;
    return { pelvis, chest, head, facing: heading, footL: feet[0].at.clone(), footR: feet[1].at.clone(), footPitchL: onBalls, footPitchR: onBalls, handL: hand(-1), handR: hand(1) };
  }

  /** Hand the feet back to the walker to launch along the way out, the
   *  back foot (the one that stepped out) swinging first. */
  finish(walker: Walker): void {
    for (const foot of walker.feet) {
      foot.at.setY(0);
      foot.planted.copy(foot.at);
      foot.target.copy(foot.at);
      foot.swinging = false;
      foot.landAhead = Number.NaN;
      foot.pitch = 0;
    }
    // foot i swings while (phase + i/2) mod 1 is under 1 - duty
    walker.phase = Math.ceil(walker.phase) + (this.plantFoot === 0 ? 0.5 : 0) + 1e-4;
  }
}

/**
 * A stop turn: someone walking stops, then turns round on the spot in three
 * steps, each foot swinging round the point between the feet: the foot on the
 * side they turn to steps a quarter round behind, the other foot half round in
 * front, then the first the last quarter. The feet never land on each other.
 */
export class StopTurn {
  private time = 0;
  /** +1 turning left, -1 right. */
  private spin = 1;
  readonly inDir = new THREE.Vector3(1, 0, 0);
  readonly outDir = new THREE.Vector3(-1, 0, 0);
  private readonly centre = new THREE.Vector3();
  /** Each foot's place from the centre as the turn starts. */
  private readonly offsets = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly heights = [0, 0];
  private pelvisHeight = BODY.stand;
  /** The foot that steps first (and last). */
  private first = 0;

  /** Start an about-turn, toward `spin` (+1 left, -1 right). */
  start(walker: Walker, pelvis: THREE.Vector3, inDir: THREE.Vector3, spin: number): void {
    this.time = 0;
    this.spin = spin;
    this.inDir.copy(inDir).setY(0).normalize();
    this.outDir.copy(this.inDir).negate();
    this.first = insideFoot(spin);
    const feet = walker.feet;
    this.centre.copy(feet[0].at).lerp(feet[1].at, 0.5).setY(0);
    for (let i = 0; i < 2; i++) {
      this.offsets[i].copy(feet[i].at).sub(this.centre).setY(0);
      this.heights[i] = feet[i].at.y;
    }
    this.pelvisHeight = pelvis.y;
  }

  get done(): boolean {
    return this.time >= 3 * STOP_STEP;
  }

  update(dt: number, walker: Walker, walk: MoveTune): PoseTargets {
    this.time += dt;
    const step = Math.min(3, this.time / STOP_STEP);
    // each move's share done: the first foot's two quarters, the other's half
    const move = (n: number): number => smooth(step - n);
    const turnOf = [0, 0];
    turnOf[this.first] = (Math.PI / 2) * (move(0) + move(2));
    turnOf[1 - this.first] = Math.PI * move(1);
    const heading = this.inDir.clone().applyAxisAngle(UP, this.spin * Math.PI * smooth(step / 3));
    const right = new THREE.Vector3().crossVectors(heading, UP).normalize();
    const feet = walker.feet;
    for (let i = 0; i < 2; i++) {
      const at = this.centre.clone().add(this.offsets[i].clone().applyAxisAngle(UP, this.spin * turnOf[i]));
      // lifted while it moves
      const moving = i === this.first ? (step < 1 ? step : step > 2 ? step - 2 : 0) : step > 1 && step < 2 ? step - 1 : 0;
      at.y = Math.max(this.heights[i] * (1 - Math.min(1, step)), STOP_LIFT * Math.sin(Math.PI * moving));
      feet[i].at.copy(at);
      feet[i].pitch = 0;
    }
    const pelvis = this.centre.clone().setY(this.pelvisHeight);
    const [chest, head] = torso(pelvis, heading, right, walk.lean * 0.04, 0);
    const [handL, handR] = swingingHands(chest, right, heading, 0.5, walk.duty, walk, 0);
    return { pelvis, chest, head, facing: heading, footL: feet[0].at.clone(), footR: feet[1].at.clone(), footPitchL: 0, footPitchR: 0, handL, handR };
  }

  /** Hand the feet back to the walker to walk off along the way out. */
  finish(walker: Walker): void {
    for (const foot of walker.feet) {
      foot.at.setY(0);
      foot.planted.copy(foot.at);
      foot.target.copy(foot.at);
      foot.swinging = false;
      foot.landAhead = Number.NaN;
    }
    walker.phase = Math.ceil(walker.phase) + 1e-4;
  }
}
