// SPDX-License-Identifier: Apache-2.0
// Distraction (hunting a noise, working a scene) shrinks how far gangs and
// police recognise agents; a remembered Covert agent isn't shot at from
// further than they'd be recognised; police hold fire near bystanders.
import { describe, expect, it } from 'vitest';
import { AWARE, POLICE_AWARE, POLICE_CROWD, STANCES, UNIT_TYPES } from '#theme/content/combat.ts';
import { HOSTILE, ONE, POLICE, createWorld, heatOf, issue, makeVision, step, tileCenter, type GameMap, type Unit, type World } from '../src/sim/index.ts';
import { gangDistracted, gangReach } from '../src/sim/gangs.ts';
import { isEnemy } from '../src/sim/lineOfFire.ts';
import { bystandersInWay, policeDistracted, policeHoldsFire, policeReach } from '../src/sim/police.ts';
import { addUnit } from '../src/sim/spawning.ts';
import { CIVILIAN, FLEEING, typeOf } from '../src/sim/unit.ts';

const COVERT = STANCES.findIndex((s) => s.id === 'covert');
const ENGAGE = STANCES.findIndex((s) => s.id === 'engage');

function openMap(w: number, h: number): GameMap {
  return { w, h, seed: 0, blocked: new Uint8Array(w * h), height: new Uint8Array(w * h), spawnX: 1, spawnY: 1 };
}

/** One agent `m` metres in front of an unarmed gang member (group 5) facing it. */
function gangField(m: number, stance: number): { w: World; a: Unit; h: Unit } {
  const w = createWorld({ seed: 3, agents: 1, civilians: 0, incidents: false, size: 64 });
  w.map = openMap(64, 32);
  w.vision = makeVision(w.map);
  const a = w.units[0];
  a.hp = a.maxHp = 1e7;
  a.cooldown = 1e7;
  issue(w, { t: 'stance', ids: [a.id], stance });
  issue(w, { t: 'spawn', kind: HOSTILE, x: tileCenter(40), y: tileCenter(16) });
  const h = w.units[w.units.length - 1];
  h.group = 5;
  h.weapon = -1;
  h.inv = [];
  h.idle = 1e9;
  h.fx = -ONE;
  h.fy = 0;
  a.x = h.x - m * 1000;
  a.y = h.y;
  a.postX = a.x;
  a.postY = a.y;
  return { w, a, h };
}

/** Alerted by something it heard at its own feet, so it stays put. */
function hearsNoise(w: World, h: Unit): void {
  h.alert = 1;
  h.lastX = h.x;
  h.lastY = h.y;
  h.alertTick = w.tick + 1e6;
}

describe('gangs', () => {
  it("don't shoot a remembered Covert agent from further than they'd recognise them", () => {
    const { w, a, h } = gangField(8, COVERT);
    h.alert = 1;
    const heat = heatOf(w, 5);
    heat.meter = AWARE.max;
    heat.knownAt = w.tick;
    expect(isEnemy(w, h, a)).toBe(false); // 8 m: beyond half the 10.8 m Covert reach
    a.x = h.x - 3000;
    expect(isEnemy(w, h, a)).toBe(true);
    a.x = h.x - 8000;
    heat.knownAt = undefined; // suspicion just reached "knows": full reach
    expect(isEnemy(w, h, a)).toBe(true);
  });

  it('hunting a noise shrinks how far they recognise agents', () => {
    const { w, a, h } = gangField(18, ENGAGE);
    hearsNoise(w, h);
    expect(gangDistracted(w, h)).toBe(true);
    expect(gangReach(w, h, a, 0)).toBe(Math.trunc((UNIT_TYPES[1].spot * AWARE.distractedPct) / 100));
    for (let i = 0; i < 20; i++) step(w);
    expect(heatOf(w, 5).meter).toBe(0); // 18 m is outside 60% of 24 m
    a.x = h.x - 12000;
    for (let i = 0; i < 20; i++) step(w);
    expect(heatOf(w, 5).meter).toBe(AWARE.max);
  });

  it('an undistracted member recognises the same agent from 18 m', () => {
    const { w, h } = gangField(18, ENGAGE);
    expect(gangDistracted(w, h)).toBe(false);
    for (let i = 0; i < 20; i++) step(w);
    expect(heatOf(w, 5).meter).toBe(AWARE.max);
  });
});

/** An officer of a squad working a scene, and an agent 6 m off. */
function scene(): { w: World; a: Unit; c: Unit } {
  const w = createWorld({ seed: 5, agents: 1, civilians: 0, incidents: false, size: 64, police: true });
  w.map = openMap(40, 24);
  w.vision = makeVision(w.map);
  const a = w.units[0];
  a.x = tileCenter(10);
  a.y = tileCenter(10);
  issue(w, { t: 'spawn', kind: POLICE, x: tileCenter(16), y: tileCenter(10) });
  const c = w.units[1];
  c.group = w.nextGroup++;
  w.squads.push({ group: c.group, x: c.x, y: c.y, until: 1e7, exitX: c.x, exitY: c.y, leaving: 0 });
  return { w, a, c };
}

describe('police', () => {
  it('working a scene shrinks how far an officer notices people', () => {
    const { w, a, c } = scene();
    issue(w, { t: 'stance', ids: [a.id], stance: ENGAGE });
    expect(policeDistracted(w, c)).toBe(true);
    expect(policeReach(w, c, a)).toBe(Math.trunc((typeOf(POLICE).spot * POLICE_AWARE.distractedPct) / 100));
    c.alert = 1; // hunting: eyes open
    expect(policeDistracted(w, c)).toBe(false);
    c.alert = 0;
    heatOf(w, c.group).meter = AWARE.suspect; // suspicious of an agent: watching it
    expect(policeDistracted(w, c)).toBe(false);
  });

  it('hold fire more often the more bystanders are in the way, never always', () => {
    const { w, a, c } = scene();
    const held = (): number => {
      let n = 0;
      const t0 = w.tick;
      for (let i = 0; i < 2000; i++) {
        w.tick = t0 + i;
        if (policeHoldsFire(w, c, a)) n++;
      }
      w.tick = t0;
      return n / 2000;
    };
    expect(held()).toBe(0);
    const near = addUnit(w, CIVILIAN, a.x + 1000, a.y + 1000);
    expect(bystandersInWay(w, c, a)).toBe(100);
    expect(held()).toBeGreaterThan(0.15);
    expect(held()).toBeLessThan(0.25);
    // one in the line of fire, halfway, counts too; far off to the side doesn't
    addUnit(w, CIVILIAN, (a.x + c.x) / 2, a.y + 800);
    addUnit(w, CIVILIAN, (a.x + c.x) / 2, a.y + 5000);
    expect(bystandersInWay(w, c, a)).toBe(200);
    near.mood = FLEEING;
    expect(bystandersInWay(w, c, a)).toBe(100 + POLICE_CROWD.fleeingPct);
    for (let i = 0; i < 4; i++) addUnit(w, CIVILIAN, a.x - 1000, a.y + i * 500);
    const most = held();
    expect(most).toBeGreaterThan(POLICE_CROWD.maxHold / 100 - 0.05);
    expect(most).toBeLessThan(POLICE_CROWD.maxHold / 100 + 0.05);
  });
});
