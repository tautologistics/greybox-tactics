// The animation lab: a full-screen experiment, apart from the game, with five
// stick figures each doing one thing (walking, running, climbing stairs,
// climbing a ladder, shooting and reloading) and sliders for the springs, IK
// limits and gait, so we can see how far simple procedural animation gets.
// It has its own renderer and loop; the game is paused and not drawn while
// it is open, and nothing here touches the sim.

import * as THREE from 'three';
import { CameraRig } from '../camera.ts';
import { wheelCamera } from '../wheelCamera.ts';
import { game } from '../state.ts';
import { LAB_DEFAULTS, type LabTune, makeStations, type Station } from './stations.ts';

const STORE_KEY = 'greybox.animLab';

interface Slider {
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  get(t: LabTune): number;
  set(t: LabTune, v: number): void;
}

const spring = (part: 'body' | 'hands', partLabel: string): Slider[] => [
  {
    label: `${partLabel} speed (Hz)`,
    hint: 'How fast it catches up with where it should be. Low is floaty, high is snappy.',
    min: 0.5,
    max: 12,
    step: 0.1,
    get: (t) => t[part].f,
    set: (t, v) => (t[part].f = v),
  },
  {
    label: `${partLabel} damping`,
    hint: 'Below 1 it overshoots and wobbles; 1 settles without overshoot; above 1 is sluggish.',
    min: 0.05,
    max: 2,
    step: 0.05,
    get: (t) => t[part].z,
    set: (t, v) => (t[part].z = v),
  },
  {
    label: `${partLabel} anticipation`,
    hint: 'Above 1 it leads the motion; below 0 it winds up the other way first.',
    min: -1,
    max: 3,
    step: 0.1,
    get: (t) => t[part].r,
    set: (t, v) => (t[part].r = v),
  },
];

const scale = (key: 'lean' | 'armSwing' | 'armLoop' | 'bob' | 'lift' | 'kick' | 'reach' | 'crouch' | 'stride' | 'recoil', label: string, hint: string, max = 3): Slider => ({
  label,
  hint,
  min: 0,
  max,
  step: 0.05,
  get: (t) => t[key],
  set: (t, v) => (t[key] = v),
});

const SLIDERS: Slider[] = [
  ...spring('body', 'Body'),
  ...spring('hands', 'Hands'),
  scale('lean', 'Lean', 'Torso lean forward with speed, and the whole body tipping into bends.'),
  scale('armSwing', 'Arm swing', 'How far the arms swing against the legs.'),
  scale('armLoop', 'Arm loop', 'How far the hands go round a loop (forward high, back low) instead of a straight line.'),
  scale('bob', 'Pelvis bob', 'How much the hips rise and fall each step.'),
  scale('lift', 'Step height', 'How high each foot lifts while swinging.'),
  scale('kick', 'Heel kick', 'How high and far back the heel comes up as the foot leaves the ground.'),
  scale('reach', 'Foot reach', 'How far the foot reaches out past its landing spot before coming down.'),
  scale('crouch', 'Knee bend', 'How low the hips sit, bending the knees.'),
  scale('stride', 'Stride length', 'Length of each step; the pace changes to keep the same speed.', 2),
  scale('recoil', 'Recoil', 'How hard each shot kicks the hands and chest.', 4),
  {
    label: 'Knee bend limit (°)',
    hint: 'The furthest a knee may fold.',
    min: 60,
    max: 170,
    step: 1,
    get: (t) => t.kneeLimit,
    set: (t, v) => (t.kneeLimit = v),
  },
  {
    label: 'Elbow bend limit (°)',
    hint: 'The furthest an elbow may fold.',
    min: 60,
    max: 170,
    step: 1,
    get: (t) => t.elbowLimit,
    set: (t, v) => (t.elbowLimit = v),
  },
  {
    label: 'Time scale',
    hint: 'Slow motion below 1.',
    min: 0.05,
    max: 2,
    step: 0.05,
    get: (t) => t.timeScale,
    set: (t, v) => (t.timeScale = v),
  },
];

function freshTune(): LabTune {
  return { ...LAB_DEFAULTS, body: { ...LAB_DEFAULTS.body }, hands: { ...LAB_DEFAULTS.hands } };
}

function loadTune(): LabTune {
  const tune = freshTune();
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null') as Partial<LabTune> | null;
    if (saved) Object.assign(tune, saved, { body: { ...tune.body, ...saved.body }, hands: { ...tune.hands, ...saved.hands } });
  } catch {
    // a bad or missing save just means defaults
  }
  return tune;
}

const STYLE = `
#animLab { position: fixed; inset: 0; z-index: 30; background: #16171b; color: #d8dbe0; font: 13px system-ui, sans-serif; }
#animLab canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; }
#animLab .labels div { position: absolute; transform: translate(-50%, -100%); pointer-events: none; font-size: 12px; color: #9aa0aa; white-space: nowrap; }
#animLab .bar { position: absolute; left: 8px; top: 8px; display: flex; flex-wrap: wrap; gap: 6px; max-width: calc(100% - 16px); }
#animLab button { background: #2a2c32; color: inherit; border: 1px solid #3a3d44; border-radius: 8px; padding: 6px 10px; font: inherit; cursor: pointer; }
#animLab button.on { border-color: #6aa2ff; }
#animLab .panel { position: absolute; right: 8px; top: 52px; bottom: 8px; width: 280px; overflow: auto; background: rgba(30,31,36,.92); border: 1px solid #3a3d44; border-radius: 12px; padding: 10px 12px; }
#animLab .panel.hide { display: none; }
#animLab .panel h3 { margin: 4px 0 8px; font-size: 13px; }
#animLab .row { margin: 0 0 10px; }
#animLab .row label { display: flex; justify-content: space-between; }
#animLab .row input { width: 100%; }
#animLab .row p { margin: 2px 0 0; font-size: 11px; color: #8a909a; }
@media (max-width: 640px) { #animLab .panel { left: 8px; width: auto; top: auto; height: 45%; } }
`;

let close: (() => void) | null = null;

/** Open the lab over the game. Does nothing if it is already open. */
export function openAnimLab(): void {
  if (close) return;
  const wasPaused = game.paused;
  game.lab = true;
  game.paused = true;
  const tune = loadTune();
  const save = (): void => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(tune));
    } catch {
      // storage can be unavailable (private mode); the lab still works
    }
  };

  const root = document.createElement('div');
  root.id = 'animLab';
  const style = document.createElement('style');
  style.textContent = STYLE;
  root.appendChild(style);
  const canvas = document.createElement('canvas');
  root.appendChild(canvas);
  const labels = document.createElement('div');
  labels.className = 'labels';
  root.appendChild(labels);
  const bar = document.createElement('div');
  bar.className = 'bar';
  root.appendChild(bar);
  const panel = document.createElement('div');
  panel.className = 'panel';
  root.appendChild(panel);
  document.body.appendChild(root);

  // scene
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x16171b);
  // the same camera rig and controls as the game view, allowed closer in
  const rig = new CameraRig(3, 0);
  rig.bounds = { minX: -9, maxX: 14, minZ: -11, maxZ: 10 };
  rig.minDist = 1.5;
  rig.maxDist = 60;
  // low enough to watch the legs from the side
  rig.minPitch = (3 * Math.PI) / 180;
  rig.persp.near = 0.05;
  rig.target.dist = rig.current.dist = 26;
  rig.target.yaw = rig.current.yaw = 0.35;
  rig.target.pitch = rig.current.pitch = (30 * Math.PI) / 180;
  const stopCamera = cameraInput(rig, canvas);
  scene.add(new THREE.HemisphereLight(0xdfe6f0, 0x30323a, 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(11, 14, 6);
  sun.target.position.set(3, 0, 0);
  scene.add(sun.target);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 50 });
  scene.add(sun);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(36, 30), new THREE.MeshStandardMaterial({ color: 0x2c2e34, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.x = 3;
  floor.receiveShadow = true;
  scene.add(floor);
  const grid = new THREE.GridHelper(30, 30, 0x3a3d44, 0x26282d);
  grid.position.x = 3;
  grid.position.y = 0.002;
  scene.add(grid);

  const stations: Station[] = makeStations();
  const tags: HTMLDivElement[] = [];
  for (const station of stations) {
    scene.add(station.group);
    station.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    const tag = document.createElement('div');
    tag.textContent = station.label;
    labels.appendChild(tag);
    tags.push(tag);
  }

  // bar: back, focus a station, panel, joints, reset, copy
  const button = (text: string, onClick: () => void): HTMLButtonElement => {
    const b = document.createElement('button');
    b.textContent = text;
    b.addEventListener('click', onClick);
    bar.appendChild(b);
    return b;
  };
  button('Back to game', () => close?.());
  // centre a point `height` up (a figure's middle) at `distance`
  const focus = (at: THREE.Vector3, height: number, distance: number): void => {
    rig.target.dist = distance;
    const [x, z] = rig.groundBehind(at.x, at.z, height);
    rig.jumpTo(x, z);
  };
  button('All', () => focus(new THREE.Vector3(3, 0, 0), 0.9, 26));
  for (const station of stations) button(station.label, () => focus(station.origin, station.label === 'Ladder' ? 1.6 : 0.9, 7));
  const panelBtn = button('Settings', () => {
    panel.classList.toggle('hide');
    panelBtn.classList.toggle('on', !panel.classList.contains('hide'));
  });
  panelBtn.classList.add('on');

  // panel: sliders, joint markers, reset, copy
  const build = (): void => {
    panel.textContent = '';
    const h = document.createElement('h3');
    h.textContent = 'Springs, limits and gait';
    panel.appendChild(h);
    for (const s of SLIDERS) {
      const row = document.createElement('div');
      row.className = 'row';
      const label = document.createElement('label');
      const name = document.createElement('span');
      name.textContent = s.label;
      const value = document.createElement('span');
      value.textContent = String(s.get(tune));
      label.append(name, value);
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(s.min);
      input.max = String(s.max);
      input.step = String(s.step);
      input.value = String(s.get(tune));
      input.addEventListener('input', () => {
        s.set(tune, Number(input.value));
        value.textContent = input.value;
        save();
      });
      const hint = document.createElement('p');
      hint.textContent = s.hint;
      row.append(label, input, hint);
      panel.appendChild(row);
    }
    const joints = document.createElement('button');
    const showJoints = (): void => {
      joints.textContent = tune.showJoints ? 'Hide joint markers' : 'Show joint markers';
    };
    showJoints();
    joints.addEventListener('click', () => {
      tune.showJoints = !tune.showJoints;
      showJoints();
      save();
    });
    const reset = document.createElement('button');
    reset.textContent = 'Reset all';
    reset.addEventListener('click', () => {
      Object.assign(tune, freshTune());
      save();
      build();
    });
    const copy = document.createElement('button');
    copy.textContent = 'Copy settings';
    copy.title = 'Copies the values as text, to paste into a message';
    copy.addEventListener('click', () => {
      void navigator.clipboard?.writeText(JSON.stringify(tune)).then(
        () => (copy.textContent = 'Copied'),
        () => (copy.textContent = 'Copy failed'),
      );
    });
    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.flexWrap = 'wrap';
    row.style.gap = '6px';
    row.append(joints, reset, copy);
    panel.appendChild(row);
  };
  build();

  const resize = (): void => {
    const w = window.innerWidth;
    const hgt = window.innerHeight;
    renderer.setSize(w, hgt, false);
    rig.resize(w, hgt);
  };
  resize();
  window.addEventListener('resize', resize);
  // keys move the camera as in the game: W A S D or arrows pan, Q E rotate, R F tilt
  const held = new Set<string>();
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') close?.();
    else if ((event.target as HTMLElement)?.tagName !== 'INPUT' && !event.metaKey && !event.ctrlKey) held.add(event.code);
  };
  const onKeyUp = (event: KeyboardEvent): void => {
    held.delete(event.code);
  };
  const onBlur = (): void => held.clear();
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  const stepKeys = (dt: number): void => {
    const pan = rig.target.dist * 1.1 * dt;
    let right = 0;
    let forward = 0;
    if (held.has('KeyW') || held.has('ArrowUp')) forward += pan;
    if (held.has('KeyS') || held.has('ArrowDown')) forward -= pan;
    if (held.has('KeyA') || held.has('ArrowLeft')) right -= pan;
    if (held.has('KeyD') || held.has('ArrowRight')) right += pan;
    if (right || forward) rig.panRelative(right, forward);
    if (held.has('KeyQ')) rig.rotate(1.8 * dt);
    if (held.has('KeyE')) rig.rotate(-1.8 * dt);
    if (held.has('KeyR')) rig.tilt(1.2 * dt);
    if (held.has('KeyF')) rig.tilt(-1.2 * dt);
  };

  let frame = 0;
  let last = performance.now();
  const tmp = new THREE.Vector3();
  const tick = (now: number): void => {
    const real = Math.min(0.05, (now - last) / 1000);
    last = now;
    for (const station of stations) station.update(real * tune.timeScale, tune);
    stepKeys(real);
    rig.update(real);
    renderer.render(scene, rig.camera);
    stations.forEach((station, i) => {
      tmp.copy(station.origin).setY(station.label === 'Ladder' ? 3.8 : 2.3).project(rig.camera);
      const tag = tags[i];
      tag.style.display = tmp.z < 1 ? '' : 'none';
      tag.style.left = `${((tmp.x + 1) / 2) * window.innerWidth}px`;
      tag.style.top = `${((1 - tmp.y) / 2) * window.innerHeight}px`;
    });
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);

  close = () => {
    cancelAnimationFrame(frame);
    window.removeEventListener('resize', resize);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    stopCamera();
    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      }
    });
    renderer.dispose();
    root.remove();
    game.lab = false;
    game.paused = wasPaused;
    game.lastT = performance.now();
    close = null;
  };
}

/** Mouse, touch and wheel on the lab's view, as in the game: drag pans (any
 *  button, or one finger), Shift+drag or Alt+drag orbits (rotate and tilt),
 *  two fingers pan, pinch to zoom and twist to rotate, and the wheel does what
 *  it does in the game. Returns a function that removes the listeners. */
function cameraInput(rig: CameraRig, canvas: HTMLCanvasElement): () => void {
  const pointers = new Map<number, { x: number; y: number }>();
  let orbit = false;
  let pair: { mx: number; my: number; d: number; a: number } | null = null;
  const twoFingers = (): { mx: number; my: number; d: number; a: number } | null => {
    const [a, b] = [...pointers.values()];
    if (!a || !b) return null;
    return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, d: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)), a: Math.atan2(b.y - a.y, b.x - a.x) };
  };
  const down = (event: PointerEvent): void => {
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    orbit = event.shiftKey || event.altKey;
    pair = twoFingers();
    rig.vx = rig.vz = 0;
    event.preventDefault();
  };
  const move = (event: PointerEvent): void => {
    const p = pointers.get(event.pointerId);
    if (!p) return;
    const lx = p.x;
    const ly = p.y;
    p.x = event.clientX;
    p.y = event.clientY;
    if (pointers.size >= 2) {
      const now = twoFingers();
      if (!now || !pair) return;
      rig.panScreen(pair.mx, pair.my, now.mx, now.my);
      rig.zoomAt(now.mx, now.my, pair.d / now.d, true);
      let da = now.a - pair.a;
      if (da > Math.PI) da -= Math.PI * 2;
      if (da < -Math.PI) da += Math.PI * 2;
      rig.rotateAround(now.mx, now.my, da);
      pair = now;
    } else if (orbit) {
      rig.rotate(-(p.x - lx) * 0.008, true);
      rig.tilt((p.y - ly) * 0.006, true);
    } else rig.panScreen(lx, ly, p.x, p.y);
  };
  const up = (event: PointerEvent): void => {
    pointers.delete(event.pointerId);
    pair = twoFingers();
  };
  const wheel = (event: WheelEvent): void => {
    event.preventDefault();
    wheelCamera(rig, event);
  };
  const menu = (event: Event): void => event.preventDefault();
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', wheel, { passive: false });
  canvas.addEventListener('contextmenu', menu);
  return () => {
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up);
    canvas.removeEventListener('pointercancel', up);
    canvas.removeEventListener('wheel', wheel);
    canvas.removeEventListener('contextmenu', menu);
  };
}
