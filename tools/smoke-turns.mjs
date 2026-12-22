// SPDX-License-Identifier: Apache-2.0
// Headless smoke test of the turn-based theme (themes/turns): the client built with that
// theme, stubbed WebGL and 2D canvas, as tools/smoke.mjs does for the starter. Checks that
// a turn city starts on the squad's turn with full points, that nothing ticks with no action
// under way, that a tap on a reachable tile walks the acting agent there, and that End turn
// hands the turn to the gangs and back.
// Usage: node tools/smoke-turns.mjs
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';

const themeDir = resolve('themes/turns');
const res = await build({
  entryPoints: ['src/client/main.ts'], bundle: true, format: 'iife', write: false,
  plugins: [
    { name: 'theme', setup(b) { b.onResolve({ filter: /^#theme\// }, (a) => ({ path: resolve(themeDir, a.path.slice('#theme/'.length)) })); } },
    { name: 'shim', setup(b) { const shim = new URL('./three-shim.js', import.meta.url).pathname; b.onResolve({ filter: /^three$/ }, (a) => (a.importer === shim ? undefined : { path: shim })); } },
  ],
});
const html = readFileSync('src/client/index.html', 'utf8').replace('<!--APP-->', '');
const errors = [];
const vc = new VirtualConsole();
vc.on('error', (e) => errors.push('console.error: ' + e));
vc.on('jsdomError', (e) => errors.push('jsdomError: ' + (e.stack || e.message)));
const dom = new JSDOM(html, {
  url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
  beforeParse(w) {
    const fake = new Proxy({}, { get(_, k) {
      if (k === 'createImageData') return (a, b) => ({ data: new Uint8ClampedArray(a * b * 4), width: a, height: b });
      if (k === 'canvas') return null;
      return typeof k === 'string' ? () => {} : undefined;
    }, set() { return true; } });
    w.HTMLCanvasElement.prototype.getContext = function () { return fake; };
    w.Element.prototype.setPointerCapture = () => {};
    w.Element.prototype.releasePointerCapture = () => {};
    w.Element.prototype.getBoundingClientRect = function () { return { left: 0, top: 0, width: this.id === 'mini' ? 148 : 1024, height: this.id === 'mini' ? 148 : 768, right: 0, bottom: 0 }; };
    w.addEventListener('error', (e) => errors.push('window error: ' + (e.error?.stack || e.message)));
    const node = () => new Proxy(function () {}, { get(_, k) { return k === 'value' ? 0 : node(); }, set() { return true; }, apply() { return node(); } });
    w.AudioContext = class {
      constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 8000; this.destination = node(); }
      resume() { return Promise.resolve(); }
      createBuffer(c, n) { return { getChannelData: () => new Float32Array(n) }; }
      createBufferSource() { return node(); }
      createOscillator() { return node(); }
      createGain() { return node(); }
      createStereoPanner() { return node(); }
      createBiquadFilter() { return node(); }
    };
  },
});
const w = dom.window;
try { w.eval(res.outputFiles[0].text); } catch (e) { errors.push('eval: ' + e.stack); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(400);
const d = w.document;
const g = w.graybox;
// the turn mode keeps its state in world.modeData (src/modes/turns/sim/turns.ts)
const turn = () => (g.world.opts.mode === 'turns' ? g.world.modeData : null);
const ap = (u) => turn().units[u.id]?.ap ?? 0;
const bar = d.getElementById('turnBar');
const out = { turn: !!turn(), bar: !!bar && !bar.hidden, text: bar ? d.getElementById('turnText').textContent : '' };
if (turn()) {
  if (g.paused) d.getElementById('pauseBtn').click();
  const a = g.world.units.find((u) => u.kind === 0 && ap(u) > 0);
  out.ap = a ? ap(a) : -1;
  const t0 = g.world.tick;
  await sleep(300);
  out.still = g.world.tick === t0;
  // a 1-point move: walk to a tile 3 m off, by the turn's own order
  g.selected.clear();
  g.selected.add(a.id);
  const x0 = a.x;
  const y0 = a.y;
  // the nearest tile 3 to 5 m off that a 1-point move reaches
  let tile = null;
  for (let r = 3; r <= 5 && !tile; r++)
    for (let dy = -r; dy <= r && !tile; dy++)
      for (let dx = -r; dx <= r && !tile; dx++) {
        const tx = Math.floor(a.x / 1000) + dx;
        const ty = Math.floor(a.y / 1000) + dy;
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r && g.turns.moveCost(a.id, tx, ty) === 1) tile = [tx, ty];
      }
  out.tile = tile;
  if (tile) g.turns.tap(tile[0] + 0.5, tile[1] + 0.5);
  // until the walk is over (the headless clock runs slow)
  for (let i = 0; i < 60 && turn().act; i++) await sleep(100);
  out.moved = Math.hypot(a.x - x0, a.y - y0);
  out.actBefore = JSON.stringify(turn().act);
  out.paused = g.paused;
  out.tick = g.world.tick;
  out.pos = [Math.round(a.x), Math.round(a.y), Math.round(a.goalX), Math.round(a.goalY), a.moving, a.pathIdx, a.path.length];
  out.disabled = d.getElementById('tEndBtn').disabled;
  d.getElementById('tEndBtn').click();
  out.side = turn().side;
  out.round = turn().round;
  await sleep(600);
  out.ticked = g.world.tick > t0;
}
console.log(JSON.stringify(out));
const problems = [...errors];
if (!out.turn || !out.bar || !/Round 1/.test(out.text)) problems.push('the turns theme did not start a turn city: ' + JSON.stringify(out));
else {
  if (out.ap !== 2) problems.push('agents did not start the turn with 2 points');
  if (!out.still) problems.push('the world ticked with nothing under way');
  if (!(out.moved > 1000)) problems.push('a tap on a reachable tile did not walk the agent there: ' + out.moved);
  if (out.side !== 1 || !out.ticked) problems.push('End turn did not hand the turn to the gangs');
}
console.log(problems.length ? 'FAIL\n' + problems.slice(0, 8).join('\n') : 'OK');
w.close();
process.exit(problems.length ? 1 : 0);
