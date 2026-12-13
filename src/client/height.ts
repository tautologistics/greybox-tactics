// Where things stand vertically, in metres, for drawing and picking. Reads the
// sim's roof and stair layers; never writes sim state.

import { layerHeight, type GameMap } from '../sim/index.ts';

/** Height of an accessible roof's top under a world point (metres), or 0. */
export function roofTop(m: GameMap, x: number, z: number): number {
  if (!m.roof) return 0;
  const tx = Math.floor(x);
  const ty = Math.floor(z);
  if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h) return 0;
  const r = m.roof[ty * m.w + tx];
  return r ? layerHeight(m, r) / 10 : 0;
}

/** How far up the stairs at tile i a point is (0 at the foot, 1 at the roof). */
function stairFrac(m: GameMap, i: number, layer: number, x: number, y: number): number {
  const tx = i % m.w;
  const ty = (i - tx) / m.w;
  const fx = x / 1000 - tx;
  const fy = y / 1000 - ty;
  let f = 0.5;
  if (m.roof![i + 1] === layer && tx + 1 < m.w) f = fx;
  else if (tx > 0 && m.roof![i - 1] === layer) f = 1 - fx;
  else if (m.roof![i + m.w] === layer) f = fy;
  else if (m.roof![i - m.w] === layer) f = 1 - fy;
  return f < 0 ? 0 : f > 1 ? 1 : f;
}

/** Height (metres) a unit on this layer stands at, at sim point (x, y) in mm. */
export function standY(m: GameMap, layer: number, x: number, y: number): number {
  if (!layer || !m.roof || !m.stair) return 0;
  const H = layerHeight(m, layer) / 10;
  const tx = Math.floor(x / 1000);
  const ty = Math.floor(y / 1000);
  if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h) return H;
  const i = ty * m.w + tx;
  if (m.stair[i] === layer) return H * stairFrac(m, i, layer, x, y);
  return H;
}

/**
 * Height for a point on a route: roof tiles sit on their roof; a stair landing
 * is halfway up when the route goes on or off that roof from it.
 */
export function routeY(m: GameMap, x: number, y: number, prevRoof: number, nextRoof: number): number {
  if (!m.roof || !m.stair) return 0;
  const tx = Math.floor(x / 1000);
  const ty = Math.floor(y / 1000);
  if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h) return 0;
  const i = ty * m.w + tx;
  const r = m.roof[i];
  if (r && m.blocked[i]) return layerHeight(m, r) / 10;
  const s = m.stair[i];
  if (s && (s === prevRoof || s === nextRoof)) return layerHeight(m, s) / 20;
  return 0;
}

/** The roof id a route point stands on (blocked roof tile), or 0. */
export function routeRoof(m: GameMap, x: number, y: number): number {
  if (!m.roof) return 0;
  const tx = Math.floor(x / 1000);
  const ty = Math.floor(y / 1000);
  if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h) return 0;
  const i = ty * m.w + tx;
  return m.blocked[i] ? m.roof[i] : 0;
}
