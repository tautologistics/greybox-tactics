// SPDX-License-Identifier: Apache-2.0
// Two animation lab courses that climb a building and come down the far side:
// zigzag stairs carved into a block, and fire escapes. Each is a closed loop
// with rounded corners (a FilletPath) over a floor made of boxes (a Course);
// the figure walks it with the stairs settings, one tread a step on a flight.
// Chris (2026-12-18): "a set of zigzag stairs carved into like a block would be
// another good animation lab area, as well as walking up and down a set of
// fire escapes".

import * as THREE from 'three';
import type { Ground } from './gait.ts';
import type { PoseTargets } from './figure.ts';
import { type LabTune, type LoopPath, LoopStation, type Pace, type PathPoint } from './stations.ts';

/** A closed path through corner points, each corner rounded off with its own
 *  radius; walked at constant speed like a Track. */
export class FilletPath implements LoopPath {
  /** Pieces in order: a straight from a to b, or an arc round a centre. */
  private readonly pieces: ({ kind: 'line'; a: THREE.Vector2; dir: THREE.Vector2; length: number } | { kind: 'arc'; centre: THREE.Vector2; from: THREE.Vector2; heading: THREE.Vector2; sign: number; radius: number; length: number })[] = [];
  readonly length: number;

  /** `corners` as [x, z, radius]; the path runs from each to the next and back to the first. */
  constructor(corners: [number, number, number][]) {
    const n = corners.length;
    const p = corners.map(([x, z]) => new THREE.Vector2(x, z));
    const ends: { a: THREE.Vector2; b: THREE.Vector2 }[] = [];
    const arcs: (typeof this.pieces)[number][] = [];
    for (let i = 0; i < n; i++) {
      const u = p[i].clone().sub(p[(i + n - 1) % n]).normalize();
      const v = p[(i + 1) % n].clone().sub(p[i]).normalize();
      const r = corners[i][2];
      const cross = u.x * v.y - u.y * v.x;
      const angle = Math.acos(Math.max(-1, Math.min(1, u.dot(v))));
      const tangent = r * Math.tan(angle / 2);
      const a = p[i].clone().addScaledVector(u, -tangent);
      const b = p[i].clone().addScaledVector(v, tangent);
      ends.push({ a, b });
      const sign = cross >= 0 ? 1 : -1;
      const inward = new THREE.Vector2(-u.y, u.x).multiplyScalar(sign);
      arcs.push({ kind: 'arc', centre: a.clone().addScaledVector(inward, r), from: a, heading: u, sign, radius: r, length: r * angle });
    }
    for (let i = 0; i < n; i++) {
      const a = ends[(i + n - 1) % n].b;
      const b = ends[i].a;
      const length = a.distanceTo(b);
      if (length > 1e-6) this.pieces.push({ kind: 'line', a, dir: b.clone().sub(a).normalize(), length });
      if (arcs[i].length > 1e-6) this.pieces.push(arcs[i]);
    }
    this.length = this.pieces.reduce((sum, piece) => sum + piece.length, 0);
  }

  at(s: number): PathPoint {
    let d = ((s % this.length) + this.length) % this.length;
    for (const piece of this.pieces) {
      if (d > piece.length) {
        d -= piece.length;
        continue;
      }
      if (piece.kind === 'line') {
        const at = piece.a.clone().addScaledVector(piece.dir, d);
        return { pos: new THREE.Vector3(at.x, 0, at.y), heading: new THREE.Vector3(piece.dir.x, 0, piece.dir.y), turn: 0, inward: new THREE.Vector3() };
      }
      const angle = (piece.sign * d) / piece.radius;
      const turn = (v: THREE.Vector2): THREE.Vector2 => v.clone().rotateAround(new THREE.Vector2(), angle);
      const at = turn(piece.from.clone().sub(piece.centre)).add(piece.centre);
      const heading = turn(piece.heading);
      const inward = piece.centre.clone().sub(at).normalize();
      return { pos: new THREE.Vector3(at.x, 0, at.y), heading: new THREE.Vector3(heading.x, 0, heading.y), turn: 1 / piece.radius, inward: new THREE.Vector3(inward.x, 0, inward.y) };
    }
    return this.at(0);
  }
}

/** A box of floor: its top at `h` over x0..x1, z0..z1 (m). */
export interface Slab {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  h: number;
}

/** A straight flight: `risers` steps up of `rise` each from `base`, along
 *  `dir` from its foot at (x, z) (the middle of its lane), `risers - 1` treads of
 *  `tread` each, the last riser up onto whatever is past its head. */
export interface Flight {
  x: number;
  z: number;
  dir: [number, number];
  halfWidth: number;
  risers: number;
  tread: number;
  rise: number;
  base: number;
}

/** The slabs of a flight's treads. */
export function treadSlabs(f: Flight): Slab[] {
  const out: Slab[] = [];
  const [dx, dz] = f.dir;
  for (let k = 1; k < f.risers; k++) {
    const a = (k - 1) * f.tread;
    const b = k * f.tread;
    const xs = [f.x + dx * a - dz * f.halfWidth, f.x + dx * b + dz * f.halfWidth];
    const zs = [f.z + dz * a - dx * f.halfWidth, f.z + dz * b + dx * f.halfWidth];
    out.push({ x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), h: f.base + k * f.rise });
  }
  return out;
}

/** How far above or below the floor under the body (m) a foot may land. */
const REACH = 0.55;

/** A floor of slabs and flights: the highest slab over a point, else 0. */
export class Course implements Ground {
  readonly slabs: Slab[];
  readonly flights: Flight[];
  /** Where on its path the body is this frame, at its body height (set by the
   *  station before the walker moves), for snap to keep feet within reach. */
  readonly near = new THREE.Vector3();
  constructor(slabs: Slab[], flights: Flight[]) {
    this.flights = flights;
    this.slabs = [...slabs, ...flights.flatMap(treadSlabs)];
  }

  height(x: number, z: number): number {
    let h = 0;
    for (const s of this.slabs) if (x >= s.x0 && x < s.x1 && z >= s.z0 && z < s.z1 && s.h > h) h = s.h;
    return h;
  }

  /** The flight under a point, with how far along it (m) the point is; `ends`
   *  widens it by that much past its foot and head. */
  flightAt(x: number, z: number, ends = 0): { flight: Flight; along: number } | null {
    for (const flight of this.flights) {
      const [dx, dz] = flight.dir;
      const along = (x - flight.x) * dx + (z - flight.z) * dz;
      const across = (x - flight.x) * -dz + (z - flight.z) * dx;
      const run = (flight.risers - 1) * flight.tread;
      if (Math.abs(across) <= flight.halfWidth && along >= -ends && along <= run + ends) return { flight, along };
    }
    return null;
  }

  /** On a flight a straight line through the middle of each tread (as the lab's
   *  Stairs), so the hips rise and sink steadily; elsewhere the floor. */
  bodyHeight(x: number, z: number): number {
    const on = this.flightAt(x, z);
    if (!on) return this.height(x, z);
    const { flight, along } = on;
    return flight.base + flight.rise * Math.min(flight.risers, Math.max(0, along / flight.tread + 0.5));
  }

  /** On a flight: onto the middle of its tread, and never the tread the other
   *  foot is on (one tread a step); elsewhere where it fell. */
  snap(foot: THREE.Vector3, heading: THREE.Vector3, other: THREE.Vector3): void {
    // The walker lands a foot straight ahead along the way it faces, which on
    // a tight turn (a landing, a fire escape's platform) can be off the edge
    // or up on the wall beside it: bring it back towards the body until the
    // floor there is within a step and a half of the floor under the body, as
    // a person's foot only goes where they can stand (as the game's figures,
    // footY in height.ts).
    for (let k = 0; k < 20 && Math.abs(this.height(foot.x, foot.z) - this.near.y) > REACH; k++) {
      foot.x += (this.near.x - foot.x) * 0.15;
      foot.z += (this.near.z - foot.z) * 0.15;
    }
    const on = this.flightAt(foot.x, foot.z);
    if (on && on.along < (on.flight.risers - 1) * on.flight.tread) {
      const { flight } = on;
      const [dx, dz] = flight.dir;
      let k = Math.floor(on.along / flight.tread);
      const there = this.flightAt(other.x, other.z);
      if (there && there.flight === flight && Math.floor(there.along / flight.tread) === k && Math.abs(there.along - on.along) < flight.tread / 2) {
        k += heading.x * dx + heading.z * dz >= 0 ? 1 : -1;
      }
      const along = (k + 0.5) * flight.tread;
      const shift = along - on.along;
      foot.x += dx * shift;
      foot.z += dz * shift;
    }
    foot.y = this.height(foot.x, foot.z);
  }

  /** Boxes for the slabs, from `under` (m below each top; 0 for solid to the
   *  floor) in `color`. */
  mesh(color: number, slabs: Slab[], under = 0): THREE.Group {
    const group = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
    for (const s of slabs) {
      const depth = under ? Math.min(under, s.h) : s.h;
      const box = new THREE.Mesh(new THREE.BoxGeometry(s.x1 - s.x0, depth, s.z1 - s.z0), material);
      box.position.set((s.x0 + s.x1) / 2, s.h - depth / 2, (s.z0 + s.z1) / 2);
      box.castShadow = true;
      box.receiveShadow = true;
      group.add(box);
    }
    return group;
  }
}

/** Half a turn round (x, z) -> (-x, cz * 2 - z): the far side of a building whose middle is at z = cz. */
const turnSlab = (s: Slab, cz: number): Slab => ({ x0: -s.x1, x1: -s.x0, z0: 2 * cz - s.z1, z1: 2 * cz - s.z0, h: s.h });
const turnFlight = (f: Flight, cz: number): Flight => ({ ...f, x: -f.x, z: 2 * cz - f.z, dir: [-f.dir[0], -f.dir[1]] });
const turnCorner = ([x, z, r]: [number, number, number], cz: number): [number, number, number] => [-x, 2 * cz - z, r];

/** A loop over a course: slows to one tread a step on its flights, easing in
 *  and out over the metre either side, as the lab's Stairs station does. */
class CourseStation extends LoopStation {
  private readonly course: Course;
  /** For each 5 cm along the loop, the flight under it (or null). */
  private readonly onFlight: (Flight | null)[] = [];

  constructor(label: string, origin: THREE.Vector3, path: FilletPath, course: Course) {
    super(label, origin, path, 'stairs', course);
    this.course = course;
    for (let s = 0; s < path.length; s += 0.05) {
      const { pos } = path.at(s);
      this.onFlight.push(course.flightAt(pos.x, pos.z)?.flight ?? null);
    }
  }

  protected override targets(dt: number, tune: LabTune): PoseTargets {
    const { pos } = this.track.at(this.distance);
    this.course.near.set(pos.x, this.course.bodyHeight(pos.x, pos.z), pos.z);
    return super.targets(dt, tune);
  }

  protected override pace(distance: number, stride: number): Pace {
    const n = this.onFlight.length;
    const here = Math.floor((((distance % this.track.length) + this.track.length) % this.track.length) / 0.05);
    let near: Flight | null = null;
    let outside = 1;
    for (let k = 0; k <= 20 && !near; k++) {
      for (const i of [here + k, here - k]) {
        const flight = this.onFlight[((i % n) + n) % n];
        if (flight) {
          near = flight;
          outside = k * 0.05;
          break;
        }
      }
    }
    if (!near) return { speed: 1, stride: 1, lead: 0, lean: 0 };
    const k = Math.min(1, outside);
    const on = 1 - k * k * (3 - 2 * k);
    const { heading } = this.track.at(distance);
    const climbing = heading.x * near.dir[0] + heading.z * near.dir[1] > 0;
    const slow = 0.5 * Math.sqrt(0.17 / near.rise);
    return {
      speed: 1 + on * (slow - 1),
      stride: 1 + on * (near.tread / Math.max(0.05, stride) - 1),
      lead: on * (climbing ? 0.12 : 0.25),
      lean: on * (climbing ? 0.12 : 0.07),
    };
  }

  override note(): string {
    const { pos } = this.track.at(this.distance);
    return `${this.course.height(pos.x, pos.z).toFixed(1)} m up`;
  }
}

/** Zigzag stairs carved into a 6 by 4 m block 2.4 m tall: on the front a flight
 *  of 0.3 m risers and 0.5 m treads (as the game draws a public stair's half
 *  treads) climbs to a landing halfway, turns back and climbs a lane further in
 *  to the top; the back has the same, turned round. The figure climbs the
 *  front, crosses the top, comes down the back and walks round to the start. */
export function carvedStairsStation(origin: THREE.Vector3): LoopStation {
  const rise = 0.3;
  const tread = 0.5;
  const lane = 0.4;
  const front: Slab[] = [
    { x0: -3, x1: -1.5, z0: 0.4, z1: 1.2, h: 2.4 }, // the top, in the inner lane
    { x0: 0, x1: 1, z0: 0.4, z1: 2, h: 1.2 }, // the landing
    { x0: 1, x1: 3, z0: 0.4, z1: 2, h: 2.4 }, // uncut block beyond the landing
  ];
  const flights: Flight[] = [
    { x: -1.5, z: 1.6, dir: [1, 0], halfWidth: lane, risers: 4, tread, rise, base: 0 },
    { x: 0, z: 0.8, dir: [-1, 0], halfWidth: lane, risers: 4, tread, rise, base: 1.2 },
  ];
  const core: Slab = { x0: -3, x1: 3, z0: -0.4, z1: 0.4, h: 2.4 };
  const course = new Course([core, ...front, ...front.map((s) => turnSlab(s, 0))], [...flights, ...flights.map((f) => turnFlight(f, 0))]);
  const up: [number, number, number][] = [
    [0.6, 1.6, 0.4],
    [0.6, 0.8, 0.4],
    [-2.4, 0.8, 0.4],
    [-2.4, 0, 0.4],
  ];
  // down the back is the way up the front turned round, walked the other way
  const down = up.map((c) => turnCorner(c, 0)).reverse();
  const path = new FilletPath([...up, ...down, [5.5, -1.6, 0.8], [5.5, 3.2, 0.8], [-5.5, 3.2, 0.8], [-5.5, 1.6, 0.8]]);
  const station = new CourseStation('Carved stairs', origin, path, course);
  station.group.add(course.mesh(0x6e6e72, course.slabs));
  return station;
}

/** A 6 m building 7 m wide, two storeys of 3 m, with a fire escape on the front and one
 *  on the back, laid out as the game lays one out (escapeRoute.ts): lanes
 *  1.2 m and 0.4 m out from the wall, flights from 0.2 m along to 1.2 m short
 *  of its 4 m width, risers of 0.2 m. A flight from the street (where the game
 *  has a ladder) climbs the outer lane to the first platform; the figure turns
 *  round on it, climbs the inner lane to the roof, crosses the roof, comes
 *  down the back the same way and walks round to the start. */
export function fireEscapeStation(origin: THREE.Vector3): LoopStation {
  const storey = 3;
  const risers = 15;
  const run = 2.6;
  const tread = run / (risers - 1);
  const rise = storey / risers;
  const lane = 0.4;
  // the wall is z = 0, the building behind it (z -4 to 0, x -3.5 to 3.5), the escape from x = -2.5 to 1.5
  const flights: Flight[] = [
    { x: -2.3, z: 1.2, dir: [1, 0], halfWidth: lane, risers, tread, rise, base: 0 },
    { x: 0.3, z: 0.4, dir: [-1, 0], halfWidth: lane, risers, tread, rise, base: storey },
  ];
  const front: Slab[] = [
    { x0: 0.3, x1: 1.5, z0: 0, z1: 1.6, h: storey }, // the first platform, where it turns
    { x0: -2.8, x1: -2.3, z0: 0, z1: 0.8, h: 2 * storey }, // the top, by the roof
  ];
  const building: Slab = { x0: -3.5, x1: 3.5, z0: -4, z1: 0, h: 2 * storey };
  const cz = -2;
  const course = new Course([building, ...front, ...front.map((s) => turnSlab(s, cz))], [...flights, ...flights.map((f) => turnFlight(f, cz))]);
  const up: [number, number, number][] = [
    [0.9, 1.2, 0.4],
    [0.9, 0.4, 0.4],
    [-2.6, 0.4, 0.3],
    [-2.6, cz, 0.5],
  ];
  const down = up.map((c) => turnCorner(c, cz)).reverse();
  const path = new FilletPath([...up, ...down, [6.5, 2 * cz - 1.2, 1], [6.5, 3, 1], [-6.5, 3, 1], [-6.5, 1.2, 0.8]]);
  const station = new CourseStation('Fire escape', origin, path, course);
  const metal = 0x7a7f88;
  station.group.add(course.mesh(0x45484f, [building]));
  const escapes = course.slabs.filter((s) => s !== building);
  station.group.add(course.mesh(metal, escapes, 0.05));
  // a rail along the outer edge of each flight in the outer lane
  const railMaterial = new THREE.MeshStandardMaterial({ color: metal, roughness: 0.6 });
  for (const f of course.flights) {
    const out = f.z > cz ? 1 : -1;
    const fromWall = out > 0 ? f.z : 2 * cz - f.z;
    if (fromWall < 0.8) continue;
    const rail = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(run, storey), 0.04, 0.04), railMaterial);
    rail.position.set(f.x + (f.dir[0] * run) / 2, f.base + storey / 2 + 0.9, f.z + out * f.halfWidth);
    rail.rotation.z = Math.atan2(storey, run) * f.dir[0];
    station.group.add(rail);
  }
  return station;
}

/** Treads of the Steps course, in order up: depth (m) and the height of its
 *  top (m). A run of ordinary short treads, then deeper and deeper ones, and a
 *  long top to turn on. */
const STEPS: [number, number][] = [
  [0.3, 0.15],
  [0.3, 0.3],
  [0.45, 0.45],
  [0.7, 0.6],
  [1.0, 0.75],
  [1.4, 0.9],
  [2.0, 1.05],
];

/** Steps of every depth, 15 cm high, walked up and back down at the Walk
 *  settings on a floor that places no feet itself, so each footfall is the
 *  walker's own (placeFoot, footing.ts), as for the figures in play: a short
 *  tread gets a foot in its middle, one a step; a deep one is walked on as
 *  level ground, the foot only kept whole on it, so some steps come up short.
 *  Chris (2026-12-18): "if they're very shallow but deep steps ... the stride
 *  length of the character can't just take each step in one shot. And it will
 *  lead for a more awkward walking or movement, but that's true for humans
 *  too." */
export function stepsStation(origin: THREE.Vector3): LoopStation {
  const slabs: Slab[] = [];
  let x = -4;
  for (const [depth, h] of STEPS) {
    slabs.push({ x0: x, x1: x + depth, z0: -1.2, z1: 1.2, h });
    x += depth;
  }
  const course = new Course(slabs, []);
  const height = (px: number, pz: number): number => course.height(px, pz);
  const ground: Ground = {
    height,
    // the springs' frame rides a smoothed line over the steps (the hips
    // themselves are carried from the feet)
    bodyHeight: (px, pz) => {
      let sum = 0;
      for (let k = -3; k <= 3; k++) sum += height(px + k * 0.1, pz);
      return sum / 7;
    },
  };
  const top = x - STEPS[STEPS.length - 1][0] / 2;
  const path = new FilletPath([
    [-6.5, 0.6, 0.6],
    [top + 0.3, 0.6, 0.6],
    [top + 0.3, -0.6, 0.6],
    [-6.5, -0.6, 0.6],
  ]);
  const station = new LoopStation('Steps', origin, path, 'walk', ground);
  station.group.add(course.mesh(0x6e6e72, slabs));
  return station;
}
