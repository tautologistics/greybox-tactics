// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// How people move along their routes: they ease up to speed and down to a
// stop (SPEED_RAMP), and start turning a little before a corner and curve onto
// the next stretch, further ahead the faster they go, instead of pivoting on
// the spot (Chris, 2026-12-15).

/**
 * People speed up and slow down rather than jumping between standing, walking
 * and running (Chris, 2026-12-15: "I don't want to have any actions that are
 * just instantaneous changes in a vector"). Both are ticks to go between a
 * standstill and the full running speed (4.4 m/s), so a walk is reached sooner;
 * 0 is instant. A person also slows in time to stop at the end of the route or
 * at a hold point.
 */
export const SPEED_RAMP = {
  /** Ticks from standing to a full run (20: 1 s; a walk in about 0.3 s). Faster
   *  than about 0.7 s and the drawn legs can't keep up with the body. */
  speedUp: 20,
  /** Ticks from a full run to standing (8: 0.4 s, over about 0.9 m). */
  slowDown: 8,
};

export const TURNS = {
  /** Ticks of travel ahead of a corner at which the turn starts: at 4.4 m/s
   *  (220 mm a tick) 4 ticks is 0.88 m; at a 1.4 m/s walk, 0.28 m. */
  lookAhead: 4,
  /** Never start a turn further than this before the corner, mm. */
  max: 900,
};
