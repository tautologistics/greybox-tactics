// SPDX-License-Identifier: Apache-2.0
// Aiming a throw (Chris, 2026-12-16): a dashed line from the agent who will
// throw to a ring under the pointer that "stops when you can't go any further".
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GRENADE, STICKY } from '#theme/content/combat.ts';
import { AGENT, createWorld, type GameMap, issue, type World } from '../src/sim/index.ts';
import { ThrowAim, throwAim } from '../src/client/view/throwAim.ts';
import type { ViewState } from '../src/client/view/kit.ts';

/** Two agents on open ground 80 m across. */
function squad(): World {
  const w = createWorld({ seed: 2, agents: 2, civilians: 0, incidents: false, size: 80, hostiles: 0, mission: false, lookouts: false, hideouts: 0, traffic: 0 });
  const map: GameMap = { w: 80, h: 80, seed: 0, blocked: new Uint8Array(6400), height: new Uint8Array(6400), spawnX: 1, spawnY: 1 };
  w.map = map;
  w.vehicles = [];
  for (const u of w.units) Object.assign(u, { layer: 0, ride: 0, moving: false, path: [] });
  return w;
}

describe('throw aim', () => {
  it('picks the nearest selected agent able to throw, and holds the spot at its range', () => {
    const w = squad();
    const [a, b] = w.units.filter((u) => u.kind === AGENT);
    Object.assign(a, { x: 10000, y: 10000 });
    Object.assign(b, { x: 40000, y: 10000 });
    const both = new Set([a.id, b.id]);
    // within reach of b: aimed there, b throws
    expect(throwAim(w, both, 1, 50000, 10000)).toEqual({ index: w.units.indexOf(b), x: 50000, y: 10000, held: false });
    // 30 m past b: held at b's frag range along the line
    expect(throwAim(w, both, 1, 70000, 10000)).toMatchObject({ index: w.units.indexOf(b), x: 40000 + GRENADE.range, y: 10000, held: true });
    // a sticky bomb goes less far
    expect(throwAim(w, both, 4, 70000, 10000)).toMatchObject({ x: 40000 + STICKY.range, held: true });
    // b out of frags: a throws, if it is the one left
    b.frags = 0;
    expect(throwAim(w, both, 1, 50000, 10000)).toMatchObject({ index: w.units.indexOf(a), x: 10000 + GRENADE.range, held: true });
    // nothing armed, a planted charge, nobody selected: no aim
    expect(throwAim(w, both, 0, 50000, 10000)).toBeNull();
    expect(throwAim(w, both, 5, 50000, 10000)).toBeNull();
    expect(throwAim(w, new Set(), 1, 50000, 10000)).toBeNull();
  });

  it('agrees with where the throw order really sends it', () => {
    const w = squad();
    const [a] = w.units.filter((u) => u.kind === AGENT);
    Object.assign(a, { x: 10000, y: 10000 });
    const aim = throwAim(w, new Set([a.id]), 1, 60000, 30000)!;
    const scatter = GRENADE.scatter;
    GRENADE.scatter = 0;
    try {
      issue(w, { t: 'throw', ids: [a.id], kind: 0, x: 60000, y: 30000 });
    } finally {
      GRENADE.scatter = scatter;
    }
    // the sim works it in whole millimetres
    expect(Math.abs(w.throws[0].downX - aim.x)).toBeLessThan(3);
    expect(Math.abs(w.throws[0].downY - aim.y)).toBeLessThan(3);
  });

  it('draws the dashed line and the ring, and hides them with no pointer or nothing armed', () => {
    const w = squad();
    const scene = new THREE.Scene();
    const view = new ThrowAim({ world: w, scene } as unknown as ViewState);
    const [a] = w.units.filter((u) => u.kind === AGENT);
    Object.assign(a, { x: 10000, y: 10000, layer: 0 });
    const selected = new Set([a.id]);
    const [ring, line] = scene.children as [THREE.Mesh, THREE.Line];
    view.sync(new Float64Array(0), 1, selected, 1, new THREE.Vector3(60, 0, 10));
    expect(ring.visible && line.visible).toBe(true);
    expect(ring.position.x).toBeCloseTo(10 + GRENADE.range / 1000);
    expect(line.material).toBeInstanceOf(THREE.LineDashedMaterial);
    const pos = line.geometry.getAttribute('position');
    expect(pos.getX(0)).toBeCloseTo(10);
    expect(pos.getX(1)).toBeCloseTo(ring.position.x);
    view.sync(new Float64Array(0), 1, selected, 1, null);
    expect(ring.visible || line.visible).toBe(false);
    view.sync(new Float64Array(0), 1, selected, 0, new THREE.Vector3(20, 0, 10));
    expect(ring.visible || line.visible).toBe(false);
  });
});
