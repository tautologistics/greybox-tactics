// SPDX-License-Identifier: Apache-2.0
// Fog of war from a roof agrees with the line of fire: a street tile the fog
// shows from up high is one an agent there could actually see a person on, and
// the other way round, so the fog no longer reveals enemies behind lower
// buildings that can't be spotted or shot (Chris, 2026-12-16: "Definitely fix
// the roof site").

import { describe, expect, it } from 'vitest';
import { createWorld } from '../src/sim/spawning.ts';
import { isOpaque } from '../src/sim/map.ts';
import { EYE, makeVision, tileLine, updateVision, VIEW_TILES } from '../src/sim/vision.ts';

/** Agreement between fog and the sloped line, over street tiles in view range, from several roofs. */
function agreement(seed: number): { both: number; fogOnly: number; lineOnly: number } {
  const w = createWorld({ seed, civilians: 0, incidents: false });
  const map = w.map;
  const counts = { both: 0, fogOnly: 0, lineOnly: 0 };
  let roofs = 0;
  for (let i = 0; i < map.w * map.h && roofs < 12; i += 97) {
    if (!isOpaque(map, i) || map.height[i] <= 0) continue;
    roofs++;
    const x0 = i % map.w;
    const y0 = (i / map.w) | 0;
    const floor = map.height[i];
    const vision = makeVision(map);
    updateVision(map, vision, [x0, y0], VIEW_TILES, [floor], [0]);
    for (let dy = -VIEW_TILES + 1; dy < VIEW_TILES; dy++) {
      for (let dx = -VIEW_TILES + 1; dx < VIEW_TILES; dx++) {
        if (dx * dx + dy * dy > (VIEW_TILES - 1) * (VIEW_TILES - 1)) continue;
        const x = x0 + dx;
        const y = y0 + dy;
        if (x < 0 || y < 0 || x >= map.w || y >= map.h) continue;
        const j = y * map.w + x;
        if (isOpaque(map, j)) continue;
        const fog = vision.vis[j] === 1;
        const line = tileLine(map, x0, y0, x, y, floor + EYE, EYE);
        if (fog && line) counts.both++;
        else if (fog) counts.fogOnly++;
        else if (line) counts.lineOnly++;
      }
    }
  }
  return counts;
}

describe('fog from a roof', () => {
  it('shows street tiles where a person could be seen, and hides those behind lower buildings', () => {
    for (const seed of [1, 2, 3]) {
      const { both, fogOnly, lineOnly } = agreement(seed);
      expect(both).toBeGreaterThan(200);
      expect(fogOnly).toBe(0);
      expect(lineOnly).toBe(0);
    }
  });
});
