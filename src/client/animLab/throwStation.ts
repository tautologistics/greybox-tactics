// SPDX-License-Identifier: Apache-2.0
// The animation lab's Grenade station: a figure throws a grenade along a line
// marked every metre, again and again, overhand and then underhand by turns
// (the game tosses a short throw underhand). It flies from the hand,
// bounces and rolls on as the Grenade settings say (grenadeBounce.ts: energy
// given back by each bounce, speed kept along the ground, rolling slow-down),
// leaves a trail of where it went, and a ring marks where it first came down
// and where it stopped. Its label reads how far it flew, how many times it
// bounced and how far it went on after, as a share of the throw, which is
// what the game's "Rolls on up to" setting is a share of.

import * as THREE from 'three';
import { BODY, type PoseTargets } from './figure.ts';
import { afterTouch, type AfterTouch, GRAVITY, hopHeight } from './grenadeBounce.ts';
import { keyed, type LabTune, Station, torso } from './stations.ts';

const UP = new THREE.Vector3(0, 1, 0);
const FACING = new THREE.Vector3(1, 0, 0);
const RIGHT = new THREE.Vector3().crossVectors(FACING, UP).normalize();
/** The grenade's radius (m): its centre rides this high on the ground. */
const RADIUS = 0.045;
/** Throw timing (s into a throw): wind up, let go, follow through, stand again. */
const WIND = 0.75;
const RELEASE = 0.95;
const FOLLOW = 1.3;
const SETTLE = 1.8;
/** Seconds it lies still before the next throw. */
const REST = 1.2;
/** The marked line's length (m). */
const LINE = 20;

/** Hand places through a throw, standing facing +x (station space). */
const HAND_R: [number, THREE.Vector3][] = [
  [0, new THREE.Vector3(0.2, 1.15, 0.12)],
  [0.3, new THREE.Vector3(0.2, 1.15, 0.12)],
  [WIND, new THREE.Vector3(-0.3, 1.7, 0.3)],
  [RELEASE, new THREE.Vector3(0.35, 1.85, 0.2)],
  [FOLLOW, new THREE.Vector3(0.45, 1.0, -0.1)],
  [SETTLE, new THREE.Vector3(0.15, 0.98, 0.24)],
];
const HAND_L: [number, THREE.Vector3][] = [
  [0, new THREE.Vector3(0.22, 1.15, -0.05)],
  [0.3, new THREE.Vector3(0.22, 1.15, -0.05)],
  [WIND, new THREE.Vector3(0.5, 1.55, -0.1)],
  [RELEASE, new THREE.Vector3(0.35, 1.3, -0.2)],
  [FOLLOW, new THREE.Vector3(-0.1, 1.0, -0.3)],
  [SETTLE, new THREE.Vector3(0.0, 0.98, -0.25)],
];
/** An underhand toss: the hand swings back low past the hip and forward,
 *  letting go about waist high, the body bent forward over it. */
const UNDER_HAND_R: [number, THREE.Vector3][] = [
  [0, new THREE.Vector3(0.2, 1.15, 0.12)],
  [0.3, new THREE.Vector3(0.2, 1.15, 0.12)],
  [WIND, new THREE.Vector3(-0.35, 0.72, 0.26)],
  [RELEASE, new THREE.Vector3(0.38, 0.95, 0.18)],
  [FOLLOW, new THREE.Vector3(0.5, 1.25, 0.08)],
  [SETTLE, new THREE.Vector3(0.15, 0.98, 0.24)],
];
const UNDER_HAND_L: [number, THREE.Vector3][] = [
  [0, new THREE.Vector3(0.22, 1.15, -0.05)],
  [0.3, new THREE.Vector3(0.22, 1.15, -0.05)],
  [WIND, new THREE.Vector3(0.32, 1.1, -0.18)],
  [RELEASE, new THREE.Vector3(0.25, 1.08, -0.22)],
  [FOLLOW, new THREE.Vector3(0.05, 1.0, -0.28)],
  [SETTLE, new THREE.Vector3(0.0, 0.98, -0.25)],
];
/** Lean of the torso (radians forward) through an underhand toss. */
const UNDER_LEAN: [number, number][] = [
  [0, 0.03],
  [WIND, 0.3],
  [RELEASE, 0.18],
  [FOLLOW, 0.1],
  [SETTLE, 0.03],
];
/** How far the hips sink (m) through an underhand toss, the knees bent into it. */
const UNDER_SINK: [number, number][] = [
  [0, 0],
  [WIND, 0.1],
  [RELEASE, 0.06],
  [SETTLE, 0],
];
/** An underhand toss leaves the hand this fast (m/s) at most, at this angle (°). */
const UNDER_SPEED = 6;
const UNDER_ANGLE = 25;

/** Lean of the torso (radians forward) through a throw. */
const LEAN: [number, number][] = [
  [0, 0.03],
  [WIND, -0.18],
  [RELEASE, 0.15],
  [FOLLOW, 0.3],
  [SETTLE, 0.03],
];

/** A value eased between the keyed values of `curve` at `t` seconds. */
function curveAt(curve: [number, number][], t: number): number {
  for (let i = 1; i < curve.length; i++) {
    if (t <= curve[i][0]) {
      const [t0, a] = curve[i - 1];
      const [t1, b] = curve[i];
      const k = (t - t0) / (t1 - t0);
      return a + (b - a) * k * k * (3 - 2 * k);
    }
  }
  return curve[curve.length - 1][1];
}

/** A throw worked out at the moment it leaves the hand. */
interface Flight {
  /** Where it left the hand, and its speed along and up (m/s). */
  from: THREE.Vector3;
  along: number;
  up: number;
  /** Seconds in the air before it first comes down, and where (m along x). */
  air: number;
  touchX: number;
  after: AfterTouch;
  /** Seconds from first coming down to the last bounce's end. */
  hopping: number;
}

export class GrenadeStation extends Station {
  private clock = 0;
  /** This throw is an underhand toss (every other one). */
  private under = false;
  private flight: Flight | null = null;
  private readonly ball: THREE.Mesh;
  private readonly trail: THREE.Line;
  private readonly trailPoints: THREE.Vector3[] = [];
  private readonly touchRing: THREE.Mesh;
  private readonly restRing: THREE.Mesh;
  private readonly flash: THREE.Mesh;
  private reading = '';

  constructor(origin: THREE.Vector3) {
    super('Grenade', origin);
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(RADIUS, 12, 8), new THREE.MeshStandardMaterial({ color: 0x56683e, roughness: 0.7 }));
    this.group.add(this.ball);
    this.trail = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xc8a040 }));
    this.group.add(this.trail);
    const ring = (colour: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.17, 24), new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide }));
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0.004;
      mesh.visible = false;
      this.group.add(mesh);
      return mesh;
    };
    this.touchRing = ring(0xc8a040);
    this.restRing = ring(0xd05040);
    this.flash = new THREE.Mesh(new THREE.SphereGeometry(0.6, 16, 10), new THREE.MeshBasicMaterial({ color: 0xffb050, transparent: true, opacity: 0.6 }));
    this.flash.visible = false;
    this.group.add(this.flash);
    this.group.add(this.markedLine());
  }

  /** How far it flew, its bounces and how far it went on, for the label. */
  note(): string {
    return this.reading;
  }

  /** A line along +x from the thrower with a tick every metre, longer every 5. */
  private markedLine(): THREE.LineSegments {
    const points: THREE.Vector3[] = [new THREE.Vector3(0, 0.003, 0), new THREE.Vector3(LINE, 0.003, 0)];
    for (let m = 1; m <= LINE; m++) {
      const half = m % 5 === 0 ? 0.25 : 0.1;
      points.push(new THREE.Vector3(m, 0.003, -half), new THREE.Vector3(m, 0.003, half));
    }
    return new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: 0x6a6e78 }));
  }

  /** Let go from `from` with the settings as they are now. */
  private launch(from: THREE.Vector3, tune: LabTune): Flight {
    const speed = this.under ? Math.min(UNDER_SPEED, tune.grenade.speed) : tune.grenade.speed;
    const angle = ((this.under ? UNDER_ANGLE : tune.grenade.angle) * Math.PI) / 180;
    const along = speed * Math.cos(angle);
    const up = speed * Math.sin(angle);
    // in the air until its centre is back down to RADIUS
    const drop = from.y - RADIUS;
    const air = (up + Math.sqrt(up * up + 2 * GRAVITY * drop)) / GRAVITY;
    const down = GRAVITY * air - up;
    const after = afterTouch(along, down, tune.grenade);
    const touchX = from.x + along * air;
    const hopping = after.hops.reduce((sum, hop) => sum + hop.time, 0);
    const on = (after.hops.length ? after.hops[after.hops.length - 1].to : 0) + after.roll;
    const share = touchX > 0 ? Math.round((100 * on) / touchX) : 0;
    this.reading = `${this.under ? 'underhand' : 'overhand'}: flies ${touchX.toFixed(1)} m, ${after.hops.length} bounce${after.hops.length === 1 ? '' : 's'}, goes on ${on.toFixed(1)} m (${share}% of the throw)`;
    this.touchRing.position.set(touchX, 0.004, from.z);
    this.restRing.position.set(touchX + on, 0.004, from.z);
    return { from: from.clone(), along, up, air, touchX, after, hopping };
  }

  /** Where the grenade is `t` seconds after it left the hand, and whether it has stopped. */
  private ballAt(flight: Flight, t: number, out: THREE.Vector3): boolean {
    const z = flight.from.z;
    if (t < flight.air) {
      out.set(flight.from.x + flight.along * t, flight.from.y + flight.up * t - 0.5 * GRAVITY * t * t, z);
      return false;
    }
    let left = t - flight.air;
    const hops = flight.after.hops;
    for (const hop of hops) {
      if (left <= hop.time) {
        const s = hop.from + ((hop.to - hop.from) * left) / Math.max(1e-6, hop.time);
        out.set(flight.touchX + s, RADIUS + hopHeight(hops, s), z);
        return false;
      }
      left -= hop.time;
    }
    const start = hops.length ? hops[hops.length - 1].to : 0;
    const { rollSpeed, rollTime, roll } = flight.after;
    const r = Math.min(left, rollTime);
    const s = start + (left >= rollTime ? roll : rollSpeed * r - 0.5 * (rollSpeed / Math.max(1e-6, rollTime)) * r * r);
    out.set(flight.touchX + s, RADIUS, z);
    return left >= rollTime;
  }

  protected targets(dt: number, tune: LabTune): PoseTargets {
    this.clock += dt;
    const c = Math.min(this.clock, SETTLE);
    const pelvis = new THREE.Vector3(0, BODY.stand - 0.04 - (this.under ? curveAt(UNDER_SINK, c) : 0), 0);
    this.root.copy(pelvis).setY(0);
    const [chest, head] = torso(pelvis, FACING, RIGHT, curveAt(this.under ? UNDER_LEAN : LEAN, c), 0);
    const handR = keyed(this.under ? UNDER_HAND_R : HAND_R, c);
    const handL = keyed(this.under ? UNDER_HAND_L : HAND_L, c);
    if (this.clock < RELEASE) {
      // in the hand
      this.flight = null;
      this.ball.position.copy(handR).addScaledVector(FACING, 0.04);
      this.ball.visible = true;
      this.flash.visible = false;
      this.touchRing.visible = false;
      this.restRing.visible = false;
      this.trailPoints.length = 0;
    } else {
      this.flight ??= this.launch(this.ball.position, tune);
      const t = this.clock - RELEASE;
      const stopped = this.ballAt(this.flight, t, this.ball.position);
      if (this.trailPoints.length === 0 || this.trailPoints[this.trailPoints.length - 1].distanceToSquared(this.ball.position) > 0.01) {
        this.trailPoints.push(this.ball.position.clone());
        this.trail.geometry.setFromPoints(this.trailPoints);
      }
      this.touchRing.visible = t >= this.flight.air;
      this.restRing.visible = stopped;
      if (stopped) {
        const end = this.flight.air + this.flight.hopping + this.flight.after.rollTime;
        const lying = t - end;
        // a flash as it goes off, then the next throw
        this.flash.visible = lying > REST && lying < REST + 0.15;
        this.flash.position.copy(this.ball.position);
        this.ball.visible = lying <= REST;
        if (lying > REST + 0.4) {
          this.clock = 0;
          this.under = !this.under;
        }
      }
    }
    return {
      pelvis,
      chest,
      head,
      facing: FACING,
      // left foot forward, as for a right-handed throw either way
      footL: new THREE.Vector3(0.22, 0, -0.14),
      footR: new THREE.Vector3(-0.18, 0, 0.16),
      footPitchR: this.clock > RELEASE && this.clock < SETTLE ? 0.5 : 0,
      kneePoleL: new THREE.Vector3(1, 0.5, -0.2),
      kneePoleR: new THREE.Vector3(1, 0.5, 0.2),
      handL,
      handR,
      // underhand the elbow stays down and back by the hip
      elbowPoleR: this.under ? chest.clone().addScaledVector(RIGHT, 0.4).add(new THREE.Vector3(-0.4, -0.8, 0)) : chest.clone().addScaledVector(RIGHT, 0.6).add(new THREE.Vector3(-0.2, -0.4, 0)),
      elbowPoleL: chest.clone().addScaledVector(RIGHT, -0.5).add(new THREE.Vector3(0, -0.6, 0)),
    };
  }
}
