// SPDX-License-Identifier: Apache-2.0
// Where a mission's attention is, for the objective bar, the minimap and the
// map's rings, the same for every kind of mission (MISSION_KINDS): the deed's
// spot while it is to do (the target, the hostage, the car to destroy), live
// where the squad can see it and at its post where it can't; then extraction.
// And the person in the squad's charge, wherever they are.

import { MISSION_KINDS } from '#theme/content/combat.ts';
import { KIND_SABOTAGE, MISSION_EXTRACT, MISSION_RUNNING, MISSION_WON, WARD_WITH, unitById, type World } from '../sim/index.ts';
import { type FogMode, intelShown } from './visibility.ts';

/** The deed's spot (mm) while it is to do, or null. */
export function deedSpot(world: World, fog: FogMode): [number, number] | null {
  const ms = world.mission;
  if (!ms || ms.state !== MISSION_RUNNING) return null;
  if (ms.kind === KIND_SABOTAGE) {
    const car = world.vehicles.find((vehicle) => vehicle.id === ms.car);
    return car ? [car.x, car.y] : [ms.postX, ms.postY];
  }
  const who = unitById(world, ms.target || ms.ward);
  return who && who.hp > 0 && intelShown(world, fog, who.x, who.y) ? [who.x, who.y] : [ms.postX, ms.postY];
}

/** The person going with the squad (escort's client, a freed hostage), or null. */
export function wardWith(world: World): { x: number; y: number; id: number } | null {
  const ms = world.mission;
  if (!ms || !ms.ward || ms.state >= MISSION_WON) return null;
  const ward = unitById(world, ms.ward);
  return ward && ward.hp > 0 && ward.ward === WARD_WITH ? ward : null;
}

/** The objective bar's line. */
export function objectiveText(world: World): string {
  const ms = world.mission;
  if (!ms) return '';
  const kind = MISSION_KINDS[ms.kind] ?? MISSION_KINDS[0];
  if (ms.state === MISSION_RUNNING) return kind.todo;
  if (ms.state === MISSION_EXTRACT) return kind.after;
  return ms.state === MISSION_WON ? 'Mission complete' : 'Mission failed';
}

/** Where the objective is now (mm): the deed's spot, then extraction. */
export function objectiveSpot(world: World, fog: FogMode): [number, number] | null {
  const ms = world.mission;
  if (!ms) return null;
  return deedSpot(world, fog) ?? (ms.state >= MISSION_EXTRACT ? [ms.ex, ms.ey] : null);
}
