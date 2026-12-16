// SPDX-License-Identifier: Apache-2.0
// Walking and running: an agent set to walk walks its move orders, a
// double-click (the hurry command) runs the leg just ordered, a route can mix
// walked and run legs, and the setting and each leg's run survive a save
// (including one made before legs had a run flag).
import { describe, expect, it } from 'vitest';
import { createWorld, type GameMap, hashWorld, issue, restore, snapshot, step, type World } from '../src/sim/index.ts';
import { AGENT_WALK, type Unit } from '../src/sim/unit.ts';

function openMap(w: number, h: number): GameMap {
  return { w, h, seed: 0, blocked: new Uint8Array(w * h), height: new Uint8Array(w * h), low: new Uint8Array(w * h), spawnX: 1, spawnY: 1 };
}

const mm = (tiles: number): number => Math.round(tiles * 1000);

/** An open 40 x 40 tile yard with one agent at (5.5, 5.5). */
function yard(): { w: World; agent: Unit } {
  const w = createWorld({ seed: 3, agents: 1, civilians: 0, incidents: false, size: 64 });
  w.map = openMap(40, 40);
  w.vehicles = [];
  const agent = w.units[0];
  Object.assign(agent, { x: mm(5.5), y: mm(5.5), layer: 0, ride: 0, moving: false, path: [], postX: mm(5.5), postY: mm(5.5) });
  return { w, agent };
}

const move = (ids: number[], x: number, y: number, queue = false) => ({ t: 'move' as const, ids, x, y, formation: 'line' as const, spacing: 1500, together: false, queue });

describe('walking and running', () => {
  it('agents run by default; set to walk, they walk; set back, they run on at once', () => {
    const { w, agent } = yard();
    issue(w, move([agent.id], mm(30.5), mm(5.5)));
    expect(agent.speed).toBe(agent.maxSpeed);
    issue(w, { t: 'pace', ids: [agent.id], walk: true });
    expect(agent.walking).toBe(1);
    expect(agent.speed).toBe(AGENT_WALK);
    const x = agent.x;
    for (let i = 0; i < 20; i++) step(w);
    expect(agent.x - x).toBeLessThanOrEqual(20 * AGENT_WALK);
    issue(w, { t: 'pace', ids: [agent.id], walk: false });
    expect(agent.speed).toBe(agent.maxSpeed);
  });

  it('a double-click runs the leg just ordered, then walks on after it', () => {
    const { w, agent } = yard();
    issue(w, { t: 'pace', ids: [agent.id], walk: true });
    issue(w, move([agent.id], mm(20.5), mm(5.5)));
    issue(w, { t: 'hurry', ids: [agent.id] });
    expect(agent.speed).toBe(agent.maxSpeed);
    // a second leg, walked
    issue(w, move([agent.id], mm(20.5), mm(25.5), true));
    expect(agent.speed).toBe(agent.maxSpeed);
    let turned = -1;
    for (let i = 0; i < 1000 && agent.moving; i++) {
      step(w);
      if (turned < 0 && agent.speed === AGENT_WALK) turned = agent.x;
    }
    // it slowed to a walk where the run leg ended
    expect(Math.abs(turned - mm(20.5))).toBeLessThan(1000);
  });

  it('a walked leg then a run leg: it speeds up where the run leg starts', () => {
    const { w, agent } = yard();
    issue(w, { t: 'pace', ids: [agent.id], walk: true });
    issue(w, move([agent.id], mm(5.5), mm(20.5)));
    issue(w, move([agent.id], mm(25.5), mm(20.5), true));
    issue(w, { t: 'hurry', ids: [agent.id] });
    expect(agent.speed).toBe(AGENT_WALK);
    let ran = -1;
    for (let i = 0; i < 1000 && agent.moving; i++) {
      step(w);
      if (ran < 0 && agent.speed === agent.maxSpeed) ran = agent.y;
    }
    expect(Math.abs(ran - mm(20.5))).toBeLessThan(1000);
  });

  it('the setting and a run leg survive a save, and an older save gains walked legs', () => {
    const { w, agent } = yard();
    issue(w, { t: 'pace', ids: [agent.id], walk: true });
    issue(w, move([agent.id], mm(20.5), mm(5.5)));
    issue(w, move([agent.id], mm(20.5), mm(25.5), true));
    issue(w, { t: 'hurry', ids: [agent.id] });
    step(w);
    const saved = snapshot(w);
    const copy = restore(saved);
    // a save rebuilds the town's map from its seed; this yard is hand-made
    copy.map = w.map;
    expect(hashWorld(copy)).toBe(hashWorld(w));
    const back = copy.units.find((unit) => unit.id === agent.id)!;
    expect([back.walking, back.legs]).toEqual([1, agent.legs]);
    // a save from before the run flag: four numbers a leg
    const old = JSON.parse(JSON.stringify(saved));
    delete old.legStride;
    const unit = old.units.find((other: Unit) => other.id === agent.id);
    unit.legs = [mm(20.5), mm(5.5), 2, 1, mm(20.5), mm(25.5), 4, 0];
    const older = restore(old).units.find((other) => other.id === agent.id)!;
    expect(older.legs).toEqual([mm(20.5), mm(5.5), 2, 1, 0, mm(20.5), mm(25.5), 4, 0, 0]);
  });
});
