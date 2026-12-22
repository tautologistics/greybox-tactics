// SPDX-License-Identifier: Apache-2.0
// The simulation's public surface. The client and tools import the sim only
// through this file, so anything left out here stays internal to the sim. It
// also registers the game modes (src/modes/index.ts), the one sim file that may.
import '../modes/index.ts';
export { modeOf, modeById, registerMode, type GameMode } from './mode.ts';
export * from './math.ts';
export { setPost } from './unit.ts';
export { themeStamp, checkThemeStamp, type ThemeStamp } from './theme.ts';
export * from './rng.ts';
export * from './nerve.ts';
export * from './map.ts';
export { climbFloor } from './lineOfFire.ts';
export { generateMap } from './mapGen.ts';
export type { MapExtras } from './mapGen.ts';
export { MERGE_PCT, PARK_EVERY, DISTRICT_BLOCKS, DISTRICT_MAX, LANDMARK_BLOCKS, MARKET_LANE_BLOCKS } from './mapPlan.ts';
export { ROOF_ACCESS_PCT } from './mapRoofs.ts';
export { WALK_HEIGHT, WALK_MIN_WALL, BRIDGE_EVERY, RAIL_HEIGHT, SKYWAY_HEIGHT, TRANSIT_MIN, PILLAR_EVERY } from './mapRaised.ts';
export * from './path.ts';
export * from './assign.ts';
export * from './formation.ts';
export * from './world.ts';
export * from './vision.ts';
export { viewOf, type View } from './sight.ts';
export * from './vehicle.ts';
export { planDrive, stepVehicles } from './driving.ts';
export { roadNodes } from './roadNetwork.ts';
export * from './transit.ts';
