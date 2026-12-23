// Headless BFS playthrough bot: plays a full DEAD BLOCK run purely through
// Game.step(dt, input) — no teleporting, no instant relays. Zero dependencies.
import { Game } from '../js/sim/game-state.js';
import { hasLOS, resolveCircle } from '../js/sim/collision.js';

const DT = 0.1;
const CELL = 2; // metres per occupancy-grid cell
const ORIGIN = -126; // world coord of cell (0,0)
const MAX_CELLS = Math.round(252 / CELL); // 126 -> covers -126..126

// --- CLI: --seeds 1337,20261221,42,999 (default: those four) ---
const argv = process.argv.slice(2);
let seeds = [1337, 20261221, 42, 999];
let stepCap = 30000;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--seeds' && argv[i + 1]) seeds = argv[++i].split(',').map(Number).filter(Number.isFinite);
  else if (argv[i].startsWith('--seeds=')) seeds = argv[i].slice(8).split(',').map(Number).filter(Number.isFinite);
  else if (argv[i] === '--cap' && argv[i + 1]) stepCap = Number(argv[++i]) || stepCap;
  else if (argv[i].startsWith('--cap=')) stepCap = Number(argv[i].slice(6)) || stepCap;
}

// --- Occupancy grid + BFS (same idea as inspect-relays.mjs, coarser: 2 m) ---
function buildGrid(city) {
  const edgeDist = (x, z, cl) => {
    const cx = Math.max(cl.minX, Math.min(x, cl.maxX)), cz = Math.max(cl.minZ, Math.min(z, cl.maxZ));
    return Math.hypot(x - cx, z - cz);
  };
  const free = (x, z) =>
    x >= -125.4 && x <= 125.4 && z >= -125.4 && z <= 125.4 &&
    city.colliders.every((cl) => edgeDist(x, z, cl) >= 0.7); // 0.6 m circle + margin
  // Precompute occupancy once per seed.
  const occ = new Uint8Array((MAX_CELLS + 1) * (MAX_CELLS + 1));
  for (let ix = 0; ix <= MAX_CELLS; ix++)
    for (let iz = 0; iz <= MAX_CELLS; iz++)
      occ[iz * (MAX_CELLS + 1) + ix] = free(ORIGIN + ix * CELL, ORIGIN + iz * CELL) ? 1 : 0;
  const idx = (ix, iz) => iz * (MAX_CELLS + 1) + ix;
  const cellOf = (x, z) => [Math.round((x - ORIGIN) / CELL), Math.round((z - ORIGIN) / CELL)];
  const worldOf = (ix, iz) => [ORIGIN + ix * CELL, ORIGIN + iz * CELL];
  const nearestFree = (x, z) => {
    const [cx, cz] = cellOf(x, z);
    for (let r = 0; r <= 4; r++)
      for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const ix = cx + dx, iz = cz + dz;
        if (ix >= 0 && ix <= MAX_CELLS && iz >= 0 && iz <= MAX_CELLS && occ[idx(ix, iz)]) return [ix, iz];
      }
    return [cx, cz];
  };
  // BFS from the player's cell; return the shortest path (world coords) to the
  // reachable free cell closest to (tx,tz) within maxDist, or null.
  // opts.avoid {x,z,r}: block cells within r of the Hunter so routes go around it.
  const findPath = (px, pz, tx, tz, maxDist, opts = {}) => {
    const [sx, sz] = nearestFree(px, pz);
    if (!occ[idx(sx, sz)]) { if (process.env.BOT_DEBUG) console.error(`[debug findPath] start cell ${sx},${sz} not free from ${px.toFixed(1)},${pz.toFixed(1)}`); return null; }
    const blocked = (ix, iz) => opts.avoid && (ix !== sx || iz !== sz) &&
      Math.hypot(ORIGIN + ix * CELL - px, ORIGIN + iz * CELL - pz) > 7 &&
      Math.hypot(ORIGIN + ix * CELL - opts.avoid.x, ORIGIN + iz * CELL - opts.avoid.z) < opts.avoid.r;
    const parent = new Int32Array((MAX_CELLS + 1) * (MAX_CELLS + 1)).fill(-2);
    const queue = [idx(sx, sz)]; parent[idx(sx, sz)] = -1;
    for (let q = 0; q < queue.length; q++) {
      const cur = queue[q], cx = cur % (MAX_CELLS + 1), cz = (cur / (MAX_CELLS + 1)) | 0;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, nz = cz + dz;
        if (nx < 0 || nx > MAX_CELLS || nz < 0 || nz > MAX_CELLS) continue;
        const ni = idx(nx, nz);
        if (parent[ni] === -2 && occ[ni] && !blocked(nx, nz)) { parent[ni] = cur; queue.push(ni); }
      }
    }
    let best = -1, bestD = Infinity;
    for (let i = 0; i < parent.length; i++) {
      if (parent[i] === -2) continue;
      const [wx, wz] = worldOf(i % (MAX_CELLS + 1), (i / (MAX_CELLS + 1)) | 0);
      const d = Math.hypot(wx - tx, wz - tz);
      if (d <= maxDist && d < bestD) { bestD = d; best = i; }
    }
    if (best === -1) { if (process.env.BOT_DEBUG) console.error(`[debug findPath] no cell within ${maxDist} of ${tx},${tz} from ${px.toFixed(1)},${pz.toFixed(1)} avoid=${JSON.stringify(opts.avoid)}`); return null; }
    const path = [];
    for (let cur = best; cur !== -1; cur = parent[cur]) {
      path.unshift(worldOf(cur % (MAX_CELLS + 1), (cur / (MAX_CELLS + 1)) | 0));
    }
    return path;
  };
  // Flee: first BFS-reachable cell that is >=18 m from the Hunter and has no
  // LOS from it (so the Hunter loses sight -> LOST -> SEARCH, where decoys work).
  const findFleePath = (px, pz, hx, hz, tx, tz) => {
    const [sx, sz] = nearestFree(px, pz);
    if (!occ[idx(sx, sz)]) return null;
    const parent = new Int32Array((MAX_CELLS + 1) * (MAX_CELLS + 1)).fill(-2);
    const queue = [idx(sx, sz)]; parent[idx(sx, sz)] = -1;
    for (let q = 0; q < queue.length; q++) {
      const cur = queue[q], cx = cur % (MAX_CELLS + 1), cz = (cur / (MAX_CELLS + 1)) | 0;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, nz = cz + dz;
        if (nx < 0 || nx > MAX_CELLS || nz < 0 || nz > MAX_CELLS) continue;
        const ni = idx(nx, nz);
        if (parent[ni] === -2 && occ[ni]) { parent[ni] = cur; queue.push(ni); }
      }
    }
    for (const cur of queue) {
      const [wx, wz] = worldOf(cur % (MAX_CELLS + 1), (cur / (MAX_CELLS + 1)) | 0);
      if (Math.hypot(wx - px, wz - pz) < 20) continue;
      if (Math.hypot(wx - hx, wz - hz) < 20) continue;
      if (hasLOS(hx, hz, wx, wz, city.colliders)) continue;
      const path = [];
      for (let c = cur; c !== -1; c = parent[c]) path.unshift(worldOf(c % (MAX_CELLS + 1), (c / (MAX_CELLS + 1)) | 0));
      return path;
    }
    return null;
  };
  return { findPath, findFleePath, free };
}

const normAngle = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const hunterDist = (g) => Math.hypot(g.hunter.x - g.player.x, g.hunter.z - g.player.z);
const hunterSees = (g) => hasLOS(g.hunter.x, g.hunter.z, g.player.x, g.player.z, g.city.colliders);

// Player radius 0.6 (moveCircle in game-state.js) and bounds +/-126
// (city-gen.js HALF), verified against js/sim — see tests/fuzz.test.mjs.
const PLAYER_RADIUS = 0.6;
const CLIP_EPS = 0.05;
function minColliderDist(x, z, colliders) {
  let best = Infinity;
  for (const c of colliders) {
    const cx = Math.max(c.minX, Math.min(x, c.maxX)), cz = Math.max(c.minZ, Math.min(z, c.maxZ));
    best = Math.min(best, Math.hypot(x - cx, z - cz)); // 0 if inside the AABB
  }
  return best;
}
function checkInvariants(g, ctx) {
  const p = g.player; let ok = true;
  if (![p.x, p.z, p.yaw, p.stamina, p.breath].every(Number.isFinite)) ok = false;
  if (!(p.stamina >= 0 && p.stamina <= 100)) ok = false;
  if (!(p.breath >= 0 && p.breath <= 100)) ok = false;
  for (const r of g.city.relays) if (!(r.progress >= 0 && r.progress <= 1)) ok = false;
  if (g.tuning && !(g.tuning.progress >= 0 && g.tuning.progress <= 1)) ok = false;
  // Per-step player clipping & bounds: clampBounds keeps the centre within
  // [bound + radius, bound - radius]; resolveCircle keeps dist >= radius.
  const { bounds, colliders } = g.city;
  const inBounds = p.x >= bounds.minX + PLAYER_RADIUS - CLIP_EPS && p.x <= bounds.maxX - PLAYER_RADIUS + CLIP_EPS &&
    p.z >= bounds.minZ + PLAYER_RADIUS - CLIP_EPS && p.z <= bounds.maxZ - PLAYER_RADIUS + CLIP_EPS;
  const dist = minColliderDist(p.x, p.z, colliders);
  if (!inBounds || dist < PLAYER_RADIUS - CLIP_EPS) {
    const nearest = colliders.reduce((a, c) => {
      const cx = Math.max(c.minX, Math.min(p.x, c.maxX)), cz = Math.max(c.minZ, Math.min(p.z, c.maxZ));
      return Math.hypot(p.x - cx, p.z - cz) < Math.hypot(p.x - Math.max(a.minX, Math.min(p.x, a.maxX)), p.z - Math.max(a.minZ, Math.min(p.z, a.maxZ))) ? c : a;
    }, colliders[0]);
    ok = false;
    ctx.violations.push({ step: ctx.steps, invariant: !inBounds ? 'player.out-of-bounds' : 'player.collider-overlap', state: g.state, x: p.x, z: p.z, stamina: p.stamina, breath: p.breath, dist, radius: PLAYER_RADIUS, bounds, collider: nearest ? { kind: nearest.kind, minX: nearest.minX, maxX: nearest.maxX, minZ: nearest.minZ, maxZ: nearest.maxZ } : null });
  }
  if (!ok && ctx.violations.at(-1)?.step !== ctx.steps) ctx.violations.push({ step: ctx.steps, state: g.state, x: p.x, z: p.z, stamina: p.stamina, breath: p.breath });
  return ok;
}

// One Game.step() driving yaw toward desiredYaw (turn inputs only, plus
// forward when roughly facing it). Returns true if a decoy was thrown.
function drive(g, ctx, desiredYaw, { forward = true, sprint = false, crouch = false, holdBreath = false, tune = false, curve = false } = {}) {
  const diff = normAngle(desiredYaw - g.player.yaw);
  const input = { crouch, holdBreath, tune };
  if (forward && curve) {
    // Flee: curve while moving, never stop to turn (Hunter closes during turns).
    input.forward = true;
    if (Math.abs(diff) > 0.12) { if (diff > 0) input.turnRight = true; else input.turnLeft = true; }
  } else if (Math.abs(diff) > 0.55) { if (diff > 0) input.turnRight = true; else input.turnLeft = true; }
  else {
    if (forward) input.forward = true;
    if (Math.abs(diff) > 0.12) { if (diff > 0) input.turnRight = true; else input.turnLeft = true; }
  }
  if (forward && sprint) input.sprint = true;
  g.step(DT, input);
  ctx.steps++;
  checkInvariants(g, ctx);
  return diff;
}

function play(seed) {
  const game = new Game(seed);
  game.start();
  const ctx = { steps: 0, violations: [] };
  const grid = buildGrid(game.city);
  let path = null, wpIndex = 0, lastDecoyStep = -100, lastReplanStep = -100, wasFleeing = false;
  let stuckCheck = { x: game.player.x, z: game.player.z, step: 0 };

  const awayYaw = () => Math.atan2(game.player.x - game.hunter.x, -(game.player.z - game.hunter.z));
  const wantDecoy = () =>
    game.player.decoys > 0 && ctx.steps - lastDecoyStep > 50 &&
    hunterDist(game) < 16 && ['HUNT', 'STALK', 'INVESTIGATE'].includes(game.hunter.state);

  // Face away from the Hunter and throw a decoy; used while travelling and
  // before tuning (tuning noise pulls the Hunter in).
  // Moving variant: turn while sprinting forward so we never stand still in LOS.
  const throwDecoyAwayMoving = (maxSteps = 25) => {
    for (let i = 0; i < maxSteps && game.state === 'playing'; i++) {
      if (Math.abs(normAngle(awayYaw() - game.player.yaw)) < 0.3) {
        if (game.player.decoys > 0) { game.throwDecoy(); lastDecoyStep = ctx.steps; }
        return true;
      }
      drive(game, ctx, awayYaw(), { forward: true, sprint: game.player.stamina > 10 });
    }
    return false;
  };
  const throwDecoyAway = (maxSteps = 40) => {
    for (let i = 0; i < maxSteps && game.state === 'playing'; i++) {
      if (Math.abs(normAngle(awayYaw() - game.player.yaw)) < 0.25) {
        if (game.player.decoys > 0) { game.throwDecoy(); lastDecoyStep = ctx.steps; }
        return true;
      }
      drive(game, ctx, awayYaw(), { forward: false, crouch: true, holdBreath: true });
    }
    return false;
  };

  while (ctx.steps < stepCap && game.state === 'playing') {
    const hd = hunterDist(game);
    if (process.env.BOT_DEBUG && ctx.steps % 50 === 0) console.error(`[debug seed=${seed}] step=${ctx.steps} state=${game.state} pos=${game.player.x.toFixed(1)},${game.player.z.toFixed(1)} hunter=${game.hunter.state}@${game.hunter.x.toFixed(1)},${game.hunter.z.toFixed(1)} hd=${hd.toFixed(1)} stam=${game.player.stamina.toFixed(0)} breath=${game.player.breath.toFixed(0)} relays=${game.city.relays.map((r) => r.id + ':' + (r.active ? 'on' : r.progress.toFixed(2))).join(' ')} path=${path?.length ?? '-'} wp=${wpIndex} unlocked=${game.extractionUnlocked}`);

    // --- Flee: break LOS around buildings and use emergency decoys (gen-29). ---
    const fleeing = ['HUNT', 'STALK'].includes(game.hunter.state) && hd < 25;
    if (!fleeing && wasFleeing) path = null;
    wasFleeing = fleeing;
    if (fleeing) {
      if (wantDecoy() && hd >= 4.5) { throwDecoyAwayMoving(); path = null; continue; }
      if (!path || ctx.steps - lastReplanStep >= 30) {
        path = grid.findFleePath(game.player.x, game.player.z, game.hunter.x, game.hunter.z, game.hunter.targetX, game.hunter.targetZ);
        wpIndex = 0; lastReplanStep = ctx.steps;
      }
      if (!path || wpIndex >= path.length) { path = null; continue; }
      while (wpIndex < path.length && Math.hypot(path[wpIndex][0] - game.player.x, path[wpIndex][1] - game.player.z) < 2.5) wpIndex++;
      if (wpIndex >= path.length) { path = null; continue; }
      const [wx, wz] = path[wpIndex];
      drive(game, ctx, Math.atan2(wx - game.player.x, -(wz - game.player.z)), { sprint: game.player.stamina > 0, holdBreath: hd < 7 && hunterSees(game), curve: true });
      continue;
    }
    // --- Extraction: all relays live ---
    if (game.extractionUnlocked) {
      const ex = game.city.extraction;
      if (Math.hypot(ex.x - game.player.x, ex.z - game.player.z) < 3.2) {
        const pr = game.prompt();
        if (pr?.kind === 'extract') { game.interact(); break; }
      }
      if (!path || ctx.steps - lastReplanStep >= 20) { path = grid.findPath(game.player.x, game.player.z, ex.x, ex.z, 3.2, { avoid: { x: game.hunter.x, z: game.hunter.z, r: 12 } }); wpIndex = 0; lastReplanStep = ctx.steps; }
      if (!path || wpIndex >= path.length) { if (process.env.BOT_DEBUG) console.error(`[debug seed=${seed}] extraction break step=${ctx.steps} pos=${game.player.x.toFixed(1)},${game.player.z.toFixed(1)} hunter=${game.hunter.state}@${game.hunter.x.toFixed(1)},${game.hunter.z.toFixed(1)}`); break; }
      // Sprint the final run; dodge with a decoy if the Hunter is closing.
      if (wantDecoy()) throwDecoyAwayMoving();
      while (wpIndex < path.length && Math.hypot(path[wpIndex][0] - game.player.x, path[wpIndex][1] - game.player.z) < 1.0) wpIndex++;
      if (wpIndex >= path.length) { path = null; continue; }
      const [wx, wz] = path[wpIndex];
      drive(game, ctx, Math.atan2(wx - game.player.x, -(wz - game.player.z)),
        { sprint: game.player.stamina > 10, holdBreath: hd < 7 && hunterSees(game) });
      continue;
    }

    // --- Next unactivated relay: nearest first (shortest exposure) ---
    const relay = game.city.relays.filter((r) => !r.active)
      .sort((a, b) => Math.hypot(a.x - game.player.x, a.z - game.player.z) - Math.hypot(b.x - game.player.x, b.z - game.player.z))[0];
    if (!relay) continue; // extractionUnlocked should be true; loop re-checks
    const dRelay = Math.hypot(relay.x - game.player.x, relay.z - game.player.z);

    if (dRelay < 3.2) {
      // In tuning range. Lure the Hunter away first if it is anywhere near.
      if (hd < 25 && game.player.decoys > 0 && ctx.steps - lastDecoyStep > 80 && relay.progress < 0.5) {
        throwDecoyAway();
        // Wait for the bottle to shatter (~0.6 s) before starting the hold.
        for (let i = 0; i < 8 && game.state === 'playing'; i++)
          drive(game, ctx, Math.atan2(relay.x - game.player.x, -(relay.z - game.player.z)), { crouch: true });
      }
      // Hold-to-tune: crouched, facing the relay, until it completes.
      // Abort and flee if the Hunter closes to within 7 m.
      while (game.state === 'playing' && !relay.active && dRelay < 3.4 &&
             Math.hypot(relay.x - game.player.x, relay.z - game.player.z) < 3.4 &&
             ctx.steps < stepCap) {
        if (hunterDist(game) < 7) break; // flee below, then re-approach
        drive(game, ctx, Math.atan2(relay.x - game.player.x, -(relay.z - game.player.z)),
          { crouch: true, tune: true, holdBreath: hunterDist(game) < 10 });
        if (ctx.steps - lastDecoyStep > 80 && hunterDist(game) < 12 && game.player.decoys > 0) {
          // Mid-tune: decoy away, then resume tuning after the shatter.
          throwDecoyAway();
          for (let i = 0; i < 8 && game.state === 'playing' && !relay.active; i++)
            drive(game, ctx, Math.atan2(relay.x - game.player.x, -(relay.z - game.player.z)), { crouch: true });
        }
      }
      path = null; // replan after tuning / abort
      continue;
    }

    // --- Travel along the BFS path ---
    if (!path || ctx.steps - lastReplanStep >= 20) {
      lastReplanStep = ctx.steps;
      const fresh = grid.findPath(game.player.x, game.player.z, relay.x, relay.z, 3.0, { avoid: { x: game.hunter.x, z: game.hunter.z, r: 22 } });
      if (fresh) { path = fresh; wpIndex = 0; }
      else if (!path) { // fallback: steer directly (collision still resolves)
        drive(game, ctx, Math.atan2(relay.x - game.player.x, -(relay.z - game.player.z)),
          { sprint: game.player.stamina > 10, holdBreath: hd < 7 && hunterSees(game) });
        continue;
      }
    }
    // Stuck detection: barely moved over 30 steps -> replan.
    if (ctx.steps - stuckCheck.step >= 30) {
      if (Math.hypot(game.player.x - stuckCheck.x, game.player.z - stuckCheck.z) < 0.3) path = null;
      stuckCheck = { x: game.player.x, z: game.player.z, step: ctx.steps };
    }
    if (wantDecoy()) throwDecoyAwayMoving();
    if (!path || wpIndex >= path.length) { path = null; continue; }
    while (wpIndex < path.length && Math.hypot(path[wpIndex][0] - game.player.x, path[wpIndex][1] - game.player.z) < 1.0) wpIndex++;
    if (wpIndex >= path.length) { path = null; continue; }
    const [wx, wz] = path[wpIndex];
    const remaining = Math.hypot(relay.x - game.player.x, relay.z - game.player.z);
    drive(game, ctx, Math.atan2(wx - game.player.x, -(wz - game.player.z)),
      {
        // Conserve sprint stamina when calm (gen-27: walking regens 5/s) and
        // never sprint right beside a patrolling Auditor (triggers predictive HEAR).
        sprint: (hd < 30 && game.hunter.state !== 'PATROL') ? game.player.stamina > 10 : (hd >= 35 && game.player.stamina > 45 && remaining > 30),
        holdBreath: hd < 7 && hunterSees(game),
      });
  }

  const relaysActive = game.city.relays.filter((r) => r.active).length;
  const escaped = game.state === 'escaped';
  const status = escaped ? 'escaped' : game.state === 'captured' ? 'captured' : ctx.steps >= stepCap ? 'step-cap' : game.state;
  return {
    seed, escaped, relaysActive, steps: ctx.steps, simSeconds: +(ctx.steps * DT).toFixed(1),
    sprintPct: game.stats.timeSurvived > 0 ? Math.round((100 * game.stats.sprintTime) / game.stats.timeSurvived) : 0,
    closestCall: +game.stats.closestCall.toFixed(1),
    hearings: game.stats.hearings,
    invariantsViolated: ctx.violations.length, status,
    ...(ctx.violations.length ? { firstViolation: ctx.violations[0] } : {}),
  };
}

let anyFailed = false;
for (const seed of seeds) {
  const result = play(seed);
  console.log(JSON.stringify(result));
  if (!result.escaped || result.invariantsViolated > 0 || result.relaysActive !== 3) anyFailed = true;
}
if (anyFailed) process.exitCode = 1;
