// SPDX-License-Identifier: Apache-2.0
// The Record button's recorder keeps the last 10 seconds of every figure,
// and tools/motion.ts reads it back, finds faults and draws a figure.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { KEEP_SECONDS, MotionRecorder, motionFile } from '../src/client/motionRecorder.ts';
import { makeStations } from '../src/client/animLab/allStations.ts';
import { freshTune } from '../src/client/animLab/stations.ts';
import { drawSheet, findFaults } from '../tools/motion.ts';
import { AGENT, createWorld, issue, step } from '../src/sim/index.ts';
import { LiveFigures } from '../src/client/view/liveFigures.ts';
import { unitPose } from '../src/client/view/units.ts';

describe('motion recorder', () => {
  it('keeps the last 10 seconds of every lab figure, and the tool reads it', () => {
    const stations = makeStations();
    const tune = freshTune();
    const recorder = new MotionRecorder();
    for (let i = 0; i < 60 * 14; i++) {
      for (const station of stations) station.update(1 / 60, tune);
      recorder.record(1 / 60, stations.map((station) => station.motionSample()));
    }
    const frames = recorder.kept();
    expect(frames[frames.length - 1].t - frames[0].t).toBeLessThanOrEqual(KEEP_SECONDS);
    expect(frames[frames.length - 1].t - frames[0].t).toBeGreaterThan(KEEP_SECONDS - 0.05);
    const walk = frames[0].figs.find((f) => f.id === 'Walk')!;
    expect(walk.p.length).toBe(19 * 3);
    expect(walk.feet!.length).toBe(14);
    expect(walk.floor!.length).toBe(4);
    const data = JSON.parse(JSON.stringify(motionFile('lab', frames, { labTune: tune })));
    // a steady walk on the flat: no fault found
    expect(findFaults(data).filter((f) => f.fig === 'Walk')).toEqual([]);
    const svg = drawSheet(data, 'Steps', frames[0].t, frames[0].t + 1, 6);
    expect(svg.startsWith('<svg')).toBe(true);
    expect((svg.match(/<line/g) ?? []).length).toBeGreaterThan(100);
  });

  it('records the game\'s figures with the tick each frame drew, nothing while paused', () => {
    const w = createWorld({ seed: 7, size: 80, hostiles: 0, civilians: 0, mission: false, lookouts: false, hideouts: 0, incidents: false, traffic: 0 });
    const live = new LiveFigures(new THREE.Scene());
    const agents = w.units.filter((u) => u.kind === AGENT);
    issue(w, { t: 'move', ids: agents.map((a) => a.id), x: agents[0].x + 12000, y: agents[0].y, formation: 'line', spacing: 1500, together: false });
    for (let t = 0; t < 60; t++) {
      const prev = new Float64Array(w.units.length * 2);
      w.units.forEach((u, i) => {
        prev[i * 2] = u.x;
        prev[i * 2 + 1] = u.y;
      });
      step(w);
      for (let f = 1; f <= 3; f++) {
        live.choose(w, () => true, 40, 40);
        w.units.forEach((u, i) => live.drive(w, u, unitPose(w, u, i, prev, f / 3), 1 / 60, 0xffffff, 0));
        live.finish(w);
        live.record(1 / 60, w.tick, f / 3);
      }
    }
    live.record(0, w.tick, 1);
    const frames = live.recorder.kept();
    expect(frames.length).toBe(180);
    expect(frames[frames.length - 1].tick).toBe(w.tick);
    expect(frames[0].figs.length).toBe(agents.length);
    expect(frames[0].figs[0].info?.speed).toBeDefined();
  });
});
