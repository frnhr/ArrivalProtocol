import type { Preview } from '../sim/preview';
import type { Action, Event, FileKind, HullKind, State } from '../sim/types';

// How the parts talk. The game loop (src/game) drives the sim; the stage (src/render) and the battle UI (src/ui) are
// told what happened and what to show, and hand back pointer positions and intents. Neither may change a State.

/** What the player is holding or pointing at. */
export type Hand =
  | { kind: 'none' }
  | { kind: 'file'; file: number }                       // carrying a file (from a window or straight off a hull)
  | { kind: 'arrow'; body: number }                      // pulling a ship's red arrowhead
  | { kind: 'ship' };                                    // pulling your own hull: fly

export interface Frame {
  state: State;
  /** 0..1 between the last tick and the next, for smooth motion. Always 0 while frozen. */
  alpha: number;
  dt: number;                                            // real seconds since the last frame
  /** 0 = time stopped, 1 = running. Eases between the two: use it for grade, sound and slow drift. */
  flow: number;
  time: number;                                          // real seconds since the battle opened
  hand: Hand;
  pointer: { x: number; y: number };                     // CSS px
  plane: { x: number; z: number };                       // the pointer on the battle plane
  hoverBody: number | null;
  hoverFile: number | null;
  preview: Preview | null;                               // what letting go now would do
}

/** 'auto' measures real frame times and steps the picture's cost down until it runs smoothly. */
export type Quality = 'auto' | 'low' | 'high';

/** A ship seen as in battle, nose to the right, on nothing: the URL of a picture 2:1, cached by the caller's arguments. */
export type Portrait = (hull: HullKind, files: readonly FileKind[], side: 'mine' | 'freed' | 'white' | 'grey') => Promise<string>;

export interface Film {
  readonly ships: number;                                // how many ships the update can take, yours not counted
  take(i: number): void;                                 // ship i goes white, its windows go out
  pushIn(): void;                                        // the camera moves in on the last ship with lights: you
  end(): void;
}

/** What the ghost hand plays: a file to a body (null: into open space), or a tap on the lit gate. */
export type Hint = { file: number; to: number | null } | 'gate';

export interface ScreenSpot { x: number; y: number; r: number; visible: boolean }

/** The 3D world. */
export interface Stage {
  readonly element: HTMLElement;
  /** Show a battle. `region` 0..3 picks sky and sun, `world` the planet: from the system's seed (node.spec.seed), as the map
   *  does it, and grey where only a derelict is left. Without it, it is the planet of the opening film. */
  open(state: State, region: number, opts?: { entry?: boolean; world?: { seed: number; dead: boolean } }): void;
  /** Called after each tick with what it produced; `before` is the state one tick earlier. */
  events(list: Event[], state: State, before: State): void;
  frame(f: Frame): void;
  bodySpot(id: number): ScreenSpot | null;               // centre and radius on screen
  fileSpot(id: number): ScreenSpot | null;               // a mounted part on its hull
  arrowSpot(body: number): ScreenSpot | null;            // the grabbable arrowhead
  toPlane(x: number, y: number): { x: number; z: number };
  toScreen(x: number, z: number, y?: number): { x: number; y: number };
  pick(x: number, y: number): { body: number | null; file: number | null; arrow: number | null; gate: boolean };
  /** Scripted camera moments. Each resolves when it is over. 'leave': the title's ship fires up and goes.
   *  After 'home' the scene keeps living until open() or idle(). */
  cue(name: 'arrive' | 'jump' | 'hop' | 'death' | 'home' | 'leave'): Promise<void>;
  /** Behind menus: a calm, slowly drifting view of a planet. `lights` = people landed, all time. With `ship`, that ship
   *  hangs at the lower left (it is body 1: ask bodySpot(1) and fileSpot) and takes bombs out of passing missiles. */
  idle(region: number, lights: number, opts?: { ship?: { hull: HullKind; files: FileKind[] } }): void;
  /** The opening film's set: a convoy of lit ships over region 0, yours among them. */
  film(): Film;
  /** Exposure of the 3D picture under a screen, 1 = full. Eases there. Highlights stay bright: this is not a grey veil. */
  dim(level: number): void;
  portrait: Portrait;
  setQuality(q: Quality): void;
  setReducedMotion(on: boolean): void;
}

/** The windows, arrows' labels, terminal and bars over a battle. */
export interface BattleUi {
  readonly element: HTMLElement;
  /** `first`: the very first battle, which hides what a newcomer cannot use yet. `place` is the system, for the terminal. */
  open(state: State, opts?: { first?: boolean; place?: string }): void;
  events(list: Event[], state: State): void;
  frame(f: Frame): void;
  /** The tile or slot under the pointer, if any: where a file would be picked up or land. */
  hit(x: number, y: number): UiHit | null;
  /** Print an action in the terminal the way a shell would say it, and return that line. */
  echo(a: Action, state: State): string;
  refuse(text: string, x: number, y: number): void;
  close(): void;
}

export type UiHit =
  | { kind: 'tile'; body: number; file: number; index: number; half: 'top' | 'bottom' }
  | { kind: 'folder'; body: number; index: number }       // an empty slot, or the window itself
  | { kind: 'chrome' };                                   // over a control: the world must not react

export interface Sound {
  unlock(): void;                                        // first gesture
  events(list: Event[], state: State): void;
  frame(f: Frame): void;                                 // flow, trace, holding
  scene(name: 'title' | 'map' | 'battle' | 'boss' | 'entry' | 'dead' | 'home', region: number): void;
  ui(name: 'hover' | 'pick' | 'drop' | 'refuse' | 'click' | 'open' | 'patch' | 'snap' | 'count' | 'type' | 'note' | 'clang'): void;
  setVolume(music: number, effects: number): void;
}
