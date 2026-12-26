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

/** `ways` are progressions of equal length to the same tune: a long session walks through all of them, the first one is home. */
export interface Song { tonic: number; ways: readonly (readonly Bar[])[] }

// The rhythm 3-3-2-6-2 is the hook's other half: it leans across the beat and lands back on it.
const phrase = (a: number, b: number, c: number, long: number, last: number): Note[] => [
  { at: 0, n: a, len: 3 }, { at: 3, n: b, len: 3 }, { at: 6, n: c, len: 2 }, { at: 8, n: long, len: 6 }, { at: 14, n: last, len: 2 },
];

/** Four ways to sing the same bar, so that the hook can come back often and still not be the same loop. */
export function dress(tune: readonly Note[], shape: number, answer: boolean): readonly Note[] {
  const long = tune[3]!, last = tune[4]!, start = tune.slice(0, 3);
  switch (shape) {
    case 1: return answer ? tune : [...start, { ...long, len: 8 }];                                     // the question hangs in the air
    case 2: return [...start.slice(0, 2), { ...tune[2]!, len: 1 }, { ...long, at: 7, len: 7 }, last];   // the long note cannot wait
    case 3: return [...start, { ...long, len: 3 }, { ...long, at: 11, len: 3 }, last];                  // it knocks twice
    default: return tune;
  }
}

const V = -5;                      // the fifth below the tonic, where every phrase starts

/** Midi note of the tonic around D4 and four bars per way; at home the tune climbs 7, 8, 12 and falls back. */
const REGION_SONGS: readonly Song[] = [
  { // TIDEWATER: D minor, i VI III VII. Wide and seaworthy.
    tonic: 62,
    ways: [
      [
        { bass: 0, chord: [0, 7, 10, 15], tune: phrase(V, 0, 2, 7, 3) },
        { bass: -4, chord: [-4, 3, 7, 14], tune: phrase(V, 0, 2, 8, 7) },
        { bass: 3, chord: [-2, 3, 7, 14], tune: phrase(V, 0, 2, 12, 10) },
        { bass: -2, chord: [-2, 2, 5, 12], tune: phrase(5, 3, 2, -2, 2) },
      ],
      [ // out to sea: starts away from home and only touches it in passing
        { bass: 5, chord: [0, 5, 8, 15], tune: phrase(V, 0, 2, 8, 5) },
        { bass: -2, chord: [-2, 2, 5, 12], tune: phrase(V, 0, 2, 10, 7) },
        { bass: 3, chord: [-2, 3, 7, 14], tune: phrase(V, 0, 2, 14, 10) },
        { bass: -5, chord: [-5, 2, 5, 10], tune: phrase(10, 7, 5, 2, -2) },
      ],
      [ // the shanty: a drone on D, and one bright major fourth over it
        { bass: 0, chord: [0, 7, 10, 15], tune: phrase(V, 0, 2, 7, 5) },
        { bass: 0, chord: [0, 5, 9, 14], tune: phrase(V, 0, 2, 9, 5) },
        { bass: -4, chord: [-4, 3, 7, 12], tune: phrase(V, 0, 3, 12, 8) },
        { bass: -2, chord: [-2, 5, 10, 14], tune: phrase(10, 7, 5, 2, 5) },
      ],
    ],
  },
  { // CINDER REACH: E minor walking down to a hot major dominant.
    tonic: 64,
    ways: [
      [
        { bass: 0, chord: [0, 7, 12, 15], tune: phrase(V, 0, 2, 7, 3) },
        { bass: -2, chord: [-2, 5, 10, 14], tune: phrase(V, 0, 2, 8, 7) },
        { bass: -4, chord: [-4, 3, 8, 14], tune: phrase(V, 0, 2, 12, 10) },
        { bass: -5, chord: [-5, 2, 5, 11], tune: phrase(5, 3, 2, 11, 7) },
      ],
      [ // over the ridge: from the fourth back down into the fire
        { bass: 5, chord: [0, 5, 8, 12], tune: phrase(V, 0, 2, 8, 5) },
        { bass: 0, chord: [0, 3, 7, 12], tune: phrase(V, 0, 2, 7, 12) },
        { bass: -4, chord: [-4, 3, 8, 12], tune: phrase(7, 8, 10, 12, 8) },
        { bass: -5, chord: [-5, 2, 5, 11], tune: phrase(11, 7, 5, 2, -1) },
      ],
      [ // the climb: the bass goes up instead
        { bass: 0, chord: [0, 7, 12, 15], tune: phrase(V, 0, 3, 7, 0) },
        { bass: 3, chord: [3, 7, 10, 15], tune: phrase(V, 0, 3, 10, 7) },
        { bass: 5, chord: [0, 5, 8, 15], tune: phrase(V, 0, 5, 12, 8) },
        { bass: 7, chord: [-1, 5, 8, 14], tune: phrase(8, 7, 5, 11, 7) },
      ],
    ],
  },
  { // THE LONG COLD: B minor with a minor dominant. Nothing resolves.
    tonic: 59,
    ways: [
      [
        { bass: 0, chord: [0, 7, 14, 15], tune: phrase(V, 0, 2, 7, 3) },
        { bass: -5, chord: [-5, 2, 10, 14], tune: phrase(V, 0, 2, 10, 7) },
        { bass: -4, chord: [-4, 3, 7, 15], tune: phrase(V, 0, 2, 12, 10) },
        { bass: 5, chord: [-7, 3, 8, 12], tune: phrase(5, 3, 2, 0, 5) },
      ],
      [ // one voice creeps up through a chord that does not move
        { bass: 0, chord: [0, 7, 14, 15], tune: phrase(V, 0, 2, 7, 2) },
        { bass: 0, chord: [0, 8, 14, 15], tune: phrase(V, 0, 2, 8, 3) },
        { bass: 0, chord: [0, 9, 14, 15], tune: phrase(V, 0, 2, 9, 2) },
        { bass: 0, chord: [0, 10, 14, 15], tune: phrase(V, 0, 2, 10, 14) },
      ],
      [ // drifting: majors that never add up to a key
        { bass: -4, chord: [-4, 3, 10, 14], tune: phrase(V, 0, 2, 10, 3) },
        { bass: 3, chord: [3, 7, 14, 17], tune: phrase(V, 0, 2, 14, 10) },
        { bass: -2, chord: [-2, 5, 12, 14], tune: phrase(V, 0, 2, 12, 5) },
        { bass: 5, chord: [-7, 0, 8, 15], tune: phrase(8, 7, 5, 3, 0) },
      ],
    ],
  },
  { // ARRIVAL: the first region's D, at last in major.
    tonic: 62,
    ways: [
      [
        { bass: 0, chord: [0, 7, 14, 16], tune: phrase(V, 0, 2, 7, 4) },
        { bass: -3, chord: [-3, 4, 7, 14], tune: phrase(V, 0, 2, 9, 7) },
        { bass: 5, chord: [-7, 4, 9, 12], tune: phrase(V, 0, 2, 12, 11) },
        { bass: -5, chord: [-5, 2, 5, 12], tune: phrase(5, 4, 2, 7, 2) },
      ],
      [
        { bass: 5, chord: [-7, 0, 4, 12], tune: phrase(V, 0, 2, 9, 7) },
        { bass: 4, chord: [-5, 0, 4, 12], tune: phrase(V, 0, 2, 7, 4) },
        { bass: 2, chord: [2, 5, 9, 12], tune: phrase(V, 0, 2, 5, 9) },
        { bass: -5, chord: [-5, 0, 2, 7], tune: phrase(5, 4, 2, 7, V) },
      ],
    ],
  },
];

const PEACE = REGION_SONGS[3]!;

/** The full eight-bar tune: asks for four bars, answers for four, ends on the tonic. */
const HOME: Song = {
  tonic: 62,
  ways: [[
    ...PEACE.ways[0]!,
    { bass: 0, chord: [0, 7, 12, 16], tune: phrase(V, 0, 2, 7, 4) },
    { bass: 5, chord: [-7, 0, 9, 16], tune: phrase(V, 0, 2, 9, 12) },
    { bass: -5, chord: [-5, 2, 7, 14], tune: phrase(14, 12, 11, 7, 4) },
    { bass: 0, chord: [0, 7, 12, 16], tune: phrase(5, 4, 2, 0, -5) },
  ]],
};

/** The update's version: a semitone flat of home, every chord with its polite seventh. */
const MUZAK: Song = {
  tonic: 61,
  ways: [
    [
      { bass: 0, chord: [4, 7, 11, 14], tune: phrase(V, 0, 2, 7, 4) },
      { bass: -3, chord: [4, 7, 12, 14], tune: phrase(V, 0, 2, 9, 7) },
      { bass: 2, chord: [5, 9, 12, 16], tune: phrase(V, 0, 2, 12, 9) },
      { bass: -5, chord: [5, 9, 11, 16], tune: phrase(5, 4, 2, 7, 2) },
    ],
    [ // the middle eight, with the one chromatic chord every elevator owns
      { bass: 2, chord: [5, 9, 12, 16], tune: phrase(V, 0, 2, 9, 12) },
      { bass: -5, chord: [5, 9, 11, 14], tune: phrase(5, 7, 9, 11, 9) },
      { bass: 4, chord: [4, 7, 11, 14], tune: phrase(V, 0, 2, 7, 11) },
      { bass: -3, chord: [4, 7, 9, 13], tune: phrase(4, 2, 1, -3, 1) },
    ],
  ],
};

/** The boss leans on the flat second: the same tune with its second step pushed down onto the tonic. */
const menace = (home: Song): Song => ({
  tonic: home.tonic,
  ways: [
    [
      { bass: 0, chord: [0, 7, 12, 15], tune: phrase(V, 0, 1, 7, 3) },
      { bass: 0, chord: [0, 6, 12, 15], tune: phrase(V, 0, 1, 6, 3) },
      { bass: 1, chord: [1, 5, 8, 12], tune: phrase(V, 0, 1, 8, 5) },
      { bass: 0, chord: [0, 7, 11, 15], tune: phrase(5, 3, 1, 0, -1) },
    ],
    [
      { bass: 0, chord: [0, 7, 12, 15], tune: phrase(V, 0, 1, 7, 8) },
      { bass: -4, chord: [-4, 3, 8, 12], tune: phrase(V, 0, 1, 8, 7) },
      { bass: 1, chord: [1, 5, 8, 12], tune: phrase(V, 0, 1, 12, 8) },
      { bass: -1, chord: [-1, 2, 5, 8], tune: phrase(8, 5, 2, -1, 2) },
    ],
  ],
});

/** Entry holds D in the bass while the triads above it climb a full octave. */
const CLIMB: Song = {
  tonic: 62,
  ways: [([[0, 3, 7, 12], [2, 5, 10, 14], [3, 7, 12, 15], [5, 8, 12, 17], [7, 10, 14, 19], [8, 12, 15, 20], [10, 14, 17, 22], [12, 16, 19, 24]] as const)
    .map((chord, i) => ({
      bass: 0, chord,
      tune: i === 7 ? phrase(V, 0, 2, 7, 4) : phrase(chord[2] - 12, chord[0], chord[1], chord[2], chord[1]),
    }))],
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
