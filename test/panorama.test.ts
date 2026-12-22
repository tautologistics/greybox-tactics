// SPDX-License-Identifier: Apache-2.0
// The agent view as a panorama (src/client/view/panorama.ts): as wide as the
// unit's own view cone, drawn round a cylinder so 160° doesn't stretch, and
// only the cube faces the box needs are drawn.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { facesNeeded, panoramaDirection } from '../src/client/view/panorama.ts';
import { SCAN, pitchToward, scanPitch } from '../src/client/view/aimPoint.ts';
import { viewOf } from '../src/sim/sight.ts';
import { AGENT, createWorld } from '../src/sim/index.ts';

const DEG = Math.PI / 180;
/** The agent view's box shape (src/client/eyesOn.ts). */
const SHAPE = 320 / 140;
/** three.js cube face order: +x, -x, +y, -y, +z, -z. */
const named = (faces: boolean[]): string[] => ['+x', '-x', '+y', '-y', '+z', '-z'].filter((_, i) => faces[i]);

describe('agent view panorama', () => {
  it("is as wide as the agent's view cone (Chris: \"Shouldn't the view match the actor's 160deg?\")", () => {
    const world = createWorld({ seed: 3, size: 64, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false });
    const agent = world.units.find((u) => u.kind === AGENT)!;
    expect(viewOf(agent).angle).toBe(160);
    // the box's edges are half the cone either side, evenly spaced between
    expect(panoramaDirection(0, 0.5, 160 * DEG, SHAPE).turn).toBeCloseTo(-80 * DEG);
    expect(panoramaDirection(1, 0.5, 160 * DEG, SHAPE).turn).toBeCloseTo(80 * DEG);
    expect(panoramaDirection(0.75, 0.5, 160 * DEG, SHAPE).turn).toBeCloseTo(40 * DEG);
  });

  it('a 160° view of the usual shape needs only the faces ahead and to either side', () => {
    const ahead = new THREE.Vector3(0, -0.4, 9.7);
    expect(named(facesNeeded(ahead, 160 * DEG, SHAPE))).toEqual(['+x', '-x', '+z']);
    // looking along x instead
    expect(named(facesNeeded(new THREE.Vector3(1, 0, 0), 160 * DEG, SHAPE))).toEqual(['+x', '+z', '-z']);
  });

  it('a view all round, or a tall box, draws the faces behind, above and below too', () => {
    const ahead = new THREE.Vector3(0, 0, 1);
    expect(named(facesNeeded(ahead, 360 * DEG, SHAPE))).toEqual(['+x', '-x', '+y', '-y', '+z', '-z']);
    expect(named(facesNeeded(ahead, 160 * DEG, 0.5))).toEqual(['+x', '-x', '+y', '-y', '+z']);
  });

  it('tilts down to a target in the street from a roof (Chris: "It\'s just straight out ahead no matter what")', () => {
    // eye 10 m up, target's chest 1.3 m up, 10 m across: about 46° down
    const eye = new THREE.Vector3(0, 11.62, 0);
    const chest = new THREE.Vector3(0, 1.3, 10);
    expect(pitchToward(eye, chest) / DEG).toBeCloseTo(-45.9, 0);
    // level with the target: level
    expect(pitchToward(new THREE.Vector3(0, 1.3, 0), chest)).toBeCloseTo(0);
  });

  it('scanning, it looks mostly down at the street, further down from a roof, and now and then up at the roofs', () => {
    const down = (above: number): number => -scanPitch(above, SCAN.up + 1, 0) / DEG;
    // on the street a few degrees down; from a 10 m roof well down onto it
    expect(down(1.62)).toBeGreaterThan(5);
    expect(down(1.62)).toBeLessThan(10);
    expect(down(11.6)).toBeGreaterThan(25);
    expect(down(80)).toBeCloseTo(40, 5);
    // a glance up for SCAN.up seconds in every SCAN.every, most of the time down
    let upFrames = 0;
    for (let t = 0; t < SCAN.every * 10; t += 0.05) if (scanPitch(1.62, t, 0) > 0) upFrames++;
    expect(upFrames / (SCAN.every * 200)).toBeCloseTo(SCAN.up / SCAN.every, 1);
  });

  it('never glances up with the gun up, in a fight (Chris: "that scanning behavior may be continuing while during an engagement")', () => {
    for (let t = 0; t < SCAN.every * 3; t += 0.05) expect(scanPitch(11.6, t, 0, false)).toBeLessThan(0);
  });
});
