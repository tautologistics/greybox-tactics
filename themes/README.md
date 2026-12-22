# Themes

A theme is everything the engine plays with but does not define: every design number,
table and name (weapons, unit types, stances, agent builds, crowds, cars, timings), the
animation data (`animation/`: the lab's tuned weights, body shapes, throw keyframes, guns in
the hand) and the look and sound (`look/`: building, people, car and train colours, the
Lighting settings, tracers, muzzle flashes, explosives and blasts, and the numbers the
engine's sound recipes play). The engine has no values of its own, so a build
always loads exactly one theme.

- `starter/` is the default theme: the values the graybox prototype is tuned with, played
  in real time.
- `turns/` plays the engine's turn play (its `content/game.ts` says `turns: true`). It
  began as a copy of the starter (2026-12-22) and changes on its own from here.
- `npm run build` puts a build for every theme here into one page, with a loader that runs
  the one picked in the view picker's Game list (kept between loads; the starter by
  default). `THEME=<name>[,<name>...]` builds only those. test/themeContract.test.ts holds
  every theme to the starter's modules and export names.
- The generated rules files (`rules/08-tunables.md`) and docs/theme-inventory.md are made
  from the starter only for now.
- Engine code reads theme data only through the `#theme/...` import. package.json points
  it at `themes/starter`; `THEME=<name> npm run build` loads `themes/<name>`, and
  `THEME=<folder>` loads a theme kept anywhere else.
- A theme must export the same modules and names as `starter/` (see `starter/index.ts`).
  Its files import nothing outside their own folder (test/themeBoundary.test.ts).
- A new tunable or table value goes into the starter theme in the same change, so the
  starter is always complete.
- Theme data is plain values: a theme file can't import the engine, so it can't name the
  engine's types. The engine gives the shapes (for example `LabTune` in
  src/client/animLab/stations.ts) and the type checker holds the starter to them.
- Saves and replays record the theme's id and a hash of its values, and refuse to load
  under a different theme or different values.

Licence: everything here is PolyForm Noncommercial 1.0.0 (`LICENSE.md`): free for
non-commercial use; commercial use needs a licence (`../COMMERCIAL.md`). Every file's
first line is `// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0`.
