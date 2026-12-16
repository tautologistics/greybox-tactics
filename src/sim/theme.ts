// SPDX-License-Identifier: Apache-2.0
// The theme this build plays: its id and a hash of every value in it, so a saved run or
// replay names the theme it was made under and refuses to load under another (or under the
// same theme with different numbers) rather than quietly playing out differently.
import { THEME } from '#theme/index.ts';

export interface ThemeStamp {
  id: string;
  version: number;
  /** FNV-1a over the theme's content as JSON, including any Tuning changes made since start. */
  hash: string;
}

/** Hash a string with 32-bit FNV-1a (integer only, the same on every machine). */
function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** The loaded theme's stamp, worked out now (Tuning edits the theme's values in place). */
export function themeStamp(): ThemeStamp {
  return { id: THEME.id, version: THEME.version, hash: fnv1a(sortedJson(THEME.content)) };
}

/** JSON with every object's keys in sorted order. A module's exports come
 *  out in a different order under Node, Vitest and the browser bundle, so
 *  plain JSON.stringify gave the same values a different stamp in each and a
 *  replay copied in the browser was refused by the command-line tool. */
function sortedJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => sortedJson(item ?? null)).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).filter((key) => record[key] !== undefined && typeof record[key] !== 'function').sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${sortedJson(record[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** Throw unless a saved run's stamp matches the theme loaded now. A save with no stamp
 *  (from before themes) is let through. */
export function checkThemeStamp(saved: ThemeStamp | undefined, what: string): void {
  if (!saved) return;
  const now = themeStamp();
  if (saved.id !== now.id) throw new Error(`${what} was made under theme "${saved.id}", but this build plays theme "${now.id}"`);
  if (saved.hash !== now.hash) throw new Error(`${what} was made under different "${saved.id}" values (theme hash ${saved.hash}, now ${now.hash}): apply the same tuning first`);
}
