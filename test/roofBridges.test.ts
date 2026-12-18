// SPDX-License-Identifier: Apache-2.0
// Roof bridges: decks from one walkable roof to another across a street, at
// the roofs' own heights, joining the two roofs into one layer.
import { describe, expect, it } from 'vitest';
import { STAIRS } from '#theme/content/world.ts';
import { floorOf } from '../src/sim/lineOfFire.ts';
import { AGENT, createWorld, findPath, generateMap, issue, step, tileCenter, tileOf, type GameMap } from '../src/sim/index.ts';

/** Deck tiles of building roofs (not footbridges or platforms). */
function bridgeDecks(m: GameMap): number[] {
  const out: number[] = [];
  if (!m.deck || !m.roof) return out;
  for (let i = 0; i < m.deck.length; i++) if (m.deck[i] && m.roof[i] && !m.roofs![m.roof[i] - 1].walk) out.push(i);
  return out;
}

describe('roof bridges', () => {
  it('join two roofs across a street, the far one taking the near one’s layer', () => {
    let joined = 0;
    let sloped = 0;
    for (const seed of [1, 2, 3]) {
      const m = generateMap(seed, 192, 192);
      for (let k = 0; k < m.roofs!.length; k++) {
        const roof = m.roofs![k];
        if (!roof.joined) continue;
        joined++;
        // nothing is left on the joined roof's own id
        expect(roof.landings).toEqual([]);
        let left = 0;
        for (let i = 0; i < m.w * m.h; i++) if (m.roof![i] === k + 1 || m.stair![i] === k + 1) left++;
        expect(left).toBe(0);
        expect(m.roofs![roof.joined - 1].joined).toBeUndefined();
        if (roof.height !== m.roofs![roof.joined - 1].height) sloped++;
      }
      // every deck tile is open underneath and steps at most a step to its neighbours on the bridge
      let bad = 0;
      for (const i of bridgeDecks(m)) {
        if (m.blocked[i]) bad++;
        for (const d of [1, -1, m.w, -m.w]) if (m.roof![i + d] === m.roof![i] && (m.deck![i + d] || m.blocked[i + d]) && Math.abs(m.level![i + d] - m.level![i]) > STAIRS.step) bad++;
      }
      expect(bad).toBe(0);
    }
    expect(joined).toBeGreaterThanOrEqual(3);
    expect(sloped).toBeGreaterThan(0);
  });

  it('an agent on one roof walks across the bridge onto the other', () => {
    const w = createWorld({ seed: 1, size: 192, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false });
    const m = w.map;
    const k = m.roofs!.findIndex((roof) => roof.joined);
    const layer = m.roofs![k].joined!;
    // tiles of the joined roof are now on the layer: find a roof tile at each end
    const deck = bridgeDecks(m).find((i) => m.roof![i] === layer)!;
    // the way the bridge runs: both ends of the deck reach the layer's roofs
    // (a deck two tiles wide has a deck tile beside it too)
    const ends = (dir: number): [number, number] => {
      let a = deck;
      while (!m.blocked[a]) a -= dir;
      let b = deck;
      while (!m.blocked[b]) b += dir;
      return [a, b];
    };
    const across = ends(1);
    const [a, b] = m.roof![across[0]] === layer && m.roof![across[1]] === layer ? across : ends(m.w);
    expect(m.roof![a]).toBe(layer);
    expect(m.roof![b]).toBe(layer);
    // a route on the layer from one end to the other crosses the deck
    const nodes = findPath(m, a % m.w, Math.floor(a / m.w), b % m.w, Math.floor(b / m.w), 20000, undefined, layer, layer)!;
    expect(nodes).not.toBeNull();
    expect(nodes.length).toBeLessThan(20);
    const agent = w.units.find((u) => u.kind === AGENT)!;
    agent.x = tileCenter(a % m.w);
    agent.y = tileCenter(Math.floor(a / m.w));
    agent.layer = layer;
    issue(w, { t: 'move', ids: [agent.id], x: tileCenter(b % m.w), y: tileCenter(Math.floor(b / m.w)), formation: 'box', spacing: 1400, together: true });
    const floors = new Set<number>();
    for (let t = 0; t < 400; t++) {
      step(w);
      floors.add(floorOf(w, agent));
    }
    expect(agent.layer).toBe(layer);
    expect(tileOf(agent.x) + tileOf(agent.y) * m.w).not.toBe(a);
    expect(Math.abs(tileOf(agent.x) - (b % m.w)) + Math.abs(tileOf(agent.y) - Math.floor(b / m.w))).toBeLessThanOrEqual(2);
    expect(floorOf(w, agent)).toBe(m.level![tileOf(agent.y) * m.w + tileOf(agent.x)]);
  });
});
