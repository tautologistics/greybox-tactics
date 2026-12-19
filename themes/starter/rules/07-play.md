# 7. Missions, setup, settings and controls

This chapter covers what a game is: the eliminate-and-extract mission, the campaign mission number that scales enemy strength, and how a city is built from the player's settings. It then documents every field of the Settings sheet, the Tuning panel and its presets, the testing ground, and every player-facing control and display: selection, orders by mouse, touch and keyboard, the camera, pause and speed, the on-contact pause, the minimap, status buttons and toasts, the loot panel, the squad sheet and sound.

Source: src/sim/mission.ts, src/sim/spawning.ts, src/sim/worldState.ts, src/sim/fighting.ts (enemyRamp), src/sim/orders.ts (place, posture, clear), src/client/settings.ts, src/client/settingsSheet.ts, src/client/worldSetup.ts, src/client/tuning.ts, src/client/sheets.ts, src/client/pointerInput.ts, src/client/keyboard.ts, src/client/controls.ts, src/client/orders.ts, src/client/selection.ts, src/client/camera.ts, src/client/wheelCamera.ts, src/client/cameraControls.ts, src/client/cameraViews.ts, src/client/loop.ts, src/client/minimap.ts, src/client/status.ts, src/client/missionHud.ts, src/client/overlays.ts, src/client/lootPanel.ts, src/client/squadSheet.ts, src/client/sound.ts, themes/starter/look/, src/client/index.html.

A note on marks for client code: values buried in client files (camera speeds, gesture timings) are marked hard-coded with the client file and a name, the same way as sim literals; those are the engine's controls, budgets and test rigs (tagged engine in docs/theme-inventory.md).

## 7.1 The mission: setup

A mission is set up when a city is built with the mission switched on (**setting** "Settings > Mission (eliminate and extract)" (`settings.mission`, default on); **world option** `opts.mission`, sim default off). Setup runs after the gang squads are placed, so it does not change where they go.

1. List the road crossings of the map: the centre tile of every street crossing, leaving out any crossing a park has swallowed.
2. Sort the crossings by straight-line distance from the agents' start point, farthest first (ties: smaller y, then smaller x).
3. Pick the target's post at random (seeded) from the farthest 4 crossings, or from all of them if there are fewer (**fixed** `MISSION_PICK.targetFrom` (themes/starter/content/combat.ts)).
4. Put the target there: a gang member (HOSTILE) in its own squad, group 900 (**hard-coded** `TARGET_GROUP` (src/sim/mission.ts): engine bookkeeping). Its health is 150% of a normal gang member's (**fixed** `TARGET_HP_PCT` 150, themes/starter/content/combat.ts). With the built-in gang health of 80 (**tunable** `gang.hp`, Tuning > Gangs > Fighting > "Health", next city) the target has 120. Its weapon comes from the gang weapon rotation like any gang member's.
5. Put 3 guards (**fixed** `MISSION_GUARDS` 3, themes/starter/content/combat.ts) in the same group, 1.4 m off the target in both x and y, on three of the four diagonal corners (south-east, north-west and north-east in map terms; the fourth corner is left empty). A guard whose spot is inside a building is moved to the nearest walkable tile. Guards and target are added on top of the Hostiles setting.
6. Choose extraction: from all crossings, keep those at least 20 m from the start (**fixed** `MISSION_PICK.extractAway` (themes/starter/content/combat.ts)) and at least half as far from the target as the start is (distance to target x 2 >= start-to-target distance). Sort them nearest to the start first (same tie-breaks) and pick at random (seeded) from the nearest 3 (**fixed** `MISSION_PICK.extractFrom` (themes/starter/content/combat.ts)). If none qualifies, extraction is the start tile itself.
7. Record the mission: target id, group, post, extraction point, state Running, end tick -1.

After this, the target's post becomes a guarded zone (the mission compound; see 7.4), and the guard group may also get a rooftop lookout (see 7.4).

The target's squad holds its ground rather than walking the streets, because any squad that owns a guarded zone does (src/sim/gangs.ts, holdsPost). It is also a "watchful" squad: it grows suspicious of Covert agents even without a lookout (src/sim/awareness.ts). Those rules are in the awareness and gang chapters.

Why: "A small eliminate-and-extract mission ... was built before M3 rooftops and levels, so the first playtest has a goal and a win or lose state rather than an open sandbox" (decisions, 2026-12-13, First mission comes ahead of M3). The mission is off in the sim by default "so existing skirmish worlds and the balance baseline are unchanged, on in the client", and "placed after the hostile squads so it doesn't shift their RNG" (same entry).

Code: src/sim/mission.ts (setupMission), src/sim/spawning.ts (crossings, addUnit).

## 7.2 The mission: states, winning and losing

The mission has four states: Running (0), Extract (1), Won (2), Lost (3). It is checked once per tick, near the end of the tick after combat, pick-ups and incidents (src/sim/tick.ts).

Each tick, while the mission is Running or Extract:

1. Count living agents, and how many of them are within 6 m of the extraction point (**fixed** `EXTRACT_RADIUS` 6000 mm, themes/starter/content/combat.ts). Distance is flat (x and y only), so an agent on a roof or in a car above the ring counts.
2. If no agent is alive, the mission is Lost and the end tick is recorded. This is checked first, so if the last agent and the target fall in the same tick, the mission is lost.
3. If Running: if the target is still alive, nothing more happens. Otherwise the state becomes Extract, and:
   - an Alarm event is raised where the target fell (or at its post if the unit is gone). Alarm is a kind that brings police when reported, so with police on a squad is called (see the police chapter);
   - the target's whole group (its guards, and its lookout if it has one) is put on alert at that spot, and the group knows the agents by sight (src/sim/awareness.ts, alertGroup).
   The win check does not run in the same tick.
4. If Extract: when every living agent is within the extraction radius, the mission is Won and the end tick is recorded.

Agents who are down do not need to reach extraction. Once Won or Lost the mission never changes again, but the simulation keeps running.

Where the mission shows on screen:
- Objective bar (top left, under the speed buttons): "Eliminate the target" (gold), "Get every agent to extraction" (green, with a count "there/alive"), "Mission complete", "Mission failed" (red). Tapping it, or the M key, jumps the camera to the objective: the target if the squad can see it right now, else the target's post; once extraction is open, the extraction point. The jump keeps the zoom but no further out than 50 m (**hard-coded** `JUMP_MAX_DIST` (src/client/missionHud.ts): engine, a camera control). With no mission: toast "No mission in this city".
- Minimap: a gold diamond on the target (its live position while in sight, else its post), and a green ring at extraction (faint before extraction opens, pulsing after). Every 3 s (**hard-coded** `PING_PERIOD`, src/client/minimap.ts) a ring sweeps out across the minimap from the target's known spot (gold) while Running, or from extraction (green) once open.
- The guarded-zone circle for the target's compound is always shown, even on unexplored ground (src/client/visibility.ts, zoneShown).
- Toasts: on a new city "Mission N: eliminate the target (gold ring), then get every agent to the green beacon. M or the objective bar jumps there." (6 s); on the target falling "Target down. Alarm raised. Get every agent to extraction." (4 s).
- Result sheet, on Won or Lost: title "Mission complete" or "Mission failed"; text "Mission N: target eliminated and A of B agents extracted in m:ss. Enemies get tougher next mission." or "Mission N: every agent is down." The game pauses if it is not already paused. Buttons:
  - "Play this city again": rebuilds the same seed with the current settings and unpauses.
  - "Mission N+1" after a win (labelled "New city" after a loss): after a win it sets the mission number to the finished mission's number + 1 (at most 99), then, win or loss, builds a new random city and unpauses.
  - "Squad": opens the squad sheet.
  - "Keep looking": closes the sheet; the world stays as it is.

Why: "Win = every living agent within 6 m of extraction after the target is down; lose = every agent down" and "Downing the target raises an alarm (police get called) and alerts its guards" (decisions, 2026-12-13, First mission comes ahead of M3). Minimap pings: rings sweep out "so its direction reads from the arc even off the edge" (README; decisions, 2026-12-14).

Code: src/sim/mission.ts (updateMission), src/client/missionHud.ts (objectiveAt, jumpToObjective, updateObjective, watchMission), src/client/minimap.ts (drawMission, drawPings), src/client/settingsSheet.ts (againBtn, nextCityBtn).

## 7.3 Campaign mission number and the enemy ramp

There is no campaign structure beyond a mission number. The number is **setting** "Settings > Mission number: enemies are weaker early and get tougher and hit harder each mission, up to mission 8 (next city)" (`settings.level`, default 1; whole numbers 1 to 99), passed to the city as **world option** `opts.level` (sim default 0, clamped 0 to 99). It is passed whether or not the mission is switched on, so the ramp also applies in free play and in the testing ground.

The number changes in four ways: typing it in Settings; winning a mission and pressing "Mission N+1" (sets it to the won mission's number + 1); the testing ground's − and + buttons (one step, 1 to 99, rebuilds the testing ground); a loss leaves it unchanged.

What the number does: it scales gunfire between agents and their enemies (gang members and police). Nothing else changes with it: enemy numbers, weapons and lookouts are the same at every mission.

At mission number L (L >= 1):

    up = (L - 1) x step
    toughness% = clamp(ENEMY_RAMP.toughness + up, 10, max)
    damage%    = clamp(ENEMY_RAMP.damage + up, 10, max)

At L = 0 (headless runs and tests only; the client never builds a world below 1) both are 100%.

| Value | Built-in | Mark |
|---|---|---|
| Enemy toughness at mission 1 | 70% | **tunable** `ENEMY_RAMP.toughness`, Tuning > Everyone > Mission ramp > "Enemy toughness, mission 1" |
| Enemy damage at mission 1 | 70% | **tunable** `ENEMY_RAMP.damage`, Tuning > Everyone > Mission ramp > "Enemy damage, mission 1" |
| Added each mission | 10 points | **tunable** `ENEMY_RAMP.step`, Tuning > Everyone > Mission ramp > "Added each mission" |
| Ceiling | 140% | **tunable** `ENEMY_RAMP.max`, Tuning > Everyone > Mission ramp > "Ceiling" |
| Floor | 10% | **fixed** `ENEMY_RAMP.min` (themes/starter/content/combat.ts) |

With the built-in numbers: mission 1 70%, 2 80%, 3 90%, 4 100% (the base tuning), 5 110%, 6 120%, 7 130%, 8 and later 140%.

How the percentages apply, per weapon hit (src/sim/fighting.ts, hitDamage), after the fight-pace scaling:
- A gang member's or officer's hit on an agent does damage% of its damage.
- An agent's hit on a gang member or officer is divided by toughness%: damage x 100 / toughness%. At 70% an agent's hits do about 143% of their base.
- Hits between gangs and police, and anything involving civilians, are not scaled.
- Only gunfire hits go through this. Car blasts, run-overs and other damage are not scaled.

The ramp is read live from `opts.level` and the ENEMY_RAMP table, so a Tuning change takes effect on the next hit.

The testing ground's ± buttons show a toast "Enemies as in mission N: toughness T%, damage D%".

Why: "Enemies scale by mission (Chris: 'Scale enemies by mission', after asking for kinder fights early in the progression). There's no campaign yet, so WorldOptions.level is the mission number (0 = base tuning, used by tests and headless runs) ... Only agent-vs-enemy hits scale (gang vs police unchanged)" (decisions, 2026-12-13). The ramp comment in themes/starter/content/combat.ts: "early missions kinder, tougher later".

Code: src/sim/fighting.ts (enemyRamp, hitDamage), themes/starter/content/combat.ts (ENEMY_RAMP), src/client/settingsSheet.ts (sLevel, nextCityBtn), src/client/worldSetup.ts (rangeLvDown, rangeLvUp).

## 7.4 Building a city from settings

A city is built by `createWorld` from the settings whenever the player starts one: at page load (with the saved seed), "Restart with these settings", "New random city", "Play this city again", "Mission N+1" / "New city" on the result sheet, "Restart this city with this squad" on the squad sheet, and "Leave" in the testing ground. The player's settings map to world options as follows (src/client/worldSetup.ts, newWorld):

| World option | From setting | Client default | Sim default and limits |
|---|---|---|---|
| `opts.seed` | the seed being started | saved seed, 1 | any; forced to an unsigned 32-bit integer |
| `opts.squad` | `settings.squad` | one agent of each of the 4 builds with its own kit | empty; at most 12 members; members with an unknown build dropped |
| `opts.agents` | (none) | (set from the squad's size) | 4 when no squad is given |
| `opts.civilians` | `settings.civs` | 60 | 30 |
| `opts.incidents` | `settings.incidents` | on | on |
| `opts.size` | `settings.mapSize` | 192 m | 128 m; clamped 64 to 512 |
| `opts.hostiles` | `settings.hostiles` | 8 | 0; clamped 0 to 32 |
| `opts.police` | `settings.police` | on | off |
| `opts.dispatch` | (none; on in cities) | on | on |
| `opts.rail` | (none; off in cities) | off | off |
| `opts.mission` | `settings.mission` | on | off |
| `opts.level` | `settings.level` | 1 | 0; clamped 0 to 99, whole numbers |
| `opts.lookouts` | `settings.lookouts` | on | off |
| `opts.hideouts` | `settings.hideouts` | 2 | 0; clamped 0 to 8 |
| `opts.autoPickup` | `settings.autoPickup` | on | on |
| `opts.arrivals` | `settings.arrivals` | on | off |
| `opts.ems` | `settings.ems` | on | off |
| `opts.corrupt` | `settings.corrupt` | off | off |
| `opts.traffic` | `settings.traffic` | 1 (Some) | 0; clamped 0 to 200 |

Traffic count: Off gives 0 cars; Some gives trafficFor(size) and Busy twice that, where trafficFor(size) = max(4, floor(size x size / 2400)) (**fixed** `trafficFor` in themes/starter/content/vehicles.ts): 6 cars at 128 m, 15 at 192 m, 27 at 256 m.

Build order (src/sim/spawning.ts, createWorld), all from the seeded random stream so a seed always makes the same city:

1. Generate the map (size x size tiles; with `opts.rail` a raised railway is always laid, see the map chapter).
2. Place the parked cars the map lays out, then `opts.traffic` cars driving the streets.
3. Agents: in a block at the start point, 4 to a row, 1 m apart (columns at -1.5, -0.5, +0.5, +1.5 m; rows 1 m apart going south from -0.5 m). Each squad member gets its build and kit (see 7.17). With no squad given, `opts.agents` plain agents.
4. Civilians: `opts.civilians` people, each on a random walkable tile within 50 m of the start on maps up to 128 m, or within (size / 2 - 4) m on larger maps (**fixed** `CIV_HABITS.spreadSmall`, `CIV_HABITS.spreadEdge` (themes/starter/content/crowd.ts)). Each tries 12 random tiles; if all are blocked that civilian is skipped, so the count can come out lower.
5. Gang squads: `opts.hostiles` gang members in squads of four at road crossings at least 45 m from the start (**fixed** `GANG_HABITS` (themes/starter/content/combat.ts)). Each squad takes a random unused crossing, members 0.9 m off its centre on the four diagonals, and waits 2 to 12 s (40 + random 0..199 ticks) before first moving. Groups are numbered 1, 2, 3 ... The last squad is short if the count is not a multiple of four. If crossings run out, placing stops.
6. The mission, if on (7.1).
7. Guarded zones (src/sim/mission.ts, makeZones): first the mission compound at the target's post (if there is a mission); then gang hideouts. Hideouts go through the gang groups in number order (groups below 900) and give a zone, centred on the tile of the group's first member, to each group that will not get a lookout, until `opts.hideouts` zones are made. When lookouts are on, a group gets a lookout if its position in that order is a multiple of the lookout spacing (**tunable** `LOOKOUT.every`, Tuning > Gangs > Lookouts > "One lookout per this many squads", next city; built-in 2), so those groups are skipped.
8. Rooftop lookouts, if on (src/sim/spawning.ts, postLookouts): the gang groups plus the mission group are sorted by number, and every `LOOKOUT.every`-th one from the first gets one lookout (a gang member with a machine pistol) on the nearest roof within reach, one lookout per roof (details in the gangs chapter).
9. First vision pass.

Consequences worth knowing:
- With the client defaults (2 gang squads, 2 hideouts, lookouts on, mission on) only one gang hideout is made: group 1 gets a lookout and is skipped, group 2 becomes a hideout, and there is no third squad. Hideouts are limited to the squads that have no lookout. Checked by building seeds 1, 2, 3 and 7 with those settings: zones were always the compound and group 2, and lookouts went to group 1 and the mission group.
- With lookouts on, the mission group can take a lookout slot in the sorted order (it sorts last, as group 900).
- Setting `LOOKOUT.every` to 0 in Tuning gives no lookouts at all, and no group is then skipped for hideouts (the modulo by zero never equals 0).
- Gang backup squads (see the vehicles chapter) take group numbers from a counter that starts at 901 (src/sim/spawning.ts, `nextGang`; src/sim/gangs.ts, gangBackup), one past the mission's target group, so they never join it.

What each world option switches is described in its own chapter; in short:
- `opts.incidents`: a random event every 25 s (**fixed** `INCIDENT_EVERY` 500 ticks, themes/starter/content/events.ts), first at 7.5 s (tick 150 of each 500), of a random kind out of all six event kinds, on a random walkable tile within (half the map - 4) m of the map centre.
- `opts.police`: police exist at all (reports call squads, wanted level counts).
- `opts.dispatch`: trouble and the wanted level can call squads in. Off only in the testing ground.
- `opts.arrivals`: police and gang backup come by car or train; off means police appear near the scene on foot and gangs get no backup.
- `opts.ems`: fire engines and ambulances.
- `opts.corrupt`: cops and gangs leave each other alone and side against the agents.
- `opts.autoPickup`: agents pick up any gun they walk over; off means only guns they are sent for.

Why: city size: "Chris found 128 m claustrophobic. City size is a world option (128/192/256 m, default 192 in the client; sim default stays 128 so old replays match)" (decisions, 2026-12-12). Arrivals: "a world option (default off headless, on in the client) so old police timings/tests hold" (decisions, 2026-12-13, Cars). Walk-over pick-up "stays on by default (world option autoPickup) so existing play and tests are unchanged; the client setting turns it off for players who want to choose" (decisions, 2026-12-13, Pick-up list).

Code: src/sim/spawning.ts (createWorld, spawnHostiles, postLookouts, crossings), src/sim/mission.ts (makeZones), src/client/worldSetup.ts (newWorld), themes/starter/content/vehicles.ts (trafficFor).

## 7.5 The Settings sheet

Opened with the ⚙ button. Settings are saved in the browser (localStorage key `graybox-tactics.settings.v1`) on every change and loaded at start; a saved set is merged over the defaults, so a field added later takes its default. One migration exists: settings saved before the fog default became Explored are moved to Explored once (`settings.fogDefault2`, an internal flag, default true).

Settings fall into two kinds:
- Live: take effect at once.
- Next city: read only when a city is built (7.4). The label says "(next city)" for some of these but not all; every setting in the second table below is next-city, labelled or not.

Live settings:

| Label in Settings | Field | Default | What it does |
|---|---|---|---|
| Left click or tap on ground moves the selection | `settings.leftMove` | on | Off: a plain left click or tap on the ground (or on a car, enemy, gun or train) with agents selected does nothing. Shift/Ctrl/Cmd clicks (waypoints), Route mode and an armed location order still work, as do right click, Ctrl+click and the press-and-hold facing drag. |
| Show paths of selected agents | `settings.paths` | on | Draws the path line of each selected moving agent. Off: only their waypoint dots show. While paused every moving agent's route line shows regardless. |
| Sound: gunfire, explosions, sirens, and a cue when a fight starts | `settings.sound` | on | Sound on or off (7.18). Mirrored by the mute button. |
| Volume | `settings.volume` | 70 | 0 to 100 in steps of 5. Mirrored by the top-bar slider. Raising it above 0 while sound is off turns sound on. |
| Lighting | `settings.lighting` | Dusk (`dusk`) | Picks the colours of the sun, sky and background, and fills in the four Sun settings below from its starting values (**fixed** `LIGHTING`, themes/starter/look/lighting.ts): Day (`day`): a white sun 55° up, brightness 2.2, a bright sky 1.1. Dusk: a warm sun 20° up, brightness 2.1, a blue-grey sky 0.8, so buildings throw long shadows across the streets (first tried at 1.7 and 0.55; Chris, 2026-12-15: "It's like a very dark sunset. I'd like to have it just a tad bit brighter"). Night (`night`): a faint blue moon 50° up, brightness 0.35, a near-black sky 0.22, so gunfire, tracers, explosions and burning cars light the streets. In every mode the sun or moon casts shadows from buildings, cars, people, stairs, decks and dropped guns; flat ground only catches them; see-through and unlit things (ghosted buildings, smoke, fog, routes, rings, marks) neither cast nor catch them, and the unlit overlays look the same in any light. Shadows are drawn over a square round the ground point the camera looks at, 0.9 m either way per metre the camera is from that point, 20 to 110 m (**hard-coded** `SHADOW_HALF_PER_METRE`, `SHADOW_HALF_MIN`, `SHADOW_HALF_MAX`), on a 2048-pixel map. Applies to the city and the sandbox alike. Why (decisions.md, 2026-12-15 "Lighting setting and shadows"): Chris, "Is there also a way to get the world not so just uniformly brightly lit? I'd like to be able to see some more like darkness and shadows cast, which will help contrast, you know, light coming from the muzzle and the tracers." |
| Sun height | `settings.sun.height` | 20° (Dusk's) | 3° to 90° above the horizon. Lower throws longer shadows. Each Sun setting changes the light as the slider moves and is saved when let go; picking a Lighting setting puts all four back to its starting values. Why (2026-12-15 "Sun settings"): Chris, "a couple sliders or settings or parameters in the settings dialog for setting the angle of the sun and the brightness of it. So it's something I could just play with those a little bit once in a while." |
| Sun direction | `settings.sun.turn` | 27° (Dusk's) | 0° to 359°: the way the sun or moon is, round from the map's +x side (0°) toward +y (90°). Shadows fall the other way. |
| Sun brightness | `settings.sun.brightness` | 2.1 (Dusk's) | 0 to 4: the sun or moon. |
| Sky brightness | `settings.sun.sky` | 0.8 (Dusk's) | 0 to 2: the light from the whole sky, which also lights the sides in shadow. |
| When a fight starts (a new enemy in sight, or the squad shot at) | `settings.onContact` | Keep going (`off`) | Keep going (sound cue only), Slow to ¼× (`slow`), or Pause (`pause`). See 7.13. |
| See-through buildings: fade any building hiding your agents or a fight | `settings.xray` | on | Fades buildings between the camera and a living agent, or a visible enemy within 30 m (in x and in y) of an agent. Only buildings 2.2 m or taller (**hard-coded** `SEE_THROUGH_MIN_HEIGHT`, `FIGHT_RANGE`, src/client/view/buildings.ts). Checked every 3rd frame; fades in over 0.35 s to 14% opacity and back over 0.5 s. |
| Minimap turns with the camera (off: north always up) | `settings.miniTurn` | on | See 7.14. |
| Orthographic camera | `settings.ortho` | off | Orthographic instead of perspective projection. Also toggled by O. |
| Edge scrolling (mouse) | `settings.edge` | off | Pans when the mouse is within 14 px of a screen edge (**hard-coded** `EDGE_MARGIN_PX` (src/client/keyboard.ts): engine, input), at keyboard pan speed, only while no drag is in progress. |
| Mouse wheel tilts (off: wheel zooms, Alt + wheel tilts) | `settings.wheelTilt` | on | Swaps tilt and zoom on the plain vertical wheel. See 7.11. |
| Invert scroll tilt (up/down) | `settings.invertTilt` | on | Reverses wheel tilt direction. |
| Invert scroll rotate (left/right) | `settings.invertRotate` | on | Reverses sideways-scroll and Shift+wheel rotation. |
| Trackpad: two-finger scroll pans (pinch zooms) | `settings.wheelPan` | off | A plain wheel or two-finger scroll pans the map instead of tilting and rotating (modifier wheels unchanged). |
| Fog of war | `settings.fogMode` | Explored (`explored`) | Explored: unexplored ground hidden. Intel only (`intel`): the city shown; enemies and events need sight or sound. Full (`full`): unexplored hidden and explored-but-out-of-sight dimmed. Off (`off`). The sim always tracks vision; this only changes what is shown (rules in the vision chapter). Invalid saved values become Explored. |
| Show sim stats | `settings.stats` | off | A panel: tick, frames per second, unit count, paths found, sim ms per tick, camera pitch and distance, hostiles alive and alert, police on the streets and on the way, % of the map explored. |
| Large minimap | `settings.miniLarge` | on | Large (220 px) or normal (148 px) minimap. On screens under 480 px wide the minimap is small (96 px) whatever this says. |
| Animated figures: the 40 living and 24 dead people nearest the view centre drawn as the animation lab's figures, with its saved settings | `settings.animFigures` | on | See 7.8, Animated figures in play. Off: everyone is drawn as boxes, the dead lying on their side. |
| Show workings on the animated figures | the lab's saved settings (`showWorkings`) | on | The same switch as the lab's Show workings (7.8); turning either changes both, and the figures in play pick it up at once. Why (2026-12-16): Chris, "you can't toggle it in the game. You have to go back to the lab view." |
| Tracers: a glowing round flies down the line of fire for some rounds (shot lines themselves are faint) | `settings.tracers` | on | A tracer is a small glowing red round (orange-white at its core) with a red tail fading out behind it, flying from the muzzle to where the round landed at its gun's Bullet speed (chapter 3, weapons table) times the animation lab's Tracers > Speed share (25%: a rifle round at 212 m/s, a pistol's at 90; slowed so the eye can follow it). The tail stands in for persistence of vision, which a screen doesn't give a bright moving point: it runs Tail length (4 m) behind the round, its brightness falling as (1 − distance behind ÷ tail length) to the power Tail drop-off (2), so only the stretch near the round is bright. The round is drawn at the muzzle on the frame it is fired and at the landing point on the frame it lands, so even a short, fast shot shows; then its glow and light go out and the tail stays where it was, fading out evenly over Afterglow (0.12 s), the eye's afterimage. Why (2026-12-16): Chris, "Tracers are not actually rendering in the animation lab": at 25% a rifle round crosses the lab's 4 m in 19 ms, about one frame, and its tail went with it. It flies on game time, so it hangs in the air while paused and slows with the game speed. The first 8 tracers in flight (**hard-coded** `TRACER_LIGHTS`, src/client/view/shots.ts) each carry a red light at the round (Light 6, reaching Light reach 4 m), so a tracer lights the ground and walls it passes, most at Dusk or Night (Lighting, above), and the round itself is the light's visible source. All of these are the lab's Tracers settings, shared by every gun and by the lab's shooter (7.8, Animation lab, Tracers settings). Why (2026-12-16 "Tracers with a visible round and a fading tail"): Chris, "there's a light source emitting or casting a little bit of red light around it, but there's no actual red source light, which is the bullet. Also because of how things render versus the human eye in real life, there's no persistence of vision on something that's pretty bright. So having a bit of a tail that fades out would give more of a realistic rendering of a tracer." Before that, a 2.5 m red streak flew at 160 m/s for every gun with no round drawn. Why (2026-12-15 "Red tracers that light their way"): Chris, "I'd like to get tracers in there, with them being like a actual low-level source of light. So like if it were like a dark hallway, or a dark alley, it might light up the ground or the sides of buildings a little bit. Let's just make them red." Off: no tracers; shots show only as their faint lines (the lab's Tracers > Shot line, 8% of full brightness, 14% before 2026-12-16 when Chris asked for "a slightly more faded non-tracer line"; drawn for 3 ticks, a third dimmer each), muzzle flashes and hit marks. Why (decisions.md, 2026-12-15 "Faint shot lines and tracers"): Chris, "I'd like to fade them out a lot so that they're very barely visible. And instead introduce tracers that can be configurable as to be on or off completely, but also how many rounds should be skipped before the next tracer goes through." |
| Tracer every how many rounds a gun fires (1: every round) | `settings.tracerEvery` | 1 | 1 to 20. Each shooter's rounds are counted as the view sees them fired; the 1st, then every Nth after it (the 1st, 4th, 7th at 3), is a tracer, so a burst starts with one. Counts start again with a new city or a loaded save. Settings saved before tracers went to every round are moved to tracers on, every round, once (`settings.tracerDefault2`). Why: Chris, 2026-12-15, "I just have it on for all of them for right now. I just want to see what it looks like." |

Next-city settings:

| Label in Settings | Field | Default | Choices and what it does |
|---|---|---|---|
| Civilians (next city) | `settings.civs` | 60 | 0, 30, 60, 120, 200 passers-by. |
| Traffic (next city) | `settings.traffic` | Some (1) | None (0), Some (1), Busy (2); see 7.4. |
| Hostiles (next city) | `settings.hostiles` | 2 squads (8) | None (0), 1 squad (4), 2 squads (8), 4 squads (16) gang members. The mission's target and guards come on top. |
| Police (next city) | `settings.police` | on | Police in the city at all. |
| Mission (eliminate and extract; next city) | `settings.mission` | on | 7.1. Off is free play. |
| Gang hideouts: guarded zones that get angrier the closer you come (next city) | `settings.hideouts` | Two (2) | None (0), Two (2), Four (4); clamped 0 to 8. Fewer may be made (7.4). |
| Corrupt police: cops side with the gangs against your agents (off: cops and gangs fight once a gang is shooting; next city) | `settings.corrupt` | off | `opts.corrupt`. Also toggled by the testing ground's Corrupt cops button. |
| Police and gang backup drive in by car (next city) | `settings.arrivals` | on | `opts.arrivals`. |
| Fire engines and ambulances come out (next city) | `settings.ems` | on | `opts.ems`. |
| Pick up guns by walking over them (off: only what you send agents for, next city) | `settings.autoPickup` | on | `opts.autoPickup`. |
| Rooftop lookouts (every other enemy squad; next city) | `settings.lookouts` | on | `opts.lookouts`. |
| City size (next city) | `settings.mapSize` | 192 m | 128, 192 or 256 m square. |
| Alerts: a random gunfight, blast, alarm or siren somewhere in the city now and then (next city) | `settings.incidents` | on | `opts.incidents`: the random city event every 25 s, the first at 7.5 s (7.4). Alerts from real events are shown either way. |
| Mission number ... (next city) | `settings.level` | 1 | 7.3. |
| City seed (next city) | `settings.seed` | 1 | Whole number 1 to 999999. Used by "Restart with these settings" and at page load. |
| (Squad sheet, not on this sheet) | `settings.squad` | one of each build | 7.17. |

Buttons on the sheet:
- Restart with these settings: builds a city from `settings.seed` and all settings; toast "City N". In the testing ground it rebuilds the testing ground with that seed instead.
- New random city: picks a seed 1 to 999998 at random (browser random, not the sim's), saves it, builds that city; toast "City N". In the testing ground it rebuilds the testing ground with the new seed.
- Add agent: adds an agent at the start point (a logged sim command, so replays keep it). Refused past 12 agents, dead ones counted (**fixed** `MAX_AGENTS` 12, themes/starter/content/agents.ts); toast "Up to 12 agents". The new agent has no build: base health, one weapon from the agent weapon rotation, no carrying limit. It is not added to `settings.squad`, so it is gone in the next city.
- Copy replay: copies to the clipboard the world options, tick count, every logged command and the state hash, plus the changed Tuning values if any; toast "Replay copied (N orders)" or "Copy was blocked by the browser".
- Tune behaviour: opens the Tuning panel (7.6); the label shows "(N changed)" when values differ from built-in.
- Test events at the view centre: Gunfire, Explosion, Alarm, Police siren. Each makes a real event (a logged sim command) at the point the camera looks at, closes the sheet, and toasts "<kind> made here". These events behave like any other: police are called for kinds that call them.

Why: fog default: "Default fog is Explored (Intel second in the list); saved settings move to it once (fogDefault2)" (decisions, 2026-12-14, Fog shows the city's life); earlier "Fog styles to compare; default keeps the city alive" (decisions, 2026-12-12). Wheel: "Chris asked for a modifier to grab-pan with a mouse and for the wheel to tilt ... A setting puts the wheel back on zoom" (decisions, 2026-12-12). Inverted scroll: "Scroll tilt and rotate inverted by default (Chris), with invertTilt / invertRotate settings" (decisions, 2026-12-13). Large minimap default (decisions, 2026-12-12, Bigger default city and sight). Contact default: see 7.13.

Code: src/client/settings.ts (Settings, DEFAULTS, loadSettings), src/client/settingsSheet.ts (syncSettingsForm, setupSettingsSheet), src/client/index.html (#setSheet).

## 7.6 The Tuning panel ("Tune behaviour")

The panel lists every behaviour number a player may change (226 rows at present: Gangs 32, Police 44, Agents 25, Everyone 33, Traffic 36, Weapons 56). Other chapters document each value where it is used; this section covers the panel itself.

Layout and editing:
- Tabs by who a value affects: Gangs, Police, Agents, Everyone, Traffic, Weapons. A tab's label shows "(N)" when N of its values differ from built-in. Inside a tab, values are grouped under headings by what they control, in list order.
- Each row: the label (with " (next city)" for values read only when a city is built), a one-line explanation, a number box, the unit, and a ↺ button that appears when the value differs from built-in (its tooltip gives the built-in value). Changed rows get an outline.
- Values are shown in everyday units and stored back as the sim's integers: metres (mm / 1000, step 0.5), seconds (ticks / 20, step 0.05), m/s (mm per tick / 50, step 0.1); %, points, points per tick, kg, tiles, decimetres, hp and plain counts are shown as stored (step 1). A typed value is converted, rounded to a whole sim number and clamped at 0 (never negative). An empty or non-numeric entry is put back.
- Effect: the panel writes straight into the content tables the sim reads every tick, so a change applies on the next tick. The four "next city" rows (`gang.hp`, `LOOKOUT.every`, `LOOKOUT.reach`, `LOOKOUT.minHeight`) only matter when a city is built. `VEHICLE.hp` notes "next city for parked cars" in its help text but is not flagged.
- Saving: every change saves the set of changed values (by id, in sim units) in the browser under `graybox-tactics.tuning.v1`; with nothing changed the key is removed. Saved values are applied at page load; ids that no longer exist and invalid values are skipped.
- A count line reads "N changed from the built-in values" or "All at the built-in values".

Buttons:
- Start from: Forgiving, Built-in, Hard (presets, below). Built-in is listed first in the code; the order shown is the code's order (Built-in, Forgiving, Hard).
- Reset this tab: every value in the current tab back to built-in.
- Reset all: every value back to built-in; toast "All behaviour values back to built-in".
- Copy changed values: writes the changed values as JSON (sim units, by id) into the text box and the clipboard; toast "Changed values copied" or, if the browser blocks the clipboard, "Copy was blocked: the values are in the box below".
- Apply values from the box: reads JSON from the box. Every listed id with a finite, non-negative number is set (rounded); every other value goes back to built-in. Toast "Applied N values", or "Nothing in the box matched; everything is back to built-in", or for bad JSON "The box needs the values as copied from here".

Presets (src/client/tuning.ts, PRESETS). Pressing one first puts every value back to built-in, then sets each listed value to the given percent of its built-in number (rounded, at least 0). Toast "<Preset>: N values changed. <help>", or for Built-in "Built-in: every value back to built-in". N counts values that actually ended up different after rounding.

| Value (id, where in the panel) | Built-in | Forgiving | Hard |
|---|---|---|---|
| `gang.spot` Gangs > Noticing > "Sight range" | 24 m | 80% (19.2 m) | 115% (27.6 m) |
| `AWARE.gainFar` Gangs > Awareness > "Suspicion per look, far" | 25 | 70% (18) | 130% (33) |
| `AWARE.gainNear` Gangs > Awareness > "Suspicion per look, close" | 100 | 70% (70) | 130% (130) |
| `AWARE.decay` Gangs > Awareness > "Cooling rate" | 2 per tick | 200% (4) | 50% (1) |
| `REACTION.base` Everyone > Reaction > "First-shot delay" | 1.2 s | 175% (2.1 s) | 50% (0.6 s) |
| `REACTION.spread` Everyone > Reaction > "Extra delay, up to" | 0.6 s | 150% (0.9 s) | 50% (0.3 s) |
| `gang.hp` Gangs > Fighting > "Health" (next city) | 80 | 85% (68) | 120% (96) |
| `FIGHT_PACE.agents` Everyone > Fight length > "Agents tougher still" | 240% | 115% (276%) | 85% (204%) |
| `gang.tactics` Gangs > Fighting > "Target sense" | 25% | 60% (15%) | 180% (45%) |
| `cop.tactics` Police > Fighting > "Target sense" | 45% | (unchanged) | 130% (59%) |
| `HEAT.hitCivilian` Police > Wanted level > "Points per civilian hit" | 6 | 60% (4) | 150% (9) |
| `HEAT.killCivilian` Police > Wanted level > "Points per civilian killed" | 25 | 60% (15) | 150% (38) |
| `HEAT.hitOfficer` Police > Wanted level > "Points per officer hit" | 8 | 60% (5) | 150% (12) |
| `HEAT.killOfficer` Police > Wanted level > "Points per officer killed" | 40 | 60% (24) | 150% (60) |
| `HEAT.drain` Police > Wanted level > "Drain rate" | 1 per tick | 200% (2) | (unchanged) |
| `GANG_WORD.help` Gangs > Passing word > "Come to help within" | 30 m | 60% (18 m) | 140% (42 m) |
| `GANG_BACKUP.every` Traffic > Arrivals > "Gang backup every" | 45 s | 150% (67.5 s) | 70% (31.5 s) |

Preset descriptions as shown: Built-in "Every value as shipped."; Forgiving "Gangs notice later, open fire slower and calm down sooner; agents are tougher; police take more to escalate."; Hard "Gangs notice sooner, fire faster, fight smarter and hold a grudge; agents are less tough; police escalate quickly."

The `gang.hp` change only reaches gang members created after it (a new city, or backup that arrives later).

Replays: Copy replay adds the changed values as `tuning`, but the sim state hash does not include them, so replaying with other values diverges.

The panel is also opened from the testing ground's Tune button.

Why: "The Tune behaviour panel writes straight into the exported content objects ... which the sim reads every tick, so there is no second copy of the numbers. Values are stored as the raw integers the sim uses; the panel only converts units for display" and "Values read only when a city is built ... are marked 'next city'" (decisions, 2026-12-13, Tuning panel edits the content tables live). Presets were measured: "Forgiving 92%, Built-in 50%, Hard 33%" (tasks.md, Balance watch, 2026-12-13); the balance report takes them too (`npm run balance -- --preset hard`, README).

Code: src/client/tuning.ts (addTunable, TUNABLES, setShown, changes, PRESETS, applyPreset, applyChanges), src/client/sheets.ts (renderTuning, setupSheets), src/client/settings.ts (loadTuning, saveTuning).

## 7.7 Formations, spacing, arrive-together and walk or run (the controls)

These pick how a move order is laid out; the movement chapter covers what they do in the sim.
- Formation: Line (Z), Wedge (X), Column (C), Box (V), Spread (B), or the formation buttons (each drawn as a dot icon). Default Wedge. Toast "Formation: <name>".
- Spacing: the Spacing button or G cycles Tight 1 m, Normal 1.5 m, Loose 2.2 m (**fixed** `FORMATION.spacings`, themes/starter/content/movement.ts). Default Normal.
- Arrive together: the Together button or T toggles; default on.
- Walk or run: the button beside Together reads "Running", or "Walking" (lit) when every selected living agent is set to walk; a press or Shift+K sets them all to run if all walk, else all to walk (a logged pace command). Toast "Walking: a double-click still runs them there" or "Running"; with nobody selected, "Select agents to set them walking or running". Agents start out running.
- Double-click: a second move order (a tap, or a click that moves) within 0.4 s and 1.5 m of the last plain move or waypoint runs the selection there instead of ordering again (a logged hurry command; toast "Running there"). A facing drag is never a double-click. Chapter 2 (2.4) covers what walking and running do.
- A facing drag longer than 2.5 m with two or more agents selected overrides the spacing so the formation's frontage is twice the drag, clamped to 0.7 to 6 m between agents (src/client/pointerInput.ts, spacingForDrag). The tag under the screen then reads "Width set: X m apart. Release to send".

Why: "The facing drag's length past 2.5 m sets the spacing so the formation's frontage is twice the drag (clamped 0.7 to 6 m spacing); the arrow tip marks the end of the line. Short drags keep the Spacing setting. Client only." (decisions, 2026-12-13).

Why (walk or run): Chris, 2026-12-15, "when setting waypoints, I think double-clicking should indicate that they should run or sprint to that location. I think it'd also be good to have a button or something on an agent and or a squad to indicate whether they should be walking or running."

Code: src/client/controls.ts (setupControls, refreshButtons), src/client/keyboard.ts, src/client/pointerInput.ts (spacingForDrag), src/client/orders.ts (makeCmd, orderMove, togglePace, selectionWalks).

## 7.8 The testing ground

The view picker's Testing ground (top bar, 7.15) opens a small empty block for setting up fights by hand. Leave, or City in the picker, returns to a city.

The world it builds (src/client/worldSetup.ts, newRange), each a **world option** fixed by the testing ground: `opts.size` 80 m, `opts.civilians` 0, `opts.incidents` off, `opts.hostiles` 0, `opts.police` on, `opts.dispatch` off, `opts.rail` on (one raised railway with stations), `opts.mission` off, `opts.lookouts` off, `opts.hideouts` 0, `opts.arrivals` off, `opts.ems` off, `opts.traffic` 0. From the settings it takes only the squad, the mission number (`settings.level`), `settings.autoPickup` and `settings.corrupt`. The seed is the current city's seed when entering.

Entering pauses the game and toasts "Testing ground: pick Gang, Police, Civilians or Car, then tap the map to place them. Set how each side behaves below." (6 s). The panel (top left) can be folded with ▾ / ▸.

Placing. Press a kind to arm it (pressed again, or Esc, disarms); while armed, every left click or tap on the map places instead of selecting or ordering. Toast "Tap the map to place".
- Gang: a gang squad of 4 at the tap, 0.9 m out on the diagonals. Its group number is one more than the highest gang group below 900 (and above the mission group if there is one); if that reaches 900, nothing is placed. Members wait 2 to 12 s before first moving.
- Police: a police squad of 4 at the tap, a new group from 1000 up. It is given a scene there that never expires, so it stays until cleared.
- Police car: a police car starts about 30 m away along the roads (**fixed** `PLACED_CAR_FROM` 30000 mm, themes/starter/content/vehicles.ts) with 4 officers (at most the car's seats), drives to the tap, lets them out; they stay until cleared. Toast "A police car is on its way with four officers; they get out there and stay until cleared" or "No street to drive in on near there".
- Civilians: 5 passers-by scattered up to 3 m round the tap.
- Car: a car driving the nearest open street; toast "Cars go on an open street, away from other cars" when none could be placed.
- Gang or Police tapped onto a train: they board that train and get off at its next stop (police then hold that platform as their scene). Toast "Gang/Police aboard that train: they get off at its next stop".

Nerve ("Nerve of the squads you place next" row: Side's, Cautious, Careful, Steady, Bold, Reckless; the picked one lit; Side's to start, not kept between visits). Gang, Police and Police car placements made while a step is picked give every member of that squad exactly that nerve (0, 25, 50, 75 or 100), with no spread between members, so a test can put a whole squad at one end. With Side's they take their side's nerve from Tuning, each a little either side of it (chapter 3, Nerve). It changes only squads placed afterwards (decisions.md, 2026-12-15 "Charging and per-squad nerve").

Restock grenades (button): every agent goes back to a full set of frags, smoke grenades, flashbangs, sticky bombs and charges (`GRENADE.agent`, `SMOKE.agent`, `FLASH.agent`, `STICKY.agent`, `CHARGE.agent`; chapter 3, Grenades and smoke). A logged sim command (restock), so replays include it. Toast "Every agent has a full set of grenades again".

Every placement, posture change and clear is a logged sim command (place, posture, clear), so replays include them; a placement carries its nerve.

Postures ("Gangs" and "Police" rows; one button per level, the current one lit). Default Normal for both, which is also how cities run.

| Side | Level 0 | Level 1 | Level 2 |
|---|---|---|---|
| Gangs | Hold fire: gangs are not put on alert by anything except being hit or shot at, and do not count agents as targets until alerted. | Normal | Hunt: every second (20 ticks), each gang squad is put on alert at the nearest living agent and knows the agents by sight. |
| Police | Stay out: no reports are acted on (no squads called, none brought over), officers spot and recognise nobody and build no suspicion; they act only when hit. | Normal | Shoot on sight: every agent and every gang member counts as wanted, and every second each police squad is put on alert at the nearest living agent. |

Enemy strength: − and + change the mission number by one (1 to 99), which is the saved setting, so it also applies to the next city; the testing ground is rebuilt with its placements. Toast "Enemies as in mission N: toughness T%, damage D%".

Corrupt cops: flips `settings.corrupt` (also saved for the next city) and rebuilds with the placements. Toast "Corrupt police: cops side with the gangs against your agents" or "Honest police: cops and gangs fight once a gang is shooting".

Clear (each a sim command):
- Gangs: removes every gang member not riding in a car (train riders are removed too).
- Police: removes every officer (riders included), every police car that is not wrecked or burning (parked ones are lifted off the map), pending police calls, and police scenes that have no officers left.
- Civilians: removes every civilian not riding in a car.
- Cars: removes ordinary cars driving the streets with nobody aboard; parked and burnt-out cars stay.
After a clear, anyone whose target or focus was removed forgets it.

Time:
- ❚❚ / ▶: pause or carry on (same as P).
- Step: pauses if running, then advances one tick (1/20 s).
- +½ s: pauses if running, then advances 10 ticks.
  Steps taken this way do not run the on-contact check (7.13).
- Reset: rebuilds the testing ground from the same seed and re-issues every saved placement, posture and clear in order, all at tick 0. Orders given to agents are not kept. Toast "Reset to how you set it up".
- Empty: forgets the saved setup and rebuilds with only the squad. Toast "Empty testing ground".
- Tune: opens the Tuning panel.
- Leave: builds a city from `settings.seed`; toast "City N".

The saved setup is kept for the session (not in the browser), so leaving and re-entering the testing ground brings the same placements back.

A count line, refreshed every 10 ticks, shows living agents, gang members, officers, police cars (not wrecked), civilians and cars in traffic.

Why: "Testing ground (Chris: a small skirmish area to test tactics and balance, control gangs and police, tune their mode and aggressiveness, pause, adjust, reset; the opposite of a headless run) ... Placement, posture and clearing are sim commands (place/posture/clear), so they're logged and replayable; Reset rebuilds the same seed and re-issues them" (decisions, 2026-12-13). "Testing ground has only what's placed (Chris: police cars showed up on their own from the firefight and interfered; 'I want to be able to control exactly what actors are engaged or added') ... WorldOptions.dispatch (default true; the testing ground passes false)" (decisions, 2026-12-13). The railway: "Chris: one elevated rail with 2 platforms with stairs, to test interactions with trains" (decisions, 2026-12-13).

Code: src/client/worldSetup.ts (newRange, rangeDo, syncRange, enterRange, rangeSteps, rangePlace, setupWorldSetup), src/sim/orders.ts (applyPlace, applyClear, posture), src/sim/worldState.ts (POSTURES), src/sim/gangs.ts (huntNearestAgents), src/sim/police.ts (wantedBy, reportTrouble, spotWanted, policeWatch), src/sim/awareness.ts (alertGroup), src/sim/lineOfFire.ts (isEnemy).

### Animation lab (experiment)

The view picker's Animation lab (top bar, 7.15), or opening the page with `#animlab` at the end of its address, shows a separate full-screen scene over the game. It is a spike to see how far simple procedural animation gets; nothing in it is part of the sim. Its figures and saved settings are also used to draw the people in play (Animated figures in play, below). While it is open the game is paused and not drawn, and game keys do nothing; "Back to game", Esc, or picking City or Testing ground in the lab's own copy of the view picker closes it and puts the pause back as it was.

Grey stick figures (about 1.8 m tall) each do one thing, side by side on a floor 56 m by 32 m: the walk, run and stairs loops one beside the other about 1.2 m apart, the ladder and the shooter in a column on one side of them (the shooter set 5 m further back than the ladder's column so its post stands clear of the ladder; its button frames the whole range), the corners, shuttle run and standing figure in a column on the other side, the carved stairs beyond the stairs loop and the fire escapes off past the ladder:
- Walk: a loop of two 4 m straights and 1.6 m half circles at 1.4 m/s.
- Run: a 5 m by 2.4 m loop at 4.2 m/s, feet on the ground 34% of each stride (62% walking).
- Stairs: a loop whose first straight crosses four steps up (0.17 m rise, 0.3 m tread), a landing and four down, and whose way back crosses a tall flight the same shape with steps twice as high (0.34 m rise, a slightly browner grey; **hard-coded** `TALL_RISE`, src/client/animLab/stations.ts), so each lap climbs both. On each flight the figure takes one tread per step, and slows: to half speed on the low flight and, on a taller one, further by the square root of how much taller (0.35 of the set speed on the tall flight; a guess to look at, not a measured figure); both ease in over the metre before the flight and out over the metre after it. The landing between the flights is walked at the normal stride where it is wide enough. Each foot lands in the middle of a tread, never on the tread the other foot stands on. On a flight the hips are carried 0.12 m ahead of the path, over the next step, since the feet land a little ahead on the tread centres, and the torso leans forward from the hips a further 0.12 rad going up and 0.07 rad going down (about 10° and 7° in all at the default Lean; it never leans back). Everywhere (stairs, landing and floor) the hips are carried from the feet: from halfway between the floors the two feet stand on, a swinging foot's floor moving steadily from the one it left to the one it will land on as it swings (never its height in the air). So on a flight they rise and sink a tread a step with the feet, steadily rather than by a whole tread at each footfall, and stay with the feet if the feet drift a tread out of step with the path. (Until 2026-12-15 they rode a straight line through the middle of each tread under the hips' own place; over a few laps the feet drifted up to two treads ahead of it, and going up the hips were carried from the tread behind and squatted up to 0.55 m lower than the feet's floors called for.) The springs' frame still moves along that straight line.
- Carved stairs: zigzag stairs cut into a concrete block 6 m by 4 m and 2.4 m tall. On its front a flight of three treads (0.3 m risers and 0.5 m treads, the half-tread steps the game draws on a public stair) climbs from the street to a landing halfway up, the path turns round on the landing (a half circle of 0.4 m radius) and a second flight in a lane further in climbs back to the top; the back has the same, turned round. The figure walks the loop at the Stairs settings: up the front, across the top, down the back and round on the street to the start (**hard-coded**, src/client/animLab/courses.ts). On each flight it slows and shortens its step to one tread a step, easing in and out over the metre either side, and carries its hips ahead and leans as on the Stairs loop. Why (2026-12-18): Chris, "a set of zigzag stairs carved into like a block would be another good animation lab area".
- Fire escape: a building 7 m wide, two storeys of 3 m, with a fire escape on the front and one on the back laid out as the game lays one out (chapter 1, Walkable roofs, step 8): platforms 1.6 m deep, flights 0.2 m from one end to 1.2 m short of its 4 m width, in a lane 1.2 m out from the wall and then one 0.4 m out, risers of 0.2 m (15 a storey, treads 0.19 m). A flight from the street, where the game has a drop ladder, climbs the outer lane to the first platform; the figure turns round on the platform onto the inner lane, climbs to the roof, crosses it, comes down the back the same way and walks round to the start, at the Stairs settings as on the carved stairs. Why (2026-12-18): Chris, "walking up and down a set of fire escapes. These are important interactions that seem to be doing weird shit."
- Steps: steps 15 cm high of every depth, walked up and back down at the Walk settings: two of 0.3 m, then 0.45, 0.7, 1.0 and 1.4 m and a 2 m top to turn on, 2.4 m wide (**hard-coded** `STEPS`, src/client/animLab/courses.ts). Its floor places no feet, so each footfall is the walker's own (Footing on uneven floor, below), as for the figures in play: a foot in the middle of each short tread, one a step, and on the deep ones a foot wherever the stride falls, kept whole on the step, so some steps come up short. Why (2026-12-18): Chris, "if they're very shallow but deep steps ... the stride length of the character can't just take each step in one shot".
- On both, a foot planned straight ahead along the way the figure faces, which on a tight turn would land off a platform's edge or up on the wall beside it, is drawn back towards the body until the floor there is within 0.55 m of the floor under the body, as the game keeps a figure's feet to tiles its unit can step onto. A station's label reads how high up the figure is.
- Ladder: a 3 m ladder against a wall, rungs every 0.3 m. One hand and the opposite foot move up two rungs together, then the other pair; four moves up, a pause, four down, a pause, again. The lower hand and the lower foot are the ones that move, so each foot passes the other and both legs climb. The hips ride half way between the feet, 0.7 m above them, so they rise as the stepping leg pushes up and neither leg is stretched past its length.
- Shoot and reload: in a fighting stance aiming at a post 10 m off (0.8 m wide, 1.8 m tall; **hard-coded** `POST_DISTANCE`, src/client/animLab/stations.ts; until 2026-12-16 5 m off and 0.4 m wide, when Chris asked to "double the width of the board and move the ... actor to twice the distance") with one of the game's five weapons (the ◀ ▶ picker at the top of the Shoot and reload settings, or G, steps through pistol, SMG, long rifle, shotgun and machine pistol in the game's order; default the long rifle). Each gun is a rough grey stand-in shape of boxes and tubes (src/client/animLab/labWeapons.ts), not the game's look. A burst, then the gun dips, the support hand goes to the magazine well (for the shotgun, a couple of shells at its side), takes the magazine out, goes to a belt pouch, puts a new one in, racks the handle (a pistol's slide) and goes back to its hold. Each burst is the held gun's Burst (pistol, long rifle, shotgun 3; SMG 10; machine pistol 15; at most a magazine) fired at its Rate of fire, shots a minute (pistol 100, long rifle 29, shotgun 67, SMG 850, machine pistol 1200; the game's own rates of fire, which the game fires at Fight length > Fire rate, 80%, of these, see chapter 3, Fire pace), the first at 0.6 s. Each gun has a moving action drawn on it: a slide (pistol, machine pistol) or the bolt's charging handle (SMG) that the shot drives back and forward within the gap to the next shot (back over 35% and forward over the rest of at most 0.1 s and at most 80% of the gap), or a bolt handle (long rifle) or pump (shotgun, carrying the support hand with it) worked by hand between shots: 0.3 s after the shot, back over 0.2 s, held 0.08 s, forward over 0.2 s, all squeezed to fit 90% of the gap when that is shorter. A bolt or pump is also worked after the last shot, before the reload. Each shot throws out a spent case (brass; a red shell for the shotgun) from the ejection port as the action reaches full travel: to the right at about 2.2 m/s, up 1.4 and back 0.4 (each ±20%), spinning, falling under gravity, bouncing on the ground and lying there for 4 s, gone by 5 s (at most 48 at once). The reload starts 0.3 s after the last shot (after the bolt or pump is worked) and takes the same 4.4 s to the next cycle for every gun. Changing Rate or Burst takes effect on the next shot. Changing gun starts its cycle afresh and clears the holes. Long guns (SMG, long rifle, shotgun): the body turned 30° right of the target (left shoulder forward, so the left hand reaches the foregrip), the butt of the stock against the front of the right shoulder (4 cm ahead of the joint, 3 cm in toward the chest, 2 cm down) and the right hand wherever that puts the pistol grip, the left on the foregrip (SMG 15 cm ahead of the grip, long rifle 20 cm, shotgun 22 cm). Pistols (pistol, machine pistol): no stock; the body turned 15° right, the gun held out 46 cm ahead of the chest and 10 cm up, sighted from there, the left hand wrapped under and beside the right. Each shot pushes straight back along the barrel (Push back, the speed given to a spring: the chest's, and with it the shoulder and stock, for a long gun; the hands', plus 15% of it to the chest, for a pistol) and, separately, tips the muzzle up (Muzzle rise, the peak angle, reached 60 ms after the shot and settling back). Only the latest shot's rise counts, so at a fast rate the muzzle has not come back down before the next shot. Through a burst each shot after the first also adds Climb degrees (eased in over 60 ms), which settles back after the last shot (falling to 37% every 0.3 s): SMG 0.3°, machine pistol 0.8°, the others 0. In the game the same two guns lose 1 and 2 points of hit chance a shot instead (chapter 3, Muzzle climb). The two are separate settings because a long, heavy gun rises less than a pistol for the same push; each gun has its own pair (and its own Spread), set by hand rather than worked out from its length and mass. The defaults are Chris's tuning of 2026-12-15: pistol 2.15 m/s and 21.5°, SMG 1.6 and 4°, long rifle 5.2 and 3.5°, shotgun 6.75 and 22.5°, machine pistol 2 and 18.5°. Push back, Muzzle rise, Climb and Spread are the lab's looks, not game values; the people in play use the same Push back and Muzzle rise and fire at the game's rate. While aiming the figure places the hands from the shoulder as it is that frame (sprung), not from their own springs, so the stock stays against the shoulder and moves with it; lowering the gun for the reload eases the hands back to their own targets. The barrel points from the right shoulder (a pistol, from where it is held out) at a point on the post's middle at chest height (1.3 m), not straight ahead, since the gun sits right of the body's centre. Each shot is drawn as in the game: a muzzle flash (a flickering glow sized as the game sizes it, 0.35 m plus damage ÷ 90 up to 0.45 m more: pistol 0.55 m, SMG 0.39, long rifle 0.8, shotgun 0.79, machine pistol 0.38; and a short flare along the barrel, 0.07 s, with a warm light dying over 0.11 s), a faint line from the muzzle to where the shot lands (as the game's, at the Tracers Shot line brightness, for 0.15 s), a tracer down it exactly as the game draws one (7.5, Tracers; every shot here is a tracer, flying at the held gun's Bullet speed times the Tracers Speed share), and a mark where it lands. The shotgun fires 8 pellets a shot, each with its own line, stray and hole, and a tracer down the first. Why (2026-12-16): Chris, "One thing missing from the animation lab is tracers for the shooting stage." A shot leaves the barrel as drawn that frame, before its own muzzle rise starts, turned at random up to Spread (degrees, evenly over that cone) from where the barrel points; so a group of holes shows the spread plus whatever the last shot's rise and the push back left in the aim. A shot that hits the post's face leaves a dark hole 3 cm across that stays for 7 s, then fades out and is gone 10 s after the shot (so the last cycle or two's holes show at once; at most 64 holes, the oldest going first); a shot that misses lands on the ground with a brief spark, or flies on 30 m.

- Corners: a runner goes round a triangle at the Run settings, with inside angles of 30°, 50° and 100° (turns of 150°, 130° and 80°) and its longest side 8 m (**hard-coded** `CORNER_ANGLES`, `LONGEST_SIDE`, src/client/animLab/turns.ts). Each corner is rounded by the game's own rule and values (chapter 2, Walking: "Corners are rounded"): the lab's Turn starts, Most reach, Tight-turn shrink and Pivot corners over sliders are the game's `TURNS.lookAhead`, `TURNS.max`, `TURNS.shrink` and `TURNS.pivotOver`, so moving one changes units in play too (and Tuning > Everyone > Movement shows the same values). The turn starts Turn starts × Run speed before the corner, at most Most reach, for a turn past a right angle shrunk by (1 + Tight-turn shrink × cos turn), and never more than half of either side; the arc is the circle that touches both sides at that distance (radius = reach ÷ tan(half the turn)). At the defaults (Chris's tuning of 2026-12-15, the game's since 2026-12-16: 0.6 s, 1.95 m, 70%) the 80° corner starts 1.95 m before it (radius 2.3 m), the 130° 1.07 m (0.5 m). Corners that turn further than Pivot corners over (140°, so the 150° corner only) are not rounded, in play as here; in the lab, when Run's speed is over the shuttle's Pivot above (2.5 m/s): the runner brakes into the sharp corner and pivots there exactly as at the shuttle's ends (below, with the Shuttle run's Catch from, Pivot time, Step out, Squat and Lean, and its braking and speed-up distances), the foot on the inside of the turn catching, and launches along the next side, the body easing back onto the line as on the shuttle and the launch lean easing off (mostly within 0.35 s, `LAUNCH_LEAN_EASE`). Elsewhere the runner keeps its full speed, as a unit in the game does, so the rounded corners are taken at speed. On a bend the foot on the outside of the turn is set down further out (Outside foot out, 19 cm at full; full at half a g sideways, speed² ÷ radius = 4.9 m/s², less on gentler bends), as a runner plants the outside foot to push off into a turn. The body tips into each bend as on the Run loop.
- Shuttle run: a figure goes back and forth along a 7 m line at Top speed (4.2 m/s, Run's speed), its gait blended from the Walk settings at Walk's speed to the Run settings at Run's (`gaitAt`, src/client/animLab/turns.ts), its stride shortening with speed (to 30% at most) so it does not hop along when nearly stopped. It speeds up and brakes evenly at the rates that take it from a stand to Run's speed over Speed-up distance (3 m) and back to a stand over Braking distance (2.7 m), so a lower top speed is reached and lost sooner. Braking, the hips sink by up to Squat (0.09 m, on top of the knee bend) and the torso leans back only slightly (0.1 rad × Lean at the hardest, `BRAKE_LEAN`, Lean 2 by default, easing over about 0.1 s); pushing off it leans forward up to 0.3 rad × Lean (`PUSH_LEAN`). At each end it turns round one of two ways (src/client/animLab/pivot.ts):
  - Faster than Pivot above (2.5 m/s), a pivot turn, which starts as the runner decides to stop: braking brings it down to Catch from (3.5 m/s; or it starts at its own speed if slower) at the point where the catch, slowing evenly from there to a stop, ends at the end of the line. The catch takes 45% of Pivot time (0.75 s; `CATCH_SHARE`), or longer from a speed that would otherwise brake harder than 8 m/s² (`CATCH_DECEL`): from 3.5 m/s it takes 0.44 s over 0.77 m. In the catch the foot coming down (or, both down, the one in front) lands 85% of the catch's run ahead of the hips (`PLANT_AHEAD`), on its own side, settling flat over the first quarter of the catch, and holds: the body carries on over it to a stop, dropping to the squat, and turns toward that foot's side, quickly at first and half way round (side-on to the line) by the end of the catch. The other foot comes up (to 14 cm, `STEP_LIFT`) and through on its own side, then across, landing Step out (0.8 m) beyond the catching foot along the line and a hip's width across on the far side, so after the turn each foot is on its own side. The lean toward the way back grows as the body turns, so side-on it leans to its side (at the catch's end, about 35° at the default Lean), not back; braking's slight lean back eases out over the catch. Then both feet stay down, the heels rise (up to 0.35 rad, `BALL_PITCH`) and the body and feet turn the second half without a pause, easing to face back the way it came, the hips moving to 30% of the way from the front foot to the back one (`SET_OVER`) and back up by the squat, leaning forward into the way back up to 0.45 rad × Lean (`SET_LEAN`): set to go, like a sprinter. The hands come up in front. It launches from 0.4 m/s (`PUSH_SPEED`) with the back foot stepping first, the launch lean easing into the push-off lean.
  - At Pivot above or slower (walking), a stop turn: it brakes to a stop at the end of the line, then steps round on the spot in three steps of 0.3 s (`STOP_STEP`), each foot swinging round the point between the feet, lifted 7 cm: the foot on the side it turns to a quarter round behind, the other half round in front, then the first the last quarter. It turns left; the feet never land on each other. Then it walks off from a stand.
  - Either turn leaves the body a little to one side of the line; it drifts back onto it as it goes (mostly within 0.6 s, `BACK_ON_LINE`).
- Body shape: a figure standing at ease, breathing (the chest rising 6 mm every 4 s), built from the Body shape settings: each section's length and its diameter where it starts and where it ends (the torso from the pelvis to the neck, the neck from the shoulders to the head, each limb from the body end out), the widths and thicknesses of the bars across the shoulders and the hips, and the head's size. Beside it stands a 2 m ruler marked every 10 cm. Only this figure takes the lengths: every other figure keeps the lengths it is posed with (`BODY` in src/client/animLab/figure.ts), so changing a length here changes nothing else. Every figure in the lab, and every agent, gang member and police officer drawn as a figure in play, takes the shape's thicknesses (each section's diameter at each end, the shoulder and hip bars) and its head, rebuilt as soon as a setting changes (in play, when the lab closes). The crowd in play keeps the plain, even thicknesses (`SHAPE_DEFAULTS`). Why: Chris, 2026-12-15, "the body parameters that I passed before. They don't seem to be actually applied to anybody ... For right now, I'd like it to only be applied to combatants, so agents, gangs, police ... general crowds or crowd population. Let's just leave them the way they are right now", and "all the other actors in the animation lab all have the original skinny body shape. They should all take on the body shape settings".
- Grenade: a figure throws a grenade along a line marked every metre (longer marks every 5 m), over and over, overhand and underhand by turns: wind up (0.75 s), let go at 0.95 s, follow through, then stand. Overhand, it leaves the hand at Throw speed (10 m/s) and Throw angle (30° above level); underhand, the hand swings back low past the hip as the hips sink 10 cm and the body bends forward, lets go about waist high at no more than 6 m/s at 25° (**fixed** `UNDERHAND.speed`, `UNDERHAND.angle`, themes/starter/animation/throw.ts), as the game tosses short throws (chapter 3) and flies under gravity (9.8 m/s²). Each time it comes down it bounces: it rises again with Bounce energy kept (10%) of its up-and-down energy, so to that share of the height it fell from, and keeps Speed kept per bounce (50%) of its speed along the ground. Once a bounce would be slower than 0.6 m/s upward (about 2 cm high), or after 12, it rolls, slowing by Rolling slow-down (4 m/s²) until it stops (src/client/animLab/grenadeBounce.ts, afterTouch). A trail shows its path, a gold ring where it first came down and a red one where it stopped; it lies there 1.2 s, flashes, and the next throw starts. The station's label reads which throw it was, how far it flew, how many times it bounced and how far it went on after first coming down, with that as a percent of the throw: compare it with the game's "Rolls on up to" (`GRENADE.roll`, chapter 3), which is the most a game grenade goes on (on average two thirds of it).
How a figure is posed each frame: the station says where the pelvis, chest, head, hands and feet should be; springs make the body and hands follow those points instead of jumping to them; two-bone IK places the knees and elbows (a knee bends as a hinge across the body: in the plane of the leg square to the hips' side-to-side axis, forward of the leg's line, so ahead with the leg hanging, up with the foot raised in front and down with the heel kicked up behind; until 2026-12-19 it was steered toward a point ahead of and below the hip, and flipped across in a frame when the ankle came onto the line to that point; elbows bend toward a pole point, never folding past the bend limit, stopping short when a target is out of reach). The springs act on each part's place relative to the point the figure is at on its path (sideways, and up or down only along the stairs' smooth line through the tread centres: the floor's own height steps at each stair edge and would make the body jump with it, and with no height at all the hips lagged several centimetres behind a climb or descent), so a figure moving at a steady speed doesn't trail behind its feet; they smooth the bob, sway, lean, kicks and stair climbs.

The gait decides when each foot lifts (a foot swings while its share of the stride is not on the ground) and where it lands (ahead of where the body will be when it comes down by half the ground the body covers while that foot is planted, time on the ground × stride, less Hips forward, so the foot passes under or a little behind the hips mid-stance; on the ground's height). The torso leans forward with speed, 0.04 + 0.035 × speed radians times the Lean setting (about 15° running at its Lean of 1.4, 5° walking).

A swinging foot follows a loop drawn relative to the hips, not to the ground, so it moves with the body the way a runner's foot does seen from the side. From where it left the ground behind the body it eases forward; early on it hangs back while it rises (Foot loop: 0.05 × stride × Heel kick further back at the designed amount, the heel coming up behind), the height rising and falling as one arch, lift × (1 + 2 × Heel kick) at its top (0.42 m running, 0.12 m walking), the top coming about a third of the way through when the kick is hard and half way when there is none; late on it goes out past the landing spot (Foot reach × stride) and comes back onto it, so it lands moving back under the body. Drawn against the ground, as before, the foot stayed near where it left while the body ran on, so it trailed out of the leg's reach behind and was then thrown out of reach ahead: the legs locked straight. Onto or off a step the arch is replaced. Stepping up, the foot rises early (fast at first, then slowing) to Foot lift above the new tread, so the toe clears its edge, carries over at that height and sets down onto it. Stepping down, it only has to clear the tread the other foot stands on, which is lower than where it left, so it rises just half Foot lift, goes forward and drops late, once past that tread's edge, and lands flat instead of heel first. (With the flat-ground arch on top of the step, the knee came up as high as a climb's while going down.)

The foot is drawn from the ankle with a heel 5 cm behind, the toes 16 cm ahead and the sole 8 cm below. It tips: through the last 35% of its time on the ground the heel peels up over the toes (to 0.5 rad, about 29°, as it leaves), the toes staying where they were, so the ankle rises and comes forward; in the swing it eases from that to the landing angle, toes a little up (0.25 rad walking, a heel strike; 0.05 rad running, nearly flat), and rolls flat over the first 15% of the stance.

The landing is chosen when the foot lifts off; after that it only follows the body sideways round a bend at the same floor height, never jumping to another tread mid-swing. On a flight of stairs a foot never lands on the tread the other foot stands on: it goes on to the next one (only on the treads; on the landing and the floor the feet step freely).

Footing on uneven floor (src/client/animLab/footing.ts), for every floor that doesn't place the feet itself: the game's figures and the lab's Steps course (the lab's Stairs, Carved stairs and Fire escape place their own, as above). Looking along the way the body goes, the floor is cut into level patches at every edge: a change in height of 3 cm or more within 2 cm (`EDGE`, `SAMPLE`); anything gentler, a ramp, stays one patch. When a foot lifts off, its landing is moved along the way it goes (not sideways) by these rules, in order:
- A patch 0.75 m deep or less between two edges (a tread, a step; **hard-coded** `CENTRE_UP_TO`) takes the foot in its middle, the middle of the sole (ankle 5.5 cm behind it) over the middle of the patch. A deeper patch is walked on like level ground: the foot lands where the stride puts it, only kept whole on the patch, heel and toe 3 cm off its edges (`EDGE_ROOM`), and never less than 10 cm past the other foot (`AHEAD`). So shallow steps too deep to take one to a stride get an extra, shorter step on some, as people's do.
- Never on the tread the other foot stands on, nor behind that foot (where the other foot is in the air, where it is coming down).
- No more treads passed over than the stride takes (below), and no climb or drop of more than 0.5 m from the other foot's floor (`MOST_RISE`).
- Of what is left, the spot nearest where the stride put it, moved at most 0.45 m on or 0.95 m back (`MOST_ON`, `MOST_BACK`); if nothing is, the nearest anywhere within 1.25 m, a climb over 0.5 m and a tread passed over then only weighed against the distance.
On a flight of treads (short patches within 1.6 m ahead, **hard-coded** `FLIGHT_LOOK`) the steps keep time with the treads: the stride becomes a whole number of treads, one a step unless the stride is 2.5 treads or more (a run up ordinary 28 cm stairs takes them two at a time, a walk one), and never more than 0.5 m of climb in a step; but where that would mean more than 5 steps a second (`MOST_CADENCE`), as many treads a step as keep it under that, up to 0.65 m of climb (`MOST_BOUND`); it eases in from the gait's own stride over the last stride before the first tread. People take stairs at the speed their move is set to, walking or running, as on level ground (no stair speed; chapter 2); so on the game's public stairs (0.5 m half treads, 0.3 m high) a walk (1.4 m/s) takes a half tread a step and a run (4.4 m/s) two, 0.6 m up, about 4.4 steps a second. Why (2026-12-18): a half tread a step at a run was 8.6 steps a second; asked whether to slow people on stairs, Chris: "Stairs should be traveled at whatever the setting is, or for moving, walking or running. There shouldn't just be one speed." After lift-off a foot so placed may only follow the body sideways, staying as far along as it was put. Why (2026-12-18): Chris, "Is foot placement just done using normal stride length when it comes to stairs? ... when the next surface to step on is higher or lower, it should check whether the front and back edge or end of that surface is within a small enough distance that it should try to center the foot on it. And obviously if they're very shallow but deep steps ... the stride length of the character can't just take each step in one shot. And it will lead for a more awkward walking or movement, but that's true for humans too ... it's leading to like odd hip placement, feet shooting up above their head and then back down". In play there was no tread rule at all, and a foot planned more than one tile away took the height of the tile the figure stood on, so feet planned up a flight came down a metre above or below the tread, the hips dropping to 0.1 m to reach them; on the game's stair a running figure took two half treads (0.6 m up) a step. Going up the stair the worst leg miss went from 0.63 m to 0.13 m. Feet set onto the flight while coming round onto it at an angle are still placed along the way the body goes, not along the flight, so the first one or two can sit up to 17 cm off a half tread's middle. The pelvis sits a little below standing height (bent knees, more when running) over a floor line taken from the feet, and rises and falls each step: walking, it is highest with the planted foot under it; running, it is lowest then and highest while both feet are off the ground. The floor line runs straight from the floor under one foot, as that foot passes mid-stance, to the floor the other foot stands on or will come down on at its own mid-stance half a cycle later, and so on, so the hips rise or sink with the floors at an even pace through every step, walking or running (a run's flight included), never at once at a footfall or a lift-off. It is never higher than lets each leg reach its foot (97% of the leg's length from hip to ankle): a foot on the ground fully, from where it is; a swinging foot from where it is, letting go over the first 40% of its swing, and from where it will come down and where the hips will be then, counting for its share of the swing done, so the hips go down a step at an even pace and come down ahead of a long or lower step, and dip while both feet are down far apart instead of a leg being stretched past its length. The hips never rise faster than 1.2 m/s, or twice as fast as the floor line climbs (a run up a flight), so a leg letting go of a lower foot behind never throws them up (they may come down as fast as a leg needs; a jump of over half a metre, a body put elsewhere, is taken at once). A swinging ankle never comes closer to its hip than 0.36 m (**hard-coded** `FOLD`, src/client/animLab/gait.ts): it is held down under the hip, where the knee would have nowhere to go, but never into the floor under it. The hips never sink more than 0.45 m under where the floor line puts them to let a leg reach (`DROP_MOST`): a foot further off than that is left out of reach, the leg stopping short. In play the feet plan along the way the sim will take the unit next (`routeAhead`, src/sim/movement.ts: its route's points, each corner it will round drawn as its curve, about 6 m of it, `ROUTE_AHEAD` in src/client/view/liveFigures.ts), from where the figure is drawn: a swinging foot comes down where the body will be then, beside the way it will be going, and the hips' reach is judged from there too; in the lab, and with no route, straight on along the heading. No foot is set down on floor more than 1 m above or below the floor under the body (`STEP_MOST`): such a landing comes back toward the body until it is floor it could step onto. A unit up on a roof, a walkway or a building's stair whose foot reaches a tile not on that layer (the street beside a flight's foot) stands it on that tile's own ground (footY, src/client/height.ts). Why (2026-12-19): Chris's recording of a runner coming down a wall stair: each landing was planned straight on along the heading, so where the flight turned a corner round its building a foot was sent onto the roof 3 m up, and where the route turned off the foot of the flight feet were sent to the roof's height over the street (8.8 m up) and 2 m off to one side, and the hips sat down to 0.3 m to reach them; the motion test's turn off a wall stair went from 17.8 s of faults to 6.3, its worst leg miss from 8 m to 0.4 m. Why (2026-12-19): Chris, "I want solid approaches and generalized approaches to all these things, not one-off little fixes ... It's having a very sound and solid approach that works for 99.9% of the cases"; the floor line was halfway between the floors under the two feet (a swinging foot's moving from the floor it left to the one it lands on), and the reach limit had three special cases (stepping down from 35% to 85% of the swing, coming down on the level from 40% to 90%, a trailing foot climbing), each switched on at its own moment, so walking up the game's stairs the hips jumped 0.3 m in a tenth of a second at each step (1.8 s of the climb, against 0.07 s now), and running up, a foot was carried up past the hip and the knee swung over the top. Before that (2026-12-16): with the run's shallower knee bend the hips rode high, and capped only from the foot's place each moment the springs brought them down too late, leaving the landing foot a few cm short of the ground.

The hands swing opposite the legs (a hand is furthest back as the foot on its side lands) and go round a loop rather than straight forward and back: forward on a higher path, back on a lower one, crossing a little toward the middle as they come forward. Running hands are near the waist with the elbows bent and the loop larger.

On a bend the whole body tips toward the bend's centre from the feet up (the tip kept as one amount, positive to the left, so a bend one way that runs into one the other way passes upright between them; kept as a size and a side until 2026-12-19, the side flipped at once and the hips and chest jumped half a metre sideways in a frame, in play and on the Carved stairs), by 35% of the angle that balances the turn (tan = speed² / (9.8 × radius)): the pelvis moves inward and the torso keeps the same line. About 18° on the run's bend (at its Lean of 1.4). Only a figure moving fast tips: below Lean from (2.2 m/s) not at all, so a walk (1.4 m/s) round a corner stays upright; from Full lean at (3.6 m/s) by the whole amount; between the two by a share that blends in smoothly (smoothstep of where the speed falls between them: half way, half the tilt) (`bankShare`, src/client/animLab/stations.ts). The same in play. The tilt eases in and out over about 0.3 s (an exponential ease), so the figure leans into a bend and straightens after it gradually instead of snapping. Why (2026-12-18): Chris, "an agent casually walking in a turn leans over in a very bizarre way ... Below a certain speed threshold, there's no need to do any kind of leaning while walking in any kind of a turn or arc", asking for "both a speed threshold and then a blend to the lean". The outside foot's plant is unchanged.

Panel settings, in folding groups, one per animation (defaults in brackets; kept in the browser between visits, not part of Tuning or the replay). Each group has its own reset. Pressing a station's button to centre the camera there also opens its group.
- All figures: Body speed (3 Hz), damping (0.7), anticipation (1.5): the spring on the pelvis, chest and head. Damping below 1 overshoots and wobbles, 1 settles without overshoot, above 1 is slow. Anticipation above 1 leads the motion, below 0 winds up the other way first. Hands speed (8.5 Hz), damping (0.7), anticipation (1). Knee bend limit (154°), Elbow bend limit (155°): the furthest each joint may fold. Time scale (1): slow motion below 1.
- Walk, Run and Stairs, each its own: Speed, Stride, Time on the ground (share of each stride a foot is planted: above 0.5 walks, below runs), Foot lift, Heel kick, Foot loop (multiplier, 1), Hips forward (m), Foot reach (share of a step), Knee bend (how far the hips sit below standing), Hip bob, and Lean, Arm swing and Arm loop as multipliers (1, except as in the table).

| Setting | Walk | Run | Stairs |
|---|---|---|---|
| Speed | 1.4 m/s | 4.2 m/s | 1.3 m/s (half on the stairs) |
| Stride | 0.7 m | 1.4 m | 0.7 m (one tread on the stairs) |
| Time on the ground | 0.62 | 0.34 | 0.62 |
| Foot lift | 0.06 m | 0.11 m | 0.14 m |
| Heel kick | 0.5 | 1.4 | 0.4 |
| Foot loop | 1 | 1.9 | 1 |
| Hips forward | 0.05 m | 0.12 m | 0.05 m |
| Foot reach | 0.12 | 0.13 | 0.1 |
| Knee bend | 0.02 m | 0.07 m | 0.03 m |
| Hip bob | 0.025 m | 0.055 m | 0.055 m |
| Lean | 1 | 1.4 | 1.25 |
| Arm loop | 1 | 0.7 | 1 |

- Run Stride and Knee bend were 1.15 m and 0.15 m until 2026-12-16. Why: Chris found the running figures "short stepping ... very tight or constrained"; at 4.2 m/s that was about 3.7 steps a second with the hips low, where runners at that pace take about 1.4 m steps with the hips 5 to 8 cm down. A lab setting saved in the browser that still holds the old default takes the new one; one set by hand to anything else stays.
- Ladder: Climb speed (1.1 moves a second), Lean (1).
- Corners: Turn starts (0.6 s ahead), Most reach (1.95 m), Tight-turn shrink (70%), Outside foot out (0.19 m), Lean from (2.2 m/s), Full lean at (3.6 m/s), Pivot corners over (140°). All but Outside foot out, Lean from and Full lean at are the game's own tunables (above); Reset puts them back to the game's defaults and saves them with the game's tuning, and Copy settings leaves them out. Speed, stride and the rest come from Run; the pivot's settings from the Shuttle run.
- Shuttle run: Line length (7 m), Top speed (4.2 m/s), Pivot above (2.5 m/s), Catch from (3.5 m/s), Speed-up distance (3 m), Braking distance (2.7 m), Pivot time (0.75 s), Step out (0.8 m), Squat (0.09 m), Lean (2). The gait comes from Walk and Run.
- Body shape: for the torso, neck, upper arm, forearm, thigh, shin and foot, a length (m) and a diameter at each end (cm); shoulder width (between the joints) and bar thickness; hip width and bar thickness; head width and height. Defaults are Chris's tuning (2026-12-15, torso narrowed the same day; given as length; diameter at the body end to the far end): torso 0.52 m, 19 to 33 cm; neck 0.2 m, 11 to 7 cm; upper arm 0.32 m, 12 to 9.5 cm; forearm 0.28 m, 9.5 to 6.5 cm; thigh 0.45 m, 17 to 13 cm; shin 0.45 m, 13 to 7.5 cm; foot 0.16 m, 8.5 cm; shoulders 0.43 m and 14 cm; hips 0.22 m and 14.5 cm; head 19 by 26 cm.
- Grenade: Throw speed (10 m/s), Throw angle (30°), Bounce energy kept (10%), Speed kept per bounce (50%), Rolling slow-down (4 m/s²). The throw's speed and angle are the lab's only; the three bounce settings also shape grenades in play (chapter 3, Grenades and smoke, Drawing).
- Shoot and reload: the weapon picker (its tooltip gives the game's own shot gap and magazine), then the held gun's own Rate of fire (shots a minute, 10 to 1500), Burst (1 to 30, held to a magazine), Push back (long rifle 5.2 m/s, up to 8), Muzzle rise (long rifle 3.5°, up to 30), Climb (0 to 3°) and Spread (up to 10°), and Lean (3, up to 5, the same for every gun). Spread: pistol 2.5°, SMG 3.1°, long rifle 0.5°, shotgun 2° a pellet, machine pistol 2.9° (Chris's tuning; the pistol and SMG are (100 − the game's accuracy) ÷ 8); it is a lab value, not the game's hit chance. Resetting the group resets only the held gun's values and Lean. Settings saved before guns could be changed keep their other values but start every gun at its defaults.
- Tracers (every gun, lab and game; no station of its own): Speed (25% of each gun's Bullet speed, 1 to 100), Tail length (4 m, up to 20), Afterglow (0.12 s, up to 1: how long the tail takes to fade once the round lands), Tail drop-off (2: 1 dims evenly along the tail, higher keeps only the part near the round bright), Brightness (1, of the round and tail), Round size (0.18 m across), Light (6, 0 for none), Light reach (4 m), Shot line (8% of full, the faint line every shot draws, tracer or not). These set how the shooter's tracers and the game's tracers and shot lines look (7.5, Tracers); in play they are read when the lab closes. Why (2026-12-16): Chris, "those would be handy to have as additional parameters to tweak, and would be applicable to all guns, such as tracer tail, length, and intensity drop-off." Code: src/client/view/tracerFx.ts (TracerTune, TRACER_DEFAULTS from the theme's `TRACERS` and `TRACER_COLOURS`, themes/starter/look/effects.ts, tracerSpan, tailBrightness, TracerFx), used by src/client/view/shots.ts (Gunfire) and src/client/animLab/shotFx.ts.

The camera is the game's camera rig with the game's controls (7.11): the wheel and trackpad do the same as in the game and follow the same Settings (scroll tilts or zooms, sideways scroll and Shift+scroll rotate, Ctrl or Cmd+scroll zooms, Alt+scroll the other of tilt and zoom); W A S D or the arrows pan, Q and E rotate, R and F tilt; two fingers pan, pinch and twist. Dragging with any mouse button or one finger pans; Shift+drag or Alt+drag orbits (rotate and tilt). Unlike the game it comes as close as 1.5 m (the game: 6 m) and tilts down to 3° (the game: 12°) to watch the legs from the side, and stays within the stations' area.

Buttons: Back to game; the view picker; ⏺ Rec (the last 10 seconds of every station's figure to a file, as the game's top bar has; 7.15); pause or play (P or Space; G steps to the next weapon), speed ⅒×, ¼×, ½×, 1×, 2× (the same as the Time scale setting) and Step (pause and move on one 60th of a second); All and one per station to centre the camera there (and open that station's settings); Show or hide workings (below); Settings to show or hide the panel; Show or hide joint markers; Reset all; Copy settings (the values as text, to paste into a message).

Show workings (on by default since Chris's settings of 2026-12-15; kept with the settings, and also switched from the game's Settings) draws over every figure how its pose is worked out, with a key in the lower left: each foot's and hand's path over the last 1.5 s of animation (sampled 60 times a second of animation, so slow motion draws the same shape; started afresh each time it is turned on); a ring where each swinging foot will land; for the pelvis, chest, head and hands a line from where the station aims the part to where its spring has it, green when slack to red at 15 cm or more of stretch (the chest and head are aimed from the sprung part below them, as their springs work); a short blue line from each knee and elbow toward the point it is steered to bend toward; a red dot on a knee or elbow folded to its bend limit (within 1°) and a yellow one when it is straight (over 177°); a red line from a foot or hand to its target when the target is out of reach (over 1 cm short); an orange arrow for each shot's push, fading over 0.4 s; and a plumb line from the hips straight down to the floor the hips are carried from (on stairs, between the floors the feet stand on; see Stairs above).

Tall flight: Chris, 2026-12-15: "another set of stairs of differing height ... the steps going up should be like maybe twice as tall, and going back down as well. So I can see how much we benefit from the inverse kinematics when solving for a variable step height." On first try the trailing foot hung up to 16 cm short of where it was sent for a few frames as it left each tall tread: the hips were already well up the flight and its rise eased in. A foot stepping up now rises at once (fast, then slowing) and counts toward the hips' reach for its whole swing; what is left is up to 2 cm short for a few frames just after each landing, from the hips' spring carrying them a little past the leg's reach (1 cm on the low flight).

Why: Chris, 2026-12-14: "a couple different stations on the test platform or test area, each one doing a type of engagement with the environment, walking, climbing up steps, climbing up a ladder, running, reloading. And if there's a dialogue or a way to then mess with the parameters, such as the the dampening of joints and the weights or the springs on them ... Think of it as a spike or proof of concept." The springs are the second-order system (speed, damping, anticipation) common in procedural animation, so each slider has one plain meaning. Swing curve, arm loop and banking, Chris after the first look: walking "looks really stiff-legged and stilted"; a foot should go "from the rear to the front position, and not just be a direct line, because it's more like shuffling, but instead be given a direction or an arc"; running arms looked "like a choo-choo train ... the hand movement needs to be more of a circular, not just forward, back"; on corners "the whole body should lean in to counteract the centripetal forces." Layout and rifle: "instead of lining all these different actions end to end, if they were done side by side, they could be a lot closer together"; the rifle "remains sideways ... It's not holding the stock because it's still pointing through the forearm" (it was turned toward the scene's centre: a placement bug). Second look: "there shouldn't be so much lean into the turns ... There's also no transition between leaning and standing upright"; on the stairs "the foot kind of pushes through the floor of each step and all of a sudden pops up into place" (the landing was re-picked every frame and could jump a tread mid-swing); on the ladder "all the climbing is being done with the left leg, and the right one just kind of like drags" (the right foot started two rungs below the left and was left beyond reach). Third look: "Running is still stiff-legging. The foot is not really lifting high, moving forward, and the planting on the ground again" (a single cubic curve stayed well below its control points, and a foot carried high lifted the hips with it, straightening the legs); "The gun stock should also meet the front of the shoulder"; on the stairs "this weird skip" (the whole body followed the floor height as it stepped at each stair edge) and at the top "the hips are way behind the feet" (feet were pushed on a tread at a time on the landing too and ran ahead), and "It'd be good if we could have the same speed controls as the other views, so that I can slow things down"; "Are there params for controlling foot lift height, etc? Would also like the animation params to be grouped by animation type." "When running, the hips should be positioned more forward and the torso leaning slightly forward as well; Right now the hips are in line with the back foot" (feet landed half a stride ahead, far in front of the hips when running). Recoil: "The Weapon recoil just pushes through the shoulder instead of making it also pull back" (the hands were kicked up and back faster than the chest, so the stock drove into the body), and "Recoil appears to be slightly diagonal to the barrel axis; it should be mostly inline with the barrel axis with an additional upward/perpendicular force on the end of the barrel." Two recoil settings: "the backward recoil and the upward recoil forces should be independent parameters ... One could argue that the length and shape of the gun, everything, it could be derived from that, but that there's too much physics and calculation involved when it can just be tuned and associated with each gun." Fourth look: running "looks like the person's doing like straight leg tiptoe kicks", with a request for a hips setting and a foot loop "for the feet too ... for the movement from rear step to forward replacing step on the ground"; walking had "this snapping of the lower part of the leg, and it's this weird like dancing tiptoe" (the foot path was drawn against the ground, so it left the leg's reach behind and ahead; the foot was drawn as one line down from the ankle with no heel). Stairs posture: "walking downstairs still causes legs to kind of be pushed out in front and the person's hip and torso be leaning back. It seems to occur on the stairs up too. It almost looks like they're trying to squat ... when someone is walking up and down stairs, there's a slight lean forward, similar to walking. The hips come forward to bring the person over the next step, and there's a little bit of a lean forward or a bend at the hips" (going down the hips were held over the higher tread and dropped a whole tread late at each footfall, the front leg reaching down straight and hanging short of the tread, the trailing knee lifted as if climbing, and the torso barely leaned). Weapon choice: "Next, I'd also like to be able to cycle through the different guns or weapons available." Rate of fire (2026-12-15): "the machine pistol fires way too slow ... there's no cycle rate for automatic rifle, and there's no cycle rate for even semi-automatic. Different weapons have a different fire and eject and charge cycle. But the the SMG makes sense, maybe a little bit faster, but the machine pistol should be very rapid fire. But I can tune that, and then we can get the parameters exported and set as default again." Corners, shuttle run and body shape (2026-12-15): "I'd like to capture, represent the rounding of the turn when someone's changing directions that we did already. Maybe have them run along a triangle with 3 different angles, and then we can have parameters for tuning how that rounding's done, and that can be observed. And then having another one where the person is just running and then stop back and then changing direction back, running back the other way, just running back and forth, back and forth"; and "a body standing with parameters for tuning their ... morphology ... tweak limb lengths as well as the start and end diameter of each section, including like the torso ... I just for now want to play with it". Shuttle turn (2026-12-15, second look): "the pivots are weird. It's kind of just squatting down and twisting the whole body around ... the foot is just leaving the ground would be the one that would catch the body and turn. And what would be happening is the pivot on the foot on the ground and the whole body should be starting to pivot on that foot as the other foot is coming up and is going further out to land sideways, with the body leaning ... in the direction that the body's going to be going. And then once that outer foot lands, the body and the feet would continue to pivot so that it's facing the other direction, and almost like a runner starting a run, kind of launching again in the other direction." Chris's tuning of corners, shuttle and body shape the same day became the defaults. Third look: "the pivot and the foot out happens way too late. The person's already leaning back and they almost look like they're doing the limbo. The pivot should be happening at the point that the person is deciding it wants to stop and turn. So the lean should happen, but lean should be to the side, since they've already pivoted halfway and their leg is out to catch them"; and "the shuttle run should apply for turns above a certain speed, like running, sprinting speed. At like a slow walking speed, that's not necessary. Just a stop and turn around is fine. But I also think that the shuttle run animation ... applies to very acute angles as well, because in the corners triangle simulation, the one corner is very tight and it just looks absolutely weird". The outside-foot plant and the pivot on the shuttle are the lab's first look at the stop, pivot and push-off still open for units in the game (.context/tasks.md, Natural turns). Gunfire: "can the shooting include all the stuff seen in the regular game, which would be, you know, muzzle flash, the trace of the shot, and perhaps marks on the board showing where it hit, so it kind of can demonstrate the spread of the gun ... With the marks on the wood plank fading after, let's say, 10 seconds." Workings: "have an optional or a toggle button to hide and show all the inverse kinematic things going on ... I'd really like to understand the forces and the parameters and the constraints that are in play and influencing how the animation actually comes out." Camera: "The sim view is missing some of the camera controls (e.g. scrolling to rotate) that the other views have" View picker: "take the buttons for switching the view between the game, the sandbox, and the animation workbench, and I'd like to just have a little like drop down where I can choose them. For anyone else who starts playing with this ... it's going to be very hard to discover that."

Code: src/client/animLab/lab.ts (openAnimLab, the sliders, cameraInput), src/client/wheelCamera.ts (wheel and trackpad, shared with the game view), src/client/camera.ts (CameraRig minDist, maxDist, minPitch), allStations.ts (makeStations: every station and where it stands), stations.ts (the walk, run, stairs, ladder and shooter, LAB_DEFAULTS, read from the theme's animation weights in themes/starter/animation/lab.ts; the guns' shapes and recoil are themes/starter/animation/guns.ts and the throw's keyframes themes/starter/animation/throw.ts), turns.ts (CornerPath, CornerStation, ShuttleStation), shape.ts (ShapeStation, standingSkeleton), gait.ts (Walker, and the outside foot's wider plant), springs.ts (SpringPoint), ik.ts (solveTwoBone), figure.ts (Figure, BODY, BodyShape, setShape); src/client/loop.ts (runFrame skips while `game.lab`).

### Animated figures in play

With Settings' Animated figures on (`settings.animFigures`, default on), the living people nearest the point the camera looks at are drawn as the animation lab's stick figures instead of boxes: agents first, then everyone else by distance, at most 40 (**hard-coded** `MAX_LIVE`, src/client/view/liveFigures.ts); and the dead nearest it, at most 24 (**hard-coded** `MAX_BODIES`). Everyone else stays a box (the dead lying on their side). Agents, gang members and police are built to the lab's Body shape (its thicknesses and head, see the lab's Body shape station); civilians, crews and other bystanders keep the plain, even-thickness figure. Their bones keep the lab's standard lengths, which the gaits and holds are tuned to. The choice is made again every frame. The sim is not touched; the figures only read it, so replays and the state hash are unchanged.

Each figure, every frame:
- Stands where the unit is drawn (its smoothed position) on the floor of its layer, and moves its legs with the lab's walk settings up to the lab's Walk speed and the run's from its Run speed, at the speed it actually covers, and between those a mix of the two that eases from walk to run (an S-curve, the same blend the lab's Corners and Shuttle use; each number of the gait, and the arm swing, blended by that share; it counts as running from halfway), so speeding up and slowing down (chapter 2.5) changes the gait smoothly; below 0.15 m/s it stands. Stride is the blended gait's stride, shortened to as little as half as it slows below that gait's speed, never stretched past it. While it speeds up, a foot on the ground whose share of ground covered runs ahead of the step cycle brings the cycle up to it, so the steps quicken with the speed rather than lagging: a foot leaves the ground once the body has gone a whole stance past where it landed (time on the ground × twice the stride), or once it is as far behind the body as a foot leaves in a steady stride (time on the ground × stride + Hips forward), whichever comes first, but never more than twice the frame's own step at once, so the other foot, in the air, isn't thrown through its swing in a frame or two (it had landed a stride away at once, the leg 0.5 m short, setting off down a flight). Why (2026-12-18): the rule took a whole stance as half that, so every foot left half way through its stance and steps came out at about 0.4 m walking and 1.0 m running in play and on the lab's loops, against Strides of 0.7 m and 1.4 m; found while looking into Chris's report of wonky foot placement. Steps are now as long as the Stride setting, so walking and running take longer, slower steps than before. A foot handed over by a pivot or stop turn counts as just landed where it stands (it was set down facing the other way, and its old landing distance read as a stance long over, so the cycle jumped, the other foot swung first and the hips dropped 4 cm as the run off began). The feet land as Footing on uneven floor (above) says, each foot only where the unit could walk to from the tile it is drawn on (src/client/height.ts footSpot, chapter 1, Raised quarter, Drawn). A foot handed over by a pivot or stop turn counts as just landed where it stands (it was set down facing the other way, and its old landing distance read as a stance long over, so the cycle jumped, the other foot swung first and the hips dropped 4 cm as the run off began). Why (2026-12-16): Chris, starting from a stop into a run "there's this weird dip where the knee bends down real deep": the old blend (linear, 1.9 to 3.3 m/s) stretched the walk's stride to 1.4 times and the steps fell behind, so the feet spread far apart and the hips dropped to reach them (0.58 m at 2.4 m/s against 0.87 m now). A jump of more than 1.5 m in one frame (boarding, a new city) puts it straight there.
- Turns toward the way it moves, or the way the sim faces it when standing still, easing at 10 per second by angle, so one that doubles back turns round rather than walking backwards.
- At an about-turn (chapter 2, About-turns), while the sim has the unit standing to turn, it plays the lab's turns: from a run (the sim chose a pivot) the Shuttle run's pivot, with the lab's Shuttle Catch from, Step out, Squat and Lean but the sim's `TURNS.pivotTicks` as its time, the foot on the inside of the turn catching (a full about-turn, past about 166°, turns whichever way the lab's shuttle does); from a walk the lab's stop turn, three steps round in the direction of the turn. The heading, pelvis and upper body come from the turn; an aimed gun still points where the sim points it. When the turn ends it eases back into the walk or run (the Shuttle's ease, 0.35 s at the default; 0.15 s after a stop turn, **fixed** `STEP_ROUND_EASE` (themes/starter/animation/lab.ts)). Only on the ground; a jump of more than 1.5 m ends it. The sim's own facing turns over the same ticks, so the figure and the box agree when it sets off.
- Leans into bends and sets its outside foot out as the lab's Corners runner does (its Outside foot out, full at half a g sideways; the lean only above Lean from and full from Full lean at, so a walking unit stays upright round a corner), from how fast its heading turns as it moves, at most 4 per metre, eased at 8 per second.
- Carries its gun as the sim does (chapter 3, Bringing a gun to bear): put away (a pistol at the right hip, a long gun hanging muzzle down at the right side, the free hand swinging with the walk), at a low ready (in front, pointing ahead and down), or aimed. While the sim raises the gun, the figure moves between these in step with it, and it eases there at 14 per second, so a gun lowered in one tick in the sim comes down in a fraction of a second.
- Aimed, it points the way the sim's gun points (eased at 20 per second), pitched to the target's chest (1.3 m up), or level with no target, so it is seen swinging onto a new target before it fires. A long gun is held as the lab's shooter holds it, body turned 30° right of the aim; a pistol held out in both hands, body turned 15°. The arms are placed by the lab's IK. The upper body turns with the gun once it is more than half way up from the low ready. Unarmed, it swings its arms as in the lab.
- Each shot the unit fires (from the sim's shot list) kicks the chest back and tips the muzzle up with that gun's lab recoil (Push back, Muzzle rise). The game's own muzzle flash (its glow, flare and light), the shot's faint line and its tracer all start at the tip of the gun as drawn that frame (the gun model's muzzle point, wherever the hold, lean, crouch and recoil have put it), and the flare points along the barrel. A shooter drawn as a plain box (beyond the animated figures' limit) has no gun drawn, so its shots start 0.6 m out toward the target and 1.4 m above its floor, about where a raised gun's muzzle is (**hard-coded** src/client/view/shots.ts, `BOX_MUZZLE_OUT`, `BOX_MUZZLE_UP`). Why (2026-12-16): Chris, the flash "appears to be emanating from their pelvis instead of the actual muzzle of each weapon ... ensure that the code and the modeling is always aligning the muzzle's position, the muzzle flash's position with the end of the weapon's muzzle."
- Reloading, the gun dips and the support hand goes to the magazine.
- Crouches to fire over low cover: when it has a target, is standing still on the ground, and the sim gives it half cover against that target (Cover, chapter 3), it lowers its hips so the gun (about 1.4 m up standing) comes to 0.2 m above the tallest crate, low wall or parked car on the tiles beside it toward the target (the tiles the sim's cover looks at): at most 0.55 m lower, and not at all if that would be under 0.1 m, so it stands to fire over a car (1.5 m) and crouches about 0.3 m behind a 0.9 m planter. It eases down and up at 6 per second. The sim's line of fire is unchanged by this (still from 1.4 m).
- Leans out: while the sim has it out from cover (chapter 3, Out from cover: after firing leaned out around a corner, a pillar or past an edge, or looking out for a shot), its body moves the whole of that offset (0.7 m) that way, easing at 6 per second, and eases back in when the sim takes it back in. So it is drawn where the sim has it: its tracer leaves from there, rounds aimed at it land there, clear of a 1 m pillar's side, and when it is drawn tucked in, nothing can hit it there.
  Why: Chris, 2026-12-14: "I just saw nobody leaning around the pillars at all." The body used to move 0.6 of the lean (0.42 m), which left it behind a pillar's 0.5 m half-width. It used to stay out 1.2 s after its last shot, a guess of the client's; now it follows the sim's out state, which decides who can be hit.
- Dies (health 0): it falls limp, as if every muscle let go at once (src/client/view/ragdoll.ts). Each drawn point (head, shoulders, elbows, wrists, hips, knees, ankles, toes, heels) becomes a weight falling under gravity, held to the others only by the bones, which keep their length; the trunk stays rigid, the head can nod forward but not into the chest, a knee folds no tighter than 35° and an elbow 30°, a thigh can't swing up into the chest, and the knees start forward at 0.7 m/s so it folds at the knees rather than toppling straight. It keeps the speed it was moving at, and the latest hit on it still in the sim's shot list (the last 6 ticks) pushes its upper body away from the shooter: 0.6 m/s plus 1/30 m/s per point of the gun's damage (pistol about 1.2, rifle about 2.1), the full push on the head and shoulders, less down the body (hips 45%, knees 15%, feet none). With no such shot but a driven car with its centre within 4 m of where it was last drawn (a run-over, 5.x), the car knocks it down: a knock of 0.6 times the car's speed along the way the car faces plus 2.5 m/s toward where the sim threw the person (the run-over moves the unit about 2.2 m aside at once; the body is thrown there rather than slid), taken in full by the feet, ankles and knees, 75% by the hips, 45% by the shoulders and arms, 35% by the head, with an upward lift on each part of 0.6 times its share of the knock, so the feet go out from under it and it turns over. Dying some other way (a blast), there is no push. Each point stops on whatever solid is on the 1 m tile under it: the ground, a building or its roof, a crate or low wall, a parked car (each solid from the ground up to its height in the map), or a raised walkway (a slab at its deck height, passed under from below). A point that was within 0.05 m above a solid's top the step before comes down on it; one lower than that ran into its side and is put back outside it, on the side it came from, its own thickness off the face. So a body killed at a roof edge slumps over it and falls to the street, and one thrown at a wall ends against it. A point already inside a solid when it starts (an arm through a wall as the unit died) passes through rather than be thrown out to a far face. Lying points grip what they lie on as they slide. Moving cars and other bodies are passed through. Its gun is not drawn in its hands; the dropped gun is drawn on the ground as before. It moves only while play runs (paused, it hangs mid-fall; slow speeds slow it). Once every point is under 0.05 m/s for 0.4 s, or 8 s after it fell (long enough to fall from the tallest roofs), it stops moving for good; tested falls on the flat lie still within 1 to 4 s. A body lies where the sim has the unit, not where the drawn position's smoothing has got to; if the sim moves it, the body moves with it.
- A body that died out of view (never drawn falling) is laid out when it first comes into the drawn set: stood where it lies, facing the way the sim faces it, and dropped with a 1 m/s push in a direction set by its id, run straight to rest. At most 2 a frame (about 3 ms each); a body waiting its turn is a box for those frames. A body that leaves the drawn set and comes back lies as it did.
- Takes the unit's colour (an agent's body grey); a selected agent glows. No marks are drawn over a body. Health and status marks above an animated figure are raised 0.9 m, since the figure stands about 1.8 m tall against a 0.9 m box.

The figures use the lab's settings as saved in this browser (springs, walk and run gaits, each gun's recoil), read when the page loads and again each time the lab closes, so tuning in the lab shows up in play.

The figures are drawn at the lab's real size (about 1.8 m), twice the height of the boxes; buildings and cover were sized for the boxes.

Why: Chris, 2026-12-14: "when hiding behind something that's low enough, kneeling, so that they can aim just over the top of it. And ... when hiding behind a building corner to shoot, leaning over would allow them to actually shoot around the corner properly." A crouch with both feet down stands in for a kneel (the lab has no kneeling pose yet).

Chris, 2026-12-14: "I'd like to try throwing the animations in to the actual gameplay, just to get a quick vibe check on what it could look like ... I think we can go a long way with this." Tried on a branch first; after a look, "It actually works surprisingly well ... So let's land this", and on deaths: "when someone dies, it turns back into a little box. So that should be corrected to like a sprawled out person ... have the person fall naturally, as if ... their nervous system was turned off and they just drop, with the impact of the gun perhaps pushing them back." Then: "a body fell, but it was at the edge of the building, and the body lay straight out into midair instead of it slumping over the edge ... a regular physics model that lets it slide or fall off or hit things or spin or whatever till it comes to rest. Same thing could be used for getting hit by a car too." No knee hinge rule: one that kept knees bending forward fought the floor and the fold limit and threw bodies back up; without it a lying leg ends at most a few centimetres past straight.

Code: src/client/view/liveFigures.ts (LiveFigure, LiveFigures, deathBlow, crouchOver, lowCoverTop), src/client/view/ragdoll.ts (Ragdoll, collide, mapSolids, DEATH_PUSH, KNOCK_SHARE), src/client/view/units.ts (sync), src/client/animLab/figure.ts (Skeleton, drawSkeleton), src/client/animLab/savedTune.ts (loadTune).

## 7.9 Selection

Who can be selected: living agents only. Selection is client-side; the sim only sees the ids in each order.

- Tap or left click on an agent: select it (and its whole subgroup). Pick radius 18 px with a mouse, 34 px on touch, measured to the agent's projected position 0.45 m above where it stands (**hard-coded** `PICK_PX`, `PICK_HEIGHT` (src/client/pointerInput.ts, src/client/selection.ts): engine, input). Tapping the same agent again within 350 ms also focuses the camera on it.
- Shift, Ctrl or Cmd + click on an agent: add or remove it (with its subgroup).
- Box: a left mouse drag of more than 5 px from a press not on an agent starts a box; release selects the agents inside if the box is over 6 px. Shift held at the press adds to the selection. On touch: the Box button arms the next drag as a box (one use), or a long press (380 ms) that cannot start a facing drag (nobody selected, or off the map) turns into a box.
- Squad chips (bottom right, one per agent plus All): tap selects that agent and its subgroup; a second tap within 350 ms focuses. Shift/Ctrl/Cmd + click, or a long press of 420 ms, toggles it. All selects every living agent (double tap focuses).
- Number keys: 1 to 9 select agent N with its subgroup (Shift toggles); 0 selects all. Pressing the same key again within 350 ms focuses.
- Subgroups (up to 4, client-side only): the small button beside each chip cycles none / 1 / 2 / 3 / 4. U puts the selection in the next subgroup (based on the first selected agent's). Alt+Shift+1..4 puts the selection in that subgroup; Alt+Shift+0 takes it out. Alt+1..4, or the G1..G4 buttons that appear by the chips for subgroups in use, select it; twice within 350 ms also focuses. Subgroups show as coloured chip outlines, rings under agents and minimap outlines (teal, magenta, green, pink). Box select and All pick individuals.
- Esc: clears the selection and stops following, once nothing else is open or armed (7.10).
- A new city selects every agent and clears subgroups. An agent who goes down is dropped from the selection.

Why: "Subgroups only change what a selection gesture picks ... so the sim and replays don't know about them. Box select and All still pick individuals ... Key U assigns (G was already spacing)" (decisions, 2026-12-13).

Code: src/client/selection.ts, src/client/controls.ts (buildSquadChips), src/client/pointerInput.ts (tapAt, selectInRect use), src/client/keyboard.ts, src/client/groups.ts.

## 7.10 Orders by mouse, touch and keyboard

Every order becomes a logged sim command applied at once, also while paused. The order rules themselves (movement, attack, duties, hold, loot, boarding) are in other chapters; this section is how the player gives them.

What a plain tap or left click on the map means, in this order (src/client/pointerInput.ts, tapAt; src/client/orders.ts, orderMove):
1. In the testing ground with a kind armed: place it (7.8).
2. On an agent: select (7.9). With agents on foot selected and the tap landing on an agent riding a car (riders are picked where their car is): those on foot go and get in that car instead.
3. Nobody selected: if guns lie there, open the pick-up list (7.16); otherwise nothing.
4. Left-move setting off, and no Shift/Ctrl/Cmd, Route or armed location order: nothing.
5. On a train (not with Shift, Route or an armed order): board it (see the transit chapter).
5a. On a fire escape platform (not with Shift or Route, nor with a throw or location order armed; src/client/orders.ts, platformAt and orderPerchAt): the selected agents are sent to stand on it (chapter 1, Fire escape platforms), with a marker there and a note "Fire escape: platform N of M". A platform is picked anywhere over its floor, across the escape's width and 1.6 m out from the wall, from just under its floor to 1 m above it; the ground and roof stops can't be picked this way. Escapes whose landing is hidden in the fog are skipped. The nearest platform along the pointer wins, unless the point the tap would otherwise pick (step 6) is more than 0.3 m nearer. A right click with left-move off does the same.
6. Otherwise an order at the ground point under the pointer. A tap counts the top of an accessible roof or walkway under the pointer as the point, else the ground. The pointer passes through the walls of buildings, crates and low walls to the ground or roof seen past them, so a point behind a building can be picked without a clear line of sight to it (Chris: "I can't expect people to only specify waypoints when they have a direct line of sight unobstructed by a building... The rule should only hold for rooftops."). On the top of a building, crate or low wall with no way onto it (a parked car does not count: tapping a car picks the car), there is no point: no order goes out, and a tap says "No way up there". Why (decisions.md, 2026-12-15 "Clicking a roof that can't be reached"): Chris, "if the rooftop of a building is not navigable, but it's clicked, it shouldn't automatically pass through to the navigable surface below and behind it", then, when it went to the building's foot instead, "it shouldn't accept a waypoint assignment at all. I'd rather that than to have them start walking towards the building when I really want them to be on top." Points outside the map are ignored. Then:
   a. an armed location order is given there (below);
   b. for a plain order (no facing drag, not a waypoint): a takeable car there means get in; else a visible gang member or officer within 1.6 m means attack it; else guns at that spot open the pick-up list;
   c. otherwise a move order with the current formation, spacing and arrive-together, to that point.

Move orders, waypoints and hold points:
- A new move replaces the route. A waypoint order (queue) adds the point to the end of the current route instead. Shift + click/tap queues; in Route mode the first tap starts a new route and every later tap adds a waypoint.
- Route button: toggles Route mode (toast "Route: first tap starts a route, each tap after adds a waypoint" / "Route off"). Esc turns it off. Arming a location order turns it off.
- ⏸ pt (hold point) button: the next point sent becomes a hold point, where agents wait until released (one use; toast). Ctrl+Shift+click or Cmd+Shift+click makes that click's point a hold point, added to the route as a waypoint.
- Hold button or Shift+H: holds the selected living agents in place (they still shoot), or releases them if any is held. With nobody selected it releases everyone held, or toasts "Select agents to hold them in place". The button reads Release when the relevant agents include a held one.
- Stop button or H: stop order for the selection.
- Cover button or Shift+T: the take-cover order for the selection (chapter 3, "Take cover (the Cover order)"). Each agent runs to its own covered spot nearby. Nothing happens with nobody selected.
- Ordering agents riding a train toasts "Riders get off at the station nearest there, then walk".

Grenades (Frag button or Shift+X, Smoke button or Shift+C, Flash button or Shift+V; plain X, C and V stay Wedge, Column and Box; src/client/orders.ts, armThrow, giveThrow):
- With agents selected, the button arms that kind; the next tap or left click on the map throws one there instead of any other order. Pressing it again, or Esc, calls it off. Arming a grenade turns off Route mode and any armed location order or box select, and arming a location order calls the grenade off.
- With nobody selected, pressing one toasts "Select agents first". With none of that kind among the selected agents, "No frag grenades left", "No smoke grenades left" or "No flashbangs left".
- A tap on (or within 1.6 m of) a visible gang member or officer throws at that person's feet; otherwise at the first thing under the pointer: a building's wall or top, a crate, low wall or car (parked, or on the move and in sight, taken as 1.4 m tall, **hard-coded** `CAR_TOP` (src/client/orders.ts): engine, input), else the ground. While a grenade or sticky bomb is armed the pointer stops at whatever is drawn there rather than at the ground behind it, so a wall can be clicked; a grenade aimed at one banks off it and a sticky bomb sticks to it (chapter 3). Other orders still read the ground or a roof agents can stand on (src/client/orders.ts, orderAt, aimTop). One grenade per tap, thrown by the selected agent nearest the spot who has one (chapter 3).
- Toast "Frag thrown", "Smoke thrown" or "Flashbang thrown" (with "(paused: press ▶ to carry on)" while paused), or "Nobody selected can throw a frag grenade there" (or a smoke grenade, or a flashbang) when no one could (all out, riding, or no way to land it).
- The buttons read "Frag N", "Smoke N" and "Flash N", N being how many the selected living agents carry between them, and are lit while armed.
- Throw line (src/client/view/throwAim.ts, throwAim; src/client/orders.ts, throwPointAt): while a grenade or sticky bomb is armed, a faint dashed line runs from the agent who would throw it to a ring under the pointer. The thrower is whichever selected agent able to throw that kind (alive, carrying one, not in a car, not dazed, not climbing) is nearest the point, as the throw order picks. The point is the one a tap there would throw at: the first thing under the pointer, or the feet of a gang member or officer within 1.6 m of it. Past the furthest that kind can be thrown from that agent (chapter 3, Grenades and smoke, step 2: frag 22 m, flashbang 26 m, smoke 18 m, sticky bomb 15 m), the ring stops on the line at that distance, on the street, and shows a little stronger; it is where the throw will be aimed (it still scatters, step 3). With a mouse it follows the pointer over the map; on a touch screen it shows while a finger is down, so pressing and sliding before lifting shows where the throw goes. It goes when nothing is armed, the pointer leaves the map or nobody selected can throw one. Colour: a light tint of that kind's body colour (**fixed** `AIM_COLOURS`, themes/starter/look/effects.ts); line at 50% strength in 0.6 m dashes with 0.4 m gaps (`LINE_OPACITY`, `DASH`, `GAP`); ring 0.45 to 0.65 m across the band (`AIM_RING`) at 80%, 95% held at the limit; both drawn over everything. Not shown for planted charges, which are walked to. Why (2026-12-16): a ring round each thrower came first; Chris then asked for "a line from the actor that's going to throw, and through the cursor ... a semi-transparent dashed line ... why not just show a ring under the cursor that stops when you can't go any further for a throw."

Sticky bombs, charges and mines (Sticky button or Shift+Z, Timer button or Shift+B, Remote button or Shift+N, Mine button or Shift+J, Detonate button or Shift+M, on their own row under the grenades; src/client/orders.ts, armThrow, giveThrow, detonateCharges):
- Sticky arms a sticky bomb, thrown exactly as a grenade is above (a tap on a gang member or officer throws at their feet). A tap on a building, a wall or a car throws it at that, where it sticks if the agent can throw that far (chapter 3). Toasts as for grenades: "Sticky bomb thrown", "No sticky bombs left", "Nobody selected can throw a sticky bomb there".
- Timer and Remote arm a charge; the next tap on the map sends the selected agent nearest it with a charge to plant it there, and back to where it stood once it is set (chapter 3). Toast "Timed charge: tap where to plant it, or press and drag up to set its timer" when armed, then "Timed charge: on the way to plant it" (or Remote charge), "No charges left", or while paused "Nobody selected can plant a timed charge there" (or a remote charge) when nobody could.
- Setting the timer (src/client/pointerInput.ts, beginTimerDrag): with Timer armed, press on the spot and drag up. A vertical meter stands on the press, 4 px tall for every second up to the most (60 s, so 240 px; **hard-coded** `TIMER_PX_PER_SECOND` (src/client/orders.ts): engine, input), with the seconds written above it; the drag fills it in red up to the pointer, snapped to whole seconds from 3 s to 60 s (`CHARGE.timerMin`, `CHARGE.timerMax`, chapter 3). It is measured on the screen, so it is the same size at any zoom, and dragging down or sideways leaves it at 3 s. The label reads "Timer N s: release to plant". Letting go sends the planting order with that timer, toasting "Timed charge (N s): on the way to plant it". A tap, or a press let go within 5 px (10 on touch) of where it started, plants with the usual 10 s (`CHARGE.timer`). On touch the press goes straight to this (no long press). A logged sim command (plant, with its timer), so replays include it. Why a meter (decisions.md, 2026-12-15 "Timer set on a meter"): Chris, "Circle just looks like you're trying to set the blast radius, which is completely the wrong thing."
- The buttons read "Sticky N", "Timer N" and "Remote N" with agents selected (Timer and Remote show the same shared stock), and are lit while armed.
- Mine (Shift+J) arms a mine. While armed the pointer picks the first thing under it, a wall's face included, as when aiming a sticky bomb; the next tap on a wall, crate or low wall (or the street just in front of one), on a deck's side or rail or near its edge, or on a walkable roof's top near its edge, sends the selected agent nearest it with a mine to fix it to that face as a tripwire mine, and back to where it stood (chapter 3, Tripwire mines); a tap on open ground (the street, or a roof's or deck's floor away from its edge) sends one to set it there as a proximity mine. Toasts "Mine: tap on a wall for a tripwire mine (press and drag out to stretch its line), or on open ground for a proximity mine (press and drag out to set how near sets it off)" when armed, then "Tripwire mine: on the way to plant it" or "Proximity mine: ..." ("... (N m): ..." when dragged), "No mines left", or while paused "Nobody selected can plant a mine there" when nobody could or there is neither a wall face nor open ground there. The button reads "Mine N" with agents selected and is lit while armed. (Until 2026-12-19 the button was Trip and set tripwire mines only.) No throw line is drawn for it. While Trip is armed a raised deck counts as solid under the pointer (src/client/orders.ts, tripAt), so its side and rail catch the tap; a tap that lands on a deck, or on a walkable roof's top (not its side), sets the mine on that level's edge. Why (2026-12-17): Chris, "when I tried to... attach a tripwire to the sidewall or the railing of one of the bridges, it missed. It doesn't register a hit, and it tried to set it on the floor on the ground below."
- Setting the trip line (src/client/pointerInput.ts, beginTimerDrag): with Trip armed, press on the wall where the mine should go and drag out over the street (over the deck or roof for one on a rail or roof edge: the line is measured on that level). The mine and its red laser line are drawn on that face at once, the line running straight out from the face to the point on the street under the pointer, measured along the line, snapped to half metres from 0.5 m to 8 m (**tunable** `TRIP.lengthMin`, `TRIP.lengthMax`, chapter 3): what is drawn is exactly how far it will trip. The label reads "Trip line N m: release to plant". Letting go clears the preview and sends the planting order with that length; the mine then appears when the agent has fixed it, and its line blinks on when it goes live (chapter 3). A tap, or a press let go within 5 px (10 on touch), plants as a tap does, with the usual 2 m (`TRIP.length`). On touch the press goes straight to this. A logged sim command (plant, with its reach), so replays include it. Why (decisions.md, 2026-12-17 "Trip line set on the meter", then "Trip line dragged out as the laser"): Chris, "The trip length should be the rendered tripwire line. So as I drag, the length of that tripwire line renders longer or shorter."
- Setting a proximity mine's ring: with Mine armed, press on open ground where the mine should go (src/sim/grenades.ts proximitySpot: floor someone can stand on with no wall face within 0.6 m, `TRIP_PICK`, which would make it a tripwire mine) and drag out: its flat puck and a faint red ring are drawn there at once, the ring passing through the point on that floor under the pointer, snapped to half metres from 0.5 m to 4 m (**tunable** `TRIP.ringMin`, `TRIP.ringMax`), so what is drawn is exactly how near sets it off. The label reads "Proximity mine, sets off within N m: release to plant". Letting go sends the planting order with that radius (the plant command's reach); a tap plants one with the usual 1.5 m (`TRIP.ring`). A press on neither a wall face nor open ground plants as a tap does. Why (2026-12-19): Chris, "If the click is on a wall, then dragging out draws a line, and it's a tripwire. If the click is on the ground, it's kind of more like a proximity or landmine, and the dragging should be a red circle that shows the trigger radius."
- Detonate sets off every remote charge the agents have planted, selected or not. It reads "Detonate N" for the remote charges down and is dimmed with none, when a press toasts "No remote charges planted"; otherwise "Detonated N charges". A logged sim command (detonate), so replays include it.

Why aiming stops at walls and the timer drag (decisions.md, 2026-12-15 "Aim at walls; drag out a timed charge's timer"): Chris, "there's no actual way to click the wall of something for a sticky bomb or a grenade throw. It kind of clicks through to wherever ... the mouse would hit the floor"; "for the timed bomb, it'd be interesting to be able to set the duration of the timer by clicking and holding and then dragging, much like we do like the spread ... using like the radius mechanism".

Facing and width:
- Touch: press and hold 380 ms (a short vibration where supported) on the ground with agents selected, then drag: an arrow sets the facing; further out it sets the width (7.7). Release sends. Not available while a location order is armed.
- Mouse: hold the left button still for 350 ms (**hard-coded** `MOUSE_HOLD_MS`, src/client/pointerInput.ts) on the ground, not on an agent, with agents selected, then drag; Shift held at the press makes it a waypoint. Moving more than 5 px first makes it a box select instead.
- Right button drag, or Ctrl+drag with agents selected: the press point is the destination, a drag of more than 5 px sets facing and width; Shift makes it a waypoint.
- Facing is read on the plane of the order point, so a roof order turns true. A drag shorter than 1.2 m sends no facing.
- The tag under the screen explains the drag; a route preview with ghost rings shows where each agent will stand.

Right button and Ctrl:
- Right click with agents selected: a move order (Shift queues). It ignores the Left-move setting. With nobody selected, right drag pans.
- Ctrl+click with agents selected: the same as a right click (or Cmd+Shift+click). Ctrl+click on an agent still toggles it. With nobody selected Ctrl+drag pans.
- Several fallbacks finish a mouse order whose release the browser never reports (Mac Ctrl+click menus, Firefox turning Ctrl+click into a right press): a pointer cancel does not end it, a move with no button down ends it there, and any mouse button coming up ends it.

Attack: tapping or clicking a visible gang member or officer (7.10 step 6b) orders the selection to attack it; toast "Attack: <weapon> hostile/officer". The pick reach is 1.6 m from the tap point (**hard-coded** `HOSTILE_PICK` (src/client/orders.ts): engine, input).

Stance: the Covert / Engage / Pursue buttons, or K to cycle, set the selection's stance; with nobody selected only the buttons change (toast "... (select agents to apply)"). The buttons light the selection's stance when all selected agents share one.

Nerve: the Cautious / Careful / Steady / Bold / Reckless buttons (nerve 0, 25, 50, 75, 100; **fixed** `NERVE_STEPS` (themes/starter/content/combat.ts)) set the selected agents' nerve (chapter 3, Nerve), with a toast naming it; with nobody selected only the buttons change. The buttons light the selection's nerve when all selected agents share one. Gang and police nerve are set in Tuning (`gang.nerve`, `cop.nerve`).
Why: Chris, 2026-12-14: a spectrum "between extremely cautious and completely disregarding any risk to themselves, and just charging straight in. And there's probably a mix in there", separate from the stances, which are "actually like engagement protocols".
Location orders (Fire here, Guard, Patrol):
- Arm with the button or Y (Y steps Fire here, Guard, Patrol, off). Needs a selection ("Select agents first"). Arming one turns off Box and Route. Pressing the armed one again cancels; Esc cancels.
- Then press a spot. A plain tap gives Fire here a 3 m zone and Guard or Patrol a 10 m ring (**tunable** `DUTY.fireRadius`, `DUTY.guardRadius`, `DUTY.patrolRadius`; dutyDefaultR in src/client/orders.ts). Pressing and dragging more than 5 px (10 px on touch) sizes the ring to the drag, 2 to 40 m (**fixed** `DUTY_MIN_R`, `DUTY_MAX_R`, themes/starter/content/combat.ts); release sends. A tap outside the map is treated as an ordinary tap.
- Fire here on an enemy within 1.6 m of the spot aims at where that enemy stands.
- Toast "<Order>: N m zone/ring", with "(paused: press ▶ to carry on)" while paused.

Dragging a squad chip onto the map (after 14 px of movement a ghost follows the pointer with a route preview) orders just that agent there as if it alone were selected, with the same meaning as a tap (car, enemy, guns or move); the selection is left as it was. Dropping off the map does nothing; a downed agent toasts "That agent is down".

Cars and trains: tap a car to get in (up to the car's free seats; toast says if some wait beside it), Exit car / Get off (or I) for riders, tap a train to board. The button shows "Get off" when every selected rider is on a train, else "Exit car". Details are in the vehicles and transit chapters.

Keyboard summary (keys are ignored while typing in a box, and while Ctrl or Cmd is held; held keys repeat only for camera movement):

| Key | Action |
|---|---|
| W A S D, arrows | Pan |
| Q / E | Rotate |
| R / F | Tilt up / down |
| + or =, - or _ | Zoom in / out |
| 1 to 9, 0 | Select agent N / all; Shift toggles; twice focuses |
| Alt+1..4 | Select subgroup (twice: focus) |
| Alt+Shift+1..4, Alt+Shift+0 | Put selection in subgroup / take it out |
| U | Selection to next subgroup |
| Z X C V B | Line, wedge, column, box, spread |
| Shift+X, Shift+C, Shift+V | Arm a frag / smoke grenade / flashbang |
| Shift+Z, Shift+B, Shift+N | Arm a sticky bomb / timed charge / remote charge |
| Shift+M | Detonate remote charges |
| Shift+J | Arm a mine (a tripwire mine on a wall, a proximity mine on open ground) |
| G | Cycle spacing |
| T | Arrive together on/off |
| Shift+K | Selected agents walk / run |
| H | Stop |
| Shift+H | Hold / release |
| Shift+T | Take cover |
| I | Exit car / get off train |
| K | Cycle stance |
| Y | Arm Fire here, Guard, Patrol, off |
| Space tap | Focus selection |
| Space held + drag | Pan |
| L | Follow selection |
| J | Jump to newest alert |
| Backspace | Back to previous view |
| M | Jump to objective |
| F2 / F3 / F4 | Go to view 1 / 2 / 3 (save it if empty) |
| Shift+F2 / F3 / F4 | Save view 1 / 2 / 3 |
| P | Pause / carry on |
| , / . | Slower / faster |
| O | Orthographic camera on/off (saved) |
| ? | Open the controls sheet |
| N | Test event under the mouse (or at the view centre), cycling through all six event kinds in turn |
| Esc | One step back, see below |

Esc does exactly one thing per press, the first that applies: close any open sheet; disarm a testing-ground placement; cancel an armed hold point; cancel an armed location order; cancel a facing drag in progress; turn Route off; otherwise clear the selection and stop following.

Why: "Ctrl is the order modifier, Cmd and Space pan (Chris: no right-click required) ... Ctrl over Cmd because Windows and Linux have no Cmd, and on a Mac Ctrl+click is already a right-click" and "No facing on normal waypoints ... Shift+click = waypoint, Ctrl+Shift+click or the hold-point button = stop waypoint" (decisions, 2026-12-13). Mouse press-and-hold: "Chris: Ctrl-drag still fails in his browser; 'allowing the same action as we do with touch'" (decisions, 2026-12-14). Hold: "with online play in mind, planning happens under a hold, not a pause" (decisions, 2026-12-13, Hold instead of planning while paused). Chip drag: decisions, 2026-12-13, Controls (queue #8). Y key: "X C V were taken by formations, so Y steps Fire here, Guard, Patrol, off"; ring sizes by drag, 2 to 40 m (decisions, 2026-12-13).

Code: src/client/pointerInput.ts, src/client/orders.ts, src/client/controls.ts (chipDrag, asOnly), src/client/keyboard.ts, src/client/boarding.ts.

## 7.11 Camera

One camera rig: a point on the ground it looks at, a turn (yaw), a tilt (pitch) and a distance. Inputs set target values that the view eases towards (about 1 - e^(-14 dt) of the way each frame); direct gestures (drag, pinch, twist, puck, orbit) move target and view together so the ground stays under the finger. The look-at point is kept inside the map.

| Limit | Value |
|---|---|
| Tilt | 12° (low, near side view) to 89° (top-down) |
| Isometric tilt (Iso button) | 35.26° |
| Distance | 6 to 170 m |
| Start of the first city | turn 45°, tilt 55°, distance 48 m |
| Field of view (perspective) | 40° |

All **hard-coded** in src/client/camera.ts (`PITCH_MIN`, `PITCH_MAX`, `PITCH_ISO`, `DIST_MIN`, `DIST_MAX`, constructor). A new city moves the look-at point to the start point and keeps turn, tilt and distance.

Pan:
- Touch: one finger drag (after 10 px). Released while moving, it glides: speed from the last 80 ms, capped at 4 x distance per second, decaying by e^(-5t), stopping under 0.2 m/s.
- Two fingers: pan, pinch zoom and twist rotate at once, around the fingers' midpoint.
- Mouse: middle drag; Space held + left drag; Cmd + left drag; Ctrl + left drag with nobody selected; right drag with nobody selected.
- Keyboard: W A S D / arrows at 1.1 x distance metres per second, screen-relative.
- Edge scrolling (setting).
- Wheel with the trackpad-pan setting.
- Any pan turns Follow off.

Rotate and tilt:
- Camera puck (bottom left): drag sideways rotates (0.014 rad per px), up and down tilts (0.012 rad per px). A tap (under 6 px of movement) toggles between top-down and isometric. The puck's dot shows the tilt and an N rotates with the turn.
- Mouse: Alt + left drag, or Shift + middle drag: orbit (0.008 rad per px turn, 0.006 per px tilt).
- Keyboard: Q / E rotate 1.8 rad/s; R / F tilt 1.2 rad/s.
- Buttons: Top (tilt 89°), Iso (tilt 35.26° and the turn snapped to the nearest 45° + a multiple of 90°), N (turn back to face north, the nearest full turn).

Zoom:
- + / − buttons: 0.7 x / 1/0.7 x distance, about the screen centre. Keys: 0.75 x.
- Pinch (touch), Ctrl/Cmd + wheel, trackpad pinch: zoom at the pointer, keeping the ground point under it fixed.

Wheel (src/client/wheelCamera.ts, wheelCamera; the animation lab uses the same):

| Input | Wheel tilts (default) | Wheel zooms setting |
|---|---|---|
| Ctrl/Cmd + wheel (and trackpad pinch) | Zoom at cursor | Zoom at cursor |
| Shift + wheel | Rotate | Rotate |
| Alt + wheel | Zoom at cursor | Tilt |
| Wheel up / down | Tilt (up looks more from above, with invert on the reverse) | Zoom at cursor |
| Scroll left / right | Rotate | Rotate |
| Any plain scroll with trackpad-pan on | Pan | Pan |

A plain scroll rotates only if its sideways part is over 30% of its vertical part, and tilts only if the vertical part is over 30% of the sideways part, so a slightly diagonal scroll does one thing. Small deltas (under 40, trackpad) zoom more finely than mouse notches.

Jumps (each pushes the current view onto the Back history and turns Follow off):

| Jump | Where | Distance |
|---|---|---|
| Focus (button, Space tap, double tap of an agent or chip, number key twice) | the selection's centre, height-corrected | at most 40 m |
| Edge arrow tap | that agent (and selects it) or alert | at most 40 m |
| ! button or J | newest known alert (toast "No active alerts" if none) | at most 45 m |
| Objective bar or M | 7.2 | at most 50 m |
| Zone button | centre of the zone an agent is in | unchanged |
| AWARE button | nearest visible member of the most alarmed squad (toast "They are out of sight") | unchanged |
| WANTED button | nearest visible officer (toast "No officers in sight") | unchanged |
| Minimap press | the pressed point (dragging then moves the view directly, without easing) | unchanged |
| View bookmark | the saved view | saved |

Focus height: the camera always looks at a ground point. For agents on a roof, walkway or train, Focus and Follow aim at the ground point behind them along the view, height / tan(tilt) further away, so the agents appear in the middle of the screen (src/client/camera.ts, groundBehind; src/client/selection.ts, selectionAimPoint). The height used is the selection's average body height (floor plus half a figure; a train rider's floor is the track bed + 1 m).

Follow: the Follow button or L toggles it (only switches on with a selection). Each frame the look-at point is set to the selection's aim point; it switches off when nothing is selected, on any pan, jump or bookmark, and on Esc.

Back: the ↩ button or Backspace returns to the last saved view in the history (position, turn, tilt, distance). The history keeps 20 views; a jump within 2 m of the last saved one adds nothing. "No earlier view" when empty. A new city clears it.

View bookmarks V1, V2, V3 (beside the camera buttons): tapping an empty one saves the current view; tapping a saved one goes there (undoable with Back); holding it 450 ms or Shift+click saves over it; F2 to F4 go, Shift+F2 to F4 save. Saved buttons show solid. They last for the current city only.

Orthographic: O or the setting. The orthographic view's size follows the distance, so zoom works the same.

Why: "Target point, yaw, pitch ... and distance, eased toward targets; direct manipulation (drag, pinch, twist) moves target and view together so the ground stays under the finger. Perspective by default, orthographic toggle. Every camera action has a touch path and a keyboard path." (decisions, 2026-12-12, Camera: one rig, many inputs). Focus height: "Focus and follow centre agents at their real height" (completed.md, 2026-12-14). Bookmarks: decisions, 2026-12-13, Controls (queue #8).

Code: src/client/camera.ts (CameraRig), src/client/cameraControls.ts (puck, minimap input), src/client/cameraViews.ts (jumpCameraTo, saveView, goView, previousView), src/client/controls.ts (zoom, Top, Iso, N, Follow), src/client/keyboard.ts (keyboardCamera), src/client/pointerInput.ts, src/client/wheelCamera.ts (wheelCamera), src/client/status.ts (pushHistory), src/client/selection.ts (focusSelection).

## 7.12 Pause, speed and frame stepping

- Pause: the ❚❚ / ▶ button, P, the testing ground's pause button, or (to resume) the amber Paused bar's "▶ Carry on". Toast "Paused. Orders still work, and every agent's route and destination show until you go on." or "Running at N×". While paused, the amber Paused bar stays up.
- Speed: ¼×, ½×, 1×, 2× buttons, or , and . to step down and up (**hard-coded** `SPEEDS`, src/client/stage.ts). Default 1×. Choosing a speed also unpauses. Under 480 px wide the ¼× button is hidden (the keys still reach it).
- Orders apply immediately while paused, and every moving agent's route, waypoints and destination show (7.5, Show paths).
- Opening a sheet does not pause, except that the result sheet pauses.
- Frame stepping (src/client/loop.ts, runFrame): each frame adds the real time since the last frame (capped at 0.1 s) x speed to a budget and runs one 50 ms tick per 50 ms of budget, at most 8 ticks per frame; if 8 were run, the rest of the budget is dropped. On a slow device the game therefore runs slower than the chosen speed rather than jumping. A clock at the top shows game time (m:ss) from the tick count.

Why: "Prototype has pause and ¼× to 2× with orders allowed while paused, so real-time versus pause can be decided after playtesting" (decisions, 2026-12-12, Pause stays open).

Code: src/client/controls.ts (setPaused, setSpeed), src/client/loop.ts (runFrame), src/client/keyboard.ts.

## 7.13 On-contact pause or slow

After every tick the client checks for contact (src/client/loop.ts, checkContact). It is client-only: it never changes the sim, so replays and balance runs are unaffected.

1. Count enemies in sight: living gang members and officers standing on a tile the squad can see right now. An officer counts only if alerted. A gang member counts if alerted, or if any living agent on foot is in a stance other than Covert.
2. Note whether an agent was hit since the last check.
3. If neither, nothing happens.
4. Otherwise, if the last contact was within 20 s (**hard-coded** `FIGHT_OVER` 400 ticks, src/client/loop.ts), this is the same fight: record this tick as the latest contact and do nothing else. Because every tick with contact refreshes it, a fight lasts until 20 s pass with no enemy in sight and nobody hit.
5. A new fight: record the tick and play the contact cue (two beeps), whatever the setting. Then by **setting** "Settings > When a fight starts" (`settings.onContact`, default Keep going):
   - Keep going: nothing more.
   - Slow to ¼×: if the speed is above ¼×, set it to ¼×; toast "Contact: N enemies in sight. Slowed to ¼×." or "Squad under fire. Slowed to ¼×." The speed is not put back afterwards.
   - Pause: pause, stop running further ticks this frame, toast "... Paused: give orders, then press ▶ to carry on." (4.5 s).

A new city resets the fight memory. Testing-ground Step and +½ s do not run this check.

Why: first "First contact pauses by default (Settings: slow to 1/4x, or keep going) ... Client-only (not in the sim), so replays and balance are unaffected" (decisions, 2026-12-13, Time to think); then "it pauses once when a fight starts and not again until 20 s pass with no enemy in sight and nobody hit, and an amber Paused bar with a Carry on button stays up while paused" (decisions, 2026-12-13, Contact pause once per fight); then "A two-beep cue when a fight starts replaces the pause by default; 'When a fight starts' now defaults to Keep going" (decisions, 2026-12-13, Sound), because "pausing on contact can't work in real-time network play" (decisions, 2026-12-13, Fights last longer). Covert rule: "Contact pause now ignores unaware gangs while every agent is Covert, and police who aren't hunting, so walking past people doesn't stop the game" (decisions, 2026-12-13, Awareness).

Code: src/client/loop.ts (checkContact, FIGHT_OVER).

## 7.14 Minimap and place name

The minimap (top right) shows the whole city at once:
- Base: buildings brighter with height, streets darker than open ground, raised walkways pale, walkable roofs faintly cool and their stairs a little brighter, parks green, a faint colour per district on taller buildings, the railway and expressway as thin strips, landmarks outlined in light blue.
- Fog layer by fog mode: Intel shades everything outside current sight lightly; Explored dims explored-but-out-of-sight ground lightly and covers unexplored ground with static; Full dims explored ground more and covers unexplored ground; Off none.
- Agents: squares, blue when selected, white otherwise, grey when down; a coloured outline for a subgroup.
- Gang members: red triangles; officers: blue triangles; dark versions when dead. Shown by the fog rules (living ones only in sight unless fog is off).
- Civilians: small grey dots, shown where the ground is shown.
- Events: seen ones as a blip at the real spot with a ring going out; heard-only ones as a dashed circle and echo rings around the guessed spot.
- Guarded zones with living defenders: a red circle at the zone's radius with the core filled faintly, once seen (the mission compound always).
- Mission marks and pings (7.2).
- The camera's ground footprint as a white outline.

Turning (**setting** "Settings > Minimap turns with the camera" (`settings.miniTurn`, default on)): the map is centred on the view point and rotated so the camera's forward is up, with an N on the rim. While a finger or the mouse is held on it, it stops turning so the point under the finger holds. Off: north up, whole map fitted.

Input: press or drag on it to move the view there (7.11).

Sizes: 148 px, 220 px with Large minimap, 96 px on screens under 480 px wide (drawing resolution 296, 440 or 192 px).

Under the minimap: the district and landmark under the middle of the view, for example "Downtown · Civic square".

Why: "Minimap: turns with the camera (forward up, N on the rim); Settings switches back to north-up" (README). Fog shading in Intel mode "so the sight edge still reads" (decisions, 2026-12-12).

Code: src/client/minimap.ts, src/client/settingsSheet.ts (sizeMinimap, showPlace), src/client/cameraControls.ts.

## 7.15 Status buttons, badges, chips and toasts

Top bar, right side, left to right:
- View picker: a dropdown of City, Testing ground and Animation lab, showing the view now open (src/client/viewPicker.ts). Picking City leaves the testing ground (a new city with the saved seed, as Leave does) or closes the lab; picking Testing ground opens it (closing the lab first); picking Animation lab opens the lab over whichever is behind it. The lab draws the same picker in its own bar, since it covers the top bar. After a pick the keys go back to the view.
- ⏺ Rec, beside the view picker: saves the last 10 seconds (**hard-coded** `KEEP_SECONDS`, src/client/motionRecorder.ts) of every figure drawn as a stick figure (Animated figures on; not the fallen) to a file, `greybox-motion-<date>-<time>.json.gz` (plain `.json` where the browser can't gzip, and on the claude.ai page, which saves it through the page host's file saving after you confirm; some Android apps can't save files there, and say so). Each frame keeps every figure's joints, its legs as solved (where each ankle was sent and where it got), each foot from the walker (where it is, where it is coming down, in the air or not) and the floor under each foot, with the frame's time step and the sim tick drawn; the file also holds the animation lab's settings and the replay (as Copy replay), so the play can be run again. Frames are only kept while time runs (not paused). The lab's bar has the same button for its stations. tools/motion.ts reads the file: it lists what went wrong in each figure's motion and when (a leg more than 5 cm short of where its ankle was sent, a planted foot under the floor or more than 14 cm over it, a foot coming down planned off the floor, a swinging foot more than 55 cm over the floor, a planted leg folded with its ankle under 45 cm from its hip (until 2026-12-19: hips under 55 cm over the higher foot, which read every running stride down a flight as sunk), hips moving up or down faster than 3 m/s, a joint moving faster than 14 m/s) and draws one figure frame by frame from its side (`--sheet`). Why (2026-12-19): Chris, "is there a way to capture the browser's play? As a video or something that could be analyzed slowly, because I'm wondering if you are able to also see the glitched motion", then "I'd like to have a record button ... that saves the last 10 seconds". The same checks run on every build over recorded walks and runs up and down a public stair, a run turning sharply at its foot, a run down a wall stair that wraps round its building turning off its foot and back up, round a city and through the lab, each with a limit on how long a fault may last (test/motionAudit.test.ts), so a change that makes the motion worse anywhere fails the build.
- Zone button: shown while any living agent stands inside a guarded zone whose squad still has a living member. Reads KEEP OUT (outer ring), WARNING (inner ring) or TOO CLOSE (core), the deepest level any agent is at, with redder fills. Tap jumps to the zone. Toasts when an agent steps into an outer ring from outside ("An agent is inside a guarded zone (red rings) ...") and on reaching the core ("Too close: the defenders attack on sight, Covert or not."). The zone code's comment says "on foot", but the check does not exclude agents in cars.
- AWARE button: hidden while no living squad (gang or police) has any awareness of the agents. Otherwise it shows the most alarmed squad (highest level, then highest meter): SUSPICIOUS (meter above 0 but below the "knows you" level), with an amber fill showing the meter; KNOWN Ns (meter at or above the "knows you" level, squad not on alert) with the seconds until Covert agents can pass it again, in orange; HUNTED (known and the squad is on alert), in red. A police squad adds "POLICE " in front. Toast the first time it turns SUSPICIOUS (gang or police wording). Tap jumps to the squad's nearest member that the player can see (nearest to the first living agent). Meter rules are in the awareness chapter.
- WANTED button: shown while police are on and either an agent is wanted or the wanted level is above 0. Shows four stars (filled to the level) and the longest time left on any agent's wanted timer in seconds, or "cooling" when no agent is wanted but stars remain. It flashes red and blue while any living officer is targeting any living agent, wanted or not (2026-12-16). Tap jumps to the nearest officer the player can see. Toasts when the level rises to 2, 3 or 4. Each wanted agent's chip gets a blue outline.
- ! N: count of events the player knows about (seen or heard); red when above 0. Tap or J jumps to the newest.
- ↩ Back, Squad, ? (controls sheet), ⚙ (Settings).

Top bar, left: pause, speeds, mute and volume (7.18), the clock.

Agent numbers float over each agent: blue when selected, at least 2.6 m above the agent and above the tallest building or deck within 32 m (coarse 8 m cells), eased over about 2.5 s, held at the top edge if they would leave the screen, with a faint line down to the agent. Agents off screen, and known events away from the view, show as edge arrows (the agent's number, or ! for seen and ? for heard-only events, in red); tapping one jumps there.

Squad chips: the agent's number with the short name of the gun in hand (or RLD while reloading, in amber), a health strip coloured from green to red, struck through when down; the tooltip lists each gun with rounds left. Blue outline when wanted.

Toasts appear one at a time at the top centre; a new one replaces the current one; most last 2.2 s. Besides those named elsewhere in this chapter, the frame loop shows:
- "<Event> spotted/heard. Press J or tap ! to jump there." once per newly known event (an event first heard and later seen toasts again as spotted).
- "Agent N picked up the <gun>" when an agent's carried list grows.
- "Sirens: police arriving" when a new police squad comes onto the map.
- "Agent N is down" (with the down cue), "Officer down" and "Hostile down. N left." / "All hostiles down" (the last two only where the player can see it; N counts every living gang member in the city).
- "Word is out: N more gang(s) know(s) your faces." when gang word spreads.
- Wanted level 2, 3, 4 messages; awareness and zone messages; contact messages (7.13).
- On start: "Tap ? for controls. Your four agents are selected." (the word "four" is fixed text).

Why: zone button and rings: decisions, 2026-12-13, Guarded zones as levels by distance. Agent numbers: "Agent numbers float at a steady height (tallest building or deck within 32 tiles, coarse 8-tile cells, eased over ~2.5 s; at least 2.6 m over the agent) with a faint line down" (decisions, 2026-12-14).

Code: src/client/status.ts (toast, updateWanted, updateAware, updateZone, nearestAware, nearestOfficer, knownIncidents, jumpToAlert), src/client/loop.ts (runFrame toasts, chips), src/client/overlays.ts (drawOverlays), src/sim/awareness.ts (awareness), src/sim/mission.ts (zoneAlarm).

### Corner folds

Each screen corner's cluster of controls has a fold button at its outer end, a dashed square with a corner arrow (src/client/corners.ts):
- Top left, first in the top bar: folds the pause, speed, sound and clock row, the mission objective, the testing ground panel and the stats readout.
- Top right, last in the top bar: folds the status buttons (zone, AWARE, WANTED, !), ↩ Back, Squad, ? and ⚙. The view picker and the minimap with its place name stay (Chris, 2026-12-15: "the drop-down view selector ... should not be part of the collapsible control cluster. Neither should the minimap.").
- Bottom left, at the left of the camera pad: folds the camera puck, zoom and view buttons and the saved views.
- Bottom right, at the right of the bottom row: folds every orders row and the squad chips.

A tap folds the corner, leaving only its button (now solid, its arrow turned outward); another tap brings the controls back. Which corners are folded is saved with the settings, so they stay folded on the next visit. Keys, mouse and touch on the view work the same while folded; only the buttons are hidden. While the top-right corner is folded, its button turns orange whenever one of its status buttons (zone, AWARE, WANTED) is showing or the alert count is red, so that news isn't missed.

Why (decisions.md, 2026-12-15 "Corner folds"): Chris: "the view is so cluttered on a mobile device that I almost can't see the screen or interact because of all the buttons and controls ... each quadrant, the four corners have buttons that expand and collapse all of the controls clustered in that corner".

Code: src/client/corners.ts; src/client/index.html (the fold buttons and the fold-tl, fold-tr, fold-bl, fold-br styles).

## 7.16 Loot panel (Pick up)

Opened by tapping guns on the ground, or the body they lie by, with or without agents selected (7.10). Refused with "Nobody free to pick these up" when no candidate agent exists.

Which guns are listed: the spot is the dead unit nearest the tap within 1.6 m that has shown guns by it; failing that, the shown gun nearest the tap within 1.2 m. Every shown gun within 1.5 m of that spot is listed (**hard-coded** `SPOT_RADIUS`, src/client/lootPanel.ts). A gun is shown where the ground is shown by the fog mode.

Who may fetch: the selected agents who are alive and on foot, or every living agent on foot if none is selected.

Who gets which gun (src/client/lootPanel.ts, planPickups):
1. Take the guns heaviest first (ties by drop id).
2. For each, consider every candidate who would still have room once the guns already given out are counted: not already carrying (or planned to carry) that kind, fewer than 4 guns (**fixed** `CARRY_MAX` 4, themes/starter/content/combat.ts), and the weight within the agent's capacity.
3. Give it to the candidate with the best score: 100 if the gun fills a range band the agent has nothing in (short under 13 m range, long over 25 m, else medium), plus 10 x (aim - 3) for a long gun or 10 x (3 - aim) for a short gun, minus 20 x (load after taking it / capacity), minus distance in metres / 10. An agent without a build counts aim as 3.
4. Guns nobody can take are left out.

The list: one row per gun, "<Gun>: N rounds, X kg (agent N)", or greyed with "all have one", "already has one", "no free slot" or "too heavy". The line above says how many agents it chooses from. Pick up all reads "Pick up all that fit (N)" when not all fit, and is disabled when none does.

Sending: tapping a row sends that one gun's fetcher; Pick up all plans the whole spot. Each agent gets one loot command with its guns in list order; it fetches them in turn (see the loadout chapter). The sheet closes; toast "Agent N fetching the <gun>" or "Fetching N weapons, M agents".

Why: "Drops remember the body they fell from ... A loot command gives the nearest listed agent the first gun as its fetch and the rest as Unit.loot ... With nobody selected, a tap on a body still opens the list and the nearest living agent goes" (decisions, 2026-12-13, Pick-up list). The scoring order: "Suits best means: fills a range the agent has no gun for, then long guns to good shots, then the lightest load" (README).

Code: src/client/lootPanel.ts.

## 7.17 Squad sheet

Opened with the Squad button (or from the result sheet). It edits `settings.squad`, which takes effect only in the next city.

- One card per squad member (4 by default, one of each build: Scout, Gunner, Marksman, Heavy). The sheet cannot add or remove members.
- Each card: "Agent N: <build>", a one-line description, a build picker, the five stats as 1-to-5 pips (Aim, Speed, Sight, Toughness, Strength), and a button per weapon.
- Changing the build resets that agent's kit to the build's own.
- Weapon buttons: tap to pack or drop. The first packed is in hand (marked ✋). A weapon cannot be packed if the agent already has 4, or if its weight would pass the build's capacity. An agent may be left with nothing.
- Weight line: "X / Y kg", in amber with ", slowed" when the load is over half the capacity (**fixed** `STAT_EFFECT.loadFree` 50, themes/starter/content/agents.ts).
- "Restart this city with this squad": rebuilds the current seed with all current settings and unpauses (toast "Squad ready"). "Default squad" restores one of each build.
- When a city is built, each member's kit is checked again in order: unknown, duplicate, fifth or over-capacity weapons are dropped (src/sim/loadout.ts, fitKit).

Build stats and their effects are in the agents chapter.

Code: src/client/squadSheet.ts, src/client/sheets.ts (squadApplyBtn, squadResetBtn), src/client/settings.ts (defaultSquad).

## 7.18 Sound and colours

All sound is generated in the browser (Web Audio, no files). Browsers allow sound only after the page has been touched, so the first press or key unlocks it.

On/off and volume:
- **setting** "Settings > Sound ..." (`settings.sound`, default on) and "Settings > Volume" (`settings.volume`, default 70, 0 to 100).
- The top bar's mute button (🔊 / 🔇) toggles `settings.sound`; it shows muted when sound is off or volume is 0. The top bar's volume slider (step 5; hidden under 480 px wide) and the Settings slider set the same value; raising the volume while sound is off turns it on. All three stay in step. Volume is the master gain (0 to 1).

Listening: from the point the camera looks at, turned with the camera. A sound at distance d that carries R metres plays at (1 - d/R)^2 of its loudness (silent at or past R), panned left or right by its direction relative to the view's right, with full pan reached at 15 m. Sounds at places the squad cannot see right now are muffled: 60% loudness through a 650 Hz low-pass filter (sirens: lower gain and a 600 Hz filter). With fog off nothing is muffled.

| Sound | Trigger | Carries |
|---|---|---|
| Gunshot, by weapon (pistol, SMG, long rifle, shotgun, machine pistol) | every shot fired | 70 m |
| Explosion | an Explosion event | 130 m |
| Crash (noise and metal clang) | a "Hit by a car" event | 45 m |
| Car alarm (two notes back and forth for about 2.4 s) | an Alarm event | 55 m |
| Rush of flame | a Car fire event | 50 m |
| Siren | each police car, fire engine or ambulance driving with a crew to deliver, while not paused | 90 m |
| Contact cue: two rising square beeps | a new fight (7.13) | everywhere |
| Down cue: three falling tones | an agent goes down | everywhere |

Sirens differ by vehicle: police a wail over 4 s, fire engine a slow wail over 6 s, ambulance hi-lo every 0.6 s; each vehicle starts its cycle at its own point.

Rules and limits:
- Gunfire and Police siren events make no sound of their own (gunshots come from the shots themselves, sirens from vehicles). So the random city Gunfire event, and the Settings test events Gunfire and Police siren, are silent.
- Events already more than 10 ticks old when first noticed (for example when a city is loaded) make no sound.
- At most 32 sounds at once count against new gunshots (**hard-coded** `MAX_VOICES`, src/client/sound.ts); other kinds are not limited.
- All reaches, the gunshot voices, siren pitches and cycles, the car alarm's notes, the crash's clang and the two cues are **fixed** (`SOUND_REACH`, `SHOT_VOICES`, `SIRENS`, `ALARM`, `CLANG`, `CUES`, themes/starter/look/sound.ts); how each sound is built from them (noise bursts, filters, envelopes) is engine code.

Why: "Sound is generated with Web Audio, no files (placeholders that draw attention). Listener is the camera target, panned as on screen, muffled out of the squad's sight. Sirens on police/fire/ambulance cars while bringing crews. A two-beep cue when a fight starts replaces the pause by default" (decisions, 2026-12-13). Mute and slider: "both mirror Settings > Sound and Volume, and raising the volume while muted turns sound back on" (completed.md, 2026-12-14).

Code: src/client/sound.ts (Sound), themes/starter/look/sound.ts, src/client/loop.ts (playSounds), src/client/settingsSheet.ts (setVolume, showSound), src/client/stage.ts (setupStage).

### Colours

What the world looks like is the theme's, in themes/starter/look/ (all **fixed**; the engine keeps only its own interface colours: the selection accent, routes, rings, marks, the minimap and the animation lab):

- People (`PEOPLE_COLOURS`, people.ts): agents grey, white and glowing blue when selected, dark grey when down; gang members red, brighter when alerted, rooftop lookouts orange so a sniper on a roof stands out; police blue, lighter when alerted; civilians grey, fire crews red, paramedics white, and a body a paramedic has tended shows a pale sheet.
- Cars and trains (`CAR_COLOURS`, `TRAIN_COLOURS`, vehicles.ts): ordinary cars in six muted paints with dark roofs, so agents and enemies stand out; police blue with a white roof, gang purple, fire engines red with a white roof, ambulances white with a red roof, the squad's car light blue; wrecks near black; a burning car flickers between two oranges. Carriages are a painted or plain cream, tinted by who is aboard; the raised decks are a part see-through grey.
- The city (`CITY_COLOURS`, city.ts): buildings tinted a little by district, shipping containers painted, landmarks a little brighter and cooler; in parks, water blue, hedges and trees green; low cover warm, climbable buildings cool; a building out of sight at half brightness and a little bluer; stairs blue-grey; the ground grid grey.
- Lighting (`LIGHTING`, lighting.ts, 7.5), tracers, muzzle flashes, hit marks (`TRACERS`, `TRACER_COLOURS`, `MUZZLE_FLASH`, `HIT_MARKS`, effects.ts), explosives and blasts (`EXPLOSIVE_COLOURS`, `BLAST_COLOURS`, effects.ts; chapter 3).

Why (decisions.md, 2026-12-17 "Look and sound in the theme"): Chris, "Then, from there, let's get the rest of the partitioning of the theme work done": the look and sound are part of the non-commercial theme, not the open engine.

Code: themes/starter/look/ (city.ts, effects.ts, lighting.ts, people.ts, sound.ts, vehicles.ts), read by src/client/view/units.ts, cars.ts, transit.ts, buildings.ts, ground.ts, stairs.ts, lighting.ts, tracerFx.ts, shots.ts, grenades.ts and src/client/sound.ts.

## 7.19 Mismatches and unclear points

Between the code and the in-game help (src/client/index.html) and the decision log:

- Camera tilt range. An early decision (2026-12-12, Camera) gives pitch 24° to 89°; the code is 12° to 89°, matching the later decision (2026-12-12, Mouse).
- Unclear from the code: `VEHICLE.hp` (Tuning > Traffic > Damage > "Car strength") says "next city for parked cars" in its help text but is not flagged as a next-city row, so it gets no "(next city)" label.
