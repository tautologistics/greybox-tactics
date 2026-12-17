# .context

Persistent project context for every working session, human or agent. Read
this folder before starting work and update it before stopping. No other
place tracks this project's tasks or decisions.

- `tasks.md` Open work, highest priority first.
- `completed.md` Finished tasks, newest first, with the date.
- `decisions.md` Decisions and their reasons, newest first. Don't reverse one
  without recording why.
- `ideas.md` Things worth trying later. Not commitments.
- `notes.md` Findings, playtest notes, gotchas.

The game's rules live in `themes/starter/rules/` (start at its README): the source of
truth for every mechanic, behaviour and rule. Any change to how the game
behaves updates its chapter there first or in the same commit, so the
reference never drifts from the code. Open disagreements go in
`themes/starter/rules/09-open-points.md`.
