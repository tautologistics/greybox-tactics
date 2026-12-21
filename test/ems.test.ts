// SPDX-License-Identifier: Apache-2.0
// Emergency services: fire engines, paramedics, staying away from gunfire.
import { describe, expect, it } from 'vitest';
import { EMS, VEHICLE } from '#theme/content/vehicles.ts';
import {
  AGENT,
  CIVILIAN,
  PARKED,
  createWorld,
  damageCar,
  hashWorld,
  issue,
  restore,
  snapshot,
  step,
  type Unit,
  type World,
} from '../src/sim/index.ts';

const run = (w: World, n: number) => {
  for (let i = 0; i < n; i++) step(w);
};

function city(extra: object = {}): World {
  return createWorld({ seed: 11, size: 128, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false, ems: true, ...extra });
}

function spawn(w: World, kind: number, x: number, y: number): Unit {
  issue(w, { t: 'spawn', kind, x, y });
  step(w);
  return w.units[w.units.length - 1];
}

describe('emergency services', () => {
  it('a fire engine comes and its crew puts a burning car out before it blows', () => {
    const w = city();
    const v = w.vehicles.find((o) => o.mode === PARKED)!;
    damageCar(w, v, VEHICLE.hp - VEHICLE.burnAt);
    expect(v.burn).toBeGreaterThan(0);
    let engine = 0;
    let crewSeen = 0;
    for (let i = 0; i < VEHICLE.burnFor - 5; i++) {
      step(w);
      const e = w.vehicles.find((o) => o.role === 3);
      if (e) engine = e.id;
      crewSeen = Math.max(crewSeen, w.units.filter((u) => u.job === 1 && !u.ride).length);
      if (!v.burn) break;
    }
    expect(engine).toBeGreaterThan(0);
    expect(crewSeen).toBe(EMS.crew);
    expect(v.burn).toBe(0);
    expect(v.wreck).toBe(1); // a burnt-out shell, but no explosion
    // then they pack up and drive off
    run(w, EMS.linger + 900);
    expect(w.units.some((u) => u.job)).toBe(false);
    expect(w.vehicles.some((o) => o.role === 3)).toBe(false);
    expect(w.calls.length).toBe(0);
  });

  it('paramedics treat a hurt civilian and cover a body', () => {
    const w = city();
    const a = w.units.find((u) => u.kind === AGENT)!;
    const hurt = spawn(w, CIVILIAN, a.x + 4000, a.y);
    const dead = spawn(w, CIVILIAN, a.x + 6000, a.y + 2000);
    hurt.hp = 10;
    dead.hp = 0;
    let came = false;
    // (the hurt one stays where they are: wandering off down the street while
    // the ambulance turns in, they could leave the scene before it parks)
    const [hx, hy] = [hurt.x, hurt.y];
    for (let i = 0; i < 2400 && !(hurt.tended && dead.tended); i++) {
      step(w);
      if (!hurt.tended) [hurt.x, hurt.y, hurt.path] = [hx, hy, []];
      if (w.vehicles.some((o) => o.role === 4)) came = true;
    }
    expect(came).toBe(true);
    expect(hurt.tended).toBe(1);
    expect(hurt.hp).toBe(hurt.maxHp);
    expect(dead.tended).toBe(1);
    expect(dead.hp).toBe(0);
  });

  it('no one comes while the shooting goes on nearby', () => {
    const w = city();
    const a = w.units.find((u) => u.kind === AGENT)!;
    const hurt = spawn(w, CIVILIAN, a.x + 4000, a.y);
    hurt.hp = 10;
    for (let i = 0; i < EMS.ambulanceDelay + 200; i++) {
      if (i % 50 === 0) w.incidents.push({ id: 900000 + i, tick: w.tick, kind: 0, x: a.x, y: a.y, life: 200 } as never);
      step(w);
    }
    expect(w.vehicles.some((o) => o.role === 4)).toBe(false);
    expect(w.calls.length).toBeGreaterThan(0);
  });

  it('is off unless asked for', () => {
    const w = city({ ems: false });
    const v = w.vehicles.find((o) => o.mode === PARKED)!;
    damageCar(w, v, VEHICLE.hp - VEHICLE.burnAt);
    run(w, 200);
    expect(w.calls.length).toBe(0);
  });

  it('a call in progress survives a save and load', () => {
    const w = city();
    const v = w.vehicles.find((o) => o.mode === PARKED)!;
    damageCar(w, v, VEHICLE.hp - VEHICLE.burnAt);
    run(w, EMS.fireDelay + 40);
    expect(w.calls.length).toBe(1);
    const w2 = restore(snapshot(w));
    w2.map = w.map;
    w2.vision = w.vision;
    expect(hashWorld(w2)).toBe(hashWorld(w));
    run(w, 100);
    run(w2, 100);
    expect(hashWorld(w2)).toBe(hashWorld(w));
  });
});
