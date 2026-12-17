# Rules reference

This folder is the source of truth for how the game works: every mechanic,
behaviour and rule, written so a reader can understand and revisit a decision
without reading the code. Where this reference and the code disagree, one of
them is wrong; settle which, then fix the other in the same change.

## Keeping it true
- Any change to a mechanic, behaviour or rule updates the chapter that
  describes it, first or in the same commit as the code. A change is not done
  while its chapter still describes the old behaviour.
- `node tools/rules-index.ts` regenerates chapter 8, the index of every
  Tuning panel value. `npm test` fails while chapter 8 is out of date, or while
  any tunable is not named in chapters 1 to 7 (test/rulesDocs.test.ts).
- The why behind a rule lives in `.context/decisions.md`; chapters quote it
  with its date.
- Something found that looks wrong but isn't decided yet goes in chapter 9.

## How numbers and switches are marked
Every number or switch is marked where it is used:
- **tunable** `NAME.key`, Tuning > Actor > Group > "Label": the player can
  change it in Settings > Tune behaviour. Built-in values are in chapter 8.
- **setting** "Settings > Label" (`settings.field`, default): a Settings sheet
  option.
- **world option** `opts.name`: set when a city is built (setup or testing
  ground), not by the player directly.
- **testing ground**: set only by the testing ground's controls.
- **fixed** `TABLE.field` (themes/starter/content/file.ts): data in the starter
  theme's content tables, not in the Tuning panel.
- **hard-coded** (src/sim/file.ts, function): a literal in the logic itself.

Where a chapter or chapter 9 cites "the README", it means the long README that
described the mechanics until 2026-12-14; this reference replaced it, so those
notes record where the old text was wrong rather than a live disagreement.

Units: 1 tile = 1 m = 1000 sim units; 20 ticks = 1 s. Values are given in
metres and seconds first.

## Chapters
1. [World, time and the city map](01-world.md): the tick and its order, determinism, commands, snapshots and replays, map generation, roofs, railway, sight and fog.
2. [Agents, orders and stances](02-agents.md): builds and kit, every order, movement and paths, Covert / Engage / Pursue, cover, posts, squad link, pickups.
3. [Combat](03-combat.md): who is an enemy of whom, targets, line of fire, height and cover, hit chance, damage, weapons, ammo, suppression, wanted time from shooting.
4. [Gangs and awareness](04-gangs.md): gang squads, lookouts, guarded zones, the awareness meter, alerting, hunting, cooling, word between gangs, backup.
5. [Police and being wanted](05-police.md): reports and dispatch, wanted time and stars, recognition and how it wears off, who fights whom, cordons, leaving.
6. [Civilians, traffic, vehicles and trains](06-city.md): crowds, incidents, emergency services, traffic and driving, car damage, the railway and trains.
7. [Missions, setup, settings and controls](07-play.md): the mission and campaign ramp, Settings, Tuning presets, the testing ground, controls, camera, HUD, sound.
8. [Tunable index](08-tunables.md) (generated): every Tuning panel value with its built-in value.
9. [Open points](09-open-points.md): places where the code, the help text, the README and the decision log disagree, or behaviour looks unintended, waiting for a decision.

Licence: this rules book is CC BY-NC 4.0, not the engine's Apache-2.0 or the theme code's PolyForm Noncommercial (see LICENSE.md). It is part of the starter theme: a theme's rules book says how that theme plays.
