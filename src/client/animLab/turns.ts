// The lab's turning stations. Corners: a runner goes round a triangle with
// three different corner angles, each corner rounded the way the game rounds
// the corners of a route (TURNS, src/sim/movement.ts), with the foot on the
// outside of each turn set down wider to push off into it. Shuttle run: a
// runner goes back and forth along a line, braking, pivoting round on a
// planted foot and pushing off back the other way.

import * as THREE from 'three';
import { BODY, type PoseTargets } from './figure.ts';
import { type GaitTune, type Ground, Walker } from './gait.ts';
import { type LabTune, LoopStation, type LoopPath, type PathPoint, Station, swingingHands, torso } from './stations.ts';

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
      let reach = rounding.reach * (cos < 0 ? 1 + rounding.shrink * cos : 1);
      reach = Math.max(0, Math.min(reach, inLength / 2, outLength / 2));
      const radius = reach / Math.tan(turn / 2);
      this.corners.push({ turn, reach, radius });
      const enter = v.clone().addScaledVector(inDir, -reach);
      const leave = v.clone().addScaledVector(outDir, reach);
      // the centre is square to the way in, on the side the path turns to
      const side = Math.sign(inDir.x * outDir.z - inDir.z * outDir.x) || 1;
      const centre = enter.clone().add(new THREE.Vector3(-inDir.z, 0, inDir.x).multiplyScalar(side * radius));
      const from = Math.atan2(enter.z - centre.z, enter.x - centre.x);
      return { enter, leave, centre, radius, from, sweep: side * turn };
    });
    let total = 0;
    for (let i = 0; i < 3; i++) {
      const arc = arcs[i];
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

/** The rounding for these settings at this speed (m/s). */
export function roundingFor(tune: LabTune, speed: number): Rounding {
  return { reach: Math.min(tune.corners.max, speed * tune.corners.lookAhead), shrink: tune.corners.shrink };
}

/** Runs round the triangle at the Run settings. */
export class CornerStation extends LoopStation {
  /** The settings the path was last built for, to rebuild it when they change. */
  private built = '';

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

  protected override targets(dt: number, tune: LabTune): PoseTargets {
    const rounding = roundingFor(tune, tune.run.speed);
    const key = `${rounding.reach.toFixed(3)}|${rounding.shrink}`;
    if (key !== this.built) {
      this.built = key;
      this.setPath(new CornerPath(rounding));
    }
    return super.targets(dt, tune);
  }
}

const FLAT: Ground = { height: () => 0 };
/** Below this speed (m/s) a braking runner is stopped and pivots. */
const STOP_SPEED = 0.3;
/** Speed (m/s) the push-off starts from. */
const PUSH_SPEED = 0.4;
/** Seconds for the extra lean back and forward to mostly settle. */
const LEAN_EASE = 0.12;
/** Share of the pivot over which the feet settle from where they were to
 *  their planted spots. */
const SETTLE = 0.25;
/** How far (metres) the free foot ends behind the planted one for the way
 *  back, so it steps off first. */
const FREE_BEHIND = 0.2;

/** 0 below 0, 1 above 1, eased between. */
function smooth(x: number): number {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
}

/** Back and forth along a line on the x axis at the Run settings: speeds up
 *  to full, brakes to a stop at the end, pivots round on the foot nearer the
 *  end (the other foot stepping round it), and pushes off back the other way
 *  with that foot first. */
export class ShuttleStation extends Station {
  readonly walker: Walker;
  /** The body's place on the line, and which way it is going (+1 or -1). */
  x: number;
  dir = 1;
  /** Speed along the line, m/s. */
  speed = 0;
  state: 'go' | 'pivot' = 'go';
  /** Whether it is braking for the end. */
  braking = false;
  /** Seconds into the pivot. */
  private pivotTime = 0;
  /** The foot planted for the pivot (0 left, 1 right). */
  private plantFoot = 0;
  /** The feet as the pivot started, and where each settles. */
  private readonly feetFrom = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly feetTo = [new THREE.Vector3(), new THREE.Vector3()];
  /** Which way the body turns in the pivot: +1 or -1 about up. */
  private spin = 1;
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
    if (this.state === 'pivot') return [];
    return this.walker.feet.map((foot) => (foot.swinging ? foot.target.clone() : null)).filter((p): p is THREE.Vector3 => p !== null);
  }

  protected override floorAt(): number {
    return 0;
  }

  protected targets(dt: number, lab: LabTune): PoseTargets {
    const tune = lab.shuttle;
    const run = lab.run;
    const half = tune.length / 2;
    if (tune.length !== this.builtLength) {
      this.builtLength = tune.length;
      this.drawLine(tune.length);
      if (Math.abs(this.x) > half) {
        this.x = Math.sign(this.x) * half;
        this.teleported = true;
      }
    }
    return this.state === 'pivot' ? this.pivot(dt, lab) : this.go(dt, lab, half, run.speed);
  }

  /** Speeding up, running and braking along the line. */
  private go(dt: number, lab: LabTune, half: number, top: number): PoseTargets {
    const tune = lab.shuttle;
    const run = lab.run;
    const walk = lab.walk;
    const accel = (top * top) / (2 * Math.max(0.2, tune.accel));
    const decel = (top * top) / (2 * Math.max(0.2, tune.brake));
    const left = (this.dir * half - this.x) * this.dir;
    // brake once the distance left is what it takes to stop from this speed
    if (!this.braking && left <= (this.speed * this.speed) / (2 * decel) + 0.01) this.braking = true;
    this.speed = this.braking ? Math.max(0, this.speed - decel * dt) : Math.min(top, this.speed + accel * dt);
    this.x += this.dir * this.speed * dt;
    if (this.braking && (this.speed < STOP_SPEED || (this.dir * half - this.x) * this.dir <= 0)) {
      this.x = Math.max(-half, Math.min(half, this.x));
      this.startPivot();
      return this.pivot(0, lab);
    }
    // slow steps blend from the run into a walk's time on the ground, so a
    // runner nearly stopped isn't hopping; strides shorten with speed
    const quick = smooth((this.speed - 1) / Math.max(0.1, top - 1));
    const brakeShare = this.braking ? 1 - this.speed / Math.max(0.1, top) : 0;
    const pushShare = this.braking ? 0 : 1 - this.speed / Math.max(0.1, top);
    const gait: GaitTune = {
      ...run,
      speed: this.speed,
      stride: Math.max(0.25, run.stride * Math.max(0.3, this.speed / Math.max(0.1, top))),
      duty: walk.duty + (run.duty - walk.duty) * quick,
      lift: run.lift * (0.5 + 0.5 * quick),
      kick: run.kick * (0.3 + 0.7 * quick),
      crouch: run.crouch + tune.squat * brakeShare,
    };
    const heading = new THREE.Vector3(this.dir, 0, 0);
    const body = new THREE.Vector3(this.x, 0, 0);
    this.root.set(this.x, 0, 0);
    const pelvis = this.walker.update(dt, body, heading, gait, FLAT, run.hipLead * quick);
    // lean back to brake, forward to push off
    const target = tune.lean * (-0.35 * brakeShare + 0.3 * pushShare);
    this.extraLean += (target - this.extraLean) * (1 - Math.exp(-dt / LEAN_EASE));
    const right = new THREE.Vector3().crossVectors(heading, UP).normalize();
    const [chest, head] = torso(pelvis, heading, right, run.lean * (0.04 + 0.035 * this.speed) + this.extraLean, 0);
    const [handL, handR] = swingingHands(chest, right, heading, this.walker.phase, gait.duty, run, quick);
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

  /** Stopped at the end: plant the foot nearer the end, and turn round over it. */
  private startPivot(): void {
    this.state = 'pivot';
    this.pivotTime = 0;
    this.speed = 0;
    this.braking = false;
    const feet = this.walker.feet;
    const back = new THREE.Vector3(this.dir, 0, 0);
    const right = new THREE.Vector3(0, 0, this.dir);
    // the foot further along the way it was going is the one it stops on
    this.plantFoot = feet[1].at.x * this.dir > feet[0].at.x * this.dir ? 1 : 0;
    const free = 1 - this.plantFoot;
    for (let i = 0; i < 2; i++) this.feetFrom[i].copy(feet[i].at);
    const plant = this.feetTo[this.plantFoot].copy(feet[this.plantFoot].swinging ? feet[this.plantFoot].target : feet[this.plantFoot].planted).setY(0);
    // the body turns toward the free foot's side, so the free foot comes
    // round in front and ends a hip's width beside the planted one, a little
    // behind it for the new way, ready to step first
    const freeOnRight = feet[free].at.clone().sub(plant).dot(right) > 0;
    this.spin = freeOnRight ? -1 : 1;
    this.feetTo[free]
      .copy(plant)
      .addScaledVector(right, (freeOnRight ? -1 : 1) * 2 * BODY.hipHalf)
      .addScaledVector(back, FREE_BEHIND);
  }

  /** The pivot: the planted foot stays, the body turns half round over it
   *  and dips, the other foot swings round it to the far side. */
  private pivot(dt: number, lab: LabTune): PoseTargets {
    const tune = lab.shuttle;
    const run = lab.run;
    this.pivotTime += dt;
    const u = Math.min(1, this.pivotTime / Math.max(0.05, tune.pivot));
    const turned = smooth(u);
    const heading = new THREE.Vector3(this.dir, 0, 0).applyAxisAngle(UP, this.spin * Math.PI * turned);
    const right = new THREE.Vector3().crossVectors(heading, UP).normalize();
    const freeIndex = 1 - this.plantFoot;
    // the planted foot settles flat where it came down
    const plant = this.feetFrom[this.plantFoot].clone().lerp(this.feetTo[this.plantFoot], smooth(u / SETTLE));
    plant.y = this.feetFrom[this.plantFoot].y * (1 - smooth(u / SETTLE));
    // the free foot goes round the planted one, its distance from it
    // easing from where it was to where it ends
    const from = this.feetFrom[freeIndex].clone().setY(0).sub(this.feetTo[this.plantFoot]);
    const to = this.feetTo[freeIndex].clone().sub(this.feetTo[this.plantFoot]);
    let sweep = Math.atan2(from.x * to.z - from.z * to.x, from.dot(to));
    // atan2 above measures from x toward z, the other way to a turn about up
    sweep = -sweep;
    if (Math.sign(sweep) !== this.spin) sweep += this.spin * 2 * Math.PI;
    const reach = from.length() + (to.length() - from.length()) * turned;
    const free = from.applyAxisAngle(UP, sweep * turned).setLength(Math.max(0.01, reach)).add(this.feetTo[this.plantFoot]);
    free.y = 0.1 * Math.sin(Math.PI * u);
    // the hips sit between the feet, low, coming up a little for the push
    const middle = plant.clone().lerp(free, 0.5).setY(0);
    const pelvis = middle.clone();
    pelvis.y = BODY.stand - run.crouch - tune.squat * (1 - 0.4 * u);
    this.root.copy(middle);
    // from leaning back to leaning into the new way as it comes round
    const target = tune.lean * (-0.35 * (1 - u) + 0.3 * u);
    this.extraLean += (target - this.extraLean) * (1 - Math.exp(-Math.max(dt, 1e-3) / LEAN_EASE));
    const [chest, head] = torso(pelvis, heading, right, run.lean * 0.04 + this.extraLean, 0);
    // hands up and in front, ready to drive
    const hand = (side: number): THREE.Vector3 => chest.clone().addScaledVector(heading, 0.18).addScaledVector(right, side * (BODY.shoulderHalf + 0.02)).addScaledVector(UP, -0.36);
    const feet = this.walker.feet;
    feet[this.plantFoot].at.copy(plant);
    feet[freeIndex].at.copy(free);
    for (const foot of feet) foot.pitch = 0;
    const pose: PoseTargets = {
      pelvis,
      chest,
      head,
      facing: heading,
      footL: feet[0].at.clone(),
      footR: feet[1].at.clone(),
      footPitchL: 0,
      footPitchR: 0,
      handL: hand(-1),
      handR: hand(1),
    };
    // pivot done: go back the way it came, the free foot stepping first
    if (u >= 1) this.finishPivot();
    return pose;
  }

  private finishPivot(): void {
    this.state = 'go';
    this.dir = -this.dir;
    const feet = this.walker.feet;
    // the body's place on the line: between the feet, as it comes out
    this.x = (feet[0].at.x + feet[1].at.x) / 2;
    this.speed = PUSH_SPEED;
    for (const foot of feet) {
      foot.at.setY(0);
      foot.planted.copy(foot.at);
      foot.target.copy(foot.at);
      foot.swinging = false;
      foot.pitch = 0;
    }
    // the free foot, now behind, swings first: its share of the cycle starts
    // now (foot i swings while (phase + i/2) mod 1 is under 1 - duty)
    this.walker.phase = Math.ceil(this.walker.phase) + (this.plantFoot === 0 ? 0.5 : 0) + 1e-4;
  }
}
