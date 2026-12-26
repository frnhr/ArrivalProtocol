import type { Frame } from '../../game/contracts';
import { BEAT } from '../../sim/files';
import { findFile } from '../../sim/step';
import { SIGNS } from '../icons';
import { clamp, div, setText, svg } from './dom';
import type { Tip, Zone } from './tip';

const DIAL_R = 27;
/** Seconds the pointer must rest on the clock before it shows what waiting would do: crossing it is not a question. */
const REST = 0.12;
/** Seconds a press on the clock shows its consequences before time runs. */
const LOOK = 0.35;

/**
 * Is time running? The watch in the corner: stopped it is a pause sign, running it is a sweeping hand. Rest on it to see
 * what waiting would do; hold it down to let time run, like SPACE.
 */
export class Clock {
  readonly zone: Zone;
  /** The pointer came to rest on the clock, or left it. */
  onPeek: ((on: boolean) => void) | null = null;
  /** Let one beat pass. */
  onRun: (() => void) | null = null;
  /** It was held down, and the next beat would be your last. */
  onWarn: (() => void) | null = null;
  private readonly el: HTMLDivElement;
  private readonly dial: SVGSVGElement;
  private readonly word: HTMLSpanElement;
  private readonly count: HTMLDivElement;
  private readonly hand: SVGLineElement;
  private readonly arc: SVGCircleElement;
  private readonly fate: HTMLDivElement;
  private readonly fateText: HTMLSpanElement;
  private rested = 0;
  private peeking = false;
  private pressed = false;
  private pressedFor = 0;
  private warnedAt = -1;                                 // tick of the warning: pressing again at once means it
  private lastTurn = NaN;
  private readonly release = (): void => { this.pressed = false; };

  constructor(root: HTMLElement) {
    this.el = div('bt-clock', root);
    this.fate = div('bt-fate', this.el);
    this.fate.innerHTML = `<i class="skull">${SIGNS.skull}</i><i class="flame">${SIGNS.flame}</i>`;
    this.fateText = document.createElement('span');
    this.fate.append(this.fateText);
    div('bt-space', this.el).innerHTML = `<kbd>SPACE</kbd>${SIGNS.forward}`;
    this.word = document.createElement('span');
    this.word.className = 'bt-clock-word';
    this.el.append(this.word);
    this.dial = svg('svg', this.el, 'bt-dial');
    this.dial.setAttribute('viewBox', '-36 -36 72 72');
    svg('circle', this.dial, 'face').setAttribute('r', '33');
    for (let i = 0; i < BEAT; i++) {
      const tick = svg('line', this.dial, 'tick');
      tick.setAttribute('y1', '-32'); tick.setAttribute('y2', i ? '-28.5' : '-24');
      tick.setAttribute('transform', `rotate(${i * 36})`);
    }
    this.arc = svg('circle', this.dial, 'arc');
    this.arc.setAttribute('r', String(DIAL_R));
    this.arc.setAttribute('transform', 'rotate(-90)');
    this.arc.setAttribute('pathLength', '100');
    this.hand = svg('line', this.dial, 'hand');
    this.hand.setAttribute('y1', '0'); this.hand.setAttribute('y2', '-22');
    svg('path', this.dial, 'stop').setAttribute('d', 'M-9-11h6v22h-6zM3-11h6v22H3z');
    this.count = div('bt-clock-count', this.el);
    const holder = div('bt-clock-touch', this.el);       // exactly the dial: what the pointer meets
    holder.addEventListener('pointerdown', (e) => { if (e.button === 0) { this.pressed = true; this.pressedFor = 0; } });
    addEventListener('pointerup', this.release);
    addEventListener('pointercancel', this.release);
    addEventListener('blur', this.release);
    this.zone = { press: true, el: holder, box: { x: 0, y: 0, w: 0, h: 0 }, tip: (): Tip | null => (this.fate.classList.contains('on') ? null
      : { title: 'TIME', text: 'Stands still until you move. Hold to let it run.', key: 'SPACE' }) };
  }

  /** Before the first real move a newcomer's only labelled key would be the one that kills. */
  hideKey(on: boolean): void { this.el.classList.toggle('keyless', on); }

  close(): void { this.pressed = false; this.warnedAt = -1; this.peek(false); }
  dispose(): void {
    removeEventListener('pointerup', this.release);
    removeEventListener('pointercancel', this.release);
    removeEventListener('blur', this.release);
  }

  private peek(on: boolean): void {
    if (on === this.peeking) return;
    this.peeking = on;
    this.onPeek?.(on);
  }

  frame(f: Frame, over: boolean): void {
    const { state: s, preview } = f, act = s.act, free = f.hand.kind === 'none' && !s.over;
    this.rested = over && free ? this.rested + f.dt : 0;
    this.peek(free && (this.rested > REST || this.pressed));
    const waiting = preview?.ok && preview.action.type === 'wait' && !act ? preview : null;

    if (this.pressed && free && !act) {
      this.pressedFor += f.dt;
      if (waiting?.dead && this.warnedAt !== s.tick) { this.warnedAt = s.tick; this.pressed = false; this.onWarn?.(); }
      else if (this.pressedFor > LOOK || this.rested > LOOK * 2) { this.pressedFor = LOOK * 2; this.onRun?.(); }
    }

    // --- what one more beat would bring
    let burning = 0;
    if (waiting) for (const id of waiting.burns.keys()) if (findFile(s, id)?.body.id === s.youBody) burning++;
    this.fate.classList.toggle('on', waiting !== null && (waiting.dead || burning > 0));
    this.el.classList.toggle('deadly', waiting?.dead ?? false);
    this.fate.classList.toggle('dead', waiting?.dead ?? false);
    setText(this.fateText, waiting?.dead ? 'kills you' : String(burning));

    this.el.classList.toggle('held', act?.action.type === 'wait');
    setText(this.word, act ? 'RUNNING' : 'TIME STOPPED');
    const turn = ((s.tick + (act ? f.alpha : 0)) % BEAT) / BEAT;
    if (turn !== this.lastTurn) { this.lastTurn = turn; this.hand.setAttribute('transform', `rotate(${(turn * 360).toFixed(1)})`); }
    if (act) {
      const left = act.dig + act.left;
      setText(this.count, String(Math.max(1, Math.ceil(left / BEAT))));
      this.arc.setAttribute('stroke-dasharray', `${clamp((left / Math.max(1, act.total)) * 100, 0, 100).toFixed(1)} 200`);
    }
  }
}
