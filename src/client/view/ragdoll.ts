// A limp body for an animated figure that has died: every drawn point of the
// figure becomes a weight that falls under gravity, held together only by its
// bones (sticks of fixed length), so with nothing holding it up the knees
// buckle and it drops where it stood. The shot that killed it pushes the upper
// body away from the shooter. The floor stops each point; nothing else does
// (walls, cars and other bodies are passed through). Once it lies still it
// stops moving for good and is drawn from where it came to rest.
//
// The usual position-based scheme ("Verlet" points and stick constraints, as
// in many games' ragdolls): no masses or torques to tune, stable at a fixed
// small step, and cheap for the 19 points of a figure. View only.

import * as THREE from 'three';
import { BODY, type Skeleton } from '../animLab/figure.ts';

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
const SETTLE_BY = 5;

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
  private readonly floor: (x: number, z: number) => number;
  private left = 0;
  private age = 0;
  private stillFor = 0;
  /** It lies still and no longer moves. */
  settled = false;

  /** Start from the figure as last drawn, moving at `velocity` (m/s), with a
   *  shot's push `push` (m/s, along the ground) on the upper body. */
  constructor(from: Skeleton, velocity: THREE.Vector3, push: THREE.Vector3, floor: (x: number, z: number) => number) {
    this.floor = floor;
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
    // starting speeds: the body's own, the shot's push, the knees giving way
    const forward = this.forward();
    this.prev = POINTS.map((name, k) => {
      const v = velocity.clone().addScaledVector(push, PUSH_SHARE[name] ?? 0);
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
      this.onFloor(false);
    }
    this.onFloor(true);
    for (let k = 0; k < at.length; k++) fastest = Math.max(fastest, at[k].distanceTo(prev[k]) / STEP);
    this.age += STEP;
    this.stillFor = fastest < STILL_SPEED ? this.stillFor + STEP : 0;
    if ((this.age > 0.3 && this.stillFor >= STILL_FOR) || this.age >= SETTLE_BY) this.settled = true;
  }

  /** Keep every point on or above the floor; with `grip` (once a step),
   *  points on it also lose speed along it and stop moving down. */
  private onFloor(grip: boolean): void {
    for (let k = 0; k < this.at.length; k++) {
      const p = this.at[k];
      const ground = this.floor(p.x, p.z) + this.radius[k];
      if (p.y > ground + (grip ? 0.005 : 0)) continue;
      p.y = Math.max(p.y, ground);
      if (!grip) continue;
      const q = this.prev[k];
      q.x = p.x - (p.x - q.x) * FLOOR_KEEP;
      q.z = p.z - (p.z - q.z) * FLOOR_KEEP;
      if (q.y < p.y) q.y = p.y;
    }
  }
}
