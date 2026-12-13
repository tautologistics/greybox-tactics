import { describe, expect, it } from 'vitest';
import { PARKED, createWorld, isRoad, step, type World } from '../src/sim/index.ts';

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
