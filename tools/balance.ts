// SPDX-License-Identifier: Apache-2.0
// Balance report: runs scripted fights over many seeds and prints win rates,
// so a change to weapons, units, tactics or the tuning panel's numbers can be
// judged by numbers.
//   npm run balance                       everything, 20 seeds each
//   npm run balance -- 50                 50 seeds each
//   npm run balance -- 20 city            only rows whose name contains "city"
//   npm run balance -- 20 --tuning t.json with numbers copied from the game's
//                                         Tune behaviour sheet (Copy changed values)
//   npm run balance -- 20 --preset hard   with one of the sheet's presets
import { readFileSync } from 'node:fs';
import { PRESETS, applyChanges, applyPreset, changes } from '../src/client/tuning.ts';
import { CITY, LOADOUTS, MISSIONS, SKIRMISHES, mission, skirmish, won, type Result, type Scenario } from './balance-lib.ts';

const args = process.argv.slice(2);
const ti = args.indexOf('--tuning');
if (ti >= 0) {
  const raw = JSON.parse(readFileSync(args[ti + 1], 'utf8')) as Record<string, unknown>;
  // accept the sheet's copy ({ tuning: {...} }) or a bare map of id -> value
  const n = applyChanges((raw.tuning as Record<string, unknown>) ?? raw);
  console.log(`tuning: ${n} values changed (${Object.keys(changes()).join(', ') || 'none'})`);
  args.splice(ti, 2);
}
const pi = args.indexOf('--preset');
if (pi >= 0) {
  const id = args[pi + 1];
  if (!PRESETS.some((p) => p.id === id)) throw new Error(`no preset "${id}" (${PRESETS.map((p) => p.id).join(', ')})`);
  console.log(`preset ${id}: ${applyPreset(id)} values changed`);
  args.splice(pi, 2);
}
const seeds = Number(args.find((a) => /^\d+$/.test(a)) ?? 20);
const only = args.find((a) => !/^\d+$/.test(a))?.toLowerCase() ?? '';
const pick = <T extends { name: string }>(l: T[]) => l.filter((s) => !only || s.name.toLowerCase().includes(only));
const pct = (n: number, d: number) => (d ? ((100 * n) / d).toFixed(0) : '-');

function many(sc: Scenario): Result[] {
  const out: Result[] = [];
  for (let s = 1; s <= seeds; s++) out.push(skirmish(sc, s));
  return out;
}

console.log(`${seeds} seeds per row\n`);
const sk = pick(SKIRMISHES);
if (sk.length) {
  console.log('scenario                        win%  agents left  time   agent hit%  hostile hit%');
  for (const sc of sk) {
    const rs = many(sc);
    const wins = rs.filter(won).length;
    const sum = (f: (r: Result) => number) => rs.reduce((n, r) => n + f(r), 0);
    console.log(
      `${sc.name.padEnd(30)}  ${pct(wins, seeds).padStart(4)}  ${(sum((r) => r.a) / seeds).toFixed(1).padStart(11)}  ${(sum((r) => r.t) / seeds / 20).toFixed(0).padStart(4)}s  ${pct(sum((r) => r.hits.a), sum((r) => r.shots.a)).padStart(10)}  ${pct(sum((r) => r.hits.h), sum((r) => r.shots.h)).padStart(12)}`,
    );
  }
}

// The busy city: how far things escalate, not just who wins.
const city = pick(CITY);
if (city.length) {
  console.log('\nbusy city                         win%  time  peak stars  officers down  bystanders hurt  ems calls');
  for (const sc of city) {
    const rs = many(sc);
    const avg = (f: (r: Result) => number) => (rs.reduce((n, r) => n + f(r), 0) / seeds).toFixed(1);
    console.log(
      `${sc.name.padEnd(32)}  ${pct(rs.filter(won).length, seeds).padStart(4)}  ${(rs.reduce((n, r) => n + r.t, 0) / seeds / 20).toFixed(0).padStart(3)}s  ${avg((r) => r.wanted).padStart(10)}  ${avg((r) => r.copsDown).padStart(13)}  ${avg((r) => r.civsDown).padStart(15)}  ${avg((r) => r.calls).padStart(9)}`,
    );
  }
}

const ms = pick(MISSIONS);
if (ms.length) {
  console.log('\nmission                         win%  lost before target  lost on way out  win time');
  for (const sc of ms) {
    let wonN = 0;
    let before = 0;
    let after = 0;
    let time = 0;
    for (let s = 1; s <= seeds; s++) {
      const r = mission(sc, s);
      if (r.state === 2) {
        wonN++;
        time += r.end;
      } else if (r.state === 1) after++;
      else before++;
    }
    console.log(
      `${sc.name.padEnd(30)}  ${pct(wonN, seeds).padStart(4)}  ${pct(before, seeds).padStart(17)}%  ${pct(after, seeds).padStart(14)}%  ${(wonN ? time / wonN / 20 : 0).toFixed(0).padStart(7)}s`,
    );
  }
}

const lo = pick(LOADOUTS);
if (lo.length) {
  for (const close of [false, true]) {
    console.log(`\n${`loadout (vs 2 squads, police${close ? ', close' : ''})`.padEnd(36)}win%  agents left  time`);
    for (const l of lo) {
      const rs = many({ name: l.name, hostiles: 8, police: true, squad: l.squad, close });
      const ws = rs.filter((r) => r.a > 0);
      const left = ws.reduce((n, r) => n + r.a, 0);
      const time = ws.reduce((n, r) => n + r.t, 0);
      console.log(`${l.name.padEnd(30)}  ${pct(ws.length, seeds).padStart(4)}  ${(ws.length ? left / ws.length : 0).toFixed(1).padStart(11)}  ${(ws.length ? time / ws.length / 20 : 0).toFixed(0).padStart(4)}s`);
    }
  }
}
