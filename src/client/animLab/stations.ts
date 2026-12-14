// The lab's stations: one figure each, walking a loop, running a loop,
// walking over a flight of stairs, climbing a ladder, and firing then
// reloading. Each station decides where the parts of its figure should be
// this frame; springs then smooth those targets and IK solves the limbs.

import * as THREE from 'three';
import { BODY, Figure, type PoseTargets } from './figure.ts';
import { type GaitTune, type Ground, Walker } from './gait.ts';
import { SpringPoint, type SpringTune } from './springs.ts';

/** Everything the lab's sliders control. */
export interface LabTune {
  /** Springs on the pelvis, chest and head. */
  body: SpringTune;
  /** Springs on the hands. */
  hands: SpringTune;
  /** Forward and sideways lean of the torso, 1 = as designed. */
  lean: number;
  /** Arm swing while walking and running, 1 = as designed. */
  armSwing: number;
  /** Pelvis rise and fall per step, 1 = as designed. */
  bob: number;
  /** Foot lift per step, 1 = as designed. */
  lift: number;
  /** Stride length, 1 = as designed. */
  stride: number;
  /** Time scale for every station: 0.25 is slow motion. */
  timeScale: number;
  /** Furthest a knee may fold, degrees. */
  kneeLimit: number;
  /** Furthest an elbow may fold, degrees. */
  elbowLimit: number;
  /** Strength of each shot's kick on the hands and chest, 1 = as designed. */
  recoil: number;
  showJoints: boolean;
}

export const LAB_DEFAULTS: LabTune = {
  body: { f: 3, z: 0.7, r: 0.5 },
  hands: { f: 5, z: 0.6, r: 1 },
  lean: 1,
  armSwing: 1,
  bob: 1,
  lift: 1,
  stride: 1,
  timeScale: 1,
  kneeLimit: 150,
  elbowLimit: 155,
  recoil: 1,
  showJoints: true,
};

const UP = new THREE.Vector3(0, 1, 0);

/** Station base: a figure, the springs that smooth it and the props around it. */
export abstract class Station {
  readonly group = new THREE.Group();
  readonly figure = new Figure();
  private readonly springs = {
    pelvis: new SpringPoint(),
    chest: new SpringPoint(),
    head: new SpringPoint(),
    handL: new SpringPoint(),
    handR: new SpringPoint(),
  };
  /** Set by a station that jumped its figure, so springs don't fly across. */
  protected teleported = true;

  readonly label: string;
  readonly origin: THREE.Vector3;

  constructor(label: string, origin: THREE.Vector3) {
    this.label = label;
    this.origin = origin;
    this.group.position.copy(origin);
    this.group.add(this.figure.group);
  }

  /** Where the parts should be this frame, in the station's own space. */
  protected abstract targets(dt: number, tune: LabTune): PoseTargets;

  /** Push the hands and chest, as a shot's recoil does (velocities in m/s). */
  protected kick(hands: THREE.Vector3, chest: THREE.Vector3): void {
    this.springs.handL.kick(hands);
    this.springs.handR.kick(hands);
    this.springs.chest.kick(chest);
  }

  update(dt: number, tune: LabTune): void {
    const raw = this.targets(dt, tune);
    const s = this.springs;
    if (this.teleported) {
      s.pelvis.reset(raw.pelvis);
      s.chest.reset(raw.chest);
      s.head.reset(raw.head);
      s.handL.reset(raw.handL);
      s.handR.reset(raw.handR);
      this.teleported = false;
    }
    // the chest and head keep their offsets from the pelvis while springing,
    // so a lagging pelvis doesn't stretch the spine
    const pelvis = s.pelvis.update(raw.pelvis, dt, tune.body).clone();
    const chestOffset = s.chest.update(raw.chest.clone().sub(raw.pelvis), dt, tune.body).clone().setLength(BODY.spine);
    const chest = pelvis.clone().add(chestOffset);
    const headOffset = s.head.update(raw.head.clone().sub(raw.chest), dt, tune.body).clone().setLength(BODY.neck);
    this.figure.showJoints(tune.showJoints);
    this.figure.pose(
      {
        ...raw,
        pelvis,
        chest,
        head: chest.clone().add(headOffset),
        handL: s.handL.update(raw.handL, dt, tune.hands).clone(),
        handR: s.handR.update(raw.handR, dt, tune.hands).clone(),
      },
      tune.kneeLimit,
      tune.elbowLimit,
    );
  }
}

/** A torso leaning `forward` and `side` radians from upright: chest and head. */
function torso(pelvis: THREE.Vector3, facing: THREE.Vector3, sideDir: THREE.Vector3, forward: number, side: number): [THREE.Vector3, THREE.Vector3] {
  const up = UP.clone().addScaledVector(facing, Math.tan(forward)).addScaledVector(sideDir, Math.tan(side)).normalize();
  const chest = pelvis.clone().addScaledVector(up, BODY.spine);
  const head = chest.clone().addScaledVector(UP.clone().lerp(up, 0.5).normalize(), BODY.neck);
  return [chest, head];
}

/** A loop of two straights joined by half circles, walked at constant speed. */
class Track {
  readonly straight: number;
  readonly radius: number;
  constructor(straight: number, radius: number) {
    this.straight = straight;
    this.radius = radius;
  }

  get length(): number {
    return 2 * this.straight + 2 * Math.PI * this.radius;
  }

  /** Position and heading `s` metres round the loop. The first straight runs
   *  along +x at z = -radius, centred on x = 0. */
  at(s: number): { pos: THREE.Vector3; heading: THREE.Vector3; turn: number } {
    const L = this.length;
    let d = ((s % L) + L) % L;
    const half = this.straight / 2;
    const arc = Math.PI * this.radius;
    if (d < this.straight) return { pos: new THREE.Vector3(-half + d, 0, -this.radius), heading: new THREE.Vector3(1, 0, 0), turn: 0 };
    d -= this.straight;
    if (d < arc) {
      const a = -Math.PI / 2 + d / this.radius;
      return {
        pos: new THREE.Vector3(half + Math.cos(a) * this.radius, 0, Math.sin(a) * this.radius),
        heading: new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)),
        turn: 1 / this.radius,
      };
    }
    d -= arc;
    if (d < this.straight) return { pos: new THREE.Vector3(half - d, 0, this.radius), heading: new THREE.Vector3(-1, 0, 0), turn: 0 };
    d -= this.straight;
    const a = Math.PI / 2 + d / this.radius;
    return {
      pos: new THREE.Vector3(-half + Math.cos(a) * this.radius, 0, Math.sin(a) * this.radius),
      heading: new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)),
      turn: 1 / this.radius,
    };
  }
}

const FLAT: Ground = { height: () => 0 };

/** Walks or runs a loop. Also the base for the stairs station. */
export class LoopStation extends Station {
  protected distance = 0;
  protected readonly walker: Walker;

  protected readonly track: Track;
  protected readonly gait: GaitTune;
  protected readonly running: boolean;
  protected readonly ground: Ground;

  constructor(label: string, origin: THREE.Vector3, track: Track, gait: GaitTune, running: boolean, ground: Ground = FLAT) {
    super(label, origin);
    this.track = track;
    this.gait = gait;
    this.running = running;
    this.ground = ground;
    const start = track.at(0);
    this.walker = new Walker(start.pos, start.heading);
    this.group.add(trackLine(track));
  }

  /** How much to scale speed and stride at this point of the loop; 1 = as designed. */
  protected pace(_distance: number): { speed: number; stride: number } {
    return { speed: 1, stride: 1 };
  }

  protected targets(dt: number, tune: LabTune): PoseTargets {
    const pace = this.pace(this.distance);
    const gait: GaitTune = {
      speed: this.gait.speed * pace.speed,
      stride: this.gait.stride * pace.stride * tune.stride,
      duty: this.gait.duty,
      lift: this.gait.lift * tune.lift,
      bob: this.gait.bob * tune.bob,
    };
    this.distance += gait.speed * dt;
    const { pos, heading, turn } = this.track.at(this.distance);
    pos.y = this.ground.height(pos.x, pos.z);
    const pelvis = this.walker.update(dt, pos, heading, gait, this.ground);
    const right = new THREE.Vector3().crossVectors(heading, UP).normalize();
    // lean forward into speed and inward on the bends (left turns: centre on the left)
    const forward = tune.lean * (0.04 + 0.025 * gait.speed);
    const side = -tune.lean * Math.atan((gait.speed * gait.speed * turn) / 9.8) * 0.6;
    const [chest, head] = torso(pelvis, heading, right, forward, side);
    // each arm swings against its leg: the left hand is furthest back as the left foot lands
    const swingPhase = Math.cos(2 * Math.PI * (this.walker.phase - (1 - gait.duty)));
    const swing = tune.armSwing * (this.running ? 0.28 : 0.2) * swingPhase;
    const hand = (side: number, along: number): THREE.Vector3 => {
      const shoulder = chest.clone().addScaledVector(right, side * BODY.shoulderHalf);
      if (this.running) {
        // elbows bent near square: hands about waist high, close to the body
        return shoulder.addScaledVector(UP, -0.42).addScaledVector(heading, 0.12 + along).addScaledVector(right, -side * 0.05);
      }
      return shoulder.addScaledVector(UP, -0.55).addScaledVector(heading, along).addScaledVector(right, side * 0.04);
    };
    return {
      pelvis,
      chest,
      head,
      facing: heading,
      footL: this.walker.feet[0].at.clone(),
      footR: this.walker.feet[1].at.clone(),
      handL: hand(-1, -swing),
      handR: hand(1, swing),
    };
  }
}

/** A thin line on the floor along a track. */
function trackLine(track: Track): THREE.Line {
  const points: THREE.Vector3[] = [];
  for (let s = 0; s <= track.length; s += 0.2) points.push(track.at(s).pos.setY(0.005));
  return new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: 0x4a4e57 }));
}

/** A flight of stairs up, a landing and a flight down, across the first
 *  straight of a track: rise 0.17 m, tread 0.3 m, four steps each way. */
class Stairs implements Ground {
  readonly rise = 0.17;
  readonly tread = 0.3;
  readonly steps = 4;
  readonly x0: number;
  readonly x1: number;
  readonly z: number;
  readonly halfWidth: number;
  constructor(x0: number, x1: number, z: number, halfWidth: number) {
    this.x0 = x0;
    this.x1 = x1;
    this.z = z;
    this.halfWidth = halfWidth;
  }

  /** Which tread (1..steps), the landing (steps + 1) or the floor (0) is under x. */
  private level(x: number): number {
    if (x < this.x0 || x >= this.x1) return 0;
    const up = Math.floor((x - this.x0) / this.tread) + 1;
    const down = Math.floor((this.x1 - x) / this.tread) + 1;
    return Math.min(up, down, this.steps + 1);
  }

  height(x: number, z: number): number {
    if (Math.abs(z - this.z) > this.halfWidth) return 0;
    return this.level(x) * this.rise;
  }

  snap(foot: THREE.Vector3): void {
    if (Math.abs(foot.z - this.z) > this.halfWidth) return;
    const lvl = this.level(foot.x);
    if (lvl < 1 || lvl > this.steps) return;
    // the middle of the tread it would land on, so no foot hangs off an edge
    const fromStart = foot.x - this.x0;
    const centre = fromStart < (this.x1 - this.x0) / 2 ? this.x0 + (lvl - 0.5) * this.tread : this.x1 - (lvl - 0.5) * this.tread;
    foot.x = centre;
    foot.y = this.height(foot.x, foot.z);
  }

  /** Boxes for the treads and landing. */
  mesh(): THREE.Group {
    const group = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({ color: 0x5a5e66, roughness: 0.9 });
    for (let lvl = 1; lvl <= this.steps + 1; lvl++) {
      const inset = (lvl - 1) * this.tread;
      const width = this.x1 - this.x0 - 2 * inset;
      const box = new THREE.Mesh(new THREE.BoxGeometry(width, this.rise, this.halfWidth * 2), material);
      box.position.set((this.x0 + this.x1) / 2, (lvl - 0.5) * this.rise, this.z);
      box.receiveShadow = true;
      group.add(box);
    }
    return group;
  }
}

export class StairsStation extends LoopStation {
  private readonly stairs: Stairs;

  constructor(origin: THREE.Vector3) {
    const track = new Track(7, 1.6);
    const stairs = new Stairs(-2.4, 2.4, -1.6, 0.6);
    super('Stairs', origin, track, { speed: 1.3, stride: 0.7, duty: 0.62, lift: 0.1, bob: 0.025 }, false, stairs);
    this.stairs = stairs;
    this.group.add(stairs.mesh());
  }

  /** On the stairs people take one tread per step and slow down: shorten the
   *  stride to the tread and the speed with it, easing in over the last
   *  metre before the first step and out after the last. */
  protected override pace(distance: number): { speed: number; stride: number } {
    const { pos } = this.track.at(distance);
    const st = this.stairs;
    if (Math.abs(pos.z - st.z) > st.halfWidth) return { speed: 1, stride: 1 };
    const outside = Math.max(st.x0 - pos.x, pos.x - st.x1, 0);
    const k = Math.min(1, outside / 1);
    const onStairs = 1 - k * k * (3 - 2 * k);
    const stride = 1 + onStairs * (st.tread / this.gait.stride - 1);
    return { speed: 1 + onStairs * (0.5 - 1), stride };
  }
}

/** A ladder 3 m tall: climbs up, pauses, climbs down. Opposite hand and foot
 *  move together, two rungs at a time. */
export class LadderStation extends Station {
  private readonly rungGap = 0.3;
  private readonly topRung = 10;
  /** Climbing moves done, counting fractions (each move lifts one hand and the opposite foot). */
  private moves = 0;
  private dir = 1;
  private wait = 1;
  private readonly facing = new THREE.Vector3(0, 0, -1);

  constructor(origin: THREE.Vector3) {
    super('Ladder', origin);
    const metal = new THREE.MeshStandardMaterial({ color: 0x7a7f88, roughness: 0.6 });
    for (const x of [-0.22, 0.22]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 3.4, 0.04), metal);
      rail.position.set(x, 1.7, 0);
      this.group.add(rail);
    }
    for (let i = 1; i <= this.topRung; i++) {
      const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.44, 6), metal);
      rung.rotation.z = Math.PI / 2;
      rung.position.set(0, i * this.rungGap, 0);
      this.group.add(rung);
    }
    const wall = new THREE.Mesh(new THREE.BoxGeometry(2, 3.4, 0.2), new THREE.MeshStandardMaterial({ color: 0x45484f, roughness: 0.95 }));
    wall.position.set(0, 1.7, -0.25);
    this.group.add(wall);
  }

  protected targets(dt: number, tune: LabTune): PoseTargets {
    const lastMove = 4; // hands reach the top rung after four moves
    if (this.wait > 0) this.wait -= dt;
    else {
      this.moves += this.dir * dt * 1.1;
      if (this.moves >= lastMove || this.moves <= 0) {
        this.moves = Math.min(lastMove, Math.max(0, this.moves));
        this.dir = -this.dir;
        this.wait = 1.2;
      }
    }
    const u = this.moves;
    const k = Math.min(lastMove - 1, Math.floor(u));
    const t = u - k;
    const ease = t * t * (3 - 2 * t);
    // rung held by a limb that starts on `start` and moves on moves of parity `parity`
    const rung = (start: number, parity: number): { y: number; out: number } => {
      let movesBefore = 0;
      for (let i = 0; i < k; i++) if (i % 2 === parity) movesBefore++;
      const from = start + 2 * movesBefore;
      if (k % 2 === parity) return { y: (from + 2 * ease) * this.rungGap, out: Math.sin(Math.PI * t) * 0.12 };
      return { y: from * this.rungGap, out: 0 };
    };
    // pair 0: right hand and left foot; pair 1: left hand and right foot
    const hR = rung(5, 0);
    const fL = rung(1, 0);
    const hL = rung(6, 1);
    const fR = rung(0, 1);
    const pelvis = new THREE.Vector3(0, 0.15 + 0.3 * u + 0.82, 0.42);
    const right = new THREE.Vector3().crossVectors(this.facing, UP).normalize();
    const [chest, head] = torso(pelvis, this.facing, right, 0.08 * tune.lean, 0);
    const foot = (side: number, at: { y: number; out: number }): THREE.Vector3 => new THREE.Vector3(side * 0.13, at.y, 0.18 + at.out);
    const hand = (side: number, at: { y: number; out: number }): THREE.Vector3 => new THREE.Vector3(side * 0.16, at.y + 0.02, 0.05 + at.out);
    return {
      pelvis,
      chest,
      head,
      facing: this.facing,
      footL: foot(-1, fL),
      footR: foot(1, fR),
      handL: hand(-1, hL),
      handR: hand(1, hR),
      // knees forward and a little out; elbows down and out
      kneePoleL: pelvis.clone().add(new THREE.Vector3(-0.35, -0.3, -1)),
      kneePoleR: pelvis.clone().add(new THREE.Vector3(0.35, -0.3, -1)),
      elbowPoleL: chest.clone().add(new THREE.Vector3(-0.6, -0.6, 0.3)),
      elbowPoleR: chest.clone().add(new THREE.Vector3(0.6, -0.6, 0.3)),
    };
  }
}

/** Stands and fires three shots at a post, then changes the magazine. */
export class ShootStation extends Station {
  private clock = 0;
  private shotsFired = 0;
  private readonly facing = new THREE.Vector3(0, 0, -1);
  private readonly cycle = 6;

  constructor(origin: THREE.Vector3) {
    super('Shoot and reload', origin);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.8, 0.1), new THREE.MeshStandardMaterial({ color: 0x8a4a3a, roughness: 0.9 }));
    post.position.set(0, 0.9, -6);
    this.group.add(post);
  }

  protected targets(dt: number, tune: LabTune): PoseTargets {
    this.clock += dt;
    if (this.clock >= this.cycle) {
      this.clock -= this.cycle;
      this.shotsFired = 0;
    }
    const c = this.clock;
    const right = new THREE.Vector3().crossVectors(this.facing, UP).normalize();
    const pelvis = new THREE.Vector3(0, BODY.stand - 0.06, 0);
    // reloading: gun tipped down and in, torso upright; aiming: leaning into the gun
    const lower = smoothWindow(c, 1.6, 2.0, 4.4, 4.8);
    const [chest, head] = torso(pelvis, this.facing, right, 0.12 * tune.lean, 0);
    const aim = this.facing.clone().add(new THREE.Vector3(0, -0.45 * lower, 0)).normalize();
    // gun hand at the shoulder pocket; support hand on the foregrip
    const grip = chest.clone().addScaledVector(right, 0.12).addScaledVector(this.facing, 0.22).add(new THREE.Vector3(0, -0.12 - 0.12 * lower, 0));
    grip.addScaledVector(right, -0.06 * lower);
    const foregrip = grip.clone().addScaledVector(aim, 0.3);
    const magWell = grip.clone().addScaledVector(aim, 0.12).add(new THREE.Vector3(0, -0.14, 0));
    const pouch = pelvis.clone().addScaledVector(right, -0.16).addScaledVector(this.facing, 0.08).add(new THREE.Vector3(0, -0.02, 0));
    const handle = grip.clone().addScaledVector(aim, 0.05).add(new THREE.Vector3(0, 0.07, 0)).addScaledVector(right, -0.05);
    const pulled = handle.clone().addScaledVector(aim, -0.12);
    // the support hand's path through the reload
    const keys: [number, THREE.Vector3][] = [
      [0, foregrip],
      [1.9, foregrip],
      [2.2, magWell],
      [2.4, magWell],
      [2.9, pouch],
      [3.1, pouch],
      [3.6, magWell],
      [3.75, magWell],
      [4.0, handle],
      [4.15, pulled],
      [4.5, foregrip],
      [this.cycle, foregrip],
    ];
    const handL = keyed(keys, c);
    // three shots, each kicking the hands up and back and rocking the chest
    const shotTimes = [0.6, 0.95, 1.3];
    for (let i = 0; i < shotTimes.length; i++) {
      if (c >= shotTimes[i] && this.shotsFired === i) {
        this.shotsFired++;
        const push = tune.recoil;
        this.kick(new THREE.Vector3(0, 1.6 * push, 0).addScaledVector(this.facing, -1.2 * push), this.facing.clone().multiplyScalar(-0.5 * push));
      }
    }
    return {
      pelvis,
      chest,
      head,
      facing: this.facing,
      // a fighting stance: left foot forward
      footL: new THREE.Vector3(-0.16, 0, -0.2),
      footR: new THREE.Vector3(0.17, 0, 0.18),
      kneePoleL: new THREE.Vector3(-0.3, 0.5, -1.2),
      kneePoleR: new THREE.Vector3(0.4, 0.5, -0.8),
      handL,
      handR: grip,
      elbowPoleR: chest.clone().addScaledVector(right, 0.7).add(new THREE.Vector3(0, -0.6, 0.2)),
      elbowPoleL: chest.clone().addScaledVector(right, -0.4).add(new THREE.Vector3(0, -0.8, 0)),
      aim,
      magIn: c < 2.3 || c >= 3.7,
      magInHand: c >= 3.05 && c < 3.7,
    };
  }
}

/** 0 outside [a, d], 1 inside [b, c], eased ramps between. */
function smoothWindow(x: number, a: number, b: number, c: number, d: number): number {
  const ramp = (t: number): number => {
    const k = Math.min(1, Math.max(0, t));
    return k * k * (3 - 2 * k);
  };
  if (x <= a || x >= d) return 0;
  if (x < b) return ramp((x - a) / (b - a));
  if (x <= c) return 1;
  return 1 - ramp((x - c) / (d - c));
}

/** A point eased between keyed points at time t. */
function keyed(keys: [number, THREE.Vector3][], t: number): THREE.Vector3 {
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const [t0, p0] = keys[i - 1];
      const [t1, p1] = keys[i];
      const k = t1 > t0 ? (t - t0) / (t1 - t0) : 1;
      return p0.clone().lerp(p1, k * k * (3 - 2 * k));
    }
  }
  return keys[keys.length - 1][1].clone();
}

export function makeStations(): Station[] {
  const gap = 9;
  return [
    new LoopStation('Walk', new THREE.Vector3(-2 * gap, 0, 0), new Track(4, 1.6), { speed: 1.4, stride: 0.7, duty: 0.62, lift: 0.08, bob: 0.03 }, false),
    new LoopStation('Run', new THREE.Vector3(-gap, 0, 0), new Track(5, 2.4), { speed: 4.2, stride: 1.25, duty: 0.38, lift: 0.22, bob: 0.05 }, true),
    new StairsStation(new THREE.Vector3(0, 0, 0)),
    new LadderStation(new THREE.Vector3(gap, 0, 0)),
    new ShootStation(new THREE.Vector3(2 * gap, 0, 0)),
  ];
}
