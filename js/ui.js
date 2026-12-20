// HUD / overlays binding. Pure DOM, no game logic.
const $ = (id) => document.getElementById(id);
export class UI {
  constructor(hooks) {
    this.hooks = hooks;
    $('startBtn').addEventListener('click', () => hooks.start());
    $('againBtn').addEventListener('click', () => hooks.restart());
    $('resumeBtn')?.addEventListener('click', () => hooks.resume());
    this.els = { bpm: $('bpm'), stamina: $('staminaFill'), noise: $('noiseTag'), objective: $('objective'),
      prompt: $('prompt'), dialogue: $('dialogue'), speaker: $('speaker'), line: $('line'), message: $('message'),
      compass: $('compass'), vignette: $('vignette'), title: $('title'), end: $('end'), endTitle: $('endTitle'),
      endText: $('endText'), pause: $('pause') };
  }
  update(game) {
    const p = game.player, e = this.els;
    e.bpm.textContent = `${p.bpm} BPM`;
    e.stamina.style.width = `${p.stamina}%`;
    e.noise.textContent = p.hidden ? 'HIDDEN' : p.noise > 0.8 ? 'LOUD' : p.noise > 0.3 ? 'QUIET' : 'SILENT';
    e.noise.classList.toggle('loud', p.noise > 0.8);
    e.objective.textContent = `Relays ${game.city.relays.filter((r) => r.active).length}/3${game.extractionUnlocked ? ' — Gate open' : ''}`;
    const pr = game.prompt();
    e.prompt.textContent = pr ? pr.label : ''; e.prompt.style.visibility = pr ? 'visible' : 'hidden';
    if (game.state === 'playing' && game.activeDialogue) { e.dialogue.style.display = 'flex'; e.speaker.textContent = game.activeDialogue.speaker; e.line.textContent = game.activeDialogue.line; }
    else e.dialogue.style.display = 'none';
    if (game.message) { e.message.textContent = game.message; setTimeout(() => { game.message = ''; e.message.textContent = ''; }, 3500); }
    const deg = Math.round(((p.yaw * 180 / Math.PI) % 360 + 360) % 360);
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    e.compass.textContent = `${dirs[Math.round(deg / 45) % 8]} · ${deg}°`;
    e.vignette.style.opacity = String(0.25 + p.dread * 0.65);
    e.title.style.display = game.state === 'title' ? 'flex' : 'none';
    e.end.style.display = (game.state === 'captured' || game.state === 'escaped') ? 'flex' : 'none';
    if (game.state === 'captured') { e.endTitle.textContent = 'CAUGHT'; e.endText.textContent = 'The Auditor writes your name in the ledger. The fog keeps the rest.'; }
    if (game.state === 'escaped') { e.endTitle.textContent = 'ESCAPED'; e.endText.textContent = 'The north gate sighs open. Behind you, the lamps go quiet — one by one.'; }
    e.pause.style.display = game.state === 'paused' ? 'flex' : 'none';
  }
}
