// SPDX-License-Identifier: Apache-2.0
// While a grenade or sticky bomb is armed, a ring on the street round each
// selected agent who carries one, as far out as that kind can be thrown
// (chapter 3, Grenades and smoke, step 2; chapter 7, Orders). Whoever of them
// is nearest the spot throws it, so the union of the rings is where it can go.

import * as THREE from 'three';
import { AGENT, type World } from '../../sim/index.ts';
import { canThrow, throwRange } from '../../sim/grenades.ts';
import { mm, type ViewState } from './kit.ts';

/** Ring colours by armed kind (1 frag, 2 smoke, 3 flashbang, 4 sticky bomb):
 *  lighter tints of the grenades' own body colours, so they read on the street. */
const REACH_COLOURS = [0, 0xa8c47a, 0xc8ced6, 0xe6ecf4, 0xf0a060];
/** How wide the ring's band is, m, and how strongly it shows. */
const REACH_BAND = 0.18;
const REACH_OPACITY = 0.55;

/** Each selected agent able to throw this armed kind (1 to 4): where it stands and
 *  how far that kind reaches, all mm. Empty for any other kind. */
export function reachRings(world: World, selected: Set<number>, armed: number): { index: number; r: number }[] {
  if (armed < 1 || armed > 4) return [];
  const kind = armed - 1;
  const out: { index: number; r: number }[] = [];
  world.units.forEach((unit, index) => {
    if (selected.has(unit.id) && unit.kind === AGENT && canThrow(unit, kind)) out.push({ index, r: throwRange(kind) });
  });
  return out;
}

export class ThrowReach {
  private rings: THREE.Mesh[] = [];
  private geometries = new Map<number, THREE.RingGeometry>();
  private view: ViewState;

  constructor(view: ViewState) {
    this.view = view;
  }

  /** Each frame: rings for the armed kind (0 for none) round the selected throwers,
   *  at their smoothed positions (prev and alpha as for every unit). */
  sync(prev: Float64Array, alpha: number, selected: Set<number>, armed: number): void {
    const world = this.view.world;
    const want = reachRings(world, selected, armed);
    while (this.rings.length < want.length) {
      const ring = new THREE.Mesh(undefined, new THREE.MeshBasicMaterial({ transparent: true, opacity: REACH_OPACITY, depthTest: false, depthWrite: false }));
      ring.renderOrder = 10;
      this.view.scene.add(ring);
      this.rings.push(ring);
    }
    this.rings.forEach((ring, i) => {
      const at = want[i];
      ring.visible = !!at;
      if (!at) return;
      const unit = world.units[at.index];
      const hasPrev = prev.length > at.index * 2 + 1;
      const px = hasPrev ? prev[at.index * 2] : unit.x;
      const py = hasPrev ? prev[at.index * 2 + 1] : unit.y;
      ring.geometry = this.ringOf(at.r);
      (ring.material as THREE.MeshBasicMaterial).color.setHex(REACH_COLOURS[armed]);
      ring.position.set(mm(px + (unit.x - px) * alpha), 0.06, mm(py + (unit.y - py) * alpha));
    });
  }

  /** The ring for a reach of r mm, made once per reach. */
  private ringOf(r: number): THREE.RingGeometry {
    let geo = this.geometries.get(r);
    if (!geo) {
      const outer = r / 1000;
      geo = new THREE.RingGeometry(Math.max(0.01, outer - REACH_BAND), outer, 96);
      geo.rotateX(-Math.PI / 2);
      this.geometries.set(r, geo);
    }
    return geo;
  }
}
