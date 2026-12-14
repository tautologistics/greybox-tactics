// Client entry: game loop, input (mouse, touch, keyboard) and HUD wiring.
// All game-state changes go through sim commands (issue), so a replay of the
// command log reproduces any session exactly.

import {
  AGENT,
  HOSTILE,
  POLICE,
  MISSION_RUNNING,
  MISSION_EXTRACT,
  MISSION_WON,
  EXTRACT_RADIUS,
  TICK_HZ,
  CIVILIAN,
  FORMATIONS,
  TICK_MS,
  agents,
  createWorld,
  issue,
  makeReplay,
  fitKit,
  type SquadMember,
  planMove,
  slotOffsets,
  step,
  unitById,
  PARKED,
  TRAFFIC,
  DRIVEN,
  type Vehicle,
  type Formation,
  type MoveCmd,
  type MovePlan,
  type World,
  awareness,
  zoneAlarm,
  canCarry,
  wantedLevel,
  enemyRamp,
  loadOf,
  capacityOf,
  type Drop,
  type Unit,
  type Command,
  POSTURES,
  trainState,
  servesLane,
  trainsAt,
  type Mover,
  DISTRICTS,
  LANDMARKS,
  districtAt,
  landmarkAt,
} from '../sim/index.ts';
import { CameraRig, PITCH_ISO, PITCH_MAX, PITCH_MIN } from './camera.ts';
import { ACTORS, PRESETS, TUNABLES, applyChanges, applyPreset, changes, defaultValue, rawValue, resetOne, setShown, shown, stepOf, type Tunable } from './tuning.ts';
import { Minimap } from './minimap.ts';
import { Scene, incidentView, mm, FOG_MODES, type FogMode } from './scene.ts';
import { roofTop, standY } from './height.ts';
import { EVENT_KINDS } from '../content/events.ts';
import { AWARE, CARRY_MAX, STANCES, WEAPONS } from '../content/combat.ts';
import { trafficFor } from '../content/vehicles.ts';
import { SUBGROUPS, SUBGROUP_COLORS } from './groups.ts';
import { Sound, type SirenSrc } from './sound.ts';
import { AGENT_BUILDS, STAT_KEYS, STAT_LABELS, STAT_EFFECT, capacity } from '../content/agents.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

// ------------------------------------------------------------ settings

interface Settings {
  leftMove: boolean;
  paths: boolean;
  ortho: boolean;
  edge: boolean;
  wheelPan: boolean;
  /** Mouse wheel tilts the camera (Ctrl/Cmd + wheel zooms); off: wheel zooms. */
  wheelTilt: boolean;
  /** Scroll up/down tilts the other way round (on by default). */
  invertTilt: boolean;
  /** Scroll left/right turns the other way round (on by default). */
  invertRotate: boolean;
  /** How fog of war is shown (the sim always tracks what the squad has seen). */
  fogMode: FogMode;
  /** Set once saved settings have moved to the Explored fog default. */
  fogDefault2: boolean;
  stats: boolean;
  civs: number;
  /** City size in metres (square). */
  mapSize: number;
  /** Minimap size. */
  miniLarge: boolean;
  incidents: boolean;
  /** Hostiles on the map, in squads of four. */
  hostiles: number;
  police: boolean;
  /** Eliminate a guarded target, then extract. */
  mission: boolean;
  lookouts: boolean;
  /** When a fight starts: pause, drop to quarter speed, or carry on. */
  onContact: 'pause' | 'slow' | 'off';
  /** Fade buildings between the camera and the squad. */
  xray: boolean;
  /** Minimap turns with the camera, centred on the view. */
  miniTurn: boolean;
  /** Cars driving the streets: none, some, or busy (twice as many). */
  traffic: 0 | 1 | 2;
  /** Gang squads holding a guarded hideout. */
  hideouts: number;
  /** Agents pick up any gun they walk over (off: only what you send them for). */
  autoPickup: boolean;
  /** Police and gang backup drive in by car. */
  arrivals: boolean;
  /** Fire engines and ambulances come out. */
  ems: boolean;
  /** Corrupt police: cops side with the gangs against the agents. */
  corrupt: boolean;
  /** Sound cues on, and how loud (0-100). */
  sound: boolean;
  volume: number;
  /** The squad for the next city: a build and the weapons it packs (first = in hand). */
  squad: SquadMember[];
  seed: number;
  /** Campaign mission number: sets how strong enemies are (ENEMY_RAMP). */
  level: number;
}
function defaultSquad(): SquadMember[] {
  return AGENT_BUILDS.map((b, i) => ({ build: i, kit: [...b.kit] }));
}
const DEFAULTS: Settings = {
  leftMove: true,
  paths: true,
  ortho: false,
  edge: false,
  wheelPan: false,
  wheelTilt: true,
  invertTilt: true,
  invertRotate: true,
  fogMode: 'explored',
  fogDefault2: true,
  stats: false,
  civs: 60,
  mapSize: 192,
  miniLarge: true,
  incidents: true,
  hostiles: 8,
  police: true,
  mission: true,
  lookouts: true,
  onContact: 'off',
  xray: true,
  miniTurn: true,
  traffic: 1,
  hideouts: 2,
  autoPickup: true,
  arrivals: true,
  ems: true,
  corrupt: false,
  sound: true,
  volume: 70,
  squad: defaultSquad(),
  seed: 1,
  level: 1,
};
const KEY = 'graybox-tactics.settings.v1';
function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const got = JSON.parse(raw);
      // the default fog became Explored (Dec 2026): settings saved before then move to it once
      if (!got.fogDefault2) {
        got.fogMode = 'explored';
        got.fogDefault2 = true;
      }
      return { ...DEFAULTS, ...got };
    }
  } catch {
    /* storage may be unavailable */
  }
  return { ...DEFAULTS };
}
function saveSettings(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* ignore */
  }
}
const settings = loadSettings();

// ------------------------------------------------------------ tuning

const TUNE_KEY = 'graybox-tactics.tuning.v1';
function loadTuning(): void {
  try {
    const raw = localStorage.getItem(TUNE_KEY);
    if (raw) applyChanges(JSON.parse(raw));
  } catch {
    /* storage may be unavailable, or the saved values unreadable */
  }
}
function saveTuning(): void {
  try {
    const c = changes();
    if (Object.keys(c).length) localStorage.setItem(TUNE_KEY, JSON.stringify(c));
    else localStorage.removeItem(TUNE_KEY);
  } catch {
    /* ignore */
  }
}
loadTuning();

// ------------------------------------------------------------ state

const SPACINGS = [1000, 1500, 2200];
const SPACING_NAMES = ['Tight', 'Normal', 'Loose'];
const SPEEDS = [0.25, 0.5, 1, 2];
const MAX_AGENTS = 12;

let world: World;
let prev = new Float64Array(0);
const selected = new Set<number>();
let formation: Formation = 'wedge';
let spacingIdx = 1;
let together = true;
/** Stance shown on the buttons (the selection's, or the last one set). */
let stance = 1;
let speed = 1;
let paused = false;
let acc = 0;
let follow = false;
let boxArmed = false;
/** Touch route mode: the first tap starts a new route, later taps add waypoints. */
let routeArmed = false;
/** The next point sent becomes a hold point (one-shot); holdMod: Ctrl+Shift on the click. */
let holdPtArmed = false;
/** Spacing set by the length of a facing drag (null: the Spacing setting). */
let facingSpacing: number | null = null;
/** A finger or mouse is down on the minimap. */
let miniHeld = false;
let holdMod = false;
let routeFresh = false;
let previewHold = 0;
let lastPlan: MovePlan | null = null;
const seenIncidents = new Set<number>();
/** Units already reported as down. */
const downSeen = new Set<number>();
const carried = new Map<number, number>();
let pickups = 0;
let squadsSeen = 0;
let tickCost = 0;
let fps = 60;
const history: { x: number; z: number; yaw: number; pitch: number; dist: number }[] = [];
/** Camera bookmarks for this city: V1-V3 (F2-F4 jump, Shift+F2-F4 save). */
type View = { x: number; z: number; yaw: number; pitch: number; dist: number };
let views: (View | null)[] = [null, null, null];

const canvas = $<HTMLCanvasElement>('view');
const scene = new Scene(canvas);
const rig = new CameraRig(64, 64);
const sound = new Sound();
let lastShotHeard = -1;
const incidentsHeard = new Set<number>();
sound.setVolume(settings.volume / 100);
sound.setEnabled(settings.sound);
// browsers allow sound only once the page has been touched
for (const ev of ['pointerdown', 'keydown'] as const) window.addEventListener(ev, () => sound.unlock(), { capture: true });
const mini = new Minimap($<HTMLCanvasElement>('mini'));

/** Testing ground: a small empty block, and what's been placed or set there (replayed on Reset). */
let rangeMode = false;
let rangeSetup: Command[] = [];
let rangeArm: 'gang' | 'police' | 'civ' | 'car' | 'copcar' | null = null;

function newWorld(seed: number): void {
  if (rangeMode) newRange(seed);
  else world = createWorld({ seed, squad: settings.squad, civilians: settings.civs, incidents: settings.incidents, size: settings.mapSize, hostiles: settings.hostiles, police: settings.police, mission: settings.mission, level: settings.level, lookouts: settings.lookouts, hideouts: settings.hideouts, autoPickup: settings.autoPickup, arrivals: settings.arrivals, ems: settings.ems, corrupt: settings.corrupt, traffic: settings.traffic ? trafficFor(settings.mapSize) * settings.traffic : 0 });
  $('range').classList.toggle('show', rangeMode);
  downSeen.clear();
  lastShotHeard = -1;
  incidentsHeard.clear();
  lastHurtSeen = -1;
  lastFightTick = -100000;
  missionSeen = world.mission ? world.mission.state : -1;
  $('resultSheet').classList.remove('open');
  carried.clear();
  squadsSeen = 0;
  snapshotPrev();
  acc = 0;
  seenIncidents.clear();
  scene.setWorld(world);
  mini.setWorld(world);
  const m = world.map;
  rig.bounds = { minX: 0, maxX: m.w, minZ: 0, maxZ: m.h };
  const sx = m.spawnX + 0.5;
  const sz = m.spawnY + 0.5;
  rig.t.x = rig.c.x = sx;
  rig.t.z = rig.c.z = sz;
  history.length = 0;
  views = [null, null, null];
  document.querySelectorAll('.viewBtn').forEach((b) => b.classList.remove('set'));
  subgroup.clear();
  selected.clear();
  for (const a of agents(world)) selected.add(a.id);
  follow = false;
  buildSquadChips();
  refreshButtons();
  updateObjective();
  if (world.mission) toast(`Mission ${world.opts.level}: eliminate the target (gold ring), then get every agent to the green beacon. M or the objective bar jumps there.`, 6000);
}

function newRange(seed: number): void {
  world = createWorld({ seed, squad: settings.squad, civilians: 0, incidents: false, size: 80, hostiles: 0, police: true, dispatch: false, rail: true, mission: false, level: settings.level, lookouts: false, hideouts: 0, autoPickup: settings.autoPickup, arrivals: false, ems: false, corrupt: settings.corrupt, traffic: 0 });
  for (const c of rangeSetup) issue(world, { ...c });
  rangeArm = null;
  syncRange();
}

/** Do a testing-ground order now, and keep it for Reset. */
function rangeDo(c: Command): void {
  rangeSetup.push(c);
  issue(world, { ...c });
  snapshotPrev();
  scene.rebuildUnits();
  syncRange();
}

function syncRange(): void {
  if (!rangeMode) return;
  document.querySelectorAll<HTMLButtonElement>('[data-place]').forEach((b) => b.classList.toggle('on', b.dataset.place === rangeArm));
  document.querySelectorAll<HTMLButtonElement>('[data-posture]').forEach((b) => {
    const [side, lv] = b.dataset.posture!.split(':').map(Number);
    b.classList.toggle('on', world.posture[side] === lv);
  });
  $('rangeCorrupt').classList.toggle('on', world.opts.corrupt);
  $('rangeLv').textContent = `Mission ${world.opts.level}`;
  $('rangePause').textContent = paused ? '▶' : '❚❚';
  $('rangePause').classList.toggle('on', paused);
  const n = (k: number): number => world.units.filter((u) => u.kind === k && u.hp > 0).length;
  const cars = world.vehicles.filter((v) => v.mode === TRAFFIC && v.role === 0).length;
  const copCars = world.vehicles.filter((v) => v.role === 1 && !v.wreck).length;
  $('rangeCount').textContent = `Agents ${n(AGENT)} · gang ${n(HOSTILE)} · police ${n(POLICE)} · police cars ${copCars} · civilians ${n(CIVILIAN)} · cars ${cars}`;
}

function enterRange(on: boolean): void {
  rangeMode = on;
  rangeArm = null;
  closeSheets();
  newWorld(on ? world.opts.seed : settings.seed);
  if (on) {
    setPaused(true);
    toast('Testing ground: pick Gang, Police, Civilians or Car, then tap the map to place them. Set how each side behaves below.', 6000);
  } else toast(`City ${settings.seed}`);
}

for (const [side, id] of [[0, 'gangPosture'], [1, 'policePosture']] as const) {
  const row = $(id);
  POSTURES[side].forEach((name, lv) => {
    const b = document.createElement('button');
    b.textContent = name;
    b.dataset.posture = `${side}:${lv}`;
    b.title =
      side === 0
        ? ['Gangs never start a fight; they answer only when shot at', 'Gangs behave as in the city', 'Every gang squad goes after the nearest agent'][lv]
        : ['No squads are called in, and officers act only when shot at', 'Police behave as in the city', 'Officers fire on any agent or gang member they see, and go after the agents'][lv];
    b.addEventListener('click', () => rangeDo({ t: 'posture', side, level: lv }));
    row.appendChild(b);
  });
}
document.querySelectorAll<HTMLButtonElement>('[data-place]').forEach((b) =>
  b.addEventListener('click', () => {
    const what = b.dataset.place as 'gang' | 'police' | 'civ' | 'car' | 'copcar';
    rangeArm = rangeArm === what ? null : what;
    syncRange();
    if (rangeArm) toast('Tap the map to place');
  }),
);
document.querySelectorAll<HTMLButtonElement>('[data-clear]').forEach((b) =>
  b.addEventListener('click', () => rangeDo({ t: 'clear', what: b.dataset.clear as 'gang' | 'police' | 'civ' | 'car' })),
);
function rangeSteps(n: number): void {
  if (!paused) setPaused(true);
  for (let i = 0; i < n; i++) {
    snapshotPrev();
    step(world);
  }
  acc = 0;
  syncRange();
}
$('rangePause').addEventListener('click', () => {
  setPaused(!paused);
  syncRange();
});
$('rangeStep').addEventListener('click', () => rangeSteps(1));
$('rangeStep10').addEventListener('click', () => rangeSteps(10));
$('rangeReset').addEventListener('click', () => {
  newWorld(world.opts.seed);
  toast('Reset to how you set it up');
});
$('rangeEmpty').addEventListener('click', () => {
  rangeSetup = [];
  newWorld(world.opts.seed);
  toast('Empty testing ground');
});
for (const [id, d] of [['rangeLvDown', -1], ['rangeLvUp', 1]] as const) {
  $(id).addEventListener('click', () => {
    settings.level = Math.max(1, Math.min(99, settings.level + d));
    saveSettings();
    newWorld(world.opts.seed);
    const r = enemyRamp(world);
    toast(`Enemies as in mission ${settings.level}: toughness ${r.toughness}%, damage ${r.damage}%`);
  });
}
$('rangeCorrupt').addEventListener('click', () => {
  settings.corrupt = !settings.corrupt;
  saveSettings();
  newWorld(world.opts.seed);
  toast(settings.corrupt ? 'Corrupt police: cops side with the gangs against your agents' : 'Honest police: cops and gangs fight once guns are out');
});
$('rangeTune').addEventListener('click', () => openSheet('tuneSheet'));
$('rangeLeave').addEventListener('click', () => enterRange(false));
$('rangeMin').addEventListener('click', () => {
  const min = $('range').classList.toggle('min');
  $('rangeMin').textContent = min ? '▸' : '▾';
});
$('rangeOpenBtn').addEventListener('click', () => enterRange(true));

/** In the testing ground with a kind picked: place it at the tapped point. True if it did. */
function rangePlace(x: number, y: number): boolean {
  if (!rangeMode || !rangeArm) return false;
  // gang or police tapped onto a train: aboard it, off at its next stop
  const tr = rangeArm === 'gang' || rangeArm === 'police' ? trainUnder(x, y) : null;
  if (tr) {
    rangeDo({ t: 'place', what: rangeArm, x: Math.round(tr.x), y: Math.round(tr.y), train: tr.lane ?? 0 });
    toast(`${rangeArm === 'gang' ? 'Gang' : 'Police'} aboard that train: they get off at its next stop`);
    return true;
  }
  const g = orderAt(x, y);
  if (!g || !inMap(g.x, g.z)) return true;
  const what = rangeArm;
  const before = world.vehicles.length;
  rangeDo({ t: 'place', what, x: Math.round(g.x * 1000), y: Math.round(g.z * 1000) });
  if (what === 'car' && world.vehicles.length === before) toast('Cars go on an open street, away from other cars');
  if (what === 'copcar') toast(world.vehicles.length === before ? 'No street to drive in on near there' : 'A police car is on its way with four officers; they get out there and stay until cleared');
  return true;
}

// ------------------------------------------------------------ mission

let missionSeen = -1;

/** Where the current objective is, in metres: the target (if in sight, else its post), then extraction. */
function objectiveAt(): [number, number] | null {
  const ms = world.mission;
  if (!ms) return null;
  if (ms.state === MISSION_RUNNING) {
    const t = unitById(world, ms.target);
    const seen = t && (settings.fogMode === 'off' || world.vision.vis[Math.floor(t.y / 1000) * world.map.w + Math.floor(t.x / 1000)]);
    return seen && t ? [mm(t.x), mm(t.y)] : [mm(ms.postX), mm(ms.postY)];
  }
  return [mm(ms.ex), mm(ms.ey)];
}

function jumpToObjective(): void {
  const p = objectiveAt();
  if (!p) return toast('No mission in this city');
  jump(p[0], p[1], Math.min(rig.t.dist, 50));
}

function updateObjective(): void {
  const el = $('objective');
  const ms = world.mission;
  el.style.display = ms ? '' : 'none';
  if (!ms) return;
  const text =
    ms.state === MISSION_RUNNING
      ? 'Eliminate the target'
      : ms.state === MISSION_EXTRACT
        ? 'Get every agent to extraction'
        : ms.state === MISSION_WON
          ? 'Mission complete'
          : 'Mission failed';
  if (el.dataset.t !== text) {
    el.dataset.t = text;
    $('objText').textContent = text;
  }
  el.className = `s${ms.state}`;
  // during extraction, count who is already there
  if (ms.state === MISSION_EXTRACT) {
    const live = agents(world).filter((u) => u.hp > 0);
    const there = live.filter((u) => Math.hypot(u.x - ms.ex, u.y - ms.ey) <= EXTRACT_RADIUS).length;
    $('objCount').textContent = `${there}/${live.length}`;
  } else $('objCount').textContent = '';
}

/** Mission progress toasts and the result screen. */
function watchMission(): void {
  const ms = world.mission;
  if (!ms || ms.state === missionSeen) return;
  missionSeen = ms.state;
  updateObjective();
  if (ms.state === MISSION_EXTRACT) {
    toast('Target down. Alarm raised. Get every agent to extraction.', 4000);
    return;
  }
  if (ms.state < MISSION_WON) return;
  const won = ms.state === MISSION_WON;
  const live = agents(world).filter((u) => u.hp > 0).length;
  const secs = Math.floor(ms.endTick / TICK_HZ);
  $('resultTitle').textContent = won ? 'Mission complete' : 'Mission failed';
  const lv = world.opts.level;
  $('resultLine').textContent = won
    ? `Mission ${lv}: target eliminated and ${live} of ${agents(world).length} agents extracted in ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}. Enemies get tougher next mission.`
    : `Mission ${lv}: every agent is down.`;
  $('nextCityBtn').textContent = won ? `Mission ${lv + 1}` : 'New city';
  $('nextCityBtn').dataset.won = won ? '1' : '';
  $('resultSheet').classList.add('open');
  if (!paused) setPaused(true);
}

let prevCars = new Float64Array(0);
function snapshotPrev(): void {
  const n = world.units.length;
  if (prev.length !== n * 2) prev = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) {
    prev[i * 2] = world.units[i].x;
    prev[i * 2 + 1] = world.units[i].y;
  }
  const c = world.vehicles.length;
  if (prevCars.length !== c * 2) prevCars = new Float64Array(c * 2);
  for (let i = 0; i < c; i++) {
    prevCars[i * 2] = world.vehicles[i].x;
    prevCars[i * 2 + 1] = world.vehicles[i].y;
  }
}

// ------------------------------------------------------------ helpers

function toast(msg: string, ms = 2200): void {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout((toast as unknown as { h: number }).h);
  (toast as unknown as { h: number }).h = window.setTimeout(() => t.classList.remove('show'), ms);
}

function pushHistory(): void {
  const t = rig.t;
  const last = history[history.length - 1];
  if (last && Math.hypot(last.x - t.x, last.z - t.z) < 2) return;
  history.push({ x: t.x, z: t.z, yaw: t.yaw, pitch: t.pitch, dist: t.dist });
  if (history.length > 20) history.shift();
}

/** The WANTED button: shown while any agent is wanted and police are on. */
let lastLevel = 0;
let lastWord = -100000;
function updateWanted(): void {
  if (world.wordAt > lastWord && world.wordAt >= world.tick - 20) {
    toast(`Word is out: ${world.wordN} more gang${world.wordN > 1 ? 's' : ''} know${world.wordN > 1 ? '' : 's'} your faces.`, 3500);
  }
  lastWord = world.wordAt;
  const btn = $('wantedBtn');
  let left = 0;
  const live = new Set<number>();
  for (const u of world.units) {
    if (u.kind !== AGENT || u.hp <= 0) continue;
    if (u.wanted > world.tick) {
      left = Math.max(left, u.wanted - world.tick);
      live.add(u.id);
    }
  }
  const lv = wantedLevel(world);
  const on = world.opts.police && (left > 0 || lv > 0);
  btn.style.display = on ? '' : 'none';
  if (lv > lastLevel && lv >= 2) toast(['', '', 'Wanted level 2: bigger police squads with SMGs, and more on the way.', 'Wanted level 3: armoured squads with rifles keep coming.', 'Wanted level 4: the city is throwing everything at you.'][lv], 4000);
  lastLevel = lv;
  if (on) {
    $('wantedStars').textContent = '★'.repeat(lv) + '☆'.repeat(4 - lv);
    $('wantedTime').textContent = left > 0 ? `${Math.ceil(left / 20)}s` : 'cooling';
    const engaged = world.units.some((v) => v.kind === POLICE && v.hp > 0 && v.target && live.has(v.target));
    btn.classList.toggle('engaged', engaged);
  }
  document.querySelectorAll<HTMLButtonElement>('#squadRow .agentChip').forEach((b) => {
    b.classList.toggle('wanted', world.opts.police && live.has(Number(b.dataset.id)));
  });
}

/** The awareness button: how alarmed the most alarmed gang is. Hidden while nobody suspects a thing. */
let awareKey = '';
function updateAware(): void {
  const a = awareness(world);
  const btn = $('awareBtn');
  const who = a.police ? 'POLICE ' : '';
  const label = a.level === 3 ? `${who}HUNTED` : a.level === 2 ? `${who}KNOWN ${Math.ceil(a.left / 20)}s` : a.level === 1 ? `${who}SUSPICIOUS` : '';
  const fill = a.level === 1 ? Math.round((a.meter / AWARE.max) * 100) : 0;
  const key = `${a.level}|${label}|${fill}`;
  if (key === awareKey) return;
  if (a.level === 1 && !awareKey.startsWith('1|'))
    toast(a.police ? 'Police have noticed an Aggressive agent and are getting suspicious. Covert agents pass unnoticed.' : 'A watchful gang has noticed one of your Covert agents and is getting suspicious.', 3500);
  awareKey = key;
  btn.style.display = a.level ? '' : 'none';
  $('awareText').textContent = label;
  btn.classList.toggle('known', a.level === 2);
  btn.classList.toggle('hunted', a.level === 3);
  btn.style.setProperty('--fill', `${fill}%`);
  const them = a.police ? 'Police' : 'A gang';
  btn.title =
    a.level === 3
      ? `${them} ${a.police ? 'are' : 'is'} hunting your squad. Get out of sight and the hunt is called off.`
      : a.level === 2
        ? `${them} would know your agents on sight, Covert or not, until this runs out. Tap to look at them.`
        : a.police
          ? 'Police have noticed an Aggressive agent and are getting suspicious. Ease off the stance or get out of their view.'
          : 'A watchful gang has noticed a Covert agent and is getting suspicious. Back off out of its view.';
}

/** The zone button: shown while an agent stands in a guarded zone, saying how deep. */
let zoneKey = 0;
function updateZone(): void {
  const z = zoneAlarm(world);
  const btn = $('zoneBtn');
  if (z.level === zoneKey) return;
  if (z.level === 1 && zoneKey === 0) toast('An agent is inside a guarded zone (red rings). The deeper you go, the faster they notice you; in the core they attack on sight.', 4500);
  if (z.level === 3 && zoneKey < 3) toast('Too close: the defenders attack on sight, Covert or not.', 3500);
  zoneKey = z.level;
  btn.style.display = z.level ? '' : 'none';
  btn.textContent = z.level === 3 ? 'TOO CLOSE' : z.level === 2 ? 'WARNING' : 'KEEP OUT';
  btn.className = `lvl${z.level}`;
  btn.title = 'An agent is inside a guarded zone. Tap to look at it.';
}

/** The nearest member of the most alarmed gang the squad can see. */
function nearestAware(): { x: number; z: number } | null {
  const a = awareness(world);
  if (!a.level) return null;
  const c = world.units.find((u) => u.kind === AGENT && u.hp > 0);
  let best: { x: number; z: number } | null = null;
  let bd = Infinity;
  for (const u of world.units) {
    if ((u.kind !== HOSTILE && u.kind !== POLICE) || u.hp <= 0 || u.group !== a.group) continue;
    if (settings.fogMode !== 'off' && !world.vision.vis[Math.floor(u.y / 1000) * world.map.w + Math.floor(u.x / 1000)]) continue;
    const d = c ? Math.hypot(u.x - c.x, u.y - c.y) : 0;
    if (d < bd) {
      bd = d;
      best = { x: mm(u.x), z: mm(u.y) };
    }
  }
  return best;
}

function nearestOfficer(): { x: number; z: number } | null {
  const c = world.units.find((u) => u.kind === AGENT && u.hp > 0);
  let best: { x: number; z: number } | null = null;
  let bd = Infinity;
  for (const u of world.units) {
    if (u.kind !== POLICE || u.hp <= 0) continue;
    if (settings.fogMode !== 'off' && !world.vision.vis[Math.floor(u.y / 1000) * world.map.w + Math.floor(u.x / 1000)]) continue;
    const d = c ? (u.x - c.x) ** 2 + (u.y - c.y) ** 2 : 0;
    if (d < bd) {
      bd = d;
      best = { x: mm(u.x), z: mm(u.y) };
    }
  }
  return best;
}

function jump(x: number, z: number, dist?: number): void {
  pushHistory();
  follow = false;
  rig.jumpTo(x, z, dist);
  refreshButtons();
}

function saveView(n: number): void {
  const t = rig.t;
  views[n] = { x: t.x, z: t.z, yaw: t.yaw, pitch: t.pitch, dist: t.dist };
  syncViewBtns();
  toast(`View ${n + 1} saved: tap V${n + 1} to come back here, hold it to save again`);
}

function goView(n: number): void {
  const v = views[n];
  if (!v) return saveView(n);
  pushHistory();
  follow = false;
  rig.vx = rig.vz = 0;
  Object.assign(rig.t, v);
  refreshButtons();
}

function syncViewBtns(): void {
  document.querySelectorAll<HTMLButtonElement>('.viewBtn').forEach((b) => b.classList.toggle('set', !!views[Number(b.dataset.v)]));
}

document.querySelectorAll<HTMLButtonElement>('.viewBtn').forEach((b) => {
  const n = Number(b.dataset.v);
  let lp = 0;
  let long = false;
  b.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    long = false;
    lp = window.setTimeout(() => {
      long = true;
      saveView(n);
    }, 450);
  });
  const cancel = (): void => clearTimeout(lp);
  b.addEventListener('pointerup', cancel);
  b.addEventListener('pointerleave', cancel);
  b.addEventListener('pointercancel', cancel);
  b.addEventListener('click', (e) => {
    if (long) return;
    if (e.shiftKey) saveView(n);
    else goView(n);
  });
});

function back(): void {
  const h = history.pop();
  if (!h) return toast('No earlier view');
  follow = false;
  rig.vx = rig.vz = 0;
  Object.assign(rig.t, h);
  refreshButtons();
}

function selectionCentre(): [number, number] | null {
  let x = 0;
  let z = 0;
  let n = 0;
  for (const id of selected) {
    const u = unitById(world, id);
    if (!u) continue;
    x += mm(u.x);
    z += mm(u.y);
    n++;
  }
  return n ? [x / n, z / n] : null;
}

function focusSelection(): void {
  const c = selectionCentre();
  if (c) jump(c[0], c[1], Math.min(rig.t.dist, 40));
}

function agentList(): number[] {
  return agents(world).map((u) => u.id);
}

/** Nearest agent to a screen point within radius pixels. */
function pickAgent(sx: number, sy: number, radius: number): number | null {
  let best: number | null = null;
  let bd = radius * radius;
  for (const u of world.units) {
    if (u.kind !== AGENT || u.hp <= 0) continue;
    const p = rig.project(mm(u.x), standY(world.map, u.layer, u.x, u.y) + 0.45, mm(u.y));
    if (p.z > 1) continue;
    const d = (p.x - sx) ** 2 + (p.y - sy) ** 2;
    if (d < bd) {
      bd = d;
      best = u.id;
    }
  }
  return best;
}

function selectInRect(x0: number, y0: number, x1: number, y1: number, add: boolean): void {
  const [ax, bx] = x0 < x1 ? [x0, x1] : [x1, x0];
  const [ay, by] = y0 < y1 ? [y0, y1] : [y1, y0];
  if (!add) selected.clear();
  for (const u of world.units) {
    if (u.kind !== AGENT || u.hp <= 0) continue;
    const p = rig.project(mm(u.x), standY(world.map, u.layer, u.x, u.y) + 0.45, mm(u.y));
    if (p.z <= 1 && p.x >= ax && p.x <= bx && p.y >= ay && p.y <= by) selected.add(u.id);
  }
  refreshButtons();
}

function alive(id: number): boolean {
  const u = unitById(world, id);
  return !!u && u.hp > 0;
}

function setSelection(ids: number[], add = false): void {
  if (!add) selected.clear();
  for (const id of ids) if (alive(id)) selected.add(id);
  refreshButtons();
}

function toggleSelected(id: number): void {
  // a subgroup is toggled as one
  const on = !selected.has(id);
  for (const g of withGroup(id)) {
    if (!on) selected.delete(g);
    else if (alive(g)) selected.add(g);
  }
  refreshButtons();
}

// subgroups: agents tagged 1..SUBGROUPS are selected together
const subgroup = new Map<number, number>();
scene.groups = subgroup;
mini.groups = subgroup;

/** Living agents in subgroup g. */
function groupMembers(g: number): number[] {
  return agentList().filter((a) => subgroup.get(a) === g && alive(a));
}

const groupTaps = new Map<number, number>();
/** Select subgroup g; a second tap soon after brings the camera to it. */
function pickGroup(g: number): void {
  const ids = groupMembers(g);
  if (!ids.length) return;
  const now = performance.now();
  setSelection(ids);
  if (now - (groupTaps.get(g) ?? 0) < 350) focusSelection();
  groupTaps.set(g, now);
}

/** The agent plus everyone in its subgroup. */
function withGroup(id: number): number[] {
  const g = subgroup.get(id) ?? 0;
  return g ? agentList().filter((a) => subgroup.get(a) === g) : [id];
}

function setSubgroup(ids: number[], g: number): void {
  for (const id of ids) {
    if (g) subgroup.set(id, g);
    else subgroup.delete(id);
  }
  refreshSubgroups();
}

function refreshSubgroups(): void {
  document.querySelectorAll<HTMLButtonElement>('#squadRow .sgBtn').forEach((b) => {
    const g = subgroup.get(Number(b.dataset.id)) ?? 0;
    b.textContent = g ? String(g) : '·';
    b.dataset.sg = String(g);
    b.title = g ? `In subgroup ${g}: tap to change` : 'Not in a subgroup: tap to put in subgroup 1';
  });
  document.querySelectorAll<HTMLButtonElement>('#squadRow .agentChip').forEach((b) => {
    b.dataset.sg = String(subgroup.get(Number(b.dataset.id)) ?? 0);
  });
  // one button per subgroup in use: tap selects it, double tap brings the camera
  const bar = document.getElementById('groupBar');
  if (!bar) return;
  bar.textContent = '';
  for (let g = 1; g <= SUBGROUPS; g++) {
    const n = groupMembers(g).length;
    if (!n) continue;
    const b = document.createElement('button');
    b.className = 'groupBtn';
    b.dataset.sg = String(g);
    b.textContent = `G${g}`;
    b.title = `Subgroup ${g}, ${n} agent${n > 1 ? 's' : ''} (Alt+${g}; double tap to look)`;
    b.style.borderColor = SUBGROUP_COLORS[g];
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    b.addEventListener('click', () => pickGroup(g));
    bar.appendChild(b);
  }
}

/** Where an order lands: the top of an accessible roof under the pointer, else the ground. */
function orderAt(sx: number, sy: number) {
  return rig.pointAt(sx, sy, (x, z) => roofTop(world.map, x, z));
}

function inMap(x: number, z: number): boolean {
  return x >= 0 && z >= 0 && x < world.map.w && z < world.map.h;
}

function makeCmd(x: number, z: number, facing?: [number, number], queue = false, hold = false): MoveCmd {
  const cmd: MoveCmd = {
    t: 'move',
    ids: [...selected].sort((a, b) => a - b),
    x: Math.round(x * 1000),
    y: Math.round(z * 1000),
    formation,
    spacing: facing && facingSpacing ? facingSpacing : SPACINGS[spacingIdx],
    together,
  };
  if (queue) cmd.queue = true;
  if (hold) cmd.hold = true;
  if (facing) {
    cmd.fx = Math.round(facing[0] * 1024);
    cmd.fy = Math.round(facing[1] * 1024);
  }
  return cmd;
}

function previewFor(x: number, z: number, facing?: [number, number], queue = false): MovePlan | null {
  const c = makeCmd(x, z, facing, queue);
  return planMove(world, c.ids, c.x, c.y, c.formation, c.spacing, c.fx, c.fy, queue);
}

/** Whether the next order adds a waypoint. Shift (mouse) or route mode (touch). */
function wantQueue(shift: boolean): boolean {
  if (shift) return true;
  if (routeArmed) return !routeFresh;
  return false;
}

/** A living hostile the squad can see near a ground point (metres), or null. */
function hostileNear(x: number, z: number, reach = 1.6): number | null {
  let best: number | null = null;
  let bd = reach * reach;
  for (const u of world.units) {
    if ((u.kind !== HOSTILE && u.kind !== POLICE) || u.hp <= 0) continue;
    if (settings.fogMode !== 'off' && !world.vision.vis[Math.floor(u.y / 1000) * world.map.w + Math.floor(u.x / 1000)]) continue;
    const d = (mm(u.x) - x) ** 2 + (mm(u.y) - z) ** 2;
    if (d < bd) {
      bd = d;
      best = u.id;
    }
  }
  return best;
}

/** A dropped weapon the squad can see near a ground point (metres), or null. */
function dropNear(x: number, z: number, reach = 1.2): number | null {
  let best: number | null = null;
  let bd = reach * reach;
  for (const d of world.drops) {
    if (settings.fogMode !== 'off' && !world.vision.vis[Math.floor(d.y / 1000) * world.map.w + Math.floor(d.x / 1000)]) continue;
    const dd = (mm(d.x) - x) ** 2 + (mm(d.y) - z) ** 2;
    if (dd < bd) {
      bd = dd;
      best = d.id;
    }
  }
  return best;
}

/**
 * The weapons lying by one body near a ground point (metres): the body nearest
 * the tap, or the body a tapped drop fell from. Empty when there is none.
 */
function bodyLoot(x: number, z: number, reach = 1.6): Drop[] {
  const seen = (d: Drop) => settings.fogMode === 'off' || world.vision.vis[Math.floor(d.y / 1000) * world.map.w + Math.floor(d.x / 1000)];
  let from = 0;
  let bd = reach * reach;
  for (const u of world.units) {
    if (u.hp > 0 || !world.drops.some((d) => d.from === u.id)) continue;
    const dd = (mm(u.x) - x) ** 2 + (mm(u.y) - z) ** 2;
    if (dd < bd) {
      bd = dd;
      from = u.id;
    }
  }
  if (!from) {
    const id = dropNear(x, z);
    const d = id !== null ? world.drops.find((v) => v.id === id) : undefined;
    if (!d) return [];
    if (!d.from) return [d];
    from = d.from;
  }
  return world.drops.filter((d) => d.from === from && seen(d));
}

/** Who a pick-up list goes to: the selected agent nearest the body, else the nearest living agent. */
function looter(d: Drop): Unit | undefined {
  const pool = agents(world).filter((u) => u.hp > 0 && !u.ride && (selected.size === 0 || selected.has(u.id)));
  let best: Unit | undefined;
  let bd = Infinity;
  for (const u of pool) {
    const dd = (u.x - d.x) ** 2 + (u.y - d.y) ** 2;
    if (dd < bd) {
      bd = dd;
      best = u;
    }
  }
  return best;
}

let lootDrops: Drop[] = [];
let lootAgent = 0;

/** Open the pick-up list for the weapons by one body. */
function openLoot(drops: Drop[]): void {
  const a = looter(drops[0]);
  if (!a) {
    toast('Nobody free to pick these up');
    return;
  }
  lootDrops = drops;
  lootAgent = a.id;
  renderLoot();
  openSheet('lootSheet');
}

function renderLoot(): void {
  const a = unitById(world, lootAgent);
  const box = $('lootList');
  box.textContent = '';
  if (!a) return;
  const b = a.build >= 0 ? AGENT_BUILDS[a.build] : undefined;
  $('lootWho').textContent = `${b ? b.label : 'Agent'} carries ${loadOf(a)} of ${capacityOf(a)} kg, ${a.inv.length} of ${CARRY_MAX} slots. Pick what to take; each pick is fetched in turn.`;
  let kg = loadOf(a);
  let n = a.inv.length;
  const have = new Set(a.inv);
  for (const d of lootDrops) {
    const wk = WEAPONS[d.weapon];
    const row = document.createElement('label');
    row.className = 'lootRow';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.dataset.drop = String(d.id);
    let why = '';
    if (have.has(d.weapon)) why = 'already has one';
    else if (n >= CARRY_MAX) why = 'no free slot';
    else if (kg + wk.kg > capacityOf(a)) why = 'too heavy';
    cb.disabled = why !== '' || !canCarry(a, d.weapon);
    // tick what fits, in order, so one press takes the sensible set
    if (!cb.disabled) {
      cb.checked = true;
      kg += wk.kg;
      n++;
      have.add(d.weapon);
    }
    cb.addEventListener('change', renderLootCount);
    row.append(cb, ` ${wk.label}: ${d.ammo} rounds, ${wk.kg} kg${why ? ` (${why})` : ''}`);
    box.append(row);
  }
  renderLootCount();
}

function renderLootCount(): void {
  const n = document.querySelectorAll('#lootList input:checked').length;
  ($('lootTakeBtn') as HTMLButtonElement).disabled = n === 0;
  $('lootTakeBtn').textContent = n ? `Take ${n}` : 'Take';
}

function takeLoot(): void {
  const ids = [...document.querySelectorAll<HTMLInputElement>('#lootList input:checked')].map((c) => Number(c.dataset.drop));
  closeSheets();
  if (!ids.length || !unitById(world, lootAgent)) return;
  issue(world, { t: 'loot', ids: [lootAgent], drops: ids });
  const d = world.drops.find((v) => v.id === ids[0]);
  if (d) scene.flashMarker(mm(d.x), mm(d.y));
  toast(`Fetching ${ids.length} weapon${ids.length > 1 ? 's' : ''}`);
}

function pickup(drop: number): void {
  if (selected.size === 0) return;
  const d = world.drops.find((v) => v.id === drop);
  if (!d) return;
  issue(world, { t: 'pickup', ids: [...selected].sort((a, b) => a - b), drop });
  scene.flashMarker(mm(d.x), mm(d.y));
  toast(`Fetch the ${WEAPONS[d.weapon].label.toLowerCase()}`);
}

function attack(target: number): void {
  if (selected.size === 0) return;
  issue(world, { t: 'attack', ids: [...selected].sort((a, b) => a - b), target });
  const t = unitById(world, target)!;
  scene.flashMarker(mm(t.x), mm(t.y));
  toast(`Attack: ${WEAPONS[t.weapon]?.label ?? 'armed'} ${t.kind === POLICE ? 'officer' : 'hostile'}`);
}

function setStance(s: number): void {
  stance = s;
  if (selected.size) issue(world, { t: 'stance', ids: [...selected].sort((a, b) => a - b), stance: s });
  refreshButtons();
  toast(`${STANCES[s].label}${selected.size ? '' : ' (select agents to apply)'}`);
}

const DUTY_NAMES = ['', 'Fire here', 'Guard', 'Patrol'];
/** Ring a plain tap gives each order, in mm; a press-and-drag sets it instead. */
const DUTY_DEFAULT_R = [0, 3000, 10000, 10000];
const DUTY_MIN_R = 2000;
const DUTY_MAX_R = 40000;
/** Location order waiting for its tap (0 = none). */
let dutyArmed = 0;
/** A location order being dragged out: centre in metres, radius in mm. */
let dutyDrag: { cx: number; cz: number; r: number; dragged: boolean } | null = null;
let dutyPreview: [number, number, number, number] | null = null;

function armDuty(d: number): void {
  if (!selected.size) {
    toast('Select agents first');
    return;
  }
  dutyArmed = dutyArmed === d ? 0 : d;
  if (dutyArmed) {
    boxArmed = false;
    if (routeArmed) setRoute(false);
  }
  refreshButtons();
  const hint = [
    '',
    'Fire here: tap a spot or a target, or press and drag to widen the zone',
    'Guard: tap the post, or press there and drag out the ring',
    'Patrol: tap the centre, or press there and drag out the ring',
  ];
  toast(dutyArmed ? hint[dutyArmed] : `${DUTY_NAMES[d]} cancelled`);
}

function giveDuty(x: number, z: number, radius = 0): void {
  const d = dutyArmed;
  const r = radius || DUTY_DEFAULT_R[d];
  dutyArmed = 0;
  refreshButtons();
  // fire here on a target aims at where it stands
  const h = d === 1 ? hostileNear(x, z) : null;
  const t = h !== null ? unitById(world, h) : undefined;
  const px = t ? t.x : Math.round(x * 1000);
  const py = t ? t.y : Math.round(z * 1000);
  issue(world, {
    t: 'duty',
    ids: [...selected].sort((a, b) => a - b),
    duty: d,
    x: px,
    y: py,
    r,
  });
  scene.flashMarker(mm(px), mm(py));
  toast(`${DUTY_NAMES[d]}: ${Math.round(r / 1000)} m ${d === 1 ? 'zone' : 'ring'}${paused ? ' (paused: press ▶ to carry on)' : ''}`);
}

function order(x: number, z: number, facing?: [number, number], queue = false): void {
  if (selected.size === 0 || !inMap(x, z)) return;
  if (dutyArmed) return giveDuty(x, z);
  if (!facing && !queue) {
    const car = carAt(x, z);
    if (car) return enterCar(car);
    const h = hostileNear(x, z);
    if (h !== null) return attack(h);
    const loot = bodyLoot(x, z);
    if (loot.length > 1) return openLoot(loot);
    if (loot.length === 1) return pickup(loot[0].id);
  }
  if (routeArmed) routeFresh = false;
  if ([...selected].some((id) => (unitById(world, id)?.ride ?? 0) < 0)) toast('Riders get off at the station nearest there, then walk');
  const hold = holdPtArmed || holdMod;
  holdMod = false;
  const plan = previewFor(x, z, facing, queue);
  issue(world, makeCmd(x, z, facing, queue, hold));
  if (hold) {
    holdPtArmed = false;
    refreshButtons();
    toast(queue ? 'Hold point: they wait there until you release them' : 'Hold point: they stop there and wait for release');
  }
  scene.flashMarker(x, z);
  lastPlan = plan;
  previewHold = 0.9;
  scene.setPreview(plan, !!facing);
}

/** A car under the ground point (x, z) in metres that the selection could climb into. */
function carAt(x: number, z: number): Vehicle | null {
  const px = x * 1000;
  const pz = z * 1000;
  for (const v of world.vehicles) {
    if (v.mode !== PARKED && v.mode !== TRAFFIC && !v.riders.length) continue;
    // wrecks, burning cars and police or gang cars can't be taken
    if (v.wreck || v.burn || v.role) continue;
    if (!carShown(v)) continue;
    const ax = Math.abs(v.fx) > Math.abs(v.fy);
    const hx = (ax ? 2000 : 1000) + 500;
    const hz = (ax ? 1000 : 2000) + 500;
    if (Math.abs(px - v.x) <= hx && Math.abs(pz - v.y) <= hz) {
      // a car the whole selection already rides: that's a drive, not a climb
      if ([...selected].every((id) => unitById(world, id)?.ride === v.id)) return null;
      return v;
    }
  }
  return null;
}

/** Drawn and pickable: as the scene shows cars (a crewed police or gang car only in sight). */
function carShown(v: Vehicle): boolean {
  if (v.riders.length > 0 && v.role === 0) return true;
  const m = world.map;
  const i = Math.floor(v.y / 1000) * m.w + Math.floor(v.x / 1000);
  if ((v.role === 1 || v.role === 2) && v.riders.length > 0 && !v.wreck) return settings.fogMode === 'off' || !!world.vision.vis[i];
  return (settings.fogMode !== 'explored' && settings.fogMode !== 'full') || !!world.vision.seen[i];
}

function visTile(x: number, y: number): boolean {
  const m = world.map;
  const tx = Math.floor(x / 1000);
  const ty = Math.floor(y / 1000);
  return tx >= 0 && ty >= 0 && tx < m.w && ty < m.h && !!world.vision.vis[ty * m.w + tx];
}

function enterCar(v: Vehicle): void {
  const ids = [...selected].filter((id) => {
    const u = unitById(world, id);
    return u && u.hp > 0 && u.kind === AGENT && !u.ride;
  });
  if (!ids.length) return;
  const free = 4 - v.riders.length;
  if (free <= 0) return toast('That car is full');
  issue(world, { t: 'enter', ids: ids.sort((a, b) => a - b), vehicle: v.id });
  scene.flashMarker(v.x / 1000, v.y / 1000);
  toast(ids.length > free ? `Getting in: ${free} seats, the rest wait beside it` : v.mode === TRAFFIC ? 'Taking that car' : 'Getting in');
}

function exitSelected(): void {
  const ids = [...selected].filter((id) => unitById(world, id)?.ride).sort((a, b) => a - b);
  if (!ids.length) return toast('Nobody selected is in a car or on a train');
  issue(world, { t: 'exit', ids });
  const train = ids.some((id) => unitById(world, id)!.ride < 0);
  const car = ids.some((id) => unitById(world, id)!.ride > 0);
  toast(train && car ? 'Out of the car, and off the train at the next station' : train ? 'Getting off at the next station' : 'Out of the car');
  refreshButtons();
}

/** A train carriage under the screen point, if the squad can see it. */
function trainUnder(sx: number, sy: number): Mover | null {
  const m = world.map;
  const r = m.rail;
  if (!r) return null;
  const cars = trainsAt(m, world.tick).filter((c) => settings.fogMode === 'off' || visTile(c.x, c.y));
  if (!cars.length) return null;
  const top = r.h / 10 + 2.9;
  const inside = (c: Mover, x: number, z: number): boolean => {
    const along = Math.abs((r.vert ? z * 1000 - c.y : x * 1000 - c.x));
    const across = Math.abs((r.vert ? x * 1000 - c.x : z * 1000 - c.y));
    return along <= 4700 && across <= 1300;
  };
  const g = rig.pointAt(sx, sy, (x, z) => (cars.some((c) => inside(c, x, z)) ? top : roofTop(m, x, z)));
  if (!g || g.y < top - 0.05) return null;
  return cars.find((c) => inside(c, g.x, g.z)) ?? null;
}

/**
 * Tap a train with agents selected: they head for the platform on that train's
 * side nearest them, from which that track still goes somewhere, and board the
 * next train going that way. When the tapped train stands at that platform and
 * they're on it, they step straight on. Riders tapping their own train do nothing.
 */
function boardTap(sx: number, sy: number): boolean {
  const c = trainUnder(sx, sy);
  if (!c) return false;
  const m = world.map;
  const r = m.rail!;
  const lane = c.lane ?? 0;
  const us = [...selected].map((id) => unitById(world, id)).filter((u): u is Unit => !!u && u.hp > 0 && u.kind === AGENT && !u.ride);
  if (!us.length) return true;
  const cx = us.reduce((a, u) => a + u.x, 0) / us.length;
  const cy = us.reduce((a, u) => a + u.y, 0) / us.length;
  const mid = (k: number): number => r.stations[k].b0 + r.stations[k].b1;
  // only the platforms beside that train's track
  const ks = r.stations.map((_, k) => k).filter((k) => servesLane(r.stations[k], lane));
  if (!ks.length) {
    toast('That train has no platform on its side');
    return true;
  }
  const far = (k: number): number => {
    const d = r.stations[k].door;
    return Math.hypot((d % m.w) * 1000 + 500 - cx, Math.floor(d / m.w) * 1000 + 500 - cy);
  };
  // the end of the line that way takes nobody on
  // (a short line's trains turn round there and come back, so every stop takes riders)
  const last = r.shuttle ? -1 : ks.reduce((a, k) => ((lane === 0 ? mid(k) > mid(a) : mid(k) < mid(a)) ? k : a), ks[0]);
  const near = ks.reduce((a, k) => (far(k) < far(a) ? k : a), ks[0]);
  let best = -1;
  for (const k of ks) if ((k !== last || ks.length === 1) && (best < 0 || far(k) < far(best))) best = k;
  issue(world, { t: 'board', ids: us.map((u) => u.id).sort((a, b) => a - b), station: best, lane });
  const d = r.stations[best].door;
  scene.flashMarker((d % m.w) + 0.5, Math.floor(d / m.w) + 0.5);
  const t = trainState(m, lane, world.tick);
  const onIt = us.every((u) => u.layer === r.stations[best].roof);
  const msg =
    t?.stop === best && onIt
      ? 'Boarding'
      : near === last && near !== best
        ? 'That train ends at the station nearest them, so they head back one station to catch the next one going that way'
        : onIt
          ? 'Waiting on the platform for the next train that way'
          : 'Climbing to the platform on that side to catch the next train that way';
  toast(msg);
  return true;
}

/** Hold or release the selection; with nobody selected, release everyone held. */
function toggleHold(): void {
  const alive = (id: number) => {
    const u = unitById(world, id);
    return !!u && u.hp > 0 && u.kind === AGENT;
  };
  let ids = [...selected].filter(alive);
  if (!ids.length) {
    ids = agentList().filter((id) => alive(id) && unitById(world, id)!.hold);
    if (!ids.length) return toast('Select agents to hold them in place');
  }
  ids.sort((a, b) => a - b);
  const anyHeld = ids.some((id) => unitById(world, id)!.hold);
  issue(world, { t: 'hold', ids, on: !anyHeld });
  toast(anyHeld ? `Released ${ids.length}` : `Holding ${ids.length}: give orders, they wait until you release them`);
  refreshButtons();
}

function armHoldPoint(): void {
  holdPtArmed = !holdPtArmed;
  refreshButtons();
  if (holdPtArmed) toast('Hold point: the next point you send them to, they wait there until released');
}

function syncHoldBtn(): void {
  if (!world) return;
  const ids = [...selected];
  const held = ids.length
    ? ids.some((id) => unitById(world, id)?.hold)
    : agentList().some((id) => unitById(world, id)?.hold);
  const b = $('holdBtn');
  const label = held ? 'Release' : 'Hold';
  if (b.textContent !== label) b.textContent = label;
  b.classList.toggle('on', held);
}

function stopSelected(): void {
  if (selected.size) issue(world, { t: 'stop', ids: [...selected].sort((a, b) => a - b) });
}

// ------------------------------------------------------------ HUD build

const formIcons: Record<Formation, string> = {} as Record<Formation, string>;
for (const f of FORMATIONS) {
  const offs = slotOffsets(f, 4, 1000);
  const xs = offs.map((o) => o.r);
  const ys = offs.map((o) => -o.f);
  const minx = Math.min(...xs);
  const maxx = Math.max(...xs);
  const miny = Math.min(...ys);
  const maxy = Math.max(...ys);
  const sx = maxx - minx || 1;
  const sy = maxy - miny || 1;
  const dots = offs
    .map((o, i) => {
      const cx = 3 + ((xs[i] - minx) / sx) * 20 + (maxx === minx ? 10 : 0);
      const cy = 3 + ((ys[i] - miny) / sy) * 12 + (maxy === miny ? 6 : 0);
      return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="2.4" fill="currentColor"/>`;
    })
    .join('');
  formIcons[f] = `<svg viewBox="0 0 26 18" aria-hidden="true">${dots}</svg>`;
}

const formRow = $('formRow');
const formKeys: Record<Formation, string> = { line: 'Z', wedge: 'X', column: 'C', box: 'V', spread: 'B' };
for (const f of FORMATIONS) {
  const b = document.createElement('button');
  b.className = 'fbtn';
  b.dataset.form = f;
  b.title = `${f[0].toUpperCase() + f.slice(1)} (${formKeys[f]})`;
  b.setAttribute('aria-label', f);
  b.innerHTML = formIcons[f];
  b.addEventListener('click', () => {
    formation = f;
    refreshButtons();
    toast(`Formation: ${f}`);
  });
  formRow.appendChild(b);
}

const chipTaps = new Map<number, number>();

/** Run fn with only this agent selected, then put the selection back. */
function asOnly<T>(id: number, fn: () => T): T {
  const was = [...selected];
  selected.clear();
  selected.add(id);
  try {
    return fn();
  } finally {
    selected.clear();
    for (const k of was) selected.add(k);
  }
}

/**
 * Drag an agent's button onto the map to send just that agent there (or at an
 * enemy, car or body there, as a tap would), leaving the selection as it was.
 * A ghost of the button follows the pointer with the route previewed under it.
 */
function chipDrag(e: PointerEvent, id: number, b: HTMLElement, started: () => void): void {
  const x0 = e.clientX;
  const y0 = e.clientY;
  let ghost: HTMLDivElement | null = null;
  const overMap = (x: number, y: number): boolean => document.elementFromPoint(x, y) === canvas;
  const move = (ev: PointerEvent): void => {
    if (ev.pointerId !== e.pointerId) return;
    if (!ghost) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 14) return;
      started();
      ghost = document.createElement('div');
      ghost.className = 'chipGhost';
      ghost.textContent = b.textContent?.replace(/\D.*$/, '') || '?';
      document.body.appendChild(ghost);
    }
    ghost.style.left = `${ev.clientX}px`;
    ghost.style.top = `${ev.clientY}px`;
    const g = overMap(ev.clientX, ev.clientY) ? orderAt(ev.clientX, ev.clientY) : null;
    const u = unitById(world, id);
    if (g && inMap(g.x, g.z) && u && u.hp > 0) scene.setPreview(asOnly(id, () => previewFor(g.x, g.z)), false);
    else scene.setPreview(null, false);
  };
  const up = (ev: PointerEvent): void => {
    if (ev.pointerId !== e.pointerId) return;
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', up);
    document.removeEventListener('pointercancel', up);
    if (!ghost) return;
    ghost.remove();
    scene.setPreview(null, false);
    // the click that follows the release is the drag's, not a tap
    const swallow = (c: Event): void => c.stopImmediatePropagation();
    b.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => b.removeEventListener('click', swallow, { capture: true }), 60);
    const u = unitById(world, id);
    if (ev.type === 'pointercancel' || !overMap(ev.clientX, ev.clientY)) return;
    if (!u || u.hp <= 0) return toast('That agent is down');
    const g = orderAt(ev.clientX, ev.clientY);
    if (!g || !inMap(g.x, g.z)) return;
    asOnly(id, () => order(g.x, g.z));
    refreshButtons();
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
  document.addEventListener('pointercancel', up);
}
function buildSquadChips(): void {
  const row = $('squadRow');
  row.innerHTML = '';
  agentList().forEach((id, i) => {
    const b = document.createElement('button');
    b.className = 'chip agentChip';
    b.dataset.id = String(id);
    b.textContent = String(i + 1);
    const role = AGENT_BUILDS[unitById(world, id)?.build ?? -1]?.label;
    b.title = `Agent ${i + 1}${role ? `, ${role}` : ''} (${i + 1 <= 9 ? i + 1 : ''})`;
    let lp = 0;
    let longFired = false;
    b.addEventListener('pointerdown', (e) => {
      longFired = false;
      lp = window.setTimeout(() => {
        longFired = true;
        toggleSelected(id);
      }, 420);
      e.stopPropagation();
      chipDrag(e, id, b, () => {
        clearTimeout(lp);
        longFired = true; // a drag is not a tap
      });
    });
    const cancel = (): void => clearTimeout(lp);
    b.addEventListener('pointerleave', cancel);
    b.addEventListener('pointercancel', cancel);
    b.addEventListener('pointerup', cancel);
    b.addEventListener('click', (e) => {
      if (longFired) return;
      if (e.shiftKey || e.ctrlKey || e.metaKey) return toggleSelected(id);
      const now = performance.now();
      const last = chipTaps.get(id) ?? 0;
      chipTaps.set(id, now);
      setSelection(withGroup(id));
      if (now - last < 350) focusSelection();
    });
    const wrap = document.createElement('span');
    wrap.className = 'chipWrap';
    const sg = document.createElement('button');
    sg.className = 'sgBtn';
    sg.dataset.id = String(id);
    sg.addEventListener('pointerdown', (e) => e.stopPropagation());
    sg.addEventListener('click', (e) => {
      e.stopPropagation();
      setSubgroup([id], ((subgroup.get(id) ?? 0) + 1) % (SUBGROUPS + 1));
    });
    wrap.append(b, sg);
    row.appendChild(wrap);
  });
  const all = document.createElement('button');
  all.className = 'chip';
  all.id = 'allChip';
  all.textContent = 'All';
  all.title = 'Select all agents (0)';
  let lastAll = 0;
  all.addEventListener('click', () => {
    const now = performance.now();
    setSelection(agentList());
    if (now - lastAll < 350) focusSelection();
    lastAll = now;
  });
  row.appendChild(all);
  const bar = document.createElement('span');
  bar.id = 'groupBar';
  row.appendChild(bar);
  refreshSubgroups();
}

let exitShown = '';
function syncExitBtn(): void {
  const rides = [...selected].map((id) => unitById(world, id)?.ride ?? 0).filter((r) => r);
  const label = !rides.length ? '' : rides.every((r) => r < 0) ? 'Get off' : 'Exit car';
  if (label !== exitShown) {
    exitShown = label;
    $('exitBtn').hidden = !label;
    if (label) $('exitBtn').textContent = label;
  }
}

function refreshButtons(): void {
  document.querySelectorAll<HTMLButtonElement>('#formRow button').forEach((b) =>
    b.classList.toggle('on', b.dataset.form === formation),
  );
  document.querySelectorAll<HTMLButtonElement>('#squadRow .chip').forEach((b) => {
    if (b.id === 'allChip') b.classList.toggle('on', selected.size > 0 && selected.size === agentList().length);
    else b.classList.toggle('on', selected.has(Number(b.dataset.id)));
  });
  const sel = [...selected].map((id) => unitById(world, id)).filter((u) => u && u.hp > 0);
  if (sel.length && sel.every((u) => u!.stance === sel[0]!.stance)) stance = sel[0]!.stance;
  document.querySelectorAll<HTMLButtonElement>('[data-stance]').forEach((b) =>
    b.classList.toggle('on', Number(b.dataset.stance) === stance),
  );
  $('spacingBtn').textContent = SPACING_NAMES[spacingIdx];
  $('togetherBtn').classList.toggle('on', together);
  $('followBtn').classList.toggle('on', follow);
  $('boxBtn').classList.toggle('on', boxArmed);
  $('routeBtn').classList.toggle('on', routeArmed);
  $('holdPtBtn').classList.toggle('on', holdPtArmed);
  syncHoldBtn();
  $('fireBtn').classList.toggle('on', dutyArmed === 1);
  $('guardBtn').classList.toggle('on', dutyArmed === 2);
  $('patrolBtn').classList.toggle('on', dutyArmed === 3);
  $('pausedBar').classList.toggle('show', paused);
  syncExitBtn();
  $('pauseBtn').classList.toggle('on', paused);
  $('pauseBtn').textContent = paused ? '▶' : '❚❚';
  $('pauseBtn').setAttribute('aria-label', paused ? 'Resume' : 'Pause');
  document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) =>
    b.classList.toggle('on', Number(b.dataset.speed) === speed),
  );
  sizeMinimap();
}

function setPaused(p: boolean): void {
  paused = p;
  refreshButtons();
  syncRange();
  toast(paused ? 'Paused. Orders still work, and every agent\'s route and destination show until you go on.' : `Running at ${speed}×`);
}
function setSpeed(s: number): void {
  speed = s;
  if (paused) paused = false;
  refreshButtons();
}

$('pauseBtn').addEventListener('click', () => setPaused(!paused));
document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) =>
  b.addEventListener('click', () => setSpeed(Number(b.dataset.speed))),
);
$('alertBtn').addEventListener('click', jumpToAlert);
$('backBtn').addEventListener('click', back);
$('focusBtn').addEventListener('click', focusSelection);
$('followBtn').addEventListener('click', () => {
  follow = !follow && selected.size > 0;
  rig.vx = rig.vz = 0;
  refreshButtons();
});
$('boxBtn').addEventListener('click', () => {
  boxArmed = !boxArmed;
  refreshButtons();
  if (boxArmed) toast('Drag to draw a selection box');
});
$('stopBtn').addEventListener('click', stopSelected);
$('holdBtn').addEventListener('click', toggleHold);
$('holdPtBtn').addEventListener('click', armHoldPoint);
$('exitBtn').addEventListener('click', exitSelected);
document.querySelectorAll<HTMLButtonElement>('[data-stance]').forEach((b) =>
  b.addEventListener('click', () => setStance(Number(b.dataset.stance))),
);
function setRoute(on: boolean): void {
  routeArmed = on;
  routeFresh = on;
  refreshButtons();
  toast(on ? 'Route: first tap starts a route, each tap after adds a waypoint' : 'Route off');
}
$('routeBtn').addEventListener('click', () => setRoute(!routeArmed));
$('fireBtn').addEventListener('click', () => armDuty(1));
$('guardBtn').addEventListener('click', () => armDuty(2));
$('patrolBtn').addEventListener('click', () => armDuty(3));
$('resumeBtn').addEventListener('click', () => setPaused(false));
$('spacingBtn').addEventListener('click', () => {
  spacingIdx = (spacingIdx + 1) % SPACINGS.length;
  refreshButtons();
});
$('togetherBtn').addEventListener('click', () => {
  together = !together;
  refreshButtons();
  toast(together ? 'Arrive together: on' : 'Arrive together: off');
});
$('zoomIn').addEventListener('click', () => rig.zoomAt(rig.w / 2, rig.h / 2, 0.7));
$('zoomOut').addEventListener('click', () => rig.zoomAt(rig.w / 2, rig.h / 2, 1 / 0.7));
$('topBtn').addEventListener('click', () => {
  rig.t.pitch = PITCH_MAX;
});
$('isoBtn').addEventListener('click', () => {
  rig.t.pitch = PITCH_ISO;
  const q = Math.PI / 2;
  rig.t.yaw = Math.round((rig.t.yaw - Math.PI / 4) / q) * q + Math.PI / 4;
});
$('northBtn').addEventListener('click', () => {
  const tau = Math.PI * 2;
  rig.t.yaw = Math.round(rig.t.yaw / tau) * tau;
});

// sheets
function openSheet(id: string): void {
  if (id === 'setSheet') syncSettingsForm();
  if (id === 'tuneSheet') renderTuning();
  if (id === 'squadSheet') renderSquadSheet();
  $(id).classList.add('open');
}
function closeSheets(): void {
  document.querySelectorAll('.sheet').forEach((s) => s.classList.remove('open'));
  canvas.focus();
}
$('helpBtn').addEventListener('click', () => openSheet('helpSheet'));
$('setBtn').addEventListener('click', () => openSheet('setSheet'));
$('squadBtn').addEventListener('click', () => openSheet('squadSheet'));
$('tuneOpenBtn').addEventListener('click', () => {
  closeSheets();
  openSheet('tuneSheet');
});

let tuneTab = ACTORS[0];
const unitLabel = (t: Tunable): string => (t.unit === 'pts/tick' ? 'pts per tick' : t.unit);
const fmt = (v: number): string => String(Math.round(v * 1000) / 1000);

/** The tuning sheet: tabs by actor, sections by behaviour, a row per value. */
function renderTuning(): void {
  const tabs = $('tuneTabs');
  tabs.innerHTML = '';
  const changed = changes();
  for (const a of ACTORS) {
    const b = document.createElement('button');
    const n = TUNABLES.filter((t) => t.actor === a && t.id in changed).length;
    b.textContent = n ? `${a} (${n})` : a;
    b.classList.toggle('on', a === tuneTab);
    b.addEventListener('click', () => {
      tuneTab = a;
      renderTuning();
    });
    tabs.appendChild(b);
  }
  const body = $('tuneBody');
  body.innerHTML = '';
  let group = '';
  for (const t of TUNABLES) {
    if (t.actor !== tuneTab) continue;
    if (t.group !== group) {
      group = t.group;
      const h = document.createElement('h3');
      h.textContent = group;
      body.appendChild(h);
    }
    const row = document.createElement('div');
    row.className = 'tuneRow';
    row.dataset.id = t.id;
    const lab = document.createElement('label');
    lab.htmlFor = `tune-${t.id}`;
    lab.innerHTML = `<b></b><small></small>`;
    (lab.firstChild as HTMLElement).textContent = t.label + (t.city ? ' (next city)' : '');
    (lab.lastChild as HTMLElement).textContent = t.help;
    const input = document.createElement('input');
    input.type = 'number';
    input.id = `tune-${t.id}`;
    input.min = '0';
    input.step = String(stepOf(t));
    input.value = fmt(shown(t, rawValue(t)));
    const unit = document.createElement('span');
    unit.className = 'unit';
    unit.textContent = unitLabel(t);
    const reset = document.createElement('button');
    reset.className = 'tuneReset';
    reset.textContent = '↺';
    reset.title = `Back to ${fmt(shown(t, defaultValue(t)))} ${unitLabel(t)}`.trim();
    const mark = (): void => {
      row.classList.toggle('changed', rawValue(t) !== defaultValue(t));
    };
    input.addEventListener('change', () => {
      const v = Number(input.value);
      if (!Number.isFinite(v) || input.value === '') {
        input.value = fmt(shown(t, rawValue(t)));
        return;
      }
      setShown(t, v);
      input.value = fmt(shown(t, rawValue(t)));
      saveTuning();
      mark();
      updateTuneCount();
    });
    reset.addEventListener('click', () => {
      resetOne(t);
      input.value = fmt(shown(t, rawValue(t)));
      saveTuning();
      mark();
      updateTuneCount();
    });
    mark();
    row.append(lab, input, unit, reset);
    body.appendChild(row);
  }
  updateTuneCount();
}

function updateTuneCount(): void {
  const n = Object.keys(changes()).length;
  $('tuneCount').textContent = n ? `${n} changed from the built-in values` : 'All at the built-in values';
  $('tuneOpenBtn').textContent = n ? `Tune behaviour (${n} changed)` : 'Tune behaviour';
  document.querySelectorAll<HTMLButtonElement>('#tuneTabs button').forEach((b, i) => {
    const a = ACTORS[i];
    const k = TUNABLES.filter((t) => t.actor === a && rawValue(t) !== defaultValue(t)).length;
    b.textContent = k ? `${a} (${k})` : a;
  });
}

$('tuneResetTab').addEventListener('click', () => {
  for (const t of TUNABLES) if (t.actor === tuneTab) resetOne(t);
  saveTuning();
  renderTuning();
});
// presets: a starting point; everything else goes back to built-in
for (const p of PRESETS) {
  const b = document.createElement('button');
  b.className = 'presetBtn';
  b.dataset.preset = p.id;
  b.textContent = p.label;
  b.title = p.help;
  b.addEventListener('click', () => {
    const n = applyPreset(p.id);
    saveTuning();
    renderTuning();
    toast(n ? `${p.label}: ${n} values changed. ${p.help}` : `${p.label}: every value back to built-in`);
  });
  $('tunePresets').appendChild(b);
}
$('tuneResetAll').addEventListener('click', () => {
  for (const t of TUNABLES) resetOne(t);
  saveTuning();
  renderTuning();
  toast('All behaviour values back to built-in');
});
$('tuneCopy').addEventListener('click', () => {
  const text = JSON.stringify(changes(), null, 1);
  const box = $<HTMLTextAreaElement>('tuneText');
  box.value = text;
  navigator.clipboard?.writeText(text).then(
    () => toast('Changed values copied'),
    () => toast('Copy was blocked: the values are in the box below'),
  );
});
$('tunePaste').addEventListener('click', () => {
  const box = $<HTMLTextAreaElement>('tuneText');
  try {
    const parsed = JSON.parse(box.value || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    const n = applyChanges(parsed);
    saveTuning();
    renderTuning();
    toast(n ? `Applied ${n} values` : 'Nothing in the box matched; everything is back to built-in');
  } catch {
    toast('The box needs the values as copied from here');
  }
});
$('resultSquadBtn').addEventListener('click', () => openSheet('squadSheet'));
$('squadApplyBtn').addEventListener('click', () => {
  closeSheets();
  newWorld(world.opts.seed);
  setPaused(false);
  toast('Squad ready');
});
$('squadResetBtn').addEventListener('click', () => {
  settings.squad = defaultSquad();
  saveSettings();
  renderSquadSheet();
});
document.querySelectorAll('.sheet').forEach((s) =>
  s.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t === s || t.hasAttribute('data-close')) closeSheets();
  }),
);

/** Weight of a kit in kilograms. */
const kitKg = (kit: readonly number[]): number => kit.reduce((n, k) => n + (WEAPONS[k]?.kg ?? 0), 0);

function renderSquadSheet(): void {
  const box = $('squadCards');
  box.innerHTML = '';
  settings.squad.forEach((q, i) => {
    const b = AGENT_BUILDS[q.build] ?? AGENT_BUILDS[0];
    const kit = fitKit(q.build, q.kit ?? b.kit);
    const cap = capacity(b);
    const card = document.createElement('div');
    card.className = 'agentCard';
    const head = document.createElement('div');
    head.className = 'head';
    head.innerHTML = `<b>Agent ${i + 1}: ${b.label}</b><span class="blurb">${b.blurb}</span>`;
    const pick = document.createElement('select');
    pick.setAttribute('aria-label', `Agent ${i + 1} build`);
    AGENT_BUILDS.forEach((ob, j) => pick.add(new Option(ob.label, String(j), false, j === q.build)));
    pick.addEventListener('change', () => {
      const nb = Number(pick.value);
      settings.squad[i] = { build: nb, kit: [...AGENT_BUILDS[nb].kit] };
      saveSettings();
      renderSquadSheet();
    });
    head.appendChild(pick);
    card.appendChild(head);
    const stats = document.createElement('div');
    stats.className = 'statRow';
    for (const k of STAT_KEYS) {
      const v = b.stats[k];
      const label = document.createElement('span');
      label.textContent = STAT_LABELS[k];
      const pips = document.createElement('div');
      pips.className = 'pips';
      pips.setAttribute('aria-label', `${STAT_LABELS[k]} ${v} of 5`);
      for (let p = 1; p <= 5; p++) {
        const dot = document.createElement('i');
        if (p <= v) dot.className = 'on';
        pips.appendChild(dot);
      }
      stats.append(label, pips);
    }
    card.appendChild(stats);
    const row = document.createElement('div');
    row.className = 'kitRow';
    const kg = kitKg(kit);
    WEAPONS.forEach((wk, k) => {
      const on = kit.includes(k);
      const btn = document.createElement('button');
      btn.textContent = `${wk.label} ${wk.kg} kg`;
      btn.style.color = wk.color;
      if (on) btn.classList.add('on');
      if (kit[0] === k) btn.classList.add('hand');
      btn.disabled = !on && (kit.length >= CARRY_MAX || kg + wk.kg > cap);
      btn.title = on ? (kit[0] === k ? 'In hand: tap to drop' : 'Packed: tap to drop') : btn.disabled ? 'Too heavy for this agent with the rest of the kit' : 'Tap to pack';
      btn.addEventListener('click', () => {
        const next = on ? kit.filter((x) => x !== k) : [...kit, k];
        settings.squad[i] = { build: q.build, kit: next };
        saveSettings();
        renderSquadSheet();
      });
      row.appendChild(btn);
    });
    const load = document.createElement('span');
    const slow = kg * 100 > cap * STAT_EFFECT.loadFree;
    load.className = 'kg' + (slow ? ' heavy' : '');
    load.textContent = `${kg} / ${cap} kg${slow ? ', slowed' : ''}`;
    row.appendChild(load);
    card.appendChild(row);
    box.appendChild(card);
  });
}

function syncSettingsForm(): void {
  ($('sLeftMove') as HTMLInputElement).checked = settings.leftMove;
  ($('sPaths') as HTMLInputElement).checked = settings.paths;
  ($('sOrtho') as HTMLInputElement).checked = settings.ortho;
  ($('sEdge') as HTMLInputElement).checked = settings.edge;
  ($('sWheelPan') as HTMLInputElement).checked = settings.wheelPan;
  ($('sWheelTilt') as HTMLInputElement).checked = settings.wheelTilt;
  ($('sInvTilt') as HTMLInputElement).checked = settings.invertTilt;
  ($('sInvRot') as HTMLInputElement).checked = settings.invertRotate;
  ($('sFog') as HTMLSelectElement).value = settings.fogMode;
  ($('sStats') as HTMLInputElement).checked = settings.stats;
  ($('sInc') as HTMLInputElement).checked = settings.incidents;
  ($('sPolice') as HTMLInputElement).checked = settings.police;
  ($('sMission') as HTMLInputElement).checked = settings.mission;
  ($('sLookouts') as HTMLInputElement).checked = settings.lookouts;
  ($('sAutoPickup') as HTMLInputElement).checked = settings.autoPickup;
  ($('sArrivals') as HTMLInputElement).checked = settings.arrivals;
  ($('sCorrupt') as HTMLInputElement).checked = settings.corrupt;
  ($('sEms') as HTMLInputElement).checked = settings.ems;
  ($('sSound') as HTMLInputElement).checked = settings.sound;
  ($('sVolume') as HTMLInputElement).value = String(settings.volume);
  ($('sXray') as HTMLInputElement).checked = settings.xray;
  ($('sMiniTurn') as HTMLInputElement).checked = settings.miniTurn;
  ($('sContact') as HTMLSelectElement).value = settings.onContact;
  ($('sCivs') as HTMLSelectElement).value = String(settings.civs);
  ($('sHostiles') as HTMLSelectElement).value = String(settings.hostiles);
  ($('sTraffic') as HTMLSelectElement).value = String(settings.traffic);
  ($('sHideouts') as HTMLSelectElement).value = String(settings.hideouts);
  ($('sSize') as HTMLSelectElement).value = String(settings.mapSize);
  ($('sMiniLarge') as HTMLInputElement).checked = settings.miniLarge;
  ($('sSeed') as HTMLInputElement).value = String(settings.seed);
  ($('sLevel') as HTMLInputElement).value = String(settings.level);
}
const bindCheck = (id: string, key: keyof Settings, after?: () => void): void => {
  $(id).addEventListener('change', (e) => {
    (settings as unknown as Record<string, boolean>)[key] = (e.target as HTMLInputElement).checked;
    saveSettings();
    after?.();
  });
};
bindCheck('sLeftMove', 'leftMove');
bindCheck('sPaths', 'paths');
bindCheck('sOrtho', 'ortho', () => (rig.useOrtho = settings.ortho));
bindCheck('sEdge', 'edge');
bindCheck('sWheelPan', 'wheelPan');
bindCheck('sWheelTilt', 'wheelTilt');
bindCheck('sInvTilt', 'invertTilt');
bindCheck('sInvRot', 'invertRotate');
$('sFog').addEventListener('change', (e) => {
  const v = (e.target as HTMLSelectElement).value as FogMode;
  settings.fogMode = FOG_MODES.includes(v) ? v : 'explored';
  saveSettings();
  scene.fogMode = mini.fogMode = settings.fogMode;
  scene.updateFog();
});
document.querySelectorAll<HTMLButtonElement>('[data-event]').forEach((b) =>
  b.addEventListener('click', () => {
    makeEvent(Number(b.dataset.event), rig.t.x, rig.t.z);
    closeSheets();
  }),
);
bindCheck('sStats', 'stats');
bindCheck('sInc', 'incidents');
bindCheck('sPolice', 'police');
bindCheck('sMission', 'mission');
bindCheck('sLookouts', 'lookouts');
bindCheck('sAutoPickup', 'autoPickup');
bindCheck('sArrivals', 'arrivals');
bindCheck('sCorrupt', 'corrupt');
bindCheck('sEms', 'ems');
bindCheck('sSound', 'sound', () => {
  sound.setEnabled(settings.sound);
  if (settings.sound) sound.unlock();
});
$('sVolume').addEventListener('input', (e) => {
  settings.volume = Math.max(0, Math.min(100, Number((e.target as HTMLInputElement).value) || 0));
  sound.setVolume(settings.volume / 100);
  saveSettings();
});
$('lootTakeBtn').addEventListener('click', takeLoot);
bindCheck('sXray', 'xray', () => (scene.xray = settings.xray));
bindCheck('sMiniTurn', 'miniTurn');
$('sContact').addEventListener('change', (e) => {
  const v = (e.target as HTMLSelectElement).value;
  settings.onContact = v === 'slow' || v === 'off' ? v : 'pause';
  saveSettings();
});
$('sSize').addEventListener('change', (e) => {
  settings.mapSize = Number((e.target as HTMLSelectElement).value) || 192;
  saveSettings();
});
bindCheck('sMiniLarge', 'miniLarge', () => sizeMinimap());
/** The district and landmark under the middle of the view, under the minimap. */
let placeShown = '';
function showPlace(): void {
  const m = world.map;
  const tx = Math.floor(rig.c.x);
  const tz = Math.floor(rig.c.z);
  let text = '';
  if (m.districts && tx >= 0 && tz >= 0 && tx < m.w && tz < m.h) {
    const lm = landmarkAt(m, tx, tz);
    text = DISTRICTS[districtAt(m, tx, tz)] + (lm ? ` · ${LANDMARKS[lm.kind]}` : '');
  }
  if (text === placeShown) return;
  placeShown = text;
  $('place').textContent = text;
}

function sizeMinimap(): void {
  const el = $<HTMLCanvasElement>('mini');
  const small = window.innerWidth < 480;
  el.classList.toggle('small', small);
  el.classList.toggle('large', !small && settings.miniLarge);
  const px = small ? 192 : settings.miniLarge ? 440 : 296;
  if (el.width !== px) el.width = el.height = px;
}
$('zoneBtn').addEventListener('click', () => {
  const z = zoneAlarm(world).zone;
  if (z) jump(z.x / 1000, z.y / 1000);
});
$('awareBtn').addEventListener('click', () => {
  const o = nearestAware();
  if (o) jump(o.x, o.z);
  else toast('They are out of sight');
});
$('wantedBtn').addEventListener('click', () => {
  const o = nearestOfficer();
  if (o) jump(o.x, o.z);
  else toast('No officers in sight');
});
$('sCivs').addEventListener('change', (e) => {
  settings.civs = Number((e.target as HTMLSelectElement).value);
  saveSettings();
});
$('sHostiles').addEventListener('change', (e) => {
  settings.hostiles = Number((e.target as HTMLSelectElement).value);
  saveSettings();
});
$('sHideouts').addEventListener('change', (e) => {
  settings.hideouts = Math.max(0, Math.min(8, Number((e.target as HTMLSelectElement).value) || 0));
  saveSettings();
});
$('sTraffic').addEventListener('change', (e) => {
  const v = Number((e.target as HTMLSelectElement).value);
  settings.traffic = v === 0 || v === 2 ? v : 1;
  saveSettings();
});
$('sLevel').addEventListener('change', (e) => {
  settings.level = Math.max(1, Math.min(99, Math.floor(Number((e.target as HTMLInputElement).value) || 1)));
  saveSettings();
});
$('sSeed').addEventListener('change', (e) => {
  const v = Math.max(1, Math.min(999999, Math.floor(Number((e.target as HTMLInputElement).value) || 1)));
  settings.seed = v;
  saveSettings();
});
$('objective').addEventListener('click', jumpToObjective);
$('againBtn').addEventListener('click', () => {
  closeSheets();
  newWorld(world.opts.seed);
  setPaused(false);
});
$('nextCityBtn').addEventListener('click', () => {
  if ($('nextCityBtn').dataset.won) {
    settings.level = Math.min(99, world.opts.level + 1);
    saveSettings();
  }
  closeSheets();
  $('newCityBtn').click();
  setPaused(false);
});
$('restartBtn').addEventListener('click', () => {
  newWorld(settings.seed);
  closeSheets();
  toast(`City ${settings.seed}`);
});
$('newCityBtn').addEventListener('click', () => {
  settings.seed = 1 + Math.floor(Math.random() * 999998);
  saveSettings();
  newWorld(settings.seed);
  closeSheets();
  toast(`City ${settings.seed}`);
});
$('addAgentBtn').addEventListener('click', () => {
  if (agentList().length >= MAX_AGENTS) return toast(`Up to ${MAX_AGENTS} agents`);
  const m = world.map;
  issue(world, { t: 'spawn', kind: AGENT, x: (m.spawnX * 1000) + 500, y: (m.spawnY * 1000) + 500 });
  snapshotPrev();
  scene.rebuildUnits();
  buildSquadChips();
  refreshButtons();
  toast(`Agent ${agentList().length} added at the start point`);
});
$('replayBtn').addEventListener('click', () => {
  const tuned = changes();
  const text = JSON.stringify(Object.keys(tuned).length ? { ...makeReplay(world), tuning: tuned } : makeReplay(world));
  navigator.clipboard?.writeText(text).then(
    () => toast(`Replay copied (${world.log.length} orders)`),
    () => toast('Copy was blocked by the browser'),
  );
});

/** Incidents the player knows about, where they appear to be (metres). */
function knownIncidents(): { id: number; kind: number; x: number; z: number; echo: boolean }[] {
  const out: { id: number; kind: number; x: number; z: number; echo: boolean }[] = [];
  for (const inc of world.incidents) {
    const v = incidentView(world, inc, settings.fogMode !== 'off');
    if (!v) continue;
    const echo = v === 'echo';
    out.push({ id: inc.id, kind: inc.kind, x: mm(echo ? inc.ex : inc.x), z: mm(echo ? inc.ey : inc.y), echo });
  }
  return out;
}

function jumpToAlert(): void {
  const list = knownIncidents();
  const inc = list[list.length - 1];
  if (!inc) return toast('No active alerts');
  jump(inc.x, inc.z, Math.min(rig.t.dist, 45));
}

let testKind = 0;
/** Test helper: make an event happen at a map point (metres). Logged like any order. */
function makeEvent(kind: number, x: number, z: number): void {
  const k = EVENT_KINDS[kind];
  if (!k) return;
  issue(world, { t: 'event', kind, x: Math.round(x * 1000), y: Math.round(z * 1000) });
  toast(`${k.label} made here`);
}

// ------------------------------------------------------------ camera puck

{
  const puck = $('puck');
  let id = -1;
  let lx = 0;
  let ly = 0;
  let moved = 0;
  puck.addEventListener('pointerdown', (e) => {
    id = e.pointerId;
    lx = e.clientX;
    ly = e.clientY;
    moved = 0;
    puck.setPointerCapture(id);
    e.preventDefault();
  });
  puck.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - lx;
    const dy = e.clientY - ly;
    lx = e.clientX;
    ly = e.clientY;
    moved += Math.abs(dx) + Math.abs(dy);
    rig.rotate(-dx * 0.014, true);
    rig.tilt(-dy * 0.012, true);
  });
  const end = (e: PointerEvent): void => {
    if (e.pointerId !== id) return;
    id = -1;
    if (moved < 6) {
      // tap: toggle between top-down and isometric
      rig.t.pitch = rig.t.pitch > (PITCH_MAX + PITCH_ISO) / 2 ? PITCH_ISO : PITCH_MAX;
    }
  };
  puck.addEventListener('pointerup', end);
  puck.addEventListener('pointercancel', end);
}

// ------------------------------------------------------------ minimap input

{
  const el = $('mini');
  let down = false;
  const go = (e: PointerEvent, first: boolean): void => {
    const [x, z] = mini.toWorld(e.clientX, e.clientY);
    if (first) pushHistory();
    follow = false;
    rig.vx = rig.vz = 0;
    rig.t.x = x;
    rig.t.z = z;
    if (!first) {
      rig.c.x = rig.t.x;
      rig.c.z = rig.t.z;
    }
  };
  el.addEventListener('pointerdown', (e) => {
    down = true;
    el.setPointerCapture(e.pointerId);
    go(e, true);
    refreshButtons();
    e.preventDefault();
  });
  el.addEventListener('pointermove', (e) => down && go(e, false));
  const up = (): void => {
    down = false;
    miniHeld = false;
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  // a turning minimap stays still while dragged, so the point under the finger holds
  el.addEventListener('pointerdown', () => (miniHeld = true), { capture: true });
}

// ------------------------------------------------------------ canvas input

type Mode = 'none' | 'tap' | 'pan' | 'orbit' | 'box' | 'facing' | 'multi' | 'rightPending' | 'duty';
interface Ptr {
  x: number;
  y: number;
  x0: number;
  y0: number;
  t0: number;
  type: string;
}
const ptrs = new Map<number, Ptr>();
let mode: Mode = 'none';
let boxAdd = false;
let longTimer = 0;
/** How long the left mouse button is held still before a press turns into a facing drag. */
const MOUSE_HOLD_MS = 350;
let orderPoint: [number, number, number] | null = null;
let orderQueue = false;
let multiBase: { mx: number; my: number; d: number; a: number } | null = null;
let panSamples: { t: number; dx: number; dz: number }[] = [];
let lastTap = { t: 0, id: -1 as number | null };
let mouseIn = false;
let spaceHeld = false;
/** Ctrl (or Cmd) as the keyboard last reported it: a fallback for browsers whose pointer events drop the flag. */
let ctrlHeld = false;
let spacePanned = false;
/** The order press came from Ctrl+click (a plain click on an agent still toggles it). */
let ctrlOrder = false;
let mouseX = 0;
let mouseY = 0;
const boxEl = $('boxsel');
const modeTag = $('modeTag');

function showBox(x0: number, y0: number, x1: number, y1: number): void {
  boxEl.style.display = 'block';
  boxEl.style.left = `${Math.min(x0, x1)}px`;
  boxEl.style.top = `${Math.min(y0, y1)}px`;
  boxEl.style.width = `${Math.abs(x1 - x0)}px`;
  boxEl.style.height = `${Math.abs(y1 - y0)}px`;
}
function hideBox(): void {
  boxEl.style.display = 'none';
}

function facingFrom(x: number, y: number): [number, number] | undefined {
  if (!orderPoint) return undefined;
  // read the drag on the plane of the order point, so a roof order turns true
  const h = orderPoint[2];
  const g = h > 0 ? rig.pointAt(x, y, () => h) : rig.groundAt(x, y);
  if (!g) return undefined;
  const dx = g.x - orderPoint[0];
  const dz = g.z - orderPoint[1];
  const len = Math.hypot(dx, dz);
  facingSpacing = spacingForDrag(len);
  if (len < 1.2) return undefined;
  return [dx / len, dz / len];
}

/** A long facing drag also sets the frontage: the arrow reaches the end of the
 *  line, so the width is twice the drag. Short drags keep the spacing setting. */
function spacingForDrag(len: number): number | null {
  if (len < 2.5 || selected.size < 2) return null;
  const offs = slotOffsets(formation, selected.size, 1000);
  const units = (Math.max(...offs.map((o) => o.r)) - Math.min(...offs.map((o) => o.r))) / 1000;
  if (units <= 0) return null;
  return Math.max(700, Math.min(6000, Math.round((2 * len * 1000) / units)));
}

function updateFacingPreview(x: number, y: number): void {
  if (!orderPoint) return;
  const f = facingFrom(x, y);
  // say when the drag has started setting the width, and how far apart they'll stand
  modeTag.textContent = facingSpacing
    ? `Width set: ${(facingSpacing / 1000).toFixed(1)} m apart. Release to send`
    : selected.size > 1
      ? 'Drag to set facing; drag further out to set the width. Release to send'
      : 'Drag to set facing, release to send';
  const plan = previewFor(orderPoint[0], orderPoint[1], f, orderQueue);
  scene.setPreview(plan, true);
  previewHold = 0;
}

function beginFacing(sx: number, sy: number, shift = false): boolean {
  const g = orderAt(sx, sy);
  if (!g || selected.size === 0 || !inMap(g.x, g.z)) return false;
  orderPoint = [g.x, g.z, g.y];
  orderQueue = wantQueue(shift);
  facingSpacing = null;
  mode = 'facing';
  modeTag.style.display = 'block';
  updateFacingPreview(sx, sy);
  return true;
}

function endFacing(x: number, y: number, send: boolean): void {
  modeTag.style.display = 'none';
  if (send && orderPoint) order(orderPoint[0], orderPoint[1], facingFrom(x, y), orderQueue);
  else scene.setPreview(null, false);
  orderPoint = null;
  facingSpacing = null;
}

/** Press with an order armed: the press is the centre; a drag before release sets the ring. */
function beginDutyDrag(sx: number, sy: number): Mode {
  const g = orderAt(sx, sy);
  if (!g || !inMap(g.x, g.z)) return 'tap';
  dutyDrag = { cx: g.x, cz: g.z, r: DUTY_DEFAULT_R[dutyArmed], dragged: false };
  return 'duty';
}
function endDutyDrag(): void {
  dutyDrag = null;
  dutyPreview = null;
}

function tapAt(x: number, y: number, add: boolean, radius: number): void {
  if (rangePlace(x, y)) return;
  const id = pickAgent(x, y, radius);
  const now = performance.now();
  if (id !== null) {
    if (add) toggleSelected(id);
    else setSelection(withGroup(id));
    if (lastTap.id === id && now - lastTap.t < 350) focusSelection();
    lastTap = { t: now, id };
    return;
  }
  lastTap = { t: now, id: null };
  if (selected.size === 0) {
    // with nobody selected, tapping a body still opens its pick-up list
    const g = orderAt(x, y);
    const loot = g ? bodyLoot(g.x, g.z) : [];
    if (loot.length) openLoot(loot);
    return;
  }
  if (!settings.leftMove && !add && !routeArmed && !dutyArmed) return;
  if (!add && !routeArmed && !dutyArmed && boardTap(x, y)) return;
  const g = orderAt(x, y);
  if (g) order(g.x, g.z, undefined, wantQueue(add));
}

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('pointerdown', (e) => {
  canvas.focus({ preventScroll: true });
  canvas.setPointerCapture(e.pointerId);
  const p: Ptr = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now(), type: e.pointerType };
  ptrs.set(e.pointerId, p);
  rig.vx = rig.vz = 0;

  if (e.pointerType === 'mouse') {
    boxAdd = e.shiftKey;
    ctrlOrder = false;
    // Ctrl (or Cmd+Shift) with agents selected gives orders, like the right button:
    // click to send, drag to set the facing and, further out, the width
    // (on a Mac, Ctrl+click is also the system's right click: some browsers report it as the
    // right button, some as the left with the flag set, and some drop the flag, so all three count)
    const ctrl = e.ctrlKey || ctrlHeld;
    const orderMod = (e.button === 0 || e.button === 2) && !spaceHeld && selected.size > 0 && (ctrl || (e.metaKey && e.shiftKey));
    if (orderMod) {
      mode = 'rightPending';
      ctrlOrder = true;
    } else if (e.button === 0 && (spaceHeld || e.ctrlKey || e.metaKey)) {
      // grab-and-drag pan, like one finger on a touch screen
      mode = 'pan';
      spacePanned = spaceHeld;
      canvas.style.cursor = 'grabbing';
    } else if (e.button === 0 && e.altKey) mode = 'orbit';
    else if (e.button === 0) mode = boxArmed ? 'box' : dutyArmed ? beginDutyDrag(p.x0, p.y0) : 'tap';
    // press and hold the left button still, with agents selected and not on an agent:
    // the press becomes the destination and dragging sets the facing and spread, as on touch
    clearTimeout(longTimer);
    if (mode === 'tap' && selected.size > 0 && pickAgent(p.x0, p.y0, 18) === null) {
      const shift = e.shiftKey;
      longTimer = window.setTimeout(() => {
        if (mode !== 'tap' || Math.hypot(p.x - p.x0, p.y - p.y0) > 5) return;
        beginFacing(p.x0, p.y0, shift);
      }, MOUSE_HOLD_MS);
    }
    else if (e.button === 1) mode = e.shiftKey ? 'orbit' : 'pan';
    else if (e.button === 2) mode = selected.size ? 'rightPending' : 'pan';
    if (mode === 'pan') follow = false;
    return;
  }

  // touch / pen
  if (ptrs.size === 1) {
    if (boxArmed) {
      mode = 'box';
      boxAdd = false;
      return;
    }
    if (dutyArmed) {
      // no long press while an order waits: the press sets the centre, the drag the ring
      mode = beginDutyDrag(p.x0, p.y0);
      return;
    }
    mode = 'tap';
    clearTimeout(longTimer);
    longTimer = window.setTimeout(() => {
      if (mode !== 'tap') return;
      try {
        navigator.vibrate?.(12);
      } catch {
        /* not supported */
      }
      if (!beginFacing(p.x0, p.y0)) {
        mode = 'box';
        boxAdd = false;
        showBox(p.x0, p.y0, p.x, p.y);
      }
    }, 380);
  } else if (ptrs.size === 2) {
    clearTimeout(longTimer);
    if (mode === 'facing') endFacing(0, 0, false);
    endDutyDrag();
    hideBox();
    mode = 'multi';
    follow = false;
    multiBase = multiState();
  }
});

function multiState(): { mx: number; my: number; d: number; a: number } | null {
  const [a, b] = [...ptrs.values()];
  if (!a || !b) return null;
  return {
    mx: (a.x + b.x) / 2,
    my: (a.y + b.y) / 2,
    d: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)),
    a: Math.atan2(b.y - a.y, b.x - a.x),
  };
}

canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') {
    mouseIn = true;
    mouseX = e.clientX;
    mouseY = e.clientY;
  }
  const p = ptrs.get(e.pointerId);
  if (!p) return;
  // the button came up where we never heard it (a Mac's Ctrl+click menu can swallow the release):
  // finish the order there rather than leave it stuck to the pointer
  if (p.type === 'mouse' && e.buttons === 0 && (mode === 'rightPending' || mode === 'facing')) {
    p.x = e.clientX;
    p.y = e.clientY;
    finishPointer(e, false);
    return;
  }
  const lx = p.x;
  const ly = p.y;
  p.x = e.clientX;
  p.y = e.clientY;
  const moved = Math.hypot(p.x - p.x0, p.y - p.y0);
  const touch = p.type !== 'mouse';

  switch (mode) {
    case 'duty':
      if (dutyDrag && (dutyDrag.dragged || moved > (touch ? 10 : 5))) {
        const g = orderAt(p.x, p.y);
        if (g) {
          const r = Math.round(Math.hypot(g.x - dutyDrag.cx, g.z - dutyDrag.cz) * 1000);
          dutyDrag.r = Math.max(DUTY_MIN_R, Math.min(DUTY_MAX_R, r));
          dutyDrag.dragged = true;
          dutyPreview = [dutyArmed, Math.round(dutyDrag.cx * 1000), Math.round(dutyDrag.cz * 1000), dutyDrag.r];
          modeTag.textContent = `${Math.round(dutyDrag.r / 1000)} m ${dutyArmed === 1 ? 'zone' : 'ring'}: release to send`;
          modeTag.style.display = 'block';
        }
      }
      break;
    case 'tap':
      if (moved > (touch ? 10 : 5)) {
        clearTimeout(longTimer);
        if (touch) {
          mode = 'pan';
          follow = false;
          panSamples = [];
        } else {
          mode = 'box';
        }
      }
      if (mode === 'box') showBox(p.x0, p.y0, p.x, p.y);
      if (mode === 'pan') doPan(lx, ly, p.x, p.y);
      break;
    case 'pan':
      doPan(lx, ly, p.x, p.y);
      break;
    case 'orbit':
      rig.rotate(-(p.x - lx) * 0.008, true);
      rig.tilt((p.y - ly) * 0.006, true);
      break;
    case 'box':
      showBox(p.x0, p.y0, p.x, p.y);
      break;
    case 'rightPending':
      if (moved > 5) beginFacing(p.x0, p.y0, e.shiftKey);
      break;
    case 'facing':
      updateFacingPreview(p.x, p.y);
      break;
    case 'multi': {
      const s = multiState();
      if (!s || !multiBase) break;
      rig.panScreen(multiBase.mx, multiBase.my, s.mx, s.my);
      rig.zoomAt(s.mx, s.my, multiBase.d / s.d, true);
      let da = s.a - multiBase.a;
      if (da > Math.PI) da -= Math.PI * 2;
      if (da < -Math.PI) da += Math.PI * 2;
      rig.rotateAround(s.mx, s.my, da);
      multiBase = s;
      break;
    }
  }
});

function doPan(lx: number, ly: number, x: number, y: number): void {
  const [dx, dz] = rig.panScreen(lx, ly, x, y);
  const now = performance.now();
  panSamples.push({ t: now, dx, dz });
  while (panSamples.length && now - panSamples[0].t > 100) panSamples.shift();
}

function finishPointer(e: PointerEvent, cancelled: boolean): void {
  const p = ptrs.get(e.pointerId);
  if (!p) return;
  ptrs.delete(e.pointerId);
  const touch = p.type !== 'mouse';
  clearTimeout(longTimer);

  if (mode === 'multi') {
    if (ptrs.size === 1) {
      // continue panning with the remaining finger
      const rest = [...ptrs.values()][0];
      rest.x0 = rest.x;
      rest.y0 = rest.y;
      mode = 'pan';
      panSamples = [];
    } else if (ptrs.size === 0) mode = 'none';
    return;
  }
  if (ptrs.size > 0) return;

  // Ctrl+Shift (or Cmd+Shift) with a click: the point is a hold point
  holdMod = (e.ctrlKey || e.metaKey) && e.shiftKey;
  if (!cancelled) {
    switch (mode) {
      case 'tap':
        tapAt(p.x, p.y, e.shiftKey || e.ctrlKey || e.metaKey, touch ? 34 : 18);
        break;
      case 'duty': {
        const d = dutyDrag;
        endDutyDrag();
        if (d && d.dragged && selected.size) giveDuty(d.cx, d.cz, d.r);
        else tapAt(p.x0, p.y0, false, touch ? 34 : 18);
        break;
      }
      case 'rightPending': {
        // Ctrl+click on an agent still adds or removes it from the selection
        if (ctrlOrder && pickAgent(p.x, p.y, 18) !== null) {
          holdMod = false;
          tapAt(p.x, p.y, true, 18);
          break;
        }
        if (!e.shiftKey && !routeArmed && !dutyArmed && boardTap(p.x, p.y)) break;
        const g = orderAt(p.x, p.y);
        if (g) order(g.x, g.z, undefined, wantQueue(e.shiftKey));
        break;
      }
      case 'facing':
        endFacing(p.x, p.y, true);
        break;
      case 'box':
        if (Math.hypot(p.x - p.x0, p.y - p.y0) > 6) selectInRect(p.x0, p.y0, p.x, p.y, boxAdd);
        boxArmed = false;
        refreshButtons();
        break;
      case 'pan': {
        const now = performance.now();
        const recent = panSamples.filter((s) => now - s.t < 80);
        if (touch && recent.length >= 2) {
          const span = (now - recent[0].t) / 1000 || 0.016;
          const sx = recent.reduce((a, s) => a + s.dx, 0);
          const sz = recent.reduce((a, s) => a + s.dz, 0);
          rig.vx = sx / span;
          rig.vz = sz / span;
          const v = Math.hypot(rig.vx, rig.vz);
          const cap = rig.t.dist * 4;
          if (v > cap) {
            rig.vx *= cap / v;
            rig.vz *= cap / v;
          }
        }
        break;
      }
    }
  } else if (mode === 'facing') endFacing(0, 0, false);
  endDutyDrag();
  hideBox();
  modeTag.style.display = 'none';
  mode = 'none';
  canvas.style.cursor = spaceHeld ? 'grab' : '';
}
canvas.addEventListener('pointerup', (e) => finishPointer(e, false));
canvas.addEventListener('pointercancel', (e) => {
  // a mouse order in progress survives the browser cancelling the pointer (a Mac's Ctrl+click
  // menu can): it finishes when the button is seen up again
  if (e.pointerType === 'mouse' && (mode === 'rightPending' || mode === 'facing')) return;
  finishPointer(e, true);
});
// Firefox on a Mac turns Ctrl+click into a right-button press but releases the left button,
// so no pointerup ever comes for that press: any mouse button coming up ends a mouse order
window.addEventListener(
  'mouseup',
  (e) => {
    if (mode !== 'rightPending' && mode !== 'facing') return;
    for (const [id, p] of ptrs) {
      if (p.type !== 'mouse') continue;
      p.x = e.clientX;
      p.y = e.clientY;
      const ev = { pointerId: id, pointerType: 'mouse', clientX: e.clientX, clientY: e.clientY, buttons: 0, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey };
      finishPointer(ev as unknown as PointerEvent, false);
      break;
    }
  },
  true,
);
canvas.addEventListener('pointerleave', (e) => {
  if (e.pointerType === 'mouse') mouseIn = false;
});

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
    const dy = e.deltaY * unit;
    const dx = e.deltaX * unit;
    const rs = settings.invertRotate ? -1 : 1;
    const ts = settings.invertTilt ? -1 : 1;
    const zoomBy = (): void => {
      // trackpad pinch sends small deltas, a mouse notch about 100
      const k = Math.max(-0.35, Math.min(0.35, dy * (Math.abs(dy) < 40 ? 0.01 : 0.0018)));
      rig.zoomAt(e.clientX, e.clientY, Math.exp(k), Math.abs(dy) < 40);
    };
    if (e.ctrlKey || e.metaKey) {
      zoomBy();
    } else if (e.shiftKey) {
      rig.rotate((dy || dx) * 0.003 * rs, true);
    } else if (e.altKey) {
      // the other of zoom and tilt
      if (settings.wheelTilt) zoomBy();
      else rig.tilt(-dy * 0.0016 * ts);
    } else if (settings.wheelPan) {
      follow = false;
      rig.panScreen(e.clientX, e.clientY, e.clientX - dx, e.clientY - dy);
    } else {
      // scroll left and right rotates; ignore a small sideways drift on a vertical scroll
      // (and the reverse) so a plain scroll does one thing
      const ax = Math.abs(dx);
      const ay = Math.abs(dy);
      if (ax > ay * 0.3) rig.rotate(dx * 0.003 * rs, true);
      if (ay > ax * 0.3) {
        // scroll up looks more from above, scroll down lowers towards a side view (inverted: the reverse)
        if (settings.wheelTilt) rig.tilt(-dy * 0.0016 * ts);
        else zoomBy();
      }
    }
  },
  { passive: false },
);

document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());

// ------------------------------------------------------------ keyboard

const held = new Set<string>();
const keyTaps = new Map<string, number>();
window.addEventListener('keydown', (e) => {
  const tgt = e.target as HTMLElement;
  if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'SELECT')) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  ctrlHeld = e.key === 'Control' || e.ctrlKey;
  if (e.metaKey || e.ctrlKey) return;
  held.add(e.code);
  if (e.repeat) return;
  const fv = ['F2', 'F3', 'F4'].indexOf(e.key);
  if (fv >= 0) {
    if (e.shiftKey) saveView(fv);
    else goView(fv);
    e.preventDefault();
    return;
  }
  const digit = /^Digit(\d)$/.exec(e.code);
  if (digit && e.altKey) {
    // Alt+1..4 selects a subgroup (twice: look at it); Alt+Shift+1..4 puts the selection in it, Alt+Shift+0 takes it out
    const n = Number(digit[1]);
    if (e.shiftKey && selected.size && n <= SUBGROUPS) {
      const ids = [...selected];
      setSubgroup(ids, n);
      toast(n ? `Subgroup ${n}: ${ids.length} agent${ids.length > 1 ? 's' : ''}` : 'Subgroup cleared');
    } else if (n >= 1 && n <= SUBGROUPS) pickGroup(n);
    e.preventDefault();
    return;
  }
  if (digit) {
    const n = Number(digit[1]);
    const ids = agentList();
    const now = performance.now();
    const last = keyTaps.get(e.code) ?? 0;
    keyTaps.set(e.code, now);
    if (n === 0) setSelection(ids);
    else if (ids[n - 1] !== undefined) {
      if (e.shiftKey) toggleSelected(ids[n - 1]);
      else setSelection(withGroup(ids[n - 1]));
    }
    if (now - last < 350) focusSelection();
    e.preventDefault();
    return;
  }
  if (k === 'u' && selected.size) {
    // put the selection in the next subgroup (none -> 1 -> ... -> 4 -> none)
    const ids = [...selected];
    const g = ((subgroup.get(ids[0]) ?? 0) + 1) % (SUBGROUPS + 1);
    setSubgroup(ids, g);
    toast(g ? `Subgroup ${g}: ${ids.length} agent${ids.length > 1 ? 's' : ''}` : 'Subgroup cleared');
    return;
  }
  const forms: Record<string, Formation> = { z: 'line', x: 'wedge', c: 'column', v: 'box', b: 'spread' };
  if (forms[k]) {
    formation = forms[k];
    refreshButtons();
    toast(`Formation: ${formation}`);
    return;
  }
  switch (k) {
    case 'g':
      spacingIdx = (spacingIdx + 1) % SPACINGS.length;
      refreshButtons();
      toast(`Spacing: ${SPACING_NAMES[spacingIdx]}`);
      break;
    case 't':
      $('togetherBtn').click();
      break;
    case 'h':
      if (e.shiftKey) toggleHold();
      else stopSelected();
      break;
    case 'i':
      exitSelected();
      break;
    case ' ':
      // tap Space to focus; hold Space and drag to pan (focus happens on release if no drag)
      spaceHeld = true;
      spacePanned = false;
      canvas.style.cursor = 'grab';
      e.preventDefault();
      break;
    case 'l':
      $('followBtn').click();
      break;
    case 'j':
      jumpToAlert();
      break;
    case 'k':
      setStance((stance + 1) % STANCES.length);
      break;
    case 'n': {
      // test event under the mouse, cycling through the kinds
      const p = mouseIn ? rig.groundAt(mouseX, mouseY) : null;
      makeEvent(testKind, p ? p.x : rig.t.x, p ? p.z : rig.t.z);
      testKind = (testKind + 1) % EVENT_KINDS.length;
      break;
    }
    case 'Backspace':
      back();
      e.preventDefault();
      break;
    case 'p':
      setPaused(!paused);
      break;
    case ',':
      setSpeed(SPEEDS[Math.max(0, SPEEDS.indexOf(speed) - 1)]);
      toast(`Speed ${speed}×`);
      break;
    case '.':
      setSpeed(SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(speed) + 1)]);
      toast(`Speed ${speed}×`);
      break;
    case 'm':
      jumpToObjective();
      break;
    case 'o':
      settings.ortho = !settings.ortho;
      rig.useOrtho = settings.ortho;
      saveSettings();
      toast(settings.ortho ? 'Orthographic camera' : 'Perspective camera');
      break;
    case '?':
      openSheet('helpSheet');
      break;
    case 'y':
      // Fire here -> Guard -> Patrol -> off
      armDuty(dutyArmed === 3 ? 3 : dutyArmed + 1);
      break;
    case 'Escape':
      if (document.querySelector('.sheet.open')) closeSheets();
      else if (rangeArm) {
        rangeArm = null;
        syncRange();
      } else if (holdPtArmed) armHoldPoint();
      else if (dutyArmed) armDuty(dutyArmed);
      else if (mode === 'facing') {
        endFacing(0, 0, false);
        mode = 'none';
      } else if (routeArmed) {
        setRoute(false);
      } else {
        selected.clear();
        follow = false;
        refreshButtons();
      }
      break;
    case '+':
    case '=':
      rig.zoomAt(rig.w / 2, rig.h / 2, 0.75);
      break;
    case '-':
    case '_':
      rig.zoomAt(rig.w / 2, rig.h / 2, 1 / 0.75);
      break;
  }
});
window.addEventListener('keyup', (e) => {
  held.delete(e.code);
  if (e.key === 'Control' || !e.ctrlKey) ctrlHeld = false;
  if (e.code === 'Space' && spaceHeld) {
    spaceHeld = false;
    if (mode !== 'pan') canvas.style.cursor = '';
    if (!spacePanned) focusSelection();
  }
});
window.addEventListener('blur', () => {
  held.clear();
  spaceHeld = false;
  ctrlHeld = false;
  canvas.style.cursor = '';
});

function keyboardCamera(dt: number): void {
  const pan = rig.t.dist * 1.1 * dt;
  let r = 0;
  let f = 0;
  if (held.has('KeyW') || held.has('ArrowUp')) f += pan;
  if (held.has('KeyS') || held.has('ArrowDown')) f -= pan;
  if (held.has('KeyA') || held.has('ArrowLeft')) r -= pan;
  if (held.has('KeyD') || held.has('ArrowRight')) r += pan;
  if (settings.edge && mouseIn && mode === 'none') {
    const m = 14;
    if (mouseX < m) r -= pan;
    if (mouseX > rig.w - m) r += pan;
    if (mouseY < m) f += pan;
    if (mouseY > rig.h - m) f -= pan;
  }
  if (r || f) {
    follow = false;
    rig.vx = rig.vz = 0;
    rig.panRelative(r, f);
  }
  if (held.has('KeyQ')) rig.rotate(1.8 * dt);
  if (held.has('KeyE')) rig.rotate(-1.8 * dt);
  if (held.has('KeyR')) rig.tilt(1.2 * dt);
  if (held.has('KeyF')) rig.tilt(-1.2 * dt);
}

// ------------------------------------------------------------ overlays

const badgeLayer = $('badges');
const badgePool: HTMLDivElement[] = [];
const edgePool: HTMLDivElement[] = [];
const stemPool: HTMLDivElement[] = [];
/** How high each agent's number floats (metres), eased so it glides rather than bobs. */
const labelLift = new Map<number, number>();
let labelClock = 0;
/** Tiles per side of a skyline cell, and how far (tiles) an agent's number looks for the tallest thing. */
const SKY_CELL = 8;
const LABEL_REACH = 32;
/** Seconds the floating numbers take to settle most of the way to a new height. */
const LABEL_EASE = 2.5;
let skyMap: { m: unknown; nx: number; ny: number; top: Float32Array } | null = null;
/** Tallest thing (metres) within a wide radius of a world point: buildings and the raised decks, by coarse cells. */
function skylineNear(x: number, z: number): number {
  const m = world.map;
  if (!skyMap || skyMap.m !== m) {
    const nx = Math.ceil(m.w / SKY_CELL);
    const ny = Math.ceil(m.h / SKY_CELL);
    const top = new Float32Array(nx * ny);
    const deckH = Math.max(m.rail?.h ?? 0, m.skyway?.h ?? 0) / 10 + 1.2;
    for (let ty = 0; ty < m.h; ty++) {
      for (let tx = 0; tx < m.w; tx++) {
        const i = ty * m.w + tx;
        const h = m.blocked[i] ? (m.height[i] || 10) / 10 : m.deck && m.deck[i] ? deckH : 0;
        const c = Math.floor(ty / SKY_CELL) * nx + Math.floor(tx / SKY_CELL);
        if (h > top[c]) top[c] = h;
      }
    }
    skyMap = { m, nx, ny, top };
  }
  const { nx, ny, top } = skyMap;
  const r = Math.ceil(LABEL_REACH / SKY_CELL);
  const cx = Math.floor(x / SKY_CELL);
  const cz = Math.floor(z / SKY_CELL);
  let best = 0;
  for (let cy = Math.max(0, cz - r); cy <= Math.min(ny - 1, cz + r); cy++) {
    for (let c = Math.max(0, cx - r); c <= Math.min(nx - 1, cx + r); c++) best = Math.max(best, top[cy * nx + c]);
  }
  return best;
}
function poolGet(pool: HTMLDivElement[], i: number, cls: string, withArrow: boolean): HTMLDivElement {
  let el = pool[i];
  if (!el) {
    el = document.createElement('div');
    el.className = cls;
    if (withArrow) el.innerHTML = '<span></span><i></i>';
    badgeLayer.appendChild(el);
    pool[i] = el;
    if (withArrow) {
      el.addEventListener('click', () => {
        const x = Number(el.dataset.x);
        const z = Number(el.dataset.z);
        const id = el.dataset.id ? Number(el.dataset.id) : null;
        if (id !== null && !Number.isNaN(id)) setSelection([id]);
        jump(x, z, Math.min(rig.t.dist, 40));
      });
    }
  }
  return el;
}

function drawOverlays(alpha: number): void {
  let bi = 0;
  let ei = 0;
  let si = 0;
  const now = performance.now();
  const dt = labelClock ? Math.min(0.25, (now - labelClock) / 1000) : 0;
  labelClock = now;
  const ease = 1 - Math.exp(-dt / LABEL_EASE);
  const W = rig.w;
  const H = rig.h;
  const inset = 30;
  const topInset = 60;
  const ids = agentList();
  const place = (x: number, z: number, label: string, cls: string, id: number | null, foot = 0, top = 1.15): void => {
    const p = rig.project(x, foot + 1.15, z);
    const behind = p.z > 1;
    if (!behind && p.x > 0 && p.x < W && p.y > 0 && p.y < H) {
      if (cls === 'inc') return;
      // the number floats high over the agent; when that is above the screen's top, it waits at the edge
      const up = rig.project(x, top, z);
      const q = up.z <= 1 ? up : rig.project(x, foot + 2.6, z);
      if (q.y < 22) q.y = 22;
      const sel = id !== null && selected.has(id);
      const b = poolGet(badgePool, bi++, 'badge', false);
      b.style.display = 'block';
      b.style.left = `${q.x}px`;
      b.style.top = `${q.y}px`;
      b.textContent = label;
      b.classList.toggle('sel', sel);
      // a faint line from the number down toward the agent's head, fading out just short of it
      const head = rig.project(x, foot + 1.9, z);
      const dx = head.x - q.x;
      const dy = head.y - q.y;
      const len = Math.hypot(dx, dy) - 8;
      if (len > 6 && head.z <= 1) {
        const st = poolGet(stemPool, si++, 'stem', false);
        st.style.display = 'block';
        st.style.left = `${q.x}px`;
        st.style.top = `${q.y}px`;
        st.style.height = `${len}px`;
        st.style.transform = `rotate(${Math.atan2(dy, dx) - Math.PI / 2}rad)`;
        st.classList.toggle('sel', sel);
      }
      return;
    }
    let dx = p.x - W / 2;
    let dy = p.y - H / 2;
    if (behind) {
      dx = -dx;
      dy = -dy;
    }
    const sx = (W / 2 - inset) / Math.max(1e-6, Math.abs(dx));
    const sy = (H / 2 - topInset) / Math.max(1e-6, Math.abs(dy));
    const s = Math.min(sx, sy);
    const e = poolGet(edgePool, ei++, 'edge', true);
    e.style.display = 'flex';
    e.className = cls === 'inc' ? 'edge inc' : 'edge';
    e.style.left = `${W / 2 + dx * s}px`;
    e.style.top = `${H / 2 + dy * s}px`;
    (e.firstChild as HTMLElement).textContent = label;
    (e.lastChild as HTMLElement).style.transform = `rotate(${Math.atan2(dy, dx)}rad) translateX(16px)`;
    e.dataset.x = String(x);
    e.dataset.z = String(z);
    e.dataset.id = id === null ? '' : String(id);
  };
  world.units.forEach((u, i) => {
    if (u.kind !== AGENT) return;
    const x = mm(prev[i * 2] + (u.x - prev[i * 2]) * alpha);
    const z = mm(prev[i * 2 + 1] + (u.y - prev[i * 2 + 1]) * alpha);
    const foot = standY(world.map, u.layer, prev[i * 2] + (u.x - prev[i * 2]) * alpha, prev[i * 2 + 1] + (u.y - prev[i * 2 + 1]) * alpha);
    // float the number just clear of the local skyline, or a little over the agent's head
    const want = Math.max(foot + 2.6, skylineNear(x, z) + 1.4);
    const was = labelLift.get(u.id);
    const lift = was === undefined ? want : was + (want - was) * ease;
    labelLift.set(u.id, lift);
    place(x, z, String(ids.indexOf(u.id) + 1), '', u.id, foot, lift);
  });
  for (const inc of knownIncidents()) place(inc.x, inc.z, inc.echo ? '?' : '!', 'inc', null);
  for (let i = bi; i < badgePool.length; i++) badgePool[i].style.display = 'none';
  for (let i = ei; i < edgePool.length; i++) edgePool[i].style.display = 'none';
  for (let i = si; i < stemPool.length; i++) stemPool[i].style.display = 'none';
}

function updatePuck(): void {
  const dot = $('puckDot');
  const puck = $('puck');
  const size = puck.clientWidth;
  const t = (rig.c.pitch - PITCH_MIN) / (PITCH_MAX - PITCH_MIN); // 0 low .. 1 top-down
  const r = size / 2 - 22;
  dot.style.top = `${size / 2 - 11 + (0.5 - t) * 2 * r}px`;
  dot.style.left = `${size / 2 - 11}px`;
  $('compass').style.transform = `rotate(${rig.c.yaw}rad)`;
}

// ------------------------------------------------------------ loop

function resize(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  scene.resize(w, h);
  rig.resize(w, h);
  refreshButtons();
}
window.addEventListener('resize', resize);

let lastT = performance.now();
let statT = 0;
let chipT = 0;
// contact: a new enemy in sight, or the squad taking fire after a quiet spell
let lastHurtSeen = -1;
/** Last tick an enemy was in sight or an agent was hit; a fight is over after FIGHT_OVER quiet. */
let lastFightTick = -100000;
const FIGHT_OVER = 20 * TICK_HZ;
/** Game time after one contact pause before another can happen. */
function checkContact(): boolean {
  const w = world;
  const m = w.map;
  let inSight = 0;
  // a squad passing as people on the street isn't in a fight with gangs who haven't made it
  const armed = w.units.some((u) => u.kind === AGENT && u.hp > 0 && !u.ride && STANCES[u.stance].id !== 'covert');
  for (const u of w.units) {
    if ((u.kind !== HOSTILE && u.kind !== POLICE) || u.hp <= 0) continue;
    if (!u.alert && (u.kind === POLICE || !armed)) continue;
    const tx = Math.floor(u.x / 1000);
    const ty = Math.floor(u.y / 1000);
    if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h || !w.vision.vis[ty * m.w + tx]) continue;
    inSight++;
  }
  const hurt = w.squadHurtTick > lastHurtSeen && w.squadHurtTick >= 0;
  if (hurt) lastHurtSeen = w.squadHurtTick;
  if (!inSight && !hurt) return false;
  // stop once when a fight starts, not again for every newcomer while it goes on
  const ongoing = w.tick - lastFightTick <= FIGHT_OVER;
  lastFightTick = w.tick;
  if (!ongoing) sound.cue('contact');
  if (ongoing || settings.onContact === 'off') return false;
  const what = !inSight ? 'Squad under fire' : `Contact: ${inSight} ${inSight === 1 ? 'enemy' : 'enemies'} in sight`;
  if (settings.onContact === 'slow') {
    if (speed > 0.25) {
      speed = 0.25;
      refreshButtons();
    }
    toast(`${what}. Slowed to ¼×.`, 3500);
    return false;
  }
  paused = true;
  refreshButtons();
  toast(`${what}. Paused: give orders, then press ▶ to carry on.`, 4500);
  return true;
}

/** Shots, blasts and sirens since the last frame, heard from where the camera looks. */
function playSounds(): void {
  sound.listen(rig.c.x, rig.c.z, rig.c.yaw);
  const m = world.map;
  const hidden = (x: number, y: number): boolean => {
    if (settings.fogMode === 'off') return false;
    const tx = Math.floor(x / 1000);
    const ty = Math.floor(y / 1000);
    return tx < 0 || ty < 0 || tx >= m.w || ty >= m.h || !world.vision.vis[ty * m.w + tx];
  };
  let top = lastShotHeard;
  for (const s of world.shots) {
    if (s.tick <= lastShotHeard) continue;
    if (s.tick > top) top = s.tick;
    sound.shot(WEAPONS[s.weapon]?.id ?? 'pistol', mm(s.x0), mm(s.y0), hidden(s.x0, s.y0));
  }
  lastShotHeard = top;
  for (const inc of world.incidents) {
    if (incidentsHeard.has(inc.id)) continue;
    incidentsHeard.add(inc.id);
    if (world.tick - inc.tick > 10) continue; // already going when the city was built or loaded
    const x = mm(inc.x);
    const z = mm(inc.y);
    const muf = hidden(inc.x, inc.y);
    const id = EVENT_KINDS[inc.kind]?.id;
    if (id === 'explosion') sound.boom(x, z, muf);
    else if (id === 'crash') sound.crash(x, z, muf);
    else if (id === 'alarm') sound.alarm(x, z, muf);
    else if (id === 'fire') sound.ignite(x, z, muf);
  }
  const sirens: SirenSrc[] = [];
  if (!paused) {
    for (const v of world.vehicles) {
      if (!v.unload || v.mode !== DRIVEN || v.wreck || (v.role !== 1 && v.role !== 3 && v.role !== 4)) continue;
      sirens.push({ id: v.id, kind: v.role, x: mm(v.x), z: mm(v.y), muffled: hidden(v.x, v.y) });
    }
  }
  sound.sirensUpdate(sirens);
}

function frame(now: number): void {
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  fps = fps * 0.95 + (dt > 0 ? 1 / dt : 60) * 0.05;

  if (!paused) {
    acc += dt * 1000 * speed;
    let n = 0;
    while (acc >= TICK_MS && n < 8) {
      snapshotPrev();
      const t0 = performance.now();
      step(world);
      tickCost = tickCost * 0.9 + (performance.now() - t0) * 0.1;
      acc -= TICK_MS;
      n++;
      if (checkContact()) {
        acc = 0;
        break;
      }
    }
    if (n === 8) acc = 0;
  }
  if (prev.length !== world.units.length * 2) snapshotPrev();
  if (rangeMode && world.tick % 10 === 0) syncRange();
  syncExitBtn();
  syncHoldBtn();
  const alpha = Math.min(1, acc / TICK_MS);

  keyboardCamera(dt);
  if (follow) {
    const c = selectionCentre();
    if (c) {
      rig.t.x = c[0];
      rig.t.z = c[1];
    } else follow = false;
  }
  rig.update(dt);

  if (previewHold > 0) {
    previewHold -= dt;
    if (previewHold <= 0 && mode !== 'facing') scene.setPreview(null, false);
  }

  playSounds();

  // alerts
  const known = knownIncidents();
  for (const inc of known) {
    const key = inc.echo ? -inc.id : inc.id;
    if (seenIncidents.has(inc.id) || seenIncidents.has(key)) continue;
    seenIncidents.add(key);
    if (!inc.echo) seenIncidents.add(inc.id);
    const label = EVENT_KINDS[inc.kind]?.label ?? 'Alert';
    toast(`${label} ${inc.echo ? 'heard' : 'spotted'}. Press J or tap ! to jump there.`);
  }
  // pickups
  for (const id of agentList()) {
    const u = unitById(world, id);
    if (!u) continue;
    const had = carried.get(id);
    if (had !== undefined && u.inv.length > had) {
      toast(`Agent ${agentList().indexOf(id) + 1} picked up the ${WEAPONS[u.inv[u.inv.length - 1]].label.toLowerCase()}`);
      pickups++;
    }
    carried.set(id, u.inv.length);
  }
  watchMission();
  // police: a new car on its way is heard as sirens
  if (world.squads.length > squadsSeen) toast('Sirens: police arriving');
  squadsSeen = world.squads.length;
  // casualties
  for (const u of world.units) {
    if (u.hp > 0 || u.kind === CIVILIAN || downSeen.has(u.id)) continue;
    downSeen.add(u.id);
    if (u.kind === AGENT) {
      selected.delete(u.id);
      toast(`Agent ${agentList().indexOf(u.id) + 1} is down`);
      sound.cue('down');
      refreshButtons();
    } else if (u.kind === POLICE) {
      if (settings.fogMode === 'off' || world.vision.vis[Math.floor(u.y / 1000) * world.map.w + Math.floor(u.x / 1000)]) toast('Officer down');
    } else if (settings.fogMode === 'off' || world.vision.vis[Math.floor(u.y / 1000) * world.map.w + Math.floor(u.x / 1000)]) {
      const left = world.units.filter((v) => v.kind === HOSTILE && v.hp > 0).length;
      toast(left ? `Hostile down. ${left} left.` : 'All hostiles down');
    }
  }
  chipT += dt;
  if (chipT > 0.2) {
    chipT = 0;
    updateObjective();
    document.querySelectorAll<HTMLButtonElement>('#squadRow .agentChip').forEach((b) => {
      const u = unitById(world, Number(b.dataset.id));
      if (!u) return;
      const f = Math.max(0, u.hp) / u.maxHp;
      b.style.setProperty('--hp', `${(f * 100).toFixed(0)}%`);
      b.style.setProperty('--hpc', `hsl(${(f * 120).toFixed(0)} 80% 50%)`);
      b.classList.toggle('dead', u.hp <= 0);
      const n = agentList().indexOf(u.id) + 1;
      const label = u.reloading ? 'RLD' : u.weapon >= 0 ? WEAPONS[u.weapon].short : '';
      if (b.dataset.w !== label) {
        b.dataset.w = label;
        b.innerHTML = label ? `${n}<small>${label}</small>` : String(n);
      }
      b.title = `Agent ${n}: ${u.inv.map((k) => `${WEAPONS[k].label} ${u.ammo[k]}/${WEAPONS[k].mag}`).join(', ') || 'unarmed'}`;
      b.classList.toggle('reloading', !!u.reloading);
    });
  }
  updateWanted();
  updateAware();
  updateZone();
  $('alertCount').textContent = String(known.length);
  $('alertBtn').classList.toggle('hot', known.length > 0);
  scene.updateFog();

  scene.syncUnits(prev, alpha, selected, settings.paths, paused);
  scene.syncVehicles(prevCars, alpha, selected);
  scene.syncTransit(alpha, selected);
  scene.updateDuties(selected, dutyPreview);
  scene.updateIncidents();
  scene.render(rig.camera, dt, now / 1000);
  drawOverlays(alpha);
  updatePuck();
  if (!miniHeld || !mini.view) mini.view = settings.miniTurn ? { x: rig.c.x, z: rig.c.z, yaw: rig.c.yaw } : null;
  mini.draw(selected, rig.footprint(), now / 1000);

  showPlace();
  const secs = Math.floor(world.tick / 20);
  $('clock').textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  statT += dt;
  const st = $('stats');
  st.style.display = settings.stats ? 'block' : 'none';
  if (settings.stats && statT > 0.25) {
    statT = 0;
    st.textContent =
      `tick ${world.tick}  fps ${fps.toFixed(0)}\n` +
      `units ${world.units.length}  paths ${world.stats.pathsTotal}\n` +
      `sim ${tickCost.toFixed(3)} ms/tick\n` +
      `pitch ${((rig.c.pitch * 180) / Math.PI).toFixed(0)}°  dist ${rig.c.dist.toFixed(0)} m\n` +
      `hostiles ${world.units.filter((u) => u.kind === HOSTILE && u.hp > 0).length} alive, ${world.units.filter((u) => u.kind === HOSTILE && u.alert && u.hp > 0).length} alert\n` +
      `police ${world.units.filter((u) => u.kind === POLICE && u.hp > 0).length} on the streets, ${world.dispatches.length} on the way\n` +
      `explored ${((world.vision.seen.reduce((a, b) => a + b, 0) * 100) / world.vision.seen.length).toFixed(1)}%`;
  }
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------ boot

rig.useOrtho = settings.ortho;
scene.xray = settings.xray;
if (!FOG_MODES.includes(settings.fogMode)) settings.fogMode = 'explored';
scene.fogMode = mini.fogMode = settings.fogMode;
resize();
newWorld(settings.seed);
canvas.focus();
requestAnimationFrame(frame);
setTimeout(() => toast('Tap ? for controls. Your four agents are selected.'), 400);
void lastPlan;

// debugging hook for the console and for automated smoke tests
(window as unknown as { graybox: unknown }).graybox = {
  get world() {
    return world;
  },
  rig,
  orderAt,
  trainUnder,
  trains: () => trainsAt(world.map, world.tick),
  mini,
  selected,
  get ghosts() {
    return scene.ghostCount;
  },
  /** Forget which enemies were seen and the quiet spell (for tests). */
  resetContact() {
    lastFightTick = -100000;
  },
  issueEvent(kind: number, x: number, y: number) {
    issue(world, { t: 'event', kind, x, y });
  },
  attack,
  setStance,
  hostileNear,
  subgroup,
  setSubgroup,
  dropNear,
  bodyLoot,
  openLoot,
  pickup,
  get pickups() {
    return pickups;
  },
  get paused() {
    return paused;
  },
};
