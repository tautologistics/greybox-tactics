// SPDX-License-Identifier: Apache-2.0
// The ground: streets, pavements and park grass as one map-sized texture, a faint tile grid,
// and the fog overlay, a map-sized dark texture just above the ground that blacks out
// unexplored tiles and dims explored ones the squad can't see right now.
// One texel per tile keeps both textures tiny and cheap to redraw when vision changes.

import * as THREE from 'three';
import { CITY_COLOURS } from '#theme/look/city.ts';
import { isRoad, type GameMap, type Vision } from '../../sim/index.ts';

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

export class Ground {
  private fogCanvas = document.createElement('canvas');
  private fogTexture: THREE.CanvasTexture | null = null;

  /** Make the ground, grid and fog overlay for a new map. */
  build(map: GameMap, group: THREE.Group): void {
    group.add(mapPlane(map, new THREE.MeshLambertMaterial({ map: groundTexture(map) }), 0));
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
    const fog = mapPlane(map, new THREE.MeshBasicMaterial({ map: this.fogTexture, transparent: true, depthWrite: false }), 0.015);
    fog.renderOrder = 2;
    group.add(fog);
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
