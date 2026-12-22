// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The starter theme's guns in the hand, by game weapon id: each one's shape (boxes and tubes
// in metres, gun space: +z out of the muzzle, +y up), where its muzzle, magazine, foregrip,
// moving action and ejection port are, and how it kicks: push back and muzzle rise, spread,
// burst length, pellets and climb. Recoil and spread are Chris's own tuning from the
// animation lab (2026-12-15); the engine's lab and figures read them (src/client/animLab/labWeapons.ts).

export const GUN_LOOKS = {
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
