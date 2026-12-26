import type { Frame, Hint } from '../../game/contracts';
import { FILES } from '../../sim/files';
import type { Refusal } from '../../sim/step';
import { findFile, transferBeats } from '../../sim/step';
import type { FileInst } from '../../sim/types';
import { SIGNS } from '../icons';
import { clamp, div, setText } from './dom';
import type { Box } from './layout';
import { Tile, type Outlook } from './tile';
import type { FolderWindow } from './window';

/** Why a move cannot be made, in the hand's words. Empty: nothing worth saying. */
export const WHY: Record<Refusal, string> = {
  busy: '', gone: 'gone', bubble: 'bubble up', locked: 'locked', full: 'full', 'you-need-a-ship': 'not a ship',
  'no-engine': 'no engine', 'no-arrow': 'nothing to aim', 'not-yours': 'not yours', 'gate-dark': 'gate dark',
  'same-place': '', over: '', 'too-near': '',
};

/** Your hand, as the hint draws it: open to reach, closed to hold, one finger to press. */
const HANDS = {
  open: 'M9.2 21.5c-2.5-1.4-4.7-4.7-6.4-7.7-.9-1.6 1.2-2.9 2.4-1.6L7.3 14.4V4.7c0-1.9 2.6-1.9 2.7 0l.2 5.2.3-7c.1-1.9 2.7-1.9 2.7 0l.1 7 .9-5.9c.3-1.8 2.8-1.5 2.7.4l-.4 6.2 1.3-3.4c.7-1.7 2.9-.9 2.5.9-1 4.3-1.2 8-2.9 11.3-.7 1.4-1.6 2.1-3 2.1z',
  hold: 'M8.2 21.5c-2-1.3-3.7-3.3-4.3-6-.4-2 .2-3.7 1.7-3.9l.9.2V10c0-1.9 2.5-2.2 3-.6.2-1.9 2.7-2.1 3.1-.2.4-1.7 2.7-1.7 3 .2.6-1.4 2.7-1.1 2.8.7l.2 5c0 2.7-.8 5-2.2 6.4z',
  tap: 'M9.2 21.5c-2.5-1.4-4.7-4.7-6.4-7.7-.9-1.6 1.2-2.9 2.4-1.6L7.3 14.4V3.7c0-1.9 2.7-1.9 2.7 0V10c.5-1.4 2.6-1.3 2.9.2.5-1.3 2.5-1.1 2.8.4.6-1.1 2.5-.8 2.6.8.2 3.5-.3 6.6-1.5 8.9-.5 1.2-1.3 2-2.5 2z',
};
const handSvg = (kind: keyof typeof HANDS): string => `<svg class="${kind}" viewBox="0 0 24 24" width="42" height="42"><path fill="#3fe0ff" stroke="#04121c" stroke-width="1.5" stroke-linejoin="round" d="${HANDS[kind]}"/></svg>`;

/** What follows the pointer: the file in your hand, and what letting go would cost. */
export class HandView {
  private readonly card: HTMLDivElement;
  private readonly cost: HTMLDivElement;
  private readonly costBeats: HTMLDivElement;
  private readonly costCount: HTMLSpanElement;
  private readonly why: HTMLDivElement;
  private held: number | null = null;
  private tilt = 0;
  private lastX = 0;
  private shownCost = '';

  constructor(parent: Element) {
    this.card = div('bt-card', parent);
    this.card.dataset['theme'] = 'mine';
    this.cost = div('bt-cost', parent);
    this.costBeats = div('bt-cost-beats', this.cost);
    this.costCount = document.createElement('span');
    this.costCount.className = 'bt-cost-count';
    this.cost.append(this.costCount);
    div('bt-danger', this.cost).innerHTML = SIGNS.skull;
    this.why = div('bt-why', this.cost);
  }

  hide(): void {
    this.card.classList.remove('on');
    this.cost.classList.remove('on');
    this.held = null;
  }

  /** `over` is the window the file would go into, `size` the screen. */
  frame(f: Frame, look: Outlook, over: FolderWindow | null, size: { width: number; height: number; compact: boolean }): void {
    const { hand, pointer, preview } = f;
    if (hand.kind === 'none') { if (this.held !== null || this.cost.classList.contains('on')) this.hide(); return; }
    let own = 0;
    if (hand.kind === 'file') {
      const at = findFile(f.state, hand.file);
      const file = at?.file ?? (f.state.act?.lifted?.id === hand.file ? f.state.act.lifted : null);
      if (!file) { this.hide(); return; }
      if (at) own = transferBeats(at.body, at.index);
      if (this.held !== file.id) this.pick(file);
    } else if (this.held !== null) { this.held = null; this.card.classList.remove('on'); }

    // The card swings a little behind the pointer, like something you really hold.
    const speed = clamp((pointer.x - this.lastX) / Math.max(f.dt, 0.008) / 90, -14, 14);
    this.lastX = pointer.x;
    this.tilt += (speed - this.tilt) * Math.min(1, f.dt * 10);
    const flip = pointer.x > size.width - 230;
    // A finger hides what is under it, so there the card rides above.
    const below = size.compact ? pointer.y < 110 : pointer.y < size.height - 110;
    let x = flip ? pointer.x - 162 : pointer.x + 14, y = below ? pointer.y + 12 : pointer.y - 84, back = false;
    // The rows the file is about to land in matter more than the card: it goes away, and only the price stays, on the other side.
    const covers = over !== null && x < over.left + over.wide + 8 && x + 158 > over.left - 8 && y < over.top + over.tall + 8 && y + 74 > over.top - 8;
    if (over && covers) {
      const right = over.left + over.wide;
      back = pointer.x < over.left || right + 150 > size.width;
      x = back ? Math.min(pointer.x - 18, over.left - 12) : Math.max(pointer.x + 20, right + 12);
      y = clamp(over.top + over.tall / 2 < pointer.y ? pointer.y + 4 : pointer.y - 46, 4, size.height - 40);
    }
    this.card.classList.toggle('away', covers);
    const cx = Math.round(x), cy = Math.round(y);
    if (hand.kind === 'file') this.card.style.transform = `translate(${cx}px, ${cy}px) rotate(${(this.tilt - 2).toFixed(1)}deg)`;

    const why = preview && !preview.ok && preview.why ? WHY[preview.why] : '';
    const dig = preview?.ok ? preview.dig : 0;
    const beats = preview?.ok ? preview.beats : why ? 0 : own;
    this.cost.classList.toggle('on', beats > 0 || why !== '');
    const key = `${dig}/${beats}/${why}`;
    if (key !== this.shownCost) {
      this.shownCost = key;
      this.costBeats.innerHTML = '<i class="dig"></i>'.repeat(dig) + '<i></i>'.repeat(Math.max(0, beats - dig));
      setText(this.costCount, beats ? String(beats) : '');
      setText(this.why, why);
      this.cost.classList.toggle('no', why !== '');
    }
    // Before a target is chosen the price is only the file's own size.
    this.cost.classList.toggle('idle', !preview?.ok && why === '');
    this.cost.classList.toggle('dead', preview?.dead ?? false);
    this.card.classList.toggle('no', why !== '');
    this.card.classList.toggle('dead', preview?.dead ?? false);
    this.card.classList.toggle('burns', hand.kind === 'file' && (look.burns.has(hand.file)));
    const lift = hand.kind === 'file' && !covers ? 44 : 6;
    this.cost.style.transform = `translate(${cx}px, ${cy + lift}px)${back ? ' translateX(-100%)' : ''}`;
  }

  private pick(file: FileInst): void {
    this.held = file.id;
    this.tilt = 0;
    const tile = new Tile(file);
    const size = FILES[file.kind].size;
    tile.el.querySelector('.bt-dots')!.innerHTML = '<i></i>'.repeat(size);
    this.card.replaceChildren(tile.el);
    this.card.classList.add('on');
  }
}

/** One more thing the hand can show, and the interface itself offers it: turning a ship's arrow on another ship. */
export interface ArrowHint { arrow: number; to: number }
const ARROW = '<svg viewBox="0 0 28 28" width="42" height="42"><path fill="#ff3b4e" stroke="#04121c" stroke-width="1.5" stroke-linejoin="round" d="M27 14L7 3.5l5 10.5-5 10.5z"/></svg>';

/** A hint: your own hand, in outline, does it once and again, and says nothing. */
export class Demo {
  hint: Hint | ArrowHint | null = null;
  private readonly card: HTMLDivElement;
  private readonly hand: HTMLDivElement;
  private readonly ring: HTMLDivElement;
  private clock = 0;
  private readonly a: Box = { x: 0, y: 0, w: 0, h: 0 };
  private readonly b: Box = { x: 0, y: 0, w: 0, h: 0 };

  constructor(parent: Element) {
    this.card = div('bt-demo', parent);
    this.card.dataset['theme'] = 'mine';
    this.ring = div('bt-demo-ring', parent);
    this.hand = div('bt-demo-hand', parent);
    this.hand.innerHTML = handSvg('open') + handSvg('hold') + handSvg('tap');
  }

  start(hint: Hint | ArrowHint, file: FileInst | null): void {
    const now = this.hint;
    if (now === hint || (now && now !== 'gate' && hint !== 'gate' && 'file' in now && 'file' in hint && now.file === hint.file && now.to === hint.to)) return;
    this.stop();
    this.hint = hint;
    this.clock = 0;
    this.card.replaceChildren();
    if (file) this.card.append(new Tile(file).el);
    const arrow = hint !== 'gate' && 'arrow' in hint;
    this.card.classList.toggle('arrow', arrow);
    if (arrow) this.card.innerHTML = ARROW;
  }

  stop(): void {
    this.hint = null;
    this.card.classList.remove('on');
    this.hand.classList.remove('on');
    this.ring.classList.remove('on');
  }

  private pose(name: keyof typeof HANDS, x: number, y: number, alpha: number): void {
    this.hand.classList.add('on');
    this.hand.dataset['pose'] = name;
    this.hand.style.opacity = alpha.toFixed(2);
    this.hand.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }

  /** `a` = the file's tile, `b` = where it should land. */
  drag(dt: number, a: Box, b: Box): void {
    this.clock = (this.clock + dt) % 2.8;
    const t = this.clock;
    // Reach (0-0.5), close, drag (0.7-1.8), open, fade.
    const k = ease((t - 0.7) / 1.1), reach = 1 - ease(t / 0.5);
    const x = a.x + (b.x - a.x) * k, y = a.y + (b.y - a.y) * k - Math.sin(k * Math.PI) * 26;
    const alpha = Math.min(clamp(t / 0.25, 0, 1), clamp((2.45 - t) / 0.35, 0, 1)), holding = t > 0.58 && t < 1.92;
    this.card.classList.add('on');
    this.card.style.opacity = holding ? (alpha * 0.92).toFixed(2) : '0';
    this.card.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(-2deg)`;
    this.pose(holding ? 'hold' : 'open', x + 18 + reach * 54, y + 8 + reach * 64, alpha);
  }

  /** An arrowhead, from where it is to the ship it should point at. */
  pull(dt: number, from: { x: number; y: number }, to: { x: number; y: number }): void {
    this.a.x = from.x - 21; this.a.y = from.y - 21;
    this.b.x = to.x - 21; this.b.y = to.y - 21;
    this.drag(dt, this.a, this.b);
    (this.card.firstElementChild as SVGElement).style.transform = `rotate(${Math.atan2(to.y - from.y, to.x - from.x).toFixed(2)}rad)`;
  }

  /** One finger on the middle of `on`. */
  tap(dt: number, on: Box): void {
    this.clock = (this.clock + dt) % 1.9;
    const t = this.clock, down = t > 0.62 && t < 0.86;
    const reach = 1 - ease(t / 0.6), x = on.x + on.w / 2, y = on.y + on.h / 2;
    const alpha = Math.min(clamp(t / 0.25, 0, 1), clamp((1.75 - t) / 0.4, 0, 1));
    this.pose('tap', x - 16 + reach * 46, y - 3 + reach * 70 + (down ? 3 : 0), alpha);
    const ring = clamp((t - 0.66) / 0.6, 0, 1);
    this.ring.classList.toggle('on', ring > 0 && ring < 1);
    this.ring.style.opacity = (1 - ring).toFixed(2);
    this.ring.style.transform = `translate(${(x - 40).toFixed(1)}px, ${(y - 40).toFixed(1)}px) scale(${(0.3 + ring * 1.1).toFixed(2)})`;
  }
}

const ease = (v: number): number => { const t = clamp(v, 0, 1); return t * t * (3 - 2 * t); };

/** The file on its way: a tile that travels between windows while the beam pulls the real part. */
export class Cargo {
  private readonly el: HTMLDivElement;
  private shown: number | null = null;
  private transit = 1;
  private readonly start: Box = { x: 0, y: 0, w: 0, h: 0 };

  constructor(parent: Element) {
    this.el = div('bt-cargo', parent);
    this.el.dataset['theme'] = 'mine';
  }

  lift(file: FileInst, from: Box, ticks: number): void {
    this.shown = file.id;
    this.transit = Math.max(1, ticks);
    Object.assign(this.start, from);
    this.el.replaceChildren(new Tile(file).el);
    this.el.classList.add('on');
  }

  hide(): void {
    if (this.shown === null) return;
    this.shown = null;
    this.el.classList.remove('on');
  }

  get active(): boolean { return this.shown !== null; }

  /** Moves toward `to`, a box that may itself be moving. */
  frame(f: Frame, to: Box): void {
    const act = f.state.act;
    if (!act?.lifted) { this.hide(); return; }
    const t = clamp((this.transit - act.left - 1 + f.alpha) / this.transit, 0, 1);
    const k = t * t * (3 - 2 * t);
    const x = this.start.x + (to.x - this.start.x) * k, y = this.start.y + (to.y - this.start.y) * k - Math.sin(k * Math.PI) * 46;
    this.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${(Math.sin(t * Math.PI) * 4).toFixed(1)}deg)`;
  }
}

