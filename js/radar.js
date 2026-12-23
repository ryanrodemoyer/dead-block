// Condensed fuzzy radar (gen-17): heading-up, 75 m, MW2-style Auditor cloud.
// Pure canvas rendering driven from UI.update(game); zero dependencies.
import { hunterDanger, AUDITOR_ALERT_DIST } from './sim/thriller.js';
import { relayIconSmall, gateIconSmall } from './icons.js';
const RANGE = 75;
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const TAU = Math.PI * 2;
const norm = (a) => ((a % TAU) + TAU) % TAU;
const crossed = (prev, cur, target) => {
  const d = norm(cur - prev), off = norm(target - prev);
  return d === 0 ? false : off <= d;
};

export class Radar {
  constructor(canvas) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.wrap = canvas.parentElement;
    this.timerEl = document.getElementById('radarTimer');
    this.rangeEl = document.getElementById('radarRange');
    this.targetEl = document.getElementById('radarTarget');
    this._last = null; this._lastRefresh = -9; this._prevSweep = null;
    this._rangeText = ''; this._rangeDanger = null; this._timerText = ''; this._targetKey = null;
  }
  // Project a world offset into heading-up screen coords (CSS px, origin = centre).
  _proj(dx, dz, yaw, R) {
    const fx = Math.sin(yaw), fz = -Math.cos(yaw); // forward
    const rx = Math.cos(yaw), rz = Math.sin(yaw); // right
    const fwd = dx * fx + dz * fz, right = dx * rx + dz * rz;
    const scale = R / RANGE, d = Math.hypot(right, fwd);
    const k = d > RANGE ? RANGE / d : 1; // clamp to rim
    return { x: right * scale * k, y: -fwd * scale * k, dist: d, theta: Math.atan2(right, fwd) };
  }
  _resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.cv.clientWidth || 136, h = this.cv.clientHeight || 136;
    if (this.cv.width !== Math.round(w * dpr) || this.cv.height !== Math.round(h * dpr)) {
      this.cv.width = Math.round(w * dpr); this.cv.height = Math.round(h * dpr);
    }
    return { w, h, dpr };
  }
  draw(game) {
    const p = game.player, h = game.hunter;
    if (!p || !h) return;
    const { w, h: hh, dpr } = this._resize();
    const ctx = this.ctx; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, hh);
    const cx = w / 2, cy = hh / 2, R = Math.min(w, hh) / 2 - 3;
    const t = (typeof performance !== 'undefined' ? performance.now() / 1000 : game.time || 0);
    const revealSpotter = !!(game.reveal && typeof game.time === 'number' && game.time < game.reveal.spotterUntil);
    const revealHiding = !!(game.reveal && (game.reveal.permanentHiding || game.time < game.reveal.hidingUntil));
    const dist = Math.hypot(h.x - p.x, h.z - p.z);
    const danger = hunterDanger(game); // single source of truth — in sync with compassData().hunterNear
    this.wrap?.classList.toggle('danger', danger);
    const period = danger ? 1.9 : 4.2;
    const sweep = norm((t / period) * TAU);
    // --- Auditor latch: refresh on sweep crossing its bearing, else ~1.5 s ---
    const tp = this._proj(h.x - p.x, h.z - p.z, p.yaw, R);
    if ((this._prevSweep !== null && crossed(this._prevSweep, sweep, tp.theta)) || t - this._lastRefresh > 1.5) {
      const amp = dist > AUDITOR_ALERT_DIST ? 2.2 : 0.8; // slow deterministic jitter when far/hidden
      this._last = { x: h.x + Math.sin(t * 0.9) * amp, z: h.z + Math.cos(t * 0.73) * amp };
      this._lastRefresh = t;
    }
    this._prevSweep = sweep;
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.clip();
    // --- Street blocks ---
    ctx.fillStyle = 'rgba(255, 207, 138, 0.11)'; ctx.strokeStyle = 'rgba(255, 207, 138, 0.18)'; ctx.lineWidth = 0.75;
    for (const b of game.city?.buildings || []) {
      const corners = [[b.x - b.w / 2, b.z - b.d / 2], [b.x + b.w / 2, b.z - b.d / 2], [b.x + b.w / 2, b.z + b.d / 2], [b.x - b.w / 2, b.z + b.d / 2]];
      const pts = corners.map(([x, z]) => this._proj(x - p.x, z - p.z, p.yaw, R));
      if (Math.hypot(b.x - p.x, b.z - p.z) > RANGE + 14) continue;
      ctx.beginPath(); pts.forEach((q, i) => i ? ctx.lineTo(cx + q.x, cy + q.y) : ctx.moveTo(cx + q.x, cy + q.y)); ctx.closePath();
      ctx.fill(); ctx.stroke();
    }
    // --- Range rings ---
    ctx.setLineDash([4, 5]); ctx.strokeStyle = 'rgba(255, 207, 138, 0.22)'; ctx.lineWidth = 1;
    for (const f of [1 / 3, 2 / 3, 1]) { ctx.beginPath(); ctx.arc(cx, cy, R * f, 0, TAU); ctx.stroke(); }
    ctx.setLineDash([]);
    // --- Sweep wedge ---
    const scol = danger ? '255,74,58' : '255,184,92';
    for (let i = 0; i < 18; i++) {
      const a = sweep - i * 0.045, a2 = a - 0.045;
      ctx.fillStyle = `rgba(${scol},${(0.13 * (1 - i / 18)).toFixed(3)})`;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, R, a - Math.PI / 2, a2 - Math.PI / 2, true); ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = `rgba(${scol},0.85)`; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.sin(sweep) * R, cy - Math.cos(sweep) * R); ctx.stroke();
    // --- Forward sight cone ---
    ctx.fillStyle = 'rgba(255, 240, 210, 0.07)';
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx - R * 0.13, cy - R * 0.45); ctx.lineTo(cx + R * 0.13, cy - R * 0.45); ctx.closePath(); ctx.fill();
    // --- Relays ---
    for (const r of game.city?.relays || []) {
      const q = this._proj(r.x - p.x, r.z - p.z, p.yaw, R);
      if (r.active) { ctx.strokeStyle = 'rgba(255,207,138,0.45)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(cx + q.x, cy + q.y, 3.5, 0, TAU); ctx.stroke(); }
      else { ctx.save(); ctx.shadowColor = '#ffb85c'; ctx.shadowBlur = 8; ctx.fillStyle = '#ffb85c'; ctx.beginPath(); ctx.arc(cx + q.x, cy + q.y, 3.5, 0, TAU); ctx.fill(); ctx.restore(); }
    }
    // --- Survivors (< 40 m) ---
    ctx.fillStyle = 'rgba(143,188,212,0.85)';
    for (const n of game.npcs || []) if (Math.hypot(n.x - p.x, n.z - p.z) < 40) {
      const q = this._proj(n.x - p.x, n.z - p.z, p.yaw, R); ctx.beginPath(); ctx.arc(cx + q.x, cy + q.y, 2, 0, TAU); ctx.fill();
    }
    // --- Extraction Gate ---
    const ex = game.city?.extraction;
    if (game.extractionUnlocked && ex) {
      const q = this._proj(ex.x - p.x, ex.z - p.z, p.yaw, R);
      const gx = clamp(cx + q.x, cx - R + 18, cx + R - 18), gy = clamp(cy + q.y, cy - R + 8, cy + R - 8);
      ctx.fillStyle = 'rgba(200,240,200,0.92)'; ctx.strokeStyle = 'rgba(20,40,20,0.6)';
      ctx.beginPath(); ctx.roundRect?.(gx - 17, gy - 7, 34, 14, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#123'; ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('GATE', gx, gy + 0.5);
    }
    // --- Spotters: small crisp diamonds (vs Auditor's fuzzy cloud) ---
    for (const s of game.spotters || []) {
      if (s.active !== true) continue;
      const sd = Math.hypot(s.x - p.x, s.z - p.z);
      if (sd > 45 && !game.extractionUnlocked && !revealSpotter) continue;
      const q = this._proj(s.x - p.x, s.z - p.z, p.yaw, R), sx = cx + q.x, sy = cy + q.y;
      if (revealSpotter && sd > 45) { ctx.save(); ctx.strokeStyle = 'rgba(255,184,92,0.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(sx, sy, 7, 0, TAU); ctx.stroke(); ctx.restore(); }
      if (s.lastPing && typeof game.time === 'number') { // fading ring at ping coords
        const age = game.time - s.lastPing.time;
        if (age >= 0 && age < 2) {
          const pq = this._proj(s.lastPing.x - p.x, s.lastPing.z - p.z, p.yaw, R);
          ctx.save(); ctx.globalAlpha = 0.55 * (1 - age / 2); ctx.strokeStyle = '#ff4a3a'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(cx + pq.x, cy + pq.y, 4 + age * 7, 0, TAU); ctx.stroke(); ctx.restore();
        }
      }
      const locking = s.state === 'LOCKING' || s.state === 'REPORT';
      const color = locking ? (Math.floor(t * 4) % 2 ? '#ff4a3a' : '#8f1f16') : s.state === 'COOLDOWN' ? '#8a8f94' : '#ffb85c';
      ctx.save(); ctx.fillStyle = color; ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(sx, sy - 4); ctx.lineTo(sx + 4, sy); ctx.lineTo(sx, sy + 4); ctx.lineTo(sx - 4, sy); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    }
    // --- Hiding spots (20s scout grant or permanent first-log unlock, < 45 m) ---
    if (revealHiding) {
      ctx.fillStyle = 'rgba(94,184,160,0.75)';
      for (const hs of game.city?.hidingSpots || []) {
        if (Math.hypot(hs.x - p.x, hs.z - p.z) > 45) continue;
        const q = this._proj(hs.x - p.x, hs.z - p.z, p.yaw, R);
        ctx.fillRect(cx + q.x - 1.5, cy + q.y - 1.5, 3, 3);
      }
    }
    // --- Auditor fuzzy cloud (last-seen, pulsing) ---
    if (danger && this._last) {
      const q = this._proj(this._last.x - p.x, this._last.z - p.z, p.yaw, R);
      const lostTimer = typeof h.lostTimer === 'number' ? h.lostTimer : 0;
      const inGrace = lostTimer > 0;
      const rad = R * 0.22 + Math.sin(inGrace ? t * 9 : t * 3) * (inGrace ? 4 : 3);
      const g = ctx.createRadialGradient(cx + q.x, cy + q.y, 0, cx + q.x, cy + q.y, rad);
      g.addColorStop(0, 'rgba(255,74,58,0.85)'); g.addColorStop(0.55, 'rgba(255,74,58,0.38)'); g.addColorStop(1, 'rgba(255,40,20,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx + q.x, cy + q.y, rad, 0, TAU); ctx.fill();
      if (inGrace) {
        // Pursuit-memory telegraph: faint amber-crimson halo ring sweeping around the cloud.
        ctx.save();
        ctx.strokeStyle = 'rgba(255,140,40,0.28)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(cx + q.x, cy + q.y, rad + 6, 0, TAU); ctx.stroke();
        const sweepA = norm(t * 2.4);
        ctx.strokeStyle = 'rgba(255,120,30,0.65)'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(cx + q.x, cy + q.y, rad + 6, sweepA, sweepA + Math.PI * 1.2); ctx.stroke();
        ctx.restore();
      }
    }
    // --- North marker on rim ---
    const nq = this._proj(0, -1, p.yaw, R);
    const nx = cx + Math.sin(nq.theta) * (R - 9), ny = cy - Math.cos(nq.theta) * (R - 9);
    ctx.fillStyle = 'rgba(255,240,210,0.9)'; ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny);
    // --- Player triangle ---
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(cx, cy - 8); ctx.lineTo(cx - 5, cy + 6); ctx.lineTo(cx + 5, cy + 6); ctx.closePath(); ctx.fill();
    ctx.restore();
    // --- Badges: range pill only in danger (threat distance to The Auditor); hidden when calm ---
    const rangeTxt = `~${Math.round(dist)}m`;
    if (this.rangeEl && (this._rangeText !== rangeTxt || this._rangeDanger !== danger)) {
      this.rangeEl.textContent = rangeTxt;
      this.rangeEl.classList.toggle('danger', danger);
      this.rangeEl.style.display = danger ? 'block' : 'none';
      this._rangeText = rangeTxt; this._rangeDanger = danger;
    }
    // --- Target badge: icon + distance — nearest inactive relay, else extraction gate when unlocked ---
    let targetKey = '', targetHtml = '', targetLabel = '', targetGate = false;
    const pending = (game.city?.relays || []).filter((r) => !r.active);
    if (pending.length) {
      const near = pending.reduce((a, b) => Math.hypot(b.x - p.x, b.z - p.z) < Math.hypot(a.x - p.x, a.z - p.z) ? b : a);
      const d = Math.round(Math.hypot(near.x - p.x, near.z - p.z));
      targetKey = `relay:${d}`; targetHtml = `${relayIconSmall()}<span>${d}m</span>`; targetLabel = `Nearest relay ${d}m`;
    } else if (game.extractionUnlocked && game.city?.extraction) {
      const d = Math.round(Math.hypot(game.city.extraction.x - p.x, game.city.extraction.z - p.z));
      targetGate = true; targetKey = `gate:${d}`; targetHtml = `${gateIconSmall()}<span>${d}m</span>`; targetLabel = `Extraction gate ${d}m`;
    }
    if (this.targetEl && this._targetKey !== targetKey) {
      this.targetEl.innerHTML = targetHtml;
      this.targetEl.classList.toggle('gate', targetGate);
      this.targetEl.setAttribute('aria-label', targetLabel);
      this.targetEl.style.display = targetKey ? 'inline-flex' : 'none';
      this._targetKey = targetKey;
    }
    const showTimer = game.extractionTimer !== null && game.extractionTimer !== undefined && game.state === 'playing';
    const timerTxt = showTimer ? fmt(Math.max(0, Math.ceil(game.extractionTimer))) : '';
    if (this.timerEl && this._timerText !== timerTxt) { this.timerEl.textContent = timerTxt; this.timerEl.style.display = timerTxt ? 'block' : 'none'; this._timerText = timerTxt; }
  }
}
