// SPDX-License-Identifier: Apache-2.0
// Police wanted level, and gangs passing word of the squad to each other.
import { describe, expect, it } from 'vitest';
import { POLICE_HEAT, POLICE_RESPONSE, GANG_WORD, AWARE, UNIT_TYPES } from '#theme/content/combat.ts';
import {
  AGENT,
  CAR_POLICE,
  HOSTILE,
  PARKED,
  POLICE,
  createWorld,
  damageCar,
  makeVehicle,
  hashWorld,
  heatOf,
  issue,
  makeVision,
  restore,
  snapshot,
  step,
  tileCenter,
  wantedLevel,
  type GameMap,
  type World,
} from '../src/sim/index.ts';

const run = (w: World, n: number) => {
  for (let i = 0; i < n; i++) step(w);
};

function openMap(w: number, h: number): GameMap {
  return { w, h, seed: 0, blocked: new Uint8Array(w * h), height: new Uint8Array(w * h), spawnX: 1, spawnY: 1 };
}

/** One agent with a long rifle on open ground, police on but none called in. */
function shootingRange() {
  const w = createWorld({ seed: 4, agents: 1, civilians: 0, incidents: false, size: 64, police: true, dispatch: false });
  w.map = openMap(64, 24);
  w.vision = makeVision(w.map);
  const a = w.units.find((u) => u.kind === AGENT)!;
  a.x = tileCenter(4);
  a.y = tileCenter(10);
  a.inv = [2];
  a.weapon = 2;
  return { w, a };
}

describe('who is wanted (2026-12-16: only for firing on police, or in their sight)', () => {
  it('shooting a gang member with no officer watching makes nobody wanted and earns no stars', () => {
    const { w, a } = shootingRange();
    issue(w, { t: 'spawn', kind: HOSTILE, x: tileCenter(14), y: tileCenter(10) });
    step(w);
    const h = w.units[w.units.length - 1];
    issue(w, { t: 'attack', ids: [a.id], target: h.id });
    run(w, 120);
    expect(a.wanted).toBeLessThan(w.tick);
    // gangs still know a Covert agent who fired
    expect(a.fired).toBeGreaterThan(w.tick);
    expect(w.wantedPts).toBe(0);
  });

  it('an officer who sees the shooting makes the shooter wanted', () => {
    const { w, a } = shootingRange();
    issue(w, { t: 'spawn', kind: HOSTILE, x: tileCenter(14), y: tileCenter(10) });
    issue(w, { t: 'spawn', kind: POLICE, x: tileCenter(6), y: tileCenter(14) });
    step(w);
    const h = w.units.find((u) => u.kind === HOSTILE)!;
    issue(w, { t: 'attack', ids: [a.id], target: h.id });
    run(w, 120);
    expect(a.wanted).toBeGreaterThan(w.tick);
  });

  it('a hit on a police car makes the shooter wanted and earns points', () => {
    const { w, a } = shootingRange();
    const car = makeVehicle(w.nextVehicle++, tileCenter(20), tileCenter(10), 0, PARKED);
    car.role = CAR_POLICE;
    w.vehicles.push(car);
    damageCar(w, car, 5, a);
    expect(a.wanted).toBeGreaterThan(w.tick);
    expect(w.wantedPts).toBe(POLICE_HEAT.hitPoliceCar);
  });
});

describe('police hear trouble (2026-12-16)', () => {
  it('officers on foot come to look at gunfire beyond their scene but within earshot', () => {
    const { w } = shootingRange();
    issue(w, { t: 'spawn', kind: POLICE, x: tileCenter(4), y: tileCenter(4) });
    step(w);
    const p = w.units[w.units.length - 1];
    p.group = 1000;
    const squad = { group: 1000, x: p.x, y: p.y, until: w.tick + 10, exitX: p.x, exitY: p.y, leaving: 0 };
    w.squads.push(squad);
    // 56 m off: past the 40 m that counts as their scene, inside gunfire's 70 m
    issue(w, { t: 'event', kind: 0, x: tileCenter(60), y: tileCenter(4) });
    step(w);
    expect(p.alert).toBe(1);
    expect(p.lastX).toBe(tileCenter(60));
    expect(squad.until).toBeGreaterThanOrEqual(w.tick + POLICE_RESPONSE.stay - 2);
  });

  it('a shot that misses an officer puts the squad on alert', () => {
    const { w, a } = shootingRange();
    issue(w, { t: 'spawn', kind: POLICE, x: tileCenter(14), y: tileCenter(10) });
    step(w);
    const p = w.units[w.units.length - 1];
    p.group = 1000;
    p.hp = p.maxHp = 100000;
    issue(w, { t: 'attack', ids: [a.id], target: p.id });
    run(w, 200);
    expect(p.alert).toBe(1);
    expect(a.wanted).toBeGreaterThan(w.tick);
    expect(w.wantedPts).toBeGreaterThanOrEqual(POLICE_HEAT.shotOfficer);
  });
});

describe('wanted level', () => {
  it('comes from points, and is at least 1 while an agent is wanted', () => {
    const w = createWorld({ seed: 3, size: 128, civilians: 0, hostiles: 0, police: true, incidents: false });
    const a = w.units.find((u) => u.kind === AGENT)!;
    expect(wantedLevel(w)).toBe(0);
    a.wanted = w.tick + 100;
    expect(wantedLevel(w)).toBe(1);
    w.wantedPts = POLICE_HEAT.at[2];
    expect(wantedLevel(w)).toBe(2);
    w.wantedPts = POLICE_HEAT.at[4];
    expect(wantedLevel(w)).toBe(4);
    w.opts.police = false;
    expect(wantedLevel(w)).toBe(0);
  });

  it('shooting an officer down earns points', () => {
    const w = createWorld({ seed: 4, agents: 1, civilians: 0, incidents: false, size: 64, police: true });
    w.map = openMap(48, 24);
    w.vision = makeVision(w.map);
    const a = w.units.find((u) => u.kind === AGENT)!;
    a.x = tileCenter(4);
    a.y = tileCenter(10);
    a.inv = [2];
    a.weapon = 2;
    issue(w, { t: 'spawn', kind: POLICE, x: tileCenter(14), y: tileCenter(10) });
    step(w);
    const p = w.units[w.units.length - 1];
    p.hp = 1;
    issue(w, { t: 'attack', ids: [a.id], target: p.id });
    run(w, 300);
    expect(p.hp).toBe(0);
    // the one shot that hit counts as a shot at an officer too
    expect(w.wantedPts).toBe(POLICE_HEAT.shotOfficer + POLICE_HEAT.hitOfficer + POLICE_HEAT.killOfficer);
    // 50 points: one officer shot dead reaches level 2
    expect(wantedLevel(w)).toBe(2);
  });

  it('points drain once nobody has been wanted for a while', () => {
    const w = createWorld({ seed: 3, size: 128, civilians: 0, hostiles: 0, police: true, incidents: false });
    w.wantedPts = POLICE_HEAT.at[2] + 10;
    w.wantedLast = w.tick;
    run(w, POLICE_HEAT.cool + 40);
    expect(w.wantedPts).toBeLessThan(POLICE_HEAT.at[2]);
    expect(wantedLevel(w)).toBe(1);
  });

  it('a hot wanted level sends extra, bigger, better-armed squads after the agents', () => {
    const w = createWorld({ seed: 5, size: 128, civilians: 0, hostiles: 0, police: true, incidents: false });
    const a = w.units.find((u) => u.kind === AGENT)!;
    w.wantedPts = POLICE_HEAT.at[3];
    const H = POLICE_HEAT;
    for (let i = 0; i < H.reinforce[3] + H.delay[3] + 20; i++) {
      a.wanted = w.tick + 400;
      step(w);
    }
    const cops = w.units.filter((u) => u.kind === POLICE && u.hp > 0);
    expect(cops.length).toBe(H.squad[3]);
    expect(cops.every((u) => u.maxHp === UNIT_TYPES[2].hp + H.armour[3])).toBe(true);
    expect(new Set(cops.map((u) => u.weapon))).toEqual(new Set(H.kit[3]));
  });

  it('a quiet squad gets no reinforcements', () => {
    const w = createWorld({ seed: 5, size: 128, civilians: 0, hostiles: 0, police: true, incidents: false });
    w.wantedPts = POLICE_HEAT.at[3];
    run(w, 1200);
    expect(w.units.filter((u) => u.kind === POLICE).length).toBe(0);
  });
});

describe('gangs pass word', () => {
  function gangs(): { w: World; near: number; far: number; src: number } {
    const w = createWorld({ seed: 6, agents: 1, civilians: 0, incidents: false, size: 256, hostiles: 0, police: false });
    w.map = openMap(200, 30);
    w.vision = makeVision(w.map);
    const a = w.units.find((u) => u.kind === AGENT)!;
    a.x = tileCenter(100);
    a.y = tileCenter(2);
    const at = [10, 40, 150];
    const ids = [11, 12, 13];
    for (let g = 0; g < 3; g++)
      for (let k = 0; k < 2; k++) {
        issue(w, { t: 'spawn', kind: HOSTILE, x: tileCenter(at[g] + k), y: tileCenter(20) });
        step(w);
        w.units[w.units.length - 1].group = ids[g];
      }
    return { w, src: 11, near: 12, far: 13 };
  }

  it('a squad that knows the agents tells nearby gangs after a delay', () => {
    const { w, src, near, far } = gangs();
    const h = heatOf(w, src);
    h.meter = AWARE.max;
    h.seen = w.tick;
    h.x = tileCenter(10);
    h.y = tileCenter(5);
    run(w, 12);
    expect(heatOf(w, near).meter).toBeLessThan(GANG_WORD.meter);
    run(w, GANG_WORD.delay);
    expect(heatOf(w, near).meter).toBeGreaterThanOrEqual(GANG_WORD.meter - 20);
    expect(heatOf(w, far).meter).toBe(0);
    expect(w.wordN).toBe(1);
    // word alone doesn't bring them running
    expect(w.units.filter((u) => u.group === near).every((u) => !u.alert)).toBe(true);
  });

  it('a hunting squad brings close gangs to help', () => {
    const { w, src, near } = gangs();
    for (const u of w.units) if (u.group === src) {
      u.alert = 1;
      u.alertTick = w.tick;
      u.lastX = tileCenter(25);
      u.lastY = tileCenter(20);
    }
    const h = heatOf(w, src);
    h.meter = AWARE.max;
    h.seen = w.tick;
    h.x = tileCenter(25);
    h.y = tileCenter(20);
    run(w, GANG_WORD.delay + 12);
    expect(w.units.filter((u) => u.group === near).every((u) => u.alert === 1)).toBe(true);
  });

  it('word in transit survives a save and load', () => {
    const { w, src } = gangs();
    const h = heatOf(w, src);
    h.meter = AWARE.max;
    h.seen = w.tick;
    run(w, 12);
    expect(w.warns.length).toBe(1);
    const w2 = restore(snapshot(w));
    expect(hashWorld(w2)).toBe(hashWorld(w));
    expect(w2.warns).toEqual(w.warns);
  });
});
