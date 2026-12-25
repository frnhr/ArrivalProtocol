// The tune. One five-note motif runs through the whole game. It is the start button sung: "re-MIND me LA-ter",
// sol DO re SOL mi. It never says whether it is major or minor until its last note, so the same shape is hope at home, dread
// at a boss and elevator music when the update has won.

export type SceneName = 'title' | 'map' | 'battle' | 'boss' | 'entry' | 'dead' | 'home';

/** `at` and `len` in sixteenths within a bar, `n` in semitones from the tonic. */
export interface Note { at: number; n: number; len: number }

export interface Bar {
  bass: number;                    // semitones from the tonic
  chord: readonly number[];        // four voices, low to high, semitones from the tonic
  tune: readonly Note[];
}

export interface Song { tonic: number; bars: readonly Bar[] }

// The rhythm 3-3-2-6-2 is the hook's other half: it leans across the beat and lands back on it.
const phrase = (a: number, b: number, c: number, long: number, last: number): Note[] => [
  { at: 0, n: a, len: 3 }, { at: 3, n: b, len: 3 }, { at: 6, n: c, len: 2 }, { at: 8, n: long, len: 6 }, { at: 14, n: last, len: 2 },
];

const V = -5;                      // the fifth below the tonic, where every phrase starts

/** Midi note of the tonic around D4 and four bars per region; the tune climbs 7, 8, 12 and falls home. */
const REGION_SONGS: readonly Song[] = [
  { // TIDEWATER: D minor, i VI III VII. Wide and seaworthy.
    tonic: 62,
    bars: [
      { bass: 0, chord: [0, 7, 10, 15], tune: phrase(V, 0, 2, 7, 3) },
      { bass: -4, chord: [-4, 3, 7, 14], tune: phrase(V, 0, 2, 8, 7) },
      { bass: 3, chord: [-2, 3, 7, 14], tune: phrase(V, 0, 2, 12, 10) },
      { bass: -2, chord: [-2, 2, 5, 12], tune: phrase(5, 3, 2, -2, 2) },
    ],
  },
  { // CINDER REACH: E minor walking down to a hot major dominant.
    tonic: 64,
    bars: [
      { bass: 0, chord: [0, 7, 12, 15], tune: phrase(V, 0, 2, 7, 3) },
      { bass: -2, chord: [-2, 5, 10, 14], tune: phrase(V, 0, 2, 8, 7) },
      { bass: -4, chord: [-4, 3, 8, 14], tune: phrase(V, 0, 2, 12, 10) },
      { bass: -5, chord: [-5, 2, 5, 11], tune: phrase(5, 3, 2, 11, 7) },
    ],
  },
  { // THE LONG COLD: B minor with a minor dominant. Nothing resolves.
    tonic: 59,
    bars: [
      { bass: 0, chord: [0, 7, 14, 15], tune: phrase(V, 0, 2, 7, 3) },
      { bass: -5, chord: [-5, 2, 10, 14], tune: phrase(V, 0, 2, 10, 7) },
      { bass: -4, chord: [-4, 3, 7, 15], tune: phrase(V, 0, 2, 12, 10) },
      { bass: 5, chord: [-7, 3, 8, 12], tune: phrase(5, 3, 2, 0, 5) },
    ],
  },
  { // ARRIVAL: the first region's D, at last in major.
    tonic: 62,
    bars: [
      { bass: 0, chord: [0, 7, 14, 16], tune: phrase(V, 0, 2, 7, 4) },
      { bass: -3, chord: [-3, 4, 7, 14], tune: phrase(V, 0, 2, 9, 7) },
      { bass: 5, chord: [-7, 4, 9, 12], tune: phrase(V, 0, 2, 12, 11) },
      { bass: -5, chord: [-5, 2, 5, 12], tune: phrase(5, 4, 2, 7, 2) },
    ],
  },
];

const PEACE = REGION_SONGS[3]!;

/** The full eight-bar tune: asks for four bars, answers for four, ends on the tonic. */
const HOME: Song = {
  tonic: 62,
  bars: [
    ...PEACE.bars,
    { bass: 0, chord: [0, 7, 12, 16], tune: phrase(V, 0, 2, 7, 4) },
    { bass: 5, chord: [-7, 0, 9, 16], tune: phrase(V, 0, 2, 9, 12) },
    { bass: -5, chord: [-5, 2, 7, 14], tune: phrase(14, 12, 11, 7, 4) },
    { bass: 0, chord: [0, 7, 12, 16], tune: phrase(5, 4, 2, 0, -5) },
  ],
};

/** The update's version: a semitone flat of home, every chord with its polite seventh. */
const MUZAK: Song = {
  tonic: 61,
  bars: [
    { bass: 0, chord: [4, 7, 11, 14], tune: phrase(V, 0, 2, 7, 4) },
    { bass: -3, chord: [4, 7, 12, 14], tune: phrase(V, 0, 2, 9, 7) },
    { bass: 2, chord: [5, 9, 12, 16], tune: phrase(V, 0, 2, 12, 9) },
    { bass: -5, chord: [5, 9, 11, 16], tune: phrase(5, 4, 2, 7, 2) },
  ],
};

/** The boss leans on the flat second: the same tune with its second step pushed down onto the tonic. */
const menace = (home: Song): Song => ({
  tonic: home.tonic,
  bars: [
    { bass: 0, chord: [0, 7, 12, 15], tune: phrase(V, 0, 1, 7, 3) },
    { bass: 0, chord: [0, 6, 12, 15], tune: phrase(V, 0, 1, 6, 3) },
    { bass: 1, chord: [1, 5, 8, 12], tune: phrase(V, 0, 1, 8, 5) },
    { bass: 0, chord: [0, 7, 11, 15], tune: phrase(5, 3, 1, 0, -1) },
  ],
});

/** Entry holds D in the bass while the triads above it climb a full octave. */
const CLIMB: Song = {
  tonic: 62,
  bars: ([[0, 3, 7, 12], [2, 5, 10, 14], [3, 7, 12, 15], [5, 8, 12, 17], [7, 10, 14, 19], [8, 12, 15, 20], [10, 14, 17, 22], [12, 16, 19, 24]] as const)
    .map((chord, i) => ({
      bass: 0, chord,
      tune: i === 7 ? phrase(V, 0, 2, 7, 4) : phrase(chord[2] - 12, chord[0], chord[1], chord[2], chord[1]),
    })),
};

export function songFor(scene: SceneName, region: number): Song {
  const local = REGION_SONGS[region];
  if (!local) throw new Error(`no music for region ${region}`);
  switch (scene) {
    case 'title': return PEACE;
    case 'home': return HOME;
    case 'dead': return MUZAK;
    case 'entry': return CLIMB;
    case 'boss': return menace(local);
    case 'map':
    case 'battle': return local;
  }
}

export const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** Notes that sound right over any bar of the song: good news is spelled with these. */
export const brightChord = (scene: SceneName, region: number): number[] =>
  // A minor song's relative major, or the tonic itself where the music is major already.
  region === 3 || scene === 'home' || scene === 'title' ? [0, 7, 12, 14, 16, 19] : [3, 10, 15, 17, 19, 22];

/** The n-th step of the song's own scale: combos climb it. */
export function scaleStep(scene: SceneName, region: number, step: number): number {
  const scale = region === 3 || scene === 'entry' ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10];
  return scale[step % 7]! + 12 * Math.floor(step / 7);
}
