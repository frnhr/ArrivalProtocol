// Small offline synthesis kit. One-shots are computed once into buffers, so playing one costs a single buffer source and
// gain however rich the sound is. That keeps eight explosions at once cheap.

/** The rate one-shots are computed at. A buffer source converts to whatever rate the device runs at; a convolver does not. */
export const RATE = 44100;
export const TAU = Math.PI * 2;

/** Deterministic noise: every load of the game sounds the same, and so do the dev checks. */
export function noiseSource(seed: number): () => number {
  let s = seed * 2654435761 >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 2147483648 - 1;
  };
}

/** Exponential decay: 1 at t = 0, 0.37 after `tau` seconds, 0 before the start. */
export const fall = (t: number, tau: number): number => (t < 0 ? 0 : Math.exp(-t / tau));
/** Rise over `attack` seconds, then fall. */
export const bump = (t: number, attack: number, tau: number): number =>
  t < 0 ? 0 : t < attack ? t / attack : Math.exp(-(t - attack) / tau);
export const drive = (x: number, amount: number): number => Math.tanh(x * amount) / Math.tanh(amount);

/** State-variable filter whose cutoff may change every sample. */
export class Svf {
  private low = 0;
  private band = 0;
  lp = 0;
  bp = 0;
  hp = 0;
  constructor(private readonly rate = RATE) {}
  run(x: number, hz: number, q: number): this {
    // tan(x) by a rational fit: within 2% up to the clamp, and this line runs tens of millions of times at start-up.
    const w = Math.PI * Math.min(hz, this.rate * 0.45) / this.rate, x2 = w * w;
    const g = w * (15 - x2) / (15 - 6 * x2);
    const k = 1 / q;
    const h = (x - (g + k) * this.band - this.low) / (1 + g * (g + k));
    const b = g * h + this.band;
    const l = g * b + this.low;
    this.band = g * h + b;
    this.low = g * b + l;
    this.lp = l; this.bp = b; this.hp = h;
    return this;
  }
}

/** Phase accumulator, for tones whose pitch bends. */
export class Phase {
  private p = 0;
  step(hz: number): number { this.p += hz / RATE; this.p -= Math.floor(this.p); return this.p; }
  sine(hz: number): number { return Math.sin(this.step(hz) * TAU); }
  saw(hz: number): number { return this.step(hz) * 2 - 1; }
  square(hz: number): number { return this.step(hz) < 0.5 ? 1 : -1; }
}

export type Take = Float32Array[];

export function take(seconds: number, channels: 1 | 2, make: (channel: number) => (t: number) => number, rate = RATE): Take {
  const length = Math.ceil(seconds * rate);
  const out: Take = [];
  for (let c = 0; c < channels; c++) {
    const sample = make(c);
    const data = new Float32Array(length);
    for (let i = 0; i < length; i++) data[i] = sample(i / rate);
    out.push(data);
  }
  return out;
}

export interface Mode { hz: number; amp: number; tau: number }

/** Struck metal or glass: a few decaying partials added into one channel from `at` seconds on. */
export function strike(data: Float32Array, at: number, modes: readonly Mode[], gain: number): void {
  const from = Math.floor(at * RATE);
  for (const m of modes) {
    const end = Math.min(data.length, from + Math.ceil(m.tau * 7 * RATE));
    // A rotating phasor: far cheaper than Math.sin for dozens of partials.
    const w = TAU * m.hz / RATE, cos = Math.cos(w), sin = Math.sin(w), damp = Math.exp(-1 / (m.tau * RATE));
    let re = 0, im = 1;
    for (let i = from; i < end; i++) {
      data[i]! += re * m.amp * gain;
      const r = (re * cos + im * sin) * damp;
      im = (im * cos - re * sin) * damp;
      re = r;
    }
  }
}

/** Scale to a peak and fade the last few ms, so no one-shot ends in a click. */
export function finish(t: Take, peak: number, fadeSeconds = 0.02): Take {
  let max = 0;
  for (const data of t) for (const v of data) max = Math.max(max, Math.abs(v));
  if (!(max > 0) || !Number.isFinite(max)) throw new Error('a one-shot rendered silent or broken');
  const fade = Math.floor(fadeSeconds * RATE);
  for (const data of t) {
    for (let i = 0; i < data.length; i++) {
      const left = data.length - 1 - i;
      data[i]! *= (peak / max) * (left < fade ? left / fade : 1);
    }
  }
  return t;
}

/** Make a loop seamless by folding its tail over its head. */
export function loopable(t: Take, overlapSeconds: number): Take {
  const n = Math.floor(overlapSeconds * RATE);
  return t.map((data) => {
    const length = data.length - n;
    const out = data.slice(0, length);
    for (let i = 0; i < n; i++) {
      const x = i / n;
      out[i] = data[i]! * Math.sqrt(x) + data[length + i]! * Math.sqrt(1 - x);
    }
    return out;
  });
}

export function toBuffer(t: Take, rate = RATE): AudioBuffer {
  const buffer = new AudioBuffer({ length: t[0]!.length, numberOfChannels: t.length, sampleRate: rate });
  t.forEach((data, c) => buffer.copyToChannel(data as Float32Array<ArrayBuffer>, c));
  return buffer;
}

/**
 * A bright hall: noise whose highs die first, with a short gap so transients stay clear of their own tail. Computed at the
 * context's own rate, because a convolver throws on any other.
 */
export function hall(seconds: number, rate: number): AudioBuffer {
  const t = take(seconds, 2, (c) => {
    const white = noiseSource(901 + c), dull = new Svf(rate);
    return (s) => {
      const late = s - 0.012;
      if (late < 0) return 0;
      const open = 9000 * Math.exp(-late * 1.6) + 700;
      return dull.run(white(), open, 0.6).lp * (0.75 * Math.exp(-late / (seconds * 0.19)) + 0.25 * Math.exp(-late / (seconds * 0.05)));
    };
  }, rate);
  // The same loudness at every rate, so the wet level is set by the send alone: more samples a second carry more energy.
  for (const data of t) {
    let e = 0;
    for (const v of data) e += v * v;
    const g = Math.sqrt(RATE / rate / e);
    for (let i = 0; i < data.length; i++) data[i]! *= g;
  }
  return toBuffer(t, rate);
}
