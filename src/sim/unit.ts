// SPDX-License-Identifier: Apache-2.0
// Units: what every actor in the city is made of (agents, civilians, gang
// members, police), its kinds, moods and duties, and the shared movement and
// size constants. Plain data: behaviour lives in the system files beside this.

import { UNIT_TYPES } from '#theme/content/combat.ts';
import { LEG } from './commands.ts';
import { AGENT_RADIUS, AGENT_SPEED, AGENT_WALK, CIV_RADIUS, CIV_RUN, CIV_SPEED } from '#theme/content/movement.ts';
export { AGENT_RADIUS, AGENT_SPEED, AGENT_WALK, CIV_RADIUS, CIV_RUN, CIV_SPEED };

/** Unit.ward: held under guard, waiting to be freed; going with the squad. */
export const WARD_HELD = 1;
export const WARD_WITH = 2;

export const TICK_HZ = 20;
/** Staggered checks: a unit acts on ticks where tick + its id is a multiple of these, so units
 *  don't all act on one tick (work budgets, engine). */
export const ONCE_A_SECOND = TICK_HZ;
export const TWICE_A_SECOND = TICK_HZ / 2;

export const TICK_MS = 1000 / TICK_HZ;

export const AGENT = 0;

export const CIVILIAN = 1;

export const HOSTILE = 2;

export const POLICE = 3;

/** Squad tactics carried out over time (tactics.ts); taking cover is done at once. */
export const TACTIC_ADVANCE = 1;
export const TACTIC_FALL_BACK = 2;
export const TACTIC_FLANK = 3;

/** UNIT_TYPES row for a unit kind. */
/** Partway along a ladder or fire escape and still going (not stopped on a platform). */
export function climbing(unit: Unit): boolean {
  return unit.climb > 0 && unit.climb !== unit.climbTo;
}

export function typeOf(kind: number) {
  return UNIT_TYPES[kind === AGENT ? 0 : kind === POLICE ? 2 : 1];
}

/** Record where the player has put an agent: the end of a move, where it got
 *  out of a car or off a train, or where it picked up what it was sent for. */
export function setPost(unit: Unit, x: number, y: number): void {
  unit.postX = x;
  unit.postY = y;
}

/**
 * How fast a unit goes along the leg of its route it is on: an agent set to
 * walk walks (AGENT_WALK) unless that leg was ordered at a run; anyone else,
 * or with no route, at full speed.
 */
export function legSpeed(unit: Unit): number {
  if (!unit.walking) return unit.maxSpeed;
  for (let at = 0; at < unit.legs.length; at += LEG) if (unit.legs[at + 2] > unit.pathIdx) return unit.legs[at + 4] ? unit.maxSpeed : Math.min(unit.maxSpeed, AGENT_WALK);
  return Math.min(unit.maxSpeed, AGENT_WALK);
}

/** Civilian moods. */
export const CALM = 0;

export const CURIOUS = 1;

export const CAUTIOUS = 2;

export const FLEEING = 3;

export interface Unit {
  id: number;
  kind: number;
  x: number;
  y: number;
  /** Facing, length ONE. */
  fx: number;
  fy: number;
  radius: number;
  maxSpeed: number;
  /** Speed for the current order (arrive-together may lower it). */
  speed: number;
  /** Speed it is actually moving at, mm a tick: eases toward `speed` and down to a stop (SPEED_RAMP). */
  nowSpeed: number;
  /** Turning round (TURNS.pivotOver): 0 not; -2 a new route, to be checked
   *  on its first step; -1 braking first, carried on the way it was going;
   *  more than 0, ticks left standing to turn. */
  turn: number;
  /** The way it last moved, length ONE (0,0 before it has): the way a turn
   *  starts from, and the way it carries on while braking into one. */
  turnX: number;
  turnY: number;
  /** Waypoints [x,y,...] in mm. */
  path: number[];
  pathIdx: number;
  /** Where it stood when the route was planned, mm: the start of the first
   *  stretch, which rounding the first corner takes the way in from. */
  routeX: number;
  routeY: number;
  /** Tick it last chose a target from scratch; it keeps that target for a second. */
  picked: number;
  goalX: number;
  goalY: number;
  /** Facing to take on arrival (0,0 = keep). */
  goalFx: number;
  goalFy: number;
  moving: boolean;
  bestDist: number;
  noProgress: number;
  repaths: number;
  /** Civilians: ticks to wait before wandering again. */
  idle: number;
  /** Order id for arrive-together groups (0 = not synchronised). */
  order: number;
  /** Target arrival tick for arrive-together. */
  arriveBy: number;
  /**
   * Route legs, flattened [x, y, endIdx, hold, run, ...] (stride LEG): each leg's
   * target slot, the path index at which that leg is complete, and 1 if the
   * unit waits there until released (a hold point). The path holds every leg
   * concatenated, so units flow through waypoints without stopping.
   */
  legs: number[];
  /** Civilians: CALM, CURIOUS, CAUTIOUS or FLEEING. */
  mood: number;
  /** Civilians: 1 = a reaction route is waiting for path budget. */
  react: number;
  /** Civilians: where the pending reaction goes. */
  rx: number;
  ry: number;
  /** Health; 0 = down. */
  hp: number;
  maxHp: number;
  /** Index into WEAPONS, -1 = unarmed. */
  weapon: number;
  /** Ticks until the next shot. */
  cooldown: number;
  /** Unit currently shot at (0 = none). */
  target: number;
  /** Agents: unit named in an attack order (0 = none). */
  focus: number;
  /** 1 while moving to close in on an enemy, 2 while stepping into cover
   *  (rather than on a player order). */
  chasing: number;
  /** Agents in a group attack order: top speed while closing in, the group's
   *  slowest, so a fast agent doesn't arrive alone (0 = no cap). */
  pace: number;
  /** How rattled the unit is by fire aimed at it, 0 to SUPPRESS.max. */
  supp: number;
  /** How much risk it takes, 0-100 (NERVE). Agents always have their own;
   *  gangs and police have -1, meaning their side's (see nerveOf), unless a
   *  testing-ground squad was placed with a nerve of its own. */
  nerve: number;
  /** Leaned out from cover until this tick (0 = not): while out its body is
   *  at (x + outX, y + outY), where it can be hit and fires from. */
  outUntil: number;
  outX: number;
  outY: number;
  /** Cover held against the current target: 0 none, 1 half, 2 full (display only). */
  cover: number;
  /** Frag, smoke and flash grenades carried (GRENADE, SMOKE, FLASH). */
  frags: number;
  smokes: number;
  flashes: number;
  /** Sticky bombs and planted charges carried (STICKY, CHARGE). */
  stickies: number;
  charges: number;
  /** Mines carried (TRIP), each set as a tripwire or proximity mine. */
  trips: number;
  /** Shock lassos carried (LASSO). */
  lassos: number;
  /** Who this agent is going after with the lasso (unit id, 0 none); ticks
   *  left aiming it (0 not aiming); no shot before tick `lassoWait` (after a miss). */
  lassoAt: number;
  lassoT: number;
  lassoWait: number;
  /** The captive this agent holds on the line (unit id, 0 none). */
  towing: number;
  /** The agent holding this captive on the line (unit id, 0 not caught). */
  tether: number;

  /** A charge to plant: 0 none, 1 timed, 2 remote, 3 a tripwire mine, 4 a proximity mine, at (plantX, plantY);
   *  `planting` is the tick it will be set, 0 while still on the way. */
  plant: number;
  plantX: number;
  plantY: number;
  planting: number;
  /** Where the planter stood when ordered to plant, to walk back to once the
   *  charge is set; -1 when they planted where they stood. */
  plantBackX: number;
  plantBackY: number;
  /** How long a timed charge's timer runs once set, ticks, or how far a
   *  tripwire mine's trip line reaches or a proximity mine's ring, mm; 0 for
   *  the usual CHARGE.timer, TRIP.length or TRIP.ring. */
  plantTimer: number;
  /** The level the spot to plant at is on: 0 the street, else a roof or
   *  deck's id (only a mine goes up there). */
  plantLayer: number;
  /** 1 when the player has set this agent to walk on its move orders (a
   *  double-click still runs that leg), 0 to run (AGENT_WALK). */
  walking: number;
  /** Ticks left dazed by a flashbang: can't aim or fire, pinned down (FLASH). */
  dazed: number;
  /** On the ladder or fire escape it stands at: how far along it is, in
   *  ticks from the ground end, + 1 (0 = not on one; LADDERS). */
  climb: number;
  /** Where along it (ticks + 1) it is climbing to: an end, or a fire escape's
   *  platform it was sent to. While short of it, it can't move on, aim, fire,
   *  throw or plant; stopped on a platform it can aim and fire. */
  climbTo: number;
  /** Sent to a fire escape's platform: that stop's index + 1 on the escape at
   *  landing `perchAt`, while it walks there (0 = not). */
  perch: number;
  perchAt: number;
  /** A squad tactic it is carrying out with others (tactics.ts): 0 none, else
   *  TACTIC_ADVANCE, TACTIC_FALL_BACK or TACTIC_FLANK. `tacticSet` names the
   *  group carrying it out together (the lowest id among them); `bound` is 0
   *  while it is its half's turn to move, 1 while it covers the others;
   *  `bounds` counts the moves made so far; `tacticAt` is the tick its last
   *  tactic ended (-1 never), so a side doesn't change its mind every second. */
  tactic: number;
  tacticSet: number;
  bound: number;
  bounds: number;
  tacticAt: number;
  /** Where a tactic heads for (mm), -1 -1 for none: advance or fall back toward
   *  it as well as by the enemies known, a flank or take cover round it as
   *  though an enemy stood there (tactics.ts; set by a squad plan). */
  tacticGoalX: number;
  tacticGoalY: number;
  /** The squad plan it is carrying out with others (the game mode's, e.g. the
   *  real-time mode's plans.ts), 0 none. Any order of the player's own on
   *  foot calls it off for this unit (orders.ts). */
  plan: number;
  /** Weapons carried (indexes into WEAPONS); `weapon` is the one in hand. */
  inv: number[];
  /** Agents: dropped weapon ordered to fetch (0 = none). */
  pickup: number;
  /** Rounds left in each weapon's magazine, indexed by weapon kind. */
  ammo: number[];
  /** Weapon kind being reloaded + 1 (0 = not reloading); the time left is `cooldown`. */
  reloading: number;
  /** Tick of this unit's last shot or last target (for topping up). */
  busyTick: number;
  /** Police hunt it until this tick: it fired on police, or an officer saw it attack. */
  wanted: number;
  /** It last attacked anyone (shot, grenade, charge, run-over) up to POLICE.wanted before this tick; gangs know a Covert agent until then. */
  fired: number;
  /** Agents: index into STANCES. */
  stance: number;
  /** Hostiles: 0 patrolling, 1 alerted. */
  alert: number;
  /** Hostiles: squad number. */
  group: number;
  /** Last known enemy position and when it was last confirmed. */
  lastX: number;
  lastY: number;
  alertTick: number;
  /** Tick this unit last took a hit (-1 = never). */
  hurtTick: number;
  /** Gunfire damage taken since `burstT`, hundredths of a hit point (the burst guard; see FIGHT_PACE.burst). */
  burst: number;
  burstT: number;
  /** The part of a tick (thousandths) the last gap between shots ran past its
   *  whole ticks, added to the next gap so a fast gun keeps its rate. */
  shotCarry: number;
  /** Hundredths of a hit point from earlier hits not yet taken off `hp`\n   *  (see woundFrom in fighting.ts). */
  hurtCarry: number;
  /** How the gun in hand is carried: CARRY_AWAY, CARRY_LOW or CARRY_UP (content/combat.ts). */
  carry: number;
  /** Ticks left bringing the gun up to `raiseTo` (0 = not raising). */
  raising: number;
  raiseTo: number;
  /** Where the gun points while up, length ONE; it swings onto a target at
   *  the gun's `swing` rate (bringToBear in fighting.ts). */
  aimX: number;
  aimY: number;
  /** Where its head and chest point, length ONE, and its gun with nothing to
   *  shoot at (look.ts): round a blind corner ahead, or scanning as it walks. */
  lookX: number;
  lookY: number;
  /** The first point of its route ahead it can't see (mm; 0, 0 none): the blind
   *  corner it looks round. Worked out every LOOK.every ticks. */
  peekX: number;
  peekY: number;
  /** Hit chance (tenths of a point) lost to the muzzle climbing through a
   *  run of fire; settles back each tick (CLIMB_SETTLE). */
  climbed: number;
  /** Level it stands on: 0 = the ground, otherwise a roof id. */
  layer: number;
  /** Lookouts: 1 = holds a fixed post (postX, postY) and never patrols or chases. */
  post: number;
  /** Lookouts: their roof post. Agents (whose `post` stays 0): where the player
   *  last put them, which they go back to once a fight is over (see setPost);
   *  -1 until set, and then an agent takes the spot where it first stands. */
  postX: number;
  postY: number;
  /** Agents: index into AGENT_BUILDS (-1 = an ordinary operative, no stats). */
  build: number;
  /** Agents: location order, DUTY_NONE, DUTY_FIRE, DUTY_GUARD or DUTY_PATROL. */
  duty: number;
  /** Where the order points (fire zone, guard post or patrol centre) and its radius. */
  dutyX: number;
  dutyY: number;
  dutyR: number;
  /** Patrol: which ring point is next. */
  dutyLeg: number;
  /** Patrol: tick of the last fight (walks on DUTY.resume ticks later). */
  dutyT: number;
  /** Vehicle id this unit rides in (0 = on foot). */
  ride: number;
  /** Vehicle id this agent is walking to climb into (0 = none). */
  board: number;
  /** Agents heading for a train: (station index + 1) * 4 + which way (1 with the
   *  street, 2 against it, 3 either); 0 = none. They walk to the platform and
   *  board the first such train that stops there. A train rider has ride =
   *  -(track + 1). */
  rail: number;
  /** Train riders: station index + 1 to get off at (0 = the end of the line). */
  railOff: number;
  /** Train riders: tile index + 1 to walk to once off (0 = stay on the platform). */
  railGoal: number;
  /** Agents: 0 free; 1 held in place by the player (Hold); 2 waiting at a hold
   *  point on its route. A held unit keeps its route and fires at what it can
   *  hit from where it stands, but moves only once released. */
  hold: number;
  /** Agents: more dropped weapons to fetch after `pickup`, in order (a pick-up list). */
  loot: number[];
  /** Civilians at work: 0 none, 1 firefighter, 2 paramedic. */
  job: number;
  /** In the squad's charge (a mission's client or hostage): 0 not; WARD_HELD
   *  held under guard, waiting to be freed; WARD_WITH going with the squad. */
  ward: number;
  /** A ward with the squad: the agent it keeps with (unit id, 0 none). */
  follow: number;
  /** A casualty a paramedic has seen to (treated, or covered if dead). */
  tended: number;
  /** A paramedic: the casualty they're with, and ticks spent with them. */
  care: number;
  careT: number;
  /** An onlooker: what they came to see (a body's id, or minus a car's id), and when. */
  gawk: number;
  gawkAt: number;
}

// Location orders (see dutyThink in squad.ts). Numbers rather than strings
// because they live in hashed, snapshotted unit state.
/** No location order. */
export const DUTY_NONE = 0;
/** Hold position and keep firing on a spot, closing in only if it is out of reach. */
export const DUTY_FIRE = 1;
/** Stand round a post and go after enemies inside its radius, then return. */
export const DUTY_GUARD = 2;
/** Walk a ring of eight points round a spot, stopping to fight. */
export const DUTY_PATROL = 3;

/** Carries a gun at all (the one to take alive in a subdue mission doesn't). */
export function armed(unit: Unit): boolean {
  return unit.weapon >= 0 || unit.inv.length > 0;
}
