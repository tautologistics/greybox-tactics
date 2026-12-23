// SPDX-License-Identifier: Apache-2.0
// Foot placement for walking and running: each foot stays planted on the
// ground until its turn to step (the heel peeling up over the toes at the end),
// then swings round a loop drawn relative to the hips (heel up behind, through
// under the body, out ahead and back down) to a spot ahead of where the body
// will be. The body's height bobs with the steps and rises or sinks with the
// ground under the feet, so stairs need no special motion.

import * as THREE from 'three';
import { BODY, FOOT, footPoint } from './figure.ts';
import { flightStride, placeFoot } from './footing.ts';

/** The hips over the feet (Walker.update): how long (s) the planted feet's
 *  place is averaged over, how far on of the hips it may lie before the hips
 *  follow it, and the most they are carried on after it (m). */
const SUPPORT_EASE = 0.5;
const SUPPORT_SLACK = 0.1;
const SUPPORT_MOST = 0.35;

/** The whole foot (heel to toe, going `way`) on floor of one height at `at`:
 *  a swinging foot follows the body round a bend only while it stays so, and
 *  is never slid off the step it was set on (2026-12-20). */
function wholeOn(ground: Ground, at: THREE.Vector3, way: THREE.Vector3): boolean {
  for (const s of [-FOOT.heel, FOOT.toe]) if (Math.abs(ground.height(at.x + way.x * s, at.z + way.z * s) - at.y) > 1e-3) return false;
  return true;
}

/** Share of a steady stride's trail (how far behind the hips a foot is as it
 *  lifts) the hips must be past a planted foot before it may lift (update). */
const LIFT_PAST = 0.5;
/** The most (m) the floor may differ from a standing foot's for it to slide
 *  there as the feet settle under a figure standing still. */
const SETTLE_STEP = 0.03;
/** The shortest time, in seconds, a foot's swing may take however far the
 *  step cycle is hurried (catching up with the body). */
const SWING_LEAST = 0.15;

/** The floor a walker treads on. */
export interface Ground {
  /** Floor height at a point. */
  height(x: number, z: number): number;
  /** Move a planned footfall to a sensible spot (the middle of a stair tread,
   *  not the one the other foot stands on). */
  snap?(foot: THREE.Vector3, heading: THREE.Vector3, other: THREE.Vector3): void;
  /** A smooth line up or down a flight where the floor steps: the station
   *  moves its springs' frame along it (the hips themselves are carried from
   *  the feet, Walker.update). */
  bodyHeight?(x: number, z: number): number;
  /** Move a planned footfall (on the ground, changed in place) to the nearest
   *  spot the walker could stand on from where it is: not beside a stair's
   *  tread in the air, nor up on a wall. */
  keepIn?(foot: THREE.Vector3): void;
}

/** How a walker moves, from the lab's sliders and the station. */
export interface GaitTune {
  /** Metres per second along the path. */
  speed: number;
  /** Length of one step (one foot's swing), metres. */
  stride: number;
  /** Share of a step cycle each foot spends on the ground: above 0.5 walks
   *  (both feet down for a moment), below 0.5 runs (both off the ground). */
  duty: number;
  /** How high a swinging foot lifts, metres. */
  lift: number;
  /** How far the pelvis rises and falls each step, metres. */
  bob: number;
  /** How high and far back the heel comes up just after the foot leaves the
   *  ground, as a share of the lift: 0 lifts straight up, 1 kicks the heel up
   *  behind as runners do. */
  kick: number;
  /** How far the foot reaches out ahead before it comes down, as a share of
   *  one step. */
  reach: number;
  /** How far the pelvis sits below standing height, metres: bent knees. */
  crouch: number;
  /** How far behind the hips the foot circles as it comes up, before coming
   *  through, as a multiple of the designed amount (1). 0 brings it straight
   *  forward under an arch. */
  footLoop: number;
  /** How far ahead of the middle of the planted foot's stance the hips are
   *  carried, metres: feet land this much closer, so the body is over or ahead
   *  of the foot that bears it. */
  hipLead: number;
}

interface Foot {
  planted: THREE.Vector3;
  /** 0 to 1 through the current stance while planted. */
  stance: number;
  from: THREE.Vector3;
  /** Where the current swing will land, chosen at lift-off. */
  target: THREE.Vector3;
  swinging: boolean;
  /** Where the foot is drawn this frame (the ground under the ankle). */
  at: THREE.Vector3;
  /** At lift-off, where the foot was from the body's ground point. */
  fromRel: THREE.Vector3;
  /** Heel raised this many radians (negative: toe raised). */
  pitch: number;
  /** The heel's raise at lift-off, to carry on smoothly into the swing. */
  fromPitch: number;
  /** The floor height the foot left from (its ankle may be higher, the heel
   *  having peeled up). */
  fromFloor: number;
  /** The heel's raise as this foot came down (negative: toe up), rolled flat
   *  early in the stance. */
  landPitch: number;
  /** How far ahead of the body (along its heading) this foot came down, at
   *  the start of its stance: with where it is now, how much ground the body
   *  has covered over it. NaN when a turn handed it over and it is not known. */
  landAhead: number;
  /** How far this swing's landing was moved along the heading from where
   *  the stride put it, to sit well on a tread or step (placeFoot). */
  nudge: number;
  /** How far through the cycle's swing share this foot's swing began (0 on a
   *  steady stride; more when the body set off with the cycle part way
   *  through a swing): the swing is drawn from where the foot was, over what
   *  is left of it (Walker.swingShare). */
  swingFrom: number;
}

/** Where the body will be (on the ground) after going `d` metres more along
 *  its way: the route it is following, round any turns in it. */
export type Way = (d: number) => THREE.Vector3;

/** A way along a line of points on the ground (x and z used), held at the
 *  last point past its end. */
export function wayAlong(points: THREE.Vector3[]): Way {
  return (d: number): THREE.Vector3 => {
    let left = Math.max(0, d);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (left <= len && len > 1e-9) return new THREE.Vector3(a.x + ((b.x - a.x) * left) / len, a.y, a.z + ((b.z - a.z) * left) / len);
      left -= len;
    }
    return points[points.length - 1].clone();
  };
}

/** The most the hips sink to let a leg reach its foot (m). */
const DROP_MOST = 0.45;

/** The most a foot steps up or down from the floor under the body (m). */
const STEP_MOST = 1;

/** Least distance (m) a swinging ankle comes to its hip. */
const FOLD = 0.36;

/** Least distance (m) from a hip to the ankle of a foot it stands on (the motion
 *  audit calls a planted leg under 0.45 folded), and the most (m) the hips are
 *  carried on ahead of where they'd be to keep it (Walker.update, No planted
 *  leg folded). */
const PLANTED_FOLD = 0.48;
const FOLD_LEAD_MOST = 0.3;
/** How fast (m/s) the hips are carried on, or come back, for that. */
const FOLD_LEAD_RATE = 2.5;

/** How far the heel has come up by the moment the foot leaves the ground. */
const TOE_OFF = 0.5;
/** Share of the stance, from its end, over which the heel peels up. */
const HEEL_PEEL = 0.35;

const UP = new THREE.Vector3(0, 1, 0);

/** Steps two feet under a body that moves along a path. */
export class Walker {
  /** Step cycles done; each foot swings once per cycle. */
  phase = 0;
  /** The floor the body was last carried from: between the floors the feet
   *  stand on (see update). */
  bodyFloor = 0;
  /** The hips' height and the floor line last frame, for how fast they rise. */
  private lastHips = -Infinity;
  /** How far on (m, along the way it goes) the planted feet have lately been
   *  from the body, averaged over about a step (SUPPORT_EASE). */
  private support = 0;
  /** It stood still last frame (setting off now, Foot.swingFrom). */
  private stood = true;
  /** How far on (m) the hips are carried to keep a planted leg from folding (update). */
  private foldLead = 0;
  private lastFloor = 0;
  readonly feet: [Foot, Foot];

  /** Standing at `start` facing `heading`, each foot on `floor` where given
   *  (else at the start's height): a figure put on a stair stands on its steps. */
  constructor(start: THREE.Vector3, heading: THREE.Vector3, floor?: (x: number, z: number) => number) {
    const right = new THREE.Vector3().crossVectors(heading, UP).normalize();
    const make = (side: number): Foot => {
      const at = start.clone().addScaledVector(right, side * BODY.hipHalf);
      if (floor) at.y = floor(at.x, at.z);
      return { planted: at.clone(), stance: 0.5, from: at.clone(), target: at.clone(), swinging: false, at, fromRel: new THREE.Vector3(), pitch: 0, fromPitch: 0, fromFloor: at.y, landPitch: 0, landAhead: 0, nudge: 0, swingFrom: 0 };
    };
    this.feet = [make(-1), make(1)];
  }

  /** Move the feet for a body at `body` (on the ground) heading `heading`, and
   *  return the pelvis position to use, carried `lead` metres ahead of the
   *  body (the feet still land from the body). On a bend, `outward` (a unit
   *  vector away from the bend's centre) and `plant` set the foot on the
   *  outside of the turn down `plant` metres wider, to push off into it. */
  update(dt: number, body: THREE.Vector3, heading: THREE.Vector3, tune: GaitTune, ground: Ground, lead = 0, outward?: THREE.Vector3, plant = 0, way?: Way, travel?: THREE.Vector3): THREE.Vector3 {
    // The way the body travels, which the steps follow, and the way the hips face
    // (`heading`), which the feet are set either side of. They differ when the hips turn
    // toward a gun aimed well off the way it goes: walking sideways or backwards, keeping
    // up the fire (Chris, 2026-12-20: "being able to walk backwards or kind of trot
    // backwards a little bit"). Left out, the body goes the way it faces.
    const go = travel ?? heading;
    // the hips' turn off the way of travel, kept as the body comes round a bend
    const faceOff = Math.atan2(go.x * heading.z - go.z * heading.x, go.x * heading.x + go.z * heading.z);
    // Where the body will be, `d` metres on: along the way it will go when
    // that is given (in play, the sim's route round its turns), so a foot
    // comes down where the body will be after a turn and not where it would
    // be had it gone straight on. Running down a flight that turns a corner
    // round a building, a foot planned straight ahead came down on the roof
    // beyond, 3 m up (Chris's recording, 2026-12-19).
    const along: Way = way ?? ((d: number) => body.clone().addScaledVector(go, d));
    const dirAt = (d: number): THREE.Vector3 => {
      const a = along(Math.max(0, d - 0.15));
      const b = along(d + 0.15);
      const v = new THREE.Vector3(b.x - a.x, 0, b.z - a.z);
      return v.lengthSq() < 1e-8 ? go.clone() : v.normalize();
    };
    // On a flight of treads, on a floor that doesn't place feet itself, the
    // steps keep time with the treads: the stride becomes a whole number of
    // them (flightStride), so each foot comes down near the middle of one
    // and placeFoot only has to set it there.
    if (!ground.snap && tune.speed > 0.01) {
      const onFlight = flightStride(ground.height, body, go, tune.stride, tune.speed);
      if (onFlight !== undefined) tune = { ...tune, stride: onFlight };
    }
    const cycleLength = Math.max(0.2, tune.stride * 2);
    const phaseBefore = this.phase;
    this.phase += (tune.speed * dt) / cycleLength;
    const right = new THREE.Vector3().crossVectors(heading, UP).normalize();
    const swing = 1 - tune.duty;
    // Speeding up from a stop, the steps were timed from this moment's speed
    // while the body went on getting faster, so a planted foot was left
    // further and further behind until only a deep knee bend reached it, a dip
    // at every start (Chris, 2026-12-16). So the step cycle never falls
    // behind the ground covered: a planted foot is at least as far through its
    // stance as the body has gone past it, and leaves the ground once the body
    // has gone a whole stance past it, or once it is as far behind the body
    // as a foot leaves the ground in a steady stride, whichever comes first,
    // so a figure getting faster quickens its steps. (Until 2026-12-18 a
    // whole stance was taken as half the ground a stance covers, so every
    // foot left half way through its stance and runners in play took steps
    // of about 1 m where their stride is 1.4 m.) Not on stairs (a ground that
    // snaps footfalls to treads), where the steps follow the treads instead.
    if (tune.speed > 0.01 && !ground.snap) {
      const planned = Math.max(0.05, 2 * tune.stride * tune.duty);
      const trail = Math.max(0.05, tune.stride * tune.duty + tune.hipLead);
      this.feet.forEach((foot, i) => {
        if (foot.swinging) return;
        const local = (((this.phase + i * 0.5) % 1) + 1) % 1;
        if (local < swing) return;
        // a foot handed over by a turn (landAhead unknown, NaN) counts as just
        // landed where it stands: it was set down facing another way, and its
        // old landing distance read as a stance long over, jumping the cycle
        // so the other foot swung first and the hips dropped 4 cm (2026-12-16)
        if (Number.isNaN(foot.landAhead)) foot.landAhead = (foot.planted.x - body.x) * go.x + (foot.planted.z - body.z) * go.z;
        const share = (local - swing) / tune.duty;
        const covered = foot.landAhead - (foot.planted.x - body.x) * go.x - (foot.planted.z - body.z) * go.z;
        const behind = -((foot.planted.x - body.x) * go.x + (foot.planted.z - body.z) * go.z);
        const need = Math.min(1, Math.max(covered / planned, behind / trail));
        // at most twice the frame's own step, so the other foot, in the air,
        // is never thrown through its swing in a frame or two (it landed a
        // stride away at once, the leg left 0.5 m short, where a flight's
        // shorter stride began as the figure set off down it)
        if (need > share) this.phase += Math.min((need - share) * tune.duty, (2 * tune.speed * dt) / cycleLength);
      });
    }
    // However the cycle is hurried, a swing never takes less than SWING_LEAST:
    // the cycle runs no faster than a swing's share of it per SWING_LEAST. A
    // foot held down under the body (below) left the catch-up wanting the
    // other foot's whole stance at once, and on the Steps' short strides the
    // next swing was thrown through in four frames, landing a tread ahead
    // before the body or the leg could get there (2026-12-20).
    this.phase = Math.min(this.phase, phaseBefore + Math.max((tune.speed * dt) / cycleLength, (swing * dt) / SWING_LEAST));
    // The body over its feet: a planted foot doesn't leave the ground until the
    // hips have gone past it by LIFT_PAST of the way a steady stride's foot is
    // behind them when it lifts (duty x stride + hip lead). The step cycle
    // waits for the body instead, both feet down, and the foot in the air
    // lands later, nearer under the body. A foot set down further on than the
    // stride planned (moved onto a tread's middle, or never onto the other
    // foot's tread) is so kept under the body: walking down short steps every
    // foot landed a tread ahead and lifted again still 0.3 m in front of the
    // hips, the legs out ahead of the body the whole way down (Chris's
    // recording, 2026-12-20). The rule holds wherever the foot came down.
    if (tune.speed > 0.01 && !ground.snap) {
      const trail = Math.max(0.05, tune.stride * tune.duty + tune.hipLead);
      for (let i = 0; i < 2; i++) {
        const foot = this.feet[i];
        if (foot.swinging) continue;
        const before = (((phaseBefore + i * 0.5) % 1) + 1) % 1;
        const now = (((this.phase + i * 0.5) % 1) + 1) % 1;
        // about to lift this frame: its cycle came round past 1 into the swing
        if (!(now < before && now < swing)) continue;
        const behind = -((foot.planted.x - body.x) * go.x + (foot.planted.z - body.z) * go.z);
        // never while the other foot, planted, is already left further behind than
        // a steady stride leaves one (the body turned back over its feet): that
        // foot has to go first, and holding this one only stretched it (2026-12-20)
        const other = this.feet[1 - i];
        const otherBehind = -((other.planted.x - body.x) * go.x + (other.planted.z - body.z) * go.z);
        if (!other.swinging && otherBehind > trail) continue;
        if (behind >= LIFT_PAST * trail) continue;
        // and never by taking back the other foot's landing: a foot just set
        // down would lift again, from wherever it stood
        const otherNow = (((this.phase + (1 - i) * 0.5) % 1) + 1) % 1;
        if (!other.swinging && otherNow - (now + 1e-6) < swing) continue;
        this.phase -= now + 1e-6;
      }
    }
    for (let i = 0; i < 2; i++) {
      const foot = this.feet[i];
      // each foot's place in its own cycle, the two half a cycle apart
      const local = (((this.phase + i * 0.5) % 1) + 1) % 1;
      const swingingNow = local < swing && tune.speed > 0.01;
      const wasSwinging = foot.swinging;
      if (swingingNow && !wasSwinging) {
        foot.from.copy(foot.at);
        foot.fromRel.subVectors(foot.at, body).setY(0);
        foot.fromPitch = foot.pitch;
        foot.fromFloor = foot.planted.y;
        // Setting off with the cycle part way through this foot's swing (it
        // stopped there), the swing starts from where the foot stands and
        // takes what is left of it: until 2026-12-23 it was drawn from its
        // place in the cycle, most of the way through at once (a 0.7 m jump
        // in a frame as a figure set off back up a wall stair).
        foot.swingFrom = this.stood ? Math.min(0.95, local / swing) : 0;
      }
      foot.swinging = swingingNow;
      // Land ahead of where the body will be when the foot comes down by half
      // the ground the body covers while the foot is planted (duty x stride),
      // so the foot passes under the hips mid-stance. Half a stride, as
      // before, put a running foot down far in front and left the hips
      // trailing over the back foot.
      const timeLeft = swingingNow ? ((swing - local) * cycleLength) / Math.max(0.01, tune.speed) : 0;
      const aheadBy = tune.speed * timeLeft + (tune.stride * tune.duty - tune.hipLead) * (swingingNow ? 1 : 0);
      // the way the body will be going there, and the right of the way its hips will face
      // then (turned off the way of travel as they are now), which the feet are set either
      // side of: walking backwards the left foot stays on the hips' left
      const landDir = swingingNow ? dirAt(aheadBy) : go;
      const landRight = swingingNow ? new THREE.Vector3().crossVectors(landDir.clone().applyAxisAngle(UP, -faceOff), UP).normalize() : right;
      const landing = (swingingNow ? along(aheadBy).setY(body.y) : body.clone()).addScaledVector(landRight, (i === 0 ? -1 : 1) * BODY.hipHalf);
      // the foot on the outside of a bend goes down wider, to push off
      if (outward && plant > 0 && right.dot(outward) * (i === 0 ? -1 : 1) > 0) landing.addScaledVector(outward, plant);
      ground.keepIn?.(landing);
      landing.y = ground.height(landing.x, landing.z);
      // Never a step onto floor more than STEP_MOST above or below the floor
      // under the body (a roof beside a flight, a drop off an edge): the
      // landing comes back toward the body until it is floor it could step
      // onto, whatever put it there.
      if (swingingNow && Math.abs(landing.y - body.y) > STEP_MOST) {
        const from = body.clone().addScaledVector(landRight, (i === 0 ? -1 : 1) * BODY.hipHalf);
        const far = landing.clone();
        for (let k = 1; k <= 10; k++) {
          landing.lerpVectors(far, from, k / 10);
          landing.y = ground.height(landing.x, landing.z);
          if (Math.abs(landing.y - body.y) <= STEP_MOST) break;
        }
        // nowhere between there and under the body is such a floor (the body
        // over an edge, the floor under it read another way): the foot comes
        // down where it is, rather than on a floor no leg reaches (a figure at
        // the top of a fire escape set a foot on the street 11 m below, 2026-12-21)
        if (Math.abs(landing.y - body.y) > STEP_MOST) landing.copy(foot.planted);
      }
      if (ground.snap) ground.snap(landing, heading, this.feet[1 - i].at);
      else if (swingingNow) {
        // a floor that doesn't place feet itself: put the foot well on any
        // tread or step it comes down on, read from the floor's heights
        // (placeFoot), chosen at lift-off; a foot so placed may after that
        // only follow the body sideways, staying as far along as chosen
        if (!wasSwinging) {
          // the other foot's floor: where it is coming down if it's in the air
          const other = this.feet[1 - i];
          foot.nudge = placeFoot(ground.height, landing, landDir, tune.stride, other.swinging ? other.target : other.at, tune.speed);
        }
        else if (foot.nudge) {
          landing.addScaledVector(landDir, (foot.target.x - landing.x) * landDir.x + (foot.target.z - landing.z) * landDir.z);
          ground.keepIn?.(landing);
          landing.y = ground.height(landing.x, landing.z);
        }
      }
      // The landing is chosen at lift-off. Later it may only follow the body
      // sideways round a bend at the same floor height: switching to another
      // tread mid-swing made the foot sink into a step and pop up onto it.
      if (swingingNow && !wasSwinging) foot.target.copy(landing);
      else if (swingingNow && Math.abs(landing.y - foot.target.y) < 1e-6 && wholeOn(ground, landing, landDir)) foot.target.copy(landing);
      if (swingingNow) landing.copy(foot.target);
      if (swingingNow) {
        const u = this.swingShare(i, tune);
        // where the body will be when this foot lands, so the loop (drawn
        // relative to the body) ends exactly on the landing spot
        const bodyAtLanding = along(tune.speed * timeLeft).setY(0);
        const toRel = landing.clone().setY(0).sub(bodyAtLanding);
        swingLoop(u, foot, toRel, landing.y, landDir, tune);
        foot.at.add(new THREE.Vector3(body.x, 0, body.z));
        foot.planted.copy(landing);
      } else {
        // the last swing frame can stop just short of the landing: finish it
        if (wasSwinging) {
          foot.at.copy(foot.planted);
          foot.landAhead = (foot.planted.x - body.x) * go.x + (foot.planted.z - body.z) * go.z;
        }
        foot.stance = tune.speed > 0.01 ? (local - swing) / Math.max(0.01, 1 - swing) : 0.5;
        // standing still: feet settle under the hips, sliding only over floor
        // level with where the foot stands (SETTLE_STEP): a foot doesn't slide
        // over a stair's edge, through the step or out over it in the air
        // (a figure turning round on a wall stair, 2026-12-20)
        if (tune.speed <= 0.01) {
          const to = foot.planted.clone().lerp(landing, Math.min(1, dt * 4));
          const floorTo = ground.height(to.x, to.z);
          if (Math.abs(floorTo - foot.planted.y) <= SETTLE_STEP) foot.planted.copy(to).setY(floorTo);
          foot.at.copy(foot.planted);
          foot.pitch = 0;
        } else {
          // The heel lands a little toe-up and rolls flat; at the end of the
          // stance it peels up, pivoting on the toes, so the ankle rises and
          // moves forward before the foot leaves the ground.
          const roll = smooth(foot.stance / 0.15);
          const peel = TOE_OFF * smooth((foot.stance - (1 - HEEL_PEEL)) / HEEL_PEEL);
          foot.pitch = foot.landPitch * (1 - roll) + peel;
          const [toeF, toeU] = [FOOT.toe, -FOOT.sole];
          const [nowF, nowU] = footPoint(toeF, toeU, peel);
          // the toe stays where it was with the foot flat
          foot.at
            .copy(foot.planted)
            .addScaledVector(heading, toeF - nowF)
            .addScaledVector(UP, toeU - nowU);
        }
      }
    }
    // Walking vaults over the planted leg, so the pelvis is highest mid-stance;
    // running compresses into the planted leg, so it is lowest mid-stance and
    // highest in the air between steps.
    let support = 0;
    for (const foot of this.feet) if (!foot.swinging) support = Math.max(support, Math.sin(Math.PI * foot.stance));
    const rise = tune.duty >= 0.5 ? support : 1 - support;
    // The floor the body is carried from comes from the floors the feet
    // stand on, not from the ground under the hips: it moves steadily from
    // the floor under one foot, as that foot passes mid-stance, to the floor
    // the other foot stands on (or will come down on) at its own mid-stance,
    // half a cycle later, and so on, a straight line from each foothold to the
    // next. So the hips rise or sink with the floors the feet stand on, at an
    // even pace through every step, walking or running (a run's flight
    // included): on stairs a tread a step, never at once at a footfall or a
    // lift-off. (Until 2026-12-19 it was halfway between the floors under the
    // two feet, a swinging foot's moving from the floor it left to the one it
    // lands on; with the reach limits below switching on and off at set
    // moments, walking up the stairs the hips jumped 0.3 m in a tenth of a
    // second at each lift-off.)
    const floorOf = (foot: Foot, ahead: boolean): number => (foot.swinging ? (ahead ? foot.target.y : foot.fromFloor) : foot.planted.y);
    let floor: number;
    if (tune.speed <= 0.01) floor = (this.feet[0].planted.y + this.feet[1].planted.y) / 2;
    else {
      const mid = 1 - tune.duty / 2;
      const since = [0, 1].map((i) => (((this.phase + i * 0.5 - mid) % 1) + 1) % 1);
      const last = since[0] <= since[1] ? 0 : 1;
      const share = Math.min(1, since[last] / 0.5);
      floor = floorOf(this.feet[last], false) + (floorOf(this.feet[1 - last], true) - floorOf(this.feet[last], false)) * share;
    }
    this.bodyFloor = floor;
    // The hips over the feet: averaged over about a step, the planted feet sit
    // under the hips (on the level, within a few centimetres). When they have
    // lately been further on than SUPPORT_SLACK (each foot set down a tread on
    // from the plan going down steps, where only the treads' middles will
    // take it), the hips are carried on toward them by the difference, up to
    // SUPPORT_MOST, so the body stays over what holds it up rather than the
    // legs reaching out ahead of it (Chris's recording, 2026-12-20: "Legs get
    // way out ahead of the hips/body").
    let planted = 0;
    let feetOn = 0;
    for (const foot of this.feet) {
      if (foot.swinging) continue;
      planted += (foot.at.x - body.x) * go.x + (foot.at.z - body.z) * go.z;
      feetOn++;
    }
    if (feetOn && tune.speed > 0.01) this.support += (planted / feetOn - this.support) * Math.min(1, dt / SUPPORT_EASE);
    else if (tune.speed <= 0.01) this.support = 0;
    const pelvis = body.clone().addScaledVector(go, lead + Math.min(SUPPORT_MOST, Math.max(0, this.support - SUPPORT_SLACK)));
    pelvis.y = floor + BODY.stand - tune.crouch + tune.bob * (2 * rise - 1);
    // Never higher than the legs reach. Each foot asks the hips to be low
    // enough for its leg to reach it: a foot on the ground fully, from where
    // it is; a swinging foot from where it is, letting go over the first 40%
    // of the swing, and from where it will come down and where the hips will
    // be then, counting for its share of the swing done, so the hips go down
    // a step at an even pace and come down ahead of a long or lower step. No
    // ask starts or stops at once, so the hips never jump. This one rule took
    // the place of three (2026-12-19): stepping down, coming down on the
    // level, and a trailing foot climbing a flight, each switched on at its
    // own set moment.
    const leg = (BODY.thigh + BODY.shin) * 0.97;
    const base = pelvis.y;
    let drop = 0;
    const ask = (i: number, to: THREE.Vector3, hipAt: THREE.Vector3, share: number): void => {
      if (share <= 0) return;
      const hip = hipAt.clone().addScaledVector(right, (i === 0 ? -1 : 1) * BODY.hipHalf);
      const apart = Math.hypot(to.x - hip.x, to.z - hip.z);
      const reach = to.y + BODY.ankle + Math.sqrt(Math.max(0, leg * leg - apart * apart));
      drop = Math.max(drop, share * Math.max(0, base - reach));
    };
    this.feet.forEach((foot, i) => {
      if (!foot.swinging || tune.speed <= 0.01) return ask(i, foot.at, pelvis, 1);
      const u = this.swingShare(i, tune);
      // just off the ground it is still reached where it is, letting go over
      // the first 40% of the swing; where it will come down counts more and
      // more all the way there
      ask(i, foot.at, pelvis, 1 - smooth(u / 0.4));
      ask(i, foot.target, along((1 - u) * swing * cycleLength).addScaledVector(go, lead).setY(pelvis.y), u);
    });
    // never lower than DROP_MOST under where the floor line puts them: a foot
    // further off than that is out of reach, the leg stopping short of it,
    // rather than the hips sinking to the floor after it (a runner turning
    // off a stair's foot sat down to 0.3 m, 2026-12-19)
    pelvis.y = base - Math.min(drop, DROP_MOST);
    // The hips never rise faster than they can be pushed up: at most 1.2 m/s,
    // or twice as fast as the floor line climbs (a run up a flight), so a
    // leg letting go of a lower foot behind never throws them up at once.
    // (They may go down as fast as a leg needs to reach; rising slower never
    // leaves a foot out of reach.) A jump of over half a metre, a body put
    // somewhere else, is taken at once.
    const climb = Math.abs(floor - this.lastFloor) / Math.max(dt, 1e-4);
    const most = Math.max(1.2, 2 * climb) * dt;
    if (pelvis.y > this.lastHips + most && pelvis.y - this.lastHips < 0.5 && dt > 0) pelvis.y = this.lastHips + most;
    // No planted leg folded (after the limit on rising above: a leg that
    // would fold pushes the hips up at once, as it would). Going down a flight the hips come down for the
    // lower foot ahead while the foot behind still stands a tread or two up
    // (its heel peeling higher still); with the hips over that foot, its leg
    // folded to under 0.4 m hip to ankle at the end of nearly every step at a
    // run (the motion audit's wall stair, 2026-12-20 to 12-23). As a person
    // does, the body is carried on over the lower foot instead: the hips are
    // moved on along the way it goes (at most FOLD_LEAD_MOST, eased in and out
    // at FOLD_LEAD_RATE) just as far as lets every planted leg be between
    // PLANTED_FOLD and its full length, and raised as far as that needs (never
    // above where the floor line puts them, so a crouch keeps its depth).
    if (tune.speed > 0.01) {
      // the range of hip heights (lo to hi) that keeps each foot in `feet`
      // between PLANTED_FOLD and full reach, from hips at `hipsAt` carried `on` further
      const bounds = (hipsAt: THREE.Vector3, feet: [number, THREE.Vector3][], on: number): [number, number] => {
        let lo = -Infinity;
        let hi = Infinity;
        for (const [i, at] of feet) {
          const hip = hipsAt.clone().addScaledVector(right, (i === 0 ? -1 : 1) * BODY.hipHalf).addScaledVector(go, on);
          const apart = Math.hypot(at.x - hip.x, at.z - hip.z);
          const ankle = at.y + BODY.ankle;
          hi = Math.min(hi, ankle + Math.sqrt(Math.max(0, leg * leg - apart * apart)));
          if (apart < PLANTED_FOLD) lo = Math.max(lo, ankle + Math.sqrt(PLANTED_FOLD * PLANTED_FOLD - apart * apart));
        }
        return [lo, Math.min(hi, base)];
      };
      // the least carry that fits those feet; if none does, the one that comes
      // nearest (none at all where carrying on only makes it worse, as a foot
      // a step up ahead does)
      const fit = (hipsAt: THREE.Vector3, feet: [number, THREE.Vector3][]): number => {
        if (bounds(hipsAt, feet, 0)[0] <= hipsAt.y) return 0;
        let best = 0;
        let bestGap = Infinity;
        for (let on = 0; on <= FOLD_LEAD_MOST + 1e-9; on += 0.01) {
          const [lo, hi] = bounds(hipsAt, feet, on);
          if (lo <= hi) return on;
          if (lo - hi < bestGap - 1e-3) [best, bestGap] = [on, lo - hi];
        }
        return best;
      };
      const planted: [number, THREE.Vector3][] = [];
      this.feet.forEach((foot, i) => {
        if (!foot.swinging) planted.push([i, foot.at]);
      });
      let want = fit(pelvis, planted);
      // ahead of time: where the hips will be when a swinging foot comes
      // down, with it and the foot still planted; counted more as the
      // landing nears, so the hips are already on over the lower foot as it
      // lands rather than catching up at a lurch
      this.feet.forEach((foot, i) => {
        if (!foot.swinging) return;
        const u = this.swingShare(i, tune);
        if (u <= 0.4) return;
        const then = along((1 - u) * swing * cycleLength).addScaledVector(go, lead).add(pelvis.clone().sub(body).setY(0).addScaledVector(go, -lead).projectOnVector(go)).setY(pelvis.y);
        want = Math.max(want, fit(then, [...planted, [i, foot.target]]) * smooth((u - 0.4) / 0.6));
      });
      // never so far on that a planted foot behind is out of reach now
      while (want > 0 && bounds(pelvis, planted, want)[1] < pelvis.y - 1e-3) want = Math.max(0, want - 0.01);
      const most = FOLD_LEAD_RATE * dt;
      this.foldLead += Math.max(-most, Math.min(most, want - this.foldLead));
      if (this.foldLead > 1e-4) pelvis.addScaledVector(go, this.foldLead);
      const [lo, hi] = bounds(pelvis, planted, 0);
      if (lo > pelvis.y) pelvis.y = Math.max(pelvis.y, Math.min(lo, hi));
    } else this.foldLead = 0;
    this.lastHips = pelvis.y;
    this.lastFloor = floor;
    // A swinging foot never comes up closer to its hip than FOLD: at the
    // knee's fold limit the leg has nowhere to go, and a foot carried up past
    // it (a high step at a run, the hips not yet risen) swung the knee round
    // over the top in a frame or two. It is held down instead, under the hip.
    this.feet.forEach((foot, i) => {
      if (!foot.swinging) return;
      const hip = pelvis.clone().addScaledVector(right, (i === 0 ? -1 : 1) * BODY.hipHalf);
      const dx = foot.at.x - hip.x;
      const dz = foot.at.z - hip.z;
      const across = Math.hypot(dx, dz);
      if (across >= FOLD) return;
      const lowest = hip.y - Math.sqrt(FOLD * FOLD - across * across) - BODY.ankle;
      // but never into the floor under it: a foot pushed down there flicked
      // through the step and back up
      if (foot.at.y > lowest) foot.at.y = Math.max(lowest, ground.height(foot.at.x, foot.at.z));
    });
    this.stood = tune.speed <= 0.01;
    return pelvis;
  }

  /** How far through its swing foot `i` is, 0 to 1 (0 when planted). */
  private swingShare(i: number, tune: GaitTune): number {
    const local = (((this.phase + i * 0.5) % 1) + 1) % 1;
    const swing = 1 - tune.duty;
    if (local >= swing) return 0;
    // drawn over what was left of the swing when it began (Foot.swingFrom)
    const from = this.feet[i].swinging ? this.feet[i].swingFrom : 0;
    return Math.max(0, (local / swing - from) / (1 - from));
  }

  /** Put both feet under the body at once (after a jump back to the start). */
  reset(body: THREE.Vector3, heading: THREE.Vector3, ground: Ground): void {
    const right = new THREE.Vector3().crossVectors(heading, UP).normalize();
    for (let i = 0; i < 2; i++) {
      const at = body.clone().addScaledVector(right, (i === 0 ? -1 : 1) * BODY.hipHalf);
      at.y = ground.height(at.x, at.z);
      this.feet[i].at.copy(at);
      this.feet[i].planted.copy(at);
      this.feet[i].target.copy(at);
      this.feet[i].swinging = false;
    }
  }
}

/** The foot's pitch as it comes down: a walking heel lands toe-up, a running
 *  foot nearly flat. */
function landingPitch(tune: GaitTune): number {
  return tune.duty >= 0.5 ? -0.25 : -0.05;
}

/** 0 below 0, 1 above 1, fast at first and slowing into 1. */
function easeOut(x: number): number {
  const k = Math.min(1, Math.max(0, x));
  return 1 - (1 - k) * (1 - k);
}

/** 0 below 0, 1 above 1, eased between. */
function smooth(x: number): number {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
}

/** Where a swinging foot is, `u` (0 to 1) of the way from lift-off to landing,
 *  written into `foot.at` as an offset from the body's ground point (height
 *  absolute), with its pitch. The path is a loop drawn relative to the hips,
 *  as a runner's foot moves seen from the side:
 *  - it starts where it left the ground, behind the body, and eases forward;
 *  - early on it hangs back and rises: the heel comes up behind (Foot loop
 *    for how far back, Heel kick for how high), peaking about a third of the
 *    way through when kicking hard, half way when not;
 *  - late on it goes out past the landing spot (Foot reach) and comes back
 *    onto it, so it lands moving back under the body, not stabbing forward.
 *  Drawn in the world (the old way), the foot stayed near where it lifted off
 *  while the body ran on, so it trailed out of the leg's reach behind and was
 *  thrown out of reach ahead: straight-legged kicks.
 *  A climb to a higher landing (a stair) is made early so the toe clears the
 *  edge; a drop to a lower one is made late, once past the edge it leaves. */
function swingLoop(u: number, foot: Foot, toRel: THREE.Vector3, toY: number, heading: THREE.Vector3, tune: GaitTune): void {
  const across = (1 - Math.cos(Math.PI * u)) / 2;
  const early = (Math.sin(Math.PI * u) * (1 - u) * (1 - u)) / 0.4;
  const late = (Math.sin(Math.PI * u) * u * u) / 0.4;
  const back = tune.footLoop * 0.05 * tune.stride * tune.kick;
  const ahead = tune.reach * tune.stride;
  foot.at
    .copy(foot.fromRel)
    .lerp(toRel, across)
    .addScaledVector(heading, ahead * late - back * early);
  const fromY = foot.fromFloor;
  const ramp = toY > fromY ? smooth(u / 0.5) : smooth((u - 0.5) / 0.5);
  const height = tune.lift * (1 + 2 * tune.kick);
  const peakAt = Math.pow(u, 1 / (1 + 0.5 * tune.kick));
  // the heel's peel at lift-off carries into the swing and fades early
  const peeled = (foot.from.y - fromY) * (1 - smooth(u / 0.4));
  if (toY > fromY + 0.01) {
    // Up a step: rise early to Foot lift above the new tread, so the toe
    // clears its edge, carry over at that height and set down onto it. The
    // flat-ground arc on top of the climb lifted the knee far too high.
    // It rises at once rather than easing in: on a tall step the hips are
    // already well up the flight, and an eased start left the trailing foot
    // hanging past the leg's reach for the first frames of the swing.
    foot.at.y = fromY + (toY + tune.lift - fromY) * easeOut(u / 0.45) - tune.lift * smooth((u - 0.7) / 0.3) + peeled;
  } else if (toY < fromY - 0.01) {
    // Down a step: the foot only has to clear the tread the other foot stands
    // on, which is lower than where it left, so it barely lifts (half Foot
    // lift), goes forward and drops late, once past that tread's edge. The
    // flat-ground arc lifted it well above where it left: a climbing knee
    // while going down.
    foot.at.y = fromY + 0.5 * tune.lift * Math.sin(Math.PI * u) + (toY - fromY) * smooth((u - 0.4) / 0.6) + peeled;
  } else foot.at.y = fromY + (toY - fromY) * ramp + height * Math.sin(Math.PI * peakAt) + peeled;
  // A foot stepping down lands flat (people put the forefoot down first going
  // down stairs, never the heel); otherwise heel first, a little toe-up.
  foot.landPitch = toY < fromY - 0.01 ? 0 : landingPitch(tune);
  foot.pitch = foot.fromPitch * (1 - smooth((u - 0.3) / 0.6)) + foot.landPitch * smooth((u - 0.3) / 0.6);
}
