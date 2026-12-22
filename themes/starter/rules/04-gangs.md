# 4. Gangs and awareness

This chapter covers the hostile gang squads: how they are placed and numbered, how they patrol, post lookouts and hold hideouts, how they notice the player's agents through a per-squad awareness meter, what sets a squad off, how it hunts, gives up and cools down, how word and backup spread between gangs, and how gangs and police treat each other. The police's own meter and behaviour are in chapter 5; this chapter mentions police only where the code is shared.

Source: `src/sim/gangs.ts`, `src/sim/awareness.ts`, `src/sim/mission.ts` (zones), `src/sim/spawning.ts` (placing squads and lookouts), `src/sim/lineOfFire.ts` (who is an enemy), `src/sim/fighting.ts` (hits that alert), `src/sim/police.ts` (gang and police relations), `themes/starter/content/combat.ts` (AWARE, GANG, GANG_WORD, ZONE, LOOKOUT, PACE, REACTION), `themes/starter/content/vehicles.ts` (GANG_BACKUP), `src/client/tuning.ts`, `src/client/status.ts`.

## Gang squads and group numbers

Every gang member is a unit of the hostile kind with a `group` number. Units with the same group number are one squad: they share one awareness record, are alerted together and move together.

Group numbers:

| Group | Who | Notes |
|---|---|---|
| 0 | A lone hostile with no squad (for example one made by the raw `spawn` command) | Left out of word passing and backup. |
| 1 to 899 | Street gang squads placed when the city is built, and squads placed by hand in the testing ground | Numbered from 1 in the order they are made. |
| 900 | The mission's target and its guards | Only when the mission is on. |
| 901 and up | Gang backup squads (see Gang backup) | Counter `nextGang` starts at 901, after the mission's group, so backup never joins the target's squad. |
| 1000 and up | Police squads | Counted by `nextGroup`, which starts at 1000. Any group below 1000 is a gang for posture and awareness purposes. |

Placing the city's squads, when the city is built:

- How many: the number of hostiles is **setting** "Settings > Hostiles" (`settings.hostiles`, default 8; choices None, 1 squad = 4, 2 squads = 8, 4 squads = 16). The world clamps it to 0 to 32 (**world option** `opts.hostiles`, default 0 when no value is given, so headless runs and tests have no gangs).
- Squads are four strong (**fixed** `GANG_HABITS.squad` (themes/starter/content/combat.ts)). The last squad is smaller if the count is not a multiple of four.
- Each squad stands at a different road crossing at least 45 m from where the agents start (**fixed** `GANG_HABITS.startAway` (themes/starter/content/combat.ts)), picked at random from the city's seed. Members stand at the four corners 0.9 m from the crossing's centre. If crossings run out, no more squads are made.
- Each member starts idle for a random 2 to 12 s (40 to 239 ticks) (**fixed** `GANG_HABITS.startIdle` (themes/starter/content/combat.ts)), so squads do not all set off at once.
- Health is 80 (**tunable** `gang.hp`, Tuning > Gangs > Fighting > "Health", next city). Weapons are handed out in turn as hostiles are made: pistol, machine pistol, machine pistol, shotgun (**fixed** `UNIT_TYPES[1].weapons` (themes/starter/content/combat.ts)).
- All hostiles start with a top speed of 4.4 m/s (220 mm per tick, **fixed** `AGENT_SPEED`, themes/starter/content/movement.ts) until a patrol order slows them.

The mission (**setting** "Settings > Mission" (`settings.mission`, default on); **world option** `opts.mission`, default off) adds a target with 150% health plus 3 guards in group 900 (**fixed** `TARGET_HP_PCT`, `MISSION_GUARDS`, themes/starter/content/combat.ts). They are placed after the street squads. The mission itself is described in its own chapter; for this chapter what matters is that group 900 always has a guarded zone (see Guarded zones) and is always watchful (see Noticing agents).

Testing ground placement: a placed gang squad gets one more than the highest gang group below 900 already on the map, or one more than the mission's group if that is higher. If that comes to 900 or more, nothing is placed. A placed squad has 4 members by default (1 to 8), standing about 0.9 m round the tapped point, each idle for a random 2 to 12 s.

Gang backup takes its group number from `nextGang`, which starts at 901, one past the mission's group, so even in a mission city every backup squad is a squad of its own (decisions.md, 2026-12-15 "Clean-up of open points"; before then the first backup squad joined group 900, the target's guards).

Why: the mission is placed after the hostile squads "so it doesn't shift their RNG" (decisions.md, 2026-12-13, First mission comes ahead of M3).

Code: src/sim/spawning.ts createWorld, spawnHostiles; src/sim/mission.ts setupMission; src/sim/orders.ts applyPlace; src/sim/gangs.ts gangBackup.

## What a gang member does each tick

Each tick the sim runs, in this order (only the gang-related steps are listed):

1. Testing-ground hunt posture: squads set to Hunt are pointed at the nearest agent (every 1 s).
2. Corrupt police: officers and gang members fighting agents call in the other side (every 0.5 s, only with corrupt police).
3. Every living hostile thinks, in the order units were made.
4. Awareness meters cool.
5. Word passes between gangs.
6. (Police and agents think; vehicles, trains and car arrivals move.)
7. Gang backup may be sent.
8. (Units move.)
9. Combat: shots are fired, hits land, and shots at gang members, hit or miss, alert their squads. Gunfire makes a noise that alerts gangs within hearing straight away.

One hostile's think, in order:

1. Riding in a car or aboard a train: does nothing (no watching either).
2. Every 4 ticks (5 times a second, staggered by unit id): watches for agents (see Noticing agents).
3. A lookout: runs the lookout rules and stops here (see Lookouts).
4. Not alerted:
   1. If its squad's meter is at Suspicious or above: runs the suspicion rules and stops (see Suspicion).
   2. If moving: carries on.
   3. If its idle count is above 0: counts it down by one tick and stops.
   4. If it is not the squad leader: stops.
   5. The leader picks the squad's next move (see Patrolling and idling).
5. Alerted with no gun at all (none in hand or carried: the one a subdue mission wants alive): stops if it was chasing or carrying out a squad tactic, and does nothing more; it never closes in on the agents or goes where they were last seen, and squad tactics never move it (chapter 3, Squad tactics). It still runs clear of a grenade. Why (2026-12-22): Chris, in a subdue mission, "the red actor, once I started shooting at the enemies, ran up to us": it hunted like any alerted gang member.
6. Alerted: hunts (see Hunting).

The squad leader is the first living member, in the order units were made, that is not a lookout. Police use the same leader rule for their squads.

Code: src/sim/tick.ts stepWorld; src/sim/gangs.ts hostileThink, isLeader.

## Patrolling and idling

A squad that is not alerted and not suspicious walks the streets, unless it holds a guarded zone.

Street squads (no zone):

- When the leader has nothing to do and no idle time left, it waits a fresh random 0.5 to 2 s (10 to 39 ticks, **fixed** `GANG_HABITS.leaderWait` (themes/starter/content/combat.ts)) and then sends the whole squad (all living members except lookouts) to a new spot.
- The spot is a road tile 20 to 60 m from the leader, picked at random within 60 tiles each way, at least 2 tiles from the map edge and not blocked (up to 24 tries). If none is found, it falls back to any walkable tile within 24 m (up to 12 tries); if that fails too, the squad stays where it is until the next idle runs out (**fixed** `GANG_HABITS.legNear`, `GANG_HABITS.legFar`, `GANG_HABITS.legFallback` (themes/starter/content/combat.ts); the number of tries **hard-coded** `PATROL_TRIES` (src/sim/gangs.ts): an engine work budget).
- The squad moves in a wedge with 1.6 m spacing, paced so everyone arrives together (**fixed** `GANG_HABITS.spacing` (themes/starter/content/combat.ts)).
- Each member's top speed is set to the patrol pace, 2.4 m/s (**tunable** `PACE.patrol`, Tuning > Gangs > Hunting > "Patrol pace"; police looking round use it too).
- Only the leader decides; other members simply follow the move order.

Zone squads (the target's guards and hideout gangs) hold their ground instead:

- The leader waits a random 3 to 6 s (60 to 119 ticks, **fixed** `GANG_HABITS.zoneWait` (themes/starter/content/combat.ts)) between checks.
- If the leader is more than 6 m from the zone's centre (**fixed** `GANG_HABITS.zoneLeash` (themes/starter/content/combat.ts)), it walks the squad (minus lookouts) back to the centre in a wedge with 1.6 m spacing, arriving together. This move does not change their top speed, so after a hunt they may walk back at hunting speed.

Why: "The target's guards and hideout gangs hold their ground rather than walking the streets" (code comment, holdsPost). The mission guards "hold their post instead of patrolling" (decisions.md, 2026-12-13).

Code: src/sim/gangs.ts hostileThink, patrolTile, holdsPost; src/sim/movement.ts applyMove.

## Lookouts on roofs

A lookout is an extra gang member posted on a rooftop near where its squad starts.

When the city is built (only with **setting** "Settings > Rooftop lookouts (every other enemy squad)" (`settings.lookouts`, default on); **world option** `opts.lookouts`, default off):

1. The hostile groups present (the street squads and, if the mission is on, group 900) are sorted by number.
2. Every 2nd group in that list, starting with the first, gets a lookout (**tunable** `LOOKOUT.every`, Tuning > Gangs > Lookouts > "One lookout per this many squads", next city; 1 gives every squad one). Group 900 sorts last, so whether the target's guards get one depends on how many street squads there are.
3. The lookout goes on the nearest roof tile to the squad's first member, within 28 tiles (28 m) in each direction (**tunable** `LOOKOUT.reach`, Tuning > Gangs > Lookouts > "Roof search radius", next city), on a roof at least 4 m high (40 dm, **tunable** `LOOKOUT.minHeight`, Tuning > Gangs > Lookouts > "Lowest roof used", next city). Raised walkways do not count, and only one lookout goes on any one roof. If no roof qualifies, that group gets no lookout.
4. It carries a machine pistol only (**fixed** `LOOKOUT.weapon` (themes/starter/content/combat.ts), weapon 4), faces its squad's starting point, and has a top speed of the patrol pace. Being alerted raises it to 4.4 m/s like any hostile, and standing down does not lower it again for a lookout.
5. Its post is where it was placed.

How a lookout behaves:

- It never patrols, never leads, never goes to look when suspicious, never chases and never steps into cover. Squad moves (patrol, return home, going to look) leave it out.
- Alerted, with a target it can hit: it keeps its last-seen point fresh and stops if moving.
- Alerted, but nothing to hit for longer than the gang hunt time, 25 s (**tunable** `GANG.search`, Tuning > Gangs > Hunting > "Gives up the hunt after"): it stands down. A lookout uses the plain hunt time even when its squad holds a zone.
- Every 1 s (staggered by unit id), if it is not moving and is more than 1.5 m from its post (**fixed** `GANG_HABITS.postLeash` (themes/starter/content/combat.ts)), it walks back. This also happens while alerted, when it has no target it can hit.
- Its shots lose 15 points of hit chance (**tunable** `LOOKOUT.aimPenalty`, Tuning > Gangs > Lookouts > "Aim penalty").
- While not alerted it gets 0% of the height bonus to its spotting range (**tunable** `LOOKOUT.spotPct`, Tuning > Gangs > Lookouts > "Height bonus on watch"). Once alerted it gets the full bonus, like any unit on a roof (see Noticing agents).
- A squad with a living lookout is watchful: it grows suspicious of Covert agents (see Noticing agents). Killing the lookout ends that, except for the mission's group, which is always watchful.
- Hideouts are only given to groups that were not picked for a lookout (see Guarded zones). The choice is made by position in the list, so a group picked for a lookout that found no roof gets neither.

Why: Chris asked for enemies on roofs (decisions.md, 2026-12-13, Rooftop lookouts). They were then softened at Chris's request (2026-12-13, Lookouts softened): one every other group, a lighter gun, an aim penalty and no height bonus to spotting until alerted, because bot sweeps showed "the lookout count and weapon matter most". The machine pistol came later, when gangs and lookouts moved off the SMG: "This decouples the agents' SMG from enemy strength" (2026-12-13, SMGs get a job).

Code: src/sim/spawning.ts postLookouts; src/sim/gangs.ts lookoutThink, hostileWatch; src/sim/cover.ts (aim penalty); src/sim/awareness.ts watchful.

## Guarded zones (the target's compound and hideouts)

A guarded zone is a circle held by one hostile group. Defenders get angrier the deeper an agent comes.

Which groups have a zone (made when the city is built):

- The mission's group 900, centred on the target's post. Always, when the mission is on.
- Hideouts: up to the hideout count (**setting** "Settings > Gang hideouts: guarded zones that get angrier the closer you come (next city)" (`settings.hideouts`, default 2; choices 0, 2, 4); **world option** `opts.hideouts`, clamped 0 to 8, default 0). Street groups (below 900) are taken in number order. With lookouts on, groups at positions picked for a lookout are skipped. Each hideout is centred on the tile of its squad's first member (roughly the crossing where it started). If there are too few eligible groups, fewer hideouts are made. Example with the client defaults (8 hostiles, 2 hideouts, lookouts on, mission on): group 1 gets a lookout, group 2 a hideout, group 900 a lookout and the compound; only one hideout is made.

Zone levels, by an agent's distance from the zone centre (`zoneLevelAt`):

| Level | Name | Distance from centre | Default |
|---|---|---|---|
| 0 | outside | more than the radius | more than 22 m |
| 1 | keep out (outer ring) | radius down to the warning ring | 22 m to 13.2 m |
| 2 | warning (inner ring) | warning ring down to the core | 13.2 m to 6.6 m |
| 3 | too close (core) | inside the core | 6.6 m or less |

- Radius 22 m (**tunable** `ZONE.radius`, Tuning > Gangs > Guarded zones > "Zone radius").
- Warning ring 60% of the radius (**tunable** `ZONE.warnPct`, Tuning > Gangs > Guarded zones > "Warning ring").
- Core 30% of the radius (**tunable** `ZONE.corePct`, Tuning > Gangs > Guarded zones > "Core").
- A point exactly on a boundary belongs to the outer, lower level.

What each level does to the zone's own defenders (all other groups ignore zones):

- Level 1 and deeper: every defender watches Covert agents in the zone, lookout or not; it notices agents from 200% of its usual range (**tunable** `ZONE.reachPct`, Tuning > Gangs > Guarded zones > "Sight inside the zone").
- Level 1: suspicion fills at 200% (**tunable** `ZONE.gainOuterPct`, Tuning > Gangs > Guarded zones > "Suspicion, outer ring").
- Level 2: suspicion fills at 500% (**tunable** `ZONE.gainWarnPct`, Tuning > Gangs > Guarded zones > "Suspicion, warning ring").
- Level 3: any agent the defender can see and notice is recognised and attacked, Covert or not.
- When the squad is set off at a point in the core, each member's first-shot delay is 40% of normal (**tunable** `ZONE.reactPct`, Tuning > Gangs > Guarded zones > "Reaction, set off in the core"). The level is taken from the alert point, which may be the agent's position or the position a shot came from.
- Defenders hunt for 200% of the gang hunt time before giving up, 50 s by default (**tunable** `ZONE.huntPct`, Tuning > Gangs > Guarded zones > "Hunt length").
- Defenders never chase a last-seen point more than 10 m beyond the zone's edge, that is 32 m from the centre by default (**tunable** `ZONE.leash`, Tuning > Gangs > Guarded zones > "Chase beyond the edge"). If the point is further, a defender outside the radius walks back to the centre and waits; one inside the radius stays put. They still shoot anything they can hit.
- Zone squads hold their ground instead of patrolling, and their leader never walks over to look when suspicious (see Suspicion).

A zone counts only while its group has a living member (for the HUD button and the rings drawn on the map).

Why: zones were made levels by distance (decisions.md, "Guarded zones as levels by distance (2026-12-13)"). Hideouts are a world option "taken from groups without a lookout, so tests and replays without it are unchanged."

Code: src/sim/mission.ts makeZones, zoneOf, zoneLevelAt, zoneAlarm; src/sim/gangs.ts hostileWatch, hostileThink, holdsPost; src/sim/awareness.ts alertGroup.

## Noticing agents

Each hostile looks for agents every 4 ticks, staggered by unit id, alerted or not. Lookouts look too. Units riding a car or train do not.

Sight range, per hostile:

- Base: 24 m (**tunable** `gang.spot`, Tuning > Gangs > Noticing > "Sight range").
- Plus height: one tile (1 m) per 1 m of floor height (**tunable** `HEIGHT.viewPer`, Tuning > Everyone > High ground > "One extra tile of sight per"), at most 16 tiles (**tunable** `HEIGHT.viewMax`, Tuning > Everyone > High ground > "Most extra sight"). A lookout that is not alerted gets only `LOOKOUT.spotPct` of this bonus (0% by default).
- Times the agent's stance (**tunable** per stance, Tuning > Agents > Stances):

| Stance | Noticed from | Default reach vs a ground gang member | Id |
|---|---|---|---|
| Covert | 45% | 10.8 m | `stance.covert.noticed` ("Covert: noticed from") |
| Engage | 100% | 24 m | `stance.engage.noticed` ("Engage: noticed from") |
| Pursue | 125% | 30 m | `stance.pursue.noticed` ("Pursue: noticed from") |

- Times 200% if the agent is inside this hostile's own zone (level 1 or deeper).
- Times 60% while the hostile is distracted (**tunable** `AWARE.distractedPct`, Tuning > Gangs > Awareness > "Sight while distracted"): it is alerted but its squad's meter is below "knows" (500), so it is hunting a noise or an event rather than anyone it knows. A squad looking into a suspicious agent is not distracted: that agent is what it is watching. Distraction shrinks sight for spotting, for suspicion and for the recognition range used when choosing whom to shoot.

Why (distraction, 2026-12-14): Chris: "investigating some activity or event should also be considered a distraction and reduce the ability to recognize because it's not their main focus. It's kind of like tunnel vision to some extent." Meant as the seed of diversion tactics (a remote blast, a crash, a gathered crowd); see ideas.md.

For each living agent on foot (not in a car or on a train):

1. Skip if further than that reach.
2. Skip if no nearer than an agent already found to be recognised this look.
3. Decide whether the agent is recognised. It is if any of these holds:
   - it stands in the core of this squad's zone (level 3);
   - it is not in Covert stance;
   - the squad's meter is at or above the "knows" level, 500 (**tunable** `AWARE.know`, Tuning > Gangs > Awareness > "Knows you on sight at"), and, if the squad already knew the agents (it has a known-since time, see Cooling), the agent is within half the reach above, 5.4 m for a Covert agent with the defaults (**tunable** `AWARE.covertRecognise`, Tuning > Gangs > Awareness > "Recognises Covert agents within", 50%). A meter that has just reached 500 by suspicion has no known-since time yet, so it recognises from the usual reach. A Covert agent the squad remembers but who is further than that is skipped altogether: it is neither recognised nor a suspect, so watching from afar does not renew the squad's memory;
   - it attacked anyone within the last 20 s (its attack mark `fired`, **tunable** `POLICE.wanted`, Tuning > Police > Wanted > "Wanted for"; the same window police use): a shot, a thrown grenade other than smoke, a charge going off or a run-over (chapter 5, Being wanted). This does not need the police to see it. (2026-12-16: before, this went by being wanted, which every shot set; wanted now needs police to be shot at or to see the attack.)
4. A Covert agent who is not recognised is skipped unless the squad is watchful (has a living lookout, or is the mission's group) or the agent is inside this squad's zone.
5. Facing: beyond 4 m (**tunable** `GANG.closeNotice`, Tuning > Gangs > Noticing > "Notice all round within"), the hostile sees only a wide arc in front. An agent is out of view when the angle from the hostile's facing is more than about 109.5 degrees either side (cosine below minus one third), so there is a blind wedge of about 141 degrees behind (**fixed** `GANG_HABITS.blindCos` (themes/starter/content/combat.ts)). Within 4 m, facing does not matter.
6. There must be a clear line of sight (walls, roofs and height are handled by the line-of-sight rules).
7. If recognised: it becomes the "known" agent for this look (the nearest one wins).
8. Otherwise (a Covert agent seen by a watchful squad, or inside the zone): work out how much suspicion this look would add (see The awareness meter). The agent that would add the most is the "suspect".

After checking every agent:

- If an agent was recognised, the whole squad is set off at that agent's position, as a sighting (see Alerting a squad). This takes priority over any suspect.
- Otherwise, if there is a suspect, the meter rises (see below).

Why: "A Covert agent passes for someone on the street, except to a watchful squad, whose meter fills while it watches one" (code comment, hostileWatch). Chris asked for "covert agents who don't draw attention unless a scenario has lookouts" (decisions.md, 2026-12-13, Awareness as a per-gang meter).

Why, confirmed 2026-12-14: Covert means weapons concealed. Police ignore it, gangs on site (a guarded compound) escalate, and ordinary street gangs do not recognise Covert agents. Chris: "No, only on-site gangs." A real disguise that would also fool gangs is a later idea (.context/ideas.md).

Code: src/sim/gangs.ts hostileWatch, gangReach, gangRecognises, gangDistracted; src/sim/awareness.ts watchful; src/sim/lineOfFire.ts viewBonus, clearLine.

## The awareness meter

Each hostile squad (group) has one awareness record, made the first time it is needed. It holds the meter (0 to 1000), the tick it last saw the agents, where, the tick a look last fed the meter, and when it last passed word. Police squads keep records of the same shape (chapter 5).

Thresholds, in meter points (the top of the meter is 1000, **fixed** `AWARE.max` (themes/starter/content/combat.ts), not in the Tuning panel):

| Level | Meter | Meaning |
|---|---|---|
| Unaware | 0 | Covert agents pass as people on the street. |
| Suspicious | 250 or more (**tunable** `AWARE.suspect`, Tuning > Gangs > Awareness > "Suspicious at") | The squad stops, looks, and its leader may go over (see Suspicion). |
| Knows | 500 or more (**tunable** `AWARE.know`, Tuning > Gangs > Awareness > "Knows you on sight at") | Every agent is recognised on sight, Covert or not, which sets the squad off. |
| Full | 1000 | Set whenever the squad is set off by a sighting or a hit from an agent. |

Filling from suspicion (only from a suspect, see Noticing agents):

- Each look by any member records the sighting time and the suspect's position, even when the meter is not fed.
- The meter is fed at most once per 4 ticks per squad, however many members are watching (the first feed is always allowed).
- The gain per feed slides with distance:

  gain = gainFar + (gainNear - gainFar) x (reach - distance) / reach

  where reach is that agent's noticing reach for this hostile (zone multiplier included). gainFar is 25 points (**tunable** `AWARE.gainFar`, Tuning > Gangs > Awareness > "Suspicion per look, far"); gainNear is 100 points (**tunable** `AWARE.gainNear`, Tuning > Gangs > Awareness > "Suspicion per look, close"). At 5 feeds a second that is 125 to 500 points per second.
- In the squad's own zone: times 200% in the outer ring, 500% in the warning ring (see Guarded zones).
- The meter is capped at 1000. If a feed takes it to 1000, the squad is set off at the suspect's position.

In practice the squad is set off on reaching 500, not 1000: on the next look after the meter reaches the "knows" level, the suspect counts as recognised and sets the squad off, which then fills the meter to 1000. Reaching 1000 directly from a feed needs a single gain bigger than the gap between "knows" and full (500 points with defaults), which the default numbers never produce. Example: a watchful squad sees a Covert agent at point blank on open street; 100 points a feed means Suspicious at the third feed (about 0.4 s after the first) and set off about 1 s after it first saw the agent. At the edge of its view, 25 points a feed means about 2 s to Suspicious and about 4 s to set off.

How long "knows" lasts, and how it drains, is in Cooling.

Why: "a GTA-like awareness that rises while seen and cools off out of sight" (decisions.md, 2026-12-13, Awareness as a per-gang meter). "One look per squad every few ticks, however many are watching" (code comment).

The squad is set off once the meter reaches `AWARE.know` (half), because from then on any agent it sees is recognised; the check against `AWARE.max` is almost never the trigger. The in-game help says so ("once it is half full they know you and come for you"; decisions.md, 2026-12-15 "Clean-up of open points": the help, not the code, was changed).

Code: src/sim/gangs.ts hostileWatch; src/sim/awareness.ts heatOf; src/sim/worldState.ts Heat.

## Suspicion: stopping and going to look

A squad member that is not alerted, while its squad's meter is at Suspicious (250) or more but the squad has not been set off:

1. The leader of a street squad (not a zone squad), when it is more than 6 m (**tunable** `AWARE.investigate`, Tuning > Gangs > Awareness > "Comes to look until within") from the last suspicious sighting, re-issues a move every 2 s (40 ticks, staggered by id, **fixed** `GANG_HABITS.suspectEvery` (themes/starter/content/combat.ts)): the whole squad, lookouts excepted, goes towards the sighting in a wedge with 1.6 m spacing, arriving together, at patrol pace.
2. Otherwise, any member (the leader on other ticks too) that is moving stops once it is within 6 m of the sighting.
3. A member that is standing turns to face the sighting.
4. Its idle count is set to at least 1 s (20 ticks), so it does not start a new patrol straight after.

Zone squads never walk over; they stop and face the sighting. Lookouts are not affected (their own rules come first). Police use the same rules for their suspicious squads (chapter 5).

Code: src/sim/gangs.ts suspiciousThink.

## Alerting a squad

"Setting off" a squad is the one way a hostile goes from patrolling to hunting. It takes a point (where to look) and two flags: whether the squad now knows the agents by sight, and whether the squad was struck (shot at).

What sets a gang squad off, and with which flags:

| Cause | Point | Knows the agents | Struck |
|---|---|---|---|
| A member sees a recognised agent | the agent | yes | no |
| A suspicion feed takes the meter to 1000 | the suspect | yes | no |
| A member is hit by any shot | the shooter | yes if the shooter is an agent | yes |
| A shot at a member misses | the shooter | yes if the shooter is an agent | yes |
| An agent's "Fire here" round lands within the splash of a member | the agent | yes | no |
| A loud event within hearing (see Hearing) | the event | no | no |
| Word from a hunting gang within help range (see Word between gangs) | the reported sighting | yes | no |
| The mission target goes down | the target | yes | no |
| A backup car unloads its crew | the crew's last known point | yes | no |
| Corrupt police fighting an agent nearby | the agent | yes | no |
| Testing ground Hunt posture | the nearest agent | yes | yes |

What happens, in order:

1. If the squad is a gang (group below 1000), was not struck, and its posture is Hold fire: nothing happens at all (see Squad posture).
2. Reaction factor: 40% if the squad holds a zone and the point lies in its core, else 100%.
3. Every living hostile or officer of that group, including lookouts and anyone riding:
   - If not yet alerted: becomes alerted, its top speed and speed become 4.4 m/s, any move order is dropped, and (unless it is reloading) it cannot fire for its first-shot delay: (1.2 s + (unit id x 7 mod 13) ticks) x the reaction factor. The base is 1.2 s, 24 ticks (**tunable** `REACTION.base`, Tuning > Everyone > Reaction > "First-shot delay"); the spread is up to 0.6 s, 12 ticks (**tunable** `REACTION.spread`, Tuning > Everyone > Reaction > "Extra delay, up to"). A delay already longer is kept.
   - Its last-seen point becomes the alert point, and its alert time becomes now. Already-alerted members get this update too.
4. If the squad now knows the agents and is a gang: the sighting time and point are updated. The meter is set to 1000, and the squad's known-since time to now, only if the squad was struck or has no known-since time yet (it did not know the agents before). Seeing an agent it already knows does not refill the meter, so recognition wears off on schedule (see Cooling); being shot at or hit renews it.

A noise alone alerts a squad without raising its meter, so it hunts the spot but does not attack Covert agents it then sees unless they are recognised for some other reason.

Why: the first-shot delay "Gives the player a beat to react when a fight starts" (code comment, REACTION). "Defenders set off by someone in their core are already braced for it" (code comment, alertGroup). A noise "alerts without raising it, so the gang hunts the spot but doesn't shoot Covert agents" (decisions.md, 2026-12-13, Awareness as a per-gang meter).

Code: src/sim/awareness.ts alertGroup; src/sim/fighting.ts applyDamage, shoot, fireAtSpot; src/sim/mission.ts updateMission; src/sim/riding.ts unloadCar.

## Hearing

When an event that gangs look into happens (**fixed** `EVENT_KINDS[].gangsLook`: gunfire, an explosion, someone hit by a car, a car fire; not an alarm or a police siren), every living hostile that is not alerted and is within 60% of the event's hearing distance (**fixed** `GANG_HABITS.hearPct` (themes/starter/content/combat.ts)) sets its squad off at the event, without knowing the agents. Until 2026-12-16 every event with a fear radius did this, sirens included, so each police squad arriving with its siren drew the gangs within 54 m onto the scene.

| Event | Hearing distance (**fixed** `EVENT_KINDS[].hear` (themes/starter/content/events.ts)) | Gangs react within |
|---|---|---|
| Gunfire | 70 m | 42 m |
| Explosion | 130 m | 78 m |
| Police siren | 90 m | never (`gangsLook` off) |
| Hit by a car | 45 m | 27 m |
| Car fire | 50 m | 30 m |
| Alarm | 55 m | never (fear 0) |

- Any gunfire counts, whoever fires: agents, other gangs or police. One gunfire event is made per burst and place (not again within 1.5 s and 12 m).
- The alarm raised when the mission target goes down has fear 0, so it alerts no gang by sound; the target's own group is set off directly by the mission instead.
- Hearing ignores walls, facing and line of sight.

Code: src/sim/awareness.ts hostilesHear; src/sim/civilians.ts addEvent; src/sim/fighting.ts gunNoise.

## Hunting

An alerted (non-lookout) hostile, each tick:

1. If it has a target it can hit: it refreshes its last-seen point and alert time from the target.
   - If its nerve is 80 or more and it is more than 4 m from the target, it charges: it keeps running at the target, firing as it goes (chapter 3, Nerve), and skips the rest of this step.
   - If it is stepping into cover (chasing state 2), it keeps going; once stopped, it clears that state.
   - Otherwise it stops if moving, and, unless its nerve is 80 or more (it takes no cover, chapter 3, Nerve), steps into nearby cover within 4 tiles (hostiles seek cover is **fixed** `HOSTILES_SEEK_COVER` (themes/starter/content/combat.ts), true; distance **fixed** `COVER_SEEK_TILES`).
2. If moving: carries on.
3. Gives up if no alert update has come for longer than the hunt time: 25 s (`GANG.search`), or 50 s for a zone squad (`ZONE.huntPct`). It stops being alerted, its top speed drops to the patrol pace, and it idles a random 3 to 8 s (60 to 159 ticks, **fixed** `GANG_HABITS.calmIdle` (themes/starter/content/combat.ts)) before patrolling again. Members give up one by one, each on its own alert time.
4. If it is pinned down (suppression at 60 or more for nerve 50, **tunable** `SUPPRESS.pin`, Tuning > Everyone > Suppression > "Pinned down at"; the threshold moves with nerve, chapter 3, Nerve), or its nerve is 20 or less (**tunable** `NERVE.holdBack`), it holds where it is. While it holds behind cover it still looks out for a shot now and then (chapter 3, Out from cover), unless pinned.
5. Only every 1 s (staggered by id) does it decide where to go:
   - Zone squads: if the last-seen point is more than radius + leash from the zone centre, it walks back to the centre if it is outside the radius, and otherwise waits.
   - If it is more than 2.5 m from the last-seen point (**fixed** `GANG_HABITS.lastSeen` (themes/starter/content/combat.ts)), it heads there at full top speed (4.4 m/s after being alerted). Points on a roof route up the stairs.

The alert time is refreshed whenever any member sees a recognised agent (every look sets the whole squad off again) or the squad is hit or alerted again, so a squad keeps hunting as long as someone in it keeps seeing the agents.

Who a hunting gang member shoots: see Who gangs shoot.

Why: "nothing for 25 s: back to patrolling" (code comment). Suppression: "at 60+ hostiles and police stop pushing toward the last place they saw you" (decisions.md, 2026-12-13, SMGs get a job). "Defenders don't follow far from home" (code comment).

Code: src/sim/gangs.ts hostileThink, chasePoint; src/sim/cover.ts seekCover.

## Cooling

Every tick, after all hostiles have thought, each meter above 0 may drain:

1. A squad is "hunting" while any living member (gang or police) of that group is alerted.
2. Forgetting. If the squad has a known-since time and more than 45 s (900 ticks) have passed since it (**tunable** `AWARE.forget`, Tuning > Gangs > Awareness > "Recognition wears off after"), the meter drains by `AWARE.decay` every tick, even while members can see the agents and even while the squad is hunting. When it reaches 0 the known-since time is cleared and the agents are strangers again. Nothing else is done for this squad this tick. Stance does not change this speed; Covert instead shortens the range recognition works at (see Noticing agents). Police records follow the same rule with their own values, and only while the wanted level is 0 (chapter 5).
3. A hunting squad whose meter is at "knows" (500) or more does not drain.
4. Otherwise, once more than 2 s (40 ticks) have passed since the squad last saw the agents (**tunable** `AWARE.hold`, Tuning > Gangs > Awareness > "Memory before cooling"), the meter drops by 2 points a tick, 40 a second (**tunable** `AWARE.decay`, Tuning > Gangs > Awareness > "Cooling rate"), down to 0.

Consequences with default numbers:

- After a fight, the hunt must end first (25 s with nothing seen, 50 s for zone squads) and then 2 s more before draining starts.
- From full: 12.5 s to fall below "knows" (Covert agents pass again), 25 s to reach 0.
- A squad that recognised the agents keeps knowing them for 45 s from its first recognition or the last time it was shot at or hit, then about 12.5 s more to fall below "knows", whatever it sees in that time.
- The known-since time is set by a first recognition, a struck alert, a suspicion feed reaching 1000, word arriving (if not set already) and a backup squad being created; it is cleared when the meter reaches 0.
- A squad alerted only by noise, with its meter below 500, drains as normal even while hunting.
- "Last saw" is updated by a suspicious look, by any alert that knows the agents (including every sighting of a recognised agent), by word arriving, and when a backup squad is created.
- With the cooling rate set to 0, meters never drain.

Why: "Draining starts 2 s after the last sighting once the hunt has stopped (25 s without a target)" (decisions.md, 2026-12-13, Awareness as a per-gang meter).

Why (forgetting, 2026-12-14): Chris: "gangs should also have the same cooldown with an ability to recognize previously engaged agents", and Covert should not change the cooldown: "what instead should reduce the range at which that recognition occurs ... but it doesn't speed up that cooldown's progress".

Code: src/sim/awareness.ts coolHeat; recognition and distraction in src/sim/gangs.ts gangRecognises, gangReach, gangDistracted.

## Who gangs shoot

- A gang member only picks targets while alerted.
- It shoots an agent only if it recognises that agent from where it stands, by the same test as spotting (Noticing agents, step 3): the agent is not Covert, or attacked anyone within 20 s, or stands in the core of this squad's zone, or the squad's meter is at 500 or more and, for a face the squad already knew, the agent is within the short Covert recognition range (`AWARE.covertRecognise` of the member's reach, which shrinks further while it is distracted). So a remembered Covert agent is not shot at from further than they would be recognised (Chris, 2026-12-14: "Yes, I think so"). Under the Hold fire posture it also needs to be alerted (which it already must be to pick a target).
- It shoots police officers while its own side is fighting them: the gang member is alerted or wanted and police are not corrupt (see Gangs and police).
- It never shoots civilians or other gang members.
- Among valid targets in range with a clear line of fire, it scores each as tactics x threat minus (100 - tactics) x distance / 10. Gang tactics is 25 (**tunable** `gang.tactics`, Tuning > Gangs > Fighting > "Target sense"). Target choice is the same for everyone who fights and is covered with combat.
- A gang member's attacks make it wanted for 20 s on the same terms as anyone else who is not police: only when the attack is on police or an officer on foot sees it (chapter 5, Being wanted).

So an alerted squad that only heard a noise holds fire on a Covert agent standing in front of it, until the agent is recognised (the squad's meter reaches 500, the agent fires or leaves Covert, or the agent is in the zone's core, which sets the squad off with full knowledge).

Agents, for their part, count every gang member as an enemy, alerted or not. An agent in Engage or Pursue opens fire on any gang member in range, which alerts that squad.

Code: src/sim/lineOfFire.ts isEnemy; src/sim/gangs.ts gangRecognises; src/sim/fighting.ts pickTarget, shoot.

## Word between gangs

Gangs that know the agents tell other gang squads nearby, after a delay.

Sending (every 0.5 s, 10 ticks, **hard-coded** `TWICE_A_SECOND` (src/sim/unit.ts): an engine work budget, gangWord in src/sim/gangs.ts; off entirely when the reach is 0):

1. Gang squads considered: groups 1 to 999 with at least one living member (riders included). Group 0 and police are left out.
2. A squad sends word if its meter is at "knows" (500) or more, it saw the agents within the last 2 s (`AWARE.hold`), and it has not sent word in the last 10 s (200 ticks, **tunable** `GANG_WORD.every`, Tuning > Gangs > Passing word > "Passes word at most every"). Its send time is recorded even if nobody receives it.
3. The word carries the sender's last sighting point and whether the sender is hunting.
4. Each other gang squad gets a warning unless:
   - it already has a warning on the way;
   - it already knows (meter at 700 or more and saw the agents within 2 s) and either the sender is not hunting or the receiver is hunting too;
   - its centre (the average position of its living members) is more than 60 m from the sighting point (**tunable** `GANG_WORD.reach`, Tuning > Gangs > Passing word > "Word reaches"; 0 turns word off).
5. The warning arrives 3 s later (60 ticks, **tunable** `GANG_WORD.delay`, Tuning > Gangs > Passing word > "Word takes"). It says "come and help" if the sender was hunting and the receiver's centre is within 30 m of the sighting (**tunable** `GANG_WORD.help`, Tuning > Gangs > Passing word > "Come to help within").

Arriving (checked every tick):

1. If the receiving squad has no living members, the warning is dropped.
2. Its meter is raised to at least 700 (**tunable** `GANG_WORD.meter`, Tuning > Gangs > Passing word > "Word gives awareness"), which is above "knows", so it recognises the agents on sight from then on, Covert or not. Its last sighting becomes the reported point and time now, and its known-since time becomes now if it had none, so the 2 s memory and then the normal cooling apply (700 falls below 500 after 2 s + 5 s).
3. If it is a "come and help" warning, the squad is set off at the reported point, knowing the agents (meter to 1000).
4. The HUD shows "Word is out: N more gangs know your faces." for the warnings that arrived on that tick.

Why: "Gang word is a delayed message queue (`w.warns`) so it is deterministic and saveable"; "Police groups (>= 1000) and lone units (group 0) are left out" (decisions.md, Wanted level and gang word, 2026-12-13).

Unclear from the code: step 4's "already knows" check compares the receiver's meter with `GANG_WORD.meter` (700), not with `AWARE.know` (500), so a squad at 600 that saw the agents just now still gets the (unneeded) warning. It is not clear whether that is deliberate.

Code: src/sim/gangs.ts gangWord; src/sim/police.ts groupCentre; src/client/status.ts updateWanted (toast).

## Gang backup

While a gang hunts the agents, it calls in a car (or train) of new gang members now and then.

Needs:

- Arrivals on: **setting** "Settings > Police and gang backup drive in by car (next city)" (`settings.arrivals`, default on); **world option** `opts.arrivals` (default off; the testing ground runs with it off).
- An interval above 0: one every 45 s (900 ticks, **tunable** `GANG_BACKUP.every`, Tuning > Traffic > Arrivals > "Gang backup every"; 0 = never).
- Fewer than 3 backups so far this city (**tunable** `GANG_BACKUP.max`, Tuning > Traffic > Arrivals > "Most gang backup cars").

Every 0.5 s (10 ticks):

1. Find the lead: the first living, alerted gang member not riding anything, in groups 1 to 999, whose squad's meter is at "knows" (500) or more. A squad hunting only on a noise does not count.
2. No lead: the backup timer is cleared.
3. A lead and no timer running: the timer is set for 45 s from now.
4. Timer reached: the next timer is set 45 s on (this happens even if no car can be found below, so a failed call waits a full interval).
5. The new squad gets group number `nextGang` (901, 902 and so on; see Gang squads).
6. By train if a train on the map still has to stop at a platform within 30 m of the lead's last-seen point (**fixed** `RAIL_RIDE.arriveNear` (themes/starter/content/vehicles.ts)). They ride to that platform, get off and walk to the point.
7. Otherwise by car: a gang car (purple) starts on a road about 70 m away (**tunable** `VEHICLE.arriveFrom`, Tuning > Traffic > Arrivals > "Police and gang cars start") and drives to the lead's last-seen point. If no start spot or route is found, no backup is sent this time.
8. The crew is 3 (**tunable** `GANG_BACKUP.squad`, Tuning > Traffic > Arrivals > "Gang members per car"), made like any hostile (health, weapon rotation).
9. The backup count and `nextGang` go up by one. Each crew member's last-seen point is the lead's; the new squad's meter is set to 1000 with the sighting at that point and its known-since time now.
10. When a car arrives and unloads, the squad is set off at the first living rider's last-seen point, knowing the agents. A train arrival is set off the same way when its first member steps onto the platform, at that member's last-seen point, and the squad hunts from there (decisions.md, 2026-12-15 "Clean-up of open points"; before then train-borne backup walked in unalerted).

While riding, crew members do not watch, and no member is alerted, so the new squad's meter cools like any other (2 s, then 2 points a tick). Arriving, by car or by train, sets every member off (alerted). The meter goes back to 1000 only if it has cooled to nothing on the way, which makes the squad strangers to the agents again; otherwise it stays where it has cooled to.

Police and gang cars cannot be boarded by agents.

Why: arrivals are "a world option (default off headless, on in the client) so old police timings/tests hold" (decisions.md, Cars, 2026-12-13). The testing ground has no backup because Chris wanted "to be able to control exactly what actors are engaged or added" (decisions.md, 2026-12-13, Testing ground has only what's placed).

Code: src/sim/gangs.ts gangBackup; src/sim/riding.ts trainArrival, boardSquad, unloadCar; src/sim/vehicle.ts arrivalCar; src/sim/emergency.ts crewCar.

## Squad posture (testing ground)

`world.posture[0]` sets how every gang squad behaves; `world.posture[1]` does the same for police (chapter 5). It is changed only by the `posture` command, from the testing ground's buttons: **testing ground** "Testing ground > Gangs > Hold fire / Normal / Hunt" (`world.posture[0]`, default 1, Normal). It is saved with the world and replayed like any command.

| Posture | Effect on gangs |
|---|---|
| 0 Hold fire | Alerting a gang squad is ignored unless it was struck (hit or shot at). Sightings, noises, word, corrupt allies and the mission alarm do not set it off. Its meter can still fill from suspicion and from word, but the alert that would follow is ignored. A gang member also needs to be alerted to count an agent as an enemy. In-game help: "Gangs never start a fight; they answer only when shot at." |
| 1 Normal | As described in this chapter. |
| 2 Hunt | Every 1 s, each gang squad (one check per group, members riding anything skipped) is set off at the nearest living agent, anywhere on the map, with no sight needed, as if struck and knowing the agents. In-game help: "Every gang squad goes after the nearest agent." |

A gang squad's posture is read from side 0 when its group is below 1000.

Why: the testing ground lets Chris "control gangs and police, tune their mode and aggressiveness" (decisions.md, 2026-12-13, Testing ground).

Code: src/sim/orders.ts applyCommand (posture); src/sim/awareness.ts alertGroup; src/sim/gangs.ts huntNearestAgents; src/sim/lineOfFire.ts isEnemy; src/sim/worldState.ts POSTURES; src/client/worldSetup.ts setupWorldSetup.

## Gangs and police

With honest police (**setting** "Settings > Corrupt police: cops side with the gangs against your agents (off: cops and gangs fight once a gang is shooting; next city)" (`settings.corrupt`, default off); **world option** `opts.corrupt`, default off; the testing ground's "Corrupt cops" button toggles the same setting and restarts the setup):

- Police treat a gang member as a foe while it is shooting at someone (alerted, with a living target) or wanted (attacked police, or was seen attacking, within 20 s). The gang member treats officers the same way under the same condition, so police and a gang in a gunfight fight each other. A gang member who is only alerted (gone to look at a noise, searching, or running) is left alone.
- Why (2026-12-16): random city events (chapter 2) put nearby gangs on alert and brought police to the same spot, and police then shot gang members who had only come to look, so large police-gang fights broke out far from the agents. Chris: "Just their mere presence, even if they're running, isn't a threat per se."
- A police shot that hits or misses a gang member sets that gang's squad off at the officer's position, as struck but without knowing the agents (no meter change).
- Gang gunfire is a noise like any other: it alerts other gangs in hearing and can bring police (chapter 5).
- With the police posture "Shoot on sight", police count every gang member as wanted.
- Agents earn no wanted points for hurting gang members (chapter 5, `HEAT.hitGang` and `HEAT.killGang`, both 0).

With corrupt police:

- Police and gangs never treat each other as foes.
- An agent that some alerted gang member is shooting at this tick counts as a foe to police, as if wanted.
- Every 0.5 s (10 ticks, **hard-coded** `TWICE_A_SECOND` (src/sim/unit.ts): an engine work budget, joinCorruptAllies in src/sim/gangs.ts): for each living, alerted officer or gang member whose target is a living agent, every squad of the other side within 25 m of it (**fixed** `ALLY_REACH`, themes/starter/content/combat.ts) is set off at that agent's position, if at least one of its members is not alerted and not riding. Each squad is called at most once per check. A gang squad called this way knows the agents (meter to 1000).

Why: Chris: "unless a story includes corruption, cops and gangs should be aggressive to each other when there's a battle or weapons drawn"; for corruption, "not just off but aligned" (decisions.md, 2026-12-13, Police vs gangs).

Code: src/sim/police.ts policeFoe, gangShooting, wantedBy; src/sim/gangs.ts gangFighting, joinCorruptAllies, ALLY_REACH; src/sim/lineOfFire.ts isEnemy.

## Shared with police

The police reuse these parts of the gang code (their own rules are in chapter 5):

- The same awareness record and meter scale, with the gang thresholds `AWARE.know`, `AWARE.suspect`, `AWARE.hold`, `AWARE.decay` and `AWARE.investigate` (the Tuning panel's police entries say "Thresholds and cooling are the gangs' (Gangs > Awareness)").
- Setting a squad off (with the same first-shot delay), the suspicion rules (stop, face, leader goes to look), heading for a last-seen point, the leader rule, cooling and the AWARE button's summary.
- The patrol pace `PACE.patrol`.
- Setting a squad off fills the meter only for groups below 1000, so setting a police squad off never fills its meter that way.

Code: src/sim/awareness.ts alertGroup, heatOf, coolHeat, awareness; src/sim/gangs.ts suspiciousThink, chasePoint, isLeader; src/sim/police.ts policeThink.

## Agents' location orders and gangs

Location orders (DUTY) belong to the agents' chapter; where they touch gangs:

- Fire here targets any gang member in the zone, alerted or not.
- Fire here at a bare spot puts rounds within 3 m of it (**tunable** `DUTY.splash`, Tuning > Agents > Location orders > "Fire here: spread at a bare spot"); every gang member within that distance of where a round lands is rattled and its squad set off at the shooting agent, knowing the agents (not counted as struck, so the Hold fire posture ignores it).
- Agents firing make them wanted for 20 s, so any gang that sees them afterwards recognises them, Covert or not.

Code: src/sim/fighting.ts fireAtSpot; src/sim/mission.ts zoneTarget.

## What the player sees

The AWARE button, at the top of the screen, shows the most alarmed squad, gang or police:

1. Squads with no living members, or a meter of 0, are skipped.
2. Level per squad: 3 HUNTED if the meter is at 500 or more and the squad is hunting (any member alerted); 2 KNOWN if at 500 or more and not hunting; 1 SUSPICIOUS if between 1 and 499.
3. The highest level wins; on a tie, the higher meter; on an equal meter, the first record.
4. For KNOWN, the seconds shown are the time until Covert agents can pass that squad again: the time until the drain starts plus the time to drain below 500, that is max(0, drainAt - now) + ceil((meter - know + 1) / decay) ticks, shown in whole seconds rounded up. drainAt is the last sighting plus the 2 s memory (`AWARE.hold`), or, when the squad has a `knownAt` mark and is not a police squad while the wanted level is above 0, the earlier of that and `knownAt` plus the forgetting time (`AWARE.forget` for gangs, `POLICE_AWARE.forget` for police). (2026-12-16: before, the forgetting rule was left out and the countdown could be off. Code: awareness.ts awareness.)
5. Text: "SUSPICIOUS" (the button fills with the meter as a share of 1000), "KNOWN Ns" or "HUNTED", prefixed "POLICE " when the squad is police. The button is hidden at level 0.
6. The first time it turns SUSPICIOUS, a toast explains it. Tapping it moves the camera to the nearest member of that squad the player can see, or says "They are out of sight".

Other signs:

- An amber mark beside a gang member's health bar grows with its squad's meter while that member is not alerted; it turns orange at 500 or more.
- Gang members are drawn red, brighter when alerted; lookouts orange, brighter when alerted.
- Guarded zones show as three faint red rings (radius, warning ring, core) once seen (the compound always), while the group has living members. A KEEP OUT / WARNING / TOO CLOSE button shows the deepest level any living agent stands at, with toasts on first entering a zone and on reaching the core; tapping it moves the camera to that zone.
- "Word is out: N more gangs know your faces." when word arrives.

Code: src/sim/awareness.ts awareness; src/sim/mission.ts zoneAlarm; src/client/status.ts updateAware, updateZone, updateWanted, nearestAware; src/client/view/overheadMarks.ts suspicion; src/client/view/units.ts; src/client/view/mapMarkers.ts.

## Tuning presets

The Tuning panel's "Start from" presets reset every value and then scale some, including these gang ones:

| Value | Forgiving | Hard |
|---|---|---|
| `gang.spot` | 80% | 115% |
| `AWARE.gainFar`, `AWARE.gainNear` | 70% | 130% |
| `AWARE.decay` | 200% | 50% |
| `REACTION.base` | 175% | 50% |
| `REACTION.spread` | 150% | 50% |
| `gang.hp` | 85% | 120% |
| `gang.tactics` | 60% | 180% |
| `GANG_WORD.help` | 60% | 140% |
| `GANG_BACKUP.every` | 150% | 70% |

Code: src/client/tuning.ts PRESETS, applyPreset.
