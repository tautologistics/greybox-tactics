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
    if (saved) mergeKnown(tune as unknown as Record<string, unknown>, saved);
  } catch {
    // a bad or missing save (or no storage) just means defaults
  }
  return tune;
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
