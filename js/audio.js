// Procedural Web Audio soundscape. Unlocked on first gesture; zero files.
export class AudioEngine {
  constructor() { this.ctx = null; this.lastBeat = 0; this.stepAcc = 0; }
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      const g = this.ctx.createGain(); g.gain.value = 0.12; g.connect(this.ctx.destination); this.master = g;
      // Low wind/city drone.
      for (const f of [55, 82.4, 110]) {
        const o = this.ctx.createOscillator(), og = this.ctx.createGain();
        o.type = 'sine'; o.frequency.value = f; og.gain.value = 0.25;
        const lfo = this.ctx.createOscillator(), lg = this.ctx.createGain();
        lfo.frequency.value = 0.07 + f * 0.001; lg.gain.value = 0.1;
        lfo.connect(lg); lg.connect(og.gain); o.connect(og); og.connect(g); o.start(); lfo.start();
      }
    } catch { this.ctx = null; }
  }
  blip(freq, dur, gain, type = 'sine') {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(gain, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + dur);
    o.connect(g); g.connect(this.master); o.start(); o.stop(this.ctx.currentTime + dur);
  }
  footstep(crouch, sprint) {
    if (!this.ctx) return;
    const n = this.ctx.createBufferSource(), buf = this.ctx.createBuffer(1, 2205, this.ctx.sampleRate);
    const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    n.buffer = buf; const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = crouch ? 300 : sprint ? 700 : 500;
    const g = this.ctx.createGain(); g.gain.value = crouch ? 0.05 : sprint ? 0.22 : 0.12;
    n.connect(f); f.connect(g); g.connect(this.master); n.start();
  }
  relay() { this.blip(880, 0.35, 0.2); setTimeout(() => this.blip(1320, 0.4, 0.15), 120); this.blip(180, 0.25, 0.1, 'sawtooth'); }
  sting() { this.blip(110, 0.8, 0.3, 'sawtooth'); this.blip(117, 0.8, 0.25, 'sawtooth'); }
  update(player, dt, time) {
    if (!this.ctx || player.bpm == null) return;
    const interval = 60 / player.bpm;
    if (time - this.lastBeat > interval) {
      this.lastBeat = time;
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine'; o.frequency.value = 55; g.gain.setValueAtTime(0.35 + player.dread * 0.4, this.ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.18);
      o.connect(g); g.connect(this.master); o.start(); o.stop(this.ctx.currentTime + 0.2);
    }
    if (player.moving) {
      this.stepAcc += dt * (player.crouch ? 0.55 : player.noise > 0.8 ? 1.5 : 0.9);
      if (this.stepAcc > 1) { this.stepAcc = 0; this.footstep(player.crouch, player.noise > 0.8); }
    }
  }
}
