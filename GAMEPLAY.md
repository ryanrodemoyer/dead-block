# DEAD BLOCK — How to Play

A first-person stealth survival thriller in a fog-choked, post-apocalyptic downtown. No combat. The only weapon is staying unheard, unseen, and calm.

## Premise

The lamps hum. Something tall — **The Auditor** — is auditing the fog, counting windows and writing names in a ledger. Survivors hide in a ruined 6×6 downtown of avenues, alleys, boarded storefronts, abandoned cars and dumpsters. Wake the city's dead radio network before it finds you.

## Objective

1. **Hold-to-tune all 3 radio relays** for **5 seconds** (press **E** to start, keep standing near the relay; progress decays if you step away, and tuning noise ramps up as you get closer to finishing). Find them by their **tall amber radio masts (~10 m)** with a pulsing amber beacon on top — visible down avenues and over low rubble, well above the fog — plus the compass **amber pips** and survivor clues. Completing a relay plays a radio broadcast line and spikes noise: it can draw The Auditor.
2. With all 3 relays live, the **north extraction gate** (North Overpass / Subway Gate, at the top edge of the map) unlocks.
3. Reach the gate (a **pale-green GATE pip** appears on the compass once unlocked) and press **E** to escape. If The Auditor catches you while stalking or hunting, you are **CAUGHT** — press **R** or PLAY AGAIN to restart.

## Controls

### Desktop

| Action | Key |
|---|---|
| Move forward / back / strafe | **W A S D** |
| Turn left / right | **Arrow Left / Right** or **J / L** (Arrow Up/Down also move) |
| Look | Click the canvas for mouse pointer-lock, or drag with the mouse |
| Sprint (fast, loud, drains stamina) | **Shift** |
| Crouch (slow, quiet, stealthy) | **C** |
| Flashlight (sees farther, but you are seen farther) | **F** |
| Interact — talk, activate relay, extract | **E** |
| Hold your breath (quieter, harder to spot) | **Space** (hold) |
| Throw decoy bottle | **G** |
| Pause / resume | **Esc** |
| Restart after CAUGHT / ESCAPED | **R** |

### Mobile (430×844 and similar)

Two touch clusters, both always inside the screen: **left cluster** (2×2) for movement — ◀ ▲ / ▼ ▶ — and **right cluster** (2×2) for actions — **E** interact, **C** crouch, **F** flashlight, **⚡** sprint (hold). Drag on the scene to look around.

## Stealth, Noise & the Flashlight

- **Noise** (bottom-left readout: SILENT → QUIET → LOUD, plus HIDDEN) is how The Auditor hears you. Walking is quiet, sprinting is loud, crouching is nearly silent, and activating a relay spikes your noise.
- **Crouch (C)** lowers your height, slows you, cuts your noise, and shrinks The Auditor's detection range. Crouching **inside a dark hiding alcove / dumpster** makes you HIDDEN — detection range collapses.
- **Flashlight (F)** lights alleys and fog so you can see, but it extends how far The Auditor can spot you (about 1.6×). Use it to check, then switch it off to slip past.
- Buildings block line of sight. Break sight — behind a block, a wreck, a barricade — and The Auditor loses you.

## The Auditor — 5 States

| State | What it means | What to do |
|---|---|---|
| **PATROL** | Strolling the avenue waypoints, pausing at intersections. | Cross openly but quietly; use the pauses. |
| **INVESTIGATE** | Heard something (sprinting, a relay) and is moving to check. | Stop making noise, break line of sight, or hide before it arrives. |
| **STALK** | Spotted you and is staring, closing slowly. | Break line of sight immediately — go behind cover, crouch, hide. Getting caught during STALK ends the run. |
| **HUNT** | Staring too long: it charges while it can see you. | Run (sprint, watch stamina) to cover and break sight. Do not let it reach you. |
| **SEARCH** | Lost you; sweeping your last known position. | Stay hidden and still until it gives up and returns to PATROL. |

Your **BPM** (bottom-left) climbs from ~62 as dread rises with proximity and Hunter state — a rising heartbeat and deepening vignette warn you before the fog does.

## Hold Your Breath & Decoy Bottles

- **Hold breath (Space):** while held, your noise drops sharply and The Auditor's detection range shrinks (further if you are also crouched/hidden). The **BREATH** meter appears under the BPM panel — pale blue-white while holding, and a deepened tunnel-vision vignette. Your lungs last ~3.3s: empty them and you **gasp** involuntarily — a loud noise spike that can draw The Auditor. Breath only recovers once you release, and the gasp lock clears at ~35% breath.
- **Decoy bottles (G):** throw a bottle forward; it arcs and shatters, pulling The Auditor to investigate the impact point. Watch the **Bottles** counter near Relays. Talk to a survivor (E) once per run to be given **+1 bottle**.

## Compass Pips & Lamp Blackouts

- The compass strip shows your bearing plus **amber pips** positioned by relative bearing for each unactivated relay, and a pale-green **GATE** pip when extraction unlocks. The readout also shows the nearest unactivated relay's distance (e.g. `N · 0° · RELAY 23m`, or `GATE 12m` once all 3 are live). When a relay is more than 65° away — including directly behind you — its pip clamps to the strip edge as a **◀** / **▶** arrow so you know which way to turn. A **red glitching border** means The Auditor is near or has line of sight.
- **Streetlamps black out around The Auditor:** lamps within ~22 m stutter, dim and drop out as it passes, and the whole city's flicker worsens as relays wake — a visual warning that danger is rolling down the block.

## The Audit Report

On **CAUGHT** or **ESCAPED**, the end card shows an **AUDIT REPORT**: time survived, closest call, relays woken, breath holds, gasps and bottles thrown — plus your best escape time, saved locally (**★ NEW BEST** when you beat it).

## NPC Survivors

Five survivors — **Marta, Doss, Ana, Pavel, Iris** — stand at landmarks across the district. Walk up and press **E** to talk; each line rotates and drops a clue (relay locations, hiding spots, the north gate). They idle, look out, cower or flee when The Auditor nears — if they scatter, it is close.

## Running Locally

No build step, no dependencies:

```sh
node server.mjs
```

Then open **http://localhost:4190** in a browser. Press **ENTER DISTRICT** to start. (Set `PORT` to use a different port.)

## Tips

- Activate relays one at a time, then retreat behind cover — the noise spike pulls The Auditor toward you.
- Crouch through alleys and dumpsters; sprint only across open avenues when you must.
- Flashlight on to find a relay, off to leave it.
- Watch the compass and the Relays counter (bottom-right): the gate only opens at 3/3.
