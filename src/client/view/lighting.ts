// SPDX-License-Identifier: Apache-2.0
// The light over the city: a sky light (from above, a darker tint from below)
// and one sun or moon that casts shadows. The Lighting setting picks the
// colours and fills in the Sun settings (height, direction, brightness, sky
// brightness), which can then be moved on their own:
// - day: a high sun, strong and white; the city reads plainly;
// - dusk (the default): a low, warm sun and a dimmer sky, so buildings throw long
//   shadows across the streets and muzzle flashes and tracers stand out;
// - night: a faint blue moon and a near-black sky, so most of what lights the
//   streets is gunfire, explosions and burning cars.
// Shadows are drawn only round the point the camera looks at (a square whose
// size follows the zoom), so their detail stays the same at any city size.
// Every solid lit thing (buildings, cars, people, stairs, decks, dropped guns)
// casts and catches shadows; flat ground only catches them. Things see-through
// or unlit (ghosted buildings, smoke, fog, routes, rings, marks) do neither,
// and the unlit overlays look the same in any light.

import * as THREE from 'three';

export type LightingMode = 'day' | 'dusk' | 'night';

/** Where the sun or moon is and how bright it and the sky are: the Sun
 *  settings. */
export interface SunSettings {
  /** Degrees above the horizon. */
  height: number;
  /** Degrees round from the city's +x side toward +z (east to south on the map). */
  turn: number;
  /** Brightness of the sun or moon. */
  brightness: number;
  /** Brightness of the sky light. */
  sky: number;
}

interface LightingLook {
  sky: number;
  below: number;
  sun: number;
  background: number;
  /** The Sun settings this mode starts from. */
  start: SunSettings;
}

/** What each Lighting setting looks like. */
const LOOKS: Record<LightingMode, LightingLook> = {
  day: { sky: 0xffffff, below: 0x404048, sun: 0xffffff, background: 0x1c1d20, start: { height: 55, turn: 30, brightness: 2.2, sky: 1.1 } },
  // a touch brighter than first tried (Chris: "a very dark sunset ... just a tad bit brighter")
  dusk: { sky: 0x8a96b8, below: 0x1c1a22, sun: 0xffb27a, background: 0x131219, start: { height: 20, turn: 27, brightness: 2.1, sky: 0.8 } },
  night: { sky: 0x34405e, below: 0x08080c, sun: 0x9fb4ff, background: 0x07080b, start: { height: 50, turn: 127, brightness: 0.35, sky: 0.22 } },
};

/** The Sun settings a Lighting setting starts from. */
export function sunStart(mode: LightingMode): SunSettings {
  return { ...(LOOKS[mode] ?? LOOKS.dusk).start };
}

/** Shadow map size (pixels a side), and the shadowed square's half-width (m)
 *  for each metre the camera is from the point it looks at, within limits. */
const SHADOW_MAP = 2048;
const SHADOW_HALF_PER_METRE = 0.9;
const SHADOW_HALF_MIN = 20;
const SHADOW_HALF_MAX = 110;
/** How far back along the light the shadow camera stands (m). */
const SHADOW_BACK = 250;

/** Frames between looks for newly added things to give shadows to (crowds
 *  grow and cars arrive mid-game). */
const SHADOW_SWEEP_EVERY = 30;

const DOWN = new THREE.Vector3();
const LOOK_AT = new THREE.Vector3();

export class Lighting {
  private readonly sky = new THREE.HemisphereLight(0xffffff, 0x404048, 1);
  private readonly sun = new THREE.DirectionalLight(0xffffff, 1);
  private readonly sunFrom = new THREE.Vector3(0.6, 1, 0.35);
  private readonly scene: THREE.Scene;
  private mode: LightingMode | '' = '';
  private frame = 0;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    this.scene = scene;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const sun = this.sun;
    sun.castShadow = true;
    sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = SHADOW_BACK * 2;
    scene.add(this.sky, sun, sun.target);
    this.set('dusk', sunStart('dusk'));
  }

  /** Light the city with this Lighting setting's colours, the sun or moon
   *  where and as bright as `sun` says. */
  set(mode: LightingMode, sun: SunSettings): void {
    if (mode !== this.mode) {
      this.mode = mode;
      const look = LOOKS[mode] ?? LOOKS.dusk;
      this.sky.color.setHex(look.sky);
      this.sky.groundColor.setHex(look.below);
      this.sun.color.setHex(look.sun);
      this.scene.background = new THREE.Color(look.background);
    }
    this.sky.intensity = sun.sky;
    this.sun.intensity = sun.brightness;
    const height = THREE.MathUtils.degToRad(sun.height);
    const turn = THREE.MathUtils.degToRad(sun.turn);
    this.sunFrom.set(Math.cos(height) * Math.cos(turn), Math.sin(height), Math.cos(height) * Math.sin(turn));
  }

  /** Each frame: aim the shadows at the ground point the camera looks at,
   *  over a square sized by how far away the camera is. */
  follow(camera: THREE.Camera): void {
    if (this.frame++ % SHADOW_SWEEP_EVERY === 0) this.giveShadows();
    camera.getWorldDirection(DOWN);
    const from = camera.position;
    // where the view's line meets the ground; looking level or up, a point ahead
    const along = DOWN.y < -0.05 ? -from.y / DOWN.y : 40;
    LOOK_AT.copy(from).addScaledVector(DOWN, along).setY(0);
    const half = Math.min(SHADOW_HALF_MAX, Math.max(SHADOW_HALF_MIN, from.distanceTo(LOOK_AT) * SHADOW_HALF_PER_METRE));
    // snapped to whole shadow pixels, so shadows don't shimmer as the view pans
    const step = (half * 2) / SHADOW_MAP;
    LOOK_AT.set(Math.round(LOOK_AT.x / step) * step, 0, Math.round(LOOK_AT.z / step) * step);
    const shadowCamera = this.sun.shadow.camera;
    if (shadowCamera.right !== half) {
      shadowCamera.left = shadowCamera.bottom = -half;
      shadowCamera.right = shadowCamera.top = half;
      shadowCamera.updateProjectionMatrix();
    }
    this.sun.target.position.copy(LOOK_AT);
    this.sun.position.copy(LOOK_AT).addScaledVector(this.sunFrom, SHADOW_BACK);
  }

  /** Let every solid, lit, opaque mesh cast and catch shadows (flat ground
   *  only catches them), once each. */
  private giveShadows(): void {
    this.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || mesh.userData.shadowsSet) return;
      mesh.userData.shadowsSet = true;
      const material = mesh.material as THREE.Material;
      const lit = material && !Array.isArray(material) && !(material as THREE.MeshBasicMaterial).isMeshBasicMaterial;
      if (!lit || material.transparent) return;
      mesh.receiveShadow = true;
      mesh.castShadow = mesh.geometry.type !== 'PlaneGeometry';
    });
  }
}
