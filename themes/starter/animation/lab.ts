// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The starter theme's animation weights: what the animation lab's sliders start at, as Chris
// tuned them, and so how every figure in play moves (the lab and play share them: chapter 7,
// Animation lab). The engine's lab reads them into LAB_DEFAULTS (src/client/animLab/stations.ts);
// what each one means is documented there, on LabTune and MoveTune.

/** Springs on the pelvis, chest and head, and on the hands: frequency (Hz), damping, response. */
export const SPRINGS = {
  body: { f: 3, z: 0.7, r: 1.5 },
  hands: { f: 8.5, z: 0.7, r: 1 },
};

/** Seconds to ease out of stepping round into walking off, after a stop turn. */
export const STEP_ROUND_EASE = 0.15;

/** Furthest a knee and an elbow may fold, degrees. */
export const JOINT_LIMITS = { knee: 154, elbow: 155 };

/** The upper body as designed (1 = as the engine draws it). */
const UPPER = { lean: 1, armSwing: 1, armLoop: 1 };

/** Gaits in real units (speed m/s, stride and heights m, duty a share of the step), and the
 *  upper body as multipliers. Walk at 1.4 m steps and a run at 1.4 m strides (Chris, 2026-12-16). */
export const GAITS = {
  walk: { speed: 1.4, stride: 0.7, duty: 0.62, lift: 0.06, bob: 0.025, kick: 0.5, reach: 0.12, crouch: 0.02, footLoop: 1, hipLead: 0.05, ...UPPER },
  run: { speed: 4.2, stride: 1.4, duty: 0.34, lift: 0.11, bob: 0.055, kick: 1.4, reach: 0.13, crouch: 0.07, footLoop: 1.9, hipLead: 0.12, ...UPPER, lean: 1.4, armLoop: 0.7 },
  stairs: { speed: 1.3, stride: 0.7, duty: 0.62, lift: 0.14, bob: 0.055, kick: 0.4, reach: 0.1, crouch: 0.03, footLoop: 1, hipLead: 0.05, ...UPPER, lean: 1.25 },
};

/** Hard turns: how far the outside foot is set out wider, m; the speeds
 *  (m/s) the tilt into a bend starts from and is full at. */
export const CORNERS = { plant: 0.19, leanFrom: 2.2, leanFull: 3.6 };

/** The shuttle run and every pivot and stop in play (m, m/s, s). */
export const SHUTTLE = { length: 7, top: 4.2, pivotAbove: 2.5, catchFrom: 3.5, accel: 0.8, brake: 2.7, pivot: 0.75, stepOut: 0.65, squat: 0.11, lean: 1.65, ease: 0.35 };

/** Ladder climbing: moves a second, and the lean in toward the ladder. */
export const LADDER = { speed: 1.1, lean: 1 };

/** The lab shooter's gun (a weapon id) and the lean into it. */
export const SHOOT = { gun: 'rifle', lean: 3 };

/** The figures' proportions as Chris tuned them (2026-12-15): fuller limbs and a torso
 *  widening to the shoulders. Lengths m; thicknesses (start, end, diameter, head) cm.
 *  Every lab figure, and the agents, gangs and police in play, take the thicknesses and
 *  head; only the Body shape station takes the lengths. */
export const BODY_SHAPE = {
  thigh: { length: 0.45, start: 17, end: 13 },
  shin: { length: 0.45, start: 13, end: 7.5 },
  foot: { length: 0.16, start: 8.5, end: 8.5 },
  torso: { length: 0.52, start: 19, end: 33 },
  neck: { length: 0.2, start: 11, end: 7 },
  upperArm: { length: 0.32, start: 12, end: 9.5 },
  forearm: { length: 0.28, start: 9.5, end: 6.5 },
  shoulders: { width: 0.43, diameter: 14 },
  hips: { width: 0.22, diameter: 14.5 },
  head: { width: 19, height: 26 },
};

/** The plainer proportions the crowd keeps, and the Body shape station's Reset. */
export const CROWD_SHAPE = {
  thigh: { length: 0.45, start: 12, end: 12 },
  shin: { length: 0.45, start: 10, end: 10 },
  foot: { length: 0.16, start: 7, end: 7 },
  torso: { length: 0.52, start: 18, end: 18 },
  neck: { length: 0.22, start: 8, end: 8 },
  upperArm: { length: 0.3, start: 9, end: 9 },
  forearm: { length: 0.28, start: 8, end: 8 },
  shoulders: { width: 0.38, diameter: 10 },
  hips: { width: 0.2, diameter: 12 },
  head: { width: 20, height: 24 },
};

/** The Grenade station's throw (speed m/s, angle °), and how every grenade bounces and
 *  rolls, in the lab and as drawn in play: energy given back by a bounce and speed kept
 *  along the ground (percent), rolling slow-down (m/s each second). */
export const GRENADE_BOUNCE = { speed: 10, angle: 30, energy: 10, keep: 50, drag: 4 };
