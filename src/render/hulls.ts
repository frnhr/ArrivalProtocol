import * as THREE from 'three';
import { BEAT, FILES, HULLS, WEAPONS } from '../sim/files';
import { bodyById, bubbleUp, has, isShip, isWhite, rams } from '../sim/step';
import type { Body, BodySeed, Event, FileInst, FileKind, HullKind, State } from '../sim/types';
import type { Frame } from '../game/contracts';
import { CLAW_FLIGHT, HERALD, SCOOP_FLIGHT } from './fx/timing';
import {
  ANIM, BURNING, FACTION, INK, Kit, Pool, ROLE, bubbleGeometry, bubbleMaterial, flameGeometry, flameMaterial, ghostMaterial, light, machineMaterial, precompile, shadeMaterial,
  type Coat, type Faction, type Work,
} from './materials';
import { FLAMES, PART_MIDDLE, SPIN, partGeometry, standalone } from './parts';
import type { HullLayer, RenderCtx } from './types';

// Every Body as a ship, and every File as a machine on its deck. The layer never decides anything: each frame it lines its
// views up with the State it is given, and events only add the drama (what was torn off, what burnt, what flew apart).

const TAU = Math.PI * 2;

// ---------------------------------------------------------------- the ships

export interface HullSpec {
  nose: number; stern: number;     // the stretch of deck the files stand on
  deck: number;                    // its height
  part: number;                    // the biggest a machine may be drawn
  half: number;                    // half width, for the pointer
  bow: number; tail: number;       // the tips, for the wipe, the bubble and the pointer
  sockets: boolean;                // show free slots
  chunks: number;
  build(k: Kit): Kit;
}

const DECK: Coat = [INK.coal, ROLE.plain];       // the trench the files stand in: dark on every ship, so they stand out
const [BONE, RUST, BRICK, GRAPHITE, SLATE, SAND, LACQUER, FROST] = [INK.bone, INK.rust, INK.brick, INK.graphite, INK.slate, INK.sand, INK.lacquer, INK.frost]
  .map((c): Coat => [c, ROLE.paint]) as [Coat, Coat, Coat, Coat, Coat, Coat, Coat, Coat];

const DARK: Coat = [0x343c48, ROLE.plain];

/** A row of cabin windows from x0 to x1: panes on a dark band, so they read on any paint. `lean` tilts them up from the vertical. */
function windows(k: Kit, n: number, x0: number, x1: number, y: number, z: number, lean: number, seed: number, size: [number, number] = [0.12, 0.10]): void {
  k.coat(0x1b222d).at((x0 + x1) / 2, y, z, -lean, 0, 0).box(Math.abs(x1 - x0) + size[0] + 0.08, size[1] + 0.05, 0.035, 0);
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : i / (n - 1), value = ((i * 0.6180339 + seed * 0.7548) % 1);
    k.coat(0xffffff, ROLE.window, value).at(x0 + (x1 - x0) * t, y, z, -lean, 0, 0).box(size[0], size[1], 0.05, 0);
  }
}
const both = (fn: (side: 1 | -1) => void): void => { fn(1); fn(-1); };
const trench = (k: Kit, from: number, to: number, y: number, wide: number): Kit => k.coat(...DECK).at((from + to) / 2, y - 0.02, 0).box(to - from, 0.08, wide, 0.02);
/** Small honest clutter: boxes, vents and pipes strewn on a stretch of deck, the same way every time. */
function clutter(k: Kit, n: number, x0: number, x1: number, z0: number, z1: number, y: number, seed: number): void {
  const r = (i: number, j: number): number => { const v = Math.sin(i * 91.7 + j * 47.3 + seed * 13.1) * 43758.5; return v - Math.floor(v); };
  for (let i = 0; i < n; i++) {
    const w = 0.12 + r(i, 1) * 0.26, d = 0.10 + r(i, 2) * 0.16, h = 0.06 + r(i, 3) * 0.13;
    k.coat([INK.graphite, INK.slate, INK.coal, INK.steel][Math.floor(r(i, 4) * 4)]!, ROLE.paint);
    k.at(x0 + r(i, 5) * (x1 - x0), y + h / 2 - 0.01, z0 + r(i, 6) * (z1 - z0)).box(w, h, d, 0.02);
  }
}
/** A swept fin or wing: root from x0 to x1 at z0, tip from t0 to t1 at z1. */
function wing(k: Kit, x0: number, x1: number, z0: number, t0: number, t1: number, z1: number, y: number, thick: number, lean = 0): void {
  both((s) => { k.at(0, y, s * z0, s * (Math.PI / 2 - lean), 0, 0).slab([[x0, 0], [x1, 0], [t1, z1 - z0], [t0, z1 - z0]], thick); });
}

export const SPECS: Record<HullKind, HullSpec> = {
  // Yours. A harbour tug: fat, rounded, fendered in old tyres, a wheelhouse with too many windows and two proud funnels.
  tug: {
    nose: 2.05, stern: -1.95, deck: 0.42, part: 1.0, half: 1.7, bow: 2.9, tail: -2.75, sockets: true, chunks: 20,
    build(k) {
      k.loft([
        { x: -2.5, deck: 0.8, wide: 1.05, top: 0.36, keel: -0.5 }, { x: -2.2, deck: 0.92, wide: 1.4, top: 0.42, keel: -0.75 },
        { x: -0.8, deck: 0.94, wide: 1.58, top: 0.42, keel: -0.95 }, { x: 0.9, deck: 0.94, wide: 1.55, top: 0.42, keel: -0.95 },
        { x: 1.9, deck: 0.9, wide: 1.3, top: 0.42, keel: -0.8 }, { x: 2.45, deck: 0.66, wide: 0.85, top: 0.38, keel: -0.45 }, { x: 2.65, deck: 0.4, wide: 0.5, top: 0.3, keel: -0.2 },
      ], [BONE, RUST, BRICK, BRICK, BRICK]);
      trench(k, -2.05, 2.15, 0.42, 1.42);
      // The bow fender: one fat rope of rubber.
      k.coat(INK.rubber).at(0, 0, 0).pipe([[0.9, 0.02, 1.66], [1.7, 0.04, 1.5], [2.35, 0.06, 1.08], [2.74, 0.08, 0.5], [2.82, 0.08, 0], [2.74, 0.08, -0.5], [2.35, 0.06, -1.08], [1.7, 0.04, -1.5], [0.9, 0.02, -1.66]], 0.19, 8);
      both((s) => {
        for (const x of [-1.75, -0.75, 0.25]) {
          k.coat(INK.rubber).at(x, -0.06, s * 1.64, Math.PI / 2, 0, 0).ring(0.29, 0.13, 16, 7);
          k.coat(INK.bone, ROLE.paint).at(x, -0.06, s * 1.66, Math.PI / 2, 0, 0).ring(0.29, 0.05, 16, 5, TAU, 0, 2.2);
        }
        k.coat(INK.cyan, ROLE.tint).at(-0.3, 0.35, s * 1.12, s * 0.42, 0, 0).box(3.6, 0.04, 0.09, 0);
        windows(k, 9, -1.7, 1.0, 0.17, s * 1.50, s * 1.16, s + 2, [0.19, 0.13]);
        k.coat(INK.bone, ROLE.paint).at(2.28, 0.44, s * 0.62).drum(0.17, 0.12, 12);
        k.coat(INK.white, ROLE.tint).at(2.40, 0.50, s * 0.62, 0, 0, -1.1).lathe([[0.15, 0], [0.12, 0.06], [0, 0.08]], 12);
      });
      // Wheelhouse, on the far quarter so the deck stays readable.
      k.coat(...BONE).at(-1.35, 0.80, -1.18).box(1.05, 0.72, 0.62, 0.08);
      k.coat(...RUST).at(-1.35, 1.19, -1.18).box(1.22, 0.12, 0.78, 0.04);
      windows(k, 4, -1.70, -1.0, 0.92, -0.86, 0, 5, [0.17, 0.2]);
      for (const z of [-1.32, -1.04]) k.coat(0xffffff, ROLE.window, 0.1).at(-0.81, 0.92, z).box(0.05, 0.22, 0.18, 0);
      k.coat(INK.steel).at(0, 0, 0).pipe([[-1.6, 1.2, -1.2], [-1.6, 1.85, -1.2]], 0.03, 5);
      k.coat(INK.cyan, ROLE.tint).at(-1.6, 1.88, -1.2).ball(0.09, 8);
      for (const x of [-2.02, -2.36]) {
        k.coat(...RUST).at(x, 0.30, 0.98, 0, 0, 0.14).drum(0.19, 0.72, 12, 0.17);
        k.coat(...BONE).at(x - 0.07, 0.74, 0.98, 0, 0, 0.14).lathe([[0.19, 0], [0.185, 0.13]], 12);
        k.coat(INK.rubber).at(x - 0.105, 1.01, 0.98, 0, 0, 0.14).lathe([[0.15, 0.0], [0, 0.03]], 12);
      }
      // The towing arch.
      k.coat(INK.graphite, ROLE.paint).at(0, 0, 0).pipe([[-2.3, 0.3, 0.75], [-2.38, 0.95, 0.62], [-2.4, 1.15, 0], [-2.38, 0.95, -0.62], [-2.3, 0.3, -0.75]], 0.09, 7);
      clutter(k, 5, 0.2, 1.6, -1.32, -1.1, 0.24, 3);
      return k;
    },
  },

  // All blade: a narrow body run through by a lance twice its length.
  lancer: {
    nose: 1.85, stern: -2.15, deck: 0.38, part: 1.0, half: 1.3, bow: 4.3, tail: -3.0, sockets: true, chunks: 22,
    build(k) {
      k.loft([
        { x: -2.9, deck: 0.4, wide: 0.6, top: 0.3, keel: -0.3 }, { x: -2.4, deck: 0.8, wide: 1.05, top: 0.38, keel: -0.55 }, { x: -0.6, deck: 0.82, wide: 1.12, top: 0.38, keel: -0.65 },
        { x: 1.4, deck: 0.76, wide: 0.92, top: 0.38, keel: -0.5 }, { x: 2.3, deck: 0.42, wide: 0.56, top: 0.30, keel: -0.32 }, { x: 2.8, deck: 0.18, wide: 0.28, top: 0.2, drop: 0.14, keel: -0.2 },
      ], [BONE, SLATE, GRAPHITE, GRAPHITE, GRAPHITE]);
      trench(k, -2.3, 1.9, 0.38, 1.36);
      // The lance: a long four-sided blade with a bone edge.
      k.coat(INK.steel, ROLE.paint).at(3.35, 0.0, 0, Math.PI / 4, 0, -Math.PI / 2).lathe([[0, -1.3], [0.30, -1.1], [0.24, 0.1], [0, 1.0]], 4);
      k.coat(...RUST).at(2.55, 0, 0, Math.PI / 4, 0, -Math.PI / 2).lathe([[0.36, -0.12], [0.36, 0.12]], 4);
      k.coat(...RUST).at(3.0, 0, 0, Math.PI / 4, 0, -Math.PI / 2).lathe([[0.31, -0.06], [0.31, 0.06]], 4);
      k.coat(...BONE); wing(k, -2.7, -0.7, 1.0, -3.3, -2.5, 2.15, 0.02, 0.12, 0.12);
      k.coat(...RUST); wing(k, -3.0, -2.25, 1.75, -3.32, -2.52, 2.2, 0.10, 0.15, 0.12);
      both((s) => {
        k.coat(...GRAPHITE).at(0.4, 0.08, s * 1.12, 0, s * 0.06, 0).box(2.3, 0.3, 0.22, 0.07);
        k.coat(INK.white, ROLE.tint).at(0.4, 0.24, s * 1.13, 0, s * 0.06, 0).box(1.8, 0.03, 0.07, 0);
        windows(k, 7, -2.0, -0.55, 0.25, s * 0.98, s * 0.8, s + 4, [0.16, 0.17]);
        windows(k, 5, 0.1, 1.05, 0.25, s * 0.93, s * 0.8, s + 9, [0.16, 0.17]);
        k.coat(...SLATE).at(-2.55, 0.5, s * 0.62, 0, 0, -0.35).slab([[-0.5, -0.2], [0.4, -0.2], [-0.25, 0.55], [-0.55, 0.55]], 0.1);
      });
      return k;
    },
  },

  // A brick with tubes: cargo cylinders racked along both flanks.
  barge: {
    nose: 2.3, stern: -2.3, deck: 0.5, part: 1.05, half: 2.1, bow: 2.95, tail: -2.95, sockets: true, chunks: 24,
    build(k) {
      k.loft([
        { x: -2.8, deck: 0.8, wide: 1.1, top: 0.4, keel: -0.6 }, { x: -2.55, deck: 0.95, wide: 1.4, top: 0.5, keel: -0.85 }, { x: 2.3, deck: 0.95, wide: 1.4, top: 0.5, keel: -0.85 }, { x: 2.75, deck: 0.8, wide: 1.15, top: 0.42, keel: -0.4 },
      ], [SAND, SAND, RUST, GRAPHITE, GRAPHITE]);
      trench(k, -2.35, 2.35, 0.5, 1.5);
      both((s) => {
        const paints = [RUST, BONE, SLATE];
        for (let i = 0; i < 3; i++) {
          const x = -1.65 + i * 1.62, z = s * 1.52;
          k.coat(...paints[(i + (s > 0 ? 0 : 1)) % 3]!).at(x - 0.72, 0.16, z, 0, 0, -Math.PI / 2).lathe([[0, 0], [0.40, 0], [0.52, 0.10], [0.52, 1.34], [0.40, 1.44], [0, 1.44]], 16);
          k.coat(...GRAPHITE);
          for (const dx of [-0.45, 0.45]) k.at(x + dx - 0.06, 0.16, z, 0, 0, -Math.PI / 2).lathe([[0.555, 0], [0.555, 0.12]], 16);
          k.coat(INK.steel).at(x + 0.72, 0.16, z, 0, 0, -Math.PI / 2).drum(0.17, 0.06, 10);
        }
        windows(k, 12, -2.2, 2.0, 0.54, s * 1.0, s * 0.9, s + 6, [0.2, 0.17]);
        k.coat(...GRAPHITE).at(0, -0.36, s * 1.5).box(5.2, 0.14, 0.7, 0.05);
      });
      k.coat(...BONE).at(-2.62, 0.74, 0).box(0.5, 0.5, 1.6, 0.08);
      windows(k, 1, -2.62, -2.62, 1.0, 0.0, Math.PI / 2, 1, [0.2, 1.1]);
      k.coat(...GRAPHITE).at(2.72, 0.02, 0).box(0.3, 0.5, 2.1, 0.1);
      k.coat(INK.white, ROLE.tint).at(2.89, 0.06, 0).box(0.03, 0.08, 1.6, 0);
      return k;
    },
  },

  // A wasp: thin waist, back-swept blades and two pincers round its nose.
  needle: {
    nose: 1.75, stern: -1.75, deck: 0.32, part: 0.95, half: 1.2, bow: 3.3, tail: -2.9, sockets: true, chunks: 18,
    build(k) {
      k.loft([
        { x: -2.9, deck: 0.1, wide: 0.18, top: 0.12, drop: 0.1, keel: -0.12 }, { x: -1.9, deck: 0.62, wide: 0.78, top: 0.32, keel: -0.4 }, { x: -0.2, deck: 0.62, wide: 0.72, top: 0.32, keel: -0.42 },
        { x: 1.5, deck: 0.62, wide: 0.78, top: 0.32, keel: -0.4 }, { x: 2.1, deck: 0.3, wide: 0.44, top: 0.24, keel: -0.24 },
      ], [SLATE, SLATE, GRAPHITE, GRAPHITE, GRAPHITE]);
      trench(k, -1.85, 1.85, 0.32, 1.12);
      both((s) => {
        k.coat(...BONE).at(0, 0, 0).pipe([[0.9, 0.0, s * 0.75], [1.7, 0.02, s * 1.22], [2.6, 0.02, s * 1.12], [3.1, 0.0, s * 0.72]], 0.17, 6);
        k.coat(...RUST).at(0, 0, 0).pipe([[2.95, 0.0, s * 0.86], [3.25, 0.0, s * 0.52], [3.38, 0.0, s * 0.20]], 0.12, 6);
        k.coat(...GRAPHITE).at(1.72, -0.12, s * 1.22).drum(0.25, 0.28, 10);
        windows(k, 7, -1.6, 0.4, 0.19, s * 0.70, s * 0.45, s + 3, [0.16, 0.15]);
      });
      k.coat(...SLATE); wing(k, -1.3, 0.5, 0.6, -3.1, -2.6, 2.0, 0.0, 0.08, 0.22);
      k.coat(...RUST); wing(k, -2.35, -1.55, 1.45, -3.12, -2.62, 2.02, 0.2, 0.11, 0.22);
      both((s) => { k.coat(INK.white, ROLE.tint).at(-1.05, 0.19, s * 1.31, 0, s * 0.424, 0).box(3.0, 0.05, 0.06, 0); });
      return k;
    },
  },

  // An ocean liner: long, pale, tiers of lit cabins on both sides.
  liner: {
    nose: 3.0, stern: -3.0, deck: 0.62, part: 1.0, half: 1.75, bow: 4.2, tail: -4.1, sockets: true, chunks: 28,
    build(k) {
      k.loft([
        { x: -4.0, deck: 0.5, wide: 0.75, top: 0.5, keel: -0.3 }, { x: -3.5, deck: 0.85, wide: 1.4, top: 0.62, drop: 0.5, keel: -0.75 }, { x: -1.5, deck: 0.88, wide: 1.6, top: 0.62, drop: 0.5, keel: -0.95 },
        { x: 1.6, deck: 0.88, wide: 1.55, top: 0.62, drop: 0.5, keel: -0.95 }, { x: 3.0, deck: 0.8, wide: 1.15, top: 0.62, drop: 0.45, keel: -0.75 }, { x: 3.8, deck: 0.35, wide: 0.5, top: 0.5, drop: 0.35, keel: -0.35 }, { x: 4.15, deck: 0.08, wide: 0.12, top: 0.36, drop: 0.3, keel: -0.05 },
      ], [SAND, BONE, BONE, RUST, BRICK]);
      trench(k, -3.1, 3.1, 0.62, 1.4);
      both((s) => {
        for (let row = 0; row < 3; row++) {
          const t = 0.25 + row * 0.27, z = 0.88 + (1.58 - 0.88) * t, y = 0.62 - 0.5 * t;
          windows(k, 22, -2.9, 2.0, y + 0.02, s * (z + 0.01), s * 0.96, s * 3 + row * 2 + 9, [0.13, 0.12]);
        }
        windows(k, 18, -2.9, 2.0, -0.03, s * 1.60, 0, s + 21, [0.17, 0.14]);
        k.coat(...RUST).at(-0.2, 0.14, s * 1.60).box(6.0, 0.05, 0.08, 0.01);
        k.coat(INK.white, ROLE.tint).at(-0.2, 0.66, s * 0.90).box(5.8, 0.05, 0.05, 0);
        // Lifeboats.
        for (let i = 0; i < 5; i++) k.coat(...(i % 2 ? RUST : SAND)).at(-2.3 + i * 1.05, -0.26, s * 1.68, 0, 0, Math.PI / 2).lathe([[0, -0.3], [0.13, -0.18], [0.13, 0.18], [0, 0.3]], 8);
      });
      k.coat(...RUST).at(-3.45, 0.66, 0, 0, 0, 0.2).slab([[-0.45, -0.1], [0.45, -0.1], [0.1, 0.8], [-0.45, 0.8]], 0.2);
      k.coat(...BONE).at(-3.52, 1.18, 0, 0, 0, 0.2).box(0.62, 0.14, 0.24, 0.02);
      k.coat(...BONE); wing(k, -3.9, -2.9, 1.1, -4.2, -3.8, 2.1, 0.0, 0.12, 0.1);
      return k;
    },
  },

  // A round shield with a keep in the middle.
  warden: {
    nose: 2.15, stern: -2.15, deck: 0.52, part: 0.98, half: 2.5, bow: 2.75, tail: -2.75, sockets: true, chunks: 26,
    build(k) {
      k.coat(...GRAPHITE).at(0, 0, 0).lathe([[0, -0.8], [0.9, -0.75], [1.9, -0.3], [2.15, 0.02], [2.05, 0.28], [1.6, 0.42], [0, 0.44]], 12);
      k.coat(...DECK).at(0, 0.44, 0).box(4.5, 0.18, 1.7, 0.05);
      const plates = 8;
      for (let i = 0; i < plates; i++) {
        const a = ((i + 0.5) / plates) * TAU, w = TAU / plates * 0.43;
        const lay = (r0: number, r1: number, y0: number, y1: number, coat: Coat, thick: number): void => {
          const [n, out]: [number, [number, number][]] = [5, []];
          for (let j = 0; j <= n; j++) { const t = a - w + (j / n) * w * 2; out.push([Math.cos(t) * r1, Math.sin(t) * r1]); }
          for (let j = n; j >= 0; j--) { const t = a - w + (j / n) * w * 2; out.push([Math.cos(t) * r0, Math.sin(t) * r0]); }
          k.coat(...coat).at(0, (y0 + y1) / 2, 0, -Math.PI / 2, 0, 0).slab(out.map(([x, z]) => [x, z]), thick);
        };
        lay(2.0, 2.72, 0.0, 0.16, i % 2 ? BONE : RUST, 0.34);
        lay(2.46, 2.76, 0.2, 0.3, i % 2 ? SAND : BRICK, 0.2);
      }
      k.coat(INK.white, ROLE.tint).at(0, 0.40, 0).ring(1.86, 0.045, 40, 5);
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * TAU, z = Math.sin(a) * 1.68;
        if (Math.abs(z) < 0.95) continue;
        k.coat(0xffffff, ROLE.window, (i * 0.618) % 1).at(Math.cos(a) * 1.68, 0.44, z, 0, -a, 0).box(0.1, 0.05, 0.15, 0);
      }
      both((s) => {
        k.coat(...BONE).at(-0.2, 0.50, s * 1.2).box(1.7, 0.22, 0.4, 0.07);
        windows(k, 7, -0.85, 0.45, 0.61, s * 1.2, Math.PI / 2, s + 12, [0.14, 0.22]);
        clutter(k, 4, 0.8, 1.2, Math.min(s * 1.05, s * 1.35), Math.max(s * 1.05, s * 1.35), 0.42, s + 7);
      });
      return k;
    },
  },

  // Boss one: a slab-sided flight deck with open hangars, a runway down each side and a bridge like a castle.
  carrier: {
    nose: 3.9, stern: -3.7, deck: 0.62, part: 1.0, half: 2.8, bow: 5.1, tail: -4.9, sockets: true, chunks: 34,
    build(k) {
      k.loft([
        { x: -4.6, deck: 1.3, wide: 1.7, top: 0.5, keel: -0.7 }, { x: -4.2, deck: 2.0, wide: 2.35, top: 0.54, keel: -1.0 }, { x: -1.0, deck: 2.25, wide: 2.6, top: 0.54, keel: -1.25 },
        { x: 2.4, deck: 1.95, wide: 2.3, top: 0.54, keel: -1.15 }, { x: 4.2, deck: 1.05, wide: 1.4, top: 0.54, keel: -0.7 }, { x: 5.0, deck: 0.5, wide: 0.7, top: 0.4, keel: -0.2 },
      ], [SLATE, LACQUER, FROST, GRAPHITE, GRAPHITE]);
      k.coat(...DECK).at(0.1, 0.56, 0).box(8.0, 0.14, 1.75, 0.04);
      both((s) => {
        // Runways: chevrons and edge lights.
        k.coat(...DARK).at(-0.6, 0.555, s * 1.55).box(6.4, 0.06, 0.72, 0.02);
        for (let i = 0; i < 7; i++) {
          for (const t of [1, -1]) k.coat(INK.lacquer, ROLE.paint).at(-3.2 + i * 0.86, 0.60, s * 1.55 + t * 0.14, 0, t * -0.75, 0).box(0.42, 0.03, 0.10, 0);
        }
        for (let i = 0; i < 11; i++) k.coat(INK.white, ROLE.blink, (i * 0.37) % 1).at(-3.6 + i * 0.6, 0.62, s * 1.95).box(0.08, 0.07, 0.08, 0);
        // Hangar mouths in the flank, launch rails sticking out.
        for (let i = 0; i < 4; i++) {
          const x = -3.0 + i * 1.45, z = s * (2.42 + (i === 3 ? -0.05 : 0.1));
          k.coat(...LACQUER).at(x, -0.05, z).box(1.2, 0.62, 0.5, 0.08);
          k.coat(0x05070a).at(x, -0.06, z + s * 0.24).box(0.92, 0.40, 0.06, 0.02);
          k.coat(INK.white, ROLE.tint).at(x, 0.10, z + s * 0.27).box(0.86, 0.04, 0.03, 0);
          k.coat(...GRAPHITE).at(x, -0.30, z + s * 0.38).box(0.5, 0.07, 0.5, 0.02);
        }
        windows(k, 21, -3.6, 1.3, 0.40, s * 2.45, s * 0.9, s + 5, [0.16, 0.14]);
        // Forked prow.
        k.coat(...LACQUER).at(4.3, -0.02, s * 0.95, 0, s * 0.30, 0).slab([[-0.9, -0.3], [1.0, -0.12], [1.3, 0.02], [0.9, 0.16], [-0.9, 0.3]], 0.34);
        k.coat(INK.white, ROLE.tint).at(4.5, 0.20, s * 0.90, 0, s * 0.30, 0).box(1.2, 0.03, 0.06, 0);
      });
      // The bridge, on the far side (a boss faces you, so its far side is +z).
      k.coat(...LACQUER).at(-2.6, 0.95, 2.05).box(1.7, 0.8, 0.6, 0.1);
      k.coat(...FROST).at(-2.75, 1.50, 2.05).box(1.1, 0.4, 0.5, 0.08);
      windows(k, 9, -3.3, -1.9, 1.12, 1.80, 0, 14, [0.11, 0.12]);
      windows(k, 6, -3.2, -2.3, 1.54, 1.80, 0, 15, [0.11, 0.16]);
      k.coat(INK.steel).at(-2.9, 1.68, 2.05).drum(0.05, 0.75, 6);
      k.moving(ANIM.spinY, -2.9, 0, 2.05).coat(...LACQUER).at(-2.9, 2.2, 2.05).box(0.9, 0.16, 0.08, 0.02).moving(ANIM.none);
      clutter(k, 9, -4.0, -3.2, -1.2, 1.2, 0.54, 11);
      return k;
    },
  },

  // Boss two: a floating steelworks. Chimneys, a flywheel on each flank, and furnaces under the ribs.
  foundry: {
    nose: 3.7, stern: -3.7, deck: 0.62, part: 1.0, half: 2.8, bow: 4.7, tail: -4.8, sockets: true, chunks: 34,
    build(k) {
      k.loft([
        { x: -4.5, deck: 1.0, wide: 1.4, top: 0.5, keel: -0.8 }, { x: -4.0, deck: 1.3, wide: 1.95, top: 0.56, keel: -1.1 }, { x: 0, deck: 1.35, wide: 2.05, top: 0.56, keel: -1.3 },
        { x: 3.4, deck: 1.3, wide: 1.9, top: 0.56, keel: -1.0 }, { x: 4.3, deck: 1.0, wide: 1.5, top: 0.5, keel: -0.5 }, { x: 4.6, deck: 0.9, wide: 1.3, top: 0.35, keel: -0.2 },
      ], [FROST, FROST, LACQUER, GRAPHITE, GRAPHITE]);
      trench(k, -3.8, 3.8, 0.56, 1.6);
      both((s) => {
        // Flywheels.
        k.moving(ANIM.spinZ, -1.1, 0.1, 0);
        k.coat(...LACQUER).at(-1.1, 0.1, s * 2.35).slab(Array.from({ length: 48 }, (_, i): [number, number] => {
          const a = (i / 48) * TAU, r = i % 4 < 2 ? 1.18 : 1.02; return [Math.cos(a) * r, Math.sin(a) * r];
        }), 0.3);
        k.coat(...DARK);
        for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; k.at(-1.1 + Math.cos(a) * 0.62, 0.1 + Math.sin(a) * 0.62, s * 2.51, 0, 0, a).box(0.5, 0.3, 0.04, 0.02); }
        k.coat(INK.steel).at(-1.1, 0.1, s * 2.5, s * Math.PI / 2, 0, 0).drum(0.26, 0.16, 14).moving(ANIM.none);
        // Ribs with fire between them.
        for (let i = 0; i < 4; i++) {
          k.coat(...LACQUER).at(1.05 + i * 0.72, 0.12, s * 1.98, 0, s * i * 0.03, 0).slab([[-0.12, -0.8], [0.12, -0.8], [0.12, 0.5], [-0.12, 0.5]], 0.62);
          if (i < 3) k.coat(INK.molten, ROLE.glow, i * 0.3).at(1.41 + i * 0.72, 0.02, s * 1.99).box(0.4, 0.6, 0.12, 0.02);
        }
        windows(k, 11, -3.6, -2.4, 0.41, s * 1.66, s * 1.19, s + 5, [0.09, 0.22]);
        windows(k, 13, 0.3, 3.2, 0.42, s * 1.64, s * 1.19, s + 8, [0.15, 0.22]);
        k.coat(INK.white, ROLE.tint).at(0, 0.62, s * 1.18).box(7.6, 0.05, 0.05, 0);
        for (let i = 0; i < 7; i++) k.coat(...DARK).at(-3.3 + i * 1.02, 0.57, s * 1.02).box(0.72, 0.05, 0.22, 0.01);
        // Rams at the bow.
        k.coat(...DARK).at(4.2, -0.1, s * 1.15, 0, 0, -Math.PI / 2).drum(0.34, 0.7, 12);
        k.coat(...LACQUER).at(4.85, -0.1, s * 1.15, 0, 0, -Math.PI / 2).drum(0.44, 0.24, 12);
        k.coat(INK.bronze).at(0, 0, 0).pipe([[-3.8, 0.7, s * 1.45], [-2.6, 0.78, s * 1.5], [-2.3, 0.7, s * 1.9], [-1.8, 0.5, s * 2.15]], 0.09, 6);
      });
      // Chimneys on the far quarter, a tank on the near one.
      [[-3.7, 1.55, 0.30], [-2.95, 1.95, 0.34], [-2.15, 1.45, 0.28]].forEach(([x, h, r]) => {
        k.coat(...LACQUER).at(x!, 0.4, 1.72).drum(r! * 1.15, h!, 14, r!);
        k.coat(...DARK).at(x!, 0.4 + h! * 0.68, 1.72).lathe([[r! * 1.10, 0], [r! * 1.08, 0.2]], 14);
        k.coat(INK.molten, ROLE.glow, 0.2).at(x!, 0.41 + h!, 1.72).lathe([[r! * 0.75, 0], [0, 0.02]], 14);
      });
      k.coat(...FROST).at(-3.9, 0.72, -1.1, 0, 0, -Math.PI / 2).lathe([[0, 0], [0.22, 0], [0.32, 0.1], [0.32, 1.3], [0.22, 1.4], [0, 1.4]], 14);
      return k;
    },
  },

  // Boss three: a data hall that thinks it is a cathedral. Ranks of white blades, a rose window for a stern.
  server: {
    nose: 4.2, stern: -4.1, deck: 0.66, part: 0.95, half: 3.0, bow: 6.0, tail: -6.2, sockets: true, chunks: 40,
    build(k) {
      k.loft([
        { x: -5.0, deck: 1.0, wide: 1.5, top: 0.5, keel: -0.9 }, { x: -4.4, deck: 1.3, wide: 2.3, top: 0.6, drop: 0.45, keel: -1.3 }, { x: 0, deck: 1.3, wide: 2.45, top: 0.6, drop: 0.45, keel: -1.5 },
        { x: 3.6, deck: 1.2, wide: 2.0, top: 0.6, drop: 0.45, keel: -1.2 }, { x: 4.8, deck: 0.7, wide: 1.0, top: 0.56, keel: -0.6 }, { x: 5.5, deck: 0.1, wide: 0.16, top: 0.4, keel: -0.1 },
      ], [LACQUER, FROST, LACQUER, FROST, GRAPHITE]);
      k.coat(...DECK).at(0.1, 0.62, 0).box(8.9, 0.14, 1.6, 0.04);
      both((s) => {
        for (let i = 0; i < 11; i++) {
          const x = -4.0 + i * 0.72, tall = 0.78 + 0.22 * Math.sin((i / 10) * Math.PI) + (i % 2 ? 0 : 0.12);
          const z = s * (1.98 - Math.max(0, i - 7) * 0.12);
          k.coat(...LACQUER).at(x, 0.05, z, 0, 0, 0.08).slab([[-0.17, -0.7], [0.17, -0.7], [0.17, tall], [0.02, tall + 0.22], [-0.17, tall]], 1.0);
          k.coat(...DARK).at(x, 0.1, z + s * 0.47).box(0.2, 1.3, 0.1, 0.02);
          for (let j = 0; j < 5; j++) k.coat(INK.white, ROLE.blink, ((i * 5 + j) * 0.618 + s * 0.2 + 1) % 1).at(x, -0.35 + j * 0.24, z + s * 0.53).box(0.14, 0.09, 0.03, 0);
          for (let j = 0; j < 3; j++) k.coat(INK.white, ROLE.blink, ((i * 3 + j) * 0.414 + s * 0.3 + 1) % 1).at(x + 0.02, tall + 0.10, z + (j - 1) * 0.28).box(0.10, 0.05, 0.14, 0);
        }
        windows(k, 30, -4.0, 3.2, 0.555, s * 1.44, s * 1.18, s + 5, [0.15, 0.16]);
        k.coat(INK.white, ROLE.tint).at(0.1, 0.70, s * 0.92).box(8.6, 0.05, 0.06, 0);
        // Spires, swept back from the stern.
        for (const [z, y, tall] of [[1.35, 0.1, 1.9], [0.75, -0.45, 1.5]] as const) {
          k.coat(...LACQUER).at(-4.85, y, s * z, s * 0.22, 0, Math.PI / 2 - 0.12).drum(0.24, tall, 6, 0.02, 0);
          k.coat(...DARK).at(-4.95, y, s * z, s * 0.22, 0, Math.PI / 2 - 0.12).drum(0.29, 0.2, 6);
        }
        // Mandibles.
        k.coat(...LACQUER).at(4.4, 0.1, s * 1.45, 0, s * 0.42, 0).slab([[-1.2, -0.5], [0.7, -0.35], [2.0, -0.05], [0.7, 0.22], [-1.2, 0.36]], 0.46);
        k.coat(...DARK).at(4.3, 0.36, s * 1.50, 0, s * 0.42, -0.07).box(1.9, 0.06, 0.16, 0);
        k.coat(INK.white, ROLE.tint).at(4.3, 0.40, s * 1.50, 0, s * 0.42, -0.07).box(1.7, 0.04, 0.05, 0);
      });
      both((s) => {
        for (let i = 0; i < 6; i++) k.coat(...DARK).at(-3.4 + i * 1.25, 0.60, s * 1.08).box(0.95, 0.04, 0.16, 0);
        k.coat(...DARK).at(4.35, 0.585, s * 0.62, 0, s * 0.42, 0).box(1.5, 0.05, 0.12, 0);
      });
      // The rose window: a great wheel leaning over the stern, turning.
      const lean = -0.6435;                                // matches ANIM.spinLean
      k.coat(...LACQUER).at(-4.5, 1.0, 0, 0, 0, lean).ring(1.95, 0.20, 36, 8);
      k.coat(...FROST).at(-4.5, 1.0, 0, 0, 0, lean).ring(2.3, 0.08, 36, 6);
      k.moving(ANIM.spinLean, -4.5, 1.0, 0);
      const spoke = (r: number, a: number): [number, number, number] => {
        const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
        return [-4.5 + x * Math.cos(lean), 1.0 + x * Math.sin(lean), z];
      };
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        k.coat(...(i % 2 ? FROST : LACQUER)).at(0, 0, 0).pipe([spoke(0.55, a), spoke(1.85, a)], i % 2 ? 0.05 : 0.09, 6);
        k.coat(INK.white, ROLE.blink, (i * 0.27) % 1).at(...spoke(2.12, a), 0, 0, lean).box(0.2, 0.2, 0.2, 0.03);
      }
      k.moving(ANIM.none).coat(...LACQUER).at(-4.5, 1.0, 0, 0, 0, lean).ring(0.55, 0.13, 20, 7);
      k.coat(INK.white, ROLE.charge).at(-4.5, 1.0, 0).ball(0.44, 16);
      // A masked face at the bow, with a slit that lights before it fires.
      k.coat(...FROST).at(4.55, 0.62, 0, 0, 0, -0.10).slab([[-0.5, -0.1], [0.75, -0.1], [0.45, 0.16], [-0.35, 0.24]], 0.9);
      both((s) => { k.coat(INK.white, ROLE.charge).at(4.85, 0.70, s * 0.30, 0, s * 0.5, -0.35).box(0.42, 0.06, 0.12, 0); });
      return k;
    },
  },

  // A broken wheel. You can see the planet through it.
  station: {
    nose: 2.7, stern: -2.7, deck: 0.4, part: 0.9, half: 2.9, bow: 3.3, tail: -3.3, sockets: true, chunks: 26,
    build(k) {
      k.coat(...GRAPHITE).at(0, 0.18, 0).box(6.0, 0.34, 1.35, 0.1);
      k.coat(...DECK).at(0, 0.34, 0).box(5.7, 0.12, 1.15, 0.03);
      const coats = [BONE, SLATE, BONE, RUST, SAND, BONE, SLATE];
      // Seven rooms of ten survive; bare ribs show where the rest were.
      [0.35, 0.98, 1.65, 2.95, 3.6, 4.25, 5.6].forEach((a, i) => {
        const n = 4, w = 0.27, out: [number, number][] = [];
        for (let j = 0; j <= n; j++) { const t = a - w + (j / n) * w * 2; out.push([Math.cos(t) * 3.2, Math.sin(t) * 3.2]); }
        for (let j = n; j >= 0; j--) { const t = a - w + (j / n) * w * 2; out.push([Math.cos(t) * 2.25, Math.sin(t) * 2.25]); }
        const tip = i === 3 ? 0.10 : i === 6 ? -0.12 : 0;
        k.coat(...coats[i]!).at(0, 0.05 + tip, 0, -Math.PI / 2, tip, 0).slab(out, 0.62);
        k.coat(...GRAPHITE).at(Math.cos(a) * 2.72, 0.38 + tip, -Math.sin(a) * 2.72, 0, a, 0).box(0.5, 0.1, 0.8, 0.03);
        for (let j = 0; j < 4; j++) {
          const t = a - 0.2 + j * 0.133;
          k.coat(0xffffff, ROLE.window, (i * 4 + j) * 0.19 % 1).at(Math.cos(t) * 3.05, 0.37 + tip, -Math.sin(t) * 3.05, 0, t, 0).box(0.12, 0.03, 0.16, 0);
        }
      });
      k.coat(INK.brick).at(0, 0.05, 0);
      for (const [from, len] of [[2.0, 0.65], [4.55, 0.75], [6.0, 0.6]] as const) {
        k.at(0, 0.18, 0).ring(2.95, 0.05, 10, 5, len, -from - len).at(0, -0.12, 0).ring(2.5, 0.05, 10, 5, len, -from - len);
      }
      both((s) => {
        k.coat(...SLATE).at(1.0, 0.1, s * 1.5, 0, s * 0.5, 0).box(0.24, 0.2, 1.9, 0.05);
        k.coat(...SLATE).at(-1.2, 0.1, s * 1.5, 0, -s * 0.35, 0).box(0.24, 0.2, 1.9, 0.05);
      });
      // A torn solar wing, hanging on by a hinge.
      k.coat(INK.plum, ROLE.paint).at(-0.3, 0.55, -3.3, 0.35, 0.3, 0.12).box(1.9, 0.05, 0.9, 0.01);
      k.coat(INK.steel); for (let i = 0; i < 4; i++) k.at(-0.95 + i * 0.44, 0.6 + (i - 1.5) * 0.05, -3.3 + (1.5 - i) * 0.13, 0.35, 0.3, 0.12).box(0.04, 0.06, 0.9, 0);
      return k;
    },
  },

  // A thrown knife with a cockpit-shaped hole where nobody sits.
  drone: {
    nose: 0.75, stern: -0.75, deck: 0.18, part: 0.85, half: 0.9, bow: 1.3, tail: -1.0, sockets: false, chunks: 10,
    build(k) {
      k.loft([{ x: -0.9, deck: 0.3, wide: 0.45, top: 0.16, drop: 0.12, keel: -0.2 }, { x: 0.3, deck: 0.38, wide: 0.5, top: 0.18, drop: 0.12, keel: -0.24 }, { x: 1.25, deck: 0.06, wide: 0.1, top: 0.06, drop: 0.05, keel: -0.08 }], [DECK, LACQUER, LACQUER, GRAPHITE, GRAPHITE]);
      k.coat(...LACQUER); wing(k, -0.7, 0.55, 0.4, -1.15, -0.35, 1.25, 0.02, 0.1, -0.25);
      k.coat(...GRAPHITE); wing(k, -1.0, -0.25, 1.05, -1.18, -0.33, 1.32, -0.14, 0.14, -0.25);
      both((s) => { k.coat(INK.white, ROLE.tint).at(0.02, 0.02, s * 0.86, -s * 0.25, s * 0.82, 0).box(1.05, 0.05, 0.05, 0); });
      return k;
    },
  },

  // A pipe with a warhead in it. The bomb and the engine are the files themselves.
  missile: {
    nose: 0.95, stern: -0.75, deck: 0.04, part: 0.9, half: 0.6, bow: 1.25, tail: -1.0, sockets: false, chunks: 8,
    build(k) {
      k.coat(...LACQUER).at(-0.95, 0, 0, 0, 0, -Math.PI / 2).lathe([[0, 0], [0.26, 0], [0.34, 0.12], [0.34, 1.45], [0.24, 1.75], [0, 1.95]], 12);
      k.coat(...GRAPHITE).at(-0.2, 0, 0, 0, 0, -Math.PI / 2).lathe([[0.355, 0], [0.355, 0.16]], 12);
      k.coat(INK.white, ROLE.tint).at(0.42, 0, 0, 0, 0, -Math.PI / 2).lathe([[0.35, 0], [0.35, 0.07]], 12);
      k.coat(...LACQUER); wing(k, -0.95, -0.3, 0.3, -1.25, -0.8, 0.78, 0.0, 0.07);
      return k;
    },
  },

  // Rocks and moons are stone all over; the deck is a levelled patch the files are bolted to.
  rock: {
    nose: 0.95, stern: -0.95, deck: 0.62, part: 0.9, half: 1.25, bow: 1.4, tail: -1.4, sockets: false, chunks: 14,
    build(k) {
      const lump = (p: THREE.Vector3): THREE.Vector3 => {
        const r = 1.32 + 0.20 * Math.sin(p.x * 3.1 + p.z * 2.0) * Math.cos(p.y * 2.7 + p.x) + 0.13 * Math.sin(p.z * 5.3 + p.y * 4.1) - 0.10 * Math.cos(p.x * 6.0 - p.z * 4.0);
        p.multiplyScalar(r); p.y = Math.min(p.y * 0.82, 0.60); p.x *= 1.08;
        return p;
      };
      return k.coat(INK.stone, ROLE.rock).at(0, 0, 0).stone(new THREE.IcosahedronGeometry(1, 2), lump);
    },
  },
  moon: {
    nose: 1.7, stern: -1.7, deck: 1.30, part: 1.05, half: 2.75, bow: 2.8, tail: -2.8, sockets: false, chunks: 26,
    build(k) {
      const craters: [number, number, number, number][] = [[0.55, 0.55, 0.62, 0.36], [-0.75, 0.35, 0.55, 0.30], [-0.15, 0.35, 0.92, 0.26], [0.85, 0.42, -0.25, 0.25], [-0.5, 0.65, -0.62, 0.34], [0.25, 0.05, 0.98, 0.20], [-0.95, 0.1, -0.1, 0.24], [0.7, 0.1, 0.72, 0.17], [0.35, 0.6, -0.72, 0.22]];
      const holes = craters.map(([x, y, z, r]) => ({ at: new THREE.Vector3(x, y, z).normalize(), r }));
      const pit = (p: THREE.Vector3): THREE.Vector3 => {
        let r = 2.72 + 0.06 * Math.sin(p.x * 7.0 + p.z * 5.0) * Math.cos(p.y * 6.0);
        for (const h of holes) {
          const d = p.distanceTo(h.at) / h.r;
          if (d < 1) r -= 0.24 * (1 - d * d * d); else if (d < 1.4) r += 0.10 * (1 - Math.abs(d - 1.15) / 0.25) * (d > 0.9 ? 1 : 0);
        }
        p.multiplyScalar(r); p.y = Math.min(p.y - 0.9, 1.28);
        return p;
      };
      k.coat(INK.sand, ROLE.rock).at(0, 0, 0).stone(new THREE.IcosahedronGeometry(1, 11), pit);
      return k.coat(INK.graphite).at(0, 1.26, 0).box(3.9, 0.10, 1.5, 0.04);
    },
  },

  // One file adrift, in the wire bracket the terminal would draw round it.
  loose: {
    nose: 0.55, stern: -0.55, deck: -0.42, part: 1.0, half: 0.85, bow: 0.95, tail: -0.95, sockets: false, chunks: 8,
    build(k) {
      k.coat(INK.steel);
      for (const x of [1, -1]) for (const z of [1, -1]) for (const y of [1, -1]) {
        const [cx, cy, cz] = [x * 0.82, y * 0.62, z * 0.92];
        k.at(cx - x * 0.13, cy, cz).box(0.26, 0.05, 0.05, 0).at(cx, cy - y * 0.13, cz).box(0.05, 0.26, 0.05, 0).at(cx, cy, cz - z * 0.13).box(0.05, 0.05, 0.26, 0);
      }
      return k;
    },
  },
};

// Ships of one hull that do different things. Each wears one big thing nobody else has, so a board of three discs reads as
// three ships before any folder is opened. `sign` is the file that made the name, for pictures that only know the files.
interface Insignia { hull: HullKind; sign: readonly FileKind[]; build(k: Kit): Kit }
const INSIGNIA: Record<string, Insignia> = {
  // Two locking bars across the ring, clamped shut at both ends.
  VAULT: { hull: 'warden', sign: ['lock'], build(k) {
    both((s) => {
      k.coat(...SLATE).at(0, 0.62, s * 1.62).box(6.5, 0.34, 0.46, 0.08);
      k.coat(...RUST);
      for (const x of [-2.1, 0, 2.1]) k.at(x, 0.62, s * 1.62).box(0.34, 0.44, 0.58, 0.06);
      for (const x of [-3.15, 3.15]) k.coat(...BRICK).at(x, 0.5, s * 1.62).box(0.62, 0.8, 0.84, 0.12);
      k.coat(INK.steel); for (const x of [-3.15, 3.15]) k.at(x, 0.9, s * 1.62).drum(0.2, 0.12, 10);
    });
    return k;
  } },
  // A print gantry: rails down both sides, an arch over the spine and a hot nozzle hanging from it.
  PRINTER: { hull: 'warden', sign: ['forge'], build(k) {
    both((s) => {
      k.coat(...GRAPHITE).at(-0.2, 0.36, s * 2.42).box(5.0, 0.24, 0.3, 0.05);
      k.coat(...RUST).at(-0.7, 1.16, s * 2.42).box(0.52, 1.7, 0.36, 0.08);
      k.coat(...BONE).at(-0.7, 0.55, s * 2.42).box(0.9, 0.34, 0.5, 0.08);
    });
    k.coat(...RUST).at(-0.7, 2.06, 0).box(0.42, 0.34, 5.3, 0.08);
    k.coat(...BONE).at(-0.7, 2.06, 1.35).box(0.66, 0.56, 0.8, 0.08);
    k.coat(INK.steel).at(-0.7, 1.5, 1.35).drum(0.12, 0.4, 10, 0.2, 0.02);
    k.coat(INK.molten, ROLE.glow).at(-0.7, 1.44, 1.35).ball(0.11, 8);
    k.coat(INK.white, ROLE.tint).at(-0.47, 2.06, -0.6).box(0.03, 0.1, 2.6, 0);
    return k;
  } },
  // Three necks and three heads.
  HYDRA: { hull: 'warden', sign: ['fan'], build(k) {
    for (const a of [-0.62, 0, 0.62]) {
      const [c, d] = [Math.cos(a), Math.sin(a)], out = (r: number, y: number): [number, number, number] => [c * r, y, d * r];
      k.coat(...GRAPHITE).at(0, 0, 0).pipe([out(2.3, 0.0), out(2.95, 0.34), out(3.6, 0.34), out(4.1, 0.1)], 0.21, 8);
      k.coat(...RUST);
      for (const r of [2.75, 3.3]) k.at(...out(r, r < 3 ? 0.26 : 0.37), 0, -a, 0).box(0.16, 0.56, 0.56, 0.1);
      k.coat(...BONE).at(...out(4.35, 0.08), 0, -a, -0.12).slab([[-0.42, -0.26], [0.32, -0.2], [0.85, 0.02], [0.24, 0.28], [-0.42, 0.24]], 0.6);
      k.coat(INK.white, ROLE.charge).at(...out(4.72, 0.24), 0, -a, -0.4).box(0.3, 0.06, 0.3, 0);
    }
    return k;
  } },
  // It drags a chain: whatever hits it, lands on somebody else.
  VOODOO: { hull: 'warden', sign: ['link'], build(k) {
    k.coat(...GRAPHITE).at(-2.75, 0.2, 0).box(0.6, 0.6, 1.1, 0.1);
    for (let i = 0; i < 6; i++) {
      const x = -3.3 - i * 0.56, sway = Math.sin(i * 1.1) * 0.34, y = 0.12 - i * 0.05;
      k.coat(...(i % 2 ? SLATE : BONE)).at(x, y, sway, i % 2 ? 1.35 : 0.2, Math.cos(i * 1.1) * -0.5, 0)
        .pipe(Array.from({ length: 12 }, (_, j): [number, number, number] => { const a = (j / 12) * TAU; return [Math.cos(a) * 0.44, 0, Math.sin(a) * 0.27]; }), 0.11, 7, true);
    }
    // At the end of it, a pin.
    k.coat(...RUST).at(-6.75, -0.2, -0.2).ball(0.36, 12);
    return k.coat(INK.steel).at(-7.0, -0.2, -0.2, 0, 0.1, Math.PI / 2).drum(0.09, 0.95, 8, 0.01, 0);
  } },
  // A second pair of blades beside the lance.
  TWIN: { hull: 'lancer', sign: ['gun', 'gun'], build(k) {
    both((s) => {
      k.coat(...GRAPHITE).at(1.2, 0.02, s * 1.32, 0, s * 0.16, 0).box(1.5, 0.34, 0.3, 0.07);
      k.coat(...RUST).at(2.0, 0.0, s * 1.55, Math.PI / 4, 0, -Math.PI / 2).lathe([[0.27, -0.1], [0.27, 0.1]], 4);
      k.coat(INK.steel, ROLE.paint).at(2.75, 0.0, s * 1.55, Math.PI / 4, 0, -Math.PI / 2).lathe([[0, -1.0], [0.23, -0.85], [0.19, 0.2], [0, 1.15]], 4);
    });
    return k;
  } },
  // Two accelerator rails far out past the nose, held together by hoops.
  RAILER: { hull: 'lancer', sign: ['rail'], build(k) {
    both((s) => {
      k.coat(...BONE).at(3.9, 0.08, s * 0.62).box(4.6, 0.26, 0.17, 0.05);
      k.coat(INK.white, ROLE.charge).at(4.0, 0.1, s * 0.51).box(4.2, 0.08, 0.05, 0);
      k.coat(INK.steel).at(6.2, 0.08, s * 0.58, 0, s * 0.3, 0).box(0.42, 0.2, 0.14, 0.04);
    });
    for (const x of [2.5, 3.6, 4.7]) k.coat(...RUST).at(x, 0.08, 0, 0, 0, Math.PI / 2).ring(0.74, 0.13, 14, 6);
    return k;
  } },
  // A revolver of six barrels round the lance, always turning.
  GATLING: { hull: 'lancer', sign: ['clock'], build(k) {
    k.moving(ANIM.spinX, 0, 0, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      k.coat(INK.steel, ROLE.paint).at(2.3, Math.cos(a) * 0.62, Math.sin(a) * 0.62, 0, 0, -Math.PI / 2).drum(0.17, 2.1, 8, 0.17, 0.03);
      k.coat(0x0b0e12).at(4.41, Math.cos(a) * 0.62, Math.sin(a) * 0.62, 0, 0, -Math.PI / 2).lathe([[0.1, 0], [0, 0.01]], 8);
    }
    for (const x of [2.55, 3.95]) k.coat(...RUST).at(x, 0, 0, 0, 0, Math.PI / 2).ring(0.66, 0.2, 18, 6);
    return k.moving(ANIM.none);
  } },
  // A racing spoiler, on a brick.
  HASTY: { hull: 'barge', sign: ['clock'], build(k) {
    both((s) => {
      k.coat(...GRAPHITE).at(-2.95, 1.25, s * 1.25, 0, 0, 0.35).box(0.34, 1.5, 0.2, 0.05);
      k.coat(...RUST).at(-3.3, 1.95, s * 2.25).slab([[-0.62, -0.42], [0.62, -0.18], [0.4, 0.42], [-0.72, 0.5]], 0.18);
    });
    k.coat(...BONE).at(-3.3, 1.98, 0, 0, 0, 0.12).box(1.0, 0.16, 4.5, 0.04);
    k.coat(...RUST).at(-3.02, 2.1, 0, 0, 0, 0.12).box(0.24, 0.05, 4.2, 0);
    return k.coat(INK.white, ROLE.tint).at(-3.82, 1.94, 0).box(0.04, 0.1, 4.2, 0);
  } },
  // A broadside.
  ARSENAL: { hull: 'liner', sign: ['gun', 'gun', 'gun'], build(k) {
    both((s) => {
      for (let i = 0; i < 4; i++) {
        const x = -2.3 + i * 1.35;
        k.coat(...RUST).at(x, 0.12, s * 1.78).drum(0.42, 0.34, 10, 0.34);
        k.coat(INK.steel, ROLE.paint).at(x + 0.1, 0.32, s * 1.95, s * 1.42, s * -0.42, 0)
          .lathe([[0.14, 0], [0.14, 0.95], [0.23, 1.0], [0.23, 1.3], [0.1, 1.3], [0, 1.1]], 8);
      }
    });
    return k;
  } },
  // Tail feathers, fanned.
  MAGPIE: { hull: 'needle', sign: ['hook'], build(k) {
    for (let i = 0; i < 5; i++) {
      const a = (i - 2) * 0.34, long = 2.5 - Math.abs(i - 2) * 0.32;
      k.coat(...(i % 2 ? BONE : GRAPHITE)).at(-2.1, 0.12 + (i % 2) * 0.09, 0, -Math.PI / 2, a, 0)
        .slab([[-long, -0.26], [-long + 0.36, -0.36], [0, -0.12], [0, 0.12], [-long + 0.36, 0.36], [-long, 0.26]], 0.09);
    }
    return k.coat(...RUST).at(-2.15, 0.16, 0).drum(0.36, 0.2, 12);
  } },
  // A plough for a face.
  RAMMER: { hull: 'needle', sign: ['engine'], build(k) {
    k.coat(...RUST).at(3.35, -0.02, 0, -Math.PI / 2, 0, 0).slab([[-0.75, -1.45], [-0.1, -1.05], [1.15, 0], [-0.1, 1.05], [-0.75, 1.45], [-0.35, 0]], 0.62);
    k.coat(...BONE).at(3.5, 0.33, 0, -Math.PI / 2, 0, 0).slab([[-0.35, -0.95], [0.92, 0], [-0.35, 0.95], [0.1, 0]], 0.1);
    both((s) => { k.coat(...GRAPHITE).at(2.3, -0.02, s * 0.62, 0, s * -0.25, 0).box(1.3, 0.3, 0.26, 0.06); });
    return k;
  } },
};
const wears = (name: string, hull: HullKind): string | null => (INSIGNIA[name]?.hull === hull ? `mark:${name}` : null);

/** The same, worked out from a folder: a picture is asked for by hull and files, not by name. */
export function markFor(hull: HullKind, files: readonly FileKind[]): string | null {
  for (const [name, m] of Object.entries(INSIGNIA)) {
    if (m.hull === hull && m.sign.every((k) => files.filter((f) => f === k).length >= m.sign.filter((o) => o === k).length)) return `mark:${name}`;
  }
  return null;
}

/** The bracket a machine stands in, and what is left when it is gone. Unit-sized; drawn at the slot's scale. */
function socketGeometry(): Work<THREE.BufferGeometry> {
  const k = new Kit();
  k.coat(INK.graphite).at(0, 0.03, 0.62).box(0.92, 0.08, 0.10, 0.02).at(0, 0.03, -0.62).box(0.92, 0.08, 0.10, 0.02);
  k.at(0.43, 0.03, 0).box(0.08, 0.08, 1.2, 0.02).at(-0.43, 0.03, 0).box(0.08, 0.08, 1.2, 0.02);
  k.coat(0x0b0e12).at(0, 0.0, 0).box(0.8, 0.03, 1.16, 0);
  k.coat(INK.steel);
  for (const x of [1, -1]) for (const z of [1, -1]) k.at(x * 0.27, 0.0, z * 0.4).drum(0.07, 0.09, 6, 0.06, 0.02);
  k.coat(INK.white, ROLE.tint).at(0, 0.03, 0).box(0.22, 0.02, 0.05, 0).at(0, 0.03, 0).box(0.05, 0.02, 0.22, 0);
  return k.build({ chunks: 1, reach: 0.3 });
}

function hullGeometry(kind: HullKind): Work<THREE.BufferGeometry> {
  const spec = SPECS[kind];
  return spec.build(new Kit()).build({ chunks: spec.chunks, reach: isStone(kind) ? 0.8 : 0.9, maxEdge: 0.8 });
}
const isStone = (kind: HullKind): boolean => kind === 'rock' || kind === 'moon';

/**
 * Every model once, shared by all who draw ships. Baking them all takes over a second, so it can be done in slices: a
 * model that is half built when somebody needs it is finished on the spot.
 */
class Models {
  private readonly recipes = new Map<string, () => Work<THREE.BufferGeometry>>([
    ['socket', socketGeometry],
    ...(Object.keys(FILES) as FileKind[]).map((k) => [k, () => partGeometry(k)] as const),
    ...(Object.keys(SPECS) as HullKind[]).map((k) => [`hull:${k}`, () => hullGeometry(k)] as const),
    ...Object.entries(INSIGNIA).map(([name, m]) => [`mark:${name}`, () => m.build(new Kit()).build({ chunks: 8, reach: 0.6, maxEdge: 0.8 })] as const),
  ]);
  private readonly done = new Map<string, THREE.BufferGeometry>();
  private readonly begun = new Map<string, Work<THREE.BufferGeometry>>();
  /** In the order they are needed: the title and the first battle, then the common ships, then the bosses. */
  readonly order: readonly string[];

  constructor() {
    const first = ['socket', 'hull:tug', 'hull:lancer', 'plate', 'gun', 'engine', 'you', 'update', 'bomb', 'hull:missile', 'hull:rock', 'clock', 'hull:loose'];
    const last = ['hull:station', 'hull:carrier', 'hull:foundry', 'hull:server'];
    this.order = [...first, ...[...this.recipes.keys()].filter((k) => !first.includes(k) && !last.includes(k)), ...last];
  }

  get(name: string): THREE.BufferGeometry {
    while (!this.work(name, Infinity)) { /* runs to the end in one go */ }
    return this.done.get(name)!;
  }

  /** Work on one model until `until` (performance.now). True when it is there. */
  work(name: string, until: number): boolean {
    if (this.done.has(name)) return true;
    let job = this.begun.get(name);
    if (!job) {
      const recipe = this.recipes.get(name);
      if (!recipe) throw new Error(`no model ${name}`);
      this.begun.set(name, job = recipe());
    }
    do {
      const step = job.next();
      if (!step.done) continue;
      this.done.set(name, step.value);
      this.begun.delete(name);
      return true;
    } while (performance.now() < until);
    return false;
  }
}
export const models = new Models();

// ---------------------------------------------------------------- views: what is on screen, eased toward the State

interface PartView {
  file: FileInst;
  seed: number;
  x: number; size: number;         // where it stands on the deck, easing toward its slot
  since: number;                   // seconds since it was slammed in; below 0 it is still on its way here
  lastT: number;                   // to notice that it just acted
  recoil: number; spin: number; heat: number; hover: number; flash: number;
}
interface Scar { x: number; size: number; heat: number }

interface BodyView {
  id: number;
  kind: HullKind;
  spec: HullSpec;
  mark: string | null;                     // the model of its insignia
  seed: number;
  body: Body;
  parts: PartView[];
  slotX: number[]; slotSize: number[];     // eased, per slot
  scars: Scar[];
  hold: number;                            // seconds until the row closes a gap
  fromX: number; fromZ: number;            // the plane position one tick ago
  at: THREE.Vector3;                       // as drawn
  speed: THREE.Vector2;                    // as drawn, units per second
  yaw: number; roll: number; pitch: number;
  knock: THREE.Vector3; knockSpeed: THREE.Vector3;
  was: Faction; now: Faction; front: number;
  flash: number; heat: number; sear: number; frost: number; hover: number;
  popped: number;                          // seconds since its bubble burst
  age: number;                             // seconds on screen; Infinity if it was there from the start
  warp: boolean;                           // arrives from outside the arena
  falling: number;                         // seconds since it let go of its orbit; 0 = it has not
  matrix: THREE.Matrix4;
}
/** A thing that is gone, flying apart. */
interface Wreckage { model: string; matrix: THREE.Matrix4; age: number; life: number; throw: number; seed: number; spin: number; wipe: THREE.Vector4; lamps: number }

const SLAM = 0.10;                 // seconds a machine takes to come down on its socket
const NOWHERE = 99;                // a wipe front no hull reaches
const LAMPS_OUT = 2.8;             // seconds until the last window of a wreck is dark
const ease = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const nearestTurn = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const seedOf = (id: number): number => (id * 0.6180339) % 1;

function factionOf(s: State, b: Body): Faction {
  if (isWhite(b)) return FACTION.white;
  if (b.id === s.youBody) return FACTION.you;
  if (b.freed) return FACTION.freed;
  if (b.target === s.youBody && rams(s, b)) return FACTION.threat;
  const maker = bodyById(s, b.owner);
  if (b.hull === 'missile' && b.target !== null) return maker && !b.turned ? (factionOf(s, maker) === FACTION.freed ? FACTION.freed : maker.id === s.youBody ? FACTION.you : FACTION.threat) : FACTION.you;
  return FACTION.neutral;
}

/** Fill `x` and `size` with the row of slots, nose first: full ones share the deck, free ones squeeze up behind them. */
export function layout(spec: HullSpec, slots: number, full: number, x: number[], size: number[]): void {
  const free = Math.max(0, slots - full), length = spec.nose - spec.stern;
  const showFree = spec.sockets ? free : 0;
  const pitch = Math.min(spec.part * 1.0, length / Math.max(1, full + showFree * 0.55));
  const rest = showFree ? Math.min(pitch * 0.8, (length - pitch * full) / showFree) : 0;
  // Things without sockets carry their files in the middle.
  let at = spec.sockets ? spec.nose : (spec.nose + spec.stern) / 2 + (pitch * full) / 2;
  for (let i = 0; i < slots; i++) {
    const w = i < full ? pitch : rest;
    x[i] = at - w / 2;
    size[i] = w;
    at -= w;
  }
}

export function createHulls(ctx: RenderCtx): HullLayer {
  const group = new THREE.Group();
  group.name = 'hulls';
  const machine = machineMaterial(), flameMat = flameMaterial(), bubbleMat = bubbleMaterial(), shadeMat = shadeMaterial();

  // Wreckage shows its insides, a ship that is whole must not: along every silhouette the far side would peek through.
  const looks = { ship: machine, wreck: machineMaterial(THREE.DoubleSide), ghost: ghostMaterial() };
  const pools = new Map<string, Pool>();
  const pool = (name: string, look: keyof typeof looks = 'ship'): Pool => {
    const key = look === 'ship' ? name : `${look} ${name}`;
    let p = pools.get(key);
    if (!p) {
      p = new Pool(models.get(name), looks[look], name === 'socket' ? 320 : look === 'ghost' || name.includes(':') ? 48 : 160);
      if (look === 'ghost') p.mesh.renderOrder = 4;
      pools.set(key, p);
      group.add(p.mesh);
    }
    return p;
  };
  const flameModel = flameGeometry(), bubbleModel = bubbleGeometry(), shadeModel = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const flames = new Pool(flameModel, flameMat, 96, ['iFlame']), bubbles = new Pool(bubbleModel, bubbleMat, 48, ['iBubble']), shades = new Pool(shadeModel, shadeMat, 64, ['iShade']);
  shades.mesh.renderOrder = -1; flames.mesh.renderOrder = 5; bubbles.mesh.renderOrder = 6;
  group.add(shades.mesh, flames.mesh, bubbles.mesh);

  // ---- views
  const views = new Map<number, BodyView>();
  let falling: BodyView[] = [], wreckage: Wreckage[] = [];
  const late = new Map<number, number>();          // files on their way to a new hull: seconds until they land there
  let warmed = 0;
  let clock = 0;                                   // Frame.time, for the drawing helpers

  function restYaw(s: State, b: Body): number {
    const seed = seedOf(b.id);
    if (b.id === s.youBody || b.freed) return (seed - 0.5) * 0.3;
    if (b.hull === 'rock') return seed * TAU;
    if (b.hull === 'moon' || b.hull === 'loose') return (seed - 0.5) * 0.5;
    if (b.hull === 'station') return 0.12;
    return (seed - 0.5) * 1.3 + (seed > 0.5 ? Math.PI : 0);
  }
  function wantedYaw(s: State, b: Body, at: THREE.Vector3, current: number): number {
    if (b.hull === 'rock' || b.hull === 'moon') return current;
    const flight = b.id === s.youBody && s.act?.action.type === 'fly' ? s.act.action : null;
    const goal = flight ?? bodyById(s, b.target) ?? (isWhite(b) ? bodyById(s, s.youBody) : undefined);
    if (!goal || Math.hypot(goal.x - at.x, goal.z - at.z) < 0.3) return current;
    return Math.atan2(-(goal.z - at.z), goal.x - at.x);
  }

  function addPart(v: BodyView, file: FileInst, index: number, settled: boolean): PartView {
    const free = v.spec.stern;
    return {
      file, seed: seedOf(file.id), x: v.slotX[index] ?? free, size: v.slotSize[index] ?? v.spec.part, since: settled ? Infinity : -(late.get(file.id) ?? 0),
      lastT: file.t, recoil: 0, spin: seedOf(file.id) * TAU, heat: 0, hover: 0, flash: 0,
    };
  }
  function addView(s: State, b: Body, settled: boolean): BodyView {
    const spec = SPECS[b.hull], faction = factionOf(s, b);
    const v: BodyView = {
      id: b.id, kind: b.hull, spec, mark: wears(b.name, b.hull), seed: seedOf(b.id), body: b, parts: [], slotX: [], slotSize: [], scars: [], hold: 0,
      fromX: b.x, fromZ: b.z, at: new THREE.Vector3(b.x, 0, b.z), speed: new THREE.Vector2(), yaw: 0, roll: 0, pitch: 0,
      knock: new THREE.Vector3(), knockSpeed: new THREE.Vector3(), was: faction, now: faction, front: NOWHERE,
      flash: 0, heat: 0, sear: 0, frost: 0, hover: 0, popped: Infinity, age: settled ? Infinity : 0,
      warp: !settled && isShip(b), falling: 0, matrix: new THREE.Matrix4(),
    };
    v.yaw = wantedYaw(s, b, v.at, restYaw(s, b));
    layout(spec, b.slots, b.files.length, v.slotX, v.slotSize);
    v.parts = b.files.map((f, i) => addPart(v, f, i, true));
    pose(v, 0);
    views.set(b.id, v);
    return v;
  }

  /** Line the views up with the state: who is here, and which machines stand on them in what order. */
  function sync(s: State): void {
    for (const b of s.bodies) {
      const v = views.get(b.id) ?? addView(s, b, false);
      v.body = b;
      let same = v.parts.length === b.files.length;
      for (let i = 0; same && i < b.files.length; i++) same = v.parts[i]!.file.id === b.files[i]!.id;
      if (same) for (let i = 0; i < b.files.length; i++) v.parts[i]!.file = b.files[i]!;
      else {
        const old = new Map(v.parts.map((p) => [p.file.id, p]));
        if (b.files.length > v.parts.length) v.hold = 0;       // room is needed at once
        v.parts = b.files.map((f, i) => {
          const p = old.get(f.id) ?? addPart(v, f, i, false);
          p.file = f;
          return p;
        });
      }
      const faction = factionOf(s, b);
      if (faction !== v.now) { v.was = v.now; v.now = faction; v.front = v.spec.bow + 0.4; }
    }
    late.clear();
    if (views.size > s.bodies.length) for (const id of views.keys()) if (!bodyById(s, id)) views.delete(id);
  }

  // ---- motion
  const euler = new THREE.Euler(0, 0, 0, 'YZX'), turn = new THREE.Quaternion(), scale = new THREE.Vector3(), place = new THREE.Vector3();

  function pose(v: BodyView, time: number): void {
    const calm = (1 - v.frost) * (ctx.reducedMotion ? 0.3 : 1);
    const heavy = v.spec.half > 2.4 ? 0.45 : 1;
    const bob = Math.sin(time * 1.15 + v.seed * 20) * 0.07 * calm * heavy;
    const sway = Math.sin(time * 0.8 + v.seed * 33) * 0.035 * calm * heavy;
    const drowse = v.now === FACTION.neutral && isShip(v.body) && v.kind !== 'station' ? 0.13 : 0;   // nobody at the helm
    const sinking = v.body.ttl !== null && v.body.ttl <= 3 * BEAT ? 1 - v.body.ttl / (3 * BEAT) : 0;
    place.copy(v.at).add(v.knock);
    place.y = bob + v.knock.y - sinking * sinking * 2.4;
    let grow = v.age < 0.4 ? 0.3 + 0.7 * (1 - (1 - v.age / 0.4) ** 3) : 1, stretch = 1;
    if (v.warp && v.age < 1.1) {
      const u = 1 - (1 - v.age / 1.1) ** 4;
      grow = 1; stretch = 1 + (1 - u) * 1.6;
      place.x -= Math.cos(v.yaw) * (1 - u) * 16; place.z += Math.sin(v.yaw) * (1 - u) * 16;
    }
    if (v.falling > 0) {
      const t = v.falling;
      place.y -= 2.4 + t * 3 + t * t * 7; place.z -= t * t * 5;
      grow *= Math.max(0.001, 1 - t / 1.9);
    }
    euler.set(v.roll + sway + drowse, v.yaw, v.pitch + sinking * -0.25 - v.falling * 0.5);
    turn.setFromEuler(euler);
    v.matrix.compose(place, turn, scale.set(grow * stretch, grow, grow));
  }

  function move(v: BodyView, s: State, f: Frame): void {
    const dt = f.dt, b = v.body;
    v.age += dt;
    const running = s.act !== null && !s.over;
    const x = running ? v.fromX + (b.x - v.fromX) * f.alpha : b.x, z = running ? v.fromZ + (b.z - v.fromZ) * f.alpha : b.z;
    const k = ease(24, dt), wasX = v.at.x, wasZ = v.at.z;
    v.at.x += (x - v.at.x) * k; v.at.z += (z - v.at.z) * k;
    if (dt > 0) {
      const q = ease(9, dt);
      v.speed.x += ((v.at.x - wasX) / dt - v.speed.x) * q; v.speed.y += ((v.at.z - wasZ) / dt - v.speed.y) * q;
    }
    const agile = isShip(b) ? 4.5 : 9;
    const wanted = v.frost > 0.5 ? v.yaw : b.hull === 'rock' ? v.yaw + 0.05 * dt * (0.3 + f.flow) : wantedYaw(s, b, v.at, v.yaw);
    const off = nearestTurn(wanted - v.yaw), step = b.hull === 'rock' ? off : off * ease(agile, dt);
    v.yaw += step;
    // Lean into turns and flight: visual only. Forward and sideways speed, as the ship feels them.
    const c = Math.cos(v.yaw), sn = Math.sin(v.yaw);
    const ahead = v.speed.x * c - v.speed.y * sn, aside = v.speed.x * sn + v.speed.y * c;
    const flies = b.id === s.youBody || !isShip(b);
    const rollTo = clampTo(off * 0.55 + (flies ? aside * 0.05 : 0), 0.42), pitchTo = flies && isShip(b) ? clampTo(-ahead * 0.018, 0.14) : 0;
    v.roll += (rollTo - v.roll) * ease(6, dt); v.pitch += (pitchTo - v.pitch) * ease(5, dt);
    // A stiff spring brings a struck ship back to its place.
    const h = Math.min(dt, 0.04);
    v.knockSpeed.addScaledVector(v.knock, -190 * h).multiplyScalar(Math.exp(-11 * h));
    v.knock.addScaledVector(v.knockSpeed, h);
  }
  const clampTo = (v: number, most: number): number => Math.max(-most, Math.min(most, v));
  const kick = (v: BodyView, dx: number, dy: number, dz: number): void => { v.knockSpeed.x += dx; v.knockSpeed.y += dy; v.knockSpeed.z += dz; };

  // ---- drawing
  const act = new THREE.Vector4(), fx = new THREE.Vector4(), wipe = new THREE.Vector4(), more = new THREE.Vector4(), flame = new THREE.Vector4(), bubble = new THREE.Vector4(), shade = new THREE.Vector4();
  const local = new THREE.Matrix4(), world = new THREE.Matrix4(), tilt = new THREE.Matrix4();

  /** How many of its windows are lit. */
  const lampsOf = (b: Body, yours: boolean): number => (b.crew > 0 ? Math.min(0.86, 0.5 + b.crew / 1200) : yours ? 0.6 : 0);

  function drawBody(v: BodyView, s: State, f: Frame): void {
    const { spec, body: b } = v, dt = f.dt;
    pose(v, f.time);
    const length = spec.bow - spec.tail;
    if (v.front < NOWHERE) {
      v.front -= dt * (length + 1) / (isShip(b) ? 0.9 : 0.35);
      if (v.front < spec.tail - 0.4) { v.front = NOWHERE; v.was = v.now; }
    }
    const share = lampsOf(b, b.id === s.youBody) * (1 - clamp01(v.falling / 1.5));
    const sinking = b.ttl !== null && b.ttl <= 3 * BEAT ? 1 - b.ttl / (3 * BEAT) : 0;
    v.flash *= Math.exp(-dt * 13); v.sear *= Math.exp(-dt * 1.6);
    v.heat = sinking * 0.75 + v.sear + (v.falling > 0 ? 0.35 : 0);
    v.frost += ((b.asleep > 0 ? 1 : 0) - v.frost) * ease(5, dt);
    v.hover += ((f.hoverBody === v.id && v.falling === 0 ? 0.45 : 0) - v.hover) * ease(14, dt);

    // The machines.
    const running = s.act !== null && !s.over ? f.alpha : 0;
    v.hold -= dt;
    if (v.hold <= 0) {
      layout(spec, b.slots, b.files.length, wantX, wantSize);
      const k = v.slotX.length ? ease(13, dt) : 1;
      for (let i = 0; i < b.slots; i++) {
        v.slotX[i] = v.slotX[i]! + (wantX[i]! - v.slotX[i]!) * k;
        v.slotSize[i] = v.slotSize[i]! + (wantSize[i]! - v.slotSize[i]!) * k;
      }
    }
    let loudest = 0;
    const armed = bodyById(s, b.target) !== undefined && b.asleep === 0;
    const dug = s.act && s.act.dig > 0 && (s.act.action.type === 'move' || s.act.action.type === 'drop') ? s.act.action.file : -1;
    for (let i = 0; i < v.parts.length; i++) {
      const p = v.parts[i]!, file = p.file, def = FILES[file.kind];
      const slot = v.hold > 0 ? nearestSlot(v, p) : i;
      p.x += (v.slotX[slot]! - p.x) * ease(13, dt); p.size += (Math.min(spec.part, v.slotSize[slot]!) - p.size) * ease(13, dt);
      p.since += dt;
      if (p.since < 0) continue;                           // still in the air: fx carries it
      const fast = i > 0 && v.parts[i - 1]!.file.kind === 'clock' ? 2 : 1;
      const weapon = WEAPONS.has(file.kind);
      if (weapon && file.t > p.lastT + BEAT / 2 && p.since > 0.2) { p.recoil = 1; if (file.kind !== 'hook') kick(v, -Math.cos(v.yaw) * 2.4, 0, Math.sin(v.yaw) * 2.4); }
      p.lastT = file.t;
      p.recoil *= Math.exp(-dt * 5.5); p.flash *= Math.exp(-dt * 8);
      const left = file.kind === 'shield' ? b.bubbleDown : file.t, full = (def.period ?? 0) * BEAT;
      const ticks = Math.max(0, left - (b.asleep || left <= 0 ? 0 : running * fast));
      const progress = full ? clamp01(1 - ticks / full) : 1;
      let charge = weapon && armed ? clamp01(1 - ticks / (BEAT * fast)) : 0;
      loudest = Math.max(loudest, charge);
      if (file.kind === 'bomb' && file.t > 0) {
        // A lit fuse: it blinks a little faster with every beat that is gone. `spin` is its phase, a bomb does not turn.
        p.spin += dt * Math.PI * (ctx.reducedMotion ? 1.5 : Math.min(9, 2 + 12 / (0.6 + ticks / BEAT)));
        charge = 0.12 + 0.88 * Math.max(0, Math.sin(p.spin)) ** 2;
      }
      const doomed = f.preview?.ok === true && f.preview.burns.has(file.id);
      p.heat += ((doomed ? 0.62 + 0.22 * Math.sin(f.time * 7) : 0) - p.heat) * ease(10, dt);
      p.hover += ((f.hoverFile === file.id ? 1 : 0) - p.hover) * ease(18, dt);
      p.spin += dt * (SPIN[file.kind] ?? 0) * (1 - v.frost) * (0.35 + 0.65 * f.flow) * fast;

      // Slammed in, squashed, settled.
      let high = 0, sx = 1, sy = 1, sz = 1;
      if (p.since < SLAM) { const u = p.since / SLAM; high = (1 - u * u) * 1.1; sx = sz = 0.9; sy = 1.2; }
      else if (p.since < 1.2) { const t = p.since - SLAM, q = Math.exp(-t * 7.5) * Math.cos(t * 26) * 0.42; sy = 1 - q; sx = sz = 1 + q * 0.45; }
      const s1 = p.size * (1 + 0.07 * p.hover);
      const shake = file.id === dug ? 0.05 * Math.sin(f.time * 61 + p.seed * 9) : 0;
      local.makeScale(s1 * sx, s1 * sy, s1 * sz).setPosition(p.x + shake, spec.deck + (high + 0.08 * p.hover) * p.size + Math.abs(shake), shake * 0.7);
      if (file.id === dug) local.multiply(tilt.makeRotationX(shake * 1.6));
      world.multiplyMatrices(v.matrix, local);
      act.set(charge, p.spin, p.recoil, progress);
      fx.set(Math.max(p.flash, v.flash * 0.6), p.heat + v.heat, p.hover, v.frost);
      wipe.set(v.front === NOWHERE ? NOWHERE : (v.front - p.x) / s1, v.was, v.now, 1);
      more.set(0, 0, p.seed, 0);
      pool(file.kind).push(world, act, fx, wipe, more);
      if (file.kind === 'engine' && v.frost < 0.9) {
        const speed = Math.hypot(v.speed.x, v.speed.y);
        const power = clamp01(0.28 + speed * 0.14 + (rams(s, b) ? 0.35 : 0) + v.falling);
        flame.set(v.now, power, p.seed, v.frost);
        for (const [fx0, fy, fz] of FLAMES) {
          local.makeScale(0.9 + 1.5 * power, 1.5, 1.5).setPosition(fx0, fy, fz);
          tilt.multiplyMatrices(world, local);
          flames.push(tilt, flame);
        }
      }
    }

    // Sockets: under every machine, bare where a slot is free, glowing where something was just torn out.
    const bracket = pool('socket');
    fx.set(0, v.heat, 0, v.frost); act.set(0, 0, 0, 0); more.set(0, 0, v.seed, 0);
    if (spec.sockets) {
      for (let i = 0; i < b.slots; i++) {
        const size = Math.min(1, v.slotSize[i]!);
        local.makeScale(size, 0.85, Math.min(1, 0.45 + size * 0.55)).setPosition(v.slotX[i]!, spec.deck, 0);
        wipe.set(v.front === NOWHERE ? NOWHERE : (v.front - v.slotX[i]!) / Math.max(0.1, size), v.was, v.now, 0);
        bracket.push(world.multiplyMatrices(v.matrix, local), act, fx, wipe, more);
      }
    }
    for (const scar of v.scars) {
      scar.heat -= dt * 0.55;
      if (scar.heat <= 0) continue;
      local.makeScale(scar.size * 1.02, 1.0, scar.size * 1.05).setPosition(scar.x, spec.deck + 0.02, 0);
      fx.set(0, scar.heat * 1.5, 0, 0); wipe.set(NOWHERE, v.now, v.now, 0);
      bracket.push(world.multiplyMatrices(v.matrix, local), act, fx, wipe, more);
    }
    if (v.scars.length && v.scars[0]!.heat <= 0) v.scars.shift();

    // The hull itself. A rock's cracks glow while there is a bomb inside; a big ship's heart glows before it fires.
    act.set(b.hull === 'rock' ? (has(b, 'bomb') ? 1 : 0) : b.hull === 'moon' ? 0 : loudest, f.time * 0.35 * (1 - v.frost), 0, 1);
    fx.set(v.flash, v.heat, v.hover, v.frost);
    wipe.set(v.front, v.was, v.now, share);
    pool(`hull:${b.hull}`).push(v.matrix, act, fx, wipe, more.set(0, 0, v.seed, 0));
    if (v.mark) pool(v.mark).push(v.matrix, act, fx, wipe, more);

    local.makeScale(length * 0.62, 1, spec.half * 1.35).setPosition((spec.bow + spec.tail) / 2, 0, 0);
    world.multiplyMatrices(v.matrix, local);
    world.elements[12]! -= ctx.sun.x * 3; world.elements[13]! -= 3.4; world.elements[14]! -= ctx.sun.z * 3;
    shades.push(world, shade.set(0.5 * clamp01(v.age) * (1 - sinking) * (v.falling > 0 ? 0 : 1), 0, 0, 0));

    if (v.falling > 0) {
      // Burning up: one long flame streaming back the way it came.
      flame.set(BURNING, 1, v.seed, clamp01(v.falling - 1));
      local.makeRotationZ(-1.0).setPosition(v.matrix.elements[12]!, v.matrix.elements[13]!, v.matrix.elements[14]!);
      const size = spec.half * 4.6 * (1 - v.falling / 1.9);
      flames.push(local.scale(scale.set(size * 1.7, size, size)), flame);
    }
    drawBubble(v, b, running, dt);
  }
  const wantX: number[] = [], wantSize: number[] = [];

  /** While a gap is still open a machine keeps the place it had: the slot nearest to where it stands. */
  function nearestSlot(v: BodyView, p: PartView): number {
    let best = 0;
    for (let i = 1; i < v.slotX.length; i++) if (Math.abs(v.slotX[i]! - p.x) < Math.abs(v.slotX[best]! - p.x)) best = i;
    return best;
  }

  function drawBubble(v: BodyView, b: Body, running: number, dt: number): void {
    v.popped += dt;
    const shielded = has(b, 'shield') && v.falling === 0;
    if (!shielded && v.popped > 0.5) return;
    const { spec } = v, long = (spec.bow - spec.tail) / 2 + 0.35, wide = Math.max(spec.half + 0.55, long * 0.62);
    const skin = (grow: number): THREE.Matrix4 => {
      local.makeScale(long * grow, Math.min(wide, 2.1) * grow, wide * grow).setPosition((spec.bow + spec.tail) / 2, 0.15, 0);
      return world.multiplyMatrices(v.matrix, local);
    };
    if (v.popped < 0.5) { bubble.set(v.now, 1, Math.max(0.02, v.popped / 0.5), 0); bubbles.push(skin(1), bubble); }
    if (!shielded) return;
    const formed = bubbleUp(b) ? 1 : 1 - (b.bubbleDown - running) / (FILES.shield.period! * BEAT);
    if (formed > 0.02) { bubble.set(v.now, Math.min(formed, bubbleUp(b) ? 1 : 0.97), 0, v.hover); bubbles.push(skin(1 + 0.02 * Math.sin(v.seed * 9 + clock * 1.7)), bubble); }
  }

  /** A wave that is nearly here: its ships as white light where they will stand, clearer with every beat. */
  function drawHeralds(s: State, f: Frame): void {
    for (const wave of s.waves) {
      const left = wave.at - s.tick - (s.act ? f.alpha : 0);
      if (left > HERALD || s.over) continue;
      const clear = 0.3 + 0.7 * (1 - Math.max(0, left) / HERALD);
      for (const seed of wave.bodies) if (!isStone(seed.hull)) drawHerald(s, seed, clear, f.time);
    }
  }
  function drawHerald(s: State, seed: BodySeed, clear: number, time: number): void {
    const spec = SPECS[seed.hull], you = bodyById(s, s.youBody), white = seed.files.includes('update');
    const yaw = you ? Math.atan2(-(you.z - seed.z), you.x - seed.x) : Math.PI;
    tilt.makeRotationY(yaw).setPosition(seed.x, 0, seed.z);
    act.set(0, time * 0.35, 0, 1); fx.set(clear, 0, 0, 0); more.set(0, 0, 0.5, 0);
    wipe.set(NOWHERE, FACTION.white, white || !HULLS[seed.hull].ship ? FACTION.white : FACTION.neutral, 1);
    pool(`hull:${seed.hull}`, 'ghost').push(tilt, act, fx, wipe, more);
    const mark = wears(seed.name ?? '', seed.hull);
    if (mark) pool(mark, 'ghost').push(tilt, act, fx, wipe, more);
    layout(spec, HULLS[seed.hull].slots, seed.files.length, wantX, wantSize);
    for (let i = 0; i < seed.files.length; i++) {
      const size = Math.min(spec.part, wantSize[i]!);
      local.makeScale(size, size, size).setPosition(wantX[i]!, spec.deck, 0);
      pool(seed.files[i]!, 'ghost').push(world.multiplyMatrices(tilt, local), act, fx, wipe, more);
    }
  }

  function drawWreckage(dt: number): void {
    for (const w of wreckage) {
      w.age += dt;
      w.wipe.w = w.lamps * (1 - clamp01((w.age - 0.2) / LAMPS_OUT));
      act.set(0, w.spin, w.throw, w.life);
      fx.set(Math.max(0, 0.9 - w.age * 10), 0.7 * Math.exp(-w.age * 5), 0, 0);
      more.set(Math.max(0.001, w.age), Math.min(0.9, 0.2 + w.age * 1.2), w.seed, Math.exp(-w.age * 1.5));
      pool(w.model, 'wreck').push(w.matrix, act, fx, w.wipe, more);
    }
    if (wreckage.some((w) => w.age > w.life)) wreckage = wreckage.filter((w) => w.age <= w.life);
  }
  function breakPart(v: BodyView, p: PartView, life: number, force: number): void {
    local.makeScale(p.size, p.size, p.size).setPosition(p.x, v.spec.deck, 0);
    wreckage.push({
      model: p.file.kind, matrix: new THREE.Matrix4().multiplyMatrices(v.matrix, local), age: 0, life, throw: force, seed: p.seed, spin: p.spin,
      wipe: new THREE.Vector4(NOWHERE, v.now, v.now, 0), lamps: 0,
    });
  }

  // ---- events
  function take(e: Event): void {
    switch (e.k) {
      case 'lift': case 'burn': case 'eaten': case 'steal': {
        const v = views.get(e.k === 'lift' || e.k === 'steal' ? e.from : e.body);
        const p = v?.parts.find((q) => q.file.id === e.file);
        if (!v || !p) return;                                  // it came and went between two frames
        v.scars.push({ x: p.x, size: p.size, heat: 1 });
        v.hold = 0.25;
        v.parts = v.parts.filter((q) => q !== p);
        if (e.k === 'burn') { breakPart(v, p, 2.4, 2.6); kick(v, 0, -1.6, 0); }
        else if (e.k === 'eaten') { breakPart(v, p, 0.9, 0.7); for (const q of v.parts) if (q.file.kind === 'update') q.flash = 0.8; }
        else kick(v, 0, 3.2, 0);                               // the deck springs up as the machine tears free
        if (e.k === 'steal') late.set(e.file, e.scoop ? SCOOP_FLIGHT : CLAW_FLIGHT);
        return;
      }
      case 'mount': case 'forged': { const v = views.get(e.k === 'mount' ? e.to : e.body); if (v) kick(v, 0, -3.4, 0); return; }
      case 'hit': {
        const v = views.get(e.body);
        if (!v) return;
        v.flash = 0.85;
        kick(v, -Math.cos(v.yaw) * 6.5, 1.2, Math.sin(v.yaw) * 6.5);
        return;
      }
      case 'boom':
        for (const v of views.values()) {
          const dx = v.at.x - e.x, dz = v.at.z - e.z, d = Math.hypot(dx, dz);
          if (d > 0.1 && d < e.r + 5) { const push = 9 * (1 - d / (e.r + 5)); kick(v, (dx / d) * push, push * 0.3, (dz / d) * push); }
        }
        return;
      case 'scorch': for (const v of views.values()) if (isShip(v.body)) v.sear = 0.9; return;
      case 'flare': for (const v of views.values()) v.flash = Math.max(v.flash, 0.25); return;
      case 'pop': { const v = views.get(e.body); if (v) v.popped = 0; return; }
      case 'freed': { const v = views.get(e.body); if (v) kick(v, 0, 5, 0); return; }
      case 'spawn': {
        // Something came out of this one: a launcher's thump.
        const v = e.from === null ? undefined : views.get(e.from);
        if (v) kick(v, -Math.cos(v.yaw) * 2, 0, Math.sin(v.yaw) * 2);
        return;
      }
      case 'shatter': {
        const v = views.get(e.body);
        if (!v) return;
        for (const p of v.parts) breakPart(v, p, 3, 3);
        for (const model of v.mark ? [`hull:${v.kind}`, v.mark] : [`hull:${v.kind}`]) wreckage.push({
          model, matrix: v.matrix.clone(), age: 0, life: v.kind === 'missile' || v.kind === 'loose' ? 2 : 6.2, throw: isShip(v.body) ? 2.6 : 2.0,
          seed: v.seed, spin: 0, wipe: new THREE.Vector4(NOWHERE, v.now, v.now, 0), lamps: lampsOf(v.body, false),
        });
        views.delete(v.id);
        return;
      }
      case 'fall': {
        const v = views.get(e.body);
        if (!v) return;
        v.falling = 0.001;
        falling.push(v);
        views.delete(v.id);
        return;
      }
    }
  }

  // ---- the hero's eyes
  const mine = new THREE.Vector3();
  function lookAround(s: State, f: Frame): void {
    const me = views.get(s.youBody), you = me?.parts.find((p) => p.file.kind === 'you');
    let afraid = 0;
    if (me && you) {
      mine.set(you.x, me.spec.deck + 0.6, 0).applyMatrix4(me.matrix).project(ctx.camera);
      const el = ctx.renderer.domElement;
      const x = f.pointer.x - (mine.x * 0.5 + 0.5) * el.clientWidth, y = (0.5 - mine.y * 0.5) * el.clientHeight - f.pointer.y;
      const d = Math.hypot(x, y), far = Math.min(1, d / 260) / Math.max(1, d);
      light.uLook.value.x += (x * far - light.uLook.value.x) * ease(8, f.dt); light.uLook.value.y += (y * far - light.uLook.value.y) * ease(8, f.dt);
      if (me.parts[0] === you || f.preview?.dead) afraid = 1;
    }
    light.uMood.value += (afraid - light.uMood.value) * ease(6, f.dt);
  }

  // ---- picking
  const inverse = new THREE.Matrix4(), ray = new THREE.Ray(), spot = new THREE.Vector3();

  function warm(budgetMs: number): boolean {
    const until = performance.now() + budgetMs, { order } = models;
    while (warmed < order.length) {
      const name = order[warmed]!;
      if (!models.work(name, until)) return false;
      pool(name);
      if (++warmed === 3) {                              // enough to show the driver one mesh of every material
        pool(name, 'ghost'); pool(name, 'wreck');
        precompile(ctx.renderer, group, ctx.camera, ctx.scene);
      }
      if (performance.now() >= until) break;
    }
    return warmed >= order.length;
  }

  return {
    group,
    open(s) {
      views.clear(); late.clear(); falling = []; wreckage = [];
      for (const b of s.bodies) addView(s, b, true);
    },
    events(list, _s, before) {
      for (const b of before.bodies) { const v = views.get(b.id); if (v) { v.fromX = b.x; v.fromZ = b.z; } }
      for (const e of list) take(e);
    },
    frame(f) {
      const s = f.state;
      light.uTime.value = f.time; clock = f.time;
      light.uSun.value.copy(ctx.sun);
      if (warmed < models.order.length) warm(2);           // whatever the title had no time for
      sync(s);
      for (const p of pools.values()) p.begin();
      flames.begin(); bubbles.begin(); shades.begin();
      for (const v of views.values()) { move(v, s, f); drawBody(v, s, f); }
      for (const v of falling) { v.falling += f.dt; drawBody(v, s, f); }
      if (falling.length && falling[0]!.falling > 1.8) falling.shift();
      drawWreckage(f.dt);
      if (s.waves.length) drawHeralds(s, f);
      for (const p of pools.values()) p.end();
      flames.end(); bubbles.end(); shades.end();
      lookAround(s, f);
    },
    partAt(file, out) {
      for (const v of views.values()) for (const p of v.parts) {
        if (p.file.id === file) return out.set(p.x, v.spec.deck + PART_MIDDLE * p.size, 0).applyMatrix4(v.matrix);
      }
      return null;
    },
    bodyAt(body, out) { const v = views.get(body); return v ? out.setFromMatrixPosition(v.matrix) : null; },
    noseOf(body, out) { const v = views.get(body); return v ? out.set(Math.cos(v.yaw), 0, -Math.sin(v.yaw)) : null; },
    pick(caster) {
      let hit: { body: number; file: number | null } | null = null, best = 1, onHull: number | null = null, bestHull = 1;
      for (const v of views.values()) {
        ray.copy(caster.ray).applyMatrix4(inverse.copy(v.matrix).invert());
        for (const p of v.parts) {
          const reach = Math.max(0.5, p.size * 0.66);
          const d = Math.sqrt(ray.distanceSqToPoint(spot.set(p.x, v.spec.deck + PART_MIDDLE * p.size, 0))) / reach;
          if (d < best) { best = d; hit = { body: v.id, file: p.file.id }; }
        }
        if (Math.abs(ray.direction.y) < 1e-4) continue;
        const t = (v.spec.deck * 0.6 - ray.origin.y) / ray.direction.y;
        const x = ray.origin.x + ray.direction.x * t - (v.spec.bow + v.spec.tail) / 2, z = ray.origin.z + ray.direction.z * t;
        const d = Math.hypot(x / ((v.spec.bow - v.spec.tail) / 2 + 0.25), z / (v.spec.half + 0.25));
        if (d < bestHull) { bestHull = d; onHull = v.id; }
      }
      return hit ?? (onHull === null ? null : { body: onHull, file: null });
    },
    partModel: (kind) => standalone(kind, models.get(kind)),
    warm,
    dispose() {
      for (const p of pools.values()) p.dispose();
      flames.dispose(); bubbles.dispose(); shades.dispose(); flameModel.dispose(); bubbleModel.dispose(); shadeModel.dispose();
      for (const m of Object.values(looks)) m.dispose(); flameMat.dispose(); bubbleMat.dispose(); shadeMat.dispose();
      group.removeFromParent();
    },
  };
}
