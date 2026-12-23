// SPDX-License-Identifier: Apache-2.0
// Saving and checking runs: a hash of the whole world for determinism tests,
// snapshots to save and restore, and replays from a command log.

import { DEFAULT_STANCE, LASSO, UNIT_TYPES } from '#theme/content/combat.ts';
import { CIV_HABITS } from '#theme/content/crowd.ts';
import { VEHICLE } from '#theme/content/vehicles.ts';
import { type Command, LEG } from './commands.ts';
import { fullMags } from './loadout.ts';
import { tileOf } from './map.ts';
import { generateMap } from './mapGen.ts';
import { Hasher } from './math.ts';
import { seedRng, STREAM_SALTS } from './rng.ts';
import { createWorld } from './spawning.ts';
import { type ThemeStamp, checkThemeStamp, themeStamp } from './theme.ts';
import { stepWorld } from './tick.ts';
import { AGENT, CALM, CIVILIAN, type Unit } from './unit.ts';
import { PARKED, type Vehicle, applyCells, parkedFromMap, unstamp } from './vehicle.ts';
import { type Fixture, applyFixture } from './fixtures.ts';
import { modeOf } from './mode.ts';
import { makeVision, packBits, unpackBits, updateVision } from './vision.ts';
import type { Cloud, Dispatch, Drop, EmsCall, Heat, Incident, Mission, PoliceSquad, Throw, Warn, World, WorldOptions, Zone } from './worldState.ts';

export function hashWorld(world: World): string {
  const hasher = new Hasher();
  hasher.int(world.tick);
  for (let i = 0; i < 4; i++) hasher.int(world.rng[i]);
  for (let i = 0; i < 4; i++) hasher.int(world.trng[i]);
  for (const heat of world.heat) {
    hasher.int(heat.group);
    hasher.int(heat.meter);
    hasher.int(heat.seen);
    hasher.int(heat.x);
    hasher.int(heat.y);
    hasher.int(heat.fed);
    hasher.int(heat.told ?? -1);
    hasher.int(heat.knownAt ?? -1);
  }
  hasher.int(world.posture[0]);
  hasher.int(world.posture[1]);
  hasher.int(world.wantedPts);
  hasher.int(world.wantedLast);
  hasher.int(world.reinforceAt);
  hasher.int(world.wordAt);
  hasher.int(world.wordN);
  hasher.int(world.backups);
  hasher.int(world.backupAt);
  hasher.int(world.nextGang);
  for (const call of world.calls) {
    hasher.int(call.kind);
    hasher.int(call.target);
    hasher.int(call.x);
    hasher.int(call.y);
    hasher.int(call.state);
    hasher.int(call.due);
    hasher.int(call.car);
    hasher.int(call.work);
    hasher.int(call.since);
  }
  for (const warning of world.warns) {
    hasher.int(warning.group);
    hasher.int(warning.x);
    hasher.int(warning.y);
    hasher.int(warning.due);
    hasher.int(warning.hunt);
  }
  for (const zone of world.zones) {
    hasher.int(zone.group);
    hasher.int(zone.x);
    hasher.int(zone.y);
  }
  for (const car of world.vehicles) {
    hasher.int(car.id);
    hasher.int(car.x);
    hasher.int(car.y);
    hasher.int(car.fx);
    hasher.int(car.fy);
    hasher.int(car.mode);
    hasher.int(car.heading);
    hasher.int(car.speed);
    hasher.int(car.steer ?? 0);
    hasher.int(car.gear ?? 1);
    hasher.int(car.turnPlan?.length ?? 0);
    for (const v of car.turnPlan ?? []) hasher.int(v);
    hasher.int(car.turnIdx ?? 0);
    hasher.int(car.turnAt ?? 0);
    hasher.int(car.turnRetry ?? 0);
    hasher.int(car.turnStall ?? 0);
    hasher.int(car.turnSkip ?? -1);
    hasher.int(car.ri);
    hasher.int(car.route.length);
    hasher.int(car.riders.length);
    for (const riderId of car.riders) hasher.int(riderId);
    hasher.int(car.cells.length);
    hasher.int(car.wait);
    hasher.int(car.past);
    hasher.int(car.foot);
    hasher.int(car.flee);
    hasher.int(car.hp);
    hasher.int(car.burn);
    hasher.int(car.wreck);
    hasher.int(car.wreckAt);
    hasher.int(car.by);
    hasher.int(car.role);
    hasher.int(car.group);
    hasher.int(car.unload);
  }
  for (const fixture of world.fixtures) {
    hasher.int(fixture.id);
    hasher.int(fixture.kind);
    hasher.int(fixture.x);
    hasher.int(fixture.y);
    hasher.int(fixture.cells.length);
    hasher.int(fixture.hp);
    hasher.int(fixture.wreck);
    hasher.int(fixture.by);
  }
  for (const unit of world.units) {
    hasher.int(unit.id);
    hasher.int(unit.kind);
    hasher.int(unit.x);
    hasher.int(unit.y);
    hasher.int(unit.fx);
    hasher.int(unit.fy);
    hasher.int(unit.speed);
    hasher.int(unit.nowSpeed);
    hasher.int(unit.turn);
    hasher.int(unit.turnX);
    hasher.int(unit.turnY);
    hasher.int(unit.pathIdx);
    hasher.int(unit.path.length);
    hasher.int(unit.moving ? 1 : 0);
    hasher.int(unit.idle);
    hasher.int(unit.order);
    hasher.int(unit.arriveBy);
    hasher.int(unit.legs.length);
    for (const value of unit.legs) hasher.int(value);
    hasher.int(unit.hold);
    hasher.int(unit.loot.length);
    hasher.int(unit.job);
    hasher.int(unit.ward);
    hasher.int(unit.follow);
    hasher.int(unit.tended);
    hasher.int(unit.care);
    hasher.int(unit.careT);
    hasher.int(unit.gawk);
    hasher.int(unit.gawkAt);
    hasher.int(unit.mood);
    hasher.int(unit.react);
    hasher.int(unit.hp);
    hasher.int(unit.cooldown);
    hasher.int(unit.target);
    hasher.int(unit.focus);
    hasher.int(unit.stance);
    hasher.int(unit.alert);
    hasher.int(unit.weapon);
    hasher.int(unit.pickup);
    hasher.int(unit.inv.length);
    for (const weapon of unit.inv) {
      hasher.int(weapon);
      hasher.int(unit.ammo[weapon]);
    }
    hasher.int(unit.reloading);
    hasher.int(unit.frags);
    hasher.int(unit.smokes);
    hasher.int(unit.flashes);
    hasher.int(unit.stickies);
    hasher.int(unit.charges);
    hasher.int(unit.lassos);
    hasher.int(unit.lassoAt);
    hasher.int(unit.lassoT);
    hasher.int(unit.lassoWait);
    hasher.int(unit.towing);
    hasher.int(unit.tether);
    hasher.int(unit.trips);
    hasher.int(unit.plant);
    hasher.int(unit.plantX);
    hasher.int(unit.plantY);
    hasher.int(unit.planting);
    hasher.int(unit.plantBackX);
    hasher.int(unit.plantBackY);
    hasher.int(unit.plantTimer);
    hasher.int(unit.plantLayer);
    hasher.int(unit.walking);
    hasher.int(unit.dazed);
    hasher.int(unit.climb);
    hasher.int(unit.climbTo);
    hasher.int(unit.perch);
    hasher.int(unit.perchAt);
    hasher.int(unit.tactic);
    hasher.int(unit.tacticSet);
    hasher.int(unit.bound);
    hasher.int(unit.bounds);
    hasher.int(unit.tacticAt);
    hasher.int(unit.tacticGoalX);
    hasher.int(unit.tacticGoalY);
    hasher.int(unit.plan);
    hasher.int(unit.wanted);
    hasher.int(unit.fired);
    hasher.int(unit.layer);
    hasher.int(unit.post);
    hasher.int(unit.build);
    hasher.int(unit.pace);
    hasher.int(unit.supp);
    hasher.int(unit.nerve);
    hasher.int(unit.outUntil);
    hasher.int(unit.outX);
    hasher.int(unit.outY);
    hasher.int(unit.routeX);
    hasher.int(unit.routeY);
    hasher.int(unit.picked);
    hasher.int(unit.duty);
    hasher.int(unit.dutyX);
    hasher.int(unit.dutyY);
    hasher.int(unit.dutyR);
    hasher.int(unit.dutyLeg);
    hasher.int(unit.dutyT);
    hasher.int(unit.burst);
    hasher.int(unit.burstT);
    hasher.int(unit.shotCarry);
    hasher.int(unit.hurtCarry);
    hasher.int(unit.carry);
    hasher.int(unit.raising);
    hasher.int(unit.raiseTo);
    hasher.int(unit.aimX);
    hasher.int(unit.aimY);
    hasher.int(unit.lookX);
    hasher.int(unit.lookY);
    hasher.int(unit.peekX);
    hasher.int(unit.peekY);
    hasher.int(unit.climbed);
    hasher.int(unit.ride);
    hasher.int(unit.board);
    hasher.int(unit.rail);
    hasher.int(unit.railOff);
    hasher.int(unit.railGoal);
  }
  hasher.int(world.squadHurtTick);
  hasher.int(world.nextThrow);
  for (const thrown of world.throws) {
    hasher.int(thrown.id);
    hasher.int(thrown.kind);
    hasher.int(thrown.by);
    hasher.int(thrown.x);
    hasher.int(thrown.y);
    hasher.int(thrown.goes);
    hasher.int(thrown.touch);
    hasher.int(thrown.on);
    hasher.int(thrown.car);
    hasher.int(thrown.wall);
    hasher.int(thrown.bankT);
    hasher.int(thrown.under);
    hasher.int(thrown.reach);
    hasher.int(thrown.layer);
    hasher.int(thrown.path.length);
  }
  for (const cloud of world.clouds) {
    hasher.int(cloud.x);
    hasher.int(cloud.y);
    hasher.int(cloud.until);
  }
  for (const drop of world.drops) {
    hasher.int(drop.id);
    hasher.int(drop.weapon);
    hasher.int(drop.ammo);
    // kit only (weapons hash as they always have)
    if ((drop.kit ?? -1) >= 0) {
      hasher.int(drop.kit!);
      hasher.int(drop.count ?? 0);
    }
    hasher.int(drop.x);
    hasher.int(drop.y);
  }
  for (const squad of world.squads) {
    hasher.int(squad.group);
    hasher.int(squad.until);
    hasher.int(squad.leaving);
  }
  for (const dispatch of world.dispatches) {
    hasher.int(dispatch.due);
    hasher.int(dispatch.x);
    hasher.int(dispatch.y);
  }
  modeOf(world).hash?.(world, hasher);
  const ms = world.mission;
  if (ms) {
    hasher.int(ms.kind);
    hasher.int(ms.target);
    hasher.int(ms.ward);
    hasher.int(ms.car);
    hasher.int(ms.fixture);
    hasher.int(ms.ex);
    hasher.int(ms.ey);
    hasher.int(ms.state);
    hasher.int(ms.endTick);
  }
  for (const incident of world.incidents) {
    hasher.int(incident.id);
    hasher.int(incident.kind);
    hasher.int(incident.x);
    hasher.int(incident.y);
    hasher.int(incident.seen);
    hasher.int(incident.heard);
  }
  let seen = 0;
  for (let i = 0; i < world.vision.seen.length; i++) seen += world.vision.seen[i];
  hasher.int(seen);
  return hasher.hex();
}

/** Route legs saved with `from` numbers each, padded out (or cut) to LEG. */
function restride(legs: number[], from: number): number[] {
  if (from === LEG) return legs;
  const out: number[] = [];
  for (let at = 0; at + from <= legs.length; at += from) for (let i = 0; i < LEG; i++) out.push(i < from ? legs[at + i] : 0);
  return out;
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
  fixtures?: Fixture[];
  modeData?: unknown;
  nextFixture?: number;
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
  throws?: Throw[];
  /** Numbers per route leg (LEG) when saved: saves from before the run flag have 4. */
  legStride?: number;
  clouds?: Cloud[];
  nextThrow?: number;
  /** The theme the run was saved under (left out by saves from before themes). */
  theme?: ThemeStamp;
}

export function snapshot(world: World): Snapshot {
  return JSON.parse(
    JSON.stringify({
      theme: themeStamp(),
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
      fixtures: world.fixtures,
      modeData: world.modeData,
      nextFixture: world.nextFixture,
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
      throws: world.throws,
      legStride: LEG,
      clouds: world.clouds,
      nextThrow: world.nextThrow,
    }),
  );
}

export function restore(snapshot: Snapshot): World {
  checkThemeStamp(snapshot.theme, 'This save');
  const copy: Snapshot = JSON.parse(JSON.stringify(snapshot));
  const size = copy.opts.size ?? 128;
  copy.opts.rail ??= false;
  const map = generateMap(copy.opts.seed, size, size, { rail: copy.opts.rail });
  copy.opts.size = size;
  copy.opts.police ??= false;
  copy.opts.dispatch ??= true;
  copy.opts.mission ??= false;
  copy.opts.missionKind ??= 0;
  copy.opts.sabotage ??= -1;
  // saves from before game modes: the real-time mode
  copy.opts.mode ??= 'realtime';
  // a mission from before mission kinds: eliminate
  if (copy.mission) {
    copy.mission.kind ??= 0;
    copy.mission.ward ??= 0;
    copy.mission.car ??= 0;
    copy.mission.fixture ??= 0;
  }
  copy.opts.level ??= 0;
  const world: World = {
    opts: copy.opts,
    map,
    tick: copy.tick,
    rng: Uint32Array.from(copy.rng),
    units: copy.units.map((other) => ({
      ...other,
      legs: restride(other.legs ?? [], copy.legStride ?? 4),
      bestDist: other.bestDist ?? Infinity,
      mood: other.mood ?? CALM,
      react: other.react ?? 0,
      rx: other.rx ?? 0,
      ry: other.ry ?? 0,
      hp: other.hp ?? (other.kind === CIVILIAN ? 30 : 100),
      maxHp: other.maxHp ?? (other.kind === CIVILIAN ? CIV_HABITS.hp : UNIT_TYPES[0].hp),
      weapon: other.weapon ?? -1,
      cooldown: other.cooldown ?? 0,
      target: other.target ?? 0,
      focus: other.focus ?? 0,
      chasing: other.chasing ?? 0,
      stance: other.stance ?? DEFAULT_STANCE,
      alert: other.alert ?? 0,
      nowSpeed: other.nowSpeed ?? 0,
      turn: other.turn ?? 0,
      turnX: other.turnX ?? 0,
      turnY: other.turnY ?? 0,
      group: other.group ?? 0,
      lastX: other.lastX ?? 0,
      lastY: other.lastY ?? 0,
      alertTick: other.alertTick ?? 0,
      hurtTick: other.hurtTick ?? -1,
      burst: other.burst ?? 0,
      burstT: other.burstT ?? -1000,
      shotCarry: other.shotCarry ?? 0,
      hurtCarry: other.hurtCarry ?? 0,
      carry: other.carry ?? 2,
      raising: other.raising ?? 0,
      raiseTo: other.raiseTo ?? 0,
      aimX: other.aimX ?? other.fx ?? 0,
      aimY: other.aimY ?? other.fy ?? -1024,
      lookX: other.lookX ?? 0,
      lookY: other.lookY ?? 0,
      peekX: other.peekX ?? 0,
      peekY: other.peekY ?? 0,
      climbed: other.climbed ?? 0,
      cover: other.cover ?? 0,
      inv: other.inv ?? ((other.weapon ?? -1) >= 0 ? [other.weapon] : []),
      pickup: other.pickup ?? 0,
      ammo: other.ammo ?? fullMags(),
      reloading: other.reloading ?? 0,
      frags: other.frags ?? 0,
      smokes: other.smokes ?? 0,
      flashes: other.flashes ?? 0,
      stickies: other.stickies ?? 0,
      charges: other.charges ?? 0,
      lassos: other.lassos ?? (other.kind === AGENT ? LASSO.agent : 0),
      lassoAt: other.lassoAt ?? 0,
      lassoT: other.lassoT ?? 0,
      lassoWait: other.lassoWait ?? 0,
      towing: other.towing ?? 0,
      tether: other.tether ?? 0,
      trips: other.trips ?? 0,
      plant: other.plant ?? 0,
      plantX: other.plantX ?? 0,
      plantY: other.plantY ?? 0,
      planting: other.planting ?? 0,
      plantBackX: other.plantBackX ?? -1,
      plantBackY: other.plantBackY ?? -1,
      plantTimer: other.plantTimer ?? 0,
      plantLayer: other.plantLayer ?? 0,
      walking: other.walking ?? 0,
      dazed: other.dazed ?? 0,
      // older saves counted climb ticks down another way: drop that climb
      climb: other.climbTo === undefined ? 0 : (other.climb ?? 0),
      climbTo: other.climbTo ?? 0,
      perch: other.perch ?? 0,
      perchAt: other.perchAt ?? 0,
      tactic: other.tactic ?? 0,
      tacticSet: other.tacticSet ?? 0,
      bound: other.bound ?? 0,
      bounds: other.bounds ?? 0,
      tacticAt: other.tacticAt ?? -1,
      tacticGoalX: other.tacticGoalX ?? -1,
      tacticGoalY: other.tacticGoalY ?? -1,
      plan: other.plan ?? 0,
      busyTick: other.busyTick ?? -1000,
      wanted: other.wanted ?? -1,
      fired: other.fired ?? other.wanted ?? -1,
      layer: other.layer ?? 0,
      post: other.post ?? 0,
      // units saved before agents had a post hold 0, 0: unset (see setPost)
      postX: other.post ? (other.postX ?? 0) : other.postX || -1,
      postY: other.post ? (other.postY ?? 0) : other.postY || -1,
      build: other.build ?? -1,
      pace: other.pace ?? 0,
      supp: other.supp ?? 0,
      nerve: other.nerve ?? (other.kind === AGENT ? 50 : -1),
      outUntil: other.outUntil ?? 0,
      outX: other.outX ?? 0,
      outY: other.outY ?? 0,
      routeX: other.routeX ?? other.x,
      routeY: other.routeY ?? other.y,
      picked: other.picked ?? 0,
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
      ward: other.ward ?? 0,
      follow: other.follow ?? 0,
      tended: other.tended ?? 0,
      care: other.care ?? 0,
      careT: other.careT ?? 0,
      gawk: other.gawk ?? 0,
      gawkAt: other.gawkAt ?? -100000,
    })),
    nextId: copy.nextId,
    incidents: copy.incidents,
    nextIncident: copy.nextIncident,
    nextOrder: copy.nextOrder,
    vision: makeVision(map),
    shots: [],
    zaps: [],
    squadHurtTick: copy.squadHurtTick ?? -1,
    drops: copy.drops ?? [],
    nextDrop: copy.nextDrop ?? 1,
    squads: copy.squads ?? [],
    dispatches: copy.dispatches ?? [],
    nextGroup: copy.nextGroup ?? 1000,
    mission: copy.mission ?? null,
    log: copy.log,
    queue: copy.queue,
    stats: { pathsThisTick: 0, pathsTotal: 0 },
    vehicles: [],
    nextVehicle: 1,
    modeData: copy.modeData ?? null,
    fixtures: copy.fixtures ?? [],
    nextFixture: copy.nextFixture ?? 1,
    trng: copy.trng ? Uint32Array.from(copy.trng) : seedRng((copy.opts.seed ^ STREAM_SALTS.traffic) >>> 0),
    heat: copy.heat ?? [],
    zones: copy.zones ?? [],
    wantedPts: copy.wantedPts ?? 0,
    wantedLast: copy.wantedLast ?? -100000,
    reinforceAt: copy.reinforceAt ?? 0,
    warns: copy.warns ?? [],
    wordAt: copy.wordAt ?? -100000,
    wordN: copy.wordN ?? 0,
    backups: copy.backups ?? 0,
    backupAt: copy.backupAt ?? 0,
    nextGang: copy.nextGang ?? 901,
    posture: copy.posture ? [...copy.posture] : [1, 1],
    calls: copy.calls ?? [],
    throws: (copy.throws ?? []).map((thrown) => ({ ...thrown, on: thrown.on ?? 0, car: thrown.car ?? 0, ox: thrown.ox ?? 0, oy: thrown.oy ?? 0, wall: thrown.wall ?? 0, bankX: thrown.bankX ?? 0, bankY: thrown.bankY ?? 0, bankT: thrown.bankT ?? -1, path: [...(thrown.path ?? [])], under: thrown.under ?? 0, reach: thrown.reach ?? 0, layer: thrown.layer ?? 0 })),
    clouds: copy.clouds ?? [],
    nextThrow: copy.nextThrow ?? 1,
  };
  copy.opts.traffic ??= 0;
  copy.opts.arrivals ??= false;
  copy.opts.ems ??= false;
  copy.opts.hideouts ??= 0;
  copy.opts.autoPickup ??= true;
  world.vehicles = parkedFromMap(world);
  if (copy.vehicles) {
    // the fresh map has its generated cars stamped in; put back where they are now
    for (const car of world.vehicles) unstamp(world, car);
    world.vehicles = copy.vehicles;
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
    world.nextVehicle = copy.nextVehicle ?? world.vehicles.length + 1;
    for (const car of world.vehicles) if (car.mode === PARKED) applyCells(map, car.cells);
  }
  for (const fixture of world.fixtures) applyFixture(world, fixture);
  if (copy.seen && copy.vis) {
    unpackBits(copy.seen, world.vision.seen);
    unpackBits(copy.vis, world.vision.vis);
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
  /** The theme the replay was recorded under (left out by replays from before themes). */
  theme?: ThemeStamp;
}

export function makeReplay(world: World): Replay {
  return { theme: themeStamp(), opts: world.opts, ticks: world.tick, commands: world.log.slice(), hash: hashWorld(world) };
}

/** Re-run a replay from scratch and return the final world. */
export function runReplay(replay: Replay): World {
  checkThemeStamp(replay.theme, 'This replay');
  const world = createWorld(replay.opts);
  world.queue = replay.commands.map((command) => ({ ...command }));
  while (world.tick < replay.ticks) stepWorld(world);
  return world;
}
