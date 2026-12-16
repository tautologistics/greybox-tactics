// SPDX-License-Identifier: Apache-2.0
// A replay copied after Tuning changes carries them under `tuning`; the
// command-line tool puts them in force before running it, so it plays back
// and matches instead of being refused (Chris, 2026-12-16: fix replays after
// tuning "if there's like a straightforward fix").

import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyChanges, changes } from '../src/client/tuning.ts';
import { makeReplay } from '../src/sim/snapshot.ts';
import { createWorld } from '../src/sim/spawning.ts';
import { stepWorld } from '../src/sim/tick.ts';
import { issue } from '../src/sim/orders.ts';
import { AGENT } from '../src/sim/unit.ts';
import { tileCenter } from '../src/sim/map.ts';

describe('replays with Tuning changes', () => {
  it('play back with the tuning they were copied with', () => {
    let text = '';
    try {
      applyChanges({ 'SPEED_RAMP.speedUp': 6, 'POLICE.wanted': 200 });
      const w = createWorld({ seed: 3, civilians: 4, incidents: false });
      const ids = w.units.filter((u) => u.kind === AGENT).map((u) => u.id);
      issue(w, { t: 'move', ids, x: tileCenter(w.map.spawnX + 10), y: tileCenter(w.map.spawnY), formation: 'line', spacing: 1500, together: true });
      for (let i = 0; i < 200; i++) stepWorld(w);
      text = JSON.stringify({ ...makeReplay(w), tuning: changes() });
    } finally {
      applyChanges({});
    }
    const dir = mkdtempSync(join(tmpdir(), 'replay-'));
    const file = join(dir, 'replay.json');
    writeFileSync(file, text);
    const out = execFileSync('node', ['tools/sim-cli.ts', 'replay', file], { encoding: 'utf8' });
    expect(out).toContain('2 values set');
    expect(out).toContain('MATCH');
  });
});
