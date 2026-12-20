// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { AGENT, HOSTILE, createWorld, issue, step } from '../src/sim/index.ts';
import { addUnit } from '../src/sim/spawning.ts';
import { nearThreat } from '../src/sim/fighting.ts';
import { THREAT } from '../themes/starter/content/combat.ts';

function setup(stance: number, attack: boolean, nearAt = 2000) {
  const w = createWorld({ seed: 2, size: 128, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false });
  const agents = w.units.filter((u) => u.kind === AGENT);
  const a = agents[0];
  for (const o of agents.slice(1)) o.hp = 0;
  a.stance = stance;
  const near = addUnit(w, HOSTILE, a.x + nearAt, a.y);
  const far = addUnit(w, HOSTILE, a.x + 16000, a.y);
  near.alert = 1;
  far.alert = 1;
  if (attack) issue(w, { t: 'attack', ids: [a.id], target: far.id });
  return { w, a, near, far };
}

describe('nearness in the target score', () => {
  it('raises threat steadily inside THREAT.near and not beyond', () => {
    expect(nearThreat(3000, THREAT.near)).toBe(3000);
    expect(nearThreat(3000, THREAT.near + 5000)).toBe(3000);
    expect(nearThreat(3000, 0)).toBe(3000 * (1 + THREAT.nearMul));
    let last = Infinity;
    for (let d = 0; d <= THREAT.near; d += 500) {
      const t = nearThreat(3000, d);
      expect(t).toBeLessThanOrEqual(last);
      last = t;
    }
  });

  it('an enemy beyond THREAT.near never takes over from an attack order', () => {
    const { w, a, near, far } = setup(1, true, THREAT.near + 2000);
    // Both held where they are, so only nearness differs: the near one beyond
    // THREAT.near and unarmed (being shot at weighs in too, THREAT.onMe), the far one in
    // the open rather than off to cover. Left to move, how fast each got out of the way
    // decided it (it began failing when units backing off with their guns up began to
    // backpedal, 2026-12-20).
    const [nx, ny, fx, fy] = [near.x, near.y, far.x, far.y];
    near.weapon = -1;
    let stolen = false;
    for (let i = 0; i < 60; i++) {
      Object.assign(near, { x: nx, y: ny, path: [], moving: false });
      Object.assign(far, { x: fx, y: fy, path: [], moving: false });
      step(w);
      if (a.target === near.id && far.hp > 0) stolen = true;
    }
    expect(stolen).toBe(false);
  });
});

describe('a close enemy with a shot comes first', () => {
  for (const stance of [1, 2]) {
    for (const attack of [false, true]) {
      it(`stance ${stance}${attack ? ', told to attack the far one' : ''}`, () => {
        const { w, a, near } = setup(stance, attack);
        let firstNear = -1;
        let closest = Infinity;
        for (let i = 0; i < 120; i++) {
          step(w);
          if (firstNear < 0 && a.target === near.id) firstNear = i;
          if (near.hp > 0) closest = Math.min(closest, Math.hypot(near.x - a.x, near.y - a.y));
        }
        // picked within a second, never walked into it, and stood to fight
        expect(firstNear).toBeGreaterThanOrEqual(0);
        expect(firstNear).toBeLessThan(20);
        expect(closest).toBeGreaterThan(1000);
        if (near.hp > 0) expect(a.moving).toBe(false);
      });
    }
  }

  it('Covert still holds its fire', () => {
    const { w, a } = setup(0, false);
    for (let i = 0; i < 40; i++) step(w);
    expect(a.target).toBe(0);
  });
});
