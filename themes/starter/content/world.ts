// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The city's make-up and how far people see: how blocks are planned (districts, merges,
// parks, market lanes, landmarks), how lots are built, raised walkways and transit
// (deck heights, pillars, the train timetable, expressway traffic), what counts as a
// low obstacle, and the sight range. Moved here from the engine's map code (engine/theme
// split, phase 6); the rules book's chapter 1 and 6 describe each.

/** Merged blocks per 100 blocks, and one 2x2 park per this many blocks (at least one on a city of 16+). */
export const MERGE_PCT = 12;

export const PARK_EVERY = 30;

/** Blocks per district seed (more seeds on bigger cities), and the most seeds. */
export const DISTRICT_BLOCKS = 7;

export const DISTRICT_MAX = 8;

/** Smallest city (blocks) to get an arcology and a container yard. */
export const LANDMARK_BLOCKS = 25;

/** Market blocks per lane closed to traffic (at least one where two market blocks meet). */
export const MARKET_LANE_BLOCKS = 4;

/** Chance (percent) that a building with a solid, square-ish roof gets stairs up. */
export const ROOF_ACCESS_PCT = 44;

/** Per district: deepest lot split, smallest side a lot is split at, alley widths
 *  (picked at random), building height range (decimetres), and the chance (in 6)
 *  that a big building is hollow and that a corner is cut out of one. */
export const LOTS = [
  /* Downtown */ { depth: 2, split: 12, alleys: [2, 2, 3], lo: 80, hi: 250, hollow: 1, notch: 1 },
  /* Housing */ { depth: 3, split: 10, alleys: [0, 2, 2], lo: 50, hi: 140, hollow: 3, notch: 2 },
  /* Market */ { depth: 4, split: 8, alleys: [1, 1, 2], lo: 30, hi: 90, hollow: 1, notch: 3 },
  /* Industrial */ { depth: 2, split: 12, alleys: [3, 3, 4], lo: 40, hi: 100, hollow: 4, notch: 0 },
];

/** Footbridges between facing buildings: deck height (decimetres) at most,
 *  the lowest wall they join, and one bridge per this many blocks. */
export const WALK_HEIGHT = 50;

export const WALK_MIN_WALL = 60;

export const BRIDGE_EVERY = 20;

/** Raised railway and expressway: deck heights (decimetres), the fewest blocks
 *  a city needs to get them, and a pillar every this many tiles. */
export const RAIL_HEIGHT = 60;

export const SKYWAY_HEIGHT = 90;

export const TRANSIT_MIN = 20;

export const PILLAR_EVERY = 12;

/** Train timetable: speed (mm per tick), wait at each station, pause off the map
 *  between runs, carriages and their length and gap (mm). */
export const TRAIN = { speed: 500, dwell: 160, layover: 300, cars: 2, carLength: 8400, gap: 800, turn: 100, carWidth: 2600, carHeight: 30 };

/** Expressway traffic: speed (mm per tick), one car per this much road, per lane. */
export const SKYWAY = { speed: 650, every: 26000 };

/** Height of a car in decimetres (a low obstacle: half cover, shot over). */
export const CAR_HEIGHT = 15;

/** Obstacles up to this tall (decimetres) can be seen and shot over. */
export const LOW_MAX = 16;

/** How far an agent sees, in tiles, before sight points and height (chapter 2). */
export const VIEW_TILES = 28;
