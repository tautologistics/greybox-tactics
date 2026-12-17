// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The light over the city for each Lighting setting (day, dusk, night): the sky light's colour
// from above and below, the sun or moon's colour, the background, and the Sun settings each
// starts from (height and turn in degrees, brightness of the sun or moon and of the sky).
// Read by src/client/view/lighting.ts.

export const LIGHTING = {
  day: { sky: 0xffffff, below: 0x404048, sun: 0xffffff, background: 0x1c1d20, start: { height: 55, turn: 30, brightness: 2.2, sky: 1.1 } },
  // a touch brighter than first tried (Chris: "a very dark sunset ... just a tad bit brighter")
  dusk: { sky: 0x8a96b8, below: 0x1c1a22, sun: 0xffb27a, background: 0x131219, start: { height: 20, turn: 27, brightness: 2.1, sky: 0.8 } },
  night: { sky: 0x34405e, below: 0x08080c, sun: 0x9fb4ff, background: 0x07080b, start: { height: 50, turn: 127, brightness: 0.35, sky: 0.22 } },
};
