// SPDX-License-Identifier: Apache-2.0
// The real-time mode on screen. Its HUD, orders and stances still live in
// src/client (phase 3 of .context/engine-modes-split.md moves them here); for
// now it takes the engine's defaults: the clock always runs, contact may pause
// it, and a tap goes to the real-time orders.

import type { ClientMode } from '../../../client/clientMode.ts';

export const REALTIME_CLIENT: ClientMode = { id: 'realtime' };
