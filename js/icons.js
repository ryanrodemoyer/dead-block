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
