// Bundles the client into one self-contained HTML file: dist/index.html.
// Usage: node tools/build.mjs [--watch]
import { build, context } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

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
    plugins: [{ name: 'html', setup(b) { b.onEnd((r) => r.errors.length || emit(r)); } }],
  });
  await ctx.watch();
} else {
  await emit(await build(opts));
}
