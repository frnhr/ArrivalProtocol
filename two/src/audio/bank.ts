// Every sound that is made here and not recorded, as a pure function of its variant number.
import {
  RATE, TAU, Svf, above, add, between, brown, drift, finish, gate, groan, loop, pink, plate, pluck, ramp, rub, servo, silence, strike, thud, tick, unit, white,
  type Buf,
} from './dsp';

interface Make { takes: number; rate?: number; make(v: number): Buf }
const LOW = 22050;

/** Air through a mouth and a mask: noise shaped by four resonances that move as the mouth opens. */
function breath(seconds: number, seed: number, o: { in: boolean; strain: number; peak: number }): Buf {
  const out = silence(seconds), n = pink(seed), w = white(seed + 2), flut = drift(seed + 1, 9 + 9 * o.strain), slow = drift(seed + 4, 2.5);
  const shape = o.in ? [430, 1180, 2450, 3900] : [340, 830, 1750, 2900];
  const level = o.in ? [0.55, 1, 0.75, 0.42] : [1, 0.8, 0.36, 0.16];
  const f = shape.map(() => new Svf()), puff = new Svf(), top = new Svf(), sh = white(seed + 8);
  const tune = shape.map(() => 1 + sh() * 0.07);
  let vp = 0;
  add(out, 0, seconds, (t) => {
    const x = t / seconds;
    // In: slow start, quick stop. Out: quick start, long fall.
    const env = o.in ? ramp(x, 0, 0.42) * (1 - ramp(x, 0.7, 0.98)) : ramp(x, 0, 0.13) * Math.exp(-2.6 * Math.max(0, x - 0.13)) * (1 - ramp(x, 0.75, 1));
    const catchy = o.strain > 0 ? 1 - 0.45 * o.strain * ramp(Math.sin(x * TAU * (o.in ? 3.2 : 4.4)), 0.2, 1) : 1;
    const flow = env * (1 + flut() * (0.12 + 0.3 * o.strain)) * (1 + slow() * 0.15) * catchy;
    const open = o.in ? 0.88 + 0.22 * x : 1.08 - 0.2 * x;
    const src = (n() * 0.8 + w() * 0.3) * flow;
    let y = 0;
    for (let i = 0; i < 4; i++) y += f[i]!.run(src, shape[i]! * tune[i]! * open, 2.6 + i * 0.6).bp * level[i]! * 2.2;
    // Strained: the throat narrows and almost speaks.
    if (o.strain > 0) {
      vp += (o.in ? 268 : 176) * (1 + slow() * 0.09 + 0.12 * x) / RATE; vp -= Math.floor(vp);
      y += f[1]!.bp * (vp < 0.3 ? 1.5 : 0) * o.strain * 0.55;
    }
    y += puff.run(src, 105, 0.8).lp * (o.in ? 0.5 : 2.2) * flow;
    return top.run(y, 6200, 0.6).lp;
  });
  if (o.in) { tick(out, seconds * 0.05, 1500, 0.006, 0.16, seed + 20); tick(out, seconds * 0.93, 900, 0.008, 0.12, seed + 21); }
  return finish(out, o.peak);
}

/** A magnetic boot: the magnet takes hold, then the weight comes down through the plate. */
function boot(v: number): Buf {
  const out = silence(0.75), r = white(v + 71), m = plate(between(r, 118, 142), 22, 0.11, v % 3 + 5, 0.5, 0.75), t0 = 0.012;
  tick(out, t0, between(r, 1500, 2100), 0.004, 0.35, v + 1);
  strike(out, t0, m, 0.5, 0.0012);
  strike(out, t0 + between(r, 0.052, 0.07), m, 0.22, 0.002);
  thud(out, t0, 98, 58, 0.05, 1);
  rub(out, 0.02, 0.24, 900, 0.16, v + 8, (t) => pluck(t, 0.03, 0.08));
  return finish(out, -3);
}
function release(v: number): Buf {
  const out = silence(0.3), m = plate(310, 12, 0.04, 3, 0.6);
  servo(out, 0, 0.05, 240, 0.05, v);
  tick(out, 0.04, 2300, 0.003, 0.5, v + 4);
  strike(out, 0.041, m, 0.45, 0.0008);
  rub(out, 0.05, 0.2, 1100, 0.18, v + 2, (t) => pluck(t, 0.04, 0.05));
  return finish(out, -9);
}
/** Their step: the motors carry a leg that does not help, and set it down flat. */
function deadStep(v: number): Buf {
  const out = silence(1.25), t0 = 0.5, m = plate(92 + (v % 2) * 7, 26, 0.19, 11 + v % 2, 0.5, 0.7);
  servo(out, 0.02, 0.47, 235 + (v % 2) * 32, 0.42, v + 31, 120);
  tick(out, t0, 1300, 0.005, 0.3, v + 1);
  strike(out, t0, m, 0.62, 0.0009);
  thud(out, t0, 84, 46, 0.075, 1.1);
  strike(out, t0 + 0.138, m, 0.3, 0.0014);
  thud(out, t0 + 0.138, 74, 48, 0.05, 0.45);
  servo(out, t0 + 0.2, 0.13, 150, 0.1, v + 5);
  return finish(out, -3);
}

const door = (open: boolean) => (): Buf => {
  const out = silence(2.6), slab = plate(58, 30, 0.42, 21, 0.38, 0.72), latch = plate(520, 14, 0.035, 22, 0.5), r = white(5), go = 0.16, run = 0.62;
  strike(out, 0.004, latch, 0.5, 0.0005); tick(out, 0.004, 2600, 0.003, 0.4, 3);
  strike(out, 0.075, latch, 0.32, 0.0005);
  servo(out, go, run + 0.05, open ? 330 : 290, 0.17, 44, 200);
  const n = pink(6), f = new Svf(), roll = drift(7, 23);
  add(out, go, run, (t) => f.run(n(), 420 + 500 * ramp(t, 0, run), 0.9).bp * gate(t, 0, 0.12, run, 0.03) * (0.75 + 0.5 * roll()) * 0.75);
  for (let i = 0; i < 7; i++) strike(out, go + run * (i + unit(r)) / 7, slab, 0.03, 0.002);
  const hit = go + run;
  strike(out, hit, slab, open ? 0.45 : 0.8, 0.0016);
  thud(out, hit, open ? 90 : 78, 40, open ? 0.06 : 0.1, open ? 0.6 : 1.1);
  tick(out, hit, 900, 0.006, 0.3, 8);
  if (!open) { strike(out, hit + 0.17, latch, 0.6, 0.0006); strike(out, hit + 0.2, latch, 0.4, 0.0006); tick(out, hit + 0.17, 2100, 0.004, 0.4, 9); }
  return finish(out, -2.5);
};

function click(v: number): Buf {
  const out = silence(0.22), m = plate(v ? 690 : 820, 12, 0.02, 31 + v, 0.35);
  tick(out, 0.002, 3000, 0.0018, 0.5, v + 2);
  strike(out, 0.002, m, 0.35, 0.0004);
  strike(out, v ? 0.026 : 0.034, m, 0.7, 0.0004);
  tick(out, v ? 0.026 : 0.034, 3800, 0.0022, 0.7, v + 3);
  return finish(out, -6);
}
/** A cartridge comes out: two catches let go, a dry slide, the seal lets go. */
function pull(v: number): Buf {
  const out = silence(0.5), r = white(v + 90), latch = plate(1480 * between(r, 0.96, 1.04), 12, 0.016, 41, 0.3), shell = plate(355, 14, 0.026, 42, 0.5);
  strike(out, 0.003, latch, 0.7, 0.0003); tick(out, 0.003, 4200, 0.0016, 0.6, v + 1);
  strike(out, 0.027 + unit(r) * 0.006, latch, 0.45, 0.0003);
  const n = white(v + 6), f = new Svf(), rough = drift(v + 7, 90), len = 0.13;
  add(out, 0.045, len, (t) => f.run(n(), 1700 + 1500 * t / len, 1.6).bp * gate(t, 0, 0.03, len, 0.012) * (0.6 + 0.4 * rough()) * 0.6);
  const off = 0.045 + len;
  strike(out, off, shell, 0.9, 0.0008); thud(out, off, 190, 120, 0.018, 0.5);
  tick(out, off + 0.004, 2100, 0.003, 0.35, v + 9);
  return finish(out, -6);
}
/** A cartridge goes in: slide, contact, the catch snaps over, the relay behind it answers. */
function seat(v: number): Buf {
  const out = silence(0.6), r = white(v + 190), latch = plate(1240 * between(r, 0.97, 1.03), 14, 0.02, 41, 0.3), shell = plate(238, 18, 0.034, 43, 0.5), relay = plate(980, 8, 0.012, 44, 0.2);
  const n = white(v + 6), f = new Svf(), rough = drift(v + 7, 80), len = 0.1;
  add(out, 0.004, len, (t) => f.run(n(), 2900 - 1300 * t / len, 1.5).bp * gate(t, 0, 0.02, len, 0.01) * (0.6 + 0.4 * rough()) * 0.42);
  const home = 0.004 + len;
  strike(out, home, shell, 1, 0.0007); thud(out, home, 150, 86, 0.026, 0.95);
  strike(out, home + 0.03, latch, 0.85, 0.00025); tick(out, home + 0.03, 4600, 0.0017, 0.9, v + 2);
  strike(out, home + 0.036, shell, 0.35, 0.0006);
  strike(out, home + 0.17, relay, 0.22, 0.0003); tick(out, home + 0.17, 3300, 0.0015, 0.2, v + 4);
  return finish(out, -4);
}
/** Someone else's glove on your chest pack: it feels for the catch, finds it, and takes its time. */
function glove(v: number): Buf {
  const out = silence(1.9), r = white(v + 7), pack = plate(196, 16, 0.03, 51, 0.65), latch = plate(1050, 10, 0.02, 52, 0.4);
  rub(out, 0.02, 1.75, 680, 1.5, v + 60, (t) => 0.75 * gate(t, 0, 0.12, 0.5, 0.2) + gate(t, 0.52, 0.1, 0.82, 0.1) * 0.6 + 0.9 * gate(t, 0.92, 0.12, 1.7, 0.5));
  for (const at of [0.08, 0.2, 0.31, 0.47]) { strike(out, at + unit(r) * 0.03, pack, 0.4 + unit(r) * 0.2, 0.004); thud(out, at, 105, 70, 0.02, 0.3); }
  servo(out, 0.5, 0.36, 175, 0.12, v + 70, 90);
  strike(out, 0.84, latch, 0.8, 0.0004); tick(out, 0.84, 3000, 0.002, 0.5, v + 1);
  strike(out, 0.885, latch, 0.55, 0.0004);
  const n = white(v + 6), f = new Svf(), rough = drift(v + 7, 60);
  add(out, 0.9, 0.34, (t) => f.run(n(), 1300 + 1900 * t, 1.6).bp * gate(t, 0, 0.05, 0.34, 0.015) * (0.55 + 0.45 * rough()) * 0.5);
  strike(out, 1.24, pack, 1.3, 0.0012); thud(out, 1.24, 140, 74, 0.03, 0.9);
  return finish(out, -4);
}

function shotAir(): Buf {
  const out = silence(1.5), n = white(3), f = new Svf(), body = new Svf(), slide = plate(610, 18, 0.03, 61, 0.35);
  add(out, 0, 0.9, (t) => {
    const x = n();
    const crack = x * pluck(t, 0.0002, 0.0035) * 1.5;
    const blast = f.run(x, 7500 * Math.exp(-t / 0.05) + 260, 0.7).lp * pluck(t, 0.0008, 0.05) * 3;
    return crack + blast + body.run(x, 420, 0.8).bp * pluck(t, 0.002, 0.13) * 2.2;
  });
  thud(out, 0, 160, 52, 0.06, 1);
  for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i]! * 1.5);
  strike(out, 0.062, slide, 0.16, 0.0004); strike(out, 0.098, slide, 0.22, 0.0004);
  return finish(out, -1);
}
/** The same shot with no air: it only comes back up the arm. */
function shotBone(): Buf {
  const out = silence(0.9), arm = plate(74, 10, 0.05, 62, 1), slide = plate(420, 10, 0.02, 63, 0.7);
  thud(out, 0, 104, 38, 0.085, 1.6);
  strike(out, 0, arm, 0.5, 0.004);
  rub(out, 0.004, 0.4, 330, 0.8, 9, (t) => pluck(t, 0.004, 0.09));
  strike(out, 0.064, slide, 0.16, 0.003); strike(out, 0.1, slide, 0.2, 0.003);
  for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i]! * 1.3);
  return finish(out, -1.5);
}
function impact(): Buf {
  const out = silence(1.1), pack = plate(165, 24, 0.07, 64, 0.5), r = white(17);
  tick(out, 0, 3400, 0.003, 1, 2); strike(out, 0, pack, 1, 0.0004); thud(out, 0, 130, 60, 0.05, 0.8);
  for (let i = 0; i < 16; i++) { const at = 0.05 + 0.6 * unit(r) ** 1.8; tick(out, at, between(r, 2200, 6200), 0.004, 0.2 * unit(r), i + 40); }
  return finish(out, -4);
}
/** What is left of a cartridge. */
function shards(v: number): Buf {
  const out = silence(0.9), r = white(v + 27), chip = plate(2100, 8, 0.02, 65, 0.3);
  for (let i = 0; i < 22; i++) strike(out, 0.01 + 0.7 * unit(r) ** 2, chip.map((m) => ({ ...m, hz: m.hz * between(r, 0.8, 1.7) })), 0.5 * unit(r) ** 2 + 0.05, 0.0003);
  const n = white(v), f = new Svf();
  add(out, 0, 0.3, (t) => f.run(n(), 3600, 0.9).bp * pluck(t, 0.002, 0.05) * (unit(r) < 0.05 ? 3 : 0.3));
  return finish(out, -10);
}
function fallen(): Buf {
  const out = silence(3), shell = plate(88, 24, 0.12, 71, 0.75), hull = plate(61, 26, 0.4, 72, 0.7);
  let p = 0;
  const b = new Svf();
  add(out, 0, 1, (t) => { p += (430 * Math.exp(-t * 2.7) + 24) / RATE; const a = p * TAU; return b.run(Math.sin(a) * 0.5 + Math.sin(a * 2) * 0.4 + Math.sin(a * 5) * 0.2, 700, 0.8).bp * gate(t, 0, 0.02, 1, 0.5) * 0.5; });
  rub(out, 0.15, 1.7, 520, 1.1, 73, (t) => gate(t, 0, 0.4, 1.7, 0.9));
  strike(out, 0.62, shell, 0.35, 0.004); thud(out, 0.62, 92, 52, 0.07, 0.5);
  strike(out, 1.12, hull, 0.6, 0.0022); strike(out, 1.12, shell, 0.5, 0.002); thud(out, 1.12, 82, 40, 0.11, 1.1);
  strike(out, 1.44, hull, 0.22, 0.003); strike(out, 1.79, hull, 0.1, 0.003);
  return finish(out, -4);
}
/** A slack body straightens: one motor after another, joints seating, then both boots at once. */
function stand(): Buf {
  const out = silence(4.6), joint = plate(430, 14, 0.028, 81, 0.5), deck = plate(84, 26, 0.24, 82, 0.7, 0.7), r = white(83);
  strike(out, 0.02, joint, 0.4, 0.0008);
  servo(out, 0.28, 0.2, 130, 0.2, 84); servo(out, 0.62, 0.92, 208, 0.5, 85, 150);
  servo(out, 1.72, 0.55, 262, 0.42, 86, 210);
  for (let i = 0; i < 6; i++) { const at = 1.8 + i * 0.137; strike(out, at, joint, 0.35 + 0.1 * i, 0.0006); tick(out, at, 2400, 0.003, 0.2, i + 87); }
  servo(out, 2.5, 0.86, 318, 0.42, 88, 300);
  rub(out, 0.5, 3, 600, 0.75, 89, (t) => gate(t, 0, 0.8, 3, 0.9) * (0.6 + 0.4 * unit(r)));
  strike(out, 3.42, deck, 0.95, 0.0009); thud(out, 3.42, 88, 44, 0.09, 1.3); tick(out, 3.42, 1400, 0.005, 0.4, 90);
  servo(out, 3.62, 0.12, 170, 0.14, 91);
  strike(out, 3.76, joint, 0.5, 0.0006);
  return finish(out, -3);
}
function neck(v: number): Buf {
  const out = silence(1), joint = plate(540, 10, 0.02, 93, 0.5);
  servo(out, 0.03, 0.6 - v * 0.12, 156 + v * 22, 0.5, 94 + v, 140);
  strike(out, 0.63 - v * 0.12, joint, 0.55, 0.0006);
  return finish(out, -8);
}
function cock(): Buf {
  const out = silence(0.7), slide = plate(560, 18, 0.03, 101, 0.35);
  const n = white(4), f = new Svf();
  strike(out, 0.004, slide, 0.4, 0.0005);
  add(out, 0.01, 0.12, (t) => f.run(n(), 1500 + t * 6000, 1.3).bp * gate(t, 0, 0.03, 0.12, 0.01) * 0.4);
  strike(out, 0.135, slide, 0.6, 0.0004); tick(out, 0.135, 3200, 0.002, 0.5, 2);
  strike(out, 0.3, slide, 1, 0.0003); tick(out, 0.3, 3900, 0.003, 0.9, 3); thud(out, 0.3, 160, 95, 0.02, 0.6);
  return finish(out, -6);
}

/** Radio: the channel opens. */
function squelch(): Buf {
  const out = silence(0.34), n = white(1), f = new Svf();
  tick(out, 0.001, 1900, 0.003, 0.6, 2);
  add(out, 0.004, 0.3, (t) => f.run(n(), 1900, 0.7).bp * gate(t, 0, 0.004, 0.16, 0.05) * 0.5);
  tick(out, 0.166, 1500, 0.003, 0.5, 3);
  return finish(out, -12);
}
/** Radio: the carrier of a person stops. */
function carrier(): Buf {
  const out = silence(1.6), n = white(12), f = new Svf(), bits = drift(13, 38);
  add(out, 0, 1.25, (t) => f.run(n(), 1650 - 500 * t, 0.7).bp * gate(t, 0, 0.01, 1.2, 0.02) * (ramp(t, 0, 0.7) > 0.5 ? (bits() > -0.2 + t * 0.5 ? 1 : 0.08) : 1) * 0.5);
  tick(out, 1.2, 1200, 0.005, 0.9, 14);
  return finish(out, -10);
}
/** The suit's own warning: one plain pip. */
function caution(): Buf {
  const out = silence(0.2);
  add(out, 0, 0.16, (t) => (Math.sin(TAU * 987 * t) + 0.22 * Math.sin(TAU * 1974 * t) + 0.12 * Math.sin(TAU * 2961 * t)) * gate(t, 0, 0.006, 0.13, 0.03));
  return finish(out, -10);
}
/** The Arrival Protocol calls the next name: three tones, data on the same three tones, three tones back. */
export const CALL = [932, 1109, 1244] as const;
function call(v: number): Buf {
  const len = 0.24, data = 1.15, out = silence(len * 6 + data + 0.3), r = white(v + 121), n = white(2), f = new Svf(), sway = drift(3, 1.7);
  let bit = 0, sym = 0, p = 0;
  add(out, 0.02, len * 6 + data, (t) => {
    let hz = 0, on = 1;
    if (t < len * 3) { const i = Math.floor(t / len); hz = CALL[i]!; on = gate(t - i * len, 0, 0.012, len - 0.03, 0.012); }
    else if (t < len * 3 + data) { bit--; if (bit <= 0) { bit = RATE / 50; sym = Math.floor(unit(r) * 2.999); } hz = CALL[sym]!; on = 0.7 * gate(t - len * 3, 0.03, 0.01, data - 0.05, 0.01); }
    else { const u = t - len * 3 - data, i = Math.min(2, Math.floor(u / len)); hz = CALL[2 - i]!; on = gate(u - i * len, 0, 0.012, len - 0.03, 0.012); }
    p += hz / RATE;
    const a = p * TAU, x = Math.sin(a) + 0.18 * Math.sin(2 * a) + 0.3 * n();
    return f.run(x * (on + 0.05) * (0.8 + 0.2 * sway()), 1100, 0.8).bp;
  });
  return finish(out, -12);
}

/** The air leaves. */
function vent(): Buf {
  const out = silence(2.2), n = pink(131), w = white(132), f = new Svf(), whistle = new Svf(), low = new Svf(), shake = drift(133, 26), junk = plate(740, 10, 0.03, 134, 0.4), r = white(135);
  thud(out, 0.01, 74, 26, 0.17, 1.2);
  add(out, 0, 2, (t) => {
    const force = ramp(t, 0, 0.05) * Math.exp(-Math.max(0, t - 0.2) / 0.3), x = (n() * 1.4 + w() * 0.35) * (1 + 0.35 * shake());
    return f.run(x, 9000 * Math.exp(-t / 0.33) + 60, 0.6).lp * force * 1.7
      + whistle.run(x, 1900 * Math.exp(-t / 0.42) + 120, 9).bp * force * 1.2
      + low.run(x, 95, 0.8).lp * force * 2.2;
  });
  for (let i = 0; i < 9; i++) strike(out, 0.05 + 0.55 * unit(r), junk, 0.22 * unit(r), 0.0006);
  return finish(out, -2);
}
function fill(): Buf {
  const out = silence(5), n = white(141), f = new Svf(), g = new Svf(), valve = plate(410, 14, 0.05, 142, 0.5), wob = drift(143, 5);
  strike(out, 0.01, valve, 0.7, 0.001); tick(out, 0.01, 2000, 0.004, 0.4, 144);
  add(out, 0.05, 4.8, (t) => {
    const x = n() * gate(t, 0, 0.5, 4.8, 2.6) * (1 + 0.1 * wob());
    return f.run(x, 3400 - 380 * t, 0.9).bp * 0.5 * ramp(t, 0.2, 3) + g.run(x, 480 + 90 * t, 0.8).bp * 0.6;
  });
  return finish(out, -12);
}
/** First sight. Nothing strikes; the pressure in the ears changes. */
function pressure(): Buf {
  const out = silence(6.5), n = brown(151), f = new Svf();
  let p = 0;
  add(out, 0, 6.5, (t) => {
    p += (49 - 9 * ramp(t, 0.4, 5)) / RATE;
    const a = p * TAU, env = ramp(t, 0, 1.1) * (1 - ramp(t, 2.2, 6.4));
    const beat = 0.72 + 0.28 * Math.cos(TAU * (0.55 * t + 0.05 * t * t));
    return (Math.sin(a) + 0.42 * Math.sin(a * 2 + 1) + 0.3 * Math.sin(a * 3.02) + 0.17 * Math.sin(a * 5.03) + 0.07 * Math.sin(a * 7.05)) * env * beat + f.run(n(), 210, 0.8).lp * env * 0.8;
  });
  return finish(out, -5);
}

/** The helm takes the order: a guarded key, three contactors down the ship, one steady tone. */
function order(): Buf {
  const out = silence(2.4), key = plate(700, 12, 0.03, 161, 0.4), con = plate(142, 22, 0.09, 162, 0.6), con2 = plate(118, 22, 0.13, 163, 0.65);
  strike(out, 0.01, key, 0.4, 0.0005); tick(out, 0.075, 2800, 0.003, 0.3, 1); strike(out, 0.08, key, 0.5, 0.0005);
  strike(out, 0.46, con, 0.6, 0.0008); thud(out, 0.46, 120, 70, 0.035, 0.6); tick(out, 0.46, 1700, 0.004, 0.4, 2);
  strike(out, 0.66, con, 0.42, 0.001); thud(out, 0.66, 110, 66, 0.035, 0.45);
  strike(out, 0.92, con2, 0.7, 0.0012); thud(out, 0.92, 92, 48, 0.06, 0.8);
  add(out, 1.28, 0.62, (t) => (Math.sin(TAU * 466 * t) + 0.3 * Math.sin(TAU * 932 * t) + 0.12 * Math.sin(TAU * 1398 * t)) * gate(t, 0, 0.008, 0.6, 0.05) * 0.14);
  return finish(out, -5);
}
/** The main engine, felt and not heard. */
function burn(): Buf {
  const out = silence(10), n = brown(171), w = pink(172), f = new Svf(), g = new Svf(), sway = drift(173, 3.1), sway2 = drift(174, 0.7);
  add(out, 0, 10, (t) => {
    const s = 1 + 0.2 * sway() + 0.16 * sway2();
    const modes = Math.sin(TAU * 31 * t) * 0.3 + Math.sin(TAU * 46.6 * t + 2 * sway2()) * 0.34 + Math.sin(TAU * 73.4 * t + sway2()) * 0.22 + Math.sin(TAU * 118 * t + sway()) * 0.1;
    return (f.run(n(), 170, 0.7).lp * 1.6 + modes + g.run(w(), 310, 0.9).bp * 0.6) * s;
  });
  return finish(loop(above(out, 30), 2), -5, { loops: true });
}
function ignition(): Buf {
  const out = silence(3.6), hull = plate(39, 34, 0.8, 175, 0.6, 0.7), n = brown(176), f = new Svf();
  thud(out, 0.02, 62, 27, 0.3, 1.5); strike(out, 0.02, hull, 0.7, 0.004); strike(out, 0.19, hull, 0.3, 0.003);
  add(out, 0, 3.4, (t) => f.run(n(), 90 + 500 * pluck(t, 0.15, 0.5), 0.7).lp * pluck(t, 0.09, 0.8) * (1 - ramp(t, 2.6, 3.4)) * 2.4);
  return finish(out, -3);
}
function cutoff(): Buf {
  const out = silence(5), hull = plate(41, 36, 1.1, 177, 0.5, 0.65), r = white(178);
  strike(out, 0.01, hull, 0.9, 0.005); thud(out, 0.01, 54, 30, 0.2, 1.1);
  for (let i = 0; i < 8; i++) strike(out, 0.35 + 3.4 * unit(r), hull.slice(6), 0.08 * unit(r) + 0.02, 0.001);
  return finish(out, -5);
}
/** A small thruster: a valve, a push, a valve. */
function puff(v: number): Buf {
  const out = silence(1.2), valve = plate(260, 14, 0.05, 181, 0.6), n = brown(182 + v), f = new Svf(), len = 0.34 + v * 0.16;
  strike(out, 0.004, valve, 0.55, 0.0012); thud(out, 0.004, 74, 48, 0.04, 0.6);
  add(out, 0.01, len, (t) => f.run(n(), 260, 0.8).lp * gate(t, 0, 0.015, len, 0.05) * 2.2);
  strike(out, 0.01 + len, valve, 0.4, 0.0015);
  return finish(out, -6);
}
/** The station takes hold: contact, then the latches round the ring, then quiet. */
function clamp(): Buf {
  const out = silence(7), hull = plate(36, 40, 1.35, 191, 0.55, 0.62), latch = plate(148, 26, 0.16, 192, 0.36, 0.7), r = white(193), n = brown(194), f = new Svf();
  strike(out, 0.02, hull, 1, 0.006); thud(out, 0.02, 58, 26, 0.24, 1.7); strike(out, 0.02, latch, 0.25, 0.002);
  add(out, 0.04, 1.6, (t) => f.run(n(), 190, 1.2).lp * pluck(t, 0.05, 0.5) * 1.3);
  for (let i = 0; i < 8; i++) {
    const at = 1.5 + i * 0.163 + between(r, -0.008, 0.008);
    strike(out, at, latch, 0.5 + 0.12 * unit(r), 0.001); strike(out, at, hull, 0.1, 0.002); thud(out, at, 105, 52, 0.045, 0.62); tick(out, at, 1500, 0.004, 0.24, i + 195);
  }
  strike(out, 3.25, latch, 0.8, 0.0012); strike(out, 3.25, hull, 0.42, 0.004); thud(out, 3.25, 78, 36, 0.13, 1.1);
  return finish(out, -2.5);
}
/** A plate gives a hair as it warms. */
function thermal(v: number): Buf {
  const out = silence(0.4), r = white(v + 201), m = plate(between(r, 520, 1500), 10, 0.034, 202 + v, 0.25);
  strike(out, 0.002, m, 1, 0.0002); tick(out, 0.002, between(r, 2600, 5200), 0.0015, 0.7, v + 3);
  if (v % 2) strike(out, between(r, 0.05, 0.12), m, 0.4, 0.0003);
  thud(out, 0.002, 210, 130, 0.012, 0.3);
  return finish(out, -8);
}
function drip(v: number): Buf {
  const out = silence(0.35), r = white(v + 211), f0 = between(r, 680, 1150), pan = plate(300, 8, 0.03, 212, 0.6);
  let p = 0;
  strike(out, 0.003, pan, 0.25, 0.0007);
  add(out, 0.012, 0.2, (t) => { p += f0 * (1 + 6.5 * t) / RATE; return Math.sin(p * TAU) * pluck(t, 0.002, 0.026); });
  if (v === 2) { let q = 0; add(out, 0.09, 0.15, (t) => { q += f0 * 1.6 * (1 + 8 * t) / RATE; return Math.sin(q * TAU) * pluck(t, 0.002, 0.012) * 0.4; }); }
  return finish(out, -10);
}

/** The voice of the score: something large, bowed slowly. Partials are not quite in tune and each swells on its own. */
function tone(f0: number, seconds: number, seed: number, o: { series: number[]; tilt: number; air: number }): Buf {
  const out = silence(seconds, LOW), r = white(seed);
  o.series.forEach((k, i) => {
    const hz = f0 * k, amp = k < 1 ? 0.7 : k ** -o.tilt, swell = drift(seed + i * 7, 0.35, LOW), n = white(seed + 50 + i), nb = new Svf(LOW), split = between(r, 0.12, 0.5), ph = unit(r) * TAU;
    const start = between(r, 0, 0.12) * seconds;
    add(out, 0, seconds, (t) => {
      const env = ramp(t, start, seconds * 0.42) * (1 - ramp(t, seconds * 0.55, seconds * 0.98));
      const pair = Math.sin(TAU * hz * t + ph) + Math.sin(TAU * (hz + split) * t);
      return (pair * 0.5 * (0.7 + 0.3 * swell()) + nb.run(n(), hz, 40).bp * o.air) * env * amp;
    }, LOW);
  });
  return finish(out, -6, { rate: LOW });
}

function hiss(): Buf {
  const out = silence(11), n = white(221), f = new Svf(), g = new Svf(), sway = drift(222, 0.6), r = white(223);
  add(out, 0, 11, () => { const x = n(); return (f.run(x, 1700, 0.55).bp + g.run(x, 3100, 3).bp * 0.25) * (1 + 0.14 * sway()) + (unit(r) < 0.00006 ? r() * 2.2 : 0); });
  return finish(loop(above(out, 30), 1), -14, { loops: true });
}
/** Air blown past the ears: the suit's fan. */
function suitFan(): Buf {
  const out = silence(9), n = pink(231), f = new Svf(), sway = drift(232, 0.8);
  add(out, 0, 9, (t) => f.run(n(), 620, 0.6).bp * (1 + 0.08 * sway()) + Math.sin(TAU * 211 * t) * 0.012 + Math.sin(TAU * 422 * t) * 0.02);
  return finish(loop(above(out, 30), 1), -12, { loops: true });
}
/** Ducts and frames of the ship. */
function duct(): Buf {
  const out = silence(14), n = brown(241), w = pink(242), f = new Svf(), g = new Svf(), sway = drift(243, 0.5), s2 = drift(244, 0.23);
  add(out, 0, 14, (t) => f.run(n(), 240, 0.6).lp * (1 + 0.25 * sway()) + g.run(w(), 700 + 120 * s2(), 0.6).bp * 0.5 + (Math.sin(TAU * 58 * t) * 0.09 + Math.sin(TAU * 116.4 * t) * 0.06 + Math.sin(TAU * 174 * t) * 0.025) * (1 + 0.4 * s2()));
  return finish(loop(above(out, 30), 2), -8, { loops: true });
}
/** The hum far away on the title: very large, very slow. */
function far(): Buf {
  const out = silence(18), n = brown(251), f = new Svf(), sway = drift(252, 0.3), s2 = drift(253, 0.17);
  add(out, 0, 18, (t) => f.run(n(), 120, 0.7).lp * 0.55 * (1 + 0.4 * sway())
    + Math.sin(TAU * 46 * t) * 0.24 * (1 + 0.3 * s2()) + Math.sin(TAU * 69.3 * t + s2()) * 0.17 + Math.sin(TAU * 92.4 * t) * 0.12 * (1 + 0.5 * sway()) + Math.sin(TAU * 138.3 * t) * 0.045 * (1 + 0.7 * s2()) + Math.sin(TAU * 207.4 * t) * 0.015);
  return finish(loop(above(out, 30), 2), -8, { loops: true });
}
/** The desk: one cabinet fan and a transformer. */
function desk(): Buf {
  const out = silence(12), n = pink(261), f = new Svf(), g = new Svf(), sway = drift(262, 0.4);
  add(out, 0, 12, (t) => (f.run(n(), 360, 0.6).lp + g.run(n(), 1450, 2).bp * 0.12) * (1 + 0.06 * sway()) + Math.sin(TAU * 100 * t) * 0.03 + Math.sin(TAU * 200 * t) * 0.02 + Math.sin(TAU * 300 * t) * 0.012);
  return finish(loop(above(out, 30), 1), -14, { loops: true });
}

/** Keys and relays: two contacts a few milliseconds apart, no body, no pitch to speak of. */
const contact = (hz: number, gap: number, body: number, peak: number) => (): Buf => {
  const out = silence(0.12), m = plate(hz, 9, 0.008, Math.round(hz), 0.35);
  strike(out, 0.001, m, 0.6, 0.0002); tick(out, 0.001, hz * 2.6, 0.0012, 0.5, 3);
  if (gap) { strike(out, 0.001 + gap, m, 0.9, 0.0002); tick(out, 0.001 + gap, hz * 3.1, 0.0014, 0.6, 4); }
  if (body) thud(out, 0.001 + gap, 190, 110, 0.013, body);
  return finish(out, peak, { cut: 60 });
};
function deny(): Buf {
  const out = silence(0.3), m = plate(240, 14, 0.014, 271, 0.6);
  for (const at of [0.001, 0.085]) { strike(out, at, m, 0.8, 0.0009); thud(out, at, 135, 96, 0.018, 0.7); }
  return finish(out, -9);
}
function confirm(): Buf {
  const out = silence(0.4), m = plate(520, 14, 0.014, 272, 0.4), big = plate(176, 16, 0.03, 273, 0.6);
  strike(out, 0.001, m, 0.6, 0.0003); strike(out, 0.052, big, 0.9, 0.0006); thud(out, 0.052, 140, 80, 0.03, 0.8); tick(out, 0.052, 3000, 0.002, 0.5, 5);
  strike(out, 0.15, m, 0.22, 0.0004);
  return finish(out, -6);
}
const panel = (up: boolean) => (): Buf => {
  const out = silence(0.32), m = plate(up ? 640 : 560, 12, 0.012, 281, 0.4), n = white(282), f = new Svf(), len = 0.075;
  add(out, 0.004, len, (t) => f.run(n(), up ? 1500 + 18000 * t : 2900 - 18000 * t, 1.4).bp * gate(t, 0, 0.02, len, 0.02) * 0.35);
  strike(out, up ? 0.001 : 0.08, m, 0.8, 0.0003); strike(out, up ? 0.082 : 0.001, m, 0.35, 0.0003);
  return finish(out, -12);
};

const one = (make: () => Buf): Make => ({ takes: 1, make });
export const BANK = {
  'ui-hover': one(contact(3100, 0, 0, -24)),
  'ui-tick': one(contact(1900, 0, 0, -20)),
  'ui-key': one(contact(1350, 0.007, 0.15, -14)),
  'ui-pick': one(contact(980, 0.013, 0.3, -11)),
  'ui-drop': one(contact(720, 0.009, 0.7, -9)),
  'ui-deny': one(deny),
  'ui-confirm': one(confirm),
  'ui-open': one(panel(true)),
  'ui-close': one(panel(false)),
  in: { takes: 4, make: (v) => breath(1.35 + v * 0.09, 301 + v * 11, { in: true, strain: 0, peak: -10 }) },
  out: { takes: 4, make: (v) => breath(1.75 + v * 0.12, 351 + v * 11, { in: false, strain: 0, peak: -8 }) },
  'in-hard': { takes: 3, make: (v) => breath(0.95 + v * 0.07, 401 + v * 11, { in: true, strain: 0.6 + v * 0.2, peak: -6 }) },
  'out-hard': { takes: 3, make: (v) => breath(1.05 + v * 0.08, 451 + v * 11, { in: false, strain: 0.5 + v * 0.2, peak: -5 }) },
  last: one(() => breath(4.2, 499, { in: false, strain: 0.35, peak: -6 })),
  heart: { takes: 2, make: (v) => { const o = silence(0.4); thud(o, 0.005, 72 - v * 9, 41, v ? 0.034 : 0.05, 1); strike(o, 0.005, plate(57, 5, 0.03, 500, 1), 0.2, 0.012); return finish(o, v ? -9 : -5); } },
  hiss: one(hiss), 'suit-fan': one(suitFan), duct: one(duct), far: one(far), desk: one(desk),
  boot: { takes: 6, make: boot },
  release: { takes: 3, make: release },
  'dead-step': { takes: 2, make: deadStep },
  'door-open': one(door(true)), 'door-close': one(door(false)),
  lamp: { takes: 2, make: click },
  pull: { takes: 3, make: pull }, seat: { takes: 3, make: seat }, glove: { takes: 2, make: glove },
  'shot-air': one(shotAir), 'shot-bone': one(shotBone), impact: one(impact), shards: { takes: 2, make: shards },
  fall: one(fallen), stand: one(stand), neck: { takes: 2, make: neck }, cock: one(cock),
  squelch: one(squelch), carrier: one(carrier), caution: one(caution), call: { takes: 2, make: call },
  vent: one(vent), fill: one(fill), pressure: one(pressure),
  order: one(order), burn: one(burn), ignition: one(ignition), cutoff: one(cutoff), puff: { takes: 2, make: puff }, clamp: one(clamp),
  thermal: { takes: 6, make: thermal }, drip: { takes: 3, make: drip },
  groan: { takes: 3, make: (v) => finish(groan(2.4 + v * 0.7, 88 + v * 31, 291 + v * 13), -8) },
  'tone-low': { takes: 1, rate: LOW, make: () => tone(73.42, 15, 601, { series: [0.5, 1, 2.004, 3.01, 4.03, 5.05, 7.1], tilt: 0.85, air: 1.2 }) },
  'tone-mid': { takes: 1, rate: LOW, make: () => tone(220, 13, 651, { series: [1, 2.01, 2.76, 4.1, 5.4], tilt: 1.2, air: 2.2 }) },
  'tone-high': { takes: 1, rate: LOW, make: () => tone(880, 11, 701, { series: [1, 1.006, 2.02, 2.76], tilt: 1.3, air: 4 }) },
} satisfies Record<string, Make>;

export type SoundName = keyof typeof BANK;
export const NAMES = Object.keys(BANK) as SoundName[];
export interface Rendered { name: SoundName; rate: number; takes: Buf[] }
export function render(name: SoundName): Rendered {
  const m: Make = BANK[name];
  return { name, rate: m.rate ?? RATE, takes: Array.from({ length: m.takes }, (_, v) => m.make(v)) };
}
