// SPDX-License-Identifier: Apache-2.0
// Small things every part of the 3D view shares: unit conversion, the state the parts read
// (current world, fog mode, camera orientation), scratch maths objects, and mesh helpers.

import * as THREE from 'three';
import type { World } from '../../sim/index.ts';
import type { FogMode } from '../visibility.ts';

/** Sim millimetres to scene metres: sim x maps to scene x, sim y to scene z. */
export function mm(millimetres: number): number {
  return millimetres / 1000;
}

/** The selection colour, and the colour of a hold point or a held agent. */
export const ACCENT = 0x1fb6ff;
export const HOLD = 0xffb020;
/** Height of an agent's (and every fighter's) body, in metres. */
export const FIGURE_HEIGHT = 0.9;

/**
 * What every view part reads each frame. The Scene owns one and hands the same object to
 * every part, so a new world, a fog mode switch or a camera turn reaches all of them at once.
 */
export interface ViewState {
  scene: THREE.Scene;
  world: World;
  fogMode: FogMode;
  /** The camera's orientation, for things that face the screen (bars, marks, flashes). */
  cameraQuat: THREE.Quaternion;
  cameraRight: THREE.Vector3;
  cameraUp: THREE.Vector3;
}

/**
 * Reusable maths objects. Building matrices for thousands of instances a frame would
 * otherwise allocate thousands of objects a frame; everything here runs on one thread, so
 * one shared set is safe as long as no caller holds a value across another call.
 */
export const scratch = {
  matrix: new THREE.Matrix4(),
  quat: new THREE.Quaternion(),
  quat2: new THREE.Quaternion(),
  scale: new THREE.Vector3(),
  pos: new THREE.Vector3(),
  vec: new THREE.Vector3(),
  color: new THREE.Color(),
  euler: new THREE.Euler(),
};

export const Z_AXIS = new THREE.Vector3(0, 0, 1);
export const ZERO_SCALE = new THREE.Vector3(0, 0, 0);
export const UNIT_SCALE = new THREE.Vector3(1, 1, 1);

/** A flat ring on the ground, drawn over everything so it never hides under a roof edge. */
export function groundRing(inner: number, outer: number, color: number, opacity = 1): THREE.Mesh {
  const geo = new THREE.RingGeometry(inner, outer, 32);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false });
  const ring = new THREE.Mesh(geo, mat);
  ring.renderOrder = 10;
  return ring;
}

/** An instanced mesh with nothing drawn yet. Instances move all over the map, so a bounding
 *  sphere computed from the first ones would wrongly cull the rest: culling is off. */
export function emptyInstances(geo: THREE.BufferGeometry, mat: THREE.Material, capacity: number): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, capacity);
  mesh.count = 0;
  mesh.frustumCulled = false;
  return mesh;
}

/** Tell three.js an instanced mesh's matrices (and colours, if any) changed. */
export function markInstancesChanged(mesh: THREE.InstancedMesh): void {
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

/** Remove a mesh from its parent and free its geometry and material. */
export function disposeMesh(mesh: THREE.Mesh | THREE.InstancedMesh | null): void {
  if (!mesh) return;
  mesh.parent?.remove(mesh);
  mesh.geometry.dispose();
  const mat = mesh.material as THREE.Material | THREE.Material[];
  if (Array.isArray(mat)) mat.forEach((material) => material.dispose());
  else mat.dispose();
}

/** Free everything under an object (geometries, materials and their textures). */
export function disposeTree(root: THREE.Object3D): void {
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((material) => material.dispose());
    else if (mat) {
      const textured = mat as THREE.MeshLambertMaterial;
      if (textured.map) textured.map.dispose();
      mat.dispose();
    }
  });
}

/** Merge geometries into one non-indexed geometry (positions and normals only), so a shape
 *  built from several boxes still draws as one instance. */
export function mergeGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  for (const geometry of geos) {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    positions.push(...(flat.getAttribute('position').array as Float32Array));
    normals.push(...(flat.getAttribute('normal').array as Float32Array));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return out;
}

/** Ease 0..1 with a smooth start and end. */
export function smoothstep(fraction: number): number {
  return fraction * fraction * (3 - 2 * fraction);
}
