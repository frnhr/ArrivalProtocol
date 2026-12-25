import type { Frame } from '../../game/contracts';
import { FILES } from '../../sim/files';
import type { Refusal } from '../../sim/step';
import { findFile, transferBeats } from '../../sim/step';
import type { FileInst } from '../../sim/types';
import { clamp, div, setText } from './dom';
import type { Box } from './layout';
import { Tile, type Outlook } from './tile';

/** Why a move cannot be made, in the hand's words. Empty: nothing worth saying. */
const WHY: Record<Refusal, string> = {
  busy: '', gone: 'gone', bubble: 'bubble up', locked: 'locked', full: 'full', 'you-need-a-ship': 'not a ship',
  'no-engine': 'no engine', 'no-arrow': 'nothing to aim', 'not-yours': 'not yours', 'gate-dark': 'gate dark',
  'same-place': '', over: '', 'too-near': '',
};

const SKULL = '<svg viewBox="0 0 24 24"><path fill="currentColor" fill-rule="evenodd" d="M12 1.5c6 0 10 4 10 9.2 0 3.3-1.6 5.5-4 6.8V22h-3v-2.5h-1.5V22h-3v-2.5H9V22H6v-4.5c-2.4-1.3-4-3.5-4-6.8C2 5.5 6 1.5 12 1.5zM7.8 9a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2zM16.2 9a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2zM12 13.5l-1.5 3h3z"/></svg>';
const CURSOR = '<svg viewBox="0 0 24 24" width="30" height="30"><path fill="#eaf6ff" stroke="#06101a" stroke-width="1.6" stroke-linejoin="round" d="M4 2l15 11.5-6.7.800L16 21.5l-3.4 1.5-3.5-7.2L4 20z"/></svg>';

/** What follows the pointer: the file in your hand, and what letting go would cost. */
export class HandView {
  private readonly card: HTMLDivElement;
  private readonly cost: HTMLDivElement;
  private readonly costBeats: HTMLDivElement;
  private readonly costCount: HTMLSpanElement;
  private readonly danger: HTMLDivElement;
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
    this.danger = div('bt-danger', this.cost);
    this.danger.innerHTML = SKULL;
    this.why = div('bt-why', this.cost);
  }

  hide(): void {
    this.card.classList.remove('on');
    this.cost.classList.remove('on');
    this.held = null;
  }

  frame(f: Frame, look: Outlook, width: number, height: number): void {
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
    const flip = pointer.x > width - 230, below = pointer.y < height - 110;
    const cx = Math.round(flip ? pointer.x - 162 : pointer.x + 14), cy = Math.round(below ? pointer.y + 12 : pointer.y - 84);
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
    this.card.classList.toggle('burns', hand.kind === 'file' && (look.burns?.has(hand.file) ?? false));
    const lift = hand.kind === 'file' ? 44 : 6;
    this.cost.style.transform = `translate(${cx}px, ${cy + lift}px)`;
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

/** The first-time hint: a ghost hand that drags a file where it could go, over and over, and says nothing. */
export class Demo {
  private readonly el: HTMLDivElement;
  private readonly cursor: HTMLDivElement;
  private from: number | null = null;
  private to: number | null = null;
  private clock = 0;

  constructor(parent: Element) {
    this.el = div('bt-demo', parent);
    this.el.dataset['theme'] = 'mine';
    this.cursor = div('bt-demo-cursor', parent);
    this.cursor.innerHTML = CURSOR;
  }

  start(fromFile: number, toBody: number | null, file: FileInst | null): void {
    if (this.from === fromFile && this.to === toBody) return;
    this.from = fromFile;
    this.to = toBody;
    this.clock = 0;
    this.el.replaceChildren();
    if (file) this.el.append(new Tile(file).el);
  }

  stop(): void {
    this.from = null;
    this.el.classList.remove('on');
    this.cursor.classList.remove('on');
  }

  get target(): { file: number; body: number | null } | null {
    return this.from === null ? null : { file: this.from, body: this.to };
  }

  /** `a` = the file's tile, `b` = where it should land. */
  frame(dt: number, a: Box, b: Box): void {
    this.clock = (this.clock + dt) % 2.6;
    const t = this.clock;
    // Reach (0-0.45), press, drag (0.6-1.6), let go, fade.
    const drag = clamp((t - 0.6) / 1, 0, 1), k = drag * drag * (3 - 2 * drag);
    const reach = 1 - clamp(t / 0.45, 0, 1);
    const x = a.x + (b.x - a.x) * k, y = a.y + (b.y - a.y) * k - Math.sin(k * Math.PI) * 26;
    const alpha = Math.min(clamp(t / 0.3, 0, 1), clamp((2.2 - t) / 0.35, 0, 1));
    const holding = t > 0.55 && t < 1.75;
    this.el.classList.toggle('on', true);
    this.cursor.classList.toggle('on', true);
    this.cursor.classList.toggle('press', holding);
    this.el.style.opacity = String(holding ? alpha * 0.9 : 0);
    this.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(-2deg)`;
    this.cursor.style.opacity = String(alpha);
    this.cursor.style.transform = `translate(${(x + 26 + reach * 50).toFixed(1)}px, ${(y + 14 + reach * 60).toFixed(1)}px)`;
  }
}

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

