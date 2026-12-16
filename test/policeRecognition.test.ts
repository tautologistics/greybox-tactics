// SPDX-License-Identifier: Apache-2.0
// When agents treat police as a threat, and how police and gang recognition of agents wears off.
import { describe, expect, it } from 'vitest';
import { AWARE, POLICE_AWARE, STANCES } from '#theme/content/combat.ts';
import { HOSTILE, ONE } from '../src/sim/index.ts';
import { POLICE, createWorld, heatOf, issue, makeVision, step, tileCenter, type GameMap, type Unit, type World } from '../src/sim/index.ts';
import { isEnemy } from '../src/sim/lineOfFire.ts';

const COVERT = STANCES.findIndex((s) => s.id === 'covert');

function openMap(w: number, h: number): GameMap {
  return { w, h, seed: 0, blocked: new Uint8Array(w * h), height: new Uint8Array(w * h), spawnX: 1, spawnY: 1 };
}

/** One sturdy agent and one officer six tiles away, in the officer's squad's area. */
function street(): { w: World; a: Unit; c: Unit } {
  const w = createWorld({ seed: 5, agents: 1, civilians: 0, incidents: false, size: 64, police: true });
  w.map = openMap(40, 24);
  w.vision = makeVision(w.map);
  const a = w.units[0];
  a.x = tileCenter(10);
  a.y = tileCenter(10);
  a.hp = a.maxHp = 1e7;
  issue(w, { t: 'spawn', kind: POLICE, x: tileCenter(16), y: tileCenter(10) });
  const c = w.units[1];
  c.hp = c.maxHp = 1e7;
  c.group = w.nextGroup++; // a real police squad number, as dispatch gives
  w.squads.push({ group: c.group, x: c.x, y: c.y, until: 1e7, exitX: c.x, exitY: c.y, leaving: 0 });
  return { w, a, c };
}

/** Seen wanted, then the wanted time runs out and the agent holds its fire. */
function recognised(stance: number): { w: World; a: Unit; c: Unit } {
  const r = street();
  issue(r.w, { t: 'stance', ids: [r.a.id], stance });
  r.a.wanted = r.w.tick + 40;
  for (let i = 0; i < 40; i++) step(r.w);
  r.a.wanted = 0;
  r.a.cooldown = 1e7;
  return r;
}

function ticksUntilForgotten(r: { w: World; c: Unit }): number {
  for (let i = 0; i < 3000; i++) {
    if (heatOf(r.w, r.c.group).meter < AWARE.know) return i;
    step(r.w);
  }
  return -1;
}

describe('police as a threat', () => {
  it('recognition alone is no reason to shoot an officer; an officer going after the agent is', () => {
    const { w, a, c } = street();
    const heat = heatOf(w, c.group);
    heat.meter = AWARE.max;
    heat.knownAt = w.tick;
    c.alert = 0;
    expect(isEnemy(w, a, c)).toBe(false);
    c.alert = 1; // hunting the agent it knows
    expect(isEnemy(w, a, c)).toBe(true);
    heat.meter = 0; // alert about something else entirely
    expect(isEnemy(w, a, c)).toBe(false);
    a.wanted = w.tick + 100; // wanted: every officer is a threat
    c.alert = 0;
    expect(isEnemy(w, a, c)).toBe(true);
  });
});

describe('police recognition', () => {
  it('wears off while they watch, once nobody is wanted', () => {
    const r = recognised(1);
    expect(heatOf(r.w, r.c.group).meter).toBe(AWARE.max);
    const t = ticksUntilForgotten(r);
    expect(t).toBeGreaterThan(POLICE_AWARE.forget - 40);
    expect(t).toBeLessThan(POLICE_AWARE.forget + 400);
    // a stranger again: an Engage agent draws no suspicion, and gets no shots
    for (let i = 0; i < 300; i++) step(r.w);
    expect(heatOf(r.w, r.c.group).meter).toBe(0);
    const shots: typeof r.w.shots = [];
    for (let i = 0; i < 60; i++) {
      step(r.w);
      for (const sh of r.w.shots) if (sh.tick === r.w.tick - 1) shots.push(sh);
    }
    expect(shots.some((s) => s.to === r.a.id)).toBe(false);
  });

  it('recognition earned by suspicion wears off too', () => {
    const r = street();
    issue(r.w, { t: 'stance', ids: [r.a.id], stance: 2 }); // Pursue: they grow suspicious
    r.a.cooldown = 1e7;
    let t = 0;
    while (!r.c.alert && t++ < 1500) step(r.w);
    expect(r.c.alert).toBe(1);
    issue(r.w, { t: 'stance', ids: [r.a.id], stance: 1 }); // calm down to Engage
    expect(heatOf(r.w, r.c.group).knownAt).toBeDefined();
    expect(ticksUntilForgotten(r)).toBeGreaterThan(0);
  });

  it('a remembered Covert agent is recognised only up close; Covert does not speed up forgetting', () => {
    const near = (m: number): boolean => {
      const r = street();
      const heat = heatOf(r.w, r.c.group);
      heat.meter = AWARE.max;
      heat.knownAt = r.w.tick;
      issue(r.w, { t: 'stance', ids: [r.a.id], stance: COVERT });
      r.a.x = r.c.x - m * 1000;
      r.a.cooldown = 1e7;
      for (let i = 0; i < 20; i++) step(r.w);
      return r.c.alert === 1;
    };
    // police notice Covert agents from 45% of 26 m; remembered ones only from half that
    expect(near(4)).toBe(true);
    expect(near(9)).toBe(false);
    const engage = ticksUntilForgotten(recognised(1));
    const covert = ticksUntilForgotten(recognised(COVERT));
    expect(Math.abs(covert - engage)).toBeLessThan(20);
  });
});

describe('gang recognition', () => {
  /** A Covert agent and an unarmed gang pair (group 5) that knows it from a fight just now. */
  function gang(m: number): { w: World; a: Unit; hs: Unit[] } {
    const w = createWorld({ seed: 3, agents: 1, civilians: 0, incidents: false, size: 64 });
    w.map = openMap(64, 32);
    w.vision = makeVision(w.map);
    const a = w.units[0];
    a.hp = a.maxHp = 1e7;
    a.cooldown = 1e7;
    issue(w, { t: 'stance', ids: [a.id], stance: COVERT });
    const hs: Unit[] = [];
    for (const ty of [16, 18]) {
      issue(w, { t: 'spawn', kind: HOSTILE, x: tileCenter(30), y: tileCenter(ty) });
      const h = w.units[w.units.length - 1];
      h.group = 5;
      h.weapon = -1;
      h.inv = [];
      h.idle = 1e9;
      h.fx = -ONE;
      h.fy = 0;
      hs.push(h);
    }
    a.x = hs[0].x - m * 1000;
    a.y = hs[0].y;
    a.postX = a.x;
    a.postY = a.y;
    const heat = heatOf(w, 5);
    heat.meter = AWARE.max;
    heat.knownAt = w.tick;
    heat.seen = w.tick;
    return { w, a, hs };
  }

  it('a remembered Covert agent is recognised only up close', () => {
    const near = gang(3);
    for (let i = 0; i < 20; i++) step(near.w);
    expect(near.hs[0].alert).toBe(1);
    const far = gang(8); // inside the 10.8 m Covert notice range, outside half of it
    for (let i = 0; i < 20; i++) step(far.w);
    expect(far.hs[0].alert).toBe(0);
  });

  it('wears off while they watch', () => {
    const { w, a, hs } = gang(3);
    let t = 0;
    while (heatOf(w, 5).meter >= AWARE.know && t++ < 2000) step(w);
    expect(t).toBeGreaterThan(AWARE.forget - 40);
    expect(t).toBeLessThan(AWARE.forget + 400);
    // a Covert agent they no longer know walks past
    for (let i = 0; i < 300; i++) step(w);
    expect(heatOf(w, 5).meter).toBe(0);
    expect(a.hp).toBe(a.maxHp);
    expect(hs.every((h) => h.hp > 0)).toBe(true);
  });
});
