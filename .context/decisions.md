# Decisions

## 2026-12-13 Awareness as a per-gang meter
Chris asked for covert agents who don't draw attention unless a scenario has
lookouts, and a GTA-like awareness that rises while seen and cools off out of
sight. Each hostile group has a `Heat` record (meter 0..1000). Recognised on
sight: not Covert, fired in the last 20 s (`wanted`), or meter >= 500. Being
seen or shot by agents sets it to 1000; a noise alone alerts without raising
it, so the gang hunts the spot but doesn't shoot Covert agents (`isEnemy`
checks `knowsAgent`). Watchful = has a living lookout or is the mission's
guard group; only they fill the meter from Covert agents. Draining starts 2 s
after the last sighting once the hunt has stopped (25 s without a target).
Contact pause now ignores unaware gangs while every agent is Covert, and
police who aren't hunting, so walking past people doesn't stop the game.
Probe: a Covert squad crossing the city drew no fights in 2 of 3 seeds.

## 2026-12-13 Vehicles v1
Chris asked why the street boxes never moved, then "Build vehicles". Cars are
sim entities (`src/sim/vehicle.ts`, numbers in `src/content/vehicles.ts`).
Parked cars are stamped into the map as low blocked cells (half cover, block
paths); moving cars are not, and steer on fixed lanes (right-hand traffic, two
lanes each way on the 6-tile roads) with a waypoint plan through crossings.
Traffic uses its own RNG stream so turning choices don't shift other sim
randomness. Riders follow the car, are skipped by vision and targeting, and
can't fire: simplest safe rule for now, revisit if drive-by fights are wanted.
Curb parking only (road tiles 0 to 1) so crossings stay clear for traffic.

## 2026-12-12 Waypoint routes as one concatenated path
Chris asked for multi-waypoint orders: a plain click replaces the target,
a modifier adds waypoints. Mouse uses Shift (also with right click and right
drag). Touch uses a Route toggle: the first tap starts a new route, each tap
after adds a waypoint, matching "click, then Shift+click" on desktop.
In the sim a queued move (`queue: true`) appends a leg from each unit's
current goal to its new slot. Slots for the new leg are assigned from the
units' previous goals, not their current positions, so the formation stays
consistent. All legs live in one path, so units pass through waypoints
without stopping and arrive-together pacing covers the whole route. `legs`
records each leg's target and end index so a stuck unit re-routes to its
current leg and keeps the rest; a unit crowded at an intermediate waypoint
skips on to the next leg.

## 2026-12-12 Mechanics and controls before anything else
Chris: gameplay mechanics come first; gray cubes in a gray box world are fine.
Priorities are pathfinding, intelligent dispatch, group formations, and the
control and camera UX. Any failure there "really impedes the enjoyment of the
game". No graphics, animation or sound work until these feel right.

## 2026-12-12 Solo build with agents
Chris builds this himself with agents. Keep tooling text-first and verifiable
from the command line (`npm run check`), so agents can check their own work.

## 2026-12-12 TypeScript deterministic sim, separate from rendering
Integer millimetres, 20 Hz fixed tick, seeded xoshiro128**, FNV-1a state hash,
commands in and state out. The client only reads state and issues commands.
Reason: replays, tests and desync checks now; a server can run the same sim
for online play later. Rust/WASM stays an option for hot systems.

## 2026-12-12 Grid A* now, navmesh later if needed
An 8-way tile grid (1 m tiles) with octile A* and line-of-sight smoothing is
enough for a 128 m city block and is easy to make deterministic. Revisit when
levels get multiple floors or much larger maps.

## 2026-12-12 Formation slots: legal, reachable, visible, spaced
Slots are placed from the formation shape, then any slot that is blocked,
unreachable, hidden from the order point or too close to another is moved to
the nearest good tile (BFS from the order point). Units take slots by optimal
assignment (Hungarian) on distance. Reason: orders against walls must not
send agents into buildings or around the block.

## 2026-12-12 Arrive together by target tick
Each unit's speed is set each tick so it reaches its slot at a shared target
tick. Earlier versions (static speed, closed-loop group ETA) arrived 18 ticks
apart or deadlocked.

## 2026-12-12 Camera: one rig, many inputs
Target point, yaw, pitch (24° to 89°) and distance, eased toward targets;
direct manipulation (drag, pinch, twist) moves target and view together so the
ground stays under the finger. Perspective by default, orthographic toggle.
Every camera action has a touch path and a keyboard path.

## 2026-12-12 Pause stays open
Prototype has pause and ¼× to 2× with orders allowed while paused, so
real-time versus pause can be decided after playtesting.

## 2026-12-12 Mouse: wheel tilts, modifier+drag pans
Chris asked for a modifier to grab-pan with a mouse and for the wheel to tilt.
Wheel = tilt (pitch 12° side view to 89° top-down), Ctrl/Cmd+wheel and pinch =
zoom at cursor, Alt+wheel = the other of tilt/zoom, Shift+wheel = rotate.
Space+drag and Ctrl/Cmd+drag pan like one finger; a Space tap still focuses.
A setting puts the wheel back on zoom.

## 2026-12-12 Theme-neutral engine, content as data
Chris sees this as a general engine for many themes (cyberpunk now, a Western
another time). Weapons, tech, skills, capabilities and their upgrade ladders
and prerequisites should be defined in data files, and so should assets
(models, animations, sounds, music), so a theme can swap them. Not needed from
the start. For now: keep theme names and numbers out of sim code, load them from
data. Don't build a full modding system until there is a second theme.

## 2026-12-12 Fog of war lives in the sim
Vision (visible now, explored ever) is computed in the deterministic sim at 5 Hz
from agent tiles, not in the renderer, so replays match and a future server can
send each player only what they see. Explored and visible bits go into
snapshots. Heard-only events carry a fuzzed position (hash of the event id, no
RNG draw) so the true spot is never needed to draw an echo.

## 2026-12-12 Event kinds are content data
`src/content/events.ts` holds each kind's hearing range, fear range, curiosity,
watch distance, lifetime and colour. Sim code reads the table and names no kind.
First step of the theme-neutral content split.

## 2026-12-12 Fog styles to compare; default keeps the city alive
Chris felt greying out buildings out of sight loses the life of the city; what
should be hidden is strategic intel (enemies, exact event spots), and this needs
experimenting. Settings offers Intel only (default: city fully shown, civilians
everywhere, events need sight or sound), Explored, Full and Off. The minimap
shades outside current sight in Intel mode so the sight edge still reads.

## 2026-12-12 Bigger default city and sight
Chris found 128 m claustrophobic. City size is a world option (128/192/256 m,
default 192 in the client; sim default stays 128 so old replays match). Sight
radius 22 -> 28 m. Large minimap (220 px) is the default.

## 2026-12-12 Combat numbers are content data
`src/content/combat.ts` holds weapons (range, damage, cooldown, accuracy,
falloff, moving penalty, noise event), unit types (health, weapon rotation,
spotting range, tactics) and stances. The sim names no weapon or stance. Hit
rolls use the seeded RNG so fights replay exactly.

## 2026-12-12 Stances
Covert: 70% speed, noticed from 45% of the spotting range, holds fire unless
the squad was shot in the last 10 s or given an attack order. Ready: full speed,
fires at will. Aggressive: also closes in on enemies in sight, noticed from 125%.
Starting numbers, to tune after playtesting. Replaced 2026-12-14 (see below).

## 2026-12-12 Target choice: threat versus distance
Each shooter scores enemies in range as tactics x threat minus (100 - tactics) x
distance. Threat is firepower per second, +50% if it is aiming at the shooter,
+33% if nearly dead. Agents start at tactics 70, hostiles 25. An attack order
overrides the score. Targets are re-picked once a second so fire doesn't flicker.
Chris wants this to become a per-agent skill (see ideas).

## 2026-12-12 Cover model
Map tiles 0.7-1.6 m tall are low obstacles (`map.low`): they block walking but
not sight or fire. Cover is read from the tile beside the target on the
shooter's side: low obstacle = half (-25 hit), wall = full (-45); diagonal
shots also count the two side tiles as half. Only a stopped target gets cover.
Fire lines let either end lean one tile sideways, so a unit tucked against a
corner can trade shots and keeps full cover; sight and spotting don't lean.
Penalties and the 4 m seek radius are content data. In probes about a quarter
of shots now land against a covered target, up from 2% before leaning and the
extra sidewalk furniture. Map generation changed (sidewalk furniture), so
replays from before this commit play on a different city.

## 2026-12-12 Hostiles are intel
Under any fog style but Off, hostiles (alive or fallen) show in 3D and on the
minimap only on tiles the squad can see now, matching the "hide what matters to
strategy" direction for fog.

## 2026-12-12 Loot and weapon choice
Units carry `inv` (up to CARRY_MAX 4, no duplicates) with `weapon` the one in
hand. On death every carried gun becomes a ground drop. Only agents pick up:
automatically within PICKUP_REACH 1.2 m, or by a `pickup` order that sends the
nearest selected agent that can carry it. Before each shot an agent with more
than one gun picks the one with the highest hitChance x damage / cooldown at the
target's range; a swap costs SWITCH_TICKS (0.4 s) instead of a shot. Targeting
and cover seeking use the longest carried range. Shotgun cooldown went from 22
to 18 so it beats the long rifle inside about 8 m.

## 2026-12-12 Ammo
Each weapon kind has `mag` and `reload` (ticks). Units keep `ammo[]` indexed by
weapon kind (full for guns not carried, so the array never needs resizing) and
`reloading` = kind + 1 while a reload runs, with the time left in `cooldown`.
Reserve ammo is unlimited for now. When the gun in hand is empty, a unit draws
a loaded carried gun that reaches the target (an 8-tick swap) before it would
reload. After TOPUP_AFTER (30) ticks with no target it reloads the hand gun,
then spares; a spare's top-up is cancelled if a target appears. Drops keep the
rounds left in the gun.

## 2026-12-13 Police
Police (unit kind 3) are neutral law: firing any gun makes the shooter
`wanted` for 400 ticks; police treat wanted units as enemies and wanted units
treat police as enemies (so agents who have fired will shoot at police, and
hostiles who fired too). An attack order makes its target fair game regardless.
Events with `police: true` (gunfire, explosion, alarm) report trouble: a squad
already on a scene within 40 m stays longer and goes to look; otherwise one
dispatch per scene, capped at 9 officers. Squads spawn on a road 30-55 m away,
preferring tiles the agents can't see, make a siren event and walk in; after
a quiet `stay` they walk back and the living leave the map (units can now be
removed; unitById binary-searches when ids are no longer dense). Police
gunfire doesn't report. `police` is a world option, off by default in the sim
(tests, harness) and on by default in the client.

## 2026-12-13 Subgroups are client-side selection
Subgroups only change what a selection gesture picks (chip tap, number key,
tap on the map, Shift toggles), so the sim and replays don't know about them.
Box select and All still pick individuals, so a subgroup can be overridden
without untagging it. Key U assigns (G was already spacing).

## 2026-12-13 First mission comes ahead of M3
Chris said to keep going and pick the order. A small eliminate-and-extract
mission (an M6 item) was built before M3 rooftops and levels, so the first
playtest has a goal and a win or lose state rather than an open sandbox.
Design: the target is a HOSTILE with 150% health in its own squad (group 900)
with three guards who hold their post instead of patrolling; it's posted at one
of the four crossings farthest from the start. Extraction is one of the three
crossings nearest the start that are at least 20 m from it and no nearer the
target than half the start-to-target distance. Downing the target raises an
alarm (police get called) and alerts its guards. Win = every living agent within
6 m of extraction after the target is down; lose = every agent down. The
mission is a world option (`mission`), off in the sim by default so existing
skirmish worlds and the balance baseline are unchanged, on in the client.
The mission is placed after the hostile squads so it doesn't shift their RNG.

## 2026-12-13 Verticality: roofs as layers linked by stair landings
Chris picked rooftops next. Rather than full multi-level geometry, a roof is a
layer: `map.roof` gives each tile of an accessible building its roof id,
`map.stair` marks landings (a ground tile beside the building, walkable on the
ground and on that roof), `map.roofs` holds each roof's height and landings.
About a third of tall, compact, uniform-height buildings (4x4 or bigger, 16 to
600 tiles) get roofs, from their own random stream so street layouts don't
change. Units carry a `layer`; `isBlocked`, slot legalising, separation and
wall push-out take it. A* runs on two planes (ground, roof) joined at landings
with a climb cost; civilians stay on the ground. A goal's layer comes from the
point: an order on a roof tile goes up. Height effects live in
`content/combat.ts` HEIGHT: sight lines slope between eye heights, a roof
viewer sees over anything lower and gets +1 tile of view per 10 dm (max 16);
a shooter 3 m or more above gets +15 accuracy, +25% range and ignores low
cover; a roof target fired on from below has half cover from the parapet.
Units on roofs don't seek cover. The client draws stairs as one slanted flight
per landing (a ladder in effect for tall roofs), lifts units, bars, paths and
previews, and order picking ray-marches over roof tops. Fire escapes, bridges,
interiors and AI use of roofs are left for later.

## 2026-12-13 Rooftop lookouts and climbing pursuers
Chris picked enemies on roofs next. World option `lookouts` (off in the sim so
the balance baseline holds, on in the client): each hostile group, the
mission's guards included, gets one extra hostile on the nearest accessible
roof (at least 4 m high, within 28 tiles, one per roof) carrying the long
rifle (`LOOKOUT` in content/combat.ts). Lookouts have `post` set: they never
patrol, chase or seek cover, shoot what they can hit, and walk back to their
post if pushed off it. Hostile spotting gets the same height view bonus as
vision, so lookouts spot first; spotting alerts the whole group. Pursuit onto
roofs needed no new code: chase routes to the last seen point, and a point on a
roof tile resolves to that roof's layer. Balance (20 seeds): 4 agents vs 1
squad drops from 95% to 45% with its lookout, vs 2 squads from 55% to 5%; the
mission with 2 squads and police drops from 40% to 35%. The skirmish bot walks
straight at the nearest hostile, often the lookout, so this overstates it; tune
after Chris plays (candidates: a smaller spot bonus for unalerted lookouts, a
lighter weapon, fewer lookouts).

## 2026-12-13 Lookouts softened
Chris asked to soften the lookouts and left the mix to me. Now (LOOKOUT in
content/combat.ts): every other hostile group gets one (`every: 2`), it carries
an SMG instead of the long rifle, takes 15 points off its accuracy
(`aimPenalty`), and gets no height bonus to spotting until it's alerted
(`spotPct: 0`). Balance (20 seeds): 4 agents vs 1 squad with lookout 75% (was
45%, 95% without lookouts), vs 2 squads 45% (was 5%, 55% without), mission with
2 squads and police 40% (same as without lookouts). Bot sweeps showed the
lookout count and weapon matter most; the aim penalty and spotting change on
their own moved the 1-squad case only 45% -> 60%.

## 2026-12-13 Agent builds and loadouts (M4 first slice)
Chris left the next item to me ("Keep going, its pick"). Design:
- Five stats on a 1-5 scale, 3 = ordinary: aim (+5 hit chance per point),
  speed (+8% per point), eyesight (+2 tiles of sight and noticing per point),
  toughness (+15 hp per point), strength (carry 4 + 2 kg per point). Numbers in
  STAT_EFFECT in content/agents.ts.
- Four builds, 15 points each, so each is good at something and poor at
  something: scout {aim 2, speed 5, sight 5, tough 1, str 2}, gunner {3,3,2,4,3},
  marksman {5,2,4,2,2}, heavy {2,2,2,5,4}. Default kits: scout SMG, gunner SMG +
  pistol, marksman long rifle, heavy SMG + shotgun (SMG first so it can fight
  at range; with the shotgun in hand it walked in alone and died first).
- Weapon weight (pistol 1, SMG 3, rifle 6, shotgun 4 kg). `fitKit` trims a kit
  to capacity, CARRY_MAX and no repeats; pickups that would overload are
  refused. Past 50% of capacity an agent slows, down to 75% speed at full.
- Builds apply only when WorldOptions `squad` is given, so the sim default and
  old replays are unchanged in structure; the client always sends the squad
  from Settings (edited on the Squad sheet).
- Group attack orders cap each agent's chase speed at the slowest member's
  (Unit `pace`). Without it the scout ran ahead and was the first agent down in
  19 of 30 bot missions.
- Weapon retune so loadouts trade off (harness, 30 seeds, vs 2 squads with
  police): long rifle fires every 42 ticks (was 30) and loses up to 50 hit
  points inside 10 m (`close`, fading with distance); shotgun falloff 25 (was 35)
  and range 11 m (was 10). Open street: all rifles 57%, all shotguns 3%, default
  kits 23%. Close quarters: rifles 17%, shotguns 27%, default kits 20%. SMG-only
  squads win 3% in both, a known gap (tasks, M4 left).
- Cost: hostiles and police carry shotguns too, and agents without builds lost
  rifle power, so the old unbuilt baseline got harder (4 vs 2 squads 60% -> 40%,
  mission with 2 squads, police and lookouts 30% -> 17%). The default built squad
  on that mission is at 27%, close to where the game was before.

## 2026-12-13 SMGs get a job
Chris: "Fix SMGs next". Why they lost: their low accuracy was flattened by cover
(about 8% to hit a unit behind a wall at 12 m), and gangs carried the same gun,
so every SMG buff made the enemy deadlier too and outcomes didn't move.
Tried in bot fights (30 seeds, vs 2 squads with police) and dropped: cover as a
percentage of hit chance instead of flat points, rattled units firing slower,
suppression splashing onto neighbours. None changed SMG squads' results.
Kept:
- Suppression (SUPPRESS in content/combat.ts, weapon `suppress` per shot: pistol
  4, SMG 10, rifle 6, shotgun 8, machine pistol 10). Builds up on the target hit
  or miss, drains 1 a tick, costs up to 30 hit points of aim at full, and at 60+
  hostiles and police stop pushing toward the last place they saw you. Client
  draws a violet tick right of the health bar from 25. On its own it only moved
  SMG squads from 3% to 7-17%, but it gives the SMG a support role.
- Gangs now carry a machine pistol (old SMG numbers, 16 m range, 2 kg, green)
  instead of the SMG; lookouts too. This decouples the agents' SMG from enemy
  strength.
- SMG buffed: damage 11 (was 9), accuracy 75 (was 70), falloff 12 (was 14).
  Picked from four strengths: 12 damage + 78 accuracy + 20 m range made SMG squads
  win 70/77% (dominant).
Result (open / close quarters): all SMGs 47/30, all rifles 53/17, rifle + pistol
50/3, default kits 47/30, all shotguns 3/20; mix probe: 2 rifles + 2 shotguns
30/47, 2 SMGs + 2 rifles 50/13. No loadout wins both. Difficulty: 4 agents vs 2
squads with police 23% -> 57%; mission with 2 squads, police and lookouts:
default built squad 23% (27% before, within noise).

## 2026-12-13 Time to think, see-through buildings, location orders
Chris: fights were over before he could react, and tall buildings hid the
action. Decided:
- First contact pauses by default (Settings: slow to 1/4x, or keep going). A
  contact is an enemy or officer seen for the first time, or a hit on the
  squad. 15 s of game time must pass before the next one, so a running fight
  doesn't keep stopping. Client-only (not in the sim), so replays and balance
  are unaffected.
- Enemies take REACTION.base (24) + up to spread (12) ticks, by unit id, before
  their first shot when they go alert, unless reloading. A sim rule so the bot
  harness measures it.
- See-through buildings: any building taller than 2.2 m that the line from the
  camera to a living agent, or to a visible enemy within 30 m of an agent,
  passes through is drawn as a faint ghost. Checked every 3rd frame. Client only.
- Location orders as a sim duty on the agent (duty, dutyX/Y/R, dutyLeg, dutyT),
  cleared by any move, stop, attack or pickup order:
  - Fire here: zone 3 m. Targets any hostile or officer in the zone in line of
    fire, alerted or not, whatever the stance; with nothing there, shoots the
    spot itself (shots with to=0 landing within 1.5 m) and adds the weapon's
    suppression to, and alerts, hostiles and police within 3 m of where it lands.
    Agents hold position and only close in when no carried gun reaches the spot.
    Firing makes the agent wanted, like any shot.
  - Guard: the first agent holds the tapped tile, others stand 1.6 m round it.
    Fights anything that is an enemy inside the ring (covert guards fire only at
    enemies inside it), chases visible intruders inside the ring up to 4 m past
    it, then walks back.
  - Patrol: eight ring points (integer unit vectors, no trig), snapped to
    walkable street tiles; agents start spread round the ring and stop for a
    fight, walking on 3 s after it ends.
- Keys: X C V were taken by formations, so Y steps Fire here, Guard, Patrol, off.
Balance after the reaction delay (30 seeds; before -> after): 4v2 47 -> 50;
4v2 police 57 -> 60; mission +2 squads, police, lookouts 27 -> 30; default
built squad 23 -> 27. Loadouts open: default 47 -> 43, SMG 47 -> 47, rifles
53 -> 63, shotguns 3 -> 10. Close: default 30 -> 60, SMG 30 -> 83, rifles
17 -> 17, shotguns 20 -> 43, heavies 50 -> 80. The delay favours whoever is
already close, so SMGs now dominate close in. Left as is until Chris plays;
if it feels too easy, shorten REACTION or scale it with distance.

## 2026-12-13: Contact pause once per fight; drag sets order rings
Chris reported Fire here / Guard / Patrol "stuck" after one cycle. The sim
kept running orders correctly (probe: patrol cycles legs, moves clear orders);
the cause was the contact pause re-firing every 15 s as new enemies or police
came into sight, so the game sat paused with only a short toast. Now it pauses
once when a fight starts and not again until 20 s pass with no enemy in sight
and nobody hit, and an amber Paused bar with a Carry on button stays up while
paused. The 6/10/16 m ring button is gone: with an order armed, the press is
the centre and dragging before release sets the radius (2 to 40 m; a plain
tap gives Fire here 3 m, Guard and Patrol 10 m). On touch, an armed order
skips the long-press facing path.

## Tuning panel edits the content tables live (2026-12-13)
The Tune behaviour panel writes straight into the exported content objects
(AWARE, GANG, POLICE_RESPONSE, WEAPONS and the rest), which the sim reads every
tick, so there is no second copy of the numbers. Values are stored as the raw
integers the sim uses; the panel only converts units for display (m, s, m/s).
Changes are kept in localStorage under `graybox-tactics.tuning.v1` as
{id: raw value} and applied at load. A replay records them as `tuning`, but the
sim hash does not include them: replaying with different values diverges.
Values read only when a city is built (lookout hp and spacing, for example) are
marked "next city". The registry lives in the client (src/client/tuning.ts) so
the sim stays free of UI concerns.

## Hold instead of planning while paused (2026-12-13)
Chris: with online play in mind, planning happens under a hold, not a pause.
A unit field `hold` (1 = held by the player, 2 = waiting at a hold point)
stops movement and autonomous route changes (agentThink returns early) but not
firing. Route legs grew a fourth field (stride LEG = 4: x, y, endIdx, hold);
reaching a hold leg's end sets hold = 2 and clears the flag, so one Release
moves the agent on to the next hold point. A hold point at the end of a route
holds back legs queued after arrival. Release re-times arrive-together groups
from the release tick. A held driver keeps the car standing. Commands: `hold`
{ids, on}; MoveCmd.hold marks the new point as a hold point.

## Formation width from the facing drag (2026-12-13)
The facing drag's length past 2.5 m sets the spacing so the formation's
frontage is twice the drag (clamped 0.7 to 6 m spacing); the arrow tip marks
the end of the line. Short drags keep the Spacing setting. Client only.

## Guarded zones as levels by distance (2026-12-13)
A zone is {group, x, y} in `w.zones`; ZONE (combat.ts) holds the radius, ring
shares and escalation factors, all live-tunable. Level by distance: 1 outer
(watchful without a lookout, sight ×reachPct, gain ×gainOuterPct), 2 warning
(gain ×gainWarnPct), 3 core (recognised on sight, reaction ×reactPct). Zone
groups hold their ground (holdsPost = has a zone), hunt ×huntPct and never
chase past radius + leash. The mission group always has a zone; gang hideouts
are a world option (`hideouts`, default 0 headless, 2 in the client) taken from
groups without a lookout, so tests and replays without it are unchanged.


## Pick-up list (2026-12-13)
Drops remember the body they fell from (`Drop.from`). A `loot` command gives
the nearest listed agent the first gun as its fetch and the rest as `Unit.loot`;
after each fetch it moves on, skipping guns that are gone or it can't carry.
Any new order calls off the list. Walk-over pick-up stays on by default
(world option `autoPickup`) so existing play and tests are unchanged; the client
setting turns it off for players who want to choose. With nobody selected, a
tap on a body still opens the list and the nearest living agent goes.

## Wanted level and gang word (2026-12-13)
Wanted points come only from agents hurting people (hits and kills, weighted
civilians and officers over gang members), capped so stars can always be shaken
off; they drain after `cool` ticks with no agent wanted. Level 1 is simply "an
agent is wanted"; levels 0-1 keep the old police numbers exactly, so existing
play and tests are unchanged, and only 2+ swaps in bigger squads, a heavier
weapon rotation, armour, shorter response and timed reinforcement calls to the
first wanted agent's position. Gang word is a delayed message queue
(`w.warns`) so it is deterministic and saveable: a squad that knows the agents
(meter >= know, seen recently) tells gang squads whose centre is within
`reach` of the sighting; they get meter `GANG_WORD.meter` (known on sight, then
cools normally). If the sender is hunting, receivers within `help` are alerted
too. Police groups (>= 1000) and lone units (group 0) are left out.

## Cars: damage, run-overs, drive-bys, arrivals (2026-12-13)
- Damage sources: a missed shot whose stray point lands on a car body, Fire
  here splash, shots at a rider (the car takes 100 - passThrough %), blasts,
  and the squad car's own collisions. Below `burnAt` it ignites: riders bail
  out, traffic drivers spawn as fleeing civilians, the car parks (obstacle).
  After `burnFor` it explodes (explosion event, falloff damage to people and
  other cars) and stays as a wreck. The fire crew (next item) will reset
  `burn` to stop the explosion.
- Run-over rules live on the stance (`runOver` 0/1/2) and are turned into a
  per-car kind bitmask (`Vehicle.ram`) each tick, so vehicle.ts needs no unit
  constants. blockedAhead ignores rammable kinds; runOvers() hurts anyone
  under the body above `hitSpeed`, throws them aside, slows the car, makes
  the driver wanted and raises a 'crash' event (police come).
- Drive-by: isEnemy lets an agent fire from a car if a passenger, or the driver
  once stopped; riders are targetable. Accuracy x driveBy% while moving.
- Arrivals are a world option (default off headless, on in the client) so old
  police timings/tests hold. Police cars start ~arriveFrom along the roads,
  drive to the old arrival tile, unload, and leave with the squad. Gang backup
  (GANG_BACKUP) sends a car of a new gang group (ids from 900) while a gang
  hunts the squad. Police/gang/wrecked/burning cars can't be boarded
  (hotwiring is pushed back).

- 2026-12-13: Ctrl is the order modifier, Cmd and Space pan (Chris: no right-click required). With agents selected, Ctrl+click moves, Ctrl+drag sets facing and, further out, width; Shift adds as waypoint; Ctrl+Shift+click (or Cmd+Shift+click) is a hold point; Ctrl+click on an agent still toggles it; with nothing selected Ctrl+drag still pans. Touch keeps press-and-hold then drag. Ctrl over Cmd because Windows and Linux have no Cmd, and on a Mac Ctrl+click is already a right-click.
- 2026-12-13: No facing on normal waypoints (Chris: it would only last a moment before they turn toward the next leg). Shift+click = waypoint, Ctrl+Shift+click or the hold-point button = stop waypoint; facing and width only matter where the route ends or stops.
- 2026-12-13: Fights last longer (Chris: more time to react and plan; pausing on contact can't work in real-time network play). FIGHT_PACE in content/combat.ts: toughness 150%, damage 85%, fire rate 80%, plus agents 160% extra toughness because longer fights favour the bigger side (two gang squads both get stuck in). 4v1 ~22s→30s, 4v2 ~36s→60s, win rates near the old ones. Suppression per shot scales with 1/rate so pinning per second is unchanged.
- 2026-12-13: Sound is generated with Web Audio, no files (placeholders that draw attention). Listener is the camera target, panned as on screen, muffled out of the squad's sight. Sirens on police/fire/ambulance cars while bringing crews. A two-beep cue when a fight starts replaces the pause by default; "When a fight starts" now defaults to Keep going.
- 2026-12-13: City variety (Chris: not a perfect sterile grid; a few bridges, "too many would be weird"). Merged blocks (MERGE_PCT 12 per 100 blocks, 2x1 or 1x2) and one 2x2 park per PARK_EVERY 30 blocks (16+ blocks) close the streets between them: GameMap.closed, isRoad(x, y, map) skips them, a crossing a park swallows leaves the road graph, cars only use open links. Merges skip the spawn crossing's blocks and the last row/column, and never touch each other, so every open street stays connected. Own rng streams, so streets and roofs elsewhere are unchanged.
- 2026-12-13: Raised walkways are roof layers (RoofInfo.walk) whose open tiles are flagged GameMap.deck: walkable on top for that layer and underneath on the ground. Each end is a 1x2 pillar on the pavement (blocked, the walkway's height, WALK_HEIGHT 5 m) with a stair landing beside it, so the existing landing rule (step from a landing onto a blocked tile of that roof = go up) works unchanged and nobody walking along the pavement is lifted by mistake. On a deck tile a unit keeps its level. A goal point on a deck tile means the walkway (layerAt), since that's what a click there shows. Footbridges: one per BRIDGE_EVERY 20 blocks; one long walkway up a street's middle over a crossing on 25+ blocks. No lookouts on walkways. Elevated roads for cars are not done: cars have no levels yet.
- 2026-12-13: Footbridges redone (Chris: the first ones zigzagged between buildings that weren't close or facing; they should be short straight connectors between buildings immediately opposite each other with opposing faces). Now only: straight across one street, where the same building wall (4 tiles along, at least WALK_MIN_WALL 6 m tall) stands right at the pavement on both sides, directly opposite. Deck over the road at up to 5 m (and 1.5 m under the lower wall); stair heads on the pavement against each wall, a stair beside each. The long mid-street walkway with bent ends is gone.
- 2026-12-13: Long walkway back, straight (Chris: "Add it back straight"). One per city of WALKWAY_MIN 25+ blocks: 2 wide along a street for two blocks over a crossing, its deck over the pavement and the kerb lane (clear of the traffic lanes), a stair head on the pavement at each end and a stair beyond it in line, so it never bends.
- 2026-12-13: Testing ground (Chris: a small skirmish area to test tactics and balance, control gangs and police, tune their mode and aggressiveness, pause, adjust, reset; the opposite of a headless run). A client mode on an 80 m map with no gangs, mission, lookouts, hideouts, civilians or traffic. Placement, posture and clearing are sim commands (place/posture/clear), so they're logged and replayable; Reset rebuilds the same seed and re-issues them. World.posture [gangs, police]: gangs 0 Hold fire (alertGroup ignored unless struck; won't target agents until alerted), 2 Hunt (every 20 ticks each squad is alerted at the nearest agent); police 0 Stay out (no calls, no spotting, act only when struck), 2 Shoot on sight (agents and gang members count as wanted, and they hunt). Placed police squads never leave.
- 2026-12-13: Police vs gangs (Chris: unless a story includes corruption, cops and gangs should be aggressive to each other when there's a battle or weapons drawn). policeFoe: a gang member who is alerted or fired lately is fair game for police, and fights police back. WorldOptions.corrupt (Chris: not just off but aligned): cops and gangs never fight each other, police treat an agent a gang is shooting at as wanted, and every 10 ticks an officer or gang member fighting an agent alerts the other side's squads within 25 m at that agent.
- 2026-12-13: Scroll tilt and rotate inverted by default (Chris), with invertTilt / invertRotate settings.
- 2026-12-13: Raised railway and expressway (Chris: "elevated roads for cars and train systems"). On maps of TRANSIT_MIN 20+ blocks a side: the railway takes one whole open street (random axis), the expressway one on the other axis, both full length, edge to edge. Decks at 6 m (rail, over the 4 middle tiles) and 9 m (expressway, the full 6 tiles); pillars are blocked tiles on both pavements every 12 tiles. Stations on every other segment: a walk roof at rail height over the pavement and kerb (RoofInfo.station), with a stair at each end. Trains and expressway cars run to a timetable, a pure function of map and tick (transit.ts), so they need no state, hash or snapshot; the client draws them and hides them outside vision. Not yet: boarding trains, shooting or wrecking them, ramps joining the expressway to the streets.
- 2026-12-13: Train boarding (Chris: "Board trains next"). A rider has ride = -(track + 1), so every on-foot rule that skips car riders skips them too (no shooting, not targetable, no collisions), and their position is the carriage's each tick (trainRiders, after stepVehicles). BoardCmd {station, lane?}: agents walk to the station's door tile (map Transit station.door, kerb column, middle) and board when a train of that way stands there with stations still ahead; either track from either platform (gameplay over realism). Move while aboard picks the station ahead nearest the target (railOff) and walks on after (railGoal); Exit = next station; end of the line puts everyone off. New unit ints rail/railOff/railGoal are hashed and snapshotted. Client: tap a train (ray against carriage boxes) boards at the station nearest the squad on that line, skipping the line's last stop.
- 2026-12-13: Long walkway removed again (Chris: walkways between buildings should go over a street, not along it; "a good indicator whether you have a valid or a reasonable building connector"). Rule: every walkway crosses a street. Only footbridges remain (straight across one street between facing walls); station platforms run along the railway and are the one exception, as part of the station.
- 2026-12-13: Fights longer again, lucky shots rarely fatal (Chris: in the testing ground 4v4 against gangs "things go south very quickly"; lower enemy HP and damage early "or something", "only in very rare cases are lucky shots quickly fatal"). Burst guard: within FIGHT_PACE.span ticks (1 s), damage past burst% of maxHp (agents 25, others burstOthers 35) lands at burstCut 35%; unit ints burst/burstT, hashed and snapshotted. Toughness 150→200, agents 160→240 (longer fights favour the bigger side, so agents need more). Scripted testing ground 4v4 at 20 m: fight ~14 s→~23 s, first death ~2.4 s→~5.7 s after the first hit, deaths within 2 s of a unit's first hit ~1 in 5→none. Skirmish (24 seeds): 4v1 100%, 4v2 42→54%, police 1 squad 92%, lookouts 46%; loadouts 38–63% (long) and 17–75% (close, rifles/marksmen weak up close). I couldn't reproduce agents losing a scripted 4v4: asked Chris for his setup. Two-squad balance band raised to 0.95.
- 2026-12-13: Enemies scale by mission (Chris: "Scale enemies by mission", after asking for kinder fights early in the progression). There's no campaign yet, so WorldOptions.level is the mission number (0 = base tuning, used by tests and headless runs). ENEMY_RAMP {toughness 70, damage 70, step 10, max 140}: at mission 1 agents' hits on gangs and police do 100/70 as much and their hits on agents 70%; each mission adds 10, base at mission 4. Only agent-vs-enemy hits scale (gang vs police unchanged). Client: settings.level (default 1), shown in the mission toast and result; "Mission N+1" on the result screen after a win advances it; Settings > Mission number; testing ground − / + (restarts the setup). Testing ground, built squad vs hunting gangs at 20 m, 24 seeds: one squad wins 100% throughout, fight 20 s (m1) → 26 (m4) → 40 (m8); two squads win 88% (m1), 54% (m4), 21% (m6), 8% (m8). Later missions will need agent upgrades to keep up.
- 2026-12-13: Squad link (Chris: one agent traded fire while the others sat until fired on; one agent's awareness should be the squad's, taking fire should recruit the rest, gunfire heard should give direction, maybe tied to comms tech). SQUAD_LINK {radius 50 m, recent 3 s, hear 35 m}, no new unit state (uses busyTick, hurtTick, target). assistThink: an idle agent without a shot of its own (no duty, not held) chases the nearest enemy a squadmate within radius is shooting or being shot by, until pickTarget gives it a shot; Covert only once squadHurtTick is recent. squadSees: Aggressive agents close in on hostiles any squadmate within radius can see. hearShot (in fire): non-agent gunfire within hear turns idle agents to face it; Aggressive ones chase. Testing ground, one agent ordered to attack a gang 34 m off: all four firing within ~3 s (seeds 1-4: 53-66 ticks) vs up to 12.7 s without. radius 0 turns it off; a comms tech can raise it later.
- 2026-12-13: Car blasts deadly (Chris: being in a car when it finally explodes should be really high damage for occupants and anyone nearby). VEHICLE.blast 6→8 m, blastDamage 90→150, new blastInside 220 to anyone still inside (thrown out). Riders still bail out when a car catches fire, so nobody is normally inside when it blows; Chris chose to keep the automatic bail-out ("Keep auto jump-out"), so agents can't stay in a burning car.
- 2026-12-13 (start point superseded 2026-12-16, see "Muzzle flash at the drawn gun's muzzle"): Muzzle flashes (Chris: a fun visual experiment, noticeable but not huge, lighting things around it a little, walls and objects too). Client only: each new shot in sight gets an additive glow sprite at the muzzle (0.5 m out towards the target, size by weapon damage) plus a short flare along the shot's screen direction, for 70 ms real time (ring of 48); the first 6 per frame also fire a pooled PointLight (40, reach 8 m, fades over ~0.11 s), which lights Lambert surfaces: ground, buildings, cars, units. Glow texture is a DataTexture (no canvas 2d, so the smoke test's DOM stub works).
- 2026-12-13: Testing ground has only what's placed (Chris: police cars showed up on their own from the firefight and interfered; "I want to be able to control exactly what actors are engaged or added"; be able to spawn a cop car, but it shouldn't happen on its own). WorldOptions.dispatch (default true; the testing ground passes false): callSquad refuses, so trouble and the wanted level call no squads. The testing ground also runs with arrivals and ems off (no gang backup, no fire engines or ambulances). New place 'copcar': a role-1 police car with four officers drives in from about 30 m off (arrivalCar), unloads at the tap and the squad stays until cleared. Clear police now removes police cars and anyone aboard.
- 2026-12-13: Testing ground railway (Chris: one elevated rail with 2 platforms with stairs, to test interactions with trains). generateMap(seed, w, h, {rail}) and WorldOptions.rail (default false, snapshotted, restore defaults it): always lays the raised railway, a station on every block it passes and no expressway, even on a map under TRANSIT_MIN. On the 80 m testing ground that is exactly two stations (500 seeds checked); pavement furniture under the platforms is moved out of the way, and a third platform length (cut 6) is tried, so both stations always fit. Trains run as in the city.
- 2026-12-13: A platform per track (Chris, in the testing ground: trains stopped at a station on the opposite track, and tapping a train sent agents to the other station instead of boarding the one in front of them). Each station now has a platform on each side, each its own entry in Transit.stations with east; servesLane(s, lane): track 0 (with the street, west/north) stops only at !east platforms, track 1 only at east ones. Platform lengths try cut 0, 3, 6 everywhere (every 128 m city checked has at least one stop each way; most have every station on both sides). Testing ground: two stations x two platforms on every layout. boardTap only offers platforms on the tapped train's side and says when the train ends at their station and they head back one station instead; a train at the end of its run still takes nobody (no turnaround yet).
- 2026-12-13: Cars never drive through people (Chris: a car stopped for agents standing in the street, then after a couple of seconds drove through them like ghosts). The squeeze-past after VEHICLE.waitPast now applies only to another car. Someone on foot in the lane, or a car held up by someone on foot (Vehicle.foot > 0, hashed and snapshotted), always stops a car; after VEHICLE.turnAfter (80 ticks, 4 s) ordinary traffic turns round and goes another way; police and gang cars and cars agents drive keep waiting (a driver set to run people over still does). Tuning row Turns round after.
- 2026-12-13: Police awareness (Chris, queue #7: police grow suspicious and cool off the same way gangs do). Police squads keep a heat record like gangs (shared AWARE meter, cooled by coolHeat out of sight). Spotting a wanted agent fills it to the top, so the squad knows that agent by sight (policeKnows, counted as wanted by spotWanted and isEnemy) until it drains. Aggressive agents in view feed it (POLICE_AWARE gainFar 15, gainNear 60, once per 4 ticks per squad); Ready agents only at readyPct (0 by default, since Ready is the default stance and would set police on every ordinary squad); Covert agents never. At suspect the squad stops and its leader goes to look (suspiciousThink); at the top it moves in. Police posture Stay out turns it off.
- 2026-12-13: Trains part two (Chris, queue #2). Short line (Transit.shuttle, set on the testing ground's forced railway): two trains that never leave the map; each runs one track to buffers a metre in from the edge, waits, slides across to the other track while turning (TRAIN.turn 100 ticks) and comes back. Both tracks' runs are padded to the same length (shuttleHalf), so each track always has exactly one train and both swap at once; trainRiders moves riders to the other track at that tick, and ahead lists the other track's platforms, so nobody is put off at the end. Carriage ids stay with the physical train there. Riding: anyone aboard shoots out (RAIL_RIDE.rideBy 60% while moving) and can be shot, the carriage stopping most of it (passThrough 35%); floorOf a rider is the deck height. A carriage body (3 m on the deck) blocks lines of fire that cross it (trainBlocks, in fireClear; not sight), unless the shooter or target is inside. Police dispatch and gang backup come by train when a train on the map still stops at a platform within RAIL_RIDE.arriveNear 30 m of the scene, else by car; they get off there and walk to it. Testing ground: tap a train with Gang or Police picked to place them aboard (PlaceCmd.train), off at its next stop. Carriages carrying gang or police tint red or blue. Not done: trains taking damage, expressway cars as cover.
- 2026-12-13: Controls (Chris, queue #8). Drag an agent's button onto the map: after a 14 px move a ghost follows the finger, the route preview shows for that agent alone, and release over the map orders just that agent (asOnly swaps the selection around the normal order path, so waypoints, Shift and formations behave as usual). Camera bookmarks V1-V3 beside the camera pad: tap an empty one to save, a saved one to jump (undoable with Back); long-press or Shift+click saves over; F2-F4 jump, Shift+F2-F4 save; cleared on a new city. While paused every moving agent's route, waypoints and destination show, so orders can be planned and checked before resuming.
- 2026-12-13: Narrow alleys and the Web Worker (Chris, queue #9). Alleys: no jamming reproduced. 1, 2 and 3 m alleys, all formations, 4 or 8 agents: through in 149-240 ticks, nobody stuck; head-on swaps through 1 and 2 m alleys all pass; 72 random moves across 12 cities, 0 gave up. Regression tests added (test/sim "narrow alleys"). A destination inside a 1 m alley leaves half the squad at its mouth, because formation slots snap to legal tiles; accepted. Worker: not done. The sim averages 0.1-0.2 ms a tick on 128-256 m cities and 0.5-0.65 ms in a busy 192 m one (143 people, 97 cars), about 1% of the frame at 20 ticks/s; the hitches (10-11 ms, ~13 in 2400 ticks) were bursts of civilian panic repaths. REACT_PATHS_PER_TICK 12 -> 6: hitches halved (6 in 2400) and worst ~6 ms; panicked crowds start moving over a few more ticks. Move the sim to a Worker only if a phone profile shows the sim, not rendering, is the cost.
- 2026-12-13: Richer maps (Chris, queue #6: districts, landmarks, less of a grid). The 26 m street lattice stays (traffic, transit, police posts and hideouts are built on it); the variety comes from inside it. Districts per block (GameMap.districts, districtAt): Downtown at the centre crossing's block, then Industrial, Market and Housing seeds (one per DISTRICT_BLOCKS 7 blocks, 2 to 8), nearest seed with a little jitter so edges are ragged; own random stream. Lots by district (LOTS in map.ts): split depth, split size, alley widths, height range, hollow and corner-notch chances; downtown towers on podiums, industrial sheds with column rows and open crate yards, market lots small with 1 m alleys. Parks prefer housing, long blocks prefer industry and avoid the market. Market lanes: a street stretch between two unmerged market blocks closed to traffic (m.closed) and lined with low stalls, an aisle down the middle; one per MARKET_LANE_BLOCKS 4 market blocks, never an edge street or one at the spawn crossing, and both crossings keep two other streets. Landmarks (m.landmarks, landmarkAt; one of each, the last three on cities of LANDMARK_BLOCKS 25+): civic square (the plaza, plus a 14 m monument), arcology (hollow 25 m tower on the downtown block nearest the centre, columned hall, counters, four doors), container yard (an industrial long block if any, else a block), night market (the first lane). ROOF_ACCESS_PCT 35 -> 44 to keep about as many walkable roofs (podium towers have none). Measured on 20 seeds: open ground up, cut-off rubble down by about half; traffic moves as before (120 of ~230 cars cover 20 m in 20 s, none in a closed street). Client: building tint by district, containers painted, landmarks brighter; minimap tint and outlines; the district and landmark under the view's centre show under the minimap. Not done: bent or diagonal streets (would need traffic routing off the lattice); districts don't yet change who lives where (gangs, police, civilians).
- 2026-12-13: Public demo link (Chris: "Add the workflow", after asking how easy it is to give anyone a URL to the work in progress). GitHub Actions workflow .github/workflows/pages.yml: on push to main (and by hand), Node 22, npm ci, npm run check (typecheck, tests, smoke, build), then dist/index.html (a single self-contained file) is deployed with actions/upload-pages-artifact + deploy-pages. Chris turns Pages on (Source: GitHub Actions); the page is public, the repo stays private.
- 2026-12-14: Repo made public and renamed to tautologistics/greybox-tactics by Chris; Pages on (Source: GitHub Actions). Demo: https://tautologistics.github.io/greybox-tactics/ (first deploy from 98f3bdc). package name greybox-tactics.
- 2026-12-14: Chris's fixes and asks after the public demo. Expressway cars and trains are drawn regardless of fog (they run above the rooftops; fog had made cars pop in and out over one block); who rides a carriage still shows only in sight. Agent numbers float at a steady height (tallest building or deck within 32 tiles, coarse 8-tile cells, eased over ~2.5 s; at least 2.6 m over the agent) with a faint line down that fades just before the agent; held at the screen's top edge when the agent is on screen but the number would be above it. Ctrl+drag orders tolerate Mac browsers (Ctrl+click is also the system right click): either button starts it, keyboard Ctrl is a fallback when the pointer drops the flag, a mouse pointercancel doesn't end it, and a move with no button down finishes it. Minimap pings (Ping in minimap.ts): rings sweep out every PING_PERIOD 3 s from the target's known spot (gold) while the mission runs, then from extraction (green); Minimap.pings takes more (beacons, waypoints, several targets) later. vitest testTimeout 30 s for slower CI runners.
- 2026-12-14: Mouse press-and-hold (Chris: Ctrl-drag still fails in his browser; "allowing the same action as we do with touch"). With agents selected, holding the left button still for MOUSE_HOLD_MS 350 ms on the ground (not on an agent) starts the facing drag; moving first still box-selects; Shift held at the press queues it. Chris also reports a double tap of Ctrl deselects everyone; the game binds nothing to Ctrl alone, so that likely comes from outside the page.
- 2026-12-14: Firefox on a Mac (Chris's browser) turns Ctrl+click into a right-button press and never sends its pointerup; a window mouseup now ends a mouse order in progress. Train riders: a squad (same kind and group) rides in the carriage of its lowest-id member aboard, instead of splitting by id parity (there was never a capacity limit); police, gang and civilian riders are no longer drawn at ground level under the train: the carriage stands for them, tinted while in sight, as for agents.
- 2026-12-14: Fog shows the city's life (Chris): civilians, traffic, fire and ambulance, parked, empty or wrecked cars, and the dead (police and gang included) show wherever the map shows (everywhere in Intel/Off, on explored ground in Explored/Full); only living police and gangs, and police or gang cars with a crew aboard, need the squad's sight (scene shownAt, minimap, carShown for picking). Default fog is Explored (Intel second in the list); saved settings move to it once (fogDefault2).
- 2026-12-14: See-through buildings fade (Chris: "instant on-off ... should ease in and out"). updateXray (every 3rd frame) only marks which buildings are in the way; fadeGhosts runs every frame and eases each towards a ghost (GHOST_FADE_IN 0.35 s) or back to solid (GHOST_FADE_OUT 0.5 s) with smoothstep; a fading building is drawn by the ghost mesh with a per-instance opacity (iAlpha attribute patched into the Lambert shader) from 1 down to GHOST_OPACITY 0.14.

## 2026-12-14 Raised decks follow the ground's fog
- Expressway and rail decks are built per metre as instanced pieces; with Explored/Full fog a piece shows only when a tile across the deck beneath it has been seen. Cars and trains on a deck follow the same test. Fog off or Intel shows everything.
- Smoke's car-boarding check now picks a parked car on explored ground, since the Explored default hides cars on unexplored tiles.

## 2026-12-14 Buildings fade in as the fog lifts
- A building whose ground goes from unseen to seen is drawn through the per-instance fading mesh, rising from clear to solid over REVEAL_FADE (0.6 s), then handed back to the solid mesh. Switching fog mode or loading a map still shows buildings at once. Stairs and raised decks still appear without a fade.

## 2026-12-14 One visibility rule for every actor
`src/client/visibility.ts` holds the fog rule that the 3D view, minimap,
tapping and status panels all use. Two kinds of knowledge: the city (streets,
buildings, passers-by, traffic, bodies, empty cars) shows wherever the map shows;
intel (living gang and police, crewed police and gang cars, who rides a carriage)
only in sight. Separately, a unit aboard a car or train (`ride !== 0`) is never
drawn as a figure: the vehicle stands for it, whatever its kind (police on trains
had been drawn at street level because only agents had this rule). Trains and
expressway cars are tappable wherever they are drawn (over shown ground), no
longer only in sight. Non-agents show a health bar when hurt, in cover or pinned
(police used to skip the cover case). The view is split into parts under
`src/client/view/` sharing one `ViewState` (world, fog mode, camera
orientation) and one set of scratch maths objects (`kit.ts`).

## 2026-12-14 Naming and comments
Chris's rule: names and code say what and how; comments say why, or give the
higher-level picture. Every file opens with a block comment on its purpose.
Short names kept on purpose: `x`/`y`/`z` coordinates, `i`/`j` loop counters,
`w`/`h` for rectangle width and height in map building, `a`/`b` in sort
comparators, and textbook notation in `math.ts`, `rng.ts` and `assign.ts`
(the Hungarian method's `u`, `v`, `p`). Everything else gets a word.
Content tables are used by their own name (`POLICE_RESPONSE.x`), not a
one-letter alias. Renames go through the TypeScript language service so they
stay safe across files. Road geometry numbers in `roadNetwork.ts` are named
from `TILE` and `ROAD_WIDTH` rather than written as millimetre literals.

## 2026-12-14 Dropped weapons show like bodies
Weapons on the ground follow the city rule (`groundShown`), the same as the
bodies they fell from: they show wherever the map shows, not only in sight.
Only agents pick guns up, so a gun the squad saw is still there. If gangs or
police ever start picking guns up, move drops to the intel rule. Whatever is
drawn can be tapped, and the loot panel lists the same set (`dropShown`).

## 2026-12-14 Covert, Engage, Pursue; agents go back to their post
Chris: under fire, Ready agents chased and strayed far from where he had put
them. Stances are now Covert, Engage (the default) and Pursue.
- Covert never fires, takes cover, helps a squadmate or turns to gunfire on its
  own, even when shot at; only attack and location orders make it fight.
- Engage fires at will, and moves on its own only within `Stance.leash` (5 m)
  of its post: into cover when it has a target or is shot at (cover without a
  shot back if the shooter is out of reach), and to a covered spot with a shot
  when helping a squadmate (`seekShot`). With no such spot it stays put.
- Pursue has no leash: it closes on enemies in sight, and on a target beyond
  the gun's `effective` range bounds up to ADVANCE_TILES at a time to the tile
  that best mixes cover, a clear shot and ground gained (`advanceOn`), never
  closer than half that range.
- Every agent has a post (`postX/postY`, which lookouts already used): set by a
  move order, Stop, getting out of a car or off a train, a fetched pick-up, or
  where it first stands. After BACK_TO_POST.calm ticks with no target, no hit
  and no shot fired, it walks back if more than `slack` away. A fight ends that
  walk, since it counts as a chase. Attack-order agents go back too, once the
  target is down. Tests that move agents by hand call `setPost`.
- Effective ranges: pistol 12 m, SMG 10 m, long rifle 28 m, shotgun 7 m,
  machine pistol 8 m. Starting numbers; prone is an idea for later.

## 2026-12-14 Police as a threat; recognition wears off
- Chris: "Engagement with police would be if there's an active, like, wanted level, or a police the actor actively engages... I'd also like to have a cooldown period on police recognition of observed agents... being in covert mode should accelerate that a little bit."
- Agents count an officer as an enemy only while that agent is wanted (policeFoe), or while the officer is going after agents: shooting at one, or alert with its squad knowing the agent (policeEngaging in lineOfFire.ts). Recognition alone (policeKnows) no longer makes agents open fire. Police still shoot agents they know by sight; gang/police relations unchanged.
- Heat.knownAt marks when a police squad came to know the agents (saw one wanted, or the meter filled). Seeing a recognised but not wanted agent alerts the squad but no longer refills the meter, so recognition can lapse.
- coolHeat: once wantedLevel is 0 and POLICE_AWARE.forget (900 ticks, 45 s) has passed since knownAt, the meter drains by AWARE.decay per tick even in view; (The first version drained faster in Covert, POLICE_AWARE.covertForget 150%; replaced the same day, see below.) knownAt clears when the meter hits 0. Both tunable.
- Took "active wanted level" to mean the squad's wanted level (wantedLevel > 0) for the forgetting clock, and the agent's own wanted time for who agents may fire on. Engage stance itself left alone: Chris is still thinking it over.

## 2026-12-14 The rules reference is the source of truth
- Chris: "every facet that we've discussed, all the things that are in code, I want to have a document or set of documents that lays all this out... that document should be the source of truth for how everything operates... options to turn stuff on and off, or the value that could be configured... should be acknowledged as something that's tunable." And: "all implemented mechanics and behavioral changes and game rules should immediately or first be documented in this documented set of rules so that it does not drift or get stale."
- docs/rules: chapters 1-7 by area, 8 a generated tunable index (tools/rules-index.ts), 9 open points. Every number is marked tunable / setting / world option / testing ground / fixed / hard-coded.
- Guard against drift: test/rulesDocs.test.ts fails when chapter 8 doesn't match the Tuning panel or a tunable isn't named in any chapter. Prose can still drift, so a behaviour change isn't done until its chapter says so.
- Rule kept in .context (not a CLAUDE.md or AGENTS file), per Chris: the project context already reaches every session.
- Follow-up fix the same day: recognition that police earned by suspicion (they move in at AWARE.know, before the meter fills) now sets knownAt too, and knownAt clears whenever the meter reaches 0, so every recognition wears off.

## 2026-12-14 Covert means weapons concealed (for now)
- Chris: "for right now, covert just means weapons concealed, not drawing any attention from police, but on-site enemy gangs or rival agents would escalate." Later: distinguish a real disguise from simply showing no threat.
- Today: police ignore Covert; guarded-compound gangs escalate (outer rings suspicious, core attacks on sight); street gangs ignore Covert unless a lookout makes them watchful. Asked Chris whether street gangs should also recognise Covert agents: "No, only on-site gangs." Current behaviour stands (see docs/rules/04-gangs.md Noticing agents).

## 2026-12-14 README is an overview; spelling is "grey"
- Chris: the README "should probably be collapsed in favor of this full game mechanics documentation... a high-level description of what this whole game repo is intended to be. Like an RTS squad-based tactics game engine", and fix "gray" to "grey".
- README now holds the pitch, play link, links to every docs/rules chapter, project context, layout and commands. Mechanics text moved to docs/rules.
- Visible name is "Greybox tactics" (page title too). Browser storage keys (`graybox-tactics.settings.v1`, `graybox-tactics.tuning.v1`) and the internal `window.graybox` debug handle keep the old spelling so saved settings and the smoke test keep working.
- No screenshot yet: this build environment has no real browser or GPU to render one.

## 2026-12-14 Gangs forget faces too; Covert cuts recognition range, not time
- Chris: "Police should, gangs should also have the same cooldown with an ability to recognize previously engaged agents." And: Covert "what instead should reduce the range at which that recognition occurs, so that it reduces the chance of being recognized at a distance until the cooldown is complete, but it doesn't speed up that cooldown's progress."
- Gangs keep Heat.knownAt like police. alertGroup refills a gang's meter to max (and sets knownAt) only on first recognition or when struck (shot at or hit); seeing a known agent again does not renew it. Word and backup set knownAt. coolHeat drains any record past its forget time (AWARE.forget / POLICE_AWARE.forget, 45 s), police only while wantedLevel is 0.
- POLICE_AWARE.covertForget removed. AWARE.covertRecognise and POLICE_AWARE.covertRecognise (50%): a Covert agent who is not wanted, and whom the squad already knew (knownAt set), is recognised only within that share of the usual notice range (gangs 5.4 m, police 5.85 m by default). Further away a gang skips them entirely (no suspicion), so watching from afar doesn't renew anything. Suspicion that has just reached `know` (no knownAt yet) still recognises from the usual range, or a watchful squad's leader, who stops 6 m off, would never place a Covert agent.
- Took "previously engaged" to mean shot at or hit: that renews the clock. Targeting still uses the meter alone (open point in docs/rules/09).

## 2026-12-14 Recognition range for targeting; distraction; police hold fire near bystanders
- Targeting uses the same recognition test as spotting (gangRecognises, policeRecognises), so a remembered Covert agent isn't shot at from beyond the short covertRecognise range. Chris, asked whether targeting should use it: "Yes, I think so."
- Distraction, Chris: "investigating some activity or event should also be considered a distraction and reduce the ability to recognize because it's not their main focus. It's kind of like tunnel vision to some extent. So this could be the seed of something like diversion and redirection tactics." A gang member is distracted while alerted with its squad's meter below know (hunting a noise or event, not anyone it knows); an officer while not alerted, its squad working a scene (not leaving) and the meter below suspect. Sight reach x distractedPct (60%, AWARE and POLICE_AWARE), for spotting, suspicion and the recognition range. Looking into a suspicious agent is not a distraction. Range only for now; a narrower arc is in ideas.
- Police and crowds, Chris: "large crowds and crowds running away should make police not 100%, but more hesitant to shoot or engage immediately. Whereas gangs or rival agents are more indiscriminate. That's not perfect, but cops will try to avoid civilian casualties." POLICE_CROWD: civilians within near (3 m) of the target or lane (1.2 m) of the line of fire short of it count, fleeing ones 200%; an officer ready to fire holds with perPerson 20% each, capped at maxHold 80%, then waits pause (10 ticks). Roll is hashInt(tick, id), not world.rng, so other random draws don't shift. Gangs and agents unchanged. Took "engage immediately" as the same per-shot hesitation, not a separate first-shot delay.

## 2026-12-14 Animation lab spike
- Chris asked for a spike: stations for walking, running, steps, a ladder and reloading, with a way to change the joint springs, damping and weights "to see if a little bit of tweaking and effort can get really good results." Built as a separate full-screen scene (src/client/animLab/), not on the testing ground, so it has its own camera, can't disturb the sim or its determinism, and costs nothing when closed. The game pauses and skips its frame while it is open.
- Hand-written, no new library: closed-form two-bone IK, a second-order spring per body point (speed f, damping z, anticipation r, the usual procedural-animation parametrisation, so each slider has one meaning), and a small gait that plans foot landings. "Weights" became the spring speed and damping; there is no physics or mass in the lab.
- Stairs: one tread per step at half speed (people don't take stairs at walking stride); feet snap to the middle of a tread.
- Lab values are saved in the browser (localStorage greybox.animLab) and can be copied as text; they are not Tuning values and not in docs chapter 8.
- After Chris's first look (stiff walk, straight-line foot shuffle, "choo-choo" arms, upper body tipping out on bends): feet swing on a cubic curve (heel up and back, forward high, reach past, down); pelvis lower and bobbing the right way for walk vs run; hands round a loop; the whole body banks into bends (the side lean had the wrong sign); springs act relative to the path point so a moving figure doesn't trail. New sliders Heel kick, Foot reach, Knee bend, Arm loop.
- Lab camera: Chris, "missing some of the camera controls (e.g. scrolling to rotate) that the other views have". Swapped three's OrbitControls for the game's CameraRig with the game's wheel (moved to src/client/wheelCamera.ts and shared), keys and touch gestures. The rig gained per-instance minDist, maxDist and minPitch so the lab can come closer (1.5 m) and lower (3°).
- Lab layout and rifle (Chris: stations end to end meant scrolling; the rifle stayed sideways, through the forearm): stations now side by side in a block about 15 m square. The rifle was turned with Object3D.lookAt, which takes a world point while the figure sits inside a translated station group, so it pointed at the scene's centre; now oriented from the aim with a basis. Rifle has stock, grip, barrel; grip moved forward so the stock meets the shoulder and the foregrip stays in reach.
- Second look (Chris: too much lean into turns and it snapped upright; feet pushed through stair treads then popped up; on the ladder only the left leg climbed): corner tilt cut to 35% of the balancing angle and eased over ~0.3 s; each swing's landing is fixed at lift-off (it may only slide sideways at the same height), a foot never lands on the other foot's tread, and stepping down keeps the foot high past the edge; on the ladder the lower foot moves (feet started the wrong way round) and the hips ride 0.7 m above the midpoint of the feet.
- Third look (Chris: running still stiff-legged, foot not lifting high; stock should meet the front of the shoulder; params grouped by animation): the swing is a centripetal Catmull-Rom through three set points (heel kicked up behind, through under the body, reached past the landing) instead of one cubic Bezier, whose peak sat far below its control points. The hips stand on where a swinging foot will land, not where it is (a high foot lifted the hips and straightened the legs). Spring root follows the path sideways only (the floor's step at each stair edge made the body jump). Shooter stands bladed 30° and the gun hand is placed from the butt at the front of the right shoulder (GUN_BUTT shared by figure and station). Lab settings are grouped (All figures, Walk, Run, Stairs, Ladder, Shoot) with gait values in real units per animation instead of global multipliers; saved under greybox.animLab.v2 (old saves not read).
- Stairs again (Chris: "really weird and very jumpy", hips "way behind the feet" across the landing; wants the game's speed controls): the one-tread-per-step push applies only on treads (on the landing it pushed every foot ahead of the hips); the stair pace eases per flight so the 2.4 m landing is walked at normal stride; on a flight the hips lead the path by 0.12 m and going up the torso leans 0.15 rad more. Lab bar gained pause/play (P, Space), ⅒× to 2× and a one-frame Step.
- Running posture (Chris: hips in line with the back foot, torso slightly back): feet now land duty × stride ahead of the body's landing-time position (half the stance distance), centring the stance under the hips; was stride/2, which put a running foot ~0.15 m ahead on average. Forward lean 0.04 + 0.035 × speed rad (was 0.025).
- Recoil (Chris: recoil pushed the stock through the shoulder; it looked diagonal to the barrel, should be inline with an upward force at the muzzle): a shot no longer kicks the hand springs. It kicks only the chest straight back along the facing (0.9 × Recoil), and while aiming the figure places both hands from the sprung right shoulder (Figure.pose with PoseTargets.seated, helper seatedGrip shared with the station), so the stock rides back with the shoulder. Muzzle rise is a separate tilt of the aim, 0.1 × Recoil rad peaking 60 ms after the shot, pivoting on the butt.
- Recoil as two settings (Chris: push back and muzzle rise should be independent, tuned per gun, not derived from length and mass): Shoot's Recoil multiplier is replaced by Push back (m/s into the chest spring, default 0.9) and Muzzle rise (peak degrees, default 6). Same motion at the defaults. Per-gun values are an idea (ideas.md) until weapons are animated in the game.
- Fourth look (Chris: running reads as straight-leg tiptoe kicks; wants a hips setting and a foot loop like the arm loop; walking snaps the lower leg and looks like dancing tiptoe): the swing is now a loop drawn relative to the hips (eased base from lift-off offset to landing offset, minus a back term early, plus a reach term late, one arch of height lift × (1 + 2 × kick) peaking earlier with more kick). Drawn against the ground it trailed out of the leg's reach behind and was thrown out of reach ahead (measured: knee locked at 178° through both ends of the run's swing). The foot now has a heel, a pitch (heel peel over the toes at the end of the stance, toes up a little to land) and the hips are capped by each leg's reach to its foot, so a walk dips at double support. New settings Foot loop (1) and Hips forward (walk 0.05, run 0.12 m); run reach 0.08, knee bend 0.08, bob 0.03. Measured after: run swing knee folds to ~60°, touchdown ~155°; walk swing ~115°.
- Show workings (Chris: wants to see the IK, constraints, forces and paths): a toggle in the lab's bar draws foot and hand paths, swing landings, spring stretch lines, knee/elbow steering, joints at limit or straight, out-of-reach gaps, shot pushes and a plumb line from the hips, with a key. Overlay only; it changes nothing about the motion.
- Lab defaults from Chris's tuning (2026-12-14, pasted settings): body spring damping 0.6, anticipation 0.3; hands 8.5 Hz, damping 0.7; knee limit 154°; run stride 1.15, time on ground 0.34, lift 0.11, bob 0.09, kick 1.4, reach 0.13, knee bend 0.17, lean 1.4; shoot push back 4, muzzle rise 11.5°, lean 3. Push back and shoot Lean sliders widened (to 8 and 5) since his values sat at their old ends.
- View picker (Chris: the switch between game, sandbox and animation workbench was hidden in Settings and hard to discover; wants a small top-level dropdown): a select (City, Testing ground, Animation lab) at the start of the top bar's right side, and a copy in the lab's bar (the lab covers the top bar). The Testing ground and Animation lab buttons left Settings; the testing ground's Leave and the lab's Back to game stay. src/client/viewPicker.ts builds it, worldSetup.switchView switches; openAnimLab takes hooks (picker, closed) so the lab doesn't import worldSetup.

## 2026-12-14 Animated figures in play (tried on animation-test, merged to main)
- Chris: "I'd like to try throwing the animations in to the actual gameplay, just to get a quick vibe check on what it could look like." Asked for it on a branch, so it lives on `animation-test` and main is unchanged.
- The lab's figure (Station, Walker, Figure, seatedGrip) is reused as-is: src/client/view/liveFigures.ts drives one per unit from its smoothed pose, speed, facing, target, weapon, reload flag and world.shots. View-only; the sim and its hash are untouched.
- At most 40 animated (agents first, then nearest the camera's focus), chosen every frame; the rest stay boxes. Measured 1.2 ms a frame for 40 in tests, without drawing.
- Lab settings are read from the lab's saved settings (loadTune, moved to animLab/savedTune.ts) at load and when the lab closes.
- Kept the lab's real 1.8 m size against 0.9 m boxes, rather than scaling the figure, since the scale mismatch is part of what the vibe check should show; marks are lifted 0.9 m.
- Aim is IK to the target's chest (gun within 6° in test/liveFigures.test.ts). A Settings toggle (animFigures) turns it off.

## 2026-12-14 Animated figures merged; the dead fall limp
- Chris after the branch build: "It actually works surprisingly well ... So let's land this." Merged animation-test into main (merge commit), and the setting lost its "experiment" label.
- Deaths, Chris: bodies "turn back into a little box", should be "a sprawled out person", falling "as if ... their nervous system was turned off and they just drop, with the impact of the gun perhaps pushing them back." Built a position-based ragdoll (src/client/view/ragdoll.ts): the figure's 17 moving points under gravity with stick constraints at their death-pose lengths, a rigid trunk box, fold limits as minimum distances, floor contact with grip; fixed 1/120 s step, 8 passes. View only.
- Push from the latest hit on the unit in world.shots: 0.6 + damage/30 m/s, shared down the body (head and shoulders full, hips 45%, knees 15%). Knees start forward 0.7 m/s so straight legs buckle. Measured: down in about 0.6 to 1 s, still in 1 to 4 s.
- Tried a knee hinge rule (reflect, then project, a knee behind the hip-ankle line): both threw bodies back up (pelvis from 0.2 to 1.8 m) when a folded leg met the floor or the fold limit. Dropped it; a lying leg ends at most ~5 cm past straight.
- Dead bodies are drawn as figures too: up to 24 nearest (MAX_BODIES), separate from the 40 living. A body that died out of view is laid out from standing with a 1 m/s push turned by its id, run to rest at once, at most 2 a frame (~3 ms each). Each settled body's points are kept by unit id so it lies the same way when it comes back into the drawn set.
- Not handled: walls, cars and other bodies (a body can end in a wall); draw cost of many lying figures (each is ~30 meshes; merging a settled body into one mesh is in ideas).

## 2026-12-14 Bodies meet the world; cars knock people down
- Chris: "a body fell, but it was at the edge of the building, and the body lay straight out into midair instead of it slumping over the edge ... a regular physics model that lets it slide or fall off or hit things or spin or whatever till it comes to rest. Same thing could be used for getting hit by a car too."
- Cause: the ragdoll's floor was the dead unit's layer height everywhere (standY), so past a roof edge it was still the roof.
- Now each point asks the map for the solid on its 1 m tile (mapSolids): blocked tiles are solid from the ground to their height (buildings, crates, low walls, parked cars), a raised walkway is a slab at its deck height that can be passed under. A point within 5 cm above a top the step before lands on it; lower, it hit the side and is put back across the face it crossed. A point already inside a solid at step start passes through, rather than be thrown onto a roof or out a far face. Moving cars and other bodies still pass through.
- Settle cap raised from 5 s to 8 s so a fall from a tall roof finishes.
- Car knockdown: no shot on the unit and a driven car within 4 m: knock = 0.6 × car speed along its facing + 2.5 m/s toward where the sim threw the person (run-overs move the unit ~2.2 m aside), mostly on the legs with an upward lift (0.6 of each part's share), so the body is swept over. Dead units are now placed at the sim position, not the smoothed one, so that thrown body isn't slid there afterwards.
- Tests: roof edge falls to the street, away from the edge stays on the roof, against a wall not in it, drapes over a crate, car knock sweeps feet up and throws, and the world-level car case.

## 2026-12-14 Shots blocked properly; crouch over low cover; lean out at corners
- Chris: agents shoot "through the corners of buildings and objects and through cars"; cars, boxes in the road and buildings should block; on roofs "they're not close enough to the edge to actually hit what they're shooting at, but they're still hitting them". Also wants kneeling behind low cover and leaning out at building corners. Piercing rounds noted for later (ideas).
- Causes: the ground fire line was a Bresenham tile line (diagonal steps slip past corners), it skipped the shooter's own tile (a roof edge never blocked), and low obstacles never blocked at all; moving cars weren't checked.
- New shotPath (lineOfFire.ts): exact grid traversal of the mm segment, all integer (cross-multiplied fractions), both ends' tiles included, from gun to chest at HEIGHT.fire 14 dm. Solid tiles block where the line is below their top; low obstacles too except within 2 tiles of either end (OVER_NEAR; a car is 2 tiles across) so the person behind one keeps firing over it with half cover; walkway decks block through their 4 dm (HEIGHT.deck); exact corner points block only if both side tiles do. carBlocks: unparked cars as 4 x 2 m boxes, 15 dm tall, skipped for riders and for ends within 1 m of the car.
- Lean: on the street, the shooter may lean 700 mm (HEIGHT.lean) either side of the line; the target may too, only if it is itself firing (has a target). Order: standing, shooter left/right, then target leans. fireLean holds the shooter's offset from the last fireClear; shoot() records it as the shot's origin, which the client uses for the lean pose. Sight (clearLine) unchanged.
- fireLine (spot picking: cover, guard spots) now uses the same path between tile centres, both ends leaning, without moving cars. spotClear from a roof uses shotPath.
- Measured: about the same cost per tick (0.092 vs 0.094 ms in a 2-squad skirmish), fireLine ~1.8x slower per call (supercover visits more tiles). Random pairs within 20 tiles in the 192 m city: 18360 of 40000 clear before, 14706 after. Fights run a little longer (19269 vs 18434 ticks over 12 skirmishes); balance tests still pass.
- Crouch (client only): with a target, still, half cover from a low tile toward the target, lower the hips (gait crouch) so the gun is 0.2 m above the cover, at most 0.55, none under 0.1 (stands behind cars). A two-feet crouch stands in for a kneel. Lean (client): 0.6 of the shot's origin offset, held 1.2 s after the last leaned shot.

## 2026-12-14 Pillars: rounds go where the body is; full lean shown; misses stop at the pillar
- Chris, in the testing ground: agents behind pillars "shooting straight through them still, and also getting hit ... nobody leaning around the pillars at all".
- Probe (agent held behind a 4 m one-tile pillar, gang on the far side): every line was already blocked straight and cleared only by leaning; the sim was right. What looked wrong: the round was drawn to the target's standing spot (behind the pillar) even when the line reached it leaning out, the figure showed only 0.6 of the 0.7 m lean (0.42 m, still behind a 0.5 m half-width), and misses flew on through the pillar.
- fireLean now also holds the target's lean (tx, ty). shoot() aims the round at the target's leaned spot and records it on the shot (lx, ly); the client leans a figure out when a shot reaches it leaning, as well as when it fires leaning.
- Client shows the whole lean (LEAN_SHOWN removed).
- A miss on the street whose path runs into the map stops at the face it meets (missStops: halving search with shotPath, 10 steps). Only the landing point of misses changes; which units can hit whom is unchanged.

## 2026-12-14 Hittable behind cover only while out; pinning keeps you in; nerve
- Chris chose the stricter rule: "Isn't this where reloading would come in? ... that's also the point of suppressing fire, is pinning them down, not letting them have an opportunity to come out, and flanking. Let's have that for now."
- Before, any target fighting back (it had a target) counted as leaning out at every moment, so two fighters behind pillars traded hits forever. Now a unit has an explicit out state (outUntil, outX, outY, in the hash and snapshots). Line of fire case 4 lets the target be hit only at its out spot while out; tucked in, never.
- Out comes from firing leaned out (out until the next shot is due plus NERVE.linger) or looking out for a shot (lookOut: no target, standing, alerted or focused/fire-at-will agent, on a nerve-paced interval, leans towards the nearest enemy it could reach only by leaning). Back in on moving, reloading, being pinned, dying, going up or into a car.
- Pinned (suppression at or above pinsAt) now applies to everyone, agents included: no leaning out to fire, no looking out, back in. Agents still move as ordered.
- Nerve, 0 Cautious to 100 Reckless, is a separate dimension from the stances (Chris: those have "drifted towards those being actually like engagement protocols"). Agents each have their own (player sets it from a new Nerve row, NERVE_STEPS 0/25/50/75/100; reset to the type's 50 when guns change). Gangs 60, police 40, each unit up to NERVE.spread either side by id. It moves the pin threshold (half SUPPRESS.pin at 0, SUPPRESS.pin at 50, never at 100), the look-out interval (peekSlow..peekFast) and look length (lookShort..lookLong); at or below holdBack gangs and police don't push in; at or above charge nobody takes cover.
- Not done: a Reckless unit doesn't run straight at a foe it can already hit (gangs and police stop when they have a shot). Noted in ideas.
- The live figure leans from the sim's out state instead of its own 1.2 s guess after shots.

## 2026-12-15 Lab: a tall flight of stairs on the stairs loop's way back
- Chris: "another set of stairs of differing height ... maybe twice as tall ... So I can see how much we benefit from the inverse kinematics when solving for a variable step height."
- The loop's way back now crosses a second flight, same shape, rise 0.34 m (TALL_RISE). BothStairs routes each point of floor to the flight under it. Speed on a flight: 0.5 × sqrt(0.17 / rise) (a guess). Going-up/down lean now reads the heading, since the tall flight is walked in -x.
- Finding: first try left the trailing foot up to 16 cm short of its target for a few frames at each tall step-up (hips already up the flight, foot rise eased in). Fixed in the gait, not the IK: a step-up foot rises ease-out, and a step-up swing counts toward the hips' reach-limit throughout. Left: up to 2 cm short just after each tall landing, from the hips' spring overshooting (1 cm on the low flight). Test threshold 2.5 cm for the tall flight.

## 2026-12-15 Rounded corners
- Chris: "Right now they just abruptly pivot and change, go in another direction... sharp corners should be rounded out a little bit." The planted-foot push-off and the 180° pivot are logged in tasks.md for later.
- Sim-side, so it stays deterministic and the curve is where the body really is (hits, cover, line of fire), not only a drawing. Everyone on foot, not just agents.
- Shape: the arc of a circle that meets both stretches TURNS.lookAhead ticks of travel either side of the corner (capped at TURNS.max and half of either stretch). Tried first: steering at a point that runs ahead on the next stretch (pure pursuit); with only about four steps a tick apart it cut corners by under 5 cm, too little to see. The arc gives a clean entry and exit with no kink.
- Speed-scaled: running (4.4 m/s) starts 0.88 m out, walking (1.4 m/s) 0.28 m. Turns past a right angle shrink to nothing at an about-turn, left for the pivot task.
- Safety rules: never into the route's own wall clearance (0.33 m body), never at a hold point or the route's end, never off the ground or across a stair landing or a tile under a walkway, and not once a walker is stuck (10 ticks without progress), so the old stuck handling still gets a straight walk at the corner. A walker pushed off the curve by squadmates walks straight that step and rejoins.
- The way in for the first corner comes from where the walker stood when the route was planned (new unit fields routeX, routeY, in the hash and snapshot): using the line from where it stands now made a walker pushed aside at the corner circle it.
- Fixed along the way: a civilian crossing a stair landing toward a spot under a walkway was put on the walkway's level (updateLayer). Civilians route on the ground only, so they now stay at level 0.
- Test changes: the crouch-over-a-car test samples only once the agent has stood still half a second (the hips dip briefly as it pulls up from a run); the squad link "about 4 s" bound has a little slack (where the first agent stops to fire shifts one seed); balance bands use 16 seeds, not 8 (one seed flipping moved "4 agents vs 2 squads" from 7/8 to 8/8; over 32 seeds it is 0.72 without curves and 0.78 with, within noise).


## 2026-12-15 Clean-up of open points
- Chris approved clearing the clear bugs from docs/rules/09-open-points.md and the out-of-date help and README text before the nerve follow-ups and grenades.
- Gang backup groups start at 901 (`nextGang`), one past the mission's group 900, so the first backup squad no longer joins the target's guards and compound.
- Duty radii: the client's plain-tap radii now read `DUTY.fireRadius`, `DUTY.guardRadius` and `DUTY.patrolRadius` live (dutyDefaultR), so the Tuning rows do something. `DUTY.guardRadius` 12 m to 10 m to match what the help always said and what a tap gave.
- A Covert agent with an attack order shoots only the ordered target. The order is its licence to fire; while that target can't be hit it holds fire at everyone else instead of falling through to the normal target choice.
- Stop ends every standing order on foot: the attack order (focus, chase) and the fetch and the rest of the pick-up list. Before, a stopped agent set off after its target again within 1 s, or on to the next gun.
- An attack order's shared pace cap ends with the target, so it no longer slows the walk back to the post.
- Gang backup off a train is set off at its sighting when the first member steps onto the platform, as a car arrival already was. The meter is restored only if it has cooled to nothing (unchanged from cars; the old text said arrival always restored it).
- Idle gun: a unit whose gun in hand doesn't reach the target and has no loaded gun that does now draws an empty one that reaches, and reloads it, instead of standing idle until the target goes away.
- Squads attack at half the meter (`AWARE.know`): kept; the help now says "once it is half full they know you" instead of "let it fill".
- Text fixed to match the code: Cars (riders shoot and can be shot), Covert (walks back to its post; only the attack target), Pursue (gang members), walking back (3 s with no target, no shot and no hit), dropped-gun colours, Time to think (default Keep going, two beeps), reaction delay (1.2 to 1.8 s), police arrival (a car then drives in), leaving a quiet scene (75 s and up), tapping an officer (the shooter becomes wanted), EMS crews (nobody shoots at them), hideouts (one by default), N (six kinds), Esc (one step per press), number keys (Shift adds or removes), incidents (first at 7.5 s, only with Alerts on), railway (almost always on 128 m and up), camera puck tap, mission guards, Covert patrols hold fire. Settings labels now say "(next city)" on every setting applied at city build, and Alerts says what it switches. Code comments: lookout gun, arrivalCar start spot, threatPosedBy range, advanceOn half range, Covert never moving for cover.
- Left open: live tuning of stance speed and gun weight (needs a decision on replays and tuning, which are also open), and the other points still in chapter 9.

## 2026-12-15 Charging and per-squad nerve
- Chris approved the two nerve follow-ups left from 2026-12-14: a Reckless unit really charging, and setting nerve per squad in the testing ground.
- Charging: at nerve `NERVE.charge` (80) or more, a unit with a shot at its target keeps running at it, firing on the move, until `NERVE.rushTo` (4 m, new) off, instead of stopping where the shot opened up (cover.ts rushIn). Gangs and police whenever alerted with a hittable target; agents in Pursue on their own target, and in Engage or Pursue with an attack order. Covert never. Not when pinned, off the street or at a target in a car. With the shipped side nerves (gangs 60, police 40, ±15) nobody in a city charges; Reckless agents and squads placed Reckless do.
- The attack-order cover step now also skips charging agents (it ignored nerve before; other cover steps already did).
- Per-squad nerve: the testing ground has a "Nerve of the squads you place next" row (Side's, Cautious .. Reckless). A placed gang, police or police-car squad gets exactly that nerve, all members alike, so a test can pin a squad at one end. Unit.nerve is now -1 for gangs and police meaning "their side's"; the place command carries `nerve` so replays keep it.
- Tuning row "Takes no cover at or above" is now "Charges at or above"; new row "Charges to within".

## 2026-12-15 Grenades and smoke
- Chris approved grenades and smoke as the third of the batch ("they give suppression, cover and flanking real tools, and they were the first thing in the arsenal plan"). Flashbangs, melee, shields and mines stay in tasks.md.
- Thrown at a spot, the selected agent nearest it throws one per tap (Frag Shift+X, Smoke Shift+C). 22 m reach, scatter up to 12% of the distance each way, 0.7 s windup, 12 m/s flight. It sails over anything up to 3 m above the thrower's floor (crates, cars, a single container) and drops in front of anything taller: lobbing over cover is the point, through a building isn't.
- Grenades land only on the street. Roof landings would need a roof-to-roof flight model and blast shielding by height; left open.
- Frag: goes off 1 s after landing, 140 at the centre falling to nothing at 5 m, shielded by any blocked tile between (no height test: a crate shields like a wall), 50 suppression within 9 m whatever is in the way. Damage is not scaled by the fight pace, as car explosions aren't. Friendly fire is on.
- People near a landed frag run clear 0.4 s after it lands, all kinds alike, unless the way out is long. That makes a frag a tool to flush people from cover as much as to hurt them, which is the flanking and suppression role Chris named.
- Smoke: 4.5 m cloud, spreads over 1.5 s, blocks every sight and fire line through, into or out of it for 22 s, thins for its last 3 s and is gone at 25 s. A ground-level circle with no height, so roof snipers can't shoot over it (simple, and it keeps smoke worth throwing). Fog stops at the first smoky tile.
- Gangs: about a third carry one frag (by id, deterministic). One throws at the squad's last sighting of an agent when it was seen or shot at in the last 4 s, 7 to 22 m off, not at a spot a fellow gang member's frag is already heading for and never with a gang member within 6 m of where it lands. Using the squad's sighting record rather than the unit's own alert point keeps them from grenading a noise. Officers carry none: they are meant to hold back near bystanders.
- Throwing a frag makes the thrower wanted, as a shot does; smoke doesn't.
- Rendering: arc and lying grenade, a flash and pooled light for every explosion incident (cars too, which had no flash before), grey puff clusters for clouds, all hidden out of the squad's sight with fog on.
- New Tuning group Weapons > Grenades and Weapons > Smoke for the values a player would tune; flight details stay fixed in src/content/combat.ts.
- Keys fixed the same evening: the first build put the grenades on plain X and C, but those were already Wedge and Column and the formation keys are read first, so Chris pressed X or C, clicked, and his agents just walked there in a new formation. Grenades are now Shift+X and Shift+C (every letter is in use; X and C keep their formations). The Frag and Smoke buttons always worked.
- Smoke drawing fixed (Chris: the cloud showed for about half a second then vanished). The sim cloud was fine; the drawing hid it with fog on, because it asked whether points inside the cloud were in the squad's sight, and smoke stops sight at its edge. Now a cloud is drawn if its centre or a point just outside its rim is in sight (test in test/grenades.test.ts).

## 2026-12-15 Targets in sight; once-a-second re-pick
- Chris: "definitely fix number 3" (the two combat bugs from docs/rules/09-open-points.md).
- A unit chooses a target only if it can place it: the target is aiming at it, or within its own sight (type spotting range plus the roof bonus used for fog), or, for agents, within the sight of a squadmate inside the squad link who has a clear line to it. Before, a long rifle chose anyone within 45 m with a clear line. A target already being fired at is kept while it can be hit, in sight or not.
- Re-picks: the sticky target is now kept for 20 ticks since the last full choice (Unit.picked, hashed and saved) instead of a fixed tick slot. The slot only lined up with a fast gun's ready ticks now and then, so SMGs could keep a target for seconds.
- Tests moved: the stances and idle-gun fixtures had the gang member 30 m off, beyond sight; now 26 m. The squad-link join bound has more slack (others need the target in sight). The balance "tuning reaches the fights" test now uses a 20 s reaction delay; 4 agents vs 2 squads now wins 13 of 16 seeds (0.81, was 0.72 to 0.78 over 32), as gangs past 24 m no longer pick agents they can't see.

## 2026-12-15 Lab rate of fire, actions and cases
- Chris: "the machine pistol fires way too slow ... there's no cycle rate for automatic rifle, and there's no cycle rate for even semi-automatic. Different weapons have a different fire and eject and charge cycle ... But I can tune that, and then we can get the parameters exported and set as default again."
- Each lab gun now has its own Rate of fire (shots a minute), Burst and Climb, saved with the rest. Automatics start at real cyclic rates (SMG 850, machine pistol 1200); pistol, long rifle and shotgun at the game's pace. The game's own cooldowns are unchanged: the lab rate is a look until Chris decides the game should follow it.
- Every gun draws its action (slide, charging handle, bolt handle, pump). Self-loading actions cycle within the gap; bolt and pump are worked by hand between shots (pump takes the support hand). Each shot throws a case from the ejection port.
- Muzzle rise still counts only the latest shot, so Chris's tuned rises keep their look at slow rates; Climb adds the walk-up under fast fire.
- Defaults take Chris's exported tuning of 2026-12-15: pistol 2.15/21.5/2.5, SMG 1.6/4/3.1, rifle 5.2/3.5/0.5, shotgun 6.75/22.5/2, machine pistol 2/18.5/2.9 (push back m/s, rise degrees, spread degrees).

## 2026-12-15 Lab stairs: hips carried from the feet
- Chris: "there's eventually an offset where ... the hip is relative to the step or the floor behind, and the body or the person squats way too low ... the distance calculation should be done maybe based on distance to the surface that the firmly planted foot is on". Confirmed with the workings: "the straight line from the hips to the floor is just trailing and is detecting the lower step when it's really on the next step."
- Measured over 10 laps: feet drift up to two treads ahead of the body line; going up the tall flight the hips sat up to 0.55 m below the feet's floors. Now the hips' floor is the average of the feet's floors (a swinging foot's moving from the floor it left to the one it lands on with its swing): at most 0.15 m below, at the first step, where the old reach rule still bends the knees.
- The plumb line in Show workings draws to that floor.

## 2026-12-15 Flashbangs; every grenade bounces and rolls
- Chris approved flashbangs that "throw like grenades; daze anyone in sight of the flash for a few seconds (can't aim, easily pinned)", and asked: "with all thrown items, there should be some bounces and some potential rolling."
- A flashbang is a third grenade kind (FLASH): same throw as a frag, goes off 1.5 s after it stops, hurts no one. Everyone on the street within 9 m with a clear line (the frag's wall test plus smoke) is dazed for 4 s at the centre down to 40% at the edge; facing is ignored, since the bang and glare reach someone looking away too. Dazed: no target, no shot, no throw, pinned, suppression held. A second flash keeps the longer daze, not the sum, so chaining them doesn't stun-lock forever.
- It reuses the explosion event rather than a new kind: random incidents can pick any event kind, and a flashbang should be heard and reported like a frag. The view tells the two apart by the throw's spot and tick.
- Only agents carry them for now; gang and police use can follow once there's a reason.
- Rolling: after coming down, every kind rolls on a third to all of 20% of the throw, along the throw within ±25% sideways, and stops before anything blocked. Landing (fuse, run-clear, cloud) counts from when it stops, so a frag rolling under a car's side still has its second to run from. Agents' 22 m throws stay accurate enough to use: at most 4.4 m of roll.

## 2026-12-15 Lab corners, shuttle run and body shape
- Chris asked for a triangle with three different angles to watch and tune the corner rounding, a runner going "back and forth, back and forth", and a standing body whose limb lengths and section diameters can be tuned ("I just for now want to play with it").
- Corners: angles 30°, 50°, 100° so one corner is past the shrink point by a lot, one a little, one under a right angle. The rounding is the sim's rule (reach = speed × lookAhead, at most max, shrunk by 1 + cos for turns past 90°, half of a side at most), in metres and seconds; a Tight-turn shrink slider (1 = the game) lets the shrink be judged. The runner keeps full speed through corners, as units do; slowing for a sharp corner is left for the sim's about-turn work.
- Outside foot: the Walker sets the outside foot's landing wider on a bend, scaled by sideways acceleration (full at half a g). Only the Corners station uses it for now.
- Shuttle: even acceleration and braking over set distances (easier to tune by eye than m/s²), stepping blends toward the walk's ground time below 1 m/s, pivot on the foot nearer the end with the other foot swinging round to a hip's width beside it, then push-off with that foot first. This is the lab's first look at the sim's open stop-and-pivot (tasks, Natural turns); the sim is unchanged.
- Body shape is a separate figure built straight from the settings (no IK): the IK and every other figure still use BODY's lengths, so changing the shape cannot break the other stations or the live figures. Diameters per section end as tapered cylinders; defaults match the usual drawing.
- makeStations moved to src/client/animLab/allStations.ts so the new station files can extend stations.ts without an import cycle.

## 2026-12-15 Game fire rates follow the lab
- Asked whether the game should fire at the lab's rates (which makes the SMG and machine pistol kill faster), Chris: "Yes, follow the lab". This settles the 2026-12-15 note that the lab rate was only a look.
- Each gun's cooldown became `rate` (shots a minute), the lab's default: pistol 100, SMG 850, long rifle 29, shotgun 67, machine pistol 1200. Pistol, rifle and shotgun keep their old pace exactly (their rates were the old cooldowns). Fight length > Fire rate (80%) still scales every gun, so the game fires at 80% of the lab rate; setting it to 100% makes them match.
- Gaps are worked in thousandths of a tick and the remainder carried to the next shot, so a 1.25-tick gap fires 1,1,1,2 and the rate over a run is right. One shot a tick (1200 a minute) is the ceiling.
- With only the rates changed, the range test's 4-on-4 had 21% of deaths within 2 s of full health (the limit is 8%), undoing the 2026-12-13 "fights last longer" work. Muzzle climb fixes that and mirrors the lab's Climb: each SMG shot costs 3 hit-chance points and each machine pistol shot 8, settling 15% a tick. Probe over 8 seeds: quick deaths 0.06, every fight still won, durations 14 to 37 s (before the change 15 to 37 s). Climb 6/12 also gave 0 quick deaths but felt like a nerf to the whole point of the faster guns.
- SMG and machine pistol suppression per shot cut from 10 to 3 and 2 so pinning per second stays close (about 34 and 32 a second, from 40 each).
- Threat and the gun-choice score use damage × rate in place of damage ÷ cooldown; for the three slow guns the order is unchanged.

## 2026-12-15 Fight length held by damage, not climb
- Chris on the fire-rate change: "the fire rates I think can be up ... accuracy should be tuned independently, but yes, longer duration of constant fire should affect accuracy to an extent ... the right thing here is to just reduce the damage ... this will be tuned over time for both experience and balance."
- Hits are now worked in hundredths of a hit point and the remainder carried on the target (hurtCarry), with no 1-point floor. The old floor hid how much the fast guns hurt agents (an SMG hit was 1.95, rounded to 1) and made small damage values impossible to tune. The burst guard counts in hundredths too.
- SMG damage 11 to 4, machine pistol 9 to 3; climb 3 and 8 to 1 and 2, now tunable per gun (weapon.<id>.climb). Probe over 8 seeds: quick deaths 0.00, all won, 12 to 35 s. With the old damage and hundredths, quick deaths were 0.28, which is why damage had to come down rather than climb staying high.
- Per second the fast guns still out-damage their old selves (SMG on a gang member about 19 hit points a second at full accuracy against 13 before), so the higher rate is felt.
- Muzzle flash is sized from damage, so the SMG's and machine pistol's flashes are a little smaller (0.39 m and 0.38 m).
- The roof-chase test now checks the hostiles leave the roof they chased onto; their patrol can take them up another roof later.

## 2026-12-15 Corner folds
- Chris: "the view is so cluttered on a mobile device that I almost can't see the screen or interact because of all the buttons and controls. What would be very helpful is each quadrant, the four corners have buttons that expand and collapse all of the controls clustered in that corner".
- Chris (14:32Z): "the drop-down view selector, or that should not be part of the collapsible control cluster. Neither should the minimap." So the top-right fold leaves the view picker and the minimap (with its place name) in place.
- One fold button per corner, at the cluster's outer end so it sits in the corner whether open or folded and never moves under the thumb. Folding hides everything else in that corner (the objective, testing ground panel and stats go with the top left).
- Shown on every screen size, not only phones: it is harmless on a desktop and a tablet can be as crowded.
- Folded corners are saved in the settings (folded), so a phone player sets it once.
- The folded top-right button turns orange while zone, AWARE or WANTED shows or alerts are waiting, since folding it would otherwise hide those warnings.

## 2026-12-15 Bringing a gun to bear
- Chris (12:50Z): "when an agent or an actor is engaging a target, that there is a time to turn ... There's a reasonable delay in bringing a weapon around to bear on the intended target." Then (14:05Z): "In covert mode, there needs to be a time to draw the weapon up from a holster or from their side on a strap up to aiming or firing position. In engage mode, the weapon would be held but pointed down, so there's also some time to draw upon a target. The only exception would be like pursue ... where the weapons are already drawn and at the ready, and it's really just more wherever it's currently pointed has to be swung onto target. So I think there's 3 different speeds and potentially animation involved in each of those."
- Three carries (put away, low ready, up), each stance carrying one (Covert, Engage, Pursue); gang members and officers carry put away until alerted, then up. Raises are timed per gun (draw) and for everyone (AIM.raise); the aim then swings at the gun's swing rate, and a gun fires only once it points exactly at the target. The body turns with the gun when standing; moving, it keeps its walking facing.
- Starting numbers: draw 0.7 to 1.3 s and swing 180 to 400 degrees a second by gun, low ready to aimed 0.35 s, lowered after 3 s with nothing to shoot. All tunable.
- Swing per tick uses integer Taylor terms, not engine trig, to keep the sim deterministic across machines.
- Effect: a 4-on-4 over 8 seeds still never has a quick death and agents still win all 8; fights run 17 to 34 s. The squad-link test's join time went from about 4.5 s to 6 s, its bound raised to match.
- The figures show the three carries and the swing, read from the sim; no animation lab station for it yet.

## 2026-12-15 Lab Grenade station
- Chris: "in the animation lab, there's nothing for the grenades in order to play with the amount of bounce or the amount of return energy that occurs with each bounce. And roll."
- A Grenade station throws overhand along a metre-marked line. Bounce is tuned as energy kept per bounce (restitution squared, as he put it, "return energy"), speed kept along the ground per bounce, and rolling slow-down; throw speed and angle only set up the lab's throw.
- The game's grenade drawing uses the same three bounce settings (shared grenadeBounce.ts), fitted to where the sim stops the grenade. The sim's own roll distance (GRENADE.roll) is unchanged; the station's label shows the matching percent so the two can be brought together after tuning, as with the fire rates.

## 2026-12-15 Shuttle turn in two parts; Chris's lab tuning as defaults
- Chris: the shuttle pivot was "just squatting down and twisting the whole body around". Now a catch (the foot on the ground holds while the other steps out past it, body carried on and turned a quarter, leaning toward the way back) then a turn on both feet to face back, set low like a sprinter, launching with the back foot. Took his "the foot is just leaving the ground would be the one that would catch" as the foot just leaving the ground being the one that steps out, since he then says "the pivot on the foot on the ground". New setting Step out (0.8 m).
- The catch starts under 1 m/s (was a stop under 0.3 m/s) and carries the body on at that speed, so there is no dead stop before the turn.
- His pasted settings became the lab defaults where they differed: corners (0.62 s, 1.95 m, shrink 0.7, outside foot 0.19 m), shuttle (3 m, 2.7 m, 0.75 s, squat 0.09, lean 2) and body shape (SHAPE_TUNED). Show workings stays off by default (a view choice). SHAPE_DEFAULTS stays the other figures' look. The game's own corner rounding (TURNS) is unchanged; whether it should follow the lab is asked.


## 2026-12-15 Sticky bombs, timed and remote charges
Chris asked (12:16Z) for sticky, timed and remote explosives and said "Yes" to doing them next (14:30Z).
- Sticky bomb: thrown like a frag, no bounce or roll; sticks to the nearest living person within 1.2 m of where it comes down (never the thrower), else a car it lands on (held in the car's own frame so it turns with it), else lies there. Goes off as a frag 2.5 s after it comes down; the person carrying it doesn't run. It doesn't stick to walls: a throw that meets a wall already comes down at the last open tile.
- Charges: one shared stock (2 per agent) for timed and remote, so the player chooses at planting. The nearest selected agent walks to within 1 m and spends 2 s setting it; any other order calls it off and keeps the charge. Timed goes off 10 s after it is set; Detonate sets off every agent-planted remote charge at once (one button, no per-charge picking yet).
- Bigger than a frag (220 damage, 7 m, 300 to cars, 12 m rattle). Nobody is warned or runs: a hidden charge is the point. The planter becomes wanted when it goes off, not when it is set.
- Gangs and police don't carry either yet.

## 2026-12-15 Shuttle pivot starts at the decision to stop; walkers stop and turn; sharp corners pivot
Chris (14:53Z): the pivot and foot out came too late, the runner leaning back "like the limbo"; the pivot should start when they decide to stop, leaning to the side as they're half turned with the leg out to catch. (14:55Z): pivot only at running speed, a walker just stops and turns round; the triangle's tight corner should pivot too.
- The pivot is now its own piece (animLab/pivot.ts), used by the shuttle and the corners loop, for any turn angle.
- It starts at a speed (Catch from, 3.5 m/s) instead of under 1 m/s, so braking is short and most of the slowing is in the catch; the catch is never harder than 8 m/s² (longer than its share of Pivot time if need be). Braking's lean back cut from 0.35 to 0.1 rad × Lean: the body turns side-on to stop instead.
- The catching foot is the one coming down (Chris's first description), placed ahead of the hips so the body carries on over it; it was the foot already on the ground, often behind the body.
- The body turns quickly at first, half round as the other foot lands; the lean toward the way out grows with the turn, so side-on it is to the side.
- Below Pivot above (2.5 m/s) the shuttle stops and steps round in three steps. Its Top speed is now its own setting, the gait blended from Walk to Run, so the walking turn can be seen.
- Corners turning more than Pivot corners over (140°: the 150° one) are pivots when running faster than Pivot above, braking in and speeding up out at the shuttle's rates.

## 2026-12-15 Sticky bombs stick to walls; planters walk back; walk or run
Chris: "sticky bombs don't actually stick to walls ... Whatever's clicked should be what it tries to stick to, as long as the agent can throw it that far"; "the agent just stood there after placing the bomb ... the default behavior should be to return to the previous position after placing a timer or remote"; "double-clicking should indicate that they should run or sprint to that location ... a button or something on an agent and or a squad to indicate whether they should be walking or running"; and lab settings "use these body shape settings going forward".
- A sticky bomb meeting a wall (a tile taller than GRENADE.over on the line, or the clicked tile if blocked at all) sticks 0.15 m in front of the face (Throw.wall), grabbing nobody. Range is checked first, so an out-of-range wall isn't reached.
- The planter who had to walk to the spot walks back to where it stood when ordered (plantBackX/Y), at its walk or run setting; planting within reach stays put.
- The "timed charge never blew up" report: the sim did blow it (tested), but with fog on the blast was drawn only in the squad's sight while the charge box is drawn everywhere. The squad's own charge blasts are now drawn anywhere. Flashbang/charge spots are kept a few ticks after the sim drops the throw, which also makes the white flashbang flash match (it never could: the throw was gone the tick its incident appeared).
- Walk or run: Unit.walking (agents run by default), AGENT_WALK 1.4 m/s (the lab's walk). Route legs gained a run flag (LEG 5); saves carry legStride and older 4-number legs are padded. A double-click is the hurry command marking the last leg run, so it works for plain moves and waypoints alike. Only move and plant orders use the setting; combat movement always runs.
- Lab defaults: torso far-end diameter 33 cm (was 37.5) and Show workings on, the only two differences from Chris's settings.


## 2026-12-15 Grenades bank off walls and bounce off cars and people

Chris: "grenades will bounce off of other objects such as cars or people or buildings, making it possible to throw something at a wall and have it bounce to get a grenade around a corner."

- A grenade (not a sticky bomb, which still sticks) that meets a wall in flight, or is aimed at a blocked tile, hits its face and drops back off it, 35% of the way it had left (at most 4 m), reflected off that face. Thrown at a slant, it carries on along and away from the wall: the bank shot round a corner.
- Rolling, it bounces off blocked tiles, moving cars and people's feet, the part of its way across the face turned back, keeping 50% of the roll left each time, at most 4 bounces. The whole path is worked out at the throw, from where people and cars are then: deterministic and cheap, and the drawing follows the stored corners.
- wallSpot now walks the exact line every 5 cm instead of the Bresenham tiles: the tile line can pick a tile the throw only clips after it has already gone into the wall, which put the face point inside the wall.
- New tunables `GRENADE.wallBack` and `GRENADE.rebound`; fixed `GRENADE.wallBackMax`, `GRENADE.drop`. Rules: chapter 3, Grenades steps 4 and 5.

## 2026-12-15 Aim at walls; drag out a timed charge's timer

Chris: "there's no actual way to click the wall of something for a sticky bomb or a grenade throw. It kind of clicks through to wherever it the mouse would hit the floor"; "for the timed bomb, it'd be interesting to be able to set the duration of the timer by clicking and holding and then dragging, much like we do like the spread, but for a timer, using like the radius mechanism".

- While a grenade or sticky bomb is armed, orderAt walks the pointer's ray against every blocked tile at its full height and against cars in sight (1.4 m), so the aim point lands inside the wall, crate or car drawn there. The sim already treats an aimed-at blocked tile as the wall to hit (sticky sticks, grenade banks). Other orders keep the ground-or-walkable-roof pick.
- Timed charge: press on the spot and drag out; a red ring like the duty rings, 1 m per 4 s, whole seconds, 3 to 60 s. The plant command carries `timer` (ticks); the sim clamps it (CHARGE.timerMin/timerMax) and the planter keeps it in plantTimer until it is set. A tap keeps CHARGE.timer.

## 2026-12-15 Lean out to throw

Chris: "sticking to the trying to stay behind cover. Being able to lean out and toss a grenade around a corner would be good, where it's applicable."

- A thrower on foot at ground level whose throw a wall stops short leans HEIGHT.lean (0.7 m) to the side that gets the throw at least 1 m further before a wall, and throws from there (Throw x0, y0 is the lean). It stays out (outUntil, outX/outY) through the windup and NERVE.linger, exposed as when leaning to fire: tossing round a corner has a cost.
- Reuses the fire lean rather than a separate throw lean, so the figure already draws it and the line-of-fire code already treats the thrower as out. Gang throws use it too.

## 2026-12-15 Underhand toss for short throws

Chris: "under certain distances, an underhand throw would actually make more sense as the action."

- A throw coming down within GRENADE.underhand (6 m, tunable "Toss underhand below") with no blocked tile on the line, not banked or stuck, is underhand (Throw.under = 1). Landing, roll and timing are unchanged: it is how it is drawn (from the hip, low arc), so balance doesn't move.
- Any blocked tile, even a crate, keeps it overhand: a low toss wouldn't clear it.
- The lab Grenade station now alternates overhand and underhand throws (hand swings back past the hip, hips sink, lets go about waist high, at most 6 m/s at 25°) so the motion can be tuned there before game figures get throw animations.

## 2026-12-15 Timer set on a meter

Chris: "For the timer, instead of a circle though, perhaps like either like a pie chart with a number or like a vertical meter with a number to indicate the amount of time set. Circle just looks like you're trying to set the blast radius, which is completely the wrong thing."

- Dragging up from the press fills a vertical meter (an HTML overlay standing on the press, 4 px a second, 60 s tall) with the seconds above it. Screen pixels rather than metres, so it doesn't change with zoom. Replaces the red ground ring (TIMER_RING removed).

## 2026-12-15 Faint shot lines and tracers

Chris: "So we have the lines for bullets and like, you know, shots. I'd like to fade them out a lot so that they're very barely visible. And instead introduce tracers that can be configurable as to be on or off completely, but also how many rounds should be skipped before the next tracer goes through."

- Shot lines drawn at 14% brightness. Tracers are a client-side streak (2.5 m, 160 m/s on game time) on every Nth round per shooter, counted in the view; Settings: Tracers on/off (default on), every N rounds (default 3, 1 to 20). Purely drawing: the sim and its shot records are unchanged, so replays and hashes are untouched.

## 2026-12-15 Dropped guns drawn as guns

Chris: "Weapons or items that are dropped should keep the shape of what the actual item was instead of like the spinning box. It can just be a spinning weapon rotating on its side."

- One instanced mesh per weapon kind, built from the lab gun model's parts, action and magazine, merged and centred; laid on its side, spun about the vertical, Lambert-shaded in the weapon's colour. Drawn ~0.7 m long, enlarged up to 3x (never shrunk) so pistols stay visible from the tactical camera.

## 2026-12-15 Red tracers that light their way

Chris: "I'd like to get tracers in there, with them being like a actual low-level source of light. So like if it were like a dark hallway, or a dark alley, it might light up the ground or the sides of buildings a little bit. Let's just make them red." And: "I just have it on for all of them for right now. I just want to see what it looks like."

- Streaks are red (dark red tail, bright red head). A fixed pool of 8 red point lights rides the heads of the first 8 tracers in flight (brightness 6, reach 4 m), so shaders never recompile and a heavy burst can't flood the scene with lights.
- Tracer every 1 round by default; saved settings move to it once (`tracerDefault2`). Still adjustable in Settings.

## 2026-12-15 Lighting setting and shadows

Chris: "Is there also a way to get the world not so just uniformly brightly lit? I'd like to be able to see some more like darkness and shadows cast, which will help contrast, you know, light coming from the muzzle and the tracers."

- A Lighting setting: Day, Dusk (default) and Night (src/client/view/lighting.ts). The sun or moon casts shadows; the shadow square follows the point the camera looks at and grows with the zoom (20 to 110 m half-width, 2048 map), snapped to shadow pixels so it doesn't shimmer.
- Shadows are handed out by a sweep every 30 frames over the scene: opaque lit meshes cast and catch, flat ground only catches, see-through and unlit things neither. That catches crowds and cars added mid-game without each view file knowing about shadows.
- Dusk is the default because it gives long shadows and contrast while staying readable; Night is for seeing the gunfire light the streets. No street lamps yet.

## 2026-12-15 Body shape on combatants and every lab figure

Chris: "the body parameters that I passed before. They don't seem to be actually applied to anybody. Everyone's still just rail thin. For right now, I'd like it to only be applied to combatants, so agents, gangs, police ... general crowds ... Let's just leave them the way they are right now." And: "all the other actors in the animation lab all have the original skinny body shape. They should all take on the body shape settings".

- Agents, gangs and police in play, and every lab figure, take the Body shape's thicknesses and head; the crowd keeps SHAPE_DEFAULTS. Lengths stay BODY's for everyone but the Body shape station, because the solver, gaits and gun holds are tuned to BODY; per-figure bone lengths would be a larger change.

## 2026-12-15 Sun settings

Chris: "It'd be good to have for the city and the sandbox a couple sliders or settings or parameters in the settings dialog for setting the angle of the sun and the brightness of it. So it's something I could just play with those a little bit once in a while. Because right now, I think the setting, it's good. It's like a very dark sunset. I'd like to have it just a tad bit brighter."

- Four sliders in Settings under Lighting: sun height (3-90°), sun direction (0-359°), sun brightness (0-4), sky brightness (0-2), saved as `settings.sun`. A Lighting mode now sets colours and fills the sliders from its starting values; picking a mode resets them. Colours stay with the mode so night stays blue and dusk warm whatever the sliders say.
- Dusk raised from sun 1.7 / sky 0.55 to 2.1 / 0.8.

## 2026-12-15 Clicking a roof that can't be reached

Chris: "if the rooftop of a building is not navigable, but it's clicked, it shouldn't automatically pass through to the navigable surface below and behind it. A lot of times I'll click the top of a building that has no path to getting up there, and instead ... it'll set them off walking at some point in the distance behind the building."

- The order pick (orders.ts orderAt) now stops at any blocked tile's top or side (not a parked car's, so tapping a car still boards it), not only at accessible roofs. If what it meets has no walkable roof, there is no point and no order; a tap toasts "No way up there". Grenade and charge aiming keep their own pick.
- First tried sending the squad to the building's foot instead; Chris: "it shouldn't accept a waypoint assignment at all. I'd rather that than to have them start walking towards the building when I really want them to be on top."
- Client-only: the sim and its move rules are unchanged.

## 2026-12-15 Take cover order
Chris: "There should also be a button to tell them all to take cover, because if there isn't cover within a very close distance, they just stand out in the open. It'd be nice to just tell them to find the closest cover that gives them the best attack angles and also the minimal exposure angle. But to also not all go to the same spot."
- New sim command `cover` (src/sim/takeCover.ts), Cover button beside Stop, Shift+T. Rules in docs/rules/03-combat.md "Take cover (the Cover order)".
- Enemies weighed: seen by the squad now or shooting at an agent, nearest 6 within 40 tiles. Each open tile within 10 tiles scores cover per enemy (100 a level), minus 150 per enemy that has a clear uncovered line to it, plus 120 per enemy it could shoot (clear line, in gun range), minus 12 per tile walked. Shot is worth more than half cover so agents pick spots to fight from rather than hiding out of the fight; with no gun reaching, they hide.
- Agents pick in id order and each picked spot keeps the others 2 tiles off, so they spread out. They run there and face the nearest enemy. Routes over 18 tiles (far side of a building) are skipped.
- Agents on roofs or in cars are left alone for now: roof tiles have their own cover rule (parapet) and no spot search yet.

## 2026-12-15 Theme inventory before moving anything
Phase 1 of the engine/theme split is a generated list, not a hand-kept one, so it can't go stale: tools/theme-inventory.ts reads src/content and the rules book's **hard-coded** and **fixed** marks and writes docs/theme-inventory.md, and a test fails when it is out of date. Proposed line: units of measure, the clock, the grid, game-speed choices and per-tick work budgets are engine; every design number is theme (58 of 59 content exports, 291 of 302 marked values). Chris reviews the tags by changing the engine lists in the tool.

## 2026-12-15 Starter theme is the default; the engine has no values of its own
Chris: "The current set of, there's nothing really that secret or anything with the current sets of parameters. Those can be used as a starter theme. And the starter becomes the default, because obviously a theme has to be loaded for the engine to have anything to do. Having defaults or placeholders baked directly into the engine, I don't know that makes sense... any new parameters that we do introduce, we'll also make sure we need to mirror them into the starter theme so that they're complete."
- src/content moved whole to themes/starter/content. Engine code imports it as `#theme/content/<file>.ts` (package.json "imports"; Node, TypeScript, Vitest and esbuild all resolve it). tools/build.mjs takes THEME=<name or folder> to swap the theme at build time, so a private theme can live outside the repo. Chosen over a runtime applyTheme into empty engine objects: no engine defaults to keep in step, and Tuning still edits the loaded objects in place.
- Types come from the starter for now (a theme must export the same names). A separate theme contract type can come later if a second theme diverges.
- Saves and replays carry a theme stamp (id, version, FNV-1a of the content as JSON, Tuning edits included) and refuse a different theme or different values rather than playing out differently.
- test/themeBoundary.test.ts: engine files never import themes/ directly; theme files import nothing outside their folder.

## 2026-12-15 Order pick passes through walls; only an unreachable top refuses
Chris (22:57Z): the unreachable-roof rule also stopped clicks on a building's (faded) side, so the ground seen past it couldn't be picked; "The rule should only hold for rooftops." The pick (camera pointAt with throughWalls, used by orders.ts orderAt) now counts a column only where the ray comes down onto its top (the ray was above that height one step before); a ray that comes in through a wall goes on to whatever is past it. This applies to accessible roofs' walls too: a click on the wall picks the ground or roof behind, not the roof edge. A top with no way onto it still gives no point and toasts "No way up there". Grenade and charge aiming keep hitting walls. Supersedes the "top or side" line of the 2026-12-15 roof decision.

## 2026-12-15 Take cover weighs away from danger
Chris (23:01Z): agents ran straight at enemies, right up beside them, to take cover; "nearest, but with a heavy weight towards away from sources of danger." rateSpot now adds the average change in distance to the weighed enemies: -TAKE_COVER.closer (60) per tile nearer, +TAKE_COVER.away (8) per tile further (away under the walk cost 12, so near still wins; closer at 5x the walk cost). Spots under TAKE_COVER.keepOff (5) tiles from an enemy, and nearer it than the agent already is, are left out. With no enemy known nothing changes.

## 2026-12-15 Pivot leg, easing between motions, tall stairs going down
Chris (22:51Z-22:54Z): in the shuttle and corner pivots the leg that steps out went fully straight with no bend to push off; the torso snapped upright the moment the pivot ended ("there needs to be an idea of a blend or an ease from one to the other. It can't just be a hard cutover"); his tuned Step out 0.6, Lean 1.55, Squat 0.2 became the defaults; going down the tall flight the hips sank into a deep squat.
- Pivot (pivot.ts): the foot that steps out lands no further than leaves its hip-to-ankle at 0.86 of the leg (BENT_REACH) where the hips end, risen to the run's height; Step out is the most it goes.
- Easing (stations.ts Station.easeInto / aim): when a station starts a new motion it calls easeInto(seconds); the body, head and hands then start where the last frame left them and ease to the new motion (smoothstep, slow at first). The feet are the motion's own. Into a pivot or stop turn and walking off a stop turn: 0.15 s (turns.ts EASE_IN). Out of a pivot: new Shuttle setting Ease out (0.6 s), shared by the Corners loop. This replaces the old launch lean that eased out exponentially from its full value.
- Tall stairs (stations.ts Stairs.snap, pace): going down, a foot that would land on the landing within 0.6 m of the top tread goes to the edge (toes at the nose), and a foot about to step down while the other is further back takes a short step to the edge first; the hips lead 0.25 m going down (0.12 up). The hips no longer sink below 0.47 m above the higher planted foot (was 0.42 m on the first step down, rear foot most of a stride back from the edge).

## 2026-12-16 Shuttle run defaults retuned (animation lab)

Chris (02:02Z) pasted his lab settings: "Use these as default shuttle run settings". Shuttle defaults (stations.ts TUNE defaults) are now Speed-up distance 0.8 m (was 3), Step out 0.65 m (0.6), Squat 0.11 m (0.2), Lean 1.55 -> 1.65, Ease out 0.35 s (0.6). Length, top speed, pivot-above, catch-from, braking 2.7 m and pivot 0.75 s were already his values. Only the shuttle group was taken: the same paste differs from the defaults in body springs, run, stairs, ladder and gun recoil too, which he has not asked to make defaults.

## 2026-12-16 Muzzle flash at the drawn gun's muzzle

Chris (02:06Z): the flash "appears to be emanating from their pelvis instead of the actual muzzle of each weapon. So the Z-axis is off"; then "not just move it up, but ensure that the code and the modeling is always aligning the muzzle's position, the muzzle flash's position with the end of the weapon's muzzle." The flash, its light, the shot line and the tracer were placed at a fixed 1.0 m above the floor, 0.5 m toward the target, from before people were drawn as animated figures. Now Gunfire.muzzleOf (set by scene.ts to LiveFigures.muzzleOf) gives the figure's Figure.muzzle() (the gun model's muzzle point under the posed gun) in scene metres, read after the figures are posed that frame; the flare points along the barrel. Only a shooter drawn as a plain box falls back to 0.6 m out, 1.4 m up (shots.ts BOX_MUZZLE_OUT, BOX_MUZZLE_UP). Test: liveFigures.test.ts "starts each muzzle flash and tracer at the tip of the drawn gun". The sim's shot start point (x0, y0) is unchanged: this is the drawing only.

## 2026-12-16 Licences (engine/theme split, phase 3)

Chris (2026-12-16 02:18Z, picking 1 from the list Apache-2.0 / MIT / MPL-2.0): the engine is Apache-2.0. As the split plan set out: everything outside themes/, docs/rules/ and docs/theme-inventory.md is Apache-2.0 (LICENSE, NOTICE); themes/ is PolyForm Noncommercial 1.0.0 (themes/LICENSE.md, with its Required Notice), and theme media and writing, when any exist, CC BY-NC 4.0 in their own folders with a LICENSE file; the rules book and theme inventory are CC BY-NC 4.0 (docs/LICENSE.md) because they describe the starter theme's numbers and reasons, until phase 7 moves the rules book into the theme; COMMERCIAL.md says commercial use of themes or rules book needs a licence. package.json "license": "SEE LICENSE IN README.md". Every .ts/.mjs/.js file in src, tools, test and themes starts with its SPDX-License-Identifier line; themeBoundary.test.ts checks it. The licensor and contact are the GitHub account tautologistics (no personal name or address put in the public repo); Chris confirmed (02:28Z): "Keep tautologistics". Earlier commits were never licensed, so they stay all rights reserved.

## 2026-12-16 Police hear trouble; wanted only for attacks on police or in their sight

Chris (03:30Z): "Alerting police would be good to do, to activity, shots, explosions. I'd even argue more so than gangs or other agents"; "I would also dial down the wanted level unless police are actually fired upon. Or their vehicles."
- reportTrouble (police.ts) takes the event's hearing range: every squad not leaving whose scene is within `POLICE.scene` or that has an officer on foot within the hear range × `POLICE.hearPct` (100%) stays and is alerted. A new squad is called only if none within `POLICE.scene` heard it. Gangs still hear at 60%.
- Misses on an officer and Fire here splashes over officers now alert the police squad (before: hits only).
- noteAttack: every attack by a non-officer (shot, Fire here, frag/flash/sticky throw, charge going off, run-over) sets a new per-unit attack mark `fired` (20 s); wanted is set only if the attack is on police or an officer on foot sees the attacker (policeWitness: within policeReach with a clear line). Hits on officers and damage to police cars always make the source wanted.
- Gangs recognise a Covert agent by `fired`, not `wanted`, so a shot out of police sight still blows Covert with gangs.
- Wanted points: hitGang and killGang 0 (were 1 and 4); new `shotOfficer` 2 per shot at an officer (hit or miss) and `hitPoliceCar` 3 per hit on a police car. Civilian and officer hit/kill points unchanged. hitGang, shotOfficer, hitPoliceCar in Tuning.
- Snapshot: `fired` restores from `wanted` on old saves.

## 2026-12-16 Covert leash dropped

Chris (03:30Z): "covert agents shouldn't act like anything other than any other civilian." Covert never moves on its own, so its leash did nothing; it is 0 and no longer offered in Tuning.

## 2026-12-16 HUD timers follow the rules

The KNOWN countdown (awareness.ts) now starts the drain at the earlier of last-seen + hold or knownAt + forget (police forgetting left out while wanted), matching coolHeat. The WANTED button flashes while any officer targets any living agent, not only a wanted one.

## 2026-12-16 Incident markers hidden where agents can see

Chris (03:30Z): the rings and beams over incidents "just becomes very cluttered ... It's not necessary within direct sight of agents because ... the thing causing it's already visible". syncIncidents (mapMarkers.ts) skips any incident whose true spot is in an agent's sight now, fog on or off. The minimap still shows them.

## 2026-12-16 Speed ramps for people

Chris (earlier): "a ramp up and ramp down from stop to walking and walking to running ... I don't want to have any actions that are just instantaneous changes in a vector"; 03:30Z: "yes, I'd like to work on the speed ramps as well."
- Units carry `nowSpeed`, eased toward `speed` each tick (movement.ts rampSpeed): up by AGENT_SPEED / `SPEED_RAMP.speedUp` (20 ticks, 1 s), down by AGENT_SPEED / `SPEED_RAMP.slowDown` (8 ticks, 0.4 s). Braking is planned with the discrete k-step formula so the person stops on the route's end or a hold point with a last step ≤ one down step. 0 means instant.
- Arrive-together allows for the ramp: ticksToArrive adds the time lost speeding up and braking to the target time, and paceToArriveTogether leaves each walker's braking time out of the time left (without it the longest-route agent came in 16 ticks late).
- speedUp 1 s because faster ramps (0.5 s, 0.7 s) left the drawn feet missing their marks by 0.24 m and 0.11 m.
- liveFigures blends walk into run from 1.9 to 3.3 m/s (RUN_BLEND_FROM/TO) instead of switching at one speed. (Replaced 2026-12-16 by the lab's walkToRun blend, below.)
- test/range.test.ts squad-link test measures with the ramp off: the ramp changes the geometry so that test's seed leaves the other agents idle (open point in docs/rules/09).

## 2026-12-16 Flaky smoke check fixed; corner rounding stays

The pick-up list smoke check marks the drop tiles explored instead of waiting for vision. Chris: "The game corners are fine the way they are, just don't worry about it right now."

## 2026-12-16 Roof sight matches the line of fire

Chris (10:04Z): "Definitely fix the roof site." vision.ts: a viewer above the street (floor > 0) now tests every tile in its reach disc with tileLine's sloped test (eye floor+17 dm to a person's eye on that tile, building top or street) plus a smoke check between (seeFromAbove, smokeBetween). Street-level viewers keep the fan of rays. Fog from a roof now equals where agents can spot or shoot someone standing (test/roofSight.test.ts: 0 disagreements; before, ~5,400 tiles revealed that the line said were hidden in one city). Cost: about reach² lines per raised agent every 4 ticks.

## 2026-12-16 Replays carry their tuning; stable theme stamp

Chris (10:04Z) on replays after Tuning changes: "unless there's like a straightforward fix. We just have to I guess deal with it or account for it."
- tools/sim-cli.ts replay applies the replay's `tuning` (src/client/tuning.ts applyChanges) before running.
- themeStamp hashed JSON.stringify of module namespaces, whose key order differs between Node, Vitest and the esbuild bundle, so the same values stamped differently in each. It now hashes sorted-key JSON (theme.ts sortedJson). Old saves and replays are refused once.
- Left as a limit: edits made part way through a run aren't logged with their tick; restart the city after tuning for an exact replay.
- test/tunedReplay.test.ts records under tuning in Vitest and checks the CLI (Node) reports MATCH.

## 2026-12-16 Tracers with a visible round and a fading tail
Chris (10:05Z): "One thing missing from the animation lab is tracers for the shooting stage ... a slightly more faded non-tracer line. And it looks like there's a light source emitting or casting a little bit of red light around it, but there's no actual red source light, which is the bullet ... there's no persistence of vision on something that's pretty bright. So having a bit of a tail that fades out would give more of a realistic rendering of a tracer." (10:07Z): "those would be handy to have as additional parameters to tweak, and would be applicable to all guns, such as tracer tail, length, and intensity drop-off. Also occurs to me, I think each weapon needs to have a projectile velocity."
- One renderer for game and lab (src/client/view/tracerFx.ts): a glowing round sprite (the light's source), a 10-piece tail whose brightness is (1 − behind/tail)^drop-off, and a red light at the round; after landing the round goes out and the tail fades into the landing point.
- The look is the lab's Tracers settings (LabTune.tracer, saved with the lab, read in play when the lab closes): speed share 25%, tail 4 m, drop-off 2, brightness 1, round 0.18 m, light 6 / 4 m, shot line 8% (was 14%).
- WEAPONS gain `velocity` (m/s, Tuning "Bullet speed"): pistol 360, SMG 400, rifle 850, shotgun 400, machine pistol 340. Display only: hits are still settled the tick the gun fires (at these speeds 45 m takes a tick or two). Real flight time in the sim is a later option.
- The lab's shooter now fires a tracer each shot (the shotgun's first pellet); its old bright 0.1 s line is now the faint shot line.
- glowTexture moved to src/client/view/glow.ts so shots.ts and tracerFx.ts don't import each other.
- Same day, Chris (10:44Z): "Tracers are not actually rendering in the animation lab." They were drawn, but at 25% a rifle round crosses the lab's 4 m in 19 ms: one frame of round, two of tail. Now a round shows at the muzzle the frame it is fired and at the landing point the frame it lands, and the tail stays put after landing, fading over Afterglow (0.12 s, a new Tracers setting) instead of vanishing at the round's speed. Game tracers do the same. test/tracers.test.ts checks the lab rifle's round shows at least 3 frames a shot and its tail at least 8.
- Same day, Chris (10:48Z): "double the width of the board and move the ... actor to twice the distance it currently is from the board." The shooting post is now 10 m off and 0.8 m wide (`POST_DISTANCE`); the station moved 5 m back so the post stays clear of the ladder, and its camera button frames the whole range.

## 2026-12-16 Lab turns are the game's turns; Show workings in play; walk-to-run dip
Chris: "the lab turns, those need to be as part of the gameplay. Every animation and the logic that applies in the lab should immediately map to or be applicable to the game itself. There shouldn't be any gap." And: "it'd be good to be able to have that toggle on the game view as well."
- One set of corner values: TURNS (themes/starter/content/movement.ts) now holds Chris's lab tuning (lookAhead 12 ticks, max 1.95 m, shrink 70%, pivotOver 140°). The lab's Corners sliders edit those game tunables directly (saved with the game's tuning), and LabTune.corners keeps only the lab's Outside foot out.
- Turns sharper than pivotOver are not rounded in the sim (as in the lab). The cosine of that angle is worked with Bhaskara I's integer approximation (cosDegrees in src/sim/math.ts), since the sim bans Math.cos.
- Live figures bank into bends and plant the outside foot with the lab's own helpers (easeBank, outsidePlantFor), and turn their heading by angle so one doubling back turns round instead of walking backwards.
- Still a gap: the sim keeps full speed into sharp corners; braking in and the lab's pivot or stop-turn pose are not in play yet (.context/tasks.md, Natural turns).
- Show workings is in the game's Settings, sharing the lab's saved flag (saveTune), so either switch changes both.
- Walk-to-run knee dip (Chris: "this weird dip where the knee bends down real deep ... every time they start running from a stop"): causes were the walk stride stretched to 1.4× and the step cycle lagging the ground covered while accelerating, so the feet spread and the leg-reach clamp dropped the hips (0.58 m at 2.4 m/s). Fix: the lab's smooth walkToRun blend, stride never stretched past the gait's, and a Walker catch-up that advances the phase to the ground covered (not on stairs, where it broke the tread footing). Hips now stay above 0.84 m (test/liveFigures.test.ts).

## 2026-12-16 Police leave alerted gangs alone unless they are shooting
Chris, asked why police and gangs fought far from the agents: random city events every 25 s put nearby gangs on alert and called police to the same spot, and policeFoe counted any alerted gang member as a foe; arriving sirens also put gangs within 54 m on alert. Chris: "Just their mere presence, even if they're running, isn't a threat per se."
- policeFoe(gang member) = shooting at someone (alerted with a living target, gangShooting) or wanted; no longer merely alerted.
- New event field gangsLook: sirens and alarms don't send gangs to look (sirens used to via fear > 0).
- A deliberate police-gang war can come later as a mission or story event.

## 2026-12-16 Run: 1.4 m steps, 7 cm knee bend
Chris found running figures short-stepping and cramped. Run Stride 1.15 → 1.4 m and Knee bend 0.15 → 0.07 m (the lab defaults the game's figures use). Saved lab settings still holding the old defaults take the new ones (savedTune MOVED_DEFAULTS); hand-set values stay. The 12-16 knee-dip test still guards starts from a stop.
Two gait fixes came with it: on level ground the hips ease down ahead of each landing (40-90% of the swing) to where the leg will reach, as on stairs going down; and a foot handed back by a pivot or stop turn counts as just landed (landAhead NaN → set from where it stands), so the step cycle doesn't jump at the run off. The pivot step-out test's limit is 0.92 of the leg (was 0.9): with hips at 0.89 m even a foot right under them is 0.9 away.

## 2026-12-16 About-turns in play
Chris picked "about-turns in play" from the list of next steps ("Do 1 then 5").
- Sim (src/sim/movement.ts): a waypoint where the route turns past TURNS.pivotOver, with both stretches at least 0.5 m and on the ground, is a sharp corner: the walker slows to stop there (as at a route's end) and stands TURNS.pivotTicks (15) if it arrived faster than TURNS.pivotAbove (2.5 m/s), else TURNS.stepRoundTicks (18), its facing swinging round, then sets off from standing. Values are the lab's Shuttle Pivot above, Pivot time, and the stop turn's three 0.3 s steps.
- A new route that heads back past pivotOver from the way the walker was moving brakes along the old way (if open ground) and then turns. Checked once per route (Unit.turn = -2 on routeUnit): a per-tick check fired when crowd pushing carried units past waypoints, and units with queued waypoints behind them looped brake-turn-brake.
- The 0.5 m stretch minimum keeps A*'s own tiny zigzags from counting as about-turns; the 1.5 m lookahead for the reversal check is for the same reason.
- New Unit fields turn, turnX, turnY are in the snapshot and hash.
- Figures (src/client/view/liveFigures.ts): while unit.turn > 0 on the ground, play PivotTurn (sim chose a pivot) with the lab's shuttle tune but pivot time from TURNS.pivotTicks, or StopTurn, then ease back into the gait.
- Left out on purpose: arrive-together pacing ignores turn time; the game keeps SPEED_RAMP for the launch; no about-turns off the ground. The lab's Corners station still reads its own shuttle Pivot above; same default as TURNS.pivotAbove.

## 2026-12-16 Throw range per item
Chris picked throw range per item after about-turns ("Do 1 then 5"). Each thrown kind has its own range in its content block: frag GRENADE.range 22 m (unchanged), flashbang FLASH.range 26 m, smoke SMOKE.range 18 m, sticky bomb STICKY.range 15 m. Ranked by rough real weights (M84 about 240 g, M67 about 400 g, M18 about 550 g, a sticky charge about 1 kg); only the ranges are stored, not weights, so each can be tuned on its own. throwRange(kind) in src/sim/grenades.ts. Scatter, wind-up, flight speed and arc stay shared. Gangs throw only frags, so their logic is unchanged. Reach ring added the same day on Chris's yes (below).

## 2026-12-16 Reach ring while a grenade is armed
Chris: "Yes, add the ring". There was no aim marker that follows the pointer, so the ring sits round each selected agent who can throw the armed kind (src/client/view/throwReach.ts, reachRings), radius throwRange(kind), at street level. Rings for every capable thrower, not one, because orderThrow gives the throw to whichever selected agent is nearest the spot: the union is what can be reached. Not shown for planted charges (walked to, no range). Client-only; no sim change.

## 2026-12-17 Throw line instead of reach rings
Chris, on the rings round each thrower: "a line from the actor that's going to throw, and through the cursor ... a semi-transparent dashed line ... why not just show a ring under the cursor that stops when you can't go any further for a throw." Done as both: a dashed line from the would-be thrower (nearest selected agent able to throw, as orderThrow picks) to a ring at the aim point, the ring held on the line at throwRange when the pointer goes further. The aim point is throwPointAt (orderAt plus the snap to a gang member's feet, as giveThrow). Touch has no hover, so it shows while a finger is down (game.aimTouch). The line ends at the ring rather than running on to the pointer, so it reads as where the throw goes. Client-only.

## 2026-12-17 Grenade and charge colours
Chris: "make the grenades different colors than black just for now because it's hard to see. A frag can be army green or olive drab, a smoke grenade can be gray, a flashbang can be blue, a timer can be red, and a remote can be orange." Cause of the black: the grenade material was olive and three.js multiplies it by each instance's colour. Material now white; colours frag 0x6b8e23, smoke 0x9aa0a8, flashbang 0x3a7fd8, timed 0xc8302a, remote 0xe8781e. He didn't name sticky bombs; they were orange like the new remote, so they're yellow (0xe0c020) to tell them apart. "For now": these move to the theme's look with phase 5.

## 2026-12-17 Tripwire mines
Chris: "a tripwire mine where any vertical or semi-vertical surface can be clicked, and it would attach an explosion that is triggered by someone walking through it within a two-meter range. It would have a very, very faint reddish laser line coming straight out of the trigger line that goes out for two to three meters and fades the further away it is from the trip mine." Built as a third plant mode (TRIPWIRE throw kind, TRIP content): the tap picks a map tile face (all faces are upright and axis-aligned, so "semi-vertical" needs nothing extra), the agent walks there and fixes it, and its line runs 2 m straight out. Choices made, all tunable or easy to change: it goes live 2 s after it is fixed and only once nobody is on the line, so the planter can't set it off by standing there; anyone on foot sets it off, agents included (TRIP.anyone 1), since a tripwire can't tell friend from foe, and nobody paths round it yet; cars don't set it off; its blast is a frag-sized one (160, 5 m) from the mine; the laser shows only once live and fades over 2.5 m (TRIP.beam). Its own stock of 2 per agent. Not done: car sides and other moving surfaces, a preview of the line while placing it, the squad steering round its own mines.

## 2026-12-17 Animation data in the theme (engine/theme split, phase 4)
Chris: "from there, let's get the rest of the partitioning of the theme work done." The lab's tuned weights (springs, joint limits, walk/run/stairs gaits, corners, shuttle, ladder, the shooter's gun and lean), both body shapes (the tuned one and the plainer crowd one), the grenade throw and bounce settings, the throw keyframes (overhand and underhand hand paths, lean, sink, timings, underhand speed and angle) and the guns in the hand (models, recoil, spread, burst, climb) moved to themes/starter/animation/ (lab.ts, throw.ts, guns.ts). The engine keeps the types and builds LAB_DEFAULTS, SHAPE_DEFAULTS, GRENADE_DEFAULTS and the throw keys from them; nothing plays differently. Theme files can't import the engine, so the data is plain values: vectors are [x, y, z] arrays turned into THREE vectors by the engine, and the gun table is taken as the engine's shapes without the type checker (its arrays aren't tuples). Animation is drawing only, so it stays out of a save's theme stamp. Smaller animation numbers inside the engine's motion code (pivot catch share, stair lean, breathing and the like) are design constants for phase 6.

## 2026-12-17 Look and sound in the theme (engine/theme split, phase 5)
Chris: "from there, let's get the rest of the partitioning of the theme work done." What the world looks and sounds like moved to themes/starter/look/: city.ts (district, container, landmark, park, cover and climbable tints, unseen dimming, stairs, ground grid), people.ts (agents, gang, police, civilians by state), vehicles.ts (car paints and role colours, burning and wrecked, carriages and decks), lighting.ts (the Day, Dusk and Night looks and Sun starts), effects.ts (tracer defaults and colours, muzzle flash, hit marks, explosive and blast colours) and sound.ts (gunshot voices, reaches, siren pitches and cycles, car alarm notes, the clang, the two cues). The engine keeps the recipes (how a sound is built from noise, filters and envelopes; how a flash fades) and its own interface colours (selection accent, hold colour, routes, rings, marks, minimap, animation lab), which describe the controls rather than the world. HUD and help text in index.html stays with the engine for now, since it describes engine controls. Look is drawing only, so it stays out of a save's theme stamp. Nothing looks or sounds different.

## 2026-12-17 The rules book moves into the starter theme (engine/theme split, phase 7)
Chris: "from there, let's get the rest of the partitioning of the theme work done." The rules book moved from docs/rules/ to themes/starter/rules/: it says how the starter theme plays, so a different theme brings its own. It keeps CC BY-NC 4.0 (themes/starter/rules/LICENSE.md, under themes/LICENSE.md's clause for theme writing in a folder with its own licence file). docs/ now holds only the generated theme inventory (still CC BY-NC, docs/LICENSE.md); any engine documentation put there later is Apache-2.0. The rule that every behaviour change updates its chapter in the same commit is unchanged; only the path moved (tools/rules-index.ts, tools/theme-inventory.ts, test/rulesDocs.test.ts, README, COMMERCIAL.md, .context/README.md). Older entries in this log still say docs/rules: that was its place then. Done before phase 6 because it is finite; phase 6 (hard-coded design constants, chapter by chapter) goes on in batches.

## 2026-12-17 Named design constants into the theme (engine/theme split, phase 6, batch 1)
Chris: "from there, let's get the rest of the partitioning of the theme work done." Every named design constant the rules book marked **hard-coded** in the sim moved, under the same name, into the starter theme's content: a new content/world.ts (block planning: MERGE_PCT, PARK_EVERY, DISTRICT_BLOCKS, DISTRICT_MAX, LANDMARK_BLOCKS, MARKET_LANE_BLOCKS, ROOF_ACCESS_PCT, LOTS; raised walkways and transit: WALK_HEIGHT, WALK_MIN_WALL, BRIDGE_EVERY, RAIL_HEIGHT, SKYWAY_HEIGHT, TRANSIT_MIN, PILLAR_EVERY, TRAIN, SKYWAY; CAR_HEIGHT, LOW_MAX, VIEW_TILES), movement.ts (body radii, run and walk speeds, CLIMB), combat.ts (MIN_CHANCE, REPICK_TICKS, OVER_NEAR, WALL_GAP, TRIP_PICK, TRIP_EDGE, ALLY_REACH, EXTRACT_RADIUS, MISSION_GUARDS, TARGET_HP_PCT), crowd.ts (VIEW_MM), events.ts (INCIDENT_EVERY) and vehicles.ts (PLACED_CAR_FROM). The engine files import them and re-export the ones they exported, so nothing else changed; their rules marks are now **fixed** with the theme path. Kept in the engine: the street lattice (ROAD_PERIOD, ROAD_WIDTH), which traffic, transit, police posts and hideouts are all built on, so it is grid, not design. Being content, they are in a save's theme stamp, so saves from before this change refuse to load. Still to do in phase 6: the unnamed numbers inside behaviour code (think functions, spawning, driving) and the client's hard-coded design numbers, chapter by chapter, naming each as it moves.

## 2026-12-17 Combat's unnamed numbers into the theme (phase 6, batch 2, chapter 3)
The design numbers written as bare literals in combat code got names and moved into the starter theme: in content/combat.ts THREAT (how target threat is scored), POINT_BLANK, MOVING_TARGET, MAX_CHANCE (with MIN_CHANCE now hitChance's floor too), MISS (scatter, car hit), GUN_NOISE_MERGE, DROP_SPACING, GRENADE_ROLL (bounces, feet, lean gain), TAKE_COVER.held and .tries, ENEMY_RAMP.min; in content/world.ts TRAIN.carWidth and .carHeight (the carriage box shots can't pass); in animation/throw.ts THROW_ARC (the drawn flight and where sticky bombs are drawn). Values are unchanged, so play and replays are the same, but the content changed, so saves from before refuse to load. Kept in the engine, named and tagged engine in tools/theme-inventory.ts: SHOT_KEEP (how long shot records stay for the drawing), TOPUP_LOOK_EVERY (a work budget), STAGGER_MIX (a hash that spreads reaction delays), WALL_LOOK and ROLL_STEP (sampling steps). Rule used for the rest of phase 6: a number a designer would tune is theme; bookkeeping, budgets, sampling steps and hashes are engine.

## 2026-12-17 Agents chapter numbers into the theme (phase 6, batch 3, chapter 2)
Theme (values unchanged): MAX_AGENTS (content/agents.ts); FORMATION (spacings, drag-to-space limits, slot separation), ARRIVE_MIN_PACE, TURN_LOOK, TURN_STRETCH (content/movement.ts); DUTY_MIN_R, DUTY_MAX_R (moved from the client), DUTY_RING, DUTY_REACH, SPOT_TAKEN, LOOT_PICK (the loot panel's range bands and weights) (content/combat.ts); DROP_LOOK (look/effects.ts). Engine, named and tagged: FACING_MIN, PATH_BUDGET, STUCK (stuck-walker detection keeps walkers from jamming; robustness, not design), SLOT_SEARCH, ONCE_A_SECOND and TWICE_A_SECOND (staggered checks, in src/sim/unit.ts), DOUBLE_MS and DOUBLE_M (input handling). Saves from before refuse to load (content changed).

## 2026-12-17 Gang habits into the theme (phase 6, batch 4, chapter 4)
The gangs' bare numbers became one table, GANG_HABITS in content/combat.ts (squad size and stand-off, start distance, idle and wait ranges, patrol leg distances, wedge spacing, zone and post leashes, the blind wedge, the suspicious re-issue pace, hearing share, last-seen reach). Values unchanged. Engine: PATROL_TRIES (search budget), and the half-second cadences of gang word and corrupt allies now use TWICE_A_SECOND. Saves from before refuse to load.

## 2026-12-17 Police habits into the theme (phase 6, batch 5, chapter 5)
The police's bare numbers became POLICE_HABITS in content/combat.ts (where officers stand, wedge spacing, leave times, the blind wedge, the give-up pause and hunt leave, last-seen reach, the look-round pause and scene distances, how far bystanders are cleared, when a squad is removed). Values unchanged. Engine: POLICE_TRIES (search budgets) and POLICE_LOOK_EVERY (the officers' look rate, which also caps how often a squad's meter is fed, like VISION_EVERY). Saves from before refuse to load.

## 2026-12-17 Civilian and traffic habits into the theme (phase 6, batch 6, chapter 6)
CIV_HABITS in content/crowd.ts (health, first pause, curious pace, reaction times and distances, placement area, how far a heard incident is fuzzed) and TRAFFIC_HABITS in content/vehicles.ts (start spacing, braking, stopping widths, lane-hop facing, where people get out, a driver's bail-out run, car-fire incidents, emergency retry, arrival spacing, crew wait). Values unchanged. Engine: WALKABLE_TRIES, CAR_TRIES (search budgets), and the half-second emergency check uses TWICE_A_SECOND. Saves from before refuse to load.

## 2026-12-17 World and play chapters split (phase 6, batch 7, chapters 1 and 7)
Theme: MISSION_PICK in content/combat.ts (target from the farthest 4 crossings, extraction at least 20 m away, picked from the nearest 3), INCIDENT_FIRST in content/events.ts (first incident tick), STEP_ROUND_EASE moved to animation/lab.ts, AIM_COLOURS moved to look/effects.ts, and vision's EYE now reads HEIGHT.eye (same 1.7 m). Engine, named and tagged: STREAM_SALTS (rng stream salts, src/sim/rng.ts), TARGET_GROUP, and the client's controls, render and sound budgets and lab rigs (JUMP_MAX_DIST, EDGE_MARGIN_PX, PICK_PX, PICK_HEIGHT, HOSTILE_PICK, CAR_TOP, camera limits, shadow sizes, tracer lights, voices, live figure counts, lab rig geometry). The rules book's location-order default radii now point at the DUTY tunables. Values unchanged. Left hard-coded on purpose: the map generator's recipe numbers (heights table, park/yard/plaza shapes, clutter, lot shapes); whether a generator recipe is theme code is the phase 8 question. With that, phase 6 is done. Saves from before refuse to load.

## 2026-12-17 Tripwire mines spare your agents
Chris: "Tripwire should not trigger on friendlies. I believe it just killed my own agent." TRIP.anyone now defaults to 0: your agents walking into a live trip line don't set it off; gang members, officers and civilians still do. The Tuning switch "Agents set it off too" brings the old behaviour back. A blast set off by someone else still hurts agents in range. Saves from before refuse to load (theme stamp).

## 2026-12-17 Trip line set on the meter
Chris: "similar to how the timer interaction works for, I'd like to actually be able to set the trigger distance on a tripwire, where clicking and then holding and dragging will set the distance out by from which a trigger event can occur." With Trip armed, a press on the wall and a drag up fills the timer's meter in metres (30 px a metre, half-metre steps) between TRIP.lengthMin (0.5 m) and TRIP.lengthMax (8 m); a plain tap keeps TRIP.length (2 m). The plant command carries `reach` (mm), the planter holds it in plantTimer, and each mine keeps it as Throw.reach (hashed and saved). The drawn laser scales with it (TRIP.beam for a TRIP.length line). The meter was reused rather than a ground line so both drags feel the same. Saves from before refuse to load.

## 2026-12-17 Trip line dragged out as the laser
Chris, on the meter version: "I was not clear on the UX for a trip mine. The trip length should be the rendered tripwire line. So as I drag, the length of that tripwire line renders longer or shorter. And when I let go, it just stays there. Or it goes away and then after a couple seconds blinks and turns on, like activates, as it currently does." Now: press on a wall face (tripSpot) and drag out over the street; a preview mine and its laser are drawn on that face, the line reaching the pointer's street point measured along the line (half metres, TRIP.lengthMin to TRIP.lengthMax). Letting go clears the preview (his second option); the mine appears once fixed and its laser blinks on as it goes live. The laser now runs exactly the trip line's length, fading to a quarter at the end rather than to nothing past it, so TRIP.beam is gone. Replaces the meter for mines (the timer keeps its meter). Saves from before refuse to load.

## 2026-12-17 Behaviour stays in the engine; city recipes into the theme (engine/theme split, phase 8)
Chris, choosing among the phase 8 options: "I'm okay with leaving all functionality as far as behaviors like that they're capable of in the open code. I think what I'm looking to kind of hold back or protect are more the weights and things that give the specific look and feel based on using that code that applies the behaviors. So, parameters and weights, audio, graphics, models, that type of thing, as well as more specific, storylines and scenarios. That's thematic. The rest, I think, can still remain in core." So faction behaviour (think functions, spawning, driving) stays Apache-2.0 engine code with no theme hooks; the theme is data and assets, plus storylines and scenarios when they exist. Following that, the map generator's recipe numbers, the last design numbers left hard-coded, moved into themes/starter/content/world.ts as CITY_HEIGHTS (every generated height, plus the 0.6 m low-obstacle floor) and CITY_RECIPES (downtown podium chance; yard, park, plaza, arcology, container, stall and clutter shapes and counts). Values and the order of random draws are unchanged, so every seed gives the same map. Being content, they are in a save's theme stamp, so saves from before this change refuse to load.

## 2026-12-17 Real stairs and per-tile floor heights (climbing and terrain, step 2)
Chris: "I want to keep exploring the world as an interaction with it. Climbing routes. ... fire escapes and ladders. ... And actual stairs. And maybe having, as far as like world building a little bit, varying terrain ... That I'd like to explore now." First steps of the plan in climbing-and-terrain.md. The map gains two optional per-tile height arrays: `level` (the floor of a roof-layer tile) and `ground` (raised ground on layer 0, unused until the raised quarter). A walker moves between neighbouring tiles only if the floor changes by at most STAIRS.step (0.8 m), in pathing and in the clearance check, so a flight is walked tread by tread. Each building stair now tries a flight first: ceil(height / STAIRS.rise) - 1 treads (rise 0.6 m, at most STAIRS.most = 16) walked round the building's outside ring from the nearest free edge tile, each against the wall, off roads and parks, and never sealing a pocket of open ground; the foot is the new landing. A stair that can't fit one stays the old one-tile ladder. Sight, fire, grenades and vision use the tile's floor. A station platform no longer covers a stair landing. Flights draw no random numbers, but they block tiles, so maps change: saves and replays from before refuse to load.

## 2026-12-17 Ladders and fire escapes (climbing and terrain, step 3)
From Chris's 20:43 message ("fire escapes and ladders"). A building stair with no flight is climbed in place: a ladder under 9 m, a fire escape from 9 m up (LADDERS in content/world.ts). The level switches as the climb starts at the landing's waypoint, then the unit holds there for height x 20 ticks a metre on a ladder (1 m/s) or x 10 on a fire escape (2 m/s), its floor rising evenly (floorOf/climbFloor, and unitY in the client). Climbing, it can't fire, throw or plant, isn't shoved by separation and doesn't count as stuck; turning back climbs back from where it is. Route search adds the run an agent could make in that time, so a flight nearby wins. Drawn as a ladder (rails and rungs on the wall face) or a fire escape (a platform with rails each 3 m, steep flights between them, a ladder to the first). Chosen over modelling a fire escape's platforms as walkable levels: one in-place climb keeps the map's two planes, and middle platforms to shoot from can come later if wanted. A new unit field (climb), so saves from before refuse to load. Also fixed: the camera's keep-in-view height passed metres where millimetres were expected.

## 2026-12-17 Roof bridges (climbing and terrain, step 4)
Chris: "We already have bridges between buildings, but they're just at the ground level, one level up. Honestly, they could be at any level." Footbridges stay as they are; roof bridges are new: two tiles wide across a street, from one walkable roof's edge to another's at each roof's own height, sloping evenly where they differ (at most a step a tile, so up to 7.2 m apart). floor(blocks / 12) are wanted (ROOF_BRIDGES.every), 1 to 5 fit on a 192 m city. The far roof joins the near one's layer (its tiles, stairs and landings take the near id; its RoofInfo is left empty with `joined`), so pathing keeps its two planes and the per-tile floors carry the heights. Built after fillLevels from its own stream (STREAM_SALTS.roofBridges), so nothing else on the map moves; but maps with a bridge change, and saves from before refuse to load. Ladder climb time and drawn heights now read the landing's own floor, since a joined layer holds roofs of different heights.

## 2026-12-18 Fire escapes as zigzag flights with platforms you can stand on
Chris: the climber was "rendered all the way at the bottom the whole time", "I don't see any zigzag pattern", "it needs to be wider. If those are supposed to be steps, they're way too steep ... there's no room to the side of it to be able to like come around to the next one", "there's also no way to click on any specific given platform, so I can't have an agent go halfway up a building and look from there". Each fire escape is laid out after roof bridges (src/sim/mapEscapes.ts): a drop ladder to the first platform (2.4 to 4 m), then an even number of flights of 2.2 to 3.6 m each, along a wall with 4 to 5 tiles of room (else a plain ladder). The climb is kept as a place along the escape (`climb`, `climbTo`), so a unit can stop at a middle platform (Perch command), stays there on the stair's layer and can shoot. The figure is posed hand over hand on the ladder and walks the flights; a tap on a platform sends the selected agents there. Flight speed 12 ticks a metre plus 6 to turn at each platform.

## 2026-12-18 Roof bridge decks meet the roof edge
Chris: "the floor of the bridge doesn't meet to the roof of the building. It looks weird." Deck tile k (1..span) is at near + (far - near)(2k - 1)/(2 span), and a bridge needs |far - near| <= span x 0.8 m. The deck is drawn sloping from neighbour to neighbour, so its ends meet each roof.

## 2026-12-18 Tripwires on a bridge's rails
Chris: a tripwire aimed at "the sidewall or the railing of one of the bridges ... missed ... and it tried to set it on the floor on the ground below." The client picks the deck's rail and side; the mine keeps the layer it was planted on (`plantLayer`, `Throw.layer`), its line is at that floor, and only people on that layer trip it.

## 2026-12-18 A close threat comes first
Chris: "an agent was firing past an enemy right in front of him ... they were both running into each other and looked like they were dancing ... If something gets really close and has a shot on you, that has to become the most immediate threat and thing to engage." pickTarget takes the nearest enemy within 4 m (THREAT.close) that has a target of its own, would shoot back and has a clear line, before an attack order or sticky target; Covert agents still hold fire. agentThink stops a chase it set off on itself while it fights such an enemy (closeFight), so it no longer walks past it toward the attack target. Someone close but not fighting (no target) is not a close threat, so police still leave a Covert agent beside them alone.

## 2026-12-18 Nearness is part of the target score, not a 4 m rule
Chris, on the close-threat rule: "I think the proximity of an enemy should be part of the calculation, not just like a hard and fast rule of within 4 meters, but it should be part of the calculus that goes into who should be the target to engage." Replaces the close-threat override above. Within THREAT.near (10 m) a candidate's threat grows steadily to 1 + nearMul (4) times at point blank (nearThreat). An attack order's target counts THREAT.order (50%) more threat, and only enemies within 10 m are weighed against it, so far ones never steal an order; a pistol at 2 m beats an ordered machine pistol at 16 m, at 5 m it doesn't unless it is aiming at the agent. The stand-and-fight stop of an agent's own chases (closeFight) stays at 4 m (THREAT.stand).

## 2026-12-18 The raised quarter: ramps, public stairs and brush (climbing and terrain, step 5)
Chris: "maybe having... varying terrain, meaning certain areas are like higher than others, like a corner or quarter of the map is maybe a couple stories higher, and there's cement and grasses. We don't need to do render grasses, but there could be brush or other things, as well as stairs that connect higher and lower sections." On cities at least TERRAIN.minSize (192) across, one corner of TERRAIN.blocks (3) by 3 blocks, streets included, has ground TERRAIN.rise (6 m) behind a retaining wall; the street bounding it stays low. Each street crossing its edge ramps down over its last block (20 tiles, floor(60 d / 21) dm, so never a step), and a public stair of 9 treads (STAIRS.rise) runs along the raised pavement beside each edge block where it fits (the corner block gets one, two would cut off its corner pavement). Park grass up there grows brush (blocked, 0.9 m, low cover) in clumps with clear ground round them. Corner order is drawn from its own stream (STREAM_SALTS.terrain), skipping corners a merge straddles or the spawn is near, preferring one with park. Nothing else needed its own rule: walking, connectivity and crowd clearance already use steps() on the ground, and sight, fire, grenades, roof stairs and the transit and footbridge placers now read the ground (a raised open tile blocks a line below it; a lean must stay within a step of the unit's ground; roof flights and landings only on the building's own ground; skyway, rail, stations and footbridges kept off raised ground). Viewers within reach of the quarter use the sloped sight test. Drawn as a height mesh over the quarter (tops textured like the street, corners averaged between steppable neighbours so ramps slope, concrete faces down the wall and stair risers), with buildings, cars, stairs, markers, grenades, drops, ragdolls and order picking lifted onto it. 192 m maps change, so saves and replays from before refuse to load.

## 2026-12-18 Public stairs walked on along their run, from a landing; drawn as half steps
Chris saw agents fly up to the top for a step at a wall stair's foot and drop
back, get slung back up coming down, and squat on the treads: "It needs to be
aware of what someone's capable of entering, or how a person is able to
enter." Three causes: a tread was a legal step from the street or pavement
beside it (within 0.8 m), so routes came onto the flight from the side and cut
corners past the wall; the first tread was the first tile off the street; and
a figure's foot over the street or raised pavement beside a one-tile-wide tread
was drawn at that tile's height (pulling the hips down or up). Now: a landing
tile at street level is cut into the pavement in line with the treads; steps()
allows moves onto or off a tread only along the flight's run; path search
refuses a diagonal unless both tiles it cuts past can be stepped onto; the
ground draws each tread as two half-steps (0.3 m risers, 0.45 m first and last)
and footY (client/height.ts) puts a foot on the half-step under it and keeps a
foot that reaches over a tile the unit can't step onto on its own tile. The
animation lab gained Carved stairs (zigzag in a block) and Fire escape (two
storeys, game layout) loops, which showed the lab walker sending feet straight
ahead off tight turns; the courses pull such a foot back within reach.
Checked by test/terrain.test.ts and test/animLab.test.ts; not yet seen in a
real browser.

## 2026-12-18 Lean into bends only at speed
Chris: "an agent casually walking in a turn leans over in a very bizarre way",
asking for a speed threshold and a blend. The tilt into a bend (easeBank) is now
scaled by bankShare: none below Corners > Lean from (2.2 m/s), full from Full
lean at (3.6 m/s), smoothstep between. Walk is 1.4 m/s and run 4.2, so a walk
round a corner stays upright and a run tips as before. Same code in the lab and
in play; both values are lab settings (theme CORNERS). The outside-foot plant is
unchanged. Rules chapter 7. Checked by test/animLab.test.ts.

## 2026-12-18 Feet set on treads and steps by the floor's heights; steps as long as the stride
Chris asked whether stair foot placement is just the stride, and asked for feet
centred on a higher or lower surface whose edges are near, extra steps on deep
shallow ones, citing odd hips and feet flying up. Found three faults in play:
no tread rule at all; footY gave a point over a tile more than one away the
figure's own tile height (feet a metre off the tread, hips down to 0.1 m); and
the step catch-up (2026-12-16) took a whole stance as half of one, so every
foot left mid-stance (steps 0.4 m walking, 1.0 m running, lab loops too).
Decided: footing.ts places feet from the height field alone (level patches cut
at edges; short ones take the foot in the middle; deep ones keep it whole and
off edges; never the other foot's tread or behind it; no more than 0.5 m climb
a step), and on a flight the stride becomes whole treads (one a step unless the
stride is 2.5 treads). Used for any Ground with no snap of its own: play, and
the new lab Steps course; lab Stairs and courses keep their own snap. footY and
the new footSpot reach tiles walkable straight within 3 tiles (BFS, cached per
tile); feet are moved there, not just given its height. Catch-up: a foot lifts
after a whole stance (2 x duty x stride) or once it trails as far as in a
steady stride, whichever first. The sim's speed on stairs is unchanged: agents
still run up public stairs at about 4.3 m/s, so their feet patter a half tread
every 0.12 s; slowing people on stairs is a separate sim decision, put to Chris.
Rules chapters 1 and 7. Tests: test/footing.test.ts, test/terrain.test.ts.

## 2026-12-18 Stairs at each unit's walk or run setting; runs take two treads a step
Asked whether to slow people on public stairs, Chris: "Stairs should be traveled
at whatever the setting is ... walking or running. There shouldn't just be one
speed." The sim already moves people at their walk (1.4 m/s) or run (4.4 m/s)
on stairs, with no stair speed, so the sim is unchanged. The drawn run took a
half tread a step, 8.6 steps a second; treadsPerStep now adds treads to a step
past 5 steps a second (MOST_CADENCE), up to 0.65 m of climb (MOST_BOUND): a run
takes two half treads (0.6 m) a step, a walk one. The step catch-up now moves the
phase at most twice a frame's step at once (it had thrown a swinging foot a
stride in one frame setting off down a flight). Rules chapter 7; tests in
test/terrain.test.ts and test/footing.test.ts.

## 2026-12-19 Record button: the last 10 seconds of the stick figures, to a file
Chris asked for a way to capture play so the glitched motion can be studied
slowly, then for a record button saving the last 10 seconds. Decided: a ring
buffer (src/client/motionRecorder.ts) of every drawn figure each frame (joints,
legs as solved, the walker's feet and their targets, floor under each foot, the
frame's dt and sim tick), saved with ⏺ Rec in the top bar and the lab's bar as
gzipped JSON with the lab settings and the replay. tools/motion.ts lists faults
by figure and time and draws a figure from its side as an SVG contact sheet
(rasterised here with ffmpeg, which has librsvg), so I can look at the motion
frame by frame. On the claude.ai page a plain download does nothing, so the
pages declare the `downloads` capability and save through the host (plain
.json, the host takes no .gz); some Android apps answer host_unavailable, and
the toast says to open the page in a browser. The demo site downloads .json.gz. Rules chapter 7;
test/motionRecorder.test.ts.

## 2026-12-19 Motion: general rules for hips, lean and knees, and a motion audit
Chris, approving the stair-run fix: "solid approaches and generalized approaches
... not one-off little fixes ... a very sound and solid approach that works for
99.9% of the cases". Recorded walks and runs (public stair, city, lab) with the
recorder and sorted faults by cause, then fixed causes, not cases:
- Hip floor: a straight line from each foot's floor at mid-stance to the next
  foot's (where it lands), not the average of the two feet's floors.
- Reach limit: one continuous rule (planted full; swinging lets go of where it
  is over 40% of the swing, asks for where it lands in proportion to the swing
  done), replacing three special cases switched on at set moments.
- Hips rise at most 1.2 m/s or twice the floor line's climb; swinging ankle never
  within 0.36 m of its hip (FOLD).
- Lean into bends kept signed (left positive), in play and the lab: the side used
  to flip at once when a bend changed direction (hips and chest jumped 0.5 m).
- Knee: a hinge across the hips (bend direction = right x leg line), not a pole
  point that could fall on the leg's line.
test/motionAudit.test.ts runs the scenarios on every build with limits on each
fault's total time. Before/after (fault seconds): stair walk hips jumping 1.83 to
0.07; city run flung joints 0.77 (worst 50 m/s) to 0.13 (22), legs short 2.23 to
0.95; stair run legs short 0.80 to 0.28; lab hips jumping 0.83 to 0.25, flung
0.45 to 0.17. Left: running up the stairs at full speed still flings feet and
knees at about 1 s per 13 s (0.6 m steps at 4.4 a second).
Tried and dropped: lifting a planted foot once its leg is stretched (made city
runs much worse).

## 2026-12-19 Corners the sim can't round are slowed for; feet plan along the sim's way ahead
- Chris's recording (a runner turning at a wall stair's foot): the sim took a 127° corner at 3.7 m/s (stairs, landings and treads aren't rounded and weren't slowed for), feet were planned straight on along the heading, so one went onto the roof 3 m up where the flight wraps a corner, others to the roof's height over the street (8.8 m), and the hips sat down to 0.3 m.
- Sim: unrounded corners (off plain ground) are taken no faster than turns the velocity by `TURNS.cornerSwing` (2.5 m/s): v ≤ 2.5 / (2 sin(turn/2)), braking in time as for a stop (cornerSpeedAt, cornerCap). A building's stair treads (map.level) no longer count as plain ground, so corners on flights aren't rounded across the building. Rounded street corners keep full speed (Chris's earlier call).
- Client: `routeAhead` (sim, read only) gives the unit's way ahead with its rounded curves; the walker plans landings, the body's place at landing and the hips' reach along it (Walker.update `way`). Feet never step more than 1 m up or down from the floor under the body (`STEP_MOST`); hips sink at most 0.45 m to reach (`DROP_MOST`); FOLD never pushes a foot into the floor; footY puts a layered unit's foot on the ground of tiles not on its layer.
- Tried and set aside (worse on the motion test): early lift-off of a planted foot whose leg is stretched or folded (city runs 7.7 s of flung joints), stance measured by ground travelled and distance aside (city runs flung 0.13 → 0.45 s), the route as plain waypoints without the sim's curves (the planned point jumped at each rounded corner; city runs flung 1.8 s), a cap on the catch-up's phase jump.
- Motion test: new scenarios (a run turning sharply at a public stair's foot; down a wall stair, off its foot and back up); "hips sunk" replaced by "planted leg folded" (hip to ankle under 0.45 m), as the old measure read every stride down a flight as sunk. All scenarios together: about 25 s of faults → 13 s.
- Still open: running up a flight at full speed (0.6 m steps about 4.4 a second) still flings feet and knees about 1 s in 6.5 s.

## 2026-12-19 Proximity mines: the same mine set on open ground
- Chris: "If the click is on a wall, then dragging out draws a line, and it's a tripwire. If the click is on the ground, it's kind of more like a proximity or landmine, and the dragging should be a red circle that shows the trigger radius ... the red circle for the landmine should do the same [blink, then activate] after a delay ... a faint laser line that kind of fades in and out a little bit, kind of like a laser going through a little bit of smoke. Just something subtle."
- One stock (TRIP.agent), one button (Trip renamed Mine, Shift+J), one plant mode (3): the sim decides from the spot. A wall face (tripSpot, within TRIP_PICK) is a tripwire mine as before; else open floor on the order's layer is a proximity mine (throw kind PROXIMITY = 7, planter plant 4), exactly on the spot. The plant command's reach carries the ring radius.
- Trigger: anyone on foot on its level within TRIP.ring (1.5 m; drag 0.5 to 4 m, TRIP.ringMin/ringMax), agents spared as for the tripwire; same arming (2 s, waits while someone is in the ring), fuse and blast.
- Drawing: flat purple puck; once live a faint red ring (laser light, 3.5 cm, 30%) at the radius, blinking on as the trip line does, then shimmering: drifting patches and a slow swell, never under 65% (ringShimmer). Dragging previews the puck and ring.
- Radius default 1.5 m is a guess: a step or two around the mine; Chris can tune it (Tuning > Weapons > Tripwire mine).
- Shimmer, second try (same day): Chris, "There's no shimmer or variation. It's all just one semi-transparent red circle." The first ran 65% to full of a 30% glow, slowly, on game time (frozen while paused, when mines are usually placed). Now: 55% glow, patches from three drifting waves squared (15% to full), a fifth swell every ~2 s, on the clock (performance.now) so it moves while paused. Checked by drawing the pattern at several times.

## 2026-12-20 Taps through see-through buildings; chest twist limit and backpedalling; devices apart from their owners
- Chris: clicking ground behind a building faded to show the squad hit the faded wall. Now picking (CameraRig.pointAt) passes through any building faded half way or more (Buildings.seeThroughAt, rig.seeThrough) to the ground under it, for every kind of tap.
- Chris: "their whole body will twist 180 degrees backwards ... There has to be constraints on the torso rotation, and or ... walk backwards or kind of trot backwards". Both: sim caps the speed of a unit moving with its gun up and aimed off its way (aimPace: full within AIM.twistFree 60°, down to AIM.backpedal 1.8 m/s at AIM.twistBack 120°+, by cosine). The figure twists its chest at most 60° off the hips (shoulders now follow PoseTargets.chestFacing; before, hips and shoulders both used facing and the twist was in the arms) and turns its hips the rest, sidestepping and, aimed straight back, backpedalling. Walker.update takes a travel direction apart from the hips' facing.
- Chris: devices seemed to die with their agent. The sim never tied them; the fog hid a dead thrower's grenade and blast. Own grenades are drawn and go off on screen fog or not, the throw's start floor kept apart from the thrower. Detonate needs any living agent. A mine or charge still being fixed when its planter falls is not set (not yet deployed).
- targetNearness test now holds both enemies in place: it relied on the near one running off, which a backpedalling enemy no longer does.

## 2026-12-20 One climber at a time on each stretch of ladder; the raised quarter cut away round the squad

- A ladder or fire escape is a shared, one-person-wide resource. One rule (climbBlocker) decides at every step, stepping on included: anyone alive ahead coming the other way, or ahead going the same way within `LADDERS.climbGap` (19 dm at ladder pace, 38 ticks), is in the way; someone stood on a fire escape platform is in nobody's way (platforms are wide). Waiting at an end doesn't count as stuck. A head-on meeting (only possible when someone turns back with another behind) goes to the lower id; the higher backs off to the last platform or end. Chosen over special cases (queues, reservations) because one test at every step can't be got round by any order of events.
- The raised quarter's terrain is one mesh, so it can't fade per building. Instead a shader cutaway (src/client/view/cutaway.ts) thins to a screen door whatever stands between the camera and anyone kept in view (the same list that fades buildings), above their feet level and near the line of sight. General: it works for any part of the terrain, any camera angle, and could later serve other big shapes. Screen door rather than transparency so the mesh needs no sorting.

## 2026-12-20 Bodies leave their kit; the pick-up list lists it
- Chris's "pick-up list of what a fallen body carried": the guns were already listed (2026-12-13); a body's grenades, charges and mines were lost with it. Now a body drops each kind it had as one pile (Drop.kit, Drop.count; weapon -1), and agents top up to what they set out with (the kind's `agent` count), taking as many as fit and leaving the rest.
- One table (KIT in loadout.ts) drives dropping, room, taking, the list and the drawing, so a new kind of kit is one line. canTake replaces canCarry wherever a drop of either sort is judged. Kit hashes only when present, so weapon-only states hash as before.
- Car hits and car fires and explosions were already in (2026-12-13 "Cars: damage, run-overs, drive-bys, arrivals"); hotwiring stays pushed back.

## 2026-12-20 Squad tactics: one spot rating, weights per tactic, halves taking turns
- Take cover, advance, fall back and flank all pick spots with one rating (tactics.ts rateSpot), each with its own weights (TACTICS; Take cover keeps TAKE_COVER). A new tactic is a row of weights, not new code.
- Advance and fall back move in halves (alternate ids): one half moves, the other stays and shoots, then they swap, until the job is done (everyone has a shot / nobody close / out of moves / nowhere better). Flank: half go round (angle at the enemy, scored to 90 degrees) while the rest take cover.
- State on the unit (tactic, tacticSet = lowest id, bound, bounds, tacticAt), hashed and saved. Any other order on foot ends it for that unit.
- Gangs and police choose for themselves (sideTactics, SIDE_TACTICS): fall back when half down and nerve under 60; flank when 3+, nerve 50+ and the agents mostly have cover from them; advance when nerve 60+ and 150% of the agents. 20 s rest between tactics.
- The player gets them as one-shot orders (buttons, Shift+G/Y/L). Chris's open question (direct control vs macros) stays open: one-shot orders sit under either answer.
- Balance band "fight length stretches fights" 1.25 -> 1.15: the 6 seeds went 1.42 -> 1.21 because tactic moves take time the pace settings don't scale. Win-rate bands unchanged and passing.

## 2026-12-20 Aim while moving: one rule for the game and the lab
- Chris asked whether the torso twist shows in the lab (it didn't) and said yes to a station. The hip-turn and chest-clamp rule moved out of liveFigures into animLab/aimTwist.ts, and the sim's pace rule into aimPaceAt, so the lab's Aim while moving station runs exactly the game's rule rather than a copy. Its sliders edit the game's AIM settings directly (lab and play share them).

## 2026-12-20 Hips over the feet; hips turn the short way
- Chris's Steps recording: walking down, feet landed a tread on from the plan (tread middles, never the other foot's tread) and lifted still 0.3 m ahead of the hips. Two general rules in the walker (gait.ts): a planted foot never lifts until the hips are LIFT_PAST (half a steady trail) past it, unless the other planted foot is already overdue (else a body turning back over its feet stretched that leg: city-walk legs short 0.18 s); and the hips are carried on toward where the planted feet have lately been (0.5 s average, past 0.1 m slack, up to 0.35 m). The audit gained a fault, a foot lifted ahead of the hips, and the lab may not exceed 0.1 m of it. The wait left the cycle's catch-up wanting a whole stance at once, so the next swing went through in four frames on the Steps (a leg 8 cm short of its landing): a swing now never takes less than SWING_LEAST (0.15 s), however the cycle is hurried. 0.2 s left running up the public stair with legs short 0.53 s (limit 0.4).
- Chris's Aim while moving recording: past straight behind, the HIP_KEEP hysteresis wound the hips on round, then spun most of a turn back. Now the hips ease the short way round (wrapped), with no hysteresis: half a turn either way is the same facing. Over 30 s of the station the hips' world turning fell from 1674° to 673°, the most in a frame from 7.2° to 2.2°.

## 2026-12-20 Stair pace cap
- Chris chose "Capped": stairs no faster than 1.5 m/s up, 2 m/s down (STAIR_PACE in themes/starter/content/movement.ts). General rule, not per tile kind: any floor climbing or dropping more than 40% over the metre ahead along the route, on the walker's own level, so public stairs (60%) and building treads count and road ramps (29%) don't. The walker brakes in time like for an unrounded corner, reaching stair pace `lead` (0.5 m) early so the first step onto a flight isn't a run's long one (it was two treads and a leg 0.25 m short) (stairCap in movement.ts, used by rampSpeed), and speeds up after as usual. At stair pace a run takes the public stair a half tread a step (the terrain test now expects that). The wall-stair audit's folded-leg limit went from 0.3 s to 1.1 s: a walk down it already folds 1.5 s; the cause (flights' footing vs drawn half steps) is in tasks.md. The lab's LoopStation keeps to the same function over its own ground, easing back up at SPEED_RAMP's rate. Arrive-together pacing doesn't count the slowing (noted in chapter 2).

## 2026-12-20 Building flights stood on as drawn
- Chris picked it first of three (stair footing, then damage scale, then car physics). Feet on a building flight take the drawn half steps (flightTreadY in height.ts), for a unit on that roof's level or standing on the flight or its foot, so the floor under a planted foot doesn't change when the unit's level changes at the foot. New figures put their feet on the floor (Walker's floor argument); standing feet settle only over level floor (SETTLE_STEP 3 cm). Wall-stair audit: folded 0.98 -> 0.68 s (limit 0.8), planted foot under the floor 0.5 -> 0.02 s. Tried and reverted: rewinding the cycle when a swing starts late, and drawing a swing from where it started (legs short in the city run and the lab).

## 2026-12-20 Hit points x10; damage falls off with distance
- Chris picked it second (after stair footing). Every hit-point figure is ten times what it was: unit health (agent 1000, gang 800, police 700, civilians 300, toughness 150 a point), police armour, every weapon's and explosive's damage, car strength and car damage (VEHICLE hp, burnAt, blast*, hitDamage, hitSelf). Hits were already kept in hundredths (2026-12-15); the gain is in the data's own resolution (SMG 40, machine pistol 30, room between). The balance harness is unchanged by the scale alone.
- Fall-off: each weapon has farDamage (percent of its damage left at its full range); full to `effective`, falling evenly to `range` (damageAt, src/sim/cover.ts). Used for hits, stray rounds on cars (shooter to landing point), the agent's weapon choice and target threat, so every judgement of a gun's punch agrees with what it does. Shipped: pistol 55, SMG 45, rifle 80, shotgun 25, machine pistol 40. Balance after vs before (20 seeds, noise about 15%): 4v2 squads 80 vs 65, with police 50 vs 60, lookouts 60 vs 50; the rest within a step. A reckless gang's closest approach in the charging test moved 6.0 m to 6.01 m; that test's tolerance went to rushTo + 2.5 m.

## 2026-12-20 Front-wheel steering for every car
- Chris picked it third (after stair footing and damage). His request: "proper driving mechanics with just a front-wheel steering and the need to do K-turns or U-turns. Acceleration rates and braking or deceleration rates." Every moving car (traffic, squad, police, gang, emergency) drives one way.
- Kinematic bicycle about the rear axle (carStep, carTurn.ts): speed, gear, facing and steering (curvature); the middle is axleBack ahead of the axle, so the nose swings wide and the rear tracks inside. The wheel turns at its own rate. Accel 8, brake 20 mm/tick per tick (was 30 both ways); bends no faster than the grip `lateral` holds.
- One rule for the road everywhere (bodyOff): four wheels and the middle on road tiles, body corners and sides clear of anything blocked; the body may overhang the curb. No step makes a car further off than it is (moveCar), so cars never leave the road and a car brushing the curb can always get back.
- Plans (planTurn): A* over a lattice of eight short moves (forward straight, half and full lock either way; back straight and full lock either way), turned to the car's own facing so every node is a pose the car really reaches. Costs: distance (back 1.4x), 2.5 m per change of direction, a little per change of lock. Done facing within 15 degrees, within 60 cm of the lane line, 2 m clear ahead.
- Three nested margins keep plan and drive in step whatever the sampling: plans keep 10 cm further out than the drive check (PLAN_MARGIN), plans taken up and first moves are checked every 5 cm at 10 cm inside (FOLLOW_MARGIN, FINE_STEP), the drive step itself at 15 cm inside (DRIVE_MARGIN). Between them sits room for the little a car drives off its plan and for a curb corner that falls between two checks.
- Corners: one plan per turn per crossing, from 5 m before it on the lane in, cached with a signature of the tiles within 17 m and the car's size (crossingPlan). A car on its lane rolls onto it with a straight lead-in; anywhere else it stops and plans from where it stands. Turning round is always planned standing still. Planning on the move had the car roll past the start while the wheel swung over (half a metre to 1.5 m off line); stopping first makes the plan exact.
- Driving a plan (planPace): as fast as grip allows, slowing for each later bend, to a stop at a change of direction; between two moves on different locks the wheel swings by distance over 80 cm (SWING_MM), so the bend driven matches the plan however the speed changes. carStep keeps its turn in 1/64 units, rounded (whole units lost a degree or so over a long bend). Measured: plan drops in a busy 2500-tick city fell from 173 to 3.
- A car that would run off the road steering for its route steers the least amount off that keeps it on; a refused step makes it plan from where it stands; a plan that fails at once waits 1 s before trying again (no replanning every tick).
- Seeing the way: blockedAhead looks along the moves it is making (or the bend it is steering) at what its front half would sweep; the plans keep 40 cm clear of people on foot nearby. A test's person straight ahead of a car mid-corner is now passed at 0.5 m clearance, so the stopping test picks a car driving straight; the turn-round test checks body clearance instead of centre distance.
- Turning round picks its way out of the crossing behind like any other choice (chooseWayOut), never a closed street (it used to head down a closed street and stall at the end).
- cornerAhead took its way out from the stretch after the corner's next point, wrong where that point was another corner (a fire engine overshot its first corner); now from the stretch leaving the corner.
- Width 2 m -> 1.8 m (a real car's). Emergency vehicles start 45 m off (EMS.arriveFrom, was the police and gang 70 m): taking corners for real, a fire engine from 70 m missed a burning car's 20 s.
- Tests changed for the new physics, each with a comment: traffic travel threshold 90 m over 100 s, fleeing traffic 10 m further off in 20 s (was 6 s), drive-by enemy held in the street past the first corner, grenade bounce bound from the car's width.
- Planning cost: a 30-car city over 2500 ticks spends about 5 s in all (380 plans, none failed), down from 27 s while plans were made every tick for stuck cars.
- Speed for CI (the four-city traffic test ran 37 s on the server, limit 30): corner moves are shared by every crossing whose surroundings look alike to a car (crossingPlan keys on the tiles within 19 m as the car sees them: road, map edge, and only blocked tiles next to the road), road tiles are a mask made once per map, check points are made once per margin, plan moves are checked every 46 cm (lock moves 2 checks, not 4), blockedAhead skips anything further off than it could reach, and a plan made as a car drives looks at no more than 8,000 places (LIVE_NODES; it looks again a second later). A busy city went 7 s -> 4.3 s per 125 s of play; that test now has its own 120 s limit.

## 2026-12-21 K-turns: one arc per go, wheel set while stopped
- Chris: "The k-turns are horrendous. Wheels should be turned before the car moves to get the tightest arc throughout the whole forward or backward movement." The planner mixed half lock, full lock and straight within a go, and the driver swung the wheel while rolling between them, so a turn round wiggled through many short pieces.
- planTurn now searches twice: a forward-only sweep (any lock, changing as it rolls, as a car drives round a corner) where the way to go is within 120 degrees of its facing, capped at 3,000 places; else goes only (searchMoves with goes): each go one move kind, full lock or straight, kept until a change of direction; places are told apart by the move that reached them, since that decides what may follow.
- The driver's rule (stopsAfter), for any plan: it stops between two moves that go different ways, and in a plan that backs up anywhere, also between two moves on different locks; stopped, it turns the wheel before setting off (as before). So even a lead-in to a crossing's moves in goes stops at their start. A forward-only sweep still rolls from lock to lock (wheel swinging by distance, SWING_MM).
- Measured: every crossing turn in the seed-1 city is a sweep (282 of 282); a turn round in a street is 3 to 5 goes, each on full lock (flee test: F lock, B lock, F lock, B lock, F lock).
- The paramedics test now holds the hurt civilian in place: the ambulance turning round near them in goes took long enough for them to wander out of the scene.

## 2026-12-21 Order groups; camera corner folded by default; view bookmark buttons gone
- Chris (phone): the bottom-right orders cover the map. Each row of related orders now folds to one button showing what is chosen or armed (orderGroups.ts, one table of groups): Move, Tactics, Stance, Nerve, Orders, Explosives (grenades and charges in one row, Detonate last; red while charges are down), Formation (shapes plus spacing, together, pace). A tap opens a row, a pick folds it, a tap outside folds it. Generic: the folded label is the row's `.on` button (or its name), so any row added later works the same way.
- Camera corner (bottom left) folded by default; saved settings fold it once (foldBlDefault2).
- V1-V3 buttons removed (Chris couldn't re-save with a tap and said they aren't needed); F2-F4 keys stay.
- Same day, Chris on the first cut: one wrapping row made the layout jump. Now each group is its own row up the side; options slide out to the left (max-width transition) on that row, scrolling sideways if narrow. Choice groups fold on a pick; Move and Tactics (separate actions) stay open until their button is tapped again; no fold on a tap elsewhere; several may be open.

## 2026-12-21 Phone: top bar overflow menu, minimap scaling, two-finger tilt
- Chris's phone screenshot: both top-bar halves wrapped, the second lines under the minimap and stats; no gear reachable. Now the halves never wrap; topBar.ts moves the least needed items (slider, clock, Rec, quarter speed, ?, Squad, Back, view picker, gear) into a ⋯ menu one by one until the bar fits, re-checked on resize and every 0.5 s. General: any future item is fitted the same way by adding it to SPARE.
- Minimap: a quarter of the shorter screen side (84 to 148 px; large a third, up to 220), placed under the top bar's measured bottom.
- Two fingers dragged up or down together tilt (told after 14 px: both mostly vertical, same way, gap and angle steady); anything else stays pan, pinch and twist.

## 2026-12-21 One fitting bar for every bar of buttons (fitBar.ts)
- Chris on the phone: the view picker's list closed as it opened from the ⋯ menu; with the top-right corner folded the bar ran off the screen and took the fold button with it; the animation lab's bar was "this huge blast of buttons all over the top".
- Causes: the fit moved elements twice a second (a moved select closes its list); the fit was skipped while the corner was folded; the lab bar wrapped freely.
- Generalized rather than patched per bar: src/client/fitBar.ts makes any bar fit. Rows never wrap; spare items go to a ⋯ menu least-needed first and come back when there is room; hidden items take no room; the menu keeps the bar's order; the left row scrolls sideways as a last resort so the ⋯ and fold buttons are always on screen; no refit while the menu is open or when width, page classes (folds) and what shows in the bar are unchanged. Both the game's top bar and the lab's bar use it.

## 2026-12-21 Squad chips on one row; no coplanar surfaces on the raised quarter
- Bottom-right room is measured (screen right edge to the camera pad's laid-out right edge, corners.ts --brRoom), not a fixed 190/172 px margin; squad row nowrap, scrolls sideways as a last resort. Chris: four chips sat above All, wasting height.
- Z-fighting on the raised quarter's walls: the fog's copy of the terrain was lifted 0.015 m, which leaves vertical faces coplanar. Rule: overlays draw over their surface with a depth bias (ground.ts drawOver: polygonOffset), not a positional lift. Also terrain top triangles lying flat at street level are not emitted, so they never share the street plane.

## 2026-12-21 Armed tools own the one-finger drag (armedPress)
- Chris: dragging a grenade's aim on a phone panned the map. Audit of drag tools: box, guard/patrol ring, timed charge, tripwire, proximity mine already took the drag; thrown grenades (frag, smoke, flash, sticky...) did not (touch: pan; mouse: box select).
- One rule in pointerInput.ts armedPress for mouse and touch: an armed drag-set tool owns press+drag; new mode 'aim' follows the pointer and throws at release; a mine pressed where it can't go falls back to aim. Tap tools (route points, hold point) still leave drag to the camera. Smoke test: touch drag with smoke armed throws and does not pan.

## 2026-12-21 Fire escape footing: one floor from the shape; treads a foot fits; no step off an edge
- Chris's two recordings (up and down a fire escape in play): a 1.75 m step up onto each platform, dips, a figure that sank to the street and came back up at the top, and stringers 0.4 m out past the treads.
- Causes and general fixes: (1) footing required a tread to hold the whole sole + 3 cm each end (0.27 m); fire escape treads are 0.26 m, so no tread ever took a foot and the platform was the only patch → LEAST_TREAD 70% of the sole, heel or toe may overhang. (2) The escape floor depended on climb mode (flight vs turn) → escapeFloor reads the shape (platforms, arrival squares, treads) and picks the highest floor within 0.75 m above the body; the drawing uses the same flightTreads/arrivalSquare, and the arrival square starts at the top tread's start. (3) placeFoot allowed a drop of 'treads x rise' with the drop itself as the rise → capped at MOST_BOUND, plus NEVER_OVER even in the loose fallback; gait drops a landing still >1 m off the body floor. (4) Stringers at lane edges, treads span to them.
- Motion audit gains a fire escape run (4 agents up to the roof and down): no step climbing/dropping more than 1.15 m, no hip jump > 0.25 m a frame. tools/motion.ts skips floor checks while on a ladder (feet on rungs).
- Left as is: the escape climb pace (sim LADDERS.escapePerMetre 12: about 1.7 m up a second, a run), so steps take two or three treads and the hips still move quickly; slowing it is a balance change to raise with Chris.

## 2026-12-21 Nothing drawn in the plane of the raised ground's faces
- Chris: stairs on the raised quarter still z-fought. Cause: building flights (stairs.ts addFlight) were boxes from street level 0 up, full tile width, so on the raised ground their sides lay in the plane of the terrain faces on those tiles' edges.
- Fix: flight steps stand on the tile's ground (5 cm below) and are drawn SIDE_IN 3 cm in from the tile sides (about twice the depth precision at the farthest zoom). Terrain also keeps building tiles flat at their ground, draws no top under buildings and no face where a building wall of at least that height stands in front. Tests in terrain.test.ts (old code fails the flight one).

## 2026-12-21 Fire escape climb at a brisk walk
- Chris said yes to slowing it: LADDERS.escapePerMetre 12 -> 24 ticks a metre of rise (0.83 m/s up, ~1 m/s along the flight), turnTicks 6 -> 16 (0.8 s round onto the next flight, ~1 m/s). Climbs take about twice as long. Drop ladder unchanged (ladderPerMetre 20).

## 2026-12-21 Mission kinds: eliminate, escort, rescue, sabotage
- Chris picked the five next items in order, starting with more mission kinds ("escort, get someone through a map ... rescue ... sabotage, a device or a vehicle or a building"; subdue-and-extract to come once he picks how subduing works).
- One objective system (src/sim/mission.ts): every kind has a guarded post (group 900) and extraction; a deed (target down / hostage freed / car wrecked) opens extraction and raises the alarm; won when every living agent and the ward are in the ring; lost when every agent is down or the ward dies. Kinds are theme data (MISSION_KINDS: label and objective lines) and WARD numbers; Unit.ward/follow (engine).
- Escort: client starts with the squad; extraction at the far post; guards half way. Rescue: hostage held at the post, freed by an agent within 2.5 m. Sabotage: the ordinary parked car nearest the far crossing (reuses car damage). Wards are civilians who follow the nearest agent, on the street only, never take fright; alerted gangs shoot them.
- Client: settings.missionKind (-1 each kind in turn by mission number, default), missionFocus.ts for objective spot/text and the ward, cyan ward ring and minimap dot, per-kind toasts and result lines.
- Not yet: device or building sabotage; subdue-and-extract.

## 2026-12-22 Sabotage: a device or a building, as fixtures
- Chris's list for sabotage was "a device or a vehicle or a building". Built device and building as one general system (src/sim/fixtures.ts): a Fixture is anything that stands still and can be destroyed (kind, middle, tiles, hp, by, wreck tick). Every street blast hurts fixtures through one step (fixtureBlast, called from grenades.ts blast): a device like a car (car damage to radius + half a tile, walls block), a building only within 2 m of its walls. New things to destroy are a new fixture kind, not mission code.
- SABOTAGE_TARGETS (theme): vehicle, device, building; picked by the seed, or opts.sabotage; "each in turn" rotates them every fourth mission. Fallback to the next kind if none is near the post.
- Device: low 1.4 m cabinet against a tall wall on an open tile (never closes a way through); stamped blocked/low like a parked car; 2400 hp (one charge, about three frags). Building: same-height tall wall tiles joined to the nearest one, 6..300 tiles; 3000 + 20/tile hp; drawn scorched when destroyed (still stands).
- Snapshot saves fixtures and re-stamps device tiles; hash covers them.
- Rules 03 CHARGE.cars said 300; code is 3000. Rules fixed to the code.

## 2026-12-22 Subdue: an electric lasso (Chris's pick)
- Chris: "instead of tase, it could be as like an electrical charge lasso ... a blue staticky electrical line ... goes around like their chest and arms, and the subdued target then is forced to follow whatever agent it's attached to, and they get kind of pulled along. So the objective is to protect the target and the agent guiding or pulling them." Range: "up close or at a slight range, maybe within 3 to 6 meters". Not built yet.
- Next after item 1 (Chris, 2026-12-22): a quick branch with turn-based genre mechanics (action points, move ranges, cover, overwatch) on the same engine, as a second rules mode/theme. Mechanics only; no other game's names, characters, art, UI look or levels.

## 2026-12-22 Shock lasso; subdue and extract
- Built as Chris described (see "Subdue: an electric lasso" above). src/sim/lasso.ts: a general holder-captive link (Unit.towing / Unit.tether) that works on anyone not an agent, not a mission special case. LASSO in theme content (6 m, 90% within 3 m to 55% at 6 m, 0.5 s aim, 3 per agent, 2.2 m leash, snaps past 9 m or on level change/boarding/climbing/death).
- One gate for "can't fight": tethered units skip their kind's think (tick.ts) and the combat pass; holders (and agents aiming a loop) don't fire (lassoBusy). isEnemy: no one targets a captive or is targeted by one; agents never target the mission's ward.
- Mission kind 5 'subdue': an unarmed, tougher target posted with guards; ms.ward = target from the start (death loses, agents hold fire); deed = caught. "Each in turn" now cycles 5 kinds; sabotage target rotates with it.
- Client: Lasso button (Shift+H; Let go while holding), game.lassoArmed owns the press like the other armed tools; crackling blue line, wrap and sparks (view/lassoFx.ts).

## 2026-12-22 Subdue stance
- Chris: "The shot lasso should also have a button that can be used to engage it ... under the engage button. So there's covert, engage, pursue, and subdue." A fourth stance (STANCES 'subdue', lasso: true): holds fire like Covert; every LASSO.look ticks an idle Subdue agent with a lasso picks the nearest gang member (or officer it would fight) it can see within LASSO.seek (15 m) that no other agent is after, and the lasso order runs as usual. One rule in lasso.ts (subdueLook), no mission special case.

## 2026-12-22 Subdue fixes: off limits, and the unarmed hold their ground
- Chris: the unarmed target ran up to the squad once shooting started, and once lassoed another agent shot him dead (mission lost). Causes: (1) an alerted gang member with no gun hunted like any other (chasePoint to last seen) and squad tactics moved it; (2) three firing paths skipped isEnemy: an attack order's focus (canHit let focus through), a Fire here zone (zoneTarget took any HOSTILE), keeping on at the last target.
- Fix at the root: lineOfFire.offLimits (captive on either end, or agent vs the mission's ward) checked by isEnemy, canHit (before the focus exception), zoneTarget and the attack command; client tap on the one to take alive sends the lasso. unit.armed(): alerted unarmed hostiles stop chasing/tactics and hold; tactics' canMove excludes them. Tests fail on the old code.

## 2026-12-22 Two themes on one engine: starter (real time) and turns
- Chris: turn play's reach looked radius-based (ignored stairs and barriers); and "have 2 different themes. One for this turn-based system and one for the syndicate system that can be loaded and swapped ... then I'd like to land this in main".
- Reach: path.ts canStep is now the one step rule (walls, step height, public stairs along treads, no cut corners); findPath and turns.ts reachFrom both use it. Test compares reach against findPath on the raised quarter.
- Themes: themes/turns is a full copy of the starter (contract: same modules and export names, test/themeContract.test.ts), with content/game.ts GAME { label, turns }. The engine reads GAME.turns as the default for opts.turns; the client builds a turn city when it is on. The Settings checkbox is gone: the theme decides.
- One page, every theme: tools/build.mjs bundles the client once per theme (each with its own #theme), embeds each as inert text, and a loader runs the one kept in localStorage "graybox-tactics.theme". The view picker has a Game group; picking another theme keeps it and reloads. No runtime sharing between themes (each build is the engine plus that theme's values), so nothing in the engine had to become swappable at run time.
- Turn walks end within TURNS.arrive of the goal or after TURNS.stall ticks without headway; contact pause is off in turn play. tools/smoke-turns.mjs smoke-tests the turns theme.
- 2026-12-22 (Chris): call the turn/real-time split a game mode rather than a theme in thinking and docs; a three-way engine / mode / theme split is the direction, not now (ideas.md "Engine, modes and themes").

## 2026-12-22 Engine and game modes
- Chris: "let's do this now before we have more stuff that's built into the core engine. Is to really split out what is what belongs to each of the modes ... the documentation on game mechanics and rules are the canonical, and the code must follow what those documents declare. I think that can stay where it is, but there should also be a copy or a version of that specific to each mode". Plan: .context/engine-modes-split.md.
- The line: the engine says what can happen and how (world, map, walking, paths, line of fire, hit chance, shots, damage, grenades, vehicles, vision, fixtures, the lasso's catch, saves, rendering, camera, input); a mode says who acts, when and why (tick order, every AI decision, its own commands, how a game is won, its own HUD). A mode calls the engine; the engine calls a mode only through the mode interface.
- One interface, not branches: src/sim/mode.ts (GameMode: options, start, step, command, hash; registry by id) and src/client/clientMode.ts (ClientMode: enter, leave, sync, tap, ticking, pausesOnContact). world.opts.mode names the mode (theme GAME.mode by default; GAME.turns is gone); world.modeData holds its state, saved, restored and hashed through the mode. Commands the engine doesn't know are { t: 'mode', act, ... } and go to the mode. The engine has no turn fields left (Unit.ap/watch/watchPenalty and World.turn moved into the turn mode's TurnState seats).
- Phase 1 done: the turn mode moved whole to src/modes/turns (sim, screen side, rules; its bar and styles are put on the page by the mode, not index.html); the real-time tick order to src/modes/realtime/sim/step.ts; src/modes/index.ts and src/modes/client.ts register them and only src/sim/index.ts and src/client/main.ts import those. The testing ground always plays realtime.
- Canonical rules per mode: src/modes/<mode>/rules/README.md, Apache-2.0 like the mode code they define (the values they cite stay in the theme and its CC BY-NC rules book). The rules book stays canonical for the engine and values; chapter 1's tick is now the engine's four steps and points to each mode's order; 7.18a points to the mode rules. The real-time order in its README matches the code (lasso, tactics and grenades were missing from chapter 1's old list).
- test/engineBoundary.test.ts keeps the line: no engine file but the two entry points imports src/modes; every src/sim file is placed (engine, or real-time policy waiting to move); the engine's and other modes' imports of real-time policy are an allow-list that fails on a new entry and on a fixed one still listed, so it only shrinks; modes don't import each other. Tests register modes through vitest's setup file (test/setup.ts).

## 2026-12-22 Eyes on: an agent view inset (experiment)
- Chris: "a eyes on view from an agent ... seeing them advancing, aiming their gun, seeing what they see ... I don't want to commit to it" and the control: an eye "a little above each agent icon at the bottom right", tap on, tap again off, another agent's eye moves it.
- Built as an engine client feature (every mode): src/client/eyesOn.ts, one camera, the main renderer drawing the scene a second time into a scissor box left of the minimap (no second WebGL context, so no duplicated GPU memory; the shadow map is not redrawn for it). First built over the shoulder with a tap to switch; Chris tried it: "It should be from the perspective of where their head is ... tapped into their eyes and see what they see", so it is eyes only (1.62 m, 0.3 m ahead of the face, looking 10 m ahead), and taps pass through the inset. Looks along the gun while it is up, else the facing, eased.
- Cost: a second render of the scene each frame while on. Known limits: buildings faded for the main camera stay faded in the inset; the inset is not drawn while the eye is off. Rules 7.14a. To drop the experiment: remove eyesOn.ts, its two calls (controls.ts, loop.ts), Scene.renderInset and 7.14a.

## 2026-12-22 Agent view shows the street; looking round corners and scanning
- Chris: "Buildings going transparent should not happen in the agent's view. That should show exactly what the agent can see, not what we can see with our God mode view." Scene.renderInset draws with Buildings.solidView(true) (faded buildings drawn solid, ghosts hidden) and the raised quarter's cut-away cleared, then puts both back for the main view.
- Chris: scan "a tiny little bit slowly" while walking, by aggressiveness; at a blind corner turn the head and upper body and train the gun toward the turn before stepping out. Sight is all round (no view cone), so a look can't make anyone notice sooner; what it changes is where the gun points (a gun already trained there swings onto a threat in fewer ticks) and what the figure and agent view show. A view cone would change every side's spotting and the balance; not done, offered to Chris.
- Built general, not per corner: an engine look (Unit.lookX/lookY, look.ts lookStep): look at a target; walking, at the first point of the route within LOOK.ahead it can't see (a sampled tile line, every LOOK.every ticks), clamped to LOOK.most (= AIM.twistFree, so pre-aiming never slows the walk via aimPace); else a triangle-wave scan; turned at LOOK.turn. How wary each unit is, is the mode's (a Wariness callback): real time by stance (STANCES.scan 6/14/20/14) and LOOK.wary for alerted gangs and police; turn play LOOK.wary for both sides. The resting gun (carryStep) and a gun coming up point along the look. Figures: chest and low-ready gun follow the look.
- Balance bands unchanged in outcome; they now run with a 60 s limit (16 whole fights each; the default 5 s failed on a slower machine with or without this change).

- 2026-12-22 (Chris): "A wider field of vision for the camera would be good. Also the aspect ratio ... more like a human, like a person's vision." Agent view box 320 x 140 px (about 2.3:1), 120 degrees across, the vertical angle following from the box's shape.

## 2026-12-22 A view cone for every unit
- Chris: "I say add a generous view cone, maybe 160 to 180 degree, maybe 160." Built as one rule for every unit (src/sim/sight.ts): in view = within half of UNIT_TYPES[].cone (160) of where it looks (look.ts), or within UNIT_TYPES[].near (4 m) all round, or riding (sees out of every window). sees() = in view and a clear line; every noticing check goes through it: squadSees, seesToShoot (and a squadmate's call-out), Guard's ring, Subdue's pick, tactics' known enemies, gang noticing/recognising, police witness, foe spotting and suspicion. The squad's fog grid uses the same cone per agent (updateVision cones; rays outside the cone stop at the all-round radius). Being aimed at still gives the shooter away.
- Replaced, not added to: the gang and police blind wedge (GANG_HABITS.blindCos, POLICE_HABITS.blindCos, GANG.closeNotice and its Tuning row) is gone; the cone covers it for everyone.
- Balance on 16 seeds (cone 360 vs 160): 4 agents vs 1 squad 16/16 both; vs 2 squads 13/16 to 10/16; 2 agents vs 1 squad 2/16 to 1/16. Inside the bands. Test set-ups that put an enemy beside or behind an agent now turn the agent to face it.
- Later (ideas.md): recognition falling off toward the edge, and augmented vision as upgrades through viewOf.
- 2026-12-22 (Chris): "The fpv window should be resizable and draggable." Drag the view to move it, drag its corner grip to size it (min 140 x 70), double tap to put it back; kept in localStorage graybox-tactics.eyesOn.v1 and fitted to the screen each frame. The view now takes taps (they no longer pass through to the map). 120 degrees across at any shape.

## 2026-12-23 Squad plans: macros on top of the tactics
Chris chose higher-level orders layered on the existing controls, "either or
both". Four plans, each with a spot: take position (advance by halves toward
it, then guard), pin and flank (half Fire here on it, half flank round it),
break contact (fall back by halves toward a rally spot, then cover), overwatch
(cover round the spot, holding). Built only from the tactics and location
orders, so there is one way anyone moves under fire. Tactics gained a goal
spot (Unit.tacticGoalX/Y): pulled toward it (advance, fall back) or weighed as
an enemy (cover, flank). Plans are real-time mode code (src/modes/realtime/sim/plans.ts),
state in world.modeData, sent as the mode's command; Unit.plan marks members,
and any player order on foot clears it (orders.ts), so direct control always
wins for that agent.

