import type { FileKind } from '../sim/types';
/** Inline SVG for a file, 24x24, drawn with currentColor. STUB: owned by the battle UI track. */
export function icon(kind: FileKind): string {
  return `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><text x="12" y="16" text-anchor="middle" font-size="10" fill="currentColor">${kind.slice(0, 2)}</text></svg>`;
}
