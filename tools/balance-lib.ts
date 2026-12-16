// SPDX-License-Identifier: Apache-2.0
// Shared by the balance report (tools/balance.ts) and the balance test that
// runs in CI (test/balance.test.ts). Each run is a scripted fight on one seed;
// the bot plays like a sensible player clicking: every 5 s it attacks the
// living hostile nearest its first living agent.
import { AGENT, CIVILIAN, HOSTILE, POLICE, TILE, createWorld, dist, isBlocked, issue, step, tileOf, wantedLevel, type Unit, type World, type WorldOptions } from '../src/sim/index.ts';

/** 10 minutes of game time. */
export const LIMIT = 12000;

export interface Scenario {
  name: string;
  agents?: number;
  hostiles: number;
  civilians?: number;
  police?: boolean;
  lookouts?: boolean;
  /** The busy city: police and gang backup by car, fire engines and ambulances, traffic. */
  city?: boolean;
  squad?: { build: number; kit?: number[] }[];
  /** Start a few tiles from the nearest hostile. */
  close?: boolean;
}

export interface Result {
  /** Agents and hostiles alive at the end. */
  a: number;
  h: number;
  /** Ticks played. */
  t: number;
  hits: { a: number; h: number };
  shots: { a: number; h: number };
  /** Highest wanted level reached, officers and bystanders hit by anyone, emergency calls. */
  wanted: number;
  copsDown: number;
  civsDown: number;
  calls: number;
}

export const won = (r: Result) => r.h === 0 && r.a > 0;

function options(sc: Scenario, seed: number): WorldOptions {
  return {
    seed,
    agents: sc.agents ?? 4,
    civilians: sc.civilians ?? 0,
    hostiles: sc.hostiles,
    police: !!sc.police || !!sc.city,
    lookouts: !!sc.lookouts,
    ...(sc.squad ? { squad: sc.squad } : {}),
    ...(sc.city ? { arrivals: true, ems: true, traffic: 12 } : {}),
  };
}

/** Put the squad down on open ground a few tiles from the first hostile. */
export function closeIn(w: World, ag: Unit[], hs: Unit[]): void {
  const h = hs[0];
  const tx0 = tileOf(h.x);
  const ty0 = tileOf(h.y);
  const spots: [number, number][] = [];
  for (let r = 5; r <= 9 && spots.length < ag.length; r++)
    for (let dy = -r; dy <= r && spots.length < ag.length; dy++)
      for (let dx = -r; dx <= r && spots.length < ag.length; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (!isBlocked(w.map, tx0 + dx, ty0 + dy, 0)) spots.push([tx0 + dx, ty0 + dy]);
      }
  ag.forEach((a, i) => {
    const s = spots[i % spots.length];
    a.x = s[0] * TILE + TILE / 2;
    a.y = s[1] * TILE + TILE / 2;
    a.layer = 0;
  });
}

/** One fight to the end (or the time limit). */
export function skirmish(sc: Scenario, seed: number, limit = LIMIT): Result {
  const w = createWorld(options(sc, seed));
  const ag = w.units.filter((u) => u.kind === AGENT);
  const hs = w.units.filter((u) => u.kind === HOSTILE);
  if (sc.close) closeIn(w, ag, hs);
  const alive = (l: Unit[]) => l.filter((u) => u.hp > 0);
  const r: Result = { a: 0, h: 0, t: 0, hits: { a: 0, h: 0 }, shots: { a: 0, h: 0 }, wanted: 0, copsDown: 0, civsDown: 0, calls: 0 };
  const agentIds = new Set(ag.map((u) => u.id));
  const called = new Set<number>();
  let t = 0;
  for (; t < limit; t++) {
    const la = alive(ag);
    // win = every starting hostile down (police and backup are complications, not the objective)
    const lh = alive(hs);
    if (!la.length || !lh.length) break;
    if (t % 100 === 0) {
      const c = la[0];
      const target = lh.reduce((b, h) => (dist(c.x, c.y, h.x, h.y) < dist(c.x, c.y, b.x, b.y) ? h : b));
      issue(w, { t: 'attack', ids: la.map((u) => u.id), target: target.id });
    }
    step(w);
    for (const s of w.shots) {
      if (s.tick !== w.tick - 1) continue;
      const side = agentIds.has(s.from) ? 'a' : 'h';
      r.shots[side]++;
      if (s.hit) r.hits[side]++;
    }
    if (t % 20 === 0) {
      r.wanted = Math.max(r.wanted, wantedLevel(w));
      for (const c of w.calls) if (c.car) called.add(c.car);
    }
  }
  r.a = alive(ag).length;
  r.h = alive(hs).length;
  r.t = t;
  r.copsDown = w.units.filter((u) => u.kind === POLICE && u.hp <= 0).length;
  r.civsDown = w.units.filter((u) => u.kind === CIVILIAN && !u.job && u.hp < u.maxHp).length;
  r.calls = called.size;
  return r;
}

export interface MissionScenario {
  name: string;
  hostiles: number;
  lookouts?: boolean;
  built?: boolean;
  city?: boolean;
}

/** Go straight for the target, then walk everyone to extraction. 2 won, 1 lost after the target, 0 lost before. */
export function mission(sc: MissionScenario, seed: number): { state: number; end: number } {
  const w = createWorld({
    seed,
    agents: 4,
    civilians: 60,
    hostiles: sc.hostiles,
    police: sc.hostiles > 0,
    mission: true,
    lookouts: !!sc.lookouts,
    ...(sc.built ? { squad: [0, 1, 2, 3].map((build) => ({ build })) } : {}),
    ...(sc.city ? { arrivals: true, ems: true, traffic: 12 } : {}),
  });
  const ms = w.mission!;
  let down = false;
  for (let t = 0; t < LIMIT && ms.state < 2; t++) {
    const la = w.units.filter((u) => u.kind === AGENT && u.hp > 0);
    if (ms.state === 0 && t % 100 === 0) issue(w, { t: 'attack', ids: la.map((u) => u.id), target: ms.target });
    if (ms.state === 1) down = true;
    if (ms.state === 1 && t % 200 === 0) issue(w, { t: 'move', ids: la.map((u) => u.id), x: ms.ex, y: ms.ey, formation: 'line', spacing: 1500, together: false });
    step(w);
  }
  return { state: ms.state === 2 ? 2 : down ? 1 : 0, end: ms.endTick };
}

export const SKIRMISHES: Scenario[] = [
  { name: '4 agents vs 1 squad', hostiles: 4 },
  { name: '4 agents vs 2 squads', hostiles: 8 },
  { name: '4 agents vs 2 squads, crowd', hostiles: 8, civilians: 150 },
  { name: '2 agents vs 1 squad', agents: 2, hostiles: 4 },
  { name: '4 agents vs 1 squad, police', hostiles: 4, police: true },
  { name: '4 agents vs 2 squads, police', hostiles: 8, police: true },
  { name: '4 agents vs 1 squad, lookout', hostiles: 4, lookouts: true },
  { name: '4 agents vs 2 squads, lookouts', hostiles: 8, lookouts: true },
];

/** The busy city: police and gang backup drive in, fire engines and ambulances, traffic, a crowd. */
export const CITY: Scenario[] = [
  { name: '1 squad, busy city', hostiles: 4, civilians: 60, city: true },
  { name: '2 squads, busy city', hostiles: 8, civilians: 60, city: true },
  { name: '2 squads, busy city, built squad', hostiles: 8, civilians: 60, city: true, squad: [0, 1, 2, 3].map((build) => ({ build })) },
];

export const MISSIONS: MissionScenario[] = [
  { name: 'mission, guards only', hostiles: 0 },
  { name: 'mission, +1 squad, police', hostiles: 4 },
  { name: 'mission, +2 squads, police', hostiles: 8 },
  { name: 'mission, +2 sq, police, lookouts', hostiles: 8, lookouts: true },
  { name: 'same, default built squad', hostiles: 8, lookouts: true, built: true },
  { name: 'mission, +2 squads, busy city', hostiles: 8, city: true },
];

const D = [{ build: 0 }, { build: 1 }, { build: 2 }, { build: 3 }];
const all = (kit: number[]) => D.map((q) => ({ ...q, kit }));
const same = (build: number) => [0, 1, 2, 3].map(() => ({ build }));
/** Builds and kits against 2 squads with police. No row should win everything. */
export const LOADOUTS: { name: string; squad: { build: number; kit?: number[] }[] }[] = [
  { name: 'builds, default kits', squad: D },
  { name: 'builds, all SMGs', squad: all([1]) },
  { name: 'builds, all rifles', squad: all([2]) },
  { name: 'builds, all shotguns', squad: all([3]) },
  { name: 'builds, rifle + pistol', squad: all([2, 0]) },
  { name: '4 scouts', squad: same(0) },
  { name: '4 gunners', squad: same(1) },
  { name: '4 marksmen', squad: same(2) },
  { name: '4 heavies', squad: same(3) },
];
