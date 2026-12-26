// The contract between the rules, the picture, the windows and the sound. Only src/sim changes a State.
// Tiles are [x, y] with y growing towards the viewer; a tile is 1.5 m. Files are listed top first: files[0] is the TOP.

// PATHS (events, walkable, forecast) always begin with the tile that is left and end with the tile that is reached.
// DISTANCE is always the straight one, rounded: round(hypot(dx, dy)). Next to = 1, diagonals included. See docs/RULES.md.

export type FileKind = 'light' | 'air' | 'motor' | 'eye' | 'lock' | 'guest';
export type Order = 'dock' | 'burn';
export type Tile = readonly [number, number];
/** 0 = +x (towards the bow), 1 = +y (towards the viewer), 2 = -x, 3 = -y. */
export type Side = 0 | 1 | 2 | 3;

export interface File { id: number; kind: FileKind }

// ---------------------------------------------------------------- the deck (data, never changes during a mission)

/**
 * A deck is a text map. A letter is a floor tile of the room with that key; a space is outside the hull. There are no wall
 * tiles: a wall stands on every edge between two different letters, and between a letter and space. A door replaces the wall
 * on one such edge, a window replaces an outer wall. Stern (airlock) is at low x, bow (helm) at high x.
 */
export interface Deck {
  id: string;
  ship: string;
  map: string[];
  rooms: RoomDef[];
  doors: DoorDef[];
  windows: { at: Tile; side: Side }[];
  props: PropDef[];
  /** Where the helm is worked from: stand on or next to this tile, in the bridge. */
  helm: Tile;
}
export type RoomKind = 'airlock' | 'corridor' | 'galley' | 'cabins' | 'ward' | 'hold' | 'engine' | 'bridge' | 'office';
export interface RoomDef { key: string; id: string; name: string; kind: RoomKind }
export interface DoorDef { id: string; a: Tile; b: Tile }
/**
 * `blocks`: 'none' is decoration (walk through or over it), 'walk' is low (a table, a crate: see over it, cannot stand there),
 * 'all' is tall (a rack, a tank: blocks the line of sight too). `kind` is a piece of the interior kit; `turn` quarter turns.
 */
export interface PropDef { kind: string; at: Tile; turn: Side; blocks: 'none' | 'walk' | 'all'; size?: readonly [number, number] }

// ---------------------------------------------------------------- the mission state

export type UnitKind =
  /** One of ours, or a survivor who joined us. Acts on our turn. */
  | 'crew'
  /** Alive, not found yet, does nothing until one of ours sees them. */
  | 'survivor'
  /** A dead suit with no guest in it. A folder on the floor. */
  | 'body'
  /** A suit with a guest: walks on their turn. If `alive` is set there is still a living person inside. */
  | 'standing';

export interface Unit {
  id: string;
  /** The name tape: "OKAFOR, N." */
  name: string;
  kind: UnitKind;
  at: Tile;
  face: Side;
  files: File[];
  slots: number;
  /** Actions left this turn (ours: 2 a turn). */
  ap: number;
  rounds: number;
  /** The helmet lamp is on (needs a `light` file to shine). It can be switched only before the first action of a turn. */
  lamp: boolean;
  acted: boolean;
  /** Already took a file out of a standing suit this turn. */
  took: boolean;
  /** HOLD is set: fires at the first standing suit that moves in sight. */
  hold: boolean;
  /** Turns left to live without air; null while breathing. */
  breath: number | null;
  /** Standing with a living person inside: turns left before they die. Otherwise null. */
  alive: number | null;
  /** On this ship's manifest (not one of ours). */
  manifest: boolean;
  /** Was one of ours once (in this campaign). */
  ours: boolean;
  /** Shot through: can never stand again. */
  wrecked: boolean;
  /** Has the desk identified them yet? Until then the manifest says UNACCOUNTED. */
  found: boolean;
  /** Which suit to draw. */
  look: SuitLook;
  // --- what a standing suit has in mind
  aware: boolean;
  goal: Tile | null;
  called: boolean;
  /** Actions this unit loses on its next turn (vented). */
  stalled: number;
  // --- what the desk knows of them
  /** On the desk's screen right now. Always true for our own. */
  inSight: boolean;
  /** What the desk last saw them as, and where; null until first seen. */
  last: ManifestStatus | null;
  lastAt: Tile | null;
  /** Tiles of an interrupted walk that can still be walked for nothing. Halves are possible during a burn. */
  free: number;
  /** Was alive when the mission began: counts as a loss if they do not come home. */
  lived: boolean;
  /** Seated (see UnitSpec): does nothing on their turn. */
  still?: boolean;
  /** The turn in which it last threw a lock to the floor: the next one cannot be put on it straight away. */
  threw?: number;
}
export type ManifestStatus = 'ALIVE' | 'DEAD' | 'STANDING' | 'UNACCOUNTED';
export type SuitLook = 'team' | 'crew' | 'rigger' | 'lampless' | 'survivor';

export interface Room {
  id: string;
  files: File[];
  slots: number;
  /** Turns until the pressure is up after `air` was put in; 0 = whatever the folder says. */
  filling: number;
  /** One of ours has been in it or seen into it. */
  seen: boolean;
}
export interface Door { id: string; open: boolean }

export type FolderRef = { unit: string } | { room: string } | { cage: true };

export interface State {
  deck: Deck;
  seed: number;
  /** Random numbers drawn so far: shots are decided by seed and count, never by reloading. */
  rolls: number;
  /** The id the next copied guest gets. */
  nextFile: number;
  turn: number;
  /** Turns left, this one included. At 0 the ship is past the point of no return. */
  clock: number;
  phase: 'ours' | 'theirs' | 'over';
  units: Unit[];
  rooms: Room[];
  doors: Door[];
  cage: File[];
  cageSlots: number;
  order: Order | null;
  /** The turn the order was given in. */
  orderTurn: number | null;
  /** The sun through the windows: lit while (turn + sunPhase) % sunCycle < sunOn. sunCycle 0 = never. */
  sunPhase: number; sunCycle: number; sunOn: number;
  /** What the desk knows, one entry per tile (index y * width + x). */
  visible: boolean[];
  explored: boolean[];
  /** Standing suits the desk has seen and lost: where they were, and every tile they could be on now. */
  lost: { unit: string; at: Tile; turn: number; could: number[] }[];
  rules: Rules;
  result: Result | null;
}
/** Numbers that upgrades and later ships change. */
export interface Rules { rounds: number; reach: number; walk: number; perMotor: number; lampRange: number; burnTurns: number; breath: number; hold: boolean; rollCall: number; signing: boolean; /** After `dock`, this many turns must pass before RIDE IN; the clock running out docks her anyway. Missing = 0. */ dockTurns?: number; burns?: number; close?: number; perTile?: number; grabs?: number; rush?: boolean; lockRest?: boolean }

export interface Result {
  end: 'docked' | 'burned' | 'lost';
  /** Units that came home alive, by id. */
  home: string[];
  dead: string[];
  /** Files that came home in suits and rooms: the whole ship after `dock`, only the airlock after `burn`. No guests. */
  files: FileKind[];
  /** Guests brought in the cage. */
  caged: number;
  /** Names of suits (or rooms) with a guest that came aboard the station: the whole ship after `dock`, the airlock after `burn`. */
  docked: string[];
}

// ---------------------------------------------------------------- what the player can do

export type Action =
  | { t: 'walk'; who: string; to: Tile }
  | { t: 'file'; who: string; file: number; to: FolderRef; index?: number }
  | { t: 'shoot'; who: string; target: string }
  | { t: 'hold'; who: string }
  | { t: 'lamp'; who: string; on: boolean }
  | { t: 'door'; who: string; door: string }
  | { t: 'order'; who: string; order: Order }
  | { t: 'end' }
  /** After `dock`: stop here and ride her in. */
  | { t: 'ride' };

// ---------------------------------------------------------------- what happened, in order, for the picture and the sound

export type Event =
  /** One walk may come as several events, cut where a door opens or somebody comes into sight. `seen` false: not on the desk's screen, not for the log. */
  | { t: 'walk'; who: string; path: Tile[]; seen: boolean }
  | { t: 'door'; door: string; open: boolean }
  | { t: 'lamp'; who: string; on: boolean }
  /** A file changed folder. `by` is the hand that did it (one of ours, or a standing suit). */
  | { t: 'file'; file: File; from: FolderRef; to: FolderRef; by: string | null; how: 'move' | 'steal' | 'taken' | 'drop' }
  | { t: 'gone'; file: File; from: FolderRef }
  | { t: 'shot'; who: string; target: string; odds: number; hit: boolean; burned: File[]; heard: string[] }
  /** A standing suit went down. */
  | { t: 'fall'; who: string; why: 'shot' | 'pulled' }
  /** A guest was copied into someone: they stand up. */
  | { t: 'sign'; who: string; by: string }
  /** One of ours, or a survivor, got their body back. */
  | { t: 'back'; who: string }
  | { t: 'vent'; room: string }
  | { t: 'fill'; room: string }
  | { t: 'breath'; who: string; left: number | null }
  | { t: 'dead'; who: string; why: 'air' | 'guest' | 'left' | 'shot' }
  /** First sight of someone (or of someone lost). */
  | { t: 'see'; who: string; by: string; first: boolean }
  | { t: 'lost'; who: string }
  /** An unseen standing suit is now heard in this room. The desk does not know who it is: never show the name. */
  | { t: 'hear'; room: string; who: string }
  /** It turns its head: it knows now. */
  | { t: 'aware'; who: string; of: string }
  | { t: 'called'; who: string }
  | { t: 'join'; who: string }
  | { t: 'hold'; who: string }
  | { t: 'order'; order: Order }
  | { t: 'sun'; lit: boolean }
  | { t: 'turn'; whose: 'ours' | 'theirs'; turn: number; clock: number }
  | { t: 'over'; result: Result };

export interface Step { state: State; events: Event[] }

/** What the desk can honestly promise: computed on what it knows, by the same code that runs the turn. */
export interface Forecast {
  /** One entry for each suit in sight that will move or do something; `victim` is null when it only walks. */
  threats: { by: string; path: Tile[]; victim: string | null; takes: File[]; signs: boolean }[];
  /** Files each of our people will have left after their turn, by unit id. */
  left: Record<string, File[]>;
  /** Rooms in which a shot fired now would be heard. */
  heard: string[];
  /** People who run out of air in this many turns if nothing changes, the current one included. */
  choking: Record<string, number>;
  /** Set for a shot: the picture above is the one after a hit. The odds say how likely that is. */
  ifHit: boolean;
}

// ---------------------------------------------------------------- how a mission begins (written by src/story, read by src/sim)

export interface UnitSpec {
  id: string;
  name: string;
  kind: 'survivor' | 'body' | 'standing';
  at: Tile;
  face: Side;
  files: FileKind[];
  look: SuitLook;
  /** For one of ours who was lost earlier (last mission). */
  ours?: boolean;
  /** Seated: a standing suit that never walks, takes, signs or answers a call (the duty office). Its files can be taken as usual. */
  still?: boolean;
}
export interface MissionSetup {
  deck: Deck;
  seed: number;
  clock: number;
  rules: Rules;
  cageSlots: number;
  team: { id: string; name: string; files: FileKind[]; at: Tile; face: Side }[];
  units: UnitSpec[];
  /** Files in each room, top first, by room id. */
  rooms: Record<string, FileKind[]>;
  sun: { phase: number; cycle: number; on: number };
}
