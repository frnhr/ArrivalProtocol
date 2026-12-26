// The contract every module reads. The simulation owns all of this; the renderer, UI, sound, preview and bots only
// read a State and the Events a tick produced. Nothing outside src/sim may change a State.

export type FileKind =
  | 'you' | 'update'
  | 'plate' | 'engine' | 'gun' | 'rail' | 'launcher' | 'hook' | 'bomb' | 'shield' | 'forge' | 'mass'
  | 'clock' | 'copy' | 'zip' | 'fan' | 'link' | 'lock' | 'proxy'
  | 'rm' | 'sleep' | 'undo';

export type HullKind =
  | 'tug' | 'lancer' | 'barge' | 'needle' | 'liner' | 'warden' | 'carrier' | 'foundry' | 'server'
  | 'station' | 'drone' | 'missile' | 'rock' | 'moon' | 'loose';

/** One file. `t` counts down to its next act (ticks); `n` is what is left of a file that wears out. */
export interface FileInst { id: number; kind: FileKind; t: number; n: number; byPlayer?: boolean; fresh?: boolean }   // fresh: just unlocked, tag it NEW

/** One object in space: a folder. files[0] is the TOP: it burns first, and it is the hull's nose. */
export interface Body {
  id: number;
  hull: HullKind;
  name: string;
  x: number; z: number;            // the battle plane; +x right, +z toward the camera
  slots: number;
  files: FileInst[];
  target: number | null;           // where its red arrow points (a body id)
  crew: number;                    // people aboard: lit windows
  freed: boolean;                  // amber: the update was here and is gone (or never was, for your own convoy)
  ttl: number | null;              // ticks until it falls into the planet; null = holds its orbit
  bubbleDown: number;              // ticks until its shield's bubble is back (0 = up, if it has a shield)
  asleep: number;                  // ticks its files stay frozen (sleep.exe)
  owner: number | null;            // the launcher body that made it: a missile cannot hit it for its first beats
  age: number;                     // ticks since it appeared
  bounce: number;                  // ticks it still flies backwards after a ram it survived
  turned: boolean;                 // the player re-aimed it
}

export type Action =
  | { type: 'move'; file: number; to: number; index: number }      // index in the target folder (0 = top)
  | { type: 'drop'; file: number; x: number; z: number }           // into open space
  | { type: 'aim'; body: number; target: number }
  | { type: 'fly'; x: number; z: number }
  | { type: 'rm'; exe: number; file: number }                      // drop rm.exe on any file: both are gone
  | { type: 'sleep'; exe: number; body: number }                   // drop sleep.exe on any ship: its files freeze
  | { type: 'wait'; beats: number }
  | { type: 'jump' };

/** The action in progress. The world only ticks while there is one. */
export interface Act {
  action: Action;
  dig: number;                     // ticks still digging: the file is reached, but works until this hits 0
  left: number;                    // ticks still in transit after the dig
  total: number;
  lifted: FileInst | null;         // the file in the beam: nowhere, so it neither works nor burns
  from: number | null;             // the body it came from
  touching: number | null;         // the white ship this act disturbs (feeds the trace)
  scooped: number[];               // the bodies this flight has already taken a file from
}

/** `eager`: it comes at once when nobody armed is left, so that good play is answered and not left waiting. */
export interface Wave { at: number; bodies: BodySeed[]; eager?: boolean }
export interface BodySeed { hull: HullKind; files: FileKind[]; x: number; z: number; crew?: number; name?: string; ttl?: number; freed?: boolean }

export interface Mods {            // the rival's patches, and encounter weather
  lowOrbit: boolean;               // a ship with neither pilot nor engine falls
  patches: PatchId[];
}
export type PatchId = 'returns' | 'cases' | 'cabin' | 'aimassist' | 'dampers' | 'fasttrace' | 'gravity';

export interface State {
  tick: number;
  nextId: number;
  bodies: Body[];
  youBody: number;                 // the body `you` is in (stays valid while `you` is in the beam)
  act: Act | null;
  trace: number;                   // ticks of touching so far; at traceMax it lands
  traceMax: number;
  traceFrom: number | null;        // the white ship it runs from
  gateAt: number;                  // tick the gate is lit
  waves: Wave[];
  flare: { period: number; next: number; dx: number; dz: number } | null;
  entry: { next: number; period: number; min: number; count: number } | null;   // count: burns so far
  mods: Mods;
  over: null | 'dead' | 'jumped';
  events: Event[];                 // drained by whoever drives the ticks
  combos: ComboId[];               // every combo scored this battle, in order
  shake: number[];                 // ticks of recent booms (chain combo)
  lost: number;                    // people who died this battle
  killer: string | null;           // what last hurt your ship, as a path: "TWIN / gun.sys"
}

export type ComboId =
  | 'return' | 'trojan' | 'crossfire' | 'hijack' | 'blackhole' | 'ghostship' | 'tablecloth' | 'hotpotato'
  | 'defused' | 'lastsecond' | 'chain' | 'demolition' | 'eviction' | 'forkbomb' | 'regift' | 'pickpocket';

export type Event =
  | { k: 'dig'; file: number; body: number }
  | { k: 'lift'; file: number; kind: FileKind; from: number }
  | { k: 'mount'; file: number; kind: FileKind; to: number; index: number }
  | { k: 'refused'; file: number; to: number }
  | { k: 'aim'; body: number; target: number | null; by: 'you' | 'update' }
  | { k: 'shot'; from: number; to: number | null; x: number; z: number; rail: boolean }
  | { k: 'hit'; body: number; cause: Cause }
  | { k: 'burn'; body: number; file: number; kind: FileKind; index: number }
  | { k: 'pop'; body: number }
  | { k: 'bubble'; body: number }
  | { k: 'boom'; x: number; z: number; r: number; from: number }
  | { k: 'shatter'; body: number; hull: HullKind; x: number; z: number }
  | { k: 'spawn'; body: number; from: number | null }
  | { k: 'freed'; body: number; crew: number }
  | { k: 'infected'; body: number }
  | { k: 'eaten'; body: number; file: number; kind: FileKind }
  | { k: 'steal'; from: number; to: number; file: number; kind: FileKind; scoop?: boolean }   // scoop: your own ship flew past it and took it
  | { k: 'lit'; body: number; file: number }             // you planted a bomb in a white ship: its fuse burns
  | { k: 'sleep'; body: number }
  | { k: 'lost'; body: number; crew: number; x: number; z: number }   // a ship died with people aboard
  | { k: 'forged'; body: number; file: number }
  | { k: 'redirect'; from: number; to: number }
  | { k: 'hop'; from: number; to: number }
  | { k: 'fall'; body: number }
  | { k: 'trace' ; body: number }
  | { k: 'flare' }
  | { k: 'scorch' }
  | { k: 'gate' }
  | { k: 'wave' }
  | { k: 'combo'; id: ComboId; body: number }
  | { k: 'dead' }
  | { k: 'jumped' };

export type Cause = 'shot' | 'ram' | 'boom' | 'flare' | 'entry' | 'link';
