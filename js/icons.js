// Custom inline SVG icons — zero dependencies, no emoji.
// Counters are rendered as amber-on-dark geometry; touch icons are
// monochrome line icons (stroke="currentColor") so `.active` flips them
// automatically against the bright amber button fill.

const DIM = 'rgba(255, 207, 138, 0.35)';
const AMBER = '#ffb85c';
const GREEN = '#c8f0c8';

// Radio-tower / mast. `on` = bright filled beacon + glow; off = dim stroke.
export function relayIcon(on) {
  const stroke = on ? AMBER : DIM;
  const beacon = on
    ? `<circle cx="12" cy="4" r="2" fill="${AMBER}" stroke="${AMBER}"/>`
    : `<circle cx="12" cy="4" r="2" fill="none" stroke="${stroke}"/>`;
  return `<svg class="relay-icon${on ? ' on' : ''}" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${beacon}<path d="M12 6 6.5 21M12 6l5.5 15M9 14h6M7.8 18.2h8.4M12 6v15"/><path d="M8.6 10.4a4.6 4.6 0 0 1 6.8 0M10.4 8.2a2.6 2.6 0 0 1 3.2 0" opacity="${on ? '1' : '0.55'}"/></svg>`;
}

// Compact ~13px variants for the radar target badge (same geometry as above).
export function relayIconSmall() {
  return `<svg class="relay-icon-sm" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="${AMBER}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="4" r="2" fill="${AMBER}" stroke="${AMBER}"/><path d="M12 6 6.5 21M12 6l5.5 15M9 14h6M7.8 18.2h8.4M12 6v15"/><path d="M8.6 10.4a4.6 4.6 0 0 1 6.8 0M10.4 8.2a2.6 2.6 0 0 1 3.2 0"/></svg>`;
}

export function gateIconSmall() {
  return `<svg class="gate-icon-sm" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="${GREEN}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 21V4M20 21V4M4 4h16"/><path d="M4 4l6 17M20 4l-6 17" opacity="0.85"/><path d="M7.5 21h9" opacity="0.6"/></svg>`;
}

// Open gate: two posts, top beam, panels swung outward. Pale green.
export function gateIcon() {
  return `<svg class="gate-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="${GREEN}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 21V4M20 21V4M4 4h16"/><path d="M4 4l6 17M20 4l-6 17" opacity="0.85"/><path d="M7.5 21h9" opacity="0.6"/></svg>`;
}

// Narrow-neck glass bottle. `lit` = solid amber + glow; spent = dim outline.
export function bottleIcon(lit) {
  const stroke = lit ? AMBER : DIM;
  const fill = lit ? AMBER : 'none';
  return `<svg class="bottle-icon${lit ? ' lit' : ''}" width="17" height="18" viewBox="0 0 24 24" fill="${fill}" stroke="${stroke}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 2.5h4M10 2.5v4.2c0 1.4 1 2.1 1.8 2.9.7.8 1.2 1.8 1.2 3v8.2c0 .9-.7 1.7-1.6 1.7h-3.8c-.9 0-1.6-.8-1.6-1.7v-8.2c0-1.2.5-2.2 1.2-3 .8-.8 1.8-1.5 1.8-2.9V2.5Z"/><path d="M9.4 12.4h5.2" opacity="${lit ? '0' : '0.7'}"/></svg>`;
}

// Speaker: unmuted = 2 soundwave arcs; muted = dimmed speaker + slash.
export function speakerIcon(muted) {
  const stroke = muted ? DIM : AMBER;
  const waves = muted
    ? `<path d="M16 9.5l5 5M21 9.5l-5 5"/>`
    : `<path d="M15.5 9.2a4 4 0 0 1 0 5.6M18.2 7a7.2 7.2 0 0 1 0 10"/>`;
  return `<svg class="speaker-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z" fill="${muted ? 'none' : AMBER}" fill-opacity="${muted ? '0' : '0.85'}"/>${waves}</svg>`;
}

// Pulsing heart; beat rate is driven by CSS --pulse-dur set on #bpm.
export function heartIcon() {
  return `<svg class="heart-icon" width="20" height="20" viewBox="0 0 24 24" fill="#ff6a4d" stroke="#ff8a70" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20.2 4.6 12.9a4.6 4.6 0 0 1 0-6.5 4.55 4.55 0 0 1 6.4 0l1 1 1-1a4.55 4.55 0 0 1 6.4 0 4.6 4.6 0 0 1 0 6.5Z"/></svg>`;
}

// 3-level soundwave: `level` 0..3 arcs lit. `hidden` adds a dim eye-off glyph.
export function noiseIcon(level, hidden) {
  const arcs = [
    `<path d="M9.5 9.2a4.3 4.3 0 0 1 0 5.6" opacity="${level >= 1 ? '1' : '0.25'}"/>`,
    `<path d="M12.2 7a7 7 0 0 1 0 10" opacity="${level >= 2 ? '1' : '0.25'}"/>`,
    `<path d="M14.9 4.8a9.7 9.7 0 0 1 0 14.4" opacity="${level >= 3 ? '1' : '0.25'}"/>`,
  ].join('');
  const eyeOff = hidden
    ? `<path d="M4 4l16 16M10.6 5.4A9.5 9.5 0 0 1 12 5.2c4.2 0 7.4 2.3 9 5.2-.4.9-1 1.8-1.8 2.6M6.2 7.2C4.6 8.5 3.7 9.9 3 10.4c1.6 2.9 4.8 5.2 9 5.2 1.4 0 2.7-.3 3.8-.8" opacity="0.85"/>`
    : '';
  return `<svg class="noise-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z" fill="currentColor" fill-opacity="0.85"/>${arcs}${eyeOff}</svg>`;
}

// Breath/airflow: 3 clean horizontal wind waves.
export function breathIcon() {
  return `<svg class="breath-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h10.5a2.5 2.5 0 1 0-2.5-2.5M3 12h14.5a2.5 2.5 0 1 1-2.5 2.5M3 16h8.5a2.5 2.5 0 1 1-2.5 2.5"/></svg>`;
}

export function relaysHtml(active, unlocked) {
  let html = '';
  for (let i = 0; i < 3; i++) html += relayIcon(i < active);
  if (unlocked) html += gateIcon();
  return html;
}

export function bottlesHtml(count) {
  const slots = Math.max(3, count);
  let html = '';
  for (let i = 0; i < slots; i++) html += bottleIcon(i < count);
  return html;
}
