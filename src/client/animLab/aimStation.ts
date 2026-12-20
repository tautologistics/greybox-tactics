// SPDX-License-Identifier: Apache-2.0
// The aim station: a runner going round a loop with a rifle aimed at a post
// beyond one end of it, so the aim swings from straight ahead (running at the
// post), round the side (the bends), to straight behind (running away). It
// turns its hips and slows exactly as a figure in play does (aimTwist.ts and
// the sim's aimPaceAt): free running while the chest can twist to the gun, a
// sidestep past that, and a backpedal facing the post with it behind. The
// twist limit and the backpedal angle and speed are the game's own (AIM),
// changed here or in Tuning. Chris (2026-12-20) asked whether the torso twist
// shows in the lab, and said yes to a station for it.

import * as THREE from 'three';
import { AIM } from '#theme/content/combat.ts';
import { aimPaceAt } from '../../sim/movement.ts';
import { ONE } from '../../sim/math.ts';
import { TICK_HZ } from '../../sim/unit.ts';
import { clampChest, hipTurn } from './aimTwist.ts';
import { BODY, type PoseTargets, seatedGrip } from './figure.ts';
import type { GaitTune } from './gait.ts';
import { labGun } from './labWeapons.ts';
import { type LabTune, LoopStation, Track, torso } from './stations.ts';

const UP = new THREE.Vector3(0, 1, 0);
/** The loop: straights this long (m), bends this radius. */
const STRAIGHT = 6;
const RADIUS = 2.4;
/** The post, this far (m) beyond the loop's -x end, on its middle line. */
const POST_BEYOND = 3;
/** How the long gun is turned off the body (left shoulder forward), as in play. */
const BLADE = Math.PI / 6;
/** How fast (m/s each second) the runner's speed eases to the pace its aim allows. */
const EASE = 6;

export class AimStation extends LoopStation {
  /** The hips' turn off the way it runs (rad). */
  private hipOff = 0;
  /** Its speed now (m/s), easing to what its aim allows. */
  private speedNow = 0;
  private readonly post: THREE.Vector3;
  private gunSet = false;

  constructor(origin: THREE.Vector3) {
    super('Aim while moving', origin, new Track(STRAIGHT, RADIUS), 'run');
    this.post = new THREE.Vector3(-STRAIGHT / 2 - RADIUS - POST_BEYOND, 0, 0);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.8, 0.5), new THREE.MeshStandardMaterial({ color: 0x8a4a3a, roughness: 0.9 }));
    post.position.set(this.post.x, 0.9, this.post.z);
    this.group.add(post);
  }

  /** The hips' turn off the way it runs, degrees (for the readout and tests). */
  get hipTurnDegrees(): number {
    return (this.hipOff * 180) / Math.PI;
  }

  override note(): string {
    const off = Math.abs(this.hipTurnDegrees);
    const how = off < 5 ? 'running' : off < 150 ? 'sidestepping' : 'backpedalling';
    return `${how}, ${this.speedNow.toFixed(1)} m/s`;
  }

  protected override targets(dt: number, labTune: LabTune): PoseTargets {
    if (!this.gunSet) {
      this.figure.setGun(labGun('rifle').model);
      this.gunSet = true;
    }
    const tune = labTune.run;
    const here = this.track.at(this.distance);
    const travel = here.heading.clone();
    const toPost = this.post.clone().sub(here.pos).setY(0).normalize();
    // the pace the game allows with the gun aimed this far off the way it goes
    const pace = aimPaceAt(Math.round(travel.dot(toPost) * ONE));
    const want = Math.min(tune.speed, Number.isFinite(pace) ? (pace * TICK_HZ) / 1000 : Infinity);
    this.speedNow += Math.max(-EASE * dt, Math.min(EASE * dt, want - this.speedNow));
    const gait: GaitTune = { ...tune, speed: this.speedNow, stride: tune.stride * Math.min(1, Math.max(0.5, this.speedNow / tune.speed)) };
    this.distance += this.speedNow * dt;
    const { pos, heading: way } = this.track.at(this.distance);
    pos.y = 0;
    this.root.set(pos.x, 0, pos.z);
    const aimFlat = this.post.clone().sub(pos).setY(0).normalize();
    // the chest wants to face the post, the rifle bladed off it; past the twist the hips come round
    const chestWant = aimFlat.clone().applyAxisAngle(UP, -BLADE);
    this.hipOff = hipTurn(way, chestWant, this.hipOff, dt, true);
    const heading = this.hipOff === 0 ? way.clone() : way.clone().applyAxisAngle(UP, this.hipOff);
    const pelvis = this.walker.update(dt, pos, heading, gait, this.ground, 0, undefined, 0, undefined, way);
    const body = clampChest(heading, chestWant.clone());
    const right = new THREE.Vector3().crossVectors(body, UP).normalize();
    const [chest, head] = torso(pelvis, body, right, 0.04 * labTune.shoot.lean + 0.02 * this.speedNow, 0);
    // the rifle at the shoulder, level at the post's chest height
    const shoulderR = chest.clone().addScaledVector(right, BODY.shoulderHalf);
    const aim = new THREE.Vector3(this.post.x - shoulderR.x, 1.3 - shoulderR.y, this.post.z - shoulderR.z).normalize();
    const grip = seatedGrip(shoulderR, right, aim);
    const support = grip.clone().addScaledVector(aim, labGun('rifle').model.foregrip);
    return {
      pelvis,
      chest,
      head,
      facing: heading,
      chestFacing: body,
      footL: this.walker.feet[0].at.clone(),
      footR: this.walker.feet[1].at.clone(),
      footPitchL: this.walker.feet[0].pitch,
      footPitchR: this.walker.feet[1].pitch,
      handR: grip,
      handL: support,
      aim,
      seated: 1,
      magIn: true,
      elbowPoleR: chest.clone().addScaledVector(right, 0.7).add(new THREE.Vector3(0, -0.6, 0)),
      elbowPoleL: chest.clone().addScaledVector(right, -0.4).add(new THREE.Vector3(0, -0.8, 0)),
    };
  }
}

/** The lab's sliders for it, in the game's own units: the twist limit and backpedal angle in degrees,
 *  the backpedal speed in m/s (AIM.backpedal is mm a tick). */
export const AIM_SLIDERS = {
  twistFree: { get: () => AIM.twistFree, set: (v: number) => (AIM.twistFree = Math.round(v)) },
  twistBack: { get: () => AIM.twistBack, set: (v: number) => (AIM.twistBack = Math.round(v)) },
  backpedal: { get: () => (AIM.backpedal * TICK_HZ) / 1000, set: (v: number) => (AIM.backpedal = Math.round((v * 1000) / TICK_HZ)) },
};
