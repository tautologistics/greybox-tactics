// SPDX-License-Identifier: Apache-2.0
// The lab's standing figure, built from the Body shape settings: each
// section's length and its diameter at each end, so proportions can be
// tried out on their own. It stands at ease, breathing, beside a ruler
// marked every 10 cm. Every figure in the lab and every agent, gang member
// and cop in play is drawn with these thicknesses and head; only this figure
// takes the lengths too, the others keeping BODY's, which their poses are
// solved with.

import * as THREE from 'three';
import { BODY, type BodyShape, FOOT, type PoseTargets, SHAPE_DEFAULTS, type Skeleton } from './figure.ts';
import { type LabTune, Station } from './stations.ts';

const UP = new THREE.Vector3(0, 1, 0);
/** Seconds per breath. */
const BREATH = 4;
/** How far the chest rises with a breath, metres. */
const BREATH_RISE = 0.006;
/** The arms hang this far out from straight down, radians. */
const ARM_OUT = 0.12;
/** The elbows bend this far forward, radians. */
const ELBOW_BEND = 0.2;

/** A standing figure, facing along +x, for these proportions. `breath`
 *  (0 to 1 through a breath) lifts the chest a little. */
export function standingSkeleton(shape: BodyShape, breath: number): Skeleton {
  const facing = new THREE.Vector3(1, 0, 0);
  const right = new THREE.Vector3().crossVectors(facing, UP).normalize();
  const rise = BREATH_RISE * (0.5 - 0.5 * Math.cos(2 * Math.PI * breath));
  const footScale = shape.foot.length / FOOT.toe;
  const leg = (side: number): Pick<Skeleton, 'hipL' | 'kneeL' | 'ankleL' | 'toeL' | 'heelL'> => {
    const ankle = new THREE.Vector3(0, BODY.ankle, 0).addScaledVector(right, (side * shape.hips.width) / 2);
    const knee = ankle.clone().addScaledVector(UP, shape.shin.length);
    const hip = knee.clone().addScaledVector(UP, shape.thigh.length);
    const toe = ankle.clone().addScaledVector(facing, shape.foot.length).addScaledVector(UP, -FOOT.sole);
    const heel = ankle.clone().addScaledVector(facing, -FOOT.heel * footScale).addScaledVector(UP, -FOOT.sole);
    return { hipL: hip, kneeL: knee, ankleL: ankle, toeL: toe, heelL: heel };
  };
  const left = leg(-1);
  const rightLeg = leg(1);
  const pelvis = left.hipL.clone().lerp(rightLeg.hipL, 0.5);
  const chest = pelvis.clone().addScaledVector(UP, shape.torso.length + rise);
  const head = chest.clone().addScaledVector(UP, shape.neck.length);
  const arm = (side: number): [THREE.Vector3, THREE.Vector3, THREE.Vector3] => {
    const shoulder = chest.clone().addScaledVector(right, (side * shape.shoulders.width) / 2);
    const down = UP.clone().negate().applyAxisAngle(facing, -side * ARM_OUT);
    const elbow = shoulder.clone().addScaledVector(down, shape.upperArm.length);
    const fore = down.clone().applyAxisAngle(right, ELBOW_BEND);
    const wrist = elbow.clone().addScaledVector(fore, shape.forearm.length);
    return [shoulder, elbow, wrist];
  };
  const [shoulderL, elbowL, wristL] = arm(-1);
  const [shoulderR, elbowR, wristR] = arm(1);
  return {
    pelvis,
    chest,
    head,
    hipL: left.hipL,
    hipR: rightLeg.hipL,
    kneeL: left.kneeL,
    kneeR: rightLeg.kneeL,
    ankleL: left.ankleL,
    ankleR: rightLeg.ankleL,
    toeL: left.toeL,
    toeR: rightLeg.toeL,
    heelL: left.heelL,
    heelR: rightLeg.heelL,
    shoulderL,
    shoulderR,
    elbowL,
    elbowR,
    wristL,
    wristR,
  };
}

/** A post 2 m tall with a mark every 10 cm and a longer one every 50 cm. */
function ruler(): THREE.LineSegments {
  const points: THREE.Vector3[] = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 2, 0)];
  for (let cm = 10; cm <= 200; cm += 10) {
    const half = cm % 50 === 0 ? 0.08 : 0.04;
    points.push(new THREE.Vector3(-half, cm / 100, 0), new THREE.Vector3(half, cm / 100, 0));
  }
  return new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: 0x6a6e78 }));
}

/** Stands still in the shape the Body shape settings give. */
export class ShapeStation extends Station {
  private time = 0;
  /** The shape the figure was last built for, to rebuild it when it changes. */
  private built = '';

  constructor(origin: THREE.Vector3) {
    super('Body shape', origin);
    const post = ruler();
    post.position.set(0, 0, -0.6);
    this.group.add(post);
  }

  /** Not used (update draws the skeleton itself): the default shape's pose. */
  protected targets(): PoseTargets {
    const s = standingSkeleton(SHAPE_DEFAULTS, 0);
    return { pelvis: s.pelvis, chest: s.chest, head: s.head, facing: new THREE.Vector3(1, 0, 0), footL: s.ankleL, footR: s.ankleR, handL: s.wristL, handR: s.wristR };
  }

  override update(dt: number, tune: LabTune): void {
    this.time += dt;
    const key = JSON.stringify(tune.shape);
    if (key !== this.built) {
      this.built = key;
      this.figure.setShape(tune.shape);
    }
    this.figure.showJoints(tune.showJoints);
    this.workings.show(false);
    this.figure.drawSkeleton(standingSkeleton(tune.shape, (this.time / BREATH) % 1));
  }
}
