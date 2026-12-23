// SPDX-License-Identifier: Apache-2.0
// Squad plans (src/modes/realtime/sim/plans.ts): higher orders built on the
// squad tactics and location orders, given with a spot; any order of the
// player's own takes an agent out (Chris, 2026-12-23: "a set interactions/UX
// on top of the existing basic behaviors and gives the option of using either
// or both").
import { describe, expect, it } from 'vitest';
import { AGENT, DUTY_FIRE, DUTY_GUARD, HOSTILE, TACTIC_FLANK, createWorld, hashWorld, issue, makeVision, step, tileCenter, type GameMap, type Unit, type World } from '../src/sim/index.ts';
import { SQUAD_PLANS } from '#theme/content/combat.ts';
import { PLAN_BREAK, PLAN_FLANK, PLAN_TAKE, PLAN_WATCH, realtimeState } from '../src/modes/realtime/sim/plans.ts';

/** An open 60 x 40 street with low walls dotted about (as the tactics tests). */
function field(): GameMap {
  const m: GameMap = { w: 60, h: 40, seed: 0, blocked: new Uint8Array(60 * 40), height: new Uint8Array(60 * 40), spawnX: 1, spawnY: 1 };
  m.low = new Uint8Array(m.w * m.h);
  for (let x = 6; x < 56; x += 6)
    for (let y = 4; y < 36; y += 6)
      for (const dy of [0, 1]) {
        const i = (y + dy) * m.w + x;
        m.blocked[i] = 1;
        m.height[i] = 10;
        m.low[i] = 1;
      }
  return m;
}

/** Four agents at x = 10; with `foes`, four gang members at x = 46 the squad can see. */
function scene(foes: boolean): { w: World; agents: Unit[] } {
  const w = createWorld({ seed: 5, agents: 4, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false, size: 64 });
  w.map = field();
  w.vision = makeVision(w.map);
  w.vision.vis.fill(1);
  const agents = w.units.filter((u) => u.kind === AGENT);
  agents.forEach((a, i) => {
    a.x = tileCenter(10);
    a.y = tileCenter(14 + i * 3);
    a.postX = a.x;
    a.postY = a.y;
  });
  if (foes) for (let i = 0; i < 4; i++) issue(w, { t: 'spawn', kind: HOSTILE, x: tileCenter(46), y: tileCenter(14 + i * 3) });
  step(w);
  // these tests look at where they go, not who wins
  for (const u of w.units) u.hp = u.maxHp = 1e6;
  return { w, agents };
}

const plan = (w: World, kind: number, agents: Unit[], x: number, y: number): void => issue(w, { t: 'mode', act: 'plan', id: kind, ids: agents.map((a) => a.id), x, y });
const near = (u: Unit, x: number, y: number): boolean => Math.hypot(u.x - x, u.y - y) <= (SQUAD_PLANS.near + 1) * 1000;
/** Run until no plan is under way (at most `most` ticks); the ticks it took. */
function runOut(w: World, most: number): number {
  for (let t = 0; t < most; t++) {
    step(w);
    if (!realtimeState(w).plans.length) return t;
  }
  return most;
}

describe('squad plans', () => {
  it('take a position: bounds to the spot by halves, then guards it', () => {
    const { w, agents } = scene(false);
    const [x, y] = [tileCenter(34), tileCenter(19)];
    plan(w, PLAN_TAKE, agents, x, y);
    expect(agents.every((a) => a.plan > 0)).toBe(true);
    // by halves: never the whole squad on the move at once while bounding
    expect(agents.filter((a) => a.moving).length).toBeLessThanOrEqual(2);
    const took = runOut(w, 2000);
    expect(took).toBeLessThan(2000);
    for (let t = 0; t < 400; t++) step(w);
    expect(agents.every((a) => a.duty === DUTY_GUARD && a.plan === 0)).toBe(true);
    expect(agents.every((a) => near(a, x, y))).toBe(true);
  });

  it('take a position with enemies about: still makes its way toward the spot', () => {
    const { w, agents } = scene(true);
    const [x, y] = [tileCenter(28), tileCenter(19)];
    const before = agents.reduce((s, a) => s + Math.hypot(a.x - x, a.y - y), 0);
    plan(w, PLAN_TAKE, agents, x, y);
    runOut(w, 3000);
    const after = agents.reduce((s, a) => s + Math.hypot(a.x - x, a.y - y), 0);
    expect(after).toBeLessThan(before * 0.5);
  });

  it('pin and flank: half fire on the spot while the other half go round, then the pinning stops', () => {
    const { w, agents } = scene(true);
    const [x, y] = [tileCenter(46), tileCenter(19)];
    plan(w, PLAN_FLANK, agents, x, y);
    const pinners = agents.filter((a) => a.duty === DUTY_FIRE);
    const flankers = agents.filter((a) => a.tactic === TACTIC_FLANK);
    expect(pinners.length).toBe(2);
    expect(flankers.length).toBe(2);
    expect(pinners.every((a) => a.dutyX === x && a.dutyY === y)).toBe(true);
    expect(runOut(w, 3000)).toBeLessThan(3000);
    expect(pinners.every((a) => a.duty !== DUTY_FIRE)).toBe(true);
    expect(agents.every((a) => a.plan === 0)).toBe(true);
  });

  it('break contact: falls back by halves to the rally spot, then takes cover there', () => {
    const { w, agents } = scene(true);
    const [x, y] = [tileCenter(2), tileCenter(19)];
    plan(w, PLAN_BREAK, agents, x, y);
    expect(agents.filter((a) => a.moving).length).toBeLessThanOrEqual(2);
    expect(runOut(w, 3000)).toBeLessThan(3000);
    const mean = agents.reduce((s, a) => s + a.x, 0) / agents.length;
    expect(mean).toBeLessThan(tileCenter(8));
    expect(agents.every((a) => a.plan === 0 && a.tactic === 0)).toBe(true);
  });

  it('overwatch: each takes a spot with a line on the spot and holds, at once', () => {
    const { w, agents } = scene(false);
    plan(w, PLAN_WATCH, agents, tileCenter(30), tileCenter(19));
    expect(realtimeState(w).plans.length).toBe(0);
    expect(agents.every((a) => a.plan === 0)).toBe(true);
    for (let t = 0; t < 300; t++) step(w);
    expect(agents.every((a) => !a.moving)).toBe(true);
  });

  it("an order of the player's own takes that agent out of the plan; the rest carry on", () => {
    const { w, agents } = scene(false);
    plan(w, PLAN_TAKE, agents, tileCenter(34), tileCenter(19));
    step(w);
    issue(w, { t: 'move', ids: [agents[0].id], x: tileCenter(10), y: tileCenter(30), formation: 'line', spacing: 1500, together: false });
    step(w);
    expect(agents[0].plan).toBe(0);
    expect(agents.slice(1).every((a) => a.plan > 0)).toBe(true);
    runOut(w, 2000);
    for (let t = 0; t < 400; t++) step(w);
    expect(agents[0].duty).not.toBe(DUTY_GUARD);
    expect(agents.slice(1).every((a) => a.duty === DUTY_GUARD)).toBe(true);
  });

  it('plays the same every time (in the world hash)', () => {
    const run = (): string => {
      const { w, agents } = scene(true);
      plan(w, PLAN_FLANK, agents, tileCenter(46), tileCenter(19));
      for (let t = 0; t < 200; t++) step(w);
      return String(hashWorld(w));
    };
    expect(run()).toBe(run());
  });
});
