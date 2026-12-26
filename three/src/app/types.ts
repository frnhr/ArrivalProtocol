import type { Action, Event, Id, Sim, World } from '../sim/types';

/** The camera window (src/feed). It owns one canvas, given to it, and draws only that. It reads the world and never changes it. */
export interface Feed {
  /** What to look at. A node id: the long lens of the gateway, or its own hull camera once connected. 'self': the gateway. null: no signal. */
  look(at: Id | 'self' | null): void;
  /** Every frame, with real seconds. Follows body states with real motion: doors take time to open, a tumble slows down, an engine lights. */
  update(dt: number, w: World): void;
  event(e: Event, w: World): void;
  /** Bigger scenes for the story and the ends; resolves when over. */
  scene(name: 'boot' | 'odessa-burn' | 'odessa-lost' | 'arrived' | 'moved' | 'send' | 'erase' | 'leave', w: World): Promise<void>;
  /** Two or three short lines for the edge of the picture: what camera this is, range, light delay. */
  caption(): string[];
  quality(q: 'low' | 'medium' | 'high'): void;
  /** Frames actually drawn; it draws nothing when nothing would change or the pane is hidden. */ readonly drawn: number;
}
export type UiSound = 'key' | 'click' | 'open' | 'close' | 'pick' | 'drop' | 'no' | 'mail' | 'done' | 'money' | 'hover';
export type Mood = 'off' | 'boot' | 'desk' | 'job' | 'trace' | 'fall' | 'end';
export interface Sound {
  unlock(): void; ui(name: UiSound): void; event(e: Event, w: World): void;
  /** Every frame: beeps and music follow the trace, disks tick while something copies. */ update(dt: number, w: World): void;
  mood(m: Mood): void; volume(v: { all: number; music: number }): void;
}
/** What every pane gets. */
export interface Host {
  readonly w: World; readonly sim: Sim;
  act(a: Action): Event[]; why(a: Action): string | null;
  sound: Sound; feed: Feed;
  settings: Settings; saveSettings(): void;
  restart(): void; restore(): void;
}
export interface Settings { all: number; music: number; quality: 'low' | 'medium' | 'high'; scale: 1 | 1.15 | 1.3; calm: boolean }
/** src/ui: builds the desk inside `root`, is called every frame and after every batch of events. */
export interface Desk { update(dt: number): void; events(es: readonly Event[]): void; dispose(): void }
export type CreateDesk = (root: HTMLElement, host: Host) => Desk;
export type CreateFeed = (canvas: HTMLCanvasElement) => Feed;
export type CreateSound = () => Sound;
