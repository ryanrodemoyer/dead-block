// Survivor behaviours + dialogue lookup. Zero DOM.
export function createNpcs(city) {
  // Deterministic phase from NPC coordinates/index (no Math.random):
  // stable per seed, distinct per NPC.
  return city.npcs.map((n, i) => ({ ...n, behavior: 'idle', dialogueIndex: 0, gaveDecoy: false, granted: false, phase: (((n.x * 31 + n.z * 17 + i * 97) % 628) + 628) % 628 / 100 }));
}
export function updateNpcs(npcs, hunter, dt, time) {
  for (const n of npcs) {
    n.phase += dt;
    const d = Math.hypot(hunter.x - n.x, hunter.z - n.z);
    if (d < 10) n.behavior = 'flee';
    else if (d < 22) n.behavior = 'cower';
    else if (Math.sin(time * 0.13 + n.phase) > 0.4) n.behavior = 'lookout';
    else n.behavior = 'idle';
    // Fleeing survivors shuffle a few metres away from the Hunter, staying put otherwise.
    if (n.behavior === 'flee' && !n.home) { n.home = { x: n.x, z: n.z }; }
    if (n.behavior === 'flee' && n.home) {
      const away = Math.atan2(n.x - hunter.x, -(n.z - hunter.z));
      n.x = n.home.x + Math.sin(away) * Math.min(4, 4 - d * 0.1);
      n.z = n.home.z - Math.cos(away) * Math.min(4, 4 - d * 0.1);
    } else if (n.home) { n.x = n.home.x; n.z = n.home.z; }
  }
  return npcs;
}
export function nearestNpc(npcs, player, radius = 3) {
  let best = null, bestD = radius;
  for (const n of npcs) { const d = Math.hypot(n.x - player.x, n.z - player.z); if (d < bestD) { best = n; bestD = d; } }
  return best ? { npc: best, dist: bestD } : null;
}
export function dialogueFor(npc) {
  const line = npc.lines[npc.dialogueIndex % npc.lines.length];
  npc.dialogueIndex++;
  return { speaker: npc.name, line };
}
