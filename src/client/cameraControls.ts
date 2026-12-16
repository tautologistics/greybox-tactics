// SPDX-License-Identifier: Apache-2.0
// Camera controls outside the 3D view: the on-screen camera puck and dragging
// or tapping on the minimap.

import { $ } from './dom.ts';
import { rig, mini } from './stage.ts';
import { PITCH_MAX, PITCH_ISO } from './camera.ts';
import { pushHistory } from './status.ts';
import { game } from './state.ts';
import { refreshButtons } from './controls.ts';

/** Start-up wiring for this part of the interface; main.ts runs each part's in turn. */
export function setupCameraControls(): void {
  // ------------------------------------------------------------ camera puck

  {
    const puck = $('puck');
    let id = -1;
    let lx = 0;
    let ly = 0;
    let moved = 0;
    puck.addEventListener('pointerdown', (event) => {
      id = event.pointerId;
      lx = event.clientX;
      ly = event.clientY;
      moved = 0;
      puck.setPointerCapture(id);
      event.preventDefault();
    });
    puck.addEventListener('pointermove', (event) => {
      if (event.pointerId !== id) return;
      const dx = event.clientX - lx;
      const dy = event.clientY - ly;
      lx = event.clientX;
      ly = event.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      rig.rotate(-dx * 0.014, true);
      rig.tilt(-dy * 0.012, true);
    });
    const end = (event: PointerEvent): void => {
      if (event.pointerId !== id) return;
      id = -1;
      if (moved < 6) {
        // tap: toggle between top-down and isometric
        rig.target.pitch = rig.target.pitch > (PITCH_MAX + PITCH_ISO) / 2 ? PITCH_ISO : PITCH_MAX;
      }
    };
    puck.addEventListener('pointerup', end);
    puck.addEventListener('pointercancel', end);
  }
  // ------------------------------------------------------------ minimap input

  {
    const el = $('mini');
    let down = false;
    const go = (event: PointerEvent, first: boolean): void => {
      const [x, z] = mini.toWorld(event.clientX, event.clientY);
      if (first) pushHistory();
      game.follow = false;
      rig.vx = rig.vz = 0;
      rig.target.x = x;
      rig.target.z = z;
      if (!first) {
        rig.current.x = rig.target.x;
        rig.current.z = rig.target.z;
      }
    };
    el.addEventListener('pointerdown', (event) => {
      down = true;
      el.setPointerCapture(event.pointerId);
      go(event, true);
      refreshButtons();
      event.preventDefault();
    });
    el.addEventListener('pointermove', (event) => down && go(event, false));
    const up = (): void => {
      down = false;
      game.miniHeld = false;
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    // a turning minimap stays still while dragged, so the point under the finger holds
    el.addEventListener('pointerdown', () => (game.miniHeld = true), { capture: true });
  }
}
