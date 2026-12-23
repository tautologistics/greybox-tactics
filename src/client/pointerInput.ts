// SPDX-License-Identifier: Apache-2.0
// Mouse and touch on the 3D view: select, box-select, move with facing and
// spread (right-drag, Ctrl-drag or press-and-hold), pan, orbit and pinch. Mac
// browsers report Ctrl and button releases unreliably, so several fallbacks
// here finish a press that never got its normal release event.

import { type Ptr, game, type Mode } from './state.ts';
import { $ } from './dom.ts';
import { rig, selected, scene, canvas } from './stage.ts';
import { slotOffsets, unitById, vehicleById } from '../sim/index.ts';
import { previewFor, orderAt, inMap, wantQueue, orderMove, orderPerchAt, dutyDefaultR, giveDuty, DUTY_MIN_R, DUTY_MAX_R, giveThrow, TIMED_ARMED, TRIP_ARMED, TIMER_PX_PER_SECOND, timerForDrag, timerLimits, tripForDrag, ringForDrag, pickedUnreachable, tripLayer } from './orders.ts';
import { toast } from './status.ts';
import { CHARGE, TRIP } from '#theme/content/combat.ts';
import { FORMATION } from '#theme/content/movement.ts';
import { TICK_HZ, floorAt } from '../sim/index.ts';
import { rangePlace } from './worldSetup.ts';
import { pickAgent, toggleSelected, setSelection, withGroup, focusSelection, selectInRect } from './selection.ts';
import { lootAtSpot, openLoot } from './lootPanel.ts';
import { proximitySpot, tripSpot } from '../sim/grenades.ts';
import { standY } from './height.ts';
import { settings } from './settings.ts';
import { boardTap, enterCar } from './boarding.ts';
import { refreshButtons } from './controls.ts';
import { wheelCamera } from './wheelCamera.ts';


export const ptrs = new Map<number, Ptr>();

/** How long the left mouse button is held still before a press turns into a facing drag. */
export const MOUSE_HOLD_MS = 350;
/** How near (px) a tap must land to an agent's marker to pick it: mouse, touch. */
export const PICK_PX = { mouse: 18, touch: 34 };

export const boxEl = $('boxsel');

export const modeTag = $('modeTag');

/** The vertical meter a timed charge's timer is dragged up on, with its seconds above. */
const timerMeter = $('timerMeter');
const timerTrack = timerMeter.querySelector('.track') as HTMLElement;
const timerFill = timerMeter.querySelector('.fill') as HTMLElement;
const timerNum = timerMeter.querySelector('.num') as HTMLElement;

/** Stand the meter with its foot on the press (sx, sy), filled to `seconds`. */
function showTimerMeter(sx: number, sy: number, seconds: number): void {
  const most = timerLimits()[1];
  const tall = most * TIMER_PX_PER_SECOND;
  timerTrack.style.height = `${tall}px`;
  timerFill.style.height = `${Math.round((seconds / most) * tall)}px`;
  timerNum.textContent = `${seconds} s`;
  timerMeter.style.left = `${sx}px`;
  timerMeter.style.top = `${sy}px`;
  timerMeter.style.display = 'block';
}

export function showBox(x0: number, y0: number, x1: number, y1: number): void {
  boxEl.style.display = 'block';
  boxEl.style.left = `${Math.min(x0, x1)}px`;
  boxEl.style.top = `${Math.min(y0, y1)}px`;
  boxEl.style.width = `${Math.abs(x1 - x0)}px`;
  boxEl.style.height = `${Math.abs(y1 - y0)}px`;
}

export function hideBox(): void {
  boxEl.style.display = 'none';
}

export function facingFrom(x: number, y: number): [number, number] | undefined {
  if (!game.orderPoint) return undefined;
  // read the drag on the plane of the order point, so a roof order turns true
  const heading = game.orderPoint[2];
  const ground = heading > 0 ? rig.pointAt(x, y, () => heading) : rig.groundAt(x, y);
  if (!ground) return undefined;
  const dx = ground.x - game.orderPoint[0];
  const dz = ground.z - game.orderPoint[1];
  const len = Math.hypot(dx, dz);
  game.facingSpacing = spacingForDrag(len);
  if (len < 1.2) return undefined;
  return [dx / len, dz / len];
}

/** A long facing drag also sets the frontage: the arrow reaches the end of the
 *  line, so the width is twice the drag. Short drags keep the spacing setting. */
export function spacingForDrag(len: number): number | null {
  if (len < FORMATION.dragFrom || selected.size < 2) return null;
  const offs = slotOffsets(game.formation, selected.size, 1000);
  const units = (Math.max(...offs.map((offset) => offset.right)) - Math.min(...offs.map((offset) => offset.right))) / 1000;
  if (units <= 0) return null;
  return Math.max(FORMATION.dragMin, Math.min(FORMATION.dragMax, Math.round((2 * len * 1000) / units)));
}

export function updateFacingPreview(x: number, y: number): void {
  if (!game.orderPoint) return;
  const facing = facingFrom(x, y);
  // say when the drag has started setting the width, and how far apart they'll stand
  modeTag.textContent = game.facingSpacing
    ? `Width set: ${(game.facingSpacing / 1000).toFixed(1)} m apart. Release to send`
    : selected.size > 1
      ? 'Drag to set facing; drag further out to set the width. Release to send'
      : 'Drag to set facing, release to send';
  const plan = previewFor(game.orderPoint[0], game.orderPoint[1], facing, game.orderQueue);
  scene.setPreview(plan, true);
  game.previewHold = 0;
}

export function beginFacing(sx: number, sy: number, shift = false): boolean {
  const ground = orderAt(sx, sy);
  if (!ground || selected.size === 0 || !inMap(ground.x, ground.z)) return false;
  game.orderPoint = [ground.x, ground.z, ground.y];
  game.orderQueue = wantQueue(shift);
  game.facingSpacing = null;
  game.mode = 'facing';
  modeTag.style.display = 'block';
  updateFacingPreview(sx, sy);
  return true;
}

export function endFacing(x: number, y: number, send: boolean): void {
  modeTag.style.display = 'none';
  if (send && game.orderPoint) orderMove(game.orderPoint[0], game.orderPoint[1], facingFrom(x, y), game.orderQueue);
  else scene.setPreview(null, false);
  game.orderPoint = null;
  game.facingSpacing = null;
}

/** Press with an order armed: the press is the centre; a drag before release sets the ring. */
export function beginDutyDrag(sx: number, sy: number): Mode {
  const ground = orderAt(sx, sy);
  if (!ground || !inMap(ground.x, ground.z)) return 'tap';
  game.dutyDrag = { cx: ground.x, cz: ground.z, r: dutyDefaultR(game.dutyArmed), dragged: false };
  return 'duty';
}

export function endDutyDrag(): void {
  game.dutyDrag = null;
  game.timerDrag = null;
  game.dutyPreview = null;
  scene.setTripPreview(null);
  scene.setRingPreview(null);
  timerMeter.style.display = 'none';
}

/** A press with a timed charge armed: the press is the spot, and dragging up fills a
 *  vertical meter standing on it, which sets its timer (TIMER_PX_PER_SECOND pixels a
 *  second). A meter, not a ring: a ring on the ground reads as the blast's reach. With a
 *  mine armed, a press on a wall face (tripSpot) is a tripwire mine, and dragging out over
 *  the street stretches the mine's own laser line to the pointer, which sets its length; a
 *  press on open ground (proximitySpot) is a proximity mine, and dragging out draws its red
 *  ring out to the pointer, which sets how near sets it off. */
export function beginTimerDrag(sx: number, sy: number): Mode {
  const ground = orderAt(sx, sy);
  if (!ground || !inMap(ground.x, ground.z)) return 'tap';
  let trip: { x: number; y: number; dx: number; dy: number; layer: number } | null = null;
  let ring: { x: number; y: number; layer: number } | null = null;
  if (game.throwArmed === TRIP_ARMED) {
    const x = Math.round(ground.x * 1000);
    const y = Math.round(ground.z * 1000);
    trip = { x: 0, y: 0, dx: 0, dy: 0, layer: tripLayer };
    if (!tripSpot(game.world, x, y, trip, tripLayer)) {
      trip = null;
      if (!proximitySpot(game.world, x, y, tripLayer)) return 'tap';
      ring = { x, y, layer: tripLayer };
    }
  }
  game.timerDrag = { cx: ground.x, cz: ground.z, sx, sy, trip, ring, value: trip ? TRIP.length / 1000 : ring ? TRIP.ring / 1000 : Math.round(CHARGE.timer / TICK_HZ), dragged: false };
  return 'timer';
}

/** If this agent rides a car and agents on foot are selected, send them to climb in. */
function enterTappedCar(riderId: number): boolean {
  const rider = unitById(game.world, riderId);
  if (!rider || rider.ride <= 0) return false;
  const onFoot = [...selected].some((id) => {
    const unit = unitById(game.world, id);
    return !!unit && unit.hp > 0 && !unit.ride;
  });
  const car = onFoot ? vehicleById(game.world, rider.ride) : undefined;
  if (!car) return false;
  enterCar(car);
  return true;
}

export function tapAt(x: number, y: number, add: boolean, radius: number): void {
  if (rangePlace(x, y)) return;
  const id = pickAgent(x, y, radius);
  const now = performance.now();
  // Riders are picked where their car is, so a tap on an occupied squad car lands on a
  // rider. With agents on foot selected, that tap means "get in", not "select the riders".
  if (id !== null && !add && enterTappedCar(id)) return;
  if (id !== null) {
    if (add) toggleSelected(id);
    else setSelection(withGroup(id));
    if (game.lastTap.id === id && now - game.lastTap.t < 350) focusSelection();
    game.lastTap = { t: now, id };
    return;
  }
  game.lastTap = { t: now, id: null };
  if (selected.size === 0) {
    // with nobody selected, tapping weapons on the ground still opens their pick-up list
    const ground = orderAt(x, y);
    const loot = ground ? lootAtSpot(ground.x, ground.z) : [];
    if (loot.length) openLoot(loot);
    return;
  }
  if (!settings.leftMove && !add && !game.routeArmed && !game.dutyArmed && !game.planArmed && !game.throwArmed && !game.lassoArmed) return;
  if (!add && !game.routeArmed && !game.dutyArmed && !game.planArmed && !game.throwArmed && !game.lassoArmed && boardTap(x, y)) return;
  if (!add && !game.routeArmed && !game.lassoArmed && orderPerchAt(x, y)) return;
  const ground = orderAt(x, y);
  if (ground) orderMove(ground.x, ground.z, undefined, wantQueue(add));
  else if (pickedUnreachable) toast('No way up there');
}

/**
 * What a press does while a tool is armed (Chris, 2026-12-21: dragging a
 * grenade's aim on a phone panned the map instead). One rule for every tool,
 * mouse and touch alike: while a tool that is aimed or sized by dragging is
 * armed, the press and drag belong to the tool, never to the camera; the camera
 * is still moved with two fingers (or the mouse's other buttons and keys).
 * - Box: the drag is the box.
 * - Guard or patrol: the press is the centre, the drag the ring.
 * - Timed charge, tripwire or proximity mine: the press is the spot, the drag its
 *   timer, line or ring; a mine pressed where it can't go is aimed like a throw.
 * - Any other throw, and the lasso: the drag aims it, and it goes where (to
 *   whoever) it is released.
 * Tools placed by single taps (a route's points, a hold point) leave the drag
 * to the camera, as nothing about them is set by dragging.
 * Returns null when no such tool is armed.
 */
function armedPress(x: number, y: number): Mode | null {
  if (game.boxArmed) return 'box';
  if (game.dutyArmed) return beginDutyDrag(x, y);
  // the lasso: the drag aims it, and it goes to whoever is under the release
  if (game.lassoArmed && selected.size) return 'aim';
  if (!game.throwArmed || !selected.size) return null;
  if (game.throwArmed === TIMED_ARMED || game.throwArmed === TRIP_ARMED) {
    const mode = beginTimerDrag(x, y);
    if (mode === 'timer') return mode;
  }
  return 'aim';
}

/** A two-finger gesture is told apart (tilt or pan, pinch and twist) once a
 *  finger has moved this far (px); a tilt turns this much a px (rad). */
const TELL_PX = 14;
const TILT_PER_PX = 0.008;

export function multiState(): { mx: number; my: number; d: number; a: number } | null {
  const [a, b] = [...ptrs.values()];
  if (!a || !b) return null;
  return {
    mx: (a.x + b.x) / 2,
    my: (a.y + b.y) / 2,
    d: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)),
    a: Math.atan2(b.y - a.y, b.x - a.x),
  };
}

export function doPan(lx: number, ly: number, x: number, y: number): void {
  const [dx, dz] = rig.panScreen(lx, ly, x, y);
  const now = performance.now();
  game.panSamples.push({ t: now, dx, dz });
  while (game.panSamples.length && now - game.panSamples[0].t > 100) game.panSamples.shift();
}

export function finishPointer(event: PointerEvent, cancelled: boolean): void {
  const pointer = ptrs.get(event.pointerId);
  if (!pointer) return;
  ptrs.delete(event.pointerId);
  const touch = pointer.type !== 'mouse';
  clearTimeout(game.longTimer);

  if (game.mode === 'multi') {
    if (ptrs.size === 1) {
      // continue panning with the remaining finger
      const rest = [...ptrs.values()][0];
      rest.x0 = rest.x;
      rest.y0 = rest.y;
      game.mode = 'pan';
      game.panSamples = [];
    } else if (ptrs.size === 0) game.mode = 'none';
    return;
  }
  if (ptrs.size > 0) return;

  // Ctrl+Shift (or Cmd+Shift) with a click: the point is a hold point
  game.holdMod = (event.ctrlKey || event.metaKey) && event.shiftKey;
  if (!cancelled) {
    switch (game.mode) {
      case 'tap':
        tapAt(pointer.x, pointer.y, event.shiftKey || event.ctrlKey || event.metaKey, touch ? PICK_PX.touch : PICK_PX.mouse);
        break;
      case 'aim':
        // the throw goes where the drag was let go
        tapAt(pointer.x, pointer.y, false, touch ? PICK_PX.touch : PICK_PX.mouse);
        break;
      case 'duty': {
        const dutyDrag = game.dutyDrag;
        endDutyDrag();
        if (dutyDrag && dutyDrag.dragged && selected.size) giveDuty(dutyDrag.cx, dutyDrag.cz, dutyDrag.r);
        else tapAt(pointer.x0, pointer.y0, false, touch ? PICK_PX.touch : PICK_PX.mouse);
        break;
      }
      case 'timer': {
        const timerDrag = game.timerDrag;
        endDutyDrag();
        const mine = timerDrag?.trip ?? timerDrag?.ring;
        if (timerDrag && timerDrag.dragged && selected.size) giveThrow(timerDrag.cx, timerDrag.cz, mine ? 0 : timerDrag.value, mine ? timerDrag.value : 0, mine ? mine.layer : 0);
        else tapAt(pointer.x0, pointer.y0, false, touch ? PICK_PX.touch : PICK_PX.mouse);
        break;
      }
      case 'rightPending': {
        // Ctrl+click on an agent still adds or removes it from the selection
        if (game.ctrlOrder && pickAgent(pointer.x, pointer.y, PICK_PX.mouse) !== null) {
          game.holdMod = false;
          tapAt(pointer.x, pointer.y, true, PICK_PX.mouse);
          break;
        }
        if (!event.shiftKey && !game.routeArmed && !game.dutyArmed && !game.planArmed && !game.throwArmed && boardTap(pointer.x, pointer.y)) break;
        if (!event.shiftKey && !game.routeArmed && orderPerchAt(pointer.x, pointer.y)) break;
        const ground = orderAt(pointer.x, pointer.y);
        if (ground) orderMove(ground.x, ground.z, undefined, wantQueue(event.shiftKey));
        break;
      }
      case 'facing':
        endFacing(pointer.x, pointer.y, true);
        break;
      case 'box':
        if (Math.hypot(pointer.x - pointer.x0, pointer.y - pointer.y0) > 6) selectInRect(pointer.x0, pointer.y0, pointer.x, pointer.y, game.boxAdd);
        game.boxArmed = false;
        refreshButtons();
        break;
      case 'pan': {
        const now = performance.now();
        const recent = game.panSamples.filter((sample) => now - sample.t < 80);
        if (touch && recent.length >= 2) {
          const span = (now - recent[0].t) / 1000 || 0.016;
          const sx = recent.reduce((sum, sample) => sum + sample.dx, 0);
          const sz = recent.reduce((sum, sample) => sum + sample.dz, 0);
          rig.vx = sx / span;
          rig.vz = sz / span;
          const speed = Math.hypot(rig.vx, rig.vz);
          const cap = rig.target.dist * 4;
          if (speed > cap) {
            rig.vx *= cap / speed;
            rig.vz *= cap / speed;
          }
        }
        break;
      }
    }
  } else if (game.mode === 'facing') endFacing(0, 0, false);
  endDutyDrag();
  hideBox();
  modeTag.style.display = 'none';
  game.mode = 'none';
  canvas.style.cursor = game.spaceHeld ? 'grab' : '';
}

/** Start-up wiring for this part of the interface; main.ts runs each part's in turn. */
export function setupPointerInput(): void {
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('pointerdown', (event) => {
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    const pointer: Ptr = { x: event.clientX, y: event.clientY, x0: event.clientX, y0: event.clientY, t0: performance.now(), type: event.pointerType };
    ptrs.set(event.pointerId, pointer);
    rig.vx = rig.vz = 0;
    if (event.pointerType !== 'mouse' && game.throwArmed && ptrs.size === 1) game.aimTouch = { x: event.clientX, y: event.clientY };

    if (event.pointerType === 'mouse') {
      game.boxAdd = event.shiftKey;
      game.ctrlOrder = false;
      // Ctrl (or Cmd+Shift) with agents selected gives orders, like the right button:
      // click to send, drag to set the facing and, further out, the width
      // (on a Mac, Ctrl+click is also the system's right click: some browsers report it as the
      // right button, some as the left with the flag set, and some drop the flag, so all three count)
      const ctrl = event.ctrlKey || game.ctrlHeld;
      const orderMod = (event.button === 0 || event.button === 2) && !game.spaceHeld && selected.size > 0 && (ctrl || (event.metaKey && event.shiftKey));
      if (orderMod) {
        game.mode = 'rightPending';
        game.ctrlOrder = true;
      } else if (event.button === 0 && (game.spaceHeld || event.ctrlKey || event.metaKey)) {
        // grab-and-drag pan, like one finger on a touch screen
        game.mode = 'pan';
        game.spacePanned = game.spaceHeld;
        canvas.style.cursor = 'grabbing';
      } else if (event.button === 0 && event.altKey) game.mode = 'orbit';
      else if (event.button === 0) {
        const armed = armedPress(pointer.x0, pointer.y0);
        if (armed === 'box') game.boxAdd = event.shiftKey;
        game.mode = armed ?? 'tap';
      }
      // press and hold the left button still, with agents selected and not on an agent:
      // the press becomes the destination and dragging sets the facing and spread, as on touch
      clearTimeout(game.longTimer);
      if (game.mode === 'tap' && selected.size > 0 && pickAgent(pointer.x0, pointer.y0, 18) === null) {
        const shift = event.shiftKey;
        game.longTimer = window.setTimeout(() => {
          if (game.mode !== 'tap' || Math.hypot(pointer.x - pointer.x0, pointer.y - pointer.y0) > 5) return;
          beginFacing(pointer.x0, pointer.y0, shift);
        }, MOUSE_HOLD_MS);
      }
      else if (event.button === 1) game.mode = event.shiftKey ? 'orbit' : 'pan';
      else if (event.button === 2) game.mode = selected.size ? 'rightPending' : 'pan';
      if (game.mode === 'pan') game.follow = false;
      return;
    }

    // touch / pen
    if (ptrs.size === 1) {
      // an armed tool takes the press and drag (no long press, no pan): see armedPress
      const armed = armedPress(pointer.x0, pointer.y0);
      if (armed) {
        if (armed === 'box') game.boxAdd = false;
        game.mode = armed;
        return;
      }
      game.mode = 'tap';
      clearTimeout(game.longTimer);
      game.longTimer = window.setTimeout(() => {
        if (game.mode !== 'tap') return;
        try {
          navigator.vibrate?.(12);
        } catch {
          /* not supported */
        }
        if (!beginFacing(pointer.x0, pointer.y0)) {
          game.mode = 'box';
          game.boxAdd = false;
          showBox(pointer.x0, pointer.y0, pointer.x, pointer.y);
        }
      }, 380);
    } else if (ptrs.size === 2) {
      clearTimeout(game.longTimer);
      if (game.mode === 'facing') endFacing(0, 0, false);
      endDutyDrag();
      hideBox();
      game.mode = 'multi';
      game.follow = false;
      game.multiBase = multiState();
      const [a, b] = [...ptrs.values()];
      game.multiStart = game.multiBase && { ax: a.x, ay: a.y, bx: b.x, by: b.y, d: game.multiBase.d, a: game.multiBase.a };
      game.multiKind = '';
    }
  });
  canvas.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'mouse') {
      game.mouseIn = true;
      game.mouseX = event.clientX;
      game.mouseY = event.clientY;
    }
    const pointer = ptrs.get(event.pointerId);
    if (!pointer) return;
    if (event.pointerType !== 'mouse' && game.aimTouch) game.aimTouch = { x: event.clientX, y: event.clientY };
    // the button came up where we never heard it (a Mac's Ctrl+click menu can swallow the release):
    // finish the order there rather than leave it stuck to the pointer
    if (pointer.type === 'mouse' && event.buttons === 0 && (game.mode === 'rightPending' || game.mode === 'facing')) {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      finishPointer(event, false);
      return;
    }
    const lx = pointer.x;
    const ly = pointer.y;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    const moved = Math.hypot(pointer.x - pointer.x0, pointer.y - pointer.y0);
    const touch = pointer.type !== 'mouse';

    switch (game.mode) {
      case 'duty':
        if (game.dutyDrag && (game.dutyDrag.dragged || moved > (touch ? 10 : 5))) {
          const ground = orderAt(pointer.x, pointer.y);
          if (ground) {
            const radiusMm = Math.round(Math.hypot(ground.x - game.dutyDrag.cx, ground.z - game.dutyDrag.cz) * 1000);
            game.dutyDrag.r = Math.max(DUTY_MIN_R, Math.min(DUTY_MAX_R, radiusMm));
            game.dutyDrag.dragged = true;
            game.dutyPreview = [game.dutyArmed, Math.round(game.dutyDrag.cx * 1000), Math.round(game.dutyDrag.cz * 1000), game.dutyDrag.r];
            modeTag.textContent = `${Math.round(game.dutyDrag.r / 1000)} m ${game.dutyArmed === 1 ? 'zone' : 'ring'}: release to send`;
            modeTag.style.display = 'block';
          }
        }
        break;
      case 'timer':
        if (game.timerDrag && (game.timerDrag.dragged || moved > (touch ? 10 : 5))) {
          const drag = game.timerDrag;
          drag.dragged = true;
          if (drag.trip) {
            // the line runs out from the face to the street under the pointer, along its way
            // (on a roof edge or deck rail, over that level's floor)
            const floor = floorAt(game.world.map, drag.trip.layer, Math.floor(drag.trip.x / 1000), Math.floor(drag.trip.y / 1000)) / 10;
            const street = rig.levelAt(pointer.x, pointer.y, floor);
            if (street) drag.value = tripForDrag(((street.x * 1000 - drag.trip.x) * drag.trip.dx + (street.z * 1000 - drag.trip.y) * drag.trip.dy) / 1000);
            scene.setTripPreview({ x: drag.trip.x, y: drag.trip.y, dx: drag.trip.dx, dy: drag.trip.dy, reach: Math.round(drag.value * 1000), floor });
            modeTag.textContent = `Trip line ${drag.value} m: release to plant`;
          } else if (drag.ring) {
            // the ring runs round the mine out to the ground under the pointer, on its floor
            const floor = drag.ring.layer ? floorAt(game.world.map, drag.ring.layer, Math.floor(drag.ring.x / 1000), Math.floor(drag.ring.y / 1000)) / 10 : standY(game.world.map, 0, drag.ring.x, drag.ring.y);
            const there = rig.levelAt(pointer.x, pointer.y, floor);
            if (there) drag.value = ringForDrag(Math.hypot(there.x * 1000 - drag.ring.x, there.z * 1000 - drag.ring.y) / 1000);
            scene.setRingPreview({ x: drag.ring.x, y: drag.ring.y, reach: Math.round(drag.value * 1000), floor });
            modeTag.textContent = `Proximity mine, sets off within ${drag.value} m: release to plant`;
          } else {
            drag.value = timerForDrag(drag.sy - pointer.y);
            showTimerMeter(drag.sx, drag.sy, drag.value);
            modeTag.textContent = `Timer ${drag.value} s: release to plant`;
          }
          modeTag.style.display = 'block';
        }
        break;
      case 'aim':
        // the aim follows the pointer (loop.ts draws the arc to aimTouch or the mouse)
        break;
      case 'tap':
        if (moved > (touch ? 10 : 5)) {
          clearTimeout(game.longTimer);
          if (touch) {
            game.mode = 'pan';
            game.follow = false;
            game.panSamples = [];
          } else {
            game.mode = 'box';
          }
        }
        if (game.mode === 'box') showBox(pointer.x0, pointer.y0, pointer.x, pointer.y);
        if (game.mode === 'pan') doPan(lx, ly, pointer.x, pointer.y);
        break;
      case 'pan':
        doPan(lx, ly, pointer.x, pointer.y);
        break;
      case 'orbit':
        rig.rotate(-(pointer.x - lx) * 0.008, true);
        rig.tilt((pointer.y - ly) * 0.006, true);
        break;
      case 'box':
        showBox(pointer.x0, pointer.y0, pointer.x, pointer.y);
        break;
      case 'rightPending':
        if (moved > 5) beginFacing(pointer.x0, pointer.y0, event.shiftKey);
        break;
      case 'facing':
        updateFacingPreview(pointer.x, pointer.y);
        break;
      case 'multi': {
        const multi = multiState();
        if (!multi || !game.multiBase) break;
        // Two fingers dragged up or down together tilt the camera (Chris,
        // 2026-12-21: "a double touch up and down should be able to change the
        // camera angle"); anything else pans, pinches and twists. The kind is
        // told once the fingers have moved TELL_PX, and kept to the end.
        if (!game.multiKind && game.multiStart) {
          const s = game.multiStart;
          const [a, b] = [...ptrs.values()];
          const [adx, ady, bdx, bdy] = [a.x - s.ax, a.y - s.ay, b.x - s.bx, b.y - s.by];
          if (Math.max(Math.hypot(adx, ady), Math.hypot(bdx, bdy)) < TELL_PX) break;
          let da0 = multi.a - s.a;
          if (da0 > Math.PI) da0 -= Math.PI * 2;
          if (da0 < -Math.PI) da0 += Math.PI * 2;
          const upDown = (dx: number, dy: number): boolean => Math.abs(dy) > 1.5 * Math.abs(dx);
          const together = ady * bdy > 0 && upDown(adx, ady) && upDown(bdx, bdy);
          const steady = Math.abs(multi.d - s.d) < 0.15 * s.d && Math.abs(da0) < 0.15;
          game.multiKind = together && steady ? 'tilt' : 'free';
          // (a free gesture takes in what it moved while being told)
          if (game.multiKind === 'free') game.multiBase = { mx: (s.ax + s.bx) / 2, my: (s.ay + s.by) / 2, d: s.d, a: s.a };
        }
        if (game.multiKind === 'tilt') {
          rig.tilt(-(multi.my - game.multiBase.my) * TILT_PER_PX, true);
          game.multiBase = multi;
          break;
        }
        rig.panScreen(game.multiBase.mx, game.multiBase.my, multi.mx, multi.my);
        rig.zoomAt(multi.mx, multi.my, game.multiBase.d / multi.d, true);
        let da = multi.a - game.multiBase.a;
        if (da > Math.PI) da -= Math.PI * 2;
        if (da < -Math.PI) da += Math.PI * 2;
        rig.rotateAround(multi.mx, multi.my, da);
        game.multiBase = multi;
        break;
      }
    }
  });
  canvas.addEventListener('pointerup', (event) => {
    if (event.pointerType !== 'mouse') game.aimTouch = null;
    finishPointer(event, false);
  });
  canvas.addEventListener('pointercancel', (event) => {
    if (event.pointerType !== 'mouse') game.aimTouch = null;
    // a mouse order in progress survives the browser cancelling the pointer (a Mac's Ctrl+click
    // menu can): it finishes when the button is seen up again
    if (event.pointerType === 'mouse' && (game.mode === 'rightPending' || game.mode === 'facing')) return;
    finishPointer(event, true);
  });
  // Firefox on a Mac turns Ctrl+click into a right-button press but releases the left button,
  // so no pointerup ever comes for that press: any mouse button coming up ends a mouse order
  window.addEventListener(
    'mouseup',
    (mouseEvent) => {
      if (game.mode !== 'rightPending' && game.mode !== 'facing') return;
      for (const [id, p] of ptrs) {
        if (p.type !== 'mouse') continue;
        p.x = mouseEvent.clientX;
        p.y = mouseEvent.clientY;
        const ev = { pointerId: id, pointerType: 'mouse', clientX: mouseEvent.clientX, clientY: mouseEvent.clientY, buttons: 0, shiftKey: mouseEvent.shiftKey, ctrlKey: mouseEvent.ctrlKey, metaKey: mouseEvent.metaKey, altKey: mouseEvent.altKey };
        finishPointer(ev as unknown as PointerEvent, false);
        break;
      }
    },
    true,
  );
  canvas.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'mouse') game.mouseIn = false;
  });
  canvas.addEventListener(
    'wheel',
    (mouseEvent) => {
      mouseEvent.preventDefault();
      wheelCamera(rig, mouseEvent, () => (game.follow = false));
    },
    { passive: false },
  );
  document.addEventListener('gesturestart', (event) => event.preventDefault());
  document.addEventListener('dblclick', (clickEvent) => clickEvent.preventDefault());
}
