// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What kind of game this theme plays on the engine (Chris, 2026-12-22: two themes on one
// engine, "one for this turn-based system and one for the syndicate system that can be
// loaded and swapped"): its name in the game picker, and whether the squad and the gangs
// take turns (the engine's turn play, src/sim/turns.ts) or everything runs in real time.
// A turn city leaves out civilians, traffic, police, incidents, lookouts, hideouts and the
// mission (they have no turn rules yet).
export const GAME = { label: 'Turn-based squad tactics', turns: true };
