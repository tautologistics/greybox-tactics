// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What the city looks like: building tints, shares of full brightness as [red, green, blue].
// Read by src/client/view/buildings.ts.

export const CITY_COLOURS = {
  /** By district (Downtown, Housing blocks, Market, Industrial): a hint, not a paint job. */
  district: [
    [0.93, 1.0, 1.12],
    [1.07, 1.0, 0.92],
    [1.15, 0.95, 0.84],
    [1.05, 1.03, 0.8],
  ],
  /** Shipping containers in the container yard. */
  containers: [
    [1.5, 0.62, 0.42],
    [0.55, 0.85, 1.3],
    [0.6, 1.15, 0.65],
    [1.35, 1.1, 0.5],
  ],
  /** Landmark buildings read a little brighter and cooler. */
  landmark: [1.0, 1.12, 1.28],
  /** In a park: water (under 0.75 m), hedges (under 1.65 m) and trees. */
  water: [0.55, 0.8, 1.4],
  hedge: [0.62, 1.15, 0.55],
  tree: [0.62, 1.05, 0.55],
  /** Low cover (0.6 to 1.65 m) reads warm, climbable buildings cool. */
  cover: [1.25, 1.08, 0.78],
  /** A building destroyed by sabotage: burnt dark. */
  scorched: [0.32, 0.27, 0.24],
  climbable: [0.86, 1.0, 1.14],
  /** Buildings out of sight are this bright and a little bluer. */
  unseen: 0.5,
  unseenBlue: 1.12,
  seenBlue: 1.03,
  /** Stair flights and the ground grid. */
  stairs: 0x6f8fa0,
  grid: 0x4a4a50,
};
