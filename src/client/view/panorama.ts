// SPDX-License-Identifier: Apache-2.0
// A view wider than a flat camera can show well: drawn as a cylinder, so a
// unit's whole view cone (160° and up) fits in one small box without the edges
// stretching. A flat (perspective) camera puts a direction at tan(angle) from
// the middle, so at 160° across the edges are drawn about three times larger
// than the middle and past 180° it can't be drawn at all. Here each column of
// the box is one angle round the eye, evenly spaced, and each row one height on
// a cylinder round it, so upright walls stay upright and nothing stretches
// sideways, at any width up to all round.
//
// How: the scene is drawn from the eye into the faces of a cube (only the faces
// the box needs: three for a 160° view of the usual shape), then one rectangle
// reads that cube at each pixel's direction.

import * as THREE from 'three';

/** Cube face size bounds, px (a power of two between them, from the box's size). */
const FACE = { least: 128, most: 1024 };
/** Columns and rows of directions tried to find which cube faces the box needs. */
const PROBE = { columns: 36, rows: 5 };

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform samplerCube map;
uniform vec3 ahead;
uniform vec3 right;
uniform vec3 up;
uniform float across;
uniform float high;
varying vec2 vUv;
void main() {
  float turn = (vUv.x - 0.5) * across;
  vec3 dir = cos(turn) * ahead + sin(turn) * right + (vUv.y - 0.5) * high * up;
  gl_FragColor = textureCube(map, dir);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Where the panorama looks from and how wide it is. */
export interface PanoramaView {
  /** The eye, scene metres. */
  eye: THREE.Vector3;
  /** The middle of the view (need not be level). */
  ahead: THREE.Vector3;
  /** Angle across the box, radians (up to 2π). */
  across: number;
}

/** The angle round the eye and the height on the unit cylinder of a point in the box (u, v in 0..1). */
export function panoramaDirection(u: number, v: number, across: number, aspect: number): { turn: number; height: number } {
  return { turn: (u - 0.5) * across, height: (v - 0.5) * (across / aspect) };
}

/** Which cube faces (three.js order +x, -x, +y, -y, +z, -z) a box of this width and shape needs, looking along `ahead`. */
export function facesNeeded(ahead: THREE.Vector3, across: number, aspect: number): boolean[] {
  const basis = frame(ahead);
  const faces = [false, false, false, false, false, false];
  const dir = new THREE.Vector3();
  for (let i = 0; i <= PROBE.columns; i++) {
    for (let j = 0; j <= PROBE.rows; j++) {
      const { turn, height } = panoramaDirection(i / PROBE.columns, j / PROBE.rows, across, aspect);
      dir.copy(basis.ahead).multiplyScalar(Math.cos(turn)).addScaledVector(basis.right, Math.sin(turn)).addScaledVector(basis.up, height);
      const ax = Math.abs(dir.x);
      const ay = Math.abs(dir.y);
      const az = Math.abs(dir.z);
      if (ax >= ay && ax >= az) faces[dir.x > 0 ? 0 : 1] = true;
      else if (ay >= az) faces[dir.y > 0 ? 2 : 3] = true;
      else faces[dir.z > 0 ? 4 : 5] = true;
    }
  }
  return faces;
}

/** Ahead (made unit length), and right and up square to it, with up as near the sky as it can be. */
function frame(ahead: THREE.Vector3): { ahead: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3 } {
  const a = ahead.clone().normalize();
  const right = new THREE.Vector3().crossVectors(a, new THREE.Vector3(0, 1, 0));
  if (right.lengthSq() < 1e-9) right.set(1, 0, 0);
  right.normalize();
  const up = new THREE.Vector3().crossVectors(right, a);
  return { ahead: a, right, up };
}

export class Panorama {
  private face = 0;
  private target: THREE.WebGLCubeRenderTarget | null = null;
  private cube: THREE.CubeCamera | null = null;
  private readonly material = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: null },
      ahead: { value: new THREE.Vector3() },
      right: { value: new THREE.Vector3() },
      up: { value: new THREE.Vector3() },
      across: { value: 1 },
      high: { value: 1 },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    depthTest: false,
    depthWrite: false,
  });
  private readonly quad = new THREE.Scene();
  private readonly flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  private readonly near: number;
  private readonly far: number;

  constructor(near: number, far: number) {
    this.near = near;
    this.far = far;
    const rect = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    rect.frustumCulled = false;
    this.quad.add(rect);
  }

  /** Draw `world` as seen from `view` into the box (CSS px, from the bottom left of the canvas). */
  draw(renderer: THREE.WebGLRenderer, world: THREE.Scene, view: PanoramaView, left: number, bottom: number, width: number, height: number): void {
    const across = Math.min(Math.PI * 2, Math.max(0.1, view.across));
    const aspect = width / height;
    const cube = this.cubeFor(renderer, width, across);
    if (cube.coordinateSystem !== renderer.coordinateSystem) {
      cube.coordinateSystem = renderer.coordinateSystem;
      cube.updateCoordinateSystem();
    }
    cube.position.copy(view.eye);
    cube.updateMatrixWorld(true);
    const faces = facesNeeded(view.ahead, across, aspect);
    const before = renderer.getRenderTarget();
    const beforeFace = renderer.getActiveCubeFace();
    const beforeLevel = renderer.getActiveMipmapLevel();
    const xr = renderer.xr.enabled;
    renderer.xr.enabled = false;
    const cameras = cube.children as THREE.PerspectiveCamera[];
    for (let i = 0; i < 6; i++) {
      if (!faces[i]) continue;
      renderer.setRenderTarget(this.target, i);
      renderer.render(world, cameras[i]);
    }
    renderer.setRenderTarget(before, beforeFace, beforeLevel);
    renderer.xr.enabled = xr;

    const basis = frame(view.ahead);
    const u = this.material.uniforms;
    u.map.value = this.target!.texture;
    u.ahead.value.copy(basis.ahead);
    u.right.value.copy(basis.right);
    u.up.value.copy(basis.up);
    u.across.value = across;
    u.high.value = across / aspect;
    renderer.setScissorTest(true);
    renderer.setViewport(left, bottom, width, height);
    renderer.setScissor(left, bottom, width, height);
    renderer.render(this.quad, this.flat);
    renderer.setScissorTest(false);
  }

  /** The cube camera, its faces sized so the middle of the box shows about one cube pixel per screen pixel. */
  private cubeFor(renderer: THREE.WebGLRenderer, width: number, across: number): THREE.CubeCamera {
    const pixels = width * (renderer.getPixelRatio?.() ?? 1);
    // the middle of a face holds face/2 px per radian
    const want = (2 * pixels) / across;
    let face = FACE.least;
    while (face < want && face < FACE.most) face *= 2;
    if (face !== this.face || !this.cube || !this.target) {
      this.target?.dispose();
      this.target = new THREE.WebGLCubeRenderTarget(face, { generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      this.cube = new THREE.CubeCamera(this.near, this.far, this.target);
      this.face = face;
    }
    return this.cube;
  }
}
