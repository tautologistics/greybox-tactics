// SPDX-License-Identifier: Apache-2.0
// The mission on screen: the objective bar, jumping to the objective, progress
// toasts and the result screen.

import { game } from './state.ts';
import { MISSION_EXTRACT, MISSION_WON, agents, EXTRACT_RADIUS, TICK_HZ, unitById, KIND_ESCORT, KIND_RESCUE, KIND_SABOTAGE, KIND_SUBDUE } from '../sim/index.ts';
import { objectiveSpot, objectiveText, sabotageAim } from './missionFocus.ts';

/** What was destroyed, by sabotage target (SABOTAGE_TARGETS order). */
const SABOTAGE_NOUN = ['Vehicle', 'Device', 'Building'];
import { settings } from './settings.ts';
import { mm } from './view/kit.ts';
import { toast } from './status.ts';
import { jumpCameraTo } from './cameraViews.ts';
import { rig } from './stage.ts';
import { $ } from './dom.ts';
import { setPaused } from './controls.ts';

/** Jumping to the objective keeps the zoom, but no further out than this (m). */
const JUMP_MAX_DIST = 50;

/** Where the current objective is, in metres (missionFocus.ts): the deed's spot, then extraction. */
export function objectiveAt(): [number, number] | null {
  const spot = objectiveSpot(game.world, settings.fogMode);
  return spot ? [mm(spot[0]), mm(spot[1])] : null;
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
  const text = objectiveText(game.world);
  if (el.dataset.t !== text) {
    el.dataset.t = text;
    $('objText').textContent = text;
  }
  el.className = `s${ms.state}`;
  // during extraction, count who is already there
  if (ms.state === MISSION_EXTRACT) {
    const live = agents(game.world).filter((unit) => unit.hp > 0);
    // the person in the squad's charge counts too
    const ward = ms.ward ? unitById(game.world, ms.ward) : undefined;
    const all = ward && ward.hp > 0 ? [...live, ward] : live;
    const there = all.filter((unit) => Math.hypot(unit.x - ms.ex, unit.y - ms.ey) <= EXTRACT_RADIUS).length;
    $('objCount').textContent = `${there}/${all.length}`;
  } else $('objCount').textContent = '';
}

/** Mission progress toasts and the result screen. */
export function watchMission(): void {
  const ms = game.world.mission;
  if (!ms || ms.state === game.missionSeen) return;
  game.missionSeen = ms.state;
  updateObjective();
  if (ms.state === MISSION_EXTRACT) {
    // (an escort starts here: its briefing said it)
    if (ms.kind === KIND_ESCORT) return;
    const done = ms.kind === KIND_SUBDUE ? 'Target caught' : ms.kind === KIND_RESCUE ? 'Hostage freed' : ms.kind === KIND_SABOTAGE ? `${SABOTAGE_NOUN[sabotageAim(game.world)] ?? 'Target'} destroyed` : 'Target down';
    const who = ms.kind === KIND_RESCUE ? 'every agent and the hostage' : ms.kind === KIND_SUBDUE ? 'every agent and the target, held on the lasso,' : 'every agent';
    toast(`${done}. Alarm raised. Get ${who} to extraction.`, 4000);
    return;
  }
  if (ms.state < MISSION_WON) return;
  const won = ms.state === MISSION_WON;
  const live = agents(game.world).filter((unit) => unit.hp > 0).length;
  const secs = Math.floor(ms.endTick / TICK_HZ);
  $('resultTitle').textContent = won ? 'Mission complete' : 'Mission failed';
  const lv = game.world.opts.level;
  const deed = ms.kind === KIND_SUBDUE ? 'target taken alive' : ms.kind === KIND_ESCORT ? 'client delivered' : ms.kind === KIND_RESCUE ? 'hostage rescued' : ms.kind === KIND_SABOTAGE ? `${(SABOTAGE_NOUN[sabotageAim(game.world)] ?? 'target').toLowerCase()} destroyed` : 'target eliminated';
  const ward = ms.ward ? unitById(game.world, ms.ward) : undefined;
  const lost = live === 0 ? 'every agent is down' : ms.kind === KIND_ESCORT ? 'the client is dead' : ms.kind === KIND_SUBDUE ? 'the target is dead' : 'the hostage is dead';
  $('resultLine').textContent = won
    ? `Mission ${lv}: ${deed} and ${live} of ${agents(game.world).length} agents extracted in ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}. Enemies get tougher next mission.`
    : `Mission ${lv}: ${ward && ward.hp <= 0 && live > 0 ? lost : 'every agent is down'}.`;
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
