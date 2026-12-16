// SPDX-License-Identifier: Apache-2.0
// The reach ring while a grenade is armed (Chris, 2026-12-16: "Yes, add the
// ring"): one round each selected agent who can throw the armed kind, as far
// out as that kind goes.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { FLASH, GRENADE, SMOKE, STICKY } from '#theme/content/combat.ts';
import { AGENT, createWorld } from '../src/sim/index.ts';
import { reachRings, ThrowReach } from '../src/client/view/throwReach.ts';
import type { ViewState } from '../src/client/view/kit.ts';

describe('throw reach ring', () => {
  it('rings each selected agent carrying the armed kind, at that kind\'s range', () => {
    const w = createWorld({ seed: 2, agents: 4, civilians: 0, incidents: false, size: 64 });
    const agents = w.units.filter((u) => u.kind === AGENT);
    const selected = new Set([agents[0].id, agents[1].id, agents[2].id]);
    agents[1].frags = 0;
    agents[2].hp = 0;
    expect(reachRings(w, selected, 1).map((r) => r.r)).toEqual([GRENADE.range]);
    expect(reachRings(w, selected, 2)[0].r).toBe(SMOKE.range);
    expect(reachRings(w, selected, 3)[0].r).toBe(FLASH.range);
    expect(reachRings(w, selected, 4)[0].r).toBe(STICKY.range);
    expect(reachRings(w, selected, 2).length).toBe(2);
    // nothing armed, or a planted charge: no ring
    expect(reachRings(w, selected, 0)).toEqual([]);
    expect(reachRings(w, selected, 5)).toEqual([]);
  });

  it('draws them round where the agents stand, and hides them when disarmed', () => {
    const w = createWorld({ seed: 2, agents: 2, civilians: 0, incidents: false, size: 64 });
    const scene = new THREE.Scene();
    const reach = new ThrowReach({ world: w, scene } as unknown as ViewState);
    const agents = w.units.filter((u) => u.kind === AGENT);
    const selected = new Set(agents.map((a) => a.id));
    reach.sync(new Float64Array(0), 1, selected, 1);
    const rings = scene.children as THREE.Mesh[];
    expect(rings.filter((r) => r.visible).length).toBe(2);
    expect(rings[0].position.x).toBeCloseTo(agents[0].x / 1000);
    rings[0].geometry.computeBoundingSphere();
    expect(rings[0].geometry.boundingSphere!.radius).toBeCloseTo(GRENADE.range / 1000, 1);
    reach.sync(new Float64Array(0), 1, selected, 0);
    expect(rings.filter((r) => r.visible).length).toBe(0);
  });
});
