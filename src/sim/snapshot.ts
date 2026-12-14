// Saving and checking runs: a hash of the whole world for determinism tests,
// snapshots to save and restore, and replays from a command log.

import { DEFAULT_STANCE } from '../content/combat.ts';
import { VEHICLE } from '../content/vehicles.ts';
import type { Command } from './commands.ts';
import { fullMags } from './loadout.ts';
import { generateMap, tileOf } from './map.ts';
import { Hasher } from './math.ts';
import { seedRng } from './rng.ts';
import { createWorld } from './spawning.ts';
import { step } from './tick.ts';
import { AGENT, CALM, CIVILIAN, type Unit } from './unit.ts';
import { PARKED, type Vehicle, applyCells, parkedFromMap, unstamp } from './vehicle.ts';
import { makeVision, packBits, unpackBits, updateVision } from './vision.ts';
import type { Dispatch, Drop, EmsCall, Heat, Incident, Mission, PoliceSquad, Warn, World, WorldOptions, Zone } from './worldState.ts';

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
