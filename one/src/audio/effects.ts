import { BEAT, FILES, HULLS } from '../sim/files';
import { findFile } from '../sim/step';
import type { Event, FileKind, State } from '../sim/types';
import type { Sound } from '../game/contracts';
import type { Band } from './instruments';
import type { Mixer, Strip } from './mixer';
import type { SampleBank, SampleName } from './samples';
import { burning } from './tension';
import { brightChord, hz, scaleStep, type SceneName } from './theory';

// One sound per thing that can happen. Everything is pitched into the music's key, except the update's own chime, which is
// a polite major triad in the most wrong key there is.

const MAX_VOICES = 24;
/** What survives when voices run out: small change goes first, what happened to you goes last. */
const enum Rank { Dust, Small, Normal, Big, You }

interface Voice { source: AudioBufferSourceNode; amp: GainNode; end: number; rank: Rank }
interface HitOptions { level?: number; rate?: number; pan?: number; rank?: Rank; to?: Strip }

/** When a dead ship's windows go out, in seconds: like fuses in a cellar, not like a drum fill. */
const DARK = [0.08, 0.27, 0.36, 0.62, 0.99] as const;

const SOFTWARE = (kind: FileKind): boolean => FILES[kind].cls !== 'part';

type UiName = Parameters<Sound['ui']>[0];
/** One recording and its level. `note` and `clang` are made of several: see `ui`. */
const UI: Record<Exclude<UiName, 'note' | 'clang'>, readonly [SampleName, number]> = {
  hover: ['uiHover', 0.5], pick: ['uiPick', 0.85], drop: ['uiDrop', 0.9], refuse: ['uiRefuse', 0.6], click: ['uiClick', 1.1],
  open: ['uiOpen', 0.8], patch: ['uiPatch', 0.9], snap: ['uiSnap', 0.95], count: ['uiCount', 0.8], type: ['uiType', 0.65],
};

export class Effects {
  private readonly near: Strip;    // tight and dry
  private readonly far: Strip;     // with the hall behind it
  private readonly clear: Strip;   // never under water
  private readonly voices: Voice[] = [];
  /** Where each body was last seen, so a ship that no longer exists still explodes in the right place. */
  private readonly lastX = new Map<number, number>();
  private readonly recent = new Map<string, { at: number; count: number }>();
  private scene: SceneName = 'title';
  private region = 0;
  private tonic = 62;
  private digBeat = 0;
  private digStep = 0;
  private typed = 0;
  private din = { level: 0, at: 0 };
  /** Lit bombs by file, and how much of the fuse their last tick left. */
  private readonly fuses = new Map<number, number>();

  constructor(private readonly ctx: BaseAudioContext, private readonly mixer: Mixer, private readonly bank: SampleBank, private readonly band: Band) {
    this.near = mixer.strip('fx', { level: 1, send: 0.12 });
    this.far = mixer.strip('fx', { level: 1, send: 0.42 });
    this.clear = mixer.strip('clear', { level: 0.9, send: 0.1 });
  }

  enter(scene: SceneName, region: number, tonic: number): void {
    this.scene = scene;
    this.region = region;
    this.tonic = tonic;
    this.lastX.clear();
    this.fuses.clear();
    this.digBeat = 0;
  }

  // ------------------------------------------------------------ playing one sound

  private hit(name: SampleName, at: number, o: HitOptions = {}): void {
    const rank = o.rank ?? Rank.Normal;
    if (!this.makeRoom(at, rank)) return;
    const rate = o.rate ?? 1, buffer = this.bank.get(name);
    const source = new AudioBufferSourceNode(this.ctx, { buffer, playbackRate: rate });
    const amp = new GainNode(this.ctx, { gain: this.settle(o.level ?? 1, at, rank) });
    const pan = new StereoPannerNode(this.ctx, { pan: o.pan ?? 0 });
    source.connect(amp).connect(pan).connect((o.to ?? this.near).input);
    source.start(at);
    source.onended = () => { source.disconnect(); amp.disconnect(); pan.disconnect(); };
    this.voices.push({ source, amp, end: at + buffer.duration / rate, rank });
  }

  /**
   * When every beat brings three bangs, none of them is loud. The ear gets used to a din, so the mix does too: each sound
   * is a little quieter for what has just been playing, except what happens to you. A lone shot after a silence is full size.
   */
  private settle(level: number, at: number, rank: Rank): number {
    this.din.level *= Math.exp(-Math.max(0, at - this.din.at) / 1.1);
    this.din.at = at;
    const heard = level / (1 + this.din.level * (rank === Rank.You ? 0.08 : 0.2));
    if (rank > Rank.Dust) this.din.level += level;
    return heard;
  }

  /** Steal the least important, oldest voice when the desk is full. False: everything playing matters more. */
  private makeRoom(at: number, rank: Rank): boolean {
    for (let i = this.voices.length - 1; i >= 0; i--) if (this.voices[i]!.end <= at) this.voices.splice(i, 1);
    if (this.voices.length < MAX_VOICES) return true;
    let victim = 0;
    this.voices.forEach((v, i) => { if (v.rank < this.voices[victim]!.rank) victim = i; });
    const v = this.voices[victim]!;
    if (v.rank > rank) return false;
    v.amp.gain.setTargetAtTime(0, at, 0.006);
    v.source.stop(at + 0.04);
    this.voices.splice(victim, 1);
    return true;
  }

  /**
   * Six explosions in one tick must read as a rolling chain, not as one clipped bang: each repeat of a kind comes a little
   * later and quieter, and past `max` it is not played at all.
   */
  private crowd(kind: string, at: number, max: number): { at: number; level: number } | null {
    const r = this.recent.get(kind);
    if (!r || at - r.at > 0.12) { this.recent.set(kind, { at, count: 1 }); return { at, level: 1 }; }
    const n = r.count++;
    return n >= max ? null : { at: at + n * 0.034, level: 1 / (1 + n * 0.55) };
  }

  /** A bent tone: the glue between the noises. */
  private tone(at: number, from: number, to: number, seconds: number, level: number, o: { type?: OscillatorType; pan?: number; panTo?: number; attack?: number; strip?: Strip; cut?: number } = {}): void {
    const osc = new OscillatorNode(this.ctx, { type: o.type ?? 'sine', frequency: from });
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + seconds);
    const amp = new GainNode(this.ctx, { gain: 0 });
    amp.gain.setValueAtTime(0, at);
    amp.gain.linearRampToValueAtTime(level, at + (o.attack ?? 0.004));
    amp.gain.setTargetAtTime(0, at + Math.max(o.attack ?? 0.004, seconds * 0.55), seconds * 0.16);
    const soft = new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: o.cut ?? 6000 });
    const pan = new StereoPannerNode(this.ctx, { pan: o.pan ?? 0 });
    if (o.panTo !== undefined) { pan.pan.setValueAtTime(o.pan ?? 0, at); pan.pan.linearRampToValueAtTime(o.panTo, at + seconds); }
    osc.connect(soft).connect(amp).connect(pan).connect((o.strip ?? this.near).input);
    osc.start(at);
    osc.stop(at + seconds * 1.7 + 0.03);
    osc.onended = () => { for (const n of [osc, soft, amp, pan]) n.disconnect(); };
  }

  private bodyX(state: State, id: number): number {
    return state.bodies.find((b) => b.id === id)?.x ?? this.lastX.get(id) ?? 0;
  }
  private pan(x: number): number { return Math.max(-0.8, Math.min(0.8, x / 19)); }

  // ------------------------------------------------------------ what happened

  /** Per-frame bookkeeping: positions, the clockwork of lit bombs, and one ratchet tick for every beat of digging. */
  frame(state: State, at: number): void {
    for (const b of state.bodies) this.lastX.set(b.id, b.x);
    const beat = Math.ceil((state.act?.dig ?? 0) / BEAT);
    if (beat !== this.digBeat) {
      if (beat > 0 && beat < this.digBeat) this.ratchet(at, state.act!.touching ?? 0, state);
      if (beat === 0) this.digStep = 0;
      this.digBeat = beat;
    }
    for (const b of state.bodies) for (const f of b.files) if (burning(b, f)) this.fuse(f.id, f.t, at, b.x);
    if (this.fuses.size) for (const id of this.fuses.keys()) this.douse(id, state, at);
  }

  /** Once a beat, a third higher each time, and four times as fast in the last one. */
  private fuse(file: number, left: number, at: number, x: number): void {
    const beats = left > BEAT ? Math.ceil(left / BEAT) : Math.ceil(left / BEAT * 4) / 4, before = this.fuses.get(file);
    if (beats === before) return;
    this.fuses.set(file, beats);
    if (before !== undefined && beats > before) return;    // time went backwards
    const last = beats < 1;
    this.hit('tick', at, { level: last ? 1.3 : 1.7, rate: 2 ** ((8 - 4 * beats) / 12), pan: this.pan(x), rank: Rank.Big });
  }

  /** A fuse that no longer burns either did its work, and the bang says so, or somebody was quick enough. */
  private douse(file: number, state: State, at: number): void {
    const held = findFile(state, file);
    if (held && burning(held.body, held.file)) return;
    this.fuses.delete(file);
    if (!held && state.act?.lifted?.id !== file) return;
    this.hit('uiOpen', at, { level: 0.8, rate: 0.6, pan: held ? this.pan(held.body.x) : 0 });
    this.tone(at, hz(this.tonic + 12), hz(this.tonic), 0.22, 0.2, { cut: 1500 });
  }

  private ratchet(at: number, body: number, state: State): void {
    const pan = this.pan(this.bodyX(state, body)), rate = 2 ** (scaleStep(this.scene, this.region, this.digStep++) / 12);
    this.hit('ratchet', at, { level: 1.45, rate, pan });
    this.hit('ratchet', at + 0.12, { level: 0.45, rate: rate * 0.94, pan, rank: Rank.Dust });
    this.hit('ratchet', at + 0.24, { level: 0.55, rate: rate * 0.97, pan, rank: Rank.Dust });
  }

  events(list: readonly Event[], state: State, at: number): void {
    let combosLeft = list.reduce((n, e) => n + (e.k === 'combo' ? 1 : 0), 0);
    for (const e of list) this.one(e, state, at, e.k === 'combo' ? state.combos.length - combosLeft-- : 0);
  }

  private one(e: Event, state: State, at: number, comboIndex: number): void {
    const { band, mixer, tonic: t } = this;
    const you = state.youBody;
    const panOf = (id: number): number => this.pan(this.bodyX(state, id));
    switch (e.k) {
      case 'dig':
        this.digStep = 0;
        this.ratchet(at, e.body, state);
        return;
      case 'lift': {
        const pan = panOf(e.from);
        if (SOFTWARE(e.kind)) {
          this.hit('plug', at, { level: 0.95, rate: 0.75, pan });
          this.tone(at, 260, 1040, 0.16, 0.32, { pan, type: 'triangle' });
          return;
        }
        // The tear starts at once; the cable parts when it cannot stretch any further.
        this.hit('tear', at, { level: 0.75, rate: 1.25 - FILES[e.kind].size * 0.1, pan });
        this.hit('snap', at + 0.15, { level: 0.85, rate: 1.2 - FILES[e.kind].size * 0.07, pan, to: this.far });
        return;
      }
      case 'mount': {
        const size = FILES[e.kind].size, mine = e.to === you, pan = panOf(e.to) * (mine ? 0.5 : 1);
        const note = t + [-12, -12, -17, -21, -24][size]!;
        const rate = hz(note) / 110;                      // the sample is an A2
        if (SOFTWARE(e.kind)) {
          this.hit('chunk', at, { level: 0.6, rate: rate * 1.5, pan, rank: Rank.Big });
          this.hit('plug', at + 0.03, { level: 0.55, pan });
        } else {
          this.hit('chunk', at, { level: mine ? 1.15 : 0.95, rate, pan, rank: Rank.Big });
          this.tone(at, hz(note + 12) * 1.02, hz(note + 12), 0.28, 0.2, { type: 'triangle', pan });
        }
        if (mine) mixer.duck(at, 0.25, 0.12);
        return;
      }
      case 'refused': this.hit('uiRefuse', at, { level: 0.5, rate: 0.8, pan: panOf(e.to) }); return;
      case 'aim': {
        if (e.target === null) return;
        const pan = panOf(e.body);
        if (e.by === 'you') {
          this.hit('uiSnap', at, { level: 0.9, rate: 0.7, pan });
          this.tone(at, hz(t + 7), hz(t + 12), 0.09, 0.32, { type: 'square', pan, cut: 2400 });
        } else if (e.target === you) {
          // Its attention: a half step pinch, up and straight at you.
          this.tone(at, hz(t + 12), hz(t + 13), 0.08, 0.3, { type: 'square', pan, cut: 1800 });
          this.tone(at + 0.09, hz(t + 13), hz(t + 13), 0.16, 0.36, { type: 'square', pan, cut: 1800 });
        }
        return;
      }
      case 'shot': {
        const c = this.crowd(e.rail ? 'rail' : 'shot', at, 4);
        if (!c) return;
        const pan = panOf(e.from);
        if (e.rail) {
          this.hit('rail', c.at, { level: 1.1 * c.level, pan: pan * 0.6, rank: Rank.Big, to: this.far });
          mixer.duck(c.at, 0.35, 0.2);
        } else this.hit('shot', c.at, { level: 0.85 * c.level, rate: e.from === you ? 0.92 : 1.08, pan, to: this.far });
        return;
      }
      case 'hit': {
        if (e.body === you) {
          const c = this.crowd('hit-you', at, 2);
          if (!c) return;
          this.hit('hull', c.at, { level: 1.35 * c.level, rank: Rank.You, to: this.far });
          this.tone(c.at, hz(t - 11), hz(t - 12), 0.4, 0.26 * c.level, { type: 'sawtooth', cut: 700 });
          mixer.duck(c.at, 0.72, 0.42);
          return;
        }
        const c = this.crowd('hit', at, 3);
        const hull = state.bodies.find((b) => b.id === e.body)?.hull;
        if (c) this.hit('clang', c.at, { level: 0.8 * c.level, rate: Math.min(1.8, 1.9 / (hull ? HULLS[hull].r : 1)), pan: panOf(e.body), to: this.far });
        return;
      }
      case 'burn': {
        const mine = e.body === you, c = this.crowd(mine ? 'burn-you' : 'burn', at, 3);
        if (c) this.hit('crackle', c.at + 0.02, { level: (mine ? 1.3 : 0.95) * c.level, rate: mine ? 0.85 : 1.1, pan: panOf(e.body), rank: mine ? Rank.Normal : Rank.Small });
        return;
      }
      case 'pop': {
        const pan = panOf(e.body);
        this.hit('glass', at, { level: e.body === you ? 1 : 0.75, rate: e.body === you ? 0.85 : 1, pan, to: this.far });
        this.tone(at, 1500, 180, 0.14, 0.4, { pan });
        return;
      }
      case 'bubble': {
        const pan = panOf(e.body);
        for (const [i, n] of [0, 7, 14].entries()) this.tone(at + i * 0.05, hz(t + n - 5), hz(t + n), 0.4, 0.21, { pan, attack: 0.09, strip: this.far });
        return;
      }
      case 'boom': {
        const c = this.crowd('boom', at, 4);
        if (!c) return;
        const pan = this.pan(e.x), later = c.at > at;
        this.hit('boom', c.at, { level: 1.15 * c.level, rate: later ? 0.82 + ((e.from * 7) % 5) * 0.09 : 1, pan: pan * 0.6, rank: Rank.Big, to: this.far });
        this.hit('debris', c.at + 0.05, { level: 0.5 * c.level, rate: 0.9 + ((e.from * 3) % 5) * 0.06, pan, rank: Rank.Small, to: this.far });
        if (!later) mixer.duck(c.at, 0.6, 0.35);
        return;
      }
      case 'shatter': {
        const pan = this.pan(e.x), c = this.crowd('shatter', at, 3);
        if (!c || e.hull === 'loose') return;
        if (!HULLS[e.hull].ship) { this.hit('debris', c.at, { level: 0.6 * c.level, rate: 1.25, pan, rank: Rank.Small }); return; }
        const weight = HULLS[e.hull].r / 2;               // 0.75 a needle .. 1.6 the server
        this.hit('groan', c.at, { level: 0.95 * c.level, rate: 1 / Math.sqrt(weight), pan, rank: Rank.Big, to: this.far });
        this.hit('boom', c.at + 0.03, { level: 0.9 * c.level, rate: 0.85 / Math.sqrt(weight), pan: pan * 0.6, rank: Rank.Big, to: this.far });
        this.hit('debris', c.at + 0.08, { level: 0.75 * c.level, rate: 0.8, pan, to: this.far });
        this.hit('glass', c.at + 0.12, { level: 0.5 * c.level, rate: 0.8, pan, rank: Rank.Small, to: this.far });
        mixer.duck(c.at, 0.6, 0.45);
        return;
      }
      case 'spawn': {
        const b = state.bodies.find((o) => o.id === e.body), pan = panOf(e.from ?? e.body);
        if (e.from !== null) { const c = this.crowd('launch', at, 3); if (c) this.hit('launch', c.at, { level: 0.5 * c.level, pan, to: this.far }); }
        else if (b?.hull === 'loose') { this.hit('whoosh', at, { level: 0.3, rate: 1.6, pan, rank: Rank.Small }); this.tone(at, hz(t + 7), hz(t), 0.3, 0.12, { pan, attack: 0.03 }); }
        return;
      }
      case 'freed': {
        const pan = panOf(e.body), up = brightChord(this.scene, this.region);
        up.forEach((n, i) => band.bell(at + i * 0.062, t + n, 0.27 + i * 0.03, pan * 0.5 + (i % 2 ? 0.25 : -0.25), 1.5, this.far));
        for (const n of up.slice(0, 3)) band.horn(at + 0.03, t + n - 12, 1.1, 0.26, this.far);
        // The crowd holds root, fifth and octave from an A3: carry it to this chord's root, whichever octave is nearer.
        const root = t + up[0]!, rate = hz(root) / 220, fold = rate > 1.42 ? 0.5 : 1;
        this.hit('crowd', at + 0.05, { level: 0.5 + Math.min(0.4, e.crew / 1100), rate: rate * fold, pan: pan * 0.4, rank: Rank.Big, to: this.far });
        mixer.duck(at, 0.45, 0.5);
        return;
      }
      case 'infected': this.chime(at, 1.1, panOf(e.body)); return;
      case 'trace': this.chime(at, 1.1, 0); this.hit('hull', at, { level: 0.7, rate: 1.2, rank: Rank.You }); mixer.duck(at, 0.8, 0.9); return;
      case 'eaten':
        for (const [i, f] of [420, 330, 250].entries()) this.tone(at + i * 0.085, f, f * 0.34, 0.075, 0.32, { type: 'square', cut: 1500 });
        this.hit('uiCount', at + 0.3, { level: 0.6, rate: 2 ** (6 / 12), to: this.clear });
        return;
      case 'steal': {
        const mine = e.from === you;
        if (e.scoop) {
          // Your own magnet: a short pull, then something small and bright snaps to the hull. Nobody lost anything.
          const pan = panOf(e.to) * 0.5;
          this.tone(at, hz(t - 5), hz(t + 19), 0.07, 0.3, { type: 'triangle', pan: panOf(e.from), panTo: pan, attack: 0.03 });
          this.hit('clink', at + 0.055, { level: 0.95, rate: hz(t + 31) / 1760, pan, rank: Rank.Big });
          return;
        }
        [0, 1, 2].forEach((i) => this.hit('ratchet', at + i * 0.045, { level: 0.6, rate: 1.2 + i * 0.25, pan: panOf(e.from) }));
        this.tone(at + 0.02, 190, 760, 0.24, 0.3, { type: 'sawtooth', cut: 1900, pan: panOf(e.from), panTo: panOf(e.to) });
        this.hit('snap', at + 0.05, { level: mine ? 0.9 : 0.6, pan: panOf(e.from) });
        if (mine) mixer.duck(at, 0.4, 0.3);
        return;
      }
      case 'forged': {
        const pan = panOf(e.body);
        [0, 1, 2].forEach((i) => this.tone(at + i * 0.07, 190 + i * 30, 170 + i * 30, 0.045, 0.46, { type: 'sawtooth', cut: 2600, pan }));
        this.hit('chunk', at + 0.22, { level: 0.7, rate: 2, pan, rank: Rank.Small });
        return;
      }
      case 'redirect': {
        const a = panOf(e.from), b = panOf(e.to);
        this.tone(at, 500, 1900, 0.09, 0.32, { type: 'triangle', pan: a, panTo: b });
        this.tone(at + 0.09, 1900, 380, 0.16, 0.36, { type: 'triangle', pan: b, strip: this.far });
        return;
      }
      case 'hop': {
        const a = panOf(e.from), b = panOf(e.to);
        this.hit('whoosh', at, { level: 1.25, rate: 0.95, pan: (a + b) / 2, rank: Rank.You, to: this.far });
        this.tone(at, hz(t + 24), hz(t), 0.55, 0.26, { type: 'triangle', pan: a, panTo: b, attack: 0.05, strip: this.far });
        this.tone(at, hz(t + 19), hz(t - 5), 0.55, 0.18, { type: 'triangle', pan: a, panTo: b, attack: 0.05, strip: this.far });
        mixer.duck(at, 0.5, 0.35);
        return;
      }
      case 'fall': {
        const pan = panOf(e.body);
        this.tone(at, 980, 90, 1.3, 0.13, { pan, attack: 0.06, strip: this.far });
        this.hit('crackle', at + 0.1, { level: 0.5, rate: 0.6, pan, rank: Rank.Small, to: this.far });
        this.hit('boom', at + 1.25, { level: 0.35, rate: 0.6, pan, rank: Rank.Small, to: this.far });
        return;
      }
      case 'flare': this.hit('fireWall', at, { level: 1.1, rank: Rank.You, to: this.far }); mixer.duck(at, 0.75, 0.6); return;
      case 'scorch': this.hit('fireWall', at, { level: 0.7, rate: 1.3, rank: Rank.Big, to: this.far }); mixer.duck(at, 0.45, 0.25); return;
      case 'gate': {
        const up = brightChord(this.scene, this.region);
        [...up, ...up.map((n) => n + 12).slice(0, 3)].forEach((n, i) => band.bell(at + i * 0.09, t + n, 0.3, Math.min(0.7, i * 0.1), 2, this.far));
        for (const n of up.slice(0, 4)) band.horn(at, t + n - 12, 1.9, 0.27, this.far);
        this.hit('crash', at, { level: 0.55, rank: Rank.Normal, to: this.far });
        mixer.duck(at, 0.4, 0.7);
        return;
      }
      case 'wave':
        for (const [i, n] of [0, 1].entries()) for (const o of [-24, -12]) band.horn(at + i * 0.3, t + n + o, i ? 0.7 : 0.24, 0.6, this.far);
        this.hit('whoosh', at, { level: 0.9, rate: 0.6, pan: 0.6, to: this.far });
        return;
      case 'combo': {
        // Several combos in one tick climb one after another, like the counter in a slot machine.
        const c = this.crowd('combo', at, 4), root = t + scaleStep(this.scene, this.region, comboIndex);
        if (!c) return;
        const when = at + (c.at - at) * 4;
        this.hit('uiPatch', when, { level: 0.7, rank: Rank.Big });
        this.hit('slam', when, { level: 0.8, rank: Rank.Big, to: this.far });
        for (const n of [-12, 0, 7, 12]) band.horn(when + 0.02, root + n, 0.34, 0.75, this.far);
        band.bell(when + 0.02, root + 24, 0.5, 0, 0.9, this.far);
        return;
      }
      case 'dead':
        this.hit('hull', at, { level: 1.3, rate: 0.6, rank: Rank.You, to: this.far });
        this.hit('debris', at + 0.1, { level: 0.7, rate: 0.7, to: this.far });
        // The power going out: the key note sliding down to nothing.
        for (const n of [0, 7]) this.tone(at + 0.05, hz(t + n), 22, 1.5, 0.24, { type: 'sawtooth', cut: 1100, strip: this.far });
        this.chime(at + 1.15, 0.8, 0);
        mixer.duck(at, 0.97, 2.5);
        return;
      case 'jumped': {
        const up = brightChord(this.scene, this.region);
        this.tone(at, hz(t - 12), hz(t + 24), 0.42, 0.4, { type: 'sawtooth', cut: 5000, attack: 0.3, strip: this.far });
        this.hit('whoosh', at + 0.12, { level: 1.3, rate: 1.1, rank: Rank.You, to: this.far });
        this.hit('slam', at + 0.42, { level: 1.2, rate: 0.8, rank: Rank.You, to: this.far });
        this.hit('crash', at + 0.42, { level: 0.8, rate: 0.8, rank: Rank.Big, to: this.far });
        for (const n of up) band.horn(at + 0.42, t + n - 12, 1.6, 0.32, this.far);
        mixer.duck(at, 0.8, 0.8);
        return;
      }
      case 'lit': {
        // Struck like a match; the ticks and the hiss follow the state (see `fuse`, and the spark in tension.ts).
        const pan = panOf(e.body);
        this.hit('crackle', at, { level: 0.9, rate: 1.9, pan, rank: Rank.Big });
        this.tone(at, hz(t), hz(t + 19), 0.13, 0.24, { type: 'sawtooth', cut: 3200, pan, attack: 0.02 });
        return;
      }
      case 'sleep': this.hit('windDown', at, { level: 0.95, rate: hz(t - 5) / 220, pan: panOf(e.body), rank: Rank.Big, to: this.far }); return;
      case 'lost': {
        const c = this.crowd('lost', at, 2), pan = this.pan(e.x);
        if (!c) return;
        // The windows go out one by one: five relays, nothing falling in pitch, nothing that asks for tears.
        DARK.forEach((s, i) => this.hit('uiClick', c.at + s, { level: (0.75 - i * 0.11) * c.level, rate: 0.55, pan, rank: Rank.Big, to: this.far }));
        this.hit('sigh', c.at + 0.5, { level: (0.95 + Math.min(0.35, e.crew / 1100)) * c.level, rate: hz(t - 12) / 110, pan: pan * 0.3, rank: Rank.You, to: this.far });
        mixer.duck(c.at, 0.7, 0.9);
        return;
      }
      default: {
        const never: never = e;
        throw new Error(`no sound for ${JSON.stringify(never)}`);
      }
    }
  }

  /** "Your update is ready." A tritone from home, dry and clear whatever else is happening, and its last note goes off. */
  private chime(at: number, level: number, pan: number): void {
    const t = this.tonic + 6, strip = this.clear;
    for (const [i, n] of [12, 16, 19, 24].entries()) {
      const when = at + [0, 0.11, 0.22, 0.44][i]!, last = i === 3, f = hz(t + n);
      this.tone(when, f, last ? f * 0.93 : f, last ? 0.95 : 0.3, 0.3 * level, { pan, strip });
      this.tone(when, f * 4, f * (last ? 3.7 : 4), 0.09, 0.07 * level, { pan, strip });
    }
  }

  ui(name: UiName, at: number): void {
    if (name === 'note') return this.note(at);
    if (name === 'clang') return this.bolt(at);
    const [sample, level] = UI[name];
    // Typing is hundreds of the same key: move the pitch a little so it sounds like a keyboard.
    const rate = name === 'type' ? 0.9 + ((this.typed++ * 5) % 7) * 0.035 : 1;
    this.hit(sample, at, { level, rate, rank: Rank.Small, to: this.clear });
  }

  /** 2.0 has something to say. In key, for once: two bright notes, the second leaning into its pitch, and a wink on top. */
  private note(at: number): void {
    const root = this.tonic + brightChord(this.scene, this.region)[0]! + 12, strip = this.clear;
    this.band.bell(at, root + 4, 0.3, -0.1, 0.35, strip);
    this.tone(at + 0.1, hz(root + 6), hz(root + 7), 0.1, 0.16, { strip });
    this.band.bell(at + 0.12, root + 7, 0.42, 0.1, 0.8, strip);
    this.band.bell(at + 0.24, root + 12, 0.13, 0.25, 0.7, strip);
  }

  /** A machine bolted onto your hull: the weight, the ring of it, two turns of a wrench. */
  private bolt(at: number): void {
    const to = this.clear, rate = hz(this.tonic - 21) / 110;
    this.hit('chunk', at, { level: 1.1, rate: rate * 2, rank: Rank.Big, to });
    this.hit('clang', at + 0.01, { level: 0.6, rate: hz(this.tonic - 5) / 233, rank: Rank.Normal, to });
    this.hit('ratchet', at + 0.17, { level: 0.6, rate: 0.8, rank: Rank.Small, to });
    this.hit('ratchet', at + 0.27, { level: 0.7, rate: 0.95, rank: Rank.Small, to });
  }

  /** An undo: the last second played backwards, more or less. */
  rewind(at: number): void {
    this.fuses.clear();
    this.tone(at, 160, 1500, 0.34, 0.3, { type: 'sawtooth', cut: 2600, attack: 0.22 });
    this.hit('whoosh', at, { level: 0.8, rate: 1.7, rank: Rank.Big });
    [0, 1, 2, 3, 4].forEach((i) => this.hit('ratchet', at + i * 0.055, { level: 0.35 + i * 0.07, rate: 1.7 - i * 0.12 }));
  }
}
