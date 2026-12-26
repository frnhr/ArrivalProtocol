import type { Band } from './instruments';
import type { Mixer } from './mixer';
import { dress, songFor, type Bar, type Note, type SceneName, type Song } from './theory';

// What the band plays. The score is a function of the sixteenth it is asked for, so a battle can hand it the sim's own beat
// and the music freezes, resumes and rewinds with the world.
//
// A battle lasts four or five bars, a map visit about as long, and a run has a dozen of each. So variety cannot wait for
// bar 9: every stretch of a song (a block, four bars as a rule) is put together from a few wheels of different sizes that
// all turn by one, and a new battle goes on where the last one stopped. 420 blocks pass before two are alike.

/** What the fight looks like to a musician. */
export interface Mood {
  threat: number;                  // arrows and missiles on you
  gateLit: boolean;
  heatAt: number;                  // the song beat of the next wave of heat (entry only), Infinity without one
}

/** Scenes that keep their own time. The rest follow the sim. */
export const TEMPO: Partial<Record<SceneName, number>> = { title: 74, map: 98, dead: 122, home: 90 };
/** These take up the journey where they left it. The others are ceremonies and begin at the beginning. */
const WANDERS: ReadonlySet<SceneName> = new Set(['map', 'battle', 'boss']);

/** `x` root, `o` octave, `f` fifth, `.` rest: one character per sixteenth. */
const BASS_LINES: readonly (readonly string[])[] = [
  ['x.xox.xox.xox.xo', 'x.x.xoxx.xoxx.fo', 'xox.f.xox.xof.o.'],    // TIDEWATER: a horse on wet sand
  ['x..xx.x.x..xx.fo', 'x.xx..x.o.xx..f.', 'x..x..x.x.fo.xx.'],    // CINDER REACH: limping, hot
  ['x.....x.x...o.f.', 'x..x......o.x..f', 'x...x...f...x.o.'],    // THE LONG COLD: more gap than note
  ['x.xxo.x.x.xxo.xf'],
];
const TOMS_OF_CINDER = [0.9, 0, 0, 0.6, 0, 0, 0.8, 0, 0, 0.5, 0, 0.7, 0, 0.6, 0, 0.4];
/** Arpeggios whose lengths do not divide sixteen: each bar starts from a different side, like something in orbit. */
const ORBITS: readonly (readonly number[])[] = [[0, 1, 2, 3, 2, 1], [0, 2, 1, 3, 2], [3, 1, 2, 0, 2, 1, 3], [0, 1, 3]];
/** Drum kits in the order they come round: seven is prime to every other wheel. */
const KITS = [0, 1, 2, 0, 3, 2, 1] as const;
/** How full the band plays, bar by bar: 0 bare, 1 driving, 2 the chorus. The third block of every four takes a breath. */
const ENERGY = [[0, 1, 2, 2], [1, 2, 2, 2], [0, 0, 1, 2], [2, 1, 2, 2]] as const;
const MAP_BASS = ['x.x.x.x.x.x.x.f.', 'x.....x...x.....', 'x..x..x.x..x..f.'] as const;
const TEETH = [[0, 1, 0, 7, 0, 1, 3, 1], [0, 0, 7, 0, 1, 0, 8, 7], [0, 3, 1, 0, 6, 0, 1, 0]] as const;
/** Where the boss's kick falls, besides the first beat. */
const STOMPS = [[10, 6], [6, 14], [3, 10]] as const;

/** One stretch of a song: which progression, who plays, and what. */
interface Block {
  index: number;
  turn: number;                    // how far all the wheels have turned
  bars: readonly Bar[];
  tunes: readonly (readonly Note[])[];
  energy: readonly number[];
  orbit: readonly number[];
  bass: number;
  kit: number;
  voice: number;                   // who has the tune, of five
}

/** Seconds between the drops that fall while time stands still. Uneven, so nobody can count them. */
const DROPS = [3.1, 4.7, 2.6, 6.1, 3.7] as const;

export class Score {
  private scene: SceneName = 'title';
  private region = 0;
  private song: Song = songFor('title', 0);
  private block: Block | null = null;
  private readonly turns: Partial<Record<SceneName, number>> = {};
  private reached = 0;             // the furthest step played since `enter`
  private sung = 0;                // the lead's last note: the next one slides from there
  private nextDrop = 0;
  private drops = 0;

  constructor(private readonly band: Band, private readonly mixer: Mixer) {}

  enter(scene: SceneName, region: number, at: number, beatSeconds: number): void {
    // A block that was only touched is still news: turn by what was really heard, and never by nothing.
    if (WANDERS.has(this.scene) && this.reached) this.turns[this.scene] = (this.turns[this.scene] ?? 0) + Math.max(1, Math.round(this.reached / this.blockSteps));
    this.reached = 0;
    this.scene = scene;
    this.region = region;
    this.song = songFor(scene, region);
    this.block = null;
    this.mixer.setEcho(beatSeconds * 0.75, at);
    this.mixer.setBalance(BALANCE[scene], at);
    this.wake(at);
    this.holdChord(0, at);
  }

  /** Not a sound: what follows a death. */
  hush(at: number): void { this.band.pad.shape(0, PAD[this.scene][1], at, 0.35); }
  wake(at: number): void { this.band.pad.shape(...PAD[this.scene], at, 0.4); }

  get tonic(): number { return this.song.tonic; }

  private get barSteps(): number { return this.scene === 'title' ? 32 : 16; }
  private get blockSteps(): number { return this.barSteps * this.song.ways[0]!.length; }

  private blockOf(step: number): Block {
    const index = Math.floor(step / this.blockSteps);
    if (this.block?.index === index) return this.block;
    const turn = (WANDERS.has(this.scene) ? this.turns[this.scene] ?? 0 : 0) + index;
    // The slow turns keep wheels of the same size from always meeting on the same tooth.
    const slow = Math.floor(turn / 4), bars = this.song.ways[turn % this.song.ways.length]!, shape = (turn + slow) % 4;
    this.block = {
      index, turn, bars,
      tunes: bars.map((bar, i) => dress(bar.tune, shape, i % 2 === 1)),
      energy: ENERGY[turn % ENERGY.length]!,
      orbit: ORBITS[(turn + 2 * slow) % ORBITS.length]!,
      bass: turn + Math.floor(turn / 3),
      kit: KITS[turn % KITS.length]!,
      voice: turn % 5,
    };
    return this.block;
  }

  private barNo(step: number): number { return Math.floor(step / this.barSteps) % this.song.ways[0]!.length; }
  bar(step: number): Bar { return this.blockOf(step).bars[this.barNo(step)]!; }
  /** The note of the tune that starts on this sixteenth of the bar. */
  private note(step: number, s: number): Note | undefined { return this.blockOf(step).tunes[this.barNo(step)]!.find((n) => n.at === s); }
  private orbit(step: number): number { const { orbit } = this.blockOf(step); return this.bar(step).chord[orbit[step % orbit.length]!]!; }

  /** Put the pad on the chord of a step without playing it: what you hear while time stands still. */
  holdChord(step: number, at: number): void {
    const slow = this.scene === 'title' || this.scene === 'home';
    this.band.pad.chord(this.bar(step).chord.map((n) => this.song.tonic + n - (this.scene === 'boss' ? 12 : 0)), at, slow ? 0.5 : 0.12);
  }

  /**
   * Thinking may take a minute, and one held chord does not last that long. Now and then a note of it drops into the water,
   * and every third drop turns the chord over: the same four notes from another side. Nothing here has a pulse.
   */
  still(step: number, now: number, until: number): void {
    if (this.nextDrop < now - 0.1) this.nextDrop = now + 2.2;
    if (this.nextDrop >= until) return;
    const { band, drops: n } = this, at = Math.max(now, this.nextDrop), t = this.tonic, { chord } = this.bar(step);
    const midi = t - 12 + chord[(n * 3 + Math.floor(n / 4)) % 4]! % 12, pan = [-0.5, 0.3, -0.1, 0.6][n % 4]!;
    if (this.region === 1) band.horn(at, midi - 12, 1.4, 0.8);
    else if (this.region === 2) band.bell(at, midi + 12, 0.36, pan, 2.6);
    else band.piano(at, midi, 1.1, pan);
    if (n % 3 === 2) {
      const over = 1 + Math.floor(n / 3) % 3, low = this.scene === 'boss' ? 12 : 0;
      band.pad.chord(chord.map((c, i) => t + c - low + (i < over ? 12 : 0) - (over === 3 ? 12 : 0)), at, 1.6);
    }
    this.nextDrop = at + DROPS[n % DROPS.length]!;
    this.drops++;
  }
  /** Time runs again: the next stillness starts with silence. */
  stir(): void { this.nextDrop = 0; }

  /** Two quick notes and the long one: the arrival at a battle, before time stops for the first time. */
  sting(at: number, beat: number): void {
    const { band } = this, t = this.tonic, tune = this.song.ways[0]![0]!.tune;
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
    this.reached = Math.max(this.reached, step);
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
    const { band } = this, t = this.tonic, bar = this.bar(step), s = step % 32, { index } = this.blockOf(step);
    if (s === 0) band.low(at, t - 24 + bar.bass, six * 26, 0.8);
    // One round in four leaves the tune out: the listener hums it.
    const note = index % 4 === 3 ? undefined : this.note(step, s);
    if (note) {
      if (index % 4 !== 2) band.bell(at, t + 12 + note.n, 0.62, -0.15, 1.7);
      band.piano(at, t + note.n, index % 4 === 2 ? 0.75 : 0.4, 0.15);
    }
    // Far stars answering in the empty second bar, never twice in the same place.
    if (s >= (index % 4 === 3 ? 6 : 18) && s % 4 === 2 && (step * 7) % 12 < 6) band.bell(at, t + 24 + bar.chord[(step >> 2) % 4]!, 0.16, s % 8 === 2 ? -0.7 : 0.7, 1.2);
  }

  private map(step: number, s: number, at: number, six: number): void {
    const { band } = this, t = this.tonic, bar = this.bar(step), { kit, voice, bass, turn } = this.blockOf(step), half = this.barNo(step) % 2;
    // The four kits of the road: a stroll, a slow walk, a trot, and standing still to look.
    const kick = kit === 0 ? s === 0 || s === 8 : kit === 1 ? s === 0 : kit === 2 && (s === 0 || s === 6 || s === 10);
    if (kick) { band.hit('kick', at, s === 0 ? 0.5 : 0.42); this.mixer.pump(at, 0.35); }
    if (kit !== 3 && s % 4 === 2) band.hit('shaker', at, 0.35, { pan: 0.3 });
    if (kit === 2 && s % 4 !== 2) band.hit('shaker', at, 0.14, { pan: 0.3 });
    if (kit === 2 ? s === 4 || s === 12 : kit === 0 && s === 12) band.hit('rim', at, 0.3, { pan: -0.3, to: band.room });
    if (kit === 3) { if (s === 0) band.low(at, t - 24 + bar.bass, six * 14, 0.7); }
    else this.bassLine(MAP_BASS[bass % MAP_BASS.length]!, s, at, six * 1.3, t - 24 + bar.bass, s % 8 === 0 ? 0.62 : 0.46, 0.35);
    if (kit !== 3 || step % 2 === 0) band.pluck(at, t + 12 + this.orbit(step) + (turn % 4 === 3 && half ? 12 : 0), s % 4 === 0 ? 0.34 : 0.22, (step % 32) / 32);
    // The tune in pieces: a question in one bar, the end of the answer in the next. The rest is out there.
    const note = this.note(step, s);
    if (!note || (half === 0 ? s >= 7 : s < 7)) return;
    const pan = half ? 0.25 : -0.25;
    if (voice === 0 || voice === 3) band.marimba(at, t + 12 + note.n, 0.6, pan);
    if (voice === 1 || voice === 3) band.bell(at, t + 12 + note.n, 0.42, pan, 1.6);
    if (voice === 2) band.piano(at, t + note.n, 0.62, pan);
    if (voice === 4) band.horn(at, t + note.n, Math.min(note.len, 7) * six, 0.34);
    if (voice === 0 && note.len > 4) band.bell(at, t + 12 + note.n, 0.3);
  }

  private muzak(step: number, s: number, at: number, six: number): void {
    const { band } = this, t = this.tonic, bar = this.bar(step), to = band.speaker, { index } = this.blockOf(step);
    if (s === 0 || s === 6 || s === 8 || s === 14) band.low(at, t - 24 + bar.bass + (s === 6 || s === 8 ? 7 : 0), six * (s % 8 === 0 ? 5 : 1.6), 0.85, to);
    // The bossa clave, spread over two bars. It is relentlessly pleasant.
    const clave = step % 32;
    if ([0, 6, 12, 20, 26].includes(clave)) band.hit('rim', at, 0.5, { to });
    if (s % 2 === 0) band.hit('shaker', at, s % 4 === 2 ? 0.42 : 0.26, { to });
    if (s === 0 || s === 8) band.hit('kick', at, 0.22, { to });
    if ((index % 3 === 1 ? [2, 6, 11, 14] : [3, 6, 10, 13]).includes(s)) for (const n of bar.chord) band.piano(at, t + n, 0.17, 0, to);
    const note = this.note(step, s);
    if (!note) return;
    if (index % 3 === 2) { band.piano(at, t + 12 + note.n, 0.42, 0, to); band.piano(at, t + 24 + note.n, 0.2, 0, to); }
    else band.vibes(at, t + 12 + note.n, 0.62, to);
  }

  private home(step: number, s: number, at: number, six: number): void {
    const { band } = this, t = this.tonic, bar = this.bar(step), pass = Math.floor(step / 128);
    // After two full rounds the band sits down for half of one, as at the start.
    const full = pass % 3 === 0 ? step % 128 >= 64 : true;
    if (s === 0) {
      band.low(at, t - 24 + bar.bass, six * 14, 0.9);
      if (full) for (const n of bar.chord.slice(1)) band.horn(at, t + n, six * 14, 0.3);
    }
    if (s % 4 === 0 || s === 6 || s === 14) band.piano(at, t + bar.chord[(step >> 1) % 4]!, 0.32, -0.3);
    if (s % 4 === 2) band.piano(at, t + 12 + bar.chord[(step >> 2) % 4]!, 0.2, 0.3);
    const note = this.note(step, s);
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
    const { band, region } = this, t = this.tonic, bar = this.bar(step), block = this.blockOf(step), { kit, voice } = block;
    const energy = block.energy[this.barNo(step)]!, chorus = energy === 2;
    // One kick on every sim beat: whatever fires on the beat fires on the kick.
    if (s % 4 === 0) { band.hit('kick', at, 0.95); this.mixer.pump(at, 0.62); }
    if (region === 2 && s === 14) band.hit('kick', at, 0.5);
    // Four drummers: straight, half time, broken, and one who prefers the toms.
    if (kit === 1 ? s === 8 : kit === 3 ? s === 12 : s === 4 || s === 12) { band.hit('snare', at, kit === 1 ? 0.72 : 0.62, { to: band.room }); if (chorus) band.hit('clap', at, 0.4); }
    if (kit === 1 && (s === 3 || s === 11 || s === 14)) band.hit('rim', at, 0.34, { pan: -0.3, to: band.room });
    if (kit === 2 && (s === 7 || s === 10)) band.hit('snare', at, 0.2, { rate: 1.12, pan: 0.15 });
    if (kit === 3 && (s === 3 || s === 6 || s === 10)) band.hit('tom', at, 0.46, { rate: s === 10 ? 0.86 : 1.18, pan: s === 10 ? 0.35 : -0.35, to: band.room });
    if (step % 64 === 0) band.hit('crash', at, 0.55, { to: band.room });
    if (kit === 2 ? s === 2 || s === 10 : s % 4 === 2) band.hit(region === 1 ? 'shaker' : 'openHat', at, region === 1 ? 0.7 : 0.4, { pan: 0.2 });
    if (mood.threat >= 2 || energy > 0) band.hit('hat', at, (s % 2 ? 0.16 : 0.28) * (chorus ? 1 : 0.7), { pan: -0.25 });
    if (region === 1 && kit !== 3 && TOMS_OF_CINDER[s]) band.hit('tom', at, TOMS_OF_CINDER[s]! * 0.42, { rate: s % 6 === 0 ? 0.8 : 1.12, pan: s % 6 === 0 ? -0.35 : 0.35, to: band.room });
    if (step % 64 >= 60) this.fill(block.turn, s, at);

    // The bass sits out the breath: one long note, and it is missed when it comes back.
    if (block.energy[1] === 0 && energy === 0) { if (s === 0) band.bass(at, t - 24 + bar.bass, six * 14, 0.8, 0.5); }
    else {
      const lines = BASS_LINES[region]!;
      this.bassLine(lines[block.bass % lines.length]!, s, at, six * 0.9, t - 24 + bar.bass, 0.85);
    }

    const orbit = t + 12 + this.orbit(step) + (step % (block.orbit.length * 2) >= block.orbit.length ? 12 : 0);
    const loud = s % 3 === 0 ? 0.62 : 0.42;
    if (region === 2) { if (step % 2 === 0 || mood.threat > 1) band.bell(at, orbit + 12, loud * 0.42, Math.sin(step / 16 * Math.PI) * 0.7, 0.45); }
    else band.pluck(at, orbit, loud, (step % 16) / 16);

    const note = this.note(step, s);
    if (note) this.battleTune(note, s, at, six, voice, chorus);
    if (chorus && s === 0) for (const n of bar.chord.slice(1)) band.horn(at, t + n, six * 3, 0.42);
    this.gateCall(step, at, mood);
  }

  /** The last beat of a block: down the toms, a snare roll, a skip across the kit. */
  private fill(turn: number, s: number, at: number): void {
    const { band } = this, n = s - 12;
    if (turn % 3 === 1) band.hit('snare', at, 0.24 + n * 0.12, { rate: 1.05, to: band.room });
    else if (turn % 3 === 0 || n % 3 === 0) band.hit('tom', at, 0.6, { rate: turn % 3 ? 0.9 + n * 0.15 : 1.6 - n * 0.2, pan: (n - 1.5) * 0.35, to: band.room });
  }

  /** In the chorus everybody sings. Before it, one voice of the band has the tune to itself. */
  private battleTune(note: Note, s: number, at: number, six: number, voice: number, chorus: boolean): void {
    const { band } = this, t = this.tonic, len = note.len * six * 0.92;
    if (chorus || voice === 0) band.sing(at, t + 12 + note.n, len, chorus ? 0.9 : 0.66, s === 0 ? undefined : this.sung);
    this.sung = t + 12 + note.n;
    if (chorus) band.horn(at, t + note.n, len, 0.62);
    if (voice === 1) { band.marimba(at, t + 12 + note.n, chorus ? 0.8 : 1.3, -0.2); band.marimba(at, t + 24 + note.n, chorus ? 0.4 : 0.8, 0.2); }
    if (voice === 2 && !chorus) band.horn(at, t + note.n, len, 1.05);
    if (voice === 3 || (this.region === 2 && voice !== 1)) band.bell(at, t + 24 + note.n, chorus ? 0.34 : 0.62, 0.3, 1.4);
    if (voice === 4 && !chorus) { band.sing(at, t + note.n, len * 0.6, 0.5); band.piano(at, t + 12 + note.n, 0.9, 0.2); }
  }

  private boss(step: number, s: number, at: number, six: number, mood: Mood): void {
    const { band } = this, t = this.tonic, bar = this.bar(step), barNo = step >> 4, { turn, voice } = this.blockOf(step);
    const [second, odd] = STOMPS[turn % STOMPS.length]!;
    if (s === 0 || s === second || (barNo % 2 === 1 && s === odd)) { band.hit('kick', at, 1); this.mixer.pump(at, 0.7); }
    else if (s % 4 === 0) { band.hit('tom', at, 0.62, { rate: 0.62, to: band.room }); this.mixer.pump(at, 0.4); }
    if (s === 8) { band.hit('snare', at, 0.95, { rate: 0.84, to: band.room }); band.hit('clap', at, 0.5, { to: band.room }); }
    if (s % 2 === 0 || (turn % 2 === 1 && s % 8 === 7)) band.hit('hat', at, s % 4 === 2 ? 0.34 : 0.18, { rate: 0.8, pan: 0.2 });
    if (step % 64 >= 58 && (turn % 2 === 0 || s % 3 === 0)) band.hit('tom', at, 0.4 + (s - 10) * 0.09, { rate: 1.25 - (s - 10) * 0.1, pan: (s - 12.5) * 0.25, to: band.room });
    if (step % 64 === 0) band.hit('crash', at, 0.6, { rate: 0.8, to: band.room });

    // The half step: the bass keeps leaning up onto the flat second and being pulled back.
    const root = t - 24 + bar.bass;
    if (s === 0) band.growl(at, root, six * 5, 1);
    if (s === 6) band.growl(at, root, six * 2, 0.8);
    if (s === 8) band.growl(at, root + 1, six * 3, 0.9);
    if (s === 12) band.growl(at, root, six * 2, 0.8);
    if (s === 14) band.growl(at, root - (barNo % 2 ? 2 : 1), six * 1.8, 0.8);

    band.pluck(at, t + bar.bass + TEETH[turn % TEETH.length]![step % 8]!, s % 4 === 0 ? 0.42 : 0.26, (step % 16) / 16);
    if (s === 0) for (const n of [-24, -17, -12]) band.horn(at, t + bar.bass + n + 12, six * 7, 0.6);

    const note = this.note(step, s);
    if (note) {
      band.horn(at, t + note.n, note.len * six * 0.95, 1.2);
      band.sing(at, t + 12 + note.n, note.len * six * 0.9, barNo % 4 >= 2 || mood.threat > 2 ? 0.72 : 0.4);
      if (voice % 2 === 1) band.bell(at, t + 24 + note.n, 0.5, -0.3, 0.9);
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
    this.bassLine('x.xxx.xxx.xxx.xx', s, at, six * 0.9, t - 24, 0.6 + 0.3 * heat);
    band.pluck(at, t + 12 + this.orbit(step) + (step % 12 >= 6 ? 12 : 0), 0.35 + 0.35 * heat, (step % 16) / 16);
    if (s === 0) {
      band.pad.shape(PAD.entry[0] * (0.8 + 0.5 * heat), 900 + 2600 * heat, at, 0.5);
      for (const n of bar.chord.slice(0, 3)) band.horn(at, t + n, six * 15, 0.36 + 0.3 * heat);
      if (barNo % 2 === 0) band.hit('crash', at, 0.4 + 0.2 * heat, { to: band.room });
    }
    const note = this.note(step, s);
    if (note) band.sing(at, t + 12 + note.n, note.len * six * 0.9, 0.6 + 0.25 * heat);
    // The last beat before each wave of heat is one long roll.
    const left = mood.heatAt - step / 4;
    if (left > 0 && left <= 1) for (const half of [0, six / 2]) band.hit('snare', at + half, 0.3 + 0.5 * (1 - left), { rate: 1.1 });
  }

  private bassLine(line: string, s: number, at: number, len: number, root: number, vel: number, bright = 1): void {
    const c = line[s];
    if (!c || c === '.') return;
    this.band.bass(at, root + (c === 'o' ? 12 : c === 'f' ? 7 : 0), len, vel * (s % 4 === 0 ? 1 : c === 'o' ? 0.72 : 0.85), bright);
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

