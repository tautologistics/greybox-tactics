// SPDX-License-Identifier: Apache-2.0
// The tick: advancing the world one step (1/20 s). The engine applies the
// commands due, then the world's game mode plays the tick (mode.ts: the
// real-time mode's fixed order of systems, or turn play's action under way),
// so the same commands always give the same result.

import type { Command } from './commands.ts';
import { modeOf } from './mode.ts';
import { applyCommand } from './orders.ts';
import type { World } from './worldState.ts';
import { INCIDENT_EVERY } from '#theme/content/events.ts';
export { INCIDENT_EVERY };

export const CIV_PATHS_PER_TICK = 3;

export const REACT_PATHS_PER_TICK = 6;

export const VISION_EVERY = 4; // 5 Hz

/** Advance one tick. */
export function stepWorld(world: World): void {
  // scheduled commands (replays, scenarios)
  if (world.queue.length) {
    const due = world.queue.filter((command) => (command.tick ?? 0) <= world.tick);
    if (due.length) {
      world.queue = world.queue.filter((command) => (command.tick ?? 0) > world.tick);
      for (const command of due) {
        world.log.push({ ...command, tick: world.tick } as Command);
        applyCommand(world, command);
      }
    }
  }
  // Reset after commands so live issue() and replayed commands see the same budget.
  world.stats.pathsThisTick = 0;
  // the mode plays the tick (mode.ts): the real-time order of systems, or a turn's action
  modeOf(world).step(world);
  world.tick++;
}
