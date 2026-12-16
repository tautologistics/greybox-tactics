// SPDX-License-Identifier: Apache-2.0
// The lab's settings as saved in this browser: the lab reads and writes
// them, and the in-game animated figures read them too, so tuning in the lab
// shows up in play.

import { freshTune, type LabTune } from './stations.ts';

// v2: settings grouped per animation; the older flat save is not read
export const STORE_KEY = 'greybox.animLab.v2';

/** The saved settings over the defaults; defaults where nothing is saved. */
export function loadTune(): LabTune {
  const tune = freshTune();
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null') as Record<string, unknown> | null;
    // copy only known keys, group by group, so an older or partial save can't break the lab
    if (saved) {
      mergeKnown(tune as unknown as Record<string, unknown>, saved);
      followMovedDefaults(tune, saved);
    }
  } catch {
    // a bad or missing save (or no storage) just means defaults
  }
  return tune;
}

/** Defaults that changed after people had saved: a saved value still equal
 *  to the old default was never set by hand (the lab saves every value), so it
 *  takes the new default; a value the player did set stays. */
const MOVED_DEFAULTS: { group: 'walk' | 'run' | 'stairs'; key: 'stride' | 'crouch'; was: number }[] = [
  // 2026-12-16, Chris: the run looked short-stepping and cramped (1.15 m
  // steps, hips 0.15 m down at 4.2 m/s); runners at that pace take about
  // 1.4 m steps with the hips 5 to 8 cm down
  { group: 'run', key: 'stride', was: 1.15 },
  { group: 'run', key: 'crouch', was: 0.15 },
];

function followMovedDefaults(tune: LabTune, saved: Record<string, unknown>): void {
  const fresh = freshTune();
  for (const { group, key, was } of MOVED_DEFAULTS) {
    const savedGroup = saved[group] as Record<string, unknown> | undefined;
    if (savedGroup && savedGroup[key] === was) tune[group][key] = fresh[group][key];
  }
}

/** Save the lab's settings in this browser; storage can be unavailable (private mode), and then nothing is kept. */
export function saveTune(tune: LabTune): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(tune));
  } catch {
    // the lab and the game still work, just without keeping the change
  }
}

/** Copy into `into` the values of `from` whose keys and types match, group by group. */
function mergeKnown(into: Record<string, unknown>, from: Record<string, unknown>): void {
  for (const key of Object.keys(into)) {
    const have = into[key];
    const got = from[key];
    if (typeof have === 'object' && have && typeof got === 'object' && got) mergeKnown(have as Record<string, unknown>, got as Record<string, unknown>);
    else if (typeof have === typeof got) into[key] = got;
  }
}
