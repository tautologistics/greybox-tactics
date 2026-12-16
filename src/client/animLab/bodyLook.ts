// SPDX-License-Identifier: Apache-2.0
// Spike (2026-12-16): which look every figure (lab and game) is drawn with,
// and the model the player loaded for the "Your model" look. The look is kept
// in this browser; a loaded model lives only until the page is closed (it
// never leaves the player's computer).

import type * as THREE from 'three';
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

/** The loaded model's size against the figure, for the player to judge it by:
 *  "1.74 m tall (figure 1.80), thigh 48% of the leg (figure 50%)". */
export function sizeNote(size: ModelSize): string {
  return `${size.height.toFixed(2)} m tall (figure ${FIGURE_HEIGHT.toFixed(2)}), thigh ${Math.round(size.thighShare * 100)}% of the leg (figure 50%)`;
}
