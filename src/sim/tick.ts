// SPDX-License-Identifier: Apache-2.0
// The tick: advancing the world one step (1/20 s) in a fixed order of systems,
// so the same commands always give the same result.

import { turnStep } from './turns.ts';
import { lassoStep } from './lasso.ts';
import { coolHeat, refreshVision } from './awareness.ts';
import { carFires, runOvers, setRams } from './carDamage.ts';
import { civilianThink, gawkers, updateIncidents } from './civilians.ts';
import type { Command } from './commands.ts';
import { emsStep } from './emergency.ts';
import { resolveCombat } from './fighting.ts';
import { grenadeStep } from './grenades.ts';
import { joinCorruptAllies, gangBackup, gangWord, hostileThink, huntNearestAgents } from './gangs.ts';
import { pickups } from './loadout.ts';
import { updateMission } from './mission.ts';
import { sideTactics, tacticStep } from './tactics.ts';
import { checkProgress, moveUnit, paceToArriveTogether, pushOutOfWalls, separate, startPerch, updateLayer } from './movement.ts';
import { applyCommand } from './orders.ts';
import { arrivals, dispatchPolice, policeHeat, policeThink } from './police.ts';
import { trainRiders } from './riding.ts';
import { agentThink } from './squad.ts';
import { AGENT, CIVILIAN, HOSTILE, POLICE } from './unit.ts';
import { stepVehicles } from './driving.ts';
import type { World } from './worldState.ts';
import { INCIDENT_EVERY } from '#theme/content/events.ts';
export { INCIDENT_EVERY };

export const CIV_PATHS_PER_TICK = 3;

export const REACT_PATHS_PER_TICK = 6;

export const VISION_EVERY = 4; // 5 Hz

/** A tick in turn play: only the action under way moves anything (turns.ts);
 *  no one thinks or fires on their own. */
function turnTick(world: World): void {
  turnStep(world);
  for (const unit of world.units) {
    if (unit.ride) continue;
    moveUnit(unit, world.map, world.units);
    updateLayer(world.map, unit, world.units);
  }
  separate(world);
  for (const unit of world.units) if (!unit.ride) pushOutOfWalls(world.map, unit);
  grenadeStep(world);
  if (world.shots.length) world.shots = world.shots.filter((shot) => world.tick - shot.tick < 6);
  for (const unit of world.units) if (unit.dazed > 0) unit.dazed--;
  if (world.tick % VISION_EVERY === 0) refreshVision(world);
  world.tick++;
}

/** Advance one tick. */
export function stepWorld(world: World): void {
  // scheduled commands (replays, scenarios)
  if (world.queue.length) {
    const due = world.queue.filter((command) => (command.tick ?? 0) <= world.tick);
    if (due.length) {
      world.queue = world.queue.filter((command) => (command.tick ?? 0) > world.tick);
      for (const command of due) {
        world.log.push({ ...command, tick: world.tick } as Command);
        applyCommand(world, command);
      }
    }
  }
  // Reset after commands so live issue() and replayed commands see the same budget.
  world.stats.pathsThisTick = 0;
  if (world.turn) {
    turnTick(world);
    return;
  }
  gawkers(world);
  for (const unit of world.units) if (unit.kind === CIVILIAN && !unit.tether) civilianThink(world, unit);
  policeHeat(world);
  dispatchPolice(world);
  huntNearestAgents(world);
  joinCorruptAllies(world);
  for (const unit of world.units) if (unit.kind === HOSTILE && unit.hp > 0 && !unit.tether) hostileThink(world, unit);
  coolHeat(world);
  gangWord(world);
  // a squad can leave the map mid-loop, so walk a copy
  for (const unit of world.units.filter((other) => other.kind === POLICE && other.hp > 0 && !other.tether)) policeThink(world, unit);
  for (const unit of world.units) if (unit.kind === AGENT && unit.hp > 0) agentThink(world, unit);
  // agents going after someone with the lasso, and captives pulled along (after
  // the agents' own orders, so a lasso order outlasts the tick it was given in)
  lassoStep(world);
  sideTactics(world);
  tacticStep(world);
  paceToArriveTogether(world);
  setRams(world);
  stepVehicles(world);
  trainRiders(world);
  runOvers(world);
  arrivals(world);
  carFires(world);
  gangBackup(world);
  emsStep(world);
  for (const unit of world.units) {
    if (unit.ride) continue;
    moveUnit(unit, world.map, world.units);
    updateLayer(world.map, unit, world.units);
    startPerch(world.map, unit, world.units);
  }
  separate(world);
  for (const unit of world.units) if (!unit.ride) pushOutOfWalls(world.map, unit);
  for (const unit of world.units) checkProgress(world, unit);
  grenadeStep(world);
  resolveCombat(world);
  pickups(world);
  updateIncidents(world);
  updateMission(world);
  if (world.tick % VISION_EVERY === 0) refreshVision(world);
  world.tick++;
}
