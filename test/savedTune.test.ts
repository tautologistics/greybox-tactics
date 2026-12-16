// SPDX-License-Identifier: Apache-2.0
// The lab's saved settings: a save still holding a default that has since
// moved follows the new default, and a hand-set value stays.

import { afterEach, describe, expect, it } from 'vitest';
import { loadTune, STORE_KEY } from '../src/client/animLab/savedTune.ts';
import { freshTune } from '../src/client/animLab/stations.ts';

const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Pick<Storage, 'getItem' | 'setItem'> }).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
};

describe('saved lab settings', () => {
  afterEach(() => store.clear());

  it("moves a save that still holds the run's old stride and knee bend to the new ones", () => {
    const old = freshTune();
    old.run.stride = 1.15;
    old.run.crouch = 0.15;
    old.walk.stride = 0.8; // set by hand
    store.set(STORE_KEY, JSON.stringify(old));
    const tune = loadTune();
    expect(tune.run.stride).toBe(1.4);
    expect(tune.run.crouch).toBe(0.07);
    expect(tune.walk.stride).toBe(0.8);
  });

  it('keeps a run stride the player set by hand', () => {
    const mine = freshTune();
    mine.run.stride = 1.25;
    store.set(STORE_KEY, JSON.stringify(mine));
    expect(loadTune().run.stride).toBe(1.25);
  });
});
