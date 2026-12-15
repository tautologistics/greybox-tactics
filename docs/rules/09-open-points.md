# 9. Open points

These are places where writing the reference turned up a disagreement or a
behaviour that may not be intended. Chapters 1 to 7 describe what the code
does today. Each point here waits for a decision: either the code changes to
match the intent, or the other text is corrected. Once a point is decided,
log it in `.context/decisions.md`, update its chapter, and take it off this
list. Found 2026-12-14.

## Behaviour that looks unintended (the code may need to change)
1. **Some live tuning edits don't reach agents on the map.** Stance speed and weapon weight apply only after the agent's next stance order or pickup (ch. 2.2).
2. **The Covert leash tunable has no effect.** Covert never moves for cover or to help, the only uses of the leash (ch. 2.8).
3. **Very small and zero damage.** SMG and machine pistol hits on agents always do 1, so the enemy ramp can't change them. A 1-damage hit on someone in a car does 0 (ch. 3 Damage).
4. **Misses and Fire here alert gangs but not police.** The 2026-12-13 decision says Fire here alerts police too (ch. 3).
5. **Wanted on every shot.** Any non-officer who fires is wanted, seen or not, even with police off. The help and Tuning text say "seen firing" (ch. 3, ch. 5).
6. **Stay out posture still allows extra squads** from the wanted level (ch. 5 Police posture).
7. **Replays ignore tuning,** so a replay made with changed tuning reports a desync (ch. 1 Replays).
8. **Fog and line of sight disagree from roofs.** Fog uses its own eye height with no slope (ch. 1 Squad sight).
9. **Hideout count depends on lookouts.** Squads picked for a lookout get no hideout, so the default city has one hideout, not two. The help now says so; whether the setting should mean what it says is open (ch. 7.4).
10. **HUD hints lag the rules.** The KNOWN countdown ignores police forgetting. The WANTED button flashes only while officers target an agent who is still wanted (ch. 5).
11. **Smaller points:** lookouts and zone squads keep their hunting speed; `POLICE_HEAT.hitGang` isn't in Tuning; the level 0 and 1 entries of the escalation tables are never read (ch. 4, ch. 5).

Fixed on 2026-12-15 (decisions.md, "Targets in sight; once-a-second re-pick"): target choice without a sight check, and fast guns re-picking rarely.

Fixed on 2026-12-15 (decisions.md, "Clean-up of open points"): gang backup joining the mission guards, squads said to attack when the meter fills (the help was corrected), the duty radii in Tuning, Covert attack orders firing at others, the idle gun, train-borne backup arriving unalerted, Stop leaving the attack order and pick-up list, and the attack pace cap outliving the target.

## Text that disagrees with the code
- Decision log: the 2026-12-12 Camera entry says 24 to 89 degrees of tilt (code: 12 to 89); some 2026-12-13 entries still say "Ready" for Engage, riders can't fire, either track from either platform. Later entries replaced these; the log is kept as written (ch. 1, 6, 7).

The help, Settings labels, README and code comments listed here before 2026-12-15 were corrected then.

## Design questions
- **Covert on patrol** never stops to fight or fires (ch. 2.10).
- **Engage** is left as it is while Chris thinks it over (2026-12-14).
- **Grenades (2026-12-15, ch. 3 Grenades and smoke):** officers carry none; grenades are lost with a dead carrier rather than dropped; they only land on the street, so a roof can't be grenaded and people on roofs, walkways and in cars are untouched; gang members never throw from a roof; held agents run clear of a frag like everyone else, leaving their hold spot; smoke blocks every line through it whatever the height, so a roof sniper can't shoot over it. Flashbangs (2026-12-15) daze whoever has a clear line to them whichever way they face, nobody runs from one, and only agents carry them; a grenade rolls on flat ground only and never off a roof or down stairs.
