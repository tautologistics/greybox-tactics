// SPDX-License-Identifier: Apache-2.0
// Eyes on (an experiment, .context/tasks.md): a small live view from one agent,
// beside the minimap. Each agent's chip has an eye button above it: a tap turns
// that agent's view on, a second tap turns it off, and a tap on another agent's
// eye moves the view to them. The view is from the agent's eyes: what it sees,
// where it looks or aims. The same scene is drawn a second time into that corner
// of the screen.

import * as THREE from 'three';
import { CARRY_UP } from '#theme/content/combat.ts';
import { unitById } from '../sim/index.ts';
import { $ } from './dom.ts';
import { scene } from './stage.ts';
import { game } from './state.ts';
import { agentList } from './selection.ts';
import { unitPose } from './view/units.ts';

/** Inset size, CSS px (shrunk to fit a narrow screen). */
/** Wide and short, more like a person's view than a screen's (about 2.3 to 1). */
const WIDE = 320;
const HIGH = 140;
/** Eye height, just ahead of the face (so the head itself isn't in view) and where it looks, metres;
 *  field of view across, degrees (the height follows from the box's shape). */
const EYE = { up: 1.62, ahead: 0.3, ahead2: 10, drop: 0.4, across: 120 };
/** The vertical field of view (degrees) that gives EYE.across across a box this wide for its height. */
const fovFor = (aspect: number): number => (2 * Math.atan(Math.tan((EYE.across * Math.PI) / 360) / aspect) * 180) / Math.PI;
/** How fast the view turns after the agent, per second (0..1 of the gap closed in 0.1 s). */
const TURN = 0.45;

let watching = 0;
let yaw = NaN;
/** Where the player dragged and sized the view (CSS px), kept between visits; null: beside the minimap. */
interface Placed {
  x: number;
  y: number;
  w: number;
  h: number;
}
const PLACE_KEY = 'graybox-tactics.eyesOn.v1';
/** Smallest size it can be made, CSS px. */
const LEAST = { w: 140, h: 70 };
let placed: Placed | null = loadPlaced();

function loadPlaced(): Placed | null {
  try {
    const raw = localStorage.getItem(PLACE_KEY);
    const p = raw ? (JSON.parse(raw) as Placed) : null;
    return p && [p.x, p.y, p.w, p.h].every((n) => typeof n === 'number' && Number.isFinite(n)) ? p : null;
  } catch {
    return null;
  }
}

function savePlaced(): void {
  try {
    if (placed) localStorage.setItem(PLACE_KEY, JSON.stringify(placed));
    else localStorage.removeItem(PLACE_KEY);
  } catch {
    // private browsing: it just isn't kept
  }
}

/** Kept on screen, and no smaller than LEAST. */
function fit(p: Placed): Placed {
  const w = Math.max(LEAST.w, Math.min(p.w, window.innerWidth - 16));
  const h = Math.max(LEAST.h, Math.min(p.h, window.innerHeight - 16));
  return { w, h, x: Math.max(0, Math.min(p.x, window.innerWidth - w)), y: Math.max(0, Math.min(p.y, window.innerHeight - h)) };
}
let frame: HTMLDivElement | null = null;
let label: HTMLSpanElement | null = null;
const camera = new THREE.PerspectiveCamera(fovFor(WIDE / HIGH), WIDE / HIGH, 0.1, 90);
const look = new THREE.Vector3();

const EYE_ICON = '<svg viewBox="0 0 24 14" width="18" height="11" aria-hidden="true"><path d="M1 7C4 2 8 1 12 1s8 1 11 6c-3 5-7 6-11 6S4 12 1 7z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="7" r="3.2" fill="currentColor"/></svg>';

const CSS = `
#eyesOn { position: fixed; z-index: 5; border: 1px solid rgba(31,182,255,.8); border-radius: 8px; box-shadow: 0 0 0 1px rgba(0,0,0,.5); touch-action: none; cursor: move; }
#eyesOn .eyeGrip { position: absolute; right: -1px; bottom: -1px; width: 26px; height: 26px; cursor: nwse-resize; touch-action: none;
  background: linear-gradient(135deg, transparent 0 55%, rgba(31,182,255,.9) 55% 62%, transparent 62% 72%, rgba(31,182,255,.9) 72% 79%, transparent 79%); border-bottom-right-radius: 8px; }
#eyesOn[hidden] { display: none; }
#eyesOn span { position: absolute; left: 6px; top: 4px; font: 600 11px system-ui, sans-serif; color: #dff; text-shadow: 0 1px 2px #000; pointer-events: none; }
.eyeBtn svg { display: block; margin: 0 auto; }
#squadRow { align-items: flex-end; }
.eyeBtn { display: block; width: 100%; min-width: 0; height: 18px; padding: 0; margin-bottom: 2px; font-size: 12px; line-height: 16px; opacity: 0.6; border-radius: 6px 6px 0 0; }
.eyeBtn.on { opacity: 1; background: rgba(31,182,255,.85); color: #001018; border-color: #1fb6ff; }
.chipCol { display: inline-flex; flex-direction: column; align-items: stretch; }
`;

function build(): void {
  if (frame) return;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  frame = document.createElement('div');
  frame.id = 'eyesOn';
  frame.hidden = true;
  frame.title = 'Agent view: drag to move it, drag the corner to size it, double-tap to put it back';
  label = document.createElement('span');
  frame.appendChild(label);
  const grip = document.createElement('div');
  grip.className = 'eyeGrip';
  frame.appendChild(grip);
  dragWith(frame, false);
  dragWith(grip, true);
  document.body.appendChild(frame);
}

/** Two taps on the view this close together (ms) put it back beside the minimap. */
const DOUBLE_TAP = 350;
let lastTap = 0;

/** Drag `el` to move the view (or, `sizing`, to size it from its corner). */
function dragWith(el: HTMLElement, sizing: boolean): void {
  el.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !frame) return;
    event.stopPropagation();
    event.preventDefault();
    if (!sizing) {
      const now = performance.now();
      if (now - lastTap < DOUBLE_TAP) {
        lastTap = 0;
        placed = null;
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
      placed = fit(sizing ? { ...start, w: start.w + dx, h: start.h + dy } : { ...start, x: start.x + dx, y: start.y + dy });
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
  build();
  const eye = document.createElement('button');
  eye.className = 'eyeBtn';
  eye.dataset.id = String(id);
  eye.innerHTML = EYE_ICON;
  eye.title = "This agent's view: tap to show it, tap again to hide it";
  eye.addEventListener('pointerdown', (event) => event.stopPropagation());
  eye.addEventListener('click', (event) => {
    event.stopPropagation();
    watching = watching === id ? 0 : id;
    yaw = NaN;
    syncEyeButtons();
  });
  eye.classList.toggle('on', watching === id);
  return eye;
}

function syncEyeButtons(): void {
  document.querySelectorAll<HTMLButtonElement>('.eyeBtn').forEach((eye) => eye.classList.toggle('on', Number(eye.dataset.id) === watching));
}

/** Every frame, after the main view is drawn: place the inset and draw the agent's view into it. */
export function drawEyesOn(prev: Float64Array, alpha: number): void {
  if (!frame || !label) return;
  const world = game.world;
  const unit = watching ? unitById(world, watching) : undefined;
  if (watching && !unit) {
    watching = 0;
    syncEyeButtons();
  }
  frame.hidden = !unit;
  if (!unit) return;
  // where the player put it (kept on screen as the window changes), else left
  // of the minimap with its top level with it
  let left: number;
  let top: number;
  let width: number;
  let height: number;
  if (placed) {
    ({ x: left, y: top, w: width, h: height } = fit(placed));
  } else {
    const mini = $('mini').getBoundingClientRect();
    const edge = mini.width ? mini.left : window.innerWidth;
    width = Math.min(WIDE, Math.max(LEAST.w, edge - 16));
    height = Math.round((width * HIGH) / WIDE);
    left = Math.max(8, edge - 8 - width);
    top = mini.width ? mini.top : 56;
  }
  frame.style.left = `${left}px`;
  frame.style.top = `${top}px`;
  frame.style.width = `${width}px`;
  frame.style.height = `${height}px`;
  const number = agentList().indexOf(unit.id) + 1;
  label.textContent = `Agent ${number}${unit.hp <= 0 ? ' (down)' : ''}`;

  const pose = unitPose(world, unit, world.units.indexOf(unit), prev, alpha);
  // where the gun points while it is up, else where the agent looks (sim look.ts:
  // round a blind corner ahead, scanning as it walks), else where it faces
  const aim = unit.carry === CARRY_UP && (unit.aimX || unit.aimY);
  const want = aim ? Math.atan2(unit.aimX, unit.aimY) : unit.lookX || unit.lookY ? Math.atan2(unit.lookX, unit.lookY) : pose.yaw;
  if (Number.isNaN(yaw)) yaw = want;
  let gap = want - yaw;
  while (gap > Math.PI) gap -= Math.PI * 2;
  while (gap < -Math.PI) gap += Math.PI * 2;
  yaw += gap * TURN;
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  camera.position.set(pose.x + fx * EYE.ahead, pose.floor + EYE.up, pose.z + fz * EYE.ahead);
  look.set(pose.x + fx * EYE.ahead2, pose.floor + EYE.up - EYE.drop, pose.z + fz * EYE.ahead2);
  camera.aspect = width / height;
  camera.fov = fovFor(camera.aspect);
  camera.updateProjectionMatrix();
  camera.lookAt(look);
  scene.renderInset(camera, left, top, width, height);
}
