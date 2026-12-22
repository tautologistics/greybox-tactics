// SPDX-License-Identifier: Apache-2.0
// Every theme fills the same contract as the starter (Chris, 2026-12-22: two themes on one
// engine, swapped in the game picker): the same modules, each exporting the same names, so
// the engine builds against any of them. The values are each theme's own.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '..', 'themes');
const themes = readdirSync(root).filter((name) => statSync(join(root, name)).isDirectory() && existsSync(join(root, name, 'index.ts')));
const modulesOf = (theme: string): string[] =>
  ['content', 'animation', 'look'].flatMap((folder) => readdirSync(join(root, theme, folder)).filter((file) => file.endsWith('.ts')).map((file) => `${folder}/${file}`)).sort();

describe('theme contract', () => {
  it('there is more than one theme, and the starter is one', () => {
    expect(themes).toContain('starter');
    expect(themes.length).toBeGreaterThan(1);
  });

  for (const theme of themes.filter((name) => name !== 'starter')) {
    it(`${theme} has the starter's modules, each with the same exports`, async () => {
      expect(modulesOf(theme)).toEqual(modulesOf('starter'));
      for (const file of modulesOf('starter')) {
        const want = Object.keys(await import(join(root, 'starter', file))).sort();
        const got = Object.keys(await import(join(root, theme, file))).sort();
        expect(got, `${theme}/${file}`).toEqual(want);
      }
      const index = (await import(join(root, theme, 'index.ts'))) as { THEME: { id: string } };
      expect(index.THEME.id).toBe(theme);
    });
  }
});
