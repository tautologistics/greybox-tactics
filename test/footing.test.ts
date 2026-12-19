// SPDX-License-Identifier: Apache-2.0
// Where a foot lands on uneven floor (footing.ts): in the middle of a tread,
// one tread a step, whole on deep steps, never over an edge; and the step
// timing that keeps a stride as long as its setting.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { flightStride, patchesAlong, placeFoot, treadsPerStep } from '../src/client/animLab/footing.ts';
import { FOOT } from '../src/client/animLab/figure.ts';
import { makeStations } from '../src/client/animLab/allStations.ts';
import { freshTune, type Station } from '../src/client/animLab/stations.ts';

/** Ordinary stairs going up along +x from x = 0: 0.28 m treads, 0.17 m risers. */
const stairs = (x: number): number => (x < 0 ? 0 : Math.min(10, Math.floor(x / 0.28) + 1) * 0.17);
const flat = (x: number) => (x: number, _z: number): number => stairs(x);
const along = new THREE.Vector3(1, 0, 0);
/** Is the whole foot, heel to toe, on one level for an ankle at x? */
const whole = (h: (x: number) => number, x: number): boolean => {
  for (let s = -FOOT.heel; s <= FOOT.toe; s += 0.005) if (Math.abs(h(x + s) - h(x)) > 0.005) return false;
  return true;
};

describe('foot placement', () => {
  it('cuts the floor into level patches at each edge, a ramp staying one', () => {
    const patches = patchesAlong(flat(0), new THREE.Vector3(-0.5, 0, 0), along, 0, 1.5);
    expect(patches.length).toBe(5);
    expect(patches[2].b - patches[2].a).toBeCloseTo(0.28, 1);
    const ramp = patchesAlong((x) => Math.max(0, x) * 0.1, new THREE.Vector3(-1, 0, 0), along, 0, 3);
    expect(ramp.length).toBe(1);
  });

  it('puts a foot in the middle of the tread it comes down on, not the one the other foot is on', () => {
    for (const plan of [0.3, 0.41, 0.52]) {
      const other = new THREE.Vector3(0.1, stairs(0.1), 0.2);
      const landing = new THREE.Vector3(plan, 0, -0.2);
      placeFoot(flat(0), landing, along, 0.7, other);
      // the middle of the sole over the middle of a tread
      const middle = landing.x + (FOOT.toe - FOOT.heel) / 2;
      expect(Math.abs((middle % 0.28) - 0.14)).toBeLessThan(0.01);
      expect(Math.floor(landing.x / 0.28)).not.toBe(Math.floor(other.x / 0.28));
      expect(landing.y).toBeCloseTo(stairs(landing.x), 6);
      expect(landing.z).toBe(-0.2);
    }
  });

  it('takes ordinary stairs a tread a step walking, two running, two tall ones only at a run', () => {
    expect(treadsPerStep(0.7, 0.28, 0.17)).toBe(1);
    expect(treadsPerStep(1.4, 0.28, 0.17)).toBe(2);
    // the game's public stairs: 0.5 m half treads, 0.3 m high
    expect(treadsPerStep(1.4, 0.5, 0.3)).toBe(1);
    expect(treadsPerStep(3, 0.28, 0.3)).toBe(1);
    // at a pace a tread a step can't keep (over 5 steps a second), more to a step
    expect(treadsPerStep(0.7, 0.5, 0.3, 1.4)).toBe(1);
    expect(treadsPerStep(1.4, 0.5, 0.3, 4.4)).toBe(2);
    expect(treadsPerStep(1.4, 0.28, 0.17, 4.4)).toBe(3);
  });

  it('shortens the stride to the treads on a flight, eased in over the last stride before it', () => {
    expect(flightStride((x) => (x < 0 ? 0 : 0), new THREE.Vector3(), along, 0.7)).toBeUndefined();
    expect(flightStride(flat(0), new THREE.Vector3(0.5, 0, 0), along, 0.7)).toBeCloseTo(0.28, 2);
    const before = flightStride(flat(0), new THREE.Vector3(-0.35, 0, 0), along, 0.7)!;
    expect(before).toBeGreaterThan(0.28);
    expect(before).toBeLessThan(0.7);
  });

  it('keeps a foot whole on a deep step, off both its edges', () => {
    // 1.2 m deep steps, 0.15 m high
    const deep = (x: number): number => (x < 0 ? 0 : Math.min(4, Math.floor(x / 1.2) + 1) * 0.15);
    for (let plan = -0.3; plan < 2.6; plan += 0.07) {
      const landing = new THREE.Vector3(plan, 0, 0);
      placeFoot((x) => deep(x), landing, along, 0.7, new THREE.Vector3(plan - 0.7, 0, 0));
      expect(whole(deep, landing.x), `planned at ${plan.toFixed(2)}, landed at ${landing.x.toFixed(2)}`).toBe(true);
    }
  });
});

describe('steps in the lab', () => {
  const find = (name: string): Station => makeStations().find((s) => s.label === name)!;

  it('walks and runs the loops with steps as long as the Stride setting', () => {
    for (const [name, stride] of [['Walk', 0.7], ['Run', 1.4]] as const) {
      const station = find(name);
      const walker = (station as unknown as { walker: { feet: { swinging: boolean; planted: THREE.Vector3 }[] } }).walker;
      const tune = freshTune();
      const was = [false, false];
      const lands: THREE.Vector3[] = [];
      for (let i = 0; i < 600; i++) {
        station.update(1 / 60, tune);
        walker.feet.forEach((foot, k) => {
          if (was[k] && !foot.swinging && i > 120) lands.push(foot.planted.clone());
          was[k] = foot.swinging;
        });
      }
      const steps = lands.slice(1).map((p, k) => p.distanceTo(lands[k]));
      const mean = steps.reduce((a, b) => a + b, 0) / steps.length;
      // until 2026-12-18 these were 0.4 m and 1.0 m: each foot left the ground half way through its stance
      expect(mean).toBeGreaterThan(stride - 0.08);
      expect(mean).toBeLessThan(stride + 0.08);
    }
  });

  it('on the Steps course sets every foot whole on a step, in the middle of a short one', () => {
    const station = find('Steps');
    const inner = station as unknown as { walker: { feet: { swinging: boolean; planted: THREE.Vector3 }[] }; ground: { height(x: number, z: number): number }; track: { at(d: number): { heading: THREE.Vector3 } }; distance: number };
    const tune = freshTune();
    const was = [false, false];
    let landings = 0;
    let worstMiss = 0;
    let highest = 0;
    for (let i = 0; i < 60 * 40; i++) {
      station.update(1 / 60, tune);
      if (i > 90) for (const leg of station.figure.solved.slice(0, 2)) worstMiss = Math.max(worstMiss, leg.end.distanceTo(leg.target));
      const way = Math.sign(inner.track.at(inner.distance).heading.x) || 1;
      inner.walker.feet.forEach((foot, k) => {
        if (was[k] && !foot.swinging) {
          landings++;
          const h = (x: number): number => inner.ground.height(foot.planted.x + way * (x - foot.planted.x), foot.planted.z);
          expect(whole(h, foot.planted.x)).toBe(true);
          highest = Math.max(highest, foot.planted.y);
        }
        was[k] = foot.swinging;
      });
    }
    expect(landings).toBeGreaterThan(60);
    expect(highest).toBeCloseTo(1.05, 2);
    expect(worstMiss).toBeLessThan(0.06);
  });
});
