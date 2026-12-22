// Headless Chrome CDP audit of all 3 relays (+ north gate): static collider /
// reachability audit (same seeded generateCity the browser runs) + in-browser
// walk-to-relay videos, prompt checks and compass checks.
// Safe CDP pattern, mirroring scripts/inspect.mjs: dynamic debug port,
// PID-tree cleanup only (NEVER taskkill /IM chrome.exe).
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { get as httpGet } from 'node:http';
import { createServer } from 'node:net';
import { generateCity } from '../js/sim/city-gen.js';
import { hasLOS } from '../js/sim/collision.js';

const freePort = () => new Promise((res, rej) => { const s = createServer(); s.once('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const ROOT = fileURLToPath(new URL('..', import.meta.url));
// Parallel-safe: free port unless PORT is explicitly set (never hardcode 4190/4191),
// and OUT_DIR unless unset (default artifacts/relays).
const OUT = process.env.OUT_DIR ? resolve(ROOT, process.env.OUT_DIR) : join(ROOT, 'artifacts', 'relays');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
let PORT, DBG;
let server, chrome, ws, seq = 0; const pending = new Map(); const consoleErrors = [];
async function waitFor(fn, label, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch {} await sleep(250); }
  throw new Error(`timeout waiting for ${label}`);
}
function httpGetJson(url) { return new Promise((res, rej) => httpGet(url, (r) => { let d = ''; r.on('data', c => d += c); r.on('end', () => { try { res(JSON.parse(d)) } catch (e) { rej(e) } }); }).on('error', rej)); }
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
  async shot(path) { const r = await this.send('Page.captureScreenshot', { format: 'png' }); writeFileSync(path, Buffer.from(r.data, 'base64')); }
}

// ---------- Static audit (Node, identical seeded city to the browser) ----------
const SEED = 1337;
const city = generateCity(SEED);
const edgeDist = (x, z, cl) => { const cx = Math.max(cl.minX, Math.min(x, cl.maxX)), cz = Math.max(cl.minZ, Math.min(z, cl.maxZ)); return Math.hypot(x - cx, z - cz); };
const freeCell = (x, z) => x >= -125.4 && x <= 125.4 && z >= -125.4 && z <= 125.4 && city.colliders.every((cl) => edgeDist(x, z, cl) >= 0.6 - 1e-9);
const fogFactor = (d) => 1 - Math.exp(-d * d * 0.00045); // shaders.js fog

// BFS on a 0.5 m grid from spawn (0,104) through cells a 0.6 m circle fits in.
function bfsPaths() {
  const STEP = 0.5, key = (x, z) => x.toFixed(1) + ',' + z.toFixed(1);
  const parent = new Map([[key(0, 104), null]]); const q = [[0, 104]];
  while (q.length) {
    const [x, z] = q.shift();
    for (const [dx, dz] of [[STEP, 0], [-STEP, 0], [0, STEP], [0, -STEP], [STEP, STEP], [STEP, -STEP], [-STEP, STEP], [-STEP, -STEP]]) {
      const nx = +(x + dx).toFixed(1), nz = +(z + dz).toFixed(1), k = key(nx, nz);
      if (!parent.has(k) && freeCell(nx, nz)) { parent.set(k, [x, z]); q.push([nx, nz]); }
    }
  }
  const pathTo = (tx, tz) => { const p = []; let cur = [tx, tz]; while (cur) { p.unshift(cur); cur = parent.get(key(cur[0], cur[1])); } return p; };
  return { parent, key, pathTo };
}
const { parent: bfsParent, key: bfsKey, pathTo } = bfsPaths();

function staticAudit(target) {
  const { x, z } = target;
  const sorted = city.colliders.map((cl) => ({ kind: cl.kind, edgeDistance: +edgeDist(x, z, cl).toFixed(3), collider: cl }))
    .sort((a, b) => a.edgeDistance - b.edgeDistance).slice(0, 4);
  const inside = city.colliders.filter((cl) => x >= cl.minX && x <= cl.maxX && z >= cl.minZ && z <= cl.maxZ);
  const nearBuildings = city.buildings.filter((b) => Math.hypot(b.x - x, b.z - z) < 20)
    .map((b) => ({ x: +b.x.toFixed(2), z: +b.z.toFixed(2), w: +b.w.toFixed(2), d: +b.d.toFixed(2), height: +b.h.toFixed(1),
      minX: +(b.x - b.w / 2).toFixed(2), maxX: +(b.x + b.w / 2).toFixed(2), minZ: +(b.z - b.d / 2).toFixed(2), maxZ: +(b.z + b.d / 2).toFixed(2) }));
  // Closest reachable 0.5 m cell, and how many reachable cells lie within prompt range.
  let closest = null; let reachableWithin32 = 0;
  for (const k of bfsParent.keys()) { const [cx, cz] = k.split(',').map(Number); const d = Math.hypot(cx - x, cz - z);
    if (!closest || d < closest.distance) closest = { x: cx, z: cz, distance: +d.toFixed(3) };
    if (d < 3.2) reachableWithin32++; }
  // Ground-truth LOS from road-line intersections (the streets a player actually uses).
  const losFromRoads = city.roadLines.flatMap((rx) => city.roadLines.filter((rz) => !(Math.abs(rx) <= 18 && Math.abs(rz) <= 18)).map((rz) => ({ x: rx, z: rz, distance: +Math.hypot(rx - x, rz - z).toFixed(1), los: hasLOS(rx, rz, x, z, city.colliders) })))
    .sort((a, b) => a.distance - b.distance).slice(0, 4);
  const distFromSpawn = +Math.hypot(x - 0, z - 104).toFixed(1);
  return {
    x, z,
    insideColliders: inside.map((c) => c.kind),
    insideBuilding: inside.some((c) => c.kind === 'building'),
    nearestColliders: sorted,
    nearestColliderDistance: sorted[0]?.edgeDistance ?? null,
    nearestColliderKind: sorted[0]?.kind ?? null,
    nearestBuildingHeight: nearBuildings.length ? Math.max(...nearBuildings.map((b) => b.height)) : null,
    relayMastTopHeight: 40.6, groundTerminalHeight: 1.6,
    mastAboveNearestBuildings: nearBuildings.length ? nearBuildings.every((b) => b.height < 40.6) : true,
    nearestBuildings: nearBuildings,
    closestReachableCell: closest,
    reachableWithin3_2m: reachableWithin32 > 0,
    reachableCellCountWithin3_2m: reachableWithin32,
    losFromSpawn: hasLOS(0, 104, x, z, city.colliders),
    distFromSpawn, fogFactorFromSpawn: +fogFactor(distFromSpawn).toFixed(3),
    losFromNearestRoadIntersections: losFromRoads,
    losFromAnyRoadIntersection: losFromRoads.some((r) => r.los),
  };
}

// ---------- In-browser walk: BFS path, yaw always centred on the relay ----------
const FRAMES = 22;
async function walkAndCapture(cdp, relay, staticInfo) {
  const framesDir = join(OUT, 'frames', relay.id); mkdirSync(framesDir, { recursive: true });
  // Restart fresh so each relay video starts clean; park the Hunter far away.
  await cdp.eval(`__DEAD_BLOCK__.startGame(); __DEAD_BLOCK__.setFlashlight(true); __DEAD_BLOCK__.setHunterState('PATROL', -120, -120);`);
  await sleep(300);
  const fromSpawn = await cdp.eval(`__DEAD_BLOCK__.setPlayerPose(0, 104, 0, 0); __DEAD_BLOCK__.stepSim(0.1, 1, {holdBreath:true}); __DEAD_BLOCK__.getSnapshot()`);

  const target = staticInfo.closestReachableCell;
  const rawPath = pathTo(target.x, target.z);
  // Thin + resample the polyline by arc length into FRAMES poses.
  const pts = rawPath.filter((_, i) => i % 4 === 0 || i === rawPath.length - 1);
  const segLens = []; let total = 0;
  for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); segLens.push(l); total += l; }
  const poseAt = (dist) => {
    let d = dist;
    for (let i = 0; i < segLens.length; i++) { if (d <= segLens[i] || i === segLens.length - 1) {
      const t = segLens[i] ? Math.min(1, Math.max(0, d / segLens[i])) : 1;
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t]; } d -= segLens[i]; }
    return pts[pts.length - 1];
  };
  const frames = [];
  for (let i = 0; i < FRAMES; i++) {
    const [px, pz] = poseAt((i / (FRAMES - 1)) * total);
    const yaw = Math.atan2(relay.x - px, -(relay.z - pz)); // face the relay exactly
    const pitch = i < FRAMES - 6 ? 0.30 : 0.05; // look up for the mast/beacon, then level for the terminal
    await cdp.eval(`__DEAD_BLOCK__.setPlayerPose(${px}, ${pz}, ${yaw}, ${pitch}); __DEAD_BLOCK__.setHunterState('PATROL', -120, -120); __DEAD_BLOCK__.stepSim(0.1, 2, {holdBreath:true});`);
    await sleep(90);
    const file = `f${String(i).padStart(2, '0')}.png`;
    await cdp.shot(join(framesDir, file));
    const snap = await cdp.eval('__DEAD_BLOCK__.getSnapshot()');
    frames.push({ i, x: +px.toFixed(2), z: +pz.toFixed(2), yaw: +yaw.toFixed(4), pitch, distToRelay: +Math.hypot(relay.x - snap.player.x, relay.z - snap.player.z).toFixed(3),
      compass: snap.compass.relays.find((r) => r.id === relay.id) });
  }
  const ff = spawnSync('ffmpeg', ['-y', '-framerate', '10', '-i', join(framesDir, 'f%02d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', join(OUT, `${relay.id}.mp4`)], { encoding: 'utf8' });
  if (ff.status !== 0) console.error('ffmpeg failed for', relay.id, ff.stderr?.slice(-500));

  // Final verification at the closest reachable cell: prompt (DOM + snapshot),
  // compass when facing the relay, and what interact() actually does.
  const finalPose = `__DEAD_BLOCK__.setPlayerPose(${target.x}, ${target.z}, ${Math.atan2(relay.x - target.x, -(relay.z - target.z))}, 0.05)`;
  await cdp.eval(`${finalPose}; __DEAD_BLOCK__.setHunterState('PATROL', -120, -120); __DEAD_BLOCK__.stepSim(0.1, 3, {holdBreath:true});`);
  await sleep(350); // let the rAF UI update #prompt / #compassLabel
  const promptDom = await cdp.eval(`document.getElementById('prompt').textContent`);
  const compassLabelDom = await cdp.eval(`document.getElementById('compassLabel').textContent`);
  const snap = await cdp.eval('__DEAD_BLOCK__.getSnapshot()');
  const interactResult = await cdp.eval(`__DEAD_BLOCK__.interact()`);
  await sleep(250);
  const promptDomAfterInteract = await cdp.eval(`document.getElementById('prompt').textContent`);
  await cdp.shot(join(OUT, `${relay.id}.png`));
  return {
    video: `${relay.id}.mp4`, videoExists: existsSync(join(OUT, `${relay.id}.mp4`)),
    screenshot: `${relay.id}.png`, screenshotExists: existsSync(join(OUT, `${relay.id}.png`)),
    pathLengthM: +total.toFixed(1), frames, targetCell: target,
    compassFromSpawn: fromSpawn.compass.relays.find((r) => r.id === relay.id),
    compassFromSpawnGeometricDist: +Math.hypot(relay.x, relay.z - 104).toFixed(3),
    compassWhenFacingRelayAtTarget: snap.compass.relays.find((r) => r.id === relay.id),
    finalPlayer: { x: snap.player.x, z: snap.player.z, yaw: snap.player.yaw },
    finalDistanceToRelay: +Math.hypot(relay.x - snap.player.x, relay.z - snap.player.z).toFixed(3),
    promptAppears: promptDom.length > 0, promptText: promptDom, compassLabel: compassLabelDom,
    interactResult, promptAfterInteract: promptDomAfterInteract,
    tuningStarted: !!interactResult && interactResult.kind === 'tuning',
  };
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  PORT = process.env.PORT ? Number(process.env.PORT) : await freePort();
  server = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  await waitFor(async () => httpOk(`http://127.0.0.1:${PORT}/`), 'server');
  DBG = await freePort();
  const profile = mkdtempSync(join(tmpdir(), 'deadblock-relays-chrome-'));
  chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DBG}`, '--remote-debugging-address=127.0.0.1',
    '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--window-size=1280,720', `--user-data-dir=${profile}`, `http://127.0.0.1:${PORT}/?agent=1`], { stdio: 'ignore' });
  const targets = await waitFor(async () => { const t = await httpGetJson(`http://127.0.0.1:${DBG}/json/list`); return t.find((x) => x.type === 'page') || null; }, 'chrome target');
  ws = new WebSocket(targets.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  const cdp = new CDP(ws);
  await cdp.send('Page.enable'); await cdp.send('Runtime.enable'); await cdp.send('Log.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?agent=1` });
  await waitFor(async () => cdp.eval('!!window.__DEAD_BLOCK__'), 'API');
  // Deterministic captures: freeze rAF auto-stepping; drive the sim only via stepSim().
  try { await cdp.eval('window.__DEAD_BLOCK__.setFrozen?.(true)'); } catch {}
  await sleep(800);
  const landmarks = await cdp.eval('__DEAD_BLOCK__.getLandmarks()');
  const relays = city.relays.map((r) => ({ id: r.id, x: r.x, z: r.z, browser: landmarks.relays.find((b) => b.id === r.id) || null }));

  const results = [];
  for (const relay of relays) {
    const s = staticAudit(relay);
    const bugs = [], infos = [];
    if (s.insideBuilding) bugs.push(`BUG: relay centre (${relay.x}, ${relay.z}) is INSIDE a building collider (nearest edge distance ${s.nearestColliderDistance} m) — ground terminal (1.6 m) and mast (40.6 m) are inside a ${s.nearestBuildingHeight} m building.`);
    else if (s.nearestColliderDistance < 0.6) bugs.push(`BUG: relay centre (${relay.x}, ${relay.z}) is ${s.nearestColliderDistance} m from a ${s.nearestColliderKind} collider — inside the player's 0.6 m circle radius; the terminal is effectively clipped into the building.`);
    if (!s.reachableWithin3_2m) bugs.push(`BUG: NO reachable cell within 3.2 m prompt radius — closest reachable cell is ${s.closestReachableCell.distance} m away (${s.closestReachableCell.x}, ${s.closestReachableCell.z}); the player can never see [E] Tune Relay.`);
    if (!s.losFromAnyRoadIntersection) bugs.push(`BUG: no line of sight from any road-line intersection (nearest 4 all blocked by buildings) — relay/mast is invisible from every street.`);
    if (!s.mastAboveNearestBuildings) bugs.push(`BUG: mast top (40.6 m) is BELOW the surrounding buildings (max ${s.nearestBuildingHeight} m) — the beacon cannot be seen over rooftops.`);
    // Fog is distance-only and capped at 0.92 in the shader (compass + mast
    // still guide), so heavy fog from spawn is informational, not a blocker.
    if (s.fogFactorFromSpawn > 0.9) infos.push(`INFO: fog factor from spawn is ${s.fogFactorFromSpawn} (${s.distFromSpawn} m) — beacon dimmed from spawn, compass still guides.`);
    const browser = await walkAndCapture(cdp, relay, s);
    if (!browser.promptAppears) bugs.push(`BUG (browser-verified): at closest reachable cell (${browser.finalPlayer.x}, ${browser.finalPlayer.z}), ${browser.finalDistanceToRelay} m from relay, #prompt is EMPTY — [E] Tune Relay never appears.`);
    if (browser.compassWhenFacingRelayAtTarget && Math.abs(browser.compassWhenFacingRelayAtTarget.bearingDeg) > 1) bugs.push(`BUG: compass bearing when facing the relay is ${browser.compassWhenFacingRelayAtTarget.bearingDeg}°, not 0°.`);
    if (Math.abs((browser.compassFromSpawn?.dist ?? -1) - browser.compassFromSpawnGeometricDist) > 0.01) bugs.push(`BUG: compass distance from spawn ${browser.compassFromSpawn?.dist} m vs geometric ${browser.compassFromSpawnGeometricDist} m.`);
    results.push({ ...relay, static: s, browser, bugs, infos });
  }
  // North extraction gate (bonus check, same audit).
  const gateStatic = staticAudit(city.extraction);
  const gateBugs = [];
  if (gateStatic.insideBuilding) gateBugs.push('Gate centre inside a building.');
  if (!gateStatic.reachableWithin3_2m) gateBugs.push('Gate not reachable within 3.2 m.');
  const report = { seed: SEED, generated: new Date().toISOString(), playerCircleRadius: 0.6, promptRadius: 3.2,
    relays: results, extractionGate: { ...city.extraction, static: gateStatic, bugs: gateBugs },
    verdict: results.map((r) => `${r.id} (${r.x}, ${r.z}): ${r.bugs.length ? 'BROKEN — ' + r.bugs.length + ' issue(s)' : 'OK'}`),
    consoleErrors };
  writeFileSync(join(OUT, 'relays-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (consoleErrors.length) process.exitCode = 1;
}
main().catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(async () => { try { ws?.close(); } catch {} await sleep(200);
    if (process.platform === 'win32' && chrome?.pid) { try { spawnSync('taskkill', ['/F', '/T', '/PID', String(chrome.pid)], { env: { ...process.env, MSYS_NO_PATHCONV: '1' } }); } catch {} }
    else try { chrome?.kill(); } catch {}
    try { server?.kill(); } catch {} });
