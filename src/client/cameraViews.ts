// Camera jumps and saved views: jumping to a spot, going back, and the three
// bookmarked views per city.

import { pushHistory, toast } from './status.ts';
import { game } from './state.ts';
import { rig, history } from './stage.ts';
import { refreshButtons } from './controls.ts';

export function jump(x: number, z: number, dist?: number): void {
  pushHistory();
  game.follow = false;
  rig.jumpTo(x, z, dist);
  refreshButtons();
}

export function saveView(n: number): void {
  const t = rig.t;
  game.views[n] = { x: t.x, z: t.z, yaw: t.yaw, pitch: t.pitch, dist: t.dist };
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
  document.querySelectorAll<HTMLButtonElement>('.viewBtn').forEach((b) => b.classList.toggle('set', !!game.views[Number(b.dataset.v)]));
}

export function back(): void {
  const h = history.pop();
  if (!h) return toast('No earlier view');
  game.follow = false;
  rig.vx = rig.vz = 0;
  Object.assign(rig.t, h);
  refreshButtons();
}

/** Start-up wiring for this part of the interface; main.ts runs each part's in turn. */
export function setupCameraViews(): void {
  document.querySelectorAll<HTMLButtonElement>('.viewBtn').forEach((b) => {
    const n = Number(b.dataset.v);
    let lp = 0;
    let long = false;
    b.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      long = false;
      lp = window.setTimeout(() => {
        long = true;
        saveView(n);
      }, 450);
    });
    const cancel = (): void => clearTimeout(lp);
    b.addEventListener('pointerup', cancel);
    b.addEventListener('pointerleave', cancel);
    b.addEventListener('pointercancel', cancel);
    b.addEventListener('click', (e) => {
      if (long) return;
      if (e.shiftKey) saveView(n);
      else goView(n);
    });
  });
}
