// SPDX-License-Identifier: Apache-2.0
// Cars in a fight: damage, running people over, drive-bys and arriving by car.
import { describe, expect, it } from 'vitest';
import { VEHICLE, GANG_BACKUP } from '#theme/content/vehicles.ts';
import { AWARE, STANCES } from '#theme/content/combat.ts';
import {
  AGENT,
  CIVILIAN,
  DRIVEN,
  HOSTILE,
  PARKED,
  POLICE,
  arrivalCar,
  createWorld,
  damageCar,
  dist,
  hashWorld,
  heatOf,
  issue,
  restore,
  snapshot,
  step,
  tileCenter,
  tileOf,
  type Unit,
  type Vehicle,
  type World,
  setPost,
} from '../src/sim/index.ts';

const run = (w: World, n: number) => {
  for (let i = 0; i < n; i++) step(w);
};
const COVERT = STANCES.findIndex((s) => s.id === 'covert');
const ENGAGE = STANCES.findIndex((s) => s.id === 'engage');
const PURSUE = STANCES.findIndex((s) => s.id === 'pursue');

function city(extra: object = {}): World {
  return createWorld({ seed: 11, size: 128, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false, ...extra });
}

function spawn(w: World, kind: number, x: number, y: number): Unit {
  issue(w, { t: 'spawn', kind, x, y });
  step(w);
  return w.units[w.units.length - 1];
}

/** A squad car on a lane, routed somewhere ~70 m off, with agent a driving. */
function squadCar(w: World, a: Unit): Vehicle {
  const v = arrivalCar(w, tileCenter(64), tileCenter(64), 70000, 0, 0)!;
  v.unload = 0;
  v.riders = [a.id];
  a.ride = v.id;
  a.x = v.x;
  a.y = v.y;
  return v;
}

/** A point on the car's route at least `ahead` mm from where it starts, in its lane. */
function pointAhead(v: Vehicle, ahead: number): [number, number] {
  let px = v.x;
  let py = v.y;
  for (let i = 0; i < v.route.length; i += 2) {
    const [x, y] = [v.route[i], v.route[i + 1]];
    const d = dist(px, py, x, y);
    if (d >= ahead) {
      const f = ahead / d;
      return [Math.round(px + (x - px) * f), Math.round(py + (y - py) * f)];
    }
    ahead -= d;
    px = x;
    py = y;
  }
  return [px, py];
}

describe('cars take damage', () => {
  it('a worn-down car catches fire, its riders bail out, then it blows up and leaves a wreck', () => {
    const w = city();
    const [a, b] = w.units.filter((u) => u.kind === AGENT);
    const v = squadCar(w, a);
    run(w, 20);
    damageCar(w, v, VEHICLE.hp - VEHICLE.burnAt);
    expect(v.burn).toBeGreaterThan(0);
    expect(v.mode).toBe(PARKED);
    expect(a.ride).toBe(0);
    expect(v.riders).toEqual([]);
    // someone standing right next to it when it goes up
    b.x = v.x + 2500;
    b.y = v.y;
    setPost(b, b.x, b.y);
    const near = w.vehicles.find((o) => o !== v && o.mode === PARKED && dist(o.x, o.y, v.x, v.y) < VEHICLE.blast);
    run(w, VEHICLE.burnFor + 2);
    expect(v.wreck).toBe(1);
    expect(b.hp).toBeLessThan(b.maxHp);
    expect(w.incidents.some((i) => i.kind === 1)).toBe(true);
    if (near) expect(near.hp).toBeLessThan(VEHICLE.hp);
  });

  it('Fire here on a car wears it down', () => {
    const w = city();
    const a = w.units.find((u) => u.kind === AGENT)!;
    const v = w.vehicles.find((o) => o.mode === PARKED)!;
    a.inv = [2];
    a.weapon = 2;
    a.ammo[2] = 50;
    // stand on the road beside it
    const [tx, ty] = [tileOf(v.x) + (Math.abs(v.fx) > Math.abs(v.fy) ? 0 : 6), tileOf(v.y) + (Math.abs(v.fx) > Math.abs(v.fy) ? 6 : 0)];
    a.x = tileCenter(tx);
    a.y = tileCenter(ty);
    issue(w, { t: 'duty', ids: [a.id], duty: 1, x: v.x, y: v.y, r: 2000 });
    run(w, 400);
    expect(v.hp).toBeLessThan(VEHICLE.hp);
  });

  it('a shot at someone inside a car mostly hits the car', () => {
    const w = city();
    const a = w.units.find((u) => u.kind === AGENT)!;
    const v = squadCar(w, a);
    a.inv = [];
    a.weapon = -1;
    const hp = a.hp;
    const [hx, hy] = pointAhead(v, 9000);
    const h = spawn(w, HOSTILE, hx, hy);
    h.x = hx;
    h.y = hy;
    h.inv = [2];
    h.weapon = 2;
    heatOf(w, h.group).meter = AWARE.max;
    v.speed = 0;
    v.route = [];
    h.alert = 1;
    h.alertTick = w.tick;
    for (let i = 0; i < 200 && v.hp === VEHICLE.hp; i++) step(w);
    expect(v.hp).toBeLessThan(VEHICLE.hp);
    expect(hp - a.hp).toBeLessThan(VEHICLE.hp - v.hp);
  });
});

describe('running people over', () => {
  function setup(stance: number, kind: number): { w: World; v: Vehicle; t: Unit } {
    const w = city();
    const a = w.units.find((u) => u.kind === AGENT)!;
    a.stance = stance;
    const v = squadCar(w, a);
    // on its first straight: since 2026-12-20 a car takes a tight crossing's
    // corner slowly, in goes where it must (carTurn.ts)
    const [x, y] = pointAhead(v, 9000);
    const t = spawn(w, kind, x, y);
    t.x = x;
    t.y = y;
    t.idle = 100000;
    return { w, v, t };
  }

  it('in Covert the car stops for anyone', () => {
    const { w, v, t } = setup(COVERT, CIVILIAN);
    t.react = 0;
    let stopped = false;
    for (let i = 0; i < 300; i++) {
      step(w);
      if (v.speed === 0 && dist(v.x, v.y, t.x, t.y) < VEHICLE.footAhead + 1500) stopped = true;
    }
    expect(stopped).toBe(true);
    expect(t.hp).toBe(t.maxHp);
  });

  it('in Engage it runs down an enemy but stops for a civilian', () => {
    const hit = setup(ENGAGE, HOSTILE);
    run(hit.w, 300);
    expect(hit.t.hp).toBeLessThan(hit.t.maxHp);
    const spare = setup(ENGAGE, CIVILIAN);
    spare.t.react = 0;
    run(spare.w, 300);
    expect(spare.t.hp).toBe(spare.t.maxHp);
  });

  it('in Pursue it runs down anyone; with no officer to see it, the driver is not wanted', () => {
    const { w, t } = setup(PURSUE, CIVILIAN);
    run(w, 300);
    expect(t.hp).toBeLessThan(t.maxHp);
    const driver = w.units.find((u) => u.kind === AGENT)!;
    // it counts as an attack (gangs know a Covert agent who did it) ...
    expect(driver.fired).toBeGreaterThan(0);
    // ... but police make it wanted only when they see it or are run down
    expect(driver.wanted).toBeLessThan(w.tick);
  });
});

describe('drive-by', () => {
  it('a passenger shoots at an enemy from a moving car', () => {
    const w = city();
    const [a, b] = w.units.filter((u) => u.kind === AGENT);
    const v = squadCar(w, a);
    v.riders.push(b.id);
    b.ride = v.id;
    b.stance = PURSUE;
    b.inv = [1];
    b.weapon = 1;
    // standing in the street past its first corner, a tight one at the map's
    // edge that it takes in goes (front-wheel steering since 2026-12-20,
    // carTurn.ts), so it waits there rather than wandering off meanwhile
    const [x, y] = pointAhead(v, 25000);
    const h = spawn(w, HOSTILE, x + 6000, y);
    for (let t = 0; t < 450; t++) {
      step(w);
      // (held where it stands)
      [h.x, h.y] = [x + 6000, y];
      h.path = [];
    }
    expect(w.shots.length + (h.hp < h.maxHp ? 1 : 0)).toBeGreaterThan(0);
    expect(h.hp).toBeLessThan(h.maxHp);
  });
});

describe('arriving by car', () => {
  it('police come by car and get out at the scene; their car parks there', () => {
    const w = city({ police: true, arrivals: true });
    issue(w, { t: 'event', kind: 0, x: tileCenter(64), y: tileCenter(64) });
    let seen = false;
    for (let i = 0; i < 1500; i++) {
      step(w);
      if (w.vehicles.some((v) => v.role === 1 && v.mode === DRIVEN && v.riders.length)) seen = true;
    }
    expect(seen).toBe(true);
    const car = w.vehicles.find((v) => v.role === 1)!;
    expect(car.mode).toBe(PARKED);
    const cops = w.units.filter((u) => u.kind === POLICE);
    expect(cops.length).toBeGreaterThan(0);
    expect(cops.every((u) => !u.ride)).toBe(true);
  });

  it('a hunting gang calls backup by car', () => {
    const w = city({ arrivals: true });
    // the squad far off, so nobody shoots the gang member
    for (const u of w.units) if (u.kind === AGENT) {
      u.inv = [];
      u.weapon = -1;
    }
    const h = spawn(w, HOSTILE, tileCenter(110), tileCenter(110));
    h.group = 5;
    h.alert = 1;
    h.lastX = tileCenter(100);
    h.lastY = tileCenter(100);
    h.inv = [];
    h.weapon = -1;
    for (let i = 0; i < GANG_BACKUP.every + 900; i++) {
      h.alertTick = w.tick;
      heatOf(w, 5).meter = AWARE.max;
      heatOf(w, 5).seen = w.tick;
      step(w);
    }
    expect(w.backups).toBeGreaterThanOrEqual(1);
    const car = w.vehicles.find((v) => v.role === 2)!;
    expect(car).toBeTruthy();
    const gang = w.units.filter((u) => u.kind === HOSTILE && u.group === car.group);
    expect(gang.length).toBe(GANG_BACKUP.squad);
  });
});

describe('save and load', () => {
  it('a burning car and a car on its way survive a save and load', () => {
    const w = city();
    const a = w.units.find((u) => u.kind === AGENT)!;
    const v = squadCar(w, a);
    run(w, 10);
    const other = w.vehicles.find((o) => o.mode === PARKED)!;
    damageCar(w, other, VEHICLE.hp - VEHICLE.burnAt + 5);
    run(w, 10);
    const w2 = restore(snapshot(w));
    expect(hashWorld(w2)).toBe(hashWorld(w));
    run(w, 200);
    run(w2, 200);
    expect(hashWorld(w2)).toBe(hashWorld(w));
    expect(v.id).toBeGreaterThan(0);
  });
});
