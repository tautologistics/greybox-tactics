// SPDX-License-Identifier: Apache-2.0
// The mission on screen: the objective bar, jumping to the objective, progress
// toasts and the result screen.

import { game } from './state.ts';
import { MISSION_RUNNING, unitById, MISSION_EXTRACT, MISSION_WON, agents, EXTRACT_RADIUS, TICK_HZ } from '../sim/index.ts';
import { settings } from './settings.ts';
import { mm } from './view/kit.ts';
import { toast } from './status.ts';
import { jumpCameraTo } from './cameraViews.ts';
import { rig } from './stage.ts';
import { $ } from './dom.ts';
import { setPaused } from './controls.ts';
import { intelShown } from './visibility.ts';

/** Jumping to the objective keeps the zoom, but no further out than this (m). */
const JUMP_MAX_DIST = 50;

/** Where the current objective is, in metres: the target (if in sight, else its post), then extraction. */
export function objectiveAt(): [number, number] | null {
  const ms = game.world.mission;
  if (!ms) return null;
  if (ms.state === MISSION_RUNNING) {
    const target = unitById(game.world, ms.target);
    const seen = target && intelShown(game.world, settings.fogMode, target.x, target.y);
    return seen && target ? [mm(target.x), mm(target.y)] : [mm(ms.postX), mm(ms.postY)];
  }
  return [mm(ms.ex), mm(ms.ey)];
}

export function jumpToObjective(): void {
  const objective = objectiveAt();
  if (!objective) return toast('No mission in this city');
  jumpCameraTo(objective[0], objective[1], Math.min(rig.target.dist, JUMP_MAX_DIST));
}

export function updateObjective(): void {
  const el = $('objective');
  const ms = game.world.mission;
  el.style.display = ms ? '' : 'none';
  if (!ms) return;
  const text =
    ms.state === MISSION_RUNNING
      ? 'Eliminate the target'
      : ms.state === MISSION_EXTRACT
        ? 'Get every agent to extraction'
        : ms.state === MISSION_WON
          ? 'Mission complete'
          : 'Mission failed';
  if (el.dataset.t !== text) {
    el.dataset.t = text;
    $('objText').textContent = text;
  }
  el.className = `s${ms.state}`;
  // during extraction, count who is already there
  if (ms.state === MISSION_EXTRACT) {
    const live = agents(game.world).filter((unit) => unit.hp > 0);
    const there = live.filter((unit) => Math.hypot(unit.x - ms.ex, unit.y - ms.ey) <= EXTRACT_RADIUS).length;
    $('objCount').textContent = `${there}/${live.length}`;
  } else $('objCount').textContent = '';
}

/** Mission progress toasts and the result screen. */
export function watchMission(): void {
  const ms = game.world.mission;
  if (!ms || ms.state === game.missionSeen) return;
  game.missionSeen = ms.state;
  updateObjective();
  if (ms.state === MISSION_EXTRACT) {
    toast('Target down. Alarm raised. Get every agent to extraction.', 4000);
    return;
  }
  if (ms.state < MISSION_WON) return;
  const won = ms.state === MISSION_WON;
  const live = agents(game.world).filter((unit) => unit.hp > 0).length;
  const secs = Math.floor(ms.endTick / TICK_HZ);
  $('resultTitle').textContent = won ? 'Mission complete' : 'Mission failed';
  const lv = game.world.opts.level;
  $('resultLine').textContent = won
    ? `Mission ${lv}: target eliminated and ${live} of ${agents(game.world).length} agents extracted in ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}. Enemies get tougher next mission.`
    : `Mission ${lv}: every agent is down.`;
  $('nextCityBtn').textContent = won ? `Mission ${lv + 1}` : 'New city';
  $('nextCityBtn').dataset.won = won ? '1' : '';
  $('resultSheet').classList.add('open');
  if (!game.paused) setPaused(true);
}

export function snapshotPrev(): void {
  const unitCount = game.world.units.length;
  if (game.prev.length !== unitCount * 2) game.prev = new Float64Array(unitCount * 2);
  for (let i = 0; i < unitCount; i++) {
    game.prev[i * 2] = game.world.units[i].x;
    game.prev[i * 2 + 1] = game.world.units[i].y;
  }
  const carCount = game.world.vehicles.length;
  if (game.prevCars.length !== carCount * 2) game.prevCars = new Float64Array(carCount * 2);
  for (let i = 0; i < carCount; i++) {
    game.prevCars[i * 2] = game.world.vehicles[i].x;
    game.prevCars[i * 2 + 1] = game.world.vehicles[i].y;
  }
}
