// SPDX-License-Identifier: Apache-2.0
// A* on the tile grid (8-way, no corner cutting, integer octile costs) plus
// line-of-sight smoothing into millimetre waypoints. Ties break on tile index
// so results are identical on every runtime.

import { climbTicks, tileIndex, isBlocked, segmentClear, steps, tileCenter, type GameMap } from './map.ts';
import { isqrt } from './math.ts';
import { AGENT_SPEED, CLIMB } from '#theme/content/movement.ts';
export { CLIMB };

const ORTHO = 10;
const DIAG = 14;

/**
 * Min-heap of open A* nodes, ordered by estimated total cost, then by the
 * estimate to the goal, then by tile index, so equal-cost routes always come
 * out the same on every runtime. Parallel arrays rather than objects, so a
 * search that pushes thousands of entries allocates nothing per entry.
 */
class Heap {
  totalCost: number[] = [];
  toGoal: number[] = [];
  node: number[] = [];
  get size(): number {
    return this.node.length;
  }
  private less(i: number, j: number): boolean {
    if (this.totalCost[i] !== this.totalCost[j]) return this.totalCost[i] < this.totalCost[j];
    if (this.toGoal[i] !== this.toGoal[j]) return this.toGoal[i] < this.toGoal[j];
    return this.node[i] < this.node[j];
  }
  private swap(i: number, j: number): void {
    [this.totalCost[i], this.totalCost[j]] = [this.totalCost[j], this.totalCost[i]];
    [this.toGoal[i], this.toGoal[j]] = [this.toGoal[j], this.toGoal[i]];
    [this.node[i], this.node[j]] = [this.node[j], this.node[i]];
  }
  push(totalCost: number, toGoal: number, node: number): void {
    this.totalCost.push(totalCost);
    this.toGoal.push(toGoal);
    this.node.push(node);
    let i = this.node.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.less(i, parent)) break;
      this.swap(i, parent);
      i = parent;
    }
  }
  pop(): number {
    const top = this.node[0];
    const last = this.node.length - 1;
    this.swap(0, last);
    this.totalCost.pop();
    this.toGoal.pop();
    this.node.pop();
    let i = 0;
    for (;;) {
      const left = 2 * i + 1;
      const right = left + 1;
      let smallest = i;
      if (left < this.node.length && this.less(left, smallest)) smallest = left;
      if (right < this.node.length && this.less(right, smallest)) smallest = right;
      if (smallest === i) break;
      this.swap(i, smallest);
      i = smallest;
    }
    return top;
  }
}

function octile(ax: number, ay: number, bx: number, by: number): number {
  const dx = Math.abs(ax - bx);
  const dy = Math.abs(ay - by);
  return ORTHO * Math.max(dx, dy) + (DIAG - ORTHO) * Math.min(dx, dy);
}

// Scratch buffers reused across searches (sized per map).
let scratchSize = 0;
let gScore = new Int32Array(0);
let came = new Int32Array(0);
let stamp = new Int32Array(0);
let closedStamp = new Int32Array(0);
let gen = 0;

function ensureScratch(tiles: number): void {
  if (scratchSize === tiles) return;
  scratchSize = tiles;
  gScore = new Int32Array(tiles);
  came = new Int32Array(tiles);
  stamp = new Int32Array(tiles);
  closedStamp = new Int32Array(tiles);
  gen = 0;
}

const DIRS = [1, 0, -1, 0, 0, 1, 0, -1, 1, 1, 1, -1, -1, 1, -1, -1];

export interface PathStats {
  expanded: number;
}

/**
 * Can one step from tile (cx, cy) to its neighbour (cx + dx, cy + dy) on
 * `layer`: not into a wall, no rise or drop of more than a step, along a
 * public stair's treads only, and no corner cut past a wall or such a rise.
 * The one rule for a step: findPath walks by it, and so does anything else
 * that measures how far a walk is (turn play's reach, turns.ts).
 */
export function canStep(map: GameMap, layer: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const nx = cx + dx;
  const ny = cy + dy;
  const tile = cy * map.w + cx;
  if (isBlocked(map, nx, ny, layer) || !steps(map, layer, tile, ny * map.w + nx)) return false;
  if (dx === 0 || dy === 0) return true;
  if (isBlocked(map, cx + dx, cy, layer) || isBlocked(map, cx, cy + dy, layer)) return false;
  return steps(map, layer, tile, cy * map.w + cx + dx) && steps(map, layer, tile, (cy + dy) * map.w + cx);
}

/**
 * Tile path from (sx,sy) to (gx,gy) inclusive, or null when unreachable or the
 * node budget runs out. Layers: 0 is the ground, otherwise a roof id. The
 * search runs on two planes, the ground and "a roof"; a node on the roof plane
 * is stored as tile + w*h. Stair landings link the planes, and roof tiles only
 * connect to tiles of the same roof. Pass groundOnly to keep off roofs.
 */
export function findPath(
  map: GameMap,
  sx: number,
  sy: number,
  gx: number,
  gy: number,
  maxExpand = 20000,
  stats?: PathStats,
  startLayer = 0,
  goalLayer = 0,
  groundOnly = false,
): number[] | null {
  if (!map.roof) startLayer = goalLayer = 0;
  if (groundOnly) goalLayer = 0;
  if (isBlocked(map, gx, gy, goalLayer) || isBlocked(map, sx, sy, startLayer)) return null;
  const planeSize = map.w * map.h;
  const start = tileIndex(map, sx, sy) + (startLayer ? planeSize : 0);
  const goal = tileIndex(map, gx, gy) + (goalLayer ? planeSize : 0);
  if (start === goal) return [start];
  const roofs = !!map.roof && !groundOnly;
  ensureScratch(map.roof ? 2 * planeSize : planeSize);
  gen++;
  const heap = new Heap();
  gScore[start] = 0;
  stamp[start] = gen;
  came[start] = -1;
  heap.push(octile(sx, sy, gx, gy), octile(sx, sy, gx, gy), start);
  let expanded = 0;
  const visit = (cur: number, next: number, nextCost: number, nx: number, ny: number): void => {
    if (closedStamp[next] === gen) return;
    if (stamp[next] === gen && nextCost >= gScore[next]) return;
    stamp[next] = gen;
    gScore[next] = nextCost;
    came[next] = cur;
    const toGoal = octile(nx, ny, gx, gy);
    heap.push(nextCost + toGoal, toGoal, next);
  };
  while (heap.size > 0) {
    const cur = heap.pop();
    if (closedStamp[cur] === gen) continue;
    closedStamp[cur] = gen;
    if (cur === goal) break;
    if (++expanded > maxExpand) {
      if (stats) stats.expanded = expanded;
      return null;
    }
    const up = cur >= planeSize;
    const tile = up ? cur - planeSize : cur;
    const cx = tile % map.w;
    const cy = (tile - cx) / map.w;
    const cg = gScore[cur];
    // which roof this node is on (a landing node on the roof plane takes its roof)
    const layer = up ? map.roof![tile] || map.stair![tile] : 0;
    const base = up ? planeSize : 0;
    for (let dir = 0; dir < 16; dir += 2) {
      const dx = DIRS[dir];
      const dy = DIRS[dir + 1];
      const nx = cx + dx;
      const ny = cy + dy;
      if (!canStep(map, layer, cx, cy, dx, dy)) continue;
      visit(cur, ny * map.w + nx + base, cg + (dx !== 0 && dy !== 0 ? DIAG : ORTHO), nx, ny);
    }
    // stairs: a landing links the ground and its roof; a ladder or fire escape
    // also costs the run an agent could have made in the time it takes to climb
    // (path cost is 10 a metre)
    if (roofs && map.stair![tile]) visit(cur, up ? tile : tile + planeSize, cg + CLIMB + Math.floor((climbTicks(map, tile) * AGENT_SPEED) / 100), cx, cy);
  }
  if (stats) stats.expanded = expanded;
  if (closedStamp[goal] !== gen) return null;
  const out: number[] = [];
  for (let node = goal; node !== -1; node = came[node]) out.push(node);
  out.reverse();
  return out;
}

/** The layer a findPath node is on (0 = ground, else the roof id). */
export function nodeLayer(map: GameMap, node: number): number {
  const planeSize = map.w * map.h;
  if (node < planeSize) return 0;
  const tile = node - planeSize;
  return map.roof![tile] || map.stair![tile];
}

/**
 * Turn a tile path into waypoints [x0,y0,x1,y1,...] in mm, skipping the start,
 * ending exactly at (goalX, goalY), keeping only corners a circle of radius r
 * actually needs. A path that changes level is smoothed one level at a time,
 * with a waypoint on each stair landing, so nothing cuts across a level change.
 */
export function smoothPath(
  map: GameMap,
  startX: number,
  startY: number,
  tiles: number[],
  goalX: number,
  goalY: number,
  radius: number,
): number[] {
  const planeSize = map.w * map.h;
  const out: number[] = [];
  let ax = startX;
  let ay = startY;
  let from = 0;
  for (let i = 1; i <= tiles.length; i++) {
    // a run ends where the plane changes (or at the end)
    if (i < tiles.length && tiles[i] >= planeSize === tiles[from] >= planeSize) continue;
    const run = tiles.slice(from, i);
    const layer = nodeLayer(map, run[run.length - 1]);
    const last = i === tiles.length;
    const endT = run[run.length - 1] % planeSize;
    const ex = last ? goalX : tileCenter(endT % map.w);
    const ey = last ? goalY : tileCenter((endT - (endT % map.w)) / map.w);
    smoothRun(map, ax, ay, run.map((node) => node % planeSize), ex, ey, radius, layer, out);
    ax = ex;
    ay = ey;
    from = i;
  }
  return out;
}

function smoothRun(
  map: GameMap,
  startX: number,
  startY: number,
  tiles: number[],
  goalX: number,
  goalY: number,
  radius: number,
  layer: number,
  out: number[],
): void {
  const pts: number[] = [];
  for (let i = 1; i < tiles.length - 1; i++) {
    const tile = tiles[i];
    const tx = tile % map.w;
    pts.push(tileCenter(tx), tileCenter((tile - tx) / map.w));
  }
  pts.push(goalX, goalY);
  let ax = startX;
  let ay = startY;
  let i = 0;
  const points = pts.length / 2;
  while (i < points) {
    // advance j while the anchor can see point j
    let j = i;
    while (j + 1 < points && segmentClear(map, ax, ay, pts[2 * (j + 1)], pts[2 * (j + 1) + 1], radius, layer)) j++;
    out.push(pts[2 * j], pts[2 * j + 1]);
    ax = pts[2 * j];
    ay = pts[2 * j + 1];
    i = j + 1;
  }
}

/** Length in mm of start -> waypoints. */
export function pathLength(startX: number, startY: number, wp: number[], from = 0): number {
  let len = 0;
  let px = startX;
  let py = startY;
  for (let i = from; i < wp.length; i += 2) {
    const dx = wp[i] - px;
    const dy = wp[i + 1] - py;
    len += isqrt(dx * dx + dy * dy);
    px = wp[i];
    py = wp[i + 1];
  }
  return len;
}
