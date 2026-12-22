// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Event kinds for the default (cyberpunk) theme. Pure data: the sim reads these
// numbers and never hard-codes a kind. A theme pack can replace this table.
// Distances are millimetres, times are ticks (20 per second), chances 0-100.

export interface EventKind {
  id: string;
  label: string;
  /** How far away it can be heard. */
  hear: number;
  /** Inside this range people who see it (or are very close) run away. 0 = never frightening. */
  fear: number;
  /** Chance that someone who hears it, outside the fear range, comes to look. */
  curiosity: number;
  /** How close onlookers come (stays outside the fear range). */
  watch: number;
  /** How long it stays active. */
  life: number;
  /** Minimap and marker colour. */
  color: string;
  /** Brings a police squad when reported (anyone may phone it in). */
  police: boolean;
  /** Idle gang members within 60% of its hearing range go to look. A siren
   *  doesn't: arriving police would otherwise pull every gang nearby onto the
   *  scene (Chris, 2026-12-16, police and gangs fighting far from the agents). */
  gangsLook: boolean;
}

export const EVENT_KINDS: EventKind[] = [
  { id: 'gunfire', label: 'Gunfire', hear: 70000, fear: 30000, curiosity: 10, watch: 40000, life: 200, color: '#ffb020', police: true, gangsLook: true },
  { id: 'explosion', label: 'Explosion', hear: 130000, fear: 25000, curiosity: 60, watch: 32000, life: 320, color: '#ff4d4d', police: true, gangsLook: true },
  { id: 'alarm', label: 'Alarm', hear: 55000, fear: 0, curiosity: 45, watch: 9000, life: 600, color: '#ff5ad8', police: true, gangsLook: false },
  { id: 'siren', label: 'Police siren', hear: 90000, fear: 12000, curiosity: 40, watch: 18000, life: 500, color: '#4d9dff', police: false, gangsLook: false },
  { id: 'crash', label: 'Hit by a car', hear: 45000, fear: 14000, curiosity: 55, watch: 14000, life: 300, color: '#ff8a3d', police: true, gangsLook: true },
  { id: 'fire', label: 'Car fire', hear: 50000, fear: 12000, curiosity: 50, watch: 16000, life: 400, color: '#ff6a00', police: false, gangsLook: true },
];

export const INCIDENT_EVERY = 500; // 25 s
/** The tick within each INCIDENT_EVERY on which a random incident starts (the first at 7.5 s). */
export const INCIDENT_FIRST = 150;
