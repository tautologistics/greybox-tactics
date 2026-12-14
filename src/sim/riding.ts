// Riding: boarding and leaving trains and cars, where riders sit while aboard,
// and driving. A rider stays a normal unit with a ride field; the train or car
// stands for them while they are aboard.

import { EVENT_KINDS } from '../content/events.ts';
import { RAIL_RIDE, VEHICLE } from '../content/vehicles.ts';
import { alertGroup } from './awareness.ts';
import { parkCar } from './carDamage.ts';
import { addEvent } from './civilians.ts';
import type { BoardCmd, EnterCmd, ExitCmd } from './commands.ts';
import { chase } from './gangs.ts';
import { nearestWalkable, tileCenter, tileOf } from './map.ts';
import { dist } from './math.ts';
import { sendSquad } from './police.ts';
import { addUnit, unitById } from './spawning.ts';
import { TRAIN, type TrainState, carriageAt, shuttleHalf, trainState } from './transit.ts';
import { AGENT, AGENT_SPEED, type Unit } from './unit.ts';
import { DRIVEN, PARKED, type Vehicle, exitSpot, planDrive, stamp, unstamp, vehicleById, CAR_GANG, CAR_ORDINARY, CAR_POLICE } from './vehicle.ts';
import type { World } from './worldState.ts';

export function stopHere(u: Unit): void {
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

export function applyBoard(w: World, c: BoardCmd): void {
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

export function walkToPlatform(w: World, u: Unit, door: number): void {
  const m = w.map;
  chase(w, u, tileCenter(door % m.w), tileCenter(Math.floor(door / m.w)));
  u.chasing = 0;
}

/** Heading for a train: walk to the platform, then board the first train that
 *  stops there going the chosen way and has further to go. */
export function railThink(w: World, u: Unit): void {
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

export function placeRider(w: World, u: Unit, lane: number, t: TrainState): void {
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
export function rideTo(w: World, u: Unit, x: number, y: number): void {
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
export function trainRiders(w: World): void {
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
export function boardSquad(w: World, kind: number, n: number, group: number, lane: number, k: number, x: number, y: number, goal: boolean): Unit[] {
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
export function trainArrival(w: World, kind: number, n: number, group: number, x: number, y: number): Unit[] {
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
export function boardThink(w: World, u: Unit): void {
  const v = vehicleById(w, u.board);
  if (!v || v.riders.length >= VEHICLE.seats || v.burn || v.wreck || v.role !== CAR_ORDINARY || v.unload) {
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

export function walkToCar(w: World, u: Unit, v: Vehicle): void {
  const [tx, ty] = nearestWalkable(w.map, tileOf(v.x), tileOf(v.y));
  chase(w, u, tileCenter(tx), tileCenter(ty));
  u.chasing = 0;
}

export function applyEnter(w: World, c: EnterCmd): void {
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

export function applyExit(w: World, c: ExitCmd): void {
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
export function driveCars(w: World, ids: number[], x: number, y: number): number[] {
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

/** A car that brought a squad has got there: everyone out, then it parks. */
export function unloadCar(w: World, v: Vehicle): void {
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
  if (v.role === CAR_POLICE) {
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
  } else if (v.role === CAR_GANG) {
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
