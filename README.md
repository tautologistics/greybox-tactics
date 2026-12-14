# Graybox squad tactics

**Rules reference:** [docs/rules](docs/rules/README.md) is the source of truth for how every mechanic works, with every tunable value marked. Change a behaviour, change its chapter in the same commit.

An original cyberpunk squad-tactics game, built mechanics first. Right now it is
a graybox: gray cubes in a gray city, with pathfinding, formations, squad
dispatch and the camera and control UX for touch, mouse and keyboard.

The direction and the reasoning behind the stack are in
`feasibility-and-tech-plan.md`. Session-to-session context (tasks, decisions,
ideas, notes) lives in `.context/`; the milestone plan is `.context/roadmap.md`.

## Layout

- `src/content/` Theme data: event kinds, weapons, unit types, stances.
- `src/sim/` Deterministic simulation. Integer millimetres, 20 Hz fixed tick,
  seeded RNG, commands in and state out. No DOM, no Three.js, no `Math.random`,
  no trig, no clocks. A test enforces this.
- `src/client/` Three.js renderer, camera rig, HUD and input. Reads sim state and
  sends sim commands; never writes state directly.
- `test/` Vitest: sim behaviour, determinism, replays, camera maths.
- `tools/sim-cli.ts` Run scenarios and replays headless, print ASCII maps.
- `tools/smoke.mjs` Headless smoke test of the real client with stubbed WebGL:
  drives mouse, touch, keyboard and every button, fails on any error.
- `tools/build.mjs` Bundles everything into one self-contained `dist/index.html`.
- `scenarios/` Scripted scenarios for the CLI.

## Demo link

Play the latest build at https://tautologistics.github.io/greybox-tactics/

Every push to `main` builds the game and publishes it there with GitHub Pages
(`.github/workflows/pages.yml`), after the typecheck, tests and smoke test
pass. A push that fails the checks leaves the last good build up.

## Commands

```
npm install
npm run check        # typecheck, unit tests, smoke test, build
npm run build        # dist/index.html, open it in any browser
npm run dev          # rebuild on change
npm run balance      # skirmish, busy-city, mission and loadout win rates over many seeds
npm run balance -- 20 city               # only rows whose name has "city"
npm run balance -- 20 --preset hard      # with a Tune behaviour preset
npm run balance -- 20 --tuning t.json    # with values from Tune behaviour > Copy changed values
node tools/sim-cli.ts run scenarios/squad-crossing.json
node tools/sim-cli.ts map 1
```

Node 22.6 or later runs the `.ts` tools directly.

## Controls

The in-game `?` button lists every control. Short version:

- **Touch:** tap agent to select, tap ground to move, press and hold then drag
  to set facing, one finger pans (flick to glide), two fingers pan, pinch and
  twist together, the camera puck rotates and tilts, tap the minimap to jump.
  Turn on Route to tap out a path: the first tap starts it, each later tap adds
  a waypoint.
- **Planning while paused:** orders work while paused, and every agent's
  route, waypoints and destination show (not only the selection's) until you
  carry on.
- **Camera bookmarks:** V1 to V3 beside the camera buttons. Tap an empty one
  to save the view, tap it again to come back (F2 to F4); hold it or
  Shift+click (Shift+F2 to F4) to save over it. Back (↩) returns from a jump.
- **Agent buttons:** tap to select, long-press to add or remove; drag one onto
  the map to send just that agent there (mouse or touch), the rest staying
  selected.
- **Mouse:** left click selects or moves, Shift+click adds a waypoint, left
  drag box-selects, right drag, Ctrl+drag or holding the left button a moment then dragging moves with facing (further out also sets the width; Ctrl+click moves),
  middle drag, Space+drag or Cmd+drag pans, Alt+drag orbits,
  wheel tilts (top-down to side view), Ctrl/Cmd+wheel or pinch zooms at cursor, Shift+wheel or sideways scroll rotates.
- **Keyboard:** WASD pan, Q/E rotate, R/F tilt, 1–9 select, Z X C V B
  formations, K stance, Y location order (Fire here, Guard, Patrol), U subgroup, M objective, Space tap focus, N test event under the mouse, J jump to alert, Backspace back, P pause.
- **Combat:** click or tap a visible enemy to attack it. Covert / Engage /
  Pursue buttons set the selection's stance. Covert never fires, takes cover or
  moves on its own, even under fire. Engage fires at enemies in range and moves
  only to cover within 5 m of where it was put. Pursue goes after enemies,
  closing to its gun's best range from cover to cover. Once a fight is over,
  agents walk back to where they were last put. Warm-tinted low obstacles give
  half cover, walls and corners full cover; units step into nearby cover in a
  fight, and a mark by the health bar shows it. Settings > Hostiles sets how
  many enemy squads patrol the city.
- **Loot:** fallen units drop their weapons. Walk over one to pick it up;
  agents carry up to four different guns and swap to the best one for the
  range. The agent chips show the gun in hand.
- **Pick-up list:** tap guns on the ground or the body they lie by (agents
  selected or not) to list everything at that spot. Tap a gun to send the
  selected agent it suits best who has room for it, or Pick up all to share
  out everything that fits. Suits best means: fills a range the agent has no
  gun for, then long guns to good shots, then the lightest load. Settings can turn off picking up by
  walking over guns, so agents take only what you send them for.
- **Wanted level:** hurting people raises up to four stars. From two stars
  police come in bigger, better-armed squads and keep sending more after you;
  three and four add armour. Quiet spells drain the stars.
- **Gangs talk:** a gang that knows your faces tells gangs nearby, which then
  recognise you on sight; if it is hunting, the closest come to help.
- **Cars take damage:** stray rounds and Fire here wear a car down; it burns,
  everyone bails out, then it explodes and leaves a wreck that still gives
  cover. The blast is deadly: anyone still inside is thrown out with 220
  damage, and it hurts people within 8 m (150 right beside it) and other cars.
- **Driving:** the driver's stance decides who the car runs over (Covert:
  nobody; Engage: gangs and police; Pursue: anyone). Passengers shoot from
  the car. Police and gang backup drive in by car.
- **Emergency services:** a fire engine comes for a burning car and, if it gets
  there in time, its crew puts the fire out. An ambulance comes when people are
  down; paramedics patch up the hurt and cover the dead. Both wait out the
  shooting.
- **Crowds:** people walk at their own pace and run errands along the
  sidewalks; bodies, burning cars and fresh wrecks draw a ring of onlookers
  (CROWD table) until shots or the police scatter them.
- **Ammo:** guns hold a magazine and reload when empty (a strip under the
  health bar shows rounds or reload progress); agents draw a loaded spare
  rather than reload mid-fight, and top up between fights. An X marks each hit, and every round fired shows a brief muzzle flash whose light falls on the ground, walls, cars and people nearby.
- **Police:** gunfire, explosions and alarms bring a squad of three (blue)
  after about 18 s. They hunt anyone they see shooting, agents included, then
  leave a quiet scene. Toggle in Settings. A WANTED button counts down while any agent is wanted.
  Police have a suspicion meter like the gangs': an agent they saw while wanted
  stays known by sight, and Pursue agents (guns up, closing in) make them
  suspicious; Engage agents carrying openly don't (Tuning > Police >
  Awareness), and Covert agents pass unnoticed. Recognition wears off: once the
  wanted level is back to 0, about 45 s after they came to know the agents the
  meter starts to drain even while they watch, half again as fast while every
  agent on foot is Covert. Agents treat officers as a threat only while wanted
  or while an officer is going after them (shooting at an agent, or out
  hunting agents its squad knows); being recognised alone is no reason to open
  fire. The AWARE badge shows POLICE when it's them.
- **Mission:** each city has a target (gold ring, gold diamond on the minimap)
  held by three guards. Take it down, then get every agent still standing into
  the green ring at extraction. The objective bar under the speed buttons, or
  M, jumps the camera there. Turn it off in Settings for free play.
- **Squad:** the Squad button shows each agent's build (aim, speed, eyesight,
  toughness, strength on a 1 to 5 scale, 15 points each) and what they carry.
  Scout: fast, sees far, fragile, carries little. Gunner: steady all-rounder.
  Marksman: deadly aim, slow. Heavy: tough, carries the most, poor shot. Tap a
  weapon to pack or drop it; strength caps the weight, and a load past half of
  it slows the agent. Long rifles are clumsy inside 10 m; shotguns reach 11 m.
  A group attack order closes in at the slowest member's pace.
- **Suppression:** shots at a unit rattle it, hit or miss (SMGs most). A
  rattled unit shoots worse, and pinned-down enemies stop pushing toward you. A
  violet mark beside the health bar shows it. Gangs carry a cheaper machine
  pistol (green); the SMG is the agents' all-round gun.
- **Fire here, Guard, Patrol:** with agents selected, press the button (or Y,
  which steps through them), then tap, or press and drag to set the zone or
  ring size (a plain tap gives 3 m for Fire here, 10 m otherwise). Fire here: they hold their ground and
  shoot anything in the zone, even enemies who haven't noticed you (covert
  agents too), or the spot itself, which rattles and alerts whoever hides near
  it; they close in only if they can't reach it. Guard: they hold a post and
  fight anything inside the ring, then go back. Patrol: they walk a ring of
  eight points around the spot, spread out, and stop to fight. Rings show for the selected agents. Any move, Stop or
  attack order ends it.
- **Squad link:** agents within 50 m share what they see, so a Pursue
  agent goes after an enemy a squadmate spotted. When one agent is shooting or
  being shot, the idle others move up until they have a shot too: Pursue as far
  as it takes, Engage only within 5 m of its spot, Covert not at all. Enemy
  gunfire within 35 m turns idle agents (not Covert ones) to face it, and Pursue
  ones go to look.
  Location orders and Hold keep agents where they were put. Tune behaviour >
  Agents > Squad link sets the ranges (comms gear could raise them later).
- **Time to think:** fights last longer than the weapon table alone suggests
  (Tune behaviour > Everyone > Fight length: toughness, damage, fire rate, and
  extra toughness for agents), so there is time to react in real time. A
  quick-kill guard caps how much of a unit's health one short burst of hits
  can take (a quarter for agents, about a third for others; the rest lands at
  a third strength), so a lucky volley rarely kills outright. Enemies grow
  with the campaign: in mission 1 gangs and police take 70% of their usual
  punishment and hit agents 70% as hard, and both rise 10% a mission (base
  strength at mission 4, 140% from mission 8). Winning moves you to the next
  mission; Settings sets the number, and the testing ground has − and +
  buttons for it. The
  first time an enemy comes into sight, or an agent is hit, two beeps sound; by
  default the game keeps going (it has to over a network), and Settings can
  make it pause or slow to ¼× instead. It doesn't cue again until 20 s pass
  with no enemy in sight and nobody hit. Enemies take 1.2 to 1.8 s to fire after
  they first spot you. Buildings between the camera and your agents, or a
  fight within 30 m of them, fade to see-through (Settings toggle).
- **Awareness:** each gang has a meter like a wanted level. Covert agents pass
  for people on the street; Engage or Pursue agents, or any who fired in the
  last 20 s, are recognised on sight. Watchful gangs (a lookout posted, or the
  target's guards) fill the meter while they see a Covert agent (faster up
  close), stop and come to look, and attack when it fills. Out of sight the hunt
  ends and the meter drains: known on sight above half, back to passing
  unnoticed at zero. A noise sends a gang to look without telling them who.
  The HUD button shows SUSPICIOUS, KNOWN (seconds left) or HUNTED; an amber or
  orange mark beside a gang member's health bar shows its meter.
- **Hold:** Hold (Shift+H) freezes the selection in place; give routes and
  orders, then Release and they set off together (they still fire from where
  they stand). ⏸ pt (Ctrl+Shift+click) makes the next point a hold point:
  agents wait there until released, then carry on along the route. Held agents
  have an amber ring; hold points show as bigger amber dots. Built for online
  play, where the game can't pause.
- **Formation width:** a longer facing drag also sets the frontage (the arrow
  reaches the end of the line).
- **Sound:** made on the fly, no sound files: a shot for each kind of gun,
  explosions, crashes, car alarms, cars catching fire, and sirens on police
  cars (wail), fire engines (slow wail) and ambulances (hi-lo) on their way.
  You hear around the middle of the view, panned as on screen, and muffled
  where your squad can't see. Settings: on or off, and volume.
- **Minimap pings:** every 3 s a ring sweeps out from the target's known spot (gold), or from extraction once it opens (green), so its direction reads from the arc even off the edge.
- **Minimap:** turns with the camera (forward up, N on the rim); Settings
  switches back to north-up.
- **Tune behaviour:** Settings > Tune behaviour lists every behaviour number
  (cooldowns, distances, awareness rates, police timings, stance speeds,
  weapon stats), in tabs by actor (Gangs, Police, Agents, Everyone, Traffic,
  Weapons) and grouped by what each controls. Edits apply on the next tick and
  are saved in this browser; "next city" rows apply to a new city. Copy and
  Paste move a set of changes as text; replays record them. The numbers live in
  `src/content/*.ts`; the panel's list is `src/client/tuning.ts`.
- **Guarded zones:** the target's compound and gang hideouts (Settings, two by
  default) are "hornet nests" with three red rings. Outer ring: defenders
  watch without a lookout and notice from twice as far; inner ring: suspicion
  fills five times as fast; core: attacked on sight, Covert or not, with a
  quicker reaction. Defenders hunt longer but stay within 10 m of their zone.
  A KEEP OUT / WARNING / TOO CLOSE button shows while an agent is inside.
- **Cars:** parked cars sit along the curbs (half cover). Traffic drives the
  lanes, stops for people on foot and never drives through them (after a few
  seconds it turns round and goes another way), squeezes past a stuck car
  after a wait, and flees from gunfire. Tap a car with agents selected to get in (four seats, first in
  drives), tap the ground to drive there by road, Exit car (I) to get out and
  park. Riders shoot from the car, and the car takes most of what's fired at them. Settings > Traffic: none, some, busy.
- **Rooftops:** some buildings have walkable roofs (a faint blue tint) with a
  flight of stairs beside them. Tap or click a roof to send agents up; they
  climb the stairs and come back down the same way. From a roof they see
  further and over lower buildings, aim better at targets well below and reach
  further, and ignore crates and low walls; the parapet gives them half cover
  against fire from below.
- **A less regular city:** some pairs of blocks join into one long block and
  bigger cities get a park four blocks in size (grass, paths, trees, a pond).
  The streets they swallow are closed, and traffic routes round them.
- **Districts:** every city has a Downtown around its centre and Housing
  blocks, a Market and Industrial districts around it, each built its own way.
  Downtown: big lots, towers up to 25 m, many on a lower podium. Housing:
  mid-rise blocks, courtyards, L-shaped buildings and most of the parks.
  Market: small, low buildings packed tight with one-metre alleys, and a street
  or two closed to traffic and lined with stalls. Industrial: wide sheds with
  rows of columns inside, open yards fenced with crates, and most of the long
  blocks. Buildings carry a faint colour by district (cool downtown, warm
  housing, red market, yellow industry), on the map and the minimap.
- **Landmarks:** cities of 128 m and up get one of each: the civic square
  (the central plaza, with a tall monument), the arcology (a 25 m hollow tower
  filling a downtown block: a columned hall with counters for cover and a door
  in every wall), a container yard (rows of shipping containers, one or two
  high, on an industrial block) and a night market (a market lane). They are
  outlined on the minimap, and the district and landmark at the middle of the
  view show under it.
- **Footbridges:** a few short bridges cross a street between two buildings
  that face each other across it. Each end has a stair down to the pavement.
  Tap a bridge to send agents up; cars and people on foot pass underneath.
  Like a roof, a bridge gives the high ground. Bridges only ever cross a
  street, never run along one.
- **Railway and expressway:** cities of 128 m and up get a raised railway down
  one street and a raised expressway down a street the other way, each on
  pillars along the pavement. Trains run both ways to a timetable. A station
  has a platform on each side, one beside each track, and a train stops only
  beside its own; climb the stairs at either end to stand on a platform. Expressway traffic runs over the city without touching the
  streets below. Tap a train with agents selected: they make for the nearest
  platform on that train's side and board the next train going that way (a
  train at the end of its line takes nobody, so they head back a station). Aboard,
  tap anywhere and they get off at the station nearest it and walk on; Get off
  (or I) leaves at the next station. Riders shoot from the windows (less
  accurately while moving) and can be shot, the carriage stopping most of each
  hit (RAIL_RIDE); a carriage blocks fire across it, so a train is cover. Police
  and gang backup come by train when it stops near the fight (red or blue
  carriages). The expressway can't be driven on yet.
- **Testing ground:** Settings → Testing ground opens a small empty block with
  only your squad, paused. Pick Gang, Police, Police car, Civilians or Car and
  tap the map to place them (tap the button again or Esc to stop). A police car
  drives in with four officers who get out where you tapped and stay. Nobody
  turns up on their own there: no police called by gunfire, no gang backup,
  no fire engines or ambulances. One raised railway crosses it with two
  stations, each with a platform and stairs on both sides, and trains run on it, to try boarding and riding.
  Its two trains never leave: each turns round at the end of the line and comes
  back on the other track, riders aboard. Tap a train with Gang or Police
  picked to put them aboard; they get off at its next stop.
  Set gangs to Hold fire,
  Normal or Hunt and police to Stay out, Normal or Shoot on sight; switch
  Corrupt cops on or off; clear any kind. Step one tick or half a second while
  paused, Reset back to how you set it up, Empty to start over, Tune for every
  behaviour number, Leave to go back to the city.
- **Police and gangs:** once a gang has its guns out (alerted or shooting),
  police treat its members as armed and dangerous and the gang fights them
  back. With Corrupt police on (Settings or the testing ground) they leave each
  other alone instead, and either side that comes across the other fighting
  your agents joins in against you.
- **Scroll direction:** scroll up and down tilts and scroll left and right
  rotates, both the other way round from before by default; Settings has an
  invert switch for each.
- **Rooftop lookouts:** every other enemy group (the mission's guards count as
  one) posts a lookout (orange) with a machine pistol on a nearby roof. Once alerted a
  lookout sees further from up there and warns its squad; it holds the roof
  instead of chasing, and its aim is poorer than a soldier's. Enemies and
  police climb after agents who go up. Turn lookouts off in Settings.
- **Subgroups:** up to four; the small button beside each agent chip cycles
  none / 1-4, and selecting any member selects the whole subgroup. U cycles the
  selection's subgroup, Alt+Shift+1-4 assigns it, Alt+1-4 or the G buttons
  select a subgroup (twice to look). Coloured rings and minimap outlines mark
  them.
