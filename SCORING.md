# DEAD BLOCK — Elitist Ratchet Scoring Rubric (0–100)

Every generation is evaluated with zero manual edits by Antigravity. A candidate replaces the current champion **only if** its total score strictly exceeds `bestScore` with zero regressions on hard gates (syntax, unit tests, zero runtime errors). Otherwise, `git reset --hard` reverts cleanly to the previous champion.

| Category | Max Pts | Criteria |
|---|---:|---|
| 1. **Syntax & Module Hygiene** | 10 | All `.js`/`.mjs` files pass `node --check`; clean ES modules; `<script type="module" src="js/main.js">`; zero external CDN/npm deps; small focused modules (~80–180 lines). |
| 2. **Headless Simulation Tests** | 20 | `node tests/sim.test.mjs` passes (city determinism, AABB collision, LOS raycasting, Hunter AI state machine `PATROL→INVESTIGATE→STALK→HUNT→SEARCH`, flashlight/crouch/hiding stealth modifiers, NPC dialogue, relay progression, extraction unlock, capture, restart). |
| 3. **App Boot & Zero-Error Runtime** | 15 | `server.mjs` binds `0.0.0.0:4190`; headless Chrome loads with 0 console errors, 0 uncaught exceptions, active WebGL2 `<canvas>` > 0, `window.__DEAD_BLOCK__` API live, `metrics.json` valid. |
| 4. **Interactive Flow & Stealth Gameplay (E2E)** | 20 | Real browser/CDP checks pass: start game transitions from title to active play; movement/look updates pose; flashlight & crouch toggle; NPC interaction shows dialogue; relay activation increments counter; Hunter transitions to `STALK`/`HUNT` with elevated dread/BPM when spotting player; restart resets cleanly. |
| 5. **World Depth & Thriller Atmosphere** | 15 | Multi-block ruined downtown with distinct avenue/alley/plaza layout, flickering streetlamps, abandoned vehicles/barricades, 5 NPC survivors, 3 radio relays + extraction gate, hiding alcoves, procedural Web Audio soundscape (heartbeat/drone/footsteps), drifting ash particles. |
| 6. **Visual Craft & Video QA Gate (Gemini)** | 20 | Objective multi-view PNG + `gameplay.mp4` review via `gemini-api generate`: legible non-overlapping HUD, atmospheric post-apocalyptic fog/lighting (not black or flat untextured boxes), readable downtown architecture & street props, unmistakable Hunter silhouette in fog, visible NPC survivor & dialogue, smooth video motion, responsive `430×844` mobile layout. |
| **TOTAL** | **100** | |

## Ratchet Log
| Gen | Score | Best | Decision | Summary | Throughput |
|---|---:|---:|---|---|---|
| `gen-0` | **85.0** | **85.0** | **CHAMPION** | 10/10 syntax (14 files, 18–114 ln), 20/20 tests (17/17), 15/15 runtime (0 errors, WebGL2, 20 FPS SwiftShader), 18/20 E2E, 13/15 world, 9/20 Gemini visual gate (4/7 booleans true; dialogue overlaps controls & stays on CAUGHT, glowing road cross-stripes, blocky Hunter/NPC, sparse street detail). Self-fixed view-matrix reflection bug. | 1h11m wall (no llama-server log file) |
| `gen-1` | **93.0** | **93.0** | **CHAMPION** | **+8.0!** **7/7 Gemini gate booleans TRUE!** Visual jumped **9→14/20**. Removed `taskkill /F /IM chrome.exe` (dynamic debug port + PID-tree cleanup). Raised dialogue above hints, cleared on end states, fixed title orphan wrap, added mobile touch pad, redesigned tall gaunt Hunter & grounded NPC with type-7 shader isolation, raised sidewalks/curbs, dark weathered dashed asphalt, storefront awnings/cornices, cars, barricades, curved lamp fixtures. | 9m54s wall (+145/-66 lines) |
