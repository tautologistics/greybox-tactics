// The light over the city: a sky light (from above, a darker tint from below)
// and one sun or moon that casts shadows, set by the Lighting setting:
// - day: a high sun, strong and white; the city reads plainly;
// - dusk (the default): a low, warm sun and a dim sky, so buildings throw long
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

interface LightingLook {
  sky: number;
  below: number;
  skyBrightness: number;
  sun: number;
  sunBrightness: number;
  /** The way to the sun or moon (need not be unit length). */
  sunFrom: [number, number, number];
  background: number;
}

/** What each Lighting setting looks like. */
const LOOKS: Record<LightingMode, LightingLook> = {
  day: { sky: 0xffffff, below: 0x404048, skyBrightness: 1.1, sun: 0xffffff, sunBrightness: 2.2, sunFrom: [0.6, 1, 0.35], background: 0x1c1d20 },
  dusk: { sky: 0x8a96b8, below: 0x1c1a22, skyBrightness: 0.55, sun: 0xffb27a, sunBrightness: 1.7, sunFrom: [0.9, 0.38, 0.45], background: 0x131219 },
  night: { sky: 0x34405e, below: 0x08080c, skyBrightness: 0.22, sun: 0x9fb4ff, sunBrightness: 0.35, sunFrom: [-0.45, 0.85, 0.6], background: 0x07080b },
};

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
    this.set('dusk');
  }

  /** Change to this Lighting setting. */
  set(mode: LightingMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    const look = LOOKS[mode] ?? LOOKS.dusk;
    this.sky.color.setHex(look.sky);
    this.sky.groundColor.setHex(look.below);
    this.sky.intensity = look.skyBrightness;
    this.sun.color.setHex(look.sun);
    this.sun.intensity = look.sunBrightness;
    this.sunFrom.set(...look.sunFrom).normalize();
    this.scene.background = new THREE.Color(look.background);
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
