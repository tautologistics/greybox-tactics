// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What things sound like. Every sound is made on the fly (no sound files); these are the
// numbers the engine's recipes play. Read by src/client/sound.ts.

/** A gunshot by weapon: a crack of filtered noise (lowpass or bandpass at `freq` Hz, dying
 *  away over `decay` seconds) over a low thump at `thump` Hz (0 = none), at loudness `gain`. */
export const SHOT_VOICES = {
  pistol: { filter: 'lowpass', freq: 3200, decay: 0.12, thump: 150, gain: 0.55 },
  smg: { filter: 'bandpass', freq: 2300, decay: 0.06, thump: 190, gain: 0.38 },
  rifle: { filter: 'lowpass', freq: 2000, decay: 0.45, thump: 85, gain: 0.85 },
  shotgun: { filter: 'lowpass', freq: 1400, decay: 0.3, thump: 70, gain: 0.85 },
  mpistol: { filter: 'bandpass', freq: 2900, decay: 0.05, thump: 210, gain: 0.32 },
};

/** How far each kind of sound carries, in metres. */
export const SOUND_REACH = { shot: 70, boom: 130, crash: 45, alarm: 55, fire: 50, siren: 90 };

/** Sirens: police and fire engines wail between `low` and `high` Hz once every `cycle`
 *  seconds; an ambulance swaps between two notes every `swap` seconds. */
export const SIRENS = {
  police: { low: 650, high: 1300, cycle: 4 },
  fire: { low: 480, high: 1040, cycle: 6 },
  ambulance: { low: 770, high: 960, swap: 0.6 },
};

/** A car alarm's two notes (Hz), each held this long (s), this many times. */
export const ALARM = { notes: [1300, 900], hold: 0.15, times: 16 };

/** A crash's metal clang (Hz), and the player's cues: a fight starting, an agent down. */
export const CLANG = [163, 241, 389];
export const CUES = { contact: [660, 880], down: [440, 330, 220] };
