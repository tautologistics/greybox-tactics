// SPDX-License-Identifier: Apache-2.0
// The 2026-12-15 clean-up of open points: each test pins one fix so the old
// behaviour can't creep back (backup group numbers, Covert attack orders,
// Stop clearing standing orders, the attack pace cap, and the idle gun).
import { describe, expect, it } from 'vitest';
import { createWorld, type GameMap, issue, step } from '../src/sim/index.ts';
import { COVERT } from '../src/sim/cover.ts';
import { pickTarget, resolveCombat } from '../src/sim/fighting.ts';
import { HOSTILE, type Unit } from '../src/sim/unit.ts';

function openMap(w: number, h: number): GameMap {
  return { w, h, seed: 0, blocked: new Uint8Array(w * h), height: new Uint8Array(w * h), low: new Uint8Array(w * h), spawnX: 1, spawnY: 1 };
}

const mm = (tiles: number): number => Math.round(tiles * 1000);

/** One agent in an open 80 x 80 m square, and a way to add alerted gang members. */
function field() {
  const w = createWorld({ seed: 1, agents: 2, civilians: 0, incidents: false, size: 64 });
  w.map = openMap(80, 80);
  w.vehicles = [];
  const agent = w.units[0];
  const second = w.units[1];
  // both looking east, where the gang members go (they see in a cone, sight.ts)
  const east = { fx: 1024, fy: 0, lookX: 1024, lookY: 0 };
  Object.assign(agent, { x: mm(10.5), y: mm(40.5), layer: 0, ride: 0, focus: 0, outUntil: 0, moving: false, reloading: 0, cooldown: 0, target: 0, ...east });
  Object.assign(second, { x: mm(10.5), y: mm(42.5), layer: 0, ride: 0, focus: 0, moving: false, ...east });
  let next = 900;
  const foe = (x: number, y: number): Unit => {
    const unit: Unit = { ...agent, id: next++, kind: HOSTILE, group: 5, x: mm(x), y: mm(y), target: 0, focus: 0, outUntil: 0, alert: 1, inv: [0], weapon: 0, ammo: [12, 0, 0, 0, 0] };
    w.units.push(unit);
    return unit;
  };
  return { w, agent, second, foe };
}

describe('clean-up of open points', () => {
  it('numbers gang backup from 901, clear of the mission target and guards in group 900', () => {
    const w = createWorld({ seed: 3, agents: 4, civilians: 0, incidents: false, size: 96, mission: true, hostiles: 8 });
    expect(w.units.some((unit) => unit.kind === HOSTILE && unit.group === 900)).toBe(true);
    expect(w.nextGang).toBe(901);
  });

  it('a Covert agent with an attack order shoots only the ordered target', () => {
    const { w, agent, foe } = field();
    agent.stance = COVERT;
    const near = foe(15.5, 40.5);
    const far = foe(75.5, 40.5);
    agent.focus = far.id;
    // the ordered target is out of reach: nobody else gets shot meanwhile
    expect(pickTarget(w, agent)).toBe(null);
    // once it is in reach, it is the one picked
    far.x = mm(20.5);
    expect(pickTarget(w, agent)).toBe(far);
    expect(near.hp).toBeGreaterThan(0);
  });

  it('Stop ends an attack order and the whole pick-up list', () => {
    const { w, agent, foe } = field();
    const far = foe(75.5, 40.5);
    issue(w, { t: 'attack', ids: [agent.id], target: far.id });
    expect(agent.focus).toBe(far.id);
    agent.loot = [41, 42];
    agent.pickup = 40;
    issue(w, { t: 'stop', ids: [agent.id] });
    expect(agent.focus).toBe(0);
    expect(agent.pickup).toBe(0);
    expect(agent.loot).toEqual([]);
  });

  it("drops an attack order's shared pace once the target is gone", () => {
    const { w, agent, second, foe } = field();
    second.maxSpeed = agent.maxSpeed - 40;
    const far = foe(75.5, 40.5);
    issue(w, { t: 'attack', ids: [agent.id, second.id], target: far.id });
    expect(agent.pace).toBe(second.maxSpeed);
    far.hp = 0;
    step(w);
    expect(agent.focus).toBe(0);
    expect(agent.pace).toBe(0);
  });

  it('draws an empty gun that reaches rather than stand idle with a loaded one that does not', () => {
    const { w, agent, foe } = field();
    // SMG in hand, loaded; long rifle carried, empty; target past the SMG's reach
    Object.assign(agent, { inv: [1, 2], weapon: 1, ammo: [0, 30, 0, 0, 0] });
    foe(36.5, 40.5); // 26 m: inside sight, past the SMG
    resolveCombat(w);
    expect(agent.weapon).toBe(2);
    agent.cooldown = 0;
    resolveCombat(w);
    expect(agent.reloading).toBeGreaterThan(0);
  });
});
