// Saving and checking runs: a hash of the whole world for determinism tests,
// snapshots to save and restore, and replays from a command log.

import { DEFAULT_STANCE } from '../content/combat.ts';
import { VEHICLE } from '../content/vehicles.ts';
import type { Command } from './commands.ts';
import { fullMags } from './loadout.ts';
import { tileOf } from './map.ts';
import { generateMap } from './mapGen.ts';
import { Hasher } from './math.ts';
import { seedRng } from './rng.ts';
import { createWorld } from './spawning.ts';
import { stepWorld } from './tick.ts';
import { AGENT, CALM, CIVILIAN, type Unit } from './unit.ts';
import { PARKED, type Vehicle, applyCells, parkedFromMap, unstamp } from './vehicle.ts';
import { makeVision, packBits, unpackBits, updateVision } from './vision.ts';
import type { Dispatch, Drop, EmsCall, Heat, Incident, Mission, PoliceSquad, Warn, World, WorldOptions, Zone } from './worldState.ts';

export function hashWorld(world: World): string {
  const h = new Hasher();
  h.int(world.tick);
  for (let i = 0; i < 4; i++) h.int(world.rng[i]);
  for (let i = 0; i < 4; i++) h.int(world.trng[i]);
  for (const heat of world.heat) {
    h.int(heat.group);
    h.int(heat.meter);
    h.int(heat.seen);
    h.int(heat.x);
    h.int(heat.y);
    h.int(heat.fed);
    h.int(heat.told ?? -1);
  }
  h.int(world.posture[0]);
  h.int(world.posture[1]);
  h.int(world.wantedPts);
  h.int(world.wantedLast);
  h.int(world.reinforceAt);
  h.int(world.wordAt);
  h.int(world.wordN);
  h.int(world.backups);
  h.int(world.backupAt);
  h.int(world.nextGang);
  for (const call of world.calls) {
    h.int(call.kind);
    h.int(call.target);
    h.int(call.x);
    h.int(call.y);
    h.int(call.state);
    h.int(call.due);
    h.int(call.car);
    h.int(call.work);
    h.int(call.since);
  }
  for (const warning of world.warns) {
    h.int(warning.group);
    h.int(warning.x);
    h.int(warning.y);
    h.int(warning.due);
    h.int(warning.hunt);
  }
  for (const zone of world.zones) {
    h.int(zone.group);
    h.int(zone.x);
    h.int(zone.y);
  }
  for (const car of world.vehicles) {
    h.int(car.id);
    h.int(car.x);
    h.int(car.y);
    h.int(car.fx);
    h.int(car.fy);
    h.int(car.mode);
    h.int(car.h);
    h.int(car.speed);
    h.int(car.ri);
    h.int(car.route.length);
    h.int(car.riders.length);
    for (const r of car.riders) h.int(r);
    h.int(car.cells.length);
    h.int(car.wait);
    h.int(car.past);
    h.int(car.foot);
    h.int(car.flee);
    h.int(car.hp);
    h.int(car.burn);
    h.int(car.wreck);
    h.int(car.wreckAt);
    h.int(car.by);
    h.int(car.role);
    h.int(car.group);
    h.int(car.unload);
  }
  for (const unit of world.units) {
    h.int(unit.id);
    h.int(unit.kind);
    h.int(unit.x);
    h.int(unit.y);
    h.int(unit.fx);
    h.int(unit.fy);
    h.int(unit.speed);
    h.int(unit.pathIdx);
    h.int(unit.path.length);
    h.int(unit.moving ? 1 : 0);
    h.int(unit.idle);
    h.int(unit.order);
    h.int(unit.arriveBy);
    h.int(unit.legs.length);
    for (const v of unit.legs) h.int(v);
    h.int(unit.hold);
    h.int(unit.loot.length);
    h.int(unit.job);
    h.int(unit.tended);
    h.int(unit.care);
    h.int(unit.careT);
    h.int(unit.gawk);
    h.int(unit.gawkAt);
    h.int(unit.mood);
    h.int(unit.react);
    h.int(unit.hp);
    h.int(unit.cooldown);
    h.int(unit.target);
    h.int(unit.focus);
    h.int(unit.stance);
    h.int(unit.alert);
    h.int(unit.weapon);
    h.int(unit.pickup);
    h.int(unit.inv.length);
    for (const k of unit.inv) {
      h.int(k);
      h.int(unit.ammo[k]);
    }
    h.int(unit.reloading);
    h.int(unit.wanted);
    h.int(unit.layer);
    h.int(unit.post);
    h.int(unit.build);
    h.int(unit.pace);
    h.int(unit.supp);
    h.int(unit.duty);
    h.int(unit.dutyX);
    h.int(unit.dutyY);
    h.int(unit.dutyR);
    h.int(unit.dutyLeg);
    h.int(unit.dutyT);
    h.int(unit.burst);
    h.int(unit.burstT);
    h.int(unit.ride);
    h.int(unit.board);
    h.int(unit.rail);
    h.int(unit.railOff);
    h.int(unit.railGoal);
  }
  h.int(world.squadHurtTick);
  for (const drop of world.drops) {
    h.int(drop.id);
    h.int(drop.weapon);
    h.int(drop.ammo);
    h.int(drop.x);
    h.int(drop.y);
  }
  for (const squad of world.squads) {
    h.int(squad.group);
    h.int(squad.until);
    h.int(squad.leaving);
  }
  for (const dispatch of world.dispatches) {
    h.int(dispatch.due);
    h.int(dispatch.x);
    h.int(dispatch.y);
  }
  const ms = world.mission;
  if (ms) {
    h.int(ms.target);
    h.int(ms.ex);
    h.int(ms.ey);
    h.int(ms.state);
    h.int(ms.endTick);
  }
  for (const incident of world.incidents) {
    h.int(incident.id);
    h.int(incident.kind);
    h.int(incident.x);
    h.int(incident.y);
    h.int(incident.seen);
    h.int(incident.heard);
  }
  let seen = 0;
  for (let i = 0; i < world.vision.seen.length; i++) seen += world.vision.seen[i];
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

export function snapshot(world: World): Snapshot {
  return JSON.parse(
    JSON.stringify({
      opts: world.opts,
      tick: world.tick,
      rng: Array.from(world.rng),
      units: world.units,
      nextId: world.nextId,
      incidents: world.incidents,
      nextIncident: world.nextIncident,
      nextOrder: world.nextOrder,
      seen: packBits(world.vision.seen),
      vis: packBits(world.vision.vis),
      squadHurtTick: world.squadHurtTick,
      drops: world.drops,
      nextDrop: world.nextDrop,
      squads: world.squads,
      dispatches: world.dispatches,
      nextGroup: world.nextGroup,
      mission: world.mission,
      log: world.log,
      queue: world.queue,
      vehicles: world.vehicles,
      nextVehicle: world.nextVehicle,
      trng: Array.from(world.trng),
      heat: world.heat,
      zones: world.zones,
      wantedPts: world.wantedPts,
      wantedLast: world.wantedLast,
      reinforceAt: world.reinforceAt,
      warns: world.warns,
      wordAt: world.wordAt,
      wordN: world.wordN,
      backups: world.backups,
      backupAt: world.backupAt,
      nextGang: world.nextGang,
      posture: world.posture,
      calls: world.calls,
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
  const world: World = {
    opts: c.opts,
    map,
    tick: c.tick,
    rng: Uint32Array.from(c.rng),
    units: c.units.map((other) => ({
      ...other,
      legs: other.legs ?? [],
      bestDist: other.bestDist ?? Infinity,
      mood: other.mood ?? CALM,
      react: other.react ?? 0,
      rx: other.rx ?? 0,
      ry: other.ry ?? 0,
      hp: other.hp ?? (other.kind === CIVILIAN ? 30 : 100),
      maxHp: other.maxHp ?? (other.kind === CIVILIAN ? 30 : 100),
      weapon: other.weapon ?? -1,
      cooldown: other.cooldown ?? 0,
      target: other.target ?? 0,
      focus: other.focus ?? 0,
      chasing: other.chasing ?? 0,
      stance: other.stance ?? DEFAULT_STANCE,
      alert: other.alert ?? 0,
      group: other.group ?? 0,
      lastX: other.lastX ?? 0,
      lastY: other.lastY ?? 0,
      alertTick: other.alertTick ?? 0,
      hurtTick: other.hurtTick ?? -1,
      burst: other.burst ?? 0,
      burstT: other.burstT ?? -1000,
      cover: other.cover ?? 0,
      inv: other.inv ?? ((other.weapon ?? -1) >= 0 ? [other.weapon] : []),
      pickup: other.pickup ?? 0,
      ammo: other.ammo ?? fullMags(),
      reloading: other.reloading ?? 0,
      busyTick: other.busyTick ?? -1000,
      wanted: other.wanted ?? -1,
      layer: other.layer ?? 0,
      post: other.post ?? 0,
      postX: other.postX ?? 0,
      postY: other.postY ?? 0,
      build: other.build ?? -1,
      pace: other.pace ?? 0,
      supp: other.supp ?? 0,
      duty: other.duty ?? 0,
      dutyX: other.dutyX ?? 0,
      dutyY: other.dutyY ?? 0,
      dutyR: other.dutyR ?? 0,
      dutyLeg: other.dutyLeg ?? 0,
      dutyT: other.dutyT ?? 0,
      ride: other.ride ?? 0,
      board: other.board ?? 0,
      rail: other.rail ?? 0,
      railOff: other.railOff ?? 0,
      railGoal: other.railGoal ?? 0,
      hold: other.hold ?? 0,
      loot: other.loot ?? [],
      job: other.job ?? 0,
      tended: other.tended ?? 0,
      care: other.care ?? 0,
      careT: other.careT ?? 0,
      gawk: other.gawk ?? 0,
      gawkAt: other.gawkAt ?? -100000,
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
  world.vehicles = parkedFromMap(world);
  if (c.vehicles) {
    // the fresh map has its generated cars stamped in; put back where they are now
    for (const car of world.vehicles) unstamp(world, car);
    world.vehicles = c.vehicles;
    for (const car of world.vehicles) {
      car.hp ??= VEHICLE.hp;
      car.burn ??= 0;
      car.wreck ??= 0;
      car.wreckAt ??= 0;
      car.by ??= 0;
      car.ram ??= 0;
      car.foot ??= 0;
      car.role ??= 0;
      car.group ??= 0;
      car.unload ??= 0;
    }
    world.nextVehicle = c.nextVehicle ?? world.vehicles.length + 1;
    for (const car of world.vehicles) if (car.mode === PARKED) applyCells(map, car.cells);
  }
  if (c.seen && c.vis) {
    unpackBits(c.seen, world.vision.seen);
    unpackBits(c.vis, world.vision.vis);
  } else {
    const viewers: number[] = [];
    for (const unit of world.units) if (unit.kind === AGENT) viewers.push(tileOf(unit.x), tileOf(unit.y));
    updateVision(map, world.vision, viewers);
  }
  return world;
}

export interface Replay {
  opts: Required<WorldOptions>;
  ticks: number;
  commands: Command[];
  hash: string;
}

export function makeReplay(world: World): Replay {
  return { opts: world.opts, ticks: world.tick, commands: world.log.slice(), hash: hashWorld(world) };
}

/** Re-run a replay from scratch and return the final world. */
export function runReplay(r: Replay): World {
  const world = createWorld(r.opts);
  world.queue = r.commands.map((command) => ({ ...command }));
  while (world.tick < r.ticks) stepWorld(world);
  return world;
}
