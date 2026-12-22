// Circle-vs-AABB collision, segment-vs-AABB LOS, bounds clamp. Zero DOM.
export function resolveCircle(pos, radius, colliders) {
  // Multi-pass: pushing out of one collider can push the circle back into
  // an earlier one (e.g. a barricade behind a car). Repeat until a full
  // pass pushes nothing, or the pass cap is hit.
  for (let pass = 0; pass < 4; pass++) {
    let pushed = false;
    for (const c of colliders) {
      const cx = Math.max(c.minX, Math.min(pos.x, c.maxX));
      const cz = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
      let dx = pos.x - cx, dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 > radius * radius) continue;
      pushed = true;
      if (d2 > 1e-9) {
        const d = Math.sqrt(d2), push = radius - d;
        pos.x += (dx / d) * push; pos.z += (dz / d) * push;
      } else {
        // Centre inside box: push along smallest penetration axis.
        const pl = pos.x - c.minX, pr = c.maxX - pos.x, pn = pos.z - c.minZ, pf = c.maxZ - pos.z;
        const m = Math.min(pl, pr, pn, pf);
        if (m === pl) pos.x = c.minX - radius; else if (m === pr) pos.x = c.maxX + radius;
        else if (m === pn) pos.z = c.minZ - radius; else pos.z = c.maxZ + radius;
      }
    }
    if (!pushed) break;
  }
  return pos;
}
export function clampBounds(pos, bounds, radius = 0.6) {
  pos.x = Math.max(bounds.minX + radius, Math.min(bounds.maxX - radius, pos.x));
  pos.z = Math.max(bounds.minZ + radius, Math.min(bounds.maxZ - radius, pos.z));
  return pos;
}
function segHitsBox(x1, z1, x2, z2, c) {
  let tmin = 0, tmax = 1;
  const dx = x2 - x1, dz = z2 - z1;
  for (const [p1, p2, mn, mx] of [[x1, x2, c.minX, c.maxX], [z1, z2, c.minZ, c.maxZ]]) {
    const d = p2 - p1;
    if (Math.abs(d) < 1e-9) { if (p1 < mn || p1 > mx) return false; }
    else {
      let t1 = (mn - p1) / d, t2 = (mx - p1) / d;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
      if (tmin > tmax) return false;
    }
  }
  return true;
}
export function hasLOS(x1, z1, x2, z2, colliders) {
  return !colliders.some((c) => c.kind === 'building' && segHitsBox(x1, z1, x2, z2, c));
}
export function moveCircle(pos, dx, dz, radius, city) {
  pos.x += dx; pos.z += dz;
  resolveCircle(pos, radius, city.colliders);
  clampBounds(pos, city.bounds, radius);
  return pos;
}
