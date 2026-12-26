import './hulls.css';
import type { HullKind } from '../../sim/types';

// The 3D ships as small flat drawings: the same outline from the same tilt, nose to the right, in a 220 x 100 box. Used
// below 100 px, on the map and in lists, and wherever a portrait is not there yet. Keep them in step with
// src/render/hulls.ts: a scouted ship must be the ship you meet.

type Role = 'lit' | 'mid' | 'low' | 'paint' | 'stripe' | 'deck' | 'slot' | 'fire' | 'glass';
type Shape = [Role, string];
interface Drawing { shapes: Shape[]; windows: [x: number, y: number][]; box: [x: number, y: number, w: number, h: number] }

const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const f1 = (n: number): string => n.toFixed(1);
const row = (x: number, y: number, n: number, step = 9): [number, number][] => range(n).map((i) => [x + i * step, y]);
const box = (x: number, y: number, w: number, h: number): string => `M${x} ${y}h${w}v${h}h${-w}z`;
const oval = (x: number, y: number, rx: number, ry = rx): string => `M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0z`;
const polygon = (at: [number, number][]): string => `M${at.map(([x, y]) => `${f1(x)} ${f1(y)}`).join('L')}z`;
/** The dark trench along the spine where a ship carries its files, with a seam between the places. */
const trench = (x: number, y: number, w: number, h: number, places: number): Shape[] => [
  ['deck', box(x, y, w, h)], ['slot', range(places - 1).map((i) => box(Number(f1(x + (w * (i + 1)) / places - 0.8)), y + 2, 1.6, h - 4)).join('')],
];
/** A lying barrel: the barge's cargo. */
const drum = (role: Role, x: number, y: number, w: number, h: number): Shape[] => [
  [role, `M${x + 4} ${y}h${w - 8}q4 0 4 5v${h - 10}q0 5-4 5h${8 - w}q-4 0-4-5v${10 - h}q0-5 4-5z`],
  ['low', box(x + 8, y, 3, h) + box(x + w - 11, y, 3, h)],
];
const tyre = (x: number, y: number): Shape[] => [['low', oval(x, y, 10.5)], ['lit', oval(x, y, 6)], ['low', oval(x, y, 3.8)]];
/** One piece of a ring seen from the battle camera, angles in turns. */
function arc(x: number, y: number, r: number, inner: number, from: number, to: number, squash: number): string {
  const edge = (radius: number, a: number, b: number): [number, number][] =>
    range(7).map((i) => { const t = (a + ((b - a) * i) / 6) * Math.PI * 2; return [x + Math.cos(t) * radius, y + Math.sin(t) * radius * squash]; });
  return polygon([...edge(r, from, to), ...edge(inner, to, from)]);
}
const gear = (x: number, y: number, r: number): Shape[] => [
  ['mid', polygon(range(40).map((i) => { const t = (i / 40) * Math.PI * 2, q = i % 4 < 2 ? r : r - 3.5; return [x + Math.cos(t) * q, y + Math.sin(t) * q * 0.86]; }))],
  ['low', oval(x, y, r * 0.55, r * 0.47)], ['mid', oval(x, y, r * 0.24, r * 0.2)],
];
const chevron = (x: number, y: number): string => `M${x} ${y}l6 5-6 5h4l6-5-6-5z`;
const chimney = (x: number, y: number, h: number): Shape[] => [['mid', box(x, y, 12, h)], ['low', box(x, y + 7, 12, 4)], ['paint', oval(x + 6, y, 6, 3.6)]];
const mirror = (points: [number, number][], axis: number): [number, number][] => points.map(([x, y]) => [x, 2 * axis - y]);

const CLAW: [number, number][] = [[136, 40], [142, 24], [160, 11], [186, 11], [204, 24], [213, 41], [203, 45], [195, 30], [182, 20], [164, 20], [150, 30], [146, 42]];
const CLAW_TIP: [number, number][] = [[200, 20.5], [204, 24], [213, 41], [203, 45], [195, 30], [192, 27]];

const DRAWINGS: Record<HullKind, Drawing> = {
  // Yours: a harbour tug in old tyres, a wheelhouse over the far side, two funnels astern.
  tug: {
    box: [6, 0, 202, 98],
    shapes: [
      ['low', oval(66, 25, 10, 6) + oval(98, 25, 10, 6) + oval(130, 25, 10, 6)],
      ['paint', 'M12 52l8 34 20 5h108c30-3 48-17 52-41z'], ['lit', 'M14 29l8-8h118c34 2 54 13 58 27-6 13-26 18-56 19H24l-10-7z'],
      ['low', 'M138 19c44 0 68 13 68 31s-24 36-66 38l2-9c34-2 53-15 53-29s-20-21-57-22z'],
      ...trench(34, 32, 116, 26, 6),
      ['stripe', box(26, 71, 108, 4)], ...tyre(44, 87), ...tyre(74, 87), ...tyre(104, 87),
      ['lit', box(38, 11, 32, 19)], ['paint', 'M34 2h36l4 10H36z'], ['low', box(8, 56, 8, 18) + box(18, 60, 8, 18)], ['paint', box(8, 56, 8, 4) + box(18, 60, 8, 4)],
    ],
    windows: [...row(42, 17, 3), ...row(122, 79, 3)],
  },
  lancer: {
    box: [2, 2, 216, 96],
    shapes: [
      ['lit', 'M52 38L18 4h30l38 32z'], ['paint', 'M18 4h30l8 7H25z'], ['low', 'M28 38L8 28v20l18 8zM28 62L8 74V56l18-8z'],
      ['mid', 'M22 56h128l24-4-14 14-18 7H34z'], ['lit', 'M52 64L14 97h30l44-29z'], ['paint', 'M14 97h30l9-6H21z'],
      ['lit', 'M20 34h122l34 15-34 16H20z'], ['paint', 'M158 41l8 4v10l-8 4z'], ['mid', 'M172 45l46 5-46 5z'],
      ...trench(30, 37, 108, 22, 5), ['low', box(70, 27, 58, 4)],
    ],
    windows: row(60, 66, 9),
  },
  barge: {
    box: [8, 4, 204, 92],
    shapes: [
      ...drum('mid', 46, 6, 40, 24), ...drum('low', 90, 6, 40, 24), ...drum('paint', 134, 6, 40, 24),
      ['mid', 'M20 58h180l8-6-4 20-14 6H26z'], ['lit', 'M20 22h170l20 13v22l-12 7H20z'], ['low', box(10, 24, 14, 44)], ['lit', box(13, 28, 5, 36)],
      ...trench(38, 28, 138, 24, 6),
      ...drum('paint', 34, 66, 46, 30), ...drum('lit', 84, 66, 46, 30), ...drum('low', 134, 66, 46, 30),
    ],
    windows: row(34, 57, 17),
  },
  needle: {
    box: [2, 0, 214, 100],
    shapes: [
      ['low', 'M70 34L12 2l26 1 74 30z'], ['paint', 'M12 2l26 1 10 4-26 1z'], ['low', 'M70 66L6 99l28-3 76-29z'], ['paint', 'M6 99l28-3 10-4-25 1z'], ['stripe', 'M42 93l72-27h7L50 93z'],
      ['lit', polygon(CLAW)], ['lit', polygon(mirror(CLAW, 50))], ['paint', polygon(CLAW_TIP)], ['paint', polygon(mirror(CLAW_TIP, 50))],
      ['mid', 'M30 58h112l16-8v8l-16 12H58z'], ['low', 'M30 42l24-10h88l16 8v16l-16 8H56l-26-8z'],
      ...trench(58, 37, 84, 22, 4),
    ],
    windows: row(66, 63, 8),
  },
  // Decks of cabins down the near side, lifeboats under them.
  liner: {
    box: [2, 2, 216, 96],
    shapes: [
      ['lit', 'M34 24L8 4h18l30 18z'], ['paint', 'M8 4h18l7 4H14z'], ['lit', 'M30 74L6 97h20l26-20z'],
      ['mid', 'M12 42l6 36 18 9h132l50-41z'], ['lit', 'M12 26l16-7h134l54 26-52 12H12z'], ['low', box(44, 15, 112, 4)],
      ...trench(30, 25, 136, 22, 7), ['deck', box(40, 56, 122, 30)], ['paint', box(34, 86, 134, 3)],
      ['lit', 'M52 90h14l-3 6h-8zM100 90h14l-3 6h-8zM148 90h14l-3 6h-8z'], ['paint', 'M76 90h14l-3 6h-8zM124 90h14l-3 6h-8z'],
    ],
    windows: range(4).flatMap((i) => row(43, 57.5 + i * 7, 13, 9.1)),
  },
  // A disc of armour segments round a small hub.
  warden: {
    box: [36, 0, 148, 100],
    shapes: [
      ['mid', oval(110, 53, 72, 47)], ['deck', oval(110, 48, 70, 46)],
      ...range(8).map((i): Shape => [i % 2 ? 'paint' : 'lit', arc(110, 48, 72, 51, (i + 0.42) / 8, (i + 1.3) / 8, 0.655)]),
      ['low', oval(110, 48, 47, 31)], ['stripe', arc(110, 48, 49, 46.5, 0, 0.5, 0.655) + arc(110, 48, 49, 46.5, 0.5, 1, 0.655)], ['mid', 'M52 60h116v5H52z'], ...trench(52, 35, 116, 25, 6),
    ],
    windows: [...row(86, 25, 6), ...row(86, 67.5, 6)],
  },
  // A flight deck: two runways, an island, launch bays under the near edge.
  carrier: {
    box: [2, 2, 216, 94],
    shapes: [
      ['lit', 'M176 18l40 14-3 6-40-8zM176 66l42-6-2 7-40 10z'], ['mid', 'M10 60h150l48-14-8 20-38 16H18z'],
      ['lit', 'M10 16L24 6h132l42 26 8 12-10 12-38 12H10z'], ['low', 'M16 19l11-8h126l38 24 6 9-8 8-34 11H16z'],
      ...trench(26, 30, 144, 20, 9), ['lit', [0, 1, 2, 3, 4].map((i) => chevron(56 + i * 20, 15) + chevron(76 + i * 18, 53)).join('')],
      ...range(4).flatMap((i): Shape[] => [['lit', box(50 + i * 30, 76, 24, 9)], ['deck', box(53 + i * 30, 79, 18, 9)], ['mid', box(56 + i * 30, 88, 12, 6)]]),
      ['mid', box(26, 54, 34, 20)], ['lit', box(26, 48, 34, 10) + box(34, 40, 16, 8)], ['low', 'M41 28h2v12h-2zM34 27h16v2H34z'],
    ],
    windows: [...row(30, 62, 4, 7), ...row(66, 69, 11)],
  },
  // Chimneys, gear wheels, cooling fins: a mill with a gun deck.
  foundry: {
    box: [2, 0, 214, 98],
    shapes: [
      ...gear(70, 16, 16), ['low', box(196, 26, 18, 11) + box(196, 54, 18, 11)], ['lit', range(5).map((i) => box(120 + i * 13, 5, 6, 16)).join('')],
      ['mid', 'M8 58h166l30-10-8 24-16 8H18z'], ['lit', 'M8 30l16-12h154l26 16v18l-24 12H8z'],
      ...trench(52, 30, 126, 22, 9),
      ['lit', range(5).map((i) => box(122 + i * 13, 64, 7, 25)).join('')], ['paint', range(5).map((i) => box(122 + i * 13, 82, 7, 7)).join('')],
      ...gear(90, 79, 19), ...chimney(12, 44, 30), ...chimney(27, 36, 40), ...chimney(42, 46, 32),
    ],
    windows: [...row(76, 21, 5), ...row(60, 55, 7)],
  },
  // Server blades like ribs down both sides and the great dish astern.
  server: {
    box: [2, 0, 216, 100],
    shapes: [
      ['lit', arc(34, 44, 32, 25, 0, 0.5, 1.28) + arc(34, 44, 32, 25, 0.5, 1, 1.28)],
      ['mid', range(5).map((i) => { const t = (i / 10) * Math.PI * 2 + 0.3, c = Math.cos(t), s = Math.sin(t) * 1.28; return polygon([[34 + c * 26 - s, 44 + s * 26 + c], [34 + c * 26 + s, 44 + s * 26 - c], [34 - c * 26 + s, 44 - s * 26 - c], [34 - c * 26 - s, 44 - s * 26 + c]]); }).join('')],
      ['lit', range(10).map((i) => `M${62 + i * 13} 34V${12 + Math.abs(4 - i)}l3.5-6 3.5 6v26z`).join('')],
      ['lit', 'M172 24l44 14-3 6-41-8zM172 66l46-10-3 8-43 12z'], ['mid', 'M52 56h122l38-10-8 14-32 14H56z'], ['lit', 'M50 26h126l36 18-36 18H50z'], ['paint', oval(46, 44, 9, 11)],
      ...trench(60, 34, 124, 18, 11),
      ['mid', range(10).map((i) => box(60 + i * 13, 62, 8, 32)).join('')], ['lit', range(10).map((i) => box(60 + i * 13, 58, 8, 7)).join('')],
    ],
    windows: range(10).flatMap((i): [number, number][] => [[61.3 + i * 13, 70], [61.3 + i * 13, 78], [61.3 + i * 13, 86]]),
  },
  // Pods on a ring; nobody aboard has flown anywhere for years.
  station: {
    box: [36, 0, 148, 100],
    shapes: [
      ['low', 'M100 14L92 0h30l6 12z'], ['low', arc(110, 52, 66, 61, 0, 0.5, 0.62) + arc(110, 52, 66, 61, 0.5, 1, 0.62)],
      ['low', 'M107 14h6v76h-6zM62 26l4-4 92 56-4 4zM62 78l4 4 92-56-4-4z'],
      ...range(8).map((i): Shape => [(['lit', 'low', 'lit', 'paint'] as const)[i % 4]!, arc(110, 52, 72, 48, (i + 0.18) / 8, (i + 0.82) / 8, 0.64)]),
      ...trench(50, 41, 120, 22, 8),
    ],
    windows: [[106, 86], [66, 77], [146, 77]],
  },
  drone: {
    box: [30, 6, 162, 88],
    shapes: [
      ['fire', 'M58 26L30 32l28 8zM58 60L30 68l28 6z'], ['lit', 'M66 40L58 10h34l50 34z'], ['lit', 'M66 58L50 94l48-6 58-34z'],
      ['low', 'M64 36h76l50 15-50 16H64z'], ['stripe', 'M98 88l56-34h8l-56 33z'], ['mid', 'M56 22h36l8 5v12l-8 5H56l6-11zM56 56h36l8 5v12l-8 5H56l6-11z'], ['paint', box(84, 42, 22, 16)],
    ],
    windows: [],
  },
  missile: {
    box: [18, 4, 184, 92],
    shapes: [
      ['fire', 'M52 22L18 30l34 10zM52 60L18 70l34 8z'], ['lit', 'M70 36L56 8h28l34 26z'], ['lit', 'M70 64L56 92h28l34-26z'],
      ['mid', 'M66 32h60l12 8v20l-12 8H66z'], ['low', 'M50 18h38l8 6v14l-8 6H50l6-13zM50 56h38l8 6v14l-8 6H50l6-13z'], ['paint', box(88, 38, 20, 20)],
      ['glass', oval(164, 50, 33)], ['low', 'M160 12h8v76h-8zM131 46h66v8h-66z'], ['low', 'M164 12a38 38 0 1 0 .1 0zm0 6a32 32 0 1 1-.1 0z'],
    ],
    windows: [],
  },
  rock: {
    box: [54, 2, 112, 96],
    shapes: [
      ['mid', 'M58 40l24-32 36-4 34 14 12 34-22 34-34 12-34-16z'], ['lit', 'M58 40l24-32 36-4-10 26-30 18zM118 4l34 14-16 22-28-10z'],
      ['low', 'M74 82l34 16 34-12-8-20-30 6zM142 86l22-34-24-2-6 16z'],
    ],
    windows: [],
  },
  moon: {
    box: [58, 0, 104, 100],
    shapes: [
      ['mid', 'M60 50l8-28 22-17 26-3 26 12 16 24-2 28-18 22-28 10-28-8-18-18z'], ['lit', 'M60 50l8-28 22-17 26-3 26 12-20 14-30-2-18 16z'],
      ['low', 'M156 66l-18 22-28 10-28-8 24-14 34-2zM98 44l14-4 8 10-10 8-12-6z'], ['lit', 'M124 58l12-6 10 8-10 8z'],
    ],
    windows: [],
  },
  loose: {
    box: [64, 4, 92, 92],
    shapes: [
      ['lit', 'M66 6h20v6H72v14h-6zM154 6h-20v6h14v14h6zM66 94h20v-6H72V74h-6zM154 94h-20v-6h14V74h6z'],
      ['low', 'M84 66h52l6 8v10H78V74z'], ['mid', 'M88 26h34l12 10v32H88z'], ['lit', 'M88 26h34l12 10H98z'], ['paint', box(94, 48, 34, 7)],
    ],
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
  const windows = d.windows.map(([wx, wy], i) => `<rect class="h-win" x="${wx}" y="${wy}" width="5.5" height="5" rx=".8" style="--i:${i}"/>`).join('');
  return `<svg class="hull hull-${tone}" viewBox="${x - pad} ${y - pad} ${w + 2 * pad} ${h + 2 * pad}" aria-hidden="true"><g${flip}>${shapes}${windows}</g></svg>`;
}
/** Width over height of a drawing, for layouts that place hulls by hand. */
export const hullAspect = (kind: HullKind): number => DRAWINGS[kind].box[2] / DRAWINGS[kind].box[3];
