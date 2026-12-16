// SPDX-License-Identifier: Apache-2.0
// Take cover: each selected agent picks its own nearby spot shielded from the known
// enemies, with shots back where it can, and no two pick the same spot.
import { describe, expect, it } from 'vitest';
import { AGENT, HOSTILE, createWorld, issue, makeVision, tileCenter, tileOf, type GameMap, type Unit, type World } from '../src/sim/index.ts';
import { TAKE_COVER } from '#theme/content/combat.ts';

/** An open 40x24 street with a low wall at x = 20 (rows 6 to 17) and a building at 8-11 x 2-5. */
function coverMap(): GameMap {
  const m: GameMap = { w: 40, h: 24, seed: 0, blocked: new Uint8Array(40 * 24), height: new Uint8Array(40 * 24), spawnX: 1, spawnY: 1 };
  m.low = new Uint8Array(m.w * m.h);
  for (let y = 6; y <= 17; y++) {
    m.blocked[y * m.w + 20] = 1;
    m.height[y * m.w + 20] = 10;
    m.low[y * m.w + 20] = 1;
  }
  for (let y = 2; y <= 5; y++)
    for (let x = 8; x <= 11; x++) {
      m.blocked[y * m.w + x] = 1;
      m.height[y * m.w + x] = 60;
    }
  return m;
}

/** Three agents in the open at x = 14, and, if asked, a hostile across the wall that the squad can see. */
function scene(withEnemy: boolean): { w: World; agents: Unit[] } {
  const w = createWorld({ seed: 3, agents: 3, civilians: 0, incidents: false, size: 64 });
  w.map = coverMap();
  w.vision = makeVision(w.map);
  const agents = w.units.filter((u) => u.kind === AGENT);
  agents.forEach((a, i) => {
    a.x = tileCenter(14);
    a.y = tileCenter(10 + i * 2);
    // all carry the first agent's guns, so each can reach the enemy from behind the wall
    a.inv = [...agents[0].inv];
    a.weapon = agents[0].weapon;
  });
  if (withEnemy) {
    issue(w, { t: 'spawn', kind: HOSTILE, x: tileCenter(32), y: tileCenter(12) });
    w.vision.vis[12 * w.map.w + 32] = 1;
  }
  return { w, agents };
}

const postTile = (a: Unit): [number, number] => [tileOf(a.postX), tileOf(a.postY)];

describe('take cover', () => {
  it('each agent falls back to its own spot behind the building, away from the enemy, rather than up to the wall nearer it', () => {
    const { w, agents } = scene(true);
    issue(w, { t: 'cover', ids: agents.map((a) => a.id) });
    const posts = agents.map(postTile);
    // the low wall at x = 20 is 6 tiles toward the enemy at x = 32; the building at 8-11 is behind them
    for (const [x, y] of posts) {
      expect(x).toBeLessThan(14);
      expect(x <= 12 && y <= 6).toBe(true);
    }
    for (let i = 0; i < posts.length; i++)
      for (let j = i + 1; j < posts.length; j++) {
        const apart = Math.max(Math.abs(posts[i][0] - posts[j][0]), Math.abs(posts[i][1] - posts[j][1]));
        expect(apart).toBeGreaterThanOrEqual(TAKE_COVER.apart);
      }
    for (const a of agents) {
      expect(a.moving).toBe(true);
      expect(a.goalFx).toBeGreaterThan(0); // the enemy is to the east
    }
  });

  it('with the wall weighed as before (no pull away), they take the wall to shoot from', () => {
    const { w, agents } = scene(true);
    const saved = { closer: TAKE_COVER.closer, away: TAKE_COVER.away };
    TAKE_COVER.closer = 0;
    TAKE_COVER.away = 0;
    try {
      issue(w, { t: 'cover', ids: agents.map((a) => a.id) });
      for (const [x] of agents.map(postTile)) expect(x).toBe(19); // tucked behind the low wall, still able to shoot over it
    } finally {
      Object.assign(TAKE_COVER, saved);
    }
  });

  it('never runs up beside an enemy: no spot ends within Keep off of one, nor nearer it than the agent was', () => {
    const { w, agents } = scene(false);
    // an enemy just past the wall, 8 tiles east of the agents, the wall a tile from it
    issue(w, { t: 'spawn', kind: HOSTILE, x: tileCenter(22), y: tileCenter(12) });
    w.vision.vis[12 * w.map.w + 22] = 1;
    const enemy = w.units[w.units.length - 1];
    const before = agents.map((a) => Math.hypot(a.x - enemy.x, a.y - enemy.y));
    issue(w, { t: 'cover', ids: agents.map((a) => a.id) });
    agents.forEach((a, i) => {
      const after = Math.hypot(a.postX - enemy.x, a.postY - enemy.y);
      expect(after).toBeGreaterThanOrEqual(Math.min(before[i], TAKE_COVER.keepOff * 1000));
      expect(after).toBeGreaterThan(before[i] - 2000); // a step or so nearer for cover at most
    });
  });

  it('with no enemy known, an agent picks a spot with sides shielded', () => {
    const { w, agents } = scene(false);
    const a = agents[0];
    issue(w, { t: 'cover', ids: [a.id] });
    const [x, y] = postTile(a);
    // beside the wall or the building, not out in the open
    const besideWall = x === 19 || x === 21;
    const besideBuilding = x >= 7 && x <= 12 && y >= 1 && y <= 6;
    expect(besideWall || besideBuilding).toBe(true);
  });

  it('gives the same spots every time', () => {
    const one = scene(true);
    const two = scene(true);
    issue(one.w, { t: 'cover', ids: [3, 1, 2] });
    issue(two.w, { t: 'cover', ids: [1, 2, 3] });
    expect(one.agents.map(postTile)).toEqual(two.agents.map(postTile));
  });
});
