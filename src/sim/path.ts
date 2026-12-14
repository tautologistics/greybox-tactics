// A* on the tile grid (8-way, no corner cutting, integer octile costs) plus
// line-of-sight smoothing into millimetre waypoints. Ties break on tile index
// so results are identical on every runtime.

import { tileIndex, isBlocked, segmentClear, tileCenter, type GameMap } from './map.ts';
import { isqrt } from './math.ts';

const ORTHO = 10;
const DIAG = 14;

class Heap {
  // entries packed as parallel arrays: f, h, node
  f: number[] = [];
  h: number[] = [];
  n: number[] = [];
  get size(): number {
    return this.n.length;
  }
  private less(i: number, j: number): boolean {
    if (this.f[i] !== this.f[j]) return this.f[i] < this.f[j];
    if (this.h[i] !== this.h[j]) return this.h[i] < this.h[j];
    return this.n[i] < this.n[j];
  }
  private swap(i: number, j: number): void {
    [this.f[i], this.f[j]] = [this.f[j], this.f[i]];
    [this.h[i], this.h[j]] = [this.h[j], this.h[i]];
    [this.n[i], this.n[j]] = [this.n[j], this.n[i]];
  }
  push(f: number, h: number, n: number): void {
    this.f.push(f);
    this.h.push(h);
    this.n.push(n);
    let i = this.n.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(i, p)) break;
      this.swap(i, p);
      i = p;
    }
  }
  pop(): number {
    const top = this.n[0];
    const last = this.n.length - 1;
    this.swap(0, last);
    this.f.pop();
    this.h.pop();
    this.n.pop();
    let i = 0;
    for (;;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let m = i;
      if (l < this.n.length && this.less(l, m)) m = l;
      if (r < this.n.length && this.less(r, m)) m = r;
      if (m === i) break;
      this.swap(i, m);
      i = m;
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

function ensureScratch(n: number): void {
  if (scratchSize === n) return;
  scratchSize = n;
  gScore = new Int32Array(n);
  came = new Int32Array(n);
  stamp = new Int32Array(n);
  closedStamp = new Int32Array(n);
  gen = 0;
}

const DIRS = [1, 0, -1, 0, 0, 1, 0, -1, 1, 1, 1, -1, -1, 1, -1, -1];

/** Cost of climbing the stair between the ground and a roof (a few tiles' walk). */
export const CLIMB = 40;

export interface PathStats {
  expanded: number;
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
  const N = map.w * map.h;
  const start = tileIndex(map, sx, sy) + (startLayer ? N : 0);
  const goal = tileIndex(map, gx, gy) + (goalLayer ? N : 0);
  if (start === goal) return [start];
  const roofs = !!map.roof && !groundOnly;
  ensureScratch(map.roof ? 2 * N : N);
  gen++;
  const heap = new Heap();
  gScore[start] = 0;
  stamp[start] = gen;
  came[start] = -1;
  heap.push(octile(sx, sy, gx, gy), octile(sx, sy, gx, gy), start);
  let expanded = 0;
  const visit = (cur: number, n: number, ng: number, nx: number, ny: number): void => {
    if (closedStamp[n] === gen) return;
    if (stamp[n] === gen && ng >= gScore[n]) return;
    stamp[n] = gen;
    gScore[n] = ng;
    came[n] = cur;
    const h = octile(nx, ny, gx, gy);
    heap.push(ng + h, h, n);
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
    const up = cur >= N;
    const t = up ? cur - N : cur;
    const cx = t % map.w;
    const cy = (t - cx) / map.w;
    const cg = gScore[cur];
    // which roof this node is on (a landing node on the roof plane takes its roof)
    const layer = up ? map.roof![t] || map.stair![t] : 0;
    const base = up ? N : 0;
    for (let d = 0; d < 16; d += 2) {
      const dx = DIRS[d];
      const dy = DIRS[d + 1];
      const nx = cx + dx;
      const ny = cy + dy;
      if (isBlocked(map, nx, ny, layer)) continue;
      const diag = dx !== 0 && dy !== 0;
      if (diag && (isBlocked(map, cx + dx, cy, layer) || isBlocked(map, cx, cy + dy, layer))) continue; // no corner cutting
      visit(cur, ny * map.w + nx + base, cg + (diag ? DIAG : ORTHO), nx, ny);
    }
    // stairs: a landing links the ground and its roof
    if (roofs && map.stair![t]) visit(cur, up ? t : t + N, cg + CLIMB, cx, cy);
  }
  if (stats) stats.expanded = expanded;
  if (closedStamp[goal] !== gen) return null;
  const out: number[] = [];
  for (let c = goal; c !== -1; c = came[c]) out.push(c);
  out.reverse();
  return out;
}

/** The layer a findPath node is on (0 = ground, else the roof id). */
export function nodeLayer(map: GameMap, node: number): number {
  const N = map.w * map.h;
  if (node < N) return 0;
  const t = node - N;
  return map.roof![t] || map.stair![t];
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
  r: number,
): number[] {
  const N = map.w * map.h;
  const out: number[] = [];
  let ax = startX;
  let ay = startY;
  let from = 0;
  for (let i = 1; i <= tiles.length; i++) {
    // a run ends where the plane changes (or at the end)
    if (i < tiles.length && tiles[i] >= N === tiles[from] >= N) continue;
    const run = tiles.slice(from, i);
    const layer = nodeLayer(map, run[run.length - 1]);
    const last = i === tiles.length;
    const endT = run[run.length - 1] % N;
    const ex = last ? goalX : tileCenter(endT % map.w);
    const ey = last ? goalY : tileCenter((endT - (endT % map.w)) / map.w);
    smoothRun(map, ax, ay, run.map((n) => n % N), ex, ey, r, layer, out);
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
  r: number,
  layer: number,
  out: number[],
): void {
  const pts: number[] = [];
  for (let i = 1; i < tiles.length - 1; i++) {
    const t = tiles[i];
    const tx = t % map.w;
    pts.push(tileCenter(tx), tileCenter((t - tx) / map.w));
  }
  pts.push(goalX, goalY);
  let ax = startX;
  let ay = startY;
  let i = 0;
  const n = pts.length / 2;
  while (i < n) {
    // advance j while the anchor can see point j
    let j = i;
    while (j + 1 < n && segmentClear(map, ax, ay, pts[2 * (j + 1)], pts[2 * (j + 1) + 1], r, layer)) j++;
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
