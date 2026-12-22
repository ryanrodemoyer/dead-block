// Raw WebGL2 renderer: static city + instanced-model characters + ash particles.
import { WORLD_VS, WORLD_FS, PARTICLE_VS, PARTICLE_FS, CONE_VS, CONE_FS } from './shaders.js';
import { groundGeometry, cityGeometry, hunterGeometry, npcGeometry, particleGeometry, bottleGeometry, shatterGeometry, logGeometry, spotterBodyGeometry, spotterLensGeometry, spotterConeGeometry } from './geometry.js';
const I = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
function persp(fov, a, n, f) {
  const t = 1 / Math.tan(fov / 2), m = new Float32Array(16);
  m[0] = t / a; m[5] = t; m[10] = (f + n) / (n - f); m[11] = -1; m[14] = 2 * f * n / (n - f);
  return m;
}
function viewMat(pos, yaw, pitch) {
  const d = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
  const r = [Math.cos(yaw), 0, Math.sin(yaw)];
  const u = [r[1] * d[2] - r[2] * d[1], r[2] * d[0] - r[0] * d[2], r[0] * d[1] - r[1] * d[0]];
  const m = new Float32Array(16);
  const rows = [r, u, d.map((v) => -v)]; // view space: camera looks down -z, so third row is -forward
  for (let col = 0; col < 3; col++) for (let row = 0; row < 3; row++) m[col * 4 + row] = rows[row][col];
  m[12] = -(r[0] * pos[0] + r[1] * pos[1] + r[2] * pos[2]);
  m[13] = -(u[0] * pos[0] + u[1] * pos[1] + u[2] * pos[2]);
  m[14] = d[0] * pos[0] + d[1] * pos[1] + d[2] * pos[2];
  m[15] = 1; return m;
}
function modelMat(x, z, yaw, bob = 0, breathe = 0, scale = 1, sway = 0) {
  const c = Math.cos(yaw), s = Math.sin(yaw), m = I();
  m[0] = c * scale; m[2] = -s * scale; m[8] = s * scale; m[10] = c * scale; m[12] = x + sway; m[13] = bob + breathe; m[14] = z;
  return m;
}
export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true });
    if (!this.gl) throw new Error('WebGL2 unavailable');
    this.gl.enable(this.gl.DEPTH_TEST);
    this.prog = this.makeProg(WORLD_VS, WORLD_FS);
    this.pProg = this.makeProg(PARTICLE_VS, PARTICLE_FS);
    this.coneProg = this.makeProg(CONE_VS, CONE_FS);
    this.buffers = [];
  }
  makeProg(vs, fs) {
    const gl = this.gl, mk = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }
  upload(geo) {
    const gl = this.gl, mk = (data, type) => { const b = gl.createBuffer(); gl.bindBuffer(type, b); gl.bufferData(type, data, gl.STATIC_DRAW); return b; };
    const b = { pos: mk(new Float32Array(geo.pos), gl.ARRAY_BUFFER), norm: mk(new Float32Array(geo.norm), gl.ARRAY_BUFFER),
      col: mk(new Float32Array(geo.col), gl.ARRAY_BUFFER), type: mk(new Float32Array(geo.type), gl.ARRAY_BUFFER),
      idx: mk(new Uint32Array(geo.idx), gl.ELEMENT_ARRAY_BUFFER), count: geo.idx.length };
    this.buffers.push(b); return b;
  }
  build(city) {
    this.groundBuf = this.upload(groundGeometry(city));
    this.cityBuf = this.upload(cityGeometry(city));
    this.hunterBuf = this.upload(hunterGeometry());
    this.bottleBuf = this.upload(bottleGeometry());
    this.shatterBuf = this.upload(shatterGeometry());
    this.logBuf = this.upload(logGeometry());
    // Clerk variants by lens state: amber sweep, pulsing crimson lock, dim slate cooldown.
    this.spotterBufs = new Map([
      ['amber', { body: this.upload(spotterBodyGeometry()), lens: this.upload(spotterLensGeometry('amber')) }],
      ['crimson', { body: this.upload(spotterBodyGeometry()), lens: this.upload(spotterLensGeometry('crimson')) }],
      ['slate', { body: this.upload(spotterBodyGeometry()), lens: this.upload(spotterLensGeometry('slate')) }],
    ]);
    // Translucent sweep cones (amber / pulsing crimson only; COOLDOWN skips).
    this.spotterConeBufs = new Map([
      ['amber', this.uploadCone(spotterConeGeometry([1.0, 0.72, 0.25]))],
      ['crimson', this.uploadCone(spotterConeGeometry([1.0, 0.25, 0.14]))],
    ]);
    this.npcBufs = new Map();
    const coats = [[0.35, 0.25, 0.15], [0.2, 0.3, 0.22], [0.3, 0.22, 0.35], [0.4, 0.32, 0.2], [0.22, 0.25, 0.35]];
    const skins = [[0.48, 0.38, 0.3], [0.42, 0.33, 0.26], [0.55, 0.44, 0.35], [0.38, 0.3, 0.24], [0.5, 0.4, 0.32]];
    city.npcs.forEach((n, i) => this.npcBufs.set(n.id, this.upload(npcGeometry(coats[i % coats.length], skins[i % skins.length]))));
    const pg = particleGeometry(420);
    const mk = (data, type) => { const b = this.gl.createBuffer(); this.gl.bindBuffer(type, b); this.gl.bufferData(type, data, this.gl.STATIC_DRAW); return b; };
    this.part = { pos: mk(new Float32Array(pg.pos), this.gl.ARRAY_BUFFER), seed: mk(new Float32Array(pg.seed), this.gl.ARRAY_BUFFER), count: pg.pos.length / 3 };
  }
  uploadCone(geo) {
    const gl = this.gl, mk = (data, type) => { const b = gl.createBuffer(); gl.bindBuffer(type, b); gl.bufferData(type, data, gl.STATIC_DRAW); return b; };
    const b = { pos: mk(new Float32Array(geo.pos), gl.ARRAY_BUFFER), norm: mk(new Float32Array(geo.norm), gl.ARRAY_BUFFER),
      col: mk(new Float32Array(geo.col), gl.ARRAY_BUFFER), fade: mk(new Float32Array(geo.fade), gl.ARRAY_BUFFER),
      idx: mk(new Uint32Array(geo.idx), gl.ELEMENT_ARRAY_BUFFER), count: geo.idx.length };
    this.buffers.push(b); return b;
  }
  drawCone(buf, model, alphaScale) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.pos); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.norm); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.col); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.fade); gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf.idx);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.coneProg, 'uModel'), false, model);
    gl.uniform1f(gl.getUniformLocation(this.coneProg, 'uAlphaScale'), alphaScale);
    gl.drawElements(gl.TRIANGLES, buf.count, gl.UNSIGNED_INT, 0);
  }
  bindWorld(buf) {
    const gl = this.gl;
    const attrs = [[0, this.groundBuf, 'pos', 3], [1, buf, 'norm', 3]];
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.pos); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.norm); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.col); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.type); gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf.idx);
    return buf.count;
  }
  draw(buf, model) {
    const gl = this.gl; this.bindWorld(buf);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.prog, 'uModel'), false, model);
    gl.drawElements(gl.TRIANGLES, buf.count, gl.UNSIGNED_INT, 0);
  }
  render(state, time, eye) {
    const gl = this.gl, { width: w, height: h } = this.canvas;
    // Smooth blackout blend: 0 normal -> 1 when Relay 3/3 unlocks extraction.
    if (this._blackout === undefined) this._blackout = state.extractionUnlocked ? 1 : 0;
    const dt = this._lastTime === undefined ? 0 : Math.max(0, Math.min(0.1, time - this._lastTime));
    this._lastTime = time;
    const blackoutTarget = state.extractionUnlocked === true ? 1 : 0;
    this._blackout += (blackoutTarget - this._blackout) * (1 - Math.exp(-2.2 * Math.max(dt, 1 / 60)));
    if (Math.abs(blackoutTarget - this._blackout) < 0.005) this._blackout = blackoutTarget;
    const blackout = this._blackout;
    gl.viewport(0, 0, w, h); gl.clearColor(0.36 * (1 - 0.8 * blackout), 0.28 * (1 - 0.7 * blackout), 0.2 * (1 - 0.5 * blackout), 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.prog);
    const proj = persp(1.15, w / Math.max(h, 1), 0.1, 600);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.prog, 'uProj'), false, proj);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.prog, 'uView'), false, viewMat(eye, state.player.yaw, state.player.pitch));
    gl.uniform1f(gl.getUniformLocation(this.prog, 'uTime'), time);
    gl.uniform3f(gl.getUniformLocation(this.prog, 'uCam'), eye[0], eye[1], eye[2]);
    gl.uniform1f(gl.getUniformLocation(this.prog, 'uDread'), state.player.dread || 0);
    gl.uniform1f(gl.getUniformLocation(this.prog, 'uBlackout'), blackout);
    const flash = state.player.flashlight ? 1 : 0;
    gl.uniform1f(gl.getUniformLocation(this.prog, 'uFlashOn'), flash);
    gl.uniform3f(gl.getUniformLocation(this.prog, 'uFlashPos'), eye[0], eye[1] - 0.15, eye[2]);
    gl.uniform3f(gl.getUniformLocation(this.prog, 'uFlashDir'), Math.sin(state.player.yaw) * Math.cos(state.player.pitch), Math.sin(state.player.pitch), -Math.cos(state.player.yaw) * Math.cos(state.player.pitch));
    // Nearest lamps + hunter glow + relay beacons as dynamic point lights.
    const lights = [], cols = [];
    // One slot freed for the pale-green gate beacon in blackout (uLights max 8).
    const sorted = [...state.city.lamps].map((l) => ({ ...l, d: Math.hypot(l.x - eye[0], l.z - eye[2]) })).sort((a, b) => a.d - b.d).slice(0, blackout > 0.5 ? 3 : 4);
    for (const l of sorted) {
      // City-wide flicker grows with phase; lamps within 22m of the Auditor stutter/dim/drop out.
      // Blackout (Relay 3/3): lamps drop to ~16% with occasional dying amber sputters.
      const amp = 0.25 + (state.phase || 0) * 0.08, flick = 0.75 + amp * Math.sin(time * (9 + state.phase * 0.7) + l.phase) * Math.sin(time * 3.7 + l.phase * 2);
      let inten = 3.1 * flick * l.intensity * (1 - 0.84 * blackout);
      if (blackout > 0.05) { const sput = Math.sin(time * 13.7 + l.phase * 7.3) * Math.sin(time * 4.1 + l.phase * 3.1); inten *= sput > 0.86 ? 3.2 : (0.4 + 0.4 * Math.abs(sput)); }
      const dh = Math.hypot(l.x - state.hunter.x, l.z - state.hunter.z);
      if (dh < 22) { const stutter = Math.sin(time * 17 + l.phase * 13) * Math.sin(time * 5.3 + l.phase); inten = stutter > 0.35 ? 0.12 : inten * (0.15 + 0.35 * Math.abs(stutter)); }
      lights.push([l.x + 1.3, 4.85, l.z, inten]); cols.push([1.0, 0.6, 0.2]); }
    lights.push([state.hunter.x, 2.6, state.hunter.z, 0.5]); cols.push([0.7, 0.85, 1.0]);
    for (const r of state.city.relays) { // beacon light at mast top (39.6m), pulsing while unactivated; kept bright in blackout
      const inten = r.active ? (blackout > 0.5 ? 3.2 : 2.2) : Math.max(0.4, 1.6 + Math.sin(time * 3.5 + r.x * 0.1) * 1.1);
      lights.push([r.x, 39.6, r.z, inten]); cols.push(r.active ? [1, 0.4, 0.1] : [1, 0.6, 0.2]); }
    if (state.extractionUnlocked) { // pale-green gate beacon: the readable 60s-dash target
      lights.push([state.city.extraction.x, 3.6, state.city.extraction.z, 2.6 + Math.sin(time * 3) * 0.6]); cols.push([0.55, 1.0, 0.65]); }
    gl.uniform4fv(gl.getUniformLocation(this.prog, 'uLights'), new Float32Array(lights.flat()));
    gl.uniform3fv(gl.getUniformLocation(this.prog, 'uLightCol'), new Float32Array(cols.flat()));
    gl.uniform1i(gl.getUniformLocation(this.prog, 'uLightCount'), lights.length);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.draw(this.groundBuf, I()); this.draw(this.cityBuf, I());
    for (const npc of state.npcs) { const buf = this.npcBufs.get(npc.id); if (buf) this.draw(buf, modelMat(npc.x, npc.z, npc.id.length, 0, Math.sin(time * 1.6 + npc.x) * 0.015)); }
    // Eerie slow breathing/sway: deep vertical bob + slow lateral drift (subtle, ~4 cm).
    this.draw(this.hunterBuf, modelMat(state.hunter.x, state.hunter.z, state.hunter.yaw, Math.sin(time * 0.5) * 0.008, Math.sin(time * 0.9) * 0.035 + Math.sin(time * 0.37) * 0.015, 1, Math.sin(time * 0.55) * 0.04));
    for (const s of state.spotters || []) {
      if (s.active !== true) continue;
      const kind = (s.state === 'LOCKING' || s.state === 'REPORT') ? 'crimson' : s.state === 'COOLDOWN' ? 'slate' : 'amber';
      const v = this.spotterBufs?.get(kind); if (!v) continue;
      const m = modelMat(s.x, s.z, s.yaw);
      this.draw(v.body, m);
      const pulse = kind === 'crimson' ? 1 + 0.16 * Math.sin(time * 10 + (s.id || 0) * 1.7) : 1;
      this.draw(v.lens, modelMat(s.x, s.z, s.yaw, 0, 0, pulse));
    }
    for (const l of state.city.logs || []) if (!l.collected) this.draw(this.logBuf, modelMat(l.x, l.z, 0.4, 0, 0));
    // Flying decoy bottles: small amber glints arcing (parabola over their 0.6s flight).
    for (const b of state.bottles || []) { const el = Math.max(0, 0.6 - b.timer), h = 1.0 + 3.4 * el - 4.4 * el * el; this.draw(this.bottleBuf, modelMat(b.x, b.z, Math.atan2(b.dx, -b.dz), 0, Math.max(0.05, h))); }
    // Shatter shards: smooth shrink/fade from timer (1.2s -> 0), no sin blinking.
    if (state.lastShatter) { const life = Math.max(0, Math.min(1, state.lastShatter.timer / 1.2)); this.draw(this.shatterBuf, modelMat(state.lastShatter.x, state.lastShatter.z, 0, 0, 0, life)); }
    // Translucent sweep cones: after the opaque world + Clerk body/lens,
    // depth-tested but not depth-writing, so they wash over the pavement.
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    gl.useProgram(this.coneProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.coneProg, 'uProj'), false, proj);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.coneProg, 'uView'), false, viewMat(eye, state.player.yaw, state.player.pitch));
    for (const s of state.spotters || []) {
      if (s.active !== true || s.state === 'COOLDOWN') continue;
      const kind = (s.state === 'LOCKING' || s.state === 'REPORT') ? 'crimson' : 'amber';
      const cone = this.spotterConeBufs?.get(kind); if (!cone) continue;
      const pulse = kind === 'crimson' ? 0.75 + 0.25 * Math.sin(time * 10 + (s.id || 0) * 1.7) : 1;
      this.drawCone(cone, modelMat(s.x, s.z, s.yaw), 0.28 * pulse);
    }
    gl.depthMask(true); gl.disable(gl.BLEND);
    // Ash particles
    gl.useProgram(this.pProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.pProg, 'uProj'), false, proj);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.pProg, 'uView'), false, viewMat(eye, state.player.yaw, state.player.pitch));
    gl.uniform1f(gl.getUniformLocation(this.pProg, 'uTime'), time);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.part.pos); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.part.seed); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.POINTS, 0, this.part.count); gl.disable(gl.BLEND);
  }
}
