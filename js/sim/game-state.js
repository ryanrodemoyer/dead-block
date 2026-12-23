// Player movement, noise, dread/BPM, relays & extraction, endings. Zero DOM.
import { generateCity } from './city-gen.js';
import { moveCircle, hasLOS, clampBounds } from './collision.js';
import { Hunter, hunterDist } from './hunter-ai.js';
import { createSpotters, SPOTTER_DECOY_RADIUS } from './spotter-ai.js';
import { createNpcs, updateNpcs, nearestNpc, dialogueFor } from './npc-ai.js';
import { RADIO_LINES, freshStats, updateBreath, updateTuning, updateBottles, compassData } from './thriller.js';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const SPAWN = { x: 0, z: 104, yaw: 0 };
export class Game {
  constructor(seed = 1337) {
    this.city = generateCity(seed);
    this.reset();
  }
  reset() {
    this.state = 'title'; this.time = 0;
    this.player = { x: SPAWN.x, z: SPAWN.z, yaw: SPAWN.yaw, pitch: 0, stamina: 100, crouch: false, flashlight: false, hidden: false, noise: 0, dread: 0, bpm: 62, bpmSmooth: 62, exhausted: false, sprinting: false, moving: false, vx: 0, vz: 0, noiseSpike: 0, breath: 100, holdingBreath: false, breathExhausted: false, decoys: 3, gaspPenalty: 0 };
    const hs = this.city.hunterSpawn || { x: -108, z: -108 };
    this.hunter = new Hunter(this.city, hs.x, hs.z, this.city.hunterStartWpi || 0); // seeded spawn / first patrol waypoint
    this.npcs = createNpcs(this.city);
    this.city.relays.forEach((r) => { r.active = false; r.progress = 0; });
    this.activeDialogue = null; this.activeDialogueNpc = null; this.message = ''; this.extractionUnlocked = false; this.extractionTimer = null;
    (this.city.logs || []).forEach((l) => { l.collected = false; });
    this.lastInteract = null; this.lastEvent = null;
    this.phase = 0; this.stats = freshStats();
    this.tuning = null; this.tuningOn = false; this.holdBreathOn = false; this.tuneLevel = 0;
    this.bottles = []; this.lastShatter = null; this.radioTranscript = null;
    this.spotters = createSpotters(this.city); this._shatterSeen = null;
    this.reveal = { spotterUntil: 0, hidingUntil: 0, permanentHiding: false };
  }
  start() { this.reset(); this.state = 'playing'; }
  restart() { this.start(); }
  setPlayerPose(x, z, yaw = 0, pitch = 0) {
    const p = this.player; p.x = x; p.z = z; p.yaw = yaw; p.pitch = clamp(pitch, -1.2, 1.2);
    clampBounds(p, this.city.bounds, 0.6);
  }
  setHunterState(state, x, z) {
    this.hunter.x = x; this.hunter.z = z; this.hunter.state = state;
    this.hunter.timer = 0; this.hunter.stare = 0; this.hunter.lostTimer = 0; this.hunter.searchPass = 0;
    if (state === 'HUNT' || state === 'STALK') this.hunter.faceToward(this.player.x, this.player.z);
    if (state === 'SEARCH' || state === 'INVESTIGATE') this.hunter.target = { x: this.player.x, z: this.player.z };
  }
  setCrouch(v) { this.player.crouch = !!v; }
  setFlashlight(v) { this.player.flashlight = !!v; }
  setTuning(v) { this.tuningOn = !!v; }
  setHoldBreath(v) { this.holdBreathOn = !!v; }
  nearestRelay(radius = 3.2) {
    let best = null, bd = radius;
    for (const r of this.city.relays) { const d = Math.hypot(r.x - this.player.x, r.z - this.player.z); if (d < bd) { best = r; bd = d; } }
    return best;
  }
  nearestLog(radius = 3.0) {
    let best = null, bd = radius;
    for (const l of this.city.logs || []) { if (l.collected) continue; const d = Math.hypot(l.x - this.player.x, l.z - this.player.z); if (d < bd) { best = l; bd = d; } }
    return best;
  }
  nearestUnactivatedRelay(radius = 3.4) {
    for (const r of this.city.relays) if (!r.active) {
      if (Math.hypot(r.x - this.player.x, r.z - this.player.z) < radius) return r;
    }
    return null;
  }
  prompt() {
    if (this.state !== 'playing') return null;
    const n = nearestNpc(this.npcs, this.player, 2.8); if (n) return { kind: 'npc', label: `[E] Talk to ${n.npc.name}`, npc: n.npc };
    const r = this.nearestRelay(); if (r) return r.active ? null : { kind: 'relay', label: this.tuningOn ? '[E] Stop tuning relay' : '[E] Tune Relay (hold 5s)', relay: r };
    const log = this.nearestLog(); if (log) return { kind: 'log', label: '[E] Collect Field Tape Log', log };
    if (Math.hypot(this.city.extraction.x - this.player.x, this.city.extraction.z - this.player.z) < 3.5)
      return this.extractionUnlocked ? { kind: 'extract', label: '[E] Extract — North Overpass' } : { kind: 'locked', label: 'Gate sealed — activate all 3 relays' };
    return null;
  }
  completeRelay(relay) {
    relay.active = true; relay.progress = 1;
    this.player.noiseSpike = 1.4; this.hunter.noiseSpike = 1.4;
    this.stats.relaysActivated++;
    this.phase = this.city.relays.filter((r) => r.active).length;
    const wasUnlocked = this.extractionUnlocked;
    this.extractionUnlocked = this.phase >= 3;
    if (this.extractionUnlocked && !wasUnlocked) this.extractionTimer = 60;
    this.radioTranscript = RADIO_LINES[(this.stats.relaysActivated - 1) % RADIO_LINES.length];
    this.message = this.extractionUnlocked ? 'All relays live. The north gate is open.' : `Relay active (${this.phase}/3). The city heard that.`;
    this.lastInteract = { kind: 'relay', id: relay.id };
    this.tuningOn = false; this.tuning = null;
    return { kind: 'relay', id: relay.id, active: this.phase };
  }
  interact(instant = false) {
    if (this.state !== 'playing') return null;
    const pr = this.prompt(); if (!pr) return null;
    if (pr.kind === 'npc') {
      this.activeDialogue = dialogueFor(pr.npc); this.activeDialogueNpc = pr.npc; this.dialogueUntil = this.time + 6;
      if (!pr.npc.granted) {
        pr.npc.granted = true;
        if (pr.npc.grant === 'supplies') {
          this.player.decoys += 2; pr.npc.gaveDecoy = true;
          this.message = `${pr.npc.name} shares supplies: +2 glass bottles.`;
        } else if (pr.npc.grant === 'spotter') {
          this.reveal.spotterUntil = Math.max(this.reveal.spotterUntil, this.time + 20);
          const active = (this.spotters || []).filter((s) => s.active);
          const sources = active.length ? active : (this.spotters || []);
          const quads = [...new Set(sources.map((s) => `${s.z < 0 ? 'N' : 'S'}${s.x < 0 ? 'W' : 'E'}`))];
          this.message = quads.length ? `${pr.npc.name} spots the Clerks: radar reveals active Clerks in ${quads.join(' and ')} for 20s.` : `${pr.npc.name} spots the Clerks: radar reveals active Clerks for 20s.`;
        } else if (pr.npc.grant === 'hiding') {
          this.reveal.hidingUntil = Math.max(this.reveal.hidingUntil, this.time + 20);
          this.message = `${pr.npc.name} marks nearby hiding spots on the radar for 20s.`;
        } else {
          this.message = `${pr.npc.name} offers no supplies.`;
        }
      }
      this.lastInteract = { kind: 'npc', npc: pr.npc.id }; return this.activeDialogue;
    }
    if (pr.kind === 'relay') {
      if (instant) return this.completeRelay(pr.relay);
      this.tuningOn = !this.tuningOn;
      this.lastInteract = { kind: 'tuning', id: pr.relay.id, tuning: this.tuningOn };
      return { kind: 'tuning', id: pr.relay.id, tuning: this.tuningOn, progress: pr.relay.progress || 0 };
    }
    if (pr.kind === 'log') {
      pr.log.collected = true; this.player.decoys++; this.stats.logsFound++;
      if (this.stats.logsFound === 1) this.reveal.permanentHiding = true;
      this.radioTranscript = pr.log.line; this.message = 'Field Tape Log recovered. +1 decoy bottle.' + (this.stats.logsFound === 1 ? ' Hiding spots now marked permanently.' : '');
      this.lastInteract = { kind: 'log', id: pr.log.id }; this.lastEvent = 'logPickup';
      return { kind: 'log', id: pr.log.id };
    }
    if (pr.kind === 'extract' && this.extractionUnlocked) { this.state = 'escaped'; this.activeDialogue = null; this.activeDialogueNpc = null; this.lastInteract = { kind: 'extract' }; this.lastEvent = 'extract'; return { kind: 'extract' }; }
    return null;
  }
  throwDecoy() {
    const p = this.player;
    if (this.state !== 'playing' || p.decoys <= 0) return null;
    p.decoys--; this.stats.decoysThrown++;
    const b = { x: p.x, z: p.z, dx: Math.sin(p.yaw), dz: -Math.cos(p.yaw), speed: 13, timer: 0.6 };
    this.bottles.push(b);
    this.lastEvent = 'throwDecoy';
    return { ...b };
  }
  step(dt, input = {}) {
    if (this.state !== 'playing') return;
    this.time += dt; this.stats.timeSurvived += dt;
    if (this.activeDialogue && this.time > (this.dialogueUntil || 0)) { this.activeDialogue = null; this.activeDialogueNpc = null; }
    if (this.activeDialogue) {
      const npcFar = this.activeDialogueNpc && Math.hypot(this.activeDialogueNpc.x - this.player.x, this.activeDialogueNpc.z - this.player.z) > 6.5;
      const hunterNear = Math.hypot(this.hunter.x - this.player.x, this.hunter.z - this.player.z) < 16;
      if (npcFar || hunterNear) { this.activeDialogue = null; this.activeDialogueNpc = null; }
    }
    const p = this.player;
    if (input.crouch !== undefined) p.crouch = !!input.crouch;
    if (input.flashlight !== undefined) p.flashlight = !!input.flashlight;
    if (input.turnLeft) p.yaw -= 1.9 * dt;
    if (input.turnRight) p.yaw += 1.9 * dt;
    if (input.lookDx) p.yaw += input.lookDx * 0.0026;
    if (input.lookDy) p.pitch = clamp(p.pitch + input.lookDy * 0.0022, -1.2, 1.2);
    const wantTune = input.tune !== undefined ? !!input.tune : this.tuningOn;
    const wantHold = input.holdBreath !== undefined ? !!input.holdBreath : this.holdBreathOn;
    const fwd = { x: Math.sin(p.yaw), z: -Math.cos(p.yaw) };
    const right = { x: Math.cos(p.yaw), z: Math.sin(p.yaw) };
    if (p.exhausted && p.stamina >= 25) p.exhausted = false;
    if (p.gaspPenalty > 0) p.gaspPenalty = Math.max(0, p.gaspPenalty - dt);
    const sprinting = !!input.sprint && !p.crouch && !p.exhausted && p.gaspPenalty <= 0 && p.stamina > 0;
    p.sprinting = sprinting;
    if (sprinting) this.stats.sprintTime += dt;
    const prevX = p.x, prevZ = p.z;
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
    p.vx = dt > 0 ? (p.x - prevX) / dt : 0;
    p.vz = dt > 0 ? (p.z - prevZ) / dt : 0;
    // Finale: auto-escape on crossing the unlocked north gate (E still works).
    if (this.extractionUnlocked && Math.hypot(this.city.extraction.x - p.x, this.city.extraction.z - p.z) < 4.5) {
      this.state = 'escaped'; this.activeDialogue = null; this.activeDialogueNpc = null;
      this.lastInteract = { kind: 'extract' }; this.lastEvent = 'extract'; return p;
    }
    // Extraction countdown: gate seals when it expires.
    if (this.extractionUnlocked && this.extractionTimer !== null) {
      this.extractionTimer -= dt;
      if (this.extractionTimer <= 0) {
        this.extractionTimer = 0; this.state = 'captured'; this.activeDialogue = null; this.activeDialogueNpc = null;
        this.lastEvent = 'gate_sealed'; this.message = 'The north gate sealed. The Audit claimed the block.'; return p;
      }
    }
    p.stamina = clamp(p.stamina + (sprinting && p.moving ? -22 * dt : (!p.moving || p.crouch ? 13 * dt : 5 * dt)), 0, 100);
    if (sprinting && p.moving && p.stamina <= 0) p.exhausted = true;
    p.hidden = p.crouch && this.city.hidingSpots.some((h) => Math.hypot(h.x - p.x, h.z - p.z) < 2.4);
    updateBreath(this, dt, wantHold);
    p.noise = p.noiseSpike > 0 ? 1 : p.crouch ? 0.08 : sprinting && p.moving ? 1 : p.moving ? 0.4 : 0.02;
    if (p.holdingBreath) p.noise *= 0.15;
    updateTuning(this, dt, wantTune);
    if (p.noiseSpike > 0) { p.noise = 1; p.noiseSpike -= dt; }
    updateBottles(this, dt);
    // Decoy shatter pulls nearby active spotters to INVESTIGATE (lens turns away),
    // interrupting LOCKING / REPORT / COOLDOWN as well as PATROL.
    if (this.lastShatter && this.lastShatter !== this._shatterSeen) {
      this._shatterSeen = this.lastShatter;
      for (const s of this.spotters) if (s.active && Math.hypot(s.x - this.lastShatter.x, s.z - this.lastShatter.z) <= SPOTTER_DECOY_RADIUS) s.investigateAt(this.lastShatter.x, this.lastShatter.z);
    }
    const hunterStateBefore = this.hunter.state;
    const d = this.hunter.update(dt, p, this.phase, this.extractionUnlocked);
    // PATROL -> INVESTIGATE inside Hunter.update is only reachable via HEAR
    // (SEE -> STALK; decoy shatter already ran via updateBottles above).
    if ((hunterStateBefore === 'PATROL' || hunterStateBefore === 'SEARCH') && this.hunter.state === 'INVESTIGATE') this.stats.hearings++;
    if (this.hunter.state in this.stats.pursuitTime) this.stats.pursuitTime[this.hunter.state] += dt;
    if (d < this.stats.closestCall) this.stats.closestCall = d;
    updateNpcs(this.npcs, this.hunter, dt, this.time);
    // Spotters report after the Hunter update so a ping takes effect next tick.
    if (this.extractionUnlocked) for (const s of this.spotters) if (!s.active) s.active = true; // Relay 3/3 wakes the 2nd Clerk.
    let spotterPing = false;
    for (const s of this.spotters) {
      const r = s.update(dt, p, this.time);
      if (r?.reported) { this.hunter.receiveReport(r.x, r.z); this.lastEvent = 'spotter_ping'; spotterPing = true; }
    }
    const stateWeight = { PATROL: 0, INVESTIGATE: 0.25, STALK: 0.55, HUNT: 1, SEARCH: 0.4 }[this.hunter.state] || 0;
    const proximity = clamp(1 - d / 30, 0, 1);
    p.dread = clamp(stateWeight * 0.7 + proximity * 0.45 + (spotterPing ? 0.15 : 0), 0, 1);
    const targetBpm = 62 + p.dread * 68 + (p.moving && sprinting ? 8 : 0);
    if (p.bpmSmooth === undefined) p.bpmSmooth = p.bpm;
    p.bpmSmooth += (targetBpm - p.bpmSmooth) * (1 - Math.exp(-8 * dt));
    p.bpm = Math.round(p.bpmSmooth);
    if (d < 1.2 && (this.hunter.state === 'HUNT' || this.hunter.state === 'STALK') && this.hunter.lostTimer === 0) { this.state = 'captured'; this.activeDialogue = null; this.activeDialogueNpc = null; }
    return p;
  }
  snapshot() {
    const p = this.player, d = hunterDist(this.hunter, p);
    return {
      state: this.state, time: this.time, phase: this.phase, tuning: this.tuning,
      stats: { ...this.stats }, radioTranscript: this.radioTranscript,
      compass: compassData(this), bottles: this.bottles.map((b) => ({ ...b })), lastShatter: this.lastShatter,
      player: { ...p },
      hunter: { state: this.hunter.state, x: this.hunter.x, z: this.hunter.z, dist: d, lostTimer: +this.hunter.lostTimer.toFixed(2), hasLOS: hasLOS(this.hunter.x, this.hunter.z, p.x, p.z, this.city.colliders) },
      npcs: this.npcs.map((n) => ({ id: n.id, name: n.name, x: n.x, z: n.z, behavior: n.behavior })),
      spotters: this.spotters.map((s) => ({ id: s.id, x: s.x, z: s.z, yaw: s.yaw, state: s.state, active: s.active, lockProgress: s.lockProgress, cooldown: s.cooldown, lastPing: s.lastPing ? { ...s.lastPing } : null })),
      relays: this.city.relays.map((r) => ({ id: r.id, x: r.x, z: r.z, active: r.active, progress: r.progress || 0 })),
      logs: (this.city.logs || []).map((l) => ({ id: l.id, x: l.x, z: l.z, collected: l.collected })),
      flares: (this.city.flares || []).map((f) => ({ id: f.id, x: f.x, z: f.z })),
      extractionUnlocked: this.extractionUnlocked, extractionTimer: this.extractionTimer === null ? null : Math.max(0, Math.ceil(this.extractionTimer)), activeDialogue: this.activeDialogue, message: this.message,
      reveal: {
        spotter: this.time < this.reveal.spotterUntil,
        spotterLeft: Math.max(0, +(this.reveal.spotterUntil - this.time).toFixed(1)),
        hiding: this.reveal.permanentHiding || this.time < this.reveal.hidingUntil,
        hidingLeft: this.reveal.permanentHiding ? null : Math.max(0, +(this.reveal.hidingUntil - this.time).toFixed(1)),
        permanentHiding: this.reveal.permanentHiding,
      },
      lastEvent: this.lastEvent ?? null,
    };
  }
}
