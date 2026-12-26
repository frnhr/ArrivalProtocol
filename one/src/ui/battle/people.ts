import type { State } from '../../sim/types';
import { div, setText } from './dom';
import type { Tip, Zone } from './tip';

const CELLS = 36, ROW = 12, PER_CELL = 25;               // one little window for 25 people
const count = (n: number): string => Math.round(n).toLocaleString('en-US');

/** The score, and why you fly: everybody you saved, and a small window for those on this field, lit when they are with you. */
export class People {
  readonly zone: Zone;
  private readonly el: HTMLDivElement;
  private readonly grid: HTMLDivElement;
  private readonly total: HTMLSpanElement;
  private readonly here: HTMLSpanElement;
  private elsewhere = 0;
  private shown = 0;
  private saved = 0;
  private all = 0;
  private drawn = '';
  private printed = -1;

  constructor(parent: Element) {
    this.el = div('bt-people', parent);
    this.grid = div('bt-people-grid', this.el);
    const text = div('bt-people-text', this.el);
    this.total = document.createElement('span');
    this.here = document.createElement('small');
    text.append(this.total, this.here);
    this.zone = { el: this.el, box: { x: 0, y: 0, w: 0, h: 0 }, tip: (): Tip => ({ title: 'PEOPLE', text: this.all > this.saved
      ? 'Everyone you saved. The dark windows still need you.' : 'Everyone you saved. Bring them to Arrival.' }) };
  }

  setElsewhere(n: number): void { this.elsewhere = n; }

  open(s: State): void {
    this.read(s);
    this.shown = this.elsewhere + this.saved;
    this.drawn = '';
    this.printed = -1;
  }

  private read(s: State): void {
    this.saved = this.all = 0;
    for (const b of s.bodies) {
      this.all += b.crew;
      if (b.freed || b.id === s.youBody) this.saved += b.crew;
    }
  }

  /** People died: the number says so before it settles. */
  mourn(): void {
    this.el.getAnimations().forEach((a) => a.cancel());
    this.el.animate([{ filter: 'brightness(.35)' }, { filter: 'brightness(.35)', offset: 0.5 }, { filter: 'none' }], 1400);
  }

  frame(s: State, dt: number): void {
    this.read(s);
    const want = this.elsewhere + this.saved, gap = want - this.shown;
    if (gap !== 0) this.shown = Math.abs(gap) < 1 ? want : this.shown + Math.sign(gap) * Math.max(1, Math.abs(gap) * Math.min(1, dt * 4));
    const n = Math.round(this.shown);
    if (n !== this.printed) { this.printed = n; setText(this.total, count(n)); }
    const key = `${this.saved}/${this.all}`;
    if (key === this.drawn) return;
    this.drawn = key;
    setText(this.here, this.saved < this.all ? `${count(this.saved)} of ${count(this.all)} here` : `${count(this.all)} here`);
    const cells = Math.min(CELLS, Math.ceil(this.all / PER_CELL));
    // More people than cells: then the cells share the crowd out between them.
    const lit = this.saved === this.all ? cells : Math.min(cells - 1, Math.ceil((this.saved / Math.max(this.all, cells * PER_CELL)) * cells));
    this.grid.style.gridTemplateColumns = `repeat(${Math.min(ROW, Math.max(1, cells))}, 5px)`;
    this.grid.innerHTML = '<i class="lit"></i>'.repeat(lit) + '<i></i>'.repeat(cells - lit);
  }
}
