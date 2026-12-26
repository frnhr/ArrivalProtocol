import type { FileKind } from '../sim/types';

// The game's alphabet: one bold glyph per file, on a 24 grid, in one colour. Solid silhouettes with cut-outs (evenodd),
// no detail under 2 units, so each still reads at 16 px. They picture the machine you see on the hull.

const solid = (d: string): string => `<path fill="currentColor" fill-rule="evenodd" d="${d}"/>`;
const stroke = (d: string, width = 3): string =>
  `<path fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" d="${d}"/>`;
const disc = (x: number, y: number, r: number): string =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

const GLYPHS: Record<FileKind, string> = {
  // An old round-cornered monitor with a face: two eyes and a small smile.
  you: solid('M5 3h14a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3h-3l1 3H7l1-3H5a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z'
    + 'M7.5 7v4.5H10V7zM14 7v4.5h2.5V7zM7 13.5c1 3 9 3 10 0h-2.3c-1 1-4.4 1-5.4 0z'),
  // The app-store badge: a disc and an arrow pointing up.
  update: solid(`${disc(12, 12, 10.5)}M12 4.5L5.5 11.5H9.7V18.5h4.6V11.5H18.5z`),
  // A chamfered slab of armour with four bolts.
  plate: solid(`M6 2.5h12L21.5 6v12L18 21.5H6L2.5 18V6z${disc(7.2, 7.2, 1.5)}${disc(16.8, 7.2, 1.5)}${disc(7.2, 16.8, 1.5)}${disc(16.8, 16.8, 1.5)}`),
  // A rocket bell with its flame.
  engine: solid('M8 1.5h8v4H8zM9 7h6c.3 3.5 2 6 5 8H4c3-2 4.7-4.5 5-8zM7 16.5h10c-.5 3-2.5 4-5 7-2.5-3-4.5-4-5-7z'),
  // A turret: dome, base, and one long barrel.
  gun: solid('M11.2 8.7L20.3 2.3l2.2 3.1-8 5.7A7.5 7.5 0 0 1 17 16.5H2a7.5 7.5 0 0 1 9.2-7.8zM1 18.2h17v3.8H1z'),
  // Two long rails and the slug between them.
  rail: solid('M1.5 3h5v18h-5zM8 4.5h15v4H8zM8 15.5h15v4H8zM10 10.2h7l4 1.8-4 1.8h-7z'),
  // Two missiles standing in their rack.
  launcher: solid('M7 1c2.3 2.2 3 4.3 3 7v7.5H4V8c0-2.7.7-4.8 3-7zM17 1c2.3 2.2 3 4.3 3 7v7.5h-6V8c0-2.7.7-4.8 3-7zM1.5 17h21v5.5h-5V20h-3v2.5h-5V20h-3v2.5h-5z'),
  // A crane hook.
  hook: stroke('M12 8.5V12c0 1.5 5.5 1.8 5.5 5a5.5 4.7 0 0 1-11 .5', 3.4)
    + solid(`${disc(12, 5, 4)}${disc(12, 5, 1.4)}M3 18.5l3.2-5 4.3 4.2z`),
  // The cartoon bomb, fuse lit.
  bomb: solid(`${disc(10, 14.5, 8.5)}M5.5 14.5a4.5 4.5 0 0 1 4.5-4.5V8.3a6.2 6.2 0 0 0-6.2 6.2z`)
    + stroke('M15 8l1.8-2.2c1-1.2 2.2-1 3-.3', 2.6) + solid('M20.8 .5l.8 2.7 2.2 1.3-2.2 1.3-.8 2.7-1.3-2.2'),
  // A bubble: the dome over its emitter.
  shield: stroke('M2.7 16.5a9.3 11.5 0 0 1 18.6 0', 3) + stroke('M7.7 15.5a4.3 5.2 0 0 1 8.6 0', 2.4) + solid('M1 18.5h22V22H1z'),
  // An anvil.
  forge: solid('M7 5h15.5v3.5c-3 .2-5.5 1.5-6 4 .2 2 1 3 2.5 4V20.5H6V16.5c1.5-1 2.3-2 2.5-4C4.5 12.5 1.5 10 1 6.5h6z'),
  // A heavy core and everything falling toward it.
  mass: solid(`${disc(12, 12, 5)}M8.5 .8h7L12 5.8zM8.5 23.2h7L12 18.2zM.8 8.5v7L5.8 12zM23.2 8.5v7L18.2 12z`),
  clock: solid(`${disc(12, 12, 10.5)}M10.5 5v8l5 3.8 1.8-2.4-3.8-2.9V5z`),
  // One sheet and the sheet it came from.
  copy: solid('M8.5 7.5h13.5V23H8.5zM2 1h13.5v4.5h-3V4H5v9.5h1.5v3H2z'),
  // A folder page with a zipper down the middle.
  zip: solid('M4 1h16v22H4zM9.5 1v2.5H12V6h2.5V3.5H12V1zM9.5 6v2.5H12V11h2.5V8.5H12V6zM9.5 13h5v6.5h-5z'),
  // One line in, three out.
  fan: stroke('M3 12h15M6 12L16.5 5M6 12l10.5 7', 2.8) + solid('M17.5 8.2L23.5 12l-6 3.8zM13.5 2L20.7 1.7l-3.2 6.5zM13.5 22l7.2.300-3.2-6.5z'),
  link: stroke('M10 14a4.3 4.3 0 0 1 0-6l3.3-3.3a4.3 4.3 0 0 1 6 6L17.5 12.5M14 10a4.3 4.3 0 0 1 0 6l-3.3 3.3a4.3 4.3 0 0 1-6-6L6.5 11.5', 3.2),
  lock: solid(`M3.5 10.5h17V23h-17zM12 13.5a2 2 0 0 0-1.2 3.6V20h2.4v-2.9A2 2 0 0 0 12 13.5z`) + stroke('M7.2 10V7a4.8 4.8 0 0 1 9.6 0v3', 3.2),
  // A mask.
  proxy: solid('M1 6.5c4-1.5 7.5-1 11 1 3.5-2 7-2.5 11-1 .5 7-2 11.5-6 11.5-2.5 0-3.5-3-5-3s-2.5 3-5 3c-4 0-6.5-4.5-6-11.5z'
    + 'M4.7 11c1 2.5 3.3 3 5.3 1.5-1-2.3-3.3-2.8-5.3-1.5zM19.3 11c-1 2.5-3.3 3-5.3 1.5 1-2.3 3.3-2.8 5.3-1.5z'),
  // A bin.
  rm: solid('M8.5 1h7v2.5H22v3.7H2V3.5h6.5zM4 8.7h16L18.7 23H5.3zM8.3 11.5l.6 8.5h2l-.3-8.5zM13.4 11.5l-.3 8.5h2l.6-8.5z'),
  // A moon and a Z.
  sleep: solid('M11 2A10.3 10.3 0 1 0 21.5 15.5 9 9 0 0 1 11 2zM14.5 2H22v2.3L18 9h4v2.5h-8V9.2L18 4.5h-3.5z'),
  undo: stroke('M7 8h7.5a5.8 5.8 0 0 1 0 11.6H6', 3.6) + solid('M9.5 1.5v13L1 8z'),
};

/** Inline SVG for a file, 24x24, drawn with currentColor. Size it with CSS. */
export function icon(kind: FileKind): string {
  return `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">${GLYPHS[kind]}</svg>`;
}

/** Signs that are not files: the marks on tiles, the buttons and the weather. */
export const SIGNS = {
  flame: '<svg viewBox="0 0 12 12" aria-hidden="true"><path fill="currentColor" d="M6 0c.5 2.5 4 4 4 7.5A4 4 0 0 1 6 12a4 4 0 0 1-4-4.3C2 6 3 5 3.3 3.5 4.5 4 5 5 5 5.5 6 4 6.2 2 6 0z"/></svg>',
  skull: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M12 1.5c6 0 10 4 10 9.2 0 3.3-1.6 5.5-4 6.8V22h-3v-2.5h-1.5V22h-3v-2.5H9V22H6v-4.5c-2.4-1.3-4-3.5-4-6.8C2 5.5 6 1.5 12 1.5zM7.8 9a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2zM16.2 9a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2zM12 13.5l-1.5 3h3z"/></svg>',
  /** Into your folder: what your ship picks up in passing. */
  scoop: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M9.5 2h5v8H20l-8 8-8-8h5.5zM3 19.5h18V23H3z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M5 3h5v18H5zM14 3h5v18h-5z"/></svg>',
  sound: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M2 8.5h5L13 3v18l-6-5.5H2z"/><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M16.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>',
  muted: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M2 8.5h5L13 3v18l-6-5.5H2z"/><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M16.5 9l6 6M22.5 9l-6 6"/></svg>',
  sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="5" fill="currentColor"/><path stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M19.4 4.6l-2.1 2.1M6.7 17.3l-2.1 2.1"/></svg>',
  /** You stand in the shade: the sun, struck out. */
  shade: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="5" fill="currentColor"/><path stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3M3 3l18 18"/></svg>',
  heat: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 1c1 5 7 7 7 13.5A7 7 0 0 1 12 22a7 7 0 0 1-7-7.5C5 11 7 9.5 7.5 6.5 10 8 10.5 9.5 10.5 10.5 12 8 12.5 4.5 12 1z"/></svg>',
  forward: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M2 4l9 8-9 8zM12 4l9 8-9 8z"/></svg>',
  tick: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="currentColor"/><path d="M6.8 12.4l3.7 3.7 6.9-7.7" fill="none" stroke="#f4f8ff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
} as const;
