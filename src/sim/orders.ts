// SPDX-License-Identifier: Apache-2.0
// Orders: turning each issued command into changes to the world (move, hold,
// attack, duty, loot, stance, grenades, placing test units) and the issue() entry point
// that logs every command for replay.

import { modeOf } from './mode.ts';
import { offLimits } from './lineOfFire.ts';
import { orderLasso, orderRelease } from './lasso.ts';
import { DUTY, DUTY_RING, PICKUP_REACH } from '#theme/content/combat.ts';
import { PAINT_POLICE, PLACED_CAR_FROM, VEHICLE } from '#theme/content/vehicles.ts';
import { addEvent } from './civilians.ts';
import type { Command, DutyCmd, HoldCmd, LootCmd, PerchCmd, PlaceCmd } from './commands.ts';
import { crewCar } from './emergency.ts';
import { chasePoint } from './gangs.ts';
import { callOffPlant, detonate, orderPlant, orderThrow, restock } from './grenades.ts';
import { canHit } from './lineOfFire.ts';
import { canTake, setStance, takeDrop } from './loadout.ts';
import { TILE, escapeAt, nearestWalkable, tileCenter, tileOf } from './map.ts';
import { dist, idiv } from './math.ts';
import { applyMove, hurry, routeUnit, setPace, ticksToArrive } from './movement.ts';
import { applyBoard, applyEnter, applyExit, boardSquad, driveCars, stopHere } from './riding.ts';
import { nextInt } from './rng.ts';
import { addUnit, unitById } from './spawning.ts';
import { applyTakeCover } from './tactics.ts';
import { trainState } from './transit.ts';
import { AGENT, CIVILIAN, DUTY_FIRE, DUTY_GUARD, DUTY_PATROL, HOSTILE, POLICE, setPost, type Unit } from './unit.ts';
import { PARKED, TRAFFIC, arrivalCar, placeCar, unstamp, vehicleById, CAR_ORDINARY, CAR_POLICE } from './vehicle.ts';
import { type Drop, FLASHBANG, FRAG, SMOKE_GRENADE, STICKY_BOMB, type World } from './worldState.ts';
export { PLACED_CAR_FROM };

export function applyCommand(world: World, command: Command): void {
  // any new order on foot calls off going to plant a charge (a new plant
  // order picks its planter afresh)
  if (command.t === 'move' || command.t === 'attack' || command.t === 'pickup' || command.t === 'duty' || command.t === 'loot' || command.t === 'stop' || command.t === 'plant' || command.t === 'cover')
    for (const id of command.ids) {
      const unit = unitById(world, id);
      if (unit && unit.plant) callOffPlant(unit);
    }
  // any new order on foot calls off a walk to a car
  if (command.t === 'move' || command.t === 'attack' || command.t === 'pickup' || command.t === 'duty' || command.t === 'loot' || command.t === 'cover')
    for (const id of command.ids) {
      const unit = unitById(world, id);
      if (unit && !unit.ride) {
        unit.board = 0;
        unit.rail = 0;
      }
      // any new order calls off a fetch and the rest of a pick-up list
      if (unit) {
        unit.loot = [];
        unit.pickup = 0;
        unit.perch = 0;
      }
    }
  // any other order on foot calls off a squad tactic (a new one starts afresh)
  if (command.t === 'move' || command.t === 'attack' || command.t === 'pickup' || command.t === 'duty' || command.t === 'loot' || command.t === 'stop' || command.t === 'plant' || command.t === 'enter' || command.t === 'board' || command.t === 'perch')
    for (const id of command.ids) {
      const unit = unitById(world, id);
      if (unit && unit.tactic) {
        unit.tactic = 0;
        unit.tacticSet = 0;
        unit.bound = 0;
        unit.bounds = 0;
        unit.tacticAt = world.tick;
        unit.tacticGoalX = unit.tacticGoalY = -1;
      }
    }
  // and a squad plan (the player's own order, a tactic or take cover included,
  // takes that unit out of it; a plan's own steps call tactics directly)
  if (command.t === 'move' || command.t === 'attack' || command.t === 'pickup' || command.t === 'duty' || command.t === 'loot' || command.t === 'stop' || command.t === 'plant' || command.t === 'enter' || command.t === 'board' || command.t === 'perch' || command.t === 'cover')
    for (const id of command.ids) {
      const unit = unitById(world, id);
      if (unit) unit.plan = 0;
    }
  switch (command.t) {
    case 'perch':
      applyPerch(world, command);
      break;
    case 'move': {
      const foot = driveCars(world, command.ids, command.x, command.y);
      if (foot.length === command.ids.length) applyMove(world, command);
      else if (foot.length) applyMove(world, { ...command, ids: foot });
      break;
    }
    case 'enter':
      applyEnter(world, command);
      break;
    case 'board':
      applyBoard(world, command);
      break;
    case 'exit':
      applyExit(world, command);
      break;
    case 'stop':
      for (const id of command.ids) {
        const unit = unitById(world, id);
        if (!unit) continue;
        unit.board = 0;
        unit.rail = 0;
        if (unit.ride) {
          const car = vehicleById(world, unit.ride);
          if (car) {
            car.route = [];
            car.ri = 0;
          }
          continue;
        }
        unit.path = [];
        unit.legs = [];
        unit.moving = false;
        unit.perch = 0;
        unit.order = 0;
        unit.pace = 0;
        unit.duty = 0;
        // Stop ends every standing order: the attack order and the whole
        // pick-up list, not just the current leg of it
        unit.focus = 0;
        unit.chasing = 0;
        unit.pickup = 0;
        unit.loot = [];
        unit.goalX = unit.x;
        unit.goalY = unit.y;
        unit.goalFx = 0;
        unit.goalFy = 0;
        setPost(unit, unit.x, unit.y);
      }
      break;
    case 'spawn':
      addUnit(world, command.kind, command.x, command.y);
      break;
    case 'throw':
      if (command.kind === FRAG || command.kind === SMOKE_GRENADE || command.kind === FLASHBANG || command.kind === STICKY_BOMB) orderThrow(world, command.ids, command.kind, command.x, command.y);
      break;
    case 'plant':
      if (command.mode === 1 || command.mode === 2 || command.mode === 3) orderPlant(world, command.ids, command.mode, command.x, command.y, command.mode === 3 ? (command.reach ?? 0) : (command.timer ?? 0), command.layer ?? 0);
      break;
    case 'detonate':
      detonate(world);
      break;
    case 'mode':
      // the game mode's own commands (mode.ts)
      modeOf(world).command?.(world, command);
      break;
    case 'lasso':
      orderLasso(world, command.ids, command.target);
      break;
    case 'release':
      orderRelease(world, command.ids);
      break;
    case 'restock':
      restock(world);
      break;
    case 'place':
      applyPlace(world, command);
      break;
    case 'posture':
      if ((command.side === 0 || command.side === 1) && command.level >= 0 && command.level <= 2) world.posture[command.side] = command.level;
      break;
    case 'clear':
      applyClear(world, command.what);
      break;
    case 'event':
      addEvent(world, command.kind, command.x, command.y);
      break;
    case 'nerve':
      for (const id of command.ids) {
        const unit = unitById(world, id);
        if (unit && unit.kind === AGENT) unit.nerve = Math.max(0, Math.min(100, Math.floor(command.nerve)));
      }
      break;
    case 'pace':
      setPace(world, command.ids, command.walk);
      break;
    case 'cover':
      applyTakeCover(world, command);
      break;
    case 'hurry':
      hurry(world, command.ids);
      break;
    case 'stance':
      for (const id of command.ids) {
        const unit = unitById(world, id);
        if (unit && unit.kind === AGENT) setStance(unit, command.stance);
      }
      break;
    case 'pickup': {
      const drop = world.drops.find((x) => x.id === command.drop);
      if (!drop) break;
      let best: Unit | null = null;
      let bd = Infinity;
      for (const id of command.ids) {
        const unit = unitById(world, id);
        if (!unit || unit.kind !== AGENT || unit.hp <= 0 || !canTake(unit, drop)) continue;
        const dd = dist(unit.x, unit.y, drop.x, drop.y);
        if (dd < bd) {
          best = unit;
          bd = dd;
        }
      }
      if (!best) break;
      fetchDrop(world, best, drop);
      break;
    }
    case 'attack': {
      const target = unitById(world, command.target);
      if (!target || target.hp <= 0 || (target.kind !== HOSTILE && target.kind !== POLICE)) break;
      // no order makes someone off limits a target (a captive, the one to take alive)
      if (command.ids.some((id) => { const unit = unitById(world, id); return !!unit && offLimits(world, unit, target); })) break;
      let slowest = 0;
      if (command.ids.length > 1)
        for (const id of command.ids) {
          const unit = unitById(world, id);
          if (unit && unit.kind === AGENT && unit.hp > 0 && (!slowest || unit.maxSpeed < slowest)) slowest = unit.maxSpeed;
        }
      for (const id of command.ids) {
        const unit = unitById(world, id);
        if (!unit || unit.kind !== AGENT || unit.hp <= 0) continue;
        unit.focus = target.id;
        unit.target = target.id;
        unit.duty = 0;
        unit.legs = [];
        unit.pace = slowest;
        if (!canHit(world, unit, target)) chasePoint(world, unit, target.x, target.y);
        else stopHere(unit);
      }
      break;
    }
    case 'hold':
      applyHold(world, command);
      break;
    case 'loot':
      applyLoot(world, command);
      break;
    case 'duty':
      applyDuty(world, command);
      break;
  }
}

/** A placed squad's nerve: the one the command gives, kept to 0-100, or -1 (their side's). */
function placedNerve(cmd: PlaceCmd): number {
  return cmd.nerve === undefined || cmd.nerve < 0 ? -1 : Math.max(0, Math.min(100, Math.floor(cmd.nerve)));
}

export function applyPlace(world: World, cmd: PlaceCmd): void {
  const max = world.map.w * TILE - 1;
  const may = world.map.h * TILE - 1;
  const x = Math.max(0, Math.min(max, cmd.x));
  const y = Math.max(0, Math.min(may, cmd.y));
  if (cmd.what === 'car') {
    placeCar(world, x, y);
    return;
  }
  if (cmd.what === 'copcar') {
    // a patrol car with a squad aboard drives in from down the street and
    // lets them out here; like a placed squad, they stay until cleared
    const car = arrivalCar(world, x, y, PLACED_CAR_FROM, CAR_POLICE, PAINT_POLICE);
    if (!car) return;
    const group = world.nextGroup++;
    for (const unit of crewCar(world, car, POLICE, Math.max(1, Math.min(VEHICLE.seats, cmd.n ?? 4)), group)) unit.nerve = placedNerve(cmd);
    world.squads.push({ group, x, y, until: 0x3fffffff, exitX: car.x, exitY: car.y, leaving: 0 });
    return;
  }
  if (cmd.what === 'civ') {
    const count = Math.max(1, Math.min(20, cmd.n ?? 5));
    for (let i = 0; i < count; i++) addUnit(world, CIVILIAN, x + nextInt(world.rng, 6001) - 3000, y + nextInt(world.rng, 6001) - 3000);
    return;
  }
  const squadSize = Math.max(1, Math.min(8, cmd.n ?? 4));
  let group: number;
  if (cmd.what === 'gang') {
    group = 1;
    for (const unit of world.units) if (unit.kind === HOSTILE && unit.group < 900 && unit.group >= group) group = unit.group + 1;
    if (world.mission && world.mission.group >= group) group = world.mission.group + 1;
    if (group >= 900) return;
  } else group = world.nextGroup++;
  const kind = cmd.what === 'gang' ? HOSTILE : POLICE;
  if (cmd.train === 0 || cmd.train === 1) {
    // aboard a train, off at its next stop and staying on that platform
    const train = trainState(world.map, cmd.train, world.tick);
    const station = !train ? -1 : train.stop >= 0 ? train.stop : (train.ahead[0] ?? -1);
    if (station < 0) return;
    const door = world.map.rail!.stations[station].door;
    const sx = tileCenter(door % world.map.w);
    const sy = tileCenter(Math.floor(door / world.map.w));
    for (const unit of boardSquad(world, kind, squadSize, group, cmd.train, station, sx, sy, false)) {
      unit.idle = 40 + nextInt(world.rng, 200);
      unit.nerve = placedNerve(cmd);
    }
    if (kind === POLICE) world.squads.push({ group, x: sx, y: sy, until: 0x3fffffff, exitX: sx, exitY: sy, leaving: 0 });
    return;
  }
  for (let index = 0; index < squadSize; index++) {
    const unit = addUnit(world, kind, x + ((index & 1) * 2 - 1) * 900 + (index >> 2) * 1000, y + (((index >> 1) & 1) * 2 - 1) * 900);
    unit.group = group;
    unit.idle = 40 + nextInt(world.rng, 200);
    unit.nerve = placedNerve(cmd);
  }
  // a squad placed by hand stays until it's cleared
  if (kind === POLICE) world.squads.push({ group, x, y, until: 0x3fffffff, exitX: x, exitY: y, leaving: 0 });
}

export function applyClear(world: World, what: string): void {
  if (what === 'car') {
    // cars driving the streets with nobody aboard; parked and burnt-out cars stay
    world.vehicles = world.vehicles.filter((otherCar) => otherCar.mode !== TRAFFIC || otherCar.role !== CAR_ORDINARY || otherCar.riders.length > 0);
    return;
  }
  const kind = what === 'gang' ? HOSTILE : what === 'police' ? POLICE : what === 'civ' ? CIVILIAN : -1;
  if (kind < 0) return;
  if (kind === POLICE) {
    // police cars go too, with anyone still aboard
    for (const car of world.vehicles) if (car.role === CAR_POLICE && !car.wreck && !car.burn && car.mode === PARKED) unstamp(world, car);
    world.vehicles = world.vehicles.filter((otherCar) => otherCar.role !== CAR_POLICE || !!otherCar.wreck || !!otherCar.burn);
    world.units = world.units.filter((other) => other.kind !== POLICE);
  } else world.units = world.units.filter((other) => other.kind !== kind || other.ride > 0);
  if (kind === POLICE) {
    world.dispatches = [];
    world.squads = world.squads.filter((squad) => world.units.some((other) => other.kind === POLICE && other.group === squad.group));
  }
  for (const unit of world.units) {
    if (unit.target && !unitById(world, unit.target)) unit.target = 0;
    if (unit.focus && !unitById(world, unit.focus)) unit.focus = 0;
  }
}

/** Ring directions, length 1000, a quarter-turn apart in eighths. */
export const RING = [
  [1000, 0], [707, 707], [0, 1000], [-707, 707],
  [-1000, 0], [-707, -707], [0, -1000], [707, -707],
];

/** A walkable street-level point near (x, y) plus ring direction index, scaled to radius. */
export function ringPoint(world: World, x: number, y: number, index: number, radius: number): [number, number] {
  const [dx, dy] = RING[index & 7];
  const px = Math.max(0, Math.min(world.map.w * TILE - 1, x + idiv(dx * radius, 1000)));
  const py = Math.max(0, Math.min(world.map.h * TILE - 1, y + idiv(dy * radius, 1000)));
  const [tx, ty] = nearestWalkable(world.map, tileOf(px), tileOf(py));
  return [tileCenter(tx), tileCenter(ty)];
}

export function applyDuty(world: World, cmd: DutyCmd): void {
  const units: Unit[] = [];
  for (const id of cmd.ids) {
    const unit = unitById(world, id);
    if (unit && unit.kind === AGENT && unit.hp > 0) units.push(unit);
  }
  const count = units.length;
  units.forEach((other, i) => {
    other.focus = 0;
    other.pickup = 0;
    other.pace = 0;
    other.legs = [];
    other.chasing = 0;
    other.duty = cmd.duty;
    other.dutyT = -1000;
    if (cmd.duty === DUTY_FIRE) {
      other.dutyX = cmd.x;
      other.dutyY = cmd.y;
      other.dutyR = cmd.r || DUTY.fireRadius;
      // hold where you stand; dutyThink closes in only if the spot is out of reach
      stopHere(other);
    } else if (cmd.duty === DUTY_GUARD) {
      // the first holds the spot, the rest stand round it
      const [px, py] = i === 0 ? ringPoint(world, cmd.x, cmd.y, 0, 0) : ringPoint(world, cmd.x, cmd.y, i - 1, DUTY_RING);
      other.dutyX = px;
      other.dutyY = py;
      other.dutyR = cmd.r || DUTY.guardRadius;
      chasePoint(world, other, px, py);
      other.chasing = 0;
    } else if (cmd.duty === DUTY_PATROL) {
      other.dutyX = cmd.x;
      other.dutyY = cmd.y;
      other.dutyR = cmd.r || DUTY.patrolRadius;
      // spread out round the ring
      other.dutyLeg = idiv(i * 8, Math.max(1, count));
      const [px, py] = ringPoint(world, cmd.x, cmd.y, other.dutyLeg, other.dutyR);
      chasePoint(world, other, px, py);
      other.chasing = 0;
    } else other.duty = 0;
  });
}

/** Apply a command now (between ticks) and log it against the current tick. */
/** Send the agent nearest the first listed weapon to fetch them all in turn. */
export function applyLoot(world: World, cmd: LootCmd): void {
  const list = cmd.drops.filter((id) => world.drops.some((drop) => drop.id === id));
  if (!list.length) return;
  const d0 = world.drops.find((drop) => drop.id === list[0])!;
  let best: Unit | null = null;
  let bd = Infinity;
  for (const id of cmd.ids) {
    const unit = unitById(world, id);
    if (!unit || unit.kind !== AGENT || unit.hp <= 0 || unit.ride) continue;
    const dd = dist(unit.x, unit.y, d0.x, d0.y);
    if (dd < bd) {
      best = unit;
      bd = dd;
    }
  }
  if (!best) return;
  best.loot = list.slice(1);
  fetchDrop(world, best, d0);
}

export function fetchDrop(world: World, unit: Unit, drop: Drop): void {
  unit.pickup = drop.id;
  unit.focus = 0;
  unit.duty = 0;
  unit.legs = [];
  chasePoint(world, unit, drop.x, drop.y);
  unit.chasing = 0;
}

/** After a fetch: on to the next weapon on the list it can still carry. */
export function nextLoot(world: World, unit: Unit): void {
  while (unit.loot.length) {
    const id = unit.loot.shift()!;
    const drop = world.drops.find((x) => x.id === id);
    if (!drop || !canTake(unit, drop)) continue;
    if (dist(unit.x, unit.y, drop.x, drop.y) <= PICKUP_REACH) {
      takeDrop(world, unit, drop);
      continue;
    }
    fetchDrop(world, unit, drop);
    return;
  }
}

/** Agents to a fire escape's platform: one already on that escape climbs
 *  there from where it is; others walk to its landing (on the roof's level if
 *  they're up there, else the ground) and climb on from there (startPerch). */
export function applyPerch(world: World, cmd: PerchCmd): void {
  const map = world.map;
  const escape = escapeAt(map, cmd.landing);
  if (!escape || !map.stair || cmd.stop < 1 || cmd.stop >= escape.stops.length - 1) return;
  const layer = map.stair[cmd.landing];
  const lx = cmd.landing % map.w;
  const ly = (cmd.landing - lx) / map.w;
  for (const id of cmd.ids) {
    const unit = unitById(world, id);
    if (!unit || unit.kind !== AGENT || unit.hp <= 0 || unit.ride) continue;
    unit.board = 0;
    unit.rail = 0;
    unit.loot = [];
    unit.pickup = 0;
    unit.focus = 0;
    unit.duty = 0;
    unit.chasing = 0;
    unit.pace = 0;
    if (unit.plant) callOffPlant(unit);
    // its post is the landing: done fighting, it comes back to the escape
    setPost(unit, tileCenter(lx), tileCenter(ly));
    if (unit.climb > 0 && tileOf(unit.x) === lx && tileOf(unit.y) === ly) {
      unit.climbTo = escape.at[cmd.stop] + 1;
      unit.layer = layer;
      unit.path = [];
      unit.legs = [];
      unit.moving = false;
      unit.perch = 0;
      continue;
    }
    if (!routeUnit(world, unit, tileCenter(lx), tileCenter(ly), unit.layer === layer ? layer : 0)) continue;
    unit.perch = cmd.stop + 1;
    unit.perchAt = cmd.landing;
  }
}

export function applyHold(world: World, cmd: HoldCmd): void {
  const released: Unit[] = [];
  for (const id of cmd.ids) {
    const other = unitById(world, id);
    if (!other || other.kind !== AGENT || other.hp <= 0) continue;
    if (cmd.on) {
      other.hold = 1;
      continue;
    }
    if (!other.hold) continue;
    other.hold = 0;
    other.bestDist = Infinity;
    other.noProgress = 0;
    released.push(other);
  }
  // arrive-together groups released together: re-time from now
  const orders = new Map<number, Unit[]>();
  for (const unit of released) {
    if (!unit.order || !unit.moving) continue;
    const group = orders.get(unit.order);
    if (group) group.push(unit);
    else orders.set(unit.order, [unit]);
  }
  for (const group of orders.values()) {
    const ticks = group.reduce((most, person) => Math.max(most, ticksToArrive(person, person.maxSpeed)), 1);
    for (const unit of group) unit.arriveBy = world.tick + ticks;
  }
}

export function issue(world: World, command: Command): void {
  const stamped = { ...command, tick: world.tick } as Command;
  world.log.push(stamped);
  applyCommand(world, stamped);
}
