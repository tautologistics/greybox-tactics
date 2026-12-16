// SPDX-License-Identifier: Apache-2.0
// How hostile squads notice agents: stance, lookouts, suspicion, going to look.
import { describe, expect, it } from 'vitest';
import { AWARE, STANCES } from '#theme/content/combat.ts';
import { EVENT_KINDS } from '#theme/content/events.ts';
import {
  AGENT,
  HOSTILE,
  ONE,
  awareness,
  createWorld,
  hashWorld,
  heatOf,
  issue,
  makeVision,
  restore,
  snapshot,
  step,
  tileCenter,
  type GameMap,
  type Unit,
  type World,
  setPost,
} from '../src/sim/index.ts';

const COVERT = STANCES.findIndex((s) => s.id === 'covert');
const ENGAGE = STANCES.findIndex((s) => s.id === 'engage');

function openMap(w: number, h: number): GameMap {
  return { w, h, seed: 0, blocked: new Uint8Array(w * h), height: new Uint8Array(w * h), spawnX: 1, spawnY: 1 };
}

/** One agent and a squad of two unarmed hostiles (group 5) on an open 64x32 map. */
function field(stance: number, watch = false): { w: World; a: Unit; hs: Unit[] } {
  const w = createWorld({ seed: 3, agents: 1, civilians: 0, incidents: false, size: 64 });
  w.map = openMap(64, 32);
  w.vision = makeVision(w.map);
  const a = w.units.find((u) => u.kind === AGENT)!;
  a.x = tileCenter(4);
  a.y = tileCenter(16);
  a.hp = a.maxHp = 100000;
  issue(w, { t: 'stance', ids: [a.id], stance });
  const hs: Unit[] = [];
  for (const [tx, ty] of [[30, 16], [30, 18]]) {
    issue(w, { t: 'spawn', kind: HOSTILE, x: tileCenter(tx), y: tileCenter(ty) });
    const h = w.units[w.units.length - 1];
    h.group = 5;
    h.weapon = -1;
    h.inv = [];
    h.idle = 1e9;
    h.fx = -ONE; // looking towards the agent's side
    h.fy = 0;
    hs.push(h);
  }
  if (watch) {
    // a lookout far off makes the squad watchful
    issue(w, { t: 'spawn', kind: HOSTILE, x: tileCenter(60), y: tileCenter(2) });
    const l = w.units[w.units.length - 1];
    l.group = 5;
    l.post = 1;
    l.postX = l.x;
    l.postY = l.y;
    l.weapon = -1;
    l.inv = [];
    l.fx = ONE;
    l.fy = 0;
  }
  return { w, a, hs };
}

/** Put the agent `m` metres in front of the first hostile. */
function infront(a: Unit, h: Unit, m: number): void {
  a.x = h.x - m * 1000;
  a.y = h.y;
  a.path = [];
  a.moving = false;
  setPost(a, a.x, a.y);
}

function runUntil(w: World, max: number, done: () => boolean): number {
  for (let i = 0; i < max; i++) {
    if (done()) return i;
    step(w);
  }
  return done() ? max : -1;
}

describe('awareness', () => {
  it('a covert agent walks right past an ordinary squad', () => {
    const { w, a, hs } = field(COVERT);
    infront(a, hs[0], 6);
    for (let i = 0; i < 300; i++) step(w);
    expect(hs.every((h) => !h.alert)).toBe(true);
    expect(heatOf(w, 5).meter).toBe(0);
    expect(awareness(w).level).toBe(0);
  });

  it('an agent in Engage stance is recognised and sets the squad off', () => {
    const { w, a, hs } = field(ENGAGE);
    infront(a, hs[0], 6);
    expect(runUntil(w, 20, () => hs.every((h) => h.alert === 1))).toBeGreaterThanOrEqual(0);
    expect(awareness(w).level).toBe(3);
  });

  it('a watchful squad grows suspicious of a covert agent, faster up close', () => {
    const near = field(COVERT, true);
    infront(near.a, near.hs[0], 2);
    const tNear = runUntil(near.w, 400, () => near.hs[0].alert === 1);
    const far = field(COVERT, true);
    infront(far.a, far.hs[0], 9);
    let sawSuspicion = false;
    const tFar = runUntil(far.w, 600, () => {
      if (awareness(far.w).level === 1) sawSuspicion = true;
      return far.hs[0].alert === 1;
    });
    expect(tNear).toBeGreaterThan(0);
    expect(tFar).toBeGreaterThan(tNear);
    expect(sawSuspicion).toBe(true);
  });

  it('a suspicious squad stops and its leader goes over to look', () => {
    const { w, a, hs } = field(COVERT, true);
    infront(a, hs[0], 10);
    hs[0].fx = -ONE;
    runUntil(w, 200, () => heatOf(w, 5).meter >= AWARE.suspect);
    // step the agent back out of view: the squad goes to where it saw it
    const seenX = heatOf(w, 5).x;
    a.x = tileCenter(1);
    a.y = tileCenter(30);
    setPost(a, a.x, a.y);
    const x0 = hs[0].x;
    for (let i = 0; i < 160; i++) step(w);
    expect(hs[0].alert).toBe(0);
    expect(Math.abs(hs[0].x - seenX)).toBeLessThan(Math.abs(x0 - seenX));
  });

  it('awareness cools off out of sight, back to passing unnoticed in Covert', () => {
    // the same run twice: one walks back in while still known, one waits it out
    const runs = [field(ENGAGE), field(ENGAGE)];
    for (const { w, a, hs } of runs) {
      infront(a, hs[0], 6);
      runUntil(w, 20, () => hs[0].alert === 1);
      // go covert and slip away far out of view
      issue(w, { t: 'stance', ids: [a.id], stance: COVERT });
      a.x = tileCenter(2);
      a.y = tileCenter(2);
      setPost(a, a.x, a.y);
      a.wanted = 0;
      expect(runUntil(w, 1500, () => hs.every((h) => !h.alert))).toBeGreaterThan(0);
      // still known on sight for a while after the hunt is off
      expect(awareness(w).level).toBe(2);
      expect(awareness(w).left).toBeGreaterThan(0);
    }
    const [k, c] = runs;
    infront(k.a, k.hs[0], 5);
    k.hs[0].fx = -ONE;
    k.hs[0].fy = 0;
    // a squad still wary turns to the spot it last saw them; walk in from that side
    heatOf(k.w, 5).x = k.a.x;
    heatOf(k.w, 5).y = k.a.y;
    expect(runUntil(k.w, 20, () => k.hs[0].alert === 1)).toBeGreaterThanOrEqual(0);
    expect(runUntil(c.w, 1500, () => heatOf(c.w, 5).meter === 0)).toBeGreaterThan(0);
    expect(awareness(c.w).level).toBe(0);
    infront(c.a, c.hs[0], 5);
    c.hs[0].fx = -ONE;
    c.hs[0].fy = 0;
    for (let i = 0; i < 200; i++) step(c.w);
    expect(c.hs[0].alert).toBe(0);
  });

  it('a noise sends a squad to look, but it still takes covert agents for passers-by', () => {
    const { w, a, hs } = field(COVERT);
    infront(a, hs[0], 5);
    const gun = EVENT_KINDS.findIndex((k) => k.id === 'gunfire');
    issue(w, { t: 'event', kind: gun, x: hs[0].x + 8000, y: hs[0].y });
    hs[0].weapon = 0;
    hs[0].inv = [0];
    let shots = 0;
    for (let i = 0; i < 200; i++) {
      step(w);
      shots += w.shots.filter((s) => s.tick === w.tick - 1 && s.from === hs[0].id).length;
    }
    expect(hs[0].alert || hs[0].alertTick).toBeTruthy();
    expect(shots).toBe(0);
    expect(heatOf(w, 5).meter).toBeLessThan(AWARE.know);
    expect(awareness(w).level).toBeLessThan(2);
  });

  it('snapshot and restore keep the meter', () => {
    const { w, a, hs } = field(COVERT, true);
    infront(a, hs[0], 8);
    for (let i = 0; i < 30; i++) step(w);
    expect(heatOf(w, 5).meter).toBeGreaterThan(0);
    const w2 = restore(snapshot(w));
    expect(heatOf(w2, 5)).toEqual(heatOf(w, 5));
    expect(hashWorld(w2)).toBe(hashWorld(w));
  });
});
