// SPDX-License-Identifier: Apache-2.0
// Animated figures in play: the
// animation lab's stick figures stand in for the game's box figures, driven
// by what each unit is doing. The sim is untouched; this only reads it.
//
// For each unit drawn this way, every frame:
// - where it is and how fast it moves come from its smoothed position, so
//   the legs walk or run at the speed it actually covers (run from 2.6 m/s);
// - it faces the way it moves, or the way the sim faces it when standing;
// - it carries its gun the way the sim says (rules 3.x, Bringing a gun to
//   bear): put away (a pistol at the hip, a long gun hanging muzzle down at
//   the side), at a low ready (in front, pointing ahead and down), or up and
//   aimed (a long gun seated in the shoulder, a pistol held out in both
//   hands, as in the lab's shooter), easing between them as the sim's raise
//   runs; aimed, it points where the sim's gun points, so it is seen swinging
//   onto a target, pitched to the target's chest; unarmed, its arms swing;
// - each shot it fires (world.shots) kicks the body and tips the muzzle,
//   with the held gun's lab recoil; the game's own flash and tracer still draw,
//   from the drawn gun's muzzle (muzzleOf);
// - firing from behind a crate or low wall it is crouched behind, it crouches
//   so the gun just clears it; leaned out from cover in the sim (to fire
//   around a corner or pillar, or to look for a shot), it leans out that way;
// - reloading, the gun dips and the support hand goes to the magazine;
// - dead, it falls limp (view/ragdoll.ts), pushed back by the shot that
//   killed it or knocked down by the car that hit it, onto, off and against
//   the roofs, buildings, crates and parked cars around it, and stays lying
//   where it came to rest.
// The settings are the lab's as saved in this browser (springs, walk and run
// gaits, each gun's recoil), so tuning in the lab shows up here.
// Combatants (agents, gangs and police) are built to the lab's Body shape
// settings (thicker limbs, a torso widening to the shoulders, the head's
// size); the crowd keeps the lab's plain, even-thickness figure. Only the
// thicknesses and the head are the shape's: every figure's bones keep the
// lab's standard lengths, which the gaits and holds are tuned to.
// Only the MAX_LIVE living units nearest the view centre are drawn this way
// (agents first), and the MAX_BODIES nearest dead; the rest stay boxes.

import * as THREE from 'three';
import { AIM, WEAPONS } from '#theme/content/combat.ts';
import type { Unit, World } from '../../sim/index.ts';
import { AGENT, DRIVEN, HOSTILE, ONE, POLICE, TICK_HZ, tileOf, type Vehicle } from '../../sim/index.ts';
import { raiseTicks } from '../../sim/fighting.ts';
import { routeAhead } from '../../sim/movement.ts';
import { BODY, type PoseTargets, seatedGrip, type Skeleton } from '../animLab/figure.ts';
import { type GaitTune, type Ground, Walker, wayAlong } from '../animLab/gait.ts';
import { labGun } from '../animLab/labWeapons.ts';
import { loadTune } from '../animLab/savedTune.ts';
import { walkToRun } from '../animLab/turns.ts';
import { PivotTurn, StopTurn } from '../animLab/pivot.ts';
import { TURNS } from '#theme/content/movement.ts';
import { STEP_ROUND_EASE } from '#theme/animation/lab.ts';
import { easeBank, type LabTune, outsidePlantFor, Station, torso } from '../animLab/stations.ts';
import { DEATH_PUSH, mapSolids, Ragdoll, type SolidAt } from './ragdoll.ts';
import { climberFloor } from '../escapeRoute.ts';
import { footSpot, footY, standY } from '../height.ts';
import { ladderTargets } from './climbPose.ts';
import type { UnitPose } from './units.ts';
import { MotionRecorder, type MotionSample } from '../motionRecorder.ts';

/** Most units drawn as animated figures at once. */
export const MAX_LIVE = 40;
/** Most dead bodies drawn as lying figures at once. */
export const MAX_BODIES = 24;
/** Bodies that died out of view are laid out at most this many a frame: each
 *  is run until it lies still at once, about 3 ms in tests. */
const LAY_OUT_PER_FRAME = 2;
/** A body that died out of view falls with this push (m/s), its way turned
 *  by its id so bodies don't all lie the same way. */
const UNSEEN_PUSH = 1;
/** Below this speed (m/s) the figure stands still. */
const STILL_BELOW = 0.15;
/** Height on a target the gun points at: chest height on a person. */
const AIM_HEIGHT = 1.3;
/** A jump further than this in one frame (boarding, a new city) puts the
 *  figure straight there instead of springing across. */
const JUMP = 1.5;

/** The walk's settings moved `mix` of the way to the run's, number by number. */
function blendGaits<T extends object>(walk: T, run: T, mix: number): T {
  if (mix <= 0) return walk;
  if (mix >= 1) return run;
  const out: Record<string, unknown> = { ...(walk as Record<string, unknown>) };
  for (const [key, value] of Object.entries(run)) {
    const from = (walk as Record<string, unknown>)[key];
    if (typeof value === 'number' && typeof from === 'number') out[key] = from + (value - from) * mix;
  }
  return out as T;
}
/** How the body turns: share of the way to the new heading per second. */
const TURN_RATE = 10;
/** How fast the bend it is taking catches up with how its heading turns,
 *  per second: smooths a sim tick's corner into a curve. */
const BEND_RATE = 8;
/** The tightest bend counted, 1 / metres (a quarter-metre radius): tighter
 *  is turning on the spot, not running a bend. */
const BEND_MAX = 4;
/** The body turned this far right of the target for a long gun (left
 *  shoulder forward), and for a pistol held out in both hands. */
const BLADE = Math.PI / 6;
/** How fast the hips turn toward or away from where the gun points (rad/s), and how far
 *  past straight behind the gun may swing before the hips go round the other way (rad). */
const HIP_TURN = 6;
const HIP_KEEP = Math.PI / 6;

/** The angle (rad) to turn `a` by about UP (applyAxisAngle) to point along `b`, -pi to pi. */
function turnTo(a: THREE.Vector3, b: THREE.Vector3): number {
  return Math.atan2(a.z * b.x - a.x * b.z, a.x * b.x + a.z * b.z);
}
const BLADE_PISTOL = Math.PI / 12;

const UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Vector3();

/** What a unit is doing this frame, as the figure needs it. */
interface Drive {
  /** On the floor under it. */
  at: THREE.Vector3;
  /** The way the sim faces it (on the ground, unit length). */
  facing: THREE.Vector3;
  /** What it shoots at (for the gun's pitch), or null with no target. */
  aimAt: THREE.Vector3 | null;
  /** How the gun is carried: 0 put away, 0.5 at a low ready, 1 up and aimed,
   *  in between while the sim raises it. */
  lift: number;
  /** The way the sim's gun points, along the ground (unit length). */
  aimDir: THREE.Vector3;
  /** The lab gun for its weapon, or null unarmed. */
  gunId: string | null;
  reloading: boolean;
  floor: (x: number, z: number) => number;
  /** Moves a planned footfall onto floor it could stand on (Ground.keepIn). */
  keepIn?: (foot: THREE.Vector3) => void;
  /** How far to lower the hips (m) to fire over low cover; 0 standing. */
  crouch: number;
  /** Where the sim has it leaned out to from cover, off where it stands (m);
   *  zero when it isn't out. */
  lean: THREE.Vector3;
  /** Standing to turn round in the sim (TURNS.pivotOver): the way it will
   *  set off (unit length), and whether it pivots (a runner) or steps round
   *  (a walker); null when not. */
  turning?: { out: THREE.Vector3; pivot: boolean } | null;
  /** On a ladder: the foot of its rails (on the wall, at the ground), the
   *  way to the wall (unit), and how far up it the climber has risen (m). */
  ladder?: { foot: THREE.Vector3; toWall: THREE.Vector3; risen: number } | null;
  /** The way the sim will take it next (routeAhead): points on the ground
   *  (x and z, m), from where the sim has it now round its next turns. */
  route?: THREE.Vector3[];
}

/** How much of a unit's way ahead its feet plan along (mm). */
const ROUTE_AHEAD = 6000;


/** Firing over low cover: the gun (about this high standing, m) is brought
 *  down to this far above the cover's top, the hips lowered at most this
 *  much, and not at all for less than the least (a car is fired over
 *  standing). */
const GUN_HEIGHT = 1.4;
const GUN_CLEARS = 0.2;
const CROUCH_MOST = 0.55;
const CROUCH_LEAST = 0.1;
/** How fast a crouch or lean eases in and out (share per second). */
const POSTURE_RATE = 6;
/** How fast the drawn carry follows the sim's (share per second): quick, as
 *  the sim already times the raise; this only smooths ticks and the drop
 *  back down, which the sim does in one go. */
const LIFT_RATE = 14;
/** How fast the drawn gun follows the sim's swing (share per second). */
const SWING_RATE = 20;

/** A carry level as drawn: put away, low ready, aimed. */
const LIFT_OF = [0, 0.5, 1];

/** How far up the unit's gun is now, 0 put away to 1 aimed. */
function liftOf(unit: Unit): number {
  const from = LIFT_OF[unit.carry] ?? 1;
  if (!unit.raising || unit.weapon < 0) return from;
  const total = raiseTicks(WEAPONS[unit.weapon], unit.carry, unit.raiseTo);
  const done = Math.min(1, Math.max(0, 1 - unit.raising / Math.max(1, total)));
  return from + ((LIFT_OF[unit.raiseTo] ?? 1) - from) * done;
}

/** A unit standing to turn round in the sim: the way it will set off and
 *  whether it pivots (its pace over TURNS.pivotAbove) or steps round. */
function turningOf(unit: Unit): { out: THREE.Vector3; pivot: boolean } | null {
  if (unit.turn <= 0 || unit.pathIdx >= unit.path.length) return null;
  const out = new THREE.Vector3(unit.path[unit.pathIdx] - unit.x, 0, unit.path[unit.pathIdx + 1] - unit.y);
  if (out.lengthSq() < 1) out.set(unit.fx, 0, unit.fy);
  return { out: out.normalize(), pivot: unit.speed > TURNS.pivotAbove };
}

/** Points on the ground (m) from x, y pairs in mm. */
function pointsOf(xy: number[]): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i + 1 < xy.length; i += 2) out.push(new THREE.Vector3(xy[i] / 1000, 0, xy[i + 1] / 1000));
  return out;
}

/** Agents, gangs and police: the figures built to the lab's Body shape. */
function isCombatant(unit: Unit): boolean {
  return unit.kind === AGENT || unit.kind === HOSTILE || unit.kind === POLICE;
}

/** One unit's animated figure: a lab station whose targets come from play. */
class LiveFigure extends Station {
  private walker: Walker;
  private readonly heading = new THREE.Vector3(0, 0, 1);
  private readonly last = new THREE.Vector3();
  private speed = 0;
  private drive: Drive | null = null;
  private gunId: string | null = null;
  /** Seconds since its last shot (large: none lately). */
  private sinceShot = 99;
  /** A shot went off this frame: kick once the targets are set. */
  private shotPending = false;
  private fresh = true;
  /** Hips lowered now (m), eased toward the drive's crouch. */
  private crouchNow = 0;
  /** The gun's carry as drawn now (0 put away to 1 aimed), and the way it
   *  points along the ground, eased toward the sim's. */
  private liftNow = 0.5;
  private readonly aimNow = new THREE.Vector3(0, 0, 1);
  /** Where it last leaned out to fire from (m, along the ground), for how
   *  much longer (s), and how far out it is now. */
  private readonly leanNow = new THREE.Vector3();
  /** The bend it is going round (1 / radius, m, positive with its centre on
   *  the left), eased: what it banks into and plants its outside foot
   *  against, as the lab's Corners loop does. */
  private bend = 0;
  /** The hips' turn off the way the figure travels (rad, about UP), toward a gun aimed
   *  further round than the torso twists (AIM.twistFree): walking sideways or backwards. */
  private hipOff = 0;
  /** Its tilt into the bend, radians (easeBank). */
  private bank = 0;
  /** Set once it has died: its limp body, and where the unit lay when it fell. */
  ragdoll: Ragdoll | null = null;
  readonly lyingAt = new THREE.Vector3();
  /** Built to the lab's Body shape (a combatant), not the plain figure. */
  shaped = false;
  /** Turning round as the lab's figures do (pivot.ts): a runner's pivot, a
   *  walker's stop turn, or neither. */
  private turnKind: 'pivot' | 'stop' | null = null;
  private readonly pivotTurn = new PivotTurn();
  private readonly stopTurn = new StopTurn();
  /** Posed on a ladder last frame: the walk starts over when it steps off. */
  private offLadder = false;
  /** The hips as last placed, for a turn to start from. */
  private readonly lastPelvis = new THREE.Vector3(0, BODY.stand, 0);

  constructor() {
    super('live', new THREE.Vector3());
    this.walker = new Walker(new THREE.Vector3(), this.heading);
    this.workings.show(false);
  }

  /** What the Record button keeps of this figure each frame, for unit `id`. */
  motionOf(id: number): MotionSample {
    const floor = this.drive?.floor;
    return {
      id: String(id),
      skeleton: this.figure.lastSkeleton,
      solved: this.figure.solved,
      feet: this.walker.feet,
      floor,
      info: { speed: this.speed, bend: this.bend, bank: this.bank, ladder: this.drive?.ladder ? 1 : 0, turning: this.turnKind ? 1 : 0 },
    };
  }

  /** Set what the unit is doing, then pose it `dt` seconds of play on. */
  step(drive: Drive, dt: number, tune: LabTune): void {
    if (this.fresh || drive.at.distanceTo(this.last) > JUMP) {
      // a new figure, or one that jumped: stand it there, facing its way
      this.heading.copy(drive.facing);
      this.walker = new Walker(drive.at.clone(), this.heading);
      this.teleported = true;
      this.last.copy(drive.at);
      this.speed = 0;
      this.liftNow = drive.lift;
      this.aimNow.copy(drive.aimDir);
      this.bend = 0;
      this.bank = 0;
      this.fresh = false;
      this.turnKind = null;
    }
    if (dt > 0 && this.turnKind) {
      // turning round: the turn sets the heading; keep the speed honest
      const moved = new THREE.Vector3().subVectors(drive.at, this.last).setY(0);
      this.speed += (moved.length() / dt - this.speed) * Math.min(1, dt * 8);
      this.bend = 0;
    } else if (dt > 0) {
      const moved = new THREE.Vector3().subVectors(drive.at, this.last).setY(0);
      // eased, so a stop-start between sim ticks doesn't stutter the gait
      this.speed += (moved.length() / dt - this.speed) * Math.min(1, dt * 8);
      const want = this.speed > STILL_BELOW && moved.lengthSq() > 1e-8 ? moved.normalize() : drive.facing;
      const was = this.heading.clone();
      // turn toward it by an angle, not by blending the two directions: a
      // blend toward the exact opposite way never turns at all, and a unit
      // doubling back walked backwards with its feet left out in front
      const apart = Math.atan2(this.heading.z * want.x - this.heading.x * want.z, this.heading.dot(want));
      this.heading.applyAxisAngle(UP, apart * Math.min(1, dt * TURN_RATE)).setY(0).normalize();
      // the bend: how fast the heading turns over how fast it goes (turning
      // left about up is positive, the bend's centre then on its left)
      const swung = Math.atan2(was.z * this.heading.x - was.x * this.heading.z, was.dot(this.heading));
      // Signed (positive, its centre on the left) and eased as one number, so
      // a bend to the left that turns into one to the right passes through
      // straight, the body tipping over smoothly; kept as a size and a side,
      // the side flipped at once and the hips and chest jumped half a metre
      // sideways in a frame (2026-12-19).
      const bend = this.speed > STILL_BELOW ? Math.sign(swung) * Math.min(BEND_MAX, Math.abs(swung) / dt / this.speed) : 0;
      this.bend += (bend - this.bend) * Math.min(1, dt * BEND_RATE);
    }
    this.last.copy(drive.at);
    if (dt > 0) {
      const ease = Math.min(1, dt * POSTURE_RATE);
      this.crouchNow += (drive.crouch - this.crouchNow) * ease;
      // the whole of the sim's lean: where its rounds leave from and incoming rounds land
      this.leanNow.lerp(drive.lean, ease);
      this.liftNow += (drive.lift - this.liftNow) * Math.min(1, dt * LIFT_RATE);
      this.aimNow.lerp(drive.aimDir, Math.min(1, dt * SWING_RATE)).setY(0);
      if (this.aimNow.lengthSq() < 1e-6) this.aimNow.copy(drive.aimDir);
      this.aimNow.normalize();
    }
    if (drive.gunId !== this.gunId) {
      this.gunId = drive.gunId;
      if (drive.gunId) this.figure.setGun(labGun(drive.gunId).model);
    }
    this.drive = drive;
    this.sinceShot += dt;
    // paused: hold the pose (the springs need time to move)
    if (dt > 0 || this.teleported) this.update(Math.max(dt, 1e-4), tune);
  }

  /** How it was moving (m/s along the ground), for a body that falls. */
  velocity(): THREE.Vector3 {
    return this.heading.clone().multiplyScalar(this.speed);
  }

  /** It died: from here its body falls limp, starting from how it was last
   *  drawn (or standing at `at`, for one never drawn alive). */
  fall(blow: DeathBlow, at: THREE.Vector3, solids: SolidAt): void {
    const from = this.figure.lastSkeleton;
    if (!from) return;
    this.ragdoll = new Ragdoll(from, this.velocity(), blow.push, solids, blow.knock);
    this.lyingAt.copy(at);
  }

  /** Move its limp body on and draw it; a body that was moved is moved with it. */
  lie(at: THREE.Vector3, dt: number): void {
    const ragdoll = this.ragdoll!;
    const moved = at.clone().sub(this.lyingAt).setY(0);
    const shifted = moved.lengthSq() > 1e-6;
    if (shifted) {
      ragdoll.shift(moved);
      this.lyingAt.copy(at);
    }
    if (ragdoll.settled && !shifted && this.drawnAtRest) return;
    ragdoll.step(dt);
    this.figure.drawSkeleton(ragdoll.skeleton());
    this.drawnAtRest = ragdoll.settled;
  }
  private drawnAtRest = false;

  /** It fired: kick and tip the muzzle as the held gun's lab recoil says. */
  fired(): void {
    this.shotPending = true;
  }

  protected targets(dt: number, tune: LabTune): PoseTargets {
    const drive = this.drive!;
    if (drive.ladder) {
      // hand over hand as the lab's ladder does; off it, it stands afresh
      this.offLadder = true;
      // the springs smooth relative to this, so it rises with the climb
      this.root.copy(drive.ladder.foot).addScaledVector(UP, drive.ladder.risen);
      return ladderTargets(drive.ladder.foot, drive.ladder.toWall, drive.ladder.risen, tune.ladder.lean);
    }
    if (this.offLadder) {
      this.offLadder = false;
      this.walker = new Walker(drive.at.clone(), this.heading);
    }
    const ground: Ground = { height: drive.floor, keepIn: drive.keepIn };
    // from the walk's settings to the run's by degrees as the lab's shuttle
    // does, so speeding up or slowing down never snaps from one gait to the
    // other (the sim eases people between speeds, SPEED_RAMP)
    const mix = walkToRun(tune.walk, tune.run, this.speed);
    const g = blendGaits(tune.walk, tune.run, mix);
    const moving = this.speed > STILL_BELOW;
    // The lab's gait at the speed the unit actually goes. The stride shortens
    // as it slows, but going faster than the blended gait's speed quickens the
    // steps rather than lengthening them: stretched up to 1.4 times, a walk's
    // stride at a jog put the feet so far apart that the hips sank deep to
    // reach them, a dip at every start (Chris, 2026-12-16).
    const gait: GaitTune = { ...g, speed: moving ? this.speed : 0, stride: g.stride * Math.min(1, Math.max(0.5, this.speed / g.speed)), crouch: g.crouch + this.crouchNow };
    const at = drive.at.clone().add(this.leanNow);
    this.root.set(at.x, at.y, at.z);
    // `travel` is the way the figure goes; `heading` the way its hips face
    const travel = this.heading;
    const turned = this.turnRound(dt, drive, at, tune);
    // The torso twists at most AIM.twistFree off the hips. A gun aimed further round than
    // that from the way the figure travels turns the hips toward it too, so it walks
    // sideways and, with the gun straight behind, backwards facing it: legs and torso
    // never more than that apart. (Until 2026-12-20
    // the torso turned with the gun alone: a runner firing back over its shoulder had its
    // chest round backwards over running legs; Chris: "their whole body will twist 180
    // degrees backwards, which is not physically possible".) The sim slows such a figure
    // to a sidestep or backpedal (AIM.backpedal, chapter 3).
    const twist = (AIM.twistFree * Math.PI) / 180;
    const gunNow = this.gunId ? labGun(this.gunId) : null;
    const aimedNow = !!gunNow && (drive.reloading ? Math.min(0.5, this.liftNow) : this.liftNow) > 0.75;
    let off = 0;
    if (!turned && aimedNow && moving) {
      const torsoWant = this.aimNow.clone().applyAxisAngle(UP, -(gunNow!.model.stock ? BLADE : BLADE_PISTOL));
      let want = turnTo(travel, torsoWant);
      // past straight behind, keep turning the side the hips already turn
      if (this.hipOff !== 0 && Math.sign(want) !== Math.sign(this.hipOff) && Math.abs(want) > Math.PI - HIP_KEEP) want += 2 * Math.PI * Math.sign(this.hipOff);
      // past the twist the hips come round, slowly at first (a sidestep, the chest still
      // twisted the most), all the way at straight behind, where it backpedals facing the gun
      off = Math.sign(want) * Math.max(0, ((Math.abs(want) - twist) * Math.PI) / (Math.PI - twist));
    }
    this.hipOff = turned ? 0 : this.hipOff + Math.max(-HIP_TURN * dt, Math.min(HIP_TURN * dt, off - this.hipOff));
    const heading = turned || this.hipOff === 0 ? travel : travel.clone().applyAxisAngle(UP, this.hipOff);
    let pelvis: THREE.Vector3;
    if (turned) {
      pelvis = turned.pelvis.clone();
      this.bank = 0;
    } else {
      // round a bend as the lab's Corners loop does: the outside foot set down
      // wider to push off, and the body tipped into it from the feet up
      // `left` points to the left of the way it faces; the bend and the tip
      // into it are signed, positive to the left
      const left = new THREE.Vector3().crossVectors(UP, travel).normalize();
      const plant = outsidePlantFor(tune.corners.plant, gait.speed, Math.abs(this.bend));
      // the feet plan along the sim's way ahead, from where the figure is drawn
      const way = drive.route && gait.speed > 0.01 ? wayAlong([at.clone().setY(0), ...drive.route]) : undefined;
      pelvis = this.walker.update(dt, at.clone(), heading, gait, ground, 0, plant > 0 ? left.clone().multiplyScalar(-Math.sign(this.bend)) : undefined, plant, way, travel);
      this.bank = easeBank(this.bank, g.lean, gait.speed, this.bend, dt, tune.corners);
      pelvis.addScaledVector(left, (pelvis.y - at.y) * Math.tan(this.bank));
    }
    this.lastPelvis.copy(pelvis);
    const gun = this.gunId ? labGun(this.gunId) : null;
    const long = gun?.model.stock ?? false;
    // how far the gun is up: `low` 0 put away to 1 at a low ready, `up` 0 low
    // to 1 aimed; reloading it comes down to the low ready
    const lift = drive.reloading ? Math.min(0.5, this.liftNow) : this.liftNow;
    const low = Math.min(1, lift * 2);
    const up = gun ? Math.max(0, Math.min(1, lift * 2 - 1)) : 0;
    // the upper body turns with the gun once it is mostly up, else faces the way it goes
    const aimFlat = up > 0.5 ? this.aimNow.clone() : null;
    const look = aimFlat ?? heading;
    const body = gun && aimFlat ? look.clone().applyAxisAngle(UP, -(long ? BLADE : BLADE_PISTOL)) : look.clone();
    // never twisted more than AIM.twistFree off the hips (above)
    const twisted = turnTo(heading, body);
    if (Math.abs(twisted) > twist) body.copy(heading).applyAxisAngle(UP, Math.sign(twisted) * twist);
    const right = new THREE.Vector3().crossVectors(body, UP).normalize();
    const lean = gun && aimFlat ? 0.04 * tune.shoot.lean + 0.02 * this.speed : g.lean * (0.04 + 0.035 * this.speed);
    // turning round, the turn's own lean and twist unless the gun is up
    const [chest, head] = turned && !aimFlat ? [turned.chest.clone(), turned.head.clone()] : torso(pelvis, body, right, lean, this.bank * new THREE.Vector3().crossVectors(UP, heading).normalize().dot(right));
    const base: PoseTargets = {
      pelvis,
      chest,
      head,
      facing: heading,
      // the chest twisted toward the gun, never more than AIM.twistFree off the hips
      chestFacing: body,
      footL: this.walker.feet[0].at.clone(),
      footR: this.walker.feet[1].at.clone(),
      footPitchL: this.walker.feet[0].pitch,
      footPitchR: this.walker.feet[1].pitch,
      handL: new THREE.Vector3(),
      handR: new THREE.Vector3(),
    };
    if (!gun) return { ...base, ...(turned ? { handL: turned.handL, handR: turned.handR } : this.swingingArms(chest, heading, right, mix, tune)) };

    const settings = tune.shoot.guns[gun.id] ?? gun.defaults;
    if (this.shotPending) {
      this.shotPending = false;
      this.sinceShot = 0;
      const back = (aimFlat ?? heading).clone().multiplyScalar(-settings.kickBack);
      if (long) this.kick(new THREE.Vector3(), back);
      else this.kick(back, back.clone().multiplyScalar(0.15));
    }
    // each shot's quick muzzle rise, peaking 60 ms after it
    const t = this.sinceShot / 0.06;
    const rise = THREE.MathUtils.degToRad(settings.muzzleRise) * t * Math.exp(1 - t);
    const shoulderR = chest.clone().addScaledVector(right, BODY.shoulderHalf);
    const elbowPoleR = chest.clone().addScaledVector(right, 0.7).add(new THREE.Vector3(0, -0.6, 0));
    const elbowPoleL = chest.clone().addScaledVector(right, -0.4).add(new THREE.Vector3(0, -0.8, 0));
    // carried at a low ready: in front, pointing ahead and down; reloading,
    // the support hand goes to the magazine
    const lowAim = heading.clone().addScaledVector(UP, -0.7).normalize();
    const lowGrip = chest.clone().addScaledVector(heading, 0.24).addScaledVector(right, 0.08).addScaledVector(UP, -0.26);
    const magAt = new THREE.Vector3(...gun.model.mag.at);
    const lowSupport = drive.reloading
      ? lowGrip.clone().addScaledVector(lowAim, magAt.z).addScaledVector(UP, magAt.y - 0.1)
      : long
        ? lowGrip.clone().addScaledVector(lowAim, gun.model.foregrip)
        : lowGrip.clone().addScaledVector(right, -0.05).addScaledVector(UP, -0.02);
    let grip = lowGrip;
    let support = lowSupport;
    let aim = lowAim;
    if (low < 1) {
      // put away: a pistol at the right hip, a long gun hanging muzzle down
      // at the right side on its sling; the free hand swings with the walk
      const awayAim = long ? UP.clone().negate().addScaledVector(heading, -0.15).normalize() : UP.clone().negate().addScaledVector(heading, 0.1).normalize();
      const awayGrip = chest
        .clone()
        .addScaledVector(right, BODY.shoulderHalf + 0.03)
        .addScaledVector(UP, long ? -0.32 : -0.48)
        .addScaledVector(heading, long ? 0.02 : -0.03);
      const free = this.swingingArms(chest, heading, right, mix, tune).handL;
      grip = awayGrip.lerp(lowGrip, low);
      support = free.lerp(lowSupport, low);
      aim = awayAim.lerp(lowAim, low).normalize();
    }
    if (up > 0) {
      // aimed: where the sim's gun points, pitched to the target's chest (level
      // with none), plus each shot's muzzle rise
      const heldOut = chest.clone().addScaledVector(look, 0.46).addScaledVector(UP, 0.1);
      const from = long ? shoulderR : heldOut;
      const toward = this.aimNow;
      let run = 10;
      let rise0 = AIM_HEIGHT + at.y - from.y;
      if (drive.aimAt) {
        run = Math.max(0.5, Math.hypot(drive.aimAt.x - from.x, drive.aimAt.z - from.z));
        rise0 = drive.aimAt.y - from.y;
      }
      const upAim = new THREE.Vector3(toward.x * run, rise0, toward.z * run).normalize();
      upAim.y += Math.tan(rise);
      upAim.normalize();
      const upGrip = long ? seatedGrip(shoulderR, right, upAim) : heldOut;
      const upSupport = long ? upGrip.clone().addScaledVector(upAim, gun.model.foregrip) : upGrip.clone().addScaledVector(right, -0.04).add(new THREE.Vector3(0, -0.03, 0));
      grip = grip.clone().lerp(upGrip, up);
      support = support.clone().lerp(upSupport, up);
      aim = aim.clone().lerp(upAim, up).normalize();
    }
    return { ...base, handR: grip, handL: support, aim, seated: long ? up : 0, magIn: !drive.reloading, elbowPoleR, elbowPoleL };
  }

  /**
   * Turning round as the sim has it standing to turn (TURNS.pivotOver): on
   * the ground, a runner pivots on a planted foot (the lab's Shuttle run
   * settings, timed to the sim's TURNS.pivotTicks) and a walker steps round
   * (the lab's stop turn), as the lab's Corners and Shuttle run figures do.
   * The pose this frame, or null when not turning (on a roof or stairs it
   * just turns as it stands).
   */
  private turnRound(dt: number, drive: Drive, at: THREE.Vector3, tune: LabTune): PoseTargets | null {
    if (!this.turnKind && drive.turning && Math.abs(at.y) < 0.01) {
      const out = drive.turning.out;
      const angle = Math.atan2(this.heading.z * out.x - this.heading.x * out.z, this.heading.dot(out));
      if (drive.turning.pivot) {
        this.turnKind = 'pivot';
        // turned nearly about, it turns toward the foot that is down, as at the shuttle's ends
        this.pivotTurn.start(this.walker, this.lastPelvis, this.speed, this.heading, Math.abs(angle) > 2.9 ? null : angle, this.pivotTune(tune), 0, tune.run.crouch);
      } else {
        this.turnKind = 'stop';
        this.stopTurn.start(this.walker, this.lastPelvis, this.heading, angle >= 0 ? 1 : -1);
      }
    }
    if (!this.turnKind) return null;
    const pivot = this.turnKind === 'pivot';
    const pose = pivot ? this.pivotTurn.update(dt, this.walker, tune.run, this.pivotTune(tune)) : this.stopTurn.update(dt, this.walker, tune.walk);
    this.heading.copy(pose.facing).setY(0).normalize();
    if (pivot ? this.pivotTurn.done : this.stopTurn.done) {
      if (pivot) this.pivotTurn.finish(this.walker);
      else this.stopTurn.finish(this.walker);
      this.turnKind = null;
      // the run off eases out of the turn's lean and low hips
      this.easeInto(pivot ? tune.shuttle.ease : STEP_ROUND_EASE);
    }
    return pose;
  }

  /** The lab's Shuttle run pivot settings, over the sim's pivot time. */
  private pivotTune(tune: LabTune): typeof tune.shuttle {
    return { ...tune.shuttle, pivot: TURNS.pivotTicks / TICK_HZ };
  }

  /** Unarmed: the arms swing opposite the legs, as on the lab's loops. */
  private swingingArms(chest: THREE.Vector3, heading: THREE.Vector3, right: THREE.Vector3, mix: number, tune: LabTune): { handL: THREE.Vector3; handR: THREE.Vector3 } {
    const g = blendGaits(tune.walk, tune.run, mix);
    const theta = 2 * Math.PI * (this.walker.phase - (1 - g.duty));
    const swing = this.speed > STILL_BELOW ? g.armSwing * (0.2 + 0.04 * mix) : 0;
    const shape = blendGaits({ drop: 0.56, ahead: 0, rise: 0.02, cup: 0.05 }, { drop: 0.4, ahead: 0.12, rise: 0.14, cup: 0.05 }, mix);
    const hand = (side: number, angle: number): THREE.Vector3 => {
      const f = swing ? -Math.cos(angle) : 0;
      const up = shape.rise * f * g.armSwing + shape.cup * f * f;
      return chest
        .clone()
        .addScaledVector(right, side * (BODY.shoulderHalf + 0.04))
        .addScaledVector(UP, -shape.drop + up)
        .addScaledVector(heading, (swing ? shape.ahead : 0) + swing * f);
    };
    return { handL: hand(-1, theta), handR: hand(1, theta + Math.PI) };
  }

  /** Free its meshes. */
  dispose(): void {
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      }
    });
  }
}

/** The animated figures in the scene, one per unit drawn that way. */
export class LiveFigures {
  private readonly figures = new Map<number, LiveFigure>();
  private readonly scene: THREE.Scene;
  private tune: LabTune = loadTune();
  /** The last sim tick whose shots were read. */
  private shotsTick = -1;
  private chosen = new Set<number>();
  private used = new Set<number>();
  /** Bodies laid out this frame (died out of view). */
  private laidOut = 0;
  /** Each fallen body's points once it lay still, and where its unit lay,
   *  so a body that leaves the drawn set and comes back lies the same way. */
  private readonly atRest = new Map<number, { points: Skeleton; at: THREE.Vector3 }>();

  /** The last 10 seconds of the drawn figures, for the Record button. */
  readonly recorder = new MotionRecorder();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  /** Keep this frame of the living figures (not bodies) for the Record
   *  button: `dt` seconds of play, drawn `alpha` of the way from `tick` to the
   *  next. Nothing while paused. */
  record(dt: number, tick: number, alpha: number): void {
    if (dt <= 0) return;
    const samples: MotionSample[] = [];
    for (const [id, figure] of this.figures) if (!figure.ragdoll) samples.push(figure.motionOf(id));
    this.recorder.record(dt, samples, { tick, alpha });
  }

  /** Pick which units are drawn this way this frame: of the living, agents
   *  first, then the nearest to (x, z) in scene metres; of the dead, the
   *  nearest. */
  choose(world: World, shown: (unit: Unit) => boolean, x: number, z: number): Set<number> {
    const away = (unit: Unit): number => (unit.x / 1000 - x) ** 2 + (unit.y / 1000 - z) ** 2;
    const living = world.units.filter((unit) => unit.hp > 0 && shown(unit));
    living.sort((a, b) => {
      if ((a.kind === AGENT) !== (b.kind === AGENT)) return a.kind === AGENT ? -1 : 1;
      return away(a) - away(b);
    });
    const dead = world.units.filter((unit) => unit.hp <= 0 && shown(unit));
    dead.sort((a, b) => away(a) - away(b));
    this.chosen = new Set([...living.slice(0, MAX_LIVE), ...dead.slice(0, MAX_BODIES)].map((unit) => unit.id));
    this.used = new Set();
    this.laidOut = 0;
    return this.chosen;
  }

  /** Pose this unit's figure; true if it is drawn this way. */
  drive(world: World, unit: Unit, pose: UnitPose, dt: number, colour: number, emissive: number): boolean {
    if (!this.chosen.has(unit.id)) return false;
    let figure = this.figures.get(unit.id);
    const map = world.map;
    const layer = unit.layer;
    // on a fire escape the step under each foot; on a ladder it hangs there
    const climber = pose.climber;
    // the tile the figure is drawn on: a foot lands only where it could step from there
    const own = Math.min(map.h - 1, Math.max(0, Math.floor(pose.z))) * map.w + Math.min(map.w - 1, Math.max(0, Math.floor(pose.x)));
    const floor = climber ? (fx: number, fz: number): number => climberFloor(map, climber, fx, fz) : (fx: number, fz: number): number => (layer || map.ground ? footY(map, layer, fx * 1000, fz * 1000, own) : 0);
    const keepIn =
      climber || layer || !map.ground
        ? undefined
        : (foot: THREE.Vector3): void => {
            const [x, y] = footSpot(map, foot.x * 1000, foot.z * 1000, own);
            foot.x = x / 1000;
            foot.z = y / 1000;
          };
    const at = new THREE.Vector3(pose.x, pose.floor, pose.z);
    // a body lies where the sim has it, not where the smoothing has got to:
    // a car's hit puts the unit metres aside at once, and the body is thrown
    // there rather than slid
    if (unit.hp <= 0) return this.driveBody(world, unit, figure, at.set(unit.x / 1000, pose.floor, unit.y / 1000), floor, dt, colour, pose.yaw);
    if (figure?.ragdoll) {
      // alive again (or another unit with its id): start over
      this.drop(unit.id, figure);
      figure = undefined;
    }
    if (!figure) figure = this.add(unit);
    this.used.add(unit.id);
    figure.figure.setColour(colour, emissive);
    const target = unit.target ? world.units.find((other) => other.id === unit.target && other.hp > 0) : undefined;
    figure.step(
      {
        at,
        facing: new THREE.Vector3(Math.sin(pose.yaw), 0, Math.cos(pose.yaw)),
        aimAt: target ? new THREE.Vector3(target.x / 1000, (target.layer ? standY(map, target.layer, target.x, target.y) : 0) + AIM_HEIGHT, target.y / 1000) : null,
        lift: liftOf(unit),
        aimDir: unit.aimX || unit.aimY ? new THREE.Vector3(unit.aimX, 0, unit.aimY).normalize() : new THREE.Vector3(Math.sin(pose.yaw), 0, Math.cos(pose.yaw)),
        gunId: unit.weapon >= 0 ? (WEAPONS[unit.weapon]?.id ?? null) : null,
        reloading: unit.reloading > 0,
        floor,
        keepIn,
        crouch: target ? crouchOver(map, unit, target) : 0,
        lean: unit.outUntil > world.tick ? new THREE.Vector3(unit.outX / 1000, 0, unit.outY / 1000) : ZERO,
        turning: turningOf(unit),
        route: climber || unit.turn !== 0 || unit.pathIdx >= unit.path.length ? undefined : pointsOf(routeAhead(map, unit, ROUTE_AHEAD)),
        ladder: climber && climber.mode === 'ladder' ? { foot: new THREE.Vector3(climber.ladderX, climber.ground, climber.ladderZ), toWall: new THREE.Vector3(climber.wx, 0, climber.wz), risen: climber.risen } : null,
      },
      dt,
      this.tune,
    );
    return true;
  }

  /** A dead unit: its figure falls limp the moment it dies, pushed by the
   *  shot that killed it; a body that died out of view is laid out at once
   *  (a few a frame; false until its turn, so it stays a box till then). */
  private driveBody(world: World, unit: Unit, existing: LiveFigure | undefined, at: THREE.Vector3, floor: (x: number, z: number) => number, dt: number, colour: number, yaw: number): boolean {
    let figure = existing;
    const solids = mapSolids(world.map);
    if (!figure || (!figure.ragdoll && !figure.figure.lastSkeleton)) {
      const rest = this.atRest.get(unit.id);
      if (!rest && this.laidOut >= LAY_OUT_PER_FRAME) return false;
      figure = figure ?? this.add(unit);
      if (rest) {
        figure.figure.drawSkeleton(rest.points);
        figure.fall(NO_BLOW, rest.at, solids);
        figure.ragdoll!.settled = true;
      } else {
        // never drawn alive: stand it where it lies, then let it fall
        this.laidOut++;
        const facing = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
        figure.step({ at, facing, aimAt: null, lift: 0.5, aimDir: facing, gunId: null, reloading: false, floor, crouch: 0, lean: ZERO }, 0, this.tune);
        const turn = ((unit.id * 2654435761) % 360) * (Math.PI / 180);
        figure.fall({ push: facing.clone().applyAxisAngle(UP, turn).multiplyScalar(UNSEEN_PUSH), knock: new THREE.Vector3() }, at, solids);
        figure.ragdoll!.settle();
      }
    } else if (!figure.ragdoll) figure.fall(deathBlow(world, unit, figure.figure.lastSkeleton?.pelvis ?? at), at, solids);
    this.used.add(unit.id);
    figure.figure.setColour(colour, 0);
    figure.lie(at, dt);
    if (figure.ragdoll!.settled && !this.atRest.has(unit.id)) this.atRest.set(unit.id, { points: figure.ragdoll!.skeleton(), at: figure.lyingAt.clone() });
    return true;
  }

  /** A new figure for this unit, in the scene: a combatant's built to the
   *  lab's Body shape. */
  private add(unit: Unit): LiveFigure {
    const figure = new LiveFigure();
    figure.figure.showJoints(false);
    if (isCombatant(unit)) {
      figure.shaped = true;
      figure.figure.setShape(this.tune.shape);
    }
    this.figures.set(unit.id, figure);
    this.scene.add(figure.group);
    return figure;
  }

  private drop(id: number, figure: LiveFigure): void {
    this.scene.remove(figure.group);
    figure.dispose();
    this.figures.delete(id);
  }

  /** After the units: kick the figures that fired since last time, and drop
   *  figures no longer drawn this way. */
  finish(world: World): void {
    for (const shot of world.shots) {
      if (shot.tick <= this.shotsTick) continue;
      this.figures.get(shot.from)?.fired();
    }
    for (const shot of world.shots) this.shotsTick = Math.max(this.shotsTick, shot.tick);
    for (const [id, figure] of this.figures) if (!this.used.has(id)) this.drop(id, figure);
  }

  /** Where this unit's drawn gun points from: the tip of its barrel and the
   *  way the barrel points, in scene metres, as posed this frame (recoil and
   *  all); undefined if it isn't drawn as a figure, is dead or has no gun
   *  showing. The game's muzzle flash and tracers start here, so they leave
   *  the end of the gun as drawn, not a guessed point on the body. */
  muzzleOf(id: number): { at: THREE.Vector3; along: THREE.Vector3 } | undefined {
    const figure = this.figures.get(id);
    if (!figure || figure.ragdoll) return undefined;
    const muzzle = figure.figure.muzzle();
    if (!muzzle) return undefined;
    const space = figure.figure.group;
    space.updateWorldMatrix(true, false);
    muzzle.at.applyMatrix4(space.matrixWorld);
    muzzle.along.transformDirection(space.matrixWorld);
    return muzzle;
  }

  /** Read the lab's saved settings again (after the lab closes). */
  reloadTune(): void {
    this.tune = loadTune();
    for (const figure of this.figures.values()) if (figure.shaped) figure.figure.setShape(this.tune.shape);
  }

  /** Remove every figure (a new world). */
  clear(): void {
    for (const figure of this.figures.values()) {
      this.scene.remove(figure.group);
      figure.dispose();
    }
    this.figures.clear();
    this.atRest.clear();
    this.shotsTick = -1;
  }
}

/** What a body falls with: a shot's push on the upper body and a car's
 *  knock mostly on the legs (m/s). */
interface DeathBlow {
  push: THREE.Vector3;
  knock: THREE.Vector3;
}
const NO_BLOW: DeathBlow = { push: new THREE.Vector3(), knock: new THREE.Vector3() };

/** A car's knock: this share of the car's speed along the way it drives,
 *  and this speed (m/s) toward where the sim threw the person, to one side. */
const CAR_CARRY = 0.6;
const CAR_THROW = 2.5;
/** A driven car this close (m) to where someone died with no shot on them
 *  ran them down. */
const CAR_NEAR = 4;

/** How this unit was killed, for how its body falls: the latest hit on it
 *  still in the shot list pushes it away from the shooter, harder for a
 *  harder-hitting gun; with no shot, a driven car close by knocked it down
 *  (the sim's run-over throws the person aside, toward `at` from `from`,
 *  where it was last drawn). Neither (a blast): it just drops. */
function deathBlow(world: World, unit: Unit, from: THREE.Vector3): DeathBlow {
  let shot: World['shots'][number] | undefined;
  for (const s of world.shots) if (s.to === unit.id && s.hit && (!shot || s.tick >= shot.tick)) shot = s;
  if (shot) {
    const away = new THREE.Vector3(shot.x1 - shot.x0, 0, shot.y1 - shot.y0);
    if (away.lengthSq() < 1) return NO_BLOW;
    const damage = WEAPONS[shot.weapon]?.damage ?? 0;
    return { push: away.normalize().multiplyScalar(DEATH_PUSH.base + DEATH_PUSH.perDamage * damage), knock: new THREE.Vector3() };
  }
  let car: Vehicle | undefined;
  let nearest = CAR_NEAR;
  for (const c of world.vehicles) {
    if (c.mode !== DRIVEN || c.speed <= 0) continue;
    const away = Math.hypot(c.x / 1000 - from.x, c.y / 1000 - from.z);
    if (away < nearest) {
      nearest = away;
      car = c;
    }
  }
  if (!car) return NO_BLOW;
  const carSpeed = (car.speed * TICK_HZ) / 1000;
  const knock = new THREE.Vector3(car.fx / ONE, 0, car.fy / ONE).multiplyScalar(carSpeed * CAR_CARRY);
  const aside = new THREE.Vector3(unit.x / 1000 - from.x, 0, unit.y / 1000 - from.z);
  if (aside.lengthSq() > 1e-4) knock.addScaledVector(aside.normalize(), CAR_THROW);
  return { push: new THREE.Vector3(), knock };
}

/** How far to lower the hips (m) for a unit firing at `target` over the
 *  crate or low wall it is tucked behind (the sim gives it half cover
 *  against its target and it is standing still), so the gun clears the top;
 *  0 when it isn't, or the cover is too tall to fire over crouched (a car). */
function crouchOver(map: World['map'], unit: Unit, target: Unit): number {
  if (unit.cover !== 1 || unit.moving || unit.layer || unit.ride) return 0;
  const top = lowCoverTop(map, tileOf(unit.x), tileOf(unit.y), tileOf(target.x), tileOf(target.y));
  if (!top) return 0;
  const drop = Math.min(CROUCH_MOST, GUN_HEIGHT - (top / 10 + GUN_CLEARS));
  return drop >= CROUCH_LEAST ? drop : 0;
}

/** Height (decimetres) of the tallest crate, low wall or parked car beside
 *  tile (tx, ty) on the side toward tile (sx, sy): the tiles the sim's cover
 *  looks at (cover.ts coverAgainst). 0 if none. */
function lowCoverTop(map: World['map'], tx: number, ty: number, sx: number, sy: number): number {
  const dx = sx - tx;
  const dy = sy - ty;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const stx = ax * 2 >= ay ? Math.sign(dx) : 0;
  const sty = ay * 2 >= ax ? Math.sign(dy) : 0;
  let top = 0;
  for (const [x, y] of [
    [tx + stx, ty + sty],
    [tx + stx, ty],
    [tx, ty + sty],
  ]) {
    if ((x === tx && y === ty) || x < 0 || y < 0 || x >= map.w || y >= map.h) continue;
    const i = y * map.w + x;
    if (map.blocked[i] && map.low && map.low[i]) top = Math.max(top, map.height[i]);
  }
  return top;
}
