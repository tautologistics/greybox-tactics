// SPDX-License-Identifier: Apache-2.0
// Eyes on (an experiment, .context/tasks.md): small live views from agents,
// beside the minimap. Each agent's chip has an eye button above it: a tap turns
// that agent's view on, a second tap turns it off. Each agent's view goes on and
// off on its own, so several can be open at once and arranged side by side. A
// view is from the agent's eyes: what it sees, where it looks or aims. The same
// scene is drawn again into each box.

import * as THREE from 'three';
import { CARRY_UP } from '#theme/content/combat.ts';
import { TICK_HZ, unitById, viewOf, type Unit } from '../sim/index.ts';
import { $ } from './dom.ts';
import { scene } from './stage.ts';
import { game } from './state.ts';
import { agentList } from './selection.ts';
import { unitPose } from './view/units.ts';
import { Panorama } from './view/panorama.ts';
import { aimedAt, pitchToward, scanPitch } from './view/aimPoint.ts';
import { standY } from './height.ts';

/** Inset size, CSS px (shrunk to fit a narrow screen). Wide and short, more like a
 *  person's view than a screen's (about 2.3 to 1); sizing it keeps this shape. */
const WIDE = 320;
const HIGH = 140;
const SHAPE = WIDE / HIGH;
/** Eye height, just ahead of the face (so the head itself isn't in view) and where it looks, metres.
 *  How wide it shows is the agent's own view cone (sim sight.ts viewOf), drawn as a panorama. */
const EYE = { up: 1.62, ahead: 0.3 };
/** How fast the view turns after the agent, per second (0..1 of the gap closed in 0.1 s). */
const TURN = 0.45;

/** Where the player dragged and sized a view (CSS px), kept between visits; absent: stacked beside the minimap. */
interface Placed {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Kept per squad slot (agent 1, agent 2 ...), so a new city's agents open where the last ones were. */
const PLACE_KEY = 'graybox-tactics.eyesOn.v2';
/** Smallest width a view can be made, CSS px (the height follows from SHAPE). */
const LEAST = 160;
/** Gap between views stacked beside the minimap, CSS px. */
const STACK_GAP = 8;

/** One agent's open view. */
interface EyeView {
  id: number;
  frame: HTMLDivElement;
  label: HTMLSpanElement;
  /** Where it looks across and up, eased after the agent; NaN until first drawn. */
  yaw: number;
  pitch: number;
}
/** Open views, in the order they were opened (the stack beside the minimap follows it). */
const open: EyeView[] = [];
const placedBySlot: Record<string, Placed> = loadPlaced();

function loadPlaced(): Record<string, Placed> {
  try {
    const raw = JSON.parse(localStorage.getItem(PLACE_KEY) ?? '{}') as Record<string, Placed>;
    const kept: Record<string, Placed> = {};
    for (const [slot, p] of Object.entries(raw ?? {})) {
      if (p && [p.x, p.y, p.w, p.h].every((n) => typeof n === 'number' && Number.isFinite(n))) kept[slot] = p;
    }
    return kept;
  } catch {
    return {};
  }
}

function savePlaced(): void {
  try {
    if (Object.keys(placedBySlot).length) localStorage.setItem(PLACE_KEY, JSON.stringify(placedBySlot));
    else localStorage.removeItem(PLACE_KEY);
  } catch {
    // private browsing: it just isn't kept
  }
}

/** Squad slot of an agent: 1 for the first chip, and so on (0 if not in the squad). */
const slotOf = (id: number): number => agentList().indexOf(id) + 1;

/** Kept on screen, in its shape (SHAPE), and no smaller than LEAST across. */
function fit(p: Placed): Placed {
  const room = Math.min(window.innerWidth - 16, (window.innerHeight - 16) * SHAPE);
  const w = Math.round(Math.max(LEAST, Math.min(p.w, room)));
  const h = Math.round(w / SHAPE);
  return { w, h, x: Math.max(0, Math.min(p.x, window.innerWidth - w)), y: Math.max(0, Math.min(p.y, window.innerHeight - h)) };
}
const panorama = new Panorama(0.1, 90);
const eye = new THREE.Vector3();
const ahead = new THREE.Vector3();
const aimAt = new THREE.Vector3();

const EYE_ICON = '<svg viewBox="0 0 24 14" width="18" height="11" aria-hidden="true"><path d="M1 7C4 2 8 1 12 1s8 1 11 6c-3 5-7 6-11 6S4 12 1 7z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="7" r="3.2" fill="currentColor"/></svg>';

const CSS = `
#eyesOn, .eyesOn { position: fixed; z-index: 5; border: 1px solid rgba(31,182,255,.8); border-radius: 8px; box-shadow: 0 0 0 1px rgba(0,0,0,.5); touch-action: none; cursor: move; }
.eyesOn .eyeGrip { position: absolute; right: -1px; bottom: -1px; width: 26px; height: 26px; cursor: nwse-resize; touch-action: none;
  background: linear-gradient(135deg, transparent 0 55%, rgba(31,182,255,.9) 55% 62%, transparent 62% 72%, rgba(31,182,255,.9) 72% 79%, transparent 79%); border-bottom-right-radius: 8px; }
.eyesOn[hidden] { display: none; }
.eyesOn span { position: absolute; left: 6px; top: 4px; font: 600 11px system-ui, sans-serif; color: #dff; text-shadow: 0 1px 2px #000; pointer-events: none; }
.eyeBtn svg { display: block; margin: 0 auto; }
#squadRow { align-items: flex-end; }
.eyeBtn { display: block; width: 100%; min-width: 0; height: 18px; padding: 0; margin-bottom: 2px; font-size: 12px; line-height: 16px; opacity: 0.6; border-radius: 6px 6px 0 0; }
.eyeBtn.on { opacity: 1; background: rgba(31,182,255,.85); color: #001018; border-color: #1fb6ff; }
.chipCol { display: inline-flex; flex-direction: column; align-items: stretch; }
`;

let styled = false;

function addStyle(): void {
  if (styled) return;
  styled = true;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
}

/** Open an agent's view (a box of its own, with its grip). */
function openView(id: number): void {
  addStyle();
  const frame = document.createElement('div');
  frame.className = 'eyesOn';
  frame.dataset.id = String(id);
  frame.title = 'Agent view: drag to move it, drag the corner to size it (it keeps its shape), double-tap to put it back';
  const label = document.createElement('span');
  frame.appendChild(label);
  const grip = document.createElement('div');
  grip.className = 'eyeGrip';
  frame.appendChild(grip);
  const view: EyeView = { id, frame, label, yaw: NaN, pitch: NaN };
  dragWith(view, frame, false);
  dragWith(view, grip, true);
  document.body.appendChild(frame);
  open.push(view);
}

function closeView(view: EyeView): void {
  view.frame.remove();
  open.splice(open.indexOf(view), 1);
}

/** Two taps on the view this close together (ms) put it back beside the minimap. */
const DOUBLE_TAP = 350;
let lastTap = 0;

/** Drag `el` to move the view (or, `sizing`, to size it from its corner). */
function dragWith(view: EyeView, el: HTMLElement, sizing: boolean): void {
  const frame = view.frame;
  el.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const slot = String(slotOf(view.id));
    event.stopPropagation();
    event.preventDefault();
    if (!sizing) {
      const now = performance.now();
      if (now - lastTap < DOUBLE_TAP) {
        lastTap = 0;
        delete placedBySlot[slot];
        savePlaced();
        return;
      }
      lastTap = now;
    }
    const r = frame.getBoundingClientRect();
    const start = { x: r.left, y: r.top, w: r.width, h: r.height };
    const [px, py] = [event.clientX, event.clientY];
    el.setPointerCapture?.(event.pointerId);
    const move = (ev: PointerEvent): void => {
      if (ev.pointerId !== event.pointerId) return;
      const dx = ev.clientX - px;
      const dy = ev.clientY - py;
      // sizing follows whichever way the corner went further, keeping the shape
      const w = Math.max(start.w + dx, (start.h + dy) * SHAPE);
      placedBySlot[slot] = fit(sizing ? { ...start, w, h: w / SHAPE } : { ...start, x: start.x + dx, y: start.y + dy });
    };
    const up = (ev: PointerEvent): void => {
      if (ev.pointerId !== event.pointerId) return;
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      savePlaced();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  });
}

/** The eye button that goes above an agent's chip. */
export function eyeButton(id: number): HTMLButtonElement {
  const eye = document.createElement('button');
  eye.className = 'eyeBtn';
  eye.dataset.id = String(id);
  eye.innerHTML = EYE_ICON;
  eye.title = "This agent's view: tap to show it, tap again to hide it";
  eye.addEventListener('pointerdown', (event) => event.stopPropagation());
  eye.addEventListener('click', (event) => {
    event.stopPropagation();
    const view = open.find((v) => v.id === id);
    if (view) closeView(view);
    else openView(id);
    syncEyeButtons();
  });
  eye.classList.toggle('on', open.some((v) => v.id === id));
  return eye;
}

function syncEyeButtons(): void {
  document.querySelectorAll<HTMLButtonElement>('.eyeBtn').forEach((eye) => eye.classList.toggle('on', open.some((v) => v.id === Number(eye.dataset.id))));
}

/** Every frame, after the main view is drawn: place each open view and draw its agent's view into it. */
export function drawEyesOn(prev: Float64Array, alpha: number): void {
  if (!open.length) return;
  const world = game.world;
  // an agent gone (dead and cleared, or a new city): its view closes
  for (const view of [...open]) if (!unitById(world, view.id)) closeView(view);
  if (!open.length) {
    syncEyeButtons();
    return;
  }
  const mini = $('mini').getBoundingClientRect();
  const edge = mini.width ? mini.left : window.innerWidth;
  const stackW = Math.min(WIDE, Math.max(LEAST, edge - 16));
  const stackH = Math.round(stackW / SHAPE);
  let stacked = 0;
  for (const view of open) {
    const unit = unitById(world, view.id)!;
    const slot = slotOf(unit.id);
    const placed = placedBySlot[String(slot)];
    // where the player put it (kept on screen as the window changes), else left
    // of the minimap, the first with its top level with it and the rest below
    const box = placed
      ? fit(placed)
      : fit({ x: Math.max(8, edge - 8 - stackW), y: (mini.width ? mini.top : 56) + stacked++ * (stackH + STACK_GAP), w: stackW, h: stackH });
    const { frame, label } = view;
    frame.style.left = `${box.x}px`;
    frame.style.top = `${box.y}px`;
    frame.style.width = `${box.w}px`;
    frame.style.height = `${box.h}px`;
    label.textContent = `Agent ${slot}${unit.hp <= 0 ? ' (down)' : ''}`;
    drawView(view, unit, prev, alpha, box);
  }
}

/** One agent's view into its box. */
function drawView(view: EyeView, unit: Unit, prev: Float64Array, alpha: number, box: Placed): void {
  const world = game.world;
  const pose = unitPose(world, unit, world.units.indexOf(unit), prev, alpha);
  // where the gun points while it is up, else where the agent looks (sim look.ts:
  // round a blind corner ahead, scanning as it walks), else where it faces
  const aim = unit.carry === CARRY_UP && (unit.aimX || unit.aimY);
  const want = aim ? Math.atan2(unit.aimX, unit.aimY) : unit.lookX || unit.lookY ? Math.atan2(unit.lookX, unit.lookY) : pose.yaw;
  if (Number.isNaN(view.yaw)) view.yaw = want;
  let gap = want - view.yaw;
  while (gap > Math.PI) gap -= Math.PI * 2;
  while (gap < -Math.PI) gap += Math.PI * 2;
  view.yaw += gap * TURN;
  const fx = Math.sin(view.yaw);
  const fz = Math.cos(view.yaw);
  eye.set(pose.x + fx * EYE.ahead, pose.floor + EYE.up, pose.z + fz * EYE.ahead);
  // up or down: aimed at someone, at their chest, or on Fire here at the spot
  // (as the figure's gun, view/aimPoint.ts), so what it shoots at is in the
  // middle and from a roof it looks down into the street; else scanning: mostly down at the street a little
  // way out, now and then a glance up at the roofs (never with the gun up: in a fight)
  const aimed = aim ? aimedAt(world, unit, aimAt) : null;
  const street = standY(world.map, 0, unit.x, unit.y);
  const wantPitch = aimed ? pitchToward(eye, aimed) : scanPitch(eye.y - street, world.tick / TICK_HZ, unit.id * 3.7, !aim);
  if (Number.isNaN(view.pitch)) view.pitch = wantPitch;
  view.pitch += (wantPitch - view.pitch) * TURN;
  ahead.set(fx * Math.cos(view.pitch), Math.sin(view.pitch), fz * Math.cos(view.pitch));
  // as wide as the agent's own view cone (sim sight.ts)
  const across = (viewOf(unit).angle * Math.PI) / 180;
  scene.renderInset(panorama, { eye, ahead, across }, box.x, box.y, box.w, box.h);
}
