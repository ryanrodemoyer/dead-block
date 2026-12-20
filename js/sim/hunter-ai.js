// The Auditor — PATROL / INVESTIGATE / STALK / HUNT / SEARCH. Zero DOM.
import { hasLOS, moveCircle } from './collision.js';
const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
export class Hunter {
  constructor(city, x = -90, z = -90) {
    this.city = city; this.x = x; this.z = z; this.yaw = 0;
    this.state = 'PATROL'; this.wpi = 0; this.timer = 0; this.stare = 0;
    this.lastKnown = { x, z }; this.target = null; this.noiseSpike = 0;
  }
  reset(x = -90, z = -90) {
    this.x = x; this.z = z; this.state = 'PATROL'; this.timer = 0; this.stare = 0;
    this.wpi = 0; this.target = null; this.lastKnown = { x, z };
  }
  detectionRange(player) {
    let r = 14;
    if (player.flashlight) r *= 1.6;
    if (player.crouch) r *= 0.6;
    if (player.hidden) r *= 0.25;
    return r;
  }
  spotCheck(player) {
    const d = dist(this.x, this.z, player.x, player.z);
    return d < this.detectionRange(player) && hasLOS(this.x, this.z, player.x, player.z, this.city.colliders);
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
  setState(s, target = null) { this.state = s; this.timer = 0; if (target) this.target = target; }
  update(dt, player) {
    if (this.noiseSpike > 0) this.noiseSpike -= dt;
    const d = dist(this.x, this.z, player.x, player.z);
    const sees = this.spotCheck(player);
    if (sees) this.lastKnown = { x: player.x, z: player.z };
    switch (this.state) {
      case 'PATROL': {
        if (sees) { this.setState('STALK'); break; }
        if (this.hear(player)) { this.setState('INVESTIGATE', { x: player.x, z: player.z }); break; }
        const wp = this.city.waypoints[this.wpi % this.city.waypoints.length];
        if (this.walkToward(wp.x, wp.z, 1.8, dt)) { this.timer += dt; if (this.timer > 1.2) { this.wpi++; this.timer = 0; } }
        break;
      }
      case 'INVESTIGATE': {
        if (sees) { this.setState('STALK'); break; }
        if (this.walkToward(this.target.x, this.target.z, 3.4, dt)) {
          this.timer += dt; if (this.timer > 1.5) this.setState('PATROL');
        }
        break;
      }
      case 'STALK': {
        this.faceToward(player.x, player.z);
        this.stare += dt;
        if (!sees) { this.setState('SEARCH', { x: this.lastKnown.x, z: this.lastKnown.z }); break; }
        if (this.stare > 0.9) { this.setState('HUNT'); this.stare = 0; }
        else this.walkToward(player.x, player.z, 0.7, dt);
        break;
      }
      case 'HUNT': {
        if (!sees) { this.setState('SEARCH', { x: this.lastKnown.x, z: this.lastKnown.z }); break; }
        this.walkToward(player.x, player.z, 4.6, dt);
        break;
      }
      case 'SEARCH': {
        if (sees) { this.setState('STALK'); break; }
        if (this.walkToward(this.target.x, this.target.z, 2.6, dt)) {
          this.timer += dt; if (this.timer > 3) this.setState('PATROL');
        }
        break;
      }
    }
    return d;
  }
}
export function hunterDist(h, p) { return Math.hypot(h.x - p.x, h.z - p.z); }
