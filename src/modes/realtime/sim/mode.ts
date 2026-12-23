// SPDX-License-Identifier: Apache-2.0
// The real-time mode: everyone acts every tick, on their own and on the
// player's orders (src/modes/realtime/rules/README.md). Its city is the whole
// living city the engine builds; its state is all in the engine's world for now
// (.context/engine-modes-split.md, phase 2 lifts the rest out).

import type { GameMode } from '../../../sim/mode.ts';
import { hashPlans, planCommand, realtimeState } from './plans.ts';
import { realtimeStep } from './step.ts';

export const REALTIME: GameMode = {
  id: 'realtime',
  start(world) {
    world.modeData = null;
    realtimeState(world);
  },
  step: realtimeStep,
  // squad plans (plans.ts)
  command: planCommand,
  hash: hashPlans,
};
