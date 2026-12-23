# Tasks

## Next (2026-12-15)
- Engine/theme split (Chris, "sooner than later"): one public repo. Engine (outside themes/) under an open licence; themes/ holds all data and theme pieces, free for non-commercial use, commercial use needs a licence from Chris (his words, 2026-12-15: no new repo; the current theme is a starter pack, the commercial game is refined privately elsewhere). Plan revised 2026-12-15 (kept outside the repo, in the project's files): suggests Apache-2.0 engine, PolyForm Noncommercial 1.0.0 for theme code and data, CC BY-NC 4.0 for theme assets, SPDX lines and a boundary test. Go-ahead given 2026-12-15 19:30 ("Then yes, I would like to establish that split with a theme loader"). Phase 1 done: tools/theme-inventory.ts writes docs/theme-inventory.md (every src/content export and every hard-coded/fixed mark in the rules book, tagged engine or theme; test/themeInventory.test.ts keeps it current). Phase 2 done 2026-12-15: content moved to themes/starter/content, engine reads it through `#theme/...` (package.json imports; THEME=<name or folder> at build), no engine defaults (Chris: the starter is the default theme). Saves and replays carry a theme stamp and refuse another theme or other values. Phase 3 done 2026-12-16 (Chris picked Apache-2.0): LICENSE, NOTICE, COMMERCIAL.md, themes/LICENSE.md (PolyForm Noncommercial 1.0.0), docs/LICENSE.md (CC BY-NC 4.0 for the rules book and theme inventory), README Licensing, SPDX first lines, boundary test. Licensor is the GitHub account tautologistics (Chris, 2026-12-16: "Keep tautologistics"). Phase 4 (animation data), phase 5 (look and sound) and phase 7 (rules book to themes/starter/rules) done 2026-12-17. Phase 6 batch 1 (named sim constants) batch 2 (chapter 3, combat) batch 3 (chapter 2, agents) batch 4 (chapter 4, gangs) batch 5 (chapter 5, police), batch 6 (chapter 6, city) and batch 7 (chapters 1 and 7, world and play) done 2026-12-17, so phase 6 is done. Phase 8 settled 2026-12-17 (Chris): behaviour code stays in the engine; the theme holds parameters, weights, audio, graphics, models, storylines and scenarios. The map generator's recipe numbers moved to the theme (CITY_HEIGHTS, CITY_RECIPES), so the split is done. Storylines and scenarios go under themes/ when they exist.
- Game corner rounding stays as it is (Chris, 2026-12-16: "The game corners are fine the way they are, just don't worry about it right now"); the lab corners are not carried over.
- Red light under the ladder: an artifact that went away (Chris, 2026-12-16); nothing to do.

## Walking down building flights (2026-12-20)
- Done 2026-12-20: feet stand on each tread's two drawn half steps (height.ts flightTreadY), for anyone on the flight or its foot whatever level the unit is on; a figure put down stands its feet on the floor; standing feet don't slide over a step's edge.
- Done 2026-12-23: the leg behind no longer folds coming down a wall stair (walker carries the hips on over the lower foot; standing legs never drawn folded after the spring). Wall stair 0.68 s to 0.05 s; fire escape still folds about 0.6 s (was 1.07).
- Done 2026-12-23: setting off mid-swing, the foot swings from where it stood over what is left of the swing (Foot.swingFrom), only when the figure stood still the frame before (applied to every swing it hurt steady gaits, as the earlier rewind tries did). Left: a slow first step can still go two treads up (0.6 m), the hips rising 7 m/s as it lands.

## Squad tactics (Chris, 2026-12-19, "at some point, let's track this")
- Today one button sends agents to take cover. Expand it into a set of tactics: cover, advance, retreat and flank, with aggressiveness levels.
- Open question (his words): "whether it's more just straight interact, like straight controls, and the person playing is responsible for all tactics directly, or if it might be more fun or interesting to operate optionally at higher levels, almost like macros."
- Either way police, enemy agents and gangs need the same tactics, choosing for themselves when to take each one ("they'll need to operate on their own and decide when to take different strategies").
- 2026-12-20 first cut done (see decisions): advance, fall back and flank as one-shot orders and buttons, halves taking turns; gangs and police choose them. Still open: Chris's control question; enemy agents (no such side yet); covering fire on purpose (suppression aimed by the covering half); tuning after Chris plays.
- Not started; nothing decided.

## Open from the refactor (2026-12-14)
- The view split and renames are checked by tests and the jsdom smoke run
  only; they still need a look in a real browser.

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
5. ~~Stairs read as dark slabs (Chris asked what they were): draw steps and a
   rail.~~ Done 2026-12-17: real flights along the wall (see decisions).
4. Balance the HEIGHT numbers once Chris has played.

## Climbing and terrain (Chris, 2026-12-17 20:43 ET: "That I'd like to explore now")
Plan: /mnt/project-files/cyberpunk-tactics-plans/climbing-and-terrain.md.
1. ~~Per-tile floor heights and the step rule~~ done 2026-12-17.
2. ~~Real stairs: flights along the wall, drawn as treads with a rail~~ done 2026-12-17.
3. ~~Ladders (slow climb, no shooting on them, drawn as ladders) and fire escapes.~~ done 2026-12-17.
   ~~Two units on one ladder overlap~~ done 2026-12-20 (climbBlocker; see decisions).
   ~~Fire escape stood on at a middle platform, drawn as zigzag flights~~ done 2026-12-18 (see decisions).
   Open: the climbing figure and platform tap need a look in a real browser (jsdom only here).
4. ~~Bridges between roofs at any height.~~ done 2026-12-17 (roof bridges; footbridges kept).
5. ~~A raised quarter (one per city of 192 m and up, 6 m higher, retaining
   wall, road ramps, public stairs, grass and brush as half cover).~~ done 2026-12-18 (see decisions).
   Open: needs a look in a real browser (the height mesh, picking on and below
   the wall, units walking the ramps and stairs). ~~The camera does not fade the
   wall when it hides an agent in the street below it.~~ done 2026-12-20 (cutaway;
   needs a look in a real browser).
   ~~Stairs entered from the side, the jump at either end and the squat~~ done
   2026-12-18 (landing, along-the-run rule, half-step treads, footY; see decisions).
   Lab: Carved stairs and Fire escape loops added the same day. Open: the fire
   escape climb in play is the client's escapeRoute, not the lab's walker, so the
   lab loop shows the walker on that layout rather than the game's own climb.
6. Rules chapter text for each step as it lands.

## M4 done so far (2026-12-13)
- Builds, weight and the squad sheet (see decisions 2026-12-13 Agent builds).

## M4 left
0. Chris to try the squad sheet and the four builds: do they play differently,
   is the scout too fragile, is the heavy too slow.
1. ~~SMGs weak in every bot fight~~ done 2026-12-13 (suppression, gang machine
   pistol, SMG buff; see decisions). Chris to judge whether the SMG now feels
   like the all-rounder and whether the violet mark reads.
2. Skills (lockpicking, hacking, hotwiring) once there is something to use them on.
3. Arsenal breadth: ~~grenades, smoke, flashbangs~~ (done 2026-12-15), melee,
   shields, mines. Grenade open points are in themes/starter/rules/09-open-points.md.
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
4. ~~Pick-up list: tap a body to see what it carried and choose what to take~~
   done (guns 2026-12-13; grenades, charges and mines 2026-12-20).
5. Location orders follow-ups: Chris to play with Fire here, Guard, Patrol and
   riff on them (drag to set the ring size? patrol along a drawn route?).
   Nothing to destroy yet, so Fire here on a car only rattles whoever hides there.
6. Vehicles follow-ups: ~~hitting people, cars that break or explode, enemies
   and police arriving by car, drive-by shooting~~ done 2026-12-13; hotwire
   delay still pushed back.
7. Tune behaviour follow-ups: escalation factors join the panel with guarded
   zones (item 1); not yet exposed: civilian crowd numbers, agent base speed,
   cover-seek radius, ammo top-up delay. Named presets (e.g. "jumpy gangs")
   if Chris wants them.

## Natural turns (Chris, 2026-12-15)
- [x] Round off corners: walkers curve from one stretch onto the next instead
  of pivoting on the waypoint, wider when running (decisions 2026-12-15).
- [x] Planted outside foot: a change of direction pushes off the foot on the
  outside of the turn, firmly planted, especially running ("when walking, not
  so much"). Needs the gait (animation lab, live figures) to know a turn is
  coming and which foot is outside.
  Lab done 2026-12-15: the Corners station sets the outside foot wider on
  each bend (Outside foot out). Play done 2026-12-16: live figures plant the
  outside foot and bank into bends with the lab's helpers.
- [x] About-turn: brake, pivot or step round, push off back. Lab 2026-12-15;
  play 2026-12-16 (sim stands to turn, figures play the lab's turns).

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

## Car driving (2026-12-20)
- Done 2026-12-20: front-wheel steering for every car (see decisions, Front-wheel steering for every car).
- Still open: corners at the map's edge (no road beyond) are tight enough that most cars take them in two or three goes; inner crossings are one sweep. Rounded curb corners would let them sweep; game corners stay square for now (Chris, 2026-12-16).
- Still open: turning round in a street takes some 10 to 15 s (five or six moves at 1.6 m/s back); real but slow for fleeing traffic. Shorter, wider-lock moves or a faster back-up speed would shorten it.

## Saved views (Chris, 2026-12-21, "a future interaction or UX improvement")
- The V1-V3 buttons are dropped for now (F2-F4 keys stay). Later: a way to save, overwrite and clear camera views, and quickly jump to saved or preset views for a map ("set viewport like macros or jumps"). His point on the old buttons: "there needs to be a mechanism to set them or unset them or set them to a new view."
- Not started; nothing decided.

## Next five, in order (Chris, 2026-12-21: "Let's take them in order")
1. Mission kinds. Done 2026-12-21: eliminate, escort, rescue, sabotage (a vehicle); 2026-12-22: sabotage of a device or a building (fixtures). Subdue and extract with the shock lasso done 2026-12-22 (decisions.md). Item 1 complete; next the turn-based side branch, then item 2.
2. Squad tactics as macros: settle direct control vs higher-level orders (see Squad tactics above). Chris 2026-12-23: macros on top of the existing controls, either or both. First cut done 2026-12-23: four squad plans (src/modes/realtime/sim/plans.ts). Open: tuning after Chris plays; plans for gangs and police; drawing a plan's spot and halves on the map.
3. Saved camera views (see Saved views below).
4. Police escalation: more squads and heavier weapons the longer the squad stays wanted.
5. Animation polish: the wall-stair leg fold and the mid-swing start (see Walking down building flights). Done 2026-12-23 (Chris: "Let's fix #3 and then go for the macros"); next squad tactics as macros.
- Side branch next, once item 1 is finished (Chris, 2026-12-22: "after this number 1 is finished ... a quick branch"): a second, turn-based game type on the same engine and renderer (action points, move ranges, cover, hit chances, overwatch), as a test of the engine/theme split. Genre mechanics only; no other game's names, characters, art, UI look or levels.
- Smoke: "tapping a train did not send the squad to board" failed once (last command 'exit') and passed on rerun; timing-dependent.

## Themes (2026-12-22)
- Two themes in main: starter (real time) and turns (turn play), switched in the view picker's Game list. Each changes on its own now.
- Open: rules-index and theme-inventory only generate for the starter; turns/rules/08-tunables.md is a copy that will drift. Make both tools run per theme when the turns theme's values start to differ.
- Turn play next steps (the turns theme): hunker/reload actions, cover markers on tiles, roofs and stairs in reach (ground only now), missions in turn play, police.

## Engine/modes split (Chris, 2026-12-22; plan .context/engine-modes-split.md)
- Phase 1 done 2026-12-22 (mode interfaces, turn mode moved whole, real-time tick order out, per-mode rules, boundary test).
- Phase 2: engine events in place of direct calls into real-time reactions (police heat, alerts, noises, incidents) from fighting, grenades, carDamage, fixtures, riding, driving; then gangs, squad, police, civilians, tactics, awareness, emergency, mission, nerve, loadout's stances move to src/modes/realtime/sim. Shrink ALLOWED in test/engineBoundary.test.ts as each goes.
- Phase 3: real-time HUD, orders, stances, mission HUD to src/modes/realtime/client.

## Next after the engine/modes split (Chris, 2026-12-22)
- Built 2026-12-22 (rules 7.14a; waiting on Chris trying it): an eyes-on inset beside the minimap, "an eyes on view from an agent. So we could see them advancing, aiming their gun, seeing what they see, in another little like heads up display". A second camera at the selected agent's eyes rendered into a small viewport; easy to switch off.
