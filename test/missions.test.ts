// SPDX-License-Identifier: Apache-2.0
// Mission kinds (Chris, 2026-12-21): eliminate, escort, rescue and sabotage,
// each a deed at a guarded post and then everyone to extraction.
import { describe, expect, it } from 'vitest';
import { MISSION_KINDS } from '#theme/content/combat.ts';
import { AGENT, EXTRACT_RADIUS, KIND_ESCORT, KIND_RESCUE, KIND_SABOTAGE, MISSION_EXTRACT, MISSION_LOST, MISSION_RUNNING, MISSION_WON, WARD_HELD, WARD_WITH, createWorld, issue, step, unitById, type World } from '../src/sim/index.ts';
import { damageCar } from '../src/sim/carDamage.ts';
import { FIX_BUILDING, FIX_DEVICE, SABOTAGE_BUILDING, SABOTAGE_DEVICE, SABOTAGE_VEHICLE, fixtureById } from '../src/sim/index.ts';
import { KIND_SUBDUE, TARGET_GROUP } from '../src/sim/mission.ts';
import * as await_isEnemy from '../src/sim/lineOfFire.ts';

const make = (kind: number, seed = 3, sabotage = -1): World => createWorld({ seed, size: 128, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: true, missionKind: kind, sabotage });
const agentsOf = (w: World) => w.units.filter((u) => u.kind === AGENT && u.hp > 0);
const send = (w: World, x: number, y: number): void => {
  issue(w, { t: 'move', ids: agentsOf(w).map((a) => a.id), x, y, formation: 'box', spacing: 1400, together: true });
};
const guardsDown = (w: World): void => {
  for (const u of w.units) if (u.group === TARGET_GROUP && u.id !== w.mission!.target) u.hp = 0;
};
const runUntil = (w: World, done: () => boolean, most: number): number => {
  let t = 0;
  for (; t < most && !done(); t++) step(w);
  return t;
};

describe('mission kinds', () => {
  it('has the four kinds the theme names', () => {
    expect(MISSION_KINDS.map((k) => k.id)).toEqual(['eliminate', 'escort', 'rescue', 'sabotage', 'subdue']);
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
    const w = make(KIND_SABOTAGE, 3, SABOTAGE_VEHICLE);
    const ms = w.mission!;
    const car = w.vehicles.find((v) => v.id === ms.car)!;
    expect(car).toBeDefined();
    expect(Math.hypot(car.x - ms.postX, car.y - ms.postY)).toBe(0);
    expect(w.units.filter((u) => u.group === TARGET_GROUP).length).toBeGreaterThan(0);
    damageCar(w, car, 100000);
    runUntil(w, () => ms.state !== MISSION_RUNNING, 2000);
    expect(ms.state).toBe(MISSION_EXTRACT);
  });

  /** Open street tiles beside the fixture's tiles, nearest its middle first. */
  const besideIt = (w: World, cells: number[]): [number, number][] => {
    const map = w.map;
    const out: [number, number][] = [];
    for (const i of cells) {
      const x = i % map.w;
      const y = (i / map.w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const j = (y + dy) * map.w + x + dx;
        if (!map.blocked[j] && !(map.ground && map.ground[j]) && !out.some((c) => c[0] === x + dx && c[1] === y + dy)) out.push([x + dx, y + dy]);
      }
    }
    return out;
  };
  /** Put agents on the given tiles and have each set a timed charge there. */
  const charge = (w: World, spots: [number, number][]): void => {
    const team = agentsOf(w);
    spots.forEach(([tx, ty], k) => {
      const a = team[k % team.length];
      a.x = a.goalX = tx * 1000 + 500;
      a.y = a.goalY = ty * 1000 + 500;
      a.path = [];
      issue(w, { t: 'plant', ids: [a.id], mode: 1, x: a.x, y: a.y, timer: 60 });
    });
  };

  it('sabotage: a device stands against a wall, blocks its tile, and a charge set beside it destroys it', () => {
    const w = make(KIND_SABOTAGE, 3, SABOTAGE_DEVICE);
    const ms = w.mission!;
    const device = fixtureById(w, ms.fixture)!;
    expect(device.kind).toBe(FIX_DEVICE);
    const i = device.cells[0];
    expect(w.map.blocked[i]).toBe(1);
    expect(w.map.low![i]).toBe(1);
    expect(Math.hypot(device.x - ms.postX, device.y - ms.postY)).toBe(0);
    guardsDown(w);
    charge(w, besideIt(w, device.cells).slice(0, 1));
    runUntil(w, () => ms.state !== MISSION_RUNNING, 600);
    expect(device.wreck).toBeGreaterThan(0);
    expect(ms.state).toBe(MISSION_EXTRACT);
  });

  it('sabotage: a building takes charges set against its walls, one is not enough, and a frag far off does nothing', () => {
    const w = make(KIND_SABOTAGE, 3, SABOTAGE_BUILDING);
    const ms = w.mission!;
    const building = fixtureById(w, ms.fixture)!;
    expect(building.kind).toBe(FIX_BUILDING);
    expect(building.cells.length).toBeGreaterThanOrEqual(6);
    guardsDown(w);
    const spots = besideIt(w, building.cells);
    charge(w, spots.slice(0, 1));
    runUntil(w, () => w.throws.length > 0, 200);
    runUntil(w, () => w.throws.length === 0, 400);
    expect(building.hp).toBeLessThan(building.maxHp);
    expect(building.wreck).toBe(0);
    charge(w, spots.slice(1, 3));
    runUntil(w, () => ms.state !== MISSION_RUNNING, 800);
    expect(building.wreck).toBeGreaterThan(0);
    expect(ms.state).toBe(MISSION_EXTRACT);
  });

  it('sabotage picks each target the seed asks for, and a saved run keeps its fixture', async () => {
    const { restore, snapshot, hashWorld } = await import('../src/sim/snapshot.ts');
    const seen = new Set<number>();
    for (let seed = 1; seed <= 12; seed++) {
      const w = make(KIND_SABOTAGE, seed);
      const ms = w.mission!;
      seen.add(ms.fixture ? fixtureById(w, ms.fixture)!.kind + 1 : 0);
    }
    expect(seen.size).toBe(3);
    const w = make(KIND_SABOTAGE, 3, SABOTAGE_DEVICE);
    for (let t = 0; t < 20; t++) step(w);
    const back = restore(snapshot(w));
    expect(hashWorld(back)).toBe(hashWorld(w));
    const cell = fixtureById(back, back.mission!.fixture)!.cells[0];
    expect(back.map.blocked[cell]).toBe(1);
  });

  it('subdue: an agent lassoes the target, who is pulled along to extraction, and that wins', () => {
    const w = make(KIND_SUBDUE);
    const ms = w.mission!;
    const vip = unitById(w, ms.target)!;
    expect(ms.ward).toBe(vip.id);
    expect(vip.weapon).toBe(-1);
    guardsDown(w);
    const team = agentsOf(w);
    // agents never fire on the one to take alive
    const { isEnemy } = await_isEnemy;
    expect(isEnemy(w, team[0], vip)).toBe(false);
    // bring the squad 8 m off, then lasso
    for (const [k, a] of team.entries()) {
      a.x = a.goalX = vip.x + 8000 + k * 600;
      a.y = a.goalY = vip.y;
      a.path = [];
      a.moving = false;
    }
    const before = team[0].lassos;
    issue(w, { t: 'lasso', ids: [team[0].id], target: vip.id });
    runUntil(w, () => vip.tether > 0, 600);
    expect(vip.tether).toBe(team[0].id);
    expect(team[0].towing).toBe(vip.id);
    expect(team[0].lassos).toBeLessThan(before);
    runUntil(w, () => ms.state !== MISSION_RUNNING, 50);
    expect(ms.state).toBe(MISSION_EXTRACT);
    send(w, ms.ex, ms.ey);
    let farthest = 0;
    runUntil(w, () => {
      farthest = Math.max(farthest, Math.hypot(team[0].x - vip.x, team[0].y - vip.y));
      return ms.state !== MISSION_EXTRACT;
    }, 9000);
    expect(vip.tether).toBe(team[0].id);
    expect(farthest).toBeLessThan(9000);
    expect(ms.state).toBe(MISSION_WON);
  });

  it('a lasso line snaps when the holder lets go, and the captive is free again', () => {
    const w = make(KIND_SUBDUE);
    const vip = unitById(w, w.mission!.target)!;
    guardsDown(w);
    const a = agentsOf(w)[0];
    a.x = vip.x + 2000;
    a.y = vip.y;
    a.path = [];
    a.moving = false;
    issue(w, { t: 'lasso', ids: [a.id], target: vip.id });
    runUntil(w, () => vip.tether > 0, 400);
    expect(vip.tether).toBe(a.id);
    issue(w, { t: 'release', ids: [a.id] });
    step(w);
    expect(vip.tether).toBe(0);
    expect(a.towing).toBe(0);
    expect(vip.dazed).toBeGreaterThan(0);
  });

  it('the Subdue stance holds fire and goes after a gang member it sees with the lasso', async () => {
    const { STANCES } = await import('#theme/content/combat.ts');
    const subdue = STANCES.findIndex((s) => s.id === 'subdue');
    expect(subdue).toBeGreaterThan(0);
    const w = make(KIND_SUBDUE);
    const vip = unitById(w, w.mission!.target)!;
    guardsDown(w);
    const a = agentsOf(w)[0];
    a.x = vip.x + 9000;
    a.y = vip.y;
    a.path = [];
    a.moving = false;
    // looking west, toward the target (a view cone, sight.ts)
    Object.assign(a, { fx: -1024, fy: 0, lookX: -1024, lookY: 0 });
    issue(w, { t: 'stance', ids: [a.id], stance: subdue });
    runUntil(w, () => vip.tether > 0, 800);
    expect(vip.tether).toBe(a.id);
    expect(w.shots.filter((s) => s.from === a.id).length).toBe(0);
  });

  it('no order or stance fires on the one to take alive, caught or not', () => {
    const w = make(KIND_SUBDUE);
    const vip = unitById(w, w.mission!.target)!;
    const team = agentsOf(w);
    // the squad stands round them, Engage, with an attack order and a Fire here zone on them
    team.forEach((a, k) => {
      a.x = a.goalX = vip.x + 3000 + k * 500;
      a.y = a.goalY = vip.y + 2000;
      a.path = [];
      a.moving = false;
    });
    issue(w, { t: 'attack', ids: team.map((a) => a.id), target: vip.id });
    for (const a of team) expect(a.focus).not.toBe(vip.id);
    issue(w, { t: 'duty', ids: [team[1].id], duty: 1, x: vip.x, y: vip.y, r: 3000 });
    issue(w, { t: 'lasso', ids: [team[0].id], target: vip.id });
    for (let t = 0; t < 400; t++) {
      step(w);
      // keep trying to make it a target
      team[2].focus = vip.id;
      team[2].target = vip.id;
    }
    expect(vip.hp).toBeGreaterThan(0);
    expect(w.shots.filter((s) => s.to === vip.id).length).toBe(0);
    expect(vip.tether).toBe(team[0].id);
  });

  it('the unarmed one to take alive holds its ground when the shooting starts, never running at the squad', () => {
    const w = make(KIND_SUBDUE);
    const ms = w.mission!;
    const vip = unitById(w, ms.target)!;
    const team = agentsOf(w);
    team.forEach((a, k) => {
      a.x = a.goalX = vip.x + 14000 + k * 500;
      a.y = a.goalY = vip.y;
      a.path = [];
      a.moving = false;
    });
    const guard = w.units.find((u) => u.group === TARGET_GROUP && u.id !== vip.id)!;
    issue(w, { t: 'attack', ids: team.map((a) => a.id), target: guard.id });
    const x0 = vip.x;
    const y0 = vip.y;
    let closest = Infinity;
    for (let t = 0; t < 1200; t++) {
      step(w);
      for (const a of team) closest = Math.min(closest, Math.hypot(a.x - vip.x, a.y - vip.y));
    }
    expect(vip.alert).toBeGreaterThan(0);
    // it may run clear of a grenade, but it doesn't head for the squad
    expect(Math.hypot(vip.x - x0, vip.y - y0)).toBeLessThan(7000);
  });

  it("losing the person in the squad's charge loses the mission", () => {
    for (const kind of [KIND_ESCORT, KIND_RESCUE, KIND_SUBDUE]) {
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
