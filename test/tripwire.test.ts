// SPDX-License-Identifier: Apache-2.0
// Tripwire mines: a tap on a wall (or just in front of it) picks the face;
// an agent walks there and fixes the mine to it; it goes live a while later,
// once nobody is on its line, and the first person on foot who comes onto the
// line sets it off. People beside the line don't, and agents are spared unless
// TRIP.anyone is 1. A mine survives a save.
import { describe, expect, it } from 'vitest';
import { TRIP } from '#theme/content/combat.ts';
import { inProximity, onTripLine, proximitySpot, tripSpot } from '../src/sim/grenades.ts';
import { CIVILIAN, NEVER, PROXIMITY, TRIPWIRE, createWorld, type GameMap, hashWorld, issue, restore, snapshot, step, type World } from '../src/sim/index.ts';
import type { Unit } from '../src/sim/unit.ts';

function openMap(w: number, h: number): GameMap {
  return { w, h, seed: 0, blocked: new Uint8Array(w * h), height: new Uint8Array(w * h), low: new Uint8Array(w * h), spawnX: 1, spawnY: 1 };
}

const mm = (tiles: number): number => Math.round(tiles * 1000);

/** An open 40 x 40 tile yard with a building from x 18 to 22, y 15 to 26,
 *  one agent at (10.5, 20.5), and a way to put a bystander (a civilian, so
 *  nobody opens fire) anywhere. */
function yard(): { w: World; agent: Unit; person: (x: number, y: number) => Unit } {
  const w = createWorld({ seed: 3, agents: 1, civilians: 0, incidents: false, size: 64 });
  w.map = openMap(40, 40);
  for (let y = 15; y < 26; y++)
    for (let x = 18; x < 22; x++) {
      w.map.blocked[y * w.map.w + x] = 1;
      w.map.height[y * w.map.w + x] = 90;
    }
  w.vehicles = [];
  const agent = w.units[0];
  Object.assign(agent, { x: mm(10.5), y: mm(20.5), layer: 0, ride: 0, moving: false, path: [], postX: mm(10.5), postY: mm(20.5) });
  let next = 900;
  const person = (x: number, y: number): Unit => {
    const unit: Unit = { ...agent, id: next++, kind: CIVILIAN, x, y, goalX: x, goalY: y, group: 0, nerve: -1, frags: 0, smokes: 0, flashes: 0, stickies: 0, charges: 0, trips: 0, inv: [], ammo: [...agent.ammo], path: [], legs: [], loot: [] };
    w.units.push(unit);
    return unit;
  };
  return { w, agent, person };
}

function stepUntil(w: World, done: () => boolean, most = 2000): void {
  for (let i = 0; i < most && !done(); i++) step(w);
}

/** Keep a civilian where they are put (they would wander or run). */
function hold(unit: Unit, x: number, y: number): void {
  Object.assign(unit, { x, y, goalX: x, goalY: y, moving: false, path: [] });
}

describe('tripwire mine', () => {
  it('picks the wall face from a tap on the wall or just in front of it', () => {
    const { w } = yard();
    const spot = { x: 0, y: 0, dx: 0, dy: 0 };
    // on the wall, near its west face
    expect(tripSpot(w, mm(18.2), mm(20.4), spot)).toBe(true);
    expect(spot).toEqual({ x: 18000 - 150, y: 20400, dx: -1, dy: 0 });
    // on the street just in front of it
    expect(tripSpot(w, mm(17.7), mm(20.4), spot)).toBe(true);
    expect(spot).toEqual({ x: 18000 - 150, y: 20400, dx: -1, dy: 0 });
    // the north face, kept clear of the corner
    expect(tripSpot(w, mm(18.05), mm(14.8), spot)).toBe(true);
    expect(spot).toEqual({ x: 18200, y: 15000 - 150, dx: 0, dy: -1 });
    // out in the open: no wall
    expect(tripSpot(w, mm(15.5), mm(20.5), spot)).toBe(false);
    // inside the building, with no open street beside its tile
    expect(tripSpot(w, mm(19.5), mm(20.5), spot)).toBe(false);
  });

  it('the agent walks there and fixes it to the face; it goes live, and someone walking into the line sets it off', () => {
    const { w, agent, person } = yard();
    issue(w, { t: 'plant', ids: [agent.id], mode: 3, x: mm(18.2), y: mm(20.5) });
    expect(agent.plant).toBe(3);
    expect([agent.plantX, agent.plantY]).toEqual([18000 - 150, mm(20.5)]);
    stepUntil(w, () => w.throws.length > 0);
    const mine = w.throws[0];
    expect(mine.kind).toBe(TRIPWIRE);
    expect(mine.wall).toBe(1);
    expect([mine.x, mine.y, mine.ox, mine.oy]).toEqual([18000 - 150, mm(20.5), -1024, 0]);
    expect(mine.goes).toBe(NEVER);
    expect(agent.trips).toBe(TRIP.agent - 1);
    // the planter walks back the way they came, off the line
    stepUntil(w, () => !agent.moving && w.tick > mine.touch + 5);
    expect(agent.x).toBeLessThan(mm(12));
    expect(mine.goes).toBe(NEVER);
    // someone two paces off to the side of the line doesn't set it off
    const walker = person(mm(16.5), mm(21.5));
    for (let i = 0; i < 20; i++) {
      hold(walker, mm(16.5), mm(21.5));
      step(w);
    }
    expect(mine.goes).toBe(NEVER);
    // stepping onto it does
    hold(walker, mm(16.5), mm(20.6));
    const hp = walker.hp;
    step(w);
    expect(mine.goes).toBe(w.tick - 1 + TRIP.fuse);
    stepUntil(w, () => !w.throws.length);
    expect(walker.hp).toBeLessThan(hp);
    expect(agent.hp).toBe(agent.maxHp);
  });

  it('waits to go live while someone stands on its line', () => {
    const anyone = TRIP.anyone;
    TRIP.anyone = 1;
    try {
      const { w, agent } = yard();
      // within reach of the face: planted where they stand, on the line
      Object.assign(agent, { x: mm(17.2), y: mm(20.5), postX: mm(17.2), postY: mm(20.5) });
      issue(w, { t: 'plant', ids: [agent.id], mode: 3, x: mm(18.2), y: mm(20.5) });
      expect(agent.moving).toBe(false);
      stepUntil(w, () => w.throws.length > 0);
      const mine = w.throws[0];
      const liveAt = mine.touch;
      stepUntil(w, () => w.tick > liveAt + 30);
      // still not live: the planter is on the line
      expect(onTripLine(w, mine)).toBe(true);
      expect(mine.touch).toBeGreaterThan(w.tick - 2);
      expect(mine.goes).toBe(NEVER);
      // once they step off, it goes live, and nothing sets it off
      issue(w, { t: 'move', ids: [agent.id], x: mm(17.2), y: mm(24.5), formation: 'line', spacing: 1500, together: false });
      stepUntil(w, () => !agent.moving);
      const settled = mine.touch;
      for (let i = 0; i < 10; i++) step(w);
      expect(mine.touch).toBe(settled);
      expect(mine.goes).toBe(NEVER);
    } finally {
      TRIP.anyone = anyone;
    }
  });

  it('spares agents by default; with TRIP.anyone 1 they set it off too', () => {
    expect(TRIP.anyone).toBe(0);
    const { w, agent } = yard();
    issue(w, { t: 'plant', ids: [agent.id], mode: 3, x: mm(18.2), y: mm(20.5) });
    stepUntil(w, () => w.throws.length > 0);
    const mine = w.throws[0];
    stepUntil(w, () => !agent.moving && w.tick > mine.touch + 5);
    const anyone = TRIP.anyone;
    try {
      TRIP.anyone = 0;
      Object.assign(agent, { x: mm(16.5), y: mm(20.5), moving: false, path: [] });
      for (let i = 0; i < 5; i++) step(w);
      expect(mine.goes).toBe(NEVER);
      TRIP.anyone = 1;
      step(w);
      expect(mine.goes).not.toBe(NEVER);
    } finally {
      TRIP.anyone = anyone;
    }
  });

  it('a dragged trip line reaches as far as set, kept within its limits', () => {
    const { w, agent, person } = yard();
    issue(w, { t: 'plant', ids: [agent.id], mode: 3, x: mm(18.2), y: mm(20.5), reach: 5000 });
    stepUntil(w, () => w.throws.length > 0);
    const mine = w.throws[0];
    expect(mine.reach).toBe(5000);
    stepUntil(w, () => !agent.moving && w.tick > mine.touch + 5);
    expect(mine.goes).toBe(NEVER);
    // 4.5 m out from the face: past the usual 2 m, inside this one's 5 m
    person(mine.x - 4500, mine.y);
    step(w);
    expect(mine.goes).not.toBe(NEVER);
    // too long a drag is kept to the most
    const other = yard();
    issue(other.w, { t: 'plant', ids: [other.agent.id], mode: 3, x: mm(18.2), y: mm(20.5), reach: TRIP.lengthMax + 5000 });
    stepUntil(other.w, () => other.w.throws.length > 0);
    expect(other.w.throws[0].reach).toBe(TRIP.lengthMax);
  });

  it('only an agent carrying one plants one, at a wall face or on open ground', () => {
    const { w, agent } = yard();
    // inside the building: neither a face nor ground to stand on
    issue(w, { t: 'plant', ids: [agent.id], mode: 3, x: mm(19.5), y: mm(20.5) });
    expect(agent.plant).toBe(0);
    agent.trips = 0;
    issue(w, { t: 'plant', ids: [agent.id], mode: 3, x: mm(18.2), y: mm(20.5) });
    expect(agent.plant).toBe(0);
  });

  it('a mine, live or not, survives a save', () => {
    const { w, agent } = yard();
    issue(w, { t: 'plant', ids: [agent.id], mode: 3, x: mm(18.2), y: mm(20.5) });
    stepUntil(w, () => w.throws.length > 0);
    step(w);
    const copy = restore(snapshot(w));
    copy.map = w.map;
    expect(hashWorld(copy)).toBe(hashWorld(w));
    expect(copy.throws.map((thrown) => [thrown.kind, thrown.x, thrown.y, thrown.ox, thrown.oy, thrown.touch, thrown.goes])).toEqual(w.throws.map((thrown) => [thrown.kind, thrown.x, thrown.y, thrown.ox, thrown.oy, thrown.touch, thrown.goes]));
    expect(copy.units.find((unit) => unit.id === agent.id)!.trips).toBe(agent.trips);
  });

  // Chris (2026-12-19): "If the click is on a wall, then dragging out draws a
  // line, and it's a tripwire. If the click is on the ground, it's kind of
  // more like a proximity or landmine, and the dragging should be a red circle
  // that shows the trigger radius."
  it('set on open ground it is a proximity mine: anyone coming within its ring sets it off', () => {
    const { w, agent, person } = yard();
    expect(proximitySpot(w, mm(14.5), mm(20.5))).toBe(true);
    // just in front of a wall is a tripwire mine's spot, not a proximity mine's
    expect(proximitySpot(w, mm(17.7), mm(20.5))).toBe(false);
    issue(w, { t: 'plant', ids: [agent.id], mode: 3, x: mm(14.5), y: mm(20.5), reach: 2500 });
    expect(agent.plant).toBe(4);
    stepUntil(w, () => w.throws.length > 0);
    const mine = w.throws[0];
    expect(mine.kind).toBe(PROXIMITY);
    expect([mine.x, mine.y, mine.reach, mine.wall]).toEqual([mm(14.5), mm(20.5), 2500, 0]);
    expect(agent.trips).toBe(TRIP.agent - 1);
    // the planter, an agent, is spared; it goes live once they walk off
    stepUntil(w, () => !agent.moving && w.tick > mine.touch + 5);
    expect(mine.goes).toBe(NEVER);
    // someone 3 m off is outside its 2.5 m ring; at 2 m, in it
    const walker = person(mm(14.5), mm(23.5));
    for (let i = 0; i < 10; i++) {
      hold(walker, mm(14.5), mm(23.5));
      step(w);
    }
    expect(inProximity(w, mine)).toBe(false);
    expect(mine.goes).toBe(NEVER);
    hold(walker, mm(14.5), mm(22.5));
    const hp = walker.hp;
    step(w);
    expect(mine.goes).toBe(w.tick - 1 + TRIP.fuse);
    stepUntil(w, () => !w.throws.length);
    expect(walker.hp).toBeLessThan(hp);
  });

  it('a proximity mine waits to go live while someone is in its ring, and its ring is kept within its limits', () => {
    const { w, agent, person } = yard();
    issue(w, { t: 'plant', ids: [agent.id], mode: 3, x: mm(14.5), y: mm(20.5) });
    stepUntil(w, () => w.throws.length > 0);
    const mine = w.throws[0];
    expect(mine.reach).toBe(TRIP.ring);
    const stander = person(mm(15), mm(20.5));
    const liveAt = mine.touch;
    for (let i = 0; w.tick <= liveAt + 20 && i < 200; i++) {
      hold(stander, mm(15), mm(20.5));
      step(w);
    }
    expect(mine.goes).toBe(NEVER);
    expect(mine.touch).toBeGreaterThan(liveAt + 15);
    const other = yard();
    issue(other.w, { t: 'plant', ids: [other.agent.id], mode: 3, x: mm(14.5), y: mm(20.5), reach: TRIP.ringMax + 5000 });
    stepUntil(other.w, () => other.w.throws.length > 0);
    expect(other.w.throws[0].reach).toBe(TRIP.ringMax);
  });
});
