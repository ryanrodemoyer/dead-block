# DEAD BLOCK — Locked Design & Technical Specification

A 3D open-world post-apocalyptic downtown exploration game and slow-burn psychological thriller built with pure ES modules, raw WebGL2, zero external CDN/npm dependencies, and a zero-dep Node `server.mjs`.

## 1. Concept & Tone
- **Title:** `DEAD BLOCK`
- **Genre:** First-person 3D open-world urban exploration & stealth survival thriller.
- **Atmosphere:** Overcast amber-slate dusk, ruined downtown grid choked with low drifting ash and thick exponential fog, flickering sodium streetlamps, boarded storefronts, rusted vehicles, distant skyline silhouettes, eerie quiet punctuated by distant metallic creaks and a rising heartbeat.
- **No combat:** Survival depends on observation, line-of-sight breaks, crouching, managing your flashlight and noise, listening to the city, and learning from scattered survivors.

## 2. World & Exploration (`js/sim/city-gen.js`)
- **Layout:** Deterministic seeded `6 × 6` downtown city block grid (world centered near `(0, 0)`):
  - Wide navigable avenues, narrow cross-alleys, a central sunken/ruined plaza landmark.
  - Multi-height brutalist/mid-century ruined buildings with solid AABB colliders, dark recessed windows (some softly backlit amber), roof parapets/cornices.
  - Environmental storytelling props: abandoned rusted cars/wrecks, concrete Jersey barricades, flickering sodium streetlamps, rubble mounds, dumpster/alcove hiding spots.
  - Perimeter blockade/fog wall clamping the player cleanly inside the district.
- **Interactables:**
  - **5 NPC Survivors** stationed across distinct downtown landmarks with eerie, fragmented dialogue lines and passive behaviors (idle/breathing/lookout/hunker/flee-if-hunter-close). Talking (`E`) reveals brief thriller dialogue and adds subtle clue context.
  - **3 Radio Relay Terminals** across distinct blocks with glowing amber/red beacon indicators. Activating (`E`) each relay takes immediate effect with a subtle noise spike (which can draw the Hunter!) and advances the objective (`Relays 0/3 → 3/3`).
  - **1 Extraction Gate** (Subway/North Overpass) that unlocks once all 3 relays are active; reaching it and pressing `E` triggers the Escape ending.
  - **Hiding Alcoves** (dark recesses/dumpsters) where crouching (`C`) dramatically reduces Hunter visibility.

## 3. Core Simulation (`js/sim/` — Zero DOM Imports)
- `js/sim/city-gen.js` — Deterministic seeded city generator (buildings, roads, lamps, wrecks, hiding spots, NPCs, relays, extraction gate, patrol graph/waypoints).
- `js/sim/collision.js` — Circle-vs-AABB resolution, segment-vs-AABB line-of-sight raycast, world bounds clamping.
- `js/sim/hunter-ai.js` — Single relentless stalker ("The Auditor") state machine:
  - `PATROL`: Moves along avenue waypoints, pauses at intersections.
  - `INVESTIGATE`: Moves toward loud noise events (sprinting, activating relays).
  - `STALK`: Spots player at range (or brighter flashlight cone), pauses to stare briefly before advancing slowly.
  - `HUNT`: Closes in faster while LOS is clear; captures player if within capture radius.
  - `SEARCH`: Moves to last-known position and sweeps nearby when player breaks LOS / hides; eventually returns to `PATROL`.
  - Never spawns within unsafe range of the player.
- `js/sim/npc-ai.js` — Survivor idle/lookout/cower/flee behaviors + proximity dialogue lookup.
- `js/sim/game-state.js` — Player movement (walk/sprint/crouch), stamina, noise emission, dread/BPM escalation, flashlight state, hiding detection, relay/extraction progression, capture/escape/restart transitions.

## 4. Controls & Gameplay Loop
- **Movement:** `WASD` / Arrow keys.
- **Look:** Mouse pointer-lock on canvas click; fallback drag-look and `Q`/`J` (turn left) / `E` wait—reserve `E` for interact, use `Q`/`R`? No, `R` is restart on end screen. Use **`Q`/`Z` or Arrow Left/Right? Better:** `WASD` move, `ArrowLeft`/`ArrowRight`/`ArrowUp`/`ArrowDown` turn/move or `J`/`L` turn left/right (plus mouse pointer-lock and drag-look). Keep `E` strictly for Interact.
- **Sprint:** `Shift` (faster, drains stamina, high noise).
- **Crouch:** `C` (slower, quiet, lower camera eye height, boosts stealth in shadows/hiding spots).
- **Flashlight:** `F` (illuminates ahead in fog/alleys, increases Hunter detection range).
- **Interact:** `E` (talk to NPC, activate relay, enter hiding alcove, trigger extraction).
- **Pause / Restart:** `Esc` pause, `R` restart when captured or escaped (or button click).

## 5. Rendering & Visual Craft (`js/gfx/`)
- **Raw WebGL2** with zero external libraries.
- Procedural shaders (`js/gfx/shaders.js`):
  - World lit shader with directional dusk sunlight, hemisphere ambient fill, exponential distance fog, dynamic point lights (nearest flickering streetlamps + Hunter eerie pale glow + relay beacons), flashlight spotlight cone, and procedural concrete/asphalt/window facade variation (no flat single-color boxes!).
  - Dusk overcast gradient sky dome.
  - Drifting ash/dust particles rendered in world space.
- Distinct readable silhouettes (`js/gfx/geometry.js`):
  - Multi-tier buildings with lit/unlit window grids and rooftop ledges.
  - Road markings/crosswalks, curbs, sidewalks, central plaza plinth.
  - Abandoned cars (body + cabin + dark wheels), barricades, streetlamp poles with glowing heads.
  - Humanoid NPCs with subtle breathing/head-turn and muted jacket colors.
  - **The Hunter:** Tall, gaunt, dark coat silhouette with pale softly glowing eyes/aura so it reads as unmistakably unsettling through the fog.
- **Atmospheric Screen Effects:** Subtle CSS/canvas vignette that deepens with dread, gentle heartbeat pulse glow when BPM is high, subtle camera head-bob and breathing sway.

## 6. Audio (`js/audio.js`)
- Procedural Web Audio API soundscape (zero external audio files), unlocked cleanly on first gesture:
  - Low wind/city drone.
  - Heartbeat thump synced to `player.bpm`.
  - Soft footsteps scaled by crouch/walk/sprint.
  - Subtle eerie tension drone rising as Hunter gets closer.
  - Relay activation static/chime and Hunter spot sting.

## 7. HUD & UI (`index.html`, `css/styles.css`, `js/ui.js`)
- Muted dark glass / worn amber-slate aesthetic, clean readable typography.
- Minimal non-cluttered layout:
  - Title overlay (`DEAD BLOCK`, atmospheric tagline, `ENTER DISTRICT` button) over the live rendered 3D downtown canvas.
  - Top center compact compass strip (N/E/S/W + nearby relay/exit bearing ticks).
  - Bottom left compact pulse BPM + stamina bar + noise/stealth indicator (`HIDDEN` / `QUIET` / `LOUD`).
  - Bottom right objective (`Relays 0/3`) + minimal key hint.
  - Contextual center-bottom interact prompt (`[E] Talk`, `[E] Activate Relay`, `[E] Extract`) + compact bottom dialogue bar when talking to an NPC.
  - Capture & Escape overlays with `Play Again` button.
- Responsive at narrow mobile viewport (`430×844`) with zero clipping or overlap.

## 8. File Size & Modularity Guardrails
- Small focused files (~80–180 lines max per file).
- Zero external CDN or npm dependencies.
- `server.mjs` binds `0.0.0.0:4190` (respecting `process.env.PORT`).

## 9. Observability & QA Contract
- Expose `window.__DEAD_BLOCK__`:
  - `getTelemetry()` → `{ fps, medianFrameMs, p95FrameMs, stepMs, gameState, errorCount, player: { x, z, yaw, pitch, stamina, crouch, flashlight, hidden, noise, dread, bpm }, hunter: { state, x, z, dist, hasLOS }, npcs: { total, nearestDist }, relays: { active, total }, extractionUnlocked }`.
  - `getSnapshot()` → full simulation snapshot for inspection.
  - Deterministic controls: `startGame()`, `setPlayerPose(x, z, yaw, pitch)`, `setHunterState(state, x, z)`, `setCrouch(bool)`, `setFlashlight(bool)`, `interact()`, `stepSim(dt, count)`, `restart()`, `getCityBounds()`, `getLandmarks()`.
- Rolling 120-frame performance tracker reporting **median** frame time (not a single spiky frame).
- `tests/sim.test.mjs` using Node built-in `node:assert` covering city generation determinism, building collision resolution, LOS raycasting (clear vs blocked), Hunter AI transitions (`PATROL → INVESTIGATE → STALK → HUNT → SEARCH`), noise/flashlight detection modifiers, hiding spot stealth, NPC interaction, relay progression, extraction unlock, capture, and restart.
- `scripts/inspect.mjs` (headless Chrome CDP via Node built-in `WebSocket` + `ffmpeg`) serving on `127.0.0.1:4190`, capturing to `artifacts/latest/`:
  - `01-title.png` (live 3D city behind title overlay)
  - `02-street.png` (first-person downtown exploration view with streetlamps, buildings, fog, flashlight)
  - `03-npc.png` (near an NPC survivor with dialogue/interact prompt visible)
  - `04-hunter.png` (Hunter stalker visible down a foggy avenue with dread/BPM elevated)
  - `05-mobile.png` (`430×844` mobile viewport)
  - `gameplay.mp4` (smooth continuous first-person exploration/stalking frames encoded with `ffmpeg`)
  - `metrics.json` (telemetry, consoleErrors, errorCount, api flag, canvas info, screenshots, video, pass flag)
  - Use headless Chrome WebGL flags: `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader` so WebGL2 renders reliably in software mode.


---

## 10. v2 Thriller Hook Addendum ("The Spice Pass" — `gen-5+`)

**Pitch:** *Zero-combat downtown stealth thriller where waking each radio relay forces a tense 5-second live signal hold while it screams into the fog, you throw scarce glass bottles (`G`) to lure a 9-foot stalking silhouette down side alleys, the streetlamps flicker out as it closes in, and holding your breath (`Space`) lets it walk inches past you — unless your lungs give out and you gasp.*

### New Interlocking Mechanics
1. **Hold-to-Tune Relays (`E` held or toggled nearby):**
   - Each relay requires **`5.0s`** of tuning within `3.4m` (`relay.progress` from `0` to `1`).
   - While tuning, noise escalates smoothly toward `1.0`, pulling The Auditor closer.
   - Stepping away or pausing tuning causes slow decay (`-0.08/s`) so players face real risk/reward decisions: finish the last 20% or abort and hide.
   - Completing a relay emits a loud radio ping, advances `phase` (`0→1→2→3`), and triggers a brief eerie radio broadcast transcript.
2. **Hold Your Breath (`Space`):**
   - Dedicated `breath` meter (`100 → 0`, drains `-30/s` when holding, recovers `+22/s` when released).
   - While holding breath: `noise` drops sharply (`×0.15`), detection range shrinks (`×0.45` when crouched/hidden), audio muffles (Web Audio low-pass filter sweep), and heartbeat pulses louder.
   - **Risk:** If `breath` hits `0` while held, the player lets out an **involuntary GASP** (`breathExhausted` hysteresis until `breath >= 35`, `noiseSpike = 1.4`, increments `stats.gasps`).
3. **Throwable Decoy Bottles (`G`):**
   - Player starts with **`3`** glass bottles (`player.decoys`).
   - Pressing `G` launches a bottle forward along the look direction; after a short flight (`~0.6s`), it **shatters** at the landing point, creating a **localized noise lure** (`hunter.investigateAt(x, z)`) that pulls The Auditor away from the player or relay.
   - Each NPC survivor can **refill `+1` bottle** (once per survivor) on interaction, giving survivors real tactical value.
4. **Live Compass Pips & Dread Glitch:**
   - Top compass bar displays subtle bearing pips for **remaining unactivated relays** (amber), the **extraction gate** when unlocked (pale green), and **static jitter/red pulse** when The Auditor is within `18m` or has LOS.
5. **Dynamic Streetlamp Blackouts & Escalating Phases:**
   - Streetlamps near The Auditor (distance `< 22m`) **stutter, dim, and flicker out** as it approaches, visually telegraphing danger through the fog.
   - Each activated relay escalates `phase` (`0→3`), slightly raising Hunter alertness and patrol/stalk speed so the final run to the north gate feels genuinely desperate.
6. **Audit Report Ending Card (Replayability & Shareable Challenge):**
   - Track run stats: `timeSurvived`, `closestCall` (min Hunter distance in meters during active play), `breathHolds`, `gasps`, `decoysThrown`, `relaysActivated`.
   - Persist `bestEscapeSec` in `localStorage` and render a terse **AUDIT REPORT** on `CAUGHT` and `ESCAPED` screens.

### Updated Observability Contract (`window.__DEAD_BLOCK__`)
- Add to `getTelemetry()` / `getSnapshot()`:
  - `player.breath`, `player.holdingBreath`, `player.breathExhausted`, `player.decoys`
  - `tuning`: `{ relayId, progress, active }`
  - `phase`, `stats`, `radioTranscript`
  - `compass`: `{ relays: [{ id, bearingDeg, dist, active }], extraction: { bearingDeg, dist, unlocked } }`
- Add deterministic test controls: `throwDecoy()`, `setHoldBreath(bool)`, `setTuning(bool)`.
