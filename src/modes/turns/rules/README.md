# Turn mode rules

The canonical rules of the `turns` game mode. The mode's code follows this
document: src/modes/turns/sim/turns.ts (the sim side) and
src/modes/turns/client/ (the screen side). A change to how the mode plays
changes this document in the same commit, and `.context/decisions.md` records
why. The values it cites are the theme's (**fixed** `TURNS.*`,
themes/<theme>/content/combat.ts); the engine's own mechanics (walking, paths,
line of fire, hit chance, damage, grenades, vision) are in the theme's rules
book (themes/<theme>/rules), and this mode uses them unchanged unless it says
otherwise here.

Why it exists (2026-12-22): Chris asked for the mechanics of the classic
turn-based squad-tactics games, as a test of running two kinds of game on one
engine, then for "2 different themes. One for this turn-based system and one
for the syndicate system that can be loaded and swapped". Genre mechanics only,
in this game's own look and names. Design notes: .context/turn-based.md.

## Which games play it
A theme names its mode in `GAME.mode` (themes/<theme>/content/game.ts); the
turns theme (themes/turns) names `turns`. **World option** `opts.mode`,
default the theme's `GAME.mode`. The mode's state lives in `world.modeData`
(`TurnState`: side, round, the action under way, win or loss, and each unit's
seat: points, overwatch, overwatch penalty), saved, restored and hashed with
the world.

## The city
- Built as usual but with no civilians, traffic, police, incidents, lookouts,
  hideouts or mission (the mode's `options` hook turns them off whatever the
  setup asked), and the Settings number of gang members (12 if none).
- The squad wins when every gang member is down and loses when every agent is.

## Turns and points
- The sides take turns, the squad first, then the gangs; a round is one of
  each.
- At the start of its side's turn each unit has 2 action points (**fixed**
  `TURNS.ap`), its overwatch from the last turn ends, and its guns are full (no
  reload in this mode yet).
- One action runs at a time, over ticks, so it is seen (a walk, a burst, a
  grenade's flight). The world ticks only while an action runs or on the gangs'
  turn; otherwise nothing moves and no one fires on their own: no thinking, no
  combat pass, no reactions.
- A tick in this mode, in order: the action under way (or the gangs' next
  move) advances; every unit not riding walks one tick along its path and its
  level is updated; separation; wall push-out; looking (rules book 2.5a:
  agents and gang members walk warily, scanning `LOOK.wary` degrees each side
  and looking round blind corners; this mode's only call is that); grenades; shot marks older than
  6 ticks are cleared; daze counts down; the squad's vision is recomputed every
  4th tick (`VISION_EVERY`). Before it the engine applies the commands due;
  after it the tick number goes up by one.

## Actions
- **Move**: to any street tile the walk reaches, by the same step rule as every
  path (src/sim/path.ts canStep: no wall, no rise or drop of more than a step,
  public stairs only along their treads, ramps up raised ground, no corner cut
  past a wall or such a rise), 8 ways, a diagonal 1.414 tiles, never through or
  onto anyone else. The length of that walk within 8 m (**fixed**
  `TURNS.move`) costs 1 point, within 16 m 2 points: a tile across a wall or up
  the raised quarter costs the walk round, not the straight line (Chris,
  2026-12-22: "it doesn't consider the distance needed to walk around the
  barrier or obstacle or the stairs"). The walk runs at top speed and ends
  within 0.3 m of the tile (**fixed** `TURNS.arrive`) or once it has come no
  nearer for 10 ticks (**fixed** `TURNS.stall`: someone in the way).
- **Shoot**: at an enemy with a clear line in the gun's range, on the same
  level: every point left. A burst of rounds (**fixed** `TURNS.burst`: pistol
  3, SMG 8, long rifle 1, shotgun 2, machine pistol 8), one every 3 ticks
  (**fixed** `TURNS.gap`), each fired as in the engine (rules book chapter 3,
  Firing a shot: the same hit chance, cover, scatter and damage). The chance
  shown over each enemy is that hit chance.
- **Overwatch**: every point left. During the other side's turn, the first
  enemy seen moving in range, checked every other tick of its walk, is fired on
  once (the walk stops there) with 15 points off each round's chance (**fixed**
  `TURNS.watchPenalty`).
- **Frag**: 1 point, and ends the unit's turn; thrown as in the engine; the
  action lasts until it goes off.
- **End turn**: the side's points are dropped and the other side plays.

Commands: each action is a mode command (`{ t: 'mode', act: 'move' | 'shoot' |
'watch' | 'throw' | 'end', id, x?, y?, target? }`), logged and replayed like
every other command.

## The gangs' turn
In order, each gang member with points, after a half-second pause (**fixed**
`TURNS.pause`, 10 ticks):
- If it sees an agent and its best chance is at least 35 (**fixed**
  `TURNS.aiShoot`), or it has 1 point left and any shot, it fires on that agent.
- Otherwise, once alerted (it saw an agent this turn or was alerted before), it
  walks to the tile within one move that scores best: 6 per blocked tile beside
  it towards the agent it works against (the nearest seen, else the nearest),
  less the distance to that agent in tiles, plus 4 if within its gun's range.
- Not alerted, it stays put.
Then the next gang member; none left, the turn ends.

## On screen
- The clock runs only while an action plays out or the gangs move. Contact
  never pauses or slows it (the real-time setting "When a fight starts" does
  not apply): turn play waits on the player anyway.
- The turn bar shows the round, whose turn it is and how many gang members are
  left, and holds Overwatch, Frag and End turn.
- A tap moves the acting agent (the first selected with points; the next with
  points is selected when it is spent), or fires on the gang member tapped, or
  throws an armed frag.
- The tiles the acting agent can reach are drawn on the street, blue within one
  move and amber within a dash (only with 2 points left); each gang member it
  could fire on shows the hit chance over its head.
