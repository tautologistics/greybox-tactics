# Roadmap

Feature milestones in build order. Each one ends with something playable in the
graybox and a "done when" check, so it can be tested and vetted before the next
starts. Ideas not yet placed live in `ideas.md`; the current milestone's work
items are in `tasks.md`.

Principles that hold across milestones (see `decisions.md`):
- Mechanics first; graybox visuals until M9.
- Deterministic sim (integer maths, seeded RNG, replayable), so balance and
  regression checks can run headless.
- Theme-neutral engine: weapons, tech, skills, events and their numbers live in
  content data, not in sim code.

## M0 Movement and camera (done 2026-12-12)
Pathfinding, dispatch, formations, arrive-together, waypoint routes, camera and
controls on touch and mouse, minimap.

## M1 Senses and awareness (in progress)
- Fog of war: map unknown until seen; explored areas stay dimly known; line of
  sight from agents, blocked by buildings.
- Events with kinds (gunfire, explosion, alarm, siren), loudness and lifetime,
  defined as content data.
- Minimap: sharp blips for events your agents can see; radar echoes, with
  position uncertainty, for events only heard; unexplored areas look unknown.
- Crowds v1: distant novelty draws curious onlookers; close danger makes
  people back away or run.
Done when: exploring reveals the city, events read clearly on the minimap
whether seen or heard, and crowds visibly react, all replayable bit for bit.

## M2 Combat core (built 2026-12-13; waiting on Chris's playtest; no CI yet)
- Weapons as data (range, accuracy, rate, damage, noise, ammo); health; line of
  fire; cover from the map (half and full).
- Stances: covert, ready, aggressive, deciding how units move and when they
  engage.
- Simple hostile squads with patrol and react behaviour; police response.
- Fallen units drop weapons; pick up.
- Firefight feedback in graybox: muzzle flashes, tracers, hit markers, light
  flashes.
- Subgroups: per-unit toggle (none / 1 / 2), selecting one selects its group.
- Balance harness: headless scripted matchups report win rates.
Done when: a 4-v-4 skirmish plays out with stances and cover mattering, gunfire
feeds the M1 crowd and minimap systems, and the harness runs in CI.

## M3 Verticality (rooftops slice done 2026-12-13)
- Multi-level navigation: rooftops, fire escapes, bridges, stairs, ladders as
  linked layers.
- Height changes sight lines, cover and accuracy (sniper advantage).
- Camera and selection work cleanly across levels.
Done when: a sniper can climb to a roof, see further and hit harder from there,
and squads path across levels without getting stuck. (Placed early because it
changes map and path data that later milestones build on.)

## M4 Agents, loadouts and arsenal
- Stats (accuracy, reflexes, perception, intelligence, resistance, stamina,
  speed) and skills (lockpicking, breaking in, hacking, hotwiring).
- Loadout capacity from strength and endurance; weight slows agents.
- Arsenal breadth: melee (knives, swords), riot shields, grenades, smoke,
  flashbangs, mines, tripwires, surveillance, drones, snipers, machine guns.
- Trade-offs so no build or loadout is best at everything (checked with the
  balance harness).
Done when: two differently built squads play differently, and the harness shows
no dominant loadout.
Status 2026-12-13: stats, four builds, weight, squad sheet and a weapon retune
done; rifles win open streets, rifle + shotgun wins close quarters, SMGs are the
all-rounder (suppression, gangs moved to a machine pistol).

## M5 Living, destructible map and vehicles
- Breakable street props (lampposts, windows, doors blown in, cars disabled or
  exploding); changes update navigation and line of sight.
- Map events feed the event system (car alarms, explosions, sirens).
- Vehicles: drive, carry agents, can be hotwired. (v1 done 2026-12-13: traffic,
  boarding, driving by road, exit. Left: run people over, cars that break or
  explode, enemies and police in cars, hotwire time.)
- Time and events change the map over a mission.
Done when: a firefight leaves a visibly changed street and new routes, and a
squad can steal a car and drive off.

## M6 Mission loop
- Objectives (assassinate, extract, steal, escort, hack), win and lose states,
  extraction. (First slice built early, 2026-12-13: eliminate a guarded target
  and extract, with win and lose screens.)
- Found tech on bodies: weapons usable at once, other tech unknown until
  researched.
- Between missions: research, agent progression, loadout management.
Done when: a full mission plays from briefing to debrief and rewards carry into
the next.

## M7 Procedural maps and campaigns
- Richer generated cities: districts, landmarks, vertical structure, varied
  streets.
- Generated objectives and mission chains forming a campaign.
Done when: seeds produce varied, sensible missions and a short campaign can be
played start to finish.

## M8 Online play
- Authoritative server running the same sim; each player receives only what
  their units can see.
- Co-op first, then competitive.
Done when: two players finish a co-op mission over the internet without desyncs
or fog leaks.

## M9 Theme packs and presentation
- Content packs define weapons, tech, skills, ladders, events and assets
  (models, animations, lighting, sounds, music).
- First art pass for the cyberpunk theme; a second theme (e.g. a Western) to
  prove the split.
Done when: switching packs changes the game's content and look without code
changes.

Open decisions to settle along the way: real-time versus pause or slow motion,
campaign versus multiplayer focus, long-term repo home.
