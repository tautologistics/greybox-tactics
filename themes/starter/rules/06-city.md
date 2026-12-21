# 6. Civilians, traffic, vehicles and trains

This chapter covers the life of the city around a fight: civilians walking about and reacting to trouble, the incidents (events) that drive those reactions and how the player learns of them, fire engines and ambulances, traffic and the cars agents can take, car damage, fires and explosions, and the raised railway with its trains. Police and gang arrivals by car or train are only touched on here; their logic is in chapters 4 (police) and 5 (gangs).

Source: src/sim/civilians.ts, themes/starter/content/crowd.ts, themes/starter/content/events.ts, src/sim/emergency.ts, src/sim/vehicle.ts, src/sim/driving.ts, src/sim/roadNetwork.ts, themes/starter/content/vehicles.ts, src/sim/carDamage.ts, src/sim/riding.ts, src/sim/transit.ts, src/sim/lineOfFire.ts (firesFromCar, trainBlocks), src/sim/fighting.ts (applyDamage, shoot, casualty), src/sim/tick.ts, src/client/boarding.ts, src/client/visibility.ts.

## 6.1 Where it sits in the tick

Each tick (1/20 s) runs these steps in this order; the ones that belong to this chapter are in bold.

1. Scheduled commands (moves, enter, board, exit, test events).
2. **Onlookers: who walks over to look at a body, burning car or wreck** (gawkers).
3. **Each civilian thinks** (civilianThink).
4. Police heat and dispatch, gang thinking, police thinking, agent thinking (an agent walking to a car or a platform is handled inside agent thinking).
5. **Each driven car learns who its driver may run over** (setRams).
6. **All cars move** (stepVehicles).
7. **Train riders follow their carriage, or get off** (trainRiders).
8. **Run-overs** (runOvers).
9. **Cars that brought a crew unload** (arrivals).
10. **Burning cars burn on and explode** (carFires).
11. Gang backup (chapter 5).
12. **Emergency services** (emsStep).
13. Everyone on foot moves; combat; pick-ups.
14. **Old incidents expire and a random incident may happen** (updateIncidents).
15. Mission; vision every 4 ticks (which also updates whether each incident is seen or heard).

Path budget: walking routes cost a path search, and civilians share a per-tick budget. Ordinary walks start only while fewer than 3 searches have run this tick (**hard-coded** `CIV_PATHS_PER_TICK` (src/sim/tick.ts): an engine work budget); a reaction (fleeing, backing off, coming to look) may start while fewer than 9 have run (3 plus 6, **hard-coded** `REACT_PATHS_PER_TICK` (src/sim/tick.ts): engine). A civilian that misses the budget tries again next tick, so a panicking crowd starts moving over a few ticks rather than all at once. Civilians also search a much smaller area per route (4000 nodes against 40000 for everyone else, **hard-coded** `PATH_BUDGET` (src/sim/movement.ts): engine) and always walk on the ground, never on roofs, walkways or platforms.

Why: REACT_PATHS_PER_TICK was cut from 12 to 6 because bursts of civilian panic repaths caused frame hitches; with 6 the hitches halved and "panicked crowds start moving over a few more ticks" (decisions.md, 2026-12-13, Narrow alleys and the Web Worker).

Code: src/sim/tick.ts stepWorld; src/sim/movement.ts routeUnit.

## 6.2 Civilians: who they are and how many

- How many: **setting** "Settings > Civilians" (`settings.civs`, default 60; choices 0, 30, 60, 120, 200). It is read when a city is built (it becomes world option `opts.civilians`; headless runs default to 30, the testing ground uses 0).
- Where they start: each civilian is placed on a random walkable ground tile near the squad's spawn, within 50 tiles on a city of 128 m or less, otherwise within half the city size less 4 tiles. Each placement tries 12 random tiles and is skipped if none is walkable, so slightly fewer civilians than asked for can appear (area **fixed** `CIV_HABITS.spreadSmall`, `CIV_HABITS.spreadEdge` (themes/starter/content/crowd.ts); tries **hard-coded** `WALKABLE_TRIES` (src/sim/spawning.ts): engine).
- Health: 300 hit points (**fixed** `CIV_HABITS.hp` (themes/starter/content/crowd.ts)). Civilians carry no weapon, never shoot and are never picked as a target by anyone: every "is this an enemy" check returns no for a civilian, and an attack order only takes a gang member or an officer. They are hurt only by car blasts and by being run over (6.9, 6.12).
- Each starts with a short random pause of 0 to 3 s (0-59 ticks) before its first walk (**fixed** `CIV_HABITS.startIdle` (themes/starter/content/crowd.ts)).
- Moods: Calm, Curious, Cautious, Fleeing. Speeds:

| Mood | Speed | Kind |
|---|---|---|
| Calm (walking about), Cautious (backing off), onlooker walking over | 1.4 m/s (70 mm/tick) | **fixed** `CIV_SPEED`, themes/starter/content/movement.ts |
| Curious (coming to look at an event) | 1.3 x walk, 1.82 m/s | **fixed** `CIV_HABITS.curiousPct` (themes/starter/content/crowd.ts) |
| Fleeing | 3.8 m/s (190 mm/tick) | **fixed** `CIV_RUN`, themes/starter/content/movement.ts |

- Everyone walks at their own pace: each civilian's speed is scaled by a fixed personal factor between 100 - 18 % and 100 + 18 % of the speeds above, worked out from the unit's id so it never changes (**tunable** `CROWD.paceSpread`, Tuning > Everyone > Walking about > "Pace spread"). Fire crews and paramedics are civilians too, but walk at 4.4 m/s (6.14).

Code: src/sim/spawning.ts createWorld, makeUnit, addUnit; src/sim/movement.ts ownPace; src/sim/civilians.ts moodSpeed.

## 6.3 Walking about: errands, strolls and pauses

A civilian with nothing else to do (calm, not walking, no reaction waiting, not a fire crew or paramedic) runs this loop:

1. If a pause is running, count it down by one tick and stop.
2. If the path budget is used up this tick, wait for the next tick.
3. Choose a walk. 65 % of walks are errands (**tunable** `CROWD.errand`, Tuning > Everyone > Walking about > "Errands"); the choice is a hash of the civilian's id and the tick, not a draw from the world's random stream.
   - An errand goes to a sidewalk tile 15 to 45 tiles away (**fixed** `CROWD.errandMin`, themes/starter/content/crowd.ts; **tunable** `CROWD.errandMax`, Tuning > Everyone > Walking about > "Longest errand"). The spot is picked on a square ring that far out on a random side, slid across the street grid off any road tile (up to 4 steps), and must be walkable, not road, and next to a road tile. Up to 10 tries; if none fits there is no walk this time.
   - Otherwise a short stroll to a random walkable tile within 8 tiles (**fixed** `CROWD.stroll`), up to 12 tries.
4. Set the next pause: 1.5 s plus up to 7 s more (**fixed** `CROWD.pause` 30 ticks; **tunable** `CROWD.pauseMore`, Tuning > Everyone > Walking about > "Pauses between walks", default 7 s). The pause only counts down once the civilian has arrived and is calm again, so it is a pause after the walk.
5. Route to the chosen tile at the civilian's own walking pace, clearing any onlooker target and facing.

Code: src/sim/civilians.ts civilianThink, sidewalkTile; src/sim/spawning.ts randomWalkableTile.

## 6.4 Reacting to an incident: fleeing, backing off, coming to look

Every incident (6.6) is checked against every living civilian who is not a fire crew member or paramedic, at the moment it happens. Only civilians within the kind's hearing range react. For each one:

- Line of sight counts only within 60 m (**fixed** `VIEW_MM`, themes/starter/content/crowd.ts) along a clear tile line at ground level.
- A roll from 0 to 99 is made from a hash of the incident id and the civilian's id (not the random stream).

Then the first rule that fits decides:

1. **Flee.** The kind is frightening (fear range above 0), the civilian is inside the fear range, and either sees it or is within half the fear range. They run to a point straight away from the event, at the fear range plus 15 m plus 0 to 7 m (from the roll) from it.
2. **Keep fleeing.** Someone already fleeing who is outside the fear range does not change course.
3. **Come to look.** The roll is below the kind's curiosity chance and the civilian is further away than the kind's watch distance plus 3 m. They walk (Curious speed) to a point at the watch distance plus 0 to 5 m from the event on their own side, spread sideways by up to 7.5 m either way (in 1.5 m steps) so onlookers do not stack, and turn to face it.
4. **Back off.** The kind is frightening, the civilian is within twice the fear range and sees it. They walk to a point at twice the fear range plus 5 m from it.
5. Otherwise nothing changes.

Any of the first, third and fourth outcomes replaces what the civilian was doing (an onlooker at a body included). The reaction route waits for path budget (6.1); if no route can be found the civilian simply calms down. On arriving, the civilian stands for a while before going back to walking about:

| Arrived after | Stands for | Kind |
|---|---|---|
| Fleeing or backing off | 3 to 8 s (60 + 0-100 ticks) | **fixed** `CIV_HABITS.fleeTime` (themes/starter/content/crowd.ts) |
| Coming to look at an event | 8 to 20 s (160 + 0-240 ticks) | **fixed** `CIV_HABITS.lookTime` (themes/starter/content/crowd.ts) |
| Onlooker at a body or car (6.5) | 12 s plus up to 18 s more | **tunable** `CROWD.stay` (Tuning > Everyone > Onlookers > "Stay at least"); **fixed** `CROWD.stayMore` |

All the distances above (flee margin 15 m, look margin 3 m, sideways spread 1.5 m steps, back-off margin 5 m) are **fixed** `CIV_HABITS.fleeBeyond`, `CIV_HABITS.watchMargin`, `CIV_HABITS.sideStep`, `CIV_HABITS.backOff` (themes/starter/content/crowd.ts), used by reactCrowd in src/sim/civilians.ts.

Police moving bystanders behind a cordon also put civilians into the Cautious mood and walk them out; that rule is in chapter 4 (**tunable** `POLICE.cordon` and `POLICE.clearReach`, Tuning > Police > Crowd control). It skips civilians who are fleeing, already have a reaction waiting, or are crews.

Code: src/sim/civilians.ts reactCrowd, civilianThink; src/sim/police.ts clearScene.

## 6.5 Onlookers at bodies, burning cars and wrecks

Once a second (every 20 ticks, **fixed** `CROWD.every`; 0 turns onlookers off) the game lists the "sights":

- every dead unit of any kind that is not inside a vehicle (a body);
- every burning car, and every wreck for 60 s after it became one (**fixed** `CROWD.wreckFor`, 1200 ticks).

Then each civilian who is calm, alive, not a crew member, has no reaction waiting, is not already an onlooker, and last came to look more than 80 s ago (**tunable** `CROWD.again`, Tuning > Everyone > Onlookers > "Before looking again") checks the sights in order (bodies first, then cars) and takes the first one where all of these hold:

1. Fewer than 7 people are already gathered round it (**tunable** `CROWD.cap`, Tuning > Everyone > Onlookers > "Most onlookers"). Everyone who came to look and has not yet walked off counts, including those standing there.
2. It is between 3 m and 28 m away (**tunable** `CROWD.near`, Tuning > Everyone > Onlookers > "Keep back at least"; **tunable** `CROWD.see`, Tuning > Everyone > Onlookers > "Seen from").
3. A hashed roll beats the chance: 18 % (**tunable** `CROWD.chance`, Tuning > Everyone > Onlookers > "Chance to come and look"), or 6 % for a body a paramedic has covered (**tunable** `CROWD.coveredChance`, Tuning > Everyone > Onlookers > "Chance for a covered body"). The roll is per person, per sight, per check.
4. There is a clear tile line to it.

The onlooker walks, at their own walking pace (not the faster Curious pace), to a spot on a ring round the sight: on their own side, turned a little round the ring by an amount fixed by their id, at a distance between 3 m and 6.5 m (**fixed** `CROWD.far`) also fixed by their id. They face the sight, stand there (6.4 table) and then go back to walking about. A later incident can scatter them (6.4).

Code: src/sim/civilians.ts gawkers.

## 6.6 Incidents (events): kinds, sources, frequency

An incident is a short-lived event at a point: it lasts for its kind's life, then is dropped. The kinds are content data:

| Kind (label) | Heard from | Fear range | Curiosity | Watch from | Lasts | Calls police |
|---|---|---|---|---|---|---|
| Gunfire | 70 m | 30 m | 10 % | 40 m | 10 s | yes |
| Explosion | 130 m | 25 m | 60 % | 32 m | 16 s | yes |
| Alarm | 55 m | none | 45 % | 9 m | 30 s | yes |
| Police siren | 90 m | 12 m | 40 % | 18 m | 25 s | no |
| Hit by a car | 45 m | 14 m | 55 % | 14 m | 15 s | yes |
| Car fire | 50 m | 12 m | 50 % | 16 m | 20 s | no |

All values are **fixed** `EVENT_KINDS[i].hear / fear / curiosity / watch / life / police` (themes/starter/content/events.ts). Each kind also has a marker colour.

Where incidents come from:

- **Gunfire:** a gun firing makes one gunfire incident per burst and place: none if a gunfire incident already exists within 12 m from the last 1.5 s (combat chapter; src/sim/fighting.ts, gunNoise). Police gunfire is never reported to the police.
- **Explosion:** a car blowing up (6.12).
- **Alarm:** the mission target's people raise it when the target dies (mission chapter).
- **Police siren:** a police squad arriving on foot, or a police car unloading (chapter 4).
- **Hit by a car:** a squad car running someone over (6.9), at the victim's spot.
- **Car fire:** a car catching fire, and again every 8 s while it burns (6.12). Never reported to the police.
- **Random incidents:** while **setting** "Settings > Alerts" (`settings.incidents`, default on; world option `opts.incidents`, read when the city is built; off in the testing ground) is on, every 25 s (on ticks where tick mod 500 = 150; **fixed** `INCIDENT_EVERY`, themes/starter/content/events.ts) a random kind out of all six happens at a random walkable tile within (city width / 2 - 4) tiles of the city's centre (12 tries, skipped if none is walkable). These are only the event: a random "Hit by a car" or "Car fire" has no car and no casualty.
- **Test events:** Settings > "Test events at the view centre" makes Gunfire, Explosion, Alarm or Police siren; the N key makes one under the mouse, cycling through all six kinds. Both are logged commands and are reported like any event.

What happens when an incident is made, in this order:

1. Whether the squad sees or hears it is worked out (6.7).
2. Civilians react (6.4).
3. Gang members within 60 % of its hearing range who are not yet alerted are alerted, for frightening kinds only (chapter 5).
4. If the kind calls police, the event is reported, police are on (**setting** "Settings > Police", `settings.police`, default on), and the source did not ask for silence (police gunfire, car fire), trouble is reported (chapter 4).

Traffic reacts to the same incidents (6.8). Fire crews and paramedics hold back from recent gunfire and explosions (6.14).

Why: event kinds are content data so the sim "names no kind" (decisions.md, 2026-12-12, Event kinds are content data). Unclear from the code: a few places still find kinds by id or position: gunfireNear assumes gunfire is entry 0 of EVENT_KINDS, and car damage, missions and police look kinds up by id ('fire', 'crash', 'explosion', 'alarm', 'siren').

Code: src/sim/civilians.ts addEvent, updateIncidents; src/sim/fighting.ts gunNoise; src/sim/carDamage.ts igniteCar, carFires, explodeCar, runOvers; src/sim/riding.ts unloadCar; src/sim/orders.ts applyCommand ('event'); src/client/status.ts makeEvent; src/client/keyboard.ts (N).

## 6.7 How the player learns of an incident

- **Seen:** an incident is marked seen, for good, if its tile is in the squad's current sight when it happens or at any later vision update (every 4 ticks) while it lasts.
- **Heard:** an incident counts as heard while any living agent (aboard a vehicle or not) is within its kind's hearing range; this is re-checked at each vision update.
- **Where it seems to be:** a heard-only incident is shown at a fuzzed spot, up to about 8 m off on each axis (an offset of up to 512 x 16 mm, from a hash of the incident id and the city seed; **fixed** `CIV_HABITS.eventFuzz` (themes/starter/content/crowd.ts)).
- **On screen:** no ring or beam is drawn for an incident whose true spot is in an agent's sight right now, with fog on or off, because its cause is already on screen (the minimap still shows it). Otherwise, with fog off, every incident shows at its true spot; with fog on, an incident that has been seen shows at its true spot as a pulsing ring with a beam in the kind's colour; one only heard shows as a widening ring with no beam at the fuzzed spot ("echo"); anything else is not shown. Each newly known incident brings a toast ("Gunfire heard" / "spotted"); J (or the ! button) jumps the camera to the latest.
- **Sound:** explosions, crashes, alarms and fires catching play a sound when they happen (muffled when the spot is out of the squad's sight); police cars, fire engines and ambulances play a siren while driving in. The siren incident itself plays no sound.

Why: fog of war is computed in the sim so replays match; "heard-only events carry a fuzzed position (hash of the event id, no RNG draw) so the true spot is never needed to draw an echo" (decisions.md, 2026-12-12, Fog of war lives in the sim).

Code: src/sim/civilians.ts senseIncident; src/sim/awareness.ts refreshVision; src/client/visibility.ts incidentView; src/client/status.ts knownIncidents; src/client/view/mapMarkers.ts; src/client/loop.ts; src/client/sound.ts.

## 6.8 Traffic

**How much.** Parked cars from the map are always there; moving traffic is set by **setting** "Settings > Traffic (next city)" (`settings.traffic`, default 1 = Some; 0 = None, 2 = Busy). Some gives max(4, floor(size x size / 2400)) cars for a city of `size` metres (**fixed** themes/starter/content/vehicles.ts, trafficFor), Busy twice that:

| City size | Some | Busy |
|---|---|---|
| 128 m | 6 | 12 |
| 192 m (default) | 15 | 30 |
| 256 m | 27 | 54 |

The count becomes world option `opts.traffic` (at most 200; headless and the testing ground use 0). City size is **setting** "Settings > City size" (`settings.mapSize`, default 192).

**Placing traffic.** Each car is put on a random lane spot, at least 30 m from the squad's spawn, on an open street, and at least 9 m from every other car; up to 30 tries per car, so a crowded map can get fewer (**fixed** `TRAFFIC_HABITS.startAway`, `TRAFFIC_HABITS.apart` (themes/starter/content/vehicles.ts); tries **hard-coded** `CAR_TRIES` (src/sim/vehicle.ts): engine). It gets one of six paints. Traffic draws from its own random stream.

**Roads.** Streets are 6 tiles wide every 26 tiles both ways. Across a street the first two tiles are the curb (parked cars), then one lane each way: south- and westbound nearer the curb, north- and eastbound further out (right-hand traffic). Crossings are the nodes of the road graph; a crossing a park took over is gone, and a street a park, merged block or market lane closed is not driven.

**Speeds.**

| | Value | Kind |
|---|---|---|
| Cruising traffic | 5.2 m/s (260 mm/tick) | **tunable** `VEHICLE.cruise`, Tuning > Traffic > Driving > "Cruising speed" |
| Fleeing traffic | 8.4 m/s | **tunable** `VEHICLE.flee`, Tuning > Traffic > Fleeing > "Fleeing speed" |
| Any driven car (squad, police, gang, fire engine, ambulance) | 8 m/s | **tunable** `VEHICLE.drive`, Tuning > Traffic > Driving > "Squad car speed" |
| Speeding up | 3.2 m/s each second (8 mm/tick per tick) | **fixed** `VEHICLE.accel` |
| Braking | 8 m/s each second (20 mm/tick per tick) | **fixed** `VEHICLE.brake` |
| Round a bend | no faster than its grip holds the bend: sideways pull at most 4 m/s each second (about 3.7 m/s on full lock, 5.3 m/s on half lock) | **fixed** `VEHICLE.lateral` |
| Edging between two moves on different locks | at least 1.6 m/s | **tunable** `VEHICLE.shuffle`, Tuning > Traffic > Driving > "Turning-round speed" |
| Backing up | at most 1.6 m/s | **tunable** `VEHICLE.shuffle`; **fixed** cap `VEHICLE.reverse` (2 m/s) |

**Route choice (ordinary traffic).** Each traffic car drives to the next crossing and picks a way out of it among straight on, left and right (only streets that are open). Straight on is twice as likely as each turn. With no way out it turns round. A car that has turned round inside a crossing whose street ahead is closed chooses at that crossing; a car with no crossing ahead (a dead end) turns round where it stands. Turning round, its route becomes the other lane back to the crossing behind it and on out of that crossing along an open street, chosen the same way (back the way it first came only where nothing else is open); it gets onto that lane by turning round in goes (6.8a).

**Stopping, each tick, for every moving car**, looking along the way it is about to drive: the moves it is making (6.8a) while they go the way it is going, then straight on; otherwise round the bend it is steering. The way is followed in 25 cm steps; at each, it looks at what its front half would sweep there. On a straight this is the same lane ahead as a plain look straight on; round a bend it is where its nose will swing.

1. Someone on foot within 3.2 m ahead and within 1.3 m of the car's line (**tunable** `VEHICLE.footAhead`, Tuning > Traffic > Stopping > "Stops for people within"; 1.3 m **fixed** `TRAFFIC_HABITS.footSide`) stops it. People who are dead, aboard a vehicle, on a raised level, or of a kind the driver may run over (6.9) do not count. A car within 6.5 m ahead that is itself held up by someone on foot counts the same.
2. Otherwise another car within 6.5 m ahead and within 1.7 m of its line (**tunable** `VEHICLE.carAhead`, Tuning > Traffic > Stopping > "Stops behind a car within"; 1.7 m **fixed** `TRAFFIC_HABITS.carSide`) stops it. Parked cars at the curb are further than 1.7 m from the lane and do not count; a car parked in the lane (abandoned, burnt out) does.
3. Held up by a car: after 3 s of waiting (**tunable** `VEHICLE.waitPast`, Tuning > Traffic > Stopping > "Squeezes past after") it squeezes past, ignoring cars ahead for 1.5 s (**tunable** `VEHICLE.pastFor`, Tuning > Traffic > Stopping > "Squeezes past for"). It never squeezes past people.
4. Held up by people: the car stands still with no squeeze. After 4 s (**tunable** `VEHICLE.turnAfter`, Tuning > Traffic > Stopping > "Turns round after") ordinary traffic turns round and goes another way. Police, gang and emergency cars and cars agents drive keep waiting (a police, gang or emergency car that was bringing a crew unloads instead, 6.11).
5. A car whose agent driver is on Hold stands still until released.

**Fleeing.** Every 10 ticks (offset by the car's id) each traffic car looks for a frightening incident (fear range above 0) less than 2 s old within its fear range plus 10 m (**tunable** `VEHICLE.fearExtra`, Tuning > Traffic > Fleeing > "Scared from further by"). It then flees for 12 s (**tunable** `VEHICLE.fleeFor`, Tuning > Traffic > Fleeing > "Flees for"), restarted by each new scare, at fleeing speed. If it was not already fleeing and was heading towards the incident, it turns round at once. While fleeing, at each crossing it takes the way out whose next crossing is furthest from the incident. Only the first matching incident is used. Since sirens and car fires are frightening kinds, traffic also flees police sirens and burning cars within 22 m.

**Facing.** A car faces the way it drives and turns only by steering (6.8a); it never moves sideways or turns on the spot.

**Cars and people on foot.** Moving cars are not obstacles on the map: walkers path as if they were not there. Only parked cars and wrecks block the map (6.13).

### 6.8a Driving: steering, corners and turning round

Chris, 2026-12-15: "The cars currently behave more like a hovercar, magically doing 180s and shifting sideways. I'd like to explore proper driving mechanics with just a front-wheel steering and the need to do K-turns or U-turns." Every moving car (traffic, squad, police, gang, emergency) drives this way.

**The car.** Only the front wheels steer, so a car turns about its rear axle, 1.3 m behind its middle (**fixed** `VEHICLE.axleBack`): the rear follows inside the front's track and the nose swings wide. Its tightest circle is 3.5 m at the rear axle, on full lock (**tunable** `VEHICLE.turnRadius`, Tuning > Traffic > Driving > "Tightest turn"). The driver turns the wheel from straight to full lock in 0.5 s (**tunable** `VEHICLE.steerTicks`, Tuning > Traffic > Driving > "Wheel to full lock in"); stopped, it can turn the wheel where it stands. Wheels 2.5 m apart front to back and 1.5 m side to side (**fixed** `VEHICLE.wheelBase`, `VEHICLE.track`).

**Keeping to the road.** Its four wheels and its middle stay on road tiles, and its body (corners and sides, 15 cm inside its outline) stays clear of anything that blocks (buildings, parked cars, wrecks) and inside the map; its body may hang over the curb, as a real car's does. No step it drives takes it further off the road than it already is: a step that would is not made, and the car stops and plans its way on from where it stands (below). A car driving along its route that is about to run off the road within its stopping distance steers the least amount off its course that keeps it on (trying 8 steps of lock either way), and with none it brakes.

**Along its route** a car steers for a point on its route 4 m ahead plus 0.4 s of its speed (**fixed** `VEHICLE.look`, `VEHICLE.lookTicks`), the curvature that would carry its rear axle through that point (pure pursuit). It slows for bends to the speed its grip holds them, for corners further on to 2 m/s by them (**fixed** `VEHICLE.turnSpeed`), and for the next corner to the speed its planned moves round it start at.

**Planned moves.** Where a car cannot simply steer round (a corner, or turning to go back the way it came), it plans a series of moves. First, where the way to go is within 120 degrees of the way it faces, it looks for one sweep forward, steering as it goes: straight, half lock or full lock, changing as it rolls (a lock move turns it 15 degrees, a half-lock move is twice as long and turns it as much), among at most 3,000 places (**hard-coded** `SWEEP_WITHIN`, `SWEEP_NODES`, src/sim/carTurn.ts: engine). With no sweep, it turns in goes: forward and back, each go one arc on full lock or straight, the wheel turned before it sets off and held there to the end of the go (Chris, 2026-12-21: "Wheels should be turned before the car moves to get the tightest arc throughout the whole forward or backward movement"). Either way it takes the cheapest series by distance (a metre back costs as much as 1.4 forward; each change between forward and back costs as much as 2.5 m; each change of lock a little) that leaves it facing within 15 degrees of the way it is to go, within 60 cm of the line of its lane out where it has one, with 2 m of road straight ahead. Each move keeps its wheels and middle on the road and its body clear by 10 cm more than the drive step checks (and 40 cm clear of anyone on foot within 16 m it would stop for), so a car that drives its plan a little off line still keeps to the road. The search looks within 16 m of where the car starts and at no more than 8,000 places (30,000 for a crossing's own moves, worked out once) (**hard-coded** `LIVE_NODES`, `MOST_NODES`, src/sim/carTurn.ts: engine). In a wide crossing the plan is one sweep; at a tight one it swings wide first or takes the corner in two or three goes; in a street a turn round is a three-point turn, or more points where the street is narrow.

- **Corners.** For each turn at a crossing (in from one street, out along another) the plan is worked out once, from where the turn starts: the lane in, 5 m short of the crossing, facing along it. It is worked out again only if the road, the map's edge or what blocks next to the road within 19 m changes; crossings whose surroundings are alike share one set of moves. A car reaching that place on its lane (within 40 cm of it across the lane, facing within about 5 degrees of along it) takes those moves, rolling on to them without stopping. A car that comes up anywhere else stops first and plans its own moves round from where it stands.
- **Turning round.** A car whose way to go is behind it, or that is stopped where it has no room to drive on, or whose last step was refused, stops (if it is moving) and plans from where it stands. With no plan found, it tries again 1 s later, backing straight up meanwhile where its way is behind it and there is room.
- **Driving the moves.** Going forward it goes as fast as its grip holds each move's bend, slowing in time for the bends after it, to a stop where it changes between forward and back, and, in a plan in goes, wherever the wheel changes (so every go is driven on one lock, set while it stands; a car rolling up to a crossing's moves in goes stops at their start first). Rolling on from one move into the next on another lock, the wheel swings over steadily along the last 40 cm of the one and the first 40 cm of the next (**fixed** `SWING_MM`, src/sim/driving.ts: engine), and the car is slow enough for the wheel to swing that fast (at least 1.6 m/s). Going back it goes at 1.6 m/s. Stopped between two moves, it turns the wheel to the next move's lock before it sets off, and checks that the rest of its moves still keep to the road from where it really stopped; if not, it plans again from there. While making its moves its route waits; once they are done it drives on along its route from the way out of the corner.

Why: a car is a kinematic bicycle (speed, facing, steering) so it cannot slide sideways or spin on the spot; plans are a search over a lattice of short moves turned to the car's own facing, so each move ends exactly where the car really gets to; corner plans are worked out once per crossing so the many cars that take the same corner cost nothing and do it the same way every time (decisions.md, 2026-12-20, Front-wheel steering for every car).

Why: "Traffic uses its own RNG stream so turning choices don't shift other sim randomness" and "Curb parking only (road tiles 0 to 1) so crossings stay clear for traffic" (decisions.md, 2026-12-13, Vehicles v1). Cars never drive through people because a car that stopped for agents "then after a couple of seconds drove through them like ghosts"; the squeeze-past now applies only to cars, and after turnAfter ordinary traffic turns round (decisions.md, 2026-12-13, Cars never drive through people).

Code: themes/starter/content/vehicles.ts trafficFor; src/sim/vehicle.ts spawnTraffic, placeCar; src/sim/driving.ts planTraffic, chooseWayOut, blockedAhead, turnRound, fleeIncidents, stepVehicles, steerAndPace, crossingPlan, planPace, moveCar; src/sim/carTurn.ts planTurn, bodyOff, carStep; src/sim/roadNetwork.ts.

## 6.9 Cars the squad takes and drives; running people over

**Which cars can be taken.** Only ordinary cars (parked from the map, or traffic) that are not burning, not wrecked, not full and not bringing a crew. Police cars, gang cars, fire engines and ambulances cannot be taken. A car has 4 seats; the first agent in drives (**fixed** `VEHICLE.seats`; the client also assumes 4, src/client/boarding.ts, enterCar). Body size is 4 m by 1.8 m (**fixed** `VEHICLE.length`, `VEHICLE.width`).

**Getting in (Enter command: tap a car with agents selected).**

1. Each selected living agent on foot drops any location order, attack focus, fetch and route, and walks to the walkable tile nearest the car.
2. Each tick it checks the car is still takeable (else it gives up). Within 3 m of the car (**tunable** `VEHICLE.board`, Tuning > Traffic > Driving > "Get in from") it climbs in. Otherwise it re-routes every 1 s, or whenever it has stopped, so it can chase a moving traffic car.
3. Climbing in: a parked car is lifted off the map (no longer an obstacle); the car becomes a driven car and stops dead (route cleared, speed 0, fleeing cleared). The agent is added to the riders, stands at the car's centre at ground level, and loses its target.
4. Agents beyond the free seats give up when the car is full ("the rest wait beside it").

Traffic has no driver unit: a traffic car the squad takes simply becomes theirs. A new move, attack, pick-up, location or loot order to an agent on foot cancels its walk to the car.

**Driving (Move command while aboard).** Any rider given a move order sends its car (once per car) to the road point nearest the target; riders stay in the car when it gets there and it stands with speed 0. The route:

1. The target is put on the nearer street (the column or row it is closest to), clamped to the map. If that stretch is closed, the other street is used; if both are closed (a park), the car stops at the nearest crossing that still has an open way out.
2. If the car is already on that street and the way there is open, it drives straight along it (turning round first if needed).
3. Otherwise a breadth-first search over crossings, from the next crossing ahead in either direction along its current street (so it may turn round first), picks the shortest route by distance to the first crossing, plus one block per crossing, plus the distance from the last crossing to the target. It turns through crossings in the proper lanes.
4. With no road grid at all, the car does not move.

A Stop order to a rider clears its car's route, and the car stops at once. A held driver keeps the car standing. Agents in a car do no thinking of their own (no moving off, cover seeking or chasing). Agents aboard still give the squad sight from where the car is. Gangs and police do not notice agents aboard a vehicle (their noticing skips riders, chapters 4 and 5), but once alerted they may shoot at them.

**Who the driver runs over.** Each tick every driven car whose first rider is an agent takes its run-over rule from that agent's stance:

| Driver's stance | Rule | Runs over | Kind |
|---|---|---|---|
| Covert | 0 | nobody (stops for anyone) | **tunable** `stance.covert.runOver`, Tuning > Agents > Stances > "Covert: runs people over" |
| Engage | 1 | gang members and police; stops for civilians and agents | **tunable** `stance.engage.runOver`, Tuning > Agents > Stances > "Engage: runs people over" |
| Pursue | 2 | gang members, police and civilians; never agents | **tunable** `stance.pursue.runOver`, Tuning > Agents > Stances > "Pursue: runs people over" |

Cars without an agent driver (traffic, police, gang, emergency) never run anyone over. People of a kind the driver runs over are ignored when deciding whether to stop (6.8), so the car drives on.

**Running someone over.** Each tick, for each driven car with a rule above 0 moving at 2.4 m/s or more (**tunable** `VEHICLE.hitSpeed`, Tuning > Traffic > From the car > "Hurts from"), everyone alive, on foot, at ground level, of a kind it may hit, and within the car's body plus 0.4 m:

1. Takes damage = speed in mm/tick x 280 / 100 (**tunable** `VEHICLE.hitDamage`, Tuning > Traffic > From the car > "Hit damage"; 1120 at the full 8 m/s). This bypasses the burst guard and the fight-pace damage scaling (combat chapter).
2. Is thrown 2.2 m to the side the car was passing them on, onto the nearest walkable tile, and stops.
3. The driver becomes wanted for 20 s (**tunable** `POLICE.wanted`, Tuning > Police > Wanted > "Wanted for"); a "Hit by a car" incident happens at the victim's spot (police are called).
4. The car keeps 70 % of its speed (**fixed** `VEHICLE.hitKeepPct`) and takes 120 damage (**fixed** `VEHICLE.hitSelf`), which can set it on fire (6.12). Several people can be hit in one tick until the car stops being a driven car.

Hurting a civilian or officer this way earns the squad wanted points (chapter 4).

**Edge case.** A rider killed inside a car stays aboard (nothing removes them), so a dead driver still counts as the driver for the run-over rule. A dead rider gets out only when the car catches fire or explodes, and counts as a body only then.

Why: run-over rules live on the stance and become a per-car kind mask each tick, "so vehicle.ts needs no unit constants"; a run-over "makes the driver wanted and raises a 'crash' event (police come)"; "Police/gang/wrecked/burning cars can't be boarded (hotwiring is pushed back)" (decisions.md, 2026-12-13, Cars: damage, run-overs, drive-bys, arrivals).

Code: src/sim/riding.ts applyEnter, boardThink, walkToCar, driveCars; src/sim/driving.ts planDrive, setRoute; src/sim/orders.ts applyCommand ('move', 'stop'); src/sim/carDamage.ts setRams, runOvers; src/client/boarding.ts carAt, enterCar.

## 6.10 Shooting from and into cars

- **Who may shoot from a car:** an agent passenger always; the agent driver only while the car is standing still (speed 0); never a wrecked car's riders. Police and gang members in a car never shoot (they get out first). Whether an agent actually opens fire still follows its stance (Covert holds fire, combat chapter).
- **Accuracy:** a shot from a moving car has its hit chance cut to 55 % of normal (**tunable** `VEHICLE.driveBy`, Tuning > Traffic > From the car > "Drive-by accuracy"). From a standing car it is normal. Because the driver only fires when stopped, the cut only ever applies to passengers.
- **Shooting into a car:** anyone in a car that still exists can be targeted. A hit on a rider in a car that is not a wreck passes 30 % of its damage to the rider (**tunable** `VEHICLE.passThrough`, Tuning > Traffic > Damage > "Shots through to riders"); the car takes the other 70 %, blamed on the shooter.
- **Stray rounds:** a missed shot lands up to 1.2 m from its target; if that point is on a car body (plus 0.2 m) the first such car, other than the shooter's own, takes the weapon's full damage. "Fire here" rounds aimed at a spot (agents' location order) that land on a car do the same (combat chapter).

Why: vehicles v1 had riders unable to fire as the "simplest safe rule for now, revisit if drive-by fights are wanted" (decisions.md, 2026-12-13, Vehicles v1); this was later replaced: "isEnemy lets an agent fire from a car if a passenger, or the driver once stopped; riders are targetable. Accuracy x driveBy% while moving" (decisions.md, 2026-12-13, Cars: damage, run-overs, drive-bys, arrivals).

Code: src/sim/lineOfFire.ts isEnemy, firesFromCar; src/sim/fighting.ts shoot, applyDamage, fireAtSpot.

## 6.11 Getting out of a car

- **Exit command (Exit car button or I):** each selected rider leaves its car. If nobody is left, the car parks where it stands (even in a lane, even while moving) and is stamped onto the map as an obstacle. If riders remain, it keeps driving its route with the next rider as driver.
- **Where they get out:** the i-th person getting out of a car (counted among those leaving that car together) goes to a spot 2.2 m to the left or right of the car's centre (alternating), 0.6 m behind or ahead of the centre (the first pair behind, the next pair ahead), snapped to the nearest walkable tile (**fixed** `TRAFFIC_HABITS.exitSide`, `TRAFFIC_HABITS.exitBack`, `TRAFFIC_HABITS.exitAlong` (themes/starter/content/vehicles.ts)). They face the car's way and stop.
- **Post:** an agent getting out has its post set at the spot it got out (the place it returns to once a fight is over, see the agents chapter).
- **Bail-out:** when a car catches fire everyone gets out the same way (6.12); the post is set there too.
- **Unloading a crew (police, gang, fire engine, ambulance):** a car bringing a crew unloads when it reaches the end of its route, or after being held up by someone on foot for more than 4 s (**tunable** `VEHICLE.turnAfter`, Tuning > Traffic > Stopping > "Turns round after"). Everyone gets out at exit spots and the car parks. What the crew does next (police siren and search, gang alert) is in chapters 4 and 5; for a fire engine or ambulance the call moves on to "on scene" (6.14).

Code: src/sim/riding.ts applyExit, unloadCar; src/sim/police.ts arrivals; src/sim/vehicle.ts exitSpot; src/sim/unit.ts setPost.

## 6.12 Car damage, fire and explosions

**Strength.** Every car starts with 3000 points (**tunable** `VEHICLE.hp`, Tuning > Traffic > Damage > "Car strength"; a car takes the value current when it is made, so parked and starting traffic cars change only in the next city).

**What wears it down:** stray rounds and Fire here rounds that land on it (the weapon's damage at the distance it flew, chapter 3), the car's share of hits on its riders (70 %), its own run-overs (120 each), and blasts from other cars. A wreck takes no more damage. The last unit to damage a car is remembered for blame.

**Catching fire.** When strength falls to 1200 or below (**tunable** `VEHICLE.burnAt`, Tuning > Traffic > Damage > "Catches fire at"), so after 1800 damage at default values:

1. The car is on fire.
2. Everyone gets out (bail-out): if it was still bringing a crew, the crew unload first as normal (6.11); then every remaining rider, living or dead, is put out at exit spots and stops (posts set there).
3. A traffic car also lets out its driver: a new civilian appears at the first exit spot, fleeing to a point 25 m straight away from the car (**fixed** `TRAFFIC_HABITS.bailRun` (themes/starter/content/vehicles.ts)).
4. The car parks where it is and is stamped onto the map.
5. A "Car fire" incident happens there (not reported to the police), and another every 8 s while it burns (**fixed** `TRAFFIC_HABITS.fireEvery` (themes/starter/content/vehicles.ts)).

Agents cannot stay in a burning car.

**Exploding.** A car that has burned for 20 s (**tunable** `VEHICLE.burnFor`, Tuning > Traffic > Damage > "Burns for") explodes unless a fire crew has put it out (6.14):

1. It becomes a wreck (strength 0). An "Explosion" incident happens there (police are called).
2. Blame goes to the unit that last damaged it, if it still exists; otherwise to no one (a stand-in civilian at the car).
3. Anyone still inside (normally nobody, since riders bail out) is thrown out at exit spots and takes 2200 damage (**tunable** `VEHICLE.blastInside`, Tuning > Traffic > Damage > "Blast damage inside").
4. Everyone else alive, on foot and at ground level (not on a roof, walkway or platform, not aboard any vehicle) within 8 m (**tunable** `VEHICLE.blast`, Tuning > Traffic > Damage > "Blast radius") takes 1500 x (8 m - distance) / 8 m (**tunable** `VEHICLE.blastDamage`, Tuning > Traffic > Damage > "Blast damage"): 1500 right beside it, nothing at 8 m.
5. Every other car that is not a wreck within 8 m plus half a car length (10 m) takes 1500 x (10 m - distance) / 8 m (**tunable** `VEHICLE.blastCars`, Tuning > Traffic > Damage > "Blast damage to cars"), so up to about 187 at the centre, blamed on the same unit. That can set it on fire, and it then burns and explodes in turn (a chain reaction, one fire time later each).

Blast and run-over damage go through the normal damage rule, so an agent to blame earns wanted points for civilians and officers hurt (chapter 4).

**Wrecks** and burning cars stay as parked obstacles (6.13), still giving half cover. Both draw onlookers (6.5); a burning car also draws a fire engine (6.14).

Why: "Car blasts deadly (Chris: being in a car when it finally explodes should be really high damage for occupants and anyone nearby)": blast 6 to 8 m, blastDamage 90 to 150, blastInside 220; "Chris chose to keep the automatic bail-out ('Keep auto jump-out'), so agents can't stay in a burning car" (decisions.md, 2026-12-13, Car blasts deadly). Damage sources and ignition rules: decisions.md, 2026-12-13, Cars: damage, run-overs, drive-bys, arrivals.

Code: src/sim/carDamage.ts carDamage, damageCar, igniteCar, bailOut, parkCar, carFires, explodeCar; src/sim/fighting.ts applyDamage, shoot, fireAtSpot.

## 6.13 Parked cars as cover

A parked car (from the map, abandoned by its riders, burning, or a wreck, or a crew car that has unloaded) is stamped onto the map: every tile whose centre lies under its body (except tiles already blocked and the map's border) becomes a blocked, low obstacle 1.5 m high (**fixed** `CAR_HEIGHT`, themes/starter/content/world.ts). Low obstacles give half cover and can be shot over (cover rules are in the combat chapter). When agents climb into a parked car, or an emergency vehicle drives off, those tiles are freed. Moving cars are never stamped.

Map generation puts parked cars only along the curbs, never in crossings (map chapter).

Code: src/sim/vehicle.ts stamp, applyCells, unstamp, parkedFromMap.

## 6.14 Emergency services: fire engines and ambulances

Only when **setting** "Settings > Fire engines and ambulances come out (next city)" (`settings.ems`, default on; world option `opts.ems`, off in headless runs and the testing ground) is on.

**Calls.** Every 10 ticks (0.5 s, **hard-coded** `TWICE_A_SECOND` (src/sim/unit.ts): an engine work budget, emsStep in src/sim/emergency.ts):

- A **fire call** is made for each burning car that has none yet. It is due 4 s later (**tunable** `EMS.fireDelay`, Tuning > Traffic > Emergency services > "Fire engine sets off after").
- An **ambulance call** is made at each casualty who is not within 25 m (**tunable** `EMS.scene`, Tuning > Traffic > Emergency services > "Scene size") of an ambulance call that is not yet leaving. It is due 15 s later (**tunable** `EMS.ambulanceDelay`, Tuning > Traffic > Emergency services > "Ambulance sets off after").

A casualty is anyone dead (gang members and officers included), or a hurt civilian or officer, except: agents (never), people aboard a vehicle, people already seen to by a paramedic, and fire crews and paramedics themselves. Hurt gang members are not casualties.

**Setting off.** When a call is due:

1. A fire call whose car is gone, put out or already exploded is dropped.
2. If 3 vehicles are already out (driving in or on scene; fire engines and ambulances together, **tunable** `EMS.max`, Tuning > Traffic > Emergency services > "Most out at once"), or there was gunfire or an explosion within 30 m of the call in the last 10 s (**tunable** `EMS.safeReach`, Tuning > Traffic > Emergency services > "Wait while shooting within"; **tunable** `EMS.safeFor`, Tuning > Traffic > Emergency services > "Quiet needed"), it tries again 2 s later (**fixed** `TRAFFIC_HABITS.retry` (themes/starter/content/vehicles.ts)).
3. Otherwise a fire engine or ambulance appears on a lane about 45 m from the scene (**tunable** `EMS.arriveFrom`, Tuning > Traffic > Emergency services > "Fire engines and ambulances start"; nearer than police and gang cars come from, so a fire engine taking the corners on its way as a real one would still reaches a burning car in time) and is routed by road to it like a squad car (6.9). If no such car can be placed or routed, the call is dropped. The spot is the best of 24 random lane points whose straight-line distance is nearest to 45 m and at least 7 m from any other car (**fixed** `TRAFFIC_HABITS.arriveApart` (themes/starter/content/vehicles.ts); 24 tries **hard-coded** `CAR_TRIES` (src/sim/vehicle.ts): engine).
4. Its crew of 2 (**tunable** `EMS.crew`, Tuning > Traffic > Emergency services > "Crew per vehicle") ride in it: civilians with a job (firefighter or paramedic) who walk at 4.4 m/s. They ignore incidents, onlookers and police cordons.

It drives at the driven-car speed with a siren, and it unloads at the end of its route or after being held up by people for 4 s (6.11). The call is then on scene.

**On scene.** Each tick, the living crew work, unless the crew is all dead or 2 minutes have passed on scene (**fixed** `EMS.maxOnScene`, 2400 ticks), which ends the job.

- **Firefighters:** if the car is gone, out or exploded, the job is done. While there was gunfire or an explosion within 30 m of the car in the last 10 s, they wait. Each firefighter within 7 m of the car (**tunable** `EMS.sprayReach`, Tuning > Traffic > Emergency services > "Spray reach") stops, faces it and adds one tick of spraying; one further off walks to a point two thirds of its current distance from the car. When 120 crew-ticks of spraying are done (**tunable** `EMS.douse`, Tuning > Traffic > Emergency services > "Spraying to put a fire out", shown as 6 s: 6 s for one firefighter, 3 s for two), the fire is out: the car becomes a burnt-out wreck (strength 0) and never explodes.
- **Paramedics:** while there was gunfire or an explosion within 30 m of the call in the last 10 s, they wait. The job is done when no casualty is left within 25 m of the call. Each paramedic keeps its casualty while it still needs care, otherwise picks the nearest casualty no crewmate has claimed. Further than 1.5 m away (**fixed** `EMS.tendReach`) it walks there; within reach it stops, faces them and works for 5 s (**tunable** `EMS.tend`, Tuning > Traffic > Emergency services > "Time with each casualty"). Then the casualty is seen to: a living one is healed to full health, a dead one is covered (a covered body draws fewer onlookers, 6.5).

**Leaving.** After the job the crew stop where they are and hang about for 10 s (**fixed** `EMS.linger`). If their vehicle is still usable (not gone, not burning, not a wreck), each crew member further than 3 m from it walks back; once all are within 3 m, or 30 s more have passed (**fixed** `TRAFFIC_HABITS.crewWait` (themes/starter/content/vehicles.ts)), the living crew and the vehicle are removed from the map. If the vehicle is not usable the living crew vanish straight after the 10 s and the wreck stays. Dead crew stay as bodies.

**Danger to crews.** Crew members are civilians: nobody targets them with gunfire, and an attack order cannot name them, but car blasts and run-overs hurt them. Their vehicles take damage like any car (stray rounds, blasts) and can burn and explode.

**Edge cases.** Crews walk on the ground only, so a casualty on a roof, walkway or platform is reached only if a ground tile within 1.5 m (measured flat) exists; otherwise the paramedic keeps trying until the 2-minute limit. Unclear from the code: the in-game help says of crews "anyone can shoot them", but nothing in the sim lets a unit fire at a civilian (6.2).

Code: src/sim/emergency.ts emsStep, fightFire, tendCasualties, crewCar, crewOf; src/sim/carDamage.ts gunfireNear; src/sim/fighting.ts casualty; src/sim/vehicle.ts arrivalCar; src/client/loop.ts (sirens).

## 6.15 Police and gang cars

Police squads and gang backup can drive in by car (blue and white police cars, purple gang cars) when **setting** "Settings > Police and gang backup drive in by car (next city)" (`settings.arrivals`, default on; world option `opts.arrivals`) is on. They use the same arrival car (6.14 step 3), drive at the driven-car speed, wait for people in the road instead of turning round, unload as in 6.11 and cannot be taken by agents. Officers and gang members in a car cannot shoot but can be shot (70 % to the car). When they come, how many, and what they do after getting out: chapter 4 (police) and chapter 5 (gangs). In the testing ground a "Police car" can be placed by hand; it starts about 30 m off (**fixed** `PLACED_CAR_FROM`, themes/starter/content/vehicles.ts).

Why: arrivals are a world option, "default off headless, on in the client, so old police timings/tests hold" (decisions.md, 2026-12-13, Cars: damage, run-overs, drive-bys, arrivals).

Code: src/sim/vehicle.ts arrivalCar; src/sim/police.ts dispatchPolice, arrivals; src/sim/gangs.ts gangBackup; src/sim/riding.ts unloadCar.

## 6.16 The raised railway and expressway

**When a city has them.** A city whose street grid has at least 20 blocks (**fixed** `TRANSIT_MIN`, themes/starter/content/world.ts; every selectable city size, 128 m and up, has 25 or more) gets one raised railway along one whole open street on a random axis, and one raised expressway along a whole open street on the other axis. A street counts only if it is open road from edge to edge, so in principle a city could lack one. The testing ground forces a railway (world option `opts.rail`) and has no expressway. Map generation details are in the map chapter.

- Rail deck height 6 m (**fixed** `RAIL_HEIGHT`, themes/starter/content/world.ts), expressway 9 m (`SKYWAY_HEIGHT`). Pillars stand on both pavements every 12 tiles and are blocked tiles.
- **Stations:** in a city, on every other block stretch (the 2nd, 4th, ... along the line); in the testing ground on every block. A station has a platform on each side of the line, each its own entry. A platform is a raised layer at deck height over the pavement and the kerb lane, as long as fits (shortened by 0, 3 or 6 tiles at each end if furniture is in the way), with a stair head at each end and a stair landing beyond it. A platform's "door" is the kerb tile at its middle, beside the track.
- **Tracks:** two. Track 0 runs with the street (south or east) and stops only at the platforms on the west or north side; track 1 runs against it and stops only at the east or south platforms.

**Expressway traffic** is scenery: cars at 13 m/s, one per 26 m per lane, both ways, looping (**fixed** `SKYWAY`, themes/starter/content/world.ts). They are not sim units, give no cover and cannot be driven on or reached.

Why: transit runs "to a timetable, a pure function of map and tick (transit.ts), so they need no state, hash or snapshot" (decisions.md, 2026-12-13, Raised railway and expressway). A platform per track because trains stopped at a station on the opposite track and tapping a train sent agents to the other station (decisions.md, 2026-12-13, A platform per track).

Code: src/sim/mapRaised.ts addWalkways (addTransit); src/sim/transit.ts servesLane, stationMid, skyCarsAt.

## 6.17 Train timetable

Each track has at most one train at a time, worked out from the map and the tick alone. Train numbers (all **fixed** `TRAIN`, themes/starter/content/world.ts):

| | Value |
|---|---|
| Speed | 10 m/s (500 mm/tick) |
| Stop at each platform | 8 s (160 ticks) |
| Pause off the map between runs (city) | 15 s (300 ticks) |
| Carriages | 2, each 8.4 m long, 0.8 m apart |
| Turning round at the buffers (testing ground) | 5 s (100 ticks) |

**City line (through running).** A train enters from beyond one end of the map, runs the whole street, stops with its middle at the middle of each platform beside its track for 8 s, leaves at the far end, and is off the map for 15 s. One cycle is the run time plus 8 s per platform served plus 15 s; track 1's cycle is offset by half a cycle from track 0's. Measured with every platform present: about 46 s on a 128 m city, 60 s on 192 m and 75 s on 256 m. While the train is off the map that track has no train.

**Short line (testing ground).** Two trains never leave the map. Each runs one track to buffers 1 m in from the end (keeping the whole train on the map), waiting at each platform, waits at the end, then over 5 s slides across to the other track, turning round halfway, and comes back. Both tracks' runs are padded to the same length so each track always has exactly one train and both swap at once.

Code: src/sim/transit.ts trainProgress, trainState, shuttleRun, shuttleHalf, shuttleState, carriageAt, trainsAt.

## 6.18 Boarding, riding and getting off trains

**Boarding (tap a train with agents selected).** The client picks the station: among platforms beside the tapped train's track, the one nearest the selected agents' average position, skipping that track's last platform on a city line (a train at the end of its run takes nobody) unless it is the only one. It then issues a Board order for that station and track. Toasts explain the choice ("head back one station", "Waiting on the platform", "Climbing to the platform").

1. Each selected living agent on foot drops its location order, attack focus, fetch, loot list, route and pace, and walks to the platform's door (climbing the stairs).
2. Until it stands on that platform's layer it re-routes every 1 s whenever it has stopped.
3. On the platform, each tick: if a train of an allowed track stands at this platform and still has platforms ahead, the agent boards: it stops, loses its target and focus, and rides in a carriage (below).
4. Waiting on the platform, every 2 s an agent more than 4 m from the door that has stopped walks back to it.
5. Any later move, attack, pick-up, location or loot order, or Stop, cancels the trip to the train.

The Board order can allow either track (no lane given), but the client always gives one, and a train only stops at platforms beside its own track.

**Where riders sit.** A rider's position is a carriage's centre, every tick. Riders of the same kind and group share a carriage: the front or rear one, chosen from the lowest id among them (all agents are one group, so the whole squad rides together). On a short line the choice flips when the train turns round so they stay in the same physical carriage. Train riders count as at deck height (6 m) for sight and high ground.

**Getting off.**

- **Move order while aboard:** the rider picks, among the platform the train stands at (if any) and the platforms still ahead, the one whose door is nearest the target; it gets off there and then walks on to the target.
- **Exit command (Get off button or I):** off at the platform the train stands at, or else the next one ahead; it stays on the platform. If there is none ahead, it rides to the end.
- **End of the line:** on a city line everyone still aboard gets off at the train's last platform. On a short line the platforms of the other track count as ahead (the train comes back), so nobody is put off; riders are moved across to the other track at the moment the trains swap.
- If the train has left the map (should a rider still be aboard), they are put on the platform nearest them.

Getting off: riders are placed on the platform layer at the door, spread along the platform 1 m apart (up to 5 positions, -2 m to +2 m), stop, and have their post set there. If they have a target to walk to, they head for it and their post is set at the target instead. Dead riders are carried and put off the same way.

Who may board: only agents by order. Police and gangs are put aboard by the backup rules (6.19) or, in the testing ground, by tapping a train with Gang or Police picked (they get off at its next stop and stay on that platform). Civilians never ride trains.

Why: a rider has ride = -(track + 1) "so every on-foot rule that skips car riders skips them too" (decisions.md, 2026-12-13, Train boarding). A squad rides "in the carriage of its lowest-id member aboard, instead of splitting by id parity (there was never a capacity limit)" (decisions.md, 2026-12-14). The short line exists so "riders can stay aboard" (decisions.md, 2026-12-13, Trains part two).

Code: src/sim/riding.ts applyBoard, walkToPlatform, railThink, placeRider, rideTo, trainRiders, boardSquad, applyExit, driveCars; src/client/boarding.ts boardTap, trainUnder, exitSelected; src/sim/orders.ts applyPlace.

## 6.19 Fighting on and around trains

- **Shooting out:** anyone aboard a train (any kind) can shoot out of its windows. While the train is moving (not standing at a platform) hit chance is 60 % of normal (**fixed** `RAIL_RIDE.rideBy`, themes/starter/content/vehicles.ts).
- **Being shot:** riders can be targeted. A hit on a train rider does 35 % of its damage, at least 1 (**fixed** `RAIL_RIDE.passThrough`). The carriage takes no harm; trains cannot be damaged.
- **Carriages as cover:** a carriage body (8.4 m long, 2.6 m wide, from the deck up to 3 m above it) blocks a line of fire that crosses it at a height within that band, unless the shooter or the target is inside that carriage. It blocks fire only, not sight. A train standing in a station is therefore cover for people on the platform and the street.
- **Police and gang backup by train:** when police or gang backup is sent somewhere, it comes by train instead of by car if a train on the map still has a platform ahead within 30 m of the destination (**fixed** `RAIL_RIDE.arriveNear`). The squad is put aboard that train, gets off at that platform and walks to the destination. Carriages carrying them are tinted blue or red. When and how many: chapters 4 and 5.

Why: "Riding: anyone aboard shoots out (RAIL_RIDE.rideBy 60% while moving) and can be shot, the carriage stopping most of it (passThrough 35%) ... A carriage body (3 m on the deck) blocks lines of fire that cross it (trainBlocks, in fireClear; not sight)" (decisions.md, 2026-12-13, Trains part two).

Code: src/sim/lineOfFire.ts firesFromCar, floorOf, carriages, trainBlocks, fireClear; src/sim/fighting.ts shoot, applyDamage; src/sim/riding.ts trainArrival, boardSquad.

## 6.20 What the player sees of all this

Civilians, traffic, fire engines and ambulances, parked, empty or wrecked cars and the dead are shown wherever the map is shown (everywhere with fog Off or Intel only; on explored ground with Explored or Full). Police and gang cars with a crew aboard, living police and gangs, and who rides a carriage show only in the squad's sight. A unit aboard a car or train is never drawn as a figure: the vehicle stands for it. Trains and expressway cars are drawn wherever the deck under them is shown. Only cars shown can be tapped to get in.

Why: "Fog shows the city's life (Chris)" (decisions.md, 2026-12-14) and "One visibility rule for every actor" (decisions.md, 2026-12-14).

Code: src/client/visibility.ts; src/client/boarding.ts carAt.
