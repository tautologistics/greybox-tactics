// SPDX-License-Identifier: Apache-2.0
// What the player is allowed to see: the one fog-of-war rule that the 3D view, the minimap,
// tapping on things and the status panels all share.
//
// The sim always tracks everything; fog is only about how much of it the player is shown.
// Two kinds of knowledge are kept apart on purpose:
// - the city itself (streets, buildings, passers-by, traffic, the dead, empty cars) shows
//   wherever the map shows: everywhere, or once explored when unexplored ground is hidden;
// - intel (living gang members and police, crewed police and gang cars, who rides a train)
//   shows only while the squad can see it, because that is what scouting is for.
// Where a unit is drawn (standing, or hidden inside the car or train that carries it) is a
// separate question, answered by isAboard, so every kind of unit follows the same rule.

import { AGENT, CAR_GANG, CAR_ORDINARY, CAR_POLICE, HOSTILE, POLICE, ROAD_WIDTH, type Drop, type Incident, type Transit, type Unit, type Vehicle, type World } from '../sim/index.ts';

/**
 * How fog of war is shown:
 * - off: everything shown, events at their real spot
 * - intel: the city is fully shown and alive; only intel is limited to what the squad has
 *   seen or heard
 * - explored: unexplored ground hidden; explored ground shown fully
 * - full: unexplored hidden, explored but out of sight dimmed
 */
export type FogMode = 'off' | 'intel' | 'explored' | 'full';
/** The order the settings button cycles through. */
export const FOG_MODES: FogMode[] = ['intel', 'explored', 'full', 'off'];

/** Explored and full fog black out ground the squad has never seen. */
export function hidesUnexplored(mode: FogMode): boolean {
  return mode === 'explored' || mode === 'full';
}

/** Index into the map's per-tile arrays for a point in sim millimetres. */
export function tileIndexAt(world: World, xMm: number, yMm: number): number {
  return Math.floor(yMm / 1000) * world.map.w + Math.floor(xMm / 1000);
}

/** The squad can see this point right now. */
export function inSquadSight(world: World, xMm: number, yMm: number): boolean {
  return !!world.vision.vis[tileIndexAt(world, xMm, yMm)];
}

/** The squad has seen this point at some time. */
export function isExplored(world: World, xMm: number, yMm: number): boolean {
  return !!world.vision.seen[tileIndexAt(world, xMm, yMm)];
}

/** The map shows the ground here: the city's own life is visible at this point. */
export function groundShown(world: World, mode: FogMode, xMm: number, yMm: number): boolean {
  return !hidesUnexplored(mode) || isExplored(world, xMm, yMm);
}

/** Intel at this point is visible: fog is off, or the squad can see it. */
export function intelShown(world: World, mode: FogMode, xMm: number, yMm: number): boolean {
  return mode === 'off' || inSquadSight(world, xMm, yMm);
}

/** Living gang members and police are intel; everyone else (and every body) is part of the city. */
export function isIntel(unit: Unit): boolean {
  return unit.hp > 0 && (unit.kind === HOSTILE || unit.kind === POLICE);
}

/** Does the player know where this unit is? The squad always knows where its own agents are. */
export function unitKnown(world: World, mode: FogMode, unit: Unit): boolean {
  if (unit.kind === AGENT) return true;
  return isIntel(unit) ? intelShown(world, mode, unit.x, unit.y) : groundShown(world, mode, unit.x, unit.y);
}

/**
 * A weapon on the ground is part of the city, like the body it fell from: only agents pick
 * guns up, so one the squad has seen stays where it was. Drawing, tapping and the loot
 * panel all use this, so a gun that is drawn can always be picked up.
 */
export function dropShown(world: World, mode: FogMode, drop: Drop): boolean {
  return groundShown(world, mode, drop.x, drop.y);
}

/** Riding in a car (ride > 0) or on a train (ride < 0): the vehicle is drawn in their place. */
export function isAboard(unit: Unit): boolean {
  return unit.ride !== 0;
}

/** Draw this unit's own figure: known, and not hidden inside the vehicle carrying it. */
export function figureShown(world: World, mode: FogMode, unit: Unit): boolean {
  return !isAboard(unit) && unitKnown(world, mode, unit);
}

/** A car the squad is riding in. */
export function isSquadCar(car: Vehicle): boolean {
  return car.role === CAR_ORDINARY && car.riders.length > 0;
}

/** A police or gang car with its crew aboard is intel; an empty or wrecked one is just a car. */
export function isCrewedEnemyCar(car: Vehicle): boolean {
  return (car.role === CAR_POLICE || car.role === CAR_GANG) && car.riders.length > 0 && !car.wreck;
}

/** Draw (and let the player tap) this car, standing at (xMm, yMm). */
export function carShown(world: World, mode: FogMode, car: Vehicle, xMm = car.x, yMm = car.y): boolean {
  if (isSquadCar(car)) return true;
  return isCrewedEnemyCar(car) ? intelShown(world, mode, xMm, yMm) : groundShown(world, mode, xMm, yMm);
}

/**
 * Is the ground under metre `along` of a raised line (anywhere across it, metres from..to
 * of the street) shown by the map? Decks, trains and expressway cars run high above the
 * street, so they show wherever the ground beneath them does, in sight or not.
 */
export function groundShownUnderLine(world: World, mode: FogMode, line: Transit, along: number, from = 0, to = ROAD_WIDTH): boolean {
  if (!hidesUnexplored(mode)) return true;
  const map = world.map;
  for (let tile = Math.floor(from); tile < Math.ceil(to); tile++) {
    const x = line.vert ? line.road + tile : along;
    const y = line.vert ? along : line.road + tile;
    if (x >= 0 && y >= 0 && x < map.w && y < map.h && world.vision.seen[y * map.w + x]) return true;
  }
  return false;
}

/** Draw (and let the player tap) a train or expressway car at (xMm, yMm) on this line. */
export function raisedMoverShown(world: World, mode: FogMode, line: Transit, xMm: number, yMm: number): boolean {
  const tx = Math.floor(xMm / 1000);
  const ty = Math.floor(yMm / 1000);
  if (tx < 0 || ty < 0 || tx >= world.map.w || ty >= world.map.h) return false;
  return groundShownUnderLine(world, mode, line, line.vert ? ty : tx);
}

/** A guarded zone shows once the squad has seen its centre; the mission's own target compound always (the briefing names it). */
export function zoneShown(world: World, mode: FogMode, zone: { x: number; y: number; group: number }): boolean {
  if (mode === 'off') return true;
  if (world.mission && zone.group === world.mission.group) return true;
  return isExplored(world, zone.x, zone.y);
}

/** How an incident shows: at its true place, as a heard-only echo, or not at all. */
export function incidentView(world: World, incident: Incident, mode: FogMode): 'seen' | 'echo' | null {
  if (mode === 'off') return 'seen';
  if (incident.seen || inSquadSight(world, incident.x, incident.y)) return 'seen';
  return incident.heard ? 'echo' : null;
}
