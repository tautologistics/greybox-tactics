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

const UP = new THREE.Vector3(0, 1, 0);
const ACROSS = new THREE.Vector3(1, 0, 0);
const SLOPE = new THREE.Quaternion();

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
      const feet = new Set((roof.flights ?? []).map((flight) => flight[0]));
      for (const flight of roof.flights ?? []) this.addFlight(map, roofId, flight);
      for (const landing of roof.landings) {
        if (feet.has(landing)) continue;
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

  /**
   * A flight of steps: each 1 m tread drawn as two steps, solid down to the
   * ground, with a rail on the open side climbing with it, a post at each tread.
   */
  private addFlight(map: GameMap, roofId: number, flight: number[]): void {
    const at = (tile: number): [number, number] => [tile % map.w, Math.floor(tile / map.w)];
    for (let k = 1; k < flight.length; k++) {
      const tile = flight[k];
      const [tx, ty] = at(tile);
      const [px, py] = at(flight[k - 1]);
      // up the flight: from the tile below to this one
      const dx = tx - px;
      const dy = ty - py;
      const top = (map.level ? map.level[tile] : map.height[tile]) / 10;
      const below = k > 1 ? (map.level ? map.level[flight[k - 1]] : map.height[flight[k - 1]]) / 10 : 0;
      const half = (top + below) / 2;
      const cx = tx + 0.5;
      const cz = ty + 0.5;
      // the lower step on the half nearer the tile below, the upper one beyond it
      this.addPiece(tile, scratch.pos.set(cx - dx * 0.25, half / 2, cz - dy * 0.25), scratch.quat.identity(), scratch.scale.set(dx ? 0.5 : 1, half, dy ? 0.5 : 1));
      this.addPiece(tile, scratch.pos.set(cx + dx * 0.25, top / 2, cz + dy * 0.25), scratch.quat.identity(), scratch.scale.set(dx ? 0.5 : 1, top, dy ? 0.5 : 1));
      // the open side: whichever side across the flight isn't the building
      let ox = dy;
      let oz = dx;
      const wall = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < map.w && y < map.h && map.blocked[y * map.w + x] === 1 && map.roof![y * map.w + x] === roofId && !flight.includes(y * map.w + x);
      if (wall(tx + ox, ty + oz)) {
        ox = -ox;
        oz = -oz;
      }
      // a post at the tread's outer edge and a rail sloping with the flight
      this.addPiece(tile, scratch.pos.set(cx + ox * 0.45, top + 0.45, cz + oz * 0.45), scratch.quat.identity(), scratch.scale.set(0.05, 0.9, 0.05));
      const rise = top - below;
      const length = Math.hypot(1, rise);
      scratch.quat.setFromAxisAngle(UP, Math.atan2(dx, dy));
      SLOPE.setFromAxisAngle(ACROSS, -Math.atan2(rise, 1));
      scratch.quat.multiply(SLOPE);
      this.addPiece(tile, scratch.pos.set(cx + ox * 0.45 - dx * 0.5, (top + below) / 2 + 0.9, cz + oz * 0.45 - dy * 0.5), scratch.quat, scratch.scale.set(0.06, 0.06, length));
    }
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
