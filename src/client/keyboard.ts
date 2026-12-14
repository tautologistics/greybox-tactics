// Keyboard shortcuts and keyboard camera movement.

import { rig, selected, SPACINGS, SPACING_NAMES, canvas, SPEEDS } from './stage.ts';
import { settings, saveSettings } from './settings.ts';
import { game } from './state.ts';
import { saveView, goView, previousView } from './cameraViews.ts';
import { $ } from './dom.ts';
import { SUBGROUPS } from './groups.ts';
import { setSubgroup, pickGroup, agentList, setSelection, toggleSelected, withGroup, focusSelection, subgroup } from './selection.ts';
import { toast, jumpToAlert, makeEvent } from './status.ts';
import type { Formation } from '../sim/index.ts';
import { refreshButtons, setPaused, setSpeed, setRoute } from './controls.ts';
import { toggleHold, stopSelected, setStance, armDuty, armHoldPoint } from './orders.ts';
import { exitSelected } from './boarding.ts';
import { STANCES } from '../content/combat.ts';
import { EVENT_KINDS } from '../content/events.ts';
import { jumpToObjective } from './missionHud.ts';
import { openSheet, closeSheets } from './sheets.ts';
import { syncRange } from './worldSetup.ts';
import { endFacing } from './pointerInput.ts';


export const held = new Set<string>();

export const keyTaps = new Map<string, number>();

export function keyboardCamera(dt: number): void {
  const pan = rig.t.dist * 1.1 * dt;
  let r = 0;
  let f = 0;
  if (held.has('KeyW') || held.has('ArrowUp')) f += pan;
  if (held.has('KeyS') || held.has('ArrowDown')) f -= pan;
  if (held.has('KeyA') || held.has('ArrowLeft')) r -= pan;
  if (held.has('KeyD') || held.has('ArrowRight')) r += pan;
  if (settings.edge && game.mouseIn && game.mode === 'none') {
    const m = 14;
    if (game.mouseX < m) r -= pan;
    if (game.mouseX > rig.w - m) r += pan;
    if (game.mouseY < m) f += pan;
    if (game.mouseY > rig.h - m) f -= pan;
  }
  if (r || f) {
    game.follow = false;
    rig.vx = rig.vz = 0;
    rig.panRelative(r, f);
  }
  if (held.has('KeyQ')) rig.rotate(1.8 * dt);
  if (held.has('KeyE')) rig.rotate(-1.8 * dt);
  if (held.has('KeyR')) rig.tilt(1.2 * dt);
  if (held.has('KeyF')) rig.tilt(-1.2 * dt);
}

/** Start-up wiring for this part of the interface; main.ts runs each part's in turn. */
export function setupKeyboard(): void {
  window.addEventListener('keydown', (e) => {
    const tgt = e.target as HTMLElement;
    if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'SELECT')) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    game.ctrlHeld = e.key === 'Control' || e.ctrlKey;
    if (e.metaKey || e.ctrlKey) return;
    held.add(e.code);
    if (e.repeat) return;
    const fv = ['F2', 'F3', 'F4'].indexOf(e.key);
    if (fv >= 0) {
      if (e.shiftKey) saveView(fv);
      else goView(fv);
      e.preventDefault();
      return;
    }
    const digit = /^Digit(\d)$/.exec(e.code);
    if (digit && e.altKey) {
      // Alt+1..4 selects a subgroup (twice: look at it); Alt+Shift+1..4 puts the selection in it, Alt+Shift+0 takes it out
      const n = Number(digit[1]);
      if (e.shiftKey && selected.size && n <= SUBGROUPS) {
        const ids = [...selected];
        setSubgroup(ids, n);
        toast(n ? `Subgroup ${n}: ${ids.length} agent${ids.length > 1 ? 's' : ''}` : 'Subgroup cleared');
      } else if (n >= 1 && n <= SUBGROUPS) pickGroup(n);
      e.preventDefault();
      return;
    }
    if (digit) {
      const n = Number(digit[1]);
      const ids = agentList();
      const now = performance.now();
      const last = keyTaps.get(e.code) ?? 0;
      keyTaps.set(e.code, now);
      if (n === 0) setSelection(ids);
      else if (ids[n - 1] !== undefined) {
        if (e.shiftKey) toggleSelected(ids[n - 1]);
        else setSelection(withGroup(ids[n - 1]));
      }
      if (now - last < 350) focusSelection();
      e.preventDefault();
      return;
    }
    if (k === 'u' && selected.size) {
      // put the selection in the next subgroup (none -> 1 -> ... -> 4 -> none)
      const ids = [...selected];
      const g = ((subgroup.get(ids[0]) ?? 0) + 1) % (SUBGROUPS + 1);
      setSubgroup(ids, g);
      toast(g ? `Subgroup ${g}: ${ids.length} agent${ids.length > 1 ? 's' : ''}` : 'Subgroup cleared');
      return;
    }
    const forms: Record<string, Formation> = { z: 'line', x: 'wedge', c: 'column', v: 'box', b: 'spread' };
    if (forms[k]) {
      game.formation = forms[k];
      refreshButtons();
      toast(`Formation: ${game.formation}`);
      return;
    }
    switch (k) {
      case 'g':
        game.spacingIdx = (game.spacingIdx + 1) % SPACINGS.length;
        refreshButtons();
        toast(`Spacing: ${SPACING_NAMES[game.spacingIdx]}`);
        break;
      case 't':
        $('togetherBtn').click();
        break;
      case 'h':
        if (e.shiftKey) toggleHold();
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
        e.preventDefault();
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
        makeEvent(game.testKind, point ? point.x : rig.t.x, point ? point.z : rig.t.z);
        game.testKind = (game.testKind + 1) % EVENT_KINDS.length;
        break;
      }
      case 'Backspace':
        previousView();
        e.preventDefault();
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
  window.addEventListener('keyup', (e) => {
    held.delete(e.code);
    if (e.key === 'Control' || !e.ctrlKey) game.ctrlHeld = false;
    if (e.code === 'Space' && game.spaceHeld) {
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
