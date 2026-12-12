// Weapons, unit types and stances for the default (cyberpunk) theme. Pure data:
// the sim reads these numbers and names no weapon or stance in its code.
// Distances are millimetres, times are ticks (20 per second), chances 0-100.

export interface WeaponKind {
  id: string;
  label: string;
  /** Furthest it can hit. */
  range: number;
  damage: number;
  /** Ticks between shots. */
  cooldown: number;
  /** Hit chance at point blank. */
  accuracy: number;
  /** Hit chance lost per 10 m of distance. */
  falloff: number;
  /** Hit chance lost while the shooter is moving. */
  moving: number;
  /** Event kind (index into EVENT_KINDS) each burst makes; -1 = silent. */
  noise: number;
}

export const WEAPONS: WeaponKind[] = [
  { id: 'pistol', label: 'Pistol', range: 20000, damage: 18, cooldown: 12, accuracy: 80, falloff: 12, moving: 15, noise: 0 },
  { id: 'smg', label: 'SMG', range: 18000, damage: 9, cooldown: 4, accuracy: 70, falloff: 14, moving: 10, noise: 0 },
  { id: 'rifle', label: 'Long rifle', range: 45000, damage: 45, cooldown: 30, accuracy: 92, falloff: 4, moving: 45, noise: 0 },
  { id: 'shotgun', label: 'Shotgun', range: 10000, damage: 40, cooldown: 22, accuracy: 88, falloff: 35, moving: 15, noise: 0 },
];

export interface UnitType {
  id: string;
  hp: number;
  /** Weapons handed out in turn as units of this type are created. */
  weapons: number[];
  /** How far this unit notices enemies (before the target's stance changes it). */
  spot: number;
  /** 0-100. 0 shoots whoever is closest; 100 picks the biggest threat in range
   *  (most firepower, aiming at it, nearly dead). Later a per-agent skill. */
  tactics: number;
}

/** Index 0 = the player's agents, 1 = hostiles. */
export const UNIT_TYPES: UnitType[] = [
  { id: 'agent', hp: 100, weapons: [1, 2, 1, 0], spot: 28000, tactics: 70 },
  { id: 'hostile', hp: 80, weapons: [0, 1, 1, 3], spot: 24000, tactics: 25 },
];

export interface Stance {
  id: string;
  label: string;
  /** Movement speed, percent of full. */
  speed: number;
  /** How far enemies notice you, percent of their spotting range. */
  noticed: number;
  /** false = hold fire unless the squad is shot at or given an attack order. */
  fireAtWill: boolean;
  /** Close in on enemies in sight when idle. */
  chase: boolean;
}

export const STANCES: Stance[] = [
  { id: 'covert', label: 'Covert', speed: 70, noticed: 45, fireAtWill: false, chase: false },
  { id: 'ready', label: 'Ready', speed: 100, noticed: 100, fireAtWill: true, chase: false },
  { id: 'aggressive', label: 'Aggressive', speed: 100, noticed: 125, fireAtWill: true, chase: true },
];

/** Stance agents start in. */
export const DEFAULT_STANCE = 1;
