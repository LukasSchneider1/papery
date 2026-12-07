// Drawings for the library: notebook and quick-note symbols, folders, paper previews. Ported from the mockups.
import { COVERS, PAPER_COLORS } from './libmodel.js';
import { esc } from './ui.js';

let uid = 0;
const INK = { white: '#1E2125', cream: '#2A2620', dark: '#ECEDEA' };

// Cover images are assets of the library document; everything else is a palette name.
const localCovers = new Map(); // cover pictures still only on this device (picked offline): name -> object URL
export const keepCover = (name, url) => localCovers.set(name, url);
export const coverImage = cover => (cover?.startsWith('img:') ? localCovers.get(cover.slice(4)) || `api/docs/library/assets/${encodeURIComponent(cover.slice(4))}` : null);

function labelPattern(paper, x, y, w, h, c) {
  let d = '';
  if (paper === 'lined') for (let yy = y + 9; yy < y + h - 3; yy += 6) d += `M${x + 5} ${yy}H${x + w - 5}`;
  if (paper === 'squared') { for (let yy = y + 5; yy < y + h; yy += 5) d += `M${x} ${yy}H${x + w}`; for (let xx = x + 5; xx < x + w; xx += 5) d += `M${xx} ${y}V${y + h}`; }
  if (paper === 'dotted') { let o = ''; for (let yy = y + 5; yy < y + h; yy += 5) for (let xx = x + 5; xx < x + w; xx += 5) o += `<circle cx="${xx}" cy="${yy}" r=".75" fill="${c}"/>`; return o; }
  return d ? `<path d="${d}" stroke="${c}" stroke-width=".8"/>` : '';
}

export function symbol(d) {
  const img = d.coverUrl || coverImage(d.cover); // coverUrl: a picked image not uploaded yet
  const c = COVERS[d.cover] || COVERS.graphite;
  if (d.kind === 'note') {
    const pc = PAPER_COLORS[d.color] || PAPER_COLORS.white;
    return `<svg viewBox="0 0 120 160" aria-hidden="true"><g transform="rotate(-3 60 80)">
      <path d="M14 12h90a5 5 0 0 1 5 5v105l-28 28H14a5 5 0 0 1-5-5V17a5 5 0 0 1 5-5z" fill="${pc.bg}"/>
      ${labelPattern(d.paper, 9, 22, 100, 110, pc.rule)}
      <path d="M22 40c4-6 7-6 8 0s4 6 7 0 5-5 7 0 4 5 7 0" fill="none" stroke="${COVERS.fjord}" stroke-width="2.2" stroke-linecap="round"/>
      <path d="M22 58c6-3 12 1 18-1s10-2 16 0" fill="none" stroke="${INK[d.color] || INK.white}" stroke-width="1.6" stroke-linecap="round" opacity=".5"/>
      <path d="M109 122H86a5 5 0 0 0-5 5v23z" fill="${c}"/></g></svg>`;
  }
  const clip = `cv${++uid}`;
  const photo = img ? `<clipPath id="${clip}"><rect x="4" y="3" width="106" height="152" rx="8"/></clipPath><image href="${esc(img)}" x="4" y="3" width="106" height="152" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clip})"/>` : '';
  return `<svg viewBox="0 0 120 160" aria-hidden="true">
    <rect x="12" y="7" width="102" height="150" rx="7" fill="#F2F2EE"/><path d="M110 12v140" stroke="#D9DBD5" stroke-width="1.2"/>
    <rect x="4" y="3" width="106" height="152" rx="8" fill="${c}"/>${photo}
    <path d="M12 3h8v152h-8a8 8 0 0 1-8-8V11a8 8 0 0 1 8-8z" fill="#000" opacity=".16"/><path d="M20 3v152" stroke="#fff" stroke-opacity=".18"/>
    <rect x="90" y="3" width="5" height="152" fill="#000" opacity=".2"/>
    ${photo ? '' : `<rect x="34" y="40" width="46" height="31" rx="4" fill="#FFFFFF" opacity=".94"/>${labelPattern(d.paper, 34, 40, 46, 31, '#B8C4CF')}`}
  </svg>`;
}

export const folderSVG = () => `<svg class="f" viewBox="0 0 40 32" aria-hidden="true"><path d="M2 6a4 4 0 0 1 4-4h8.5a3 3 0 0 1 2.2 1l2.6 3H34a4 4 0 0 1 4 4v16a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4z" fill="var(--folder)"/><rect x="7" y="6.5" width="26" height="12" rx="2" fill="var(--surface)" opacity=".85"/><path d="M2 13a4 4 0 0 1 4-4h28a4 4 0 0 1 4 4v13a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4z" fill="var(--folder-2)"/></svg>`;

// A blank page with its paper pattern, in page millimetres.
export function pageSVG({ w = 210, h = 297, paper = 'lined', color = 'white' } = {}) {
  // Sizes come from stored data: numbers only, within paper limits, before they go into markup.
  w = Math.min(2000, Math.max(10, +w || 210)); h = Math.min(2000, Math.max(10, +h || 297));
  const pc = PAPER_COLORS[color] || PAPER_COLORS.white;
  let pat = '';
  if (paper === 'lined') { let d = ''; for (let y = 28; y < h - 8; y += 7) d += `M0 ${y}H${w}`; pat = `<path d="${d}" stroke="${pc.rule}" stroke-width=".25"/>`; }
  if (paper === 'squared') { let d = ''; for (let y = 5; y < h; y += 5) d += `M0 ${y}H${w}`; for (let x = 5; x < w; x += 5) d += `M${x} 0V${h}`; pat = `<path d="${d}" stroke="${pc.rule}" stroke-width=".18" opacity=".85"/>`; }
  if (paper === 'dotted') { const id = `dots${++uid}`; pat = `<defs><pattern id="${id}" width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="2.5" cy="2.5" r=".38" fill="${pc.rule}"/></pattern></defs><rect width="${w}" height="${h}" fill="url(#${id})"/>`; }
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><rect width="${w}" height="${h}" fill="${pc.bg}"/>${pat}</svg>`;
}

// Line illustrations for empty states, in the app's own style.
export const ILLO = {
  desk: `<svg class="illo" viewBox="0 0 200 150" fill="none" stroke="var(--text-3)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="52" y="24" width="78" height="104" rx="4" fill="var(--surface)" transform="rotate(-7 91 76)"/><rect x="66" y="20" width="78" height="104" rx="4" fill="var(--surface)"/><path d="M78 46h52M78 58h52M78 70h36" stroke="var(--line-2)"/><path d="M80 92c5-8 9-8 11 0s7 8 11 0 8-7 11 0" stroke="var(--accent-line)" stroke-width="2.4"/><path d="m150 112 22-58 8 3-22 58-9 5z" fill="var(--surface)"/><path d="m172 54 3-7 7 3-2 6"/></svg>`,
  folder: `<svg class="illo" viewBox="0 0 200 150" fill="none" stroke="var(--text-3)" stroke-width="1.6" stroke-linejoin="round"><path d="M40 40a8 8 0 0 1 8-8h30l10 11h64a8 8 0 0 1 8 8v66a8 8 0 0 1-8 8H48a8 8 0 0 1-8-8z" fill="var(--folder)" stroke="none"/><path d="M40 60a8 8 0 0 1 8-8h104a8 8 0 0 1 8 8v57a8 8 0 0 1-8 8H48a8 8 0 0 1-8-8z" fill="var(--folder-2)" stroke="none"/><path d="M86 88h28M100 74v28" stroke="var(--text-3)" stroke-width="2" stroke-linecap="round"/></svg>`,
  search: `<svg class="illo" viewBox="0 0 200 150" fill="none" stroke="var(--text-3)" stroke-width="1.8" stroke-linecap="round"><circle cx="90" cy="68" r="34" fill="var(--surface)"/><path d="m115 93 30 30" stroke-width="5"/><path d="M74 68c4-7 8-7 10 0s7 7 10 0 7-6 10 0" stroke="var(--line-2)" stroke-width="2.4"/></svg>`,
  star: `<svg class="illo" viewBox="0 0 200 150" fill="none" stroke="var(--text-3)" stroke-width="1.6" stroke-linejoin="round"><rect x="62" y="22" width="76" height="104" rx="6" fill="var(--surface)"/><path d="m100 50 9 18 20 3-14 14 3 20-18-9-18 9 3-20-14-14 20-3z" fill="var(--accent)" stroke="var(--accent-line)"/></svg>`,
  clock: `<svg class="illo" viewBox="0 0 200 150" fill="none" stroke="var(--text-3)" stroke-width="1.8" stroke-linecap="round"><circle cx="100" cy="75" r="46" fill="var(--surface)"/><path d="M100 48v27l18 11"/></svg>`,
  trash: `<svg class="illo" viewBox="0 0 200 150" fill="none" stroke="var(--text-3)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M64 40h72M88 40v-8a4 4 0 0 1 4-4h16a4 4 0 0 1 4 4v8M70 40l5 78a8 8 0 0 0 8 7h34a8 8 0 0 0 8-7l5-78z" fill="var(--surface)"/><path d="m88 82 8 8 18-18" stroke="var(--ok)" stroke-width="2.4"/></svg>`,
};
