import { BEAT, FILES, HULLS } from '../sim/files';
import { bodyById, isWhite, rams } from '../sim/step';
import type { Body, FileInst, State } from '../sim/types';
import type { Band } from './instruments';
import { Knob, type Mixer } from './mixer';
import type { SampleBank } from './samples';
import { hz } from './theory';

// Everything that sounds for as long as something is true: the file in the beam, the missile closing in, the arrows on you,
// the trace burning down, a lit bomb, a wave about to drop out of its jump. All voices run from the start at zero and are only turned up, so nothing is built in a frame.

const WHINE_RANGE = 6;
/** Beats a wave can be heard coming. */
const RISER = 2;
/** Beats a planted bomb burns; only the shape of its hiss depends on it. */
const FUSE = 3;
/** Semitones from the low tonic: one arrow is a drone, five are a scream. */
const DREAD = [0, 7, 13, 18, 23] as const;

export interface Pressure {
  threat: number;                  // arrows and missiles on you
  trace: number;                   // 0..1
  exposed: boolean;                // `you` is the next thing to burn
}

interface Voice { level: Knob; pitch: Knob[]; tone?: Knob; pan?: Knob }

export class Tension {
  private readonly beam: Voice;
  private readonly flight: Voice;
  private readonly whine: Voice;
  private readonly heat: Voice;
  private readonly fuse: Voice;
  private readonly spark: Voice;
  private readonly riser: Voice;
  private readonly strings: { level: Knob; pitch: Knob[] }[] = [];
  private readonly stringTone: Knob;
  private nextHeart = 0;
  private readonly pressure: Pressure = { threat: 0, trace: 0, exposed: false };

  constructor(private readonly ctx: BaseAudioContext, mixer: Mixer, bank: SampleBank, private readonly band: Band) {
    const strip = mixer.strip('fx', { level: 1, send: 0.2 }).input;
    this.beam = this.voice(strip, { waves: [['sawtooth', 1, 0.35], ['sine', 1, 0.8], ['sawtooth', 1.498, 0.18]], filter: 'lowpass', q: 5, tremble: [13, 0.35] });
    this.flight = this.voice(strip, { waves: [['sawtooth', 1, 0.6], ['sawtooth', 1.013, 0.6]], filter: 'lowpass', q: 1.5, noise: bank.get('hiss'), tremble: [31, 0.3] });
    this.whine = this.voice(strip, { waves: [['sawtooth', 1, 0.5], ['sawtooth', 1.02, 0.5], ['square', 2.01, 0.15]], filter: 'bandpass', q: 1.6, tremble: [17, 0.55] });
    this.heat = this.voice(strip, { waves: [], filter: 'bandpass', q: 0.7, noise: bank.get('hiss'), tremble: [9, 0.2] });
    this.fuse = this.voice(strip, { waves: [], filter: 'highpass', q: 0.7, noise: bank.get('fuse'), tremble: [7, 0.25] });
    this.fuse.tone!.to(1400, 0, 0.01);
    this.spark = this.voice(strip, { waves: [['sawtooth', 1, 0.1]], filter: 'bandpass', q: 1.1, noise: bank.get('fuse'), speed: 1.45, tremble: [23, 0.5] });
    this.riser = this.voice(strip, { waves: [['sawtooth', 1, 0.5], ['sawtooth', 1.498, 0.4], ['sawtooth', 2.008, 0.3]], filter: 'bandpass', q: 1.1, noise: bank.get('hiss'), tremble: [11, 0.4] });

    const bowed = mixer.strip('music', { level: 0.6, send: 0.35 });
    const tone = new BiquadFilterNode(ctx, { type: 'lowpass', Q: 1.2 });
    this.stringTone = new Knob(tone.frequency, 420);
    tone.connect(bowed.input);
    for (const n of DREAD) {
      const amp = new GainNode(ctx, { gain: 0 });
      amp.connect(tone);
      const pitch = [-9, 8].map((detune) => {
        const osc = new OscillatorNode(ctx, { type: 'sawtooth', detune });
        osc.connect(amp);
        osc.start();
        return new Knob(osc.frequency, hz(38 + n));
      });
      this.strings.push({ level: new Knob(amp.gain, 0), pitch });
    }
  }

  private voice(to: AudioNode, o: { waves: readonly (readonly [OscillatorType, number, number])[]; filter: BiquadFilterType; q: number; noise?: AudioBuffer; speed?: number; tremble: readonly [number, number] }): Voice {
    const { ctx } = this;
    const level = new GainNode(ctx, { gain: 0 }), pan = new StereoPannerNode(ctx);
    const filter = new BiquadFilterNode(ctx, { type: o.filter, Q: o.q, frequency: 800 });
    const shiver = new GainNode(ctx, { gain: 1 - o.tremble[1] / 2 });
    const lfo = new OscillatorNode(ctx, { frequency: o.tremble[0] }), depth = new GainNode(ctx, { gain: o.tremble[1] / 2 });
    lfo.connect(depth).connect(shiver.gain);
    lfo.start();
    filter.connect(shiver).connect(level).connect(pan).connect(to);
    const pitch: Knob[] = [];
    for (const [type, ratio, gain] of o.waves) {
      const osc = new OscillatorNode(ctx, { type, detune: 1200 * Math.log2(ratio) });
      osc.connect(new GainNode(ctx, { gain })).connect(filter);
      osc.start();
      pitch.push(new Knob(osc.frequency, 110));
    }
    if (o.noise) {
      const src = new AudioBufferSourceNode(ctx, { buffer: o.noise, loop: true, playbackRate: o.speed ?? 1 });
      src.connect(filter);
      src.start();
    }
    return { level: new Knob(level.gain, 0), pitch, tone: new Knob(filter.frequency, 800), pan: new Knob(pan.pan, 0) };
  }

  /** What presses on the player right now; the score listens to it too. */
  read(s: State): Pressure {
    const me = bodyById(s, s.youBody), p = this.pressure;
    p.threat = 0;
    for (const b of s.bodies) if (b.target === s.youBody && (isWhite(b) || rams(s, b))) p.threat++;
    p.trace = Math.min(1, s.trace / s.traceMax);
    p.exposed = me?.files[0]?.kind === 'you';
    return p;
  }

  frame(s: State, alpha: number, moving: boolean, tonic: number, at: number): void {
    const p = this.read(s), me = bodyById(s, s.youBody);
    this.playBeam(s, alpha, moving, tonic, at);

    const flying = moving && s.act?.action.type === 'fly';
    this.flight.level.to(flying ? 0.2 : 0, at, flying ? 0.05 : 0.1);
    if (flying) { const f = 58 + 26 * this.progress(s, alpha); for (const k of this.flight.pitch) k.to(f, at, 0.05); this.flight.tone!.to(620, at, 0.05); }

    // The nearest thing flying at you, by the gap between the two hulls.
    let gap = Infinity, dart: Body | undefined;
    if (me) for (const b of s.bodies) {
      if (b.target !== me.id || !rams(s, b)) continue;
      const d = Math.hypot(b.x - me.x, b.z - me.z) - HULLS[me.hull].r - HULLS[b.hull].r;
      if (d < gap) { gap = d; dart = b; }
    }
    const close = dart ? Math.max(0, 1 - gap / WHINE_RANGE) : 0;
    this.whine.level.to(close > 0 ? (0.03 + 0.22 * close ** 1.5) * (moving ? 1 : 0.6) : 0, at, 0.05);
    if (dart && close > 0) {
      const f = hz(tonic - 5 + 13 * close);
      for (const k of this.whine.pitch) k.to(f, at, 0.05);
      this.whine.tone!.to(700 + 2300 * close, at, 0.05);
      this.whine.pan!.to(Math.max(-0.8, Math.min(0.8, dart.x / 19)), at, 0.05);
    }

    // Sun and sky: the hiss grows over the last three beats before the wall arrives.
    const until = Math.min(s.flare ? s.flare.next - s.tick : Infinity, s.entry ? s.entry.next - s.tick : Infinity) / BEAT;
    const build = until < 3 ? (1 - until / 3) ** 1.6 : 0;
    this.heat.level.to(build * 0.3 * (moving ? 1 : 0.5), at, 0.05);
    if (build > 0) this.heat.tone!.to(500 + 5200 * build, at, 0.05);

    this.playSpark(s, moving, tonic, at);

    // Somebody is about to arrive: a rush that climbs two octaves and stops dead, so the gap is the bang.
    const wave = s.waves[0], soon = wave && !s.over ? 1 - (wave.at - s.tick - alpha) / BEAT / RISER : 0;
    const rise = soon > 0 && soon <= 1 ? soon : 0;
    this.riser.level.to(rise ? (0.1 + 0.6 * rise * rise) * (moving ? 1 : 0.5) : 0, at, rise ? 0.05 : 0.02);
    if (rise) {
      const f = hz(tonic - 12 + 24 * rise);
      for (const k of this.riser.pitch) k.to(f, at, 0.04);
      this.riser.tone!.to(500 + 3800 * rise * rise, at, 0.04);
    }

    const touching = p.trace > 0 && s.act?.touching != null;
    this.fuse.level.to(p.trace > 0 ? (0.06 + 0.3 * p.trace) * (moving && touching ? 1 : 0.4) : 0, at, 0.06);
    this.fuse.tone!.to(1400 + 2400 * p.trace, at, 0.1);

    for (let i = 0; i < this.strings.length; i++) {
      const v = this.strings[i]!;
      v.level.to(i < p.threat ? 0.2 - i * 0.022 : 0, at, 0.25);
      for (const k of v.pitch) k.to(hz(tonic - 24 + DREAD[i]!), at, 0.05);
    }
    this.stringTone.to(360 + 130 * Math.min(5, p.threat), at, 0.2);
  }

  /** The shortest fuse in sight: a hiss that gets louder, brighter and higher until it is gone. */
  private playSpark(s: State, moving: boolean, tonic: number, at: number): void {
    let left = Infinity, x = 0;
    for (const b of s.bodies) for (const f of b.files) if (f.t < left && burning(b, f)) { left = f.t; x = b.x; }
    const lit = left < Infinity;
    this.spark.level.to(lit ? 0.75 * (moving ? 1 : 0.5) * (1 + burnt(left)) : 0, at, lit ? 0.04 : 0.015);
    if (!lit) return;
    this.spark.tone!.to(2600 + 3600 * burnt(left), at, 0.05);
    for (const k of this.spark.pitch) k.to(hz(tonic + 12 + 12 * burnt(left)), at, 0.05);
    this.spark.pan!.to(Math.max(-0.8, Math.min(0.8, x / 19)), at, 0.05);
  }

  private progress(s: State, alpha: number): number {
    const a = s.act;
    return a ? Math.min(1, (a.total - a.dig - a.left + alpha) / Math.max(1, a.total)) : 0;
  }

  /** The transfer: climbs an octave and arrives on the key note exactly when the part does. Big files hum lower. */
  private playBeam(s: State, alpha: number, moving: boolean, tonic: number, at: number): void {
    const lifted = moving ? s.act?.lifted : null;
    this.beam.level.to(lifted ? 0.12 : 0, at, lifted ? 0.06 : 0.025);
    if (!lifted) return;
    const x = this.progress(s, alpha), base = tonic - (FILES[lifted.kind].size > 2 ? 12 : 0);
    for (const k of this.beam.pitch) k.to(hz(base - 12 + 12 * x), at, 0.02);
    this.beam.tone!.to(500 + 2600 * x * x, at, 0.03);
  }

  /** Nobody is driving any more (a cut scene, a menu): let go of everything. */
  release(at: number): void {
    for (const v of [this.beam, this.flight, this.whine, this.heat, this.fuse, this.spark, this.riser, ...this.strings]) v.level.to(0, at, 0.2);
    this.pressure.threat = 0;
    this.pressure.trace = 0;
    this.pressure.exposed = false;
  }

  /**
   * The heartbeat: calm while time stands still, faster and louder as the trace burns down, gone when all is well. `still`
   * is how long time has stood, negative while it runs: whoever thinks for a while should not be drummed at.
   */
  heart(now: number, until: number, still: number): void {
    const { trace, exposed } = this.pressure;
    const fear = Math.max(trace, exposed ? 0.35 : 0);
    const level = Math.max(still >= 0 ? 0.28 + 0.32 * Math.exp(-still / 9) : 0, fear > 0.2 ? 0.45 + 0.5 * fear : 0);
    if (level === 0) { this.nextHeart = now + 0.35; return; }
    if (this.nextHeart < now) this.nextHeart = now + 0.02;
    while (this.nextHeart < until) {
      this.band.hit('heart', this.nextHeart, level, { rate: 1 + 0.25 * fear });
      this.nextHeart += 60 / (50 + 95 * fear ** 1.2);
    }
  }
}

/** A bomb with a running clock in a white ship: somebody planted it. */
export const burning = (b: Body, f: FileInst): boolean => f.kind === 'bomb' && f.t > 0 && b.asleep === 0 && isWhite(b);
const burnt = (left: number): number => 1 - Math.min(1, left / (FUSE * BEAT));
