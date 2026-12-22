// HUD / overlays binding. Pure DOM, no game logic.
import { compassData, bearingTo } from './sim/thriller.js';
import { Radar } from './radar.js';
import { relaysHtml, bottlesHtml } from './icons.js';
const $ = (id) => document.getElementById(id);
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export class UI {
  constructor(hooks) {
    this.hooks = hooks; this.radar = document.getElementById('radar') ? new Radar(document.getElementById('radar')) : null; this._radioKey = null; this._radioAt = 0; this._msgKey = null; this._msgAt = 0; this._endKey = null; this._auditHtml = '';
    $('startBtn').addEventListener('click', () => hooks.start());
    $('againBtn').addEventListener('click', () => hooks.restart());
    $('copyBtn')?.addEventListener('click', async () => {
      const g = this._lastGame; if (!g) return;
      const s = g.stats, end = g.state === 'captured' ? 'CAUGHT' : 'ESCAPED';
      const text = `DEAD BLOCK | ${end} in ${fmt(s.timeSurvived)} | Closest call: ${s.closestCall > 900 ? '—' : s.closestCall.toFixed(1) + 'm'} | Relays: ${s.relaysActivated}/3 | Logs: ${s.logsFound || 0}/4 | Gasps: ${s.gasps} — Can you outlast the fog? https://ryanrodemoyer.github.io/dead-block/`;
      const btn = $('copyBtn');
      try { await navigator.clipboard.writeText(text); } catch {
        const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand?.('copy'); ta.remove();
      }
      btn.textContent = 'COPIED!'; setTimeout(() => { btn.textContent = 'COPY REPORT'; }, 1500);
    });
    $('muteBtn')?.addEventListener('click', () => {
      const on = hooks.toggleMute ? hooks.toggleMute() : true;
      $('muteBtn').textContent = on ? 'AUDIO ON' : 'AUDIO OFF';
    });
    $('resumeBtn')?.addEventListener('click', () => hooks.resume());
    this._relayKey = null; this._bottlesKey = null;
    this.els = { hud: $('hud'), bpm: $('bpm'), stamina: $('staminaFill'), noise: $('noiseTag'), objective: $('objective'), bottles: $('bottles'),
      prompt: $('prompt'), dialogue: $('dialogue'), speaker: $('speaker'), line: $('line'), message: $('message'),
      compass: $('compass'), compassLabel: $('compassLabel'), pips: $('compassPips'), gateCountdown: $('gateCountdown'), vignette: $('vignette'), title: $('title'),
      end: $('end'), endTitle: $('endTitle'), endText: $('endText'), pause: $('pause'), tuning: $('tuning'),
      tuningFill: $('tuningFill'), tuningPct: $('tuningPct'), breathBar: $('breathBar'), breathFill: $('breathFill'),
      breathLabel: $('breathLabel'), radio: $('radioBanner'), audit: $('audit') };
  }
  audit(game) {
    const s = game.stats, end = game.state === 'captured' ? 'CAUGHT' : 'ESCAPED';
    const key = `${end}:${Math.round(s.timeSurvived * 100)}`;
    if (this._endKey === key) return this._auditHtml;
    this._endKey = key;
    let best = null, isNew = false;
    try {
      const raw = localStorage.getItem('dead_block_best_sec');
      if (game.state === 'escaped') {
        if (raw === null || s.timeSurvived < Number(raw)) { localStorage.setItem('dead_block_best_sec', String(s.timeSurvived)); best = s.timeSurvived; isNew = true; }
        else best = Number(raw);
      } else if (raw !== null) best = Number(raw);
    } catch {}
    const rows = [
      ['Time survived', fmt(s.timeSurvived)], ['Closest call', s.closestCall > 900 ? '—' : `${s.closestCall.toFixed(1)} m`],
      ['Relays woken', `${s.relaysActivated}/3`], ['Breath holds', String(s.breathHolds)], ['Gasps', String(s.gasps)],
      ['Bottles thrown', String(s.decoysThrown)], ['Field Tape Logs', `${s.logsFound || 0}/4`], ['Block', `#${game.city.seed}`],
      ['Best escape', isNew ? `★ NEW BEST — ${fmt(best)}` : best === null ? '—' : fmt(best)],
    ];
    this._auditHtml = '— AUDIT REPORT —\n' + rows.map(([k, v]) => `${k.padEnd(15)} ${v}`).join('\n');
    return this._auditHtml;
  }
  update(game) {
    const p = game.player, e = this.els, playing = game.state === 'playing', ended = !playing && (game.state === 'captured' || game.state === 'escaped');
    if (!playing) this._radioKey = null;
    e.bpm.textContent = `${p.bpm} BPM`;
    e.stamina.style.width = `${p.stamina}%`;
    e.noise.textContent = p.hidden ? 'HIDDEN' : p.noise > 0.8 ? 'LOUD' : p.noise > 0.3 ? 'QUIET' : 'SILENT';
    e.noise.classList.toggle('loud', p.noise > 0.8);
    const relayCount = game.city.relays.filter((r) => r.active).length;
    const relayKey = `${relayCount}:${!!game.extractionUnlocked}`;
    if (relayKey !== this._relayKey) { this._relayKey = relayKey; e.objective.innerHTML = relaysHtml(relayCount, !!game.extractionUnlocked); e.objective.setAttribute('aria-label', `Relays ${relayCount} of 3`); e.objective.dataset.relays = String(relayCount); }
    if (p.decoys !== this._bottlesKey) { this._bottlesKey = p.decoys; e.bottles.innerHTML = bottlesHtml(p.decoys); e.bottles.setAttribute('aria-label', `Bottles ${p.decoys}`); e.bottles.dataset.bottles = String(p.decoys); }
    const pr = playing ? game.prompt() : null;
    e.prompt.textContent = pr ? pr.label : ''; e.prompt.style.visibility = pr ? 'visible' : 'hidden';
    if (playing && game.activeDialogue) { e.dialogue.style.display = 'flex'; e.speaker.textContent = game.activeDialogue.speaker; e.line.textContent = game.activeDialogue.line; }
    else e.dialogue.style.display = 'none';
    if (playing && game.message && this._msgKey !== game.message) { this._msgKey = game.message; this._msgAt = Date.now(); }
    const showMsg = playing && this._msgKey && Date.now() - this._msgAt <= 4500;
    if (!showMsg && this._msgKey) { if (game.message === this._msgKey) game.message = ''; this._msgKey = null; }
    e.message.textContent = showMsg ? this._msgKey : ''; e.message.style.display = showMsg ? 'block' : 'none';
    const deg = Math.round(((p.yaw * 180 / Math.PI) % 360 + 360) % 360);
    const c = compassData(game);
    const nearest = c.relays.filter((r) => !r.active).sort((a, b) => a.dist - b.dist)[0];
    const target = nearest ? `RELAY ${Math.round(nearest.dist)}m` : c.extraction.unlocked ? `GATE ${Math.round(c.extraction.dist)}m` : 'ALL RELAYS LIVE';
    e.compassLabel.textContent = `${['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8]} · ${deg}° · ${target}${c.hunterNear ? ' · AUDITOR NEAR' : ''}`;
    e.compass.classList.toggle('danger', !!c.hunterNear);
    // Finale extraction countdown banner under the compass.
    const gateSecs = game.extractionTimer;
    if (playing && game.extractionUnlocked && gateSecs !== null && gateSecs !== undefined) {
      e.gateCountdown.textContent = `GATE CLOSING · ${fmt(Math.max(0, Math.ceil(gateSecs)))}`;
      e.gateCountdown.style.display = 'block';
      e.gateCountdown.classList.toggle('urgent', gateSecs <= 15);
    } else e.gateCountdown.style.display = 'none';
    // Diegetic dread glow: pulse the viewport edge on the Auditor's side (< 40m).
    const hd = Math.hypot(game.hunter.x - p.x, game.hunter.z - p.z);
    const edgeEl = { L: $('edgeL'), R: $('edgeR') };
    if (hd < 40 && playing) {
      const side = bearingTo(game, game.hunter.x, game.hunter.z) < 0 ? 'L' : 'R';
      const pulse = (1 - hd / 40) * (0.55 + 0.35 * Math.sin(game.time * 6));
      edgeEl[side].style.opacity = pulse.toFixed(2); edgeEl[side === 'L' ? 'R' : 'L'].style.opacity = '0';
    } else { edgeEl.L.style.opacity = '0'; edgeEl.R.style.opacity = '0'; }
    const pipPos = (b) => Math.max(2, Math.min(98, 50 + b / 3.6));
    let pipHtml = '';
    for (const r of c.relays) if (!r.active) {
      if (Math.abs(r.bearingDeg) > 65) pipHtml += `<i class="pip edge" style="left:${r.bearingDeg < 0 ? 1 : 99}%" title="Relay ${r.id} · ${Math.round(r.dist)}m · behind">${r.bearingDeg < 0 ? '◀' : '▶'}</i>`;
      else pipHtml += `<i class="pip" style="left:${pipPos(r.bearingDeg)}%" title="Relay ${r.id} · ${Math.round(r.dist)}m"></i>`;
    }
    if (c.extraction.unlocked) pipHtml += `<i class="pip gate" style="left:${pipPos(c.extraction.bearingDeg)}%">GATE</i>`;
    e.pips.innerHTML = pipHtml;
    // Tuning ring/bar (center screen).
    const tun = game.tuning;
    if (playing && tun?.active) { e.tuning.style.visibility = 'visible'; e.tuningFill.style.width = `${Math.round(tun.progress * 100)}%`; e.tuningPct.textContent = `${Math.round(tun.progress * 100)}%`; e.tuning.classList.toggle('hot', (game.tuneLevel || 0) > 0.6); }
    else e.tuning.style.visibility = 'hidden';
    // Breath meter under BPM/stamina.
    const showBreath = playing && (p.holdingBreath || p.breath < 99 || p.breathExhausted);
    e.breathBar.style.display = showBreath ? 'block' : 'none';
    if (showBreath) { e.breathFill.style.width = `${Math.round(p.breath)}%`; e.breathLabel.textContent = p.breathExhausted ? 'GASP!' : p.holdingBreath ? 'BREATH · HOLDING' : 'BREATH'; e.breathBar.classList.toggle('holding', p.holdingBreath && !p.breathExhausted); e.breathBar.classList.toggle('exhausted', p.breathExhausted); }
    // Radio transcript banner.
    if (playing && game.radioTranscript && this._radioKey !== game.radioTranscript) { this._radioKey = game.radioTranscript; this._radioAt = Date.now(); }
    const showRadio = playing && this._radioKey && Date.now() - this._radioAt <= 6000;
    e.radio.textContent = showRadio ? `📻 ${this._radioKey}` : ''; e.radio.style.display = showRadio ? 'block' : 'none';
    // Hide HUD on title and end screens (clean audit report / typography only).
    e.hud.style.display = (game.state === 'title' || ended) ? 'none' : '';
    e.vignette.style.opacity = String(Math.min(1, 0.25 + p.dread * 0.65 + (p.holdingBreath ? 0.18 : 0)));
    e.title.style.display = game.state === 'title' ? 'flex' : 'none';
    e.end.style.display = ended ? 'flex' : 'none';
    if (ended) { this._lastGame = game;
      e.endTitle.textContent = game.state === 'captured' ? 'CAUGHT' : 'ESCAPED';
      e.endText.textContent = game.lastEvent === 'gate_sealed' ? 'The north gate sealed. The Audit claimed the block.' : game.state === 'captured' ? 'The Auditor writes your name in the ledger. The fog keeps the rest.' : 'The north gate sighs open. Behind you, the lamps go quiet — one by one.';
      e.audit.textContent = this.audit(game);
    }
    e.pause.style.display = game.state === 'paused' ? 'flex' : 'none';
    if (this.radar && (playing || game.state === 'paused')) this.radar.draw(game);
  }
}
