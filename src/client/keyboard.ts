// SPDX-License-Identifier: Apache-2.0
// Keyboard shortcuts and keyboard camera movement.

import { rig, selected, SPACINGS, SPACING_NAMES, canvas, SPEEDS } from './stage.ts';
import { settings, saveSettings } from './settings.ts';
import { game } from './state.ts';
import { saveView, goView, previousView } from './cameraViews.ts';
import { $ } from './dom.ts';

/** Edge scrolling starts this close to a screen edge (px). */
const EDGE_MARGIN_PX = 14;
import { SUBGROUPS } from './groups.ts';
import { setSubgroup, pickGroup, agentList, setSelection, toggleSelected, withGroup, focusSelection, subgroup } from './selection.ts';
import { toast, jumpToAlert, makeEvent } from './status.ts';
import type { Formation } from '../sim/index.ts';
import { refreshButtons, setPaused, setSpeed, setRoute } from './controls.ts';
import { toggleHold, stopSelected, takeCoverSelected, tacticSelected, setStance, armDuty, armPlan, armHoldPoint, armThrow, detonateCharges, togglePace, lassoButton } from './orders.ts';
import { exitSelected } from './boarding.ts';
import { STANCES } from '#theme/content/combat.ts';
import { EVENT_KINDS } from '#theme/content/events.ts';
import { jumpToObjective } from './missionHud.ts';
import { openSheet, closeSheets } from './sheets.ts';
import { syncRange } from './worldSetup.ts';
import { endFacing } from './pointerInput.ts';


export const held = new Set<string>();

export const keyTaps = new Map<string, number>();

export function keyboardCamera(dt: number): void {
  const pan = rig.target.dist * 1.1 * dt;
  let right = 0;
  let forward = 0;
  if (held.has('KeyW') || held.has('ArrowUp')) forward += pan;
  if (held.has('KeyS') || held.has('ArrowDown')) forward -= pan;
  if (held.has('KeyA') || held.has('ArrowLeft')) right -= pan;
  if (held.has('KeyD') || held.has('ArrowRight')) right += pan;
  if (settings.edge && game.mouseIn && game.mode === 'none') {
    const margin = EDGE_MARGIN_PX;
    if (game.mouseX < margin) right -= pan;
    if (game.mouseX > rig.w - margin) right += pan;
    if (game.mouseY < margin) forward += pan;
    if (game.mouseY > rig.h - margin) forward -= pan;
  }
  if (right || forward) {
    game.follow = false;
    rig.vx = rig.vz = 0;
    rig.panRelative(right, forward);
  }
  if (held.has('KeyQ')) rig.rotate(1.8 * dt);
  if (held.has('KeyE')) rig.rotate(-1.8 * dt);
  if (held.has('KeyR')) rig.tilt(1.2 * dt);
  if (held.has('KeyF')) rig.tilt(-1.2 * dt);
}

/** Start-up wiring for this part of the interface; main.ts runs each part's in turn. */
export function setupKeyboard(): void {
  window.addEventListener('keydown', (event) => {
    const tgt = event.target as HTMLElement;
    if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'SELECT')) return;
    if (game.lab) return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    game.ctrlHeld = event.key === 'Control' || event.ctrlKey;
    if (event.metaKey || event.ctrlKey) return;
    held.add(event.code);
    if (event.repeat) return;
    const fv = ['F2', 'F3', 'F4'].indexOf(event.key);
    if (fv >= 0) {
      if (event.shiftKey) saveView(fv);
      else goView(fv);
      event.preventDefault();
      return;
    }
    const digit = /^Digit(\d)$/.exec(event.code);
    if (digit && event.altKey) {
      // Alt+1..4 selects a subgroup (twice: look at it); Alt+Shift+1..4 puts the selection in it, Alt+Shift+0 takes it out
      const slot = Number(digit[1]);
      if (event.shiftKey && selected.size && slot <= SUBGROUPS) {
        const ids = [...selected];
        setSubgroup(ids, slot);
        toast(slot ? `Subgroup ${slot}: ${ids.length} agent${ids.length > 1 ? 's' : ''}` : 'Subgroup cleared');
      } else if (slot >= 1 && slot <= SUBGROUPS) pickGroup(slot);
      event.preventDefault();
      return;
    }
    if (digit) {
      const slot = Number(digit[1]);
      const ids = agentList();
      const now = performance.now();
      const last = keyTaps.get(event.code) ?? 0;
      keyTaps.set(event.code, now);
      if (slot === 0) setSelection(ids);
      else if (ids[slot - 1] !== undefined) {
        if (event.shiftKey) toggleSelected(ids[slot - 1]);
        else setSelection(withGroup(ids[slot - 1]));
      }
      if (now - last < 350) focusSelection();
      event.preventDefault();
      return;
    }
    if (key === 'u' && selected.size) {
      // put the selection in the next subgroup (none -> 1 -> ... -> 4 -> none)
      const ids = [...selected];
      const group = ((subgroup.get(ids[0]) ?? 0) + 1) % (SUBGROUPS + 1);
      setSubgroup(ids, group);
      toast(group ? `Subgroup ${group}: ${ids.length} agent${ids.length > 1 ? 's' : ''}` : 'Subgroup cleared');
      return;
    }
    // Shift+X, Shift+C and Shift+V arm a frag, smoke or flashbang: plain X, C and V are already
    // Wedge, Column and Box, and every letter is taken
    if (event.shiftKey && (key === 'x' || key === 'c' || key === 'v')) {
      armThrow(key === 'x' ? 1 : key === 'c' ? 2 : 3);
      return;
    }
    // Shift+Z a sticky bomb, Shift+B and Shift+N a timed or remote charge, Shift+M sets off
    // the remote charges
    if (event.shiftKey && (key === 'z' || key === 'b' || key === 'n')) {
      armThrow(key === 'z' ? 4 : key === 'b' ? 5 : 6);
      return;
    }
    // Shift+K switches the selection between walking and running (K cycles stance)
    if (event.shiftKey && key === 'k') {
      togglePace();
      return;
    }
    if (event.shiftKey && key === 't') {
      takeCoverSelected();
      return;
    }
    // Shift+G advance, Shift+Y fall back, Shift+L flank
    if (event.shiftKey && (key === 'g' || key === 'y' || key === 'l')) {
      tacticSelected(key === 'g' ? 1 : key === 'y' ? 2 : 3);
      return;
    }
    if (event.shiftKey && key === 'm') {
      detonateCharges();
      return;
    }
    // Shift+J a tripwire mine
    if (event.shiftKey && key === 'j') {
      armThrow(7);
      return;
    }
    // Shift+H the shock lasso (or let go)
    if (event.shiftKey && key === 'h') {
      lassoButton();
      return;
    }
    const forms: Record<string, Formation> = { z: 'line', x: 'wedge', c: 'column', v: 'box', b: 'spread' };
    if (forms[key]) {
      game.formation = forms[key];
      refreshButtons();
      toast(`Formation: ${game.formation}`);
      return;
    }
    switch (key) {
      case 'g':
        game.spacingIdx = (game.spacingIdx + 1) % SPACINGS.length;
        refreshButtons();
        toast(`Spacing: ${SPACING_NAMES[game.spacingIdx]}`);
        break;
      case 't':
        $('togetherBtn').click();
        break;
      case 'h':
        if (event.shiftKey) toggleHold();
        else stopSelected();
        break;
      case 'i':
        exitSelected();
        break;
      case ' ':
        // tap Space to focus; hold Space and drag to pan (focus happens on release if no drag)
        game.spaceHeld = true;
        game.spacePanned = false;
        canvas.style.cursor = 'grab';
        event.preventDefault();
        break;
      case 'l':
        $('followBtn').click();
        break;
      case 'j':
        jumpToAlert();
        break;
      case 'k':
        setStance((game.stance + 1) % STANCES.length);
        break;
      case 'n': {
        // test event under the mouse, cycling through the kinds
        const point = game.mouseIn ? rig.groundAt(game.mouseX, game.mouseY) : null;
        makeEvent(game.testKind, point ? point.x : rig.target.x, point ? point.z : rig.target.z);
        game.testKind = (game.testKind + 1) % EVENT_KINDS.length;
        break;
      }
      case 'Backspace':
        previousView();
        event.preventDefault();
        break;
      case 'p':
        setPaused(!game.paused);
        break;
      case ',':
        setSpeed(SPEEDS[Math.max(0, SPEEDS.indexOf(game.speed) - 1)]);
        toast(`Speed ${game.speed}×`);
        break;
      case '.':
        setSpeed(SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(game.speed) + 1)]);
        toast(`Speed ${game.speed}×`);
        break;
      case 'm':
        jumpToObjective();
        break;
      case 'o':
        settings.ortho = !settings.ortho;
        rig.useOrtho = settings.ortho;
        saveSettings();
        toast(settings.ortho ? 'Orthographic camera' : 'Perspective camera');
        break;
      case '?':
        openSheet('helpSheet');
        break;
      case 'y':
        // Fire here -> Guard -> Patrol -> off
        armDuty(game.dutyArmed === 3 ? 3 : game.dutyArmed + 1);
        break;
      case 'Escape':
        if (document.querySelector('.sheet.open')) closeSheets();
        else if (game.rangeArm) {
          game.rangeArm = null;
          syncRange();
        } else if (game.holdPtArmed) armHoldPoint();
        else if (game.dutyArmed) armDuty(game.dutyArmed);
        else if (game.planArmed) armPlan(game.planArmed);
        else if (game.throwArmed) armThrow(game.throwArmed);
        else if (game.lassoArmed) lassoButton();
        else if (game.mode === 'facing') {
          endFacing(0, 0, false);
          game.mode = 'none';
        } else if (game.routeArmed) {
          setRoute(false);
        } else {
          selected.clear();
          game.follow = false;
          refreshButtons();
        }
        break;
      case '+':
      case '=':
        rig.zoomAt(rig.w / 2, rig.h / 2, 0.75);
        break;
      case '-':
      case '_':
        rig.zoomAt(rig.w / 2, rig.h / 2, 1 / 0.75);
        break;
    }
  });
  window.addEventListener('keyup', (event) => {
    held.delete(event.code);
    if (event.key === 'Control' || !event.ctrlKey) game.ctrlHeld = false;
    if (event.code === 'Space' && game.spaceHeld) {
      game.spaceHeld = false;
      if (game.mode !== 'pan') canvas.style.cursor = '';
      if (!game.spacePanned) focusSelection();
    }
  });
  window.addEventListener('blur', () => {
    held.clear();
    game.spaceHeld = false;
    game.ctrlHeld = false;
    canvas.style.cursor = '';
  });
}
