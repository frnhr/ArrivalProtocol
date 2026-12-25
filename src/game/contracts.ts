import type { Preview } from '../sim/preview';
import type { Action, Event, State } from '../sim/types';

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

export interface ScreenSpot { x: number; y: number; r: number; visible: boolean }

/** The 3D world. */
export interface Stage {
  readonly element: HTMLElement;
  /** Show a battle. `region` 0..3 picks planet, sun and palette. */
  open(state: State, region: number, opts?: { entry?: boolean }): void;
  /** Called after each tick with what it produced; `before` is the state one tick earlier. */
  events(list: Event[], state: State, before: State): void;
  frame(f: Frame): void;
  bodySpot(id: number): ScreenSpot | null;               // centre and radius on screen
  fileSpot(id: number): ScreenSpot | null;               // a mounted part on its hull
  arrowSpot(body: number): ScreenSpot | null;            // the grabbable arrowhead
  toPlane(x: number, y: number): { x: number; z: number };
  toScreen(x: number, z: number, y?: number): { x: number; y: number };
  pick(x: number, y: number): { body: number | null; file: number | null; arrow: number | null; gate: boolean };
  /** Scripted camera moments. Each resolves when it is over. */
  cue(name: 'arrive' | 'jump' | 'hop' | 'death' | 'home'): Promise<void>;
  /** Behind menus: a calm, slowly drifting view of a planet. `lights` = people landed, all time. */
  idle(region: number, lights: number): void;
  setQuality(q: 'low' | 'high'): void;
  setReducedMotion(on: boolean): void;
}

/** The windows, arrows' labels, terminal and bars over a battle. */
export interface BattleUi {
  readonly element: HTMLElement;
  open(state: State): void;
  events(list: Event[], state: State): void;
  frame(f: Frame): void;
  /** The tile or slot under the pointer, if any: where a file would be picked up or land. */
  hit(x: number, y: number): UiHit | null;
  /** Print an action in the terminal the way a shell would say it. */
  echo(a: Action, state: State): void;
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
  ui(name: 'hover' | 'pick' | 'drop' | 'refuse' | 'click' | 'open' | 'patch' | 'snap' | 'count' | 'type'): void;
  setVolume(music: number, effects: number): void;
}
