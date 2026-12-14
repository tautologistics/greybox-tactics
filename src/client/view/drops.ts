// Weapons lying on the ground: a small flat box per weapon in that weapon's colour,
// turning slowly and bobbing a little so it reads as something to pick up rather than
// part of the street. A weapon shows under the same rule that lets the player tap it
// (see dropShown), so whatever is drawn can be picked up and nothing tappable is hidden.

import * as THREE from 'three';
import { WEAPONS } from '../../content/combat.ts';
import { unitById } from '../../sim/index.ts';
import { standY } from '../height.ts';
import { dropShown } from '../visibility.ts';
import { UNIT_SCALE, disposeMesh, emptyInstances, markInstancesChanged, mm, scratch, type ViewState } from './kit.ts';

/** Starting capacity; the mesh is rebuilt twice as big when a fight drops more. */
const INITIAL_CAPACITY = 32;
/** Radians a second the boxes turn, and how far (m) and how fast (per second) they bob. */
const SPIN_SPEED = 1.2;
const BOB_HEIGHT = 0.05;
const BOB_SPEED = 3;
/** Height (m) of a box's centre above the floor it lies on. */
const REST_HEIGHT = 0.12;

export class DroppedWeapons {
  private mesh: THREE.InstancedMesh;
  private capacity = INITIAL_CAPACITY;
  private view: ViewState;

  constructor(view: ViewState) {
    this.view = view;
    this.mesh = this.makeMesh(this.capacity);
  }

  private makeMesh(capacity: number): THREE.InstancedMesh {
    // white material: each instance's colour is the weapon's own
    const mesh = emptyInstances(new THREE.BoxGeometry(0.7, 0.14, 0.24), new THREE.MeshBasicMaterial({ color: 0xffffff }), capacity);
    this.view.scene.add(mesh);
    return mesh;
  }

  /** How many weapons are drawn this frame (for tests). */
  get shownCount(): number {
    return this.mesh.count;
  }

  /** Draw every weapon on the ground that the player may know about. */
  sync(): void {
    const world = this.view.world;
    if (world.drops.length > this.capacity) {
      disposeMesh(this.mesh);
      this.capacity = world.drops.length * 2;
      this.mesh = this.makeMesh(this.capacity);
    }
    const seconds = performance.now() / 1000;
    let count = 0;
    for (const drop of world.drops) {
      if (!dropShown(world, this.view.fogMode, drop)) continue;
      // a weapon lies where its owner fell, so a body on a roof leaves its guns on the roof
      const owner = drop.from ? unitById(world, drop.from) : undefined;
      const floor = owner && owner.layer ? standY(world.map, owner.layer, drop.x, drop.y) : 0;
      // the id offsets each box's phase so a pile of guns doesn't turn in lockstep
      scratch.quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, seconds * SPIN_SPEED + drop.id);
      scratch.pos.set(mm(drop.x), floor + REST_HEIGHT + BOB_HEIGHT * Math.sin(seconds * BOB_SPEED + drop.id), mm(drop.y));
      scratch.matrix.compose(scratch.pos, scratch.quat, UNIT_SCALE);
      this.mesh.setMatrixAt(count, scratch.matrix);
      this.mesh.setColorAt(count, scratch.color.set(WEAPONS[drop.weapon]?.color ?? 0xffffff));
      count++;
    }
    this.mesh.count = count;
    markInstancesChanged(this.mesh);
  }
}
