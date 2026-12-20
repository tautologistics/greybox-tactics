// SPDX-License-Identifier: Apache-2.0
// Camera rig: a target point on the ground, yaw, pitch (top-down .. low
// isometric) and distance. Keyboard, buttons and jumps set targets that the
// rig eases towards; direct manipulation (drag, pinch) moves target and
// current together so the ground stays glued to the finger.

import * as THREE from 'three';

export const PITCH_MIN = (12 * Math.PI) / 180;
export const PITCH_MAX = (89 * Math.PI) / 180;
export const PITCH_ISO = (35.26 * Math.PI) / 180;
export const DIST_MIN = 6;
export const DIST_MAX = 170;

interface State {
  x: number;
  z: number;
  yaw: number;
  pitch: number;
  dist: number;
}

const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const hit = new THREE.Vector3();

export class CameraRig {
  persp: THREE.PerspectiveCamera;
  ortho: THREE.OrthographicCamera;
  useOrtho = false;
  target: State;
  current: State;
  vx = 0;
  vz = 0;
  w = 1;
  h = 1;
  bounds = { minX: 0, maxX: 128, minZ: 0, maxZ: 128 };
  /** Closest and furthest the camera may be from what it looks at, metres. */
  minDist = DIST_MIN;
  maxDist = DIST_MAX;
  /** Lowest the camera may tilt, radians above the ground. */
  minPitch = PITCH_MIN;
  readonly fov = 40;
  /** For picking: where a building is faded to see through, the height of the ground under
   *  it (m), so pointAt passes through it as the eye does; null where nothing is see-through. */
  seeThrough: ((x: number, z: number) => number | null) | null = null;

  constructor(x: number, z: number) {
    this.persp = new THREE.PerspectiveCamera(this.fov, 1, 0.5, 2000);
    this.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2000);
    this.target = { x, z, yaw: Math.PI / 4, pitch: (55 * Math.PI) / 180, dist: 48 };
    this.current = { ...this.target };
    this.apply();
  }

  get camera(): THREE.Camera {
    return this.useOrtho ? this.ortho : this.persp;
  }

  resize(width: number, height: number): void {
    this.w = width;
    this.h = height;
    this.persp.aspect = width / height;
    this.apply();
  }

  /** Ease current towards target; apply inertia from flings. */
  update(dt: number): void {
    if (this.vx !== 0 || this.vz !== 0) {
      this.target.x += this.vx * dt;
      this.target.z += this.vz * dt;
      this.current.x += this.vx * dt;
      this.current.z += this.vz * dt;
      const decay = Math.exp(-dt * 5);
      this.vx *= decay;
      this.vz *= decay;
      if (Math.hypot(this.vx, this.vz) < 0.2) this.vx = this.vz = 0;
    }
    this.clampTarget();
    const blend = 1 - Math.exp(-dt * 14);
    const current = this.current;
    const state = this.target;
    current.x += (state.x - current.x) * blend;
    current.z += (state.z - current.z) * blend;
    current.yaw += (state.yaw - current.yaw) * blend;
    current.pitch += (state.pitch - current.pitch) * blend;
    current.dist += (state.dist - current.dist) * blend;
    this.apply();
  }

  private clampTarget(): void {
    const bounds = this.bounds;
    this.target.x = Math.min(bounds.maxX, Math.max(bounds.minX, this.target.x));
    this.target.z = Math.min(bounds.maxZ, Math.max(bounds.minZ, this.target.z));
    this.target.pitch = Math.min(PITCH_MAX, Math.max(this.minPitch, this.target.pitch));
    this.target.dist = Math.min(this.maxDist, Math.max(this.minDist, this.target.dist));
  }

  apply(): void {
    const current = this.current;
    const cp = Math.cos(current.pitch);
    const pos = new THREE.Vector3(
      current.x + current.dist * cp * Math.sin(current.yaw),
      current.dist * Math.sin(current.pitch),
      current.z + current.dist * cp * Math.cos(current.yaw),
    );
    const look = new THREE.Vector3(current.x, 0, current.z);
    for (const cam of [this.persp, this.ortho]) {
      cam.position.copy(pos);
      cam.up.set(0, 1, 0);
      cam.lookAt(look);
    }
    const halfH = current.dist * Math.tan(((this.fov / 2) * Math.PI) / 180);
    const aspect = this.w / this.h;
    this.ortho.left = -halfH * aspect;
    this.ortho.right = halfH * aspect;
    this.ortho.top = halfH;
    this.ortho.bottom = -halfH;
    this.persp.updateProjectionMatrix();
    this.ortho.updateProjectionMatrix();
    this.persp.updateMatrixWorld();
    this.ortho.updateMatrixWorld();
  }

  /** Point at height y (metres) under a screen pixel, or null above that level's horizon. */
  levelAt(sx: number, sy: number, y: number, out = new THREE.Vector3()): THREE.Vector3 | null {
    if (!y) return this.groundAt(sx, sy, out);
    plane.constant = -y;
    const point = this.groundAt(sx, sy, out);
    plane.constant = 0;
    return point;
  }

  /** The ray from the camera through a screen pixel (a copy). */
  rayAt(sx: number, sy: number): THREE.Ray {
    ndc.set((sx / this.w) * 2 - 1, -(sy / this.h) * 2 + 1);
    ray.setFromCamera(ndc, this.camera);
    return ray.ray.clone();
  }

  /** Ground point (y = 0) under a screen pixel, or null above the horizon. */
  groundAt(sx: number, sy: number, out = new THREE.Vector3()): THREE.Vector3 | null {
    ndc.set((sx / this.w) * 2 - 1, -(sy / this.h) * 2 + 1);
    ray.setFromCamera(ndc, this.camera);
    const point = ray.ray.intersectPlane(plane, hit);
    if (!point) return null;
    // ignore hits absurdly far away (near the horizon)
    if (point.distanceTo(new THREE.Vector3(this.current.x, 0, this.current.z)) > 600) return null;
    return out.copy(point);
  }

  /**
   * Point under a screen pixel, landing on the first raised surface the ray
   * meets (top(x, z) gives its height in metres, 0 for none), else the ground.
   * y of the result is the surface height.
   */
  pointAt(sx: number, sy: number, top: (x: number, z: number) => number, maxH = 34, out = new THREE.Vector3(), throughWalls = false): THREE.Vector3 | null {
    const ground = this.groundAt(sx, sy, out);
    if (!ground) return null;
    const origin = ray.ray.origin;
    const direction = ray.ray.direction;
    if (direction.y > -1e-4) return ground;
    // walk the ray from where it drops below the tallest roof (26 m, on the
    // raised quarter's 6 m) down to the ground
    const t0 = origin.y > maxH ? (maxH - origin.y) / direction.y : 0;
    const t1 = -origin.y / direction.y;
    const horiz = Math.hypot(direction.x, direction.z) * (t1 - t0);
    const steps = Math.min(4000, Math.max(1, Math.ceil(horiz / 0.25)));
    let above = Infinity;
    for (let step = 0; step <= steps; step++) {
      const along = t0 + ((t1 - t0) * step) / steps;
      const y = origin.y + direction.y * along;
      const x = origin.x + direction.x * along;
      const z = origin.z + direction.z * along;
      // a building faded to see through is passed through, to the ground under it
      const through = this.seeThrough?.(x, z);
      const groundHeight = through != null ? through : top(x, z);
      // through walls: only a top counts, where the ray was still above it a
      // step before; a ray that comes in through the side goes on past
      if (groundHeight > 0 && y <= groundHeight && (!throughWalls || above > groundHeight)) return out.set(x, groundHeight, z);
      above = y;
    }
    return out.set(ground.x, 0, ground.z);
  }

  /** Move target and current together (direct manipulation). */
  panDirect(dx: number, dz: number): void {
    // grabbing the map cancels any eased jump in progress
    this.target.x = this.current.x;
    this.target.z = this.current.z;
    this.target.x += dx;
    this.target.z += dz;
    this.current.x += dx;
    this.current.z += dz;
    this.clampTarget();
    this.current.x = this.target.x;
    this.current.z = this.target.z;
    this.apply();
  }

  /** Drag so the ground point under (ax, ay) ends up under (bx, by). */
  panScreen(ax: number, ay: number, bx: number, by: number): [number, number] {
    const groundA = this.groundAt(ax, ay);
    const groundB = this.groundAt(bx, by);
    if (!groundA || !groundB) return [0, 0];
    const dx = groundA.x - groundB.x;
    const dz = groundA.z - groundB.z;
    this.panDirect(dx, dz);
    return [dx, dz];
  }

  /** Zoom keeping the ground point under (sx, sy) fixed. factor < 1 zooms in. */
  zoomAt(sx: number, sy: number, factor: number, direct = false): void {
    const point = this.groundAt(sx, sy);
    const nd = Math.min(this.maxDist, Math.max(this.minDist, this.target.dist * factor));
    const zoomRatio = nd / this.target.dist;
    this.target.dist = nd;
    if (point) {
      this.target.x = point.x + (this.target.x - point.x) * zoomRatio;
      this.target.z = point.z + (this.target.z - point.z) * zoomRatio;
    }
    if (direct) {
      this.current.dist = this.target.dist;
      this.current.x = this.target.x;
      this.current.z = this.target.z;
      this.clampTarget();
      this.apply();
    }
  }

  rotate(dYaw: number, direct = false): void {
    this.target.yaw += dYaw;
    if (direct) {
      this.current.yaw = this.target.yaw;
      this.apply();
    }
  }

  /** Rotate around a screen point (two-finger twist keeps the pivot under the fingers). */
  rotateAround(sx: number, sy: number, dYaw: number): void {
    const point = this.groundAt(sx, sy);
    this.target.yaw += dYaw;
    this.current.yaw = this.target.yaw;
    if (point) {
      const cos = Math.cos(dYaw);
      const sin = Math.sin(dYaw);
      const dx = this.target.x - point.x;
      const dz = this.target.z - point.z;
      // rotating the camera by dYaw around the point moves the target the same way
      this.target.x = point.x + dx * cos + dz * sin;
      this.target.z = point.z - dx * sin + dz * cos;
      this.current.x = this.target.x;
      this.current.z = this.target.z;
    }
    this.apply();
  }

  tilt(dPitch: number, direct = false): void {
    this.target.pitch = Math.min(PITCH_MAX, Math.max(this.minPitch, this.target.pitch + dPitch));
    if (direct) {
      this.current.pitch = this.target.pitch;
      this.apply();
    }
  }

  /**
   * The ground point to aim at so that a point `height` metres up at (x, z) sits in the
   * middle of the screen. The rig always looks at a ground point; a raised point appears
   * centred when the ground point is behind it along the view, `height / tan(pitch)`
   * further from the camera. Uses the target yaw and pitch, where the camera is heading.
   */
  groundBehind(x: number, z: number, height: number): [number, number] {
    if (height <= 0) return [x, z];
    const reach = height / Math.tan(this.target.pitch);
    // the camera sits at +(sin yaw, cos yaw) from what it looks at, so away from it is minus that
    return [x - reach * Math.sin(this.target.yaw), z - reach * Math.cos(this.target.yaw)];
  }

  jumpTo(x: number, z: number, dist?: number): void {
    this.vx = this.vz = 0;
    this.target.x = x;
    this.target.z = z;
    if (dist !== undefined) this.target.dist = dist;
  }

  /** Screen-relative pan in metres: right/forward as the player sees it. */
  panRelative(right: number, forward: number): void {
    const yaw = this.target.yaw;
    // camera looks along -(sin yaw, cos yaw) on the ground
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const rx = -fz;
    const rz = fx;
    this.target.x += rx * right + fx * forward;
    this.target.z += rz * right + fz * forward;
  }

  /** Screen position of a world point; z > 1 or < -1 means behind / clipped. */
  project(x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    out.set(x, y, z).project(this.camera);
    out.x = (out.x + 1) * 0.5 * this.w;
    out.y = (1 - out.y) * 0.5 * this.h;
    return out;
  }

  /** Ground footprint of the view (for the minimap), clockwise from top-left. */
  footprint(): [number, number][] {
    const pts: [number, number][] = [];
    const corners: [number, number][] = [
      [0, 0],
      [this.w, 0],
      [this.w, this.h],
      [0, this.h],
    ];
    for (const [sx, sy] of corners) {
      let point = this.groundAt(sx, sy);
      // above the horizon: walk down the screen edge until the ground is hit
      let yy = sy;
      while (!point && yy < this.h) {
        yy += this.h / 16;
        point = this.groundAt(sx, Math.min(yy, this.h));
      }
      if (point) pts.push([point.x, point.z]);
    }
    return pts;
  }
}
