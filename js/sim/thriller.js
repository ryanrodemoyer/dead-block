// v2 thriller hooks: hold-to-tune, hold-breath/gasp, decoy bottles, compass. Zero DOM.
import { moveCircle, hasLOS } from './collision.js';
import { hunterDist } from './hunter-ai.js';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const RADIO_LINES = [
  '...the city is listening. The city is always listening...',
  '...static, then a voice in your own words, saying your name...',
  '...all relays live. The Auditor has heard every one of them...',
];
export const freshStats = () => ({ timeSurvived: 0, closestCall: 999, breathHolds: 0, gasps: 0, decoysThrown: 0, relaysActivated: 0, logsFound: 0, sprintTime: 0, pursuitTime: { PATROL: 0, INVESTIGATE: 0, STALK: 0, HUNT: 0, SEARCH: 0 }, hearings: 0 });
// Single source of truth for compass/radar danger (gen-18): proximity OR finale.
// LOS alone (even at 100m) is NOT danger — see hunterLOS in compassData().
export const AUDITOR_ALERT_DIST = 45;
export function hunterDanger(g) {
  if (!g?.hunter || !g?.player) return false;
  return hunterDist(g.hunter, g.player) < AUDITOR_ALERT_DIST || g.extractionUnlocked === true;
}

export function updateBreath(g, dt, wantHold) {
  const p = g.player;
  if (wantHold && !p.breathExhausted) {
    if (!p.holdingBreath) { p.holdingBreath = true; g.stats.breathHolds++; }
    p.breath = clamp(p.breath - 30 * dt, 0, 100);
    if (p.breath <= 0) {
      p.breathExhausted = true; p.holdingBreath = false;
      p.noiseSpike = 1.4; g.hunter.noiseSpike = 1.4;
      g.stats.gasps++; g.lastEvent = 'gasp';
      p.stamina = Math.max(0, p.stamina - 20);
      if (p.stamina <= 0) p.exhausted = true;
      p.gaspPenalty = 1.2;
    }
  } else {
    p.holdingBreath = false;
    p.breath = clamp(p.breath + 22 * dt, 0, 100);
    if (p.breathExhausted && p.breath >= 35) p.breathExhausted = false;
  }
}

export function updateTuning(g, dt, wantTune) {
  const p = g.player;
  const relay = wantTune ? g.nearestUnactivatedRelay(3.4) : null;
  if (relay) {
    relay.progress = clamp((relay.progress || 0) + 0.20 * dt, 0, 1);
    g.tuning = { relayId: relay.id, progress: relay.progress, active: true };
    g.tuneLevel = clamp(g.tuneLevel + (1 - g.tuneLevel) * (1 - Math.exp(-3 * dt)), 0, 1); // smooth ramp toward 1.0
    p.noise = Math.max(p.noise, g.tuneLevel);
    if (relay.progress >= 1) g.completeRelay(relay);
  } else {
    g.tuneLevel = Math.max(0, g.tuneLevel - 1.5 * dt);
    for (const r of g.city.relays) if (!r.active && r.progress > 0) r.progress = Math.max(0, r.progress - 0.08 * dt);
    g.tuning = null;
  }
}

export function updateBottles(g, dt) {
  for (let i = g.bottles.length - 1; i >= 0; i--) {
    const b = g.bottles[i];
    moveCircle(b, b.dx * b.speed * dt, b.dz * b.speed * dt, 0.3, g.city);
    b.timer -= dt;
    if (b.timer <= 0) {
      g.bottles.splice(i, 1);
      g.lastShatter = { x: b.x, z: b.z, timer: 1.2 };
      g.hunter.distractAt(b.x, b.z);
      g.lastEvent = 'shatter';
    }
  }
  if (g.lastShatter) { g.lastShatter.timer -= dt; if (g.lastShatter.timer <= 0) g.lastShatter = null; }
}

export function bearingTo(g, x, z) {
  const p = g.player;
  const dx = x - p.x, dz = z - p.z;
  const fx = Math.sin(p.yaw), fz = -Math.cos(p.yaw);
  return Math.round(Math.atan2(fx * dz - fz * dx, fx * dx + fz * dz) * 180 / Math.PI);
}

export function compassData(g) {
  const p = g.player;
  const d = hunterDist(g.hunter, p);
  return {
    relays: g.city.relays.map((r) => ({ id: r.id, bearingDeg: bearingTo(g, r.x, r.z), dist: Math.hypot(r.x - p.x, r.z - p.z), active: r.active })),
    extraction: { bearingDeg: bearingTo(g, g.city.extraction.x, g.city.extraction.z), dist: Math.hypot(g.city.extraction.x - p.x, g.city.extraction.z - p.z), unlocked: g.extractionUnlocked },
    hunterNear: hunterDanger(g),
    hunterLOS: hasLOS(g.hunter.x, g.hunter.z, p.x, p.z, g.city.colliders),
    hunterDist: d,
  };
}
