// A jointed stick figure for the animation lab: fixed bone lengths, a pose
// worked out each frame from where the pelvis, chest, head, hands and feet
// should be (the arms and legs by two-bone IK), drawn as grey segments with
// the joints marked.

import * as THREE from 'three';
import { solveTwoBone } from './ik.ts';

/** Bone lengths and widths in metres: a person about 1.8 m tall. */
/** The middle of the rifle stock's butt plate, from the pistol grip in the
 *  gun's own frame: this far back along the barrel and this far up. Shared
 *  with the shooting station, which puts the butt against the shoulder. */
export const GUN_BUTT = { back: 0.36, up: 0.04 };

export const BODY = {
  thigh: 0.45,
  shin: 0.45,
  /** Ankle above the sole. */
  ankle: 0.08,
  /** Pelvis to the base of the neck. */
  spine: 0.52,
  /** Base of the neck to the middle of the head. */
  neck: 0.22,
  hipHalf: 0.1,
  shoulderHalf: 0.19,
  upperArm: 0.3,
  forearm: 0.28,
  /** Pelvis height standing straight. */
  stand: 0.96,
};

/** Where the solver should put each part this frame, in world space. Poles
 *  are the points knees and elbows bend toward; left out, knees bend forward
 *  and elbows back and out. */
export interface PoseTargets {
  pelvis: THREE.Vector3;
  chest: THREE.Vector3;
  head: THREE.Vector3;
  /** The way the hips face (unit vector on the ground). */
  facing: THREE.Vector3;
  footL: THREE.Vector3;
  footR: THREE.Vector3;
  /** Each foot's heel raised this many radians (negative: toe raised);
   *  left out, flat. */
  footPitchL?: number;
  footPitchR?: number;
  handL: THREE.Vector3;
  handR: THREE.Vector3;
  kneePoleL?: THREE.Vector3;
  kneePoleR?: THREE.Vector3;
  elbowPoleL?: THREE.Vector3;
  elbowPoleR?: THREE.Vector3;
  /** Where the gun points; left out, no gun is drawn. */
  aim?: THREE.Vector3;
  /** How firmly the stock is in the right shoulder, 0 to 1. At 1 the hands go
   *  where the gun puts them, the gun being placed from the shoulder as it is
   *  this frame, so the stock moves with the shoulder (a shot's push included)
   *  instead of the hands moving on their own and driving it into the body. */
  seated?: number;
  /** The gun's magazine is in it (false while reloading). */
  magIn?: boolean;
  /** A spare magazine in the left hand. */
  magInHand?: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);

/** A drawn foot, from the ankle: the toe 16 cm ahead and 6.4 cm down, the heel
 *  5 cm behind; the sole is 8 cm below the ankle. */
export const FOOT = { toe: 0.16, heel: 0.05, sole: 0.064 };

/** Where a point of the foot is, from the ankle, with the heel raised by
 *  `pitch` radians (negative: toe raised): rotated about the ankle's
 *  side-to-side axis. Returns [forward, up]. */
export function footPoint(forward: number, up: number, pitch: number): [number, number] {
  const c = Math.cos(pitch);
  const s = Math.sin(pitch);
  return [forward * c + up * s, -forward * s + up * c];
}

/** The pistol grip's place with the stock's butt against the front of the
 *  right shoulder (4 cm ahead of the joint, 3 cm in toward the chest, 2 cm
 *  down) and the gun pointing `along`. */
export function seatedGrip(shoulderR: THREE.Vector3, right: THREE.Vector3, along: THREE.Vector3): THREE.Vector3 {
  const ahead = new THREE.Vector3(along.x, 0, along.z).normalize();
  const butt = shoulderR.clone().addScaledVector(ahead, 0.04).addScaledVector(right, -0.03).addScaledVector(UP, -0.02);
  const side = new THREE.Vector3().crossVectors(UP, along).normalize();
  const gunUp = new THREE.Vector3().crossVectors(along, side);
  return butt.addScaledVector(gunUp, -GUN_BUTT.up).addScaledVector(along, GUN_BUTT.back);
}

/** How far ahead of the pistol grip the support hand holds the foregrip. */
/** The barrel's tip in the gun's own space (+z along the barrel, from the
 *  pistol grip): the 0.22 m barrel ends here. */
const MUZZLE_TIP = { forward: 0.56, up: 0.07 };

export const FOREGRIP = 0.2;

/** How one limb was solved in the last pose, for drawing the workings. */
export interface LimbSolve {
  root: THREE.Vector3;
  middle: THREE.Vector3;
  end: THREE.Vector3;
  /** Where the hand or ankle was asked to go. */
  target: THREE.Vector3;
  /** The point the knee or elbow was steered toward. */
  pole: THREE.Vector3;
  /** Angle inside the knee or elbow, degrees: 180 straight. */
  interior: number;
  /** Furthest the joint may fold, degrees (180 - interior at the limit). */
  limit: number;
}

/** One drawn figure. */
export class Figure {
  readonly group = new THREE.Group();
  private readonly segments: THREE.Mesh[] = [];
  private readonly joints: THREE.Mesh[] = [];
  private readonly head: THREE.Mesh;
  /** The four limbs as the last pose solved them: left leg, right leg, left
   *  arm, right arm. */
  readonly solved: LimbSolve[] = [];
  private readonly gun: THREE.Group;
  private readonly gunMag: THREE.Mesh;
  private readonly handMag: THREE.Mesh;
  private readonly segmentGeo = new THREE.CylinderGeometry(1, 1, 1, 8);
  private readonly jointGeo = new THREE.SphereGeometry(1, 10, 8);

  constructor(colour = 0xb8bcc4) {
    const limb = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.8 });
    const joint = new THREE.MeshStandardMaterial({ color: 0xe0a040, roughness: 0.6 });
    // thighs, shins, feet (top and sole), spine, neck, shoulders, hips, upper arms, forearms
    for (let i = 0; i < 16; i++) {
      const mesh = new THREE.Mesh(this.segmentGeo, limb);
      mesh.castShadow = true;
      this.segments.push(mesh);
      this.group.add(mesh);
    }
    for (let i = 0; i < 12; i++) {
      const mesh = new THREE.Mesh(this.jointGeo, joint);
      mesh.scale.setScalar(0.035);
      this.joints.push(mesh);
      this.group.add(mesh);
    }
    this.head = new THREE.Mesh(this.jointGeo, limb);
    this.head.scale.set(0.1, 0.12, 0.1);
    this.head.castShadow = true;
    this.group.add(this.head);
    const metal = new THREE.MeshStandardMaterial({ color: 0x303338, roughness: 0.5 });
    // A rifle in its own space: +z along the barrel, +y up, the origin at the
    // right hand on the pistol grip. The receiver sits above the hand, the
    // stock runs back to the shoulder, the magazine hangs just ahead of the
    // grip and the barrel reaches past the support hand on the foregrip.
    this.gun = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.45), metal);
    body.position.set(0, 0.06, 0.12);
    this.gun.add(body);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.09, 0.26), metal);
    // centred half its 0.26 m length forward of the butt
    stock.position.set(0, GUN_BUTT.up, -GUN_BUTT.back + 0.13);
    this.gun.add(stock);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.09, 0.04), metal);
    grip.position.set(0, 0.01, 0);
    this.gun.add(grip);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 8), metal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, MUZZLE_TIP.up, MUZZLE_TIP.forward - 0.11);
    this.gun.add(barrel);
    this.gunMag = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.16, 0.05), metal);
    this.gunMag.position.set(0, -0.04, 0.12);
    this.gun.add(this.gunMag);
    this.group.add(this.gun);
    this.handMag = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.16, 0.05), metal);
    this.group.add(this.handMag);
  }

  /** The tip of the barrel and the way the barrel points, in the figure's
   *  own space, as last posed; undefined while no gun is drawn. Shots leave
   *  from here, so the shot follows the gun as drawn, recoil and all. */
  muzzle(): { at: THREE.Vector3; along: THREE.Vector3 } | undefined {
    if (!this.gun.visible) return undefined;
    const at = new THREE.Vector3(0, MUZZLE_TIP.up, MUZZLE_TIP.forward).applyQuaternion(this.gun.quaternion).add(this.gun.position);
    const along = new THREE.Vector3(0, 0, 1).applyQuaternion(this.gun.quaternion);
    return { at, along };
  }

  /** Show or hide the orange joint markers. */
  showJoints(on: boolean): void {
    for (const mesh of this.joints) mesh.visible = on;
  }

  /** Solve the limbs for these targets and place every part. */
  pose(t: PoseTargets, kneeLimit: number, elbowLimit: number): void {
    const right = new THREE.Vector3().crossVectors(t.facing, UP).normalize();
    const hipL = t.pelvis.clone().addScaledVector(right, -BODY.hipHalf);
    const hipR = t.pelvis.clone().addScaledVector(right, BODY.hipHalf);
    const shoulderL = t.chest.clone().addScaledVector(right, -BODY.shoulderHalf);
    const shoulderR = t.chest.clone().addScaledVector(right, BODY.shoulderHalf);
    const ankleL = t.footL.clone().add(new THREE.Vector3(0, BODY.ankle, 0));
    const ankleR = t.footR.clone().add(new THREE.Vector3(0, BODY.ankle, 0));
    const kneePole = (hip: THREE.Vector3): THREE.Vector3 => hip.clone().addScaledVector(t.facing, 1).add(new THREE.Vector3(0, -0.3, 0));
    const elbowPole = (shoulder: THREE.Vector3, side: number): THREE.Vector3 =>
      shoulder.clone().addScaledVector(t.facing, -0.6).addScaledVector(right, 0.4 * side).add(new THREE.Vector3(0, -0.5, 0));
    const poleKL = t.kneePoleL ?? kneePole(hipL);
    const poleKR = t.kneePoleR ?? kneePole(hipR);
    const [kneeL, footEndL] = solveTwoBone(hipL, ankleL, poleKL, BODY.thigh, BODY.shin, kneeLimit);
    const [kneeR, footEndR] = solveTwoBone(hipR, ankleR, poleKR, BODY.thigh, BODY.shin, kneeLimit);
    let handL = t.handL;
    let handR = t.handR;
    if (t.aim && t.seated) {
      const along = t.aim.clone().normalize();
      const grip = seatedGrip(shoulderR, right, along);
      handR = t.handR.clone().lerp(grip, t.seated);
      handL = t.handL.clone().lerp(grip.addScaledVector(along, FOREGRIP), t.seated);
    }
    const poleEL = t.elbowPoleL ?? elbowPole(shoulderL, -1);
    const poleER = t.elbowPoleR ?? elbowPole(shoulderR, 1);
    const [elbowL, wristL] = solveTwoBone(shoulderL, handL, poleEL, BODY.upperArm, BODY.forearm, elbowLimit);
    const [elbowR, wristR] = solveTwoBone(shoulderR, handR, poleER, BODY.upperArm, BODY.forearm, elbowLimit);
    const limb = (root: THREE.Vector3, middle: THREE.Vector3, end: THREE.Vector3, target: THREE.Vector3, pole: THREE.Vector3, limit: number): LimbSolve => ({
      root,
      middle,
      end,
      target: target.clone(),
      pole,
      interior: (root.clone().sub(middle).angleTo(end.clone().sub(middle)) * 180) / Math.PI,
      limit,
    });
    this.solved.length = 0;
    this.solved.push(
      limb(hipL, kneeL, footEndL, ankleL, poleKL, kneeLimit),
      limb(hipR, kneeR, footEndR, ankleR, poleKR, kneeLimit),
      limb(shoulderL, elbowL, wristL, handL, poleEL, elbowLimit),
      limb(shoulderR, elbowR, wristR, handR, poleER, elbowLimit),
    );
    // the foot from the ankle: top of the foot down to the toes, and the sole
    // from heel to toes, tipped by the foot's pitch
    const footAt = (ankle: THREE.Vector3, forward: number, up: number, pitch: number): THREE.Vector3 => {
      const [f, u] = footPoint(forward, up, pitch);
      return ankle.clone().addScaledVector(t.facing, f).addScaledVector(UP, u);
    };
    const toeL = footAt(footEndL, FOOT.toe, -FOOT.sole, t.footPitchL ?? 0);
    const toeR = footAt(footEndR, FOOT.toe, -FOOT.sole, t.footPitchR ?? 0);
    const heelL = footAt(footEndL, -FOOT.heel, -FOOT.sole, t.footPitchL ?? 0);
    const heelR = footAt(footEndR, -FOOT.heel, -FOOT.sole, t.footPitchR ?? 0);
    const pairs: [THREE.Vector3, THREE.Vector3, number][] = [
      [hipL, kneeL, 0.06],
      [kneeL, footEndL, 0.05],
      [hipR, kneeR, 0.06],
      [kneeR, footEndR, 0.05],
      [footEndL, toeL, 0.035],
      [footEndR, toeR, 0.035],
      [heelL, toeL, 0.03],
      [heelR, toeR, 0.03],
      [t.pelvis, t.chest, 0.09],
      [t.chest, t.head, 0.04],
      [shoulderL, shoulderR, 0.05],
      [hipL, hipR, 0.06],
      [shoulderL, elbowL, 0.045],
      [elbowL, wristL, 0.04],
      [shoulderR, elbowR, 0.045],
      [elbowR, wristR, 0.04],
    ];
    for (let i = 0; i < pairs.length; i++) placeSegment(this.segments[i], ...pairs[i]);
    const marks = [hipL, hipR, kneeL, kneeR, footEndL, footEndR, shoulderL, shoulderR, elbowL, elbowR, wristL, wristR];
    for (let i = 0; i < marks.length; i++) this.joints[i].position.copy(marks[i]);
    this.head.position.copy(t.head);
    if (t.aim) {
      this.gun.visible = true;
      // Orient from the aim and world up directly. (Object3D.lookAt takes a
      // world-space point, and this figure sits inside its station's group,
      // so lookAt turned the gun toward the scene's centre instead.)
      const along = t.aim.clone().normalize();
      const side = new THREE.Vector3().crossVectors(UP, along).normalize();
      const up = new THREE.Vector3().crossVectors(along, side);
      this.gun.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, up, along));
      this.gun.position.copy(wristR);
      this.gunMag.visible = t.magIn !== false;
    } else this.gun.visible = false;
    this.handMag.visible = !!t.magInHand;
    if (t.magInHand) this.handMag.position.copy(wristL);
  }
}

/** Stretch a unit cylinder from a to b, `radius` thick. */
function placeSegment(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, radius: number): void {
  const along = new THREE.Vector3().subVectors(b, a);
  const length = Math.max(1e-4, along.length());
  mesh.position.copy(a).addScaledVector(along, 0.5);
  mesh.quaternion.setFromUnitVectors(UP, along.divideScalar(length));
  mesh.scale.set(radius, length, radius);
}
