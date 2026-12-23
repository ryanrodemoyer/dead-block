// Deterministic seeded 6x6 downtown generator. Zero DOM imports.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const PITCH = 36, BLOCK = 24, HALF = 126;
// Edge clearance (m) from every collider a POI must keep so the player
// (0.6 m circle, 3.2 m prompt radius) can walk completely around it.
export const POI_MIN_CLEARANCE = 2.0;
// Distance (m) a placed POI must keep from other placed POIs.
const POI_MIN_SEPARATION = 3.0;
export function edgeClearance(x, z, colliders) {
  let m = Infinity;
  for (const c of colliders) {
    const cx = Math.max(c.minX, Math.min(x, c.maxX)), cz = Math.max(c.minZ, Math.min(z, c.maxZ));
    m = Math.min(m, Math.hypot(x - cx, z - cz));
  }
  return m;
}
// Segment-vs-AABB hit test for building colliders only (mirrors hasLOS in
// collision.js; duplicated here to keep city-gen import-free / DOM-free).
function segHitsBuilding(x1, z1, x2, z2, c) {
  let tmin = 0, tmax = 1;
  const dx = x2 - x1, dz = z2 - z1;
  for (const [p1, p2, mn, mx] of [[x1, x2, c.minX, c.maxX], [z1, z2, c.minZ, c.maxZ]]) {
    const d = p2 - p1;
    if (Math.abs(d) < 1e-9) { if (p1 < mn || p1 > mx) return false; }
    else { let t1 = (mn - p1) / d, t2 = (mx - p1) / d; if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); if (tmin > tmax) return false; }
  }
  return true;
}
export function hasBuildingLOS(x1, z1, x2, z2, colliders) {
  return !colliders.some((c) => c.kind === 'building' && segHitsBuilding(x1, z1, x2, z2, c));
}
// Deterministic POI placement: keep the preferred spot if it is clear, else
// fall back to the nearest point on a road centreline (intersections first
// by proximity) that clears every collider and, when requireLOS, sees at
// least one road intersection. Road centrelines sit 18 m from block centres
// while buildings reach at most 11.6 m, so intersections are intrinsically
// clear; the search only has to dodge cars/barricades/dumpsters.
export function findClearSpot(px, pz, colliders, roadLines, { minClearance = POI_MIN_CLEARANCE, requireLOS = false, reserved = [] } = {}) {
  const ok = (x, z) => edgeClearance(x, z, colliders) >= minClearance
    && reserved.every((p) => Math.hypot(x - p.x, z - p.z) >= POI_MIN_SEPARATION)
    && (!requireLOS || roadLines.some((rx) => roadLines.some((rz) => hasBuildingLOS(rx, rz, x, z, colliders))));
  if (ok(px, pz)) return { x: px, z: pz };
  const candidates = [];
  for (const r of roadLines) for (let t = -108; t <= 108; t += 3) {
    candidates.push({ x: r, z: t }, { x: t, z: r });
  }
  candidates.sort((a, b) => Math.hypot(a.x - px, a.z - pz) - Math.hypot(b.x - px, b.z - pz));
  for (const c of candidates) if (ok(c.x, c.z)) return c;
  // Unreachable in practice (intersections always clear); last-resort grid scan.
  for (let gx = -108; gx <= 108; gx += 2) for (let gz = -108; gz <= 108; gz += 2) {
    if (ok(gx, gz)) return { x: gx, z: gz };
  }
  return { x: px, z: pz };
}
// Min gap (m) between any two static colliders. A 0.6 m-radius circle
// needs >= 1.2 m to fit between two boxes; 1.4 m leaves margin so
// iterative resolveCircle() can always settle outside both. Gap is the
// Euclidean distance between the AABBs (0 when they overlap on both axes).
const PROP_MIN_GAP = 1.4;
function gapOk(c, colliders) {
  return colliders.every((o) => {
    const dx = Math.max(c.minX - o.maxX, o.minX - c.maxX);
    const dz = Math.max(c.minZ - o.maxZ, o.minZ - c.maxZ);
    return Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) >= PROP_MIN_GAP;
  });
}
export function generateCity(seed = 1337) {
  const rng = mulberry32(seed);
  const buildings = [], colliders = [], lamps = [], cars = [], barricades = [], hidingSpots = [], rubble = [];
  const roadLines = [-108, -72, -36, 0, 36, 72, 108];
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
    const cx = -90 + i * PITCH, cz = -90 + j * PITCH;
    // Central 2x2 blocks become the sunken plaza landmark.
    if ((i === 2 || i === 3) && (j === 2 || j === 3)) continue;
    for (let sx = -1; sx <= 1; sx += 2) for (let sz = -1; sz <= 1; sz += 2) {
      if (rng() < 0.12) continue; // ruined / vacant lot
      // Cap at 9.4: quadrant centres are 11.2 m apart, so neighbouring
      // buildings in a block keep >= 1.8 m between them (a 0.6 m circle fits).
      const w = 9 + rng() * 0.4, d = 9 + rng() * 0.4, h = 12 + rng() * 26;
      const x = cx + sx * 5.6, z = cz + sz * 5.6;
      const b = { x, z, w, d, h, seed: rng(), tone: 0.75 + rng() * 0.5 };
      buildings.push(b);
      colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, kind: 'building' });
    }
    // Occasional wreck / barricade on the block's south road edge.
    if (rng() < 0.7) {
      const x = cx + (rng() - 0.5) * 10, z = cz + BLOCK / 2 + 5.5;
      const car = { x, z, yaw: (rng() - 0.5) * 0.5, w: 1.9, l: 4.4, rust: rng(), dead: rng() < 0.4 };
      const cc = { minX: x - car.l / 2, maxX: x + car.l / 2, minZ: z - car.w / 2, maxZ: z + car.w / 2, kind: 'car' };
      if (gapOk(cc, colliders)) { cars.push(car); colliders.push(cc); }
    }
    if (rng() < 0.55) {
      const x = cx + (rng() - 0.5) * 12, z = cz - BLOCK / 2 - 4.5;
      const bc2 = { minX: x - 1.8, maxX: x + 1.8, minZ: z - 0.5, maxZ: z + 0.5, kind: 'barricade' };
      if (gapOk(bc2, colliders)) { barricades.push({ x, z, yaw: 0 }); colliders.push(bc2); }
    }
    if (rng() < 0.6) {
      // Dumpsters are solid: carry their rendered footprint and a matching
      // collider, otherwise the player/Hunter clip straight through the
      // green boxes. Hidden-ness is crouching beside one, not inside it.
      const h = { x: cx + (rng() - 0.5) * 14, z: cz + BLOCK / 2 + 3.2, kind: 'dumpster', w: 2.6, d: 1.4 };
      const dc = { minX: h.x - h.w / 2, maxX: h.x + h.w / 2, minZ: h.z - h.d / 2, maxZ: h.z + h.d / 2, kind: 'dumpster' };
      if (gapOk(dc, colliders)) { hidingSpots.push(h); colliders.push(dc); }
    }
    if (rng() < 0.8) rubble.push({ x: cx + (rng() - 0.5) * 12, z: cz + BLOCK / 2 + 4.5, seed: rng() });
  }
  for (const rx of roadLines) for (const rz of roadLines) {
    if (Math.abs(rx) <= 18 && Math.abs(rz) <= 18) continue; // plaza interior
    lamps.push({ x: rx + 5.5, z: rz + 5.5, phase: rng() * Math.PI * 2, intensity: 0.85 + rng() * 0.3 });
  }
  // Guarantee readable props on the opening north avenue (x=0, spawn z=104 looking north).
  if (!cars.some((c) => Math.abs(c.x) < 9 && c.z > 40 && c.z < 85)) {
    const car = { x: 3.5, z: 68, yaw: 0.08, w: 1.9, l: 4.4, rust: 0.6, dead: true };
    const gcc = { minX: car.x - car.l / 2, maxX: car.x + car.l / 2, minZ: car.z - car.w / 2, maxZ: car.z + car.w / 2, kind: 'car' };
    if (gapOk(gcc, colliders)) { cars.push(car); colliders.push(gcc); }
  }
  if (!barricades.some((b) => Math.abs(b.x) < 9 && b.z > 80 && b.z < 95)) {
    const b = { x: -3.5, z: 86, yaw: 0 };
    const gbc = { minX: b.x - 1.8, maxX: b.x + 1.8, minZ: b.z - 0.5, maxZ: b.z + 0.5, kind: 'barricade' };
    if (gapOk(gbc, colliders)) { barricades.push(b); colliders.push(gbc); }
  }
  if (!lamps.some((l) => Math.abs(l.x) < 12 && Math.abs(l.z - 72) < 8)) lamps.push({ x: 5.5, z: 72.5, phase: 0.7, intensity: 1.0 });
  const waypoints = [];
  for (const rx of roadLines) for (const rz of roadLines) waypoints.push({ x: rx, z: rz });
  // POIs are validated against every collider for every seed: preferred
  // spots sit on road centrelines / intersections, and findClearSpot falls
  // back to the nearest clear road point if a random car/barricade/dumpster
  // ever lands nearby. Relays require road-intersection LOS. (Previously
  // relays sat on block centres — inside buildings — and Iris at (18,-90)
  // sat in the gap between four buildings with <0.8 m clearance.)
  const reserved = [];
  const place = (px, pz, opts) => { const p = findClearSpot(px, pz, colliders, roadLines, { ...opts, reserved }); reserved.push(p); return p; };
  // Tentative placement: only reserve on accept, so a candidate whose
  // findClearSpot fallback would break a spacing constraint can be skipped.
  const tryPlace = (px, pz, opts) => findClearSpot(px, pz, colliders, roadLines, { ...opts, reserved });
  const SPAWN = { x: 0, z: 104 };
  const distToSpawn = (x, z) => Math.hypot(x - SPAWN.x, z - SPAWN.z);
  const intersections = [];
  for (const rx of roadLines) for (const rz of roadLines) {
    if (Math.abs(rx) <= 18 && Math.abs(rz) <= 18) continue; // plaza interior
    intersections.push({ x: rx, z: rz });
  }
  const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  // --- Seeded relay placement: 3 intersections, pairwise >= 60 m and
  // >= 40 m from spawn, never in the opening-street quadrant. ---
  const relayCandidates = intersections.filter((p) => distToSpawn(p.x, p.z) >= 40 && !(p.z > 72 && Math.abs(p.x) < 36));
  const pickRelays = (ordered, minSep) => {
    const picked = [];
    for (const c of ordered) {
      if (picked.length === 3) break;
      const p = tryPlace(c.x, c.z, { requireLOS: true });
      if (distToSpawn(p.x, p.z) < 40) continue;
      if (picked.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < minSep)) continue;
      reserved.push(p); picked.push(p);
    }
    return picked;
  };
  let relays = [];
  // Greedy over a shuffled order, with deterministic re-shuffles, then a
  // plain roadLines-order scan as the clean fallback.
  for (let attempt = 0; attempt < 20 && relays.length < 3; attempt++) relays = pickRelays(shuffle(relayCandidates), 60);
  if (relays.length < 3) { const before = reserved.length; relays = pickRelays(relayCandidates, 60); if (relays.length < 3) reserved.length = before; }
  // Last resort (unreachable on the 7x7 grid): relax pairwise spacing to one pitch.
  if (relays.length < 3) { const before = reserved.length; relays = pickRelays(relayCandidates, 36); if (relays.length < 3) reserved.length = before; }
  relays = relays.map((p, i) => ({ id: `relay-${i + 1}`, ...p, active: false }));
  // --- Seeded Auditor spawn: clear intersection >= 50 m from spawn,
  // strongly preferring no direct building LOS to spawn. ---
  const hunterCandidates = intersections.filter((p) => distToSpawn(p.x, p.z) >= 50);
  const noLOS = shuffle(hunterCandidates.filter((p) => !hasBuildingLOS(p.x, p.z, SPAWN.x, SPAWN.z, colliders)));
  const hunterSpawn = (() => {
    for (const c of [...noLOS, ...shuffle(hunterCandidates)]) {
      const p = tryPlace(c.x, c.z, {});
      if (distToSpawn(p.x, p.z) >= 50) { reserved.push(p); return p; }
    }
    const fb = place(-108, -108, {}); return fb; // deterministic fallback (dist ~213 m)
  })();
  const hunterStartWpi = waypoints.length ? Math.floor(rng() * waypoints.length) : 0;
  // --- Seeded Clerk patrol loops: two disjoint 4-corner rectangles. ---
  const rectLoop = (minSpawnDist, used) => {
    for (let attempt = 0; attempt < 200; attempt++) {
      const xs = shuffle(roadLines), zs = shuffle(roadLines);
      const [x1, x2] = [Math.min(xs[0], xs[1]), Math.max(xs[0], xs[1])];
      const [z1, z2] = [Math.min(zs[0], zs[1]), Math.max(zs[0], zs[1])];
      const corners = [[x1, z1], [x2, z1], [x2, z2], [x1, z2]];
      if (corners.some(([x, z]) => Math.abs(x) <= 18 && Math.abs(z) <= 18)) continue;
      if (corners.some(([x, z]) => Math.hypot(x - SPAWN.x, z - SPAWN.z) < minSpawnDist)) continue;
      if (corners.some(([x, z]) => used.some(([ux, uz]) => ux === x && uz === z))) continue;
      return corners;
    }
    return null;
  };
  const spotterLoops = [];
  const loop0 = rectLoop(40, []);
  if (loop0) spotterLoops.push(loop0);
  const loop1 = loop0 ? rectLoop(40, loop0) : null;
  if (loop1) spotterLoops.push(loop1);
  if (spotterLoops.length < 2) { // deterministic fallback (the pre-gen-26 loops)
    spotterLoops.length = 0;
    spotterLoops.push([[-72, 36], [-36, 36], [-36, 72], [-72, 72]], [[72, -72], [72, -36], [108, -36], [108, -72]]);
  }
  const npcDefs = [
    { id: 'marta', name: 'Marta', grant: 'supplies', px: -36, pz: -30, lines: ['The lamps hum. They always hum before it comes.', 'I heard it counting the windows last night.', 'Stay low. Stay quiet. It listens for boots.'] },
    { id: 'doss', name: 'Doss', grant: 'spotter', px: 36, pz: 30, lines: ['Three relays. That is all the city asks of you.', 'When the beacon wakes, it hears it too. Hurry.', 'The plaza floor is sunken for a reason. Old shelters.'] },
    { id: 'ana', name: 'Ana', grant: 'hiding', px: -72, pz: 54, lines: ['I saw it stand at the overpass. It was taller than the signs.', 'Its eyes do not blink. Neither should you, when it stares.', 'North gate opens only when every relay sings.'] },
    { id: 'pavel', name: 'Pavel', grant: 'hiding', px: 72, pz: -54, lines: ['I hid in a dumpster for two days. It walked past. Twice.', 'Crouching in the dark makes you furniture.', 'Ash falls where the wind wants. Fear falls where it wants.'] },
    { id: 'iris', name: 'Iris', grant: 'spotter', px: 36, pz: -108, lines: ['Do not trust a quiet avenue. Quiet means it is close.', 'I left my radio on. It answered in my voice.', 'Go north when the relays burn amber. Go.'] },
  ];
  const npcs = npcDefs.map((d) => ({ id: d.id, name: d.name, grant: d.grant, ...place(d.px, d.pz), lines: d.lines }));
  // Field Tape Logs: plaza + open road intersections (clear of building footprints).
  const logDefs = [
    { id: 'log-plaza', px: -14, pz: 14, line: '...tape hiss... "It audited the plaza at dawn. Every window. Every door."' },
    { id: 'log-avenue', px: 0, pz: 54, line: '...tape hiss... "The lamps hum a half-note lower when it is near. Count the hum."' },
    { id: 'log-east', px: 36, pz: -36, line: '...tape hiss... "A bottle rolling is a lie it believes. Throw one. Then run."' },
    { id: 'log-west', px: -72, pz: 36, line: '...tape hiss... "It writes names in the ledger. Do not let it finish your page."' },
  ];
  const logs = logDefs.map((d) => ({ id: d.id, ...place(d.px, d.pz), collected: false, line: d.line }));
  // Warm hazard flares on key sightlines (visual leading lines through the fog).
  const flares = [
    { id: 'flare-avenue', x: 0, z: 36 },
    { id: 'flare-plaza', x: -18, z: -18 },
    { id: 'flare-east', x: 72, z: 0 },
  ];
  return {
    seed, bounds: { minX: -HALF, maxX: HALF, minZ: -HALF, maxZ: HALF },
    buildings, colliders, lamps, cars, barricades, hidingSpots, rubble, waypoints,
    npcs, relays, logs, flares, hunterSpawn, hunterStartWpi, spotterLoops, extraction: { x: 0, z: -118, name: 'North Overpass / Subway Gate' },
    plaza: { x: 0, z: 0, w: 60, d: 60 }, roadLines, pitch: PITCH,
  };
}
