// SPDX-License-Identifier: Apache-2.0
// Client session state: everything the interface changes as the player plays
// (the running world, the selection, armed orders, pointer gestures, HUD
// bookkeeping). It lives in one object because the input, HUD, overlay and
// loop files all read and change it, and an exported object is the one kind of
// shared value every module sees the same way.

import type { Command, Drop, Formation, World } from '../sim/index.ts';
import { ACTORS } from './tuning.ts';

/** Camera bookmarks for this city (F2-F4 jump, Shift+F2-F4 save). */
export type View = { x: number; z: number; yaw: number; pitch: number; dist: number };

export type Mode = 'none' | 'tap' | 'pan' | 'orbit' | 'box' | 'facing' | 'multi' | 'rightPending' | 'duty' | 'timer' | 'aim';

export interface Ptr {
  x: number;
  y: number;
  x0: number;
  y0: number;
  t0: number;
  type: string;
}

export const game = {
  world: undefined as unknown as World as World,
  prev: new Float64Array(0) as Float64Array,
  formation: 'wedge' as Formation,
  spacingIdx: 1 as number,
  together: true as boolean,
  /** Stance shown on the buttons (the selection's, or the last one set). */
  stance: 1 as number,
  /** Nerve shown in the nerve row (agents' risk-taking, 0-100). */
  nerve: 50 as number,
  speed: 1 as number,
  paused: false as boolean,
  /** The animation lab is open over the game: skip the game's frame. */
  lab: false as boolean,
  acc: 0 as number,
  follow: false as boolean,
  boxArmed: false as boolean,
  /** Touch route mode: the first tap starts a new route, later taps add waypoints. */
  routeArmed: false as boolean,
  /** The next point sent becomes a hold point (one-shot); holdMod: Ctrl+Shift on the click. */
  holdPtArmed: false as boolean,
  /** Spacing set by the length of a facing drag (null: the Spacing setting). */
  facingSpacing: null as number | null,
  /** A finger or mouse is down on the minimap. */
  miniHeld: false as boolean,
  holdMod: false as boolean,
  routeFresh: false as boolean,
  previewHold: 0 as number,
  pickups: 0 as number,
  squadsSeen: 0 as number,
  tickCost: 0 as number,
  fps: 60 as number,
  views: [null, null, null] as (View | null)[],
  lastShotHeard: -1 as number,
  /** Testing ground: a small empty block, and what's been placed or set there (replayed on Reset). */
  rangeMode: false as boolean,
  rangeSetup: [] as Command[],
  rangeArm: null as 'gang' | 'police' | 'civ' | 'car' | 'copcar' | null,
  /** Testing ground: nerve given to gang and police squads placed from now on (-1: their side's). */
  rangeNerve: -1 as number,
  missionSeen: -1 as number,
  prevCars: new Float64Array(0) as Float64Array,
  /** Last wanted level shown, and the tick of the last gang word shown, on the WANTED button. */
  lastLevel: 0 as number,
  lastWord: -100000 as number,
  awareKey: '' as string,
  zoneKey: 0 as number,
  lootDrops: [] as Drop[],
  /** Location order waiting for its tap (0 = none). */
  dutyArmed: 0 as number,
  /** A squad plan waiting for its spot (orders.ts armPlan): 0 none, else the plan's kind. */
  planArmed: 0 as number,
  /** A grenade waiting for its spot: 0 none, 1 frag, 2 smoke (the sim's kind + 1). */
  throwArmed: 0 as number,
  /** The shock lasso is armed: the next tap picks who to catch. */
  lassoArmed: false,
  /** A location order being dragged out: centre in metres, radius in mm. */
  dutyDrag: null as { cx: number; cz: number; r: number; dragged: boolean } | null,
  /** A timed charge being placed with a press and drag: the spot (m) and the timer it sets, s. */
  timerDrag: null as {
    cx: number;
    cz: number;
    sx: number;
    sy: number;
    /** For a tripwire mine: where it would sit on the face and the way its line runs, mm. */
    trip: { x: number; y: number; dx: number; dy: number; layer: number } | null;
    /** For a proximity mine (a mine pressed on open ground): where it would sit, mm. */
    ring?: { x: number; y: number; layer: number } | null;
    value: number;
    dragged: boolean;
  } | null,
  dutyPreview: null as [number, number, number, number] | null,
  exitShown: '' as string,
  tuneTab: ACTORS[0] as string,
  placeShown: '' as string,
  testKind: 0 as number,
  mode: 'none' as Mode,
  boxAdd: false as boolean,
  longTimer: 0 as number,
  orderPoint: null as [number, number, number] | null,
  orderQueue: false as boolean,
  multiBase: null as { mx: number; my: number; d: number; a: number } | null,
  /** A two-finger gesture: where it started (the fingers and multiState) and,
   *  once told apart, which kind it is ('tilt': both dragged up or down
   *  together; 'free': pan, pinch and twist). */
  multiStart: null as { ax: number; ay: number; bx: number; by: number; d: number; a: number } | null,
  multiKind: '' as '' | 'tilt' | 'free',
  panSamples: [] as { t: number; dx: number; dz: number }[],
  lastTap: { t: 0, id: -1 as number | null } as { t: number; id: number | null; },
  /** The last plain move order (when, and where in metres), so a second one on the spot is a double-click. */
  lastMove: { t: 0, x: 0, z: 0 } as { t: number; x: number; z: number },
  mouseIn: false as boolean,
  spaceHeld: false as boolean,
  /** Ctrl (or Cmd) as the keyboard last reported it: a fallback for browsers whose pointer events drop the flag. */
  ctrlHeld: false as boolean,
  spacePanned: false as boolean,
  /** The order press came from Ctrl+click (a plain click on an agent still toggles it). */
  ctrlOrder: false as boolean,
  mouseX: 0 as number,
  mouseY: 0 as number,
  /** A finger down on the map while a grenade is armed (screen px), for the throw line; null for none. */
  aimTouch: null as { x: number; y: number } | null,
  labelClock: 0 as number,
  skyMap: null as { m: unknown; nx: number; ny: number; top: Float32Array } | null,
  lastT: performance.now() as number,
  statT: 0 as number,
  chipT: 0 as number,
  lastHurtSeen: -1 as number,
  /** Last tick an enemy was in sight or an agent was hit; a fight is over after FIGHT_OVER quiet. */
  lastFightTick: -100000 as number,
};
