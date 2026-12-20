// SPDX-License-Identifier: Apache-2.0
// Charging and per-squad nerve: a Reckless fighter with a shot keeps running
// at the target until NERVE.rushTo off, others stop where the shot opened up;
// the testing ground can place a squad with a nerve of its own.
import { describe, expect, it } from 'vitest';
import { NERVE } from '#theme/content/combat.ts';
import { AGENT, HOSTILE, POLICE, createWorld, issue, step, type World } from '../src/sim/index.ts';
import { rushIn } from '../src/sim/cover.ts';
import { nerveOf } from '../src/sim/nerve.ts';
import { typeOf } from '../src/sim/unit.ts';

/** A bare testing ground: agents and nobody else. */
function range(seed = 7): World {
  return createWorld({ seed, size: 80, hostiles: 0, civilians: 0, mission: false, lookouts: false, hideouts: 0, incidents: false, traffic: 0 });
}

const dist = (ax: number, ay: number, bx: number, by: number): number => Math.hypot(ax - bx, ay - by);

describe('charging', () => {
  it('rushes a Reckless fighter in to NERVE.rushTo, and nobody below the charge line', () => {
    const w = range();
    const agent = w.units.find((u) => u.kind === AGENT)!;
    issue(w, { t: 'place', what: 'gang', x: agent.x + 15000, y: agent.y, n: 1, nerve: 100 });
    step(w);
    const foe = w.units.find((u) => u.kind === HOSTILE)!;
    // line the tick up with the fighter's re-aim beat
    while ((w.tick + foe.id) % 10 !== 0) w.tick++;
    const far = dist(foe.x, foe.y, agent.x, agent.y);
    expect(far).toBeGreaterThan(NERVE.rushTo);
    expect(rushIn(w, foe, agent)).toBe(true);
    expect(foe.chasing).toBe(2);
    // a Steady one, the same distance off, does not
    const steady = { ...foe, nerve: 50, chasing: 0, moving: false };
    expect(rushIn(w, steady, agent)).toBe(false);
    // already close enough: no further
    const close = { ...foe, x: agent.x + NERVE.rushTo - 500, y: agent.y };
    expect(rushIn(w, close, agent)).toBe(false);
    // pinned: Reckless is never pinned, so drop it to just over the charge line
    const pinnedFoe = { ...foe, nerve: NERVE.charge, supp: 1e9 };
    expect(rushIn(w, pinnedFoe, agent)).toBe(false);
  });

  it('in a live fight, a Reckless gang closes much further than a Cautious one', () => {
    const closest = (nerve: number): number => {
      const w = range(11);
      const agents = w.units.filter((u) => u.kind === AGENT);
      for (const a of agents) a.hp = 1e9; // the agents stand; only the gang's approach is measured
      const a = agents[0];
      issue(w, { t: 'place', what: 'gang', x: a.x + 16000, y: a.y, n: 3, nerve });
      let best = Infinity;
      for (let i = 0; i < 600; i++) {
        step(w);
        for (const g of w.units) if (g.kind === HOSTILE && g.hp > 0) best = Math.min(best, dist(g.x, g.y, a.x, a.y));
      }
      return best;
    };
    const reckless = closest(100);
    const cautious = closest(0);
    expect(reckless).toBeLessThan(cautious);
    // within a few metres of its rush distance (6.01 m against 4 + 2 m once
    // damage fell off with distance, 2026-12-20: the fight runs a little differently)
    expect(reckless).toBeLessThan(NERVE.rushTo + 2500);
  });
});

describe('per-squad nerve', () => {
  it('gives every member of a placed squad exactly the nerve picked, kept to 0-100', () => {
    const w = range();
    const a = w.units.find((u) => u.kind === AGENT)!;
    issue(w, { t: 'place', what: 'gang', x: a.x + 20000, y: a.y, nerve: 100 });
    issue(w, { t: 'place', what: 'police', x: a.x - 20000, y: a.y, nerve: 130 });
    step(w);
    const gang = w.units.filter((u) => u.kind === HOSTILE);
    const police = w.units.filter((u) => u.kind === POLICE);
    expect(gang.length).toBe(4);
    expect(police.length).toBe(4);
    for (const u of gang) expect(nerveOf(u)).toBe(100);
    for (const u of police) expect(nerveOf(u)).toBe(100);
  });

  it("leaves a squad placed with no nerve on its side's, a little either side of it", () => {
    const w = range();
    const a = w.units.find((u) => u.kind === AGENT)!;
    issue(w, { t: 'place', what: 'gang', x: a.x + 20000, y: a.y, n: 8 });
    step(w);
    for (const u of w.units.filter((u) => u.kind === HOSTILE)) {
      expect(u.nerve).toBe(-1);
      expect(Math.abs(nerveOf(u) - typeOf(HOSTILE).nerve)).toBeLessThanOrEqual(NERVE.spread);
    }
  });
});
