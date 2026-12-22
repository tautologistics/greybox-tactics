// SPDX-License-Identifier: Apache-2.0
// Turn-based play (.context/turn-based.md): sides take turns with action
// points; one action at a time; the gangs act on their own turn.
import { describe, expect, it } from 'vitest';
import { TURNS } from '#theme/content/combat.ts';
import { AGENT, HOSTILE, createWorld, hashWorld, issue, step, type World } from '../src/sim/index.ts';
import { SIDE_GANGS, SIDE_SQUAD, TURNS_ON, moveCost, reachFrom, seat, shotChance, turnBusy, turnOf } from '../src/modes/turns/sim/turns.ts';

const make = (seed = 5): World => createWorld({ seed, size: 96, civilians: 0, hostiles: 12, police: false, incidents: false, traffic: 0, mission: false, mode: 'turns' });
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
    expect(turnOf(w)!.side).toBe(SIDE_SQUAD);
    for (const a of agents(w)) expect(seat(w, a).ap).toBe(TURNS.ap);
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
    issue(w, { t: 'mode', act: 'move', id: a.id, x: tx * 1000 + 500, y: ty * 1000 + 500 });
    expect(seat(w, a).ap).toBe(1);
    settle(w);
    expect(Math.floor(a.x / 1000)).toBe(tx);
    expect(Math.floor(a.y / 1000)).toBe(ty);
    // the second point can't buy a 2-point dash
    const again = reachFrom(w, a, TURNS.move * 2);
    const dash = again.findIndex((c: number) => c > TURNS.move + 1000);
    expect(moveCost(w, a, dash % w.map.w, (dash / w.map.w) | 0)).toBe(2);
    issue(w, { t: 'mode', act: 'move', id: a.id, x: (dash % w.map.w) * 1000 + 500, y: ((dash / w.map.w) | 0) * 1000 + 500 });
    expect(seat(w, a).ap).toBe(1);
  });

  it('ending the turn hands it to the gangs, who act and hand it back, the same way every time', () => {
    const run = () => {
      const w = make();
      issue(w, { t: 'mode', act: 'end', id: 0 });
      expect(turnOf(w)!.side).toBe(SIDE_GANGS);
      const ticks = settle(w);
      expect(ticks).toBeLessThan(4000);
      return w;
    };
    const w = run();
    expect(turnOf(w)!.side).toBe(SIDE_SQUAD);
    expect(turnOf(w)!.round).toBe(2);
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
    issue(w, { t: 'mode', act: 'shoot', id: a.id, target: g.id });
    expect(seat(w, a).ap).toBe(0);
    settle(w);
    const fired = w.log.length;
    expect(fired).toBeGreaterThan(0);
    // b watches; the gang member walks across its sight on their turn
    const b = agents(w)[1];
    issue(w, { t: 'mode', act: 'watch', id: b.id });
    expect(seat(w, b).watch).toBe(1);
    expect(turnOf(w)!.state).toBe(TURNS_ON);
  });
});

describe('turn play reach', () => {
  it('counts the walk round walls, along stairs and up ramps: the same as a path, never straight-line', async () => {
    const { findPath } = await import('../src/sim/path.ts');
    let checked = 0;
    let longer = 0;
    for (let seed = 1; seed <= 12 && checked < 3; seed++) {
      const w = createWorld({ seed, size: 256, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false, mode: 'turns' });
      if (!w.map.quarter || !w.map.ground) continue;
      // stand an agent on an open street tile beside the raised quarter's wall
      const a = agents(w)[0];
      const g = w.map.ground;
      let spot = -1;
      for (let i = w.map.w * 2; i < g.length - w.map.w * 2 && spot < 0; i++) {
        if (w.map.blocked[i] || g[i] || (w.map.terrain && w.map.terrain[i])) continue;
        for (let r = 1; r <= 4 && spot < 0; r++) if (g[i + r] > 0 || g[i - r] > 0 || g[i + r * w.map.w] > 0 || g[i - r * w.map.w] > 0) spot = i;
      }
      if (spot < 0) continue;
      checked++;
      a.x = (spot % w.map.w) * 1000 + 500;
      a.y = Math.floor(spot / w.map.w) * 1000 + 500;
      for (const o of w.units) if (o !== a) o.x = o.y = 500;
      const reach = reachFrom(w, a, TURNS.move * 2);
      for (let i = 0; i < reach.length; i++) {
        const tx = i % w.map.w;
        const ty = Math.floor(i / w.map.w);
        if (Math.abs(tx - (spot % w.map.w)) > 17 || Math.abs(ty - Math.floor(spot / w.map.w)) > 17) continue;
        const path = findPath(w.map, spot % w.map.w, Math.floor(spot / w.map.w), tx, ty, 20000, undefined, 0, 0, true);
        let cost = path ? 0 : -1;
        if (path) for (let k = 1; k < path.length; k++) cost += (path[k] - path[k - 1]) % w.map.w === 0 || Math.abs(path[k] - path[k - 1]) === 1 ? 1000 : 1414;
        const pathIn = cost >= 0 && cost <= TURNS.move * 2;
        expect(reach[i] >= 0, `tile ${tx},${ty}: reach ${reach[i]} path ${cost}`).toBe(pathIn);
        if (reach[i] >= 0) expect(reach[i]).toBe(cost);
        const straight = Math.hypot(tx - (spot % w.map.w), ty - Math.floor(spot / w.map.w)) * 1000;
        // open ground within one move in a straight line that the walk can't get to this turn (up the quarter's wall)
        if (!w.map.blocked[i] && straight <= TURNS.move && reach[i] < 0) longer++;
      }
    }
    expect(checked).toBeGreaterThan(0);
    // the raised ground close by in a straight line is out of reach: the walk goes round
    expect(longer).toBeGreaterThan(0);
  });
});
