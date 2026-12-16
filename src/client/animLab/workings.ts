// SPDX-License-Identifier: Apache-2.0
// Drawn over a lab figure on request, to show how its pose was worked out:
// the paths its feet and hands have taken, where a swinging foot will land,
// how far each spring is stretched between where a part is aimed and where
// the spring has it, which way each knee and elbow is steered, joints at
// their bend limit or fully straight, targets out of reach, a shot's push
// and a plumb line down from the hips.

import * as THREE from 'three';
import type { LimbSolve } from './figure.ts';

/** How long the foot and hand paths stay drawn, seconds of animation. */
const TRAIL_SECONDS = 1.5;
/** Samples per second of animation for the paths. */
const TRAIL_RATE = 60;
/** A spring stretched this far or more is drawn fully red, metres. */
const STRETCH_RED = 0.15;
/** How long a shot's push arrow stays, seconds. */
const KICK_FADE = 0.4;

/** What a station hands the overlay each frame, in the station's own space. */
export interface WorkingsFrame {
  /** Each sprung part: [where it was aimed, where the spring has it]. */
  springs: [THREE.Vector3, THREE.Vector3][];
  limbs: readonly LimbSolve[];
  /** Where each swinging foot will land; none for a planted foot. */
  landings: THREE.Vector3[];
  pelvis: THREE.Vector3;
  /** Floor height under the hips, for the plumb line. */
  floor: number;
}

/** A line through a part's last positions. */
class Trail {
  readonly line: THREE.Line;
  private readonly points: Float32Array;
  private count = 0;

  constructor(colour: number) {
    const n = Math.round(TRAIL_SECONDS * TRAIL_RATE);
    this.points = new Float32Array(n * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.points, 3));
    geo.setDrawRange(0, 0);
    this.line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity: 0.85 }));
    this.line.frustumCulled = false;
  }

  push(p: THREE.Vector3): void {
    const n = this.points.length / 3;
    if (this.count === n) this.points.copyWithin(0, 3);
    else this.count++;
    this.points.set([p.x, p.y, p.z], (this.count - 1) * 3);
    const geo = this.line.geometry;
    (geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    geo.setDrawRange(0, this.count);
  }

  clear(): void {
    this.count = 0;
    this.line.geometry.setDrawRange(0, 0);
  }
}

/** Line segments rewritten each frame, each with its own colour. */
class Segments {
  readonly lines: THREE.LineSegments;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private used = 0;

  constructor(max: number) {
    this.pos = new Float32Array(max * 6);
    this.col = new Float32Array(max * 6);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true }));
    this.lines.frustumCulled = false;
  }

  begin(): void {
    this.used = 0;
  }

  add(a: THREE.Vector3, b: THREE.Vector3, colour: THREE.Color): void {
    if (this.used * 6 >= this.pos.length) return;
    const i = this.used * 6;
    this.pos.set([a.x, a.y, a.z, b.x, b.y, b.z], i);
    this.col.set([colour.r, colour.g, colour.b, colour.r, colour.g, colour.b], i);
    this.used++;
  }

  end(): void {
    const geo = this.lines.geometry;
    (geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (geo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    geo.setDrawRange(0, this.used * 2);
  }
}

const COLOURS = {
  foot: 0x4fd1c5,
  hand: 0xb794f4,
  landing: 0x4fd1c5,
  pole: new THREE.Color(0x5b8def),
  miss: new THREE.Color(0xff4d4d),
  plumb: new THREE.Color(0xeeeeee),
  springLow: new THREE.Color(0x48bb78),
  springHigh: new THREE.Color(0xff4d4d),
  atLimit: 0xff4d4d,
  straight: 0xf6e05e,
  kick: 0xff9f43,
};

/** The overlay for one station's figure. */
export class Workings {
  readonly group = new THREE.Group();
  /** Left foot, right foot, left hand, right hand. */
  private readonly trails = [new Trail(COLOURS.foot), new Trail(COLOURS.foot), new Trail(COLOURS.hand), new Trail(COLOURS.hand)];
  private readonly lines = new Segments(32);
  private readonly rings: THREE.Mesh[] = [];
  private readonly jointMarks: THREE.Mesh[] = [];
  private readonly kicks: { arrow: THREE.ArrowHelper; age: number }[] = [];
  private sinceSample = 0;

  constructor() {
    for (const trail of this.trails) this.group.add(trail.line);
    this.group.add(this.lines.lines);
    const ringGeo = new THREE.RingGeometry(0.07, 0.09, 24).rotateX(-Math.PI / 2);
    for (let i = 0; i < 2; i++) {
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: COLOURS.landing, side: THREE.DoubleSide }));
      this.rings.push(ring);
      this.group.add(ring);
    }
    const markGeo = new THREE.SphereGeometry(0.05, 10, 8);
    for (let i = 0; i < 4; i++) {
      const mark = new THREE.Mesh(markGeo, new THREE.MeshBasicMaterial({ color: COLOURS.atLimit, transparent: true, opacity: 0.8 }));
      this.jointMarks.push(mark);
      this.group.add(mark);
    }
    this.group.visible = false;
  }

  /** Turn the overlay on or off; turning it on starts the paths afresh. */
  show(on: boolean): void {
    if (on && !this.group.visible) for (const trail of this.trails) trail.clear();
    this.group.visible = on;
  }

  /** A push of `velocity` m/s given to the part at `at` (a shot's recoil). */
  kick(at: THREE.Vector3, velocity: THREE.Vector3): void {
    const length = velocity.length();
    if (length < 1e-6) return;
    const arrow = new THREE.ArrowHelper(velocity.clone().divideScalar(length), at, 0.15 + 0.25 * length, COLOURS.kick, 0.06, 0.04);
    this.kicks.push({ arrow, age: 0 });
    this.group.add(arrow);
  }

  update(dt: number, frame: WorkingsFrame): void {
    for (const k of this.kicks) k.age += dt;
    while (this.kicks.length && this.kicks[0].age > KICK_FADE) {
      const old = this.kicks.shift();
      if (old) {
        this.group.remove(old.arrow);
        old.arrow.dispose();
      }
    }
    if (!this.group.visible) return;
    // paths, sampled at a steady rate of animation time so slow motion
    // draws the same shape
    this.sinceSample += dt;
    if (this.sinceSample >= 1 / TRAIL_RATE) {
      this.sinceSample = 0;
      frame.limbs.forEach((limb, i) => this.trails[i].push(limb.end));
    }
    this.lines.begin();
    const colour = new THREE.Color();
    for (const [aimed, sprung] of frame.springs) {
      const stretch = Math.min(1, aimed.distanceTo(sprung) / STRETCH_RED);
      this.lines.add(aimed, sprung, colour.copy(COLOURS.springLow).lerp(COLOURS.springHigh, stretch));
    }
    frame.limbs.forEach((limb, i) => {
      // which way the knee or elbow is steered: a short line from the joint
      const toPole = limb.pole.clone().sub(limb.middle).setLength(0.18);
      this.lines.add(limb.middle, limb.middle.clone().add(toPole), COLOURS.pole);
      // a target the hand or foot could not reach
      if (limb.end.distanceTo(limb.target) > 0.01) this.lines.add(limb.end, limb.target, COLOURS.miss);
      const mark = this.jointMarks[i];
      const folded = 180 - limb.interior >= limb.limit - 1;
      const straight = limb.interior > 177;
      mark.visible = folded || straight;
      mark.position.copy(limb.middle);
      (mark.material as THREE.MeshBasicMaterial).color.setHex(folded ? COLOURS.atLimit : COLOURS.straight);
    });
    const ground = frame.pelvis.clone().setY(frame.floor);
    this.lines.add(frame.pelvis, ground, COLOURS.plumb);
    this.lines.add(ground.clone().add(new THREE.Vector3(-0.06, 0.002, 0)), ground.clone().add(new THREE.Vector3(0.06, 0.002, 0)), COLOURS.plumb);
    this.lines.add(ground.clone().add(new THREE.Vector3(0, 0.002, -0.06)), ground.clone().add(new THREE.Vector3(0, 0.002, 0.06)), COLOURS.plumb);
    this.lines.end();
    this.rings.forEach((ring, i) => {
      const at = frame.landings[i];
      ring.visible = !!at;
      if (at) ring.position.set(at.x, at.y + 0.005, at.z);
    });
  }
}

/** The key shown beside the lab while the workings are drawn. */
export const WORKINGS_KEY: [string, string][] = [
  ['#4fd1c5', 'Foot paths (last 1.5 s); a ring is where a swinging foot will land'],
  ['#b794f4', 'Hand paths'],
  ['#48bb78', 'Springs: from where a part is aimed to where its spring has it, green slack to red stretched (15 cm)'],
  ['#5b8def', 'Which way each knee and elbow is steered to bend'],
  ['#ff4d4d', 'Red dot: knee or elbow folded to its limit. Red line: a target out of reach'],
  ['#f6e05e', 'Yellow dot: knee or elbow fully straight'],
  ['#ff9f43', 'A shot’s push (arrow)'],
  ['#eeeeee', 'Plumb line straight down from the hips'],
];
