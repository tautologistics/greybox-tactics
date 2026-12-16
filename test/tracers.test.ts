// SPDX-License-Identifier: Apache-2.0
// Tracer drawing: where a tracer's round and tail are as it flies and after it lands, how its
// tail dims, and that every gun has its own bullet speed.

import { describe, expect, it } from 'vitest';
import { WEAPONS } from '#theme/content/combat.ts';
import { TRACER_DEFAULTS, TracerFx, tailBrightness, tracerSpan } from '../src/client/view/tracerFx.ts';
import { freshTune } from '../src/client/animLab/stations.ts';
import { LAB_GUNS } from '../src/client/animLab/labWeapons.ts';

describe('tracers', () => {
  it('the round flies to the landing point and the tail then fades into it', () => {
    // a 20 m shot, 4 m tail
    expect(tracerSpan(1, 20, 4)).toEqual({ head: 1, end: 0, flying: true, drawn: true });
    expect(tracerSpan(10, 20, 4)).toEqual({ head: 10, end: 6, flying: true, drawn: true });
    // landed: the round is gone, the tail shrinks into the landing point
    expect(tracerSpan(22, 20, 4)).toEqual({ head: 20, end: 18, flying: false, drawn: true });
    expect(tracerSpan(24, 20, 4).drawn).toBe(false);
  });

  it('the tail is brightest at the round and falls off faster with a larger drop-off', () => {
    expect(tailBrightness(0, 4, 2)).toBe(1);
    expect(tailBrightness(4, 4, 2)).toBe(0);
    expect(tailBrightness(2, 4, 1)).toBeCloseTo(0.5);
    expect(tailBrightness(2, 4, 2)).toBeCloseTo(0.25);
    expect(tailBrightness(9, 4, 2)).toBe(0);
  });

  it('every gun has its own bullet speed, and the lab guns carry it', () => {
    const speeds = new Set(WEAPONS.map((w) => w.velocity));
    expect(speeds.size).toBeGreaterThan(2);
    for (const w of WEAPONS) expect(w.velocity).toBeGreaterThan(100);
    expect(WEAPONS.find((w) => w.id === 'rifle')!.velocity).toBeGreaterThan(WEAPONS.find((w) => w.id === 'pistol')!.velocity);
    for (const g of LAB_GUNS) expect(g.velocity).toBe(WEAPONS.find((w) => w.id === g.id)!.velocity);
  });

  it('the lab settings carry the tracer look, and a tracer flies at its own speed', () => {
    expect(freshTune().tracer).toEqual(TRACER_DEFAULTS);
    const fx = new TracerFx(4, 1);
    fx.launch(0, 0, 0, 0, 0, -20, 100);
    // 0.1 s at 100 m/s: 10 m out, still flying, its round shown
    fx.update(0.1, TRACER_DEFAULTS);
    const round = fx.group.children.find((c) => c.visible && c.type === 'Sprite')!;
    expect(round.position.z).toBeCloseTo(-10);
    // 0.2 s more: landed and its tail gone (30 m flown, 4 m tail past 20 m)
    fx.update(0.2, TRACER_DEFAULTS);
    expect(fx.group.children.some((c) => c.visible && c.type === 'Sprite')).toBe(false);
  });
});
