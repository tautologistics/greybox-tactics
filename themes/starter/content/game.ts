// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What kind of game this theme plays on the engine (Chris, 2026-12-22: two themes on one
// engine, "one for this turn-based system and one for the syndicate system that can be
// loaded and swapped"): its name in the game picker, and the game mode it plays (src/modes:
// 'realtime', everyone acting every tick, or 'turns', the squad and the gangs taking turns;
// each mode's rules are in src/modes/<mode>/rules).
export const GAME = { label: 'Real-time squad tactics', mode: 'realtime' };
