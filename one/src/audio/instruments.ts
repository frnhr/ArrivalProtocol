import { hz } from './theory';
import type { Mixer, Strip } from './mixer';
import { Knob } from './mixer';
import type { SampleBank, SampleName } from './samples';

// The band. Each player owns a strip on the desk and turns (time, midi note, length, loudness) into a few short-lived nodes.

/** Frees a finished note. Without this, filters and gains of dead notes linger until the garbage collector finds them. */
function releaseAfter(source: AudioScheduledSourceNode, nodes: readonly AudioNode[]): void {
  source.onended = () => { for (const n of nodes) n.disconnect(); };
}

export class Band {
  readonly pulse: Strip;           // bass
  readonly orbit: Strip;           // the circling arpeggio
  readonly lead: Strip;
  readonly brass: Strip;
  readonly bells: Strip;
  readonly keys: Strip;
  readonly drums: Strip;
  readonly room: Strip;            // drums that want the hall
  readonly speaker: Strip;         // the elevator's tin ceiling speaker
  readonly pad: Pad;
  private readonly vibrato: AudioNode;

  constructor(private readonly ctx: BaseAudioContext, mixer: Mixer, private readonly bank: SampleBank) {
    this.pulse = mixer.strip('music', { level: 0.37, ducked: true });
    this.orbit = mixer.strip('music', { level: 0.38, send: 0.35, echo: 0.4, ducked: true });
    this.lead = mixer.strip('music', { level: 0.84, send: 0.45, echo: 0.4 });
    this.brass = mixer.strip('music', { level: 0.42, send: 0.5 });
    this.bells = mixer.strip('music', { level: 0.34, send: 0.9, echo: 0.5 });
    this.keys = mixer.strip('music', { level: 0.32, send: 0.5, echo: 0.15 });
    this.drums = mixer.strip('music', { level: 0.52, send: 0.03 });
    this.room = mixer.strip('music', { level: 0.6, send: 0.4 });
    const ceiling = mixer.strip('music', { level: 0.62, send: 0.1 });
    const tin = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 210, Q: 0.9 });
    tin.connect(new BiquadFilterNode(ctx, { type: 'peaking', frequency: 1300, Q: 0.9, gain: 5 }))
      .connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 5200, Q: 0.9 })).connect(ceiling.input);
    this.speaker = { input: tin };
    this.pad = new Pad(ctx, mixer);

    const lfo = new OscillatorNode(ctx, { frequency: 5.3 });
    const depth = new GainNode(ctx, { gain: 9 });         // cents
    lfo.connect(depth);
    lfo.start();
    this.vibrato = depth;
  }

  hit(name: SampleName, at: number, level: number, o: { rate?: number; pan?: number; to?: Strip } = {}): void {
    const src = new AudioBufferSourceNode(this.ctx, { buffer: this.bank.get(name), playbackRate: o.rate ?? 1 });
    const amp = new GainNode(this.ctx, { gain: level });
    const nodes: AudioNode[] = [src, amp];
    src.connect(amp);
    let out: AudioNode = amp;
    if (o.pan) { out = amp.connect(new StereoPannerNode(this.ctx, { pan: o.pan })); nodes.push(out); }
    out.connect((o.to ?? this.drums).input);
    src.start(at);
    releaseAfter(src, nodes);
  }

  /** Oscillators into one filter into one gain: the frame every synth note below is built on. */
  private note(to: Strip | AudioNode, at: number, len: number, o: {
    midi: number; level: number; attack: number; release: number; decay?: number; sustain?: number;
    waves: readonly (readonly [OscillatorType, number, number])[];      // shape, detune in cents, level
    filter?: { from: number; peak: number; to: number; tau: number; q: number };
    pan?: number; vibrato?: boolean; slideFrom?: number;
  }): void {
    const { ctx } = this;
    const amp = new GainNode(ctx, { gain: 0 });
    const nodes: AudioNode[] = [amp];
    const g = amp.gain;
    g.setValueAtTime(0, at);
    g.linearRampToValueAtTime(o.level, at + o.attack);
    if (o.decay !== undefined) g.setTargetAtTime(o.level * (o.sustain ?? 0), at + o.attack, o.decay);
    g.setTargetAtTime(0, at + Math.max(o.attack, len), o.release);
    const end = at + Math.max(o.attack, len) + o.release * 7;
    let head: AudioNode = amp;
    if (o.filter) {
      const f = new BiquadFilterNode(ctx, { type: 'lowpass', Q: o.filter.q, frequency: o.filter.from });
      f.frequency.setValueAtTime(o.filter.from, at);
      f.frequency.linearRampToValueAtTime(o.filter.peak, at + Math.max(0.003, o.attack));
      f.frequency.setTargetAtTime(o.filter.to, at + Math.max(0.003, o.attack), o.filter.tau);
      f.connect(amp);
      nodes.push(f);
      head = f;
    }
    let last: OscillatorNode | undefined;
    for (const [type, detune, level] of o.waves) {
      const osc = new OscillatorNode(ctx, { type, detune, frequency: hz(o.midi) });
      if (o.slideFrom !== undefined) {
        osc.frequency.setValueAtTime(hz(o.slideFrom), at);
        osc.frequency.setTargetAtTime(hz(o.midi), at, 0.022);
      }
      if (o.vibrato) this.vibrato.connect(osc.detune);
      const mix = new GainNode(ctx, { gain: level });
      osc.connect(mix).connect(head);
      osc.start(at);
      osc.stop(end);
      nodes.push(osc, mix);
      last = osc;
    }
    let out: AudioNode = amp;
    if (o.pan !== undefined) { out = amp.connect(new StereoPannerNode(ctx, { pan: o.pan })); nodes.push(out); }
    out.connect(to instanceof AudioNode ? to : to.input);
    if (last) {
      const osc = last;
      osc.onended = () => {
        if (o.vibrato) for (const n of nodes) if (n instanceof OscillatorNode) this.vibrato.disconnect(n.detune);
        for (const n of nodes) n.disconnect();
      };
    }
  }

  bass(at: number, midi: number, len: number, vel: number, bright = 1): void {
    this.note(this.pulse, at, len, {
      midi, level: 0.62 * vel, attack: 0.004, decay: 0.16, sustain: 0.55, release: 0.03,
      waves: [['sawtooth', 0, 0.55], ['sine', 0, 0.35], ['sine', -1200, 0.12], ['sawtooth', 9, 0.35]],
      filter: { from: 220, peak: 700 + 2100 * vel * bright, to: 320 + 280 * bright, tau: 0.085, q: 3 },
    });
  }

  growl(at: number, midi: number, len: number, vel: number): void {
    this.note(this.pulse, at, len, {
      midi, level: 0.5 * vel, attack: 0.012, release: 0.06,
      waves: [['sawtooth', -16, 0.5], ['sawtooth', 15, 0.5], ['sine', -1200, 0.2]],
      filter: { from: 160, peak: 1500, to: 420, tau: 0.2, q: 4 },
    });
  }

  /** A soft round low note for the scenes without drums. */
  low(at: number, midi: number, len: number, vel: number, to: Strip = this.pulse): void {
    this.note(to, at, len, { midi, level: 0.6 * vel, attack: 0.02, decay: 0.5, sustain: 0.6, release: 0.12, waves: [['triangle', 0, 0.8], ['sawtooth', 0, 0.12]] });
  }

  /**
   * One pluck of the arpeggio. `turn` is where it is on its orbit (0..1): in front of you it is bright and close, behind
   * you dull and faint, and it crosses the stereo field in between.
   */
  pluck(at: number, midi: number, vel: number, turn: number, len = 0.07): void {
    const near = 0.5 + 0.5 * Math.cos(turn * Math.PI * 2);
    this.note(this.orbit, at, len, {
      midi, level: vel * (0.3 + 0.7 * near), attack: 0.002, decay: 0.09, sustain: 0.12, release: 0.06,
      waves: [['sawtooth', -5, 0.6], ['square', 6, 0.3]],
      filter: { from: 500, peak: 900 + 4600 * near, to: 420 + 500 * near, tau: 0.06, q: 4 },
      pan: Math.sin(turn * Math.PI * 2) * 0.75,
    });
  }

  sing(at: number, midi: number, len: number, vel: number, slideFrom?: number): void {
    this.note(this.lead, at, len, {
      midi, level: 0.5 * vel, attack: 0.012, decay: 0.3, sustain: 0.75, release: 0.09, vibrato: len > 0.3,
      waves: [['sawtooth', 0, 0.5], ['sawtooth', -9, 0.3], ['sawtooth', 9, 0.3], ['square', -1200, 0.16]],
      filter: { from: 900, peak: 5200, to: 2300, tau: 0.25, q: 1.6 },
      ...(slideFrom === undefined ? {} : { slideFrom }),
    });
  }

  horn(at: number, midi: number, len: number, vel: number, to: Strip = this.brass): void {
    this.note(to, at, len, {
      midi, level: 0.42 * vel, attack: 0.025, decay: 0.25, sustain: 0.7, release: 0.12,
      waves: [['sawtooth', -11, 0.45], ['sawtooth', 0, 0.45], ['sawtooth', 12, 0.45]],
      filter: { from: 260, peak: 1200 + 2600 * vel, to: 900, tau: 0.2, q: 1.2 },
    });
  }

  /** Two-operator FM. The ratio decides what is struck: 3.5 is a bell, 4 a vibraphone bar, 1 an electric piano. */
  private struck(to: Strip, at: number, midi: number, vel: number, ratio: number, index: number, ring: number, pan: number): void {
    const { ctx } = this;
    const f = hz(midi);
    const carrier = new OscillatorNode(ctx, { frequency: f });
    const mod = new OscillatorNode(ctx, { frequency: Math.min(f * ratio, ctx.sampleRate * 0.45) });
    const depth = new GainNode(ctx, { gain: 0 });
    depth.gain.setValueAtTime(f * index * (0.5 + 0.5 * vel), at);
    depth.gain.setTargetAtTime(f * index * 0.06, at, ring * 0.22);
    const amp = new GainNode(ctx, { gain: 0 });
    amp.gain.setValueAtTime(0, at);
    amp.gain.linearRampToValueAtTime(vel, at + 0.003);
    amp.gain.setTargetAtTime(0, at + 0.003, ring * 0.42);
    const panner = new StereoPannerNode(ctx, { pan });
    mod.connect(depth).connect(carrier.frequency);
    carrier.connect(amp).connect(panner).connect(to.input);
    const end = at + ring * 3;
    for (const o of [carrier, mod]) { o.start(at); o.stop(end); }
    releaseAfter(carrier, [carrier, mod, depth, amp, panner]);
  }

  bell(at: number, midi: number, vel: number, pan = 0, ring = 1.1, to: Strip = this.bells): void {
    this.struck(to, at, midi, vel * 0.6, 3.5, 1.4, ring, pan);
    this.struck(to, at, midi - 12, vel * 0.32, 1, 0.5, ring * 1.3, -pan);
  }
  marimba(at: number, midi: number, vel: number, pan = 0): void { this.struck(this.keys, at, midi, vel * 0.9, 4, 0.9, 0.26, pan); }
  piano(at: number, midi: number, vel: number, pan = 0, to: Strip = this.keys): void {
    this.struck(to, at, midi, vel * 0.62, 1, 1.1, 0.95, pan);
    this.struck(to, at, midi, vel * 0.1, 14, 0.5, 0.16, pan);
  }
  vibes(at: number, midi: number, vel: number, to: Strip): void { this.struck(to, at, midi, vel * 0.7, 4, 0.35, 0.9, 0); }
}

/**
 * The sustained chord under everything. It never stops: when time freezes and the band falls silent, this is what is left.
 * Two four-voice choirs take turns, so a chord change is a crossfade instead of a slide.
 */
export class Pad {
  private readonly choirs: { voices: OscillatorNode[][]; amp: Knob }[] = [];
  private active = 0;
  private current = '';
  private readonly level: Knob;
  private readonly tone: Knob;

  constructor(ctx: BaseAudioContext, mixer: Mixer) {
    const strip = mixer.strip('music', { level: 1, send: 0.6, ducked: true });
    const level = new GainNode(ctx, { gain: 0 });
    const tone = new BiquadFilterNode(ctx, { type: 'lowpass', Q: 0.8 });
    this.level = new Knob(level.gain, 0);
    this.tone = new Knob(tone.frequency, 900);
    // A slow swell in brightness, so a chord held for a minute of thinking keeps breathing.
    const drift = new OscillatorNode(ctx, { frequency: 0.11 });
    const cents = new GainNode(ctx, { gain: 420 });
    drift.connect(cents).connect(tone.detune);
    drift.start();
    tone.connect(level).connect(strip.input);
    for (let c = 0; c < 2; c++) {
      const amp = new GainNode(ctx, { gain: 0 });
      const wide = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
      wide.connect(amp).connect(tone);
      const sides = [0, 1].map((side) => {
        const g = new GainNode(ctx, { gain: 0.16 });
        g.connect(wide, 0, side);
        return g;
      });
      const voices = [0, 1, 2, 3].map((v) => sides.map((side, s) => {
        const osc = new OscillatorNode(ctx, { type: 'sawtooth', detune: (s ? 1 : -1) * (6 + v * 1.5) });
        osc.connect(side);
        osc.start();
        return osc;
      }));
      this.choirs.push({ voices, amp: new Knob(amp.gain, 0) });
    }
  }

  chord(midi: readonly number[], at: number, tau: number): void {
    const key = midi.join();
    if (key === this.current) return;
    this.current = key;
    this.choirs[this.active]!.amp.to(0, at, tau);
    this.active = 1 - this.active;
    const next = this.choirs[this.active]!;
    next.voices.forEach((pair, v) => { for (const osc of pair) osc.frequency.setValueAtTime(hz(midi[v]!), at); });
    next.amp.to(1, at, tau);
  }

  shape(level: number, brightness: number, at: number, tau: number): void {
    this.level.to(level, at, tau);
    this.tone.to(brightness, at, tau);
  }
}
