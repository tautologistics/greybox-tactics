// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
/**
 * How people on the street move and what draws a crowd. Times in ticks
 * (20 a second), distances in mm.
 */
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
