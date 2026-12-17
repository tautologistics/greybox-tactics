// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The starter theme: every design number, table and name the engine plays with
// (weapons, factions, crowds, cars, timings) and its animation data (the lab's weights, body
// shapes, throw keyframes, guns in the hand), as tuned for the graybox prototype. The
// engine has no values of its own: the build loads one theme through the #theme import
// (package.json "imports"; tools/build.mjs takes THEME=<name or folder> to load another),
// and a theme must export the same modules and names as this one.
import * as agents from './content/agents.ts';
import * as combat from './content/combat.ts';
import * as crowd from './content/crowd.ts';
import * as events from './content/events.ts';
import * as movement from './content/movement.ts';
import * as vehicles from './content/vehicles.ts';
import * as guns from './animation/guns.ts';
import * as lab from './animation/lab.ts';
import * as throwing from './animation/throw.ts';

export const THEME = {
  id: 'starter',
  version: 1,
  content: { agents, combat, crowd, events, movement, vehicles },
  /** How figures move and hold their guns: drawing only, so not in a save's theme stamp. */
  animation: { guns, lab, throw: throwing },
};
