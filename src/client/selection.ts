// SPDX-License-Identifier: Apache-2.0
// Selecting agents: picking by tap or box, toggling, and subgroups that are
// selected together.

import { selected, rig, scene, mini } from './stage.ts';
import { type Unit, unitById, agents, AGENT } from '../sim/index.ts';
import { game } from './state.ts';
import { FIGURE_HEIGHT, mm } from './view/kit.ts';
import { jumpCameraTo } from './cameraViews.ts';
import { standY } from './height.ts';
import { refreshButtons } from './controls.ts';
import { SUBGROUPS, SUBGROUP_COLORS } from './groups.ts';

/** An agent is picked by its projected position this far (m) above where it stands. */
const PICK_HEIGHT = 0.45;

/** Height (metres) of a unit's middle as drawn: on its roof or walkway, or aboard a train. */
function bodyHeight(unit: Unit): number {
  const rail = game.world.map.rail;
  // train riders are drawn as the carriage, whose floor is about a metre above the track bed
  const floor = unit.ride < 0 && rail ? rail.height / 10 + 1 : standY(game.world.map, unit.layer, unit.x, unit.y);
  return floor + FIGURE_HEIGHT / 2;
}

/** The selection's centre in scene metres: [x, z, height above the ground]. */
export function selectionCentre(): [number, number, number] | null {
  let x = 0;
  let z = 0;
  let height = 0;
  let count = 0;
  for (const id of selected) {
    const unit = unitById(game.world, id);
    if (!unit) continue;
    x += mm(unit.x);
    z += mm(unit.y);
    height += bodyHeight(unit);
    count++;
  }
  return count ? [x / count, z / count, height / count] : null;
}

/**
 * The ground point the camera should aim at to centre the selection on screen. Agents
 * up on a roof, walkway or train would otherwise show well above the middle of a tilted
 * view, because the camera aims at the ground under them.
 */
export function selectionAimPoint(): [number, number] | null {
  const centre = selectionCentre();
  return centre ? rig.groundBehind(centre[0], centre[1], centre[2]) : null;
}

export function focusSelection(): void {
  const aim = selectionAimPoint();
  if (aim) jumpCameraTo(aim[0], aim[1], Math.min(rig.target.dist, 40));
}

export function agentList(): number[] {
  return agents(game.world).map((unit) => unit.id);
}

/** Nearest agent to a screen point within radius pixels. */
export function pickAgent(sx: number, sy: number, radius: number): number | null {
  let best: number | null = null;
  let bd = radius * radius;
  for (const unit of game.world.units) {
    if (unit.kind !== AGENT || unit.hp <= 0) continue;
    const point = rig.project(mm(unit.x), standY(game.world.map, unit.layer, unit.x, unit.y) + PICK_HEIGHT, mm(unit.y));
    if (point.z > 1) continue;
    const distanceSq = (point.x - sx) ** 2 + (point.y - sy) ** 2;
    if (distanceSq < bd) {
      bd = distanceSq;
      best = unit.id;
    }
  }
  return best;
}

export function selectInRect(x0: number, y0: number, x1: number, y1: number, add: boolean): void {
  const [ax, bx] = x0 < x1 ? [x0, x1] : [x1, x0];
  const [ay, by] = y0 < y1 ? [y0, y1] : [y1, y0];
  if (!add) selected.clear();
  for (const unit of game.world.units) {
    if (unit.kind !== AGENT || unit.hp <= 0) continue;
    const point = rig.project(mm(unit.x), standY(game.world.map, unit.layer, unit.x, unit.y) + PICK_HEIGHT, mm(unit.y));
    if (point.z <= 1 && point.x >= ax && point.x <= bx && point.y >= ay && point.y <= by) selected.add(unit.id);
  }
  refreshButtons();
}

export function isAlive(id: number): boolean {
  const unit = unitById(game.world, id);
  return !!unit && unit.hp > 0;
}

export function setSelection(ids: number[], add = false): void {
  if (!add) selected.clear();
  for (const id of ids) if (isAlive(id)) selected.add(id);
  refreshButtons();
}

export function toggleSelected(id: number): void {
  // a subgroup is toggled as one
  const on = !selected.has(id);
  for (const group of withGroup(id)) {
    if (!on) selected.delete(group);
    else if (isAlive(group)) selected.add(group);
  }
  refreshButtons();
}

// subgroups: agents tagged 1..SUBGROUPS are selected together
export const subgroup = new Map<number, number>();

/** Living agents in a subgroup. */
export function groupMembers(group: number): number[] {
  return agentList().filter((agentId) => subgroup.get(agentId) === group && isAlive(agentId));
}

export const groupTaps = new Map<number, number>();

/** Select a subgroup; a second tap soon after brings the camera to it. */
export function pickGroup(group: number): void {
  const ids = groupMembers(group);
  if (!ids.length) return;
  const now = performance.now();
  setSelection(ids);
  if (now - (groupTaps.get(group) ?? 0) < 350) focusSelection();
  groupTaps.set(group, now);
}

/** The agent plus everyone in its subgroup. */
export function withGroup(id: number): number[] {
  const group = subgroup.get(id) ?? 0;
  return group ? agentList().filter((agentId) => subgroup.get(agentId) === group) : [id];
}

export function setSubgroup(ids: number[], group: number): void {
  for (const id of ids) {
    if (group) subgroup.set(id, group);
    else subgroup.delete(id);
  }
  refreshSubgroups();
}

export function refreshSubgroups(): void {
  document.querySelectorAll<HTMLButtonElement>('#squadRow .sgBtn').forEach((button) => {
    const group = subgroup.get(Number(button.dataset.id)) ?? 0;
    button.textContent = group ? String(group) : '·';
    button.dataset.sg = String(group);
    button.title = group ? `In subgroup ${group}: tap to change` : 'Not in a subgroup: tap to put in subgroup 1';
  });
  document.querySelectorAll<HTMLButtonElement>('#squadRow .agentChip').forEach((button) => {
    button.dataset.sg = String(subgroup.get(Number(button.dataset.id)) ?? 0);
  });
  // one button per subgroup in use: tap selects it, double tap brings the camera
  const bar = document.getElementById('groupBar');
  if (!bar) return;
  bar.textContent = '';
  for (let group = 1; group <= SUBGROUPS; group++) {
    const count = groupMembers(group).length;
    if (!count) continue;
    const button = document.createElement('button');
    button.className = 'groupBtn';
    button.dataset.sg = String(group);
    button.textContent = `G${group}`;
    button.title = `Subgroup ${group}, ${count} agent${count > 1 ? 's' : ''} (Alt+${group}; double tap to look)`;
    button.style.borderColor = SUBGROUP_COLORS[group];
    button.addEventListener('pointerdown', (event) => event.stopPropagation());
    button.addEventListener('click', () => pickGroup(group));
    bar.appendChild(button);
  }
}

/** Start-up wiring for this part of the interface; main.ts runs each part's in turn. */
export function setupSelection(): void {
  scene.groups = subgroup;
  mini.groups = subgroup;
}
