// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The turn-based theme: a copy of the starter theme to grow on its own (Chris, 2026-12-22),
// playing the engine's turn play (content/game.ts). Like the starter, it holds every design number, table and name the engine plays with
// (weapons, factions, crowds, cars, timings) and its animation data (the lab's weights, body
// shapes, throw keyframes, guns in the hand) and its look and sound (colours, lights,
// effects, sound voices), as tuned for the graybox prototype. The
// engine has no values of its own: the build loads one theme through the #theme import
// (package.json "imports"; tools/build.mjs takes THEME=<name or folder> to load another),
// and a theme must export the same modules and names as this one.
import * as agents from './content/agents.ts';
import * as combat from './content/combat.ts';
import * as crowd from './content/crowd.ts';
import * as events from './content/events.ts';
import * as game from './content/game.ts';
import * as movement from './content/movement.ts';
import * as vehicles from './content/vehicles.ts';
import * as world from './content/world.ts';
import * as guns from './animation/guns.ts';
import * as lab from './animation/lab.ts';
import * as throwing from './animation/throw.ts';
import * as city from './look/city.ts';
import * as effects from './look/effects.ts';
import * as lighting from './look/lighting.ts';
import * as people from './look/people.ts';
import * as sound from './look/sound.ts';
import * as vehiclesLook from './look/vehicles.ts';

export const THEME = {
  id: 'turns',
  version: 1,
  content: { agents, combat, crowd, events, game, movement, vehicles, world },
  /** How figures move and hold their guns: drawing only, so not in a save's theme stamp. */
  animation: { guns, lab, throw: throwing },
  /** How the world looks and sounds (colours, lights, effects, sounds): drawing only, so not
   *  in a save's theme stamp either. */
  look: { city, effects, lighting, people, sound, vehicles: vehiclesLook },
};
