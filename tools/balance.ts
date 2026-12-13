// Balance harness: runs scripted skirmishes over many seeds and prints win
// rates, so a change to weapons, units or tactics can be judged by numbers.
//   npm run balance              all scenarios, 20 seeds each
//   npm run balance -- 50        50 seeds each
// The squad's policy: every 5 s, attack the living hostile nearest the
// squad's first living agent (what a player clicking sensibly would do).
import { AGENT, HOSTILE, createWorld, dist, issue, step, type Unit } from '../src/sim/index.ts';

interface Scenario {
  name: string;
  agents: number;
  hostiles: number;
  civilians: number;
  police?: boolean;
}

const SCENARIOS: Scenario[] = [
  { name: '4 agents vs 1 squad', agents: 4, hostiles: 4, civilians: 0 },
  { name: '4 agents vs 2 squads', agents: 4, hostiles: 8, civilians: 0 },
  { name: '4 agents vs 2 squads, crowd', agents: 4, hostiles: 8, civilians: 150 },
  { name: '2 agents vs 1 squad', agents: 2, hostiles: 4, civilians: 0 },
  { name: '4 agents vs 1 squad, police', agents: 4, hostiles: 4, civilians: 0, police: true },
  { name: '4 agents vs 2 squads, police', agents: 4, hostiles: 8, civilians: 0, police: true },
];

const seeds = Number(process.argv[2] ?? 20);
const LIMIT = 12000; // 10 minutes of game time

function run(sc: Scenario, seed: number) {
  const w = createWorld({ seed, agents: sc.agents, civilians: sc.civilians, hostiles: sc.hostiles, police: !!sc.police });
  const ag = w.units.filter((u) => u.kind === AGENT);
  const hs = w.units.filter((u) => u.kind === HOSTILE);
  const alive = (l: Unit[]) => l.filter((u) => u.hp > 0);
  const hits = { a: 0, h: 0 };
  const shots = { a: 0, h: 0 };
  let t = 0;
  for (; t < LIMIT; t++) {
    const la = alive(ag);
    const lh = alive(hs);
    // win = every hostile down (police are a complication, not the objective)
    if (!la.length || !lh.length) break;
    if (t % 100 === 0) {
      const c = la[0];
      const target = lh.reduce((b, h) => (dist(c.x, c.y, h.x, h.y) < dist(c.x, c.y, b.x, b.y) ? h : b));
      issue(w, { t: 'attack', ids: la.map((u) => u.id), target: target.id });
    }
    step(w);
    for (const s of w.shots) {
      if (s.tick !== w.tick - 1) continue;
      const side = ag.some((u) => u.id === s.from) ? 'a' : 'h';
      shots[side]++;
      if (s.hit) hits[side]++;
    }
  }
  return { a: alive(ag).length, h: alive(hs).length, t, hits, shots };
}

console.log(`${seeds} seeds per scenario\n`);
console.log('scenario                        win%  agents left  time   agent hit%  hostile hit%');
for (const sc of SCENARIOS) {
  let wins = 0;
  let left = 0;
  let time = 0;
  const hits = { a: 0, h: 0 };
  const shots = { a: 0, h: 0 };
  for (let s = 1; s <= seeds; s++) {
    const r = run(sc, s);
    if (r.h === 0 && r.a > 0) wins++;
    left += r.a;
    time += r.t;
    for (const k of ['a', 'h'] as const) {
      hits[k] += r.hits[k];
      shots[k] += r.shots[k];
    }
  }
  const pct = (n: number, d: number) => (d ? ((100 * n) / d).toFixed(0) : '-');
  console.log(
    `${sc.name.padEnd(30)}  ${pct(wins, seeds).padStart(4)}  ${(left / seeds).toFixed(1).padStart(11)}  ${(time / seeds / 20).toFixed(0).padStart(4)}s  ${pct(hits.a, shots.a).padStart(10)}  ${pct(hits.h, shots.h).padStart(12)}`,
  );
}
