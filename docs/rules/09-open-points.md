# 9. Open points

These are places where writing the reference turned up a disagreement or a
behaviour that may not be intended. Chapters 1 to 7 describe what the code
does today. Each point here waits for a decision: either the code changes to
match the intent, or the other text is corrected. Once a point is decided,
log it in `.context/decisions.md`, update its chapter, and take it off this
list. Found 2026-12-14.

## Behaviour that looks unintended (the code may need to change)
1. **Gang backup joins the mission guards.** Backup squads take group numbers from 900, which is also the mission target's group, so in a mission city the first backup squad becomes part of the target's squad and compound (ch. 4 Gang backup, ch. 7.4).
2. **Squads move in at half the meter.** Gangs and police recognise an agent once their meter reaches `AWARE.know` (500), so they attack at about 500. Comments, the README and the help say they attack when it fills (ch. 4 The awareness meter, ch. 5).
3. **Some live tuning edits don't reach agents on the map.** Stance speed and weapon weight apply only after the agent's next stance order or pickup (ch. 2.2).
4. **Guard, Patrol and Fire here radii in Tuning do nothing.** The client sends its own radii (3, 10 and 10 m) on every tap. `DUTY.guardRadius` is 12 m while the help says 10 m (ch. 2.10).
5. **The Covert leash tunable has no effect.** Covert never moves for cover or to help, the only uses of the leash (ch. 2.8).
6. **A Covert agent with an attack order fires at others.** If the ordered target can't be hit, it shoots any enemy in reach while it closes in (ch. 3 Choosing a target).
7. **Target re-picks aren't once a second for fast guns.** The check runs only on ticks when the gun is ready to fire (ch. 3 Choosing a target).
8. **Very small and zero damage.** SMG and machine pistol hits on agents always do 1, so the enemy ramp can't change them. A 1-damage hit on someone in a car does 0 (ch. 3 Damage).
9. **A gun can sit idle.** If the gun in hand is loaded but out of range and the gun that reaches is empty, the unit neither fires, swaps nor reloads (ch. 3 Choosing a gun).
10. **No sight check in target choice.** A long rifle can pick targets past every spotting range (ch. 3 Choosing a target).
11. **Misses and Fire here alert gangs but not police.** The 2026-12-13 decision says Fire here alerts police too (ch. 3).
12. **Wanted on every shot.** Any non-officer who fires is wanted, seen or not, even with police off. The help and Tuning text say "seen firing" (ch. 3, ch. 5).
13. **Backup squads cool off on the way in.** A train-borne backup squad is never set off when it arrives (ch. 4 Gang backup).
14. **Stay out posture still allows extra squads** from the wanted level (ch. 5 Police posture).
15. **Stop doesn't cancel an attack order,** and Stop during a pick-up list skips to the next gun (ch. 2.6).
16. **An attack order's pace cap outlives the target,** slowing later moves such as walking back to the post (ch. 2.9).
17. **Replays ignore tuning,** so a replay made with changed tuning reports a desync (ch. 1 Replays).
18. **Fog and line of sight disagree from roofs.** Fog uses its own eye height with no slope (ch. 1 Squad sight).
19. **Hideout count depends on lookouts.** Squads picked for a lookout get no hideout, so the default city has one hideout, not two (ch. 7.4).
20. **HUD hints lag the rules.** The KNOWN countdown ignores police forgetting. The WANTED button flashes only while officers target an agent who is still wanted (ch. 5).
21. **Smaller points:** lookouts and zone squads keep their hunting speed; `POLICE_HEAT.hitGang` isn't in Tuning; the level 0 and 1 entries of the escalation tables are never read (ch. 4, ch. 5).

## Text that disagrees with the code (help, README, comments, decision log)
- In-game help, Cars: "People in a car can't shoot or be shot." Riders do shoot and can be hit (ch. 6.10).
- Help and README, Covert "never moves on its own": Covert agents still walk back to their post (ch. 2.17).
- Help, Pursue "goes after any enemy it sees": when idle it closes in on gang members only (ch. 2.16).
- Help, back to post after "no target for 3 seconds": it also needs 3 s without being hit (ch. 2.17).
- Help, weapons on the ground lists a "gangs' cheap SMG": gangs carry the machine pistol; there are five guns (ch. 2.11).
- Help, enemies react in "about a second": 1.2 to 1.8 s, 0.45 to 0.7 s in a compound core (ch. 3 Reaction delay).
- Help, tapping an officer "makes your squad wanted": only firing does, and only for the agent who fires (ch. 3).
- Help, police arrive "about 18 seconds later": a car is created at 18 s and then drives in (ch. 5 How a squad arrives).
- Help, a quiet scene is left "after about 45 seconds": 75 s on foot, 95 s by car, 115 s by train, plus extensions (ch. 5 Leaving a quiet scene).
- Help, "Time to think" says the game pauses once per fight: the default is Keep going (ch. 7.13).
- Help and README, "a couple" or "two" hideouts: one by default (ch. 7.4).
- Help, N cycles four event kinds: it cycles all six (ch. 7.10).
- Help, Esc does three things at once: it does one per press, in a set order (ch. 7.10).
- Help, number keys with Shift "add": they toggle (ch. 7.10).
- Help, fire and ambulance crews can be shot: nobody targets civilians (ch. 6.14).
- Help, "every 25 seconds": the first incident is at 7.5 s (ch. 1).
- README, Pursue drivers run over "anyone": never agents (ch. 6.9).
- README, compound defenders "stay within 10 m of their zone": they chase until the last sighting is 32 m from the centre (ch. 4 Guarded zones).
- README, every city has all four districts, a central plaza and one of each landmark: depends on city size and seed (ch. 1 Districts, Landmarks).
- README and help, cities of 128 m and up have a railway: likely, not guaranteed (ch. 6.16).
- Settings: Civilians, Hostiles, Police, Mission, Lookouts, City size, Alerts and City seed apply only to the next city but aren't labelled so. "Alerts" only switches random incidents (ch. 7.5).
- Decision log: the 2026-12-12 Camera entry says 24 to 89 degrees of tilt (code: 12 to 89); some 2026-12-13 entries still say "Ready" for Engage, riders can't fire, either track from either platform. Later entries replaced these (ch. 1, 6, 7).
- Code comments: lookout "a rifleman" (it's a machine pistol); `arrivalCar` "along the road grid" (straight-line); `threatPosedBy` value range; `advanceOn` "never past effective range" (half of it) (ch. 2, 4, 6).

## Design questions
- **Covert on patrol** never stops to fight or fires (ch. 2.10).
- **Engage** is left as it is while Chris thinks it over (2026-12-14).
- **Recognition range only applies to spotting.** A remembered Covert agent is recognised only up close (ch. 4 Noticing agents, ch. 5), but once a squad is alerted for another reason, such as a noise, its members still shoot that agent from full weapon range while the meter is at 500 or more (ch. 4 Who gangs shoot). Should targeting use the shorter range too?
