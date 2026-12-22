// Procedural geometry builders: boxes, ground, cars, lamps, humanoids. No DOM.
// Surface types: 0 ground, 1 building, 2 prop, 3 sky, 4 lamp glow, 5 eyes, 6 emissive, 7 character (muted, no facade/rust patterns).
export function createGeo() { return { pos: [], norm: [], col: [], type: [], idx: [] }; }
function quad(g, a, b, c, d, n, color, type) {
  const o = g.pos.length / 3;
  for (const v of [a, b, c, d]) { g.pos.push(...v); g.norm.push(...n); g.col.push(...color); g.type.push(type); }
  g.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
}
// Soft radial contact-shadow decal (type 9): vLocal is overwritten with
// normalised footprint coords (-1..1) so the shader can feather alpha radially.
export function addShadow(g, cx, cz, w, d) {
  const o = g.pos.length / 3;
  quad(g, [cx - w / 2, 0.03, cz + d / 2], [cx + w / 2, 0.03, cz + d / 2], [cx + w / 2, 0.03, cz - d / 2], [cx - w / 2, 0.03, cz - d / 2], [0, 1, 0], [0.03, 0.03, 0.03], 9);
  // Carry normalised footprint coords (-1..1) in the normal slot (unused for type 9);
  // aPos must stay real so the model matrix places the quad correctly.
  const lx = [-1, 1, 1, -1], lz = [1, 1, -1, -1];
  for (let i = 0; i < 4; i++) { g.norm[(o + i) * 3] = lx[i]; g.norm[(o + i) * 3 + 2] = lz[i]; }
}
export function addBox(g, cx, cy, cz, w, h, d, color, type = 1) {
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, z0 = cz - d / 2, z1 = cz + d / 2;
  quad(g, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], color, type);
  quad(g, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], color, type);
  quad(g, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], color, type);
  quad(g, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], color, type);
  quad(g, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], color, type);
  quad(g, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], color, type);
}
export function groundGeometry(city) {
  const g = createGeo();
  addBox(g, 0, -0.5, 0, 252, 1, 252, [0.16, 0.15, 0.15], 0); // dark weathered asphalt
  addBox(g, city.plaza.x, 0.25, city.plaza.z, city.plaza.w, 0.5, city.plaza.d, [0.3, 0.28, 0.25], 0);
  // Raised sidewalks + curbs flanking every road centreline.
  for (const r of city.roadLines) for (const s of [-1, 1]) {
    for (const axis of ['x', 'z']) {
      const off = s * 4.7, cur = s * 5.9;
      if (axis === 'x') {
        addBox(g, r, 0.08, off, 252, 0.16, 2.4, [0.36, 0.33, 0.29], 0);
        addBox(g, r, 0.11, cur, 252, 0.22, 0.35, [0.2, 0.18, 0.16], 0);
      } else {
        addBox(g, off, 0.08, r, 2.4, 0.16, 252, [0.36, 0.33, 0.29], 0);
        addBox(g, cur, 0.11, r, 0.35, 0.22, 252, [0.2, 0.18, 0.16], 0);
      }
    }
  }
  // Perimeter rubble barriers where outer roads terminate at +-114, so the
  // district ends on concrete instead of running off into the fog.
  for (const r of city.roadLines) for (const s of [-1, 1]) {
    addBox(g, s * 114, 0.5, r, 1.2, 1.0, 10, [0.28, 0.26, 0.24], 2); // E/W road end
    addBox(g, s * 114, 0.18, r, 1.6, 0.36, 10.6, [0.34, 0.31, 0.28], 2); // rubble foot
    if (!(s === -1 && r === 0)) { // leave the north gate (0, -118) open
      addBox(g, r, 0.5, s * 114, 10, 1.0, 1.2, [0.28, 0.26, 0.24], 2); // N/S road end
      addBox(g, r, 0.18, s * 114, 10.6, 0.36, 1.6, [0.34, 0.31, 0.28], 2);
    }
  }
  return g;
}
export function cityGeometry(city) {
  const g = createGeo();
  for (const b of city.buildings) {
    const tone = b.tone;
    addBox(g, b.x, 1.5, b.z, b.w + 0.4, 3, b.d + 0.4, [0.09, 0.09, 0.1], 1); // dark storefront plinth
    addBox(g, b.x, b.h / 2, b.z, b.w, b.h, b.d, [0.3 * tone, 0.28 * tone, 0.26 * tone], 1);
    addBox(g, b.x, b.h + 0.45, b.z, b.w + 0.9, 0.9, b.d + 0.9, [0.24 * tone, 0.22 * tone, 0.21 * tone], 1); // cornice
    addBox(g, b.x, b.h + 1.1, b.z, b.w * 0.82, 0.5, b.d * 0.82, [0.2 * tone, 0.19 * tone, 0.18 * tone], 1); // parapet
    // Storefront awnings on N/S faces + pilasters on E/W faces.
    for (const s of [-1, 1]) {
      addBox(g, b.x, 3.3, b.z + s * (b.d / 2 + 0.55), b.w * 0.8, 0.16, 1.1, [0.18, 0.13, 0.1], 1);
      addBox(g, b.x + s * (b.w / 2 + 0.15), 5, b.z, 0.3, 10, 0.3, [0.22 * tone, 0.21 * tone, 0.2 * tone], 1);
    }
  }
  for (const c of city.cars) {
    addShadow(g, c.x, c.z, c.l + 0.5, c.w + 0.5);
    // Muted weathered paint palette — no bright toy slabs.
    const paints = [[0.32, 0.22, 0.16], [0.2, 0.22, 0.24], [0.3, 0.26, 0.2], [0.26, 0.18, 0.16]];
    const paint = paints[Math.floor(c.rust * paints.length) % paints.length];
    addBox(g, c.x, 0.42, c.z, c.l, 0.65, c.w, paint, 2); // body
    addBox(g, c.x - c.l * 0.28, 0.62, c.z, c.l * 0.3, 0.35, c.w * 0.92, paint, 2); // hood
    addBox(g, c.x, 1.02, c.z, c.l * 0.5, 0.55, c.w * 0.82, [0.05, 0.07, 0.09], 2); // recessed dark cabin
    addBox(g, c.x + c.l * 0.18, 1.06, c.z, c.l * 0.12, 0.42, c.w * 0.84, [0.13, 0.17, 0.19], 2); // windshield contrast band
    addBox(g, c.x + c.l * 0.28, 0.62, c.z, c.l * 0.3, 0.35, c.w * 0.92, paint, 2); // trunk
    for (const [dx, dz] of [[-1.35, -0.95], [1.35, -0.95], [-1.35, 0.95], [1.35, 0.95]]) {
      addBox(g, c.x + dx, 0.32, c.z + dz, 0.55, 0.64, 0.35, [0.02, 0.02, 0.02], 2); // wheel
      addBox(g, c.x + dx, 0.32, c.z + dz + Math.sign(dz) * 0.05, 0.3, 0.22, 0.42, [0.28, 0.28, 0.27], 2); // hub
    }
  }
  for (const b of city.barricades) {
    addShadow(g, b.x, b.z, 3.8, 0.8);
    addBox(g, b.x, 0.3, b.z, 3.6, 0.6, 0.5, [0.45, 0.36, 0.24], 2);
    addBox(g, b.x - 1.5, 0.75, b.z, 0.3, 0.9, 0.4, [0.35, 0.28, 0.18], 2);
    addBox(g, b.x + 1.5, 0.75, b.z, 0.3, 0.9, 0.4, [0.35, 0.28, 0.18], 2);
    addBox(g, b.x, 0.95, b.z, 3.8, 0.32, 0.28, [0.55, 0.44, 0.28], 2);
  }
  for (const h of city.hidingSpots) {
    // Dumpster: body + inset lid + side ribs, all within the collider
    // footprint (w x d, stored on the hidingSpot) so nothing overhangs.
    const w = h.w || 2.6, d = h.d || 1.4;
    addShadow(g, h.x, h.z, w + 0.5, d + 0.5);
    addBox(g, h.x, 0.85, h.z, w, 1.7, d, [0.12, 0.17, 0.11], 2); // body
    addBox(g, h.x, 1.79, h.z, w - 0.05, 0.18, d - 0.05, [0.08, 0.11, 0.08], 2); // lid
    for (const s of [-1, 1]) addBox(g, h.x + s * (w / 2 - 0.09), 0.85, h.z, 0.1, 1.7, d - 0.1, [0.09, 0.13, 0.09], 2); // ribs
  }
  for (const r of city.rubble || []) {
    addBox(g, r.x, 0.12, r.z, 0.6 + r.seed, 0.24, 0.5, [0.32, 0.29, 0.26], 2);
    addBox(g, r.x + 0.8, 0.09, r.z + 0.5, 0.5, 0.18, 0.4, [0.25, 0.23, 0.2], 2);
  }
  for (const l of city.lamps) { // STRICTLY pole + angled overhanging arm + glowing bulb head.
    // No cone/halo geometry here (opaque pass): warm light-pool comes from the
    // renderer point lights in the shader, never from pole-mounted boxes.
    addBox(g, l.x, 2.4, l.z, 0.22, 4.8, 0.22, [0.09, 0.09, 0.1], 2);
    addBox(g, l.x + 0.65, 4.95, l.z, 1.4, 0.18, 0.18, [0.09, 0.09, 0.1], 2);
    addBox(g, l.x + 1.3, 4.85, l.z, 0.75, 0.18, 0.38, [1, 0.62, 0.22], 4); // sodium bulb head
    addBox(g, l.x + 1.3, 4.7, l.z, 0.5, 0.14, 0.3, [0.12, 0.1, 0.08], 2);
  }
  for (const r of city.relays) {
    // Clear ground terminal on a concrete pad (relays sit on open road
    // intersections, >=2 m from every collider): readable from street level.
    addShadow(g, r.x, r.z, 3.4, 3.4);
    addBox(g, r.x, 0.06, r.z, 3.0, 0.12, 3.0, [0.34, 0.31, 0.28], 0); // concrete pad
    addBox(g, r.x, 0.8, r.z, 1.4, 1.6, 0.7, [0.2, 0.18, 0.16], 2); // ground terminal (interact here)
    addBox(g, r.x, 1.62, r.z, 1.44, 0.12, 0.74, [1, 0.62, 0.22], 6); // amber terminal cap
    // Radio mast to 40.6 m: taller than the tallest possible building (38 m),
    // so the pulsing amber beacon reads as a tower from down any avenue.
    addBox(g, r.x, 20.0, r.z, 0.35, 40.0, 0.35, [0.13, 0.13, 0.14], 2); // mast pole
    addBox(g, r.x, 30.0, r.z, 2.6, 0.14, 0.14, [0.13, 0.13, 0.14], 2); // crossarm
    addBox(g, r.x, 34.5, r.z, 2.0, 0.14, 0.14, [0.13, 0.13, 0.14], 2); // crossarm
    addBox(g, r.x + 1.0, 30.0, r.z, 0.12, 1.3, 0.12, [0.13, 0.13, 0.14], 2); // antenna stubs
    addBox(g, r.x - 1.0, 30.0, r.z, 0.12, 1.3, 0.12, [0.13, 0.13, 0.14], 2);
    addBox(g, r.x, 39.6, r.z, 0.6, 0.6, 0.6, [1, 0.62, 0.22], 4); // bright pulsing amber beacon (type 4)
    addBox(g, r.x, 40.4, r.z, 0.08, 0.5, 0.08, [0.2, 0.2, 0.2], 2); // tip
  }
  for (const f of city.flares || []) {
    addShadow(g, f.x, f.z, 1.4, 1.4);
    addBox(g, f.x, 0.28, f.z, 0.7, 0.56, 0.7, [0.16, 0.13, 0.11], 2); // burn barrel
    addBox(g, f.x, 0.68, f.z, 0.34, 0.24, 0.34, [1, 0.45, 0.12], 4); // warm flame head
    addBox(g, f.x, 0.92, f.z, 0.16, 0.3, 0.16, [1, 0.62, 0.22], 6); // flame tip
  }
  addBox(g, city.extraction.x, 2.2, city.extraction.z, 8, 4.4, 1.2, [0.25, 0.24, 0.22], 1);
  addBox(g, city.extraction.x, 4.8, city.extraction.z, 8.4, 0.5, 1.6, [0.9, 0.4, 0.1], 6);
  addBox(g, 0, 30, 0, 500, 160, 500, [0.2, 0.18, 0.16], 3); // sky dome
  return g;
}
// Hunter: ~2.78m gaunt silhouette, all type 7 (no facade/rust/flashlight blowout), pale eyes only.
export function hunterGeometry() {
  const g = createGeo(), dark = [0.045, 0.045, 0.055], coat = [0.07, 0.07, 0.09];
  addShadow(g, 0, 0, 0.85, 1.15);
  for (const s of [-1, 1]) {
    addBox(g, s * 0.11, 0.65, 0, 0.14, 1.3, 0.16, dark, 7); // long thin legs
    addBox(g, s * 0.11, 0.08, -0.05, 0.16, 0.16, 0.34, dark, 7); // boots
    addBox(g, s * 0.28, 1.2, -0.1, 0.09, 1.35, 0.12, coat, 7); // long dangling arms
    addBox(g, s * 0.28, 0.48, -0.1, 0.11, 0.12, 0.14, coat, 7); // hands
  }
  addBox(g, 0, 1.45, 0.03, 0.52, 0.8, 0.34, coat, 7); // flared coat skirt
  addBox(g, 0, 1.95, 0.02, 0.44, 0.6, 0.3, coat, 7); // narrow hunched torso
  // Broader, tapered shoulders: wide shoulder bar narrowing into the torso,
  // with a raised coat collar framing the head.
  addBox(g, 0, 2.24, 0.02, 0.72, 0.16, 0.36, coat, 7); // broad shoulder bar
  for (const s of [-1, 1]) addBox(g, s * 0.34, 2.2, 0.02, 0.1, 0.22, 0.32, coat, 7); // tapered shoulder caps
  addBox(g, 0, 2.36, 0.02, 0.4, 0.14, 0.34, dark, 7); // coat collar
  addBox(g, 0, 2.28, -0.14, 0.32, 0.1, 0.08, dark, 7); // collar front point
  addBox(g, 0, 2.28, 0, 0.12, 0.26, 0.12, dark, 7); // slender neck
  addBox(g, 0, 2.58, 0.02, 0.34, 0.5, 0.32, dark, 7); // hood
  addBox(g, 0, 2.62, -0.02, 0.27, 0.4, 0.26, [0.05, 0.05, 0.06], 7); // tall narrow head
  addBox(g, 0, 2.82, -0.14, 0.46, 0.07, 0.3, dark, 7); // wide hat brim
  addBox(g, 0, 2.88, -0.05, 0.3, 0.08, 0.26, dark, 7); // hat crown
  for (const s of [-1, 1]) addBox(g, s * 0.065, 2.64, -0.16, 0.07, 0.045, 0.035, [1.0, 1.0, 1.0], 5); // brighter pale pinhole eyes
  return g;
}
// Field Tape Log / supply crate: grounded crate + soft amber lantern beacon.
export function logGeometry() {
  const g = createGeo();
  addShadow(g, 0, 0, 1.3, 1.3);
  addBox(g, 0, 0.3, 0, 0.9, 0.6, 0.9, [0.32, 0.24, 0.16], 2); // crate
  addBox(g, 0, 0.64, 0, 0.7, 0.1, 0.7, [0.22, 0.17, 0.11], 2); // lid
  addBox(g, 0, 1.0, 0, 0.08, 0.6, 0.08, [0.1, 0.1, 0.11], 2); // lantern post
  addBox(g, 0, 1.38, 0, 0.26, 0.3, 0.26, [1, 0.62, 0.22], 4); // amber lantern glow
  addBox(g, 0, 1.58, 0, 0.34, 0.06, 0.34, [0.1, 0.1, 0.11], 2); // cap
  return g;
}
// Grounded survivor: muted skin/jacket, distinct proportions, type 7.
export function npcGeometry(coat = [0.35, 0.25, 0.15], skin = [0.48, 0.38, 0.3]) {
  const g = createGeo(), pants = [0.16, 0.15, 0.14];
  addShadow(g, 0, 0, 0.8, 1.0);
  for (const s of [-1, 1]) {
    addBox(g, s * 0.13, 0.45, 0, 0.22, 0.9, 0.24, pants, 7);
    addBox(g, s * 0.13, 0.06, -0.03, 0.24, 0.12, 0.34, [0.08, 0.07, 0.06], 7);
    addBox(g, s * 0.34, 1.12, -0.04, 0.14, 0.62, 0.18, coat, 7);
  }
  addBox(g, 0, 1.22, 0, 0.5, 0.68, 0.3, coat, 7);
  addBox(g, 0, 1.62, 0, 0.14, 0.18, 0.14, skin, 7);
  addBox(g, 0, 1.55, -0.16, 0.3, 0.16, 0.12, [0.5, 0.35, 0.2], 7); // muted warm scarf
  addBox(g, 0, 1.82, 0, 0.27, 0.33, 0.27, skin, 7);
  addBox(g, 0, 1.82, 0.13, 0.3, 0.36, 0.12, coat, 7); // subtle hood behind head
  addBox(g, 0, 1.99, 0, 0.29, 0.1, 0.29, [0.12, 0.1, 0.09], 7); // hair / cap
  return g;
}
// The Clerk / Spotter: ~1.7m crouched boxy sentinel on spindly tripod legs —
// deliberately squat/wide vs the tall slender Auditor. Front is -Z (modelMat yaw).
// Lens is a separate buffer so renderer can recolour/pulse it by state
// without rebuilding the body. The sweep cone is a separate translucent
// buffer (spotterConeGeometry) drawn after the opaque pass — never baked
// into the body, so it cannot render as a flat opaque wedge.
export function spotterBodyGeometry() {
  const g = createGeo();
  const dark = [0.05, 0.05, 0.06], hull = [0.16, 0.16, 0.17], trim = [0.28, 0.26, 0.22];
  addShadow(g, 0, 0, 1.3, 1.3);
  // 4 spindly tripod/quad legs + feet (offset hips, thin shafts).
  for (const [lx, lz] of [[-0.32, -0.28], [0.32, -0.28], [-0.3, 0.3], [0.3, 0.3]]) {
    addBox(g, lx, 0.45, lz, 0.09, 0.9, 0.09, dark, 7);
    addBox(g, lx, 0.05, lz, 0.24, 0.1, 0.24, dark, 7);
  }
  addBox(g, 0, 0.92, 0, 0.2, 0.24, 0.2, hull, 7); // hip block
  addBox(g, 0, 1.08, 0, 0.92, 0.28, 0.78, hull, 7); // crouched skirt / chassis
  addBox(g, 0, 1.34, 0, 0.78, 0.48, 0.62, trim, 7); // boxy torso
  addBox(g, 0, 1.62, 0, 0.6, 0.16, 0.5, hull, 7); // top cap
  addBox(g, 0, 1.7, -0.05, 0.07, 0.22, 0.07, dark, 7); // antenna stub -> ~1.81 tip, body ~1.7
  addBox(g, -0.42, 1.34, 0, 0.12, 0.4, 0.3, dark, 7); // side cheek panels
  addBox(g, 0.42, 1.34, 0, 0.12, 0.4, 0.3, dark, 7);
  addBox(g, 0, 1.34, -0.34, 0.44, 0.3, 0.1, dark, 7); // lens housing / brow
  addBox(g, -0.24, 1.2, -0.2, 0.1, 0.18, 0.4, dark, 7); // sensor arms
  addBox(g, 0.24, 1.2, -0.2, 0.1, 0.18, 0.4, dark, 7);
  return g;
}
// Translucent ground sweep-cone (flat, y=0.06, 9m, half-angle 0.55 rad).
// Grid of radial x arc segments so fades are smooth. `fade` (loc 3) encodes
// radial fraction * edge fraction: 1 at the lens, ->0 at the 9m tip and
// ->0 at both side edges. The cone shader scales it by uAlphaScale (0.28).
const smoothstepJS = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function spotterConeGeometry(color = [1.0, 0.72, 0.25], length = 9, halfAngle = 0.55) {
  const RADIAL = 12, ARC = 24, oy = 0.06, oz = -0.45;
  const pos = [], norm = [], col = [], fade = [], idx = [];
  for (let i = 0; i <= RADIAL; i++) {
    const r = i / RADIAL, dist = r * length;
    for (let j = 0; j <= ARC; j++) {
      const a = -halfAngle + (j / ARC) * 2 * halfAngle, t = a / halfAngle; // -1..1 across cone
      pos.push(Math.sin(a) * dist, oy, oz - Math.cos(a) * dist);
      norm.push(0, 1, 0); col.push(...color);
      const radialFade = Math.pow(1 - r, 1.6);
      const edgeFade = smoothstepJS(1.0, 0.55, Math.abs(t)); // 0 at edges, 1 inside |t|<=0.55
      fade.push(radialFade * edgeFade);
    }
  }
  for (let i = 0; i < RADIAL; i++) for (let j = 0; j < ARC; j++) {
    const a = i * (ARC + 1) + j, b = a + ARC + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  return { pos, norm, col, fade, idx };
}
// Pivoting optic lens cap (front, -Z): type 6 = shader-forced bright amber;
// crimson/slate use type 7 so vColor survives (cap 0.55 still reads hot vs body).
export function spotterLensGeometry(kind = 'amber') {
  const g = createGeo();
  if (kind === 'crimson') {
    addBox(g, 0, 1.34, -0.42, 0.38, 0.28, 0.12, [1, 0.18, 0.1], 7);
    addBox(g, 0, 1.34, -0.5, 0.22, 0.16, 0.06, [1, 0.35, 0.24], 7);
  } else if (kind === 'slate') {
    addBox(g, 0, 1.34, -0.42, 0.38, 0.28, 0.12, [0.3, 0.34, 0.4], 7);
    addBox(g, 0, 1.34, -0.5, 0.22, 0.16, 0.06, [0.42, 0.46, 0.52], 7);
  } else { // amber: type 6 = shader-forced emissive, so it pops through dusk fog
    addBox(g, 0, 1.34, -0.42, 0.38, 0.28, 0.12, [1, 0.62, 0.22], 6);
    addBox(g, 0, 1.34, -0.5, 0.22, 0.16, 0.06, [1, 0.72, 0.3], 6);
  }
  return g;
}
export function particleGeometry(count = 420) {
  const pos = [], seed = [];
  for (let i = 0; i < count; i++) { pos.push((Math.random() - 0.5) * 250, Math.random() * 12 + 0.3, (Math.random() - 0.5) * 250); seed.push(Math.random()); }
  return { pos, seed };
}
// Thrown decoy bottle: realistic small dark-amber glass bottle (~0.25x the old size,
// type 7 so the muted tint is actually lit/capped instead of neon-emissive type 6).
export function bottleGeometry() {
  const g = createGeo();
  addBox(g, 0, 0.045, 0, 0.045, 0.08, 0.045, [0.42, 0.27, 0.1], 7);
  addBox(g, 0, 0.11, 0, 0.02, 0.055, 0.02, [0.52, 0.36, 0.13], 7);
  return g;
}
// Shattered bottle: low, crisp amber-glass shard specks resting on the
// pavement (y 0.025..0.04) — no tall pedestal, no flicker box.
export function shatterGeometry() {
  const g = createGeo();
  const shards = [[0, 0, 0.22, 0.12], [-0.28, 0.14, 0.16, 0.08], [0.3, -0.18, 0.18, 0.1],
    [-0.42, -0.22, 0.12, 0.14], [0.18, 0.32, 0.14, 0.08], [-0.12, -0.38, 0.2, 0.09],
    [0.44, 0.2, 0.1, 0.12], [-0.34, 0.38, 0.14, 0.1], [0.36, -0.36, 0.12, 0.09], [0.05, 0.06, 0.12, 0.08]];
  shards.forEach(([dx, dz, w, d], i) => addBox(g, dx, 0.025 + (i % 3) * 0.0075, dz, w, 0.04, d, i % 3 ? [1, 0.55, 0.15] : [0.95, 0.65, 0.25], 6));
  return g;
}
