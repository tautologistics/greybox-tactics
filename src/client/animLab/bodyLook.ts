// SPDX-License-Identifier: Apache-2.0
// Spike (2026-12-16): which look every figure (lab and game) is drawn with,
// and the model the player loaded for the "Your model" look. The look is kept
// in this browser; a loaded model lives only until the page is closed (it
// never leaves the player's computer).

import type * as THREE from 'three';
import { type BodyLook, findBones } from './skinnedBody.ts';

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
export const bodyLook: { look: BodyLook; model: THREE.Object3D | null; modelName: string; version: number } = {
  look: loadLook(),
  model: null,
  modelName: '',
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
  setBodyLook('custom');
  return [];
}
