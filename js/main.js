import { Game } from './sim/game-state.js';
import { Renderer } from './gfx/renderer.js';
import { AudioEngine } from './audio.js';
import { UI } from './ui.js';
const canvas = document.getElementById('gl');
let game, renderer, audio, ui, errorCount = 0;
window.addEventListener('error', (e) => { errorCount++; console.error(e.message); });
const _seedParam = new URLSearchParams(location.search).get('seed');
const SEED = _seedParam === 'daily' ? Number(new Date().toISOString().slice(0, 10).replace(/-/g, '')) : (_seedParam !== null && _seedParam !== '' && Number.isFinite(Number(_seedParam)) ? Number(_seedParam) : 1337);
const keys = new Set(); const touch = { fwd: false, back: false, left: false, right: false, sprint: false, breath: false }; let dragging = false, lastX = 0, lastY = 0, locked = false;
document.querySelectorAll('#touch button').forEach((b) => {
  const act = (down) => { const t = b.dataset.t;
    if (t in touch) touch[t] = down;
    else if (down) { if (t === 'crouch') game?.setCrouch(!game.player.crouch); if (t === 'flash') game?.setFlashlight(!game.player.flashlight); if (t === 'interact' && game?.state === 'playing') game.interact(); if (t === 'bottle' && game?.state === 'playing') game.throwDecoy(); } };
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); act(true); });
  b.addEventListener('pointerup', () => act(false)); b.addEventListener('pointerleave', () => act(false)); b.addEventListener('pointercancel', () => act(false));
});
function resize() { const dpr = Math.min(devicePixelRatio || 1, 2); canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr; }
addEventListener('resize', resize); resize();
try {
  game = new Game(SEED);
  renderer = new Renderer(canvas); renderer.build(game.city);
  audio = new AudioEngine();
  ui = new UI({ start: () => { audio.unlock(); game.start(); }, restart: () => game.restart(), resume: () => { if (game.state === 'paused') game.state = 'playing'; }, toggleMute: () => { audio.unlock(); return audio.toggleMute(); } });
} catch (e) { errorCount++; console.error(e); }
function input() {
  return { forward: keys.has('KeyW') || keys.has('ArrowUp') || touch.fwd, back: keys.has('KeyS') || keys.has('ArrowDown') || touch.back,
    left: keys.has('KeyA') || touch.left, right: keys.has('KeyD') || touch.right, sprint: keys.has('ShiftLeft') || keys.has('ShiftRight') || touch.sprint, holdBreath: keys.has('Space') || touch.breath,
    turnLeft: keys.has('ArrowLeft') || keys.has('KeyJ'), turnRight: keys.has('ArrowRight') || keys.has('KeyL') };
}
addEventListener('keydown', (e) => {
  if (e.repeat) return; keys.add(e.code);
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'Escape') { if (game.state === 'playing') game.state = 'paused'; else if (game.state === 'paused') game.state = 'playing'; document.exitPointerLock?.(); }
  if (e.code === 'KeyC') game.setCrouch(!game.player.crouch);
  if (e.code === 'KeyF') game.setFlashlight(!game.player.flashlight);
  if (e.code === 'KeyE' && game.state === 'playing') { audio.unlock(); const r = game.interact(); if (r?.kind === 'relay') audio.relay(); }
  if (e.code === 'KeyG' && game.state === 'playing') { audio.unlock(); game.throwDecoy(); }
  if (e.code === 'KeyR' && (game.state === 'captured' || game.state === 'escaped')) game.restart();
});
addEventListener('keyup', (e) => keys.delete(e.code));
canvas.addEventListener('click', () => { audio.unlock(); if (game.state === 'playing' && !locked) canvas.requestPointerLock?.(); });
document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === canvas; });
document.addEventListener('mousemove', (e) => {
  if (locked && game.state === 'playing') { game.player.yaw += e.movementX * 0.0026; game.player.pitch = Math.max(-1.2, Math.min(1.2, game.player.pitch + e.movementY * 0.0022)); }
});
canvas.addEventListener('pointerdown', (e) => { if (e.target.closest?.('#touch button')) return; dragging = true; lastX = e.clientX; lastY = e.clientY; canvas.setPointerCapture?.(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  if (dragging && game.state === 'playing') { game.player.yaw += (e.clientX - lastX) * 0.005; game.player.pitch = Math.max(-1.2, Math.min(1.2, game.player.pitch + (e.clientY - lastY) * 0.004)); lastX = e.clientX; lastY = e.clientY; }
});
const endDrag = () => (dragging = false);
addEventListener('pointerup', endDrag); addEventListener('pointercancel', endDrag);
// Perf tracker: rolling 120 frames, median + p95.
const frames = [];
function record(ms) { frames.push(ms); if (frames.length > 120) frames.shift(); }
function percentile(p) { if (!frames.length) return 0; const s = [...frames].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; }
let last = performance.now(); let prevState = 'title';
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000); last = now; record(dt * 1000);
  if (game.state === 'playing') { const before = game.hunter.state; game.step(dt, input()); if (game.hunter.state === 'HUNT' && before !== 'HUNT') audio.sting(); }
  if (game.state === 'captured' && prevState !== 'captured') { audio.sting(); const f = document.getElementById('flash'); if (f) { f.style.opacity = '0.85'; setTimeout(() => { f.style.opacity = '0'; }, 120); } }
  prevState = game.state;
  const p = game.player;
  const hd = Math.hypot(game.hunter.x - p.x, game.hunter.z - p.z);
  const sway = hd < 20 ? (1 - hd / 20) : 0;
  const eyeY = (p.crouch ? 1.1 : 1.65) + (p.moving ? Math.sin(now * 0.011) * 0.035 : Math.sin(now * 0.0012) * 0.012) + sway * Math.sin(now * 0.004) * 0.06;
  const pitchBefore = p.pitch;
  if (sway > 0) p.pitch = Math.max(-1.2, Math.min(1.2, p.pitch + sway * Math.sin(now * 0.0031) * 0.012));
  try { renderer.render(game, now / 1000, [p.x, eyeY, p.z]); } catch (e) { errorCount++; }
  p.pitch = pitchBefore;
  audio?.update(game, dt, now / 1000);
  ui?.update(game);
}
if (game) requestAnimationFrame(loop);
window.__DEAD_BLOCK__ = {
  getTelemetry() {
    const p = game.player, s = game.snapshot();
    return { seed: game.city.seed, fps: frames.length ? Math.round(1000 / (percentile(0.5) || 16.7)) : 0, medianFrameMs: +percentile(0.5).toFixed(2), p95FrameMs: +percentile(0.95).toFixed(2), stepMs: 0, gameState: game.state, errorCount, logs: { found: game.stats.logsFound || 0, total: (game.city.logs || []).length }, player: { x: p.x, z: p.z, yaw: p.yaw, pitch: p.pitch, stamina: p.stamina, crouch: p.crouch, flashlight: p.flashlight, hidden: p.hidden, noise: p.noise, dread: p.dread, bpm: p.bpm, breath: p.breath, holdingBreath: p.holdingBreath, breathExhausted: p.breathExhausted, decoys: p.decoys }, tuning: s.tuning, phase: s.phase, stats: s.stats, radioTranscript: s.radioTranscript, compass: s.compass, hunter: s.hunter, npcs: { total: game.npcs.length, nearestDist: Math.min(...game.npcs.map((n) => Math.hypot(n.x - p.x, n.z - p.z))) }, relays: { active: game.city.relays.filter((r) => r.active).length, total: 3 }, extractionUnlocked: game.extractionUnlocked };
  },
  getSnapshot() { return game.snapshot(); },
  startGame() { audio?.unlock(); game.start(); },
  setPlayerPose(x, z, yaw = 0, pitch = 0) { game.setPlayerPose(x, z, yaw, pitch); },
  setHunterState(state, x, z) { game.setHunterState(state, x, z); },
  setCrouch(v) { game.setCrouch(v); },
  setFlashlight(v) { game.setFlashlight(v); },
  interact() { return game.interact(); },
  throwDecoy() { return game.throwDecoy(); },
  setHoldBreath(v) { game.setHoldBreath(v); },
  setTuning(v) { game.setTuning(v); },
  stepSim(dt, count = 1, inp = {}) { for (let i = 0; i < count; i++) game.step(dt, inp); return game.snapshot(); },
  restart() { game.restart(); },
  getCityBounds() { return game.city.bounds; },
  getLandmarks() { return { npcs: game.npcs.map((n) => ({ id: n.id, name: n.name, x: n.x, z: n.z })), relays: game.city.relays.map((r) => ({ id: r.id, x: r.x, z: r.z })), logs: (game.city.logs || []).map((l) => ({ id: l.id, x: l.x, z: l.z, collected: l.collected })), flares: game.city.flares || [], extraction: game.city.extraction, hidingSpots: game.city.hidingSpots }; },
};
