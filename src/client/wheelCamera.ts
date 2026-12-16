// SPDX-License-Identifier: Apache-2.0
// What the mouse wheel and trackpad do to a camera rig, shared by the game view
// and the animation lab so both behave the same: plain scroll tilts (or zooms,
// per the setting), sideways scroll rotates, Shift+scroll rotates, Ctrl or
// Cmd+scroll zooms, Alt+scroll does the other of tilt and zoom.

import type { CameraRig } from './camera.ts';
import { settings } from './settings.ts';

/** Apply one wheel event to `rig`. `onPan` runs when the wheel pans the view. */
export function wheelCamera(rig: CameraRig, mouseEvent: WheelEvent, onPan?: () => void): void {
  const unit = mouseEvent.deltaMode === 1 ? 33 : mouseEvent.deltaMode === 2 ? 400 : 1;
  const dy = mouseEvent.deltaY * unit;
  const dx = mouseEvent.deltaX * unit;
  const rs = settings.invertRotate ? -1 : 1;
  const ts = settings.invertTilt ? -1 : 1;
  const zoomBy = (): void => {
    // trackpad pinch sends small deltas, a mouse notch about 100
    const tiltStep = Math.max(-0.35, Math.min(0.35, dy * (Math.abs(dy) < 40 ? 0.01 : 0.0018)));
    rig.zoomAt(mouseEvent.clientX, mouseEvent.clientY, Math.exp(tiltStep), Math.abs(dy) < 40);
  };
  if (mouseEvent.ctrlKey || mouseEvent.metaKey) {
    zoomBy();
  } else if (mouseEvent.shiftKey) {
    rig.rotate((dy || dx) * 0.003 * rs, true);
  } else if (mouseEvent.altKey) {
    // the other of zoom and tilt
    if (settings.wheelTilt) zoomBy();
    else rig.tilt(-dy * 0.0016 * ts);
  } else if (settings.wheelPan) {
    onPan?.();
    rig.panScreen(mouseEvent.clientX, mouseEvent.clientY, mouseEvent.clientX - dx, mouseEvent.clientY - dy);
  } else {
    // scroll left and right rotates; ignore a small sideways drift on a vertical scroll
    // (and the reverse) so a plain scroll does one thing
    const ax = Math.abs(dx);
    const ay = Math.abs(dy);
    if (ax > ay * 0.3) rig.rotate(dx * 0.003 * rs, true);
    if (ay > ax * 0.3) {
      // scroll up looks more from above, scroll down lowers towards a side view (inverted: the reverse)
      if (settings.wheelTilt) rig.tilt(-dy * 0.0016 * ts);
      else zoomBy();
    }
  }
}
