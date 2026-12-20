// Player movement, noise, dread/BPM, relays & extraction, endings. Zero DOM.
import { generateCity } from './city-gen.js';
import { moveCircle, hasLOS, clampBounds } from './collision.js';
import { Hunter, hunterDist } from './hunter-ai.js';
import { createNpcs, updateNpcs, nearestNpc, dialogueFor } from './npc-ai.js';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const SPAWN = { x: 0, z: 104, yaw: 0 };
export class Game {
  constructor(seed = 1337) {
    this.city = generateCity(seed);
    this.reset();
  }
  reset() {
    this.state = 'title'; this.time = 0;
    this.player = { x: SPAWN.x, z: SPAWN.z, yaw: SPAWN.yaw, pitch: 0, stamina: 100, crouch: false, flashlight: false, hidden: false, noise: 0, dread: 0, bpm: 62, bpmSmooth: 62, exhausted: false, sprinting: false, moving: false, noiseSpike: 0 };
    this.hunter = new Hunter(this.city, -90, -90);
    this.npcs = createNpcs(this.city);
    this.city.relays.forEach((r) => (r.active = false));
    this.activeDialogue = null; this.message = ''; this.extractionUnlocked = false;
    this.lastInteract = null;
  }
  start() { this.reset(); this.state = 'playing'; }
  restart() { this.start(); }
  setPlayerPose(x, z, yaw = 0, pitch = 0) {
    const p = this.player; p.x = x; p.z = z; p.yaw = yaw; p.pitch = clamp(pitch, -1.2, 1.2);
    clampBounds(p, this.city.bounds, 0.6);
  }
  setHunterState(state, x, z) {
    this.hunter.x = x; this.hunter.z = z; this.hunter.state = state;
    this.hunter.timer = 0; this.hunter.stare = 0;
    if (state === 'HUNT' || state === 'STALK') this.hunter.faceToward(this.player.x, this.player.z);
    if (state === 'SEARCH' || state === 'INVESTIGATE') this.hunter.target = { x: this.player.x, z: this.player.z };
  }
  setCrouch(v) { this.player.crouch = !!v; }
  setFlashlight(v) { this.player.flashlight = !!v; }
  nearestRelay(radius = 3.2) {
    let best = null, bd = radius;
    for (const r of this.city.relays) { const d = Math.hypot(r.x - this.player.x, r.z - this.player.z); if (d < bd) { best = r; bd = d; } }
    return best;
  }
  prompt() {
    if (this.state !== 'playing') return null;
    const n = nearestNpc(this.npcs, this.player, 2.8); if (n) return { kind: 'npc', label: `[E] Talk to ${n.npc.name}`, npc: n.npc };
    const r = this.nearestRelay(); if (r) return r.active ? null : { kind: 'relay', label: '[E] Activate Relay', relay: r };
    if (Math.hypot(this.city.extraction.x - this.player.x, this.city.extraction.z - this.player.z) < 3.5)
      return this.extractionUnlocked ? { kind: 'extract', label: '[E] Extract — North Overpass' } : { kind: 'locked', label: 'Gate sealed — activate all 3 relays' };
    return null;
  }
  interact() {
    if (this.state !== 'playing') return null;
    const pr = this.prompt(); if (!pr) return null;
    if (pr.kind === 'npc') { this.activeDialogue = dialogueFor(pr.npc); this.dialogueUntil = this.time + 6; this.lastInteract = { kind: 'npc', npc: pr.npc.id }; return this.activeDialogue; }
    if (pr.kind === 'relay') {
      pr.relay.active = true; this.player.noiseSpike = 1.2; this.hunter.noiseSpike = 1.2;
      const active = this.city.relays.filter((r) => r.active).length;
      this.extractionUnlocked = active >= 3;
      this.message = this.extractionUnlocked ? 'All relays live. The north gate is open.' : `Relay active (${active}/3). The city heard that.`;
      this.lastInteract = { kind: 'relay', id: pr.relay.id };
      return { kind: 'relay', active };
    }
    if (pr.kind === 'extract' && this.extractionUnlocked) { this.state = 'escaped'; this.activeDialogue = null; this.lastInteract = { kind: 'extract' }; return { kind: 'extract' }; }
    return null;
  }
  step(dt, input = {}) {
    if (this.state !== 'playing') return;
    this.time += dt; if (this.activeDialogue && this.time > (this.dialogueUntil || 0)) this.activeDialogue = null; const p = this.player;
    if (input.crouch !== undefined) p.crouch = !!input.crouch;
    if (input.flashlight !== undefined) p.flashlight = !!input.flashlight;
    // Look
    if (input.turnLeft) p.yaw -= 1.9 * dt;
    if (input.turnRight) p.yaw += 1.9 * dt;
    if (input.lookDx) p.yaw += input.lookDx * 0.0026;
    if (input.lookDy) p.pitch = clamp(p.pitch + input.lookDy * 0.0022, -1.2, 1.2);
    // Movement: forward = (sin yaw, -cos yaw); yaw 0 faces north (-z).
    const fwd = { x: Math.sin(p.yaw), z: -Math.cos(p.yaw) };
    const right = { x: Math.cos(p.yaw), z: Math.sin(p.yaw) };
    // Exhaustion hysteresis: once depleted, stay exhausted until stamina recovers to 25.
    if (p.exhausted && p.stamina >= 25) p.exhausted = false;
    const sprinting = !!input.sprint && !p.crouch && !p.exhausted && p.stamina > 0;
    p.sprinting = sprinting;
    const speed = p.crouch ? 1.6 : sprinting ? 6.2 : 3.3;
    let mx = 0, mz = 0;
    if (input.forward) { mx += fwd.x; mz += fwd.z; }
    if (input.back) { mx -= fwd.x; mz -= fwd.z; }
    if (input.left) { mx -= right.x; mz -= right.z; }
    if (input.right) { mx += right.x; mz += right.z; }
    p.moving = Math.hypot(mx, mz) > 0;
    if (p.moving) {
      const l = Math.hypot(mx, mz);
      moveCircle(p, (mx / l) * speed * dt, (mz / l) * speed * dt, 0.6, this.city);
    }
    p.stamina = clamp(p.stamina + (sprinting && p.moving ? -22 * dt : 13 * dt), 0, 100);
    if (sprinting && p.moving && p.stamina <= 0) p.exhausted = true;
    p.hidden = p.crouch && this.city.hidingSpots.some((h) => Math.hypot(h.x - p.x, h.z - p.z) < 2.4);
    p.noise = p.noiseSpike > 0 ? 1 : p.crouch ? 0.08 : sprinting && p.moving ? 1 : p.moving ? 0.4 : 0.02;
    if (p.noiseSpike > 0) p.noiseSpike -= dt;
    // Hunter + NPCs, dread/BPM escalation, capture.
    const d = this.hunter.update(dt, p);
    updateNpcs(this.npcs, this.hunter, dt, this.time);
    const stateWeight = { PATROL: 0, INVESTIGATE: 0.25, STALK: 0.55, HUNT: 1, SEARCH: 0.4 }[this.hunter.state] || 0;
    const proximity = clamp(1 - d / 30, 0, 1);
    p.dread = clamp(stateWeight * 0.7 + proximity * 0.45, 0, 1);
    const targetBpm = 62 + p.dread * 68 + (p.moving && sprinting ? 8 : 0);
    if (p.bpmSmooth === undefined) p.bpmSmooth = p.bpm;
    // Exponential smoothing: never snap ±8 in one frame; float internally so Math.round doesn't stall small steps.
    p.bpmSmooth += (targetBpm - p.bpmSmooth) * (1 - Math.exp(-8 * dt));
    p.bpm = Math.round(p.bpmSmooth);
    if (d < 1.2 && (this.hunter.state === 'HUNT' || this.hunter.state === 'STALK')) { this.state = 'captured'; this.activeDialogue = null; }
    return p;
  }
  snapshot() {
    const p = this.player, d = hunterDist(this.hunter, p);
    return {
      state: this.state, time: this.time,
      player: { ...p },
      hunter: { state: this.hunter.state, x: this.hunter.x, z: this.hunter.z, dist: d, hasLOS: hasLOS(this.hunter.x, this.hunter.z, p.x, p.z, this.city.colliders) },
      npcs: this.npcs.map((n) => ({ id: n.id, name: n.name, x: n.x, z: n.z, behavior: n.behavior })),
      relays: this.city.relays.map((r) => ({ id: r.id, x: r.x, z: r.z, active: r.active })),
      extractionUnlocked: this.extractionUnlocked, activeDialogue: this.activeDialogue, message: this.message,
    };
  }
}
