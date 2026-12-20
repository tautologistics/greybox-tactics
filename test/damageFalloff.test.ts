// SPDX-License-Identifier: Apache-2.0
// Damage falls off with distance (Chris, 2026-12-16; built 2026-12-20): a
// round does a gun's full damage out to its effective range, then less evenly
// to farDamage percent of it at its full range.
import { describe, expect, it } from 'vitest';
import { WEAPONS } from '#theme/content/combat.ts';
import { damageAt } from '../src/sim/cover.ts';

describe('damage fall-off', () => {
  it('is full to effective range, falls evenly, and ends at farDamage percent at full range', () => {
    for (const wk of WEAPONS) {
      expect(damageAt(wk, 0)).toBe(wk.damage);
      expect(damageAt(wk, wk.effective)).toBe(wk.damage);
      expect(damageAt(wk, wk.range)).toBe(Math.floor((wk.damage * wk.farDamage) / 100));
      expect(damageAt(wk, wk.range * 2)).toBe(damageAt(wk, wk.range));
      const mid = damageAt(wk, (wk.effective + wk.range) >> 1);
      expect(Math.abs(mid - (wk.damage + damageAt(wk, wk.range)) / 2)).toBeLessThanOrEqual(wk.damage / 100 + 1);
    }
  });
  it('a hit point figure has room for a light gun: SMG and machine pistol damage are tens', () => {
    const smg = WEAPONS.find((w) => w.id === 'smg')!;
    const mp = WEAPONS.find((w) => w.id === 'mpistol')!;
    expect(smg.damage).toBeGreaterThanOrEqual(10);
    expect(mp.damage).toBeGreaterThanOrEqual(10);
  });
});
