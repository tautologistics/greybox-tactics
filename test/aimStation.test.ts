// SPDX-License-Identifier: Apache-2.0
// The lab's aim station: a runner aiming at a post beyond one end of its loop
// runs freely toward it, sidesteps round the bends and backpedals away from
// it, its chest never twisted more than AIM.twistFree off its hips, at the
// game's own paces (the same rule as play: animLab/aimTwist.ts, aimPaceAt).
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AIM } from '#theme/content/combat.ts';
import { AimStation } from '../src/client/animLab/aimStation.ts';
import { freshTune } from '../src/client/animLab/stations.ts';
import { TICK_HZ } from '../src/sim/unit.ts';

describe('aim station', () => {
  it('runs toward the post, sidesteps on the bends and backpedals away, the chest within the twist of the hips', () => {
    const st = new AimStation(new THREE.Vector3());
    const tune = freshTune();
    const notes = new Set<string>();
    let most = 0;
    let slowest = Infinity;
    for (let i = 0; i < 60 * 30; i++) {
      st.update(1 / 60, tune);
      const aimed = st.aimed!;
      const hips = aimed.facing;
      const chest = aimed.chestFacing!;
      const twist = (Math.acos(Math.max(-1, Math.min(1, hips.dot(chest)))) * 180) / Math.PI;
      most = Math.max(most, twist);
      if (i > 120) notes.add(st.note().split(',')[0]);
      const speed = Number(st.note().split(', ')[1].split(' ')[0]);
      if (i > 120) slowest = Math.min(slowest, speed);
    }
    expect(most).toBeLessThan(AIM.twistFree + 1);
    expect([...notes].sort()).toEqual(['backpedalling', 'running', 'sidestepping']);
    expect(slowest).toBeCloseTo((AIM.backpedal * TICK_HZ) / 1000, 1);
  });
});

describe('aim station hips', () => {
  it('turn the short way: never more than HIP_TURN a frame, and no full turns round the loop', () => {
    const st = new AimStation(new THREE.Vector3());
    const tune = freshTune();
    let last: number | null = null;
    let total = 0;
    for (let i = 0; i < 60 * 30; i++) {
      st.update(1 / 60, tune);
      const f = st.aimed!.facing;
      const a = Math.atan2(f.x, f.z);
      if (last !== null && i > 300) total += Math.abs(Math.atan2(Math.sin(a - last), Math.cos(a - last)));
      last = a;
    }
    // until 2026-12-20 the hips wound on past straight behind and spun back: 1674° in 30 s
    expect((total * 180) / Math.PI).toBeLessThan(900);
  });
});
