// SPDX-License-Identifier: Apache-2.0
// The lab's turning stations. Corners: a runner goes round a triangle with
// three different corner angles, each corner rounded the way the game rounds
// the corners of a route (TURNS, src/sim/movement.ts), with the foot on the
// outside of each turn set down wider to push off into it, except a corner
// too sharp to round, where it brakes in and pivots. Shuttle run: a figure
// goes back and forth along a line, turning round at each end with a pivot
// when running, or stopping and stepping round when walking (pivot.ts).

import * as THREE from 'three';
import { BODY, type PoseTargets } from './figure.ts';
import { type GaitTune, type Ground, Walker } from './gait.ts';
import { catchOf, PivotTurn, PUSH_SPEED, smooth, StopTurn } from './pivot.ts';
import { TURNS } from '#theme/content/movement.ts';
import { TICK_HZ } from '../../sim/unit.ts';
import { type LabTune, LoopStation, type LoopPath, type MoveTune, type PathPoint, Station, swingingHands, torso } from './stations.ts';

const UP = new THREE.Vector3(0, 1, 0);

/** The triangle's inside angles, degrees: one sharp corner, one medium and
 *  one gentler than a right angle to turn through (turns of 150°, 130° and
 *  80°). */
export const CORNER_ANGLES = [30, 50, 100];
/** Length of the triangle's longest side, metres. */
const LONGEST_SIDE = 8;

/** How the triangle's corners are rounded, in real units. */
export interface Rounding {
  /** Metres before the corner at which the turn starts, before the shrink
   *  for turns past a right angle. */
  reach: number;
  /** 1: a turn past a right angle shrinks its reach by (1 + cos turn), as
   *  the game does; 0: it doesn't. */
  shrink: number;
  /** Corners turning further than this (radians) aren't rounded: the runner
   *  pivots there. Leave out to round every corner. */
  pivotOver?: number;
}

/** A corner the runner pivots at: how far round the loop it is, the ways in
 *  and out, and the turn (radians, + left about up). */
export interface PivotCorner {
  at: number;
  inDir: THREE.Vector3;
  angle: number;
}

type Piece = { kind: 'line'; from: THREE.Vector3; dir: THREE.Vector3; length: number } | { kind: 'arc'; centre: THREE.Vector3; radius: number; from: number; sweep: number; length: number };

/** A triangle with rounded corners, gone round at constant speed. Each
 *  corner's arc meets the side in and the side out the same distance either
 *  side of the corner (its reach, at most half of either side), with the
 *  radius that makes it touch both: reach / tan(half the turn). */
export class CornerPath implements LoopPath {
  readonly length: number;
  /** Each corner's reach and arc radius, metres, in the order of CORNER_ANGLES. */
  readonly corners: { turn: number; reach: number; radius: number }[] = [];
  /** The corners pivoted at, in order round the loop. */
  readonly pivots: PivotCorner[] = [];
  private readonly pieces: Piece[] = [];

  constructor(rounding: Rounding) {
    // the triangle from its angles (law of sines), centred on the origin
    const [a, b, c] = CORNER_ANGLES.map((deg) => (deg * Math.PI) / 180);
    const longest = Math.max(Math.sin(a), Math.sin(b), Math.sin(c));
    const k = LONGEST_SIDE / longest;
    // side opposite each corner
    const sideB = k * Math.sin(b);
    const sideC = k * Math.sin(c);
    const A = new THREE.Vector3(0, 0, 0);
    const B = new THREE.Vector3(sideC, 0, 0);
    const C = new THREE.Vector3(Math.cos(a) * sideB, 0, Math.sin(a) * sideB);
    const middle = A.clone().add(B).add(C).divideScalar(3);
    const corners = [A, B, C].map((p) => p.sub(middle));
    // round each corner
    const arcs = corners.map((v, i) => {
      const prev = corners[(i + 2) % 3];
      const next = corners[(i + 1) % 3];
      const inDir = v.clone().sub(prev);
      const inLength = inDir.length();
      inDir.normalize();
      const outDir = next.clone().sub(v);
      const outLength = outDir.length();
      outDir.normalize();
      const cos = inDir.dot(outDir);
      const turn = Math.acos(Math.max(-1, Math.min(1, cos)));
      const pivot = rounding.pivotOver !== undefined && turn > rounding.pivotOver;
      let reach = pivot ? 0 : rounding.reach * (cos < 0 ? 1 + rounding.shrink * cos : 1);
      reach = Math.max(0, Math.min(reach, inLength / 2, outLength / 2));
      const radius = reach / Math.tan(turn / 2);
      this.corners.push({ turn, reach, radius });
      const enter = v.clone().addScaledVector(inDir, -reach);
      const leave = v.clone().addScaledVector(outDir, reach);
      // the centre is square to the way in, on the side the path turns to
      const side = Math.sign(inDir.x * outDir.z - inDir.z * outDir.x) || 1;
      const centre = enter.clone().add(new THREE.Vector3(-inDir.z, 0, inDir.x).multiplyScalar(side * radius));
      const from = Math.atan2(enter.z - centre.z, enter.x - centre.x);
      return { enter, leave, centre, radius, from, sweep: side * turn, pivot, inDir };
    });
    let total = 0;
    for (let i = 0; i < 3; i++) {
      const arc = arcs[i];
      // a sharp corner: +angle turns x toward -z, the opposite of the sweep's sign
      if (arc.pivot) this.pivots.push({ at: total, inDir: arc.inDir, angle: -arc.sweep });
      const nextArc = arcs[(i + 1) % 3];
      if (arc.radius > 1e-4) {
        const length = arc.radius * Math.abs(arc.sweep);
        this.pieces.push({ kind: 'arc', centre: arc.centre, radius: arc.radius, from: arc.from, sweep: arc.sweep, length });
        total += length;
      }
      const dir = nextArc.enter.clone().sub(arc.leave);
      const length = dir.length();
      this.pieces.push({ kind: 'line', from: arc.leave, dir: dir.normalize(), length });
      total += length;
    }
    this.length = total;
  }

  at(s: number): PathPoint {
    let d = ((s % this.length) + this.length) % this.length;
    for (const piece of this.pieces) {
      if (d > piece.length && piece !== this.pieces[this.pieces.length - 1]) {
        d -= piece.length;
        continue;
      }
      if (piece.kind === 'line') return { pos: piece.from.clone().addScaledVector(piece.dir, Math.min(d, piece.length)), heading: piece.dir.clone(), turn: 0, inward: new THREE.Vector3() };
      const angle = piece.from + Math.sign(piece.sweep) * (d / piece.radius);
      const out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      return {
        pos: piece.centre.clone().addScaledVector(out, piece.radius),
        heading: new THREE.Vector3(-Math.sin(angle), 0, Math.cos(angle)).multiplyScalar(Math.sign(piece.sweep)),
        turn: 1 / piece.radius,
        inward: out.negate(),
      };
    }
    return { pos: new THREE.Vector3(), heading: new THREE.Vector3(1, 0, 0), turn: 0, inward: new THREE.Vector3() };
  }
}

/** The rounding for these settings at this speed (m/s). Corners turning past
 *  Pivot corners over are pivots instead, when running faster than the
 *  shuttle's Pivot above. */
export function roundingFor(tune: LabTune, speed: number): Rounding {
  const pivotOver = speed > tune.shuttle.pivotAbove ? (TURNS.pivotOver * Math.PI) / 180 : undefined;
  // the game's own corner rule, in metres and seconds (TURNS is mm and ticks)
  return { reach: Math.min(TURNS.max / 1000, speed * (TURNS.lookAhead / TICK_HZ)), shrink: TURNS.shrink / 100, pivotOver };
}

/** Runs round the triangle at the Run settings, rounding its corners, and
 *  braking into and pivoting at those too sharp to round (with the Shuttle
 *  run's pivot settings), speeding up again after. */
export class CornerStation extends LoopStation {
  /** The settings the path was last built for, to rebuild it when they change. */
  private built = '';
  /** Pivoting at a sharp corner, and the turn. */
  pivoting = false;
  readonly pivotTurn = new PivotTurn();
  /** The hips as last placed while running. */
  private readonly lastPelvis = new THREE.Vector3(0, BODY.stand, 0);
  /** This frame's settings, for pace(). */
  private tune: LabTune | null = null;

  constructor(origin: THREE.Vector3) {
    super('Corners', origin, new CornerPath({ reach: 0.84, shrink: 1 }), 'run');
  }

  /** The path as now built, for tests. */
  get path(): CornerPath {
    return this.track as CornerPath;
  }

  protected override outsidePlant(tune: LabTune): number {
    return tune.corners.plant;
  }

  /** Speed (m/s) at `distance` round the loop: top speed, but braking to
   *  Catch from by where the catch for the next pivot corner starts, and
   *  speeding up from a stand after the last one (the Shuttle run's braking
   *  and speed-up distances). */
  speedAt(distance: number, tune: LabTune): number {
    const top = tune.run.speed;
    const pivots = this.path.pivots;
    if (!pivots.length) return top;
    const length = this.track.length;
    const shuttle = tune.shuttle;
    const accel = (top * top) / (2 * Math.max(0.2, shuttle.accel));
    const decel = (top * top) / (2 * Math.max(0.2, shuttle.brake));
    const catchAt = Math.min(shuttle.catchFrom, top);
    const catchRun = catchOf(catchAt, shuttle.pivot).distance;
    let speed = top;
    for (const corner of pivots) {
      const ahead = (((corner.at - distance) % length) + length) % length;
      const since = length - ahead;
      speed = Math.min(speed, Math.sqrt(catchAt * catchAt + 2 * decel * Math.max(0, ahead - catchRun)), Math.sqrt(PUSH_SPEED * PUSH_SPEED + 2 * accel * since));
    }
    return speed;
  }

  protected override pace(distance: number, _stride: number): { speed: number; stride: number; lead: number; lean: number } {
    if (!this.tune) return { speed: 1, stride: 1, lead: 0, lean: 0 };
    const share = this.speedAt(distance, this.tune) / Math.max(0.1, this.tune.run.speed);
    return { speed: share, stride: Math.max(0.3, share), lead: 0, lean: 0 };
  }

  protected override targets(dt: number, tune: LabTune): PoseTargets {
    this.tune = tune;
    const rounding = roundingFor(tune, tune.run.speed);
    const key = `${rounding.reach.toFixed(3)}|${rounding.shrink}|${rounding.pivotOver ?? '-'}`;
    if (key !== this.built) {
      this.built = key;
      this.pivoting = false;
      this.offset.set(0, 0, 0);
      this.setPath(new CornerPath(rounding));
    }
    if (this.pivoting) {
      const pose = this.pivotTurn.update(dt, this.walker, tune.run, tune.shuttle);
      this.root.set(pose.pelvis.x, 0, pose.pelvis.z);
      if (this.pivotTurn.done) {
        // off along the next side from the corner, the body easing back onto it
        this.pivotTurn.finish(this.walker);
        this.pivoting = false;
        const corner = this.nextPivot();
        if (corner) {
          this.distance = corner.at + 0.001;
          this.offset.copy(pose.pelvis).sub(this.track.at(this.distance).pos).setY(0);
        }
        // the run off eases out of the pivot's lean and low hips
        this.easeInto(tune.shuttle.ease);
        return this.targets(0, tune);
      }
      return pose;
    }
    // the catch for the next pivot corner starts so it ends at the corner
    const corner = this.nextPivot();
    if (corner) {
      const speed = this.speedAt(this.distance, tune);
      const ahead = (((corner.at - this.distance) % this.track.length) + this.track.length) % this.track.length;
      if (ahead <= catchOf(speed, tune.shuttle.pivot).distance) {
        this.pivoting = true;
        this.pivotTurn.start(this.walker, this.lastPelvis, speed, corner.inDir, corner.angle, tune.shuttle, 0, tune.run.crouch);
        this.easeInto(EASE_IN);
        return this.targets(0, tune);
      }
    }
    this.offset.multiplyScalar(Math.exp(-dt / BACK_ON_LINE));
    const pose = super.targets(dt, tune);
    this.lastPelvis.copy(pose.pelvis);
    return pose;
  }

  /** The next pivot corner round the loop from here. */
  private nextPivot(): PivotCorner | null {
    const length = this.track.length;
    let best: PivotCorner | null = null;
    let bestAhead = Infinity;
    for (const corner of this.path.pivots) {
      const ahead = (((corner.at - this.distance) % length) + length) % length;
      if (ahead < bestAhead) {
        best = corner;
        bestAhead = ahead;
      }
    }
    return best;
  }
}

const FLAT: Ground = { height: () => 0 };
/** Seconds for the extra lean back and forward to mostly settle. */
const LEAN_EASE = 0.12;
/** Seconds over which a figure eases into a turn from running or walking,
 *  and into walking off after a stop turn (out of a pivot takes the Shuttle
 *  run's Ease out). */
const EASE_IN = 0.15;
/** Seconds for the body to mostly drift back onto the line after a turn. */
const BACK_ON_LINE = 0.6;
/** Lean back while braking, and forward pushing off (radians at Lean 1, at
 *  the hardest of each). Braking's is slight: the body turns side-on to stop
 *  instead of leaning back. */
const BRAKE_LEAN = 0.1;
const PUSH_LEAN = 0.3;

/** How far from the Walk settings (0) to the Run settings (1) a figure going
 *  at `speed` (m/s) is: none at Walk's speed, all at Run's, easing in and out
 *  between. The lab's shuttle and the figures in play both blend by this. */
export function walkToRun(walk: MoveTune, run: MoveTune, speed: number): number {
  return smooth((speed - walk.speed) / Math.max(0.1, run.speed - walk.speed));
}

/** The gait at `speed`: the Walk settings at walking speed, the Run settings
 *  at running speed, blended between, with the stride shortening as it slows
 *  so a runner nearly stopped isn't hopping. */
export function gaitAt(walk: MoveTune, run: MoveTune, speed: number, top: number): MoveTune & { quick: number } {
  const quick = walkToRun(walk, run, speed);
  const mix = (a: number, b: number): number => a + (b - a) * quick;
  const full = mix(walk.stride, run.stride);
  return {
    speed,
    stride: Math.max(0.25, full * Math.max(0.3, Math.min(1, speed / Math.max(0.1, top)))),
    duty: mix(walk.duty, run.duty),
    lift: mix(walk.lift, run.lift),
    bob: mix(walk.bob, run.bob),
    kick: mix(walk.kick, run.kick),
    reach: mix(walk.reach, run.reach),
    crouch: mix(walk.crouch, run.crouch),
    footLoop: mix(walk.footLoop, run.footLoop),
    hipLead: mix(walk.hipLead, run.hipLead),
    lean: mix(walk.lean, run.lean),
    armSwing: mix(walk.armSwing, run.armSwing),
    armLoop: mix(walk.armLoop, run.armLoop),
    quick,
  };
}

/** Back and forth along a line on the x axis at the shuttle's top speed:
 *  speeds up, brakes, and at each end turns round, with a pivot turn (pivot.ts)
 *  when going faster than Pivot above, or else stopping and stepping round. */
export class ShuttleStation extends Station {
  readonly walker: Walker;
  /** The body's place on the line, and which way it is going (+1 or -1). */
  x: number;
  dir = 1;
  /** How far off the line the body is (z, metres): after a turn it comes
   *  out beside the line and drifts back onto it. */
  z = 0;
  /** Speed along the line, m/s. */
  speed = 0;
  state: 'go' | 'pivot' | 'stop' = 'go';
  /** Whether it is braking for the end. */
  braking = false;
  readonly pivotTurn = new PivotTurn();
  private readonly stopTurn = new StopTurn();
  /** The hips as last placed while running. */
  private readonly lastPelvis = new THREE.Vector3(0, BODY.stand, 0);
  /** The extra forward lean now (radians, negative leaning back), easing. */
  private extraLean = 0;
  /** Built for this line length. */
  private builtLength = 0;
  private marks = new THREE.Group();

  constructor(origin: THREE.Vector3) {
    super('Shuttle run', origin);
    this.x = -3.5;
    this.walker = new Walker(new THREE.Vector3(this.x, 0, 0), new THREE.Vector3(1, 0, 0));
    this.group.add(this.marks);
  }

  /** A line along the run with a bar across each end. */
  private drawLine(length: number): void {
    for (const child of [...this.marks.children]) {
      this.marks.remove(child);
      (child as THREE.Line).geometry.dispose();
    }
    const material = new THREE.LineBasicMaterial({ color: 0x4a4e57 });
    const half = length / 2;
    const line = (points: [number, number][]): THREE.Line => new THREE.Line(new THREE.BufferGeometry().setFromPoints(points.map(([x, z]) => new THREE.Vector3(x, 0.005, z))), material);
    this.marks.add(line([[-half, 0], [half, 0]]), line([[-half, -0.5], [-half, 0.5]]), line([[half, -0.5], [half, 0.5]]));
  }

  protected override plannedLandings(): THREE.Vector3[] {
    if (this.state !== 'go') return [];
    return this.walker.feet.map((foot) => (foot.swinging ? foot.target.clone() : null)).filter((p): p is THREE.Vector3 => p !== null);
  }

  protected override floorAt(): number {
    return 0;
  }

  protected targets(dt: number, lab: LabTune): PoseTargets {
    const tune = lab.shuttle;
    const half = tune.length / 2;
    if (tune.length !== this.builtLength) {
      this.builtLength = tune.length;
      this.drawLine(tune.length);
      if (Math.abs(this.x) > half) {
        this.x = Math.sign(this.x) * half;
        this.teleported = true;
      }
    }
    if (this.state === 'pivot') {
      const pose = this.pivotTurn.update(dt, this.walker, gaitAt(lab.walk, lab.run, tune.top, tune.top), tune);
      this.root.set(pose.pelvis.x, 0, pose.pelvis.z);
      if (this.pivotTurn.done) {
        this.pivotTurn.finish(this.walker);
        this.launch(pose.pelvis, PUSH_SPEED);
        // the run off eases out of the pivot's lean and low hips
        this.easeInto(tune.ease);
        return this.targets(0, lab);
      }
      return pose;
    }
    if (this.state === 'stop') {
      const pose = this.stopTurn.update(dt, this.walker, lab.walk);
      this.root.set(pose.pelvis.x, 0, pose.pelvis.z);
      if (this.stopTurn.done) {
        this.stopTurn.finish(this.walker);
        this.launch(pose.pelvis, 0);
        this.easeInto(EASE_IN);
        return this.targets(0, lab);
      }
      return pose;
    }
    return this.go(dt, lab, half);
  }

  /** Off back along the line from where the turn left the hips. */
  private launch(pelvis: THREE.Vector3, speed: number): void {
    this.state = 'go';
    this.dir = -this.dir;
    this.x = pelvis.x;
    this.z = pelvis.z;
    this.speed = speed;
    this.extraLean = 0;
  }

  /** Whether turns at this top speed are pivots (else stop turns). */
  private pivots(tune: LabTune): boolean {
    return tune.shuttle.top > tune.shuttle.pivotAbove;
  }

  /** Speeding up, running and braking along the line. */
  private go(dt: number, lab: LabTune, half: number): PoseTargets {
    const tune = lab.shuttle;
    const top = tune.top;
    const pivots = this.pivots(lab);
    // the distances are from a stand to Run's speed and back, so a slower
    // top speed is reached and lost sooner, at the same rates
    const reference = Math.max(top, lab.run.speed);
    const accel = (reference * reference) / (2 * Math.max(0.2, tune.accel));
    const decel = (reference * reference) / (2 * Math.max(0.2, tune.brake));
    const left = (this.dir * half - this.x) * this.dir;
    // a pivot starts as the runner decides to stop, at Catch from (or its
    // speed, if slower), far enough out that the catch ends at the line;
    // braking before that brings it down to that speed. A walker brakes to a
    // stop at the line.
    const catchAt = pivots ? Math.min(tune.catchFrom, this.speed) : 0;
    const catchRun = pivots ? catchOf(catchAt, tune.pivot).distance : 0;
    if (!this.braking && left <= (this.speed * this.speed - catchAt * catchAt) / (2 * decel) + catchRun + 0.01) this.braking = true;
    if (this.braking && (pivots ? this.speed <= tune.catchFrom || left <= catchRun : this.speed <= 0 || left <= 0)) {
      this.braking = false;
      this.x = Math.max(-half, Math.min(half, this.x));
      const inDir = new THREE.Vector3(this.dir, 0, 0);
      if (pivots) {
        this.state = 'pivot';
        this.pivotTurn.start(this.walker, this.lastPelvis, this.speed, inDir, null, tune, -this.extraLean, gaitAt(lab.walk, lab.run, tune.top, tune.top).crouch);
        this.easeInto(EASE_IN);
        this.speed = 0;
        return this.targets(0, lab);
      }
      this.state = 'stop';
      this.speed = 0;
      this.stopTurn.start(this.walker, this.lastPelvis, inDir, 1);
      this.easeInto(EASE_IN);
      return this.targets(0, lab);
    }
    this.speed = this.braking ? Math.max(0, this.speed - decel * dt) : Math.min(top, this.speed + accel * dt);
    this.x += this.dir * this.speed * dt;
    const brakeShare = this.braking ? 1 - this.speed / Math.max(0.1, top) : 0;
    const pushShare = this.braking ? 0 : 1 - this.speed / Math.max(0.1, top);
    const gait = gaitAt(lab.walk, lab.run, this.speed, top);
    gait.crouch += tune.squat * brakeShare * gait.quick;
    this.z *= Math.exp(-dt / BACK_ON_LINE);
    const heading = new THREE.Vector3(this.dir, 0, 0);
    const body = new THREE.Vector3(this.x, 0, this.z);
    this.root.set(this.x, 0, this.z);
    const pelvis = this.walker.update(dt, body, heading, gait, FLAT, gait.hipLead * gait.quick);
    this.lastPelvis.copy(pelvis);
    // a little back to brake, forward to push off
    const target = tune.lean * gait.quick * (-BRAKE_LEAN * brakeShare + PUSH_LEAN * pushShare);
    this.extraLean += (target - this.extraLean) * (1 - Math.exp(-dt / LEAN_EASE));
    const right = new THREE.Vector3().crossVectors(heading, UP).normalize();
    const [chest, head] = torso(pelvis, heading, right, gait.lean * (0.04 + 0.035 * this.speed) + this.extraLean, 0);
    const [handL, handR] = swingingHands(chest, right, heading, this.walker.phase, gait.duty, gait, gait.quick);
    return {
      pelvis,
      chest,
      head,
      facing: heading,
      footL: this.walker.feet[0].at.clone(),
      footR: this.walker.feet[1].at.clone(),
      footPitchL: this.walker.feet[0].pitch,
      footPitchR: this.walker.feet[1].pitch,
      handL,
      handR,
    };
  }
}
