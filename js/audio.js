// Procedural Web Audio soundscape. Unlocked on first gesture; zero files.
import { bearingTo } from './sim/thriller.js';
import { hunterDist } from './sim/hunter-ai.js';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export class AudioEngine {
  constructor() {
    this.ctx = null; this.muted = false; this.lastBeat = 0; this.stepAcc = 0;
    this.prevExhausted = false; this.prevPhase = 0; this.prevShatter = null;
    this.lastHiss = 0; this.lastBoot = 0; this.lastPing = 0; this.lastFoghorn = 0; this.lastChaseSnap = 0;
    this.prevHunterDist = Infinity; this.prevHunterState = ''; this.prevLogsFound = 0;
    this.prevSpotterStates = new Map(); this._prevLastEvent = null; this.lastSpotterChirp = 0;
    this.humGain = null; this.humPan = null; this.staticGain = null; this.droneGains = [];
  }
  // Reset all edge latches / cooldown timers to constructor values and zero
  // the continuous beds. Keeps the AudioContext alive so resuming is instant.
  // Call on restart (game.start()/restart() resets the game side).
  reset() {
    this.prevExhausted = false; this.prevPhase = 0; this.prevShatter = null;
    this.prevHunterDist = Infinity; this.prevHunterState = ''; this.prevLogsFound = 0;
    this.lastBeat = 0; this.stepAcc = 0; this.lastHiss = 0;
    this.lastBoot = 0; this.lastPing = 0; this.lastFoghorn = 0; this.lastChaseSnap = 0;
    this.prevSpotterStates = new Map(); this._prevLastEvent = null; this.lastSpotterChirp = 0;
    for (const g of [this.humGain, this.staticGain, this.windGain, ...this.droneGains]) {
      if (!g?.gain) continue;
      g.gain.value = 0;
      if (typeof g.gain.setTargetAtTime === 'function' && this.ctx) g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
  }
  _silenceBeds(tau = 0.1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const g of [this.humGain, this.staticGain, this.windGain, ...this.droneGains]) {
      if (g?.gain?.setTargetAtTime) g.gain.setTargetAtTime(0, t, tau);
    }
  }
  _restoreBeds() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const g of this.droneGains) if (g?.gain?.setTargetAtTime) g.gain.setTargetAtTime(0.18, t, 0.15);
    if (this.windGain?.gain?.setTargetAtTime) this.windGain.gain.setTargetAtTime(0.055, t, 0.15);
  }
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.knee.value = 18; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.18;
      this.master = this.ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.42;
      this.master.connect(comp); comp.connect(this.ctx.destination);
      this.worldFilter = this.ctx.createBiquadFilter();
      this.worldFilter.type = 'lowpass'; this.worldFilter.frequency.value = 16000; this.worldFilter.Q.value = 0.5;
      this.worldFilter.connect(this.master);
      for (const f of [55, 82.4, 110]) {
        const o = this.ctx.createOscillator(), og = this.ctx.createGain();
        o.type = 'sine'; o.frequency.value = f; og.gain.value = 0.18;
        const lfo = this.ctx.createOscillator(), lg = this.ctx.createGain();
        lfo.frequency.value = 0.07 + f * 0.001; lg.gain.value = 0.07;
        lfo.connect(lg); lg.connect(og.gain); o.connect(og); og.connect(this.worldFilter); o.start(); lfo.start();
        this.droneGains.push(og);
      }
      this._startWind();
      this._startAuditorHum();
    } catch { this.ctx = null; }
  }
  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.42, this.ctx.currentTime, 0.02);
    return !this.muted; // returns "is on"
  }
  _noiseBuffer(seconds, brown = false) {
    const sr = this.ctx.sampleRate, buf = this.ctx.createBuffer(1, Math.floor(seconds * sr), sr);
    const d = buf.getChannelData(0); let last = 0;
    for (let i = 0; i < d.length; i++) {
      const white = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.02 * white) / 1.02; d[i] = last * 3.5; } else d[i] = white;
    }
    return buf;
  }
  _startWind() {
    const src = this.ctx.createBufferSource(); src.buffer = this._noiseBuffer(4, true); src.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420; f.Q.value = 0.4;
    const g = this.ctx.createGain(); g.gain.value = 0.055;
    const lfo = this.ctx.createOscillator(), lg = this.ctx.createGain();
    lfo.frequency.value = 0.07; lg.gain.value = 0.03; lfo.connect(lg); lg.connect(g.gain);
    src.connect(f); f.connect(g); g.connect(this.worldFilter); src.start(); lfo.start();
    this.windGain = g;
  }
  _startAuditorHum() {
    // Fluorescent hum + radio static, panned toward The Auditor, silent until close.
    this.humPan = this.ctx.createStereoPanner(); this.humPan.pan.value = 0;
    this.humGain = this.ctx.createGain(); this.humGain.gain.value = 0;
    for (const [freq, gain] of [[120, 0.5], [240, 0.22]]) {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine'; o.frequency.value = freq; g.gain.value = gain;
      o.connect(g); g.connect(this.humGain); o.start();
    }
    this.humGain.connect(this.humPan); this.humPan.connect(this.worldFilter);
    const src = this.ctx.createBufferSource(); src.buffer = this._noiseBuffer(2); src.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1900; f.Q.value = 0.6;
    this.staticGain = this.ctx.createGain(); this.staticGain.gain.value = 0;
    src.connect(f); f.connect(this.staticGain); this.staticGain.connect(this.humPan); src.start();
  }
  _panFor(game, x, z) { return clamp(bearingTo(game, x, z) / 75, -1, 1); }
  blip(freq, dur, gain, type = 'sine', dest = null, when = 0) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g); g.connect(dest || this.master); o.start(t0); o.stop(t0 + dur);
  }
  noiseBurst(dur, gain, { type = 'lowpass', freq = 500, q = 0.7, dest = null, when = 0, pan = null } = {}) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + when;
    const n = this.ctx.createBufferSource();
    const buf = this.ctx.createBuffer(1, Math.max(1, Math.floor(dur * this.ctx.sampleRate)), this.ctx.sampleRate);
    const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    n.buffer = buf; const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain(); g.gain.value = gain;
    n.connect(f); f.connect(g);
    if (pan !== null && this.ctx.createStereoPanner) { const p = this.ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(dest || this.master); }
    else g.connect(dest || this.master);
    n.start(t0);
  }
  footstep(crouch, sprint) { this.noiseBurst(0.09, crouch ? 0.05 : sprint ? 0.22 : 0.12, { freq: crouch ? 300 : sprint ? 700 : 500, dest: this.worldFilter }); }
  relay() { this.blip(880, 0.35, 0.2); setTimeout(() => this.blip(1320, 0.4, 0.15), 120); this.blip(180, 0.25, 0.1, 'sawtooth'); }
  sting() {
    if (!this.ctx) return;
    for (const f of [110, 117, 55]) this.blip(f, 0.9, 0.5, 'sawtooth');
    this.noiseBurst(0.35, 0.3, { type: 'lowpass', freq: 300 });
  }
  gasp() { this.noiseBurst(0.35, 0.3, { type: 'bandpass', freq: 900, q: 1.2 }); }
  shatter() { this.noiseBurst(0.18, 0.35, { type: 'highpass', freq: 3200 }); this.noiseBurst(0.12, 0.2, { type: 'bandpass', freq: 5200, q: 2 }); }
  tuningHiss(level) { this.noiseBurst(0.3, 0.06 + level * 0.1, { type: 'bandpass', freq: 1800 + level * 2600, q: 1.4 }); }
  radioChime() { this.blip(1568, 0.12, 0.12); setTimeout(() => this.blip(2093, 0.25, 0.1), 110); }
  pickup() {
    if (!this.ctx) return;
    this.noiseBurst(0.05, 0.28, { type: 'highpass', freq: 2400 }); // cassette click
    this.blip(523, 0.18, 0.2); this.blip(784, 0.28, 0.16, 'sine', null, 0.07); // warm tone
  }
  _thump(freq, gain, when = 0) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(freq, t0); o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * 0.7), t0 + 0.14);
    g.gain.setValueAtTime(gain, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.16);
    o.connect(g); g.connect(this.master); o.start(t0); o.stop(t0 + 0.18);
  }
  _bootThud(pan, dist) {
    const gain = clamp(0.55 - dist / 55 * 0.35, 0.18, 0.55);
    this.noiseBurst(0.22, gain * 0.7, { freq: 130, dest: this.worldFilter, pan });
    this._thump(55, gain);
  }
  _chaseSnap(pan) {
    // Punchy low sub-bass snap on entering STALK/HUNT — distinct from the foghorn.
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain(), p = this.ctx.createStereoPanner();
    o.type = 'sine'; o.frequency.setValueAtTime(48, t0); o.frequency.exponentialRampToValueAtTime(32, t0 + 0.22);
    g.gain.setValueAtTime(0.55, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.26);
    p.pan.value = pan;
    o.connect(g); g.connect(p); p.connect(this.worldFilter); o.start(t0); o.stop(t0 + 0.28);
    this.noiseBurst(0.12, 0.18, { type: 'lowpass', freq: 140, dest: this.worldFilter, pan });
  }
  _foghorn(pan) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain(), p = this.ctx.createStereoPanner();
    o.type = 'sawtooth'; o.frequency.value = 58;
    const lfo = this.ctx.createOscillator(), lg = this.ctx.createGain();
    lfo.frequency.value = 6; lg.gain.value = 7; lfo.connect(lg); lg.connect(o.frequency);
    g.gain.setValueAtTime(0.001, t0); g.gain.exponentialRampToValueAtTime(0.22, t0 + 0.25);
    g.gain.setValueAtTime(0.22, t0 + 0.9); g.gain.exponentialRampToValueAtTime(0.001, t0 + 1.5);
    p.pan.value = pan; o.connect(g); g.connect(p); p.connect(this.worldFilter);
    o.start(t0); lfo.start(t0); o.stop(t0 + 1.55); lfo.stop(t0 + 1.55);
  }
  _spotterLockTone(pan) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain(), p = this.ctx.createStereoPanner();
    o.type = 'sine'; o.frequency.setValueAtTime(340, t0); o.frequency.exponentialRampToValueAtTime(620, t0 + 0.45);
    g.gain.setValueAtTime(0.001, t0); g.gain.exponentialRampToValueAtTime(0.12, t0 + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.5);
    p.pan.value = pan;
    o.connect(g); g.connect(p); p.connect(this.worldFilter); o.start(t0); o.stop(t0 + 0.55);
  }
  _spotterChirp() { this.blip(880, 0.06, 0.18); this.blip(1174, 0.06, 0.18, 'sine', null, 0.09); }
  update(game, dt, time) {
    if (!this.ctx || !game?.player) return;
    const p = game.player, t = this.ctx.currentTime;
    if (game.state !== 'playing') {
      // Silence continuous beds/hum/static smoothly and fire NO events
      // (no heartbeat, footsteps, boots, groan/foghorn, pings, gasp,
      // shatter, pickup, or tuning hiss). Keep the AudioContext alive so
      // resuming is instant; sting() from main.js still routes via master.
      // Sync edge latches so stale transitions don't burst on resume.
      this._silenceBeds();
      this.stepAcc = 0;
      this.prevExhausted = p.breathExhausted;
      this.prevPhase = game.phase || 0;
      this.prevShatter = game.lastShatter ?? null;
      this.prevLogsFound = game.stats?.logsFound || 0;
      if (game.hunter) { this.prevHunterDist = hunterDist(game.hunter, p); this.prevHunterState = game.hunter.state; }
      for (const s of game.spotters || []) this.prevSpotterStates.set(s.id, s.state);
      this._prevLastEvent = game.lastEvent ?? null;
      return;
    }
    this._restoreBeds();
    this.worldFilter.frequency.setTargetAtTime(p.holdingBreath ? 380 : 16000, t, 0.12);
    if (game.phase > this.prevPhase) { this.relay(); this.radioChime(); }
    this.prevPhase = game.phase;
    if (p.breathExhausted && !this.prevExhausted) this.gasp();
    this.prevExhausted = p.breathExhausted;
    if (game.lastShatter && game.lastShatter !== this.prevShatter) this.shatter();
    this.prevShatter = game.lastShatter;
    if (game.stats.logsFound > this.prevLogsFound) this.pickup();
    this.prevLogsFound = game.stats.logsFound;
    if (game.tuning?.active && time - this.lastHiss > 0.25) { this.lastHiss = time; this.tuningHiss(game.tuneLevel || game.tuning.progress || 0); }
    // Heartbeat: warm sub-bass lub-dub only (no high-pass noise click — it
    // wore on the ears at resting BPM). Gain scales with dread/BPM: quiet
    // when calm, thumping when tense.
    const interval = 60 / p.bpm;
    if (time - this.lastBeat > interval) {
      this.lastBeat = time;
      const strength = clamp(0.12 + p.dread * 0.5, 0.12, 0.62);
      this._thump(68, strength);
      this._thump(76, strength * 0.65, 0.16); // second beat: +160ms, quieter, slightly higher
    }
    if (p.moving) {
      this.stepAcc += dt * (p.crouch ? 0.55 : p.noise > 0.8 ? 1.5 : 0.9);
      if (this.stepAcc > 1) { this.stepAcc = 0; this.footstep(p.crouch, p.noise > 0.8); }
    }
    // --- Auditor spatial buildup ---
    const d = hunterDist(game.hunter, p);
    const pan = this._panFor(game, game.hunter.x, game.hunter.z);
    if (this.humPan) this.humPan.pan.setTargetAtTime(pan, t, 0.1);
    const humLevel = d < 42 ? clamp((42 - d) / 42, 0, 1) : 0;
    if (this.humGain) this.humGain.gain.setTargetAtTime(humLevel * 0.14, t, 0.15);
    if (this.staticGain) this.staticGain.gain.setTargetAtTime(humLevel * humLevel * 0.045, t, 0.15);
    if (d < 55 && time - this.lastBoot > clamp(1.2 + (d / 55) * 2.6, 1.2, 3.8)) { this.lastBoot = time; this._bootThud(pan, d); }
    const enteredClosing = this.prevHunterDist > 40 && d < 38;
    const enteredStalk = (game.hunter.state === 'INVESTIGATE' || game.hunter.state === 'STALK') && this.prevHunterState !== game.hunter.state;
    if ((enteredClosing || enteredStalk) && time - this.lastFoghorn > 8) { this.lastFoghorn = time; this._foghorn(pan); }
    const enteredChase = (game.hunter.state === 'STALK' || game.hunter.state === 'HUNT') && this.prevHunterState !== game.hunter.state;
    if (enteredChase && time - this.lastChaseSnap > 2) { this.lastChaseSnap = time; this._chaseSnap(pan); }
    this.prevHunterDist = d; this.prevHunterState = game.hunter.state;
    // --- Spotters: rising lock tone + double-chirp ping ---
    {
      let chirp = false;
      if (game.lastEvent === 'spotter_ping' && this._prevLastEvent !== 'spotter_ping') chirp = true;
      this._prevLastEvent = game.lastEvent ?? null;
      for (const s of game.spotters || []) {
        const prev = this.prevSpotterStates.get(s.id);
        if (s.active === true && prev !== undefined) {
          if (s.state === 'LOCKING' && prev !== 'LOCKING') this._spotterLockTone(this._panFor(game, s.x, s.z));
          if ((s.state === 'REPORT' || s.state === 'COOLDOWN') && prev === 'LOCKING') chirp = true;
        }
        this.prevSpotterStates.set(s.id, s.state);
      }
      if (chirp && time - this.lastSpotterChirp > 0.3) { this.lastSpotterChirp = time; this._spotterChirp(); }
    }
    // Relay beacon ping: nearest unactivated relay within 28m.
    if (time - this.lastPing > 3.5) {
      for (const r of game.city.relays || []) {
        if (r.active) continue;
        const rd = Math.hypot(r.x - p.x, r.z - p.z);
        if (rd < 28) { this.lastPing = time; this.blip(1568, 0.18, 0.08 * (1 - rd / 28) + 0.03, 'sine', null, 0); break; }
      }
    }
  }
}
