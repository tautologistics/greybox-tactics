// SPDX-License-Identifier: Apache-2.0
// The road graph cars drive on. Street layout (see map.ts): a road is
// ROAD_WIDTH tiles wide every ROAD_PERIOD tiles, both ways. Across a road the
// first two tiles are the curb (parked cars), then one lane each way:
// southbound and westbound nearer the curb, northbound and eastbound further
// out. Crossings are the nodes of the graph; a crossing a park took over is
// gone, so the graph has holes and routes must go around them.
//
// Headings are 0 north, 1 east, 2 south, 3 west.

import { type GameMap, ROAD_PERIOD, ROAD_WIDTH, TILE, isRoad, tileOf } from './map.ts';
import type { World } from './world.ts';

/** Distance from one road to the next, so also from one crossing to the next. */
export const BLOCK_MM = ROAD_PERIOD * TILE;

/** Step in x and y for each heading. North is -y because rows count down the screen. */
export const HEADING_DX = [0, 1, 0, -1];
export const HEADING_DY = [-1, 0, 1, 0];

// Measured across a road from its first tile: tiles 0-1 are the curb, 2-3 the
// near lane, 4-5 the far lane.
const NEAR_LANE_CENTRE_MM = 3 * TILE;
const FAR_LANE_CENTRE_MM = 5 * TILE;
const ROAD_FAR_EDGE_MM = ROAD_WIDTH * TILE;

/** How many crossings there are across (columns) and down (rows) inside the outer wall. */
export function roadNodes(map: GameMap): [number, number] {
  let columns = 0;
  while (columns * ROAD_PERIOD + ROAD_WIDTH <= map.w - 1) columns++;
  let rows = 0;
  while (rows * ROAD_PERIOD + ROAD_WIDTH <= map.h - 1) rows++;
  return [columns, rows];
}

/** Lane centre (mm) across the road for a heading on a road (x for north/south roads, y otherwise). */
export function laneCentre(road: number, heading: number): number {
  return road * BLOCK_MM + (heading === 2 || heading === 3 ? NEAR_LANE_CENTRE_MM : FAR_LANE_CENTRE_MM);
}

/**
 * The line between the two lanes. It is not the middle of the road's width,
 * because the curb takes the first two tiles; snapping to it keeps a car on
 * the carriageway rather than among the parked cars.
 */
export const ROAD_MIDDLE_MM = (NEAR_LANE_CENTRE_MM + FAR_LANE_CENTRE_MM) / 2;

/** The next crossing ahead of a car at (x, y) with this heading, or null. */
export function nextNode(world: World, x: number, y: number, heading: number): [number, number] | null {
  const [columns, rows] = roadNodes(world.map);
  let col: number;
  let row: number;
  // A car already on a crossing has passed it, so the crossing ahead is the
  // next one. Going north or west that means clearing the far edge of the
  // crossing it is on; going south or east, rounding up does the same.
  if (heading === 0) {
    col = Math.floor(x / BLOCK_MM);
    row = y >= ROAD_FAR_EDGE_MM ? Math.floor((y - ROAD_FAR_EDGE_MM) / BLOCK_MM) : -1;
  } else if (heading === 2) {
    col = Math.floor(x / BLOCK_MM);
    row = Math.ceil(y / BLOCK_MM);
  } else if (heading === 1) {
    col = Math.ceil(x / BLOCK_MM);
    row = Math.floor(y / BLOCK_MM);
  } else {
    col = x >= ROAD_FAR_EDGE_MM ? Math.floor((x - ROAD_FAR_EDGE_MM) / BLOCK_MM) : -1;
    row = Math.floor(y / BLOCK_MM);
  }
  return col >= 0 && row >= 0 && col < columns && row < rows ? [col, row] : null;
}

export function hasNode(world: World, col: number, row: number): boolean {
  const [columns, rows] = roadNodes(world.map);
  if (col < 0 || row < 0 || col >= columns || row >= rows) return false;
  // a crossing a park took over is gone
  return isRoad(col * ROAD_PERIOD + (ROAD_WIDTH >> 1), row * ROAD_PERIOD + (ROAD_WIDTH >> 1), world.map);
}

/** The street from crossing (col, row) one step in this heading is there and open. */
export function linkOpen(world: World, col: number, row: number, heading: number): boolean {
  const k2 = col + HEADING_DX[heading];
  const l2 = row + HEADING_DY[heading];
  if (!hasNode(world, col, row) || !hasNode(world, k2, l2)) return false;
  // the tile halfway along the street between them
  const vert = (heading & 1) === 0;
  const half = ROAD_PERIOD >> 1;
  const tx = vert ? col * ROAD_PERIOD + (ROAD_WIDTH >> 1) : Math.min(col, k2) * ROAD_PERIOD + ROAD_WIDTH + (half - (ROAD_WIDTH >> 1));
  const ty = vert ? Math.min(row, l2) * ROAD_PERIOD + ROAD_WIDTH + (half - (ROAD_WIDTH >> 1)) : row * ROAD_PERIOD + (ROAD_WIDTH >> 1);
  return isRoad(tx, ty, world.map);
}

/** A lane point (mm) is on an open street. */
export function onOpenRoad(world: World, x: number, y: number): boolean {
  return isRoad(tileOf(x), tileOf(y), world.map);
}

/** Waypoints through crossing (col, row), arriving on headingIn and leaving on headingOut. */
export function turnPoints(col: number, row: number, headingIn: number, headingOut: number): number[] {
  const vin = (headingIn & 1) === 0;
  const vout = (headingOut & 1) === 0;
  if (headingIn === headingOut) return vin ? [laneCentre(col, headingIn), row * BLOCK_MM + ROAD_MIDDLE_MM] : [col * BLOCK_MM + ROAD_MIDDLE_MM, laneCentre(row, headingIn)];
  if (vin && vout) return [laneCentre(col, headingIn), row * BLOCK_MM + ROAD_MIDDLE_MM, laneCentre(col, headingOut), row * BLOCK_MM + ROAD_MIDDLE_MM];
  if (!vin && !vout) return [col * BLOCK_MM + ROAD_MIDDLE_MM, laneCentre(row, headingIn), col * BLOCK_MM + ROAD_MIDDLE_MM, laneCentre(row, headingOut)];
  return vin ? [laneCentre(col, headingIn), laneCentre(row, headingOut)] : [laneCentre(col, headingOut), laneCentre(row, headingIn)];
}

/** Every street stretch between two points along one road is open. */
export function straightOpen(world: World, vert: boolean, road: number, fromMm: number, toMm: number): boolean {
  const lo = Math.floor(Math.min(fromMm, toMm) / BLOCK_MM);
  const hi = Math.floor(Math.max(fromMm, toMm) / BLOCK_MM);
  for (let step = lo; step <= hi; step++) {
    // only the stretches actually driven along: from each crossing towards the next
    const from = step * BLOCK_MM + ROAD_MIDDLE_MM;
    const to = (step + 1) * BLOCK_MM + ROAD_MIDDLE_MM;
    if (Math.max(fromMm, toMm) <= from || Math.min(fromMm, toMm) >= to) continue;
    if (!(vert ? linkOpen(world, road, step, 2) : linkOpen(world, step, road, 1))) return false;
  }
  return true;
}
