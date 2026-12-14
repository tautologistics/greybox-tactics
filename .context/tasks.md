# Tasks

## Refactor: smaller files, shared actor rules, clear names (started 2026-12-14)
Chris asked for this after police on trains were drawn at ground level: agents
had their own drawing code and the others never got the "a vehicle stands for
its riders" rule. Goals, in his words: no 5,000-line files; each file opens with
a block comment on what it is for; names say what things are and the code shows
how; comments say why.

Each step keeps `npm run check` green and is its own commit.
1. Split `src/sim/world.ts` by system: types, spawning, loadout, mission and
   zones, movement, orders, civilians, awareness, cover, line of fire, riding,
   gangs, police, squad AI, fighting, car damage, emergency services, the tick,
   snapshots. `world.ts` stays as the public list of exports.
2. Split `src/client/main.ts` (input, selection, panels, settings, HUD, boot)
   and `src/client/scene.ts` (map and buildings, fog, units, vehicles, transit,
   markers).
3. One shared presentation rule for every actor: where it is drawn (ground,
   roof, car, train) and whether fog hides it, used by the scene, the minimap
   and picking. Kind-specific code only chooses the look.
4. Naming pass with the TypeScript rename service (safe across files): vague
   function names (`above`, `mix`, `hunt`, `fire`, `treat`, ...) and the
   one-letter `w`/`u`/`m` parameters in function signatures.
5. Header comment on every file; "why" comments where a rule is not obvious.

Progress: 1 done (21 files). 2 done: main.ts into 21 files plus `state.ts`;
scene.ts into `src/client/view/` (13 parts, largest ~330 lines) with scene.ts
as the coordinator. 3 done: `src/client/visibility.ts`; every unit kind goes
through `figureShown` (fog, then aboard). Car roles have names (`CAR_*`).
Open question: `syncDrops` (weapons on the ground as spinning boxes) was never
called since the first commit; removed with the split. Ask Chris whether drops
should show in the world or only through bodies and the loot panel.

Current milestones: M1 Senses and awareness (finishing), M2 Combat core (first
slice done), M3 Verticality (rooftops done). See `roadmap.md`.

## M1 done so far (2026-12-12)
- Fog of war and line of sight in the sim; explored tiles kept in snapshots.
- Event kinds as content data (gunfire, explosion, alarm, siren); seen vs heard.
- Minimap: blips for seen events, radar echoes for heard ones, static over
  unexplored ground; 3D markers match; fog toggle in Settings.
- Crowds v1: flee close seen danger, back off at a distance, onlookers come to
  look from a safe range; test events by N key or Settings buttons.

## M1 left
0. Chris to compare fog styles (Intel only / Explored / Full) and city sizes.
1. Playtest on phone and desktop: fog readability, echo look, crowd behaviour;
   log what feels wrong in `notes.md`.
2. Tune event numbers (ranges, curiosity, lifetimes) after playtesting.
3. Crowds: smoother paths (less grid-like wandering), people gathering at a
   scene rather than standing in a line.
4. ~~Police arriving at sirens and moving people back~~ done 2026-12-13 (M2 police + crowd control).

## M2 done so far (2026-12-12)
- Skirmish slice: weapons/units/stances as data, health, line of fire, hostile
  patrols, attack orders, threat-based targeting, tracers, flashes, health bars.
- Cover: half and full, leaning round corners, units seek cover in a fight.
- Loot: fallen units drop weapons; walk over or tap to pick up; carry up to
  four; agents swap to the best gun for the range.
- Ammo: magazines, reloads, draw a loaded spare instead of reloading, top-up
  between fights; hit markers (X on hits, spark on misses).
- Police: reports from gunfire, explosions and alarms bring squads of three
  after 18 s; they hunt anyone seen shooting, look round, leave when quiet.
- WANTED button (countdown, flashes when officers engage; tap to look at the
  nearest officer) and blue outline on wanted agents' chips.
- Subgroups: none / 1 / 2 toggle beside each chip; selecting any member
  selects the subgroup; U assigns the selection.
- Police crowd control: officers holding a scene move bystanders back behind
  a 16 m cordon (blue ring); closes M1 item 4.
- First mission (ahead of M3, see decisions): eliminate a guarded target, then
  get every agent to extraction; objective bar, markers, result screen.

## M2 left
0. Chris to play the skirmish with cover: is cover readable, does stepping into
   cover feel right or override his positioning too much (could be a stance or
   a setting).
2. Balance: `npm run balance` baseline (2026-12-13, 20 seeds): 4 agents beat
   1 squad 95%, 2 squads 55%; 2 agents beat 1 squad 55%. Tune after Chris
   plays; an earlier "squad always wiped" probe was an artefact (it ordered
   attacks on hostiles across the map one by one).
3. Loot follow-ups: carry limit by weight or slots (loadout capacity idea),
   hostiles picking up guns, drops fading after a while.
4. Police follow-ups: cars, escalation (more squads, heavier weapons) while the squad
   stays wanted.
5. Subgroup follow-ups: hotkeys to select a subgroup directly, more than
   two, subgroup markers in 3D, keep subgroups in snapshots/replays.
6. Balance harness: headless scripted matchups printing win rates, run in CI.
7. Balance: agents currently win most 4-v-4s (more health, better tactics).
8. Mission follow-ups: does the default (192 m, 2 squads, police) feel hard
   but fair? The bot wins 40% at 128 m with 2 squads, most losses on the way
   out. Possible tuning: extraction placement, alarm reach, a covert approach
   that keeps the guards unaware. Later: more objective kinds (M6).

## M3 done so far (2026-12-13)
- Rooftops: walkable roofs with stairs, two-plane pathing, height effects on
  sight, accuracy, range and cover; client drawing and roof picking.

## M3 left
0. Chris to play on roofs: are accessible roofs easy to spot, does the stair
   climb read, is the high-ground edge too strong or too weak.
1. ~~Hostiles and police using roofs~~ done 2026-12-13 (lookouts, pursuit).
   Softened 2026-12-13 at Chris's ask (see decisions); revisit after he plays.
2. Fire escapes and ladders on more buildings; bridges between roofs.
3. ~~Camera: optionally fade buildings that hide units on lower levels.~~ done
   2026-12-13 (see-through buildings).
5. Stairs read as dark slabs (Chris asked what they were): draw steps and a
   rail.
4. Balance the HEIGHT numbers once Chris has played.

## M4 done so far (2026-12-13)
- Builds, weight and the squad sheet (see decisions 2026-12-13 Agent builds).

## M4 left
0. Chris to try the squad sheet and the four builds: do they play differently,
   is the scout too fragile, is the heavy too slow.
1. ~~SMGs weak in every bot fight~~ done 2026-12-13 (suppression, gang machine
   pistol, SMG buff; see decisions). Chris to judge whether the SMG now feels
   like the all-rounder and whether the violet mark reads.
2. Skills (lockpicking, hacking, hotwiring) once there is something to use them on.
3. Arsenal breadth: grenades, smoke, flashbangs, melee, shields, mines.
4. Agents beyond four: recruit and lose agents between missions (with M7).

## Batch picked by Chris (2026-12-13 00:22 ET)
Chris's rule: mechanics before looks ("A game that sucks to play can look
amazing and it'll still suck"). Everything below is to be built now, in this
order (dependencies first):
1. ~~Hold: one button freezes the selection in place while you plan paths and
   orders; releasing it lets each agent carry on. Chosen over pausing because
   online play can't pause. Also a hold point on a route: an agent stops there
   and doesn't go on to the next points until that hold is released, so agents
   can be put in position and released together.~~ Done 2026-12-13.
2. ~~Minimap turns with the camera; drag sets formation width (line length).~~ Done 2026-12-13.
3. ~~Guarded zones ("hornet nest"): defenders escalate in levels the closer you
   come; escalation factors go in the tuning panel.~~ Done 2026-12-13.
4. ~~Pick-up list: tap a body, choose what to take.~~ Done 2026-12-13.
5. ~~Police escalation while wanted (more squads, heavier guns); gangs warn each
   other (shared awareness).~~ Done 2026-12-13.
6. ~~Cars: destructible cars (burn, then wreck); running people over, governed by
   stance (never in Covert, since it draws attention; Ready and Aggressive
   may); drive-by shooting from inside; enemies and police arriving by car.~~ Done 2026-12-13.
7. ~~Emergency services (Chris's new idea): fire crews come to put out burning
   cars; ambulances and paramedics tend to the injured and dead.~~ Done 2026-12-13.
8. ~~Crowds: smoother, more natural movement; gathering at a scene; gawking at
   bodies.~~ Done 2026-12-13.
9. ~~Sub-group follow-ups (not mentioned, so in, lowest priority): hotkeys, more
   than two groups, markers on the map.~~ Done 2026-12-13.
10. ~~Balance tests and tuning: anything that helps (harness in CI, presets).~~ Done 2026-12-13.

Pushed back by Chris: stairs drawn with steps and rail; fire escapes, ladders
and roof bridges; lampposts, windows and doors (don't exist yet); grenades,
smoke, flashbangs, melee, shields, mines (partly visual); skills such as
lockpicking, hacking, hotwiring (need gated areas and buildings first); loot
follow-ups; more mission types.

## Batch picked by Chris (2026-12-13 18:20 ET), from the queue
- [x] #7 Police awareness: suspicion meter and cooling like gangs.
- [x] #2 Trains part two: turn round at a short line's end; gangs and police
  ride; trains give cover and can be shot.
- [x] #8 Controls: drag an agent's button onto the map to send just them;
  camera bookmarks; preview orders while paused.
- [x] #9 Movement: squads jamming in narrow alleys; sim in a Web Worker if
  phones lag.
- [x] #6 Richer maps: districts, landmarks, less of a grid.

## Behaviour and awareness (Chris, 2026-12-13)
1. ~~Guarded zones ("hornet nest"): a compound, building, car or object whose
   defenders get far more aggressive the closer you come; several levels.~~ Done 2026-12-13.
2. ~~Covert agents walk the streets unnoticed; watchful squads grow suspicious~~
   done 2026-12-13 (see decisions: Awareness as a per-gang meter).
3. ~~Awareness rises while seen and cools off out of sight~~ done 2026-12-13.
   Follow-ups: Chris to judge the timings (AWARE in combat.ts); police could use
   the same meter; gangs telling each other (shared awareness across gangs).
4. Pick-up list: tap a body to see what it carried and choose what to take
   (today: each weapon drops as its own box, picked up by walking over it or
   tapping it).
5. Location orders follow-ups: Chris to play with Fire here, Guard, Patrol and
   riff on them (drag to set the ring size? patrol along a drawn route?).
   Nothing to destroy yet, so Fire here on a car only rattles whoever hides there.
6. Vehicles follow-ups: hitting people, cars that break or explode, enemies
   and police arriving by car, hotwire delay, drive-by shooting (decide).
7. Tune behaviour follow-ups: escalation factors join the panel with guarded
   zones (item 1); not yet exposed: civilian crowd numbers, agent base speed,
   cover-seek radius, ammo top-up delay. Named presets (e.g. "jumpy gangs")
   if Chris wants them.

## Carried over
- Decide real-time versus pause or slow motion after playtesting (2026-12-13:
  pause or slow on first contact is in, default pause; see decisions).
- Decide where the long-term repo lives (GitHub or Gitea).
- Camera: optional minimap rotation with the camera; saved camera bookmarks.
- Dispatch: let a drag on touch also draw the formation width (line length).
- Movement: check squads in 2-wide alleys and doorways; local avoidance if they jam.
- Run the sim in a Web Worker if phone frame times call for it.

## Balance watch (2026-12-13)
- Presets measured (12 seeds, 4 agents vs 2 squads): Forgiving 92%, Built-in
  50%, Hard 33%. Busy city two squads: 75 / 58 / 25%. Mission +2 squads with
  police stays at 25-42% for the straight-line bot; the bot takes no detours,
  so that number is a floor, not the player's experience.
- Bystanders are never hurt in the bot runs (stray rounds rarely reach them);
  watch whether that holds in real play.
- With the enemy reaction delay, all-SMG squads win 83% close in (was 30%).
  Consider scaling the delay with distance (instant inside ~6 m) if fights feel
  too easy after Chris plays.
