import { describe, expect, it } from 'vitest';
import { AGENT, PARKED, createWorld, dist, isRoad, issue, step, type World } from '../src/sim/index.ts';

const tileOf = (mm: number): number => Math.floor(mm / 1000);

/** Road tiles that can't be reached from the spawn crossing along open streets. */
function cutOff(w: World): number {
  const m = w.map;
  const seen = new Uint8Array(m.w * m.h);
  const q = [m.spawnY * m.w + m.spawnX];
  seen[q[0]] = 1;
  while (q.length) {
    const i = q.pop()!;
    const x = i % m.w;
    const y = (i / m.w) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= m.w || ny >= m.h) continue;
      const j = ny * m.w + nx;
      if (seen[j] || !isRoad(nx, ny, m)) continue;
      seen[j] = 1;
      q.push(j);
    }
  }
  let n = 0;
  for (let y = 1; y < m.h - 1; y++) for (let x = 1; x < m.w - 1; x++) if (isRoad(x, y, m) && !seen[y * m.w + x]) n++;
  return n;
}

describe('city blocks', () => {
  it('joins some blocks into long blocks and parks, closing the streets between', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const w = createWorld({ seed, size: 192 });
      const m = w.map;
      let closed = 0;
      let park = 0;
      for (let i = 0; i < m.w * m.h; i++) {
        closed += m.closed![i];
        park += m.park![i];
        // a closed street is a street no longer
        if (m.closed![i]) expect(isRoad(i % m.w, (i / m.w) | 0, m)).toBe(false);
      }
      expect(closed).toBeGreaterThan(0);
      expect(park).toBeGreaterThan(0);
      // the spawn crossing stays a street
      expect(isRoad(m.spawnX, m.spawnY, m)).toBe(true);
    }
  });

  it('keeps every open street reachable', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) expect(cutOff(createWorld({ seed, size: 192 }))).toBe(0);
  });

  it('keeps traffic on open streets, fleeing included', () => {
    for (const seed of [1, 2, 3, 4]) {
      const w = createWorld({ seed, traffic: 30, hostiles: 8, police: true });
      let off = 0;
      for (let t = 0; t < 2500; t++) {
        step(w);
        for (const v of w.vehicles) {
          if (v.mode === PARKED || v.wreck) continue;
          if (!isRoad(tileOf(v.x), tileOf(v.y), w.map)) off++;
        }
      }
      expect(off, `seed ${seed}`).toBe(0);
    }
  });
});

describe('raised walkways', () => {
  const walkIds = (w: World): number[] => (w.map.roofs ?? []).flatMap((r, k) => (r.walk && !r.station ? [k + 1] : []));

  it('puts a few short straight footbridges between facing buildings, and one long straight walkway', () => {
    for (const seed of [1, 2, 3, 4]) {
      const w = createWorld({ seed, size: 192 });
      const m = w.map;
      const all = walkIds(w);
      const size = (id: number): number => m.roof!.reduce((n, r) => n + (r === id ? 1 : 0), 0);
      // one long straight walkway along a street: 2 wide, ends on the pavement
      const long = all.filter((id) => size(id) > 16);
      expect(long.length).toBe(1);
      {
        const id = long[0];
        const xs: number[] = [];
        const ys: number[] = [];
        for (let i = 0; i < m.w * m.h; i++) if (m.roof![i] === id) {
          xs.push(i % m.w);
          ys.push((i / m.w) | 0);
        }
        const dims = [Math.max(...xs) - Math.min(...xs) + 1, Math.max(...ys) - Math.min(...ys) + 1].sort((a, b) => a - b);
        expect(dims[0]).toBe(2);
        expect(dims[1] * 2).toBe(xs.length);
        expect(m.roofs![id - 1].landings.length).toBe(2);
        for (const g of m.roofs![id - 1].landings) expect(isRoad(g % m.w, (g / m.w) | 0, m)).toBe(false);
      }
      const ids = all.filter((id) => size(id) <= 16);
      // not many footbridges: a handful on a big city
      expect(ids.length).toBeGreaterThanOrEqual(1);
      expect(ids.length).toBeLessThanOrEqual(4);
      for (const id of ids) {
        expect(m.roofs![id - 1].landings.length).toBe(2);
        const xs: number[] = [];
        const ys: number[] = [];
        for (let i = 0; i < m.w * m.h; i++) {
          if (m.roof![i] !== id) continue;
          const x = i % m.w;
          const y = (i / m.w) | 0;
          xs.push(x);
          ys.push(y);
          // the deck spans open street; the ends are stair heads on the pavement
          if (m.deck![i]) expect(isRoad(x, y, m)).toBe(true);
          else expect(m.blocked[i]).toBe(1);
        }
        // a straight 2-wide strip, one street across (6 deck + 2 heads)
        const w0 = Math.max(...xs) - Math.min(...xs) + 1;
        const h0 = Math.max(...ys) - Math.min(...ys) + 1;
        expect([w0, h0].sort()).toEqual([2, 8]);
        expect(xs.length).toBe(16);
        // a building wall right behind each end, taller than the deck
        const along = w0 > h0;
        const ends: [number, number][] = along
          ? [[Math.min(...xs) - 1, Math.min(...ys)], [Math.max(...xs) + 1, Math.min(...ys)]]
          : [[Math.min(...xs), Math.min(...ys) - 1], [Math.min(...xs), Math.max(...ys) + 1]];
        for (const [x, y] of ends) {
          const i = y * m.w + x;
          expect(m.blocked[i]).toBe(1);
          expect(m.height[i]).toBeGreaterThan(m.roofs![id - 1].height);
        }
      }
    }
  });

  it('takes an agent up the stairs, across and down the far side', () => {
    const w = createWorld({ seed: 1, size: 192, civilians: 0, traffic: 0 });
    const m = w.map;
    const id = walkIds(w)[0];
    const [a, b] = m.roofs![id - 1].landings;
    const agent = w.units.find((u) => u.kind === AGENT)!;
    // a deck tile in the middle of the bridge
    let mid = -1;
    for (let i = 0; i < m.w * m.h && mid < 0; i++) if (m.deck![i] && m.roof![i] === id) mid = i;
    issue(w, { t: 'move', ids: [agent.id], x: (mid % m.w) * 1000 + 500, y: Math.floor(mid / m.w) * 1000 + 500, formation: 'line', spacing: 1500, together: false });
    let up = false;
    for (let t = 0; t < 1500 && !(up && !agent.moving); t++) {
      step(w);
      if (agent.layer === id) up = true;
    }
    expect(up).toBe(true);
    expect(agent.layer).toBe(id);
    expect(m.deck![Math.floor(agent.y / 1000) * m.w + Math.floor(agent.x / 1000)]).toBe(1);
    // over and down the far stair
    const far = dist(agent.x, agent.y, (a % m.w) * 1000, Math.floor(a / m.w) * 1000) > dist(agent.x, agent.y, (b % m.w) * 1000, Math.floor(b / m.w) * 1000) ? a : b;
    issue(w, { t: 'move', ids: [agent.id], x: (far % m.w) * 1000 + 500, y: Math.floor(far / m.w) * 1000 + 500, formation: 'line', spacing: 1500, together: false });
    let down = false;
    for (let t = 0; t < 1500 && agent.moving; t++) {
      step(w);
      if (agent.layer === 0) down = true;
    }
    expect(dist(agent.x, agent.y, (far % m.w) * 1000 + 500, Math.floor(far / m.w) * 1000 + 500)).toBeLessThan(800);
    // and on along the pavement, at street level
    const fx = far % m.w;
    const fy = Math.floor(far / m.w);
    let gx = -1;
    let gy = -1;
    for (let r = 3; r < 8 && gx < 0; r++) {
      for (const [ox, oy] of [[r, 0], [-r, 0], [0, r], [0, -r]]) {
        const i = (fy + oy) * m.w + fx + ox;
        if (!m.blocked[i] && !m.deck![i] && !m.stair![i]) {
          gx = fx + ox;
          gy = fy + oy;
          break;
        }
      }
    }
    issue(w, { t: 'move', ids: [agent.id], x: gx * 1000 + 500, y: gy * 1000 + 500, formation: 'line', spacing: 1500, together: false });
    for (let t = 0; t < 600 && agent.moving; t++) {
      step(w);
      if (agent.layer === 0) down = true;
    }
    expect(down).toBe(true);
    expect(agent.layer).toBe(0);
  });

  it('keeps someone walking along the street underneath on the ground', () => {
    const w = createWorld({ seed: 1, size: 192, civilians: 0, traffic: 0 });
    const m = w.map;
    const id = walkIds(w)[0];
    // a deck tile and the street tiles either side of it, along the road
    let mid = -1;
    for (let i = 0; i < m.w * m.h && mid < 0; i++) if (m.deck![i] && m.roof![i] === id) mid = i;
    const mx = mid % m.w;
    const my = Math.floor(mid / m.w);
    // the deck runs across the street: walk along the street, the other way
    let ex = 0;
    while (m.deck![mid + ex + 1]) ex++;
    let ey = 0;
    while (m.deck![mid + (ey + 1) * m.w]) ey++;
    const [dx, dy] = ex > ey ? [0, 1] : [1, 0];
    const agent = w.units.find((u) => u.kind === AGENT)!;
    agent.x = (mx - dx * 5) * 1000 + 500;
    agent.y = (my - dy * 5) * 1000 + 500;
    agent.layer = 0;
    let rose = false;
    issue(w, { t: 'move', ids: [agent.id], x: (mx + dx * 5) * 1000 + 500, y: (my + dy * 5) * 1000 + 500, formation: 'line', spacing: 1500, together: false });
    for (let t = 0; t < 600 && agent.moving; t++) {
      step(w);
      if (agent.layer) rose = true;
    }
    expect(rose).toBe(false);
    expect(agent.moving).toBe(false);
  });
});
