// The mixing desk. Works on a live context and, for measuring, on an offline one: nothing here reads a clock, `advance(now)`
// plans what sounds in the next moment.
import { NAMES, info, type Rendered, type SoundName } from './bank';
import { room, unit, white } from './dsp';
import { PIECES, type Note, type PieceName } from './score';

/** Where a sound goes. `near`: on the desk. `ui`: the same, but never silenced. `line`: telephone and radio. `hull`: through structure. `over`: straight out. */
export type Lane = 'near' | 'ui' | 'line' | 'hull' | 'over';
export interface Play { gain?: number; lane?: Lane; /** seconds from now */ wait?: number; take?: number; speed?: number; pan?: number; group?: string }
interface Voice { src: AudioBufferSourceNode; nodes: AudioNode[]; level: GainNode; start: number; group?: string | undefined }
interface Bed { gain: GainNode; src: AudioBufferSourceNode; level: number }
/** A piece while it plays: its own fader, where bar 0 lies on the clock, the next step to write. */
interface Turn { name: PieceName; bus: GainNode; send: GainNode; from: number; bar: number; notes: Note[]; next: number; until: number }

const AHEAD = 0.45, MUSIC = 1.62;
/** Balance of the instruments, over what the score asks. */
const TRIM: Partial<Record<SoundName, number>> = { 'm-pad': 0.62, 'm-padhi': 0.85, 'm-str': 1.1, 'm-bass': 0.8, 'm-arp': 2.1, 'm-arplo': 1.5, 'm-tine': 1.75, 'm-glass': 1.8, 'm-hat': 2.6, 'm-shaker': 2, 'm-rim': 1.6, 'm-pulse': 1.15, 'm-drive': 1.15, 'm-kick': 0.95 };
const BEDS: Partial<Record<SoundName, Lane>> = { fan: 'near', carrier: 'line', rumble: 'hull', tone: 'over' };

export class Engine {
  now = 0;
  /** Share of the trace that has run, 0..1: what `need` in the score is measured against. */
  heat = 0;
  private readonly buffers = new Map<SoundName, AudioBuffer[]>();
  private readonly lane = {} as Record<Lane, GainNode>;
  private readonly voices = new Set<Voice>();
  private readonly beds = new Map<SoundName, Bed>();
  private readonly master: GainNode;
  private readonly hushed: GainNode;
  private readonly music: GainNode;
  private readonly musicIn: GainNode;
  private readonly echoIn: GainNode;
  private readonly top: BiquadFilterNode;
  private readonly dice = white(20931226);
  private readonly last = new Map<SoundName, number>();
  private readonly turns: Turn[] = [];
  /** Where each piece was when it was left: it goes on from there. */
  private readonly left = new Map<PieceName, number>();
  private playing: Turn | null = null;
  private wanted: PieceName | null = null;
  private quietUntil = 0;

  constructor(readonly ctx: BaseAudioContext, destination: AudioNode = ctx.destination) {
    // Always two channels: a filter that goes from one to two when a sound joins starts afresh, and that is a click.
    const pair = <T extends AudioNode>(n: T): T => { n.channelCount = 2; n.channelCountMode = 'explicit'; return n; };
    const gain = (v: number, to: AudioNode): GainNode => { const g = pair(ctx.createGain()); g.gain.value = v; g.connect(to); return g; };
    const filter = (type: BiquadFilterType, hz: number, q: number, to: AudioNode, boost = 0): BiquadFilterNode => { const f = pair(ctx.createBiquadFilter()); f.type = type; f.frequency.value = hz; f.Q.value = q; f.gain.value = boost; f.connect(to); return f; };
    const echo = (o: Parameters<typeof room>[1], seed: number, level: number, to: AudioNode): AudioNode => {
      const c = ctx.createConvolver(), l = room(ctx.sampleRate, o, seed), r = room(ctx.sampleRate, o, seed + 40), b = ctx.createBuffer(2, l.length, ctx.sampleRate);
      b.copyToChannel(l as Float32Array<ArrayBuffer>, 0); b.copyToChannel(r as Float32Array<ArrayBuffer>, 1);
      c.normalize = false; c.buffer = b; c.connect(gain(level, to)); return c;
    };
    this.master = gain(1, destination);
    // A curve that is straight up to 0.6 and cannot pass 0.9, behind a slow hand on the fader.
    const curve = ctx.createWaveShaper(), n = 4097, shape = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x); shape[i] = Math.sign(x) * (a < 0.6 ? a : 0.6 + 0.3 * Math.tanh((a - 0.6) / 0.3)); }
    curve.curve = shape; curve.connect(this.master);
    const limit = pair(ctx.createDynamicsCompressor());
    limit.threshold.value = -9; limit.knee.value = 6; limit.ratio.value = 6; limit.attack.value = 0.004; limit.release.value = 0.2;
    limit.connect(curve);
    const bus = gain(0.72, limit); // the compressor adds about 3 dB of its own
    this.hushed = gain(1, bus);

    const small = echo({ size: 2.2, seconds: 0.32, bright: 3800, modes: [82, 131] }, 811, 0.3, this.hushed);
    this.lane.near = gain(1, this.hushed); this.lane.near.connect(small);
    this.lane.ui = gain(1, bus); this.lane.ui.connect(small);
    this.lane.over = gain(1, bus);
    const line = filter('peaking', 1500, 0.8, this.hushed, 2); line.connect(small);
    this.lane.line = gain(1, line);
    this.lane.hull = gain(1, filter('lowpass', 900, 0.6, filter('peaking', 92, 1, this.hushed, 3)));

    this.music = gain(1, this.hushed);
    const tone = filter('highpass', 30, 0.7, filter('peaking', 235, 0.8, filter('highshelf', 6000, 0.7, this.music, -1.5), -3));
    this.top = filter('lowpass', 9000, 0.5, tone);
    this.musicIn = gain(MUSIC, this.top);
    // Tape echo, three steps long, and a hall behind it.
    const hall = echo({ size: 19, seconds: 3.6, bright: 2600, modes: [] }, 831, 0.34, tone);
    this.musicIn.connect(gain(0.5, filter('highpass', 190, 0.7, hall)));
    const delay = pair(ctx.createDelay(2)), back = gain(0.42, delay), dark = filter('lowpass', 2100, 0.5, filter('highpass', 260, 0.7, back));
    delay.delayTime.value = 0.5625; delay.connect(dark); delay.connect(gain(0.62, tone)); delay.connect(gain(0.4, hall));
    this.echoIn = gain(1, delay);
    const sway = ctx.createOscillator(), depth = ctx.createGain(); sway.frequency.value = 0.31; depth.gain.value = 0.0011; sway.connect(depth); depth.connect(delay.delayTime); sway.start();
  }

  put(r: Rendered): void {
    const m = info(r.name), make = (parts: Float32Array[]): AudioBuffer => { const b = this.ctx.createBuffer(parts.length, parts[0]!.length, r.rate); parts.forEach((p, i) => b.copyToChannel(p as Float32Array<ArrayBuffer>, i)); return b; };
    this.buffers.set(r.name, m.wide ? [make(r.takes)] : r.takes.map((t) => make([t])));
    if (BEDS[r.name]) this.addBed(r.name, this.buffers.get(r.name)![0]!);
  }
  /** The music waits for all its instruments. */
  get complete(): boolean { return this.buffers.size >= NAMES.length; }

  private addBed(name: SoundName, buffer: AudioBuffer): void {
    const gain = this.ctx.createGain(), src = this.ctx.createBufferSource();
    gain.gain.value = 0; src.buffer = buffer; src.loop = true; src.connect(gain); gain.connect(this.lane[BEDS[name]!]);
    src.start(this.now, unit(this.dice) * buffer.duration * 0.5);
    this.beds.set(name, { gain, src, level: 0 });
  }
  /** Fades a bed; tau is the time to come two thirds of the way. */
  bed(name: SoundName, level: number, tau: number): void {
    const b = this.beds.get(name);
    if (!b || Math.abs(b.level - level) < 0.0005) return;
    b.level = level; b.gain.gain.cancelScheduledValues(this.now); b.gain.gain.setTargetAtTime(level, this.now, tau);
  }

  play(name: SoundName, o: Play = {}): void {
    const all = this.buffers.get(name);
    if (!all || this.voices.size > 90) return;
    let take = o.take ?? Math.floor(unit(this.dice) * all.length * 0.9999);
    if (o.take === undefined && all.length > 1 && this.last.get(name) === take) take = (take + 1) % all.length;
    this.last.set(name, take);
    const src = this.ctx.createBufferSource(), level = this.ctx.createGain(), start = this.now + 0.004 + (o.wait ?? 0), nodes: AudioNode[] = [level];
    src.buffer = all[take % all.length]!; src.playbackRate.value = o.speed ?? 1; level.gain.value = o.gain ?? 1; src.connect(level);
    let end: AudioNode = level;
    if (o.pan) { const p = this.ctx.createStereoPanner(); p.pan.value = o.pan; level.connect(p); nodes.push(p); end = p; }
    end.connect(this.lane[o.lane ?? 'near']);
    this.keep({ src, nodes, level, start, group: o.group });
    src.start(start);
  }
  private keep(v: Voice): void { this.voices.add(v); v.src.onended = () => this.drop(v); }
  private drop(v: Voice): void { v.src.onended = null; v.src.disconnect(); for (const n of v.nodes) n.disconnect(); this.voices.delete(v); }
  /** Stops a group: what has not begun is dropped, what sounds fades. */
  stop(group: string, fade = 0.08): void {
    for (const v of this.voices) {
      if (v.group !== group) continue;
      if (v.start > this.now + 0.02) { v.src.onended = null; try { v.src.stop(); } catch { /* not started */ } this.drop(v); }
      else { v.level.gain.setTargetAtTime(0, this.now, fade / 3); v.src.stop(this.now + fade * 2); v.group = undefined; }
    }
  }
  /** Nothing at all for `hold` seconds, not even the fan; then the room comes back. The music starts again on its own first bar. */
  hush(hold: number, back: number, wait = 0): void {
    const g = this.hushed.gain, t = this.now + wait;
    g.cancelScheduledValues(this.now); g.setTargetAtTime(0, t, 0.02); g.setTargetAtTime(1, t + hold, back / 3);
    this.quietUntil = t + hold + 0.4;
    this.leaveNow(t, 0.05);
  }
  setVolume(all: number, music: number): void {
    const v = (x: number): number => Math.min(1, Math.max(0, x)) ** 1.6;
    for (const [g, x] of [[this.master, all], [this.music, music]] as const) { g.gain.cancelScheduledValues(this.now); g.gain.setTargetAtTime(v(x), this.now, 0.03); }
  }

  // ---------------------------------------------------------------- music

  /** Where a piece begins when it is next asked for. */
  cue(name: PieceName, bar: number): void { this.left.set(name, bar); }
  score(name: PieceName | null): void { this.wanted = name; }
  get piece(): PieceName | null { return this.playing?.name ?? null; }
  private leaveNow(at: number, tau: number): void {
    const p = this.playing; if (!p) return;
    p.until = at; p.bus.gain.setTargetAtTime(0, at, tau); p.send.gain.setTargetAtTime(0, at, tau);
    const x = PIECES[p.name]; this.left.set(p.name, x.once ? 0 : Math.floor(Math.max(0, at - p.from) / (x.step * 16)));
    this.playing = null;
    for (const v of this.voices) if (v.group === `music-${p.name}` && v.start >= at) { v.src.onended = null; try { v.src.stop(); } catch { /* not started */ } this.drop(v); }
  }
  private turn(): void {
    const p = this.playing, w = this.wanted;
    if ((p?.name ?? null) === w || this.now < this.quietUntil || !this.complete) return;
    let at = this.now + 0.1;
    if (p) {
      // On the next bar, or half way through one when it is urgent.
      const x = PIECES[p.name], grid = x.step * (w === 'trace' || w === 'fall' ? 8 : 16);
      at = p.from + Math.ceil((this.now + 0.06 - p.from) / grid) * grid;
      if (at > this.now + AHEAD) return; // not yet: decide just before it
      this.leaveNow(at, w === null ? 1.2 : w === 'trace' ? 0.25 : 0.8);
    }
    if (!w) return;
    const x = PIECES[w], bus = this.ctx.createGain(), send = this.ctx.createGain(), were = Math.floor((this.left.get(w) ?? 0) / 8) * 8 % x.bars;
    bus.gain.value = 1; send.gain.value = 1; bus.connect(this.musicIn); send.connect(this.echoIn);
    this.playing = { name: w, bus, send, from: at - were * x.step * 16, bar: were, notes: x.bar(were).sort((a, b) => a.at - b.at), next: 0, until: Infinity };
    this.turns.push(this.playing);
  }
  private write(p: Turn): void {
    const x = PIECES[p.name], long = x.step * 16;
    for (;;) {
      const start = p.from + p.bar * long;
      while (p.next < p.notes.length) {
        const n = p.notes[p.next]!, at = start + n.at * x.step;
        if (at >= p.until || at > this.now + AHEAD) return;
        p.next++;
        if (at > this.now - 0.05) this.note(p, n, Math.max(at, this.now), x.step);
      }
      if (start + long > this.now + AHEAD || start + long >= p.until) return;
      p.bar++; p.next = 0;
      p.notes = x.once && p.bar >= x.bars ? [] : x.bar(p.bar % x.bars).sort((a, b) => a.at - b.at);
      if (x.once && p.bar > x.bars) return;
    }
  }
  private note(p: Turn, n: Note, at: number, step: number): void {
    const need = n.need ?? 0, all = this.buffers.get(n.i);
    if (!all || this.voices.size > 90 || need > this.heat + 0.05) return;
    // A layer comes in over a tenth of the trace, not at once.
    const v = n.v * (TRIM[n.i] ?? 1) * (need ? Math.min(1, Math.max(0.15, (this.heat + 0.05 - need) / 0.12)) : 1);
    const m = info(n.i), src = this.ctx.createBufferSource(), level = this.ctx.createGain(), pan = this.ctx.createStereoPanner(), nodes: AudioNode[] = [level, pan];
    src.buffer = all[Math.floor(unit(this.dice) * all.length * 0.9999)]!;
    if (m.root) src.playbackRate.value = 2 ** ((n.n - m.root) / 12);
    pan.pan.value = n.pan ?? 0; src.connect(level); level.connect(pan); pan.connect(p.bus);
    if (n.echo) { const e = this.ctx.createGain(); e.gain.value = n.echo; pan.connect(e); e.connect(p.send); nodes.push(e); }
    if (m.loops) {
      const len = (n.len ?? 16) * step, up = Math.min(1.5, len * 0.3), g = level.gain;
      src.loop = true; g.value = 0; g.setValueAtTime(0, at); g.linearRampToValueAtTime(v, at + up); g.setTargetAtTime(v * 0.8, at + up, len * 0.4); g.setTargetAtTime(0, at + len, 0.7);
      src.start(at, unit(this.dice) * src.buffer.duration * 0.9); src.stop(at + len + 4.5);
    } else { level.gain.value = v; src.start(at); }
    this.keep({ src, nodes, level, start: at, group: `music-${p.name}` });
  }

  advance(now: number): void {
    this.now = Math.max(now, this.now);
    this.turn();
    for (const p of [...this.turns]) {
      this.write(p);
      if (this.now > p.until + 8) { p.bus.disconnect(); p.send.disconnect(); this.turns.splice(this.turns.indexOf(p), 1); }
    }
  }
  counts(): { voices: number; beds: number; sounds: number; piece: PieceName | null; bar: number } { return { voices: this.voices.size, beds: this.beds.size, sounds: this.buffers.size, piece: this.piece, bar: this.playing?.bar ?? 0 }; }
  dispose(): void { for (const v of [...this.voices]) { try { v.src.stop(); } catch { /* not started */ } this.drop(v); } for (const b of this.beds.values()) b.src.stop(); this.master.disconnect(); }
}
