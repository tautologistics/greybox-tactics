// Orders: turning each issued command into changes to the world (move, hold,
// attack, duty, loot, stance, placing test units) and the issue() entry point
// that logs every command for replay.

import { DUTY, PICKUP_REACH } from '../content/combat.ts';
import { PAINT_POLICE, VEHICLE } from '../content/vehicles.ts';
import { addEvent } from './civilians.ts';
import type { Command, DutyCmd, HoldCmd, LootCmd, PlaceCmd } from './commands.ts';
import { crewCar } from './emergency.ts';
import { chase } from './gangs.ts';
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

export function applyCommand(w: World, c: Command): void {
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
export const PLACED_CAR_FROM = 30000;

export function applyPlace(w: World, c: PlaceCmd): void {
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
    const car = arrivalCar(w, x, y, PLACED_CAR_FROM, CAR_POLICE, PAINT_POLICE);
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

export function applyClear(w: World, what: string): void {
  if (what === 'car') {
    // cars driving the streets with nobody aboard; parked and burnt-out cars stay
    w.vehicles = w.vehicles.filter((v) => v.mode !== TRAFFIC || v.role !== CAR_ORDINARY || v.riders.length > 0);
    return;
  }
  const kind = what === 'gang' ? HOSTILE : what === 'police' ? POLICE : what === 'civ' ? CIVILIAN : -1;
  if (kind < 0) return;
  if (kind === POLICE) {
    // police cars go too, with anyone still aboard
    for (const v of w.vehicles) if (v.role === CAR_POLICE && !v.wreck && !v.burn && v.mode === PARKED) unstamp(w, v);
    w.vehicles = w.vehicles.filter((v) => v.role !== CAR_POLICE || !!v.wreck || !!v.burn);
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

/** Ring directions, length 1000, a quarter-turn apart in eighths. */
export const RING = [
  [1000, 0], [707, 707], [0, 1000], [-707, 707],
  [-1000, 0], [-707, -707], [0, -1000], [707, -707],
];

/** A walkable street-level point near (x, y) + direction k scaled to r. */
export function ringPoint(w: World, x: number, y: number, k: number, r: number): [number, number] {
  const [dx, dy] = RING[k & 7];
  const px = Math.max(0, Math.min(w.map.w * TILE - 1, x + idiv(dx * r, 1000)));
  const py = Math.max(0, Math.min(w.map.h * TILE - 1, y + idiv(dy * r, 1000)));
  const [tx, ty] = nearestWalkable(w.map, tileOf(px), tileOf(py));
  return [tileCenter(tx), tileCenter(ty)];
}

export function applyDuty(w: World, c: DutyCmd): void {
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
export function applyLoot(w: World, c: LootCmd): void {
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

export function fetchDrop(w: World, u: Unit, d: Drop): void {
  u.pickup = d.id;
  u.focus = 0;
  u.duty = 0;
  u.legs = [];
  chase(w, u, d.x, d.y);
  u.chasing = 0;
}

/** After a fetch: on to the next weapon on the list it can still carry. */
export function nextLoot(w: World, u: Unit): void {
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

export function applyHold(w: World, c: HoldCmd): void {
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
