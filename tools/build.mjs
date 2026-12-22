// SPDX-License-Identifier: Apache-2.0
// Bundles the client into one self-contained HTML file: dist/index.html.
// Usage: [THEME=<name or folder>[,<name or folder>...]] node tools/build.mjs [--watch]
//
// A build of one theme is the client bundled with that theme behind its "#theme" import.
// The page holds a build for every theme named (with no THEME, every theme in themes/), each
// kept as inert text, and a short loader that runs the one picked last time (localStorage
// "graybox-tactics.theme"; the first theme, the starter, by default). The view picker's Game
// list (src/client/viewPicker.ts) switches between them by keeping the choice and reloading
// (Chris, 2026-12-22: two themes on one engine "that can be loaded and swapped"). Each build
// is the same engine code with another theme's values; nothing is shared at run time.
// --watch rebuilds the first theme only.
import { build, context } from 'esbuild';
import { readdirSync, existsSync } from 'node:fs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const dirOf = (arg) => (arg.includes('/') || isAbsolute(arg) ? resolve(arg) : resolve('themes', arg));
const allThemes = readdirSync('themes', { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(resolve('themes', entry.name, 'index.ts')))
  .map((entry) => entry.name)
  // the starter first: it is the default
  .sort((a, b) => (a === 'starter' ? -1 : b === 'starter' ? 1 : a.localeCompare(b)));
const themeDirs = (process.env.THEME ? process.env.THEME.split(',') : allThemes).map(dirOf);

const themePlugin = (dir) => ({
  name: 'theme',
  setup(b) {
    b.onResolve({ filter: /^#theme\// }, (args) => ({ path: resolve(dir, args.path.slice('#theme/'.length)) }));
  },
});

const watch = process.argv.includes('--watch');
const optsFor = (dir) => ({
  entryPoints: ['src/client/main.ts'],
  bundle: true,
  format: 'iife',
  target: ['es2020', 'safari15'],
  minify: !watch,
  write: false,
  legalComments: 'none',
  logLevel: 'info',
  plugins: [themePlugin(dir)],
});

/** A theme's id and its name in the game picker. */
async function about(dir) {
  const index = await import(pathToFileURL(resolve(dir, 'index.ts')).href);
  const game = await import(pathToFileURL(resolve(dir, 'content/game.ts')).href);
  return { id: index.THEME.id, label: game.GAME.label };
}

const LOADER = `(function () {
  var all = Array.prototype.slice.call(document.querySelectorAll('script[data-theme]'));
  var want = null;
  try { want = localStorage.getItem('graybox-tactics.theme'); } catch (e) {}
  var pick = all.filter(function (s) { return s.getAttribute('data-theme') === want; })[0] || all[0];
  window.GRAYBOX_THEMES = all.map(function (s) { return { id: s.getAttribute('data-theme'), label: s.getAttribute('data-label') }; });
  window.GRAYBOX_THEME = pick.getAttribute('data-theme');
  var run = document.createElement('script');
  run.textContent = pick.textContent;
  document.body.appendChild(run);
})();`;

const attr = (text) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

async function emit(builds) {
  const parts = builds.map(({ js, id, label }) => `<script type="text/plain" data-theme="${attr(id)}" data-label="${attr(label)}">\n${js.replace(/<\/script/gi, '<\\/script')}\n</script>`);
  const tpl = await readFile('src/client/index.html', 'utf8');
  const html = tpl.replace('<!--APP-->', () => `${parts.join('\n')}\n<script>\n${LOADER}\n</script>`);
  await mkdir('dist', { recursive: true });
  await writeFile('dist/index.html', html);
  console.log(`dist/index.html ${(html.length / 1024).toFixed(0)} KB (${builds.map((b) => b.id).join(', ')})`);
}

if (watch) {
  const dir = themeDirs[0];
  const meta = await about(dir);
  const ctx = await context({
    ...optsFor(dir),
    plugins: [themePlugin(dir), { name: 'html', setup(b) { b.onEnd((r) => r.errors.length || emit([{ ...meta, js: r.outputFiles[0].text }])); } }],
  });
  await ctx.watch();
} else {
  const builds = [];
  for (const dir of themeDirs) {
    const result = await build(optsFor(dir));
    builds.push({ ...(await about(dir)), js: result.outputFiles[0].text });
  }
  await emit(builds);
}
