// SPDX-License-Identifier: Apache-2.0
// Headless smoke test of the client: real game code, stubbed WebGL and 2D canvas.
// Drives mouse, touch, keyboard and every button, and fails on any error.
// Usage: node tools/smoke.mjs
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const res = await build({
  entryPoints: ['src/client/main.ts'], bundle: true, format: 'iife', write: false,
  plugins: [{ name: 'shim', setup(b) { const shim = new URL('./three-shim.js', import.meta.url).pathname; b.onResolve({ filter: /^three$/ }, (a) => (a.importer === shim ? undefined : { path: shim })); } }],
});
const js = res.outputFiles[0].text;
const tpl = readFileSync('src/client/index.html', 'utf8');
const html = tpl.replace('<!--APP-->', '');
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
    // a stand-in for Web Audio that counts the sounds started
    const node = () => new Proxy(function () {}, { get(_, k) {
      if (k === 'value') return 0;
      return node();
    }, set() { return true; }, apply() { return node(); } });
    w.soundsStarted = 0;
    w.AudioContext = class {
      constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 8000; this.destination = node(); }
      resume() { return Promise.resolve(); }
      createBuffer(c, n) { return { getChannelData: () => new Float32Array(n) }; }
      createBufferSource() { w.soundsStarted++; return node(); }
      createOscillator() { w.soundsStarted++; return node(); }
      createGain() { return node(); }
      createStereoPanner() { return node(); }
      createBiquadFilter() { return node(); }
    };
  },
});
const w = dom.window;
try { w.eval(js); } catch (e) { errors.push('eval: ' + e.stack); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const canvas = w.document.getElementById('view');
function ptr(type, target, x, y, o = {}) {
  const held = type === 'pointerup' || type === 'pointercancel' ? 0 : [1, 4, 2][o.button ?? 0];
  const e = new w.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: o.button ?? 0, buttons: o.buttons ?? held, shiftKey: !!o.shift, altKey: !!o.alt, ctrlKey: !!o.ctrl, metaKey: !!o.meta });
  Object.defineProperty(e, 'pointerId', { value: o.id ?? 1 });
  Object.defineProperty(e, 'pointerType', { value: o.type ?? 'mouse' });
  target.dispatchEvent(e);
}
function key(k, code, o = {}) {
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, code, bubbles: true, shiftKey: !!o.shift }));
  w.dispatchEvent(new w.KeyboardEvent('keyup', { key: k, code, bubbles: true }));
}
await sleep(500);
const tick0 = w.document.getElementById('clock').textContent;
// the open ground on screen nearest a point, clear of agents: a tap on a building nobody can
// get onto gives no order, so the order taps look for ground the camera can see
const openNear = (sx, sy) => {
  let best = null; let bestD = Infinity;
  for (let y = 0; y < w.innerHeight; y += 6)
    for (let x = 0; x < w.innerWidth; x += 6) {
      const d = (x - sx) ** 2 + (y - sy) ** 2;
      if (d < bestD && w.graybox?.orderAt(x, y) && w.graybox.pickAgent(x, y, 40) === null) { best = [x, y]; bestD = d; }
    }
  return best ?? [sx, sy];
};
// mouse: left click on ground (move), right-drag facing, left-drag box, middle-drag pan, alt orbit, wheel
{ const [mx, my] = openNear(700, 400); ptr('pointerdown', canvas, mx, my); ptr('pointerup', canvas, mx, my); }
{ const [fx, fy] = openNear(600, 300); ptr('pointerdown', canvas, fx, fy, { button: 2 }); ptr('pointermove', canvas, fx + 40, fy + 40, { button: 2 }); ptr('pointermove', canvas, fx + 100, fy + 60, { button: 2 }); ptr('pointerup', canvas, fx + 100, fy + 60, { button: 2 }); }
ptr('pointerdown', canvas, 200, 200); ptr('pointermove', canvas, 400, 500); ptr('pointerup', canvas, 900, 700);
ptr('pointerdown', canvas, 500, 400, { button: 1 }); ptr('pointermove', canvas, 560, 420, { button: 1 }); ptr('pointerup', canvas, 560, 420, { button: 1 });
ptr('pointerdown', canvas, 500, 400, { alt: true }); ptr('pointermove', canvas, 540, 380, { alt: true }); ptr('pointerup', canvas, 540, 380);
canvas.dispatchEvent(new w.WheelEvent('wheel', { deltaY: -200, clientX: 500, clientY: 300, bubbles: true, cancelable: true }));
if (!w.graybox) { console.log(errors.join("\n").slice(0,2000)); process.exit(1); }
const ordersAfterMouse = w.graybox.world.log.length;
await sleep(200);
key('0','Digit0');
// touch: tap, pan with fling, long-press order with facing, two-finger
const T = { type: 'touch' };
{ const [tx, ty] = openNear(512, 300); ptr('pointerdown', canvas, tx, ty, { ...T, id: 11 }); ptr('pointerup', canvas, tx, ty, { ...T, id: 11 }); }
ptr('pointerdown', canvas, 512, 300, { ...T, id: 12 }); for (let i = 1; i < 8; i++) { await sleep(10); ptr('pointermove', canvas, 512 + i * 20, 300 + i * 5, { ...T, id: 12 }); } ptr('pointerup', canvas, 660, 335, { ...T, id: 12 });
{ const [lx, ly] = openNear(400, 350); ptr('pointerdown', canvas, lx, ly, { ...T, id: 13 }); await sleep(450); ptr('pointermove', canvas, lx + 70, ly - 20, { ...T, id: 13 }); ptr('pointerup', canvas, lx + 70, ly - 20, { ...T, id: 13 }); }
ptr('pointerdown', canvas, 400, 350, { ...T, id: 14 }); ptr('pointerdown', canvas, 600, 350, { ...T, id: 15 });
ptr('pointermove', canvas, 380, 330, { ...T, id: 14 }); ptr('pointermove', canvas, 640, 400, { ...T, id: 15 });
ptr('pointerup', canvas, 640, 400, { ...T, id: 15 }); ptr('pointermove', canvas, 360, 320, { ...T, id: 14 }); ptr('pointerup', canvas, 360, 320, { ...T, id: 14 });
const ordersAfterTouch = w.graybox.world.log.length;
// waypoints: shift+click with mouse, and route mode on touch, each on open ground (a tap on a
// building nobody can get onto gives no order)
// from a low camera the city's tall blocks can cover the whole screen, so look down first
const pitchBefore = w.graybox.rig.target.pitch;
w.graybox.rig.target.pitch = 1.2;
await sleep(600);
const [wx, wy] = openNear(650, 420);
ptr('pointerdown', canvas, wx, wy, { shift: true }); ptr('pointerup', canvas, wx, wy, { shift: true });
const shiftCmd = w.graybox.world.log[w.graybox.world.log.length - 1];
w.document.getElementById('routeBtn').click();
const [r1x, r1y] = openNear(450, 300);
const [r2x, r2y] = openNear(r1x + 150, r1y - 100);
ptr('pointerdown', canvas, r1x, r1y, { ...T, id: 21 }); ptr('pointerup', canvas, r1x, r1y, { ...T, id: 21 });
ptr('pointerdown', canvas, r2x, r2y, { ...T, id: 22 }); ptr('pointerup', canvas, r2x, r2y, { ...T, id: 22 });
const routeCmds = w.graybox.world.log.slice(-2).map((c) => !!c.queue);
const legs = Math.max(...[...w.graybox.selected].map((id) => w.graybox.world.units[id - 1].legs.length / 3));
w.document.getElementById('routeBtn').click();
w.graybox.rig.target.pitch = pitchBefore;
await sleep(600);
console.log(JSON.stringify({ shiftQueued: !!shiftCmd?.queue, routeCmds, legs }));
const yaw0 = w.graybox.rig.target.yaw, pitch0 = w.graybox.rig.target.pitch;
// puck and minimap
const puck = w.document.getElementById('puck');
ptr('pointerdown', puck, 50, 50, T); ptr('pointermove', puck, 80, 20, T); ptr('pointerup', puck, 80, 20, T);
ptr('pointerdown', puck, 50, 50, T); ptr('pointerup', puck, 50, 50, T);
const mini = w.document.getElementById('mini');
ptr('pointerdown', mini, 30, 30, T); ptr('pointermove', mini, 60, 90, T); ptr('pointerup', mini, 60, 90, T);
const yaw1 = w.graybox.rig.target.yaw, pitch1 = w.graybox.rig.target.pitch;
console.log(JSON.stringify({ordersAfterMouse, ordersAfterTouch, yaw0, yaw1, pitch0, pitch1, sel:[...w.graybox.selected]}));
// mouse pan by Space+drag and Ctrl+drag, wheel tilts, Ctrl+wheel zooms
{
  const r = w.graybox.rig;
  const x0 = r.target.x, z0 = r.target.z, p0 = r.target.pitch, d0 = r.target.dist;
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
  ptr('pointerdown', canvas, 500, 400); ptr('pointermove', canvas, 600, 450); ptr('pointerup', canvas, 600, 450);
  w.dispatchEvent(new w.KeyboardEvent('keyup', { key: ' ', code: 'Space', bubbles: true }));
  const spacePan = Math.hypot(r.target.x - x0, r.target.z - z0);
  const x1 = r.target.x, z1 = r.target.z;
  const e1 = new w.MouseEvent('pointerdown', { bubbles: true, clientX: 500, clientY: 400, button: 0, metaKey: true });
  Object.defineProperty(e1, 'pointerId', { value: 31 }); Object.defineProperty(e1, 'pointerType', { value: 'mouse' }); canvas.dispatchEvent(e1);
  ptr('pointermove', canvas, 420, 360, { id: 31 }); ptr('pointerup', canvas, 420, 360, { id: 31 });
  const ctrlPan = Math.hypot(r.target.x - x1, r.target.z - z1);
  canvas.dispatchEvent(new w.WheelEvent('wheel', { deltaY: -100, clientX: 500, clientY: 300, bubbles: true, cancelable: true }));
  const tilted = r.target.pitch - p0;
  // with the invert setting off, the same scroll tilts the other way
  const inv = w.document.getElementById('sInvTilt');
  inv.checked = false; inv.dispatchEvent(new w.Event('change'));
  const p1 = r.target.pitch;
  canvas.dispatchEvent(new w.WheelEvent('wheel', { deltaY: -100, clientX: 500, clientY: 300, bubbles: true, cancelable: true }));
  const untilted = r.target.pitch - p1;
  inv.checked = true; inv.dispatchEvent(new w.Event('change'));
  canvas.dispatchEvent(new w.WheelEvent('wheel', { deltaY: -100, ctrlKey: true, clientX: 500, clientY: 300, bubbles: true, cancelable: true }));
  const zoomed = r.target.dist < d0;
  // Ctrl+drag with agents selected: a move with facing and, dragged far, a set width
  key('0', 'Digit0');
  // look down so the presses below land on open ground (a building nobody can get onto takes no order)
  const pitchLow = r.target.pitch;
  const lead = w.graybox.world.units[0];
  r.target.x = lead.x / 1000; r.target.z = lead.y / 1000; r.target.pitch = 1.2;
  await sleep(600);
  const [ox, oy] = openNear(500, 400);
  // the hold-point click lands well away from the drags, so it is not read as a double-click
  const [hx, hy] = openNear(ox - 160, oy + 140);
  const nLog = w.graybox.world.log.length;
  ptr('pointerdown', canvas, ox, oy, { ctrl: true, id: 32 }); ptr('pointermove', canvas, ox + 60, oy + 20, { ctrl: true, id: 32 }); ptr('pointermove', canvas, ox + 260, oy + 70, { ctrl: true, id: 32 }); ptr('pointerup', canvas, ox + 260, oy + 70, { ctrl: true, id: 32 });
  const cd = w.graybox.world.log[w.graybox.world.log.length - 1];
  const ctrlDrag = w.graybox.world.log.length > nLog && cd.t === 'move' && cd.fx !== undefined;
  // Ctrl+Shift+click: a hold point on the route
  ptr('pointerdown', canvas, hx, hy, { ctrl: true, shift: true, id: 33 }); ptr('pointerup', canvas, hx, hy, { ctrl: true, shift: true, id: 33 });
  const ch = w.graybox.world.log[w.graybox.world.log.length - 1];
  const ctrlHold = ch.t === 'move' && !!ch.hold;
  // how a Mac's Ctrl+click can arrive: as the right button with Ctrl set, with the release
  // swallowed by the system menu (cancelled, then seen as a move with no button down), or with
  // the flag missing from the pointer while the keyboard says Ctrl is down
  const macDrag = (down, finish) => {
    const n0 = w.graybox.world.log.length;
    down();
    ptr('pointermove', canvas, ox + 40, oy + 20, { id: 34, button: 2 });
    ptr('pointermove', canvas, ox + 240, oy + 70, { id: 34, button: 2 });
    finish();
    const c = w.graybox.world.log[w.graybox.world.log.length - 1];
    return w.graybox.world.log.length > n0 && c.t === 'move' && c.fx !== undefined;
  };
  const macCtrl = [
    macDrag(() => ptr('pointerdown', canvas, ox, oy, { ctrl: true, button: 2, id: 34 }), () => ptr('pointerup', canvas, ox + 240, oy + 70, { ctrl: true, button: 2, id: 34 })),
    macDrag(() => ptr('pointerdown', canvas, ox, oy, { ctrl: true, button: 2, id: 34 }), () => {
      ptr('pointercancel', canvas, ox + 240, oy + 70, { id: 34 });
      ptr('pointermove', canvas, ox + 242, oy + 71, { id: 34, buttons: 0 });
    }),
    macDrag(() => {
      w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Control', code: 'ControlLeft', ctrlKey: true, bubbles: true }));
      ptr('pointerdown', canvas, ox, oy, { id: 34 });
    }, () => {
      ptr('pointerup', canvas, ox + 240, oy + 70, { id: 34 });
      w.dispatchEvent(new w.KeyboardEvent('keyup', { key: 'Control', code: 'ControlLeft', bubbles: true }));
    }),
    // Firefox on a Mac: a right-button press, then only the left button's mouseup
    macDrag(() => ptr('pointerdown', canvas, ox, oy, { ctrl: true, button: 2, id: 34 }), () => ptr('mouseup', canvas, ox + 240, oy + 70, { ctrl: true, id: 34, buttons: 2 })),
  ];
  // press and hold the left button, then drag: a move with facing, no Ctrl needed
  const nHold = w.graybox.world.log.length;
  ptr('pointerdown', canvas, ox, oy, { id: 35 });
  await sleep(450);
  ptr('pointermove', canvas, ox + 60, oy + 20, { id: 35 }); ptr('pointermove', canvas, ox + 240, oy + 70, { id: 35 }); ptr('pointerup', canvas, ox + 240, oy + 70, { id: 35 });
  const hd = w.graybox.world.log[w.graybox.world.log.length - 1];
  const holdDrag = w.graybox.world.log.length > nHold && hd.t === 'move' && hd.fx !== undefined;
  r.target.pitch = pitchLow;
  await sleep(600);
  console.log(JSON.stringify({ spacePan, ctrlPan, tilted, zoomed, ctrlDrag, ctrlHold, macCtrl, holdDrag }));
  if (!holdDrag) errors.push('holding the left button then dragging did not send a move with facing: ' + JSON.stringify(hd));
  if (macCtrl.some((ok) => !ok)) errors.push('a Mac-style Ctrl+drag did not send a move with facing: ' + JSON.stringify(macCtrl));
  if (!ctrlDrag) errors.push('Ctrl+drag with a selection did not send a move with facing: ' + JSON.stringify(cd));
  if (!ctrlHold) errors.push('Ctrl+Shift+click did not make a hold point: ' + JSON.stringify(ch));
  if (spacePan < 1) errors.push('Space+drag did not pan');
  if (ctrlPan < 1) errors.push('Cmd+drag did not pan');
  if (!(tilted < 0) || !(untilted > 0)) errors.push(`wheel did not tilt the set way round: ${tilted} ${untilted}`);
  if (!zoomed) errors.push('Ctrl+wheel did not zoom');
}
// keys
for (const [k, c] of [['w','KeyW'],['q','KeyQ'],['r','KeyR'],['1','Digit1'],['2','Digit2'],['0','Digit0'],['z','KeyZ'],['c','KeyC'],['g','KeyG'],['t','KeyT'],[' ','Space'],['l','KeyL'],['j','KeyJ'],['Backspace','Backspace'],['p','KeyP'],['.','Period'],[',','Comma'],['o','KeyO'],['m','KeyM'],['h','KeyH'],['k','KeyK'],['?','Slash'],['Escape','Escape'],['+','Equal'],['-','Minus'],['Escape','Escape']]) key(k, c);
key('p', 'KeyP');
// corner folds: each corner's button folds that corner away and back, and is kept in the settings
{
  const body = w.document.body;
  const out = {};
  // the camera corner starts folded (2026-12-21)
  if (!body.classList.contains('fold-bl')) errors.push('the bottom-left camera corner should start folded');
  w.document.getElementById('foldBL').click();
  for (const c of ['tl', 'tr', 'bl', 'br']) {
    const b = w.document.getElementById('fold' + c.toUpperCase());
    b.click();
    const folded = body.classList.contains('fold-' + c) && JSON.parse(w.localStorage.getItem('graybox-tactics.settings.v1')).folded.includes(c);
    if (c === 'tr') {
      // the view picker and the minimap stay when the top right folds
      const shown = (id) => w.getComputedStyle(w.document.getElementById(id)).display !== 'none';
      if (!shown('viewPick') || !shown('mini') || shown('helpBtn')) errors.push('top-right fold should keep the view picker and minimap and hide the rest');
    }
    b.click();
    out[c] = folded && !body.classList.contains('fold-' + c);
    if (!out[c]) errors.push('corner fold ' + c + ' did not fold and unfold');
  }
  console.log(JSON.stringify({ folds: out }));
}
// order groups: each row folds to one button; a tap opens it, a pick folds it and shows the pick
{
  const groups = w.document.querySelectorAll('#groups .grp');
  const stance = [...groups].find((g) => g.querySelector('[data-stance]'));
  const sum = stance?.querySelector('.gsum');
  sum?.click();
  const opened = stance?.classList.contains('open');
  stance?.querySelector('[data-stance="1"]').click();
  await sleep(200);
  const og = { groups: groups.length, opened, closed: !stance?.classList.contains('open'), label: sum?.textContent };
  if (og.groups !== 8 || !og.opened || !og.closed || og.label !== 'Engage') errors.push('order groups: ' + JSON.stringify(og));
  console.log(JSON.stringify({ orderGroups: og }));
}
// all buttons
for (const b of w.document.querySelectorAll('button')) { if (b.id === 'replayBtn' || b.id === 'muteBtn' || b.classList.contains('presetBtn')) continue; b.click(); }
await sleep(300);
// the animation lab opens over the game, animates, and closes back to it
{
  const pick = (view) => { const sel = w.document.getElementById('viewPick'); sel.value = view; sel.dispatchEvent(new w.Event('change')); };
  pick('lab');
  const lab = w.document.getElementById('animLab');
  if (!lab) errors.push('Animation lab did not open');
  // its bar fits any screen: one row, with a ⋯ menu for what doesn't fit
  else if (!lab.querySelector('.bar > .fitMore') || !lab.querySelector('.fitMenu')) errors.push('Animation lab bar has no ⋯ menu');
  else {
    await sleep(200);
    for (const s of lab.querySelectorAll('input[type=range]')) { s.value = s.max; s.dispatchEvent(new w.Event('input')); }
    await sleep(100);
    [...lab.querySelectorAll('button')].find((b) => b.textContent === 'Reset all')?.click();
    [...lab.querySelectorAll('button')].find((b) => b.textContent === 'Back to game')?.click();
    if (w.document.getElementById('animLab')) errors.push('Animation lab did not close');
    if (w.document.querySelectorAll('.fitMenu').length !== 1) errors.push('the lab left its ⋯ menu behind');
    if (w.document.getElementById('viewPick').value !== 'city') errors.push('view picker did not go back to City after the lab closed');
    // the lab's own copy of the picker switches back to the city too
    pick('lab');
    const labPick = w.document.querySelector('#animLab select.views');
    if (!labPick || labPick.value !== 'lab') errors.push('Animation lab has no view picker showing the lab');
    else {
      labPick.value = 'city';
      labPick.dispatchEvent(new w.Event('change'));
      if (w.document.getElementById('animLab')) errors.push('picking City in the lab did not close it');
    }
  }
}
// quick sound controls beside the speed buttons mirror Settings > Sound and Volume
let soundCheck = null;
{
  const muteBtn = w.document.getElementById('muteBtn');
  const slider = w.document.getElementById('volSlider');
  const soundBox = w.document.getElementById('sSound');
  const volumeBox = w.document.getElementById('sVolume');
  muteBtn.click();
  const muted = [soundBox.checked, muteBtn.textContent];
  slider.value = '40';
  slider.dispatchEvent(new w.Event('input'));
  soundCheck = { muted, slid: [soundBox.checked, volumeBox.value, muteBtn.textContent] };
  if (muted[0] || muted[1] !== '🔇') errors.push('mute button did not mute ' + JSON.stringify(muted));
  if (!soundBox.checked || volumeBox.value !== '40') errors.push('volume slider did not set volume and unmute ' + JSON.stringify(soundCheck));
}
w.document.getElementById('addAgentBtn').click();
await sleep(2500);
// test event under the mouse, and one far away that is only heard
let echoesAtEvent = 0;
let sgSelected = -1;
let chipDragged = [];
let viewBack = [];
let sgBar = [];
key('n', 'KeyN');
{
  const gw = w.graybox.world;
  const a = gw.units[0];
  const m = gw.map;
  let far = null;
  for (let r = 30; r < 60 && !far; r += 3) for (const [dx, dy] of [[r,0],[-r,0],[0,r],[0,-r]]) {
    const x = Math.floor(a.x / 1000) + dx, y = Math.floor(a.y / 1000) + dy;
    if (x < 1 || y < 1 || x >= m.w - 1 || y >= m.h - 1 || m.blocked[y * m.w + x] || gw.vision.vis[y * m.w + x]) continue;
    far = { x: x * 1000 + 500, y: y * 1000 + 500 }; break;
  }
  if (far) w.graybox.issueEvent(0, far.x, far.y);
  // count it now: agents moving afterwards may bring the spot into sight
  echoesAtEvent = gw.incidents.filter((i) => !i.seen && i.heard).length;
}
// attack order on the nearest hostile (by id, so fog doesn't matter here)
{
  const gw = w.graybox.world;
  // no stopping on first contact here: the loot check needs the clock running
  const sc = w.document.getElementById('sContact');
  sc.value = 'off';
  sc.dispatchEvent(new w.Event('change'));
  if (w.graybox.paused) w.document.getElementById('pauseBtn').click();
  w.graybox.selected.clear();
  for (const u of gw.units) if (u.kind === 0 && u.hp > 0) w.graybox.selected.add(u.id);
  // stance buttons and K (the button loop above restarted the world)
  w.document.querySelector('[data-stance="0"]').click();
  key('k', 'KeyK');
  const foe = gw.units.find((u) => u.kind === 2 && u.hp > 0);
  if (foe) w.graybox.attack(foe.id);
  // loot: one weapon underfoot, one to fetch
  const ag = gw.units.find((u) => u.kind === 0 && u.hp > 0);
  const spare = [0, 1, 2, 3].filter((k) => !ag.inv.includes(k));
  gw.drops.push({ id: gw.nextDrop++, weapon: spare[0], ammo: 3, x: ag.x, y: ag.y, tick: gw.tick });
  gw.drops.push({ id: gw.nextDrop++, weapon: spare[1], ammo: 3, x: ag.x + 3000, y: ag.y, tick: gw.tick });
  w.graybox.pickup(gw.nextDrop - 1);
  // police: a report due now brings a squad on the next tick
  gw.dispatches.push({ due: gw.tick, x: ag.x, y: ag.y });
  ag.wanted = gw.tick + 400;
  // subgroups: tag agents 1 and 2 into subgroup 1 with their buttons, then tap chip 1
  const sgs = w.document.querySelectorAll('#squadRow .sgBtn');
  sgs[0].click();
  sgs[1].click();
  w.document.querySelector('#squadRow .agentChip').click();
  sgSelected = w.graybox.selected.size;
  // a G button for subgroup 1 selects the pair; Alt+Shift+3 puts one agent in subgroup 3, Alt+3 selects it
  const gb = w.document.querySelectorAll('#groupBar .groupBtn');
  w.graybox.selected.clear();
  if (gb[0]) gb[0].click();
  sgBar = [gb.length, w.graybox.selected.size];
  const first = w.document.querySelectorAll('#squadRow .agentChip')[3];
  first.click();
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: '#', code: 'Digit3', altKey: true, shiftKey: true, bubbles: true }));
  w.dispatchEvent(new w.KeyboardEvent('keyup', { key: '#', code: 'Digit3', altKey: true, shiftKey: true, bubbles: true }));
  w.graybox.selected.clear();
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: '3', code: 'Digit3', altKey: true, bubbles: true }));
  w.dispatchEvent(new w.KeyboardEvent('keyup', { key: '3', code: 'Digit3', altKey: true, bubbles: true }));
  sgBar.push(w.graybox.selected.size, w.document.querySelectorAll('#groupBar .groupBtn').length);
  // drag agent 2's button onto the map: only that agent is sent, the selection stays
  w.document.elementFromPoint = (x, y) => (y < 600 ? canvas : null);
  const chips = w.document.querySelectorAll('#squadRow .agentChip');
  chips[0].click();
  const keep = w.graybox.selected.size;
  const before = w.graybox.world.log.length;
  ptr('pointerdown', chips[1], 300, 700, { id: 40 });
  ptr('pointermove', chips[1], 320, 600, { id: 40 });
  ptr('pointermove', chips[1], 500, 380, { id: 40 });
  ptr('pointerup', chips[1], 500, 380, { id: 40 });
  chips[1].click();
  const sent = w.graybox.world.log.slice(before).filter((c) => c.t === 'move' || c.t === 'attack' || c.t === 'enter' || c.t === 'pickup');
  // camera bookmarks (keys only since 2026-12-21): F2 saves, pan away, F2 comes back
  const f2 = () => {
    w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'F2', code: 'F2', bubbles: true }));
    w.dispatchEvent(new w.KeyboardEvent('keyup', { key: 'F2', code: 'F2', bubbles: true }));
  };
  f2();
  const saved = w.graybox.rig.target.x;
  w.graybox.rig.target.x += 20;
  f2();
  viewBack = [!w.document.querySelector('.viewBtn'), Math.abs(w.graybox.rig.target.x - saved) < 0.01];
  chipDragged = [sent.length, sent[0]?.ids?.join() === chips[1].dataset.id, w.graybox.selected.size === keep, !w.document.querySelector('.chipGhost')];
}
await sleep(200);
const st = {
  clockStart: tick0, clock: w.document.getElementById('clock').textContent,
  renders: w.__renders, chips: w.document.querySelectorAll('#squadRow .chip').length,
  badges: [...w.document.querySelectorAll('.badge')].filter((b) => b.style.display !== 'none').length,
  edges: [...w.document.querySelectorAll('.edge')].filter((b) => b.style.display !== 'none').length,
  stems: [...w.document.querySelectorAll('.stem')].filter((b) => b.style.display !== 'none').length,
  toast: w.document.getElementById('toast').textContent,
};
st.sound = soundCheck;
const gw = w.graybox.world;
st.events = gw.log.filter((c) => c.t === 'event').length;
st.echoes = echoesAtEvent;
st.explored = gw.vision.seen.reduce((n, v) => n + v, 0);
st.hostiles = gw.units.filter((u) => u.kind === 2).length;
st.stances = gw.log.filter((c) => c.t === 'stance').length;
st.attacks = gw.log.filter((c) => c.t === 'attack').length;
st.police = gw.units.filter((u) => u.kind === 3 && u.hp > 0).length;
st.policeToggle = !!w.document.getElementById('sPolice');
st.wanted = w.document.getElementById('wantedBtn').style.display !== 'none';
st.subgroupSel = sgSelected;
st.groupBar = sgBar;
st.chipDrag = chipDragged;
st.views = viewBack;
// awareness: a gang whose meter is up shows on the awareness button, and the button jumps there
{
  const hx = gw.units.find((u) => u.kind === 2 && u.hp > 0 && !u.alert && !gw.units.some((v) => v.kind === 2 && v.group === u.group && v.alert));
  if (hx) {
    let h = gw.heat.find((t) => t.group === hx.group);
    if (!h) gw.heat.push((h = { group: hx.group, meter: 0, seen: 0, x: 0, y: 0, fed: 0 }));
    h.meter = 700;
    h.seen = gw.tick;
    await sleep(120);
    st.aware = w.document.getElementById('awareText').textContent;
    if (!/^(KNOWN|HUNTED)/.test(st.aware) || w.document.getElementById('awareBtn').style.display === 'none') errors.push('awareness button did not show a gang that knows the squad: ' + st.aware);
    w.document.getElementById('awareBtn').click();
  } else st.aware = 'no calm gang';
}
st.pickupCmds = gw.log.filter((c) => c.t === 'pickup').length;
st.pickups = w.graybox.pickups;
st.chipWeapon = !!w.document.querySelector('#squadRow .agentChip small');
st.stanceRow = w.document.querySelectorAll('[data-stance].on').length;
{
  // location orders: arm a button or key, then tap the ground
  w.graybox.selected.clear();
  for (const u of gw.units) if (u.kind === 0 && u.hp > 0) w.graybox.selected.add(u.id);
  const duties = [];
  w.document.getElementById('guardBtn').click();
  w.document.activeElement?.blur?.();
  { const [gx, gy] = openNear(250, 620); ptr('pointerdown', canvas, gx, gy, { id: 41 }); ptr('pointerup', canvas, gx, gy, { id: 41 }); }
  await sleep(400);
  duties.push(gw.log[gw.log.length - 1]);
 
  key('y', 'KeyY');
  { const [gx, gy] = openNear(900, 620); ptr('pointerdown', canvas, gx, gy, { id: 42 }); ptr('pointerup', canvas, gx, gy, { id: 42 }); }
  await sleep(400);
  duties.push(gw.log[gw.log.length - 1]);
  // press and drag sets the ring
  w.document.getElementById('patrolBtn').click();
  const [px, py] = openNear(500, 560);
  ptr('pointerdown', canvas, px, py, { id: 43 });
  ptr('pointermove', canvas, px + 60, py, { id: 43 });
  ptr('pointermove', canvas, px + 180, py, { id: 43 });
  ptr('pointerup', canvas, px + 180, py, { id: 43 });
  await sleep(200);
  const dragged = gw.log[gw.log.length - 1];
  st.dragRing = dragged.t === 'duty' ? dragged.r : -1;
  if (dragged.t !== 'duty' || dragged.duty !== 3 || dragged.r === 10000 || dragged.r < 2000) errors.push('dragging did not set the patrol ring: ' + JSON.stringify({ t: dragged.t, r: dragged.r }));
  // the same with a finger
  w.document.getElementById('guardBtn').click();
  ptr('pointerdown', canvas, px, py, { id: 44, type: 'touch' });
  ptr('pointermove', canvas, px + 20, py + 40, { id: 44, type: 'touch' });
  ptr('pointermove', canvas, px + 60, py + 100, { id: 44, type: 'touch' });
  await sleep(450); // past the long-press time: must stay a ring drag
  ptr('pointerup', canvas, px + 60, py + 100, { id: 44, type: 'touch' });
  await sleep(200);
  const fd = gw.log[gw.log.length - 1];
  if (fd.t !== 'duty' || fd.duty !== 2 || fd.r === 10000) errors.push('a finger drag did not set the guard ring: ' + JSON.stringify({ t: fd.t, r: fd.r }));
  st.duties = duties.map((c) => (c.t === 'duty' ? c.duty : c.t));
  st.dutyOff = !w.document.getElementById('fireBtn').classList.contains('on');
  if (st.duties[0] !== 2 || st.duties[1] !== 1) errors.push('Guard button or Y key did not give a location order: ' + st.duties);
  if (!st.dutyOff) errors.push('Fire here stayed armed after its tap');
  w.document.getElementById('stopBtn').click();
  // the Cover button sends the take-cover order for the selection
  w.document.getElementById('coverBtn').click();
  const coverCmd = gw.log[gw.log.length - 1];
  if (coverCmd.t !== 'cover' || !coverCmd.ids.length) errors.push('the Cover button did not send a take-cover order: ' + coverCmd.t);
  w.document.getElementById('stopBtn').click();
  // a squad plan: arm it, then tap its spot; it is sent as the mode's command and disarms
  {
    const planBtn = w.document.querySelector('#planRow [data-plan="1"]');
    planBtn.click();
    const armed = planBtn.classList.contains('on');
    const [gx, gy] = openNear(600, 600);
    ptr('pointerdown', canvas, gx, gy, { id: 45 });
    ptr('pointerup', canvas, gx, gy, { id: 45 });
    await sleep(300);
    const pc = gw.log[gw.log.length - 1];
    st.plan = { armed, t: pc.t, act: pc.act, kind: pc.id, ids: pc.ids?.length, off: !planBtn.classList.contains('on') };
    if (!armed || pc.t !== 'mode' || pc.act !== 'plan' || pc.id !== 1 || !pc.ids?.length || !st.plan.off) errors.push('the Take plan did not arm and send for a tapped spot: ' + JSON.stringify(st.plan));
    w.document.getElementById('stopBtn').click();
  }
  // first contact pauses: an enemy steps into sight beside an agent
  const sc = w.document.getElementById('sContact');
  sc.value = 'pause';
  sc.dispatchEvent(new w.Event('change'));
  if (w.graybox.paused) w.document.getElementById('pauseBtn').click();
  const ag = gw.units.find((u) => u.kind === 0 && u.hp > 0);
  const foe = gw.units.find((u) => u.kind === 2 && u.hp > 0 && !gw.vision.vis[Math.floor(u.y / 1000) * gw.map.w + Math.floor(u.x / 1000)]);
  if (ag && foe) {
    w.graybox.resetContact();
    // right beside the agent, so no wall can hide it (4 m off sometimes landed behind a building)
    foe.x = ag.x + 1500;
    // tough enough to outlast a slow frame: the squad can drop it between two frames otherwise
    foe.hp = foe.maxHp = 100000;
    foe.y = ag.y;
    foe.layer = ag.layer;
    foe.path = [];
    foe.moving = false;
    for (let i = 0; i < 40 && !w.graybox.paused; i++) await sleep(50);
  }
  st.contactPause = w.graybox.paused;
  st.sounds = w.soundsStarted;
  if (!st.sounds) errors.push('no sounds were started during the fight');
  if (!st.contactPause) errors.push('an enemy coming into sight did not pause the game ' + JSON.stringify({ ag: ag && { ride: ag.ride, layer: ag.layer, x: ag.x, y: ag.y }, foe: foe && { ride: foe.ride, alert: foe.alert, hp: foe.hp, layer: foe.layer }, vis: foe && gw.vision.vis[Math.floor(foe.y / 1000) * gw.map.w + Math.floor(foe.x / 1000)], tick: gw.tick }));
  st.pausedBar = w.document.getElementById('pausedBar').classList.contains('show');
  if (!st.pausedBar) errors.push('no Paused bar while paused');
  w.document.getElementById('resumeBtn').click();
  if (w.graybox.paused) errors.push('Carry on did not resume');
  // the same fight does not pause again
  for (let i = 0; i < 10; i++) await sleep(50);
  if (w.graybox.paused) errors.push('paused again during the same fight');
  // cars: traffic is out, and tapping a parked car puts the selection in it
  st.traffic = gw.vehicles.filter((v) => v.mode === 1).length;
  if (st.traffic < 4) errors.push('no traffic on the streets');
  const ag4 = gw.units.filter((u) => u.kind === 0 && u.hp > 0);
  // the nearest parked car on explored ground (fog hides the rest)
  // (a random city may have none explored yet: then reveal the nearest one's spot)
  const carTile = (v) => Math.floor(v.y / 1000) * gw.map.w + Math.floor(v.x / 1000);
  // The scene has a gunfight going by now, and a car caught in it can be set
  // alight before the squad climbs in, so pick the one furthest from anyone
  // who might shoot. Only plain civilian cars take passengers.
  const shooters = gw.units.filter((u) => u.hp > 0 && (u.kind === 2 || u.kind === 3));
  const safety = (v) => Math.min(Infinity, ...shooters.map((u) => Math.hypot(u.x - v.x, u.y - v.y)));
  const parked = gw.vehicles.filter((v) => v.mode === 0 && !v.role && !v.wreck && !v.burn).sort((p, q) => safety(q) - safety(p));
  const car = parked[0];
  if (!gw.vision.seen[carTile(car)]) {
    for (const c of car.cells) gw.vision.seen[c] = 1;
    gw.vision.seen[carTile(car)] = 1;
    gw.vision.version++;
  }
  // all but one get in first; the last one then joins them by tapping the occupied car
  // an earlier step leaves an agent held, and held agents stay put until released
  for (const u of ag4) u.hold = 0;
  const firstIn = ag4.slice(0, Math.min(3, ag4.length - 1));
  const late = ag4[firstIn.length];
  w.graybox.selected.clear();
  for (const u of firstIn) w.graybox.selected.add(u.id);
  w.graybox.rig.target.x = car.x / 1000;
  w.graybox.rig.target.z = car.y / 1000;
  Object.assign(w.graybox.rig.target, { pitch: 1.5, dist: 40 });
  Object.assign(w.graybox.rig.current, { x: car.x / 1000, z: car.y / 1000, pitch: 1.5, dist: 40 });
  await sleep(150);
  let spot = null;
  for (let sy = 200; sy < 700 && !spot; sy += 6)
    for (let sx = 200; sx < 900 && !spot; sx += 6) {
      const g = w.graybox.orderAt(sx, sy);
      if (g && Math.abs(g.x * 1000 - car.x) < 700 && Math.abs(g.z * 1000 - car.y) < 700) spot = [sx, sy];
    }
  if (!spot) errors.push('could not find the car on screen');
  else {
    ptr('pointerdown', canvas, spot[0], spot[1], { id: 45 }); ptr('pointerup', canvas, spot[0], spot[1], { id: 45 });
    const ec = gw.log[gw.log.length - 1];
    st.enterCmd = ec.t;
    if (ec.t !== 'enter') errors.push('tapping a car did not send the squad in: ' + ec.t);
    const climbIn = async (units) => {
      for (const u of units) { u.x = car.x; u.y = car.y; u.path = []; u.moving = false; u.legs = []; }
      if (w.graybox.paused) w.document.getElementById('pauseBtn').click();
      // generous waits: on a busy CI machine jsdom frames come slowly
      for (let i = 0; i < 60 && units.some((u) => u.ride !== car.id); i++) await sleep(50);
    };
    const carState = () => JSON.stringify({ burn: car.burn, wreck: car.wreck, mode: car.mode, tick: gw.tick, paused: w.graybox.paused, agents: ag4.map((u) => [u.hp, u.board, u.ride, u.hold, u.moving, Math.round(Math.hypot(u.x - car.x, u.y - car.y))]) });
    await climbIn(firstIn);
    if (car.riders.length !== firstIn.length) errors.push('agents did not climb into the car: ' + car.riders.length + ' ' + carState());
    // an agent on foot tapping the occupied car (where its riders are picked) climbs in too
    w.graybox.selected.clear();
    w.graybox.selected.add(late.id);
    const riderAt = w.graybox.rig.project(car.x / 1000, 0.45, car.y / 1000);
    ptr('pointerdown', canvas, riderAt.x, riderAt.y, { id: 46 }); ptr('pointerup', canvas, riderAt.x, riderAt.y, { id: 46 });
    const joinCmd = gw.log[gw.log.length - 1];
    st.joinCmd = [joinCmd.t, joinCmd.ids?.join(), w.graybox.selected.has(late.id)];
    if (joinCmd.t !== 'enter' || joinCmd.ids?.[0] !== late.id) errors.push('tapping an occupied car did not send the selected agent in: ' + st.joinCmd);
    await climbIn([late]);
    st.riders = car.riders.length;
    if (car.riders.length !== firstIn.length + 1) errors.push('the late agent did not climb into the occupied car: ' + car.riders.length + ' ' + carState());
    for (const u of [...firstIn, late]) w.graybox.selected.add(u.id);
    const exitBtn = w.document.getElementById('exitBtn');
    for (let i = 0; i < 40 && exitBtn.hidden; i++) await sleep(50);
    if (exitBtn.hidden) errors.push('no Exit car button while riding');
    exitBtn.click();
    st.afterExit = [car.mode, car.riders.length, car.cells.length];
    if (car.mode !== 0 || car.riders.length) errors.push('Exit car did not empty the car');
  }
  // trains: tapping one sends the selection to board, and riders get a Get off button
  if (gw.map.rail) {
    if (!w.graybox.paused) w.document.getElementById('pauseBtn').click();
    const ag5 = gw.units.filter((u) => u.kind === 0 && u.hp > 0 && !u.ride);
    w.graybox.selected.clear();
    for (const u of ag5) w.graybox.selected.add(u.id);
    // let a train onto the map, then show the squad around it
    let tc = null;
    for (let k = 0; k < 400 && !tc; k++) {
      if (!w.graybox.paused) w.document.getElementById('pauseBtn').click();
      const r = gw.map.rail;
      tc = w.graybox.trains().find((c) => (r.vert ? c.y : c.x) > 20000 && (r.vert ? c.y : c.x) < (r.vert ? gw.map.h : gw.map.w) * 1000 - 20000) ?? null;
      if (!tc) {
        w.document.getElementById('pauseBtn').click();
        await sleep(30);
      }
    }
    if (!tc) errors.push('no train on the map');
    else {
      // in sight means explored too, as in the sim; the train is tappable wherever it is drawn
      for (let dy = -6; dy <= 6; dy++)
        for (let dx = -6; dx <= 6; dx++) {
          const t = (Math.floor(tc.y / 1000) + dy) * gw.map.w + Math.floor(tc.x / 1000) + dx;
          gw.vision.vis[t] = gw.vision.seen[t] = 1;
        }
      gw.vision.version++;
      Object.assign(w.graybox.rig.target, { x: tc.x / 1000, z: tc.y / 1000, pitch: 1.5, dist: 40 });
      Object.assign(w.graybox.rig.current, { x: tc.x / 1000, z: tc.y / 1000, pitch: 1.5, dist: 40 });
      await sleep(120);
      let tspot = null;
      for (let sy = 150; sy < 750 && !tspot; sy += 5)
        // not where an agent stands on screen too: a tap there picks the agent first
        for (let sx = 150; sx < 950 && !tspot; sx += 5) if (w.graybox.trainUnder(sx, sy) && w.graybox.pickAgent(sx, sy, 48) === null) tspot = [sx, sy];
      if (!tspot) errors.push('could not find the train on screen');
      else {
        ptr('pointerdown', canvas, tspot[0], tspot[1], { id: 46 }); ptr('pointerup', canvas, tspot[0], tspot[1], { id: 46 });
        const bc = gw.log[gw.log.length - 1];
        st.boardCmd = [bc.t, bc.station, bc.lane, (bc.ids ?? []).length];
        if (bc.t !== 'board') errors.push('tapping a train did not send the squad to board: ' + bc.t);
        // put one aboard by hand and check the button
        ag5[0].ride = -1;
        await sleep(80);
        const eb = w.document.getElementById('exitBtn');
        st.getOff = eb.hidden ? '' : eb.textContent;
        if (eb.textContent !== 'Get off') errors.push('no Get off button for a train rider');
        ag5[0].ride = 0;
      }
    }
  }
  st.ghosts = w.graybox.ghosts;
  if (typeof st.ghosts !== 'number') errors.push('see-through buildings are not wired');
  // lifting the fog fades the newly seen buildings in rather than popping them
  {
    const gv = w.graybox.world.vision;
    const before = w.graybox.ghosts;
    for (let i = 0; i < gv.seen.length; i++) gv.seen[i] = 1;
    gv.version++;
    await sleep(80);
    const during = w.graybox.ghosts;
    await sleep(1000);
    st.reveal = [before, during, w.graybox.ghosts];
    if (!(during > before + 10)) errors.push('buildings did not fade in as the fog lifted: ' + st.reveal);
    if (!(w.graybox.ghosts < during)) errors.push('revealed buildings did not finish fading in: ' + st.reveal);
  }
}
console.log(JSON.stringify(st));
if (st.events < 5) errors.push('test events were not made (N key and settings buttons)');
if (st.echoes < 1) errors.push('no heard-only event to draw as an echo');
if (st.explored < 100) errors.push('fog of war revealed nothing');
if (st.hostiles < 4) errors.push('no hostile squads were placed');
if (st.stances < 2) errors.push('stance buttons or K did not set a stance');
if (st.attacks < 1) errors.push('attack order was not issued');
if (st.police < 3) errors.push('a due police report did not bring a squad');
if (!st.policeToggle) errors.push('no police setting');
if (w.document.getElementById('sFog').value !== 'explored') errors.push('fog of war does not default to Explored: ' + w.document.getElementById('sFog').value);
if (st.badges && !st.stems) errors.push('agent numbers float with no line down to their agent');
if (!st.wanted) errors.push('WANTED button did not show for a wanted agent');
if (st.subgroupSel !== 2) errors.push('tapping an agent in a subgroup did not select the pair');
if (st.views.join() !== 'true,true') errors.push(`camera bookmark F2 did not save and come back (or the V1 buttons are back): ${st.views}`);
if (st.chipDrag.join() !== '1,true,true,true') errors.push(`dragging an agent's button onto the map misbehaved: ${st.chipDrag}`);
if (st.groupBar.join() !== '1,2,1,2') errors.push(`subgroup bar or Alt keys misbehaved: ${st.groupBar}`);
if (st.pickupCmds < 1) errors.push('pickup order was not issued');
if (st.pickups < 1) errors.push('walking over a weapon did not pick it up');
if (!st.chipWeapon) errors.push('agent chips do not show the weapon in hand');
if (st.stanceRow !== 1) errors.push('stance buttons do not show the current stance');
// rooftops: a tap on an accessible roof lands on its top, and an order there takes agents up
{
  const gw = w.graybox.world;
  const m = gw.map;
  const r = w.graybox.rig;
  const roof = { roofs: m.roofs ? m.roofs.length : 0 };
  if (roof.roofs) {
    const rid = 1;
    let t = -1;
    // a stair flight's treads carry the roof id too, but stand lower: take a tile at the roof's own height
    for (let i = 0; i < m.w * m.h; i++) if (m.roof[i] === rid && (!m.level || m.level[i] === m.roofs[rid - 1].height)) { t = i; break; }
    const tx = t % m.w, ty = Math.floor(t / m.w);
    const H = m.roofs[rid - 1].height / 10;
    // look straight down at the roof from close in
    Object.assign(r.current, { x: tx + 0.5, z: ty + 0.5, pitch: 1.5, dist: 30 });
    Object.assign(r.target, r.current);
    r.apply();
    const p = r.project(tx + 0.5, H, ty + 0.5);
    const hit = w.graybox.orderAt(p.x, p.y);
    roof.hitY = hit ? +hit.y.toFixed(2) : null;
    roof.H = H;
    roof.onRoof = hit ? m.roof[Math.floor(hit.z) * m.w + Math.floor(hit.x)] === rid : false;
  }
  // posted lookouts, living or not: a lookout can fall in the earlier fighting, and the smoke runs on real time
  roof.lookouts = gw.units.filter((u) => u.post).length;
  roof.lookoutToggle = !!w.document.getElementById('sLookouts');
  console.log(JSON.stringify(roof));
  // the city is random and a few have no tall roof near any gang (about 1 in 60): placement itself is covered by test/sim.test.ts
  if (roof.lookouts < 1) console.log('note: this random city has no rooftop lookouts');
// districts and landmarks: the place under the view shows under the minimap
{
  const gm = w.graybox.world.map;
  const place = w.document.getElementById('place').textContent;
  console.log(JSON.stringify({ place, districts: gm.districts ? new Set(gm.districts).size : 0, landmarks: (gm.landmarks ?? []).length }));
  if (!/^(Downtown|Housing blocks|Market|Industrial)/.test(place)) errors.push(`no place name under the minimap: "${place}"`);
  if (!gm.landmarks || gm.landmarks.length < 1) errors.push('the default city has no landmarks');
}
  if (!roof.lookoutToggle) errors.push('no lookouts setting');
  if (roof.roofs < 5) errors.push('the city has no accessible roofs');
  else if (!roof.onRoof || Math.abs(roof.hitY - roof.H) > 0.01) errors.push('a tap on a roof did not land on its top');
}
// squad: the default city fields four built agents, and the squad sheet edits their kit
{
  const gw = w.graybox.world;
  const ag = gw.units.filter((u) => u.kind === 0);
  const sq = { built: ag.filter((u) => u.build >= 0).length, hpKinds: new Set(ag.map((u) => u.maxHp)).size };
  w.document.getElementById('squadBtn').click();
  sq.open = w.document.getElementById('squadSheet').classList.contains('open');
  sq.cards = w.document.querySelectorAll('#squadCards .agentCard').length;
  const kitBtns = () => [...w.document.querySelectorAll('#squadCards .agentCard')[0].querySelectorAll('.kitRow button')];
  const before = kitBtns().filter((b) => b.classList.contains('on')).length;
  const off = kitBtns().find((b) => !b.classList.contains('on') && !b.disabled);
  if (off) off.click();
  sq.packed = kitBtns().filter((b) => b.classList.contains('on')).length - before;
  sq.disabled = kitBtns().some((b) => b.disabled);
  w.document.getElementById('squadResetBtn').click();
  w.document.getElementById('squadApplyBtn').click();
  sq.closed = !w.document.getElementById('squadSheet').classList.contains('open');
  console.log(JSON.stringify(sq));
  if (sq.built < 4) errors.push('default city agents have no builds');
  if (sq.hpKinds < 2) errors.push('agent builds do not change toughness');
  if (!sq.open || sq.cards < 4) errors.push('squad sheet did not open with four agents');
  if (sq.packed !== 1) errors.push('tapping a weapon on the squad sheet did not pack it');
  if (!sq.closed) errors.push('restarting with the squad did not close the sheet');
}
// mission: objective bar, target down opens extraction, all agents there wins
{
  const gw = w.graybox.world;
  const ms = gw.mission;
  const bar = w.document.getElementById('objective');
  const mission = { has: !!ms, bar: bar.style.display !== 'none', text0: w.document.getElementById('objText').textContent };
  if (ms) {
    mission.ping = w.graybox.mini.activePings().map((p) => p.color).join();
    w.document.getElementById('objective').click();
    key('m', 'KeyM');
    if (w.graybox.paused) key('p', 'KeyP');
    // the deed, whichever kind this city's mission is (eliminate, escort, rescue, sabotage)
    mission.kind = ms.kind;
    if (ms.kind === 0) gw.units.find((u) => u.id === ms.target).hp = 0;
    if (ms.kind === 2) {
      const hostage = gw.units.find((u) => u.id === ms.ward);
      const agent = gw.units.find((u) => u.kind === 0 && u.hp > 0);
      agent.x = hostage.x + 500; agent.y = hostage.y; agent.layer = 0; agent.path = []; agent.moving = false;
    }
    if (ms.kind === 3) gw.vehicles.find((v) => v.id === ms.car).wreck = 1;
    await sleep(400);
    mission.text1 = w.document.getElementById('objText').textContent;
    mission.ping2 = w.graybox.mini.activePings().map((p) => p.color).join();
    for (const u of gw.units) if ((u.kind === 0 || u.id === ms.ward) && u.hp > 0) { u.x = ms.ex; u.y = ms.ey; u.path = []; u.moving = false; u.legs = []; u.layer = 0; }
    await sleep(400);
    mission.state = ms.state;
    mission.result = w.document.getElementById('resultSheet').classList.contains('open');
    mission.title = w.document.getElementById('resultTitle').textContent;
  }
  console.log(JSON.stringify(mission));
  if (!mission.has) errors.push('no mission in the default city');
  const lines = [['Eliminate the target', 'Get every agent to extraction'], ['Escort the client to extraction', 'Escort the client to extraction'], ['Free the hostage', 'Bring the hostage to extraction'], ['Destroy the marked vehicle', 'Get every agent to extraction']][mission.kind ?? 0];
  // (an escort starts with extraction open)
  if (ms && mission.ping !== (mission.kind === 1 ? '#40ff9a' : '#ffc640')) errors.push('the minimap does not ping the objective: ' + mission.ping);
  if (ms && mission.ping2 !== '#40ff9a') errors.push('the minimap does not ping extraction once the deed is done: ' + mission.ping2);
  else {
    if (!mission.bar || mission.text0 !== lines[0]) errors.push('objective bar did not show the objective: ' + mission.text0);
    if (mission.text1 !== lines[1]) errors.push('the deed did not open extraction: ' + mission.text1);
    if (mission.state !== 2 || !mission.result || mission.title !== 'Mission complete') errors.push('reaching extraction did not win and show the result');
  }
}
// hold: select all, Hold freezes them, Release lets go
{
  const d = w.document;
  key('0', 'Digit0');
  d.getElementById('holdBtn').click();
  const gw = w.graybox.world;
  const ag = gw.units.filter((u) => u.kind === 0 && u.hp > 0);
  const held = ag.every((u) => u.hold === 1);
  const label = d.getElementById('holdBtn').textContent;
  d.getElementById('holdBtn').click();
  const freed = ag.every((u) => u.hold === 0);
  console.log(JSON.stringify({ held, label, freed }));
  if (!held || label !== 'Release' || !freed) errors.push('Hold button did not hold and release the squad');
}
// grenades: plain X is still the Wedge formation; Shift+X arms a frag, Shift+C a smoke
// grenade, Shift+V a flashbang, and the next click on the map uses it up (armed or not, it never moves the squad)
{
  const d = w.document;
  key('0', 'Digit0');
  const frag = d.getElementById('fragBtn');
  const smoke = d.getElementById('smokeBtn');
  key('x', 'KeyX');
  const plainArms = frag.classList.contains('on');
  key('X', 'KeyX', { shift: true });
  const fragArmed = frag.classList.contains('on');
  key('C', 'KeyC', { shift: true });
  const smokeArmed = smoke.classList.contains('on') && !frag.classList.contains('on');
  const flash = d.getElementById('flashBtn');
  key('V', 'KeyV', { shift: true });
  const flashArmed = flash.classList.contains('on') && !smoke.classList.contains('on');
  ptr('pointerdown', canvas, 640, 360); ptr('pointerup', canvas, 640, 360);
  const spent = !flash.classList.contains('on');
  const label = frag.textContent;
  const flashLabel = flash.textContent;
  console.log(JSON.stringify({ grenades: { plainArms, fragArmed, smokeArmed, flashArmed, spent, label, flashLabel } }));
  if (plainArms || !fragArmed || !smokeArmed || !flashArmed || !spent || !/^Frag \d+$/.test(label) || !/^Flash \d+$/.test(flashLabel)) errors.push('grenade keys or buttons did not arm and fire');
  // on touch, a drag with a grenade armed aims it and throws it where let go: it never pans
  key('0', 'Digit0');
  key('C', 'KeyC', { shift: true });
  const rig = w.graybox.rig;
  const before = [rig.target.x, rig.target.z];
  const t = { type: 'touch', id: 7 };
  ptr('pointerdown', canvas, 600, 360, t);
  for (let i = 1; i <= 6; i++) ptr('pointermove', canvas, 600 + i * 15, 360 + i * 5, t);
  ptr('pointerup', canvas, 690, 390, t);
  const aim = { thrown: !smoke.classList.contains('on'), panned: rig.target.x !== before[0] || rig.target.z !== before[1] };
  console.log(JSON.stringify({ touchAim: aim }));
  if (!aim.thrown || aim.panned) errors.push('touch drag with a grenade armed: ' + JSON.stringify(aim));
}
// pick-up list: tapping guns on the ground lists everything at that spot; tapping one
// sends an agent for it, and Pick up all sends one agent for everything that fits
{
  const d = w.document;
  const gw = w.graybox.world;
  const a = gw.units.find((u) => u.kind === 0 && u.hp > 0 && !u.ride);
  const body = gw.units.find((u) => u.kind !== 0 && u.hp > 0);
  body.hp = 0;
  body.x = a.x + 3000;
  body.y = a.y;
  for (const k of [0, 2, 3]) gw.drops.push({ id: gw.nextDrop++, from: body.id, weapon: k, ammo: 5, x: body.x, y: body.y, tick: gw.tick });
  // a loose gun a metre off belongs to the same spot
  gw.drops.push({ id: gw.nextDrop++, from: 0, weapon: 1, ammo: 5, x: body.x + 1000, y: body.y, tick: gw.tick });
  // the list only offers guns on ground the squad has seen; where the agent
  // stands by now depends on timing, so mark the spot explored rather than
  // count on it (this check failed now and then with 3 of the 4 listed)
  for (const x of [body.x, body.x + 1000]) gw.vision.seen[Math.floor(body.y / 1000) * gw.map.w + Math.floor(x / 1000)] = 1;
  // two agents selected, the first with no free slot: the second must take the guns
  const other = gw.units.find((u) => u.kind === 0 && u.hp > 0 && !u.ride && u.id !== a.id);
  const savedKit = [...a.inv];
  a.inv = [0, 1, 2, 3];
  w.graybox.selected.clear();
  w.graybox.selected.add(a.id);
  if (other) w.graybox.selected.add(other.id);
  const list = w.graybox.lootAtSpot(body.x / 1000, body.y / 1000);
  // the guns the list offers are also drawn on the ground
  await sleep(120);
  const drawn = w.graybox.dropsShown;
  w.graybox.openLoot(list);
  const open = d.getElementById('lootSheet').classList.contains('open');
  const rows = d.querySelectorAll('#lootList .lootRow').length;
  const allLabel = d.getElementById('lootAllBtn').textContent;
  // one tap on a weapon sends an agent for just that one
  const firstRow = d.querySelector('#lootList .lootRow:not(:disabled)');
  const oneId = firstRow ? Number(firstRow.dataset.drop) : -1;
  firstRow?.click();
  const oneCmd = gw.log[gw.log.length - 1];
  const oneSent = oneCmd.t === 'loot' && oneCmd.drops.length === 1 && oneCmd.drops[0] === oneId && oneCmd.ids[0] !== a.id;
  const closedAfterOne = !d.getElementById('lootSheet').classList.contains('open');
  // Pick up all sends one agent for everything that fits
  w.graybox.openLoot(list);
  const logBefore = gw.log.length;
  d.getElementById('lootAllBtn').click();
  const allCmds = gw.log.slice(logBefore).filter((c) => c.t === 'loot');
  const allSent = allCmds.reduce((n, c) => n + c.drops.length, 0);
  const fullAgentSent = allCmds.some((c) => c.ids[0] === a.id);
  a.inv = savedKit;
  const closed = !d.getElementById('lootSheet').classList.contains('open');
  console.log(JSON.stringify({ loot: { open, rows, allLabel, oneSent, closedAfterOne, allSent, fullAgentSent, closed, drawn } }));
  if (list.length !== 4 || !open || rows !== 4) errors.push('tapping guns on the ground did not list the four at that spot: ' + list.length + ' ' + rows);
  if (drawn < list.length) errors.push('weapons at a spot were not drawn on the ground: ' + drawn + ' of ' + list.length);
  if (!oneSent || !closedAfterOne) errors.push('tapping a weapon in the list did not send an agent for it');
  if (allSent < 1 || !closed) errors.push('Pick up all did not send an agent');
  if (fullAgentSent) errors.push('Pick up all sent the agent with no free slot');
  gw.drops.length = 0;
  for (const u of gw.units) {
    u.pickup = 0;
    u.loot = [];
  }
}
// tuning sheet: opens from Settings, tabs by actor, an edit is saved and takes effect, reset clears it
{
  const d = w.document;
  d.getElementById('setBtn').click();
  d.getElementById('tuneOpenBtn').click();
  const tune = { open: d.getElementById('tuneSheet').classList.contains('open'), tabs: d.querySelectorAll('#tuneTabs button').length, rows: d.querySelectorAll('#tuneBody .tuneRow').length };
  const inp = d.getElementById('tune-AWARE.know');
  if (inp) {
    inp.value = '0.8' === inp.value ? '0.7' : '700';
    inp.dispatchEvent(new w.Event('change'));
    tune.saved = JSON.parse(w.localStorage.getItem('graybox-tactics.tuning.v1') || '{}')['AWARE.know'];
    tune.changed = inp.closest('.tuneRow').classList.contains('changed');
    tune.button = d.getElementById('tuneOpenBtn').textContent;
  }
  // presets: Hard changes values, Built-in puts them all back
  d.querySelector('.presetBtn[data-preset="hard"]').click();
  tune.hard = Object.keys(JSON.parse(w.localStorage.getItem('graybox-tactics.tuning.v1') || '{}')).length;
  d.querySelector('.presetBtn[data-preset="builtin"]').click();
  tune.builtin = Object.keys(JSON.parse(w.localStorage.getItem('graybox-tactics.tuning.v1') || '{}')).length;
  d.querySelectorAll('#tuneTabs button')[5].click();
  tune.weaponRows = d.querySelectorAll('#tuneBody .tuneRow').length;
  d.getElementById('tuneResetAll').click();
  tune.cleared = w.localStorage.getItem('graybox-tactics.tuning.v1') === null;
  d.getElementById('tuneSheet').querySelector('[data-close]').click();
  console.log(JSON.stringify(tune));
  if (!tune.open || tune.tabs !== 6 || tune.rows < 10) errors.push('tuning sheet did not open with its tabs and rows');
  if (tune.saved !== 700 || !tune.changed) errors.push('a tuning edit was not saved or marked: ' + JSON.stringify(tune));
  if (tune.weaponRows < 40) errors.push('weapons tab is missing rows');
  if (!tune.cleared) errors.push('Reset all did not clear the saved tuning');
  if (!(tune.hard > 5) || tune.builtin !== 0) errors.push('tuning presets did not apply or reset: ' + JSON.stringify(tune));
}
// eyes on: an agent's eye shows its view, a second tap hides it; each agent's view
// goes on and off on its own, so two can be open at once
{
  const d = w.document;
  const eyes = [...d.querySelectorAll('.eyeBtn')];
  const views = () => [...d.querySelectorAll('.eyesOn')];
  const viewOf = (i) => views().find((v) => v.dataset.id === eyes[i].dataset.id);
  const ey = { buttons: eyes.length, chips: d.querySelectorAll('#squadRow .agentChip').length };
  // earlier checks tap every button, eyes included: start with every view closed
  eyes.filter((e) => e.classList.contains('on')).forEach((e) => e.click());
  ey.closedFirst = views().length === 0;
  eyes[0].click();
  const i0 = w.__insets ?? 0;
  await sleep(300);
  ey.on = views().length === 1 && !!viewOf(0) && eyes[0].classList.contains('on');
  ey.drawn = (w.__insets ?? 0) - i0;
  eyes[1].click();
  await sleep(300);
  ey.both = views().length === 2 && eyes[0].classList.contains('on') && eyes[1].classList.contains('on');
  ey.stacked = !!viewOf(0)?.style.top && parseFloat(viewOf(1).style.top) > parseFloat(viewOf(0).style.top);
  // drag the second, size it from its corner, double-tap it back (kept in localStorage per squad slot)
  const kept = () => JSON.parse(w.localStorage.getItem('graybox-tactics.eyesOn.v2') || '{}')['2'] ?? null;
  const frame = () => viewOf(1);
  ptr('pointerdown', frame(), 500, 300); ptr('pointermove', frame(), 400, 350); ptr('pointerup', frame(), 400, 350);
  await sleep(600);
  const grip = frame().querySelector('.eyeGrip');
  ptr('pointerdown', grip, 700, 500); ptr('pointermove', grip, 600, 450); ptr('pointerup', grip, 600, 450);
  ey.dragged = kept();
  await sleep(100);
  ey.placedStyle = frame().style.width;
  ptr('pointerdown', frame(), 500, 300); ptr('pointerup', frame(), 500, 300);
  ptr('pointerdown', frame(), 500, 300); ptr('pointerup', frame(), 500, 300);
  ey.reset = kept() === null;
  eyes[0].click();
  await sleep(100);
  ey.oneLeft = views().length === 1 && !!viewOf(1) && !eyes[0].classList.contains('on');
  eyes[1].click();
  const i1 = w.__insets ?? 0;
  await sleep(300);
  ey.off = views().length === 0 && !eyes.some((e) => e.classList.contains('on')) && (w.__insets ?? 0) === i1;
  console.log(JSON.stringify(ey));
  if (ey.buttons !== ey.chips || !ey.buttons) errors.push('no eye button above each agent chip: ' + JSON.stringify(ey));
  if (!ey.closedFirst) errors.push('tapping each lit eye did not close every view: ' + JSON.stringify(ey));
  if (!ey.on || !(ey.drawn > 0)) errors.push('an eye tap did not show and draw the agent view: ' + JSON.stringify(ey));
  if (!ey.both || !ey.stacked) errors.push("another agent's eye did not open a second view below the first: " + JSON.stringify(ey));
  if (!ey.oneLeft) errors.push("closing one agent's view closed another: " + JSON.stringify(ey));
  if (!ey.dragged || ey.placedStyle !== `${ey.dragged.w}px`) errors.push('dragging or sizing the view did not move it or keep it: ' + JSON.stringify(ey));
  if (ey.dragged && Math.abs(ey.dragged.w / ey.dragged.h - 320 / 140) > 0.02) errors.push('sizing the view did not keep its shape: ' + JSON.stringify(ey));
  if (!ey.reset) errors.push('a double tap did not put the view back');
  if (!ey.off) errors.push('a second eye tap did not hide the view');
}
// testing ground: place squads by tapping, set postures, step, reset, leave
{
  const d = w.document;
  { const sel = d.getElementById('viewPick'); sel.value = 'range'; sel.dispatchEvent(new w.Event('change')); }
  const g = w.graybox;
  const rg = { show: d.getElementById('range').classList.contains('show') && d.getElementById('viewPick').value === 'range', size: g.world.map.w, paused: g.paused };
  const agent = g.world.units.find((u) => u.kind === 0);
  Object.assign(g.rig.target, { x: agent.x / 1000 + 20, z: agent.y / 1000, pitch: 1.5, dist: 40 });
  Object.assign(g.rig.current, { x: agent.x / 1000 + 20, z: agent.y / 1000, pitch: 1.5, dist: 40 });
  g.rig.update(0.016);
  await sleep(50);
  d.querySelector('[data-place="gang"]').click();
  ptr('pointerdown', canvas, 512, 384); ptr('pointerup', canvas, 512, 384);
  d.querySelector('[data-place="police"]').click();
  ptr('pointerdown', canvas, 400, 300); ptr('pointerup', canvas, 400, 300);
  d.querySelector('[data-posture="0:2"]').click();
  d.querySelector('[data-posture="1:0"]').click();
  const kinds = (k) => g.world.units.filter((u) => u.kind === k).length;
  rg.gang = kinds(2); rg.police = kinds(3); rg.posture = [...g.world.posture];
  const t0 = g.world.tick;
  d.getElementById('rangeStep').click();
  d.getElementById('rangeStep10').click();
  rg.stepped = g.world.tick - t0;
  d.getElementById('rangeReset').click();
  rg.afterReset = [kinds(2), kinds(3), g.world.tick, [...g.world.posture]];
  d.querySelector('[data-clear="gang"]').click();
  rg.cleared = kinds(2);
  rg.count = d.getElementById('rangeCount').textContent;
  d.getElementById('rangeLeave').click();
  rg.left = !d.getElementById('range').classList.contains('show') && g.world.map.w >= 128 && d.getElementById('viewPick').value === 'city';
  console.log(JSON.stringify(rg));
  if (!rg.show || rg.size !== 80 || !rg.paused) errors.push('testing ground did not open: ' + JSON.stringify(rg));
  if (rg.gang !== 4 || rg.police !== 4) errors.push('tapping did not place a gang and a police squad: ' + JSON.stringify(rg));
  if (rg.posture[0] !== 2 || rg.posture[1] !== 0) errors.push('posture buttons did nothing');
  if (rg.stepped !== 11) errors.push('step did not advance 1 and 10 ticks: ' + rg.stepped);
  if (rg.afterReset[0] !== 4 || rg.afterReset[1] !== 4 || rg.afterReset[2] !== 0) errors.push('reset did not rebuild the setup: ' + JSON.stringify(rg.afterReset));
  if (rg.cleared !== 0) errors.push('clear gangs left some');
  if (!rg.left) errors.push('leave did not go back to the city');
}
const problems = [...errors];
if (st.renders < 50) problems.push(`only ${st.renders} frames rendered`);
if (ordersAfterMouse < 2) problems.push('mouse orders were not issued');
if (ordersAfterTouch < ordersAfterMouse + 2) problems.push('touch orders were not issued');
if (!shiftCmd?.queue) problems.push('shift+click did not add a waypoint');
if (routeCmds[0] !== false || routeCmds[1] !== true) problems.push('route mode did not start then extend a route');
console.log(problems.length ? 'FAIL\n' + problems.slice(0, 8).join('\n') : 'OK');
w.close();
process.exit(problems.length ? 1 : 0);
