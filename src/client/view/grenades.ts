// Grenades and smoke on screen: a grenade in flight follows a high arc from the thrower's
// hand to where it lands, then lies on the ground until it goes off; each explosion (a
// grenade's or a car's) gives a big flash and a burst of light; a smoke cloud is a cluster
// of soft grey puffs that swells as it spreads and shrinks away as it thins.
// With fog on, grenades, flashes and clouds out of the squad's sight aren't drawn: the
// explosion is heard, not seen. A cloud is drawn if its centre or any point just outside its
// rim is in sight: smoke stops the squad's sight at its edge, so its inside never is.

import * as THREE from 'three';
import { SMOKE } from '../../content/combat.ts';
import { EVENT_KINDS } from '../../content/events.ts';
import { FRAG, cloudRadius, unitById, type Cloud } from '../../sim/index.ts';
import { standY } from '../height.ts';
import { inSquadSight } from '../visibility.ts';
import { glowTexture } from './shots.ts';
import { emptyInstances, markInstancesChanged, mm, scratch, type ViewState } from './kit.ts';

const GRENADES_MAX = 32;
/** Puffs per cloud, and the most clouds drawn at once. */
const PUFFS = 7;
const CLOUDS_MAX = 24;
/** Height (m) of the arc's top above the straighter line, per metre thrown, and at least. */
const ARC_PER_METRE = 0.22;
const ARC_MIN = 1.2;
/** Blast flash: sprites alive at once, how long one shows (s), its size (m). */
const BLASTS = 8;
const BLAST_LIFE = 0.35;
const BLAST_SIZE = 7;
/** Blast light: peak brightness, reach (m) and seconds to die away. */
const BLAST_BRIGHTNESS = 160;
const BLAST_REACH = 18;
const BLAST_LIGHT_LIFE = 0.4;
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

export class GrenadeView {
  private bodies: THREE.InstancedMesh;
  private puffs: THREE.InstancedMesh;
  private blastSprites: THREE.InstancedMesh;
  private blastAt = new Float32Array(BLASTS * 3);
  private blastAge = new Float32Array(BLASTS).fill(99);
  private nextBlast = 0;
  private lights: THREE.PointLight[] = [];
  private nextLight = 0;
  /** Newest explosion incident already flashed, so each flashes once. */
  private lastBlastId = 0;
  private view: ViewState;

  constructor(view: ViewState) {
    this.view = view;
    this.bodies = emptyInstances(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshLambertMaterial({ color: 0x4a5a3a }), GRENADES_MAX);
    this.puffs = emptyInstances(
      new THREE.SphereGeometry(1, 14, 10),
      new THREE.MeshLambertMaterial({ color: 0xb8bcc2, transparent: true, opacity: 0.55, depthWrite: false }),
      CLOUDS_MAX * PUFFS,
    );
    this.puffs.renderOrder = 7;
    this.blastSprites = emptyInstances(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: 0xffffff, map: glowTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      BLASTS,
    );
    this.blastSprites.renderOrder = 9;
    view.scene.add(this.bodies, this.puffs, this.blastSprites);
    // two pooled lights: blasts are rare, and a fixed pool keeps shaders from recompiling
    for (let i = 0; i < 2; i++) {
      const light = new THREE.PointLight(0xffb060, 0, BLAST_REACH, 1.2);
      this.lights.push(light);
      view.scene.add(light);
    }
  }

  /** Draw grenades and clouds for this frame; alpha (0..1) is how far we are towards the next tick. */
  sync(alpha: number): void {
    const world = this.view.world;
    const fogged = this.view.fogMode !== 'off';
    const visible = (x: number, y: number): boolean => !fogged || inSquadSight(world, x, y);
    const now = world.tick + alpha;
    let count = 0;
    for (const thrown of world.throws) {
      if (count >= GRENADES_MAX || now < thrown.at) continue;
      if (!visible(thrown.x, thrown.y) && !visible(thrown.x0, thrown.y0)) continue;
      const thrower = unitById(world, thrown.by);
      const startY = (thrower && thrower.layer ? standY(world.map, thrower.layer, thrown.x0, thrown.y0) : 0) + 1.6;
      let x: number, y: number, z: number;
      if (now >= thrown.lands) {
        x = mm(thrown.x);
        y = 0.11;
        z = mm(thrown.y);
      } else {
        // a parabola from hand to ground, highest in the middle
        const t = (now - thrown.at) / Math.max(1, thrown.lands - thrown.at);
        const length = Math.hypot(thrown.x - thrown.x0, thrown.y - thrown.y0) / 1000;
        x = mm(thrown.x0 + (thrown.x - thrown.x0) * t);
        z = mm(thrown.y0 + (thrown.y - thrown.y0) * t);
        y = startY * (1 - t) + 0.11 * t + 4 * Math.max(ARC_MIN, length * ARC_PER_METRE) * t * (1 - t);
      }
      // frags are olive, smoke grenades grey
      this.bodies.setMatrixAt(count, scratch.matrix.compose(scratch.pos.set(x, y, z), scratch.quat.identity(), scratch.scale.set(1, 1, 1)));
      this.bodies.setColorAt(count++, scratch.color.setHex(thrown.kind === FRAG ? 0x56683e : 0x9aa0a8));
    }
    this.bodies.count = count;
    markInstancesChanged(this.bodies);
    this.syncClouds(now, visible);
    this.startNewBlasts(visible);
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
        scratch.pos.set(mm(cloud.x) + px * radius, py * radius, mm(cloud.y) + pz * radius);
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
      if (world.tick - incident.tick > 2 || !visible(incident.x, incident.y)) continue;
      const i = this.nextBlast++ % BLASTS;
      this.blastAt.set([mm(incident.x), 1.2, mm(incident.y)], i * 3);
      this.blastAge[i] = 0;
      const light = this.lights[this.nextLight++ % this.lights.length];
      light.position.set(mm(incident.x), 2, mm(incident.y));
      light.intensity = BLAST_BRIGHTNESS;
    }
    this.lastBlastId = newest;
  }

  /** Every frame: grow and fade the flashes, dim the lights, face the sprites to the camera. */
  animate(dt: number): void {
    for (const light of this.lights) if (light.intensity > 0) light.intensity = Math.max(0, light.intensity - dt * (BLAST_BRIGHTNESS / BLAST_LIGHT_LIFE));
    let count = 0;
    for (let i = 0; i < BLASTS; i++) {
      const age = this.blastAge[i];
      if (age >= BLAST_LIFE) continue;
      this.blastAge[i] = age + dt;
      const life = 1 - age / BLAST_LIFE;
      const size = BLAST_SIZE * (0.5 + 0.7 * (1 - life));
      scratch.pos.set(this.blastAt[i * 3], this.blastAt[i * 3 + 1], this.blastAt[i * 3 + 2]);
      this.blastSprites.setMatrixAt(count, scratch.matrix.compose(scratch.pos, this.view.cameraQuat, scratch.scale.set(size, size, 1)));
      this.blastSprites.setColorAt(count++, scratch.color.setRGB(life, 0.8 * life, 0.5 * life));
    }
    this.blastSprites.count = count;
    if (count) markInstancesChanged(this.blastSprites);
  }
}
