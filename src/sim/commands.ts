// SPDX-License-Identifier: Apache-2.0
// Commands: everything the player (or a test) can ask the simulation to do.
// The client never changes the world directly; it issues one of these, and the
// world logs it with its tick so a run can be replayed exactly.

import type { Formation } from './formation.ts';

/** Route legs stride: [x, y, endIdx, hold, run]; run 1 means that leg is run
 *  even by an agent set to walk. */
export const LEG = 5;

export interface MoveCmd {
  t: 'move';
  tick?: number;
  ids: number[];
  x: number;
  y: number;
  formation: Formation;
  spacing: number;
  /** Optional explicit facing (any length; normalised). */
  fx?: number;
  fy?: number;
  /** Arrive together: slow the closer units so everyone arrives at once. */
  together: boolean;
  /** Add this as a waypoint after the current route instead of replacing it. */
  queue?: boolean;
  /** A hold point: the units wait here until released before going on. */
  hold?: boolean;
  /** Run there (a double-click), even agents set to walk. */
  run?: boolean;
}

/** Agents run the last leg of their route (a double-click on a move order
 *  or waypoint): the single click already sent them. */
export interface HurryCmd {
  t: 'hurry';
  tick?: number;
  ids: number[];
}

/** Agents each run to their own nearby spot that shields them from the enemies the
 *  squad knows about and still gives them shots, or carry out another squad
 *  tactic (sim/tactics.ts). */
export interface CoverCmd {
  t: 'cover';
  tick?: number;
  ids: number[];
  /** A squad tactic instead (sim/tactics.ts): TACTIC_ADVANCE, TACTIC_FALL_BACK
   *  or TACTIC_FLANK; absent or 0 takes cover. */
  tactic?: number;
}

/** Agents: walk (true) or run (false) on their move orders from now on. */
export interface PaceCmd {
  t: 'pace';
  tick?: number;
  ids: number[];
  walk: boolean;
}

/** The nearest of these agents fetches the listed weapons, one after another (a pick-up list). */
export interface LootCmd {
  t: 'loot';
  tick?: number;
  ids: number[];
  drops: number[];
}

/** Hold the units in place (on) or release them (off), from Hold or a hold point. */
export interface HoldCmd {
  t: 'hold';
  tick?: number;
  ids: number[];
  on: boolean;
}

export interface StopCmd {
  t: 'stop';
  tick?: number;
  ids: number[];
}

export interface SpawnCmd {
  t: 'spawn';
  tick?: number;
  kind: number;
  x: number;
  y: number;
}

/** Make an event (gunfire, explosion, ...) happen. Kind indexes EVENT_KINDS. */
export interface EventCmd {
  t: 'event';
  tick?: number;
  kind: number;
  x: number;
  y: number;
}

/** Set the stance (index into STANCES) of agents. */
export interface StanceCmd {
  t: 'stance';
  tick?: number;
  ids: number[];
  stance: number;
}

/** Agents: how much risk each takes in a fight, 0-100 (NERVE). */
export interface NerveCmd {
  t: 'nerve';
  tick?: number;
  ids: number[];
  nerve: number;
}

/** Agents close in on and shoot one enemy. */
/** Send the nearest of these agents to pick up a dropped weapon. */
export interface PickupCmd {
  t: 'pickup';
  ids: number[];
  drop: number;
  tick?: number;
}

export interface AttackCmd {
  t: 'attack';
  tick?: number;
  ids: number[];
  target: number;
}

/** Give agents a location order (see DUTY_*); r is the radius in mm (0 = default). */
export interface DutyCmd {
  t: 'duty';
  tick?: number;
  ids: number[];
  duty: number;
  x: number;
  y: number;
  r?: number;
}

/** Agents walk to a car and climb in (four seats; the first in drives). */
export interface EnterCmd {
  t: 'enter';
  tick?: number;
  ids: number[];
  vehicle: number;
}

/** Agents walk to a station's platform and board the next train that stops
 *  there going this way (0 with the street, 1 against it; leave out for either). */
export interface BoardCmd {
  t: 'board';
  tick?: number;
  ids: number[];
  station: number;
  lane?: number;
}

/** Agents riding a car get out; an empty car parks where it stands. Train
 *  riders get off at the next station. */
export interface ExitCmd {
  t: 'exit';
  tick?: number;
  ids: number[];
}

/** Testing ground: put a gang squad, a police squad or a few civilians at (x, y). */
export interface PlaceCmd {
  t: 'place';
  tick?: number;
  what: 'gang' | 'police' | 'civ' | 'car' | 'copcar';
  x: number;
  y: number;
  /** How many (default 4 for squads, 5 civilians). */
  n?: number;
  /** Gang or police: aboard the train on this track (0 or 1), off at its next stop. */
  train?: number;
  /** Gang or police: the whole squad's nerve, 0-100 (absent or below 0: their side's). */
  nerve?: number;
}

/** Testing ground: how a side behaves. side 0 gangs, 1 police; level 0-2 (see POSTURES). */
export interface PostureCmd {
  t: 'posture';
  tick?: number;
  side: number;
  level: number;
}

/** Testing ground: take every unit of a kind off the map (those riding in cars stay). */
export interface ClearCmd {
  t: 'clear';
  tick?: number;
  what: 'gang' | 'police' | 'civ' | 'car';
}

/** Throw a grenade (kind 0 frag, 1 smoke, 2 flashbang) at a spot: of the agents named,
 *  the one carrying that kind who is nearest the spot throws it. */
export interface ThrowCmd {
  t: 'throw';
  tick?: number;
  ids: number[];
  kind: number;
  x: number;
  y: number;
}

/** Plant a charge (mode 1 timed, 2 remote) or a mine (mode 3: a tripwire
 *  mine on the wall face nearest the spot if there is one there, else a
 *  proximity mine on the open ground at the spot) at a spot: of the agents
 *  named, the one carrying one who is nearest the spot walks there and sets it. */
export interface PlantCmd {
  t: 'plant';
  tick?: number;
  ids: number[];
  mode: number;
  x: number;
  y: number;
  /** A timed charge's timer, ticks (kept within CHARGE.timerMin and
   *  CHARGE.timerMax); left out for the usual CHARGE.timer. */
  timer?: number;
  /** A tripwire mine's trip line length, mm (kept within TRIP.lengthMin and
   *  TRIP.lengthMax; left out for the usual TRIP.length), or a proximity
   *  mine's trigger radius (TRIP.ringMin to TRIP.ringMax; TRIP.ring). */
  reach?: number;
  /** A mine set on a roof or a deck (its edge or rail, or its floor): that
   *  roof or deck's id; left out for the street. */
  layer?: number;
}

/** Send agents up (or down) a fire escape to one of its platforms: stop index
 *  `stop` (1 = the top of its ladder, up to one short of the roof) of the
 *  escape whose landing is tile `landing`. */
export interface PerchCmd {
  t: 'perch';
  tick?: number;
  ids: number[];
  landing: number;
  stop: number;
}

/** Of the agents named, the nearest with a lasso left goes after `target` with it (LASSO). */
export interface LassoCmd {
  t: 'lasso';
  tick?: number;
  ids: number[];
  target: number;
}

/** A command for the world's game mode (mode.ts), which reads `act` and the
 *  rest: in turn play one unit walks to (x, y), fires on a target, goes on
 *  overwatch or throws a frag at (x, y), or the side ends its turn. */
export interface ModeCmd {
  t: 'mode';
  tick?: number;
  act: string;
  id: number;
  /** A group the command is for (a squad plan: act 'plan', `id` the plan's kind). */
  ids?: number[];
  x?: number;
  y?: number;
  target?: number;
}

/** The agents named let go of whoever they hold on the lasso. */
export interface ReleaseCmd {
  t: 'release';
  tick?: number;
  ids: number[];
}

/** Set off every remote charge the agents have planted. */
export interface DetonateCmd {
  t: 'detonate';
  tick?: number;
}

/** Testing ground: every agent back to a full set of grenades. */
export interface RestockCmd {
  t: 'restock';
  tick?: number;
}

export type Command =
  | ModeCmd
  | LassoCmd
  | ReleaseCmd
  | PerchCmd
  | ThrowCmd
  | PlantCmd
  | DetonateCmd
  | RestockCmd
  | PlaceCmd
  | PostureCmd
  | ClearCmd
  | MoveCmd
  | StopCmd
  | SpawnCmd
  | EventCmd
  | StanceCmd
  | PaceCmd
  | HurryCmd
  | CoverCmd
  | NerveCmd
  | AttackCmd
  | PickupCmd
  | DutyCmd
  | EnterCmd
  | BoardCmd
  | ExitCmd
  | HoldCmd
  | LootCmd;
