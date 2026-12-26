import type { ComboId } from '../../sim/types';
import { SIGNS } from '../icons';
import { div, kick, setText } from './dom';

type Remark = ComboId | 'wave' | 'trace';

// Version 2.0 speaks in cheerful patch notes and never more than ten words. Remarks that say the same share a line.
const LINES: Record<Remark, string> = {
  return: 'Thank you for returning your missile.',
  trojan: 'Please do not store bombs in the ship.',
  crossfire: 'Friendly fire is now friendlier.',
  hijack: 'That seat was taken.',
  pickpocket: 'Some weapons may be missing. This is expected.',
  lastsecond: 'Some weapons may be missing. This is expected.',
  eviction: 'Sorry to see you go! Reason for leaving?',
  regift: 'We do not accept gifts.',
  chain: 'Improved: loudness.',
  blackhole: 'Gravity is working as intended.',
  ghostship: 'Nobody was flying that. Nobody is our best pilot.',
  tablecloth: 'That plate was holding something.',
  hotpotato: 'Your damage has been forwarded.',
  defused: 'Improved: missiles no longer explode.',
  demolition: 'Our ships now come in more pieces.',
  forkbomb: 'More of everything! That was our idea.',
  wave: 'Help is on the way. Not for you.',
  trace: 'Welcome aboard! Installing.',
};

const QUIET = 6;                                         // seconds between two remarks: a heckler who never stops is only noise
const STAYS = 3.2;

/** What 2.0 has to say about it. A joke is told once; a loss is reported every time. */
export class Voice {
  onNote: (() => void) | null = null;
  private readonly el: HTMLDivElement;
  private readonly text: HTMLSpanElement;
  private readonly said = new Set<string>();
  private clock = 0;                                     // battle seconds, over all battles
  private spokeAt = -QUIET;
  private lossUp = 0;                                    // people in the report that is on screen now

  constructor(parent: Element) {
    this.el = div('bt-voice', parent);
    this.el.setAttribute('role', 'status');
    this.el.innerHTML = `${SIGNS.tick}<b>2.0</b>`;
    this.text = document.createElement('span');
    this.el.append(this.text);
  }

  say(what: Remark): void {
    const line = LINES[what];
    if (this.said.has(line) || this.clock - this.spokeAt < QUIET) return;
    this.said.add(line);
    this.lossUp = 0;
    this.speak(line);
  }

  /** People died. Two reports in a row become one with the sum. */
  lost(crew: number): void {
    this.lossUp += crew;
    this.speak(`Reduced passengers by ${this.lossUp.toLocaleString('en-US')}.`);
  }

  private speak(line: string): void {
    this.spokeAt = this.clock;
    setText(this.text, line);
    kick(this.el, 'on');
    this.onNote?.();
  }

  hush(): void { this.el.classList.remove('on'); this.lossUp = 0; }

  frame(dt: number): void {
    this.clock += dt;
    if (this.el.classList.contains('on') && this.clock - this.spokeAt > STAYS) this.hush();
  }
}
