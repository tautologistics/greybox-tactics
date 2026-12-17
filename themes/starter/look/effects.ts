// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// How gunfire and explosives look: tracers, muzzle flashes, hit marks, grenades, charges,
// tripwire mines, smoke and blasts. Colours are 0xRRGGBB, or [red, green, blue] shares of
// full brightness where the drawing scales them as they fade. Read by
// src/client/view/tracerFx.ts, shots.ts and grenades.ts.

/** The animation lab's Tracers settings as they start (every gun, lab and game). Chris
 *  (2026-12-16) asked for a fainter shot line, a visible round as the light's source and a
 *  fading tail. */
/** Dropped guns as drawn: turning (radians a second), bobbing (m, per second), resting height
 *  (m), drawn `length` m along the barrel but never below life or above `enlarge` times it. */
export const DROP_LOOK = { spin: 1.2, bob: 0.05, bobSpeed: 3, rest: 0.12, length: 0.7, enlarge: 3 };

/** The throw aim's colours by armed kind (1 frag, 2 smoke, 3 flashbang, 4 sticky bomb): lighter
 *  tints of the grenades' body colours, so they read on the street. */
export const AIM_COLOURS = [0, 0xa8c87a, 0xc8ced6, 0x9cc4f4, 0xf0e070];

export const TRACERS = { speed: 25, tail: 4, afterglow: 0.12, fade: 2, brightness: 1, size: 0.18, glow: 6, reach: 4, line: 8 };

/** A tracer's tail at full brightness, its round's glow (the glow's white centre makes the
 *  core hotter) and the red light it casts. */
export const TRACER_COLOURS = { tail: [1, 0.16, 0.07], round: [1, 0.55, 0.4], light: 0xff2010 };

/** A muzzle flash's light, its round glow and the flare toward the target. */
export const MUZZLE_FLASH = { light: 0xffc870, glow: [1, 0.85, 0.55], flare: [1, 0.7, 0.3] };

/** Hit marks: an X on someone hit (red on an agent), a dot where a miss landed. */
export const HIT_MARKS = { hit: [1, 1, 1], agentHit: [1, 0.25, 0.2], miss: [0.6, 0.55, 0.45] };

/** Thrown and planted explosives. Chris (2026-12-17): "different colors than black just for
 *  now because it's hard to see": frags olive drab, smoke grey, flashbangs blue, timed charges
 *  red, remote ones orange (sticky bombs went yellow so they don't look like a remote charge).
 *  A charge's light blinks red (timed) or green (remote); a tripwire mine is purple with a
 *  very faint red laser. */
export const EXPLOSIVE_COLOURS = {
  frag: 0x6b8e23,
  smoke: 0x9aa0a8,
  flashbang: 0x3a7fd8,
  sticky: 0xe0c020,
  chargeTimed: 0xc8302a,
  chargeRemote: 0xe8781e,
  lightTimed: 0xff3030,
  lightRemote: 0x40ff70,
  lightOff: 0x202020,
  trip: 0x8a4fc8,
  laser: 0xff3020,
};

/** Smoke clouds, and the light and burst of a blast (a flashbang's is white). */
export const BLAST_COLOURS = { smoke: 0xb8bcc2, light: 0xffb060, flashLight: 0xf0f4ff, burst: [1, 0.8, 0.5] };
