// SPDX-License-Identifier: Apache-2.0
// The motion audit: the stick figures walk and run up and down a public
// stair, round a city and through the lab, recorded as the Record button
// records them, and tools/motion.ts counts how long anything goes wrong
// (legs short of their feet, hips jumping or sunk, joints flung, feet high
// or under the floor). Each limit is a little over what the motion shows
// now, so a change that makes it worse anywhere fails here. Chris
// (2026-12-19): "I want solid approaches and generalized approaches to all
// these things, not one-off little fixes".
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AGENT, createWorld, issue, step, type World } from '../src/sim/index.ts';
import { PUBLIC_STAIR, STAIR_LANDING } from '../src/sim/map.ts';
import { STAIRS } from '#theme/content/world.ts';
import { LiveFigures } from '../src/client/view/liveFigures.ts';
import { unitPose } from '../src/client/view/units.ts';
import { MotionRecorder, motionFile, type RecordedFrame } from '../src/client/motionRecorder.ts';
import { findFaults } from '../tools/motion.ts';
import { makeStations } from '../src/client/animLab/allStations.ts';
import { freshTune } from '../src/client/animLab/stations.ts';

function run(w: World, ticks: number, live: LiveFigures, all: RecordedFrame[], before?: (t: number) => void): void {
  for (let t = 0; t < ticks; t++) {
    before?.(t);
    const prev = new Float64Array(w.units.length * 2);
    w.units.forEach((u, i) => { prev[i * 2] = u.x; prev[i * 2 + 1] = u.y; });
    step(w);
    for (let f = 1; f <= 3; f++) {
      live.choose(w, () => true, 40, 40);
      w.units.forEach((u, i) => live.drive(w, u, unitPose(w, u, i, prev, f / 3), 1 / 60, 0xffffff, 0));
      live.finish(w);
      live.record(1 / 60, w.tick, f / 3);
      const k = live.recorder.kept();
      all.push(k[k.length - 1]);
    }
  }
}
const seconds = new Map<string, Map<string, number>>();
const summary = (name: string, frames: RecordedFrame[]): void => {
  const data = JSON.parse(JSON.stringify(motionFile('play', frames, {})));
  const faults = findFaults(data);
  const by = new Map<string, { n: number; dur: number; worst: number }>();
  for (const f of faults) {
    const kind = f.what.replace(/^(left|right) /, '').replace(/ \(m\/s; fastest .*\)/, '');
    const s = by.get(kind) ?? { n: 0, dur: 0, worst: 0 };
    s.n++; s.dur += f.to - f.from + 1 / 60; s.worst = Math.max(s.worst, f.worst);
    by.set(kind, s);
  }
  seconds.set(name, new Map([...by].map(([k, s]) => [k, s.dur])));
};
const time = (name: string, kind: string): number => seconds.get(name)?.get(kind) ?? 0;

describe('motion audit', () => {
  it('records the stairs, a city and the lab', () => {
  // stairs, walk and run, up and down
  for (const walk of [true, false]) {
    const w = createWorld({ seed: 1, size: 192, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false });
    const m = w.map;
    const foot = [...m.terrain!.keys()].find((i) => m.terrain![i] === PUBLIC_STAIR && m.ground![i] === STAIRS.rise)!;
    const near = (i: number): number[] => [i + 1, i - 1, i + m.w, i - m.w];
    const landing = near(foot).find((j) => m.terrain![j] === STAIR_LANDING)!;
    const d = foot - landing;
    let head = foot; while (m.terrain![head + d] === PUBLIC_STAIR) head += d;
    const top = head + d;
    const street = near(landing).find((j) => j !== foot && !m.blocked[j] && m.ground![j] === 0 && !m.terrain![j])!;
    const start = street + d * -4;
    const agent = w.units.find((u) => u.kind === AGENT)!;
    for (const u of w.units) if (u !== agent) u.hp = 0;
    issue(w, { t: 'pace', ids: [agent.id], walk });
    const live = new LiveFigures(new THREE.Scene());
    const frames: RecordedFrame[] = [];
    const tx = (i: number): number => (i % m.w) * 1000 + 500;
    const ty = (i: number): number => Math.floor(i / m.w) * 1000 + 500;
    for (const [from, to] of [[start, top], [top, start]]) {
      agent.x = tx(from); agent.y = ty(from);
      issue(w, { t: 'move', ids: [agent.id], x: tx(to), y: ty(to), formation: 'line', spacing: 1500, together: false });
      run(w, walk ? 330 : 130, live, frames);
    }
    summary(walk ? 'stairs-walk' : 'stairs-run', frames);
  }
  // the city: the squad sent round several far points
  for (const walk of [false, true]) {
    const w = createWorld({ seed: 3, size: 192, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false });
    const agents = w.units.filter((u) => u.kind === AGENT);
    for (const u of w.units) if (u.kind !== AGENT) u.hp = 0;
    issue(w, { t: 'pace', ids: agents.map((a) => a.id), walk });
    const live = new LiveFigures(new THREE.Scene());
    const frames: RecordedFrame[] = [];
    const a = agents[0];
    const goals = [[30000, 0], [30000, 30000], [0, 30000], [-20000, 10000]];
    run(w, 900, live, frames, (t) => {
      if (t % 225 === 0) {
        const [dx, dy] = goals[t / 225];
        issue(w, { t: 'move', ids: agents.map((u) => u.id), x: a.x + dx, y: a.y + dy, formation: 'line', spacing: 1500, together: false });
      }
    });
    summary(walk ? 'city-walk' : 'city-run', frames);
  }
  // the lab, 10 s after 3 s to settle
  const stations = makeStations();
  const tune = freshTune();
  const rec = new MotionRecorder();
  for (let i = 0; i < 60 * 13; i++) {
    for (const st of stations) st.update(1 / 60, tune);
    if (i >= 180) rec.record(1 / 60, stations.map((st) => st.motionSample()));
  }
  summary('lab', rec.kept());
  });

  const SHORT = 'leg short of its target (m)';
  const JUMP = 'hips moving up or down fast (m/s)';
  const FLUNG = 'joint flung';
  const HIGH = 'swinging foot high (m above the floor)';
  // seconds of each fault over the whole recording (figures added together)
  it('walking up and down a public stair: no hips jumping at each step, legs reaching', () => {
    // until 2026-12-19 the hips jumped up at every step: 1.8 s over the climb
    expect(time('stairs-walk', JUMP)).toBeLessThan(0.2);
    expect(time('stairs-walk', SHORT)).toBeLessThan(0.15);
    expect(time('stairs-walk', FLUNG)).toBeLessThan(0.15);
  });
  it('running up and down it: no foot flung high, few frames with a leg short', () => {
    expect(time('stairs-run', HIGH)).toBe(0);
    expect(time('stairs-run', SHORT)).toBeLessThan(0.5);
    expect(time('stairs-run', FLUNG)).toBeLessThan(1.3);
  });
  it('running round the city: arms and legs not flung on turns', () => {
    // until 2026-12-19 the body flipped sides as a bend turned the other way: 0.8 s of flung joints, legs short 2.2 s
    expect(time('city-run', FLUNG)).toBeLessThan(0.3);
    expect(time('city-run', SHORT)).toBeLessThan(1.4);
    expect(time('city-run', JUMP)).toBeLessThan(0.1);
    expect(time('city-walk', FLUNG)).toBeLessThan(0.4);
    expect(time('city-walk', SHORT)).toBeLessThan(0.1);
  });
  it('in the lab', () => {
    expect(time('lab', JUMP)).toBeLessThan(0.45);
    expect(time('lab', FLUNG)).toBeLessThan(0.3);
    expect(time('lab', SHORT)).toBeLessThan(0.6);
  });
});
