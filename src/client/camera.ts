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
  t: State;
  c: State;
  vx = 0;
  vz = 0;
  w = 1;
  h = 1;
  bounds = { minX: 0, maxX: 128, minZ: 0, maxZ: 128 };
  readonly fov = 40;

  constructor(x: number, z: number) {
    this.persp = new THREE.PerspectiveCamera(this.fov, 1, 0.5, 2000);
    this.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2000);
    this.t = { x, z, yaw: Math.PI / 4, pitch: (55 * Math.PI) / 180, dist: 48 };
    this.c = { ...this.t };
    this.apply();
  }

  get camera(): THREE.Camera {
    return this.useOrtho ? this.ortho : this.persp;
  }

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    this.persp.aspect = w / h;
    this.apply();
  }

  /** Ease current towards target; apply inertia from flings. */
  update(dt: number): void {
    if (this.vx !== 0 || this.vz !== 0) {
      this.t.x += this.vx * dt;
      this.t.z += this.vz * dt;
      this.c.x += this.vx * dt;
      this.c.z += this.vz * dt;
      const decay = Math.exp(-dt * 5);
      this.vx *= decay;
      this.vz *= decay;
      if (Math.hypot(this.vx, this.vz) < 0.2) this.vx = this.vz = 0;
    }
    this.clampTarget();
    const k = 1 - Math.exp(-dt * 14);
    const c = this.c;
    const state = this.t;
    c.x += (state.x - c.x) * k;
    c.z += (state.z - c.z) * k;
    c.yaw += (state.yaw - c.yaw) * k;
    c.pitch += (state.pitch - c.pitch) * k;
    c.dist += (state.dist - c.dist) * k;
    this.apply();
  }

  private clampTarget(): void {
    const b = this.bounds;
    this.t.x = Math.min(b.maxX, Math.max(b.minX, this.t.x));
    this.t.z = Math.min(b.maxZ, Math.max(b.minZ, this.t.z));
    this.t.pitch = Math.min(PITCH_MAX, Math.max(PITCH_MIN, this.t.pitch));
    this.t.dist = Math.min(DIST_MAX, Math.max(DIST_MIN, this.t.dist));
  }

  apply(): void {
    const c = this.c;
    const cp = Math.cos(c.pitch);
    const pos = new THREE.Vector3(
      c.x + c.dist * cp * Math.sin(c.yaw),
      c.dist * Math.sin(c.pitch),
      c.z + c.dist * cp * Math.cos(c.yaw),
    );
    const look = new THREE.Vector3(c.x, 0, c.z);
    for (const cam of [this.persp, this.ortho]) {
      cam.position.copy(pos);
      cam.up.set(0, 1, 0);
      cam.lookAt(look);
    }
    const halfH = c.dist * Math.tan(((this.fov / 2) * Math.PI) / 180);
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

  /** Ground point (y = 0) under a screen pixel, or null above the horizon. */
  groundAt(sx: number, sy: number, out = new THREE.Vector3()): THREE.Vector3 | null {
    ndc.set((sx / this.w) * 2 - 1, -(sy / this.h) * 2 + 1);
    ray.setFromCamera(ndc, this.camera);
    const point = ray.ray.intersectPlane(plane, hit);
    if (!point) return null;
    // ignore hits absurdly far away (near the horizon)
    if (point.distanceTo(new THREE.Vector3(this.c.x, 0, this.c.z)) > 600) return null;
    return out.copy(point);
  }

  /**
   * Point under a screen pixel, landing on the first raised surface the ray
   * meets (top(x, z) gives its height in metres, 0 for none), else the ground.
   * y of the result is the surface height.
   */
  pointAt(sx: number, sy: number, top: (x: number, z: number) => number, maxH = 26, out = new THREE.Vector3()): THREE.Vector3 | null {
    const ground = this.groundAt(sx, sy, out);
    if (!ground) return null;
    const o = ray.ray.origin;
    const d = ray.ray.direction;
    if (d.y > -1e-4) return ground;
    // walk the ray from where it drops below the tallest roof down to the ground
    const t0 = o.y > maxH ? (maxH - o.y) / d.y : 0;
    const t1 = -o.y / d.y;
    const horiz = Math.hypot(d.x, d.z) * (t1 - t0);
    const n = Math.min(4000, Math.max(1, Math.ceil(horiz / 0.25)));
    for (let k = 0; k <= n; k++) {
      const t = t0 + ((t1 - t0) * k) / n;
      const y = o.y + d.y * t;
      const x = o.x + d.x * t;
      const z = o.z + d.z * t;
      const h = top(x, z);
      if (h > 0 && y <= h) return out.set(x, h, z);
    }
    return out.set(ground.x, 0, ground.z);
  }

  /** Move target and current together (direct manipulation). */
  panDirect(dx: number, dz: number): void {
    // grabbing the map cancels any eased jump in progress
    this.t.x = this.c.x;
    this.t.z = this.c.z;
    this.t.x += dx;
    this.t.z += dz;
    this.c.x += dx;
    this.c.z += dz;
    this.clampTarget();
    this.c.x = this.t.x;
    this.c.z = this.t.z;
    this.apply();
  }

  /** Drag so the ground point under (ax, ay) ends up under (bx, by). */
  panScreen(ax: number, ay: number, bx: number, by: number): [number, number] {
    const a = this.groundAt(ax, ay);
    const b = this.groundAt(bx, by);
    if (!a || !b) return [0, 0];
    const dx = a.x - b.x;
    const dz = a.z - b.z;
    this.panDirect(dx, dz);
    return [dx, dz];
  }

  /** Zoom keeping the ground point under (sx, sy) fixed. factor < 1 zooms in. */
  zoomAt(sx: number, sy: number, factor: number, direct = false): void {
    const point = this.groundAt(sx, sy);
    const nd = Math.min(DIST_MAX, Math.max(DIST_MIN, this.t.dist * factor));
    const f = nd / this.t.dist;
    this.t.dist = nd;
    if (point) {
      this.t.x = point.x + (this.t.x - point.x) * f;
      this.t.z = point.z + (this.t.z - point.z) * f;
    }
    if (direct) {
      this.c.dist = this.t.dist;
      this.c.x = this.t.x;
      this.c.z = this.t.z;
      this.clampTarget();
      this.apply();
    }
  }

  rotate(dYaw: number, direct = false): void {
    this.t.yaw += dYaw;
    if (direct) {
      this.c.yaw = this.t.yaw;
      this.apply();
    }
  }

  /** Rotate around a screen point (two-finger twist keeps the pivot under the fingers). */
  rotateAround(sx: number, sy: number, dYaw: number): void {
    const point = this.groundAt(sx, sy);
    this.t.yaw += dYaw;
    this.c.yaw = this.t.yaw;
    if (point) {
      const cos = Math.cos(dYaw);
      const sin = Math.sin(dYaw);
      const dx = this.t.x - point.x;
      const dz = this.t.z - point.z;
      // rotating the camera by dYaw around p moves the target the same way
      this.t.x = point.x + dx * cos + dz * sin;
      this.t.z = point.z - dx * sin + dz * cos;
      this.c.x = this.t.x;
      this.c.z = this.t.z;
    }
    this.apply();
  }

  tilt(dPitch: number, direct = false): void {
    this.t.pitch = Math.min(PITCH_MAX, Math.max(PITCH_MIN, this.t.pitch + dPitch));
    if (direct) {
      this.c.pitch = this.t.pitch;
      this.apply();
    }
  }

  jumpTo(x: number, z: number, dist?: number): void {
    this.vx = this.vz = 0;
    this.t.x = x;
    this.t.z = z;
    if (dist !== undefined) this.t.dist = dist;
  }

  /** Screen-relative pan in metres: right/forward as the player sees it. */
  panRelative(right: number, forward: number): void {
    const yaw = this.t.yaw;
    // camera looks along -(sin yaw, cos yaw) on the ground
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const rx = -fz;
    const rz = fx;
    this.t.x += rx * right + fx * forward;
    this.t.z += rz * right + fz * forward;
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
