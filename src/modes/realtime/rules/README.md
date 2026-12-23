# Real-time mode rules

The canonical rules of the `realtime` game mode: the squad game where every
side thinks and acts at once, tick by tick. The mode's code follows this
document: src/modes/realtime/sim/step.ts (its tick) and, until phase 2 of
.context/engine-modes-split.md moves them here, the real-time policy files
still in src/sim (awareness, civilians, emergency, gangs, loadout's stances,
mission, nerve, police, squad, tactics; listed in test/engineBoundary.test.ts).
A change to how the mode plays changes this document, or the rules book
chapter it points to, in the same commit, and `.context/decisions.md` records
why.

The values it uses are the theme's (themes/<theme>/content); the engine's own
mechanics (walking, paths, line of fire, hit chance, damage, grenades, vision)
are in the theme's rules book (themes/<theme>/rules).

## Which games play it
The starter theme names it in `GAME.mode` (themes/starter/content/game.ts).
**World option** `opts.mode`, default the theme's `GAME.mode`. The testing
ground always plays it. It keeps no state of its own in `world.modeData`: its
state is on the world and its units, as the rules book describes.

## The tick, in order
The engine applies the commands due and resets the path budget (rules book
chapter 1, The tick); then this mode's tick runs these systems, always in this
order; then the engine advances the tick number.

1. **Onlookers** (gawkers): bodies, burning cars and fresh wrecks draw a ring of onlookers.
2. **Each civilian thinks**, in unit list order (not a captive on a lasso).
3. **Police wanted level** (policeHeat): note who is wanted, drain wanted points once quiet, send extra squads.
4. **Police dispatch**: reports waiting for a squad are answered.
5. **Testing-ground hunting** (huntNearestAgents): sides told to hunt go after the nearest agent.
6. **Corrupt police** (joinCorruptAllies): officers and gang members who see the other side fighting the agents join in.
7. **Each living gang member thinks**, in unit list order (not a captive).
8. **Cooling awareness** (coolHeat): gang and police awareness meters drain.
9. **Gang word** (gangWord): gangs that know the agents pass word to nearby squads.
10. **Each living police officer thinks** (not a captive). This walks a copy of the list, because a police squad can leave the map during the loop.
11. **Each living agent thinks**, in unit list order.
12. **The lasso** (lassoStep): agents going after someone with the lasso, and captives pulled along; after the agents' own orders, so a lasso order outlasts the tick it was given in.
13. **Side tactics, tactic steps and squad plans** (sideTactics, tacticStep, planStep; Squad plans below).
14. **Arrive-together pacing**: each member of an arrive-together order re-paces to hit the group's target tick.
15. **Run-over permissions** (setRams): each driven car learns who its driver's stance lets it run over.
16. **Vehicles move** (stepVehicles).
17. **Train riders** are moved with their carriage and let off where they asked (after vehicles).
18. **Run-overs**: a squad car going fast enough hurts whoever its driver's stance lets it hit.
19. **Arrivals**: police and gang cars that reached the end of their run let their squads out.
20. **Car fires**: burning cars burn on, then blow up.
21. **Gang backup**: hunting gangs call a car of gang members now and then.
22. **Emergency services** (emsStep): calls in, fire engines and ambulances out, crews at work, home again.
23. **Movement**: every unit not riding a vehicle moves one tick along its path, then its level (ground or a roof id) is updated from the tile it now stands on, and a unit at a roof edge may start a perch.
24. **Separation**: units push apart from each other.
25. **Wall push-out**: every unit not riding is pushed out of any wall on its own level.
26. **Progress check**: each unit's progress toward its goal is checked (stuck units re-path or give up).
26a. **Looking** (lookStep): each unit's head, chest and resting gun turn round a blind corner on its route or scan as it walks (rules book 2.5a). How wary each unit is, is this mode's: an agent scans its stance's `scan`, an alerted gang member or officer `LOOK.wary`; civilians and unalerted gang members and officers look the way they face.
27. **Grenades**: throws in flight, fuses and blasts.
28. **Combat** (resolveCombat): shooting and damage.
29. **Pick-ups**: agents pick up weapons and kit they were sent for and, with auto pick-up, any they walk over.
30. **Incidents**: expired incidents are dropped and, if incidents are on, a new random one may start (rules book chapter 1, Other per-tick budgets).
31. **Mission**: the mission state is advanced.
32. **Squad sight**: on every fourth tick the squad's vision is recomputed and every incident is checked for being seen or heard (**hard-coded** `VISION_EVERY` 4, src/sim/tick.ts).

Why: "A squad can leave the map mid-loop, so walk a copy" (code comment).
Train riders are moved after the vehicles so they ride with their carriage
(decisions 2026-12-13, Train boarding). Run-over permissions are worked out
each tick so the vehicle code needs no unit knowledge (decisions 2026-12-13,
Cars: damage, run-overs).

## The rest of the mode
The mode's behaviour is the rules book's, chapter by chapter
(themes/<theme>/rules):
- Chapter 2, agents, orders and stances; chapter 3's "fire at will" and target
  choice (resolveCombat, pickTarget).
- Chapter 4, gangs and awareness.
- Chapter 5, police and being wanted.
- Chapter 6, civilians and their reactions (the city, traffic, vehicles and
  trains themselves are engine).
- Chapter 7, missions, the contact pause ("When a fight starts", 7.13) and the
  real-time HUD.
As phase 2 moves each part into src/modes/realtime, its rules move here or are
pointed to from here.

## Squad plans
Higher orders for the selected agents, each given with a spot, built from the
squad tactics (rules book chapter 3, Squad tactics) and the location orders
(chapter 2), so they sit on top of the direct controls and either or both can
be used (src/modes/realtime/sim/plans.ts; the Plans row of the order groups, rules book chapter 7).
Arm one (its button), then tap its spot; tapping an enemy gives its spot. Sent
as this mode's command (t 'mode', act 'plan', id the plan's kind, ids the
agents, x y the spot), so it replays.

- **Take position**: the agents advance by halves toward the spot (an advance
  toward a spot, chapter 3 step 6), cover to cover, the half that stays
  covering the half that moves. When the bounding stops short, it is started
  again, up to 3 times in all; then they guard the spot (Guard, ring
  `SQUAD_PLANS.ring` 6 m), the first holding it and the rest round it, which
  also walks in any still short of it.
- **Pin and flank**: every other agent (by id: the 2nd, 4th, ...; one alone)
  goes round the spot's side (a flank round the spot, chapter 3 step 6) while
  the rest put Fire here on it (its usual 3 m zone), keeping heads down. Once
  the flankers have made their move (or fallen) the pinning half stops firing
  on the spot, and everyone fights as their stance says.
- **Break contact**: the agents fall back by halves toward the spot (a fall
  back toward a spot), covering each other; started again up to 3 times if
  short; then they take cover where they are.
- **Overwatch**: at once, each takes cover round the spot as though an enemy
  stood there (a covered spot with a line on it), faces it and holds there.

A plan is looked at every `SQUAD_PLANS.every` (5) ticks and takes its next
step once its last is done. Any order of the player's own on foot to one of
its agents (move, attack, pickup, location order, loot, stop, plant, enter,
board, perch, take cover or a tactic) takes that agent out of it; the rest
carry on. A new plan takes its agents out of any other. Members who die drop
out; a plan with nobody left ends. The plans are this mode's state
(world.modeData: plans and the next plan's number), saved with the world and
in its hash. Agents on a roof or walkway, or in a car, are left out of the
tactics, so a plan's bounding passes them by and its last step (guard, take
cover) still reaches them. (**fixed** `SQUAD_PLANS` near 3 tiles, bounds 24,
every 5 ticks, ring 6000 mm, combat.ts.)

Why (2026-12-23): Chris had asked (2026-12-19) "whether it's more just
straight interact, like straight controls, and the person playing is
responsible for all tactics directly, or if it might be more fun or
interesting to operate optionally at higher levels, almost like macros"; on
2026-12-23 he chose the macros as "a set interactions/UX on top of the
existing basic behaviors and gives the option of using either or both".

## On screen
- The clock always runs, at the chosen speed; contact may pause or slow it
  (rules book 7.13).
- A tap on the ground is a real-time order (rules book chapter 2).
