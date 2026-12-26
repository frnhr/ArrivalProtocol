import { BEAT } from '../../sim/files';
import { icon } from '../icons';
import { clamp, div, setText, svg } from './dom';
import type { Tip, Zone } from './tip';

/** The trace is a burning fuse. At its end hangs the update, over the top slot of your folder. */
export class Fuse {
  readonly zone: Zone;
  private readonly el: HTMLDivElement;
  private readonly rope: SVGPathElement;
  private readonly shade: SVGPathElement;
  private readonly risk: SVGPathElement;
  private readonly ash: SVGPathElement;
  private readonly spark: SVGGElement;
  private readonly beats: HTMLSpanElement;
  private readonly points: { x: number; y: number }[] = [];
  private top = NaN;

  constructor(parent: Element) {
    this.el = div('bt-fuse', parent);
    const label = div('bt-fuse-label', this.el);
    label.append('TRACE ');
    this.beats = document.createElement('span');
    label.append(this.beats);
    const art = svg('svg', this.el);
    art.setAttribute('viewBox', '0 0 212 56');
    // Two lazy waves, then a drop onto the folder.
    for (let i = 0; i <= 60; i++) {
      const t = i / 60;
      const x = t < 0.86 ? 4 + (t / 0.86) * 182 : 186 + Math.sin(((t - 0.86) / 0.14) * (Math.PI / 2)) * 12;
      const y = t < 0.86 ? 30 + Math.sin(t * 15) * 6 : 30 + Math.sin(0.86 * 15) * 6 + ((t - 0.86) / 0.14) ** 1.6 * 10;
      this.points.push({ x, y });
    }
    const d = this.points.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
    const line = (className: string): SVGPathElement => {
      const p = svg('path', art, className);
      p.setAttribute('d', d);
      p.setAttribute('pathLength', '100');
      return p;
    };
    this.ash = line('ash');
    this.shade = line('shade');
    this.rope = line('rope');
    this.risk = line('risk');
    this.spark = svg('g', art, 'spark');
    svg('path', this.spark).setAttribute('d', 'M0-13L3-4 11-7 5 1 12 7 3 5 0 14-3 5-12 7-5 1-11-7-3-4z');
    svg('circle', this.spark).setAttribute('r', '4');
    div('bt-fuse-end', this.el).innerHTML = icon('update');
    this.zone = { el: this.el, box: { x: 0, y: 0, w: 0, h: 0 }, tip: (): Tip | null => (this.on
      ? { title: 'TRACE', text: 'Touching white ships burns this. Then update lands on you.' } : null) };
  }

  get on(): boolean { return this.el.classList.contains('on'); }

  /** `touched` = ticks the move in your hand would add. */
  frame(shown: boolean, trace: number, touched: number, max: number, bottom: number, time: number, burning: boolean): void {
    if (shown !== this.on) this.el.classList.toggle('on', shown);
    if (!shown) return;
    if (this.top !== bottom) { this.top = bottom; this.el.style.top = `${Math.round(bottom)}px`; }
    const at = clamp(trace / max, 0, 1), then = clamp((trace + touched) / max, 0, 1);
    const left = Math.max(0, Math.ceil((max - trace) / BEAT));
    setText(this.beats, String(left));
    this.el.classList.toggle('urgent', left <= 3 || (touched > 0 && then >= 1));
    this.el.classList.toggle('lands', touched > 0 && then >= 1);
    this.ash.setAttribute('stroke-dasharray', `${(at * 100).toFixed(1)} 200`);
    const rest = `0 ${(at * 100).toFixed(1)} 200`;
    this.rope.setAttribute('stroke-dasharray', rest);
    this.shade.setAttribute('stroke-dasharray', rest);
    this.risk.setAttribute('stroke-dasharray', `0 ${(at * 100).toFixed(1)} ${((then - at) * 100).toFixed(1)} 200`);
    const p = this.points[Math.round(at * (this.points.length - 1))]!;
    // It glows on while nobody pulls at the wire, and spits while somebody does.
    const size = trace > 0 ? (burning ? 0.95 : 0.6) + Math.sin(time * 31) * (burning ? 0.2 : 0.08) : 0;
    this.spark.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${((time * 200) % 360).toFixed(0)}) scale(${size.toFixed(2)})`);
  }
}
