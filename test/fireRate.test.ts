// SPDX-License-Identifier: Apache-2.0
// Fire rates: each gun fires at its weapon table rate (shots a minute, the
// animation lab's Rate of fire) slowed by FIGHT_PACE.rate, with the part of a
// tick carried from gap to gap so a fast gun keeps its rate; at most one shot
// a tick. Automatics lose hit chance as the muzzle climbs through a run of fire.

import { describe, expect, it } from 'vitest';
import { CLIMB_SETTLE, FIGHT_PACE, WEAPONS } from '#theme/content/combat.ts';
import { shotGap, startShotGap } from '../src/sim/fighting.ts';
import type { Unit } from '../src/sim/unit.ts';

const fresh = (): Unit => ({ cooldown: 0, shotCarry: 0 }) as Unit;

/** Shots a minute this gun fires, counted over 60 s of a held trigger. */
function firedInAMinute(gun: { rate: number }): number {
  const unit = fresh();
  let shots = 0;
  for (let tick = 0; tick < 1200; tick++) {
    // as resolveCombat: count down, or act on the tick after it reached zero
    if (unit.cooldown > 0) unit.cooldown--;
    else {
      shots++;
      startShotGap(unit, gun);
    }
  }
  return shots;
}

describe('fire rates', () => {
  it('every gun fires at its table rate under the fight pace', () => {
    for (const wk of WEAPONS) {
      const want = Math.min(1200, (wk.rate * FIGHT_PACE.rate) / 100);
      expect(Math.abs(firedInAMinute(wk) - want)).toBeLessThanOrEqual(2);
    }
  });

  it('a gap of a tick and a quarter fires 1, 1, 1, 2 ticks apart', () => {
    expect(shotGap({ rate: 1200 })).toBe(Math.round(1250 * (80 / FIGHT_PACE.rate)));
    const unit = fresh();
    const gaps: number[] = [];
    for (let i = 0; i < 8; i++) {
      startShotGap(unit, { rate: (1200 * 80) / FIGHT_PACE.rate });
      gaps.push(unit.cooldown + 1);
    }
    expect(gaps).toEqual([1, 1, 1, 2, 1, 1, 1, 2]);
  });

  it('never fires more than once a tick', () => {
    expect(firedInAMinute({ rate: 5000 })).toBe(1200);
  });

  it('only the automatics climb, and the climb settles', () => {
    expect(WEAPONS.filter((w) => w.climb > 0).map((w) => w.id)).toEqual(['smg', 'mpistol']);
    expect(CLIMB_SETTLE).toBeGreaterThan(0);
  });
});
