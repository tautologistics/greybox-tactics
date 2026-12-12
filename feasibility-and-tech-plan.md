# Cyberpunk squad tactics: feasibility and technology plan

Working title: TBD. Date: 2026-12-12. Status: direction agreed; graybox prototype under way (see "Decisions so far").

## TL;DR

- **Feasible**, with one big caveat: scope. The mechanics are well understood and none need exotic tech. What kills projects like this is city scale plus emergent systems plus four platforms plus multiplayer all at once.
- **Recommendation:** a headless, deterministic simulation core written in **TypeScript**, with a thin, swappable renderer (**Three.js with an orthographic isometric camera**, placeholder boxes). The browser is the primary target; desktop and mobile come from wrapping the web build. The same sim package runs on a Node server for online play later.
- **Netcode path:** build the sim deterministic from day one (fixed tick, integer math, seeded RNG), but ship online as **server-authoritative with snapshot interpolation**, not lockstep. Determinism buys replays, tests and desync detection; server authority buys late join, flaky mobile connections and cheat resistance.
- **Escape hatch:** if profiling shows the sim can't hold its budget on a mid-range phone, move hot systems (pathfinding, crowds, line of sight) to Rust compiled to WebAssembly behind the same interface. WebAssembly scalar float math is deterministic apart from NaN bit patterns [16], so this doesn't break determinism.
- **First milestone:** a mechanics-only vertical slice: one city block, four agents, civilians, police escalation, persuasion, one mission, played in a desktop browser and on a phone.

---

## Decisions so far (Dec 12)

- **Solo build with agents.** Tooling stays light and text-first: everything is checkable from the command line (`npm run check`), so agents can verify their own work.
- **Mechanics and control first.** Graphics, animation and sound are out of scope until the controls feel right. Placeholders are gray cubes in a gray box city.
- **The first priorities are** pathfinding, intelligent dispatch (who goes where), group formations, and above all the camera and control UX on touch and mouse/keyboard: tilt anywhere between top-down and isometric, rotate, fast pan, jump to any place, zoom. A claustrophobic or slow camera is treated as a defect.
- **3D with a rotatable camera**, perspective by default with an orthographic toggle (answers open question 4).
- **TypeScript sim core**, deterministic, separate from rendering and covered by tests (open question 8, as recommended).
- **Still open:** real-time versus pause or slow motion (the prototype offers pause and ¼×–2× so it can be felt both ways), campaign versus multiplayer first (the plan keeps campaign first), and where the long-term repo lives.

---

## 1. Where the originality line sits

Game rules and methods of play aren't protected by copyright; names, titles' expression, rules text, art and other expression can be [17][18]. Trademarks (the original series name, its corporations, gadget names) are a separate issue and still owned by their holders.

**Carry forward:** mechanics, structure, mood (noir, corporate dystopia, morally grey squad work), the feel of real-time squad control in a living city.

**Do not carry forward:** series or product names, corporation names, character names, gadget names, weapon names that are distinctive to the originals, mission or map layouts, art, music, UI layout and iconography, logos, marketing that calls it a remake or uses the original names. Write every mechanic in our own terms (examples below use placeholder names).

Precedent: *Satellite Reign* (5 Lives Studios, Unity) was a successful, openly acknowledged spiritual successor that kept the squad-in-an-open-city structure and added non-violent approaches [19].

This is not legal advice; get a quick IP review before any public release or crowdfunding.

---

## 2. Core mechanics worth keeping

What made the originals work was **systemic play**: a small number of rules (squad, crowd, police, weapons, persuasion) that interact in a city, so the player authors their own outcomes. The design goal is to keep that and remove the friction.

| Mechanic | Why it worked | What modern players expect |
|---|---|---|
| **Small squad, real time** (4 agents, individual or group orders) | Fast, tense, readable; one player controls a lot of force. | Box/drag select, squad hotkeys, formations, waypoint queues, a tactical slow-motion or pause, clear order feedback. |
| **Live agent modulation** (our term: *overclock* — per-agent dials trading accuracy, speed and perception now for a cost later) | A moment-to-moment risk lever that isn't just "click faster". | Readable meters, a visible cost (heat, crash, recovery time), sensible defaults so it's optional on touch. |
| **Persuasion / recruitment** (our term: *neural override* — convert civilians, guards, police, even rival agents into followers) | Snowballing, emergent, funny and dark; lets the player solve missions without killing. | Clear rules on who can be converted and why (a power threshold scaled by current followers), follower AI that doesn't get stuck, a cap so it doesn't trivialise missions. |
| **Augmentation + research** (limbs, organs, implants; a funded research tree) | Long-term progression that changes how agents play, not just numbers. | Meaningful build choices, respec cost, visible effect in missions. |
| **Weapons with real trade-offs** | Positioning and loadout matter more than aim. | Range/accuracy/area/ammo trade-offs, loot from fallen enemies, friendly-fire and collateral as a real cost. |
| **A living city** (civilians, traffic, vehicles you can take, police that escalate) | The city reacts; actions have visible consequences. | Panic that spreads believably, police escalation in stages with a cool-down, vehicles as tools, crowds that don't block the player. |
| **Reactive, destructible environment** | Explosions and collateral feel weighty. | Destructible props and cover, chain reactions, cover that degrades. Full building destruction is optional and expensive; scope it late. |
| **Open-city missions with multiple approaches** | Assassinate, extract, persuade, eliminate, escort, in a space you can approach any way. | Stealth and non-lethal routes, hacking as a second layer (see Satellite Reign [19]), optional objectives, mid-mission checkpoints. |
| **Corporate / territory metagame** | Missions feed a world map: territory, tax, unrest, research money. | A compact, legible strategic layer; unrest and revolt as consequences of greed; no busywork. |
| **Scanner / minimap with targets** | Lets a real-time game be played at the right zoom. | Overlay modes (threat, hackable, persuadable), off-screen indicators. |

**The friction to remove:** pathfinding that snags on corners and crowds; agents who stand still under fire; unclear line of sight and cover; mouse-only controls; save-scumming as the only safety net; a metagame that is spreadsheet chores.

**Touch controls (design hypothesis to test in the slice):**
- Tap agent to select, tap ground to move, drag from agent for a path, two-finger pan and pinch zoom.
- Long-press on a target or object opens a small radial menu (attack, persuade, use, take vehicle).
- Agents auto-target with a player-set priority (threats first, nearest, designated target) and a per-agent stance (hold fire, return fire, aggressive). This is what makes touch viable: the player directs, agents execute.
- Slow-motion while a command menu is open in single-player.

---

## 3. Engine and framework comparison

Constraints: one codebase for browser, desktop and mobile; mechanics-first iteration; a simulation that can run headless on a server for online play; easy for coding agents to work in. Versions and statuses are as of December 2026, checked against the sources listed.

| | Web export | Mobile | Headless sim / server reuse | Determinism control | Multiplayer path | Agent-friendliness | Main risk |
|---|---|---|---|---|---|---|---|
| **Godot 4.7** (June 2026) | WebGL 2 via Compatibility renderer only; no WebGPU yet; wasm64 added in 4.7 [1]. Single-threaded export since 4.3 avoids COOP/COEP header requirements and fixes Apple playback issues [2]. **C# web export still not shipped** (prototype only) [3][4]. | Good native Android/iOS; 4.7 added a stable Android build environment and built-in virtual joystick [1]. | Headless mode exists, but game logic tends to live in the scene tree unless you enforce separation. | Floats in GDScript; you'd have to discipline it yourself. | Built-in high-level multiplayer API. | Medium: text scene files, but much work happens in the editor. | GDScript-only on web; sim entangled with nodes. |
| **Unity 6.x → 7** | Web runs on desktop browsers and iOS Safari 15+ / Android Chrome [5]; WebGPU has been experimental since 6.1, with documented limitations [6]. No raw sockets on web; Netcode packages handle web transport [7]. | Excellent native mobile. | Dedicated server builds are mature. | C# floats; determinism needs fixed-point or a framework. | Netcode for GameObjects / Entities. | Low: editor-centric, binary-ish assets; Unity 7 adds a CLI and an MCP for agents [8]. | Heavy web builds; Unity 7 beta Dec 2026, release Q1 2027 [8], so a version move lands mid-project. |
| **Bevy (Rust)** | WebGL 2 or WebGPU via wasm [9]. | Android supported (GameActivity) [9]; iOS isn't covered in the feature docs checked. | Excellent: ECS without a renderer runs anywhere. | Strong: Rust, fixed-point crates, WASM float determinism [16]. | **Lightyear**: prediction, rollback, interpolation, WebTransport for wasm [10]. | High for code; no shipped editor [11]. | Pre-1.0 churn: 0.18 (Jan 2026), 0.19 (Jun), 0.20 (Oct) [12], and ecosystem crates track each release [10]. |
| **TypeScript web stack** (Phaser 4 / PixiJS v8 / Three.js / Babylon) | Native: it *is* the web. Phaser 4 shipped in April 2026 with a rewritten WebGL renderer [13]; PixiJS v8 supports WebGPU and WebGL [14]. | Via PWA, or a native wrapper (Capacitor) for stores. | Excellent: the same package runs in Node, a Web Worker, or the browser main thread. | Good if disciplined: JS `+ - * /` are exact IEEE doubles, but 22 of 37 `Math` functions are implementation-approximated and differ across engines and even V8 versions [20][21]. Use integers / own trig. | Colyseus 0.17 (Feb 2026) for rooms and state sync [15], or a custom Node server. WebTransport is Baseline since Safari 26.4 (March 2026) [22]. | **Highest**: plain text, huge training corpus, fast test loop. | Performance ceiling for big crowds on mobile; WebView quirks on iOS. |
| **Headless sim core + thin renderer** (architecture, any language) | Depends on renderer. | Depends on renderer. | By design. | By design. | By design: server runs the core. | High: the core is a library with a CLI. | Discipline: the boundary must stay clean. |

**Navigation libraries:** `recast-navigation-js` is a WebAssembly port of Recast/Detour with navmesh generation, tiled navmesh, temporary obstacles, off-mesh links and crowd simulation, running in Node and browsers [23]. Because it's WASM, its float math is deterministic across platforms for the same binary [16], which makes it usable inside a deterministic sim.

### Verdict

- **Godot** is the best choice if you want an editor-led workflow and are happy in GDScript. It's a weaker fit here because the web target rules out C#, and the sim/scene coupling fights a headless, server-reused core.
- **Unity** is the safest for native mobile and console later, but it's the heaviest on the web, the least agent-friendly, and a major version lands during the project.
- **Bevy** is the strongest technical fit for a deterministic ECS sim with good netcode, but you'd pay a breaking-change tax roughly every quarter and build your own tooling.
- **TypeScript with a headless core** gives the fastest mechanics iteration, one language from browser to server, and the best agent ergonomics. Its weakness (raw performance) is addressable with data-oriented code, workers, simulation level of detail, and a Rust/WASM escape hatch for hot systems.

**Pick: TypeScript headless sim core + Three.js renderer.** Revisit at the end of Phase 2 using the performance budget below.

Why Three.js (orthographic camera, box primitives) over a 2D isometric sprite renderer for the placeholder phase: the GPU handles depth, so you skip isometric draw-order sorting; camera rotation and multi-level streets come free; and swapping in real art later is a renderer-only change. Phaser or PixiJS remain good choices if you later decide on a strictly 2D look.

---

## 4. Recommended architecture

### 4.1 Package layout

```
repo/
  .context/                 # persisted context: tasks, completed, decisions, ideas, notes
  packages/
    sim/                    # pure TS, zero DOM/Node deps. The game.
      src/core/             # tick loop, world, entities, RNG, fixed-point math, hashing
      src/systems/          # movement, perception, combat, persuasion, police, crowd, ...
      src/content/          # data: weapons, augments, research, unit archetypes (JSON/TS)
      test/                 # unit, property, golden-replay tests
    protocol/               # command and snapshot types, (de)serialisation
    client/                 # input, camera, Three.js renderer, UI; reads sim state only
    server/                 # Node authoritative host (Phase 5)
    tools/
      sim-cli/              # run scenarios headless, dump traces, diff state, bisect desyncs
      scenarios/            # YAML/JSON scenario files used by tests and agents
  apps/
    web/                    # PWA shell
    desktop/                # wrapper (Tauri or Electron), Phase 4
    mobile/                 # wrapper (Capacitor), Phase 4
```

Tasks, decisions and notes live in `.context/` per Chris's persisted-context convention; no separate tracker.

### 4.2 Simulation model

- **Fixed tick, 20 Hz.** The renderer interpolates between the last two sim states at display rate. 20 Hz is plenty for squad tactics and halves bandwidth versus 40.
- **Input is commands, stamped with a tick.** `MoveTo(agentIds, point)`, `Attack(agentId, target)`, `Persuade(...)`, `SetStance(...)`, `SetOverclock(...)`. The client never mutates sim state directly. This one rule is what makes replays, tests, AI bots and netcode all the same code path.
- **Data-oriented ECS, lightweight.** Entities are integer ids; components are struct-of-arrays in typed arrays (`Int32Array` etc.); systems are functions run in a fixed, explicit order. Use a small library (bitECS-style) or hand-roll ~300 lines. Avoid object-per-entity class hierarchies: they're slow on mobile and hard to snapshot.
- **The whole world state is serialisable** to a byte buffer, and hashable. Snapshot = save game = netcode baseline = test fixture.
- **Determinism rules (enforced by lint + CI):**
  - Positions and most quantities in integers (for example millimetres, or Q16.16 fixed-point in `Int32`). No `Math.sin/cos/atan2/pow/exp` in `sim`; use lookup tables or a vendored deterministic implementation [21], or fixed-point math throughout [25][26].
  - One seeded PRNG (PCG32 or xoshiro128 on 32-bit ints) owned by the world; systems draw from it in fixed order. No `Math.random`, `Date.now`, `performance.now` in `sim`.
  - Iterate entities in id order, never in hash-map or set order that depends on non-deterministic insertion.
  - Per-tick state hash, logged; a desync detector diffs two state dumps and names the first differing component (this is what Frontier built for a shipped lockstep RTS and cited as essential [24]).

### 4.3 City scale: pathfinding, crowds, perception

- **World representation:** a tile grid with height levels (streets, sidewalks, interiors, walkways), plus a navmesh generated from it for agents. Grid for gameplay queries (cover, line of sight, zones); navmesh for movement.
- **Agents and key NPCs:** navmesh paths (Recast via WASM [23]) with hierarchical search for long routes. Smooth with string-pulling.
- **Crowds and police convergence:** flow fields on the grid toward shared goals (exits, a disturbance, the squad). One field serves hundreds of units.
- **Local avoidance:** simple steering or reciprocal velocity obstacles in fixed-point; Detour's crowd is an option if it stays inside WASM.
- **Simulation level of detail:** full simulation within a radius of the squad (and of any active threat); beyond that, civilians and traffic are abstracted (spawned/despawned on density targets, moved along lanes at low tick rate). This is the main lever for mobile performance.
- **Perception and line of sight:** grid raycasts with a per-tick budget and caching; alert states propagate through a "noise" field so panic and police response spread without every unit checking every other.
- **Police escalation:** a district-level heat value driven by observed crimes, decaying over time; thresholds unlock response tiers. Simple, legible, tunable.

**Performance budget (to validate in Phase 2):** 500 active simulated entities, sim step under 8 ms at 20 Hz on a mid-range phone, sim running in a Web Worker so the render thread stays smooth. If this fails after data-oriented optimisation, port the offending system to Rust/WASM.

### 4.4 Netcode path

**Recommendation: server-authoritative, command-based, with snapshot interpolation. Keep lockstep as a later option, not the plan.**

| | Lockstep | Server-authoritative snapshots |
|---|---|---|
| Bandwidth | Tiny (inputs only) | Higher; manageable with deltas and interest management |
| Latency feel | Input delay for everyone, set by the slowest peer | Smooth; squad orders tolerate 100–150 ms easily |
| Late join / reconnect | Hard (needs state transfer + catch-up) | Easy (send a snapshot) |
| Mobile networks | Fragile: one stalled peer stalls all | Robust |
| Cheating | Map hacks trivial (everyone has full state) | Server controls what each client sees |
| Determinism requirement | Absolute, across every browser and device | Only for replays/tests; server is the truth |

Squad tactics is order-driven, like an RTS, so prediction matters far less than in a shooter. Plan:

1. **Co-op first.** Each player commands their own agents. The server runs `packages/sim` in Node, receives commands, broadcasts delta snapshots filtered to what each player's agents can perceive.
2. **Client feedback without full prediction:** show the order marker and path immediately; start the agent's move animation optimistically; reconcile when the snapshot arrives. Add true prediction for the player's own agents only if playtests ask for it.
3. **Transport:** WebSocket first (works everywhere). Add WebTransport datagrams for snapshots later; it's now supported in all major browsers [22].
4. **Server framework:** Colyseus [15] for rooms, matchmaking and reconnection, or a thin custom Node host. Either way, game state is the sim's own buffer, not the framework's schema.
5. **Self-host early test servers** on the existing TrueNAS / Tailscale setup.
6. **PvP later**, as a separate mode with its own balance; asymmetric corporate-rivalry missions fit the theme.

**Design constraint from multiplayer:** pause doesn't exist online. Decide early how co-op handles the single-player pause/slow-motion (vote pause, per-player slow-motion bubble, or none).

### 4.5 Keeping it testable and agent-friendly

- `sim` has no rendering, DOM or network dependency. Everything about the game is reachable from `sim-cli`:
  ```
  sim-cli run scenarios/police-escalation.yaml --ticks 1200 --trace events.jsonl --hash-every 20
  sim-cli diff a.state b.state
  sim-cli replay match-0042.replay --until-tick 3110 --dump
  ```
- **Scenario files** describe a map stub, units, scripted commands and assertions (`expect: civilian_panic_count >= 10 by tick 200`). Agents can add a mechanic by writing a scenario first, then the system.
- **Test layers:** unit tests per system; property tests (fast-check) on invariants (no unit inside walls, health bounds, conservation of ammo); golden replays whose final hash is frozen; cross-runtime determinism CI that runs the same replay in Node and in headless Chromium, Firefox and WebKit (Playwright) and compares hashes.
- **Bot players:** scripted squad AIs that play missions headless thousands of times to surface balance problems (for example, persuasion snowball rates).
- **Decision records** in `.context/decisions/` for every rule that affects determinism or balance.

---

## 5. Feasibility

### 5.1 Biggest risks

1. **Scope.** A living city, emergent systems, metagame, four platforms and online play is a studio-sized wish list. Mitigation: the vertical slice below is deliberately tiny; every later phase has an exit test.
2. **Fun of emergent systems.** Persuasion snowballing, police escalation and crowd panic can easily become trivial or chaotic. Mitigation: bots and scenario metrics from Phase 1; playtest every phase.
3. **Touch controls for real-time squad micro.** Unproven. Mitigation: test on a phone in Phase 2, not Phase 4; lean on stances and auto-targeting.
4. **Mobile performance in JavaScript at city scale.** Mitigation: data-oriented sim in a worker, simulation level of detail, a measured budget, Rust/WASM escape hatch.
5. **Determinism drift.** One stray `Math.sin` or map iteration silently breaks replays. Mitigation: lint bans, per-tick hashing, cross-browser CI from the first week.
6. **iOS WebView and store wrapping.** Mitigation: PWA first; wrap only when needed; test Safari continuously.
7. **Art debt later.** Placeholder visuals are right for now, but readability (who is a cop, what is cover) needs a minimal visual language early.

### 5.2 Phased plan

Each phase ends with a concrete exit test. No durations are given; size depends on the open questions below.

**Phase 0 — Decisions and skeleton**
- Answer the open questions; record answers in `.context/decisions.md`.
- Monorepo, lint rules for `sim`, CI with determinism job, empty `sim-cli`.
- Exit: `sim-cli run` executes an empty scenario and prints a stable hash in Node and three headless browsers.

**Phase 1 — Simulation spine**
- Tick loop, entity store, fixed-point math, PRNG, commands, snapshot/restore, replay record/playback, per-tick hash, desync diff.
- Grid world with levels, navmesh generation, agent movement with avoidance.
- Exit: four agents path across a test block around 50 wandering civilians; replay of a 5-minute session reproduces the identical hash everywhere.

**Phase 1.5 — Graybox: movement, dispatch and camera (in progress)**
- Procedural gray city (streets, alleys, plazas, crates, cars), A* with smoothing, formations with wall-aware slot placement, optimal slot assignment, arrive-together pacing, civilians, practice alerts.
- Camera and controls on touch, mouse and keyboard: camera puck for rotate and tilt, two-finger pan/pinch/twist, grab-the-ground pan with fling, zoom at cursor, minimap jump, jump to agent or alert, back to previous view, follow, off-screen indicators, press-and-drag facing orders, tactical pause.
- Exit: Chris can move a squad around the city on phone and desktop without fighting the camera, and every control has a keyboard and a touch path. Playtest notes go in `.context/notes.md`.

**Phase 2 — Mechanics vertical slice (first playable)**
- One city block, 4 agents, ~40 civilians, ~8 police, 3 corporate guards, 1 target.
- Mechanics: select/move/stance, line of sight and cover, two weapons, damage and death, persuasion with follower cap, police heat and two response tiers, crowd panic, one overclock dial, one mission (eliminate or extract, then reach evac), fail states.
- Three.js renderer with boxes and colour coding; minimal HUD; mouse/keyboard and touch input.
- Exit: playable start to finish in a desktop browser and on a mid-range phone; performance budget measured; five playtest sessions logged in `.context/notes.md`. Go/no-go on the TypeScript-only sim.

**Phase 3 — Depth**
- Augmentations, research tree, more weapons, vehicles, destructible props, hacking layer, 3–5 mission types, a stub territory map with tax/unrest.
- Bot-driven balance runs.
- Exit: a short campaign loop (map → mission → research → map) that's fun with placeholder art.

**Phase 4 — Platforms**
- PWA polish; desktop wrapper; mobile wrapper; save sync; controller support optional.
- Exit: same build plays on Windows/macOS/Linux, iOS and Android within budget.

**Phase 5 — Online co-op prototype**
- Node server using `sim`; WebSocket transport; delta snapshots with perception-based interest management; interpolation; reconnect.
- Exit: two players complete the slice mission together over the internet from a phone and a laptop.

**Later:** PvP mode, WebTransport, art direction, audio, content pipeline, procedural districts.

---

## 6. Open questions only Chris can answer

1. **Real-time, or real-time with pause/slow-motion?** This changes touch design and co-op rules.
2. **Single-player campaign first, or multiplayer-first?** The plan assumes campaign first with co-op as Phase 5.
3. ~~**Solo build (with agents), or a team?**~~ Answered: solo, with agents.
4. ~~**Camera and look**~~ Answered: 3D with a freely rotating and tilting camera, perspective or orthographic.
5. **How big is a mission space?** One dense block, a district, or a seamless city? This drives the whole simulation level-of-detail design.
6. **How violent and how dark?** Persuasion and civilian casualties are core to the mood; decide the tone and any rating target early.
7. **Commercial intent?** Free/hobby, or a paid release on stores? Affects licensing choices, wrappers and the IP review timing.
8. **TypeScript or Rust for the core?** (Going with TypeScript for now.) The plan recommends TypeScript for iteration speed. If you'd rather write Rust, the same architecture works with a Rust core compiled to WASM and native, and Bevy or a TS renderer on top.

---

## Sources

1. Godot 4.7 release summary (June 19, 2026): https://app.cinevva.com/news/2026-06-19-godot-4-7-released
2. Godot, "Progress report: Web export in 4.3": https://godotengine.org/article/progress-report-web-export-in-4-3/
3. Godot, "Live from GodotCon Boston: Web .NET prototype" (May 2025): https://godotengine.org/article/live-from-godotcon-boston-web-dotnet-prototype/
4. Godot proposals discussion #13076 on .NET 10 and C# web support: https://github.com/godotengine/godot-proposals/discussions/13076
5. Unity manual, Web browser compatibility: https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/intro/browsercompatibility
6. Unity, WebGPU (experimental) public access: https://discussions.unity.com/t/public-access-to-webgpu-experimental-in-unity-6-1/1572462
7. Unity manual, Web networking: https://docs.unity.com/en-us/engine/6000.5/manual/platform-specific/webgl/develop/networking.md
8. GameDev.net, "Unity 7 to launch in Q1 2027": https://gamedev.net/news/4582-unity-7-to-launch-in-q1-2027-new-engine-is-a-direct-continuation-of-unity-6/
9. Bevy 0.18.1 crate docs (web, WebGPU, Android features): https://docs.rs/bevy/0.18.1
10. Lightyear (Bevy networking): https://github.com/cBournhonesque/lightyear
11. Bevy 0.17 release notes (editor status): https://bevy.org/news/bevy-0-17/
12. Bevy news (release dates): https://bevy.org/news/
13. GameDev.net, "Phaser 4 released": https://gamedev.net/news/2759-phaser-4-released/
14. PixiJS v8 launch: https://pixijs.com/blog/pixi-v8-launches
15. Colyseus 0.17 release (Feb 2026): https://colyseus.io/blog/colyseus-017-is-here/
16. WebAssembly, Nondeterminism: https://www.webassembly.org/docs/nondeterminism/
17. U.S. Copyright Office, Games: https://www.copyright.gov/register/tx-games.html
18. ABA Landslide, "Why videogame rules are not expression protected by copyright law": https://www.americanbar.org/groups/intellectual_property_law/resources/landslide/archive/why-videogame-rules-are-not-expression-protected-copyright-law/
19. PC Gamer, "Satellite Reign: tactical action in a cyberpunk city": https://pcgamer.com/satellite-reign-tactical-action-in-a-cyberpunk-city
20. stdlib, "Whose maths is it?" (ECMAScript Math accuracy): https://dev.to/stdlib/whose-maths-is-it-knc
21. Bounce physics issue #8, Math.sin/cos divergence across V8 versions: https://codeberg.org/perplexdotgg/bounce/issues/8
22. WebRTC.ventures, "WebTransport is now Baseline" (Safari 26.4, March 2026): https://webrtc.ventures/2026/04/webtransport-is-now-baseline-what-it-means-for-real-time-media/
23. recast-navigation-js (npm): https://www.npmjs.com/package/recast-navigation
24. Pollard, "Cross-Platform Determinism", GDC 2024 (Frontier, Realms of Ruin): https://media.gdcvault.com/gdc2024/Slides/GDC+slide+presentations/Pollard_Bradley_CrossPlatformDeterminism+2024-03-26+09.34.19.pdf
25. Game Developer, "Cross-platform RTS synchronization and floating point indeterminism": https://gamedeveloper.com/programming/cross-platform-rts-synchronization-and-floating-point-indeterminism
26. mas-bandwidth/fixed (deterministic fixed-point library): https://github.com/mas-bandwidth/fixed
