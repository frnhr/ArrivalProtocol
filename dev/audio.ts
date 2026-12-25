import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';
import '@fontsource/chakra-petch/700.css';
import { createSound } from '../src/audio';
import { Engine } from '../src/audio/engine';
import { SampleBank } from '../src/audio/samples';
import type { SceneName } from '../src/audio/theory';
import type { Frame, Sound } from '../src/game/contracts';
import { greedy } from '../src/sim/bots';
import { encounter, opener, type NodeSpec } from '../src/sim/encounters';
import { BEAT } from '../src/sim/files';
import { STARTS } from '../src/sim/run';
import { cloneState, start, tick } from '../src/sim/step';
import type { Action, Event, State } from '../src/sim/types';

// The sound desk. By hand: play scenes and effects, watch a bot fight and see what the mix does. From dev/audio.check.mjs:
// `window.__render(case)` plays the same code into an OfflineAudioContext and returns numbers and pictures, because nobody
// on the build machine can listen.

const BEAT_SEC = 0.56;
const TICK_SEC = BEAT_SEC / BEAT;

// ---------------------------------------------------------------- a battle that plays itself, timed like src/game/battle.ts

type Listener = Pick<Sound, 'events' | 'frame'>;

class Demo {
  flow = 0;
  private acc = 0;
  private wait: number;
  private time = 0;
  constructor(public state: State, private readonly next: (s: State) => Action | null, private readonly think: number, private readonly out: Listener) {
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
    while (s.act && this.acc >= TICK_SEC) { this.acc -= TICK_SEC; tick(s); this.flush(); }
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

// ---------------------------------------------------------------- offline

interface Case {
  scene: SceneName; region: number; seconds: number;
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
const UI_SOUNDS: readonly Parameters<Sound['ui']>[0][] = ['hover', 'pick', 'drop', 'refuse', 'click', 'open', 'patch', 'snap', 'count', 'type'];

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

interface Rendered { left: Float32Array; right: Float32Array; rate: number; marks: { at: number; what: string }[]; ms: number }

const bank = new SampleBank();
const FRAME = 1 / 60;

async function render(c: Case): Promise<Rendered> {
  const rate = 44100, ctx = new OfflineAudioContext(2, Math.ceil(c.seconds * rate), rate);
  const engine = new Engine(ctx, bank);
  engine.setVolume(c.music ?? 1, c.effects ?? 1);
  engine.enter(c.scene, c.region);
  const marks: Rendered['marks'] = [];
  const out: Listener = {
    events: (list, state) => { for (const e of list) marks.push({ at: ctx.currentTime, what: e.k }); engine.events(list, state); },
    frame: (f) => engine.frame(f),
  };
  const demo = c.board ? new Demo(c.board(), c.move ?? (() => null), c.think ?? 1, out) : null;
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
      void ctx.resume();
    });
  };
  step(1);
  const began = performance.now();
  const audio = await ctx.startRendering();
  return { left: audio.getChannelData(0), right: audio.getChannelData(1), rate, marks, ms: performance.now() - began };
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
  const edges = [60, 250, 2000, 6000, 22050], parts = [0, 0, 0, 0, 0];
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
  clear() { sheet.replaceChildren(); },
};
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
  ...Object.keys(CASES).filter((n) => n.startsWith('play') || n === 'stop and go').map((n) => [n, () => play(n)] as const),
]);
row('effects', Object.entries(EFFECTS).map(([n, make]) => [n, () => sound.events(make(live?.state ?? still), live?.state ?? still)] as const));
row('interface', UI_SOUNDS.map((n) => [n, () => sound.ui(n)] as const));
document.body.append(sheet);

function play(name: string): void {
  const c = CASES[name]!();
  sound.scene(c.scene, c.region);
  live = new Demo(cloneState(c.board!()), c.move!, c.think ?? 1, sound);
}
let last = performance.now();
const loop = (now: number): void => {
  live?.advance(Math.min(0.05, (now - last) / 1000));
  last = now;
  requestAnimationFrame(loop);
};
requestAnimationFrame(loop);
