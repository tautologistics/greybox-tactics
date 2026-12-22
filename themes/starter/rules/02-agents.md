# 2. Agents, orders and stances

This chapter covers the player's agents: their builds, stats and kit, every order the player can give them, how they find their way and walk, and what they decide for themselves each tick (stances, taking cover, helping squadmates, going back to their post, picking up guns). How a shot resolves (hit chance, damage, ammo, weapon choice) is in chapter 3; how gangs and police notice agents is in chapters 4 and 5; riding cars and trains is in chapter 6.

Source: themes/starter/content/agents.ts, themes/starter/content/movement.ts (TURNS), themes/starter/content/combat.ts (STANCES, BACK_TO_POST, DUTY, SQUAD_LINK, COVER_SEEK_TILES, ADVANCE_TILES, CARRY_MAX, PICKUP_REACH), src/sim/loadout.ts, src/sim/commands.ts, src/sim/orders.ts, src/sim/movement.ts, src/sim/path.ts, src/sim/formation.ts, src/sim/assign.ts, src/sim/squad.ts, src/sim/cover.ts, src/sim/awareness.ts (squadSees, hearShot), src/sim/tick.ts, src/sim/unit.ts, and on the client side src/client/orders.ts, src/client/lootPanel.ts, src/client/tuning.ts, src/client/settings.ts.

## 2.1 Agent builds and stats

Every agent built from the Squad sheet has a build: five stats on a 1 to 5 scale, where 3 is an ordinary operative. Every build spends 15 points, so being good at one thing means being poor at another. Each point above or below 3 changes one thing:

| Stat | Effect per point away from 3 | Value | Marking |
|---|---|---|---|
| Aim | hit chance with every weapon (see chapter 3) | 5 points | **fixed** `STAT_EFFECT.aim` (themes/starter/content/agents.ts) |
| Speed | running speed | 8 % | **fixed** `STAT_EFFECT.speed` |
| Sight | view radius for fog of war (tiles) and noticing range for the squad's own sight checks (metres) | 2 tiles / 2 m | **fixed** `STAT_EFFECT.sight` |
| Toughness | health | 150 hp | **fixed** `STAT_EFFECT.tough` |
| Strength | carrying capacity | 2 kg on top of a 4 kg base | **fixed** `STAT_EFFECT.carryPer`, `STAT_EFFECT.carryBase` |

The four builds (all **fixed** `AGENT_BUILDS` in themes/starter/content/agents.ts):

| Build | Aim | Speed | Sight | Tough | Strength | Starting kit (first in hand) | Health | Capacity |
|---|---|---|---|---|---|---|---|---|
| Scout | 2 | 5 | 5 | 1 | 2 | SMG | 700 | 8 kg |
| Gunner | 3 | 3 | 2 | 4 | 3 | SMG, pistol | 1150 | 10 kg |
| Marksman | 5 | 2 | 4 | 2 | 2 | long rifle | 850 | 8 kg |
| Heavy | 2 | 2 | 2 | 5 | 4 | SMG, shotgun | 1300 | 12 kg |

Rules:
- Health is the agent unit type's base health, 1000 (**fixed** `UNIT_TYPES[0].hp`, themes/starter/content/combat.ts), plus 150 per toughness point above 3 (less below). Health and maximum health are both set to this.
- Capacity in kg = 4 + 2 x strength.
- Aim adds 5 hit-chance points per point above 3 (scout and heavy -5, marksman +10). The rest of the hit-chance formula is in chapter 3.
- Sight: the agent's noticing range for the squad's own checks (used by Pursue closing in and by squad link, sections 2.15 and 2.16) is 28 m (**tunable** `agent.spot`, Tuning > Agents > Senses and fighting > "Closes in on enemies within") plus 2 m per sight point above 3: scout 32 m, marksman 30 m, gunner and heavy 26 m. The fog-of-war view radius is 28 tiles (**fixed** `VIEW_TILES`, themes/starter/content/world.ts) plus 2 tiles per sight point, plus any roof-height bonus.
- An agent without a build (one added with Settings > Add agent, or a world made without a squad list, as in most tests) is an ordinary operative: 1000 health, no stat changes, no weight limit (only the four slots), and a weapon from the agent type's rotation SMG, long rifle, SMG, pistol, handed out by how many agents already exist (**fixed** `UNIT_TYPES[0].weapons`).
- The squad comes from Settings (`settings.squad`, default one agent of each build with its own kit), edited on the Squad sheet, and applies to the next city. At most 12 agents (**fixed** `MAX_AGENTS` (themes/starter/content/agents.ts), used by createWorld in src/sim/spawning.ts and the Squad sheet); members with an unknown build are dropped. Agents start in a block, four to a row, 1 m apart, at the map's spawn point.
- Every agent starts in Engage stance (**fixed** `DEFAULT_STANCE`, themes/starter/content/combat.ts) with every magazine full.

Why: decisions.md, 2026-12-13 "Agent builds and loadouts": four builds of 15 points each "so each is good at something and poor at something". The heavy carries the SMG first "so it can fight at range; with the shotgun in hand it walked in alone and died first".

Code: themes/starter/content/agents.ts (STAT_EFFECT, AGENT_BUILDS, capacity); src/sim/loadout.ts (applyBuild, buildOf, statDelta, equipNextWeapon); src/sim/spawning.ts (createWorld, makeUnit, addUnit); src/sim/awareness.ts (agentSight, refreshVision).

## 2.2 Kit, weight and running speed

What an agent carries:
- Up to 4 weapons (**fixed** `CARRY_MAX`, themes/starter/content/combat.ts), no two of the same kind, and no heavier in total than the build's capacity. The weapon in hand is one of them.
- Weapon weights: pistol 1 kg, SMG 3 kg, long rifle 6 kg, shotgun 4 kg, machine pistol 2 kg (**tunable** `weapon.<id>.kg`, Tuning > Weapons > (weapon) > "Weight", for example `weapon.rifle.kg`).
- A starting kit is trimmed in order: a weapon is skipped if the index is unknown, it repeats an earlier one, four are already packed, or it would take the total over capacity. The first weapon left is in hand; an empty kit leaves the agent unarmed. The Squad sheet applies the same trim and greys out weapons that would not fit.

Running speed:
- Full running speed is 4.4 m/s (220 mm per tick, **fixed** `AGENT_SPEED`, themes/starter/content/movement.ts).
- The speed stat sets a percentage: 100 % + 8 % per point above 3.
- Load slows an agent only past 50 % of its capacity (**fixed** `STAT_EFFECT.loadFree`). From there the percentage is cut in a straight line, down to 75 % of itself at full capacity (**fixed** `STAT_EFFECT.loadSlowest`). The load share is capped at 100 %. Agents without a build always run at 100 %.
- The stance then scales it (section 2.8). Top speed = 4.4 m/s x stance speed % x build percentage, in integer steps.
- An agent set to walk (section 2.4) goes no faster than 1.4 m/s (70 mm per tick, **fixed** `AGENT_WALK`, themes/starter/content/movement.ts, the animation lab's walk) on its move orders, or its top speed if that is lower.

With the default kits:

| Build | Load | Speed % after load | Engage top speed | Covert top speed |
|---|---|---|---|---|
| Scout | 3 of 8 kg (37 %) | 116 | 5.1 m/s | 3.6 m/s |
| Gunner | 4 of 10 kg (40 %) | 100 | 4.4 m/s | 3.1 m/s |
| Marksman | 6 of 8 kg (75 %) | 80 | 3.5 m/s | 2.5 m/s |
| Heavy | 7 of 12 kg (58 %) | 88 | 3.9 m/s | 2.7 m/s |

When top speed is worked out: when the build is applied, when the stance is set (including by a stance order that keeps the same stance), and when the agent picks up a gun. It is stored on the agent, not read live. Unclear from the code: changing a stance's speed or a weapon's weight in the Tuning panel does not change the top speed of agents already on the map until one of those three events happens to them, although tuning.ts says an edit "takes effect on the next tick". (Confirmed with a probe: after setting Engage speed to 50 %, an Engage scout kept 255 mm per tick until a stance order brought it to 127.)

An agent only loses weapons when it dies (section 2.12); there is no order to drop a gun.

Why: decisions.md, 2026-12-13 "Agent builds and loadouts": weapon weights and the slow-down past 50 % so loadouts trade off; "pickups that would overload are refused".

Code: src/sim/loadout.ts (fitKit, applyBuild, loadOf, capacityOf, speedPct, setStance, canCarry); src/client/squadSheet.ts (renderSquadSheet).

## 2.3 Commands: how orders reach the simulation

The client never changes the world. Every player action becomes a command that is applied to the world and logged with the tick it was applied on, so a run replays exactly. A command given live is applied at once, between ticks; a command scheduled for a later tick (replays, scenarios) is applied at the start of that tick, before anything else moves.

Player orders to agents:

| Command | What it does | Section |
|---|---|---|
| move | walk (or drive, or ride) to a point in a formation, with optional facing, waypoint, hold point and run | 2.4 |
| pace | set agents to walk or run on their move orders | 2.4 |
| hurry | run the last leg ordered (a double-click) | 2.4 |
| stop | stop where you stand | 2.6 |
| hold | hold in place, or release | 2.7 |
| stance | set Covert, Engage, Pursue or Subdue | 2.8 |
| nerve | set nerve, 0 (Cautious) to 100 (Reckless), kept to 0-100 and rounded down | 2.8 |
| attack | close in on and shoot one enemy | 2.9 |
| duty | location order: Fire here, Guard or Patrol | 2.10 |
| pickup | the nearest listed agent fetches one dropped gun | 2.11 |
| loot | one agent fetches a list of dropped guns in turn | 2.11 |
| enter | walk to a car and get in | 2.12 |
| board | walk to a station and board a train | 2.12 |
| exit | get out of a car, or off a train at the next station | 2.12 |

Other commands (spawn, event, place, posture, clear) belong to the Settings sheet and the testing ground. Spawn with the agent kind is how Settings > Add agent adds an ordinary operative at the map's spawn point.

What every command cancels before it acts:
- A move, attack, pickup, duty or loot order calls off a walk to a car or a train for each listed agent on foot.
- The same five orders call off any fetch and the rest of a pick-up list, for every listed unit.

How the client turns input into commands (client-side, not sim rules):
- A plain tap or click on the ground, with no facing drag and no waypoint, first checks for a car under the pointer (enter), then a visible gang member or officer within 1.6 m (attack), then guns lying at that spot (opens the pick-up list); otherwise it is a move.
- With a location order armed, the tap gives that duty instead (section 2.10).
- "Follow" (L, or tapping Space) is a camera function only: there is no follow order in the simulation.
- There is no lookout duty for agents. Lookouts are gang members posted on roofs (chapter 4). The only agent duties are Fire here, Guard and Patrol; Hold is its own order.

Why: decisions.md, 2026-12-12 "TypeScript deterministic sim, separate from rendering": "commands in and state out. The client only reads state and issues commands", for replays, tests, desync checks and later online play.

Code: src/sim/commands.ts; src/sim/orders.ts (applyCommand, issue); src/sim/tick.ts (stepWorld); src/client/orders.ts (orderMove, makeCmd).

## 2.4 Move orders: formation, facing, waypoints, hold points, arriving together

A move order carries the agents, a target point, a formation, a spacing, an optional facing, and four flags: arrive together, queue (add as a waypoint), hold (make this point a hold point) and run (run this leg even if set to walk).

Walk or run (src/sim/movement.ts, setPace, hurry; src/sim/unit.ts, legSpeed):
- Each agent is set to run (the default) or walk; the pace order sets it for the agents named. A walking agent on its way changes pace at once (unless arriving together, which then paces it).
- Every leg of a route remembers whether it was ordered at a run. An agent set to walk walks its legs at 1.4 m/s or its top speed if lower (section 2.2), and runs at top speed the legs ordered at a run; set to run, it runs every leg. Its pace changes as it starts each leg.
- The hurry order (a double-click, chapter 7) marks the last leg of each named agent's route as run, so the leg just ordered, a plain move or a waypoint, is run. Agents arriving together get a new shared target time worked out at the new pace.
- Only move orders and plant orders (and walking back after planting) go at the walk or run setting. Running clear of a frag, dashing for cover, chasing and closing in on a target are always run, and fresh orders from the game (an alert, a new stance) don't speed up a walking agent.

Riders first: any listed agent riding a car makes its car drive there (once per car); any listed train rider rides on and gets off at the station nearest the point. Only agents on foot take part in the rest. See chapter 6.

Planning the slots (also used by the client to draw the exact preview):
1. Dead or missing agents are dropped.
2. Each agent's starting point is where it stands, or, for a queued waypoint, the goal it is already walking to.
3. If the target point is inside a blocked tile (on the level the point is on), the order centre moves to the centre of the nearest walkable tile.
4. Facing: the facing given with the order if there is one; otherwise the direction from the agents' average starting point to the centre. If that average is within 0.5 m of the centre, the first agent's current facing is kept (**hard-coded** `FACING_MIN` (src/sim/movement.ts, planMove): an engine tolerance, too close to tell a direction).
5. One agent goes straight to the centre. Two or more get formation slots (below), rotated to the facing.
6. Slots are made legal against the map (below).
7. Agents are matched to slots so the total straight-line distance is as small as possible (optimal assignment), so paths rarely cross.

Formations, with spacing s (offsets are sideways and forward; the forward offsets are then shifted so their average is zero, which puts the order point at the middle of the formation):
- Line: side by side, s apart, all level.
- Column: one behind another, s apart.
- Wedge: the first slot at the front point; the rest alternate left and right, each pair one rank further back: rank n stands n x s to the side and 0.8 x n x s behind.
- Box: as many columns as the smallest whole number whose square covers the count; rows s apart; a short last row is centred.
- Spread: side by side 2 x s apart, alternately half a spacing forward and back.

Making slots legal (src/sim/formation.ts, legalizeSlots; search size **hard-coded** `SLOT_SEARCH` (src/sim/formation.ts): an engine work budget; separation **fixed** `FORMATION.slotGap`, `FORMATION.slotGapPct` (themes/starter/content/movement.ts)):
- The search area is the set of walkable tiles reached from the centre by a breadth-first walk on four-way steps, up to max(64, 40 x number of slots) tiles.
- Minimum separation between slots is max(0.85 m, 0.8 x spacing) for agents (twice the widest unit radius plus 0.15 m; agents are 0.35 m in radius, **fixed** `AGENT_RADIUS`, themes/starter/content/movement.ts).
- Pass 1 keeps an ideal slot if its tile is walkable, was reached by the walk, a body of the unit's width can slide in a straight line from the centre to it, and it keeps the minimum separation from slots already kept.
- Pass 2 moves every other slot to the nearest reached tile centre that keeps the separation; failing that, to the nearest one not on top of another slot; failing that, to the centre tile.

Client choices that feed the order (all client-side):
- Formation: wedge by default; Z X C V B pick line, wedge, column, box, spread.
- Spacing: 1, 1.5 or 2.2 m, default 1.5 m, G cycles (**fixed** `FORMATION.spacings` (themes/starter/content/movement.ts)).
- A facing drag longer than 2.5 m with two or more agents selected also sets the spacing, so the formation's frontage is twice the drag, clamped to 0.7 to 6 m (**fixed** `FORMATION.dragFrom`, `FORMATION.dragMin`, `FORMATION.dragMax` (themes/starter/content/movement.ts), used by spacingForDrag in src/client/pointerInput.ts).
- Arrive together is on by default; T toggles it.
- Walk or run: the Running/Walking button or Shift+K switches the selected agents (all walking: all run; otherwise all walk). A second move order within 0.4 s and 1.5 m of the last (a double-click or double tap) is not a new order but the hurry order (**hard-coded** `DOUBLE_MS`, `DOUBLE_M` (src/client/orders.ts): input handling, engine).

What a move does to each agent on foot:
- Clears any arrive-together group, goes back to its walk or run pace (full speed when set to run), stops any chase, clears the attack pace cap, clears any attack order (focus) and any location order.
- Sets the agent's post to its slot (section 2.17). This happens even when no route can be found.
- Facing on arrival: the order's facing (given or worked out), applied when the route finishes.
- A plain move replaces the route. It also ends a wait at a hold point; it does not end a Hold (section 2.7).
- A queued move (Shift, or the Route button on touch) adds a leg from the agent's current goal to its new slot, if the agent is already walking a route. If that leg cannot be found, the existing route is kept. If the agent is standing still, a queued move is planned as a fresh route but does not end a wait at a hold point.
- All legs live in one path, so agents walk through waypoints without stopping.
- With the hold flag, the leg's end is a hold point: on reaching it the agent stops and waits until released (section 2.7).

Arrive together (when two or more agents got a route):
- The target time is when the longest remaining route would finish at that agent's pace for its current leg (top speed, or its walk when set to walk; at least 1 tick from now), plus the time the speed ramp costs it (section 2.5). All of them share it.
- Every tick, each agent in the group that is walking and not held sets its speed to the remaining distance divided by the ticks left, between 0.8 m/s (40 mm per tick, **fixed** `ARRIVE_MIN_PACE` (themes/starter/content/movement.ts)) and its pace for the leg. Once the target tick is reached, or passed, it goes at that pace.
- The target time never moves, so pushes and detours correct themselves and nobody waits for a slower unit behind.

Why: decisions.md, 2026-12-12 "Formation slots": "orders against walls must not send agents into buildings or around the block". 2026-12-12 "Arrive together by target tick": "Earlier versions (static speed, closed-loop group ETA) arrived 18 ticks apart or deadlocked." 2026-12-12 "Waypoint routes as one concatenated path": units pass through waypoints without stopping and pacing covers the whole route. 2026-12-13 "Formation width from the facing drag". 2026-12-15 "Walk or run": Chris, "when setting waypoints, I think double-clicking should indicate that they should run or sprint to that location. I think it'd also be good to have a button or something on an agent and or a squad to indicate whether they should be walking or running."

Code: src/sim/movement.ts (planMove, applyMove, appendLeg, remaining, paceToArriveTogether, setPace, hurry); src/sim/unit.ts (legSpeed, AGENT_WALK); src/sim/formation.ts (slotOffsets, placeSlots, legalizeSlots); src/sim/assign.ts (hungarian); src/sim/riding.ts (driveCars); src/client/orders.ts (makeCmd, orderMove, togglePace); src/client/pointerInput.ts (spacingForDrag).

## 2.5 Finding the way and walking

Routes (every route an agent takes, whether from an order or its own decision):
1. The start is the agent's tile (or the nearest walkable tile on its level if it stands in a blocked one).
2. The goal is on the level of the goal point (a roof or raised walkway if the point is on one, else the ground). A goal inside a blocked tile moves to the centre of the nearest walkable tile.
3. A* search on the 1 m tile grid, eight directions, straight steps cost 10 and diagonal steps 14, with no cutting across the corner of a blocked tile. Ties break on the estimate to the goal and then on tile index, so every runtime finds the same route.
4. Roofs are a second plane. A stair landing links the ground and its roof at a cost of 40, the same as about 4 m of walking (**fixed** `CLIMB`, themes/starter/content/movement.ts). A ladder or fire escape adds the distance an agent at full run covers in the time the climb takes: climb ticks x 220 mm / 100, rounded down (`AGENT_SPEED`; a 6 m ladder adds 264, about 26 m), so routes prefer a flight when one is near. Roof tiles only connect to tiles of the same roof, and only where the floor changes by at most a step (0.8 m, `STAIRS.step`; chapter 1, Walkable roofs, stairs and levels), so a route up a stair flight goes tread by tread.
5. Path budget: the search gives up after expanding 40,000 tiles for agents, gangs and police (4,000 for civilians) (**hard-coded** `PATH_BUDGET` (src/sim/movement.ts, routeUnit and appendLeg): an engine work budget). A search that gives up, or finds no way, leaves the agent standing with no route.
6. The tile route is smoothed into waypoints: from each point the walker skips ahead to the furthest later point it can reach in a straight line with a body 0.33 m in radius (its radius less 20 mm). A route that changes level is smoothed one level at a time with a waypoint on each stair landing. The last waypoint is the exact goal point.

The per-tick route budget limits only civilians (3 wander routes, plus 6 for reactions, per tick; **hard-coded** `CIV_PATHS_PER_TICK`, `REACT_PATHS_PER_TICK` (src/sim/tick.ts): engine work budgets). Agent routes are never put off, but they count against that budget, so many agent routes in one tick leave fewer for civilians that tick.

Walking, each tick (agents who are not held, not riding and alive):
- The agent moves up to its moving speed in millimetres along its waypoints and can pass several in one tick. The moving speed eases toward its current speed rather than jumping to it (Speeding up and slowing down, below).
- On reaching the end of a leg marked as a hold point it stops there and waits (section 2.7).
- Corners are rounded, not pivoted on (everyone on foot, not only agents). Instead of walking to a waypoint and turning there, a walker curves from one stretch onto the next along the arc of a circle that meets the stretch in and the stretch out at the same distance either side of the corner:
  - That distance is the ground covered in `TURNS.lookAhead` ticks at the walker's current speed (12 ticks, 0.6 s: 1.95 m running at 4.4 m/s, 0.84 m walking at 1.4 m/s), at most `TURNS.max` (1.95 m) and at most half of either stretch, so two curves never overlap. **Tunable** Tuning > Everyone > Movement, and the same values are the animation lab's Corners sliders (chapter 7), so the lab's turns and the game's are one rule.
  - It is the full distance for a turn of a right angle or less. Past a right angle it shrinks by `TURNS.shrink` (70%) times how far past: the distance times (1 + 0.7 × the cosine of the turn), so a 135° turn keeps half of it. A slight bend makes a wide, gentle curve, a sharp one a tight curve.
  - A turn sharper than `TURNS.pivotOver` (140°) is not rounded at all: the walker goes out to the waypoint and turns there, as a person turns on the spot to double back. The sim works the cosine of that angle with whole numbers (Bhaskara I's approximation, within 0.2%), as it bans the floating-point trig functions.
  - Why (2026-12-16): Chris, "the lab turns, those need to be as part of the gameplay ... There shouldn't be any gap." The values are his lab tuning; before this the game used 4 ticks and 0.9 m, tighter than the lab showed.
  - No curve where the corner is a hold point or the last point of the route (it must stop there), off the ground (roofs, walkways, stair landings, a building's stair treads and the tiles under a walkway, where waypoints change level), or after a walker has made no progress for 10 ticks (0.5 s; stuck walkers, below, then walk straight at the corner).
  - No curve that would bring a body 0.33 m in radius (the route's own clearance) against a blocked tile: if the middle of the curve has no room, the walker goes to the corner as before; if any later step would, it walks the rest of the way straight.
  - A walker pushed more than 0.25 m off the curve (by someone in the way) walks straight for that step and picks the curve up again once back near it.
- A corner that isn't rounded (off the ground, as above: on a stair, a landing, a roof or a walkway, or where the next stretch is), turning less than `TURNS.pivotOver`, is taken no faster than turns the walker's velocity by `TURNS.cornerSwing` (125 mm a tick, 2.5 m/s): at most 2.5 m/s ÷ (2 × sin(half the turn)), so a right angle at 1.8 m/s, a 130° turn at about a walking pace (1.4 m/s), a 30° bend at 4.8 m/s (no slowing). The walker starts slowing in time to be at that speed on the corner, exactly as for a stop (below), and speeds up again after it. Corners with a stretch under `TURN_STRETCH` either side (the route finder's own zigzags) don't count. Whole-number maths: sin(half the turn) is the square root of (1 − cos turn) ÷ 2. **Tunable** in themes/starter/content/movement.ts. Why (2026-12-19): in Chris's recording a runner took a 127° corner at the foot of a wall stair at 3.7 m/s, which no body can; the drawn figure's feet and hips were thrown about. A building's stair treads counted as plain street until then, so a route turning where a flight wraps round a building's corner was rounded across the building's roof. Rounded corners on the street are still taken at full speed.
- Stairs are taken no faster than 1.5 m/s up and 2 m/s down (`STAIR_PACE.up` 75 and `.down` 100 mm a tick), whatever the move's pace: a walk (1.4 m/s) is unchanged, a run slows. A stair is any floor that climbs or drops more than 40% over the metre ahead (`STAIR_PACE.grade`, `.look`), measured on the level the walker is on (the ground's own height, or a roof's, walkway's or building stair's floor), so the game's public stairs (60%) and a building's treads count and the raised quarter's road ramps (29%) do not. The walker looks along its route a quarter metre at a time (`.step`) as far as it would take to stop, and slows in time to be at stair pace half a metre before such a stretch starts (`.lead`, so its steps have shortened by the first tread), as for a corner, then speeds up again as usual after it (src/sim/movement.ts, stairCap). The animation lab's walkers keep to the same rule. **Tunable** in themes/starter/content/movement.ts. Why (2026-12-20): asked whether stair climbing should be capped at 1.5 m/s up and 2 m/s down or stay at full run speed, Chris: "Capped". Until then (2026-12-18, Chris then: "Stairs should be traveled at whatever the setting is") a run took the stairs at 4.4 m/s, two half treads a step.
- Facing turns half way each tick: the new facing is the average of the old facing and the direction just moved.

About-turns (everyone on foot; **tunable** Tuning > Everyone > Movement; src/sim/movement.ts, turnRound, sharpCornerAt):
- A sharp corner is a waypoint on the route, not its last point and not a hold point, where the route turns further than `TURNS.pivotOver` (140°), both stretches either side are at least 0.5 m long (**fixed** `TURN_STRETCH` (themes/starter/content/movement.ts); shorter zigzags are the route finder's own and are walked through), and the walker is on the ground. A walker slows to stop on such a corner exactly as at the end of a route (Speeding up and slowing down, below), and on reaching it stands to turn: `TURNS.pivotTicks` ticks (15, 0.75 s) if it was going faster than `TURNS.pivotAbove` (2.5 m/s) when it got there, a runner's pivot; `TURNS.stepRoundTicks` ticks (18, 0.9 s) if slower, a walker stepping round. Its facing swings from the way in to the way out over those ticks (with a sideways part, so it turns one way round rather than flipping). Then it sets off along the next stretch from standing, speeding up as usual.
- A new route (a new order, a regroup, a chase) whose way 1.5 m ahead (**fixed** `TURN_LOOK` (themes/starter/content/movement.ts)) is more than `TURNS.pivotOver` from the way the walker was moving, while it is moving, is an about-turn too. Checked once, on the new route's first step. The walker brakes at the slow-down rate (`SPEED_RAMP.slowDown`), carried on the way it was going (a run takes about 0.9 m to stop at the defaults), as long as that ground is open and on the ground level; if not, it stops at once. Once stopped it stands to turn as above (the time chosen by the speed it had when the order came), then sets off.
- While braking or turning it makes no progress toward its route, which does not count toward being stuck.
- The drawn figures pivot or step round in time with this (chapter 7, Animated figures in play).
- Why (2026-12-16): Chris, "the lab turns, those need to be as part of the gameplay ... There shouldn't be any gap"; then picked about-turns in play. The times are the lab's: Shuttle run Pivot above and Pivot time, and the stop turn's three 0.3 s steps.
- Not modelled: arrive-together pacing (section 2.6) does not count time spent turning, so a squad with an about-turn on its way arrives slightly apart, nor time lost slowing for stairs; the game's speed-up stays `SPEED_RAMP.speedUp` (the lab's shuttle launches harder); no about-turn off the ground (roofs, walkways, stairs), where the walker turns on the spot as before.

- The agent's level follows the tile it stands on (roof, ground, raised walkway, stair landing). Civilians stay on the ground whatever tile they cross: their routes never climb.

Speeding up and slowing down (everyone on foot: agents, gang members, officers, civilians; **tunable** Tuning > Everyone > Movement):
- Each person has a moving speed (`nowSpeed`) as well as the speed it is meant to go at. It is 0 whenever the person is not walking a route, is held, or is dead.
- Each tick it rises by at most a full run (4.4 m/s, 220 mm per tick) divided by 20 ticks (**tunable** `SPEED_RAMP.speedUp`, "Standing to a full run in", 1 s): 11 mm per tick, so standing to a full run takes 1 s and to a walk (1.4 m/s) about 0.3 s.
- It falls by at most a full run divided by 8 ticks (**tunable** `SPEED_RAMP.slowDown`, "Full run to standing in", 0.4 s): 28 mm per tick.
- Slowing down starts in time to stop on the spot: at the end of the route, at a hold point on it (section 2.7), or at a sharp corner (About-turns, above). The speed is capped so that, slowing by the step above every tick, the person covers exactly the ground left, and the last step in is no faster than one slow-down step. A corner that isn't rounded caps it too, at the square root of (its corner speed² + 2 × the slow-down step × the ground to it). Ordinary waypoints and rounded corners do not slow anyone.
- Either value set to 0 makes that change instant (the old behaviour).
- The drawn people blend their walk into their run as the speed rises, from the animation lab's Walk speed (all walk) to its Run speed (all run), on the lab's own S-curve blend, so there is no sudden change of gait, and quicken their steps to keep up as they speed up (chapter 7, Animated figures in play).
- Arriving together (section 2.4) allows for it: each agent's time to arrive counts the time lost speeding up from the speed it is moving at now (the difference in speed squared, divided by twice the speed-up step times the pace) and slowing down at the end (the pace divided by twice the slow-down step), plus 1 tick; and while pacing itself every tick, an agent leaves its own braking time (its speed divided by twice the slow-down step) out of the time left, so the faster ones don't come in last. Without the ramp none of this is added.

Why (decisions.md, 2026-12-16 "Speed ramps for people"): Chris asked for "a ramp up and ramp down from stop to walking and walking to running. Pretty much with everything, I don't want to have any actions that are just instantaneous changes in a vector", and on 2026-12-16, "yes, I'd like to work on the speed ramps as well." People used to set off at full speed and stop dead. Cars already sped up and braked (chapter 6).

Code: src/sim/movement.ts rampSpeed, groundToStop, moveUnit; themes/starter/content/movement.ts SPEED_RAMP.

After everyone has moved:
- People push apart. Any two living people on foot on the same level who overlap are pushed apart along the line between them. Who gives way more: someone standing still counts double, a civilian triple, so idle people and civilians step aside for those walking. Two people on exactly the same spot are nudged apart in a direction worked out from their ids.
- Anyone overlapping a blocked tile on its level is pushed out, in two passes.

Stuck walkers (**hard-coded** `STUCK` (src/sim/movement.ts, checkProgress): engine, it keeps walkers from jamming):
- Progress means getting more than 30 mm closer to the next waypoint than ever before on this stretch. Each tick without it counts up.
- More than 15 ticks (0.75 s) without progress within 0.7 m of the final goal: the route counts as finished (crowded at the destination).
- More than 15 ticks without progress within 0.9 m of the end of an intermediate leg: skip on to the next leg. If that leg was a hold point, wait there as if it had been reached.
- More than 30 ticks (1.5 s) without progress: plan again to the current leg's end, keeping later legs. After 4 such re-plans the route is given up where the agent stands.

Finishing a route: if the last leg was a hold point the agent waits there; it stops, its speed goes back to top speed, it leaves any arrive-together group, and it turns to the order's facing if one was set.

Why: decisions.md, 2026-12-15 "Rounded corners": Chris, "Right now they just abruptly pivot and change, go in another direction... sharp corners should be rounded out a little bit." 2026-12-12 "Grid A* now, navmesh later if needed": an 8-way grid with octile A* and smoothing "is enough for a 128 m city block and is easy to make deterministic". 2026-12-12 "Waypoint routes": a stuck unit re-routes to its current leg and keeps the rest; a unit crowded at an intermediate waypoint skips on.

Code: themes/starter/content/movement.ts (TURNS); src/sim/movement.ts (routeUnit, appendLeg, rerouteKeepingLegs, moveUnit, turnReach, cornerArc, roundCorner, cornerSpeedAt, cornerCap, routeAhead, plainGround, updateLayer, separate, pushOutOfWalls, checkProgress, skipCrowdedWaypoint, finishRoute); src/sim/path.ts (findPath, smoothPath, pathLength); src/sim/tick.ts (stepWorld).

## 2.5a Looking while walking

A unit's head and chest turn on their own as it walks, and so does the gun it carries with nothing to shoot at: the gun stays pointed where the unit looks (chapter 3, Bringing a gun to bear), so a gun trained round a corner is already most of the way onto anyone waiting there. What a unit notices is its view cone round where it looks (chapter 1, The view cone; 2026-12-22), so the scan and a look round a corner also decide what it sees first, as well as where the gun points and how the figure and the agent's view look. Why (2026-12-22): Chris, "depending on like the aggressiveness of the mode, seeing them just while just walking or moving, actively scanning a little bit, like looking left and right just a tiny little bit slowly, but also when it comes to approaching corners ... to not just walk out straight and then pivot, but to at least turn the upper body and especially the head, but also training the gun towards the direction of the turn being made, so that there's faster visibility of threats, but also the gun is trained in the direction of a potential threat that's not seen yet."

Each tick after everyone has moved (src/sim/look.ts, lookStep), for each living unit:
- How wary it is comes from the game mode: in real time, an agent scans its stance's `scan` degrees each side (section 2.8), an alerted gang member or officer 12 (**fixed** `LOOK.wary`, themes/starter/content/movement.ts), anyone else has no look of its own and looks the way it faces; in turn play the squad and the gangs scan `LOOK.wary` (src/modes/turns/rules/README.md).
- With a living target it looks at it.
- Walking a route: every 4 ticks (**fixed** `LOOK.every`, spread by id) it finds the first point of its route within 8 m (**fixed** `LOOK.ahead`), sampled a tile apart, that it cannot see from where it stands (walls and raised ground block, as for sight; smoke and people don't). If there is one ahead of it (in front of its shoulders), it looks toward it: round the blind corner it is coming to, further round as it gets closer, but never more than 60° off the way it is going (**fixed** `LOOK.most`; the most the chest twists off the hips, `AIM.twistFree`); past that, 60° that side. With nothing hidden ahead it scans: a slow sweep from one side to the other and back over 80 ticks (4 s, **fixed** `LOOK.period`), each unit at its own point in the sweep.
- Standing, riding, or with no look of its own: the way it faces.
- The look turns toward where it wants to be at 240° a second (**fixed** `LOOK.turn`).

The figure's chest turns to the look (the gun at a low ready with it), never more than `AIM.twistFree` off the hips; with the gun up the chest follows the gun as before. The agent view (7.14a) looks along it.

Code: themes/starter/content/movement.ts (LOOK); src/sim/look.ts (lookStep, hiddenAhead); src/sim/fighting.ts (carryStep); src/modes/realtime/sim/step.ts (realtimeWariness); src/modes/turns/sim/turns.ts (turnWariness); src/client/view/liveFigures.ts (lookDir).

## 2.6 Stop

For each listed agent:
- Calls off a walk to a car or a train.
- Riding a car: the car's route is cleared (chapter 6); nothing else changes.
- On foot: the route, waypoints, arrive-together group, attack pace cap and location order are cleared, the goal and goal facing are reset, and the agent's post becomes where it stands.
- On foot, every standing order ends too: the attack order (focus and any chase after the target) and the fetch and the rest of the pick-up list. A stopped agent stays stopped; before 2026-12-15 it set off after its target again within 1 s, or on to the next gun on its list (decisions.md, 2026-12-15 "Clean-up of open points").

What Stop does not touch:
- Hold. A held agent stays held.
- The current target. With a shot it still fires from where it stands, as any idle agent would in its stance.

Code: src/sim/orders.ts (applyCommand, case 'stop'); src/sim/loadout.ts (pickups).

## 2.7 Hold and hold points

Hold on: each listed living agent is held (state 1). Hold off (Release): each listed agent that is held, either by Hold or by waiting at a hold point (state 2), is let go and its stuck counters are reset.

While held, an agent:
- does nothing on its own (its decisions, section 2.13, are skipped);
- does not walk and is not checked for being stuck, but keeps its route, and can be given new routes, waypoints and orders, which it starts on once released;
- is left out of arrive-together pacing;
- still shoots at whatever it can hit from where it stands, and turns to face what it shoots (chapter 3);
- if it has no route waiting, still turns toward enemy gunfire it hears (section 2.16), but does not go to look.

Hold points: a move with the hold flag marks its point as a hold point. On reaching it (or getting within 0.9 m while crowded) the agent waits there in state 2 until released, then carries on along the rest of its route. A hold point at the end of a route holds back any waypoint queued after arrival. One Release moves an agent on only as far as its next hold point.

Release and arrive together: agents released together who share an arrive-together group get a new target time from the release tick, worked out the same way as for a fresh order.

Client: Hold and Release are one button (Shift+H). With nobody selected, Release lets go of every held agent. A hold point is armed with the ⏸ pt button or Ctrl+Shift+click.

Why: decisions.md, 2026-12-13 "Hold instead of planning while paused": "with online play in mind, planning happens under a hold, not a pause." Hold stops movement and autonomous route changes but not firing.

Code: src/sim/orders.ts (applyHold); src/sim/movement.ts (moveUnit, holdLegAt, checkProgress, finishRoute, paceToArriveTogether); src/sim/squad.ts (agentThink); src/client/orders.ts (toggleHold, armHoldPoint).

## 2.8 Stances

A stance order sets the stance of every listed agent (other kinds are ignored, as is an unknown stance number). A nerve order sets the nerve of every listed agent (other kinds are ignored); nerve is a separate setting from the stance: how much risk the agent takes (how easily it is pinned, how often it looks out from cover, whether it takes cover at all; chapter 3, Nerve). Setting a stance recomputes top speed (section 2.2); an agent not in an arrive-together group also takes that as its current speed. The K key cycles Covert, Engage, Pursue, Subdue; with nobody selected it only changes the button.

| Field | What it does | Covert | Engage | Pursue | Subdue | Marking |
|---|---|---|---|---|---|---|
| speed | movement speed, % of full | 70 % | 100 % | 100 % | 100 % | **tunable** `stance.<id>.speed`, Tuning > Agents > Stances > "(Stance): speed" |
| noticed | how far enemies notice the agent, % of their range (chapters 4, 5) | 45 % | 100 % | 125 % | 100 % | **tunable** `stance.<id>.noticed`, Tuning > Agents > Stances > "(Stance): noticed from" |
| fireAtWill | fires at enemies on its own; false holds fire even when shot at | no | yes | yes | no | **fixed** `STANCES.fireAtWill` (themes/starter/content/combat.ts) |
| chase | goes after enemies: closes on gang members the squad sees when idle, and bounds toward a target beyond its gun's best range | no | no | yes | no (the lasso does its chasing) | **fixed** `STANCES.chase` |
| seekCover | in a fight, steps into nearby cover when standing in the open | no | yes | yes | no | **fixed** `STANCES.seekCover` |
| leash | how far from its post the agent may move on its own, for cover or a shot; 0 is no limit | none (never moves on its own) | 5 m | none | none (moves only after someone with the lasso) | **tunable** `stance.<id>.leash` for Engage and Pursue, Tuning > Agents > Stances > "(Stance): strays from its spot"; Covert's is 0 and not in Tuning |
| runOver | who a driver in this stance runs over (chapter 6) | 0 | 1 | 2 | 1 | **tunable** `stance.<id>.runOver`, Tuning > Agents > Stances > "(Stance): runs people over" |
| carry | how the gun is carried at rest, and so how long before a first shot (chapter 3, Bringing a gun to bear) | put away | low ready | up | low ready | **fixed** `STANCES.carry` (themes/starter/content/combat.ts) |
| scan | how far it scans each side of the way it walks, degrees (section 2.5a) | 6° | 14° | 20° | 14° | **fixed** `STANCES.scan` (themes/starter/content/combat.ts) |

What each stance does in practice:
- Covert never picks a target on its own, even when shot at. It fires only at an attack order's target, at anything in a Fire here zone, or, on Guard, at enemies inside the guarded ring (sections 2.9, 2.10). It never takes cover, never helps a squadmate, never closes in, and does not turn to gunfire. It still walks back to its post once things are calm (section 2.17).
- Engage fires at will. On its own it moves only within its leash of its post: into cover when it has a target or has just been hit, and to a spot with a shot when helping a squadmate (sections 2.14, 2.15). With no such spot it stays put.
- Subdue (2026-12-22) holds its fire as Covert does (only an attack order's target, a Fire here zone or a guarded ring make it fire), and goes after enemies with the shock lasso instead: holding no one and with a lasso left, every half second (**fixed** `LASSO.look`, 10 ticks, spread by id) it picks the nearest gang member (the one a mission wants alive included), or an officer it would fight, within 15 m (**fixed** `LASSO.seek`) with a clear line on its level, alive, on foot and not caught, that no other agent is already after, and goes after them (chapter 3, The shock lasso). Why: Chris, "The shot lasso should also have a button that can be used to engage it. I would argue it belongs under the engage button. So there's covert, engage, pursue, and subdue."
- Pursue fires at will and has no leash. When idle it closes on the nearest gang member the squad can see; with a target beyond its gun's best range it bounds forward from cover to cover; it goes to look at enemy gunfire it hears; it helps squadmates by walking straight at their enemy.

Covert has no leash: it neither seeks cover nor helps, the only two uses of a leash, so it acts like any civilian and Tuning offers no Covert leash. Why (2026-12-16): Chris, "I'd argue that covert agents shouldn't act like anything other than any other civilian."

Why: decisions.md, 2026-12-14 "Covert, Engage, Pursue; agents go back to their post": "Chris: under fire, Ready agents chased and strayed far from where he had put them." The leash comment in combat.ts: "Keeps an agent near where the player put it (Chris, 2026-12-14: agents under fire strayed far from where he had placed them)". fighting.ts: "covert: hold fire even when shot at (Chris, 2026-12-14: a covert agent never answers fire or breaks cover on its own), except at enemies inside an area you were told to guard". The stance replaced the 2026-12-12 Covert/Ready/Aggressive set.

Code: themes/starter/content/combat.ts (STANCES, DEFAULT_STANCE); src/sim/loadout.ts (setStance); src/sim/orders.ts (case 'stance'); src/sim/fighting.ts (pickTarget); src/sim/squad.ts (agentThink, assistThink); src/client/orders.ts (setStance).

## 2.9 Attack order

The target must exist, be alive, and be a gang member or an officer; otherwise the order does nothing. For each listed living agent:
1. Its focus and current target become the enemy, and any location order and route legs are cleared.
2. Pace cap: if more than one agent was ordered, each one's chase speed is capped at the top speed of the slowest living listed agent, so a fast agent does not arrive alone. The cap stays until the target is dead or gone, or a move, Stop, location order or car or train order clears it, so it never slows later moves such as walking back to the post (decisions.md, 2026-12-15 "Clean-up of open points"). With one agent there is no cap.
3. If it can already hit the target (in range of its longest-reaching gun, with a clear line of fire) it stops where it is; otherwise it sets off toward the target.

The attack order does not change the agent's post, so once the target is down the agent walks back (section 2.17). It does not end a Hold: a held agent keeps the order but does not move until released.

While the focus lasts (each tick, section 2.13 step 6):
- Target dead or gone: the focus and the pace cap end; a chase in progress stops.
- Can hit it, Engage or Pursue at nerve 80 or more, more than 4 m off: it charges, running at the target and firing as it goes (section 2.14, chapter 3 Nerve).
- Can hit it otherwise: if stepping into cover, it finishes that step. Otherwise any chase stops, and when standing still in a stance that seeks cover (Engage, Pursue) and not charging, it looks for cover with a shot at the target, with no leash.
- Cannot hit it: once a second (on its own staggered tick), if standing still or already chasing, it re-plans a route to where the target now is.
- An attack order makes its target an enemy for this agent even when it otherwise would not be (an officer while the agent is not wanted), and Covert agents fire at it, and only at it: while they can't hit it they hold fire at everyone else (chapter 3, Choosing a target).

Why: decisions.md, 2026-12-13 "Agent builds and loadouts": "Group attack orders cap each agent's chase speed at the slowest member's (Unit `pace`). Without it the scout ran ahead and was the first agent down in 19 of 30 bot missions." 2026-12-12 "Target choice": "An attack order overrides the score."

Code: src/sim/orders.ts (case 'attack'); src/sim/squad.ts (agentThink); src/sim/gangs.ts (chasePoint); src/sim/lineOfFire.ts (canHit); src/sim/fighting.ts (pickTarget).

## 2.10 Location orders: Fire here, Guard, Patrol

A duty order gives each listed living agent one of three location orders, with a point and a radius. For each agent it clears the attack focus, any fetch, the pace cap, route legs and any chase, and sets the patrol clock back. An unknown duty number clears the duty instead. Radius:
- The command's radius, if it gives one.
- Otherwise the content default: Fire here 3 m (**tunable** `DUTY.fireRadius`, Tuning > Agents > Location orders > "Fire here: zone on a tap"), Guard 10 m (**tunable** `DUTY.guardRadius`, "Guard: ring on a tap"), Patrol 10 m (**tunable** `DUTY.patrolRadius`, "Patrol: ring on a tap").
- The client always sends a radius: a press and drag sets 2 to 40 m (**fixed** `DUTY_MIN_R`, `DUTY_MAX_R` (themes/starter/content/combat.ts)), and a plain tap sends those three tunables as they stand when tapped (src/client/orders.ts, dutyDefaultR).

A location order ends on any move, Stop, attack, pick-up, pick-up list, car or train order, or a new location order. While an agent has one, it decides nothing else on its own: no cover seeking, no helping squadmates, no closing in, no walking back to its post (section 2.13).

Fire here:
- On giving: each agent stops where it stands. The client aims at an enemy's position if the tap lands within 1.6 m of a visible gang member or officer.
- Target: the nearest living gang member or officer inside the zone that the agent could shoot now (in range of its longest gun with a clear line of fire), alerted or not, enemy or not, whatever the stance. Failing that, in Engage or Pursue only, the nearest enemy shooting at the agent that it could shoot. Failing that, no target, and the agent fires at the spot itself (chapter 3 has the shot rules: rounds land within 1.5 m of the spot, **tunable** `DUTY.splash`, and rattle and alert people near where they land).
- Movement: the agent stays put while it can shoot its target or the spot itself (the spot is in reach of a carried gun with a clear line). Otherwise, once a second while standing still, it walks toward the spot, and stops as soon as it can shoot.

Guard:
- On giving: the first agent's post is the walkable tile at the point; each other agent's is one of eight points 1.6 m round it, an eighth of a turn apart (**fixed** `DUTY_RING` (themes/starter/content/combat.ts); the eight directions are RING in src/sim/orders.ts), taken in turn; a ninth agent and later reuse the same eight points. Each point is the centre of the nearest walkable ground tile. Each agent walks to its own point.
- Each agent's guarded ring is centred on its own guard point, not on the tapped spot, with the order's radius.
- Fighting: if the agent has a living target it can shoot, it stays (stopping a chase) and fights.
- Twice a second (staggered): if it is within the radius plus 4 m (**tunable** `DUTY.leash`, Tuning > Agents > Location orders > "Guard: follows past the ring") of its guard point, it goes after the nearest living enemy inside its ring that it has a clear sight line to. Further out than that it looks for nobody.
- With nobody to go after: if more than 1.5 m from its guard point (**fixed** `DUTY_REACH.home` (themes/starter/content/combat.ts)) and standing still or chasing, it walks back.
- Stance: Engage and Pursue guards shoot at enemies anywhere in range; a Covert guard shoots only at enemies inside its ring. Guards of every stance chase only enemies inside the ring.

Patrol:
- On giving: eight ring points at the order's radius round the point, an eighth of a turn apart, each moved to the centre of the nearest walkable ground tile and kept on the map. The agents start spread out: agent i of n starts at point (8 x i / n), rounded down.
- Fighting: while the agent has a target, it stops and fights, and the patrol clock is set to now.
- Walking on: 3 s after the last fight (**tunable** `DUTY.resume`, Tuning > Agents > Location orders > "Patrol: walks on after"), checked four times a second (staggered), if standing still: if within 2.5 m of the current point (**fixed** `DUTY_REACH.point` (themes/starter/content/combat.ts)), or the last try to walk there found no route, it moves on to the next point; then it walks to its current point.
- A Covert patrol never has a target (Covert picks none on a patrol), so it never stops to fight and never fires.

Why: decisions.md, 2026-12-13 "Time to think, see-through buildings, location orders": location orders as a sim duty, cleared by any move, stop, attack or pickup order; Fire here "targets any hostile or officer in the zone in line of fire, alerted or not, whatever the stance"; Guard "chases visible intruders inside the ring up to 4 m past it, then walks back"; Patrol uses "integer unit vectors, no trig". 2026-12-13 "Contact pause once per fight; drag sets order rings": the radius comes from the drag, 2 to 40 m, a plain tap 3 m or 10 m.

Code: src/sim/orders.ts (applyDuty, ringPoint, RING); src/sim/squad.ts (dutyThink, spotClear, canShoot); src/sim/mission.ts (inZone, zoneTarget); src/sim/fighting.ts (pickTarget, fireAtSpot); src/client/orders.ts (armDuty, giveDuty).

## 2.11 Inventory, dropped guns and picking up

Dropped guns:
- Any unit that dies drops every gun it carried, each keeping the rounds left in it and remembering the body it fell from. The first lands where the body lies, the others 0.45 m off it, one along each direction of the two map axes (**fixed** `DROP_SPACING` (themes/starter/content/combat.ts)); a gun that would land in a blocked tile lands under the body.
- It also drops its kit: for each kind it has any of (frag grenades, smoke grenades, flashbangs, sticky bombs, charges, mines, in that order), one pile holding all of them, the next of the spots round the body after its guns (the four along the axes, then the four diagonals, 0.45 m out). Why (2026-12-20): Chris asked for "a pick-up list of what a fallen body carried"; the guns were already listed, the grenades and charges a body carried were lost with it.
- Guns and kit on the ground stay until picked up. Only agents pick them up.
- Drawing (src/client/view/drops.ts): a gun on the ground is drawn as the gun itself, the same stand-in shape the figures carry (src/client/animLab/labWeapons.ts), laid on its side in its weapon's colour (the weapons table), turning slowly (1.2 radians a second) and bobbing 5 cm. It is drawn about 0.7 m long, enlarged up to 3 times life but never shrunk (**fixed** `DROP_LOOK` (themes/starter/look/effects.ts), with the turning and bobbing), so a pistol shows at about 3 times life and a long rifle a little over life: a real-size pistol is a speck from the tactical camera. Why (decisions.md, 2026-12-15 "Dropped guns drawn as guns"): Chris, "Weapons or items that are dropped should keep the shape of what the actual item was instead of like the spinning box. It can just be a spinning weapon rotating on its side."

Who can take a gun (fixed rule): the agent has a free slot (fewer than 4 guns), does not already carry that kind, and the gun's weight fits in what is left of its capacity.

Who can take kit (fixed rule): an agent with room for that kind, carrying fewer than it sets out with (`GRENADE.agent`, `SMOKE.agent`, `FLASH.agent`, `STICKY.agent`, `CHARGE.agent`, `TRIP.agent`, themes/starter/content/combat.ts; KIT in src/sim/loadout.ts). Kit weighs nothing that counts. It takes as many as it has room for; the rest stay in the pile. Taking kit otherwise follows every rule below for a gun (reach, fetching, lists, orders).

Taking a gun: it goes into the agent's kit with its rounds; if the agent was unarmed it goes into its hand; the agent's top speed is recomputed for the new weight (section 2.2).

Each tick, after combat, for each living agent on foot, every gun within 1.2 m (**fixed** `PICKUP_REACH`, themes/starter/content/combat.ts) that it can take is picked up if it is the gun the agent was sent for, on its pick-up list, or auto pick-up is on (**setting** "Settings > Pick up guns by walking over them (off: only what you send agents for, next city)" (`settings.autoPickup`, default on); **world option** `opts.autoPickup`, sim default on). Walking over guns does not stop a move.

Fetching:
- When the agent picks up the gun it was sent for, it stops, its post becomes where it stands, and it goes on with its list.
- A fetch ends without the gun when the agent is no longer walking (it arrived and could not take it, found no route, or was stopped) or the gun has gone; the agent then goes on with its list.
- Going on with the list: the next gun is taken off the list; it is skipped if gone or the agent can no longer take it; it is picked up at once if within reach; otherwise the agent sets off for it.
- A fetch walk is not a chase, so a target in reach does not stop it.

Orders:
- Pickup: among the listed living agents who can take the gun, the one nearest to it fetches it.
- Pick-up list (loot): guns already gone are dropped from the list; the nearest listed living agent on foot to the first gun fetches it and keeps the rest as its list.
- Any later move, attack, pickup, duty or loot order calls off the fetch and the list. A train order does too. A car order (enter) calls off the fetch but leaves the rest of the list.
- Unclear from the code: the pickup order does not leave out agents riding a car or train; what happens when one is chosen is not handled. The client's pick-up list does leave riders out.
- Unclear from the code: an agent left with a list but no fetch (after an enter order) keeps that list indefinitely. Those guns still count as wanted (picked up on walking over them even with auto pick-up off), and the agent never walks back to its post while the list is not empty (section 2.17).

The client's pick-up list (client-side): tapping guns or the body they lie by lists every shown gun and pile of kit within 1.5 m of that body (or of the nearest gun); kit is listed by name and count ("Frag grenade x2") and drawn as a small can (grenades) or flat box (charges, mines) in the colour it has when thrown or set. The candidates are the selected agents on foot, or every agent on foot when none is selected. Tapping one gun, or Pick up all, shares the guns out, heaviest first, each to the candidate it suits best who still has room once earlier shares are counted. Suitability, in order of weight: the gun fills a range band the agent has nothing in (under 13 m, 13 to 25 m, over 25 m of range), then long guns to good shots and short guns to poor ones, then the lightest load share, then the nearer agent (**fixed** `LOOT_PICK` (themes/starter/content/combat.ts), used by suitability and rangeBand in src/client/lootPanel.ts). Kit goes to the candidate with the most room left for that kind once earlier shares are counted, the nearer on a tie. Each agent is sent its share as one pick-up list, in the order the guns are listed.

Choosing which carried gun to fire, reloading and topping up out of a fight are in chapter 3.

Why: decisions.md, 2026-12-12 "Loot and weapon choice": only agents pick up, automatically within 1.2 m or by a pickup order. 2026-12-13 "Pick-up list": "Any new order calls off the list. Walk-over pick-up stays on by default ... so existing play and tests are unchanged; the client setting turns it off for players who want to choose." 2026-12-14 "Dropped weapons show like bodies": "Only agents pick guns up, so a gun the squad saw is still there."

Code: src/sim/loadout.ts (dropWeapons, KIT, kitRoom, canTake, canCarry, takeDrop, pickups); src/sim/orders.ts (case 'pickup', applyLoot, fetchDrop, nextLoot); src/sim/fighting.ts (applyDamage); src/client/lootPanel.ts (lootAtSpot, planPickups, sendLooters).

## 2.12 Car and train orders

These are orders only here; riding, driving and shooting from a car or train are in chapter 6.
- Enter: the car must exist. Each listed living agent on foot is told to walk to it and climb in; its location order, attack focus, fetch, route legs and pace cap are cleared. The client sends this when agents are selected and a car is tapped.
- Board: the map must have a railway and the station must exist. Each listed living agent on foot heads for that station's platform to board the next train going the chosen way (with the street, against it, or either if none is given); its walk to a car, location order, focus, fetch, pick-up list, legs and pace cap are cleared.
- Exit: car riders get out beside the car and stop; each one's post becomes where it got out; an empty car parks where it stands. Train riders get off at the station the train stands at, or else the next one.
- Move with riders: the car drives, or the train rider gets off near the point (section 2.4).
- Stop with car riders: the car's route is cleared.
- While walking to a car or a station, an agent decides nothing else on its own (section 2.13, steps 3 and 4).

Code: src/sim/riding.ts (applyEnter, applyBoard, applyExit, driveCars, boardThink, railThink); src/sim/orders.ts (applyCommand).

## 2.13 What an agent decides each tick

Where it sits in the tick: scheduled commands are applied first; then civilians, police dispatch, gangs and police decide; then every living agent decides (this section); then arrive-together pacing, vehicles and trains; then everyone walks, pushes apart and is checked for being stuck; then combat (targets, shots, hearing gunfire); then pick-ups. So an agent decides using the target it was given in the previous tick's combat pass.

Several steps only run on the agent's own staggered slot: "once a second" means when (tick + agent id) is a multiple of 20, "twice a second" a multiple of 10, so agents do not all act on the same tick (**hard-coded** `ONCE_A_SECOND`, `TWICE_A_SECOND` (src/sim/unit.ts): engine work budgets).

Order of decisions for one agent; the first step that decides ends its turn:
1. Riding a car or train, or held (by Hold or at a hold point): nothing.
2. If it has never had a post, its post becomes where it stands (and it carries on).
3. Walking to a car: the car-boarding logic decides (chapter 6).
4. Heading for a train: the train-boarding logic decides (chapter 6).
5. A location order: Fire here, Guard or Patrol decides (section 2.10).
5a. A close fight: its current target is alive, is not its attack target, is within 4 m (**fixed** `THREAT.stand` 4000 mm, themes/starter/content/combat.ts) and it can hit it. A chase it set off on by itself (closing on its attack target, going to look, a rush, walking back to its post) stops there, and it decides nothing more this tick: it stands and has it out. A move the player ordered goes on. Skipped while its attack target is dead or gone, so step 6 clears the order first. Why: Chris, 2026-12-18: an agent and an enemy close by "were both running into each other and looked like they were dancing, and they kept pushing each other back and forth" (the agent kept closing on its attack target past the enemy shooting it).
6. An attack order: the focus logic decides (section 2.9).
7. Stepping into cover (a cover step, a shot-seeking step or a Pursue bound): carry on until it stops walking.
8. Chasing (closing in, going to look, walking back to the post, a Pursue close-in): if its current target is alive and it can hit it, it stops; once it has stopped, the chase is over.
9. Standing still only:
   a. With a living target: Pursue tries to bound forward (section 2.14); then Engage and Pursue try to step into cover within their leash, unless the agent's nerve is 80 or more (it takes no cover, chapter 3, Nerve).
   b. With no living target, in Engage or Pursue, with nerve under 80, hit within the last 3 s (**tunable** `SQUAD_LINK.recent`, Tuning > Agents > Squad link > "Counts as in a fight for"): it finds the nearest enemy shooting at it and tries to step into cover from it within its leash, without needing a shot back.
10. If walking, or not on its twice-a-second slot: nothing more.
11. If its current target is alive and it can hit it: nothing more (it keeps fighting from here).
12. Help a squadmate (section 2.15).
13. Pursue only: close on the nearest gang member the squad can see (section 2.16).
14. Walk back to its post if things are calm (section 2.17).

A chase (step 8) can be stopped by any target that comes into reach. A player's move, a fetch, a guard or patrol walk, and the cover steps of step 7 are not chases, so a target does not stop them; the agent shoots while it walks (with the moving penalty, chapter 3).

Code: src/sim/tick.ts (stepWorld); src/sim/squad.ts (agentThink, dutyThink); src/sim/cover.ts (seekCover, advanceOn); src/sim/gangs.ts (chasePoint).

## 2.14 Cover, shot-seeking and Pursue bounds

All three self-limit: none happens while the agent is unarmed or on a roof. Each sets off at top speed (ignoring the attack pace cap), counts as a cover step (section 2.13 step 7), and gives up if the route found is longer than an allowance, because "a long way round (the other side of a building) is not worth it in a firefight" (cover.ts comment).

A spot counts as taken if any other living non-civilian stands within 0.8 m of it, or is walking to a goal within 0.8 m of it (**fixed** `SPOT_TAKEN` (themes/starter/content/combat.ts)). Taken spots are skipped. Cover levels (none, half, full) are worked out as in chapter 3: from the tile beside the spot on the enemy's side.

Stepping into cover:
- Tried once a second, only if the agent's own tile has no cover against the enemy.
- Looks at every walkable tile within 4 tiles each way (**fixed** `COVER_SEEK_TILES`, themes/starter/content/combat.ts) that has cover against the enemy and, if a shot is needed, is within reach of the agent's longest gun with a clear line of fire to the enemy.
- With a leash, only tiles whose centre is within the leash of the agent's post count.
- Score: 100 per cover level, less 10 per tile of sideways distance and 10 per tile of forward distance. Best score wins.
- Route allowance: 7 m (the search range plus 3 tiles).
- Used in three places: a standing agent with a target (Engage and Pursue, with the stance leash, needing a shot); an agent just hit by an enemy it has no target on (Engage and Pursue, with the leash, no shot needed); an attack order with a shot at its target (Engage and Pursue, no leash, needing a shot).

Shot-seeking (squad link help in Engage; section 2.15):
- Looks at every walkable tile within the leash of the agent's post (a square round the post, then the leash distance), within reach of its longest gun from the enemy, with a clear line of fire to the enemy.
- Score: 100 per cover level against the enemy, less 10 per metre from where the agent stands.
- Route allowance: twice the leash plus 3 m (13 m with a 5 m leash).
- No such tile: the agent stays where it is.

Pursue bounds (a Pursue agent standing still with a target further off than the best range of the gun in hand):
- Best range: pistol 12 m, SMG 10 m, long rifle 28 m, shotgun 7 m, machine pistol 8 m (**tunable** `weapon.<id>.effective`, Tuning > Weapons > (weapon) > "Best range").
- Tried once a second. Looks at every walkable tile within 6 tiles each way (**fixed** `ADVANCE_TILES`, themes/starter/content/combat.ts) that is at least 2 m closer to the target than the agent is now and no closer than half the best range.
- Score: 100 per cover level against the target, plus 50 for a clear line of fire to it, plus 15 per metre gained (ground gained only counts down to the best range), less 5 per metre from where the agent stands.
- Route allowance: 10 m (the search range plus 4 tiles).
- If no tile works (or its route is too long): head straight for the point on the line to the target at 80 % of the best range, with a route allowance of twice the current distance.
- A target within the best range is not bounded toward; the agent takes cover instead (step 9a).

Charging (nerve 80 or more, chapter 3, Nerve): a charging agent takes no cover in any of the above. In Pursue, standing still with a target it can hit that is more than 4 m off (`NERVE.rushTo`), it runs at the target instead, firing as it goes, before any bound; it aims afresh when it gets there. With an attack order in Engage or Pursue it does the same with its ordered target (section 2.9). Covert agents never charge.

Why: decisions.md, 2026-12-14 "Covert, Engage, Pursue": Engage moves "into cover when it has a target or is shot at (cover without a shot back if the shooter is out of reach), and to a covered spot with a shot when helping a squadmate (`seekShot`). With no such spot it stays put." Pursue "bounds up to ADVANCE_TILES at a time to the tile that best mixes cover, a clear shot and ground gained (`advanceOn`), never closer than half that range." 2026-12-12 "Cover model": the 4 m seek radius is content data.

Code: src/sim/cover.ts (seekCover, seekShot, advanceOn, rushIn, stepTo, spotTaken, withinLeash, coverAgainst); src/sim/squad.ts (agentThink, attackerOf).

## 2.15 Squad link: helping a squadmate

Agents within 50 m of each other (**tunable** `SQUAD_LINK.radius`, Tuning > Agents > Squad link > "Squad link range"; 0 turns squad link off) share what they see and come to each other's help.

Helping (section 2.13 step 12), for an armed agent in Engage or Pursue with no location order, standing still with no shot of its own, on its twice-a-second slot:
1. It looks at every other living agent within the link range.
2. A squadmate counts as in a fight if it had a target or fired within the last 3 s (**tunable** `SQUAD_LINK.recent`), or was hit within the last 3 s.
3. Candidate enemies: the target of each squadmate that had a target lately, and every non-agent shooting at each squadmate that was hit lately. An enemy counts only if alive, on foot (not riding a car or train) and an enemy of this agent (chapters 4 and 5 say who counts as an enemy).
4. It picks the candidate nearest to itself.
5. Engage (with a leash): shot-seeking near its post (section 2.14). No spot: it stays put.
6. Pursue (no leash): it walks straight toward the enemy as a chase, which stops as soon as it has a shot.

Covert never helps.

Unclear from the code: the "was hit lately" test does not check that the squadmate has ever been hit, so for the first 3 s of a city every squadmate counts as hit; this only matters if someone is already shooting at one.

Why: combat.ts, SQUAD_LINK comment: "Chris, 2026-12-13: one agent engaged while the others sat until fired on." The radius "stands for voice and hand signals for now; comms gear could raise it later".

Code: src/sim/squad.ts (assistThink); src/sim/cover.ts (seekShot).

## 2.16 Shared sight, Pursue closing in, and hearing gunfire

Shared sight: an agent "sees" an enemy if the enemy is within its noticing range (28 m plus sight stat, section 2.1) with a clear eye-height sight line (no leaning round corners), or if any other living agent on foot within the link range sees it that way.

Pursue closing in (section 2.13 step 13): a Pursue agent with nothing else to do walks as a chase toward the nearest living gang member the squad sees. It does not close in on officers this way; an officer can still be its target, which it then bounds toward (section 2.14).

Hearing gunfire: every shot by a non-agent reaches each living agent on foot within 35 m of the shooter (**tunable** `SQUAD_LINK.hear`, Tuning > Agents > Squad link > "Hear gunfire within"; 0 turns it off) that is standing still, has no attack order, is not Covert and has no living target:
- It turns to face the shooter. A held agent with no route waiting, and an agent on a location order, turn too (one with a route waiting counts as walking and does not).
- In Pursue, if it has no location order, is not held, is not walking to a car or a station, and the shooter is its enemy, it also walks toward where the shot came from, as a chase.

Why: decisions.md, 2026-12-14 "Covert, Engage, Pursue": Covert never "turns to gunfire on its own". awareness.ts: "not Covert ones, who keep up their act".

Code: src/sim/awareness.ts (agentSight, squadSees, hearShot); src/sim/squad.ts (closeOnNearest); src/sim/fighting.ts (shoot).

## 2.17 Posts and going back to them

Every agent has a post: where the player last put it. It is set by:
- a move order (the agent's slot; for a queued waypoint, the latest one);
- Stop (where it stands);
- getting out of a car or off a train;
- picking up a gun it was sent for (where it stands);
- otherwise, where it first stands when it starts deciding.

It is not changed by an attack order, a location order, or anything the agent does on its own.

The leash (section 2.8) is measured from the post. Going back, checked twice a second when nothing earlier in the decision order acted (section 2.13 step 14):
- Not while it has a pick-up list, a fetch, or a target.
- Not within 3 s (**tunable** `BACK_TO_POST.calm`, Tuning > Agents > Stances > "Goes back after a quiet") of last being hit, or of last having a target or firing.
- Not if within 1.5 m of its post (**tunable** `BACK_TO_POST.slack`, Tuning > Agents > Stances > "Counts as at its spot within").
- Otherwise it walks back as a chase, so a target in reach stops it. No attack pace cap applies: it ends with the target (section 2.9).

This applies in every stance, Covert included, and to agents whose attack target is down. Agents on a location order, walking to a car or station, held or riding never go back this way.

If the post cannot be reached (no route within the path budget), the agent tries again every half second.

Why: decisions.md, 2026-12-14 "Covert, Engage, Pursue; agents go back to their post": "Every agent has a post ... set by a move order, Stop, getting out of a car or off a train, a fetched pick-up, or where it first stands. After BACK_TO_POST.calm ticks with no target, no hit and no shot fired, it walks back if more than `slack` away. A fight ends that walk, since it counts as a chase. Attack-order agents go back too, once the target is down." combat.ts: BACK_TO_POST "(Chris, 2026-12-14)".

Code: src/sim/unit.ts (setPost); src/sim/squad.ts (agentThink, backToPost); src/sim/movement.ts (applyMove); src/sim/orders.ts (case 'stop'); src/sim/riding.ts (applyExit); src/sim/loadout.ts (pickups).

## 2.18 Contradictions and open points found

- Stance speed and weapon weight edits in the Tuning panel reach agents on the map only when their top speed is next recomputed (section 2.2).
- The Covert leash tunable has no effect (section 2.8): Covert never moves for cover or a shot, so the leash is never read for it.
- A Covert agent on Patrol never stops to fight (the help says so; whether it should is a design question in chapter 9).
- Guard rings are centred on each guard's own standing point (up to 1.6 m off the tapped spot), not on the tapped spot.
- The pickup order does not exclude riders, and an enter order leaves a pick-up list dormant (section 2.11).
