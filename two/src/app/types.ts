// The contract between the app (src/app), the 3D deck (src/view), the windows (src/ui) and the sound (src/audio).
import type { Action, Deck, Event, FileKind, FolderRef, Forecast, Order, Result, State, Tile } from '../sim/types';

// ---------------------------------------------------------------- the 3D deck

export type Pick =
  | { t: 'tile'; at: Tile }
  | { t: 'unit'; id: string }
  | { t: 'door'; id: string }
  | { t: 'helm' }
  | null;

/** What the player is pointing at or about to do; the deck view draws it (thin pale marks on the floor, never glowing carpets). */
export interface Hover {
  /** The person acting. */
  who: string | null;
  /** Where they could walk with one action, and the path to the hovered tile. */
  walk: { tiles: Tile[]; path: Tile[] | null } | null;
  /** The hovered or dragged-over thing. */
  over: Pick;
  /** A line from a hand to the folder being read or dragged to. */
  link: { from: string; to: FolderRef } | null;
  /** The aim line with its odds. */
  aim: { from: string; to: string; odds: number } | null;
  forecast: Forecast | null;
}

/** src/view: `createDeckView(renderer, host)`. It draws only what the desk knows (state.visible, state.explored, state.lost). */
export interface DeckView {
  load(state: State): Promise<void>;
  /** Snap everything to this state (after load, undo or a skipped playback). */
  sync(state: State): void;
  /** Act out the events in order. Resolves when the last one is done; `skip()` makes it hurry. Calls onEvent at the moment each one shows. */
  play(events: Event[], after: State, onEvent: (e: Event) => void): Promise<void>;
  skip(): void;
  /** No camera shots at all: everything is played in the tactical view. */
  setCalm?(b: boolean): void;
  setHover(h: Hover): void;
  select(who: string | null): void;
  pick(clientX: number, clientY: number): Pick;
  /** Screen position of a thing, for labels and hairlines; null when off screen. */
  project(of: Pick): { x: number; y: number; behind: boolean } | null;
  focus(of: Pick): void;
  turn(quarter: 1 | -1): void;
  zoom(delta: number): void;
  pan(dx: number, dy: number): void;
  /** The small helmet picture of the selected person: a canvas the windows place in the page. */
  helmet: HTMLCanvasElement;
  setQuality(q: Quality): void;
  update(dt: number): void;
  /** Paints what update() prepared (the stage calls it after update). */
  render(): void;
  dispose(): void;
}
export type Quality = 'low' | 'medium' | 'high';

// ---------------------------------------------------------------- the windows during a mission

/** What the deck windows can ask of the app. */
export interface DeckHost {
  state(): State;
  selected(): string | null;
  select(who: string): void;
  /** Null when allowed, otherwise the reason in a few plain words. */
  why(a: Action): string | null;
  /** The forecast if this were done first (or if nothing is done, with null). */
  forecast(a: Action | null): Forecast;
  act(a: Action): Promise<void>;
  /** Undo a walk that showed nothing new; null when there is none. */
  undo: (() => void) | null;
  hover(h: Partial<Hover>): void;
  pick(x: number, y: number): Pick;
  project(of: Pick): { x: number; y: number; behind: boolean } | null;
  focus(of: Pick): void;
  helmet: HTMLCanvasElement;
  busy(): boolean;
  sound(name: UiSound): void;
  menu(): void;
  /** The windows own the pointer and the keys during a mission and pass camera moves on: Q/E, wheel (`delta` as DeckView.zoom takes it), drag on the floor (CSS pixels). */
  turn?(quarter: 1 | -1): void;
  zoom?(delta: number): void;
  pan?(dx: number, dy: number): void;
  /** Hurry the playback (any key or click while busy). */
  skip?(): void;
}
/** src/ui/deck: `createDeckUi(root, host)`. */
export interface DeckUi {
  /** The state changed (after each played event and at the end). */
  sync(): void;
  event(e: Event): void;
  /** One line of help, eight words at most; null clears it. */
  prompt(text: string | null): void;
  update(dt: number): void;
  dispose(): void;
}
export type UiSound = 'hover' | 'pick' | 'drop' | 'deny' | 'key' | 'confirm' | 'open' | 'close' | 'tick';

// ---------------------------------------------------------------- the campaign (src/story)

export interface Person { id: string; name: string; job: string; missions: number; status: 'ready' | 'dead' | 'standing'; since?: string }
export type UpgradeId = 'round' | 'cage' | 'file' | 'burn' | 'reach' | 'lamp';
export interface Campaign {
  v: 1;
  seed: number;
  watch: number;
  ship: number;
  roster: Person[];
  store: FileKind[];
  upgrades: UpgradeId[];
  /** Names on guests that walked onto the station. */
  docked: string[];
  /** Lines of the Protocol read so far. */
  read: number;
  log: { ship: string; end: Result['end']; home: string[]; dead: string[]; joined: string[] }[];
  /** The mission in progress, saved every turn. */
  mission: State | null;
  /** The store as it was before this team packed, for a restart of the ship. */
  before?: FileKind[];
  confirmedAt: string;
  ending: 'black' | 'home' | null;
}
/** Everything the screens say, so that no text lives in the UI code. */
export interface ShipBrief { id: string; ship: string; kind: string; crew: number; silent: string; pass: string; lines: string[] }

// ---------------------------------------------------------------- the screens outside the deck (src/ui/screens)

export interface ScreenHost {
  campaign(): Campaign;
  /** The space picture behind and beside the windows. */
  space: SpaceShots;
  sound(name: UiSound): void;
  /** Called once at the start and at every change in the menu. The screens keep the values themselves (local storage). */
  settings?(s: Settings): void;
  /** Esc on a screen outside a mission: the app opens `menu(false)`. Without it the screens open it and take only 'resume'. */
  menu?(): void;
  /** A live picture of the three suits on `prepare`, drawn by the app inside `el`. Without it the screen draws them flat. */
  suits?(el: HTMLElement): SuitsPicture;
}
export interface Settings { volume: number; quality: Quality; /** 0.6 to 1.6, 1 = as made */ brightness: number; calm: boolean }
export interface SuitsPicture { show(team: ({ person: string; name: string; files: FileKind[] } | null)[], selected: number): void; dispose(): void }
/** Each screen resolves with the player's choice. */
export interface Screens {
  title(saved: boolean): Promise<'new' | 'continue'>;
  approach(brief: ShipBrief): Promise<void>;
  prepare(brief: ShipBrief): Promise<{ team: { person: string; files: FileKind[] }[]; store: FileKind[] }>;
  outcome(brief: ShipBrief, result: Result, change: { home: string[]; dead: string[]; joined: string[]; files: FileKind[] }): Promise<void>;
  protocol(lines: string[], choice: UpgradeId[]): Promise<UpgradeId | null>;
  ending(which: 'black' | 'home'): Promise<'again'>;
  lost(): Promise<'again'>;
  menu(inMission: boolean): Promise<'resume' | 'restart' | 'quit'>;
}
/** src/space: full-screen shots drawn with the shared renderer. */
export interface SpaceShots {
  shot(name: SpaceShotName, o: { ship: string; clamped?: boolean }): Promise<void>;
  /** True while a shot with an end (dock, burn) is still running. */
  playing(): boolean;
  update(dt: number): void;
  render(): void;
  hide(): void;
  /** The part of the window (CSS pixels) no pane covers: keep the subject in the middle of it. Null = the whole window. */
  frame?(r: { x: number; y: number; w: number; h: number } | null): void;
}
export type SpaceShotName = 'title' | 'approach' | 'telescope' | 'plot' | 'dock' | 'burn' | 'station';

// ---------------------------------------------------------------- the sound (src/audio)

/** Everything is synthesised or made from public-domain recordings. In vacuum only what goes through the boots and the suit is heard. */
export interface Sound {
  unlock(): void;
  scene(name: 'none' | 'desk' | 'space' | 'deck'): void;
  /** Where the ears are: the selected person's room has air or not, how close the nearest standing suit is, 0..1 how bad things are. */
  listen(o: {
    air: boolean; dread: number; breath: number | null; at: Tile;
    /** False when nobody is selected: then nobody breathes. Default true. */
    person?: boolean;
    /** Quarter turns of the deck view, so that left is left. Default 0. */
    quarter?: number;
  }): void;
  event(e: Event, state: State): void;
  ui(name: UiSound): void;
  /** For the space shots, at the moment it is seen. Without it the end of a mission plays its own, a few seconds after `over`. */
  cue(name: SoundCue): void;
  setVolume(v: number): void;
}
/** Thruster, docking latches, main engine on and off, the Protocol's three tones, a person's own breath stopping (the last scene). */
export type SoundCue = 'puff' | 'clamp' | 'burn' | 'cutoff' | 'call' | 'still';
export type { Action, Deck, Event, FileKind, FolderRef, Forecast, Order, Result, State, Tile };
