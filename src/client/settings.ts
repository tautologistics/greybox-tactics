// SPDX-License-Identifier: Apache-2.0
// Player settings and tuning changes: their defaults, and saving them in the
// browser so they survive a reload. Saved settings are migrated here when a
// default changes (for example the fog of war mode).

import type { FogMode } from './visibility.ts';
import { sunStart, type LightingMode, type SunSettings } from './view/lighting.ts';
import type { SquadMember } from '../sim/index.ts';
import { AGENT_BUILDS } from '#theme/content/agents.ts';
import { applyChanges, changes } from './tuning.ts';


export interface Settings {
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
  /** Which mission (index into MISSION_KINDS), or -1: each kind in turn, by mission number. */
  missionKind: number;
  lookouts: boolean;
  /** Draw the nearest living people as the animation lab's figures (experiment). */
  animFigures: boolean;
  /** When a fight starts: pause, drop to quarter speed, or carry on. */
  onContact: 'pause' | 'slow' | 'off';
  /** The light over the city: day, dusk (long shadows) or night. */
  lighting: LightingMode;
  /** The sun or moon's height, direction and brightness, and the sky's; picking a Lighting
   *  setting fills these in from it. */
  sun: SunSettings;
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
  /** Turn-based play (test; next city). */
  turns: boolean;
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
  /** Tracer rounds drawn flying down the line of fire, and one every how many rounds a gun fires. */
  tracers: boolean;
  tracerEvery: number;
  /** Set once saved settings have moved to tracers on every round (Dec 2026). */
  tracerDefault2: boolean;
  /** Set once the camera corner has been folded by default (Dec 2026). */
  foldBlDefault2: boolean;
  /** Screen corners whose controls are folded away (corners.ts): tl, tr, bl, br. */
  folded: string[];
}

export function defaultSquad(): SquadMember[] {
  return AGENT_BUILDS.map((build, i) => ({ build: i, kit: [...build.kit] }));
}

export const DEFAULTS: Settings = {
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
  missionKind: -1,
  lookouts: true,
  animFigures: true,
  onContact: 'off',
  lighting: 'dusk',
  sun: sunStart('dusk'),
  xray: true,
  miniTurn: true,
  traffic: 1,
  hideouts: 2,
  autoPickup: true,
  // on this branch the page opens on turn play
  turns: true,
  arrivals: true,
  ems: true,
  corrupt: false,
  sound: true,
  volume: 70,
  squad: defaultSquad(),
  seed: 1,
  level: 1,
  folded: ['bl'],
  tracers: true,
  tracerEvery: 1,
  tracerDefault2: true,
  foldBlDefault2: true,
};

export const KEY = 'graybox-tactics.settings.v1';

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const got = JSON.parse(raw);
      // the default fog became Explored (Dec 2026): settings saved before then move to it once
      if (!got.fogDefault2) {
        got.fogMode = 'explored';
        got.fogDefault2 = true;
      }
      // tracers went to every round, to see how they look (Chris, 2026-12-15): settings saved
      // before then move to it once
      if (!got.tracerDefault2) {
        got.tracers = true;
        got.tracerEvery = 1;
        got.tracerDefault2 = true;
      }
      // the camera corner starts folded (Chris, 2026-12-21: "by default, I think
      // the bottom left controls should be collapsed"): settings saved before
      // then fold it once
      if (!got.foldBlDefault2) {
        got.folded = Array.isArray(got.folded) ? [...new Set([...got.folded, 'bl'])] : ['bl'];
        got.foldBlDefault2 = true;
      }
      return { ...DEFAULTS, ...got };
    }
  } catch {
    /* storage may be unavailable */
  }
  return { ...DEFAULTS };
}

export function saveSettings(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* ignore */
  }
}

export const settings = loadSettings();

// Tuning changes are saved apart from settings: they are a separate, sharable set of numbers.

export const TUNE_KEY = 'graybox-tactics.tuning.v1';

export function loadTuning(): void {
  try {
    const raw = localStorage.getItem(TUNE_KEY);
    if (raw) applyChanges(JSON.parse(raw));
  } catch {
    /* storage may be unavailable, or the saved values unreadable */
  }
}

export function saveTuning(): void {
  try {
    const changed = changes();
    if (Object.keys(changed).length) localStorage.setItem(TUNE_KEY, JSON.stringify(changed));
    else localStorage.removeItem(TUNE_KEY);
  } catch {
    /* ignore */
  }
}

/** Start-up wiring for this part of the interface; main.ts runs each part's in turn. */
export function setupSettings(): void {
  loadTuning();
}
