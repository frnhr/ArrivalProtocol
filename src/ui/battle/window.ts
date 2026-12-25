import { BEAT } from '../../sim/files';
import { closed, isWhite } from '../../sim/step';
import type { Body, HullKind, State } from '../../sim/types';
import { div, kick, setText, svg } from './dom';
import type { Box, Placed } from './layout';
import { bodyTitle } from './names';
import { Tile, type Outlook } from './tile';

export type Theme = 'mine' | 'white' | 'freed' | 'plain';
export const themeOf = (s: State, b: Body): Theme =>
  b.id === s.youBody ? 'mine' : isWhite(b) ? 'white' : b.freed ? 'freed' : 'plain';

/** These are too small and too many for a full window: icons only, until you point at them. */
const MINI: ReadonlySet<HullKind> = new Set(['drone', 'missile', 'rock', 'loose']);

const FULL = { w: 157, row: 26, hollow: 8, tab: 20, pad: 3 };
const SMALL = { w: 30, wide: 142, row: 25, hollow: 6, tab: 0, pad: 2 };
const MINE = { w: 212, row: 33, tab: 25, pad: 4 };
/** With this many slots your own folder shrinks its rows so that it does not climb over the battle. */
const TALL = 7;

const JOLTS = ['thunk', 'shake', 'quake'] as const;
const VEILS = ['popped', 'wiped', 'infected'] as const;
type Jolt = typeof JOLTS[number];
type Veil = typeof VEILS[number];

const CRACKS = ['M0 22L34 30 52 12 70 44 100 38', 'M52 12L58 0', 'M34 30L26 62 44 78 38 100', 'M70 44L64 70 82 100', 'M44 78L64 70'];

/** The folder window of one body. Its geometry is kept in numbers, so hit tests never ask the browser for a layout. */
export class FolderWindow implements Placed {
  readonly el: HTMLDivElement;
  readonly box: HTMLDivElement;
  readonly mini: boolean;
  readonly tiles = new Map<number, Tile>();
  // Placed: what the layout reads and writes.
  ax = 0; ay = 0; ar = 0; w: number; h = 0; spot = -1; x = 0; y = 0;
  /** Where it is drawn: chases x, y. */
  sx = NaN; sy = NaN;
  expanded = false;
  visible = true;
  theme: Theme | null = null;
  private readonly rowH: number;
  private readonly hollowH: number;
  private readonly tabH: number;
  private readonly pad: number;
  private readonly title: HTMLSpanElement;
  private readonly nap: HTMLSpanElement;
  private readonly crew: HTMLDivElement;
  private readonly crewCount: HTMLSpanElement;
  private readonly ttl: HTMLDivElement;
  private readonly list: HTMLDivElement;
  private readonly hollows: HTMLDivElement;
  private readonly insert: HTMLDivElement;
  private readonly crack: SVGSVGElement;
  private readonly crackAt: HTMLDivElement;
  private files = 0;
  private slots = 0;
  private insertRow = -1;

  constructor(readonly id: number, b: Body, readonly mine: boolean, parent: Element) {
    this.mini = !mine && MINI.has(b.hull);
    const size = mine ? MINE : this.mini ? SMALL : FULL;
    this.rowH = mine && b.slots > TALL ? 27 : size.row;
    this.hollowH = mine ? this.rowH : (size as typeof FULL).hollow;
    this.tabH = size.tab;
    this.pad = size.pad;
    this.w = size.w;
    this.el = div(`bt-win${mine ? ' mine' : ''}${this.mini ? ' mini' : ''}`, parent);
    this.el.style.setProperty('--row', `${this.rowH}px`);
    this.box = div('bt-box', this.el);
    const tab = div('bt-tab', this.box);
    this.title = document.createElement('span');
    this.nap = document.createElement('span');
    this.nap.className = 'bt-nap';
    tab.append(this.title, this.nap);
    this.crew = div('bt-crew', this.box);
    this.crew.innerHTML = '<i></i>';
    this.crewCount = document.createElement('span');
    this.crew.append(this.crewCount);
    this.ttl = div('bt-ttl', this.box);
    this.list = div('bt-files', this.box);
    this.hollows = div('bt-hollows', this.list);
    this.insert = div('bt-insert', this.list);
    div('bt-bubble', this.box);
    this.crack = svg('svg', this.box, 'bt-crack');
    this.crack.setAttribute('viewBox', '0 0 100 100');
    this.crack.setAttribute('preserveAspectRatio', 'none');
    for (const d of CRACKS) svg('path', this.crack).setAttribute('d', d);
    this.crackAt = div('bt-crackat', this.box);
  }

  sync(s: State, b: Body, look: Outlook, entering: Map<number, string>, deathAt: number | undefined): void {
    const theme = themeOf(s, b), on = this.el.classList;
    if (theme !== this.theme) { this.theme = theme; this.el.dataset['theme'] = theme; }
    setText(this.title, bodyTitle(s, b));
    setText(this.nap, b.asleep > 0 ? `z ${Math.ceil(b.asleep / BEAT)}` : '');
    on.toggle('asleep', b.asleep > 0);
    on.toggle('closed', closed(b));
    on.toggle('crewed', b.crew > 0 && !this.mini);
    setText(this.crewCount, String(b.crew));
    // A hull that is going to fall says so; a missile's own long fuse is nobody's business.
    const falling = b.ttl !== null && b.ttl <= (b.hull === 'missile' ? 4 : 14) * BEAT;
    on.toggle('falling', falling);
    if (falling) setText(this.ttl, String(Math.ceil(b.ttl! / BEAT)));
    this.ttl.classList.toggle('soon', falling && b.ttl! <= 3 * BEAT);
    on.toggle('dies', deathAt !== undefined);
    if (deathAt !== undefined) setText(this.crackAt, String(Math.ceil(deathAt / BEAT)));

    for (const [id, t] of this.tiles) {
      if (b.files.some((f) => f.id === id)) continue;
      t.el.remove();
      this.tiles.delete(id);
    }
    b.files.forEach((f, i) => {
      let t = this.tiles.get(f.id);
      if (!t) {
        t = new Tile(f);
        this.tiles.set(f.id, t);
        const how = entering.get(f.id);
        if (how) t.el.classList.add(how);
        this.list.append(t.el);
      }
      t.setRow(i, this.rowH);
      t.sync(s, b, i, look);
    });
    if (this.files !== b.files.length || this.slots !== b.slots) {
      this.files = b.files.length;
      this.slots = b.slots;
      const empty = b.slots - b.files.length;
      this.hollows.innerHTML = '<i></i>'.repeat(empty);
      this.hollows.style.transform = `translateY(${b.files.length * this.rowH}px)`;
      const inner = b.files.length * this.rowH + empty * this.hollowH;
      this.list.style.height = `${inner + 2 * this.pad}px`;
      this.h = this.tabH + inner + 2 * this.pad;
    }
  }

  /** The line that shows where a held file would go in; -1 hides it. */
  setInsert(row: number): void {
    if (row === this.insertRow) return;
    this.insertRow = row;
    this.insert.classList.toggle('on', row >= 0);
    if (row >= 0) this.insert.style.transform = `translateY(${this.rowTop(row) - this.tabH}px)`;
  }

  private rowTop(row: number): number {
    return this.tabH + this.pad + Math.min(row, this.files) * this.rowH + Math.max(0, row - this.files) * this.hollowH;
  }

  /** An expanded mini window grows away from its hull. */
  private grown(out: Box): Box {
    const extra = this.mini && this.expanded ? SMALL.wide - this.w : 0;
    out.w = this.w + extra;
    out.h = this.h;
    out.x = this.sx - (this.leftward() ? extra : 0);
    out.y = this.sy;
    return out;
  }

  leftward(): boolean { return this.ax > this.x + this.w / 2; }

  /** Screen box of a row, for flying tiles and effects. */
  rowBox(row: number): Box {
    const b = this.grown({ x: 0, y: 0, w: 0, h: 0 });
    return { x: b.x + this.pad, y: b.y + this.rowTop(row), w: b.w - 2 * this.pad, h: this.rowH - 2 };
  }

  private readonly probe: Box = { x: 0, y: 0, w: 0, h: 0 };

  /** Which row of the window is at a screen point, or null when the point is outside. */
  at(px: number, py: number): { row: number; tile: boolean; half: 'top' | 'bottom' } | null {
    const b = this.grown(this.probe), slack = this.mini ? 3 : 0;
    if (!this.visible || px < b.x - slack || px > b.x + b.w + slack || py < b.y - slack || py > b.y + b.h + slack) return null;
    const y = py - b.y - this.tabH - this.pad;
    if (y < 0 && !this.mini) return { row: 0, tile: false, half: 'top' };
    const row = Math.min(Math.max(0, Math.floor(y / this.rowH)), this.files);
    if (row >= this.files) {
      if (this.mini && this.files > 0) return { row: this.files - 1, tile: true, half: 'bottom' };
      return { row: this.files, tile: false, half: 'top' };
    }
    return { row, tile: true, half: y - row * this.rowH < this.rowH / 2 ? 'top' : 'bottom' };
  }

  /** Take a tile's element out of the window, so an effect can finish it off. */
  detach(file: number): { el: HTMLElement; box: Box } | null {
    const t = this.tiles.get(file);
    if (!t) return null;
    const box = this.rowBox(t.row);
    this.tiles.delete(file);
    t.el.remove();
    return { el: t.el, box };
  }

  /** Play a one-shot: a jolt of the whole box, or something that passes over its face. The last one of a group wins. */
  kick(animation: Jolt | Veil): void {
    const group: readonly string[] = (JOLTS as readonly string[]).includes(animation) ? JOLTS : VEILS;
    this.box.classList.remove(...group);
    kick(this.box, animation);
  }
}
