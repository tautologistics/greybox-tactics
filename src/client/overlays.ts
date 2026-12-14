// HTML overlays drawn over the 3D view: agents' floating numbers with their
// faint lines down, and edge arrows for agents off screen. Numbers float above
// the tallest thing nearby so they never hide behind a building.

import { $ } from './dom.ts';
import { game } from './state.ts';
import { setSelection, agentList } from './selection.ts';
import { jumpCameraTo } from './cameraViews.ts';
import { rig, selected } from './stage.ts';
import { AGENT } from '../sim/index.ts';
import { mm } from './view/kit.ts';
import { standY } from './height.ts';
import { knownIncidents } from './status.ts';
import { PITCH_MIN, PITCH_MAX } from './camera.ts';


export const badgeLayer = $('badges');

export const badgePool: HTMLDivElement[] = [];

export const edgePool: HTMLDivElement[] = [];

export const stemPool: HTMLDivElement[] = [];

/** How high each agent's number floats (metres), eased so it glides rather than bobs. */
export const labelLift = new Map<number, number>();

/** Tiles per side of a skyline cell, and how far (tiles) an agent's number looks for the tallest thing. */
export const SKY_CELL = 8;

export const LABEL_REACH = 32;

/** Seconds the floating numbers take to settle most of the way to a new height. */
export const LABEL_EASE = 2.5;

/** Tallest thing (metres) within a wide radius of a world point: buildings and the raised decks, by coarse cells. */
export function skylineNear(x: number, z: number): number {
  const map = game.world.map;
  if (!game.skyMap || game.skyMap.m !== map) {
    const nx = Math.ceil(map.w / SKY_CELL);
    const ny = Math.ceil(map.h / SKY_CELL);
    const top = new Float32Array(nx * ny);
    const deckH = Math.max(map.rail?.h ?? 0, map.skyway?.h ?? 0) / 10 + 1.2;
    for (let ty = 0; ty < map.h; ty++) {
      for (let tx = 0; tx < map.w; tx++) {
        const i = ty * map.w + tx;
        const h = map.blocked[i] ? (map.height[i] || 10) / 10 : map.deck && map.deck[i] ? deckH : 0;
        const c = Math.floor(ty / SKY_CELL) * nx + Math.floor(tx / SKY_CELL);
        if (h > top[c]) top[c] = h;
      }
    }
    game.skyMap = { m: map, nx, ny, top };
  }
  const { nx, ny, top } = game.skyMap;
  const r = Math.ceil(LABEL_REACH / SKY_CELL);
  const cx = Math.floor(x / SKY_CELL);
  const cz = Math.floor(z / SKY_CELL);
  let best = 0;
  for (let cy = Math.max(0, cz - r); cy <= Math.min(ny - 1, cz + r); cy++) {
    for (let c = Math.max(0, cx - r); c <= Math.min(nx - 1, cx + r); c++) best = Math.max(best, top[cy * nx + c]);
  }
  return best;
}

export function poolGet(pool: HTMLDivElement[], i: number, cls: string, withArrow: boolean): HTMLDivElement {
  let el = pool[i];
  if (!el) {
    el = document.createElement('div');
    el.className = cls;
    if (withArrow) el.innerHTML = '<span></span><i></i>';
    badgeLayer.appendChild(el);
    pool[i] = el;
    if (withArrow) {
      el.addEventListener('click', () => {
        const x = Number(el.dataset.x);
        const z = Number(el.dataset.z);
        const id = el.dataset.id ? Number(el.dataset.id) : null;
        if (id !== null && !Number.isNaN(id)) setSelection([id]);
        jumpCameraTo(x, z, Math.min(rig.t.dist, 40));
      });
    }
  }
  return el;
}

export function drawOverlays(alpha: number): void {
  let bi = 0;
  let ei = 0;
  let si = 0;
  const now = performance.now();
  const dt = game.labelClock ? Math.min(0.25, (now - game.labelClock) / 1000) : 0;
  game.labelClock = now;
  const ease = 1 - Math.exp(-dt / LABEL_EASE);
  const W = rig.w;
  const H = rig.h;
  const inset = 30;
  const topInset = 60;
  const ids = agentList();
  const place = (x: number, z: number, label: string, cls: string, id: number | null, foot = 0, top = 1.15): void => {
    const point = rig.project(x, foot + 1.15, z);
    const behind = point.z > 1;
    if (!behind && point.x > 0 && point.x < W && point.y > 0 && point.y < H) {
      if (cls === 'inc') return;
      // the number floats high over the agent; when that is above the screen's top, it waits at the edge
      const up = rig.project(x, top, z);
      const q = up.z <= 1 ? up : rig.project(x, foot + 2.6, z);
      if (q.y < 22) q.y = 22;
      const sel = id !== null && selected.has(id);
      const b = poolGet(badgePool, bi++, 'badge', false);
      b.style.display = 'block';
      b.style.left = `${q.x}px`;
      b.style.top = `${q.y}px`;
      b.textContent = label;
      b.classList.toggle('sel', sel);
      // a faint line from the number down toward the agent's head, fading out just short of it
      const head = rig.project(x, foot + 1.9, z);
      const dx = head.x - q.x;
      const dy = head.y - q.y;
      const len = Math.hypot(dx, dy) - 8;
      if (len > 6 && head.z <= 1) {
        const st = poolGet(stemPool, si++, 'stem', false);
        st.style.display = 'block';
        st.style.left = `${q.x}px`;
        st.style.top = `${q.y}px`;
        st.style.height = `${len}px`;
        st.style.transform = `rotate(${Math.atan2(dy, dx) - Math.PI / 2}rad)`;
        st.classList.toggle('sel', sel);
      }
      return;
    }
    let dx = point.x - W / 2;
    let dy = point.y - H / 2;
    if (behind) {
      dx = -dx;
      dy = -dy;
    }
    const sx = (W / 2 - inset) / Math.max(1e-6, Math.abs(dx));
    const sy = (H / 2 - topInset) / Math.max(1e-6, Math.abs(dy));
    const s = Math.min(sx, sy);
    const e = poolGet(edgePool, ei++, 'edge', true);
    e.style.display = 'flex';
    e.className = cls === 'inc' ? 'edge inc' : 'edge';
    e.style.left = `${W / 2 + dx * s}px`;
    e.style.top = `${H / 2 + dy * s}px`;
    (e.firstChild as HTMLElement).textContent = label;
    (e.lastChild as HTMLElement).style.transform = `rotate(${Math.atan2(dy, dx)}rad) translateX(16px)`;
    e.dataset.x = String(x);
    e.dataset.z = String(z);
    e.dataset.id = id === null ? '' : String(id);
  };
  game.world.units.forEach((unit, i) => {
    if (unit.kind !== AGENT) return;
    const x = mm(game.prev[i * 2] + (unit.x - game.prev[i * 2]) * alpha);
    const z = mm(game.prev[i * 2 + 1] + (unit.y - game.prev[i * 2 + 1]) * alpha);
    const foot = standY(game.world.map, unit.layer, game.prev[i * 2] + (unit.x - game.prev[i * 2]) * alpha, game.prev[i * 2 + 1] + (unit.y - game.prev[i * 2 + 1]) * alpha);
    // float the number just clear of the local skyline, or a little over the agent's head
    const want = Math.max(foot + 2.6, skylineNear(x, z) + 1.4);
    const was = labelLift.get(unit.id);
    const lift = was === undefined ? want : was + (want - was) * ease;
    labelLift.set(unit.id, lift);
    place(x, z, String(ids.indexOf(unit.id) + 1), '', unit.id, foot, lift);
  });
  for (const inc of knownIncidents()) place(inc.x, inc.z, inc.echo ? '?' : '!', 'inc', null);
  for (let i = bi; i < badgePool.length; i++) badgePool[i].style.display = 'none';
  for (let i = ei; i < edgePool.length; i++) edgePool[i].style.display = 'none';
  for (let i = si; i < stemPool.length; i++) stemPool[i].style.display = 'none';
}

export function updatePuck(): void {
  const dot = $('puckDot');
  const puck = $('puck');
  const size = puck.clientWidth;
  const t = (rig.c.pitch - PITCH_MIN) / (PITCH_MAX - PITCH_MIN); // 0 low .. 1 top-down
  const r = size / 2 - 22;
  dot.style.top = `${size / 2 - 11 + (0.5 - t) * 2 * r}px`;
  dot.style.left = `${size / 2 - 11}px`;
  $('compass').style.transform = `rotate(${rig.c.yaw}rad)`;
}
