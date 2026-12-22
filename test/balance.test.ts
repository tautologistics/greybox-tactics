// SPDX-License-Identifier: Apache-2.0
// Balance bands, run on every check: broad limits that catch a change which
// makes fights trivial or hopeless. The full report is `npm run balance`.
import { afterEach, describe, expect, it } from 'vitest';
import { applyChanges, applyPreset } from '../src/client/tuning.ts';
import { CITY, SKIRMISHES, skirmish, won, type Scenario } from '../tools/balance-lib.ts';

// 16, not 8: with 8, one seed's fight going the other way after an unrelated
// change (rounded corners, 2026-12-15) moved a rate across a band on its own
const SEEDS = 16;
const rate = (sc: Scenario) => {
  let n = 0;
  for (let s = 1; s <= SEEDS; s++) if (won(skirmish(sc, s))) n++;
  return n / SEEDS;
};
const named = (name: string) => [...SKIRMISHES, ...CITY].find((s) => s.name === name)!;

// each band runs 16 whole fights: their time depends on the machine, not the code
describe('balance bands', { timeout: 60000 }, () => {
  afterEach(() => applyChanges({}));

  it('a full squad beats one gang squad most of the time', () => {
    expect(rate(named('4 agents vs 1 squad'))).toBeGreaterThanOrEqual(0.6);
  });

  it('two gang squads are a real fight: neither side wins every time', () => {
    const r = rate(named('4 agents vs 2 squads'));
    expect(r).toBeGreaterThanOrEqual(0.15);
    // kinder to the squad since 2026-12-13 (Chris: early fights went south too fast)
    expect(r).toBeLessThanOrEqual(0.95);
  });

  it('two agents against a full squad usually lose', () => {
    expect(rate(named('2 agents vs 1 squad'))).toBeLessThanOrEqual(0.6);
  });

  it('the busy city draws the police into a two-squad fight', () => {
    // a gang fight alone earns no stars (2026-12-16: wanted points come from
    // firing on police and hurting civilians, not gang members); officers who
    // come to look and see the shooting still make the agents wanted
    let peak = 0;
    for (let s = 1; s <= 4; s++) peak = Math.max(peak, skirmish(named('2 squads, busy city'), s).wanted);
    expect(peak).toBeGreaterThanOrEqual(1);
  });

  it('the presets line up: Forgiving wins more than Hard', () => {
    const sc = named('4 agents vs 2 squads');
    applyPreset('forgiving');
    const easy = rate(sc);
    applyPreset('hard');
    const hard = rate(sc);
    expect(easy).toBeGreaterThan(hard + 0.25);
  });

  it('the tuning panel numbers reach the fights', () => {
    const sc = named('4 agents vs 2 squads');
    const base = rate(sc);
    // gangs that take ages to open fire lose more often (20 s: since targets must be
    // in sight, 2026-12-15, a 10 s delay no longer moved this rate across 16 seeds)
    applyChanges({ 'REACTION.base': 400 });
    expect(rate(sc)).toBeGreaterThan(base);
  });

  it('fight length stretches fights without deciding them', () => {
    const sc = named('4 agents vs 1 squad');
    const time = () => {
      let t = 0;
      for (let s = 1; s <= 6; s++) t += skirmish(sc, s).t;
      return t;
    };
    const slow = time();
    applyChanges({ 'FIGHT_PACE.toughness': 100, 'FIGHT_PACE.agents': 100, 'FIGHT_PACE.damage': 100, 'FIGHT_PACE.rate': 100 });
    const quick = time();
    // 1.25 until 2026-12-20; squads now move by tactics (falling back, flanking),
    // time the pace knobs don't scale, so over these 6 seeds 1.42 became 1.21
    expect(slow).toBeGreaterThan(quick * 1.15);
  });
});
