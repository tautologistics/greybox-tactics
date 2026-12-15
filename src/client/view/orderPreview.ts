// Feedback while the player gives orders: where each agent of a move will stand (tinted
// when beside cover), the arrow showing which way they will face, a ring that pops where
// the player tapped, and rings for the location orders (fire on an area, guard, patrol) of the
// agents selected.

import * as THREE from 'three';
import { DUTY_FIRE, DUTY_GUARD, unitById } from '../../sim/index.ts';
import { roofTop } from '../height.ts';
import { ACCENT, groundRing, mm, type ViewState } from './kit.ts';

/** A planned move: the formation's centre and facing, and each agent's spot (all in mm). */
export interface MovePreview {
  cx: number;
  cy: number;
  fx: number;
  fy: number;
  slots: [number, number][];
}

/** A location order ring: [order kind, x mm, y mm, radius mm]. */
export type DutyRing = [number, number, number, number];

/** The ring kind of a timed charge's timer being dragged out (pointerInput.ts, TIMER_RING). */
const TIMER_RING = 9;

/** Ring colour per location order: hold fire on an area orange, guard cyan, patrol yellow;
 *  a timed charge's timer red, as its light. */
function dutyColour(kind: number): number {
  return kind === TIMER_RING ? 0xff3b30 : kind === DUTY_FIRE ? 0xff6a3d : kind === DUTY_GUARD ? 0x4dd2ff : 0xffd84d;
}

/** Seconds the tap ring takes to grow and fade away. */
const TAP_RING_LIFE = 0.5;

export class OrderPreview {
  private slots = new THREE.Group();
  private slotPool: THREE.Mesh[] = [];
  private arrow: THREE.Mesh;
  private tapRing: THREE.Mesh;
  private tapAge = 0;
  private duties = new THREE.Group();
  private dutyPool: THREE.Mesh[] = [];

  private view: ViewState;

  constructor(view: ViewState) {
    this.view = view;
    const shape = new THREE.Shape();
    shape.moveTo(-0.5, 0);
    shape.lineTo(0.5, 0);
    shape.lineTo(0.5, 2.2);
    shape.lineTo(1.2, 2.2);
    shape.lineTo(0, 3.6);
    shape.lineTo(-1.2, 2.2);
    shape.lineTo(-0.5, 2.2);
    shape.closePath();
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(Math.PI / 2); // the shape points along +y; on the ground that is +z
    this.arrow = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.6, depthTest: false, side: THREE.DoubleSide }));
    this.arrow.renderOrder = 11;
    this.arrow.visible = false;
    this.tapRing = groundRing(0.2, 0.55, ACCENT);
    this.tapRing.visible = false;
    view.scene.add(this.slots, this.arrow, this.tapRing, this.duties);
  }

  /** Show where each agent of a planned move will stand, and the facing arrow if asked; null hides it. */
  show(preview: MovePreview | null, showArrow: boolean): void {
    if (!preview) {
      this.slots.visible = false;
      this.arrow.visible = false;
      return;
    }
    const map = this.view.world.map;
    this.slots.visible = true;
    while (this.slotPool.length < preview.slots.length) {
      const ring = groundRing(0.3, 0.5, ACCENT, 0.75);
      this.slotPool.push(ring);
      this.slots.add(ring);
    }
    this.slotPool.forEach((ring, i) => {
      ring.visible = i < preview.slots.length;
      if (!ring.visible) return;
      const [sx, sy] = preview.slots[i];
      ring.position.set(mm(sx), roofTop(map, mm(sx), mm(sy)) + 0.03, mm(sy));
      // amber beside low cover, pale beside a wall, so the player sees which spots are covered
      const cover = this.coverBeside(Math.floor(sx / 1000), Math.floor(sy / 1000));
      (ring.material as THREE.MeshBasicMaterial).color.setHex(cover === 2 ? 0xbfe8ff : cover === 1 ? 0xffb020 : ACCENT);
    });
    this.arrow.visible = showArrow;
    if (showArrow) {
      this.arrow.position.set(mm(preview.cx), roofTop(map, mm(preview.cx), mm(preview.cy)) + 0.04, mm(preview.cy));
      this.arrow.rotation.y = Math.atan2(preview.fx, preview.fy);
    }
  }

  /** Best cover a neighbouring tile offers: 0 none, 1 low obstacle, 2 wall. */
  private coverBeside(tx: number, ty: number): number {
    const map = this.view.world.map;
    let best = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = tx + dx;
      const y = ty + dy;
      if (x < 0 || y < 0 || x >= map.w || y >= map.h) continue;
      const tile = y * map.w + x;
      if (!map.blocked[tile]) continue;
      best = Math.max(best, map.low && map.low[tile] ? 1 : 2);
    }
    return best;
  }

  /** A ring that pops where the player tapped (x, z in metres). */
  popTapRing(x: number, z: number): void {
    this.tapRing.position.set(x, roofTop(this.view.world.map, x, z) + 0.03, z);
    this.tapRing.visible = true;
    this.tapAge = 0;
  }

  /** Rings for the selected agents' location orders, and one being dragged out (preview), all in mm. */
  showDuties(selected: Set<number>, preview: DutyRing | null): void {
    const world = this.view.world;
    const rings: DutyRing[] = preview ? [preview] : [];
    const drawn = new Set<string>();
    for (const id of selected) {
      const unit = unitById(world, id);
      if (!unit || unit.hp <= 0 || !unit.duty) continue;
      // a guard group stands round one spot: ring its radius once, from its first post
      const key = `${unit.duty}:${unit.duty === DUTY_GUARD ? '' : `${unit.dutyX},${unit.dutyY}`}:${unit.dutyR}`;
      if (drawn.has(key)) continue;
      drawn.add(key);
      rings.push([unit.duty, unit.dutyX, unit.dutyY, unit.dutyR]);
    }
    while (this.dutyPool.length < rings.length) {
      const ring = groundRing(0.95, 1, 0xffffff, 0.55);
      this.dutyPool.push(ring);
      this.duties.add(ring);
    }
    this.dutyPool.forEach((ring, i) => {
      ring.visible = i < rings.length;
      if (!ring.visible) return;
      const [kind, x, y, radiusMm] = rings[i];
      const radius = radiusMm / 1000;
      ring.scale.set(radius, 1, radius);
      ring.position.set(x / 1000, 0.05, y / 1000);
      (ring.material as THREE.MeshBasicMaterial).color.setHex(dutyColour(kind));
    });
  }

  /** Every frame: grow and fade the tap ring. */
  animate(dt: number): void {
    if (!this.tapRing.visible) return;
    this.tapAge += dt;
    const size = 1 + this.tapAge * 3;
    this.tapRing.scale.set(size, 1, size);
    (this.tapRing.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - this.tapAge * 2);
    if (this.tapAge > TAP_RING_LIFE) this.tapRing.visible = false;
  }
}
