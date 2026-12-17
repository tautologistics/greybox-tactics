// SPDX-License-Identifier: Apache-2.0
// How a thrown grenade bounces and rolls once it comes down, worked out from
// a few physical settings the animation lab's Grenade station tunes: how much
// of its up-and-down energy each bounce gives back, how much of its speed
// along the ground each bounce keeps, and how fast rolling slows it. The lab's
// grenade follows this path, and the game draws its grenades' bounces with
// the same settings, so what is tuned in the lab is what is seen in play.
// (The sim decides where a game grenade stops, with its own tunables; see
// themes/starter/rules/03-combat.md, Grenades and smoke, and 07-play.md, Grenade.)

import { GRENADE_BOUNCE } from '#theme/animation/lab.ts';

/** The lab's grenade settings. */
export interface GrenadeTune {
  /** Speed it leaves the hand at, m/s. */
  speed: number;
  /** Angle above level it is thrown at, degrees. */
  angle: number;
  /** Share of its up-and-down energy each bounce gives back, percent (the
   *  bounce's height as a share of the height it fell from). */
  energy: number;
  /** Share of its speed along the ground each bounce keeps, percent. */
  keep: number;
  /** How fast rolling slows it, m/s each second. */
  drag: number;
}

/** The theme's starting throw and bounce (themes/<theme>/animation/lab.ts, GRENADE_BOUNCE). */
export const GRENADE_DEFAULTS: GrenadeTune = { ...GRENADE_BOUNCE };

export const GRAVITY = 9.8;
/** A bounce slower than this upward (m/s, about 2 cm high) counts as rolling. */
const MIN_HOP = 0.6;
/** Never more than this many bounces. */
const MOST_HOPS = 12;

/** One bounce: from and to metres along the ground past where it first came
 *  down, how high it goes (m), and how long it is in the air (s). */
export interface Hop {
  from: number;
  to: number;
  height: number;
  time: number;
}

/** After it first comes down: its bounces, then how far it rolls (m) and for
 *  how long (s). */
export interface AfterTouch {
  hops: Hop[];
  roll: number;
  rollTime: number;
  /** Its speed along the ground when it starts to roll, m/s. */
  rollSpeed: number;
}

/** The bounces and roll of a grenade that comes down moving `along` m/s
 *  along the ground and `down` m/s downward. */
export function afterTouch(along: number, down: number, tune: GrenadeTune): AfterTouch {
  const back = Math.sqrt(Math.max(0, Math.min(100, tune.energy)) / 100);
  const keep = Math.max(0, Math.min(100, tune.keep)) / 100;
  const hops: Hop[] = [];
  let vx = along;
  let vy = down;
  let at = 0;
  for (let i = 0; i < MOST_HOPS; i++) {
    vy *= back;
    vx *= keep;
    if (vy < MIN_HOP) break;
    const time = (2 * vy) / GRAVITY;
    hops.push({ from: at, to: at + vx * time, height: (vy * vy) / (2 * GRAVITY), time });
    at += vx * time;
  }
  const drag = Math.max(0.05, tune.drag);
  return { hops, roll: (vx * vx) / (2 * drag), rollTime: vx / drag, rollSpeed: vx };
}

/** Height above the ground (m) at `s` metres past where it first came down,
 *  over its bounces; 0 once it is rolling. */
export function hopHeight(hops: Hop[], s: number): number {
  for (const hop of hops) {
    if (s < hop.from || s > hop.to) continue;
    const k = (s - hop.from) / Math.max(1e-6, hop.to - hop.from);
    return 4 * hop.height * k * (1 - k);
  }
  return 0;
}
