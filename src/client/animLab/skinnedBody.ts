// SPDX-License-Identifier: Apache-2.0
// Spike (2026-12-16): drawing a figure as a rigged, skinned model instead of
// sticks. The figure's solved joint points (figure.ts Skeleton) stay the
// truth; each frame every driven bone of the model is turned so it points
// from its joint to the next, and the hips are moved onto the pelvis. Only
// rotations change, so a model whose limbs are longer or shorter than the
// figure's reaches a little past or short of the solved points.
//
// Why: Chris, 2026-12-16: "change all of the shapes back to very skinny and
// narrow so that they're just a skeleton, and then being able to have more of
// a realistic or visually appealing model put on top of that skeleton."

import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Skeleton } from './figure.ts';

/** How the figures are drawn: the lab's sticks (its Body shape where set),
 *  a thin skeleton, the built-in stand-in model, or a model the player loaded. */
export type BodyLook = 'sticks' | 'skeleton' | 'standin' | 'custom';

/** The bones the fit drives, by the names Mixamo and most auto-riggers use
 *  (a "mixamorig:" style prefix is ignored). The first name found wins. */
const BONE_NAMES = {
  hips: ['hips', 'pelvis'],
  spine: ['spine'],
  spine1: ['spine1', 'chest'],
  spine2: ['spine2', 'upperchest'],
  neck: ['neck'],
  head: ['head'],
  upLegL: ['leftupleg', 'leftthigh', 'thigh_l', 'upperleg_l'],
  legL: ['leftleg', 'leftshin', 'calf_l', 'lowerleg_l'],
  footL: ['leftfoot', 'foot_l'],
  toeL: ['lefttoebase', 'lefttoe', 'ball_l', 'toes_l'],
  upLegR: ['rightupleg', 'rightthigh', 'thigh_r', 'upperleg_r'],
  legR: ['rightleg', 'rightshin', 'calf_r', 'lowerleg_r'],
  footR: ['rightfoot', 'foot_r'],
  toeR: ['righttoebase', 'righttoe', 'ball_r', 'toes_r'],
  armL: ['leftarm', 'leftupperarm', 'upperarm_l'],
  foreArmL: ['leftforearm', 'leftlowerarm', 'lowerarm_l'],
  handL: ['lefthand', 'hand_l'],
  armR: ['rightarm', 'rightupperarm', 'upperarm_r'],
  foreArmR: ['rightforearm', 'rightlowerarm', 'lowerarm_r'],
  handR: ['righthand', 'hand_r'],
} as const;
type Role = keyof typeof BONE_NAMES;

/** Bones a model must have for the fit to work. */
const NEEDED: Role[] = ['hips', 'spine', 'head', 'upLegL', 'legL', 'footL', 'upLegR', 'legR', 'footR', 'armL', 'foreArmL', 'handL', 'armR', 'foreArmR', 'handR'];

/** Hip joint to ankle along the figure's leg (figure.ts BODY.thigh + shin):
 *  the model is scaled so its legs are this long. */
const LEG_LENGTH = 0.9;

const UP = new THREE.Vector3(0, 1, 0);

function bareName(name: string): string {
  const cut = name.lastIndexOf(':');
  return (cut >= 0 ? name.slice(cut + 1) : name).replace(/^mixamorig_?/i, '').toLowerCase();
}

/** The model's bones by role; the roles it lacks are missing. */
export function findBones(root: THREE.Object3D): { bones: Partial<Record<Role, THREE.Object3D>>; missing: Role[] } {
  // bones first, then any other node of that name (some exports keep the
  // joints as plain nodes)
  const byName = new Map<string, THREE.Object3D>();
  for (const bonesOnly of [true, false]) {
    root.traverse((node) => {
      if (bonesOnly !== !!(node as THREE.Bone).isBone) return;
      const key = bareName(node.name);
      if (key && !byName.has(key)) byName.set(key, node);
    });
  }
  const bones: Partial<Record<Role, THREE.Object3D>> = {};
  for (const role of Object.keys(BONE_NAMES) as Role[]) {
    for (const name of BONE_NAMES[role]) {
      const bone = byName.get(name);
      if (bone) {
        bones[role] = bone;
        break;
      }
    }
  }
  return { bones, missing: NEEDED.filter((role) => !bones[role]) };
}

/** A rotation that carries the frame (dir, ref) onto (dir2, ref2): each ref
 *  is first made square to its dir. */
function alignFrames(dir: THREE.Vector3, ref: THREE.Vector3, dir2: THREE.Vector3, ref2: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  const basis = (d: THREE.Vector3, r: THREE.Vector3): THREE.Matrix4 => {
    const x = d.clone().normalize();
    let y = r.clone().addScaledVector(x, -r.dot(x));
    if (y.lengthSq() < 1e-10) {
      // ref along dir: any square direction will do
      const any = Math.abs(x.y) < 0.9 ? UP.clone() : new THREE.Vector3(1, 0, 0);
      y = any.addScaledVector(x, -any.dot(x));
    }
    y.normalize();
    const z = new THREE.Vector3().crossVectors(x, y);
    return new THREE.Matrix4().makeBasis(x, y, z);
  };
  const from = basis(dir, ref);
  const to = basis(dir2, ref2);
  return out.setFromRotationMatrix(to.multiply(from.transpose()));
}

/** Where a limb's middle joint bends to, away from the line between its ends;
 *  the fallback when the limb is nearly straight. */
function bendOf(root: THREE.Vector3, middle: THREE.Vector3, end: THREE.Vector3, fallback: THREE.Vector3): THREE.Vector3 {
  const line = end.clone().sub(root);
  const len = line.length();
  if (len < 1e-6) return fallback.clone();
  line.divideScalar(len);
  const off = middle.clone().sub(root);
  off.addScaledVector(line, -off.dot(line));
  return off.lengthSq() < 1e-6 ? fallback.clone() : off.normalize();
}

interface RestBone {
  bone: THREE.Object3D;
  /** World rotation at rest, in the model's own space. */
  q: THREE.Quaternion;
  pos: THREE.Vector3;
}

/** Height of the figure's own skeleton, floor to the top of the head
 *  (makeStandIn's bones), to set a model's height against. */
export const FIGURE_HEIGHT = 1.8;

/** The figure's hip joints above the floor when it stands (BODY.stand, and
 *  the stand-in's own), where a model's hips are put. */
const FIGURE_HIP_HEIGHT = 0.96;

/** How a model is fitted to the figure: scaled whole to the figure's height,
 *  then its thigh and shin bones lengthened (or shortened) to the figure's
 *  0.45 m each, so its knees and ankles land on the figure's. */
export interface ModelSize {
  /** Floor to the top of the head as the file has it, in its own metres. */
  ownHeight: number;
  /** Model metres per figure metre: the whole model's scale. */
  scale: number;
  /** What the thigh and shin bones are multiplied by, after scaling. */
  thighStretch: number;
  shinStretch: number;
  /** Floor to the top of the head as drawn standing, stretched legs and all. */
  drawnHeight: number;
  /** The model's own thigh as a share of its leg (the figure's is half). */
  thighShare: number;
}

/** A model's size and fit, measured on a copy at its own scale and turn. */
export function measureModel(model: THREE.Object3D): ModelSize {
  const copy = cloneSkinned(model);
  copy.position.set(0, 0, 0);
  copy.quaternion.identity();
  copy.scale.set(1, 1, 1);
  copy.updateMatrixWorld(true);
  return measureInPlace(copy);
}

/** measureModel on a model already at its own scale and turn. */
function measureInPlace(model: THREE.Object3D): ModelSize {
  const { bones } = findBones(model);
  const at = (role: Role): THREE.Vector3 => bones[role]!.getWorldPosition(new THREE.Vector3());
  const thigh = at('upLegL').distanceTo(at('legL'));
  const shin = at('legL').distanceTo(at('footL'));
  const up = at('head').clone().sub(at('hips')).normalize();
  // along the model's own up, whichever axis that is in the file: the floor
  // under its soles, and the top of its head (the head-top bone where it has
  // one, as the figure's 1.80 m is, so hair doesn't count)
  const box = new THREE.Box3().setFromObject(model, true);
  const corners = [box.min.x, box.max.x].flatMap((x) => [box.min.y, box.max.y].flatMap((y) => [box.min.z, box.max.z].map((z) => new THREE.Vector3(x, y, z).dot(up))));
  const floor = Math.min(...corners);
  let headTop: THREE.Object3D | undefined;
  model.traverse((node) => {
    if (!headTop && /HeadTop_End$/i.test(node.name)) headTop = node;
  });
  const top = headTop ? headTop.getWorldPosition(new THREE.Vector3()).dot(up) : Math.max(...corners);
  const ownHeight = top - floor;
  const scale = FIGURE_HEIGHT / Math.max(1e-6, ownHeight);
  const hipJoints = at('upLegL').add(at('upLegR')).multiplyScalar(0.5).dot(up);
  const half = LEG_LENGTH / 2;
  return {
    ownHeight,
    scale,
    thighStretch: half / Math.max(1e-6, thigh * scale),
    shinStretch: half / Math.max(1e-6, shin * scale),
    drawnHeight: FIGURE_HIP_HEIGHT + (top - hipJoints) * scale,
    thighShare: thigh / Math.max(1e-6, thigh + shin),
  };
}

/** One figure's copy of a model, fitted to its joints each frame. */
export class FittedBody {
  readonly root = new THREE.Group();
  private readonly rest = new Map<Role, RestBone>();
  private readonly restRight: THREE.Vector3;
  private readonly restForward: THREE.Vector3;
  private readonly restUp: THREE.Vector3;
  /** Hips bone from the middle of the two hip joints, at rest. */
  private readonly hipsOffset: THREE.Vector3;
  /** Model metres per figure metre: the scale the model is drawn at, set by
   *  its height (its legs are then stretched to the figure's). */
  readonly scale: number;
  private readonly order: Role[];

  constructor(template: THREE.Object3D) {
    const model = cloneSkinned(template);
    model.position.set(0, 0, 0);
    model.quaternion.identity();
    model.scale.set(1, 1, 1);
    model.updateMatrixWorld(true);
    const { bones, missing } = findBones(model);
    if (missing.length) throw new Error(`model lacks bones: ${missing.join(', ')}`);
    const size = measureInPlace(model);
    this.scale = size.scale;
    // lengthen each thigh and shin to the figure's 0.45 m: moving the knee
    // and ankle bones along their segments stretches the mesh between them
    const half = LEG_LENGTH / 2 / this.scale;
    for (const [hip, knee, ankle] of [
      ['upLegL', 'legL', 'footL'],
      ['upLegR', 'legR', 'footR'],
    ] as const) {
      for (const [from, to] of [
        [hip, knee],
        [knee, ankle],
      ] as const) {
        const a = bones[from]!.getWorldPosition(new THREE.Vector3());
        const b = bones[to]!.getWorldPosition(new THREE.Vector3());
        bones[to]!.position.multiplyScalar(half / Math.max(1e-6, a.distanceTo(b)));
        model.updateMatrixWorld(true);
      }
    }
    for (const role of Object.keys(bones) as Role[]) {
      const bone = bones[role]!;
      this.rest.set(role, { bone, q: bone.getWorldQuaternion(new THREE.Quaternion()), pos: bone.getWorldPosition(new THREE.Vector3()) });
    }
    const at = (role: Role): THREE.Vector3 => this.rest.get(role)!.pos;
    this.restRight = at('upLegR').clone().sub(at('upLegL')).normalize();
    this.restUp = at('head').clone().sub(at('hips')).normalize();
    // facing = up x right (figure.ts: right = facing x up)
    this.restForward = new THREE.Vector3().crossVectors(this.restUp, this.restRight).normalize();
    this.hipsOffset = at('hips').clone().sub(at('upLegL').clone().add(at('upLegR')).multiplyScalar(0.5));
    // parents before children
    const depth = (node: THREE.Object3D): number => (node.parent ? depth(node.parent) + 1 : 0);
    this.order = [...this.rest.keys()].sort((a, b) => depth(this.rest.get(a)!.bone) - depth(this.rest.get(b)!.bone));
    model.traverse((node) => {
      node.frustumCulled = false; // a skinned mesh's bounds don't follow its bones
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) mesh.castShadow = true;
    });
    this.root.scale.setScalar(this.scale);
    this.root.add(model);
  }

  /** Turn every driven bone to these points (in the figure's own space, the
   *  space root sits in). */
  fit(p: Skeleton): void {
    const right = p.hipR.clone().sub(p.hipL).normalize();
    const forward = new THREE.Vector3().crossVectors(UP, right).normalize();
    const shoulderRight = p.shoulderR.clone().sub(p.shoulderL).normalize();
    const kneeBendL = bendOf(p.hipL, p.kneeL, p.ankleL, forward);
    const kneeBendR = bendOf(p.hipR, p.kneeR, p.ankleR, forward);
    const back = forward.clone().negate();
    const elbowBendL = bendOf(p.shoulderL, p.elbowL, p.wristL, back);
    const elbowBendR = bendOf(p.shoulderR, p.elbowR, p.wristR, back);
    const spineUp = p.chest.clone().sub(p.pelvis);
    const neckUp = p.head.clone().sub(p.chest);
    const restAt = (role: Role): THREE.Vector3 => this.rest.get(role)!.pos;
    const restDir = (from: Role, to: Role): THREE.Vector3 => restAt(to).clone().sub(restAt(from));
    // each bone's turn from rest, in the figure's space: a dir it points
    // along and a ref that fixes its roll, at rest and now
    const delta = new Map<Role, THREE.Quaternion>();
    const set = (role: Role, dir: THREE.Vector3, ref: THREE.Vector3, dir2: THREE.Vector3, ref2: THREE.Vector3): void => {
      delta.set(role, alignFrames(dir, ref, dir2, ref2, new THREE.Quaternion()));
    };
    const top = this.rest.has('neck') ? 'neck' : 'head';
    set('hips', restDir('hips', top), this.restRight, spineUp, right);
    // the spine bones turn from the hips' line to the shoulders' line in steps
    const spines = (['spine', 'spine1', 'spine2'] as Role[]).filter((role) => this.rest.has(role));
    spines.forEach((role, i) => {
      const share = (i + 1) / spines.length;
      set(role, restDir('hips', top), this.restRight, spineUp, right.clone().lerp(shoulderRight, share));
    });
    if (this.rest.has('neck')) set('neck', restDir('neck', 'head'), this.restRight, neckUp, shoulderRight);
    set('head', this.restUp, this.restRight, neckUp, shoulderRight);
    for (const [s, hip, knee, ankle, toe, heel, bend] of [
      ['L', p.hipL, p.kneeL, p.ankleL, p.toeL, p.heelL, kneeBendL],
      ['R', p.hipR, p.kneeR, p.ankleR, p.toeR, p.heelR, kneeBendR],
    ] as const) {
      const up = `upLeg${s}` as Role;
      const low = `leg${s}` as Role;
      const foot = `foot${s}` as Role;
      set(up, restDir(up, low), this.restForward, knee.clone().sub(hip), bend);
      set(low, restDir(low, foot), this.restForward, ankle.clone().sub(knee), bend);
      const toeRole = `toe${s}` as Role;
      // the model's foot bone runs from the ankle down and forward to the
      // ball of the foot, as the figure's ankle-to-toe line does
      if (this.rest.has(toeRole)) set(foot, restDir(foot, toeRole), this.restRight, toe.clone().sub(ankle), right);
      else set(foot, this.restForward, this.restRight, toe.clone().sub(heel), right);
    }
    for (const [s, shoulder, elbow, wrist, bend] of [
      ['L', p.shoulderL, p.elbowL, p.wristL, elbowBendL],
      ['R', p.shoulderR, p.elbowR, p.wristR, elbowBendR],
    ] as const) {
      const arm = `arm${s}` as Role;
      const fore = `foreArm${s}` as Role;
      const hand = `hand${s}` as Role;
      set(arm, restDir(arm, fore), this.restForward.clone().negate(), elbow.clone().sub(shoulder), bend);
      set(fore, restDir(fore, hand), this.restForward.clone().negate(), wrist.clone().sub(elbow), bend);
      // the skeleton has no wrist twist: the hand carries on from the forearm
      delta.set(hand, delta.get(fore)!.clone());
    }
    if (this.rest.has('toeL')) delta.set('toeL', delta.get('footL')!.clone());
    if (this.rest.has('toeR')) delta.set('toeR', delta.get('footR')!.clone());

    // apply, parents first; rest rotations are in the model's space, which
    // the root only scales, so figure-space turns apply to them directly
    this.root.updateWorldMatrix(true, false);
    const rootQ = this.root.getWorldQuaternion(new THREE.Quaternion());
    const parentQ = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    for (const role of this.order) {
      const d = delta.get(role);
      const rb = this.rest.get(role)!;
      const bone = rb.bone;
      bone.parent!.updateWorldMatrix(false, false);
      bone.parent!.matrixWorld.decompose(pos, parentQ, scl);
      if (d) {
        const world = rootQ.clone().multiply(d).multiply(rb.q);
        bone.quaternion.copy(parentQ.clone().invert().multiply(world));
      }
      if (role === 'hips') {
        // the hip joints' middle onto the pelvis
        const offset = this.hipsOffset.clone().applyQuaternion(delta.get('hips')!).multiplyScalar(this.scale);
        const world = this.root.parent ? this.root.parent.localToWorld(p.pelvis.clone().add(offset)) : p.pelvis.clone().add(offset);
        bone.position.copy(bone.parent!.worldToLocal(world));
      }
      bone.updateWorldMatrix(false, false);
    }
  }

  /** Where a driven bone's joint is now, in the figure's own space (tests). */
  jointAt(role: Role): THREE.Vector3 {
    const world = this.rest.get(role)!.bone.getWorldPosition(new THREE.Vector3());
    return this.root.parent ? this.root.parent.worldToLocal(world) : world;
  }
}

/** The built-in stand-in: a plain mannequin rigged with Mixamo's bone names
 *  in a T-pose, the figure's own proportions, each part skinned to one bone.
 *  It shows the bones follow, and is the rig a drawn model should match. */
export function makeStandIn(material: THREE.Material): THREE.Object3D {
  const bone = (name: string, x: number, y: number, z: number, parent?: THREE.Bone): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = `mixamorig:${name}`;
    b.position.set(x, y, z);
    parent?.add(b);
    return b;
  };
  // facing +z, the figure's left on +x (right = facing x up = -x)
  const hips = bone('Hips', 0, 0.98, 0);
  const spine = bone('Spine', 0, 0.1, 0, hips);
  const spine1 = bone('Spine1', 0, 0.14, 0, spine);
  const spine2 = bone('Spine2', 0, 0.14, 0, spine1);
  const neck = bone('Neck', 0, 0.12, 0, spine2);
  const head = bone('Head', 0, 0.1, 0, neck);
  bone('HeadTop_End', 0, 0.22, 0, head);
  const side = (s: 'Left' | 'Right', x: number): void => {
    const shoulder = bone(`${s}Shoulder`, 0.05 * x, 0.12, 0, spine2);
    const arm = bone(`${s}Arm`, 0.14 * x, 0, 0, shoulder);
    const fore = bone(`${s}ForeArm`, 0.3 * x, 0, 0, arm);
    const hand = bone(`${s}Hand`, 0.28 * x, 0, 0, fore);
    bone(`${s}HandMiddle4`, 0.12 * x, 0, 0, hand);
    const up = bone(`${s}UpLeg`, 0.1 * x, -0.02, 0, hips);
    const leg = bone(`${s}Leg`, 0, -0.45, 0, up);
    const foot = bone(`${s}Foot`, 0, -0.45, 0, leg);
    const toe = bone(`${s}ToeBase`, 0, -0.05, 0.12, foot);
    bone(`${s}Toe_End`, 0, 0, 0.06, toe);
  };
  side('Left', 1);
  side('Right', -1);
  hips.updateMatrixWorld(true);
  const all: THREE.Bone[] = [];
  hips.traverse((node) => all.push(node as THREE.Bone));
  const index = (name: string): number => all.findIndex((b) => b.name === `mixamorig:${name}`);
  const parts: THREE.BufferGeometry[] = [];
  const worldOf = (name: string): THREE.Vector3 => all[index(name)].getWorldPosition(new THREE.Vector3());
  // a tapered tube from a to b (world, T-pose), skinned wholly to one bone
  const tube = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, boneName: string, sx = 1, sz = 1): void => {
    const length = a.distanceTo(b);
    const geo = new THREE.CapsuleGeometry(1, 1, 4, 10);
    // reshape the unit capsule: radius r0 at a, r1 at b
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i); // -1.5 .. 1.5
      const t = Math.min(1, Math.max(0, (y + 1.5) / 3));
      const r = r0 + (r1 - r0) * t;
      pos.setXYZ(i, pos.getX(i) * r * sx, (t - 0.5) * length, pos.getZ(i) * r * sz);
    }
    geo.computeVertexNormals();
    const along = b.clone().sub(a).normalize();
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, along));
    geo.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    const skinIndex = new Uint16Array(pos.count * 4);
    const skinWeight = new Float32Array(pos.count * 4);
    const bi = index(boneName);
    for (let i = 0; i < pos.count; i++) {
      skinIndex[i * 4] = bi;
      skinWeight[i * 4] = 1;
    }
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
    if (geo.index) parts.push(geo.toNonIndexed());
    else parts.push(geo);
  };
  for (const s of ['Left', 'Right'] as const) {
    tube(worldOf(`${s}UpLeg`), worldOf(`${s}Leg`), 0.075, 0.055, `${s}UpLeg`);
    tube(worldOf(`${s}Leg`), worldOf(`${s}Foot`), 0.055, 0.04, `${s}Leg`);
    tube(worldOf(`${s}Foot`).add(new THREE.Vector3(0, -0.04, -0.05)), worldOf(`${s}Toe_End`).add(new THREE.Vector3(0, -0.01, 0)), 0.04, 0.035, `${s}Foot`, 1.1, 0.8);
    tube(worldOf(`${s}Arm`), worldOf(`${s}ForeArm`), 0.05, 0.04, `${s}Arm`);
    tube(worldOf(`${s}ForeArm`), worldOf(`${s}Hand`), 0.04, 0.032, `${s}ForeArm`);
    tube(worldOf(`${s}Hand`), worldOf(`${s}HandMiddle4`), 0.035, 0.03, `${s}Hand`, 1, 0.5);
    tube(worldOf(`${s}Shoulder`), worldOf(`${s}Arm`), 0.06, 0.055, `${s}Shoulder`);
  }
  tube(worldOf('Hips').add(new THREE.Vector3(0, -0.06, 0)), worldOf('Spine1'), 0.13, 0.12, 'Hips', 1, 0.7);
  tube(worldOf('Spine1'), worldOf('Neck'), 0.12, 0.15, 'Spine2', 1, 0.6);
  tube(worldOf('Neck'), worldOf('Head'), 0.05, 0.05, 'Neck');
  tube(worldOf('Head').add(new THREE.Vector3(0, 0.02, 0)), worldOf('HeadTop_End'), 0.09, 0.08, 'Head', 0.95, 1.05);
  const geometry = mergeGeometries(parts)!;
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.name = 'StandIn';
  const root = new THREE.Group();
  root.name = 'StandInModel';
  root.add(hips);
  root.add(mesh);
  mesh.bind(new THREE.Skeleton(all));
  return root;
}
