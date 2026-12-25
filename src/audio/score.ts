import type { Band } from './instruments';
import type { Mixer } from './mixer';
import { songFor, type Bar, type SceneName, type Song } from './theory';

// What the band plays. The score is a function of the sixteenth it is asked for, so a battle can hand it the sim's own beat
// and the music freezes, resumes and rewinds with the world.

/** What the fight looks like to a musician. */
export interface Mood {
  threat: number;                  // arrows and missiles on you
  gateLit: boolean;
  /** Beats from a given song beat to the next wave of heat (entry only). */
  heatIn: ((beat: number) => number) | null;
}

/** Scenes that keep their own time. The rest follow the sim. */
export const TEMPO: Partial<Record<SceneName, number>> = { title: 74, map: 98, dead: 122, home: 90 };

/** `x` root, `o` octave, `f` fifth, `.` rest: one character per sixteenth. */
const BASS_LINES: readonly string[] = [
  'x.xox.xox.xox.xo',               // TIDEWATER: a horse on wet sand
  'x..xx.x.x..xx.fo',               // CINDER REACH: limping, hot
  'x.....x.x...o.f.',               // THE LONG COLD: more gap than note
  'x.xxo.x.x.xxo.xf',
];
const TOMS_OF_CINDER = [0.9, 0, 0, 0.6, 0, 0, 0.8, 0, 0, 0.5, 0, 0.7, 0, 0.6, 0, 0.4];
/** Six notes against sixteen: the arpeggio starts each bar from a different side, like something in orbit. */
const ORBIT = [0, 1, 2, 3, 2, 1] as const;

export class Score {
  private scene: SceneName = 'title';
  private region = 0;
  private song: Song = songFor('title', 0);

  constructor(private readonly band: Band, private readonly mixer: Mixer) {}

  enter(scene: SceneName, region: number, at: number, beatSeconds: number): void {
    this.scene = scene;
    this.region = region;
    this.song = songFor(scene, region);
    this.mixer.setEcho(beatSeconds * 0.75, at);
    this.mixer.setBalance(BALANCE[scene], at);
    const [level, tone] = PAD[scene];
    this.band.pad.shape(level, tone, at, 0.4);
    this.holdChord(0, at);
  }

  get tonic(): number { return this.song.tonic; }
  bar(step: number): Bar {
    const bars = this.song.bars;
    const slow = this.scene === 'title' ? 32 : 16;
    return bars[Math.floor(step / slow) % bars.length]!;
  }

  /** Put the pad on the chord of a step without playing it: what you hear while time stands still. */
  holdChord(step: number, at: number): void {
    const bar = this.bar(step);
    this.band.pad.chord(bar.chord.map((n) => this.song.tonic + n - (this.scene === 'boss' ? 12 : 0)), at, this.scene === 'title' || this.scene === 'home' ? 0.5 : 0.12);
  }

  /** Two quick notes and the long one: the arrival at a battle, before time stops for the first time. */
  sting(at: number, beat: number): void {
    const { band } = this, t = this.tonic, tune = this.song.bars[0]!.tune;
    const step = beat / 4;
    band.hit('crash', at, 0.5, { to: band.room });
    band.hit('slam', at, 0.8);
    for (const n of tune.slice(0, 4)) {
      band.sing(at + n.at * step, t + n.n + 12, n.len * step * 0.9, 0.8);
      band.horn(at + n.at * step, t + n.n, n.len * step * 0.9, 0.7);
      if (this.scene !== 'boss') band.bell(at + n.at * step, t + n.n + 24, 0.4, 0.3);
    }
    band.bass(at, t - 24, beat * 2, 1);
  }

  play(step: number, at: number, beat: number, mood: Mood): void {
    const s = step % 16;
    if (s === 0) this.holdChord(step, at);
    const six = beat / 4;
    switch (this.scene) {
      case 'title': return this.title(step, at, six);
      case 'map': return this.map(step, s, at, six);
      case 'battle': return this.battle(step, s, at, six, mood);
      case 'boss': return this.boss(step, s, at, six, mood);
      case 'entry': return this.entry(step, s, at, six, mood);
      case 'dead': return this.muzak(step, s, at, six);
      case 'home': return this.home(step, s, at, six);
    }
  }

  // ------------------------------------------------------------ menus

  private title(step: number, at: number, six: number): void {
    const { band } = this, t = this.tonic, bar = this.bar(step), s = step % 32;
    if (s === 0) band.low(at, t - 24 + bar.bass, six * 26, 0.8);
    const note = bar.tune.find((n) => n.at === s);
    if (note) {
      band.bell(at, t + 12 + note.n, 0.62, -0.15, 1.7);
      band.piano(at, t + note.n, 0.4, 0.15);
    }
    // Far stars answering in the empty second bar, never twice in the same place.
    if (s >= 18 && s % 4 === 2 && (step * 7) % 12 < 6) band.bell(at, t + 24 + bar.chord[(step >> 2) % 4]!, 0.16, s % 8 === 2 ? -0.7 : 0.7, 1.2);
  }

  private map(step: number, s: number, at: number, six: number): void {
    const { band } = this, t = this.tonic, bar = this.bar(step), half = (step >> 4) % 2;
    if (s === 0 || s === 8) { band.hit('kick', at, 0.5); this.mixer.pump(at, 0.35); }
    if (s % 2 === 0) band.bass(at, t - 24 + bar.bass + (s === 14 ? 7 : 0), six * 1.2, s % 8 === 0 ? 0.62 : 0.4, 0.35);
    if (s % 4 === 2) band.hit('shaker', at, 0.35, { pan: 0.3 });
    if (s === 12) band.hit('rim', at, 0.3, { pan: -0.3, to: band.room });
    band.pluck(at, t + 12 + bar.chord[ORBIT[step % 6]!]!, s % 4 === 0 ? 0.34 : 0.22, (step % 32) / 32);
    // The tune in pieces: a question in one bar, the end of the answer in the next. The rest is out there.
    const note = bar.tune.find((n) => n.at === s);
    if (note && (half === 0 ? s < 8 : s >= 8)) {
      band.marimba(at, t + 12 + note.n, 0.6, half ? 0.25 : -0.25);
      if (note.len > 4) band.bell(at, t + 12 + note.n, 0.3);
    }
  }

  private muzak(step: number, s: number, at: number, six: number): void {
    const { band } = this, t = this.tonic, bar = this.bar(step), to = band.speaker;
    if (s === 0 || s === 6 || s === 8 || s === 14) band.low(at, t - 24 + bar.bass + (s === 6 || s === 8 ? 7 : 0), six * (s % 8 === 0 ? 5 : 1.6), 0.85, to);
    // The bossa clave, spread over two bars. It is relentlessly pleasant.
    const clave = step % 32;
    if ([0, 6, 12, 20, 26].includes(clave)) band.hit('rim', at, 0.5, { to });
    if (s % 2 === 0) band.hit('shaker', at, s % 4 === 2 ? 0.42 : 0.26, { to });
    if (s === 0 || s === 8) band.hit('kick', at, 0.22, { to });
    if ([3, 6, 10, 13].includes(s)) for (const n of bar.chord) band.piano(at, t + n, 0.17, 0, to);
    const note = bar.tune.find((n) => n.at === s);
    if (note) band.vibes(at, t + 12 + note.n, 0.62, to);
  }

  private home(step: number, s: number, at: number, six: number): void {
    const { band } = this, t = this.tonic, bar = this.bar(step), pass = Math.floor(step / 128), full = pass > 0 || step >= 64;
    if (s === 0) {
      band.low(at, t - 24 + bar.bass, six * 14, 0.9);
      if (full) for (const n of bar.chord.slice(1)) band.horn(at, t + n, six * 14, 0.3);
    }
    if (s % 4 === 0 || s === 6 || s === 14) band.piano(at, t + bar.chord[(step >> 1) % 4]!, 0.32, -0.3);
    if (s % 4 === 2) band.piano(at, t + 12 + bar.chord[(step >> 2) % 4]!, 0.2, 0.3);
    const note = bar.tune.find((n) => n.at === s);
    if (note) {
      const len = note.len * six;
      band.piano(at, t + 12 + note.n, 0.6);
      band.bell(at, t + 12 + note.n, 0.5, 0, 1.5);
      if (full) { band.sing(at, t + 12 + note.n, len * 0.95, 0.72); band.horn(at, t + note.n, len * 0.95, 0.55); }
    }
    if (!full) return;
    if (s === 0 || s === 8 || s === 11) { band.hit('kick', at, s === 0 ? 0.75 : 0.5); this.mixer.pump(at, 0.3); }
    if (s === 4 || s === 12) band.hit('snare', at, 0.4, { to: band.room });
    if (s % 2 === 0) band.hit('hat', at, s % 4 === 2 ? 0.34 : 0.2, { pan: 0.25 });
    if (step % 64 === 0) band.hit('crash', at, 0.4, { to: band.room });
    if (step % 64 >= 60) band.hit('tom', at, 0.5, { rate: 1.5 - (s - 12) * 0.18, pan: (s - 13.5) * 0.3, to: band.room });
  }

  // ------------------------------------------------------------ the fight

  private battle(step: number, s: number, at: number, six: number, mood: Mood): void {
    const { band, region } = this, t = this.tonic, bar = this.bar(step), barNo = step >> 4, chorus = (barNo >> 2) % 2 === 1;
    // One kick on every sim beat: whatever fires on the beat fires on the kick.
    if (s % 4 === 0) { band.hit('kick', at, 0.95); this.mixer.pump(at, 0.62); }
    if (region === 2 && s === 14) band.hit('kick', at, 0.5);
    if (s === 4 || s === 12) { band.hit('snare', at, 0.62, { to: band.room }); if (chorus) band.hit('clap', at, 0.4); }
    if (step % 64 === 0) band.hit('crash', at, 0.55, { to: band.room });
    if (s % 4 === 2) band.hit(region === 1 ? 'shaker' : 'openHat', at, region === 1 ? 0.7 : 0.4, { pan: 0.2 });
    if (mood.threat >= 2 || chorus) band.hit('hat', at, s % 2 ? 0.16 : 0.28, { pan: -0.25 });
    if (region === 1 && TOMS_OF_CINDER[s]) band.hit('tom', at, TOMS_OF_CINDER[s]! * 0.42, { rate: s % 6 === 0 ? 0.8 : 1.12, pan: s % 6 === 0 ? -0.35 : 0.35, to: band.room });
    if (step % 64 >= 60) band.hit('tom', at, 0.6, { rate: 1.6 - (s - 12) * 0.2, pan: (s - 13.5) * 0.35, to: band.room });

    this.bassLine(BASS_LINES[region]!, s, at, six, t - 24 + bar.bass, 0.85);

    const orbit = t + 12 + bar.chord[ORBIT[step % 6]!]! + (step % 12 >= 6 ? 12 : 0);
    const loud = s % 3 === 0 ? 0.62 : 0.42;
    if (region === 2) { if (step % 2 === 0 || mood.threat > 1) band.bell(at, orbit + 12, loud * 0.42, Math.sin(step / 16 * Math.PI) * 0.7, 0.45); }
    else band.pluck(at, orbit, loud, (step % 16) / 16);

    const note = bar.tune.find((n) => n.at === s);
    if (note) {
      const len = note.len * six * 0.92, from = s === 0 ? undefined : t + 12 + bar.tune[bar.tune.indexOf(note) - 1]!.n;
      band.sing(at, t + 12 + note.n, len, chorus ? 0.9 : 0.66, from);
      if (chorus) band.horn(at, t + note.n, len, 0.62);
      if (region === 2) band.bell(at, t + 24 + note.n, 0.34, 0.3);
    }
    if (chorus && s === 0) for (const n of bar.chord.slice(1)) band.horn(at, t + n, six * 3, 0.42);
    this.gateCall(step, at, mood);
  }

  private boss(step: number, s: number, at: number, six: number, mood: Mood): void {
    const { band } = this, t = this.tonic, bar = this.bar(step), barNo = step >> 4;
    if (s === 0 || s === 10 || (barNo % 2 === 1 && s === 6)) { band.hit('kick', at, 1); this.mixer.pump(at, 0.7); }
    else if (s % 4 === 0) { band.hit('tom', at, 0.62, { rate: 0.62, to: band.room }); this.mixer.pump(at, 0.4); }
    if (s === 8) { band.hit('snare', at, 0.95, { rate: 0.84, to: band.room }); band.hit('clap', at, 0.5, { to: band.room }); }
    if (s % 2 === 0) band.hit('hat', at, s % 4 === 2 ? 0.34 : 0.18, { rate: 0.8, pan: 0.2 });
    if (step % 64 >= 58) band.hit('tom', at, 0.4 + (s - 10) * 0.09, { rate: 1.25 - (s - 10) * 0.1, pan: (s - 12.5) * 0.25, to: band.room });
    if (step % 64 === 0) band.hit('crash', at, 0.6, { rate: 0.8, to: band.room });

    // The half step: the bass keeps leaning up onto the flat second and being pulled back.
    const root = t - 24 + bar.bass;
    if (s === 0) band.growl(at, root, six * 5, 1);
    if (s === 6) band.growl(at, root, six * 2, 0.8);
    if (s === 8) band.growl(at, root + 1, six * 3, 0.9);
    if (s === 12) band.growl(at, root, six * 2, 0.8);
    if (s === 14) band.growl(at, root - (barNo % 2 ? 2 : 1), six * 1.8, 0.8);

    const teeth = [0, 1, 0, 7, 0, 1, 3, 1][step % 8]!;
    band.pluck(at, t + bar.bass + teeth, s % 4 === 0 ? 0.42 : 0.26, (step % 16) / 16);
    if (s === 0) for (const n of [-24, -17, -12]) band.horn(at, t + bar.bass + n + 12, six * 7, 0.6);

    const note = bar.tune.find((n) => n.at === s);
    if (note) {
      band.horn(at, t + note.n, note.len * six * 0.95, 1.2);
      band.sing(at, t + 12 + note.n, note.len * six * 0.9, barNo % 4 >= 2 || mood.threat > 2 ? 0.72 : 0.4);
    }
    this.gateCall(step, at, mood);
  }

  private entry(step: number, s: number, at: number, six: number, mood: Mood): void {
    const { band } = this, t = this.tonic, bar = this.bar(step), barNo = step >> 4;
    const heat = Math.min(1, step / 112);                 // the battle's own fuse: full by the seventh bar
    if (s % 4 === 0) { band.hit('kick', at, 0.7 + 0.3 * heat); this.mixer.pump(at, 0.5); }
    // More drummers join every bar.
    const dense = s % 8 === 0 || (s % 4 === 0) || (s % 8 === 6) || (s % 2 === 0 && heat > 0.3) || heat > 0.65;
    if (dense) band.hit('tom', at, (s % 4 === 0 ? 0.85 : 0.5) * (0.5 + 0.5 * heat), { rate: [0.7, 1, 0.85, 1.2][(s + barNo) % 4]! + heat * 0.15, pan: ((s * 5) % 7 - 3) * 0.2, to: band.room });
    if (barNo > 1 && (s === 4 || s === 12)) band.hit('snare', at, 0.5 + 0.3 * heat, { to: band.room });
    this.bassLine('x.xxx.xxx.xxx.xx', s, at, six, t - 24, 0.6 + 0.3 * heat);
    band.pluck(at, t + 12 + bar.chord[ORBIT[step % 6]!]! + (step % 12 >= 6 ? 12 : 0), 0.35 + 0.35 * heat, (step % 16) / 16);
    if (s === 0) {
      band.pad.shape(PAD.entry[0] * (0.8 + 0.5 * heat), 900 + 2600 * heat, at, 0.5);
      for (const n of bar.chord.slice(0, 3)) band.horn(at, t + n, six * 15, 0.36 + 0.3 * heat);
      if (barNo % 2 === 0) band.hit('crash', at, 0.4 + 0.2 * heat, { to: band.room });
    }
    const note = bar.tune.find((n) => n.at === s);
    if (note) band.sing(at, t + 12 + note.n, note.len * six * 0.9, 0.6 + 0.25 * heat);
    // The last beat before each wave of heat is one long roll.
    const left = mood.heatIn?.(step / 4) ?? Infinity;
    if (left > 0 && left <= 1) for (const half of [0, six / 2]) band.hit('snare', at + half, 0.3 + 0.5 * (1 - left), { rate: 1.1 });
  }

  private bassLine(line: string, s: number, at: number, six: number, root: number, vel: number): void {
    const c = line[s];
    if (!c || c === '.') return;
    this.band.bass(at, root + (c === 'o' ? 12 : c === 'f' ? 7 : 0), six * 0.9, vel * (s % 4 === 0 ? 1 : c === 'o' ? 0.72 : 0.85));
  }

  /** The open gate keeps calling: the first two notes of the tune, high up, every other bar. */
  private gateCall(step: number, at: number, mood: Mood): void {
    if (!mood.gateLit) return;
    const s = step % 16, bar = this.bar(step);
    if (s === 2 || s === 5) this.band.bell(at, this.tonic + 24 + bar.chord[s === 2 ? 1 : 3]!, 0.42, s === 2 ? 0.2 : 0.5, 1.4);
  }
}

/** Loudness of the whole band per scene: a thin title needs more help than a full battle. */
const BALANCE: Record<SceneName, number> = { title: 1.25, map: 1.6, battle: 1, boss: 0.95, entry: 0.85, dead: 0.95, home: 1.05 };

/** Pad level and brightness (Hz) per scene. */
const PAD: Record<SceneName, readonly [number, number]> = {
  title: [0.5, 1100], map: [0.34, 800], battle: [0.36, 1300], boss: [0.5, 750], entry: [0.46, 900], dead: [0.12, 900], home: [0.5, 1500],
};

