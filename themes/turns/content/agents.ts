// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Agent builds: each agent has five stats on a 1-5 scale, 3 being an ordinary
// operative. Every build spends the same 15 points, so being better at one
// thing means being worse at another. Stat effects are data here too.

export interface AgentStats {
  /** Accuracy with every weapon. */
  aim: number;
  /** Running speed. */
  speed: number;
  /** How far the agent sees and notices enemies. */
  sight: number;
  /** Health. */
  tough: number;
  /** How much the agent can carry before slowing down. */
  strength: number;
}

export interface AgentBuild {
  id: string;
  label: string;
  /** One line on what the build is for. */
  blurb: string;
  stats: AgentStats;
  /** Weapons carried at the start (indexes into WEAPONS); the first is in hand. */
  kit: number[];
}

export const STAT_KEYS: (keyof AgentStats)[] = ['aim', 'speed', 'sight', 'tough', 'strength'];
export const STAT_LABELS: Record<keyof AgentStats, string> = {
  aim: 'Aim',
  speed: 'Speed',
  sight: 'Sight',
  tough: 'Toughness',
  strength: 'Strength',
};

/** What a point above or below 3 is worth. */
export const STAT_EFFECT = {
  /** Accuracy points per point of aim. */
  aim: 5,
  /** Percent of running speed per point of speed. */
  speed: 8,
  /** Tiles of view, and metres of noticing range, per point of sight. */
  sight: 2,
  /** Health per point of toughness. */
  tough: 150,
  /** Carrying capacity: base kg plus this many per point of strength. */
  carryBase: 4,
  carryPer: 2,
  /** Carrying more than this percent of capacity slows the agent ... */
  loadFree: 50,
  /** ... down to this percent of its speed at full capacity. */
  loadSlowest: 75,
};

/** The most agents a squad can have. */
export const MAX_AGENTS = 12;

export const AGENT_BUILDS: AgentBuild[] = [
  {
    id: 'scout',
    label: 'Scout',
    blurb: 'Fast, sees far, light on armour and kit.',
    stats: { aim: 2, speed: 5, sight: 5, tough: 1, strength: 2 },
    kit: [1],
  },
  {
    id: 'gunner',
    label: 'Gunner',
    blurb: 'Steady all-rounder who can take a hit.',
    stats: { aim: 3, speed: 3, sight: 2, tough: 4, strength: 3 },
    kit: [1, 0],
  },
  {
    id: 'marksman',
    label: 'Marksman',
    blurb: 'Deadly aim, slow, needs to stay back.',
    stats: { aim: 5, speed: 2, sight: 4, tough: 2, strength: 2 },
    kit: [2],
  },
  {
    id: 'heavy',
    label: 'Heavy',
    blurb: 'Tough and strong, carries the most, poor shot.',
    stats: { aim: 2, speed: 2, sight: 2, tough: 5, strength: 4 },
    kit: [1, 3],
  },
];

/** Carrying capacity in kg. */
export function capacity(build: AgentBuild): number {
  return STAT_EFFECT.carryBase + STAT_EFFECT.carryPer * build.stats.strength;
}
