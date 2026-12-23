// The Clerk — spotter minion. PATROL / LOCKING / REPORT / COOLDOWN /
// INVESTIGATE. Zero DOM. Never captures or damages the player: a completed
// LOCKING only reports the player's position to The Auditor.
// State changes go through the declarative SPOTTER_SM table via
// Spotter#transition() — the single place state is mutated.
import { hasLOS, moveCircle, clampBounds } from './collision.js';
import { findClearSpot } from './city-gen.js';
const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
const normAngle = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

export const SPOTTER_RADIUS = 0.5;
export const SPOTTER_DETECTION_RANGE = 20;
export const SPOTTER_CONE_HALF_ANGLE = 0.55; // ~31 deg
export const SPOTTER_LOCK_TIME = 0.8;
export const SPOTTER_COOLDOWN_TIME = 10;
export const SPOTTER_SWEEP_AMPLITUDE = 0.55;
export const SPOTTER_DECOY_RADIUS = 35;

// Events: SEE (player in cone + LOS), LOST (LOS/range broken mid-lock),
// REPORT (lock held 0.8s), DONE (REPORT pulse ticked / cooldown expired),
// DECOY (bottle shatter nearby), ARRIVED (investigate target reached),
// RESET (force back to PATROL from any state).
export const SPOTTER_SM = Object.freeze({
  PATROL: Object.freeze({ SEE: 'LOCKING', DECOY: 'INVESTIGATE', RESET: 'PATROL' }),
  LOCKING: Object.freeze({ LOST: 'PATROL', REPORT: 'REPORT', DECOY: 'INVESTIGATE', RESET: 'PATROL' }),
  REPORT: Object.freeze({ DONE: 'COOLDOWN', DECOY: 'INVESTIGATE', RESET: 'PATROL' }),
  COOLDOWN: Object.freeze({ DONE: 'PATROL', DECOY: 'INVESTIGATE', RESET: 'PATROL' }),
  INVESTIGATE: Object.freeze({ SEE: 'LOCKING', ARRIVED: 'PATROL', RESET: 'PATROL' }),
});
export class Spotter {
  constructor(city, id, waypoints, x, z, { active = true } = {}) {
    this.city = city; this.id = id; this.waypoints = waypoints;
    this.x = x; this.z = z; this.yaw = 0; this.baseYaw = 0;
    this.state = 'PATROL'; this.active = !!active;
    this.wpi = 0; this.sweepT = 0; this.lockTimer = 0; this.cooldown = 0;
    this.timer = 0; this.target = null; this.lastPing = null;
  }
  reset(x = this.x, z = this.z, active = this.active) {
    this.x = x; this.z = z; this.yaw = 0; this.baseYaw = 0;
    if (!this.transition('RESET')) this.state = 'PATROL';
    this.active = !!active; this.wpi = 0; this.sweepT = 0;
    this.lockTimer = 0; this.cooldown = 0; this.timer = 0; this.target = null; this.lastPing = null;
    clampBounds(this, this.city.bounds, SPOTTER_RADIUS);
    return this;
  }
  transition(event, target = null) {
    const next = SPOTTER_SM[this.state]?.[event];
    if (!next) return false;
    this.state = next;
    if (next === 'LOCKING') this.lockTimer = 0;
    if (next === 'REPORT' || next === 'COOLDOWN') this.lockTimer = 0;
    if (next === 'COOLDOWN') this.cooldown = SPOTTER_COOLDOWN_TIME;
    if (next === 'INVESTIGATE' && target) this.target = { ...target };
    if (next === 'PATROL') { this.lockTimer = 0; this.timer = 0; }
    return true;
  }
  // Stealth modifiers: crouch x0.65, flashlight OFF x0.8 (on = full),
  // holding breath x0.75. Multiplicative, so all three stack to 7.8 m.
  detectionRange(player) {
    let r = SPOTTER_DETECTION_RANGE;
    if (player.crouch) r *= 0.65;
    if (!player.flashlight) r *= 0.8;
    if (player.holdingBreath) r *= 0.75;
    return r;
  }
  angleTo(x, z) { return Math.atan2(x - this.x, -(z - this.z)); }
  canSee(player) {
    if (!player) return false;
    const d = dist(this.x, this.z, player.x, player.z);
    if (d > this.detectionRange(player)) return false;
    if (Math.abs(normAngle(this.angleTo(player.x, player.z) - this.yaw)) > SPOTTER_CONE_HALF_ANGLE) return false;
    return hasLOS(this.x, this.z, player.x, player.z, this.city.colliders);
  }
  faceToward(x, z) { this.baseYaw = this.angleTo(x, z); }
  walkToward(x, z, speed, dt) {
    const dx = x - this.x, dz = z - this.z, d = Math.hypot(dx, dz);
    if (d < 0.6) return true;
    this.faceToward(x, z);
    moveCircle(this, (dx / d) * speed * dt, (dz / d) * speed * dt, SPOTTER_RADIUS, this.city);
    return false;
  }
  investigateAt(x, z) { this.transition('DECOY', { x, z }); return this.state === 'INVESTIGATE'; }
  get lockProgress() { return this.state === 'LOCKING' ? Math.min(1, this.lockTimer / SPOTTER_LOCK_TIME) : this.state === 'REPORT' ? 1 : 0; }
  update(dt, player, now = 0) {
    if (!this.active) return null;
    this.sweepT += dt;
    switch (this.state) {
      case 'PATROL': {
        if (player && this.canSee(player)) { this.yaw = this.angleTo(player.x, player.z); this.baseYaw = this.yaw; this.transition('SEE'); break; }
        const wp = this.waypoints[this.wpi % this.waypoints.length];
        if (this.walkToward(wp.x, wp.z, 1.5, dt)) { this.timer += dt; if (this.timer > 1.2) { this.wpi++; this.timer = 0; } }
        else this.timer = 0;
        this.yaw = this.baseYaw + Math.sin(this.sweepT * 0.8) * SPOTTER_SWEEP_AMPLITUDE;
        break;
      }
      case 'INVESTIGATE': {
        if (player && this.canSee(player)) { this.yaw = this.angleTo(player.x, player.z); this.baseYaw = this.yaw; this.transition('SEE'); break; }
        if (!this.target) { this.transition('ARRIVED'); break; }
        if (this.walkToward(this.target.x, this.target.z, 2.2, dt)) { this.timer += dt; if (this.timer > 1.0) this.transition('ARRIVED'); }
        else this.timer = 0;
        break;
      }
      case 'LOCKING': {
        if (!player || !this.canSee(player)) { this.transition('LOST'); break; }
        this.yaw = this.angleTo(player.x, player.z); this.baseYaw = this.yaw; // snap lens onto player
        this.lockTimer += dt;
        if (this.lockTimer >= SPOTTER_LOCK_TIME - 1e-9) {
          this.lastPing = { x: player.x, z: player.z, time: now };
          this.transition('REPORT');
          return { reported: true, id: this.id, x: player.x, z: player.z };
        }
        break;
      }
      case 'REPORT': this.transition('DONE'); break; // 1-tick pulse, then cooldown
      case 'COOLDOWN':
        this.cooldown -= dt;
        if (this.cooldown <= 0) { this.cooldown = 0; this.transition('DONE'); }
        break;
    }
    return null;
  }
}
// Two spotters on open-street intersection loops, away from spawn (0,104).
// Every waypoint passes through findClearSpot so none spawns in a building.
export function createSpotters(city) {
  const loops = city.spotterLoops || [[[-72, 36], [-36, 36], [-36, 72], [-72, 72]], [[72, -72], [72, -36], [108, -36], [108, -72]]];
  const reserved = [{ x: 0, z: 104 }];
  const clear = (x, z) => { const p = findClearSpot(x, z, city.colliders, city.roadLines, { minClearance: 1.0, reserved }); reserved.push(p); return p; };
  const mk = (id, loop, active) => {
    const waypoints = loop.map(([x, z]) => clear(x, z));
    // Home at the (already cleared) first waypoint so restart/spawn agree.
    return new Spotter(city, id, waypoints, waypoints[0].x, waypoints[0].z, { active });
  };
  return [
    mk(0, loops[0], true),
    mk(1, loops[1], false),
  ];
}
