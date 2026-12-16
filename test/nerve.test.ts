// SPDX-License-Identifier: Apache-2.0
// Nerve: how much risk a fighter takes. These pin down what it changes: how
// much suppression pins a fighter (and so keeps it in cover), how readily it
// looks out from cover for a shot, and that it is only hittable while out.
import { describe, expect, it } from 'vitest';
import { NERVE, SUPPRESS } from '#theme/content/combat.ts';
import { createWorld, type GameMap, issue, step } from '../src/sim/index.ts';
import { lookOut, resolveCombat } from '../src/sim/fighting.ts';
import { fireClear } from '../src/sim/lineOfFire.ts';
import { charges, holdsBack, lookFor, nerveOf, peekEvery, pinned, pinsAt } from '../src/sim/nerve.ts';
import { AGENT, HOSTILE, typeOf, type Unit } from '../src/sim/unit.ts';

function openMap(w: number, h: number): GameMap {
  return { w, h, seed: 0, blocked: new Uint8Array(w * h), height: new Uint8Array(w * h), low: new Uint8Array(w * h), spawnX: 1, spawnY: 1 };
}

const mm = (tiles: number): number => Math.round(tiles * 1000);

/** An agent behind a one-tile pillar with a gang member on the far side. */
function pillar() {
  const w = createWorld({ seed: 1, agents: 1, civilians: 0, incidents: false, size: 64 });
  w.map = openMap(30, 30);
  w.vehicles = [];
  const i = 10 * 30 + 15;
  w.map.blocked[i] = 1;
  w.map.height[i] = 40;
  const agent = w.units[0];
  Object.assign(agent, { x: mm(15.5), y: mm(11.5), layer: 0, ride: 0, focus: 0, outUntil: 0, moving: false, reloading: 0, cooldown: 0 });
  const foe: Unit = { ...agent, id: 999, kind: HOSTILE, x: mm(15.5), y: mm(3.5), target: 0, outUntil: 0, alert: 1, nerve: -1, frags: 0, smokes: 0 };
  w.units.push(foe);
  return { w, agent, foe };
}

describe('nerve', () => {
  it('sets how much suppression pins a fighter: half at Cautious, Steady at the base, never at Reckless', () => {
    const { agent } = pillar();
    agent.nerve = 0;
    expect(pinsAt(agent)).toBe(SUPPRESS.pin / 2);
    agent.nerve = 50;
    expect(pinsAt(agent)).toBe(SUPPRESS.pin);
    agent.nerve = 100;
    expect(pinsAt(agent)).toBeGreaterThan(SUPPRESS.max);
    agent.supp = SUPPRESS.max;
    expect(pinned(agent)).toBe(false);
    agent.nerve = 50;
    expect(pinned(agent)).toBe(true);
  });

  it('sets how often and how long a fighter looks out, and whether it holds back or charges', () => {
    const { agent } = pillar();
    agent.nerve = 0;
    expect(peekEvery(agent)).toBe(NERVE.peekSlow);
    expect(lookFor(agent)).toBe(NERVE.lookShort);
    expect(holdsBack(agent)).toBe(true);
    expect(charges(agent)).toBe(false);
    agent.nerve = 100;
    expect(peekEvery(agent)).toBe(NERVE.peekFast);
    expect(lookFor(agent)).toBe(NERVE.lookLong);
    expect(holdsBack(agent)).toBe(false);
    expect(charges(agent)).toBe(true);
  });

  it("gives gang members and officers their side's nerve, each a little either side of it", () => {
    const { foe } = pillar();
    const seen = new Set<number>();
    for (let id = 1; id <= 40; id++) {
      const nerve = nerveOf({ ...foe, id });
      expect(Math.abs(nerve - typeOf(HOSTILE).nerve)).toBeLessThanOrEqual(NERVE.spread);
      seen.add(nerve);
    }
    expect(seen.size).toBeGreaterThan(5);
  });

  it('is set per agent by the nerve order, kept to 0-100', () => {
    const { w, agent } = pillar();
    issue(w, { t: 'nerve', ids: [agent.id], nerve: 130 });
    expect(agent.nerve).toBe(100);
    issue(w, { t: 'nerve', ids: [agent.id], nerve: 20.7 });
    expect(agent.nerve).toBe(20);
    expect(agent.kind).toBe(AGENT);
  });

  it('behind a pillar, a fighter looks out for a shot, can be hit only while out, and ducks back to reload', () => {
    const { w, agent, foe } = pillar();
    agent.nerve = 100;
    agent.focus = foe.id;
    expect(fireClear(w, foe, agent)).toBe(false);
    for (let t = 0; t < peekEvery(agent) && agent.outUntil <= w.tick; t++) {
      w.tick++;
      lookOut(w, agent);
    }
    expect(agent.outUntil).toBeGreaterThan(w.tick);
    expect(Math.abs(agent.outX) + Math.abs(agent.outY)).toBeGreaterThan(600);
    expect(fireClear(w, foe, agent)).toBe(true);
    // reloading takes it back into cover
    agent.reloading = 1;
    agent.cooldown = 30;
    resolveCombat(w);
    expect(agent.outUntil).toBe(0);
    expect(fireClear(w, foe, agent)).toBe(false);
  });

  it('pinned down, a fighter does not look out at all', () => {
    const { w, agent, foe } = pillar();
    agent.nerve = 50;
    agent.focus = foe.id;
    agent.supp = SUPPRESS.max;
    for (let t = 0; t < NERVE.peekSlow; t++) {
      w.tick++;
      lookOut(w, agent);
    }
    expect(agent.outUntil).toBe(0);
  });

  it('in a whole fight across a pillar, held where they stand, is hit only while out', () => {
    const { w, agent, foe } = pillar();
    agent.nerve = 50;
    agent.focus = foe.id;
    let hitWhileIn = 0;
    let hits = 0;
    for (let t = 0; t < 400; t++) {
      // held in place: free to move, the gang member walks round the pillar,
      // and a hit can knock the agent out from behind it
      Object.assign(agent, { x: mm(15.5), y: mm(11.5), hp: Math.max(agent.hp, 50) });
      Object.assign(foe, { x: mm(15.5), y: mm(3.5) });
      const before = agent.hp;
      const wasOut = agent.outUntil > w.tick;
      step(w);
      if (agent.hp < before) hits++;
      if (agent.hp < before && !wasOut && agent.outUntil <= w.tick) hitWhileIn++;
    }
    expect(hits).toBeGreaterThan(0);
    expect(hitWhileIn).toBe(0);
  });
});
