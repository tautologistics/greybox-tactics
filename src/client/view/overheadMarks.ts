// SPDX-License-Identifier: Apache-2.0
// The small screen-facing marks drawn over a fighter's head: health bar, ammo or reload strip
// under it, a cover mark and a suspicion mark to its left, and a pinned-down mark (white while dazed)
// to its right.
// All of them are instances of two meshes (a dark backing and a coloured fill), so hundreds
// of units cost two draw calls. Each frame starts at index 0 and every mark returns the next
// free index; whatever is past the last index isn't drawn.

import * as THREE from 'three';
import { AWARE, SUPPRESS, WEAPONS } from '#theme/content/combat.ts';
import type { Unit } from '../../sim/index.ts';
import { FIGURE_HEIGHT, emptyInstances, markInstancesChanged, scratch, type ViewState } from './kit.ts';

const BAR_WIDTH = 0.9;
const BAR_HEIGHT = 0.11;
/** Height of the health bar over the feet of the unit it belongs to. */
const BAR_LIFT = FIGURE_HEIGHT + 0.55;
const BACKING = 0x111111;
/** Room for marks per fighter: a bar, a cover mark, an ammo strip and a side mark. */
const MARKS_PER_FIGHTER = 4;
/** Police arrive after the world is built, so leave room for them. */
const SPARE_MARKS = 64;

/** Suppression at which the pinned-down mark shows. */
export const PINNED_SHOWS_AT = 25;

export class OverheadMarks {
  private backing!: THREE.InstancedMesh;
  private fill!: THREE.InstancedMesh;
  private capacity = 0;
  private next = 0;
  /** Where the current unit stands: its marks float above this point. */
  private x = 0;
  private y = 0;
  private z = 0;

  private view: ViewState;

  constructor(view: ViewState) {
    this.view = view;
  }

  /** Make sure there is room for this many fighters' marks. */
  reserve(fighters: number): void {
    if (this.backing && fighters * MARKS_PER_FIGHTER <= this.capacity) return;
    for (const mesh of [this.backing, this.fill]) {
      if (!mesh) continue;
      this.view.scene.remove(mesh);
      mesh.dispose();
    }
    this.capacity = fighters * MARKS_PER_FIGHTER + SPARE_MARKS;
    const plane = new THREE.PlaneGeometry(1, 1);
    const make = (opacity: number, order: number): THREE.InstancedMesh => {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity, depthTest: false, depthWrite: false });
      const mesh = emptyInstances(plane, mat, this.capacity);
      mesh.renderOrder = order;
      this.view.scene.add(mesh);
      return mesh;
    };
    this.backing = make(0.55, 12);
    this.fill = make(0.95, 13);
  }

  begin(): void {
    this.next = 0;
  }

  end(): void {
    this.backing.count = this.fill.count = this.next;
    markInstancesChanged(this.backing);
    markInstancesChanged(this.fill);
  }

  /** The unit whose marks come next, standing at (x, y, z) metres. */
  over(x: number, y: number, z: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }

  /** Put one small mark beside the bar, `side` metres to its right on screen (negative: left). */
  private place(index: number, side: number, width: number, height: number, fillColour: number, backingW: number, backingH: number, backingColour = BACKING): void {
    const right = this.view.cameraRight;
    const quat = this.view.cameraQuat;
    scratch.pos.set(this.x + right.x * side, this.y + BAR_LIFT + right.y * side, this.z + right.z * side);
    this.fill.setMatrixAt(index, scratch.matrix.compose(scratch.pos, quat, scratch.scale.set(width, height, 1)));
    this.fill.setColorAt(index, scratch.color.setHex(fillColour));
    this.backing.setMatrixAt(index, scratch.matrix.compose(scratch.pos, quat, scratch.scale.set(backingW, backingH, 1)));
    this.backing.setColorAt(index, scratch.color.setHex(backingColour));
  }

  /** Health bar, left-aligned and turning from green to red; a cover mark left of it (amber half, pale full). */
  health(fraction: number, selected: boolean, cover: number): void {
    if (this.next + 2 > this.capacity) return;
    const fillWidth = Math.max(0.001, BAR_WIDTH * fraction);
    // the backing stays centred; the fill shrinks towards the left end
    const right = this.view.cameraRight;
    const quat = this.view.cameraQuat;
    const y = this.y + BAR_LIFT;
    this.backing.setMatrixAt(this.next, scratch.matrix.compose(scratch.pos.set(this.x, y, this.z), quat, scratch.scale.set(BAR_WIDTH + 0.06, BAR_HEIGHT + 0.06, 1)));
    this.backing.setColorAt(this.next, scratch.color.setHex(selected ? 0x0a3d5c : BACKING));
    const shift = -(BAR_WIDTH - fillWidth) / 2;
    scratch.pos.set(this.x + right.x * shift, y + right.y * shift, this.z + right.z * shift);
    this.fill.setMatrixAt(this.next, scratch.matrix.compose(scratch.pos, quat, scratch.scale.set(fillWidth, BAR_HEIGHT, 1)));
    this.fill.setColorAt(this.next, scratch.color.setHSL(0.33 * fraction, 0.85, 0.5));
    this.next++;
    if (!cover) return;
    const full = cover === 2;
    this.place(this.next++, -(BAR_WIDTH / 2 + 0.16), 0.18, full ? 0.26 : 0.16, full ? 0xbfe8ff : 0xffb020, 0.24, full ? 0.32 : 0.22);
  }

  /** Thin strip under the health bar: rounds left in the magazine, or reload progress in amber. */
  ammo(unit: Unit): void {
    if (this.next + 1 > this.capacity) return;
    let fraction: number;
    let colour: number;
    if (unit.reloading) {
      fraction = 1 - unit.cooldown / WEAPONS[unit.reloading - 1].reload;
      colour = 0xffb020;
    } else {
      fraction = unit.ammo[unit.weapon] / WEAPONS[unit.weapon].mag;
      colour = fraction > 0.25 ? 0x7fd0ff : 0xff6040;
    }
    const fillWidth = Math.max(0.001, BAR_WIDTH * fraction);
    const right = this.view.cameraRight;
    const quat = this.view.cameraQuat;
    const y = this.y + BAR_LIFT - 0.12;
    const shift = -(BAR_WIDTH - fillWidth) / 2;
    scratch.pos.set(this.x + right.x * shift, y + right.y * shift, this.z + right.z * shift);
    this.fill.setMatrixAt(this.next, scratch.matrix.compose(scratch.pos, quat, scratch.scale.set(fillWidth, 0.05, 1)));
    this.fill.setColorAt(this.next, scratch.color.setHex(colour));
    this.backing.setMatrixAt(this.next, scratch.matrix.compose(scratch.pos.set(this.x, y, this.z), quat, scratch.scale.set(BAR_WIDTH + 0.04, 0.09, 1)));
    this.backing.setColorAt(this.next, scratch.color.setHex(BACKING));
    this.next++;
  }

  /** Suspicion tick left of the bar: grows as the gang's awareness fills, orange once it would know the agents on sight. */
  suspicion(meter: number): void {
    if (this.next + 1 > this.capacity) return;
    const grow = 0.3 * Math.min(1, meter / AWARE.max);
    this.place(this.next++, -(BAR_WIDTH / 2 + 0.16), 0.14, 0.1 + grow, meter >= AWARE.know ? 0xff8a2a : 0xffc040, 0.2, 0.16 + grow);
  }

  /** Pinned-down tick right of the bar: a violet mark that grows with suppression, or a
   *  full-size white one while dazed by a flashbang. */
  pinned(suppression: number, dazed = false): void {
    if (this.next + 1 > this.capacity) return;
    const fraction = dazed ? 1 : suppression / SUPPRESS.max;
    const grow = 0.26 * fraction;
    this.place(this.next++, BAR_WIDTH / 2 + 0.16, 0.14, 0.1 + grow, dazed ? 0xffffff : fraction > 0.7 ? 0xe080ff : 0xa070d0, 0.2, 0.16 + grow);
  }
}
