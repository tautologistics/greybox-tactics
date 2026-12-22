// SPDX-License-Identifier: Apache-2.0
// The screen side of a game mode (sim mode.ts; .context/engine-modes-split.md).
// The engine's interface asks the mode of the world on screen whether the clock
// runs, whether contact pauses it, and what a tap on the ground does; and lets it
// draw its own bar and markers each frame. The modes register themselves in
// src/modes/client.ts, the one file main.ts imports for them: nothing else in
// src/client names a mode.

import type { World } from '../sim/index.ts';

export interface ClientMode {
  /** The sim mode it draws (World opts.mode). */
  id: string;
  /** Its world came on screen (a new city, or another mode's before it). */
  enter?(): void;
  /** Its world left the screen: take down whatever enter and sync put up. */
  leave?(): void;
  /** Every frame while its world is on screen. */
  sync?(): void;
  /** A tap or click on the ground at (x, z) metres with agents selected: true
   *  when the mode took it, so no real-time order goes out. */
  tap?(x: number, z: number): boolean;
  /** Whether the world's clock runs now; absent means always. */
  ticking?(world: World): boolean;
  /** False when contact never pauses or slows the clock; absent means it may. */
  pausesOnContact?: boolean;
}

const modes = new Map<string, ClientMode>();
let shown: ClientMode | null = null;

export function registerClientMode(mode: ClientMode): void {
  modes.set(mode.id, mode);
}

/** The screen side of this world's mode. A mode with none drawn throws. */
export function clientModeOf(world: World): ClientMode {
  const mode = modes.get(world.opts.mode);
  if (!mode) throw new Error(`no screen side for game mode '${world.opts.mode}'`);
  return mode;
}

/** Every frame: tell the modes when the world on screen changes mode, then let its mode draw. */
export function syncClientMode(world: World): void {
  const mode = clientModeOf(world);
  if (mode !== shown) {
    shown?.leave?.();
    shown = mode;
    mode.enter?.();
  }
  mode.sync?.();
}

/** Whether the world's clock runs now. */
export function modeTicking(world: World): boolean {
  return clientModeOf(world).ticking?.(world) ?? true;
}
