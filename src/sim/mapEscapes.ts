// SPDX-License-Identifier: Apache-2.0
// Fire escapes: lays each tall building's climb-in-place landing out as a drop
// ladder and zigzag flights along the wall, where there is room for one.

import { type Escape, type GameMap, inBounds } from './map.ts';
import { LADDERS } from '#theme/content/world.ts';

/** Is tile (x, y) open ground the escape can stand over, with the wall of
 *  layer `layer` behind it (one step `wx, wy` on)? */
function room(map: GameMap, x: number, y: number, wx: number, wy: number, layer: number, used: Uint8Array): boolean {
  if (!inBounds(map, x, y) || !inBounds(map, x + wx, y + wy)) return false;
  const i = y * map.w + x;
  const behind = (y + wy) * map.w + x + wx;
  if (map.blocked[i] || used[i] || map.stair![i] || (map.deck && map.deck[i])) return false;
  return !!map.blocked[behind] && map.roof![behind] === layer;
}

/** Heights of the stops for a climb of `height` decimetres: the ground, the
 *  ladder's top, then an even number of storeys to the top. Empty if none fits. */
export function escapeStops(height: number): number[] {
  const firsts: number[] = [];
  for (let first = 30; first <= LADDERS.firstHigh; first += 2) firsts.push(first);
  for (let first = 28; first >= LADDERS.firstLow; first -= 2) firsts.push(first);
  for (const first of firsts) {
    const rest = height - first;
    for (let flights = 2; flights * LADDERS.storeyLow <= rest; flights += 2) {
      if (rest > flights * LADDERS.storeyHigh) continue;
      const stops = [0, first];
      for (let k = 1; k <= flights; k++) stops.push(first + Math.round((rest * k) / flights));
      return stops;
    }
  }
  return [];
}

/** Ticks from the ground to each stop (LADDERS). */
export function escapeTimes(stops: number[]): number[] {
  const at = [0, Math.max(1, Math.ceil((stops[1] * LADDERS.ladderPerMetre) / 10))];
  for (let k = 2; k < stops.length; k++) at.push(at[k - 1] + LADDERS.turnTicks + Math.ceil(((stops[k] - stops[k - 1]) * LADDERS.escapePerMetre) / 10));
  return at;
}

/**
 * Lay out every fire escape (ladder kind 2) on the finished map: which wall it
 * climbs, which way along it, how wide, and its stops. One with too little
 * room along the wall, or no way to split its height, becomes a plain ladder.
 */
export function layEscapes(map: GameMap): void {
  if (!map.ladder || !map.stair || !map.roof) return;
  const used = new Uint8Array(map.w * map.h);
  const escapes: Escape[] = [];
  const dirs = [1, 0, 0, 1, -1, 0, 0, -1];
  for (let i = 0; i < map.ladder.length; i++) {
    if (map.ladder[i] !== 2) continue;
    const x = i % map.w;
    const y = (i - x) / map.w;
    const layer = map.stair[i];
    const top = (map.level ? map.level[i] : map.roofs![layer - 1].height) - (map.ground ? map.ground[i] : 0);
    const stops = escapeStops(top);
    let best: Escape | null = null;
    for (let d = 0; d < 8 && stops.length; d += 2) {
      const wx = dirs[d];
      const wy = dirs[d + 1];
      if (!inBounds(map, x + wx, y + wy) || !map.blocked[(y + wy) * map.w + x + wx] || map.roof[(y + wy) * map.w + x + wx] !== layer) continue;
      // along the wall either way: the way with more room, up to escapeWidth
      for (const side of [1, -1]) {
        const ax = -wy * side;
        const ay = wx * side;
        let width = 1;
        while (width < LADDERS.escapeWidth && room(map, x + ax * width, y + ay * width, wx, wy, layer, used)) width++;
        if (width >= LADDERS.escapeLeast && (!best || width > best.width)) best = { landing: i, wx, wy, ax, ay, width, stops, at: escapeTimes(stops) };
      }
    }
    if (!best) {
      map.ladder[i] = 1;
      continue;
    }
    for (let k = 0; k < best.width; k++) used[(y + best.ay * k) * map.w + x + best.ax * k] = 1;
    escapes.push(best);
  }
  if (escapes.length) map.escapes = escapes;
}
