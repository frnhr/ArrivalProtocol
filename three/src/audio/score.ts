// The music, written out. Four pieces that share D minor and a slow beat, so one can hand over to the next on the bar.
// A piece is a function of the bar number: the same bar always gives the same notes.
import type { Instrument } from './bank';
import { unit, white } from './dsp';

/** `at` and `len` in steps (16 to the bar). `need`: sounds only from this share of the trace on. */
export interface Note { at: number; i: Instrument; n: number; v: number; len?: number; pan?: number; need?: number; /** share into the echo */ echo?: number }
export interface Piece { /** seconds */ step: number; /** bars before it repeats */ bars: number; /** then it stays silent */ once?: boolean; bar(b: number): Note[] }
export type PieceName = 'desk' | 'job' | 'trace' | 'fall' | 'send' | 'erase' | 'leave' | 'taken';

/** Bass, then four voices that move as little as they can. */
type Chord = readonly [bass: number, ...voices: number[]];
const DM9: Chord = [38, 57, 60, 64, 65], BB: Chord = [34, 57, 60, 62, 65], F9: Chord = [41, 57, 60, 64, 67], C69: Chord = [36, 55, 62, 64, 69], GM9: Chord = [31, 58, 62, 65, 69],
  DMF: Chord = [41, 57, 60, 62, 65], EB: Chord = [39, 55, 58, 62, 69], AS: Chord = [33, 57, 62, 64, 67], AM: Chord = [33, 55, 60, 64, 69], GB: Chord = [35, 55, 62, 67, 71];
const A = [DM9, BB, F9, C69], B = [GM9, DMF, EB, AS], C = [BB, C69, AM, DM9], D = [DM9, GB, BB, F9];

const pad = (c: Chord, len: number, v: number, need?: number): Note[] => c.slice(1).map((n, k) => ({ at: k * 0.35, i: n > 63 ? 'm-padhi' : 'm-pad', n, v: v * (n > 63 ? 0.7 : 1), len, pan: (k - 1.5) * 0.22, ...(need ? { need } : {}) }));
type Tune = readonly (readonly [bar: number, step: number, note: number])[];
const tune = (t: Tune, b: number, i: Instrument, v: number, echo = 0.3): Note[] => t.filter((x) => x[0] === b).map((x) => ({ at: x[1], i, n: x[2], v: v * (x[1] % 8 ? 0.85 : 1), echo, pan: 0.12 }));

// Each over eight bars. Long rests are part of them.
const FIRST: Tune = [[0, 6, 69], [0, 12, 72], [1, 0, 76], [2, 10, 74], [3, 0, 69], [4, 6, 67], [4, 11, 69], [5, 0, 72], [6, 8, 67], [6, 14, 64], [7, 2, 62]];
const SECOND: Tune = [[0, 8, 70], [1, 0, 74], [2, 6, 72], [2, 12, 69], [4, 4, 74], [4, 10, 70], [5, 0, 69], [6, 8, 67], [7, 0, 64]];
const THIRD: Tune = [[0, 0, 77], [0, 11, 76], [1, 0, 74], [2, 6, 74], [3, 0, 76], [4, 3, 72], [4, 11, 71], [5, 0, 67], [6, 8, 65], [7, 0, 64]];
const ANSWER: Tune = [[1, 8, 81], [3, 6, 79], [3, 10, 76], [5, 8, 74], [7, 6, 72], [7, 11, 69]];

/** Voices of the chord as a broken line; -1 rests. Four patterns that take turns. */
const LINES = [[0, -1, 2, -1, -1, 1, -1, 3, -1, -1, 2, -1, 4, -1, -1, 1], [2, -1, -1, 0, -1, -1, 3, -1, 1, -1, -1, 4, -1, -1, -1, -1], [0, -1, 2, -1, 4, -1, -1, 3, -1, -1, 1, -1, 2, -1, 5, -1], [4, -1, -1, 3, -1, -1, 2, -1, -1, 1, -1, -1, 0, -1, -1, -1]];
const broken = (c: Chord, line: readonly number[], b: number, v: number, up = 0): Note[] => {
  const r = white(b * 13 + 5), v4 = c.slice(1), out: Note[] = [];
  line.forEach((k, at) => { if (k < 0 || unit(r) < 0.09) return; const n = v4[k % 4]! + (k > 3 ? 12 : 0) + up; out.push({ at: at + unit(r) * 0.05, i: n > 63 ? 'm-arp' : 'm-arplo', n, v: v * (0.62 + 0.38 * unit(r)) * (at % 4 ? 0.85 : 1), pan: at % 2 ? 0.35 : -0.35, echo: 0.42 }); });
  return out;
};
const kit = (b: number, v: number, full: boolean): Note[] => {
  const out: Note[] = [{ at: 0, i: 'm-kick', n: 0, v: v }, { at: b % 2 ? 7 : 10, i: 'm-kick', n: 0, v: v * 0.65 }, { at: 8, i: 'm-rim', n: 0, v: v * 0.3, echo: 0.14, pan: -0.06 }];
  for (let s = 2; s < 16; s += 4) out.push({ at: s + 0.12, i: 'm-shaker', n: 0, v: v * 0.42, pan: 0.3 });
  if (full) for (let s = 0; s < 16; s += 2) out.push({ at: s + (s % 4 ? 0.14 : 0), i: 'm-hat', n: 0, v: v * (s % 4 ? 0.2 : 0.1), pan: -0.28 });
  if (full && b % 4 === 3) out.push({ at: 14.1, i: 'm-rim', n: 0, v: v * 0.12, echo: 0.3 });
  return out;
};

/** What plays in each eight bars of the desk piece. Ninety-six bars of three seconds: 4:48. */
interface Part { c: readonly Chord[]; pad: number; bass?: number; line?: number; tune?: Tune; answer?: boolean; kit?: 0 | 1 | 2; high?: boolean }
const DESK: readonly Part[] = [
  { c: A, pad: 0.8 }, { c: A, pad: 0.9, line: 0.5, tune: FIRST }, { c: B, pad: 0.9, line: 0.75, bass: 0.7 }, { c: A, pad: 0.85, line: 0.85, bass: 0.9, tune: FIRST, kit: 1 },
  { c: C, pad: 0.9, line: 0.8, bass: 0.9, tune: THIRD, kit: 2 }, { c: B, pad: 1, tune: SECOND, high: true }, { c: D, pad: 0.85, line: 0.9, bass: 0.9, kit: 1 }, { c: D, pad: 0.85, line: 0.9, bass: 1, kit: 2, answer: true },
  { c: C, pad: 0.9, line: 0.8, bass: 1, kit: 2, tune: THIRD, answer: true }, { c: B, pad: 0.95, line: 0.45, bass: 0.6, tune: SECOND }, { c: A, pad: 0.95, bass: 0.6, answer: true, high: true }, { c: A, pad: 0.7, line: 0.3 },
];
const desk: Piece = { step: 0.1875, bars: 96, bar(b) {
  const p = DESK[Math.floor(b / 8) % 12]!, k = b % 8, c = p.c[Math.floor(k / 2)]!, first = k % 2 === 0, out: Note[] = [];
  if (first) out.push(...pad(c, 33, 0.3 * p.pad));
  if (first && p.high) out.push({ at: 8, i: 'm-glass', n: c[4]! + 12, v: 0.07, pan: 0.3, echo: 0.5 });
  if (p.bass) { out.push(...(first ? [{ at: 0, i: 'm-bass' as const, n: c[0], v: 0.42 * p.bass }] : [{ at: 6, i: 'm-bass' as const, n: c[0] + (c[0] < 36 ? 12 : 0), v: 0.26 * p.bass }])); if (!first && k % 4 === 3) out.push({ at: 13, i: 'm-bass', n: c[0] + 7, v: 0.2 * p.bass }); }
  if (p.line) out.push(...broken(c, LINES[(b + (b >> 3)) % 4]!, b, 0.24 * p.line));
  if (p.tune) out.push(...tune(p.tune, k, 'm-tine', 0.2));
  if (p.answer) out.push(...tune(ANSWER, k, 'm-glass', 0.085, 0.5));
  if (p.kit) out.push(...kit(b, 0.34, p.kit === 2));
  return out;
} };

const WORK: readonly Chord[] = [DM9, DM9, BB, GM9, DM9, F9, EB, AS];
/** Under the hands while a line is up: a muted note that keeps walking. */
const job: Piece = { step: 0.1875, bars: 64, bar(b) {
  const c = WORK[Math.floor(b / 2) % 8]!, form = Math.floor(b / 16), first = b % 2 === 0, out: Note[] = [], r = white(b + 77), root = c[0] < 36 ? c[0] + 12 : c[0];
  if (first) out.push(...pad(c, 33, 0.22));
  [1, 0, 0.55, 0.3, 0.8, 0, 0.6, 0.35, 0.95, 0.3, 0.55, 0, 0.75, 0.4, 0.6, 0.25].forEach((a, at) => { if (a) out.push({ at, i: 'm-pulse', n: root + (at === 14 && b % 4 === 3 ? 7 : at === 7 && b % 2 ? 12 : 0), v: 0.3 * a * (0.9 + 0.1 * r()), pan: at % 4 === 2 ? 0.12 : 0 }); });
  if (first) out.push({ at: 0, i: 'm-bass', n: c[0], v: 0.26 });
  out.push({ at: 0, i: 'm-kick', n: 0, v: 0.34 }, { at: 8, i: 'm-kick', n: 0, v: 0.26 });
  if (form > 0) for (let s = 2; s < 16; s += 4) out.push({ at: s, i: 'm-hat', n: 0, v: 0.085, pan: 0.25 });
  if (form > 0) out.push({ at: 12, i: 'm-rim', n: 0, v: 0.085, echo: 0.2 });
  if (form % 2) out.push(...broken(c, LINES[b % 4]!, b, 0.2));
  if (form > 1 && b % 8 === 4) out.push({ at: 6, i: 'm-tine', n: 76, v: 0.12, echo: 0.5 }, { at: 9, i: 'm-tine', n: 74, v: 0.1, echo: 0.5 });
  return out;
} };

/** The same key under pressure. It is all there from the start; `need` lets it in as the trace comes closer. */
const RUN: readonly Chord[] = [DM9, DM9, BB, BB, DM9, DM9, EB, AS];
const trace: Piece = { step: 0.1875, bars: 32, bar(b) {
  const c = RUN[b % 8]!, root = c[0] < 36 ? c[0] + 12 : c[0], out: Note[] = pad(c, 17, 0.17), r = white(b + 177);
  for (let s = 0; s < 16; s++) {
    const on = s % 4 === 0 ? 1 : s % 2 === 0 ? 0.62 : 0.4;
    out.push({ at: s, i: 'm-drive', n: root + (s === 11 ? 12 : s === 14 ? 7 : 0), v: 0.27 * on, ...(s % 2 ? { need: 0.3 } : {}) });
    if (s % 4 === 2) out.push({ at: s, i: 'm-hat', n: 0, v: 0.13, pan: 0.2, need: 0.12 }); else out.push({ at: s, i: 'm-hat', n: 0, v: 0.05 + 0.03 * unit(r), pan: s % 2 ? -0.3 : 0.2, need: s % 2 ? 0.55 : 0.35 });
    if (s % 4 === 0) out.push({ at: s, i: 'm-kick', n: 0, v: s % 8 ? 0.34 : 0.4, ...(s % 8 ? { need: 0.45 } : {}) });
  }
  out.push({ at: 0, i: 'm-bass', n: c[0], v: 0.36, need: 0.25 }, { at: 10, i: 'm-bass', n: root, v: 0.24, need: 0.4 });
  out.push({ at: 4, i: 'm-rim', n: 0, v: 0.13, need: 0.5, echo: 0.15 }, { at: 12, i: 'm-rim', n: 0, v: 0.15, need: 0.5, echo: 0.15 });
  const up = [0, 2, 1, 3, 2, 4, 3, 5]; for (let s = 0; s < 16; s += 2) { const k = up[(s / 2 + b) % 8]!, n = c[1 + k % 4]! + (k > 3 ? 12 : 0); out.push({ at: s + (s % 4 ? 1 : 0), i: n > 63 ? 'm-arp' : 'm-arplo', n, v: 0.18, pan: s % 4 ? 0.4 : -0.4, echo: 0.3, need: 0.5 }); }
  out.push({ at: 0, i: 'm-cluster', n: 50, v: 0.12, len: 17, need: 0.62 }, { at: 0, i: 'm-cluster', n: 62, v: 0.07, len: 17, need: 0.8 }, { at: 0, i: 'm-str', n: b % 4 < 2 ? 81 : 82, v: 0.045, len: 17, need: 0.75 });
  for (const s of [6, 14, 15]) out.push({ at: s, i: 'm-rim', n: 0, v: 0.08, need: 0.85 });
  return out;
} };

/** ODESSA. The bass goes down one half step at a time and there is no way back up. */
const DOWN: readonly Chord[] = [[38, 57, 62, 65, 69], [37, 57, 61, 64, 69], [36, 57, 60, 64, 69], [35, 57, 62, 65, 69], [34, 57, 62, 65, 70], [33, 57, 62, 64, 69], [34, 58, 62, 65, 67], [33, 57, 61, 64, 67]];
const HIGH = [81, 81, 79, 77, 77, 76, 74, 73];
const fall: Piece = { step: 0.24, bars: 32, bar(b) {
  const k = Math.floor(b / 2) % 8, c = DOWN[k]!, first = b % 2 === 0, late = b >= 16, out: Note[] = [];
  if (first) out.push(...pad(c, 33, 0.27), { at: 0, i: 'm-bass', n: c[0], v: 0.4 }, { at: 4, i: 'm-str', n: HIGH[k]!, v: late ? 0.13 : 0.08, len: 28, pan: 0.2 });
  else out.push({ at: 8, i: 'm-bass', n: c[0], v: 0.24 });
  if (first && late) out.push({ at: 8, i: 'm-str', n: HIGH[k]! - 5, v: 0.08, len: 24, pan: -0.25 });
  out.push({ at: 0, i: 'm-heart', n: 0, v: 0.42 }, { at: 2.2, i: 'm-heart', n: 0, v: 0.22 }, { at: 8, i: 'm-heart', n: 0, v: 0.36 }, { at: 10.2, i: 'm-heart', n: 0, v: 0.18 });
  if (late) for (let s = 0; s < 16; s += 2) out.push({ at: s, i: 'm-pulse', n: c[0] + (c[0] < 36 ? 12 : 0), v: s % 4 ? 0.09 : 0.14 });
  if (b % 4 === 1) out.push({ at: 6, i: 'm-glass', n: 81, v: 0.08, echo: 0.6, pan: -0.4 }, { at: 9, i: 'm-glass', n: 74, v: 0.06, echo: 0.6, pan: 0.4 });
  return out;
} };

/** SEND: one voice after another arrives, all of them on time, and it does not need anybody. */
const send: Piece = { step: 0.1875, bars: 64, bar(b) {
  const c = [BB, C69, DM9, F9, BB, C69, F9, F9][Math.floor(b / 2) % 8]!, first = b % 2 === 0, g = Math.min(1, b / 24), out: Note[] = [], root = c[0] < 36 ? c[0] + 12 : c[0];
  if (first) { out.push(...pad(c, 33, 0.2 + 0.1 * g), { at: 0, i: 'm-bass', n: c[0], v: 0.36 }); if (b >= 16) out.push({ at: 0, i: 'm-str', n: c[4]! + 12, v: 0.09 * g, len: 33 }); }
  for (let s = 0; s < 16; s += b < 12 ? 4 : b < 24 ? 2 : 1) out.push({ at: s, i: 'm-arp', n: c[1 + [0, 1, 2, 3, 2, 3, 1, 2][(s + b) % 8]!]! + (s % 8 > 4 ? 12 : 0), v: 0.13 * (s % 4 ? 0.6 : 1), pan: s % 2 ? 0.4 : -0.4, echo: 0.4 });
  if (b >= 8) for (let s = 0; s < 16; s += 2) out.push({ at: s, i: 'm-pulse', n: root, v: s % 4 ? 0.13 : 0.2 });
  if (b >= 16) out.push(...kit(b, 0.32, b >= 24));
  if (b >= 24) out.push(...tune(FIRST, b % 8, 'm-tine', 0.14), ...tune(THIRD, b % 8, 'm-glass', 0.06, 0.5));
  return out;
} };
/** ERASE: sixteen notes, and every two bars one of them is no longer there. */
const LEFT = [[0, 57], [2, 64], [4, 69], [6, 72], [8, 76], [10, 69], [12, 65], [14, 64], [16, 60], [18, 65], [20, 69], [22, 74], [24, 72], [26, 67], [28, 64], [30, 62]] as const, GONE = [11, 6, 13, 3, 8, 15, 1, 9, 5, 12, 2, 7, 14, 4, 10, 0];
const erase: Piece = { step: 0.22, bars: 40, once: true, bar(b) {
  const turn = b >> 1, gone = new Set(GONE.slice(0, Math.max(0, turn - 1))), out: Note[] = [];
  LEFT.forEach(([s, n], k) => { if (s >> 4 === b % 2 && !gone.has(k)) out.push({ at: s % 16, i: 'm-tine', n, v: 0.15, echo: 0.3, pan: (k % 5 - 2) * 0.15 }); });
  if (b % 2 === 0 && turn < 15) out.push(...pad([DM9, BB, GM9, AS][turn % 4]!, 34, 0.26 * (1 - turn / 16)));
  if (b % 2 === 0 && turn < 10) out.push({ at: 0, i: 'm-bass', n: [38, 34, 31, 33][turn % 4]!, v: 0.32 * (1 - turn / 12) });
  if (b === 36) out.push({ at: 0, i: 'm-padhi', n: 69, v: 0.12, len: 30 });
  return out;
} };
/** LEAVE: the same four chords, further away each time. */
const leave: Piece = { step: 0.25, bars: 56, once: true, bar(b) {
  const c = [BB, F9, GM9, C69, BB, DM9, EB, F9][Math.floor(b / 2) % 8]!, far = 1 - b / 58, out: Note[] = [];
  if (b % 2 === 0) out.push(...pad(c, 34, 0.32 * far), { at: 0, i: 'm-bass', n: c[0], v: 0.36 * far ** 1.5 }, { at: 0, i: 'm-str', n: c[4]! + 12, v: 0.08 * far, len: 34 });
  if (b > 3) out.push(...tune(b % 16 < 8 ? THIRD : FIRST, b % 8, 'm-tine', 0.19 * far, 0.35 + 0.5 * (1 - far)));
  if (b > 11 && b < 44) out.push(...broken(c, LINES[b % 4]!, b, 0.13 * far));
  return out;
} };
const taken: Piece = { step: 0.3, bars: 12, once: true, bar: (b) => (b % 4 ? [] : [{ at: 0, i: 'm-cluster', n: 38, v: 0.16 * (1 - b / 14), len: 60 }, { at: 0, i: 'm-bass', n: 26, v: 0.4 }, { at: 24, i: 'm-glass', n: 69, v: 0.06, echo: 0.6 }]) };

export const PIECES: Record<PieceName, Piece> = { desk, job, trace, fall, send, erase, leave, taken };
