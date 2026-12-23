# 3. Combat

This chapter covers everything that happens once guns come out: who may shoot whom, how a shooter picks a target, when a line of fire is clear, how cover, height, movement and suppression change the chance to hit, how much a hit takes off, ammo and reloading, and what happens when someone goes down. It also covers the things an attack does to the police side of the game (the attack mark, the wanted time and the squad's wanted points), but not how the police respond to them.

Source: `src/sim/fighting.ts`, `src/sim/lineOfFire.ts`, `src/sim/cover.ts` (hit chance and cover), `src/sim/loadout.ts` (weapons carried, ammo), `themes/starter/content/combat.ts` (WEAPONS, UNIT_TYPES, FIGHT_PACE, ENEMY_RAMP, SUPPRESS, REACTION, HEIGHT, COVER_PENALTY), `themes/starter/content/agents.ts` (STAT_EFFECT), `src/sim/police.ts` (policeFoe, policeKnows, policeRecognises, policeHoldsFire, earnWanted), `src/sim/gangs.ts` (gangRecognises), `src/sim/awareness.ts` (alertGroup), `src/client/tuning.ts` (Tuning panel ids).

Pointers to other chapters: how agents move in a fight (stepping into cover, Pursue bounding forward, helping squadmates, going back to their post) is chapter 2. How the police react to wanted agents and wanted points is chapter 5. Car damage, car fires, blasts from exploding cars and run-overs are chapter 6. How gangs and police come to be on alert, and how squads come to know the agents by sight, is the awareness material (gang and police awareness meters); this chapter only uses the results.

## The combat pass each tick

Combat is resolved once per tick (20 ticks a second), after every unit has thought and moved. It runs over every unit in the world's unit list, in list order (creation order), so a unit earlier in the list fires first within a tick, and a unit killed earlier in the pass does not fire that tick.

1. Shot records older than 6 ticks (0.3 s) are dropped (**hard-coded** `SHOT_KEEP` (src/sim/fighting.ts, resolveCombat): engine bookkeeping, kept only for the drawing).
2. For each unit, in list order:
   1. Its suppression drains by `SUPPRESS.decay` (see Suppression). This happens for every unit, dead or unarmed included. Then, if it is out from cover and is moving, reloading, dead, up on a roof, walkway or train, in a car, or pinned down, it goes back in (see Out from cover).
   2. A dead unit (health 0) or an unarmed one (no weapon in hand) does nothing more.
   3. It brings its gun up, puts it down, or swings it toward what it means to shoot (see Bringing a gun to bear). This uses the target it had at the end of last tick, or its Fire here spot.
   4. If its cooldown is above zero, the cooldown counts down by one tick and the unit does nothing else this tick. If this brings a running reload to zero, that gun's magazine is filled. If the unit is reloading a gun that is not the one in hand (a top-up of a spare), then every 10 ticks (on ticks where tick + unit id is a multiple of 10, **hard-coded** `TOPUP_LOOK_EVERY` (src/sim/fighting.ts, resolveCombat): an engine work budget) it checks for a target, and if it finds one the spare's reload is abandoned (the spare keeps the rounds it had).
   5. Otherwise, if it is dazed by a flashbang (see Grenades and smoke) or climbing a ladder or fire escape (chapter 1, Walkable roofs, stairs and levels; standing on a fire escape platform is not climbing, so it fights from there), it has no target and does nothing more this tick. Otherwise it chooses a target (see Choosing a target) and records it as its current target. If it has a target and is standing still, it also records the cover it holds against that target (display only; see Cover).
   6. No target: an agent with a Fire here order may fire at the bare spot (see Fire here at a bare spot). Otherwise it may look out from cover for a shot (see Out from cover), and if the unit has had no target and fired no shot for `TOPUP_AFTER` ticks, it tops up its guns (see Ammo). Done for this tick.
   7. With a target: the unit is marked busy this tick, picks the best gun for the target (see Choosing a gun), and then does one of: reload the gun in hand if it is empty and no better loaded gun reaches; swap guns; or fire if the gun in hand reaches the target and is up and pointing at it (see Bringing a gun to bear; until then it does nothing more this tick). An officer about to fire may hold fire instead because of bystanders in the way; it then waits `POLICE_CROWD.pause` (see chapter 5, Holding fire near bystanders).

The cooldown is one counter shared by firing, reloading, swapping guns and the reaction delay. Because a unit spends the tick on which the counter reaches zero doing nothing, the real gap from one action to the next is the cooldown plus one tick. For example a cooldown of 5 ticks means a shot every 6 ticks. A shot sets the cooldown to its gap less one, so the gap between shots is exactly the gap worked out in Fire pace.

Code: `src/sim/tick.ts` stepWorld; `src/sim/fighting.ts` resolveCombat.

## Who counts as an enemy of whom

A shooter treats a target as an enemy by these checks, tried in this order. The first that gives an answer decides.

0. Off limits (src/sim/lineOfFire.ts offLimits): if either is caught on the shock lasso, or the shooter is an agent and the target is the mission's ward (the client, the hostage, the one a subdue mission wants alive): not an enemy, and no order changes that. Every way a shooter comes to fire on someone asks this first: picking a target, keeping on at the last one, an attack order (refused outright for such a target; in the client a tap on the one to take alive sends the lasso after them instead), and a Fire here zone. Grenades, charges and car blasts still hurt them. Why (2026-12-22): Chris, "as soon as I lassoed him, one of my other agents shot him dead, and the mission failed": an attack order, a Fire here zone and keeping on at the last target each skipped the enemy check.
1. If either side is a civilian: not an enemy. Civilians never shoot and are never shot at on purpose.
2. If the shooter is riding a vehicle and may not fire from it: not an enemy (nobody is). Anyone aboard a train may fire out of its windows. In a car, only an agent may fire, and only as a passenger, or as the driver once the car has stopped (speed 0); never from a wrecked car or a car that no longer exists. So gang members and officers never fire from cars.
3. If the target rides a car that no longer exists: not an enemy. Otherwise people in cars and on trains can be targets (see Damage for how the vehicle shields them).
4. Shooter is an officer: the target is an enemy if it is not an officer and either it is a police foe (below) or, for an agent, the officer recognises that agent (below).
5. Shooter is an agent and target is an officer: an enemy if the agent is a police foe, or the officer is engaging agents (below).
6. Target is an officer and the shooter is a gang member: an enemy if the gang member is a police foe.
7. Shooter is a gang member and target is an agent: an enemy if the gang's side is not set to Hold fire or this gang member is alerted, and this gang member recognises the agent (below).
8. Otherwise: an enemy only if the shooter is an agent and the target is a gang member. Agents always count gang members as enemies, alerted or not.

Everything not listed is not an enemy: agents never shoot agents, officers never shoot officers, and gang members never shoot gang members, even from a different gang.

Summary table (shooter in rows):

| Shooter \ Target | Agent | Gang member | Officer |
|---|---|---|---|
| Agent | never | always | if this agent is a police foe, or the officer is engaging agents |
| Gang member | if (gang side not Hold fire, or this member alerted) and it recognises the agent | never | if this gang member is a police foe |
| Officer | if the agent is a police foe, or the officer recognises the agent | if the gang member is a police foe | never |

Terms used above:

- **Wanted**: the unit's wanted timer is running (it attacked police, or was seen by police attacking, within the last 20 s; see Wanted time and wanted points), or the police side is set to Shoot on sight and the unit is an agent or a gang member.
- **Police foe**, for a gang member: the police are not corrupt, and the gang member is alerted or wanted.
- **Police foe**, for an agent: the agent is wanted, or the police are corrupt and some living, alerted gang member currently has this agent as its target.
- **A police squad knows an agent by sight**: the police side is not set to Stay out, and that squad's awareness meter is at `AWARE.know` (500 of 1000) or above (**tunable** `AWARE.know`, Tuning > Gangs > Awareness > "Knows you on sight at"; police use the gangs' threshold). Only agents can be known this way.
- **An officer recognises an agent**: its squad knows the agent by sight and, if the agent is Covert and not a police foe, the agent is within `POLICE_AWARE.covertRecognise` of the officer's notice reach (chapter 5, spotting).
- **A gang member recognises an agent**: the agent is not in Covert stance, or the agent's attack mark is running (it attacked anyone within 20 s), or the agent is in the core of the member's zone, or the squad's awareness meter is at `AWARE.know` or above and, for a face the squad already knew, the agent is within `AWARE.covertRecognise` of the member's notice reach (chapter 4, Noticing agents).
- **An officer is engaging agents** (police rules added 2026-12-14): the officer is alerted, and either its current target is an agent (any agent, not necessarily the one asking) or its squad knows this agent by sight.

Switches that change these rules:

- Corrupt police: **setting** "Settings > Corrupt police" (`settings.corrupt`, default off), passed to the sim as **world option** `opts.corrupt` (sim default off). With it on, police and gangs never count each other as foes, and an agent a gang member is shooting at counts as a police foe.
- The testing ground's posture buttons set a side's posture (`world.posture`, gangs first, police second; 0 Hold fire / Stay out, 1 Normal, 2 Hunt / Shoot on sight; default Normal for both). They are a sim command, so they are logged and replayed. Gang posture Hold fire stops unalerted gang members from counting agents as enemies; police posture Stay out means no police squad knows anyone by sight; police posture Shoot on sight makes every agent and gang member count as wanted.

An attack order overrides all of this for the agent given it: the ordered target (a gang member or officer, the only kinds an attack order accepts) can be hit even when it is not an enemy (see Line of fire, "can hit"). A Fire here order also shoots gang members and officers in its zone whether or not they are enemies (see Choosing a target).

Why:
- Police versus agents (decisions.md, 2026-12-14 "Police as a threat; recognition wears off"): "Agents count an officer as an enemy only while that agent is wanted (policeFoe), or while the officer is going after agents: shooting at one, or alert with its squad knowing the agent (policeEngaging in lineOfFire.ts). Recognition alone (policeKnows) no longer makes agents open fire. Police still shoot agents they know by sight; gang/police relations unchanged." The code comment cites Chris, 2026-12-14: "recognition alone is no reason to open fire". The decision takes "active wanted level" to mean the agent's own wanted time for who agents may fire on.
- Police versus gangs (decisions.md, 2026-12-13): Chris wanted cops and gangs to be aggressive to each other when there is a battle or weapons drawn, "unless a story includes corruption"; corrupt police are "not just off but aligned" with the gangs. Since 2026-12-16 "weapons drawn" means a gang member shooting at someone, not one only alerted (chapter 4, Gangs and police).
- Drive-bys (decisions.md, 2026-12-13 "Cars: damage, run-overs, drive-bys, arrivals"): an agent may fire from a car as a passenger, or as the driver once stopped; riders are targetable.
- Trains (decisions.md, 2026-12-13 "Trains part two"): anyone aboard shoots out and can be shot.

Code: `src/sim/lineOfFire.ts` isEnemy, policeEngaging, firesFromCar; `src/sim/police.ts` wantedBy, policeFoe, policeKnows, policeRecognises; `src/sim/gangs.ts` gangRecognises; `src/sim/gangs.ts` gangFighting; `src/sim/orders.ts` (attack command).

## Choosing a target

A unit chooses a target only on ticks when its cooldown is zero (see The combat pass). It tries these in order:

1. A gang member or officer that is not alerted chooses nothing. (How they become alerted is the awareness material. Agents have no alert state and are always ready.)
2. An agent with a Fire here order uses the Fire here choice (below) and nothing else.
3. An agent with no attack order whose stance does not fire at will (Covert; **fixed** `STANCES.fireAtWill` (themes/starter/content/combat.ts)) chooses nothing, even when shot at, unless it has a Guard order. A Covert guard only considers enemies inside its guard ring.
4. An agent with an attack order takes the ordered target if it can hit it now, unless an enemy close by outweighs it: in a stance that fires at will, every enemy within 10 m (**fixed** `THREAT.near` 10000 mm, themes/starter/content/combat.ts) that it could pick in step 6 is scored as in step 6, and the ordered target is scored the same way with its threat raised by half first (**fixed** `THREAT.order` 50 %); the best of them wins (the ordered target on a tie). A Covert agent always takes the ordered target. If it cannot hit the ordered target:
   - a stance that fires at will (Engage, Pursue) falls through to the normal choice below, so while it closes in it shoots other enemies in reach;
   - a Covert agent chooses nothing while it closes in (an attack order replaces any duty, so it has no guard ring then). The attack order is its licence to fire at that one target, not at others (decisions.md, 2026-12-15 "Clean-up of open points").
5. Sticky target: if the unit already has a target and can still hit it, it keeps it until 20 ticks (1 s) have passed since it last chose from scratch (**fixed** `REPICK_TICKS` (themes/starter/content/combat.ts); the tick is kept on the unit as `picked`). The first time it is ready to fire after that, it chooses again. So a fast gun re-picks about once a second like any other. A sticky target is kept even if it has moved out of the shooter's sight, as long as it can still be hit: a shooter keeps track of someone it is already firing at.
6. Otherwise it scores every living unit that is an enemy, within reach (the longest range of any gun it carries, stretched by the high ground), with a clear line of fire, that it can place (below) (and, for a Covert guard, inside the guard ring), and takes the highest score. On a tie the first in the unit list wins.

Placing a target (src/sim/fighting.ts, seesToShoot), any one of:
- the candidate's current target is this shooter: its muzzle gives it away;
- the candidate is in the shooter's view cone (chapter 1, The view cone) and within its own sight: its type's spotting range (agents 28 m with their sight stat, gang members 24 m, officers 26 m; `agent.spot`, `gang.spot`, `cop.spot`) plus one tile per `HEIGHT.viewPer` of the shooter's floor height, up to `HEIGHT.viewMax` tiles, as for fog;
- for an agent only: the candidate is within that sight, and in the view cone, of another living agent on foot who stands within the squad link (`SQUAD_LINK.radius`) of the shooter and has a clear line of sight to it. The squadmate calls the target out.

Stance and recognition (who counts as an enemy) are separate (above); this only says where the shooter can tell someone is.

Score:

score = tactics × threat − (100 − tactics) × distance(mm) / 10

- `tactics` is the shooter's type's target sense, 0 to 100 (see Unit types): agents 70 (**tunable** `agent.tactics`, Tuning > Agents > Senses and fighting > "Target sense"), gang members 25 (**tunable** `gang.tactics`, Tuning > Gangs > Fighting > "Target sense"), officers 45 (**tunable** `cop.tactics`, Tuning > Police > Fighting > "Target sense"). 0 shoots whoever is closest, 100 the biggest threat.
- `threat` is how dangerous the candidate is to the shooter (**fixed** `THREAT` (themes/starter/content/combat.ts), used by threatPosedBy in src/sim/fighting.ts):
  - unarmed: 0;
  - otherwise weapon damage at the distance between them (see Damage falls off with distance) × rate of fire × 5 / 3 (the table's own numbers, before Fight pace): within effective range pistol 30000, SMG 56666, long rifle 21750, shotgun 44666, machine pistol 60000;
  - plus half again if the candidate's current target is this shooter;
  - plus a third again (of the running total) if the candidate is below a third of its maximum health;
  - then, within 10 m (**fixed** `THREAT.near` 10000 mm), raised for nearness: threat + threat × 3 × (10 m − distance) / 10 m (**fixed** `THREAT.nearMul` 3), so four times as much at point blank, two and a half times at 5 m, unchanged from 10 m out (nearThreat in src/sim/fighting.ts). Someone close is harder to miss and harder for them to miss you. For example, an agent scores a pistol-armed gang member 2 m away at 70 × 10,200 − 6,000 = 708,000 and one with a machine pistol 16 m away at 70 × 6,000 − 48,000 = 372,000, so it shoots the near one; at 8 m the pistol scores 70 × 4,800 − 24,000 = 312,000 and the machine pistol wins. With an attack order on the machine pistol, that target counts 9,000 threat (582,000), so the pistol at 2 m still comes first, at 5 m (510,000) it doesn't, unless it is aiming at the agent (half again: 763,500).
  - Why: Chris, 2026-12-18. First an agent "was firing past an enemy right in front of him ... If something gets really close and has a shot on you, that has to become the most immediate threat and thing to engage"; that was briefly a hard rule (the nearest enemy within 4 m in a fight came first). Then: "I think the proximity of an enemy should be part of the calculation, not just like a hard and fast rule of within 4 meters, but it should be part of the calculus that goes into who should be the target to engage."
- Distance is between unit centres, in millimetres. Each metre of distance costs (100 − tactics) × 100 points: 3000 for an agent, 7500 for a gang member, 5500 for an officer. So for a gang member, an enemy 10 m further off needs 30,000 more points of tactics × threat, which is 1200 threat points at tactics 25.

Choosing does not check facing. A long rifle (45 m) reaches past every spotting range, so beyond 28 m an agent needs a squadmate closer in to call a target out, the high ground, or a target that is shooting at it.

Fire here choice (agent with a Fire here order):

1. The nearest living gang member or officer inside the order's zone (within the zone radius of its centre) that the agent can shoot: within reach of its longest gun (stretched by the high ground) with a clear line of fire. Alerted or not, enemy or not, whatever the stance.
2. If there is none and the stance fires at will (not Covert): the nearest unit that is shooting at this agent, is an enemy and can be shot.
3. Otherwise no target, and the agent fires at the spot itself (see Fire here at a bare spot).

The zone radius comes from the order (a plain tap gives 3 m, **tunable** `DUTY.fireRadius`, Tuning > Agents > Location orders > "Fire here: zone on a tap"; dragging sets 2 to 40 m, chapter 2).

Why:
- Placing and the once-a-second choice (decisions.md, 2026-12-15 "Targets in sight; once-a-second re-pick"): Chris asked to fix both open points.
- Score (decisions.md, 2026-12-12 "Target choice: threat versus distance"): "Each shooter scores enemies in range as tactics x threat minus (100 - tactics) x distance. Threat is firepower per second, +50% if it is aiming at the shooter, +33% if nearly dead." "An attack order overrides the score. Targets are re-picked once a second so fire doesn't flicker. Chris wants this to become a per-agent skill." The threat comment in the code adds that "nearly dead" matters because "one more hit removes its gun from the fight".
- Covert holds fire (code comment and decisions.md, 2026-12-14 "Covert, Engage, Pursue"): "a covert agent never answers fire or breaks cover on its own" (Chris); "only attack and location orders make it fight".
- Fire here (decisions.md, 2026-12-13 "Time to think, see-through buildings, location orders"): targets "any hostile or officer in the zone in line of fire, alerted or not, whatever the stance".

Code: `src/sim/fighting.ts` pickTarget, seesToShoot, shootSight, threatPosedBy; `src/sim/mission.ts` zoneTarget, inZone; `src/sim/squad.ts` canShoot.

## Line of fire

"Can hit" (used for attack-order targets and the sticky target) means all of: the target is alive; the shooter holds a gun; the target is an enemy or the shooter's attack-order target; the distance is within the longest range of any gun the shooter carries (stretched by the high ground, see Height); and the line of fire is clear.

A shot is a straight line from the shooter's gun to the target's chest: from each unit's exact position (mm), at its floor height plus 1.4 m (**fixed** `HEIGHT.fire` (themes/starter/content/combat.ts), 14 dm; sight still uses the 1.7 m eye height). The line of fire is clear when all of these hold:

1. **Train carriages** don't block it. A carriage's body is a box 8.4 m long (**fixed** `TRAIN.carLength` (themes/starter/content/world.ts)) and 2.6 m wide (**fixed** `TRAIN.carWidth` (themes/starter/content/world.ts)), standing from the rail deck (6 m up, **fixed** `RAIL_HEIGHT` (themes/starter/content/world.ts)) to 3 m above it (**fixed** `TRAIN.carHeight`, in decimetres (themes/starter/content/world.ts)). The line runs between the two units' eye heights (floor + `HEIGHT.eye`). If the part of the line that crosses a carriage's footprint passes through that height band, the shot is blocked. A carriage the shooter or target is inside never blocks (they shoot out of it and are shot through it), but another carriage still can. Only lines of fire are blocked this way, not sight.
2. **The map** doesn't block it (src/sim/lineOfFire.ts, shotPath). The line is followed exactly through every 1 m tile it crosses, including the shooter's and the target's own tiles, rising or falling evenly from one end's height to the other's. A tile blocks it:
   - a building, roof, pillar or other solid block: if the line passes below the tile's top anywhere across the tile. So a shooter on a roof stands on a tile of that roof, and back from the edge the roof itself is in the way of a steep shot down to the foot of the building (and of a steep shot up at someone there); the closer to the edge, the steeper it can fire;
   - a low obstacle (crate, low wall, planter, parked car; `map.low`): the same, except that low obstacles within 2 tiles of either end's tile, diagonals included (**fixed** `OVER_NEAR`, themes/starter/content/combat.ts), never block: the person there is crouched behind it, firing over it or being fired at over it, and it gives them half cover instead (Cover). Out in the open between them, a crate (0.7 to 1.2 m) is below a standing person's gun and is fired over, but a parked car (1.5 m) stops the shot;
   - a raised walkway's deck: if the line passes through the deck, taken as the 0.4 m (**fixed** `HEIGHT.deck`, 4 dm) below the walkway's floor; people on the walkway fire across it, and it shelters people under it from fire from above and from people on it;
   - open ground on the raised quarter, its ramps and its stairs (chapter 1, The raised quarter): if the line passes below the tile's ground anywhere across it, so the retaining wall stops a shot from the street below at someone back from its edge, and the edge itself stops a steep shot down at the wall's foot (and up from there);
   - off the map: always.
   On the raised quarter a block's top is its ground plus its height.
   Where the line passes exactly through the point where four tiles meet, it is blocked only if both tiles beside that point (across its path) would block it there.
3. **Cars in the street** don't block it (src/sim/lineOfFire.ts, carBlocks). A car driving or stopped in the street (not parked into the map, which case 2 covers) is a box 4 m long and 2 m wide (`VEHICLE.length`, `VEHICLE.width`) and 1.5 m tall (`CAR_HEIGHT`, 15 dm) above the ground under its centre. The line is blocked if, where it crosses that box, it is lower than the roof. A car either end rides in, and a car either end is within 1 m of (it fires over the bonnet, or is fired at over it), never block.
4. **Leaning out**, on the street only. If the straight line is blocked and both units are on the ground (not on a roof or walkway, not on a train; riders in a car count as on the ground), the shooter may lean out 0.7 m (**fixed** `HEIGHT.lean`, 700 mm) to either side of the line (at right angles to it), unless it is pinned down (see Suppression and Nerve). The target is where its body is: where it stands, or, while it is out from cover (see Out from cover), at the spot it leaned out to. A target tucked in behind a corner or pillar can't be hit, whether or not it is fighting. The ways are tried in this order: shooter standing, shooter leaning left, right. A leaned-out spot must be on an open tile (not blocked, low obstacles count as blocked here) whose ground is within a step (**fixed** `STAIRS.step` 8 dm) of the ground the unit stands on: nobody leans out over the edge of a ramp's cut, or off the top of the wall. The first way with lines 2 and 3 clear makes the line clear. The shot's tracer leaves from the shooter's leaned-out spot (world.shots x0, y0), and the round goes to where the target's body is: its leaned-out spot when it is out (world.shots lx, ly hold that offset). A pillar (one tile, 1 m across) works like any other corner: from a spot straight behind it, leaning 0.7 m either way puts the shooter clear of its side for most lines.

Picking spots to fight from (cover, guard spots; chapter 2) uses the same line between tile centres on the ground, with both ends allowed to lean, and leaves out cars in the street since they move (src/sim/lineOfFire.ts, fireLine).

Why:
- Chris, 2026-12-14: "it appears that I see looks like agents are shooting through the corners of buildings and objects and through cars ... for right now, objects like cars and boxes in the road and buildings should be blocking shots ... when standing on top of the building, they're not close enough to the edge to actually hit what they're shooting at, but they're still hitting them, which implies that the trajectory of the bullet is going through the corner of the building or edge of the building." The old tile line skipped the shooter's own tile (so a roof edge never blocked), stepped diagonally past corners, and let low obstacles and cars in the street never block. "When hiding behind a building corner to shoot, leaning over would allow them to actually shoot around the corner properly."
- Leaning (decisions.md, 2026-12-12 "Cover model"): "Fire lines let either end lean one tile sideways, so a unit tucked against a corner can trade shots and keeps full cover; sight and spotting don't lean." The target's lean now needs the target to be firing: someone hiding behind a corner without shooting can't be hit through it.
- Only while out, Chris, 2026-12-14, choosing the stricter rule: "Isn't this where reloading would come in? ... that's also the point of suppressing fire, is pinning them down, not letting them have an opportunity to come out, and flanking. Let's have that for now." Before, anyone fighting back counted as leaning out at every moment, so two fighters behind pillars could trade hits forever. Now each is hittable only while it is actually out, and reloading, being pinned and being flanked are what break the stand-off.
- Pillars, Chris, 2026-12-14, in the testing ground: "I'm observing agents standing behind pillars shooting straight through them still, and also getting hit ... And I just saw nobody leaning around the pillars at all." The lines were already blocked and leaned past; the round was drawn to where the target stood rather than where it had leaned out to, and the figure showed only part of the lean, so both read as shots through the pillar.
- Carriages (decisions.md, 2026-12-13 "Trains part two"): "A carriage body (3 m on the deck) blocks lines of fire that cross it (trainBlocks, in fireClear; not sight), unless the shooter or target is inside."
- Bullets going through thin surfaces to hit what's behind is for later (Chris: "one thing to track for another task much later on"; .context/ideas.md).

Code: `src/sim/lineOfFire.ts` canHit, fireClear, fireLean, fireLine, lookOutLine, shotPath, missStops, carBlocks, trainBlocks, carriages, clearLine (sight across levels); `src/sim/fighting.ts` shoot; `src/sim/map.ts` isBlocked.

## Height

Each unit stands on a floor: the ground (0, or the raised quarter's ground, 6 m, and part of that on its ramps and stairs; chapter 1), a roof or raised walkway (that layer's height), or, aboard a train, the rail deck (6 m). Heights are in decimetres (dm).

- **High ground**: a shooter whose floor is at least 3 m above the target's floor (**tunable** `HEIGHT.rise`, 30 dm, Tuning > Everyone > High ground > "Counts as high ground from") gets:
  - +15 points of hit chance (**tunable** `HEIGHT.aim`, Tuning > Everyone > High ground > "Aim bonus");
  - 25% more range on every gun, for choosing targets, for "can hit", for picking a gun and for the final range check before firing (**tunable** `HEIGHT.range`, Tuning > Everyone > High ground > "Range bonus");
  - the target's half cover from low obstacles does not count (full cover still does).
- **Roof parapet**: a target on a roof or walkway, fired on by someone on a different level whose floor is lower (by any amount), has half cover, unless the shooter is within one tile. A target on a roof has no other cover: against a shooter on the same roof, or on a level as high or higher, it has none.
- Sight from height (`HEIGHT.viewPer`, `HEIGHT.viewMax`, **tunable**, Tuning > Everyone > High ground > "One extra tile of sight per" and "Most extra sight") belongs to vision and spotting, not to hitting.

A train rider counts as standing on the deck for height (it often has the high ground on people in the street), but as being on the ground level for cover (see Cover).

Why (decisions.md, 2026-12-13 "Verticality: roofs as layers linked by stair landings"): "a shooter 3 m or more above gets +15 accuracy, +25% range and ignores low cover; a roof target fired on from below has half cover from the parapet."

Code: `src/sim/lineOfFire.ts` floorOf, hasHighGround, viewBonus; `src/sim/cover.ts` rangeAt, coverFrom.

## Cover

Cover belongs to the target and is read from the tile beside it on the shooter's side:

1. If the shooter is within one tile of the target (the 8 tiles around it, or the same tile), there is no cover (**fixed** `POINT_BLANK` (themes/starter/content/combat.ts)).
2. The direction towards the shooter is rounded to one of 8 neighbours: a step along x counts if the x distance is at least half the y distance, and the same for y.
3. That neighbour tile gives: nothing if it is free or off the map; half cover if it is a low obstacle (crate, car-height wall, stall); full cover if it is a solid obstacle (a wall or building).
4. On a diagonal, if the diagonal tile gives nothing, either of the two side tiles being blocked (low or solid) gives half cover. A solid diagonal tile still gives full cover.

When working out a hit chance, cover is taken across levels as described under Height: a roof target gets only the parapet rule; a ground target against a shooter with the high ground loses half cover. Cover only counts while the target is standing still (not moving along a path).

Cover penalty to the shooter's hit chance (**fixed** `COVER_PENALTY` (themes/starter/content/combat.ts)): none 0, half 25 points, full 45 points.

The cover a unit shows beside its health bar is worked out separately each time it chooses a target while standing still, with the plain tile rule above (no height adjustment). It is display only.

Train riders are on layer 0, so the cover counted for them is read from the street-level tiles around their position under the deck, on top of the carriage's own protection (see Damage). Car riders likewise get the tile cover around the car's position.

Moving into cover in a fight (agents, gangs, police) is movement and belongs to chapter 2 and the gang and police chapters.

Why (decisions.md, 2026-12-12 "Cover model"): "Cover is read from the tile beside the target on the shooter's side: low obstacle = half (-25 hit), wall = full (-45); diagonal shots also count the two side tiles as half. Only a stopped target gets cover."

Code: `src/sim/cover.ts` coverAgainst, coverFrom; `src/sim/fighting.ts` resolveCombat (unit.cover).

## Take cover (the Cover order)

The player's Cover order (the Cover button, or Shift+T) sends each selected agent to its own spot nearby, picked as follows. Tunables are under Tuning > Agents > Take cover.

1. Agents are handled one at a time, lowest id first. Agents that are dead, in a car or on a roof are skipped and stay where they are.
2. The enemies weighed are those the agent treats as enemies (see "Who counts as an enemy of whom") that are alive, within `TAKE_COVER.threatReach` tiles (40, **tunable** `TAKE_COVER.threatReach`, "Enemies within"), and either on a tile the squad can see now or shooting at an agent. At most `TAKE_COVER.maxThreats` of them (6, **tunable** `TAKE_COVER.maxThreats`, "Enemies weighed") are kept, nearest first, ties by id.
3. Candidate spots are the open ground tiles within `TAKE_COVER.reach` tiles of the agent each way (10, **tunable** `TAKE_COVER.reach`, "Looks this far"). These tiles are left out:
   - a tile within `TAKE_COVER.apart` tiles of a spot already picked by this order (2, **tunable** `TAKE_COVER.apart`, "Spots apart"); distance here counts the larger of the x and y steps;
   - a tile where another fighter (not one of this order's agents) stands or is heading, within 0.8 m (**fixed** `TAKE_COVER.held` (themes/starter/content/combat.ts)).
   - a tile closer than `TAKE_COVER.keepOff` tiles to a weighed enemy (5, **tunable** `TAKE_COVER.keepOff`, "Keep off enemies"), measured centre to centre in a straight line, unless the agent is already that close or closer to it, so nobody runs up beside an enemy to take cover.
4. Each candidate is scored:
   - it loses `TAKE_COVER.perTile` points for each tile of the walk, counted as the larger of the x and y steps (12, **tunable** `TAKE_COVER.perTile`, "Walk cost");
   - it is weighted away from danger: take the straight-line distance from the spot to each weighed enemy less the agent's own distance to it now, averaged over the enemies (rounded towards zero, in mm). If the spot is nearer, it loses `TAKE_COVER.closer` points per tile of that (60, **tunable** `TAKE_COVER.closer`, "Toward-enemy cost"); if further, it gains `TAKE_COVER.away` points per tile (8, **tunable** `TAKE_COVER.away`, "Away-from-enemy worth"). Each part is rounded towards zero. Away stays below the walk cost, so the nearest good spot still beats running off; closer is five times the walk cost, so a spot toward the enemy needs a lot more cover to win. Why: Chris saw agents run "directly at adversaries, like literally right up next to them... the direction of looking for cover should be nearest, but with a heavy weight towards away from sources of danger.";
   - for each weighed enemy it gains `TAKE_COVER.cover` points for each level of cover the spot has against that enemy by the tile rule under Cover (100, **tunable** `TAKE_COVER.cover`, "Cover worth"). An enemy on a roof gives no cover credit;
   - it loses `TAKE_COVER.exposed` points for each enemy with a clear line of fire to the spot and no cover from it (150, **tunable** `TAKE_COVER.exposed`, "Exposure cost");
   - it gains `TAKE_COVER.shot` points for each enemy with a clear line of fire that is within the range of the agent's longest-reaching gun (120, **tunable** `TAKE_COVER.shot`, "Shot worth"). That is worth more than half cover, so a spot to fight from wins over hiding behind a building out of the fight. An agent whose guns cannot reach any enemy from nearby spots goes for the most cover instead.
   - With no enemy weighed, the spot instead gains `TAKE_COVER.cover` points for each level of cover against a shooter 8 tiles off in each of the 8 directions, so the agent picks the most sheltered spot nearby.
5. Spots are tried best score first; ties go to the nearer tile (by x plus y steps), then the lower row, then the lower column. Of the best 8 (**fixed** `TAKE_COVER.tries` (themes/starter/content/combat.ts)), the agent takes the first it can route to by a way no longer than `TAKE_COVER.maxPath` tiles (18, **tunable** `TAKE_COVER.maxPath`, "Longest way there"). A longer way means round the far side of a building.
6. The agent runs there, whatever its walk setting. Its post becomes the spot, and it will face the nearest weighed enemy on arrival. If the best spot is its own tile, it stops there and that becomes its post. If none of the 8 can be reached, it carries on as before.
7. The order calls off what the agent was doing, as a move order does: an attack order, a duty, a fetch or pick-up list, going to plant a charge, and a walk to a car. A wait at a hold point ends.

Why (decisions.md, 2026-12-15 "Take cover order"): Chris: "There should also be a button to tell them all to take cover, because if there isn't cover within a very close distance, they just stand out in the open. It'd be nice to just tell them to find the closest cover that gives them the best attack angles and also the minimal exposure angle. But to also not all go to the same spot."

Code: `src/sim/tactics.ts` applyTakeCover, applyTactic, sendToSpot, rateSpot, knownThreats; `themes/starter/content/combat.ts` TAKE_COVER.

## Squad tactics: advance, fall back, flank

Take cover is one of four squad tactics, and all four pick spots by the same steps 2 to 6 above, each with its own weights (**fixed** `TACTICS`, themes/starter/content/combat.ts), so one rule decides where anyone goes under any tactic (src/sim/tactics.ts). Under a tactic the score per tile nearer the enemies is `nearer` and per tile further is `further` (either may be negative: Take cover's are -60 and +8), and two more terms count for a flank: `flank` points times how far round to an enemy's side the spot is (1 minus the cosine of the angle at the enemy between the spot and the middle of the group, at most 1, so a right angle scores in full), and `bare` points for each enemy in gun range with a clear line that has no cover of its own against the spot. `reach` is the tiles searched each way and `keepOff` the tiles kept off an enemy.

| Tactic | reach | per tile walked | cover | exposed | shot | nearer | further | keepOff | flank | bare | bounds | clear at |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Advance | 8 | -6 | 100 | -120 | 120 | +40 | -60 | 4 | 0 | 0 | 6 | |
| Fall back | 10 | -4 | 100 | -200 | 30 | -200 | +40 | 0 | 0 | 0 | 4 | 30 tiles |
| Flank | 12 | -6 | 60 | -80 | 100 | -10 | -20 | 4 | 300 | 150 | 1 | |

1. A group is given a tactic by the player (the Advance, Fall back and Flank buttons, Shift+G, Shift+Y, Shift+L; agents only) or by a side choosing for itself (below). Members dead, in a car or on a roof or walkway are left out. The group is sorted by id and split by turns: the 1st, 3rd, ... move now (their `bound` is 0), the 2nd, 4th, ... cover them (`bound` 1). A group of one is a mover.
2. Advance and fall back: the movers each pick a spot under the tactic's weights, one after another, kept clear of each other and of the tiles the covering half stands on, and run there; the covering half stays and fights.
3. Flank: the covering half takes cover first (Take cover's weights), then the movers pick flanking spots clear of those.
4. Every 5 ticks, each group whose movers have all stopped is looked at. It is done, and every member's tactic ends where it stands, when: a flank's movers have made their move; an advance or fall back has made `bounds` moves; nobody in it knows of an enemy; an advance's every member has an enemy it knows of within its longest gun's reach with a clear line of fire; a fall back's every member is more than `clearAt` tiles from every enemy it knows of; or a turn moved nobody (nowhere better to go). Otherwise the halves swap: the half that covered picks spots and moves, the other covers.
5. While a unit is under a tactic it does nothing else of its own accord (no chasing, cover-seeking or walking back to its post) but still shoots. Any other order on foot to it (move, attack, pickup, duty, loot, stop, plant, enter, board, perch) ends its tactic; the rest of the group carries on. One who falls, gets into a car or climbs off the street drops out.

6. Toward a spot (given by a squad plan, src/modes/realtime/rules/README.md): an advance or fall back also scores `goal` (60 for both) for each tile a spot is nearer the plan's spot than the unit now is, and is done once everyone is within `SQUAD_PLANS.near` (3) tiles of it or after `SQUAD_PLANS.bounds` (24) moves, in place of the usual ends in step 4. Take cover and a flank given a spot weigh it as though an enemy stood there, besides the enemies known (**fixed** `TACTICS` goal, `SQUAD_PLANS`, combat.ts).

How gangs and police choose (**fixed** `SIDE_TACTICS`, combat.ts; sideTactics): every 40 ticks, each gang squad and police squad with someone alive, someone in it shooting at an agent, nobody in it under a tactic and none ended in the last 400 ticks (20 s) weighs its members on the street who don't hold a lookout post, using their average nerve:
- Fall back when half or more of the squad (counting the fallen) is down and its nerve is under 60.
- Otherwise flank when at least 3 can move, its nerve is 50 or more, and more than half of the agents it is shooting at have cover from more than half of those who can move.
- Otherwise advance when its nerve is 60 or more and its living number is at least 150% of the agents it is shooting at.
- Otherwise it fights as it always has.

Under a tactic a gang member or officer still tracks where its target was last seen. A gang member or officer knows of an enemy (for rating spots and for ending the tactic) when someone in its squad is shooting at it or being shot by it, or it has a clear line to it itself.

Why (2026-12-20): Chris (2026-12-19): "Today one button sends agents to take cover. Expand it into a set of tactics: cover, advance, retreat and flank, with aggressiveness levels", and "police, enemy agents and gangs ... they'll need to operate on their own and decide when to take different strategies". One rating with weights, rather than separate code for each tactic, so a new tactic is a new row of weights. Whether the player drives tactics directly or gives them as higher-level orders is still Chris's call; these are one-shot orders that work either way. The balance band for fight pace (test/balance.test.ts) moved from 1.25 to 1.15: squads now spend time moving by tactics, which the pace settings don't scale.

## Hit chance

The chance (0 to 100) that a shot hits, for the gun in hand, is built up in this order:

1. Start from the gun's accuracy (hit chance at point blank).
2. Subtract falloff × distance / 10 m (rounded towards zero), the gun's falloff being points lost per 10 m.
3. Subtract the gun's moving penalty if the shooter is moving.
4. Subtract 5 if the target is moving (**fixed** `MOVING_TARGET` (themes/starter/content/combat.ts)).
5. Guns with a close-range penalty (only the long rifle): inside 10 m (**fixed** `CLOSE_RANGE` (themes/starter/content/combat.ts), 10000 mm) subtract close × (10 m − distance) / 10 m, the full penalty at point blank fading to nothing at 10 m.
6. Add `HEIGHT.aim` (15) with the high ground.
7. Subtract `LOOKOUT.aimPenalty` (15) if the shooter is a rooftop lookout (a gang member holding a fixed post; **tunable** `LOOKOUT.aimPenalty`, Tuning > Gangs > Lookouts > "Aim penalty").
8. Add 5 points per point of the agent's aim stat above 3, or subtract per point below (**fixed** `STAT_EFFECT.aim` (themes/starter/content/agents.ts)). Units without a build (gang members, officers, agents in worlds without builds) have no stat effect.
9. Subtract the shooter's own suppression: `SUPPRESS.aim` × suppression / 100 (see Suppression).
10. If the target is standing still, subtract the cover penalty.
11. Clamp to 5 to 95 (**fixed** `MIN_CHANCE`, `MAX_CHANCE` (themes/starter/content/combat.ts)).

Then, at the moment of firing only:

- From a car that is moving (speed above 0): multiply by 55% (**tunable** `VEHICLE.driveBy`, Tuning > Traffic > From the car > "Drive-by accuracy").
- From a train that is between stations: multiply by 60% (**fixed** `RAIL_RIDE.rideBy` (themes/starter/content/vehicles.ts)).

These multipliers come after the clamp, so a shot from a moving vehicle can fall below 5%.

The hit roll uses the world's seeded random stream: a hit if a random whole number from 0 to 99 is below the chance.

Base chance for a still shooter at a still target in the open, no stats, no height:

| Gun | 2 m | 5 m | 10 m | Best range | Full range |
|---|---|---|---|---|---|
| Pistol | 78 | 74 | 68 | 66 (12 m) | 56 (20 m) |
| SMG | 73 | 69 | 63 | 63 (10 m) | 54 (18 m) |
| Long rifle | 52 | 65 | 88 | 81 (28 m) | 74 (45 m) |
| Shotgun | 83 | 76 | 63 | 71 (7 m) | 61 (11 m) |
| Machine pistol | 68 | 63 | 56 | 59 (8 m) | 48 (16 m) |

Why:
- Lookout penalty (decisions.md, 2026-12-13 "Lookouts softened"): Chris asked to soften the lookouts; "takes 15 points off its accuracy (`aimPenalty`)". The table comment: "watchmen, not marksmen".
- Long rifle close penalty (decisions.md, 2026-12-13 "Agent builds and loadouts"): the rifle "loses up to 50 hit points inside 10 m (`close`, fading with distance)", part of a retune "so loadouts trade off". The table comment: "long guns are clumsy up close".
- Aim stat (decisions.md, 2026-12-13 "Agent builds and loadouts"): "aim (+5 hit chance per point)".

Code: `src/sim/cover.ts` hitChance; `src/sim/fighting.ts` shoot; `src/sim/rng.ts` nextInt.

## Firing a shot

When a unit with a target fires (it reaches this only if the gun in hand reaches the target, see The combat pass):

1. Work out the hit chance, take off the shooter's muzzle climb (see Muzzle climb), but never below 5 (**fixed** `MIN_CHANCE`, themes/starter/content/combat.ts), and roll (see Hit chance).
2. Set the cooldown from the gun's rate of fire under Fight pace (see Fire pace), add the gun's climb to the shooter's muzzle climb, use one round from the gun's magazine, and mark the unit busy.
3. Unless the shooter is an officer, start or restart its attack mark, and its wanted timer if the target is an officer or an officer on foot sees it; if the shooter is an agent and the target an officer, add the shot-at-officer points (see Wanted time and wanted points).
4. (Facing: a unit no longer turns to the target as it fires. Its gun is already pointing there, and standing still or held, its body turned with the gun as it swung; see Bringing a gun to bear. Until 2026-12-15 it snapped round to face the target here.)
5. Find the line of fire again (Line of fire) to know where the gun is and where the target's body is: each end's standing spot, or its leaned-out spot if the line was clear only leaning out. Then work out where the round lands: on a hit, the target's body; on a miss, the target's body moved by a random amount up to 1.2 m each way in x and in y (**fixed** `MISS.scatter` (themes/starter/content/combat.ts)). If both are on the street (neither on a roof or walkway, nor on a train), a miss whose straight path to that point runs into the map (Line of fire case 2) stops where it meets it, on the face of the pillar, wall or crate in the way (src/sim/lineOfFire.ts, missStops: found to within about 1/1000 of the shot's length).
6. Record the shot (see Shot records). If the shooter fired leaned out, it is out from cover until its next shot is due plus 0.3 s (6 ticks, **tunable** `NERVE.linger`, Tuning > Everyone > Nerve > "Stays out after a shot"), at that leaned-out spot; if it fired from where it stands, it is not out (see Out from cover).
7. Add the gun's suppression to the target, hit or miss (see Suppression).
8. On a hit, work out and apply damage (see Damage). On a miss: if the target is a gang member, its whole squad is put on alert towards the shooter (as if struck, so a gang side set to Hold fire still answers; the squad comes to know the agents by sight if the shooter is an agent). A missed officer's squad is put on alert the same way (2026-12-16; before, a miss did not alert police). Then, if the landing point is on the body of a car (within 0.2 m of it, **fixed** `MISS.carHit` (themes/starter/content/combat.ts)) that is not wrecked and is not the shooter's own car, that car takes the gun's table damage (the first such car only; chapter 6).
9. Make gunfire noise (see Gunfire noise).
10. If the shooter is not an agent, nearby idle agents react to the sound (squad link, chapter 2).

Shot records: each shot is stored for 6 ticks for drawing (its faint line, a tracer for every Nth round as Settings say: a glowing red round with a fading tail flying at its gun's bullet speed and dimly lighting its way (chapter 7), muzzle flashes, hit marks) with the tick, shooter id, target id (0 for a shot at a bare spot), start point (the shooter's position, or its leaned-out spot), landing point, the target's lean (its offset from where it stands to where the round reached it, 0 if it wasn't out), hit or miss, and weapon kind. They are not part of the world hash and are not saved in snapshots.

Code: `src/sim/fighting.ts` shoot, gunNoise; `src/sim/worldState.ts` Shot.

## Fire pace

Rates of fire, damage and toughness are scaled by one set of percentages, `FIGHT_PACE`, so fights can be lengthened or shortened as a whole. All of them are **tunable** under Tuning > Everyone > Fight length:

| Field | Value | Label | What it does |
|---|---|---|---|
| `FIGHT_PACE.rate` | 80% | "Fire rate" | Every gun fires at its rate of fire × this ÷ 100 shots a minute, at most one shot a tick (1200 a minute). |
| `FIGHT_PACE.damage` | 85% | "Damage" | Every gun hit is scaled by this (see Damage). |
| `FIGHT_PACE.toughness` | 200% | "Toughness" | Agents, gang members and officers take damage divided by this. |
| `FIGHT_PACE.agents` | 240% | "Agents tougher still" | Agents' damage is divided by this as well, on top of toughness. |
| `FIGHT_PACE.span` | 1 s (20 ticks) | "Guard span" | Burst guard window (see Damage). |
| `FIGHT_PACE.burst` | 25% | "Agents: quick-kill guard from" | Burst guard threshold for agents. |
| `FIGHT_PACE.burstOthers` | 35% | "Gangs and police: guard from" | Burst guard threshold for gang members and officers. |
| `FIGHT_PACE.burstCut` | 35% | "Damage past the guard" | Share of damage that still lands past the guard. |

Fire pace does not scale reload time, gun swaps, the reaction delay or car damage from stray rounds.

The gap between shots is 1200 ticks ÷ (rate of fire × Fire rate ÷ 100), worked to a thousandth of a tick. A gun can only fire on a whole tick, so each shot waits the whole ticks of its gap and the part left over is carried to the shooter's next shot (the unit's shot carry). For example a gap of 1.25 ticks gives gaps of 1, 1, 1 and 2 ticks, five shots every 5 ticks, so the rate over a run of fire is right. The carry stays with the unit, is not cleared between targets, and never makes a gap shorter than 1 tick.

With the shipped numbers the average gap is: pistol 15 ticks (0.75 s, 80 a minute), SMG 1.76 (0.088 s, 680 a minute), long rifle 51.7 (2.59 s, 23 a minute), shotgun 22.4 (1.12 s, 54 a minute), machine pistol 1.25 (0.0625 s, 960 a minute).

### Muzzle climb

A gun that fires fast climbs off target through a run of fire. Each shot adds the gun's climb (hit-chance points, the weapons table) to the shooter's muzzle climb, and the next shot's hit chance is cut by that much. Every tick, before anything else in the shooter's combat pass, the climb settles by `CLIMB_SETTLE`% (15%, **fixed**, themes/starter/content/combat.ts), at least a tenth of a point. Climb is kept in tenths of a point. Under steady fire the climb levels off at about the SMG's 4 points and the machine pistol's 11; it is mostly gone half a second after the trigger is let go. This mirrors the animation lab's Climb (chapter 7), where the same guns tip the muzzle up through a burst.

Why (decisions.md, 2026-12-13, two entries): first Chris wanted "more time to react and plan; pausing on contact can't work in real-time network play", giving toughness 150%, damage 85%, fire rate 80% and extra agent toughness "because longer fights favour the bigger side (two gang squads both get stuck in)"; then "Fights longer again, lucky shots rarely fatal" (Chris: in a 4v4 "things go south very quickly"; "only in very rare cases are lucky shots quickly fatal") raised toughness to 200 and agents to 240 and added the burst guard. The table comment: "a 4-on-4 runs about 23 s instead of 14, and agents lose less to gangs than gangs to them, leaving time to react in real time (and over a network, where nobody can pause)."

Code: `src/sim/fighting.ts` shotGap, startShotGap, shotSuppress, hitDamage, burstGuard; `themes/starter/content/combat.ts` FIGHT_PACE, CLIMB_SETTLE.

## Bringing a gun to bear

A gun has to be up and pointing at what it shoots before it fires. Each armed unit keeps how it carries its gun and the way the gun points (its aim, a direction along the ground):

| Carry | What it looks like | Who carries this way at rest |
|---|---|---|
| put away | a pistol holstered, a long gun slung at the side | agents in Covert; gang members and officers not on alert |
| low ready | held in front, pointed ahead and down | agents in Engage |
| up | aimed, pointing along its aim | agents in Pursue; gang members and officers on alert |

An agent's rest carry is its stance's `carry` (chapter 2, Stances, **fixed** `STANCES.carry`, themes/starter/content/combat.ts).

Every tick, before its cooldown counts down (The combat pass, step 2.3), a unit with a gun in hand:

1. Wants its gun up if it has a living target (from last tick's choice), or, for an agent, a Fire here order. Otherwise it wants its rest carry.
2. Going up, it raises the gun over a fixed number of ticks, counted from when the raise starts (a new goal restarts the count):
   - from low ready to up: `AIM.raise`, 0.35 s (7 ticks, **tunable**, Tuning > Everyone > Aiming > "Engage: low ready to aimed"), the same for every gun;
   - from put away to up: the gun's `draw` (weapons table, **tunable**, "Draw time");
   - from put away to low ready only: the draw less `AIM.raise`, at least 1 tick.
   When the gun comes up, it points where the unit looks (chapter 2, Looking while walking: round a blind corner ahead, or scanning; the way it faces when it has no look of its own).
3. Going down, it lowers the gun in one go, but only once `AIM.lower` ticks have passed since it was last busy (fired, or had a target): 3 s (60 ticks, **tunable**, Tuning > Everyone > Aiming > "Lowers the gun after").
4. With the gun up and nothing to shoot, the gun points where the unit looks (chapter 2, 2.5a), so it is already trained toward a corner the unit is coming round. Why (2026-12-22): Chris, "training the gun towards the direction of the turn being made, so that there's faster visibility of threats, but also the gun is trained in the direction of a potential threat that's not seen yet".
5. With the gun up and a target (or Fire here spot), the aim turns toward it at the gun's `swing` (weapons table, degrees a second, **tunable**, "Swing speed"), the short way round (straight behind: by the unit's id, even ids turn left). When the target is within one tick's turn, the aim snaps onto it. The turn per tick is worked in whole numbers from a fixed series, so it is the same on every machine, and is capped at about 50 degrees a tick.
6. If the unit is standing still, or held in place by the player, its body turns with the gun (it faces along the aim). Moving, it keeps facing the way it walks and can fire while the gun points elsewhere, but not at full pace all the way round (src/sim/movement.ts, aimPace): with the gun up and pointing more than 60° (`AIM.twistFree`) off the way it is heading (1.5 m along its route), its speed is capped, from its full pace at 60° down to 1.8 m/s (90 mm a tick, `AIM.backpedal`) at 120° (`AIM.twistBack`) and beyond, in step with the cosine of the angle between (so a sidestep with the gun at a right angle is capped at about 3.1 m/s). It slows to that cap at the usual slow-down rate. All three **tunable**, Tuning > Everyone > Aiming. The drawn figure twists its chest at most 60° off its hips and turns its hips the rest of the way, walking sideways and, with the gun straight behind, backwards facing it (chapter 7). Why (2026-12-20): Chris, "if someone is running away and there's a threat behind them, their whole body will twist 180 degrees backwards, which is not physically possible. So their legs are running forwards while their torso is pointed the other way shooting. There has to be constraints on the torso rotation, and or the idea that when engaged, being able to walk backwards or kind of trot backwards a little bit might be something that's necessary."

A unit fires only when its gun is up and its aim points exactly at the target's (or spot's) centre from where it stands (the snap in step 5). So the delay before the first shot at a new target is, roughly:
- Covert agent, or a gang member or officer caught unalerted: the gun's draw, then the swing;
- Engage agent: 0.35 s, then the swing;
- Pursue agent, or an alerted gang member or officer: the swing alone.

With the shipped numbers:

| Gun | Draw (put away to up) | Swing | Quarter turn (90°) |
|---|---|---|---|
| Pistol | 0.7 s | 400 °/s | 0.23 s |
| SMG | 1.0 s | 300 °/s | 0.3 s |
| Long rifle | 1.3 s | 180 °/s | 0.5 s |
| Shotgun | 1.1 s | 240 °/s | 0.38 s |
| Machine pistol | 0.8 s | 400 °/s | 0.23 s |

This stacks with the reaction delay (gang members and officers set off get a beat before they shoot, see Reaction delay): the reaction cooldown and the raise run at the same time, as the raise happens before the cooldown is counted.

Drawing (chapter 7): animated figures show the three carries and ease between them as the raise runs; aimed, the gun points where the sim's aim points, so it is seen swinging onto the target.

Why (decisions.md, 2026-12-15 "Bringing a gun to bear"; Chris: "In covert mode, there needs to be a time to draw the weapon up from a holster or from their side on a strap up to aiming or firing position. In engage mode, the weapon would be held but pointed down, so there's also some time to draw upon a target. The only exception would be like pursue ... where the weapons are already drawn and at the ready, and it's really just more wherever it's currently pointed has to be swung onto target. So I think there's 3 different speeds"). The draw and swing numbers are starting numbers: lighter guns come up and round faster.

Code: `src/sim/fighting.ts` restCarry, raiseTicks, swingStep, swingAim, carryStep, bearsOn; `themes/starter/content/combat.ts` AIM, CARRY_AWAY/CARRY_LOW/CARRY_UP, WEAPONS draw and swing, STANCES carry.

## Enemy ramp

Gang members and officers get tougher and hit harder as the campaign goes on. The mission number comes from **setting** "Settings > Mission number" (`settings.level`, default 1; the testing ground has − and + buttons for it), passed as **world option** `opts.level` (sim default 0).

- Mission 0 (no mission number: tests, headless runs): base tuning, 100% for both.
- Mission N (1 or more): toughness = 70 + (N − 1) × 10, and damage = 70 + (N − 1) × 10, each kept between 10% (**fixed** `ENEMY_RAMP.min` (themes/starter/content/combat.ts)) and 140%.

So mission 1 is 70%, mission 4 is back to base (100%), and mission 8 onward is 140%.

| Field | Value | Tuning label (Everyone > Mission ramp) |
|---|---|---|
| `ENEMY_RAMP.toughness` | 70% | "Enemy toughness, mission 1" (**tunable**) |
| `ENEMY_RAMP.damage` | 70% | "Enemy damage, mission 1" (**tunable**) |
| `ENEMY_RAMP.step` | 10% | "Added each mission" (**tunable**) |
| `ENEMY_RAMP.max` | 140% | "Ceiling" (**tunable**) |

Only hits between agents and enemies are scaled: an agent's hit on a gang member or officer is divided by the toughness percent, and a gang member's or officer's hit on an agent is multiplied by the damage percent. Gang and police hits on each other are not scaled.

Why (decisions.md, 2026-12-13 "Enemies scale by mission"): Chris asked to "Scale enemies by mission" after asking for kinder fights early in the progression; "Only agent-vs-enemy hits scale (gang vs police unchanged)." "Later missions will need agent upgrades to keep up."

Code: `src/sim/fighting.ts` enemyRamp, hitDamage.

## Damage

A hit's damage goes through three steps: the scaled hit, the burst guard, then the vehicle shield.

**1. Scaled hit.** All arithmetic is whole numbers, rounding towards zero, kept in hundredths of a hit point until step 3.

- d = gun damage at the distance from shooter to target (below) × `FIGHT_PACE.damage` (a hundredths scale).
- Target is an agent: d = d × 100 / (toughness × agents / 100) = d × 100 / 480 with shipped numbers. If the shooter is a gang member or officer, d = d × ramp damage / 100.
- Target is a gang member or officer: d = d × 100 / toughness (d × 100 / 200). If the shooter is an agent, d = d × 100 / ramp toughness.
- Any other target: d as it is. (No gunfire path targets civilians today, see Who counts as an enemy, so this branch is not reached by shooting.)
- Never below 0.

Damage falls off with distance: a round does the gun's full damage out to its effective range, then less evenly to `farDamage` percent of it at its full range (**tunable** `weapon.<id>.farDamage`, Tuning > Weapons > (gun) > "Damage at full range"): damage × (100 − (100 − farDamage) × (distance − effective) / (range − effective)) / 100, whole numbers, rounding down (damageAt in src/sim/cover.ts). The same damage at the distance counts for a stray round landing on a car (from the shooter to where it lands), for which carried gun an agent picks (Choosing a weapon) and for how dangerous a gun-holder is (threat, above). Shipped: pistol 55%, SMG 45%, long rifle 80%, shotgun 25%, machine pistol 40% (see the weapons table). Why (2026-12-20): Chris had asked for it (2026-12-16: "there's also a need to have a trail off of damage over a distance"), and picked it with the tenfold hit points as the next piece.

Resulting damage per hit with shipped numbers within effective range, in hit points:

| Gun | Agent hit by gang or police (base / mission 1 / mission 8) | Gang or officer hit by agent (base / mission 1 / mission 8) | Gang hit by police, or officer hit by gang |
|---|---|---|---|
| Pistol | 31.87 / 22.31 / 44.62 | 76.5 / 109.28 / 54.64 | 76.5 |
| SMG | 7.08 / 4.95 / 9.91 | 17 / 24.28 / 12.14 | 17 |
| Long rifle | 79.68 / 55.78 / 111.56 | 191.25 / 273.21 / 136.6 | 191.25 |
| Shotgun | 70.83 / 49.58 / 99.16 | 170 / 242.85 / 121.42 | 170 |
| Machine pistol | 5.31 / 3.71 / 7.43 | 12.75 / 18.21 / 9.1 | 12.75 |

Hit points are ten times what they were until 2026-12-20 (health, every damage, armour, car strength), so a light gun's damage can be set in finer steps (an SMG's 4 against a machine pistol's 3 was a third apart; now 40 and 30, with room between). Why: Chris, 2026-12-16, "if total hit points went up by a tenfold ... then all of a sudden you've got a lot more range for the lower powered weapons"; picked 2026-12-20.

Until 2026-12-15 each hit was rounded down to whole hit points, at least 1, so an SMG or machine pistol hit on an agent always did 1 and the enemy ramp had no effect on them. Keeping hundredths lets a light, fast gun's small hits add up exactly (step 3).

**2. Burst guard.** Only for agents, gang members and officers:

1. If 20 ticks (`FIGHT_PACE.span`) or more have passed since the unit's current burst window began, a new window begins now with nothing counted. The window is fixed from its first hit, not sliding.
2. The cap is maxHealth × 25% for agents (`FIGHT_PACE.burst`) or 35% for others (`FIGHT_PACE.burstOthers`): 250 for a 1000-health agent, 280 for a gang member (800), 245 for an officer (700).
3. The part of this hit that still fits under the cap (cap minus what the window has already counted) lands in full. The rest lands at 35% (`FIGHT_PACE.burstCut`), rounded down.
4. The window counts the hit's full amount before the cut.

**3. Vehicle shield and applying the damage.**

1. Whole hit points: the hit's hundredths plus what the target has carried from earlier hits (its hurt carry), divided by 100, rounded down; the part of a point left over is carried to the target's next gunfire hit. For example three machine pistol hits on an agent (5.31 each) take 5, 5 and 5 hit points, with 0.93 left to carry. A hit that takes 0 hit points still counts as a hit in the steps below.
2. Target aboard a train: damage × 35%, at least 1 if it was any (**fixed** `RAIL_RIDE.passThrough` (themes/starter/content/vehicles.ts)). The carriage takes no harm.
3. Target in a car that exists and is not wrecked: the rider takes damage × 30%, rounded down, which can be 0 (**tunable** `VEHICLE.passThrough`, Tuning > Traffic > Damage > "Shots through to riders"); the car takes the rest (chapter 6). A 1-damage hit on a car rider therefore does nothing to the rider.
4. Health drops by the damage, not below 0.
5. The target's "last hurt" tick is set; for an agent, the squad's "last hurt" tick too (used by squad link and going back to post, chapter 2).
6. A gang member or officer hit is put on alert with its whole squad towards the shooter's position, as struck (so a side set to Hold fire or Stay out still answers), knowing the agents by sight if the shooter is an agent (gang squads only).
7. If the shooter is an agent and police are on, wanted points are added (see Wanted time and wanted points).
8. If health is now 0, the unit goes down (see Hurt, down and death).

Damage from other causes (car blasts, being run over) goes straight into step 4 of this list with its own amount, without the scaled hit or the burst guard (chapter 6). No explosive weapons are handled in the combat code.

Why:
- Burst guard (decisions.md, 2026-12-13): "within FIGHT_PACE.span ticks (1 s), damage past burst% of maxHp (agents 25, others burstOthers 35) lands at burstCut 35%." The code comment: gunfire "landing faster than a fighter can take it (several guns on one target, a lucky run of hits) loses most of its bite ... as if they dived for cover. Focus fire still wins, but a full-health fighter goes down in a couple of seconds only in rare cases."
- Vehicle shield: decisions.md 2026-12-13 "Cars" (shots at a rider: "the car takes 100 - passThrough %") and "Trains part two" ("the carriage stopping most of it (passThrough 35%)").

Code: `src/sim/fighting.ts` hitDamage, enemyRamp, burstGuard, woundFrom, applyDamage; `src/sim/awareness.ts` alertGroup.

## Health and armour

- Agents: 1000 health (**fixed** `UNIT_TYPES[0].hp` (themes/starter/content/combat.ts)). With a build, 1000 + 150 per point of toughness above 3, or less per point below (**fixed** `STAT_EFFECT.tough` (themes/starter/content/agents.ts)): scout 700, gunner 1150, marksman 850, heavy 1300.
- Gang members: 800 (**tunable** `gang.hp`, Tuning > Gangs > Fighting > "Health"). The panel marks it "next city", but it is read whenever a gang member is created, so gang backup arriving later in the same city uses the new value too. The mission's target has 150% of the usual health (mission chapter).
- Officers: 700 (**tunable** `cop.hp`, Tuning > Police > Fighting > "Health"), read when each officer is created. Officers sent while the wanted level is 2 or more get that level's body armour as extra health: +0 at 2 stars, +200 at 3, +400 at 4 (**tunable** `HEAT_ARMOUR.2`, `HEAT_ARMOUR.3`, `HEAT_ARMOUR.4`, Tuning > Police > Escalation > "Armour at 2 stars" / "Armour at 3 stars" / "Armour at 4 stars"; details in chapter 5). Armour is just extra health.
- Civilians: 300, unarmed.

There is no other armour: damage is not reduced by anything but the toughness percentages, the enemy ramp, the burst guard and the vehicle shield.

Code: `src/sim/loadout.ts` equipNextWeapon, applyBuild; `src/sim/police.ts` dispatchPolice; `src/sim/spawning.ts` makeUnit.

## Weapons

Five guns. All distances are from unit centre to unit centre. Each row's per-weapon Tuning id is `weapon.<id>.<field>`, found under Tuning > Weapons > (gun's label).

| Field | Pistol (`pistol`) | SMG (`smg`) | Long rifle (`rifle`) | Shotgun (`shotgun`) | Machine pistol (`mpistol`) | How it is changed |
|---|---|---|---|---|---|---|
| range: furthest it can hit | 20 m | 18 m | 45 m | 11 m | 16 m | **tunable**, "Range" |
| effective: where a Pursue agent stops closing in (chapter 2) | 12 m | 10 m | 28 m | 7 m | 8 m | **tunable**, "Best range" |
| damage per hit out to effective range (before Fight pace) | 180 | 40 | 450 | 400 | 30 | **tunable**, "Damage" |
| farDamage: percent of it left at full range | 55% | 45% | 80% | 25% | 40% | **tunable** `weapon.<id>.farDamage`, "Damage at full range" |
| rate: rate of fire, shots a minute (before Fight pace) | 100 | 850 | 29 | 67 | 1200 | **tunable** `weapon.<id>.rate`, "Rate of fire" |
| climb: hit-chance points lost per shot through a run of fire (see Muzzle climb) | 0 | 1 | 0 | 0 | 2 | **tunable** `weapon.<id>.climb`, "Hit chance lost per shot in a run" |
| draw: put away to aimed (see Bringing a gun to bear) | 0.7 s (14) | 1.0 s (20) | 1.3 s (26) | 1.1 s (22) | 0.8 s (16) | **tunable** `weapon.<id>.draw`, "Draw time" |
| swing: how fast an aimed gun turns, degrees a second | 400 | 300 | 180 | 240 | 400 | **tunable** `weapon.<id>.swing`, "Swing speed" |
| accuracy: hit chance at point blank | 80 | 75 | 92 | 88 | 70 | **tunable**, "Hit chance up close" |
| falloff: points lost per 10 m | 12 | 12 | 4 | 25 | 14 | **tunable**, "Hit chance lost per 10 m" |
| moving: points lost while the shooter moves | 15 | 10 | 45 | 15 | 10 | **tunable**, "Hit chance lost on the move" |
| close: points lost at point blank, fading to 0 at 10 m | none | none | 50 | none | none | **tunable** (rifle only), "Clumsy up close by" |
| suppress: added to the target per shot (before Fight pace) | 4 | 3 | 6 | 8 | 2 | **tunable**, "Suppression per shot" |
| mag: rounds per magazine | 12 | 30 | 5 | 6 | 30 | **tunable**, "Magazine" |
| reload time | 1.5 s (30) | 2.2 s (44) | 2.8 s (56) | 2.4 s (48) | 2.2 s (44) | **tunable**, "Reload time" |
| kg: weight against an agent's carrying strength | 1 | 3 | 6 | 4 | 2 | **tunable**, "Weight" |
| velocity: bullet speed as drawn, m/s (roughly real muzzle speeds); tracers fly at this times the lab's Tracers Speed share. Hits are still settled the tick the gun fires: at these speeds a round crosses even the rifle's 45 m in a tick or two. Why (2026-12-16): Chris, "each weapon needs to have a projectile velocity. I assume right now everything fires or travels at the same rate" | 360 | 400 | 850 | 400 | 340 | **tunable** `weapon.<id>.velocity`, "Bullet speed" |
| noise: event kind each burst makes | 0 (gunfire) | 0 | 0 | 0 | 0 | **fixed** `WEAPONS.noise` |
| id, label, short (HUD tag), color (dropped gun) | PST | SMG | RFL | SHG | MPL | **fixed** `WEAPONS.id/label/short/color` |

Who carries what: see Unit types. The machine pistol is the gangs' gun (and lookouts'); agents do not start with it but can pick one up.

Why:
- Numbers as data (decisions.md, 2026-12-12 "Combat numbers are content data"): the sim names no weapon; "Hit rolls use the seeded RNG so fights replay exactly."
- Shotgun cooldown 22 to 18 "so it beats the long rifle inside about 8 m" (decisions.md, 2026-12-12 "Loot and weapon choice").
- Long rifle cooldown 42 (was 30), close 50, shotgun falloff 25 (was 35) and range 11 m (was 10): "Weapon retune so loadouts trade off" (decisions.md, 2026-12-13 "Agent builds and loadouts").
- SMG damage 11, accuracy 75, falloff 12, and the machine pistol "(old SMG numbers, 16 m range, 2 kg, green)" for gangs, which "decouples the agents' SMG from enemy strength" (decisions.md, 2026-12-13 "SMGs get a job").
- Rates of fire follow the animation lab (decisions.md, 2026-12-15 "Game fire rates follow the lab"; Chris: "Yes, follow the lab"). Before then each gun had a cooldown in ticks (pistol 12, SMG 4, long rifle 42, shotgun 18, machine pistol 4); the pistol, long rifle and shotgun rates are those cooldowns as shots a minute. The SMG's and machine pistol's suppression per shot went from 10 to 3 and 2 so the suppression they put out each second stays about where it was, and they got muzzle climb so a 4-on-4 still lasts.
- SMG damage 11 to 4 and machine pistol 9 to 3, muzzle climb 3 and 8 to 1 and 2 (decisions.md, 2026-12-15 "Fight length held by damage, not climb"; Chris: "accuracy should be tuned independently, but yes, longer duration of constant fire should affect accuracy to an extent ... the right thing here is to just reduce the damage").
- Effective ranges are "Starting numbers" (decisions.md, 2026-12-14 "Covert, Engage, Pursue").

Code: `themes/starter/content/combat.ts` WEAPONS; `src/client/tuning.ts`.

## Unit types

| Field | Agent | Gang member | Officer | How it is changed |
|---|---|---|---|---|
| hp | 1000 | 800 | 700 | agent **fixed** `UNIT_TYPES.hp`; **tunable** `gang.hp`, `cop.hp` (see Health and armour) |
| weapons: handed out in turn as units are created | SMG, long rifle, SMG, pistol | pistol, machine pistol, machine pistol, shotgun | pistol, shotgun, pistol | **fixed** `UNIT_TYPES.weapons` |
| spot: how far it notices enemies | 28 m | 24 m | 26 m | **tunable** `agent.spot` (Agents > Senses and fighting > "Closes in on enemies within"), `gang.spot` (Gangs > Noticing > "Sight range"), `cop.spot` (Police > Wanted > "Sight range"); used by awareness, not by hitting |
| tactics: target sense, 0 to 100 | 70 | 25 | 45 | **tunable** `agent.tactics`, `gang.tactics`, `cop.tactics` ("Target sense") |
| nerve: risk it takes, 0 to 100 (see Nerve) | 50 (each agent's own, set by the player) | 60 | 40 | agent **fixed** `UNIT_TYPES.nerve` as the starting value; **tunable** `gang.nerve` (Gangs > Fighting > "Nerve"), `cop.nerve` (Police > Fighting > "Nerve") |

Handing out weapons: a new unit gets the entry at (number of units of its kind already in the world) modulo the list length, and carries only that gun. Exceptions:

- Agents with a build (the client always sends one per agent from the Squad sheet) carry their build's kit instead, trimmed to what they can carry (chapter 2 or the squad material; kits: scout SMG; gunner SMG + pistol; marksman long rifle; heavy SMG + shotgun). An agent with an empty kit is unarmed.
- Rooftop lookouts carry a machine pistol (**fixed** `LOOKOUT.weapon` (themes/starter/content/combat.ts)).
- Officers sent at wanted level 2 or more carry that level's rotation (**fixed** `POLICE_HEAT.kit` (themes/starter/content/combat.ts); chapter 5).

Every unit starts with every magazine full.

Why: tactics starting values (decisions.md, 2026-12-12 "Target choice"): "Agents start at tactics 70, hostiles 25." Gangs carry the machine pistol (decisions.md, 2026-12-13 "SMGs get a job"). Lookouts carry it so "a lookout watches and warns more than it snipes" (table comment; decisions.md 2026-12-13 "Lookouts softened").

Code: `themes/starter/content/combat.ts` UNIT_TYPES; `src/sim/unit.ts` typeOf; `src/sim/loadout.ts` equipNextWeapon, applyBuild, fitKit; `src/sim/spawning.ts` addUnit, postLookouts.

## Choosing a gun

A unit carrying more than one gun picks one before every shot it could take at its target:

1. Consider each carried gun that reaches the target (its range, stretched by the high ground) and has at least one round in its magazine.
2. Score = hit chance with that gun × its damage at the target's distance (Damage falls off with distance) × rate of fire ÷ 12 (the table's own numbers). Highest score wins; on a tie, the earlier gun in the carried list.
3. Then:
   - If the gun in hand is empty and no gun qualifies, or the best is the gun in hand: reload the gun in hand.
   - If the best is another gun: swap to it. The swap takes 0.4 s (8 ticks, **fixed** `SWITCH_TICKS` (themes/starter/content/combat.ts)) instead of a shot.
   - Otherwise fire the gun in hand, if it reaches the target.
   - If the gun in hand doesn't reach the target and no loaded gun does, it swaps to a carried gun that reaches (the first in the carried list), taking the same 0.4 s. With that empty gun in hand, the first rule above then reloads it. So a unit never stands idle with a loaded gun that is too short and an empty one that would reach (decisions.md, 2026-12-15 "Clean-up of open points").

Units carry at most 4 guns, no two the same (**fixed** `CARRY_MAX`). Only agents pick up guns; picking up is covered with orders and loot (Settings > "Pick up guns by walking over them", `settings.autoPickup`, default on).

Why (decisions.md, 2026-12-12 "Loot and weapon choice"): "Before each shot an agent with more than one gun picks the one with the highest hitChance x damage / cooldown at the target's range; a swap costs SWITCH_TICKS (0.4 s) instead of a shot. Targeting and cover seeking use the longest carried range." Dividing by the cooldown and multiplying by the rate of fire rank the guns the same way; the score has used the rate since 2026-12-15 (see Weapons).

Code: `src/sim/loadout.ts` bestWeapon, canCarry, longestReach; `src/sim/fighting.ts` resolveCombat.

## Ammo, magazines and reloading

- Each unit keeps a round count for every weapon kind, carried or not, and every magazine starts full. Reserve ammo is unlimited: a reload always fills the magazine.
- Each shot uses one round of the gun in hand, and each shot at a bare spot does too.
- A reload takes the gun's reload time (cooldown + 1 tick before the next action), during which the unit cannot fire and stays in cover: a unit out from cover goes back in when it starts reloading, and doesn't look out while reloading (see Out from cover). The magazine is filled when the time runs out; rounds left before the reload are not lost or kept apart, the count simply becomes full.
- In a fight, a unit reloads only the gun in hand and only when it is empty and no other loaded gun that reaches the target scores better (see Choosing a gun). A unit firing at a bare spot with an empty gun in hand reloads it.
- Top-up: once a unit has had no target and fired no shot for 1.5 s (30 ticks, **fixed** `TOPUP_AFTER` (themes/starter/content/combat.ts)), on each tick it has nothing else to do it starts a reload of the first gun that is not full: the gun in hand first, then the others in carried order. A top-up of a spare is called off if a target appears (checked every 10 ticks), and the spare keeps the rounds it had. A top-up of the gun in hand is not called off.
- A gun dropped by a downed unit keeps the rounds left in it, and a unit that picks it up gets exactly that many.

Why (decisions.md, 2026-12-12 "Ammo"): "Reserve ammo is unlimited for now. When the gun in hand is empty, a unit draws a loaded carried gun that reaches the target (an 8-tick swap) before it would reload. After TOPUP_AFTER (30) ticks with no target it reloads the hand gun, then spares; a spare's top-up is cancelled if a target appears. Drops keep the rounds left in the gun."

Code: `src/sim/loadout.ts` startReload, topUp, fullMags, takeDrop; `src/sim/fighting.ts` resolveCombat.

## Reaction delay

Gang members and officers cannot fire straight away when they go on alert.

- When a squad is put on alert (by being seen, heard, hit, shot at, word from another gang, or any other cause), each member that was not already alerted gets its cooldown set to at least: 1.2 s (24 ticks, **tunable** `REACTION.base`, Tuning > Everyone > Reaction > "First-shot delay") plus an extra 0 to 0.6 s (0 to 12 ticks, **tunable** `REACTION.spread`, Tuning > Everyone > Reaction > "Extra delay, up to"). The extra is fixed per unit: (unit id × 7) modulo (spread + 1) ticks (**hard-coded** `STAGGER_MIX` (src/sim/awareness.ts, alertGroup): an engine hash that spreads the delay). So members of one squad open fire at different moments, 1.2 to 1.8 s after the alert.
- A unit that is reloading at that moment gets no reaction delay (its reload time stands).
- A guarded-zone squad set off by something in the core of its zone reacts in 40% of that time (about 0.45 to 0.7 s; **tunable** `ZONE.reactPct`, Tuning > Gangs > Guarded zones > "Reaction, set off in the core").
- The delay is given again only after the unit has dropped its alert and is alerted anew.
- Agents have no reaction delay.

Why (decisions.md, 2026-12-13 "Time to think, see-through buildings, location orders"): Chris said fights were over before he could react; "Enemies take REACTION.base (24) + up to spread (12) ticks, by unit id, before their first shot when they go alert, unless reloading. A sim rule so the bot harness measures it." The table comment: it "Gives the player a beat to react when a fight starts".

Code: `src/sim/awareness.ts` alertGroup; `themes/starter/content/combat.ts` REACTION, ZONE.

## Suppression

Fire aimed at a unit rattles it, hit or miss.

- Each unit has a suppression level from 0 to 100 (**fixed** `SUPPRESS.max` (themes/starter/content/combat.ts)).
- Every shot at a unit adds the gun's per-shot suppression × 100 / `FIGHT_PACE.rate`, rounded down: pistol 5, SMG 3, long rifle 7, shotgun 10, machine pistol 2 with shipped numbers. Since the SMG and machine pistol fire many times as often, that is about 34 and 32 a second (40 each before 2026-12-15) against the pistol's 7. A shot at a bare spot adds the same to every gang member and officer within its spread of where it lands (see below). The level never goes above the maximum.
- It drains by 1 per tick (**tunable** `SUPPRESS.decay`, Tuning > Everyone > Suppression > "Fades by"), so a full bar empties in 5 s.
- A rattled unit's hit chance drops by 30 × level / 100 points (**tunable** `SUPPRESS.aim`, Tuning > Everyone > Suppression > "Aim lost when fully rattled").
- Pinned down: at 60 or more (**tunable** `SUPPRESS.pin`, Tuning > Everyone > Suppression > "Pinned down at") for a Steady nerve of 50, less for a more careful unit and more for a bolder one (see Nerve). A pinned unit, agent or not:
  - doesn't lean out to fire (Line of fire case 4): it can only fire at what it can hit from where it stands;
  - doesn't look out from cover, and goes back in if it was out (see Out from cover);
  - if it is an alerted gang member or officer with no target, standing still, it holds where it is instead of moving towards where it last saw the agents (gang and police chapters). Agents still move as ordered and by their stance.

Why (decisions.md, 2026-12-13 "SMGs get a job"): suppression was added to give the SMG a support role after cover had flattened its low accuracy; "Builds up on the target hit or miss, drains 1 a tick, costs up to 30 hit points of aim at full, and at 60+ hostiles and police stop pushing toward the last place they saw you." Per-shot suppression "scales with 1/rate so pinning per second is unchanged" when fire rate is tuned (decisions.md, 2026-12-13 fights-longer entry; code comment on shotSuppress).

- Pinning now keeps any fighter in cover, Chris, 2026-12-14: "that's also the point of suppressing fire, is pinning them down, not letting them have an opportunity to come out, and flanking."

Code: `src/sim/fighting.ts` shotSuppress, shoot, fireAtSpot, resolveCombat; `src/sim/nerve.ts` pinsAt, pinned; `src/sim/lineOfFire.ts` fireClear; `src/sim/cover.ts` hitChance; `src/sim/gangs.ts` and `src/sim/police.ts` (pinned check).

## Out from cover

A unit behind a corner or pillar is out from cover while it is leaned out past it, and only then can it be hit there (Line of fire case 4). It is out for a set time at one spot, 0.7 m to one side of where it stands (world unit outUntil, outX, outY).

- Firing leaned out puts it out (Firing a shot, step 6), and so does leaning out to throw a grenade (Grenades, step 4).
- Looking out: with no target and standing still on the street, not reloading, not pinned, armed, and not already out, a unit looks out for a shot every so often. A gang member or officer does this while alerted, an agent while it has a focus target or its stance fires at will. It looks on ticks where tick + unit id is a multiple of its look-out interval (see Nerve). It takes the nearest enemy within the longest range of its guns that it would have a line to only by leaning out, and leans out towards it for its look time (see Nerve). Out there it can be hit, and it has a line to fire next tick.
- Back in: when the time runs out, or at once when it moves, starts reloading, is pinned down, dies, or goes up on a roof, walkway or train or into a car (The combat pass, step 2.1).

The live figure is drawn leaned out the whole way while the unit is out, and back in otherwise (chapter 7).

Why: Chris, 2026-12-14, choosing that someone behind cover is hittable only while actually leaned out; the time out after a shot and the looks give the other side its chances.

Code: `src/sim/fighting.ts` shoot, lookOut, resolveCombat; `src/sim/lineOfFire.ts` lookOutLine, fireClear.

## Nerve

How much risk a fighter takes, from 0 (Cautious) to 100 (Reckless). It is a separate setting from the stances (Covert, Engage, Pursue), which say when to shoot and how far to chase.

- Agents: each has its own, 50 (Steady) to start; the player sets it for the selected agents from the Nerve row (Cautious 0, Careful 25, Steady 50, Bold 75, Reckless 100; chapter 7). Changing an agent's guns resets it to its type's starting value (**fixed** `UNIT_TYPES.nerve`).
- Gang members and officers: their side's nerve (`gang.nerve`, `cop.nerve`) moved by up to 15 either way by unit id ((id × 7919) modulo 31, minus 15; **fixed** `NERVE.spread` (themes/starter/content/combat.ts)), so a squad isn't all of one mind. Kept to 0-100. A squad placed in the testing ground with a nerve picked has exactly that nerve instead, every member alike (chapter 7, Testing ground).

What it changes, in proportion between the ends:

| | Cautious (0) | Steady (50) | Reckless (100) | Setting |
|---|---|---|---|---|
| Pinned down at suppression | 30 | 60 | never (above the maximum) | `SUPPRESS.pin` at 50; half of it at 0; the maximum + 1 at 100 |
| Looks out every | 5 s | 2.65 s | 0.3 s | **tunable** `NERVE.peekSlow` (100 ticks), `NERVE.peekFast` (6 ticks), Tuning > Everyone > Nerve > "Looks out every, Cautious / Reckless" |
| A look lasts | 0.5 s | 1.5 s | 2.5 s | **tunable** `NERVE.lookShort` (10 ticks), `NERVE.lookLong` (50 ticks), Tuning > Everyone > Nerve > "A look lasts, Cautious / Reckless" |

Values in between are worked out in whole ticks, rounded down.

- Holds back: a gang member or officer at nerve 20 or less (**tunable** `NERVE.holdBack`, Tuning > Everyone > Nerve > "Holds back at or below") waits in cover rather than moving towards where it last saw the agents when it can't hit them, as if pinned. With the shipped side values (60 and 40, 15 either way) none do.
- Charges: at nerve 80 or more (**tunable** `NERVE.charge`, Tuning > Everyone > Nerve > "Charges at or above"), a unit doesn't step into cover: agents skip their stance's cover seeking, gang members and officers their cover step (chapters 2, 4 and 5). And with a shot at its target it doesn't stop where the shot opened up: it keeps running at the target, firing as it goes (with the moving penalty to its aim), until it is within 4 m (**tunable** `NERVE.rushTo`, Tuning > Everyone > Nerve > "Charges to within"). Together with never being pinned and looking out often and long, that is charging in with no regard for the risk.
- How a charge runs (src/sim/cover.ts, rushIn): it heads for the point 4 m short of the target on the straight line between them, by the shortest route, at full top speed, and gives that up if the route is more than twice the straight distance. It aims afresh twice a second (on ticks where tick + unit id is a multiple of 10) while running. Not when pinned down (possible below nerve 100), when either side is off the street (roof, walkway, train) or the target is in a car. Gang members and officers charge whenever they are alerted with a target they can hit; agents only in Engage or Pursue with an attack order, or in Pursue on their own target (chapter 2). Covert agents never charge.

Why: Chris, 2026-12-14: "that might be where like an aggro level comes into play. Like before it was, we had like covert, normal, and aggressive. But I think we've kind of drifted towards those being actually like engagement protocols. And this is a different dimension that I'm talking about now of a spectrum between extremely cautious and completely disregarding any risk to themselves, and just charging straight in. And there's probably a mix in there."

Code: `src/sim/nerve.ts` nerveOf, pinsAt, pinned, peekEvery, lookFor, holdsBack, charges; `themes/starter/content/combat.ts` NERVE, NERVE_STEPS; `src/sim/orders.ts` (nerve order); `src/sim/gangs.ts`, `src/sim/police.ts`, `src/sim/squad.ts` (cover and holding back).

## Grenades and smoke

Three kinds of hand grenade: frags, which explode, smoke grenades, which make a cloud no one can see or shoot through, and flashbangs, which daze everyone who sees the flash. Agents also carry sticky bombs, which stick to whoever or whatever they hit, walls included, and charges they plant by hand, set off by a timer or by the player.

Who carries them:
- Each agent sets out with 2 frags (**tunable** `GRENADE.agent`, Tuning > Weapons > Grenades > "Frags per agent"), 2 smoke grenades (**tunable** `SMOKE.agent`, Tuning > Weapons > Smoke > "Smoke grenades per agent") and 2 flashbangs (**tunable** `FLASH.agent`, Tuning > Weapons > Flashbang > "Flashbangs per agent"). Thrown ones are gone; nothing refills them in a city. The testing ground's Restock grenades button sets every agent back to those numbers (chapter 7).
- A gang member carries one frag if (unit id × 7) modulo 100 is below 35 (**tunable** `GRENADE.gangPct`, Tuning > Weapons > Grenades > "Gang members carrying one"), so about a third do. They carry no smoke and no flashbangs.
- Officers carry none.
- A dead unit's grenades are lost with it; they are not dropped.

The throw (src/sim/grenades.ts, throwGrenade):
1. Anyone alive, not riding a car or train, not dazed, not climbing a ladder or fire escape (chapter 1), with one of that kind can throw, from the ground or a roof.
2. A spot further than the kind's throw range is brought in to that range along the same line (src/sim/grenades.ts, throwRange). Each kind has its own, set by how heavy it is to throw:
   - Frag (about 400 g): 22 m (**tunable** `GRENADE.range`, Tuning > Weapons > Grenades > "Throw range"). Gang members throw only frags, so their throws use this.
   - Flashbang (about 240 g, lighter): 26 m (**tunable** `FLASH.range`, Tuning > Weapons > Flashbang > "Throw range").
   - Smoke grenade (a canister of about 550 g): 18 m (**tunable** `SMOKE.range`, Tuning > Weapons > Smoke > "Throw range").
   - Sticky bomb (a heavier, awkward charge of about 1 kg): 15 m (**tunable** `STICKY.range`, Tuning > Weapons > Sticky bomb > "Throw range").
   - The weights are rough real-world figures (a frag like the M67, a flashbang like the M84, a smoke canister like the M18) used only to rank the ranges; the sim stores the ranges, not the weights. While one is armed, a dashed line from the thrower to a ring under the pointer shows where it will go, the ring stopping at the range (chapter 7, Orders, Throw line); a spot further is thrown short.
   - Why (2026-12-16): Chris, every thrown item sharing one range "should also be worked on at some point"; then picked it as the next step.
   Every kind still shares the frag's scatter, wind-up, flight speed and arc (steps 3 to 7).
3. Scatter: the spot moves by a random amount up to 12% of the throw's distance in x and, separately, in y (**tunable** `GRENADE.scatter`, "Lands off the spot by up to"). At 20 m that is up to 2.4 m each way.
4. Leaning out to throw (src/sim/grenades.ts, leanToThrow): a thrower on foot at ground level whose throw a wall would stop short of the spot (the banking rule below, from where it stands) leans 0.7 m to one side or the other (`HEIGHT.lean`, the same lean as to fire), onto open ground, if from there the throw gets at least 1 m further before a wall stops it (**fixed** `GRENADE_ROLL.leanGain` (themes/starter/content/combat.ts)); it takes the side that gets further, and throws from there. So an agent behind a building's corner tosses one round it without stepping out. It stays leaned out through the windup and 0.3 s more (`NERVE.linger`), seen and shot at as if leaning out to fire (lineOfFire, outUntil). A throw at a wall square on, or along a clear line, is thrown from where it stands. Gang members' throws lean the same way.
5. The flight: tile by tile from the thrower (or its lean) to the spot, the grenade sails over anything blocked that is no more than 3 m above the thrower's floor (**fixed** `GRENADE.over`, 30 dm): crates, cars, low walls, a single container. If the spot's own tile is open and nothing taller is in the way it comes down on the spot exactly. It only ever comes down on the street (ground level), never on a roof or walkway. If no open tile lies on the way, there is no throw.
   - Underhand (src/sim/grenades.ts, tossable): a throw that comes down within 6 m of where it leaves the hand (**tunable** `GRENADE.underhand`, Tuning > Weapons > Grenades > "Toss underhand below"), with no blocked tile at all on the straight line (not even a crate to clear) and neither banking nor sticking to a wall, is tossed underhand (the throw's `under` is 1). It lands and rolls just as an overhand throw does; only its drawing differs (below).
   - Banking off a wall (src/sim/grenades.ts, bankOff and wallSpot): going along the line every 5 cm (**hard-coded** `WALL_LOOK` (src/sim/grenades.ts): an engine sampling step), the first tile it enters, other than the thrower's own, that is taller than that, or is the aimed-at tile and blocked at all (a crate, low wall or parked car that was clicked), is a wall it hits. It hits the face it goes in through 0.15 m in front of it (**fixed** `WALL_GAP`, themes/starter/content/combat.ts) and drops back off it 0.5 s later (**fixed** `GRENADE.drop`, 10 ticks), coming down 35% of the way it had still to go to the spot (**tunable** `GRENADE.wallBack`, Tuning > Weapons > Grenades > "Comes back off a wall"), at most 4 m (**fixed** `GRENADE.wallBackMax`), with the part of its way across that face turned back, as a ball comes off a wall: thrown square at a wall it comes straight back, thrown at a slant it goes on along the wall and away from it, which is how to get one round a corner. It stops short of anything blocked on that drop (as the roll did before 2026-12-15, src/sim/grenades.ts, rollTo). If the spot in front of the face is not open street (a wall seen from a roof), it comes down in the last open tile before the wall instead, as before.
6. Bounce and roll (src/sim/grenades.ts, rollOn): from where it came down it rolls on by a random third, two thirds or all of 20% of the distance it was thrown, counting the drop back off a wall (**tunable** `GRENADE.roll`, Tuning > Weapons > Grenades > "Rolls on up to"), the way it was going (back off the wall if it banked), turned up to a quarter of that distance to either side (**fixed**, ±25%). It looks every 0.1 m (**hard-coded** `ROLL_STEP` (src/sim/grenades.ts): an engine sampling step). Where the next step would take it into a blocked tile (a building, wall, crate or parked car), a car on the move or off the map, it bounces: the part of its way across that face turns back (both parts at a corner), and it keeps 50% of the roll it had left (**tunable** `GRENADE.rebound`, Tuning > Weapons > Grenades > "Rolls on after a bounce"). Rolling into the feet of a living person on foot at ground level (within 0.3 m of their middle, **fixed** `GRENADE_ROLL.feet` (themes/starter/content/combat.ts), and only while rolling toward them, so one that came down at someone's feet rolls away), it turns back off them the same way, as off a round post. After 4 bounces (**fixed** `GRENADE_ROLL.bounces` (themes/starter/content/combat.ts)) it stops at the next thing it meets. People and cars count where they are when it starts to roll: the whole path is worked out when it is thrown. Every kind rolls, smoke and flashbangs too.
7. The grenade is used up. It leaves the hand 0.7 s after the order (**fixed** `GRENADE.windup`, 14 ticks); the thrower can't fire meanwhile (its gun's cooldown is set to at least that, unless it is reloading). It flies at 12 m/s (**fixed** `GRENADE.speed`, 600 mm a tick), at least 0.3 s (to the wall, if it banks, then 0.5 s dropping back off it), then rolls at 4 m/s (**tunable** `GRENADE.rollSpeed`, "Rolling speed"). It lands where it stops: every "after it lands" below counts from then.
7. A thrower standing still or held turns to face the spot. Throwing a frag or a flashbang is an attack: it starts a non-officer's attack mark, and its wanted timer if an officer on foot sees it (chapter 5). A smoke grenade does neither.

Who throws, and when:
- Agents only on the player's order (chapter 7): of the selected agents, the one nearest the spot that has one of that kind throws a single grenade.
- Gang members on their own, checked twice a second (ticks where tick + unit id is a multiple of 20), when all of these hold: alerted, on foot at ground level, carrying a frag; their squad's awareness of the agents is at least half full (`AWARE.know`) and was last refreshed by seeing or being shot at by an agent no more than 4 s ago (**fixed** `GRENADE.recent`, 80 ticks); that spot is between 7 m (**fixed** `GRENADE.minThrow`) and the throw range away; no frag thrown by a gang member is already heading within 10 m (twice the blast radius) of it. They aim at the spot, or if the throw can't get there (where step 5 has it come down, banking off a wall included, is more than 2 m from it), 1.5 m then 3 m to either side across the line of the throw. They don't throw if any gang member stands within 6 m (the blast radius + 1 m) of where it would land. This runs before they decide whether to move, so a gang member who has lost sight of the agents but knows roughly where they are throws one round the corner or over the containers they hide behind.

A frag landing:
- 0.4 s after it lands (**tunable** `GRENADE.react`, "People run clear after"), everyone alive at ground level on foot within 6 m (the blast radius + 1 m) who isn't already walking to somewhere at least 5 m from it runs clear: gang members, officers, civilians and agents alike, held agents included. Each runs at full speed to the point 6.5 m from the grenade straight away from it (or straight back, if standing on it), by the street. If that route is more than 15 m long (3 × the radius) it doesn't run and stops where it is. Running clear drops the move order the unit had; agents and fighters walk all the way rather than stopping to shoot (src/sim/grenades.ts, runClear).
- 1 s after it lands (**tunable** `GRENADE.fuse`, "Goes off after landing") it explodes:
  - Everyone at ground level within 9 m (**tunable** `GRENADE.shock`, "Rattles everyone within") gains 50 suppression (**tunable** `GRENADE.suppress`, "Suppression"), up to the maximum, walls or not.
  - Everyone at ground level within 5 m (**tunable** `GRENADE.radius`, "Blast radius") with nothing blocked on any tile strictly between the grenade's tile and theirs takes 1400 (**tunable** `GRENADE.damage`, "Damage at the centre") × (5 m − distance) / 5 m, at least 1. Friend or foe, the thrower included. This damage isn't scaled by the fight pace (as car explosions aren't). People on roofs, walkways and in cars aren't touched.
  - Every car not yet a wreck within 5 m plus half a car's length, or with the grenade on it, takes 1200 (**tunable** `GRENADE.cars`, "Damage to cars") scaled the same way (chapter 6).
  - It makes an explosion event at the spot, heard like a car blowing up: crowds flee and police may be called (reported unless an officer threw it).

A flashbang landing (src/sim/grenades.ts, flashbang):
- 1.5 s after it lands (**tunable** `FLASH.fuse`, Tuning > Weapons > Flashbang > "Goes off after landing") it goes off. Nobody runs from it first.
- It hurts no one and damages no car. It makes an explosion event at the spot, heard like a frag: crowds flee and police may be called (reported unless an officer threw it).
- Everyone alive at ground level on foot within 9 m (**tunable** `FLASH.radius`, "Dazes everyone within") is dazed if nothing blocked stands on any tile strictly between the flashbang's tile and theirs and no smoke cloud lies across the line between: friend or foe, the thrower included. Which way they face doesn't matter. People on roofs, walkways and in cars aren't touched.
- Dazed for 4 s (**tunable** `FLASH.ticks`, "Dazed for", 80 ticks) right at it, down evenly to 40% of that (**tunable** `FLASH.edge`, "At the edge, dazed for") at the edge of its reach. A second flash sets the longer of the two, not the sum.
- Each one dazed gains 60 suppression (**tunable** `FLASH.suppress`, "Suppression"), up to the maximum, and drops its target and any look out from cover.
- While dazed (src/sim/fighting.ts, resolveCombat; src/sim/nerve.ts, pinned): no target and no shot, whatever its nerve; it can't throw; it counts as pinned down; and its suppression doesn't wear off. Once the daze runs out, suppression wears off as usual.

A smoke grenade landing makes a cloud at once (src/sim/smoke.ts):
- It spreads from nothing to 4.5 m radius (**tunable** `SMOKE.radius`, "Cloud radius") over 1.5 s (**fixed** `SMOKE.grow`, 30 ticks) and is gone 25 s after landing (**tunable** `SMOKE.ticks`, "Cloud lasts"). Its last 3 s (**fixed** `SMOKE.thin`, 60 ticks) it is thinning and blocks nothing.
- While it blocks, no line that passes within its radius is clear: no one sees, aims or fires into it, out of it or through it, whatever their height (a roof sniper can't shoot over it). That covers target choice, line of fire, leaning out to look, and the squad's sight (the fog), which stops at the first tile inside a cloud.
- It doesn't hurt anyone or slow anyone down.

A sticky bomb (src/sim/grenades.ts, stickStep):
- Each agent sets out with 2 (**tunable** `STICKY.agent`, Tuning > Weapons > Sticky bomb > "Sticky bombs per agent"); gang members and officers carry none. It is thrown like a frag (steps 1 to 5 and 7 above, the same range, scatter and flight) and is an attack like a frag, but it doesn't bank, bounce or roll: it stops where it comes down.
- A wall it meets on the way sticks it there: the first tile on the line from the thrower to the (scattered) aim point that is taller than 3 m above the thrower's floor (`GRENADE.over`, the height a grenade sails over), looked for every 5 cm along the line as for banking (step 5), from its lean if it leaned out to throw (step 4), or the aimed-at tile itself if it is blocked at all (a crate or low wall that was clicked). It sticks 0.15 m in front of the face it meets (**fixed** `WALL_GAP`, themes/starter/content/combat.ts), on the thrower's side, so its blast starts in the street, and grabs nobody, however close. The aim point is first brought within the sticky bomb's throwing range (15 m, `STICKY.range`), so a wall out of range is not reached and the bomb comes down short of it as usual. It flies straight to the wall and comes down there as it would on the ground (the same flight time).
- Otherwise, as it comes down it sticks to the nearest living person at ground level within 1.2 m (**tunable** `STICKY.grab`, "Sticks to anyone within") of that spot, friend or foe but never the thrower. With nobody that close it sticks to a car it comes down on (a wreck too), keeping its place on the car as the car drives and turns. With neither it lies on the ground.
- From then on it goes where its person or car goes, the body included if they die; if they leave the map it stays where it last was.
- 2.5 s after it comes down (**tunable** `STICKY.fuse`, "Goes off after hitting") it explodes exactly as a frag does (the frag's damage, radius, damage to cars, rattle and noise). 0.4 s after it comes down (`GRENADE.react`) people near it run clear as from a frag, except the person it is stuck to.

Planted charges (src/sim/grenades.ts, orderPlant, plantStep, setCharge, detonate):
- Each agent sets out with 2 charges (**tunable** `CHARGE.agent`, Tuning > Weapons > Charges > "Charges per agent"), one stock for both kinds: a timed charge goes off by itself, a remote charge waits for the player's Detonate (chapter 7). Gang members and officers carry none.
- The plant order: of the selected agents, the one carrying a charge (alive, on foot, not dazed, not climbing) nearest the spot walks there by the street, at its walk or run setting (chapter 2, section 2.4). Within 1 m (**tunable** `CHARGE.reach`, "Plants from within") it stops, faces the spot and spends 2 s (**tunable** `CHARGE.plant`, "Time to set") setting it, unable to fire. Then the charge is down at the spot and the stock goes down by one, and an agent who had to go there walks back (again at its walk or run setting) to where it stood when given the order, which becomes its post. One that planted from where it stood (within reach) stays put.
- The agent gives the plant up (keeping the charge, and not walking back) when given any other order (move, attack, pick up, a duty, loot, stop, another plant), when it stops short of the spot, when moved off it while setting, or when dazed, in a car or down.
- A timed charge goes off 10 s after it is set (**tunable** `CHARGE.timer`, "Timed charge goes off after"), or after the timer the player set by dragging out from the spot when ordering it (chapter 7), kept from 3 s (**fixed** `CHARGE.timerMin`, 60 ticks) to 60 s (**fixed** `CHARGE.timerMax`, 1200 ticks). The planter carries the timer until the charge is set (src/sim/unit.ts, plantTimer); calling the plant off drops it. A remote charge goes off on the tick the player detonates; Detonate sets off every remote charge the agents have planted at once. Nobody is warned and nobody runs from a charge.
- The blast is a frag's (people at ground level, walls shielding, cars, rattle, an explosion event) at its own size: 2200 at the centre (**tunable** `CHARGE.damage`, "Damage at the centre"), reaching 7 m (**tunable** `CHARGE.radius`, "Blast radius"), 3000 to cars (**tunable** `CHARGE.cars`, "Damage to cars"; the same figure hurts a sabotage mission's device or building, chapter 7), and rattling everyone within 12 m (**tunable** `CHARGE.shock`, "Rattles everyone within"). Going off is an attack by the agent who planted it (its attack mark, and wanted only if an officer on foot sees that agent then), not setting it.
- A dead planter's charges stay down: timed ones still go off, remote ones can still be detonated, by the player as long as any agent is still alive (none alive, Detonate does nothing). Every device is the world's once it is out of the hand: a grenade thrown (its windup started), a charge or mine set, flies, arms and goes off whatever becomes of whoever threw or set it; only one still being fixed when its planter falls is not set. Why (2026-12-20): Chris, "I want to make sure that all any devices, their lifetime is immediately severed from the agent that deployed it ... as long as it's an active agent, a trigger should be able to be activated by, regardless if the person said it is no longer alive." The sim already ran them on their own; what he saw was the drawing: with fog on, a grenade whose thrower was killed lost the squad's sight with them and was neither drawn nor seen to go off. The squad's own grenades are now drawn, and their blasts shown, fog or not, as its charges and mines were (src/client/view/grenades.ts, thrownBy, which also keeps the floor the throw left from, so a body carried off doesn't move the arc).

Tripwire and proximity mines (src/sim/grenades.ts, tripSpot, proximitySpot, orderPlant, setCharge, tripStep, onTripLine, inProximity):
- Each agent sets out with 2 (**tunable** `TRIP.agent`, Tuning > Weapons > Tripwire mine > "Tripwire mines per agent"), a stock of their own, given back by Restock grenades. Gang members and officers carry none.
- Where it goes: the player taps a wall (chapter 7). On the face of a building, crate or low wall with open street in front of it. A tap on a blocked tile picks its face nearest the tap that has open street in front; a tap on the street picks the nearest edge of that tile with something blocked behind it, if within 0.6 m (**fixed** `TRIP_PICK`, themes/starter/content/combat.ts). The mine sits 0.15 m out from the face (`WALL_GAP`, as a sticky bomb on a wall), across from the tap but at least 0.2 m from the ends of that tile's face (**fixed** `TRIP_EDGE`). No face there (open street, the middle of a building, a car): no order. Faces are the map's tile faces, so every face is upright and runs along x or y.
- Up on a level (a walkable roof, a footbridge, a platform or a roof bridge; the plant order carries that layer, 0 or left out for the street): the faces are that level's edges, where its walkable tiles meet tiles off it: a roof's parapet, a deck's rail. The same picking applies on that level's tiles. The planter has to be on that level to fix it (within reach and on the same layer), walking up there by the usual routes. Only a tripwire mine goes up; a charge's order is always for the street.
- Planting is a plant order (mode 3) as for charges above: the nearest selected agent carrying one walks there, stops within 1 m (**tunable** `TRIP.reach`, "Plants from within"), faces the wall and spends 1.5 s (**tunable** `TRIP.plant`, "Time to fix") fixing it, unable to fire, and gives it up as for a charge. Then the stock goes down by one and an agent who had to go there walks back.
- The trip line runs straight out from the face, 2 m (**tunable** `TRIP.length`, "Trip line length"), or what the player set by pressing on the wall and dragging (chapter 7), kept between 0.5 m and 8 m (**tunable** `TRIP.lengthMin`, "Shortest trip line"; `TRIP.lengthMax`, "Longest trip line"). Each mine keeps its own length. The mine goes live 2 s after it is fixed (**tunable** `TRIP.arm`, "Goes live after"); if anyone is on the line then (the planter included), it waits until the line is clear, a tick at a time.
- Once live, the first person on foot on its level (at street level for one on the street, or on its roof or deck; alive, not in a car, not climbing) within 0.25 m of the line (**tunable** `TRIP.near`, "Trips anyone within"), from just behind the mine to the end of its line, sets it off; it goes 0.1 s later (**tunable** `TRIP.fuse`). Your agents don't set it off (**tunable** `TRIP.anyone`, "Agents set it off too": 0 no, the default; 1 yes; Chris, 2026-12-17: "Tripwire should not trigger on friendlies"). Nobody steers round it, the squad included, and nobody is warned. Cars don't set it off.
- The blast is a frag's at its own size: 1600 at the centre (**tunable** `TRIP.damage`), reaching 5 m (**tunable** `TRIP.radius`), 1200 to cars (**tunable** `TRIP.cars`), rattling everyone within 9 m (**tunable** `TRIP.shock`), from the mine's spot. One on a roof or deck hurts and rattles only those on that level, its blast stopped where the level ends (a line off its walkable tiles), and does nothing to cars. Going off is an attack by the agent who fixed it, as for a charge. A dead planter's mines stay live.
- Why (decisions.md, 2026-12-17 "Tripwire mines"): Chris, "a tripwire mine where any vertical or semi-vertical surface can be clicked, and it would attach an explosion that is triggered by someone walking through it within a two-meter range."
- Proximity mines (src/sim/grenades.ts, proximitySpot, inProximity): the same mine set on open ground instead of a wall. A plant order for a mine (mode 3) at a spot with a wall face (tripSpot, above) sets a tripwire mine; at one with none but floor someone can stand on there (open street, or the floor of the roof or deck the order carries the layer of) it sets a proximity mine (the planter's `plant` is 4) exactly on the spot. Same stock (`TRIP.agent`, called mines now), the same walk, reach and fixing time, the same 2 s to go live (waiting while anyone is in its ring), the same fuse and blast, and agents are spared the same way. Anyone on foot on its level within 1.5 m of it (**tunable** `TRIP.ring`, "Proximity ring"), or what the player dragged out, kept between 0.5 m and 4 m (**tunable** `TRIP.ringMin`, `TRIP.ringMax`), sets it off. Why (2026-12-19): Chris, "If the click is on a wall, then dragging out draws a line, and it's a tripwire. If the click is on the ground, it's kind of more like a proximity or landmine, and the dragging should be a red circle that shows the trigger radius. And the resulting, just like the tripwire that kind of like blinks and then activates, the red circle for the landmine should do the same after a delay."

Drawing (src/client/view/grenades.ts): a grenade flies on a high arc from the thrower's hand to where it comes down (an underhand toss leaves the hand 0.75 m up rather than 1.6 m, on a low arc rising a tenth of its length, at least 0.35 m, where an overhand one rises 0.22 of it, at least 1.2 m; **fixed** `THROW_ARC` (themes/starter/animation/throw.ts)), or to the wall it banks off, hitting it 1.2 m above the thrower's floor (**fixed** `THROW_ARC.banksAt`) and dropping from there, faster and faster, to where it comes down; then it bounces and rolls on to where the sim stops it, along the sim's path, turning at each thing it bounced off, and lies there until it goes off. The bounces are worked out as in the animation lab's Grenade station (chapter 7), from the lab's saved Bounce energy kept, Speed kept per bounce and Rolling slow-down: it comes down moving along the ground at the flight's speed and downward as fast as it would falling from the arc's top; its bounces and roll keep their shares of the way and are fitted to the distance the sim rolls it, their heights shrinking in proportion when that is shorter than the lab's would be. Only the drawing follows the lab; where it stops is the sim's (step 6 above). Frags are olive drab, smoke grenades grey, flashbangs blue, sticky bombs yellow, bright and unshaded by the material (**fixed** `EXPLOSIVE_COLOURS`, themes/starter/look/effects.ts; Chris, 2026-12-17: "different colors than black just for now because it's hard to see", naming olive drab, grey and blue; sticky bombs went from orange to yellow so they don't look like a remote charge); a sticky bomb stuck to someone is drawn on them at chest height (1.15 m), on a car at 1 m, on a wall 1.3 m above the thrower's floor (its flight ends there, not on the ground). A planted charge is a small box with a light on top, red for a timed one and orange for a remote one (**fixed** `EXPLOSIVE_COLOURS.chargeTimed`, `EXPLOSIVE_COLOURS.chargeRemote`; Chris, 2026-12-17), the light red and blinking from once a second to 8 times a second as a timed one runs down, green and once a second for a remote one; charges are drawn with fog on too, since the squad knows where they put them (at most 16 at once). A tripwire mine is a small purple box (**fixed** `EXPLOSIVE_COLOURS.trip`) on the wall face, 0.3 m up (`TRIP_HEIGHT`); once live, a very faint red laser (`EXPLOSIVE_COLOURS.laser` at 30%, `LASER_GLOW`, 3.5 cm wide, `LASER_WIDTH`) runs straight out from its front along the whole trip line, ending where the line ends, so what is drawn is how far it trips (brightness falls from full to a quarter at the far end, as (1 - the way along) to the power 1.6, `LASER_FADE`, `LASER_END`); as it goes live it blinks on, on and off every 0.1 s for 0.6 s (`BLINK_EVERY`, `BLINK_TICKS`), as two crossed strips so it shows from above and from low down. A proximity mine is the same purple, as a flat puck 0.12 m across and 0.04 m tall on its floor; once live, a faint red ring of the same laser light (3.5 cm wide, 55%, `RING_GLOW`) lies 3 cm over the floor at its trigger radius, blinking on as the trip line does, then shimmering like dust in a laser's light: brighter patches (three patterns of 7, 11 and 17 round the ring, drifting round at 0.55, -0.8 and 1.3 rad/s, added and squared so the bright ones stand out, `SHIMMER_WAVES`) come and go along a ring that never goes below 15% (`SHIMMER_LOW`), the whole ring swelling and dimming by a fifth about every 2 s (`SWELL`, `SWELL_HZ`; **hard-coded**, src/client/view/grenades.ts ringShimmer), each ring in its own pattern, on the clock, so it moves while the game is paused too. The first try, between 65% and full of a 30% glow, slow, and on game time (still while paused), Chris couldn't see at all (2026-12-19: "There's no shimmer or variation. It's all just one semi-transparent red circle"). Chris (2026-12-19): "It should be just kind of like a faint laser line that kind of fades in and out a little bit, kind of like a laser going through a little bit of smoke. Just something subtle." Mines and their blasts are drawn with fog on, as charges are (at most 16). Chris (2026-12-17): "a very, very faint reddish laser line coming straight out of the trigger line that goes out for two to three meters and fades the further away it is from the trip mine." An explosion (a grenade's, a charge's or a car's) gives a large orange flash and a burst of light (colours **fixed** `BLAST_COLOURS`, themes/starter/look/effects.ts, as are smoke's grey); a flashbang's is white, 1.6 times bigger and 2.5 times brighter. A dazed unit's pinned-down mark shows full size and white (src/client/view/overheadMarks.ts); a cloud is a cluster of grey puffs that swells as it spreads and shrinks away as it thins. With fog on, those out of the squad's sight aren't drawn, except the squad's own charges, whose blasts are drawn wherever they are, as the charges themselves are (a planter killed far off would otherwise leave a charge that vanished with no blast); a cloud counts as in sight if its centre or any point just outside its edge is, since the squad can't see into it.

Why (decisions.md, 2026-12-15 "Grenades and smoke"): grenades and smoke "give suppression, cover and flanking real tools", and were first in the arsenal plan. Flashbangs and rolling (decisions.md, 2026-12-15 "Flashbangs; every grenade bounces and rolls"): Chris approved flashbangs that throw like grenades and daze anyone in sight of the flash, and asked that "with all thrown items, there should be some bounces and some potential rolling". Sticky bombs and charges (decisions.md, 2026-12-15 "Sticky bombs, timed and remote charges"): Chris asked for sticky, timed and remote explosives and said yes to them next. Walls, walking back and blasts out of sight (decisions.md, 2026-12-15 "Sticky bombs stick to walls; planters walk back"): Chris, "sticky bombs don't actually stick to walls ... Whatever's clicked should be what it tries to stick to, as long as the agent can throw it that far"; "the agent just stood there after placing the bomb. I think the default behavior should be to return to the previous position after placing a timer or remote"; and a timed charge whose planter was killed "never blew up" (it had: out of sight, its blast wasn't drawn). Underhand (decisions.md, 2026-12-15 "Underhand toss for short throws"): Chris, "under certain distances, an underhand throw would actually make more sense as the action." Leaning out to throw (decisions.md, 2026-12-15 "Lean out to throw"): Chris, "Being able to lean out and toss a grenade around a corner would be good, where it's applicable." Banking and bouncing (decisions.md, 2026-12-15 "Grenades bank off walls and bounce off cars and people"): Chris, "grenades will bounce off of other objects such as cars or people or buildings, making it possible to throw something at a wall and have it bounce to get a grenade around a corner".

Code: `themes/starter/content/combat.ts` GRENADE, SMOKE, FLASH, STICKY, CHARGE, TRIP; `src/sim/grenades.ts`; `src/sim/smoke.ts`; `src/sim/lineOfFire.ts` and `src/sim/vision.ts` (smoke blocking); `src/sim/gangs.ts` (gang throws).

## The shock lasso

Agents carry 3 shock lassos (**fixed** `LASSO.agent`, themes/starter/content/combat.ts; Testing ground restock refills them). A lasso order (button Lasso, Shift+H, then a tap on a person, or a drag released on one; command `lasso`) names someone alive and on foot who is not an agent and not already caught: of the agents named, the nearest who carries a lasso, is on foot and holds no one goes after them (src/sim/lasso.ts). Each tick, after the agents' own thinking:
1. The agent closes in, routed to the person and routed again every 8 ticks (**fixed** `LASSO.repath`), until within 6 m (**fixed** `LASSO.range`) with a clear line (as for sight: not through walls or smoke), both on the same level. The order lapses if the person is caught by someone else, dies, boards something, goes to another level, or the agent runs out of lassos, boards, is caught up holding someone or goes down.
2. In range, the agent stops, faces them and aims for 0.5 s (**fixed** `LASSO.windup`, 10 ticks), unable to fire (as while holding a line), then fires, using a lasso.
3. The loop lands with a chance of 90% within 3 m (**fixed** `LASSO.hitNear`, `LASSO.near`), falling in a straight line to 55% at 6 m (**fixed** `LASSO.hitFar`), one draw on the world's stream. A miss: the agent fires again 1.5 s later (**fixed** `LASSO.again`, 30 ticks) by the same steps while lassos last.
4. Caught: the captive is stunned 1.5 s (**fixed** `LASSO.stun`, the flashbang's daze) and stops. Until let go they don't think as their kind does (no patrols, errands, fighting, fleeing or calling for help), pick no target and fire no shot, and nobody counts them as an enemy or they anyone (Who counts as an enemy of whom). The holder fires no shot while holding the line.
5. Pulled along, each tick: within 2.2 m of the holder (**fixed** `LASSO.leash`) the captive stops; further off they are routed after the holder (again every 8 ticks), at two thirds of the holder's top speed, or at the holder's top speed once more than 4 m behind (**fixed** `LASSO.run`), stunned or not.
6. The line snaps (the captive stunned 1.5 s more, then themselves again) when they are more than 9 m apart (**fixed** `LASSO.snap`), on different levels, or the holder boards something, climbs or goes down, or the captive dies or boards something. The holder lets go on the Let go button (the Lasso button while a selected agent holds someone; command `release`), the same way.

Drawing (src/client/view/lassoFx.ts): a crackling pale blue line with a blue glow from the holder's hand (1.1 m up) to the captive's chest (1.15 m), two loops round their chest and arms, and six sparks jumping over their body, all redrawn every frame with fresh jitter (**hard-coded** there). A loop fired flies out along the line in 0.2 s (**fixed** `LASSO.fly`); one that misses crackles past them to one side and flickers out over 0.6 s (**fixed** `LASSO.show`). Why (2026-12-22): Chris, "Instead of like regular red gunfire of tracers ... a blue staticky electrical line come out. And if it lands, it sticks with the target, and maybe even shows a little bit of like electrical sheen jumping around over its surface"; "it's something that just goes around like their chest and arms"; range "up close or at a slight range, maybe within 3 to 6 meters".

## Fire here at a bare spot

An agent with a Fire here order and no target in the zone (see Choosing a target) fires at the order's centre instead:

1. It needs a line to the spot: the spot within the longest range of its guns (no height stretch), and a clear line (from a roof, the shot's straight line from gun height down to 1.4 m above the spot, as in Line of fire case 2; on the ground, the line used for picking spots, between tile centres with leaning). Without one it does nothing here (moving closer is chapter 2).
2. If the gun in hand does not reach the spot, it swaps to a carried gun that does, the one with the most rounds left first (8 ticks). If none reaches, it does nothing.
3. If the gun in hand is empty, it reloads.
4. Otherwise, once its gun is up and pointing at the spot (see Bringing a gun to bear; until then it is marked busy and waits), it fires: cooldown, one round, busy, attack mark started (see Wanted time and wanted points). Standing still, its body has turned with the gun.
5. The round lands at a random point up to 1.5 m from the spot in x and in y (half of `DUTY.splash`, 3 m, **tunable**, Tuning > Agents > Location orders > "Fire here: spread at a bare spot"). The shot is recorded as a miss with no target.
6. Every living gang member and officer within 3 m (`DUTY.splash`) of where it landed gets the gun's suppression. Gang members and officers there also put their squad on alert towards the shooter (not as struck, so a gang side set to Hold fire ignores it). If any officer is there, it counts as an attack on police: the shooter becomes wanted and, for an agent, earns the shot-at-officer points.
7. The first car that is not wrecked and not the agent's own, whose body is within 1.5 m of the landing point, takes the gun's table damage (chapter 6).
8. Gunfire noise is made as for any shot.

No one is hurt by fire at a bare spot.

Why (decisions.md, 2026-12-13 "Time to think, see-through buildings, location orders"): with nothing in the zone, Fire here "shoots the spot itself ... and adds the weapon's suppression to, and alerts, hostiles and police within 3 m of where it lands." "Firing makes the agent wanted, like any shot." Police at the landing point have been alerted too since 2026-12-16.

Code: `src/sim/fighting.ts` fireAtSpot; `src/sim/squad.ts` spotClear.

## Gunfire noise

Each shot (aimed or at a bare spot) with a gun whose noise kind is not −1 makes a gunfire event at the shooter's position, unless an event of the same kind was made in the last 30 ticks (1.5 s) within 12 m (**fixed** `GUN_NOISE_MERGE` (themes/starter/content/combat.ts)). So a burst makes one event per place, not one per shot. Every shipped gun makes event kind 0 (gunfire). The event is flagged as reportable to the police unless the shooter is an officer.

What the event does (crowds, gangs hearing it, police being called) is covered by the events, awareness and police chapters.

Code: `src/sim/fighting.ts` gunNoise; `src/sim/civilians.ts` addEvent; `themes/starter/content/events.ts` EVENT_KINDS.

## Hurt, down and death

- Health 0 is "down", and down is dead: there is no separate wounded state, and nothing brings a downed unit back. Lost health has no effect on aim, speed or anything else, except that a unit below a third of its health counts as a bigger threat in target choice (see Choosing a target). Paramedics restore hurt civilians and officers to full health (chapter 6, emergency services).
- When a hit takes a unit to 0, in this order: it stops where it is; its target, attack-order target, chase and pick-up order are cleared; and every gun it carried is dropped. It is left holding nothing.
- Dropped guns lie at the body: the first at the body itself, then 0.45 m east, 0.45 m south, 0.45 m west, 0.45 m north, repeating (**fixed** `DROP_SPACING` (themes/starter/content/combat.ts)). A spot whose tile is blocked puts that gun at the body instead. Each drop keeps its rounds and remembers which body it came from.
- The downed unit stays in the world as a body. A dead unit drains suppression but never acts in combat again.

Why (decisions.md, 2026-12-12 "Loot and weapon choice"): "On death every carried gun becomes a ground drop. Only agents pick up."

Code: `src/sim/fighting.ts` applyDamage, casualty; `src/sim/loadout.ts` dropWeapons.

## Wanted time and wanted points

Shooting feeds the police side in two ways. Only the triggers are described here; what the police do with them is chapter 5.

**Attack mark and wanted time (per unit).**

- Every attack by anyone who is not an officer (an aimed shot, a shot at a bare spot, a frag, flashbang or sticky bomb thrown, a charge going off, a run-over) sets the attacker's attack mark (`fired`) to now + 20 s (400 ticks, **tunable** `POLICE.wanted`, Tuning > Police > Wanted > "Wanted for"), whether or not anyone saw it. Gangs recognise a Covert agent whose attack mark is running (see Who counts as an enemy).
- The same attack also sets the wanted timer to now + 20 s, but only if it was on police (a shot at an officer, hit or miss; a bare-spot shot landing within its splash of an officer; running an officer down) or a living officer on foot can see the attacker with a clear line at that moment (chapter 5, Being wanted).
- A hit on an officer or damage to a police car by anyone not an officer always sets the wanted timer.
- Each new attack restarts the 20 s; it does not add up. Both are set even when police are off.
- While the wanted timer runs, the unit is wanted for the enemy rules above.

Why (2026-12-16 "Police hear trouble; wanted only for attacks on police or in their sight"): Chris, "I would also dial down the wanted level unless police are actually fired upon. Or their vehicles." Before, every shot set the wanted timer, seen or not.

**Wanted points (one total for the squad).**

Added when damage is applied with an agent as its source and police are on (**setting** "Settings > Police", `settings.police`, default on; **world option** `opts.police`, sim default off). Points by who was hit, with a kill bonus added when that hit brings the target to 0:

| Hit on | Points per hit | Extra on a kill |
|---|---|---|
| Civilian | 6 (**tunable** `HEAT.hitCivilian`, Tuning > Police > Wanted level > "Points per civilian hit") | 25 (**tunable** `HEAT.killCivilian`, "Points per civilian killed") |
| Officer | 8 (**tunable** `HEAT.hitOfficer`, "Points per officer hit") | 40 (**tunable** `HEAT.killOfficer`, "Points per officer killed") |
| Gang member | 0 (**tunable** `HEAT.hitGang`, "Points per gang member hit") | 0 (**tunable** `HEAT.killGang`, "Points per gang member killed") |

- A shot by an agent at an officer, hit or miss, also earns 2 (**tunable** `HEAT.shotOfficer`, "Points per shot at an officer"), as does a bare-spot shot landing within its splash of an officer; a hit by an agent on a police car earns 3 (**tunable** `HEAT.hitPoliceCar`, "Points per hit on a police car"). These are the only points a miss can earn (chapter 5).

- The total never goes above 400 (**fixed** `POLICE_HEAT.cap` (themes/starter/content/combat.ts)).
- Hits on agents earn nothing (agents never hit agents).
- The trigger is in the shared damage step, so damage from a car blast or run-over that is put down to an agent earns points the same way (chapter 6). Agent gunfire never hits civilians, so civilian points come only from those causes.
- Gang and police shooters never earn points.

Why (decisions.md, 2026-12-13 "Wanted level and gang word"): "Wanted points come only from agents hurting people (hits and kills, weighted civilians and officers over gang members), capped so stars can always be shaken off." Gang members were set to 0 on 2026-12-16 (Chris, above). Wanted time (decisions.md, 2026-12-13 "Police"): "firing any gun makes the shooter `wanted` for 400 ticks", since narrowed (above); "Police gunfire doesn't report."

Code: `src/sim/fighting.ts` shoot, fireAtSpot, applyDamage; `src/sim/police.ts` noteAttack, policeWitness, addWantedPts, earnWanted, wantedBy; `src/sim/grenades.ts`; `src/sim/carDamage.ts`.

## Not in this chapter

- Car damage from stray rounds and Fire here, cars catching fire, exploding cars and their blasts, run-overs: chapter 6.
- Stance movement in a fight (seeking cover, Pursue bounding forward, helping squadmates, leash, going back to post), and agents turning to enemy gunfire: chapter 2.
- How the police respond to wanted units and points: chapter 5.
