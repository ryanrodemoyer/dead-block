// The network's senses and brain. Trained offline by self-practice (reinforcement learning);
// here it only reads the live Game object and picks keys. Zero DOM, zero dependencies.
const NRAY = 24, RAY_MAX = 30;
export const NOBS = 89, HEADS = [3, 3, 3, 2, 2, 2, 2, 2];
export const HEAD_NAMES = ['move', 'strafe', 'turn', 'sprint', 'crouch', 'breath', 'tune', 'throw'];

// prev = player position at the previous decision, {x, z}
export function observe(g, prev) {
  const p = g.player, city = g.city, o = [], s = Math.sin(p.yaw), c = Math.cos(p.yaw);
  for (let i = 0; i < NRAY; i++) {
    const th = p.yaw + i * (2 * Math.PI / NRAY);
    let dx = Math.sin(th), dz = -Math.cos(th);
    if (Math.abs(dx) < 1e-6) dx = 1e-6; if (Math.abs(dz) < 1e-6) dz = 1e-6;
    let best = Math.min(RAY_MAX, ((dx > 0 ? 126 : -126) - p.x) / dx, ((dz > 0 ? 126 : -126) - p.z) / dz);
    for (const b of city.colliders) {
      const t1 = (b.minX - p.x) / dx, t2 = (b.maxX - p.x) / dx, t3 = (b.minZ - p.z) / dz, t4 = (b.maxZ - p.z) / dz;
      const tin = Math.max(Math.min(t1, t2), Math.min(t3, t4)), out = Math.min(Math.max(t1, t2), Math.max(t3, t4));
      if (tin <= out && tin > 0 && tin < best) best = tin;
    }
    o.push(best / RAY_MAX);
  }
  const rel = (x, z) => { const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz), k = d > 1e-6 ? 1 / d : 0; return [(dx * c + dz * s) * k, (dx * s - dz * c) * k, d]; };
  const vx = (p.x - prev.x) / 0.62, vz = (p.z - prev.z) / 0.62;
  o.push(p.stamina / 100, +p.exhausted, +p.crouch, p.breath / 100, +p.breathExhausted, +(p.noiseSpike > 0), Math.min(p.decoys / 3, 2), +p.hidden, p.dread, p.noise, g.tuneLevel,
    vx * s - vz * c, vx * c + vz * s, s, c, +(g.bottles.length > 0));
  for (const r of city.relays) {
    if (r.active) { o.push(0, 0, 0, 0, 1, 1); continue; }
    const [a, b, d] = rel(r.x, r.z); o.push(a, b, d / 125, Math.exp(-d / 10), 0, r.progress || 0);
  }
  { const [a, b, d] = rel(city.extraction.x, city.extraction.z); o.push(a, b, d / 125, Math.exp(-d / 10), +g.extractionUnlocked, g.extractionUnlocked ? g.extractionTimer / 60 : 1); }
  { const [a, b, d] = rel(g.hunter.x, g.hunter.z); if (d < 45 || g.extractionUnlocked) o.push(1, a, b, d / 45, Math.exp(-d / 10)); else o.push(0, 0, 0, 0, 0); }
  for (const q of g.spotters) {
    const [a, b, d] = rel(q.x, q.z);
    if (!q.active || (d > 45 && !g.extractionUnlocked)) { o.push(0, 0, 0, 0, 0, 0, 0); continue; }
    o.push(1, a, b, d / 45, Math.cos(q.angleTo(p.x, p.z) - q.yaw), +(q.state === 'LOCKING' || q.state === 'REPORT'), +(q.state === 'COOLDOWN'));
  }
  let bd = 30, best = null;
  for (const h of city.hidingSpots) { const d = Math.hypot(h.x - p.x, h.z - p.z); if (d < bd) { bd = d; best = h; } }
  if (best) { const [a, b, d] = rel(best.x, best.z); o.push(1, a, b, d / 30); } else o.push(0, 0, 0, 0);
  o.push(+(g.hunter.lostTimer > 0 && (g.extractionUnlocked || Math.hypot(g.hunter.x - p.x, g.hunter.z - p.z) < 45)), (p.gaspPenalty || 0) / 1.2);
  return o;
}

// Weights file: int32 [inputs, hidden, outputs], then float32 W1 b1 W2 b2 W3 b3.
export class Policy {
  constructor(arrayBuffer) {
    const [ni, nh, no] = new Int32Array(arrayBuffer, 0, 3), f = new Float32Array(arrayBuffer, 12); let k = 0;
    const take = (n) => f.subarray(k, k += n);
    this.layers = [[ni, nh], [nh, nh], [nh, no]].map(([a, b]) => ({ a, b, W: take(a * b), bias: take(b) }));
    this.params = k;
  }
  forward(x) {
    this.acts = [];
    this.layers.forEach(({ a, b, W, bias }, l) => {
      const y = Float64Array.from(bias);
      for (let i = 0; i < a; i++) { const v = x[i]; if (v) for (let j = 0; j < b; j++) y[j] += v * W[i * b + j]; }
      if (l < 2) for (let j = 0; j < b; j++) y[j] = Math.tanh(y[j]);
      x = y; this.acts.push(y);
    });
    return x;
  }
  // With rng (a 0..1 function): roll dice over each head's probabilities, as in training. Without: take the favourite.
  act(obs, rng = null) {
    const y = this.forward(obs); let k = 0;
    if (rng) return HEADS.map((n) => {
      const e = Array.from({ length: n }, (_, i) => Math.exp(y[k + i])); k += n;
      let u = rng() * e.reduce((a, b) => a + b, 0), i = 0; while (i < n - 1 && (u -= e[i]) > 0) i++; return i;
    });
    return HEADS.map((n) => { let b = 0; for (let i = 1; i < n; i++) if (y[k + i] > y[k + b]) b = i; k += n; return b; });
  }
}
export const toInput = (a) => ({ forward: a[0] === 1, back: a[0] === 2, left: a[1] === 1, right: a[1] === 2, turnLeft: a[2] === 1, turnRight: a[2] === 2, sprint: !!a[3], crouch: !!a[4], holdBreath: !!a[5], tune: !!a[6] });
