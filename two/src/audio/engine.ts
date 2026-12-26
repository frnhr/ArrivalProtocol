// The mixing desk. Works on a live context and, for measuring, on an offline one: nothing here reads a clock, `advance(now)`
// plans what sounds in the next moment.
import { NAMES, type Rendered, type SoundName } from './bank';
import { RATE, loop, room, white, unit } from './dsp';

/** Recordings, see CREDITS/audio.md. */
export const RECORDED = ['pump', 'knocks', 'strain', 'juno'] as const;
export type Recording = (typeof RECORDED)[number];
type Any = SoundName | `knock`;

/** Gains into the lanes. `suit`: in the helmet. `air`: through the ship's air. `bone`: through the boots. `radio`, `ui`, `score`: as named. `out`: neither. */
export interface Lanes { suit?: number; air?: number; bone?: number; radio?: number; ui?: number; score?: number; out?: number }
export interface Play extends Lanes {
  /** Seconds from now. */
  wait?: number;
  take?: number;
  speed?: number;
  pan?: number;
  /** Top frequency on the way through air. */
  dull?: number;
  /** Share sent into the small and the long echo. */
  near?: number; far?: number;
  /** Sounds of one group can be stopped together. */
  group?: string;
}
export type Scene = 'none' | 'desk' | 'space' | 'deck';
export type Hall = 'small' | 'long' | 'engine';
export interface Mood {
  scene: Scene;
  air: boolean;
  dread: number;
  /** Turns of air left, or null. */
  breath: number | null;
  /** Somebody is listening through a suit (nobody selected: no breathing). */
  person: boolean;
  hall: Hall;
  /** The room is damp: drips. */
  damp: boolean;
  station: boolean;
  burning: boolean;
}
const LANES = ['suit', 'air', 'bone', 'radio', 'ui', 'score', 'out'] as const;
type Lane = (typeof LANES)[number];
const db = (d: number): number => 10 ** (d / 20);
const AHEAD = 0.6;
const SILENT = 1e-5;

interface Voice { src: AudioBufferSourceNode; nodes: AudioNode[]; level: GainNode; start: number; group: string | undefined; done: boolean }
interface Bed { gain: GainNode; src: AudioBufferSourceNode; level: number }

export class Engine {
  mood: Mood = { scene: 'none', air: false, dread: 0, breath: null, person: true, hall: 'small', damp: false, station: false, burning: false };
  private readonly buffers = new Map<Any, AudioBuffer[]>();
  private readonly lane = {} as Record<Lane, GainNode>;
  private readonly voices = new Set<Voice>();
  private readonly beds = new Map<string, Bed>();
  private readonly near: GainNode;
  private readonly far: GainNode;
  private readonly airLevel: GainNode;
  private readonly airTop: BiquadFilterNode;
  private readonly ears: BiquadFilterNode;
  private readonly duck: GainNode;
  private readonly master: GainNode;
  private readonly out: AudioNode;
  private readonly dice = white(20931226);
  private readonly last = new Map<string, number>();
  private readonly due = { breath: 0, inhale: true, heart: 0, tone: 4, knock: 6, drip: 5, steps: 8, call: 25, relay: 9 };
  private airy = false;
  private breathStops = 0;
  private noted = 0;
  private volume = 1;
  /** Where unseen standing suits are heard, set by the events: pan and distance 0..1. */
  heard = new Map<string, { pan: number; far: number }>();
  now = 0;
  /** Events only: no beds, no chance sounds. For measuring. */
  bare = false;

  constructor(readonly ctx: BaseAudioContext, destination: AudioNode = ctx.destination) {
    // Always two channels: a filter that goes from one to two when a sound joins starts afresh, and that is a click.
    const pair = <T extends AudioNode>(n: T): T => { n.channelCount = 2; n.channelCountMode = 'explicit'; return n; };
    const gain = (v: number, to: AudioNode): GainNode => { const g = pair(ctx.createGain()); g.gain.value = v; g.connect(to); return g; };
    const filter = (type: BiquadFilterType, hz: number, q: number, to: AudioNode, boost = 0): BiquadFilterNode => {
      const f = pair(ctx.createBiquadFilter());
      f.type = type; f.frequency.value = hz; f.Q.value = q; f.gain.value = boost;
      f.connect(to);
      return f;
    };
    this.out = destination;
    this.master = gain(1, destination);
    // Limiter, then a curve that cannot pass 0.93 whatever arrives.
    const curve = ctx.createWaveShaper(), n = 4097, shape = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x), knee = 0.6;
      shape[i] = Math.sign(x) * (a < knee ? a : knee + 0.33 * Math.tanh((a - knee) / 0.33));
    }
    curve.curve = shape;
    curve.connect(this.master);
    const limit = pair(ctx.createDynamicsCompressor());
    limit.threshold.value = -7; limit.knee.value = 4; limit.ratio.value = 14; limit.attack.value = 0.002; limit.release.value = 0.16;
    limit.connect(curve);
    const bus = gain(1, limit);

    this.ears = filter('lowpass', 19000, 0.5, bus);
    this.duck = gain(1, this.ears);
    this.lane.ui = gain(1, bus);
    // The helmet: a small hard shell round the head.
    this.lane.suit = gain(1, filter('peaking', 330, 1.1, filter('peaking', 2700, 1.4, filter('lowpass', 8200, 0.6, this.duck), 2.5), 3));
    this.lane.bone = gain(1, filter('lowpass', 620, 0.6, filter('peaking', 118, 1, this.duck, 4)));
    this.lane.radio = gain(1, filter('highpass', 380, 0.8, filter('lowpass', 3100, 0.9, filter('peaking', 1650, 1, this.duck, 4))));
    this.lane.out = gain(1, this.duck);

    // What comes through the air comes through the visor too.
    this.airLevel = gain(SILENT, filter('highshelf', 3200, 0.7, this.duck, -5));
    this.airTop = filter('lowpass', 160, 0.5, this.airLevel);
    this.lane.air = gain(1, this.airTop);
    const echo = (o: { size: number; seconds: number; bright: number; modes: number[] }, seed: number, level: number, to: AudioNode): GainNode => {
      const c = ctx.createConvolver(), l = room(ctx.sampleRate, o, seed), r = room(ctx.sampleRate, o, seed + 40);
      const b = ctx.createBuffer(2, l.length, ctx.sampleRate);
      b.copyToChannel(l as Float32Array<ArrayBuffer>, 0); b.copyToChannel(r as Float32Array<ArrayBuffer>, 1);
      c.normalize = false; c.buffer = b;
      c.connect(gain(level, to));
      return gain(1, c);
    };
    this.near = echo({ size: 2.6, seconds: 0.75, bright: 5200, modes: [66, 114, 171] }, 811, 0.8, this.airTop);
    this.far = echo({ size: 7, seconds: 2.7, bright: 3000, modes: [41, 72, 93, 148] }, 821, 0.9, this.airTop);
    const wide = echo({ size: 24, seconds: 4.6, bright: 1500, modes: [] }, 831, 0.7, this.lane.out);
    this.lane.score = gain(1, bus);
    this.lane.score.connect(wide);
  }

  put(r: Rendered): void {
    this.buffers.set(r.name, r.takes.map((t) => {
      const b = this.ctx.createBuffer(1, t.length, r.rate);
      b.copyToChannel(t as Float32Array<ArrayBuffer>, 0);
      return b;
    }));
    if (r.name === 'hiss' || r.name === 'suit-fan' || r.name === 'far' || r.name === 'duct' || r.name === 'desk' || r.name === 'burn') this.addBed(r.name, this.buffers.get(r.name)![0]!);
  }
  putRecording(name: Recording, b: AudioBuffer): void {
    const x = b.getChannelData(0), rate = b.sampleRate;
    const make = (part: Float32Array): AudioBuffer => {
      const o = this.ctx.createBuffer(1, part.length, rate);
      o.copyToChannel(part as Float32Array<ArrayBuffer>, 0);
      return o;
    };
    if (name === 'knocks') {
      const len = Math.floor(1.5 * rate), fade = Math.floor(0.05 * rate), start = Math.floor(0.003 * rate);
      this.buffers.set('knock', Array.from({ length: 8 }, (_, i) => {
        const part = x.slice(i * len, Math.min(x.length, (i + 1) * len));
        for (let k = 0; k < start; k++) part[k]! *= k / start;
        for (let k = 0; k < fade; k++) part[part.length - 1 - k]! *= k / fade;
        return make(part);
      }));
    } else {
      const skip = Math.floor(0.1 * rate);
      this.addBed(name, make(loop(x.slice(skip, x.length - skip), 2, rate)));
    }
  }
  has(name: Any): boolean { return this.buffers.has(name); }
  get complete(): boolean { return NAMES.every((n) => this.buffers.has(n)); }

  private addBed(name: string, buffer: AudioBuffer): void {
    if (this.beds.has(name)) return;
    const lane: Partial<Record<string, Lane>> = { hiss: 'radio', juno: 'radio', 'suit-fan': 'suit', duct: 'air', pump: 'air', burn: 'bone', strain: 'bone' };
    const gain = this.ctx.createGain(), src = this.ctx.createBufferSource();
    gain.gain.value = 0;
    src.buffer = buffer; src.loop = true;
    src.connect(gain);
    gain.connect(this.lane[lane[name] ?? 'out']);
    if (name === 'duct' || name === 'pump') gain.connect(this.far);
    if (name === 'burn') { const body = this.ctx.createGain(); body.gain.value = 0.5; gain.connect(body); body.connect(this.lane.out); }
    src.start(this.now, unit(this.dice) * buffer.duration * 0.5);
    this.beds.set(name, { gain, src, level: 0 });
  }
  /** Fades a bed; tau is the time to come two thirds of the way. */
  private bed(name: string, level: number, tau: number): void {
    const b = this.beds.get(name);
    if (!b || Math.abs(b.level - level) < 0.0008) return;
    b.level = level;
    this.glide(b.gain.gain, level, tau);
  }
  private glide(p: AudioParam, to: number, tau: number, at = this.now): void {
    p.cancelScheduledValues(at);
    p.setTargetAtTime(to, at, tau);
  }

  play(name: Any, o: Play = {}): void {
    const all = this.buffers.get(name);
    if (!all || this.voices.size > 56) return;
    const ctx = this.ctx, at = this.now + 0.005 + (o.wait ?? 0);
    let take = o.take ?? Math.floor(unit(this.dice) * all.length * 0.9999);
    if (o.take === undefined && all.length > 1 && this.last.get(name) === take) take = (take + 1) % all.length;
    this.last.set(name, take);
    const buffer = all[take % all.length]!, src = ctx.createBufferSource(), level = ctx.createGain(), nodes: AudioNode[] = [level];
    src.buffer = buffer;
    src.playbackRate.value = o.speed ?? 1;
    src.connect(level);
    const make = <T extends AudioNode>(node: T, to: AudioNode): T => { node.connect(to); nodes.push(node); return node; };
    const send = (v: number, to: AudioNode, from: AudioNode = level): void => {
      if (v <= 0.0005) return;
      const g = make(ctx.createGain(), to);
      g.gain.value = v;
      from.connect(g);
    };
    for (const l of LANES) {
      const v = o[l];
      if (!v || (l === 'air' && !this.airy)) continue;
      if (l === 'air' || o.pan) {
        const pan = ctx.createStereoPanner(), top = ctx.createBiquadFilter();
        pan.pan.value = (o.pan ?? 0) * (l === 'air' ? 1 : 0.4);
        top.type = 'lowpass'; top.Q.value = 0.4; top.frequency.value = l === 'air' ? o.dull ?? 16000 : 19000;
        nodes.push(pan, top);
        level.connect(top); top.connect(pan);
        send(v, this.lane[l], pan);
        if (l === 'air') { send(v * (o.near ?? 0.3), this.near, top); send(v * (o.far ?? 0.12), this.far, top); }
      } else send(v, this.lane[l]);
    }
    const voice: Voice = { src, nodes, level, start: at, group: o.group, done: false };
    src.onended = () => this.drop(voice);
    this.voices.add(voice);
    src.start(at);
  }
  private drop(v: Voice): void {
    if (v.done) return;
    v.done = true;
    v.src.onended = null;
    v.src.disconnect();
    for (const n of v.nodes) n.disconnect();
    this.voices.delete(v);
  }
  /** Stops a group: what has not begun is dropped, what sounds fades. */
  stop(group: string, fade = 0.08): void {
    for (const v of this.voices) {
      if (v.group !== group) continue;
      if (v.start > this.now + 0.02) { v.src.onended = null; try { v.src.stop(); } catch { /* not started */ } this.drop(v); }
      else { v.level.gain.setTargetAtTime(0, this.now, fade / 3); v.src.stop(this.now + fade * 2); v.group = undefined; }
    }
  }
  /** Everything but the interface steps back and returns. `hz` closes the ears as well. */
  dip(depthDb: number, hold: number, back: number, hz?: number): void {
    const t = this.now;
    this.duck.gain.cancelScheduledValues(t); this.duck.gain.setTargetAtTime(db(depthDb), t, 0.12); this.duck.gain.setTargetAtTime(1, t + hold, back / 3);
    if (hz) { this.ears.frequency.cancelScheduledValues(t); this.ears.frequency.setTargetAtTime(hz, t, 0.16); this.ears.frequency.setTargetAtTime(19000, t + hold, back / 2); }
  }
  /** The breath stops for a moment. */
  gasp(seconds: number): void { this.breathStops = Math.max(this.breathStops, this.now + seconds); this.stop('breath', 0.12); this.due.breath = this.breathStops; this.due.inhale = true; }
  setVolume(v: number): void { this.volume = Math.min(1, Math.max(0, v)); this.glide(this.master.gain, this.volume ** 1.6, 0.03); }

  /** The ship's air is there, or it is torn away. */
  private setAir(on: boolean): void {
    if (on === this.airy) return;
    this.airy = on;
    const g = this.airLevel.gain, f = this.airTop.frequency, t = this.now;
    g.cancelScheduledValues(t); f.cancelScheduledValues(t);
    if (on) { g.setTargetAtTime(1, t, 0.9); f.setTargetAtTime(16000, t, 1.3); }
    else { g.setTargetAtTime(SILENT, t + 0.12, 0.17); f.setTargetAtTime(70, t, 0.2); }
  }
  get air(): boolean { return this.airy; }

  advance(now: number): void {
    this.now = Math.max(now, this.now);
    const m = this.mood, deck = m.scene === 'deck', dread = Math.min(1, Math.max(0, m.dread)), t = this.now, d = this.due;
    this.setAir(deck && m.air);
    const suited = (deck && m.person) || m.scene === 'space';
    const burning = m.burning && (deck || m.scene === 'space');
    if (this.bare) return;

    this.bed('hiss', deck ? 0.05 + 0.02 * dread : 0, 0.8);
    this.bed('juno', deck ? (m.station ? 0.03 : 0.006) + 0.012 * dread : m.scene === 'space' ? 0.005 : 0, 2.5);
    this.bed('suit-fan', suited ? (deck ? 0.055 : 0.03) : 0, 0.8);
    this.bed('far', m.scene === 'space' ? 0.13 : deck && !m.air ? 0.02 + 0.03 * dread : 0, 2);
    this.bed('desk', m.scene === 'desk' ? 0.12 : 0, 1);
    const big = m.hall === 'engine' ? 1.7 : m.hall === 'long' ? 1.15 : 0.9;
    this.bed('duct', deck && m.air ? 0.05 * big : 0, 0.7);
    this.bed('pump', deck && m.air ? (m.station ? 0.05 : 0.035) * big : 0, 0.9);
    this.bed('burn', burning ? 0.21 : 0, burning ? 1.4 : 0.09);
    this.bed('strain', burning ? 0.13 : 0, burning ? 2.4 : 0.09);

    if (suited) this.breathe(t, dread, deck ? m.breath : null, deck);
    else { d.breath = t + 0.4; d.heart = t + 0.5; }
    if (deck) this.ship(t, dread);
    if (m.scene === 'desk' && t > d.relay) { d.relay = t + 9 + 16 * unit(this.dice); this.play('ui-key', { out: 0.13, speed: 0.6, pan: 0.5 }); }
    this.score(t, dread);
  }

  private breathe(t: number, dread: number, left: number | null, deck: boolean): void {
    const d = this.due, short = left === null ? 0 : left <= 0 ? 1 : Math.min(1, (4 - left) / 3.2), work = Math.max(short, dread * 0.62);
    while (d.breath < t + AHEAD) {
      const wait = Math.max(0, d.breath - t), hard = work > 0.5, level = (deck ? 0.165 : 0.22) * (1 + 0.75 * work) * (0.9 + 0.2 * unit(this.dice));
      const speed = (0.88 + 0.26 * work) * (0.97 + 0.06 * unit(this.dice)), quick = 1 - 0.42 * work;
      if (d.inhale) {
        this.play(hard ? 'in-hard' : 'in', { suit: level * (hard ? 0.85 : 1), wait, speed, group: 'breath' });
        d.breath += (hard ? 1.12 : 1.62) / speed + 0.16 * quick;
      } else {
        this.play(hard ? 'out-hard' : 'out', { suit: level * (hard ? 0.8 : 0.95), wait, speed, group: 'breath' });
        // The pause after the breath is what goes first.
        d.breath += (hard ? 1.2 : 1.9) / speed + 1.15 * quick ** 2.5 * (0.8 + 0.4 * unit(this.dice));
      }
      d.inhale = !d.inhale;
    }
    const loud = ramp01((Math.max(dread, short) - 0.22) / 0.78);
    while (d.heart < t + AHEAD) {
      const wait = Math.max(0, d.heart - t), beat = 60 / (56 + 50 * Math.max(dread, short));
      if (loud > 0.01) {
        const g = 0.17 * loud ** 1.2;
        this.play('heart', { bone: g, out: g * 0.35, wait, take: 0, group: 'breath' });
        this.play('heart', { bone: g * 0.7, out: g * 0.2, wait: wait + 0.29 * (beat / 0.95) ** 0.5, take: 1, group: 'breath' });
      }
      d.heart += beat * (0.985 + 0.03 * unit(this.dice));
    }
  }

  private ship(t: number, dread: number): void {
    const d = this.due, m = this.mood, r = (): number => unit(this.dice);
    if (t > d.knock) {
      d.knock = t + (m.burning ? 1.6 : m.air ? 7 : 19) * (0.6 + 1.3 * r()) * (1 - 0.35 * dread);
      const pan = r() * 1.6 - 0.8, far = r();
      if (m.air || m.burning) {
        if (r() < (m.burning ? 0.5 : 0.24)) this.play('groan', { air: 0.09, bone: m.burning ? 0.22 : 0.02, pan, dull: 900 + 1400 * r(), near: 0.2, far: 0.9, speed: 0.6 + 0.3 * r() });
        else this.play('knock', { air: 0.03 + 0.06 * (1 - far), bone: m.burning ? 0.16 : 0.01, pan, dull: 700 + 2600 * (1 - far), near: 0.3, far: 1.1, speed: 0.55 + 0.45 * r() });
      } else this.play('knock', { bone: 0.012 + 0.014 * r(), speed: 0.4 + 0.2 * r() });
    }
    if (t > d.drip) {
      d.drip = t + 2.2 + 5 * r();
      if (m.air && m.damp) this.play('drip', { air: 0.1 + 0.08 * r(), pan: 0.45, dull: 5200, near: 0.8, far: 0.35, speed: 0.94 + 0.1 * r() });
    }
    // The ones the desk can hear but not see: two or three steps, somewhere, and nothing.
    if (t > d.steps) {
      d.steps = t + 8 + 9 * r();
      const all = [...this.heard.values()];
      if (m.air && all.length) this.distant(all[Math.floor(r() * all.length * 0.999)]!, 2 + Math.floor(r() * 2));
    }
    if (m.station && t > d.call) { d.call = t + 38 + 30 * r(); this.play('call', { radio: 0.05, speed: 0.97 }); }
  }
  distant(at: { pan: number; far: number }, steps: number): void {
    const near = 1 - at.far;
    for (let i = 0; i < steps; i++) this.play('dead-step', { wait: i * DEAD_STEP, take: i % 2, air: 0.09 + 0.16 * near, bone: 0.01 + 0.02 * near, pan: at.pan, dull: 420 + 2400 * near ** 1.5, near: 0.25, far: 0.55 + 0.6 * at.far, speed: 0.96, group: 'distant' });
  }

  /** Long tones, one at a time, far apart; closer and lower in number of excuses as things get worse. On the station they are the three tones of the call. */
  private score(t: number, dread: number): void {
    const d = this.due, m = this.mood;
    if (m.scene === 'none' || m.scene === 'space') { d.tone = Math.max(d.tone, t + 5); return; }
    if (t < d.tone) return;
    const r = unit(this.dice), i = this.noted++, call = [1, 1.19, 1.335];
    const level = (m.scene === 'desk' ? 0.028 : 0.022 + 0.13 * dread ** 1.4) * (m.station ? 1.3 : 1);
    const line = m.station ? call : dread > 0.6 ? [1, 1.06, 0.944, 1.414] : [1, 1.19, 0.891, 1.498];
    const k = line[i % line.length]!;
    this.play('tone-low', { score: level, speed: k * 0.89, pan: r * 0.4 - 0.2, group: 'score' });
    if (dread > 0.38 && i % 2) this.play('tone-mid', { score: level * 0.4, speed: k * 0.89 * (dread > 0.7 ? 1.414 : 1), wait: 2 + 3 * r, pan: 0.5 - r, group: 'score' });
    if (dread > 0.68 && i % 3 === 0) this.play('tone-high', { score: level * 0.13, speed: k * 0.84, wait: 1.5 + 4 * r, group: 'score' });
    d.tone = t + (m.station ? 13 : 30 - 17 * dread) + 9 * r;
  }

  counts(): { voices: number; beds: number; sounds: number } { return { voices: this.voices.size, beds: this.beds.size, sounds: this.buffers.size }; }
  dispose(): void {
    for (const v of [...this.voices]) { try { v.src.stop(); } catch { /* not started */ } this.drop(v); }
    for (const b of this.beds.values()) { b.src.stop(); b.src.disconnect(); b.gain.disconnect(); }
    this.beds.clear();
    this.master.disconnect(this.out);
  }
}
const ramp01 = (x: number): number => Math.min(1, Math.max(0, x));
/** Seconds between two steps of a standing suit; its long and short beats are inside the sound. */
export const DEAD_STEP = 1.02;
export const SOUND_RATE = RATE;
