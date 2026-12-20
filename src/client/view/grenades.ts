// SPDX-License-Identifier: Apache-2.0
// Grenades and smoke on screen: a grenade in flight follows a high arc from the thrower's
// hand to where it first comes down (or to the wall it banks off, from which it drops back),
// then bounces and rolls on to where the sim stops it, turning at each wall, car or person
// it bounced off, bouncing as the animation lab's Grenade settings say (bounce energy kept, speed kept per
// bounce, rolling slow-down; animLab/grenadeBounce.ts), then lies there until it goes off.
// A sticky bomb doesn't bounce, and once stuck to someone or a car is drawn on them, at
// chest or bonnet height; one that hit a wall is drawn on it at chest height. A planted charge is a small dark box with a light on top, red and
// blinking faster as a timed one runs down, green and slow for a remote one. A tripwire mine is a
// small purple box on the wall face at shin height; once live, a very faint red laser runs straight
// out from it along the whole of its trip line, fading towards the far end, blinking on as it
// goes live; while the player drags a mine's line out, a preview mine and line show where. A
// proximity mine is a flat purple puck on the ground; once live, a faint red ring of laser light
// on the ground shows how near sets it off, blinking on as it goes live and then shimmering a
// little, as a laser does through a haze of smoke; dragging one out previews its ring. Each explosion
// (a grenade's, a charge's or a car's) gives a big orange flash and a burst of light, and a flashbang a bigger, brighter white
// one; a smoke cloud is a cluster of soft grey puffs that swells as it spreads and shrinks
// away as it thins.
// With fog on, grenades, flashes and clouds out of the squad's sight aren't drawn: the
// explosion is heard, not seen. The squad's own charges are the exception: it knows where
// they are, so a charge's box and its blast are drawn wherever it is. A cloud is drawn if its centre or any point just outside its
// rim is in sight: smoke stops the squad's sight at its edge, so its inside never is.

import * as THREE from 'three';
import { SMOKE, TRIP } from '#theme/content/combat.ts';
import { EVENT_KINDS } from '#theme/content/events.ts';
import { THROW_ARC } from '#theme/animation/throw.ts';
import { BLAST_COLOURS, EXPLOSIVE_COLOURS } from '#theme/look/effects.ts';
import { AGENT, CHARGE_REMOTE, CHARGE_TIMED, FLASHBANG, FRAG, NEVER, ONE, PROXIMITY, STICKY_BOMB, TRIPWIRE, cloudRadius, floorAt, unitById, type Cloud, type Throw } from '../../sim/index.ts';
import { standY, unitY } from '../height.ts';
import { inSquadSight } from '../visibility.ts';
import { glowTexture } from './glow.ts';
import { afterTouch, GRAVITY, type GrenadeTune, hopHeight } from '../animLab/grenadeBounce.ts';
import { loadTune } from '../animLab/savedTune.ts';
import { emptyInstances, markInstancesChanged, mm, scratch, type ViewState } from './kit.ts';

const GRENADES_MAX = 32;
/** Puffs per cloud, and the most clouds drawn at once. */
const PUFFS = 7;
const CLOUDS_MAX = 24;
/** The flight's shape: the theme's (themes/starter/animation/throw.ts THROW_ARC). */
const OVER_HAND = THROW_ARC.hand;
const ARC_PER_METRE = THROW_ARC.perMetre;
const ARC_MIN = THROW_ARC.min;
const UNDER_HAND = THROW_ARC.underHand;
const UNDER_ARC_PER_METRE = THROW_ARC.underPerMetre;
const UNDER_ARC_MIN = THROW_ARC.underMin;

/** How high the arc rises over the straight line from hand to where it comes down. */
function arcRise(thrown: Throw, length: number): number {
  return thrown.under ? Math.max(UNDER_ARC_MIN, length * UNDER_ARC_PER_METRE) : Math.max(ARC_MIN, length * ARC_PER_METRE);
}
/** Ticks a second, for the flight's speed. */
const TICKS_PER_SECOND = 20;
/** Body colours by kind (FRAG, SMOKE_GRENADE, FLASHBANG, STICKY_BOMB), planted charges' and
 *  tripwire mines': the theme's (themes/starter/look/effects.ts EXPLOSIVE_COLOURS). The body's
 *  material is white, so these are the colours seen. */
const BODY_COLOURS = [EXPLOSIVE_COLOURS.frag, EXPLOSIVE_COLOURS.smoke, EXPLOSIVE_COLOURS.flashbang, EXPLOSIVE_COLOURS.sticky];
const CHARGE_TIMED_COLOUR = EXPLOSIVE_COLOURS.chargeTimed;
const CHARGE_REMOTE_COLOUR = EXPLOSIVE_COLOURS.chargeRemote;
/** Where a sticky bomb is drawn on a person, a car and a wall, and where a banked throw hits
 *  the wall: the theme's (THROW_ARC). */
const STUCK_ON_PERSON = THROW_ARC.onPerson;
const STUCK_ON_CAR = THROW_ARC.onCar;
const STUCK_ON_WALL = THROW_ARC.onWall;
const BANKS_AT = THROW_ARC.banksAt;

/** Where along its roll's corners (downX, downY at touch, then each of
 *  `path`'s x, y, tick, then x, y at lands) a grenade is at tick `now`, mm,
 *  written to `out`. */
function alongRoll(thrown: Throw, now: number, out: { x: number; z: number }): void {
  let x0 = thrown.downX;
  let y0 = thrown.downY;
  let t0 = thrown.touch;
  for (let i = 0; i <= thrown.path.length; i += 3) {
    const last = i === thrown.path.length;
    const x1 = last ? thrown.x : thrown.path[i];
    const y1 = last ? thrown.y : thrown.path[i + 1];
    const t1 = last ? thrown.lands : thrown.path[i + 2];
    if (now < t1 || last) {
      const t = Math.min(1, Math.max(0, (now - t0) / Math.max(1, t1 - t0)));
      out.x = x0 + (x1 - x0) * t;
      out.z = y0 + (y1 - y0) * t;
      return;
    }
    x0 = x1;
    y0 = y1;
    t0 = t1;
  }
}

/** The length of a grenade's roll, over all its bounces, m. */
function rollLength(thrown: Throw): number {
  let length = 0;
  let x = thrown.downX;
  let y = thrown.downY;
  for (let i = 0; i < thrown.path.length; i += 3) {
    length += Math.hypot(thrown.path[i] - x, thrown.path[i + 1] - y);
    x = thrown.path[i];
    y = thrown.path[i + 1];
  }
  return (length + Math.hypot(thrown.x - x, thrown.y - y)) / 1000;
}

const rollAt = { x: 0, z: 0 };
const UP = new THREE.Vector3(0, 1, 0);
/** Planted charges: the most drawn, the box's size (m), and its light's blinks a second:
 *  a remote charge's, and a timed one's from when it is set to its last moment. */
const CHARGES_MAX = 16;
const CHARGE_BOX: [number, number, number] = [0.28, 0.12, 0.2];
const REMOTE_BLINK = 1;
const TIMED_BLINK_FROM = 1;
const TIMED_BLINK_TO = 8;
/** Charge light colours, lit and unlit. */
const LIGHT_TIMED = EXPLOSIVE_COLOURS.lightTimed;
const LIGHT_REMOTE = EXPLOSIVE_COLOURS.lightRemote;
const LIGHT_OFF = EXPLOSIVE_COLOURS.lightOff;
/** Tripwire mines: the most drawn, the body's size (m: out from the wall, tall, wide) and
 *  colour, how high up the wall it sits (m), and its laser's width (m), brightness (0..1)
 *  and colour. Chris, 2026-12-17: "a very, very faint reddish laser line coming straight out
 *  of the trigger line that goes out for two to three meters and fades the further away it
 *  is from the trip mine". */
const TRIPS_MAX = 16;
const TRIP_BOX: [number, number, number] = [0.06, 0.08, 0.12];
const TRIP_COLOUR = EXPLOSIVE_COLOURS.trip;
const TRIP_HEIGHT = 0.3;
const LASER_WIDTH = 0.035;
const LASER_GLOW = 0.3;
const LASER_COLOUR = EXPLOSIVE_COLOURS.laser;
/** The laser's steps along its length, how fast it fades (a power of the way along), and how
 *  bright its far end still is (0..1), so the line shows exactly how far it trips. */
const LASER_STEPS = 12;
const LASER_FADE = 1.6;
const LASER_END = 0.25;
/** A mine going live blinks its laser on: for this many ticks after, on and off every BLINK_EVERY. */
const BLINK_TICKS = 12;
const BLINK_EVERY = 2;

/** Proximity mines: the puck's size against the tripwire mine's box (it lies flat: 0.12 m
 *  across, 0.04 m tall), how far above the floor the ring lies (m), its pieces round, and its
 *  shimmer: the ring's brightness at its dimmest and brightest (it never goes out, so the ring
 *  still reads as a ring), and how bright its patches are against the rest. Chris
 *  (2026-12-19): "just kind of like a faint laser line that kind of fades in and out a little
 *  bit, kind of like a laser going through a little bit of smoke. Just something subtle."
 *  First tried between 65% and full of a 30% glow, slowly: Chris, "There's no shimmer or
 *  variation. It's all just one semi-transparent red circle." */
const PUCK_SCALE: [number, number, number] = [2, 0.5, 1];
const RING_LIFT = 0.03;
const RING_STEPS = 96;
const RING_GLOW = 0.55;
const SHIMMER_LOW = 0.15;
/** The patches: [how many round the ring, how fast they drift round (rad/s; negative the
 *  other way), share of the pattern]. Three patterns at odd counts and speeds, so the patches
 *  never line up or repeat. */
const SHIMMER_WAVES: [number, number, number][] = [
  [7, 0.55, 0.45],
  [11, -0.8, 0.35],
  [17, 1.3, 0.2],
];
/** The whole ring swells and dims a little this often (Hz), by this share. */
const SWELL_HZ = 0.45;
const SWELL = 0.2;

/** A proximity mine being placed: where it would sit, and how near sets it off, mm. */
export interface RingPreview {
  x: number;
  y: number;
  reach: number;
  /** The floor it stands on, metres (0 or left out: the street). */
  floor?: number;
}

/** A flat ring of laser light round the origin, `radius` m out and LASER_WIDTH wide, in
 *  RING_STEPS pieces, with a colour per point for its shimmer (ringShimmer). */
function ringGeometry(radius: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= RING_STEPS; i++) {
    const a = (i / RING_STEPS) * Math.PI * 2;
    for (const r of [radius - LASER_WIDTH / 2, radius + LASER_WIDTH / 2]) positions.push(Math.cos(a) * r, 0, Math.sin(a) * r);
    if (i < RING_STEPS) {
      const k = i * 2;
      index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Array(positions.length).fill(1), 3));
  geometry.setIndex(index);
  return geometry;
}

/** A ring's brightness round it at time `t` (s), 0..1: patches like dust in a laser's light,
 *  drifting round and changing as they go (SHIMMER_WAVES, sharpened so the bright ones stand
 *  out), the whole ring swelling a little (SWELL), never below SHIMMER_LOW; `seed` keeps each
 *  ring's own pattern. */
export function ringShimmer(angle: number, t: number, seed: number): number {
  let wave = 0;
  for (const [count, drift, share] of SHIMMER_WAVES) wave += share * (0.5 + 0.5 * Math.sin(count * angle + drift * t + seed * count));
  const patch = wave * wave;
  const swell = 1 - SWELL * (0.5 + 0.5 * Math.sin(2 * Math.PI * SWELL_HZ * t + seed * 2.3));
  return (SHIMMER_LOW + (1 - SHIMMER_LOW) * patch) * swell;
}

/** A tripwire mine being placed: where it would sit, the way its line runs, and how long, mm. */
export interface TripPreview {
  x: number;
  y: number;
  dx: number;
  dy: number;
  reach: number;
  /** The floor it stands on, metres: a roof edge's or deck's (0 or left out: the street). */
  floor?: number;
}

/** A laser beam one metre long along +x from the origin, as two thin crossed strips (one flat,
 *  one upright, so it shows from above and from low down), bright at the start and fading to
 *  LASER_END at the end. Drawn adding light, so black is nothing. */
function laserGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const colours: number[] = [];
  const index: number[] = [];
  for (const upright of [false, true]) {
    const base = positions.length / 3;
    for (let i = 0; i <= LASER_STEPS; i++) {
      const t = i / LASER_STEPS;
      const glow = LASER_END + (1 - LASER_END) * Math.pow(1 - t, LASER_FADE);
      for (const side of [-0.5, 0.5]) {
        positions.push(t, upright ? side : 0, upright ? 0 : side);
        colours.push(glow, glow, glow);
      }
      if (i < LASER_STEPS) {
        const a = base + i * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.setIndex(index);
  return geometry;
}

/** A blast flash's colour at full brightness (a flashbang's is white). */
const BURST = BLAST_COLOURS.burst;
/** Blast flash: sprites alive at once, how long one shows (s), its size (m). */
const BLASTS = 8;
/** Ticks a flashbang or charge is remembered after the sim drops it, to match its blast. */
const SPOT_KEEP = 4;
const BLAST_LIFE = 0.35;
const BLAST_SIZE = 7;
/** Blast light: peak brightness, reach (m) and seconds to die away. */
const BLAST_BRIGHTNESS = 160;
const BLAST_REACH = 18;
const BLAST_LIGHT_LIFE = 0.4;
/** A flashbang's flash: this much bigger, and its light this much brighter, than a blast's. */
const FLASH_SIZE = 1.6;
const FLASH_BRIGHTNESS = 2.5;
const BOOM = EVENT_KINDS.findIndex((kind) => kind.id === 'explosion');

/** Where each puff sits in a cloud, as a fraction of its radius (x, height, z, size). Fixed,
 *  so a cloud keeps its shape from frame to frame. */
const PUFF_LAYOUT: [number, number, number, number][] = [
  [0, 0.25, 0, 0.75],
  [0.45, 0.18, 0.15, 0.6],
  [-0.4, 0.2, 0.3, 0.62],
  [0.1, 0.16, -0.48, 0.58],
  [-0.3, 0.14, -0.35, 0.55],
  [0.35, 0.32, -0.25, 0.5],
  [-0.05, 0.45, 0.35, 0.5],
];

/** Directions round a cloud's rim, for cloudInSight. */
const RIM = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)]);

/** A cloud is in sight if its centre is, or any point just outside its rim. The squad's
 *  sight stops at the cloud's edge (smoke blocks it), so a grown cloud's inside is never
 *  in sight: checking only points inside made a cloud vanish as soon as it had spread. */
export function cloudInSight(x: number, y: number, radius: number, visible: (x: number, y: number) => boolean): boolean {
  if (visible(x, y)) return true;
  const out = radius + 1000;
  return RIM.some(([dx, dy]) => visible(x + dx * out, y + dy * out));
}

/** Height (m) over the ground of a grenade going on after it first comes down, t (0..1)
 *  of the way to where the sim stops it. Its bounces are worked out from how fast it came
 *  down (`along` and `down`, m/s) with the lab's settings, then fitted to the `rolled`
 *  metres the sim gives: bounces and roll keep their shares of the way, and the heights
 *  shrink with it when the sim's roll is shorter than the lab's would be. */
export function bounceHeight(t: number, rolled: number, along: number, down: number, tune: GrenadeTune): number {
  const after = afterTouch(along, down, tune);
  const total = (after.hops.length ? after.hops[after.hops.length - 1].to : 0) + after.roll;
  if (total <= 0 || !after.hops.length) return 0;
  return hopHeight(after.hops, t * total) * Math.min(1, rolled / total);
}

export class GrenadeView {
  private bodies: THREE.InstancedMesh;
  private chargeBoxes: THREE.InstancedMesh;
  private chargeLights: THREE.InstancedMesh;
  private tripBodies: THREE.InstancedMesh;
  private lasers: THREE.InstancedMesh;
  /** The mine the player is dragging out, drawn after the real ones; null when none. */
  tripPreview: TripPreview | null = null;
  /** The proximity mine the player is dragging out; null when none. */
  ringPreview: RingPreview | null = null;
  /** Proximity mines' rings, made as needed and kept, each with the radius it was made at. */
  private rings: { mesh: THREE.Mesh; radius: number }[] = [];
  private ringMaterial = new THREE.MeshBasicMaterial({ color: LASER_COLOUR, vertexColors: true, transparent: true, opacity: RING_GLOW, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  private puffs: THREE.InstancedMesh;
  private blastSprites: THREE.InstancedMesh;
  private blastAt = new Float32Array(BLASTS * 3);
  private blastAge = new Float32Array(BLASTS).fill(99);
  /** 1 where the flash in that slot is a flashbang's (white and bigger), else 0. */
  private blastWhite = new Uint8Array(BLASTS);
  /** Flashbangs and charges seen lately, by where they will go off and when, so the
   *  explosion incident each one makes can be told from a frag's. Kept a few ticks
   *  after they go: the sim drops a throw the tick it goes off, before this sees the
   *  incident it made. */
  private blastSpots = new Map<number, { x: number; y: number; goes: number; charge: boolean; ours: boolean; white: boolean; seen: number; floor: number }>();
  /** Each grenade in play as first seen: the floor its thrower stood on, and whether the squad
   *  threw it. Kept apart from the thrower from then on, so a grenade whose thrower dies,
   *  or whose body is carried off, flies, is drawn and goes off just the same (Chris,
   *  2026-12-20: "all any devices, their lifetime is immediately severed from the agent that
   *  deployed it"). */
  private thrownBy = new Map<number, { floor: number; ours: boolean; seen: number }>();
  private nextBlast = 0;
  private lights: THREE.PointLight[] = [];
  private nextLight = 0;
  /** Newest explosion incident already flashed, so each flashes once. */
  private lastBlastId = 0;
  private view: ViewState;

  /** How grenades bounce: the lab's Grenade settings, read again when the lab closes. */
  private bounce: GrenadeTune = loadTune().grenade;

  /** Read the lab's saved Grenade settings again. */
  reloadTune(): void {
    this.bounce = loadTune().grenade;
  }

  constructor(view: ViewState) {
    this.view = view;
    this.bodies = emptyInstances(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshLambertMaterial({ color: 0xffffff }), GRENADES_MAX);
    this.puffs = emptyInstances(
      new THREE.SphereGeometry(1, 14, 10),
      new THREE.MeshLambertMaterial({ color: BLAST_COLOURS.smoke, transparent: true, opacity: 0.55, depthWrite: false }),
      CLOUDS_MAX * PUFFS,
    );
    this.puffs.renderOrder = 7;
    this.blastSprites = emptyInstances(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: 0xffffff, map: glowTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      BLASTS,
    );
    this.blastSprites.renderOrder = 9;
    this.chargeBoxes = emptyInstances(new THREE.BoxGeometry(...CHARGE_BOX), new THREE.MeshLambertMaterial({ color: 0xffffff }), CHARGES_MAX);
    this.chargeLights = emptyInstances(new THREE.SphereGeometry(0.03, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), CHARGES_MAX);
    this.tripBodies = emptyInstances(new THREE.BoxGeometry(...TRIP_BOX), new THREE.MeshLambertMaterial({ color: TRIP_COLOUR }), TRIPS_MAX + 1);
    this.lasers = emptyInstances(
      laserGeometry(),
      new THREE.MeshBasicMaterial({ color: LASER_COLOUR, vertexColors: true, transparent: true, opacity: LASER_GLOW, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      TRIPS_MAX + 1,
    );
    this.lasers.renderOrder = 8;
    view.scene.add(this.bodies, this.puffs, this.blastSprites, this.chargeBoxes, this.chargeLights, this.tripBodies, this.lasers);
    // two pooled lights: blasts are rare, and a fixed pool keeps shaders from recompiling
    for (let i = 0; i < 2; i++) {
      const light = new THREE.PointLight(BLAST_COLOURS.light, 0, BLAST_REACH, 1.2);
      this.lights.push(light);
      view.scene.add(light);
    }
  }

  /** Draw grenades and clouds for this frame; alpha (0..1) is how far we are towards the next tick. */
  sync(alpha: number): void {
    const world = this.view.world;
    const fogged = this.view.fogMode !== 'off';
    const visible = (x: number, y: number): boolean => !fogged || inSquadSight(world, x, y);
    // the street's height under a point, mm: the raised quarter's ground, else 0
    const ground = (x: number, y: number): number => (world.map.ground ? standY(world.map, 0, x, y) : 0);
    const now = world.tick + alpha;
    let count = 0;
    for (const [id, spot] of this.blastSpots) if (spot.seen < world.tick - SPOT_KEEP || spot.seen > world.tick) this.blastSpots.delete(id);
    for (const [id, by] of this.thrownBy) if (by.seen < world.tick - SPOT_KEEP || by.seen > world.tick) this.thrownBy.delete(id);
    let charges = 0;
    let trips = 0;
    let lasers = 0;
    let rings = 0;
    // the shimmer runs on the clock, not game time, so it moves while paused too
    const seconds = performance.now() / 1000;
    for (const thrown of world.throws) {
      const charge = thrown.kind === CHARGE_TIMED || thrown.kind === CHARGE_REMOTE || thrown.kind === TRIPWIRE || thrown.kind === PROXIMITY;
      // a tripwire mine on a roof edge or deck rail stands on that level's floor
      const floor = thrown.layer ? floorAt(world.map, thrown.layer, Math.floor(thrown.x / 1000), Math.floor(thrown.y / 1000)) / 10 : ground(thrown.x, thrown.y);
      let by = this.thrownBy.get(thrown.id);
      if (!by) {
        const thrower = unitById(world, thrown.by);
        by = { floor: thrower ? unitY(world.map, thrower, thrown.x0, thrown.y0) : ground(thrown.x0, thrown.y0), ours: thrower?.kind === AGENT, seen: world.tick };
        this.thrownBy.set(thrown.id, by);
      }
      by.seen = world.tick;
      // the squad knows where its own grenades, charges and mines are, fog or not, and sees
      // them go off: one whose thrower is killed in the meantime still goes off on screen
      this.blastSpots.set(thrown.id, { x: thrown.x, y: thrown.y, goes: thrown.goes, charge, ours: by.ours || charge, white: thrown.kind === FLASHBANG, seen: world.tick, floor });
      if (thrown.kind === PROXIMITY) {
        // as a tripwire mine: known to the squad, its ring shown once live, blinking on
        if (trips < TRIPS_MAX) {
          const since = world.tick - thrown.touch;
          const live = since > 0 && thrown.goes === NEVER && (since >= BLINK_TICKS || Math.floor(since / BLINK_EVERY) % 2 === 0);
          this.drawPuck(trips++, thrown.x, thrown.y, floor);
          if (live) this.drawRing(rings++, thrown.x, thrown.y, thrown.reach || TRIP.ring, floor, seconds, thrown.id);
        }
        continue;
      }
      if (thrown.kind === TRIPWIRE) {
        // the squad knows where its own mines are, fog or not; the laser shows once it is live
        if (trips < TRIPS_MAX) {
          const since = world.tick - thrown.touch;
          const live = since > 0 && thrown.goes === NEVER && (since >= BLINK_TICKS || Math.floor(since / BLINK_EVERY) % 2 === 0);
          if (this.drawTrip(trips++, lasers, thrown.x, thrown.y, thrown.ox / ONE, thrown.oy / ONE, thrown.reach || TRIP.length, live, floor)) lasers++;
        }
        continue;
      }
      if (charge) {
        // the squad knows where its own charges are, fog or not
        if (charges < CHARGES_MAX) this.drawCharge(charges++, thrown.kind === CHARGE_TIMED, thrown.x, thrown.y, now - thrown.at, thrown.goes - thrown.at, floor);
        continue;
      }
      if (count >= GRENADES_MAX || now < thrown.at) continue;
      if (!by.ours && !visible(thrown.x, thrown.y) && !visible(thrown.x0, thrown.y0)) continue;
      const startY = by.floor + (thrown.under ? UNDER_HAND : OVER_HAND);
      // a sticky bomb that hit a wall ends its flight on the wall, not the ground
      const floorY = startY - (thrown.under ? UNDER_HAND : OVER_HAND);
      const endY = thrown.wall ? floorY + STUCK_ON_WALL : ground(thrown.x, thrown.y) + 0.11;
      let x: number, y: number, z: number;
      if (thrown.wall && now >= thrown.touch) {
        x = mm(thrown.x);
        y = endY;
        z = mm(thrown.y);
      } else if (thrown.kind === STICKY_BOMB && now >= thrown.touch && (thrown.on || thrown.car)) {
        const host = thrown.on ? unitById(world, thrown.on) : undefined;
        x = mm(thrown.x);
        z = mm(thrown.y);
        y = host ? (host.hp > 0 ? unitY(world.map, host, host.x, host.y) + STUCK_ON_PERSON : 0.2) : STUCK_ON_CAR;
      } else if (now >= thrown.lands) {
        x = mm(thrown.x);
        y = ground(thrown.x, thrown.y) + 0.11;
        z = mm(thrown.y);
      } else if (now >= thrown.touch) {
        // bouncing and rolling on from where it came down, off whatever it bounced off; it
        // came down at the arc's speed along the ground and as fast as it fell from the arc's top
        const t = (now - thrown.touch) / Math.max(1, thrown.lands - thrown.touch);
        const rolled = rollLength(thrown);
        const fromX = thrown.bankT >= 0 ? thrown.bankX : thrown.downX;
        const fromY = thrown.bankT >= 0 ? thrown.bankY : thrown.downY;
        const length = Math.hypot(fromX - thrown.x0, fromY - thrown.y0) / 1000;
        const along = length / (Math.max(1, (thrown.bankT >= 0 ? thrown.bankT : thrown.touch) - thrown.at) / TICKS_PER_SECOND);
        const down = Math.sqrt(2 * GRAVITY * arcRise(thrown, length));
        alongRoll(thrown, now, rollAt);
        x = mm(rollAt.x);
        z = mm(rollAt.z);
        y = ground(rollAt.x, rollAt.z) + 0.11 + bounceHeight(t, rolled, along, down, this.bounce);
      } else if (thrown.bankT >= 0 && now >= thrown.bankT) {
        // dropping back off the wall it banked off, falling faster and faster
        const t = (now - thrown.bankT) / Math.max(1, thrown.touch - thrown.bankT);
        const top = floorY + BANKS_AT;
        x = mm(thrown.bankX + (thrown.downX - thrown.bankX) * t);
        z = mm(thrown.bankY + (thrown.downY - thrown.bankY) * t);
        y = top + (ground(thrown.downX, thrown.downY) + 0.11 - top) * t * t;
      } else {
        // a parabola from hand to where it comes down (or hits the wall it banks off),
        // highest in the middle
        const banks = thrown.bankT >= 0;
        const toX = banks ? thrown.bankX : thrown.downX;
        const toY = banks ? thrown.bankY : thrown.downY;
        const t = (now - thrown.at) / Math.max(1, (banks ? thrown.bankT : thrown.touch) - thrown.at);
        const length = Math.hypot(toX - thrown.x0, toY - thrown.y0) / 1000;
        const to = banks ? floorY + BANKS_AT : endY;
        x = mm(thrown.x0 + (toX - thrown.x0) * t);
        z = mm(thrown.y0 + (toY - thrown.y0) * t);
        y = startY * (1 - t) + to * t + 4 * arcRise(thrown, length) * t * (1 - t);
      }
      this.bodies.setMatrixAt(count, scratch.matrix.compose(scratch.pos.set(x, y, z), scratch.quat.identity(), scratch.scale.set(1, 1, 1)));
      this.bodies.setColorAt(count++, scratch.color.setHex(BODY_COLOURS[thrown.kind] ?? BODY_COLOURS[FRAG]));
    }
    this.bodies.count = count;
    markInstancesChanged(this.bodies);
    this.chargeBoxes.count = charges;
    this.chargeLights.count = charges;
    markInstancesChanged(this.chargeBoxes);
    markInstancesChanged(this.chargeLights);
    const preview = this.tripPreview;
    if (preview && this.drawTrip(trips++, lasers, preview.x, preview.y, preview.dx, preview.dy, preview.reach, true, preview.floor ?? 0)) lasers++;
    const ring = this.ringPreview;
    if (ring) {
      this.drawPuck(trips++, ring.x, ring.y, ring.floor ?? 0);
      this.drawRing(rings++, ring.x, ring.y, ring.reach, ring.floor ?? 0, seconds, 0);
    }
    for (let i = rings; i < this.rings.length; i++) this.rings[i].mesh.visible = false;
    this.tripBodies.count = trips;
    this.lasers.count = lasers;
    markInstancesChanged(this.tripBodies);
    markInstancesChanged(this.lasers);
    this.syncClouds(now, visible);
    this.startNewBlasts(visible);
  }

  /** Tripwire mine `i` at (x, y) mm, its line running (dx, dz) out from the face: its body on
   *  the wall face at shin height and, if it is `live`, laser `laser` from its front along the
   *  whole of its trip line, `reach` mm. True if it drew the laser. */
  private drawTrip(i: number, laser: number, x: number, y: number, dx: number, dz: number, reach: number, live: boolean, floor: number): boolean {
    // the sim's spot is WALL_GAP (0.15 m) out from the face: the body sits against the face,
    // and the laser starts from its front
    const out = mm(150) - TRIP_BOX[0];
    const frontX = mm(x) - dx * out;
    const frontZ = mm(y) - dz * out;
    scratch.quat.setFromAxisAngle(UP, Math.atan2(-dz, dx));
    scratch.pos.set(frontX - (dx * TRIP_BOX[0]) / 2, floor + TRIP_HEIGHT, frontZ - (dz * TRIP_BOX[0]) / 2);
    this.tripBodies.setMatrixAt(i, scratch.matrix.compose(scratch.pos, scratch.quat, scratch.scale.set(1, 1, 1)));
    if (!live) return false;
    scratch.pos.set(frontX, floor + TRIP_HEIGHT, frontZ);
    this.lasers.setMatrixAt(laser, scratch.matrix.compose(scratch.pos, scratch.quat, scratch.scale.set(mm(reach), LASER_WIDTH, LASER_WIDTH)));
    return true;
  }

  /** Proximity mine body `i`: a flat puck on the floor at (x, y) mm. */
  private drawPuck(i: number, x: number, y: number, floor: number): void {
    scratch.pos.set(mm(x), floor + (TRIP_BOX[1] * PUCK_SCALE[1]) / 2, mm(y));
    this.tripBodies.setMatrixAt(i, scratch.matrix.compose(scratch.pos, scratch.quat.identity(), scratch.scale.set(...PUCK_SCALE)));
  }

  /** Ring `i`: a proximity mine's reach, `reach` mm round (x, y) mm, just over the floor,
   *  shimmering (ringShimmer) at time `t` s; `seed` keeps each ring's own shimmer. */
  private drawRing(i: number, x: number, y: number, reach: number, floor: number, t: number, seed: number): void {
    const radius = mm(reach);
    let ring = this.rings[i];
    if (!ring || Math.abs(ring.radius - radius) > 1e-4) {
      if (ring) {
        this.view.scene.remove(ring.mesh);
        ring.mesh.geometry.dispose();
      }
      const mesh = new THREE.Mesh(ringGeometry(radius), this.ringMaterial);
      mesh.renderOrder = 8;
      mesh.frustumCulled = false;
      this.view.scene.add(mesh);
      ring = this.rings[i] = { mesh, radius };
    }
    ring.mesh.visible = true;
    ring.mesh.position.set(mm(x), floor + RING_LIFT, mm(y));
    const colours = ring.mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    for (let k = 0; k <= RING_STEPS; k++) {
      const glow = ringShimmer((k / RING_STEPS) * Math.PI * 2, t, seed * 0.618);
      for (const side of [0, 1]) colours.setXYZ(k * 2 + side, glow, glow, glow);
    }
    colours.needsUpdate = true;
  }

  /** Charge `i`: a box on the ground at (x, y) mm with its light on top. A timed one's
   *  light blinks faster and faster as it runs down (`age` of `span` ticks), from
   *  TIMED_BLINK_FROM to TIMED_BLINK_TO a second; a remote one's blinks slowly. */
  private drawCharge(i: number, timed: boolean, x: number, y: number, age: number, span: number, floor: number): void {
    const at = scratch.pos.set(mm(x), floor + CHARGE_BOX[1] / 2, mm(y));
    this.chargeBoxes.setMatrixAt(i, scratch.matrix.compose(at, scratch.quat.identity(), scratch.scale.set(1, 1, 1)));
    this.chargeBoxes.setColorAt(i, scratch.color.setHex(timed ? CHARGE_TIMED_COLOUR : CHARGE_REMOTE_COLOUR));
    const seconds = Math.max(0, age) / TICKS_PER_SECOND;
    const total = Math.max(1, span) / TICKS_PER_SECOND;
    // timed: the rate climbs with the square of the time gone, so the blinks so far are
    // the rate summed over that time (its integral)
    const blinks = timed ? TIMED_BLINK_FROM * seconds + ((TIMED_BLINK_TO - TIMED_BLINK_FROM) * Math.min(seconds, total) ** 3) / (3 * total * total) : REMOTE_BLINK * seconds;
    const lit = blinks % 1 < 0.35;
    at.y = floor + CHARGE_BOX[1] + 0.02;
    this.chargeLights.setMatrixAt(i, scratch.matrix.compose(at, scratch.quat.identity(), scratch.scale.set(1, 1, 1)));
    this.chargeLights.setColorAt(i, scratch.color.setHex(lit ? (timed ? LIGHT_TIMED : LIGHT_REMOTE) : LIGHT_OFF));
  }

  private syncClouds(now: number, visible: (x: number, y: number) => boolean): void {
    const world = this.view.world;
    let count = 0;
    for (const cloud of world.clouds) {
      if (count + PUFFS > CLOUDS_MAX * PUFFS) break;
      const radius = this.radiusAt(cloud, now) / 1000;
      if (radius <= 0.05) continue;
      if (!cloudInSight(cloud.x, cloud.y, radius * 1000, visible)) continue;
      for (const [px, py, pz, size] of PUFF_LAYOUT) {
        scratch.pos.set(mm(cloud.x) + px * radius, (world.map.ground ? standY(world.map, 0, cloud.x, cloud.y) : 0) + py * radius, mm(cloud.y) + pz * radius);
        // flattened a little: smoke hugs the ground
        scratch.scale.set(size * radius, size * radius * 0.7, size * radius);
        this.puffs.setMatrixAt(count++, scratch.matrix.compose(scratch.pos, scratch.quat.identity(), scratch.scale));
      }
    }
    this.puffs.count = count;
    markInstancesChanged(this.puffs);
  }

  /** The cloud's drawn radius (mm): the sim's while it blocks sight, then shrinking away over
   *  its thin ticks, so it fades rather than vanishing the moment it stops blocking. */
  private radiusAt(cloud: Cloud, now: number): number {
    const tick = Math.floor(now);
    const thinFrom = cloud.until - SMOKE.thin;
    if (tick < thinFrom) return cloudRadius(cloud, tick);
    return SMOKE.radius * Math.max(0, (cloud.until - now) / Math.max(1, SMOKE.thin)) * 0.8;
  }

  /** A flash and a light for each explosion incident not flashed yet. */
  private startNewBlasts(visible: (x: number, y: number) => boolean): void {
    if (BOOM < 0) return;
    const world = this.view.world;
    // a new world or a restored save starts the ids again
    let maxId = 0;
    for (const incident of world.incidents) maxId = Math.max(maxId, incident.id);
    if (world.incidents.length && maxId < this.lastBlastId) this.lastBlastId = 0;
    let newest = this.lastBlastId;
    for (const incident of world.incidents) {
      if (incident.kind !== BOOM || incident.id <= this.lastBlastId) continue;
      newest = Math.max(newest, incident.id);
      // only fresh ones: a restored save shouldn't replay old explosions
      if (world.tick - incident.tick > 2) continue;
      let white = false;
      let ours = false;
      let floor = 0;
      for (const spot of this.blastSpots.values()) {
        if (spot.x !== incident.x || spot.y !== incident.y) continue;
        floor = spot.floor;
        // a remote charge's goes was NEVER until detonated: match it by place alone
        if (spot.charge) ours = true;
        else {
          if (spot.ours && Math.abs(spot.goes - incident.tick) <= 2) ours = true;
          if (spot.white && Math.abs(spot.goes - incident.tick) <= 2) white = true;
        }
      }
      if (!ours && !visible(incident.x, incident.y)) continue;
      const i = this.nextBlast++ % BLASTS;
      this.blastAt.set([mm(incident.x), floor + 1.2, mm(incident.y)], i * 3);
      this.blastAge[i] = 0;
      this.blastWhite[i] = white ? 1 : 0;
      const light = this.lights[this.nextLight++ % this.lights.length];
      light.position.set(mm(incident.x), floor + 2, mm(incident.y));
      light.color.setHex(white ? BLAST_COLOURS.flashLight : BLAST_COLOURS.light);
      light.intensity = BLAST_BRIGHTNESS * (white ? FLASH_BRIGHTNESS : 1);
      light.userData.peak = light.intensity;
    }
    this.lastBlastId = newest;
  }

  /** Every frame: grow and fade the flashes, dim the lights, face the sprites to the camera. */
  animate(dt: number): void {
    for (const light of this.lights) if (light.intensity > 0) light.intensity = Math.max(0, light.intensity - dt * ((light.userData.peak ?? BLAST_BRIGHTNESS) / BLAST_LIGHT_LIFE));
    let count = 0;
    for (let i = 0; i < BLASTS; i++) {
      const age = this.blastAge[i];
      if (age >= BLAST_LIFE) continue;
      this.blastAge[i] = age + dt;
      const life = 1 - age / BLAST_LIFE;
      const white = this.blastWhite[i] === 1;
      const size = BLAST_SIZE * (white ? FLASH_SIZE : 1) * (0.5 + 0.7 * (1 - life));
      scratch.pos.set(this.blastAt[i * 3], this.blastAt[i * 3 + 1], this.blastAt[i * 3 + 2]);
      this.blastSprites.setMatrixAt(count, scratch.matrix.compose(scratch.pos, this.view.cameraQuat, scratch.scale.set(size, size, 1)));
      this.blastSprites.setColorAt(count++, white ? scratch.color.setRGB(life, life, life) : scratch.color.setRGB(BURST[0] * life, BURST[1] * life, BURST[2] * life));
    }
    this.blastSprites.count = count;
    if (count) markInstancesChanged(this.blastSprites);
  }
}
