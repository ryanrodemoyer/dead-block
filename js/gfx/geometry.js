// Procedural geometry builders: boxes, ground, cars, lamps, humanoids. No DOM.
export function createGeo() { return { pos: [], norm: [], col: [], type: [], idx: [] }; }
function quad(g, a, b, c, d, n, color, type) {
  const o = g.pos.length / 3;
  for (const v of [a, b, c, d]) { g.pos.push(...v); g.norm.push(...n); g.col.push(...color); g.type.push(type); }
  g.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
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
  const g = createGeo(), s = 126;
  addBox(g, 0, -0.5, 0, s * 2, 1, s * 2, [0.22, 0.21, 0.2], 0);
  addBox(g, city.plaza.x, 0.25, city.plaza.z, city.plaza.w, 0.5, city.plaza.d, [0.34, 0.32, 0.3], 0);
  return g;
}
export function cityGeometry(city) {
  const g = createGeo();
  for (const b of city.buildings) {
    const tone = b.tone;
    addBox(g, b.x, b.h / 2, b.z, b.w, b.h, b.d, [0.32 * tone, 0.3 * tone, 0.28 * tone], 1);
    addBox(g, b.x, b.h + 0.5, b.z, b.w + 0.8, 1, b.d + 0.8, [0.26 * tone, 0.25 * tone, 0.24 * tone], 1); // cornice
  }
  for (const c of city.cars) {
    const rust = [0.4 + c.rust * 0.2, 0.16, 0.1];
    addBox(g, c.x, 0.45, c.z, c.l, 0.7, c.w, rust, 2);
    addBox(g, c.x, 1.05, c.z, c.l * 0.55, 0.55, c.w * 0.82, [0.08, 0.09, 0.1], 2);
    for (const [dx, dz] of [[-1.2, -1], [1.2, -1], [-1.2, 1], [1.2, 1]]) addBox(g, c.x + dx, 0.35, c.z + dz, 0.5, 0.7, 0.35, [0.03, 0.03, 0.03], 2);
  }
  for (const b of city.barricades) addBox(g, b.x, 0.55, b.z, 3.6, 0.5, 0.5, [0.55, 0.45, 0.3], 2);
  for (const h of city.hidingSpots) addBox(g, h.x, 0.9, h.z, 2.6, 1.8, 1.4, [0.14, 0.2, 0.13], 2);
  for (const l of city.lamps) {
    addBox(g, l.x, 2.4, l.z, 0.22, 4.8, 0.22, [0.1, 0.1, 0.11], 2);
    addBox(g, l.x, 4.9, l.z, 0.7, 0.25, 0.7, [1, 0.62, 0.22], 4);
  }
  for (const r of city.relays) {
    addBox(g, r.x, 0.8, r.z, 1.2, 1.6, 0.5, [0.2, 0.18, 0.16], 2);
    addBox(g, r.x, 2.1, r.z, 0.35, 1.2, 0.35, [0.15, 0.15, 0.15], 2);
    addBox(g, r.x, 2.85, r.z, 0.3, 0.3, 0.3, [1, 0.55, 0.15], 6);
  }
  addBox(g, city.extraction.x, 2.2, city.extraction.z, 8, 4.4, 1.2, [0.25, 0.24, 0.22], 1);
  addBox(g, city.extraction.x, 4.8, city.extraction.z, 8.4, 0.5, 1.6, [0.9, 0.4, 0.1], 6);
  // Sky dome
  addBox(g, 0, 30, 0, 500, 160, 500, [0.2, 0.18, 0.16], 3);
  return g;
}
// Humanoid in local space, facing -z. tall=true => gaunt 2.45m Hunter.
export function characterGeometry({ tall = false, coat = [0.05, 0.05, 0.06] } = {}) {
  const g = createGeo(); const s = tall ? 1.35 : 1;
  const hip = 0.95 * s, headY = (tall ? 2.35 : 1.78) * s;
  addBox(g, -0.16 * s, 0.45 * s, 0, 0.28 * s, 0.9 * s, 0.28 * s, coat, 2);
  addBox(g, 0.16 * s, 0.45 * s, 0, 0.28 * s, 0.9 * s, 0.28 * s, coat, 2);
  addBox(g, 0, (hip + headY - 0.32 * s) / 2, 0, (tall ? 0.85 : 0.6) * s, headY - hip - 0.3 * s, 0.4 * s, coat, 2); // coat torso
  addBox(g, -0.42 * s, 1.25 * s, 0, 0.18 * s, 0.9 * s, 0.2 * s, coat, 2);
  addBox(g, 0.42 * s, 1.25 * s, 0, 0.18 * s, 0.9 * s, 0.2 * s, coat, 2);
  addBox(g, 0, headY, -0.02, 0.34 * s, 0.36 * s, 0.34 * s, [0.65, 0.58, 0.5], 2);
  if (tall) { // pale glowing eyes on the -z face
    addBox(g, -0.09 * s, headY + 0.04, -0.28 * s, 0.07, 0.05, 0.04, [1, 1, 1], 5);
    addBox(g, 0.09 * s, headY + 0.04, -0.28 * s, 0.07, 0.05, 0.04, [1, 1, 1], 5);
  }
  return g;
}
export function particleGeometry(count = 420) {
  const pos = [], seed = [];
  for (let i = 0; i < count; i++) {
    pos.push((Math.random() - 0.5) * 250, Math.random() * 12 + 0.3, (Math.random() - 0.5) * 250);
    seed.push(Math.random());
  }
  return { pos, seed };
}
