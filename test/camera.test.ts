// SPDX-License-Identifier: Apache-2.0
// Camera rig maths: the ground must stay glued to fingers and cursor.
import { describe, expect, it } from 'vitest';
import { CameraRig, PITCH_ISO, PITCH_MAX } from '../src/client/camera.ts';

function rig(): CameraRig {
  const r = new CameraRig(64, 64);
  r.resize(800, 600);
  return r;
}

function settle(r: CameraRig): void {
  for (let i = 0; i < 200; i++) r.update(1 / 60);
}

describe('camera rig', () => {
  it('a tap passes through a building faded to see through, to the ground behind it', () => {
    // Chris (2026-12-20): "When a building's transparent, clicking should pass through to
    // whatever's below it that's solid"
    const r = rig();
    settle(r);
    // a 20 m tower on every tile nearer the camera than the point looked at
    const centre = r.groundAt(400, 300)!;
    const camera = r.persp.position;
    const near = (x: number, z: number): boolean => Math.hypot(x - camera.x, z - camera.z) < Math.hypot(centre.x - camera.x, centre.z - camera.z) - 4;
    const tower = (x: number, z: number): number => (near(x, z) ? 20 : 0);
    const solid = r.pointAt(400, 300, tower)!;
    expect(solid.y).toBe(20);
    r.seeThrough = (x, z) => (near(x, z) ? 0 : null);
    const through = r.pointAt(400, 300, tower)!;
    expect(through.y).toBe(0);
    expect(through.x).toBeCloseTo(centre.x, 1);
    expect(through.z).toBeCloseTo(centre.z, 1);
  });

  it('projects and unprojects consistently', () => {
    const r = rig();
    const g = r.groundAt(300, 380)!;
    const p = r.project(g.x, 0, g.z);
    expect(p.x).toBeCloseTo(300, 3);
    expect(p.y).toBeCloseTo(380, 3);
  });

  it('aiming behind a raised point puts that point in the middle of the screen', () => {
    for (const pitch of [PITCH_ISO, (55 * Math.PI) / 180, PITCH_MAX]) {
      const r = rig();
      r.target.pitch = pitch;
      r.target.yaw = 1.1;
      const [x, z] = r.groundBehind(70, 60, 24);
      r.jumpTo(x, z);
      settle(r);
      const p = r.project(70, 24, 60);
      expect(p.x).toBeCloseTo(400, 1);
      expect(p.y).toBeCloseTo(300, 1);
    }
  });

  it('pan keeps the grabbed ground point under the finger', () => {
    const r = rig();
    const g = r.groundAt(400, 300)!;
    r.panScreen(400, 300, 520, 360);
    const p = r.project(g.x, 0, g.z);
    expect(p.x).toBeCloseTo(520, 1);
    expect(p.y).toBeCloseTo(360, 1);
  });

  it('direct zoom keeps the point under the pinch centre', () => {
    const r = rig();
    const g = r.groundAt(250, 200)!;
    r.zoomAt(250, 200, 0.6, true);
    const p = r.project(g.x, 0, g.z);
    expect(p.x).toBeCloseTo(250, 1);
    expect(p.y).toBeCloseTo(200, 1);
  });

  it('eased zoom ends with the point under the cursor', () => {
    const r = rig();
    const g = r.groundAt(600, 420)!;
    r.zoomAt(600, 420, 0.5);
    settle(r);
    const p = r.project(g.x, 0, g.z);
    expect(p.x).toBeCloseTo(600, 0);
    expect(p.y).toBeCloseTo(420, 0);
  });

  it('twist keeps the pivot fixed and turns the map the same way as the fingers', () => {
    const r = rig();
    const pivot = r.groundAt(400, 300)!;
    const other = r.groundAt(600, 300)!; // to the right of the pivot
    r.rotateAround(400, 300, 0.3); // fingers twist clockwise on screen (y down)
    const pp = r.project(pivot.x, 0, pivot.z);
    const po = r.project(other.x, 0, other.z);
    expect(pp.x).toBeCloseTo(400, 1);
    expect(pp.y).toBeCloseTo(300, 1);
    // a point to the right of the pivot moves down when the view turns clockwise
    expect(po.y).toBeGreaterThan(300);
  });

  it('pitch is clamped between low angle and top-down', () => {
    const r = rig();
    r.tilt(10, true);
    expect(r.target.pitch).toBeCloseTo(PITCH_MAX);
    r.tilt(-10, true);
    expect(r.target.pitch).toBeLessThan(PITCH_ISO);
  });

  it('jumpTo lands on the target and the footprint contains it', () => {
    const r = rig();
    r.jumpTo(20, 100);
    settle(r);
    expect(r.current.x).toBeCloseTo(20, 2);
    expect(r.current.z).toBeCloseTo(100, 2);
    const fp = r.footprint();
    expect(fp.length).toBe(4);
    const xs = fp.map((p) => p[0]);
    const zs = fp.map((p) => p[1]);
    expect(Math.min(...xs)).toBeLessThan(20);
    expect(Math.max(...xs)).toBeGreaterThan(20);
    expect(Math.min(...zs)).toBeLessThan(100);
    expect(Math.max(...zs)).toBeGreaterThan(100);
  });

  it('orthographic mode keeps the same pan behaviour', () => {
    const r = rig();
    r.useOrtho = true;
    r.apply();
    const g = r.groundAt(400, 300)!;
    r.panScreen(400, 300, 300, 250);
    const p = r.project(g.x, 0, g.z);
    expect(p.x).toBeCloseTo(300, 1);
    expect(p.y).toBeCloseTo(250, 1);
  });
});

describe('see-through buildings', () => {
  it('finds a box standing between the camera and a unit, and only then', async () => {
    const { segHitsBox } = await import('../src/client/height.ts');
    // camera high in the south, unit on the ground in the north, 3 m box between
    expect(segHitsBox(5, 20, 0, 5, 1, 20, 4, 0, 14, 6, 10, 16)).toBe(true);
    // the same box off to the side
    expect(segHitsBox(5, 20, 0, 5, 1, 20, 10, 0, 14, 12, 10, 16)).toBe(false);
    // a box behind the unit
    expect(segHitsBox(5, 20, 0, 5, 1, 20, 4, 0, 22, 6, 10, 24)).toBe(false);
    // a low box the sight line passes over
    expect(segHitsBox(5, 20, 0, 5, 1, 20, 4, 0, 14, 6, 0.5, 16)).toBe(false);
  });
});
