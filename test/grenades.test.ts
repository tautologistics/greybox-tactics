// SPDX-License-Identifier: Apache-2.0
// Grenades and smoke: where a throw lands, the frag's blast and who it
// reaches, people running clear of a landed frag, smoke stopping sight and
// shots until it thins, gang members lobbing frags at agents out of sight,
// banking off walls and bouncing off walls, cars and people as they roll,
// and grenades surviving a save.
import { VEHICLE } from '#theme/content/vehicles.ts';
import { describe, expect, it } from 'vitest';
import { FLASH, GRENADE, SMOKE, STICKY } from '#theme/content/combat.ts';
import { gangThrow, grenadeStep, landingSpot, rollOn, rollTo, throwRange } from '../src/sim/grenades.ts';
import { ONE } from '../src/sim/math.ts';
import { clearLine, fireClear } from '../src/sim/lineOfFire.ts';
import { cloudRadius, smokeBlocks } from '../src/sim/smoke.ts';
import { AGENT, FLASHBANG, FRAG, HOSTILE, SMOKE_GRENADE, STICKY_BOMB, createWorld, type GameMap, hashWorld, issue, makeVehicle, restore, snapshot, step, TRAFFIC, type World } from '../src/sim/index.ts';
import { refreshVision } from '../src/sim/awareness.ts';
import { pinned } from '../src/sim/nerve.ts';
import type { Unit } from '../src/sim/unit.ts';

function openMap(w: number, h: number): GameMap {
  return { w, h, seed: 0, blocked: new Uint8Array(w * h), height: new Uint8Array(w * h), low: new Uint8Array(w * h), spawnX: 1, spawnY: 1 };
}

const mm = (tiles: number): number => Math.round(tiles * 1000);

/** An open 40 x 40 tile yard with one agent at (10.5, 20.5) and a gang member to copy from. */
function yard(): { w: World; agent: Unit; foe: (x: number, y: number) => Unit } {
  const w = createWorld({ seed: 3, agents: 1, civilians: 0, incidents: false, size: 64 });
  w.map = openMap(40, 40);
  w.vehicles = [];
  const agent = w.units[0];
  Object.assign(agent, { x: mm(10.5), y: mm(20.5), layer: 0, ride: 0, moving: false, path: [], postX: mm(10.5), postY: mm(20.5) });
  let next = 900;
  const foe = (x: number, y: number): Unit => {
    const unit: Unit = { ...agent, id: next++, kind: HOSTILE, x, y, group: 5, nerve: -1, frags: 0, smokes: 0, inv: [...agent.inv], ammo: [...agent.ammo], path: [], legs: [], loot: [] };
    w.units.push(unit);
    return unit;
  };
  return { w, agent, foe };
}

function wall(w: World, x: number, y0: number, y1: number, height = 60): void {
  for (let y = y0; y <= y1; y++) {
    w.map.blocked[y * w.map.w + x] = 1;
    w.map.height[y * w.map.w + x] = height;
  }
}

describe('throwing', () => {
  it('lands within the scatter of the spot, from the agent nearest it, one grenade an order', () => {
    const { w, agent } = yard();
    const far = { ...agent, id: 77, x: mm(2.5), y: mm(20.5), inv: [...agent.inv], ammo: [...agent.ammo], path: [], legs: [], loot: [] };
    w.units.push(far);
    issue(w, { t: 'throw', ids: [far.id, agent.id], kind: FRAG, x: mm(25.5), y: mm(20.5) });
    expect(w.throws.length).toBe(1);
    const thrown = w.throws[0];
    expect(thrown.by).toBe(agent.id);
    expect(agent.frags).toBe(GRENADE.agent - 1);
    expect(far.frags).toBe(GRENADE.agent);
    const off = (15000 * GRENADE.scatter) / 100;
    expect(Math.abs(thrown.downX - mm(25.5))).toBeLessThanOrEqual(off);
    expect(Math.abs(thrown.downY - mm(20.5))).toBeLessThanOrEqual(off);
    // then it rolls on, at most roll% of the throw, mostly onward
    const rolled = Math.hypot(thrown.x - thrown.downX, thrown.y - thrown.downY);
    expect(rolled).toBeLessThanOrEqual((17000 * GRENADE.roll * 1.05) / 100);
    expect(thrown.x).toBeGreaterThanOrEqual(thrown.downX);
    expect(thrown.lands).toBeGreaterThanOrEqual(thrown.touch);
    expect(thrown.goes).toBe(thrown.lands + GRENADE.fuse);
  });

  it('rolls no further than the last open tile before something blocked', () => {
    const { w } = yard();
    wall(w, 15, 18, 22, 10);
    const out = { x: 0, y: 0 };
    rollTo(w, mm(12.5), mm(20.5), mm(19.5), mm(20.5), out);
    expect(out).toEqual({ x: mm(14.5), y: mm(20.5) });
    // straight into it: it stays where it came down
    rollTo(w, mm(14.3), mm(20.5), mm(19.5), mm(20.5), out);
    expect(out).toEqual({ x: mm(14.3), y: mm(20.5) });
    // open ground: all the way
    rollTo(w, mm(12.5), mm(25.5), mm(16.5), mm(25.5), out);
    expect(out).toEqual({ x: mm(16.5), y: mm(25.5) });
  });

  it('throws no further than its range, and none once they are used up', () => {
    const { w, agent } = yard();
    agent.frags = 1;
    issue(w, { t: 'throw', ids: [agent.id], kind: FRAG, x: mm(39.5), y: mm(20.5) });
    expect(Math.abs(w.throws[0].downX - agent.x)).toBeLessThanOrEqual(GRENADE.range + (GRENADE.range * GRENADE.scatter) / 100);
    issue(w, { t: 'throw', ids: [agent.id], kind: FRAG, x: mm(20.5), y: mm(20.5) });
    expect(w.throws.length).toBe(1);
  });

  it('throws each kind as far as its own range, by weight', () => {
    // Chris (2026-12-16): every thrown item shared one range; now a light
    // flashbang goes furthest and a heavy sticky bomb least far
    expect(throwRange(FRAG)).toBe(GRENADE.range);
    expect(throwRange(FLASHBANG)).toBe(FLASH.range);
    expect(throwRange(SMOKE_GRENADE)).toBe(SMOKE.range);
    expect(throwRange(STICKY_BOMB)).toBe(STICKY.range);
    expect(FLASH.range).toBeGreaterThan(GRENADE.range);
    expect(GRENADE.range).toBeGreaterThan(SMOKE.range);
    expect(SMOKE.range).toBeGreaterThan(STICKY.range);
    const scatter = GRENADE.scatter;
    GRENADE.scatter = 0;
    try {
      for (const kind of [FRAG, FLASHBANG, SMOKE_GRENADE, STICKY_BOMB]) {
        const { w, agent } = yard();
        Object.assign(agent, { x: mm(2.5), frags: 1, flashes: 1, smokes: 1, stickies: 1 });
        // 37 m off, past every kind's reach: it comes down at its range exactly
        issue(w, { t: 'throw', ids: [agent.id], kind, x: mm(39.5), y: mm(20.5) });
        expect(w.throws[0].downX - agent.x).toBe(throwRange(kind));
      }
    } finally {
      GRENADE.scatter = scatter;
    }
  });

  it('sails over crates and cars but drops at the foot of a building', () => {
    const { w, agent } = yard();
    const out = { x: 0, y: 0 };
    wall(w, 14, 15, 25, 10); // a row of crates
    expect(landingSpot(w, agent.x, agent.y, 0, mm(20.5), mm(20.5), out)).toBe(true);
    expect(out.x).toBe(mm(20.5));
    wall(w, 17, 15, 25, 60); // a building wall
    expect(landingSpot(w, agent.x, agent.y, 0, mm(20.5), mm(20.5), out)).toBe(true);
    expect(out.x).toBe(mm(16.5));
  });

  it('tosses underhand when it comes down close with nothing in the way, overarm otherwise', () => {
    const near = yard();
    issue(near.w, { t: 'throw', ids: [near.agent.id], kind: FRAG, x: mm(14.5), y: mm(20.5) });
    expect(near.w.throws[0].under).toBe(1);
    const far = yard();
    issue(far.w, { t: 'throw', ids: [far.agent.id], kind: FRAG, x: mm(25.5), y: mm(20.5) });
    expect(far.w.throws[0].under).toBe(0);
    const crates = yard();
    wall(crates.w, 12, 15, 25, 10); // a low row of crates to lob over
    issue(crates.w, { t: 'throw', ids: [crates.agent.id], kind: FRAG, x: mm(14.5), y: mm(20.5) });
    expect(crates.w.throws[0].under).toBe(0);
    const copy = restore(snapshot(near.w));
    expect(copy.throws[0].under).toBe(1);
  });
});

describe('frag', () => {
  /** A frag that landed long ago and goes off now (nobody gets to run). */
  function goesNow(w: World, by: number, x: number, y: number): void {
    w.throws.push({ id: w.nextThrow++, kind: FRAG, by, x0: x, y0: y, downX: x, downY: y, touch: w.tick - 40, x, y, at: w.tick - 50, lands: w.tick - 40, goes: w.tick, on: 0, car: 0, ox: 0, oy: 0, wall: 0, bankX: 0, bankY: 0, bankT: -1, path: [], under: 0, reach: 0, layer: 0 });
    grenadeStep(w);
  }

  it('hurts less further out, nobody past its radius, and nobody behind a wall', () => {
    const { w, agent, foe } = yard();
    const near = foe(mm(20.5), mm(21.5));
    const mid = foe(mm(23.5), mm(20.5));
    const out = foe(mm(26.5), mm(20.5));
    const behind = foe(mm(20.5), mm(17.5));
    wall(w, 19, 18, 18);
    wall(w, 20, 18, 18);
    wall(w, 21, 18, 18);
    for (const unit of [near, mid, out, behind]) unit.hp = unit.maxHp = 1000;
    goesNow(w, agent.id, mm(20.5), mm(20.5));
    expect(near.hp).toBeLessThan(mid.hp);
    expect(mid.hp).toBeLessThan(1000);
    expect(out.hp).toBe(1000);
    expect(behind.hp).toBe(1000);
    // everyone close is rattled, even those it couldn't reach
    expect(behind.supp).toBeGreaterThan(0);
    expect(w.throws.length).toBe(0);
  });

  it('kills a gang member it lands next to who does not move', () => {
    const { w, agent, foe } = yard();
    const target = foe(mm(20.5), mm(20.5));
    goesNow(w, agent.id, mm(20.8), mm(20.5));
    expect(target.hp).toBe(0);
  });

  it('sends people near it running clear once it lands, so they take less', () => {
    const { w, agent } = yard();
    // a squadmate standing near the spot (no gang member, who would start a fight)
    const runner: Unit = { ...agent, id: 50, x: mm(21.5), y: mm(20.5), postX: mm(21.5), postY: mm(20.5), path: [], legs: [], loot: [], inv: [...agent.inv], ammo: [...agent.ammo] };
    w.units.push(runner);
    runner.hp = runner.maxHp = 1000;
    const stays = { hp: 1000 };
    agent.frags = 1;
    issue(w, { t: 'throw', ids: [agent.id], kind: FRAG, x: mm(21), y: mm(20.5) });
    const thrown = w.throws[0];
    while (w.tick <= thrown.lands + GRENADE.react) step(w);
    expect(runner.moving).toBe(true);
    while (w.tick <= thrown.goes) step(w);
    // standing still at that distance would have cost this much
    const d = Math.hypot(mm(21.5) - thrown.x, mm(20.5) - thrown.y);
    stays.hp -= Math.floor((GRENADE.damage * (GRENADE.radius - d)) / GRENADE.radius);
    expect(runner.hp).toBeGreaterThan(stays.hp);
  });
});

describe('flashbangs', () => {
  function flashNow(w: World, by: number, x: number, y: number): void {
    w.throws.push({ id: w.nextThrow++, kind: FLASHBANG, by, x0: x, y0: y, downX: x, downY: y, touch: w.tick - 40, x, y, at: w.tick - 50, lands: w.tick - 40, goes: w.tick, on: 0, car: 0, ox: 0, oy: 0, wall: 0, bankX: 0, bankY: 0, bankT: -1, path: [], under: 0, reach: 0, layer: 0 });
    grenadeStep(w);
  }

  it('dazes everyone in sight of it, longer up close, nobody behind a wall or past its radius', () => {
    const { w, agent, foe } = yard();
    const near = foe(mm(20.5), mm(21.5));
    const mid = foe(mm(26.5), mm(20.5));
    const out = foe(mm(30.5), mm(20.5));
    const behind = foe(mm(20.5), mm(17.5));
    wall(w, 19, 18, 18);
    wall(w, 20, 18, 18);
    wall(w, 21, 18, 18);
    flashNow(w, agent.id, mm(20.5), mm(20.5));
    expect(near.dazed).toBeGreaterThan(mid.dazed);
    expect(near.dazed).toBeLessThanOrEqual(FLASH.ticks);
    expect(mid.dazed).toBeGreaterThanOrEqual((FLASH.ticks * FLASH.edge) / 100);
    expect(out.dazed).toBe(0);
    expect(behind.dazed).toBe(0);
    // it hurts nobody, and the agent who threw it, 10 m off, is out of reach
    expect(near.hp).toBe(near.maxHp);
    expect(agent.dazed).toBe(0);
    expect(near.supp).toBe(FLASH.suppress);
  });

  it('is stopped by smoke between it and the eyes', () => {
    const { w, agent, foe } = yard();
    const hidden = foe(mm(27.5), mm(20.5));
    w.clouds.push({ id: 99, x: mm(24.5), y: mm(20.5), at: w.tick - SMOKE.grow, until: w.tick + SMOKE.ticks });
    flashNow(w, agent.id, mm(20.5), mm(20.5));
    expect(hidden.dazed).toBe(0);
  });

  it('leaves the dazed pinned, without a target, and unable to throw until it wears off', () => {
    const { w, agent, foe } = yard();
    const enemy = foe(mm(18.5), mm(20.5));
    enemy.alert = 1;
    enemy.frags = 1;
    flashNow(w, agent.id, mm(17.5), mm(20.5));
    expect(enemy.dazed).toBeGreaterThan(0);
    expect(pinned(enemy)).toBe(true);
    const ammoBefore = enemy.ammo.slice();
    for (let i = 0; i < 20; i++) {
      step(w);
      expect(enemy.target).toBe(0);
    }
    expect(enemy.ammo).toEqual(ammoBefore);
    expect(gangThrow(w, enemy)).toBe(false);
    const left = enemy.dazed;
    for (let i = 0; i < left; i++) step(w);
    expect(enemy.dazed).toBe(0);
  });

  it('is thrown like the others, one flashbang an order, and survives a save', () => {
    const { w, agent } = yard();
    issue(w, { t: 'throw', ids: [agent.id], kind: FLASHBANG, x: mm(20.5), y: mm(20.5) });
    expect(agent.flashes).toBe(FLASH.agent - 1);
    const thrown = w.throws[0];
    expect(thrown.goes).toBe(thrown.lands + FLASH.fuse);
    for (let i = 0; i < 10; i++) step(w);
    const copy = restore(snapshot(w));
    copy.map = w.map;
    expect(hashWorld(copy)).toBe(hashWorld(w));
    expect(copy.units.find((u) => u.kind === AGENT)!.flashes).toBe(agent.flashes);
  });
});

describe('banking and bouncing', () => {
  it('banks off a building wall it is thrown at and drops back off it', () => {
    const { w, agent } = yard();
    wall(w, 17, 10, 30, 60);
    GRENADE.scatter = 0;
    try {
      issue(w, { t: 'throw', ids: [agent.id], kind: FRAG, x: mm(20.5), y: mm(20.5) });
    } finally {
      GRENADE.scatter = 12;
    }
    const thrown = w.throws[0];
    expect(thrown.bankT).toBeGreaterThan(thrown.at);
    expect(Math.abs(thrown.bankX - (mm(17) - 150))).toBeLessThanOrEqual(10);
    expect(thrown.touch).toBe(thrown.bankT + GRENADE.drop);
    // 35% of the 3.65 m it had still to go, back toward the thrower
    expect(Math.abs(thrown.downX - (thrown.bankX - (3650 * GRENADE.wallBack) / 100))).toBeLessThanOrEqual(20);
    expect(thrown.x).toBeLessThan(thrown.downX);
  });

  it('banks off a wall at an angle, round a corner', () => {
    const { w, agent } = yard();
    // a wall running north-south at x 17 from y 18 to 30: a throw at it from the
    // south-west, aimed up and to the right, comes back off it heading north-west
    wall(w, 17, 18, 30, 60);
    GRENADE.scatter = 0;
    try {
      issue(w, { t: 'throw', ids: [agent.id], kind: FRAG, x: mm(18.5), y: mm(24.5) });
    } finally {
      GRENADE.scatter = 12;
    }
    const thrown = w.throws[0];
    expect(thrown.bankT).toBeGreaterThan(0);
    expect(thrown.downX).toBeLessThan(thrown.bankX);
    expect(thrown.downY).toBeGreaterThan(thrown.bankY);
  });

  it('a sticky bomb still sticks to the wall rather than banking', () => {
    const { w, agent } = yard();
    wall(w, 17, 10, 30, 60);
    issue(w, { t: 'throw', ids: [agent.id], kind: 3, x: mm(20.5), y: mm(20.5) });
    expect(w.throws[0].wall).toBe(1);
    expect(w.throws[0].bankT).toBe(-1);
  });

  it('bounces back off a wall as it rolls, keeping half the way it had left', () => {
    const { w } = yard();
    wall(w, 15, 18, 22, 10);
    const out = { x: 0, y: 0 };
    const corners: number[] = [];
    rollOn(w, mm(12.5), mm(20.5), ONE, 0, 6000, corners, out);
    expect(corners).toEqual([mm(14.9), mm(20.5)]);
    expect(out).toEqual({ x: mm(14.9) - (6000 - 2400) * (GRENADE.rebound / 100), y: mm(20.5) });
  });

  it('glances off a wall it rolls into at an angle, going on along it', () => {
    const { w } = yard();
    wall(w, 15, 10, 30, 60);
    const out = { x: 0, y: 0 };
    const corners: number[] = [];
    const slant = Math.round(ONE * Math.SQRT1_2);
    rollOn(w, mm(13.5), mm(20.5), slant, slant, 4000, corners, out);
    expect(corners.length).toBe(2);
    expect(out.x).toBeLessThan(mm(15));
    expect(out.y).toBeGreaterThan(corners[1]);
  });

  it('bounces off a car on the road and off someone\'s feet', () => {
    const { w, foe } = yard();
    w.vehicles.push(makeVehicle(77, mm(16), mm(20.5), 0, TRAFFIC));
    const out = { x: 0, y: 0 };
    const corners: number[] = [];
    rollOn(w, mm(10.5), mm(20.5), ONE, 0, 8000, corners, out);
    expect(corners.length).toBe(2);
    // off the car's near side (half its width short of its middle)
    expect(corners[0]).toBeLessThanOrEqual(mm(16) - VEHICLE.width / 2);
    expect(out.x).toBeLessThan(corners[0]);
    w.vehicles = [];
    foe(mm(14.5), mm(20.5));
    rollOn(w, mm(10.5), mm(25.5) - mm(5), ONE, 0, 6000, corners, out);
    expect(corners.length).toBe(2);
    expect(corners[0]).toBeGreaterThanOrEqual(mm(14.5) - 400);
    expect(corners[0]).toBeLessThan(mm(14.5) - 200);
    expect(out.x).toBeLessThan(corners[0]);
  });

  it('leans out from behind a corner to throw round it, and stays out through the windup', () => {
    const { w, agent } = yard();
    // a building whose south-east corner is just north-east of the agent
    for (let x = 5; x <= 11; x++) wall(w, x, 10, 19, 60);
    Object.assign(agent, { x: mm(11.2), y: mm(20.5) });
    GRENADE.scatter = 0;
    try {
      issue(w, { t: 'throw', ids: [agent.id], kind: FRAG, x: mm(16.5), y: mm(15.5) });
    } finally {
      GRENADE.scatter = 12;
    }
    const thrown = w.throws[0];
    expect(thrown.x0).toBeGreaterThan(agent.x + 300);
    expect(thrown.y0).toBeGreaterThan(agent.y + 300);
    expect(thrown.bankT).toBe(-1);
    expect([thrown.downX, thrown.downY]).toEqual([mm(16.5), mm(15.5)]);
    expect(agent.outUntil).toBeGreaterThan(w.tick + GRENADE.windup);
    expect([agent.outX, agent.outY]).toEqual([thrown.x0 - agent.x, thrown.y0 - agent.y]);
  });

  it('throws from where it stands when the way is clear, or a lean would not help', () => {
    const { w, agent } = yard();
    issue(w, { t: 'throw', ids: [agent.id], kind: FRAG, x: mm(16.5), y: mm(15.5) });
    expect([w.throws[0].x0, w.throws[0].y0]).toEqual([agent.x, agent.y]);
    // square on to a long wall: it banks off it rather than leaning
    wall(w, 17, 0, 39, 60);
    issue(w, { t: 'throw', ids: [agent.id], kind: FRAG, x: mm(20.5), y: mm(20.5) });
    expect([w.throws[1].x0, w.throws[1].y0]).toEqual([agent.x, agent.y]);
    expect(w.throws[1].bankT).toBeGreaterThan(0);
  });

  it('a banked and bounced throw survives a save', () => {
    const { w, agent } = yard();
    wall(w, 17, 10, 30, 60);
    wall(w, 12, 10, 19, 10);
    issue(w, { t: 'throw', ids: [agent.id], kind: FRAG, x: mm(20.5), y: mm(18.5) });
    step(w);
    const copy = restore(snapshot(w));
    copy.map = w.map;
    expect(hashWorld(copy)).toBe(hashWorld(w));
    expect(copy.throws[0].path).toEqual(w.throws[0].path);
    expect(copy.throws[0].bankT).toBe(w.throws[0].bankT);
  });
});

describe('smoke', () => {
  it('stops sight and shots through it until it thins away', () => {
    const { w, agent, foe } = yard();
    const enemy = foe(mm(30.5), mm(20.5));
    enemy.alert = 1;
    expect(fireClear(w, agent, enemy)).toBe(true);
    issue(w, { t: 'throw', ids: [agent.id], kind: SMOKE_GRENADE, x: mm(20.5), y: mm(20.5) });
    expect(agent.smokes).toBe(SMOKE.agent - 1);
    const thrown = w.throws[0];
    while (w.tick < thrown.lands + SMOKE.grow) step(w);
    const cloud = w.clouds[0];
    expect(cloudRadius(cloud, w.tick)).toBe(SMOKE.radius);
    expect(smokeBlocks(w, agent.x, agent.y, enemy.x, enemy.y)).toBe(true);
    expect(fireClear(w, agent, enemy)).toBe(false);
    expect(clearLine(w, agent, enemy)).toBe(false);
    // the squad doesn't see past it either
    refreshVision(w);
    expect(w.vision.vis[20 * w.map.w + 28]).toBe(0);
    expect(w.vision.vis[20 * w.map.w + 13]).toBe(1);
    // a line beside it is clear
    expect(smokeBlocks(w, agent.x, mm(30.5), enemy.x, mm(30.5))).toBe(false);
    while (w.tick < cloud.until - SMOKE.thin) step(w);
    expect(fireClear(w, { ...agent, x: mm(10.5), y: mm(20.5) }, { ...enemy, x: mm(30.5), y: mm(20.5) })).toBe(true);
    while (w.tick <= cloud.until) step(w);
    expect(w.clouds.length).toBe(0);
  });
});

describe('gang members', () => {
  it('lob a frag at where they last saw an agent who went out of sight', () => {
    const { w, agent, foe } = yard();
    const thrower = foe(mm(24.5), mm(20.5));
    thrower.frags = 1;
    thrower.alert = 1;
    // the agent is behind a row of stacked containers: out of sight, but a
    // grenade sails over them
    wall(w, 13, 15, 25, 26);
    w.heat.push({ group: 5, meter: 1000, seen: w.tick, x: agent.x, y: agent.y, fed: 0 } as never);
    while ((w.tick + thrower.id) % 20 !== 0) w.tick++;
    w.heat[0].seen = w.tick;
    expect(gangThrow(w, thrower)).toBe(true);
    expect(thrower.frags).toBe(0);
    expect(w.throws[0].x).toBeLessThan(mm(14));
  });

  it('do not throw with a friend near the spot, or at an agent too close', () => {
    const { w, agent, foe } = yard();
    const thrower = foe(mm(24.5), mm(20.5));
    thrower.frags = 1;
    thrower.alert = 1;
    foe(mm(11.5), mm(21.5));
    w.heat.push({ group: 5, meter: 1000, seen: 0, x: agent.x, y: agent.y, fed: 0 } as never);
    while ((w.tick + thrower.id) % 20 !== 0) w.tick++;
    w.heat[0].seen = w.tick;
    expect(gangThrow(w, thrower)).toBe(false);
    w.units.pop();
    thrower.x = mm(14.5);
    expect(gangThrow(w, thrower)).toBe(false);
  });
});

describe('saving', () => {
  it('keeps grenades in the air and clouds hanging across a save', () => {
    const { w, agent } = yard();
    issue(w, { t: 'throw', ids: [agent.id], kind: SMOKE_GRENADE, x: mm(20.5), y: mm(20.5) });
    issue(w, { t: 'throw', ids: [agent.id], kind: FRAG, x: mm(28.5), y: mm(28.5) });
    for (let i = 0; i < 30; i++) step(w);
    const copy = restore(snapshot(w));
    copy.map = w.map;
    expect(copy.throws.length).toBe(w.throws.length);
    expect(copy.clouds.length).toBe(w.clouds.length);
    expect(hashWorld(copy)).toBe(hashWorld(w));
    expect(copy.units.find((u) => u.kind === AGENT)!.frags).toBe(agent.frags);
  });

  it('restocks every agent in the testing ground', () => {
    const { w, agent } = yard();
    agent.frags = 0;
    agent.smokes = 0;
    agent.flashes = 0;
    issue(w, { t: 'restock' });
    expect(agent.flashes).toBe(FLASH.agent);
    expect(agent.frags).toBe(GRENADE.agent);
    expect(agent.smokes).toBe(SMOKE.agent);
  });
});

describe('drawing smoke', () => {
  it('a grown cloud still counts as in sight from outside, though its inside is hidden', async () => {
    const { cloudInSight } = await import('../src/client/view/grenades.ts');
    const { inSquadSight } = await import('../src/client/visibility.ts');
    const { w } = yard();
    w.clouds.push({ id: 1, x: mm(18.5), y: mm(20.5), at: w.tick - SMOKE.grow, until: w.tick + SMOKE.ticks });
    refreshVision(w);
    const seen = (x: number, y: number): boolean => inSquadSight(w, x, y);
    // the squad's sight stops at the cloud's edge, so its centre is never in sight
    expect(seen(mm(18.5), mm(20.5))).toBe(false);
    expect(cloudInSight(mm(18.5), mm(20.5), SMOKE.radius, seen)).toBe(true);
  });

  it("a proximity mine's ring shimmers in drifting patches, never out or brighter than full", async () => {
    // Chris (2026-12-19): "a faint laser line that kind of fades in and out a little bit ... Just something subtle";
    // the first try, 65% to full, he couldn't see at all

    const { ringShimmer } = await import('../src/client/view/grenades.ts');
    let low = 1;
    let high = 0;
    for (let t = 0; t < 20; t += 0.05)
      for (let a = 0; a < Math.PI * 2; a += 0.1) {
        const b = ringShimmer(a, t, 1.3);
        low = Math.min(low, b);
        high = Math.max(high, b);
      }
    expect(low).toBeGreaterThan(0.1);
    expect(high).toBeLessThanOrEqual(1);
    expect(high).toBeGreaterThan(3 * low);
    // the pattern moves: round the ring, half a second on, spots are brighter or dimmer
    let moved = 0;
    for (let a = 0; a < Math.PI * 2; a += 0.1) moved += Math.abs(ringShimmer(a, 3, 1.3) - ringShimmer(a, 3.5, 1.3));
    expect(moved / 63).toBeGreaterThan(0.05);
    // two rings don't shimmer together
    expect(ringShimmer(1, 3, 0)).not.toBeCloseTo(ringShimmer(1, 3, 2.5), 3);
  });
});
