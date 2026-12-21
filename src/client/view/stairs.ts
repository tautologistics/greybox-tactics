// SPDX-License-Identifier: Apache-2.0
// Stairs up to climbable roofs, and the decks and rails of raised walkways between them.
// They follow the buildings' fog rule (hidden until the squad has seen the tile) but don't
// fade: they are thin, and popping in reads fine at their size.

import * as THREE from 'three';
import { CITY_COLOURS } from '#theme/look/city.ts';
import { type Escape, type GameMap, escapeAt } from '../../sim/index.ts';
import { ESCAPE_DEPTH, INNER_LANE, PLATFORM_FROM, arrivalSquare, flightRun, flightTreads, platformTo } from '../escapeRoute.ts';
import { ZERO_SCALE, scratch } from './kit.ts';

const FOUR_SIDES: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const UP = new THREE.Vector3(0, 1, 0);
/** How far a building's flight is drawn in from its tiles' sides (m), so its
 *  sides never lie in the plane of the raised ground's faces on the tile
 *  edges: about twice what the depth buffer tells apart at the farthest zoom. */
const SIDE_IN = 0.03;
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
        // the street at the landing: the raised quarter's ground, else 0
        const base = map.ground ? map.ground[landing] / 10 : 0;
        // a building's ladder or fire escape, climbed in place against the wall
        const kind = map.ladder ? map.ladder[landing] : 0;
        if (kind === 1) {
          this.addLadder(landing, tx, ty, dx, dy, base, height);
          continue;
        }
        const escape = kind === 2 ? escapeAt(map, landing) : undefined;
        if (escape) {
          this.addEscape(map, escape);
          continue;
        }
        if (kind === 2) {
          this.addLadder(landing, tx, ty, dx, dy, base, height);
          continue;
        }
        const rise = height - base;
        const length = Math.hypot(1, rise);
        // a slab along +z, tilted up by the climb angle, then turned to face the wall
        scratch.quat.setFromAxisAngle(up, Math.atan2(dx, dy));
        tilt.setFromAxisAngle(across, -Math.atan2(rise, 1));
        scratch.quat.multiply(tilt);
        this.addPiece(landing, scratch.pos.set(tx + 0.5, base + rise / 2, ty + 0.5), scratch.quat, scratch.scale.set(0.8, 0.14, length));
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
        // deck tile to the slope through its deck neighbours along the bridge
        // (one-sided at an end, so the end meets the roof edge at its height)
        const onDeck = (x: number, y: number): boolean => same(x, y) && !!map.deck![y * map.w + x];
        const slopeAlong = (ax: number, ay: number): number => {
          const ahead = onDeck(tx + ax, ty + ay);
          const behind = onDeck(tx - ax, ty - ay);
          if (ahead && behind) return (floorAt(tx + ax, ty + ay) - floorAt(tx - ax, ty - ay)) / 2;
          if (ahead) return floorAt(tx + ax, ty + ay) - height;
          if (behind) return height - floorAt(tx - ax, ty - ay);
          return 0;
        };
        const slopeX = slopeAlong(1, 0);
        const slopeZ = slopeX ? 0 : slopeAlong(0, 1);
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
      const ground = (i: number): number => (map.ground ? map.ground[i] : 0);
      const top = (map.level ? map.level[tile] : ground(tile) + map.height[tile]) / 10;
      const below = (k > 1 ? (map.level ? map.level[flight[k - 1]] : ground(flight[k - 1]) + map.height[flight[k - 1]]) : ground(flight[0])) / 10;
      const half = (top + below) / 2;
      const cx = tx + 0.5;
      const cz = ty + 0.5;
      // Solid from the ground under the tile (a little below it, so no gap
      // shows where the raised quarter's ground slopes), not from street
      // level, and a few centimetres in from the tile's sides: the raised
      // quarter's ground (ground.ts) has its faces on the tiles' edges, and a
      // step's side in the same plane flickered with them (Chris, 2026-12-21:
      // "Stairs on an elevation change exhibit the same z-fight").
      const base = ground(tile) / 10 - 0.05;
      const wide = 1 - 2 * SIDE_IN;
      // the lower step on the half nearer the tile below, the upper one beyond it
      this.addPiece(tile, scratch.pos.set(cx - dx * 0.25, (base + half) / 2, cz - dy * 0.25), scratch.quat.identity(), scratch.scale.set(dx ? 0.5 : wide, half - base, dy ? 0.5 : wide));
      this.addPiece(tile, scratch.pos.set(cx + dx * 0.25, (base + top) / 2, cz + dy * 0.25), scratch.quat.identity(), scratch.scale.set(dx ? 0.5 : wide, top - base, dy ? 0.5 : wide));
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
   * A fire escape (escapeRoute.ts has its shape): a drop ladder from the street
   * to the first platform, then a platform at each stop, full width in the lane
   * the next flight leaves from plus a square to step round on at the end of
   * the lane the last one came up, railed on its outer edge and ends; flights
   * of steps zigzag between them, out along the outer lane and back along the
   * inner one, the last ending by the roof; a post up each outer corner.
   */
  private addEscape(map: GameMap, escape: Escape): void {
    const tile = escape.landing;
    const tx = tile % map.w;
    const ty = (tile - tx) / map.w;
    const ground = map.ground ? map.ground[tile] / 10 : 0;
    const { wx, wy, ax, ay, stops } = escape;
    const last = stops.length - 1;
    const sMin = PLATFORM_FROM;
    const sMax = platformTo(escape);
    const half = ESCAPE_DEPTH / 2;
    // A flight's treads span its lane between its two stringers, which stand
    // just inside the lane's edges, so seen end on the treads meet them (until
    // 2026-12-21 the stringers stood a lane's width apart, 0.4 m out past each
    // end of the treads: Chris, "floating steps ... a huge gap between the
    // steps and that stringer").
    const stringer = ESCAPE_DEPTH / 4 - 0.04;
    const along = ax !== 0;
    // a box centred at (s, o, height) sized along the wall, up and out from it
    const box = (s: number, o: number, y: number, long: number, tall: number, out: number): void => {
      scratch.pos.set(tx + 0.5 + wx * (0.5 - o) + ax * s, ground + y, ty + 0.5 + wy * (0.5 - o) + ay * s);
      this.addPiece(tile, scratch.pos, scratch.quat.identity(), scratch.scale.set(along ? long : out, tall, along ? out : long));
    };
    this.addLadder(tile, tx, ty, wx, wy, ground, ground + stops[1] / 10);
    for (let k = 1; k < last; k++) {
      const y = stops[k] / 10;
      // the platform: the lane the next flight leaves from, and the arrival square
      const leave = flightRun(escape, k);
      box((sMin + sMax) / 2, leave.o, y - 0.03, sMax - sMin, 0.06, half);
      const came = arrivalSquare(escape, k);
      box((came.a + came.b) / 2, came.o, y - 0.03, came.b - came.a, 0.06, half);
      // rails: along the outer edge and across both ends, with posts
      box((sMin + sMax) / 2, ESCAPE_DEPTH, y + 0.95, sMax - sMin, 0.05, 0.05);
      box((sMin + sMax) / 2, ESCAPE_DEPTH, y + 0.5, sMax - sMin, 0.03, 0.03);
      for (const end of [sMin, sMax]) box(end, half, y + 0.95, 0.05, 0.05, ESCAPE_DEPTH);
    }
    // a post up each outer corner, from the first platform to the last's rail
    const lowest = stops[1] / 10;
    const highest = stops[last - 1] / 10 + 1;
    for (const end of [sMin, sMax]) box(end, ESCAPE_DEPTH, (lowest + highest) / 2 - 0.03, 0.06, highest - lowest, 0.06);
    // a grate at the top, between the last flight and the roof's edge
    const top = arrivalSquare(escape, last);
    box((top.a + top.b) / 2, top.o, stops[last] / 10 - 0.03, top.b - top.a, 0.06, half);
    for (let f = 1; f < last; f++) {
      const run = flightTreads(escape, f);
      const { low, rise, steps, way } = run;
      const length = Math.abs(run.to - run.from);
      // the treads, flat, each at the height the climber's feet find it (flightStep), out to the stringers
      for (let i = 1; i < steps; i++) box(run.from + way * run.depth * i, run.o, low + (rise * i) / steps - 0.02, run.depth + 0.04, 0.04, 2 * stringer);
      // two stringers and a handrail on the open side, sloping with the flight
      scratch.quat.setFromAxisAngle(UP, Math.atan2(ax * way, ay * way));
      SLOPE.setFromAxisAngle(ACROSS, -Math.atan2(rise, length));
      scratch.quat.multiply(SLOPE);
      const slope = scratch.quat.clone();
      const mid = (run.from + run.to) / 2;
      const slant = (o: number, y: number, thick: number): void => {
        scratch.pos.set(tx + 0.5 + wx * (0.5 - o) + ax * mid, ground + y, ty + 0.5 + wy * (0.5 - o) + ay * mid);
        this.addPiece(tile, scratch.pos, slope, scratch.scale.set(0.05, thick, Math.hypot(length, rise)));
      };
      for (const side of [-1, 1]) slant(run.o + side * stringer, low + rise / 2 - 0.05, 0.16);
      slant(run.o === INNER_LANE ? half - 0.04 : ESCAPE_DEPTH - 0.04, low + rise / 2 + 0.9, 0.05);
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
