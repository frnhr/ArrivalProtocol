// The synthesis kit. Pure: numbers in, samples out, the same on every machine. Runs in a worker, in the page or in node.

export const RATE = 44100;
export const TAU = Math.PI * 2;

export type Rng = () => number;
/** White noise, -1..1. */
export function white(seed: number): Rng {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 2147483648 - 1;
  };
}
/** 0..1 */
export const unit = (r: Rng): number => r() * 0.5 + 0.5;
export const between = (r: Rng, a: number, b: number): number => a + (b - a) * unit(r);

/** Noise that falls 3 dB an octave, like most moving air. */
export function pink(seed: number): Rng {
  const w = white(seed);
  let a = 0, b = 0, c = 0;
  return () => {
    const x = w();
    a = 0.99765 * a + x * 0.099046;
    b = 0.963 * b + x * 0.2965164;
    c = 0.57 * c + x * 1.0526913;
    return (a + b + c + x * 0.1848) * 0.22;
  };
}
/** Noise that falls 6 dB an octave: rumble. */
export function brown(seed: number): Rng {
  const w = white(seed);
  let a = 0;
  return () => { a = a * 0.997 + w() * 0.077; return a; };
}
/** A slow random walk between -1 and 1 that turns about `hz` times a second. */
export function drift(seed: number, hz: number, rate = RATE): Rng {
  const w = white(seed);
  let a = w(), b = w(), p = 0;
  return () => {
    p += hz / rate;
    if (p >= 1) { p -= 1; a = b; b = w(); }
    return a + (b - a) * p * p * (3 - 2 * p);
  };
}

/** State-variable filter whose cutoff may move every sample. */
export class Svf {
  private l = 0;
  private b = 0;
  lp = 0; bp = 0; hp = 0;
  constructor(private readonly rate = RATE) {}
  run(x: number, hz: number, q: number): this {
    const w = Math.PI * Math.min(hz, this.rate * 0.45) / this.rate, x2 = w * w;
    const g = w * (15 - x2) / (15 - 6 * x2), k = 1 / q;
    const h = (x - (g + k) * this.b - this.l) / (1 + g * (g + k));
    const b = g * h + this.b, l = g * b + this.l;
    this.b = g * h + b; this.l = g * b + l;
    this.lp = l; this.bp = b * k; this.hp = h;
    return this;
  }
}

/** Smooth 0 to 1 between a and b. */
export const ramp = (t: number, a: number, b: number): number => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
/** Rises over `attack`, then falls to 0.37 every `tau`. */
export const pluck = (t: number, attack: number, tau: number): number =>
  t < 0 ? 0 : t < attack ? t / attack : Math.exp(-(t - attack) / tau);
/** Up at a, down at b. */
export const gate = (t: number, a: number, up: number, b: number, down: number): number => ramp(t, a, a + up) * (1 - ramp(t, b - down, b));

export type Buf = Float32Array;
export const silence = (seconds: number, rate = RATE): Buf => new Float32Array(Math.ceil(seconds * rate));
/** Adds make(t since `at`) for `seconds`. */
export function add(out: Buf, at: number, seconds: number, make: (t: number) => number, rate = RATE): void {
  const from = Math.max(0, Math.round(at * rate)), end = Math.min(out.length, from + Math.ceil(seconds * rate));
  for (let i = from; i < end; i++) out[i]! += make((i - from) / rate);
}

export interface Mode { hz: number; amp: number; tau: number }
/** The ringing of a metal plate: a uneven series, high modes dying first. `tau` is the ring time of the lowest mode. */
export function plate(f0: number, count: number, tau: number, seed: number, tilt = 0.8, damp = 0.9): Mode[] {
  const r = white(seed), side = between(r, 1.18, 1.62), all: number[] = [];
  for (let m = 1; m < 15; m++) for (let n = 1; n < 15; n++) all.push((m * m + side * n * n) / (1 + side));
  all.sort((a, b) => a - b);
  // Close together at the bottom, spread out towards the top, so that few modes cover the whole body.
  return Array.from({ length: count }, (_, i) => {
    const ratio = all[Math.min(all.length - 1, Math.floor(i ** 1.42))]! * between(r, 0.985, 1.015);
    return { hz: f0 * ratio, amp: ratio ** (-tilt * 0.62) * between(r, 0.45, 1) * (i % 2 ? -1 : 1), tau: tau * ratio ** (-damp * 0.72) };
  }).filter((m) => m.hz < 15000);
}
/** Hits the modes at `at`. `soft` is the length of the contact: a glove is slow, a hammer is fast. */
export function strike(out: Buf, at: number, modes: readonly Mode[], gain: number, soft = 0.0006, rate = RATE): void {
  const from = Math.max(0, Math.round(at * rate));
  for (const m of modes) {
    const w = TAU * m.hz / rate, cos = Math.cos(w), sin = Math.sin(w), damp = Math.exp(-1 / (m.tau * rate));
    // A half-sine push of `soft` seconds excites a mode less the higher it is.
    const reach = 1 / (1 + (m.hz * soft * 1.1) ** 2), end = Math.min(out.length, from + Math.ceil(m.tau * 7.5 * rate));
    const rise = Math.max(1, Math.round(soft * rate));
    let re = 0, im = 1;
    for (let i = from, n = 0; i < end; i++, n++) {
      out[i]! += re * m.amp * gain * reach * (n < rise ? n / rise : 1);
      const x = (re * cos + im * sin) * damp;
      im = (im * cos - re * sin) * damp;
      re = x;
    }
  }
}
/** A tiny contact click: two surfaces, no body. */
export function tick(out: Buf, at: number, hz: number, tau: number, gain: number, seed: number): void {
  const n = white(seed), f = new Svf();
  add(out, at, tau * 8, (t) => f.run(n(), hz, 1.4).bp * pluck(t, 0.0002, tau) * gain * 2.4);
}
/** A dull body: a falling low tone. */
export function thud(out: Buf, at: number, from: number, to: number, tau: number, gain: number): void {
  let p = 0;
  add(out, at, tau * 8, (t) => {
    p += (to + (from - to) * Math.exp(-t / (tau * 0.5))) / RATE;
    return Math.sin(p * TAU) * pluck(t, 0.003, tau) * gain;
  });
}

/** An electric joint: gear mesh, its harmonics and brush noise, speeding up and stopping. */
export function servo(out: Buf, at: number, seconds: number, hz: number, gain: number, seed: number, end = hz * 0.35): void {
  const n = white(seed), wob = drift(seed + 1, 17), body = new Svf(), body2 = new Svf(), grit = new Svf();
  let p = 0;
  add(out, at, seconds, (t) => {
    const run = ramp(t, 0, Math.min(0.12, seconds * 0.3)) * (1 - ramp(t, seconds - Math.min(0.09, seconds * 0.25), seconds));
    const f = (hz * 0.4 + (hz - hz * 0.4) * ramp(t, 0, seconds * 0.35) + (end - hz) * ramp(t, seconds * 0.7, seconds)) * (1 + wob() * 0.012);
    p += f / RATE;
    const a = p * TAU;
    const mesh = Math.sin(a) * 0.35 + Math.sin(a * 2 + 0.4) * 0.3 + Math.sin(a * 3.01) * 0.24 + Math.sin(a * 5) * 0.16 + Math.sin(a * 11.02) * 0.09;
    const cog = 0.72 + 0.28 * Math.sin(a / 6);
    const brush = grit.run(n(), f * 7, 1.2).bp * 0.35;
    const x = (mesh * cog + brush) * run;
    return (body.run(x, 760, 1.6).bp * 0.8 + body2.run(x, 2150, 2.2).bp * 0.55 + x * 0.14) * gain;
  });
}
/** Cloth or a glove: thousands of small slips. `push(t)` 0..1 is how hard it moves. */
export function rub(out: Buf, at: number, seconds: number, hz: number, gain: number, seed: number, push: (t: number) => number): void {
  const r = white(seed), n = pink(seed + 1), f = new Svf(), low = new Svf();
  let e = 0;
  add(out, at, seconds, (t) => {
    const p = push(t);
    if (unit(r) < 0.012 * p) e = Math.min(1.4, e + unit(r) * 0.9);
    e *= 0.9965;
    const x = n() * (e * 0.85 + 0.12) * p;
    return (f.run(x, hz * (0.8 + 0.4 * p), 0.8).bp * 1.6 + low.run(x, 210, 0.7).lp * 0.8) * gain;
  });
}
/** Metal under load: it sticks, slips and rings. */
export function groan(seconds: number, f0: number, seed: number): Buf {
  const out = silence(seconds), r = white(seed), wander = drift(seed + 3, 2.2);
  const push = silence(seconds), modes = plate(f0, 16, 0.22, seed + 5, 0.55, 0.7);
  let next = 0;
  for (let i = 0; i < push.length; i++) {
    const t = i / RATE, w = wander();
    if (i >= next) {
      push[i] = gate(t, 0, seconds * 0.35, seconds * 0.88, seconds * 0.4) * between(r, 0.5, 1);
      next = i + RATE / (26 + 22 * w + 30 * ramp(t, 0, seconds * 0.6)) * between(r, 0.86, 1.14);
    }
  }
  for (const m of modes) {
    const f = new Svf(), q = Math.PI * m.hz * m.tau;
    for (let i = 0; i < out.length; i++) out[i]! += f.run(push[i]!, m.hz, q).bp * m.amp * 6;
  }
  return out;
}

export function above(b: Buf, hz: number, rate = RATE): Buf {
  const f = new Svf(rate), g = new Svf(rate);
  for (let i = 0; i < b.length; i++) b[i] = g.run(f.run(b[i]!, hz, 0.7).hp, hz, 0.7).hp;
  return b;
}
/** Folds the tail over the head so that it repeats without a seam. */
export function loop(b: Buf, overlap: number, rate = RATE): Buf {
  const n = Math.floor(overlap * rate), length = b.length - n, out = b.slice(0, length);
  for (let i = 0; i < n; i++) {
    const x = i / n;
    out[i] = b[i]! * Math.sin(x * Math.PI / 2) + b[length + i]! * Math.cos(x * Math.PI / 2);
  }
  return out;
}
/** Takes out the very low end, sets the peak (dB) and, unless it loops, makes both ends silent. */
export function finish(b: Buf, peakDb: number, o: { loops?: boolean; rate?: number; cut?: number } = {}): Buf {
  const rate = o.rate ?? RATE;
  if (!o.loops) {
    const f = new Svf(rate);
    for (let i = 0; i < b.length; i++) b[i] = f.run(b[i]!, o.cut ?? 24, 0.7).hp;
    const inn = Math.round(0.0006 * rate), out = Math.round(0.03 * rate);
    for (let i = 0; i < inn; i++) b[i]! *= i / inn;
    for (let i = 0; i < out; i++) b[b.length - 1 - i]! *= i / out;
  }
  let max = 0;
  for (const v of b) max = Math.max(max, Math.abs(v));
  if (!(max > 0) || !Number.isFinite(max)) throw new Error('a sound came out silent or broken');
  const g = 10 ** (peakDb / 20) / max;
  for (let i = 0; i < b.length; i++) b[i]! *= g;
  return b;
}

/**
 * The echo of a room lined with metal: single early reflections, then noise whose top dies first, with a few standing waves.
 * One channel; call it with two seeds for left and right.
 */
export function room(rate: number, o: { size: number; seconds: number; bright: number; modes: number[] }, seed: number): Buf {
  const out = silence(o.seconds, rate), n = white(seed), r = white(seed + 9), dull = new Svf(rate), low = new Svf(rate), first = o.size / 343;
  add(out, first, o.seconds - first, (t) => {
    const env = Math.exp(-6.9 * t / o.seconds) * ramp(t, 0, first * 3);
    return low.run(dull.run(n(), o.bright * Math.exp(-t * 3.2 / o.seconds) + 350, 0.6).lp, 90, 0.7).hp * env;
  }, rate);
  for (let i = 1; i < 9; i++) {
    const at = Math.round((first * i * between(r, 0.8, 1.3)) * rate);
    if (at < out.length) out[at]! += 2.2 * r() / i;
  }
  for (const hz of o.modes) {
    const w = TAU * hz * between(r, 0.99, 1.01), ph = unit(r) * TAU;
    add(out, 0, o.seconds, (t) => Math.sin(w * t + ph) * Math.exp(-5 * t / o.seconds) * 0.014, rate);
  }
  const fade = Math.round(0.05 * rate);
  let e = 0;
  for (let i = 0; i < fade; i++) out[out.length - 1 - i]! *= i / fade;
  for (const v of out) e += v * v;
  const g = Math.sqrt(1 / e);
  for (let i = 0; i < out.length; i++) out[i]! *= g;
  return out;
}
