// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// How people take the corners of their routes: they start turning a little
// before the corner and curve onto the next stretch, further ahead the
// faster they go, instead of pivoting on the spot (Chris, 2026-12-15).

export const TURNS = {
  /** Ticks of travel ahead of a corner at which the turn starts: at 4.4 m/s
   *  (220 mm a tick) 4 ticks is 0.88 m; at a 1.4 m/s walk, 0.28 m. */
  lookAhead: 4,
  /** Never start a turn further than this before the corner, mm. */
  max: 900,
};
