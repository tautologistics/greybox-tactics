// SPDX-License-Identifier: Apache-2.0
// The animation lab shooter's gunfire, drawn the way the game draws its own:
// a glow and a short flare at the muzzle with a brief warm light, a faint
// line from the muzzle to where the shot lands (one per pellet for a
// shotgun), a tracer round flying down the first of them (tracerFx.ts, the
// game's own tracers), and a mark where it lands.
// Marks on the target post stay a while (fading out by MARK_LIFE seconds) so
// a run of shots shows the gun's spread as a group of holes; shots that miss
// the post leave a brief spark where they hit the ground.
// Everything is in the station's own space and ages with the lab's
// animation clock, so pausing or slowing the lab holds the effects with it.

import * as THREE from 'three';
import { glowTexture } from '../view/glow.ts';
import { TracerFx, type TracerTune } from '../view/tracerFx.ts';

/** How long a flash shows, its light takes to die, a shot's faint line and a
 *  ground spark last, seconds: the game's values (a line shows for 3 ticks). */
const FLASH_LIFE = 0.07;
const FLASH_LIGHT_LIFE = 0.11;
const LINE_LIFE = 0.15;
const SPARK_LIFE = 0.25;
/** Peak brightness and reach (m) of the flash's light, as in the game. */
const FLASH_BRIGHTNESS = 40;
const FLASH_REACH = 8;
/** A hole on the post: drawn at full strength until MARK_HOLD, then fading,
 *  gone at MARK_LIFE (seconds). */
const MARK_HOLD = 7;
const MARK_LIFE = 10;
/** Most holes kept at once: enough for the shotgun's 8 pellets a shot over
 *  the 10 s a hole lasts. */
const MARKS_MAX = 64;
/** Most lines one shot draws (a shotgun's pellets). */
const PELLETS_MAX = 12;
/** How far a shot that hits nothing is drawn, metres. */
const SHOT_RANGE = 30;

/** The face a shot can hit: an upright rectangle facing +z (the shooter). */
export interface TargetFace {
  /** Centre of the face. */
  centre: THREE.Vector3;
  halfWidth: number;
  halfHeight: number;
}

/** Where one shot ended up. */
export interface ShotResult {
  /** Where the shot stopped: on the face, on the ground, or at SHOT_RANGE. */
  end: THREE.Vector3;
  hitFace: boolean;
}

interface Mark {
  mesh: THREE.Mesh;
  age: number;
}

export class ShotFx {
  readonly group = new THREE.Group();
  private readonly glow: THREE.Sprite;
  private readonly flare: THREE.Mesh;
  private readonly light = new THREE.PointLight(0xffc870, 0, FLASH_REACH, 1.4);
  /** One faint line per pellet, only the first `pellets` of them drawn. */
  private readonly tracer: THREE.LineSegments;
  /** Tracer rounds in flight: a few at once at the fastest rates, one with a light. */
  private readonly rounds = new TracerFx(8, 1);
  private readonly spark: THREE.Sprite;
  private readonly marks: Mark[] = [];
  private readonly markGeo = new THREE.CircleGeometry(0.014, 12);
  private flashAge = 99;
  private tracerAge = 99;
  private sparkAge = 99;
  /** The size of the latest flash, metres. */
  private flashSize = 0.8;

  constructor() {
    const texture = glowTexture();
    const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, map: texture };
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ ...additive, color: 0xffd9a0 }));
    this.glow.visible = false;
    // The flare is two crossed quads along the barrel, so it reads as a
    // streak from any side without needing the camera.
    const flareMat = new THREE.MeshBasicMaterial({ ...additive, color: 0xffb860, side: THREE.DoubleSide });
    const quad = new THREE.PlaneGeometry(1, 1).rotateY(Math.PI / 2).translate(0, 0, 0.5);
    this.flare = new THREE.Mesh(quad, flareMat);
    this.flare.add(new THREE.Mesh(quad.clone().rotateZ(Math.PI / 2), flareMat));
    this.flare.visible = false;
    const tracerGeo = new THREE.BufferGeometry();
    tracerGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PELLETS_MAX * 6), 3));
    // the game's missed-shot colour, brighter at the muzzle than the far end;
    // its brightness is the Tracers line setting, applied in update()
    const colours: number[] = [];
    for (let i = 0; i < PELLETS_MAX; i++) colours.push(0.75, 0.65, 0.45, 0.3, 0.26, 0.18);
    tracerGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colours), 3));
    this.tracer = new THREE.LineSegments(tracerGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.tracer.visible = false;
    this.tracer.frustumCulled = false;
    this.spark = new THREE.Sprite(new THREE.SpriteMaterial({ ...additive, color: 0xffc080 }));
    this.spark.visible = false;
    this.group.add(this.glow, this.flare, this.light, this.tracer, this.rounds.group, this.spark);
  }

  /** Fire one shot from `muzzle` along `along` at `face`: `pellets` of them
   *  (a shotgun's), each strayed at random up to `spreadDeg`, with a flash
   *  `flashSize` metres across (the game sizes it by the gun's damage), and a
   *  tracer round down the first pellet's line flying at `tracerSpeed` m/s.
   *  Returns where each pellet landed. */
  fire(muzzle: THREE.Vector3, along: THREE.Vector3, spreadDeg: number, face: TargetFace, pellets = 1, flashSize = 0.8, tracerSpeed = 200): ShotResult[] {
    const count = Math.max(1, Math.min(PELLETS_MAX, Math.round(pellets)));
    // flash: glow, flare and light at the muzzle
    this.flashAge = 0;
    this.flashSize = flashSize;
    this.glow.position.copy(muzzle);
    this.flare.position.copy(muzzle);
    this.flare.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), along.clone().normalize());
    this.light.position.copy(muzzle);
    this.light.intensity = FLASH_BRIGHTNESS;
    // a tracer, and a hole or a spark, per pellet
    this.tracerAge = 0;
    const pos = this.tracer.geometry.getAttribute('position') as THREE.BufferAttribute;
    const results: ShotResult[] = [];
    for (let i = 0; i < count; i++) {
      const result = landing(muzzle, strayed(along, THREE.MathUtils.degToRad(spreadDeg)), face);
      results.push(result);
      pos.setXYZ(i * 2, muzzle.x, muzzle.y, muzzle.z);
      pos.setXYZ(i * 2 + 1, result.end.x, result.end.y, result.end.z);
      if (i === 0) this.rounds.launch(muzzle.x, muzzle.y, muzzle.z, result.end.x, result.end.y, result.end.z, tracerSpeed);
      if (result.hitFace) this.addMark(result.end, face);
      else if (result.end.y <= 0.001) {
        this.sparkAge = 0;
        this.spark.position.copy(result.end);
      }
    }
    pos.needsUpdate = true;
    this.tracer.geometry.setDrawRange(0, count * 2);
    this.tracer.geometry.computeBoundingSphere();
    return results;
  }

  /** How many holes are on the post now. */
  get markCount(): number {
    return this.marks.length;
  }

  /** Age everything by dt seconds of animation and redraw, tracers and lines
   *  as `look` says. */
  update(dt: number, look: TracerTune): void {
    this.flashAge += dt;
    this.tracerAge += dt;
    this.sparkAge += dt;
    const flash = this.flashAge < FLASH_LIFE ? 1 - this.flashAge / FLASH_LIFE : 0;
    this.glow.visible = this.flare.visible = flash > 0;
    if (flash > 0) {
      // flickering, as the game's flash does
      const flicker = 0.85 + 0.3 * ((Math.floor(this.flashAge * 240) * 7) % 5) / 4;
      const size = this.flashSize * flicker;
      this.glow.scale.set(size, size, 1);
      (this.glow.material as THREE.SpriteMaterial).opacity = flash;
      this.flare.scale.set(size * 0.45, size * 0.45, size * 2.2 * 0.6);
      (this.flare.material as THREE.MeshBasicMaterial).opacity = flash;
    }
    this.light.intensity = Math.max(0, this.light.intensity - dt * (FLASH_BRIGHTNESS / FLASH_LIGHT_LIFE));
    this.tracer.visible = this.tracerAge < LINE_LIFE && look.line > 0;
    // as the game fades a line: a third dimmer each tick
    if (this.tracer.visible) (this.tracer.material as THREE.LineBasicMaterial).opacity = Math.min(1, look.line / 100) * Math.max(0, 1 - (0.35 * this.tracerAge) / 0.05);
    this.rounds.update(dt, look);
    this.spark.visible = this.sparkAge < SPARK_LIFE;
    if (this.spark.visible) {
      const life = 1 - this.sparkAge / SPARK_LIFE;
      this.spark.scale.setScalar(0.18 * life + 0.04);
      (this.spark.material as THREE.SpriteMaterial).opacity = life;
    }
    for (let i = this.marks.length - 1; i >= 0; i--) {
      const mark = this.marks[i];
      mark.age += dt;
      if (mark.age >= MARK_LIFE) {
        this.group.remove(mark.mesh);
        (mark.mesh.material as THREE.Material).dispose();
        this.marks.splice(i, 1);
        continue;
      }
      const fade = mark.age <= MARK_HOLD ? 1 : 1 - (mark.age - MARK_HOLD) / (MARK_LIFE - MARK_HOLD);
      (mark.mesh.material as THREE.MeshBasicMaterial).opacity = fade;
    }
  }

  /** Clear every hole and effect (the station's figure jumped). */
  clear(): void {
    for (const mark of this.marks) {
      this.group.remove(mark.mesh);
      (mark.mesh.material as THREE.Material).dispose();
    }
    this.marks.length = 0;
    this.flashAge = this.tracerAge = this.sparkAge = 99;
    this.light.intensity = 0;
    this.rounds.clear();
    this.glow.visible = this.flare.visible = this.tracer.visible = this.spark.visible = false;
  }

  private addMark(at: THREE.Vector3, face: TargetFace): void {
    if (this.marks.length >= MARKS_MAX) {
      const oldest = this.marks.shift()!;
      this.group.remove(oldest.mesh);
      (oldest.mesh.material as THREE.Material).dispose();
    }
    // a dark hole just proud of the face, so it doesn't flicker into the wood
    const mesh = new THREE.Mesh(this.markGeo, new THREE.MeshBasicMaterial({ color: 0x1a0d08, transparent: true, depthWrite: false }));
    mesh.position.set(at.x, at.y, face.centre.z + 0.002);
    this.group.add(mesh);
    this.marks.push({ mesh, age: 0 });
  }
}

/** `along` turned by a random angle up to `spread` radians, spread evenly
 *  over the disc of directions it covers. */
export function strayed(along: THREE.Vector3, spread: number): THREE.Vector3 {
  const dir = along.clone().normalize();
  if (spread <= 0) return dir;
  const helper = Math.abs(dir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const side = new THREE.Vector3().crossVectors(dir, helper).normalize();
  const up = new THREE.Vector3().crossVectors(side, dir);
  const off = Math.tan(spread) * Math.sqrt(Math.random());
  const turn = Math.random() * Math.PI * 2;
  return dir.addScaledVector(side, off * Math.cos(turn)).addScaledVector(up, off * Math.sin(turn)).normalize();
}

/** Where a shot from `from` along `dir` stops: on the face, else on the
 *  ground (y = 0), else SHOT_RANGE away. */
export function landing(from: THREE.Vector3, dir: THREE.Vector3, face: TargetFace): ShotResult {
  if (dir.z < 0) {
    const t = (face.centre.z - from.z) / dir.z;
    if (t > 0) {
      const at = from.clone().addScaledVector(dir, t);
      if (Math.abs(at.x - face.centre.x) <= face.halfWidth && Math.abs(at.y - face.centre.y) <= face.halfHeight) return { end: at, hitFace: true };
    }
  }
  if (dir.y < 0) {
    const t = -from.y / dir.y;
    if (t <= SHOT_RANGE) return { end: from.clone().addScaledVector(dir, t).setY(0), hitFace: false };
  }
  return { end: from.clone().addScaledVector(dir, SHOT_RANGE), hitFace: false };
}
