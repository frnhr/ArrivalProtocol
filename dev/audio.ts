import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';
import '@fontsource/chakra-petch/700.css';
import { createSound } from '../src/audio';
import { Engine } from '../src/audio/engine';
import type { Band } from '../src/audio/instruments';
import type { Mixer } from '../src/audio/mixer';
import { SampleBank } from '../src/audio/samples';
import { Score } from '../src/audio/score';
import type { SceneName } from '../src/audio/theory';
import type { Frame, Sound } from '../src/game/contracts';
import { greedy } from '../src/sim/bots';
import { encounter, opener, type NodeSpec } from '../src/sim/encounters';
import { BEAT } from '../src/sim/files';
import { STARTS } from '../src/sim/run';
import { cloneState, start, tick } from '../src/sim/step';
import type { Action, Body, Event, State } from '../src/sim/types';

// The sound desk. By hand: play scenes and effects, watch a bot fight and see what the mix does. From dev/audio.check.mjs:
// `window.__render(case)` plays the same code into an OfflineAudioContext and returns numbers and pictures, because nobody
// on the build machine can listen.

const BEAT_SEC = 0.56;
const TICK_SEC = BEAT_SEC / BEAT;

// ---------------------------------------------------------------- a battle that plays itself, timed like src/game/battle.ts

/** Every node that feeds another one. What is still in here after a scene has rung out has leaked. */
const wired = new Set<AudioNode>();
{
  const { connect, disconnect } = AudioNode.prototype;
  AudioNode.prototype.connect = function (this: AudioNode, ...a: unknown[]) { wired.add(this); return Reflect.apply(connect, this, a) as AudioNode; } as typeof connect;
  AudioNode.prototype.disconnect = function (this: AudioNode, ...a: unknown[]) { if (!a.length) wired.delete(this); Reflect.apply(disconnect, this, a); } as typeof disconnect;
}

type Listener = Pick<Sound, 'events' | 'frame'>;

class Demo {
  flow = 0;
  private acc = 0;
  private wait: number;
  private time = 0;
  constructor(public state: State, private readonly next: (s: State) => Action | null, private readonly think: number, private readonly out: Listener, private readonly rule?: (s: State) => void) {
    this.wait = think;
  }
  private flush(): void {
    const list = this.state.events;
    this.state.events = [];
    if (list.length) this.out.events(list, this.state);
  }
  advance(dt: number): void {
    const s = this.state;
    this.time += dt;
    this.acc += dt;
    while (s.act && this.acc >= TICK_SEC) { this.acc -= TICK_SEC; tick(s); this.rule?.(s); this.flush(); }
    if (!s.act && !s.over) {
      this.wait -= dt;
      if (this.wait <= 0) {
        const a = this.next(s);
        if (a && start(s, a)) { this.acc = 0; this.wait = this.think; this.flush(); }
      }
    }
    const want = s.act ? 1 : 0;
    this.flow += (want - this.flow) * Math.min(1, dt * (want ? 14 : 7));
    this.out.frame(this.shot(dt));
  }
  private shot(dt: number): Frame {
    return {
      state: this.state, alpha: this.state.act ? Math.min(1, this.acc / TICK_SEC) : 1, dt, flow: this.flow, time: this.time, hand: { kind: 'none' },
      pointer: { x: 0, y: 0 }, plane: { x: 0, z: 0 }, hoverBody: null, hoverFile: null, preview: null,
    };
  }
}

const fleet = [{ ...STARTS[0]!, crew: 0 }];
const fight = (spec: Partial<NodeSpec>): State => encounter({ kind: 'fight', level: 4, seed: 11, ...spec }, fleet, []);
const bot = greedy(() => true, 4);
const botMove = (s: State): Action => (s.tick >= s.gateAt + 40 ? { type: 'jump' } : bot.pick(s));
/** A battle where time never stops and nothing can end it: a bed to judge the music and the effects against. */
const quietBoard = (): State => {
  const s = opener(fleet);
  s.bodies = s.bodies.filter((b) => b.id === s.youBody || b.hull === 'rock' || b.hull === 'tug');
  s.gateAt = 1e6;
  s.waves = [{ at: 1e5, bodies: [] }];                    // something still to come, or the empty sky lights the gate at once
  return s;
};
const flowing = (): Action => ({ type: 'wait', beats: 4 });

const other = (s: State): Body => s.bodies.find((b) => b.hull === 'tug' && b.id !== s.youBody)!;
/** The other tug is white and holds a bomb you planted. `end` beats later it blows, or its update is pulled out in time. */
const fuseBoard = (): State => {
  const s = quietBoard(), b = other(s);
  b.freed = false;
  b.files = [{ id: 9001, kind: 'bomb', t: 0, n: 0 }, { id: 9002, kind: 'mass', t: 0, n: 0 }, { id: 9003, kind: 'update', t: 1e5, n: 0 }];
  return s;
};
const LIT_AT = 60;                                        // ticks
const fuseRule = (end: 'blown' | 'defused') => (s: State): void => {
  const b = other(s), bomb = b.files.find((f) => f.id === 9001);
  if (!bomb) return;
  if (s.tick === LIT_AT) s.events.push({ k: 'lit', body: b.id, file: bomb.id });
  bomb.t = Math.max(0, s.tick < LIT_AT ? 0 : LIT_AT + 3 * BEAT - s.tick);
  if (end === 'defused' && s.tick === LIT_AT + 23) b.files = b.files.filter((f) => f.kind !== 'update');
  if (end === 'blown' && s.tick >= LIT_AT + 3 * BEAT) {
    b.files = b.files.filter((f) => f !== bomb);
    s.events.push({ k: 'burn', body: b.id, file: bomb.id, kind: 'bomb', index: 0 }, { k: 'boom', x: b.x, z: b.z, r: 2.6, from: b.id });
  }
};
const waveBoard = (): State => { const s = quietBoard(); s.waves = [{ at: 9 * BEAT, bodies: [] }, { at: 1e5, bodies: [] }]; return s; };

// ---------------------------------------------------------------- offline

interface Case {
  scene: SceneName; region: number; seconds: number;
  /** The device's rate, 44100 unless said otherwise. */
  rate?: number;
  /** Something the board does by itself after every tick. */
  rule?: (s: State) => void;
  board?: () => State; move?: (s: State) => Action | null; think?: number;
  music?: number; effects?: number;
  /** Something to do to the engine at a moment, in seconds. */
  cues?: { at: number; run: (e: Engine, demo: Demo | null) => void }[];
  /** Metrics are taken from here on, past the opening sting. */
  from?: number;
}

const FX_AT = 4.2;
const EFFECTS: Record<string, (s: State) => Event[]> = (() => {
  const me = (s: State): number => s.youBody, other = (s: State): number => s.bodies.find((b) => b.hull === 'tug' && b.id !== s.youBody)!.id;
  const f = 9999;
  const map: Record<string, (s: State) => Event[]> = {
    dig: (s) => [{ k: 'dig', file: f, body: other(s) }],
    'lift part': (s) => [{ k: 'lift', file: f, kind: 'gun', from: other(s) }],
    'lift program': (s) => [{ k: 'lift', file: f, kind: 'clock', from: other(s) }],
    'mount small': (s) => [{ k: 'mount', file: f, kind: 'plate', to: me(s), index: 0 }],
    'mount big': (s) => [{ k: 'mount', file: f, kind: 'rail', to: me(s), index: 0 }],
    'mount program': (s) => [{ k: 'mount', file: f, kind: 'clock', to: me(s), index: 0 }],
    refused: (s) => [{ k: 'refused', file: f, to: other(s) }],
    'aim yours': (s) => [{ k: 'aim', body: me(s), target: other(s), by: 'you' }],
    'aim at you': (s) => [{ k: 'aim', body: other(s), target: me(s), by: 'update' }],
    shot: (s) => [{ k: 'shot', from: other(s), to: me(s), x: 0, z: 0, rail: false }],
    rail: (s) => [{ k: 'shot', from: other(s), to: me(s), x: 0, z: 0, rail: true }],
    launch: (s) => [{ k: 'spawn', body: other(s), from: other(s) }],
    'hit other': (s) => [{ k: 'hit', body: other(s), cause: 'shot' }],
    'hit YOU': (s) => [{ k: 'hit', body: me(s), cause: 'shot' }],
    burn: (s) => [{ k: 'burn', body: other(s), file: f, kind: 'plate', index: 0 }],
    pop: (s) => [{ k: 'pop', body: other(s) }],
    bubble: (s) => [{ k: 'bubble', body: other(s) }],
    boom: (s) => [{ k: 'boom', x: 3, z: 0, r: 2.6, from: other(s) }],
    'boom x6': (s) => Array.from({ length: 6 }, (_, i): Event[] => [{ k: 'boom', x: i * 3 - 8, z: 0, r: 2.6, from: i }, { k: 'hit', body: other(s), cause: 'boom' }, { k: 'burn', body: other(s), file: f, kind: 'plate', index: 0 }, { k: 'hit', body: me(s), cause: 'boom' }, { k: 'shatter', body: other(s), hull: 'warden', x: i * 3 - 8, z: 0 }]).flat(),
    shatter: (s) => [{ k: 'shatter', body: other(s), hull: 'barge', x: 5, z: 0 }],
    'shatter rock': (s) => [{ k: 'shatter', body: other(s), hull: 'rock', x: 5, z: 0 }],
    freed: (s) => [{ k: 'freed', body: other(s), crew: 420 }],
    infected: (s) => [{ k: 'infected', body: other(s) }],
    trace: (s) => [{ k: 'trace', body: me(s) }],
    eaten: (s) => [{ k: 'eaten', body: me(s), file: f, kind: 'gun' }],
    steal: (s) => [{ k: 'steal', from: me(s), to: other(s), file: f, kind: 'plate' }],
    scoop: (s) => [{ k: 'steal', from: other(s), to: me(s), file: f, kind: 'plate', scoop: true }],
    lit: (s) => [{ k: 'lit', body: other(s), file: f }],
    sleep: (s) => [{ k: 'sleep', body: other(s) }],
    lost: (s) => [{ k: 'lost', body: other(s), crew: 240, x: 4, z: 0 }],
    'shatter and lost': (s) => [{ k: 'boom', x: 4, z: 0, r: 2.6, from: other(s) }, { k: 'shatter', body: other(s), hull: 'liner', x: 4, z: 0 }, { k: 'lost', body: other(s), crew: 240, x: 4, z: 0 }],
    forged: (s) => [{ k: 'forged', body: other(s), file: f }],
    redirect: (s) => [{ k: 'redirect', from: me(s), to: other(s) }],
    hop: (s) => [{ k: 'hop', from: me(s), to: other(s) }],
    fall: (s) => [{ k: 'fall', body: other(s) }],
    flare: () => [{ k: 'flare' }],
    scorch: () => [{ k: 'scorch' }],
    gate: () => [{ k: 'gate' }],
    wave: () => [{ k: 'wave' }],
    combo: (s) => { s.combos.push('return'); return [{ k: 'combo', id: 'return', body: other(s) }]; },
    dead: () => [{ k: 'dead' }],
    jumped: () => [{ k: 'jumped' }],
  };
  return map;
})();
const UI_SOUNDS: readonly Parameters<Sound['ui']>[0][] = ['hover', 'pick', 'drop', 'refuse', 'click', 'open', 'patch', 'snap', 'count', 'type', 'note', 'clang'];

/** Four beats of time, then three seconds of nothing, over and over: the freeze and the slam on their own. */
const stopAndGo = (): ((s: State) => Action) => () => ({ type: 'wait', beats: 4 });

const CASES: Record<string, () => Case> = {
  title: () => ({ scene: 'title', region: 0, seconds: 28 }),
  'map 0': () => ({ scene: 'map', region: 0, seconds: 22 }),
  'map 1': () => ({ scene: 'map', region: 1, seconds: 22 }),
  'map 2': () => ({ scene: 'map', region: 2, seconds: 22 }),
  'battle 0': () => ({ scene: 'battle', region: 0, seconds: 24, board: quietBoard, move: flowing, think: 0, from: 3 }),
  'battle 1': () => ({ scene: 'battle', region: 1, seconds: 24, board: quietBoard, move: flowing, think: 0, from: 3 }),
  'battle 2': () => ({ scene: 'battle', region: 2, seconds: 24, board: quietBoard, move: flowing, think: 0, from: 3 }),
  'boss 0': () => ({ scene: 'boss', region: 0, seconds: 24, board: quietBoard, move: flowing, think: 0, from: 3 }),
  'boss 2': () => ({ scene: 'boss', region: 2, seconds: 24, board: quietBoard, move: flowing, think: 0, from: 3 }),
  entry: () => ({ scene: 'entry', region: 3, seconds: 24, board: quietBoard, move: flowing, think: 0, from: 3 }),
  dead: () => ({ scene: 'dead', region: 0, seconds: 20 }),
  home: () => ({ scene: 'home', region: 3, seconds: 44 }),
  fuse: () => ({ scene: 'battle', region: 0, seconds: 9, board: fuseBoard, rule: fuseRule('blown'), move: flowing, think: 0, from: 3 }),
  defused: () => ({ scene: 'battle', region: 0, seconds: 9, board: fuseBoard, rule: fuseRule('defused'), move: flowing, think: 0, from: 3 }),
  'fuse alone': () => ({ ...CASES['fuse']!(), music: 0 }),
  'wave alone': () => ({ ...CASES['wave']!(), music: 0 }),
  wave: () => ({ scene: 'battle', region: 0, seconds: 10, board: waveBoard, move: flowing, think: 0, from: 3 }),
  // The jump to the death screen: the last sound, nothing, then the elevator.
  dying: () => ({ scene: 'battle', region: 0, seconds: 14, board: quietBoard, move: flowing, think: 0, from: 3, cues: [
    { at: 5, run: (e, d) => { d!.state.over = 'dead'; d!.state.act = null; e.events([{ k: 'dead' }], d!.state); } },
    { at: 8, run: (e) => e.enter('dead', 0) },
  ] }),
  'mute and back': () => ({ scene: 'battle', region: 0, seconds: 12, board: quietBoard, move: flowing, think: 0, from: 3, cues: [
    { at: 5, run: (e) => e.setVolume(0, 0) }, { at: 7, run: (e) => e.setVolume(1, 1) },
    { at: 9, run: (e) => e.setVolume(0, 1) }, { at: 10, run: (e) => e.setVolume(1, 1) },
  ] }),
  'thinking': () => ({ scene: 'battle', region: 0, seconds: 45, board: quietBoard, move: () => null, from: 5 }),
  'thinking 1': () => ({ scene: 'battle', region: 1, seconds: 45, board: quietBoard, move: () => null, from: 5 }),
  'thinking 2': () => ({ scene: 'battle', region: 2, seconds: 45, board: quietBoard, move: () => null, from: 5 }),
  'long map': () => ({ scene: 'map', region: 0, seconds: 120 }),
  'long battle': () => ({ scene: 'battle', region: 0, seconds: 150, board: quietBoard, move: flowing, think: 0, from: 3 }),
  'long boss': () => ({ scene: 'boss', region: 1, seconds: 80, board: quietBoard, move: flowing, think: 0, from: 3 }),
  frozen: () => ({ scene: 'battle', region: 0, seconds: 14, board: quietBoard, move: () => null, from: 5 }),
  'stop and go': () => ({ scene: 'battle', region: 0, seconds: 20, board: quietBoard, move: stopAndGo(), think: 2.6, from: 3 }),
  'play opener': () => ({ scene: 'battle', region: 0, seconds: 40, board: () => opener(fleet), move: botMove, think: 0.9, from: 3 }),
  'play fight 7': () => ({ scene: 'battle', region: 1, seconds: 50, board: () => fight({ level: 7, seed: 5 }), move: botMove, think: 0.7, from: 3 }),
  'play boss': () => ({ scene: 'boss', region: 2, seconds: 50, board: () => fight({ kind: 'boss', boss: 'server', level: 9 }), move: botMove, think: 0.7, from: 3 }),
  'play entry': () => ({ scene: 'entry', region: 3, seconds: 34, board: () => fight({ kind: 'entry', level: 9 }), move: botMove, think: 0.5, from: 3 }),
  'play flare': () => ({ scene: 'battle', region: 1, seconds: 40, board: () => fight({ kind: 'flare', level: 5 }), move: botMove, think: 0.7, from: 3 }),
};
for (const [name, make] of Object.entries(EFFECTS)) {
  CASES[`fx ${name}`] = () => ({
    scene: 'battle', region: 0, seconds: 8, board: quietBoard, move: flowing, think: 0, music: 0, from: 3,
    cues: [{ at: FX_AT, run: (e, d) => e.events(make(d!.state), d!.state) }],
  });
}
for (const name of UI_SOUNDS) CASES[`ui ${name}`] = () => ({ scene: 'battle', region: 0, seconds: 6, board: quietBoard, move: () => null, music: 0, from: 3, cues: [{ at: FX_AT, run: (e) => e.ui(name) }] });

interface Rendered { left: Float32Array; right: Float32Array; rate: number; marks: { at: number; what: string }[]; ms: number; nodes: number[] }

const bank = new SampleBank();
const FRAME = 1 / 60;

async function render(c: Case): Promise<Rendered> {
  const rate = c.rate ?? 44100, ctx = new OfflineAudioContext(2, Math.ceil(c.seconds * rate), rate);
  wired.clear();
  const engine = new Engine(ctx, bank), nodes = [wired.size];
  engine.setVolume(c.music ?? 1, c.effects ?? 1);
  engine.enter(c.scene, c.region);
  const marks: Rendered['marks'] = [];
  const out: Listener = {
    events: (list, state) => { for (const e of list) marks.push({ at: ctx.currentTime, what: e.k }); engine.events(list, state); },
    frame: (f) => engine.frame(f),
  };
  const demo = c.board ? new Demo(c.board(), c.move ?? (() => null), c.think ?? 1, out, c.rule) : null;
  const cues = (c.cues ?? []).slice();
  engine.pump();
  // Suspending the offline clock every frame lets the real engine run against it exactly as it would live.
  const step = (n: number): void => {
    const at = n * FRAME;
    if (at >= c.seconds - 0.02) return;
    void ctx.suspend(at).then(() => {
      step(n + 1);
      if (demo && at > 1.2) demo.advance(FRAME); else if (demo) demo.advance(0.00001);
      while (cues[0] && at >= cues[0].at) cues.shift()!.run(engine, demo);
      engine.pump();
      if (n % 120 === 0) nodes.push(wired.size);
      void ctx.resume();
    });
  };
  step(1);
  const began = performance.now();
  const audio = await ctx.startRendering();
  return { left: audio.getChannelData(0), right: audio.getChannelData(1), rate, marks, ms: performance.now() - began, nodes };
}

// ---------------------------------------------------------------- measuring

const FFT = 2048;
const twiddle = Array.from({ length: FFT / 2 }, (_, i) => [Math.cos(-2 * Math.PI * i / FFT), Math.sin(-2 * Math.PI * i / FFT)] as const);
const hann = Float32Array.from({ length: FFT }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / FFT));

/** Power spectrum of one window. */
function spectrum(x: Float32Array, from: number): Float32Array {
  const re = new Float64Array(FFT), im = new Float64Array(FFT);
  for (let i = 0, j = 0; i < FFT; i++) {
    re[j] = (x[from + i] ?? 0) * hann[i]!;
    let bit = FFT >> 1;
    while (j & bit) { j ^= bit; bit >>= 1; }
    j |= bit;
  }
  for (let size = 2; size <= FFT; size <<= 1) {
    const half = size >> 1, jump = FFT / size;
    for (let a = 0; a < FFT; a += size) for (let k = 0; k < half; k++) {
      const [c, s] = twiddle[k * jump]!, p = a + k, q = p + half;
      const tr = re[q]! * c - im[q]! * s, ti = re[q]! * s + im[q]! * c;
      re[q] = re[p]! - tr; im[q] = im[p]! - ti; re[p]! += tr; im[p]! += ti;
    }
  }
  return Float32Array.from({ length: FFT / 2 }, (_, i) => re[i]! ** 2 + im[i]! ** 2);
}

const dB = (power: number): number => 10 * Math.log10(power + 1e-12);
const mid = (r: Rendered): Float32Array => r.left.map((v, i) => (v + r.right[i]!) / 2);

function measure(r: Rendered, from: number, to: number): { peak: number; rms: number; loudest: number; centroid: number; bad: number; balance: number[] } {
  const a = Math.floor(from * r.rate), b = Math.min(r.left.length, Math.floor(to * r.rate));
  let peak = 0, sum = 0, bad = 0, loudest = 0, run = 0;
  const window = Math.floor(0.3 * r.rate), sq = new Float32Array(b - a);
  for (let i = a; i < b; i++) {
    const l = r.left[i]!, q = r.right[i]!;
    if (!Number.isFinite(l + q)) bad++;
    peak = Math.max(peak, Math.abs(l), Math.abs(q));
    const p = (l * l + q * q) / 2;
    sum += p; sq[i - a] = p; run += p;
    if (i - a >= window) run -= sq[i - a - window]!;
    loudest = Math.max(loudest, run / window);
  }
  const m = mid(r);
  let weighted = 0, total = 0, size = 0;
  const edges = [60, 250, 2000, 6000, Infinity], parts = [0, 0, 0, 0, 0];
  for (let i = a; i + FFT < b; i += FFT * 2) spectrum(m, i).forEach((p, k) => { weighted += Math.sqrt(p) * k; size += Math.sqrt(p); total += p; parts[edges.findIndex((e) => k * r.rate / FFT < e)]! += p; });
  return { peak: 20 * Math.log10(peak + 1e-9), rms: dB(sum / (b - a)), loudest: dB(loudest), centroid: weighted / (size || 1) * r.rate / FFT, bad, balance: parts.map((p) => dB(p / (total || 1))) };
}

/** Energy in third-octave-ish bands, loudest 50 ms of each. */
function bands(r: Rendered, from: number, to: number): number[] {
  const m = mid(r), best = new Array<number>(24).fill(0);
  for (let i = Math.floor(from * r.rate); i < to * r.rate; i += FFT / 2) {
    const s = spectrum(m, i), now = new Array<number>(24).fill(0);
    s.forEach((p, k) => { if (k > 1) { const n = Math.floor(Math.log2(k * r.rate / FFT / 40) * 2.7); if (n >= 0 && n < 24) now[n]! += p; } });
    now.forEach((p, n) => { best[n] = Math.max(best[n]!, p); });
  }
  return best;
}

function heat(v: number): [number, number, number] {
  const stops = [[6, 10, 24], [18, 60, 110], [40, 170, 190], [255, 190, 90], [255, 250, 235]] as const;
  const x = Math.max(0, Math.min(0.9999, v)) * 4, i = Math.floor(x), t = x - i, a = stops[i]!, b = stops[i + 1]!;
  return [0, 1, 2].map((c) => a[c]! + (b[c]! - a[c]!) * t) as [number, number, number];
}

/** Log-frequency spectrogram, 30 Hz to 18 kHz, with the level under it and events above. */
function draw(whole: Rendered, title: string, from = 0, to = Infinity, w = 1360, h = 300): HTMLCanvasElement {
  const cut = (x: Float32Array): Float32Array => x.subarray(Math.floor(from * whole.rate), Math.min(x.length, to * whole.rate));
  const r: Rendered = { ...whole, left: cut(whole.left), right: cut(whole.right), marks: whole.marks.map((k) => ({ ...k, at: k.at - from })) };
  const m = mid(r), canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h + 60;
  const g = canvas.getContext('2d')!, image = g.createImageData(w, h);
  for (let x = 0; x < w; x++) {
    const s = spectrum(m, Math.max(0, Math.floor(x / w * m.length) - FFT / 2));
    for (let y = 0; y < h; y++) {
      const f = 30 * (600 ** ((h - y) / h)), k = f * FFT / r.rate, k0 = Math.floor(k);
      const p = s[k0]! + (s[Math.min(FFT / 2 - 1, k0 + 1)]! - s[k0]!) * (k - k0);
      const c = heat((dB(p) + 32) / 80), o = (y * w + x) * 4;
      image.data[o] = c[0]; image.data[o + 1] = c[1]; image.data[o + 2] = c[2]; image.data[o + 3] = 255;
    }
  }
  g.fillStyle = '#0a0f1c'; g.fillRect(0, 0, w, h + 60);
  g.putImageData(image, 0, 18);
  g.fillStyle = '#f4f8ff';
  for (let x = 0; x < w; x++) {
    let p = 0;
    const a = Math.floor(x / w * m.length), b = Math.floor((x + 1) / w * m.length);
    for (let i = a; i < b; i++) p = Math.max(p, Math.abs(r.left[i]!));
    g.fillRect(x, h + 58 - p * 38, 1, p * 38);
  }
  g.font = '12px "JetBrains Mono"';
  g.fillText(title, 6, 13);
  g.fillStyle = '#9fb3cc';
  for (const f of [100, 1000, 10000]) g.fillText(`${f} Hz`, 4, 18 + h - h * Math.log(f / 30) / Math.log(600));
  let lastX = 260;
  for (const k of r.marks) { const x = k.at * r.rate / m.length * w; if (x > lastX + 44) { g.fillText(k.what, x, 13); g.fillRect(x, 16, 1, 8); lastX = x; } }
  return canvas;
}

function wav(r: Rendered): string {
  const n = r.left.length, view = new DataView(new ArrayBuffer(44 + n * 4));
  const text = (at: number, s: string): void => { for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); view.setUint32(4, 36 + n * 4, true); text(8, 'WAVEfmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true);
  view.setUint32(24, r.rate, true); view.setUint32(28, r.rate * 4, true); view.setUint16(32, 4, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) { view.setInt16(44 + i * 4, r.left[i]! * 32767, true); view.setInt16(46 + i * 4, r.right[i]! * 32767, true); }
  let s = '';
  const bytes = new Uint8Array(view.buffer);
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}

const cache = new Map<string, Rendered>();
async function rendered(name: string, over: Partial<Case> = {}): Promise<Rendered> {
  const key = name + JSON.stringify(over), old = cache.get(key);
  if (old) return old;
  const make = CASES[name];
  if (!make) throw new Error(`no case called ${name}: ${Object.keys(CASES).join(', ')}`);
  const r = await render({ ...make(), ...over });
  cache.set(key, r);
  return r;
}

const checks = {
  names: () => Object.keys(CASES),
  async render(name: string, o: { picture?: boolean; wav?: boolean } = {}) {
    const c = CASES[name]!(), r = await rendered(name);
    if (o.picture) sheet.append(draw(r, name));
    if (o.wav && name !== 'battle 0') cache.clear();       // minutes of sound: the page would run out of memory
    return { ...measure(r, c.from ?? 0, c.seconds), ms: r.ms, seconds: c.seconds, ...(o.wav ? { wav: wav(r) } : {}) };
  },
  /** A close look at one effect: 1.6 seconds from just before it. */
  async portrait(name: string) {
    const c = draw(await rendered(name), name, FX_AT - 0.1, FX_AT + 1.5, 440, 170);
    c.style.cssText = 'display:inline-block;margin:0 8px 8px 0';
    sheet.append(c);
  },
  /** Any window of a case. */
  async window(name: string, from: number, to: number) { return measure(await rendered(name), from, to); },
  /** An effect alone against the driving battle music alone: loudest 300 ms, and the band where it stands out most. */
  async effect(name: string) {
    const fx = await rendered(name), music = await rendered('battle 0');
    const a = measure(fx, FX_AT, FX_AT + 1.8), b = measure(music, 6, 14);
    const over = bands(fx, FX_AT, FX_AT + 1.2).map((p, i) => dB(p) - dB(bedBands(music)[i]!));
    const best = over.indexOf(Math.max(...over));
    return { ...a, over: a.loudest - b.rms, bestBand: Math.round(40 * 2 ** (best / 2.7)), bandOver: over[best]! };
  },
  /** What happened when, with the level just after it: finds the event behind a loud moment. */
  async story(name: string) {
    const r = await rendered(name);
    return r.marks.map((k) => `${k.at.toFixed(2)} ${k.what} ${measure(r, k.at, k.at + 0.25).rms.toFixed(1)}`);
  },
  /** How many nodes hang together, every two seconds: it must not climb. The first number is the desk alone. */
  async nodes(name: string) { return (await rendered(name)).nodes; },
  /** The same few seconds on devices of different rates. */
  async rates(name: string, seconds: number) {
    const out: Record<string, ReturnType<typeof measure>> = {};
    for (const rate of [16000, 44100, 48000, 96000]) { const r = await rendered(name, { rate, seconds }); out[rate] = measure(r, CASES[name]!().from ?? 0, seconds); }
    return out;
  },
  /** The sharpest corner in the signal every 10 ms: a click stands far above its surroundings. */
  async corners(name: string, from: number, to: number) {
    const r = await rendered(name), out: number[] = [];
    for (let t = from; t < to; t += 0.01) {
      let most = 0;
      for (let i = Math.floor(t * r.rate) + 2; i < (t + 0.01) * r.rate; i++) most = Math.max(most, Math.abs(r.left[i]! - 2 * r.left[i - 1]! + r.left[i - 2]!));
      out.push(most);
    }
    return out;
  },
  variety,
  clear() { sheet.replaceChildren(); },
};
/**
 * Monotony in numbers: write down what the score plays in many visits to a scene instead of playing it. A visit lasts about `beats`. Returns how many bars were played, how many different ones there were, how many different
 * openings (four bars), and how often the most frequent bar came.
 */
function variety(scene: SceneName, region: number, visits: number, beats: number, spread: number): { bars: number; distinct: number; openings: number; most: number } {
  let bar: string[] = [];
  // The arpeggio circles against the bar and would make every bar look new; how loud a note is does not count either.
  const note = (name: string) => (...a: unknown[]): void => { if (name !== 'pluck' && !(name === 'bell' && region === 2)) bar.push(name + String(a[1])); };
  const nothing = (): void => undefined, pad = { chord: nothing, shape: nothing };
  const band = new Proxy({}, { get: (_t, name: string) => (name === 'pad' ? pad : name === 'room' || name === 'speaker' ? undefined : note(name)) }) as Band;
  const score = new Score(band, new Proxy({}, { get: () => nothing }) as Mixer), seen = new Map<string, number>(), openings = new Set<string>();
  let bars = 0;
  for (let v = 0; v < visits; v++) {
    score.enter(scene, region, 0, 0.56);
    const length = Math.max(4, Math.round(beats + spread * Math.sin(v * 2.4)));
    let opening = '';
    for (let step = 0; step < length * 4; step++) {
      // Sixteenths are given as their place in the bar, so two bars are the same when they sound the same.
      bar.push(`|${step % 16}`);
      score.play(step, 0, 0.56, { threat: 0, gateLit: false, heatAt: Infinity });
      if (step % 16 !== 15) continue;
      const key = bar.join(' ');
      bar = [];
      bars++;
      seen.set(key, (seen.get(key) ?? 0) + 1);
      if (step < 64) opening += key;
    }
    bar = [];
    openings.add(opening);
  }
  return { bars, distinct: seen.size, openings: openings.size, most: Math.max(...seen.values()) };
}

let bed: number[] | null = null;
const bedBands = (music: Rendered): number[] => (bed ??= bands(music, 6, 14));

declare global { interface Window { __audio: typeof checks } }
window.__audio = checks;

// ---------------------------------------------------------------- by hand

const style = document.createElement('style');
style.textContent = `
  body { margin: 0; padding: 28px 40px; background: linear-gradient(#0d2a3c, #071019); color: #cfe3f2; font: 13px "JetBrains Mono", monospace; min-height: 100vh; box-sizing: border-box; }
  h1 { font: 700 30px "Chakra Petch", sans-serif; color: #f4f8ff; margin: 0 0 4px; } h2 { font-size: 12px; font-weight: 400; margin: 20px 0 6px; color: #7fa3bd; }
  button { font: inherit; color: #dff3ff; background: #12384c; border: 0; border-bottom: 3px solid #0a2130; padding: 7px 11px; margin: 0 5px 6px 0; cursor: pointer; border-radius: 3px; }
  button:hover { background: #1b5470; } button:active { transform: translateY(2px); border-bottom-width: 1px; }
  canvas { display: block; margin: 10px 0; border-radius: 4px; max-width: 100%; }`;
document.head.append(style);
document.body.innerHTML = '<h1>Sound desk</h1><div>Click anything. The battles are played by the greedy bot; effects land on top of whatever is playing.</div>';
const sheet = document.createElement('div');
const sound = createSound();
let live: Demo | null = null;

const row = (title: string, buttons: readonly (readonly [string, () => void])[]): void => {
  const head = document.createElement('h2');
  head.textContent = title;
  const box = document.createElement('div');
  for (const [label, run] of buttons) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => { sound.unlock(); run(); };
    box.append(b);
  }
  document.body.append(head, box);
};
const still = quietBoard();
row('scenes', [['title', 0], ['map', 0], ['map', 1], ['map', 2], ['dead', 0], ['home', 3]].map(([n, r]) => [`${n} ${r}`, () => { live = null; sound.scene(n as SceneName, r as number); }] as const));
row('battles, played by a bot', [
  ...['battle 0', 'battle 1', 'battle 2', 'boss 0', 'boss 2', 'entry'].map((n) => [`${n}, time running`, () => play(n)] as const),
  ...Object.keys(CASES).filter((n) => n.startsWith('play') || n === 'stop and go' || n === 'fuse' || n === 'defused' || n === 'wave').map((n) => [n, () => play(n)] as const),
]);
row('effects', Object.entries(EFFECTS).map(([n, make]) => [n, () => sound.events(make(live?.state ?? still), live?.state ?? still)] as const));
row('interface', UI_SOUNDS.map((n) => [n, () => sound.ui(n)] as const));
document.body.append(sheet);

function play(name: string): void {
  const c = CASES[name]!();
  sound.scene(c.scene, c.region);
  live = new Demo(cloneState(c.board!()), c.move!, c.think ?? 1, sound, c.rule);
}
let last = performance.now();
const loop = (now: number): void => {
  live?.advance(Math.min(0.05, (now - last) / 1000));
  last = now;
  requestAnimationFrame(loop);
};
requestAnimationFrame(loop);
