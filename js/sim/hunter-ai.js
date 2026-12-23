// The Auditor — PATROL / INVESTIGATE / STALK / HUNT / SEARCH. Zero DOM.
// State changes are routed through the declarative HUNTER_SM table via
// Hunter#transition(event, target?) — the single place state is mutated
// (other than initial construction / reset()).
import { hasLOS, moveCircle } from './collision.js';
const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

// Declarative transition table: HUNTER_SM[fromState][event] -> toState.
// Events: SEE (player spotted), HEAR (noise heard), INVESTIGATE (external
// stimulus, e.g. decoy shatter), LOST (lost sight), STARE (stare threshold
// exceeded), ARRIVED (investigate/search target reached and dwell elapsed),
// RESET (force back to PATROL from any state).
// States absent from a row simply do not respond to that event.
export const HUNTER_SM = Object.freeze({
  PATROL: Object.freeze({
    SEE: 'STALK',
    HEAR: 'INVESTIGATE',
    INVESTIGATE: 'INVESTIGATE',
    RESET: 'PATROL',
  }),
  INVESTIGATE: Object.freeze({
    SEE: 'STALK',
    INVESTIGATE: 'INVESTIGATE',
    ARRIVED: 'PATROL',
    RESET: 'PATROL',
  }),
  STALK: Object.freeze({
    LOST: 'SEARCH',
    STARE: 'HUNT',
    RESET: 'PATROL',
  }),
  HUNT: Object.freeze({
    LOST: 'SEARCH',
    RESET: 'PATROL',
  }),
  SEARCH: Object.freeze({
    SEE: 'STALK',
    INVESTIGATE: 'INVESTIGATE',
    ARRIVED: 'PATROL',
    RESET: 'PATROL',
  }),
});
export class Hunter {
  constructor(city, x = -90, z = -90, wpi = 0) {
    this.city = city; this.x = x; this.z = z; this.yaw = 0;
    this.state = 'PATROL'; this.wpi = wpi; this.timer = 0; this.stare = 0;
    this.lastKnown = { x, z }; this.target = null; this.noiseSpike = 0;
  }
  reset(x = -90, z = -90, wpi = 0) {
    this.x = x; this.z = z;
    if (!this.transition('RESET')) { this.state = 'PATROL'; this.timer = 0; this.stare = 0; }
    this.yaw = 0; this.wpi = wpi; this.target = null;
    this.lastKnown = { x, z }; this.noiseSpike = 0;
  }
  // Single entry point for all state changes. Unknown / inapplicable
  // events are no-ops (return false, leaving state/timer/stare/target
  // untouched). On a valid transition, timer and stare are reset cleanly
  // and, when given, target is replaced.
  transition(event, target = null) {
    const next = HUNTER_SM[this.state]?.[event];
    if (!next) return false;
    this.state = next;
    this.timer = 0;
    this.stare = 0;
    if (target) this.target = target;
    return true;
  }
  // Backwards-compatible alias: map a desired state back to the event
  // that reaches it from the current state, then go through transition().
  // States with no table route from the current state are left untouched.
  setState(s, target = null) {
    for (const [event, next] of Object.entries(HUNTER_SM[this.state] ?? {})) {
      if (next === s && this.transition(event, target)) return;
    }
  }
  detectionRange(player, phase = 0, finale = false) {
    let r = 14 * (1 + phase * 0.06) * (finale ? 1.12 : 1);
    if (player.flashlight) r *= 1.6;
    if (player.crouch) r *= 0.6;
    if (player.hidden) r *= 0.25;
    if (player.holdingBreath) r *= (player.crouch || player.hidden) ? 0.45 : 0.65;
    return r;
  }
  spotCheck(player, phase = 0, finale = false) {
    const d = dist(this.x, this.z, player.x, player.z);
    return d < this.detectionRange(player, phase, finale) && hasLOS(this.x, this.z, player.x, player.z, this.city.colliders);
  }
  investigateAt(x, z) {
    this.transition('INVESTIGATE', { x, z });
    return this.state === 'INVESTIGATE';
  }
  hear(player) {
    const d = dist(this.x, this.z, player.x, player.z);
    const radius = 8 + player.noise * 22 + (this.noiseSpike > 0 ? 45 : 0);
    return player.noise > 0.15 && d < radius;
  }
  faceToward(x, z) { this.yaw = Math.atan2(x - this.x, -(z - this.z)); }
  walkToward(x, z, speed, dt) {
    const dx = x - this.x, dz = z - this.z, d = Math.hypot(dx, dz);
    if (d < 0.6) return true;
    this.faceToward(x, z);
    moveCircle(this, (dx / d) * speed * dt, (dz / d) * speed * dt, 0.6, this.city);
    return false;
  }
  update(dt, player, phase = 0, finale = false) {
    if (this.noiseSpike > 0) this.noiseSpike -= dt;
    const d = dist(this.x, this.z, player.x, player.z);
    const sees = this.spotCheck(player, phase, finale);
    // Finale urgency (extraction unlocked): modest, fair boost on top of phase scaling.
    const speedMul = (1 + phase * 0.08) * (finale ? 1.12 : 1);
    if (sees) this.lastKnown = { x: player.x, z: player.z };
    switch (this.state) {
      case 'PATROL': {
        if (sees) { this.transition('SEE'); break; }
        if (this.hear(player)) { this.transition('HEAR', { x: player.x, z: player.z }); break; }
        const wp = this.city.waypoints[this.wpi % this.city.waypoints.length];
        if (this.walkToward(wp.x, wp.z, 1.8 * speedMul, dt)) { this.timer += dt; if (this.timer > 1.2) { this.wpi++; this.timer = 0; } }
        break;
      }
      case 'INVESTIGATE': {
        if (sees) { this.transition('SEE'); break; }
        if (this.walkToward(this.target.x, this.target.z, 3.4 * speedMul, dt)) {
          this.timer += dt; if (this.timer > 1.5) this.transition('ARRIVED');
        }
        break;
      }
      case 'STALK': {
        this.faceToward(player.x, player.z);
        this.stare += dt;
        if (!sees) { this.transition('LOST', { x: this.lastKnown.x, z: this.lastKnown.z }); break; }
        if (this.stare > 0.9) this.transition('STARE');
        else this.walkToward(player.x, player.z, 0.7 * speedMul, dt);
        break;
      }
      case 'HUNT': {
        if (!sees) { this.transition('LOST', { x: this.lastKnown.x, z: this.lastKnown.z }); break; }
        this.walkToward(player.x, player.z, 4.6 * (finale ? 1.12 : 1), dt);
        break;
      }
      case 'SEARCH': {
        if (sees) { this.transition('SEE'); break; }
        if (this.walkToward(this.target.x, this.target.z, 2.6 * speedMul, dt)) {
          this.timer += dt; if (this.timer > 3) this.transition('ARRIVED');
        }
        break;
      }
    }
    return d;
  }
}
export function hunterDist(h, p) { return Math.hypot(h.x - p.x, h.z - p.z); }
