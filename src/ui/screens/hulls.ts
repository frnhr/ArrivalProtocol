import type { HullKind } from '../../sim/types';

// Hull silhouettes, nose to the right, in a 220 x 100 box. Three flat tones as if the sun stood above: `lit`, `mid`,
// `low`, then an accent and the windows. They only need to be told apart at 60 px, so shape does the work, not detail.

type Role = 'lit' | 'mid' | 'low' | 'trim' | 'hole' | 'fire';
interface Drawing { shapes: [Role, string][]; windows: [x: number, y: number][]; box: [x: number, y: number, w: number, h: number] }

const row = (x: number, y: number, n: number, step = 9): [number, number][] => Array.from({ length: n }, (_, i) => [x + i * step, y]);
const box = (x: number, y: number, w: number, h: number): string => `M${x} ${y}h${w}v${h}h${-w}z`;
const disc = (x: number, y: number, r: number): string => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

const DRAWINGS: Record<HullKind, Drawing> = {
  tug: {
    box: [2, 8, 196, 78],
    shapes: [
      ['fire', 'M20 42L2 46v14l18 4z'], ['low', 'M18 34h26v38H18z'], ['mid', 'M36 28h92l34 10 32 14-8 16-44 10H46l-10-8z'],
      ['lit', 'M36 28h92l34 10 32 14H36z'], ['mid', 'M78 28l8-18h40l16 22-6 4H78z'], ['lit', 'M78 28l8-18h40l8 11H84z'],
      ['trim', 'M56 28h16v50H56z'], ['low', 'M150 58h40l-6 12-34 6z'], ['low', 'M84 76h46v8H84z'],
    ],
    windows: [...row(92, 14, 4), ...row(84, 58, 6)],
  },
  lancer: {
    box: [0, 8, 218, 84],
    shapes: [
      ['fire', 'M18 42L0 46v8l18 4z'], ['low', 'M40 40L18 8h30l40 28z'], ['low', 'M40 60L18 92h30l40-28z'],
      ['mid', 'M16 38l54-10 62 6 84 16-84 16-62 6-54-10z'], ['lit', 'M16 38l54-10 62 6 84 16H16z'],
      ['trim', 'M108 32l14 1v34l-14 1z'], ['low', 'M148 47h70l-26 6h-44z'], ['mid', 'M44 34l10-12h26l14 10z'],
    ],
    windows: [...row(56, 26, 3), ...row(40, 56, 6)],
  },
  barge: {
    box: [2, 14, 206, 72],
    shapes: [
      ['fire', 'M16 48L2 52v10l14 4z'], ['low', 'M14 40h18v32H14z'],
      ['lit', box(44, 16, 34, 26)], ['mid', box(82, 16, 34, 26)], ['lit', box(120, 16, 34, 26)],
      ['low', 'M44 24h34v3H44zM44 32h34v3H44zM120 24h34v3h-34zM120 32h34v3h-34z'], ['trim', box(82, 25, 34, 8)],
      ['mid', 'M28 42h148l30 12-4 16-24 12H36l-8-8z'], ['lit', 'M28 42h148l30 12H28z'], ['low', 'M168 60h36l-3 10-23 12h-10z'],
      ['lit', 'M160 42V26h16l8 16z'],
    ],
    windows: [...row(164, 30, 1), ...row(44, 62, 13)],
  },
  needle: {
    box: [2, 14, 216, 72],
    shapes: [
      ['fire', 'M22 45L2 48v4l20 3z'], ['low', 'M58 14h12l12 28H50z'], ['low', 'M58 86h12l12-28H50z'],
      ['mid', 'M20 42l30-6 70 2 98 12-98 12-70 2-30-6z'], ['lit', 'M20 42l30-6 70 2 98 12H20z'],
      ['trim', 'M126 39l10 1v20l-10 1z'], ['mid', 'M92 24h30v8H92zM92 68h30v8H92z'], ['low', 'M100 32h6v36h-6z'],
    ],
    windows: [...row(56, 54, 4)],
  },
  liner: {
    box: [0, 10, 216, 80],
    shapes: [
      ['fire', 'M18 44L0 47v8l18 4z'], ['low', 'M28 32L16 10h24l24 18z'],
      ['mid', 'M14 50C20 30 58 22 118 24c54 2 86 14 96 27-12 16-44 28-104 28C52 79 18 70 14 50z'],
      ['lit', 'M14 50C20 30 58 22 118 24c54 2 86 14 96 27z'], ['trim', 'M18 60c30 6 150 8 180 0l-12 7c-40 7-120 7-156 0z'],
      ['mid', 'M92 24l8-10h40l12 12z'], ['low', 'M90 79h48l-8 11H98z'],
    ],
    windows: [...row(104, 17, 4), ...row(48, 36, 13), ...row(36, 47, 17)],
  },
  warden: {
    box: [2, 6, 192, 88],
    shapes: [
      ['fire', 'M16 44L2 48v8l14 4z'], ['low', 'M14 36h24v30H14z'], ['mid', 'M32 32h84l30-6v50l-30-6H32z'], ['lit', 'M32 32h84l30-6v24H32z'],
      ['low', 'M128 26l20-12v76l-20-12z'], ['mid', 'M146 8l22-2c30 26 30 62 0 88l-22-2z'], ['lit', 'M146 8l22-2c15 13 22 28 22 44h-44z'],
      ['trim', 'M160 7l8-1c30 26 30 62 0 88l-8-1c26-26 26-60 0-86z'], ['mid', 'M54 32l6-14h28l10 14z'],
    ],
    windows: [...row(64, 23, 3), ...row(44, 57, 8)],
  },
  carrier: {
    box: [0, 2, 218, 92],
    shapes: [
      ['fire', 'M12 34L0 37v7l12 3zM12 58L0 61v7l12 3z'], ['low', 'M10 28h22v50H10z'],
      ['mid', 'M24 24h136l38 10 18 16v12l-18 16-38 10H40L24 78z'], ['lit', 'M24 24h136l38 10 18 16H24z'],
      ['hole', 'M60 60h30v18H60zM98 60h30v18H98zM136 60h30v18h-30z'], ['trim', 'M60 56h106v4H60z'],
      ['mid', 'M66 24V10h20V2h12v8h30l12 14z'], ['lit', 'M66 14v-4h20V2h12v8h30l4 5z'], ['low', 'M176 58h38l-16 18-22 6z'],
    ],
    windows: [...row(74, 17, 6), ...row(38, 32, 14), ...row(38, 41, 17)],
  },
  foundry: {
    box: [0, 2, 218, 94],
    shapes: [
      ['fire', 'M12 40L0 44v10l12 4z'], ['low', 'M10 32h20v36H10z'], ['low', 'M44 30V8h14v22zM66 30V2h14v28zM88 30V8h14v22z'],
      ['fire', 'M46 8h10V4H46zM68 2h10v-2H68zM90 8h10V4H90z'], ['mid', 'M24 30h92v42l-16 12H40L24 72z'], ['lit', 'M24 30h92v18H24z'],
      ['mid', disc(144, 52, 42)], ['lit', 'M102 52a42 42 0 0 1 84 0z'], ['hole', disc(144, 52, 25)], ['trim', 'M144 34a18 18 0 1 0 0.1 0zm0 8a10 10 0 1 1-.1 0z'],
      ['mid', 'M180 40h22l16 8v8l-16 8h-22z'], ['lit', 'M180 40h22l16 8v4h-38z'],
    ],
    windows: [...row(34, 38, 8), ...row(34, 58, 7), ...row(34, 68, 7)],
  },
  server: {
    box: [0, 2, 218, 96],
    shapes: [
      ['fire', 'M12 26L0 29v6l12 3zM12 46L0 49v6l12 3zM12 66L0 69v6l12 3z'], ['low', 'M10 18h16v66H10z'],
      ['mid', 'M22 10h44v82H22zM72 4h44v92H72zM122 10h44v80h-44z'], ['lit', 'M22 10h44v16H22zM72 4h44v18H72zM122 10h44v16h-44z'],
      ['low', 'M22 42h44v3H22zM22 58h44v3H22zM22 74h44v3H22zM72 38h44v3H72zM72 54h44v3H72zM72 70h44v3H72zM122 42h44v3h-44zM122 58h44v3h-44zM122 74h44v3h-44z'],
      ['trim', 'M27 48h12v4H27zM77 44h12v4H77zM77 76h12v4H77zM127 64h12v4h-12z'], ['low', 'M66 40h6v24h-6zM116 40h6v24h-6z'],
      ['mid', 'M166 30h20l32 16v10l-32 16h-20z'], ['lit', 'M166 30h20l32 16v5h-52z'],
    ],
    windows: [...row(28, 32, 4), ...row(28, 66, 4), ...row(78, 28, 4), ...row(78, 61, 4), ...row(128, 32, 4), ...row(128, 50, 4), ...row(172, 41, 3)],
  },
  station: {
    box: [18, 0, 184, 100],
    shapes: [
      ['low', 'M18 40h40v20H18zM162 40h40v20h-40z'], ['trim', 'M20 42h9v16h-9zM32 42h9v16h-9zM179 42h9v16h-9zM191 42h9v16h-9z'],
      ['mid', 'M110 2a48 48 0 1 0 .1 0zm0 13a35 35 0 1 1-.1 0z'], ['lit', 'M62 50a48 48 0 0 1 96 0h-13a35 35 0 0 0-70 0z'],
      ['low', 'M106 12h8v76h-8z'], ['mid', disc(110, 50, 20)], ['lit', 'M90 50a20 20 0 0 1 40 0z'], ['low', 'M54 47h112v6H54z'], ['mid', disc(110, 50, 10)],
    ],
    windows: [],
  },
  drone: {
    box: [30, 10, 160, 80],
    shapes: [
      ['fire', 'M56 44L34 48v4l22 4z'], ['low', 'M78 42L58 10h26l34 26zM78 58L58 90h26l34-26z'], ['mid', 'M52 40h70l66 10-66 10H52z'], ['lit', 'M52 40h70l66 10H52z'],
      ['trim', disc(116, 50, 7)],
    ],
    windows: [],
  },
  missile: {
    box: [16, 18, 194, 64],
    shapes: [
      ['fire', 'M46 40L16 46v8l30 6z'], ['low', 'M46 38L34 18h22l22 20zM46 62L34 82h22l22-20z'], ['mid', 'M44 36h112c26 0 42 6 52 14-10 8-26 14-52 14H44z'],
      ['lit', 'M44 36h112c26 0 42 6 52 14H44z'], ['trim', 'M132 36h12v28h-12z'],
    ],
    windows: [],
  },
  rock: {
    box: [54, 4, 112, 92],
    shapes: [
      ['mid', 'M58 44l22-32 40-8 34 18 12 34-22 32-42 8-34-16z'], ['lit', 'M58 44l22-32 40-8 34 18-20 10-26-4-22 16z'],
      ['low', 'M100 96l-32-16-6-18 30 8 26-10 24 6 24-10-22 32z'], ['low', 'M112 40l12-4 6 8-10 6z'],
    ],
    windows: [],
  },
  moon: {
    box: [60, 0, 100, 100],
    shapes: [
      ['mid', disc(110, 50, 49)], ['low', 'M72 81a49 49 0 0 0 76-62 49 49 0 0 1-76 62z'], ['lit', 'M64 34a49 49 0 0 1 62-30 60 60 0 0 0-62 30z'],
      ['low', disc(94, 42, 10)], ['low', disc(122, 62, 7)], ['low', disc(114, 26, 5)], ['low', disc(86, 70, 5)],
    ],
    windows: [],
  },
  loose: {
    box: [74, 8, 72, 84],
    shapes: [['mid', 'M78 10h44l22 22v58H78z'], ['lit', 'M122 10v22h22z'], ['trim', box(88, 46, 44, 5)], ['trim', box(88, 60, 44, 5)]],
    windows: [],
  },
};

/** Whose it is: the colour law on a hull. */
export type HullTone = 'mine' | 'freed' | 'rival' | 'neutral';

/** An SVG string, cropped to the hull. `face` turns the nose; windows come out as rects that CSS can light. */
export function hullSvg(kind: HullKind, tone: HullTone, face: 'left' | 'right' = 'right'): string {
  const d = DRAWINGS[kind];
  const [x, y, w, h] = d.box;
  const pad = 3;
  const flip = face === 'left' ? ` transform="translate(${2 * x + w} 0) scale(-1 1)"` : '';
  const shapes = d.shapes.map(([role, path]) => `<path class="h-${role}" d="${path}"/>`).join('');
  const windows = d.windows.map(([wx, wy], i) => `<rect class="h-win" x="${wx}" y="${wy}" width="5.5" height="5.5" rx=".8" style="--i:${i}"/>`).join('');
  return `<svg class="hull hull-${tone}" viewBox="${x - pad} ${y - pad} ${w + 2 * pad} ${h + 2 * pad}" aria-hidden="true"><g${flip}>${shapes}${windows}</g></svg>`;
}
/** Width over height of a drawing, for layouts that place hulls by hand. */
export const hullAspect = (kind: HullKind): number => DRAWINGS[kind].box[2] / DRAWINGS[kind].box[3];
