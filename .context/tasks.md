# Tasks

Current milestone: M1 Senses and awareness (see `roadmap.md`).

## M1 done so far (2026-12-12)
- Fog of war and line of sight in the sim; explored tiles kept in snapshots.
- Event kinds as content data (gunfire, explosion, alarm, siren); seen vs heard.
- Minimap: blips for seen events, radar echoes for heard ones, static over
  unexplored ground; 3D markers match; fog toggle in Settings.
- Crowds v1: flee close seen danger, back off at a distance, onlookers come to
  look from a safe range; test events by N key or Settings buttons.

## M1 left
0. Chris to compare fog styles (Intel only / Explored / Full) and city sizes.
1. Playtest on phone and desktop: fog readability, echo look, crowd behaviour;
   log what feels wrong in `notes.md`.
2. Tune event numbers (ranges, curiosity, lifetimes) after playtesting.
3. Crowds: smoother paths (less grid-like wandering), people gathering at a
   scene rather than standing in a line.
4. Police arriving at sirens and moving people back (needs M2 hostile/police units; may slip to M2).

## Carried over
- Decide real-time versus pause or slow motion after playtesting.
- Decide where the long-term repo lives (GitHub or Gitea).
- Camera: optional minimap rotation with the camera; saved camera bookmarks.
- Dispatch: let a drag on touch also draw the formation width (line length).
- Movement: check squads in 2-wide alleys and doorways; local avoidance if they jam.
- Run the sim in a Web Worker if phone frame times call for it.
