// Creating a world: the map, the squad, crowds, gangs, rooftop lookouts and
// police, all drawn from the seeded random stream so a seed always makes the
// same city.

import { AGENT_BUILDS } from '../content/agents.ts';
import { DEFAULT_STANCE, LOOKOUT, PACE } from '../content/combat.ts';
import { refreshVision } from './awareness.ts';
import { applyBuild, arm, fullMags } from './loadout.ts';
import { type GameMap, ROAD_PERIOD, ROAD_WIDTH, generateMap, isBlocked, isRoad, nearestWalkable, tileCenter, tileOf } from './map.ts';
import { ONE, dist, normalize } from './math.ts';
import { makeZones, setupMission } from './mission.ts';
import { nextInt, seedRng } from './rng.ts';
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

export function randomWalkableTile(w: World, cx: number, cy: number, radiusTiles: number): [number, number] | null {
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

export function addUnit(w: World, kind: number, x: number, y: number): Unit {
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

/** Place hostile squads of four at road crossings well away from the agents. */
export function spawnHostiles(w: World): void {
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
export function postLookouts(w: World): void {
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

/** Road crossings (tile centres) of the map. */
export function crossings(m: GameMap): [number, number][] {
  const out: [number, number][] = [];
  for (let y = ROAD_PERIOD; y < m.h - 8; y += ROAD_PERIOD) {
    for (let x = ROAD_PERIOD; x < m.w - 8; x += ROAD_PERIOD) {
      // a crossing swallowed by a park is no crossing
      if (isRoad(x + (ROAD_WIDTH >> 1), y + (ROAD_WIDTH >> 1), m)) out.push([x + (ROAD_WIDTH >> 1), y + (ROAD_WIDTH >> 1)]);
    }
  }
  return out;
}

export function agents(w: World): Unit[] {
  return w.units.filter((u) => u.kind === AGENT);
}

// ---------------------------------------------------------------- orders
