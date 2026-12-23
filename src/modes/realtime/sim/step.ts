// SPDX-License-Identifier: Apache-2.0
// The real-time mode's tick (its canonical rules: src/modes/realtime/rules/README.md):
// every system in a fixed order, so the same commands always give the same
// result. The engine has already applied the commands due; it advances the tick.

import { coolHeat, refreshVision } from '../../../sim/awareness.ts';
import { carFires, runOvers, setRams } from '../../../sim/carDamage.ts';
import { civilianThink, gawkers, updateIncidents } from '../../../sim/civilians.ts';
import { stepVehicles } from '../../../sim/driving.ts';
import { emsStep } from '../../../sim/emergency.ts';
import { resolveCombat } from '../../../sim/fighting.ts';
import { joinCorruptAllies, gangBackup, gangWord, hostileThink, huntNearestAgents } from '../../../sim/gangs.ts';
import { grenadeStep } from '../../../sim/grenades.ts';
import { lassoStep } from '../../../sim/lasso.ts';
import { lookStep } from '../../../sim/look.ts';
import { STANCES } from '#theme/content/combat.ts';
import { LOOK } from '#theme/content/movement.ts';
import { pickups } from '../../../sim/loadout.ts';
import { updateMission } from '../../../sim/mission.ts';
import { checkProgress, moveUnit, paceToArriveTogether, pushOutOfWalls, separate, startPerch, updateLayer } from '../../../sim/movement.ts';
import { arrivals, dispatchPolice, policeHeat, policeThink } from '../../../sim/police.ts';
import { trainRiders } from '../../../sim/riding.ts';
import { agentThink } from '../../../sim/squad.ts';
import { sideTactics, tacticStep } from '../../../sim/tactics.ts';
import { VISION_EVERY } from '../../../sim/tick.ts';
import { planStep } from './plans.ts';
import { AGENT, CIVILIAN, HOSTILE, POLICE, type Unit } from '../../../sim/unit.ts';
import type { World } from '../../../sim/worldState.ts';

/** How wary each unit is while it walks (look.ts): an agent as its stance
 *  says; an alerted gang member or officer LOOK.wary; anyone else looks the
 *  way it faces. */
function realtimeWariness(unit: Unit): number {
  if (unit.kind === AGENT) return STANCES[unit.stance].scan;
  if ((unit.kind === HOSTILE || unit.kind === POLICE) && unit.alert) return LOOK.wary;
  return -1;
}

/** One real-time tick: the systems in their order. */
export function realtimeStep(world: World): void {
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
  planStep(world);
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
  lookStep(world, realtimeWariness);
  grenadeStep(world);
  resolveCombat(world);
  pickups(world);
  updateIncidents(world);
  updateMission(world);
  if (world.tick % VISION_EVERY === 0) refreshVision(world);
}
