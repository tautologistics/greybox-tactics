// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { AGENT, HOSTILE, createWorld, issue, step } from '../src/sim/index.ts';
import { addUnit } from '../src/sim/spawning.ts';

function setup(stance: number, attack: boolean) {
  const w = createWorld({ seed: 2, size: 128, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false });
  const agents = w.units.filter((u) => u.kind === AGENT);
  const a = agents[0];
  for (const o of agents.slice(1)) o.hp = 0;
  a.stance = stance;
  const near = addUnit(w, HOSTILE, a.x + 2000, a.y);
  const far = addUnit(w, HOSTILE, a.x + 16000, a.y);
  near.alert = 1;
  far.alert = 1;
  if (attack) issue(w, { t: 'attack', ids: [a.id], target: far.id });
  return { w, a, near, far };
}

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
