// SPDX-License-Identifier: Apache-2.0
// Mission kinds (Chris, 2026-12-21): eliminate, escort, rescue and sabotage,
// each a deed at a guarded post and then everyone to extraction.
import { describe, expect, it } from 'vitest';
import { MISSION_KINDS } from '#theme/content/combat.ts';
import { AGENT, EXTRACT_RADIUS, KIND_ESCORT, KIND_RESCUE, KIND_SABOTAGE, MISSION_EXTRACT, MISSION_LOST, MISSION_RUNNING, MISSION_WON, WARD_HELD, WARD_WITH, createWorld, issue, step, unitById, type World } from '../src/sim/index.ts';
import { damageCar } from '../src/sim/carDamage.ts';
import { TARGET_GROUP } from '../src/sim/mission.ts';

const make = (kind: number, seed = 3): World => createWorld({ seed, size: 128, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: true, missionKind: kind });
const agentsOf = (w: World) => w.units.filter((u) => u.kind === AGENT && u.hp > 0);
const send = (w: World, x: number, y: number): void => {
  issue(w, { t: 'move', ids: agentsOf(w).map((a) => a.id), x, y, formation: 'box', spacing: 1400, together: true });
};
const guardsDown = (w: World): void => {
  for (const u of w.units) if (u.group === TARGET_GROUP) u.hp = 0;
};
const runUntil = (w: World, done: () => boolean, most: number): number => {
  let t = 0;
  for (; t < most && !done(); t++) step(w);
  return t;
};

describe('mission kinds', () => {
  it('has the four kinds the theme names', () => {
    expect(MISSION_KINDS.map((k) => k.id)).toEqual(['eliminate', 'escort', 'rescue', 'sabotage']);
  });

  it('escort: the client keeps with the squad across the city, and arriving with them wins', () => {
    const w = make(KIND_ESCORT);
    const ms = w.mission!;
    expect(ms.state).toBe(MISSION_EXTRACT);
    const client = unitById(w, ms.ward)!;
    expect(client.ward).toBe(WARD_WITH);
    guardsDown(w);
    send(w, ms.ex, ms.ey);
    let farthest = 0;
    runUntil(w, () => {
      const lead = agentsOf(w).reduce((a, b) => (Math.hypot(a.x - client.x, a.y - client.y) < Math.hypot(b.x - client.x, b.y - client.y) ? a : b));
      farthest = Math.max(farthest, Math.hypot(lead.x - client.x, lead.y - client.y));
      return ms.state >= MISSION_WON;
    }, 6000);
    expect(ms.state).toBe(MISSION_WON);
    expect(Math.hypot(client.x - ms.ex, client.y - ms.ey)).toBeLessThanOrEqual(EXTRACT_RADIUS);
    // never left far behind the nearest agent
    expect(farthest).toBeLessThan(12000);
  });

  it('rescue: reaching the held hostage frees them, and bringing them out wins', () => {
    const w = make(KIND_RESCUE);
    const ms = w.mission!;
    const hostage = unitById(w, ms.ward)!;
    expect(ms.state).toBe(MISSION_RUNNING);
    expect(hostage.ward).toBe(WARD_HELD);
    guardsDown(w);
    // held, they stay put
    const at = [hostage.x, hostage.y];
    run(w, 100);
    expect([hostage.x, hostage.y]).toEqual(at);
    send(w, hostage.x, hostage.y);
    runUntil(w, () => ms.state !== MISSION_RUNNING, 6000);
    expect(ms.state).toBe(MISSION_EXTRACT);
    expect(hostage.ward).toBe(WARD_WITH);
    send(w, ms.ex, ms.ey);
    runUntil(w, () => ms.state >= MISSION_WON, 8000);
    expect(ms.state).toBe(MISSION_WON);
  });

  it('sabotage: destroying the guarded car opens extraction', () => {
    const w = make(KIND_SABOTAGE);
    const ms = w.mission!;
    const car = w.vehicles.find((v) => v.id === ms.car)!;
    expect(car).toBeDefined();
    expect(Math.hypot(car.x - ms.postX, car.y - ms.postY)).toBe(0);
    expect(w.units.filter((u) => u.group === TARGET_GROUP).length).toBeGreaterThan(0);
    damageCar(w, car, 100000);
    runUntil(w, () => ms.state !== MISSION_RUNNING, 2000);
    expect(ms.state).toBe(MISSION_EXTRACT);
  });

  it("losing the person in the squad's charge loses the mission", () => {
    for (const kind of [KIND_ESCORT, KIND_RESCUE]) {
      const w = make(kind);
      unitById(w, w.mission!.ward)!.hp = 0;
      step(w);
      expect(w.mission!.state).toBe(MISSION_LOST);
    }
  });

  it('a woken gang shoots at the client; agents and police never do', async () => {
    const { isEnemy } = await import('../src/sim/lineOfFire.ts');
    const w = make(KIND_ESCORT);
    const client = unitById(w, w.mission!.ward)!;
    const guard = w.units.find((u) => u.group === TARGET_GROUP)!;
    expect(isEnemy(w, guard, client)).toBe(false);
    guard.alert = 1;
    expect(isEnemy(w, guard, client)).toBe(true);
    expect(isEnemy(w, agentsOf(w)[0], client)).toBe(false);
  });
});

function run(w: World, n: number): void {
  for (let i = 0; i < n; i++) step(w);
}
