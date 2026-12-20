// SPDX-License-Identifier: Apache-2.0
// The pieces every part of the interface shares: the canvas, the 3D scene, the
// camera rig, sound, the minimap and the current selection.

import { MAX_AGENTS } from '#theme/content/agents.ts';
import { FORMATION } from '#theme/content/movement.ts';
import { $ } from './dom.ts';
import { Scene } from './scene.ts';
import { CameraRig } from './camera.ts';
import { Sound } from './sound.ts';
import { Minimap } from './minimap.ts';
import { settings } from './settings.ts';
import { game } from './state.ts';
import { groundTop } from './height.ts';


/** Formation spacings and the squad's size limit: the theme's. */
export const SPACINGS = FORMATION.spacings;

export const SPACING_NAMES = ['Tight', 'Normal', 'Loose'];

export const SPEEDS = [0.25, 0.5, 1, 2];

export { MAX_AGENTS };

export const selected = new Set<number>();

export const seenIncidents = new Set<number>();

/** Units already reported as down. */
export const downSeen = new Set<number>();

export const carried = new Map<number, number>();

export const history: { x: number; z: number; yaw: number; pitch: number; dist: number }[] = [];

export const canvas = $<HTMLCanvasElement>('view');

export const scene = new Scene(canvas);

export const rig = new CameraRig(64, 64);

export const sound = new Sound();

export const incidentsHeard = new Set<number>();

export const mini = new Minimap($<HTMLCanvasElement>('mini'));

/** Start-up wiring for this part of the interface; main.ts runs each part's in turn. */
export function setupStage(): void {
  // taps pass through buildings faded to show the squad
  rig.seeThrough = (x, z) => (scene.seeThroughAt(x, z) ? groundTop(game.world.map, x, z) : null);
  sound.setVolume(settings.volume / 100);
  sound.setEnabled(settings.sound);
  // browsers allow sound only once the page has been touched
  for (const ev of ['pointerdown', 'keydown'] as const) window.addEventListener(ev, () => sound.unlock(), { capture: true });
}
