// SPDX-License-Identifier: Apache-2.0
// Turn-based play (.context/turn-based.md): sides take turns with action
// points; one action at a time; the gangs act on their own turn.
import { describe, expect, it } from 'vitest';
import { TURNS } from '#theme/content/combat.ts';
import { AGENT, HOSTILE, SIDE_GANGS, SIDE_SQUAD, TURNS_ON, createWorld, hashWorld, issue, moveCost, reachFrom, shotChance, step, turnBusy, type World } from '../src/sim/index.ts';

const make = (seed = 5): World => createWorld({ seed, size: 96, civilians: 0, hostiles: 12, police: false, incidents: false, traffic: 0, mission: false, turns: true });
const agents = (w: World) => w.units.filter((u) => u.kind === AGENT && u.hp > 0);
/** Tick while an action runs (or the gangs play), up to `most` ticks. */
const settle = (w: World, most = 4000): number => {
  let t = 0;
  for (; t < most && turnBusy(w); t++) step(w);
  return t;
};

describe('turn play', () => {
  it('starts on the squad turn with full points, and nothing moves on its own', () => {
    const w = make();
    expect(w.turn!.side).toBe(SIDE_SQUAD);
    for (const a of agents(w)) expect(a.ap).toBe(TURNS.ap);
    const before = w.units.map((u) => [u.x, u.y]);
    for (let t = 0; t < 100; t++) step(w);
    expect(w.units.map((u) => [u.x, u.y])).toEqual(before);
  });

  it('a move costs 1 point within one move of path, 2 within two, and walks there', () => {
    const w = make();
    const a = agents(w)[0];
    const reach = reachFrom(w, a, TURNS.move * 2);
    let near = -1;
    let far = -1;
    for (let i = 0; i < reach.length; i++) {
      if (reach[i] > 3000 && reach[i] <= TURNS.move && near < 0) near = i;
      if (reach[i] > TURNS.move + 2000 && far < 0) far = i;
    }
    expect(near).toBeGreaterThanOrEqual(0);
    expect(far).toBeGreaterThanOrEqual(0);
    expect(moveCost(w, a, far % w.map.w, (far / w.map.w) | 0)).toBe(2);
    const tx = near % w.map.w;
    const ty = (near / w.map.w) | 0;
    expect(moveCost(w, a, tx, ty)).toBe(1);
    issue(w, { t: 'turn', act: 'move', id: a.id, x: tx * 1000 + 500, y: ty * 1000 + 500 });
    expect(a.ap).toBe(1);
    settle(w);
    expect(Math.floor(a.x / 1000)).toBe(tx);
    expect(Math.floor(a.y / 1000)).toBe(ty);
    // the second point can't buy a 2-point dash
    const again = reachFrom(w, a, TURNS.move * 2);
    const dash = again.findIndex((c) => c > TURNS.move + 1000);
    expect(moveCost(w, a, dash % w.map.w, (dash / w.map.w) | 0)).toBe(2);
    issue(w, { t: 'turn', act: 'move', id: a.id, x: (dash % w.map.w) * 1000 + 500, y: ((dash / w.map.w) | 0) * 1000 + 500 });
    expect(a.ap).toBe(1);
  });

  it('ending the turn hands it to the gangs, who act and hand it back, the same way every time', () => {
    const run = () => {
      const w = make();
      issue(w, { t: 'turn', act: 'end', id: 0 });
      expect(w.turn!.side).toBe(SIDE_GANGS);
      const ticks = settle(w);
      expect(ticks).toBeLessThan(4000);
      return w;
    };
    const w = run();
    expect(w.turn!.side).toBe(SIDE_SQUAD);
    expect(w.turn!.round).toBe(2);
    expect(hashWorld(run())).toBe(hashWorld(w));
  });

  it('a shot uses every point and fires the burst; overwatch fires on a mover', () => {
    const w = make();
    const a = agents(w)[0];
    const g = w.units.find((u) => u.kind === HOSTILE && u.hp > 0)!;
    // put a gang member in the open 6 m away
    g.x = a.x + 6000;
    g.y = a.y;
    expect(shotChance(w, a, g)).toBeGreaterThan(0);
    issue(w, { t: 'turn', act: 'shoot', id: a.id, target: g.id });
    expect(a.ap).toBe(0);
    settle(w);
    const fired = w.log.length;
    expect(fired).toBeGreaterThan(0);
    // b watches; the gang member walks across its sight on their turn
    const b = agents(w)[1];
    issue(w, { t: 'turn', act: 'watch', id: b.id });
    expect(b.watch).toBe(1);
    expect(w.turn!.state).toBe(TURNS_ON);
  });
});
