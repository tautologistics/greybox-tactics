// SPDX-License-Identifier: Apache-2.0
// Registers each game mode's screen side (src/client/clientMode.ts). The client
// entry (main.ts) imports this file, and no other engine file names a mode.

import { registerClientMode } from '../client/clientMode.ts';
import { REALTIME_CLIENT } from './realtime/client/mode.ts';
import { TURN_CLIENT } from './turns/client/turnPlay.ts';

registerClientMode(REALTIME_CLIENT);
registerClientMode(TURN_CLIENT);
