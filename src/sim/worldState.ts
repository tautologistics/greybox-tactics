// SPDX-License-Identifier: Apache-2.0
// World state: the shape of a running game (units, vehicles, mission, police
// dispatch, alarms, heat) and the options a world is created with. Kept as plain
// data so it can be hashed, snapshotted and restored.

import type { Command } from './commands.ts';
import type { Fixture } from './fixtures.ts';
import type { GameMap } from './map.ts';
import type { RngState } from './rng.ts';
import type { Unit } from './unit.ts';
import type { Vehicle } from './vehicle.ts';
import type { Vision } from './vision.ts';
import { EXTRACT_RADIUS, MISSION_GUARDS, TARGET_HP_PCT } from '#theme/content/combat.ts';
export { EXTRACT_RADIUS, MISSION_GUARDS, TARGET_HP_PCT };

/** A weapon lying on the ground. */
export interface Drop {
  id: number;
  /** The body it fell from (0 = none). */
  from: number;
  /** The weapon (index into WEAPONS), or -1 for kit. */
  weapon: number;
  /** Rounds left in its magazine. */
  ammo: number;
  /** Kit instead of a weapon: grenades, charges or mines (index into KIT,
   *  loadout.ts), and how many. Absent (or -1) for a weapon. */
  kit?: number;
  count?: number;
  x: number;
  y: number;
  tick: number;
}

/** A shot, kept a few ticks for renderers (not part of the hashed state). */
export interface Shot {
  tick: number;
  from: number;
  to: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Where the target was leaning out to when the line reached it: its
   *  offset (mm) from where it stands, 0 0 if it wasn't (the round aims there). */
  lx: number;
  ly: number;
  hit: number;
  weapon: number;
}

/** Something that happened in the world that people can hear or see. */
export interface Incident {
  id: number;
  tick: number;
  /** Index into EVENT_KINDS. */
  kind: number;
  x: number;
  y: number;
  /** Ticks it stays active. */
  life: number;
  /** 1 once one of the player's agents has seen it. */
  seen: number;
  /** 1 while within hearing of one of the player's agents. */
  heard: number;
  /** Where it seems to be when only heard (fuzzed, up to about 8 m off). */
  ex: number;
  ey: number;
}

export interface WorldOptions {
  seed: number;
  agents?: number;
  civilians?: number;
  incidents?: boolean;
  /** City width and height in tiles (metres). */
  size?: number;
  /** Hostile units, in squads of four. */
  hostiles?: number;
  /** Police squads are called in by trouble and the wanted level (default on;
   *  off in the testing ground, where only what's placed by hand takes part). */
  dispatch?: boolean;
  /** Lay one raised railway with a station on each block it passes, even on a
   *  small map (the testing ground). */
  rail?: boolean;
  /** Loud trouble brings police squads. */
  police?: boolean;
  /** Set up a mission, of kind `missionKind`. */
  mission?: boolean;
  /** Which mission (index into MISSION_KINDS: eliminate, escort, rescue, sabotage). */
  missionKind?: number;
  /** A sabotage mission's target (index into SABOTAGE_TARGETS: vehicle,
   *  device, building); -1 = picked by the seed. */
  sabotage?: number;
  /** The game mode (mode.ts, src/modes): 'realtime' or 'turns'. Default: the theme's GAME.mode. */
  mode?: string;
  /** Mission number in the campaign (1 = first): enemies get tougher and hit
   *  harder as it rises (ENEMY_RAMP). 0 = base tuning. */
  level?: number;
  /** Each hostile squad (and the mission's guards) posts a lookout on a nearby roof. */
  lookouts?: boolean;
  /** The player's agents: a build and starting kit each. Replaces `agents` when given. */
  squad?: SquadMember[];
  /** Cars driving the streets (0 = none; parked cars are always there). */
  traffic?: number;
  /** Police squads and gang backup arrive by car along the roads (off: police appear near the scene on foot, and gangs get no backup). */
  arrivals?: boolean;
  /** Fire engines come for burning cars and ambulances for people down. */
  ems?: boolean;
  /** Corrupt police: cops and gangs leave each other alone (off: they fight once a gang is shooting). */
  corrupt?: boolean;
  /** Gang squads that hold a guarded hideout instead of walking the streets. */
  hideouts?: number;
  /** Agents pick up any gun they walk over (off: only the ones they are sent for). */
  autoPickup?: boolean;
}

export interface SquadMember {
  /** Index into AGENT_BUILDS. */
  build: number;
  /** Weapons carried (indexes into WEAPONS), first in hand; the build's own kit when left out. */
  kit?: number[];
}

/** Mission states. */
export const MISSION_RUNNING = 0;

export const MISSION_EXTRACT = 1;

export const MISSION_WON = 2;

export const MISSION_LOST = 3;

/** A mission: a deed at a guarded post (MISSION_KINDS), then every living
 *  agent, and anyone in the squad's charge, to extraction. */
export interface Mission {
  /** Which kind (index into MISSION_KINDS). */
  kind: number;
  /** Unit id of the target to eliminate (0: none). */
  target: number;
  /** Unit id of the person in the squad's charge: the client escorted, the
   *  hostage rescued (0: none). Their death loses the mission. */
  ward: number;
  /** Vehicle id of the car to destroy (0: none). */
  car: number;
  /** Fixture id of the device or building to destroy (0: none). */
  fixture: number;
  /** The target's squad, which holds its post instead of patrolling. */
  group: number;
  /** Where the target was posted, in mm. */
  postX: number;
  postY: number;
  /** Extraction point, in mm. */
  ex: number;
  ey: number;
  state: number;
  /** Tick the mission was won or lost (-1 = not yet). */
  endTick: number;
}

/** A lasso loop fired (LASSO): by an agent at someone, landed (hit 1) or
 *  not, at tick `at`; where the one aimed at stood. */
export interface Zap {
  by: number;
  to: number;
  at: number;
  hit: number;
  x: number;
  y: number;
}

/** A police squad answering a report. */
export interface PoliceSquad {
  group: number;
  /** The scene it was sent to. */
  x: number;
  y: number;
  /** Tick after which a quiet scene is left. */
  until: number;
  /** Where the car stopped (and where it leaves from). */
  exitX: number;
  exitY: number;
  leaving: number;
}

/** A report waiting for a squad. */
export interface Dispatch {
  due: number;
  x: number;
  y: number;
}

export interface World {
  opts: Required<WorldOptions>;
  map: GameMap;
  tick: number;
  rng: RngState;
  units: Unit[];
  nextId: number;
  incidents: Incident[];
  nextIncident: number;
  nextOrder: number;
  /** Fog of war for the player's agents. */
  vision: Vision;
  /** Recent shots, for drawing. */
  shots: Shot[];
  /** Lasso loops fired lately, for drawing (not saved). */
  zaps: Zap[];
  /** Tick any agent last took a hit (-1 = never). */
  squadHurtTick: number;
  /** Weapons lying on the ground. */
  drops: Drop[];
  nextDrop: number;
  squads: PoliceSquad[];
  dispatches: Dispatch[];
  nextGroup: number;
  mission: Mission | null;
  /** Every command applied, with its tick. */
  log: Command[];
  /** Commands scheduled for future ticks (replay / scenarios). */
  queue: Command[];
  /** Diagnostic counters (not part of the hash). */
  stats: { pathsThisTick: number; pathsTotal: number };
  /** Parked cars, traffic and cars the squad drives. */
  vehicles: Vehicle[];
  nextVehicle: number;
  /** Things that stand still and can be destroyed: a device, a building (fixtures.ts). */
  fixtures: Fixture[];
  nextFixture: number;
  /** The game mode's own state (mode.ts; null until it starts). Plain data: saved, and hashed by the mode. */
  modeData: unknown;
  /** Traffic's own random stream, so traffic leaves the rest of the city as it was. */
  trng: RngState;
  /** Hostile squads' awareness of the player's squad (one record per group, made on first use). */
  heat: Heat[];
  /** Guarded zones: the target's compound and gang hideouts. */
  zones: Zone[];
  /** Wanted points earned by the squad (see POLICE_HEAT), and the last tick any agent was wanted. */
  wantedPts: number;
  wantedLast: number;
  /** When the next extra police squad is sent after the agents (wanted level 2+). */
  reinforceAt: number;
  /** Word passing between gangs, not yet arrived. */
  warns: Warn[];
  /** The last time word reached other gangs, and how many squads it reached (for the HUD). */
  wordAt: number;
  wordN: number;
  /** Gang backup cars sent this city, when the next may come, and the next gang group id. */
  backups: number;
  backupAt: number;
  nextGang: number;
  /** Fire engines and ambulances called or on their way (see EMS). */
  calls: EmsCall[];
  /** Grenades thrown and not yet gone off, smoke clouds hanging, and the next id for either. */
  throws: Throw[];
  clouds: Cloud[];
  nextThrow: number;
  /** How gangs [0] and police [1] behave: 0 hold back, 1 normal, 2 hunt (see POSTURES). */
  posture: number[];
}

/** Names for the testing ground's posture levels, per side. */
export const POSTURES = [
  ['Hold fire', 'Normal', 'Hunt'],
  ['Stay out', 'Normal', 'Shoot on sight'],
];

/** An emergency call: 1 fire (target = the burning car's id) or 2 casualties (at x, y). */
export interface EmsCall {
  kind: number;
  target: number;
  x: number;
  y: number;
  /** 0 waiting to set off (at `due`), 1 driving there, 2 working, 3 leaving. */
  state: number;
  due: number;
  /** The vehicle once sent, crew-ticks of spraying, and when it got there or finished. */
  car: number;
  work: number;
  since: number;
}

/** Word on its way to a gang squad: where the agents were seen, and whether to come and help. */
/** A grenade thrown: in the thrower's hand until `at`, in the air until it
 *  first hits the ground at (downX, downY) at `touch`, bouncing and rolling on to
 *  (x, y) until `lands`, then lying there until `goes` (a frag blows up, a
 *  flashbang goes off, a smoke grenade starts its cloud). Positions in mm. */
export interface Throw {
  id: number;
  /** FRAG, SMOKE_GRENADE, FLASHBANG, STICKY_BOMB, CHARGE_TIMED, CHARGE_REMOTE, TRIPWIRE or PROXIMITY. */
  kind: number;
  /** The thrower's unit id. */
  by: number;
  x0: number;
  y0: number;
  /** Where it first came down, and when. */
  downX: number;
  downY: number;
  touch: number;
  x: number;
  y: number;
  at: number;
  lands: number;
  goes: number;
  /** A sticky bomb stuck to a person (their unit id) or a car (its id), 0
   *  if neither; on a car, where on it: along and across its length, mm.
   *  A tripwire mine's (ox, oy) is the way its trip line runs (out of ONE). */
  on: number;
  car: number;
  ox: number;
  oy: number;
  /** 1 for a sticky bomb that hit a wall: it sticks there, at (x, y) just in
   *  front of the wall face, and grabs nobody. */
  wall: number;
  /** A grenade that banked off a wall in flight: where it hit the wall face,
   *  and when (bankT); it then drops back off it to (downX, downY) at touch.
   *  bankT is -1 if it didn't. */
  bankX: number;
  bankY: number;
  bankT: number;
  /** Where it bounced off something as it rolled, and when: x, y, tick for
   *  each, in order, between (downX, downY) at touch and (x, y) at lands. */
  path: number[];
  /** 1 for an underhand toss (a short one with nothing in the way to clear):
   *  drawn from the hip on a low arc. */
  under: number;
  /** A tripwire mine's trip line length, a proximity mine's trigger radius, mm (0 for anything else). */
  reach: number;
  /** The layer it sits on: 0 the street, else a roof or walkway's id (a
   *  tripwire mine set on a roof edge or a deck's rail). */
  layer: number;
}

export const FRAG = 0;

export const SMOKE_GRENADE = 1;

export const FLASHBANG = 2;

export const STICKY_BOMB = 3;

/** Planted charges: a timed one and one set off by the player. */
export const CHARGE_TIMED = 4;

export const CHARGE_REMOTE = 5;

/** A tripwire mine fixed to a wall face (TRIP): at (x, y), just in front of
 *  the face; (ox, oy) is the way its trip line runs out from the face (out of
 *  ONE); it is live from tick `touch` (put back a tick at a time while
 *  someone is on the line), and `goes` is NEVER until someone trips it. */
export const TRIPWIRE = 6;

/** A proximity mine on open ground (TRIP): at (x, y) on the floor of its
 *  layer; `reach` is how near (mm) someone must come to set it off; live from
 *  `touch` as a tripwire mine is (put back while someone is that near). */
export const PROXIMITY = 7;

/** `goes` of a remote charge not yet detonated. */
export const NEVER = 0x7fffffff;

/** A smoke cloud from `at` (spreading over SMOKE.grow ticks) until `until`. */
export interface Cloud {
  id: number;
  x: number;
  y: number;
  at: number;
  until: number;
}

export interface Warn {
  group: number;
  x: number;
  y: number;
  due: number;
  hunt: number;
}

/** A guarded zone held by one hostile group (see ZONE). */
export interface Zone {
  group: number;
  x: number;
  y: number;
}

/** A hostile squad's awareness: meter (0..AWARE.max), last tick it saw an agent,
 *  where, and the last tick a look fed the meter. */
export interface Heat {
  group: number;
  meter: number;
  seen: number;
  x: number;
  y: number;
  fed: number;
  /** When this squad last passed word to other gangs. */
  told?: number;
  /** When the squad came to know the agents (police: saw one wanted, or
   *  recognised one by suspicion; gangs: first recognition, or last engaged by
   *  them); recognition starts to wear off `forget` after (AWARE, POLICE_AWARE). */
  knownAt?: number;
}
