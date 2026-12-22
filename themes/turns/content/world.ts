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

/** Stairs up to a roof: a flight of 1 m tiles along the building's wall, each
 *  tread at most `rise` decimetres above the one before (so a 5 m roof takes
 *  8 treads), the last one beside the roof. A roof that would need more than
 *  `most` treads keeps a ladder instead (one tile, climbed in place). `step`:
 *  the most a walker goes up or down from one tile to the next on its level;
 *  any bigger change in floor height is a wall to it. */
export const STAIRS = { rise: 6, most: 16, step: 8 };

/** A stair that can't fit a flight is climbed in place. Up to `escapeFrom`
 *  decimetres it is a ladder, climbed at `ladderPerMetre` ticks a metre (20
 *  ticks = 1 s, so 1 m/s). From there up it is a fire escape on the wall, where
 *  there is room for one: up to `escapeWidth` tiles along it, at least
 *  `escapeLeast`. A drop ladder (`ladderPerMetre`) rises `firstLow` to
 *  `firstHigh` decimetres to the first platform; flights of steps then zigzag up
 *  an even number of storeys of `storeyLow` to `storeyHigh` decimetres each,
 *  each taking `turnTicks` to step round onto plus `escapePerMetre` ticks a
 *  metre of rise. Without room, or with no such split, it stays a ladder.
 *  Two on one climb keep `climbGap` decimetres apart (at ladder pace): one's
 *  head below the other's feet. */
export const LADDERS = {
  climbGap: 19,
  ladderPerMetre: 20,
  escapePerMetre: 24,
  escapeFrom: 90,
  escapeWidth: 5,
  escapeLeast: 4,
  turnTicks: 16,
  firstLow: 24,
  firstHigh: 40,
  storeyLow: 22,
  storeyHigh: 36,
};

/** The raised quarter: on a city at least `minSize` tiles across both ways,
 *  one corner of `blocks` by `blocks` blocks (their streets too) stands `rise`
 *  decimetres higher behind a retaining wall. The streets that cross its edge
 *  ramp down over their last block; a public stair of STAIRS.rise treads runs
 *  along the wall beside each edge block where it fits. Park ground up there
 *  grows brush: clumps of up to `brushSize` by `brushSize` tiles, about one
 *  tile in `brushEvery` of the open grass, each `brushHeight` decimetres high
 *  (low cover: it stops walkers, not eyes). */
export const TERRAIN = { minSize: 192, blocks: 3, rise: 60, brushEvery: 9, brushSize: 2, brushHeight: 9 };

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

/** Bridges from roof to roof across a street, at the roofs' own heights: one
 *  for every `every` city blocks (on cities of 9 blocks or more), between two
 *  walkable roofs that face each other across a street. A bridge between
 *  roofs of different heights slopes, never more than a step a tile. */
export const ROOF_BRIDGES = { every: 12 };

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

/** Heights (decimetres) the city generator builds with, besides LOTS and the raised decks:
 *  the outer wall, rubble filling cut-off pockets, and the floor a blocked tile must be
 *  above to count as a low obstacle (up to LOW_MAX); a downtown tower's podium (a range);
 *  an industrial yard's fence crates and its stacks (low or tall); a park's pond, trees
 *  (a range) and hedges; a civic square's pillars, low walls and monument; the arcology's
 *  walls and its counters; a shipping container one high and two high; a market stall; a
 *  street crate; sidewalk furniture. */
export const CITY_HEIGHTS = {
  wall: 40,
  rubble: 6,
  lowFrom: 6,
  podium: [40, 60],
  yardCrate: 12,
  yardStack: [12, 26],
  pond: 7,
  tree: [45, 74],
  hedge: 10,
  pillar: 40,
  plazaWall: 10,
  monument: 140,
  arcology: 250,
  counter: 11,
  container: 26,
  containerDouble: 52,
  stall: 12,
  crate: 10,
  furniture: 9,
};

/** What the city generator scatters, as counts, sizes (tiles, [least, most]) and chances
 *  ("1 in N"). Downtown towers stand on a podium 1 in `podiumOneIn`; an industrial lot is an
 *  open yard 1 in `yardOneIn`, its fence missing 1 tile in `fenceGapOneIn` and one stack per
 *  `stackArea` square tiles. A park has a pond, one tree per `treeArea` square tiles and some
 *  hedges. A civic square has pillars every `pillarEvery` tiles (1 in `pillarGapOneIn`
 *  missing) and some low walls. The arcology has columns every `columnEvery` tiles and some
 *  counters. Containers are `length` long in rows every `rowEvery` tiles, two high 1 in
 *  `doubleOneIn`, with a wider gap 1 in `gapOneIn`. Market stalls are 1 in `emptyOneIn`
 *  left out. Street clutter: one curb try per `curbArea` square tiles (1 in `crateOneIn` a
 *  crate, else a parked car) and one furniture try per `furnitureArea`. */
export const CITY_RECIPES = {
  downtown: { podiumOneIn: 2 },
  yard: { yardOneIn: 3, fenceGapOneIn: 3, stackArea: 32, stackSize: [1, 2] },
  park: { pondWide: [5, 9], pondDeep: [4, 7], treeArea: 45, hedges: [3, 5], hedgeLength: [3, 7] },
  plaza: { pillarEvery: 5, pillarGapOneIn: 3, walls: [2, 3], wallLength: [4, 8] },
  arcology: { columnEvery: 4, counters: [3, 5], counterLength: [2, 4] },
  containers: { length: 5, rowEvery: 4, doubleOneIn: 3, gapOneIn: 3, gap: 3 },
  stalls: { length: [1, 2], emptyOneIn: 4, gap: [1, 2] },
  clutter: { curbArea: 220, crateOneIn: 4, furnitureArea: 140, furnitureLength: [1, 2] },
};

