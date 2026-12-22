// SPDX-License-Identifier: Apache-2.0
// Stances in a fight: Covert holds fire and stays put, Engage moves only near
// its post, Pursue closes to its gun's effective range, and every agent walks
// back to its post once the fight is over.
import { describe, expect, it } from 'vitest';
import { BACK_TO_POST, STANCES, WEAPONS } from '#theme/content/combat.ts';
import { AGENT, HOSTILE, createWorld, dist, issue, makeVision, step, tileCenter, type GameMap, type Unit, type World } from '../src/sim/index.ts';

const COVERT = STANCES.findIndex((s) => s.id === 'covert');
const ENGAGE = STANCES.findIndex((s) => s.id === 'engage');
const PURSUE = STANCES.findIndex((s) => s.id === 'pursue');
const PISTOL = WEAPONS.findIndex((wk) => wk.id === 'pistol');
const RIFLE = WEAPONS.findIndex((wk) => wk.id === 'rifle');
const SMG = WEAPONS.findIndex((wk) => wk.id === 'smg');

function openMap(w: number, h: number): GameMap {
  return { w, h, seed: 0, blocked: new Uint8Array(w * h), height: new Uint8Array(w * h), spawnX: 1, spawnY: 1 };
}

function arm(unit: Unit, weapon: number): void {
  unit.inv = [weapon];
  unit.weapon = weapon;
  unit.ammo[weapon] = 1000;
}

/**
 * Two tough agents on an open 64x32 map, side by side at x = 10: `a` with a
 * pistol (too short to reach), `b` with a long rifle that can. One tough,
 * alerted hostile 26 m off to the east, where they look (inside sight, past the
 * pistol), unarmed unless `armed`.
 */
function field(stance: number, armed = false): { w: World; a: Unit; b: Unit; h: Unit } {
  const w = createWorld({ seed: 4, agents: 2, civilians: 0, incidents: false, size: 64 });
  w.map = openMap(64, 32);
  w.vision = makeVision(w.map);
  const [a, b] = w.units.filter((u) => u.kind === AGENT);
  a.x = tileCenter(10);
  a.y = tileCenter(14);
  b.x = tileCenter(10);
  b.y = tileCenter(18);
  for (const agent of [a, b]) {
    agent.hp = agent.maxHp = 1000000;
    agent.path = [];
    agent.moving = false;
    // looking east, toward the hostile (a view cone, sight.ts)
    Object.assign(agent, { fx: 1024, fy: 0, lookX: 1024, lookY: 0 });
  }
  arm(a, PISTOL);
  arm(b, RIFLE);
  issue(w, { t: 'stance', ids: [a.id, b.id], stance });
  issue(w, { t: 'spawn', kind: HOSTILE, x: tileCenter(36), y: tileCenter(16) });
  const h = w.units[w.units.length - 1];
  h.hp = h.maxHp = 1000000;
  h.alert = 1;
  h.idle = 1e9;
  // a lookout holds its spot, so the distances below are the agents' doing
  h.post = 1;
  h.postX = h.x;
  h.postY = h.y;
  if (armed) arm(h, SMG);
  else {
    h.weapon = -1;
    h.inv = [];
  }
  return { w, a, b, h };
}

describe('stances', () => {
  it('Engage: helping a squadmate never takes an agent more than its leash from its post', () => {
    const { w, a, h } = field(ENGAGE);
    const [px, py] = [a.x, a.y];
    let furthest = 0;
    for (let i = 0; i < 600; i++) {
      step(w);
      furthest = Math.max(furthest, dist(a.x, a.y, px, py));
    }
    expect(furthest).toBeLessThanOrEqual(STANCES[ENGAGE].leash + 700);
    expect(dist(a.x, a.y, h.x, h.y)).toBeGreaterThan(WEAPONS[PISTOL].range);
  });

  it('Pursue: closes to about the gun\'s effective range, not to point blank', () => {
    const { w, a, h } = field(PURSUE);
    let nearest = Infinity;
    for (let i = 0; i < 600; i++) {
      step(w);
      nearest = Math.min(nearest, dist(a.x, a.y, h.x, h.y));
    }
    expect(nearest).toBeLessThanOrEqual(WEAPONS[PISTOL].effective + 1000);
    expect(nearest).toBeGreaterThanOrEqual(WEAPONS[PISTOL].effective / 2 - 1000);
  });

  it('once the enemy is down, agents walk back to where they were put', () => {
    const { w, a, h } = field(PURSUE);
    const [px, py] = [a.x, a.y];
    for (let i = 0; i < 400; i++) step(w);
    expect(dist(a.x, a.y, px, py)).toBeGreaterThan(5000);
    h.hp = 0;
    for (let i = 0; i < BACK_TO_POST.calm + 400; i++) step(w);
    expect(dist(a.x, a.y, px, py)).toBeLessThanOrEqual(BACK_TO_POST.slack);
  });

  it('Covert: shot at, an agent neither fires back nor moves', () => {
    const { w, a, b, h } = field(COVERT, true);
    h.x = h.postX = tileCenter(20); // in SMG range of both agents
    a.wanted = b.wanted = 1e9; // known: the hostile shoots at them
    a.fired = b.fired = 1e9; // and the gang knows them for Covert agents who fired
    const spots = [a, b].map((u) => [u.x, u.y]);
    let hurt = false;
    for (let i = 0; i < 300; i++) {
      step(w);
      hurt ||= a.hurtTick >= 0 || b.hurtTick >= 0;
    }
    expect(hurt).toBe(true);
    expect(h.hp).toBe(h.maxHp);
    [a, b].forEach((u, i) => expect(dist(u.x, u.y, spots[i][0], spots[i][1])).toBeLessThan(500));
  });
});
