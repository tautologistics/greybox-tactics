# Decisions

## 2026-12-12 Mechanics and controls before anything else
Chris: gameplay mechanics come first; gray cubes in a gray box world are fine.
Priorities are pathfinding, intelligent dispatch, group formations, and the
control and camera UX. Any failure there "really impedes the enjoyment of the
game". No graphics, animation or sound work until these feel right.

## 2026-12-12 Solo build with agents
Chris builds this himself with agents. Keep tooling text-first and verifiable
from the command line (`npm run check`), so agents can check their own work.

## 2026-12-12 TypeScript deterministic sim, separate from rendering
Integer millimetres, 20 Hz fixed tick, seeded xoshiro128**, FNV-1a state hash,
commands in and state out. The client only reads state and issues commands.
Reason: replays, tests and desync checks now; a server can run the same sim
for online play later. Rust/WASM stays an option for hot systems.

## 2026-12-12 Grid A* now, navmesh later if needed
An 8-way tile grid (1 m tiles) with octile A* and line-of-sight smoothing is
enough for a 128 m city block and is easy to make deterministic. Revisit when
levels get multiple floors or much larger maps.

## 2026-12-12 Formation slots: legal, reachable, visible, spaced
Slots are placed from the formation shape, then any slot that is blocked,
unreachable, hidden from the order point or too close to another is moved to
the nearest good tile (BFS from the order point). Units take slots by optimal
assignment (Hungarian) on distance. Reason: orders against walls must not
send agents into buildings or around the block.

## 2026-12-12 Arrive together by target tick
Each unit's speed is set each tick so it reaches its slot at a shared target
tick. Earlier versions (static speed, closed-loop group ETA) arrived 18 ticks
apart or deadlocked.

## 2026-12-12 Camera: one rig, many inputs
Target point, yaw, pitch (24° to 89°) and distance, eased toward targets;
direct manipulation (drag, pinch, twist) moves target and view together so the
ground stays under the finger. Perspective by default, orthographic toggle.
Every camera action has a touch path and a keyboard path.

## 2026-12-12 Pause stays open
Prototype has pause and ¼× to 2× with orders allowed while paused, so
real-time versus pause can be decided after playtesting.
