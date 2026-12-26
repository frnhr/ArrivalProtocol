import { BEAT } from '../../sim/files';
import { burnsLeft, closed, isShip, isWhite } from '../../sim/step';
import type { Body, HullKind, State } from '../../sim/types';
import { SIGNS } from '../icons';
import { clamp, div, kick, setText, svg } from './dom';
import type { Box, Placed } from './layout';
import { Tile, type Outlook } from './tile';

export type Theme = 'mine' | 'white' | 'freed' | 'plain';
export const themeOf = (s: State, b: Body): Theme =>
  b.id === s.youBody ? 'mine' : isWhite(b) ? 'white' : b.freed ? 'freed' : 'plain';

/** What the windows share about the screen they are on. */
export interface View {
  width: number; height: number;
  compact: boolean;                                      // a phone on its side, or a small window
  first: boolean;                                        // the very first battle: everything stays spelled out
}

/** mine: your folder. full: names, sizes and countdowns. slim: names. mini: icons. The last two open under the pointer. */
export type Form = 'mine' | 'full' | 'slim' | 'mini';

const TINY: ReadonlySet<HullKind> = new Set(['drone', 'missile', 'rock', 'loose', 'moon']);
/** Nobody flies it, nobody is aboard: worth a word, not a window. */
const derelict = (b: Body): boolean => isShip(b) && b.hull !== 'station' && !b.freed && b.crew === 0 && !isWhite(b);

/** Below this a fight with company has no room for everybody's list, and a friend's is the one you do not read. On the way
 *  down there never is: the rubble falls where the lists would hang. */
const ROOMY = { width: 1280, height: 760 };

export function formOf(s: State, b: Body, view: View): Form {
  if (b.id === s.youBody) return 'mine';
  if (TINY.has(b.hull) || view.compact) return 'mini';
  if (b.freed && !view.first && (s.entry !== null || view.width < ROOMY.width || view.height < ROOMY.height)) return 'mini';
  return derelict(b) && !view.first ? 'slim' : 'full';
}

interface Size { w: number; row: number; hollow: number; tab: number; pad: number }
const SIZES: Record<Form, Size> = {
  mine: { w: 212, row: 33, hollow: 33, tab: 25, pad: 4 },
  full: { w: 157, row: 26, hollow: 8, tab: 20, pad: 3 },
  slim: { w: 94, row: 24, hollow: 7, tab: 0, pad: 2 },
  mini: { w: 30, row: 25, hollow: 7, tab: 0, pad: 2 },
};
const OPEN: Size = { ...SIZES.mini, w: 146 };
/** On a small screen: strips to read, and rows a finger can hit in the one that is open. */
const COMPACT_MINE: Size = { w: 136, row: 36, hollow: 8, tab: 22, pad: 3 };
const COMPACT_MINI: Size = { ...SIZES.mini, row: 24 };
const COMPACT_OPEN: Size = { ...SIZES.mini, w: 172, row: 36 };
/** With this many slots your own folder shrinks its rows so that it does not climb over the battle. */
const TALL = 7;
/** On a small screen your folder takes at most this part of the height, until you touch it. */
const MINE_SHARE = 0.6;
/** Room an open window keeps for its tab, above, and to the lower edge of the screen. */
const TAB_ROOM = 24, FOOT_ROOM = 6;
/** On a small screen an open window leaves the right edge to the buttons and the clock. */
const BUTTONS = 86;

/** The size of that counter, as the stylesheet draws it. */
const FALL = { w: 36, h: 17 };

const JOLTS = ['thunk', 'shake', 'quake'] as const;
const VEILS = ['popped', 'wiped', 'infected'] as const;
type Jolt = typeof JOLTS[number];
type Veil = typeof VEILS[number];

const CRACKS = ['M0 22L34 30 52 12 70 44 100 38', 'M52 12L58 0', 'M34 30L26 62 44 78 38 100', 'M70 44L64 70 82 100', 'M44 78L64 70'];

/** The folder window of one body. Its geometry is kept in numbers, so hit tests never ask the browser for a layout. */
export class FolderWindow implements Placed {
  readonly el: HTMLDivElement;
  readonly box: HTMLDivElement;
  readonly tiles = new Map<number, Tile>();
  // Placed: what the layout reads and writes. It places the closed window; an open one is a guest over the others.
  ax = 0; ay = 0; ar = 0; w = 0; h = 0; spot = -1; x = 0; y = 0;
  parts: readonly { x: number; y: number }[] = [];
  /** Where it is drawn: chases x, y. */
  sx = NaN; sy = NaN;
  /** Drawn large under the pointer. */
  open = false;
  visible = true;
  theme: Theme | null = null;
  private size: Size = SIZES.full;
  private openH = 0;
  /** From the place of the closed window to the corner of the open one. */
  private dx = 0;
  private dy = 0;
  private readonly title: HTMLSpanElement;
  private readonly nap: HTMLSpanElement;
  private readonly shade: HTMLSpanElement;
  private readonly heat: HTMLSpanElement;
  private readonly heatCount: HTMLSpanElement;
  private readonly crew: HTMLDivElement;
  private readonly crewCount: HTMLSpanElement;
  private readonly ttl: HTMLDivElement;
  private readonly list: HTMLDivElement;
  private readonly hollows: HTMLDivElement;
  private readonly insert: HTMLDivElement;
  private readonly crackAt: HTMLDivElement;
  private ghost: HTMLDivElement | null = null;
  private files = -1;
  private slots = 0;
  private insertRow = -1;
  private falling = false;
  private dies = false;

  constructor(readonly id: number, readonly form: Form, private readonly view: View, parent: Element) {
    this.el = div(`bt-win ${form}`, parent);
    this.box = div('bt-box', this.el);
    const tab = div('bt-tab', this.box);
    this.title = document.createElement('span');
    this.nap = document.createElement('span');
    this.nap.className = 'bt-nap';
    this.shade = document.createElement('span');
    this.shade.className = 'bt-shade';
    this.shade.innerHTML = SIGNS.shade;
    this.heat = document.createElement('span');
    this.heat.className = 'bt-heat';
    this.heat.innerHTML = SIGNS.flame;
    this.heatCount = document.createElement('span');
    this.heat.append(this.heatCount);
    tab.append(this.title, this.nap, this.shade, this.heat);
    this.crew = div('bt-crew', this.box);
    this.crew.innerHTML = '<i></i>';
    this.crewCount = document.createElement('span');
    this.crew.append(this.crewCount);
    this.ttl = div('bt-ttl', this.box);
    this.list = div('bt-files', this.box);
    this.hollows = div('bt-hollows', this.list);
    this.insert = div('bt-insert', this.list);
    div('bt-bubble', this.box);
    const crack = svg('svg', this.box, 'bt-crack');
    crack.setAttribute('viewBox', '0 0 100 100');
    crack.setAttribute('preserveAspectRatio', 'none');
    for (const d of CRACKS) svg('path', crack).setAttribute('d', d);
    this.crackAt = div('bt-crackat', this.box);
  }

  get mine(): boolean { return this.form === 'mine'; }
  /** Opens under the pointer. */
  get folded(): boolean { return this.form === 'mini' || this.form === 'slim'; }

  sync(s: State, b: Body, look: Outlook, entering: Map<number, string>, deathAt: number | undefined): void {
    const theme = themeOf(s, b), on = this.el.classList;
    if (theme !== this.theme) { this.theme = theme; this.el.dataset['theme'] = theme; }
    setText(this.title, b.name);
    setText(this.nap, b.asleep > 0 ? `z ${Math.ceil(b.asleep / BEAT)}` : '');
    on.toggle('asleep', b.asleep > 0);
    on.toggle('closed', closed(b));
    on.toggle('crewed', b.crew > 0);
    on.toggle('shaded', this.mine && look.sun > 0 && !look.sunlit.has(b.id));
    setText(this.crewCount, String(b.crew));
    // The way down: how many files the fire still takes from this hull. Red while that is more than it can lose: the
    // files over you, or all of a follower's, since an empty hull still flies until the next burn.
    const heat = b.id === s.youBody || b.freed ? burnsLeft(s, b) : 0;
    on.toggle('heated', heat > 0);
    if (heat > 0) {
      setText(this.heatCount, this.mine && !this.view.compact ? `${heat} to burn` : String(heat));
      on.toggle('short', heat > (this.mine ? b.files.findIndex((f) => f.kind === 'you') : b.files.length));
    }
    // A hull that is going to fall says so; a missile's own long fuse is nobody's business.
    const falling = b.ttl !== null && b.ttl <= (b.hull === 'missile' ? 4 : 14) * BEAT;
    this.falling = falling;
    this.dies = deathAt !== undefined;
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
    if (this.files !== b.files.length || this.slots !== b.slots) {
      this.files = b.files.length;
      this.slots = b.slots;
      this.arrange();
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
      t.setRow(i, this.size.row);
      t.sync(s, b, i, look);
    });
  }

  /** Draw it large, for the pointer that is on it. */
  setOpen(on: boolean): void {
    const can = on && (this.folded || (this.view.compact && this.mine && this.closedSize().row < COMPACT_OPEN.row));
    if (can === this.open) return;
    this.open = can;
    this.el.classList.toggle('wide', can && this.folded);
    this.arrange();
    for (const t of this.tiles.values()) t.setRow(t.row, this.size.row);
  }

  private closedSize(): Size {
    const { compact, height } = this.view;
    if (this.mine) {
      if (!compact) return this.slots > TALL ? { ...SIZES.mine, row: 27, hollow: 27 } : SIZES.mine;
      const room = height * MINE_SHARE - COMPACT_MINE.tab - COMPACT_MINE.hollow;
      return { ...COMPACT_MINE, row: clamp(Math.floor(room / Math.max(1, this.files)), 26, COMPACT_MINE.row) };
    }
    return compact ? COMPACT_MINI : SIZES[this.form];
  }

  private openSize(): Size {
    const { compact, height } = this.view;
    if (!compact) return OPEN;
    const row = Math.min(COMPACT_OPEN.row, Math.floor((height - TAB_ROOM - FOOT_ROOM - 12) / Math.max(1, this.files)));
    return this.mine ? { ...COMPACT_MINE, row } : { ...COMPACT_OPEN, row };
  }

  /** Everything that follows from how many files there are and whether the window is open. */
  private arrange(): void {
    const closedSize = this.closedSize();
    this.w = closedSize.w;
    this.h = this.heightOf(closedSize);
    this.size = this.open ? this.openSize() : closedSize;
    this.openH = this.open ? this.heightOf(this.size) : this.h;
    const { row, hollow, w } = this.size, empty = this.slots - this.files;
    this.el.style.width = `${w}px`;
    this.el.style.setProperty('--row', `${row}px`);
    this.hollows.innerHTML = '<i></i>'.repeat(empty);
    this.hollows.classList.toggle('rows', this.dashed);
    this.hollows.style.transform = `translateY(${this.files * row}px)`;
    this.hollows.style.height = `${(this.dashed ? empty * hollow : hollow) - 2}px`;
    this.list.style.height = `${this.openH - this.size.tab}px`;
    this.aimOpen();
  }

  /** Your own free slots are places to drop things, so each is drawn. Anybody else's are one line of small cells. */
  private get dashed(): boolean { return this.mine && !this.view.compact; }

  private heightOf(z: Size): number {
    const empty = this.slots - this.files;
    return z.tab + this.files * z.row + (this.dashed ? empty * z.hollow : empty > 0 ? z.hollow : 0) + 2 * z.pad;
  }

  /** An open window grows away from its hull and stays on the screen. */
  private aimOpen(): void {
    let dx = 0, dy = 0;
    if (this.open && !Number.isNaN(this.sx)) {
      if (!this.mine && this.leftward()) dx = this.w - this.size.w;
      dx = clamp(dx, 4 - this.sx, this.view.width - (this.view.compact ? BUTTONS : 4) - this.size.w - this.sx);
      dy = this.mine ? this.h - this.openH : Math.min(0, this.view.height - FOOT_ROOM - this.openH - this.sy);
      dy = Math.max(dy, Math.min(0, TAB_ROOM - this.sy));
    }
    if (dx === this.dx && dy === this.dy) return;
    this.dx = dx; this.dy = dy;
    this.box.style.left = `${dx}px`;
    this.box.style.top = `${dy}px`;
  }

  /** Once a frame, after the window moved. */
  settle(): void { if (this.open) this.aimOpen(); }

  /** The line that shows where a held file would go in; -1 hides it. */
  setInsert(row: number): void {
    if (row !== this.insertRow) this.insert.classList.toggle('on', row >= 0);
    this.insertRow = row;
    if (row >= 0) this.insert.style.transform = `translateY(${this.rowTop(row) - this.size.tab}px)`;
  }

  /** The update that a finished trace will drop on your folder, `beats` from now; 0 takes it away. */
  setGhost(beats: number): void {
    if (beats <= 0) { this.ghost?.classList.remove('on'); return; }
    if (!this.ghost) {
      this.ghost = div('bt-ghost', this.box);
      this.ghost.append(new Tile({ id: -1, kind: 'update', t: 0, n: 0 }).el);
      div('bt-ghost-at', this.ghost);
    }
    this.ghost.classList.add('on');
    setText(this.ghost.lastElementChild!, String(beats));
  }

  private rowTop(row: number): number {
    const { tab, pad, row: height, hollow } = this.size;
    return tab + pad + Math.min(row, this.files) * height + (this.dashed ? Math.max(0, row - this.files) * hollow : 0);
  }

  /** Something is about to happen to it or to a file in it. */
  get fated(): boolean {
    if (this.dies) return true;
    for (const t of this.tiles.values()) if (t.marked) return true;
    return false;
  }

  /** The counter that hangs under it while it falls. */
  fallBox(): Box { return { x: this.left, y: this.top + this.tall + 3, w: FALL.w, h: FALL.h }; }
  overFall(px: number, py: number): boolean {
    if (!this.falling || !this.visible || Number.isNaN(this.sx)) return false;
    const x = px - this.left, y = py - this.top - this.tall;
    return x >= 0 && x <= FALL.w && y > 0 && y <= FALL.h + 6;
  }

  leftward(): boolean { return this.ax > this.x + this.w / 2; }

  /** The corner and size it is drawn with now. */
  get left(): number { return this.sx + this.dx; }
  get top(): number { return this.sy + this.dy; }
  get wide(): number { return this.size.w; }
  get tall(): number { return this.openH; }

  /** Screen box of a row, for flying tiles and effects. */
  rowBox(row: number): Box {
    const { pad, w, row: height } = this.size;
    return { x: this.left + pad, y: this.top + this.rowTop(row), w: w - 2 * pad, h: height - 2 };
  }

  /** Which row of the window is at a screen point, or null when the point is outside. */
  at(px: number, py: number): { row: number; tile: boolean; half: 'top' | 'bottom' } | null {
    if (!this.visible || Number.isNaN(this.sx)) return null;
    const slack = !this.folded ? 0 : this.view.compact ? 6 : 3, { tab, pad, row: height } = this.size;
    const x = px - this.left, y0 = py - this.top;
    if (x < -slack || x > this.wide + slack || y0 < -slack || y0 > this.tall + slack) {
      // The strip it opened from still counts, or it would flicker under a pointer that rests there.
      const stays = this.open && px >= this.sx - slack && px <= this.sx + this.w + slack && py >= this.sy - slack && py <= this.sy + this.h + slack;
      return stays ? { row: 0, tile: false, half: 'top' } : null;
    }
    // Small strips are too fine for a finger: the first touch opens one, the second takes a file.
    if (this.view.compact && this.folded && !this.open) return { row: 0, tile: false, half: 'top' };
    const y = y0 - tab - pad;
    if (y < 0 && !this.folded) return { row: 0, tile: false, half: 'top' };
    const row = clamp(Math.floor(y / height), 0, this.files);
    if (row >= this.files) {
      if (this.folded && this.files > 0) return { row: this.files - 1, tile: true, half: 'bottom' };
      return { row: this.files, tile: false, half: 'top' };
    }
    return { row, tile: true, half: y - row * height < height / 2 ? 'top' : 'bottom' };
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
