// SPDX-License-Identifier: Apache-2.0
// The line between the engine and the game modes (.context/engine-modes-split.md).
// The engine (src/sim, src/client) never names a mode: only the two entry points
// register them. Every sim file is either engine or real-time policy waiting to
// move to src/modes/realtime; nothing outside the real-time mode may gain a new
// use of that policy, and the list of uses still left may only shrink.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const rel = (p: string) => relative(ROOT, p).split('\\').join('/');

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    const p = join(ROOT, dir, name);
    if (statSync(p).isDirectory()) out.push(...files(rel(p)));
    else if (name.endsWith('.ts')) out.push(rel(p));
  }
  return out;
}

/** The repo-relative files a file imports (relative imports only). */
function importsOf(file: string): string[] {
  const text = readFileSync(join(ROOT, file), 'utf8');
  const out: string[] = [];
  for (const m of text.matchAll(/(?:from|import)\s*\(?\s*'(\.[^']+)'/g)) out.push(rel(resolve(ROOT, dirname(file), m[1])));
  return out;
}

/** Sim files that are real-time policy (who acts and why), still in the engine's
 *  folder until phase 2 moves them to src/modes/realtime/sim. Only shrinks. */
const REALTIME_IN_ENGINE = ['awareness', 'civilians', 'emergency', 'gangs', 'loadout', 'mission', 'nerve', 'police', 'squad', 'tactics'].map((f) => `src/sim/${f}.ts`);

/** Engine sim files: what can happen and how. */
const ENGINE = [
  'assign', 'carDamage', 'carTurn', 'commands', 'cover', 'driving', 'fighting', 'fixtures', 'formation', 'grenades', 'index', 'lasso', 'lineOfFire', 'look', 'sight',
  'map', 'mapEscapes', 'mapGen', 'mapLots', 'mapPlan', 'mapRaised', 'mapRoofs', 'mapTerrain', 'math', 'mode', 'movement', 'orders', 'path', 'riding', 'rng',
  'roadNetwork', 'smoke', 'snapshot', 'spawning', 'theme', 'tick', 'transit', 'unit', 'vehicle', 'vision', 'world', 'worldState',
].map((f) => `src/sim/${f}.ts`);

/** Uses of real-time policy from outside the real-time mode, as they stand.
 *  Phase 2 replaces them with engine events and mode hooks; a fixed one comes off
 *  this list, and a new one fails the test. */
const ALLOWED = new Set([
  'src/modes/turns/sim/turns.ts -> src/sim/awareness.ts',
  'src/sim/carDamage.ts -> src/sim/civilians.ts',
  'src/sim/carDamage.ts -> src/sim/police.ts',
  'src/sim/cover.ts -> src/sim/loadout.ts',
  'src/sim/cover.ts -> src/sim/nerve.ts',
  'src/sim/fighting.ts -> src/sim/awareness.ts',
  'src/sim/fighting.ts -> src/sim/civilians.ts',
  'src/sim/fighting.ts -> src/sim/loadout.ts',
  'src/sim/fighting.ts -> src/sim/mission.ts',
  'src/sim/fighting.ts -> src/sim/nerve.ts',
  'src/sim/fighting.ts -> src/sim/police.ts',
  'src/sim/fighting.ts -> src/sim/squad.ts',
  'src/sim/fixtures.ts -> src/sim/civilians.ts',
  'src/sim/grenades.ts -> src/sim/civilians.ts',
  'src/sim/grenades.ts -> src/sim/police.ts',
  'src/sim/index.ts -> src/sim/nerve.ts',
  'src/sim/lineOfFire.ts -> src/sim/gangs.ts',
  'src/sim/lineOfFire.ts -> src/sim/loadout.ts',
  'src/sim/lineOfFire.ts -> src/sim/nerve.ts',
  'src/sim/lineOfFire.ts -> src/sim/police.ts',
  'src/sim/orders.ts -> src/sim/civilians.ts',
  'src/sim/orders.ts -> src/sim/emergency.ts',
  'src/sim/orders.ts -> src/sim/gangs.ts',
  'src/sim/orders.ts -> src/sim/loadout.ts',
  'src/sim/orders.ts -> src/sim/tactics.ts',
  'src/sim/riding.ts -> src/sim/awareness.ts',
  'src/sim/riding.ts -> src/sim/civilians.ts',
  'src/sim/riding.ts -> src/sim/gangs.ts',
  'src/sim/riding.ts -> src/sim/police.ts',
  'src/sim/snapshot.ts -> src/sim/loadout.ts',
  'src/sim/spawning.ts -> src/sim/awareness.ts',
  'src/sim/spawning.ts -> src/sim/loadout.ts',
  'src/sim/spawning.ts -> src/sim/mission.ts',
  'src/sim/world.ts -> src/sim/awareness.ts',
  'src/sim/world.ts -> src/sim/civilians.ts',
  'src/sim/world.ts -> src/sim/loadout.ts',
  'src/sim/world.ts -> src/sim/mission.ts',
  'src/sim/world.ts -> src/sim/police.ts',
]);

describe('engine and mode boundary', () => {
  it('only the entry points register modes: no other engine file imports src/modes', () => {
    const entry = new Set(['src/sim/index.ts', 'src/client/main.ts']);
    const bad = [...files('src/sim'), ...files('src/client')]
      .filter((f) => !entry.has(f))
      .flatMap((f) => importsOf(f).filter((i) => i.startsWith('src/modes/')).map((i) => `${f} -> ${i}`));
    expect(bad).toEqual([]);
  });

  it('every sim file is placed: engine, or real-time policy waiting to move', () => {
    const placed = new Set([...ENGINE, ...REALTIME_IN_ENGINE]);
    expect(files('src/sim').filter((f) => !placed.has(f)), 'a new sim file: add it to ENGINE or move it into its mode').toEqual([]);
    expect([...placed].filter((f) => !files('src/sim').includes(f)), 'gone from src/sim: take it off its list').toEqual([]);
  });

  it('no new use of real-time policy outside the real-time mode, and the old ones only come off', () => {
    const policy = new Set(REALTIME_IN_ENGINE);
    const outside = [...files('src/sim'), ...files('src/modes')].filter((f) => !policy.has(f) && !f.startsWith('src/modes/realtime/'));
    const uses = outside.flatMap((f) => importsOf(f).filter((i) => policy.has(i) || i.startsWith('src/modes/realtime/')).map((i) => `${f} -> ${i}`));
    // the registry may name every mode
    const found = [...new Set(uses)].filter((u) => !u.startsWith('src/modes/index.ts ->') && !u.startsWith('src/modes/client.ts ->'));
    expect(found.filter((u) => !ALLOWED.has(u)), 'a new use of real-time policy: go through the mode interface or an engine event').toEqual([]);
    expect([...ALLOWED].filter((u) => !found.includes(u)), 'fixed: take it off ALLOWED').toEqual([]);
  });

  it('modes stay apart: no mode imports another', () => {
    const bad = files('src/modes').flatMap((f) => {
      const own = f.split('/')[2];
      return importsOf(f)
        .filter((i) => i.startsWith('src/modes/') && !f.match(/^src\/modes\/(index|client)\.ts$/))
        .filter((i) => i.split('/')[2] !== own)
        .map((i) => `${f} -> ${i}`);
    });
    expect(bad).toEqual([]);
  });
});
