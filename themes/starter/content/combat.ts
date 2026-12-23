// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Weapons, unit types and stances for the default (cyberpunk) theme. Pure data:
// the sim reads these numbers and names no weapon or stance in its code.
// Distances are millimetres, times are ticks (20 per second), chances 0-100.

export interface WeaponKind {
  id: string;
  label: string;
  /** Three-letter tag for the HUD. */
  short: string;
  /** Colour of a dropped one on the ground. */
  color: string;
  /** Furthest it can hit. */
  range: number;
  /** Distance an agent in Pursue stance closes to: near enough that most shots
   *  land, and past `close` range for guns that are clumsy up close. */
  effective: number;
  /** Hit points a hit takes (before FIGHT_PACE), out to `effective`. */
  damage: number;
  /** Percent of `damage` a round still does at `range`: full out to
   *  `effective`, falling evenly from there (a round loses its punch the
   *  further it flies; Chris, 2026-12-16). */
  farDamage: number;
  /** Shots a minute: while the trigger is held for an automatic, or as fast
   *  as the shooter works the action and fires again. The same number as the
   *  animation lab's Rate of fire for the gun, so the game fires as the lab
   *  shows (FIGHT_PACE.rate still scales it). */
  rate: number;
  /** Hit chance lost per shot through a run of fire, as the muzzle walks up
   *  (the animation lab's Climb); it comes back as the shooter pauses
   *  (CLIMB_SETTLE). */
  climb: number;
  /** Hit chance at point blank. */
  accuracy: number;
  /** Hit chance lost per 10 m of distance. */
  falloff: number;
  /** Hit chance lost while the shooter is moving. */
  moving: number;
  /** Event kind (index into EVENT_KINDS) each burst makes; -1 = silent. */
  noise: number;
  /** Rounds per magazine. */
  mag: number;
  /** Ticks to reload. */
  reload: number;
  /** Weight in kilograms, counted against an agent's carrying strength. */
  kg: number;
  /** Hit chance lost at point blank, fading to nothing at CLOSE_RANGE: long
   *  guns are clumsy up close. */
  close?: number;
  /** Suppression each shot adds to its target, hit or miss (see SUPPRESS). */
  suppress: number;
  /** Ticks to bring it up from put away (a pistol from its holster, a long
   *  gun from its strap at the side) to aimed: Covert agents, and gangs and
   *  police who haven't been alerted. */
  draw: number;
  /** Degrees a second it swings round onto a new target once up: a light gun
   *  comes round faster than a long, heavy one. */
  swing: number;
  /** How fast its rounds fly, metres a second, as drawn: tracers fly at this
   *  (slowed by the animation lab's Tracers speed share). Hits are still settled
   *  the tick a gun fires; at these speeds a round crosses even the rifle's
   *  45 m in a tick or two. Chris (2026-12-16): "each weapon needs to have a
   *  projectile velocity". Roughly real muzzle speeds for each kind of gun. */
  velocity: number;
}

/**
 * Suppression: shots at a unit shake it, hit or miss. A unit's suppression
 * (0 to `max`) climbs with each shot at it and drains by `decay` a tick; at
 * full it loses `aim` points of hit chance. Steady fire from an SMG keeps a
 * target's head down so its friends can close in or line up a shot. At `pin`
 * or more, hostiles and police stop pushing toward where they last saw you.
 */
export const SUPPRESS = { max: 100, decay: 1, aim: 30, pin: 60 };

/**
 * Nerve: how much risk a fighter takes, 0 (as careful as can be) to 100 (no
 * thought for itself), apart from the stance, which says when it may fight at
 * all (Chris, 2026-12-14). Behind cover a fighter can be hit only while it is
 * leaned out; nerve sets how often it looks out for a shot when it has none
 * (every `peekSlow` ticks at 0 down to every `peekFast` at 100), how long a
 * look lasts (`lookShort` to `lookLong` ticks), how much suppression pins it
 * (half SUPPRESS.pin at 0, SUPPRESS.pin at 50, never at 100), whether it holds
 * back rather than push in on a foe it can't hit (at or below `holdBack`),
 * and whether it takes cover at all (not at or above `charge`). After a shot
 * fired leaning out it stays out the gun's cooldown and `linger` ticks more.
 * Gangs and police: each one up to `spread` either side of its side's nerve.
 */
export const NERVE = { peekSlow: 100, peekFast: 6, lookShort: 10, lookLong: 50, linger: 6, holdBack: 20, charge: 80, rushTo: 4000, spread: 15 };

/**
 * Hand grenades (Chris approved 2026-12-15: grenades and smoke give
 * suppression, cover and flanking real tools). A frag (about 400 g) is
 * thrown at a spot up to `range` mm away (each other kind has its own range),
 * landing up to `scatter` percent of the distance off it; the throw
 * takes `windup` ticks and the grenade flies at `speed` mm a tick. It sails
 * over anything up to `over` decimetres above the thrower's floor and drops at
 * the foot of anything taller, except that one meeting a wall (anything
 * taller, or the aimed-at tile if it is blocked) banks off it: it hits the
 * face and drops back off it, `drop` ticks later, `wallBack` percent of the
 * way it had still to go (at most `wallBackMax` mm), turned back off the
 * face. Where it first comes down it bounces and rolls on, at `rollSpeed` mm
 * a tick, a third to all of `roll` percent of the throw's length further (a
 * little to either side), bouncing off walls, cars and people's feet in its
 * way and keeping `rebound` percent of the way it had left each time. One
 * coming down within `underhand` mm of where it left the hand, with nothing
 * blocked on the way and no wall hit, is tossed underhand (a low arc). A frag goes off `fuse` ticks after it lands:
 * `damage` hit points at the centre, less further out, none from `radius` mm
 * (people behind anything solid are shielded), `cars` to cars it reaches, and
 * `suppress` to everyone within `shock` mm. People near a landed frag run
 * clear `react` ticks after it lands. Agents set out with `agent` frags; a
 * gang member carries one if (id * 7) mod 100 is below `gangPct`, and throws
 * it at an agent it lost sight of in the last `recent` ticks, but never
 * closer than `minThrow` mm or with a friend within `radius` of the spot.
 */
export const GRENADE = { range: 22000, scatter: 12, windup: 14, speed: 600, over: 30, roll: 20, rollSpeed: 200, wallBack: 35, wallBackMax: 4000, drop: 10, rebound: 50, underhand: 6000, fuse: 20, damage: 1400, radius: 5000, cars: 1200, suppress: 50, shock: 9000, react: 8, agent: 2, gangPct: 35, recent: 80, minThrow: 7000 };

/**
 * Smoke grenades: thrown like frags (GRENADE's scatter, windup, speed and
 * arc) but only to `range` mm, as the canister is heavier (about 550 g
 * against a frag's 400 g); on landing a cloud spreads to `radius` mm over `grow` ticks and
 * hangs there `ticks` ticks in all. No one sees or shoots through it, or out
 * of it, until its last `thin` ticks, when it thins away. Agents set out with
 * `agent` smoke grenades.
 */
export const SMOKE = { range: 18000, radius: 4500, grow: 30, ticks: 500, thin: 60, agent: 2 };

/**
 * Flashbangs (Chris approved 2026-12-15): thrown like frags (GRENADE's
 * scatter, windup, speed and arc) but to `range` mm, further, being lighter
 * (about 240 g); `fuse` ticks after landing it goes off with
 * a blinding flash and a bang, doing no harm. Everyone on the street within
 * `radius` mm with a clear line to it (nothing solid, no smoke between) is
 * dazed: `ticks` ticks at the centre, down to `edge` percent of that at the
 * radius. A dazed person can't aim or fire, counts as pinned down (stays in
 * cover, doesn't look out or charge), and takes `suppress` suppression, which
 * doesn't wear off while the daze lasts. Agents set out with `agent`.
 */
export const FLASH = { range: 26000, fuse: 30, radius: 9000, ticks: 80, edge: 40, suppress: 60, agent: 2 };

/**
 * Sticky bombs (Chris, 2026-12-15: "sticky, timed and remote explosives"):
 * thrown like frags (GRENADE's scatter, windup, speed and arc), only to
 * `range` mm (a heavier, awkward charge, about 1 kg), and they don't bounce
 * or roll. Where one comes down it sticks to the nearest living
 * person (not the thrower) within `grab` mm, or else to a car it comes down
 * on, and is carried with them; otherwise it lies there. `fuse` ticks after it
 * comes down it goes off as a frag (GRENADE's damage, radius, cars, shock).
 * Agents set out with `agent`.
 */
export const STICKY = { range: 15000, grab: 1200, fuse: 50, agent: 2 };

/**
 * Planted charges (Chris, 2026-12-15): an agent walks to the spot and, once
 * within `reach` mm, spends `plant` ticks setting the charge; it can't fire
 * meanwhile. A timed charge goes off `timer` ticks after it is set, a remote
 * one when the player detonates it; the player can set a timed one's timer
 * from `timerMin` to `timerMax` ticks. Its blast does `damage` at the centre,
 * less further out, to everyone on the street within `radius` mm with nothing
 * solid between, `cars` to cars, and rattles everyone within `shock` mm as a
 * frag does. Nobody runs from a charge: it gives no warning. Agents set out
 * with `agent` (timed and remote come from the same stock).
 */
export const CHARGE = { reach: 1000, plant: 40, timer: 200, timerMin: 60, timerMax: 1200, damage: 2200, radius: 7000, cars: 3000, shock: 12000, agent: 2 };

/**
 * Tripwire mines (Chris, 2026-12-17: "a tripwire mine where any vertical or
 * semi-vertical surface can be clicked, and it would attach an explosion that
 * is triggered by someone walking through it within a two-meter range"): an
 * agent walks to the face of a wall, crate or low wall that stands on the
 * street and, once within `reach` mm, spends `plant` ticks fixing the mine to
 * it. Its trip line runs straight out from the face, `length` mm unless the
 * player drags it out to between `lengthMin` and `lengthMax` as it is placed; `arm` ticks
 * after it is set, once nobody is on the line, it is live, and anyone on foot
 * on the street who comes within `near` mm of the line sets it off `fuse`
 * ticks later (your agents only while `anyone` is 1; 0, the default, spares them). It goes off as
 * a blast of `damage`, `radius`, `cars` and `shock` (as CHARGE's), with no
 * warning, and its planter is wanted for it. The laser drawn along the line
 * runs the line's whole length, fading towards its far end. Agents set out
 * with `agent`.
 * Set on open ground instead of a wall it is a proximity mine (Chris,
 * 2026-12-19: "If the click is on the ground, it's kind of more like a
 * proximity or landmine"): anyone within `ring` mm of it (or what the player
 * dragged out, within `ringMin` and `ringMax`) sets it off, the same stock,
 * arming and blast.
 */
export const TRIP = { reach: 1000, plant: 30, length: 2000, lengthMin: 500, lengthMax: 8000, near: 250, arm: 40, fuse: 2, damage: 1600, radius: 5000, cars: 1200, shock: 9000, anyone: 0, agent: 2, ring: 1500, ringMin: 500, ringMax: 4000 };

/** The nerve levels the player picks from for agents. */
export const NERVE_STEPS = [
  { nerve: 0, label: 'Cautious' },
  { nerve: 25, label: 'Careful' },
  { nerve: 50, label: 'Steady' },
  { nerve: 75, label: 'Bold' },
  { nerve: 100, label: 'Reckless' },
];

/** Percent of the hit chance lost to muzzle climb (WeaponKind.climb) that
 *  comes back each tick: 15 is back to about a third in 0.3 s, as the lab's
 *  muzzle settles. */
export const CLIMB_SETTLE = 15;

/** How a gun is carried: put away (holstered or slung), held pointed down,
 *  or up and aimed. Only an aimed gun fires. */
export const CARRY_AWAY = 0;
export const CARRY_LOW = 1;
export const CARRY_UP = 2;

/**
 * Bringing a gun to bear (Chris, 2026-12-15: "there needs to be a time to draw
 * the weapon up from a holster or from their side on a strap ... In engage mode,
 * the weapon would be held but pointed down ... pursue ... it's really just more
 * wherever it's currently pointed has to be swung onto target").
 * `raise`: ticks from pointed down to aimed. `lower`: ticks with no target and
 * no shot before the gun goes back to how the stance carries it.
 * Aiming off the way one moves (Chris, 2026-12-20: "if someone is running away
 * and there's a threat behind them, their whole body will twist 180 degrees
 * backwards ... being able to walk backwards or kind of trot backwards a little
 * bit might be something that's necessary"): a gun up within `twistFree`
 * degrees of the way the unit goes is aimed with the torso alone, at full pace;
 * further round, the body turns to it and the unit sidesteps, slowing as the
 * gun comes round to `twistBack` degrees and beyond, where it backpedals at
 * `backpedal` mm a tick at most.
 */
export const AIM = { raise: 7, lower: 60, twistFree: 60, twistBack: 120, backpedal: 90 };

/** Distance inside which a weapon's `close` penalty applies. */
export const CLOSE_RANGE = 10000;

export const WEAPONS: WeaponKind[] = [
  { id: 'pistol', label: 'Pistol', short: 'PST', color: '#d0d0d0', range: 20000, effective: 12000, damage: 180, farDamage: 55, rate: 100, climb: 0, accuracy: 80, falloff: 12, moving: 15, noise: 0, mag: 12, reload: 30, kg: 1, suppress: 4, draw: 14, swing: 400, velocity: 360 },
  { id: 'smg', label: 'SMG', short: 'SMG', color: '#7fd0ff', range: 18000, effective: 10000, damage: 40, farDamage: 45, rate: 850, climb: 1, accuracy: 75, falloff: 12, moving: 10, noise: 0, mag: 30, reload: 44, kg: 3, suppress: 3, draw: 20, swing: 300, velocity: 400 },
  { id: 'rifle', label: 'Long rifle', short: 'RFL', color: '#b98cff', range: 45000, effective: 28000, damage: 450, farDamage: 80, rate: 29, climb: 0, accuracy: 92, falloff: 4, moving: 45, noise: 0, mag: 5, reload: 56, kg: 6, close: 50, suppress: 6, draw: 26, swing: 180, velocity: 850 },
  { id: 'shotgun', label: 'Shotgun', short: 'SHG', color: '#ffb35a', range: 11000, effective: 7000, damage: 400, farDamage: 25, rate: 67, climb: 0, accuracy: 88, falloff: 25, moving: 15, noise: 0, mag: 6, reload: 48, kg: 4, suppress: 8, draw: 22, swing: 240, velocity: 400 },
  { id: 'mpistol', label: 'Machine pistol', short: 'MPL', color: '#7fe0b0', range: 16000, effective: 8000, damage: 30, farDamage: 40, rate: 1200, climb: 2, accuracy: 70, falloff: 14, moving: 10, noise: 0, mag: 30, reload: 44, kg: 2, suppress: 2, draw: 16, swing: 400, velocity: 340 },
];

export interface UnitType {
  id: string;
  hp: number;
  /** Weapons handed out in turn as units of this type are created. */
  weapons: number[];
  /** How far this unit notices enemies (before the target's stance changes it). */
  spot: number;
  /** Its field of view, degrees across, centred where it looks (sight.ts): it
   *  notices nothing outside it, except within `near` mm, where it notices all
   *  round. Chris, 2026-12-22: "a generous view cone, maybe 160 to 180 degree, maybe 160". */
  cone: number;
  near: number;
  /** 0-100. 0 shoots whoever is closest; 100 picks the biggest threat in range
   *  (most firepower, aiming at it, nearly dead). Later a per-agent skill. */
  tactics: number;
  /** 0-100: how much risk it takes (see NERVE). Agents start here and the
   *  player sets each; gangs and police use it live, each one a little either
   *  side of it. */
  nerve: number;
}

/** Index 0 = the player's agents, 1 = hostiles, 2 = police. */
export const UNIT_TYPES: UnitType[] = [
  { id: 'agent', hp: 1000, weapons: [1, 2, 1, 0], spot: 28000, cone: 160, near: 4000, tactics: 70, nerve: 50 },
  { id: 'hostile', hp: 800, weapons: [0, 4, 4, 3], spot: 24000, cone: 160, near: 4000, tactics: 25, nerve: 60 },
  { id: 'police', hp: 700, weapons: [0, 3, 0], spot: 26000, cone: 160, near: 4000, tactics: 45, nerve: 40 },
];

/** How the police answer loud trouble. Times in ticks, distances in mm. */
export const POLICE_RESPONSE = {
  /** Officers per car. */
  squad: 3,
  /** Most officers on the streets at once. */
  max: 9,
  /** From the first report to the squad stepping out of the car, nearby. */
  delay: 360,
  /** How long a squad stays around a quiet scene before leaving. */
  stay: 900,
  /** Fresh trouble within this distance of a squad on the scene keeps it there. */
  scene: 40000,
  /**
   * Officers on foot hear reported trouble (gunfire, blasts, alarms, run-overs)
   * out to this percent of the event's own hearing range and come to look
   * (Chris, 2026-12-16: police should react to activity more than gangs, who
   * hear out to 60%).
   */
  hearPct: 100,
  /** Where the car stops: this far from the scene, out of the squad's sight if it can. */
  arriveMin: 30000,
  arriveMax: 55000,
  /** Anyone seen firing a gun is wanted for this long. */
  wanted: 400,
  /** How long an alerted squad hunts a wanted unit it has lost sight of. */
  search: 300,
  /** Officers on a quiet scene keep bystanders this far back from it... */
  cordon: 16000,
  /** ...moving along anyone this close to an officer. */
  clearReach: 8000,
};

/**
 * Wanted level (0-4 stars) while police are on. Agents earn points by hurting
 * and killing people; the level comes from the points, and is at least 1 while
 * any agent is wanted. Each level fields bigger, better-armed, faster squads,
 * and from level 2 sends extra squads after the agents on a timer. Points
 * drain once no agent has been wanted for a while. Each per-level list is
 * indexed by the level, 0 to 4.
 */
export const POLICE_HEAT = {
  /**
   * Points per hit on a person, by who was hit. Gang members are worth none
   * (Chris, 2026-12-16: the wanted level should climb when police or their
   * cars are fired on, not over gang fights).
   */
  hitCivilian: 6,
  hitOfficer: 8,
  hitGang: 0,
  /** Points per kill, on top of the hit. */
  killCivilian: 25,
  killOfficer: 40,
  killGang: 0,
  /** Points per shot fired at an officer, hit or miss. */
  shotOfficer: 2,
  /** Points per hit an agent lands on a police car. */
  hitPoliceCar: 3,
  /** Points that reach each level (index 0 is always 0). */
  at: [0, 1, 50, 140, 280],
  /** Most points (so a level can always be shaken off). */
  cap: 400,
  /** With no agent wanted this long, points drain at `drain` per tick. */
  cool: 300,
  drain: 1,
  /** Officers per squad, by level. */
  squad: [3, 3, 4, 4, 5],
  /** Most officers on the streets at once, by level. */
  max: [9, 9, 12, 16, 20],
  /** From the report to the squad stepping out of the car, by level (ticks). */
  delay: [360, 360, 300, 240, 180],
  /** Extra officer health, by level (body armour). */
  armour: [0, 0, 0, 200, 400],
  /** Extra squads sent after the agents every this many ticks (0 = none), by level. */
  reinforce: [0, 0, 900, 600, 400],
  /** Weapon rotation for new officers, by level. */
  kit: [
    [0, 3, 0],
    [0, 3, 0],
    [1, 0, 3],
    [1, 3, 2],
    [1, 2, 3],
  ],
};

/**
 * Gangs talk: a squad that knows the agents passes word to other gang squads
 * nearby after a short delay. Those recognise the agents on sight for a while
 * (Covert or not), and if the first squad is hunting, the closest come to help.
 */
export const GANG_WORD = {
  /** Squads within this distance of the sighting hear about it (mm; 0 = off). */
  reach: 60000,
  /** Squads within this distance join the hunt if the sender is hunting (mm). */
  help: 30000,
  /** Ticks for the word to get round. */
  delay: 60,
  /** Awareness meter the word gives (out of 1000; at or above 500 is "knows you"). */
  meter: 700,
  /** A squad passes word at most this often (ticks). */
  every: 200,
};

export interface Stance {
  id: string;
  label: string;
  /** Movement speed, percent of full. */
  speed: number;
  /** How far enemies notice you, percent of their spotting range. */
  noticed: number;
  /** false = hold fire, even when shot at, unless given an attack or location order. */
  fireAtWill: boolean;
  /** Go after enemies: close in on any in sight when idle, and on a target
   *  further off than the weapon's `effective` range, from cover to cover. */
  chase: boolean;
  /** In a fight, step into nearby cover when standing in the open. */
  seekCover: boolean;
  /** How far (mm) an agent may move off its post on its own, for cover or a
   *  shot; 0 = no limit. Keeps an agent near where the player put it (Chris,
   *  2026-12-14: agents under fire strayed far from where he had placed them). */
  leash: number;
  /** A driver in this stance runs people over: 0 never (stops for anyone), 1 enemies only (gangs and police), 2 anyone in the way. */
  runOver: number;
  /** How the gun is carried with no target (CARRY_AWAY, CARRY_LOW, CARRY_UP):
   *  Covert keeps it put away, Engage holds it pointed down, Pursue has it up. */
  carry: number;
  /** Goes after enemies it sees with the shock lasso (LASSO.seek) instead of firing. */
  lasso: boolean;
  /** While walking, how far it scans each side of the way it goes (degrees; LOOK). */
  scan: number;
}

export const STANCES: Stance[] = [
  // Covert's leash is 0 and not in Tuning: it never moves on its own, so a
  // leash would mean nothing (Chris, 2026-12-16: Covert agents act like any civilian)
  { id: 'covert', label: 'Covert', speed: 70, noticed: 45, fireAtWill: false, chase: false, seekCover: false, leash: 0, runOver: 0, carry: 0, lasso: false, scan: 6 },
  { id: 'engage', label: 'Engage', speed: 100, noticed: 100, fireAtWill: true, chase: false, seekCover: true, leash: 5000, runOver: 1, carry: 1, lasso: false, scan: 14 },
  { id: 'pursue', label: 'Pursue', speed: 100, noticed: 125, fireAtWill: true, chase: true, seekCover: true, leash: 0, runOver: 2, carry: 2, lasso: false, scan: 20 },
  // Subdue (Chris, 2026-12-22: "there's covert, engage, pursue, and subdue"):
  // holds its fire and goes after enemies it sees with the shock lasso
  { id: 'subdue', label: 'Subdue', speed: 100, noticed: 100, fireAtWill: false, chase: false, seekCover: false, leash: 0, runOver: 1, carry: 1, lasso: true, scan: 14 },
];

/**
 * Going back to the post: once an agent has had no target, taken no hit and
 * fired no shot for `calm` ticks, it walks back to where the player last put
 * it if it is more than `slack` mm away (Chris, 2026-12-14).
 */
export const BACK_TO_POST = { calm: 60, slack: 1500 };

/**
 * Awareness: each hostile squad's sense of the player's squad, 0 to max, like a
 * wanted level. Agents in Engage or Pursue stance, agents who fired lately,
 * and anyone at all while the meter is at `know` or above are recognised on
 * sight, which sets the squad off. Covert agents pass for people on the street,
 * except to watchful squads (a lookout posted, or the mission's guards), whose
 * meter fills while they see one: slowly at the edge of their view, fast up
 * close. Once the squad stops hunting and nobody sees the agents, the meter
 * drains back to zero. Meter points; gains per look (every 4 ticks); times in ticks.
 */
export const AWARE = {
  max: 1000,
  /** At or above this the squad knows the agents by sight, Covert or not. */
  know: 500,
  /** At or above this the squad stops, looks, and its leader goes to see. */
  suspect: 250,
  /** Gain per look at a Covert agent at the edge of view, and at point blank. */
  gainFar: 25,
  gainNear: 100,
  /** Out of sight this long before the meter starts to drain. */
  hold: 40,
  /** Drain per tick (1000 to 500 in 12.5 s, to 0 in 25 s). */
  decay: 2,
  /** A suspicious squad's leader walks over until this close to what it saw. */
  investigate: 6000,
  /**
   * Recognition wears off (Chris, 2026-12-14, "gangs should also have the same
   * cooldown"): this many ticks after the squad came to know the agents, or
   * was last engaged by them (shot at or hit), the meter drains by `decay` a
   * tick even while they watch. Seeing an agent again doesn't renew it.
   */
  forget: 900,
  /**
   * Until it has worn off, a Covert agent (not wanted) is recognised only this
   * close: percent of the range the squad would notice them from. Covert cuts
   * the range, not the time (Chris, 2026-12-14).
   */
  covertRecognise: 50,
  /**
   * A member hunting a noise or an event, not anyone it knows, notices agents
   * only this far: percent of its usual range (Chris, 2026-12-14: "kind of
   * like tunnel vision"). The seed of diversions: a blast, a crash, a crowd.
   */
  distractedPct: 60,
};

/**
 * Police awareness, on the same meter as a gang's (AWARE: know, suspect, hold,
 * decay, investigate). An officer who sees an agent who is wanted (fired
 * lately) fills the squad's meter at once: from then on the squad knows those
 * agents by sight, wanted or not, until the meter drains (out of sight, or
 * after `forget` once nobody is wanted). Agents
 * in Pursue stance (closing in, guns up) fill it while watched, slowly at
 * the edge of view and fast up close; Engage agents only at readyPct of that
 * (0: carrying openly is no crime here); Covert agents pass for people on the
 * street. At `suspect` the squad stops and its leader goes to look; at the top
 * it moves in.
 */
export const POLICE_AWARE = {
  gainFar: 15,
  gainNear: 60,
  readyPct: 0,
  /**
   * Recognition wears off (Chris, 2026-12-14): once the wanted level is 0 and this
   * many ticks have passed since the squad came to know the agents (saw one
   * wanted, or its meter filled), the meter drains by AWARE.decay a tick even
   * while officers can see them, so the agents become strangers again.
   */
  forget: 900,
  /** As AWARE.covertRecognise, for officers. */
  covertRecognise: 50,
  /** As AWARE.distractedPct, for officers working a scene (not hunting anyone,
   *  and not suspicious of an agent). */
  distractedPct: 60,
};

/**
 * Police hold back from shooting near bystanders (Chris, 2026-12-14: "cops
 * will try to avoid civilian casualties"; gangs are "more indiscriminate").
 * Bystanders near the target, or near the line of fire short of it, make an
 * officer who's ready to shoot hold fire some of the time instead. Distances
 * mm, times ticks.
 */
export const POLICE_CROWD = {
  /** A bystander this close to the target counts. */
  near: 3000,
  /** A bystander this close to the line of fire, between officer and target, counts. */
  lane: 1200,
  /** Chance (percent) of holding fire, per bystander counted. */
  perPerson: 20,
  /** A fleeing bystander counts this much, percent of a calm one: a running crowd is harder to shoot past. */
  fleeingPct: 200,
  /** The chance of holding fire never goes above this, so a crowd slows police but never stops them. */
  maxHold: 80,
  /** An officer who holds fire waits this long before trying again. */
  pause: 10,
};

/** Gangs on the street. Distances mm, speeds mm per tick, times ticks. */
export const GANG = {
  /** Hunting without seeing anyone this long sends a squad back to patrolling. */
  search: 500,
};

/**
 * Guarded zones ("hornet nests"): the target's compound and a few gang
 * hideouts. Defenders escalate in three levels as an agent comes closer:
 * 1 keep out (outer ring): they watch even without a lookout, notice from
 *   further, and suspicion fills faster; 2 warning (inner ring): faster still;
 *   3 too close (core): they attack on sight, Covert or not, and react
 *   quicker. Once set off they hunt longer but never chase far from home.
 */
export const ZONE = {
  /** Outer radius of a zone (mm). */
  radius: 22000,
  /** Warning ring, as a share of the radius (percent). */
  warnPct: 60,
  /** Core, as a share of the radius (percent). */
  corePct: 30,
  /** Suspicion gain in the outer ring, and in the warning ring (percent of normal). */
  gainOuterPct: 200,
  gainWarnPct: 500,
  /** How far defenders notice an agent anywhere in their zone (percent of normal). */
  reachPct: 200,
  /** Reaction time when set off by an agent in the core (percent of normal). */
  reactPct: 40,
  /** How long defenders hunt before giving up (percent of the gang search time). */
  huntPct: 200,
  /** Defenders never chase further than this beyond the zone's edge (mm). */
  leash: 10000,
};

/** Walking pace of gangs on patrol and police looking round (mm per tick). */
export const PACE = { patrol: 120 };

/** Weapons an agent can carry (later: set by strength and endurance). */
/** Ticks without a target before a unit tops up its magazines. */
export const TOPUP_AFTER = 30;

/** Ticks a hostile or officer needs, on first going on alert, before it can
 *  fire (a little more for some, so a squad doesn't all open up at once). Gives
 *  the player a beat to react when a fight starts. */
export const REACTION = { base: 24, spread: 12 };

/**
 * How long fights last, as percentages on top of every weapon and unit type, so
 * the whole game can be slowed or sped up with a few numbers. `toughness` makes
 * agents, gangs and police shrug off more (it divides the damage they take),
 * `damage` scales every hit and `rate` how fast guns fire. Longer fights favour
 * the bigger side (both gang squads get stuck in before either is beaten), so
 * `agents` gives the player's squad extra toughness on top to keep a two-squad
 * fight winnable. Tuned 2026-12-13 (Chris: 4-on-4 went south too fast, lucky
 * shots too often fatal; early fights should be longer and kinder): a 4-on-4
 * runs about 23 s instead of 14, and agents lose less to gangs than gangs to
 * them, leaving time to react in real time (and over a network, where nobody
 * can pause).
 *
 * The burst guard keeps a run of hits from killing outright: within one
 * `span` (ticks), gunfire past `burst` percent of an agent's health (or
 * `burstOthers` for gangs and police) does only `burstCut` percent of its damage.
 */
export const FIGHT_PACE = { toughness: 200, agents: 240, damage: 85, rate: 80, span: 20, burst: 25, burstOthers: 35, burstCut: 35 };

/**
 * Enemies grow with the campaign (Chris, 2026-12-13: early missions kinder,
 * tougher later). At mission 1 gang members and officers take `toughness`
 * percent of their usual punishment and their hits on agents do `damage`
 * percent; each mission after adds `step` to both, up to `max`. Mission
 * (100 - toughness) / step + 1 (4 with these numbers) matches the base tuning.
 * A world with no mission number (tests, headless runs) uses the base tuning.
 */
export const ENEMY_RAMP = { toughness: 70, damage: 70, step: 10, max: 140, min: 10 };

export const CARRY_MAX = 4;
/** How close an agent must come to a dropped weapon to pick it up. */
export const PICKUP_REACH = 1200;
/** Ticks lost switching to another carried weapon. */
export const SWITCH_TICKS = 8;

/** Hit chance lost by a target in cover, by cover level (none, half, full).
 *  Half cover: a low obstacle (crate, car, low wall) between target and shooter.
 *  Full cover: a wall or building edge the target is tucked against. */
export const COVER_PENALTY = [0, 25, 45];
/** Height (decimetres; roofs are 3-20 m). */
export const HEIGHT = {
  /** Eye height above the floor a unit stands on (what it can see). */
  eye: 17,
  /** Height a shot leaves from and is aimed at, above the floor a unit stands
   *  on: a shouldered gun and the chest it is aimed at. A standing person
   *  fires over a crate or low wall (7 to 12) but not a parked car (15). */
  fire: 14,
  /** A shooter leans out this far (mm) to one side to fire around a corner
   *  or past an edge. */
  lean: 700,
  /** A raised walkway's deck stops a shot this deep (decimetres) below its top. */
  deck: 4,
  /** A shooter at least this much higher than its target has the high ground. */
  rise: 30,
  /** High ground: accuracy bonus (points) and extra weapon range (percent);
   *  the target's low cover doesn't help against fire from above. */
  aim: 15,
  range: 25,
  /** Extra view radius from a roof: one tile per this many decimetres up, capped. */
  viewPer: 10,
  viewMax: 16,
};

/** Rooftop lookouts: a hostile posted on a roof near where its squad starts (every other squad). */
export const LOOKOUT = {
  /** Weapon carried (index into WEAPONS): a machine pistol, so a lookout watches and warns more than it snipes. */
  weapon: 4,
  /** Only roofs within this many tiles of the squad's start. */
  reach: 28,
  /** Lowest roof worth posting on (decimetres). */
  minHeight: 40,
  /** Share of the height view bonus a lookout gets for spotting before it is alerted (percent). */
  spotPct: 0,
  /** Accuracy taken off a lookout's shots (points): watchmen, not marksmen. */
  aimPenalty: 15,
  /** Post a lookout for every this-many hostile groups (1 = every group). */
  every: 2,
};

/** How far (tiles) a unit will step to reach cover in a fight. */
export const COVER_SEEK_TILES = 4;
/**
 * Take cover (the player's order): each selected agent picks its own spot nearby that
 * shields it from the enemies the squad knows about and still lets it shoot back (Chris,
 * 2026-12-15: "find the closest cover that gives them the best attack angles and also the
 * minimal exposure angle. But to also not all go to the same spot").
 */
export const TAKE_COVER = {
  /** How far (tiles) to look for a spot, each way. */
  reach: 10,
  /** Enemies further off than this (tiles) are left out of the choice. */
  threatReach: 40,
  /** At most this many enemies, nearest first, are weighed. */
  maxThreats: 6,
  /** Points for each level of cover against each enemy (half cover 1, a wall 2). */
  cover: 100,
  /** Points off for each enemy with a clear line to the spot and no cover from it. */
  exposed: 150,
  /** Points for each enemy within the agent's gun range it could shoot at from the spot: worth more than
   *  half cover, so a spot to fight from beats hiding out of the fight behind a building. */
  shot: 120,
  /** Points off for each tile of the way there. */
  perTile: 12,
  /** Points off for each tile a spot is nearer the enemies than the agent is now (averaged over
   *  them), and points gained for each tile further: heavily away from danger (Chris: "nearest, but
   *  with a heavy weight towards away from sources of danger"). Away stays under the walk cost, so
   *  the nearest good spot still wins over running off. */
  closer: 60,
  away: 8,
  /** A spot closer than this (tiles) to an enemy, and closer to it than the agent is now, is never picked. */
  keepOff: 5,
  /** Spots picked by one order stay at least this many tiles apart. */
  apart: 2,
  /** A route longer than this (tiles) is skipped: it means the far side of a building. */
  maxPath: 18,
  /** A spot another fighter stands on or is heading for, within this many mm, is skipped. */
  held: 800,
  /** Of the spots, best first, the agent tries this many for a route. */
  tries: 8,
};

/**
 * Squad tactics (src/sim/tactics.ts): every one picks spots by the same rating
 * as Take cover, with its own weights. Points per tile of the way (`perTile`),
 * per level of cover against each enemy (`cover`), off for each enemy with a
 * clear line and no cover (`exposed`), for each enemy in gun range with a clear
 * shot (`shot`); per tile the spot is nearer (`nearer`) or further (`further`)
 * from the enemies than the unit is now, averaged (either may be negative);
 * `flank` for coming round to an enemy's side, at most at 90 degrees off the
 * line from it to the group; `bare` for each enemy the spot can shoot with no
 * cover of its own from it. `reach` tiles each way is searched; a spot within
 * `keepOff` tiles of an enemy, and nearer it than the unit is now, is never
 * picked. Advance and fall back move in halves, one moving while the other
 * covers it, for at most `bounds` moves each: an advance ends once everyone has
 * a shot (or nothing is known), a fall back once no enemy is known within
 * `clearAt` tiles. A flank sends half round while the rest take cover, and ends
 * once they are there. Chris (2026-12-19): "cover, advance, retreat and flank,
 * with aggressiveness levels", and police, enemy agents and gangs "will need to
 * operate on their own and decide when to take different strategies".
 * Sent toward a spot (a squad plan), an advance or fall back also scores
 * `goal` a tile nearer that spot, and goes on until everyone is within
 * SQUAD_PLANS.near tiles of it (at most SQUAD_PLANS.bounds moves) instead.
 */
export const TACTICS = {
  advance: { reach: 8, perTile: 6, cover: 100, exposed: 120, shot: 120, nearer: 40, further: -60, keepOff: 4, flank: 0, bare: 0, bounds: 6, clearAt: 0, goal: 60 },
  fallBack: { reach: 10, perTile: 4, cover: 100, exposed: 200, shot: 30, nearer: -200, further: 40, keepOff: 0, flank: 0, bare: 0, bounds: 4, clearAt: 30, goal: 60 },
  flank: { reach: 12, perTile: 6, cover: 60, exposed: 80, shot: 100, nearer: -10, further: -20, keepOff: 4, flank: 300, bare: 150, bounds: 1, clearAt: 0, goal: 0 },
};

/**
 * How gangs and police choose a tactic (src/sim/tactics.ts, sideTactics): every
 * `every` ticks a squad in a fight with agents, no tactic under way and none
 * ended in the last `rest` ticks, weighs: fall back once `lossPct` % or more of
 * it is down and its nerve is under `holdNerve`; else flank with at least
 * `flankFrom` standing and nerve `flankNerve` or more when the agents it knows
 * mostly have cover from it; else advance with nerve `advanceNerve` or more
 * when it stands at least `outnumberPct` % of the agents it knows.
 */
/**
 * Squad plans (the real-time mode's plans.ts, rules 3, Squad plans): higher
 * orders built from the tactics above, given to the selected agents with a
 * spot. A plan's group has arrived once everyone is within `near` tiles of
 * its spot; a bounding move toward it makes at most `bounds` moves. The
 * group's plan is looked at every `every` ticks. Holding a spot it guards a
 * ring of `ring` mm. Chris (2026-12-23): "a set of interactions/UX on top of
 * the existing basic behaviors and gives the option of using either or both".
 */
export const SQUAD_PLANS = { near: 3, bounds: 24, every: 5, ring: 6000 };

export const SIDE_TACTICS = { every: 40, rest: 400, lossPct: 50, holdNerve: 60, flankFrom: 3, flankNerve: 50, advanceNerve: 60, outnumberPct: 150 };

/** How far (tiles) an agent in Pursue stance bounds forward at a time, cover to cover. */
export const ADVANCE_TILES = 6;
/** Hostiles step into cover too once alerted. */
export const HOSTILES_SEEK_COVER = true;

/** Stance agents start in: Engage. */
export const DEFAULT_STANCE = 1;

/**
 * Location orders. Fire here: agents shoot anything in the zone (even enemies
 * that haven't noticed you), or the spot itself, which rattles whoever hides
 * near it. Guard: hold a post and fight what comes within the radius. Patrol:
 * walk a ring of points around a spot. Distances in mm, times in ticks.
 */
export const DUTY = {
  fireRadius: 3000,
  /** Shots at a bare spot land this far round it and rattle units this close. */
  splash: 3000,
  guardRadius: 10000,
  /** How far past the radius a guard follows an intruder before going back. */
  leash: 4000,
  patrolRadius: 10000,
  /** Quiet ticks after a fight before a patrol walks on. */
  resume: 60,
};

/**
 * Squad link (Chris, 2026-12-13: one agent engaged while the others sat until
 * fired on). Agents within `radius` of each other share what they know: an
 * enemy one of them sees, all of them know about; when one is shooting or
 * being shot (within `recent` ticks), the idle others move up until they have a
 * shot at that enemy too: in Pursue stance as far as it takes, in Engage only
 * to a spot within the stance's leash of its post; Covert agents stay put. Enemy gunfire within `hear` turns idle
 * agents to face it, and sends Pursue ones to look. `radius` stands for
 * voice and hand signals for now; comms gear could raise it later. 0 turns it off.
 * Distances in mm, times in ticks.
 */
export const SQUAD_LINK = { radius: 50000, recent: 60, hear: 35000 };

/**
 * Gang habits (chapter 4). Squads of `squad`, members `stand` mm off their crossing's centre,
 * crossings at least `startAway` tiles from the agents' start; waits are a least plus a random
 * spread, in ticks: starting idle, a leader's pause before the next patrol leg, a zone squad's
 * check, and the idle after giving up a hunt. Patrol legs go to a road tile `legNear` to `legFar`
 * tiles off, else any walkable tile within `legFallback`. Squads move in a wedge `spacing` mm apart.
 * A zone squad's leader further than `zoneLeash` mm from the centre walks it back; a lookout
 * further than `postLeash` mm from its post walks back. What it sees is its view cone (UNIT_TYPES cone and near). A suspicious leader re-issues its move
 * every `suspectEvery` ticks. Hostiles within `hearPct` percent of an event's hearing distance
 * hear it. An alerted hostile further than `lastSeen` mm from where it last saw an agent heads there.
 */
export const GANG_HABITS = {
  squad: 4,
  stand: 900,
  startAway: 45,
  startIdle: { least: 40, spread: 200 },
  leaderWait: { least: 10, spread: 30 },
  zoneWait: { least: 60, spread: 60 },
  calmIdle: { least: 60, spread: 100 },
  legNear: 20,
  legFar: 60,
  legFallback: 24,
  spacing: 1600,
  zoneLeash: 6000,
  postLeash: 1500,
  suspectEvery: 40,
  hearPct: 60,
  lastSeen: 2500,
};

/**
 * Police habits (chapter 5). Officers on foot appear `stand` mm either side of the arrival tile
 * (rows `row` mm apart) and go in a wedge `spacing` mm apart. A squad leaves at now + stay +
 * `leave` ticks, plus `leaveCar` for a car or `leaveTrain` for a train. What they see is their view cone (UNIT_TYPES cone and near). Giving up a hunt: a
 * `giveUpPause` tick pause and leave time at least now + stay / `huntLeaveDiv`. An alerted officer
 * further than `lastSeen` mm from where it last saw an agent heads there. Looking round the
 * scene: a pause of `pause` ticks, then a walkable tile `sceneNear` to `sceneFar` tiles off.
 * Bystanders cleared go `clearBeyond` mm past the cordon plus 0 to `clearSteps` - 1 steps of
 * `clearStep` mm. A squad is removed when its leader is within `exitReach` mm of its way out, or
 * `overstay` ticks after its leave time.
 */
export const POLICE_HABITS = {
  stand: 700,
  row: 900,
  spacing: 1600,
  leave: 600,
  leaveCar: 400,
  leaveTrain: 800,
  giveUpPause: 20,
  huntLeaveDiv: 2,
  lastSeen: 2500,
  pause: { least: 30, spread: 50 },
  sceneNear: 5,
  sceneFar: 18,
  clearBeyond: 3000,
  clearSteps: 6,
  clearStep: 1000,
  exitReach: 4000,
  overstay: 1200,
};

/** A press and drag on a location order sets its radius between these (mm). */
export const DUTY_MIN_R = 2000;
export const DUTY_MAX_R = 40000;
/** Agents after the first on a location order take posts this far (mm) round the point. */
export const DUTY_RING = 1600;
/** A guard further than `home` (mm) from its post walks back; a patrol within `point` (mm) of its
 *  current point moves on to the next. */
export const DUTY_REACH = { home: 1500, point: 2500 };
/** A cover spot counts as taken if another fighter stands, or is heading, within this many mm. */
export const SPOT_TAKEN = 800;
/** Handing out loot (the loot panel): range bands (mm: short under `short`, long over `long`) and
 *  the weights of filling a band the agent lacks, aim fit (per point of aim from `averageAim`),
 *  load share and distance (points off per `perMetre` m). */
export const LOOT_PICK = { short: 13000, long: 25000, gap: 100, aim: 10, load: 20, perMetre: 10, averageAim: 3 };

/** The least hit chance (hitChance's own floor, and what muzzle climb leaves). */
export const MIN_CHANCE = 5;
/** The most hit chance. */
export const MAX_CHANCE = 95;
/** Hit chance taken off when the target is moving. */
export const MOVING_TARGET = 5;
/** A shooter within this many tiles of the target (diagonals too) gets no cover penalty: point blank. */
export const POINT_BLANK = 1;
/** How a candidate's threat is scored when picking a target: damage x rate x mul / div, plus
 *  1/onMe of that if it is aiming at the shooter, plus 1/hurt of the running total if it is
 *  below 1/hurtBelow of its health. Within `near` mm the threat then grows steadily with
 *  nearness, to 1 + nearMul times at point blank. An attack order's target counts `order` %
 *  more threat; only an enemy within `near` can outweigh it. Shooting it out with an enemy
 *  within `stand` mm (not the ordered one), an agent stops any chase of its own. */
export const THREAT = { mul: 5, div: 3, onMe: 2, hurtBelow: 3, hurt: 3, near: 10000, nearMul: 3, order: 50, stand: 4000 };
/** Where a miss lands: up to `scatter` mm each way of the target's body; a landing point within
 *  `carHit` mm of a car's body hits that car. */
export const MISS = { scatter: 1200, carHit: 200 };
/** A gun makes no new gunfire event where one of the same kind was made within `ticks` and `reach` mm. */
export const GUN_NOISE_MERGE = { ticks: 30, reach: 12000 };
/** Spacing of guns dropped round a body, mm (east, south, west, north of it in turn). */
export const DROP_SPACING = 450;
/** A thrown grenade on the ground: it bounces off at most `bounces` things then stops at the next,
 *  turns off a person's feet within `feet` mm of their middle, and a thrower leans out to throw
 *  only if the lean gets the throw `leanGain` mm further. */
export const GRENADE_ROLL = { bounces: 4, feet: 300, leanGain: 1000 };

/** Ticks a unit keeps its current target before choosing again. */
export const REPICK_TICKS = 20;

/** Crates, low walls and parked cars within this many tiles of either end
 *  (either way, diagonals too) don't stop a shot: the person there is
 *  crouched behind it, firing over it or being fired at over it (a car is
 *  two tiles across). */
export const OVER_NEAR = 2;

/** How far in front of a wall face a sticky bomb stuck to it sits, mm: on
 *  the open side, so its blast starts in the street. */
export const WALL_GAP = 150;

/** A tap this close to a wall face (mm) from the open side picks it. */
export const TRIP_PICK = 600;

/** A tripwire mine is kept this far from the ends of its tile's face (mm). */
export const TRIP_EDGE = 200;

/** How near (mm) a fight must be for the other side to join in, with corrupt police. */
export const ALLY_REACH = 25000;

/** Living agents must all be this close to the extraction point. */
export const EXTRACT_RADIUS = 6000;

/** Guards posted with the target (on top of opts.hostiles). */
export const MISSION_GUARDS = 3;
/** Mission set-up: the target's post is picked from the farthest `targetFrom` crossings;
 *  extraction from the nearest `extractFrom` crossings at least `extractAway` tiles from the start. */
export const MISSION_PICK = { targetFrom: 4, extractAway: 20, extractFrom: 3 };

/** What a mission sends the squad to do (Chris, 2026-12-21): eliminate a
 *  guarded target; escort someone across the city; rescue someone held under
 *  guard; sabotage a guarded vehicle. The label and the line the objective
 *  shows while it runs (before and after the deed), and what the result sheet
 *  says. Engine kinds, in this order; the theme words them. */
export const MISSION_KINDS = [
  { id: 'eliminate', label: 'Eliminate', todo: 'Eliminate the target', after: 'Get every agent to extraction' },
  { id: 'escort', label: 'Escort', todo: 'Escort the client to extraction', after: 'Escort the client to extraction' },
  { id: 'rescue', label: 'Rescue', todo: 'Free the hostage', after: 'Bring the hostage to extraction' },
  { id: 'sabotage', label: 'Sabotage', todo: 'Destroy the marked target', after: 'Get every agent to extraction' },
  { id: 'subdue', label: 'Subdue and extract', todo: 'Lasso the target and take them alive', after: 'Bring the target to extraction' },
] as const;
/** What a sabotage mission can be sent to destroy (Chris, 2026-12-22: "a
 *  device or a vehicle or a building"): its objective line and its briefing. */
export const SABOTAGE_TARGETS = [
  { id: 'vehicle', todo: 'Destroy the marked vehicle', brief: 'destroy the guarded vehicle (gold ring)' },
  { id: 'device', todo: 'Destroy the marked device', brief: 'destroy the guarded device (gold ring)' },
  { id: 'building', todo: 'Blow up the marked building', brief: 'blow up the guarded building (gold ring) with charges set against its walls' },
] as const;
/**
 * Fixtures, things that stand still and can be destroyed (Chris, 2026-12-22):
 * a device is a squat cabinet on one street tile, `deviceHeight` dm tall (low
 * cover, like a car), with `deviceHp` health; a blast hurts it as it hurts a
 * car (its `cars` damage, less further out). A building takes `buildingHp`
 * and `buildingPerTile` more for each tile of floor, so a bigger one takes more;
 * only a blast within `buildingReach` mm of its walls hurts it, its `cars`
 * damage less further out, so it takes charges set against it. A building
 * is one with walls at least `buildingMin` dm tall and between `footMin` and
 * `footMax` tiles of floor, picked within `buildingNear` tiles of the post.
 */
export const FIXTURE = { deviceHp: 2400, deviceHeight: 14, buildingHp: 3000, buildingPerTile: 20, buildingReach: 2000, buildingMin: 30, footMin: 6, footMax: 300, buildingNear: 12, deviceNear: 10 };
/** Someone in the squad's charge (escort's client, a freed hostage): keeps
 *  within `near` mm of the agent it follows and heads after them once `far`
 *  away, looking again every `repath` ticks; runs once `run` mm behind. Freed
 *  by an agent within `free` mm. `hpPct` of a civilian's health. */
/**
 * The shock lasso (Chris, 2026-12-22: "an electrical charge lasso ... it's
 * something that just goes around like their chest and arms, and the subdued
 * target then is forced to follow whatever agent it's attached to"): an agent
 * walks to within `range` mm of the one to take (with a clear line), stops,
 * takes `windup` ticks to aim and fire, and the loop flies `fly` ticks. It
 * lands `hitNear`% of the time within `near` mm, falling in a straight line
 * to `hitFar`% at `range`; a miss and the agent fires again `again` ticks
 * later while lassos last (each shot uses one; agents carry `agent`). Caught,
 * the captive is stunned `stun` ticks and can't fight; they are pulled along
 * behind the agent holding the line: past `leash` mm they walk after them,
 * past `run` mm at the holder's top speed; past `snap` mm, or the holder on
 * another level, riding, climbing or down, the line snaps and they are
 * stunned `stun` ticks more, then themselves again. The holder can't fire
 * while holding a line, nor while aiming one. A loop is drawn for `show` ticks.
 * An agent in the Subdue stance, holding no one and with a lasso left, goes
 * after the nearest enemy it can see within `seek` mm that no other agent is
 * already after, looking every `look` ticks.
 */
export const LASSO = { seek: 15000, look: 10, range: 6000, near: 3000, hitNear: 90, hitFar: 55, windup: 10, fly: 4, again: 30, stun: 30, leash: 2200, run: 4000, snap: 9000, repath: 8, show: 12, agent: 3 };

/**
 * The turn mode (src/modes/turns/rules/README.md): each unit has `ap`
 * action points at the start of its side's turn. A move costs 1 point within
 * `move` mm of path, 2 within twice that. A shot (all remaining points) fires
 * `burst` rounds of the gun in hand (by WEAPONS order), `gap` ticks apart.
 * Overwatch (all remaining points) fires once at the first enemy that moves in
 * sight, at `watchPenalty` points less. A frag costs 1 point and ends the
 * unit's turn. Gang members shoot when their best chance is at least `aiShoot`,
 * else move to cover within one move first. `pause` ticks between actions on
 * the gangs' turn, so each can be followed. A walk ends within `arrive` mm of
 * its goal, or after `stall` ticks without headway (someone in the way).
 */
export const TURNS = { ap: 2, move: 8000, burst: [3, 8, 1, 2, 8], gap: 3, watchPenalty: 15, aiShoot: 35, pause: 10, arrive: 300, stall: 10 };

export const WARD = { near: 1800, far: 2800, run: 6000, repath: 10, free: 2500, hpPct: 150 };

/** The target is tougher than a plain guard (percent of normal health). */
export const TARGET_HP_PCT = 150;
