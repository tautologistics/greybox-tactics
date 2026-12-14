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

export const BLOCK_MM = ROAD_PERIOD * TILE;

export const HEADING_DX = [0, 1, 0, -1];

export const HEADING_DY = [-1, 0, 1, 0];

/** Crossings across (k) and down (l) that lie inside the outer wall. */
export function roadNodes(map: GameMap): [number, number] {
  let k = 0;
  while (k * ROAD_PERIOD + ROAD_WIDTH <= map.w - 1) k++;
  let l = 0;
  while (l * ROAD_PERIOD + ROAD_WIDTH <= map.h - 1) l++;
  return [k, l];
}

/** Lane centre across the road for heading h on road r (x for north/south roads, y otherwise). */
export function laneCentre(r: number, h: number): number {
  return r * BLOCK_MM + (h === 2 || h === 3 ? 3000 : 5000);
}

export const ROAD_MIDDLE_MM = 4000;

/** The next crossing ahead of a car at (x, y) heading h, or null. */
export function nextNode(world: World, x: number, y: number, h: number): [number, number] | null {
  const [K, L] = roadNodes(world.map);
  let k: number;
  let l: number;
  if (h === 0) {
    k = Math.floor(x / BLOCK_MM);
    l = y >= 6000 ? Math.floor((y - 6000) / BLOCK_MM) : -1;
  } else if (h === 2) {
    k = Math.floor(x / BLOCK_MM);
    l = Math.ceil(y / BLOCK_MM);
  } else if (h === 1) {
    k = Math.ceil(x / BLOCK_MM);
    l = Math.floor(y / BLOCK_MM);
  } else {
    k = x >= 6000 ? Math.floor((x - 6000) / BLOCK_MM) : -1;
    l = Math.floor(y / BLOCK_MM);
  }
  return k >= 0 && l >= 0 && k < K && l < L ? [k, l] : null;
}

export function hasNode(world: World, k: number, l: number): boolean {
  const [K, L] = roadNodes(world.map);
  if (k < 0 || l < 0 || k >= K || l >= L) return false;
  // a crossing a park took over is gone
  return isRoad(k * ROAD_PERIOD + (ROAD_WIDTH >> 1), l * ROAD_PERIOD + (ROAD_WIDTH >> 1), world.map);
}

/** The street from crossing (k, l) one step in heading d is there and open. */
export function linkOpen(world: World, k: number, l: number, d: number): boolean {
  const k2 = k + HEADING_DX[d];
  const l2 = l + HEADING_DY[d];
  if (!hasNode(world, k, l) || !hasNode(world, k2, l2)) return false;
  // the tile halfway along the street between them
  const vert = (d & 1) === 0;
  const half = ROAD_PERIOD >> 1;
  const tx = vert ? k * ROAD_PERIOD + (ROAD_WIDTH >> 1) : Math.min(k, k2) * ROAD_PERIOD + ROAD_WIDTH + (half - (ROAD_WIDTH >> 1));
  const ty = vert ? Math.min(l, l2) * ROAD_PERIOD + ROAD_WIDTH + (half - (ROAD_WIDTH >> 1)) : l * ROAD_PERIOD + (ROAD_WIDTH >> 1);
  return isRoad(tx, ty, world.map);
}

/** A lane point (mm) is on an open street. */
export function onOpenRoad(world: World, x: number, y: number): boolean {
  return isRoad(tileOf(x), tileOf(y), world.map);
}

/** Waypoints through crossing (k, l), arriving heading hin, leaving hout. */
export function turnPoints(k: number, l: number, hin: number, hout: number): number[] {
  const vin = (hin & 1) === 0;
  const vout = (hout & 1) === 0;
  if (hin === hout) return vin ? [laneCentre(k, hin), l * BLOCK_MM + ROAD_MIDDLE_MM] : [k * BLOCK_MM + ROAD_MIDDLE_MM, laneCentre(l, hin)];
  if (vin && vout) return [laneCentre(k, hin), l * BLOCK_MM + ROAD_MIDDLE_MM, laneCentre(k, hout), l * BLOCK_MM + ROAD_MIDDLE_MM];
  if (!vin && !vout) return [k * BLOCK_MM + ROAD_MIDDLE_MM, laneCentre(l, hin), k * BLOCK_MM + ROAD_MIDDLE_MM, laneCentre(l, hout)];
  return vin ? [laneCentre(k, hin), laneCentre(l, hout)] : [laneCentre(k, hout), laneCentre(l, hin)];
}

// ---------------------------------------------------------------- set up

/** Every street stretch between two points along one road is open. */
export function straightOpen(world: World, vert: boolean, road: number, a: number, b: number): boolean {
  const lo = Math.floor(Math.min(a, b) / BLOCK_MM);
  const hi = Math.floor(Math.max(a, b) / BLOCK_MM);
  for (let s = lo; s <= hi; s++) {
    // only the stretches actually driven along: from crossing s towards s + 1
    const from = s * BLOCK_MM + ROAD_MIDDLE_MM;
    const to = (s + 1) * BLOCK_MM + ROAD_MIDDLE_MM;
    if (Math.max(a, b) <= from || Math.min(a, b) >= to) continue;
    if (!(vert ? linkOpen(world, road, s, 2) : linkOpen(world, s, road, 1))) return false;
  }
  return true;
}
