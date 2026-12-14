// Orders: turning each issued command into changes to the world (move, hold,
// attack, duty, loot, stance, placing test units) and the issue() entry point
// that logs every command for replay.

import { DUTY, PICKUP_REACH } from '../content/combat.ts';
import { PAINT_POLICE, VEHICLE } from '../content/vehicles.ts';
import { addEvent } from './civilians.ts';
import type { Command, DutyCmd, HoldCmd, LootCmd, PlaceCmd } from './commands.ts';
import { crewCar } from './emergency.ts';
import { chasePoint } from './gangs.ts';
import { canHit } from './lineOfFire.ts';
import { canCarry, setStance, takeDrop } from './loadout.ts';
import { TILE, nearestWalkable, tileCenter, tileOf } from './map.ts';
import { dist, idiv } from './math.ts';
import { applyMove, remaining } from './movement.ts';
import { applyBoard, applyEnter, applyExit, boardSquad, driveCars, stopHere } from './riding.ts';
import { nextInt } from './rng.ts';
import { addUnit, unitById } from './spawning.ts';
import { trainState } from './transit.ts';
import { AGENT, CIVILIAN, DUTY_FIRE, DUTY_GUARD, DUTY_PATROL, HOSTILE, POLICE, type Unit } from './unit.ts';
import { PARKED, TRAFFIC, arrivalCar, placeCar, unstamp, vehicleById, CAR_ORDINARY, CAR_POLICE } from './vehicle.ts';
import type { Drop, World } from './worldState.ts';

export function applyCommand(world: World, command: Command): void {
  // any new order on foot calls off a walk to a car
  if (command.t === 'move' || command.t === 'attack' || command.t === 'pickup' || command.t === 'duty' || command.t === 'loot')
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
      }
    }
  switch (command.t) {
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
        unit.order = 0;
        unit.pace = 0;
        unit.duty = 0;
        unit.goalX = unit.x;
        unit.goalY = unit.y;
        unit.goalFx = 0;
        unit.goalFy = 0;
      }
      break;
    case 'spawn':
      addUnit(world, command.kind, command.x, command.y);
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
        if (!unit || unit.kind !== AGENT || unit.hp <= 0 || !canCarry(unit, drop.weapon)) continue;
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

/** How far off a police car placed in the testing ground starts driving in (mm). */
export const PLACED_CAR_FROM = 30000;

export function applyPlace(world: World, c: PlaceCmd): void {
  const max = world.map.w * TILE - 1;
  const may = world.map.h * TILE - 1;
  const x = Math.max(0, Math.min(max, c.x));
  const y = Math.max(0, Math.min(may, c.y));
  if (c.what === 'car') {
    placeCar(world, x, y);
    return;
  }
  if (c.what === 'copcar') {
    // a patrol car with a squad aboard drives in from down the street and
    // lets them out here; like a placed squad, they stay until cleared
    const car = arrivalCar(world, x, y, PLACED_CAR_FROM, CAR_POLICE, PAINT_POLICE);
    if (!car) return;
    const group = world.nextGroup++;
    crewCar(world, car, POLICE, Math.max(1, Math.min(VEHICLE.seats, c.n ?? 4)), group);
    world.squads.push({ group, x, y, until: 0x3fffffff, exitX: car.x, exitY: car.y, leaving: 0 });
    return;
  }
  if (c.what === 'civ') {
    const n = Math.max(1, Math.min(20, c.n ?? 5));
    for (let i = 0; i < n; i++) addUnit(world, CIVILIAN, x + nextInt(world.rng, 6001) - 3000, y + nextInt(world.rng, 6001) - 3000);
    return;
  }
  const n = Math.max(1, Math.min(8, c.n ?? 4));
  let group: number;
  if (c.what === 'gang') {
    group = 1;
    for (const unit of world.units) if (unit.kind === HOSTILE && unit.group < 900 && unit.group >= group) group = unit.group + 1;
    if (world.mission && world.mission.group >= group) group = world.mission.group + 1;
    if (group >= 900) return;
  } else group = world.nextGroup++;
  const kind = c.what === 'gang' ? HOSTILE : POLICE;
  if (c.train === 0 || c.train === 1) {
    // aboard a train, off at its next stop and staying on that platform
    const train = trainState(world.map, c.train, world.tick);
    const k = !train ? -1 : train.stop >= 0 ? train.stop : (train.ahead[0] ?? -1);
    if (k < 0) return;
    const d = world.map.rail!.stations[k].door;
    const sx = tileCenter(d % world.map.w);
    const sy = tileCenter(Math.floor(d / world.map.w));
    for (const unit of boardSquad(world, kind, n, group, c.train, k, sx, sy, false)) unit.idle = 40 + nextInt(world.rng, 200);
    if (kind === POLICE) world.squads.push({ group, x: sx, y: sy, until: 0x3fffffff, exitX: sx, exitY: sy, leaving: 0 });
    return;
  }
  for (let k = 0; k < n; k++) {
    const unit = addUnit(world, kind, x + ((k & 1) * 2 - 1) * 900 + (k >> 2) * 1000, y + (((k >> 1) & 1) * 2 - 1) * 900);
    unit.group = group;
    unit.idle = 40 + nextInt(world.rng, 200);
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

/** A walkable street-level point near (x, y) + direction k scaled to r. */
export function ringPoint(world: World, x: number, y: number, k: number, r: number): [number, number] {
  const [dx, dy] = RING[k & 7];
  const px = Math.max(0, Math.min(world.map.w * TILE - 1, x + idiv(dx * r, 1000)));
  const py = Math.max(0, Math.min(world.map.h * TILE - 1, y + idiv(dy * r, 1000)));
  const [tx, ty] = nearestWalkable(world.map, tileOf(px), tileOf(py));
  return [tileCenter(tx), tileCenter(ty)];
}

export function applyDuty(world: World, c: DutyCmd): void {
  const units: Unit[] = [];
  for (const id of c.ids) {
    const unit = unitById(world, id);
    if (unit && unit.kind === AGENT && unit.hp > 0) units.push(unit);
  }
  const n = units.length;
  units.forEach((other, i) => {
    other.focus = 0;
    other.pickup = 0;
    other.pace = 0;
    other.legs = [];
    other.chasing = 0;
    other.duty = c.duty;
    other.dutyT = -1000;
    if (c.duty === DUTY_FIRE) {
      other.dutyX = c.x;
      other.dutyY = c.y;
      other.dutyR = c.r || DUTY.fireRadius;
      // hold where you stand; dutyThink closes in only if the spot is out of reach
      stopHere(other);
    } else if (c.duty === DUTY_GUARD) {
      // the first holds the spot, the rest stand round it
      const [px, py] = i === 0 ? ringPoint(world, c.x, c.y, 0, 0) : ringPoint(world, c.x, c.y, i - 1, 1600);
      other.dutyX = px;
      other.dutyY = py;
      other.dutyR = c.r || DUTY.guardRadius;
      chasePoint(world, other, px, py);
      other.chasing = 0;
    } else if (c.duty === DUTY_PATROL) {
      other.dutyX = c.x;
      other.dutyY = c.y;
      other.dutyR = c.r || DUTY.patrolRadius;
      // spread out round the ring
      other.dutyLeg = idiv(i * 8, Math.max(1, n));
      const [px, py] = ringPoint(world, c.x, c.y, other.dutyLeg, other.dutyR);
      chasePoint(world, other, px, py);
      other.chasing = 0;
    } else other.duty = 0;
  });
}

/** Apply a command now (between ticks) and log it against the current tick. */
/** Send the agent nearest the first listed weapon to fetch them all in turn. */
export function applyLoot(world: World, c: LootCmd): void {
  const list = c.drops.filter((id) => world.drops.some((drop) => drop.id === id));
  if (!list.length) return;
  const d0 = world.drops.find((drop) => drop.id === list[0])!;
  let best: Unit | null = null;
  let bd = Infinity;
  for (const id of c.ids) {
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
    if (!drop || !canCarry(unit, drop.weapon)) continue;
    if (dist(unit.x, unit.y, drop.x, drop.y) <= PICKUP_REACH) {
      takeDrop(world, unit, drop);
      continue;
    }
    fetchDrop(world, unit, drop);
    return;
  }
}

export function applyHold(world: World, c: HoldCmd): void {
  const released: Unit[] = [];
  for (const id of c.ids) {
    const other = unitById(world, id);
    if (!other || other.kind !== AGENT || other.hp <= 0) continue;
    if (c.on) {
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
    const g = orders.get(unit.order);
    if (g) g.push(unit);
    else orders.set(unit.order, [unit]);
  }
  for (const g of orders.values()) {
    const ticks = g.reduce((a, person) => Math.max(a, Math.ceil(remaining(person) / person.maxSpeed)), 1);
    for (const unit of g) unit.arriveBy = world.tick + ticks;
  }
}

export function issue(world: World, command: Command): void {
  const stamped = { ...command, tick: world.tick } as Command;
  world.log.push(stamped);
  applyCommand(world, stamped);
}

// ---------------------------------------------------------------- tick
