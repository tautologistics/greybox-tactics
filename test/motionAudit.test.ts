// SPDX-License-Identifier: Apache-2.0
// The motion audit: the stick figures walk and run up and down a public
// stair, round a city and through the lab, recorded as the Record button
// records them, and tools/motion.ts counts how long anything goes wrong
// (legs short of their feet, hips jumping, a planted leg folded, joints
// flung, feet high or under the floor). Each limit is a little over what the motion shows
// now, so a change that makes it worse anywhere fails here. Chris
// (2026-12-19): "I want solid approaches and generalized approaches to all
// these things, not one-off little fixes".
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { writeFileSync } from 'node:fs';
import { AGENT, createWorld, findPath, isBlocked, issue, step, tileCenter, type World } from '../src/sim/index.ts';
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
const worsts = new Map<string, Map<string, number>>();
const summary = (name: string, frames: RecordedFrame[]): void => {
  const data = JSON.parse(JSON.stringify(motionFile('play', frames, {})));
  const faults = findFaults(data);
  if (process.env.MOTION_DUMP === name) writeFileSync(`/tmp/${name}.json`, JSON.stringify(data));
  const by = new Map<string, { n: number; dur: number; worst: number }>();
  for (const f of faults) {
    const kind = f.what.replace(/^(left|right) /, '').replace(/ \(m\/s; fastest .*\)/, '');
    const s = by.get(kind) ?? { n: 0, dur: 0, worst: 0 };
    s.n++; s.dur += f.to - f.from + 1 / 60; s.worst = Math.max(s.worst, f.worst);
    by.set(kind, s);
  }
  seconds.set(name, new Map([...by].map(([k, s]) => [k, s.dur])));
  worsts.set(name, new Map([...by].map(([k, s]) => [k, s.worst])));
  // MOTION_AUDIT=1 prints each fault's seconds, count and worst
  if (process.env.MOTION_AUDIT) for (const [k, s] of by) console.log(`${name.padEnd(12)} ${k.padEnd(52)} ${s.dur.toFixed(2)} s  ${s.n}x  worst ${s.worst.toFixed(2)}`);
};
let escapeFrames: RecordedFrame[] = [];
const time = (name: string, kind: string): number => seconds.get(name)?.get(kind) ?? 0;
const worst = (name: string, kind: string): number => worsts.get(name)?.get(kind) ?? 0;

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
    if (walk) continue;
    // a hairpin at the foot: down the flight at a run and straight back up
    // beside it, the route turning sharply on the landing (Chris's recording,
    // 2026-12-19: a runner turning at the foot of a stair left a foot
    // behind and the hips sank to 0.34 m)
    const beside = street + d * 3;
    if (!m.blocked[beside] && m.ground![beside] === 0 && !m.terrain![beside]) {
      const pin: RecordedFrame[] = [];
      const live2 = new LiveFigures(new THREE.Scene());
      agent.x = tx(top); agent.y = ty(top);
      agent.nowSpeed = 0;
      issue(w, { t: 'move', ids: [agent.id], x: tx(beside), y: ty(beside), formation: 'line', spacing: 1500, together: false });
      run(w, 110, live2, pin);
      summary('stair-hairpin', pin);
    }
  }
  // A wall stair's foot, turned at sharply: down a flight up a building's
  // wall at a run onto the street and back along beside it, then back up
  // (Chris's recording, 2026-12-19: the route turned 127° at the foot of
  // such a flight at 3.7 m/s; a leg folded to 0.2 m and the hips sank)
  {
    const w = createWorld({ seed: 1, size: 192, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false });
    const m = w.map;
    const layer = m.roofs!.findIndex((r) => (r.flights?.length ?? 0) > 0 && !r.walk) + 1;
    const flight = m.roofs![layer - 1].flights![0];
    const foot = flight[0];
    const top = flight[flight.length - 1];
    const fx = foot % m.w;
    const fy = Math.floor(foot / m.w);
    // the way down the flight at its foot, and the street tile 2 to 4 away
    // whose way out turns nearest 130° from it
    const down = [fx - (flight[1] % m.w), fy - Math.floor(flight[1] / m.w)];
    let goal = -1;
    let best = Infinity;
    for (let y = fy - 4; y <= fy + 4; y++)
      for (let x = fx - 4; x <= fx + 4; x++) {
        const i = y * m.w + x;
        const far = Math.hypot(x - fx, y - fy);
        if (far < 2 || far > 4 || m.blocked[i] || (m.stair && m.stair[i]) || m.ground?.[i]) continue;
        const turn = (Math.acos(((x - fx) * down[0] + (y - fy) * down[1]) / far / Math.hypot(down[0], down[1])) * 180) / Math.PI;
        if (Math.abs(turn - 130) < best) [best, goal] = [Math.abs(turn - 130), i];
      }
    const agent = w.units.find((u) => u.kind === AGENT)!;
    for (const u of w.units) if (u !== agent) u.hp = 0;
    issue(w, { t: 'pace', ids: [agent.id], walk: false });
    agent.x = (top % m.w) * 1000 + 500;
    agent.y = Math.floor(top / m.w) * 1000 + 500;
    agent.layer = layer;
    const live = new LiveFigures(new THREE.Scene());
    const frames: RecordedFrame[] = [];
    for (const to of [goal, top]) {
      issue(w, { t: 'move', ids: [agent.id], x: (to % m.w) * 1000 + 500, y: Math.floor(to / m.w) * 1000 + 500, formation: 'line', spacing: 1500, together: false });
      run(w, 120, live, frames);
    }
    summary('wall-hairpin', frames);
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
  // A fire escape: the squad sent up one to the roof, then back down to the
  // street (Chris's recordings, 2026-12-21: a 1.75 m step up onto each
  // platform, and at the top a foot set on the street 11 m below)
  {
    const w = createWorld({ seed: 2, size: 192, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false });
    const m = w.map;
    let rid = 0;
    let landing = -1;
    for (let k = 0; k < m.roofs!.length && landing < 0; k++) for (const l of m.roofs![k].landings) if (landing < 0 && m.ladder?.[l] === 2) [rid, landing] = [k + 1, l];
    const lx = landing % m.w;
    const ly = Math.floor(landing / m.w);
    const height = m.roofs![rid - 1].height;
    let roof = -1;
    for (let i = 0; i < m.w * m.h && roof < 0; i++) if (m.roof![i] === rid && m.level![i] === height && Math.abs((i % m.w) - lx) + Math.abs(Math.floor(i / m.w) - ly) > 3) roof = i;
    let street = -1;
    for (let r = 4; r < 12 && street < 0; r++)
      for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r]]) {
        const i = (ly + dy) * m.w + lx + dx;
        if (street < 0 && !isBlocked(m, lx + dx, ly + dy) && !m.stair![i] && findPath(m, lx, ly, lx + dx, ly + dy)?.length) street = i;
      }
    const agents = w.units.filter((u) => u.kind === AGENT);
    for (const u of w.units) if (u.kind !== AGENT) u.hp = 0;
    agents.forEach((u, k) => Object.assign(u, { x: tileCenter(street % m.w) + k * 300, y: tileCenter(Math.floor(street / m.w)), layer: 0 }));
    const live = new LiveFigures(new THREE.Scene());
    const frames: RecordedFrame[] = [];
    for (const to of [roof, street]) {
      issue(w, { t: 'move', ids: agents.map((a) => a.id), x: tileCenter(to % m.w), y: tileCenter(Math.floor(to / m.w)), formation: 'box', spacing: 1400, together: false });
      run(w, 2400, live, frames);
    }
    escapeFrames = frames;
    summary('escape', frames);
  }
  }, 120000);

  const SHORT = 'leg short of its target (m)';
  const JUMP = 'hips moving up or down fast (m/s)';
  const FLUNG = 'joint flung';
  const HIGH = 'swinging foot high (m above the floor)';
  const FOLDED = 'planted leg folded (m hip to ankle, under 0.45)';
  const LIFTED = 'foot lifted ahead of the hips (m)';
  // seconds of each fault over the whole recording (figures added together)
  it('walking up and down a public stair: no hips jumping at each step, legs reaching', () => {
    // until 2026-12-19 the hips jumped up at every step: 1.8 s over the climb
    expect(time('stairs-walk', JUMP)).toBeLessThan(0.2);
    expect(time('stairs-walk', SHORT)).toBeLessThan(0.15);
    expect(time('stairs-walk', FLUNG)).toBeLessThan(0.15);
  });
  it('running up and down it: no foot flung high, few frames with a leg short', () => {
    expect(time('stairs-run', HIGH)).toBe(0);
    expect(time('stairs-run', SHORT)).toBeLessThan(0.4);
    expect(time('stairs-run', FLUNG)).toBeLessThan(1.2);
  });
  it('turning sharply at the foot of a flight at a run', () => {
    expect(time('stair-hairpin', FLUNG)).toBeLessThan(0.9);
    expect(time('stair-hairpin', SHORT)).toBeLessThan(0.55);
    expect(time('stair-hairpin', JUMP)).toBeLessThan(1.4);
    // a wall stair wrapping round a building: until 2026-12-19 feet were sent
    // 8 m up onto the roof's height (legs 8 m short, feet 8.9 m high), a leg
    // folded to 0.2 m and the hips sat down to 0.3 m
    expect(worst('wall-hairpin', SHORT)).toBeLessThan(0.6);
    expect(worst('wall-hairpin', HIGH)).toBeLessThan(1.2);
    expect(time('wall-hairpin', SHORT)).toBeLessThan(2);
    // at stair pace (Chris, 2026-12-20, "Capped") the runner comes down the
    // wall stair at 2 m/s; until 2026-12-23 the leg behind folded 1 to 9 cm
    // under 0.45 m at most steps down (0.68 s): the hips were over the foot
    // behind, a tread up, as the next foot came down. Now the walker carries
    // the hips on over the lower foot and a standing leg is never drawn
    // folded (gait.ts No planted leg folded; figure.ts keepLegsUnfolded)
    expect(time('wall-hairpin', FOLDED)).toBeLessThan(0.1);
    // a figure that stops on the flight stands on its steps: until
    // 2026-12-20 its feet slid over a step's edge as they settled, 0.24 m
    // under the floor for half a second
    expect(time('wall-hairpin', 'planted foot below the floor (m)')).toBeLessThan(0.1);
    expect(time('wall-hairpin', FLUNG)).toBeLessThan(1.6);
    // setting off back up the flight with the cycle part way through a
    // swing: until 2026-12-23 that foot jumped 0.7 m in a frame (a toe at 58
    // m/s) and the hips 11 m/s; it now swings from where it stood
    expect(worst('wall-hairpin', FLUNG)).toBeLessThan(50);
    expect(worst('wall-hairpin', JUMP)).toBeLessThan(5);
  });
  it('running round the city: arms and legs not flung on turns', () => {
    // until 2026-12-19 the body flipped sides as a bend turned the other way: 0.8 s of flung joints, legs short 2.2 s
    expect(time('city-run', FLUNG)).toBeLessThan(0.35);
    expect(time('city-run', SHORT)).toBeLessThan(0.4);
    expect(time('city-run', JUMP)).toBeLessThan(0.1);
    expect(time('city-walk', FLUNG)).toBeLessThan(0.25);
    expect(time('city-walk', SHORT)).toBeLessThan(0.1);
  });
  it('up and down a fire escape: each step a few treads, never down off its edge', () => {
    // every footfall: how far it climbs or drops from where the foot left,
    // and the hips never thrown down or up a storey in a frame
    let steepest = 0;
    let hipJump = 0;
    const left = new Map<string, number>();
    const hips = new Map<string, number>();
    for (const frame of escapeFrames) {
      for (const fig of frame.figs) {
        const y = fig.p[1] / 1000;
        const before = hips.get(fig.id);
        if (before !== undefined) hipJump = Math.max(hipJump, Math.abs(y - before));
        hips.set(fig.id, y);
        const feet = fig.feet;
        if (!feet) continue;
        // on a ladder the feet are on the rungs (climbPose), not stepping
        if (fig.info?.ladder) {
          for (let j = 0; j < 2; j++) left.delete(`${fig.id}:${j}`);
          continue;
        }
        for (let j = 0; j < 2; j++) {
          const key = `${fig.id}:${j}`;
          const swinging = feet[j * 7 + 6] === 1;
          if (swinging && !left.has(key)) left.set(key, feet[j * 7 + 1] / 1000);
          if (swinging) steepest = Math.max(steepest, Math.abs(feet[j * 7 + 4] / 1000 - left.get(key)!));
          if (!swinging) left.delete(key);
        }
      }
    }
    expect(escapeFrames.length).toBeGreaterThan(1000);
    expect(steepest).toBeLessThan(1.15);
    expect(hipJump).toBeLessThan(0.25);
    // a little over now, four figures up and down at a brisk walk (Chris,
    // 2026-12-21, yes to slowing the climb: at its old run, 2.6 s of legs
    // short and 9.7 s of hips moving fast; before the footing fixes that day
    // three times as many spells of legs short)
    expect(time('escape', SHORT)).toBeLessThan(1);
    expect(time('escape', JUMP)).toBeLessThan(2);
    expect(time('escape', FLUNG)).toBeLessThan(2);
    // a standing leg folded: 1.07 s until 2026-12-23, now about 0.6 s
    expect(time('escape', FOLDED)).toBeLessThan(0.7);
  });
  it('in the lab', () => {
    expect(time('lab', JUMP)).toBeLessThan(0.45);
    expect(time('lab', FLUNG)).toBeLessThan(0.3);
    expect(time('lab', SHORT)).toBeLessThan(0.6);
    // until 2026-12-20 a foot coming down the Steps lifted again still 0.3 m
    // in front of the hips, the legs out ahead of the body all the way down
    expect(worst('lab', LIFTED)).toBeLessThan(0.1);
    // the Steps: a standing leg folded 0.1 s until 2026-12-23
    expect(time('lab', FOLDED)).toBe(0);
  });
});
