# Ideas

- Hold a squad chip and drag onto the map to send just that agent.
- Edge-of-screen "peek": long-press an off-screen indicator to preview without moving the camera.
- Camera bookmarks with quick slots on touch (swipe the minimap?).
- Auto-tilt lower when zoomed in close, higher when zoomed out (like map apps).
- Formation width by two-finger drag when ordering.
- ~~Waypoint queues~~ done 2026-12-12 (Shift+click, Route toggle on touch).
- Show planned slots and paths while paused before committing (order drafting).
- ~~Subgroups~~ first pass done 2026-12-13. (Chris, 2026-12-12): beside each unit
  button, a toggle that cycles none / 1 / 2. Selecting any unit in a subgroup
  selects the whole subgroup, so e.g. units 1-2 in subgroup 1 and units 3-4 in
  subgroup 2 can work in tandem on two different things. Open: hotkeys per
  subgroup, more than two, how it interacts with formations and box select.
- Crowd reactions (Chris, 2026-12-12): civilians follow paths more naturally and
  react to events. Distant novelty (far-off explosion, sirens, alarm, police
  arriving and giving orders) draws people in out of curiosity. Close, directly
  seen danger (violence, drawn weapons, heavy police presence) makes them wary,
  walk away, or run. Possible model: events emit stimuli (kind, intensity,
  radius, heard vs seen); each civilian holds curiosity and fear values that decay,
  with fear winning at short range or line of sight. Keep it in the deterministic
  sim (integer maths, seeded RNG).
- Richer procedural maps (Chris, 2026-12-12): districts, landmarks, verticality,
  more varied street layouts than the current grid city. Districts, four
  landmarks and market lanes done 2026-12-13. Next: bent or diagonal streets
  (traffic routing off the lattice), districts deciding who lives where (gang
  turf in the market and industry, more police downtown, crowds by district),
  more landmarks (a canal with bridges, an elevated park, a stadium).
- Public demo URL: done 2026-12-13 (GitHub Pages workflow, see decisions).
- Procedural campaigns and objectives (Chris, 2026-12-12): generated mission
  goals, targets and chains of missions on top of the generated maps.
- Ideas batch from Chris, 2026-12-12:
  - Lighting: strong lighting effects for firefights (muzzle flash, explosions).
  - Loot: pick up weapons from fallen opponents.
  - Tech from bodies: found tech can't be used or understood until researched.
    Weapons may be usable at once; enhancements and other tech need research.
  - Vehicles: drivable, and can be hotwired (ties to skills).
  - Verticality: fire escapes, bridges and rooftops, so a sniper can take high
    ground. Needs multi-level navigation (layers and links between them, not
    one flat grid), so plan this into the map and path data early.
  - Fog of war: map unknown or vague until seen and walked through. Vision
    belongs to each player, so in multiplayer the server should send each
    client only what it can see.
  - Squad stance modes: covert, engage, pursue (done 2026-12-14). These change
    how units move and when they engage threats. Later: going prone under fire
    in Engage (Chris).
  - Agent progression: stats improve over time (accuracy, reflexes,
    perception, intelligence, damage resistance, stamina, speed) and skills
    (lockpicking, breaking in, hacking, hotwiring).
- Balance and arsenal (Chris, 2026-12-12):
  - No agent good at everything: trade-offs across skills and weapons (most
    things, not necessarily all).
  - Wide weapon range, not only shooting: knives, swords, riot shields, mines,
    tripwires, surveillance, drones, sniper rifles, machine guns, grenades,
    smoke, flashbangs.
  - Loadout capacity: carried weight slows agents; capacity comes from traits
    like strength and endurance.
  - Balance tooling: the deterministic headless sim can run many scripted
    matchups to check that no loadout or build wins everything.
- Living, destructible map (Chris, 2026-12-12): treat the map as a character
  that reacts to events and changes over time. Lampposts and street clutter
  break; explosions blow out windows and set off car alarms; cars can be
  disabled or explode under fire; doors can be blown in. Notes: destruction is
  sim state (deterministic, replayable). Anything that opens or blocks a route
  must update the nav grid and re-plan affected paths. Alarms and explosions
  should emit the same stimuli the crowd model reacts to.
- Target selection skill (Chris, 2026-12-12): players must be able to point
  agents at specific targets, otherwise they self-select. An intelligence or
  tactics skill decides how well they coordinate and whether they pick the
  highest threat (most firepower) over the nearest one; take out the dangerous
  opponent before the harmless one. First pass shipped with the skirmish: attack
  orders, and a `tactics` rating per unit type that weighs threat against
  distance. Later: per-agent skill that improves with experience, squads
  spreading fire versus focusing it, intel on enemy loadouts feeding the threat
  score, threat from tech (drones, launchers) not just guns.

- **Transit, next steps.** A raised railway and expressway exist (decks,
  pillars, stations, timetable movers, 2026-12-13). Boarding is in (2026-12-13).
  Gangs and police ride, carriages are cover and riders can be shot, and the
  testing ground's short line turns its trains round (all 2026-12-13). Next:
  trains taking damage, expressway cars as cover, ramps joining the
  expressway to the streets so ground cars can use it (below). The testing
  ground has its own line (done 2026-12-13).
- **Commandeering cars (Chris, 2026-12-13, "at some point").** Pull the
  driver out and take the car; if it's locked, shooting at it makes the driver
  either drive off or jump out and run, leaving the car to use. Today agents
  can already take a car from traffic (Enter on a moving car), but traffic
  has no driver to pull out: the car just becomes theirs. Needs a driver that
  gets out as a civilian and runs, a locked chance per car, and a bail-out
  chance when hit.
- **Ramps for cars (was "overpasses", deferred by Chris 2026-12-13, "not yet").** Elevated
  roads that cut through the city, with ramps. Needs cars to have a level
  (vehicle.ts is single-level today): a road layer like the walkway decks,
  lane graph links for ramps, and cars on the overpass skipped by ground
  collisions and run-overs.
- **Difficulty ramp (done 2026-12-13, see decisions).** Still open: scale enemy numbers, weapons and lookouts by mission too, and agent upgrades to answer the later missions.
- **Covert as disguise vs concealed weapons** (Chris, 2026-12-14): a real disguise that fools gangs too, separate from simply showing no weapons.
- **Rendering styles** (Chris, 2026-12-14): target look is cinematic tilt-shift photography. Later, swappable render plugins that change the style drastically, such as cel shading for a cartoon look. Keep the renderer behind a seam so a style is a plugin, not a fork.
- **Hostages, human shields and extraction** (Chris, 2026-12-14): "grabbing hostages or human shields, and extracting both cooperative and uncooperative targets, not just eliminating, but extracting." Needs a carried or escorted unit (slows the carrier, blocks some weapons), a shield that police (and maybe gangs) hesitate to shoot past (police already hold fire near bystanders, POLICE_CROWD), and mission targets that can be taken alive and walked or dragged to extraction.
- **Diversions** (Chris, 2026-12-14): distraction already shrinks sight (AWARE/POLICE_AWARE.distractedPct). Next: things the player sets off to cause one, such as a remote-triggered blast, a crash or a gathered crowd; gangs today react only to loud events, not to crowds or crashes. Tunnel vision could also narrow the arc of view, not only its range.
- **Support assets** (Chris, 2026-12-14): "airstrikes or drone and helicopter support, or even satellite reconnaissance, or satellite direct down strike. From like an energy weapon." Fits as called-in abilities with a cooldown or cost: recon reveals units in an area for a while (vision is already per tile); strikes are delayed area damage at a marked spot, loud (sets off hearing and police like an explosion); drone or helicopter support is an allied unit that orbits a point and fires on enemies it sees.
- **Called extraction** (Chris, 2026-12-14): "being able to request an extraction point such as, dropping an extraction smoke or beacon and depending on the area, it might require only within a certain zone that's not too hot. As far as activity, or buildings a certain height that you have to get on top of, and then potentially having to wait for the arrival and fend off any pursuers until then." Today the mission has a fixed green extraction ring. Needs: a beacon the player places; rules for where it's allowed (no enemies alerted within some radius, or a roof at least some height, depending on the area); a countdown to arrival, during which the squad holds the spot; the pickup only taking agents inside the ring.
- **Procedural animation with IK** (Chris, 2026-12-14): a rigid skeleton with joint limits and "tension curves"; the system plans foot and hand placements and IK poses the body to reach them, for running, holding and shooting, diving into a roll, climbing, plus full or partial ragdoll for blasts and other hits, "instead of having a bunch of different animations" blended to the terrain. Notes from the first look:
  - Presentation only. The sim stays deterministic and integer; the rig reads unit position, facing, stance, target and events and never feeds back. That keeps any physics (ragdoll) free of the determinism rules.
  - IK places limbs; it doesn't move a body like a person. Needs a gait layer that decides when each foot lifts and lands, pelvis height and sway, lean into speed and turns, arm swing. Pure procedural gaits tend to look stiff without careful tuning.
  - Cost is fine at this camera distance: analytic two-bone IK per limb is closed form; three.js ships CCDIKSolver (examples/jsm/animation) for longer chains. Ragdoll needs a physics engine (Rapier or cannon-es, render side), limited to a few bodies at once. Civilians can use a cheaper level of detail.
  - Climbing and vaulting need sim rules first: today units only change level by stairs, so there is nothing to climb over yet.
  - Fits behind the renderer seam from the rendering-styles idea. First step: one agent rig on the testing ground with foot planting from its sim path, run vs walk, and aiming arms.
  - Spike done 2026-12-14: Settings > Animation lab (docs/rules 7.8, end). Chris's take before it: "for the size and scale of things here, the payoff might not be that great because it's going to be rendered pretty small most of the time ... there's a lot more things that should be, effort that could be put elsewhere that would get a lot more value. But I wouldn't mind doing a little exploratory experimentation."
- **Vaulting** (Chris, 2026-12-14): "low barriers, and other stuff on the ground could be kind of vaulted over, like one arm, swing legs to the side." Needs low obstacles in the sim first (today a tile is open or a wall), a vault move with a short delay, then the animation.
- **Jump up and pull onto a ledge** (Chris, 2026-12-15): "in addition to vaulting things, is if it's too high, being able to jump up and pull oneself up onto a ledge." Same sim gap as vaulting: today a unit changes level only by stairs, ladders and ramps, so a climbable ledge needs a height rule (how high a reach is), a climb move with its own time, then the animation.
- **People bumping into each other** (Chris, 2026-12-15): "potential collisions between people, such as crowds running away and knocking into agents ... something to look at doing or as another task." Today units only keep apart where they stop (claimed spots); moving units pass through each other. Would need body-to-body pushing in the sim (integer, deterministic), perhaps a stumble or slowed aim when shoved.
- **Live agent portraits in the squad panel** (Chris, 2026-12-14): like the numbered agent cells in the corner where you select and group, but each cell's background is a side view of that agent doing what it is doing now: standing, walking, gun drawn or not, shooting. "Makes it easier at a glance to see the status and current activity of every agent in one little area." His call: not until there are proper models with animation that show the state accurately.
- **Weapon effects** (Chris, 2026-12-14): a little muzzle smoke from chemically propelled guns ("modern cartridges are called smokeless, but they do give off a little bit of particulate that's visible"); rockets and RPGs with a flare out the back and a smoke trail.
- **Laser sights** (Chris, 2026-12-14): a weapon upgrade that draws a faint red, blue or green beam through the scene, showing more where there's smoke. Also a tell: you could see where someone is aiming even while they walk.
- **Walk and run modes** (Chris, 2026-12-14): "should also be explored at some point. But that also then ties into like stamina and everything else." Today units move at one speed (sneaking aside).
- **Electromagnetic weapons** (Chris, 2026-12-14): a railgun; an EMP that disables or destroys electronics in weapons, tools and cars, "leveling a playing field to just traditional weapons." Needs weapons and gear tagged electronic or not, and cars that can be knocked out.
- **Explosion heat ripple** (Chris, 2026-12-14): a mirage-like distortion, ripples spreading out in a sphere "as the air compresses and the heat propagates." A render-side screen effect (refraction pass), fits the render-plugin seam.
- **Per-gun recoil** (Chris, 2026-12-14): each weapon carries its own Push back and Muzzle rise for the animation (a long rifle rises less than a pistol for the same push), tuned by hand rather than derived from length and mass. Needs the game's figures animated with the lab's rig; the two values would sit with each weapon's client-side look, not in the sim.
- **Weapon workbench** (Chris, 2026-12-14): a version of the animation lab's shooter for tuning weapon physics and balance: per-gun recoil and spread, hole groups on a target at set ranges, perhaps compared against the game's hit chance (src/sim/cover.ts). For now the lab's shooter cycles the five guns, each with its own recoil and Spread.

- Lying bodies as one mesh: merge a settled body's segments into one geometry (or instance them), since 24 bodies at ~30 meshes each add draw calls. Also let bodies collide with each other and with moving cars (walls, roofs, crates and parked cars are done).
- Piercing rounds (Chris, 2026-12-14, "for another task much later on"): projectiles that go through thin surfaces (car doors, crates, thin walls) and can hit what's behind, losing damage per surface.

## Nerve follow-ups (2026-12-14)
- Reckless charging: close the distance even while able to hit (gangs and police currently stop when they have a shot).
- Testing ground: set nerve per placed gang squad, to compare a cautious and a reckless squad side by side.
- Nerve that shifts in a fight: falls as squadmates go down, rises with numbers.

## Mounted weapons (Chris, 2026-12-15)
- Guns mounted on a vehicle or a building: "mounted weapons, like either on a
  vehicle or on a building of with a somewhat slower turn rate." Heavier
  firepower, traverse slower than a carried gun (ties in with the time to
  bring a gun to bear, tasks.md Natural turns). Questions for later: who can
  man one, whether it can be knocked out, field of fire limits.

## 2026-12-15 Tripwire charges and motion probes (Chris, future work)
- Tripwire explosives: planted on or against a wall, set off when someone crosses the wire. Chris: "Something to add to the list of things to have is tripwire explosives... that could be planted on a wall". Built 2026-12-17 (completed.md, decisions.md "Tripwire mines").
- Motion probe: placed round a corner, it alerts to hostiles moving near it and shows them on the map even when no agent can see them, drawn ghosted or see-through (agents, gangs, police alike). Chris: "Perhaps be able to show them on the map, even though not aware of them yet or can't directly see them, as like maybe like transparent or ghosted". "Not right now, future work."

## 2026-12-15 World physics, non-human actors, stray rounds (Chris, later)
- World physics in the theme/world: gravity and the like as world settings, e.g. a scenario on the moon. Chris: "tuning world physics such as gravity. You know, like we could have a scenario on the moon."
- Non-human actors: stronger or faster bodies that move faster or jump higher. Chris: "non-human actors with, you know, much stronger or faster, you know, muscles or whatever that can move faster or jump higher."
- Stray rounds: a miss carries on and damages what is behind (a building, a car), as the lab's shooting board shows hits. Chris: "impact damage from like stray bullets or misses that eventually hit something behind it, like a building or a car... like we did with the board for the shooting piece in the animation test bed." Today a miss stops at the first face in its way (lineOfFire missStops) and does nothing there.

## 2026-12-15 Scene editor and scripted scenes (Chris, later)
- A scene description (and later an editor) for a whole scenario that plays out the same way each time: a scripted battle for cutscenes, or a tech demo walking through the game's features. Chris: "a scene editor or scene description where I could develop a whole scenario that gets played out consistently every time... scripted out as potentially cutscenes for a game, but also as like a tech demo showing all the different features of the game and capabilities."
- Most of the footing is there: the sim is deterministic (integer maths, seeded RNG), every player order is a logged command, and scenarios/*.json already holds a seed, setup and a timed command list that tools/sim-cli.ts replays to the same hash. A scene format would grow that: placed actors and props instead of only a seeded city, camera moves and captions on the timeline, and triggers (when X dies, when someone reaches Y) as well as fixed ticks. "A little bit of variation" would come from changing the seed, not from the sim drifting.

## 2026-12-16 Damage scale and fall-off (Chris, later) — built 2026-12-20, see decisions
- Scale everything up: hit points about tenfold (an order of magnitude) so the lower-powered guns get room, instead of SMG and machine pistol hits on agents bottoming out at 1. Chris: "if total hit points went up by a tenfold ... then all of a sudden you've got a lot more range for the lower powered weapons." Damage, armour and heal amounts would scale with it (open point 2 in the rules book).
- Damage falling off with distance: a round does less the further it flies. Chris: "there's also a need to have a trail off of damage over a distance. Doesn't need to be done now, but something to think about."

## 2026-12-16 Rounds that really fly (Chris, later)
- Each weapon now has a bullet speed (`velocity`), but only tracers use it; hits are settled the tick a gun fires. A later step: a round in the sim that travels at its gun's speed, so slowed time, a target stepping out of the way or cover moving in between could change what it hits. Chris, asked whether to do it now: "For right now, let's put it as a future thing to explore."
- At real speeds a round crosses 45 m in a tick or two, so it would matter most with slowed game time, fast movers (cars) or much longer ranges. Would need integer flight in the sim, a hash-covered list of rounds in flight, and replays to stay identical.

## 2026-12-16 Throw distance from strength (Chris, later)
- How far a unit can throw a grenade or other item should depend on the thrower's strength, an attribute that can improve over time. Chris: "not right now ... That could be dealt with later." Today every throw uses the item's own range.

## 2026-12-17 Climbing extras (Chris, later)
- Grappling line: shoot a rope to another building and slide across. Chris: "Something I like to add potentially for later is like a grappling hook".
- Outside elevators on buildings. Chris: "An idea for later could be even external building elevators."

## 2026-12-22 Engine, modes and themes (Chris, later; not now)
- Chris: what we call a theme is closer to a game mode. "Down the road ... bifurcate this further into modes, making game mechanics, general gameplay, and a theme, which is more about specifically tuned parameters, weights, skins, models, graphics, sound." "It doesn't need to be done right now, and it doesn't get increasingly that much harder later. The important thing is at least starting the distinction between core game engine and specific game modes."
- Three layers then: engine (world, map, pathing, movement, line of fire, rendering, input plumbing); mode (the rules of play: real-time ticking and unit AI, or turns, action points, overwatch and the gang turn; missions; what a city holds); theme (numbers, tables, weights, looks, models, sounds).
- (Started 2026-12-22: .context/engine-modes-split.md; phase 1 done.) Where things sat then, as a starting map: the turn rules (src/sim/turns.ts, src/client/turnPlay.ts) and the real-time think/combat loop (tick.ts, gangs, squad, police, missions) are mode code living in the engine folders; themes/<name>/content/game.ts GAME.turns picks the mode. A first step would be a src/modes/<mode>/ folder holding each mode's tick driver, AI and client input/HUD, chosen by the theme, with the engine calling through one small interface (step, tap, HUD sync).

## 2026-12-22 Tunnel into an agent: first-person takeover (Chris, idea)
- Chris: the top-down view as "satellite command and control from a remote"; "through like an implant to be able to tunnel into the agent and take over in a first-person manner, such as when entering a building, if we wanted to like infiltrate a building or hack a system or sabotage something, where it could go into a first-person shooter mode".
- Fits the engine / mode / theme split: a third mode for one agent, in the same world.
- Steps, cheapest first: (1) agent cam: the camera rides one agent's eyes, the sim unchanged (rig already has the pieces; fog and the ghosted buildings need a first-person rule); (2) direct control of that agent (move/turn input instead of move orders), the rest of the squad on its orders; (3) player-aimed fire: a hit decided by where the player aims instead of the hit-chance roll, which is a different combat rule and must stay deterministic (aim recorded as commands) for replays; (4) interiors worth entering: today only hollow buildings with one door have walkable insides, all boxes; real rooms, doors and floors are the big cost.
- Risks: touch controls for first person on a phone; a second combat model to keep fair beside the hit-chance one.

## Sight: falloff and augmented vision (Chris, 2026-12-22)
- "As a future thing, we could also have chance of or speed of recognition falls off as it goes to the peripheral." Today the view cone (sight.ts) is a hard edge: 160° and in, or out. A falloff would scale the awareness gain and the time to place a target by the angle off the look.
- "the field of vision could also be something that's an upgrade path or the upgrade ladder later on, where augmented vision can increase recognition distance, accuracy, peripheral range, stuff like that." The hook is sight.ts viewOf(unit): one place that gives each unit its cone and all-round radius; an implant or upgrade on the unit would widen it there, and recognition distance (spot) and accuracy sit beside it.

## Remote eyes: drones, spy cameras, monitors (Chris, 2026-12-22)
- Chris: the agent view "could be used for like a drone or spy camera, or like a monitor that sits someplace and can be used to watch for activity elsewhere, and could be used to alert agents to where they aren't looking or where they aren't located."
- Pieces already there: the panorama view (src/client/view/panorama.ts) draws any eye at any width, and sight.ts viewOf/inView decide what a viewer notices. A placed camera or drone would be a viewer that isn't a unit (or a unit that can't fight): its own cone and range, an eye button of its own, and its sightings feeding the squad's fog and awareness like an agent's.
- Alerting: a sighting by a camera raises a mark on the minimap and the camera's view, and could turn the nearest agent's look toward it (look.ts), so the squad reacts to what it can't see itself.
- Not built; nothing decided (gadget kinds, how placed, power or range limits, whether enemies can spot and shoot them).
