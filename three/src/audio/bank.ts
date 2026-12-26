// Every sound of the game, made here as a pure function of its variant number: first the room and the machines, then the instruments of the music.
import { RATE, TAU, Svf, above, add, between, brown, drift, finish, gate, loop, pink, plate, pluck, ramp, servo, silence, strike, thud, tick, unit, white, type Buf } from './dsp';

/** `root`: the note (MIDI) an instrument was made at. `wide`: two takes are the left and right of one sound. */
export interface Make { takes: number; rate?: number; loops?: boolean; wide?: boolean; root?: number; make(v: number): Buf }
const LOW = 22050;
export const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

// ------------------------------------------------------------------ the desk under the hands

/** A key: the cap lands on the plate, the spring answers, the cap comes back. */
function key(v: number): Buf {
  const out = silence(0.2), r = white(v + 11), cap = plate(between(r, 380, 470), 14, 0.011, 7, 0.55), base = plate(168, 10, 0.02, 8, 0.8), up = between(r, 0.062, 0.088);
  tick(out, 0.001, between(r, 1700, 2300), 0.0016, 0.3, v + 2);
  strike(out, 0.007, cap, 0.7, 0.0006); strike(out, 0.007, base, 0.8, 0.0012); thud(out, 0.007, 150, 95, 0.012, 0.45);
  strike(out, up, cap, 0.2, 0.0005); tick(out, up, 2600, 0.0012, 0.1, v + 5);
  return finish(out, -9 - unit(r) * 2.5);
}
const contact = (f: number, second: number, body: number, peak: number) => (): Buf => {
  const out = silence(0.16), m = plate(f, 9, 0.009, 230, 0.5);
  strike(out, 0.001, m, 0.7, 0.0005); tick(out, 0.001, f * 1.7, 0.0014, 0.22, 231);
  if (second) strike(out, 0.001 + second, m, 0.4, 0.0005);
  if (body) thud(out, 0.001, 170, 110, 0.014, body);
  return finish(out, peak);
};
/** A drawer on rails: it rolls and meets its stop. */
const drawer = (open: boolean) => (): Buf => {
  const len = open ? 0.15 : 0.11, out = silence(0.42), n = pink(282), f = new Svf(), roll = drift(283, 70), stop = plate(open ? 300 : 225, 16, 0.022, 281, 0.65);
  add(out, 0.003, len, (t) => f.run(n(), 620 + (open ? 900 : -900) * (t - len / 2), 1).bp * gate(t, 0, 0.03, len, 0.02) * (0.7 + 0.4 * roll()) * 0.7);
  strike(out, open ? 0.002 : len, stop, open ? 0.25 : 0.9, 0.0009); strike(out, open ? len : 0.002, stop, open ? 0.5 : 0.2, 0.0009);
  if (!open) thud(out, len, 128, 80, 0.02, 0.6);
  return finish(out, -12);
};
/** No: two soft low knocks. Not a buzzer. */
function no(): Buf {
  const out = silence(0.4), m = plate(196, 8, 0.02, 271, 1);
  for (const [at, f, g] of [[0.002, 196, 1], [0.105, 174.6, 0.8]] as const) { strike(out, at, m, 0.3 * g, 0.002); add(out, at, 0.16, (t) => (Math.sin(TAU * f * t) + 0.25 * Math.sin(TAU * f * 2 * t)) * pluck(t, 0.004, 0.035) * g * 0.7); }
  return finish(out, -11);
}
/** Plain tones one after another, soft edged. */
const tones = (list: readonly (readonly [at: number, midi: number, gain: number, tau: number])[], seconds: number, peak: number, over = 0.18) => (): Buf => {
  const out = silence(seconds);
  for (const [at, m, g, tau] of list) { const w = TAU * hz(m); add(out, at, seconds - at, (t) => (Math.sin(w * t) + over * Math.sin(2 * w * t) * Math.exp(-t * 9) + over * 0.4 * Math.sin(3 * w * t) * Math.exp(-t * 16)) * pluck(t, 0.004, tau) * g); }
  return finish(out, peak);
};

// ------------------------------------------------------------------ the machine

/** Drive head: a tiny motor pulse and the arm stopping. */
function disk(v: number): Buf {
  const out = silence(0.09), r = white(v + 511), m = plate(between(r, 240, 330), 10, 0.009, 512, 0.7), n = 1 + v % 3;
  for (let i = 0; i < n; i++) { strike(out, 0.002 + i * 0.011, m, 0.6 - i * 0.12, 0.0008); tick(out, 0.002 + i * 0.011, between(r, 1300, 2100), 0.0011, 0.16, v * 5 + i); }
  thud(out, 0.002, 130, 90, 0.007, 0.4);
  return finish(out, -12);
}
/** One wheel of the breaker going past a tooth. */
function rattle(v: number): Buf { const out = silence(0.05), m = plate(900 + v * 73, 7, 0.0045, 521, 0.6); strike(out, 0.001, m, 0.7, 0.0004); tick(out, 0.001, 2500 + v * 160, 0.0008, 0.18, v + 3); return finish(out, -16); }
/** The wheel stops: a bolt. */
function lock(v: number): Buf {
  const out = silence(0.4), m = plate(410 + v * 17, 18, 0.03, 531, 0.45), low = plate(132, 12, 0.05, 532, 0.7);
  tick(out, 0.001, 3000, 0.002, 0.5, v + 1); strike(out, 0.001, m, 0.9, 0.0003); strike(out, 0.002, low, 0.9, 0.001); thud(out, 0.002, 165, 78, 0.022, 0.9);
  strike(out, 0.031, m, 0.22, 0.0004);
  return finish(out, -4);
}
function relay(v: number): Buf {
  const out = silence(0.3), m = plate(620 + v * 90, 12, 0.017, 44 + v, 0.5);
  strike(out, 0.002, m, 0.7, 0.0005); tick(out, 0.002, 2100, 0.002, 0.3, v); strike(out, 0.014, m, 0.25, 0.0005); thud(out, 0.002, 170, 110, 0.012, 0.4);
  return finish(out, -8);
}
function lamp(v: number): Buf {
  const out = silence(0.9), m = plate(v ? 520 : 610, 14, 0.026, 31 + v, 0.5), b = plate(121, 12, 0.07, 33, 0.7);
  strike(out, 0.002, m, 0.9, 0.0004); strike(out, 0.003, b, 0.7, 0.0015); strike(out, 0.03, m, 0.5, 0.0004); thud(out, 0.003, 118, 70, 0.03, 0.7);
  add(out, 0.03, 0.8, (t) => (Math.sin(TAU * 100 * t) + 0.5 * Math.sin(TAU * 200 * t + 1) + 0.3 * Math.sin(TAU * 300 * t)) * gate(t, 0, 0.02, 0.8, 0.6) * 0.05 * (1 + 2 * Math.exp(-t * 12)));
  return finish(out, -6);
}
function teletype(v: number): Buf { const out = silence(0.07), m = plate(760 + v * 41, 9, 0.006, 541, 0.5); tick(out, 0.001, 2300, 0.0015, 0.35, v + 9); strike(out, 0.001, m, 0.6, 0.0005); thud(out, 0.002, 210, 140, 0.007, 0.5); return finish(out, -13); }
/** A counter of small metal wheels. */
function counter(v: number): Buf { const out = silence(0.12), m = plate(1500 + v * 60, 7, 0.02, 551, 0.8); strike(out, 0.001, m, 0.5, 0.0004); tick(out, 0.001, 2700, 0.001, 0.2, v); return finish(out, -16); }

// ------------------------------------------------------------------ the line

/** Telephone band. */
const phone = (b: Buf, hi = 3000): Buf => { const f = new Svf(), g = new Svf(); for (let i = 0; i < b.length; i++) b[i] = g.run(f.run(b[i]!, 330, 0.7).hp, hi, 0.7).lp; return b; };
const ROW = [697, 770, 852, 941], COL = [1209, 1336, 1477, 1633];
const PAIRS = [[0, 0], [1, 1], [0, 2], [2, 1], [1, 3], [2, 2], [3, 1], [3, 3]] as const;
/** A hop: two pairs of tones, then the far exchange picks up with a breath of carrier. */
function dial(v: number): Buf {
  const out = silence(0.85), n = pink(v + 601), f = new Svf(), a = PAIRS[v % 8]!, b = PAIRS[(v * 3 + 1) % 8]!, far = 1000 + v * 55;
  for (const [i, p] of [a, b].entries()) add(out, 0.004 + i * 0.135, 0.1, (t) => (Math.sin(TAU * ROW[p[0]]! * t) * 0.55 + Math.sin(TAU * COL[p[1]]! * t) * 0.4) * gate(t, 0, 0.006, 0.1, 0.012));
  add(out, 0.31, 0.5, (t) => (Math.sin(TAU * far * t) * 0.13 + f.run(n(), far, 1.2).bp * 0.5) * gate(t, 0, 0.012, 0.5, 0.4) * Math.exp(-t * 5));
  tick(out, 0.3, 1500, 0.003, 0.35, v + 1);
  return finish(phone(out), -14);
}
/** Two machines agree: answer tone, a question and a reply, a burst of data, and the line goes clear on A and D. */
function handshake(): Buf {
  const out = silence(2.6), r = white(611), n = white(612), f = new Svf();
  let bit = 0, sym = 0, p = 0;
  add(out, 0.01, 0.3, (t) => Math.sin(TAU * 2100 * t + 1.2 * Math.sin(TAU * 15 * t)) * gate(t, 0, 0.02, 0.3, 0.03) * 0.28);
  for (const [at, a, b] of [[0.35, 1200, 1800], [0.5, 980, 1650]] as const) add(out, at, 0.12, (t) => (Math.sin(TAU * a * t) + 0.6 * Math.sin(TAU * b * t)) * gate(t, 0, 0.008, 0.12, 0.015) * 0.3);
  add(out, 0.66, 0.5, (t) => {
    if (--bit <= 0) { bit = RATE / 300; sym = Math.floor(unit(r) * 3.999); }
    p += (1200 + sym * 400) / RATE;
    return (Math.sin(TAU * p) * 0.4 + f.run(n(), 1750, 0.8).bp * 0.55 * ramp(t, 0.1, 0.4)) * gate(t, 0, 0.02, 0.5, 0.14) * 0.6;
  });
  phone(out);
  for (const [at, m, g] of [[1.16, 81, 0.24], [1.3, 86, 0.2]] as const) add(out, at, 1.25, (t) => Math.sin(TAU * hz(m) * t) * pluck(t, 0.012, 0.3) * g);
  return finish(out, -13);
}
/** The line goes dead in the hand: a heavy contactor, and the last of the current. */
function cut(): Buf {
  const out = silence(1.3), b = plate(61, 24, 0.13, 621, 0.65, 0.8), m = plate(340, 16, 0.024, 622, 0.5);
  tick(out, 0.001, 2200, 0.003, 0.7, 1); strike(out, 0.001, m, 0.7, 0.0004); strike(out, 0.003, b, 1, 0.0018); thud(out, 0.002, 96, 34, 0.085, 1.7); strike(out, 0.052, m, 0.2, 0.0006);
  return finish(out, -2);
}
/** The carrier tears. */
function lost(): Buf {
  const out = silence(1.5), n = white(631), f = new Svf(), bits = drift(632, 45), g = new Svf();
  add(out, 0, 1.2, (t) => { const on = t < 0.12 || bits() > -0.5 + 1.2 * t ? 1 : 0.04, x = n(); return (f.run(x, 1900 - 900 * t, 0.7).bp * 0.8 + g.run(x, 480, 0.8).bp * 0.5 + Math.sin(TAU * (1100 - 500 * t * t) * t) * 0.12) * on * gate(t, 0, 0.003, 1.2, 0.5); });
  thud(out, 0, 90, 40, 0.06, 0.5);
  return finish(out, -7);
}
/** A receiver opens on a carrier. */
function tune(): Buf {
  const out = silence(2.4), n = white(641), f = new Svf(), w = drift(642, 9);
  let p = 0;
  add(out, 0, 2.3, (t) => { p += (620 + 900 * Math.exp(-t * 4) + 8 * w()) / RATE; return f.run(n(), 2400 - 1200 * ramp(t, 0, 0.7), 0.7).bp * (0.12 + 0.6 * Math.exp(-t * 3.2)) * (1 + 0.4 * w()) * gate(t, 0, 0.01, 2.3, 1) + Math.sin(TAU * p) * 0.09 * gate(t, 0.05, 0.15, 1.5, 0.9); });
  tick(out, 0.001, 1700, 0.003, 0.5, 2);
  return finish(phone(out), -12);
}
function carrier(): Buf {
  const out = silence(9), n = white(651), f = new Svf(), w = drift(652, 1.3), c = drift(653, 7);
  add(out, 0, 9, (t) => f.run(n(), 1300 + 260 * w(), 0.6).bp * (0.5 + 0.12 * c()) + Math.sin(TAU * 610 * t) * 0.02);
  return finish(loop(phone(out, 2400), 2), -12, { loops: true });
}
/** The hang alarm: a hollow pair of tones that wants an answer. Half a second; repeated by the director. */
const alarm = (): Buf => { const out = silence(0.46), f = new Svf(); add(out, 0, 0.42, (t) => { const h = t < 0.2 ? 622.25 : 466.16, a = TAU * h * t; return f.run((Math.sin(a) + 0.4 * Math.sin(3 * a) + 0.15 * Math.sin(5 * a)) * (gate(t, 0, 0.006, 0.17, 0.02) + gate(t, 0.2, 0.006, 0.4, 0.05)), 2200, 0.7).lp; }); return finish(out, -11); };
/** Found. A low fall in the floor and one high thin tone that stays. */
function located(): Buf {
  const out = silence(5), b = plate(48, 26, 0.7, 661, 0.6, 0.7), n = brown(662), f = new Svf();
  let p = 0, q = 0;
  strike(out, 0.01, b, 0.8, 0.003); thud(out, 0.01, 72, 28, 0.3, 1.3);
  add(out, 0, 4.6, (t) => { p += (146.8 - 73.4 * ramp(t, 0.1, 2.6)) / RATE; q += 155.6 / RATE; const e = gate(t, 0, 0.05, 4.6, 3.4); return (Math.sin(TAU * p) + 0.4 * Math.sin(TAU * p * 2) + 0.25 * Math.sin(TAU * p * 3)) * 0.35 * e + Math.sin(TAU * q * 2) * 0.1 * e * ramp(t, 0.2, 1) + f.run(n(), 150, 0.7).lp * 0.8 * e; });
  return finish(out, -5);
}
/** Somebody walks back one hop: a far relay and its echo down the wire. */
function trail(): Buf { const out = silence(1.7), m = plate(330, 14, 0.04, 671, 0.6); for (let i = 0; i < 4; i++) { strike(out, 0.004 + i * 0.21, m, 0.8 * 0.42 ** i, 0.0006 + i * 0.0012); thud(out, 0.004 + i * 0.21, 110, 73, 0.05, 0.6 * 0.42 ** i); } add(out, 0.02, 1.2, (t) => Math.sin(TAU * 155.56 * t) * pluck(t, 0.03, 0.3) * 0.25); return finish(phone(out, 1800), -9); }

// ------------------------------------------------------------------ heard through a hull

function rumble(): Buf {
  const out = silence(10), n = brown(171), w = pink(172), f = new Svf(), g = new Svf(), s1 = drift(173, 3.1), s2 = drift(174, 0.7);
  add(out, 0, 10, (t) => (f.run(n(), 190, 0.7).lp * 1.6 + Math.sin(TAU * 37 * t) * 0.24 + Math.sin(TAU * 52.6 * t + 2 * s2()) * 0.3 + Math.sin(TAU * 73.4 * t + s2()) * 0.24 + Math.sin(TAU * 118 * t + s1()) * 0.12 + g.run(w(), 330, 0.9).bp * 0.7) * (1 + 0.2 * s1() + 0.16 * s2()));
  return finish(loop(above(out, 32), 2), -6, { loops: true });
}
function ignition(): Buf {
  const out = silence(3.4), hull = plate(43, 32, 0.7, 175, 0.6, 0.7), n = brown(176), f = new Svf(), v = plate(290, 12, 0.03, 177, 0.5);
  strike(out, 0.003, v, 0.5, 0.0006); strike(out, 0.14, v, 0.3, 0.0006); thud(out, 0.3, 66, 29, 0.28, 1.4); strike(out, 0.3, hull, 0.6, 0.004);
  add(out, 0.28, 3, (t) => f.run(n(), 90 + 480 * pluck(t, 0.15, 0.5), 0.7).lp * pluck(t, 0.09, 0.8) * (1 - ramp(t, 2.2, 3)) * 2.4);
  return finish(out, -4);
}
function cutoff(): Buf { const out = silence(4), hull = plate(45, 32, 0.9, 177, 0.5, 0.65), r = white(178); strike(out, 0.01, hull, 0.9, 0.005); thud(out, 0.01, 56, 32, 0.16, 1); for (let i = 0; i < 6; i++) strike(out, 0.4 + 2.6 * unit(r), hull.slice(6), 0.08 * unit(r) + 0.02, 0.001); return finish(out, -7); }
/** Wheels take the spin out of a ship: the whine climbs with the load, then eases down and is gone. */
function gyro(): Buf {
  const S = 9.5, out = silence(S), n = pink(701), f = new Svf(), body = new Svf(), w = drift(702, 3), hull = plate(84, 18, 0.2, 703, 0.6);
  let p = 0;
  strike(out, 0.01, hull, 0.5, 0.002);
  add(out, 0, S - 0.2, (t) => {
    const h = (150 + 420 * ramp(t, 0.1, 2) - 440 * ramp(t, 2.6, S - 0.4)) * (1 + 0.004 * w()), e = gate(t, 0, 0.6, S - 0.2, 5.5);
    p += h / RATE; const a = TAU * p;
    return body.run((Math.sin(a) * 0.5 + Math.sin(2 * a) * 0.3 + Math.sin(3.01 * a) * 0.16 + Math.sin(0.5 * a) * 0.4 + f.run(n(), h * 3, 2).bp * 0.35) * (0.8 + 0.2 * Math.sin(a / 9)) * e, 1500, 0.6).lp;
  });
  strike(out, S - 1.2, hull, 0.16, 0.003);
  return finish(out, -9);
}
/** Four seconds of a big slow door, heard in the frame. */
function bay(): Buf {
  const S = 5.4, run = 4.1, out = silence(S), hull = plate(58, 26, 0.35, 711, 0.5, 0.7), latch = plate(210, 16, 0.05, 712, 0.5), n = pink(713), f = new Svf(), r = white(714), roll = drift(715, 14);
  for (const at of [0.01, 0.16, 0.3]) { strike(out, at, latch, 0.7, 0.0007); thud(out, at, 120, 74, 0.03, 0.5); }
  servo(out, 0.45, run, 118, 0.4, 716, 90);
  add(out, 0.45, run, (t) => f.run(n(), 300, 0.9).bp * gate(t, 0, 0.3, run, 0.2) * (0.6 + 0.5 * roll()) * 0.9);
  for (let i = 0; i < 15; i++) strike(out, 0.6 + i * 0.26 + unit(r) * 0.03, hull, 0.05 + 0.03 * unit(r), 0.002);
  strike(out, 0.45 + run, hull, 0.7, 0.002); thud(out, 0.45 + run, 80, 42, 0.09, 1);
  return finish(out, -6);
}
/** A clamp takes the hull. */
function clamp(): Buf {
  const out = silence(6), hull = plate(38, 38, 1.2, 191, 0.55, 0.62), latch = plate(148, 24, 0.14, 192, 0.4, 0.7);
  strike(out, 0.02, hull, 1, 0.006); thud(out, 0.02, 60, 27, 0.22, 1.7); strike(out, 0.02, latch, 0.25, 0.002);
  for (let i = 0; i < 6; i++) { strike(out, 1.4 + i * 0.21, latch, 0.5, 0.0008); thud(out, 1.4 + i * 0.21, 95, 60, 0.04, 0.4); }
  strike(out, 3.1, hull, 0.4, 0.004);
  return finish(out, -3);
}

// ------------------------------------------------------------------ the room

/** Fan, a faint mains hum, and the room round them. Nothing in it repeats that the ear can find. */
function fan(v: number): Buf {
  const S = 17, out = silence(S, LOW), n = pink(721 + v), m = brown(725 + v), f = new Svf(LOW), g = new Svf(LOW), w = drift(727, 0.35, LOW), q = drift(728 + v, 0.6, LOW);
  let p = 0;
  add(out, 0, S, (t) => {
    p += (87 + 0.35 * w()) / LOW; const a = TAU * p;
    return f.run(n(), 520 + 60 * q(), 0.5).lp * 0.55 + m() * 0.22 + g.run(n(), 1900, 0.6).bp * 0.05 + (Math.sin(a) * 0.05 + Math.sin(a * 2 + 1) * 0.022) * (1 + 0.3 * q())
      + Math.sin(TAU * 50 * t) * 0.03 + Math.sin(TAU * 100 * t + 0.6) * 0.028 + Math.sin(TAU * 150 * t) * 0.012 + Math.sin(TAU * 300 * t) * 0.004;
  }, LOW);
  return finish(loop(out, 3, LOW), -12, { loops: true, rate: LOW });
}

// ------------------------------------------------------------------ instruments

/** One cycle of a wave with these harmonics. */
const table = (amp: (h: number) => number, count: number, seed: number): Buf => { const t = new Float32Array(2049), r = white(seed); for (let h = 1; h <= count; h++) { const a = amp(h), ph = unit(r) * TAU; for (let i = 0; i <= 2048; i++) t[i]! += a * Math.sin(TAU * h * i / 2048 + ph); } return t; };
const at = (t: Buf, p: number): number => { const x = (p - Math.floor(p)) * 2048, i = x | 0; return t[i]! + (t[i + 1]! - t[i]!) * (x - i); };
/** Held chords: several slightly different voices, each a whole number of cycles long, so the loop has no seam. */
const pad = (root: number, seed: number, soft: number, count: number, air: number) => (v: number): Buf => {
  const S = 11, N = S * LOW, out = new Float32Array(N), dull = table((h) => h ** -(soft + 0.9), count, seed), bright = table((h) => h ** -soft, count, seed + 1), r = white(seed + 3 + v * 7), n = pink(seed + 9 + v), f = new Svf(LOW), g = new Svf(LOW);
  const voices = Array.from({ length: 5 }, (_, i) => ({ c: Math.round(hz(root) * 2 ** (((i - 2) * 4.2 + r() * 1.4) / 1200) * S), ph: unit(r), sway: 1 + Math.floor(unit(r) * 3), off: unit(r) }));
  for (let i = 0; i < N; i++) {
    let y = 0; const x = i / N;
    for (const o of voices) { const p = o.c * x + o.ph + 0.012 * Math.sin(TAU * (o.sway * 6 * x + o.off)), open = 0.5 + 0.5 * Math.sin(TAU * (o.sway * x + o.off)); y += at(dull, p) * (1 - open * 0.7) + at(bright, p) * open * 0.55; }
    out[i] = y * 0.2;
  }
  // Breath in the note: noise tuned to it, faded so that it also closes on itself.
  if (air) { const b = new Float32Array(N + LOW); for (let i = 0; i < b.length; i++) b[i] = f.run(n(), hz(root) * 2, 14).bp + g.run(n(), hz(root) * 4, 18).bp * 0.5; const c = loop(b, 1, LOW); for (let i = 0; i < N; i++) out[i]! += c[i]! * air; }
  return finish(out, -10, { loops: true, rate: LOW });
};
/** Old sampler memory: 11 bits and a little hiss. It gives the plucks their dust. */
const dusty = (b: Buf, bits: number, seed: number): Buf => { const n = white(seed), q = 2 ** (bits - 1); let e = 0; for (let i = 0; i < b.length; i++) { e = Math.max(Math.abs(b[i]!), e * 0.9995); b[i] = Math.round(b[i]! * q + n() * 0.5) / q * Math.min(1, e * 40); } return b; };
const plucked = (root: number) => (v: number): Buf => {
  const S = 1.5, out = silence(S, LOW), t0 = table((h) => (h % 2 ? 1 : 0.35) * h ** -1.25, 18, 801), f = new Svf(LOW), F = hz(root), w = drift(803 + v, 5, LOW);
  let p = 0;
  add(out, 0, S, (t) => { p += F * (1 + 0.0009 * w()) / LOW; return f.run(at(t0, p) + at(t0, p * 1.004) * 0.5, F * (1.6 + 7 * Math.exp(-t / 0.11)), 0.9).lp * pluck(t, 0.004, 0.26); }, LOW);
  return finish(dusty(finish(out, -3, { rate: LOW }), 9, 805 + v), -9, { rate: LOW });
};
/** Tines: a soft hammer, a bright moment, a long round note. */
const tine = (root: number) => (): Buf => {
  const S = 4.5, out = silence(S, LOW), F = hz(root), trem = 4.6;
  add(out, 0, S, (t) => { const a = TAU * F * t, m = 1.5 * Math.exp(-t / 0.35) + 0.25; return (Math.sin(a + m * Math.sin(a)) + 0.18 * Math.sin(a * 7 + 0.4) * Math.exp(-t / 0.05) + 0.4 * Math.sin(a * 1.002)) * pluck(t, 0.005, 1.1) * (1 + 0.12 * Math.sin(TAU * trem * t)); }, LOW);
  return finish(out, -9, { rate: LOW });
};
const glass = (root: number) => (): Buf => { const S = 6, out = silence(S, LOW), F = hz(root); add(out, 0, S, (t) => { const a = TAU * F * t; return (Math.sin(a) + 0.5 * Math.sin(a * 1.0035) + 0.3 * Math.sin(a * 2.005) * Math.exp(-t * 1.2) + 0.14 * Math.sin(a * 2.76) * Math.exp(-t * 3)) * pluck(t, 0.02, 1.5); }, LOW); return finish(out, -10, { rate: LOW }); };
/** Round and sparse. */
const bass = (root: number) => (): Buf => { const S = 3.2, out = silence(S, LOW), F = hz(root), f = new Svf(LOW), t0 = table((h) => h ** -1.5, 12, 811); add(out, 0, S, (t) => (Math.sin(TAU * F * t) * 0.9 + f.run(at(t0, F * t), 160 + 520 * Math.exp(-t / 0.12), 0.8).lp * 0.7) * pluck(t, 0.007, 1) * (1 - ramp(t, 2.4, 3.1)), LOW); return finish(out, -6, { rate: LOW, cut: 28 }); };
/** The muted note that carries job and trace. */
const pulse = (root: number, tau: number, open: number) => (): Buf => { const S = 0.8, out = silence(S, LOW), F = hz(root), f = new Svf(LOW), g = new Svf(LOW), t0 = table((h) => 1 / h, 50, 821); add(out, 0, S, (t) => { const x = at(t0, F * t) + at(t0, F * 1.006 * t), c = 110 + open * Math.exp(-t / (tau * 0.6)); return g.run(f.run(x, c, 1.3).lp, c * 1.6, 0.7).lp * pluck(t, 0.003, tau) + Math.sin(TAU * F * t) * 0.6 * pluck(t, 0.003, tau); }, LOW); return finish(out, -7, { rate: LOW, cut: 30 }); };
function kick(): Buf { const out = silence(0.5); let p = 0; add(out, 0, 0.45, (t) => { p += (46 + 90 * Math.exp(-t / 0.022)) / RATE; return Math.sin(TAU * p) * pluck(t, 0.002, 0.105); }); tick(out, 0.001, 1500, 0.002, 0.07, 831); return finish(out, -4); }
const hat = (v: number): Buf => { const out = silence(v === 2 ? 0.35 : 0.1), n = white(841 + v), f = new Svf(), g = new Svf(); add(out, 0, out.length / RATE, (t) => g.run(f.run(n(), 6200, 0.8).hp, 9000, 0.7).lp * pluck(t, 0.001, v === 2 ? 0.07 : 0.016 + v * 0.006)); return finish(out, -14); };
function rim(): Buf { const out = silence(0.35), n = pink(851), f = new Svf(), m = plate(395, 10, 0.022, 852, 0.6); strike(out, 0.001, m, 0.7, 0.0005); add(out, 0, 0.3, (t) => f.run(n(), 1650, 0.7).bp * pluck(t, 0.002, 0.055) * 0.9); return finish(out, -9); }
const shaker = (v: number): Buf => { const out = silence(0.16), n = white(861 + v), f = new Svf(); add(out, 0, 0.15, (t) => f.run(n(), 4300, 0.9).bp * gate(t, 0, 0.03, 0.13, 0.08)); return finish(out, -16); };
/** Low drum of the fall: a chest, not a kit. */
function heart(): Buf { const out = silence(1.1), n = brown(871), f = new Svf(); thud(out, 0.003, 78, 41, 0.12, 1); add(out, 0, 0.5, (t) => f.run(n(), 190, 0.8).lp * pluck(t, 0.006, 0.09) * 1.2); return finish(out, -5); }

const one = (make: () => Buf): Make => ({ takes: 1, make });
const held = (root: number, make: (v: number) => Buf): Make => ({ takes: 2, wide: true, loops: true, rate: LOW, root, make });
const note = (root: number, make: (v: number) => Buf, takes = 1): Make => ({ takes, rate: LOW, root, make });
export const BANK = {
  'ui-key': { takes: 7, make: key }, 'ui-click': one(contact(820, 0.012, 0.3, -11)), 'ui-hover': one(contact(1900, 0, 0, -26)), 'ui-pick': one(contact(690, 0.016, 0.5, -10)), 'ui-drop': one(contact(430, 0.008, 0.9, -8)),
  'ui-open': one(drawer(true)), 'ui-close': one(drawer(false)), 'ui-no': one(no),
  done: one(tones([[0.002, 74, 0.6, 0.12], [0.11, 81, 0.5, 0.22]], 1, -14)), mail: one(tones([[0.002, 81, 0.5, 0.2], [0.16, 76, 0.45, 0.24], [0.32, 77, 0.4, 0.45]], 1.9, -13)),
  opened: one(tones([[0.002, 62, 0.6, 0.3], [0.05, 69, 0.45, 0.3], [0.1, 76, 0.35, 0.45]], 1.7, -13)), contract: one(tones([[0.002, 65, 0.5, 0.3], [0.13, 72, 0.45, 0.35], [0.26, 76, 0.4, 0.6]], 2.2, -13)), sad: one(tones([[0.002, 65, 0.5, 0.35], [0.22, 61, 0.5, 0.7]], 2.4, -14)),
  fan: { takes: 2, wide: true, loops: true, rate: LOW, make: fan },
  disk: { takes: 9, make: disk }, rattle: { takes: 5, make: rattle }, lock: { takes: 3, make: lock }, relay: { takes: 3, make: relay }, lamp: { takes: 2, make: lamp }, teletype: { takes: 5, make: teletype }, counter: { takes: 4, make: counter },
  dial: { takes: 8, make: dial }, handshake: one(handshake), cut: one(cut), lost: one(lost), tune: one(tune), carrier: { takes: 1, loops: true, make: carrier }, alarm: one(alarm), located: one(located), trail: one(trail),
  beep: one(() => { const o = silence(0.12), w = TAU * hz(86); add(o, 0, 0.1, (t) => (Math.sin(w * t) + 0.12 * Math.sin(2 * w * t)) * gate(t, 0, 0.004, 0.075, 0.03)); return finish(o, -10); }),
  tone: { takes: 1, loops: true, make: () => { const n = Math.round(hz(86)), w = TAU * n, o = silence(1); add(o, 0, 1, (t) => Math.sin(w * t) + 0.12 * Math.sin(2 * w * t)); return finish(o, -10, { loops: true }); } },
  red: one(() => { const o = silence(0.3), m = plate(280, 12, 0.02, 681, 0.6); strike(o, 0.001, m, 0.9, 0.0005); add(o, 0, 0.25, (t) => Math.sin(TAU * hz(63) * t) * pluck(t, 0.003, 0.05) * 0.7); return finish(o, -9); }),
  amber: one(() => { const o = silence(0.12), m = plate(1100, 8, 0.012, 691, 0.7); strike(o, 0.001, m, 0.8, 0.0004); return finish(o, -14); }),
  rumble: { takes: 1, loops: true, make: rumble }, ignition: one(ignition), cutoff: one(cutoff), gyro: one(gyro), bay: one(bay), clamp: one(clamp),
  'm-pad': held(57, pad(57, 901, 0.72, 26, 0.7)), 'm-padhi': held(66, pad(66, 911, 0.9, 18, 1)), 'm-str': held(74, pad(74, 921, 0.95, 12, 0.5)),
  'm-cluster': held(50, (v) => { const a = pad(50, 931, 0.95, 20, 0)(v), b = pad(51, 941, 0.95, 20, 0)(v); for (let i = 0; i < a.length; i++) a[i] = (a[i]! + b[i]!) * 0.7; return a; }),
  'm-arp': note(69, plucked(69), 3), 'm-arplo': note(57, plucked(57), 2), 'm-tine': note(69, tine(69)), 'm-glass': note(81, glass(81)), 'm-bass': note(38, bass(38)), 'm-pulse': note(38, pulse(38, 0.14, 2600)), 'm-drive': note(38, pulse(38, 0.11, 4400)),
  'm-kick': one(kick), 'm-hat': { takes: 3, make: hat }, 'm-rim': one(rim), 'm-shaker': { takes: 3, make: shaker }, 'm-heart': one(heart),
} satisfies Record<string, Make>;

export type SoundName = keyof typeof BANK;
export type Instrument = Extract<SoundName, `m-${string}`>;
export const NAMES = Object.keys(BANK) as SoundName[];
export interface Rendered { name: SoundName; rate: number; takes: Buf[] }
export function render(name: SoundName): Rendered { const m: Make = BANK[name]; return { name, rate: m.rate ?? RATE, takes: Array.from({ length: m.takes }, (_, v) => m.make(v)) }; }
export const info = (name: SoundName): Make => BANK[name];
