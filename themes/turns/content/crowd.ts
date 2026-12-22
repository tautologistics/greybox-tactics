// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
/**
 * How people on the street move and what draws a crowd. Times in ticks
 * (20 a second), distances in mm.
 */
/**
 * Civilians' habits (chapter 6): health; a first pause of up to `startIdle` ticks; curious
 * walkers go `curiousPct` percent of walking pace; how long fleeing or backing off (`fleeTime`)
 * and coming to look (`lookTime`) last, a least plus a random spread in ticks. Reactions: flee to
 * the fear distance plus `fleeBeyond` plus 0 to `fleeSteps` - 1 steps of `step` mm; come to look
 * only from beyond the watch distance plus `watchMargin`, to the watch distance plus 0 to
 * `lookSteps` - 1 steps; back off to twice the fear distance plus `backOff`; onlookers spread
 * sideways in `sideStep` mm steps. Civilians are placed within `spreadSmall` tiles of the start on
 * a small city, else half the city less `spreadEdge`. A heard-only incident shows up to 512 x
 * `eventFuzz` mm off on each axis.
 */
export const CIV_HABITS = {
  hp: 300,
  startIdle: 60,
  curiousPct: 130,
  fleeTime: { least: 60, spread: 100 },
  lookTime: { least: 160, spread: 240 },
  fleeBeyond: 15000,
  fleeSteps: 8,
  step: 1000,
  watchMargin: 3000,
  lookSteps: 6,
  backOff: 5000,
  sideStep: 1500,
  spreadSmall: 50,
  spreadEdge: 4,
  eventFuzz: 16,
};

export const CROWD = {
  /** Everyone walks at their own pace: this percentage either side of the usual walk. */
  paceSpread: 18,
  /** Share of walks (in %) that are errands: somewhere down the street, on the sidewalk. */
  errand: 65,
  /** How far an errand goes, in tiles. */
  errandMin: 15,
  errandMax: 45,
  /** A short stroll otherwise, within this many tiles. */
  stroll: 8,
  /** Pause between walks, at least and up to this much more. */
  pause: 30,
  pauseMore: 140,
  /** Bodies, burning cars and wrecks draw onlookers who see them from this far. */
  see: 28000,
  /** Chance (%) each check that someone who sees it comes to look; a covered body draws less. */
  chance: 18,
  coveredChance: 6,
  /** Checks run this often. */
  every: 20,
  /** Most onlookers at one sight. */
  cap: 7,
  /** Onlookers stand in a ring this far from what they look at. */
  near: 3000,
  far: 6500,
  /** They stay this long, plus up to `stayMore`. */
  stay: 240,
  stayMore: 360,
  /** After looking, someone won't come to look again for this long. */
  again: 1600,
  /** A wreck draws a crowd for this long after it stops burning. */
  wreckFor: 1200,
};

/** Civilians notice danger by sight up to this far. */
export const VIEW_MM = 60000;
