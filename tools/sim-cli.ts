// SPDX-License-Identifier: Apache-2.0
// Headless runner for the simulation. Agent-friendly: everything prints as
// plain text or JSON lines.
//
//   node tools/sim-cli.ts run scenarios/squad-crossing.json [--trace out.jsonl]
//   node tools/sim-cli.ts replay replay.json   (applies the replay's `tuning`, if any)
//   node tools/sim-cli.ts map [seed]
//
// A scenario: { "seed": 1, "civilians": 30, "ticks": 600,
//   "commands": [ { "tick": 0, "t": "move", "ids": [1,2,3,4], "x": 90500, "y": 55500,
//                   "formation": "wedge", "spacing": 1500, "together": true } ],
//   "expect": { "hash": "optional frozen hash", "arrived": [1,2,3,4] } }

import { readFileSync, writeFileSync } from 'node:fs';
import { applyChanges } from '../src/client/tuning.ts';
import {
  type Command,
  createWorld,
  generateMap,
  hashWorld,
  runReplay,
  step,
  type Replay,
} from '../src/sim/index.ts';

interface Scenario {
  seed: number;
  civilians?: number;
  agents?: number;
  incidents?: boolean;
  ticks: number;
  commands: Command[];
  expect?: { hash?: string; arrived?: number[] };
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const [cmd, file] = process.argv.slice(2);

if (cmd === 'run' && file) {
  const sc: Scenario = JSON.parse(readFileSync(file, 'utf8'));
  const w = createWorld({ seed: sc.seed, civilians: sc.civilians, agents: sc.agents, incidents: sc.incidents });
  w.queue = sc.commands.map((c) => ({ ...c }));
  const trace = arg('--trace');
  const lines: string[] = [];
  const hashEvery = Number(arg('--hash-every') ?? 0);
  const t0 = performance.now();
  while (w.tick < sc.ticks) {
    step(w);
    if (hashEvery && w.tick % hashEvery === 0) console.log(`tick ${w.tick} ${hashWorld(w)}`);
    if (trace) {
      lines.push(
        JSON.stringify({
          tick: w.tick,
          units: w.units.filter((u) => u.kind === 0).map((u) => ({ id: u.id, x: u.x, y: u.y, moving: u.moving, speed: u.speed })),
        }),
      );
    }
  }
  const ms = performance.now() - t0;
  if (trace) writeFileSync(trace, lines.join('\n') + '\n');
  const hash = hashWorld(w);
  console.log(`ticks ${w.tick}  units ${w.units.length}  paths ${w.stats.pathsTotal}  ${(ms / w.tick).toFixed(3)} ms/tick  hash ${hash}`);
  let ok = true;
  if (sc.expect?.hash && sc.expect.hash !== hash) {
    console.log(`FAIL hash: expected ${sc.expect.hash}`);
    ok = false;
  }
  for (const id of sc.expect?.arrived ?? []) {
    const u = w.units[id - 1];
    if (!u || u.moving) {
      console.log(`FAIL unit ${id} still moving`);
      ok = false;
    }
  }
  process.exit(ok ? 0 : 1);
} else if (cmd === 'replay' && file) {
  const r: Replay & { tuning?: Record<string, number> } = JSON.parse(readFileSync(file, 'utf8'));
  // a replay copied with Tuning changes carries them: put them in force
  // first, so the theme stamp matches and the run plays out as it did
  if (r.tuning) console.log(`tuning: ${applyChanges(r.tuning)} values set from the replay`);
  const w = runReplay(r);
  const hash = hashWorld(w);
  console.log(`ticks ${w.tick}  hash ${hash}  recorded ${r.hash}  ${hash === r.hash ? 'MATCH' : 'DESYNC'}`);
  process.exit(hash === r.hash ? 0 : 1);
} else if (cmd === 'map') {
  const m = generateMap(Number(file ?? 1));
  for (let y = 0; y < m.h; y++) {
    let row = '';
    for (let x = 0; x < m.w; x++) row += x === m.spawnX && y === m.spawnY ? 'S' : m.blocked[y * m.w + x] ? '#' : '.';
    console.log(row);
  }
} else {
  console.log('usage: sim-cli run <scenario.json> [--trace f] [--hash-every n] | replay <replay.json> | map [seed]');
  process.exit(2);
}
