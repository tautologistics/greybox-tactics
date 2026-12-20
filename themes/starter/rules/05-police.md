# 5. Police and being wanted

This chapter covers the police: how trouble gets reported and squads are sent, how they arrive (by car, by train or on foot), the per-agent wanted time and the squad's wanted level (stars), what police notice and recognise and how that recognition wears off, who fights whom, how officers hunt, hold a cordon and leave, the testing ground's police posture and corrupt police, and the WANTED button.
Source: src/sim/police.ts, themes/starter/content/combat.ts (POLICE_RESPONSE, POLICE_HEAT, POLICE_AWARE, AWARE, UNIT_TYPES), src/sim/awareness.ts (coolHeat, alertGroup, awareness), src/sim/lineOfFire.ts (isEnemy, policeEngaging), src/sim/fighting.ts, src/sim/civilians.ts (addEvent), src/sim/riding.ts, src/sim/gangs.ts, src/sim/orders.ts, src/client/status.ts, src/client/tuning.ts, src/client/settings.ts.

## Police on or off, and the switches around them

- Police exist only when the world option `opts.police` is on (**setting** "Settings > Police" (`settings.police`, default on); in the sim itself the **world option** `opts.police` defaults to off, so tests and headless runs have no police unless they ask). The setting is read when a city is built, so a change applies on the next city or restart, although its label does not say "next city".
- With police off: nothing is reported, the wanted level is always 0, no wanted points are earned or drained, and the WANTED button and the agents' blue chip outlines never show. Agents still get a wanted time when they fire (gangs use it, see "Being wanted").
- **world option** `opts.dispatch` (default on; the testing ground turns it off): with it off no squad is ever called, neither by reported trouble nor by the wanted level. Police placed by hand still work.
- **setting** "Settings > Police and gang backup drive in by car (next city)" (`settings.arrivals`, default on), which becomes the **world option** `opts.arrivals` (sim default off): with it on, squads come by train or car; with it off they appear on foot near the scene. The testing ground runs with it off.
- **setting** "Settings > Corrupt police: cops side with the gangs against your agents (off: cops and gangs fight once a gang is shooting; next city)" (`settings.corrupt`, default off), which becomes the **world option** `opts.corrupt`. See "Corrupt police".
- The police posture (Stay out / Normal / Shoot on sight) is a testing ground control, see "Police posture".

Why: "`police` is a world option, off by default in the sim (tests, harness) and on by default in the client" (decisions.md, 2026-12-13 Police). Arrivals are a world option "(default off headless, on in the client) so old police timings/tests hold" (decisions.md, Cars, 2026-12-13). `opts.dispatch` exists because in the testing ground "police cars showed up on their own from the firefight and interfered"; Chris wanted "to control exactly what actors are engaged or added" (decisions.md, 2026-12-13).

Code: worldState.ts WorldOptions; spawning.ts createWorld; client/worldSetup.ts.

## The officer

Each officer is a unit of the police type (`UNIT_TYPES[2]`).

| Property | Value | Mark |
|---|---|---|
| Health | 70 | **tunable** `cop.hp`, Tuning > Police > Fighting > "Health" (applies to officers created after the change) |
| Sight (spotting) range | 26 m (26000) before the target's stance | **tunable** `cop.spot`, Tuning > Police > Wanted > "Sight range" |
| Target sense | 45 (0 shoots the closest, 100 the biggest threat) | **tunable** `cop.tactics`, Tuning > Police > Fighting > "Target sense" |
| Weapon rotation at wanted level 0 or 1 | pistol, shotgun, pistol | **fixed** `UNIT_TYPES[2].weapons` (themes/starter/content/combat.ts) |

- At levels 0 and 1 a new officer takes the next weapon in the rotation, counted by how many police units are already in the world's unit list (living, fallen, or aboard a car), so the rotation runs across squads, not within one. At level 2 and up the squad gets the level's kit instead (see "What each level brings").
- Officers carry one weapon each.
- Toughness, damage scaling, burst guard and the mission ramp (ENEMY_RAMP) apply to officers as to gang members; they are covered in the fighting chapter.
- Police groups are numbered from 1000 up (gang groups stay below 1000); several rules tell police from gangs by this.
- An officer does nothing on its own while riding a car or train; it thinks only once on foot.

Code: content/combat.ts UNIT_TYPES; loadout.ts equipNextWeapon; spawning.ts addUnit, createWorld (`nextGroup: 1000`); police.ts policeThink.

## Being wanted (per agent)

Every unit has a wanted time: it is wanted while the current tick is before its `wanted` mark. Separately, every attack starts an attack mark (`fired`) that gangs go by.

An attack is a shot at someone, a "Fire here" shot into a bare spot, throwing a frag, flashbang or sticky bomb (not smoke), a charge going off, or an agent's car running someone over. After any attack by someone who is not an officer:
- The attacker's attack mark runs for 20 s (400 ticks) (**tunable** `POLICE.wanted`, Tuning > Police > Wanted > "Wanted for"), seen or not. Gangs recognise a Covert agent whose attack mark is running (gangs chapter).
- The attacker is made wanted for the same 20 s only if the attack was on police (a shot at an officer, hit or miss; a "Fire here" shot landing within its splash of an officer; running an officer down), or a living officer on foot can see the attacker at that moment: within that officer's sight reach (the same reach as spotting, below, with the stance's notice factor for an agent and the shorter reach of a distracted officer) and with a clear line.
- A hit on an officer by anyone not an officer (a grenade or blast too) makes the attacker wanted.
- Damage to a police car (a hit, a stray round, Fire here, a blast) by anyone not an officer makes them wanted.
- Police attacks never make an officer wanted.
- Each new wanted-making attack restarts the 20 s from that tick.

So a fight with a gang out of police sight makes nobody wanted; officers who come to look at the gunfire (How trouble is reported) make the shooters wanted once they see them shooting.

What being wanted does:
- Police treat a wanted unit as armed and dangerous: they spot it, set off after it and shoot it (see "What police notice" and "Who fights whom").
- A wanted agent treats every officer as an enemy (see "Who fights whom").
- While any living agent is wanted, the wanted level is at least 1.

Why (2026-12-16 "Police hear trouble; wanted only for attacks on police or in their sight"): Chris, "I would also dial down the wanted level unless police are actually fired upon. Or their vehicles." Before, every shot by anyone made the shooter wanted, seen or not, though the Tuning help said "seen firing". The attack mark keeps gangs recognising a Covert agent who just fired, which the wanted time used to do. Earlier: "firing any gun makes the shooter `wanted` for 400 ticks; police treat wanted units as enemies and wanted units treat police as enemies" (decisions.md, 2026-12-13 Police). Run-overs make the driver wanted (decisions.md, Cars, 2026-12-13).

Code: police.ts noteAttack, policeWitness, wantedBy; fighting.ts shoot, fireAtSpot, applyDamage; grenades.ts; carDamage.ts carDamage, runOvers.

## How trouble is reported

Police are called by events, not by sight. An event kind with the `police` flag brings a squad when it is reported (**fixed** `EVENT_KINDS[i].police`, themes/starter/content/events.ts):

| Event | Reported |
|---|---|
| Gunfire | yes |
| Explosion | yes |
| Alarm | yes |
| Hit by a car (crash) | yes |
| Police siren | no |
| Car fire | no |

1. An event happens (addEvent). It is reported only if its kind has the police flag, the event was raised as reportable, and police are on.
2. Not reportable: gunfire from an officer's own guns ("police shots don't call more police"), and car fires.
3. Reportable sources include agents' and gang members' gunfire, a car exploding, a run-over, the mission's alarm when the target goes down, the random city events (one every 25 s, **fixed** `INCIDENT_EVERY`, themes/starter/content/events.ts, when incidents are on) and events made by hand in the testing ground.
4. Gunfire makes one event per burst and place: no new gunfire event is made if one was made within 12 m in the last 1.5 s (30 ticks) (**fixed** `GUN_NOISE_MERGE` (themes/starter/content/combat.ts)). That earlier event can be an officer's own unreported gunfire, in which case the nearby shot is not reported either.

When trouble at a point is reported:
1. If the police posture is Stay out, nothing happens.
2. Every police squad on a scene (not already leaving) hears it if its scene point is within 40 m of the trouble (**tunable** `POLICE.scene`, Tuning > Police > Response > "Fresh trouble keeps them within"), or if any of its living officers who is on foot (not in a car or train) is within the event's hearing range times 100% (**tunable** `POLICE.hearPct`, Tuning > Police > Response > "Officers hear trouble within"): 70 m for gunfire, 130 m for an explosion, 55 m for an alarm, 45 m for a run-over (`EVENT_KINDS[i].hear`, chapter 6). Gangs hear the same events out to 60% of that range (chapter 4).
3. Each squad that hears it stays: its leave time becomes at least now + 45 s (`POLICE.stay`, below). If any living officer of that squad is not yet on alert, the whole squad is put on alert and heads for the trouble.
4. If any squad within the 40 m heard it, no new squad is called.
5. Otherwise, if a squad is already on its way (a pending dispatch) to a point within that same 40 m, nothing more happens.
6. Otherwise a new squad is called (next section), even if a squad further off heard it and is coming to look.

Why (2026-12-16): Chris, "Alerting police would be good to do, to activity, shots, explosions. I'd even argue more so than gangs or other agents." Before, only the first squad whose scene was within 40 m reacted.

Code: civilians.ts addEvent, updateIncidents; fighting.ts gunNoise; police.ts reportTrouble.

## Calling a squad

A call adds a pending dispatch, due after a delay. A call is refused when:
- `opts.dispatch` is off, or
- the living officers on the map, plus a full squad for every dispatch already pending, plus this one, would come to more than the cap.

| | Level 0 or 1 | Level 2 to 4 |
|---|---|---|
| Officers per squad | 3 (**tunable** `POLICE.squad`, Tuning > Police > Response > "Officers per car") | by level, see "What each level brings" |
| Most officers at once | 9 (**tunable** `POLICE.max`, Tuning > Police > Response > "Most officers at once") | by level |
| Delay until the squad appears | 18 s (360 ticks) (**tunable** `POLICE.delay`, Tuning > Police > Response > "Arrives after") | by level |

- The delay and the cap use the wanted level at the moment of the call; the squad's size, weapons and armour use the level at the moment the dispatch falls due.
- Living officers count toward the cap wherever they are: on a scene, on their way in a car or train, or placed by hand.
- The posture is not checked here, only in reportTrouble. Extra squads sent by the wanted level (below) call this directly.

Code: police.ts callSquad.

## How a squad arrives

When a dispatch falls due (checked every tick):

1. **Arrival tile.** A road tile 30 to 55 m from the scene is picked (**tunable** `POLICE.arriveMin`, Tuning > Police > Response > "Car stops at least", and `POLICE.arriveMax`, "Car stops at most"). Up to 48 random tiles in the square around the scene are tried (**hard-coded** `POLICE_TRIES` (src/sim/police.ts, arrivalTile): an engine work budget); a tile must be at least 2 tiles inside the map edge, a road, not blocked, and within that distance band. The first such tile the squad's agents cannot currently see is taken; failing that, the first valid tile seen; failing that, any walkable tile within 55 m. If even that fails, the dispatch is dropped.
2. A new police group number is taken and the squad's size is fixed (by level).
3. **By train** (only with `opts.arrivals`): if a train on either track still has a stop ahead at a platform within 30 m of the scene (**fixed** `RAIL_RIDE.arriveNear`, themes/starter/content/vehicles.ts), the squad is put aboard that train (the nearest such platform), gets off there and walks to the scene.
4. **By car** (only with `opts.arrivals`, and only if no train serves the scene): a police car is created on a road lane about 70 m in a straight line from the arrival tile (**tunable** `VEHICLE.arriveFrom`, Tuning > Traffic > Arrivals > "Police and gang cars start"). Up to 24 lane spots are tried, taking the one whose straight-line distance is closest to 70 m, on open road, with no other car within 7 m; it must be able to plan a route to the arrival tile. The officers start aboard it.
5. **On foot** (arrivals off, or neither a train nor a car could be found): the officers appear at the arrival tile, spread about 0.7 m either side (**fixed** `POLICE_HABITS.stand`, `POLICE_HABITS.row` (themes/starter/content/combat.ts)), a police siren event is raised there, and the squad is sent to the scene at full running speed (4.4 m/s, **fixed** `AGENT_SPEED`, themes/starter/content/movement.ts) in a wedge, 1.6 m apart, keeping together (**fixed** `POLICE_HABITS.spacing` (themes/starter/content/combat.ts)).
6. At level 2 and up each officer gets the level's weapon (the kit rotates through the squad by position) and extra health (armour).
7. A scene record is made for the squad: the scene point, its way out (the arrival tile, changed to where the car parks for a car), and its leave time: now + 45 s (`POLICE.stay`) + 30 s, plus 20 s for a car or 40 s for a train (**fixed** `POLICE_HABITS.leave`, `POLICE_HABITS.leaveCar`, `POLICE_HABITS.leaveTrain` (themes/starter/content/combat.ts)).

A car arriving:
- The car drives to the arrival tile. It lets its squad out when it reaches the end of its route, or when it has been held up by people in the road for longer than 4 s (**tunable** `VEHICLE.turnAfter`, Tuning > Traffic > Stopping > "Turns round after"). Police cars never turn round for people; they wait and then unload.
- On unloading: everyone gets out beside the car, the car parks, the squad's way out becomes the car's spot, and a police siren event is raised there.
- If any officer was put on alert while still in the car (for example by fresh trouble near the scene), the squad sets off after that officer's last known point. Otherwise it is sent to the scene at full running speed.
- Police cars cannot be boarded by agents.

The siren event is not reported (no more police), but it is loud and frightening: people close to it (its fear range is 12 m) run from it, but gangs don't come to look at it (`gangsLook` off since 2026-12-16; event and gang reactions are covered in other chapters).

Why: squads spawn "preferring tiles the agents can't see, make a siren event and walk in" (decisions.md, 2026-12-13 Police). "Police dispatch and gang backup come by train when a train on the map still stops at a platform within RAIL_RIDE.arriveNear 30 m of the scene, else by car; they get off there and walk to it" (decisions.md, 2026-12-13 Trains part two). Police cars keep waiting for people in the road rather than turning round (decisions.md, 2026-12-13 "Cars never drive through people").

Code: police.ts dispatchPolice, arrivalTile, sendSquad, arrivals; riding.ts trainArrival, boardSquad, unloadCar; vehicle.ts arrivalCar; emergency.ts crewCar.

## Wanted points and the wanted level (stars)

The squad as a whole has wanted points and a wanted level from 0 to 4 stars. Only agents earn points, and only by hurting people.

Points per hit and per kill (a kill earns the hit points plus the kill points):

| Who was hit | Per hit | Extra per kill |
|---|---|---|
| Civilian | 6 (**tunable** `HEAT.hitCivilian`, Tuning > Police > Wanted level > "Points per civilian hit") | 25 (**tunable** `HEAT.killCivilian`, "Points per civilian killed") |
| Officer | 8 (**tunable** `HEAT.hitOfficer`, "Points per officer hit") | 40 (**tunable** `HEAT.killOfficer`, "Points per officer killed") |
| Gang member | 0 (**tunable** `HEAT.hitGang`, "Points per gang member hit") | 0 (**tunable** `HEAT.killGang`, "Points per gang member killed") |
| Another agent | 0 | 0 |

Two more kinds of attack earn points on their own:
- Each shot an agent fires at an officer, hit or miss, earns 2 (**tunable** `HEAT.shotOfficer`, "Points per shot at an officer"), and a "Fire here" shot landing within its splash of an officer earns the same. A shot that hits also earns the hit points above.
- Each hit an agent lands on a police car (a shot, a stray round, Fire here or a blast) earns 3 (**tunable** `HEAT.hitPoliceCar`, "Points per hit on a police car").

Why gang members earn nothing (2026-12-16): Chris, "I would also dial down the wanted level unless police are actually fired upon. Or their vehicles." Before, a gang hit earned 1 and a gang kill 4. Civilian points are unchanged: hurting bystanders still draws the police.

- Points are earned for any damage whose source is an agent while police are on: gunshots, run-overs (the driver is the source), and a car's explosion when an agent was the last to damage that car.
- Points never go above 400 (**fixed** `POLICE_HEAT.cap`), so a level can always be shaken off.

The level:
1. With police off, the level is 0.
2. Otherwise it is the highest level whose threshold the points reach: 1 star at 1 point (**fixed** `POLICE_HEAT.at[1]`), 2 stars at 50 (**tunable** `HEAT_AT.2`, Tuning > Police > Wanted level > "2 stars at"), 3 at 140 (**tunable** `HEAT_AT.3`, "3 stars at"), 4 at 280 (**tunable** `HEAT_AT.4`, "4 stars at").
3. If that gives 0 but any living agent is wanted, the level is 1.

So any points at all keep 1 star until they have drained to 0, and level 1 also simply means "an agent is wanted".

Draining (every tick, while police are on):
1. Each living wanted agent pushes the "last wanted" mark to the end of its wanted time.
2. Once 15 s (300 ticks) have passed since that mark (**tunable** `HEAT.cool`, Tuning > Police > Wanted level > "Quiet before stars drain"), points drain by 1 per tick, 20 a second (**tunable** `HEAT.drain`, "Drain rate"). In practice draining starts 35 s after the last shot (20 s wanted plus 15 s quiet), and the full 400 drain away in 20 s more.
3. Fallen agents' wanted times do not count.

Why: "Wanted points come only from agents hurting people (hits and kills, weighted civilians and officers over gang members), capped so stars can always be shaken off; they drain after `cool` ticks with no agent wanted. Level 1 is simply 'an agent is wanted'; levels 0-1 keep the old police numbers exactly, so existing play and tests are unchanged" (decisions.md, Wanted level and gang word, 2026-12-13).

Code: police.ts earnWanted, wantedLevel, policeHeat; fighting.ts applyDamage.

## What each level brings, and extra squads

| Level | Officers per squad | Most officers | Delay | Extra health (armour) | Extra squad every | Weapon kit (rotated through the squad) |
|---|---|---|---|---|---|---|
| 0 | 3 | 9 | 18 s | 0 | never | pistol, shotgun, pistol |
| 1 | 3 | 9 | 18 s | 0 | never | pistol, shotgun, pistol |
| 2 | 4 | 12 | 15 s | 0 | 45 s | SMG, pistol, shotgun |
| 3 | 4 | 16 | 12 s | 200 | 30 s | SMG, shotgun, long rifle |
| 4 | 5 | 20 | 9 s | 400 | 20 s | SMG, long rifle, shotgun |

- Levels 0 and 1 use the plain POLICE_RESPONSE numbers and the officer type's rotation (see "Calling a squad" and "The officer"). The level 0 and 1 entries of POLICE_HEAT's squad, max, delay, armour and kit lists are never read for those levels; reinforce for 0 and 1 is read and is 0 (never) (**fixed** `POLICE_HEAT.reinforce[0..1]`).
- Level 2 to 4 values are all tunable under Tuning > Police > Escalation: `HEAT_SQUAD.N` "Squad size at N stars", `HEAT_MAX.N` "Most officers at N stars", `HEAT_DELAY.N` "Response time at N stars", `HEAT_ARMOUR.N` "Armour at N stars", `HEAT_REINF.N` "Extra squad every, at N stars" (0 = none), for N = 2, 3, 4.
- The weapon kits are **fixed** `POLICE_HEAT.kit` (themes/starter/content/combat.ts). The first officer gets the first weapon, and so on, wrapping round.
- Armour is added to the officer's health and maximum health when the squad is created.

Extra squads (every tick, while police are on):
1. Find the first living wanted agent (in unit order, so the lowest id, not the nearest).
2. If the level's interval is 0, or no agent is wanted, the timer is cleared and nothing happens.
3. Otherwise the timer starts at now + the interval if it was clear. When it comes due it restarts, and a squad is called to that agent's current position. This call goes straight to callSquad: it does not check for a squad already on a scene nearby, but the officer cap and `opts.dispatch` still apply.

So extra squads come only while an agent is actually wanted, not just while stars remain.

Why: "only 2+ swaps in bigger squads, a heavier weapon rotation, armour, shorter response and timed reinforcement calls to the first wanted agent's position" (decisions.md, Wanted level and gang word, 2026-12-13).

Code: police.ts policeHeat, callSquad, dispatchPolice; content/combat.ts POLICE_HEAT.

## What police notice: spotting

Each officer on foot looks every 4 ticks (5 times a second, staggered by unit id) (**hard-coded** `POLICE_LOOK_EVERY` (src/sim/police.ts): the officers' look rate, engine like `VISION_EVERY`). With the posture at Stay out, officers spot nothing.

An officer spots the nearest unit that meets all of these:
- alive, and not an officer or a civilian;
- either a police foe (see "Who fights whom": wanted, or under Shoot on sight any agent or gang member, a gang member with guns out unless police are corrupt, or with corrupt police an agent a gang is fighting) or an agent the officer's squad knows by sight (meter at 500 or more, see next section);
- within reach: for an agent, the officer's sight range times the agent's stance factor; for anyone else, the plain sight range. Times 60% while the officer is distracted (**tunable** `POLICE_AWARE.distractedPct`, Tuning > Police > Awareness > "Sight while distracted"): it is not on alert, its squad is working a scene (not leaving), and the squad's meter is below "suspicious" (250), so it is watching the scene rather than the faces around it. This shorter reach applies to spotting, to suspicion (next section) and to the Covert recognition range used when choosing whom to shoot. A Covert agent who is not a foe (recognised only from before) is spotted only within half that reach, 5.85 m with the defaults (**tunable** `POLICE_AWARE.covertRecognise`, Tuning > Police > Awareness > "Recognises Covert agents within", 50%);
- in a clear line of sight (walls, levels).

There is no facing limit here: a wanted unit is spotted whichever way the officer faces. Units in cars are not excluded.

| Agent's stance | Noticed from (percent of sight) | With the default 26 m |
|---|---|---|
| Covert | 45% (**tunable** `stance.covert.noticed`, Tuning > Agents > Stances > "Covert: noticed from") | 11.7 m |
| Engage | 100% (**tunable** `stance.engage.noticed`, "Engage: noticed from") | 26 m |
| Pursue | 125% (**tunable** `stance.pursue.noticed`, "Pursue: noticed from") | 32.5 m |

When something is spotted:
1. If it is an agent and a police foe (for example wanted), the squad's meter is set to the top (1000) and the squad's "came to know" mark (`knownAt`) is set to now. This mark is renewed on every look while the agent stays a foe.
2. If it is an agent the squad merely recognises (not a foe), the meter is left alone: the squad goes after it, but this does not renew recognition. If the squad has no `knownAt` mark yet (it came to know the agent through suspicion, below), the mark is set to now, so that recognition too starts the clock toward wearing off.
3. For an agent, the squad's last sighting (time and place) is updated.
4. The whole squad is put on alert and heads for the spotted unit (see "Hunting").

Police do not get the rooftop sight bonus that gang lookouts get; their reach is the plain sight range.

Code: police.ts spotWanted, policeWatch.

## Police suspicion and recognition (the meter)

Each police squad has an awareness record like a gang's: a meter from 0 to 1000 (**fixed** `AWARE.max`), the last time and place it saw the agents, and the `knownAt` mark. The thresholds are shared with gangs:

- At 500 or more the squad knows the agents by sight (**tunable** `AWARE.know`, Tuning > Gangs > Awareness > "Knows you on sight at").
- At 250 or more the squad is suspicious (**tunable** `AWARE.suspect`, Tuning > Gangs > Awareness > "Suspicious at").

"Knows by sight" (policeKnows) is true for an agent when the posture is not Stay out and the squad's meter is at 500 or more. It covers every agent, Covert or not, wanted or not. It is a squad-wide flag, not per agent.

Suspicion grows only from what police see when they spot no foe. On each look, if the officer spotted nothing:
1. Every living agent on foot (not riding) that is not Covert is considered.
2. It must be within reach (sight range times the stance factor, as above).
3. Beyond 4 m (**tunable** `GANG.closeNotice`, Tuning > Gangs > Noticing > "Notice all round within") it must not be behind the officer: an agent more than about 110 degrees off the officer's facing is not seen (**fixed** `POLICE_HABITS.blindCos` (themes/starter/content/combat.ts): dot product below minus a third of the distance).
4. There must be a clear line of sight.
5. The gain falls off with distance: 15 points at the edge of reach (**tunable** `POLICE_AWARE.gainFar`, Tuning > Police > Awareness > "Suspicion per look, far") rising in a straight line to 60 at point blank (**tunable** `POLICE_AWARE.gainNear`, "Suspicion per look, close").
6. In a stance that does not chase (Engage), the gain is scaled by 0% (**tunable** `POLICE_AWARE.readyPct`, Tuning > Police > Awareness > "Suspicion of Engage agents"), so Engage agents draw no suspicion by default. Only Pursue agents do (**fixed** `STANCES[i].chase`). Covert agents never do.
7. The agent with the biggest gain is the one watched. The squad's last sighting is updated to it.
8. The meter is fed at most once every 4 ticks per squad, however many officers are watching (**hard-coded** `POLICE_LOOK_EVERY` (src/sim/police.ts): engine).
9. If the meter reaches the top (1000), `knownAt` is set to now and the squad is put on alert at that agent.

With the defaults a Pursue agent at point blank brings the meter to 250 (suspicious) in about 1 s and to 500 in about 2 s; at the edge of reach, about 3.4 s and 6.8 s.

Once the meter reaches 500, the watched agent counts as known by sight, so the next look spots it (step "What police notice") instead of feeding the meter: the squad is alerted and moves in at about 500. The feeding branch is then never reached while that agent is in view, so in practice the meter stops just above 500. That first spotting look sets `knownAt` (see "What police notice"), so recognition earned by suspicion wears off like any other (test/policeRecognition.test.ts).

Note: older wording (the content comment and decisions.md 2026-12-13 Police awareness) says the squad moves in "at the top"; in the code it moves in at `know` (500), and the "meter filled" path is reached only if a single look's gain is tuned above 500.

The HUD awareness badge shows the most alarmed gang or police squad: SUSPICIOUS below 500, KNOWN at 500 or more while not hunting, HUNTED while on alert, prefixed with POLICE when it is a police squad.

Why: "Police awareness (Chris, queue #7: police grow suspicious and cool off the same way gangs do)... Aggressive agents in view feed it (POLICE_AWARE gainFar 15, gainNear 60, once per 4 ticks per squad); Ready agents only at readyPct (0 by default, since Ready is the default stance and would set police on every ordinary squad); Covert agents never" (decisions.md, 2026-12-13; the stance then called Ready is now Engage). The content table puts it as "0: carrying openly is no crime here".

Code: police.ts policeWatch, policeKnows; awareness.ts heatOf, awareness; client/status.ts updateAware.

## How recognition cools and wears off

Every tick (coolHeat) each squad's meter that is above 0 is handled in this order:

1. **Forgetting.** If the squad has a `knownAt` mark, the wanted level is 0, and more than 45 s (900 ticks) have passed since `knownAt` (**tunable** `POLICE_AWARE.forget`, Tuning > Police > Awareness > "Recognition wears off after"), the meter drains by 2 per tick (**tunable** `AWARE.decay`, Tuning > Gangs > Awareness > "Cooling rate"), even while officers can see the agents and even while the squad is hunting. Stance does not change this speed; Covert instead shortens the range recognition works at (see "What police notice"). When the meter reaches 0 the `knownAt` mark is cleared: the agents are strangers again. Nothing else is done for this squad this tick. Gangs follow the same rule with their own values (chapter 4, Cooling).
2. **Holding while hunting.** Otherwise, if any living member of the squad is on alert and the meter is at 500 or more, it does not drain.
3. **Ordinary cooling.** Otherwise, once the squad has not seen an agent for 2 s (40 ticks) (**tunable** `AWARE.hold`, Tuning > Gangs > Awareness > "Memory before cooling"), the meter drains by 2 per tick (`AWARE.decay`).

Timings with the defaults:
- From 1000 to below 500 takes about 12.5 s at 2 per tick; to 0 takes 25 s.
- The 45 s clock counts from the last time the squad saw an agent while that agent was a foe (usually wanted). It only runs out while the wanted level is 0, which needs every point drained (see "Wanted points"). So after a shooting, an agent stays recognised at least until the stars are gone and 45 s have passed since police last saw it wanted, then about 12.5 s more until it drops below 500.
- While the wanted level is above 0 the forgetting rule never applies, but the ordinary rules do: out of sight and not hunting, the meter still cools.

Whenever the meter reaches 0, by either drain, the `knownAt` mark is cleared, so a later recognition starts a fresh 45 s.

While there is a wanted level only the forgetting rule is held back; ordinary out-of-sight cooling still applies.

The HUD's KNOWN countdown (time until Covert agents can pass that squad again) follows these rules: the drain starts at whichever comes first, 2 s after the squad last saw an agent or the forgetting time (45 s after `knownAt`, police; 30 s, gangs), then the meter above 500 drains at 2 per tick. For police the forgetting time is left out while the wanted level is above 0, since it does not run then. Chapter 4 gives the formula. (Fixed 2026-12-16; before, it ignored forgetting and could be off.)

Why: "Recognition wears off (Chris, 2026-12-14)" (content comment). Chris: "I'd also like to have a cooldown period on police recognition of observed agents... being in covert mode should accelerate that a little bit." The decision: "once wantedLevel is 0 and POLICE_AWARE.forget (900 ticks, 45 s) has passed since knownAt, the meter drains by AWARE.decay per tick even in view; knownAt clears when the meter hits 0." Covert first sped the forgetting up (150%); the same day Chris changed it: "what instead should reduce the range at which that recognition occurs, so that it reduces the chance of being recognized at a distance until the cooldown is complete, but it doesn't speed up that cooldown's progress." "Took 'active wanted level' to mean the squad's wanted level (wantedLevel > 0) for the forgetting clock" (decisions.md, 2026-12-14 Police as a threat; recognition wears off). Also: "Seeing a recognised but not wanted agent alerts the squad but no longer refills the meter, so recognition can lapse" (same entry).

Code: awareness.ts coolHeat, awareness; worldState.ts Heat.knownAt; client/status.ts updateAware.

## Who fights whom

Whether a shooter may treat a target as an enemy (isEnemy), for the cases involving police, in the order the code checks:

1. Civilians are never enemies and never shoot.
2. Someone riding may fire only if allowed from the car (agents as passengers, or the driver of a stopped car; anyone aboard a train). Officers riding a car never fire.
3. **An officer shooting** at anyone who is not an officer: an enemy if the target is a police foe, or the officer recognises the target (policeRecognises): its squad knows the target by sight (agents only) and, for a Covert agent who is not a foe, the agent is within the short recognition range above. So a remembered Covert agent is not shot at from further than they'd be recognised.
4. **An agent shooting at an officer**: an enemy only if the agent is a police foe itself (wanted, or under Shoot on sight, or with corrupt police a gang is fighting it), or the officer is going after agents (policeEngaging).
5. **A gang member shooting at an officer**: an enemy if the gang member is a police foe.

"Police foe" (policeFoe):
- An agent: wanted, or the posture is Shoot on sight, or police are corrupt and a gang member on alert is targeting that agent this tick.
- A gang member: police are not corrupt, and it is on alert or wanted (or the posture is Shoot on sight).

"The officer is going after agents" (policeEngaging): the officer is on alert and either its current target is an agent (any agent, not only this one), or its squad knows the agents by sight.

Consequences:
- Police shoot agents they know by sight, wanted or not.
- Recognition alone does not make agents open fire on an officer. An agent may fire at an officer while the agent is wanted, or while that officer is on alert and shooting at an agent or hunting agents its squad knows.
- An attack order on an officer makes it a target regardless (the order's target is always fair game). The shots then make the agent wanted, and hits earn wanted points.
- Covert agents hold fire on their own regardless (stance rule, covered in the agents chapter).
- Police only pick targets while on alert; an officer who is not on alert never fires.

Why: "Agents count an officer as an enemy only while that agent is wanted (policeFoe), or while the officer is going after agents: shooting at one, or alert with its squad knowing the agent (policeEngaging in lineOfFire.ts). Recognition alone (policeKnows) no longer makes agents open fire. Police still shoot agents they know by sight" (decisions.md, 2026-12-14). Chris: "Engagement with police would be if there's an active, like, wanted level, or a police the actor actively engages". "Took ... the agent's own wanted time for who agents may fire on" (same entry). An attack order "makes its target fair game regardless" (decisions.md, 2026-12-13 Police).

Code: lineOfFire.ts isEnemy, policeEngaging, canHit; police.ts policeFoe, wantedBy, policeKnows, policeRecognises; fighting.ts pickTarget.

## Holding fire near bystanders

Police try to avoid hurting bystanders; gangs and agents do not hold back like this (Chris, 2026-12-14: "large crowds and crowds running away should make police not 100%, but more hesitant to shoot or engage immediately. Whereas gangs or rival agents are more indiscriminate... cops will try to avoid civilian casualties").

Each time an officer is ready to fire (target chosen, gun in hand loaded and in reach), it first counts the bystanders in the way. A living civilian on foot counts if it is:
- within 3 m of the target (**tunable** `POLICE_CROWD.near`, Tuning > Police > Crowd control > "Bystander near the target within"), or
- within 1.2 m of the straight line from the officer to the target, somewhere between the two (**tunable** `POLICE_CROWD.lane`, "Bystander in the line of fire within").

A calm bystander counts 1; a fleeing one counts 2 (**tunable** `POLICE_CROWD.fleeingPct`, "A fleeing bystander counts", 200%). The officer then holds fire with a chance of 20% per bystander counted (**tunable** `POLICE_CROWD.perPerson`, "Hesitation per bystander"), never more than 80% (**tunable** `POLICE_CROWD.maxHold`, "Most hesitation"). Holding fire means no shot this time and a wait of 0.5 s (10 ticks, **tunable** `POLICE_CROWD.pause`, "Wait after holding fire") before trying again, with the usual one tick on top (see chapter 3, The combat pass each tick).

The roll is a hash of the tick and the officer's id, not the shared random stream, so it does not shift other random choices.

Consequences with default numbers:
- One calm bystander near the target: the officer holds 20% of the time. Two fleeing: 80%.
- Four or more bystanders (or two running away): the officer fires on about one try in five, roughly one shot every 2.6 s instead of its gun's normal pace. A crowd slows police down but never stops them.
- Officers still choose targets, take cover and hunt as usual; only the trigger waits.

Code: police.ts bystandersInWay, policeHoldsFire; fighting.ts resolveCombat.

## Police and gangs; corrupt police

Honest police (the default):
- A gang member on alert or wanted (it has fired in the last 20 s) is a police foe: officers who see it within 26 m set their squad off and shoot it, and it shoots back.
- A gang member who is calm and has not fired is left alone, and leaves police alone.

Corrupt police (`opts.corrupt` on):
- Officers and gang members never count each other as enemies, whatever the gang is doing, even under Shoot on sight.
- Any agent a gang member on alert is targeting counts as a police foe: police spot it, shoot it, and fill their meter on seeing it, and the agent may fire back at police.
- Every 10 ticks (**hard-coded** `TWICE_A_SECOND` (src/sim/unit.ts): an engine work budget, joinCorruptAllies in src/sim/gangs.ts), each officer or gang member on alert that is targeting a living agent calls in the other side: every squad of the other kind with a member within 25 m (**fixed** `ALLY_REACH`, themes/starter/content/combat.ts) that is not on alert and not riding is put on alert at that agent's position (one call per squad per round). A police squad set to Stay out ignores this.
- The testing ground has its own "Corrupt cops" button, which flips the same setting and restarts the setup.

Why: "unless a story includes corruption, cops and gangs should be aggressive to each other when there's a battle or weapons drawn". Corruption is "not just off but aligned": "cops and gangs never fight each other, police treat an agent a gang is shooting at as wanted, and every 10 ticks an officer or gang member fighting an agent alerts the other side's squads within 25 m at that agent" (decisions.md, 2026-12-13 Police vs gangs).

Code: police.ts policeFoe; gangs.ts gangFighting, joinCorruptAllies, ALLY_REACH; lineOfFire.ts isEnemy.

## Going on alert

A police squad is put on alert (alertGroup) by: spotting a foe or a recognised agent, suspicion reaching the top, trouble it hears or reported near its scene, being shot at (hit or miss) or caught in a Fire here splash, a placed car unloading with an alerted rider, corrupt allies calling it in, and under Shoot on sight the periodic hunt.

1. With the posture at Stay out, alerts are ignored unless the squad was struck (hit).
2. Every living member of the squad not yet on alert goes on alert, runs at full speed (4.4 m/s), drops any order, and (unless reloading) waits a moment before it can fire: 1.2 s (**tunable** `REACTION.base`, Tuning > Everyone > Reaction > "First-shot delay") plus up to 0.6 s more depending on its id (**tunable** `REACTION.spread`, "Extra delay, up to").
3. Every member's last known point becomes the alert's point and its alert clock restarts.
4. Unlike a gang, an alert does not change a police squad's meter.

A shot that misses an officer alerts its squad as a hit does, and so does a "Fire here" shot landing within its splash of an officer (chapter 3). Officers riding a car or train are alerted too and act on it once on foot.

Code: awareness.ts alertGroup; fighting.ts applyDamage, shoot.

## An officer's turn: hunting and giving up

Each tick, for each living officer on foot, in this order:

1. Every 4 ticks, look (spotting, then suspicion).
2. **On alert, with a target it can hit** (in range, clear line of fire, an enemy): note where the target is, restart its alert clock, and fight from where it stands: stop if moving and, unless its nerve is 80 or more (chapter 3, Nerve), step to nearby cover against the target if it is standing in the open (cover rules are in the fighting chapter). If it is already on its way to cover, it keeps going until it gets there. With nerve 80 or more it doesn't stop at all while more than 4 m off: it charges, running at the target and firing as it goes (chapter 3, Nerve).
3. **On alert, no target to hit:**
   - if moving, keep moving;
   - if its alert clock is more than 15 s old (**tunable** `POLICE.search`, Tuning > Police > Wanted > "Gives up the hunt after"), give up: off alert, back to walking pace, a 1 s pause (20 ticks, **fixed** `POLICE_HABITS.giveUpPause` (themes/starter/content/combat.ts)), and the squad's leave time pushed to at least now + 22.5 s (half of `POLICE.stay`, **fixed** `POLICE_HABITS.huntLeaveDiv`);
   - if pinned down by suppression (60 or more for nerve 50, **tunable** `SUPPRESS.pin`, Tuning > Everyone > Suppression > "Pinned down at"; the threshold moves with nerve, chapter 3, Nerve), or its nerve is 20 or less (**tunable** `NERVE.holdBack`), hold;
   - otherwise, every 20 ticks, if more than 2.5 m from its last known point, set off for it (**fixed** `POLICE_HABITS.lastSeen` (themes/starter/content/combat.ts); every 20 ticks is `ONCE_A_SECOND`).
4. **Not on alert, squad suspicious** (meter 250 or more, squad not leaving, posture not Stay out): stop and look (next section).
5. **Not on alert, on a scene** (squad not leaving): every 10 ticks, move bystanders back (see "The cordon").
6. Only the squad's leader (its lowest-id living member) goes further, and only when not moving and when no member is on alert: leaving, or looking round the scene.

The alert clock is restarted every time any member sees a foe or recognised agent (each look re-alerts the whole squad) or has a target it can hit. So a squad hunts for 15 s after the last time any member saw what it is after. Officers follow agents up onto roofs by the ordinary routing (covered in the movement chapter).

Code: police.ts policeThink; cover.ts seekCover; gangs.ts chasePoint.

## Suspicious squads

While the squad's meter is at 250 or more, its members who are not on alert stop to look (the same behaviour as a suspicious gang), as long as the squad is not leaving and the posture is not Stay out. This also covers a squad that knows the agents (500 or more) but has given up its hunt.
- The leader, if more than 6 m (**tunable** `AWARE.investigate`, Tuning > Gangs > Awareness > "Comes to look until within") from the last sighting, sends the squad there at walking pace in a wedge, every 2 s (40 ticks).
- Anyone moving who is within 6 m of the sighting stops.
- Anyone standing turns to face the sighting and waits at least 1 s.
- Bystanders are not moved and the squad does not look round or leave while it is suspicious.

Code: police.ts policeThink; gangs.ts suspiciousThink.

## A quiet scene: looking round and the cordon

While a squad holds a scene (not leaving) and is calm:

Looking round (leader only, when no member is on alert and the leader is standing):
1. Count down a pause of 1.5 to 4 s (30 plus a random 0 to 49 ticks, **fixed** `POLICE_HABITS.pause` (themes/starter/content/combat.ts)).
2. Then pick a walkable tile 5 to 18 tiles (m) from the scene (**fixed** `POLICE_HABITS.sceneNear`, `POLICE_HABITS.sceneFar` (themes/starter/content/combat.ts); up to 16 random tries, **hard-coded** `POLICE_TRIES` (src/sim/police.ts): engine) and send the squad there at walking pace, 2.4 m/s (**tunable** `PACE.patrol`, Tuning > Gangs > Hunting > "Patrol pace"), in a wedge.

The cordon (every officer not on alert or suspicious, every 10 ticks, if within 24 m of the scene, that is cordon plus reach):
1. Consider every civilian who is not at work (firefighters and paramedics are left alone), not fleeing, and not already on its way somewhere in reaction.
2. It must be inside the cordon, less than 16 m from the scene (**tunable** `POLICE.cordon`, Tuning > Police > Crowd control > "Cordon radius"), and within 8 m of this officer (**tunable** `POLICE.clearReach`, Tuning > Police > Crowd control > "Moves people within").
3. Skip anyone already walking to a point outside the cordon.
4. The civilian is moved straight away from the scene to a point 19 to 24 m from it (cordon plus 3 m plus 0 to 5 m, chosen per person and squad, **fixed** `POLICE_HABITS.clearBeyond`, `POLICE_HABITS.clearSteps`, `POLICE_HABITS.clearStep` (themes/starter/content/combat.ts)), clamped to the map. Someone standing exactly on the scene point goes along one axis. They become cautious, stop gawking, and end up facing back toward the scene.

The client draws a faint blue ring at the cordon radius round every scene a squad is holding (not leaving), where the fog of war shows it.

Why: "Police crowd control: officers on a quiet scene move bystanders back behind a 16 m cordon, shown as a faint blue ring" (completed.md, 2026-12-13).

Code: police.ts policeThink, sceneTile, clearScene; client/view/mapMarkers.ts syncCordons.

## Leaving a quiet scene

A squad's leave time is set when it is dispatched (see "How a squad arrives": 75 s on foot, 95 s by car, 115 s by train with the defaults, counted from when the dispatch falls due), and pushed later by:
- fresh trouble reported within 40 m of the scene: at least now + 45 s (**tunable** `POLICE.stay`, Tuning > Police > Response > "Stays on a quiet scene");
- a member giving up a hunt: at least now + 22.5 s.

Leaving (leader only, standing, no member on alert):
1. When the leave time is reached, the squad is marked as leaving and sent to its way out (where its car parked, or its arrival tile otherwise) at walking pace.
2. While leaving, the leader resends the squad every 20 ticks. Leaving squads do not hold the cordon, look round, grow suspicious or stay for fresh trouble (fresh trouble near a leaving squad calls a new squad).
3. The squad is removed when the leader is within 4 m of the way out, or 60 s after the leave time, whichever comes first (**fixed** `POLICE_HABITS.exitReach`, `POLICE_HABITS.overstay` (themes/starter/content/combat.ts)).
4. Removal: the living officers leave the map; fallen officers stay where they fell. The squad's police car goes with them unless it is burning, wrecked, or has anyone aboard.

A squad that is leaving still spots and fights: an alert makes the members hunt, and the leader waits until no one is on alert.

Why: "after a quiet `stay` they walk back and the living leave the map" (decisions.md, 2026-12-13 Police).

Code: police.ts policeThink, despawnSquad, reportTrouble.

## Police posture (testing ground)

The testing ground's Police row sets how police behave (**world state** `world.posture[1]`, set by the sim command `posture`; default 1, Normal; saved with the world):

| Posture | What changes |
|---|---|
| 0 Stay out | Reported trouble calls no squad and alerts no squad. Officers spot nothing, grow no suspicion, recognise no one (the squad's meter is ignored) and never act suspicious. Alerts are ignored unless the squad is hit. Once hit, they fight normally (they still treat wanted units as foes). |
| 1 Normal | As in the city. |
| 2 Shoot on sight | Every agent and every gang member counts as wanted to police (police foes), unless police are corrupt, in which case gang members do not. Every 20 ticks each police squad not riding is put on alert toward the agent nearest to one of its members, as if struck. Agents, being police foes, may fire on officers. |

- Unclear from the code: the extra squads sent by the wanted level do not check the posture, so with Stay out and dispatch on they could still be called. In the testing ground dispatch is off, so it does not arise there.
- Shoot on sight does not change the wanted level or points.

Why: "police 0 Stay out (no calls, no spotting, act only when struck), 2 Shoot on sight (agents and gang members count as wanted, and they hunt)" (decisions.md, 2026-12-13 Testing ground).

Code: worldState.ts POSTURES; orders.ts applyCommand ('posture'); police.ts wantedBy, reportTrouble, spotWanted, policeKnows, policeWatch, policeThink; awareness.ts alertGroup; gangs.ts huntNearestAgents.

## Police placed by hand (testing ground)

- "Police" places a squad on foot at the tap: 4 officers by default (1 to 8), spread about 0.9 m round the point, with a scene record whose leave time never comes. They look round and hold a cordon there like any squad, but never leave.
- "Police car" sends a police car with 4 officers (at most the car's 4 seats) from about 30 m off (**fixed** `PLACED_CAR_FROM`, themes/starter/content/vehicles.ts); they get out at the tap and stay until cleared.
- With a train picked, a placed squad goes aboard that train and gets off at its next stop, staying on that platform.
- Clearing police removes every officer (fallen too), every police car that is not burning or wrecked (with anyone aboard), every pending dispatch, and every scene record left without officers.

Why: "Placed police squads never leave" (decisions.md, 2026-12-13 Testing ground); "a role-1 police car with four officers drives in from about 30 m off (arrivalCar), unloads at the tap and the squad stays until cleared. Clear police now removes police cars and anyone aboard" (decisions.md, 2026-12-13).

Code: orders.ts applyPlace, applyClear, PLACED_CAR_FROM.

## The WANTED button and other signs

- The WANTED button at the top shows while police are on and either a living agent is wanted or the wanted level is above 0.
- It shows the stars (filled for the level, hollow up to 4) and either the longest remaining wanted time among living agents, in whole seconds rounded up, or "cooling" when no agent is wanted but stars remain.
- It flashes red and blue while any living officer is targeting any living agent, wanted or not (2026-12-16: an officer shooting at a recognised agent who was no longer wanted left the button calm, which read as safe).
- Tapping it moves the camera to the officer nearest the first living agent among those the fog of war currently shows; if none, a "No officers in sight" message.
- Each agent's chip gets a blue outline while that agent is wanted.
- A message appears when the level rises to 2, 3 or 4.
- The awareness badge (see "Police suspicion") shows police suspicion and recognition, prefixed POLICE.

Code: client/status.ts updateWanted, nearestOfficer, updateAware; client/settingsSheet.ts (wantedBtn click).

## Order within a tick

The police parts of the tick run in this order: wanted points and extra squads (policeHeat), due dispatches (dispatchPolice), the Shoot on sight hunt and corrupt allies, gang members' turns, cooling of every meter (coolHeat), gang word, each officer's turn (policeThink, on a copy of the list since a squad can leave mid-loop), agents' turns, vehicles and trains, run-overs, cars unloading (arrivals), then movement, combat (shots, wanted marks, hits, wanted points, events and reports) and incidents.

Code: tick.ts stepWorld.
