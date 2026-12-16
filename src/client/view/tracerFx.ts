// SPDX-License-Identifier: Apache-2.0
// Tracer rounds, drawn the same way in the game and in the animation lab's shooting station:
// a small glowing red round (the source of the red light it casts) flying from the muzzle to
// where the shot lands at its gun's bullet speed, a tail behind it that fades out, and a dim
// red light at the round. The tail stands in for persistence of vision: the eye keeps seeing a
// bright point for a moment after it has moved on, so a real tracer reads as a short streak
// that is brightest at the round and fades behind it. A round shows at the muzzle the frame it
// is fired and at the landing point the frame it lands, so even a short, fast shot is seen; the
// tail then stays where it was and fades out over the Afterglow time (the eye's afterimage),
// rather than vanishing as fast as the round flew (a rifle round crosses the lab's 4 m in 19 ms,
// about one frame).
// How it looks (speed share, tail length and fall-off, brightness, glow) is the lab's Tracers
// settings (TracerTune), shared by every gun; each gun's own bullet speed is its `velocity`
// in the weapons table.

import * as THREE from 'three';
import { glowTexture } from './glow.ts';

/** How tracers look, for every gun: the animation lab's Tracers settings. */
export interface TracerTune {
  /** Share of a round's real speed it is drawn flying at, %: real rounds cross a street in a
   *  few hundredths of a second, too fast for the eye to follow on a screen. */
  speed: number;
  /** Length of the fading tail behind the round, metres. */
  tail: number;
  /** Seconds the tail takes to fade out once the round has landed (the eye's afterimage). */
  afterglow: number;
  /** How fast the tail dims from the round back: 1 dims evenly along it, 2 and up drop off
   *  quickly so only the part near the round is bright. */
  fade: number;
  /** Brightness of the round and its tail, 1 = as designed. */
  brightness: number;
  /** How big the round's glow is drawn, metres across. */
  size: number;
  /** Brightness of the red light the round casts (0: none) and how far it reaches, metres. */
  glow: number;
  reach: number;
  /** Brightness of every shot's faint line (tracer or not), % of full. */
  line: number;
}

/** Defaults: Chris (2026-12-16) asked for a fainter shot line, a visible round as the light's
 *  source and a fading tail; the old streak flew at 160 m/s, about this share of a rifle round. */
export const TRACER_DEFAULTS: TracerTune = { speed: 25, tail: 4, afterglow: 0.12, fade: 2, brightness: 1, size: 0.18, glow: 6, reach: 4, line: 8 };

/** Where a tracer is drawn after flying `flown` metres along a shot `length` metres long with a
 *  tail `tail` metres long: the round's distance along the shot (at most the landing point),
 *  the tail's far end, and whether the round is still in flight. */
export function tracerSpan(flown: number, length: number, tail: number): { head: number; end: number; flying: boolean } {
  const head = Math.min(flown, length);
  const end = Math.max(0, Math.min(head, head - tail));
  return { head, end, flying: flown < length };
}

/** How bright (0 to 1) a landed tracer's tail still is `age` seconds after landing, fading out
 *  evenly over `afterglow` seconds (none: gone at once). */
export function afterglowLeft(age: number, afterglow: number): number {
  return afterglow > 0 ? Math.max(0, 1 - age / afterglow) : age > 0 ? 0 : 1;
}

/** Brightness (0 to 1) of the tail `behind` metres behind where the round is (or would be, once
 *  it has landed): 1 at the round, falling to 0 at `tail` metres, sooner the larger `fade`. */
export function tailBrightness(behind: number, tail: number, fade: number): number {
  if (tail <= 0) return behind <= 0 ? 1 : 0;
  const share = Math.max(0, Math.min(1, 1 - behind / tail));
  return Math.pow(share, Math.max(0.1, fade));
}

/** Pieces each tail is drawn in, so its brightness can fall off along it. */
const TAIL_PIECES = 10;
/** The tail's colour at full brightness at the round, and the round's glow colour (the glow
 *  texture's white centre makes its core hotter, an orange-white, with red edges). */
const TAIL_RGB = [1, 0.16, 0.07];
const ROUND_RGB = [1, 0.55, 0.4];

export class TracerFx {
  readonly group = new THREE.Group();
  private readonly tails: THREE.LineSegments;
  private readonly rounds: THREE.Sprite[] = [];
  private readonly roundMaterial: THREE.SpriteMaterial;
  private readonly lights: THREE.PointLight[] = [];
  /** Per tracer: start x, y, z, end x, y, z, length (m), speed (m/s), metres flown (-1 when free). */
  private readonly data: Float32Array;
  /** Per tracer: 1 until its first frame is drawn (at the muzzle). */
  private readonly fresh: Uint8Array;
  /** Per tracer: seconds since it landed, -1 while it flies. */
  private readonly landedFor: Float32Array;
  private next = 0;
  private readonly max: number;

  /** `max` tracers in flight at once; the first `lights` of them carry a light (a fixed pool,
   *  so shaders never recompile when a fight starts). */
  constructor(max: number, lights: number) {
    this.max = max;
    this.data = new Float32Array(max * 9);
    this.fresh = new Uint8Array(max);
    this.landedFor = new Float32Array(max).fill(-1);
    for (let i = 0; i < max; i++) this.data[i * 9 + 8] = -1;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * TAIL_PIECES * 6), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(max * TAIL_PIECES * 6), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    this.tails = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.tails.frustumCulled = false;
    this.tails.renderOrder = 9;
    this.group.add(this.tails);
    // a sprite faces the camera in both the game's views and the lab, sized in metres
    this.roundMaterial = new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < max; i++) {
      const round = new THREE.Sprite(this.roundMaterial);
      round.visible = false;
      round.renderOrder = 10;
      this.rounds.push(round);
      this.group.add(round);
    }
    for (let i = 0; i < lights; i++) {
      const light = new THREE.PointLight(0xff2010, 0, 4, 1.5);
      this.lights.push(light);
      this.group.add(light);
    }
  }

  /** Fire a tracer from (x0, y0, z0) to where it lands (x1, y1, z1), flying at `speed` m/s
   *  (the gun's bullet speed times the speed share). */
  launch(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, speed: number): void {
    const i = this.next++ % this.max;
    this.data.set([x0, y0, z0, x1, y1, z1, Math.hypot(x1 - x0, y1 - y0, z1 - z0), Math.max(1, speed), 0], i * 9);
    this.fresh[i] = 1;
    this.landedFor[i] = -1;
  }

  /** Fly every tracer on by `dt` seconds (0 hangs them in the air) and draw them with `tune`. */
  update(dt: number, tune: TracerTune): void {
    const positionAttr = this.tails.geometry.getAttribute('position') as THREE.BufferAttribute;
    const colourAttr = this.tails.geometry.getAttribute('color') as THREE.BufferAttribute;
    const positions = positionAttr.array as Float32Array;
    const colours = colourAttr.array as Float32Array;
    const data = this.data;
    const bright = Math.max(0, tune.brightness);
    this.roundMaterial.color.setRGB(ROUND_RGB[0] * bright, ROUND_RGB[1] * bright, ROUND_RGB[2] * bright);
    let pieces = 0;
    let lit = 0;
    for (let i = 0; i < this.max; i++) {
      const o = i * 9;
      const round = this.rounds[i];
      round.visible = false;
      if (data[o + 8] < 0) continue;
      const length = Math.max(0.001, data[o + 6]);
      // its first frame shows it at the muzzle; after that it flies on
      let flown = data[o + 8];
      if (this.fresh[i]) this.fresh[i] = 0;
      else if (this.landedFor[i] < 0) flown += dt * data[o + 7];
      // landed: it stops there, and its tail fades out where it is over the afterglow
      let left = 1;
      let justLanded = false;
      if (flown >= length) {
        flown = length;
        justLanded = this.landedFor[i] < 0;
        this.landedFor[i] = justLanded ? 0 : this.landedFor[i] + dt;
        left = afterglowLeft(this.landedFor[i], tune.afterglow);
        if (left <= 0 && !justLanded) {
          data[o + 8] = -1;
          continue;
        }
      }
      data[o + 8] = flown;
      const span = tracerSpan(flown, length, Math.max(0, tune.tail));
      const at = (along: number, k: number): number => data[o + k] + (data[o + 3 + k] - data[o + k]) * (along / length);
      // the tail in pieces, each end as bright as its distance behind the round says
      const step = (span.head - span.end) / TAIL_PIECES;
      if (step > 0) {
        for (let p = 0; p < TAIL_PIECES; p++) {
          const near = span.head - p * step;
          const far = near - step;
          const v = pieces * 6;
          const bNear = tailBrightness(flown - near, tune.tail, tune.fade) * bright * left;
          const bFar = tailBrightness(flown - far, tune.tail, tune.fade) * bright * left;
          for (let k = 0; k < 3; k++) {
            positions[v + k] = at(near, k);
            positions[v + 3 + k] = at(far, k);
            colours[v + k] = TAIL_RGB[k] * bNear;
            colours[v + 3 + k] = TAIL_RGB[k] * bFar;
          }
          pieces++;
        }
      }
      // the round shows while it flies, and where it hits on the frame it lands
      if (!span.flying && !justLanded) continue;
      round.visible = true;
      round.position.set(at(span.head, 0), at(span.head, 1), at(span.head, 2));
      round.scale.set(tune.size, tune.size, 1);
      if (lit < this.lights.length && tune.glow > 0) {
        const light = this.lights[lit++];
        light.position.copy(round.position);
        light.intensity = tune.glow;
        light.distance = Math.max(0.1, tune.reach);
      }
    }
    for (let i = lit; i < this.lights.length; i++) this.lights[i].intensity = 0;
    positionAttr.needsUpdate = colourAttr.needsUpdate = true;
    this.tails.geometry.setDrawRange(0, pieces * 2);
  }

  /** Drop every tracer (a new city, or the lab's gun changed). */
  clear(): void {
    for (let i = 0; i < this.max; i++) this.data[i * 9 + 8] = -1;
    this.landedFor.fill(-1);
    for (const round of this.rounds) round.visible = false;
    for (const light of this.lights) light.intensity = 0;
    this.tails.geometry.setDrawRange(0, 0);
  }
}
