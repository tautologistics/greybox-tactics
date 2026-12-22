# Engine and game modes: the split

Chris, 2026-12-22: "let's do this now before we have more stuff that's built into the core engine. Is to really split out what is what belongs to each of the modes, and with it ... the documentation on game mechanics and rules are the canonical, and the code must follow what those documents declare. I think that can stay where it is, but there should also be a copy or a version of that specific to each mode." Later, not now: a third layer, so engine / mode (mechanics, gameplay) / theme (tuned values, skins, models, sound) (ideas.md).

## The line
- **Engine**: what can happen and how. The world and its state, the map and its making, walking and paths, line of fire, cover and hit chance, a shot, damage, grenades and blasts, vehicles moving, vision and fog, fixtures, the lasso's catch, saves and replays, rendering, camera, input plumbing, the HUD frame. Any mode may call it.
- **Mode**: who acts, when, and why. The order a step runs in, every AI decision, the player's mode-only commands, objectives and how a game is won or lost, the mode's own HUD. A mode calls the engine; the engine never calls a mode by name, only through the mode interface.
- **Theme**: values (unchanged for now). A theme names its mode (themes/<name>/content/game.ts GAME.mode).

## Mode interface
- Sim (src/sim/mode.ts): `registerMode({ id, start(world), step(world), command(world, cmd), hash(world, hasher) })`. `world.opts.mode` names it; `world.modeData` holds its state (saved and hashed through the mode). stepWorld applies due commands, then calls the mode's step. Commands the engine doesn't know (`t: 'mode'`) go to the mode.
- Client (src/client/clientMode.ts): `registerClientMode({ id, setup(), sync(), tap(x, z) (true if it took the tap), ticking(world) (may the world tick now) })`.
- Registration: src/modes/index.ts registers every mode; the app's entry points (src/sim/index.ts for the sim facade, src/client/main.ts) import it. No other engine file imports src/modes (test/engineBoundary.test.ts).

## Documents
- The rules book stays where it is (themes/<theme>/rules) and stays canonical for the engine and the values.
- Each mode has its own canonical rules: src/modes/<mode>/rules/README.md. The code of a mode follows its rules; a change to a mode's behaviour changes its rules in the same commit (as for the rules book).

## Where every sim file sits (2026-12-22)
- Engine: map, mapGen, mapPlan, mapLots, mapRaised, mapRoofs, mapEscapes, mapTerrain, path, vision, math, rng, theme, unit, worldState, spawning (createWorld), snapshot, commands, orders (engine commands), movement, formation, assign, cover, lineOfFire, smoke, fixtures, grenades (throws, blasts), fighting (shoot, damage; see below), lasso (the catch; see below), vehicle, driving, carTurn, carDamage, riding, transit, roadNetwork.
- Real-time mode, still in src/sim (phase 2 moves them to src/modes/realtime/sim): tick's step order (moved in phase 1), gangs, squad, police, civilians, tactics, awareness, emergency, mission, nerve, loadout's stances.
- Mixed files, policy to lift out in phase 2: fighting.ts (pickTarget, resolveCombat's fire-at-will are real-time; shoot and damage are engine), lasso.ts (subdueLook is real-time), lineOfFire.ts (isEnemy's police and gang recognition reads real-time awareness), grenades.ts and carDamage.ts and fighting.ts call real-time reactions directly (police heat, alerts, noises, incidents).
- Turn mode: src/modes/turns (moved in phase 1).

## Phases
1. (now) Mode interface and registry; the turn mode moved whole into src/modes/turns (sim, client, rules), its state off the engine's Unit and World into world.modeData; the real-time step order into src/modes/realtime/sim/step.ts; GAME.mode in themes; per-mode rules documents; a boundary test with an allow-list of the engine's remaining references to real-time code, which may only shrink.
2. Engine events instead of direct calls: shots, hits, blasts, noises and attacks reported through one engine event list (world.events this tick) that the mode reads in its step; the real-time reactions (police heat, alerts, incidents, crowd) move out of fighting, grenades and carDamage. Then gangs, squad, police, civilians, tactics, awareness, emergency, mission move to src/modes/realtime/sim, and their rules chapters get pointers from the mode's rules document.
3. Client: mission HUD, order groups, squad tactics buttons and the real-time HUD move to src/modes/realtime/client.
4. (later, Chris) Theme split into mode mechanics vs tuned values and skins.
