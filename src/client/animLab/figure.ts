// SPDX-License-Identifier: Apache-2.0
// A jointed stick figure for the animation lab: fixed bone lengths, a pose
// worked out each frame from where the pelvis, chest, head, hands and feet
// should be (the arms and legs by two-bone IK), drawn as grey segments with
// the joints marked.

import * as THREE from 'three';
import { type GunModel, type GunPart, labGun } from './labWeapons.ts';
import { solveTwoBone } from './ik.ts';
import { FittedBody, makeStandIn } from './skinnedBody.ts';
import { bodyLook, lookInForce } from './bodyLook.ts';

/** The middle of a long gun's butt plate, from the pistol grip in the gun's
 *  own frame: this far back along the barrel and this far up. The same for
 *  every long gun (the stock's length suits the shooter's arm, not the gun).
 *  Shared with the shooting station, which puts the butt against the shoulder. */
export const GUN_BUTT = { back: 0.36, up: 0.04 };

/** Bone lengths and widths in metres: a person about 1.8 m tall. */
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

/** One drawn section: its length (metres) and its diameter where it starts
 *  and where it ends (centimetres). Limbs start at the body end (hip,
 *  knee, shoulder, elbow, ankle), the torso at the pelvis, the neck at the
 *  chest. */
export interface Section {
  length: number;
  start: number;
  end: number;
}

/** A figure's proportions, for the lab's standing figure. The shoulders and
 *  hips are bars across the body: their length is the full width between the
 *  joints and their diameter is the same at both ends. */
export interface BodyShape {
  thigh: Section;
  shin: Section;
  foot: Section;
  torso: Section;
  neck: Section;
  upperArm: Section;
  forearm: Section;
  shoulders: { width: number; diameter: number };
  hips: { width: number; diameter: number };
  /** The head's width and height, centimetres. */
  head: { width: number; height: number };
}

/** The proportions every figure is drawn with: BODY's lengths and the
 *  segment thicknesses in Figure.place, so the standing figure starts out
 *  looking like the rest. */
export const SHAPE_DEFAULTS: BodyShape = {
  thigh: { length: 0.45, start: 12, end: 12 },
  shin: { length: 0.45, start: 10, end: 10 },
  foot: { length: 0.16, start: 7, end: 7 },
  torso: { length: 0.52, start: 18, end: 18 },
  neck: { length: 0.22, start: 8, end: 8 },
  upperArm: { length: 0.3, start: 9, end: 9 },
  forearm: { length: 0.28, start: 8, end: 8 },
  shoulders: { width: 0.38, diameter: 10 },
  hips: { width: 0.2, diameter: 12 },
  head: { width: 20, height: 24 },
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
  /** How far back the gun's action (slide, bolt or pump) is, 0 (closed) to 1
   *  (its full travel). A pump takes the support hand back with it. */
  actionBack?: number;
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

/** Every drawn point of a figure, in its own space: what a pose solves to,
 *  and what a limp body (view/ragdoll.ts) moves directly. The pelvis and
 *  chest are the middles of the hips and of the shoulders. */
export interface Skeleton {
  pelvis: THREE.Vector3;
  chest: THREE.Vector3;
  head: THREE.Vector3;
  hipL: THREE.Vector3;
  hipR: THREE.Vector3;
  kneeL: THREE.Vector3;
  kneeR: THREE.Vector3;
  ankleL: THREE.Vector3;
  ankleR: THREE.Vector3;
  toeL: THREE.Vector3;
  toeR: THREE.Vector3;
  heelL: THREE.Vector3;
  heelR: THREE.Vector3;
  shoulderL: THREE.Vector3;
  shoulderR: THREE.Vector3;
  elbowL: THREE.Vector3;
  elbowR: THREE.Vector3;
  wristL: THREE.Vector3;
  wristR: THREE.Vector3;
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
  /** The points the last pose or skeleton was drawn at. */
  lastSkeleton: Skeleton | undefined;
  private readonly gun = new THREE.Group();
  /** The gun's moving action, inside the gun. */
  private gunAction = new THREE.Mesh();
  private gunMag: THREE.Mesh;
  private handMag: THREE.Mesh;
  private model: GunModel = labGun('rifle').model;
  private readonly metal = new THREE.MeshStandardMaterial({ color: 0x303338, roughness: 0.5 });
  private readonly segmentGeo = new THREE.CylinderGeometry(1, 1, 1, 8);
  private readonly jointGeo = new THREE.SphereGeometry(1, 10, 8);
  /** The body's material, shared by limbs and head. */
  private readonly limb: THREE.MeshStandardMaterial;
  /** Set by setShape: each segment then has its own tapered cylinder, already
   *  as thick as it should be, and only its length is scaled. */
  private shaped = false;
  /** Spike: each segment's tapered cylinder from setShape, kept while the thin
   *  skeleton or a model is drawn instead. */
  private readonly shapedGeos: (THREE.BufferGeometry | undefined)[] = [];
  private readonly headScale = new THREE.Vector3(0.1, 0.12, 0.1);
  private jointsOn = true;
  /** Spike: the model drawn over the joints, for the stand-in and Your model looks. */
  private fitted: FittedBody | undefined;
  private lookVersion = 0;
  private lookNow = 'sticks';

  constructor(colour = 0xb8bcc4) {
    const limb = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.8 });
    this.limb = limb;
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
    this.group.add(this.gun);
    this.gunMag = new THREE.Mesh();
    this.handMag = new THREE.Mesh();
    this.setGun(this.model);
  }

  /** Colour the body (the game tints figures by side and state). */
  setColour(colour: number, emissive = 0): void {
    this.limb.color.setHex(colour);
    this.limb.emissive.setHex(emissive);
  }

  /** Draw this gun: its parts in the gun's own space (+z along the barrel,
   *  +y up, the origin at the right hand on the grip), its magazine, and the
   *  same magazine for the support hand to carry during a reload. */
  setGun(model: GunModel): void {
    this.model = model;
    for (const child of [...this.gun.children]) {
      this.gun.remove(child);
      (child as THREE.Mesh).geometry?.dispose();
    }
    this.group.remove(this.handMag);
    this.handMag.geometry?.dispose();
    const partMesh = (part: GunPart): THREE.Mesh => {
      const geometry = part.box ? new THREE.BoxGeometry(...part.box) : new THREE.CylinderGeometry(part.tube![0], part.tube![0], part.tube![1], 8).rotateX(Math.PI / 2);
      const mesh = new THREE.Mesh(geometry, this.metal);
      mesh.position.set(...part.at);
      mesh.castShadow = true;
      this.gun.add(mesh);
      return mesh;
    };
    for (const part of model.parts) partMesh(part);
    this.gunAction = partMesh(model.action.part);
    this.gunMag = new THREE.Mesh(new THREE.BoxGeometry(...model.mag.size), this.metal);
    this.gunMag.position.set(...model.mag.at);
    this.gunMag.castShadow = true;
    this.gun.add(this.gunMag);
    this.handMag = new THREE.Mesh(new THREE.BoxGeometry(...model.mag.size), this.metal);
    this.handMag.visible = false;
    this.group.add(this.handMag);
  }

  /** The tip of the barrel and the way the barrel points, in the figure's
   *  own space, as last posed; undefined while no gun is drawn. Shots leave
   *  from here, so the shot follows the gun as drawn, recoil and all. */
  muzzle(): { at: THREE.Vector3; along: THREE.Vector3 } | undefined {
    if (!this.gun.visible) return undefined;
    const at = new THREE.Vector3(...this.model.muzzle).applyQuaternion(this.gun.quaternion).add(this.gun.position);
    const along = new THREE.Vector3(0, 0, 1).applyQuaternion(this.gun.quaternion);
    return { at, along };
  }

  /** The ejection port, and the gun's right and up, in the figure's own
   *  space as last posed; undefined while no gun is drawn. Spent cases leave
   *  from here, out to the right. */
  ejectPort(): { at: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3; along: THREE.Vector3 } | undefined {
    if (!this.gun.visible) return undefined;
    const q = this.gun.quaternion;
    const at = new THREE.Vector3(...this.model.eject).applyQuaternion(q).add(this.gun.position);
    // the gun's +x is the shooter's left (see pose), so right is -x
    return { at, right: new THREE.Vector3(-1, 0, 0).applyQuaternion(q), up: new THREE.Vector3(0, 1, 0).applyQuaternion(q), along: new THREE.Vector3(0, 0, 1).applyQuaternion(q) };
  }

  /** Draw every segment from the shape's start and end diameters instead of
   *  the usual even thickness, and the head at the shape's size. Segments are
   *  in the order Figure.place lists them. */
  setShape(shape: BodyShape): void {
    const r = (cm: number): number => Math.max(0.001, cm / 200);
    const leg = [shape.thigh, shape.shin];
    const arm = [shape.upperArm, shape.forearm];
    const sole = { length: 0, start: shape.foot.start * 0.85, end: shape.foot.end * 0.85 };
    const bar = (b: { diameter: number }): Section => ({ length: 0, start: b.diameter, end: b.diameter });
    const sections: Section[] = [...leg, ...leg, shape.foot, shape.foot, sole, sole, shape.torso, shape.neck, bar(shape.shoulders), bar(shape.hips), ...arm, ...arm];
    sections.forEach((section, i) => {
      this.shapedGeos[i]?.dispose();
      // a three.js cylinder's top is +y, which place() turns toward the segment's end
      this.shapedGeos[i] = new THREE.CylinderGeometry(r(section.end), r(section.start), 1, 12);
    });
    this.headScale.set(shape.head.width / 200, shape.head.height / 200, shape.head.width / 200);
    this.shaped = true;
    this.lookVersion = 0; // put the new shape on at the next place()
  }

  /** Show or hide the orange joint markers. */
  showJoints(on: boolean): void {
    this.jointsOn = on;
    const model = this.lookNow === 'standin' || this.lookNow === 'custom';
    for (const mesh of this.joints) mesh.visible = on && !model;
  }

  /** Spike: draw this figure in the look now in force (bodyLook.ts): sticks
   *  (its shape where set), a thin skeleton, or a model fitted to the joints. */
  private applyLook(): void {
    const look = lookInForce();
    this.lookVersion = bodyLook.version;
    this.lookNow = look;
    const model = look === 'standin' || look === 'custom';
    if (this.fitted) {
      this.group.remove(this.fitted.root);
      this.fitted = undefined;
    }
    if (model) {
      try {
        this.fitted = new FittedBody(look === 'custom' && bodyLook.model ? bodyLook.model : makeStandIn(this.limb));
        this.group.add(this.fitted.root);
      } catch {
        this.fitted = undefined; // a model without the bones: keep the sticks
      }
    }
    const drawn = model && this.fitted ? 'model' : look;
    this.segments.forEach((mesh, i) => {
      mesh.visible = drawn !== 'model';
      mesh.geometry = drawn === 'sticks' && this.shapedGeos[i] ? this.shapedGeos[i]! : this.segmentGeo;
    });
    this.head.visible = drawn !== 'model';
    if (drawn === 'skeleton') this.head.scale.set(0.05, 0.06, 0.05);
    else this.head.scale.copy(this.headScale);
    this.showJoints(this.jointsOn);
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
      // a pump carries the support hand back with it
      const pumped = this.model.action.pump ? this.model.action.travel * (t.actionBack ?? 0) : 0;
      handL = t.handL.clone().lerp(grip.addScaledVector(along, this.model.foregrip - pumped), t.seated);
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
    this.place({
      pelvis: t.pelvis,
      chest: t.chest,
      head: t.head,
      hipL,
      hipR,
      kneeL,
      kneeR,
      ankleL: footEndL,
      ankleR: footEndR,
      toeL,
      toeR,
      heelL,
      heelR,
      shoulderL,
      shoulderR,
      elbowL,
      elbowR,
      wristL,
      wristR,
    });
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
      const action = this.model.action;
      this.gunAction.position.set(action.part.at[0], action.part.at[1], action.part.at[2] - action.travel * Math.min(1, Math.max(0, t.actionBack ?? 0)));
    } else this.gun.visible = false;
    this.handMag.visible = !!t.magInHand;
    if (t.magInHand) this.handMag.position.copy(wristL);
  }

  /** Draw these points as they are, with no gun in the hands (a limp body:
   *  the dropped gun is the game's to draw). */
  drawSkeleton(points: Skeleton): void {
    this.gun.visible = false;
    this.handMag.visible = false;
    this.place(points);
  }

  /** Place every segment, joint mark and the head at these points. */
  private place(p: Skeleton): void {
    const pairs: [THREE.Vector3, THREE.Vector3, number][] = [
      [p.hipL, p.kneeL, 0.06],
      [p.kneeL, p.ankleL, 0.05],
      [p.hipR, p.kneeR, 0.06],
      [p.kneeR, p.ankleR, 0.05],
      [p.ankleL, p.toeL, 0.035],
      [p.ankleR, p.toeR, 0.035],
      [p.heelL, p.toeL, 0.03],
      [p.heelR, p.toeR, 0.03],
      [p.pelvis, p.chest, 0.09],
      [p.chest, p.head, 0.04],
      [p.shoulderL, p.shoulderR, 0.05],
      [p.hipL, p.hipR, 0.06],
      [p.shoulderL, p.elbowL, 0.045],
      [p.elbowL, p.wristL, 0.04],
      [p.shoulderR, p.elbowR, 0.045],
      [p.elbowR, p.wristR, 0.04],
    ];
    if (this.lookVersion !== bodyLook.version) this.applyLook();
    // the thin skeleton's bones are 2.4 cm across; a shaped stick figure's
    // segments are already as thick as they should be
    const radius = (i: number): number => (this.lookNow === 'skeleton' ? 0.012 : this.lookNow === 'sticks' && this.shaped ? 0 : pairs[i][2]);
    for (let i = 0; i < pairs.length; i++) placeSegment(this.segments[i], pairs[i][0], pairs[i][1], radius(i));
    const marks = [p.hipL, p.hipR, p.kneeL, p.kneeR, p.ankleL, p.ankleR, p.shoulderL, p.shoulderR, p.elbowL, p.elbowR, p.wristL, p.wristR];
    for (let i = 0; i < marks.length; i++) this.joints[i].position.copy(marks[i]);
    this.head.position.copy(p.head);
    this.lastSkeleton = p;
    this.fitted?.fit(p);
  }
}

/** Stretch a unit cylinder from a to b, `radius` thick (0: keep the
 *  cylinder's own thickness, for a shaped figure). */
function placeSegment(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, radius: number): void {
  const along = new THREE.Vector3().subVectors(b, a);
  const length = Math.max(1e-4, along.length());
  mesh.position.copy(a).addScaledVector(along, 0.5);
  mesh.quaternion.setFromUnitVectors(UP, along.divideScalar(length));
  mesh.scale.set(radius || 1, length, radius || 1);
}
