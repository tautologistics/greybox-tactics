// SPDX-License-Identifier: Apache-2.0
// Aiming a grenade or sticky bomb (chapter 7, Orders, Throw line): a faint dashed
// line from the agent who will throw it to a ring under the pointer, the ring
// stopping on that line at the furthest that kind can be thrown (chapter 3,
// Grenades and smoke, step 2) when the pointer goes past it.
// Chris (2026-12-16): "a line from the actor that's going to throw, and through
// the cursor ... a semi-transparent dashed line ... why not just show a ring under
// the cursor that stops when you can't go any further for a throw."

import * as THREE from 'three';
import { AGENT, type World } from '../../sim/index.ts';
import { standY } from '../height.ts';
import { canThrow, throwRange } from '../../sim/grenades.ts';
import { mm, type ViewState } from './kit.ts';

/** Colours by armed kind (1 frag, 2 smoke, 3 flashbang, 4 sticky bomb):
 *  lighter tints of the grenades' own body colours, so they read on the street. */
const AIM_COLOURS = [0, 0xa8c87a, 0xc8ced6, 0x9cc4f4, 0xf0e070];
/** The ring under the pointer, m: inner and outer radius. */
const AIM_RING = [0.45, 0.65];
/** How strongly the line shows, and its dashes and gaps, m. */
const LINE_OPACITY = 0.5;
const DASH = 0.6;
const GAP = 0.4;
/** How strongly the ring shows: within reach, and held at the limit. */
const RING_OPACITY = 0.8;
const RING_HELD_OPACITY = 0.95;
/** Height above the floor the line and ring are drawn at, m. */
const LIFT = 0.06;

/** Where a throw of the armed kind (1 to 4) at (x, y) mm would go: the selected agent
 *  who would throw it (the nearest able to, as the throw order picks), the spot
 *  brought within that kind's range along the line from it, and whether it was.
 *  Null for any other kind or with nobody able to throw it. */
export function throwAim(world: World, selected: Set<number>, armed: number, x: number, y: number): { index: number; x: number; y: number; held: boolean } | null {
  if (armed < 1 || armed > 4) return null;
  const kind = armed - 1;
  let index = -1;
  let best = Infinity;
  world.units.forEach((unit, i) => {
    if (!selected.has(unit.id) || unit.kind !== AGENT || !canThrow(unit, kind)) return;
    const d = Math.hypot(unit.x - x, unit.y - y);
    if (d < best) {
      best = d;
      index = i;
    }
  });
  if (index < 0) return null;
  const unit = world.units[index];
  const range = throwRange(kind);
  if (best <= range) return { index, x, y, held: false };
  return { index, x: unit.x + ((x - unit.x) * range) / best, y: unit.y + ((y - unit.y) * range) / best, held: true };
}

export class ThrowAim {
  private ring: THREE.Mesh;
  private line: THREE.Line;
  private view: ViewState;

  constructor(view: ViewState) {
    this.view = view;
    const geo = new THREE.RingGeometry(AIM_RING[0], AIM_RING[1], 40);
    geo.rotateX(-Math.PI / 2);
    this.ring = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, opacity: RING_OPACITY, depthTest: false, depthWrite: false }));
    this.ring.renderOrder = 11;
    const lineGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3));
    this.line = new THREE.Line(lineGeo, new THREE.LineDashedMaterial({ transparent: true, opacity: LINE_OPACITY, dashSize: DASH, gapSize: GAP, depthTest: false, depthWrite: false }));
    this.line.renderOrder = 11;
    this.line.frustumCulled = false;
    this.ring.visible = this.line.visible = false;
    view.scene.add(this.ring, this.line);
  }

  /** Each frame: the armed kind (0 for none) and the point under the pointer in scene
   *  metres (null when there is none, such as no mouse over the map and no finger down);
   *  prev and alpha smooth the thrower's position as for every unit. */
  sync(prev: Float64Array, alpha: number, selected: Set<number>, armed: number, pointer: THREE.Vector3 | null): void {
    const world = this.view.world;
    const aim = pointer ? throwAim(world, selected, armed, Math.round(pointer.x * 1000), Math.round(pointer.z * 1000)) : null;
    this.ring.visible = this.line.visible = !!aim;
    if (!aim || !pointer) return;
    const unit = world.units[aim.index];
    const hasPrev = prev.length > aim.index * 2 + 1;
    const ux = hasPrev ? prev[aim.index * 2] + (unit.x - prev[aim.index * 2]) * alpha : unit.x;
    const uy = hasPrev ? prev[aim.index * 2 + 1] + (unit.y - prev[aim.index * 2 + 1]) * alpha : unit.y;
    const fromY = (unit.layer ? standY(world.map, unit.layer, ux, uy) : 0) + LIFT;
    // held at the limit, the ring lies on the street there (throws only come down on
    // the street); within reach, on whatever the pointer is over
    const toY = aim.held ? LIFT : pointer.y + LIFT;
    const colour = AIM_COLOURS[armed];
    const ringMat = this.ring.material as THREE.MeshBasicMaterial;
    ringMat.color.setHex(colour);
    ringMat.opacity = aim.held ? RING_HELD_OPACITY : RING_OPACITY;
    this.ring.position.set(mm(aim.x), toY, mm(aim.y));
    const position = this.line.geometry.getAttribute('position') as THREE.BufferAttribute;
    position.setXYZ(0, mm(ux), fromY, mm(uy));
    position.setXYZ(1, mm(aim.x), toY, mm(aim.y));
    position.needsUpdate = true;
    this.line.computeLineDistances();
    (this.line.material as THREE.LineDashedMaterial).color.setHex(colour);
  }
}
