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
/** A fire escape's platforms: one a storey (metres). */
const ESCAPE_STOREY = 3;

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
      const feet = new Set((roof.flights ?? []).map((flight) => flight[0]));
      for (const flight of roof.flights ?? []) this.addFlight(map, roofId, flight);
      for (const landing of roof.landings) {
        if (feet.has(landing)) continue;
        // the landing stands at the top of its own stair (a roof bridge joins roofs of different heights)
        const height = (map.level ? map.level[landing] : roof.height) / 10;
        const tx = landing % map.w;
        const ty = (landing - tx) / map.w;
        // the flight climbs towards whichever neighbour is this roof
        let dx = 0;
        let dy = 0;
        if (roofOf[landing + 1] === roofId) dx = 1;
        else if (roofOf[landing - 1] === roofId) dx = -1;
        else if (roofOf[landing + map.w] === roofId) dy = 1;
        else dy = -1;
        // a building's ladder or fire escape, climbed in place against the wall
        const kind = map.ladder ? map.ladder[landing] : 0;
        if (kind === 1) {
          this.addLadder(landing, tx, ty, dx, dy, 0, height);
          continue;
        }
        if (kind === 2) {
          this.addEscape(landing, tx, ty, dx, dy, height);
          continue;
        }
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
        const tx = tile % map.w;
        const ty = (tile - tx) / map.w;
        const floorAt = (x: number, y: number): number => (map.level ? map.level[y * map.w + x] : map.roofs![roofId - 1].height) / 10;
        const height = floorAt(tx, ty);
        const same = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < map.w && y < map.h && roofOf[y * map.w + x] === roofId;
        // a roof bridge between roofs of different heights slopes: tilt each
        // deck tile to the slope through its neighbours along the bridge
        const slopeX = ((same(tx + 1, ty) ? floorAt(tx + 1, ty) : height) - (same(tx - 1, ty) ? floorAt(tx - 1, ty) : height)) / 2;
        const slopeZ = ((same(tx, ty + 1) ? floorAt(tx, ty + 1) : height) - (same(tx, ty - 1) ? floorAt(tx, ty - 1) : height)) / 2;
        const tilt = (): THREE.Quaternion => {
          // rotate about z for a slope along x, about x for one along z
          if (slopeX) return scratch.quat.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.atan(slopeX));
          if (slopeZ) return scratch.quat.setFromAxisAngle(ACROSS, -Math.atan(slopeZ));
          return scratch.quat.identity();
        };
        const stretch = Math.hypot(1, slopeX || slopeZ);
        this.addPiece(tile, scratch.pos.set(tx + 0.5, height - 0.15, ty + 0.5), tilt(), scratch.scale.set(slopeX ? stretch : 1, 0.3, slopeZ ? stretch : 1));
        // a rail along each edge that doesn't continue onto the same walkway
        for (const [dx, dy] of FOUR_SIDES) {
          if (same(tx + dx, ty + dy)) continue;
          this.addPiece(
            tile,
            scratch.pos.set(tx + 0.5 + dx * 0.47, height + 0.45, ty + 0.5 + dy * 0.47),
            tilt(),
            scratch.scale.set(dx ? 0.06 : stretch, 0.9, dy ? 0.06 : stretch),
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

  /**
   * A ladder on the wall face towards (dx, dy), from height `from` to `to`
   * (metres): two rails, standing on past the top as hand holds, and a rung
   * every 0.3 m.
   */
  private addLadder(tile: number, tx: number, ty: number, dx: number, dy: number, from: number, to: number): void {
    const cx = tx + 0.5 + dx * 0.4;
    const cz = ty + 0.5 + dy * 0.4;
    // across the ladder: along the wall
    const ax = dy;
    const az = dx;
    const top = to + 0.9;
    for (const side of [-0.2, 0.2]) this.addPiece(tile, scratch.pos.set(cx + ax * side, (from + top) / 2, cz + az * side), scratch.quat.identity(), scratch.scale.set(0.05, top - from, 0.05));
    for (let y = from + 0.3; y < to; y += 0.3) this.addPiece(tile, scratch.pos.set(cx, y, cz), scratch.quat.identity(), scratch.scale.set(ax ? 0.45 : 0.04, 0.04, az ? 0.45 : 0.04));
  }

  /**
   * A fire escape on the wall face towards (dx, dy): a platform with a rail
   * every 3 m, a steep flight between each pair, turning back at each level,
   * and a ladder from the street to the lowest platform.
   */
  private addEscape(tile: number, tx: number, ty: number, dx: number, dy: number, height: number): void {
    const ax = dy;
    const az = dx;
    const cx = tx + 0.5 + dx * 0.1;
    const cz = ty + 0.5 + dy * 0.1;
    const levels: number[] = [];
    for (let y = ESCAPE_STOREY; y < height - 0.5; y += ESCAPE_STOREY) levels.push(y);
    levels.push(height);
    this.addLadder(tile, tx, ty, dx, dy, 0, levels[0]);
    levels.forEach((y, k) => {
      // the platform, and a rail along its outer edge and its ends
      this.addPiece(tile, scratch.pos.set(cx, y - 0.04, cz), scratch.quat.identity(), scratch.scale.set(dx ? 0.8 : 1, 0.08, dy ? 0.8 : 1));
      this.addPiece(tile, scratch.pos.set(cx - dx * 0.38, y + 0.9, cz - dy * 0.38), scratch.quat.identity(), scratch.scale.set(dx ? 0.05 : 1, 0.05, dy ? 0.05 : 1));
      for (const end of [-0.48, 0.48]) this.addPiece(tile, scratch.pos.set(cx - dx * 0.38 + ax * end, y + 0.45, cz - dy * 0.38 + az * end), scratch.quat.identity(), scratch.scale.set(0.05, 0.9, 0.05));
      if (k === 0) return;
      // the flight up from the platform below, alternating which way it climbs
      const below = levels[k - 1];
      const rise = y - below;
      const way = k % 2 ? 1 : -1;
      scratch.quat.setFromAxisAngle(UP, Math.atan2(ax * way, az * way));
      SLOPE.setFromAxisAngle(ACROSS, -Math.atan2(rise, 0.9));
      scratch.quat.multiply(SLOPE);
      this.addPiece(tile, scratch.pos.set(cx + dx * 0.15, (y + below) / 2, cz + dy * 0.15), scratch.quat, scratch.scale.set(0.45, 0.06, Math.hypot(0.9, rise)));
    });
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
