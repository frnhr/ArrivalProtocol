import { hall } from './dsp';

// The desk: every sound enters a strip, strips feed one of three groups, and the groups meet a compressor, a limiter and a
// soft clipper that cannot be passed.
//
//   music strips --\                        /-- duck (big hits) -- volume --\
//                   > under water (flow) --<                                  > glue -- limiter -- ceiling
//   effect strips -/                        \-- reverb, echo ---------------/
//   clear strips (interface, the update's chime) ---------------------------/

/** A parameter that is only written when its target really changes, so per-frame updates do not pile up automation. */
export class Knob {
  private target: number;
  constructor(private readonly param: AudioParam, start: number) {
    param.value = start;
    this.target = start;
  }
  /** Glide to `value` with time constant `tau`, from `at`. */
  to(value: number, at: number, tau: number): void {
    if (Math.abs(value - this.target) <= Math.abs(this.target) * 0.004 + 1e-5) return;
    this.target = value;
    this.param.setTargetAtTime(value, at, tau);
  }
}

export interface StripOptions { level: number; send?: number; echo?: number; ducked?: boolean }
export interface Strip { input: AudioNode }

/**
 * A volume slider. All the way down it also pulls its plugs, a moment after the fade: what nobody can hear is then not
 * computed either, oscillators included.
 */
class Fader {
  private readonly knobs: Knob[];
  private plugged = true;
  private cutAt = Infinity;
  constructor(private readonly wires: readonly (readonly [GainNode, AudioNode])[]) {
    this.knobs = wires.map(([gain]) => new Knob(gain.gain, 1));
  }
  /** Someone can hear this. */
  get up(): boolean { return this.cutAt === Infinity; }
  get unplugged(): boolean { return !this.plugged; }

  set(value: number, at: number): void {
    if (value > 0 && !this.plugged) {
      for (const [gain, to] of this.wires) gain.connect(to);
      this.plugged = true;
    }
    for (const k of this.knobs) k.to(value, at, FADE);
    this.cutAt = value > 0 ? Infinity : Math.min(this.cutAt, at + FADE * 10);
  }
  sweep(now: number): void {
    if (!this.plugged || now < this.cutAt) return;
    for (const [gain, to] of this.wires) gain.disconnect(to);
    this.plugged = false;
  }
}
const FADE = 0.02;                 // seconds: quick to the hand, too slow to click

const OPEN_HZ = 19000, WATER_HZ = 330;
/** The band plays under the effects: a hit must land on top of the busiest bar. */
const MUSIC_TRIM = 0.33, FX_TRIM = 0.64;
const CEILING = 0.86;              // -1.3 dBFS: what the clipper can never exceed

export class Mixer {
  private readonly musicIn: GainNode;
  private readonly musicWet: GainNode;
  private readonly musicPump: GainNode;
  private readonly musicPumpWet: GainNode;
  private readonly fxIn: GainNode;
  private readonly fxWet: GainNode;
  private readonly echoIn: GainNode;
  private readonly clearIn: GainNode;
  private readonly clearWet: GainNode;
  private readonly water: Knob[] = [];
  private readonly fxWater: Knob[] = [];
  private readonly depth: Knob;
  private readonly resonance: Knob;
  private readonly tail: Knob;
  private readonly bigDuck: GainNode;
  private readonly bigDuckWet: GainNode;
  private readonly balance: Knob[] = [];
  private readonly music: Fader;
  private readonly effects: Fader;
  private readonly openHz: number;
  private readonly echoTime: DelayNode[] = [];

  constructor(readonly ctx: BaseAudioContext) {
    const gain = (value: number, to?: AudioNode): GainNode => {
      const g = new GainNode(ctx, { gain: value });
      if (to) g.connect(to);
      return g;
    };
    this.openHz = Math.min(OPEN_HZ, ctx.sampleRate * 0.45);   // a phone headset may run at 16 kHz
    const lowpass = (q: number, list: Knob[], to: AudioNode): BiquadFilterNode => {
      const f = new BiquadFilterNode(ctx, { type: 'lowpass', Q: q });
      list.push(new Knob(f.frequency, this.openHz));
      f.connect(to);
      return f;
    };

    // ---- the way out
    const clip = new WaveShaperNode(ctx, { curve: ceilingCurve() });
    clip.connect(ctx.destination);
    // The curve's input range is -1..1, so the signal goes in at half size and the curve gives it back.
    const trim = gain(0.5, clip);
    const limiter = new DynamicsCompressorNode(ctx, { threshold: -5, knee: 2, ratio: 20, attack: 0.001, release: 0.09 });
    // Browsers add make-up gain to a compressor on their own; this takes most of it back.
    const unmake = gain(0.72, trim);
    limiter.connect(unmake);
    const glue = new DynamicsCompressorNode(ctx, { threshold: -14, knee: 10, ratio: 1.8, attack: 0.015, release: 0.18 });
    glue.connect(limiter);
    // Below 36 Hz nothing here is music, only headroom spent on what laptop speakers cannot play.
    const pre = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 36, Q: 0.7 });
    pre.connect(glue);

    // ---- shared space
    const reverb = new ConvolverNode(ctx, { disableNormalization: true, buffer: hall(2.6, ctx.sampleRate) });
    reverb.connect(gain(0.55, pre));
    this.echoIn = gain(1);
    const tone = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 1400, Q: 0.4 });
    const left = new DelayNode(ctx, { maxDelayTime: 1.5 }), right = new DelayNode(ctx, { maxDelayTime: 1.5 });
    const merge = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
    this.echoIn.connect(tone).connect(left);
    left.connect(right);
    right.connect(gain(0.42)).connect(tone);
    left.connect(merge, 0, 0);
    right.connect(merge, 0, 1);
    this.echoTime.push(left, right);

    // ---- music
    const musicVolume = gain(1, pre), musicVolumeWet = gain(1, reverb);
    this.music = new Fader([[musicVolume, pre], [musicVolumeWet, reverb]]);
    this.bigDuck = gain(MUSIC_TRIM, musicVolume);
    const depth = gain(1, this.bigDuck);
    this.depth = new Knob(depth.gain, 1);
    const second = lowpass(0.7, this.water, depth);
    const first = lowpass(0.7, this.water, second);
    this.resonance = new Knob(second.Q, 0.7);
    const scene = gain(1, first), sceneWet = gain(1);
    this.balance.push(new Knob(scene.gain, 1), new Knob(sceneWet.gain, 1));
    this.musicIn = gain(1, scene);
    this.musicPump = gain(1, this.musicIn);
    merge.connect(gain(0.6, this.musicIn));             // echoes sink with everything else
    this.bigDuckWet = gain(MUSIC_TRIM, musicVolumeWet);
    const tail = gain(1, this.bigDuckWet);
    this.tail = new Knob(tail.gain, 1);
    sceneWet.connect(lowpass(0.7, this.water, tail));
    this.musicWet = gain(1, sceneWet);
    this.musicPumpWet = gain(1, this.musicWet);

    // ---- effects
    const fxVolume = gain(1, pre), fxVolumeWet = gain(1, reverb);
    this.fxIn = gain(FX_TRIM, lowpass(0.7, this.fxWater, fxVolume));
    this.fxWet = gain(FX_TRIM, lowpass(0.7, this.fxWater, fxVolumeWet));
    const clearVolume = gain(1, pre);
    this.clearIn = gain(FX_TRIM, clearVolume);
    this.clearWet = gain(FX_TRIM, fxVolumeWet);
    this.effects = new Fader([[fxVolume, pre], [fxVolumeWet, reverb], [clearVolume, pre]]);
  }

  strip(group: 'music' | 'fx' | 'clear', o: StripOptions): Strip {
    const input = new GainNode(this.ctx, { gain: o.level });
    const dry = group === 'fx' ? this.fxIn : group === 'clear' ? this.clearIn : o.ducked ? this.musicPump : this.musicIn;
    const wet = group === 'fx' ? this.fxWet : group === 'clear' ? this.clearWet : o.ducked ? this.musicPumpWet : this.musicWet;
    input.connect(dry);
    if (o.send) input.connect(new GainNode(this.ctx, { gain: o.send })).connect(wet);
    if (o.echo) input.connect(new GainNode(this.ctx, { gain: o.echo })).connect(this.echoIn);
    return { input };
  }

  /** Time starts (`open`) or stops. Opening is a slam, closing a quick sink. */
  setOpen(open: boolean, at: number): void {
    const tau = open ? 0.022 : 0.075;
    for (const k of this.water) k.to(open ? this.openHz : WATER_HZ, at, tau);
    // The effects get a moment longer: the part that lands as time stops must still be heard whole.
    for (const k of this.fxWater) k.to(open ? this.openHz : 620, open ? at : at + 0.12, open ? 0.02 : 0.16);
    this.resonance.to(open ? 0.7 : 2.4, at, open ? 0.12 : 0.05);
    this.depth.to(open ? 1 : 0.62, at, open ? 0.015 : 0.12);
    this.tail.to(open ? 1 : 2.6, at, 0.1);
  }

  /** The kick pushes everything sustained aside for an instant. */
  pump(at: number, depth: number): void {
    for (const g of [this.musicPump.gain, this.musicPumpWet.gain]) {
      g.setTargetAtTime(1 - depth, at, 0.004);
      g.setTargetAtTime(1, at + 0.045, 0.11);
    }
  }

  /** Something hit you, or something huge went off: the music leaves the room for a moment. */
  duck(at: number, depth: number, recover: number): void {
    for (const g of [this.bigDuck.gain, this.bigDuckWet.gain]) {
      g.setTargetAtTime(MUSIC_TRIM * (1 - depth), at, 0.006);
      g.setTargetAtTime(MUSIC_TRIM, at + 0.07, recover);
    }
  }

  /** The music comes back at once: the hit that emptied the room never happened. */
  unduck(at: number): void {
    for (const g of [this.bigDuck.gain, this.bigDuckWet.gain]) {
      g.cancelScheduledValues(at);
      g.setTargetAtTime(MUSIC_TRIM, at, 0.1);
    }
  }

  /** How loud the band as a whole plays in this scene. */
  setBalance(level: number, at: number): void {
    for (const k of this.balance) k.to(level, at, 0.1);
  }

  setEcho(seconds: number, at: number): void {
    for (const d of this.echoTime) d.delayTime.setTargetAtTime(seconds, at, 0.05);
  }

  /** 0..1 sliders, bent so that half the slider sounds like half. */
  setVolume(music: number, effects: number, at: number): void {
    const bend = (v: number): number => Math.min(1, Math.max(0, v)) ** 1.6;
    this.music.set(bend(music), at);
    this.effects.set(bend(effects), at);
  }
  get musicUp(): boolean { return this.music.up; }
  get effectsUp(): boolean { return this.effects.up; }
  /** Every fade is over and nothing is wired to the way out. */
  get silent(): boolean { return this.music.unplugged && this.effects.unplugged; }
  /** Pull the plugs of what has faded out. */
  sweep(now: number): void { this.music.sweep(now); this.effects.sweep(now); }
}

/** Straight up to two thirds, then bending into the ceiling. Input is half scale, hence the doubling. */
function ceilingCurve(): Float32Array<ArrayBuffer> {
  const n = 4097, curve = new Float32Array(n), knee = 0.6;
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * 2, a = Math.abs(x);
    const y = a < knee ? a : knee + (CEILING - knee) * Math.tanh((a - knee) / (CEILING - knee));
    curve[i] = Math.sign(x) * y;
  }
  return curve;
}
