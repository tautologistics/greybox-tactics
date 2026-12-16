// SPDX-License-Identifier: Apache-2.0
// Gunfire: a faint line for each recent shot, a red tracer streak flying down every Nth round a
// gun fires (as set in Settings; off draws none) that dimly lights the ground and walls it
// passes, a mark where it lands (an X on a hit, red
// when an agent is hit, a small spark on a miss), and a muzzle flash for each new one (a glow
// and a short flare towards the target, plus a brief light on the walls and people nearby),
// all starting at the tip of the shooter's drawn gun (muzzleOf).
// The lines are only a hint of where shots went: real gunfire shows as tracers, and most
// rounds have none.
// Shots the squad can't see aren't drawn when fog is on: gunfire out of sight is heard, not seen.

import * as THREE from 'three';
import { WEAPONS } from '#theme/content/combat.ts';
import { AGENT, unitById } from '../../sim/index.ts';
import { standY } from '../height.ts';
import { inSquadSight } from '../visibility.ts';
import { Z_AXIS, emptyInstances, markInstancesChanged, mm, scratch, type ViewState } from './kit.ts';

const TRACER_MAX = 96;
/** How bright a shot's line is, against full: barely there (Chris: "fade them out a lot so
 *  that they're very barely visible"); tracers carry the look of gunfire now. */
const LINE_BRIGHTNESS = 0.14;
/** Tracer streaks in flight at once; how fast one flies (m/s, slowed well below a real
 *  round's so the eye can follow it) and how long its streak is (m). */
const STREAKS_MAX = 64;
const STREAK_SPEED = 160;
const STREAK_LENGTH = 2.5;
/** A fixed pool of red lights carried by tracers in flight (the first ones flying get them),
 *  so shaders never recompile; each light's brightness and reach (m). A tracer is a low,
 *  local light: it shows on the ground and walls close by, most in a dark place. */
const TRACER_LIGHTS = 8;
const TRACER_GLOW = 6;
const TRACER_GLOW_REACH = 4;
const MARKS_MAX = 192;
/** Ticks a tracer stays drawn; hit marks last a shot record's whole life (6 ticks). */
const TRACER_TICKS = 2;
const MARK_TICKS = 6;
/** A fixed pool of lights, so shaders never recompile when a fight starts. */
const FLASH_LIGHTS = 6;
/** Muzzle flash sprites alive at once, and how long one shows (seconds). */
const FLASH_SPRITES = 48;
const FLASH_LIFE = 0.07;
/** Peak brightness and reach (m) of a flash's light. */
const FLASH_BRIGHTNESS = 40;
const FLASH_REACH = 8;
/** Seconds a flash's light takes to die away. */
const FLASH_LIGHT_LIFE = 0.11;
/** Where a shot leaves a shooter that isn't drawn as an animated figure (a
 *  plain box far from the view centre): this far out toward the target and
 *  this high above its floor, about where a raised gun's muzzle is (m). A
 *  figure's own drawn muzzle is used whenever there is one. */
const BOX_MUZZLE_OUT = 0.6;
const BOX_MUZZLE_UP = 1.4;

/** A soft round glow (white centre fading to nothing) for muzzle flashes. */
export function glowTexture(): THREE.Texture {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const radius = Math.min(1, Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2));
      const pixel = (y * size + x) * 4;
      pixels[pixel] = 255;
      pixels[pixel + 1] = Math.round(255 * (0.55 + 0.45 * (1 - radius)));
      pixels[pixel + 2] = Math.round(255 * (0.25 + 0.75 * Math.pow(1 - radius, 3)));
      pixels[pixel + 3] = Math.round(255 * Math.pow(1 - radius, 2.2));
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export class Gunfire {
  private tracers: THREE.LineSegments;
  private streaks: THREE.LineSegments;
  /** Per streak: start x, y, z, end x, y, z, length (m) and metres flown (-1 when free). */
  private streakData = new Float32Array(STREAKS_MAX * 8);
  private nextStreak = 0;
  /** Rounds each shooter has fired since the view started, to pick every Nth for a tracer. */
  private roundsFired = new Map<number, number>();
  /** A tracer every this many rounds a gun fires (1: every round); 0 draws none. */
  tracerEvery = 1;
  private hitMarks: THREE.InstancedMesh;
  private lights: THREE.PointLight[] = [];
  private tracerLights: THREE.PointLight[] = [];
  private nextLight = 0;
  private flashSprites: THREE.InstancedMesh;
  /** Per sprite: x, y, z, direction x, direction z, size. */
  private flashData = new Float32Array(FLASH_SPRITES * 6);
  private flashAge = new Float32Array(FLASH_SPRITES).fill(99);
  private nextFlash = 0;
  /** Newest shot already flashed, so each shot flashes once however many frames it is drawn. */
  private lastFlashedTick = -1;

  private view: ViewState;
  /** The tip of a shooter's drawn gun and the way it points (scene metres),
   *  or undefined when it isn't drawn with a gun (set by the scene to the
   *  animated figures' muzzleOf). Flashes and tracers start here. */
  muzzleOf: (id: number) => { at: THREE.Vector3; along: THREE.Vector3 } | undefined = () => undefined;

  constructor(view: ViewState) {
    this.view = view;
    const scene = view.scene;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRACER_MAX * 6), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRACER_MAX * 6), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    this.tracers = new THREE.LineSegments(
      geo,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.tracers.frustumCulled = false;
    this.tracers.renderOrder = 8;
    const streakGeo = new THREE.BufferGeometry();
    streakGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(STREAKS_MAX * 6), 3).setUsage(THREE.DynamicDrawUsage));
    streakGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(STREAKS_MAX * 6), 3).setUsage(THREE.DynamicDrawUsage));
    streakGeo.setDrawRange(0, 0);
    this.streaks = new THREE.LineSegments(streakGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.streaks.frustumCulled = false;
    this.streaks.renderOrder = 9;
    for (let i = 0; i < STREAKS_MAX; i++) this.streakData[i * 8 + 7] = -1;
    const glowMat = { color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };
    this.hitMarks = emptyInstances(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ ...glowMat, depthTest: false }), MARKS_MAX);
    this.hitMarks.renderOrder = 9;
    this.flashSprites = emptyInstances(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ ...glowMat, map: glowTexture() }), FLASH_SPRITES * 2);
    this.flashSprites.renderOrder = 9;
    scene.add(this.tracers, this.streaks, this.hitMarks, this.flashSprites);
    for (let i = 0; i < FLASH_LIGHTS; i++) {
      const light = new THREE.PointLight(0xffc870, 0, FLASH_REACH, 1.4);
      this.lights.push(light);
      scene.add(light);
    }
    for (let i = 0; i < TRACER_LIGHTS; i++) {
      const light = new THREE.PointLight(0xff2010, 0, TRACER_GLOW_REACH, 1.5);
      this.tracerLights.push(light);
      scene.add(light);
    }
  }

  /** Height (metres) that a shot's shooter or target stands at. */
  private floorOf(id: number, x: number, y: number): number {
    const unit = id ? unitById(this.view.world, id) : undefined;
    return unit && unit.layer ? standY(this.view.world.map, unit.layer, x, y) : 0;
  }

  /** Draw the tracers and hit marks of recent shots, and start a flash for each new one. */
  sync(): void {
    const world = this.view.world;
    const fogged = this.view.fogMode !== 'off';
    const visible = (x: number, y: number): boolean => !fogged || inSquadSight(world, x, y);
    const positionAttr = this.tracers.geometry.getAttribute('position') as THREE.BufferAttribute;
    const colourAttr = this.tracers.geometry.getAttribute('color') as THREE.BufferAttribute;
    const positions = positionAttr.array as Float32Array;
    const colours = colourAttr.array as Float32Array;
    let tracers = 0;
    let lightsLit = 0;
    for (const shot of world.shots) {
      const age = world.tick - shot.tick;
      if (age > TRACER_TICKS || tracers >= TRACER_MAX) continue;
      if (!visible(shot.x0, shot.y0) && !visible(shot.x1, shot.y1)) continue;
      const shooterFloor = this.floorOf(shot.from, shot.x0, shot.y0);
      const targetFloor = this.floorOf(shot.to, shot.x1, shot.y1);
      const landX = mm(shot.x1);
      const landY = targetFloor + (shot.hit ? 0.8 : 0.4);
      const landZ = mm(shot.y1);
      // the shot leaves the end of the gun as drawn; a shooter shown as a
      // plain box has no gun drawn, so a raised gun's height is assumed
      const length = Math.hypot(shot.x1 - shot.x0, shot.y1 - shot.y0) || 1;
      let dx = (shot.x1 - shot.x0) / length;
      let dz = (shot.y1 - shot.y0) / length;
      const drawn = this.muzzleOf(shot.from);
      let mx = mm(shot.x0) + dx * BOX_MUZZLE_OUT;
      let my = shooterFloor + BOX_MUZZLE_UP;
      let mz = mm(shot.y0) + dz * BOX_MUZZLE_OUT;
      if (drawn) {
        mx = drawn.at.x;
        my = drawn.at.y;
        mz = drawn.at.z;
        const flat = Math.hypot(drawn.along.x, drawn.along.z);
        if (flat > 1e-3) {
          dx = drawn.along.x / flat;
          dz = drawn.along.z / flat;
        }
      }
      positions.set([mx, my, mz, landX, landY, landZ], tracers * 6);
      const brightness = (1 - age * 0.35) * LINE_BRIGHTNESS;
      const colour = shot.hit ? [1 * brightness, 0.78 * brightness, 0.35 * brightness] : [0.75 * brightness, 0.65 * brightness, 0.45 * brightness];
      // bright at the muzzle, fading towards the target
      colours.set([colour[0], colour[1], colour[2], colour[0] * 0.4, colour[1] * 0.4, colour[2] * 0.4], tracers * 6);
      tracers++;
      if (shot.tick <= this.lastFlashedTick) continue;
      const weapon = WEAPONS[shot.weapon];
      // every Nth round a gun fires is a tracer, the first of a burst among them
      const fired = this.roundsFired.get(shot.from) ?? 0;
      this.roundsFired.set(shot.from, fired + 1);
      if (this.tracerEvery > 0 && fired % this.tracerEvery === 0) this.startStreak(mx, my, mz, landX, landY, landZ);
      // heavier guns flash bigger
      this.startFlash(mx, my, mz, dx, dz, 0.35 + Math.min(0.45, (weapon ? weapon.damage : 20) / 90));
      if (lightsLit < FLASH_LIGHTS) {
        const light = this.lights[this.nextLight++ % FLASH_LIGHTS];
        light.position.set(mx, my, mz);
        light.intensity = FLASH_BRIGHTNESS;
        lightsLit++;
      }
    }
    positionAttr.needsUpdate = colourAttr.needsUpdate = true;
    this.tracers.geometry.setDrawRange(0, tracers * 2);
    this.syncHitMarks(visible);
    for (const shot of world.shots) if (shot.tick > this.lastFlashedTick) this.lastFlashedTick = shot.tick;
    // a new world or a restored save starts the clock again
    if (this.lastFlashedTick > world.tick) {
      this.lastFlashedTick = -1;
      this.roundsFired.clear();
    }
  }

  private syncHitMarks(visible: (x: number, y: number) => boolean): void {
    const world = this.view.world;
    const quat = this.view.cameraQuat;
    let count = 0;
    for (const shot of world.shots) {
      if (count + 2 > MARKS_MAX) break;
      if (!visible(shot.x1, shot.y1)) continue;
      const age = world.tick - shot.tick;
      const brightness = Math.max(0, 1 - age / MARK_TICKS);
      const at = scratch.vec.set(mm(shot.x1), this.floorOf(shot.to, shot.x1, shot.y1) + (shot.hit ? 1.0 : 0.15), mm(shot.y1));
      if (shot.hit) {
        const size = 0.35 + age * 0.05;
        const target = shot.to ? unitById(world, shot.to) : undefined;
        const tint = target && target.kind === AGENT ? [1, 0.25, 0.2] : [1, 1, 1];
        // an X: two thin bars at right angles, facing the screen
        for (const angle of [Math.PI / 4, -Math.PI / 4]) {
          scratch.quat.copy(quat).multiply(scratch.quat2.setFromAxisAngle(Z_AXIS, angle));
          this.hitMarks.setMatrixAt(count, scratch.matrix.compose(at, scratch.quat, scratch.scale.set(size, 0.07, 1)));
          this.hitMarks.setColorAt(count++, scratch.color.setRGB(tint[0] * brightness, tint[1] * brightness, tint[2] * brightness));
        }
      } else {
        const size = 0.12 + age * 0.03;
        this.hitMarks.setMatrixAt(count, scratch.matrix.compose(at, quat, scratch.scale.set(size, size, 1)));
        this.hitMarks.setColorAt(count++, scratch.color.setRGB(0.6 * brightness, 0.55 * brightness, 0.45 * brightness));
      }
    }
    this.hitMarks.count = count;
    markInstancesChanged(this.hitMarks);
  }

  /** Send a tracer streak from the muzzle (x0, y0, z0) to where the round lands (x1, y1, z1). */
  private startStreak(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    const i = this.nextStreak++ % STREAKS_MAX;
    const length = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    this.streakData.set([x0, y0, z0, x1, y1, z1, length, 0], i * 8);
  }

  /** Fly the tracers on by `gameDt` seconds of game time (0 while paused, so they hang in
   *  the air), drawing each as a red streak whose head runs from muzzle to landing, the first
   *  TRACER_LIGHTS of them carrying a dim red light at the head. */
  flyTracers(gameDt: number): void {
    const positionAttr = this.streaks.geometry.getAttribute('position') as THREE.BufferAttribute;
    const colourAttr = this.streaks.geometry.getAttribute('color') as THREE.BufferAttribute;
    const positions = positionAttr.array as Float32Array;
    const colours = colourAttr.array as Float32Array;
    const data = this.streakData;
    let count = 0;
    let lit = 0;
    for (let i = 0; i < STREAKS_MAX; i++) {
      const o = i * 8;
      if (data[o + 7] < 0) continue;
      const length = Math.max(0.001, data[o + 6]);
      const flown = data[o + 7] + gameDt * STREAK_SPEED;
      // gone once its tail has reached where the round landed
      if (flown - STREAK_LENGTH >= length) {
        data[o + 7] = -1;
        continue;
      }
      data[o + 7] = flown;
      const head = Math.min(1, flown / length);
      const tail = Math.max(0, (flown - STREAK_LENGTH) / length);
      for (let k = 0; k < 3; k++) {
        positions[count * 6 + k] = data[o + k] + (data[o + 3 + k] - data[o + k]) * tail;
        positions[count * 6 + 3 + k] = data[o + k] + (data[o + 3 + k] - data[o + k]) * head;
      }
      // a dark red tail to a bright red head
      colours.set([0.35, 0.02, 0.01, 1, 0.18, 0.1], count * 6);
      if (lit < TRACER_LIGHTS) {
        const light = this.tracerLights[lit++];
        light.position.set(positions[count * 6 + 3], positions[count * 6 + 4], positions[count * 6 + 5]);
        light.intensity = TRACER_GLOW;
      }
      count++;
    }
    for (let i = lit; i < TRACER_LIGHTS; i++) this.tracerLights[i].intensity = 0;
    positionAttr.needsUpdate = colourAttr.needsUpdate = true;
    this.streaks.geometry.setDrawRange(0, count * 2);
  }

  /** Start a muzzle flash at (x, y, z) metres, pointing along (dx, dz). */
  private startFlash(x: number, y: number, z: number, dx: number, dz: number, size: number): void {
    const i = this.nextFlash++ % FLASH_SPRITES;
    this.flashData.set([x, y, z, dx, dz, size], i * 6);
    this.flashAge[i] = 0;
  }

  /** Every frame: age the flashes and their lights, and turn the sprites to face the camera. */
  animate(dt: number): void {
    for (const light of this.lights) if (light.intensity > 0) light.intensity = Math.max(0, light.intensity - dt * (FLASH_BRIGHTNESS / FLASH_LIGHT_LIFE));
    const quat = this.view.cameraQuat;
    const right = this.view.cameraRight;
    const up = this.view.cameraUp;
    const flashData = this.flashData;
    let count = 0;
    for (let i = 0; i < FLASH_SPRITES; i++) {
      const age = this.flashAge[i];
      if (age >= FLASH_LIFE) continue;
      this.flashAge[i] = age + dt;
      const offset = i * 6;
      const life = 1 - age / FLASH_LIFE;
      const size = flashData[offset + 5];
      // a round glow at the muzzle, flickering a little
      const flicker = 0.85 + (0.3 * ((i * 7919 + Math.floor(age * 240)) % 5)) / 4;
      this.flashSprites.setMatrixAt(count, scratch.matrix.compose(scratch.pos.set(flashData[offset], flashData[offset + 1], flashData[offset + 2]), quat, scratch.scale.set(size * flicker, size * flicker, 1)));
      this.flashSprites.setColorAt(count++, scratch.color.setRGB(1 * life, 0.85 * life, 0.55 * life));
      // a short flare towards the target, turned to match its direction on screen
      scratch.vec.set(flashData[offset + 3], 0, flashData[offset + 4]);
      const angle = Math.atan2(scratch.vec.dot(up), scratch.vec.dot(right));
      const length = size * 2.2;
      scratch.pos.set(flashData[offset] + flashData[offset + 3] * length * 0.4, flashData[offset + 1], flashData[offset + 2] + flashData[offset + 4] * length * 0.4);
      scratch.quat.copy(quat).multiply(scratch.quat2.setFromAxisAngle(Z_AXIS, angle));
      this.flashSprites.setMatrixAt(count, scratch.matrix.compose(scratch.pos, scratch.quat, scratch.scale.set(length, size * 0.45, 1)));
      this.flashSprites.setColorAt(count++, scratch.color.setRGB(1 * life, 0.7 * life, 0.3 * life));
    }
    this.flashSprites.count = count;
    if (count) markInstancesChanged(this.flashSprites);
  }
}
