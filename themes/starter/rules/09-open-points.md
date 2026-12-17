# 9. Open points

These are places where writing the reference turned up a disagreement or a
behaviour that may not be intended. Chapters 1 to 7 describe what the code
does today. Each point here waits for a decision: either the code changes to
match the intent, or the other text is corrected. Once a point is decided,
log it in `.context/decisions.md`, update its chapter, and take it off this
list. Found 2026-12-14.

## Behaviour that looks unintended (the code may need to change)
1. **Some live tuning edits don't reach agents on the map.** Stance speed and weapon weight apply only after the agent's next stance order or pickup (ch. 2.2). Chris accepts this (2026-12-16): a new city or a testing-ground reset builds the agents with the new values.
2. **Very small and zero damage.** SMG and machine pistol hits on agents always do 1, so the enemy ramp can't change them. A 1-damage hit on someone in a car does 0 (ch. 3 Damage). Chris (2026-12-16) suggests scaling hit points up about tenfold to give weaker guns room, and damage falling off with distance; both are logged in .context/ideas.md, not built.
3. **Stay out posture still allows extra squads** from the wanted level (ch. 5 Police posture).
4. **Tuning changed part way through a run** isn't in its replay, which carries only the values in force when copied, so such a replay reports DESYNC. The command-line tool now applies those values (ch. 1 Replays); Chris accepts the rest as a limit (2026-12-16).
5. **Hideout count depends on lookouts.** Squads picked for a lookout get no hideout, so the default city has one hideout, not two. The help now says so; whether the setting should mean what it says is open (ch. 7.4).
6. **Squad link with Engage's 5 m leash can leave agents idle.** When an agent helps a squadmate (ch. 2.15) but no spot within its leash has a shot, it stands where it is. With the speed ramp (ch. 2.5) the positions in the squad-link test changed and 3 of 8 seeds left the others idle; the test now measures with the ramp off. Whether a helper should step past its leash, or another rule should move it, is open.
7. **Smaller points:** lookouts and zone squads keep their hunting speed; the level 0 and 1 entries of the escalation tables are never read (ch. 4, ch. 5).

Fixed on 2026-12-16 (decisions.md, "Roof sight matches the line of fire"): fog from roofs revealing the street behind lower buildings.

Fixed on 2026-12-16 (decisions.md, "Police hear trouble; wanted only for attacks on police or in their sight"; "Covert leash dropped"; "HUD timers follow the rules"): the Covert leash that had no effect, misses and Fire here not alerting police, wanted on every shot, the KNOWN countdown ignoring forgetting and the WANTED button flashing only for wanted targets, and `POLICE_HEAT.hitGang` missing from Tuning.

Fixed on 2026-12-15 (decisions.md, "Targets in sight; once-a-second re-pick"): target choice without a sight check, and fast guns re-picking rarely.

Fixed on 2026-12-15 (decisions.md, "Clean-up of open points"): gang backup joining the mission guards, squads said to attack when the meter fills (the help was corrected), the duty radii in Tuning, Covert attack orders firing at others, the idle gun, train-borne backup arriving unalerted, Stop leaving the attack order and pick-up list, and the attack pace cap outliving the target.

## Text that disagrees with the code
- Decision log: the 2026-12-12 Camera entry says 24 to 89 degrees of tilt (code: 12 to 89); some 2026-12-13 entries still say "Ready" for Engage, riders can't fire, either track from either platform. Later entries replaced these; the log is kept as written (ch. 1, 6, 7).

The help, Settings labels, README and code comments listed here before 2026-12-15 were corrected then.

## Design questions
- **Covert on patrol** never stops to fight or fires (ch. 2.10).
- **Engage** is left as it is while Chris thinks it over (2026-12-14).
- **Grenades (2026-12-15, ch. 3 Grenades and smoke):** officers carry none; grenades are lost with a dead carrier rather than dropped; they only land on the street, so a roof can't be grenaded and people on roofs, walkways and in cars are untouched; gang members never throw from a roof; held agents run clear of a frag like everyone else, leaving their hold spot; smoke blocks every line through it whatever the height, so a roof sniper can't shoot over it. Flashbangs (2026-12-15) daze whoever has a clear line to them whichever way they face, nobody runs from one, and only agents carry them; a grenade rolls on flat ground only and never off a roof or down stairs.
