// Selecting agents: picking by tap or box, toggling, and subgroups that are
// selected together.

import { selected, rig, scene, mini } from './stage.ts';
import { unitById, agents, AGENT } from '../sim/index.ts';
import { game } from './state.ts';
import { mm } from './view/kit.ts';
import { jump } from './cameraViews.ts';
import { standY } from './height.ts';
import { refreshButtons } from './controls.ts';
import { SUBGROUPS, SUBGROUP_COLORS } from './groups.ts';

export function selectionCentre(): [number, number] | null {
  let x = 0;
  let z = 0;
  let n = 0;
  for (const id of selected) {
    const u = unitById(game.world, id);
    if (!u) continue;
    x += mm(u.x);
    z += mm(u.y);
    n++;
  }
  return n ? [x / n, z / n] : null;
}

export function focusSelection(): void {
  const c = selectionCentre();
  if (c) jump(c[0], c[1], Math.min(rig.t.dist, 40));
}

export function agentList(): number[] {
  return agents(game.world).map((u) => u.id);
}

/** Nearest agent to a screen point within radius pixels. */
export function pickAgent(sx: number, sy: number, radius: number): number | null {
  let best: number | null = null;
  let bd = radius * radius;
  for (const u of game.world.units) {
    if (u.kind !== AGENT || u.hp <= 0) continue;
    const p = rig.project(mm(u.x), standY(game.world.map, u.layer, u.x, u.y) + 0.45, mm(u.y));
    if (p.z > 1) continue;
    const d = (p.x - sx) ** 2 + (p.y - sy) ** 2;
    if (d < bd) {
      bd = d;
      best = u.id;
    }
  }
  return best;
}

export function selectInRect(x0: number, y0: number, x1: number, y1: number, add: boolean): void {
  const [ax, bx] = x0 < x1 ? [x0, x1] : [x1, x0];
  const [ay, by] = y0 < y1 ? [y0, y1] : [y1, y0];
  if (!add) selected.clear();
  for (const u of game.world.units) {
    if (u.kind !== AGENT || u.hp <= 0) continue;
    const p = rig.project(mm(u.x), standY(game.world.map, u.layer, u.x, u.y) + 0.45, mm(u.y));
    if (p.z <= 1 && p.x >= ax && p.x <= bx && p.y >= ay && p.y <= by) selected.add(u.id);
  }
  refreshButtons();
}

export function alive(id: number): boolean {
  const u = unitById(game.world, id);
  return !!u && u.hp > 0;
}

export function setSelection(ids: number[], add = false): void {
  if (!add) selected.clear();
  for (const id of ids) if (alive(id)) selected.add(id);
  refreshButtons();
}

export function toggleSelected(id: number): void {
  // a subgroup is toggled as one
  const on = !selected.has(id);
  for (const g of withGroup(id)) {
    if (!on) selected.delete(g);
    else if (alive(g)) selected.add(g);
  }
  refreshButtons();
}

// subgroups: agents tagged 1..SUBGROUPS are selected together
export const subgroup = new Map<number, number>();

/** Living agents in subgroup g. */
export function groupMembers(g: number): number[] {
  return agentList().filter((a) => subgroup.get(a) === g && alive(a));
}

export const groupTaps = new Map<number, number>();

/** Select subgroup g; a second tap soon after brings the camera to it. */
export function pickGroup(g: number): void {
  const ids = groupMembers(g);
  if (!ids.length) return;
  const now = performance.now();
  setSelection(ids);
  if (now - (groupTaps.get(g) ?? 0) < 350) focusSelection();
  groupTaps.set(g, now);
}

/** The agent plus everyone in its subgroup. */
export function withGroup(id: number): number[] {
  const g = subgroup.get(id) ?? 0;
  return g ? agentList().filter((a) => subgroup.get(a) === g) : [id];
}

export function setSubgroup(ids: number[], g: number): void {
  for (const id of ids) {
    if (g) subgroup.set(id, g);
    else subgroup.delete(id);
  }
  refreshSubgroups();
}

export function refreshSubgroups(): void {
  document.querySelectorAll<HTMLButtonElement>('#squadRow .sgBtn').forEach((b) => {
    const g = subgroup.get(Number(b.dataset.id)) ?? 0;
    b.textContent = g ? String(g) : '·';
    b.dataset.sg = String(g);
    b.title = g ? `In subgroup ${g}: tap to change` : 'Not in a subgroup: tap to put in subgroup 1';
  });
  document.querySelectorAll<HTMLButtonElement>('#squadRow .agentChip').forEach((b) => {
    b.dataset.sg = String(subgroup.get(Number(b.dataset.id)) ?? 0);
  });
  // one button per subgroup in use: tap selects it, double tap brings the camera
  const bar = document.getElementById('groupBar');
  if (!bar) return;
  bar.textContent = '';
  for (let g = 1; g <= SUBGROUPS; g++) {
    const n = groupMembers(g).length;
    if (!n) continue;
    const b = document.createElement('button');
    b.className = 'groupBtn';
    b.dataset.sg = String(g);
    b.textContent = `G${g}`;
    b.title = `Subgroup ${g}, ${n} agent${n > 1 ? 's' : ''} (Alt+${g}; double tap to look)`;
    b.style.borderColor = SUBGROUP_COLORS[g];
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    b.addEventListener('click', () => pickGroup(g));
    bar.appendChild(b);
  }
}

/** Start-up wiring for this part of the interface; main.ts runs each part's in turn. */
export function setupSelection(): void {
  scene.groups = subgroup;
  mini.groups = subgroup;
}
