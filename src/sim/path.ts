// A* on the tile grid (8-way, no corner cutting, integer octile costs) plus
// line-of-sight smoothing into millimetre waypoints. Ties break on tile index
// so results are identical on every runtime.

import { idx, isBlocked, segmentClear, tileCenter, type GameMap } from './map.ts';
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

export interface PathStats {
  expanded: number;
}

/**
 * Tile path from (sx,sy) to (gx,gy) inclusive, or null when unreachable or the
 * node budget runs out.
 */
export function findPath(
  m: GameMap,
  sx: number,
  sy: number,
  gx: number,
  gy: number,
  maxExpand = 20000,
  stats?: PathStats,
): number[] | null {
  if (isBlocked(m, gx, gy) || isBlocked(m, sx, sy)) return null;
  const start = idx(m, sx, sy);
  const goal = idx(m, gx, gy);
  if (start === goal) return [start];
  ensureScratch(m.w * m.h);
  gen++;
  const heap = new Heap();
  gScore[start] = 0;
  stamp[start] = gen;
  came[start] = -1;
  heap.push(octile(sx, sy, gx, gy), octile(sx, sy, gx, gy), start);
  let expanded = 0;
  while (heap.size > 0) {
    const cur = heap.pop();
    if (closedStamp[cur] === gen) continue;
    closedStamp[cur] = gen;
    if (cur === goal) break;
    if (++expanded > maxExpand) {
      if (stats) stats.expanded = expanded;
      return null;
    }
    const cx = cur % m.w;
    const cy = (cur - cx) / m.w;
    const cg = gScore[cur];
    for (let d = 0; d < 16; d += 2) {
      const dx = DIRS[d];
      const dy = DIRS[d + 1];
      const nx = cx + dx;
      const ny = cy + dy;
      if (isBlocked(m, nx, ny)) continue;
      const diag = dx !== 0 && dy !== 0;
      if (diag && (isBlocked(m, cx + dx, cy) || isBlocked(m, cx, cy + dy))) continue; // no corner cutting
      const n = ny * m.w + nx;
      if (closedStamp[n] === gen) continue;
      const ng = cg + (diag ? DIAG : ORTHO);
      if (stamp[n] === gen && ng >= gScore[n]) continue;
      stamp[n] = gen;
      gScore[n] = ng;
      came[n] = cur;
      const h = octile(nx, ny, gx, gy);
      heap.push(ng + h, h, n);
    }
  }
  if (stats) stats.expanded = expanded;
  if (closedStamp[goal] !== gen) return null;
  const out: number[] = [];
  for (let c = goal; c !== -1; c = came[c]) out.push(c);
  out.reverse();
  return out;
}

/**
 * Turn a tile path into waypoints [x0,y0,x1,y1,...] in mm, skipping the start,
 * ending exactly at (goalX, goalY), keeping only corners a circle of radius r
 * actually needs.
 */
export function smoothPath(
  m: GameMap,
  startX: number,
  startY: number,
  tiles: number[],
  goalX: number,
  goalY: number,
  r: number,
): number[] {
  const pts: number[] = [];
  for (let i = 1; i < tiles.length - 1; i++) {
    const t = tiles[i];
    const tx = t % m.w;
    pts.push(tileCenter(tx), tileCenter((t - tx) / m.w));
  }
  pts.push(goalX, goalY);
  const out: number[] = [];
  let ax = startX;
  let ay = startY;
  let i = 0;
  const n = pts.length / 2;
  while (i < n) {
    // advance j while the anchor can see point j
    let j = i;
    while (j + 1 < n && segmentClear(m, ax, ay, pts[2 * (j + 1)], pts[2 * (j + 1) + 1], r)) j++;
    out.push(pts[2 * j], pts[2 * j + 1]);
    ax = pts[2 * j];
    ay = pts[2 * j + 1];
    i = j + 1;
  }
  return out;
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
