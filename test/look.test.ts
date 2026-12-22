// SPDX-License-Identifier: Apache-2.0
// Where a unit looks while it walks (src/sim/look.ts; rules book chapter 2,
// Looking while walking): round a blind corner on its route before it gets
// there, else a slow scan each side of the way it goes; the gun it carries with
// nothing to shoot at points where it looks.
import { describe, expect, it } from 'vitest';
import { CARRY_UP, STANCES } from '#theme/content/combat.ts';
import { LOOK } from '#theme/content/movement.ts';
import { AGENT, createWorld, type Unit, type World } from '../src/sim/index.ts';
import { resolveCombat } from '../src/sim/fighting.ts';
import { lookStep } from '../src/sim/look.ts';
import { isOpaque } from '../src/sim/map.ts';
import { ONE } from '../src/sim/math.ts';

const open = (w: World, x: number, y: number) => x >= 0 && y >= 0 && x < w.map.w && y < w.map.h && !w.map.blocked[y * w.map.w + x];
const wall = (w: World, x: number, y: number) => x >= 0 && y >= 0 && x < w.map.w && y < w.map.h && isOpaque(w.map, y * w.map.w + x);
const c = (t: number) => t * 1000 + 500;

/** A building's south-west corner with open street up its west side and along its north side. */
function corner(w: World): [number, number] | null {
  for (let y = 6; y < w.map.h - 8; y++)
    for (let x = 2; x < w.map.w - 6; x++) {
      if (!wall(w, x, y) || !wall(w, x + 1, y) || !wall(w, x, y + 1) || !wall(w, x + 1, y + 1)) continue;
      let ok = open(w, x - 1, y - 1);
      for (let k = 0; k <= 4 && ok; k++) ok = open(w, x - 1, y + k) && open(w, x + k - 1, y - 1);
      if (ok && !open(w, x, y - 1 + 1)) return [x, y];
    }
  return null;
}

/** An agent walking north up the street toward the corner, to turn east round it. */
function walker(w: World, x: number, y: number): Unit {
  const a = w.units.find((u) => u.kind === AGENT)!;
  for (const o of w.units) if (o !== a) o.hp = 0;
  a.x = c(x - 1);
  a.y = c(y + 4);
  a.fx = 0;
  a.fy = -ONE;
  a.lookX = 0;
  a.lookY = -ONE;
  a.path = [c(x - 1), c(y - 1), c(x + 4), c(y - 1)];
  a.pathIdx = 0;
  a.moving = true;
  a.target = 0;
  return a;
}

describe('looking while walking', () => {
  const w = createWorld({ seed: 3, size: 96, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false });
  const at = corner(w);

  it('a wary walker looks round the blind corner ahead before it gets there; an unwary one looks the way it goes', () => {
    expect(at).not.toBeNull();
    const [x, y] = at!;
    const a = walker(w, x, y);
    for (let t = 0; t < 20; t++) {
      lookStep(w, () => 0);
      w.tick++;
    }
    // the corner turns east: it looks east of north, toward the hidden street
    // (5 m short of it, the first hidden point is about 11 degrees off)
    expect(a.peekX).toBeGreaterThan(c(x - 1));
    expect(a.lookX).toBeGreaterThan(150);
    expect(a.lookY).toBeLessThan(0);
    const b = walker(w, x, y);
    for (let t = 0; t < 20; t++) {
      lookStep(w, () => -1);
      w.tick++;
    }
    expect([b.lookX, b.lookY]).toEqual([0, -ONE]);
  });

  it('with nothing hidden ahead it scans a few degrees each side, no more', () => {
    const [x, y] = at!;
    const a = walker(w, x, y);
    // straight up the open street only
    a.path = [c(x - 1), c(y)];
    a.y = c(y + 4);
    let most = 0;
    let least = 0;
    for (let t = 0; t < LOOK.period * 2; t++) {
      lookStep(w, () => 14);
      w.tick++;
      most = Math.max(most, a.lookX);
      least = Math.min(least, a.lookX);
    }
    expect(a.peekX).toBe(0);
    // sin 14 degrees is about 0.24 of ONE: both sides reached, neither passed
    expect(most).toBeGreaterThan(150);
    expect(least).toBeLessThan(-150);
    expect(Math.max(most, -least)).toBeLessThan(270);
  });

  it('a gun carried up with nothing to shoot at is trained where the agent looks', () => {
    const [x, y] = at!;
    const a = walker(w, x, y);
    a.weapon = a.inv[0];
    // Pursue carries the gun up
    a.stance = STANCES.findIndex((s) => s.id === 'pursue');
    a.carry = CARRY_UP;
    for (let t = 0; t < 20; t++) {
      lookStep(w, () => 0);
      resolveCombat(w);
      w.tick++;
    }
    expect(a.lookX).toBeGreaterThan(150);
    expect([a.aimX, a.aimY]).toEqual([a.lookX, a.lookY]);
  });
});

describe('looking while walking, closer in', () => {
  it('nearer the corner it looks further round it, never past LOOK.most', () => {
    const w = createWorld({ seed: 3, size: 96, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false });
    const [x, y] = corner(w)!;
    const a = walker(w, x, y);
    a.y = c(y + 1);
    for (let t = 0; t < 30; t++) {
      lookStep(w, () => 0);
      w.tick++;
    }
    // two metres from the corner the hidden street is further round to the east
    // than from five (about 11 degrees there, about 27 here)
    expect(a.lookX).toBeGreaterThan(400);
    // never past LOOK.most off the way it goes
    expect(-a.lookY).toBeGreaterThanOrEqual(Math.round(ONE * Math.cos((LOOK.most * Math.PI) / 180)) - 8);
  });
});

describe('the view cone', async () => {
  const { inView, sees } = await import('../src/sim/sight.ts');
  const { refreshVision } = await import('../src/sim/awareness.ts');
  const { HOSTILE } = await import('../src/sim/unit.ts');
  const { UNIT_TYPES } = await import('#theme/content/combat.ts');

  it('a unit notices what is within half the cone of where it looks, and all round only close up', async () => {
    const w = createWorld({ seed: 3, size: 64, civilians: 0, hostiles: 1, police: false, incidents: false, traffic: 0, mission: false });
    const a = w.units.find((u) => u.kind === AGENT)!;
    const half = UNIT_TYPES[0].cone / 2;
    Object.assign(a, { lookX: 0, lookY: -ONE, ride: 0 });
    const at = (deg: number, d: number): [number, number] => [a.x + Math.round(Math.sin((deg * Math.PI) / 180) * d), a.y - Math.round(Math.cos((deg * Math.PI) / 180) * d)];
    // 10 m off: in view up to half the cone either side, not past it
    expect(inView(a, ...at(half - 2, 10000))).toBe(true);
    expect(inView(a, ...at(-(half - 2), 10000))).toBe(true);
    expect(inView(a, ...at(half + 2, 10000))).toBe(false);
    expect(inView(a, ...at(180, 10000))).toBe(false);
    // close up, all round
    expect(inView(a, ...at(180, UNIT_TYPES[0].near - 100))).toBe(true);
    // riding, all round
    a.ride = 1;
    expect(inView(a, ...at(180, 10000))).toBe(true);
    a.ride = 0;
    // a gang member straight behind on open ground: not seen until it looks round
    const { addUnit } = await import('../src/sim/spawning.ts');
    const h = addUnit(w, HOSTILE, ...at(180, 8000));
    h.layer = a.layer;
    const seenBehind = sees(w, a, h);
    Object.assign(a, { lookX: 0, lookY: ONE });
    expect(seenBehind).toBe(false);
    // the same spot looking that way is in view (whether a wall is in the way is the line of sight's)
    expect(inView(a, h.x, h.y)).toBe(true);
  });

  it("the squad's fog of war is each agent's cone, with a disc all round close up", () => {
    const w = createWorld({ seed: 3, size: 64, agents: 1, civilians: 0, hostiles: 0, police: false, incidents: false, traffic: 0, mission: false });
    w.map.blocked.fill(0);
    if (w.map.ground) w.map.ground.fill(0);
    w.map.quarter = undefined;
    const a = w.units.find((u) => u.kind === AGENT)!;
    Object.assign(a, { x: 32500, y: 32500, layer: 0, ride: 0, lookX: 0, lookY: -ONE });
    refreshVision(w);
    const vis = (tx: number, ty: number) => w.vision.vis[ty * w.map.w + tx];
    expect(vis(32, 22)).toBe(1); // 10 m ahead
    expect(vis(32, 42)).toBe(0); // 10 m behind
    expect(vis(32, 34)).toBe(1); // 2 m behind: close up
  });
});
