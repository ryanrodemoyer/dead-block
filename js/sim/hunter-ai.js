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
    INVESTIGATE: 'INVESTIGATE',
    RESET: 'PATROL',
  }),
  HUNT: Object.freeze({
    LOST: 'SEARCH',
    INVESTIGATE: 'INVESTIGATE',
    RESET: 'PATROL',
  }),
  SEARCH: Object.freeze({
    SEE: 'STALK',
    HEAR: 'INVESTIGATE',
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
    this.heardCount = 0; this.lastHeardAge = Infinity;
    this.lostTimer = 0; this.searchPass = 0; this.decoyCooldown = 0;
  }
  reset(x = -90, z = -90, wpi = 0) {
    this.x = x; this.z = z;
    if (!this.transition('RESET')) { this.state = 'PATROL'; this.timer = 0; this.stare = 0; }
    this.yaw = 0; this.wpi = wpi; this.target = null;
    this.lastKnown = { x, z }; this.noiseSpike = 0;
    this.heardCount = 0; this.lastHeardAge = Infinity;
    this.lostTimer = 0; this.searchPass = 0; this.decoyCooldown = 0;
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
    this.lostTimer = 0;
    this.searchPass = 0;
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
  // Emergency bottle distraction: during STALK/HUNT, shatter < 4m away or
  // within decoyCooldown is ignored. Accepted shatters preserve lastKnown.
  distractAt(x, z) {
    if (this.state === 'STALK' || this.state === 'HUNT') {
      if (dist(this.x, this.z, x, z) < 4.0 || this.decoyCooldown > 0) return false;
      this.decoyCooldown = 2.0;
      return this.transition('INVESTIGATE', { x, z });
    }
    return this.investigateAt(x, z);
  }
  receiveReport(x, z) {
    if (this.state === 'STALK' || this.state === 'HUNT') {
      this.lastKnown = { x, z };
      this.stare = Math.min(2, this.stare + 0.35);
      return true;
    }
    return this.investigateAt(x, z);
  }
  predictiveTarget(player, invSpeed = 3.4) {
    const d = dist(this.x, this.z, player.x, player.z);
    const leadT = Math.min(1.2, d / Math.max(invSpeed, 0.1));
    let tx = player.x + (player.vx || 0) * leadT;
    let tz = player.z + (player.vz || 0) * leadT;
    const b = this.city.bounds;
    if (b) {
      tx = Math.max(b.minX + 1.0, Math.min(b.maxX - 1.0, tx));
      tz = Math.max(b.minZ + 1.0, Math.min(b.maxZ - 1.0, tz));
    }
    return { x: tx, z: tz };
  }
  // Deterministic next patrol waypoint: cycle (in wpi order, wrapping) through
  // waypoints within `radius` of `anchor`; null if none. Never returns the
  // current wpi when there is another candidate, so it cannot ping-pong/stick
  // on a single point.
  _nextWaypointNear(anchor, radius = 55) {
    const wps = this.city.waypoints;
    if (!wps?.length || !anchor) return null;
    const candidates = [];
    wps.forEach((wp, i) => { if (dist(wp.x, wp.z, anchor.x, anchor.z) <= radius) candidates.push(i); });
    if (!candidates.length) return null;
    const cur = ((this.wpi % wps.length) + wps.length) % wps.length;
    const next = candidates.find((i) => i > cur) ?? candidates[0];
    return next === cur && candidates.length > 1 ? candidates.find((i) => i !== cur) : next;
  }
  _advancePatrol() {
    if (this.heardCount >= 2) {
      const anchor = { x: this.x, z: this.z }; // nearest inactive relay to the Auditor
      const inactive = (this.city.relays || []).filter((r) => !r.active)
        .sort((a, b) => dist(a.x, a.z, anchor.x, anchor.z) - dist(b.x, b.z, anchor.x, anchor.z))[0];
      const targetAnchor = inactive || this.city.extraction;
      const next = targetAnchor ? this._nextWaypointNear(targetAnchor) : null;
      if (next !== null) { this.wpi = next; return; }
    }
    this.wpi++;
  }
  hear(player) {
    const d = dist(this.x, this.z, player.x, player.z);
    const radius = 8 + player.noise * 22 + (this.noiseSpike > 0 ? 45 : 0);
    const heard = player.noise > 0.15 && d < radius;
    if (heard) this.lastHeardAge = 0;
    return heard;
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
    if (this.decoyCooldown > 0) this.decoyCooldown = Math.max(0, this.decoyCooldown - dt);
    this.lastHeardAge += dt; // Infinity + dt stays Infinity
    if (this.noiseSpike > 0) this.noiseSpike -= dt;
    const d = dist(this.x, this.z, player.x, player.z);
    const sees = this.spotCheck(player, phase, finale);
    // Finale urgency (extraction unlocked): modest, fair boost on top of phase scaling.
    const speedMul = (1 + phase * 0.08) * (finale ? 1.12 : 1);
    if (sees) this.lastKnown = { x: player.x, z: player.z };
    switch (this.state) {
      case 'PATROL': {
        if (sees) { this.transition('SEE'); break; }
        const ageBefore = this.lastHeardAge;
        if (this.hear(player)) { this.heardCount++; this.transition('HEAR', this.predictiveTarget(player, 3.4 * speedMul)); break; }
        const wp = this.city.waypoints[this.wpi % this.city.waypoints.length];
        if (this.walkToward(wp.x, wp.z, 1.8 * speedMul, dt)) { this.timer += dt; if (this.timer > 1.2) { this._advancePatrol(); this.timer = 0; } }
        break;
      }
      case 'INVESTIGATE': {
        if (sees) { this.transition('SEE'); break; }
        const ageBefore = this.lastHeardAge;
        if (this.hear(player)) {
          // Re-hearing: refresh lead target. Count only after >2.0s silence;
          // reset the arrival dwell only on such a distinct re-hearing, so
          // continuous hearing cannot stall the dwell forever.
          if (ageBefore > 2.0) { this.heardCount++; this.timer = 0; }
          this.target = this.predictiveTarget(player, 3.4 * speedMul);
        }
        if (!this.target) this.target = { x: player.x, z: player.z };
        if (this.walkToward(this.target.x, this.target.z, 3.4 * speedMul, dt)) {
          this.timer += dt; if (this.timer > 1.5) this.transition('ARRIVED');
        }
        break;
      }
      case 'STALK': {
        if (!sees) {
          this.lostTimer += dt;
          const grace = (player.crouch && player.hidden && !player.moving) ? 1.2 : 2.5;
          if (this.lostTimer >= grace) this.transition('LOST', { x: this.lastKnown.x, z: this.lastKnown.z });
          else this.walkToward(this.lastKnown.x, this.lastKnown.z, 2.2 * speedMul, dt);
          break;
        }
        this.lostTimer = 0;
        this.faceToward(player.x, player.z);
        this.stare += dt;
        if (this.stare > 0.9) this.transition('STARE');
        else this.walkToward(player.x, player.z, 0.7 * speedMul, dt);
        break;
      }
      case 'HUNT': {
        if (!sees) {
          this.lostTimer += dt;
          const grace = (player.crouch && player.hidden && !player.moving) ? 1.2 : 2.5;
          if (this.lostTimer >= grace) this.transition('LOST', { x: this.lastKnown.x, z: this.lastKnown.z });
          else this.walkToward(this.lastKnown.x, this.lastKnown.z, 4.6 * 0.9 * (finale ? 1.12 : 1), dt);
          break;
        }
        this.lostTimer = 0;
        this.walkToward(player.x, player.z, 4.6 * (finale ? 1.12 : 1), dt);
        break;
      }
      case 'SEARCH': {
        if (sees) { this.transition('SEE'); break; }
        const ageBefore = this.lastHeardAge;
        if (this.hear(player)) { this.heardCount++; this.transition('HEAR', this.predictiveTarget(player, 3.4 * speedMul)); break; }
        if (!this.target) this.target = { x: this.lastKnown.x, z: this.lastKnown.z };
        if (this.walkToward(this.target.x, this.target.z, 2.6 * speedMul, dt)) {
          this.timer += dt;
          if (this.timer > 1.5) {
            if (this.searchPass === 0) {
              // Ring sweep: ~6 m perpendicular to current yaw around lastKnown.
              const px = Math.cos(this.yaw), pz = Math.sin(this.yaw);
              let sx = this.lastKnown.x + px * 6, sz = this.lastKnown.z + pz * 6;
              const b = this.city.bounds;
              if (b) { sx = Math.max(b.minX + 1.0, Math.min(b.maxX - 1.0, sx)); sz = Math.max(b.minZ + 1.0, Math.min(b.maxZ - 1.0, sz)); }
              if (dist(sx, sz, this.lastKnown.x, this.lastKnown.z) < 1.0) { sx = this.lastKnown.x - px * 6; sz = this.lastKnown.z - pz * 6; if (b) { sx = Math.max(b.minX + 1.0, Math.min(b.maxX - 1.0, sx)); sz = Math.max(b.minZ + 1.0, Math.min(b.maxZ - 1.0, sz)); } }
              this.target = { x: sx, z: sz }; this.searchPass = 1; this.timer = 0;
            } else {
              this.transition('ARRIVED');
            }
          }
        }
        break;
      }
    }
    return d;
  }
}
export function hunterDist(h, p) { return Math.hypot(h.x - p.x, h.z - p.z); }
