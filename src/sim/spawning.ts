// SPDX-License-Identifier: Apache-2.0
// Creating a world: the map, the squad, crowds, gangs, rooftop lookouts and
// police, all drawn from the seeded random stream so a seed always makes the
// same city.

import { GAME } from '#theme/content/game.ts';
import { modeById } from './mode.ts';
import { MISSION_KINDS, SABOTAGE_TARGETS } from '#theme/content/combat.ts';
import { AGENT_BUILDS, MAX_AGENTS } from '#theme/content/agents.ts';
import { CIV_HABITS } from '#theme/content/crowd.ts';
import { CHARGE, LASSO, DEFAULT_STANCE, FLASH, GANG_HABITS, STANCES, GRENADE, LOOKOUT, PACE, SMOKE, STICKY, TRIP } from '#theme/content/combat.ts';
import { refreshVision } from './awareness.ts';
import { applyBuild, equipNextWeapon, fullMags } from './loadout.ts';
import { type GameMap, ROAD_PERIOD, ROAD_WIDTH, isBlocked, isRoad, nearestWalkable, tileCenter, tileOf } from './map.ts';
import { generateMap } from './mapGen.ts';
import { ONE, dist, normalize } from './math.ts';
import { makeZones, setupMission } from './mission.ts';
import { nextInt, seedRng, STREAM_SALTS } from './rng.ts';
import { AGENT, AGENT_RADIUS, AGENT_SPEED, CALM, CIVILIAN, CIV_RADIUS, CIV_SPEED, HOSTILE, type Unit } from './unit.ts';
import { parkedFromMap, spawnTraffic } from './vehicle.ts';
import { makeVision } from './vision.ts';
import type { World, WorldOptions } from './worldState.ts';

export function makeUnit(id: number, kind: number, x: number, y: number): Unit {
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
    nowSpeed: 0,
    turn: 0,
    turnX: 0,
    turnY: 0,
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
    hp: CIV_HABITS.hp,
    maxHp: CIV_HABITS.hp,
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
    shotCarry: 0,
    hurtCarry: 0,
    // agents start with the gun as their stance carries it; others put away
    carry: kind === AGENT ? STANCES[DEFAULT_STANCE].carry : 0,
    raising: 0,
    raiseTo: 0,
    aimX: 0,
    aimY: -1024,
    lookX: 0,
    lookY: 0,
    peekX: 0,
    peekY: 0,
    climbed: 0,
    layer: 0,
    post: 0,
    postX: -1,
    postY: -1,
    build: -1,
    pace: 0,
    supp: 0,
    nerve: kind === AGENT ? 50 : -1,
    outUntil: 0,
    outX: 0,
    outY: 0,
    routeX: 0,
    routeY: 0,
    picked: -100,
    cover: 0,
    frags: kind === AGENT ? GRENADE.agent : kind === HOSTILE && (id * 7) % 100 < GRENADE.gangPct ? 1 : 0,
    smokes: kind === AGENT ? SMOKE.agent : 0,
    flashes: kind === AGENT ? FLASH.agent : 0,
    stickies: kind === AGENT ? STICKY.agent : 0,
    charges: kind === AGENT ? CHARGE.agent : 0,
    trips: kind === AGENT ? TRIP.agent : 0,
    lassos: kind === AGENT ? LASSO.agent : 0,
    lassoAt: 0,
    lassoT: 0,
    lassoWait: 0,
    towing: 0,
    tether: 0,
    plant: 0,
    plantX: 0,
    plantY: 0,
    planting: 0,
    plantBackX: -1,
    plantBackY: -1,
    plantTimer: 0,
    plantLayer: 0,
    walking: 0,
    dazed: 0,
    climb: 0,
    climbTo: 0,
    perch: 0,
    perchAt: 0,
    tactic: 0,
    tacticSet: 0,
    bound: 0,
    bounds: 0,
    tacticAt: -1,
    tacticGoalX: -1,
    tacticGoalY: -1,
    plan: 0,
    inv: [],
    pickup: 0,
    ammo: fullMags(),
    reloading: 0,
    busyTick: -1000,
    wanted: -1,
    fired: -1,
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
    ward: 0,
    follow: 0,
    tended: 0,
    care: 0,
    careT: 0,
    gawk: 0,
    gawkAt: -100000,
  };
}

/** How many random tiles randomWalkableTile tries (a work budget, engine). */
const WALKABLE_TRIES = 12;

export function randomWalkableTile(world: World, cx: number, cy: number, radiusTiles: number): [number, number] | null {
  const map = world.map;
  for (let tries = 0; tries < WALKABLE_TRIES; tries++) {
    const x = cx - radiusTiles + nextInt(world.rng, radiusTiles * 2 + 1);
    const y = cy - radiusTiles + nextInt(world.rng, radiusTiles * 2 + 1);
    if (!isBlocked(map, x, y)) return [x, y];
  }
  return null;
}

export function createWorld(options: WorldOptions): World {
  const opts: Required<WorldOptions> = {
    seed: options.seed >>> 0,
    agents: options.agents ?? 4,
    civilians: options.civilians ?? 30,
    incidents: options.incidents ?? true,
    size: Math.max(64, Math.min(512, options.size ?? 128)),
    hostiles: Math.max(0, Math.min(32, options.hostiles ?? 0)),
    police: options.police ?? false,
    dispatch: options.dispatch ?? true,
    rail: options.rail ?? false,
    mission: options.mission ?? false,
    missionKind: Math.max(0, Math.min(MISSION_KINDS.length - 1, Math.floor(options.missionKind ?? 0))),
    // the theme says which game mode it plays (content/game.ts)
    mode: options.mode ?? GAME.mode,
    sabotage: Math.max(-1, Math.min(SABOTAGE_TARGETS.length - 1, Math.floor(options.sabotage ?? -1))),
    level: Math.max(0, Math.min(99, Math.floor(options.level ?? 0))),
    lookouts: options.lookouts ?? false,
    squad: (options.squad ?? []).filter((member) => AGENT_BUILDS[member.build]).slice(0, MAX_AGENTS),
    traffic: Math.max(0, Math.min(200, options.traffic ?? 0)),
    arrivals: options.arrivals ?? false,
    ems: options.ems ?? false,
    corrupt: options.corrupt ?? false,
    hideouts: Math.max(0, Math.min(8, options.hideouts ?? 0)),
    autoPickup: options.autoPickup ?? true,
  };
  // the mode says what its city holds
  modeById(opts.mode).options?.(opts);
  if (opts.squad.length) opts.agents = opts.squad.length;
  const map = generateMap(opts.seed, opts.size, opts.size, { rail: opts.rail });
  const world: World = {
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
    zaps: [],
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
    fixtures: [],
    nextFixture: 1,
    modeData: null,
    trng: seedRng((opts.seed ^ STREAM_SALTS.traffic) >>> 0),
    heat: [],
    zones: [],
    wantedPts: 0,
    wantedLast: -100000,
    reinforceAt: 0,
    warns: [],
    throws: [],
    clouds: [],
    nextThrow: 1,
    wordAt: -100000,
    wordN: 0,
    backups: 0,
    backupAt: 0,
    // 900 is the mission's target and guards: backup squads start after it
    nextGang: 901,
    calls: [],
    posture: [1, 1],
  };
  world.vehicles = parkedFromMap(world);
  if (opts.traffic) spawnTraffic(world, opts.traffic);
  // agents in a tight block at spawn
  const sx = tileCenter(map.spawnX);
  const sy = tileCenter(map.spawnY);
  for (let i = 0; i < opts.agents; i++) {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const agent = addUnit(world, AGENT, sx + (col - 1) * 1000 - 500, sy + row * 1000 - 500);
    if (opts.squad[i]) applyBuild(agent, opts.squad[i]);
  }
  for (let i = 0; i < opts.civilians; i++) {
    const tile = randomWalkableTile(world, map.spawnX, map.spawnY, opts.size <= 128 ? CIV_HABITS.spreadSmall : (opts.size >> 1) - CIV_HABITS.spreadEdge);
    if (tile) addUnit(world, CIVILIAN, tileCenter(tile[0]), tileCenter(tile[1]));
  }
  spawnHostiles(world);
  if (opts.mission) setupMission(world);
  makeZones(world);
  if (opts.lookouts) postLookouts(world);
  modeById(opts.mode).start(world);
  refreshVision(world);
  return world;
}

export function addUnit(world: World, kind: number, x: number, y: number): Unit {
  const [tx, ty] = nearestWalkable(world.map, tileOf(x), tileOf(y));
  const px = isBlocked(world.map, tileOf(x), tileOf(y)) ? tileCenter(tx) : x;
  const py = isBlocked(world.map, tileOf(x), tileOf(y)) ? tileCenter(ty) : y;
  const unit = makeUnit(world.nextId++, kind, px, py);
  if (kind === CIVILIAN) unit.idle = nextInt(world.rng, CIV_HABITS.startIdle);
  else equipNextWeapon(world, unit);
  world.units.push(unit);
  return unit;
}

export function unitById(world: World, id: number): Unit | undefined {
  // ids are dense and increasing; units are never removed in this prototype
  const unit = world.units[id - 1];
  if (unit && unit.id === id) return unit;
  // police squads leave the map, so ids stay sorted but not dense
  let lo = 0;
  let hi = world.units.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const other = world.units[mid];
    if (other.id === id) return other;
    if (other.id < id) lo = mid + 1;
    else hi = mid - 1;
  }
  return undefined;
}

/** Place hostile squads of four at road crossings well away from the agents. */
export function spawnHostiles(world: World): void {
  const map = world.map;
  const count = world.opts.hostiles;
  if (count <= 0) return;
  const spots: [number, number][] = [];
  for (let y = ROAD_PERIOD; y < map.h - 8; y += ROAD_PERIOD) {
    for (let x = ROAD_PERIOD; x < map.w - 8; x += ROAD_PERIOD) {
      const cx = x + (ROAD_WIDTH >> 1);
      const cy = y + (ROAD_WIDTH >> 1);
      if (isRoad(cx, cy, map) && dist(cx, cy, map.spawnX, map.spawnY) >= GANG_HABITS.startAway) spots.push([cx, cy]);
    }
  }
  if (spots.length === 0) return;
  let group = 1;
  for (let made = 0; made < count; group++) {
    const pick = nextInt(world.rng, spots.length);
    const [cx, cy] = spots[pick];
    spots.splice(pick, 1);
    for (let i = 0; i < GANG_HABITS.squad && made < count; i++, made++) {
      const unit = addUnit(world, HOSTILE, tileCenter(cx) + ((i & 1) * 2 - 1) * GANG_HABITS.stand, tileCenter(cy) + ((i >> 1) * 2 - 1) * GANG_HABITS.stand);
      unit.group = group;
      unit.idle = GANG_HABITS.startIdle.least + nextInt(world.rng, GANG_HABITS.startIdle.spread);
    }
    if (spots.length === 0) break;
  }
}

/**
 * Rooftop lookouts: for each hostile group, a gang member (machine pistol) on the nearest
 * accessible roof to where the group starts (one lookout per roof). They hold
 * the roof edge that overlooks the street, see further, and raise their group.
 */
export function postLookouts(world: World): void {
  const map = world.map;
  if (!map.roofs || !map.roof || !map.roofs.length) return;
  const starts = new Map<number, Unit>();
  for (const unit of world.units) if (unit.kind === HOSTILE && unit.group && !starts.has(unit.group)) starts.set(unit.group, unit);
  const used = new Set<number>();
  const groups = [...starts.keys()].sort((a, b) => a - b);
  for (let gi = 0; gi < groups.length; gi++) {
    if (gi % LOOKOUT.every !== 0) continue;
    const group = groups[gi];
    const shooter = starts.get(group)!;
    const sx = tileOf(shooter.x);
    const sy = tileOf(shooter.y);
    let best = -1;
    let bd = LOOKOUT.reach * LOOKOUT.reach + 1;
    for (let y = Math.max(0, sy - LOOKOUT.reach); y <= Math.min(map.h - 1, sy + LOOKOUT.reach); y++) {
      for (let x = Math.max(0, sx - LOOKOUT.reach); x <= Math.min(map.w - 1, sx + LOOKOUT.reach); x++) {
        const i = y * map.w + x;
        const roof = map.roof[i];
        if (!roof || used.has(roof) || map.roofs[roof - 1].walk || map.roofs[roof - 1].height < LOOKOUT.minHeight) continue;
        const distanceSq = (x - sx) * (x - sx) + (y - sy) * (y - sy);
        if (distanceSq < bd) {
          bd = distanceSq;
          best = i;
        }
      }
    }
    if (best < 0) continue;
    const rid = map.roof[best];
    used.add(rid);
    const unit = makeUnit(world.nextId++, HOSTILE, tileCenter(best % map.w), tileCenter(Math.floor(best / map.w)));
    equipNextWeapon(world, unit);
    unit.weapon = LOOKOUT.weapon;
    unit.inv = [LOOKOUT.weapon];
    unit.group = group;
    unit.layer = rid;
    unit.post = 1;
    unit.postX = unit.x;
    unit.postY = unit.y;
    // face the squad's start: the street the roof overlooks
    const [fx, fy] = normalize(shooter.x - unit.x, shooter.y - unit.y);
    if (fx || fy) {
      unit.fx = fx;
      unit.fy = fy;
    }
    unit.maxSpeed = unit.speed = PACE.patrol;
    world.units.push(unit);
  }
}

/** Road crossings (tile centres) of the map. */
export function crossings(map: GameMap): [number, number][] {
  const out: [number, number][] = [];
  for (let y = ROAD_PERIOD; y < map.h - 8; y += ROAD_PERIOD) {
    for (let x = ROAD_PERIOD; x < map.w - 8; x += ROAD_PERIOD) {
      // a crossing swallowed by a park is no crossing
      if (isRoad(x + (ROAD_WIDTH >> 1), y + (ROAD_WIDTH >> 1), map)) out.push([x + (ROAD_WIDTH >> 1), y + (ROAD_WIDTH >> 1)]);
    }
  }
  return out;
}

export function allAgents(world: World): Unit[] {
  return world.units.filter((unit) => unit.kind === AGENT);
}
