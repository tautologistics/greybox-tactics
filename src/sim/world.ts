// The simulation: fixed 20 Hz tick, integer state, commands in, state out.
// No rendering, DOM or network code lives here. Everything the client does to
// the game goes through issue(), and every issued command is logged with its
// tick so a run can be replayed bit-for-bit.

import { hungarian } from './assign.ts';
import { type Formation, legalizeSlots, placeSlots, slotOffsets } from './formation.ts';
import { generateMap, isBlocked, isOpaque, isRoad, layerAt, layerHeight, nearestWalkable, ROAD_PERIOD, ROAD_WIDTH, tileCenter, tileOf, TILE, type GameMap } from './map.ts';
import { Hasher, ONE, dist, idiv, isqrt, normalize } from './math.ts';
import { findPath, pathLength, smoothPath } from './path.ts';
import { nextInt, seedRng, type RngState } from './rng.ts';
import { makeVision, packBits, tileLine, unpackBits, updateVision, type Vision } from './vision.ts';
import { EVENT_KINDS, type EventKind } from '../content/events.ts';
import { CROWD } from '../content/crowd.ts';
import { carriageAt, shuttleHalf, trainState, trainsAt, TRAIN, type Mover, type TrainState } from './transit.ts';
import { DRIVEN, PARKED, TRAFFIC, applyCells, arrivalCar, exitSpot, onCar, parkedFromMap, placeCar, planDrive, spawnTraffic, stamp, stepVehicles, unstamp, vehicleById, type Vehicle } from './vehicle.ts';
import { EMS, GANG_BACKUP, PAINT_AMBULANCE, PAINT_FIRE, PAINT_GANG, PAINT_POLICE, RAIL_RIDE, VEHICLE } from '../content/vehicles.ts';
import { AGENT_BUILDS, STAT_EFFECT, capacity, type AgentBuild } from '../content/agents.ts';
import { CARRY_MAX, HEIGHT, POLICE_RESPONSE, TOPUP_AFTER, COVER_PENALTY, COVER_SEEK_TILES, PICKUP_REACH, SWITCH_TICKS, DEFAULT_STANCE, HOSTILES_SEEK_COVER, LOOKOUT, STANCES, UNIT_TYPES, WEAPONS, CLOSE_RANGE, SUPPRESS, REACTION, DUTY, AWARE, GANG, PACE, ZONE, POLICE_HEAT, GANG_WORD, FIGHT_PACE, ENEMY_RAMP, SQUAD_LINK, POLICE_AWARE } from '../content/combat.ts';

export const TICK_HZ = 20;
export const TICK_MS = 1000 / TICK_HZ;

export const AGENT = 0;
export const CIVILIAN = 1;
export const HOSTILE = 2;
export const POLICE = 3;

/** UNIT_TYPES row for a unit kind. */
function typeOf(kind: number) {
  return UNIT_TYPES[kind === AGENT ? 0 : kind === POLICE ? 2 : 1];
}

export const AGENT_RADIUS = 350;
export const CIV_RADIUS = 300;
export const AGENT_SPEED = 220; // mm per tick = 4.4 m/s
export const CIV_SPEED = 70; // 1.4 m/s
export const CIV_RUN = 190; // 3.8 m/s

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
  /** Waypoints [x,y,...] in mm. */
  path: number[];
  pathIdx: number;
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
   * Route legs, flattened [x, y, endIdx, hold, ...] (stride LEG): each leg's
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
  /** Cover held against the current target: 0 none, 1 half, 2 full (display only). */
  cover: number;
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
  /** Seen firing: police hunt it until this tick. */
  wanted: number;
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
  /** Gunfire damage taken since `burstT` (the burst guard; see FIGHT_PACE.burst). */
  burst: number;
  burstT: number;
  /** Level it stands on: 0 = the ground, otherwise a roof id. */
  layer: number;
  /** Lookouts: 1 = holds a fixed post (postX, postY) and never patrols or chases. */
  post: number;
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
  /** A casualty a paramedic has seen to (treated, or covered if dead). */
  tended: number;
  /** A paramedic: the casualty they're with, and ticks spent with them. */
  care: number;
  careT: number;
  /** An onlooker: what they came to see (a body's id, or minus a car's id), and when. */
  gawk: number;
  gawkAt: number;
}

/** Route legs stride: [x, y, endIdx, hold]. */
export const LEG = 4;

export const DUTY_NONE = 0;
export const DUTY_FIRE = 1;
export const DUTY_GUARD = 2;
export const DUTY_PATROL = 3;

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
/** Agents close in on and shoot one enemy. */
/** Send the nearest of these agents to pick up a dropped weapon. */
export interface PickupCmd {
  t: 'pickup';
  ids: number[];
  drop: number;
  tick?: number;
}

/** A weapon lying on the ground. */
export interface Drop {
  id: number;
  /** The body it fell from (0 = none). */
  from: number;
  weapon: number;
  /** Rounds left in its magazine. */
  ammo: number;
  x: number;
  y: number;
  tick: number;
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
export type Command =
  | PlaceCmd
  | PostureCmd
  | ClearCmd
  | MoveCmd
  | StopCmd
  | SpawnCmd
  | EventCmd
  | StanceCmd
  | AttackCmd
  | PickupCmd
  | DutyCmd
  | EnterCmd
  | BoardCmd
  | ExitCmd
  | HoldCmd
  | LootCmd;

/** A shot, kept a few ticks for renderers (not part of the hashed state). */
export interface Shot {
  tick: number;
  from: number;
  to: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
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
  /** Set up an eliminate-and-extract mission. */
  mission?: boolean;
  /** Mission number in the campaign (1 = first): enemies get tougher and hit
   *  harder as it rises (ENEMY_RAMP). 0 = base tuning. */
  level?: number;
  /** Each hostile squad (and the mission's guards) posts a rifleman on a nearby roof. */
  lookouts?: boolean;
  /** The player's agents: a build and starting kit each. Replaces `agents` when given. */
  squad?: SquadMember[];
  /** Cars driving the streets (0 = none; parked cars are always there). */
  traffic?: number;
  /** Police squads and gang backup arrive by car along the roads (off: police appear near the scene on foot, and gangs get no backup). */
  arrivals?: boolean;
  /** Fire engines come for burning cars and ambulances for people down. */
  ems?: boolean;
  /** Corrupt police: cops and gangs leave each other alone (off: they fight once either has guns out). */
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
/** Living agents must all be this close to the extraction point. */
export const EXTRACT_RADIUS = 6000;
/** Guards posted with the target (on top of opts.hostiles). */
export const MISSION_GUARDS = 3;
/** The target is tougher than a plain guard (percent of normal health). */
export const TARGET_HP_PCT = 150;

/** Eliminate a guarded target, then get every living agent to extraction. */
export interface Mission {
  /** Unit id of the target. */
  target: number;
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
}

const CIV_PATHS_PER_TICK = 3;
const REACT_PATHS_PER_TICK = 6;
const INCIDENT_EVERY = 500; // 25 s
const VISION_EVERY = 4; // 5 Hz

function makeUnit(id: number, kind: number, x: number, y: number): Unit {
  const agent = kind !== CIVILIAN;
  return {
    id,
    kind,
    x,
    y,
    fx: 0,
    fy: -ONE,
    radius: agent ? AGENT_RADIUS : CIV_RADIUS,
    maxSpeed: agent ? AGENT_SPEED : CIV_SPEED,
    speed: agent ? AGENT_SPEED : CIV_SPEED,
    path: [],
    pathIdx: 0,
    goalX: x,
    goalY: y,
    goalFx: 0,
    goalFy: 0,
    moving: false,
    bestDist: 0,
    noProgress: 0,
    repaths: 0,
    idle: 0,
    order: 0,
    arriveBy: 0,
    legs: [],
    mood: CALM,
    react: 0,
    rx: 0,
    ry: 0,
    hp: 30,
    maxHp: 30,
    weapon: -1,
    cooldown: 0,
    target: 0,
    focus: 0,
    chasing: 0,
    stance: DEFAULT_STANCE,
    alert: 0,
    group: 0,
    lastX: 0,
    lastY: 0,
    alertTick: 0,
    hurtTick: -1,
    burst: 0,
    burstT: -1000,
    layer: 0,
    post: 0,
    postX: 0,
    postY: 0,
    build: -1,
    pace: 0,
    supp: 0,
    cover: 0,
    inv: [],
    pickup: 0,
    ammo: fullMags(),
    reloading: 0,
    busyTick: -1000,
    wanted: -1,
    duty: 0,
    dutyX: 0,
    dutyY: 0,
    dutyR: 0,
    dutyLeg: 0,
    dutyT: 0,
    ride: 0,
    board: 0,
    rail: 0,
    railOff: 0,
    railGoal: 0,
    hold: 0,
    loot: [],
    job: 0,
    tended: 0,
    care: 0,
    careT: 0,
    gawk: 0,
    gawkAt: -100000,
  };
}

function randomWalkableTile(w: World, cx: number, cy: number, radiusTiles: number): [number, number] | null {
  const m = w.map;
  for (let tries = 0; tries < 12; tries++) {
    const x = cx - radiusTiles + nextInt(w.rng, radiusTiles * 2 + 1);
    const y = cy - radiusTiles + nextInt(w.rng, radiusTiles * 2 + 1);
    if (!isBlocked(m, x, y)) return [x, y];
  }
  return null;
}

export function createWorld(o: WorldOptions): World {
  const opts: Required<WorldOptions> = {
    seed: o.seed >>> 0,
    agents: o.agents ?? 4,
    civilians: o.civilians ?? 30,
    incidents: o.incidents ?? true,
    size: Math.max(64, Math.min(512, o.size ?? 128)),
    hostiles: Math.max(0, Math.min(32, o.hostiles ?? 0)),
    police: o.police ?? false,
    dispatch: o.dispatch ?? true,
    rail: o.rail ?? false,
    mission: o.mission ?? false,
    level: Math.max(0, Math.min(99, Math.floor(o.level ?? 0))),
    lookouts: o.lookouts ?? false,
    squad: (o.squad ?? []).filter((q) => AGENT_BUILDS[q.build]).slice(0, 12),
    traffic: Math.max(0, Math.min(200, o.traffic ?? 0)),
    arrivals: o.arrivals ?? false,
    ems: o.ems ?? false,
    corrupt: o.corrupt ?? false,
    hideouts: Math.max(0, Math.min(8, o.hideouts ?? 0)),
    autoPickup: o.autoPickup ?? true,
  };
  if (opts.squad.length) opts.agents = opts.squad.length;
  const map = generateMap(opts.seed, opts.size, opts.size, { rail: opts.rail });
  const w: World = {
    opts,
    map,
    tick: 0,
    rng: seedRng(opts.seed),
    units: [],
    nextId: 1,
    incidents: [],
    nextIncident: 1,
    nextOrder: 1,
    vision: makeVision(map),
    shots: [],
    squadHurtTick: -1,
    drops: [],
    nextDrop: 1,
    squads: [],
    dispatches: [],
    nextGroup: 1000,
    mission: null,
    log: [],
    queue: [],
    stats: { pathsThisTick: 0, pathsTotal: 0 },
    vehicles: [],
    nextVehicle: 1,
    trng: seedRng((opts.seed ^ 0x7a4ff1c) >>> 0),
    heat: [],
    zones: [],
    wantedPts: 0,
    wantedLast: -100000,
    reinforceAt: 0,
    warns: [],
    wordAt: -100000,
    wordN: 0,
    backups: 0,
    backupAt: 0,
    nextGang: 900,
    calls: [],
    posture: [1, 1],
  };
  w.vehicles = parkedFromMap(w);
  if (opts.traffic) spawnTraffic(w, opts.traffic);
  // agents in a tight block at spawn
  const sx = tileCenter(map.spawnX);
  const sy = tileCenter(map.spawnY);
  for (let i = 0; i < opts.agents; i++) {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const a = addUnit(w, AGENT, sx + (col - 1) * 1000 - 500, sy + row * 1000 - 500);
    if (opts.squad[i]) applyBuild(a, opts.squad[i]);
  }
  for (let i = 0; i < opts.civilians; i++) {
    const t = randomWalkableTile(w, map.spawnX, map.spawnY, opts.size <= 128 ? 50 : (opts.size >> 1) - 4);
    if (t) addUnit(w, CIVILIAN, tileCenter(t[0]), tileCenter(t[1]));
  }
  spawnHostiles(w);
  if (opts.mission) setupMission(w);
  makeZones(w);
  if (opts.lookouts) postLookouts(w);
  refreshVision(w);
  return w;
}

function addUnit(w: World, kind: number, x: number, y: number): Unit {
  const [tx, ty] = nearestWalkable(w.map, tileOf(x), tileOf(y));
  const px = isBlocked(w.map, tileOf(x), tileOf(y)) ? tileCenter(tx) : x;
  const py = isBlocked(w.map, tileOf(x), tileOf(y)) ? tileCenter(ty) : y;
  const u = makeUnit(w.nextId++, kind, px, py);
  if (kind === CIVILIAN) u.idle = nextInt(w.rng, 60);
  else arm(w, u);
  w.units.push(u);
  return u;
}

export function unitById(w: World, id: number): Unit | undefined {
  // ids are dense and increasing; units are never removed in this prototype
  const u = w.units[id - 1];
  if (u && u.id === id) return u;
  // police squads leave the map, so ids stay sorted but not dense
  let lo = 0;
  let hi = w.units.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const v = w.units[mid];
    if (v.id === id) return v;
    if (v.id < id) lo = mid + 1;
    else hi = mid - 1;
  }
  return undefined;
}

/** Give an agent or hostile its health and the next weapon in its type's rotation. */
function arm(w: World, u: Unit): void {
  const type = typeOf(u.kind);
  let n = 0;
  for (const v of w.units) if (v.kind === u.kind) n++;
  u.hp = u.maxHp = type.hp;
  u.weapon = type.weapons[n % type.weapons.length];
  u.inv = [u.weapon];
  if (u.kind === AGENT) setStance(u, DEFAULT_STANCE);
}

function setStance(u: Unit, stance: number): void {
  const st = STANCES[stance];
  if (!st) return;
  u.stance = stance;
  u.maxSpeed = idiv(idiv(AGENT_SPEED * st.speed, 100) * speedPct(u), 100);
  if (!u.order) u.speed = u.maxSpeed;
}

// ---------------------------------------------------------------- agent builds

export function buildOf(u: Unit): AgentBuild | null {
  return u.build >= 0 ? AGENT_BUILDS[u.build] ?? null : null;
}

/** A stat's distance from an ordinary operative's 3 (0 for units without a build). */
function statDelta(u: Unit, key: keyof AgentBuild['stats']): number {
  const b = buildOf(u);
  return b ? b.stats[key] - 3 : 0;
}

/** Kilograms carried. */
export function loadOf(u: Unit): number {
  let kg = 0;
  for (const k of u.inv) kg += WEAPONS[k].kg;
  return kg;
}

/** Carrying capacity in kg (no limit but slots for units without a build). */
export function capacityOf(u: Unit): number {
  const b = buildOf(u);
  return b ? capacity(b) : 1 << 20;
}

/** Running speed as a percent of an ordinary operative's: the speed stat, less any load. */
export function speedPct(u: Unit): number {
  const b = buildOf(u);
  if (!b) return 100;
  const S = STAT_EFFECT;
  let pct = 100 + S.speed * (b.stats.speed - 3);
  const frac = idiv(loadOf(u) * 100, capacity(b));
  if (frac > S.loadFree) {
    const slow = idiv((Math.min(frac, 100) - S.loadFree) * (100 - S.loadSlowest), 100 - S.loadFree);
    pct = idiv(pct * (100 - slow), 100);
  }
  return pct;
}

/** Give an agent its build: health from toughness, and its starting kit if it fits. */
/**
 * The weapons a build actually carries from a wished-for kit: in order, no
 * repeats, at most CARRY_MAX, and no heavier in total than the build can carry.
 */
export function fitKit(build: number, wish: readonly number[]): number[] {
  const b = AGENT_BUILDS[build];
  const kit: number[] = [];
  let kg = 0;
  if (!b) return kit;
  for (const k of wish) {
    if (!WEAPONS[k] || kit.includes(k) || kit.length >= CARRY_MAX || kg + WEAPONS[k].kg > capacity(b)) continue;
    kit.push(k);
    kg += WEAPONS[k].kg;
  }
  return kit;
}

function applyBuild(u: Unit, q: SquadMember): void {
  const b = AGENT_BUILDS[q.build];
  u.build = q.build;
  u.hp = u.maxHp = typeOf(AGENT).hp + STAT_EFFECT.tough * (b.stats.tough - 3);
  u.inv = fitKit(q.build, q.kit ?? b.kit);
  u.weapon = u.inv.length ? u.inv[0] : -1;
  setStance(u, u.stance);
}

/** Place hostile squads of four at road crossings well away from the agents. */
function spawnHostiles(w: World): void {
  const m = w.map;
  const n = w.opts.hostiles;
  if (n <= 0) return;
  const spots: [number, number][] = [];
  for (let y = ROAD_PERIOD; y < m.h - 8; y += ROAD_PERIOD) {
    for (let x = ROAD_PERIOD; x < m.w - 8; x += ROAD_PERIOD) {
      const cx = x + (ROAD_WIDTH >> 1);
      const cy = y + (ROAD_WIDTH >> 1);
      if (isRoad(cx, cy, m) && dist(cx, cy, m.spawnX, m.spawnY) >= 45) spots.push([cx, cy]);
    }
  }
  if (spots.length === 0) return;
  let group = 1;
  for (let made = 0; made < n; group++) {
    const k = nextInt(w.rng, spots.length);
    const [cx, cy] = spots[k];
    spots.splice(k, 1);
    for (let i = 0; i < 4 && made < n; i++, made++) {
      const u = addUnit(w, HOSTILE, tileCenter(cx) + ((i & 1) * 2 - 1) * 900, tileCenter(cy) + ((i >> 1) * 2 - 1) * 900);
      u.group = group;
      u.idle = 40 + nextInt(w.rng, 200);
    }
    if (spots.length === 0) break;
  }
}

/**
 * Rooftop lookouts: for each hostile group, a rifleman on the nearest
 * accessible roof to where the group starts (one lookout per roof). They hold
 * the roof edge that overlooks the street, see further, and raise their group.
 */
function postLookouts(w: World): void {
  const m = w.map;
  if (!m.roofs || !m.roof || !m.roofs.length) return;
  const starts = new Map<number, Unit>();
  for (const u of w.units) if (u.kind === HOSTILE && u.group && !starts.has(u.group)) starts.set(u.group, u);
  const used = new Set<number>();
  const groups = [...starts.keys()].sort((a, b) => a - b);
  const L = LOOKOUT;
  for (let gi = 0; gi < groups.length; gi++) {
    if (gi % L.every !== 0) continue;
    const g = groups[gi];
    const s = starts.get(g)!;
    const sx = tileOf(s.x);
    const sy = tileOf(s.y);
    let best = -1;
    let bd = L.reach * L.reach + 1;
    for (let y = Math.max(0, sy - L.reach); y <= Math.min(m.h - 1, sy + L.reach); y++) {
      for (let x = Math.max(0, sx - L.reach); x <= Math.min(m.w - 1, sx + L.reach); x++) {
        const i = y * m.w + x;
        const r = m.roof[i];
        if (!r || used.has(r) || m.roofs[r - 1].walk || m.roofs[r - 1].height < L.minHeight) continue;
        const d = (x - sx) * (x - sx) + (y - sy) * (y - sy);
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
    }
    if (best < 0) continue;
    const rid = m.roof[best];
    used.add(rid);
    const u = makeUnit(w.nextId++, HOSTILE, tileCenter(best % m.w), tileCenter(Math.floor(best / m.w)));
    arm(w, u);
    u.weapon = L.weapon;
    u.inv = [L.weapon];
    u.group = g;
    u.layer = rid;
    u.post = 1;
    u.postX = u.x;
    u.postY = u.y;
    // face the squad's start: the street the roof overlooks
    const [fx, fy] = normalize(s.x - u.x, s.y - u.y);
    if (fx || fy) {
      u.fx = fx;
      u.fy = fy;
    }
    u.maxSpeed = u.speed = PACE.patrol;
    w.units.push(u);
  }
}

/** A lookout holds its roof: shoot what it can hit, otherwise go back to the post. */
function lookoutThink(w: World, u: Unit): void {
  if (u.alert) {
    const t = u.target ? unitById(w, u.target) : undefined;
    if (t && canHit(w, u, t)) {
      u.lastX = t.x;
      u.lastY = t.y;
      u.alertTick = w.tick;
      if (u.moving) stopHere(u);
      return;
    }
    if (w.tick - u.alertTick > GANG.search) u.alert = 0;
  }
  if (u.moving || (w.tick + u.id) % 20 !== 0) return;
  if (dist(u.x, u.y, u.postX, u.postY) > 1500) {
    if (routeUnit(w, u, u.postX, u.postY)) u.speed = u.maxSpeed;
  }
}

// ---------------------------------------------------------------- mission

/** Road crossings (tile centres) of the map. */
function crossings(m: GameMap): [number, number][] {
  const out: [number, number][] = [];
  for (let y = ROAD_PERIOD; y < m.h - 8; y += ROAD_PERIOD) {
    for (let x = ROAD_PERIOD; x < m.w - 8; x += ROAD_PERIOD) {
      // a crossing swallowed by a park is no crossing
      if (isRoad(x + (ROAD_WIDTH >> 1), y + (ROAD_WIDTH >> 1), m)) out.push([x + (ROAD_WIDTH >> 1), y + (ROAD_WIDTH >> 1)]);
    }
  }
  return out;
}

/**
 * Post the target and its guards at a crossing far from the agents (one of the
 * farthest few, picked by the seed), and put extraction on a crossing on the
 * agents' side of the city but clear of where they start.
 */
function setupMission(w: World): void {
  const m = w.map;
  const all = crossings(m);
  if (all.length === 0) return;
  const far = all
    .map((c) => ({ c, d: dist(c[0], c[1], m.spawnX, m.spawnY) }))
    .sort((a, b) => b.d - a.d || a.c[1] - b.c[1] || a.c[0] - b.c[0]);
  const pick = far[nextInt(w.rng, Math.min(4, far.length))].c;
  const group = 900;
  const px = tileCenter(pick[0]);
  const py = tileCenter(pick[1]);
  const target = addUnit(w, HOSTILE, px, py);
  target.group = group;
  target.maxHp = target.hp = idiv(target.hp * TARGET_HP_PCT, 100);
  for (let i = 0; i < MISSION_GUARDS; i++) {
    const a = (i + 1) & 3;
    const g = addUnit(w, HOSTILE, px + ((a & 1) * 2 - 1) * 1400, py + ((a >> 1) * 2 - 1) * 1400);
    g.group = group;
  }
  // extraction: away from the target, as near the start as possible but not on it
  const span = dist(pick[0], pick[1], m.spawnX, m.spawnY);
  const near = all
    .filter((c) => dist(c[0], c[1], m.spawnX, m.spawnY) >= 20 && dist(c[0], c[1], pick[0], pick[1]) * 2 >= span)
    .map((c) => ({ c, d: dist(c[0], c[1], m.spawnX, m.spawnY) }))
    .sort((p, q) => p.d - q.d || p.c[1] - q.c[1] || p.c[0] - q.c[0]);
  const best: [number, number] = near.length ? near[nextInt(w.rng, Math.min(3, near.length))].c : [m.spawnX, m.spawnY];
  w.mission = { target: target.id, group, postX: px, postY: py, ex: tileCenter(best[0]), ey: tileCenter(best[1]), state: MISSION_RUNNING, endTick: -1 };
}

/** Advance the mission: target down opens extraction; all agents there wins; all agents down loses. */
function updateMission(w: World): void {
  const ms = w.mission;
  if (!ms || ms.state >= MISSION_WON) return;
  let alive = 0;
  let home = 0;
  for (const u of w.units) {
    if (u.kind !== AGENT || u.hp <= 0) continue;
    alive++;
    if (dist(u.x, u.y, ms.ex, ms.ey) <= EXTRACT_RADIUS) home++;
  }
  if (alive === 0) {
    ms.state = MISSION_LOST;
    ms.endTick = w.tick;
    return;
  }
  if (ms.state === MISSION_RUNNING) {
    const t = unitById(w, ms.target);
    if (t && t.hp > 0) return;
    ms.state = MISSION_EXTRACT;
    // the target's people raise the alarm
    const tx = t ? t.x : ms.postX;
    const ty = t ? t.y : ms.postY;
    const alarm = EVENT_KINDS.findIndex((k) => k.id === 'alarm');
    if (alarm >= 0) addEvent(w, alarm, tx, ty);
    alertGroup(w, ms.group, tx, ty);
    return;
  }
  if (home === alive) {
    ms.state = MISSION_WON;
    ms.endTick = w.tick;
  }
}

/** The target's guards and hideout gangs hold their ground rather than walking the streets. */
function holdsPost(w: World, u: Unit): boolean {
  return zoneOf(w, u.group) !== undefined;
}

// ---------------------------------------------------------------- guarded zones

/** The mission's compound, and the first few gang squads without a lookout hold hideouts. */
function makeZones(w: World): void {
  if (w.mission) w.zones.push({ group: w.mission.group, x: w.mission.postX, y: w.mission.postY });
  const starts = new Map<number, Unit>();
  for (const u of w.units) if (u.kind === HOSTILE && u.group && u.group < 900 && !starts.has(u.group)) starts.set(u.group, u);
  const groups = [...starts.keys()].sort((a, b) => a - b);
  let made = 0;
  for (let gi = 0; gi < groups.length && made < w.opts.hideouts; gi++) {
    // lookouts go to every LOOKOUT.every-th group from the first; hideouts take the others
    if (w.opts.lookouts && gi % LOOKOUT.every === 0) continue;
    const s = starts.get(groups[gi])!;
    w.zones.push({ group: groups[gi], x: tileCenter(tileOf(s.x)), y: tileCenter(tileOf(s.y)) });
    made++;
  }
}

export function zoneOf(w: World, group: number): Zone | undefined {
  for (const z of w.zones) if (z.group === group) return z;
  return undefined;
}

/** How deep (x, y) is in zone z: 0 outside, 1 keep out, 2 warning, 3 too close. */
export function zoneLevelAt(z: Zone, x: number, y: number): number {
  const d = dist(x, y, z.x, z.y);
  if (d > ZONE.radius) return 0;
  if (d > idiv(ZONE.radius * ZONE.warnPct, 100)) return 1;
  if (d > idiv(ZONE.radius * ZONE.corePct, 100)) return 2;
  return 3;
}

/** The deepest zone level any living agent on foot stands at, and which zone. */
export function zoneAlarm(w: World): { level: number; zone: Zone | null } {
  let level = 0;
  let zone: Zone | null = null;
  for (const z of w.zones) {
    if (!w.units.some((d) => d.kind === HOSTILE && d.group === z.group && d.hp > 0)) continue;
    for (const a of w.units) {
      if (a.kind !== AGENT || a.hp <= 0) continue;
      const l = zoneLevelAt(z, a.x, a.y);
      if (l > level) {
        level = l;
        zone = z;
      }
    }
  }
  return { level, zone };
}

export function agents(w: World): Unit[] {
  return w.units.filter((u) => u.kind === AGENT);
}

// ---------------------------------------------------------------- orders

export interface MovePlan {
  /** Order centre after snapping out of walls. */
  cx: number;
  cy: number;
  fx: number;
  fy: number;
  /** Unit ids in the order they were given. */
  ids: number[];
  /** Slot for each id (same order as ids). */
  slots: [number, number][];
}

/**
 * Pure: work out where each unit in a move order would end up. The client uses
 * this to draw an exact preview before the order is issued.
 */
export function planMove(
  w: World,
  ids: number[],
  x: number,
  y: number,
  formation: Formation,
  spacing: number,
  fxIn?: number,
  fyIn?: number,
  fromGoals = false,
): MovePlan | null {
  const units = ids.map((id) => unitById(w, id)).filter((u): u is Unit => !!u && u.hp > 0);
  // where each unit starts this leg from: its current goal when appending a waypoint
  const ox = (u: Unit): number => (fromGoals && u.moving ? u.goalX : u.x);
  const oy = (u: Unit): number => (fromGoals && u.moving ? u.goalY : u.y);
  if (units.length === 0) return null;
  const m = w.map;
  let cx = x;
  let cy = y;
  const gl = layerAt(m, x, y);
  if (isBlocked(m, tileOf(cx), tileOf(cy), gl)) {
    const [tx, ty] = nearestWalkable(m, tileOf(cx), tileOf(cy), gl);
    cx = tileCenter(tx);
    cy = tileCenter(ty);
  }
  let fx: number;
  let fy: number;
  if (fxIn !== undefined && fyIn !== undefined && (fxIn !== 0 || fyIn !== 0)) {
    [fx, fy] = normalize(fxIn, fyIn);
  } else {
    let sx = 0;
    let sy = 0;
    for (const u of units) {
      sx += ox(u);
      sy += oy(u);
    }
    const mx = idiv(sx, units.length);
    const my = idiv(sy, units.length);
    if (dist(mx, my, cx, cy) < 500) [fx, fy] = [units[0].fx, units[0].fy];
    else [fx, fy] = normalize(cx - mx, cy - my);
  }
  const n = units.length;
  const r = units.reduce((a, u) => Math.max(a, u.radius), 0);
  const ideal = n === 1 ? ([[cx, cy]] as [number, number][]) : placeSlots(slotOffsets(formation, n, spacing), cx, cy, fx, fy);
  const legal = legalizeSlots(m, cx, cy, ideal, r, Math.max(2 * r + 150, idiv(spacing * 4, 5)), gl);
  // assign slots to units minimising total straight-line distance
  const cost = units.map((u) => legal.map(([sx, sy]) => dist(ox(u), oy(u), sx, sy)));
  const assign = hungarian(cost);
  return {
    cx,
    cy,
    fx,
    fy,
    ids: units.map((u) => u.id),
    slots: units.map((_, i) => legal[assign[i]]),
  };
}

function routeUnit(w: World, u: Unit, gx: number, gy: number): boolean {
  const m = w.map;
  let sx = tileOf(u.x);
  let sy = tileOf(u.y);
  if (isBlocked(m, sx, sy, u.layer)) [sx, sy] = nearestWalkable(m, sx, sy, u.layer);
  const ground = u.kind === CIVILIAN;
  const gl = ground ? 0 : layerAt(m, gx, gy);
  let gtx = tileOf(gx);
  let gty = tileOf(gy);
  if (isBlocked(m, gtx, gty, gl)) {
    [gtx, gty] = nearestWalkable(m, gtx, gty, gl);
    gx = tileCenter(gtx);
    gy = tileCenter(gty);
  }
  w.stats.pathsThisTick++;
  w.stats.pathsTotal++;
  const tiles = findPath(m, sx, sy, gtx, gty, u.kind !== CIVILIAN ? 40000 : 4000, undefined, u.layer, gl, ground);
  if (!tiles) {
    u.path = [];
    u.moving = false;
    return false;
  }
  u.path = smoothPath(m, u.x, u.y, tiles, gx, gy, u.radius - 20);
  u.pathIdx = 0;
  u.goalX = gx;
  u.goalY = gy;
  u.legs = [gx, gy, u.path.length, 0];
  u.moving = true;
  u.bestDist = Infinity;
  u.noProgress = 0;
  return true;
}

/** Append a leg from the unit's current goal to (gx, gy). False if unreachable. */
function appendLeg(w: World, u: Unit, gx: number, gy: number): boolean {
  const m = w.map;
  const sl = layerAt(m, u.goalX, u.goalY);
  let sx = tileOf(u.goalX);
  let sy = tileOf(u.goalY);
  if (isBlocked(m, sx, sy, sl)) [sx, sy] = nearestWalkable(m, sx, sy, sl);
  const gl = layerAt(m, gx, gy);
  let gtx = tileOf(gx);
  let gty = tileOf(gy);
  if (isBlocked(m, gtx, gty, gl)) {
    [gtx, gty] = nearestWalkable(m, gtx, gty, gl);
    gx = tileCenter(gtx);
    gy = tileCenter(gty);
  }
  w.stats.pathsThisTick++;
  w.stats.pathsTotal++;
  const tiles = findPath(m, sx, sy, gtx, gty, 40000, undefined, sl, gl);
  if (!tiles) return false;
  const seg = smoothPath(m, u.goalX, u.goalY, tiles, gx, gy, u.radius - 20);
  for (const v of seg) u.path.push(v);
  u.goalX = gx;
  u.goalY = gy;
  u.legs.push(gx, gy, u.path.length, 0);
  return true;
}

/**
 * Re-route to the current leg's target after getting stuck, keeping the
 * later legs of the route.
 */
function rerouteKeepingLegs(w: World, u: Unit): void {
  let k = 0;
  while (k < u.legs.length && u.legs[k + 2] <= u.pathIdx) k += LEG;
  if (k >= u.legs.length) {
    routeUnit(w, u, u.goalX, u.goalY);
    return;
  }
  const tail = u.path.slice(u.legs[k + 2]);
  const later = u.legs.slice(k + LEG);
  const oldEnd = u.legs[k + 2];
  const holdHere = u.legs[k + 3];
  const finalX = u.goalX;
  const finalY = u.goalY;
  if (!routeUnit(w, u, u.legs[k], u.legs[k + 1])) return;
  u.legs[3] = holdHere;
  const base = u.path.length;
  for (const v of tail) u.path.push(v);
  for (let i = 0; i < later.length; i += LEG) u.legs.push(later[i], later[i + 1], later[i + 2] - oldEnd + base, later[i + 3]);
  if (later.length) {
    u.goalX = finalX;
    u.goalY = finalY;
  }
}

function applyMove(w: World, c: MoveCmd): void {
  const plan = planMove(w, c.ids, c.x, c.y, c.formation, c.spacing, c.fx, c.fy, !!c.queue);
  if (!plan) return;
  const routed: Unit[] = [];
  plan.ids.forEach((id, i) => {
    const u = unitById(w, id)!;
    const [sx, sy] = plan.slots[i];
    u.order = 0;
    u.goalFx = plan.fx;
    u.goalFy = plan.fy;
    u.speed = u.maxSpeed;
    u.chasing = 0;
    u.pace = 0;
    if (u.kind === AGENT) {
      u.focus = 0;
      u.duty = 0;
    }
    if (c.queue && u.moving && u.path.length > 0) {
      if (appendLeg(w, u, sx, sy) && c.hold) u.legs[u.legs.length - 1] = 1;
      routed.push(u); // (an unreachable leg keeps the existing route)
      return;
    }
    // a fresh route ends a wait at a hold point (queued after one, it waits on)
    if (!c.queue && u.hold === 2) u.hold = 0;
    u.repaths = 0;
    if (routeUnit(w, u, sx, sy)) {
      if (c.hold) u.legs[3] = 1;
      routed.push(u);
    }
  });
  if (c.together && routed.length > 1) {
    // Target arrival = when the longest route finishes at full speed.
    const ticks = routed.reduce((a, u) => Math.max(a, Math.ceil(remaining(u) / u.maxSpeed)), 1);
    const order = w.nextOrder++;
    for (const u of routed) {
      u.order = order;
      u.arriveBy = w.tick + ticks;
    }
    pace(w);
  }
}

function remaining(u: Unit): number {
  return pathLength(u.x, u.y, u.path, u.pathIdx);
}

/**
 * Arrive-together: each member re-paces every tick to hit the group's target
 * tick, so pushes and detours self-correct. Anyone behind schedule runs flat
 * out. The target never moves, which avoids slow units holding up fast ones
 * behind them in a feedback loop.
 */
function pace(w: World): void {
  for (const u of w.units) {
    if (!u.order || !u.moving || u.hold) continue;
    const left = u.arriveBy - w.tick;
    if (left <= 0) {
      u.speed = u.maxSpeed;
      continue;
    }
    u.speed = Math.max(40, Math.min(u.maxSpeed, Math.ceil(remaining(u) / left)));
  }
}

function applyCommand(w: World, c: Command): void {
  // any new order on foot calls off a walk to a car
  if (c.t === 'move' || c.t === 'attack' || c.t === 'pickup' || c.t === 'duty' || c.t === 'loot')
    for (const id of c.ids) {
      const u = unitById(w, id);
      if (u && !u.ride) {
        u.board = 0;
        u.rail = 0;
      }
      // any new order calls off a fetch and the rest of a pick-up list
      if (u) {
        u.loot = [];
        u.pickup = 0;
      }
    }
  switch (c.t) {
    case 'move': {
      const foot = driveCars(w, c.ids, c.x, c.y);
      if (foot.length === c.ids.length) applyMove(w, c);
      else if (foot.length) applyMove(w, { ...c, ids: foot });
      break;
    }
    case 'enter':
      applyEnter(w, c);
      break;
    case 'board':
      applyBoard(w, c);
      break;
    case 'exit':
      applyExit(w, c);
      break;
    case 'stop':
      for (const id of c.ids) {
        const u = unitById(w, id);
        if (!u) continue;
        u.board = 0;
        u.rail = 0;
        if (u.ride) {
          const v = vehicleById(w, u.ride);
          if (v) {
            v.route = [];
            v.ri = 0;
          }
          continue;
        }
        u.path = [];
        u.legs = [];
        u.moving = false;
        u.order = 0;
        u.pace = 0;
        u.duty = 0;
        u.goalX = u.x;
        u.goalY = u.y;
        u.goalFx = 0;
        u.goalFy = 0;
      }
      break;
    case 'spawn':
      addUnit(w, c.kind, c.x, c.y);
      break;
    case 'place':
      applyPlace(w, c);
      break;
    case 'posture':
      if ((c.side === 0 || c.side === 1) && c.level >= 0 && c.level <= 2) w.posture[c.side] = c.level;
      break;
    case 'clear':
      applyClear(w, c.what);
      break;
    case 'event':
      addEvent(w, c.kind, c.x, c.y);
      break;
    case 'stance':
      for (const id of c.ids) {
        const u = unitById(w, id);
        if (u && u.kind === AGENT) setStance(u, c.stance);
      }
      break;
    case 'pickup': {
      const d = w.drops.find((x) => x.id === c.drop);
      if (!d) break;
      let best: Unit | null = null;
      let bd = Infinity;
      for (const id of c.ids) {
        const u = unitById(w, id);
        if (!u || u.kind !== AGENT || u.hp <= 0 || !canCarry(u, d.weapon)) continue;
        const dd = dist(u.x, u.y, d.x, d.y);
        if (dd < bd) {
          best = u;
          bd = dd;
        }
      }
      if (!best) break;
      fetchDrop(w, best, d);
      break;
    }
    case 'attack': {
      const t = unitById(w, c.target);
      if (!t || t.hp <= 0 || (t.kind !== HOSTILE && t.kind !== POLICE)) break;
      let slowest = 0;
      if (c.ids.length > 1)
        for (const id of c.ids) {
          const u = unitById(w, id);
          if (u && u.kind === AGENT && u.hp > 0 && (!slowest || u.maxSpeed < slowest)) slowest = u.maxSpeed;
        }
      for (const id of c.ids) {
        const u = unitById(w, id);
        if (!u || u.kind !== AGENT || u.hp <= 0) continue;
        u.focus = t.id;
        u.target = t.id;
        u.duty = 0;
        u.legs = [];
        u.pace = slowest;
        if (!canHit(w, u, t)) chase(w, u, t.x, t.y);
        else stopHere(u);
      }
      break;
    }
    case 'hold':
      applyHold(w, c);
      break;
    case 'loot':
      applyLoot(w, c);
      break;
    case 'duty':
      applyDuty(w, c);
      break;
  }
}

/** How far off a police car placed in the testing ground starts driving in (mm). */
const PLACED_CAR_FROM = 30000;

function applyPlace(w: World, c: PlaceCmd): void {
  const max = w.map.w * TILE - 1;
  const may = w.map.h * TILE - 1;
  const x = Math.max(0, Math.min(max, c.x));
  const y = Math.max(0, Math.min(may, c.y));
  if (c.what === 'car') {
    placeCar(w, x, y);
    return;
  }
  if (c.what === 'copcar') {
    // a patrol car with a squad aboard drives in from down the street and
    // lets them out here; like a placed squad, they stay until cleared
    const car = arrivalCar(w, x, y, PLACED_CAR_FROM, 1, PAINT_POLICE);
    if (!car) return;
    const group = w.nextGroup++;
    crewCar(w, car, POLICE, Math.max(1, Math.min(VEHICLE.seats, c.n ?? 4)), group);
    w.squads.push({ group, x, y, until: 0x3fffffff, exitX: car.x, exitY: car.y, leaving: 0 });
    return;
  }
  if (c.what === 'civ') {
    const n = Math.max(1, Math.min(20, c.n ?? 5));
    for (let i = 0; i < n; i++) addUnit(w, CIVILIAN, x + nextInt(w.rng, 6001) - 3000, y + nextInt(w.rng, 6001) - 3000);
    return;
  }
  const n = Math.max(1, Math.min(8, c.n ?? 4));
  let group: number;
  if (c.what === 'gang') {
    group = 1;
    for (const u of w.units) if (u.kind === HOSTILE && u.group < 900 && u.group >= group) group = u.group + 1;
    if (w.mission && w.mission.group >= group) group = w.mission.group + 1;
    if (group >= 900) return;
  } else group = w.nextGroup++;
  const kind = c.what === 'gang' ? HOSTILE : POLICE;
  if (c.train === 0 || c.train === 1) {
    // aboard a train, off at its next stop and staying on that platform
    const t = trainState(w.map, c.train, w.tick);
    const k = !t ? -1 : t.stop >= 0 ? t.stop : (t.ahead[0] ?? -1);
    if (k < 0) return;
    const d = w.map.rail!.stations[k].door;
    const sx = tileCenter(d % w.map.w);
    const sy = tileCenter(Math.floor(d / w.map.w));
    for (const u of boardSquad(w, kind, n, group, c.train, k, sx, sy, false)) u.idle = 40 + nextInt(w.rng, 200);
    if (kind === POLICE) w.squads.push({ group, x: sx, y: sy, until: 0x3fffffff, exitX: sx, exitY: sy, leaving: 0 });
    return;
  }
  for (let k = 0; k < n; k++) {
    const u = addUnit(w, kind, x + ((k & 1) * 2 - 1) * 900 + (k >> 2) * 1000, y + (((k >> 1) & 1) * 2 - 1) * 900);
    u.group = group;
    u.idle = 40 + nextInt(w.rng, 200);
  }
  // a squad placed by hand stays until it's cleared
  if (kind === POLICE) w.squads.push({ group, x, y, until: 0x3fffffff, exitX: x, exitY: y, leaving: 0 });
}

function applyClear(w: World, what: string): void {
  if (what === 'car') {
    // cars driving the streets with nobody aboard; parked and burnt-out cars stay
    w.vehicles = w.vehicles.filter((v) => v.mode !== TRAFFIC || v.role !== 0 || v.riders.length > 0);
    return;
  }
  const kind = what === 'gang' ? HOSTILE : what === 'police' ? POLICE : what === 'civ' ? CIVILIAN : -1;
  if (kind < 0) return;
  if (kind === POLICE) {
    // police cars go too, with anyone still aboard
    for (const v of w.vehicles) if (v.role === 1 && !v.wreck && !v.burn && v.mode === PARKED) unstamp(w, v);
    w.vehicles = w.vehicles.filter((v) => v.role !== 1 || !!v.wreck || !!v.burn);
    w.units = w.units.filter((u) => u.kind !== POLICE);
  } else w.units = w.units.filter((u) => u.kind !== kind || u.ride > 0);
  if (kind === POLICE) {
    w.dispatches = [];
    w.squads = w.squads.filter((q) => w.units.some((u) => u.kind === POLICE && u.group === q.group));
  }
  for (const u of w.units) {
    if (u.target && !unitById(w, u.target)) u.target = 0;
    if (u.focus && !unitById(w, u.focus)) u.focus = 0;
  }
}

/** Who police take for armed and dangerous: anyone wanted, and when told to shoot on sight, every agent and gang member. */
function wantedBy(w: World, a: Unit): boolean {
  return a.wanted > w.tick || (w.posture[1] === 2 && (a.kind === AGENT || a.kind === HOSTILE));
}

/** Who police and that unit fight: anyone wanted, and gang members with guns out
 *  (alerted or shooting), who fight police back, unless the police are corrupt. */
function policeFoe(w: World, b: Unit): boolean {
  if (b.kind === HOSTILE) return !w.opts.corrupt && (b.alert > 0 || wantedBy(w, b));
  // corrupt police side with a gang against the agents it's fighting
  return wantedBy(w, b) || (w.opts.corrupt && b.kind === AGENT && gangFighting(w, b));
}

/** A police squad knows this agent by sight: its meter is at AWARE.know or above
 *  (seen while wanted, or watched too long with guns showing). */
function policeKnows(w: World, group: number, a: Unit): boolean {
  if (a.kind !== AGENT || w.posture[1] === 0) return false;
  const h = w.heat.find((t) => t.group === group);
  return !!h && h.meter >= AWARE.know;
}

/** Agents a gang member is shooting at this tick (derived from state, so not saved). */
const gangTargets = new WeakMap<World, { tick: number; ids: Set<number> }>();
function gangFighting(w: World, a: Unit): boolean {
  let c = gangTargets.get(w);
  if (!c || c.tick !== w.tick) {
    const ids = new Set<number>();
    for (const u of w.units) if (u.kind === HOSTILE && u.hp > 0 && u.alert && u.target) ids.add(u.target);
    c = { tick: w.tick, ids };
    gangTargets.set(w, c);
  }
  return c.ids.has(a.id);
}

/** Corrupt police: officers and gang members who come across the other side fighting
 *  the agents join in against them. */
function allies(w: World): void {
  if (!w.opts.corrupt || w.tick % 10 !== 0) return;
  const R = ALLY_REACH;
  const done = new Set<number>();
  for (const u of w.units) {
    if (u.hp <= 0 || !u.alert || !u.target || (u.kind !== POLICE && u.kind !== HOSTILE)) continue;
    const t = unitById(w, u.target);
    if (!t || t.kind !== AGENT || t.hp <= 0) continue;
    const other = u.kind === POLICE ? HOSTILE : POLICE;
    for (const v of w.units) {
      if (v.kind !== other || v.hp <= 0 || v.alert || v.ride || done.has(v.group)) continue;
      if (dist(u.x, u.y, v.x, v.y) > R) continue;
      done.add(v.group);
      alertGroup(w, v.group, t.x, t.y);
    }
  }
}

/** How near (mm) a fight must be for the other side to join in, with corrupt police. */
const ALLY_REACH = 25000;

/** Testing ground: sides told to hunt go after the nearest agent. */
function hunt(w: World): void {
  if (w.tick % 20 !== 0 || (w.posture[0] !== 2 && w.posture[1] !== 2)) return;
  const done = new Set<number>();
  for (const u of w.units) {
    if (u.hp <= 0 || u.ride || done.has(u.group)) continue;
    if (!(u.kind === HOSTILE && w.posture[0] === 2) && !(u.kind === POLICE && w.posture[1] === 2)) continue;
    done.add(u.group);
    let best: Unit | null = null;
    let bd = Infinity;
    for (const a of w.units) {
      if (a.kind !== AGENT || a.hp <= 0) continue;
      const d = dist(u.x, u.y, a.x, a.y);
      if (d < bd) {
        bd = d;
        best = a;
      }
    }
    if (best) alertGroup(w, u.group, best.x, best.y, true, true);
  }
}

/** Ring directions, length 1000, a quarter-turn apart in eighths. */
const RING = [
  [1000, 0], [707, 707], [0, 1000], [-707, 707],
  [-1000, 0], [-707, -707], [0, -1000], [707, -707],
];

/** A walkable street-level point near (x, y) + direction k scaled to r. */
function ringPoint(w: World, x: number, y: number, k: number, r: number): [number, number] {
  const [dx, dy] = RING[k & 7];
  const px = Math.max(0, Math.min(w.map.w * TILE - 1, x + idiv(dx * r, 1000)));
  const py = Math.max(0, Math.min(w.map.h * TILE - 1, y + idiv(dy * r, 1000)));
  const [tx, ty] = nearestWalkable(w.map, tileOf(px), tileOf(py));
  return [tileCenter(tx), tileCenter(ty)];
}

function applyDuty(w: World, c: DutyCmd): void {
  const units: Unit[] = [];
  for (const id of c.ids) {
    const u = unitById(w, id);
    if (u && u.kind === AGENT && u.hp > 0) units.push(u);
  }
  const n = units.length;
  units.forEach((u, i) => {
    u.focus = 0;
    u.pickup = 0;
    u.pace = 0;
    u.legs = [];
    u.chasing = 0;
    u.duty = c.duty;
    u.dutyT = -1000;
    if (c.duty === DUTY_FIRE) {
      u.dutyX = c.x;
      u.dutyY = c.y;
      u.dutyR = c.r || DUTY.fireRadius;
      // hold where you stand; dutyThink closes in only if the spot is out of reach
      stopHere(u);
    } else if (c.duty === DUTY_GUARD) {
      // the first holds the spot, the rest stand round it
      const [px, py] = i === 0 ? ringPoint(w, c.x, c.y, 0, 0) : ringPoint(w, c.x, c.y, i - 1, 1600);
      u.dutyX = px;
      u.dutyY = py;
      u.dutyR = c.r || DUTY.guardRadius;
      chase(w, u, px, py);
      u.chasing = 0;
    } else if (c.duty === DUTY_PATROL) {
      u.dutyX = c.x;
      u.dutyY = c.y;
      u.dutyR = c.r || DUTY.patrolRadius;
      // spread out round the ring
      u.dutyLeg = idiv(i * 8, Math.max(1, n));
      const [px, py] = ringPoint(w, c.x, c.y, u.dutyLeg, u.dutyR);
      chase(w, u, px, py);
      u.chasing = 0;
    } else u.duty = 0;
  });
}

/** Apply a command now (between ticks) and log it against the current tick. */
/** Send the agent nearest the first listed weapon to fetch them all in turn. */
function applyLoot(w: World, c: LootCmd): void {
  const list = c.drops.filter((id) => w.drops.some((d) => d.id === id));
  if (!list.length) return;
  const d0 = w.drops.find((d) => d.id === list[0])!;
  let best: Unit | null = null;
  let bd = Infinity;
  for (const id of c.ids) {
    const u = unitById(w, id);
    if (!u || u.kind !== AGENT || u.hp <= 0 || u.ride) continue;
    const dd = dist(u.x, u.y, d0.x, d0.y);
    if (dd < bd) {
      best = u;
      bd = dd;
    }
  }
  if (!best) return;
  best.loot = list.slice(1);
  fetchDrop(w, best, d0);
}

function fetchDrop(w: World, u: Unit, d: Drop): void {
  u.pickup = d.id;
  u.focus = 0;
  u.duty = 0;
  u.legs = [];
  chase(w, u, d.x, d.y);
  u.chasing = 0;
}

/** After a fetch: on to the next weapon on the list it can still carry. */
function nextLoot(w: World, u: Unit): void {
  while (u.loot.length) {
    const id = u.loot.shift()!;
    const d = w.drops.find((x) => x.id === id);
    if (!d || !canCarry(u, d.weapon)) continue;
    if (dist(u.x, u.y, d.x, d.y) <= PICKUP_REACH) {
      takeDrop(w, u, d);
      continue;
    }
    fetchDrop(w, u, d);
    return;
  }
}

function applyHold(w: World, c: HoldCmd): void {
  const released: Unit[] = [];
  for (const id of c.ids) {
    const u = unitById(w, id);
    if (!u || u.kind !== AGENT || u.hp <= 0) continue;
    if (c.on) {
      u.hold = 1;
      continue;
    }
    if (!u.hold) continue;
    u.hold = 0;
    u.bestDist = Infinity;
    u.noProgress = 0;
    released.push(u);
  }
  // arrive-together groups released together: re-time from now
  const orders = new Map<number, Unit[]>();
  for (const u of released) {
    if (!u.order || !u.moving) continue;
    const g = orders.get(u.order);
    if (g) g.push(u);
    else orders.set(u.order, [u]);
  }
  for (const g of orders.values()) {
    const ticks = g.reduce((a, u) => Math.max(a, Math.ceil(remaining(u) / u.maxSpeed)), 1);
    for (const u of g) u.arriveBy = w.tick + ticks;
  }
}

export function issue(w: World, c: Command): void {
  const stamped = { ...c, tick: w.tick } as Command;
  w.log.push(stamped);
  applyCommand(w, stamped);
}

// ---------------------------------------------------------------- tick

/** The leg ending at path index i, if it is a hold point still to be honoured. */
function holdLegAt(u: Unit, i: number): number {
  for (let k = 0; k < u.legs.length; k += LEG) if (u.legs[k + 2] === i && u.legs[k + 3]) return k;
  return -1;
}

function moveUnit(u: Unit): void {
  if (!u.moving || u.pathIdx >= u.path.length || u.hp <= 0 || u.hold) return;
  let budget = u.speed;
  let moved = false;
  let dxTotal = 0;
  let dyTotal = 0;
  while (budget > 0 && u.pathIdx < u.path.length) {
    const tx = u.path[u.pathIdx];
    const ty = u.path[u.pathIdx + 1];
    const dx = tx - u.x;
    const dy = ty - u.y;
    const d = isqrt(dx * dx + dy * dy);
    const last = u.pathIdx + 2 >= u.path.length;
    if (d <= budget) {
      u.x = tx;
      u.y = ty;
      dxTotal += dx;
      dyTotal += dy;
      budget -= d;
      u.pathIdx += 2;
      u.bestDist = Infinity;
      u.noProgress = 0;
      moved = true;
      if (last) break;
      const hk = holdLegAt(u, u.pathIdx);
      if (hk >= 0) {
        // a hold point: wait here until released
        u.legs[hk + 3] = 0;
        u.hold = 2;
        break;
      }
    } else {
      const sx = idiv(dx * budget, d);
      const sy = idiv(dy * budget, d);
      u.x += sx;
      u.y += sy;
      dxTotal += sx;
      dyTotal += sy;
      budget = 0;
      moved = true;
    }
  }
  if (moved && (dxTotal !== 0 || dyTotal !== 0)) {
    const [fx, fy] = normalize(dxTotal, dyTotal);
    // turn smoothly: blend towards the new heading
    const bx = u.fx + fx;
    const by = u.fy + fy;
    if (bx !== 0 || by !== 0) [u.fx, u.fy] = normalize(bx, by);
  }
}

/**
 * Keep a unit's level in step with where it stands: on a roof tile it's on
 * that roof, on open ground it's on the ground, and on a stair landing it takes
 * the level its route goes to next (staying put keeps the level it came on).
 */
function updateLayer(m: GameMap, u: Unit): void {
  if (!m.roof) return;
  const tx = tileOf(u.x);
  const ty = tileOf(u.y);
  if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h) return;
  const i = ty * m.w + tx;
  if (m.blocked[i]) {
    if (m.roof[i]) u.layer = m.roof[i];
    return;
  }
  // under or on a raised walkway: stays at the level it's on
  if (m.deck && m.deck[i]) {
    if (u.layer !== m.roof[i]) u.layer = 0;
    return;
  }
  const s = m.stair![i];
  if (!s) {
    u.layer = 0;
    return;
  }
  if (!u.moving || u.pathIdx >= u.path.length) return;
  const nx = tileOf(u.path[u.pathIdx]);
  const ny = tileOf(u.path[u.pathIdx + 1]);
  const ni = ny * m.w + nx;
  if (ni === i) return;
  u.layer = (m.blocked[ni] || (m.deck && m.deck[ni])) && m.roof[ni] === s ? s : 0;
}

function separate(w: World): void {
  const us = w.units;
  const n = us.length;
  for (let i = 0; i < n; i++) {
    const a = us[i];
    if (a.hp <= 0 || a.ride) continue;
    for (let j = i + 1; j < n; j++) {
      const b = us[j];
      if (b.hp <= 0 || b.ride || b.layer !== a.layer) continue;
      const minD = a.radius + b.radius;
      const dx = b.x - a.x;
      if (dx > minD || dx < -minD) continue;
      const dy = b.y - a.y;
      if (dy > minD || dy < -minD) continue;
      const d2 = dx * dx + dy * dy;
      if (d2 >= minD * minD) continue;
      let d = isqrt(d2);
      let nx = dx;
      let ny = dy;
      if (d === 0) {
        nx = ((a.id * 7 + b.id * 13) % 3) - 1 || 1;
        ny = 1;
        d = isqrt(nx * nx + ny * ny);
      }
      const overlap = minD - d;
      // weights: who yields more. Idle units and civilians step aside.
      const wa = (a.moving ? 1 : 2) * (a.kind === CIVILIAN ? 3 : 1);
      const wb = (b.moving ? 1 : 2) * (b.kind === CIVILIAN ? 3 : 1);
      const pushA = idiv(overlap * wa, wa + wb);
      const pushB = overlap - pushA;
      a.x -= idiv(nx * pushA, d);
      a.y -= idiv(ny * pushA, d);
      b.x += idiv(nx * pushB, d);
      b.y += idiv(ny * pushB, d);
    }
  }
}

function pushOutOfWalls(m: GameMap, u: Unit): void {
  const r = u.radius;
  for (let pass = 0; pass < 2; pass++) {
    const tx = tileOf(u.x);
    const ty = tileOf(u.y);
    for (let yy = ty - 1; yy <= ty + 1; yy++) {
      for (let xx = tx - 1; xx <= tx + 1; xx++) {
        if (!isBlocked(m, xx, yy, u.layer)) continue;
        const x0 = xx * TILE;
        const y0 = yy * TILE;
        const cx = u.x < x0 ? x0 : u.x > x0 + TILE ? x0 + TILE : u.x;
        const cy = u.y < y0 ? y0 : u.y > y0 + TILE ? y0 + TILE : u.y;
        const dx = u.x - cx;
        const dy = u.y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        if (d2 === 0) {
          // centre inside the tile: leave by the nearest face
          const left = u.x - x0;
          const right = x0 + TILE - u.x;
          const top = u.y - y0;
          const bottom = y0 + TILE - u.y;
          const mn = Math.min(left, right, top, bottom);
          if (mn === left) u.x = x0 - r;
          else if (mn === right) u.x = x0 + TILE + r;
          else if (mn === top) u.y = y0 - r;
          else u.y = y0 + TILE + r;
        } else {
          const d = isqrt(d2);
          const push = r - d;
          u.x += idiv(dx * push, d) + (dx > 0 ? 1 : dx < 0 ? -1 : 0);
          u.y += idiv(dy * push, d) + (dy > 0 ? 1 : dy < 0 ? -1 : 0);
        }
      }
    }
  }
}

function checkProgress(w: World, u: Unit): void {
  if (!u.moving || u.hold) return;
  if (u.pathIdx >= u.path.length) {
    arrive(u);
    return;
  }
  const tx = u.path[u.pathIdx];
  const ty = u.path[u.pathIdx + 1];
  const d = dist(u.x, u.y, tx, ty);
  if (d + 30 < u.bestDist) {
    u.bestDist = d;
    u.noProgress = 0;
    return;
  }
  u.noProgress++;
  const goalD = dist(u.x, u.y, u.goalX, u.goalY);
  // crowded at the destination: close enough counts
  if (goalD < 700 && u.noProgress > 15) {
    arrive(u);
    return;
  }
  // crowded at an intermediate waypoint: carry on with the next leg
  if (u.noProgress > 15 && skipCrowdedWaypoint(u)) return;
  if (u.noProgress > 30) {
    if (u.repaths >= 4) {
      arrive(u);
      return;
    }
    u.repaths++;
    rerouteKeepingLegs(w, u);
  }
}

function skipCrowdedWaypoint(u: Unit): boolean {
  for (let k = 0; k + LEG < u.legs.length; k += LEG) {
    if (u.legs[k + 2] <= u.pathIdx) continue;
    if (dist(u.x, u.y, u.legs[k], u.legs[k + 1]) < 900) {
      u.pathIdx = u.legs[k + 2];
      u.bestDist = Infinity;
      u.noProgress = 0;
      if (u.legs[k + 3]) {
        // close enough to a hold point counts as there
        u.legs[k + 3] = 0;
        u.hold = 2;
      }
      return true;
    }
    return false;
  }
  return false;
}

function arrive(u: Unit): void {
  // the route's last point was a hold point: wait for release before any order queued next
  if (u.legs.length >= LEG && u.legs[u.legs.length - 1]) u.hold = 2;
  u.moving = false;
  u.path = [];
  u.legs = [];
  u.pathIdx = 0;
  u.speed = u.maxSpeed;
  u.order = 0;
  if (u.goalFx !== 0 || u.goalFy !== 0) {
    u.fx = u.goalFx;
    u.fy = u.goalFy;
  }
}

function civilianThink(w: World, u: Unit): void {
  if (u.job) return; // fire crews and paramedics answer to their call (see emsStep)
  if (u.react) {
    // reactions get a bigger path budget than idle wandering
    if (w.stats.pathsThisTick >= CIV_PATHS_PER_TICK + REACT_PATHS_PER_TICK) return;
    u.react = 0;
    u.repaths = 0;
    u.idle = 0;
    if (routeUnit(w, u, u.rx, u.ry)) u.speed = u.gawk && u.mood === CURIOUS ? ownPace(u, CIV_SPEED) : ownPace(u, moodSpeed(u.mood));
    else {
      u.mood = CALM;
      u.gawk = 0;
    }
    return;
  }
  if (u.moving) return;
  if (u.mood !== CALM) {
    // got where the reaction was taking them: linger, onlookers longest
    u.idle = u.gawk ? CROWD.stay + nextInt(w.rng, CROWD.stayMore + 1) : u.mood === CURIOUS ? 160 + nextInt(w.rng, 240) : 60 + nextInt(w.rng, 100);
    u.mood = CALM;
    return;
  }
  if (u.idle > 0) {
    u.idle--;
    return;
  }
  if (w.stats.pathsThisTick >= CIV_PATHS_PER_TICK) return;
  // errands down the street on the sidewalk, or a short stroll; then a pause
  const errand = mix(Math.imul(u.id, 977) + w.tick) % 100 < CROWD.errand;
  const t = errand ? sidewalkTile(w, tileOf(u.x), tileOf(u.y), CROWD.errandMin, CROWD.errandMax) : randomWalkableTile(w, tileOf(u.x), tileOf(u.y), CROWD.stroll);
  u.idle = CROWD.pause + nextInt(w.rng, CROWD.pauseMore + 1);
  if (!t) return;
  u.gawk = 0;
  u.goalFx = 0;
  u.goalFy = 0;
  u.repaths = 0;
  if (routeUnit(w, u, tileCenter(t[0]), tileCenter(t[1]))) u.speed = ownPace(u, CIV_SPEED);
}

/** Each person's own walking pace (fixed by who they are, no dice). */
function ownPace(u: Unit, base: number): number {
  const s = CROWD.paceSpread;
  return idiv(base * (100 - s + (mix(Math.imul(u.id, 2654435761)) % (2 * s + 1))), 100);
}

/** A sidewalk tile (walkable, off the road, next to it) between `lo` and `hi` tiles away. */
function sidewalkTile(w: World, cx: number, cy: number, lo: number, hi: number): [number, number] | null {
  const m = w.map;
  for (let tries = 0; tries < 10; tries++) {
    const r = lo + nextInt(w.rng, hi - lo + 1);
    const side = nextInt(w.rng, 4);
    const k = nextInt(w.rng, 2 * r + 1) - r;
    let x = side === 0 ? cx + r : side === 1 ? cx - r : cx + k;
    let y = side === 2 ? cy + r : side === 3 ? cy - r : cy + k;
    if (x < 1 || y < 1 || x >= m.w - 1 || y >= m.h - 1) continue;
    // slide onto the nearest sidewalk across the street grid
    for (let s = 0; s < 4 && isRoad(x, y, m); s++) {
      if (x % ROAD_PERIOD < ROAD_WIDTH) x += ROAD_WIDTH - (x % ROAD_PERIOD);
      if (y % ROAD_PERIOD < ROAD_WIDTH) y += ROAD_WIDTH - (y % ROAD_PERIOD);
    }
    if (x >= m.w - 1 || y >= m.h - 1 || isRoad(x, y, m) || isBlocked(m, x, y)) continue;
    if (!isRoad(x - 1, y, m) && !isRoad(x + 1, y, m) && !isRoad(x, y - 1, m) && !isRoad(x, y + 1, m)) continue;
    return [x, y];
  }
  return null;
}

/** Bodies, burning cars and fresh wrecks draw a ring of onlookers. */
function gawkers(w: World): void {
  const C = CROWD;
  if (!C.every || w.tick % C.every !== 0) return;
  const m = w.map;
  const sights: [number, number, number, number][] = []; // key, x, y, chance
  for (const u of w.units) {
    if (u.hp > 0 || u.ride) continue;
    sights.push([u.id, u.x, u.y, u.tended ? C.coveredChance : C.chance]);
  }
  for (const v of w.vehicles) {
    if (v.burn || (v.wreck && w.tick - v.wreckAt < C.wreckFor)) sights.push([-v.id, v.x, v.y, C.chance]);
  }
  if (!sights.length) return;
  const count = new Map<number, number>();
  for (const u of w.units) if (u.gawk && u.hp > 0) count.set(u.gawk, (count.get(u.gawk) ?? 0) + 1);
  for (const u of w.units) {
    if (u.kind !== CIVILIAN || u.job || u.hp <= 0 || u.mood !== CALM || u.react || u.gawk) continue;
    if (w.tick - u.gawkAt < C.again) continue;
    for (const [key, x, y, chance] of sights) {
      if ((count.get(key) ?? 0) >= C.cap) continue;
      const d = dist(u.x, u.y, x, y);
      if (d > C.see || d < C.near) continue;
      if (mix(Math.imul(key, 40503) + Math.imul(u.id, 977) + w.tick) % 100 >= chance) continue;
      if (!tileLine(m, tileOf(u.x), tileOf(u.y), tileOf(x), tileOf(y))) continue;
      // a spot on the ring, on their side of it, spread round by who they are
      let [dx, dy] = normalize(u.x - x, u.y - y);
      const turn = (mix(u.id) % 9) - 4; // a few steps either way round
      const [px, py] = [dx - idiv(dy * turn, 8), dy + idiv(dx * turn, 8)];
      [dx, dy] = normalize(px, py);
      const r = C.near + (mix(u.id + key) % (C.far - C.near + 1));
      u.gawk = key;
      u.gawkAt = w.tick;
      u.mood = CURIOUS;
      u.react = 1;
      u.rx = clampToMap(w, x + idiv(dx * r, ONE), m.w * TILE);
      u.ry = clampToMap(w, y + idiv(dy * r, ONE), m.h * TILE);
      u.goalFx = -dx;
      u.goalFy = -dy;
      count.set(key, (count.get(key) ?? 0) + 1);
      break;
    }
  }
}

function moodSpeed(mood: number): number {
  if (mood === FLEEING) return CIV_RUN;
  if (mood === CURIOUS) return idiv(CIV_SPEED * 13, 10);
  return CIV_SPEED;
}

/** Integer hash for choices that must not consume the world RNG. */
function mix(n: number): number {
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return (n ^ (n >>> 16)) >>> 0;
}

function clampToMap(w: World, v: number, max: number): number {
  return v < TILE ? TILE : v > max - TILE ? max - TILE : v;
}

/** Make an event happen now. `report` false: nobody calls the police (their own shots). */
export function addEvent(w: World, kind: number, x: number, y: number, report = true): Incident | null {
  const k = EVENT_KINDS[kind];
  if (!k) return null;
  const id = w.nextIncident++;
  const h = mix(Math.imul(id, 2654435761) ^ w.opts.seed);
  const inc: Incident = {
    id,
    tick: w.tick,
    kind,
    x,
    y,
    life: k.life,
    seen: 0,
    heard: 0,
    ex: x + ((h & 1023) - 512) * 16,
    ey: y + (((h >>> 10) & 1023) - 512) * 16,
  };
  senseIncident(w, inc);
  w.incidents.push(inc);
  reactCrowd(w, inc, k);
  hostilesHear(w, inc, k);
  if (k.police && report && w.opts.police) reportTrouble(w, x, y);
  return inc;
}

function senseIncident(w: World, inc: Incident): void {
  const m = w.map;
  const k = EVENT_KINDS[inc.kind];
  const tx = tileOf(inc.x);
  const ty = tileOf(inc.y);
  if (w.vision.vis[ty * m.w + tx]) inc.seen = 1;
  inc.heard = 0;
  for (const u of w.units) {
    if (u.kind === AGENT && u.hp > 0 && dist(u.x, u.y, inc.x, inc.y) <= k.hear) {
      inc.heard = 1;
      break;
    }
  }
}

function reactCrowd(w: World, inc: Incident, k: EventKind): void {
  const m = w.map;
  const etx = tileOf(inc.x);
  const ety = tileOf(inc.y);
  const maxX = m.w * TILE;
  const maxY = m.h * TILE;
  for (const u of w.units) {
    if (u.kind !== CIVILIAN || u.job || u.hp <= 0) continue;
    const d = dist(u.x, u.y, inc.x, inc.y);
    if (d > k.hear) continue;
    const los = d <= VIEW_MM && tileLine(m, tileOf(u.x), tileOf(u.y), etx, ety);
    const roll = mix(Math.imul(inc.id, 31) + u.id) % 100;
    let [dx, dy] = normalize(u.x - inc.x, u.y - inc.y);
    if (d === 0) [dx, dy] = (roll & 1) ? [ONE, 0] : [0, ONE];
    let mood = CALM;
    let reach = 0;
    if (k.fear > 0 && d < k.fear && (los || d * 2 < k.fear)) {
      // close and seen (or very close): run
      mood = FLEEING;
      reach = k.fear + 15000 + (roll % 8) * 1000;
    } else if (u.mood === FLEEING) {
      continue;
    } else if (roll < k.curiosity && d > k.watch + 3000) {
      // far enough to feel safe: come and look
      mood = CURIOUS;
      reach = k.watch + (roll % 6) * 1000;
    } else if (k.fear > 0 && d < k.fear * 2 && los) {
      // seen at a distance: back off quietly
      mood = CAUTIOUS;
      reach = k.fear * 2 + 5000;
    } else continue;
    // onlookers spread out sideways so they don't stack on one tile
    const side = mood === CURIOUS ? ((roll * 7) % 11) - 5 : 0;
    const tx = inc.x + idiv(dx * reach, ONE) + idiv(-dy * side * 1500, ONE);
    const ty = inc.y + idiv(dy * reach, ONE) + idiv(dx * side * 1500, ONE);
    u.mood = mood;
    u.react = 1;
    u.gawk = 0;
    u.rx = clampToMap(w, tx, maxX);
    u.ry = clampToMap(w, ty, maxY);
    // onlookers turn to face what they came to see
    u.goalFx = mood === CURIOUS ? -dx : 0;
    u.goalFy = mood === CURIOUS ? -dy : 0;
  }
}

/** Civilians notice danger by sight up to this far. */
const VIEW_MM = 60000;

function refreshVision(w: World): void {
  const viewers: number[] = [];
  const floors: number[] = [];
  const extra: number[] = [];
  for (const u of w.units) {
    if (u.kind !== AGENT || u.hp <= 0) continue;
    viewers.push(tileOf(u.x), tileOf(u.y));
    const f = floorOf(w, u);
    floors.push(f);
    extra.push(viewBonus(f) + STAT_EFFECT.sight * statDelta(u, 'sight'));
  }
  updateVision(w.map, w.vision, viewers, undefined, floors, extra);
  for (const inc of w.incidents) senseIncident(w, inc);
}

function updateIncidents(w: World): void {
  w.incidents = w.incidents.filter((e) => w.tick - e.tick < e.life);
  if (!w.opts.incidents) return;
  if (w.tick % INCIDENT_EVERY === 150) {
    const m = w.map;
    const kind = nextInt(w.rng, EVENT_KINDS.length);
    const t = randomWalkableTile(w, m.w >> 1, m.h >> 1, (m.w >> 1) - 4);
    if (t) addEvent(w, kind, tileCenter(t[0]), tileCenter(t[1]));
  }
}

// ---------------------------------------------------------------- combat

const COVERT = 0; // index of the Covert stance in STANCES

/**
 * Cover a unit on tile (tx, ty) has against fire from tile (sx, sy): 0 none,
 * 1 half (a low obstacle beside it on the shooter's side), 2 full (a wall).
 * Looks at the neighbouring tile towards the shooter; for a diagonal shot the
 * two side tiles count as half cover at most (a building corner).
 */
export function coverAgainst(m: GameMap, tx: number, ty: number, sx: number, sy: number): number {
  const dx = sx - tx;
  const dy = sy - ty;
  const ax = dx < 0 ? -dx : dx;
  const ay = dy < 0 ? -dy : dy;
  if (ax <= 1 && ay <= 1) return 0; // point blank: no cover
  const stx = ax * 2 >= ay ? Math.sign(dx) : 0;
  const sty = ay * 2 >= ax ? Math.sign(dy) : 0;
  const level = (x: number, y: number): number => {
    if (!isBlocked(m, x, y)) return 0;
    if (x < 0 || y < 0 || x >= m.w || y >= m.h) return 0;
    return isOpaque(m, y * m.w + x) ? 2 : 1;
  };
  let c = level(tx + stx, ty + sty);
  if (stx !== 0 && sty !== 0 && c < 1) {
    if (level(tx + stx, ty) || level(tx, ty + sty)) c = 1;
  }
  return c;
}

/** Chance (0-100) that u's next shot at t hits. */
export function hitChance(w: World, u: Unit, t: Unit, weapon = u.weapon): number {
  const wk = WEAPONS[weapon];
  const d = dist(u.x, u.y, t.x, t.y);
  let acc = wk.accuracy - idiv(wk.falloff * d, 10000) - (u.moving ? wk.moving : 0) - (t.moving ? 5 : 0);
  if (wk.close && d < CLOSE_RANGE) acc -= idiv(wk.close * (CLOSE_RANGE - d), CLOSE_RANGE);
  const high = above(w, u, t);
  if (high) acc += HEIGHT.aim;
  if (u.post) acc -= LOOKOUT.aimPenalty;
  acc += STAT_EFFECT.aim * statDelta(u, 'aim');
  if (u.supp) acc -= idiv(SUPPRESS.aim * u.supp, SUPPRESS.max);
  // cover only helps a unit that has stopped behind it
  if (!t.moving) acc -= COVER_PENALTY[coverFrom(w, t, u, high)];
  return acc < 5 ? 5 : acc > 95 ? 95 : acc;
}

/** Cover t has against fire from u, across levels. */
function coverFrom(w: World, t: Unit, u: Unit, high: boolean): number {
  const m = w.map;
  const tx = tileOf(t.x);
  const ty = tileOf(t.y);
  const ux = tileOf(u.x);
  const uy = tileOf(u.y);
  if (t.layer && t.layer !== u.layer) {
    // on a roof: the parapet is half cover against anyone lower down
    const ax = tx - ux;
    const ay = ty - uy;
    if ((ax < 0 ? -ax : ax) <= 1 && (ay < 0 ? -ay : ay) <= 1) return 0;
    return floorOf(w, u) < floorOf(w, t) ? 1 : 0;
  }
  if (t.layer) return 0; // same roof: open ground
  const c = coverAgainst(m, tx, ty, ux, uy);
  // fire from above comes over crates and low walls
  return high && c === 1 ? 0 : c;
}

/** Weapon range, stretched for a shooter with the high ground. */
function rangeAt(w: World, u: Unit, t: Unit, range: number): number {
  return above(w, u, t) ? idiv(range * (100 + HEIGHT.range), 100) : range;
}

/** Another fighter is standing on, or heading for, this spot. */
function spotTaken(w: World, u: Unit, x: number, y: number): boolean {
  for (const v of w.units) {
    if (v === u || v.kind === CIVILIAN || v.hp <= 0) continue;
    if (dist(v.x, v.y, x, y) < 800) return true;
    if (v.moving && dist(v.goalX, v.goalY, x, y) < 800) return true;
  }
  return false;
}

/**
 * Standing in the open in a fight: step to the nearest tile within a few metres
 * that has cover against t and still a clear shot at it. Returns true if it set off.
 */
function seekCover(w: World, u: Unit, t: Unit): boolean {
  if ((w.tick + u.id) % 20 !== 0 || u.weapon < 0 || u.layer) return false;
  const m = w.map;
  const ux = tileOf(u.x);
  const uy = tileOf(u.y);
  const ttx = tileOf(t.x);
  const tty = tileOf(t.y);
  if (coverAgainst(m, ux, uy, ttx, tty) > 0) return false;
  const range = reach(u);
  const R = COVER_SEEK_TILES;
  let bx = 0;
  let by = 0;
  let bs = -1;
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      const x = ux + dx;
      const y = uy + dy;
      if (isBlocked(m, x, y)) continue;
      const c = coverAgainst(m, x, y, ttx, tty);
      if (c === 0) continue;
      const cx = tileCenter(x);
      const cy = tileCenter(y);
      if (dist(cx, cy, t.x, t.y) > range || !fireLine(m, x, y, ttx, tty)) continue;
      const score = c * 100 - (dx < 0 ? -dx : dx) * 10 - (dy < 0 ? -dy : dy) * 10;
      if (score <= bs || spotTaken(w, u, cx, cy)) continue;
      bs = score;
      bx = cx;
      by = cy;
    }
  }
  if (bs < 0) return false;
  u.goalFx = 0;
  u.goalFy = 0;
  u.repaths = 0;
  u.order = 0;
  if (!routeUnit(w, u, bx, by)) return false;
  // a long way round (the other side of a building) is not worth it in a firefight
  if (pathLength(u.x, u.y, u.path) > (R + 3) * TILE) {
    stopHere(u);
    return false;
  }
  u.speed = u.maxSpeed;
  u.chasing = 2;
  return true;
}

function fullMags(): number[] {
  return WEAPONS.map((k) => k.mag);
}

/** Furthest any carried weapon reaches. */
function reach(u: Unit): number {
  let r = 0;
  for (const k of u.inv) if (WEAPONS[k].range > r) r = WEAPONS[k].range;
  return r;
}

/** Whether the unit has a free slot, the strength and no copy of this weapon. */
export function canCarry(u: Unit, weapon: number): boolean {
  return u.inv.length < CARRY_MAX && !u.inv.includes(weapon) && loadOf(u) + WEAPONS[weapon].kg <= capacityOf(u);
}

/** The carried weapon with the most expected damage per second at t's range. */
function bestWeapon(w: World, u: Unit, t: Unit): number {
  const d = dist(u.x, u.y, t.x, t.y);
  let best = -1;
  let bs = -1;
  for (const k of u.inv) {
    const wk = WEAPONS[k];
    if (rangeAt(w, u, t, wk.range) < d || u.ammo[k] <= 0) continue;
    const s = idiv(hitChance(w, u, t, k) * wk.damage * 100, wk.cooldown);
    if (s > bs) {
      best = k;
      bs = s;
    }
  }
  return best;
}

function dropWeapons(w: World, u: Unit): void {
  const offs = [0, 0, 450, 0, 0, 450, -450, 0, 0, -450];
  u.inv.forEach((k, i) => {
    const x = u.x + offs[(i % 5) * 2];
    const y = u.y + offs[(i % 5) * 2 + 1];
    const [tx, ty] = isBlocked(w.map, tileOf(x), tileOf(y)) ? [tileOf(u.x), tileOf(u.y)] : [tileOf(x), tileOf(y)];
    const px = tx === tileOf(x) && ty === tileOf(y) ? x : u.x;
    const py = tx === tileOf(x) && ty === tileOf(y) ? y : u.y;
    w.drops.push({ id: w.nextDrop++, from: u.id, weapon: k, ammo: u.ammo[k], x: px, y: py, tick: w.tick });
  });
  u.inv = [];
  u.weapon = -1;
}

function takeDrop(w: World, u: Unit, d: Drop): void {
  u.inv.push(d.weapon);
  u.ammo[d.weapon] = d.ammo;
  if (u.weapon < 0) u.weapon = d.weapon;
  if (u.build >= 0) setStance(u, u.stance); // the extra weight may slow it
  w.drops.splice(w.drops.indexOf(d), 1);
}

/** Agents pick up weapons they were sent to fetch, and (with autoPickup) any they walk over. */
function pickups(w: World): void {
  if (!w.drops.length) return;
  for (const u of w.units) {
    if (u.kind !== AGENT || u.hp <= 0 || u.ride) continue;
    for (let i = 0; i < w.drops.length; i++) {
      const d = w.drops[i];
      if (dist(u.x, u.y, d.x, d.y) > PICKUP_REACH || !canCarry(u, d.weapon)) continue;
      const wanted = u.pickup === d.id || u.loot.includes(d.id);
      if (!wanted && !w.opts.autoPickup) continue;
      takeDrop(w, u, d);
      i--;
      if (u.loot.includes(d.id)) u.loot.splice(u.loot.indexOf(d.id), 1);
      if (u.pickup === d.id) {
        u.pickup = 0;
        if (u.moving) stopHere(u);
        nextLoot(w, u);
      }
    }
    if (u.pickup && (!u.moving || !w.drops.some((d) => d.id === u.pickup))) {
      u.pickup = 0;
      nextLoot(w, u);
    }
  }
}

function isEnemy(w: World, a: Unit, b: Unit): boolean {
  if (a.kind === CIVILIAN || b.kind === CIVILIAN) return false;
  // from a car only agents shoot (passengers, or anyone once it stops); those inside can be shot at, the car taking most of it
  if (a.ride && !firesFromCar(w, a)) return false;
  if (b.ride > 0 && !vehicleById(w, b.ride)) return false;
  // police go after anyone seen shooting, and those wanted fight back
  if (a.kind === POLICE) return b.kind !== POLICE && (policeFoe(w, b) || policeKnows(w, a.group, b));
  if (b.kind === POLICE) return policeFoe(w, a) || policeKnows(w, b.group, a);
  if (a.kind === HOSTILE && b.kind === AGENT) return (w.posture[0] !== 0 || a.alert > 0) && knowsAgent(w, a.group, b);
  return a.kind === AGENT && b.kind === HOSTILE;
}

/** An agent in a car may shoot: a passenger, or the driver once it has stopped. */
function firesFromCar(w: World, a: Unit): boolean {
  // anyone aboard a train shoots out of its windows
  if (a.ride < 0) return true;
  if (a.kind !== AGENT) return false;
  const v = vehicleById(w, a.ride);
  return !!v && !v.wreck && (v.riders[0] !== a.id || v.speed === 0);
}

/** A hostile squad takes an agent for one of the squad: any agent not in Covert
 *  stance or who fired lately, and anyone once the squad knows them by sight. */
function knowsAgent(w: World, group: number, a: Unit): boolean {
  if (a.stance !== COVERT || a.wanted > w.tick) return true;
  const h = w.heat.find((t) => t.group === group);
  return !!h && h.meter >= AWARE.know;
}

/** Height (decimetres) of the floor a unit stands on. */
function floorOf(w: World, u: Unit): number {
  if (u.ride < 0) return w.map.rail?.h ?? 0;
  return u.layer ? layerHeight(w.map, u.layer) : 0;
}

/** Extra view radius (tiles) from a floor this high. */
function viewBonus(floor: number): number {
  return Math.min(HEIGHT.viewMax, idiv(floor, HEIGHT.viewPer));
}

/** True when a stands high enough above b to have the high ground. */
function above(w: World, a: Unit, b: Unit): boolean {
  return floorOf(w, a) - floorOf(w, b) >= HEIGHT.rise;
}

function clearLine(w: World, a: Unit, b: Unit): boolean {
  if (!a.layer && !b.layer && a.ride >= 0 && b.ride >= 0) return tileLine(w.map, tileOf(a.x), tileOf(a.y), tileOf(b.x), tileOf(b.y));
  return tileLine(w.map, tileOf(a.x), tileOf(a.y), tileOf(b.x), tileOf(b.y), floorOf(w, a) + HEIGHT.eye, floorOf(w, b) + HEIGHT.eye);
}

/** Train carriages this tick (worked out once a tick: a pure function of map and tick). */
let carsMemo: { m: GameMap | null; tick: number; cars: Mover[] } = { m: null, tick: -1, cars: [] };
function carriages(w: World): Mover[] {
  if (!w.map.rail) return [];
  if (carsMemo.m !== w.map || carsMemo.tick !== w.tick) carsMemo = { m: w.map, tick: w.tick, cars: trainsAt(w.map, w.tick) };
  return carsMemo.cars;
}

/** A carriage's body (3 m tall on the deck) stands in the line of fire from a to b.
 *  Those aboard that carriage shoot out of it and are shot through it. */
function trainBlocks(w: World, a: Unit, b: Unit): boolean {
  const cars = carriages(w);
  if (!cars.length) return false;
  const r = w.map.rail!;
  const hl = TRAIN.carLength >> 1;
  const hw = 1300;
  const ha = floorOf(w, a) + HEIGHT.eye;
  const hb = floorOf(w, b) + HEIGHT.eye;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const c of cars) {
    const ex = r.vert ? hw : hl;
    const ey = r.vert ? hl : hw;
    const x0 = c.x - ex;
    const x1 = c.x + ex;
    const y0 = c.y - ey;
    const y1 = c.y + ey;
    const inside = (u: Unit): boolean => u.x >= x0 && u.x <= x1 && u.y >= y0 && u.y <= y1;
    if (inside(a) || inside(b)) continue;
    // the part of the line (in thousandths) that crosses the box
    let t0 = 0;
    let t1 = 1000;
    const slab = (p: number, d: number, lo: number, hi: number): boolean => {
      if (d === 0) return p >= lo && p <= hi;
      let u0 = idiv((lo - p) * 1000, d);
      let u1 = idiv((hi - p) * 1000, d);
      if (u0 > u1) [u0, u1] = [u1, u0];
      t0 = Math.max(t0, u0);
      t1 = Math.min(t1, u1);
      return t0 <= t1;
    };
    if (!slab(a.x, dx, x0, x1) || !slab(a.y, dy, y0, y1)) continue;
    const h0 = ha + idiv((hb - ha) * t0, 1000);
    const h1 = ha + idiv((hb - ha) * t1, 1000);
    if (Math.max(h0, h1) >= r.h && Math.min(h0, h1) <= r.h + 30) return true;
  }
  return false;
}

/**
 * Line of fire between two tiles, letting either end lean one tile sideways
 * (around a corner or over a wall edge). A unit tucked against a wall can
 * shoot and be shot this way, and the wall then gives it full cover.
 */
export function fireLine(m: GameMap, ax: number, ay: number, bx: number, by: number): boolean {
  if (tileLine(m, ax, ay, bx, by)) return true;
  const dx = bx - ax;
  const dy = by - ay;
  const side = (dx < 0 ? -dx : dx) >= (dy < 0 ? -dy : dy);
  const ox = side ? 0 : 1;
  const oy = side ? 1 : 0;
  for (let i = -1; i <= 1; i++) {
    const lax = ax + ox * i;
    const lay = ay + oy * i;
    if (i !== 0 && isBlocked(m, lax, lay)) continue;
    for (let j = -1; j <= 1; j++) {
      if (i === 0 && j === 0) continue;
      const lbx = bx + ox * j;
      const lby = by + oy * j;
      if (j !== 0 && isBlocked(m, lbx, lby)) continue;
      if (tileLine(m, lax, lay, lbx, lby)) return true;
    }
  }
  return false;
}

/** A clear line of fire from a to b (walls, levels and train carriages). */
export function fireClear(w: World, a: Unit, b: Unit): boolean {
  if (trainBlocks(w, a, b)) return false;
  // across levels there's no leaning round corners: the sloped line decides
  if (a.layer || b.layer || a.ride < 0 || b.ride < 0) return clearLine(w, a, b);
  return fireLine(w.map, tileOf(a.x), tileOf(a.y), tileOf(b.x), tileOf(b.y));
}

/** In weapon range with a clear line of fire. */
function canHit(w: World, u: Unit, t: Unit): boolean {
  // an attack order makes its target an enemy, even an officer who isn't after you yet
  if (t.hp <= 0 || u.weapon < 0 || (!isEnemy(w, u, t) && u.focus !== t.id)) return false;
  if (dist(u.x, u.y, t.x, t.y) > rangeAt(w, u, t, reach(u))) return false;
  return fireClear(w, u, t);
}

function stopHere(u: Unit): void {
  u.moving = false;
  u.path = [];
  u.legs = [];
  u.pathIdx = 0;
  u.order = 0;
  u.speed = u.maxSpeed;
  u.goalX = u.x;
  u.goalY = u.y;
  u.goalFx = 0;
  u.goalFy = 0;
}

// ---------------------------------------------------------------- trains

function applyBoard(w: World, c: BoardCmd): void {
  const rail = w.map.rail;
  if (!rail || c.station < 0 || c.station >= rail.stations.length) return;
  const way = c.lane === 0 ? 1 : c.lane === 1 ? 2 : 3;
  for (const id of c.ids) {
    const u = unitById(w, id);
    if (!u || u.kind !== AGENT || u.hp <= 0 || u.ride) continue;
    u.rail = (c.station + 1) * 4 + way;
    u.board = 0;
    u.duty = 0;
    u.focus = 0;
    u.pickup = 0;
    u.loot = [];
    u.legs = [];
    u.pace = 0;
    walkToPlatform(w, u, rail.stations[c.station].door);
  }
}

function walkToPlatform(w: World, u: Unit, door: number): void {
  const m = w.map;
  chase(w, u, tileCenter(door % m.w), tileCenter(Math.floor(door / m.w)));
  u.chasing = 0;
}

/** Heading for a train: walk to the platform, then board the first train that
 *  stops there going the chosen way and has further to go. */
function railThink(w: World, u: Unit): void {
  const rail = w.map.rail;
  const k = (u.rail >> 2) - 1;
  const st = rail?.stations[k];
  if (!rail || !st) {
    u.rail = 0;
    return;
  }
  if (u.layer !== st.roof) {
    if (!u.moving && (w.tick + u.id) % 20 === 0) walkToPlatform(w, u, st.door);
    return;
  }
  const way = u.rail & 3;
  for (const lane of [0, 1]) {
    if (!((way >> lane) & 1)) continue;
    const t = trainState(w.map, lane, w.tick);
    if (!t || t.stop !== k || !t.ahead.length) continue;
    u.ride = -(lane + 1);
    u.rail = 0;
    u.railOff = 0;
    u.railGoal = 0;
    stopHere(u);
    u.target = 0;
    u.focus = 0;
    u.layer = 0;
    placeRider(w, u, lane, t);
    return;
  }
  // waiting on the platform: stand by the track
  if (!u.moving && (w.tick + u.id) % 40 === 0 && dist(u.x, u.y, tileCenter(st.door % w.map.w), tileCenter(Math.floor(st.door / w.map.w))) > 4000)
    walkToPlatform(w, u, st.door);
}

function placeRider(w: World, u: Unit, lane: number, t: TrainState): void {
  // the same carriage all the way, though the front one changes when a train turns round;
  // a squad rides together, in the carriage of its first member aboard (lowest id)
  let lead = u.id;
  for (const o of w.units) if (o.ride === u.ride && o.kind === u.kind && o.group === u.group && o.hp > 0 && o.id < lead) lead = o.id;
  const k = t.leg ? TRAIN.cars - 1 - (lead & 1) : lead & 1;
  const c = carriageAt(w.map, lane, t, k);
  u.x = c.x;
  u.y = c.y;
  u.goalX = c.x;
  u.goalY = c.y;
}

/** A rider told to go somewhere gets off at the station (still ahead) nearest
 *  it, then walks on. */
function rideTo(w: World, u: Unit, x: number, y: number): void {
  const m = w.map;
  const rail = m.rail;
  const t = trainState(m, -u.ride - 1, w.tick);
  if (!rail || !t) return;
  const cands = t.stop >= 0 ? [t.stop, ...t.ahead] : t.ahead;
  let best = -1;
  let bd = Infinity;
  for (const k of cands) {
    const d = rail.stations[k].door;
    const dd = dist(tileCenter(d % m.w), tileCenter(Math.floor(d / m.w)), x, y);
    if (dd < bd) {
      bd = dd;
      best = k;
    }
  }
  u.railOff = best + 1;
  u.railGoal = tileOf(y) * m.w + tileOf(x) + 1;
}

/** Riders go where their train goes and get off where they asked, or at the end of the line. */
function trainRiders(w: World): void {
  const m = w.map;
  const rail = m.rail;
  if (!rail) return;
  // a short line's trains turn round at the buffers onto the other track, both at once
  if (rail.shuttle && w.tick > 0 && w.tick % shuttleHalf(m) === 0)
    for (const u of w.units) if (u.ride < 0) u.ride = -(2 - (-u.ride - 1));
  let n = 0;
  for (const u of w.units) {
    if (u.ride >= 0) continue;
    const lane = -u.ride - 1;
    const t = trainState(m, lane, w.tick);
    const here = t && t.stop >= 0 && (u.railOff === t.stop + 1 || !t.ahead.length);
    if (t && !here) {
      placeRider(w, u, lane, t);
      continue;
    }
    // off at this station (or, should the train be gone, the nearest one)
    let k = t ? t.stop : -1;
    if (k < 0) {
      let bd = Infinity;
      rail.stations.forEach((s, i) => {
        const d = dist(tileCenter(s.door % m.w), tileCenter(Math.floor(s.door / m.w)), u.x, u.y);
        if (d < bd) {
          bd = d;
          k = i;
        }
      });
    }
    const st = rail.stations[k];
    const dx = st.door % m.w;
    const dy = Math.floor(st.door / m.w);
    // spread along the platform
    const off = ((n++ % 5) - 2) * 1000;
    u.ride = 0;
    u.layer = st.roof;
    u.x = tileCenter(dx) + (rail.vert ? 0 : off);
    u.y = tileCenter(dy) + (rail.vert ? off : 0);
    stopHere(u);
    const g = u.railGoal - 1;
    u.railOff = 0;
    u.railGoal = 0;
    if (g >= 0) {
      chase(w, u, tileCenter(g % m.w), tileCenter(Math.floor(g / m.w)));
      u.chasing = 0;
    }
  }
}

/** Put n of a kind aboard the train on one track, to get off at platform k and
 *  walk on to (x, y) (or stay on the platform with no goal). */
function boardSquad(w: World, kind: number, n: number, group: number, lane: number, k: number, x: number, y: number, goal: boolean): Unit[] {
  const m = w.map;
  const t = trainState(m, lane, w.tick);
  if (!t) return [];
  const out: Unit[] = [];
  for (let i = 0; i < n; i++) {
    const u = addUnit(w, kind, x, y);
    u.group = group;
    u.ride = -(lane + 1);
    u.layer = 0;
    u.railOff = k + 1;
    u.railGoal = goal ? tileOf(y) * m.w + tileOf(x) + 1 : 0;
    placeRider(w, u, lane, t);
    out.push(u);
  }
  return out;
}

/** Backup by train: the platform nearest (x, y) that a train on the map has
 *  still to stop at, if within RAIL_RIDE.arriveNear; its riders get off there
 *  and head for (x, y). Empty when no train serves the place. */
function trainArrival(w: World, kind: number, n: number, group: number, x: number, y: number): Unit[] {
  const m = w.map;
  const r = m.rail;
  if (!r) return [];
  let best = -1;
  let lane = 0;
  let bd = RAIL_RIDE.arriveNear;
  for (const ln of [0, 1]) {
    const t = trainState(m, ln, w.tick);
    if (!t) continue;
    for (const k of t.ahead) {
      const d = r.stations[k].door;
      const dd = dist(tileCenter(d % m.w), tileCenter(Math.floor(d / m.w)), x, y);
      if (dd <= bd) {
        bd = dd;
        best = k;
        lane = ln;
      }
    }
  }
  return best < 0 ? [] : boardSquad(w, kind, n, group, lane, best, x, y, true);
}

// ---------------------------------------------------------------- cars

/** Walking to a car: climb in once close, else keep heading for it. */
function boardThink(w: World, u: Unit): void {
  const v = vehicleById(w, u.board);
  if (!v || v.riders.length >= VEHICLE.seats || v.burn || v.wreck || v.role || v.unload) {
    u.board = 0;
    return;
  }
  if (dist(u.x, u.y, v.x, v.y) <= VEHICLE.board) {
    if (v.mode === PARKED) unstamp(w, v);
    if (v.mode !== DRIVEN) {
      v.mode = DRIVEN;
      v.route = [];
      v.ri = 0;
      v.speed = 0;
      v.flee = 0;
    }
    v.riders.push(u.id);
    u.ride = v.id;
    u.board = 0;
    stopHere(u);
    u.target = 0;
    u.focus = 0;
    u.x = v.x;
    u.y = v.y;
    u.layer = 0;
    return;
  }
  if (!u.moving || (w.tick + u.id) % 20 === 0) walkToCar(w, u, v);
}

function walkToCar(w: World, u: Unit, v: Vehicle): void {
  const [tx, ty] = nearestWalkable(w.map, tileOf(v.x), tileOf(v.y));
  chase(w, u, tileCenter(tx), tileCenter(ty));
  u.chasing = 0;
}

function applyEnter(w: World, c: EnterCmd): void {
  const v = vehicleById(w, c.vehicle);
  if (!v) return;
  for (const id of c.ids) {
    const u = unitById(w, id);
    if (!u || u.kind !== AGENT || u.hp <= 0 || u.ride) continue;
    u.board = v.id;
    u.duty = 0;
    u.focus = 0;
    u.pickup = 0;
    u.legs = [];
    u.pace = 0;
    walkToCar(w, u, v);
  }
}

function applyExit(w: World, c: ExitCmd): void {
  const out = new Map<Vehicle, Unit[]>();
  for (const id of c.ids) {
    const u = unitById(w, id);
    if (!u || !u.ride) continue;
    if (u.ride < 0) {
      // off at this station if the train stands at one, else the next
      const st = trainState(w.map, -u.ride - 1, w.tick);
      const k = !st ? -1 : st.stop >= 0 ? st.stop : (st.ahead[0] ?? -1);
      u.railOff = k + 1;
      u.railGoal = 0;
      continue;
    }
    const v = vehicleById(w, u.ride);
    u.ride = 0;
    if (!v) continue;
    v.riders = v.riders.filter((r) => r !== u.id);
    if (!out.has(v)) out.set(v, []);
    out.get(v)!.push(u);
  }
  for (const [v, us] of out) {
    if (!v.riders.length) {
      // nobody left: it parks where it stands, as cover
      v.mode = PARKED;
      v.route = [];
      v.ri = 0;
      v.speed = 0;
      stamp(w, v);
    }
    us.forEach((u, i) => {
      [u.x, u.y] = exitSpot(w, v, i);
      u.goalX = u.x;
      u.goalY = u.y;
      u.fx = v.fx;
      u.fy = v.fy;
      stopHere(u);
    });
  }
}

/** Riders among the ids drive their cars to (x, y); returns those left on foot. */
function driveCars(w: World, ids: number[], x: number, y: number): number[] {
  const foot: number[] = [];
  const done = new Set<number>();
  for (const id of ids) {
    const u = unitById(w, id);
    if (!u || !u.ride) {
      foot.push(id);
      continue;
    }
    if (u.ride < 0) {
      rideTo(w, u, x, y);
      continue;
    }
    if (done.has(u.ride)) continue;
    done.add(u.ride);
    const v = vehicleById(w, u.ride);
    if (v) planDrive(w, v, x, y);
  }
  return foot;
}

function chase(w: World, u: Unit, x: number, y: number): void {
  u.goalFx = 0;
  u.goalFy = 0;
  u.repaths = 0;
  u.order = 0;
  if (routeUnit(w, u, x, y)) {
    u.speed = u.pace ? Math.min(u.maxSpeed, u.pace) : u.maxSpeed;
    u.chasing = 1;
  }
}

/** Put a squad on alert, heading for (x, y). `known`: they saw or were hit by
 *  the agents, so they know them by sight for a while; a noise alone sends them
 *  to look without knowing who they're after. */
function alertGroup(w: World, group: number, x: number, y: number, known = true, struck = false): void {
  // testing ground: a side told to hold back answers only when shot at
  if (!struck && w.posture[group < 1000 ? 0 : 1] === 0) return;
  // defenders set off by someone in their core are already braced for it
  const z = zoneOf(w, group);
  const react = z && zoneLevelAt(z, x, y) >= 3 ? ZONE.reactPct : 100;
  for (const v of w.units) {
    if ((v.kind !== HOSTILE && v.kind !== POLICE) || v.group !== group || v.hp <= 0) continue;
    if (!v.alert) {
      v.alert = 1;
      v.maxSpeed = AGENT_SPEED;
      v.speed = AGENT_SPEED;
      v.order = 0;
      // a beat to take in what's happening before opening fire
      if (!v.reloading) v.cooldown = Math.max(v.cooldown, idiv((REACTION.base + ((v.id * 7) % (REACTION.spread + 1))) * react, 100));
    }
    v.lastX = x;
    v.lastY = y;
    v.alertTick = w.tick;
  }
  if (known && group < 1000) {
    // a hostile squad that's been set off knows the agents by sight for a while
    const h = heatOf(w, group);
    h.meter = AWARE.max;
    h.seen = w.tick;
    h.x = x;
    h.y = y;
  }
}

/** A hostile squad's awareness record (made on first use). */
export function heatOf(w: World, group: number): Heat {
  let h = w.heat.find((t) => t.group === group);
  if (!h) {
    h = { group, meter: 0, seen: 0, x: 0, y: 0, fed: 0 };
    w.heat.push(h);
  }
  return h;
}

/** Watchful squads grow suspicious of Covert agents: those with a lookout posted, and the mission's guards. */
export function watchful(w: World, group: number): boolean {
  if (w.mission && w.mission.group === group) return true;
  for (const v of w.units) if (v.kind === HOSTILE && v.group === group && v.post && v.hp > 0) return true;
  return false;
}

/** Drain each squad's meter once it has stopped hunting and nobody sees the agents. */
function coolHeat(w: World): void {
  if (!w.heat.length) return;
  const hunting = new Set<number>();
  for (const v of w.units) if ((v.kind === HOSTILE || v.kind === POLICE) && v.hp > 0 && v.alert) hunting.add(v.group);
  for (const h of w.heat) {
    if (!h.meter) continue;
    if (hunting.has(h.group) && h.meter >= AWARE.know) continue;
    if (w.tick - h.seen > AWARE.hold) h.meter = Math.max(0, h.meter - AWARE.decay);
  }
}

export interface Awareness {
  /** 0 unseen, 1 suspicious, 2 known on sight (cooling off), 3 hunted. */
  level: number;
  /** The highest meter, 0..AWARE.max. */
  meter: number;
  /** The squad behind it (0 if none) and where it last saw the agents. */
  group: number;
  x: number;
  y: number;
  /** Level 2: ticks until Covert agents can pass that squad again. */
  left: number;
  /** The squad is police rather than a gang. */
  police: boolean;
}

/** The most alarmed gang's or police squad's awareness, for the HUD. */
export function awareness(w: World): Awareness {
  const out: Awareness = { level: 0, meter: 0, group: 0, x: 0, y: 0, left: 0, police: false };
  const hunting = new Set<number>();
  for (const v of w.units) if ((v.kind === HOSTILE || v.kind === POLICE) && v.hp > 0 && v.alert) hunting.add(v.group);
  const alive = new Map<number, boolean>();
  for (const v of w.units) if ((v.kind === HOSTILE || v.kind === POLICE) && v.hp > 0) alive.set(v.group, v.kind === POLICE);
  for (const h of w.heat) {
    const g = h.group;
    if (!h.meter || !alive.has(g)) continue;
    const level = h.meter >= AWARE.know ? (hunting.has(g) ? 3 : 2) : 1;
    if (level < out.level || (level === out.level && h.meter <= out.meter)) continue;
    out.level = level;
    out.meter = h.meter;
    out.group = g;
    out.x = h.x;
    out.y = h.y;
    out.left = level === 2 ? Math.max(0, AWARE.hold - (w.tick - h.seen)) + Math.ceil((h.meter - AWARE.know + 1) / AWARE.decay) : 0;
    out.police = !!alive.get(g);
  }
  return out;
}

/** Loud events put idle hostiles on alert and send them to look. */
function hostilesHear(w: World, inc: Incident, k: EventKind): void {
  if (k.fear <= 0) return;
  const reach = idiv(k.hear * 6, 10);
  for (const u of w.units) {
    if (u.kind !== HOSTILE || u.hp <= 0 || u.alert) continue;
    if (dist(u.x, u.y, inc.x, inc.y) <= reach) alertGroup(w, u.group, inc.x, inc.y, false);
  }
}

/**
 * What a hostile makes of the agents it can see (each agent's stance sets how
 * far off it is noticed). One it recognises sets the squad off: any agent once
 * the squad is hunting or knows them by sight, and otherwise anyone not in
 * Covert stance or who fired lately. A Covert agent passes for someone on the
 * street, except to a watchful squad, whose meter fills while it watches one.
 */
function hostileWatch(w: World, u: Unit): void {
  // a lookout on watch makes less of its height than one already alerted
  const bonus = viewBonus(floorOf(w, u));
  const base = UNIT_TYPES[1].spot + (u.post && !u.alert ? idiv(bonus * LOOKOUT.spotPct, 100) : bonus) * TILE;
  const h = heatOf(w, u.group);
  const keen = watchful(w, u.group);
  const nest = zoneOf(w, u.group);
  let sus: Unit | null = null;
  let gain = 0;
  let known: Unit | null = null;
  let kd = Infinity;
  for (const a of w.units) {
    if (a.kind !== AGENT || a.hp <= 0 || a.ride) continue;
    const d = dist(u.x, u.y, a.x, a.y);
    const lvl = nest ? zoneLevelAt(nest, a.x, a.y) : 0;
    let reach = idiv(base * STANCES[a.stance].noticed, 100);
    if (lvl >= 1) reach = idiv(reach * ZONE.reachPct, 100);
    if (d > reach || d >= kd) continue;
    // too close to a guarded zone's heart: attacked on sight, Covert or not
    const knows = lvl >= 3 || h.meter >= AWARE.know || a.stance !== COVERT || a.wanted > w.tick;
    if (!knows && !keen && lvl === 0) continue;
    // a wide forward view, except at very close range
    if (d > GANG.closeNotice && u.fx * (a.x - u.x) + u.fy * (a.y - u.y) < -idiv(d * ONE, 3)) continue;
    if (!clearLine(w, u, a)) continue;
    if (knows) {
      known = a;
      kd = d;
      continue;
    }
    let g = AWARE.gainFar + idiv((AWARE.gainNear - AWARE.gainFar) * (reach - d), Math.max(1, reach));
    if (lvl === 1) g = idiv(g * ZONE.gainOuterPct, 100);
    else if (lvl === 2) g = idiv(g * ZONE.gainWarnPct, 100);
    if (g > gain) {
      gain = g;
      sus = a;
    }
  }
  if (known) {
    alertGroup(w, u.group, known.x, known.y);
    return;
  }
  if (!sus) return;
  h.seen = w.tick;
  h.x = sus.x;
  h.y = sus.y;
  // one look per squad every few ticks, however many are watching
  if (w.tick - h.fed < 4 && h.fed) return;
  h.fed = w.tick;
  h.meter = Math.min(AWARE.max, h.meter + gain);
  if (h.meter >= AWARE.max) alertGroup(w, u.group, sus.x, sus.y);
}

/** A suspicious squad stops to look at what it saw, and its leader goes over. */
function suspiciousThink(w: World, u: Unit, h: Heat): void {
  const d = dist(u.x, u.y, h.x, h.y);
  if (isLeader(w, u) && !holdsPost(w, u) && d > AWARE.investigate && (w.tick + u.id) % 40 === 0) {
    const ids: number[] = [];
    for (const v of w.units) {
      if (v.kind !== u.kind || v.group !== u.group || v.hp <= 0 || v.post) continue;
      v.maxSpeed = PACE.patrol;
      ids.push(v.id);
    }
    applyMove(w, { t: 'move', ids, x: h.x, y: h.y, formation: 'wedge', spacing: 1600, together: true });
    return;
  }
  if (u.moving && d <= AWARE.investigate) stopHere(u);
  if (!u.moving && d > 0) {
    const [fx, fy] = normalize(h.x - u.x, h.y - u.y);
    if (fx || fy) {
      u.fx = fx;
      u.fy = fy;
    }
  }
  u.idle = Math.max(u.idle, 20);
}

/** A road tile 20-60 m away for the next leg of a patrol. */
function patrolTile(w: World, cx: number, cy: number): [number, number] | null {
  const m = w.map;
  for (let tries = 0; tries < 24; tries++) {
    const x = cx - 60 + nextInt(w.rng, 121);
    const y = cy - 60 + nextInt(w.rng, 121);
    if (x < 2 || y < 2 || x >= m.w - 2 || y >= m.h - 2) continue;
    if (!isRoad(x, y, m) || isBlocked(m, x, y)) continue;
    const d = dist(x, y, cx, cy);
    if (d >= 20 && d <= 60) return [x, y];
  }
  return randomWalkableTile(w, cx, cy, 24);
}

function isLeader(w: World, u: Unit): boolean {
  for (const v of w.units) if (v.kind === u.kind && v.group === u.group && v.hp > 0 && !v.post) return v.id === u.id;
  return false;
}

function hostileThink(w: World, u: Unit): void {
  if (u.ride) return; // on the way in a car
  if ((w.tick + u.id) % 4 === 0) {
    hostileWatch(w, u);
  }
  if (u.post) return lookoutThink(w, u);
  if (!u.alert) {
    const h = heatOf(w, u.group);
    if (h.meter >= AWARE.suspect) return suspiciousThink(w, u, h);
    // patrol: the squad's leader picks somewhere new when the squad is idle
    if (u.moving) return;
    if (u.idle > 0) {
      u.idle--;
      return;
    }
    if (!isLeader(w, u)) return;
    const home = zoneOf(w, u.group);
    if (home) {
      // drift back to the post if a chase pulled the squad away
      u.idle = 60 + nextInt(w.rng, 60);
      if (dist(u.x, u.y, home.x, home.y) > 6000) {
        const ids = w.units.filter((v) => v.kind === HOSTILE && v.group === u.group && v.hp > 0 && !v.post).map((v) => v.id);
        applyMove(w, { t: 'move', ids, x: home.x, y: home.y, formation: 'wedge', spacing: 1600, together: true });
      }
      return;
    }
    // keep walking the streets: a short look round, then off to another road
    u.idle = 10 + nextInt(w.rng, 30);
    const t = patrolTile(w, tileOf(u.x), tileOf(u.y));
    if (!t) return;
    const ids: number[] = [];
    for (const v of w.units) {
      if (v.kind !== HOSTILE || v.group !== u.group || v.hp <= 0 || v.post) continue;
      v.maxSpeed = PACE.patrol;
      ids.push(v.id);
    }
    applyMove(w, { t: 'move', ids, x: tileCenter(t[0]), y: tileCenter(t[1]), formation: 'wedge', spacing: 1600, together: true });
    return;
  }
  // alerted: hold and shoot while something is in range, else go to where it was last seen
  const t = u.target ? unitById(w, u.target) : undefined;
  if (t && canHit(w, u, t)) {
    u.lastX = t.x;
    u.lastY = t.y;
    u.alertTick = w.tick;
    if (u.chasing === 2) {
      if (!u.moving) u.chasing = 0;
      return;
    }
    if (u.moving) stopHere(u);
    u.chasing = 0;
    if (HOSTILES_SEEK_COVER) seekCover(w, u, t);
    return;
  }
  if (u.moving) return;
  const nest = zoneOf(w, u.group);
  if (w.tick - u.alertTick > (nest ? idiv(GANG.search * ZONE.huntPct, 100) : GANG.search)) {
    // nothing for 25 s: back to patrolling
    u.alert = 0;
    u.maxSpeed = PACE.patrol;
    u.idle = 60 + nextInt(w.rng, 100);
    return;
  }
  if (u.supp >= SUPPRESS.pin) return; // pinned down: hold rather than push on
  if ((w.tick + u.id) % 20 !== 0) return;
  if (nest && dist(u.lastX, u.lastY, nest.x, nest.y) > ZONE.radius + ZONE.leash) {
    // defenders don't follow far from home: wait at the edge of the zone
    if (dist(u.x, u.y, nest.x, nest.y) > ZONE.radius) chase(w, u, nest.x, nest.y);
    return;
  }
  if (dist(u.x, u.y, u.lastX, u.lastY) > 2500) chase(w, u, u.lastX, u.lastY);
}

// ---------------------------------------------------------------- police

/** Someone phoned it in: send a squad, or bring the one already nearby. */
function reportTrouble(w: World, x: number, y: number): void {
  if (w.posture[1] === 0) return;
  const P = POLICE_RESPONSE;
  for (const sq of w.squads) {
    if (sq.leaving || dist(sq.x, sq.y, x, y) > P.scene) continue;
    sq.until = Math.max(sq.until, w.tick + P.stay);
    for (const v of w.units) {
      if (v.kind === POLICE && v.group === sq.group && v.hp > 0 && !v.alert) {
        alertGroup(w, sq.group, x, y);
        break;
      }
    }
    return;
  }
  for (const d of w.dispatches) if (dist(d.x, d.y, x, y) <= P.scene) return;
  callSquad(w, x, y);
}

/** Phone for a squad to (x, y) if the wanted level's limit allows another. */
function callSquad(w: World, x: number, y: number): boolean {
  if (!w.opts.dispatch) return false;
  const lv = wantedLevel(w);
  const H = POLICE_HEAT;
  const squad = lv >= 2 ? H.squad[lv] : POLICE_RESPONSE.squad;
  const max = lv >= 2 ? H.max[lv] : POLICE_RESPONSE.max;
  let live = 0;
  for (const v of w.units) if (v.kind === POLICE && v.hp > 0) live++;
  if (live + squad * (w.dispatches.length + 1) > max) return false;
  w.dispatches.push({ due: w.tick + (lv >= 2 ? H.delay[lv] : POLICE_RESPONSE.delay), x, y });
  return true;
}

/** The squad's wanted level, 0-4 (always 0 with police off). */
export function wantedLevel(w: World): number {
  if (!w.opts.police) return 0;
  const at = POLICE_HEAT.at;
  let lv = 0;
  for (let i = 1; i < at.length; i++) if (w.wantedPts >= at[i]) lv = i;
  if (lv < 1 && w.units.some((u) => u.kind === AGENT && u.hp > 0 && u.wanted > w.tick)) lv = 1;
  return Math.min(4, lv);
}

/** Points for an agent's hit (and kill) on a person. */
function earnWanted(w: World, t: Unit): void {
  const H = POLICE_HEAT;
  let pts = 0;
  if (t.kind === CIVILIAN) pts = H.hitCivilian + (t.hp === 0 ? H.killCivilian : 0);
  else if (t.kind === POLICE) pts = H.hitOfficer + (t.hp === 0 ? H.killOfficer : 0);
  else if (t.kind === HOSTILE) pts = H.hitGang + (t.hp === 0 ? H.killGang : 0);
  w.wantedPts = Math.min(H.cap, w.wantedPts + pts);
}

/** Keep the wanted level: note who is wanted, drain points once quiet, send extra squads. */
function policeHeat(w: World): void {
  if (!w.opts.police) return;
  const H = POLICE_HEAT;
  let hot: Unit | null = null;
  for (const u of w.units) {
    if (u.kind !== AGENT || u.hp <= 0 || u.wanted <= w.tick) continue;
    if (u.wanted > w.wantedLast) w.wantedLast = u.wanted;
    hot ??= u;
  }
  if (w.wantedPts && w.tick - w.wantedLast > H.cool) w.wantedPts = Math.max(0, w.wantedPts - H.drain);
  const lv = wantedLevel(w);
  const every = H.reinforce[lv] ?? 0;
  if (!every || !hot) {
    w.reinforceAt = 0;
    return;
  }
  if (!w.reinforceAt) w.reinforceAt = w.tick + every;
  if (w.tick < w.reinforceAt) return;
  w.reinforceAt = w.tick + every;
  callSquad(w, hot.x, hot.y);
}

// ---------------------------------------------------------------- gang word

/** Centre of a hostile squad's living members, or null if none are left. */
function groupCentre(w: World, group: number): [number, number] | null {
  let x = 0;
  let y = 0;
  let n = 0;
  for (const v of w.units) {
    if (v.kind !== HOSTILE || v.group !== group || v.hp <= 0) continue;
    x += v.x;
    y += v.y;
    n++;
  }
  return n ? [idiv(x, n), idiv(y, n)] : null;
}

/** Gangs that know the agents pass word to squads nearby; word arrives after a delay. */
function gangWord(w: World): void {
  const G = GANG_WORD;
  if (w.warns.length) {
    let n = 0;
    for (let i = 0; i < w.warns.length; i++) {
      const q = w.warns[i];
      if (q.due > w.tick) continue;
      w.warns.splice(i--, 1);
      if (!groupCentre(w, q.group)) continue;
      const h = heatOf(w, q.group);
      if (h.meter < G.meter) h.meter = G.meter;
      h.seen = w.tick;
      h.x = q.x;
      h.y = q.y;
      if (q.hunt) alertGroup(w, q.group, q.x, q.y);
      n++;
    }
    if (n) {
      w.wordAt = w.tick;
      w.wordN = n;
    }
  }
  if (!G.reach || w.tick % 10 !== 0) return;
  const groups = new Set<number>();
  const hunting = new Set<number>();
  for (const v of w.units) {
    if (v.kind !== HOSTILE || v.hp <= 0 || !v.group || v.group >= 1000) continue;
    groups.add(v.group);
    if (v.alert) hunting.add(v.group);
  }
  for (const h of w.heat) {
    if (!groups.has(h.group) || h.meter < AWARE.know || w.tick - h.seen > AWARE.hold) continue;
    if (w.tick - (h.told ?? -100000) < G.every) continue;
    h.told = w.tick;
    const hunt = hunting.has(h.group);
    for (const g of groups) {
      if (g === h.group || w.warns.some((q) => q.group === g)) continue;
      const other = w.heat.find((t) => t.group === g);
      const knows = other && other.meter >= G.meter && w.tick - other.seen <= AWARE.hold;
      if (knows && (!hunt || hunting.has(g))) continue;
      const c = groupCentre(w, g)!;
      const d = dist(c[0], c[1], h.x, h.y);
      if (d > G.reach) continue;
      w.warns.push({ group: g, x: h.x, y: h.y, due: w.tick + G.delay, hunt: hunt && d <= G.help ? 1 : 0 });
    }
  }
}

/** Where the car stops: a road tile some way off, out of the squad's sight if it can be. */
function arrivalTile(w: World, x: number, y: number): [number, number] | null {
  const m = w.map;
  const lo = idiv(POLICE_RESPONSE.arriveMin, TILE);
  const hi = idiv(POLICE_RESPONSE.arriveMax, TILE);
  const cx = tileOf(x);
  const cy = tileOf(y);
  let fallback: [number, number] | null = null;
  for (let tries = 0; tries < 48; tries++) {
    const tx = cx - hi + nextInt(w.rng, hi * 2 + 1);
    const ty = cy - hi + nextInt(w.rng, hi * 2 + 1);
    if (tx < 2 || ty < 2 || tx >= m.w - 2 || ty >= m.h - 2) continue;
    if (!isRoad(tx, ty, m) || isBlocked(m, tx, ty)) continue;
    const d = dist(tx, ty, cx, cy);
    if (d < lo || d > hi) continue;
    if (!w.vision.vis[ty * m.w + tx]) return [tx, ty];
    fallback ??= [tx, ty];
  }
  return fallback ?? randomWalkableTile(w, cx, cy, hi);
}

function squadIds(w: World, group: number): number[] {
  const ids: number[] = [];
  for (const v of w.units) if (v.kind === POLICE && v.group === group && v.hp > 0) ids.push(v.id);
  return ids;
}

function sendSquad(w: World, group: number, x: number, y: number, speed: number): void {
  const ids = squadIds(w, group);
  for (const id of ids) unitById(w, id)!.maxSpeed = speed;
  if (ids.length) applyMove(w, { t: 'move', ids, x, y, formation: 'wedge', spacing: 1600, together: true });
}

function dispatchPolice(w: World): void {
  if (!w.dispatches.length) return;
  const P = POLICE_RESPONSE;
  for (let i = 0; i < w.dispatches.length; i++) {
    const d = w.dispatches[i];
    if (d.due > w.tick) continue;
    w.dispatches.splice(i--, 1);
    const t = arrivalTile(w, d.x, d.y);
    if (!t) continue;
    const group = w.nextGroup++;
    const cx = tileCenter(t[0]);
    const cy = tileCenter(t[1]);
    const lv = wantedLevel(w);
    const H = POLICE_HEAT;
    const size = lv >= 2 ? H.squad[lv] : P.squad;
    // by train when one stops near the scene, else by car
    const byTrain = w.opts.arrivals ? trainArrival(w, POLICE, size, group, d.x, d.y) : [];
    const car = w.opts.arrivals && !byTrain.length ? arrivalCar(w, cx, cy, VEHICLE.arriveFrom, 1, PAINT_POLICE) : null;
    const crew = byTrain.length ? byTrain : car ? crewCar(w, car, POLICE, size, group) : [];
    for (let k = 0; k < size; k++) {
      const u = crew.length ? crew[k] : addUnit(w, POLICE, cx + ((k & 1) * 2 - 1) * 700 + (k >> 2) * 900, cy + (((k >> 1) & 1) * 2 - 1) * 700);
      u.group = group;
      if (lv >= 2) {
        // a hotter call brings heavier guns and body armour
        const kit = H.kit[lv];
        u.weapon = kit[k % kit.length];
        u.inv = [u.weapon];
        u.hp = u.maxHp = u.maxHp + H.armour[lv];
      }
    }
    w.squads.push({ group, x: d.x, y: d.y, until: w.tick + P.stay + 600 + (car ? 400 : byTrain.length ? 800 : 0), exitX: cx, exitY: cy, leaving: 0 });
    if (crew.length) continue; // the car or train brings them; they get out and go to the scene
    const siren = EVENT_KINDS.findIndex((k) => !k.police && k.id === 'siren');
    if (siren >= 0) addEvent(w, siren, cx, cy);
    sendSquad(w, group, d.x, d.y, AGENT_SPEED);
  }
}

/** The nearest wanted unit this officer can see, or agent the squad knows by sight. */
function spotWanted(w: World, u: Unit): Unit | null {
  if (w.posture[1] === 0) return null;
  const base = typeOf(POLICE).spot;
  let best: Unit | null = null;
  let bd = Infinity;
  for (const a of w.units) {
    if (a.hp <= 0 || a.kind === POLICE || a.kind === CIVILIAN || !(policeFoe(w, a) || policeKnows(w, u.group, a))) continue;
    const d = dist(u.x, u.y, a.x, a.y);
    const reach = a.kind === AGENT ? idiv(base * STANCES[a.stance].noticed, 100) : base;
    if (d >= bd || d > reach || !clearLine(w, u, a)) continue;
    best = a;
    bd = d;
  }
  return best;
}

/** A walkable tile a few metres from a scene, for officers looking round. */
function sceneTile(w: World, x: number, y: number): [number, number] | null {
  const m = w.map;
  const cx = tileOf(x);
  const cy = tileOf(y);
  for (let tries = 0; tries < 16; tries++) {
    const tx = cx - 18 + nextInt(w.rng, 37);
    const ty = cy - 18 + nextInt(w.rng, 37);
    if (tx < 2 || ty < 2 || tx >= m.w - 2 || ty >= m.h - 2 || isBlocked(m, tx, ty)) continue;
    const d = dist(tx, ty, cx, cy);
    if (d >= 5 && d <= 18) return [tx, ty];
  }
  return null;
}

/** An officer near the scene moves bystanders back behind the cordon. */
function clearScene(w: World, u: Unit, sq: PoliceSquad): void {
  const P = POLICE_RESPONSE;
  if (dist(u.x, u.y, sq.x, sq.y) > P.cordon + P.clearReach) return;
  const maxX = w.map.w * TILE;
  const maxY = w.map.h * TILE;
  for (const c of w.units) {
    if (c.kind !== CIVILIAN || c.job || c.mood === FLEEING || c.react) continue;
    const d = dist(c.x, c.y, sq.x, sq.y);
    if (d >= P.cordon || dist(c.x, c.y, u.x, u.y) > P.clearReach) continue;
    // already walking out past the line
    if (c.moving && dist(c.goalX, c.goalY, sq.x, sq.y) >= P.cordon) continue;
    const roll = mix(Math.imul(sq.group, 97) + c.id) % 100;
    let [dx, dy] = normalize(c.x - sq.x, c.y - sq.y);
    if (d === 0) [dx, dy] = roll & 1 ? [ONE, 0] : [0, ONE];
    const reach = P.cordon + 3000 + (roll % 6) * 1000;
    c.mood = CAUTIOUS;
    c.react = 1;
    c.gawk = 0;
    c.rx = clampToMap(w, sq.x + idiv(dx * reach, ONE), maxX);
    c.ry = clampToMap(w, sq.y + idiv(dy * reach, ONE), maxY);
    c.goalFx = -dx;
    c.goalFy = -dy;
  }
}

/** The squad drives off: living officers leave the map; the fallen stay. */
function despawnSquad(w: World, sq: PoliceSquad): void {
  w.units = w.units.filter((v) => !(v.kind === POLICE && v.group === sq.group && v.hp > 0));
  // their car drives off with them, unless it's been shot up
  const car = w.vehicles.find((v) => v.role === 1 && v.group === sq.group && !v.burn && !v.wreck && !v.riders.length);
  if (car) {
    if (car.mode === PARKED) unstamp(w, car);
    w.vehicles = w.vehicles.filter((v) => v !== car);
  }
  w.squads = w.squads.filter((q) => q !== sq);
}

/**
 * What an officer makes of what it can see: anyone wanted (or an agent the
 * squad knows by sight) sets the squad off, and an agent seen while wanted is
 * known by sight from then on. Aggressive agents (and Ready ones, by
 * POLICE_AWARE.readyPct) fill the squad's meter while watched.
 */
function policeWatch(w: World, u: Unit): void {
  if (w.posture[1] === 0) return;
  const h = heatOf(w, u.group);
  const a = spotWanted(w, u);
  if (a) {
    if (a.kind === AGENT) {
      h.meter = AWARE.max;
      h.seen = w.tick;
      h.x = a.x;
      h.y = a.y;
    }
    alertGroup(w, u.group, a.x, a.y);
    return;
  }
  const base = typeOf(POLICE).spot;
  let sus: Unit | null = null;
  let gain = 0;
  for (const b of w.units) {
    if (b.kind !== AGENT || b.hp <= 0 || b.ride || b.stance === COVERT) continue;
    const d = dist(u.x, u.y, b.x, b.y);
    const reach = idiv(base * STANCES[b.stance].noticed, 100);
    if (d > reach) continue;
    if (d > GANG.closeNotice && u.fx * (b.x - u.x) + u.fy * (b.y - u.y) < -idiv(d * ONE, 3)) continue;
    if (!clearLine(w, u, b)) continue;
    let g = POLICE_AWARE.gainFar + idiv((POLICE_AWARE.gainNear - POLICE_AWARE.gainFar) * (reach - d), Math.max(1, reach));
    if (!STANCES[b.stance].chase) g = idiv(g * POLICE_AWARE.readyPct, 100);
    if (g <= 0) continue;
    if (g > gain) {
      gain = g;
      sus = b;
    }
  }
  if (!sus) return;
  h.seen = w.tick;
  h.x = sus.x;
  h.y = sus.y;
  if (w.tick - h.fed < 4 && h.fed) return;
  h.fed = w.tick;
  h.meter = Math.min(AWARE.max, h.meter + gain);
  if (h.meter >= AWARE.max) alertGroup(w, u.group, sus.x, sus.y);
}

function policeThink(w: World, u: Unit): void {
  if (u.ride) return; // on the way in a car
  if ((w.tick + u.id) % 4 === 0) policeWatch(w, u);
  const sq = w.squads.find((q) => q.group === u.group);
  if (u.alert) {
    const t = u.target ? unitById(w, u.target) : undefined;
    if (t && canHit(w, u, t)) {
      u.lastX = t.x;
      u.lastY = t.y;
      u.alertTick = w.tick;
      if (u.chasing === 2) {
        if (!u.moving) u.chasing = 0;
        return;
      }
      if (u.moving) stopHere(u);
      u.chasing = 0;
      seekCover(w, u, t);
      return;
    }
    if (u.moving) return;
    if (w.tick - u.alertTick > POLICE_RESPONSE.search) {
      u.alert = 0;
      u.maxSpeed = PACE.patrol;
      u.idle = 20;
      if (sq && !sq.leaving) sq.until = Math.max(sq.until, w.tick + (POLICE_RESPONSE.stay >> 1));
      return;
    }
    if (u.supp >= SUPPRESS.pin) return; // pinned down: hold rather than push on
    if (dist(u.x, u.y, u.lastX, u.lastY) > 2500 && (w.tick + u.id) % 20 === 0) chase(w, u, u.lastX, u.lastY);
    return;
  }
  // suspicious: stop and look, the leader going over
  const heat = w.heat.find((t) => t.group === u.group);
  if (heat && heat.meter >= AWARE.suspect && !sq?.leaving && w.posture[1] !== 0) return suspiciousThink(w, u, heat);
  if (sq && !sq.leaving && (w.tick + u.id) % 10 === 0) clearScene(w, u, sq);
  if (!sq || u.moving || !isLeader(w, u)) return;
  for (const v of w.units) if (v.kind === POLICE && v.group === u.group && v.hp > 0 && v.alert) return;
  if (sq.leaving) {
    if (dist(u.x, u.y, sq.exitX, sq.exitY) < 4000 || w.tick > sq.until + 1200) despawnSquad(w, sq);
    else if ((w.tick + u.id) % 20 === 0) sendSquad(w, sq.group, sq.exitX, sq.exitY, PACE.patrol);
    return;
  }
  if (w.tick >= sq.until) {
    sq.leaving = 1;
    sendSquad(w, sq.group, sq.exitX, sq.exitY, PACE.patrol);
    return;
  }
  if (u.idle > 0) {
    u.idle--;
    return;
  }
  // look round the scene
  u.idle = 30 + nextInt(w.rng, 50);
  const t = sceneTile(w, sq.x, sq.y);
  if (t) sendSquad(w, sq.group, tileCenter(t[0]), tileCenter(t[1]), PACE.patrol);
}

/** Can u land a shot on the spot (x, y) from where it stands, with some gun it carries? */
function spotClear(w: World, u: Unit, x: number, y: number): boolean {
  if (dist(u.x, u.y, x, y) > reach(u)) return false;
  if (u.layer) return tileLine(w.map, tileOf(u.x), tileOf(u.y), tileOf(x), tileOf(y), floorOf(w, u) + HEIGHT.eye, HEIGHT.eye);
  return fireLine(w.map, tileOf(u.x), tileOf(u.y), tileOf(x), tileOf(y));
}

/** Is t inside u's fire or guard zone? */
function inZone(u: Unit, t: Unit): boolean {
  return dist(t.x, t.y, u.dutyX, u.dutyY) <= u.dutyR;
}

/** A shot this unit could take at t, whoever t is. */
function canShoot(w: World, u: Unit, t: Unit): boolean {
  if (t.hp <= 0 || u.weapon < 0) return false;
  if (dist(u.x, u.y, t.x, t.y) > rangeAt(w, u, t, reach(u))) return false;
  return fireClear(w, u, t);
}

/** Location orders. Returns true when the order has decided what u does this tick. */
function dutyThink(w: World, u: Unit): boolean {
  if (u.duty === DUTY_FIRE) {
    // stay put while the spot (or something in the zone) can be shot at; else close in
    const t = u.target ? unitById(w, u.target) : undefined;
    const ok = (t && canShoot(w, u, t)) || spotClear(w, u, u.dutyX, u.dutyY);
    if (ok) {
      if (u.moving && u.chasing) stopHere(u);
      u.chasing = 0;
    } else if (!u.moving && (w.tick + u.id) % 20 === 0) chase(w, u, u.dutyX, u.dutyY);
    return true;
  }
  if (u.duty === DUTY_GUARD) {
    const t = u.target ? unitById(w, u.target) : undefined;
    if (t && t.hp > 0 && canShoot(w, u, t)) {
      if (u.moving && u.chasing) stopHere(u);
      u.chasing = 0;
      return true;
    }
    const away = dist(u.x, u.y, u.dutyX, u.dutyY);
    if ((w.tick + u.id) % 10 !== 0) return true;
    if (away <= u.dutyR + DUTY.leash) {
      // go after the nearest enemy in the guarded area that you can see
      let best: Unit | null = null;
      let bd = Infinity;
      for (const h of w.units) {
        if (h.hp <= 0 || !isEnemy(w, u, h) || !inZone(u, h)) continue;
        const d = dist(u.x, u.y, h.x, h.y);
        if (d < bd && clearLine(w, u, h)) {
          best = h;
          bd = d;
        }
      }
      if (best) {
        chase(w, u, best.x, best.y);
        return true;
      }
    }
    // nothing to fight: back to the post
    if (away > 1500 && (!u.moving || u.chasing)) {
      chase(w, u, u.dutyX, u.dutyY);
      u.chasing = 0;
    }
    return true;
  }
  if (u.duty === DUTY_PATROL) {
    if (u.target) {
      // a fight: stop and have it out, then walk on
      if (u.moving) stopHere(u);
      u.dutyT = w.tick;
      return true;
    }
    if (u.moving || w.tick - u.dutyT < DUTY.resume || (w.tick + u.id) % 5 !== 0) return true;
    const [cx, cy] = ringPoint(w, u.dutyX, u.dutyY, u.dutyLeg, u.dutyR);
    // at (or stuck short of) the current point: on to the next one
    if (dist(u.x, u.y, cx, cy) < 2500 || u.dutyT === -1) u.dutyLeg = (u.dutyLeg + 1) & 7;
    const [px, py] = ringPoint(w, u.dutyX, u.dutyY, u.dutyLeg, u.dutyR);
    chase(w, u, px, py);
    u.chasing = 0;
    // a point it can't reach counts as passed next time round
    u.dutyT = u.moving ? -1000 : -1;
    return true;
  }
  return false;
}

function agentThink(w: World, u: Unit): void {
  if (u.ride || u.hold) return;
  if (u.board) return boardThink(w, u);
  if (u.rail) return railThink(w, u);
  if (u.duty && dutyThink(w, u)) return;
  if (u.focus) {
    // attack order: close in until there is a clear shot
    const f = unitById(w, u.focus);
    if (!f || f.hp <= 0) {
      u.focus = 0;
      if (u.chasing) stopHere(u);
      u.chasing = 0;
    } else if (canHit(w, u, f)) {
      if (u.chasing === 2) {
        if (!u.moving) u.chasing = 0;
      } else {
        if (u.chasing && u.moving) stopHere(u);
        u.chasing = 0;
        if (!u.moving && STANCES[u.stance].seekCover) seekCover(w, u, f);
      }
    } else if ((!u.moving || u.chasing) && (w.tick + u.id) % 20 === 0) chase(w, u, f.x, f.y);
    return;
  }
  if (u.chasing === 2) {
    if (!u.moving) u.chasing = 0;
    return;
  }
  if (u.chasing) {
    const t = u.target ? unitById(w, u.target) : undefined;
    if (t && canHit(w, u, t)) stopHere(u);
    if (!u.moving) u.chasing = 0;
    return;
  }
  if (!u.moving && u.target && STANCES[u.stance].seekCover) {
    const t = unitById(w, u.target);
    if (t && t.hp > 0 && seekCover(w, u, t)) return;
  }
  if (u.moving || (w.tick + u.id) % 10 !== 0) return;
  const cur = u.target ? unitById(w, u.target) : undefined;
  if (cur && cur.hp > 0 && canHit(w, u, cur)) return;
  if (assistThink(w, u)) return;
  if (!STANCES[u.stance].chase) return;
  // aggressive and idle: close in on the nearest hostile the squad can see
  let best: Unit | null = null;
  let bd = Infinity;
  for (const h of w.units) {
    if (h.kind !== HOSTILE || h.hp <= 0) continue;
    const d = dist(u.x, u.y, h.x, h.y);
    if (d < bd && squadSees(w, u, h)) {
      best = h;
      bd = d;
    }
  }
  if (best) chase(w, u, best.x, best.y);
}

/** How far agent a can pick out an enemy. */
function agentSight(a: Unit): number {
  return UNIT_TYPES[0].spot + STAT_EFFECT.sight * statDelta(a, 'sight') * TILE;
}

/** u sees h, or a squadmate within the squad link does (and tells the others). */
function squadSees(w: World, u: Unit, h: Unit): boolean {
  const d = dist(u.x, u.y, h.x, h.y);
  if (d <= agentSight(u) && clearLine(w, u, h)) return true;
  const r = SQUAD_LINK.radius;
  if (r <= 0) return false;
  for (const a of w.units) {
    if (a.kind !== AGENT || a === u || a.hp <= 0 || a.ride || dist(a.x, a.y, u.x, u.y) > r) continue;
    if (dist(a.x, a.y, h.x, h.y) <= agentSight(a) && clearLine(w, a, h)) return true;
  }
  return false;
}

/**
 * Squad link: an idle agent with no shot of its own moves up on the enemy that
 * a squadmate nearby is shooting at or being shot by, until it has a shot too.
 * Ready and Aggressive do it at once; Covert only once the squad is under fire.
 * Location orders and train trips keep an agent where it was told to be.
 */
function assistThink(w: World, u: Unit): boolean {
  const r = SQUAD_LINK.radius;
  if (r <= 0 || u.duty || u.weapon < 0) return false;
  if (!STANCES[u.stance].fireAtWill && (w.squadHurtTick < 0 || w.tick - w.squadHurtTick > 200)) return false;
  let best: Unit | null = null;
  let bd = Infinity;
  const consider = (e: Unit | undefined): void => {
    if (!e || e.hp <= 0 || e.ride || !isEnemy(w, u, e)) return;
    const d = dist(u.x, u.y, e.x, e.y);
    if (d < bd) {
      best = e;
      bd = d;
    }
  };
  for (const a of w.units) {
    if (a.kind !== AGENT || a === u || a.hp <= 0 || dist(a.x, a.y, u.x, u.y) > r) continue;
    const busy = w.tick - a.busyTick <= SQUAD_LINK.recent;
    const hit = w.tick - a.hurtTick <= SQUAD_LINK.recent;
    if (!busy && !hit) continue;
    if (busy && a.target) consider(unitById(w, a.target));
    if (hit) for (const e of w.units) if (e.target === a.id && e.kind !== AGENT) consider(e);
  }
  if (!best) return false;
  const e: Unit = best;
  chase(w, u, e.x, e.y);
  return u.chasing === 1;
}

/** Enemy gunfire within hearing turns idle agents towards it; Aggressive ones go to look. */
function hearShot(w: World, s: Unit): void {
  if (s.kind === AGENT || SQUAD_LINK.hear <= 0) return;
  for (const a of w.units) {
    if (a.kind !== AGENT || a.hp <= 0 || a.ride || a.moving || a.focus || dist(a.x, a.y, s.x, s.y) > SQUAD_LINK.hear) continue;
    const cur = a.target ? unitById(w, a.target) : undefined;
    if (cur && cur.hp > 0) continue;
    [a.fx, a.fy] = normalize(s.x - a.x, s.y - a.y);
    if (STANCES[a.stance].chase && !a.duty && !a.hold && !a.board && !a.rail && isEnemy(w, a, s)) chase(w, a, s.x, s.y);
  }
}

function pickTarget(w: World, u: Unit): Unit | null {
  if ((u.kind === HOSTILE || u.kind === POLICE) && !u.alert) return null;
  if (u.kind === AGENT && u.duty === DUTY_FIRE) return zoneTarget(w, u);
  let zoneOnly = false;
  if (u.kind === AGENT && !u.focus && !STANCES[u.stance].fireAtWill) {
    // covert: hold fire unless the squad has been shot at in the last 10 s,
    // except at enemies inside an area you were told to guard
    if (w.squadHurtTick < 0 || w.tick - w.squadHurtTick > 200) {
      if (u.duty !== DUTY_GUARD) return null;
      zoneOnly = true;
    }
  }
  if (u.focus) {
    const f = unitById(w, u.focus);
    if (f && canHit(w, u, f)) return f;
  }
  // keep shooting the same target between re-evaluations so fire doesn't flicker
  if (u.target && (w.tick + u.id) % 20 !== 0) {
    const t = unitById(w, u.target);
    if (t && canHit(w, u, t)) return t;
  }
  const tactics = typeOf(u.kind).tactics;
  let best: Unit | null = null;
  let bs = -Infinity;
  const range = reach(u);
  for (const t of w.units) {
    if (t.hp <= 0 || !isEnemy(w, u, t) || (zoneOnly && !inZone(u, t))) continue;
    const d = dist(u.x, u.y, t.x, t.y);
    if (d > rangeAt(w, u, t, range) || !fireClear(w, u, t)) continue;
    const s = tactics * threat(t, u) - idiv((100 - tactics) * d, 10);
    if (s > bs) {
      best = t;
      bs = s;
    }
  }
  return best;
}

/** Fire here: the nearest hostile or officer in the zone, alerted or not; failing
 *  that, whoever is shooting at u if its stance fires at will; else none (and
 *  combat fires at the spot itself). */
function zoneTarget(w: World, u: Unit): Unit | null {
  let best: Unit | null = null;
  let bd = Infinity;
  for (const t of w.units) {
    if (t.hp <= 0 || (t.kind !== HOSTILE && t.kind !== POLICE) || !inZone(u, t)) continue;
    const d = dist(u.x, u.y, t.x, t.y);
    if (d < bd && canShoot(w, u, t)) {
      best = t;
      bd = d;
    }
  }
  if (best || !STANCES[u.stance].fireAtWill) return best;
  for (const t of w.units) {
    if (t.target !== u.id || t.hp <= 0 || !isEnemy(w, u, t)) continue;
    const d = dist(u.x, u.y, t.x, t.y);
    if (d < bd && canShoot(w, u, t)) {
      best = t;
      bd = d;
    }
  }
  return best;
}

/** How dangerous t is to u: firepower per second, more if it is shooting at u
 *  or nearly dead (one more hit removes its gun from the fight). */
function threat(t: Unit, u: Unit): number {
  if (t.weapon < 0) return 0;
  const wk = WEAPONS[t.weapon];
  let v = idiv(wk.damage * 2000, wk.cooldown); // ~1500-2300
  if (t.target === u.id) v += idiv(v, 2);
  if (t.hp * 3 < t.maxHp) v += idiv(v, 3);
  return v;
}

/** Ticks until the next shot, with FIGHT_PACE.rate applied. */
function gunCooldown(wk: { cooldown: number }): number {
  return Math.max(1, idiv(wk.cooldown * 100, Math.max(1, FIGHT_PACE.rate)));
}

/** Suppression a shot adds: slower fire adds more per shot, so a burst still
 *  pins a target as hard per second whatever FIGHT_PACE.rate is. */
function shotSuppress(wk: { suppress: number }): number {
  return idiv(wk.suppress * 100, Math.max(1, FIGHT_PACE.rate));
}

/** Enemy toughness and damage percent at this world's mission number (ENEMY_RAMP). */
export function enemyRamp(w: World): { toughness: number; damage: number } {
  const lv = w.opts.level ?? 0;
  if (lv <= 0) return { toughness: 100, damage: 100 };
  const up = (lv - 1) * ENEMY_RAMP.step;
  return {
    toughness: Math.max(10, Math.min(ENEMY_RAMP.max, ENEMY_RAMP.toughness + up)),
    damage: Math.max(10, Math.min(ENEMY_RAMP.max, ENEMY_RAMP.damage + up)),
  };
}

/** Hit points a weapon hit takes, with FIGHT_PACE applied (toughness only for
 *  fighters) and the mission's enemy ramp (enemies' toughness, their hits on agents). */
function hitDamage(w: World, wk: { damage: number }, t: Unit, src: Unit): number {
  let d = wk.damage * FIGHT_PACE.damage;
  const ramp = enemyRamp(w);
  if (t.kind === AGENT) {
    d = idiv(d, Math.max(1, idiv(FIGHT_PACE.toughness * FIGHT_PACE.agents, 100)));
    if (src.kind === HOSTILE || src.kind === POLICE) d = idiv(d * ramp.damage, 100);
  } else if (t.kind === HOSTILE || t.kind === POLICE) {
    d = idiv(d, Math.max(1, FIGHT_PACE.toughness));
    if (src.kind === AGENT) d = idiv(d * 100, Math.max(1, ramp.toughness));
  } else d = idiv(d, 100);
  return Math.max(1, d);
}

/**
 * Burst guard: gunfire landing faster than a fighter can take it (several guns
 * on one target, a lucky run of hits) loses most of its bite past FIGHT_PACE.burst
 * percent of their health in one short span, as if they dived for cover. Focus fire
 * still wins, but a full-health fighter goes down in a couple of seconds only
 * in rare cases.
 */
function burstGuard(w: World, t: Unit, dmg: number): number {
  if (t.kind !== AGENT && t.kind !== HOSTILE && t.kind !== POLICE) return dmg;
  if (w.tick - t.burstT >= FIGHT_PACE.span) {
    t.burstT = w.tick;
    t.burst = 0;
  }
  const cap = idiv(t.maxHp * (t.kind === AGENT ? FIGHT_PACE.burst : FIGHT_PACE.burstOthers), 100);
  const free = Math.max(0, Math.min(dmg, cap - t.burst));
  const over = dmg - free;
  t.burst += dmg;
  return Math.max(1, free + idiv(over * FIGHT_PACE.burstCut, 100));
}

function hurt(w: World, t: Unit, src: Unit, dmg: number): void {
  // aboard a train: the carriage stops most of it (and takes no harm)
  if (t.ride < 0) dmg = Math.max(1, idiv(dmg * RAIL_RIDE.passThrough, 100));
  if (t.ride > 0) {
    // the car takes most of it
    const v = vehicleById(w, t.ride);
    if (v && !v.wreck) {
      const pass = idiv(dmg * VEHICLE.passThrough, 100);
      carDamage(w, v, dmg - pass, src);
      dmg = pass;
    }
  }
  t.hp = Math.max(0, t.hp - dmg);
  t.hurtTick = w.tick;
  if (t.kind === AGENT) w.squadHurtTick = w.tick;
  if (t.kind === HOSTILE || t.kind === POLICE) alertGroup(w, t.group, src.x, src.y, src.kind === AGENT, true);
  if (src.kind === AGENT && w.opts.police) earnWanted(w, t);
  if (t.hp === 0) {
    stopHere(t);
    t.target = 0;
    t.focus = 0;
    t.chasing = 0;
    t.pickup = 0;
    dropWeapons(w, t);
  }
}

function fire(w: World, u: Unit, t: Unit): void {
  const wk = WEAPONS[u.weapon];
  let chance = hitChance(w, u, t);
  if (u.ride > 0) {
    const car = vehicleById(w, u.ride);
    if (car && car.speed > 0) chance = idiv(chance * VEHICLE.driveBy, 100);
  } else if (u.ride < 0) {
    const t = trainState(w.map, -u.ride - 1, w.tick);
    if (t && t.stop < 0) chance = idiv(chance * RAIL_RIDE.rideBy, 100);
  }
  const hit = nextInt(w.rng, 100) < chance;
  u.cooldown = gunCooldown(wk);
  u.ammo[u.weapon]--;
  u.busyTick = w.tick;
  if (u.kind !== POLICE) u.wanted = w.tick + POLICE_RESPONSE.wanted;
  if (!u.moving || u.hold) [u.fx, u.fy] = normalize(t.x - u.x, t.y - u.y);
  let x1 = t.x;
  let y1 = t.y;
  if (!hit) {
    x1 += nextInt(w.rng, 2401) - 1200;
    y1 += nextInt(w.rng, 2401) - 1200;
  }
  w.shots.push({ tick: w.tick, from: u.id, to: t.id, x0: u.x, y0: u.y, x1, y1, hit: hit ? 1 : 0, weapon: u.weapon });
  t.supp = Math.min(SUPPRESS.max, t.supp + shotSuppress(wk));
  if (hit) hurt(w, t, u, burstGuard(w, t, hitDamage(w, wk, t, u)));
  else {
    if (t.kind === HOSTILE) alertGroup(w, t.group, u.x, u.y, u.kind === AGENT, true);
    // a stray round that lands on a car dents it
    for (const v of w.vehicles) {
      if (v.wreck || v.id === u.ride || !onCar(v, x1, y1, 200)) continue;
      carDamage(w, v, wk.damage, u);
      break;
    }
  }
  gunNoise(w, u);
  hearShot(w, u);
}

/** Fire here with nothing to aim at: put a round into the spot. Rattles and
 *  alerts anyone near where it lands. False if no carried gun can reach it. */
function fireAtSpot(w: World, u: Unit): boolean {
  if (!spotClear(w, u, u.dutyX, u.dutyY)) return false;
  const d = dist(u.x, u.y, u.dutyX, u.dutyY);
  if (WEAPONS[u.weapon].range < d) {
    // draw a gun that reaches, the fullest first
    let k = -1;
    for (const g of u.inv) if (WEAPONS[g].range >= d && (k < 0 || u.ammo[g] > u.ammo[k])) k = g;
    if (k < 0) return false;
    u.weapon = k;
    u.cooldown = SWITCH_TICKS;
    return true;
  }
  if (u.ammo[u.weapon] <= 0) {
    startReload(u, u.weapon);
    return true;
  }
  const wk = WEAPONS[u.weapon];
  u.cooldown = gunCooldown(wk);
  u.ammo[u.weapon]--;
  u.busyTick = w.tick;
  u.wanted = w.tick + POLICE_RESPONSE.wanted;
  if (!u.moving) [u.fx, u.fy] = normalize(u.dutyX - u.x, u.dutyY - u.y);
  const sc = DUTY.splash;
  const x1 = u.dutyX + nextInt(w.rng, sc + 1) - (sc >> 1);
  const y1 = u.dutyY + nextInt(w.rng, sc + 1) - (sc >> 1);
  w.shots.push({ tick: w.tick, from: u.id, to: 0, x0: u.x, y0: u.y, x1, y1, hit: 0, weapon: u.weapon });
  for (const v of w.units) {
    if (v.hp <= 0 || (v.kind !== HOSTILE && v.kind !== POLICE) || dist(v.x, v.y, x1, y1) > sc) continue;
    v.supp = Math.min(SUPPRESS.max, v.supp + shotSuppress(wk));
    if (v.kind === HOSTILE) alertGroup(w, v.group, u.x, u.y);
  }
  // Fire here on a car: rounds that land on it wear it down until it burns
  for (const v of w.vehicles) {
    if (v.wreck || v.id === u.ride || !onCar(v, x1, y1, sc >> 1)) continue;
    carDamage(w, v, wk.damage, u);
    break;
  }
  gunNoise(w, u);
  return true;
}

// ---------------------------------------------------------------- car damage

const EV_FIRE = EVENT_KINDS.findIndex((k) => k.id === 'fire');
const EV_CRASH = EVENT_KINDS.findIndex((k) => k.id === 'crash');
const EV_BOOM = EVENT_KINDS.findIndex((k) => k.id === 'explosion');

/** Damage a car directly (scenarios and tests). */
export function damageCar(w: World, v: Vehicle, dmg: number, by: Unit | null = null): void {
  carDamage(w, v, dmg, by);
}

/** Wear a car down; at VEHICLE.burnAt it catches fire. */
function carDamage(w: World, v: Vehicle, dmg: number, src: Unit | null): void {
  if (v.wreck || dmg <= 0) return;
  v.hp = Math.max(0, v.hp - dmg);
  if (src) v.by = src.id;
  if (!v.burn && v.hp <= VEHICLE.burnAt) igniteCar(w, v);
}

/** It stops where it is and becomes an obstacle (cover). */
function parkCar(w: World, v: Vehicle): void {
  if (v.mode !== PARKED) {
    v.mode = PARKED;
    stamp(w, v);
  }
  v.route = [];
  v.ri = 0;
  v.speed = 0;
  v.flee = 0;
}

function igniteCar(w: World, v: Vehicle): void {
  v.burn = 1;
  bailOut(w, v);
  if (EV_FIRE >= 0) addEvent(w, EV_FIRE, v.x, v.y, false);
}

/** Everyone gets out of a car that's on fire; a traffic car's driver runs for it. */
function bailOut(w: World, v: Vehicle): void {
  if (v.unload) unloadCar(w, v);
  const riders = v.riders.map((id) => unitById(w, id)).filter((u): u is Unit => !!u);
  v.riders = [];
  riders.forEach((u, i) => {
    u.ride = 0;
    [u.x, u.y] = exitSpot(w, v, i);
    u.goalX = u.x;
    u.goalY = u.y;
    stopHere(u);
  });
  if (v.mode === TRAFFIC) {
    const [cx, cy] = exitSpot(w, v, 0);
    const c = addUnit(w, CIVILIAN, cx, cy);
    const [dx, dy] = normalize(c.x - v.x || 1, c.y - v.y);
    c.mood = FLEEING;
    c.react = 1;
    c.rx = clampToMap(w, c.x + idiv(dx * 25000, ONE), w.map.w * TILE);
    c.ry = clampToMap(w, c.y + idiv(dy * 25000, ONE), w.map.h * TILE);
  }
  parkCar(w, v);
}

/** Burning cars burn on, then blow up. */
function carFires(w: World): void {
  for (const v of w.vehicles) {
    if (!v.burn || v.wreck) continue;
    v.burn++;
    // the fire keeps drawing a crowd (and the fire crew)
    if (v.burn % 160 === 0 && EV_FIRE >= 0) addEvent(w, EV_FIRE, v.x, v.y, false);
    if (v.burn >= VEHICLE.burnFor) explodeCar(w, v);
  }
}

function explodeCar(w: World, v: Vehicle): void {
  v.wreck = 1;
  v.wreckAt = w.tick;
  v.burn = 0;
  v.hp = 0;
  const by = v.by ? unitById(w, v.by) : undefined;
  const blame = by ?? ({ id: 0, kind: CIVILIAN, x: v.x, y: v.y } as Unit);
  if (EV_BOOM >= 0) addEvent(w, EV_BOOM, v.x, v.y);
  // anyone still inside is thrown out, badly hurt
  const inside = v.riders.map((id) => unitById(w, id)).filter((u): u is Unit => !!u);
  v.riders = [];
  inside.forEach((u, i) => {
    u.ride = 0;
    [u.x, u.y] = exitSpot(w, v, i);
    u.goalX = u.x;
    u.goalY = u.y;
    stopHere(u);
    if (u.hp > 0) hurt(w, u, blame, VEHICLE.blastInside);
  });
  parkCar(w, v);
  const R = VEHICLE.blast;
  for (const u of w.units) {
    if (u.hp <= 0 || u.ride || u.layer || inside.includes(u)) continue;
    const d = dist(u.x, u.y, v.x, v.y);
    if (d >= R) continue;
    hurt(w, u, blame, idiv(VEHICLE.blastDamage * (R - d), R));
  }
  for (const o of w.vehicles) {
    if (o === v || o.wreck) continue;
    const d = dist(o.x, o.y, v.x, v.y);
    if (d < R + (VEHICLE.length >> 1)) carDamage(w, o, idiv(VEHICLE.blastCars * (R + (VEHICLE.length >> 1) - d), R), by ?? null);
  }
}

// ---------------------------------------------------------------- running people over

const RAM_ENEMIES = (1 << HOSTILE) | (1 << POLICE);
const RAM_ANYONE = RAM_ENEMIES | (1 << CIVILIAN);

/** Each driven car learns who its driver's stance lets it run over. */
function setRams(w: World): void {
  for (const v of w.vehicles) {
    v.ram = 0;
    if (v.mode !== DRIVEN || !v.riders.length) continue;
    const d = unitById(w, v.riders[0]);
    if (!d || d.kind !== AGENT) continue;
    const r = STANCES[d.stance]?.runOver ?? 0;
    v.ram = r >= 2 ? RAM_ANYONE : r === 1 ? RAM_ENEMIES : 0;
  }
}

/** A squad car going fast enough hurts whoever its driver's stance lets it hit. */
function runOvers(w: World): void {
  for (const v of w.vehicles) {
    if (!v.ram || v.mode !== DRIVEN || v.speed < VEHICLE.hitSpeed) continue;
    const driver = unitById(w, v.riders[0]);
    if (!driver) continue;
    for (const u of w.units) {
      if (u.hp <= 0 || u.ride || u.layer || !((v.ram >> u.kind) & 1) || !onCar(v, u.x, u.y, 400)) continue;
      hurt(w, u, driver, idiv(v.speed * VEHICLE.hitDamage, 100));
      // thrown aside, off the car's path
      const side = (u.x - v.x) * v.fy - (u.y - v.y) * v.fx >= 0 ? 1 : -1;
      const [tx, ty] = nearestWalkable(w.map, tileOf(u.x + idiv(v.fy * 2200 * side, ONE)), tileOf(u.y - idiv(v.fx * 2200 * side, ONE)));
      u.x = tileCenter(tx);
      u.y = tileCenter(ty);
      stopHere(u);
      driver.wanted = w.tick + POLICE_RESPONSE.wanted;
      if (EV_CRASH >= 0) addEvent(w, EV_CRASH, u.x, u.y);
      v.speed = idiv(v.speed * VEHICLE.hitKeepPct, 100);
      carDamage(w, v, VEHICLE.hitSelf, null);
      if (v.mode !== DRIVEN) break;
    }
  }
}

// ---------------------------------------------------------------- arriving by car

/** A car that brought a squad has got there: everyone out, then it parks. */
function unloadCar(w: World, v: Vehicle): void {
  v.unload = 0;
  const riders = v.riders.map((id) => unitById(w, id)).filter((u): u is Unit => !!u);
  v.riders = [];
  riders.forEach((u, i) => {
    u.ride = 0;
    [u.x, u.y] = exitSpot(w, v, i);
    u.goalX = u.x;
    u.goalY = u.y;
    stopHere(u);
  });
  parkCar(w, v);
  if (v.role === 1) {
    const sq = w.squads.find((q) => q.group === v.group);
    if (sq) {
      sq.exitX = v.x;
      sq.exitY = v.y;
      const siren = EVENT_KINDS.findIndex((k) => !k.police && k.id === 'siren');
      if (siren >= 0) addEvent(w, siren, v.x, v.y);
      const alerted = riders.find((u) => u.alert && u.hp > 0);
      if (alerted) alertGroup(w, v.group, alerted.lastX, alerted.lastY);
      else sendSquad(w, v.group, sq.x, sq.y, AGENT_SPEED);
    }
  } else if (v.role === 2) {
    const u = riders.find((x) => x.hp > 0);
    if (u) alertGroup(w, v.group, u.lastX, u.lastY);
  } else {
    const c = w.calls.find((q) => q.car === v.id);
    if (c && c.state === 1) {
      c.state = 2;
      c.since = w.tick;
    }
  }
}

// ---------------------------------------------------------------- emergency services

/** Gunfire close to (x, y) lately: crews hold back. */
function unsafe(w: World, x: number, y: number): boolean {
  const gun = 0; // EVENT_KINDS[0] is gunfire
  for (const inc of w.incidents) {
    if ((inc.kind === gun || inc.kind === EV_BOOM) && w.tick - inc.tick < EMS.safeFor && dist(inc.x, inc.y, x, y) <= EMS.safeReach) return true;
  }
  return false;
}

/** Someone down who a paramedic should see to: hurt civilians and officers, and the dead (not agents). */
function casualty(u: Unit): boolean {
  if (u.kind === AGENT || u.tended || u.ride || u.job) return false;
  if (u.hp <= 0) return true;
  return (u.kind === CIVILIAN || u.kind === POLICE) && u.hp < u.maxHp;
}

function crewOf(w: World, c: EmsCall): Unit[] {
  const out: Unit[] = [];
  for (const u of w.units) if (u.job && u.group === -c.car) out.push(u);
  return out;
}

/** Calls in, vehicles out, crews at work, and home again. */
function emsStep(w: World): void {
  const E = EMS;
  if (w.opts.ems && w.tick % 10 === 0) {
    // new calls: a burning car, or people down away from any open call
    for (const v of w.vehicles) {
      if (!v.burn || v.wreck || w.calls.some((c) => c.kind === 1 && c.target === v.id)) continue;
      w.calls.push({ kind: 1, target: v.id, x: v.x, y: v.y, state: 0, due: w.tick + E.fireDelay, car: 0, work: 0, since: 0 });
    }
    for (const u of w.units) {
      if (!casualty(u)) continue;
      if (w.calls.some((c) => c.kind === 2 && c.state < 3 && dist(c.x, c.y, u.x, u.y) <= E.scene)) continue;
      w.calls.push({ kind: 2, target: 0, x: u.x, y: u.y, state: 0, due: w.tick + E.ambulanceDelay, car: 0, work: 0, since: 0 });
    }
  }
  for (let i = 0; i < w.calls.length; i++) {
    const c = w.calls[i];
    if (c.state === 0) {
      if (w.tick < c.due) continue;
      const fireOut = c.kind === 1 && (() => {
        const v = vehicleById(w, c.target);
        return !v || !v.burn || v.wreck;
      })();
      if (fireOut) {
        w.calls.splice(i--, 1);
        continue;
      }
      let out = 0;
      for (const q of w.calls) if (q.state === 1 || q.state === 2) out++;
      if (out >= E.max || unsafe(w, c.x, c.y)) {
        c.due = w.tick + 40;
        continue;
      }
      const car = arrivalCar(w, c.x, c.y, VEHICLE.arriveFrom, c.kind === 1 ? 3 : 4, c.kind === 1 ? PAINT_FIRE : PAINT_AMBULANCE);
      if (!car) {
        w.calls.splice(i--, 1);
        continue;
      }
      c.car = car.id;
      c.state = 1;
      c.since = w.tick;
      for (const u of crewCar(w, car, CIVILIAN, E.crew, -car.id)) {
        u.job = c.kind;
        u.maxSpeed = u.speed = AGENT_SPEED;
      }
      continue;
    }
    if (c.state === 1) continue; // driving: unloadCar moves it on
    const crew = crewOf(w, c).filter((u) => u.hp > 0);
    const car = vehicleById(w, c.car);
    if (c.state === 2) {
      let done = !crew.length || w.tick - c.since > E.maxOnScene;
      if (!done && c.kind === 1) done = fightFire(w, c, crew);
      else if (!done) done = treat(w, c, crew);
      if (done) {
        c.state = 3;
        c.since = w.tick;
        for (const u of crew) {
          u.goalX = u.x;
          u.goalY = u.y;
        }
      }
      continue;
    }
    // leaving: linger, then walk back to the vehicle and drive off together
    if (w.tick - c.since < E.linger) continue;
    const home = !car || car.wreck || car.burn;
    let aboard = true;
    for (const u of crew) {
      if (home) break;
      if (dist(u.x, u.y, car.x, car.y) > VEHICLE.board) {
        aboard = false;
        if (!u.moving) {
          const [tx, ty] = nearestWalkable(w.map, tileOf(car.x), tileOf(car.y));
          routeUnit(w, u, tileCenter(tx), tileCenter(ty));
          u.speed = u.maxSpeed;
        }
      }
    }
    if (!aboard && w.tick - c.since < E.linger + 600) continue;
    // off they go (the fallen stay, like anyone else)
    const ids = new Set(crew.map((u) => u.id));
    w.units = w.units.filter((u) => !ids.has(u.id));
    if (car && !car.wreck && !car.burn) {
      if (car.mode === PARKED) unstamp(w, car);
      w.vehicles = w.vehicles.filter((v) => v !== car);
    }
    w.calls.splice(i--, 1);
  }
}

/** Firefighters close in and spray; true once the fire is out (or it blew). */
function fightFire(w: World, c: EmsCall, crew: Unit[]): boolean {
  const v = vehicleById(w, c.target);
  if (!v || !v.burn || v.wreck) return true;
  if (unsafe(w, v.x, v.y)) return false;
  for (const u of crew) {
    const d = dist(u.x, u.y, v.x, v.y);
    if (d <= EMS.sprayReach) {
      if (u.moving) stopHere(u);
      [u.fx, u.fy] = normalize(v.x - u.x, v.y - u.y);
      c.work++;
    } else if (!u.moving) {
      const [tx, ty] = nearestWalkable(w.map, tileOf(v.x + idiv((u.x - v.x) * 2, 3)), tileOf(v.y + idiv((u.y - v.y) * 2, 3)));
      routeUnit(w, u, tileCenter(tx), tileCenter(ty));
      u.speed = u.maxSpeed;
    }
  }
  if (c.work < EMS.douse) return false;
  // out in time: a burnt-out shell, no blast
  v.burn = 0;
  v.wreck = 1;
  v.wreckAt = w.tick;
  v.hp = 0;
  return true;
}

/** Paramedics go to each casualty in turn; true once all near the call are seen to. */
function treat(w: World, c: EmsCall, crew: Unit[]): boolean {
  if (unsafe(w, c.x, c.y)) return false;
  const left: Unit[] = [];
  for (const u of w.units) if (casualty(u) && dist(u.x, u.y, c.x, c.y) <= EMS.scene) left.push(u);
  if (!left.length) return true;
  for (const m of crew) {
    let t = m.care ? unitById(w, m.care) : undefined;
    if (!t || !casualty(t)) {
      m.care = 0;
      let bd = Infinity;
      t = undefined;
      for (const x of left) {
        if (crew.some((o) => o !== m && o.care === x.id)) continue;
        const d = dist(m.x, m.y, x.x, x.y);
        if (d < bd) {
          bd = d;
          t = x;
        }
      }
      if (!t) continue;
      m.care = t.id;
      m.careT = 0;
    }
    if (dist(m.x, m.y, t.x, t.y) > EMS.tendReach) {
      if (!m.moving) {
        const [tx, ty] = nearestWalkable(w.map, tileOf(t.x), tileOf(t.y));
        routeUnit(w, m, tileCenter(tx), tileCenter(ty));
        m.speed = m.maxSpeed;
      }
      continue;
    }
    if (m.moving) stopHere(m);
    [m.fx, m.fy] = normalize(t.x - m.x, t.y - m.y);
    if (++m.careT < EMS.tend) continue;
    // patched up, or covered over
    t.tended = 1;
    if (t.hp > 0) t.hp = t.maxHp;
    m.care = 0;
  }
  return false;
}

/** Cars that have reached the end of their run let their squads out. */
function arrivals(w: World): void {
  // there, or held up by people in the road a while: everyone out here
  for (const v of w.vehicles) if (v.unload && v.mode === DRIVEN && (v.ri >= v.route.length || v.foot > VEHICLE.turnAfter)) unloadCar(w, v);
}

/** Put a squad into a car bringing it. */
function crewCar(w: World, v: Vehicle, kind: number, n: number, group: number): Unit[] {
  v.group = group;
  const out: Unit[] = [];
  for (let k = 0; k < n; k++) {
    const u = addUnit(w, kind, v.x, v.y);
    u.group = group;
    u.ride = v.id;
    u.x = v.x;
    u.y = v.y;
    v.riders.push(u.id);
    out.push(u);
  }
  return out;
}

/** Gangs hunting the squad call backup: a car of gang members now and then. */
function gangBackup(w: World): void {
  const B = GANG_BACKUP;
  if (!w.opts.arrivals || !B.every || w.backups >= B.max || w.tick % 10 !== 0) return;
  let lead: Unit | null = null;
  for (const v of w.units) {
    if (v.kind !== HOSTILE || v.hp <= 0 || !v.alert || v.ride || !v.group || v.group >= 1000) continue;
    const h = w.heat.find((t) => t.group === v.group);
    if (h && h.meter >= AWARE.know) {
      lead = v;
      break;
    }
  }
  if (!lead) {
    w.backupAt = 0;
    return;
  }
  if (!w.backupAt) w.backupAt = w.tick + B.every;
  if (w.tick < w.backupAt) return;
  w.backupAt = w.tick + B.every;
  const group = w.nextGang;
  // by train when one stops near the fight, else by car
  let crew = trainArrival(w, HOSTILE, B.squad, group, lead.lastX, lead.lastY);
  if (!crew.length) {
    const car = arrivalCar(w, lead.lastX, lead.lastY, VEHICLE.arriveFrom, 2, PAINT_GANG);
    if (!car) return;
    crew = crewCar(w, car, HOSTILE, B.squad, group);
  }
  w.backups++;
  w.nextGang++;
  for (const u of crew) {
    u.lastX = lead.lastX;
    u.lastY = lead.lastY;
  }
  const h = heatOf(w, group);
  h.meter = AWARE.max;
  h.seen = w.tick;
  h.x = lead.lastX;
  h.y = lead.lastY;
}

/** One gunfire event per burst and place, not one per shot. */
function gunNoise(w: World, u: Unit): void {
  const wk = WEAPONS[u.weapon];
  if (wk.noise >= 0) {
    // one gunfire event per burst and place, not one per shot
    for (const inc of w.incidents) {
      if (inc.kind === wk.noise && w.tick - inc.tick < 30 && dist(inc.x, inc.y, u.x, u.y) < 12000) return;
    }
    addEvent(w, wk.noise, u.x, u.y, u.kind !== POLICE);
  }
}

function startReload(u: Unit, k: number): void {
  u.reloading = k + 1;
  u.cooldown = WEAPONS[k].reload;
}

/** Out of a fight: reload the gun in hand first, then any carried gun not full. */
function topUp(u: Unit): void {
  const order = [u.weapon, ...u.inv.filter((k) => k !== u.weapon)];
  for (const k of order) {
    if (u.ammo[k] < WEAPONS[k].mag) return startReload(u, k);
  }
}

function combat(w: World): void {
  if (w.shots.length) w.shots = w.shots.filter((s) => w.tick - s.tick < 6);
  for (const u of w.units) {
    if (u.supp) u.supp = Math.max(0, u.supp - SUPPRESS.decay);
    if (u.hp <= 0 || u.weapon < 0) continue;
    if (u.cooldown > 0) {
      u.cooldown--;
      if (u.cooldown === 0 && u.reloading) {
        u.ammo[u.reloading - 1] = WEAPONS[u.reloading - 1].mag;
        u.reloading = 0;
      }
      // a top-up of a spare gun stops when a fight starts
      if (u.reloading && u.reloading - 1 !== u.weapon && (w.tick + u.id) % 10 === 0 && pickTarget(w, u)) {
        u.cooldown = 0;
        u.reloading = 0;
      }
      continue;
    }
    const t = pickTarget(w, u);
    u.target = t ? t.id : 0;
    u.cover = t && !u.moving ? coverAgainst(w.map, tileOf(u.x), tileOf(u.y), tileOf(t.x), tileOf(t.y)) : 0;
    if (!t) {
      if (u.duty === DUTY_FIRE && u.kind === AGENT && fireAtSpot(w, u)) continue;
      if (w.tick - u.busyTick >= TOPUP_AFTER) topUp(u);
      continue;
    }
    u.busyTick = w.tick;
    const k = u.inv.length > 1 ? bestWeapon(w, u, t) : u.weapon;
    if (u.ammo[u.weapon] <= 0 && (k < 0 || k === u.weapon)) {
      // hand gun empty and no loaded gun that reaches: reload (else draw that gun)
      startReload(u, u.weapon);
      continue;
    }
    if (k >= 0 && k !== u.weapon) {
      // swapping guns takes a moment
      u.weapon = k;
      u.cooldown = SWITCH_TICKS;
      continue;
    }
    if (rangeAt(w, u, t, WEAPONS[u.weapon].range) >= dist(u.x, u.y, t.x, t.y)) fire(w, u, t);
  }
}

/** Advance one tick. */
export function step(w: World): void {
  // scheduled commands (replays, scenarios)
  if (w.queue.length) {
    const due = w.queue.filter((c) => (c.tick ?? 0) <= w.tick);
    if (due.length) {
      w.queue = w.queue.filter((c) => (c.tick ?? 0) > w.tick);
      for (const c of due) {
        w.log.push({ ...c, tick: w.tick } as Command);
        applyCommand(w, c);
      }
    }
  }
  // Reset after commands so live issue() and replayed commands see the same budget.
  w.stats.pathsThisTick = 0;
  gawkers(w);
  for (const u of w.units) if (u.kind === CIVILIAN) civilianThink(w, u);
  policeHeat(w);
  dispatchPolice(w);
  hunt(w);
  allies(w);
  for (const u of w.units) if (u.kind === HOSTILE && u.hp > 0) hostileThink(w, u);
  coolHeat(w);
  gangWord(w);
  // a squad can leave the map mid-loop, so walk a copy
  for (const u of w.units.filter((v) => v.kind === POLICE && v.hp > 0)) policeThink(w, u);
  for (const u of w.units) if (u.kind === AGENT && u.hp > 0) agentThink(w, u);
  pace(w);
  setRams(w);
  stepVehicles(w);
  trainRiders(w);
  runOvers(w);
  arrivals(w);
  carFires(w);
  gangBackup(w);
  emsStep(w);
  for (const u of w.units) {
    if (u.ride) continue;
    moveUnit(u);
    updateLayer(w.map, u);
  }
  separate(w);
  for (const u of w.units) if (!u.ride) pushOutOfWalls(w.map, u);
  for (const u of w.units) checkProgress(w, u);
  combat(w);
  pickups(w);
  updateIncidents(w);
  updateMission(w);
  if (w.tick % VISION_EVERY === 0) refreshVision(w);
  w.tick++;
}

// ---------------------------------------------------------------- state

export function hashWorld(w: World): string {
  const h = new Hasher();
  h.int(w.tick);
  for (let i = 0; i < 4; i++) h.int(w.rng[i]);
  for (let i = 0; i < 4; i++) h.int(w.trng[i]);
  for (const t of w.heat) {
    h.int(t.group);
    h.int(t.meter);
    h.int(t.seen);
    h.int(t.x);
    h.int(t.y);
    h.int(t.fed);
    h.int(t.told ?? -1);
  }
  h.int(w.posture[0]);
  h.int(w.posture[1]);
  h.int(w.wantedPts);
  h.int(w.wantedLast);
  h.int(w.reinforceAt);
  h.int(w.wordAt);
  h.int(w.wordN);
  h.int(w.backups);
  h.int(w.backupAt);
  h.int(w.nextGang);
  for (const c of w.calls) {
    h.int(c.kind);
    h.int(c.target);
    h.int(c.x);
    h.int(c.y);
    h.int(c.state);
    h.int(c.due);
    h.int(c.car);
    h.int(c.work);
    h.int(c.since);
  }
  for (const q of w.warns) {
    h.int(q.group);
    h.int(q.x);
    h.int(q.y);
    h.int(q.due);
    h.int(q.hunt);
  }
  for (const z of w.zones) {
    h.int(z.group);
    h.int(z.x);
    h.int(z.y);
  }
  for (const v of w.vehicles) {
    h.int(v.id);
    h.int(v.x);
    h.int(v.y);
    h.int(v.fx);
    h.int(v.fy);
    h.int(v.mode);
    h.int(v.h);
    h.int(v.speed);
    h.int(v.ri);
    h.int(v.route.length);
    h.int(v.riders.length);
    for (const r of v.riders) h.int(r);
    h.int(v.cells.length);
    h.int(v.wait);
    h.int(v.past);
    h.int(v.foot);
    h.int(v.flee);
    h.int(v.hp);
    h.int(v.burn);
    h.int(v.wreck);
    h.int(v.wreckAt);
    h.int(v.by);
    h.int(v.role);
    h.int(v.group);
    h.int(v.unload);
  }
  for (const u of w.units) {
    h.int(u.id);
    h.int(u.kind);
    h.int(u.x);
    h.int(u.y);
    h.int(u.fx);
    h.int(u.fy);
    h.int(u.speed);
    h.int(u.pathIdx);
    h.int(u.path.length);
    h.int(u.moving ? 1 : 0);
    h.int(u.idle);
    h.int(u.order);
    h.int(u.arriveBy);
    h.int(u.legs.length);
    for (const v of u.legs) h.int(v);
    h.int(u.hold);
    h.int(u.loot.length);
    h.int(u.job);
    h.int(u.tended);
    h.int(u.care);
    h.int(u.careT);
    h.int(u.gawk);
    h.int(u.gawkAt);
    h.int(u.mood);
    h.int(u.react);
    h.int(u.hp);
    h.int(u.cooldown);
    h.int(u.target);
    h.int(u.focus);
    h.int(u.stance);
    h.int(u.alert);
    h.int(u.weapon);
    h.int(u.pickup);
    h.int(u.inv.length);
    for (const k of u.inv) {
      h.int(k);
      h.int(u.ammo[k]);
    }
    h.int(u.reloading);
    h.int(u.wanted);
    h.int(u.layer);
    h.int(u.post);
    h.int(u.build);
    h.int(u.pace);
    h.int(u.supp);
    h.int(u.duty);
    h.int(u.dutyX);
    h.int(u.dutyY);
    h.int(u.dutyR);
    h.int(u.dutyLeg);
    h.int(u.dutyT);
    h.int(u.burst);
    h.int(u.burstT);
    h.int(u.ride);
    h.int(u.board);
    h.int(u.rail);
    h.int(u.railOff);
    h.int(u.railGoal);
  }
  h.int(w.squadHurtTick);
  for (const d of w.drops) {
    h.int(d.id);
    h.int(d.weapon);
    h.int(d.ammo);
    h.int(d.x);
    h.int(d.y);
  }
  for (const q of w.squads) {
    h.int(q.group);
    h.int(q.until);
    h.int(q.leaving);
  }
  for (const d of w.dispatches) {
    h.int(d.due);
    h.int(d.x);
    h.int(d.y);
  }
  const ms = w.mission;
  if (ms) {
    h.int(ms.target);
    h.int(ms.ex);
    h.int(ms.ey);
    h.int(ms.state);
    h.int(ms.endTick);
  }
  for (const e of w.incidents) {
    h.int(e.id);
    h.int(e.kind);
    h.int(e.x);
    h.int(e.y);
    h.int(e.seen);
    h.int(e.heard);
  }
  let seen = 0;
  for (let i = 0; i < w.vision.seen.length; i++) seen += w.vision.seen[i];
  h.int(seen);
  return h.hex();
}

export interface Snapshot {
  opts: Required<WorldOptions>;
  tick: number;
  rng: number[];
  units: Unit[];
  nextId: number;
  incidents: Incident[];
  nextIncident: number;
  nextOrder: number;
  /** Explored tiles, packed 32 per word. */
  seen?: number[];
  /** Tiles visible at the last vision update, packed the same way. */
  vis?: number[];
  squadHurtTick?: number;
  drops?: Drop[];
  nextDrop?: number;
  squads?: PoliceSquad[];
  dispatches?: Dispatch[];
  nextGroup?: number;
  mission?: Mission | null;
  log: Command[];
  queue: Command[];
  vehicles?: Vehicle[];
  nextVehicle?: number;
  trng?: number[];
  heat?: Heat[];
  zones?: Zone[];
  wantedPts?: number;
  wantedLast?: number;
  reinforceAt?: number;
  warns?: Warn[];
  wordAt?: number;
  wordN?: number;
  backups?: number;
  backupAt?: number;
  nextGang?: number;
  posture?: number[];
  calls?: EmsCall[];
}

export function snapshot(w: World): Snapshot {
  return JSON.parse(
    JSON.stringify({
      opts: w.opts,
      tick: w.tick,
      rng: Array.from(w.rng),
      units: w.units,
      nextId: w.nextId,
      incidents: w.incidents,
      nextIncident: w.nextIncident,
      nextOrder: w.nextOrder,
      seen: packBits(w.vision.seen),
      vis: packBits(w.vision.vis),
      squadHurtTick: w.squadHurtTick,
      drops: w.drops,
      nextDrop: w.nextDrop,
      squads: w.squads,
      dispatches: w.dispatches,
      nextGroup: w.nextGroup,
      mission: w.mission,
      log: w.log,
      queue: w.queue,
      vehicles: w.vehicles,
      nextVehicle: w.nextVehicle,
      trng: Array.from(w.trng),
      heat: w.heat,
      zones: w.zones,
      wantedPts: w.wantedPts,
      wantedLast: w.wantedLast,
      reinforceAt: w.reinforceAt,
      warns: w.warns,
      wordAt: w.wordAt,
      wordN: w.wordN,
      backups: w.backups,
      backupAt: w.backupAt,
      nextGang: w.nextGang,
      posture: w.posture,
      calls: w.calls,
    }),
  );
}

export function restore(s: Snapshot): World {
  const c: Snapshot = JSON.parse(JSON.stringify(s));
  const size = c.opts.size ?? 128;
  c.opts.rail ??= false;
  const map = generateMap(c.opts.seed, size, size, { rail: c.opts.rail });
  c.opts.size = size;
  c.opts.police ??= false;
  c.opts.dispatch ??= true;
  c.opts.mission ??= false;
  c.opts.level ??= 0;
  const w: World = {
    opts: c.opts,
    map,
    tick: c.tick,
    rng: Uint32Array.from(c.rng),
    units: c.units.map((u) => ({
      ...u,
      legs: u.legs ?? [],
      bestDist: u.bestDist ?? Infinity,
      mood: u.mood ?? CALM,
      react: u.react ?? 0,
      rx: u.rx ?? 0,
      ry: u.ry ?? 0,
      hp: u.hp ?? (u.kind === CIVILIAN ? 30 : 100),
      maxHp: u.maxHp ?? (u.kind === CIVILIAN ? 30 : 100),
      weapon: u.weapon ?? -1,
      cooldown: u.cooldown ?? 0,
      target: u.target ?? 0,
      focus: u.focus ?? 0,
      chasing: u.chasing ?? 0,
      stance: u.stance ?? DEFAULT_STANCE,
      alert: u.alert ?? 0,
      group: u.group ?? 0,
      lastX: u.lastX ?? 0,
      lastY: u.lastY ?? 0,
      alertTick: u.alertTick ?? 0,
      hurtTick: u.hurtTick ?? -1,
      burst: u.burst ?? 0,
      burstT: u.burstT ?? -1000,
      cover: u.cover ?? 0,
      inv: u.inv ?? ((u.weapon ?? -1) >= 0 ? [u.weapon] : []),
      pickup: u.pickup ?? 0,
      ammo: u.ammo ?? fullMags(),
      reloading: u.reloading ?? 0,
      busyTick: u.busyTick ?? -1000,
      wanted: u.wanted ?? -1,
      layer: u.layer ?? 0,
      post: u.post ?? 0,
      postX: u.postX ?? 0,
      postY: u.postY ?? 0,
      build: u.build ?? -1,
      pace: u.pace ?? 0,
      supp: u.supp ?? 0,
      duty: u.duty ?? 0,
      dutyX: u.dutyX ?? 0,
      dutyY: u.dutyY ?? 0,
      dutyR: u.dutyR ?? 0,
      dutyLeg: u.dutyLeg ?? 0,
      dutyT: u.dutyT ?? 0,
      ride: u.ride ?? 0,
      board: u.board ?? 0,
      rail: u.rail ?? 0,
      railOff: u.railOff ?? 0,
      railGoal: u.railGoal ?? 0,
      hold: u.hold ?? 0,
      loot: u.loot ?? [],
      job: u.job ?? 0,
      tended: u.tended ?? 0,
      care: u.care ?? 0,
      careT: u.careT ?? 0,
      gawk: u.gawk ?? 0,
      gawkAt: u.gawkAt ?? -100000,
    })),
    nextId: c.nextId,
    incidents: c.incidents,
    nextIncident: c.nextIncident,
    nextOrder: c.nextOrder,
    vision: makeVision(map),
    shots: [],
    squadHurtTick: c.squadHurtTick ?? -1,
    drops: c.drops ?? [],
    nextDrop: c.nextDrop ?? 1,
    squads: c.squads ?? [],
    dispatches: c.dispatches ?? [],
    nextGroup: c.nextGroup ?? 1000,
    mission: c.mission ?? null,
    log: c.log,
    queue: c.queue,
    stats: { pathsThisTick: 0, pathsTotal: 0 },
    vehicles: [],
    nextVehicle: 1,
    trng: c.trng ? Uint32Array.from(c.trng) : seedRng((c.opts.seed ^ 0x7a4ff1c) >>> 0),
    heat: c.heat ?? [],
    zones: c.zones ?? [],
    wantedPts: c.wantedPts ?? 0,
    wantedLast: c.wantedLast ?? -100000,
    reinforceAt: c.reinforceAt ?? 0,
    warns: c.warns ?? [],
    wordAt: c.wordAt ?? -100000,
    wordN: c.wordN ?? 0,
    backups: c.backups ?? 0,
    backupAt: c.backupAt ?? 0,
    nextGang: c.nextGang ?? 900,
    posture: c.posture ? [...c.posture] : [1, 1],
    calls: c.calls ?? [],
  };
  c.opts.traffic ??= 0;
  c.opts.arrivals ??= false;
  c.opts.ems ??= false;
  c.opts.hideouts ??= 0;
  c.opts.autoPickup ??= true;
  w.vehicles = parkedFromMap(w);
  if (c.vehicles) {
    // the fresh map has its generated cars stamped in; put back where they are now
    for (const v of w.vehicles) unstamp(w, v);
    w.vehicles = c.vehicles;
    for (const v of w.vehicles) {
      v.hp ??= VEHICLE.hp;
      v.burn ??= 0;
      v.wreck ??= 0;
      v.wreckAt ??= 0;
      v.by ??= 0;
      v.ram ??= 0;
      v.foot ??= 0;
      v.role ??= 0;
      v.group ??= 0;
      v.unload ??= 0;
    }
    w.nextVehicle = c.nextVehicle ?? w.vehicles.length + 1;
    for (const v of w.vehicles) if (v.mode === PARKED) applyCells(map, v.cells);
  }
  if (c.seen && c.vis) {
    unpackBits(c.seen, w.vision.seen);
    unpackBits(c.vis, w.vision.vis);
  } else {
    const viewers: number[] = [];
    for (const u of w.units) if (u.kind === AGENT) viewers.push(tileOf(u.x), tileOf(u.y));
    updateVision(map, w.vision, viewers);
  }
  return w;
}

export interface Replay {
  opts: Required<WorldOptions>;
  ticks: number;
  commands: Command[];
  hash: string;
}

export function makeReplay(w: World): Replay {
  return { opts: w.opts, ticks: w.tick, commands: w.log.slice(), hash: hashWorld(w) };
}

/** Re-run a replay from scratch and return the final world. */
export function runReplay(r: Replay): World {
  const w = createWorld(r.opts);
  w.queue = r.commands.map((c) => ({ ...c }));
  while (w.tick < r.ticks) step(w);
  return w;
}
