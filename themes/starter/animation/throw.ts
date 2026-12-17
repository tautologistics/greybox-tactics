// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The starter theme's throw: the keyframes the animation lab's Grenade station plays
// (src/client/animLab/throwStation.ts), overhand and underhand. Times are seconds into a
// throw; hand places are metres in station space, standing facing +x, as [x, y, z]; lean is
// radians forward; sink is metres the hips drop.

/** Wind up, let go, follow through, stand again (s into a throw), and the pause (s) a
 *  grenade lies still before the next throw. */
export const THROW_TIMES = { wind: 0.75, release: 0.95, follow: 1.3, settle: 1.8, rest: 1.2 };

const { wind, release, follow, settle } = THROW_TIMES;

/** Overhand: hand places for the right (throwing) and left hands, and the torso's lean. */
export const OVERHAND = {
  right: [
    [0, [0.2, 1.15, 0.12]],
    [0.3, [0.2, 1.15, 0.12]],
    [wind, [-0.3, 1.7, 0.3]],
    [release, [0.35, 1.85, 0.2]],
    [follow, [0.45, 1.0, -0.1]],
    [settle, [0.15, 0.98, 0.24]],
  ],
  left: [
    [0, [0.22, 1.15, -0.05]],
    [0.3, [0.22, 1.15, -0.05]],
    [wind, [0.5, 1.55, -0.1]],
    [release, [0.35, 1.3, -0.2]],
    [follow, [-0.1, 1.0, -0.3]],
    [settle, [0.0, 0.98, -0.25]],
  ],
  lean: [
    [0, 0.03],
    [wind, -0.18],
    [release, 0.15],
    [follow, 0.3],
    [settle, 0.03],
  ],
};

/** An underhand toss: the hand swings back low past the hip and forward, letting go about
 *  waist high, the body bent forward over it, the knees bent into it (sink). It leaves the
 *  hand at most `speed` m/s, at `angle` degrees. */
export const UNDERHAND = {
  right: [
    [0, [0.2, 1.15, 0.12]],
    [0.3, [0.2, 1.15, 0.12]],
    [wind, [-0.35, 0.72, 0.26]],
    [release, [0.38, 0.95, 0.18]],
    [follow, [0.5, 1.25, 0.08]],
    [settle, [0.15, 0.98, 0.24]],
  ],
  left: [
    [0, [0.22, 1.15, -0.05]],
    [0.3, [0.22, 1.15, -0.05]],
    [wind, [0.32, 1.1, -0.18]],
    [release, [0.25, 1.08, -0.22]],
    [follow, [0.05, 1.0, -0.28]],
    [settle, [0.0, 0.98, -0.25]],
  ],
  lean: [
    [0, 0.03],
    [wind, 0.3],
    [release, 0.18],
    [follow, 0.1],
    [settle, 0.03],
  ],
  sink: [
    [0, 0],
    [wind, 0.1],
    [release, 0.06],
    [settle, 0],
  ],
  speed: 6,
  angle: 25,
};
