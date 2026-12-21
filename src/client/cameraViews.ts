// SPDX-License-Identifier: Apache-2.0
// Camera jumps and saved views: jumping to a spot, going back, and the three
// bookmarked views per city (keys F2 to F4; Shift saves. Their on-screen
// buttons went 2026-12-21, Chris: "I don't think they're needed").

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
  toast(`View ${slot + 1} saved: F${slot + 2} comes back here, Shift+F${slot + 2} saves again`);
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

export function previousView(): void {
  const previous = history.pop();
  if (!previous) return toast('No earlier view');
  game.follow = false;
  rig.vx = rig.vz = 0;
  Object.assign(rig.target, previous);
  refreshButtons();
}
