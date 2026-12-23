# Completed

- 2026-12-17: Tripwire mines: press on the wall and drag out to stretch the drawn laser line, 0.5 to 8 m; the laser shows the true trip length and blinks on when live.
- 2026-12-17: Tripwire mines no longer go off for your own agents (TRIP.anyone defaults to 0).
- 2026-12-17: Engine/theme split phase 6, batch 7 (chapters 1 and 7, world and play): mission picks, first incident, stop-turn ease and aim colours into the theme; stream salts and the client's controls and budgets named as engine. Phase 6 done apart from map-generator recipes (phase 8 question). Plays the same.
- 2026-12-17: Engine/theme split phase 6, batch 6 (chapter 6, city): civilian and traffic habits into the theme as CIV_HABITS and TRAFFIC_HABITS; search tries named as engine. Plays the same.
- 2026-12-17: Engine/theme split phase 6, batch 5 (chapter 5, police): police habits into the theme as POLICE_HABITS; search tries and look rate named as engine. Plays the same.
- 2026-12-17: Engine/theme split phase 6, batch 4 (chapter 4, gangs): gang habits into the theme as GANG_HABITS; search tries and cadences named as engine. Plays the same.
- 2026-12-17: Engine/theme split phase 6, batch 3 (chapter 2, agents): squad size, formation spacing, arrive-together pace, turning look-ahead, location-order radii and rings, cover spot spacing, loot hand-out weights and dropped-gun drawing into the theme; path budgets, stuck detection and staggered checks named as engine. Plays the same.
- 2026-12-17: Engine/theme split phase 6, batch 2 (chapter 3, combat): 18 unnamed design numbers named and moved into the theme (threat scoring, hit chance limits, miss scatter, gun-noise merging, dropped guns, grenade roll, carriage box, take-cover spacing, drawn throw arc); 5 left in the engine as bookkeeping and tagged engine. Plays the same.
- 2026-12-17: Engine/theme split phase 6, batch 1: 40 named sim design constants (city planning, lots, raised transit and timetable, body sizes and speeds, sight, hit floor, mission numbers and others) moved under the same names into themes/starter/content (new world.ts); rules marks now fixed. Plays the same.
- 2026-12-17: Engine/theme split phase 7: the rules book moved from docs/rules/ to themes/starter/rules/ (CC BY-NC 4.0, its own LICENSE.md); tools, tests, README and COMMERCIAL.md follow.
- 2026-12-17: Engine/theme split phase 5: look and sound (city, people, car and train colours, lighting, tracer and effect colours, sound voices and pitches) moved to themes/starter/look/; rules 7.18 Colours. Looks and sounds the same.
- 2026-12-17: Engine/theme split phase 4: animation data (lab weights, body shapes, grenade throw and bounce, throw keyframes, guns in the hand) moved to themes/starter/animation/; engine builds its defaults from it. Plays the same.
- 2026-12-17: Tripwire mines (Chris): Trip button or Shift+J, tap a wall face; the agent fixes it there, it goes live 2 s later once the line is clear, and the first person on foot within 0.25 m of its 2 m line sets it off (agents too, TRIP.anyone). Faint red laser fading over 2.5 m. TRIP tunables, rules ch. 3 and 7, test/tripwire.test.ts.
- 2026-12-17: Grenade colours (Chris): frag olive drab, smoke grey, flashbang blue, sticky bomb yellow, timed charge red, remote charge orange; the white material fixes grenades drawing near black.
- 2026-12-17: Throw line replaces the reach rings: dashed line from the thrower to a ring under the pointer that stops at the kind's range (mouse hover, or finger down on touch). Rules ch. 3 and 7, test/throwAim.test.ts.
- 2026-12-16: Reach ring: while a grenade or sticky bomb is armed, a ring round each selected agent who can throw it, at that kind's range. Rules ch. 3 and 7, test/throwReach.test.ts.
- 2026-12-16: Throw range per item: frag 22 m, flashbang 26 m, smoke 18 m, sticky bomb 15 m (GRENADE/FLASH/SMOKE/STICKY.range, tunable), ranked by weight. Rules ch. 3, tests.
- 2026-12-16: About-turns in play: sharp corners (past TURNS.pivotOver) and new orders back the way a unit was going brake, stand to turn (0.75 s pivot from a run, 0.9 s step round from a walk; TURNS.pivotAbove, pivotTicks, stepRoundTicks), then set off; live figures play the lab's pivot or stop turn. Rules ch. 2 and 7, test/aboutTurn.test.ts.
- 2026-12-15: Short throws with nothing to clear are tossed underhand (low arc; lab alternates overhand and underhand).
- 2026-12-15: Agents lean out from behind a corner to throw round it (exposed through the windup).
- 2026-12-15: Aiming a grenade or sticky bomb stops at walls and cars under the pointer; press and
  drag sets a timed charge's timer (3 to 60 s, red ring); rules ch. 3 and 7, tests.
- 2026-12-15: Grenades bank off walls in flight (round corners at a slant) and bounce off walls,
  cars and people's feet as they roll; drawn along the sim's path; rules ch. 3, tests.
- 2026-12-15: Sticky bombs stick to the wall clicked; planters walk back after setting a charge;
  own charge blasts drawn out of sight; walk/run button (Shift+K) and double-click to run;
  Chris's body shape settings as lab defaults.
- 2026-12-15: Shuttle pivot starts as the runner decides to stop (Catch from), side lean when half
  turned; walkers stop and step round (Pivot above, Top speed); the triangle's 150° corner pivots.
- 2026-12-15: Sticky bombs, timed charges and remote charges: sim rules, buttons and keys
  (Shift+Z/B/N, Detonate Shift+M), drawing, tunables under Weapons, rules ch. 3 and 7, tests.
- 2026-12-15: Shuttle turn redone as a catch and a turn (Step out setting); Chris's corner,
  shuttle and body-shape tuning set as lab defaults.
- 2026-12-15: Lab Grenade station (bounce energy kept, speed kept per bounce, rolling slow-down,
  throw speed and angle); game grenades bounce with the same settings. Top-right fold keeps
  the view picker and minimap. animation-test branch removed locally (all in main).
- 2026-12-15: Bringing a gun to bear: guns carried put away, at low ready or up by stance
  and alert; timed draw and raise, a per-gun swing onto target, no shot until on target;
  figures show the carries. Rules ch. 2 and 3, tunables under Everyone > Aiming and Weapons.
- 2026-12-15: Corner folds: a button in each screen corner folds that corner's controls
  away and back, saved in the settings; the folded top-right button turns orange on news.
- 2026-12-15: Game fire rates follow the lab: shots a minute per gun with sub-tick carry;
  hits in hundredths of a hit point, SMG and machine pistol damage cut, tunable climb;
  muzzle climb for the SMG and machine pistol, suppression per second kept. Rules ch. 3 and 7.
- 2026-12-15: Animation lab Corners (triangle run, tunable rounding, outside
  foot planted wider), Shuttle run (accelerate, brake, pivot, push off) and
  Body shape (standing figure with lengths and diameters per section).
- 2026-12-15: Flashbangs (Flash, Shift+V): agents carry 2; they go off 1.5 s
  after stopping and daze everyone within 9 m with a clear line for up to 4 s
  (no aim, no throw, pinned; white mark, white flash). Every grenade now
  bounces and rolls on up to 20% of the throw before it lands
  (test/grenades.test.ts, 17 tests).
- 2026-12-15: Grenades and smoke: agents carry 2 frags and 2 smoke grenades
  (Frag Shift+X, Smoke Shift+C), about a third of gang members a frag they lob at agents
  they just lost sight of; frags arc over low cover, hurt within 5 m unless
  shielded, rattle within 9 m and send people running clear; smoke blocks
  sight and fire for 22 s; drawn arcs, blasts and clouds; Restock grenades
  in the testing ground (test/grenades.test.ts, 11 tests).
- 2026-12-14: Animation lab (Settings > Animation lab, or #animlab): five
  stick figures walking, running, on stairs, on a ladder and shooting then
  reloading, with sliders for springs, joint limits and gait
  (test/animLab.test.ts).
- 2026-12-14: Remembered Covert agents aren't shot at beyond recognition range;
  gangs hunting a noise and police at a scene see only 60% as far; police hold
  fire some of the time near bystanders, gangs don't (test/distraction.test.ts).
- 2026-12-14: Gangs forget faces 45 s after first recognising the agents or
  last being shot at; Covert agents they (or police) remember are recognised
  only within half the usual range, and Covert no longer speeds forgetting
  (test/policeRecognition.test.ts, gang recognition).
- 2026-12-14: Rules reference in docs/rules (chapters 1-7 by mechanic, 8 a
  generated index of every tunable, 9 open points found while writing it).
  test/rulesDocs.test.ts fails if the index is stale or a tunable is named in
  no chapter. Regenerate with `node tools/rules-index.ts`.
- 2026-12-14: Agents fight police only while wanted or when an officer is going
  after them; police recognition wears off 45 s after they came to know the
  agents (by sight while wanted, or by suspicion) once the wanted level is 0
  (test/policeRecognition.test.ts).
- 2026-12-14: Stances Covert, Engage, Pursue, and going back to the post (Chris:
  agents under fire strayed far from where he put them). See decisions. New
  test/stances.test.ts covers Engage's leash, Pursue closing to effective
  range, the walk back, and Covert holding fire and ground under fire. Tuning
  has each stance's leash, the walk-back timing and each gun's best range.
- 2026-12-14: Mute button and volume slider beside the speed buttons (the
  slider hides on narrow phones); both mirror Settings > Sound and Volume, and
  raising the volume while muted turns sound back on. Sim stats panel got a dark
  see-through backing so it reads over light buildings (Chris). Smoke covers
  the quick sound controls and skips the mute button in its click-everything pass.

- 2026-12-14: Focus and follow centre agents at their real height (Chris: on a
  roof they showed near the top of a tilted view). The rig still orbits a
  ground point; `CameraRig.groundBehind` aims at the ground behind the raised
  point, `height / tan(pitch)` further from the camera. Height is the agent's
  floor (roof, walkway, stair) or the train floor for riders, plus half a
  figure. Camera test checks it at three tilts.
- 2026-12-14: Group pick-up and joining an occupied car (Chris). The pick-up
  list considers every selected agent on foot (every agent if none selected):
  each gun goes to the agent with room it suits best (fills a range band the
  agent lacks, then long guns to good aim and shotguns to poor aim, then
  lightest load, then nearest); Pick up all shares the spot out, heaviest guns
  placed first, one loot command per agent. Rows say which agent takes each.
  Tapping a squad car whose riders are picked, with agents on foot selected,
  sends those agents in instead of selecting the riders. Smoke covers both.
- 2026-12-14: Pick-up list is tap-to-take (Chris chose it over tick boxes).
  Tapping guns or a body lists every shown gun within 1.5 m of that spot, even
  one; tapping a row sends the nearest (selected) agent for it; Pick up all at
  the top sends one agent for everything that fits, and says how many when not
  all fit. `bodyLoot` became `lootAtSpot`. Smoke covers one tap and all.
- 2026-12-14: Dropped weapons show on the ground again (Chris: "absolutely").
  The old drawing code had never been called since the first commit, so they
  were only ever visible through bodies and the loot panel. New view part
  `src/client/view/drops.ts`; drawing, tapping and the loot panel share one
  rule, `dropShown` in `visibility.ts`. A body on a roof leaves its guns on the
  roof. Smoke checks the guns by a body are drawn.
- 2026-12-14: Refactor Chris asked for: `world.ts` split into 21 sim files by
  system; `main.ts` and `scene.ts` split (client parts and `src/client/view/`);
  map split into 6 files and cars into 3; nothing over about 490 lines. One
  visibility rule for every actor (`src/client/visibility.ts`). About 1,500
  vague or one-letter names renamed with the TypeScript rename service, plus
  property renames (Transit road/height, Vehicle heading, camera rig
  target/current, path heap fields). Every source and test file opens with a
  comment on what it is for. Car smoke test now picks the car furthest from
  any gunman, since a car in the crossfire could catch fire first.
- 2026-12-13: Balance tooling: shared harness `tools/balance-lib.ts`; the
  report gains a busy-city section (arrivals, EMS, traffic: win%, peak stars,
  officers down, bystanders hurt, EMS calls) and a busy-city mission, plus
  `--preset`, `--tuning file.json` and a name filter. `test/balance.test.ts`
  runs on every check: bands for 4v1, 4v2, 2v1, escalation in the busy city,
  tuning reaching the fights, Forgiving beating Hard. Tune behaviour presets
  (Built-in, Forgiving, Hard; `PRESETS`, `applyPreset`). Smoke check.
- 2026-12-13: Subgroups: four (`src/client/groups.ts` colours, none amber so
  holds stay distinct); G buttons by the squad chips (tap selects, double tap
  looks); Alt+1-4 select, Alt+Shift+1-4 assign, Alt+Shift+0 clear; coloured
  rings under agents and minimap outlines. Smoke check.
- 2026-12-13: Crowds (CROWD table, `src/content/crowd.ts`): each civilian has
  their own pace (hashed from id, no RNG), errands to sidewalk tiles 15-45
  tiles off or short strolls, varied pauses; bodies, burning cars and wrecks
  (`Vehicle.wreckAt`) draw up to 7 onlookers in a ring facing the sight
  (`Unit.gawk`, `gawkAt`), covered bodies fewer; fear and police cordons clear
  them. Skirmish stealth test now runs without random events. 4 tests.
- 2026-12-13: Emergency services (EMS table, `ems` option, `w.calls`): a fire
  engine (role 3) comes for a burning car and its crew sprays it out before it
  blows (wreck, no blast); an ambulance (role 4) comes once people are down and
  paramedics treat hurt civilians/officers to full and cover the dead
  (`Unit.tended`). Crews wait while there's gunfire nearby, then drive off.
  Crew are civilians with `Unit.job`; dead civilians now lie down. 5 tests.
- 2026-12-13: Cars: damage (strays, Fire here, blasts, crashes), burning,
  bail-out, explosions with chain damage, wrecks; run-overs by stance
  (`Stance.runOver`); drive-by from passengers; riders shielded by the car;
  police and gang backup arrive by car (`arrivals` option, GANG_BACKUP); car
  colours for police/gang/burning/wreck; tuning entries. 10 tests.
- 2026-12-13: Wanted level (0-4 stars, POLICE_HEAT): points for hits and kills,
  bigger/armed/armoured squads and timed reinforcements from 2 stars, drain
  when quiet; HUD stars and toasts. Gangs pass word (GANG_WORD): nearby squads
  recognise the agents, close ones join a hunt. Tuning entries. 8 tests.
- 2026-12-13: Pick-up list: tap a body to tick which guns to take; the
  nearest agent fetches them in turn (`loot` command, `Unit.loot`, `Drop.from`);
  auto pick-up setting. 6 tests, smoke check.
- 2026-12-13: Guarded zones: the target's compound and gang hideouts escalate
  in three levels; red rings in the scene and minimap; zone button; escalation
  factors in Tune behaviour; hideouts setting. 5 tests.
- 2026-12-13: Hold and hold points (Hold/Release button, Shift+H, ⏸ pt,
  Ctrl/Cmd+Shift+click); minimap turns with the camera (setting); a long
  facing drag sets formation width. 5 hold tests, smoke check.
- 2026-12-13: Tune behaviour panel (Settings > Tune behaviour): every behaviour
  number in tabs by actor and groups by behaviour, live edits, per-row and
  per-tab reset, copy and paste as text, saved in localStorage, recorded in
  replays. Gang search time, close-notice distance and patrol pace moved into
  content (GANG, PACE). 3 unit tests and a smoke check.
- 2026-12-13: Stealth and awareness: per-gang meter (src/content/combat.ts
  AWARE); Covert agents pass unless a gang is watchful or knows them; suspicion,
  investigate, cool-off; noises alert without identifying; HUD button and marks;
  contact pause ignores unaware gangs while the squad is Covert; 7 tests.
- 2026-12-13: Vehicles v1: curb parking (crossings kept clear), traffic that
  keeps its lane, stops for people and flees gunfire, agents board, drive by
  road and exit; client draws cars, tap a car to get in, Exit car button and I
  key, Traffic setting; 7 sim tests and smoke checks.
- 2026-12-13: Fixed location orders seeming stuck (contact pause re-firing);
  pause once per fight with a Paused bar; press-and-drag sets ring size.
- 2026-12-13: Visibility, pacing and location orders (Chris's play notes):
  see-through buildings between camera and agents or a nearby fight, pause or
  slow on first contact, enemy reaction delay, and Fire here / Guard / Patrol
  orders with rings and a Y key. 6 sim tests, camera test, smoke checks (77).
- 2026-12-13: SMGs get a job: suppression (shots rattle aim, pin enemies who
  stop pushing, violet mark in the client), gangs and lookouts moved to a new
  machine pistol, SMG buffed (11 dmg, 75 acc, falloff 12). SMG squads 3% -> 47%
  open and 30% close, no loadout wins both. 2 sim tests (70 tests).
- 2026-12-13: Agent builds and loadouts (M4 first slice): five stats per agent,
  four 15-point builds (scout, gunner, marksman, heavy), weapon weight against
  strength with a slowdown past half load, squad sheet to pick builds and kits,
  rifle close-range penalty and slower fire, shotgun reach 11 m, group attacks
  paced to the slowest agent, loadout rows in the balance harness. 6 sim tests
  and a smoke check (68 tests).
- 2026-12-13: Softened lookouts: every other squad, SMG, -15 aim, no height
  spotting bonus until alerted. 4v1 75%, 4v2 45%, mission unchanged at 40%.
- 2026-12-13: Enemies on roofs: rooftop lookouts (a rifleman per hostile group on
  a nearby roof, orange, hold their post, spot further, warn the squad),
  hostiles and police climb after agents on roofs, Settings toggle, balance
  rows. 3 sim tests and a smoke check (62 tests).
- 2026-12-13: Rooftops (M3 first slice): accessible roofs with stair landings,
  two-plane pathing, units carry a layer, sloped sight lines and wider view from
  roofs, high-ground accuracy, range and cover rules; client draws stairs,
  tints roofs, lifts units, bars, paths and previews, and taps land on roof
  tops. 4 sim tests and a smoke check (59 tests).
- 2026-12-13: First mission (eliminate and extract): guarded target posted far
  from the start, extraction on the start side; gold target ring and minimap diamond,
  green extraction ring and beacon, objective bar (tap or M jumps there),
  briefing toast, win/lose result screen with play again / new city. Mission
  scenarios in `npm run balance`. 5 sim tests and smoke checks (55 tests).
- 2026-12-13: Police crowd control: officers on a quiet scene move bystanders
  back behind a 16 m cordon, shown as a faint blue ring; 50 tests.
- 2026-12-13: WANTED button and chip outline; subgroups (none / 1 / 2 toggle
  beside each chip, selecting one member selects the subgroup, U assigns).
- 2026-12-13: Police: reported trouble brings squads of three after 18 s from
  a street out of sight, with a siren; they hunt anyone seen shooting (and
  the wanted fight back), look round, then leave the map; attack orders work
  on officers; Settings toggle; balance harness police scenarios; 49 tests.
- 2026-12-13: Balance harness (`npm run balance`): scripted skirmishes over
  many seeds, prints win rate, survivors, time and hit rates per scenario.
- 2026-12-12: Ammo and hit markers: per-gun magazines and reload times as
  data, reload when empty, draw a loaded spare instead, top up out of a fight,
  rounds kept on drops; ammo strip under agent health, RLD on chips, X hit
  markers; 45 tests.
- 2026-12-12: Loot: weapon drops on death, pickup by walking over or a tap
  order, carry up to four, best-gun-for-range swapping (8-tick swap); shotgun
  cooldown 22 to 18 so it wins up close; 41 tests.
- 2026-12-12: Cover. Low obstacles (crates, cars, plaza walls, new sidewalk
  furniture) block walking but not sight or fire and give half cover; walls and
  building corners give full cover, with a one-tile lean so units can fight
  round corners. Units in a fight step into cover within 4 m. Client: warm tint
  on low obstacles, cover mark by health bars, cover-tinted move previews.
  38 tests.

- 2026-12-12: Sideways scroll (trackpad swipe or tilt wheel) rotates the camera;
  hostile squads now patrol continuously, road to road 20-60 m apart, with short
  pauses (Chris couldn't reach them before). 34 tests.

- 2026-12-12: M2 first slice, the skirmish: weapons, unit types and stances as
  content data (`src/content/combat.ts`); health, line of fire, hit chance with
  distance and movement; hostile squads that patrol, spot (stance-dependent),
  alert their squad, investigate noise and give up; attack orders; threat-based
  target choice weighted by a tactics rating; gunfire feeds the event system.
  Client: red hostiles shown only in sight, health bars, tracers, muzzle-flash
  lights, fallen units, stance buttons and K, attack by clicking an enemy,
  health on squad chips, Hostiles setting. 33 tests.

- 2026-12-12: Roadmap of ten milestones (`roadmap.md`). M1 first pass: fog of
  war, event kinds as data, minimap blips and radar echoes, crowd reactions,
  test events. 29 tests.

- 2026-12-12: Mouse grab-pan (Space+drag, Ctrl/Cmd+drag) and wheel tilt down to a
  12° side view; Ctrl/Cmd+wheel zooms; setting to put the wheel back on zoom.

- 2026-12-12: Waypoint routes. Shift+click (mouse) or the Route toggle (touch)
  adds waypoints; units flow through them without stopping, re-forming at
  each one, and arrive together at the end. Two sim tests and smoke checks.
- 2026-12-12: Graybox client: Three.js renderer, camera rig, HUD, minimap,
  touch/mouse/keyboard input, single-file build, headless smoke test.
- 2026-12-12: Sim core: procedural city, A* with smoothing, formations with
  wall-aware slots, Hungarian assignment, arrive-together pacing, civilians,
  practice alerts, snapshot/restore, replays, sim CLI, 23 tests.
- 2026-12-12: Feasibility and technology plan (`feasibility-and-tech-plan.md`).
- 2026-12-17 Theme split phase 8: behaviour stays in the engine (Chris); city generation heights and recipes moved to the theme (CITY_HEIGHTS, CITY_RECIPES); rules chapter 1 marks updated.
- 2026-12-17 Real stairs: per-tile floor heights and the 0.8 m step rule; 62% of building stairs are now flights of treads along the wall (drawn with half-steps, posts and a rail), the rest stay ladders; plan for climbing and terrain written.
- 2026-12-17 Ladders and fire escapes: climbed in place at 1 m/s and 2 m/s, no shooting while climbing, drawn on the wall.
- 2026-12-17 Roof bridges: decks from roof to roof across a street at the roofs' heights, sloped where they differ; the two roofs become one layer.
- 2026-12-18 Fire escapes rebuilt: a drop ladder then zigzag flights along the wall, 4 to 5 m wide with platforms to turn on; the figure climbs the ladder and walks the flights; agents can be sent to stand on a platform (tap it) and fight from there.
- 2026-12-18 Roof bridge decks meet the roof edge (deck tile k at near + (far - near)(k - 1/2)/8).
- 2026-12-18 Tripwires plant on a bridge's rails and sides, on the deck's level, and trip only people on that level.
- 2026-12-18 Nearness raises an enemy's threat in the target score (up to 4 times at point blank, from 10 m in), so a close enemy usually comes first, also over an attack order; agents stand and fight an enemy within 4 m instead of walking past (no shoving dance).
- 2026-12-18 Raised quarter: on 192 m cities one corner of 3 by 3 blocks stands 6 m up behind a retaining wall, with ramps on the streets that cross its edge, public stairs along the wall and brush (low cover) in its parks; walking, sight, fire, grenades and drawing all follow the ground.
- 2026-12-18 Public stairs: a landing at the foot, stepped onto only along the run, no corner cutting; treads drawn as half steps, feet kept on them. Lab: Carved stairs and Fire escape loops.
- 2026-12-18 Lean into bends only above 2.2 m/s, full at 3.6 m/s, smooth blend between; walking round corners stays upright (lab and play).
- 2026-12-18 Feet centred on treads and steps from the floor's heights (play and lab Steps course); feet no longer a metre off a flight; steps as long as the Stride setting.
- 2026-12-18 Stairs at the walk or run setting (sim unchanged); a running figure takes two half treads a step.
- 2026-12-19 Record button (game top bar and lab bar): last 10 s of the stick figures to a file; tools/motion.ts finds faults and draws frames.
- 2026-12-19 General motion rules (hip floor line, one reach rule, rise limit, fold limit, signed lean, hinge knees) and a motion audit test.
- 2026-12-19 Sim slows for corners it can't round (stairs, landings); flight treads no longer rounded across buildings; feet plan along the sim's way ahead (routeAhead), never step more than 1 m up or down; motion test covers turns at stair feet.
- 2026-12-19 Proximity mines: a mine set on open ground triggers within a ring (drag to set 0.5 to 4 m); faint shimmering red ring once live.
- 2026-12-20 Taps through see-through buildings; chest twist limit with sidestep and backpedal (sim speed cap); own grenades shown fog or not; Detonate needs a living agent.
- 2026-12-20 Climbers keep a gap and never pass on a ladder; the raised quarter is cut away round the squad.
- 2026-12-20 Bodies leave their grenades, charges and mines as piles in the pick-up list; agents top up to what they set out with.
- 2026-12-20 Squad tactics first cut: advance, fall back and flank by one spot rating with weights; halves take turns; gangs and police choose them.
- 2026-12-20 Lab station Aim while moving: a runner aiming at a post shows the chest twist, sidestep and backpedal by the game's own rule.
- 2026-12-20 Feet never lift ahead of the hips, hips follow the feet down steps; aiming hips turn the short way.
- 2026-12-20 Stair pace cap: 1.5 m/s up, 2 m/s down, in play and the lab (Chris: "Capped").
- 2026-12-20 Building stair flights stood on as drawn (two half steps a tread); feet put on the floor; standing feet don't slide over step edges.
- 2026-12-20 Hit points x10 across the game; damage falls off with distance (farDamage per weapon).
- 2026-12-20 Front-wheel steering for every car: turns about the rear axle, corners in one sweep or in goes, three-point turns in the street, accelerating and braking at real rates (Chris's car physics request).
- 2026-12-22 Agent view as wide as the agent's own 160° cone, drawn as a panorama; tilts to the target it aims at (as the gun does); sizing keeps its shape; each agent's view on and off on its own, several at once (Chris).
- 2026-12-22 Agent view scans mostly down at the street with a glance up at roofs every 9 s; a hit's tracer ends at the chest the gun aims at; test that a roof agent's gun points down at its target (Chris).
- 2026-12-22 Fire here: the gun, the agent view and the tracers aim at the spot (they stayed level when no one was targeted); no glances up with the gun up (Chris, from a recording).
- 2026-12-23 Standing legs fold far less (wall stair 0.68 s to 0.05, fire escape 1.07 to 0.6); setting off mid-swing no longer jumps the foot (Chris: "Let's fix #3").
- 2026-12-23 Squad plans (macros): Take position, Pin and flank, Break contact, Overwatch; a Plans row of buttons, arm then tap a spot (Chris).
