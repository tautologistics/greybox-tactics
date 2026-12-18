// SPDX-License-Identifier: Apache-2.0
// A limp body for an animated figure that has died: every drawn point of the
// figure becomes a weight that falls under gravity, held together only by its
// bones (sticks of fixed length), so with nothing holding it up the knees
// buckle and it drops where it stood. The shot that killed it pushes the upper
// body away from the shooter; a car that ran it down sweeps its legs along.
// Each point stops on whatever solid is under it (the ground, a roof, a
// crate, a parked car, a raised walkway) and is held out of the sides of
// solids it runs into, so a body killed at a roof edge slumps over it and
// falls off, and one thrown at a wall ends against it. Moving cars and other
// bodies are passed through. Once it lies still it stops moving for good and
// is drawn from where it came to rest.
//
// The usual position-based scheme ("Verlet" points and stick constraints, as
// in many games' ragdolls): no masses or torques to tune, stable at a fixed
// small step, and cheap for the 19 points of a figure. View only.

import * as THREE from 'three';
import { floorAt, type GameMap } from '../../sim/index.ts';
import { BODY, type Skeleton } from '../animLab/figure.ts';

/** The solid on the 1 m tile under a point (x, z in metres): the height of its
 *  top in metres, 0 for open ground (the raised quarter's ground height on it). Positive: a solid block from the ground
 *  up (a building, a crate, a parked car). Negative: minus the top of a slab
 *  that can be passed under (a raised walkway). A number, not an object, as
 *  it is asked for every point several times a step. */
export type SolidAt = (x: number, z: number) => number;

/** The map's solids as they are now (parked cars are in the map while parked). */
export function mapSolids(map: GameMap): SolidAt {
  return (x, z) => {
    const tx = Math.floor(x);
    const tz = Math.floor(z);
    if (tx < 0 || tz < 0 || tx >= map.w || tz >= map.h) return 0;
    const i = tz * map.w + tx;
    // the raised quarter's ground is a solid block from 0 up, the walls on it stand on it
    const ground = map.ground ? map.ground[i] : 0;
    if (map.blocked[i]) return (ground + map.height[i]) / 10;
    if (map.deck && map.deck[i] && map.roof && map.roof[i]) return -floorAt(map, map.roof[i], i % map.w, Math.floor(i / map.w)) / 10;
    return ground / 10;
  };
}

/** The points that move; the pelvis and chest are the middles of the hips and
 *  of the shoulders, worked out after each step. */
const POINTS = ['head', 'hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR', 'toeL', 'toeR', 'heelL', 'heelR', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'wristL', 'wristR'] as const;
type Point = (typeof POINTS)[number];

/** How far each point keeps off the floor (its drawn thickness), in metres. */
const RADIUS: Partial<Record<Point, number>> = { head: 0.1, hipL: 0.07, hipR: 0.07, shoulderL: 0.06, shoulderR: 0.06 };
const RADIUS_LIMB = 0.04;

/** Fixed step (s), constraint passes per step, gravity (m/s²). */
const STEP = 1 / 120;
const PASSES = 8;
const GRAVITY = 9.8;
/** Share of the velocity kept each step in the air, and on the floor
 *  sideways (the floor's grip). */
const AIR_KEEP = 0.998;
const FLOOR_KEEP = 0.55;
/** The killing shot's push on the upper body (m/s): base plus per point of
 *  the weapon's damage (a rifle about 2, a pistol about 1.2). */
export const DEATH_PUSH = { base: 0.6, perDamage: 1 / 30 };
/** Share of the push each part takes: the shot lands on the upper body. */
const PUSH_SHARE: Partial<Record<Point, number>> = { head: 1, shoulderL: 1, shoulderR: 1, elbowL: 0.8, elbowR: 0.8, wristL: 0.6, wristR: 0.6, hipL: 0.45, hipR: 0.45, kneeL: 0.15, kneeR: 0.15 };
/** The knees start forward this fast (m/s), so a body standing straight still
 *  folds at the knees instead of toppling like a plank. Nothing else keeps a
 *  knee bending forward: a hinge rule fought the floor and the fold limit and
 *  threw bodies back up, and without it a lying leg ends at most a few
 *  centimetres past straight. */
const KNEE_GIVE = 0.7;
/** Tightest fold of a knee and of an elbow (inside angle, degrees). */
const KNEE_FOLD = 35;
const ELBOW_FOLD = 30;
/** Lying still: every point slower than this (m/s) for this long (s), or this
 *  long since it fell, whichever comes first. */
const STILL_SPEED = 0.05;
const STILL_FOR = 0.4;
/** Long enough to fall from the tallest roofs (about 3 s from 40 m) and land. */
const SETTLE_BY = 8;
/** A point that was this close above a solid's top (m) the step before is
 *  coming down onto it; lower than that, it ran into its side. */
const ON_TOP = 0.05;
/** A car's knock (m/s) as each part takes it: it lands on the legs, so the
 *  feet go out from under the body and it turns over. */
const KNOCK_SHARE: Partial<Record<Point, number>> = { ankleL: 1, ankleR: 1, toeL: 1, toeR: 1, heelL: 1, heelR: 1, kneeL: 1, kneeR: 1, hipL: 0.75, hipR: 0.75, shoulderL: 0.45, shoulderR: 0.45, elbowL: 0.45, elbowR: 0.45, wristL: 0.4, wristR: 0.4, head: 0.35 };
/** Upward share of a car's knock on the legs (the bonnet lifts them). */
const KNOCK_LIFT = 0.6;

interface Stick {
  a: number;
  b: number;
  length: number;
  /** Only stops the points coming closer than this (a fold limit). */
  minOnly?: boolean;
}

/** One falling body. */
export class Ragdoll {
  private readonly at: THREE.Vector3[];
  private readonly prev: THREE.Vector3[];
  private readonly radius: number[];
  private readonly sticks: Stick[] = [];
  private readonly solidAt: SolidAt;
  private left = 0;
  private age = 0;
  private stillFor = 0;
  /** It lies still and no longer moves. */
  settled = false;

  /** Start from the figure as last drawn, moving at `velocity` (m/s), with a
   *  shot's push `push` (m/s, along the ground) on the upper body and a car's
   *  `knock` (m/s, along the ground) mostly on the legs. */
  constructor(from: Skeleton, velocity: THREE.Vector3, push: THREE.Vector3, solidAt: SolidAt, knock: THREE.Vector3 = new THREE.Vector3()) {
    this.solidAt = solidAt;
    this.at = POINTS.map((name) => from[name].clone());
    this.radius = POINTS.map((name) => RADIUS[name] ?? RADIUS_LIMB);
    const i = (name: Point): number => POINTS.indexOf(name);
    const rest = (a: Point, b: Point): number => from[a].distanceTo(from[b]);
    const stick = (a: Point, b: Point): void => {
      this.sticks.push({ a: i(a), b: i(b), length: rest(a, b) });
    };
    const atLeast = (a: Point, b: Point, length: number): void => {
      this.sticks.push({ a: i(a), b: i(b), length, minOnly: true });
    };
    // the trunk as one rigid box: hips, shoulders, sides and both diagonals
    for (const [a, b] of [
      ['hipL', 'hipR'],
      ['shoulderL', 'shoulderR'],
      ['hipL', 'shoulderL'],
      ['hipR', 'shoulderR'],
      ['hipL', 'shoulderR'],
      ['hipR', 'shoulderL'],
    ] as [Point, Point][])
      stick(a, b);
    // the head on the shoulders; it can nod forward but not into the chest
    stick('head', 'shoulderL');
    stick('head', 'shoulderR');
    atLeast('head', 'hipL', rest('head', 'hipL') * 0.92);
    atLeast('head', 'hipR', rest('head', 'hipR') * 0.92);
    const fold = (upper: number, lower: number, inside: number): number =>
      Math.sqrt(upper * upper + lower * lower - 2 * upper * lower * Math.cos((inside * Math.PI) / 180));
    for (const side of ['L', 'R'] as const) {
      const p = (name: string): Point => (name + side) as Point;
      stick(p('hip'), p('knee'));
      stick(p('knee'), p('ankle'));
      atLeast(p('hip'), p('ankle'), fold(BODY.thigh, BODY.shin, KNEE_FOLD));
      // the foot is rigid; the ankle is loose but a foot can't fold into the shin
      stick(p('ankle'), p('toe'));
      stick(p('ankle'), p('heel'));
      stick(p('toe'), p('heel'));
      atLeast(p('knee'), p('toe'), rest(p('knee'), p('toe')) * 0.85);
      atLeast(p('knee'), p('heel'), rest(p('knee'), p('heel')) * 0.85);
      // a thigh can't swing up into the chest
      atLeast(p('knee'), p('shoulder'), 0.45);
      stick(p('shoulder'), p('elbow'));
      stick(p('elbow'), p('wrist'));
      atLeast(p('shoulder'), p('wrist'), fold(BODY.upperArm, BODY.forearm, ELBOW_FOLD));
    }
    // starting speeds: the body's own, the shot's push, a car's knock, the knees giving way
    const forward = this.forward();
    const lift = knock.length() * KNOCK_LIFT;
    this.prev = POINTS.map((name, k) => {
      const v = velocity.clone().addScaledVector(push, PUSH_SHARE[name] ?? 0);
      const knocked = KNOCK_SHARE[name] ?? 0;
      v.addScaledVector(knock, knocked);
      v.y += lift * knocked;
      if (name === 'kneeL' || name === 'kneeR') v.addScaledVector(forward, KNEE_GIVE);
      return this.at[k].clone().addScaledVector(v, -STEP);
    });
  }

  /** Move it on `dt` seconds of play (0 while paused). */
  step(dt: number): void {
    if (this.settled || dt <= 0) return;
    this.left += Math.min(dt, 0.1);
    while (this.left >= STEP && !this.settled) {
      this.left -= STEP;
      this.tick();
    }
  }

  /** Run it until it lies still (for a body that died out of sight). */
  settle(): void {
    while (!this.settled) this.tick();
  }

  /** Where every drawn point is now. */
  skeleton(): Skeleton {
    const p = Object.fromEntries(POINTS.map((name, k) => [name, this.at[k].clone()])) as Record<Point, THREE.Vector3>;
    return {
      ...p,
      pelvis: p.hipL.clone().add(p.hipR).multiplyScalar(0.5),
      chest: p.shoulderL.clone().add(p.shoulderR).multiplyScalar(0.5),
    };
  }

  /** Shift it along the ground (the body was moved). */
  shift(by: THREE.Vector3): void {
    for (let k = 0; k < this.at.length; k++) {
      this.at[k].add(by);
      this.prev[k].add(by);
    }
  }

  /** The way the trunk's front faces. */
  private forward(): THREE.Vector3 {
    const at = (name: Point): THREE.Vector3 => this.at[POINTS.indexOf(name)];
    const right = at('hipR').clone().sub(at('hipL'));
    const up = at('shoulderL').clone().add(at('shoulderR')).sub(at('hipL')).sub(at('hipR'));
    const forward = new THREE.Vector3().crossVectors(up, right);
    return forward.lengthSq() > 1e-8 ? forward.normalize() : new THREE.Vector3(0, 0, 1);
  }

  private tick(): void {
    const at = this.at;
    const prev = this.prev;
    let fastest = 0;
    const v = new THREE.Vector3();
    for (let k = 0; k < at.length; k++) {
      v.subVectors(at[k], prev[k]).multiplyScalar(AIR_KEEP);
      prev[k].copy(at[k]);
      at[k].add(v);
      at[k].y -= GRAVITY * STEP * STEP;
    }
    const d = new THREE.Vector3();
    for (let pass = 0; pass < PASSES; pass++) {
      for (const s of this.sticks) {
        d.subVectors(at[s.b], at[s.a]);
        const length = d.length();
        if (length < 1e-6) continue;
        if (s.minOnly && length >= s.length) continue;
        d.multiplyScalar((length - s.length) / length / 2);
        at[s.a].add(d);
        at[s.b].sub(d);
      }
      this.collide(false);
    }
    this.collide(true);
    for (let k = 0; k < at.length; k++) fastest = Math.max(fastest, at[k].distanceTo(prev[k]) / STEP);
    this.age += STEP;
    this.stillFor = fastest < STILL_SPEED ? this.stillFor + STEP : 0;
    if ((this.age > 0.3 && this.stillFor >= STILL_FOR) || this.age >= SETTLE_BY) this.settled = true;
  }

  /** Keep every point out of the solids: one that ran into a solid's side is
   *  put back outside it (on the side it came from, its own thickness off);
   *  one coming down on a top, or on the ground, stays on it. With `grip`
   *  (once a step), points lying on something also lose speed along it and
   *  stop moving down. A point already inside a solid at the step's start (an
   *  arm through a wall as it died) is left to pass through, rather than be
   *  thrown out to a far face or onto a roof. */
  private collide(grip: boolean): void {
    for (let k = 0; k < this.at.length; k++) {
      const p = this.at[k];
      const q = this.prev[k];
      const r = this.radius[k];
      let solid = this.solidAt(p.x, p.z);
      if (solid > 0 && p.y < solid && q.y < solid - ON_TOP) {
        // into its side: back out across the face it crossed
        const px = Math.floor(p.x);
        const qx = Math.floor(q.x);
        const pz = Math.floor(p.z);
        const qz = Math.floor(q.z);
        if (px !== qx) p.x = px > qx ? px - r : px + 1 + r;
        if (pz !== qz) p.z = pz > qz ? pz - r : pz + 1 + r;
        solid = this.solidAt(p.x, p.z);
      }
      const top = Math.abs(solid);
      const under = top > 0 && q.y >= top - ON_TOP ? top : 0;
      const ground = under + r;
      if (p.y > ground + (grip ? 0.005 : 0)) continue;
      p.y = Math.max(p.y, ground);
      if (!grip) continue;
      q.x = p.x - (p.x - q.x) * FLOOR_KEEP;
      q.z = p.z - (p.z - q.z) * FLOOR_KEEP;
      if (q.y < p.y) q.y = p.y;
    }
  }
}
