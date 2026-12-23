// SPDX-License-Identifier: Apache-2.0
// The HUD's own controls: formation buttons, the squad chips (tap, drag,
// subgroup and weapon), pause and speed, and the row of order buttons.

import { type Formation, unitById, FORMATIONS, slotOffsets } from '../sim/index.ts';
import { $ } from './dom.ts';
import { selected, canvas, scene, SPACING_NAMES, rig, SPACINGS } from './stage.ts';
import { orderAt, inMap, previewFor, orderMove, syncHoldBtn, stopSelected, takeCoverSelected, tacticSelected, armPlan, toggleHold, armHoldPoint, setStance, setNerve, armDuty, armThrow, grenadesLeft, detonateCharges, lassoButton, lassosLeft, selectedHolder, selectionWalks, togglePace } from './orders.ts';
import { game } from './state.ts';
import { toast, jumpToAlert } from './status.ts';
import { eyeButton } from './eyesOn.ts';
import { agentList, toggleSelected, setSelection, withGroup, focusSelection, setSubgroup, subgroup, refreshSubgroups } from './selection.ts';
import { AGENT_BUILDS } from '#theme/content/agents.ts';
import { SUBGROUPS } from './groups.ts';
import { sizeMinimap } from './settingsSheet.ts';
import { syncRange } from './worldSetup.ts';
import { previousView } from './cameraViews.ts';
import { exitSelected } from './boarding.ts';
import { PITCH_MAX, PITCH_ISO } from './camera.ts';


export const formIcons: Record<Formation, string> = {} as Record<Formation, string>;

export const formRow = $('formRow');

export const formKeys: Record<Formation, string> = { line: 'Z', wedge: 'X', column: 'C', box: 'V', spread: 'B' };

export const chipTaps = new Map<number, number>();

/** Run fn with only this agent selected, then put the selection back. */
export function asOnly<T>(id: number, fn: () => T): T {
  const was = [...selected];
  selected.clear();
  selected.add(id);
  try {
    return fn();
  } finally {
    selected.clear();
    for (const previousId of was) selected.add(previousId);
  }
}

/**
 * Drag an agent's button onto the map to send just that agent there (or at an
 * enemy, car or body there, as a tap would), leaving the selection as it was.
 * A ghost of the button follows the pointer with the route previewed under it.
 */
export function chipDrag(event: PointerEvent, id: number, chip: HTMLElement, started: () => void): void {
  const x0 = event.clientX;
  const y0 = event.clientY;
  let ghost: HTMLDivElement | null = null;
  const overMap = (x: number, y: number): boolean => document.elementFromPoint(x, y) === canvas;
  const move = (ev: PointerEvent): void => {
    if (ev.pointerId !== event.pointerId) return;
    if (!ghost) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 14) return;
      started();
      ghost = document.createElement('div');
      ghost.className = 'chipGhost';
      ghost.textContent = chip.textContent?.replace(/\D.*$/, '') || '?';
      document.body.appendChild(ghost);
    }
    ghost.style.left = `${ev.clientX}px`;
    ghost.style.top = `${ev.clientY}px`;
    const ground = overMap(ev.clientX, ev.clientY) ? orderAt(ev.clientX, ev.clientY) : null;
    const unit = unitById(game.world, id);
    if (ground && inMap(ground.x, ground.z) && unit && unit.hp > 0) scene.setPreview(asOnly(id, () => previewFor(ground.x, ground.z)), false);
    else scene.setPreview(null, false);
  };
  const up = (ev: PointerEvent): void => {
    if (ev.pointerId !== event.pointerId) return;
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', up);
    document.removeEventListener('pointercancel', up);
    if (!ghost) return;
    ghost.remove();
    scene.setPreview(null, false);
    // the click that follows the release is the drag's, not a tap
    const swallow = (clickEvent: Event): void => clickEvent.stopImmediatePropagation();
    chip.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => chip.removeEventListener('click', swallow, { capture: true }), 60);
    const unit = unitById(game.world, id);
    if (ev.type === 'pointercancel' || !overMap(ev.clientX, ev.clientY)) return;
    if (!unit || unit.hp <= 0) return toast('That agent is down');
    const ground = orderAt(ev.clientX, ev.clientY);
    if (!ground || !inMap(ground.x, ground.z)) return;
    asOnly(id, () => orderMove(ground.x, ground.z));
    refreshButtons();
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
  document.addEventListener('pointercancel', up);
}

export function buildSquadChips(): void {
  const row = $('squadRow');
  row.innerHTML = '';
  agentList().forEach((id, i) => {
    const button = document.createElement('button');
    button.className = 'chip agentChip';
    button.dataset.id = String(id);
    button.textContent = String(i + 1);
    const role = AGENT_BUILDS[unitById(game.world, id)?.build ?? -1]?.label;
    button.title = `Agent ${i + 1}${role ? `, ${role}` : ''} (${i + 1 <= 9 ? i + 1 : ''})`;
    let lp = 0;
    let longFired = false;
    button.addEventListener('pointerdown', (event) => {
      longFired = false;
      lp = window.setTimeout(() => {
        longFired = true;
        toggleSelected(id);
      }, 420);
      event.stopPropagation();
      chipDrag(event, id, button, () => {
        clearTimeout(lp);
        longFired = true; // a drag is not a tap
      });
    });
    const cancel = (): void => clearTimeout(lp);
    button.addEventListener('pointerleave', cancel);
    button.addEventListener('pointercancel', cancel);
    button.addEventListener('pointerup', cancel);
    button.addEventListener('click', (event) => {
      if (longFired) return;
      if (event.shiftKey || event.ctrlKey || event.metaKey) return toggleSelected(id);
      const now = performance.now();
      const last = chipTaps.get(id) ?? 0;
      chipTaps.set(id, now);
      setSelection(withGroup(id));
      if (now - last < 350) focusSelection();
    });
    const wrap = document.createElement('span');
    wrap.className = 'chipWrap';
    const sg = document.createElement('button');
    sg.className = 'sgBtn';
    sg.dataset.id = String(id);
    sg.addEventListener('pointerdown', (event) => event.stopPropagation());
    sg.addEventListener('click', (event) => {
      event.stopPropagation();
      setSubgroup([id], ((subgroup.get(id) ?? 0) + 1) % (SUBGROUPS + 1));
    });
    wrap.append(button, sg);
    const column = document.createElement('span');
    column.className = 'chipCol';
    column.append(eyeButton(id), wrap);
    row.appendChild(column);
  });
  const all = document.createElement('button');
  all.className = 'chip';
  all.id = 'allChip';
  all.textContent = 'All';
  all.title = 'Select all agents (0)';
  let lastAll = 0;
  all.addEventListener('click', () => {
    const now = performance.now();
    setSelection(agentList());
    if (now - lastAll < 350) focusSelection();
    lastAll = now;
  });
  row.appendChild(all);
  const bar = document.createElement('span');
  bar.id = 'groupBar';
  row.appendChild(bar);
  refreshSubgroups();
}

export function syncExitBtn(): void {
  const rides = [...selected].map((id) => unitById(game.world, id)?.ride ?? 0).filter((ride) => ride);
  const label = !rides.length ? '' : rides.every((ride) => ride < 0) ? 'Get off' : 'Exit car';
  if (label !== game.exitShown) {
    game.exitShown = label;
    $('exitBtn').hidden = !label;
    if (label) $('exitBtn').textContent = label;
  }
}

export function refreshButtons(): void {
  document.querySelectorAll<HTMLButtonElement>('#formRow button').forEach((button) =>
    button.classList.toggle('on', button.dataset.form === game.formation),
  );
  document.querySelectorAll<HTMLButtonElement>('#squadRow .chip').forEach((button) => {
    if (button.id === 'allChip') button.classList.toggle('on', selected.size > 0 && selected.size === agentList().length);
    else button.classList.toggle('on', selected.has(Number(button.dataset.id)));
  });
  const sel = [...selected].map((id) => unitById(game.world, id)).filter((unit) => unit && unit.hp > 0);
  if (sel.length && sel.every((unit) => unit!.stance === sel[0]!.stance)) game.stance = sel[0]!.stance;
  document.querySelectorAll<HTMLButtonElement>('[data-stance]').forEach((button) =>
    button.classList.toggle('on', Number(button.dataset.stance) === game.stance),
  );
  if (sel.length && sel.every((unit) => unit!.nerve === sel[0]!.nerve)) game.nerve = sel[0]!.nerve;
  document.querySelectorAll<HTMLButtonElement>('[data-nerve]').forEach((button) =>
    button.classList.toggle('on', Number(button.dataset.nerve) === game.nerve),
  );
  $('spacingBtn').textContent = SPACING_NAMES[game.spacingIdx];
  $('togetherBtn').classList.toggle('on', game.together);
  const walking = selectionWalks();
  $('paceBtn').textContent = walking ? 'Walking' : 'Running';
  $('paceBtn').classList.toggle('on', walking);
  $('followBtn').classList.toggle('on', game.follow);
  $('boxBtn').classList.toggle('on', game.boxArmed);
  $('routeBtn').classList.toggle('on', game.routeArmed);
  $('holdPtBtn').classList.toggle('on', game.holdPtArmed);
  syncHoldBtn();
  document.querySelectorAll<HTMLButtonElement>('#planRow [data-plan]').forEach((button) => button.classList.toggle('on', game.planArmed === Number(button.dataset.plan)));
  $('fireBtn').classList.toggle('on', game.dutyArmed === 1);
  $('guardBtn').classList.toggle('on', game.dutyArmed === 2);
  $('patrolBtn').classList.toggle('on', game.dutyArmed === 3);
  $('fragBtn').classList.toggle('on', game.throwArmed === 1);
  $('smokeBtn').classList.toggle('on', game.throwArmed === 2);
  $('flashBtn').classList.toggle('on', game.throwArmed === 3);
  $('fragBtn').textContent = selected.size ? `Frag ${grenadesLeft(1)}` : 'Frag';
  $('smokeBtn').textContent = selected.size ? `Smoke ${grenadesLeft(2)}` : 'Smoke';
  $('flashBtn').textContent = selected.size ? `Flash ${grenadesLeft(3)}` : 'Flash';
  $('stickyBtn').classList.toggle('on', game.throwArmed === 4);
  $('timerBtn').classList.toggle('on', game.throwArmed === 5);
  $('remoteBtn').classList.toggle('on', game.throwArmed === 6);
  $('tripBtn').classList.toggle('on', game.throwArmed === 7);
  $('stickyBtn').textContent = selected.size ? `Sticky ${grenadesLeft(4)}` : 'Sticky';
  $('timerBtn').textContent = selected.size ? `Timer ${grenadesLeft(5)}` : 'Timer';
  $('remoteBtn').textContent = selected.size ? `Remote ${grenadesLeft(6)}` : 'Remote';
  $('tripBtn').textContent = selected.size ? `Mine ${grenadesLeft(7)}` : 'Mine';
  $('lassoBtn').classList.toggle('on', game.lassoArmed);
  $('lassoBtn').textContent = !selected.size ? 'Lasso' : selectedHolder() !== null && !game.lassoArmed ? 'Let go' : `Lasso ${lassosLeft()}`;
  $('pausedBar').classList.toggle('show', game.paused);
  syncExitBtn();
  $('pauseBtn').classList.toggle('on', game.paused);
  $('pauseBtn').textContent = game.paused ? '▶' : '❚❚';
  $('pauseBtn').setAttribute('aria-label', game.paused ? 'Resume' : 'Pause');
  document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((button) =>
    button.classList.toggle('on', Number(button.dataset.speed) === game.speed),
  );
  sizeMinimap();
}

export function setPaused(paused: boolean): void {
  game.paused = paused;
  refreshButtons();
  syncRange();
  toast(game.paused ? 'Paused. Orders still work, and every agent\'s route and destination show until you go on.' : `Running at ${game.speed}×`);
}

export function setSpeed(speed: number): void {
  game.speed = speed;
  if (game.paused) game.paused = false;
  refreshButtons();
}

export function setRoute(on: boolean): void {
  game.routeArmed = on;
  game.routeFresh = on;
  refreshButtons();
  toast(on ? 'Route: first tap starts a route, each tap after adds a waypoint' : 'Route off');
}

/** Start-up wiring for this part of the interface; main.ts runs each part's in turn. */
export function setupControls(): void {
  for (const formation of FORMATIONS) {
    const offs = slotOffsets(formation, 4, 1000);
    const xs = offs.map((offset) => offset.right);
    const ys = offs.map((offset) => -offset.forward);
    const minx = Math.min(...xs);
    const maxx = Math.max(...xs);
    const miny = Math.min(...ys);
    const maxy = Math.max(...ys);
    const sx = maxx - minx || 1;
    const sy = maxy - miny || 1;
    const dots = offs
      .map((offset, i) => {
        const cx = 3 + ((xs[i] - minx) / sx) * 20 + (maxx === minx ? 10 : 0);
        const cy = 3 + ((ys[i] - miny) / sy) * 12 + (maxy === miny ? 6 : 0);
        return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="2.4" fill="currentColor"/>`;
      })
      .join('');
    formIcons[formation] = `<svg viewBox="0 0 26 18" aria-hidden="true">${dots}</svg>`;
  }
  for (const formation of FORMATIONS) {
    const button = document.createElement('button');
    button.className = 'fbtn';
    button.dataset.form = formation;
    button.title = `${formation[0].toUpperCase() + formation.slice(1)} (${formKeys[formation]})`;
    button.setAttribute('aria-label', formation);
    button.innerHTML = formIcons[formation];
    button.addEventListener('click', () => {
      game.formation = formation;
      refreshButtons();
      toast(`Formation: ${formation}`);
    });
    formRow.appendChild(button);
  }
  $('pauseBtn').addEventListener('click', () => setPaused(!game.paused));
  document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((button) =>
    button.addEventListener('click', () => setSpeed(Number(button.dataset.speed))),
  );
  $('alertBtn').addEventListener('click', jumpToAlert);
  $('backBtn').addEventListener('click', previousView);
  $('focusBtn').addEventListener('click', focusSelection);
  $('followBtn').addEventListener('click', () => {
    game.follow = !game.follow && selected.size > 0;
    rig.vx = rig.vz = 0;
    refreshButtons();
  });
  $('boxBtn').addEventListener('click', () => {
    game.boxArmed = !game.boxArmed;
    refreshButtons();
    if (game.boxArmed) toast('Drag to draw a selection box');
  });
  $('stopBtn').addEventListener('click', stopSelected);
  $('coverBtn').addEventListener('click', takeCoverSelected);
  for (const button of document.querySelectorAll<HTMLButtonElement>('#tacticRow [data-tactic]')) button.addEventListener('click', () => tacticSelected(Number(button.dataset.tactic)));
  for (const button of document.querySelectorAll<HTMLButtonElement>('#planRow [data-plan]')) button.addEventListener('click', () => armPlan(Number(button.dataset.plan)));
  $('holdBtn').addEventListener('click', toggleHold);
  $('holdPtBtn').addEventListener('click', armHoldPoint);
  $('exitBtn').addEventListener('click', exitSelected);
  document.querySelectorAll<HTMLButtonElement>('[data-stance]').forEach((button) =>
    button.addEventListener('click', () => setStance(Number(button.dataset.stance))),
  );
  document.querySelectorAll<HTMLButtonElement>('[data-nerve]').forEach((button) =>
    button.addEventListener('click', () => setNerve(Number(button.dataset.nerve))),
  );
  $('routeBtn').addEventListener('click', () => setRoute(!game.routeArmed));
  $('fireBtn').addEventListener('click', () => armDuty(1));
  $('guardBtn').addEventListener('click', () => armDuty(2));
  $('patrolBtn').addEventListener('click', () => armDuty(3));
  $('fragBtn').addEventListener('click', () => armThrow(1));
  $('smokeBtn').addEventListener('click', () => armThrow(2));
  $('flashBtn').addEventListener('click', () => armThrow(3));
  $('stickyBtn').addEventListener('click', () => armThrow(4));
  $('timerBtn').addEventListener('click', () => armThrow(5));
  $('remoteBtn').addEventListener('click', () => armThrow(6));
  $('tripBtn').addEventListener('click', () => armThrow(7));
  $('lassoBtn').addEventListener('click', () => lassoButton());
  $('detonateBtn').addEventListener('click', () => detonateCharges());
  $('resumeBtn').addEventListener('click', () => setPaused(false));
  $('spacingBtn').addEventListener('click', () => {
    game.spacingIdx = (game.spacingIdx + 1) % SPACINGS.length;
    refreshButtons();
  });
  $('paceBtn').addEventListener('click', togglePace);
  $('togetherBtn').addEventListener('click', () => {
    game.together = !game.together;
    refreshButtons();
    toast(game.together ? 'Arrive together: on' : 'Arrive together: off');
  });
  $('zoomIn').addEventListener('click', () => rig.zoomAt(rig.w / 2, rig.h / 2, 0.7));
  $('zoomOut').addEventListener('click', () => rig.zoomAt(rig.w / 2, rig.h / 2, 1 / 0.7));
  $('topBtn').addEventListener('click', () => {
    rig.target.pitch = PITCH_MAX;
  });
  $('isoBtn').addEventListener('click', () => {
    rig.target.pitch = PITCH_ISO;
    const quarterTurn = Math.PI / 2;
    rig.target.yaw = Math.round((rig.target.yaw - Math.PI / 4) / quarterTurn) * quarterTurn + Math.PI / 4;
  });
  $('northBtn').addEventListener('click', () => {
    const tau = Math.PI * 2;
    rig.target.yaw = Math.round(rig.target.yaw / tau) * tau;
  });
}
