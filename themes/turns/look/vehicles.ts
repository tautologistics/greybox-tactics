// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What cars and trains look like. Each car colour pair is [body, roof]. Read by
// src/client/view/cars.ts and transit.ts.

export const CAR_COLOURS = {
  /** Ordinary car colours: muted, so agents and enemies stand out. */
  paint: [0x7a3a36, 0x34506e, 0x9c9585, 0x2e2f35, 0x47684a, 0xa88a3a],
  /** Roofs are dark unless the role gives them a light bar or markings. */
  roof: 0x1c1d22,
  squad: 0x5aa6c8,
  wreck: [0x1a1817, 0x0d0d0d],
  /** A burning car flickers between these two. */
  burning: [0xff6a00, 0xffb020],
  burningDim: [0xc23a00, 0x401808],
  police: [0x2a4f9e, 0xe8eef8],
  gang: [0x5a2a6e, 0x1c1d22],
  fire: [0xb0281c, 0xe8eef8],
  ambulance: [0xe8ecec, 0xc03030],
};

/** Train carriages (painted or plain, tinted by who is aboard) and the raised decks of the
 *  railway and expressway, drawn part see-through. */
export const TRAIN_COLOURS = { painted: 0xd0c49a, plain: 0xb8b3a4, squadAboard: 0x5aa6c8, policeAboard: 0x4a6fc0, gangAboard: 0xb04848, deck: 0x8a8f98 };
