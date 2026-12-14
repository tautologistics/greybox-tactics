// The animation lab's building blocks: the two-bone IK solver keeps bone
// lengths, reaches what it can and respects the bend limit; the springs
// settle on their target; and every station runs for a while without its
// figure flying apart.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { solveTwoBone } from '../src/client/animLab/ik.ts';
import { SpringPoint } from '../src/client/animLab/springs.ts';
import { LAB_DEFAULTS, makeStations } from '../src/client/animLab/stations.ts';

const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

describe('two-bone IK', () => {
  it('reaches a target in range and keeps both bone lengths', () => {
    const root = v(0, 1, 0);
    const target = v(0.3, 0.3, 0.2);
    const [mid, end] = solveTwoBone(root, target, v(0, 0.6, 1), 0.45, 0.45, 150);
    expect(end.distanceTo(target)).toBeLessThan(1e-4);
    expect(mid.distanceTo(root)).toBeCloseTo(0.45, 4);
    expect(mid.distanceTo(end)).toBeCloseTo(0.45, 4);
  });

  it('bends toward the pole', () => {
    const [mid] = solveTwoBone(v(0, 1, 0), v(0, 0.3, 0), v(0, 0.6, 1), 0.45, 0.45, 150);
    expect(mid.z).toBeGreaterThan(0);
    const [back] = solveTwoBone(v(0, 1, 0), v(0, 0.3, 0), v(0, 0.6, -1), 0.45, 0.45, 150);
    expect(back.z).toBeLessThan(0);
  });

  it('stops short of a target out of reach', () => {
    const [, end] = solveTwoBone(v(0, 1, 0), v(0, -2, 0), v(0, 0, 1), 0.45, 0.45, 150);
    expect(end.distanceTo(v(0, 1, 0))).toBeLessThan(0.9);
    expect(end.distanceTo(v(0, 1, 0))).toBeGreaterThan(0.89);
  });

  it('never folds past the bend limit', () => {
    const root = v(0, 1, 0);
    const [mid, end] = solveTwoBone(root, v(0, 0.98, 0), v(0, 1, 1), 0.45, 0.45, 90);
    const upper = root.clone().sub(mid);
    const lower = end.clone().sub(mid);
    // interior angle at the joint is at least 180 - 90 degrees
    expect((upper.angleTo(lower) * 180) / Math.PI).toBeGreaterThan(89.9);
  });
});

describe('spring', () => {
  it('settles on a still target', () => {
    const s = new SpringPoint();
    s.reset(v(0, 0, 0));
    for (let i = 0; i < 200; i++) s.update(v(1, 2, 3), 1 / 60, { f: 3, z: 0.7, r: 0.5 });
    expect(s.value.distanceTo(v(1, 2, 3))).toBeLessThan(1e-3);
  });

  it('overshoots with low damping and not with critical damping', () => {
    const peak = (z: number): number => {
      const s = new SpringPoint();
      s.reset(v(0, 0, 0));
      let max = 0;
      for (let i = 0; i < 300; i++) max = Math.max(max, s.update(v(1, 0, 0), 1 / 60, { f: 2, z, r: 0 }).x);
      return max;
    };
    expect(peak(0.2)).toBeGreaterThan(1.2);
    expect(peak(1)).toBeLessThan(1.001);
  });
});

describe('lab stations', () => {
  it('run for 30 seconds with every part of every figure at a finite place', () => {
    const tune = { ...LAB_DEFAULTS, body: { ...LAB_DEFAULTS.body }, hands: { ...LAB_DEFAULTS.hands } };
    const stations = makeStations();
    for (let i = 0; i < 30 * 30; i++) for (const s of stations) s.update(1 / 30, tune);
    for (const s of stations) {
      s.group.updateMatrixWorld(true);
      s.figure.group.traverse((obj) => {
        const p = obj.getWorldPosition(new THREE.Vector3());
        expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
        // nothing ends up far from its station
        expect(p.distanceTo(s.origin)).toBeLessThan(8);
      });
    }
  });
});
