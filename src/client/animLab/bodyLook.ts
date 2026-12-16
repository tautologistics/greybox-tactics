// SPDX-License-Identifier: Apache-2.0
// Spike (2026-12-16): which look every figure (lab and game) is drawn with,
// and the model the player loaded for the "Your model" look. The look is kept
// in this browser; a loaded model lives only until the page is closed (it
// never leaves the player's computer).

import type * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { type BodyLook, type ModelSize, FIGURE_HEIGHT, findBones, measureModel } from './skinnedBody.ts';

const STORE_KEY = 'greybox.bodyLook.v1';

function loadLook(): BodyLook {
  try {
    const saved = localStorage.getItem(STORE_KEY);
    if (saved === 'sticks' || saved === 'skeleton' || saved === 'standin' || saved === 'custom') return saved;
  } catch {
    // no storage (tests, private windows)
  }
  return 'sticks';
}

/** The look in force, the player's model if any, and a count that goes up on
 *  every change so each figure knows to rebuild. */
export const bodyLook: { look: BodyLook; model: THREE.Object3D | null; modelName: string; modelSize: ModelSize | null; version: number } = {
  look: loadLook(),
  model: null,
  modelName: '',
  modelSize: null,
  version: 1,
};

/** The look figures actually take: "Your model" with none loaded is the stand-in. */
export function lookInForce(): BodyLook {
  return bodyLook.look === 'custom' && !bodyLook.model ? 'standin' : bodyLook.look;
}

export function setBodyLook(look: BodyLook): void {
  bodyLook.look = look;
  bodyLook.version++;
  try {
    localStorage.setItem(STORE_KEY, look);
  } catch {
    // no storage
  }
}

/** Use this model for "Your model"; returns the bones it lacks (empty: taken). */
export function setBodyModel(model: THREE.Object3D, name: string): string[] {
  const { missing } = findBones(model);
  if (missing.length) return missing;
  bodyLook.model = model;
  bodyLook.modelName = name;
  bodyLook.modelSize = measureModel(model);
  setBodyLook('custom');
  return [];
}

/** How the loaded model is fitted, for the player to judge it by: "1.79 m,
 *  drawn 1.88 m tall with legs stretched 15% (figure 1.80)". */
export function sizeNote(size: ModelSize): string {
  const pct = (factor: number): string => `${factor >= 1 ? '' : '-'}${Math.abs(Math.round((factor - 1) * 100))}%`;
  const legs = Math.abs(size.thighStretch - size.shinStretch) < 0.02 ? `legs stretched ${pct((size.thighStretch + size.shinStretch) / 2)}` : `thighs stretched ${pct(size.thighStretch)}, shins ${pct(size.shinStretch)}`;
  return `${size.ownHeight.toFixed(2)} m, drawn ${size.drawnHeight.toFixed(2)} m tall with ${legs} (figure ${FIGURE_HEIGHT.toFixed(2)})`;
}

/** Read a .glb the player picked and use it for "Your model" (the game's
 *  Settings and the lab both offer this); the answer is a note to show them. */
export async function loadBodyModelFile(file: File): Promise<string> {
  try {
    // meshopt-compressed files (gltf-transform optimize's default) read too
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await file.arrayBuffer(), '');
    const missing = setBodyModel(gltf.scene, file.name);
    if (missing.length) return `${file.name} lacks these bones: ${missing.join(', ')}`;
    return `Figures now drawn with ${file.name}: ${sizeNote(bodyLook.modelSize!)}`;
  } catch (error) {
    return `Couldn't read ${file.name}: ${(error as Error).message}`;
  }
}
