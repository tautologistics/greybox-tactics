# 1. World, time and the city map

This chapter covers the clock that drives the game (the tick and the exact order systems run in it), what a world is made of and how one is created, how the simulation stays deterministic (integer maths, seeded random streams, commands as the only input, hashes, snapshots and replays), how a city map is generated from a seed (streets, districts, lots, buildings, roofs, stairs, footbridges and the raised railway and expressway), and what the player's squad can see (sight and fog of war). Agent orders, combat, gangs, police, civilians, vehicles and missions are only pointed to here; other chapters own them.

Source: src/sim/tick.ts, src/sim/world.ts, src/sim/worldState.ts, src/sim/unit.ts, src/sim/spawning.ts, src/sim/math.ts, src/sim/rng.ts, src/sim/snapshot.ts, src/sim/commands.ts, src/sim/map.ts, src/sim/mapGen.ts, src/sim/mapPlan.ts, src/sim/mapLots.ts, src/sim/mapRoofs.ts, src/sim/mapRaised.ts, src/sim/roadNetwork.ts, src/sim/vision.ts, src/sim/awareness.ts (refreshVision), src/client/visibility.ts, src/client/loop.ts, src/client/worldSetup.ts, test/sim.test.ts.

## Units of measure

- Time is counted in ticks. One tick is 50 ms; there are 20 ticks per second (**hard-coded** `TICK_HZ` 20 and `TICK_MS` 50, src/sim/unit.ts).
- Positions and lengths are integer millimetres. The map is a grid of 1 m tiles (**hard-coded** `TILE` 1000 mm, src/sim/map.ts). A tile's index is `y * width + x`; tile x runs east, tile y runs south (north is minus y).
- Heights of map tiles, decks and roofs are whole decimetres (dm), stored one byte per tile, so the tallest possible height is 25.5 m.
- Facings and directions are integer vectors of length 1024 (**hard-coded** `ONE`, src/sim/math.ts). A zero vector normalises to "facing north" (0, -1024). A new unit faces north.
- Percentages are integers out of 100. Divisions truncate toward zero.

Code: src/sim/unit.ts (TICK_HZ, TICK_MS), src/sim/map.ts (TILE, tileOf, tileCenter), src/sim/math.ts (ONE, normalize, idiv).

## The tick: what happens each 1/20 s, in order

Each call to step the world advances exactly one tick. The systems always run in this order:

1. **Scheduled commands.** Any command in the world's queue whose tick is at or before the current tick is taken out of the queue (a command with no tick counts as tick 0), copied into the command log stamped with the current tick, and applied, in queue order. This is how replays and scripted scenarios feed orders in.
2. **Path budget reset.** The per-tick count of path searches is set back to 0 (after the commands, so a command issued live between ticks and the same command replayed from the queue see the same budget).
3. **Onlookers** (gawkers): bodies, burning cars and fresh wrecks draw a ring of onlookers.
4. **Each civilian thinks**, in unit list order.
5. **Police wanted level** (policeHeat): note who is wanted, drain wanted points once quiet, send extra squads.
6. **Police dispatch**: reports waiting for a squad are answered.
7. **Testing-ground hunting** (huntNearestAgents): sides told to hunt go after the nearest agent.
8. **Corrupt police** (joinCorruptAllies): officers and gang members who see the other side fighting the agents join in.
9. **Each living gang member thinks**, in unit list order.
10. **Cooling awareness** (coolHeat): gang and police awareness meters drain.
11. **Gang word** (gangWord): gangs that know the agents pass word to nearby squads.
12. **Each living police officer thinks**. This walks a copy of the list, because a police squad can leave the map during the loop.
13. **Each living agent thinks**, in unit list order.
14. **Arrive-together pacing**: each member of an arrive-together order re-paces to hit the group's target tick.
15. **Run-over permissions** (setRams): each driven car learns who its driver's stance lets it run over.
16. **Vehicles move** (stepVehicles).
17. **Train riders** are moved with their carriage and let off where they asked (after vehicles).
18. **Run-overs**: a squad car going fast enough hurts whoever its driver's stance lets it hit.
19. **Arrivals**: police and gang cars that reached the end of their run let their squads out.
20. **Car fires**: burning cars burn on, then blow up.
21. **Gang backup**: hunting gangs call a car of gang members now and then.
22. **Emergency services** (emsStep): calls in, fire engines and ambulances out, crews at work, home again.
23. **Movement**: every unit not riding a vehicle moves one tick along its path, then its level (ground or a roof id) is updated from the tile it now stands on (see "Walkable roofs, stairs and levels").
24. **Separation**: units push apart from each other.
25. **Wall push-out**: every unit not riding is pushed out of any wall on its own level.
26. **Progress check**: each unit's progress toward its goal is checked (stuck units re-path or give up).
27. **Combat** (resolveCombat): shooting and damage.
28. **Pick-ups**: agents pick up weapons and kit they were sent for and, with auto pick-up, any they walk over.
29. **Incidents**: expired incidents are dropped and, if incidents are on, a new random one may start (see below).
30. **Mission**: the mission state is advanced.
31. **Squad sight**: on every fourth tick (when the tick number is a multiple of 4, so 5 times a second) the squad's vision is recomputed and every incident is checked for being seen or heard (**hard-coded** `VISION_EVERY` 4, src/sim/tick.ts).
32. **The tick number goes up by one.**

Other per-tick budgets and timers defined in the tick file:

- Path searches: every path search by anyone counts against the tick's budget. A calm civilian starts a new wander only while fewer than 3 searches have been made this tick (**hard-coded** `CIV_PATHS_PER_TICK` 3, src/sim/tick.ts). A civilian's pending reaction route (running from danger, going to look) is searched only while fewer than 9 have been made (3 plus **hard-coded** `REACT_PATHS_PER_TICK` 6). Agents, gangs and police are not limited by it. The civilians chapter covers what happens to a civilian who misses out.
- Random incidents: when world option `opts.incidents` is on, one random event kind starts at a random walkable tile within (width/2 - 4) tiles of the map centre on every tick where tick mod 500 equals 150, so the first at 7.5 s and then every 25 s (**fixed** `INCIDENT_EVERY` 500, themes/starter/content/events.ts; the tick offset 150 is **fixed** `INCIDENT_FIRST`, themes/starter/content/events.ts). If 12 random tries find no walkable tile, none starts that time. The events themselves are in the civilians and events chapter.

Why: "A squad can leave the map mid-loop, so walk a copy" and "Reset after commands so live issue() and replayed commands see the same budget" (code comments, src/sim/tick.ts). Train riders are moved "after stepVehicles" so they ride with their carriage (decisions 2026-12-13, Train boarding). Run-over permissions are worked out each tick so the vehicle code needs no unit knowledge (decisions 2026-12-13, Cars: damage, run-overs).

Code: src/sim/tick.ts (stepWorld, CIV_PATHS_PER_TICK, REACT_PATHS_PER_TICK, INCIDENT_EVERY, VISION_EVERY), src/sim/civilians.ts (civilianThink, updateIncidents).

## How the game client drives the clock

The simulation knows nothing about real time; the client decides when to step it.

- The client keeps an accumulator of real time multiplied by the game speed and steps the world once for every 50 ms in it.
- Game speeds are 1/4x, 1/2x, 1x and 2x (**hard-coded** `SPEEDS`, src/client/stage.ts); the game starts at 1x.
- A frame's real time is capped at 0.1 s, and at most 8 ticks are run in one frame; if that limit is reached the rest of the accumulated time is thrown away, so a slow device runs the game slower rather than catching up.
- After each tick the client checks for contact (a new fight); if the "When a fight starts" setting pauses the game, stepping stops at once for that frame. That rule is in the agents and controls chapter.
- Paused, no ticks run, but orders can still be issued.
- Drawing is interpolated between the previous and the current tick's positions, so motion looks smooth at any frame rate.
- In the testing ground the player can step exactly one tick or half a second (10 ticks) at a time.

Code: src/client/loop.ts (runFrame, checkContact), src/client/stage.ts (SPEEDS), src/client/worldSetup.ts (rangeSteps).

## Determinism

The same world options and the same commands at the same ticks always give the same world, bit for bit.

Rules the simulation code keeps:

- All state is integers: millimetres, ticks, decimetres, percentages, facings scaled by 1024. Square roots are exact integer square roots (floor of the true root, corrected after the float estimate); division truncates toward zero; distances are floored.
- No sines, cosines, arctangents, powers, exponents or logarithms, because JavaScript engines may approximate them differently.
- No `Math.random`, clock or date reads.
- No DOM, window or rendering library in the simulation.

The purity rule is enforced by a test that reads every file in src/sim and themes/starter/content (with `//` comments stripped) and fails if any of these appear: `Math.random`, `Date.now`, `new Date`, `performance.now`, `Math.sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `atan2`, `exp`, `log`, `pow`, `cbrt`, `hypot`, the words `document` or `window`, or an import from `three`. `Math.sqrt` is allowed only because the integer square root corrects its result.

Random numbers come from seeded generators (xoshiro128**, four 32-bit words of state, seeded through a splitmix-style mixer; an all-zero state is forced to non-zero). A random integer in [0, n) is the next 32-bit output modulo n. Each stream is independent:

| Stream | Seeded from | Used for |
|---|---|---|
| World stream (`world.rng`) | the seed | everything random while the game runs and while units are placed: civilians, hostiles, combat rolls, incidents and so on |
| Traffic stream (`world.trng`) | seed XOR 0x07a4ff1c | traffic cars (where they start, their paint, their turns) |
| Map: lots and street fill | seed XOR 0x5eedc17e | which block is the civic square, every lot split and building, parks, plazas, the arcology's counters, container yards, market stalls, street clutter and parked cars |
| Map: districts | seed XOR 0x0d157c75 | district seeds and the jitter in district borders |
| Map: merges | seed XOR 0x3e9eb10c | merged blocks and parks |
| Map: market lanes | seed XOR 0x1a9e5a11 | which streets become market lanes |
| Map: landmarks | seed XOR 0x7a2c0b1d | where the arcology and container yard go |
| Map: roofs | seed XOR 0x700f5eed | which buildings get walkable roofs, and their stairs |
| Map: footbridges | seed XOR 0x0b71d6e5 | footbridges |
| Map: transit | seed XOR 0x07a1c0de | railway and expressway streets, and which platform side is built first |
| Map: roof bridges | seed XOR 0x5b71d6e7 | which roof bridges are built |

All of these are **hard-coded** `STREAM_SALTS` (src/sim/rng.ts): engine, they only keep the streams apart.

Some per-unit variation uses no random draw at all but an integer hash of ids and ticks (for example a civilian's choice to run an errand, the fuzzed spot of a heard-only event, and an enemy's reaction delay by unit id), so it never shifts the random streams.

Why: "Integer millimetres, 20 Hz fixed tick, seeded xoshiro128**, FNV-1a state hash, commands in and state out. The client only reads state and issues commands. Reason: replays, tests and desync checks now; a server can run the same sim for online play later." (decisions 2026-12-12, TypeScript deterministic sim). Separate streams exist so that adding one feature does not move the others: traffic "uses its own RNG stream so turning choices don't shift other sim randomness" (decisions 2026-12-13, Vehicles v1); merged blocks and parks use "own rng streams, so streets and roofs elsewhere are unchanged" (decisions 2026-12-13, City variety); roofs use their own stream "so street layouts don't change" (decisions 2026-12-13, Verticality). The mission "is placed after the hostile squads so it doesn't shift their RNG" (decisions 2026-12-12, Loot and weapon choice). Heard-only events carry "a fuzzed position (hash of the event id, no RNG draw)" (decisions 2026-12-12, Fog of war lives in the sim).

Code: src/sim/math.ts (isqrt, idiv, normalize, dist, clamp), src/sim/rng.ts (seedRng, nextU32, nextInt), test/sim.test.ts ("sim purity", "determinism").

## Commands: the only input

The player, the testing ground and tests change the world only by issuing commands. A command is plain data with a type (`move`, `loot`, `hold`, `stop`, `spawn`, `event`, `stance`, `pickup`, `attack`, `duty`, `enter`, `board`, `exit`, `place`, `posture`, `clear`) and an optional tick.

- Issued live, a command is stamped with the current tick, added to the world's log, and applied at once, before the next tick runs.
- Scheduled (in the world's queue), it is applied at the start of the first tick whose number is at or past its tick (step 1 of the tick), and logged then with the tick it actually ran on.
- Either way it ends up applied before the systems of that tick number run, so a live run and its replay match.
- Testing-ground placements (`place`), side postures (`posture`) and clearing (`clear`) are commands too, so they are logged and replayable. Reset in the testing ground rebuilds the same seed and issues the saved setup commands again, all at tick 0.
- What each command does is covered in the chapters that own it (orders, testing ground, vehicles).

Things that are not commands and so are not in the log: camera, selection and subgroups, the client's game speed and pausing, and edits in the Tuning panel.

Why: "The client never changes the world directly; it issues one of these, and the world logs it with its tick so a run can be replayed exactly." (code comment, src/sim/commands.ts). Testing-ground actions are commands "so they're logged and replayable" (decisions 2026-12-13, Testing ground).

Code: src/sim/commands.ts (Command types), src/sim/orders.ts (issue, applyCommand), src/sim/tick.ts (stepWorld, step 1), src/client/worldSetup.ts (rangeDo, newRange).

## World hash

A 32-bit FNV-1a hash over a fixed list of integers (each value taken as a signed 32-bit integer and fed as four bytes, lowest first), printed as 8 hex digits. It is used by tests, the command-line tool and replays to check that two runs match.

It covers: the tick; both random streams' state; every awareness ("heat") record; both side postures; wanted points and their timers; gang word timers and counts; gang backup counts and timers; every emergency call; every word-in-transit; every guarded zone; for each vehicle its id, position, facing, mode, heading, speed, route position and route length, riders, cell count, waiting counters, health, burning and wreck state, owner, role, group and unload state; for each unit a long list of fields (id, kind, position, facing, speed, path index and length, moving, idle, order, arrive-by tick, route legs in full, hold, pick-up list length, job and care fields, onlooker fields, mood, pending reaction, health, cooldown, target, focus, stance, alert, weapon, pick-up, every carried weapon with its rounds, reloading, wanted, level, post flag, build, pace, suppression, location order fields, burst guard, ride, board and rail fields); the squad-hurt tick; every dropped weapon (id, weapon, ammo, position); every police squad (group, until, leaving); every dispatch; the mission (target, extraction point, state, end tick); every incident (id, kind, position, seen, heard); and the number of explored tiles.

It does not cover: the map (it is rebuilt from the seed), the world options, the command log and queue, recent shots (kept only for drawing), diagnostic counters, which tiles are visible now or exactly which are explored, and many unit fields such as the path's waypoints, the goal point, last known enemy position, hurt tick, chasing, cover, top speed, maximum health, post point and radius. Tuning panel values are not part of it either.

Why: the hash exists for "replays, tests and desync checks" (decisions 2026-12-12). Tuning values "are stored as the raw ... A replay records them as `tuning`, but the sim hash does not include them: replaying with different values diverges." (decisions 2026-12-13, Tuning panel edits the content tables live).

Code: src/sim/snapshot.ts (hashWorld), src/sim/math.ts (Hasher).

## The theme

The engine holds no design values of its own. Every number, table and name it plays with (weapons, unit types, stances, agent builds, crowds, cars, timings) comes from one theme, loaded when the game is built. The starter theme (themes/starter) is the default; `THEME=<name or folder>` at build time loads another. A theme must export the same modules and names as the starter. A new tunable or table value is added to the starter theme in the same change.

A theme's stamp is its id, its version and a hash of all its values. The hash is a 32-bit FNV-1a over the theme's content as JSON, worked out at the moment it is taken, so it includes any Tuning panel changes made since start.

Why (decisions.md, 2026-12-15 "Starter theme is the default; the engine has no values of its own"): Chris: "The current set of... parameters... can be used as a starter theme. And the starter becomes the default, because obviously a theme has to be loaded for the engine to have anything to do. Having defaults or placeholders baked directly into the engine, I don't know that makes sense." and "any new parameters that we do introduce, we'll also make sure we need to mirror them into the starter theme so that they're complete."

Code: themes/starter/index.ts (THEME), src/sim/theme.ts (themeStamp, checkThemeStamp), package.json ("imports": `#theme/*`), tools/build.mjs (THEME).

## Snapshots and restore

A snapshot is a JSON copy of the world's state that can be restored later and run on identically.

Saved: the world options, tick, world random stream, all units, incidents, id counters, explored and visible tiles (packed 32 per number), squad-hurt tick, dropped weapons, police squads and dispatches, group counters, the mission, the command log and queue, vehicles, the traffic stream, awareness records, zones, wanted state, gang word, gang backup, postures and emergency calls.

Saved too: the theme's stamp (see "The theme").

Not saved, because they are rebuilt: the map (regenerated from the seed, size and railway option, which gives the same city), recent shots and diagnostic counters (start empty), and the vision version number (starts at 0).

On restore:

1. A snapshot with a theme stamp is refused (an error) if the stamp's theme id differs from the loaded theme's, or if its hash differs (the same theme with different values, for example other Tuning changes). A snapshot from before themes has no stamp and is let through.
2. The map is generated again from `opts.seed`, `opts.size` (128 if missing) and `opts.rail` (off if missing).
3. Fields missing from older saves get their default values, for every unit field, world field and world option (for example police on/off, dispatch on, mission off, level 0, traffic 0, arrivals and emergency services off, hideouts 0, auto pick-up on, size 128).
4. Parked cars: the fresh map has the generated parked cars stamped into it. If the snapshot has vehicles, those generated cars are lifted out of the map, the saved vehicles replace them, and every saved car that is parked is stamped back in where it now stands. A snapshot with no vehicles keeps the freshly generated parked cars.
5. Explored and visible tiles are unpacked. If the snapshot has none, the squad's sight is recomputed once from the tiles of every agent (living or not), from ground level and with the plain 28-tile radius.

A test runs a world for 300 ticks, snapshots and restores it, checks the hashes match, then runs both on for 500 ticks and checks again.

The client has no save or load of snapshots; they are used by tests and tools.

Code: src/sim/snapshot.ts (snapshot, restore), src/sim/theme.ts (checkThemeStamp), src/sim/vision.ts (packBits, unpackBits), test/sim.test.ts ("snapshot and restore mid-run continues identically").

## Replays

A replay is the theme's stamp, the world options, the number of ticks run, a copy of the command log, and the world hash at the end.

- A replay whose stamp names another theme, or the same theme with different values, is refused before it runs, the same way as a snapshot. A replay from before themes has no stamp and runs as before.

- Running a replay creates a new world from the options, puts the logged commands in the queue, and steps until the tick count is reached. Each command is applied at the start of its own tick (see "Commands").
- A test checks that a replay of a scripted 1000-tick run (moves, a queued waypoint, events, stance changes and an attack order with gangs, police and a mission) gives the recorded hash, and that two identical runs give the same hash while a different seed gives a different one.
- In the game, Settings > "Copy replay" copies the replay as text to the clipboard. If any Tuning panel values differ from their defaults, they are added under `tuning`.
- The command-line tool (`tools/sim-cli.ts replay <file>`) first puts the replay's `tuning` values in force (any value it doesn't list goes back to its default), then re-runs it and reports MATCH or DESYNC against the recorded hash. (Since 2026-12-16; before, it ignored them and refused a tuned replay.)
- The theme's stamp is worked out from its values with every object's keys in sorted order, so the same values give the same stamp in the browser, in Node and in the tests. (Before 2026-12-16 the order of a module's exports differed between them, so a replay copied in the browser could be refused by the command-line tool even with no tuning. Saves and replays from before then are refused once.)

Still a limit: a replay records the Tuning values in force when it was copied, not when each was changed during the run. A run whose Tuning was changed part way plays back with the last values from the start, so it reports DESYNC. Changing Tuning and then starting a new city (or resetting the testing ground) gives a run that plays back exactly. Why left as it is (2026-12-16): Chris, "I don't know that there is necessarily a good fix for replays after tuning changes, unless there's like a straightforward fix. We just have to I guess deal with it or account for it."

Why: "A replay is the seed plus every order with its tick. The sim is deterministic, so the same replay plays out identically." (in-game help, src/client/index.html). City size stayed a world option with a sim default of 128 m "so old replays match" (decisions 2026-12-12, Bigger default city and sight). Map generation changes make old replays play on a different city (decisions 2026-12-12, Cover model: "replays from before this commit play on a different city").

Code: src/sim/snapshot.ts (makeReplay, runReplay), src/sim/theme.ts (themeStamp, sortedJson), src/client/settingsSheet.ts (replay button), src/client/tuning.ts (changes, applyChanges), tools/sim-cli.ts.

## World state

A world holds, as plain data so it can be hashed and saved:

- the options it was created with and its map;
- the tick and the two random streams;
- the unit list, in increasing id order, with the next unit id;
- incidents, recent shots (for drawing only), dropped weapons;
- the squad's vision (visible now, explored ever);
- police squads, dispatches waiting, wanted points and timers;
- gang awareness records, guarded zones, word passing between gangs, gang backup counters;
- vehicles (parked, traffic, cars the squad drives, police, gang and emergency cars) with the next vehicle id;
- emergency calls;
- the mission (or none);
- the command log and the queue of scheduled commands;
- the two side postures for the testing ground (gangs, police), both "Normal" (1) by default;
- diagnostic counters (path searches this tick and in total), not hashed.

Group numbers: the hostile squads placed at creation are groups 1, 2, 3 and so on; gang backup squads start at group 901 (900 is the mission's target and guards); police squads start at group 1000. Several systems tell gangs from police by whether the group is below 1000.

Code: src/sim/worldState.ts (World, WorldOptions, POSTURES), src/sim/spawning.ts (createWorld).

## Units

Every person in the city is a unit of one of four kinds:

| Kind | Body radius | Base speed | Starting health |
|---|---|---|---|
| Agent (player's squad) | 0.35 m | 4.4 m/s (220 mm/tick) | from the agent unit type and build (see the agents chapter) |
| Civilian | 0.30 m | walks 1.4 m/s (70), runs 3.8 m/s (190) | 300 |
| Gang member (hostile) | 0.35 m | 4.4 m/s | from the gang unit type |
| Police officer | 0.35 m | 4.4 m/s | from the police unit type |

Radius and base speed are **fixed** (`AGENT_RADIUS`, `CIV_RADIUS`, `AGENT_SPEED`, `CIV_SPEED`, `CIV_RUN` in themes/starter/content/movement.ts); civilian health is **fixed** (300, `CIV_HABITS.hp` in themes/starter/content/crowd.ts). The 0.35 m radius and 4.4 m/s apply to every non-civilian kind. Actual moving speed is then set by stance, build, load, patrol pace and so on; those rules are in the agents, gangs and police chapters. Gang members and civilians both read row 1 of the unit-type table for type values; agents read row 0 and police row 2.

- Ids start at 1 and only go up; an id is never reused.
- Health 0 means down. Fallen units stay in the list as bodies.
- Units are taken out of the list only when living police leave the map, when emergency crews go home, and when the testing ground's Clear removes a kind.
- A unit stands on a level: 0 for the ground, otherwise the id of a roof, footbridge or station platform (see "Walkable roofs, stairs and levels").
- A unit riding a car has `ride` set to the car's id; a unit on a train has `ride` set to minus (track + 1). Riders skip movement, separation and wall push-out.

Looking a unit up by id first tries the list position id - 1 (true while no unit has been removed), then a binary search over the sorted ids.

Code: src/sim/unit.ts (Unit, kinds, moods, duties, typeOf), src/sim/spawning.ts (makeUnit, addUnit, unitById).

## Creating a world

A world is created from a set of options. Missing options take the sim's defaults; some are clamped:

| World option | Sim default | Limits | Game client sends | Testing ground sends |
|---|---|---|---|---|
| `opts.seed` | (required) | taken as an unsigned 32-bit number | Settings > City seed | the current seed |
| `opts.size` (city width and height, m) | 128 | 64 to 512 | Settings > City size | 80 |
| `opts.agents` | 4 | replaced by the squad's size when a squad is given | (squad) | (squad) |
| `opts.squad` | none | entries with an unknown build dropped; at most 12 | Settings squad | Settings squad |
| `opts.civilians` | 30 | | Settings > Civilians | 0 |
| `opts.incidents` | on | | Settings > Alerts | off |
| `opts.hostiles` (gang members, in squads of four) | 0 | 0 to 32 | Settings > Hostiles | 0 |
| `opts.police` | off | | Settings > Police | on |
| `opts.dispatch` | on | | (default) | off |
| `opts.rail` | off | | (default) | on |
| `opts.mission` | off | | Settings > Mission | off |
| `opts.level` | 0 | 0 to 99, whole numbers | Settings > Mission number | Settings > Mission number |
| `opts.lookouts` | off | | Settings > Rooftop lookouts | off |
| `opts.hideouts` | 0 | 0 to 8 | Settings > Gang hideouts | 0 |
| `opts.traffic` (cars) | 0 | 0 to 200 | from Settings > Traffic and city size | 0 |
| `opts.arrivals` | off | | Settings > Police and gang backup drive in by car | off |
| `opts.ems` | off | | Settings > Fire engines and ambulances | off |
| `opts.corrupt` | off | | Settings > Corrupt police | Settings > Corrupt police |
| `opts.autoPickup` | on | | Settings > Pick up guns by walking over them | same |

The settings behind the client's values are: **setting** "Settings > City seed" (`settings.seed`, default 1; "New random city" picks a random seed from 1 to 999998); **setting** "Settings > City size" (`settings.mapSize`, default 192, choices 128, 192, 256); **setting** "Settings > Civilians" (`settings.civs`, default 60); **setting** "Settings > Alerts" (`settings.incidents`, default on); **setting** "Settings > Hostiles" (`settings.hostiles`, default 8). The rest belong to other chapters. The testing ground's own values (80 m, rail on, dispatch off and so on) are **world option** values set only by the testing ground.

Creation runs in this order (the order matters for the random streams):

1. The options are filled in and clamped.
2. The map is generated from the seed, size and railway option (see "Map generation").
3. The world stream is seeded from the seed; the traffic stream from the seed XOR 0x07a4ff1c.
4. Parked cars generated with the map become vehicles; then, if traffic is above 0, that many traffic cars are placed using the traffic stream (vehicles chapter).
5. Agents are placed in a tight block at the spawn crossing: four to a row, 1 m apart, columns 1.5 m and 0.5 m either side of the spawn tile's centre, rows from 0.5 m north of it going south. A position on a blocked tile moves to the centre of the nearest walkable tile. Each agent gets its unit type's weapon, then its build and kit if the squad gives one.
6. Civilians: for each, up to 12 random tiles are tried in a square around the spawn tile (50 tiles each way on a city of 128 m or less, otherwise half the city size less 4); the first walkable one gets the civilian at its centre. If all 12 are blocked, that civilian is not created, so a city can have fewer than asked. Each starts with a random 0 to 59 ticks before it first wanders.
7. Hostile squads (if any) are placed at road crossings (see below).
8. The mission is set up if asked (missions chapter).
9. Guarded zones are made (gangs chapter).
10. Rooftop lookouts are posted if asked (gangs chapter; summary below).
11. The squad's sight is computed once, so the first frame already shows what the agents see.

Hostile squad placement: every road crossing whose centre tile is still road (a crossing a park swallowed is not) and that is at least 45 m (in whole tiles) from the spawn tile is a candidate. A random candidate is taken (and removed) for each squad of four. The four members stand at the corners of a 1.8 m square round the crossing's centre tile (0.9 m out each way). Groups are numbered from 1. Each member waits a random 2 to 12 s (40 to 239 ticks) before first moving. If candidates run out, no more squads are placed. Distances, offsets and waits are **fixed** `GANG_HABITS` (themes/starter/content/combat.ts).

Rooftop lookouts (placement only): for every second hostile group in group order (**tunable** `LOOKOUT.every`, Tuning > Gangs > Lookouts > "One lookout per this many squads", next city), the nearest walkable building roof (not a footbridge or platform, not already used, at least 4 m tall, **tunable** `LOOKOUT.minHeight`, Tuning > Gangs > Lookouts > "Lowest roof used") within 28 tiles in each direction (**tunable** `LOOKOUT.reach`, Tuning > Gangs > Lookouts > "Roof search radius") of the group's first member gets one lookout, standing on that roof tile, facing the group's start. Ties go to the first tile in row order. What lookouts do is in the gangs chapter.

Code: src/sim/spawning.ts (createWorld, addUnit, randomWalkableTile, spawnHostiles, postLookouts, crossings), src/client/worldSetup.ts (newWorld, newRange), src/client/settings.ts (DEFAULTS).

## The map grid

The map is a square grid of 1 m tiles, as wide and tall as the city size. Each tile has:

- **blocked**: 1 if nobody can stand there on the ground.
- **height** in decimetres, for blocked tiles.
- **low**: a blocked tile more than 0.6 m and at most 1.6 m tall is a low obstacle (crates, parked cars, low walls, hedges, ponds, stalls, benches). It blocks walking but not sight; it blocks fire only when the shot passes below its top and it is more than 2 tiles from both ends (chapter 3, Line of fire), and it gives half cover (**fixed** `LOW_MAX` 16 dm, themes/starter/content/world.ts; the 0.6 m floor is **fixed** `CITY_HEIGHTS.lowFrom` 6 dm, themes/starter/content/world.ts, used in src/sim/mapGen.ts markLow).
- **opaque**: blocked and not low. Opaque tiles stop sight and fire. Note that rubble (0.6 m, see "Outer wall, spawn and connectivity") is not low, so it is opaque.
- **ground** in decimetres: 0, except on the raised quarter, its ramps and its public stairs (The raised quarter). A blocked tile's height, and a roof's, is measured from its own ground for walking past it, and its top for sight and fire is ground plus height.
- Optional layers: walkable roof id, stair landing id, raised deck flag, park flag, closed-street flag; plus per-block districts, landmarks, parked-car rectangles, and the railway and expressway lines.

Heights used by generation (all **fixed** `CITY_HEIGHTS` in themes/starter/content/world.ts, except building heights in `LOTS` and the parked car's `CAR_HEIGHT`; the last column names the function that uses each):

| What | Height | Low? | Where |
|---|---|---|---|
| Outer city wall | 4 m | no | mapGen.ts generateMap |
| Rubble (cut-off pockets) | 0.6 m | no (opaque) | mapGen.ts enforceConnectivity |
| Downtown buildings | 8 to 25 m | no | mapLots.ts LOTS |
| Downtown podium under a tower | 4 to 6 m | no | mapLots.ts building |
| Housing buildings | 5 to 14 m | no | mapLots.ts LOTS |
| Market buildings | 3 to 9 m | no | mapLots.ts LOTS |
| Industrial buildings | 4 to 10 m | no | mapLots.ts LOTS |
| Industrial yard fence crates | 1.2 m | yes | mapLots.ts buildYard |
| Industrial yard stacks | 1.2 m or 2.6 m | 1.2 m yes, 2.6 m no | mapLots.ts buildYard |
| Park pond | 0.7 m | yes | mapLots.ts buildPark |
| Park trees | 4.5 to 7.4 m | no | mapLots.ts buildPark |
| Park hedges and benches | 1.0 m | yes | mapLots.ts buildPark |
| Brush on the raised quarter's park grass | 0.9 m | yes | mapTerrain.ts raiseQuarter |
| Civic square pillars | 4 m | no | mapLots.ts buildPlaza |
| Civic square low walls | 1.0 m | yes | mapLots.ts buildPlaza |
| Civic square monument | 14 m | no | mapLots.ts buildPlaza |
| Arcology walls and columns | 25 m | no | mapLots.ts arcology |
| Arcology counters | 1.1 m | yes | mapLots.ts arcology |
| Shipping containers | 2.6 m (one high) or 5.2 m (two high, 1 in 3) | no | mapLots.ts containerYard |
| Market stalls | 1.2 m | yes | mapLots.ts marketLane |
| Street crates | 1.0 m | yes | mapLots.ts clutter |
| Parked cars | 1.5 m | yes | map.ts CAR_HEIGHT |
| Sidewalk furniture | 0.9 m | yes | mapLots.ts clutter |
| Footbridge deck and stair heads | at most 5 m | no | mapRaised.ts WALK_HEIGHT |
| Railway deck, station platforms, railway pillars | 6 m | no | mapRaised.ts RAIL_HEIGHT |
| Expressway deck and pillars | 9 m | no | mapRaised.ts SKYWAY_HEIGHT |

Code: src/sim/map.ts (GameMap, isBlocked, isOpaque, LOW_MAX, CAR_HEIGHT), src/sim/mapGen.ts (markLow).

## Streets, blocks and the road layout

- The city is a lattice of streets. A street is 6 tiles wide and one starts every 26 tiles in both directions (**hard-coded** `ROAD_WIDTH` 6 and `ROAD_PERIOD` 26, src/sim/map.ts). A tile is street if its x mod 26 or its y mod 26 is less than 6, unless the street there has been closed (see merged blocks, parks and market lanes).
- The first street on each axis is at 0, so the outer wall covers its first row. The far edges usually have no street, because the city size need not be a multiple of 26.
- A city block is the square between streets. Its lot starts one tile in from the street on each side (a 1-tile sidewalk) and is at most 18 by 18 tiles. A lot is also kept 2 tiles in from the city's far edges. A block whose lot would be under 6 tiles wide or tall is left as open ground.
- Blocks are numbered by the crossing at their top-left corner: block (i, j) has its corner crossing at tile (26i, 26j). The city has ceil(size / 26) blocks across and down.
- Across a street, measured from its first tile: tiles 0 and 1 are the curb (where cars park), tiles 2 and 3 the near lane (southbound on north-south streets, westbound on east-west ones), tiles 4 and 5 the far lane (northbound or eastbound). Lane centres are 3 m and 5 m from the street's first edge; the line between the lanes is at 4 m.
- Crossings (where two streets meet) are the nodes of the road graph cars drive on. There are as many crossing columns as fit with their whole 6-tile street inside the outer wall. A crossing whose centre is no longer road (a park took it) is gone from the graph, and a stretch of street whose midpoint is closed is not a link.

How cars use this is in the vehicles chapter.

Why: "The 26 m street lattice stays (traffic, transit, police posts and hideouts are built on it); the variety comes from inside it." (decisions 2026-12-13, Richer maps). Curb parking only "so crossings stay clear for traffic" (decisions 2026-12-13, Vehicles v1).

Code: src/sim/map.ts (isRoad, ROAD_PERIOD, ROAD_WIDTH), src/sim/mapGen.ts (generateMap), src/sim/roadNetwork.ts (roadNodes, laneCentre, ROAD_MIDDLE_MM, hasNode, linkOpen).

## Map generation: the steps in order

The same seed and size (and railway option) always make the same city.

1. Empty grid; the lots-and-street-fill stream is seeded.
2. The spawn crossing is chosen: the crossing nearest the centre, at 26 times floor(half the size / 26) on each axis.
3. Districts are planned for every block.
4. Merged blocks and parks are planned, and the streets between them closed.
5. Market lanes are planned and their streets closed.
6. The arcology's block and the container yard's block are chosen.
7. Every block that is not part of a merge is filled, in row order (top row first, left to right): the arcology block gets the arcology, the yard block the container yard, the first block that is either the spawn crossing's block or wins a 1 in 9 roll gets the civic square, and every other block is split into lots by its district.
8. Every merge is filled: a park, the container yard (if the yard was put on a long block), or a long block split into lots by the district of its top-left block.
9. Market stalls are set along each market lane.
10. Street clutter, parked cars and sidewalk furniture are placed.
11. The outer wall is built (1 tile wide, 4 m).
12. A 5 by 5 tile area round the spawn tile (the centre of the spawn crossing) is cleared.
12a. On a city at least 192 m across, one corner is raised, with its ramps, public stairs and brush (The raised quarter).
13. Connectivity is enforced (cut-off open ground becomes rubble; ground more than a step higher or lower than the next tile is not walked onto).
14. Parked cars that were cut by the spawn clearing or the wall are dropped from the parked-car list (a car stays only if every one of its tiles is still blocked at car height).
15. Low obstacles are marked.
16. Walkable roofs and their stairs are chosen.
17. The raised railway and expressway (with stations and pillars), then footbridges, are added.
18. Each layer tile's floor height is filled in, then roof bridges are added (see Roof bridges).

Unclear from the code: the comment at the top of mapGen.ts says "every step draws from its own seeded random stream; adding a step never moves the others". That holds for districts, merges, market lanes, landmarks, roofs, footbridges and transit, but steps 7 to 10 (lots, the civic square, parks, yards, stalls, clutter) all share one stream, so a change to any of them moves the rest.

Code: src/sim/mapGen.ts (generateMap, enforceConnectivity, markLow).

## Districts

Every block belongs to one of four districts: Downtown, Housing blocks, Market, Industrial.

1. The number of district seeds is the number of blocks divided by 7, rounded, kept between 2 and 8 (**fixed** `DISTRICT_BLOCKS` 7 and `DISTRICT_MAX` 8, themes/starter/content/world.ts).
2. Seed 0 is Downtown, at the spawn crossing's block (the block south-east of the spawn crossing).
3. The other seeds take kinds in this order: Industrial, Market, Housing, Housing, Industrial, Market, Housing. Each is put on a random block, retried up to 20 times to be at least 2 blocks (counting across plus down) from Downtown's seed; after 20 failed tries the last pick stands.
4. Each block takes the seed with the lowest score: 4 times the squared block distance, plus a random 0 to 3, plus 3 if the seed is Downtown. Ties go to the earlier seed. The jitter makes borders ragged; the extra 3 keeps Downtown compact.

So a 64 m or 80 m city (9 or 16 blocks, 2 seeds) has only Downtown and Industrial. Cities of 128 m and up got all four districts in every one of 40 seeds tried per size.

How each district builds its lots is under "Lots and buildings".

Why: "Districts per block ... Downtown at the centre crossing's block, then Industrial, Market and Housing seeds (one per DISTRICT_BLOCKS 7 blocks, 2 to 8), nearest seed with a little jitter so edges are ragged; own random stream." (decisions 2026-12-13, Richer maps).

Code: src/sim/mapPlan.ts (planDistricts), src/sim/map.ts (districtAt, DISTRICTS).

## Merged blocks and parks

Some neighbouring blocks join into one big lot, closing the street between them.

- Never merged: the four blocks round the spawn crossing, and the last block column and row (which the wall cuts).
- Once a merge is placed, it and all eight blocks round it are taken, so two merges never touch.
- **Parks** come first: a city of 16 or more blocks gets floor(blocks / 30) parks, at least 1 (**fixed** `PARK_EVERY` 30, themes/starter/content/world.ts). Each is a 2 by 2 square of blocks. Up to 400 random tries; a spot whose top-left block is not Housing is accepted only 1 time in 3. Because the four spawn blocks and the edge row and column are excluded, a 128 m city (5 by 5 blocks) has no room for one, so in practice parks appear from 192 m up.
- **Long blocks** next: floor(blocks x 12 / 100) of them, at least 1 on a city of 9 or more blocks (**fixed** `MERGE_PCT` 12, themes/starter/content/world.ts). Each joins two blocks side by side or one above the other (1 in 2 each way). Up to 800 random tries; by the top-left block's district, Industrial is always accepted, Market only 1 time in 4, the others 1 time in 2.
- The closed street: for two blocks side by side, the stretch of the north-south street between them (not the crossings at either end); for two above each other, the east-west stretch. A park closes both and the crossing in its middle.
- A long block is split into lots like any block (by its top-left block's district), across what was the street. A park gets lawns (park flag on every tile), two 4-tile-wide paths through its middle left clear, a pond of 5 to 9 by 4 to 7 tiles with rounded corners in one quarter, one tree per 45 square metres (random spots, skipped on paths or taken tiles), and 3 to 5 hedges 3 to 7 tiles long. All park sizes and counts are **fixed** `CITY_RECIPES.park`, themes/starter/content/world.ts (used in src/sim/mapLots.ts, buildPark).

Why: Chris asked for a city that is "not a perfect sterile grid". Merges "skip the spawn crossing's blocks and the last row/column, and never touch each other, so every open street stays connected" (decisions 2026-12-13, City variety). "Parks prefer housing, long blocks prefer industry and avoid the market." (decisions 2026-12-13, Richer maps).

Code: src/sim/mapPlan.ts (planMerges, MERGE_PCT, PARK_EVERY), src/sim/mapGen.ts (generateMap), src/sim/mapLots.ts (buildPark).

## Market lanes

A stretch of street between two Market blocks can be closed to traffic and lined with stalls.

- Candidates: every street stretch between two side-by-side (or one-above-the-other) Market blocks that are not part of a merge.
- The number wanted is floor(Market blocks / 4), at least 1 if there are 2 or more Market blocks (**fixed** `MARKET_LANE_BLOCKS` 4, themes/starter/content/world.ts).
- Candidates are drawn at random and rejected if: the street is the last one on its axis; either end is the spawn crossing; the stretch is already closed; or either end crossing has fewer than 3 open streets now (so after closing, both keep at least 2).
- A lane keeps its 20-tile length between the crossings. Stalls (1.2 m, low) stand in two rows at tiles 1 and 4 across the 6-tile street, leaving a 2-tile aisle down the middle and a tile at each side; each stall is 1 or 2 tiles long, placed 3 times in 4, with a 1 or 2 tile gap after it; the first and last tiles of the lane are always left open. Stall lengths, the 3 in 4 and the gaps are **fixed** `CITY_RECIPES.stalls`, themes/starter/content/world.ts.
- The first lane is the night market landmark.

Code: src/sim/mapPlan.ts (planLanes), src/sim/mapLots.ts (marketLane).

## Landmarks

At most one of each per city. Each records the tiles it covers.

- **Civic square**: one block (any district) becomes an open square. Blocks are filled in row order, and the first block that is the spawn crossing's own block, or wins a 1 in 9 roll, gets it. Inside: 4 m pillars on a 5-tile grid starting 3 tiles in (each placed 2 times in 3), 2 or 3 low walls (1 m, 4 to 8 tiles long), and a 2 by 2 monument 14 m tall in a cleared 4 by 4 centre (**fixed** `CITY_RECIPES.plaza`, themes/starter/content/world.ts).
- **Arcology** (cities of 25 blocks or more, **fixed** `LANDMARK_BLOCKS` 25, themes/starter/content/world.ts): on the Downtown block nearest the spawn crossing's block (squared block distance plus a random 0 or 1), not on the edge, not merged and not the spawn crossing's own block. It fills the whole lot: 25 m outer walls, a hollow hall inside with 25 m columns every 4 tiles from 4 tiles in, 3 to 5 counters (1.1 m, 2 to 4 tiles long), and a door 2 wide and 2 deep in the middle of each wall (**fixed** `CITY_RECIPES.arcology`, themes/starter/content/world.ts).
- **Container yard** (25 blocks or more): on a random Industrial long block if there is one, otherwise on a random Industrial block that is not on the edge, not merged and not the spawn crossing's block. Rows of shipping containers along the yard's longer side: rows 2 tiles deep with 2-tile lanes between (a row every 4 tiles), each container 5 tiles long, 2.6 m (or 5.2 m, 1 in 3), with a 1-tile gap after it (3 tiles, 1 in 3), and a 1-tile margin round the yard (**fixed** `CITY_RECIPES.containers`, themes/starter/content/world.ts).
- **Night market**: the first market lane, if there is one.

Measured over 20 seeds each: cities of 64 m and 80 m get only the civic square; 128 m cities always got a civic square and an arcology, a container yard in 19 of 20 and a night market in 8 of 20; 192 m and 256 m cities got a civic square, yard and night market in every seed and an arcology in all but one. The civic square landed on the spawn crossing's block in 20 of 40 seeds at 128 m, 9 of 40 at 192 m and 0 of 40 at 256 m, because a block scanned earlier usually wins the 1 in 9 roll first.

Unclear from the code: the code comment in generateMap calls the spawn crossing's block "the plaza block", and the decision log says landmarks are "one of each, the last three on cities of LANDMARK_BLOCKS 25+". In the code the civic square is usually not central on bigger cities, and a 128 m city often gets no night market (and occasionally no container yard).

Why: from decisions 2026-12-13, Richer maps: "civic square (the plaza, plus a 14 m monument), arcology (hollow 25 m tower on the downtown block nearest the centre, columned hall, counters, four doors), container yard (an industrial long block if any, else a block), night market (the first lane)."

Code: src/sim/mapPlan.ts (planSpecials, LANDMARK_BLOCKS), src/sim/mapGen.ts (generateMap), src/sim/mapLots.ts (buildPlaza, arcology, containerYard, marketLane), src/sim/map.ts (landmarkAt, LANDMARKS).

## Lots and buildings

Each ordinary block (or long block) is cut into lots by repeated splits, and each lot gets one building, by district. The district table (all **fixed** `LOTS`, themes/starter/content/world.ts):

| District | Deepest split | Split a side at least | Alley widths (picked at random) | Building height | Hollow chance (big buildings) | Corner-cut chance |
|---|---|---|---|---|---|---|
| Downtown | 2 | 12 tiles | 2, 2 or 3 | 8 to 25 m | 1 in 6 | 1 in 6 |
| Housing | 3 | 10 tiles | 0, 2 or 2 | 5 to 14 m | 3 in 6 | 2 in 6 |
| Market | 4 | 8 tiles | 1, 1 or 2 | 3 to 9 m | 1 in 6 | 3 in 6 |
| Industrial | 2 | 12 tiles | 3, 3 or 4 | 4 to 10 m | 4 in 6 | none |

Splitting a lot:

1. It becomes one building if it is at the deepest split, if neither side reaches the split size, or (from the second split down) on a 1 in 2 roll.
2. Otherwise an alley width is picked. The longer side is cut (the width when it can be split and is at least the height, or when the height cannot be split). The cut leaves at least half the split size on the first side; the alley runs between the two halves, and each half is split again one level deeper.
3. A Housing alley of 0 leaves two buildings touching.

Making a building on a lot:

1. Industrial lots at least 8 by 8: 1 in 3 is an open yard instead of a building: crates (1.2 m) along each edge tile 2 times in 3, and 1 + area/32 stacks of 1 to 2 by 1 to 2 tiles inside, 1.2 m or 2.6 m (**fixed** `CITY_RECIPES.yard`, themes/starter/content/world.ts).
2. A height is drawn from the district's range.
3. Downtown lots at least 8 by 8: 1 in 2 (**fixed** `CITY_RECIPES.downtown.podiumOneIn`) is a tower on a podium: the whole lot at 4 to 6 m, and a tower at the drawn height set 2 tiles in from each edge. Nothing more is done to it.
4. Otherwise the whole lot is filled at the drawn height.
5. Lots at least 9 by 9 may be hollow (district chance): the inside is cleared, leaving a 1-tile wall, with a single 2-tile door in the middle of a random side. Industrial hollow buildings get columns every 4 tiles from 3 tiles in; other hollow buildings at least 11 by 11 get one column in the middle.
6. A building that is not hollow and is at least 6 by 6 may lose a corner (district chance): a random corner of 2 to half the width by 2 to half the height is cleared, making an L-shape and a nook on the street.

Why: "Lots by district ...: split depth, split size, alley widths, height range, hollow and corner-notch chances; downtown towers on podiums, industrial sheds with column rows and open crate yards, market lots small with 1 m alleys." (decisions 2026-12-13, Richer maps). Hollow buildings exist as "interiors to path through" (code comment, src/sim/mapLots.ts, building).

Code: src/sim/mapLots.ts (LOTS, splitLot, building, buildYard, fillArea, clearArea).

## Street clutter, parked cars and sidewalk furniture

- **Curb items**: floor(width x height / 220) random tiles are tried. A try counts only on an open street tile that is not in a crossing. 1 in 4 is a crate (1 tile, 1.0 m) on curb tile 0 or 1; otherwise a parked car, 2 by 4 tiles on a north-south street or 4 by 2 on an east-west one, on curb tiles 0 and 1. Every tile must be open street, not inside a crossing's rows or columns, and not in the map's first row or column, or the try is skipped. Parked cars are recorded for the vehicle system (vehicles chapter).
- **Sidewalk furniture** (planters, bins, barriers): floor(width x height / 140) random tiles are tried. A try counts only on an open, non-street tile on the sidewalk row right next to a street; it is 1 or 2 tiles long, along the wall, and every tile must have a blocked tile directly behind it on the side away from the street, so furniture never stands in front of an alley or a door. Height 0.9 m.

All counts and sizes are **fixed** `CITY_RECIPES.clutter`, themes/starter/content/world.ts (used in src/sim/mapLots.ts, clutter).

Why: sidewalk furniture was added for cover; "In probes about a quarter of shots now land against a covered target, up from 2% before leaning and the extra sidewalk furniture." (decisions 2026-12-12, Cover model).

Code: src/sim/mapLots.ts (clutter).

## Outer wall, spawn and connectivity

- A 1-tile wall, 4 m tall, runs round all four edges.
- The spawn tile is the centre of the crossing nearest the city's centre (for example tile 55, 55 on a 128 m city and 81, 81 on a 192 m city), and a 5 by 5 area round it is cleared.
- Connectivity: a flood fill (four directions, no diagonals) from the spawn tile over open ground marks everything reachable. Every open tile it did not reach becomes rubble: blocked, 0.6 m. So every open ground tile in a finished city can be walked to from spawn (roofs, stairs, footbridges and transit come after this step).

Measured: 128 m cities average about 4 rubble tiles, 192 m about 59, 256 m about 98 (40 seeds each).

Code: src/sim/mapGen.ts (generateMap, enforceConnectivity).

## The raised quarter: ramps, public stairs and brush

On a city at least 192 m across both ways (**fixed** `TERRAIN.minSize` 192, themes/starter/content/world.ts), one corner of 3 by 3 blocks (**fixed** `TERRAIN.blocks` 3) stands 6 m higher than the rest of the city (**fixed** `TERRAIN.rise` 60 dm) behind a retaining wall. Smaller cities stay flat.

- **Which corner**: the four corners are tried in an order drawn from the map's own terrain stream (**fixed** `STREAM_SALTS.terrain`, src/sim/rng.ts, so nothing else in the city moves). A corner is skipped when a merged block or park lies partly inside it and partly out, or when the spawn tile lies within 3 tiles of it. Of the corners left, the first with any park ground in it is taken, else the first. If none is left the city stays flat.
- **Its extent**: on the map's left or top side it runs from the edge to the end of its third block's street (x or y 0 to 78); on the right or bottom it starts at the first pavement past the street that bounds it, so that street stays low and runs along the foot of the wall. Every tile inside, streets, pavements and blocks, has ground 6 m.
- **Ramps**: each street that crosses the quarter's edge slopes down over its last block, 20 tiles (the street between two crossings). The tile d tiles in from the edge has ground floor(60 x d / 21) dm, so each tile is under 0.3 m above the next and a walker never meets a step. The pavement and blocks either side of a ramp stay at 6 m, so a ramp runs down a cut between two walls.
- **Public stairs**: beside each block on the edge, a flight of 9 treads, 0.6 m apart (**fixed** `STAIRS.rise` 6 dm; 9 is 60 / 6 rounded up, less one), runs along the raised pavement at the top of the wall, centred in the block's 20 tiles and climbing one way or the other (drawn from the stream). Its lowest tread is one step above the low street beside it and its top tread one step below the raised pavement. In line with the treads, past the lowest one, the pavement tile is cut down to the street's level: the stair's **landing** (ground 0, marked as a landing), where a walker comes off the street and turns onto the flight. A flight is left out if any of its tiles, the tile past either end or the tile past the landing is blocked or already ramp or stair, or the low street beside the landing is blocked. The corner block, which has the wall along two of its sides, gets a flight on one of them only: two would shut off the bit of pavement round the corner between them.
- **Brush**: on the quarter's park grass (not its paths), each open tile rolls 1 in 18 (**fixed** `TERRAIN.brushEvery` 9 x `TERRAIN.brushSize` 2) to start a clump 1 or 2 tiles by 1 or 2 tiles. The clump is kept only if every tile in it is open park grass and every tile round it is open, so no clump closes a path or walls in a patch of grass. Brush is blocked, 0.9 m tall (**fixed** `TERRAIN.brushHeight` 9 dm): a low obstacle, so it gives half cover, stops walkers and never stops sight (The map grid). Measured: about 100 to 135 brush tiles when the quarter holds a park.
- **Walking**: walkers step between two tiles only when their ground differs by no more than a step (**fixed** `STAIRS.step` 8 dm), so the wall can be climbed only by a ramp or a public stair. A public stair's tread is stepped onto or off only along the flight (from the landing, the tread before or after it, or the pavement past its head), never from the street or pavement beside it, though those may be no more than a step away, and a diagonal step is taken only when both tiles it cuts past can be stepped onto from the tile it starts on, so no route cuts a corner onto a tread or past a wall. Paths, crowd steering, cars and the connectivity check (Outer wall, spawn and connectivity) all use the same test.
- **Drawn**: open raised ground is drawn as its own surface, its edges concrete faces down to the lower ground. A public stair's tread is drawn as two half-tread steps, as a building's flight is: the half towards its way down a quarter of a rise below the tread's height, the other a quarter above, so the risers up the flight are 0.3 m (the first and last 0.45 m), with sides down to the street or pavement beside it. A figure's feet land on the half-step under them. A foot reaches only tiles its unit could walk to from the tile it is drawn on, a tile at a time within 3 tiles and in no more steps than the tiles between (so the raised ground beside a tread, three steps round by the top, is out); a foot planned over any other tile (the street beside a tread, the raised pavement over it) is moved to the nearest point of the nearest tile it can reach and lands there, height and place (src/client/height.ts footY, footSpot). Why (2026-12-18): before, a point more than one tile away took the height of the figure's own tile and a foot kept its planned place over a tile it couldn't reach, so feet planned up a flight came down a metre off the tread, or beside the stair in the air (Chris: "feet shooting up above their head and then back down"). Where a slope's triangle lies flat on the street, it is left to the street's own surface, so two surfaces never share a plane. The fog of war over the raised ground, its walls included, is drawn over it by a depth bias rather than by lifting it a little, which parted it only from surfaces that face up (src/client/view/ground.ts, `drawOver`). Why (2026-12-21): Chris, on the raised quarter's walls, "a bunch of triangle, like semi-rendered triangles on the faces ... it's like a Z competition": the fog's copy of each wall sat in the wall's own plane and the two flickered. A building's flight of steps on the raised ground stands on that ground (from 5 cm below it), 3 cm in from its tiles' sides; until 2026-12-21 each step was a box from street level up through the raised ground, its sides on the tile's edges in the plane of the ground's own faces there, and they flickered (Chris: "Stairs on an elevation change exhibit the same z-fight"). Under a building the ground is flat at the building's ground (its corners not eased towards the tiles round it) and no top is drawn there, and no face of the ground is drawn where a building's wall stands as high in front of it, so no face of the ground lies in a wall's plane (src/client/view/ground.ts, src/client/view/stairs.ts `SIDE_IN`).
- Why (2026-12-18): Chris, "the bottom step, there's no ... concept of walking at the wall to the first step, then turning and walking up the rest of the steps ... the agent flies up to the top level for one step, then falls back down and walks the steps ... some of them are walking, looking like they're squatting", and "It needs to be aware of what someone's capable of entering, or how a person is able to enter". Before then a tread could be entered from the side, the foot tread was the first tile off the street, and a foot over the street or the raised pavement beside a tread was drawn at that tile's height. Measured on 192 m cities: 600 to 720 ramp tiles and 3 to 5 public stairs.
- **What stands on it**: buildings, clutter and parked cars stand on the raised ground as they would anywhere; a building's height is still measured from its own ground. Walkable roofs, their stairs and landings, and fire escapes are only placed where every tile of the flight stands on the building's own ground. Footbridges, stations, railway pillars and the railway and expressway are kept off raised ground altogether.
- **Height and sight**: a unit's floor on the raised quarter is its ground height, so an agent up there sees 6 tiles further (Squad sight) and has the high ground over someone in the low street (chapter 3). Sight and fire treat the raised ground as a wall to anyone below it (Line of sight between two tiles; chapter 3, Line of fire).

Why (2026-12-17, Climbing and terrain step 5): Chris, "having... varying terrain, meaning certain areas are like higher than others, like a corner or quarter of the map is maybe a couple stories higher, and there's cement and grasses. We don't need to do render grasses, but there could be brush or other things, as well as stairs that connect higher and lower sections. That I'd like to explore now." Checked by test/terrain.test.ts.

Code: themes/starter/content/world.ts (TERRAIN), src/sim/mapTerrain.ts (raiseQuarter), src/sim/map.ts (GameMap.ground, terrain, quarter, RAMP, PUBLIC_STAIR, BRUSH, groundAtMm, steps), src/sim/mapGen.ts (generateMap, enforceConnectivity).

## Walkable roofs, stairs and levels

Some buildings have roofs people can stand on, reached by a stair landing beside them. Each roof, footbridge and station platform is a "layer" with its own id (1 and up) and height.

Which buildings get a roof (after connectivity and low obstacles are known):

1. A building is a 4-connected group of blocked, non-low tiles of the same height, at least 3 m tall.
2. It must have a bounding box at least 4 by 4, an area from 16 to 600 tiles, and fill at least 85% of its bounding box (so hollow buildings, the arcology and the city wall never qualify).
3. It then has a 44% chance (**fixed** `ROOF_ACCESS_PCT` 44, themes/starter/content/world.ts).
4. Stair landing candidates: open ground tiles directly beside the building (four directions), not street, not already a landing, and not touching (including diagonally) a landing placed for an earlier building. If there are none, the building gets no roof.
5. One landing is picked at random from the candidates (sorted by tile index). A building of 80 tiles or more also gets a second landing at the candidate farthest from the first, if that is at least 6 tiles away.
6. Each landing then becomes a **stair flight** where one fits, else it stays a **ladder** (a one-tile climb). A flight needs height / 0.6 m treads, rounded up, less one (a 5 m roof takes 8); a roof needing more than 16 keeps a ladder (**fixed** `STAIRS.rise` 6 dm and `STAIRS.most` 16, themes/starter/content/world.ts). The flight's top tread is a candidate from step 4: the one nearest the picked landing (by steps along the grid, then tile index) for which a flight fits. From it the treads run round the ring of tiles just outside the building's bounding box, one way or the other (clockwise tried first), turning its corners, and end at a foot tile. Every tread must be open, not street, not park, not touching a landing, against the building (beside or diagonal to one of its tiles), open on the side away from it, and must not split the open ground round it in two (the open tiles beside it must still join up through the tiles round it). The foot must be open, not street, not park and not touching a landing. Nothing here draws on the random stream, so which buildings get roofs is unchanged.
7. A flight's treads become blocked tiles of the roof's layer, tread k (1 at the bottom) standing at height x k / (treads + 1), so each is at most 0.6 m above the one below and the top one at most 0.6 m below the roof. Treads up to 1.6 m are low obstacles, taller ones opaque. The foot becomes the landing (on the ground, walkable on both levels) in place of the picked spot. Over 5 seeds of 192 m cities (346 building stairs), 62% are flights.
8. A landing with no flight is climbed in place: a **ladder** to a roof under 9 m, a **fire escape** to one of 9 m or more (**fixed** `LADDERS.escapeFrom` 90 dm, themes/starter/content/world.ts). Footbridge and platform stairs are neither.
9. Each fire escape is then laid out against the building, once roof bridges are placed (src/sim/mapEscapes.ts, layEscapes; all numbers **fixed** `LADDERS`, themes/starter/content/world.ts):
   - Its stops (heights above the ground at the landing, in dm): the ground; the drop ladder's top, the first of 30, 32 ... 40, then 28, 26, 24 for which the rest of the height splits into an even number of flights each 22 to 36 dm high (`firstLow` 24, `firstHigh` 40, `storeyLow` 22, `storeyHigh` 36), the fewest such flights; then each flight's top, the rest split evenly (rounded), the last one the roof. A height that can't be split becomes a plain ladder.
   - Its wall: of the four sides of the landing (east, south, west, north, in that order), one whose neighbour is a tile of this roof's building. Along that wall, either way, it runs over up to 5 tiles (`escapeWidth`, the landing first) that are open ground with the same roof's wall behind them, not a stair tread, not a deck and not under another escape. The widest wall and way wins (the first found on a tie); under 4 tiles (`escapeLeast`) the landing becomes a plain ladder.
   - Drawn and climbed (src/client/escapeRoute.ts): a ladder on the wall at the landing from the ground to the first platform, then platforms 1.6 m deep at each stop. Flights run between platforms along the wall, the first away from the ladder in the lane 1.2 m out, the next back in the lane 0.4 m out, and so on, each across the width less 1.4 m, so each platform has room to turn round to the next flight. Treads are 0.2 m high (about 0.26 m deep on a 5-tile escape). Each flight's treads span its lane out to its two stringers, which stand just inside the lane's edges (0.36 m either side of its middle), so seen end on the treads meet them; until 2026-12-21 the stringers stood a lane's width apart, about 0.4 m out past each end of the treads (Chris: "floating steps ... a huge gap between the steps and that stringer"). Each platform's square at the end of the lane a flight comes up starts where that flight's top tread starts, half a tread short of its end, so the square and the tread are one floor (it started 0.35 m short, over the tread below, which the feet found 0.2 m lower).
   - The feet on a fire escape (src/client/escapeRoute.ts, escapeFloor): the floor under a point is read from the escape's shape alone, as drawn: of the platforms, the squares at the lanes' ends and the flights' treads over that point, the highest no more than 0.75 m above the climber's body. The same wherever the climber is in its climb; until 2026-12-21 it depended on whether the climber was on a flight or turning on a platform, and changed under a planted foot as it went from one to the other.
   - Over seeds 1 to 5 at the default map size: 51 fire escapes (40 of them 5 tiles wide, 11 of them 4) and 33 ladders.

A podium tower gets no roof, because the podium surrounds it and leaves no open ground beside it.

The level rules:

- On the ground (level 0), a tile is walkable when it is not blocked.
- On a roof layer, a tile is walkable only if it is that roof's tile (its treads and any roof bridge's deck included) or one of its landings. A landing is an ordinary ground tile that is walkable on both levels; that is how units go up and down.
- Floors vary by tile: each tile of a layer has its own floor height (a roof's top, a tread, a deck; a flight's foot is at ground level, a ladder's landing at the roof's). A walker steps from one tile to the next on its level only if the floor changes by at most 0.8 m (**fixed** `STAIRS.step` 8 dm, themes/starter/content/world.ts); a bigger change is a wall to it, in route search, route smoothing and every move (a body overlapping a tile more than a step above or below the floor at its centre is not free there). So a flight is walked tread by tread, and only the top tread steps onto the roof.
- A footbridge or platform's deck tiles over the street are not blocked, so they are walkable on the ground (under the deck) and on the layer (on top).
- A goal point is on a layer if its tile is blocked or a deck tile and has a layer id; otherwise it is on the ground. So an order on a roof or a deck means "go up there".
- Each tick, after moving, a unit's level is updated from its tile: on a blocked tile with a layer id it is on that layer; on a deck tile it keeps the deck's layer if it was already on it, otherwise it is on the ground; on a landing that is not moving, or whose next waypoint is the same tile, it keeps its level; on a landing while moving, it takes the landing's layer if its next waypoint is a blocked or deck tile of that layer, otherwise the ground; on any other ground tile it is on the ground.
- **Climbing**: when a unit's level changes on a ladder or fire escape landing (which happens once it has reached the landing's waypoint), it climbs in place. A ladder takes height (m) x `LADDERS.ladderPerMetre` 20 ticks (1 m a second), rounded up, at least 1 tick. A fire escape takes its drop ladder at that rate, then for each flight 16 ticks to turn on the platform (`LADDERS.turnTicks`, 0.8 s, about 1 m/s round to the next flight) and its rise (m) x `LADDERS.escapePerMetre` 24 ticks (about 0.8 m up and 1 m along a second, a brisk walk up a steep stair), each rounded up; until 2026-12-21 6 and 12 ticks, a run up at 1.7 m a second taking two or three treads a step, which Chris agreed to slow to a brisk walk; the ticks to reach each stop are kept with the escape (**fixed**, themes/starter/content/world.ts). Its place on the climb is kept as ticks from the bottom (Unit `climb`, plus 1; 0 when not climbing) and where it is heading (`climbTo`); each tick it moves one tick toward it, and on reaching the top or bottom it is off the climb. Its level switches at the start. While it climbs it doesn't move on, isn't counted as stuck, isn't pushed by or pushing anyone, and can't aim, fire, throw or plant; it carries on even if its orders change or it is told to hold. Turned back partway (a new route the other way), it climbs back from where it is. A unit killed partway stays where it was.
- **Two on one climb**: a ladder is one person wide, so climbers keep a body length apart and never pass on it (src/sim/movement.ts, climbBlocker). Someone else on the same climb, alive and not stood on a fire escape platform, is in the way of a unit going from one place on it to another if they are ahead and coming the other way, or ahead going the same way no more than 38 ticks on (1.9 m at ladder pace, **fixed** `LADDERS.climbGap` 19 dm). A fire escape's platforms are wide enough to pass on, so someone stood on one is in nobody's way. A unit about to step on at either end with someone in the way waits there: it doesn't move, and isn't counted as stuck. One partway up with someone in the way going the same way waits for the gap to open. Two who meet head on between platforms (one turned back with another behind) settle it by id: the higher backs off a tick at a time to the last platform or end behind it, stepping off there to wait if it reaches the end, and the lower comes on keeping the gap. The same rule holds when a unit sent to a platform steps on. So two never overlap on a climb. Why (2026-12-20): two agents sent up one ladder climbed through each other.
- A climbing unit's floor: on a ladder it rises (or falls) evenly from the bottom to the top over the climb, ground + (roof - ground) x ticks done / climb ticks. On a fire escape it rises evenly up the drop ladder, stays at a platform's height while turning there, then rises evenly up the next flight.
- **Fire escape platforms** (src/sim/orders.ts applyPerch; src/sim/movement.ts startPerch): an agent can be sent to stand on one of a fire escape's platforms, any but the ground and the roof (the Perch command: the landing and the stop's number). Each listed living agent on foot drops its car or train order, loot list, fetch, attack focus, location order, chase and pace cap, and has its plant called off; its post becomes the landing's centre. One already on that escape climbs straight to the stop. Otherwise it walks to the landing (on its roof's layer if it is on the roof, else the ground); once there (within 0.4 m of the landing's centre, or stopped on it) it starts climbing from the bottom (or the top, from the roof) to that stop. A stop between the ends is a perch: the unit stays there on the stair's layer, not counted as climbing, so it can aim and fire from there (its floor is the platform's height for sight, range and cover). Any move from there climbs on to the end nearer its route, then walks on. Any other move or Stop before it gets there forgets the platform.
- Why: Chris, 2026-12-18: the climber was "rendered all the way at the bottom the whole time", "I don't see any zigzag pattern", the escape "needs to be wider. If those are supposed to be steps, they're way too steep ... there's no room to the side of it to be able to like come around to the next one", and "there's also no way to click on any specific given platform, so I can't have an agent go halfway up a building and look from there".
- The floor height a unit stands on is its tile's floor on its layer (0 on the ground; on a stair, its tread; partway up while climbing, above). A unit on a train stands at the railway's height. Height effects on aim, range, cover and sight are in the combat chapter and under "Squad sight" below.

Civilians always route on the ground. Pathfinding across levels is in the movement chapter.

Why: "Rather than full multi-level geometry, a roof is a layer ... About a third of tall, compact, uniform-height buildings (4x4 or bigger, 16 to 600 tiles) get roofs, from their own random stream so street layouts don't change." (decisions 2026-12-13, Verticality). The chance was later raised: "ROOF_ACCESS_PCT 35 -> 44 to keep about as many walkable roofs (podium towers have none)" (decisions 2026-12-13, Richer maps). Raised walkways "are roof layers (RoofInfo.walk) whose open tiles are flagged GameMap.deck: walkable on top for that layer and underneath on the ground ... A goal point on a deck tile means the walkway (layerAt), since that's what a click there shows." (decisions 2026-12-13).

Code: src/sim/mapRoofs.ts (markRoofs, ROOF_ACCESS_PCT), src/sim/map.ts (isBlocked, layerAt, layerHeight, RoofInfo, climbTicks), src/sim/movement.ts (updateLayer, moveUnit, startPerch), src/sim/mapEscapes.ts (escapeStops, escapeTimes, layEscapes), src/sim/map.ts (escapeAt, escapeHeight), src/sim/orders.ts (applyPerch), src/sim/lineOfFire.ts (floorOf, climbFloor).

## Footbridges

A few short bridges cross a street between two buildings that face each other.

- Number: floor(blocks / 20), at least 1 on a city of 9 or more blocks (**fixed** `BRIDGE_EVERY` 20, themes/starter/content/world.ts).
- Candidate spots: on every street except the first on each axis, at every position along each block's stretch (kept 3 tiles from the crossings), the tile just beyond the sidewalk on each side must be the same wall for 4 tiles along (same height, not low, not a park, not a building with a walkable roof), and the lower of the two walls must be at least 6 m (**fixed** `WALK_MIN_WALL` 60 dm, themes/starter/content/world.ts).
- Deck height: 1.5 m under the lower wall, but no more than 5 m (**fixed** `WALK_HEIGHT` 50 dm, themes/starter/content/world.ts).
- Shape: a deck 6 tiles across the street and 2 tiles wide; a 1 by 2 stair head on the sidewalk at each end (blocked, at deck height, opaque); and on each side one landing on the sidewalk just beyond the head, picked at random from the two ends.
- Random candidates are tried until enough bridges are built. A bridge is refused if any deck tile is not open street or is taken, if a head is on street, blocked, taken or in a park, or if a side has no open, non-street, free landing.
- Everything a walkway or the transit lines use, and a 3-tile margin round every tile of a bridge, is marked taken, so bridges stay apart and clear of the railway and expressway.
- No lookouts are posted on footbridges or platforms.

Why: Chris wanted "short straight connectors between buildings immediately opposite each other with opposing faces" (decisions 2026-12-13, Footbridges redone). The rule "every walkway crosses a street" and the removal of the long walkway along a street come from decisions 2026-12-13, Long walkway removed again: walkways should go over a street, "a good indicator whether you have a valid or a reasonable building connector".

Code: src/sim/mapRaised.ts (addWalkways: face, fits, build).

## Roof bridges

Bridges from one walkable roof to another across a street, at the roofs' own heights.

- Number: floor(blocks / 12), at least 1 on a city of 9 or more blocks (**fixed** `ROOF_BRIDGES.every` 12, themes/starter/content/world.ts). Fewer are built when fewer spots fit; over 8 seeds of 192 m cities, 1 to 5 each.
- Candidate spots: on every street except the first on each axis, at every position along it, the tile just beyond the sidewalk on each side, for 2 tiles along, must be a building roof tile (not a footbridge or platform, not a stair tread) of two different walkable roofs, standing at its roof's full height, and the two heights may differ by at most 8 steps (6.4 m: 8 x `STAIRS.step`). The street must not carry the railway or expressway. From 2 tiles before to 3 tiles after the spot along the street, the sidewalks and road must have no roof, deck, landing or stair; and for the 2 tiles of the bridge, nothing under it may be blocked (a parked car, crate or wall), in a park, or (on the road) not street.
- Shape: a deck 2 tiles wide and 8 long (sidewalk, 6 road tiles, sidewalk) from one roof edge to the other. Deck tile k (1 to 8 from the near side) stands at near + (far - near) x (k - 1/2) / 8, rounded: the deck meets each roof edge at that roof's height and slopes evenly between them, each tile within a step of the next. It is drawn as one even slope from edge to edge. The deck tiles are not blocked: walkable underneath on the ground, and on top on the bridge's layer, like a footbridge's.
- Random spots are tried until enough bridges are built. A spot is skipped if the two roofs are already one layer (through an earlier bridge) or an earlier bridge now touches its clearance.
- The far roof joins the near one's layer: every tile, stair tread and landing of the far roof takes the near roof's id, its landings, flights, ladders and fire escapes move to the near roof, and the far roof's own entry is left empty, marked joined. So both buildings and the bridge are one walkable surface, reached by either building's stairs.
- Lookouts and other roof rules see the joined layer as one roof, with the near roof's height as its height.

Why: Chris, 2026-12-17: "We already have bridges between buildings, but they're just at the ground level, one level up. Honestly, they could be at any level." Joining the two roofs into one layer with per-tile floors keeps the two-plane route search unchanged.

Code: src/sim/mapRoofs.ts (addRoofBridges), src/sim/mapGen.ts (generateMap).

## Raised railway and expressway

Cities of 20 blocks or more (**fixed** `TRANSIT_MIN` 20, themes/starter/content/world.ts), and the testing ground (world option `opts.rail`), get raised transit lines. These are added before footbridges.

- **Choosing the streets**: the railway runs north-south or east-west (1 in 2). It takes a random street on that axis, other than the first, whose whole 6-tile width is open street from end to end and which is not too close to the far edge. With the railway forced on (testing ground) and no such street on the first axis, the other axis is tried. The expressway takes such a street on the other axis, except on the testing ground, which gets no expressway.
- **Heights**: railway 6 m, expressway 9 m (**fixed** `RAIL_HEIGHT` 60, `SKYWAY_HEIGHT` 90, themes/starter/content/world.ts).
- **The decks themselves** are not map tiles: they block nothing on the ground and cannot be walked on. Only pillars and stations are in the map. Trains and expressway cars run to a timetable worked out from the map and the tick (vehicles chapter).
- **Pillars**: every 12 tiles along the line, starting 6 tiles in, on the sidewalk on both sides, unless that tile is street, already blocked, a roof, landing, deck or park. A pillar is blocked and opaque, as tall as its line (**fixed** `PILLAR_EVERY` 12, themes/starter/content/world.ts).
- **Stations** (railway only): on every second block stretch (the 2nd, 4th and so on), or on every stretch on the testing ground. Each station has a platform on each side of the street, one beside each track, built in random order. A platform is tried at full length and then shortened by 3 and 6 tiles at each end until it fits: its deck covers the outermost street tile on its side (18, 12 or 6 tiles long) and the sidewalk beside it (2 tiles shorter); a stair head (blocked, 6 m) stands on the sidewalk at each end, with a landing just beyond each head. A platform is refused if a deck tile is blocked (other than street), in a park or already a roof, or if a head or landing is not clear ground. Each platform is a walkway layer marked as a station, and records its first and last tile along the street, its side, its layer id, and its door: the street-side deck tile in the middle, where riders board.
- On the testing ground, low sidewalk furniture under the platforms' sidewalks is cleared first, so both stations always fit; the line is marked as a short shuttle line whose trains turn round at the ends.
- Everything in a band from 2 tiles before to 2 tiles after each line's street is marked taken, so no footbridge is built along it.

Measured over 20 seeds: every 128 m and larger city had both lines; platforms averaged about 4 per city at 128 m, 6 at 192 m and 8 at 256 m; the 80 m testing ground always had exactly 4 (two stations, two sides).

Unclear from the code: the decision log (2026-12-13, Raised railway and expressway) says transit comes "on maps of TRANSIT_MIN 20+ blocks a side"; the code counts 20 blocks in total, not per side. The same entry describes deck widths (the 4 middle tiles for rail, all 6 for the expressway); in the sim the decks have no tiles, so those widths are only how the client draws them.

Why: Chris asked for "elevated roads for cars and train systems" (decisions 2026-12-13). A platform per track came from trains stopping on the wrong side in the testing ground (decisions 2026-12-13, A platform per track). The testing ground railway was asked for "to test interactions with trains" (decisions 2026-12-13, Testing ground railway).

Code: src/sim/mapRaised.ts (addWalkways: addTransit, line, pillars), src/sim/map.ts (Transit).

## Map queries other systems use

- **Nearest walkable tile**: searches square rings outward from a tile on a given level; within the first ring that has a walkable tile, the one with the smallest straight-line distance wins, ties to the first in row order. An unknown layer counts as the ground. If nothing is found, the spawn tile.
- **Circle free**: a circle of radius r at a point is free if no tile its bounding square overlaps is blocked on that level (a square test).
- **Sweep clear**: a circle can slide between two points if it is free at every 0.2 m step along the longer axis.

Code: src/sim/map.ts (nearestWalkable, circleFree, segmentClear).

## Squad sight

What the squad sees is worked out in the simulation, on a tile grid, from every living agent.

When: once when the world is created, then on every fourth tick (5 times a second), at the end of the tick.

Who looks: every agent with health above 0, including agents riding in a car or on a train (they look from the vehicle's position). Fallen agents see nothing.

How far: each agent sees a disc of 28 tiles (28 m) radius (**fixed** `VIEW_TILES` 28, themes/starter/content/world.ts), plus:

- **Height**: one extra tile per 1 m of floor height (**tunable** `HEIGHT.viewPer`, Tuning > Everyone > High ground > "One extra tile of sight per", default 10 dm), at most 16 extra tiles (**tunable** `HEIGHT.viewMax`, Tuning > Everyone > High ground > "Most extra sight", default 16). Floor height is the roof, footbridge or platform's height, or the railway's height for a train rider, otherwise the ground's (6 m on the raised quarter, part of that on its ramps and stairs, else 0).
- **Eyesight**: 2 tiles per point of the agent's sight stat above 3, or minus 2 per point below (**fixed** `STAT_EFFECT.sight` 2, themes/starter/content/agents.ts; the stat is **fixed** `AGENT_BUILDS[].stats.sight`, themes/starter/content/agents.ts). An agent without a build counts as 3.

| Agent build | Sight stat | Sight on the ground |
|---|---|---|
| Scout | 5 | 32 m |
| Gunner | 2 | 26 m |
| Marksman | 4 | 30 m |
| Heavy | 2 | 26 m |
| No build | (3) | 28 m |

How sight is traced depends on the agent's floor height.

At street level (floor 0), more than the agent's reach plus 1 tile from the raised quarter:
1. From the agent's tile, a straight grid line (Bresenham) is traced to every tile on the edge of the square of half-width equal to the agent's reach (4 x (2 x reach + 1) rays).
2. Each tile the line passes is marked visible now and explored.
3. The line stops when it leaves the map, goes further than the reach (squared tile distance greater than reach squared, so the seen area is a disc), reaches the edge tile, has just marked an opaque tile, or has just marked a tile inside a smoke cloud. The agent's own tile never stops it.
4. So walls themselves show and low obstacles (0.7 to 1.6 m) never block sight.
5. A line can step diagonally between two blocked tiles that touch only at a corner.

From above the street (a roof, footbridge, platform or train, floor above 0), and from any tile within its reach plus 1 of the raised quarter (where the ground itself can hide what lies past the wall), every tile within the reach disc is tested on its own with the same sloped test as a line of fire (Line of sight between two tiles, below): from the agent's eye (1.7 m above its floor) to the eye of a person standing on that tile (1.7 m above the tile's own floor: a building's top, or the street). The tile is visible now and explored when that line is clear and no smoke-cloud tile lies strictly between the two. So a building lower than the roof hides the street just behind it, the agent's own roof hides the street right below its edge from someone standing back from it, and what the fog shows from a roof is exactly where the agent could spot or shoot someone standing.

Why (2026-12-16, "Roof sight matches the line of fire"): Chris, "Definitely fix the roof site." Before, a roof viewer's rays were stopped only by buildings taller than its roof, with no slope, so the fog showed the street behind lower buildings and enemies drawn there could be neither spotted nor shot. Checked by test/roofSight.test.ts: from up to 12 roofs in each of 3 cities, every street tile in range is shown by the fog exactly when the line of fire to it is clear (before the fix, in the first city, about 5,400 tiles were shown that the line said were hidden, against about 5,900 that both agreed on).

Results:

- "Visible now" is cleared and rebuilt at every update. "Explored" only ever grows.
- A version counter goes up at every update so the renderer knows to redraw.
- After every update, each incident is checked for being seen or heard by the squad (civilians and events chapter).
- The squad's sight is also read by: police choosing where to stop their car out of the agents' sight (police chapter), the client's contact check, and sound muffling.

Why: "Vision (visible now, explored ever) is computed in the deterministic sim at 5 Hz from agent tiles, not in the renderer, so replays match and a future server can send each player only what they see. Explored and visible bits go into snapshots." (decisions 2026-12-12, Fog of war lives in the sim). "Sight radius 22 -> 28 m" because "Chris found 128 m claustrophobic" (decisions 2026-12-12, Bigger default city and sight). "A roof viewer sees over anything lower and gets +1 tile of view per 10 dm (max 16)" (decisions 2026-12-13, Verticality); the first half was replaced by the sloped test on 2026-12-16 (above).

Unclear from the code: decisions 2026-12-13 (Vehicles v1) says riders "are skipped by vision"; the squad's sight still counts agents riding in cars and on trains as viewers, so this most likely means riders cannot be spotted or targeted, not that they cannot see.

Code: src/sim/awareness.ts (refreshVision), src/sim/vision.ts (updateVision, castSightRay, seeFromAbove, smokeBetween, VIEW_TILES), src/sim/lineOfFire.ts (floorOf, viewBonus), src/sim/loadout.ts (statDelta), themes/starter/content/combat.ts (HEIGHT), themes/starter/content/agents.ts (STAT_EFFECT, AGENT_BUILDS).

## Line of sight between two tiles

A separate test answers "can this tile see that one", used for spotting and for fire lines (the combat, gangs and police chapters say where).

- **Both units on the ground at eye height** (neither on a roof or train) on a flat city: a straight grid line between the two tiles is clear if no tile strictly between them is opaque or off the map. Any opaque tile blocks, including rubble.
- **On a city with a raised quarter**, two units at eye height above their own ground: the line runs from 1.7 m above the ground at one end to 1.7 m above the ground at the other, as for a raised end (below). An opaque tile blocks if its top (ground plus height) is at least as tall as the line there, and any tile whose ground is at least that tall blocks too: the wall hides the raised quarter from the street below it, and the street right below the wall from someone standing back from its edge.
- **Either end raised**: the line rises or falls from one eye height to the other (eye height is 1.7 m above each unit's floor, **fixed** `HEIGHT.eye` 17 dm, themes/starter/content/combat.ts). At each step between the ends, the sight height is worked out by straight interpolation (truncated); an opaque tile blocks if it is at least as tall as the sight height there. Off-map tiles block.
- The start and end tiles never block.
- Like squad sight, the line can pass diagonally between two tiles that touch only at a corner.

vision.ts reads the eye height as `EYE`, which is **fixed** `HEIGHT.eye` (17, themes/starter/content/combat.ts; 2026-12-17, it was a separate copy before), and treats a call with both heights equal to it as the flat ground case. Since 2026-12-16 the squad's fog from above the street uses this same test (Squad sight).

Code: src/sim/vision.ts (tileLine, slopedLine, EYE), src/sim/lineOfFire.ts (clearLine).

## Fog of war on screen

The simulation always tracks everything; fog is only how much of it the player is shown. The style is **setting** "Settings > Fog of war" (`settings.fogMode`, default `explored`; an unknown saved value is reset to explored). Settings saved before the default changed are moved to Explored once (`settings.fogDefault2`).

| Mode | Settings label | Ground and buildings | Intel |
|---|---|---|---|
| Explored (default) | "Explored: unexplored ground hidden" | unexplored ground hidden; explored ground shown fully | only where the squad sees now |
| Intel only | "Intel only: city shown, events need sight or sound" | everything shown | only where the squad sees now |
| Full | "Full: hidden, and dimmed out of sight" | unexplored hidden; explored but out of sight dimmed | only where the squad sees now |
| Off | "Off" | everything shown | everything shown, events at their true spot |

The rule, shared by the 3D view, the minimap, tapping and the status panels:

- **Your own agents** are always shown.
- **The city** (streets, buildings, civilians, traffic, fire engines and ambulances, parked, empty or wrecked cars, every body including fallen police and gang members, and dropped weapons) shows wherever the ground is shown: everywhere in Off and Intel only, on explored tiles in Explored and Full.
- **Intel** (living gang members and police, and police or gang cars with a crew aboard) shows only on tiles the squad can see now, unless fog is Off.
- **Cars the squad is riding in** are always shown.
- **Anyone riding a car or train** is never drawn as a figure; the vehicle stands for them.
- **Trains, expressway cars and the raised decks** show where any tile across the street beneath them has been explored (always, in Off and Intel only).
- **Guarded zones** show once their centre has been explored; the mission's own target compound always shows (the briefing names it); all show with fog Off.
- **Incidents**: with fog Off, at their true spot; otherwise at their true spot if they have been seen or are in sight now, as a fuzzed echo if only heard, and not at all otherwise.
- **Buildings** count as explored as soon as any tile of the building's box has been seen; one revealed for the first time fades in over 0.6 s.
- **Minimap shading**: outside current sight, Intel only shades lightly so the edge of sight still reads; Explored shades explored ground lightly and Full more heavily; unexplored ground is near black in Explored and Full.

Why: Chris "felt greying out buildings out of sight loses the life of the city; what should be hidden is strategic intel (enemies, exact event spots)" (decisions 2026-12-12, Fog styles to compare). Later: "Fog shows the city's life (Chris): civilians, traffic, ... and the dead ... show wherever the map shows ...; only living police and gangs, and police or gang cars with a crew aboard, need the squad's sight ... Default fog is Explored" (decisions 2026-12-14). Trains and decks follow the ground's fog because fog "had made cars pop in and out over one block" (decisions 2026-12-14, Raised decks follow the ground's fog). The one shared rule and the riders rule are from decisions 2026-12-14, One visibility rule for every actor.

Code: src/client/visibility.ts (FogMode, FOG_MODES, groundShown, intelShown, unitKnown, carShown, groundShownUnderLine, zoneShown, incidentView), src/client/settings.ts (fogMode, fogDefault2), src/client/minimap.ts (updateFog), src/client/view/ground.ts (drawFog), src/client/view/buildings.ts (applyFog).
