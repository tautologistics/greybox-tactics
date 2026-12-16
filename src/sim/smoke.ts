// SPDX-License-Identifier: Apache-2.0
// Smoke: whether a smoke cloud stands between two points. Kept apart from
// grenades.ts so the line-of-fire and sight code can ask without pulling in
// the throwing and blast code. Integer arithmetic only, positions in mm.

import { SMOKE } from '#theme/content/combat.ts';
import { TILE } from './map.ts';
import { idiv } from './math.ts';
import type { Cloud, World } from './worldState.ts';

/** The cloud's radius (mm) at this tick: spreading over SMOKE.grow ticks,
 *  then full; 0 once it has thinned (its last SMOKE.thin ticks). */
export function cloudRadius(cloud: Cloud, tick: number): number {
  if (tick >= cloud.until - SMOKE.thin || tick < cloud.at) return 0;
  const age = tick - cloud.at + 1;
  return age >= SMOKE.grow ? SMOKE.radius : idiv(SMOKE.radius * age, Math.max(1, SMOKE.grow));
}

/** True if a line from (ax, ay) to (bx, by) passes through a cloud: its
 *  closest point to a cloud's centre lies inside the cloud. Either end inside
 *  a cloud counts, so no one sees into it or out of it. */
export function smokeBlocks(world: World, ax: number, ay: number, bx: number, by: number): boolean {
  if (!world.clouds.length) return false;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  for (const cloud of world.clouds) {
    const r = cloudRadius(cloud, world.tick);
    if (!r) continue;
    // how far along the line (in 1024ths) the point nearest the centre lies
    let t = len2 ? idiv(((cloud.x - ax) * dx + (cloud.y - ay) * dy) * 1024, len2) : 0;
    if (t < 0) t = 0;
    else if (t > 1024) t = 1024;
    const px = ax + idiv(dx * t, 1024) - cloud.x;
    const py = ay + idiv(dy * t, 1024) - cloud.y;
    if (px * px + py * py < r * r) return true;
  }
  return false;
}

/** Tiles whose centre is inside a cloud now, for the squad's sight (fog of
 *  war); null when there is no smoke. */
export function smokyTiles(world: World): Uint8Array | null {
  let mask: Uint8Array | null = null;
  const map = world.map;
  for (const cloud of world.clouds) {
    const r = cloudRadius(cloud, world.tick);
    if (!r) continue;
    mask ??= new Uint8Array(map.w * map.h);
    const t0x = Math.max(0, idiv(cloud.x - r, TILE));
    const t1x = Math.min(map.w - 1, idiv(cloud.x + r, TILE));
    const t0y = Math.max(0, idiv(cloud.y - r, TILE));
    const t1y = Math.min(map.h - 1, idiv(cloud.y + r, TILE));
    for (let ty = t0y; ty <= t1y; ty++) {
      for (let tx = t0x; tx <= t1x; tx++) {
        const cx = tx * TILE + (TILE >> 1) - cloud.x;
        const cy = ty * TILE + (TILE >> 1) - cloud.y;
        if (cx * cx + cy * cy < r * r) mask[ty * map.w + tx] = 1;
      }
    }
  }
  return mask;
}
