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
      const w = 9 + rng() * 3, d = 9 + rng() * 3, h = 12 + rng() * 26;
      const x = cx + sx * 5.6, z = cz + sz * 5.6;
      const b = { x, z, w, d, h, seed: rng(), tone: 0.75 + rng() * 0.5 };
      buildings.push(b);
      colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, kind: 'building' });
    }
    // Occasional wreck / barricade on the block's south road edge.
    if (rng() < 0.7) {
      const x = cx + (rng() - 0.5) * 10, z = cz + BLOCK / 2 + 5.5;
      const car = { x, z, yaw: (rng() - 0.5) * 0.5, w: 1.9, l: 4.4, rust: rng(), dead: rng() < 0.4 };
      cars.push(car);
      // Exact rendered footprint (body: l along x, w along z), not an approx.
      colliders.push({ minX: x - car.l / 2, maxX: x + car.l / 2, minZ: z - car.w / 2, maxZ: z + car.w / 2, kind: 'car' });
    }
    if (rng() < 0.55) {
      const x = cx + (rng() - 0.5) * 12, z = cz - BLOCK / 2 - 4.5;
      barricades.push({ x, z, yaw: 0 });
      colliders.push({ minX: x - 1.8, maxX: x + 1.8, minZ: z - 0.5, maxZ: z + 0.5, kind: 'barricade' });
    }
    if (rng() < 0.6) {
      // Dumpsters are solid: carry their rendered footprint and a matching
      // collider, otherwise the player/Hunter clip straight through the
      // green boxes. Hidden-ness is crouching beside one, not inside it.
      const h = { x: cx + (rng() - 0.5) * 14, z: cz + BLOCK / 2 + 3.2, kind: 'dumpster', w: 2.6, d: 1.4 };
      hidingSpots.push(h);
      colliders.push({ minX: h.x - h.w / 2, maxX: h.x + h.w / 2, minZ: h.z - h.d / 2, maxZ: h.z + h.d / 2, kind: 'dumpster' });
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
    cars.push(car);
    colliders.push({ minX: car.x - car.l / 2, maxX: car.x + car.l / 2, minZ: car.z - car.w / 2, maxZ: car.z + car.w / 2, kind: 'car' });
  }
  if (!barricades.some((b) => Math.abs(b.x) < 9 && b.z > 80 && b.z < 95)) {
    const b = { x: -3.5, z: 86, yaw: 0 }; barricades.push(b);
    colliders.push({ minX: b.x - 1.8, maxX: b.x + 1.8, minZ: b.z - 0.5, maxZ: b.z + 0.5, kind: 'barricade' });
  }
  if (!lamps.some((l) => Math.abs(l.x) < 12 && Math.abs(l.z - 72) < 8)) lamps.push({ x: 5.5, z: 72.5, phase: 0.7, intensity: 1.0 });
  const waypoints = [];
  for (const rx of roadLines) for (const rz of roadLines) waypoints.push({ x: rx, z: rz });
  const npcs = [
    { id: 'marta', name: 'Marta', x: -36, z: -30, lines: ['The lamps hum. They always hum before it comes.', 'I heard it counting the windows last night.', 'Stay low. Stay quiet. It listens for boots.'] },
    { id: 'doss', name: 'Doss', x: 36, z: 30, lines: ['Three relays. That is all the city asks of you.', 'When the beacon wakes, it hears it too. Hurry.', 'The plaza floor is sunken for a reason. Old shelters.'] },
    { id: 'ana', name: 'Ana', x: -72, z: 54, lines: ['I saw it stand at the overpass. It was taller than the signs.', 'Its eyes do not blink. Neither should you, when it stares.', 'North gate opens only when every relay sings.'] },
    { id: 'pavel', name: 'Pavel', x: 72, z: -54, lines: ['I hid in a dumpster for two days. It walked past. Twice.', 'Crouching in the dark makes you furniture.', 'Ash falls where the wind wants. Fear falls where it wants.'] },
    { id: 'iris', name: 'Iris', x: 18, z: -90, lines: ['Do not trust a quiet avenue. Quiet means it is close.', 'I left my radio on. It answered in my voice.', 'Go north when the relays burn amber. Go.'] },
  ];
  const relays = [
    { id: 'relay-west', x: -90, z: -18, active: false },
    { id: 'relay-east', x: 90, z: 18, active: false },
    { id: 'relay-south', x: 18, z: 90, active: false },
  ];
  // Field Tape Logs: plaza + open road intersections (clear of building footprints).
  const logs = [
    { id: 'log-plaza', x: -14, z: 14, collected: false, line: '...tape hiss... "It audited the plaza at dawn. Every window. Every door."' },
    { id: 'log-avenue', x: 0, z: 54, collected: false, line: '...tape hiss... "The lamps hum a half-note lower when it is near. Count the hum."' },
    { id: 'log-east', x: 36, z: -36, collected: false, line: '...tape hiss... "A bottle rolling is a lie it believes. Throw one. Then run."' },
    { id: 'log-west', x: -72, z: 36, collected: false, line: '...tape hiss... "It writes names in the ledger. Do not let it finish your page."' },
  ];
  // Warm hazard flares on key sightlines (visual leading lines through the fog).
  const flares = [
    { id: 'flare-avenue', x: 0, z: 36 },
    { id: 'flare-plaza', x: -18, z: -18 },
    { id: 'flare-east', x: 72, z: 0 },
  ];
  return {
    seed, bounds: { minX: -HALF, maxX: HALF, minZ: -HALF, maxZ: HALF },
    buildings, colliders, lamps, cars, barricades, hidingSpots, rubble, waypoints,
    npcs, relays, logs, flares, extraction: { x: 0, z: -118, name: 'North Overpass / Subway Gate' },
    plaza: { x: 0, z: 0, w: 60, d: 60 }, roadLines, pitch: PITCH,
  };
}
