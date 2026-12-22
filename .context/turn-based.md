# Turn-based mode (branch `turn-based`)

Chris, 2026-12-22: "after this number 1 is finished, I'd like to explore a quick branch ... replicate the game mechanics" of the classic turn-based squad-tactics games. Coordinator note: genre mechanics only (turns, action points, move ranges, cover, overwatch); no other game's names, characters, art, UI look, music or levels. Built as a second play mode on the same engine, renderer and theme content: a test of the engine/theme split.

## The slice (first playable)
- Same city, agents, gang squads, cover, hit chance, vision and fog, rendering, camera, figures, grenades. No traffic, civilians, police or missions in the slice; the objective is to put down every gang member in the city (Clear the area), lost if every agent is down.
- World option `opts.mode` = `turns` (was `opts.turns` until the mode split, 2026-12-22; the canonical rules are now src/modes/turns/rules/README.md). The sim still ticks; in turn mode a tick only runs the action under way (a move walking, a burst firing, a grenade flying) and what it touches (vision, reaction fire, grenades, damage). Between actions nothing moves: the client stops stepping when no action is under way.
- Sides take turns: the squad's turn, then the gangs'. Each unit has 2 action points (TURNS.ap) at the start of its side's turn.
- Move: to any tile reachable by path. Within TURNS.move m of path: 1 point; within 2 × that: 2 points (a dash). Path length decides, not straight-line distance.
- Shoot: needs at least 1 point; uses all remaining points. Fires the gun's burst (TURNS.burst by gun) at the hit chance the client shows (cover.ts hitChance, the real-time game's own rules: cover, distance, height, stats).
- Overwatch: needs at least 1 point; uses all remaining. The first enemy that moves in sight and in range during the other side's turn is fired on, once, at hit chance - TURNS.watchPenalty.
- Throw a grenade (frag): 1 point; ends the unit's turn.
- End turn: the side's remaining points are dropped; the other side moves.
- Gang turn (AI): each gang member that sees an agent: shoot if its best hit chance >= TURNS.aiShoot, else move to the open tile within one move (1 point) with the best cover against the nearest agent it knows, then shoot if it can. Gang members that see no agent and haven't been alerted stay put; alerted ones close in.
- Client: a reachable-tiles overlay for the selected agent (1-point tiles blue, 2-point amber), hit chance % over each enemy in sight on hover/selection, action bar (Move is the default tap; Shoot = tap an enemy; Overwatch; Frag; End turn), turn banner, points pips per agent.

## Not in the slice
- Hunker down, reload as an action (guns stay loaded), abilities, classes, cover destruction, half-cover icons on tiles, campaign, civilians.
