// Headless Chrome CDP inspection: screenshots, gameplay video, metrics.json.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { get as httpGet } from 'node:http';
import { createServer } from 'node:net';
const freePort = () => new Promise((res, rej) => { const s = createServer(); s.once('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const ROOT = fileURLToPath(new URL('..', import.meta.url));
// Parallel-safe: free port unless PORT is explicitly set (never hardcode 4190),
// and OUT_DIR unless unset (default artifacts/latest).
const OUT = process.env.OUT_DIR ? resolve(ROOT, process.env.OUT_DIR) : join(ROOT, 'artifacts', 'latest');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
let PORT, DBG;
let server, chrome, ws, seq = 0; const pending = new Map(); const consoleErrors = [];
async function waitFor(fn, label, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch {} await sleep(250); }
  throw new Error(`timeout waiting for ${label}`);
}
function httpGetJson(url) { return new Promise((res, rej) => httpGet(url, (r) => { let d=''; r.on('data',c=>d+=c); r.on('end',()=>{ try{res(JSON.parse(d))}catch(e){rej(e)} }); }).on('error', rej)); }
async function httpJson(url) { return httpGetJson(url); }
async function httpOk(url) { return new Promise((res) => httpGet(url, (r) => { r.resume(); res(r.statusCode === 200); }).on('error', () => res(false))); }
class CDP {
  constructor(sock) { this.ws = sock; sock.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const { resolve, reject } = pending.get(m.id); pending.delete(m.id); m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result); }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push(m.params.args?.map((a) => a.value || a.description || '').join(' ') || 'console.error');
    if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(m.params.exceptionDetails?.text || 'exception');
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && !m.params.entry.text.includes('favicon')) consoleErrors.push(m.params.entry.text);
  }); }
  send(method, params = {}) { return new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  async shot(path) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(path, Buffer.from(r.data, 'base64'));
  }
}
async function main() {
  mkdirSync(OUT, { recursive: true });
  PORT = process.env.PORT ? Number(process.env.PORT) : await freePort();
  server = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  await waitFor(async () => httpOk(`http://127.0.0.1:${PORT}/`), 'server');
  DBG = await freePort(); // dynamically chosen debug port; never touch other Chrome processes
  const profile = mkdtempSync(join(tmpdir(), 'deadblock-chrome-'));
  chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DBG}`, '--remote-debugging-address=127.0.0.1',
    '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--window-size=1280,720', `--user-data-dir=${profile}`, `http://127.0.0.1:${PORT}/?agent=1`], { stdio: 'ignore' });
  const targets = await waitFor(async () => { const t = await httpJson(`http://127.0.0.1:${DBG}/json/list`); return t.find((x) => x.type === 'page') || null; }, 'chrome target');
  ws = new WebSocket(targets.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  const cdp = new CDP(ws);
  await cdp.send('Page.enable'); await cdp.send('Runtime.enable'); await cdp.send('Log.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?agent=1` });
  await waitFor(async () => cdp.eval('!!window.__DEAD_BLOCK__'), 'API');
  // Deterministic captures: freeze rAF auto-stepping; drive the sim only via stepSim().
  try { await cdp.eval('window.__DEAD_BLOCK__.setFrozen?.(true)'); } catch {}
  await sleep(800);
  await cdp.shot(join(OUT, '01-title.png'));
  await cdp.eval('__DEAD_BLOCK__.startGame()'); await sleep(400);
  // 02 street: flashlight down the north avenue
  await cdp.eval(`__DEAD_BLOCK__.setFlashlight(true); __DEAD_BLOCK__.setPlayerPose(0, 78, 0, 0); __DEAD_BLOCK__.stepSim(0.1, 3);`);
  await sleep(350); await cdp.shot(join(OUT, '02-street.png'));
  // 03 NPC: stand beside Marta and talk
  const lm = await cdp.eval('__DEAD_BLOCK__.getLandmarks()');
  const npc = lm.npcs[0];
  await cdp.eval(`__DEAD_BLOCK__.setPlayerPose(${npc.x + 1.3}, ${npc.z + 1.3}, -Math.PI/4, 0); __DEAD_BLOCK__.interact();`);
  await sleep(350); await cdp.shot(join(OUT, '03-npc.png'));
  // 04 Hunter: HUNT down the avenue + hold breath, camera aimed straight at him.
  // Throw the decoy off-axis (yaw +0.5) BEFORE the shot and let it fly clear (0.6s flight)
  // so no bottle sits between the camera and the Hunter's face/chest; restore yaw 0.
  await cdp.eval(`__DEAD_BLOCK__.setFlashlight(true); __DEAD_BLOCK__.setPlayerPose(0, 84, 0, 0); __DEAD_BLOCK__.setHunterState('HUNT', 0, 70); __DEAD_BLOCK__.stepSim(0.1, 2, {holdBreath:true}); __DEAD_BLOCK__.setPlayerPose(0, 84, 0.5, 0); __DEAD_BLOCK__.throwDecoy(); __DEAD_BLOCK__.setPlayerPose(0, 84, 0, 0); __DEAD_BLOCK__.stepSim(0.1, 9, {holdBreath:true});`);
  await sleep(180); await cdp.shot(join(OUT, '04-hunter.png'));
  // 07 Clerk: park the Hunter far away, then stand ~10 m in front of the active
  // Clerk (spotters[0], via telemetry — no setSpotterState exposed) looking back
  // at its lens + ground sweep cone.
  const spot = (await cdp.eval('__DEAD_BLOCK__.getTelemetry()')).spotters[0];
  if (spot?.active) {
    const fx = Math.sin(spot.yaw), fz = -Math.cos(spot.yaw), rx = -fz, rz = fx; // facing + right
    const relays = (await cdp.eval('__DEAD_BLOCK__.getLandmarks()')).relays || [];
    const segClear = (px, pz) => relays.every((r) => { // distance relay->segment camera->Clerk >= 2.5m
      const dx = spot.x - px, dz = spot.z - pz, len2 = dx * dx + dz * dz;
      const t = len2 ? Math.min(1, Math.max(0, ((r.x - px) * dx + (r.z - pz) * dz) / len2)) : 0;
      return Math.hypot(r.x - (px + dx * t), r.z - (pz + dz * t)) >= 2.5;
    });
    // Prefer 9m straight ahead on the Clerk's sightline; nudge laterally / to
    // 8 or 10m only if a relay terminal would sit between camera and Clerk.
    let px = spot.x + fx * 9, pz = spot.z + fz * 9;
    outer: for (const d of [9, 8, 10]) for (const lat of [0, -1.5, 1.5, -3, 3]) {
      if (segClear(spot.x + fx * d + rx * lat, spot.z + fz * d + rz * lat)) { px = spot.x + fx * d + rx * lat; pz = spot.z + fz * d + rz * lat; break outer; }
    }
    const lookYaw = Math.atan2(spot.x - px, -(spot.z - pz)); // yaw whose forward (-sin? see viewMat) points at Clerk: forward=(sin, -cos)
    await cdp.eval(`__DEAD_BLOCK__.setHunterState('PATROL', 0, 104); __DEAD_BLOCK__.setFlashlight(true); __DEAD_BLOCK__.setPlayerPose(${px}, ${pz}, ${lookYaw}, 0); __DEAD_BLOCK__.stepSim(0.1, 1);`);
    await sleep(180); await cdp.shot(join(OUT, '07-clerk.png'));
  }
  // Video: 16 continuous first-person frames turning/moving north
  const framesDir = join(OUT, 'frames'); mkdirSync(framesDir, { recursive: true });
  for (let i = 0; i < 16; i++) {
    await cdp.eval(`__DEAD_BLOCK__.setPlayerPose(0, ${104 - i * 4}, ${Math.sin(i * 0.45) * 0.35}, 0); __DEAD_BLOCK__.stepSim(0.1, 2, {forward:true});`);
    await sleep(90);
    await cdp.shot(join(framesDir, `f${String(i).padStart(2, '0')}.png`));
  }
  const ff = spawnSync('ffmpeg', ['-y', '-framerate', '8', '-i', join(framesDir, 'f%02d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', join(OUT, 'gameplay.mp4')], { encoding: 'utf8' });
  if (ff.status !== 0) console.error('ffmpeg failed', ff.stderr?.slice(-500));
  // 05 mobile portrait viewport
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 430, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await cdp.eval('location.reload()'); await waitFor(async () => cdp.eval('!!window.__DEAD_BLOCK__'), 'API mobile portrait');
  await cdp.eval('__DEAD_BLOCK__.startGame()'); await sleep(500);
  await cdp.shot(join(OUT, '05-mobile.png'));
  // 06 mobile landscape viewport
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: true });
  await cdp.eval('location.reload()'); await waitFor(async () => cdp.eval('!!window.__DEAD_BLOCK__'), 'API mobile landscape');
  await cdp.eval('__DEAD_BLOCK__.startGame()'); await sleep(500);
  await cdp.shot(join(OUT, '06-mobile-landscape.png'));
  const telemetry = await cdp.eval('__DEAD_BLOCK__.getTelemetry()');
  const canvasInfo = await cdp.eval(`(()=>{const c=document.querySelector('canvas'); return {width:c.width,height:c.height,webgl2:!!c.getContext};})()`);
  const shots = ['01-title.png', '02-street.png', '03-npc.png', '04-hunter.png', '07-clerk.png', '05-mobile.png', '06-mobile-landscape.png'].map((f) => ({ file: f, exists: existsSync(join(OUT, f)) }));
  const video = { file: 'gameplay.mp4', exists: existsSync(join(OUT, 'gameplay.mp4')) };
  const pass = shots.every((s) => s.exists) && video.exists && consoleErrors.length === 0 && telemetry.errorCount === 0 && !!telemetry;
  const metrics = { api: true, canvas: canvasInfo, telemetry, consoleErrors, errorCount: telemetry.errorCount, screenshots: shots, video, pass };
  writeFileSync(join(OUT, 'metrics.json'), JSON.stringify(metrics, null, 2));
  console.log(JSON.stringify(metrics, null, 2));
  if (!pass) process.exitCode = 1;
}
main().catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(async () => { try { ws?.close(); } catch {} await sleep(200);
    if (process.platform === 'win32' && chrome?.pid) { try { spawnSync('taskkill', ['/F', '/T', '/PID', String(chrome.pid)], { env: { ...process.env, MSYS_NO_PATHCONV: '1' } }); } catch {} }
    else try { chrome?.kill(); } catch {}
    try { server?.kill(); } catch {} });
