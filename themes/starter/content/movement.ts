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

/**
 * The animation lab's Corners loop and the game read these same numbers, so
 * a corner tuned in the lab is the corner people run in play (Chris,
 * 2026-12-16: "There shouldn't be any gap"). Values are Chris's lab tuning.
 */
/** Formations: the spacing choices (mm, G cycles them: tight, normal, loose); a facing drag
 *  longer than `dragFrom` (m) with two or more agents sets the spacing so the frontage is twice
 *  the drag, kept between `dragMin` and `dragMax` (mm); slots are kept at least the larger of
 *  two of the widest body's radii plus `slotGap` (mm) and `slotGapPct` percent of the spacing apart. */
export const FORMATION = { spacings: [1000, 1500, 2200], dragFrom: 2.5, dragMin: 700, dragMax: 6000, slotGap: 150, slotGapPct: 80 };

/**
 * Stairs are taken no faster than `up` (mm a tick; 75 = 1.5 m/s) climbing and
 * `down` (100 = 2 m/s) coming down, whatever the move's pace. Stairs are any
 * floor that climbs or drops more than `grade` percent over `look` mm (a stair
 * of 0.3 m risers and 0.5 m treads is 60%; the raised quarter's road ramps are
 * 29%, run at full speed); a unit slows in time to be at that pace `lead` mm
 * before it starts, looking `step` mm at a time along its route. Chris (2026-12-20)
 * chose the cap over full run speed on stairs.
 */
export const STAIR_PACE = { up: 75, down: 100, grade: 40, look: 1000, step: 250, lead: 500 };

/** The slowest pace (mm a tick) an agent drops to so a group arrives together. */
export const ARRIVE_MIN_PACE = 40;

/** How far along its route (mm) a unit looks for the way it is to go. */
export const TURN_LOOK = 1500;
/** A corner is only turned round at if both stretches are at least this long
 *  (mm): a short zigzag in a route is walked as it comes. */
export const TURN_STRETCH = 500;

export const TURNS = {
  /** Ticks of travel ahead of a corner at which the turn starts: at 4.4 m/s
   *  (220 mm a tick) 12 ticks is 2.6 m, so the cap below holds; at a 1.4 m/s
   *  walk, 0.84 m. */
  lookAhead: 12,
  /** Never start a turn further than this before the corner, mm. */
  max: 1950,
  /** Percent of the extra shrink a turn past a right angle gets: the reach is
   *  times (1 + shrink × cos turn), so 100 closes it to nothing at an
   *  about-turn and 0 rounds every corner as wide. */
  shrink: 70,
  /** Degrees: a corner turning further than this is not rounded at all. The
   *  person goes to the corner and turns there; in the lab's Corners loop a
   *  runner brakes into such a corner and pivots. */
  pivotOver: 140,
  /** mm a tick: going faster than this (its pace; 125 is 2.5 m/s, the lab's
   *  Shuttle run Pivot above), a person turning round past pivotOver brakes
   *  and pivots on a planted foot; slower, they stop and step round. */
  pivotAbove: 125,
  /** Ticks a runner stands turning at such a corner once braked: 15 is
   *  0.75 s, the lab's Shuttle run Pivot time (the catch and the turn). */
  pivotTicks: 15,
  /** Ticks a walker stands stepping round: 18 is 0.9 s, the lab's stop turn
   *  (three steps of 0.3 s). */
  stepRoundTicks: 18,
  /** mm a tick: the most a person's velocity can swing round at a corner
   *  that isn't rounded (on a stair, a landing or a deck, or where the next
   *  stretch is): they slow for it so the change of velocity through it,
   *  2 × speed × sin(half the turn), is no more than this. 125 is 2.5 m/s:
   *  a right angle at 1.8 m/s, a turn of 130° at about a walk (Chris,
   *  2026-12-19: a runner took a 127° corner at the foot of a stair at
   *  3.7 m/s, which no body can, and its feet and hips were thrown about). */
  cornerSwing: 125,
};

/** Body sizes (radius, mm) and speeds (mm per tick; 20 ticks a second): an agent's
 *  full run and walk, a civilian's walk and run. Moved from the engine's unit code
 *  (engine/theme split, phase 6). */
export const AGENT_RADIUS = 350;

export const CIV_RADIUS = 300;

export const AGENT_SPEED = 220; // mm per tick = 4.4 m/s

/** An agent's walk when set to walk: 1.4 m/s, the lab's walk. */
export const AGENT_WALK = 70;

export const CIV_SPEED = 70; // 1.4 m/s

export const CIV_RUN = 190; // 3.8 m/s

/** Cost of climbing the stair between the ground and a roof (a few tiles' walk). */
export const CLIMB = 40;

/**
 * Where a wary unit looks while it walks (src/sim/look.ts): its head, chest and
 * the gun it carries (with nothing to shoot at) turn together. Coming to a
 * blind corner on its route it looks toward the first point of the route
 * within `ahead` mm that it cannot see, worked out every `every` ticks; never
 * more than `most` degrees off the way it is going. With nothing hidden ahead
 * it scans the way it is going, a few degrees each side (how many is the game
 * mode's: stances in real time) over `period` ticks a sweep. The look turns at
 * `turn` degrees a second. `wary` is the scan for an alerted gang member or
 * officer, and for anyone in turn play.
 */
export const LOOK = { ahead: 8000, every: 4, most: 60, period: 80, turn: 240, wary: 12 };
