// Sticky bombs and planted charges: a sticky bomb sticks to the person it
// comes down by and goes where they go, then goes off; an agent walks to a
// spot to plant a charge and gives it up when ordered elsewhere; a timed
// charge goes off on its own, a remote one only when detonated; and all of
// it survives a save. A sticky bomb that hits a car rides along with it.
import { describe, expect, it } from 'vitest';
import { CHARGE, GRENADE, STICKY } from '../src/content/combat.ts';
import { AGENT, CHARGE_REMOTE, CHARGE_TIMED, CIVILIAN, STICKY_BOMB, createWorld, type GameMap, hashWorld, issue, makeVehicle, restore, snapshot, step, TRAFFIC, type World } from '../src/sim/index.ts';
import type { Unit } from '../src/sim/unit.ts';

function openMap(w: number, h: number): GameMap {
  return { w, h, seed: 0, blocked: new Uint8Array(w * h), height: new Uint8Array(w * h), low: new Uint8Array(w * h), spawnX: 1, spawnY: 1 };
}

const mm = (tiles: number): number => Math.round(tiles * 1000);

/** An open 40 x 40 tile yard with one agent at (10.5, 20.5), and a way to put
 *  a bystander (a civilian, so nobody opens fire) anywhere. */
function yard(): { w: World; agent: Unit; person: (x: number, y: number) => Unit } {
  const w = createWorld({ seed: 3, agents: 1, civilians: 0, incidents: false, size: 64 });
  w.map = openMap(40, 40);
  w.vehicles = [];
  const agent = w.units[0];
  Object.assign(agent, { x: mm(10.5), y: mm(20.5), layer: 0, ride: 0, moving: false, path: [], postX: mm(10.5), postY: mm(20.5) });
  let next = 900;
  const person = (x: number, y: number): Unit => {
    const unit: Unit = { ...agent, id: next++, kind: CIVILIAN, x, y, goalX: x, goalY: y, group: 0, nerve: -1, frags: 0, smokes: 0, flashes: 0, stickies: 0, charges: 0, inv: [], ammo: [...agent.ammo], path: [], legs: [], loot: [] };
    w.units.push(unit);
    return unit;
  };
  return { w, agent, person };
}

function stepUntil(w: World, done: () => boolean, most = 2000): void {
  for (let i = 0; i < most && !done(); i++) step(w);
}

describe('sticky bomb', () => {
  it('sticks to the person it comes down by, goes where they go, then goes off as a frag', () => {
    const { w, agent, person } = yard();
    const target = person(mm(15.5), mm(20.5));
    issue(w, { t: 'throw', ids: [agent.id], kind: STICKY_BOMB, x: target.x, y: target.y });
    expect(agent.stickies).toBe(STICKY.agent - 1);
    const thrown = w.throws[0];
    expect(thrown.kind).toBe(STICKY_BOMB);
    // no roll: it lies (or sticks) where it comes down
    expect([thrown.x, thrown.y]).toEqual([thrown.downX, thrown.downY]);
    expect(thrown.goes).toBe(thrown.touch + STICKY.fuse);
    stepUntil(w, () => w.tick > thrown.touch);
    expect(thrown.on).toBe(target.id);
    // wherever they go, it goes
    target.x += 3000;
    step(w);
    expect([thrown.x, thrown.y]).toEqual([target.x, target.y]);
    const hp = target.hp;
    stepUntil(w, () => !w.throws.length);
    expect(target.hp).toBeLessThan(hp - GRENADE.damage / 2);
  });

  it('sticks to a car it hits and rides along with it', () => {
    const { w, agent } = yard();
    const car = makeVehicle(77, mm(20), mm(20.5), 0, TRAFFIC);
    w.vehicles.push(car);
    issue(w, { t: 'throw', ids: [agent.id], kind: STICKY_BOMB, x: car.x, y: car.y });
    const thrown = w.throws[0];
    // keep the car still until it lands
    while (w.tick <= thrown.touch) {
      Object.assign(car, { x: mm(20), y: mm(20.5) });
      step(w);
    }
    expect(thrown.on).toBe(0);
    expect(thrown.car).toBe(77);
    // it keeps its place on the car as the car moves and turns
    const offset = Math.hypot(thrown.x - car.x, thrown.y - car.y);
    car.x += 3000;
    step(w);
    expect(Math.abs(Math.hypot(thrown.x - car.x, thrown.y - car.y) - offset)).toBeLessThan(3);
  });

  it('lies where it came down when nobody is near', () => {
    const { w, agent } = yard();
    issue(w, { t: 'throw', ids: [agent.id], kind: STICKY_BOMB, x: mm(20.5), y: mm(20.5) });
    const thrown = w.throws[0];
    stepUntil(w, () => w.tick > thrown.touch);
    expect(thrown.on).toBe(0);
    expect(thrown.car).toBe(0);
    expect([thrown.x, thrown.y]).toEqual([thrown.downX, thrown.downY]);
  });
});

describe('planted charges', () => {
  it('the agent walks there, sets it, and a timed one goes off on its own', () => {
    const { w, agent, person } = yard();
    issue(w, { t: 'plant', ids: [agent.id], mode: 1, x: mm(18.5), y: mm(20.5) });
    expect(agent.plant).toBe(1);
    expect(agent.moving).toBe(true);
    stepUntil(w, () => agent.planting > 0);
    expect(Math.hypot(agent.x - mm(18.5), agent.y - mm(20.5))).toBeLessThanOrEqual(CHARGE.reach);
    const setAt = agent.planting;
    stepUntil(w, () => w.throws.length > 0);
    // the step that set it has moved the clock on by one
    expect(w.tick - 1).toBe(setAt);
    const charge = w.throws[0];
    expect(charge.kind).toBe(CHARGE_TIMED);
    expect(charge.goes).toBe(setAt + CHARGE.timer);
    expect(agent.charges).toBe(CHARGE.agent - 1);
    expect(agent.plant).toBe(0);
    // walk off, and leave someone by it
    issue(w, { t: 'move', ids: [agent.id], x: mm(2.5), y: mm(20.5), formation: 'line', spacing: 1500, together: false });
    stepUntil(w, () => w.tick === charge.goes);
    // someone comes by it just as it goes off
    const near = person(mm(19.5), mm(21.5));
    const hp = near.hp;
    step(w);
    expect(w.throws.length).toBe(0);
    expect(near.hp).toBeLessThan(hp);
    expect(agent.hp).toBe(agent.maxHp);
  });

  it('a remote one waits until it is detonated', () => {
    const { w, agent, person } = yard();
    issue(w, { t: 'plant', ids: [agent.id], mode: 2, x: mm(18.5), y: mm(20.5) });
    stepUntil(w, () => w.throws.length > 0);
    expect(w.throws[0].kind).toBe(CHARGE_REMOTE);
    issue(w, { t: 'move', ids: [agent.id], x: mm(2.5), y: mm(20.5), formation: 'line', spacing: 1500, together: false });
    for (let i = 0; i < CHARGE.timer + 100; i++) step(w);
    expect(w.throws.length).toBe(1);
    // someone comes by it just as it is set off
    const near = person(mm(19.5), mm(21.5));
    const hp = near.hp;
    issue(w, { t: 'detonate' });
    step(w);
    expect(w.throws.length).toBe(0);
    expect(near.hp).toBeLessThan(hp);
  });

  it('a new order calls it off, and a spot within reach is planted at once', () => {
    const { w, agent } = yard();
    issue(w, { t: 'plant', ids: [agent.id], mode: 1, x: mm(25.5), y: mm(20.5) });
    for (let i = 0; i < 5; i++) step(w);
    issue(w, { t: 'move', ids: [agent.id], x: mm(10.5), y: mm(25.5), formation: 'line', spacing: 1500, together: false });
    expect(agent.plant).toBe(0);
    for (let i = 0; i < 200; i++) step(w);
    expect(w.throws.length).toBe(0);
    expect(agent.charges).toBe(CHARGE.agent);
    stepUntil(w, () => !agent.moving);
    issue(w, { t: 'plant', ids: [agent.id], mode: 2, x: agent.x + 500, y: agent.y });
    step(w);
    expect(agent.planting).toBe(w.tick - 1 + CHARGE.plant);
  });

  it('only agents carrying a charge plant one', () => {
    const { w, agent } = yard();
    agent.charges = 0;
    issue(w, { t: 'plant', ids: [agent.id], mode: 1, x: mm(18.5), y: mm(20.5) });
    expect(agent.plant).toBe(0);
    expect(agent.kind).toBe(AGENT);
  });
});

describe('saving', () => {
  it('a stuck bomb, a charge being planted and a remote charge survive a save', () => {
    const { w, agent, person } = yard();
    issue(w, { t: 'plant', ids: [agent.id], mode: 2, x: mm(18.5), y: mm(20.5) });
    stepUntil(w, () => w.throws.length > 0);
    for (let i = 0; i < 60; i++) step(w);
    const target = person(mm(22.5), mm(20.5));
    issue(w, { t: 'throw', ids: [agent.id], kind: STICKY_BOMB, x: target.x, y: target.y });
    expect(w.throws.length).toBe(2);
    const t1 = w.throws[1];
    // hold them where it comes down (a civilian would run from the thrower)
    while (w.tick <= t1.touch) {
      Object.assign(target, { x: t1.downX, y: t1.downY, moving: false, path: [] });
      step(w);
    }
    expect(t1.on).toBe(target.id);
    issue(w, { t: 'plant', ids: [agent.id], mode: 1, x: mm(12.5), y: mm(20.5) });
    step(w);
    const copy = restore(snapshot(w));
    // a save rebuilds the town's map from its seed; this yard is hand-made
    copy.map = w.map;
    expect(hashWorld(copy)).toBe(hashWorld(w));
    expect(copy.throws.map((thrown) => [thrown.kind, thrown.on, thrown.goes])).toEqual(w.throws.map((thrown) => [thrown.kind, thrown.on, thrown.goes]));
    const saved = copy.units.find((unit) => unit.id === agent.id)!;
    expect([saved.stickies, saved.charges, saved.plant, saved.plantX, saved.plantY, saved.planting]).toEqual([agent.stickies, agent.charges, agent.plant, agent.plantX, agent.plantY, agent.planting]);
    expect(agent.plant).toBe(1);
  });
});
