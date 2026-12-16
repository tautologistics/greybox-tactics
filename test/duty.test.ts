// SPDX-License-Identifier: Apache-2.0
// Location orders: fire on a spot, guard a post, patrol a ring.
import { describe, expect, it } from 'vitest';
import { DUTY, STANCES } from '#theme/content/combat.ts';
import {
  AGENT,
  DUTY_FIRE,
  DUTY_GUARD,
  DUTY_NONE,
  DUTY_PATROL,
  HOSTILE,
  ONE,
  createWorld,
  dist,
  hashWorld,
  issue,
  makeVision,
  restore,
  snapshot,
  step,
  tileCenter,
  type GameMap,
  type Unit,
  type World,
} from '../src/sim/index.ts';

function openMap(w: number, h: number): GameMap {
  return { w, h, seed: 0, blocked: new Uint8Array(w * h), height: new Uint8Array(w * h), spawnX: 1, spawnY: 1 };
}

function run(w: World, ticks: number): void {
  for (let i = 0; i < ticks; i++) step(w);
}

const COVERT = STANCES.findIndex((s) => s.id === 'covert');

/** One rifle agent at (5, 12) on an open 48x24 map. */
function field(): { w: World; a: Unit } {
  const w = createWorld({ seed: 3, agents: 1, civilians: 0, incidents: false, size: 64 });
  w.map = openMap(48, 24);
  w.vision = makeVision(w.map);
  const a = w.units.find((u) => u.kind === AGENT)!;
  a.x = tileCenter(5);
  a.y = tileCenter(12);
  a.inv = [2];
  a.weapon = 2;
  a.hp = a.maxHp = 100000;
  return { w, a };
}

function hostileAt(w: World, tx: number, ty: number): Unit {
  issue(w, { t: 'spawn', kind: HOSTILE, x: tileCenter(tx), y: tileCenter(ty) });
  const h = w.units[w.units.length - 1];
  h.weapon = -1;
  h.inv = [];
  return h;
}

describe('location orders', () => {
  it('fire here: a covert agent opens up on an enemy that has not noticed it', () => {
    const { w, a } = field();
    issue(w, { t: 'stance', ids: [a.id], stance: COVERT });
    const h = hostileAt(w, 25, 12);
    h.fx = ONE; // looking away
    h.fy = 0;
    run(w, 40);
    expect(h.hp).toBe(h.maxHp); // covert: holds fire on its own
    issue(w, { t: 'duty', ids: [a.id], duty: DUTY_FIRE, x: h.x, y: h.y });
    let shots = 0;
    for (let i = 0; i < 120 && h.hp > 0; i++) {
      step(w);
      shots += w.shots.filter((s) => s.tick === w.tick - 1 && s.from === a.id && s.to === h.id).length;
    }
    expect(shots).toBeGreaterThan(0);
  });

  it('fire here at a bare spot: rounds land round it and rattle whoever hides there', () => {
    const { w, a } = field();
    const h = hostileAt(w, 30, 12);
    h.fx = ONE;
    h.fy = 0;
    a.carry = 2; // gun already up and pointing at the spot: this is about where rounds land
    a.aimX = ONE;
    a.aimY = 0;
    // keep the hostile out of the zone so the agent can only shoot the spot
    issue(w, { t: 'duty', ids: [a.id], duty: DUTY_FIRE, x: tileCenter(29), y: tileCenter(12), r: 500 });
    let spot = 0;
    let peak = 0;
    for (let i = 0; i < 100; i++) {
      step(w);
      for (const s of w.shots) if (s.tick === w.tick - 1 && s.from === a.id && s.to === 0) spot++;
      peak = Math.max(peak, h.supp);
    }
    expect(spot).toBeGreaterThan(1);
    expect(peak).toBeGreaterThan(0);
    expect(h.alert).toBe(1);
    expect(dist(a.x, a.y, tileCenter(5), tileCenter(12))).toBeLessThan(1000); // stayed put
  });

  it('fire here out of reach: the agent closes in until it can shoot the spot', () => {
    const { w, a } = field();
    a.inv = [0]; // pistol
    a.weapon = 0;
    issue(w, { t: 'duty', ids: [a.id], duty: DUTY_FIRE, x: tileCenter(44), y: tileCenter(12) });
    let spot = 0;
    for (let i = 0; i < 400 && !spot; i++) {
      step(w);
      if (w.shots.some((s) => s.from === a.id && s.to === 0)) spot++;
    }
    expect(spot).toBe(1);
    expect(a.x).toBeGreaterThan(tileCenter(10));
  });

  it('guard: goes to the post, fights an intruder in the area, then comes back', () => {
    const { w, a } = field();
    issue(w, { t: 'stance', ids: [a.id], stance: COVERT });
    issue(w, { t: 'duty', ids: [a.id], duty: DUTY_GUARD, x: tileCenter(20), y: tileCenter(12), r: 12000 });
    run(w, 200);
    expect(dist(a.x, a.y, tileCenter(20), tileCenter(12))).toBeLessThan(1500);
    // an unarmed, tough intruder walks in from the far side
    const h = hostileAt(w, 40, 12);
    h.hp = h.maxHp = 120;
    issue(w, { t: 'stance', ids: [a.id], stance: COVERT });
    h.x = tileCenter(30);
    let hit = false;
    for (let i = 0; i < 200 && h.hp > 0; i++) {
      step(w);
      if (h.hp < h.maxHp) hit = true;
    }
    expect(hit).toBe(true);
    h.hp = 0;
    run(w, 300);
    expect(a.duty).toBe(DUTY_GUARD);
    expect(dist(a.x, a.y, tileCenter(20), tileCenter(12))).toBeLessThan(1500);
  });

  it('patrol: walks a ring round the spot, the squad spread out on it', () => {
    const { w, a } = field();
    issue(w, { t: 'spawn', kind: AGENT, x: tileCenter(6), y: tileCenter(12) });
    const b = w.units[w.units.length - 1];
    const cx = tileCenter(24);
    const cy = tileCenter(12);
    issue(w, { t: 'duty', ids: [a.id, b.id], duty: DUTY_PATROL, x: cx, y: cy, r: 8000 });
    expect(b.dutyLeg).toBe((a.dutyLeg + 4) & 7);
    run(w, 200);
    const legs = new Set<number>();
    let far = 0;
    for (let i = 0; i < 1200; i++) {
      step(w);
      legs.add(a.dutyLeg);
      far = Math.max(far, dist(a.x, a.y, cx, cy));
    }
    expect(legs.size).toBeGreaterThanOrEqual(6);
    expect(far).toBeLessThan(8000 + 2500);
    expect(dist(a.x, a.y, cx, cy)).toBeGreaterThan(4000);
  });

  it('a move, stop or attack order ends a location order; the order survives snapshot', () => {
    const w = createWorld({ seed: 5, civilians: 6, hostiles: 2 });
    const a = w.units.find((u) => u.kind === AGENT)!;
    issue(w, { t: 'duty', ids: [a.id], duty: DUTY_PATROL, x: a.x, y: a.y });
    expect(a.dutyR).toBe(DUTY.patrolRadius);
    run(w, 30);
    const copy = restore(snapshot(w));
    expect(hashWorld(copy)).toBe(hashWorld(w));
    run(w, 50);
    run(copy, 50);
    expect(hashWorld(copy)).toBe(hashWorld(w));
    issue(w, { t: 'stop', ids: [a.id] });
    expect(a.duty).toBe(DUTY_NONE);
    issue(w, { t: 'duty', ids: [a.id], duty: DUTY_GUARD, x: a.x, y: a.y });
    issue(w, { t: 'move', ids: [a.id], x: tileCenter(10), y: tileCenter(10), formation: 'line', spacing: 1500, together: false });
    expect(a.duty).toBe(DUTY_NONE);
  });
});
