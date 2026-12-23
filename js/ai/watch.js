// "Watch the AI" mode: a trained network presses the keys while you look on.
import { observe, Policy, toInput, HEADS } from './brain.js';
const BRAINS = { final: 'Trained', untrained: 'Untrained' };
const DECISION = 0.1; // seconds: the network chooses keys ten times a second
// Panel rows: label, output head, option within that head.
const ROWS = [['Forward', 0, 1], ['Back', 0, 2], ['Strafe left', 1, 1], ['Strafe right', 1, 2], ['Turn left', 2, 1], ['Turn right', 2, 2],
  ['Sprint', 3, 1], ['Crouch', 4, 1], ['Hold breath', 5, 1], ['Tune relay', 6, 1], ['Throw bottle', 7, 1]];
const OFFSET = HEADS.map((_, i) => HEADS.slice(0, i).reduce((a, b) => a + b, 0));

export async function createWatcher(getGame) {
  const cache = {};
  const load = async (name) => {
    if (!cache[name]) {
      const res = await fetch(new URL(`../../assets/ai/${name}.bin`, import.meta.url));
      if (!res.ok) throw new Error(`AI weights: HTTP ${res.status}`);
      cache[name] = new Policy(await res.arrayBuffer());
    }
    return cache[name];
  };
  let policy = await load('final'), on = false, wait = 0, action = null, prev = null, run = null, lastTime = Infinity;

  const el = document.createElement('section');
  el.id = 'aiPanel'; el.setAttribute('aria-label', 'AI player');
  el.innerHTML = `<div class="ai-controls"><select aria-label="Which AI is playing">${Object.entries(BRAINS).map(([k, v]) => `<option value="${k}">${v} AI</option>`).join('')}</select><button type="button"></button></div>
<div class="ai-live"><canvas width="300" height="200" role="img" aria-label="Distances the AI senses around it"></canvas><div class="ai-rows">${ROWS.map(([n]) => `<div class="ai-row"><span>${n}</span><i><b></b></i></div>`).join('')}</div></div>
<div class="ai-keys"></div>`;
  document.body.append(el);
  const select = el.querySelector('select'), button = el.querySelector('button'), ctx = el.querySelector('canvas').getContext('2d');
  const rows = [...el.querySelectorAll('.ai-row')], bars = rows.map((r) => r.querySelector('b')), keys = el.querySelector('.ai-keys');

  const setOn = (v) => {
    on = v; wait = 0; run = null;
    button.textContent = on ? 'Take the controls' : 'Let the AI play';
    document.body.classList.toggle('ai-on', on);
    const g = getGame(); // leave no key held down when the controls change hands
    g.setCrouch(false); g.setFlashlight(false); g.setTuning(false); g.setHoldBreath(false);
    if (on) document.exitPointerLock?.();
  };
  button.addEventListener('click', () => { setOn(!on); button.blur(); });
  select.addEventListener('change', async () => {
    const want = select.value; select.blur();
    try { const p = await load(want); if (select.value === want) policy = p; }
    catch (e) { console.warn(e); select.value = Object.keys(BRAINS).find((k) => cache[k] === policy); }
  });

  const paint = (obs) => {
    const y = policy.acts[2], held = [];
    ROWS.forEach(([name, h, k], i) => {
      let sum = 0; for (let j = 0; j < HEADS[h]; j++) sum += Math.exp(y[OFFSET[h] + j]);
      bars[i].style.width = `${(100 * Math.exp(y[OFFSET[h] + k])) / sum}%`;
      const pressed = action[h] === k; rows[i].classList.toggle('held', pressed); if (pressed) held.push(name.toLowerCase());
    });
    keys.textContent = `AI keys: ${held.join(', ') || 'none'}`;
    ctx.clearRect(0, 0, 300, 200); ctx.strokeStyle = '#ffb85c'; ctx.lineWidth = 2; ctx.beginPath();
    for (let i = 0; i < 24; i++) { const a = (i * Math.PI) / 12, d = obs[i] * 92; ctx.moveTo(150, 100); ctx.lineTo(150 + Math.sin(a) * d, 100 - Math.cos(a) * d); }
    ctx.stroke();
    if (obs[64]) { // the Auditor, when the radar shows it
      const d = Math.min(92, obs[67] * 45 / 30 * 92);
      ctx.fillStyle = '#ff4a3a'; ctx.beginPath(); ctx.arc(150 + obs[65] * d, 100 - obs[66] * d, 9, 0, Math.PI * 2); ctx.fill();
    }
  };

  return {
    get on() { return on; },
    start() { setOn(true); },
    // Called once per frame in place of the keyboard; returns the keys to hold.
    input(game, dt) {
      const p = game.player;
      if (game !== run || game.time < lastTime) { run = game; prev = { x: p.x, z: p.z }; wait = 0; }
      lastTime = game.time; game.aiAssisted = true;
      if ((wait -= dt) <= 1e-9) {
        wait = Math.max(0, wait + DECISION);
        const obs = observe(game, prev);
        action = policy.act(obs, Math.random); prev = { x: p.x, z: p.z };
        if (action[7]) game.throwDecoy();
        paint(obs);
      }
      return toInput(action);
    },
    update(game) {
      el.classList.toggle('idle', game.state !== 'playing' || !on);
      el.classList.toggle('shown', game.state !== 'title');
    },
  };
}
