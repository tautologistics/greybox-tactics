// SPDX-License-Identifier: Apache-2.0
// Eyes on (an experiment, .context/tasks.md): a small live view from one agent,
// beside the minimap. Each agent's chip has an eye button above it: a tap turns
// that agent's view on, a second tap turns it off, and a tap on another agent's
// eye moves the view to them. A tap on the view itself switches between over the
// shoulder (the agent advancing and aiming) and first person (what it sees).
// The same scene is drawn a second time into that corner of the screen.

import * as THREE from 'three';
import { CARRY_UP } from '#theme/content/combat.ts';
import { unitById } from '../sim/index.ts';
import { $ } from './dom.ts';
import { scene } from './stage.ts';
import { game } from './state.ts';
import { agentList } from './selection.ts';
import { unitPose } from './view/units.ts';

/** Inset size, CSS px (shrunk to fit a narrow screen). */
const WIDE = 230;
const HIGH = 144;
/** Over the shoulder: back, right and up from the agent, metres; where it looks, ahead and up. */
const SHOULDER = { back: 2.4, right: 0.55, up: 1.9, ahead: 9, lookUp: 1.3, fov: 58 };
/** First person: eye height and a little ahead of the face, metres. */
const EYE = { up: 1.62, ahead: 0.3, ahead2: 10, fov: 72 };
/** How fast the view turns after the agent, per second (0..1 of the gap closed in 0.1 s). */
const TURN = 0.45;

let watching = 0;
let firstPerson = false;
let yaw = NaN;
let frame: HTMLDivElement | null = null;
let label: HTMLSpanElement | null = null;
const camera = new THREE.PerspectiveCamera(SHOULDER.fov, WIDE / HIGH, 0.1, 90);
const look = new THREE.Vector3();

const EYE_ICON = '<svg viewBox="0 0 24 14" width="18" height="11" aria-hidden="true"><path d="M1 7C4 2 8 1 12 1s8 1 11 6c-3 5-7 6-11 6S4 12 1 7z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="7" r="3.2" fill="currentColor"/></svg>';

const CSS = `
#eyesOn { position: fixed; z-index: 5; border: 1px solid rgba(31,182,255,.8); border-radius: 8px; box-shadow: 0 0 0 1px rgba(0,0,0,.5); pointer-events: auto; cursor: pointer; }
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
  frame.title = 'Agent view: tap to switch between over the shoulder and first person';
  label = document.createElement('span');
  frame.appendChild(label);
  frame.addEventListener('pointerdown', (event) => event.stopPropagation());
  frame.addEventListener('click', (event) => {
    event.stopPropagation();
    firstPerson = !firstPerson;
  });
  document.body.appendChild(frame);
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
  // left of the minimap, its top level with it
  const mini = $('mini').getBoundingClientRect();
  const edge = mini.width ? mini.left : window.innerWidth;
  const width = Math.min(WIDE, Math.max(120, edge - 16));
  const height = Math.round((width * HIGH) / WIDE);
  const left = Math.max(8, edge - 8 - width);
  const top = mini.width ? mini.top : 56;
  frame.style.left = `${left}px`;
  frame.style.top = `${top}px`;
  frame.style.width = `${width}px`;
  frame.style.height = `${height}px`;
  const number = agentList().indexOf(unit.id) + 1;
  label.textContent = `Agent ${number}${unit.hp <= 0 ? ' (down)' : ''} · ${firstPerson ? 'eyes' : 'shoulder'}`;

  const pose = unitPose(world, unit, world.units.indexOf(unit), prev, alpha);
  // look where the gun points while it is up, else where the agent faces
  const aim = unit.carry === CARRY_UP && (unit.aimX || unit.aimY);
  const want = aim ? Math.atan2(unit.aimX, unit.aimY) : pose.yaw;
  if (Number.isNaN(yaw)) yaw = want;
  let gap = want - yaw;
  while (gap > Math.PI) gap -= Math.PI * 2;
  while (gap < -Math.PI) gap += Math.PI * 2;
  yaw += gap * TURN;
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  if (firstPerson) {
    camera.fov = EYE.fov;
    camera.position.set(pose.x + fx * EYE.ahead, pose.floor + EYE.up, pose.z + fz * EYE.ahead);
    look.set(pose.x + fx * EYE.ahead2, pose.floor + EYE.up - 0.4, pose.z + fz * EYE.ahead2);
  } else {
    camera.fov = SHOULDER.fov;
    // right of facing (fx, fz) with y up: (-fz, fx)
    camera.position.set(pose.x - fx * SHOULDER.back - fz * SHOULDER.right, pose.floor + SHOULDER.up, pose.z - fz * SHOULDER.back + fx * SHOULDER.right);
    look.set(pose.x + fx * SHOULDER.ahead, pose.floor + SHOULDER.lookUp, pose.z + fz * SHOULDER.ahead);
  }
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  camera.lookAt(look);
  scene.renderInset(camera, left, top, width, height);
}
