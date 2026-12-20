import assert from 'node:assert';
import { generateCity } from '../js/sim/city-gen.js';
import { resolveCircle, hasLOS, clampBounds } from '../js/sim/collision.js';
import { Hunter } from '../js/sim/hunter-ai.js';
import { Game } from '../js/sim/game-state.js';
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
t('Hunter HUNT -> SEARCH when LOS broken', () => {
  const g = mkGame(); // wall a building between hunter and player
  const b = g.city.buildings[0]; g.setPlayerPose(b.x, b.z + 8, 0); g.setHunterState('HUNT', b.x, b.z - 8);
  assert.equal(hasLOS(g.hunter.x, g.hunter.z, g.player.x, g.player.z, g.city.colliders), false);
  g.step(0.1, {}); assert.equal(g.hunter.state, 'SEARCH');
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
t('relay progression + noise spike', () => {
  const g = mkGame(); const r = g.city.relays[0];
  g.setPlayerPose(r.x, r.z, 0); assert.deepEqual(g.interact(), { kind: 'relay', active: 1 });
  assert.equal(g.extractionUnlocked, false); assert.ok(g.hunter.noiseSpike > 0);
});
t('extraction unlock + escape', () => {
  const g = mkGame();
  for (const r of g.city.relays) { g.setPlayerPose(r.x, r.z, 0); g.interact(); }
  assert.equal(g.extractionUnlocked, true);
  g.setPlayerPose(g.city.extraction.x, g.city.extraction.z, 0);
  assert.equal(g.interact().kind, 'extract'); assert.equal(g.state, 'escaped');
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
console.log(`PASS ${n}/${n}`);
