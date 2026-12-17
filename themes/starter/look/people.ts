// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What colour each kind of person is drawn, by state. Read by src/client/view/units.ts.

export const PEOPLE_COLOURS = {
  /** The squad: grey, white and glowing blue when selected. */
  agent: { plain: 0xd8d8d8, selected: 0xffffff, selectedGlow: 0x0a3d5c, dead: 0x5a5a5a },
  /** Gang members red, brighter when alerted; rooftop lookouts orange so a sniper on a roof
   *  stands out. */
  gang: { plain: 0xc85050, alert: 0xff3b3b, lookout: 0xd2763a, lookoutAlert: 0xff8a2a, dead: 0x4a2626 },
  police: { plain: 0x3d6fd8, alert: 0x6fb0ff, dead: 0x1d2a4a },
  /** Fire crews red, paramedics white; a body a paramedic has tended shows a pale sheet. */
  civilian: { plain: 0x8a8a8a, fire: 0xc8401e, medic: 0xeef4f4, dead: 0x4a4646, tended: 0xd8d6c8 },
};
