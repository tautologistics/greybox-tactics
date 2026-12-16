// SPDX-License-Identifier: Apache-2.0
// The tuning panel's list: values show, change, reset and apply correctly.
import { describe, expect, it } from 'vitest';
import { AWARE, POLICE_RESPONSE } from '#theme/content/combat.ts';
import { ACTORS, TUNABLES, applyChanges, changes, defaultValue, rawValue, resetOne, setShown, displayValue } from '../src/client/tuning.ts';

describe('tuning list', () => {
  it('points every entry at a whole-number field, with unique ids and known actors', () => {
    const ids = new Set<string>();
    for (const t of TUNABLES) {
      expect(ids.has(t.id), t.id).toBe(false);
      ids.add(t.id);
      expect(ACTORS).toContain(t.actor);
      expect(Number.isInteger(rawValue(t)), t.id).toBe(true);
      expect(t.label.length).toBeGreaterThan(0);
      expect(t.help.length).toBeGreaterThan(0);
    }
    for (const a of ACTORS) expect(TUNABLES.some((t) => t.actor === a)).toBe(true);
  });

  it('shows everyday units and writes back the sim value live', () => {
    const hold = TUNABLES.find((t) => t.id === 'AWARE.hold')!;
    expect(displayValue(hold, AWARE.hold)).toBe(2); // 40 ticks
    setShown(hold, 3.5);
    expect(AWARE.hold).toBe(70);
    const delay = TUNABLES.find((t) => t.id === 'POLICE.delay')!;
    setShown(delay, -4);
    expect(POLICE_RESPONSE.delay).toBe(0); // never below zero
    expect(Object.keys(changes()).sort()).toEqual(['AWARE.hold', 'POLICE.delay']);
    resetOne(hold);
    resetOne(delay);
    expect(changes()).toEqual({});
  });

  it('applies saved values and puts everything else back to default', () => {
    const know = TUNABLES.find((t) => t.id === 'AWARE.know')!;
    const spot = TUNABLES.find((t) => t.id === 'gang.spot')!;
    setShown(spot, 30);
    expect(applyChanges({ 'AWARE.know': 700, 'no.such': 5, 'POLICE.max': 'lots' })).toBe(1);
    expect(rawValue(know)).toBe(700);
    expect(rawValue(spot)).toBe(defaultValue(spot));
    applyChanges({});
    expect(changes()).toEqual({});
  });
});
