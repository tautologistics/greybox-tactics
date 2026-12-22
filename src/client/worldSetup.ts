// SPDX-License-Identifier: Apache-2.0
// Starting a game: a new city from a seed, or the testing ground, where the
// player places gangs, police, civilians and cars by hand. Testing-ground
// placements are kept so Reset can replay them.

import { GAME } from '#theme/content/game.ts';
import { MISSION_KINDS, SABOTAGE_TARGETS } from '#theme/content/combat.ts';
import { game } from './state.ts';
import { createWorld, agents, issue, type Command, TRAFFIC, AGENT, HOSTILE, POLICE, CIVILIAN, step, POSTURES, enemyRamp, CAR_ORDINARY, CAR_POLICE } from '../sim/index.ts';
import { settings, saveSettings } from './settings.ts';
import { trafficFor } from '#theme/content/vehicles.ts';
import { NERVE_STEPS } from '#theme/content/combat.ts';
import { $ } from './dom.ts';
import { downSeen, incidentsHeard, carried, seenIncidents, scene, mini, rig, history, selected } from './stage.ts';
import { snapshotPrev, updateObjective } from './missionHud.ts';
import { sabotageAim } from './missionFocus.ts';
import { subgroup } from './selection.ts';
import { buildSquadChips, refreshButtons, setPaused } from './controls.ts';
import { toast } from './status.ts';
import { closeSheets, openSheet } from './sheets.ts';
import { trainUnder } from './boarding.ts';
import { orderAt, inMap } from './orders.ts';
import { closeAnimLab, openAnimLab } from './animLab/lab.ts';
import { fillViewPicker, type View } from './viewPicker.ts';

export function newWorld(seed: number): void {
  if (game.rangeMode) newRange(seed);
  else if (GAME.turns) game.world = createWorld({ seed, squad: settings.squad, civilians: 0, incidents: false, size: settings.mapSize, hostiles: settings.hostiles || 12, police: false, mission: false, level: settings.level, lookouts: false, hideouts: 0, autoPickup: settings.autoPickup, arrivals: false, ems: false, traffic: 0, turns: true });
  else game.world = createWorld({ seed, squad: settings.squad, civilians: settings.civs, incidents: settings.incidents, size: settings.mapSize, hostiles: settings.hostiles, police: settings.police, mission: settings.mission, missionKind: missionKindFor(settings.missionKind, settings.level), sabotage: sabotageFor(settings.missionKind, settings.level), level: settings.level, lookouts: settings.lookouts, hideouts: settings.hideouts, autoPickup: settings.autoPickup, arrivals: settings.arrivals, ems: settings.ems, corrupt: settings.corrupt, traffic: settings.traffic ? trafficFor(settings.mapSize) * settings.traffic : 0 });
  $('range').classList.toggle('show', game.rangeMode);
  downSeen.clear();
  game.lastShotHeard = -1;
  incidentsHeard.clear();
  game.lastHurtSeen = -1;
  game.lastFightTick = -100000;
  game.missionSeen = game.world.mission ? game.world.mission.state : -1;
  $('resultSheet').classList.remove('open');
  carried.clear();
  game.squadsSeen = 0;
  snapshotPrev();
  game.acc = 0;
  seenIncidents.clear();
  scene.setWorld(game.world);
  mini.setWorld(game.world);
  const map = game.world.map;
  rig.bounds = { minX: 0, maxX: map.w, minZ: 0, maxZ: map.h };
  const sx = map.spawnX + 0.5;
  const sz = map.spawnY + 0.5;
  rig.target.x = rig.current.x = sx;
  rig.target.z = rig.current.z = sz;
  history.length = 0;
  game.views = [null, null, null];
  subgroup.clear();
  selected.clear();
  for (const agent of agents(game.world)) selected.add(agent.id);
  game.follow = false;
  buildSquadChips();
  refreshButtons();
  updateObjective();
  if (game.world.mission) {
    const aim = sabotageAim(game.world);
    const brief = aim >= 0 ? `${SABOTAGE_TARGETS[aim].brief}, then get every agent to the green beacon.` : (BRIEFINGS[game.world.mission.kind] ?? BRIEFINGS[0]);
    toast(`Mission ${game.world.opts.level}: ${brief} M or the objective bar jumps there.`, 7000);
  }
}

/** A sabotage mission's target: by the seed when a kind is picked in Settings;
 *  each in turn otherwise, so every fourth mission (each sabotage) is the next one. */
export function sabotageFor(picked: number, level: number): number {
  if (picked >= 0) return -1;
  return Math.floor((Math.max(1, level) - 1) / MISSION_KINDS.length) % SABOTAGE_TARGETS.length;
}

/** The mission kind for a city: the one picked in Settings, or each in turn by mission number. */
export function missionKindFor(picked: number, level: number): number {
  if (picked >= 0 && picked < MISSION_KINDS.length) return picked;
  return (((Math.max(1, level) - 1) % MISSION_KINDS.length) + MISSION_KINDS.length) % MISSION_KINDS.length;
}

/** What each kind of mission asks, said when a city starts (MISSION_KINDS order). */
const BRIEFINGS = [
  'eliminate the target (gold ring), then get every agent to the green beacon.',
  'get the client (cyan ring) safely to the green beacon across the city, with every agent; a squad waits on the way.',
  'free the hostage held under guard (gold ring) by reaching them, then bring them and every agent to the green beacon.',
  'destroy the guarded target (gold ring), then get every agent to the green beacon.',
  'take the target (gold ring) alive: catch them with the shock lasso (Lasso, Shift+H), then bring them and every agent to the green beacon. Your agents won\'t fire on them.',
];

export function newRange(seed: number): void {
  game.world = createWorld({ seed, squad: settings.squad, civilians: 0, incidents: false, size: 80, hostiles: 0, police: true, dispatch: false, rail: true, mission: false, level: settings.level, lookouts: false, hideouts: 0, autoPickup: settings.autoPickup, arrivals: false, ems: false, corrupt: settings.corrupt, traffic: 0 });
  for (const command of game.rangeSetup) issue(game.world, { ...command });
  game.rangeArm = null;
  syncRange();
}

/** Do a testing-ground order now, and keep it for Reset. */
export function rangeDo(command: Command): void {
  game.rangeSetup.push(command);
  issue(game.world, { ...command });
  snapshotPrev();
  scene.rebuildUnits();
  syncRange();
}

export function syncRange(): void {
  if (!game.rangeMode) return;
  document.querySelectorAll<HTMLButtonElement>('[data-place]').forEach((button) => button.classList.toggle('on', button.dataset.place === game.rangeArm));
  document.querySelectorAll<HTMLButtonElement>('[data-range-nerve]').forEach((button) => button.classList.toggle('on', Number(button.dataset.rangeNerve) === game.rangeNerve));
  document.querySelectorAll<HTMLButtonElement>('[data-posture]').forEach((button) => {
    const [side, lv] = button.dataset.posture!.split(':').map(Number);
    button.classList.toggle('on', game.world.posture[side] === lv);
  });
  $('rangeCorrupt').classList.toggle('on', game.world.opts.corrupt);
  $('rangeLv').textContent = `Mission ${game.world.opts.level}`;
  $('rangePause').textContent = game.paused ? '▶' : '❚❚';
  $('rangePause').classList.toggle('on', game.paused);
  const countAlive = (kind: number): number => game.world.units.filter((unit) => unit.kind === kind && unit.hp > 0).length;
  const cars = game.world.vehicles.filter((car) => car.mode === TRAFFIC && car.role === CAR_ORDINARY).length;
  const copCars = game.world.vehicles.filter((car) => car.role === CAR_POLICE && !car.wreck).length;
  $('rangeCount').textContent = `Agents ${countAlive(AGENT)} · gang ${countAlive(HOSTILE)} · police ${countAlive(POLICE)} · police cars ${copCars} · civilians ${countAlive(CIVILIAN)} · cars ${cars}`;
}

export function enterRange(on: boolean): void {
  game.rangeMode = on;
  game.rangeArm = null;
  closeSheets();
  newWorld(on ? game.world.opts.seed : settings.seed);
  if (on) {
    setPaused(true);
    toast('Testing ground: pick Gang, Police, Civilians or Car, then tap the map to place them. Set how each side behaves below.', 6000);
  } else toast(`City ${settings.seed}`);
  syncViewPick();
}

/** The view showing now. */
function currentView(): View {
  return game.lab ? 'lab' : game.rangeMode ? 'range' : 'city';
}

/** Show the current view in the top bar's picker. */
function syncViewPick(): void {
  ($('viewPick') as HTMLSelectElement).value = currentView();
}

/** Switch to a view picked in the top bar or the lab's bar. */
export function switchView(view: View): void {
  if (view === 'lab') {
    closeSheets();
    openAnimLab({
      picker: (select) => fillViewPicker(select, 'lab', switchView),
      closed: () => {
        syncViewPick();
        // the animated figures in play use the lab's settings
        scene.reloadFigureTune();
      },
    });
    return;
  }
  closeAnimLab();
  if (game.rangeMode !== (view === 'range')) enterRange(view === 'range');
  syncViewPick();
}

export function rangeSteps(steps: number): void {
  if (!game.paused) setPaused(true);
  for (let i = 0; i < steps; i++) {
    snapshotPrev();
    step(game.world);
  }
  game.acc = 0;
  syncRange();
}

/** The nerve field of a place command: the picked one, or none (their side's). */
function placedNerve(): { nerve?: number } {
  return game.rangeNerve >= 0 ? { nerve: game.rangeNerve } : {};
}

/** In the testing ground with a kind picked: place it at the tapped point. True if it did. */
export function rangePlace(x: number, y: number): boolean {
  if (!game.rangeMode || !game.rangeArm) return false;
  // gang or police tapped onto a train: aboard it, off at its next stop
  const tr = game.rangeArm === 'gang' || game.rangeArm === 'police' ? trainUnder(x, y) : null;
  if (tr) {
    rangeDo({ t: 'place', what: game.rangeArm, x: Math.round(tr.x), y: Math.round(tr.y), train: tr.lane ?? 0, ...placedNerve() });
    toast(`${game.rangeArm === 'gang' ? 'Gang' : 'Police'} aboard that train: they get off at its next stop`);
    return true;
  }
  const ground = orderAt(x, y);
  if (!ground || !inMap(ground.x, ground.z)) return true;
  const what = game.rangeArm;
  const before = game.world.vehicles.length;
  rangeDo({ t: 'place', what, x: Math.round(ground.x * 1000), y: Math.round(ground.z * 1000), ...(what === 'civ' || what === 'car' ? {} : placedNerve()) });
  if (what === 'car' && game.world.vehicles.length === before) toast('Cars go on an open street, away from other cars');
  if (what === 'copcar') toast(game.world.vehicles.length === before ? 'No street to drive in on near there' : 'A police car is on its way with four officers; they get out there and stay until cleared');
  return true;
}

/** Start-up wiring for this part of the interface; main.ts runs each part's in turn. */
export function setupWorldSetup(): void {
  // nerve for squads placed from now on: their side's, or one of the agents' five steps
  for (const { nerve, label } of [{ nerve: -1, label: "Side's" }, ...NERVE_STEPS]) {
    const button = document.createElement('button');
    button.textContent = label;
    button.dataset.rangeNerve = String(nerve);
    button.title =
      nerve < 0
        ? 'Squads you place take their side\'s nerve from Tuning, each member a little either side of it'
        : `Every member of the squads you place has nerve ${nerve} (${label})`;
    button.addEventListener('click', () => {
      game.rangeNerve = nerve;
      syncRange();
    });
    $('rangeNerve').appendChild(button);
  }
  for (const [side, id] of [[0, 'gangPosture'], [1, 'policePosture']] as const) {
    const row = $(id);
    POSTURES[side].forEach((name, lv) => {
      const button = document.createElement('button');
      button.textContent = name;
      button.dataset.posture = `${side}:${lv}`;
      button.title =
        side === 0
          ? ['Gangs never start a fight; they answer only when shot at', 'Gangs behave as in the city', 'Every gang squad goes after the nearest agent'][lv]
          : ['No squads are called in, and officers act only when shot at', 'Police behave as in the city', 'Officers fire on any agent or gang member they see, and go after the agents'][lv];
      button.addEventListener('click', () => rangeDo({ t: 'posture', side, level: lv }));
      row.appendChild(button);
    });
  }
  document.querySelectorAll<HTMLButtonElement>('[data-place]').forEach((button) =>
    button.addEventListener('click', () => {
      const what = button.dataset.place as 'gang' | 'police' | 'civ' | 'car' | 'copcar';
      game.rangeArm = game.rangeArm === what ? null : what;
      syncRange();
      if (game.rangeArm) toast('Tap the map to place');
    }),
  );
  document.querySelectorAll<HTMLButtonElement>('[data-clear]').forEach((button) =>
    button.addEventListener('click', () => rangeDo({ t: 'clear', what: button.dataset.clear as 'gang' | 'police' | 'civ' | 'car' })),
  );
  $('rangePause').addEventListener('click', () => {
    setPaused(!game.paused);
    syncRange();
  });
  $('rangeStep').addEventListener('click', () => rangeSteps(1));
  $('rangeStep10').addEventListener('click', () => rangeSteps(10));
  $('rangeReset').addEventListener('click', () => {
    newWorld(game.world.opts.seed);
    toast('Reset to how you set it up');
  });
  $('rangeEmpty').addEventListener('click', () => {
    game.rangeSetup = [];
    newWorld(game.world.opts.seed);
    toast('Empty testing ground');
  });
  for (const [id, d] of [['rangeLvDown', -1], ['rangeLvUp', 1]] as const) {
    $(id).addEventListener('click', () => {
      settings.level = Math.max(1, Math.min(99, settings.level + d));
      saveSettings();
      newWorld(game.world.opts.seed);
      const ramp = enemyRamp(game.world);
      toast(`Enemies as in mission ${settings.level}: toughness ${ramp.toughness}%, damage ${ramp.damage}%`);
    });
  }
  $('rangeCorrupt').addEventListener('click', () => {
    settings.corrupt = !settings.corrupt;
    saveSettings();
    newWorld(game.world.opts.seed);
    toast(settings.corrupt ? 'Corrupt police: cops side with the gangs against your agents' : 'Honest police: cops and gangs fight once a gang is shooting');
  });
  $('rangeRestock').addEventListener('click', () => {
    issue(game.world, { t: 'restock' });
    refreshButtons();
    toast('Every agent has a full set of grenades again');
  });
  $('rangeTune').addEventListener('click', () => openSheet('tuneSheet'));
  $('rangeLeave').addEventListener('click', () => enterRange(false));
  $('rangeMin').addEventListener('click', () => {
    const min = $('range').classList.toggle('min');
    $('rangeMin').textContent = min ? '▸' : '▾';
  });
  fillViewPicker($('viewPick') as HTMLSelectElement, currentView(), switchView);
  if (location.hash === '#animlab') switchView('lab');
}
