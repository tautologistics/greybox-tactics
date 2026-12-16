// SPDX-License-Identifier: Apache-2.0
// Camera jumps and saved views: jumping to a spot, going back, and the three
// bookmarked views per city.

import { pushHistory, toast } from './status.ts';
import { game } from './state.ts';
import { rig, history } from './stage.ts';
import { refreshButtons } from './controls.ts';

export function jumpCameraTo(x: number, z: number, dist?: number): void {
  pushHistory();
  game.follow = false;
  rig.jumpTo(x, z, dist);
  refreshButtons();
}

export function saveView(slot: number): void {
  const state = rig.target;
  game.views[slot] = { x: state.x, z: state.z, yaw: state.yaw, pitch: state.pitch, dist: state.dist };
  syncViewBtns();
  toast(`View ${slot + 1} saved: tap V${slot + 1} to come back here, hold it to save again`);
}

export function goView(slot: number): void {
  const view = game.views[slot];
  if (!view) return saveView(slot);
  pushHistory();
  game.follow = false;
  rig.vx = rig.vz = 0;
  Object.assign(rig.target, view);
  refreshButtons();
}

export function syncViewBtns(): void {
  document.querySelectorAll<HTMLButtonElement>('.viewBtn').forEach((button) => button.classList.toggle('set', !!game.views[Number(button.dataset.v)]));
}

export function previousView(): void {
  const previous = history.pop();
  if (!previous) return toast('No earlier view');
  game.follow = false;
  rig.vx = rig.vz = 0;
  Object.assign(rig.target, previous);
  refreshButtons();
}

/** Start-up wiring for this part of the interface; main.ts runs each part's in turn. */
export function setupCameraViews(): void {
  document.querySelectorAll<HTMLButtonElement>('.viewBtn').forEach((button) => {
    const slot = Number(button.dataset.v);
    let lp = 0;
    let long = false;
    button.addEventListener('pointerdown', (event) => {
      event.stopPropagation();
      long = false;
      lp = window.setTimeout(() => {
        long = true;
        saveView(slot);
      }, 450);
    });
    const cancel = (): void => clearTimeout(lp);
    button.addEventListener('pointerup', cancel);
    button.addEventListener('pointerleave', cancel);
    button.addEventListener('pointercancel', cancel);
    button.addEventListener('click', (event) => {
      if (long) return;
      if (event.shiftKey) saveView(slot);
      else goView(slot);
    });
  });
}
