// SPDX-License-Identifier: Apache-2.0
// The guns the animation lab's shooter can cycle through: the game's five
// weapons (names, magazine and damage from content/combat.ts), each with a
// rough stand-in shape for the lab, its moving action (slide, bolt or pump)
// and where it throws the spent case, how it is held, and its own starting
// burst, recoil and spread. The rate of fire starts at the game's own (the
// weapon table's shots a minute, which the game fires at, slowed by the fight
// pace); the rest are the lab's own look, not game rules: the game rolls a hit
// chance rather than drawing a cone.

import { FIGHT_PACE, WEAPONS } from '#theme/content/combat.ts';
import { TICK_HZ } from '../../sim/unit.ts';

/** One box or cylinder of a gun's stand-in shape, in the gun's own space:
 *  +z along the barrel, +y up, the origin at the right hand on the grip. */
export interface GunPart {
  /** A box (width, height, length) or a cylinder along z (radius, length). */
  box?: [number, number, number];
  tube?: [number, number];
  at: [number, number, number];
}

/** A gun's stand-in shape and the places on it the hands and shots use. */
export interface GunModel {
  parts: GunPart[];
  /** Has a stock that sits in the right shoulder (long guns). */
  stock: boolean;
  /** The barrel's tip, where shots leave. */
  muzzle: [number, number, number];
  /** The magazine (width, height, length) and where it sits when in. */
  mag: { size: [number, number, number]; at: [number, number, number] };
  /** How far ahead of the grip the support hand holds a long gun, metres. */
  foregrip: number;
  /** The part that moves back and forward with each shot: a slide or bolt
   *  carrier the shot drives (`by: 'shot'`), or a bolt handle or pump the
   *  shooter works between shots (`by: 'hand'`). `travel` is how far back it
   *  goes, metres. A pump carries the support hand with it. */
  action: { part: GunPart; travel: number; by: 'shot' | 'hand'; pump?: boolean };
  /** Where the spent case leaves (the ejection port), and whether it is a
   *  shotgun shell (bigger, red) rather than a brass case. */
  eject: [number, number, number];
  shell?: boolean;
}

/** Per-gun lab settings: the sliders under Shoot and reload. */
export interface GunTune {
  /** Each shot's push back along the barrel, m/s: into the chest (and the
   *  seated stock) for a long gun, into the hands for a pistol. */
  kickBack: number;
  /** Each shot's tip of the muzzle up at its peak, degrees. */
  muzzleRise: number;
  /** The farthest a shot (or pellet) strays from where the barrel points, degrees. */
  spread: number;
  /** Shots a minute while the trigger is held (or as fast as the shooter
   *  works the action and pulls again): the gap between shots is 60 / rate. */
  rate: number;
  /** Shots fired each cycle before the reload (no more than the magazine). */
  burst: number;
  /** Degrees each shot after the first adds to the aim while the burst goes
   *  on (on top of each shot's own rise, which settles before the next at a
   *  slow rate but not a fast one); it comes back down after the burst. */
  climb: number;
}

export interface LabGun {
  id: string;
  label: string;
  model: GunModel;
  /** Rounds in a magazine (the game's): the most a burst can be. */
  mag: number;
  /** Seconds between shots in the game: its rate slowed by the fight pace,
   *  at most one shot a tick. */
  gameInterval: number;
  /** Pellets per shot: 1, or several for the shotgun. */
  pellets: number;
  /** The game's muzzle flash size for this gun's damage, metres. */
  flash: number;
  /** The game's bullet speed for this gun, m/s (its tracers fly at this, slowed). */
  velocity: number;
  defaults: GunTune;
}

/** Starting spread from the game's accuracy (0-100): (100 - accuracy) / 8
 *  degrees, a lab starting point only. */
const spreadFrom = (accuracy: number): number => Math.round(((100 - accuracy) / 8) * 10) / 10;

/** Shapes, holds and starting recoil per game weapon id. Recoil and spread
 *  are Chris's own tuning from the lab (2026-12-15); the pistol, rifle and
 *  rates of fire come from the game's weapon table. */
const LOOKS: Record<string, { model: GunModel; burst: number; pellets: number; recoil: [number, number]; spread?: number; climb?: number }> = {
  pistol: {
    model: {
      parts: [
        { box: [0.028, 0.1, 0.035], at: [0, 0, 0] },
        { box: [0.02, 0.02, 0.16], at: [0, 0.03, 0.06] },
      ],
      stock: false,
      muzzle: [0, 0.05, 0.155],
      mag: { size: [0.022, 0.1, 0.03], at: [0, -0.01, 0] },
      foregrip: 0,
      action: { part: { box: [0.03, 0.035, 0.19], at: [0, 0.05, 0.06] }, travel: 0.03, by: 'shot' },
      eject: [-0.02, 0.06, 0.06],
    },
    burst: 3,
    pellets: 1,
    recoil: [2.15, 21.5],
  },
  smg: {
    model: {
      parts: [
        { box: [0.05, 0.07, 0.3], at: [0, 0.055, 0.08] },
        { box: [0.03, 0.09, 0.04], at: [0, 0.01, 0] },
        { box: [0.03, 0.03, 0.26], at: [0, 0.04, -0.23] },
        { tube: [0.013, 0.08], at: [0, 0.06, 0.27] },
      ],
      stock: true,
      muzzle: [0, 0.06, 0.31],
      mag: { size: [0.03, 0.2, 0.035], at: [0, -0.06, 0.1] },
      foregrip: 0.15,
      // the bolt's charging handle on the right side
      action: { part: { box: [0.025, 0.012, 0.015], at: [-0.035, 0.07, 0.12] }, travel: 0.05, by: 'shot' },
      eject: [-0.03, 0.065, 0.14],
    },
    burst: 10,
    pellets: 1,
    recoil: [1.6, 4],
    climb: 0.3,
  },
  rifle: {
    model: {
      parts: [
        { box: [0.05, 0.08, 0.45], at: [0, 0.06, 0.12] },
        { box: [0.03, 0.09, 0.04], at: [0, 0.01, 0] },
        { box: [0.04, 0.09, 0.26], at: [0, 0.04, -0.23] },
        { tube: [0.012, 0.22], at: [0, 0.07, 0.45] },
      ],
      stock: true,
      muzzle: [0, 0.07, 0.56],
      mag: { size: [0.035, 0.16, 0.05], at: [0, -0.04, 0.12] },
      foregrip: 0.2,
      // a bolt action: the handle sticks out to the right and is worked between shots
      action: { part: { box: [0.05, 0.014, 0.014], at: [-0.045, 0.085, 0.03] }, travel: 0.09, by: 'hand' },
      eject: [-0.03, 0.08, 0.1],
    },
    burst: 3,
    pellets: 1,
    recoil: [5.2, 3.5],
    spread: 0.5,
  },
  shotgun: {
    model: {
      parts: [
        { box: [0.05, 0.08, 0.3], at: [0, 0.06, 0.05] },
        { box: [0.03, 0.09, 0.04], at: [0, 0.01, 0] },
        { box: [0.04, 0.09, 0.26], at: [0, 0.04, -0.23] },
        { tube: [0.016, 0.45], at: [0, 0.075, 0.42] },
      ],
      stock: true,
      muzzle: [0, 0.075, 0.645],
      // a couple of shells in the hand: the shotgun is loaded through its side
      mag: { size: [0.03, 0.025, 0.07], at: [0.03, 0.04, 0.1] },
      foregrip: 0.22,
      // the pump under the barrel, worked by the support hand between shots
      action: { part: { box: [0.045, 0.045, 0.16], at: [0, 0.035, 0.23] }, travel: 0.09, by: 'hand', pump: true },
      eject: [-0.03, 0.07, 0.08],
      shell: true,
    },
    burst: 3,
    pellets: 8,
    recoil: [6.75, 22.5],
    spread: 2,
  },
  mpistol: {
    model: {
      parts: [
        { box: [0.028, 0.1, 0.035], at: [0, 0, 0] },
        { box: [0.024, 0.02, 0.22], at: [0, 0.03, 0.08] },
      ],
      stock: false,
      muzzle: [0, 0.05, 0.205],
      mag: { size: [0.025, 0.22, 0.03], at: [0, -0.07, 0] },
      foregrip: 0,
      action: { part: { box: [0.035, 0.045, 0.25], at: [0, 0.05, 0.08] }, travel: 0.03, by: 'shot' },
      eject: [-0.022, 0.06, 0.07],
    },
    burst: 15,
    pellets: 1,
    recoil: [2, 18.5],
    spread: 2.9,
    climb: 0.8,
  },
};

/** The guns in the game's order. */
export const LAB_GUNS: LabGun[] = WEAPONS.filter((w) => LOOKS[w.id]).map((w) => {
  const look = LOOKS[w.id];
  return {
    id: w.id,
    label: w.label,
    model: look.model,
    mag: w.mag,
    gameInterval: Math.max(1 / TICK_HZ, 60 / ((w.rate * FIGHT_PACE.rate) / 100)),
    pellets: look.pellets,
    // the game's flash: 0.35 m plus min(0.45, damage / 90)
    flash: 0.35 + Math.min(0.45, w.damage / 90),
    velocity: w.velocity,
    defaults: {
      kickBack: look.recoil[0],
      muzzleRise: look.recoil[1],
      spread: look.spread ?? spreadFrom(w.accuracy),
      // the game's own rate (the automatics' real cyclic rates)
      rate: w.rate,
      burst: Math.min(look.burst, w.mag),
      climb: look.climb ?? 0,
    },
  };
});

/** The gun with this id, or the long rifle. */
export function labGun(id: string): LabGun {
  return LAB_GUNS.find((g) => g.id === id) ?? LAB_GUNS.find((g) => g.id === 'rifle') ?? LAB_GUNS[0];
}

/** Seconds between shots at this setting. */
export function shotGap(settings: GunTune): number {
  return 60 / Math.max(1, settings.rate);
}

/** Shots in a burst at this setting: at least 1, at most a magazine. */
export function burstOf(gun: LabGun, settings: GunTune): number {
  return Math.max(1, Math.min(gun.mag, Math.round(settings.burst)));
}

/** Each gun's starting settings, by id. */
export function gunDefaults(): Record<string, GunTune> {
  const out: Record<string, GunTune> = {};
  for (const gun of LAB_GUNS) out[gun.id] = { ...gun.defaults };
  return out;
}
