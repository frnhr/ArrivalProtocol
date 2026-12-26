import type { Event, Id } from '../sim/types';
import type { Host } from '../app/types';

export type PaneId = 'gateway' | 'running' | 'middle' | 'camera' | 'side' | 'contract';
export type MiddlePage = 'map' | 'remote' | 'board' | 'mail' | 'store' | 'news' | 'settings';
/** One page or pane. `el` fills the box it is put in and scrolls inside itself. */
export interface Pane { el: HTMLElement; /** shown in the title bar */ title(): string; update(dt: number): void; event?(e: Event): void; shown?(on: boolean): void; key?(e: KeyboardEvent): boolean }
/** What panes share. */
export interface Ui {
  host: Host;
  /** The program stuck to the cursor, by file id. */
  readonly held: Id | null; hold(file: Id | null): void;
  /** May it be used on this? For the blue hairline: call it for what is on screen when `held` changes. */
  go(page: MiddlePage): void; readonly page: MiddlePage;
  /** Node marked on the map: a contract's place, an address clicked in a log. */ mark(node: Id | null): void; readonly marked: Id | null;
  /** One line that follows the pointer or sits in the bottom bar: exactly what a click will do, or why it cannot. */ hint(s: string | null, tone?: 'plain' | 'no'): void;
  /** Address of a node like 'LU 17.404.3', made from its id. */ address(node: Id): string;
}
export type MakePane = (ui: Ui) => Pane;
