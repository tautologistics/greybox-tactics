// When agents treat police as a threat, and how police recognition of agents wears off.
import { describe, expect, it } from 'vitest';
import { AWARE, POLICE_AWARE, STANCES } from '../src/content/combat.ts';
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

  it('wears off faster while the squad is Covert', () => {
    const engage = ticksUntilForgotten(recognised(1));
    const covert = ticksUntilForgotten(recognised(COVERT));
    expect(covert).toBeGreaterThan(0);
    expect(covert).toBeLessThan(engage);
  });
});
