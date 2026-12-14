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

export function saveView(n: number): void {
  const state = rig.t;
  game.views[n] = { x: state.x, z: state.z, yaw: state.yaw, pitch: state.pitch, dist: state.dist };
  syncViewBtns();
  toast(`View ${n + 1} saved: tap V${n + 1} to come back here, hold it to save again`);
}

export function goView(n: number): void {
  const v = game.views[n];
  if (!v) return saveView(n);
  pushHistory();
  game.follow = false;
  rig.vx = rig.vz = 0;
  Object.assign(rig.t, v);
  refreshButtons();
}

export function syncViewBtns(): void {
  document.querySelectorAll<HTMLButtonElement>('.viewBtn').forEach((button) => button.classList.toggle('set', !!game.views[Number(button.dataset.v)]));
}

export function previousView(): void {
  const h = history.pop();
  if (!h) return toast('No earlier view');
  game.follow = false;
  rig.vx = rig.vz = 0;
  Object.assign(rig.t, h);
  refreshButtons();
}

/** Start-up wiring for this part of the interface; main.ts runs each part's in turn. */
export function setupCameraViews(): void {
  document.querySelectorAll<HTMLButtonElement>('.viewBtn').forEach((button) => {
    const n = Number(button.dataset.v);
    let lp = 0;
    let long = false;
    button.addEventListener('pointerdown', (event) => {
      event.stopPropagation();
      long = false;
      lp = window.setTimeout(() => {
        long = true;
        saveView(n);
      }, 450);
    });
    const cancel = (): void => clearTimeout(lp);
    button.addEventListener('pointerup', cancel);
    button.addEventListener('pointerleave', cancel);
    button.addEventListener('pointercancel', cancel);
    button.addEventListener('click', (event) => {
      if (long) return;
      if (event.shiftKey) saveView(n);
      else goView(n);
    });
  });
}
