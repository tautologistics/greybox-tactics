// SPDX-License-Identifier: Apache-2.0
// Game modes (.context/engine-modes-split.md): the engine says what can happen
// and how; a mode says who acts, when and why: the order a step runs in, every
// AI decision, its own commands, how a game is won or lost. The engine calls a
// mode only through this interface, by the id in world.opts.mode; modes are
// registered by src/modes/index.ts, and no engine file imports a mode
// (test/engineBoundary.test.ts). A mode's canonical rules are its own document
// (src/modes/<mode>/rules/README.md).

import type { ModeCmd } from './commands.ts';
import type { World, WorldOptions } from './worldState.ts';

/** What a mode's state is hashed into (snapshot.ts hashWorld). */
export interface Hasher {
  int(value: number): void;
}

export interface GameMode {
  id: string;
  /** Adjust a new city's options before it is built (what this mode's city holds). */
  options?(opts: Required<WorldOptions>): void;
  /** Set the mode's state up once the city is built (world.modeData). */
  start(world: World): void;
  /** One tick of play, after the engine has applied the commands due. Not the tick count: the engine advances it. */
  step(world: World): void;
  /** A command for this mode (t: 'mode'). */
  command?(world: World, command: ModeCmd): void;
  /** Its state into a world hash. */
  hash?(world: World, hasher: Hasher): void;
}

const modes = new Map<string, GameMode>();

export function registerMode(mode: GameMode): void {
  modes.set(mode.id, mode);
}

/** The mode a world plays. */
export function modeOf(world: World): GameMode {
  return modeById(world.opts.mode);
}

export function modeById(id: string): GameMode {
  const mode = modes.get(id);
  if (!mode) throw new Error(`game mode "${id}" is not registered (src/modes/index.ts)`);
  return mode;
}
