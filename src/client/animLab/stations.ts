// SPDX-License-Identifier: Apache-2.0
// The lab's stations: one figure each, walking a loop, running a loop,
// walking over a flight of stairs, climbing a ladder, and firing then
// reloading (the corner, shuttle and body-shape stations are in turns.ts and
// shape.ts). Each station decides where the parts of its figure should be
// this frame; springs then smooth those targets and IK solves the limbs.

import * as THREE from 'three';
import { BODY, type BodyShape, Figure, keepLegsUnfolded, type PoseTargets, seatedGrip } from './figure.ts';
import { burstOf, gunDefaults, type GunTune, type LabGun, labGun, shotGap } from './labWeapons.ts';
import { type GaitTune, type Ground, Walker } from './gait.ts';
import { Casings } from './casings.ts';
import { ShotFx, type TargetFace } from './shotFx.ts';
import { SpringPoint, type SpringTune } from './springs.ts';
import { Workings } from './workings.ts';
import { GRENADE_DEFAULTS, type GrenadeTune } from './grenadeBounce.ts';
import { TRACER_DEFAULTS, type TracerTune } from '../view/tracerFx.ts';
import type { MotionSample } from '../motionRecorder.ts';
import { stairCap } from '../../sim/movement.ts';
import { AGENT_SPEED, TICK_HZ } from '../../sim/unit.ts';
import { SPEED_RAMP } from '#theme/content/movement.ts';
import { BODY_SHAPE, CORNERS, GAITS, JOINT_LIMITS, LADDER, SHOOT, SHUTTLE, SPRINGS } from '#theme/animation/lab.ts';

/** A walking or running figure's settings: its gait in real units, and the
 *  upper body as multipliers (1 = as designed). */
export interface MoveTune extends GaitTune {
  /** Torso lean forward with speed, and the tilt into bends. */
  lean: number;
  /** How far the arms swing against the legs. */
  armSwing: number;
  /** How far the hands go round a loop instead of straight forward and back. */
  armLoop: number;
}

/** Everything the lab's sliders control: settings every figure shares, then
 *  one group per animation. */
export interface LabTune {
  /** Springs on the pelvis, chest and head. */
  body: SpringTune;
  /** Springs on the hands. */
  hands: SpringTune;
  /** Time scale for every station: 0.25 is slow motion. */
  timeScale: number;
  /** Furthest a knee may fold, degrees. */
  kneeLimit: number;
  /** Furthest an elbow may fold, degrees. */
  elbowLimit: number;
  showJoints: boolean;
  /** Draw how each pose is worked out: paths, springs, joint steering and limits. */
  showWorkings: boolean;
  walk: MoveTune;
  run: MoveTune;
  stairs: MoveTune;
  /** The triangle loop's corners, run at the Run settings. How far ahead the
   *  turn starts and which corners are too sharp to round are the game's own
   *  TURNS (read live, not kept here), so the loop and play round corners
   *  alike. */
  corners: {
    /** How far the foot on the outside of a hard turn is set out wider,
     *  metres: it plants to push off into the turn. */
    plant: number;
    /** Below this speed (m/s) the body doesn't tip into a bend at all, so a
     *  walk round a corner stays upright. */
    leanFrom: number;
    /** At and above this speed (m/s) the tip into a bend is full; between
     *  the two it blends in smoothly. */
    leanFull: number;
  };
  /** The shuttle run: there and back along a line. */
  shuttle: {
    /** Length of the line, metres. */
    length: number;
    /** Top speed along the line, m/s: the gait blends from the Walk
     *  settings at walking speed to the Run settings at running speed. */
    top: number;
    /** Turns are pivots above this speed (m/s), and also sharp corners on
     *  the Corners loop; slower, it stops and steps round. */
    pivotAbove: number;
    /** Speed (m/s) at which the pivot starts: braking down to this, the
     *  body starts to turn and the foot on the ground catches it. */
    catchFrom: number;
    /** Metres to reach full speed from a standstill. */
    accel: number;
    /** Metres to stop from full speed. */
    brake: number;
    /** Seconds to turn round at each end: the catch and the turn. */
    pivot: number;
    /** How far past the catching foot the other foot lands, metres. */
    stepOut: number;
    /** How much further the hips drop braking and pivoting, metres. */
    squat: number;
    /** Lean back to brake and forward to push off (1 = as designed). */
    lean: number;
    /** Seconds the pivot's lean and low stance take to ease away as it
     *  runs off, so nothing snaps back upright. */
    ease: number;
  };
  /** The figures' proportions (lab figures, and combatants in play). */
  shape: BodyShape;
  /** The Grenade station's throw, and how every grenade bounces and rolls,
   *  in the lab and as drawn in play (grenadeBounce.ts). */
  grenade: GrenadeTune;
  ladder: {
    /** Climbing moves per second (each lifts one hand and the opposite foot two rungs). */
    speed: number;
    /** Lean of the torso in toward the ladder, 1 = as designed. */
    lean: number;
  };
  /** How tracers and every shot's faint line look, for every gun, in the lab's
   *  shooter and in play (src/client/view/tracerFx.ts). */
  tracer: TracerTune;
  shoot: {
    /** The gun in the shooter's hands (a game weapon id). */
    gun: string;
    /** Lean of the torso into the gun, 1 = as designed. */
    lean: number;
    /** Each gun's own recoil and spread, by id. Push back and muzzle rise are
     *  separate because a long, heavy gun rises less than a pistol for the
     *  same push. */
    guns: Record<string, GunTune>;
  };
}

/** What the lab's sliders start at: the theme's animation weights (themes/<theme>/animation/
 *  lab.ts), with the drawing switches on. Every lab figure, and the agents, gangs and police in
 *  play, take the theme's BODY_SHAPE thicknesses and head; only the Body shape station takes
 *  the lengths. The crowd keeps SHAPE_DEFAULTS' look. */
export const LAB_DEFAULTS: LabTune = {
  body: { ...SPRINGS.body },
  hands: { ...SPRINGS.hands },
  timeScale: 1,
  kneeLimit: JOINT_LIMITS.knee,
  elbowLimit: JOINT_LIMITS.elbow,
  showJoints: true,
  showWorkings: true,
  walk: { ...GAITS.walk },
  run: { ...GAITS.run },
  stairs: { ...GAITS.stairs },
  corners: { ...CORNERS },
  shuttle: { ...SHUTTLE },
  shape: JSON.parse(JSON.stringify(BODY_SHAPE)) as BodyShape,
  grenade: GRENADE_DEFAULTS,
  ladder: { ...LADDER },
  tracer: TRACER_DEFAULTS,
  shoot: { ...SHOOT, guns: gunDefaults() },
};

/** The settings of the gun the shooter holds. */
export function heldGun(tune: LabTune): GunTune {
  const id = labGun(tune.shoot.gun).id;
  return (tune.shoot.guns[id] ??= { ...labGun(id).defaults });
}

/** A deep copy of the defaults, to edit. */
export function freshTune(): LabTune {
  // plain numbers and flags only, so a JSON round trip copies it fully
  return JSON.parse(JSON.stringify(LAB_DEFAULTS)) as LabTune;
}

const UP = new THREE.Vector3(0, 1, 0);

/** 0 below 0, 1 above 1, eased between. */
function smoothstep(x: number): number {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
}

/** Station base: a figure, the springs that smooth it and the props around it. */
export abstract class Station {
  readonly group = new THREE.Group();
  readonly figure = new Figure();
  readonly workings = new Workings();
  /** The chest as last drawn, where a shot's push arrow starts. */
  private lastChest = new THREE.Vector3();
  /** The pelvis height last drawn (for UNFOLD_RISE); NaN after a jump. */
  private drawnY = NaN;
  private readonly springs = {
    pelvis: new SpringPoint(),
    chest: new SpringPoint(),
    head: new SpringPoint(),
    handL: new SpringPoint(),
    handR: new SpringPoint(),
  };
  /** Set by a station that jumped its figure, so springs don't fly across. */
  protected teleported = true;
  /** The pose last aimed at, and a change of motion being eased: how far
   *  each part was from where the new motion put it, fading over `length`
   *  seconds. */
  private lastAim: PoseTargets | null = null;
  private easeNext = 0;
  private easing: { delta: THREE.Vector3[]; time: number; length: number } | null = null;
  /** Where the body is along its path this frame. The springs work on each
   *  part's place relative to this point, so a figure moving at a steady speed
   *  doesn't trail behind its feet; they smooth the bob, sway, lean and kicks. */
  protected readonly root = new THREE.Vector3();

  readonly label: string;
  readonly origin: THREE.Vector3;

  constructor(label: string, origin: THREE.Vector3) {
    this.label = label;
    this.origin = origin;
    this.group.position.copy(origin);
    this.group.add(this.figure.group);
    this.group.add(this.workings.group);
  }

  /** Where each swinging foot will land, for the workings overlay. */
  protected plannedLandings(): THREE.Vector3[] {
    return [];
  }

  /** A short reading shown with the station's name; most have none. */
  note(): string {
    return '';
  }

  /** What the Record button keeps of this figure each frame
   *  (motionRecorder.ts): its pose, legs, and the walker's feet and the floor
   *  under them where it walks. */
  motionSample(): MotionSample {
    const self = this as unknown as { walker?: Walker; ground?: Ground };
    const ground = self.ground;
    return {
      id: this.label,
      skeleton: this.figure.lastSkeleton,
      solved: this.figure.solved,
      feet: self.walker?.feet,
      floor: ground ? (x, z) => ground.height(x, z) : self.walker ? () => 0 : undefined,
      origin: this.origin,
    };
  }

  /** Floor height under a point, for the workings' plumb line. */
  protected floorAt(_at: THREE.Vector3): number {
    return 0;
  }

  /** Where the parts should be this frame, in the station's own space. */
  protected abstract targets(dt: number, tune: LabTune): PoseTargets;

  /** Call from targets() in the frame a new motion starts (the pose it returns
   *  is the new motion's first): the body, head and hands start where the last
   *  frame left them and ease over to the new motion over `seconds`, slowly at
   *  first, so a change of motion never snaps (the feet are the motion's own). */
  protected easeInto(seconds: number): void {
    this.easeNext = Math.max(this.easeNext, seconds);
  }

  /** The targets the last frame aimed at (after easing, before the springs). */
  get aimed(): PoseTargets | null {
    return this.lastAim;
  }

  /** This frame's targets, with any change of motion eased. */
  aim(dt: number, tune: LabTune): PoseTargets {
    const raw = this.targets(dt, tune);
    const parts = (pose: PoseTargets): THREE.Vector3[] => [pose.pelvis, pose.chest, pose.head, pose.handL, pose.handR];
    if (this.teleported) this.easing = null;
    else if (this.easeNext > 0 && this.lastAim) {
      const was = parts(this.lastAim);
      this.easing = { delta: parts(raw).map((part, i) => was[i].clone().sub(part)), time: 0, length: this.easeNext };
    }
    this.easeNext = 0;
    if (this.easing) {
      const left = 1 - smoothstep(this.easing.time / this.easing.length);
      parts(raw).forEach((part, i) => part.addScaledVector(this.easing!.delta[i], left));
      this.easing.time += dt;
      if (this.easing.time >= this.easing.length) this.easing = null;
    }
    this.lastAim = { ...raw, pelvis: raw.pelvis.clone(), chest: raw.chest.clone(), head: raw.head.clone(), handL: raw.handL.clone(), handR: raw.handR.clone() };
    return raw;
  }

  /** Push the hands and chest, as a shot's recoil does (velocities in m/s). */
  protected kick(hands: THREE.Vector3, chest: THREE.Vector3): void {
    this.springs.handL.kick(hands);
    this.springs.handR.kick(hands);
    this.springs.chest.kick(chest);
    this.workings.kick(this.lastChest, chest);
  }

  update(dt: number, tune: LabTune): void {
    const raw = this.aim(dt, tune);
    const root = this.root;
    const rel = (p: THREE.Vector3): THREE.Vector3 => p.clone().sub(root);
    const s = this.springs;
    if (this.teleported) {
      s.pelvis.reset(rel(raw.pelvis));
      s.chest.reset(raw.chest.clone().sub(raw.pelvis));
      s.head.reset(raw.head.clone().sub(raw.chest));
      s.handL.reset(rel(raw.handL));
      s.handR.reset(rel(raw.handR));
      this.teleported = false;
      this.drawnY = NaN;
    }
    // the chest and head keep their offsets from the pelvis while springing,
    // so a lagging pelvis doesn't stretch the spine
    const pelvis = s.pelvis.update(rel(raw.pelvis), dt, tune.body).clone().add(root);
    // the legs it stands on never drawn folded, whatever the spring's lag
    // (keepLegsUnfolded), raised no faster than UNFOLD_RISE so the hips never
    // jump up (the motion audit's hips moving fast is over 3 m/s)
    const sprungY = pelvis.y;
    keepLegsUnfolded(pelvis, raw, (BODY.thigh + BODY.shin) * 0.99, Math.max(pelvis.y, raw.pelvis.y + 0.05));
    if (pelvis.y > sprungY && Number.isFinite(this.drawnY)) pelvis.y = Math.min(pelvis.y, Math.max(sprungY, this.drawnY + UNFOLD_RISE * dt));
    this.drawnY = pelvis.y;
    const chestOffset = s.chest.update(raw.chest.clone().sub(raw.pelvis), dt, tune.body).clone().setLength(BODY.spine);
    const chest = pelvis.clone().add(chestOffset);
    const headOffset = s.head.update(raw.head.clone().sub(raw.chest), dt, tune.body).clone().setLength(BODY.neck);
    const head = chest.clone().add(headOffset);
    const handL = s.handL.update(rel(raw.handL), dt, tune.hands).clone().add(root);
    const handR = s.handR.update(rel(raw.handR), dt, tune.hands).clone().add(root);
    this.figure.showJoints(tune.showJoints);
    this.figure.pose({ ...raw, pelvis, chest, head, handL, handR }, tune.kneeLimit, tune.elbowLimit);
    this.lastChest.copy(chest);
    this.workings.show(tune.showWorkings);
    this.workings.update(dt, {
      springs: [
        [raw.pelvis, pelvis],
        // the chest and head spring on their offsets, so aim them from the
        // sprung part below, as the springs do
        [pelvis.clone().add(raw.chest.clone().sub(raw.pelvis)), chest],
        [chest.clone().add(raw.head.clone().sub(raw.chest)), head],
        [raw.handL, handL],
        [raw.handR, handR],
      ],
      limbs: this.figure.solved,
      landings: this.plannedLandings(),
      pelvis,
      floor: this.floorAt(pelvis),
    });
  }
}

/** How fast (m/s) the hips may be raised to keep a standing leg from folding (Station.update). */
const UNFOLD_RISE = 2.5;

/** A torso leaning `forward` and `side` radians from upright: chest and head. */
export function torso(pelvis: THREE.Vector3, facing: THREE.Vector3, sideDir: THREE.Vector3, forward: number, side: number): [THREE.Vector3, THREE.Vector3] {
  const up = UP.clone().addScaledVector(facing, Math.tan(forward)).addScaledVector(sideDir, Math.tan(side)).normalize();
  const chest = pelvis.clone().addScaledVector(up, BODY.spine);
  const head = chest.clone().addScaledVector(UP.clone().lerp(up, 0.5).normalize(), BODY.neck);
  return [chest, head];
}

/** Where a loop path is `s` metres round: position, heading, and on a bend
 *  the curvature (1 / radius) and the unit direction to the bend's centre
 *  (zero on a straight). */
export interface PathPoint {
  pos: THREE.Vector3;
  heading: THREE.Vector3;
  turn: number;
  inward: THREE.Vector3;
}

/** A closed path a loop station's figure goes round. */
export interface LoopPath {
  readonly length: number;
  at(s: number): PathPoint;
}

/** A loop of two straights joined by half circles, walked at constant speed. */
export class Track implements LoopPath {
  readonly straight: number;
  readonly radius: number;
  constructor(straight: number, radius: number) {
    this.straight = straight;
    this.radius = radius;
  }

  get length(): number {
    return 2 * this.straight + 2 * Math.PI * this.radius;
  }

  /** Position and heading `s` metres round the loop, and on the bends the
   *  curvature (1 / radius) and the unit direction to the bend's centre. The
   *  first straight runs along +x at z = -radius, centred on x = 0. */
  at(s: number): PathPoint {
    const L = this.length;
    let d = ((s % L) + L) % L;
    const half = this.straight / 2;
    const arc = Math.PI * this.radius;
    const none = new THREE.Vector3();
    if (d < this.straight) return { pos: new THREE.Vector3(-half + d, 0, -this.radius), heading: new THREE.Vector3(1, 0, 0), turn: 0, inward: none };
    d -= this.straight;
    if (d < arc) {
      const a = -Math.PI / 2 + d / this.radius;
      return {
        pos: new THREE.Vector3(half + Math.cos(a) * this.radius, 0, Math.sin(a) * this.radius),
        heading: new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)),
        turn: 1 / this.radius,
        inward: new THREE.Vector3(-Math.cos(a), 0, -Math.sin(a)),
      };
    }
    d -= arc;
    if (d < this.straight) return { pos: new THREE.Vector3(half - d, 0, this.radius), heading: new THREE.Vector3(-1, 0, 0), turn: 0, inward: none };
    d -= this.straight;
    const a = Math.PI / 2 + d / this.radius;
    return {
      pos: new THREE.Vector3(-half + Math.cos(a) * this.radius, 0, Math.sin(a) * this.radius),
      heading: new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)),
      turn: 1 / this.radius,
      inward: new THREE.Vector3(-Math.cos(a), 0, -Math.sin(a)),
    };
  }
}

const FLAT: Ground = { height: () => 0 };

/** Share of the physics balancing angle a figure tips into a bend. */
const CORNER_LEAN = 0.35;
/** Seconds for the tilt into and out of a bend to mostly settle. */
const BANK_EASE = 0.3;

/**
 * Banking: on a bend the whole body tips toward the bend's centre from the
 * feet up. The angle comes from physics, the one that balances the turn
 * (tan = v^2 / (g r)), scaled to a third because a full balancing lean looked
 * far too much. Only a figure going fast tips: none below `from.leanFrom`
 * (m/s), full from `from.leanFull`, blended smoothly between, because a
 * person walking round a corner stays upright and a tilt there looked
 * bizarre. It eases in and out over about a third of a second instead of
 * snapping, because a bend starts and ends abruptly. Returns the new bank
 * (radians) from the last one; `turn` is the bend's curvature (1 / radius, m),
 * `lean` the gait's lean setting. The lab's loops and the figures in play
 * both bank by this.
 */
export function easeBank(bank: number, lean: number, speed: number, turn: number, dt: number, from: { leanFrom: number; leanFull: number }): number {
  const target = lean * CORNER_LEAN * bankShare(speed, from) * Math.atan((speed * speed * turn) / 9.8);
  return bank + (target - bank) * (1 - Math.exp(-dt / BANK_EASE));
}

/** Share (0 to 1) of the tilt into a bend at this speed: 0 below `leanFrom`,
 *  1 from `leanFull`, a smoothstep between. */
export function bankShare(speed: number, from: { leanFrom: number; leanFull: number }): number {
  const span = from.leanFull - from.leanFrom;
  if (span <= 0) return speed >= from.leanFrom ? 1 : 0;
  const t = Math.min(1, Math.max(0, (speed - from.leanFrom) / span));
  return t * t * (3 - 2 * t);
}

/** How much wider (m) the foot on the outside of a bend is set down, out of
 *  `most`: full at half a g sideways, less on gentler bends. Lab and play alike. */
export function outsidePlantFor(most: number, speed: number, turn: number): number {
  return turn > 0 ? most * Math.min(1, (speed * speed * turn) / 4.9) : 0;
}

/** How a loop station adjusts its gait and body at a point of its loop. */
export interface Pace {
  speed: number;
  stride: number;
  lead: number;
  lean: number;
}

/** Walks or runs a loop. Also the base for the stairs station. */
export class LoopStation extends Station {
  protected distance = 0;
  /** The pace (m/s) the game's stair rule (stairCap) leaves it, easing back up
   *  at the game's rate after a flight; Infinity where nothing has slowed it. */
  private stairSpeed = Infinity;
  protected readonly walker: Walker;
  /** Current side tilt into a bend, radians, positive to the left; eases
   *  toward the target. */
  private bank = 0;

  protected track: LoopPath;
  /** How far the body is off the path (metres, flat), e.g. coming out of a
   *  pivot beside it; a station eases it back to nothing. */
  protected readonly offset = new THREE.Vector3();
  /** The line drawn on the floor along the track. */
  private line: THREE.Line;
  /** Which group of settings drives this figure. */
  protected readonly kind: 'walk' | 'run' | 'stairs';
  protected readonly running: boolean;
  protected readonly ground: Ground;

  constructor(label: string, origin: THREE.Vector3, track: LoopPath, kind: 'walk' | 'run' | 'stairs', ground: Ground = FLAT) {
    super(label, origin);
    this.track = track;
    this.kind = kind;
    this.running = kind === 'run';
    this.ground = ground;
    const start = track.at(0);
    this.walker = new Walker(start.pos, start.heading);
    this.line = trackLine(track, ground);
    this.group.add(this.line);
  }

  /** Go round another path from now on, the same share of the way round. */
  protected setPath(path: LoopPath): void {
    this.distance = (this.distance / this.track.length) * path.length;
    this.track = path;
    this.group.remove(this.line);
    this.line.geometry.dispose();
    this.line = trackLine(path, this.ground);
    this.group.add(this.line);
  }

  /** How far (metres) the foot on the outside of a bend is set out wider
   *  at this point, to push off into the turn; 0 keeps the feet a hip's
   *  width apart. */
  protected outsidePlant(_tune: LabTune): number {
    return 0;
  }

  protected override plannedLandings(): THREE.Vector3[] {
    return this.walker.feet.map((foot) => (foot.swinging ? foot.target.clone() : null)).filter((p): p is THREE.Vector3 => p !== null);
  }

  /** The floor the hips are carried from (from the feet), for the plumb line. */
  protected override floorAt(_at: THREE.Vector3): number {
    return this.walker.bodyFloor;
  }

  /** How much to scale speed and stride at this point of the loop (1 = as
   *  set), how far ahead of the path to carry the hips (metres) and how much
   *  more to lean the torso forward (radians). */
  protected pace(_distance: number, _stride: number): Pace {
    return { speed: 1, stride: 1, lead: 0, lean: 0 };
  }

  /** `speed` (m/s) kept to the game's stair pace (stairCap) over the floor
   *  along the loop ahead, slowing in time as in play and speeding up again
   *  after at play's rate (SPEED_RAMP). */
  private stairPace(speed: number, dt: number): number {
    const toTick = 1000 / TICK_HZ;
    const down = Math.ceil(AGENT_SPEED / SPEED_RAMP.slowDown);
    const v = Math.round(speed * toTick);
    const cap = stairCap(
      (s) => {
        const p = this.track.at(this.distance + s / 1000).pos.add(this.offset);
        return Math.round(this.ground.height(p.x, p.z) * 1000);
      },
      down,
      Math.floor((v * v) / (2 * down)) + v,
    );
    const want = Math.min(speed, cap / toTick);
    const up = (Math.ceil(AGENT_SPEED / SPEED_RAMP.speedUp) / toTick) * TICK_HZ;
    if (this.stairSpeed === Infinity && want >= speed) return speed;
    // held back by stairs, or easing back up after them; once back to the
    // pace it is set to, no longer held (other stations' own speed changes,
    // such as the shuttle's launch, are left alone)
    const eased = this.stairSpeed + up * dt;
    if (want > eased) {
      this.stairSpeed = eased;
      return eased;
    }
    this.stairSpeed = want >= speed ? Infinity : want;
    return want;
  }

  protected targets(dt: number, labTune: LabTune): PoseTargets {
    const tune = labTune[this.kind];
    const pace = this.pace(this.distance, tune.stride);
    const gait: GaitTune = { ...tune, speed: tune.speed * pace.speed, stride: Math.max(0.05, tune.stride * pace.stride) };
    gait.speed = this.stairPace(gait.speed, dt);
    this.distance += gait.speed * dt;
    const { pos, heading, turn, inward } = this.track.at(this.distance);
    pos.add(this.offset);
    pos.y = this.ground.height(pos.x, pos.z);
    // The springs follow the root sideways, and up and down only along the
    // ground's smooth body line where it has one (stairs): the floor height
    // steps at each stair edge, and a stepping root would make the body jump
    // with it, while a root left at floor level had the hips lag the climb
    // and descent by several centimetres, the feet left hanging short.
    this.root.set(pos.x, this.ground.bodyHeight ? this.ground.bodyHeight(pos.x, pos.z) : 0, pos.z);
    // the outside foot of a hard turn plants wider, more the harder the turn
    const plant = outsidePlantFor(this.outsidePlant(labTune), gait.speed, turn);
    const pelvis = this.walker.update(dt, pos, heading, gait, this.ground, pace.lead, plant > 0 ? inward.clone().negate() : undefined, plant);
    const right = new THREE.Vector3().crossVectors(heading, UP).normalize();
    // tip into the bend (easeBank), signed: positive to the left, so a bend
    // one way that turns into one the other way passes upright between them
    // (kept as a size and a side, the side flipped at once and the hips and
    // chest jumped sideways in a frame; 2026-12-19)
    const left = new THREE.Vector3().crossVectors(UP, heading).normalize();
    const signed = inward.dot(left) < 0 ? -turn : turn;
    this.bank = easeBank(this.bank, tune.lean, gait.speed, signed, dt, labTune.corners);
    const bank = this.bank;
    pelvis.addScaledVector(left, (pelvis.y - pos.y) * Math.tan(bank));
    // lean forward into speed
    const forward = tune.lean * (0.04 + 0.035 * gait.speed + pace.lean);
    const sideways = -bank;
    const [chest, head] = torso(pelvis, heading, right, forward, sideways);
    const [handL, handR] = swingingHands(chest, right, heading, this.walker.phase, gait.duty, tune, this.running ? 1 : 0);
    return {
      pelvis,
      chest,
      head,
      facing: heading,
      footL: this.walker.feet[0].at.clone(),
      footR: this.walker.feet[1].at.clone(),
      footPitchL: this.walker.feet[0].pitch,
      footPitchR: this.walker.feet[1].pitch,
      standL: !this.walker.feet[0].swinging,
      standR: !this.walker.feet[1].swinging,
      handL,
      handR,
    };
  }
}

/** Where the hands are for a walker `phase` step cycles along, `duty` of
 *  each on the ground. Arms swing opposite the legs: the left hand is furthest
 *  back as the left foot lands. Each hand goes round a loop rather than
 *  straight forward and back: higher in front, lower behind, crossing a little
 *  toward the middle as it comes forward. `running` (0 walking to 1 running)
 *  blends the walking arms, low and straighter, into the running ones, near
 *  the waist with the elbows bent and the loop larger. */
export function swingingHands(chest: THREE.Vector3, right: THREE.Vector3, heading: THREE.Vector3, phase: number, duty: number, tune: MoveTune, running: number): [THREE.Vector3, THREE.Vector3] {
  const theta = 2 * Math.PI * (phase - (1 - duty));
  const mix = (walk: number, run: number): number => walk + (run - walk) * running;
  const swing = tune.armSwing * mix(0.2, 0.24);
  const shape = { drop: mix(0.56, 0.4), ahead: mix(0, 0.12), rise: mix(0.02, 0.14), cup: 0.05, loop: mix(0.025, 0.07), cross: mix(0.03, 0.07) };
  const hand = (side: number, angle: number): THREE.Vector3 => {
    // f: -1 hand fully back, 1 fully forward
    const f = -Math.cos(angle);
    const loop = tune.armLoop * shape.loop * Math.sin(angle);
    const up = shape.rise * f * tune.armSwing + shape.cup * f * f + loop;
    return chest
      .clone()
      .addScaledVector(right, side * (BODY.shoulderHalf + 0.04) - side * shape.cross * Math.max(0, f) * tune.armSwing)
      .addScaledVector(UP, -shape.drop + up)
      .addScaledVector(heading, shape.ahead + swing * f);
  };
  return [hand(-1, theta), hand(1, theta + Math.PI)];
}

/** A thin line on the floor along a track. */
export function trackLine(track: LoopPath, ground: Ground = FLAT): THREE.Line {
  const points: THREE.Vector3[] = [];
  for (let s = 0; s <= track.length; s += 0.2) {
    const pos = track.at(s).pos;
    points.push(pos.setY(ground.height(pos.x, pos.z) + 0.005));
  }
  return new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: 0x4a4e57 }));
}

/** Going down a flight: a foot that would land on the landing less than this
 *  far (m) back from the top tread is set at the edge instead (and one that
 *  would step down while the other foot is further back takes a short step to
 *  the edge first), its ankle this far back (m) so the toes reach the nose,
 *  unless that leaves it less than this far (m) ahead of the other foot. */
const EDGE_PULL = 0.6;
const TOES_OVER = 0.15;
const MIN_STEP = 0.15;

/** A flight of stairs, a landing and a flight back down, across one
 *  straight of a track, from x0 to x1: four steps each way, tread 0.3 m, a
 *  rise of its own (the low flight 0.17 m, the tall one twice that). */
class Stairs implements Ground {
  readonly rise: number;
  readonly tread = 0.3;
  readonly steps = 4;
  readonly x0: number;
  readonly x1: number;
  readonly z: number;
  readonly halfWidth: number;
  constructor(x0: number, x1: number, z: number, halfWidth: number, rise: number) {
    this.x0 = x0;
    this.x1 = x1;
    this.z = z;
    this.halfWidth = halfWidth;
    this.rise = rise;
  }

  /** On this flight's strip of floor (across the straight it stands on). */
  covers(z: number): boolean {
    return Math.abs(z - this.z) <= this.halfWidth;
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

  /** A straight line through the middle of each tread, up one flight and
   *  down the other, level on the landing and the floor: the body rises and
   *  sinks along it steadily, as people's hips do on stairs, rather than by a
   *  tread at a time as the feet land (which jumped the hips 17 cm at each
   *  footfall and, going down, held them up on the higher tread while the
   *  front leg reached down straight). */
  bodyHeight(x: number, z: number): number {
    if (Math.abs(z - this.z) > this.halfWidth) return 0;
    const top = this.steps + 1;
    const up = Math.min(top, Math.max(0, (x - this.x0) / this.tread + 0.5));
    const down = Math.min(top, Math.max(0, (this.x1 - x) / this.tread + 0.5));
    return Math.min(up, down) * this.rise;
  }

  snap(foot: THREE.Vector3, heading: THREE.Vector3, other: THREE.Vector3): void {
    if (Math.abs(foot.z - this.z) > this.halfWidth) return;
    this.centre(foot);
    // one tread per step: a foot planned onto the tread the other foot is on
    // (the body slowed down while it swung) goes on to the next one instead.
    // Only on the treads: on the landing and the floor feet step freely, and
    // pushing them on there let them run ahead of the hips.
    const lvl = this.level(foot.x);
    if (lvl >= 1 && lvl <= this.steps && Math.abs(foot.z - this.z) <= this.halfWidth && this.level(other.x) === lvl && Math.abs(foot.x - other.x) < this.tread / 2) {
      foot.x += Math.sign(heading.x) * this.tread;
      this.centre(foot);
    }
    // Going down: a foot planned onto the landing within a short step of the
    // top tread goes to the edge, toes at the nose, as people do before
    // stepping down. Left where it fell it could stay most of a stride back
    // from the edge, and the step down to the tread below was then so long
    // that the leg behind folded into a deep squat to let the hips reach.
    // And a foot planned down onto the top tread while the other is still
    // further back on the landing than that takes a short step to the edge
    // first.
    const way = Math.sign(heading.x);
    const edge = way > 0 ? this.x1 - this.steps * this.tread : this.x0 + this.steps * this.tread;
    const atEdge = edge - way * TOES_OVER;
    const room = (atEdge - other.x) * way > MIN_STEP;
    const top = this.steps + 1;
    const toEdge = (edge - foot.x) * way;
    if (this.level(foot.x) === top && toEdge > 0 && toEdge < EDGE_PULL && room) foot.x = atEdge;
    else if (this.level(foot.x) === this.steps && this.level(other.x) === top && (edge - other.x) * way >= EDGE_PULL && room) foot.x = atEdge;
    foot.y = this.height(foot.x, foot.z);
  }

  /** Move x to the middle of the tread under it, so no foot hangs off an edge. */
  private centre(foot: THREE.Vector3): void {
    const lvl = this.level(foot.x);
    if (lvl >= 1 && lvl <= this.steps) {
      const fromStart = foot.x - this.x0;
      foot.x = fromStart < (this.x1 - this.x0) / 2 ? this.x0 + (lvl - 0.5) * this.tread : this.x1 - (lvl - 0.5) * this.tread;
    }
    foot.y = this.height(foot.x, foot.z);
  }

  /** Boxes for the treads and landing. */
  mesh(color: number): THREE.Group {
    const group = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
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

/** The stairs on both straights of the loop: each point of floor is on one
 *  of them or on neither (flat). */
class BothStairs implements Ground {
  readonly flights: Stairs[];
  constructor(flights: Stairs[]) {
    this.flights = flights;
  }

  private under(z: number): Stairs | undefined {
    return this.flights.find((flight) => flight.covers(z));
  }

  height(x: number, z: number): number {
    return this.under(z)?.height(x, z) ?? 0;
  }

  bodyHeight(x: number, z: number): number {
    return this.under(z)?.bodyHeight(x, z) ?? 0;
  }

  snap(foot: THREE.Vector3, heading: THREE.Vector3, other: THREE.Vector3): void {
    this.under(foot.z)?.snap(foot, heading, other);
  }
}

/** The tall flight's rise: twice the low one's, so the lab shows how the leg
 *  IK copes with a step height it wasn't tuned on (Chris, 2026-12-15). */
const TALL_RISE = 0.34;

/** On a flight: how far ahead of the path the hips are carried going up and
 *  going down (m), and the torso's extra forward lean going up and going down
 *  (radians, before the Lean setting). Going down the hips go further ahead,
 *  over the foot on the lower tread, so the leg behind doesn't fold into a
 *  deep squat while they wait behind it (Chris, on the tall flight). */
const STAIR_LEAD = 0.12;
const STAIR_LEAD_DOWN = 0.25;
const STAIR_LEAN_UP = 0.12;
const STAIR_LEAN_DOWN = 0.07;

export class StairsStation extends LoopStation {
  private readonly both: BothStairs;

  /** The low flight on the first straight (heading +x), the tall one on the
   *  way back (heading -x), so each lap climbs both. */
  constructor(origin: THREE.Vector3) {
    const track = new Track(7, 1.6);
    const both = new BothStairs([new Stairs(-2.4, 2.4, -1.6, 0.6, 0.17), new Stairs(-2.4, 2.4, 1.6, 0.6, TALL_RISE)]);
    super('Stairs', origin, track, 'stairs', both);
    this.both = both;
    this.group.add(both.flights[0].mesh(0x5a5e66), both.flights[1].mesh(0x6a6456));
  }

  /** On a flight of stairs people take one tread per step and slow down:
   *  shorten the stride to the tread and the speed with it, easing in over
   *  the metre before a flight and out over the metre after it. The landing
   *  between the flights is walked at the normal stride where it is wide
   *  enough. */
  protected override pace(distance: number, stride: number): Pace {
    const { pos, heading } = this.track.at(distance);
    const st = this.both.flights.find((flight) => flight.covers(pos.z));
    if (!st) return { speed: 1, stride: 1, lead: 0, lean: 0 };
    const flight = st.steps * st.tread;
    // distance to the flight at each end of the stairs (0 on it)
    const toStart = Math.max(st.x0 - pos.x, pos.x - (st.x0 + flight), 0);
    const toEnd = Math.max(st.x1 - flight - pos.x, pos.x - st.x1, 0);
    const outside = Math.min(toStart, toEnd);
    const k = Math.min(1, outside / 1);
    const onStairs = 1 - k * k * (3 - 2 * k);
    const scale = 1 + onStairs * (st.tread / Math.max(0.05, stride) - 1);
    // On a flight the feet land on tread centres a little ahead of where the
    // path is, which left the hips behind the feet; carry them forward over
    // the next step, and lean the torso forward from the hips both ways, a
    // little more going up than down, as people do.
    // walking +x the flight at x0 goes up; walking -x the one at x1 does
    const climbing = toStart <= toEnd === heading.x > 0;
    // half speed on the low flight; on a taller one slower again, by the
    // square root of how much taller, since each step lifts or lowers the
    // body further (a guess to look at, not a measured figure)
    const slow = 0.5 * Math.sqrt(0.17 / st.rise);
    return { speed: 1 + onStairs * (slow - 1), stride: scale, lead: onStairs * (climbing ? STAIR_LEAD : STAIR_LEAD_DOWN), lean: onStairs * (climbing ? STAIR_LEAN_UP : STAIR_LEAN_DOWN) };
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
      this.moves += this.dir * dt * tune.ladder.speed;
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
    // pair 0: right hand and left foot; pair 1: left hand and right foot. The
    // lower hand and the lower foot move, so each foot passes the other and
    // both legs climb; a higher foot moving would leave the other far below.
    const hR = rung(5, 0);
    const fL = rung(0, 0);
    const hL = rung(6, 1);
    const fR = rung(1, 1);
    // The hips ride on the feet: pushing up with the stepping leg lifts them,
    // so neither leg is ever stretched past its length.
    const pelvis = new THREE.Vector3(0, (fL.y + fR.y) / 2 + 0.7, 0.42);
    const right = new THREE.Vector3().crossVectors(this.facing, UP).normalize();
    const [chest, head] = torso(pelvis, this.facing, right, 0.08 * tune.ladder.lean, 0);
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

/** How far the post stands from the shooter and how wide it is, metres.
 *  Chris (2026-12-16): "double the width of the board and move the ... actor
 *  to twice the distance it currently is from the board" (was 5 m and 0.4 m),
 *  which also gives a tracer more of a run to be seen on. */
export const POST_DISTANCE = 10;
const POST_WIDTH = 0.8;
/** Where on the post the shooter aims: its middle at chest height. */
const AIM_POINT = new THREE.Vector3(0, 1.3, -POST_DISTANCE + 0.05);
/** The first shot of each cycle, seconds in. */
const FIRST_SHOT = 0.6;
/** The reload's timings below are written for one that starts here; each
 *  cycle shifts them to start 0.3 s after its last shot. */
const RELOAD_AT = 1.6;
/** From the reload starting to the next cycle, seconds. */
const RELOAD_AND_REST = 4.4;

/** How far the shooter's body turns right of the target, radians: bladed
 *  for a long gun (left shoulder forward, so the left hand reaches the
 *  foregrip), squarer for a pistol held out in both hands. */
const BLADE = Math.PI / 6;
const BLADE_PISTOL = Math.PI / 12;
/** A pistol is held out this far ahead of the chest, and this far up. */
const PISTOL_REACH = 0.46;
const PISTOL_RAISE = 0.1;

/** How a self-loading action cycles after a shot: back over this share of
 *  its time and forward over the rest, taking at most CYCLE_MAX seconds and
 *  never more than CYCLE_SHARE of the gap to the next shot. */
const CYCLE_BACK = 0.35;
const CYCLE_MAX = 0.1;
const CYCLE_SHARE = 0.8;
/** A hand-worked action (bolt, pump): starts this long after the shot (the
 *  recoil settling), back, a pause, forward, in seconds, all squeezed to fit
 *  HAND_SHARE of the gap to the next shot if that is shorter. */
const HAND = { wait: 0.3, back: 0.2, hold: 0.08, forward: 0.2 };
const HAND_SHARE = 0.9;
/** A burst's climb comes back down over this many seconds after its last shot. */
const CLIMB_SETTLE = 0.3;

/** How far back the action is (0 to 1), `since` seconds after a shot, with
 *  `gap` seconds to the next. */
export function actionBack(by: 'shot' | 'hand', since: number, gap: number): number {
  if (since < 0) return 0;
  const ease = (k: number): number => {
    const x = Math.min(1, Math.max(0, k));
    return x * x * (3 - 2 * x);
  };
  if (by === 'shot') {
    const span = Math.min(CYCLE_MAX, CYCLE_SHARE * gap);
    const back = span * CYCLE_BACK;
    if (since < back) return ease(since / back);
    if (since < span) return 1 - ease((since - back) / (span - back));
    return 0;
  }
  const total = HAND.wait + HAND.back + HAND.hold + HAND.forward;
  const t = since / handSqueeze(gap);
  if (t < HAND.wait) return 0;
  if (t < HAND.wait + HAND.back) return ease((t - HAND.wait) / HAND.back);
  if (t < HAND.wait + HAND.back + HAND.hold) return 1;
  if (t < total) return 1 - ease((t - HAND.wait - HAND.back - HAND.hold) / HAND.forward);
  return 0;
}

/** How much a hand-worked action's timings are squeezed to fit the gap. */
function handSqueeze(gap: number): number {
  return Math.min(1, (HAND_SHARE * gap) / (HAND.wait + HAND.back + HAND.hold + HAND.forward));
}

/** When, after a shot, its case comes out: as the action reaches full travel. */
function ejectAfter(by: 'shot' | 'hand', gap: number): number {
  if (by === 'shot') return Math.min(CYCLE_MAX, CYCLE_SHARE * gap) * CYCLE_BACK;
  return (HAND.wait + HAND.back) * handSqueeze(gap);
}

/** Stands and fires a burst at a post with the chosen gun at its rate of
 *  fire, working the action and throwing out each case, then reloads. */
export class ShootStation extends Station {
  private clock = 0;
  private shotsFired = 0;
  /** A shot went off in targets(); it leaves the muzzle once the figure is posed. */
  private shotPending = false;
  /** The gun drawn now, to notice a change of gun. */
  private gunId = '';
  private gun: LabGun = labGun('rifle');
  readonly shotFx = new ShotFx();
  readonly casings = new Casings();
  /** Cases thrown out this cycle. */
  private ejected = 0;
  /** A case is due out in update(), once the figure is posed. */
  private ejectPending = false;
  /** The post's face towards the shooter. */
  readonly postFace: TargetFace = { centre: new THREE.Vector3(0, 0.9, -POST_DISTANCE + 0.05), halfWidth: POST_WIDTH / 2, halfHeight: 0.9 };
  private readonly facing = new THREE.Vector3(0, 0, -1);

  constructor(origin: THREE.Vector3) {
    super('Shoot and reload', origin);
    const post = new THREE.Mesh(new THREE.BoxGeometry(POST_WIDTH, 1.8, 0.1), new THREE.MeshStandardMaterial({ color: 0x8a4a3a, roughness: 0.9 }));
    post.position.set(0, 0.9, -POST_DISTANCE);
    this.group.add(post, this.shotFx.group, this.casings.group);
  }

  /** The gun now held. */
  get held(): LabGun {
    return this.gun;
  }

  /** When each shot of the cycle goes off, seconds in, at these settings. */
  private shotTimes(settings: GunTune): number[] {
    const gap = shotGap(settings);
    return Array.from({ length: burstOf(this.gun, settings) }, (_, i) => FIRST_SHOT + i * gap);
  }

  update(dt: number, tune: LabTune): void {
    // a new gun: draw it, start its cycle afresh and clear the old holes
    const gun = labGun(tune.shoot.gun);
    if (gun.id !== this.gunId) {
      this.gunId = gun.id;
      this.gun = gun;
      this.figure.setGun(gun.model);
      this.clock = 0;
      this.shotsFired = 0;
      this.ejected = 0;
      this.shotFx.clear();
      this.casings.clear();
    }
    super.update(dt, tune);
    // The shot leaves from the gun as drawn this frame, so the holes show the
    // spread plus wherever the recoil has the barrel pointing.
    const muzzle = this.figure.muzzle();
    // every shot here is a tracer, flying at the gun's bullet speed times the Tracers speed share
    if (this.shotPending && muzzle) this.shotFx.fire(muzzle.at, muzzle.along, heldGun(tune).spread, this.postFace, gun.pellets, gun.flash, gun.velocity * (tune.tracer.speed / 100));
    this.shotPending = false;
    const port = this.figure.ejectPort();
    if (this.ejectPending && port) this.casings.eject(port.at, port.right, port.up, port.along, gun.model.shell);
    this.ejectPending = false;
    this.shotFx.update(dt, tune.tracer);
    this.casings.update(dt);
  }

  protected targets(dt: number, tune: LabTune): PoseTargets {
    const gun = this.gun;
    const settings = heldGun(tune);
    const shots = this.shotTimes(settings);
    const gap = shotGap(settings);
    const by = gun.model.action.by;
    // a hand-worked action is worked after the last shot too, before the
    // reload starts, chambering the next round
    const worked = by === 'hand' ? (HAND.wait + HAND.back + HAND.hold + HAND.forward) * handSqueeze(gap) : 0;
    const reloadShift = shots[shots.length - 1] + 0.3 + worked - RELOAD_AT;
    const cycle = RELOAD_AT + reloadShift + RELOAD_AND_REST;
    this.clock += dt;
    if (this.clock >= cycle) {
      this.clock -= cycle;
      this.shotsFired = 0;
      this.ejected = 0;
    }
    const c = this.clock;
    // the reload's own clock: its timings below are written for RELOAD_AT
    const r = c - reloadShift;
    const long = gun.model.stock;
    const body = this.facing.clone().applyAxisAngle(UP, -(long ? BLADE : BLADE_PISTOL));
    const right = new THREE.Vector3().crossVectors(body, UP).normalize();
    const pelvis = new THREE.Vector3(0, BODY.stand - 0.06, 0);
    // Each shot: a long gun pushes the chest, and with it the right shoulder
    // and the seated stock, straight back along the barrel; a pistol pushes
    // the hands back (the arms take it) and the chest a little. The muzzle's
    // rise is separate, below.
    for (let i = 0; i < shots.length; i++) {
      if (c >= shots[i] && this.shotsFired === i) {
        this.shotsFired++;
        this.shotPending = true;
        const back = this.facing.clone().multiplyScalar(-settings.kickBack);
        if (long) this.kick(new THREE.Vector3(), back);
        else this.kick(back, back.clone().multiplyScalar(0.15));
      }
    }
    // reloading: gun tipped down and in, torso upright; aiming: leaning into the gun
    const lower = smoothWindow(r, 1.6, 2.0, 4.4, 4.8);
    const [chest, head] = torso(pelvis, body, right, 0.12 * tune.shoot.lean, 0);
    // Each shot also tips the muzzle up and back down: a quick rise peaking
    // 60 ms after the shot. On the frame a shot goes off the bullet leaves
    // before its own rise starts, so that frame still counts from the shot before.
    const lastRise = this.shotPending ? this.shotsFired - 2 : this.shotsFired - 1;
    const sinceShot = lastRise >= 0 ? c - shots[lastRise] : 99;
    // Through a burst each shot after the first also adds Climb, eased in
    // over the same 60 ms; after the last shot the climb settles back.
    let climbed = 0;
    for (let i = 1; i <= lastRise; i++) climbed += Math.min(1, (c - shots[i]) / 0.06);
    const sinceLast = c - shots[shots.length - 1];
    if (this.shotsFired >= shots.length && sinceLast > 0.06) climbed *= Math.exp(-(sinceLast - 0.06) / CLIMB_SETTLE);
    const rise = THREE.MathUtils.degToRad(settings.muzzleRise * (sinceShot / 0.06) * Math.exp(1 - sinceShot / 0.06) + settings.climb * climbed);
    // the action: cycled by each shot, or worked by hand between shots
    const lastShot = this.shotsFired - 1;
    const back = lastShot >= 0 ? actionBack(by, c - shots[lastShot], gap) : 0;
    // each case comes out as its action reaches full travel
    if (this.ejected < this.shotsFired && c - shots[this.ejected] >= ejectAfter(by, gap)) {
      this.ejected++;
      this.ejectPending = true;
    }
    const shoulderR = chest.clone().addScaledVector(right, BODY.shoulderHalf);
    // The barrel points at the aim point on the post, not straight ahead: the
    // gun sits off the body's centre, so a barrel parallel to the facing
    // would pass beside a narrow post. A long gun sights from the shoulder; a
    // pistol from where it is held out in front of the face.
    const heldOut = chest.clone().addScaledVector(this.facing, PISTOL_REACH).addScaledVector(UP, PISTOL_RAISE);
    const sighted = AIM_POINT.clone().sub(long ? shoulderR : heldOut).normalize();
    const aim = sighted.add(new THREE.Vector3(0, Math.tan(rise) - 0.45 * lower, 0)).normalize();
    // Aiming a long gun, the stock's butt sits against the front of the right
    // shoulder and the gun hand is wherever that puts the pistol grip, the
    // support hand on the foregrip. A pistol is held out in both hands, the
    // support hand wrapped under and round the gun hand. Lowered for the
    // reload, the grip comes down in front of the chest.
    const aimedGrip = long ? seatedGrip(shoulderR, right, aim) : heldOut;
    const loweredGrip = chest.clone().addScaledVector(right, 0.06).addScaledVector(this.facing, 0.26).add(new THREE.Vector3(0, -0.24, 0));
    const grip = aimedGrip.lerp(loweredGrip, lower);
    const support = long ? grip.clone().addScaledVector(aim, gun.model.foregrip) : grip.clone().addScaledVector(right, -0.04).add(new THREE.Vector3(0, -0.03, 0));
    // where the support hand goes in the reload: the magazine's place on the
    // gun, a belt pouch, and the handle or slide it racks
    const magAt = new THREE.Vector3(...gun.model.mag.at);
    const magWell = grip.clone().addScaledVector(aim, magAt.z).add(new THREE.Vector3(0, magAt.y - 0.1, 0));
    const pouch = pelvis.clone().addScaledVector(right, -0.16).addScaledVector(this.facing, 0.08).add(new THREE.Vector3(0, -0.02, 0));
    const handle = long
      ? grip.clone().addScaledVector(aim, 0.05).add(new THREE.Vector3(0, 0.07, 0)).addScaledVector(right, -0.05)
      : grip.clone().addScaledVector(aim, 0.08).add(new THREE.Vector3(0, 0.06, 0));
    const pulled = handle.clone().addScaledVector(aim, long ? -0.12 : -0.07);
    // the support hand's path through the reload
    const keys: [number, THREE.Vector3][] = [
      [0, support],
      [1.9, support],
      [2.2, magWell],
      [2.4, magWell],
      [2.9, pouch],
      [3.1, pouch],
      [3.6, magWell],
      [3.75, magWell],
      [4.0, handle],
      [4.15, pulled],
      [4.5, support],
      [RELOAD_AT + RELOAD_AND_REST, support],
    ];
    const handL = keyed(keys, r);
    return {
      pelvis,
      chest,
      head,
      facing: body,
      // a fighting stance: left foot forward
      footL: new THREE.Vector3(-0.16, 0, -0.2),
      footR: new THREE.Vector3(0.17, 0, 0.18),
      kneePoleL: new THREE.Vector3(-0.3, 0.5, -1.2),
      kneePoleR: new THREE.Vector3(0.4, 0.5, -0.8),
      handL,
      handR: grip,
      elbowPoleR: long ? chest.clone().addScaledVector(right, 0.7).add(new THREE.Vector3(0, -0.6, 0.2)) : chest.clone().addScaledVector(right, 0.5).add(new THREE.Vector3(0, -0.8, 0)),
      elbowPoleL: chest.clone().addScaledVector(right, -0.4).add(new THREE.Vector3(0, -0.8, 0)),
      aim,
      seated: long ? 1 - lower : 0,
      actionBack: lower > 0.5 ? 0 : back,
      magIn: r < 2.3 || r >= 3.7,
      magInHand: r >= 3.05 && r < 3.7,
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
export function keyed(keys: [number, THREE.Vector3][], t: number): THREE.Vector3 {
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
