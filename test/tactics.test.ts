// SPDX-License-Identifier: Apache-2.0
// Squad tactics (sim/tactics.ts): advance, fall back and flank pick spots by the
// same rating as Take cover with their own weights; advance and fall back move
// in halves, one moving while the other covers it; gangs and police choose
// them for themselves.
import { describe, expect, it } from 'vitest';
import { AGENT, HOSTILE, TACTIC_ADVANCE, TACTIC_FALL_BACK, TACTIC_FLANK, createWorld, issue, makeVision, step, tileCenter, type GameMap, type Unit, type World } from '../src/sim/index.ts';
import { applyTactic } from '../src/sim/tactics.ts';
import { TACTICS } from '#theme/content/combat.ts';

/** An open 60 x 40 street with low walls dotted about: a row of 2-tile crates every 6 tiles. */
function field(): GameMap {
  const m: GameMap = { w: 60, h: 40, seed: 0, blocked: new Uint8Array(60 * 40), height: new Uint8Array(60 * 40), spawnX: 1, spawnY: 1 };
  m.low = new Uint8Array(m.w * m.h);
  for (let x = 6; x < 56; x += 6)
    for (let y = 4; y < 36; y += 6)
      for (const dy of [0, 1]) {
        const i = (y + dy) * m.w + x;
        m.blocked[i] = 1;
        m.height[i] = 10;
        m.low[i] = 1;
      }
  return m;
}

/** Four agents at x = 10 and, across the street at x = 46, four gang members the squad can see. */
function scene(): { w: World; agents: Unit[]; foes: Unit[] } {
  const w = createWorld({ seed: 5, agents: 4, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false, size: 64 });
  w.map = field();
  w.vision = makeVision(w.map);
  w.vision.vis.fill(1);
  const agents = w.units.filter((u) => u.kind === AGENT);
  agents.forEach((a, i) => {
    a.x = tileCenter(10);
    a.y = tileCenter(14 + i * 3);
    a.postX = a.x;
    a.postY = a.y;
  });
  for (let i = 0; i < 4; i++) issue(w, { t: 'spawn', kind: HOSTILE, x: tileCenter(46), y: tileCenter(14 + i * 3) });
  const foes = w.units.filter((u) => u.kind === HOSTILE);
  return { w, agents, foes };
}

const meanX = (units: Unit[]): number => units.reduce((s, u) => s + u.x, 0) / units.length / 1000;

/** Freeze everyone's fighting: these tests look at where they go, not who wins. */
function noFight(units: Unit[]): void {
  for (const u of units) {
    u.target = 0;
    u.hp = u.maxHp = 1e6;
  }
}

describe('squad tactics', () => {
  it('advance: halves take turns, so never more than half the squad moves at once, and it ends nearer', () => {
    const { w, agents, foes } = scene();
    const start = meanX(agents);
    issue(w, { t: 'cover', ids: agents.map((a) => a.id), tactic: TACTIC_ADVANCE });
    expect(agents.filter((a) => a.moving).length).toBeLessThanOrEqual(2);
    let most = 0;
    let swaps = 0;
    let last = agents.map((a) => a.bound).join();
    for (let t = 0; t < 1200 && agents.some((a) => a.tactic); t++) {
      noFight([...agents, ...foes]);
      step(w);
      most = Math.max(most, agents.filter((a) => a.moving).length);
      const now = agents.map((a) => a.bound).join();
      if (now !== last) swaps++;
      last = now;
    }
    expect(most).toBeLessThanOrEqual(2);
    expect(swaps).toBeGreaterThan(0);
    expect(agents.every((a) => !a.tactic)).toBe(true);
    expect(meanX(agents)).toBeGreaterThan(start + 3);
    expect(Math.max(...agents.map((a) => a.x / 1000))).toBeLessThan(46 - TACTICS.advance.keepOff + 1);
  });

  it('fall back: it moves away in turns and stops once clear or out of moves', () => {
    const { w, agents, foes } = scene();
    for (const a of agents) a.x += 12000;
    const start = meanX(agents);
    issue(w, { t: 'cover', ids: agents.map((a) => a.id), tactic: TACTIC_FALL_BACK });
    for (let t = 0; t < 1500 && agents.some((a) => a.tactic); t++) {
      noFight([...agents, ...foes]);
      step(w);
      expect(agents.filter((a) => a.moving).length).toBeLessThanOrEqual(2);
    }
    expect(agents.every((a) => !a.tactic)).toBe(true);
    expect(meanX(agents)).toBeLessThan(start - 3);
  });

  it('flank: half go round to the side of the enemy, the rest take cover', () => {
    const { w, agents, foes } = scene();
    // the gang in a tight knot in the middle of the street
    foes.forEach((f, i) => {
      f.x = tileCenter(40);
      f.y = tileCenter(18 + i);
    });
    applyTactic(w, agents.map((a) => a.id), TACTIC_FLANK);
    const flankers = agents.filter((a) => a.bound === 0);
    expect(flankers.length).toBe(2);
    const angle = (u: Unit): number => {
      // the angle at the gang between this agent and the squad's start, degrees
      const fx = tileCenter(40);
      const fy = tileCenter(19);
      const a = Math.atan2(u.postY - fy, u.postX - fx);
      const b = Math.atan2(tileCenter(18.5) - fy, tileCenter(10) - fx);
      let d = Math.abs(a - b);
      if (d > Math.PI) d = 2 * Math.PI - d;
      return (d * 180) / Math.PI;
    };
    expect(Math.max(...flankers.map(angle))).toBeGreaterThan(30);
    for (let t = 0; t < 800 && agents.some((a) => a.tactic); t++) {
      noFight([...agents, ...foes]);
      step(w);
    }
    expect(agents.every((a) => !a.tactic)).toBe(true);
  });

  it('a new order calls the tactic off for whoever it is given to', () => {
    const { w, agents } = scene();
    issue(w, { t: 'cover', ids: agents.map((a) => a.id), tactic: TACTIC_ADVANCE });
    issue(w, { t: 'stop', ids: [agents[0].id] });
    expect(agents[0].tactic).toBe(0);
    expect(agents[1].tactic).toBe(TACTIC_ADVANCE);
  });

  it('a gang squad that has lost half its number and lacks the nerve falls back by itself', () => {
    const { w, agents, foes } = scene();
    foes[0].hp = 0;
    foes[1].hp = 0;
    for (const f of foes) {
      f.alert = 1;
      f.nerve = 30;
    }
    let fell = false;
    for (let t = 0; t < 200 && !fell; t++) {
      for (const f of foes) if (f.hp > 0) f.target = agents[0].id;
      step(w);
      fell = foes.some((f) => f.tactic === TACTIC_FALL_BACK);
    }
    expect(fell).toBe(true);
  });

  it('a bold gang squad that outnumbers the agents it fights advances', () => {
    const { w, agents, foes } = scene();
    for (const a of agents.slice(1)) a.hp = 0;
    for (const f of foes) {
      f.alert = 1;
      f.nerve = 90;
    }
    let went = 0;
    for (let t = 0; t < 200 && !went; t++) {
      for (const f of foes) f.target = agents[0].id;
      step(w);
      went = foes.find((f) => f.tactic)?.tactic ?? 0;
    }
    // bold and outnumbering: it advances, or flanks if the agent is behind cover from it
    expect([TACTIC_ADVANCE, TACTIC_FLANK]).toContain(went);
  });
});
