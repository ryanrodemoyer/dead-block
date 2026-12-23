// State-machine tests for Hunter AI + Game lifecycle. Zero dependencies.
// Run: node tests/sm.test.mjs [--mermaid]
import assert from 'node:assert';
import { Game } from '../js/sim/game-state.js';
import { Hunter, HUNTER_SM, hunterDist } from '../js/sim/hunter-ai.js';
import { hasLOS } from '../js/sim/collision.js';

const SEED = 1337;
const mkGame = () => { const g = new Game(SEED); g.start(); return g; };
const tuneRelay = (g, r, secs = 5.2) => {
  // Park the Hunter far away so tuning noise cannot capture the player mid-charge.
  g.setHunterState('PATROL', -90, -90);
  g.setPlayerPose(r.x, r.z, 0);
  g.setTuning(true);
  for (let i = 0; i < Math.round(secs / 0.1); i++) g.step(0.1, { tune: true });
  g.setTuning(false);
};

if (process.argv.slice(2).includes('--mermaid')) {
  console.log('```mermaid');
  console.log('stateDiagram-v2');
  console.log('  [*] --> PATROL');
  console.log('  PATROL --> INVESTIGATE : hear noise');
  console.log('  PATROL --> STALK : sees player');
  console.log('  INVESTIGATE --> STALK : sees player');
  console.log('  INVESTIGATE --> PATROL : arrived and waited');
  console.log('  STALK --> HUNT : stare exceeds threshold');
  console.log('  STALK --> SEARCH : lost sight');
  console.log('  HUNT --> SEARCH : lost sight');
  console.log('  SEARCH --> STALK : sees player');
  console.log('  SEARCH --> PATROL : arrived and waited');
  console.log('  HUNT --> [*] : captured');
  console.log('  PATROL --> [*]');
  console.log('```');
  console.log('```mermaid');
  console.log('stateDiagram-v2');
  console.log('  [*] --> title');
  console.log('  title --> playing : start');
  console.log('  playing --> playing : restart');
  console.log('  playing --> escaped : interact at north gate with 3 relays');
  console.log('  playing --> captured : Hunter catches player');
  console.log('  escaped --> playing : restart');
  console.log('  captured --> playing : restart');
  console.log('```');
}

const results = [];
const t = (name, fn) => {
  try { fn(); results.push({ name, ok: true }); console.log('ok', name); }
  catch (err) { results.push({ name, ok: false, err }); console.log('FAIL', name, '-', err.message); }
};

// 1. All five Hunter states reachable via real Game/Hunter simulation.
t('Hunter: PATROL is the initial state', () => {
  const g = mkGame();
  assert.equal(g.hunter.state, 'PATROL');
  assert.ok(g.hunter instanceof Hunter);
  const fresh = new Hunter(g.city, 36, 54);
  assert.equal(fresh.state, 'PATROL');
});

t('Hunter: PATROL -> INVESTIGATE on loud sprinting', () => {
  const g = mkGame();
  g.setPlayerPose(-90, -70, 0);
  g.setHunterState('PATROL', -90, -90);
  g.step(0.1, { forward: true, sprint: true });
  assert.equal(g.hunter.state, 'INVESTIGATE');
});

t('Hunter: INVESTIGATE -> STALK on sight', () => {
  const g = mkGame();
  g.setPlayerPose(-90, -84, 0);
  g.setHunterState('INVESTIGATE', -90, -90);
  g.step(0.1, {});
  assert.equal(g.hunter.state, 'STALK');
});

t('Hunter: STALK -> HUNT after sustained stare (natural, no stare preset)', () => {
  const g = mkGame();
  g.setPlayerPose(0, 90, 0);
  g.setHunterState('STALK', 0, 80); // 10m away, clear sightline on the road
  let guard = 0;
  while (g.hunter.state === 'STALK' && guard++ < 30) g.step(0.1, {});
  assert.equal(g.hunter.state, 'HUNT', `stuck in ${g.hunter.state} after ${guard} steps`);
  assert.equal(g.state, 'playing', 'player should not have been captured en route');
});

t('Hunter: HUNT -> SEARCH when line of sight is broken (after grace)', () => {
  const g = mkGame();
  const b = g.city.buildings[0];
  g.setPlayerPose(b.x, b.z + 8, 0);
  g.setHunterState('HUNT', b.x, b.z - 8);
  assert.equal(hasLOS(g.hunter.x, g.hunter.z, g.player.x, g.player.z, g.city.colliders), false);
  g.step(0.1, {});
  assert.equal(g.hunter.state, 'HUNT'); assert.ok(g.hunter.lostTimer > 0, `lostTimer=${g.hunter.lostTimer}`);
  let guard = 0; while (g.hunter.state === 'HUNT' && guard++ < 40) g.step(0.1, {});
  assert.equal(g.hunter.state, 'SEARCH');
  assert.deepEqual(g.hunter.target, { ...g.hunter.lastKnown });
  assert.equal(g.hunter.lostTimer, 0);
});

t('Hunter: STALK -> SEARCH when line of sight is broken (after grace)', () => {
  const g = mkGame();
  const b = g.city.buildings[0];
  g.setPlayerPose(b.x, b.z + 8, 0);
  g.setHunterState('STALK', b.x, b.z - 8);
  g.step(0.1, {});
  assert.equal(g.hunter.state, 'STALK'); assert.ok(g.hunter.lostTimer > 0, `lostTimer=${g.hunter.lostTimer}`);
  let guard = 0; while (g.hunter.state === 'STALK' && guard++ < 40) g.step(0.1, {});
  assert.equal(g.hunter.state, 'SEARCH');
  assert.deepEqual(g.hunter.target, { ...g.hunter.lastKnown });
  assert.equal(g.hunter.lostTimer, 0);
});

t('Hunter: all 5 states observed across one scripted run', () => {
  const seen = new Set();
  const g = mkGame(); seen.add(g.hunter.state);
  g.setPlayerPose(-90, -70, 0); g.setHunterState('PATROL', -90, -90);
  g.step(0.1, { forward: true, sprint: true }); seen.add(g.hunter.state);
  g.setPlayerPose(-90, -84, 0); g.setHunterState('INVESTIGATE', -90, -90);
  g.step(0.1, {}); seen.add(g.hunter.state);
  let guard = 0;
  while (g.hunter.state === 'STALK' && guard++ < 30) g.step(0.1, {});
  seen.add(g.hunter.state);
  const b = g.city.buildings[0];
  g.setPlayerPose(b.x, b.z + 8, 0); g.setHunterState('HUNT', b.x, b.z - 8);
  let graceGuard = 0; while (g.hunter.state === 'HUNT' && graceGuard++ < 40) g.step(0.1, {});
  seen.add(g.hunter.state);
  assert.deepEqual([...seen].sort(), ['HUNT', 'INVESTIGATE', 'PATROL', 'SEARCH', 'STALK']);
});

// 2. Restart invariant.
t('restart: relay/gasp noiseSpike, STALK/HUNT, breath hold and bottle throw all reset cleanly', () => {
  const g = mkGame();
  const fresh = mkGame();

  // Relay via instant interact -> noiseSpike > 0 on both player and Hunter.
  const r0 = g.city.relays[0];
  g.setPlayerPose(r0.x, r0.z, 0);
  assert.equal(g.interact(true).kind, 'relay');
  assert.ok(g.player.noiseSpike > 0, 'relay should spike player noise');
  assert.ok(g.hunter.noiseSpike > 0, 'relay should spike Hunter noise');
  assert.equal(g.phase, 1);

  // Breath hold -> gasp -> noiseSpike > 0 again.
  g.setPlayerPose(0, 104, 0);
  g.setHunterState('PATROL', -90, -90);
  let guard = 0;
  while (!g.player.breathExhausted && guard++ < 60) g.step(0.1, { holdBreath: true });
  assert.equal(g.stats.gasps, 1);
  assert.equal(g.lastEvent, 'gasp');
  assert.ok(g.player.noiseSpike > 0 || g.hunter.noiseSpike > 0, 'gasp should spike noise');

  // STALK then HUNT through real steps.
  g.setPlayerPose(0, 90, 0);
  g.setHunterState('STALK', 0, 80);
  guard = 0;
  while (g.hunter.state === 'STALK' && guard++ < 30) g.step(0.1, {});
  assert.equal(g.hunter.state, 'HUNT');
  g.step(0.1, {});

  // Bottle throw.
  g.setPlayerPose(0, 100, 0);
  const bottle = g.throwDecoy();
  assert.ok(bottle);
  assert.equal(g.player.decoys, 2);
  assert.equal(g.stats.decoysThrown, 1);
  assert.equal(g.bottles.length, 1);
  assert.equal(g.state, 'playing');

  g.restart();

  // Core lifecycle / player fields: identical to a freshly started game.
  assert.equal(g.state, 'playing');
  assert.equal(g.time, 0);
  assert.equal(g.phase, 0);
  assert.deepEqual(g.player, fresh.player);
  assert.equal(g.extractionUnlocked, false);
  assert.equal(g.message, '');
  assert.equal(g.activeDialogue, null);
  assert.equal(g.activeDialogueNpc, null);
  assert.equal(g.lastInteract, null);
  assert.equal(g.lastEvent, null);
  assert.equal(g.tuning, null);
  assert.equal(g.tuningOn, false);
  assert.equal(g.holdBreathOn, false);
  assert.equal(g.tuneLevel, 0);
  assert.deepEqual(g.bottles, []);
  assert.equal(g.lastShatter, null);
  assert.equal(g.radioTranscript, null);
  assert.deepEqual(g.stats, { timeSurvived: 0, closestCall: 999, breathHolds: 0, gasps: 0, decoysThrown: 0, relaysActivated: 0, logsFound: 0, sprintTime: 0, pursuitTime: { PATROL: 0, INVESTIGATE: 0, STALK: 0, HUNT: 0, SEARCH: 0 }, hearings: 0 });

  // Hunter back to seeded spawn PATROL.
  assert.equal(g.hunter.state, 'PATROL');
  assert.equal(g.hunter.x, g.city.hunterSpawn.x);
  assert.equal(g.hunter.z, g.city.hunterSpawn.z);
  assert.equal(g.hunter.yaw, 0);
  assert.equal(g.hunter.wpi, g.city.hunterStartWpi);
  assert.equal(g.hunter.timer, 0);
  assert.equal(g.hunter.stare, 0);
  assert.equal(g.hunter.target, null);
  assert.equal(g.hunter.noiseSpike, 0);
  assert.equal(g.hunter.heardCount, 0);
  assert.equal(g.hunter.lastHeardAge, Infinity);
  assert.equal(g.hunter.lostTimer, 0);
  assert.equal(g.hunter.searchPass, 0);
  assert.equal(g.hunter.decoyCooldown, 0);
  assert.equal(g.player.gaspPenalty, 0);
  assert.equal(g.player.vx, 0); assert.equal(g.player.vz, 0);
  assert.deepEqual(g.hunter.lastKnown, { x: g.city.hunterSpawn.x, z: g.city.hunterSpawn.z });

  // World state clean.
  assert.equal(g.city.relays.length, 3);
  assert.ok(g.city.relays.every((r) => r.active === false && r.progress === 0));
  assert.ok((g.city.logs || []).every((l) => l.collected === false));
  assert.ok(g.npcs.every((n) => !n.gaveDecoy));
  assert.deepEqual(g.reveal, { spotterUntil: 0, hidingUntil: 0, permanentHiding: false });
  assert.ok(g.npcs.every((n) => !n.granted), 'all NPC grants reset');
  assert.ok(Math.abs(hunterDist(g.hunter, g.player) - hunterDist(fresh.hunter, fresh.player)) < 1e-9);
});

// 3. Stamina / exhaustion invariant.
t('stamina: sprint drains to exhausted at <= 0, holds < 25, clears >= 25', () => {
  const g = mkGame();
  const dt = 1 / 60;
  g.setPlayerPose(0, 100, 0);
  let depletedAt = -1;
  let staminaAtDepletion = null;
  let guard = 0;
  while (depletedAt < 0 && guard++ < 600) {
    g.step(dt, { forward: true, sprint: true });
    if (g.player.exhausted) { depletedAt = guard; staminaAtDepletion = g.player.stamina; }
  }
  assert.ok(depletedAt > 0, 'sprinting never exhausted the player');
  assert.ok(staminaAtDepletion <= 0 || staminaAtDepletion === 0, `stamina at depletion ${staminaAtDepletion}`);
  assert.equal(staminaAtDepletion, 0, 'stamina is clamped to 0 at depletion');

  // While recovering below 25, exhaustion must persist and sprinting must not resume.
  // (The >= 25 clear check runs at the top of step(), so one extra step is
  // needed after stamina crosses 25 before the flag actually drops.)
  let sawBelow25 = false;
  guard = 0;
  while (g.player.exhausted && g.player.stamina < 25 && guard++ < 600) {
    sawBelow25 = true;
    g.step(dt, { forward: true, sprint: true });
    assert.equal(g.player.exhausted, true, `exhaustion cleared early at stamina ${g.player.stamina}`);
    assert.equal(g.player.sprinting, false, 'sprinting resumed while exhausted');
  }
  assert.ok(sawBelow25, 'recovery never observed stamina < 25');
  assert.ok(g.player.stamina >= 25, `stamina ${g.player.stamina} should be >= 25 after loop`);
  g.step(dt, {}); // top-of-step clear check now sees stamina >= 25
  assert.equal(g.player.exhausted, false, 'exhaustion did not clear at stamina >= 25');
  assert.ok(g.player.stamina >= 25);

  // And sprinting works again afterwards.
  g.step(dt, { forward: true, sprint: true });
  assert.equal(g.player.sprinting, true);
});

// 4. Relay tuning / extraction lifecycle.
t('relays: 0 -> 1 -> 2 -> 3 unlocks extraction, interact at north gate escapes', () => {
  const g = mkGame();
  assert.equal(g.phase, 0);
  assert.equal(g.extractionUnlocked, false);
  assert.equal(g.city.relays.filter((r) => r.active).length, 0);

  // Gate is sealed before any relay.
  g.setPlayerPose(g.city.extraction.x, g.city.extraction.z, 0);
  assert.equal(g.prompt().kind, 'locked');
  assert.equal(g.interact(), null);
  assert.equal(g.state, 'playing');

  for (let i = 0; i < 3; i++) {
    tuneRelay(g, g.city.relays[i]);
    assert.equal(g.city.relays[i].active, true, `relay ${i} not active`);
    assert.equal(g.phase, i + 1, `phase should be ${i + 1}`);
    assert.equal(g.stats.relaysActivated, i + 1);
    assert.equal(g.city.relays.filter((r) => r.active).length, i + 1);
    assert.equal(g.extractionUnlocked, i === 2, `extractionUnlocked wrong at phase ${i + 1}`);
    assert.ok(g.radioTranscript && g.radioTranscript.length > 5);
  }
  assert.equal(g.phase, 3);
  assert.equal(g.extractionUnlocked, true);

  g.setPlayerPose(g.city.extraction.x, g.city.extraction.z, 0);
  assert.equal(g.prompt().kind, 'extract');
  assert.equal(g.interact().kind, 'extract');
  assert.equal(g.state, 'escaped');
  assert.equal(g.activeDialogue, null);
});

// 5. gen-27: predictive hearing, relay-biased patrol, receiveReport, stamina regen.
const quietPlayer = (x, z) => ({ x, z, vx: 0, vz: 0, noise: 0, flashlight: false, crouch: false, hidden: false, holdingBreath: false });
const loudPlayer = (x, z, vx = 0, vz = 0) => ({ ...quietPlayer(x, z), vx, vz, noise: 1 });

t('gen-27 INVESTIGATE re-targets moving loud player with bounded in-bounds lead', () => {
  const g = mkGame(); g.city.colliders = [];
  const h = new Hunter(g.city, 0, 0); h.state = 'INVESTIGATE'; h.target = { x: 20, z: 0 };
  h.update(0.1, loudPlayer(20, 0, 6, 0)); // dist 20 > sight 14, < hearing 30; leadT capped at 1.2s
  assert.equal(h.state, 'INVESTIGATE');
  assert.ok(h.target.x > 20, `lead not ahead: ${JSON.stringify(h.target)}`);
  assert.ok(h.target.x <= 20 + 6 * 1.2 + 1e-9, `lead exceeds 1.2s cap: ${h.target.x}`);
  assert.ok(Math.abs(h.target.x - 27.2) < 0.01, `expected capped lead 27.2, got ${h.target.x}`);
  assert.ok(h.target.x < g.city.bounds.maxX - 1 && h.target.z < g.city.bounds.maxZ - 1 && h.target.x > g.city.bounds.minX + 1 && h.target.z > g.city.bounds.minZ + 1);
  assert.equal(h.heardCount, 1, 'distinct hearing after Infinity silence should count');
  assert.equal(h.lastHeardAge, 0);
  // Near the edge the lead must be clamped strictly inside bounds.
  h.update(0.1, loudPlayer(124, 0, 6, 0));
  assert.ok(h.target.x <= g.city.bounds.maxX - 1 + 1e-9, `out-of-bounds target ${h.target.x}`);
});

t('gen-27 SEARCH re-hears loud player and transitions back to INVESTIGATE', () => {
  assert.equal(HUNTER_SM.SEARCH.HEAR, 'INVESTIGATE');
  const g = mkGame(); g.city.colliders = [];
  const h = new Hunter(g.city, 0, 0); h.state = 'SEARCH'; h.target = { x: 0, z: 30 };
  h.update(0.1, loudPlayer(20, 0));
  assert.equal(h.state, 'INVESTIGATE'); assert.equal(h.heardCount, 1);
  assert.ok(Math.hypot(h.target.x - 20, h.target.z) < 1e-9);
});

t('gen-27 PATROL after heardCount>=2 biases toward nearest inactive relay without sticking', () => {
  const g = mkGame(); g.city.colliders = [];
  const h = new Hunter(g.city, -108, -108, 0); h.heardCount = 2;
  const seen = [];
  // Teleport to the current waypoint each round: tests advancement/dwell only.
  while (seen.length < 4) {
    const wp = g.city.waypoints[h.wpi % g.city.waypoints.length]; h.x = wp.x; h.z = wp.z;
    const before = h.wpi; let guard = 0;
    while (h.wpi === before && guard++ < 30) h.update(0.1, quietPlayer(110, 110));
    assert.notEqual(h.wpi, before, 'patrol waypoint never advanced');
    seen.push(h.wpi); const next = g.city.waypoints[h.wpi % g.city.waypoints.length];
    const relay = g.city.relays.filter((r) => !r.active).sort((a, b) => Math.hypot(a.x - wp.x, a.z - wp.z) - Math.hypot(b.x - wp.x, b.z - wp.z))[0];
    assert.ok(Math.hypot(next.x - relay.x, next.z - relay.z) <= 55, `biased waypoint ${JSON.stringify(next)} not within 55m of relay ${JSON.stringify(relay)}`);
  }
  assert.equal(seen.length, 4, `expected 4 patrol advances, got ${seen}`);
  assert.ok(new Set(seen).size > 1, `patrol stuck on single waypoint ${seen}`);
});

t('gen-27 receiveReport during HUNT/STALK updates lastKnown and bumps stare, no state reset', () => {
  const g = mkGame(); const h = new Hunter(g.city, 0, 0);
  for (const st of ['HUNT', 'STALK']) {
    h.state = st; h.stare = 0.5; h.lastKnown = { x: 1, z: 1 };
    assert.equal(h.receiveReport(5, 6), true);
    assert.equal(h.state, st); assert.deepEqual(h.lastKnown, { x: 5, z: 6 }); assert.ok(Math.abs(h.stare - 0.85) < 1e-9);
    h.stare = 1.9; h.receiveReport(7, 8); assert.equal(h.stare, 2, 'stare bump must cap at 2');
  }
  h.state = 'PATROL'; h.receiveReport(9, 9);
  assert.equal(h.state, 'INVESTIGATE'); assert.deepEqual(h.target, { x: 9, z: 9 });
});

t('gen-27 stamina regens 13/s stationary/crouched, 5/s walking upright', () => {
  const g = mkGame(); g.setHunterState('PATROL', -110, -110); g.setPlayerPose(0, 100, 0);
  g.player.stamina = 50; for (let i = 0; i < 10; i++) g.step(0.1, {});
  assert.ok(Math.abs(g.player.stamina - 63) < 1e-9, `stationary ${g.player.stamina} != 63`);
  g.player.stamina = 50; for (let i = 0; i < 10; i++) g.step(0.1, { forward: true });
  assert.ok(Math.abs(g.player.stamina - 55) < 1e-9, `walking ${g.player.stamina} != 55`);
  g.player.stamina = 50; for (let i = 0; i < 10; i++) g.step(0.1, { forward: true, crouch: true });
  assert.ok(Math.abs(g.player.stamina - 63) < 1e-9, `crouched-moving ${g.player.stamina} != 63`);
  assert.ok(g.player.vz < 0, 'player velocity should reflect actual displacement');
});

// gen-28: pursuit-memory grace, SEARCH ring sweep, radar snapshot telegraph.
t('gen-28 grace expires at ~2.5s -> SEARCH at lastKnown', () => {
  const g = mkGame(); const b = g.city.buildings[0];
  g.setPlayerPose(b.x, b.z + 8, 0); g.setHunterState('HUNT', b.x, b.z - 8);
  g.hunter.lastKnown = { x: g.player.x, z: g.player.z };
  let steps = 0; while (g.hunter.state === 'HUNT' && steps < 20) { g.step(0.25, {}); steps++; }
  assert.equal(steps, 10, `expected 10 x 0.25s steps, got ${steps}`);
  assert.equal(g.hunter.state, 'SEARCH');
  assert.deepEqual(g.hunter.target, { x: b.x, z: b.z + 8 });
  assert.equal(g.hunter.lostTimer, 0);
});

t('gen-28 crouched+hidden+stationary shortens grace to 1.2s', () => {
  const g = mkGame(); g.city.colliders = [];
  const h = new Hunter(g.city, 0, 0); h.state = 'HUNT'; h.lastKnown = { x: 20, z: 0 };
  const player = { x: 20, z: 0, vx: 0, vz: 0, noise: 0, flashlight: false, crouch: true, hidden: true, holdingBreath: false, moving: false };
  let steps = 0; while (h.state === 'HUNT' && steps < 10) { h.update(0.4, player); steps++; }
  assert.equal(h.state, 'SEARCH');
  assert.ok(steps * 0.4 <= 1.2 + 1e-9 && steps * 0.4 < 1.5, `grace took ${steps * 0.4}s`);
});

t('gen-28 capture never triggers during grace within 1.2m behind cover', () => {
  const g = mkGame();
  g.setPlayerPose(0, 1.1, 0); g.setHunterState('HUNT', 0, 0);
  g.hunter.lastKnown = { x: 0, z: 1.1 };
  g.city.colliders = [{ minX: -5, maxX: 5, minZ: 0.5, maxZ: 0.7, kind: 'building' }];
  assert.equal(hasLOS(g.hunter.x, g.hunter.z, g.player.x, g.player.z, g.city.colliders), false);
  g.step(0.1, {});
  assert.ok(g.hunter.lostTimer > 0, `lostTimer=${g.hunter.lostTimer}`);
  assert.equal(g.hunter.state, 'HUNT');
  assert.equal(g.state, 'playing', 'capture fired during grace');
});

t('gen-28 SEARCH sweeps a second point around lastKnown before PATROL', () => {
  const g = mkGame(); g.city.colliders = [];
  const h = new Hunter(g.city, 0, 0); h.state = 'SEARCH'; h.lastKnown = { x: 0, z: 0 }; h.target = { x: 0, z: 0 };
  const player = quietPlayer(110, 110);
  let sawPass1 = false;
  let guard = 0;
  while (h.state === 'SEARCH' && guard++ < 100) {
    h.update(0.1, player);
    if (h.searchPass === 1) {
      sawPass1 = true;
      assert.ok(Math.abs(Math.hypot(h.target.x, h.target.z) - 6) < 1e-6, `sweep target ${JSON.stringify(h.target)} not ~6m`);
    }
  }
  assert.ok(sawPass1, 'never entered sweep pass 1');
  assert.equal(h.state, 'PATROL');
});

t('gen-28 snapshot().hunter.lostTimer exposes active grace timer', () => {
  const g = mkGame(); const b = g.city.buildings[0];
  g.setPlayerPose(b.x, b.z + 8, 0); g.setHunterState('HUNT', b.x, b.z - 8);
  g.step(0.1, {});
  assert.ok(g.hunter.lostTimer > 0);
  assert.equal(g.snapshot().hunter.lostTimer, +g.hunter.lostTimer.toFixed(2));
  assert.ok(g.snapshot().hunter.lostTimer > 0);
});

// gen-29: emergency bottle distraction during HUNT.
t('gen-29 bottle shatter during HUNT (>=4m) distracts to INVESTIGATE, preserves lastKnown, then PATROL', () => {
  const g = mkGame();
  g.setPlayerPose(0, 100, 0);
  g.setHunterState('HUNT', 0, 80);
  g.hunter.lastKnown = { x: 123, z: 45 };
  assert.ok(g.throwDecoy());
  g.setPlayerPose(110, 110, 0); // out of sight while bottle flies
  let guard = 0; while (g.bottles.length && guard++ < 20) g.step(0.1, {});
  assert.equal(g.bottles.length, 0); assert.ok(g.lastShatter);
  assert.ok(Math.hypot(g.lastShatter.x - 0, g.lastShatter.z - 80) >= 4, `shatter ${JSON.stringify(g.lastShatter)} too close to Hunter`);
  assert.equal(g.hunter.state, 'INVESTIGATE');
  assert.deepEqual(g.hunter.target, { x: g.lastShatter.x, z: g.lastShatter.z });
  assert.deepEqual(g.hunter.lastKnown, { x: 123, z: 45 }, 'distraction must not erase memory');
  assert.ok(Math.abs(g.hunter.decoyCooldown - 1.9) < 1e-9, `decoyCooldown=${g.hunter.decoyCooldown} (2.0 armed, one 0.1s update tick elapsed)`);
  guard = 0; while (g.hunter.state !== 'PATROL' && guard++ < 100) g.step(0.1, {});
  assert.equal(g.hunter.state, 'PATROL', `stuck in ${g.hunter.state}`);
});

t('gen-29 point-blank shatter (<4m) and rapid-fire second shatter (<2s cooldown) during HUNT are ignored', () => {
  // Point-blank via a real bottle: Hunter parked on its lastKnown, ~2m from the landing.
  const g = mkGame();
  g.setPlayerPose(0, 100, 0);
  g.setHunterState('HUNT', 2, 93);
  g.hunter.lastKnown = { x: 2, z: 93 };
  assert.ok(g.throwDecoy());
  g.setPlayerPose(110, 110, 0);
  let guard = 0; while (g.bottles.length && guard++ < 20) g.step(0.1, {});
  assert.equal(g.bottles.length, 0); assert.ok(g.lastShatter);
  assert.ok(Math.hypot(g.lastShatter.x - 2, g.lastShatter.z - 93) < 4, `shatter ${JSON.stringify(g.lastShatter)} not point-blank`);
  assert.equal(g.hunter.state, 'HUNT', 'point-blank shatter should not distract');
  assert.equal(g.hunter.decoyCooldown, 0);
  // Rapid-fire: an accepted distraction arms the 2s cooldown; a second shatter
  // during HUNT inside the window is ignored (cooldown only ticks in update()).
  const g2 = mkGame(); const h = g2.hunter;
  h.state = 'HUNT'; h.x = 0; h.z = 0; h.lastKnown = { x: 9, z: 9 };
  assert.equal(h.distractAt(10, 0), true); assert.equal(h.state, 'INVESTIGATE'); assert.equal(h.decoyCooldown, 2.0);
  h.state = 'HUNT'; h.x = 0; h.z = 0; // re-enter chase before cooldown expires
  assert.equal(h.distractAt(10, 0), false);
  assert.equal(h.state, 'HUNT'); assert.equal(h.decoyCooldown, 2.0);
  assert.deepEqual(h.lastKnown, { x: 9, z: 9 });
});

const failed = results.filter((r) => !r.ok);
if (failed.length === 0) {
  console.log(`PASS ${results.length}/${results.length}`);
} else {
  console.log(`FAIL ${results.length - failed.length}/${results.length} (${failed.map((f) => f.name).join('; ')})`);
  process.exitCode = 1;
}
