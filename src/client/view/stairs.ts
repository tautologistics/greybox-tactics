// SPDX-License-Identifier: Apache-2.0
// Stairs up to climbable roofs, and the decks and rails of raised walkways between them.
// They follow the buildings' fog rule (hidden until the squad has seen the tile) but don't
// fade: they are thin, and popping in reads fine at their size.

import * as THREE from 'three';
import { CITY_COLOURS } from '#theme/look/city.ts';
import type { GameMap } from '../../sim/index.ts';
import { ZERO_SCALE, scratch } from './kit.ts';

const FOUR_SIDES: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export class Stairs {
  private mesh: THREE.InstancedMesh | null = null;
  /** For each piece: the tile whose fog decides whether it shows, and its matrix. */
  private pieceTile: number[] = [];
  private pieceMatrix: THREE.Matrix4[] = [];
  private shown = new Int8Array(0);

  /** One slanted flight per stair landing, from the street up to the roof edge, plus walkway decks and rails. */
  build(map: GameMap, group: THREE.Group): void {
    if (this.mesh) {
      this.mesh.parent?.remove(this.mesh);
      this.mesh.dispose();
      this.mesh = null;
    }
    this.pieceTile = [];
    this.pieceMatrix = [];
    if (!map.roofs || !map.roof) return;
    const roofOf = map.roof;
    const up = new THREE.Vector3(0, 1, 0);
    const across = new THREE.Vector3(1, 0, 0);
    const tilt = new THREE.Quaternion();
    map.roofs.forEach((roof, roofIndex) => {
      const roofId = roofIndex + 1;
      const height = roof.height / 10;
      for (const landing of roof.landings) {
        const tx = landing % map.w;
        const ty = (landing - tx) / map.w;
        // the flight climbs towards whichever neighbour is this roof
        let dx = 0;
        let dy = 0;
        if (roofOf[landing + 1] === roofId) dx = 1;
        else if (roofOf[landing - 1] === roofId) dx = -1;
        else if (roofOf[landing + map.w] === roofId) dy = 1;
        else dy = -1;
        const length = Math.hypot(1, height);
        // a slab along +z, tilted up by the climb angle, then turned to face the wall
        scratch.quat.setFromAxisAngle(up, Math.atan2(dx, dy));
        tilt.setFromAxisAngle(across, -Math.atan2(height, 1));
        scratch.quat.multiply(tilt);
        this.addPiece(landing, scratch.pos.set(tx + 0.5, height / 2, ty + 0.5), scratch.quat, scratch.scale.set(0.8, 0.14, length));
      }
    });
    if (map.deck) {
      for (let tile = 0; tile < map.deck.length; tile++) {
        if (!map.deck[tile]) continue;
        const roofId = roofOf[tile];
        const height = map.roofs[roofId - 1].height / 10;
        const tx = tile % map.w;
        const ty = (tile - tx) / map.w;
        this.addPiece(tile, scratch.pos.set(tx + 0.5, height - 0.15, ty + 0.5), scratch.quat.identity(), scratch.scale.set(1, 0.3, 1));
        // a rail along each edge that doesn't continue onto the same walkway
        for (const [dx, dy] of FOUR_SIDES) {
          const nx = tx + dx;
          const ny = ty + dy;
          if (nx >= 0 && ny >= 0 && nx < map.w && ny < map.h && roofOf[ny * map.w + nx] === roofId) continue;
          this.addPiece(
            tile,
            scratch.pos.set(tx + 0.5 + dx * 0.47, height + 0.45, ty + 0.5 + dy * 0.47),
            scratch.quat.identity(),
            scratch.scale.set(dx ? 0.06 : 1, 0.9, dy ? 0.06 : 1),
          );
        }
      }
    }
    if (!this.pieceTile.length) return;
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: CITY_COLOURS.stairs }), this.pieceTile.length);
    mesh.frustumCulled = false;
    this.shown = new Int8Array(this.pieceTile.length).fill(-1);
    for (let i = 0; i < this.pieceTile.length; i++) mesh.setMatrixAt(i, scratch.matrix.compose(scratch.pos.set(0, 0, 0), scratch.quat.identity(), ZERO_SCALE));
    this.mesh = mesh;
    group.add(mesh);
  }

  private addPiece(tile: number, pos: THREE.Vector3, rotation: THREE.Quaternion, size: THREE.Vector3): void {
    this.pieceTile.push(tile);
    this.pieceMatrix.push(new THREE.Matrix4().compose(pos, rotation, size));
  }

  /** Show the pieces over ground the squad has seen (all of them when unexplored ground isn't hidden). */
  applyFog(vis: Uint8Array, seen: Uint8Array, hideUnseen: boolean): void {
    const mesh = this.mesh;
    if (!mesh) return;
    let changed = false;
    this.pieceTile.forEach((tile, i) => {
      const show = !hideUnseen || vis[tile] || seen[tile] ? 1 : 0;
      if (show === this.shown[i]) return;
      this.shown[i] = show;
      changed = true;
      mesh.setMatrixAt(i, show ? this.pieceMatrix[i] : scratch.matrix.compose(scratch.pos.set(0, 0, 0), scratch.quat.identity(), ZERO_SCALE));
    });
    if (changed) mesh.instanceMatrix.needsUpdate = true;
  }
}
