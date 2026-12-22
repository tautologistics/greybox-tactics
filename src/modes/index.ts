// SPDX-License-Identifier: Apache-2.0
// Every game mode the engine can play, registered with it (src/sim/mode.ts).
// The sim facade (src/sim/index.ts) imports this, so every entry point that uses
// the sim has them; no other engine file imports a mode. Their screen sides
// register in src/modes/client.ts.

import { registerMode } from '../sim/mode.ts';
import { REALTIME } from './realtime/sim/mode.ts';
import { TURN_MODE } from './turns/sim/turns.ts';

registerMode(REALTIME);
registerMode(TURN_MODE);
