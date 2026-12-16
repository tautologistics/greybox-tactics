// SPDX-License-Identifier: Apache-2.0
// Nerve: how much risk a fighter takes, 0 to 100 (NERVE). These read it as
// the numbers the fight uses: how much suppression pins it, how often it
// looks out from cover for a shot and for how long, and whether it holds
// back or charges. Looking out itself is in fighting.ts (lookOut).

import { NERVE, SUPPRESS } from '#theme/content/combat.ts';
import { idiv } from './math.ts';
import { AGENT, type Unit, typeOf } from './unit.ts';

/** The unit's nerve, 0-100: an agent's own (the player sets it); a gang
 *  member's or officer's side's, moved up to NERVE.spread either way by its id
 *  so a squad isn't all of one mind; or, for a testing-ground squad placed
 *  with a nerve, exactly that, so a test can pin a whole squad to one end. */
export function nerveOf(unit: Unit): number {
  if (unit.kind === AGENT || unit.nerve >= 0) return unit.nerve;
  const spread = NERVE.spread;
  const offset = ((unit.id * 7919) >>> 0) % (spread * 2 + 1) - spread;
  return Math.max(0, Math.min(100, typeOf(unit.kind).nerve + offset));
}

/** Suppression at which the unit is pinned down: half SUPPRESS.pin at nerve
 *  0, SUPPRESS.pin at 50, past SUPPRESS.max (never) at 100. */
export function pinsAt(unit: Unit): number {
  const nerve = nerveOf(unit);
  if (nerve <= 50) return idiv(SUPPRESS.pin * (50 + nerve), 100);
  return SUPPRESS.pin + idiv((SUPPRESS.max + 1 - SUPPRESS.pin) * (nerve - 50), 50);
}

/** Pinned down: it stays in cover (no leaning out, to fire or to look) and
 *  doesn't push forward. */
export function pinned(unit: Unit): boolean {
  // dazed by a flashbang: down behind cover like someone pinned (FLASH)
  return unit.dazed > 0 || unit.supp >= pinsAt(unit);
}

/** Ticks between looks out from cover with no shot to take. */
export function peekEvery(unit: Unit): number {
  return Math.max(1, NERVE.peekSlow - idiv((NERVE.peekSlow - NERVE.peekFast) * nerveOf(unit), 100));
}

/** Ticks a look out lasts. */
export function lookFor(unit: Unit): number {
  return NERVE.lookShort + idiv((NERVE.lookLong - NERVE.lookShort) * nerveOf(unit), 100);
}

/** Holds back rather than pushing in on a foe it can't hit. */
export function holdsBack(unit: Unit): boolean {
  return nerveOf(unit) <= NERVE.holdBack;
}

/** Charges: takes no cover. */
export function charges(unit: Unit): boolean {
  return nerveOf(unit) >= NERVE.charge;
}

/** Out of cover, leaning out, at this tick. */
export function isOut(unit: Unit, tick: number): boolean {
  return unit.outUntil > tick;
}
