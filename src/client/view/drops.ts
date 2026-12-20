// SPDX-License-Identifier: Apache-2.0
// Weapons lying on the ground (and a body's grenades, charges and mines, each kind one
// small can or box in its own colour): each weapon drawn as the gun itself, the same stand-in shape the
// figures carry (animLab/labWeapons.ts), laid on its side in that weapon's colour, turning
// slowly and bobbing a little so it reads as something to pick up rather than part of the
// street. Guns are drawn larger than life (small guns more so), since a 20 cm pistol at
// true size is a speck from the tactical camera. A weapon shows under the same rule that
// lets the player tap it (see dropShown), so whatever is drawn can be picked up and nothing
// tappable is hidden.

import * as THREE from 'three';
import { WEAPONS } from '#theme/content/combat.ts';
import { DROP_LOOK, EXPLOSIVE_COLOURS } from '#theme/look/effects.ts';
import { type Drop, isKit, unitById } from '../../sim/index.ts';
import { labGun, type GunModel, type GunPart } from '../animLab/labWeapons.ts';
import { standY } from '../height.ts';
import { dropShown } from '../visibility.ts';
import { disposeMesh, emptyInstances, markInstancesChanged, mm, scratch, type ViewState } from './kit.ts';

/** Starting capacity per weapon kind; a kind's mesh is rebuilt twice as big when a fight drops more. */
const INITIAL_CAPACITY = 16;
/** How dropped guns turn, bob, rest and are enlarged: the theme's (look/effects.ts DROP_LOOK). */
const SPIN_SPEED = DROP_LOOK.spin;
const BOB_HEIGHT = DROP_LOOK.bob;
const BOB_SPEED = DROP_LOOK.bobSpeed;
const REST_HEIGHT = DROP_LOOK.rest;
const SHOWN_LENGTH = DROP_LOOK.length;
const MOST_ENLARGED = DROP_LOOK.enlarge;
/** Lying on its side: turned a quarter about the barrel so its side faces up. */
const ON_ITS_SIDE = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
const SPIN = new THREE.Quaternion();
/** Kit on the ground (grenades, charges, mines; KIT in loadout.ts) is keyed past every weapon. */
const KIT_KEY = 1000;
/** Each kind of kit's colour: the colours it has when thrown or set (the theme's EXPLOSIVE_COLOURS). */
const KIT_COLOURS = [EXPLOSIVE_COLOURS.frag, EXPLOSIVE_COLOURS.smoke, EXPLOSIVE_COLOURS.flashbang, EXPLOSIVE_COLOURS.sticky, EXPLOSIVE_COLOURS.chargeTimed, EXPLOSIVE_COLOURS.trip];

/** A kind of kit's shape on the ground, enlarged like a small gun: a grenade a can,
 *  a charge or a mine a flat box. */
function kitShape(kit: number): THREE.BufferGeometry {
  const shape = kit < 4 ? new THREE.CylinderGeometry(0.035, 0.035, 0.11, 10).rotateX(Math.PI / 2) : new THREE.BoxGeometry(0.16, 0.05, 0.11);
  return shape.scale(MOST_ENLARGED, MOST_ENLARGED, MOST_ENLARGED);
}

/** The mesh key of what lies there: its weapon, or KIT_KEY plus its kind of kit. */
function keyOf(drop: Drop): number {
  return isKit(drop) ? KIT_KEY + drop.kit! : drop.weapon;
}

/** One gun's parts, action and magazine as a single shape, centred on its middle and
 *  scaled as SHOWN_LENGTH says, in the gun's own space (+z along the barrel, +y up). */
export function gunShape(model: GunModel): THREE.BufferGeometry {
  const parts: GunPart[] = [...model.parts, model.action.part, { box: model.mag.size, at: model.mag.at }];
  const positions: number[] = [];
  const normals: number[] = [];
  for (const part of parts) {
    const piece = (part.box ? new THREE.BoxGeometry(...part.box) : new THREE.CylinderGeometry(part.tube![0], part.tube![0], part.tube![1], 8).rotateX(Math.PI / 2)).toNonIndexed();
    piece.translate(...part.at);
    positions.push(...(piece.getAttribute('position').array as Float32Array));
    normals.push(...(piece.getAttribute('normal').array as Float32Array));
    piece.dispose();
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  shape.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  shape.computeBoundingBox();
  const box = shape.boundingBox!;
  const middle = box.getCenter(new THREE.Vector3());
  shape.translate(-middle.x, -middle.y, -middle.z);
  const length = Math.max(0.01, box.max.z - box.min.z);
  const enlarge = Math.min(MOST_ENLARGED, Math.max(1, SHOWN_LENGTH / length));
  shape.scale(enlarge, enlarge, enlarge);
  return shape;
}

export class DroppedWeapons {
  /** One instanced mesh per weapon kind (index into WEAPONS), made when first needed. */
  private meshes = new Map<number, THREE.InstancedMesh>();
  private capacity = new Map<number, number>();
  private counts: number[] = [];
  private view: ViewState;

  constructor(view: ViewState) {
    this.view = view;
  }

  private makeMesh(kind: number, capacity: number): THREE.InstancedMesh {
    const weapon = WEAPONS[kind];
    // white material: each instance's colour is the weapon's own, shaded so the shape reads
    const shape = kind >= KIT_KEY ? kitShape(kind - KIT_KEY) : gunShape(labGun(weapon ? weapon.id : 'rifle').model);
    const mesh = emptyInstances(shape, new THREE.MeshLambertMaterial({ color: 0xffffff }), capacity);
    this.view.scene.add(mesh);
    this.meshes.set(kind, mesh);
    this.capacity.set(kind, capacity);
    return mesh;
  }

  /** The mesh for this kind with room for `needed` guns. */
  private meshFor(kind: number, needed: number): THREE.InstancedMesh {
    const mesh = this.meshes.get(kind);
    const room = this.capacity.get(kind) ?? 0;
    if (mesh && needed <= room) return mesh;
    disposeMesh(mesh ?? null);
    return this.makeMesh(kind, Math.max(INITIAL_CAPACITY, needed * 2));
  }

  /** How many weapons are drawn this frame (for tests). */
  get shownCount(): number {
    let count = 0;
    for (const mesh of this.meshes.values()) count += mesh.count;
    return count;
  }

  /** Draw every weapon on the ground that the player may know about. */
  sync(): void {
    const world = this.view.world;
    const seconds = performance.now() / 1000;
    const counts = this.counts;
    // size each kind's mesh for this frame first, since growing one starts it afresh
    counts.length = 0;
    for (const drop of world.drops) if (dropShown(world, this.view.fogMode, drop)) counts[keyOf(drop)] = (counts[keyOf(drop)] ?? 0) + 1;
    counts.forEach((needed, kind) => needed && this.meshFor(kind, needed));
    counts.length = 0;
    for (const drop of world.drops) {
      if (!dropShown(world, this.view.fogMode, drop)) continue;
      const kind = keyOf(drop);
      const at = counts[kind] ?? 0;
      const mesh = this.meshes.get(kind)!;
      // a weapon lies where its owner fell, so a body on a roof leaves its guns on the roof
      const owner = drop.from ? unitById(world, drop.from) : undefined;
      const floor = standY(world.map, owner ? owner.layer : 0, drop.x, drop.y);
      // the id offsets each gun's phase so a pile of guns doesn't turn in lockstep
      SPIN.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, seconds * SPIN_SPEED + drop.id);
      scratch.quat.copy(SPIN).multiply(ON_ITS_SIDE);
      scratch.pos.set(mm(drop.x), floor + REST_HEIGHT + BOB_HEIGHT * Math.sin(seconds * BOB_SPEED + drop.id), mm(drop.y));
      mesh.setMatrixAt(at, scratch.matrix.compose(scratch.pos, scratch.quat, scratch.scale.set(1, 1, 1)));
      mesh.setColorAt(at, scratch.color.set(kind >= KIT_KEY ? KIT_COLOURS[kind - KIT_KEY] : (WEAPONS[kind]?.color ?? 0xffffff)));
      counts[kind] = at + 1;
    }
    for (const [kind, mesh] of this.meshes) {
      mesh.count = counts[kind] ?? 0;
      markInstancesChanged(mesh);
    }
  }
}
