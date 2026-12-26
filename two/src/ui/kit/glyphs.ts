import type { FileKind, Order } from '../../sim/types';

// Drawn like the symbols on a technical sheet, on a 14 px grid.
const PATHS: Record<FileKind | Order, string> = {
  light: '<circle cx="7" cy="7" r="5"/><path d="M3.5 3.5l7 7M10.5 3.5l-7 7"/>',
  air: '<path d="M1.5 4.5h7M1.5 7.5h11M1.5 10.5h7M10.5 5.5l2 2-2 2"/>',
  motor: '<circle cx="7" cy="7" r="3.5"/><path d="M.5 7h3M10.5 7h3M7 3.5v-3M7 13.5v-3M7 6v2"/>',
  eye: '<path d="M1.5 3.5h7v7h-7zM8.5 6l4-2.5v7L8.5 8"/><circle cx="5" cy="7" r="1.5"/>',
  lock: '<path d="M2.5 6.5h9v6h-9zM4.5 6.5v-3h5v3M7 8.5v2"/>',
  guest: '<path d="M1.5 1.5h7v7h-7zM5.5 5.5h7v7h-7z"/>',
  dock: '<path d="M11.5 1.5v11M8.5 1.5h3M8.5 12.5h3M1 7h7.5M6 4.5L8.500 7 6 9.500"/>',
  burn: '<path d="M4 1.500h6v3L12 9H2l2-4.500zM4 11v2M7 11v2.500M10 11v2"/>',
};
export const glyph = (kind: FileKind | Order): string => `<svg class="k-glyph" viewBox="0 0 14 14" aria-hidden="true">${PATHS[kind]}</svg>`;

export const FILE_KINDS: readonly FileKind[] = ['light', 'air', 'motor', 'eye', 'lock', 'guest'];
