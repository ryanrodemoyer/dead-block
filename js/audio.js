// Procedural Web Audio soundscape. Unlocked on first gesture; zero files.
export class AudioEngine {
  constructor() { this.ctx = null; this.lastBeat = 0; this.stepAcc = 0; this.prevExhausted = false; this.prevPhase = 0; this.prevShatter = null; this.lastHiss = 0; }
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      const g = this.ctx.createGain(); g.gain.value = 0.12; g.connect(this.ctx.destination); this.master = g;
      // World bus through a low-pass: muffles drone/footsteps when holding breath.
      this.worldFilter = this.ctx.createBiquadFilter(); this.worldFilter.type = 'lowpass'; this.worldFilter.frequency.value = 16000; this.worldFilter.Q.value = 0.5;
      this.worldFilter.connect(g);
      for (const f of [55, 82.4, 110]) {
        const o = this.ctx.createOscillator(), og = this.ctx.createGain();
        o.type = 'sine'; o.frequency.value = f; og.gain.value = 0.25;
        const lfo = this.ctx.createOscillator(), lg = this.ctx.createGain();
        lfo.frequency.value = 0.07 + f * 0.001; lg.gain.value = 0.1;
        lfo.connect(lg); lg.connect(og.gain); o.connect(og); og.connect(this.worldFilter); o.start(); lfo.start();
      }
    } catch { this.ctx = null; }
  }
  blip(freq, dur, gain, type = 'sine', dest = null) {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(gain, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + dur);
    o.connect(g); g.connect(dest || this.master); o.start(); o.stop(this.ctx.currentTime + dur);
  }
  noiseBurst(dur, gain, { type = 'lowpass', freq = 500, q = 0.7, dest = null } = {}) {
    if (!this.ctx) return;
    const n = this.ctx.createBufferSource(), buf = this.ctx.createBuffer(1, Math.max(1, Math.floor(dur * this.ctx.sampleRate)), this.ctx.sampleRate);
    const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    n.buffer = buf; const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain(); g.gain.value = gain;
    n.connect(f); f.connect(g); g.connect(dest || this.master); n.start();
  }
  footstep(crouch, sprint) { this.noiseBurst(0.09, crouch ? 0.05 : sprint ? 0.22 : 0.12, { freq: crouch ? 300 : sprint ? 700 : 500, dest: this.worldFilter }); }
  relay() { this.blip(880, 0.35, 0.2); setTimeout(() => this.blip(1320, 0.4, 0.15), 120); this.blip(180, 0.25, 0.1, 'sawtooth'); }
  sting() { this.blip(110, 0.8, 0.3, 'sawtooth'); this.blip(117, 0.8, 0.25, 'sawtooth'); }
  gasp() { this.noiseBurst(0.35, 0.3, { type: 'bandpass', freq: 900, q: 1.2 }); }
  shatter() { this.noiseBurst(0.18, 0.35, { type: 'highpass', freq: 3200 }); this.noiseBurst(0.12, 0.2, { type: 'bandpass', freq: 5200, q: 2 }); }
  tuningHiss(level) { this.noiseBurst(0.3, 0.06 + level * 0.1, { type: 'bandpass', freq: 1800 + level * 2600, q: 1.4 }); }
  radioChime() { this.blip(1568, 0.12, 0.12); setTimeout(() => this.blip(2093, 0.25, 0.1), 110); }
  update(game, dt, time) {
    if (!this.ctx || !game?.player) return;
    const p = game.player;
    // Muffle world bus on breath-hold; heartbeat stays on the master bus, unmuffled.
    this.worldFilter.frequency.setTargetAtTime(p.holdingBreath ? 380 : 16000, this.ctx.currentTime, 0.12);
    if (game.phase > this.prevPhase) this.radioChime();
    this.prevPhase = game.phase;
    if (p.breathExhausted && !this.prevExhausted) this.gasp();
    this.prevExhausted = p.breathExhausted;
    if (game.lastShatter && game.lastShatter !== this.prevShatter) this.shatter();
    this.prevShatter = game.lastShatter;
    if (game.tuning?.active && time - this.lastHiss > 0.25) { this.lastHiss = time; this.tuningHiss(game.tuneLevel || game.tuning.progress || 0); }
    const interval = 60 / p.bpm;
    if (time - this.lastBeat > interval) {
      this.lastBeat = time;
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine'; o.frequency.value = 55; g.gain.setValueAtTime(0.35 + p.dread * 0.4, this.ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.18);
      o.connect(g); g.connect(this.master); o.start(); o.stop(this.ctx.currentTime + 0.2);
    }
    if (p.moving) {
      this.stepAcc += dt * (p.crouch ? 0.55 : p.noise > 0.8 ? 1.5 : 0.9);
      if (this.stepAcc > 1) { this.stepAcc = 0; this.footstep(p.crouch, p.noise > 0.8); }
    }
  }
}
