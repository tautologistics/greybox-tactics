// SPDX-License-Identifier: Apache-2.0
// Squad subgroups as the interface shows them: their colours and how many
// there can be. Shared by the panels, the minimap and the 3D view so a
// subgroup looks the same everywhere.

/** Subgroup colours, index = subgroup number (0 = none). Not amber: that's held agents. */
export const SUBGROUP_COLORS = ['', '#2fd6b5', '#e05cff', '#9be33a', '#ff7aa8'];
export const SUBGROUP_HEX = SUBGROUP_COLORS.map((hex) => (hex ? parseInt(hex.slice(1), 16) : 0xbfbfbf));
/** How many subgroups the squad can be split into. */
export const SUBGROUPS = SUBGROUP_COLORS.length - 1;
