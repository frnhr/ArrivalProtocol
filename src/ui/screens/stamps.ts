import type { ComboId } from '../../sim/types';

// One passport stamp per combo: the thing you brag about. Inks stay clear of the four colours that carry meaning.

interface Stamp { name: string; glyph: string; ink: string }
const GREEN = '#58cf93', VIOLET = '#ab98ff', RUST = '#e58a5c', PINK = '#f08cc0', MOSS = '#b9d26a';

export const STAMPS: Record<ComboId, Stamp> = {
  return: { name: 'Return to sender', ink: GREEN, glyph: '<path d="M37 28a14 14 0 1 1-4-14"/><path d="M34 5v10H24"/><path d="M18 24h12M25 19l5 5-5 5"/>' },
  trojan: { name: 'Trojan', ink: RUST, glyph: '<path d="M14 36V24l10-14 5-1 9 10-3 4-8-2-1 5 6 10"/><path d="M14 36h6l1-7M10 41h28"/><path d="M24 15h.1"/>' },
  crossfire: { name: 'Crossfire', ink: PINK, glyph: '<path d="M9 13l28 22M39 13L11 35"/><path d="M30 35h8v-7M18 35h-8v-7"/>' },
  hijack: { name: 'Hijack', ink: VIOLET, glyph: '<circle cx="24" cy="24" r="15"/><circle cx="24" cy="24" r="4"/><path d="M24 28v11M20 23L9.5 21M28 23l10.5-2"/>' },
  blackhole: { name: 'Black hole', ink: VIOLET, glyph: '<circle cx="24" cy="24" r="8" fill="currentColor"/><path d="M14 20C4 24 4 31 16 31c14 0 26-7 25-13-1-4-6-3-10-2"/>' },
  ghostship: { name: 'Ghost ship', ink: MOSS, glyph: '<path d="M12 38V22a12 12 0 0 1 24 0v16l-4-4-4 4-4-4-4 4-4-4z"/><path d="M20 22h.1M28 22h.1"/>' },
  tablecloth: { name: 'Tablecloth', ink: PINK, glyph: '<path d="M8 22h22M12 22v16M26 22v16"/><path d="M14 16V9h8v7zM30 22c4 0 4 8 10 8M36 26l4 4-4 4"/>' },
  hotpotato: { name: 'Hot potato', ink: RUST, glyph: '<path d="M24 6c2 8 12 12 12 22a12 12 0 0 1-24 0c0-5 3-8 5-11 1 4 3 5 4 5 1-6 0-10 3-16z"/>' },
  defused: { name: 'Defused', ink: GREEN, glyph: '<circle cx="20" cy="29" r="11"/><path d="M27 20l4-4M35 12l4-4M30 9l8 8"/>' },
  lastsecond: { name: 'Last second', ink: MOSS, glyph: '<circle cx="24" cy="27" r="13"/><path d="M24 27V18M20 8h8M24 8v6M36 14l2 2"/>' },
  chain: { name: 'Chain reaction', ink: RUST, glyph: '<rect x="5" y="18" width="16" height="12" rx="6"/><rect x="27" y="18" width="16" height="12" rx="6"/><path d="M17 24h14"/>' },
  demolition: { name: 'Demolition', ink: RUST, glyph: '<path d="M24 6l4 10 10-5-5 10 10 4-10 4 5 10-10-5-4 10-4-10-10 5 5-10-10-4 10-4-5-10 10 5z"/>' },
  eviction: { name: 'Eviction', ink: GREEN, glyph: '<path d="M26 8H10v32h16"/><path d="M20 24h20M33 17l7 7-7 7"/>' },
  forkbomb: { name: 'Fork bomb', ink: VIOLET, glyph: '<path d="M24 40V26M24 26L12 16M24 26l12-10"/><circle cx="11" cy="12" r="4"/><circle cx="37" cy="12" r="4"/><circle cx="24" cy="11" r="4"/><path d="M24 26V15"/>' },
  regift: { name: 'Regift', ink: PINK, glyph: '<path d="M9 18h30v7H9zM12 25h24v14H12zM24 18v21"/><path d="M24 18c-10 0-10-10-4-9 3 0 4 5 4 9zM24 18c10 0 10-10 4-9-3 0-4 5-4 9z"/>' },
  pickpocket: { name: 'Pickpocket', ink: MOSS, glyph: '<path d="M9 22v10a8 8 0 0 0 8 8h14a8 8 0 0 0 8-8V22"/><path d="M9 22h7M32 22h7"/><path d="M18 28V7h8l5 5v16"/>' },
};
export const COMBO_IDS = Object.keys(STAMPS) as ComboId[];

/** `found` false draws the blank square of an album that is still missing this one. */
export function stampHtml(id: ComboId, found = true, times = 1): string {
  const s = STAMPS[id];
  if (!found) return '<span class="stamp blank"><i>?</i></span>';
  return `<span class="stamp" style="--ink-of:${s.ink}"><svg viewBox="0 0 48 48" aria-hidden="true">${s.glyph}</svg><b>${s.name}</b>${times > 1 ? `<em>x${times}</em>` : ''}</span>`;
}
