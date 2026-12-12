# Ideas

- Hold a squad chip and drag onto the map to send just that agent.
- Edge-of-screen "peek": long-press an off-screen indicator to preview without moving the camera.
- Camera bookmarks with quick slots on touch (swipe the minimap?).
- Auto-tilt lower when zoomed in close, higher when zoomed out (like map apps).
- Formation width by two-finger drag when ordering.
- ~~Waypoint queues~~ done 2026-12-12 (Shift+click, Route toggle on touch).
- Show planned slots and paths while paused before committing (order drafting).
- Subgroups (Chris, 2026-12-12, later, after more playtesting): beside each unit
  button, a toggle that cycles none / 1 / 2. Selecting any unit in a subgroup
  selects the whole subgroup, so e.g. units 1-2 in subgroup 1 and units 3-4 in
  subgroup 2 can work in tandem on two different things. Open: hotkeys per
  subgroup, more than two, how it interacts with formations and box select.
- Crowd reactions (Chris, 2026-12-12): civilians follow paths more naturally and
  react to events. Distant novelty (far-off explosion, sirens, alarm, police
  arriving and giving orders) draws people in out of curiosity. Close, directly
  seen danger (violence, drawn weapons, heavy police presence) makes them wary,
  walk away, or run. Possible model: events emit stimuli (kind, intensity,
  radius, heard vs seen); each civilian holds curiosity and fear values that decay,
  with fear winning at short range or line of sight. Keep it in the deterministic
  sim (integer maths, seeded RNG).
- Richer procedural maps (Chris, 2026-12-12): districts, landmarks, verticality,
  more varied street layouts than the current grid city.
- Procedural campaigns and objectives (Chris, 2026-12-12): generated mission
  goals, targets and chains of missions on top of the generated maps.
