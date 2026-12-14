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
    puck.addEventListener('pointerdown', (e) => {
      id = e.pointerId;
      lx = e.clientX;
      ly = e.clientY;
      moved = 0;
      puck.setPointerCapture(id);
      e.preventDefault();
    });
    puck.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      const dx = e.clientX - lx;
      const dy = e.clientY - ly;
      lx = e.clientX;
      ly = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      rig.rotate(-dx * 0.014, true);
      rig.tilt(-dy * 0.012, true);
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerId !== id) return;
      id = -1;
      if (moved < 6) {
        // tap: toggle between top-down and isometric
        rig.t.pitch = rig.t.pitch > (PITCH_MAX + PITCH_ISO) / 2 ? PITCH_ISO : PITCH_MAX;
      }
    };
    puck.addEventListener('pointerup', end);
    puck.addEventListener('pointercancel', end);
  }
  // ------------------------------------------------------------ minimap input

  {
    const el = $('mini');
    let down = false;
    const go = (e: PointerEvent, first: boolean): void => {
      const [x, z] = mini.toWorld(e.clientX, e.clientY);
      if (first) pushHistory();
      game.follow = false;
      rig.vx = rig.vz = 0;
      rig.t.x = x;
      rig.t.z = z;
      if (!first) {
        rig.c.x = rig.t.x;
        rig.c.z = rig.t.z;
      }
    };
    el.addEventListener('pointerdown', (e) => {
      down = true;
      el.setPointerCapture(e.pointerId);
      go(e, true);
      refreshButtons();
      e.preventDefault();
    });
    el.addEventListener('pointermove', (e) => down && go(e, false));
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
