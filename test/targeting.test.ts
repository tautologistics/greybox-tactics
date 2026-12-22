// SPDX-License-Identifier: Apache-2.0
// Choosing a target (2026-12-15): only someone the shooter can place (in its own
// sight, a squadmate's for agents, or aiming at it), and a fresh choice once a
// second whatever the gun's rate of fire.
import { describe, expect, it } from 'vitest';
import { WEAPONS } from '#theme/content/combat.ts';
import { createWorld, type GameMap } from '../src/sim/index.ts';
import { pickTarget } from '../src/sim/fighting.ts';
import { HOSTILE, type Unit } from '../src/sim/unit.ts';

function openMap(w: number, h: number): GameMap {
  return { w, h, seed: 0, blocked: new Uint8Array(w * h), height: new Uint8Array(w * h), low: new Uint8Array(w * h), spawnX: 1, spawnY: 1 };
}

const mm = (tiles: number): number => Math.round(tiles * 1000);
const RIFLE = WEAPONS.findIndex((wk) => wk.id === 'rifle');

/** Two agents with long rifles in an open 100 x 40 m yard, far apart, looking down it (east, where the gang members go), and alerted gang members to add. */
function yard() {
  const w = createWorld({ seed: 2, agents: 2, civilians: 0, incidents: false, size: 64 });
  w.map = openMap(100, 40);
  w.vehicles = [];
  const [agent, mate] = w.units;
  for (const unit of [agent, mate]) Object.assign(unit, { layer: 0, ride: 0, focus: 0, duty: 0, moving: false, target: 0, fx: 1024, fy: 0, lookX: 1024, lookY: 0, inv: [RIFLE], weapon: RIFLE, ammo: [0, 0, 50, 0, 0] });
  Object.assign(agent, { x: mm(5.5), y: mm(20.5) });
  Object.assign(mate, { x: mm(5.5), y: mm(38.5) });
  let next = 900;
  const foe = (x: number, y: number): Unit => {
    const unit: Unit = { ...agent, id: next++, kind: HOSTILE, group: 5, x: mm(x), y: mm(y), target: 0, alert: 1, inv: [0], weapon: 0, ammo: [12, 0, 0, 0, 0] };
    w.units.push(unit);
    return unit;
  };
  return { w, agent, mate, foe };
}

describe('choosing a target', () => {
  it('a long rifle does not pick someone 40 m off that nobody sees', () => {
    const { w, agent, mate, foe } = yard();
    mate.hp = 0;
    foe(45.5, 20.5);
    expect(pickTarget(w, agent)).toBeNull();
  });

  it('it does once a squadmate nearby sees them, or they are aiming at the agent', () => {
    const { w, agent, mate, foe } = yard();
    const far = foe(45.5, 20.5);
    // a squadmate inside the squad link, 20 m from the gang member
    Object.assign(mate, { x: mm(25.5), y: mm(22.5) });
    expect(pickTarget(w, agent)).toBe(far);
    mate.hp = 0;
    agent.target = 0;
    agent.picked = -100;
    expect(pickTarget(w, agent)).toBeNull();
    far.target = agent.id;
    expect(pickTarget(w, agent)).toBe(far);
  });

  it('keeps its target for a second, then chooses again, whenever it happens to be ready to fire', () => {
    const { w, agent, mate, foe } = yard();
    mate.hp = 0;
    const far = foe(30.5, 20.5);
    agent.target = far.id;
    agent.picked = w.tick;
    const near = foe(15.5, 20.5);
    // within the second: sticks, on any tick, not only on a fixed slot
    for (let t = 1; t < 20; t++) {
      w.tick++;
      expect(pickTarget(w, agent)).toBe(far);
    }
    w.tick++;
    expect(pickTarget(w, agent)).toBe(near);
    expect(agent.picked).toBe(w.tick);
  });
});
