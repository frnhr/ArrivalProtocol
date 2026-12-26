import { bump, drive, fall, finish, loopable, noiseSource, Phase, strike, Svf, take, TAU, toBuffer, type Mode, type Take } from './dsp';

// Every struck, torn, burnt or blown-up sound in the game, computed from arithmetic. Each recipe is one function; the keys
// of RECIPES are the names the score and the effects play them by.

/** Inharmonic partials of a metal part whose lowest note is `hz`. The first three are kept near a chord so it has a pitch. */
function metal(hz: number, tau: number, bright: number): Mode[] {
  return [[1, 1, 1], [2, 0.7, 0.7], [2.99, 0.5, 0.55], [4.17, 0.42 * bright, 0.4], [5.43, 0.36 * bright, 0.3], [7.71, 0.3 * bright, 0.2], [10.9, 0.24 * bright, 0.12], [14.3, 0.16 * bright, 0.08]]
    .map(([ratio, amp, life]) => ({ hz: hz * ratio!, amp: amp!, tau: tau * life! }));
}

const mono = (seconds: number, make: () => (t: number) => number): Take => take(seconds, 1, make);

/** Scatter small metal or glass pings over time and across the stereo field. */
function scatter(t: Take, seed: number, count: number, from: number, spread: number, low: number, high: number, tau: number, gain: number): void {
  const rnd = noiseSource(seed), unit = (): number => rnd() * 0.5 + 0.5;
  for (let i = 0; i < count; i++) {
    const at = from + spread * unit() ** 1.7;
    const f = low * (high / low) ** unit();
    const size = gain * (0.3 + 0.7 * unit()) * (1 - 0.7 * (at - from) / spread);
    const pan = unit();
    const modes: Mode[] = [{ hz: f, amp: 1, tau }, { hz: f * 1.71, amp: 0.6, tau: tau * 0.6 }, { hz: f * 2.93, amp: 0.35, tau: tau * 0.35 }];
    t.forEach((data, c) => strike(data, at, modes, size * Math.sqrt(t.length === 1 ? 1 : c === 0 ? 1 - pan : pan)));
  }
}

const RECIPES = {
  // ------------------------------------------------ drums
  kick: () => finish(mono(0.42, () => {
    const body = new Phase(), click = noiseSource(3), top = new Svf();
    return (t) => drive(body.sine(47 + 170 * fall(t, 0.018) + 40 * fall(t, 0.06)) * bump(t, 0.001, 0.095), 2.2) + top.run(click(), 3200, 0.8).bp * fall(t, 0.004) * 0.5;
  }), 0.95),
  snare: () => finish(take(0.5, 2, (c) => {
    const a = new Phase(), b = new Phase(), white = noiseSource(11 + c), f = new Svf();
    // The gate: a plateau of room that is cut off, the sound of 1985.
    return (t) => (a.sine(186 + 90 * fall(t, 0.012)) * 0.6 + b.sine(331) * 0.3) * bump(t, 0.001, 0.06)
      + f.run(white(), 2600, 0.7).hp * (fall(t, 0.05) * 0.8 + (t < 0.2 ? 0.28 : 0.28 * fall(t - 0.2, 0.018)));
  }), 0.8),
  clap: () => finish(take(0.35, 2, (c) => {
    const white = noiseSource(21 + c), f = new Svf();
    return (t) => f.run(white(), 1500 + c * 120, 1.6).bp * (fall(t, 0.006) + fall(t - 0.012, 0.006) + fall(t - 0.025, 0.09) * 0.9);
  }), 0.7),
  hat: () => finish(mono(0.08, () => {
    const white = noiseSource(31), f = new Svf();
    return (t) => f.run(white(), 8200, 1.1).hp * bump(t, 0.0008, 0.016);
  }), 0.6, 0.01),
  openHat: () => finish(mono(0.36, () => {
    const white = noiseSource(33), f = new Svf(), ring = new Phase();
    return (t) => f.run(white() + ring.square(5407) * 0.5, 7000, 1).hp * bump(t, 0.001, 0.1);
  }), 0.6),
  tom: () => finish(mono(0.6, () => {
    const body = new Phase(), skin = noiseSource(41), f = new Svf();
    return (t) => drive(body.sine(110 + 120 * fall(t, 0.03)) * bump(t, 0.001, 0.17), 1.8) + f.run(skin(), 900, 0.8).bp * fall(t, 0.03) * 0.5;
  }), 0.9),
  crash: () => finish(take(2.2, 2, (c) => {
    const white = noiseSource(51 + c), f = new Svf(), rings = [3127, 4391, 5563, 6871].map((r) => [new Phase(), r * (1 + c * 0.013)] as const);
    return (t) => f.run(white() * 0.8 + rings.reduce((s, [p, r]) => s + p.square(r), 0) * 0.18, 4200, 0.7).hp * bump(t, 0.002, 0.5);
  }), 0.6),
  rim: () => { const t = mono(0.12, () => () => 0); strike(t[0]!, 0, [{ hz: 1720, amp: 1, tau: 0.012 }, { hz: 2610, amp: 0.6, tau: 0.008 }, { hz: 480, amp: 0.7, tau: 0.02 }], 1); return finish(t, 0.7); },
  shaker: () => finish(mono(0.1, () => {
    const white = noiseSource(61), f = new Svf();
    return (t) => f.run(white(), 5600, 1.4).bp * bump(t, 0.03, 0.016);
  }), 0.5, 0.01),
  /** Time starts: a kick with a door of air behind it. */
  slam: () => finish(take(0.75, 2, (c) => {
    const body = new Phase(), white = noiseSource(71 + c), f = new Svf();
    return (t) => drive(body.sine(41 + 130 * fall(t, 0.03)) * bump(t, 0.001, 0.16), 2) * 0.9 + f.run(white(), 900 + 9000 * fall(t, 0.12), 0.8).bp * bump(t, 0.004, 0.14) * 0.75;
  }), 0.9),
  /** Time stops: the reverse, a gulp as the water closes. */
  gulp: () => finish(mono(0.5, () => {
    const body = new Phase(), white = noiseSource(75), f = new Svf();
    return (t) => body.sine(48 + 150 * fall(t, 0.09)) * bump(t, 0.012, 0.12) + f.run(white(), 150 + 1500 * fall(t, 0.07), 2.5).bp * bump(t, 0.01, 0.09) * 0.5;
  }), 0.8),
  heart: () => finish(mono(0.42, () => {
    const a = new Phase(), b = new Phase();
    return (t) => a.sine(50 + 34 * fall(t, 0.03)) * bump(t, 0.006, 0.06) + b.sine(44 + 26 * fall(t - 0.17, 0.03)) * bump(t - 0.17, 0.006, 0.075) * 0.75;
  }), 0.9),

  // ------------------------------------------------ hands
  ratchet: () => { const t = mono(0.16, () => { const n = noiseSource(81), f = new Svf(); return (s) => f.run(n(), 3000, 1.2).bp * (fall(s, 0.003) + 0.7 * fall(s - 0.022, 0.004)); }); strike(t[0]!, 0, metal(410, 0.05, 1.4), 0.5); strike(t[0]!, 0.022, metal(530, 0.04, 1.4), 0.4); return finish(t, 0.7); },
  /** Sheet metal giving way: a screech whose pitch jitters, faster and higher until it lets go. */
  tear: () => finish(take(0.34, 2, (c) => {
    const rough = noiseSource(91), white = noiseSource(93 + c), a = new Phase(), b = new Phase(), f = new Svf(), g = new Svf();
    let wobble = 0;
    return (t) => {
      wobble += (rough() - wobble) * 0.02;
      const pitch = (240 + 900 * t) * (1 + wobble * 3);
      const grit = drive(a.saw(pitch) + b.saw(pitch * 1.48), 1.5) * 0.6 + white() * 0.8;
      const env = t < 0.17 ? 0.25 + t * 4.4 : fall(t - 0.17, 0.03);
      return (f.run(grit, 1100 + t * 9000, 2).bp + g.run(grit, 520, 1).bp * 0.6) * env;
    };
  }), 0.75),
  /** The cable parting: a crack, then the loose end whipping. */
  snap: () => { const t = take(0.5, 2, (c) => { const n = noiseSource(101 + c), f = new Svf(), w = new Phase(); return (s) => f.run(n(), 2600, 0.7).hp * fall(s, 0.006) * 1.4 + w.saw(150 + 420 * fall(s, 0.05)) * bump(s, 0.001, 0.055) * 0.5; }); t.forEach((d) => strike(d, 0, metal(620, 0.1, 1), 0.25)); return finish(t, 0.85); },
  /** A part seating: tuned to A2 so the effects can pitch it into the chord. Weight first, then two bolts go home. */
  chunk: () => { const t = take(0.7, 2, (c) => { const n = noiseSource(111 + c), f = new Svf(), sub = new Phase(); return (s) => drive(sub.sine(55 + 95 * fall(s, 0.02)), 1.6) * bump(s, 0.001, 0.1) * 0.95 + f.run(n(), 500 + 3600 * fall(s, 0.012), 0.8).lp * fall(s, 0.022) * 1.1; }); t.forEach((d, c) => { strike(d, 0, metal(110, 0.2, 1.1), 0.5); strike(d, 0.075 + c * 0.004, metal(660, 0.035, 1.5), 0.3); strike(d, 0.125 + c * 0.004, metal(880, 0.03, 1.5), 0.2); }); return finish(t, 0.92); },
  /** Programs have no weight: a plug, not a bolt. */
  plug: () => { const t = mono(0.2, () => { const p = new Phase(); return (s) => p.square(s < 0.035 ? 880 : 1320) * (s < 0.035 ? 0.4 : 0.4 * fall(s - 0.035, 0.04)); }); strike(t[0]!, 0, metal(300, 0.05, 1), 0.7); return finish(t, 0.6); },

  /** A magnet catching something small and bright (A6). */
  clink: () => { const t = take(0.6, 2, () => () => 0); t.forEach((d, c) => { strike(d, 0, metal(1760 * (1 + c * 0.003), 0.12, 1.2), 0.6); strike(d, 0.052 + c * 0.003, metal(2349, 0.08, 1.2), 0.3); strike(d, 0, metal(392, 0.03, 1), 0.35); }); return finish(t, 0.7); },
  /** One tooth of a clockwork fuse: dry wood, a spark on top (A5). */
  tick: () => { const t = mono(0.12, () => { const n = noiseSource(341), f = new Svf(); return (s) => f.run(n(), 5200, 1).bp * fall(s, 0.004) * 0.8; }); strike(t[0]!, 0, [{ hz: 880, amp: 1, tau: 0.016 }, { hz: 2290, amp: 0.6, tau: 0.009 }, { hz: 4710, amp: 0.3, tau: 0.005 }], 1); return finish(t, 0.7); },

  // ------------------------------------------------ weapons
  shot: () => finish(take(0.5, 2, (c) => {
    const zap = new Phase(), white = noiseSource(121 + c), f = new Svf();
    return (t) => drive(zap.sine(70 + 900 * fall(t, 0.022)) * bump(t, 0.0006, 0.07), 2.5) * 0.8 + f.run(white(), 260 + 8000 * fall(t, 0.03), 0.9).lp * (fall(t, 0.028) + 0.25 * fall(t, 0.13));
  }), 0.9),
  rail: () => finish(take(1.5, 2, (c) => {
    const zap = new Phase(), hum = new Phase(), white = noiseSource(131 + c), f = new Svf(), g = new Svf();
    return (t) => white() * fall(t, 0.004) * 1.4 + drive(zap.saw(55 + 3600 * fall(t, 0.035)) * bump(t, 0.0005, 0.09), 2)
      + g.run(white(), 900 + 5200 * fall(t, 0.3), 3).bp * bump(t, 0.01, 0.34) * 0.5 + hum.sine((c ? 1.004 : 1) * (180 + 500 * fall(t, 0.2))) * bump(t, 0.01, 0.3) * 0.25 + f.run(white(), 160, 0.8).lp * fall(t, 0.25);
  }), 0.92),
  launch: () => finish(take(1.1, 2, (c) => {
    const white = noiseSource(141 + c), f = new Svf(), low = new Svf(), thump = new Phase();
    return (t) => drive(thump.sine(48 + 110 * fall(t, 0.03)) * bump(t, 0.002, 0.09), 2) * 0.8 + f.run(white(), 500 + 2600 * bump(t, 0.22, 0.3), 1.1).bp * bump(t, 0.12, 0.24) + low.run(white(), 190, 0.8).lp * bump(t, 0.06, 0.3);
  }), 0.8),
  clang: () => { const t = take(0.5, 2, (c) => { const n = noiseSource(151 + c), f = new Svf(); return (s) => f.run(n(), 700 + 5000 * fall(s, 0.02), 0.8).lp * fall(s, 0.03); }); t.forEach((d, c) => strike(d, 0, metal(233 * (1 + c * 0.004), 0.12, 1.3), 0.4)); return finish(t, 0.8); },
  /** The hit on you: inside the hull, not across the plane. Low, close and with the room ringing. */
  hull: () => { const t = take(1.3, 2, (c) => { const sub = new Phase(), n = noiseSource(161 + c), f = new Svf(); return (s) => drive(sub.sine(38 + 110 * fall(s, 0.045)), 2) * bump(s, 0.001, 0.19) + f.run(n(), 160 + 3400 * fall(s, 0.03), 0.8).lp * (fall(s, 0.05) + 0.3 * fall(s, 0.25)) * 1.2; }); t.forEach((d, c) => { strike(d, 0, metal(87 * (1 + c * 0.006), 0.5, 0.8), 0.35); strike(d, 0.09, metal(412, 0.12, 1.2), 0.1); }); return finish(t, 0.95); },
  crackle: () => { const t = take(0.9, 2, (c) => { const n = noiseSource(171 + c), gate = noiseSource(177 + c), f = new Svf(), low = new Svf(); let pop = 0; return (s) => { if (gate() > 1 - 0.006 * fall(s, 0.35)) pop = 1; pop *= 0.985; return f.run(n() * pop, 2700, 0.9).bp * 2.2 + low.run(n(), 420 + 900 * fall(s, 0.08), 0.8).bp * bump(s, 0.03, 0.14) * 0.8; }; }); return finish(t, 0.75); },
  glass: () => { const t = take(1.2, 2, (c) => { const n = noiseSource(181 + c), f = new Svf(); return (s) => f.run(n(), 5000, 0.7).hp * fall(s, 0.012) * 0.6; }); scatter(t, 183, 9, 0, 0.012, 1900, 6400, 0.16, 0.3); scatter(t, 187, 34, 0.03, 0.6, 2600, 9500, 0.05, 0.16); return finish(t, 0.8); },

  // ------------------------------------------------ the big ones
  boom: () => finish(take(2.4, 2, (c) => {
    const sub = new Phase(), white = noiseSource(191 + c), body = new Svf(), rumble = new Svf(), swell = noiseSource(197 + c);
    let lump = 0;
    return (t) => {
      lump += (swell() - lump) * 0.0009;
      return drive(sub.sine(36 + 95 * fall(t, 0.08)), 1.8) * bump(t, 0.002, 0.3) * 0.85
        + drive(body.run(white(), 110 + 3000 * fall(t, 0.07) + 500 * fall(t, 0.3), 0.7).lp * (fall(t, 0.08) * 1.7 + fall(t, 0.35) * 0.7), 1.5)
        + rumble.run(white(), 105, 0.9).lp * bump(t, 0.08, 0.5) * (0.5 + lump * 11) + white() * fall(t, 0.0025) * 0.7;
    };
  }), 0.95, 0.2),
  debris: () => { const t = take(1.9, 2, () => () => 0); scatter(t, 201, 70, 0.02, 1.6, 500, 5200, 0.04, 0.35); scatter(t, 203, 16, 0.05, 1.2, 180, 640, 0.09, 0.45); return finish(t, 0.7); },
  /** A hull giving up: steel groaning down over an octave. */
  groan: () => finish(take(1.5, 2, (c) => {
    const a = new Phase(), b = new Phase(), rough = noiseSource(211), f = new Svf();
    let wobble = 0;
    return (t) => {
      wobble += (rough() - wobble) * 0.004;
      const pitch = (95 + 190 * fall(t, 0.4)) * (1 + wobble * 1.4 + c * 0.006);
      return f.run(drive(a.saw(pitch) + b.saw(pitch * 1.414) * 0.8, 1.4), 420 + 1500 * fall(t, 0.35), 3).bp * bump(t, 0.03, 0.4);
    };
  }), 0.75),
  /** A dozen people a long way down, breathing out: root and fifth hold, the third above them sighs a half step (A2). */
  sigh: () => {
    const cycle = new Float32Array(2048);
    for (let h = 1; h <= 18; h++) {
      const f = 110 * h, formant = (at: number, width: number, amp: number): number => amp * Math.exp(-(((f - at) / width) ** 2));
      const amp = 0.05 / h + formant(360, 110, 1) + formant(720, 130, 0.35) + formant(2500, 260, 0.05);      // "ooh"
      for (let i = 0; i < 2048; i++) cycle[i]! += amp * Math.sin(TAU * h * i / 2048 + h * h);
    }
    return finish(take(2.6, 2, (c) => {
      const rnd = noiseSource(311 + c * 7), breath = noiseSource(317 + c), f = new Svf();
      const voices = Array.from({ length: 8 }, (_, i) => ({ p: new Phase(), hz: 110 * [1, 1.5, 2, 2.378][i % 4]! * (1 + rnd() * 0.007), falls: i % 4 === 3, at: 0.12 + rnd() * 0.1, rate: 4.6 + rnd() * 0.6, v: new Phase() }));
      return (t) => {
        const sunk = 1 - 0.0561 * (1 - fall(t - 0.8, 0.09)) * (t > 0.8 ? 1 : 0);
        let s = 0;
        for (const v of voices) s += cycle[Math.floor(v.p.step(v.hz * (v.falls ? sunk : 1) * (1 + v.v.sine(v.rate) * 0.004)) * 2048) & 2047]! * bump(t - v.at, 0.3, 0.5);
        return s + f.run(breath(), 900 + 500 * fall(t, 0.5), 1).bp * bump(t, 0.25, 0.4) * 2.4;
      };
    }), 0.6, 0.4);
  },
  /** Everything aboard loses its power: a rotor running down, its blades passing slower and slower, then the last relay (A3). */
  windDown: () => { const t = take(2, 2, (c) => {
    const a = new Phase(), b = new Phase(), blades = new Phase(), white = noiseSource(331 + c), f = new Svf(), g = new Svf();
    return (s) => {
      const speed = fall(s, 0.55), hum = 24 + 196 * speed;
      const chop = 1 - (0.25 + 0.5 * (1 - speed)) * (0.5 + 0.5 * blades.sine(1.5 + 24 * speed));
      return (f.run(a.saw(hum) + b.saw(hum * (1.502 + c * 0.004)) * 0.6, 120 + 2200 * speed, 1.4).lp + g.run(white(), 200 + 3000 * speed, 1.6).bp * 0.7) * chop * bump(s, 0.03, 0.62);
    };
  }); t.forEach((d) => strike(d, 1.36, metal(196, 0.07, 0.8), 0.22)); return finish(t, 0.75, 0.1); },
  fireWall: () => finish(take(2.6, 2, (c) => {
    const white = noiseSource(221 + c), f = new Svf(), low = new Svf(), flutter = new Phase(), sub = new Phase();
    return (t) => f.run(white(), 220 + 8600 * fall(t, 0.38), 0.7).lp * bump(t, 0.02, 0.45) * 1.3 * (0.85 + 0.15 * flutter.sine(23)) + low.run(white(), 150, 1).lp * bump(t, 0.05, 0.6) * 1.1 + drive(sub.sine(38 + 60 * fall(t, 0.12)), 1.6) * bump(t, 0.004, 0.25) * 0.6;
  }), 0.9, 0.2),
  whoosh: () => finish(take(0.9, 2, (c) => {
    const white = noiseSource(231 + c), f = new Svf();
    // One channel peaks before the other: it passes you.
    return (t) => { const x = (t - 0.28 - c * 0.12) / 0.16; const near = Math.exp(-x * x); return f.run(white(), 300 + 2900 * near, 1.8).bp * near; };
  }), 0.8, 0.1),
  /** "Aah" from a dozen people a long way off, in one held A3 chord of root, fifth and octave. */
  crowd: () => {
    const cycle = new Float32Array(2048);
    for (let h = 1; h <= 14; h++) {
      const f = 220 * h, formant = (at: number, width: number, amp: number): number => amp * Math.exp(-(((f - at) / width) ** 2));
      const amp = 0.05 / h + formant(760, 170, 1) + formant(1180, 190, 0.7) + formant(2800, 300, 0.25);
      for (let i = 0; i < 2048; i++) cycle[i]! += amp * Math.sin(TAU * h * i / 2048 + h * h);
    }
    return finish(take(2.8, 2, (c) => {
      const rnd = noiseSource(241 + c * 7), breath = noiseSource(247 + c), f = new Svf();
      const voices = Array.from({ length: 6 }, (_, i) => ({ p: new Phase(), hz: 220 * [1, 1.5, 2][i % 3]! * (1 + rnd() * 0.009), at: 0.18 + rnd() * 0.17, rate: 5 + rnd(), v: new Phase() }));
      return (t) => {
        let s = 0;
        for (const v of voices) s += cycle[Math.floor(v.p.step(v.hz * (1 + v.v.sine(v.rate) * 0.007)) * 2048) & 2047]! * bump(t - v.at, 0.35, 0.75);
        return s + f.run(breath(), 2100, 1).bp * bump(t, 0.4, 0.5) * 3;
      };
    }), 0.6, 0.3);
  },

  // ------------------------------------------------ loops
  hiss: () => finish(loopable(take(2.3, 2, (c) => { const n = noiseSource(251 + c); return () => n(); }), 0.3), 0.7, 0),
  fuse: () => finish(loopable(take(2.3, 1, () => {
    const n = noiseSource(261), gate = noiseSource(263), f = new Svf(), g = new Svf();
    let spit = 0;
    return () => { if (gate() > 0.9985) spit = 1; spit *= 0.988; const w = n(); return f.run(w, 5200, 0.9).bp * 0.45 + g.run(w * spit, 3400, 1.5).bp * 2; };
  }), 0.3), 0.7, 0),

  // ------------------------------------------------ interface: small, dry, and no two alike
  uiHover: () => { const t = mono(0.03, () => () => 0); strike(t[0]!, 0, [{ hz: 3100, amp: 1, tau: 0.004 }, { hz: 1240, amp: 0.5, tau: 0.005 }], 1); return finish(t, 0.5, 0.005); },
  uiPick: () => { const t = mono(0.12, () => { const p = new Phase(); return (s) => p.sine(340 + 5200 * s) * bump(s, 0.002, 0.03) * 0.8; }); strike(t[0]!, 0, metal(980, 0.02, 1), 0.25); return finish(t, 0.6); },
  uiDrop: () => { const t = mono(0.14, () => { const p = new Phase(); return (s) => p.sine(130 + 420 * fall(s, 0.02)) * bump(s, 0.001, 0.035); }); strike(t[0]!, 0.012, [{ hz: 1500, amp: 0.3, tau: 0.008 }], 1); return finish(t, 0.6); },
  uiRefuse: () => finish(mono(0.24, () => { const p = new Phase(), f = new Svf(); return (s) => f.run(p.square(s < 0.1 ? 156 : 117), 900, 0.8).lp * (s < 0.08 ? 1 : s < 0.1 ? 0 : fall(s - 0.1, 0.06)); }), 0.5),
  uiClick: () => { const t = mono(0.07, () => { const n = noiseSource(271), f = new Svf(); return (s) => f.run(n(), 2400, 1.4).bp * (fall(s, 0.002) + 0.6 * fall(s - 0.03, 0.002)); }); strike(t[0]!, 0, [{ hz: 720, amp: 0.5, tau: 0.007 }], 1); return finish(t, 0.6, 0.005); },
  uiOpen: () => finish(mono(0.26, () => { const n = noiseSource(281), f = new Svf(), p = new Phase(); return (s) => f.run(n(), 700 + 9000 * s, 2.2).bp * bump(s, 0.09, 0.04) + p.sine(420 + 900 * s) * bump(s, 0.05, 0.05) * 0.35; }), 0.5),
  uiPatch: () => { const t = mono(0.5, () => { const n = noiseSource(291), f = new Svf(), p = new Phase(); return (s) => p.sine(70 + 150 * fall(s, 0.02)) * fall(s, 0.06) + f.run(n(), 1100, 1).bp * fall(s, 0.012); }); [523, 659, 784].forEach((h, i) => strike(t[0]!, 0.12 + i * 0.06, [{ hz: h * 2, amp: 0.5, tau: 0.07 }, { hz: h * 4, amp: 0.12, tau: 0.03 }], 1)); return finish(t, 0.65); },
  uiSnap: () => { const t = mono(0.09, () => () => 0); strike(t[0]!, 0, metal(1480, 0.012, 1), 0.6); strike(t[0]!, 0.016, metal(2220, 0.022, 1), 0.7); return finish(t, 0.55); },
  uiCount: () => { const t = mono(0.16, () => () => 0); strike(t[0]!, 0, [{ hz: 1318, amp: 1, tau: 0.03 }, { hz: 2637, amp: 0.4, tau: 0.02 }, { hz: 5270, amp: 0.15, tau: 0.01 }], 1); return finish(t, 0.5); },
  uiType: () => { const t = mono(0.045, () => { const n = noiseSource(301), f = new Svf(); return (s) => f.run(n(), 3600, 1.1).bp * fall(s, 0.0025); }); strike(t[0]!, 0, [{ hz: 540, amp: 0.35, tau: 0.006 }], 1); return finish(t, 0.5, 0.005); },
} satisfies Record<string, () => Take>;

export type SampleName = keyof typeof RECIPES;
export const SAMPLE_NAMES = Object.keys(RECIPES) as SampleName[];

/** Renders one-shots on demand and keeps them. `warm` spreads the work over idle moments so the first click stays instant. */
export class SampleBank {
  private readonly ready = new Map<SampleName, AudioBuffer>();
  get(name: SampleName): AudioBuffer {
    let buffer = this.ready.get(name);
    if (!buffer) {
      buffer = toBuffer(RECIPES[name]());
      this.ready.set(name, buffer);
    }
    return buffer;
  }
  warm(): void {
    const next = SAMPLE_NAMES.find((n) => !this.ready.has(n));
    if (!next) return;
    this.get(next);
    setTimeout(() => this.warm(), 4);
  }
}

