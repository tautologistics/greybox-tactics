// SPDX-License-Identifier: Apache-2.0
// Riding: boarding and leaving trains and cars, where riders sit while aboard,
// and driving. A rider stays a normal unit with a ride field; the train or car
// stands for them while they are aboard.

import { EVENT_KINDS } from '#theme/content/events.ts';
import { RAIL_RIDE, VEHICLE } from '#theme/content/vehicles.ts';
import { alertGroup } from './awareness.ts';
import { parkCar } from './carDamage.ts';
import { addEvent } from './civilians.ts';
import type { BoardCmd, EnterCmd, ExitCmd } from './commands.ts';
import { chasePoint } from './gangs.ts';
import { nearestWalkable, tileCenter, tileOf } from './map.ts';
import { dist } from './math.ts';
import { sendSquad } from './police.ts';
import { addUnit, unitById } from './spawning.ts';
import { TRAIN, type TrainState, carriageAt, shuttleHalf, trainState } from './transit.ts';
import { AGENT, AGENT_SPEED, HOSTILE, setPost, type Unit } from './unit.ts';
import { DRIVEN, PARKED, type Vehicle, exitSpot, stamp, unstamp, vehicleById, CAR_GANG, CAR_ORDINARY, CAR_POLICE } from './vehicle.ts';
import { planDrive } from './driving.ts';
import type { World } from './worldState.ts';

export function stopHere(unit: Unit): void {
  unit.moving = false;
  unit.path = [];
  unit.legs = [];
  unit.pathIdx = 0;
  unit.order = 0;
  unit.speed = unit.maxSpeed;
  unit.goalX = unit.x;
  unit.goalY = unit.y;
  unit.goalFx = 0;
  unit.goalFy = 0;
}

// ---------------------------------------------------------------- trains

export function applyBoard(world: World, cmd: BoardCmd): void {
  const rail = world.map.rail;
  if (!rail || cmd.station < 0 || cmd.station >= rail.stations.length) return;
  const way = cmd.lane === 0 ? 1 : cmd.lane === 1 ? 2 : 3;
  for (const id of cmd.ids) {
    const unit = unitById(world, id);
    if (!unit || unit.kind !== AGENT || unit.hp <= 0 || unit.ride) continue;
    unit.rail = (cmd.station + 1) * 4 + way;
    unit.board = 0;
    unit.duty = 0;
    unit.focus = 0;
    unit.pickup = 0;
    unit.loot = [];
    unit.legs = [];
    unit.pace = 0;
    walkToPlatform(world, unit, rail.stations[cmd.station].door);
  }
}

export function walkToPlatform(world: World, unit: Unit, door: number): void {
  const map = world.map;
  chasePoint(world, unit, tileCenter(door % map.w), tileCenter(Math.floor(door / map.w)));
  unit.chasing = 0;
}

/** Heading for a train: walk to the platform, then board the first train that
 *  stops there going the chosen way and has further to go. */
export function railThink(world: World, unit: Unit): void {
  const rail = world.map.rail;
  const station = (unit.rail >> 2) - 1;
  const st = rail?.stations[station];
  if (!rail || !st) {
    unit.rail = 0;
    return;
  }
  if (unit.layer !== st.roof) {
    if (!unit.moving && (world.tick + unit.id) % 20 === 0) walkToPlatform(world, unit, st.door);
    return;
  }
  const way = unit.rail & 3;
  for (const lane of [0, 1]) {
    if (!((way >> lane) & 1)) continue;
    const train = trainState(world.map, lane, world.tick);
    if (!train || train.stop !== station || !train.ahead.length) continue;
    unit.ride = -(lane + 1);
    unit.rail = 0;
    unit.railOff = 0;
    unit.railGoal = 0;
    stopHere(unit);
    unit.target = 0;
    unit.focus = 0;
    unit.layer = 0;
    placeRider(world, unit, lane, train);
    return;
  }
  // waiting on the platform: stand by the track
  if (!unit.moving && (world.tick + unit.id) % 40 === 0 && dist(unit.x, unit.y, tileCenter(st.door % world.map.w), tileCenter(Math.floor(st.door / world.map.w))) > 4000)
    walkToPlatform(world, unit, st.door);
}

export function placeRider(world: World, unit: Unit, lane: number, train: TrainState): void {
  // the same carriage all the way, though the front one changes when a train turns round;
  // a squad rides together, in the carriage of its first member aboard (lowest id)
  let lead = unit.id;
  for (const other of world.units) if (other.ride === unit.ride && other.kind === unit.kind && other.group === unit.group && other.hp > 0 && other.id < lead) lead = other.id;
  const carriageIndex = train.leg ? TRAIN.cars - 1 - (lead & 1) : lead & 1;
  const carriage = carriageAt(world.map, lane, train, carriageIndex);
  unit.x = carriage.x;
  unit.y = carriage.y;
  unit.goalX = carriage.x;
  unit.goalY = carriage.y;
}

/** A rider told to go somewhere gets off at the station (still ahead) nearest
 *  it, then walks on. */
export function rideTo(world: World, unit: Unit, x: number, y: number): void {
  const map = world.map;
  const rail = map.rail;
  const train = trainState(map, -unit.ride - 1, world.tick);
  if (!rail || !train) return;
  const cands = train.stop >= 0 ? [train.stop, ...train.ahead] : train.ahead;
  let best = -1;
  let bd = Infinity;
  for (const station of cands) {
    const door = rail.stations[station].door;
    const dd = dist(tileCenter(door % map.w), tileCenter(Math.floor(door / map.w)), x, y);
    if (dd < bd) {
      bd = dd;
      best = station;
    }
  }
  unit.railOff = best + 1;
  unit.railGoal = tileOf(y) * map.w + tileOf(x) + 1;
}

/** Riders go where their train goes and get off where they asked, or at the end of the line. */
export function trainRiders(world: World): void {
  const map = world.map;
  const rail = map.rail;
  if (!rail) return;
  // a short line's trains turn round at the buffers onto the other track, both at once
  if (rail.shuttle && world.tick > 0 && world.tick % shuttleHalf(map) === 0)
    for (const unit of world.units) if (unit.ride < 0) unit.ride = -(2 - (-unit.ride - 1));
  let count = 0;
  for (const unit of world.units) {
    if (unit.ride >= 0) continue;
    const lane = -unit.ride - 1;
    const train = trainState(map, lane, world.tick);
    const here = train && train.stop >= 0 && (unit.railOff === train.stop + 1 || !train.ahead.length);
    if (train && !here) {
      placeRider(world, unit, lane, train);
      continue;
    }
    // off at this station (or, should the train be gone, the nearest one)
    let station = train ? train.stop : -1;
    if (station < 0) {
      let bd = Infinity;
      rail.stations.forEach((platform, i) => {
        const distance = dist(tileCenter(platform.door % map.w), tileCenter(Math.floor(platform.door / map.w)), unit.x, unit.y);
        if (distance < bd) {
          bd = distance;
          station = i;
        }
      });
    }
    const st = rail.stations[station];
    const dx = st.door % map.w;
    const dy = Math.floor(st.door / map.w);
    // spread along the platform
    const off = ((count++ % 5) - 2) * 1000;
    unit.ride = 0;
    unit.layer = st.roof;
    unit.x = tileCenter(dx) + (rail.vert ? 0 : off);
    unit.y = tileCenter(dy) + (rail.vert ? off : 0);
    stopHere(unit);
    setPost(unit, unit.x, unit.y);
    const goalStation = unit.railGoal - 1;
    unit.railOff = 0;
    unit.railGoal = 0;
    if (goalStation >= 0) {
      const [gx, gy] = [tileCenter(goalStation % map.w), tileCenter(Math.floor(goalStation / map.w))];
      chasePoint(world, unit, gx, gy);
      unit.chasing = 0;
      setPost(unit, gx, gy);
      // gang backup off the train is set off at the sighting it was called to,
      // the same as backup unloading from a car
      if (unit.kind === HOSTILE && !unit.alert) alertGroup(world, unit.group, unit.lastX, unit.lastY);
    }
  }
}

/** Put count units of a kind aboard the train on one track, to get off at a station and
 *  walk on to (x, y) (or stay on the platform with no goal). */
export function boardSquad(world: World, kind: number, count: number, group: number, lane: number, station: number, x: number, y: number, goal: boolean): Unit[] {
  const map = world.map;
  const train = trainState(map, lane, world.tick);
  if (!train) return [];
  const out: Unit[] = [];
  for (let i = 0; i < count; i++) {
    const unit = addUnit(world, kind, x, y);
    unit.group = group;
    unit.ride = -(lane + 1);
    unit.layer = 0;
    unit.railOff = station + 1;
    unit.railGoal = goal ? tileOf(y) * map.w + tileOf(x) + 1 : 0;
    placeRider(world, unit, lane, train);
    out.push(unit);
  }
  return out;
}

/** Backup by train: the platform nearest (x, y) that a train on the map has
 *  still to stop at, if within RAIL_RIDE.arriveNear; its riders get off there
 *  and head for (x, y). Empty when no train serves the place. */
export function trainArrival(world: World, kind: number, count: number, group: number, x: number, y: number): Unit[] {
  const map = world.map;
  const line = map.rail;
  if (!line) return [];
  let best = -1;
  let lane = 0;
  let bd = RAIL_RIDE.arriveNear;
  for (const ln of [0, 1]) {
    const train = trainState(map, ln, world.tick);
    if (!train) continue;
    for (const station of train.ahead) {
      const door = line.stations[station].door;
      const dd = dist(tileCenter(door % map.w), tileCenter(Math.floor(door / map.w)), x, y);
      if (dd <= bd) {
        bd = dd;
        best = station;
        lane = ln;
      }
    }
  }
  return best < 0 ? [] : boardSquad(world, kind, count, group, lane, best, x, y, true);
}

// ---------------------------------------------------------------- cars

/** Walking to a car: climb in once close, else keep heading for it. */
export function boardThink(world: World, unit: Unit): void {
  const car = vehicleById(world, unit.board);
  if (!car || car.riders.length >= VEHICLE.seats || car.burn || car.wreck || car.role !== CAR_ORDINARY || car.unload) {
    unit.board = 0;
    return;
  }
  if (dist(unit.x, unit.y, car.x, car.y) <= VEHICLE.board) {
    if (car.mode === PARKED) unstamp(world, car);
    if (car.mode !== DRIVEN) {
      car.mode = DRIVEN;
      car.route = [];
      car.ri = 0;
      car.speed = 0;
      car.flee = 0;
    }
    car.riders.push(unit.id);
    unit.ride = car.id;
    unit.board = 0;
    stopHere(unit);
    unit.target = 0;
    unit.focus = 0;
    unit.x = car.x;
    unit.y = car.y;
    unit.layer = 0;
    return;
  }
  if (!unit.moving || (world.tick + unit.id) % 20 === 0) walkToCar(world, unit, car);
}

export function walkToCar(world: World, unit: Unit, car: Vehicle): void {
  const [tx, ty] = nearestWalkable(world.map, tileOf(car.x), tileOf(car.y));
  chasePoint(world, unit, tileCenter(tx), tileCenter(ty));
  unit.chasing = 0;
}

export function applyEnter(world: World, cmd: EnterCmd): void {
  const car = vehicleById(world, cmd.vehicle);
  if (!car) return;
  for (const id of cmd.ids) {
    const unit = unitById(world, id);
    if (!unit || unit.kind !== AGENT || unit.hp <= 0 || unit.ride) continue;
    unit.board = car.id;
    unit.duty = 0;
    unit.focus = 0;
    unit.pickup = 0;
    unit.legs = [];
    unit.pace = 0;
    walkToCar(world, unit, car);
  }
}

export function applyExit(world: World, cmd: ExitCmd): void {
  const out = new Map<Vehicle, Unit[]>();
  for (const id of cmd.ids) {
    const unit = unitById(world, id);
    if (!unit || !unit.ride) continue;
    if (unit.ride < 0) {
      // off at this station if the train stands at one, else the next
      const st = trainState(world.map, -unit.ride - 1, world.tick);
      const station = !st ? -1 : st.stop >= 0 ? st.stop : (st.ahead[0] ?? -1);
      unit.railOff = station + 1;
      unit.railGoal = 0;
      continue;
    }
    const car = vehicleById(world, unit.ride);
    unit.ride = 0;
    if (!car) continue;
    car.riders = car.riders.filter((riderId) => riderId !== unit.id);
    if (!out.has(car)) out.set(car, []);
    out.get(car)!.push(unit);
  }
  for (const [v, us] of out) {
    if (!v.riders.length) {
      // nobody left: it parks where it stands, as cover
      v.mode = PARKED;
      v.route = [];
      v.ri = 0;
      v.speed = 0;
      stamp(world, v);
    }
    us.forEach((other, i) => {
      [other.x, other.y] = exitSpot(world, v, i);
      other.goalX = other.x;
      other.goalY = other.y;
      other.fx = v.fx;
      other.fy = v.fy;
      stopHere(other);
      setPost(other, other.x, other.y);
    });
  }
}

/** Riders among the ids drive their cars to (x, y); returns those left on foot. */
export function driveCars(world: World, ids: number[], x: number, y: number): number[] {
  const foot: number[] = [];
  const done = new Set<number>();
  for (const id of ids) {
    const unit = unitById(world, id);
    if (!unit || !unit.ride) {
      foot.push(id);
      continue;
    }
    if (unit.ride < 0) {
      rideTo(world, unit, x, y);
      continue;
    }
    if (done.has(unit.ride)) continue;
    done.add(unit.ride);
    const car = vehicleById(world, unit.ride);
    if (car) planDrive(world, car, x, y);
  }
  return foot;
}

/** A car that brought a squad has got there: everyone out, then it parks. */
export function unloadCar(world: World, car: Vehicle): void {
  car.unload = 0;
  const riders = car.riders.map((id) => unitById(world, id)).filter((other): other is Unit => !!other);
  car.riders = [];
  riders.forEach((other, i) => {
    other.ride = 0;
    [other.x, other.y] = exitSpot(world, car, i);
    other.goalX = other.x;
    other.goalY = other.y;
    stopHere(other);
  });
  parkCar(world, car);
  if (car.role === CAR_POLICE) {
    const sq = world.squads.find((squad) => squad.group === car.group);
    if (sq) {
      sq.exitX = car.x;
      sq.exitY = car.y;
      const siren = EVENT_KINDS.findIndex((kind) => !kind.police && kind.id === 'siren');
      if (siren >= 0) addEvent(world, siren, car.x, car.y);
      const alerted = riders.find((other) => other.alert && other.hp > 0);
      if (alerted) alertGroup(world, car.group, alerted.lastX, alerted.lastY);
      else sendSquad(world, car.group, sq.x, sq.y, AGENT_SPEED);
    }
  } else if (car.role === CAR_GANG) {
    const unit = riders.find((other) => other.hp > 0);
    if (unit) alertGroup(world, car.group, unit.lastX, unit.lastY);
  } else {
    const call = world.calls.find((call) => call.car === car.id);
    if (call && call.state === 1) {
      call.state = 2;
      call.since = world.tick;
    }
  }
}
