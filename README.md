# Greybox tactics

An original real-time squad tactics game, and the engine under it, set in a
cyberpunk city. You command a small squad of agents through a living city of
civilians, traffic, trains, gangs and police, giving orders by touch, mouse or
keyboard. It is built mechanics first: for now it is a greybox, grey cubes in
a grey city, so that movement, orders, combat, awareness and the camera can be
made right before any art goes in.

Under the game is a deterministic simulation core (integer maths, a fixed
20 Hz tick, seeded randomness, commands in and state out) that runs the same
in the browser, in tests and headless, with a Three.js client on top.

**Play the latest build:** https://tautologistics.github.io/greybox-tactics/
Every push to `main` that passes the typecheck, tests and smoke test is built
and published there by GitHub Pages (`.github/workflows/pages.yml`).

## How the game works

[The rules book](themes/starter/rules/README.md) is the source of truth for every mechanic,
behaviour and rule, with every number marked as tunable in game, a setting, or
fixed in code. Change a behaviour, change its chapter in the same commit.

1. [World, time and the city map](themes/starter/rules/01-world.md)
2. [Agents, orders and stances](themes/starter/rules/02-agents.md)
3. [Combat](themes/starter/rules/03-combat.md)
4. [Gangs and awareness](themes/starter/rules/04-gangs.md)
5. [Police and being wanted](themes/starter/rules/05-police.md)
6. [Civilians, traffic, vehicles and trains](themes/starter/rules/06-city.md)
7. [Missions, setup, settings and controls](themes/starter/rules/07-play.md)
8. [Tunable index](themes/starter/rules/08-tunables.md) (generated)
9. [Open points](themes/starter/rules/09-open-points.md) waiting for a decision

The in-game `?` button lists every control.

## Project context

- `feasibility-and-tech-plan.md`: the direction and why this stack.
- `.context/`: tasks, decisions and their reasons, ideas and notes, kept
  session to session. The milestone plan is `.context/roadmap.md`.

## Layout

- `themes/starter/` The starter theme: every design number and table (weapons,
  unit types, stances, agent builds, events, vehicles, crowds) in `content/`, and
  the animation data (lab weights, body shapes, throw keyframes, guns in the
  hand) in `animation/`, and the look and sound (colours, lighting, effects,
  sound voices) in `look/`. Most content values are
  exposed in the in-game Tuning panel. The engine has no values of its own; code
  reads them through the `#theme/...` import, which package.json points at the
  starter. `THEME=<name or folder> npm run build` builds with another theme.
  A new tunable or table value goes into the starter theme in the same change.
- `src/sim/` The deterministic simulation. No DOM, no Three.js, no
  `Math.random`, no trig, no clocks; a test enforces this.
- `src/client/` Three.js renderer, camera, HUD and input. Reads sim state and
  sends sim commands; never writes state directly.
- `test/` Vitest: sim behaviour, determinism, replays, camera maths, and the
  rules reference's tunable index.
- `tools/` Build, headless smoke test of the real client, scenario and replay
  runner, balance runs, and the rules index generator.
- `scenarios/` Scripted scenarios for the CLI.

## Licensing

- **Engine:** everything outside `themes/` and `docs/theme-inventory.md` is
  licensed under the [Apache License 2.0](LICENSE)
  (with [NOTICE](NOTICE)), commercial use included.
- **Themes:** everything in `themes/` is licensed under the
  [PolyForm Noncommercial License 1.0.0](themes/LICENSE.md): free for
  non-commercial use. Theme art, sound and text, when there is any, are
  CC BY-NC 4.0.
- **Rules book:** `themes/starter/rules/` is theme writing, so it is
  [CC BY-NC 4.0](themes/starter/rules/LICENSE.md), and so is
  `docs/theme-inventory.md` ([docs/LICENSE.md](docs/LICENSE.md)).
- **Commercial use** of the themes or the rules book needs a licence: see
  [COMMERCIAL.md](COMMERCIAL.md).

Every source file names its licence in its first line
(`SPDX-License-Identifier`), and `test/themeBoundary.test.ts` checks it.

## Commands

```
npm install
npm run check        # typecheck, unit tests, smoke test, build
npm run build        # dist/index.html, open it in any browser
npm run dev          # rebuild on change
npm run rules:index  # regenerate themes/starter/rules/08-tunables.md
npm run balance      # win rates over many seeds (-- 20 city, --preset hard, --tuning t.json)
node tools/sim-cli.ts run scenarios/squad-crossing.json
node tools/sim-cli.ts map 1
```

Node 22.6 or later runs the `.ts` tools directly.
