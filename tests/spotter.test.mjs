import assert from 'node:assert';
import { Game } from '../js/sim/game-state.js';
import { Spotter, SPOTTER_SM, SPOTTER_DETECTION_RANGE, SPOTTER_LOCK_TIME, SPOTTER_COOLDOWN_TIME } from '../js/sim/spotter-ai.js';
import { edgeClearance } from '../js/sim/city-gen.js';
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', n, name); };
const mkGame = () => { const g = new Game(1337); g.start(); return g; };
const parkHunter = (g) => g.setHunterState('PATROL', -110, -110);
// Place spotter on open road x=-36 facing -z (yaw 0), player straight ahead.
const faceNorth = (s) => { s.x = -36; s.z = 36; s.yaw = 0; s.baseYaw = 0; s.sweepT = 0; s.state = 'PATROL'; s.wpi = 0; s.lockTimer = 0; s.cooldown = 0; s.active = true; };
const idlePlayer = (g) => { g.player.crouch = false; g.player.flashlight = false; g.player.holdingBreath = false; };

t('SPOTTER_SM covers all 5 states with valid targets', () => {
  const states = ['PATROL', 'LOCKING', 'REPORT', 'COOLDOWN', 'INVESTIGATE'];
  assert.deepEqual(Object.keys(SPOTTER_SM).sort(), [...states].sort());
  for (const [from, evs] of Object.entries(SPOTTER_SM)) for (const to of Object.values(evs)) assert.ok(states.includes(to), `${from} -> ${to}`);
});

t('initial spawn clearance: 2 spotters, 1 active, away from spawn', () => {
  for (const seed of [1337, 20261221, 42, 999]) {
    const g = new Game(seed); g.start();
    assert.equal(g.spotters.length, 2);
    assert.equal(g.spotters[0].active, true); assert.equal(g.spotters[1].active, false);
    for (const s of g.spotters) {
      assert.equal(s.state, 'PATROL'); assert.equal(s.lastPing, null); assert.equal(s.cooldown, 0);
      assert.ok(edgeClearance(s.x, s.z, g.city.colliders) >= 0.5 - 1e-9, `seed ${seed} spotter ${s.id} clearance ${edgeClearance(s.x, s.z, g.city.colliders)}`);
      assert.ok(Math.hypot(s.x, s.z - 104) > 30, 'spotter too close to player spawn');
      for (const wp of s.waypoints) assert.ok(edgeClearance(wp.x, wp.z, g.city.colliders) >= 0.5 - 1e-9, 'waypoint inside collider');
    }
    const snap = g.snapshot();
    assert.equal(snap.spotters.length, 2);
    assert.deepEqual(Object.keys(snap.spotters[0]).sort(), ['active', 'cooldown', 'id', 'lastPing', 'lockProgress', 'state', 'x', 'yaw', 'z']);
    assert.equal(snap.spotters[0].active, true); assert.equal(snap.spotters[1].active, false);
  }
});

t('cone + LOS triggers LOCKING, player behind does not', () => {
  const g = mkGame(); parkHunter(g); const s = g.spotters[0]; faceNorth(s); idlePlayer(g);
  g.setPlayerPose(-36, 26, 0); // 10m ahead, flashlight off => range 16
  g.step(0.1, {}); assert.equal(s.state, 'LOCKING'); assert.equal(s.lockTimer, 0);
  const g2 = mkGame(); parkHunter(g2); const s2 = g2.spotters[0]; faceNorth(s2); idlePlayer(g2);
  g2.setPlayerPose(-36, 46, 0); // behind the lens
  g2.step(0.1, {}); assert.equal(s2.state, 'PATROL');
});

t('stealth modifiers shorten detection range', () => {
  const g = mkGame(); const s = g.spotters[0];
  const base = { crouch: false, flashlight: false, holdingBreath: false };
  assert.equal(s.detectionRange(base), SPOTTER_DETECTION_RANGE * 0.8);
  assert.equal(s.detectionRange({ ...base, flashlight: true }), SPOTTER_DETECTION_RANGE);
  assert.ok(Math.abs(s.detectionRange({ ...base, crouch: true }) - SPOTTER_DETECTION_RANGE * 0.8 * 0.65) < 1e-9);
  assert.ok(Math.abs(s.detectionRange({ ...base, holdingBreath: true }) - SPOTTER_DETECTION_RANGE * 0.8 * 0.75) < 1e-9);
  assert.ok(Math.abs(s.detectionRange({ crouch: true, flashlight: false, holdingBreath: true }) - 7.8) < 1e-9);
  // Behavioural: 15m is seen standing but not crouched (range 13 vs 16).
  const tryAt = (crouch) => { const gg = mkGame(); parkHunter(gg); const ss = gg.spotters[0]; faceNorth(ss); idlePlayer(gg); gg.player.crouch = crouch; gg.setPlayerPose(-36, 21, 0); gg.step(0.1, {}); return ss.state; };
  assert.equal(tryAt(false), 'LOCKING'); assert.equal(tryAt(true), 'PATROL');
});

t('breaking LOS aborts LOCKING back to PATROL', () => {
  const g = mkGame(); parkHunter(g); const s = g.spotters[0]; faceNorth(s); idlePlayer(g);
  g.setPlayerPose(-36, 26, 0); g.step(0.1, {}); assert.equal(s.state, 'LOCKING');
  const b = g.city.buildings[0];
  g.setPlayerPose(b.x, b.z + 8, 0); s.x = b.x; s.z = b.z - 8; s.yaw = Math.PI; s.baseYaw = Math.PI; // building blocks LOS
  g.step(0.1, {}); assert.equal(s.state, 'PATROL'); assert.equal(s.lockTimer, 0);
});

t('holding LOS for 0.8s reports, pings Hunter to INVESTIGATE, then COOLDOWN', () => {
  const g = mkGame(); parkHunter(g); const s = g.spotters[0]; faceNorth(s); idlePlayer(g);
  g.setPlayerPose(-36, 26, 0);
  let steps = 0; while (s.state !== 'REPORT' && steps++ < 20) g.step(0.1, {});
  assert.equal(s.state, 'REPORT'); assert.ok(steps <= 10, `reported after ${steps} steps`);
  assert.equal(s.lockProgress, 1);
  assert.deepEqual(s.lastPing, { x: -36, z: 26, time: g.time });
  assert.equal(g.hunter.state, 'INVESTIGATE');
  assert.ok(Math.hypot(g.hunter.target.x + 36, g.hunter.target.z - 26) < 1e-9);
  assert.equal(g.lastEvent, 'spotter_ping');
  g.step(0.1, {}); // REPORT is a 1-tick pulse
  assert.equal(s.state, 'COOLDOWN'); assert.equal(s.cooldown, SPOTTER_COOLDOWN_TIME);
});

t('10s cooldown prevents spam-locking', () => {
  const g = mkGame(); parkHunter(g); const s = g.spotters[0]; faceNorth(s); idlePlayer(g);
  g.setPlayerPose(-36, 26, 0);
  for (let i = 0; i < 12 && s.state !== 'COOLDOWN'; i++) g.step(0.1, {});
  assert.equal(s.state, 'COOLDOWN');
  for (let i = 0; i < 5; i++) g.step(0.1, {}); // player still in cone
  assert.equal(s.state, 'COOLDOWN'); assert.equal(s.lockTimer, 0); assert.ok(s.cooldown < SPOTTER_COOLDOWN_TIME && s.cooldown > 8);
  s.cooldown = 0.05; g.step(0.1, {}); assert.equal(s.state, 'PATROL'); assert.equal(s.cooldown, 0);
});

t('decoy shatter within 35m pulls PATROL spotter to INVESTIGATE', () => {
  const g = mkGame(); parkHunter(g); const s = g.spotters[0];
  s.x = 20; s.z = 92; s.yaw = Math.PI; s.baseYaw = Math.PI; s.state = 'PATROL'; s.active = true; // facing away from player
  g.setPlayerPose(0, 100, 0); idlePlayer(g); // bottle shatters ~ (0,92), 20m from spotter
  assert.ok(g.throwDecoy());
  for (let i = 0; i < 10 && g.bottles.length; i++) g.step(0.1, {});
  assert.equal(g.bottles.length, 0); assert.ok(g.lastShatter);
  assert.equal(s.state, 'INVESTIGATE');
  assert.ok(Math.hypot(s.target.x - g.lastShatter.x, s.target.z - g.lastShatter.z) < 1e-9);
});

t('2nd spotter wakes on extractionUnlocked', () => {
  const g = mkGame(); parkHunter(g);
  assert.equal(g.spotters[1].active, false);
  g.extractionUnlocked = true; g.step(0.1, {});
  assert.equal(g.spotters[1].active, true);
  assert.equal(g.snapshot().spotters[1].active, true);
});

t('dormant spotter does not update; Spotter never captures/damages', () => {
  const g = mkGame(); const s = g.spotters[1]; const x0 = s.x, z0 = s.z;
  g.setPlayerPose(s.x, s.z - 5, 0); g.step(0.1, {});
  assert.equal(s.x, x0); assert.equal(s.z, z0); assert.equal(s.state, 'PATROL');
  assert.ok(!('capture' in Spotter.prototype) && !('damage' in Spotter.prototype));
});

t('restart resets spotters cleanly', () => {
  const g = mkGame(); const s = g.spotters[0]; s.state = 'COOLDOWN'; s.cooldown = 9; s.lastPing = { x: 1, z: 2, time: 3 };
  const before = g.spotters.map((x) => ({ x: x.x, z: x.z }));
  g.extractionUnlocked = true; g.step(0.1, {}); assert.equal(g.spotters[1].active, true);
  g.restart();
  assert.equal(g.spotters.length, 2);
  assert.deepEqual(g.spotters.map((x) => [x.id, x.state, x.active, x.lastPing, x.cooldown, x.lockTimer]), [[0, 'PATROL', true, null, 0, 0], [1, 'PATROL', false, null, 0, 0]]);
  assert.deepEqual(g.spotters.map((x) => ({ x: x.x, z: x.z })), before);
  assert.equal(g.extractionUnlocked, false);
});
t('gen-27 Clerk ping during HUNT bumps stare and keeps HUNT (receiveReport)', () => {
  const g = mkGame(); const s = g.spotters[0]; faceNorth(s); idlePlayer(g);
  g.setPlayerPose(-36, 26, 0);
  g.setHunterState('HUNT', -36, 34); // 8m away, clear LOS: stays in HUNT, stare stays 0
  let steps = 0; while (s.state !== 'REPORT' && steps++ < 20) g.step(0.1, {});
  assert.equal(s.state, 'REPORT');
  assert.equal(g.hunter.state, 'HUNT', `ping must not reset state, got ${g.hunter.state}`);
  assert.ok(Math.abs(g.hunter.stare - 0.35) < 1e-9, `stare bump expected, got ${g.hunter.stare}`);
  assert.deepEqual(g.hunter.lastKnown, { x: -36, z: 26 });
  assert.equal(g.lastEvent, 'spotter_ping');
});
t('gen-29 bottle shatter interrupts LOCKING / REPORT / COOLDOWN into INVESTIGATE', () => {
  assert.equal(SPOTTER_SM.LOCKING.DECOY, 'INVESTIGATE');
  assert.equal(SPOTTER_SM.REPORT.DECOY, 'INVESTIGATE');
  assert.equal(SPOTTER_SM.COOLDOWN.DECOY, 'INVESTIGATE');
  // Bottle integration from LOCKING: lock, then shatter within 35m.
  const g = mkGame(); parkHunter(g); const s = g.spotters[0]; faceNorth(s); idlePlayer(g);
  g.setPlayerPose(-36, 26, 0);
  g.step(0.1, {}); assert.equal(s.state, 'LOCKING');
  g.setPlayerPose(-36, 30, 0); // 6m ahead: bottle lands ~(-36,22), within 35m of the Clerk
  assert.ok(g.throwDecoy());
  g.setPlayerPose(110, 110, 0); // out of the cone so INVESTIGATE is not re-seen into LOCKING
  let guard = 0; while (g.bottles.length && guard++ < 20) g.step(0.1, {});
  assert.equal(g.bottles.length, 0); assert.ok(g.lastShatter);
  assert.equal(s.state, 'INVESTIGATE', `expected INVESTIGATE, got ${s.state}`);
  assert.deepEqual(s.target, { x: g.lastShatter.x, z: g.lastShatter.z });
  // Direct decoy entry from REPORT and COOLDOWN (game-state shatter loop uses investigateAt).
  for (const from of ['REPORT', 'COOLDOWN']) {
    const gg = mkGame(); const ss = gg.spotters[0]; ss.active = true; ss.state = from;
    assert.equal(ss.investigateAt(10, 20), true, `${from} should decoy to INVESTIGATE`);
    assert.equal(ss.state, 'INVESTIGATE'); assert.deepEqual(ss.target, { x: 10, z: 20 });
  }
});
console.log(`PASS ${n}/${n}`);
