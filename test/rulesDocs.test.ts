// SPDX-License-Identifier: Apache-2.0
// Keeps the rules reference (themes/starter/rules) from drifting from the code: the
// generated tunable index must match the Tuning panel, and every tunable must
// be described in one of the chapters.
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { TUNABLES } from '../src/client/tuning.ts';
import { TUNABLES_DOC, tunablesMarkdown } from '../tools/rules-index.ts';

const DIR = 'themes/starter/rules';

/** The ways a chapter may name a tunable: exactly, or as a per-item pattern
 *  (`weapon.<id>.range`, `stance.<id>.leash`, `HEAT_SQUAD.N`). */
function namings(id: string): string[] {
  return [id, id.replace(/^(weapon|stance)\.[^.]+\./, '$1.<id>.'), id.replace(/\.\d+$/, '.N'), id.replace(/^weapon\.[^.]+\.[^.]+$/, 'weapon.<id>.<field>')].map((name) => '`' + name + '`');
}

describe('rules reference', () => {
  it('the tunable index is up to date (node tools/rules-index.ts)', () => {
    expect(readFileSync(TUNABLES_DOC, 'utf8')).toBe(tunablesMarkdown());
  });

  it('every tunable is described in a chapter', () => {
    const chapters = readdirSync(DIR)
      .filter((file) => /^0[1-7]-.*\.md$/.test(file))
      .map((file) => readFileSync(`${DIR}/${file}`, 'utf8'))
      .join('\n');
    const missing = TUNABLES.filter((tunable) => !namings(tunable.id).some((name) => chapters.includes(name))).map((tunable) => tunable.id);
    expect(missing).toEqual([]);
  });
});
