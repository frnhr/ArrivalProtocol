import { div } from './dom';
import type { Box, Circle } from './layout';

/** What a thing on screen is, in at most ten words, and the key that does the same. `more`: what is special about this one. */
export interface Tip { title: string; text: string; key?: string; more?: string }

const WIDTH = 218;                                       // same as in the stylesheet
const GAP = 12;

/** A part of the bars that answers when you point at it. */
export interface Zone {
  el: HTMLElement;
  box: Box;                                              // read from the browser now and then, never in the middle of a frame
  tip(): Tip | null;
  /** Something to press: an open window never takes its place. */
  press?: boolean;
}

/** The one plate that explains what the pointer rests on. */
export class TipView {
  private readonly el: HTMLDivElement;
  private shown = '';
  private height = 60;

  constructor(parent: Element) { this.el = div('bt-tip', parent); }

  hide(): void { this.el.classList.remove('on'); }

  private fill(tip: Tip): void {
    const key = `${tip.title}|${tip.text}|${tip.key ?? ''}|${tip.more ?? ''}`;
    if (key !== this.shown) {
      this.shown = key;
      const head = document.createElement('b');
      head.textContent = tip.title;
      this.el.replaceChildren(head);
      if (tip.key) { const cap = document.createElement('kbd'); cap.textContent = tip.key; head.append(cap); }
      if (tip.text) this.el.append(tip.text);
      if (tip.more) div('bt-tip-more', this.el, tip.more);
      this.height = this.el.offsetHeight;                // once per text
    }
    this.el.classList.add('on');
  }

  private put(x: number, y: number): void { this.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`; }

  /** Beside a row of a window: on the side away from the hull, else under or over the window. Never over the hull it talks about. */
  beside(tip: Tip, row: Box, win: Box, hull: Circle, leftward: boolean, width: number, height: number): void {
    this.fill(tip);
    const y = Math.min(height - this.height - 8, row.y - 4);
    const right = win.x + win.w + GAP, left = win.x - GAP - WIDTH;
    const x = Math.max(8, Math.min(win.x, width - WIDTH - 8));
    const under = win.y + win.h + 10, over = win.y - this.height - 30;   // the window's tab is in between
    const outer = leftward ? left : right, inner = leftward ? right : left;
    const spots: [number, number][] = [[outer, y], [x, under], [x, over], [inner, y]];
    let best = spots[0]!, least = Infinity;
    for (const spot of spots) {
      const [sx, sy] = spot;
      if (sx < 4 || sx + WIDTH > width - 4 || sy < 4 || sy + this.height > height - 4) continue;
      const w = Math.min(sx + WIDTH, hull.x + hull.r * 1.4) - Math.max(sx, hull.x - hull.r * 1.4);
      const h = Math.min(sy + this.height, hull.y + hull.r) - Math.max(sy, hull.y - hull.r);
      const hidden = w > 0 && h > 0 ? w * h : 0;
      if (hidden < least) { least = hidden; best = spot; }
    }
    this.put(best[0], best[1]);
  }

  /** Under a bar at the top of the screen, over one at the bottom. */
  near(tip: Tip, box: Box, width: number, height: number): void {
    this.fill(tip);
    const x = Math.max(8, Math.min(width - WIDTH - 8, box.x + box.w / 2 - WIDTH / 2));
    this.put(x, box.y < height / 2 ? box.y + box.h + 8 : box.y - this.height - 8);
  }
}
