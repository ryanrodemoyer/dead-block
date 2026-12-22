// Headless invariant fuzzer for DEAD BLOCK sim. Zero dependencies.
// Run: node tests/fuzz.test.mjs
// Deterministic: every seed uses mulberry32, so a failure prints a replay
// tape ({ seed, step, invariant, message, actions }) that reproduces it.
// No DOM: drives js/sim/game-state.js directly.
import { Game } from '../js/sim/game-state.js';
import { HUNTER_SM, Hunter } from '../js/sim/hunter-ai.js';
import { SPOTTER_SM, Spotter, SPOTTER_RADIUS, SPOTTER_COOLDOWN_TIME } from '../js/sim/spotter-ai.js';
import { resolveCircle, hasLOS, moveCircle, clampBounds } from '../js/sim/collision.js';

// 1..50 plus the original named seeds (42 deduped) => 53 unique seeds.
const SEEDS = [...Array.from({ length: 50 }, (_, i) => i + 1), 1337, 20261221, 42, 999]
  .filter((v, i, a) => a.indexOf(v) === i);
const STEPS = 400;
const EPS = 1e-6;
// Verified against js/sim: player moves via moveCircle(..., 0.6, city) in
// game-state.js (setPlayerPose also clampBounds(..., 0.6)); Hunter moves via
// walkToward -> moveCircle(..., 0.6, city) in hunter-ai.js. resolveCircle()
// applies to every collider in city.colliders (building/car/barricade/
// dumpster) with no kind filter, and moveCircle then clampBounds(..., 0.6).
// Bounds: city.bounds = +/-126 (HALF in city-gen.js).
const PLAYER_RADIUS = 0.6;
const HUNTER_RADIUS = 0.6;
const CLIP_EPS = 0.05; // tolerance for bounds / penetration assertions
const HUNTER_STATES = ['PATROL', 'INVESTIGATE', 'STALK', 'HUNT', 'SEARCH'];
const SPOTTER_STATES = ['PATROL', 'LOCKING', 'REPORT', 'COOLDOWN', 'INVESTIGATE'];
const GAME_STATES = ['title', 'playing', 'paused', 'captured', 'escaped'];
const TAPE_LEN = 32; // recent actions retained for the replay tape

// mulberry32: small, fast, deterministic PRNG.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Nearest collider to (x,z): distance from the point to the nearest AABB
// edge (0 if the point is inside the box), plus the offending collider.
function nearestCollider(x, z, colliders) {
  let best = null, bestD = Infinity;
  for (const c of colliders) {
    const cx = Math.max(c.minX, Math.min(x, c.maxX));
    const cz = Math.max(c.minZ, Math.min(z, c.maxZ));
    const d = Math.hypot(x - cx, z - cz);
    if (d < bestD) { bestD = d; best = c; }
  }
  return { dist: bestD, collider: best };
}
function minColliderDist(x, z, colliders) {
  return nearestCollider(x, z, colliders).dist;
}

function checkClip(seed, step, invariant, pos, radius, game, actions) {
  const { bounds, colliders } = game.city;
  // Bounds: clampBounds keeps centres within [bound + radius, bound - radius].
  if (pos.x < bounds.minX + radius - CLIP_EPS || pos.x > bounds.maxX - radius + CLIP_EPS ||
      pos.z < bounds.minZ + radius - CLIP_EPS || pos.z > bounds.maxZ - radius + CLIP_EPS) {
    fail(seed, step, invariant, `${invariant} out of bounds: pos=(${pos.x},${pos.z}) radius=${radius} bounds=${JSON.stringify(bounds)}`, actions);
  }
  const { dist, collider } = nearestCollider(pos.x, pos.z, colliders);
  if (dist < radius - CLIP_EPS) {
    fail(seed, step, invariant, `${invariant} penetrating collider kind=${collider?.kind} bounds={minX:${collider?.minX},maxX:${collider?.maxX},minZ:${collider?.minZ},maxZ:${collider?.maxZ}} pos=(${pos.x},${pos.z}) dist=${dist} radius=${radius} minRequired=${radius - CLIP_EPS}`, actions);
  }
}

function fail(seed, step, invariant, message, actions) {
  console.error('FUZZ INVARIANT FAILURE');
  console.error(JSON.stringify({ seed, step, invariant, message, actions }, null, 2));
  process.exit(1);
}

function checkFinite(seed, step, invariant, value, actions) {
  if (!Number.isFinite(value)) fail(seed, step, invariant, `${invariant} is not finite: ${value}`, actions);
}

// --- Collision / SM smoke checks (uses the imported collision + SM exports) ---
{
  const p = { x: 0, z: 0 };
  resolveCircle(p, 0.6, [{ minX: 0.4, maxX: 4, minZ: -2, maxZ: 2 }]);
  if (!(p.x < -0.15)) throw new Error(`resolveCircle failed to push out: x=${p.x}`);
  const wall = [{ minX: 4, maxX: 6, minZ: -2, maxZ: 2, kind: 'building' }];
  if (hasLOS(0, 0, 10, 0, wall) !== false) throw new Error('hasLOS should be blocked by building');
  if (hasLOS(0, 5, 10, 5, wall) !== true) throw new Error('hasLOS should be clear beside building');
  const c = { x: 999, z: -999 };
  clampBounds(c, { minX: -10, maxX: 10, minZ: -10, maxZ: 10 }, 0.6);
  if (c.x !== 9.4 || c.z !== -9.4) throw new Error(`clampBounds wrong: ${c.x},${c.z}`);
  if (!(Hunter && typeof Hunter === 'function')) throw new Error('Hunter export missing');
  for (const [from, events] of Object.entries(HUNTER_SM)) {
    if (!HUNTER_STATES.includes(from)) throw new Error(`HUNTER_SM has unknown state ${from}`);
    for (const [event, to] of Object.entries(events)) {
      if (!HUNTER_STATES.includes(to)) throw new Error(`HUNTER_SM ${from}/${event} -> unknown ${to}`);
    }
  }
  for (const [from, events] of Object.entries(SPOTTER_SM)) {
    if (!SPOTTER_STATES.includes(from)) throw new Error(`SPOTTER_SM has unknown state ${from}`);
    for (const [event, to] of Object.entries(events)) {
      if (!SPOTTER_STATES.includes(to)) throw new Error(`SPOTTER_SM ${from}/${event} -> unknown ${to}`);
    }
  }
  if (!(Spotter && typeof Spotter === 'function')) throw new Error('Spotter export missing');
  console.log('ok collision + HUNTER_SM + SPOTTER_SM smoke checks');
}

function checkInvariants(game, seed, step, actions) {
  const { player: p, hunter } = game;
  const finite = [
    ['player.x', p.x], ['player.z', p.z], ['player.yaw', p.yaw], ['player.pitch', p.pitch],
    ['player.stamina', p.stamina], ['player.breath', p.breath], ['player.dread', p.dread],
    ['player.bpm', p.bpm], ['hunter.x', hunter.x], ['hunter.z', hunter.z],
  ];
  for (const [name, v] of finite) checkFinite(seed, step, `finite:${name}`, v, actions);
  if (p.stamina < -EPS || p.stamina > 100 + EPS)
    fail(seed, step, 'player.stamina range', `stamina=${p.stamina} outside [0, 100]`, actions);
  if (p.breath < -EPS || p.breath > 100 + EPS)
    fail(seed, step, 'player.breath range', `breath=${p.breath} outside [0, 100]`, actions);
  if (p.dread < 0 || p.dread > 1.001)
    fail(seed, step, 'player.dread range', `dread=${p.dread} outside [0, 1.001]`, actions);
  if (!HUNTER_STATES.includes(hunter.state))
    fail(seed, step, 'hunter.state', `hunter.state=${hunter.state} not in ${HUNTER_STATES.join(',')}`, actions);
  if (!GAME_STATES.includes(game.state))
    fail(seed, step, 'game.state', `game.state=${game.state} not in ${GAME_STATES.join(',')}`, actions);
  // Tuning progress: live game.tuning (if present) and every relay's progress.
  if (game.tuning && game.tuning.progress !== undefined) {
    checkFinite(seed, step, 'finite:tuning.progress', game.tuning.progress, actions);
    if (game.tuning.progress < 0 || game.tuning.progress > 1.001)
      fail(seed, step, 'tuning.progress range', `tuning.progress=${game.tuning.progress} outside [0, 1.001]`, actions);
  }
  for (const r of game.city.relays) {
    if (r.progress !== undefined) {
      checkFinite(seed, step, `finite:relay[${r.id}].progress`, r.progress, actions);
      if (r.progress < 0 || r.progress > 1.001)
        fail(seed, step, 'relay.progress range', `relay ${r.id} progress=${r.progress} outside [0, 1.001]`, actions);
    }
  }
  if (!(p.decoys >= 0)) fail(seed, step, 'player.decoys', `decoys=${p.decoys} < 0`, actions);
  // Spotter invariants: finite, valid state, radius 0.5, never clips, bounded
  // lockProgress/cooldown, finite lastPing. Spotters cannot capture/damage.
  if (!Array.isArray(game.spotters) || game.spotters.length !== 2)
    fail(seed, step, 'spotters.length', `spotters=${JSON.stringify(game.spotters?.length)} expected 2`, actions);
  for (const [si, s] of game.spotters.entries()) {
    for (const [name, v] of [['x', s.x], ['z', s.z], ['yaw', s.yaw], ['lockTimer', s.lockTimer], ['cooldown', s.cooldown], ['lockProgress', s.lockProgress]])
      checkFinite(seed, step, `finite:spotters[${si}].${name}`, v, actions);
    if (!SPOTTER_STATES.includes(s.state)) fail(seed, step, 'spotter.state', `spotters[${si}].state=${s.state}`, actions);
    if (s.lockProgress < -EPS || s.lockProgress > 1 + EPS) fail(seed, step, 'spotter.lockProgress range', `spotters[${si}].lockProgress=${s.lockProgress}`, actions);
    if (s.cooldown < -EPS || s.cooldown > SPOTTER_COOLDOWN_TIME + EPS) fail(seed, step, 'spotter.cooldown range', `spotters[${si}].cooldown=${s.cooldown}`, actions);
    if (s.lastPing) { checkFinite(seed, step, `finite:spotters[${si}].lastPing.x`, s.lastPing.x, actions); checkFinite(seed, step, `finite:spotters[${si}].lastPing.z`, s.lastPing.z, actions); }
    checkClip(seed, step, `spotters[${si}].collider-overlap`, s, SPOTTER_RADIUS, game, actions);
  }
  // Per-step clipping & bounds invariants (radii verified above: 0.6 / 0.6).
  checkClip(seed, step, 'player.collider-overlap', p, PLAYER_RADIUS, game, actions);
  checkClip(seed, step, 'hunter.collider-overlap', hunter, HUNTER_RADIUS, game, actions);
}

for (const seed of SEEDS) {
  const rng = mulberry32(seed);
  const pick = (p) => rng() < p;
  const game = new Game(seed);
  game.start();
  const actions = []; // ring buffer of recent per-step records
  let restarts = 0;

  for (let step = 0; step < STEPS; step++) {
    const dt = pick(0.5) ? 0.05 : 0.1;
    const input = {
      forward: pick(0.45), back: pick(0.2), left: pick(0.25), right: pick(0.25),
      sprint: pick(0.25), holdBreath: pick(0.2), turnLeft: pick(0.15), turnRight: pick(0.15),
      tune: pick(0.2),
    };
    const record = { step, dt, input, toggles: [] };

    // Occasional direct toggles / one-shot actions (recorded for replay).
    if (pick(0.08)) { const v = pick(0.5); game.setCrouch(v); record.toggles.push(`setCrouch(${v})`); }
    if (pick(0.08)) { const v = pick(0.5); game.setFlashlight(v); record.toggles.push(`setFlashlight(${v})`); }
    if (pick(0.03)) { game.interact(); record.toggles.push('interact()'); }
    if (pick(0.04)) { game.throwDecoy(); record.toggles.push('throwDecoy()'); }

    game.step(dt, input);

    actions.push(record);
    if (actions.length > TAPE_LEN) actions.shift();

    checkInvariants(game, seed, step, [...actions]);

    // Restart after a terminal state (and very rarely mid-run, to exercise reset()).
    if (game.state === 'captured' || game.state === 'escaped' || pick(0.005)) {
      game.restart(); restarts++;
      actions.push({ step, dt, input: null, toggles: [`restart() from ${game.state}`] });
      if (actions.length > TAPE_LEN) actions.shift();
      checkInvariants(game, seed, step, [...actions]);
    }
  }
  console.log(`ok fuzz seed=${seed} steps=${STEPS} restarts=${restarts} finalState=${game.state} hunter=${game.hunter.state}`);
}

// --- Corner-wedge / sprint-diagonal stress check ---
// Place the player diagonally outside a collider corner and sprint into the
// corner (forward+right) for 30 steps at dt=0.05 and dt=0.1. checkInvariants
// asserts no penetration, no NaN (finite) and no out-of-bounds escape.
{
  const seed = 1337;
  const game = new Game(seed);
  const pickCollider = (kind) => game.city.colliders.find((c) => c.kind === kind);
  const targets = [
    ['building', pickCollider('building')],
    ['car/dumpster', pickCollider('car') || pickCollider('dumpster') || pickCollider('barricade')],
  ].filter(([, c]) => c);
  if (targets.length < 2) throw new Error(`corner-wedge: need building + car/dumpster colliders, got ${targets.map(([k]) => k).join(',')}`);
  const CORNERS = [
    { x: (c) => c.minX, z: (c) => c.minZ, ix: 1, iz: 1 },
    { x: (c) => c.maxX, z: (c) => c.minZ, ix: -1, iz: 1 },
    { x: (c) => c.minX, z: (c) => c.maxZ, ix: 1, iz: -1 },
    { x: (c) => c.maxX, z: (c) => c.maxZ, ix: -1, iz: -1 },
  ];
  for (const [label, c] of targets) {
    for (const corner of CORNERS) {
      for (const dt of [0.05, 0.1]) {
        game.start();
        // Park the Hunter far away so it cannot capture during the wedge.
        game.setHunterState('PATROL', -110, -110);
        const cx = corner.x(c), cz = corner.z(c);
        const inv = Math.SQRT1_2;
        // Start 0.9 m diagonally outside the corner (edge dist ~1.27 > 0.6).
        const sx = cx - corner.ix * 0.9 * inv, sz = cz - corner.iz * 0.9 * inv;
        // forward+right vector at yaw is sqrt(2)*fwd(yaw + pi/4), so aim
        // yaw+pi/4 along the interior diagonal (ix, iz).
        const yaw = Math.atan2(corner.ix, -corner.iz) - Math.PI / 4;
        game.setPlayerPose(sx, sz, yaw);
        game.player.stamina = 100; // full sprint for all 30 steps (dt=0.1: -66)
        const actions = [{ step: -1, dt, input: { forward: true, right: true, sprint: true }, toggles: [`cornerWedge ${label} corner=(${cx},${cz}) dt=${dt} start=(${sx},${sz}) yaw=${yaw}`] }];
        checkInvariants(game, seed, -1, [...actions]);
        for (let step = 0; step < 30; step++) {
          game.player.stamina = 100; // isolate clipping from exhaustion
          game.step(dt, { forward: true, right: true, sprint: true });
          actions.push({ step, dt, input: { forward: true, right: true, sprint: true }, toggles: [] });
          if (actions.length > TAPE_LEN) actions.shift();
          checkInvariants(game, seed, step, [...actions]);
        }
        console.log(`ok corner-wedge ${label} corner=(${cx},${cz}) dt=${dt} end=(${game.player.x.toFixed(2)},${game.player.z.toFixed(2)}) minDist=${minColliderDist(game.player.x, game.player.z, game.city.colliders).toFixed(3)}`);
      }
    }
  }
}

console.log(`FUZZ PASS: ${SEEDS.length} seeds x ${STEPS} steps, all invariants held`);
