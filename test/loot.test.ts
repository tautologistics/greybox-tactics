// SPDX-License-Identifier: Apache-2.0
// The pick-up list: which agent fetches which dropped gun, and when it stops.
import { describe, expect, it } from 'vitest';
import { GRENADE, SMOKE } from '#theme/content/combat.ts';
import { applyDamage } from '../src/sim/fighting.ts';
import {
  AGENT,
  createWorld,
  hashWorld,
  issue,
  makeVision,
  restore,
  snapshot,
  step,
  tileCenter,
  type GameMap,
  type World,
} from '../src/sim/index.ts';

function openMap(w: number, h: number): GameMap {
  return { w, h, seed: 0, blocked: new Uint8Array(w * h), height: new Uint8Array(w * h), spawnX: 1, spawnY: 1 };
}

function field(autoPickup = true): World {
  const w = createWorld({ seed: 9, agents: 2, civilians: 0, incidents: false, size: 64, autoPickup });
  w.map = openMap(48, 24);
  w.vision = makeVision(w.map);
  const [a, b] = w.units.filter((u) => u.kind === AGENT);
  a.x = tileCenter(4);
  a.y = tileCenter(10);
  b.x = tileCenter(4);
  b.y = tileCenter(20);
  a.inv = [1];
  a.weapon = 1;
  a.ammo[1] = 30;
  return w;
}

/** Three guns by a body at (20, 10), spread a little. */
function body(w: World): number[] {
  const ids: number[] = [];
  for (const [k, dx] of [[0, 0], [2, 1], [3, -1]] as const) {
    const id = w.nextDrop++;
    w.drops.push({ id, from: 99, weapon: k, ammo: 7, x: tileCenter(20) + dx * 600, y: tileCenter(10), tick: 0 });
    ids.push(id);
  }
  return ids;
}

const run = (w: World, n: number) => {
  for (let i = 0; i < n; i++) step(w);
};

describe('pick-up list', () => {
  it('the nearest listed agent fetches the chosen guns in turn and leaves the rest', () => {
    const w = field();
    const [a, b] = w.units.filter((u) => u.kind === AGENT);
    const [pistol, rifle, shotgun] = body(w);
    const bKit = [...b.inv];
    issue(w, { t: 'loot', ids: [b.id, a.id], drops: [rifle, pistol] });
    run(w, 400);
    expect(a.inv).toContain(2);
    expect(a.inv).toContain(0);
    expect(b.inv).toEqual(bKit);
    expect(a.pickup).toBe(0);
    expect(a.loot).toEqual([]);
    // the shotgun was not on the list: with auto pick-up on it goes only if walked over
    expect(w.drops.some((d) => d.id === shotgun) || a.inv.includes(3)).toBe(true);
  });

  it('with auto pick-up off, agents take only what they are sent for', () => {
    const w = field(false);
    const [a] = w.units.filter((u) => u.kind === AGENT);
    const [, rifle, shotgun] = body(w);
    issue(w, { t: 'loot', ids: [a.id], drops: [rifle] });
    run(w, 400);
    expect(a.inv).toEqual([1, 2]);
    expect(w.drops.map((d) => d.id)).toContain(shotgun);
    // walking straight over a gun leaves it lying there
    issue(w, { t: 'move', ids: [a.id], x: tileCenter(30), y: tileCenter(10), formation: 'line', spacing: 1500, together: false });
    run(w, 400);
    expect(w.drops.length).toBe(2);
  });

  it('skips a listed gun it can no longer carry', () => {
    const w = field();
    const [a] = w.units.filter((u) => u.kind === AGENT);
    a.inv = [1, 2, 4];
    const [pistol, rifle, shotgun] = body(w);
    issue(w, { t: 'loot', ids: [a.id], drops: [rifle, shotgun, pistol] });
    run(w, 500);
    expect(a.inv.filter((k) => k === 2).length).toBe(1);
    expect(a.inv.length).toBeLessThanOrEqual(4);
    expect(a.loot).toEqual([]);
    expect(a.pickup).toBe(0);
  });

  it('a new order calls off the rest of the list', () => {
    const w = field();
    const [a] = w.units.filter((u) => u.kind === AGENT);
    const [pistol, rifle] = body(w);
    issue(w, { t: 'loot', ids: [a.id], drops: [rifle, pistol] });
    run(w, 5);
    expect(a.loot).toEqual([pistol]);
    issue(w, { t: 'move', ids: [a.id], x: tileCenter(4), y: tileCenter(2), formation: 'line', spacing: 1500, together: false });
    run(w, 2);
    expect(a.loot).toEqual([]);
    expect(a.pickup).toBe(0);
  });

  it('a list in progress survives a save and load', () => {
    const w = field();
    const [a] = w.units.filter((u) => u.kind === AGENT);
    const [pistol, rifle] = body(w);
    issue(w, { t: 'loot', ids: [a.id], drops: [rifle, pistol] });
    run(w, 10);
    const w2 = restore(snapshot(w));
    expect(hashWorld(w2)).toBe(hashWorld(w));
    // restore rebuilds the city map from the seed; put the test's open field back
    w2.map = w.map;
    w2.vision = makeVision(w.map);
    w2.vision.seen.set(w.vision.seen);
    w2.vision.vis.set(w.vision.vis);
    run(w, 300);
    run(w2, 300);
    expect(hashWorld(w2)).toBe(hashWorld(w));
    expect(w2.units.find((u) => u.id === a.id)!.inv).toEqual(a.inv);
    expect(a.inv).toContain(2);
  });

  it('dropped guns remember whose body they fell from', () => {
    const w = field();
    issue(w, { t: 'spawn', kind: 2, x: tileCenter(30), y: tileCenter(10) });
    step(w);
    const h = w.units[w.units.length - 1];
    h.hp = 1;
    issue(w, { t: 'attack', ids: [w.units[0].id], target: h.id });
    run(w, 300);
    expect(h.hp).toBe(0);
    expect(w.drops.length).toBeGreaterThan(0);
    expect(w.drops.every((d) => d.from === h.id || d.from === 0)).toBe(true);
  });

  it('a fallen agent leaves its grenades, charges and mines; another tops up to what it set out with and leaves the rest', () => {
    const w = field(false);
    const [a, b] = w.units.filter((u) => u.kind === AGENT);
    // b falls carrying 2 frags and 1 smoke; a has thrown both its frags and has its smokes
    b.x = tileCenter(20);
    b.y = tileCenter(10);
    Object.assign(b, { frags: 2, smokes: 1, flashes: 0, stickies: 0, charges: 0, trips: 0 });
    a.frags = 0;
    a.smokes = SMOKE.agent;
    applyDamage(w, b, a, b.hp + 1000);
    const kit = w.drops.filter((d) => d.from === b.id && (d.kit ?? -1) >= 0);
    expect(kit.map((d) => [d.kit, d.count])).toEqual([[0, 2], [1, 1]]);
    issue(w, { t: 'loot', ids: [a.id], drops: kit.map((d) => d.id) });
    run(w, 600);
    // the frags fit (up to GRENADE.agent); the smoke didn't, so it is still there
    expect(a.frags).toBe(Math.min(2, GRENADE.agent));
    expect(a.smokes).toBe(SMOKE.agent);
    expect(w.drops.some((d) => d.kit === 1 && d.count === 1)).toBe(true);
    expect(a.pickup).toBe(0);
    expect(a.loot).toEqual([]);
  });

  it('kit only part taken keeps the rest on the ground, and survives a save', () => {
    const w = field(true);
    const [a] = w.units.filter((u) => u.kind === AGENT);
    a.frags = GRENADE.agent - 1;
    w.drops.push({ id: w.nextDrop++, from: 0, weapon: -1, ammo: 0, kit: 0, count: 3, x: tileCenter(8), y: tileCenter(10), tick: 0 });
    issue(w, { t: 'move', ids: [a.id], x: tileCenter(12), y: tileCenter(10), formation: 'line', spacing: 1500, together: false });
    run(w, 200);
    expect(a.frags).toBe(GRENADE.agent);
    expect(w.drops.find((d) => d.kit === 0)?.count).toBe(2);
    const w2 = restore(snapshot(w));
    expect(hashWorld(w2)).toBe(hashWorld(w));
  });
});
