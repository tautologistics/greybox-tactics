// The guns the animation lab's shooter can cycle through: the game's five
// weapons (names, fire rate, magazine and damage from content/combat.ts),
// each with a rough stand-in shape for the lab, how it is held, how many
// shots it fires per cycle, and its own starting recoil and spread. The
// shapes, holds and recoil are the lab's own look, not game rules; spread
// starts from the game's accuracy but the game itself rolls a hit chance
// rather than drawing a cone.

import { WEAPONS } from '../../content/combat.ts';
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
}

export interface LabGun {
  id: string;
  label: string;
  model: GunModel;
  /** Shots fired each cycle before the reload (no more than the magazine). */
  burst: number;
  /** Seconds between shots: the game's cooldown. */
  interval: number;
  /** Pellets per shot: 1, or several for the shotgun. */
  pellets: number;
  /** The game's muzzle flash size for this gun's damage, metres. */
  flash: number;
  defaults: GunTune;
}

/** Starting spread from the game's accuracy (0-100): (100 - accuracy) / 8
 *  degrees, a lab starting point only. */
const spreadFrom = (accuracy: number): number => Math.round(((100 - accuracy) / 8) * 10) / 10;

/** Shapes, holds and starting recoil per game weapon id. */
const LOOKS: Record<string, { model: GunModel; burst: number; pellets: number; recoil: [number, number]; spread?: number }> = {
  pistol: {
    model: {
      parts: [
        { box: [0.03, 0.035, 0.19], at: [0, 0.05, 0.06] },
        { box: [0.028, 0.1, 0.035], at: [0, 0, 0] },
      ],
      stock: false,
      muzzle: [0, 0.05, 0.155],
      mag: { size: [0.022, 0.1, 0.03], at: [0, -0.01, 0] },
      foregrip: 0,
    },
    burst: 3,
    pellets: 1,
    recoil: [2, 16],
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
    },
    burst: 6,
    pellets: 1,
    recoil: [1.6, 4],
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
    },
    burst: 3,
    pellets: 1,
    recoil: [4, 11.5],
    // kept from the lab's single-gun days; the accuracy rule would give 1
    spread: 1.5,
  },
  shotgun: {
    model: {
      parts: [
        { box: [0.05, 0.08, 0.3], at: [0, 0.06, 0.05] },
        { box: [0.03, 0.09, 0.04], at: [0, 0.01, 0] },
        { box: [0.04, 0.09, 0.26], at: [0, 0.04, -0.23] },
        { tube: [0.016, 0.45], at: [0, 0.075, 0.42] },
        { box: [0.045, 0.045, 0.16], at: [0, 0.035, 0.23] },
      ],
      stock: true,
      muzzle: [0, 0.075, 0.645],
      // a couple of shells in the hand: the shotgun is loaded through its side
      mag: { size: [0.03, 0.025, 0.07], at: [0.03, 0.04, 0.1] },
      foregrip: 0.22,
    },
    burst: 3,
    pellets: 8,
    recoil: [4.5, 14],
    spread: 2,
  },
  mpistol: {
    model: {
      parts: [
        { box: [0.035, 0.045, 0.25], at: [0, 0.05, 0.08] },
        { box: [0.028, 0.1, 0.035], at: [0, 0, 0] },
      ],
      stock: false,
      muzzle: [0, 0.05, 0.205],
      mag: { size: [0.025, 0.22, 0.03], at: [0, -0.07, 0] },
      foregrip: 0,
    },
    burst: 6,
    pellets: 1,
    recoil: [1.4, 10],
  },
};

/** The guns in the game's order. */
export const LAB_GUNS: LabGun[] = WEAPONS.filter((w) => LOOKS[w.id]).map((w) => {
  const look = LOOKS[w.id];
  return {
    id: w.id,
    label: w.label,
    model: look.model,
    burst: Math.min(look.burst, w.mag),
    interval: w.cooldown / TICK_HZ,
    pellets: look.pellets,
    // the game's flash: 0.35 m plus min(0.45, damage / 90)
    flash: 0.35 + Math.min(0.45, w.damage / 90),
    defaults: { kickBack: look.recoil[0], muzzleRise: look.recoil[1], spread: look.spread ?? spreadFrom(w.accuracy) },
  };
});

/** The gun with this id, or the long rifle. */
export function labGun(id: string): LabGun {
  return LAB_GUNS.find((g) => g.id === id) ?? LAB_GUNS.find((g) => g.id === 'rifle') ?? LAB_GUNS[0];
}

/** Each gun's starting settings, by id. */
export function gunDefaults(): Record<string, GunTune> {
  const out: Record<string, GunTune> = {};
  for (const gun of LAB_GUNS) out[gun.id] = { ...gun.defaults };
  return out;
}
