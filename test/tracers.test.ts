// SPDX-License-Identifier: Apache-2.0
// Tracer drawing: where a tracer's round and tail are as it flies and after it lands, how its
// tail dims, and that every gun has its own bullet speed.

import { describe, expect, it } from 'vitest';
import { WEAPONS } from '#theme/content/combat.ts';
import * as THREE from 'three';
import { afterglowLeft, TRACER_DEFAULTS, TracerFx, tailBrightness, tracerSpan } from '../src/client/view/tracerFx.ts';
import { freshTune, ShootStation } from '../src/client/animLab/stations.ts';
import { LAB_GUNS } from '../src/client/animLab/labWeapons.ts';

describe('tracers', () => {
  it('the round flies to the landing point, and its tail fades out there over the afterglow', () => {
    // a 20 m shot, 4 m tail
    expect(tracerSpan(1, 20, 4)).toEqual({ head: 1, end: 0, flying: true });
    expect(tracerSpan(10, 20, 4)).toEqual({ head: 10, end: 6, flying: true });
    expect(tracerSpan(20, 20, 4)).toEqual({ head: 20, end: 16, flying: false });
    expect(afterglowLeft(0, 0.12)).toBe(1);
    expect(afterglowLeft(0.06, 0.12)).toBeCloseTo(0.5);
    expect(afterglowLeft(0.2, 0.12)).toBe(0);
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
    // its first frame shows it at the muzzle
    fx.update(0.1, TRACER_DEFAULTS);
    expect(fx.group.children.find((c) => c.visible && c.type === 'Sprite')!.position.z).toBeCloseTo(0);
    // 0.1 s on at 100 m/s: 10 m out, still flying
    fx.update(0.1, TRACER_DEFAULTS);
    const round = fx.group.children.find((c) => c.visible && c.type === 'Sprite')!;
    expect(round.position.z).toBeCloseTo(-10);
    // 0.2 s more: landed; the round shows where it hit for that frame, then goes out and the
    // tail fades over the afterglow (0.12 s)
    fx.update(0.2, TRACER_DEFAULTS);
    expect(fx.group.children.find((c) => c.visible && c.type === 'Sprite')!.position.z).toBeCloseTo(-20);
    fx.update(0.05, TRACER_DEFAULTS);
    expect(fx.group.children.some((c) => c.visible && c.type === 'Sprite')).toBe(false);
    const tails = fx.group.children.find((c) => c.type === 'LineSegments') as THREE.LineSegments;
    expect(tails.geometry.drawRange.count).toBeGreaterThan(0);
    fx.update(0.1, TRACER_DEFAULTS);
    expect(tails.geometry.drawRange.count).toBe(0);
  });

  it('the lab shooter\'s rifle tracers stay on screen for several frames over its range', () => {
    const tune = freshTune();
    tune.shoot.gun = 'rifle';
    const station = new ShootStation(new THREE.Vector3());
    const rounds = (station.shotFx as unknown as { rounds: TracerFx }).rounds;
    const tails = rounds.group.children.find((c) => c.type === 'LineSegments') as THREE.LineSegments;
    let roundFrames = 0;
    let tailFrames = 0;
    for (let i = 0; i < 60 * 6; i++) {
      station.update(1 / 60, tune);
      if (rounds.group.children.some((c) => c.type === 'Sprite' && c.visible)) roundFrames++;
      if (tails.geometry.drawRange.count > 0) tailFrames++;
    }
    // a burst of 3: before, over the old 5 m post, the round showed about one frame a shot
    expect(roundFrames).toBeGreaterThanOrEqual(3 * 3);
    expect(tailFrames).toBeGreaterThanOrEqual(3 * 8);
  });
});
