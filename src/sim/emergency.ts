// Emergency services: ambulances for the wounded and fire engines for burning
// cars, from the call to the crew driving away.

import { EMS, PAINT_AMBULANCE, PAINT_FIRE, VEHICLE } from '../content/vehicles.ts';
import { unsafe } from './carDamage.ts';
import { casualty } from './fighting.ts';
import { nearestWalkable, tileCenter, tileOf } from './map.ts';
import { dist, idiv, normalize } from './math.ts';
import { routeUnit } from './movement.ts';
import { stopHere } from './riding.ts';
import { addUnit, unitById } from './spawning.ts';
import { AGENT_SPEED, CIVILIAN, type Unit } from './unit.ts';
import { PARKED, type Vehicle, arrivalCar, unstamp, vehicleById, CAR_AMBULANCE, CAR_FIRE } from './vehicle.ts';
import type { EmsCall, World } from './worldState.ts';

export function crewOf(w: World, c: EmsCall): Unit[] {
  const out: Unit[] = [];
  for (const u of w.units) if (u.job && u.group === -c.car) out.push(u);
  return out;
}

/** Calls in, vehicles out, crews at work, and home again. */
export function emsStep(w: World): void {
  const E = EMS;
  if (w.opts.ems && w.tick % 10 === 0) {
    // new calls: a burning car, or people down away from any open call
    for (const v of w.vehicles) {
      if (!v.burn || v.wreck || w.calls.some((c) => c.kind === 1 && c.target === v.id)) continue;
      w.calls.push({ kind: 1, target: v.id, x: v.x, y: v.y, state: 0, due: w.tick + E.fireDelay, car: 0, work: 0, since: 0 });
    }
    for (const u of w.units) {
      if (!casualty(u)) continue;
      if (w.calls.some((c) => c.kind === 2 && c.state < 3 && dist(c.x, c.y, u.x, u.y) <= E.scene)) continue;
      w.calls.push({ kind: 2, target: 0, x: u.x, y: u.y, state: 0, due: w.tick + E.ambulanceDelay, car: 0, work: 0, since: 0 });
    }
  }
  for (let i = 0; i < w.calls.length; i++) {
    const c = w.calls[i];
    if (c.state === 0) {
      if (w.tick < c.due) continue;
      const fireOut = c.kind === 1 && (() => {
        const v = vehicleById(w, c.target);
        return !v || !v.burn || v.wreck;
      })();
      if (fireOut) {
        w.calls.splice(i--, 1);
        continue;
      }
      let out = 0;
      for (const q of w.calls) if (q.state === 1 || q.state === 2) out++;
      if (out >= E.max || unsafe(w, c.x, c.y)) {
        c.due = w.tick + 40;
        continue;
      }
      const car = arrivalCar(w, c.x, c.y, VEHICLE.arriveFrom, c.kind === 1 ? CAR_FIRE : CAR_AMBULANCE, c.kind === 1 ? PAINT_FIRE : PAINT_AMBULANCE);
      if (!car) {
        w.calls.splice(i--, 1);
        continue;
      }
      c.car = car.id;
      c.state = 1;
      c.since = w.tick;
      for (const u of crewCar(w, car, CIVILIAN, E.crew, -car.id)) {
        u.job = c.kind;
        u.maxSpeed = u.speed = AGENT_SPEED;
      }
      continue;
    }
    if (c.state === 1) continue; // driving: unloadCar moves it on
    const crew = crewOf(w, c).filter((u) => u.hp > 0);
    const car = vehicleById(w, c.car);
    if (c.state === 2) {
      let done = !crew.length || w.tick - c.since > E.maxOnScene;
      if (!done && c.kind === 1) done = fightFire(w, c, crew);
      else if (!done) done = treat(w, c, crew);
      if (done) {
        c.state = 3;
        c.since = w.tick;
        for (const u of crew) {
          u.goalX = u.x;
          u.goalY = u.y;
        }
      }
      continue;
    }
    // leaving: linger, then walk back to the vehicle and drive off together
    if (w.tick - c.since < E.linger) continue;
    const home = !car || car.wreck || car.burn;
    let aboard = true;
    for (const u of crew) {
      if (home) break;
      if (dist(u.x, u.y, car.x, car.y) > VEHICLE.board) {
        aboard = false;
        if (!u.moving) {
          const [tx, ty] = nearestWalkable(w.map, tileOf(car.x), tileOf(car.y));
          routeUnit(w, u, tileCenter(tx), tileCenter(ty));
          u.speed = u.maxSpeed;
        }
      }
    }
    if (!aboard && w.tick - c.since < E.linger + 600) continue;
    // off they go (the fallen stay, like anyone else)
    const ids = new Set(crew.map((u) => u.id));
    w.units = w.units.filter((u) => !ids.has(u.id));
    if (car && !car.wreck && !car.burn) {
      if (car.mode === PARKED) unstamp(w, car);
      w.vehicles = w.vehicles.filter((v) => v !== car);
    }
    w.calls.splice(i--, 1);
  }
}

/** Firefighters close in and spray; true once the fire is out (or it blew). */
export function fightFire(w: World, c: EmsCall, crew: Unit[]): boolean {
  const v = vehicleById(w, c.target);
  if (!v || !v.burn || v.wreck) return true;
  if (unsafe(w, v.x, v.y)) return false;
  for (const u of crew) {
    const d = dist(u.x, u.y, v.x, v.y);
    if (d <= EMS.sprayReach) {
      if (u.moving) stopHere(u);
      [u.fx, u.fy] = normalize(v.x - u.x, v.y - u.y);
      c.work++;
    } else if (!u.moving) {
      const [tx, ty] = nearestWalkable(w.map, tileOf(v.x + idiv((u.x - v.x) * 2, 3)), tileOf(v.y + idiv((u.y - v.y) * 2, 3)));
      routeUnit(w, u, tileCenter(tx), tileCenter(ty));
      u.speed = u.maxSpeed;
    }
  }
  if (c.work < EMS.douse) return false;
  // out in time: a burnt-out shell, no blast
  v.burn = 0;
  v.wreck = 1;
  v.wreckAt = w.tick;
  v.hp = 0;
  return true;
}

/** Paramedics go to each casualty in turn; true once all near the call are seen to. */
export function treat(w: World, c: EmsCall, crew: Unit[]): boolean {
  if (unsafe(w, c.x, c.y)) return false;
  const left: Unit[] = [];
  for (const u of w.units) if (casualty(u) && dist(u.x, u.y, c.x, c.y) <= EMS.scene) left.push(u);
  if (!left.length) return true;
  for (const m of crew) {
    let t = m.care ? unitById(w, m.care) : undefined;
    if (!t || !casualty(t)) {
      m.care = 0;
      let bd = Infinity;
      t = undefined;
      for (const x of left) {
        if (crew.some((o) => o !== m && o.care === x.id)) continue;
        const d = dist(m.x, m.y, x.x, x.y);
        if (d < bd) {
          bd = d;
          t = x;
        }
      }
      if (!t) continue;
      m.care = t.id;
      m.careT = 0;
    }
    if (dist(m.x, m.y, t.x, t.y) > EMS.tendReach) {
      if (!m.moving) {
        const [tx, ty] = nearestWalkable(w.map, tileOf(t.x), tileOf(t.y));
        routeUnit(w, m, tileCenter(tx), tileCenter(ty));
        m.speed = m.maxSpeed;
      }
      continue;
    }
    if (m.moving) stopHere(m);
    [m.fx, m.fy] = normalize(t.x - m.x, t.y - m.y);
    if (++m.careT < EMS.tend) continue;
    // patched up, or covered over
    t.tended = 1;
    if (t.hp > 0) t.hp = t.maxHp;
    m.care = 0;
  }
  return false;
}

/** Put a squad into a car bringing it. */
export function crewCar(w: World, v: Vehicle, kind: number, n: number, group: number): Unit[] {
  v.group = group;
  const out: Unit[] = [];
  for (let k = 0; k < n; k++) {
    const u = addUnit(w, kind, v.x, v.y);
    u.group = group;
    u.ride = v.id;
    u.x = v.x;
    u.y = v.y;
    v.riders.push(u.id);
    out.push(u);
  }
  return out;
}
