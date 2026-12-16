// SPDX-License-Identifier: Apache-2.0
// Guarded zones: alert levels by depth, attacking intruders, not chasing far.
import { describe, expect, it } from 'vitest';
import { STANCES, ZONE } from '#theme/content/combat.ts';
import {
  AGENT,
  HOSTILE,
  ONE,
  createWorld,
  dist,
  heatOf,
  issue,
  makeVision,
  step,
  tileCenter,
  zoneAlarm,
  zoneLevelAt,
  type GameMap,
  type Unit,
  type World,
} from '../src/sim/index.ts';

const COVERT = STANCES.findIndex((s) => s.id === 'covert');

function openMap(w: number, h: number): GameMap {
  return { w, h, seed: 0, blocked: new Uint8Array(w * h), height: new Uint8Array(w * h), spawnX: 1, spawnY: 1 };
}

/** A Covert agent and two unarmed hostiles (group 5) at (40, 20) on an open 96x40 map; zone optional. */
function field(zone: boolean): { w: World; a: Unit; hs: Unit[] } {
  const w = createWorld({ seed: 3, agents: 1, civilians: 0, incidents: false, size: 64 });
  w.map = openMap(96, 40);
  w.vision = makeVision(w.map);
  const a = w.units.find((u) => u.kind === AGENT)!;
  a.hp = a.maxHp = 100000;
  issue(w, { t: 'stance', ids: [a.id], stance: COVERT });
  const hs: Unit[] = [];
  for (const [tx, ty] of [[40, 20], [40, 22]]) {
    issue(w, { t: 'spawn', kind: HOSTILE, x: tileCenter(tx), y: tileCenter(ty) });
    const h = w.units[w.units.length - 1];
    h.group = 5;
    h.weapon = -1;
    h.inv = [];
    h.idle = 1e9;
    h.fx = -ONE;
    h.fy = 0;
    hs.push(h);
  }
  if (zone) w.zones.push({ group: 5, x: hs[0].x, y: hs[0].y });
  return { w, a, hs };
}

function place(a: Unit, h: Unit, m: number): void {
  a.x = h.x - m * 1000;
  a.y = h.y;
}

function run(w: World, n: number): void {
  for (let i = 0; i < n; i++) step(w);
}

describe('guarded zones', () => {
  it('levels deepen towards the centre', () => {
    const z = { group: 1, x: 0, y: 0 };
    expect(zoneLevelAt(z, ZONE.radius + 1000, 0)).toBe(0);
    expect(zoneLevelAt(z, ZONE.radius - 500, 0)).toBe(1);
    expect(zoneLevelAt(z, (ZONE.radius * (ZONE.warnPct - 5)) / 100, 0)).toBe(2);
    expect(zoneLevelAt(z, 1000, 0)).toBe(3);
  });

  it('a Covert agent in the core is attacked on sight; the same spot without a zone is ignored', () => {
    for (const zone of [false, true]) {
      const { w, a, hs } = field(zone);
      place(a, hs[0], 4);
      run(w, 40);
      expect(hs[0].alert).toBe(zone ? 1 : 0);
      if (zone) expect(zoneAlarm(w).level).toBe(3);
    }
  });

  it('in the outer ring even a squad without a lookout grows suspicious', () => {
    const plain = field(false);
    place(plain.a, plain.hs[0], ZONE.radius / 1000 - 2);
    run(plain.w, 100);
    expect(heatOf(plain.w, 5).meter).toBe(0);
    const nest = field(true);
    place(nest.a, nest.hs[0], ZONE.radius / 1000 - 2);
    run(nest.w, 100);
    expect(heatOf(nest.w, 5).meter).toBeGreaterThan(0);
  });

  it('defenders do not chase far beyond the zone', () => {
    const { w, a, hs } = field(true);
    place(a, hs[0], 3);
    run(w, 20);
    expect(hs[0].alert).toBe(1);
    // the agent flees far away; the defenders' last sighting is beyond the leash
    a.x = tileCenter(2);
    a.y = tileCenter(2);
    for (const h of hs) {
      h.lastX = a.x;
      h.lastY = a.y;
    }
    run(w, 400);
    for (const h of hs) expect(dist(h.x, h.y, tileCenter(40), tileCenter(20))).toBeLessThan(ZONE.radius + 2000);
  });

  it('the hideouts option makes gang squads hold guarded zones', () => {
    const w = createWorld({ seed: 7, agents: 1, civilians: 0, incidents: false, size: 128, hostiles: 16, hideouts: 2 });
    expect(w.zones.length).toBe(2);
    const g = w.zones[0].group;
    const home = w.units.filter((u) => u.kind === HOSTILE && u.group === g);
    run(w, 600);
    for (const u of home) expect(dist(u.x, u.y, w.zones[0].x, w.zones[0].y)).toBeLessThan(8000);
  });
});
