// State-machine tests for Hunter AI + Game lifecycle. Zero dependencies.
// Run: node tests/sm.test.mjs [--mermaid]
import assert from 'node:assert';
import { Game } from '../js/sim/game-state.js';
import { Hunter, hunterDist } from '../js/sim/hunter-ai.js';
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

t('Hunter: HUNT -> SEARCH when line of sight is broken', () => {
  const g = mkGame();
  const b = g.city.buildings[0];
  g.setPlayerPose(b.x, b.z + 8, 0);
  g.setHunterState('HUNT', b.x, b.z - 8);
  assert.equal(hasLOS(g.hunter.x, g.hunter.z, g.player.x, g.player.z, g.city.colliders), false);
  g.step(0.1, {});
  assert.equal(g.hunter.state, 'SEARCH');
});

t('Hunter: STALK -> SEARCH when line of sight is broken', () => {
  const g = mkGame();
  const b = g.city.buildings[0];
  g.setPlayerPose(b.x, b.z + 8, 0);
  g.setHunterState('STALK', b.x, b.z - 8);
  g.step(0.1, {});
  assert.equal(g.hunter.state, 'SEARCH');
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
  g.step(0.1, {}); seen.add(g.hunter.state);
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
  assert.deepEqual(g.hunter.lastKnown, { x: g.city.hunterSpawn.x, z: g.city.hunterSpawn.z });

  // World state clean.
  assert.equal(g.city.relays.length, 3);
  assert.ok(g.city.relays.every((r) => r.active === false && r.progress === 0));
  assert.ok((g.city.logs || []).every((l) => l.collected === false));
  assert.ok(g.npcs.every((n) => !n.gaveDecoy));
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

const failed = results.filter((r) => !r.ok);
if (failed.length === 0) {
  console.log(`PASS ${results.length}/${results.length}`);
} else {
  console.log(`FAIL ${results.length - failed.length}/${results.length} (${failed.map((f) => f.name).join('; ')})`);
  process.exitCode = 1;
}
