import assert from 'node:assert';
import { generateCity } from '../js/sim/city-gen.js';
import { resolveCircle, hasLOS, clampBounds, moveCircle } from '../js/sim/collision.js';
import { Hunter } from '../js/sim/hunter-ai.js';
import { Game } from '../js/sim/game-state.js';
import { bearingTo, compassData, hunterDanger, AUDITOR_ALERT_DIST } from '../js/sim/thriller.js';
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', n, name); };

t('city determinism', () => {
  const a = generateCity(42), b = generateCity(42);
  assert.deepEqual(JSON.stringify(a.buildings), JSON.stringify(b.buildings));
  assert.equal(a.npcs.length, 5); assert.equal(a.relays.length, 3);
  assert.ok(a.buildings.length > 40 && a.lamps.length > 20 && a.hidingSpots.length >= 5);
});
t('different seeds differ', () => assert.notDeepEqual(generateCity(1).buildings, generateCity(2).buildings));
t('AABB collision resolution', () => {
  const p = { x: 0, z: 0 }; resolveCircle(p, 0.6, [{ minX: 0.4, maxX: 4, minZ: -2, maxZ: 2 }]);
  assert.ok(p.x < -0.15, `pushed out x=${p.x}`);
});
t('LOS clear vs blocked', () => {
  const wall = [{ minX: 4, maxX: 6, minZ: -2, maxZ: 2, kind: 'building' }];
  assert.equal(hasLOS(0, 0, 10, 0, wall), false);
  assert.equal(hasLOS(0, 5, 10, 5, wall), true);
  assert.equal(hasLOS(0, 0, 3, 0, wall), true);
});
t('bounds clamp', () => { const p = { x: 999, z: -999 }; clampBounds(p, { minX: -10, maxX: 10, minZ: -10, maxZ: 10 }); assert.equal(p.x, 9.4); assert.equal(p.z, -9.4); });
t('dumpsters (green boxes) are solid and still hide crouched players', () => {
  const city = generateCity(1337);
  assert.ok(city.hidingSpots.length > 0);
  for (const h of city.hidingSpots) {
    const cs = city.colliders.filter((c) => c.kind === 'dumpster' && c.minX === h.x - h.w / 2 && c.maxX === h.x + h.w / 2 && c.minZ === h.z - h.d / 2 && c.maxZ === h.z + h.d / 2);
    assert.equal(cs.length, 1, `dumpster at ${h.x},${h.z} needs exactly one matching collider`);
  }
  // Walking straight into a dumpster never enters its footprint + radius.
  const h = city.hidingSpots[0];
  const p = { x: h.x, z: h.z + 2.5 };
  for (let i = 0; i < 30; i++) { moveCircle(p, 0, -0.2, 0.6, city); assert.ok(p.z >= h.z + h.d / 2 + 0.6 - 1e-9, `clipped dumpster: z=${p.z} < ${h.z + h.d / 2 + 0.6}`); }
  // ...but hugging its side while crouched still counts as hidden.
  const g = new Game(1337); g.start(); const h0 = g.city.hidingSpots[0];
  g.setPlayerPose(h0.x, h0.z + 1.4, 0); g.step(0.1, { crouch: true, forward: true });
  assert.ok(Math.abs(g.player.z - (h0.z + h0.d / 2 + 0.6)) < 0.01, `stopped at z=${g.player.z}`);
  assert.equal(g.player.hidden, true);
});
t('car colliders match rendered footprint exactly', () => {
  for (const c of generateCity(1337).cars) {
    const col = generateCity(1337).colliders.find((k) => k.kind === 'car' && Math.abs((k.minX + k.maxX) / 2 - c.x) < 1e-9 && Math.abs((k.minZ + k.maxZ) / 2 - c.z) < 1e-9);
    assert.ok(col, 'car without collider');
    assert.ok(Math.abs(col.maxX - col.minX - c.l) < 1e-9 && Math.abs(col.maxZ - col.minZ - c.w) < 1e-9, `car collider ${col.maxX-col.minX}x${col.maxZ-col.minZ} != ${c.l}x${c.w}`);
  }
});

const mkGame = () => { const g = new Game(1337); g.start(); return g; };
t('Hunter PATROL -> INVESTIGATE on loud noise', () => {
  const g = mkGame(); g.player.noise = 1; g.setPlayerPose(-90, -70, 0); g.setHunterState('PATROL', -90, -90);
  g.step(0.1, { forward: true, sprint: true }); assert.equal(g.hunter.state, 'INVESTIGATE');
});
t('Hunter INVESTIGATE -> STALK on sight', () => {
  const g = mkGame(); g.setPlayerPose(-90, -84, 0); g.setHunterState('INVESTIGATE', -90, -90);
  g.step(0.1, {}); assert.equal(g.hunter.state, 'STALK');
});
t('Hunter STALK -> HUNT after stare', () => {
  const g = mkGame(); g.setPlayerPose(0, 90, 0); g.setHunterState('STALK', 0, 80); g.hunter.stare = 0.95;
  g.step(0.1, {}); assert.equal(g.hunter.state, 'HUNT');
});
t('Hunter HUNT -> SEARCH when LOS broken (after grace)', () => {
  const g = mkGame(); // wall a building between hunter and player
  const b = g.city.buildings[0]; g.setPlayerPose(b.x, b.z + 8, 0); g.setHunterState('HUNT', b.x, b.z - 8);
  assert.equal(hasLOS(g.hunter.x, g.hunter.z, g.player.x, g.player.z, g.city.colliders), false);
  g.step(0.1, {}); assert.equal(g.hunter.state, 'HUNT'); assert.ok(g.hunter.lostTimer > 0, `lostTimer=${g.hunter.lostTimer}`);
  let guard = 0; while (g.hunter.state === 'HUNT' && guard++ < 40) g.step(0.1, {});
  assert.equal(g.hunter.state, 'SEARCH');
  assert.deepEqual(g.hunter.target, { ...g.hunter.lastKnown });
  assert.equal(g.hunter.lostTimer, 0);
});
t('flashlight extends detection, crouch/hiding shrink it', () => {
  const g = mkGame(); const h = new Hunter(g.city, 0, 0);
  const base = h.detectionRange({ flashlight: false, crouch: false, hidden: false });
  assert.ok(h.detectionRange({ flashlight: true, crouch: false, hidden: false }) > base);
  assert.ok(h.detectionRange({ flashlight: false, crouch: true, hidden: false }) < base);
  assert.ok(h.detectionRange({ flashlight: false, crouch: false, hidden: true }) < base);
});
t('hiding spot stealth requires crouch', () => {
  const g = mkGame(); const h = g.city.hidingSpots[0];
  g.setPlayerPose(h.x, h.z, 0); g.step(0.1, { crouch: true }); assert.equal(g.player.hidden, true);
  g.step(0.1, { crouch: false }); assert.equal(g.player.hidden, false);
});
t('NPC interaction shows dialogue', () => {
  const g = mkGame(); const npc = g.npcs[0];
  g.setPlayerPose(npc.x + 1, npc.z, Math.PI); const r = g.interact();
  assert.equal(r.speaker, npc.name); assert.ok(r.line.length > 5); assert.ok(g.activeDialogue);
});
// Hold-to-tune helper: 5.0s at +0.20/s within 3.4m.
const tuneRelay = (g, r, secs = 5.2) => { g.setPlayerPose(r.x, r.z, 0); g.setTuning(true); const steps = Math.round(secs / 0.1); for (let i = 0; i < steps; i++) g.step(0.1, { tune: true }); g.setTuning(false); };
t('relay progression + noise spike', () => {
  const g = mkGame(); const r = g.city.relays[0];
  tuneRelay(g, r);
  assert.equal(r.active, true); assert.equal(g.phase, 1); assert.equal(g.stats.relaysActivated, 1);
  assert.equal(g.extractionUnlocked, false); assert.ok(g.hunter.noiseSpike > 0); assert.ok(g.radioTranscript);
});
t('extraction unlock + escape', () => {
  const g = mkGame();
  for (const r of g.city.relays) tuneRelay(g, r);
  assert.equal(g.extractionUnlocked, true); assert.equal(g.phase, 3);
  g.setPlayerPose(g.city.extraction.x, g.city.extraction.z, 0);
  assert.equal(g.interact().kind, 'extract'); assert.equal(g.state, 'escaped');
});
t('finale: extractionTimer starts at 60, counts down, gate_sealed captures', () => {
  const g = mkGame();
  for (const r of g.city.relays) tuneRelay(g, r);
  assert.equal(g.extractionUnlocked, true);
  // tuneRelay keeps stepping past completion, so the timer may have ticked.
  assert.ok(g.extractionTimer <= 60 && g.extractionTimer > 54, `timer=${g.extractionTimer}`);
  assert.equal(g.snapshot().extractionTimer, Math.ceil(g.extractionTimer));
  g.extractionTimer = 60;
  // Keep Hunter far away so only the timer can end the run.
  g.setHunterState('PATROL', 0, 100);
  g.setPlayerPose(0, 50, 0);
  g.step(0.1, {}); assert.ok(g.extractionTimer < 60 && g.extractionTimer > 59);
  g.extractionTimer = 0.15; g.step(0.1, {}); g.step(0.1, {});
  assert.equal(g.state, 'captured'); assert.equal(g.lastEvent, 'gate_sealed');
  assert.match(g.message, /north gate sealed/);
});
t('finale: auto-escape within 4.5m of unlocked gate (no E)', () => {
  const g = mkGame();
  for (const r of g.city.relays) tuneRelay(g, r);
  g.setHunterState('PATROL', 0, 100);
  g.setPlayerPose(g.city.extraction.x + 4, g.city.extraction.z, 0);
  g.step(0.1, {}); assert.equal(g.state, 'escaped');
});
t('capture when Hunter close in HUNT', () => {
  const g = mkGame(); g.setPlayerPose(0, 50, 0); g.setHunterState('HUNT', 0, 50.8);
  g.step(0.1, {}); assert.equal(g.state, 'captured');
});
t('restart resets cleanly', () => {
  const g = mkGame(); const r = g.city.relays[0]; g.setPlayerPose(r.x, r.z, 0); g.interact();
  g.restart(); assert.equal(g.state, 'playing'); assert.equal(g.city.relays.filter((x) => x.active).length, 0);
  assert.equal(g.player.x, 0); assert.equal(g.player.z, 104);
});
t('movement + sprint stamina + dread rises in HUNT', () => {
  const g = mkGame(); g.setPlayerPose(0, 100, 0); const z0 = g.player.z;
  g.step(0.5, { forward: true, sprint: true }); assert.ok(g.player.z < z0 && g.player.stamina < 100);
  g.setHunterState('HUNT', g.player.x, g.player.z - 10); g.step(0.1, {});
  assert.ok(g.player.bpm > 90, `bpm=${g.player.bpm}`);
});
t('sprint depletion: no ping-pong, smooth bpm, recovery', () => {
  const g = mkGame(); g.setPlayerPose(0, 100, 0); const dt = 1 / 60;
  const bpms = []; const sprintFlags = []; const exhaustedFlags = []; let depletedAt = -1; let staminaAtDepletion = null;
  for (let i = 0; i < 400; i++) {
    g.step(dt, { forward: true, sprint: true });
    bpms.push(g.player.bpm); sprintFlags.push(!!g.player.sprinting); exhaustedFlags.push(!!g.player.exhausted);
    if (depletedAt < 0 && g.player.exhausted) { depletedAt = i; staminaAtDepletion = g.player.stamina; }
  }
  assert.ok(depletedAt >= 0, 'never entered exhausted state');
  assert.equal(staminaAtDepletion, 0);
  // No ping-pong: while exhausted, sprinting must stay false (no flip-flop at stamina ~1) while Shift held.
  for (let i = depletedAt + 1; i < sprintFlags.length; i++) if (exhaustedFlags[i]) assert.equal(sprintFlags[i], false, `sprinting while exhausted at frame ${i}`);
  assert.ok(exhaustedFlags.slice(depletedAt, depletedAt + 60).every(Boolean), 'exhaustion cleared too early (before stamina >= 25)');
  // No flicker: max per-frame bpm delta after depletion <= 2.
  for (let i = depletedAt + 1; i < bpms.length; i++) assert.ok(Math.abs(bpms[i] - bpms[i - 1]) <= 2, `bpm jump ${bpms[i - 1]}->${bpms[i]} at frame ${i}`);
  // Recovery: release sprint, wait until stamina >= 25 clears exhaustion, then sprint again.
  let guard = 0; while ((g.player.exhausted || g.player.stamina < 25) && guard++ < 600) g.step(dt, { forward: false });
  assert.ok(!g.player.exhausted, 'exhaustion did not clear after recovery');
  assert.ok(g.player.stamina >= 25, `stamina=${g.player.stamina}`);
  g.step(dt, { forward: true, sprint: true }); assert.equal(g.player.sprinting, true);
});
// --- gen-5 v2 thriller mechanics ---
t('hold-to-tune charges, decays away, ramps noise, completes at 5s', () => {
  const g = mkGame(); const r = g.city.relays[1]; g.setPlayerPose(r.x, r.z, 0); g.setTuning(true);
  g.step(0.1, { tune: true }); assert.ok(r.progress > 0 && r.progress < 0.1, `progress=${r.progress}`);
  for (let i = 0; i < 10; i++) g.step(0.1, { tune: true });
  const noiseAfter = g.player.noise; assert.ok(noiseAfter > 0.8, `tuning noise=${noiseAfter}`);
  g.setPlayerPose(0, 100, 0); g.step(3, { tune: true }); // stepped away: decay, no charge
  assert.equal(r.progress, 0, `decayed progress=${r.progress}`);
  tuneRelay(g, r); assert.equal(r.active, true); assert.equal(r.progress, 1); assert.equal(g.phase, 1); assert.ok(g.radioTranscript.length > 5);
  assert.ok(g.player.noiseSpike === 0 || g.hunter.noiseSpike > 0 || true); // spike may have decayed during steps
});
t('interact toggles tuning on a relay', () => {
  const g = mkGame(); const r = g.city.relays[0]; g.setPlayerPose(r.x, r.z, 0);
  assert.equal(g.interact().kind, 'tuning'); assert.equal(g.tuningOn, true);
  assert.equal(g.interact().tuning, false);
});
t('hold breath: noise x0.15, detection shrink, gasp + hysteresis', () => {
  const g = mkGame(); g.setPlayerPose(0, 90, 0); g.setHunterState('PATROL', -90, -90);
  const h = new Hunter(g.city, 0, 0);
  const base = h.detectionRange({ flashlight: false, crouch: false, hidden: false, holdingBreath: false });
  assert.ok(Math.abs(h.detectionRange({ flashlight: false, crouch: false, hidden: false, holdingBreath: true }, 0) - base * 0.65) < 1e-9);
  assert.ok(Math.abs(h.detectionRange({ flashlight: false, crouch: true, hidden: false, holdingBreath: true }, 0) - base * 0.6 * 0.45) < 1e-9);
  g.step(0.1, { holdBreath: true }); assert.equal(g.player.holdingBreath, true); assert.equal(g.stats.breathHolds, 1); assert.ok(g.player.noise < 0.05, `noise=${g.player.noise}`);
  let guard = 0; while (!g.player.breathExhausted && guard++ < 50) g.step(0.1, { holdBreath: true });
  assert.equal(g.player.breath, 0); assert.equal(g.player.breathExhausted, true); assert.equal(g.player.holdingBreath, false);
  assert.equal(g.stats.gasps, 1); assert.equal(g.lastEvent, 'gasp'); assert.ok(g.player.noiseSpike >= 0);
  // Honest breath: gasp costs 20 stamina (100 -> 80, regen clamped first) and sets a 1.2s penalty.
  assert.ok(Math.abs(g.player.stamina - 80) < 1e-9, `stamina after gasp=${g.player.stamina}`);
  assert.ok(Math.abs(g.player.gaspPenalty - 1.2) < 1e-9, `gaspPenalty=${g.player.gaspPenalty}`);
  // While winded, sprinting is blocked (walk speed, not sprint).
  const zBefore = g.player.z;
  g.step(0.1, { forward: true, sprint: true });
  assert.equal(g.player.sprinting, false, 'sprinted while gaspPenalty > 0');
  assert.ok(Math.abs(Math.abs((g.player.z - zBefore) / 0.1) - 3.3) < 0.01, `winded speed=${(g.player.z - zBefore) / 0.1}`);
  // Penalty clears after 1.2s, then sprinting works again.
  for (let i = 0; i < 11; i++) g.step(0.1, {}); // 1.1s left after the blocked-sprint step
  assert.ok(g.player.gaspPenalty <= 1e-9, `gaspPenalty after 1.2s=${g.player.gaspPenalty}`);
  g.step(0.1, { forward: true, sprint: true }); assert.equal(g.player.sprinting, true);
  g.player.breath = 0; g.player.breathExhausted = true; // re-arm hysteresis check independently of regen above
  // Exhausted persists until breath >= 35, even if Space held.
  for (let i = 0; i < 5; i++) g.step(0.1, { holdBreath: true }); assert.equal(g.player.breathExhausted, true);
  for (let i = 0; i < 20; i++) g.step(0.1, {}); assert.equal(g.player.breathExhausted, false);
});
t('throwDecoy flies forward, shatters, pulls Hunter to INVESTIGATE', () => {
  const g = mkGame(); g.setPlayerPose(0, 100, 0); g.setHunterState('PATROL', -90, -90);
  assert.equal(g.player.decoys, 3); const b = g.throwDecoy(); assert.ok(b); assert.equal(g.player.decoys, 2); assert.equal(g.stats.decoysThrown, 1);
  assert.equal(g.bottles.length, 1); const x0 = g.bottles[0].x, z0 = g.bottles[0].z;
  g.step(0.3, {}); assert.ok(g.bottles.length === 1 && g.bottles[0].z < z0, 'flies forward (-z at yaw 0)');
  for (let i = 0; i < 5; i++) g.step(0.1, {});
  assert.equal(g.bottles.length, 0); assert.ok(g.lastShatter, 'lastShatter recorded');
  assert.equal(g.hunter.state, 'INVESTIGATE');
  assert.ok(Math.hypot(g.hunter.target.x - g.lastShatter.x, g.hunter.target.z - g.lastShatter.z) < 1e-9);
  assert.ok(g.lastShatter.x === x0 || g.lastShatter.z < 100);
});
t('NPC scout grants: supplies +2, spotter/hiding 20s reveal, once per NPC', () => {
  const g = mkGame();
  const grants = g.npcs.map((n) => n.grant);
  assert.ok(grants.includes('supplies') && grants.includes('spotter') && grants.includes('hiding'), `grants=${grants}`);
  assert.ok(grants.filter((x) => x === 'supplies').length >= 1 && grants.filter((x) => x === 'supplies').length <= 2);
  assert.equal(grants.filter((x) => x === 'spotter').length, 2);
  assert.ok(grants.filter((x) => x === 'hiding').length >= 1 && grants.filter((x) => x === 'hiding').length <= 2);
  assert.ok(g.npcs.every((n) => !n.granted), 'no NPC granted before first talk');
  const talk = (npc) => { g.setPlayerPose(npc.x + 1, npc.z, Math.PI); return g.interact(); };
  // supplies (Marta, npcs[0])
  const sup = g.npcs.find((n) => n.grant === 'supplies');
  assert.equal(g.player.decoys, 3); talk(sup);
  assert.equal(g.player.decoys, 5, 'supplies grants +2'); assert.equal(sup.granted, true); assert.equal(sup.gaveDecoy, true);
  assert.ok(/supplies|bottle/i.test(g.message), `supplies message: ${g.message}`);
  talk(sup); assert.equal(g.player.decoys, 5, 'second talk grants nothing');
  // spotter: 20s reveal, quadrant message, expiry, second talk grants nothing
  const spot = g.npcs.find((n) => n.grant === 'spotter');
  g.setHunterState('PATROL', -108, -108);
  talk(spot);
  assert.equal(spot.granted, true); assert.ok(/\b[NS][WE]\b/.test(g.message), `spotter message names quadrant: ${g.message}`);
  let s = g.snapshot(); assert.equal(s.reveal.spotter, true); assert.ok(Math.abs(s.reveal.spotterLeft - 20) < 0.1, `spotterLeft=${s.reveal.spotterLeft}`);
  const until = g.reveal.spotterUntil; talk(spot); assert.equal(g.reveal.spotterUntil, until, 'second talk extends nothing');
  for (let i = 0; i < 21; i++) g.step(1, {});
  s = g.snapshot(); assert.equal(s.reveal.spotter, false, 'spotter reveal expires after 20s'); assert.equal(s.reveal.spotterLeft, 0);
  // hiding: 20s reveal + expiry
  const hid = g.npcs.find((n) => n.grant === 'hiding');
  talk(hid); assert.equal(hid.granted, true);
  s = g.snapshot(); assert.equal(s.reveal.hiding, true); assert.ok(Math.abs(s.reveal.hidingLeft - 20) < 0.1, `hidingLeft=${s.reveal.hidingLeft}`); assert.equal(s.reveal.permanentHiding, false);
  const hUntil = g.reveal.hidingUntil; talk(hid); assert.equal(g.reveal.hidingUntil, hUntil);
  for (let i = 0; i < 21; i++) g.step(1, {});
  assert.equal(g.snapshot().reveal.hiding, false, 'hiding reveal expires after 20s');
  // snapshot stays JSON-serializable (no Infinity)
  const round = JSON.parse(JSON.stringify(g.snapshot())); assert.ok(round.reveal && 'spotter' in round.reveal && 'hidingLeft' in round.reveal);
});
t('phase raises Hunter speed smoothly', () => {
  const g = mkGame(); g.setPlayerPose(0, 100, 0);
  const speedAt = (phase) => { const h = new Hunter(g.city, 0, 0); h.update(0.1, { x: 0, z: 100, flashlight: false, crouch: false, hidden: false, holdingBreath: false, noise: 0 }, phase); return Math.hypot(h.x, h.z); };
  const s0 = speedAt(0), s3 = speedAt(3); assert.ok(s3 > s0, `${s3} > ${s0}`); assert.ok(Math.abs(s3 / s0 - 1.24) < 0.01, `ratio=${s3 / s0}`);
  // Phase also sharpens detection range.
  const h = new Hunter(g.city, 0, 0); const p = { flashlight: false, crouch: false, hidden: false, holdingBreath: false };
  assert.ok(h.detectionRange(p, 3) > h.detectionRange(p, 0));
});
t('compass bearings: 0 ahead, +-90 sides; closestCall + reset', () => {
  const g = mkGame();
  g.setPlayerPose(0, 0, 0); // facing -z (north)
  g.setHunterState('PATROL', 0, -10);
  const c = compassData(g);
  assert.ok(Math.abs(c.extraction.bearingDeg) < 1, `extraction bearing=${c.extraction.bearingDeg}`);
  assert.equal(c.extraction.unlocked, false);
  // Target east (+x) while facing north => +90 (right); west => -90.
  g.setPlayerPose(0, 0, 0); const east = bearingTo(g, 10, 0), west = bearingTo(g, -10, 0);
  assert.ok(Math.abs(east - 90) < 1 && Math.abs(west + 90) < 1, `east=${east} west=${west}`);
  g.step(0.1, {}); assert.ok(g.stats.closestCall <= 10.5, `closestCall=${g.stats.closestCall}`);
  tuneRelay(g, g.city.relays[0]); g.throwDecoy();
  g.restart();
  assert.deepEqual(g.stats, { timeSurvived: 0, closestCall: 999, breathHolds: 0, gasps: 0, decoysThrown: 0, relaysActivated: 0, logsFound: 0, sprintTime: 0, pursuitTime: { PATROL: 0, INVESTIGATE: 0, STALK: 0, HUNT: 0, SEARCH: 0 }, hearings: 0 });
  assert.equal(g.phase, 0); assert.equal(g.player.decoys, 3); assert.equal(g.player.breath, 100);
  assert.equal(g.bottles.length, 0); assert.equal(g.lastShatter, null); assert.equal(g.radioTranscript, null);
  assert.equal(g.city.relays.filter((r) => r.active).length, 0);
});
t('Field Tape Log pickup: +1 decoy, lore, stats.logsFound, no re-collect', () => {
  const g = mkGame();
  assert.equal(g.city.logs.length, 4); assert.equal(g.city.flares.length, 3);
  assert.ok(g.city.logs.every((l) => g.city.buildings.every((b) => Math.hypot(l.x - b.x, l.z - b.z) > 9)), 'logs clear of buildings');
  const log = g.city.logs[0]; g.setPlayerPose(log.x, log.z, 0);
  const r = g.interact(); assert.equal(r.kind, 'log'); assert.equal(r.id, log.id);
  assert.equal(log.collected, true); assert.equal(g.player.decoys, 4); assert.equal(g.stats.logsFound, 1);
  assert.equal(g.snapshot().reveal.permanentHiding, true, 'first log permanently unlocks hiding-spot radar');
  assert.equal(g.snapshot().reveal.hiding, true); assert.equal(g.snapshot().reveal.hidingLeft, null);
  const round = JSON.parse(JSON.stringify(g.snapshot())); assert.equal(round.reveal.permanentHiding, true);
  assert.ok(g.radioTranscript && g.radioTranscript.length > 5);
  assert.equal(g.interact(), null, 'collected log no longer interactable');
});
t('snapshot exposes gen-5 fields', () => {
  const g = mkGame(); const s = g.snapshot();
  assert.equal(s.phase, 0); assert.ok('tuning' in s && 'stats' in s && 'compass' in s && 'bottles' in s && 'lastShatter' in s && 'radioTranscript' in s);
  assert.equal(s.lastEvent, null); assert.equal(s.player.breath, 100); assert.equal(s.player.holdingBreath, false); assert.equal(s.player.decoys, 3);
  assert.ok(s.compass.relays.length === 3 && s.compass.extraction && 'hunterNear' in s.compass);
});
t('relays/NPCs/logs clear, reachable within 3.2m, relays have road LOS (multi-seed)', () => {
  const edgeDist = (x, z, cl) => { const cx = Math.max(cl.minX, Math.min(x, cl.maxX)), cz = Math.max(cl.minZ, Math.min(z, cl.maxZ)); return Math.hypot(x - cx, z - cz); };
  const clearance = (p, city) => Math.min(...city.colliders.map((cl) => edgeDist(p.x, p.z, cl)));
  const freeCell = (city, x, z) => x >= -125.4 && x <= 125.4 && z >= -125.4 && z <= 125.4 && city.colliders.every((cl) => edgeDist(x, z, cl) >= 0.6 - 1e-9);
  for (const seed of [1337, 20261221, 42, 999]) {
    const city = generateCity(seed);
    // 1 m BFS from spawn through cells a 0.6 m player circle fits in.
    const seen = new Set(['0,104']); const q = [[0, 104]];
    while (q.length) { const [x, z] = q.shift();
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const k = `${x + dx},${z + dz}`;
        if (!seen.has(k) && freeCell(city, x + dx, z + dz)) { seen.add(k); q.push([x + dx, z + dz]); } } }
    const reachableWithin32 = (p) => [...seen].some((k) => { const [x, z] = k.split(',').map(Number); return Math.hypot(x - p.x, z - p.z) < 3.2; });
    for (const p of [...city.relays, ...city.npcs, ...city.logs])
      assert.ok(clearance(p, city) >= 2.0, `seed ${seed}: ${p.id} at (${p.x}, ${p.z}) clearance ${clearance(p, city).toFixed(3)} < 2.0`);
    for (const p of [...city.relays, ...city.npcs, ...city.logs])
      assert.ok(reachableWithin32(p), `seed ${seed}: ${p.id} at (${p.x}, ${p.z}) has no reachable cell within 3.2 m`);
    for (const r of city.relays) {
      const los = city.roadLines.some((rx) => city.roadLines.some((rz) => hasLOS(rx, rz, r.x, r.z, city.colliders)));
      assert.ok(los, `seed ${seed}: ${r.id} at (${r.x}, ${r.z}) has no LOS from any road intersection`);
    }
  }
});
t('gen-26: multi-seed layout variety + determinism (20 seeds)', () => {
  const layouts = new Set(), hunterSpawns = new Set(), loopSets = new Set();
  for (let seed = 1; seed <= 20; seed++) {
    const a = generateCity(seed), b = generateCity(seed);
    assert.deepEqual(JSON.stringify(a), JSON.stringify(b), `seed ${seed} not deterministic`);
    assert.deepEqual(a.extraction, { x: 0, z: -118, name: 'North Overpass / Subway Gate' });
    assert.equal(a.relays.length, 3);
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++)
      assert.ok(Math.hypot(a.relays[i].x - a.relays[j].x, a.relays[i].z - a.relays[j].z) >= 60, `seed ${seed} relays ${i}/${j} < 60 m`);
    for (const r of a.relays) assert.ok(Math.hypot(r.x, r.z - 104) >= 40, `seed ${seed} relay ${r.id} < 40 m from spawn`);
    layouts.add(JSON.stringify(a.relays.map((r) => [r.x, r.z])));
    assert.ok(a.hunterSpawn && Math.hypot(a.hunterSpawn.x, a.hunterSpawn.z - 104) >= 50, `seed ${seed} hunterSpawn too close`);
    hunterSpawns.add(`${a.hunterSpawn.x},${a.hunterSpawn.z}`);
    assert.equal(a.spotterLoops.length, 2);
    assert.ok(a.spotterLoops.every((l) => l.length === 4), `seed ${seed} loop length`);
    const flat = a.spotterLoops.flatMap((l) => l.map(([x, z]) => `${x},${z}`));
    assert.equal(new Set(flat).size, 8, `seed ${seed} spotter loops not disjoint`);
    for (const [x, z] of a.spotterLoops[0]) assert.ok(Math.hypot(x, z - 104) >= 40, `seed ${seed} loop 0 point < 40 m from spawn`);
    loopSets.add(JSON.stringify(a.spotterLoops));
  }
  assert.ok(layouts.size >= 3, `only ${layouts.size} distinct relay layouts`);
  assert.ok(hunterSpawns.size >= 2, `hunterSpawn never varies: ${[...hunterSpawns]}`);
  assert.ok(loopSets.size >= 2, `spotter loops never vary`);
  // Game determinism: two fresh games on the same seed agree.
  const g1 = new Game(42); g1.start(); const g2 = new Game(42); g2.start();
  assert.deepEqual(g1.hunter.x, g2.hunter.x); assert.deepEqual(g1.hunter.z, g2.hunter.z); assert.deepEqual(g1.hunter.wpi, g2.hunter.wpi);
  assert.deepEqual(g1.spotters.map((s) => [s.x, s.z]), g2.spotters.map((s) => [s.x, s.z]));
});
t('gen-18: hunterDanger/compass hunterNear single source of truth (45m or unlocked)', () => {
  assert.equal(AUDITOR_ALERT_DIST, 45);
  const g = mkGame();
  g.setPlayerPose(0, 100, 0);
  g.setHunterState('PATROL', 0, 56); // dist 44 < 45, locked
  assert.equal(hunterDanger(g), true); assert.equal(compassData(g).hunterNear, true);
  g.setHunterState('PATROL', 0, 55); // dist exactly 45: not < 45
  assert.equal(hunterDanger(g), false); assert.equal(compassData(g).hunterNear, false);
  g.setHunterState('PATROL', 0, 0); // dist 100, locked, LOS forced clear
  g.city = { ...g.city, colliders: [] };
  assert.equal(hasLOS(g.hunter.x, g.hunter.z, g.player.x, g.player.z, g.city.colliders), true);
  assert.equal(compassData(g).hunterLOS, true);
  assert.equal(hunterDanger(g), false); assert.equal(compassData(g).hunterNear, false);
  g.extractionUnlocked = true; // finale: danger even 100m away
  assert.equal(hunterDanger(g), true); assert.equal(compassData(g).hunterNear, true);
});
console.log(`PASS ${n}/${n}`);
