import { Game } from './sim/game-state.js';
import { Renderer } from './gfx/renderer.js';
import { AudioEngine } from './audio.js';
import { UI } from './ui.js';
const canvas = document.getElementById('gl');
let game, renderer, audio, ui, errorCount = 0;
let ai = null; // "Watch the AI" mode, loaded only when asked for (js/ai/watch.js)
window.addEventListener('error', (e) => { errorCount++; console.error(e.message); });
const params = new URLSearchParams(location.search);
const isLocal = ['localhost', '127.0.0.1', ''].includes(location.hostname);
const isDebug = isLocal || params.has('debug') || params.has('agent');
let frozen = params.get('agent') === '1' || params.get('frozen') === '1';
let lastStepMs = 0;
const _seedParam = params.get('seed');
const SEED = _seedParam === 'daily' ? Number(new Date().toISOString().slice(0, 10).replace(/-/g, '')) : (_seedParam !== null && _seedParam !== '' && Number.isFinite(Number(_seedParam)) ? Number(_seedParam) : 1337);
const keys = new Set();
// Touch state. Holds are keyed by pointerId so multi-touch fingers are
// independent and one finger lifting never releases another's button.
const touch = { fwd: false, back: false, left: false, right: false, sprint: false, breath: false };
let sprintLatched = false;
const touchPointers = new Map(); // pointerId -> data-t
let lookPointerId = null, lastX = 0, lastY = 0, locked = false;
const HOLD_ACTIONS = new Set(['fwd', 'back', 'left', 'right', 'breath']);
function syncTouchFromPointers() {
  for (const k of HOLD_ACTIONS) touch[k] = false;
  for (const t of touchPointers.values()) if (HOLD_ACTIONS.has(t)) touch[t] = true;
  touch.sprint = sprintLatched;
  document.querySelectorAll('#touch button').forEach((b) => {
    const t = b.dataset.t;
    const held = HOLD_ACTIONS.has(t) ? touch[t] : t === 'sprint' ? sprintLatched : false;
    b.classList.toggle('active', held);
    if (t === 'sprint') b.setAttribute('aria-pressed', String(sprintLatched));
  });
}
function releaseAllInputs() {
  touchPointers.clear(); lookPointerId = null; sprintLatched = false; keys.clear();
  syncTouchFromPointers();
}
function pressAction(t) {
  if (!game || game.state !== 'playing' || ai?.on) return;
  if (t === 'crouch') game.setCrouch(!game.player.crouch);
  else if (t === 'flash') game.setFlashlight(!game.player.flashlight);
  else if (t === 'interact') game.interact();
  else if (t === 'bottle') game.throwDecoy();
}
document.querySelectorAll('#touch button').forEach((b) => {
  const t = b.dataset.t;
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (e.pointerType === 'touch') document.body.classList.add('is-touch');
    // Capture: pointerup/cancel are then delivered to this button even if
    // the finger slides off it (the old pointerleave-only release stuck keys).
    try { b.setPointerCapture(e.pointerId); } catch {}
    if (HOLD_ACTIONS.has(t)) { touchPointers.set(e.pointerId, t); }
    else if (t === 'sprint') { sprintLatched = !sprintLatched; }
    else pressAction(t);
    syncTouchFromPointers();
  });
  const release = (e) => {
    if (touchPointers.delete(e.pointerId)) syncTouchFromPointers();
    // One-shot / toggle buttons need no release handling.
  };
  b.addEventListener('pointerup', release);
  b.addEventListener('pointercancel', release);
  b.addEventListener('lostpointercapture', release);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
});
// Safety net: never latch a key/hold across focus loss, tab switch, or a
// cancelled gesture (iOS Safari drops pointerup on scroll/interrupt).
addEventListener('blur', releaseAllInputs);
document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAllInputs(); });
addEventListener('pointercancel', releaseAllInputs);
document.addEventListener('contextmenu', (e) => { if (e.target.closest?.('#touch, #gl, #hud')) e.preventDefault(); });
function resize() { const dpr = Math.min(devicePixelRatio || 1, 2); canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr; }
addEventListener('resize', resize); resize();
try {
  game = new Game(SEED);
  renderer = new Renderer(canvas); renderer.build(game.city);
  audio = new AudioEngine();
  ui = new UI({ start: () => { audio.unlock(); audio?.reset?.(); game.start(); }, restart: () => { audio?.reset?.(); game.restart(); }, watch: watchAI, resume: () => { if (game.state === 'paused') game.state = 'playing'; }, toggleMute: () => { audio.unlock(); return audio.toggleMute(); } });
} catch (e) { errorCount++; console.error(e); }
async function watchAI() {
  audio.unlock(); // before any await, while the click still counts as a gesture
  try { ai ??= await (await import('./ai/watch.js')).createWatcher(() => game); }
  catch (e) { console.warn('Watch the AI could not load', e); return false; }
  audio?.reset?.(); game.start(); ai.start(); return true;
}
function input() {
  return { forward: keys.has('KeyW') || keys.has('ArrowUp') || touch.fwd, back: keys.has('KeyS') || keys.has('ArrowDown') || touch.back,
    left: keys.has('KeyA') || touch.left, right: keys.has('KeyD') || touch.right, sprint: keys.has('ShiftLeft') || keys.has('ShiftRight') || touch.sprint, holdBreath: keys.has('Space') || touch.breath,
    turnLeft: keys.has('ArrowLeft') || keys.has('KeyJ'), turnRight: keys.has('ArrowRight') || keys.has('KeyL') };
}
addEventListener('keydown', (e) => {
  if (e.target.closest?.('#aiPanel')) return;
  if (ai?.on && ['KeyC', 'KeyF', 'KeyE', 'KeyG'].includes(e.code)) return; // the AI has the controls
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return; if (!game) return; keys.add(e.code);
  if (e.code === 'Escape') { if (game.state === 'playing') { game.state = 'paused'; releaseAllInputs(); } else if (game.state === 'paused') game.state = 'playing'; document.exitPointerLock?.(); }
  if (e.code === 'KeyC' && game?.state === 'playing') game.setCrouch(!game.player.crouch);
  if (e.code === 'KeyF' && game?.state === 'playing') game.setFlashlight(!game.player.flashlight);
  if (e.code === 'KeyE' && game.state === 'playing') { audio.unlock(); const r = game.interact(); if (r?.kind === 'relay') audio.relay(); }
  if (e.code === 'KeyG' && game.state === 'playing') { audio.unlock(); game.throwDecoy(); }
  if (e.code === 'KeyR' && (game.state === 'captured' || game.state === 'escaped')) { audio?.reset?.(); game.restart(); }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
canvas.addEventListener('click', () => { audio.unlock(); if (game.state === 'playing' && !locked && !ai?.on) canvas.requestPointerLock?.(); });
document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === canvas; });
document.addEventListener('mousemove', (e) => {
  if (locked && game.state === 'playing' && !ai?.on) { game.player.yaw += e.movementX * 0.0026; game.player.pitch = Math.max(-1.2, Math.min(1.2, game.player.pitch + e.movementY * 0.0022)); }
});
// Look-drag: exactly one pointerId owns the drag. A second finger (e.g. on a
// touch button) never overwrites lastX/lastY or ends the drag.
canvas.addEventListener('pointerdown', (e) => {
  if (e.target.closest?.('#touch button')) return;
  if (lookPointerId !== null) return;
  if (e.pointerType === 'touch') document.body.classList.add('is-touch');
  lookPointerId = e.pointerId; lastX = e.clientX; lastY = e.clientY;
  try { canvas.setPointerCapture(e.pointerId); } catch {}
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== lookPointerId || !game || game.state !== 'playing' || ai?.on) return;
  game.player.yaw += (e.clientX - lastX) * 0.005;
  game.player.pitch = Math.max(-1.2, Math.min(1.2, game.player.pitch + (e.clientY - lastY) * 0.004));
  lastX = e.clientX; lastY = e.clientY;
});
const endLook = (e) => { if (e.pointerId === lookPointerId) lookPointerId = null; };
canvas.addEventListener('pointerup', endLook);
canvas.addEventListener('pointercancel', endLook);
canvas.addEventListener('lostpointercapture', endLook);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
// Perf tracker: rolling 120 frames, median + p95.
const frames = [];
function record(ms) { frames.push(ms); if (frames.length > 120) frames.shift(); }
function percentile(p) { if (!frames.length) return 0; const s = [...frames].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; }
let last = performance.now(); let prevState = 'title';
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000); last = now; record(dt * 1000);
  // Exhaustion disengages a latched mobile RUN toggle: otherwise the player
  // bounces 0 -> 25 -> 0 forever (exhausted clears at 25 stamina, sprint
  // drains it straight back to 0, re-exhausts, ...). Clear both the latched
  // flag and touch.sprint, and refresh the button's visual state.
  if (game.state === 'playing' && game.player.exhausted && touch.sprint) {
    sprintLatched = false;
    touch.sprint = false;
    const sprintBtn = document.querySelector('#touch button[data-t="sprint"]');
    if (sprintBtn) { sprintBtn.setAttribute('aria-pressed', 'false'); sprintBtn.classList.remove('active'); }
    syncTouchFromPointers();
  }
  if (game.state === 'playing' && !frozen) { const before = game.hunter.state; const t0 = performance.now(); if (game.time === 0) game.aiAssisted = false; game.step(dt, ai?.on ? ai.input(game, dt) : input()); lastStepMs = performance.now() - t0; if (game.hunter.state === 'HUNT' && before !== 'HUNT') audio.sting(); }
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
  ui?.update(game); ai?.update(game);
}
if (game) requestAnimationFrame(loop);
if (game && params.get('watch') === 'ai') watchAI();
const hudText = (id) => document.getElementById(id)?.textContent?.trim() ?? '';
const hudOverlay = () => {
  if (document.getElementById('title')?.style.display === 'flex') return 'title';
  if (document.getElementById('end')?.style.display === 'flex') return 'end';
  if (document.getElementById('pause')?.style.display === 'flex') return 'pause';
  return game.state === 'title' ? 'title' : game.state === 'paused' ? 'pause' : (game.state === 'captured' || game.state === 'escaped') ? 'end' : 'none';
};
window.__DEAD_BLOCK__ = {
  getTelemetry() {
    const p = game.player, s = game.snapshot();
    return { seed: game.city.seed, fps: frames.length ? Math.round(1000 / (percentile(0.5) || 16.7)) : 0, medianFrameMs: +percentile(0.5).toFixed(2), p95FrameMs: +percentile(0.95).toFixed(2), stepMs: +lastStepMs.toFixed(2), gameState: game.state, isDebug, frozen, errorCount, hud: { prompt: hudText('prompt'), objective: hudText('objective'), message: hudText('message'), dialogue: hudText('dialogue'), activeOverlay: hudOverlay() }, logs: { found: game.stats.logsFound || 0, total: (game.city.logs || []).length }, player: { x: p.x, z: p.z, yaw: p.yaw, pitch: p.pitch, stamina: p.stamina, crouch: p.crouch, flashlight: p.flashlight, hidden: p.hidden, noise: p.noise, dread: p.dread, bpm: p.bpm, breath: p.breath, holdingBreath: p.holdingBreath, breathExhausted: p.breathExhausted, decoys: p.decoys }, tuning: s.tuning, phase: s.phase, stats: s.stats, radioTranscript: s.radioTranscript, compass: s.compass, hunter: s.hunter, spotters: game.spotters.map((s) => ({ id: s.id, x: s.x, z: s.z, yaw: s.yaw, state: s.state, active: s.active, lockProgress: s.lockProgress })), npcs: { total: game.npcs.length, nearestDist: Math.min(...game.npcs.map((n) => Math.hypot(n.x - p.x, n.z - p.z))) }, relays: { active: game.city.relays.filter((r) => r.active).length, total: 3 }, extractionUnlocked: game.extractionUnlocked, extractionTimer: s.extractionTimer };
  },
  getSnapshot() { return game.snapshot(); },
  getPrompt() { return game.prompt?.() ?? null; },
  getLandmarks() { return { npcs: game.npcs.map((n) => ({ id: n.id, name: n.name, x: n.x, z: n.z })), relays: game.city.relays.map((r) => ({ id: r.id, x: r.x, z: r.z })), logs: (game.city.logs || []).map((l) => ({ id: l.id, x: l.x, z: l.z, collected: l.collected })), flares: game.city.flares || [], extraction: game.city.extraction, hidingSpots: game.city.hidingSpots }; },
  getCityBounds() { return game.city.bounds; },
  touchState() { return { ...touch, sprintLatched, activePointers: [...touchPointers.entries()], lookActive: lookPointerId !== null }; },
};
if (isDebug) Object.assign(window.__DEAD_BLOCK__, {
  setFrozen(v) { frozen = !!v; return frozen; },
  isFrozen() { return frozen; },
  startGame() { audio?.unlock(); audio?.reset?.(); game.start(); },
  restart() { audio?.reset?.(); game.restart(); },
  reset(seed) { game = new Game(seed ?? SEED); renderer?.build(game.city); return game.snapshot(); },
  setPlayerPose(x, z, yaw = 0, pitch = 0) { game.setPlayerPose(x, z, yaw, pitch); },
  setHunterState(state, x, z) { game.setHunterState(state, x, z); },
  setCrouch(v) { game.setCrouch(v); },
  setFlashlight(v) { game.setFlashlight(v); },
  setHoldBreath(v) { game.setHoldBreath(v); },
  setTuning(v) { game.setTuning(v); },
  interact(instant = false) { return game.interact(instant); },
  throwDecoy() { return game.throwDecoy(); },
  stepSim(dt, count = 1, inp = {}) { const t0 = performance.now(); for (let i = 0; i < count; i++) game.step(dt, inp); lastStepMs = performance.now() - t0; return game.snapshot(); },
});
