import { isWhite } from '../../sim/step';
import type { Action, State } from '../../sim/types';
import { commandText, completeCommand, parseCommand } from './commands';
import { button, div, kick, setText } from './dom';
import type { Zone } from './tip';

const LETTERS_PER_SECOND = 85;
const IDLE_AFTER = 3.5;

/** Two lines of shell: what you just did, as a command, and with the slash or backtick key a line to type your own. */
export class Terminal {
  onCommand: ((a: Action) => void) | null = null;
  readonly el: HTMLDivElement;
  readonly zone: Zone;
  private readonly older: HTMLDivElement;
  private readonly line: HTMLDivElement;
  private readonly text: HTMLSpanElement;
  private readonly key: HTMLButtonElement;
  private readonly prompt: HTMLElement;
  private readonly next: HTMLDivElement;
  private readonly entry: HTMLDivElement;
  private readonly input: HTMLInputElement;
  private readonly history: string[] = [];
  private browsing = 0;
  private want = '';
  private typed = 0;
  private quiet = 0;
  private slept = 0;                                     // beats of waiting already on the current line
  private state: State | null = null;
  private waiting = false;                               // an order is queued

  constructor(parent: Element) {
    this.el = div('bt-term', parent);
    this.older = div('bt-term-old', this.el);
    this.line = div('bt-term-line', this.el);
    this.prompt = document.createElement('b');
    this.prompt.textContent = '$ ';
    this.text = document.createElement('span');
    this.line.append(this.prompt, this.text);
    this.key = button('bt-term-key', this.line);
    this.key.innerHTML = '<kbd>/</kbd>';
    this.key.setAttribute('aria-label', 'Type a command');
    this.key.addEventListener('click', () => this.show(true));
    this.zone = { press: true, el: this.key, box: { x: 0, y: 0, w: 0, h: 0 }, tip: () => ({ title: 'TERMINAL', text: 'Type your orders. TAB finishes a word.', key: '/' }) };
    this.next = div('bt-term-next', this.el);
    this.entry = div('bt-term-entry', this.el);
    this.entry.innerHTML = '<b>$</b> ';
    this.input = document.createElement('input');
    this.input.spellcheck = false;
    this.input.autocomplete = 'off';
    this.input.maxLength = 80;
    this.input.setAttribute('aria-label', 'Command');
    this.entry.append(this.input);
    this.input.addEventListener('keydown', (e) => this.onKey(e));
    this.input.addEventListener('blur', () => this.show(false));
  }

  /** The first line of every battle: the system is a disk, and this is what is on it. */
  open(s: State, place: string): void {
    this.state = s;
    this.want = ''; this.typed = 0; this.slept = 0; this.quiet = 0;
    const path = place.toLowerCase().replace(/\s*\/\s*/g, '/').replace(/^\/+/, '').replace(/[\s_]+/g, '-');
    let hostile = 0;
    for (const b of s.bodies) if (isWhite(b)) hostile++;
    setText(this.older, path ? `$ mount /${path}` : '');
    this.want = `ls: ${s.bodies.length} folders${hostile ? `, ${hostile} hostile` : ''}`;
    this.prompt.hidden = true;
    setText(this.text, '');
    this.setQueued(null);
    this.show(false);
  }

  /** The order that waits for the running one, or null. */
  setQueued(a: Action | null): void {
    this.waiting = a !== null;
    setText(this.next, a && this.state ? commandText(a, this.state) : '');
    this.el.classList.toggle('queued', this.waiting);
  }

  /** The very first battle has enough to look at. */
  hideKey(on: boolean): void { this.key.hidden = on; }

  setState(s: State): void { this.state = s; }

  get typing(): boolean { return this.entry.classList.contains('on'); }

  show(on: boolean): void {
    if (on === this.typing) return;
    this.entry.classList.toggle('on', on);
    this.el.classList.toggle('typing', on);
    if (on) { this.input.value = ''; this.browsing = this.history.length; this.input.focus(); } else this.input.blur();
  }

  echo(a: Action, s: State): string {
    if (a.type === 'wait') {
      // Holding SPACE is one long sleep, not a page of short ones.
      this.slept += a.beats;
      if (this.slept > a.beats) { this.want = `sleep ${this.slept}`; this.typed = this.want.length; this.quiet = 0; setText(this.text, this.want); return this.want; }
    } else this.slept = 0;
    const line = commandText(a, s);
    this.print(line);
    return line;
  }

  private print(text: string): void {
    setText(this.older, this.want ? `${this.prompt.hidden ? '' : '$ '}${this.want}` : '');
    this.prompt.hidden = false;
    this.want = text;
    this.typed = 0;
    this.quiet = 0;
  }

  frame(dt: number): void {
    if (this.typed < this.want.length) {
      this.typed = Math.min(this.want.length, this.typed + dt * LETTERS_PER_SECOND);
      setText(this.text, this.want.slice(0, Math.floor(this.typed)));
    } else this.quiet += dt;
    this.el.classList.toggle('idle', this.quiet > IDLE_AFTER && !this.typing && !this.waiting);
  }

  private onKey(e: KeyboardEvent): void {
    e.stopPropagation();                                 // the battle must not hear letters typed here
    const s = this.state;
    if (e.code === 'Backquote' || e.key === '`' || e.key === 'Escape') { e.preventDefault(); this.show(false); return; }
    if (!s) return;
    if (e.key === 'Tab') {
      e.preventDefault();
      this.input.value = completeCommand(this.input.value, s);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      this.browsing = Math.max(0, Math.min(this.history.length, this.browsing + (e.key === 'ArrowUp' ? -1 : 1)));
      this.input.value = this.history[this.browsing] ?? '';
    } else if (e.key === 'Enter') {
      const line = this.input.value.trim();
      if (!line) { this.show(false); return; }
      const action = parseCommand(line, s);
      if (!action) { kick(this.entry, 'bad'); return; }
      this.history.push(line);
      this.browsing = this.history.length;
      this.input.value = '';
      this.onCommand?.(action);
    }
  }
}
