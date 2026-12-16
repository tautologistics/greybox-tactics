// SPDX-License-Identifier: Apache-2.0
// The line between the engine and the themes: engine code reaches theme data only through
// the "#theme" import (so the build can swap the theme), and a theme's files reach nothing
// outside its own folder. Saves and replays carry the theme's stamp and refuse another.
// Every source file names its licence on its first line: the engine Apache-2.0, the themes
// PolyForm Noncommercial 1.0.0 (README.md, Licensing).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createWorld, makeReplay, restore, runReplay, snapshot, themeStamp } from '../src/sim/index.ts';
import { WEAPONS } from '#theme/content/combat.ts';

const root = resolve(__dirname, '..');

function filesUnder(dir: string, pattern = /\.(ts|mjs)$/): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path, pattern) : pattern.test(name) ? [path] : [];
  });
}

function importsOf(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  return [...text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((match) => match[1]);
}

describe('theme boundary', () => {
  it('engine code reaches theme data only through #theme', () => {
    for (const file of filesUnder(join(root, 'src'))) {
      for (const spec of importsOf(file)) {
        const target = spec.startsWith('.') ? relative(root, resolve(file, '..', spec)) : spec;
        expect(target.startsWith('themes'), `${relative(root, file)} imports ${spec}`).toBe(false);
      }
    }
  });

  it("a theme's files import nothing outside the theme's own folder", () => {
    const themes = join(root, 'themes');
    for (const theme of readdirSync(themes).filter((name) => statSync(join(themes, name)).isDirectory())) {
      const folder = join(themes, theme);
      for (const file of filesUnder(folder)) {
        for (const spec of importsOf(file)) {
          const inside = spec.startsWith('.') && !relative(folder, resolve(file, '..', spec)).startsWith('..');
          expect(inside, `${relative(root, file)} imports ${spec}`).toBe(true);
        }
      }
    }
  });

  it('every source file names its licence on its first line', () => {
    const sources = /\.(ts|mjs|js)$/;
    const expected: [string, string][] = [
      ['src', 'Apache-2.0'],
      ['tools', 'Apache-2.0'],
      ['test', 'Apache-2.0'],
      ['themes', 'PolyForm-Noncommercial-1.0.0'],
    ];
    let checked = 0;
    for (const [dir, licence] of expected) {
      for (const file of filesUnder(join(root, dir), sources)) {
        const first = readFileSync(file, 'utf8').split('\n', 1)[0];
        expect(first, relative(root, file)).toBe(`// SPDX-License-Identifier: ${licence}`);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('saves and replays carry the theme stamp and refuse different theme values', () => {
    const world = createWorld({ seed: 2, civilians: 0, incidents: false });
    const saved = snapshot(world);
    const replay = makeReplay(world);
    expect(saved.theme?.id).toBe('starter');
    expect(replay.theme).toEqual(themeStamp());
    expect(() => restore(saved)).not.toThrow();
    const before = WEAPONS[0].damage;
    WEAPONS[0].damage = before + 1;
    try {
      expect(() => restore(saved)).toThrow(/different "starter" values/);
      expect(() => runReplay(replay)).toThrow(/different "starter" values/);
    } finally {
      WEAPONS[0].damage = before;
    }
    expect(() => restore({ ...saved, theme: { ...saved.theme!, id: 'other' } })).toThrow(/theme "other"/);
  });
});
