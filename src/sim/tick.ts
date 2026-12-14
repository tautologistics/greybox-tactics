// The tick: advancing the world one step (1/20 s) in a fixed order of systems,
// so the same commands always give the same result.

import { coolHeat, refreshVision } from './awareness.ts';
import { carFires, runOvers, setRams } from './carDamage.ts';
import { civilianThink, gawkers, updateIncidents } from './civilians.ts';
import type { Command } from './commands.ts';
import { emsStep } from './emergency.ts';
import { combat } from './fighting.ts';
import { allies, gangBackup, gangWord, hostileThink, hunt } from './gangs.ts';
import { pickups } from './loadout.ts';
import { updateMission } from './mission.ts';
import { checkProgress, moveUnit, pace, pushOutOfWalls, separate, updateLayer } from './movement.ts';
import { applyCommand } from './orders.ts';
import { arrivals, dispatchPolice, policeHeat, policeThink } from './police.ts';
import { trainRiders } from './riding.ts';
import { agentThink } from './squad.ts';
import { AGENT, CIVILIAN, HOSTILE, POLICE } from './unit.ts';
import { stepVehicles } from './vehicle.ts';
import type { World } from './worldState.ts';

export const CIV_PATHS_PER_TICK = 3;

export const REACT_PATHS_PER_TICK = 6;

export const INCIDENT_EVERY = 500; // 25 s

export const VISION_EVERY = 4; // 5 Hz

/** Advance one tick. */
export function step(w: World): void {
  // scheduled commands (replays, scenarios)
  if (w.queue.length) {
    const due = w.queue.filter((c) => (c.tick ?? 0) <= w.tick);
    if (due.length) {
      w.queue = w.queue.filter((c) => (c.tick ?? 0) > w.tick);
      for (const c of due) {
        w.log.push({ ...c, tick: w.tick } as Command);
        applyCommand(w, c);
      }
    }
  }
  // Reset after commands so live issue() and replayed commands see the same budget.
  w.stats.pathsThisTick = 0;
  gawkers(w);
  for (const u of w.units) if (u.kind === CIVILIAN) civilianThink(w, u);
  policeHeat(w);
  dispatchPolice(w);
  hunt(w);
  allies(w);
  for (const u of w.units) if (u.kind === HOSTILE && u.hp > 0) hostileThink(w, u);
  coolHeat(w);
  gangWord(w);
  // a squad can leave the map mid-loop, so walk a copy
  for (const u of w.units.filter((v) => v.kind === POLICE && v.hp > 0)) policeThink(w, u);
  for (const u of w.units) if (u.kind === AGENT && u.hp > 0) agentThink(w, u);
  pace(w);
  setRams(w);
  stepVehicles(w);
  trainRiders(w);
  runOvers(w);
  arrivals(w);
  carFires(w);
  gangBackup(w);
  emsStep(w);
  for (const u of w.units) {
    if (u.ride) continue;
    moveUnit(u);
    updateLayer(w.map, u);
  }
  separate(w);
  for (const u of w.units) if (!u.ride) pushOutOfWalls(w.map, u);
  for (const u of w.units) checkProgress(w, u);
  combat(w);
  pickups(w);
  updateIncidents(w);
  updateMission(w);
  if (w.tick % VISION_EVERY === 0) refreshVision(w);
  w.tick++;
}

// ---------------------------------------------------------------- state
