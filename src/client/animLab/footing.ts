// SPDX-License-Identifier: Apache-2.0
// Where a foot lands on uneven floor. Read from the floor's height alone, so
// it works on any steps, stairs, kerbs or ledges, in the lab and in play:
// looking along the way the body goes, the floor is cut into level patches at
// every edge (a change in height of a few centimetres within two), and a foot
// coming down on a short patch (a tread, a step) is put in the middle of it,
// as people do on stairs, never on the tread the other foot stands on. A long patch is like level ground: the foot lands where
// the stride puts it, only kept whole on it, heel and toe off the edges. So
// shallow steps too deep to take one to a stride get an extra, shorter step on
// some, as people's do.

import * as THREE from 'three';
import { FOOT } from './figure.ts';

/** A patch this deep or less (m, along the way) between two edges has the
 *  foot set in its middle; deeper ones are walked on like level ground. */
export const CENTRE_UP_TO = 0.75;
/** Farthest a landing is moved on from where the stride put it (m), and
 *  farthest it is brought back short of it (further: a long stride up a
 *  flight comes back to the next tread rather than taking two). */
const MOST_ON = 0.45;
const MOST_BACK = 0.95;
/** Most a step climbs or drops (m) from the floor the other foot stands on:
 *  a flight with taller treads is taken a tread a step, never two at once
 *  however long the stride. */
export const MOST_RISE = 0.5;
/** Most steps a second up or down a flight: a figure going faster than this
 *  a tread a step takes more treads to a step (a run up the game's stairs
 *  takes them two at a time), up to MOST_BOUND of climb. */
export const MOST_CADENCE = 5;
/** Most climb or drop in one step (m) when the pace calls for it. */
export const MOST_BOUND = 0.65;
/** A floor this far (m) past what a step may climb or drop is never stepped
 *  onto, even when nothing else is in reach: the foot stays where the stride
 *  put it. */
const NEVER_OVER = 0.35;
/** Least a step goes on past the other foot (m). */
const AHEAD = 0.1;
/** Room kept between the foot (heel or toe) and an edge, m. */
const EDGE_ROOM = 0.03;
/** The shallowest tread a foot is set on (m along the way): most of the sole,
 *  the rest over its edge, as people stand on a steep stair's shallow treads
 *  with the heel or toe over the edge. Requiring the whole sole and room at
 *  both ends (until 2026-12-21) ruled out every tread of a fire escape (0.26 m
 *  deep), so no step was placed on a tread at all and the one long patch in
 *  reach, the platform at the top, took the foot in one 1.75 m step (Chris's
 *  recording). */
export const LEAST_TREAD = 0.7 * (FOOT.toe + FOOT.heel);
/** A change in floor height between two samples this far apart (m) or more
 *  is an edge; anything gentler is a slope walked over (a ramp). */
const SAMPLE = 0.02;
const EDGE = 0.03;

/** One level stretch of floor along the line, from `a` to `b` (m from the
 *  line's start), at height `y`. */
interface Patch {
  a: number;
  b: number;
  y: number;
}

/** The level patches along a line from `start` going `way` (unit, level) for
 *  `length` metres, at height(x, z). Slopes stay in one patch; its `y` is its
 *  height in the middle. */
export function patchesAlong(height: (x: number, z: number) => number, start: THREE.Vector3, way: THREE.Vector3, from: number, length: number): Patch[] {
  const out: Patch[] = [];
  let a = from;
  let last = height(start.x + way.x * from, start.z + way.z * from);
  for (let s = from + SAMPLE; s <= length + 1e-9; s += SAMPLE) {
    const y = height(start.x + way.x * s, start.z + way.z * s);
    if (Math.abs(y - last) >= EDGE) {
      out.push({ a, b: s - SAMPLE / 2, y: height(start.x + way.x * ((a + s - SAMPLE / 2) / 2), start.z + way.z * ((a + s - SAMPLE / 2) / 2)) });
      a = s - SAMPLE / 2;
    }
    last = y;
  }
  out.push({ a, b: length, y: height(start.x + way.x * ((a + length) / 2), start.z + way.z * ((a + length) / 2)) });
  return out;
}

/** How many treads a step takes on a flight of treads `depth` deep and
 *  `rise` high, for a stride `stride` at `speed` m/s: one unless the stride is
 *  2.5 treads long or more (a run up ordinary stairs takes them two at a time,
 *  a walk one), never climbing more than MOST_RISE at once; but at a pace that
 *  would need more than MOST_CADENCE steps a second, as many as keep it under
 *  that, up to MOST_BOUND of climb. Running up the game's public stairs (0.5 m
 *  half treads, 0.3 m high, 4.4 m/s) that's two at a time; a walk one. */
export function treadsPerStep(stride: number, depth: number, rise: number, speed = 0): number {
  const r = Math.max(rise, 1e-6);
  const calm = Math.min(Math.max(1, Math.floor(MOST_RISE / r + 1e-9)), Math.max(1, Math.floor(stride / (2.5 * depth) + 1e-9)));
  const quick = Math.min(Math.max(1, Math.floor(MOST_BOUND / r + 1e-9)), Math.ceil(speed / (MOST_CADENCE * depth) - 1e-9));
  return Math.max(calm, quick);
}

/**
 * Move a planned landing `landing` (on the floor, changed in place) for a foot
 * whose body goes `heading` at `speed` m/s with a stride of `stride` m, the other foot at
 * `other` (where it is coming down, if it is in the air). Along the heading
 * only: the landing keeps its side. Returns how far it was moved along the
 * heading (m, forward positive). The rules, in order:
 * - a short patch (a tread) takes the foot in its middle, a long one where
 *   the stride put it, kept whole on it (heel and toe EDGE_ROOM off its edges)
 *   and never behind the other foot;
 * - never onto the tread the other foot stands on, nor behind that foot;
 * - no treads passed over beyond what the step takes (treadsPerStep), and
 *   no climb or drop from the other foot's floor over MOST_RISE, or what
 *   those treads climb if more;
 * - of what's left, the spot nearest the plan, within MOST_ON on and
 *   MOST_BACK back; if nothing is, the nearest anywhere in the look, the
 *   climb rule then only weighed against the distance.
 */
export function placeFoot(height: (x: number, z: number) => number, landing: THREE.Vector3, heading: THREE.Vector3, stride: number, other: THREE.Vector3, speed = 0): number {
  const way = new THREE.Vector3(heading.x, 0, heading.z);
  if (way.lengthSq() < 1e-9) return 0;
  way.normalize();
  // look from a little behind the planned landing to a little past it
  const span = MOST_BACK + 0.3;
  const start = landing.clone().addScaledVector(way, -span);
  const patches = patchesAlong(height, start, way, 0, 2 * span);
  if (patches.length === 1) return 0;
  const at = span;
  const otherAt = (other.x - start.x) * way.x + (other.z - start.z) * way.z;
  const otherY = height(other.x, other.z);
  const isShort = (p: Patch): boolean => p.a > 1e-6 && p.b < 2 * span - 1e-6 && p.b - p.a <= CENTRE_UP_TO;
  // the ankle's place to stand a foot in the middle of a patch, or as near
  // to `want` as keeps the whole foot on it
  const middle = (p: Patch): number => (p.a + p.b) / 2 - (FOOT.toe - FOOT.heel) / 2;
  const keepOn = (p: Patch, want: number): number => Math.min(Math.max(want, p.a + FOOT.heel + EDGE_ROOM), p.b - FOOT.toe - EDGE_ROOM);
  let best = at;
  let bestCost = Infinity;
  for (const loose of [false, true]) {
    if (Number.isFinite(bestCost)) break;
    for (const [k, p] of patches.entries()) {
      if (p.b - p.a < LEAST_TREAD) continue;
      const short = isShort(p);
      const spot = short ? middle(p) : keepOn(p, Math.max(at, otherAt + AHEAD));
      if (short && otherAt >= p.a && otherAt <= p.b && Math.abs(otherY - p.y) < EDGE) continue;
      if (spot < otherAt + AHEAD - 1e-6) continue;
      // treads passed over between the other foot and this one
      let passed = 0;
      for (let j = 0; j < k; j++) if (isShort(patches[j]) && patches[j].a > otherAt) passed++;
      const rise = k > 0 ? Math.abs(p.y - patches[k - 1].y) : 0;
      const treads = short ? treadsPerStep(stride, p.b - p.a, rise, speed) : 1;
      const skips = Math.max(0, passed - (treads - 1));
      // (what the treads climb counts only up to MOST_BOUND: a drop of 11 m
      // off a roof's edge read as one tread of 11 m, and so as allowed)
      const over = Math.max(0, Math.abs(p.y - otherY) - Math.max(MOST_RISE, Math.min(MOST_BOUND, treads * rise) + 0.02));
      const move = spot - at;
      // never, however little else is left: a floor no step reaches (the
      // street below a roof's edge). Only weighed against the distance, the
      // street 11 m down was taken at the top of a fire escape, where every
      // spot on the roof was behind the other foot, and the figure stood
      // with one foot on the street (Chris, 2026-12-21: "teleports down to
      // the ground and ... shoots back up").
      if (over > NEVER_OVER) continue;
      if (!loose && (over > 0 || skips > 0 || move > MOST_ON || move < -MOST_BACK)) continue;
      // nearest to the plan, a little in favour of going on rather than back
      const cost = Math.abs(move) * (move < 0 ? 1.2 : 1) + 10 * over + 2 * skips;
      if (cost < bestCost) {
        bestCost = cost;
        best = spot;
      }
    }
  }
  if (!Number.isFinite(bestCost)) return 0;
  const move = best - at;
  landing.addScaledVector(way, move);
  landing.y = height(landing.x, landing.z);
  return move;
}

/** How far ahead of the body (m) a flight is looked for. */
const FLIGHT_LOOK = 1.6;

/**
 * The stride to take on a flight of short treads at or ahead of `body` going
 * `heading` at `speed` m/s, for a gait whose stride is `stride`: treadsPerStep treads, so the
 * steps keep time with the treads, eased in from the gait's own stride over
 * the last stride before the first tread. Undefined when no flight is ahead
 * (level ground, a ramp, deep steps).
 */
export function flightStride(height: (x: number, z: number) => number, body: THREE.Vector3, heading: THREE.Vector3, stride: number, speed = 0): number | undefined {
  const way = new THREE.Vector3(heading.x, 0, heading.z);
  if (way.lengthSq() < 1e-9) return undefined;
  way.normalize();
  const patches = patchesAlong(height, body, way, -0.3, FLIGHT_LOOK);
  // the treads: short patches with an edge at each end
  let depth = 0;
  let rise = 0;
  let n = 0;
  let first = Infinity;
  for (let k = 1; k < patches.length - 1; k++) {
    const p = patches[k];
    const d = p.b - p.a;
    if (d > CENTRE_UP_TO || d < LEAST_TREAD) continue;
    const r = Math.max(Math.abs(p.y - patches[k - 1].y), Math.abs(patches[k + 1].y - p.y));
    if (r > MOST_BOUND * 1.2) continue;
    depth += d;
    rise = Math.max(rise, r);
    n++;
    first = Math.min(first, p.a);
  }
  if (n < 1) return undefined;
  depth /= n;
  const onFlight = treadsPerStep(stride, depth, rise, speed) * depth;
  const t = Math.min(1, Math.max(0, first / Math.max(0.1, stride)));
  return onFlight + (stride - onFlight) * t;
}
