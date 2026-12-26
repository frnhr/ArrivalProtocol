import { BEAT, FILES, PROGRAM_BELOW, WEAPONS } from '../../sim/files';
import { bodyById, bubbleUp, isWhite, transferBeats } from '../../sim/step';
import type { Body, FileInst, State } from '../../sim/types';
import { icon, SIGNS } from '../icons';
import { div, setText } from './dom';

/** you.ai has a face, and the face knows how you are doing. */
const FACE = '<svg viewBox="0 0 24 24" class="bt-face" aria-hidden="true">'
  + '<path fill="currentColor" d="M5 3h14a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3h-3l1 3H7l1-3H5a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z"/>'
  + '<g class="bt-eyes"><rect x="7" y="7" width="2.8" height="5" rx=".6"/><rect x="14.2" y="7" width="2.8" height="5" rx=".6"/></g>'
  + '<path class="bt-smile" d="M7.5 14.3c1.5 2.2 7.5 2.2 9 0"/><path class="bt-gasp" d="M10 14h4v3h-4z"/></svg>';

/** What is about to happen to a file, on a small plate at its edge with the beat it happens. The first that applies wins. */
type Mark = 'burn' | 'take' | 'scoop' | 'fuse' | 'sun';
const MARK_ICON: Record<Mark, string> = { burn: SIGNS.flame, take: icon('hook'), scoop: SIGNS.scoop, fuse: icon('bomb'), sun: SIGNS.sun };
/** The shortest bar a lit fuse is drawn with: a planted bomb burns three beats. */
const FUSE_PIPS = 3;

type Forecast = ReadonlyMap<number, number>;             // file id -> ticks from now

/** What the hand is about to do to the picture; the same for every tile in one frame. */
export interface Outlook {
  held: number | null;                                   // file id in the hand
  spend: number;                                         // beats that will run if you let go now
  dig: number;                                           // of which: before the held file comes loose
  burns: Forecast;
  takes: Forecast;
  scoops: Forecast;
  rmTarget: number | null;
  hover: number | null;
  sun: number;                                           // beats until a flare, while it is close enough to matter; else 0
  sunlit: ReadonlySet<number>;                           // bodies it would hit
  digBody: number | null;                                // the folder the wanted file is in
  digPast: number;                                       // and how many files on top of it are in the way
}

/** You planted it in their ship, and it is burning down. */
const fuseLit = (b: Body, f: FileInst): boolean => f.kind === 'bomb' && f.t > 0 && isWhite(b);

/** Beats until a file acts, as shown: null when it is not counting. */
export function countdown(s: State, b: Body, index: number): { left: number; total: number; filling: boolean; stalled: boolean } | null {
  const f = b.files[index]!, def = FILES[f.kind];
  if (fuseLit(b, f)) return { left: f.t / BEAT, total: Math.max(FUSE_PIPS, Math.ceil(f.t / BEAT)), filling: false, stalled: b.asleep > 0 };
  if (!def.period) return null;
  if (f.kind === 'shield') {
    return { left: (def.period * BEAT - b.bubbleDown) / BEAT, total: def.period, filling: true, stalled: b.asleep > 0 };
  }
  if (f.kind === 'update' && b.id !== s.youBody) return null;
  const rate = index > 0 && b.files[index - 1]!.kind === 'clock' ? 2 : 1;
  return {
    left: Math.max(0, f.t / BEAT / rate), total: Math.ceil(def.period / rate), filling: false,
    stalled: b.asleep > 0 || (WEAPONS.has(f.kind) && !bodyById(s, b.target)) || (f.kind === 'forge' && s.entry !== null && s.entry.count > 0),
  };
}

/** One file in a folder window. */
export class Tile {
  readonly el: HTMLDivElement;
  readonly id: number;
  row = -1;
  private readonly kind: FileInst['kind'];
  private readonly dots: HTMLDivElement;
  private readonly pips: HTMLDivElement;
  private readonly mark: HTMLDivElement;
  private readonly markIcon: HTMLSpanElement;
  private readonly markText: HTMLSpanElement;
  private shownMark: Mark | null = null;
  private place = '';
  private dotCount = -1;

  constructor(f: FileInst) {
    this.id = f.id;
    this.kind = f.kind;
    const def = FILES[f.kind];
    this.el = div(`bt-tile k-${f.kind}${PROGRAM_BELOW.has(f.kind) ? ' program' : ''}`);
    this.el.dataset.file = String(f.id);
    div('bt-ico', this.el).innerHTML = f.kind === 'you' ? FACE : icon(f.kind);
    const cut = def.name.indexOf('.');
    div('bt-name', this.el).innerHTML = `${def.name.slice(0, cut)}<em>${def.name.slice(cut)}</em>`;
    this.dots = div('bt-dots', this.el);
    this.pips = div('bt-pips', this.el);
    this.mark = div('bt-mark', this.el);
    this.markIcon = document.createElement('span');
    this.markText = document.createElement('span');
    this.mark.append(this.markIcon, this.markText);
    if (f.fresh) div('bt-new', this.el, 'NEW');
  }

  /** Move to a row; CSS slides it there. */
  setRow(row: number, height: number): void {
    const place = `${row * height}px`;
    if (row === this.row && place === this.place) return;
    this.row = row;
    this.place = place;
    this.el.style.setProperty('--y', place);             // the stylesheet moves it there; arrivals start from the row, too
    this.el.style.zIndex = String(40 - row);             // a program's tab overlaps the file it works on
  }

  sync(s: State, b: Body, index: number, look: Outlook): void {
    const f = b.files[index]!, on = this.el.classList;
    const size = transferBeats(b, index);
    if (size !== this.dotCount) {
      this.dotCount = size;
      this.dots.innerHTML = '<i></i>'.repeat(size);
    }
    const c = countdown(s, b, index);
    on.toggle('timed', c !== null);
    on.toggle('stalled', c !== null && c.stalled);
    // Red is for what is about to hurt you: a weapon pointed at you, or the update eating your folder.
    const aimedAtYou = c !== null && !c.filling && (f.kind === 'update' || (WEAPONS.has(f.kind) && b.target === s.youBody && b.id !== s.youBody));
    const spend = look.held === f.id ? look.dig : look.spend;
    if (c) {
      if (this.pips.childElementCount !== c.total) this.pips.innerHTML = '<i><b></b></i>'.repeat(c.total);
      for (let i = 0; i < c.total; i++) {
        const pip = this.pips.children[i] as HTMLElement, full = Math.max(0, Math.min(1, c.left - i));
        const fill = pip.firstElementChild as HTMLElement;
        const want = full === 1 ? '' : `scaleX(${full.toFixed(2)})`;
        if (fill.style.transform !== want) fill.style.transform = want;
        pip.classList.toggle('hot', !c.filling && !c.stalled && spend > 0 && full > 0 && i >= Math.floor(c.left - spend + 0.001));
      }
      on.toggle('last', aimedAtYou && !c.stalled && c.left <= 1);
      on.toggle('acts', !c.filling && !c.stalled && spend > 0 && c.left <= spend);
      on.toggle('charging', c.filling && c.left < c.total);
    }
    on.toggle('hostile', aimedAtYou);
    on.toggle('up', f.kind === 'shield' && bubbleUp(b));
    on.toggle('locked', index > 0 && b.files[index - 1]!.kind === 'lock' && b.id !== s.youBody);
    on.toggle('held', look.held === f.id);
    on.toggle('hover', look.hover === f.id);
    on.toggle('inway', look.digBody === b.id && index < look.digPast);
    on.toggle('doomed', look.rmTarget === f.id);
    const burnsAt = look.burns.get(f.id), takenAt = look.takes.get(f.id), scoopedAt = look.scoops.get(f.id);
    const fuse = fuseLit(b, f);
    on.toggle('lit', fuse);
    on.toggle('burns', burnsAt !== undefined);
    // Losing a file of yours is a danger; a hook taking one from the update is only news.
    on.toggle('taken', burnsAt === undefined && takenAt !== undefined);
    on.toggle('robbed', burnsAt === undefined && takenAt !== undefined && !isWhite(b));
    on.toggle('scooped', burnsAt === undefined && scoopedAt !== undefined);
    if (burnsAt !== undefined) this.setMark('burn', burnsAt / BEAT);
    else if (takenAt !== undefined) this.setMark('take', takenAt / BEAT);
    else if (scoopedAt !== undefined) this.setMark('scoop', scoopedAt / BEAT);
    else if (fuse) this.setMark('fuse', f.t / BEAT);
    else if (index === 0 && look.sun > 0 && look.sunlit.has(b.id)) this.setMark('sun', look.sun);
    else this.setMark(null, 0);
    const act = s.act;
    const order = act !== null && act.dig > 0 ? act.action : null;
    const digging = order !== null && ('exe' in order ? order.exe === f.id : 'file' in order && order.file === f.id);
    on.toggle('digging', digging);
    if (this.kind === 'you') on.toggle('scared', index === 0 || burnsAt !== undefined || takenAt !== undefined);
  }

  /** Something is about to happen to it. */
  get marked(): boolean { return this.shownMark !== null; }

  private setMark(mark: Mark | null, beats: number): void {
    if (mark !== this.shownMark) {
      this.shownMark = mark;
      this.el.classList.toggle('marked', mark !== null);
      this.mark.dataset['mark'] = mark ?? '';
      this.markIcon.innerHTML = mark ? MARK_ICON[mark] : '';
    }
    if (mark) setText(this.markText, String(Math.max(1, Math.ceil(beats))));
  }
}
