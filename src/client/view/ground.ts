// SPDX-License-Identifier: Apache-2.0
// The ground: streets, pavements and park grass as one map-sized texture, a faint tile grid,
// and the fog overlay, a map-sized dark texture just above the ground that blacks out
// unexplored tiles and dims explored ones the squad can't see right now.
// One texel per tile keeps both textures tiny and cheap to redraw when vision changes.

import * as THREE from 'three';
import { CITY_COLOURS } from '#theme/look/city.ts';
import { STAIRS } from '#theme/content/world.ts';
import { type CutUniforms, cutAway, cutUniforms, setCuts } from './cutaway.ts';
import { isRoad, PUBLIC_STAIR, STAIR_LANDING, type GameMap, type Vision } from '../../sim/index.ts';

/** Fog overlay opacity (0-255) over unexplored ground, and over explored ground out of sight in full fog. */
const UNEXPLORED_DARKNESS = 236;
const OUT_OF_SIGHT_DARKNESS = 135;

function groundTexture(map: GameMap): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = map.w;
  canvas.height = map.h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(map.w, map.h);
  for (let y = 0; y < map.h; y++) {
    for (let x = 0; x < map.w; x++) {
      const tile = y * map.w + x;
      const px = tile * 4;
      if (map.park && map.park[tile]) {
        // grass, with the two paths across it paved
        img.data.set([52, 86, 50], px);
      } else {
        const grey = isRoad(x, y, map) ? 58 : 84;
        img.data.set([grey, grey, grey + 4], px);
      }
      img.data[px + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  // nearest filtering keeps tile edges crisp instead of blurring roads into pavements
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A flat plane covering the whole map, lying on the ground at the given height. */
function mapPlane(map: GameMap, material: THREE.Material, height: number): THREE.Mesh {
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(map.w, map.h), material);
  plane.rotation.x = -Math.PI / 2;
  plane.position.set(map.w / 2, height, map.h / 2);
  return plane;
}

/**
 * Draw a material over the surface it lies on, whatever way that surface faces.
 * An overlay drawn exactly on another surface (the fog over the raised quarter's
 * walls) fights it for every pixel, and the two flicker in streaks and broken
 * triangles. Lifting the overlay a little only parts surfaces that face up; a
 * wall lifted is still in the same plane. A depth bias (polygon offset) pulls
 * the overlay towards the camera on any surface, so it always wins.
 */
export function drawOver<T extends THREE.Material>(material: T): T {
  material.polygonOffset = true;
  material.polygonOffsetFactor = -2;
  material.polygonOffsetUnits = -4;
  return material;
}

/** The raised quarter's concrete: its retaining wall, the sides of its ramp cuts and its stair risers. */
const CONCRETE = 0x6e6e72;

/**
 * The raised quarter as a mesh: a top for each tile at its ground height, textured like
 * the flat ground (u, v in map fractions), and a face down each edge where the next
 * tile is lower. A tile's corner sits at the mean height of the tiles round it that a
 * walker could step between (no more than STAIRS.step apart), so ramps slope smoothly
 * while the wall's top and foot stay sharp. A public stair's tread is two half-tread steps
 * (as a building's flight is drawn), with risers and sides.
 * Group 0 is the tops, group 1 the faces. Covers the quarter and a tile round it; null
 * when the map is flat.
 */
export function terrainGeometry(map: GameMap): THREE.BufferGeometry | null {
  const ground = map.ground;
  const q = map.quarter;
  if (!ground || !q) return null;
  const x0 = Math.max(0, q.x0 - 1);
  const y0 = Math.max(0, q.y0 - 1);
  const x1 = Math.min(map.w, q.x1 + 1);
  const y1 = Math.min(map.h, q.y1 + 1);
  const g = (x: number, y: number): number => ground[y * map.w + x] / 10;
  const stair = (x: number, y: number): boolean => !!map.terrain && map.terrain[y * map.w + x] === PUBLIC_STAIR;
  // A building stands on its tiles as a box from their ground up
  // (buildings.ts), its walls on the tiles' edges. Under it the ground is
  // flat at that height, and no face of the ground is drawn where a
  // building's wall stands in front of it: the two lay in one plane and
  // flickered (Chris, 2026-12-21, of the raised quarter's edge: "there's 2
  // different shapes there with at the exact same position, and so they're
  // competing for rendering"). A flight's treads are drawn apart (stairs.ts).
  const treads = new Set<number>();
  for (const roof of map.roofs ?? []) for (const flight of roof.flights ?? []) for (let k = 1; k < flight.length; k++) treads.add(flight[k]);
  const building = (x: number, y: number): boolean => {
    const i = y * map.w + x;
    return x >= 0 && y >= 0 && x < map.w && y < map.h && map.blocked[i] === 1 && !!map.roof && map.roof[i] > 0 && !treads.has(i);
  };
  const buildingTop = (x: number, y: number): number => (ground[y * map.w + x] + (map.height[y * map.w + x] || 10)) / 10;
  const step = STAIRS.step / 10;
  /** Height of tile (x, y)'s corner at grid point (cx, cy). */
  const corner = (x: number, y: number, cx: number, cy: number): number => {
    const own = g(x, y);
    if (stair(x, y) || building(x, y)) return own;
    let sum = 0;
    let n = 0;
    for (let ty = cy - 1; ty <= cy; ty++) {
      for (let tx = cx - 1; tx <= cx; tx++) {
        if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h || stair(tx, ty)) continue;
        const h = g(tx, ty);
        if (Math.abs(h - own) > step) continue;
        sum += h;
        n++;
      }
    }
    return n ? sum / n : own;
  };
  const tops: number[] = [];
  const topUv: number[] = [];
  const faces: number[] = [];
  const faceUv: number[] = [];
  const uv = (x: number, y: number): [number, number] => [(x + 0.5) / map.w, 1 - (y + 0.5) / map.h];
  const tileUv = (out: number[], x: number, y: number, verts: number): void => {
    const [u, v] = uv(x, y);
    for (let k = 0; k < verts; k++) out.push(u, v);
  };
  // corners of each tile: north-west, north-east, south-east, south-west (y down the map)
  const cornersOf = (x: number, y: number): number[] => [corner(x, y, x, y), corner(x, y, x + 1, y), corner(x, y, x + 1, y + 1), corner(x, y, x, y + 1)];
  // the edge of a tile: its two corner indices and the neighbour across it
  const EDGES: [number, number, number, number][] = [
    [0, 1, 0, -1],
    [1, 2, 1, 0],
    [2, 3, 0, 1],
    [3, 0, -1, 0],
  ];
  const at = (x: number, y: number, k: number): [number, number] => [x + (k === 1 || k === 2 ? 1 : 0), y + (k >= 2 ? 1 : 0)];
  /** A stair tread's way down: the neighbour in line with it a tread lower (the landing for the foot). */
  const downOf = (x: number, y: number): [number, number] => {
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const ox = x + dx;
      const oy = y + dy;
      if (ox < 0 || oy < 0 || ox >= map.w || oy >= map.h) continue;
      if (stair(ox, oy) || map.terrain![oy * map.w + ox] === STAIR_LANDING) {
        if (g(ox, oy) < g(x, y)) return [dx, dy];
      }
    }
    return [0, 0];
  };
  /** A tread's two halves: the one towards its way down a quarter rise below the
   *  tread's height, the other a quarter above, so every riser up the flight is
   *  half a tread's rise but the first and last, a little more. */
  const halves = (x: number, y: number): [number, number] => {
    const [dx, dy] = downOf(x, y);
    const quarter = dx || dy ? (g(x, y) - g(x + dx, y + dy)) / 4 : 0;
    return [g(x, y) - quarter, g(x, y) + quarter];
  };
  /** The height of a tread's edge on its (nx, ny) side: its upper half towards its way up, else its lower. */
  const edgeOf = (x: number, y: number, nx: number, ny: number): number => {
    const [dx, dy] = downOf(x, y);
    const [low, high] = halves(x, y);
    return (dx || dy) && nx === -dx && ny === -dy ? high : low;
  };
  /** A face down from `top` to `low` along the line a to b, facing out to the left of a to b (y down the map). */
  const face = (x: number, y: number, ax: number, az: number, bx: number, bz: number, top: number, low: number): void => {
    faces.push(ax, top, az, bx, top, bz, ax, low, az, bx, top, bz, bx, low, bz, ax, low, az);
    tileUv(faceUv, x, y, 6);
  };
  /** How high the ground is just across from tile (x, y) the way (nx, ny), along that edge (the lower end). */
  const across = (x: number, y: number, nx: number, ny: number): number => {
    const ox = x + nx;
    const oy = y + ny;
    if (ox < 0 || oy < 0 || ox >= map.w || oy >= map.h) return 0;
    if (stair(ox, oy)) return edgeOf(ox, oy, -nx, -ny);
    const other = cornersOf(ox, oy);
    const k = EDGES.findIndex((e) => e[2] === -nx && e[3] === -ny);
    return Math.min(other[EDGES[k][0]], other[EDGES[k][1]]);
  };
  /** A public stair's tread: two half-tread steps, like a building's flight, with risers and sides. */
  const tread = (x: number, y: number): void => {
    const [dx, dy] = downOf(x, y);
    const [low, high] = halves(x, y);
    // the two halves as [x0, z0, x1, z1, height]; along x or along z
    const mid = 0.5;
    const parts: [number, number, number, number, number][] = dx
      ? [
          [dx < 0 ? x : x + mid, y, dx < 0 ? x + mid : x + 1, y + 1, low],
          [dx < 0 ? x + mid : x, y, dx < 0 ? x + 1 : x + mid, y + 1, high],
        ]
      : [
          [x, dy < 0 ? y : y + mid, x + 1, dy < 0 ? y + mid : y + 1, low],
          [x, dy < 0 ? y + mid : y, x + 1, dy < 0 ? y + 1 : y + mid, high],
        ];
    for (const [hx0, hz0, hx1, hz1, h] of parts) {
      tops.push(hx0, h, hz0, hx0, h, hz1, hx1, h, hz0, hx1, h, hz0, hx0, h, hz1, hx1, h, hz1);
      tileUv(topUv, x, y, 6);
      // each side: [outward x, outward z, a, b] with a to b running with the outside on its left
      const sides: [number, number, number, number, number, number][] = [
        [0, -1, hx0, hz0, hx1, hz0],
        [1, 0, hx1, hz0, hx1, hz1],
        [0, 1, hx1, hz1, hx0, hz1],
        [-1, 0, hx0, hz1, hx0, hz0],
      ];
      for (const [nx, ny, ax, az, bx, bz] of sides) {
        // inside the tile: only the upper half's riser down to the lower half
        const inside = nx ? (nx < 0 ? ax > x + 0.01 : ax < x + 0.99) : ny < 0 ? az > y + 0.01 : az < y + 0.99;
        const below = inside ? (h === high ? low : h) : across(x, y, nx, ny);
        if (h - below > 0.005) face(x, y, ax, az, bx, bz, h, below);
      }
    }
  };
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (stair(x, y)) {
        tread(x, y);
        continue;
      }
      const c = cornersOf(x, y);
      if (c[0] + c[1] + c[2] + c[3] <= 0) continue;
      const under = building(x, y);
      const [ax, az] = at(x, y, 0);
      const [bx, bz] = at(x, y, 1);
      const [cx, cz] = at(x, y, 2);
      const [dx, dz] = at(x, y, 3);
      // two triangles, wound counter-clockwise seen from above; a triangle
      // flat on the street is left to the street's own plane, so the two
      // never lie in one plane
      // (under a building, its floor hides the ground)
      if ((c[0] > 0 || c[3] > 0 || c[1] > 0) && !under) {
        tops.push(ax, c[0], az, dx, c[3], dz, bx, c[1], bz);
        tileUv(topUv, x, y, 3);
      }
      if ((c[1] > 0 || c[3] > 0 || c[2] > 0) && !under) {
        tops.push(bx, c[1], bz, dx, c[3], dz, cx, c[2], cz);
        tileUv(topUv, x, y, 3);
      }
      for (const [i, j, nx, ny] of EDGES) {
        const ox = x + nx;
        const oy = y + ny;
        let lowI = 0;
        let lowJ = 0;
        if (ox >= 0 && oy >= 0 && ox < map.w && oy < map.h && stair(ox, oy)) {
          // a stair beside: down to the top of its half on our side (its lower half,
          // or its upper half where we are its way up)
          lowI = lowJ = edgeOf(ox, oy, -nx, -ny);
        } else if (ox >= 0 && oy >= 0 && ox < map.w && oy < map.h) {
          const other = cornersOf(ox, oy);
          // the neighbour's corners on the shared edge, matched to ours
          const k = EDGES.findIndex((e) => e[2] === -nx && e[3] === -ny);
          lowJ = other[EDGES[k][0]];
          lowI = other[EDGES[k][1]];
        }
        if (c[i] - lowI < 0.005 && c[j] - lowJ < 0.005) continue;
        // a building's wall stands there, as high as the face or higher
        if (building(ox, oy) && buildingTop(ox, oy) >= Math.max(c[i], c[j]) - 1e-6) continue;
        const [ix, iz] = at(x, y, i);
        const [jx, jz] = at(x, y, j);
        const li = Math.min(lowI, c[i]);
        const lj = Math.min(lowJ, c[j]);
        // a quad facing out across the edge
        faces.push(ix, c[i], iz, jx, c[j], jz, ix, li, iz, jx, c[j], jz, jx, lj, jz, ix, li, iz);
        tileUv(faceUv, x, y, 6);
      }
    }
  }
  if (!tops.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([...tops, ...faces], 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([...topUv, ...faceUv], 2));
  geometry.addGroup(0, tops.length / 3, 0);
  geometry.addGroup(tops.length / 3, faces.length / 3, 1);
  geometry.computeVertexNormals();
  return geometry;
}

export class Ground {
  private fogCanvas = document.createElement('canvas');
  private fogTexture: THREE.CanvasTexture | null = null;
  /** Where the raised quarter is cut away to show who it hides (see cutaway.ts). */
  private cuts: CutUniforms = cutUniforms();

  /** Who to keep in view through the raised quarter: (x, chest y, z) triples, metres. */
  keepInView(points: readonly number[]): void {
    setCuts(this.cuts, points);
  }

  /** Make the ground, grid and fog overlay for a new map. */
  build(map: GameMap, group: THREE.Group): void {
    const groundMat = new THREE.MeshLambertMaterial({ map: groundTexture(map) });
    group.add(mapPlane(map, groundMat, 0));
    const terrain = terrainGeometry(map);
    if (terrain) {
      // its own materials, cut away round anyone it hides
      const tops = new THREE.MeshLambertMaterial({ map: groundMat.map });
      const faces = new THREE.MeshLambertMaterial({ color: CONCRETE });
      cutAway(tops, this.cuts);
      cutAway(faces, this.cuts);
      group.add(new THREE.Mesh(terrain, [tops, faces]));
    }
    const grid = new THREE.GridHelper(map.w, map.w, CITY_COLOURS.grid, CITY_COLOURS.grid);
    const gridMat = grid.material as THREE.Material;
    gridMat.transparent = true;
    gridMat.opacity = 0.18;
    grid.position.set(map.w / 2, 0.01, map.h / 2);
    group.add(grid);

    this.fogCanvas.width = map.w;
    this.fogCanvas.height = map.h;
    this.fogTexture = new THREE.CanvasTexture(this.fogCanvas);
    // linear filtering softens the fog's edge into a short gradient
    this.fogTexture.magFilter = THREE.LinearFilter;
    this.fogTexture.minFilter = THREE.LinearFilter;
    const fog = mapPlane(map, drawOver(new THREE.MeshBasicMaterial({ map: this.fogTexture, transparent: true, depthWrite: false })), 0.015);
    fog.renderOrder = 2;
    group.add(fog);
    if (terrain) {
      // the fog over the raised quarter: its own mesh on the same shape, drawn
      // over it (its walls too) by depth bias, not by the lift alone
      const fogMat = drawOver((fog.material as THREE.Material).clone());
      cutAway(fogMat, this.cuts);
      const raisedFog = new THREE.Mesh(terrain, [fogMat, fogMat]);
      raisedFog.position.y = 0.015;
      raisedFog.renderOrder = 2;
      group.add(raisedFog);
    }
  }

  /** Redraw the fog overlay for the squad's current vision. */
  drawFog(map: GameMap, vision: Vision, hideUnseen: boolean, dimOutOfSight: boolean): void {
    if (!this.fogTexture) return;
    const ctx = this.fogCanvas.getContext('2d')!;
    const img = ctx.createImageData(map.w, map.h);
    for (let tile = 0; tile < map.w * map.h; tile++) {
      let darkness = 0;
      if (hideUnseen && !vision.vis[tile]) darkness = !vision.seen[tile] ? UNEXPLORED_DARKNESS : dimOutOfSight ? OUT_OF_SIGHT_DARKNESS : 0;
      // written byte by byte: this runs over every tile each time vision changes
      img.data[tile * 4] = 6;
      img.data[tile * 4 + 1] = 7;
      img.data[tile * 4 + 2] = 10;
      img.data[tile * 4 + 3] = darkness;
    }
    ctx.putImageData(img, 0, 0);
    this.fogTexture.needsUpdate = true;
  }
}
