// SPDX-License-Identifier: Apache-2.0
// Bundles the client into one self-contained HTML file: dist/index.html.
// Usage: [THEME=<name or folder>] node tools/build.mjs [--watch]
import { build, context } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';

// The theme to build with: THEME=<name> loads themes/<name>, THEME=<folder> loads a theme
// kept anywhere else (a private one), and with neither the starter theme is used, as the
// "#theme" import in package.json says.
const themeArg = process.env.THEME;
const themeDir = !themeArg ? null : themeArg.includes('/') || isAbsolute(themeArg) ? resolve(themeArg) : resolve('themes', themeArg);
const themePlugin = {
  name: 'theme',
  setup(b) {
    if (!themeDir) return;
    b.onResolve({ filter: /^#theme\// }, (args) => ({ path: resolve(themeDir, args.path.slice('#theme/'.length)) }));
  },
};

const watch = process.argv.includes('--watch');
const opts = {
  entryPoints: ['src/client/main.ts'],
  bundle: true,
  format: 'iife',
  target: ['es2020', 'safari15'],
  minify: !watch,
  write: false,
  legalComments: 'none',
  logLevel: 'info',
  plugins: [themePlugin],
};

async function emit(result) {
  const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const tpl = await readFile('src/client/index.html', 'utf8');
  const html = tpl.replace('<!--APP-->', () => `<script>\n${js}\n</script>`);
  await mkdir('dist', { recursive: true });
  await writeFile('dist/index.html', html);
  console.log(`dist/index.html ${(html.length / 1024).toFixed(0)} KB`);
}

if (watch) {
  const ctx = await context({
    ...opts,
    plugins: [themePlugin, { name: 'html', setup(b) { b.onEnd((r) => r.errors.length || emit(r)); } }],
  });
  await ctx.watch();
} else {
  await emit(await build(opts));
}
