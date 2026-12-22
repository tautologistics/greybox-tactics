// SPDX-License-Identifier: Apache-2.0
// Turn play: the tiles the selected agent can walk to this turn, drawn flat on
// the street: within one move (1 point) blue, within a dash (2 points) amber.

import * as THREE from 'three';
import type { GameMap } from '../../../sim/index.ts';
import { groundTop } from '../../../client/height.ts';
import { disposeMesh, emptyInstances, markInstancesChanged, scratch } from '../../../client/view/kit.ts';

const ONE = 0x3fa9ff;
const TWO = 0xffb347;
const MOST = 1600;

export class ReachView {
  private mesh: THREE.InstancedMesh | null = null;

  /** Draw the tiles in `cost` (path mm per tile, -1 unreachable) up to `two`
   *  mm; those up to `one` mm as one move. Null clears it. */
  show(group: THREE.Scene, map: GameMap | null, cost: Int32Array | null, one: number, two: number, points: number): void {
    if (!this.mesh) {
      const geo = new THREE.PlaneGeometry(0.9, 0.9);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.28, depthWrite: false });
      const made = emptyInstances(geo, mat, MOST);
      made.renderOrder = 2;
      group.add(made);
      this.mesh = made;
    }
    const mesh = this.mesh;
    let n = 0;
    if (map && cost) {
      for (let i = 0; i < cost.length && n < MOST; i++) {
        const c = cost[i];
        if (c <= 0 || c > (points >= 2 ? two : one)) continue;
        const x = (i % map.w) + 0.5;
        const z = ((i / map.w) | 0) + 0.5;
        scratch.matrix.makeTranslation(x, groundTop(map, x, z) + 0.04, z);
        mesh.setMatrixAt(n, scratch.matrix);
        mesh.setColorAt(n, scratch.color.setHex(c <= one ? ONE : TWO));
        n++;
      }
    }
    mesh.count = n;
    mesh.visible = n > 0;
    markInstancesChanged(mesh);
  }

  dispose(): void {
    disposeMesh(this.mesh);
    this.mesh = null;
  }
}
