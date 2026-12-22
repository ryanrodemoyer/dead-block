// Headless invariant fuzzer for DEAD BLOCK sim. Zero dependencies.
// Run: node tests/fuzz.test.mjs
// Deterministic: every seed uses mulberry32, so a failure prints a replay
// tape ({ seed, step, invariant, message, actions }) that reproduces it.
// No DOM: drives js/sim/game-state.js directly.
import { Game } from '../js/sim/game-state.js';
import { HUNTER_SM, Hunter } from '../js/sim/hunter-ai.js';
import { resolveCircle, hasLOS, moveCircle, clampBounds } from '../js/sim/collision.js';

const SEEDS = [1337, 20261221, 42, 999, 7, 100, 5555, 8888];
const STEPS = 400;
const EPS = 1e-6;
const HUNTER_STATES = ['PATROL', 'INVESTIGATE', 'STALK', 'HUNT', 'SEARCH'];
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
  console.log('ok collision + HUNTER_SM smoke checks');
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

console.log(`FUZZ PASS: ${SEEDS.length} seeds x ${STEPS} steps, all invariants held`);
