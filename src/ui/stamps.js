// Eki-stamp style badges (original designs): one per stop, ink colour by kind, little pictogram.
import { esc } from './ui.js';

const INK = { food: '#c8102e', sight: '#2b3a8f', shop: '#1f7a4a', night: '#5a2a8f', lights: '#b8860b', onsen: '#0f6f8f', stay: '#6b4a2b', transit: '#15121a', event: '#c8102e', arrive: '#2b3a8f' };
const ICONS = {
  food: '<path d="M30 52 h40 q0 18 -20 18 q-20 0 -20 -18z" /><path d="M38 44 l28 -14 M42 46 l28 -12" stroke-width="3"/>',
  sight: '<path d="M26 34 h48 M30 40 h40" stroke-width="5"/><path d="M36 40 v32 M64 40 v32" stroke-width="5"/>',
  shop: '<path d="M32 42 h36 l-4 28 h-28z"/><path d="M40 42 q0 -12 10 -12 q10 0 10 12" fill="none" stroke-width="3"/>',
  night: '<path d="M60 30 a20 20 0 1 0 8 34 a16 16 0 1 1 -8 -34z"/><circle cx="34" cy="34" r="2"/><circle cx="72" cy="56" r="2"/>',
  lights: '<path d="M50 26 l6 14 15 1 -12 9 4 15 -13 -8 -13 8 4 -15 -12 -9 15 -1z"/>',
  onsen: '<path d="M32 60 q18 12 36 0" fill="none" stroke-width="4"/><path d="M40 52 q-6 -8 0 -14 q6 -6 0 -12 M50 52 q-6 -8 0 -14 q6 -6 0 -12 M60 52 q-6 -8 0 -14 q6 -6 0 -12" fill="none" stroke-width="3"/>',
  stay: '<path d="M30 50 l20 -18 20 18 v20 h-40z"/><rect x="44" y="56" width="12" height="14" fill="#fff"/>',
  transit: '<rect x="34" y="30" width="32" height="34" rx="8"/><rect x="39" y="36" width="22" height="10" fill="#fff"/><path d="M38 70 l-4 6 M62 70 l4 6" stroke-width="3"/>',
  event: '<ellipse cx="50" cy="52" rx="14" ry="18"/><path d="M42 34 h16 M42 70 h16" stroke-width="4"/>',
  arrive: '<path d="M26 54 l48 -22 -8 10 -18 10 4 16 -6 2 -6 -14 -12 4z"/>',
};
export function stampSVG(stop, day) {
  const ink = INK[stop.kind] ?? '#c8102e';
  const id = 'r' + stop.id.replace(/[^a-z0-9]/gi, '');
  const name = (stop.ja ?? stop.name).replace(/\s+/g, ' ').slice(0, 14);
  const fs = name.length > 10 ? 9 : name.length > 7 ? 11 : 13;
  const shape = (stop.id.charCodeAt(stop.id.length - 1) % 3);
  const frame = shape === 0 ? '<circle cx="50" cy="50" r="45" fill="none" stroke-width="4"/><circle cx="50" cy="50" r="39" fill="none" stroke-width="1.5"/>'
    : shape === 1 ? '<rect x="6" y="6" width="88" height="88" rx="18" fill="none" stroke-width="4"/><rect x="12" y="12" width="76" height="76" rx="13" fill="none" stroke-width="1.5"/>'
    : '<path d="M50 4 L92 28 L92 72 L50 96 L8 72 L8 28z" fill="none" stroke-width="4"/>';
  return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Stamp: ${esc(stop.name)}">
    <defs><filter id="${id}"><feTurbulence type="fractalNoise" baseFrequency="1.3" numOctaves="2" seed="${stop.id.length}"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.2 1.6"/><feComposite in="SourceGraphic" operator="in"/></filter></defs>
    <g filter="url(#${id})" stroke="${ink}" fill="${ink}" stroke-linecap="round" stroke-linejoin="round" transform="rotate(${(stop.id.length * 7) % 14 - 7} 50 50)" opacity=".92">
      ${frame}
      <g transform="translate(0,-6) scale(.9) translate(5.5,5.5)">${ICONS[stop.kind] ?? ICONS.sight}</g>
      <text x="50" y="82" text-anchor="middle" font-size="${fs}" font-weight="900" font-family="Zen Maru Gothic, Hiragino Sans, sans-serif" stroke="none">${esc(name)}</text>
      <text x="50" y="20" text-anchor="middle" font-size="7" font-weight="900" font-family="Dela Gothic One, sans-serif" stroke="none">2026.12.${esc(day.date.slice(8))}</text>
    </g></svg>`;
}
