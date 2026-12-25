import type { Frame } from '../../game/contracts';
import { BEAT } from '../../sim/files';
import { isWhite } from '../../sim/step';
import type { State } from '../../sim/types';
import { clamp, div, kick, setText, svg } from './dom';

const LAMPS = 20;                                        // ten a side, lighting from the outside in toward JUMP
const WINDOWS = 36, PER_WINDOW = 25;                     // the people counter: one little window for 25 people
const DIAL_R = 27;

const GLYPH = {
  pause: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M5 3h5v18H5zM14 3h5v18h-5z"/></svg>',
  sound: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M2 8.5h5L13 3v18l-6-5.5H2z"/><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M16.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>',
  muted: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M2 8.5h5L13 3v18l-6-5.5H2z"/><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M16.5 9l6 6M22.5 9l-6 6"/></svg>',
  sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="5" fill="currentColor"/><path stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M19.4 4.6l-2.1 2.1M6.7 17.3l-2.1 2.1"/></svg>',
  heat: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 1c1 5 7 7 7 13.5A7 7 0 0 1 12 22a7 7 0 0 1-7-7.5C5 11 7 9.5 7.5 6.5 10 8 10.5 9.5 10.5 10.5 12 8 12.5 4.5 12 1z"/></svg>',
};

/** People who come with you if you jump now, and everyone on the field. */
export function aboard(s: State): { saved: number; all: number } {
  let saved = 0, all = 0;
  for (const b of s.bodies) {
    all += b.crew;
    if (b.freed || b.id === s.youBody) saved += b.crew;
  }
  return { saved, all };
}

/** Everything fixed to the edges of the screen: install line, gate, people, controls, clock, fuse. */
export class Bars {
  readonly jump: HTMLButtonElement;
  readonly mute: HTMLButtonElement;
  readonly pause: HTMLButtonElement;
  private readonly installFill: HTMLDivElement;
  private readonly installText: HTMLSpanElement;
  private readonly lamps: HTMLElement[] = [];
  private readonly gate: HTMLDivElement;
  private readonly gateLabel: HTMLSpanElement;
  private readonly people: HTMLDivElement;
  private readonly peopleCount: HTMLSpanElement;
  private readonly peopleWindows: HTMLElement[] = [];
  private readonly hazard: HTMLDivElement;
  private readonly hazardIcon: HTMLSpanElement;
  private readonly hazardName: HTMLSpanElement;
  private readonly hazardPips: HTMLSpanElement;
  private readonly clock: HTMLDivElement;
  private readonly clockWord: HTMLSpanElement;
  private readonly clockCount: HTMLDivElement;
  private readonly hand: SVGLineElement;
  private readonly arc: SVGCircleElement;
  private readonly fuse: Fuse;
  private shownPeople = 0;
  private wasLit = false;
  private litWindows = -1;

  constructor(root: HTMLElement) {
    const install = div('bt-install', root);
    this.installFill = div('bt-install-fill', install);
    const label = div('bt-install-label', root);
    label.innerHTML = 'INSTALLING 2.0 ';
    this.installText = document.createElement('span');
    label.append(this.installText);

    this.gate = div('bt-gate', root);
    const left = div('bt-lamps', this.gate);
    this.jump = this.button('bt-jump', this.gate);
    this.gateLabel = document.createElement('span');
    this.jump.append(this.gateLabel);
    const right = div('bt-lamps right', this.gate);
    for (let i = 0; i < LAMPS / 2; i++) {
      this.lamps.push(div('bt-lamp', left), div('bt-lamp', right));   // pairs: even = left, odd = right
    }
    this.hazard = div('bt-hazard', root);
    this.hazardIcon = document.createElement('span');
    this.hazardName = document.createElement('span');
    this.hazardPips = document.createElement('span');
    this.hazardPips.className = 'bt-hazard-pips';
    this.hazard.append(this.hazardIcon, this.hazardName, this.hazardPips);

    const corner = div('bt-corner', root);
    this.people = div('bt-people', corner);
    const grid = div('bt-people-grid', this.people);
    for (let i = 0; i < WINDOWS; i++) this.peopleWindows.push(div('', grid));
    this.peopleCount = document.createElement('span');
    this.people.append(this.peopleCount);
    this.mute = this.button('bt-round', corner);
    this.mute.innerHTML = GLYPH.sound;
    this.mute.title = 'Sound';
    this.pause = this.button('bt-round', corner);
    this.pause.innerHTML = GLYPH.pause;
    this.pause.title = 'Pause';

    this.clock = div('bt-clock', root);
    const space = div('bt-space', this.clock);
    space.innerHTML = '<kbd>SPACE</kbd><svg viewBox="0 0 24 24"><path fill="currentColor" d="M2 4l9 8-9 8zM12 4l9 8-9 8z"/></svg>';
    this.clockWord = document.createElement('span');
    this.clockWord.className = 'bt-clock-word';
    this.clock.append(this.clockWord);
    const dial = svg('svg', this.clock, 'bt-dial');
    dial.setAttribute('viewBox', '-36 -36 72 72');
    const face = svg('circle', dial, 'face');
    face.setAttribute('r', '33');
    for (let i = 0; i < BEAT; i++) {
      const tick = svg('line', dial, 'tick');
      tick.setAttribute('y1', '-32'); tick.setAttribute('y2', i ? '-28.5' : '-24');
      tick.setAttribute('transform', `rotate(${i * 36})`);
    }
    this.arc = svg('circle', dial, 'arc');
    this.arc.setAttribute('r', String(DIAL_R));
    this.arc.setAttribute('transform', 'rotate(-90)');
    this.arc.setAttribute('pathLength', '100');
    this.hand = svg('line', dial, 'hand');
    this.hand.setAttribute('y1', '0'); this.hand.setAttribute('y2', '-22');
    const bars = svg('path', dial, 'stop');
    bars.setAttribute('d', 'M-9-11h6v22h-6zM3-11h6v22H3z');
    this.clockCount = div('bt-clock-count', this.clock);

    this.fuse = new Fuse(root);
  }

  private button(className: string, parent: Element): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.tabIndex = -1;                                     // SPACE runs time: it must never press a focused button
    parent.append(b);
    return b;
  }

  open(s: State): void {
    this.shownPeople = aboard(s).saved;
    this.wasLit = false;
    this.litWindows = -1;
    this.jump.classList.remove('lit');
  }

  setInstall(pct: number): void {
    const p = clamp(pct, 0, 100);
    this.installFill.style.transform = `scaleX(${p / 100})`;
    setText(this.installText, `${Math.floor(p)}%`);
  }

  setMuted(on: boolean): void {
    this.mute.innerHTML = on ? GLYPH.muted : GLYPH.sound;
    this.mute.classList.toggle('off', on);
  }

  frame(f: Frame, dockTop: number): void {
    const s = f.state;
    // --- gate
    const lit = s.tick >= s.gateAt, lampsOn = lit ? LAMPS : Math.floor((s.tick / s.gateAt) * LAMPS);
    for (let i = 0; i < LAMPS; i++) this.lamps[i]!.classList.toggle('on', i < lampsOn);
    this.gate.classList.toggle('lit', lit);
    this.jump.disabled = !lit;
    setText(this.gateLabel, lit ? 'JUMP' : `GATE ${Math.ceil((s.gateAt - s.tick) / BEAT)}`);
    if (lit && !this.wasLit) kick(this.jump, 'lit');
    this.wasLit = lit;

    // --- weather: the next flare, or the next burn on the way down
    const next = s.flare ? s.flare.next : s.entry ? s.entry.next : null;
    this.hazard.classList.toggle('on', next !== null);
    if (next !== null) {
      const beats = Math.max(0, Math.ceil((next - s.tick) / BEAT));
      const kind = s.flare ? 'sun' : 'heat';
      if (this.hazard.dataset['kind'] !== kind) { this.hazard.dataset['kind'] = kind; this.hazardIcon.innerHTML = GLYPH[kind]; }
      setText(this.hazardName, s.flare ? 'FLARE' : 'HEAT');
      if (this.hazardPips.childElementCount !== beats) this.hazardPips.innerHTML = '<i></i>'.repeat(beats);
      this.hazard.classList.toggle('soon', beats <= 2);
    }

    // --- people
    const { saved, all } = aboard(s);
    if (this.shownPeople !== saved) {
      const step = Math.max(1, Math.abs(saved - this.shownPeople) * Math.min(1, f.dt * 4));
      this.shownPeople = Math.abs(saved - this.shownPeople) <= step ? saved : this.shownPeople + Math.sign(saved - this.shownPeople) * step;
    }
    setText(this.peopleCount, String(Math.round(this.shownPeople)));
    const windows = Math.min(WINDOWS, Math.ceil(this.shownPeople / PER_WINDOW)), outlines = Math.min(WINDOWS, Math.ceil(all / PER_WINDOW));
    const key = windows * 100 + outlines;
    if (key !== this.litWindows) {
      this.litWindows = key;
      this.peopleWindows.forEach((w, i) => { w.className = i < windows ? 'lit' : i < outlines ? 'dark' : ''; });
    }

    // --- is time running?
    const act = s.act;
    this.clock.classList.toggle('running', act !== null);
    this.clock.classList.toggle('held', act?.action.type === 'wait');
    setText(this.clockWord, act ? 'RUNNING' : 'TIME STOPPED');
    const phase = act ? s.tick + f.alpha : s.tick;
    this.hand.setAttribute('transform', `rotate(${((phase % BEAT) / BEAT) * 360})`);
    if (act) {
      const left = act.dig + act.left;
      setText(this.clockCount, String(Math.max(1, Math.ceil(left / BEAT))));
      this.arc.setAttribute('stroke-dasharray', `${clamp((left / Math.max(1, act.total)) * 100, 0, 100).toFixed(1)} 200`);
    }

    // --- trace
    const p = f.preview;
    const touched = p?.ok && p.touching !== null ? p.beats * BEAT : 0;
    const from = s.bodies.find((b) => b.id === (s.traceFrom ?? -1));
    this.fuse.frame(s.trace, touched, s.traceMax, dockTop, f.time, from !== undefined && isWhite(from) && act?.touching !== null && act !== null);
  }

  /** Buttons that are live now, for hit tests. */
  *controls(): Iterable<HTMLElement> {
    if (!this.jump.disabled) yield this.jump;
    yield this.mute;
    yield this.pause;
  }
}

/** The trace is a burning fuse that ends in the top slot of your folder. */
class Fuse {
  private readonly el: HTMLDivElement;
  private readonly rope: SVGPathElement;
  private readonly risk: SVGPathElement;
  private readonly ash: SVGPathElement;
  private readonly spark: SVGGElement;
  private readonly beats: HTMLSpanElement;
  private readonly points: { x: number; y: number }[] = [];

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
      const y = t < 0.86 ? 30 + Math.sin(t * 15) * 6 : 30 + Math.sin(0.86 * 15) * 6 + ((t - 0.86) / 0.14) ** 1.6 * 24;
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
    line('shade');
    this.rope = line('rope');
    this.risk = line('risk');
    this.spark = svg('g', art, 'spark');
    const star = svg('path', this.spark);
    star.setAttribute('d', 'M0-13L3-4 11-7 5 1 12 7 3 5 0 14-3 5-12 7-5 1-11-7-3-4z');
    svg('circle', this.spark).setAttribute('r', '4');
  }

  frame(trace: number, touched: number, max: number, dockTop: number, time: number, burning: boolean): void {
    const shown = trace > 0 || touched > 0;
    this.el.classList.toggle('on', shown);
    if (!shown) return;
    const top = `${Math.round(dockTop - 52)}px`;
    if (this.el.style.top !== top) this.el.style.top = top;
    const at = clamp(trace / max, 0, 1), then = clamp((trace + touched) / max, 0, 1);
    const left = Math.max(0, Math.ceil((max - trace) / BEAT));
    setText(this.beats, String(left));
    this.el.classList.toggle('urgent', left <= 3 || (touched > 0 && then >= 1));
    this.el.classList.toggle('burning', burning);
    this.ash.setAttribute('stroke-dasharray', `${(at * 100).toFixed(1)} 200`);
    for (const p of [this.rope, this.rope.previousElementSibling!]) {
      p.setAttribute('stroke-dasharray', `0 ${(at * 100).toFixed(1)} 200`);
    }
    this.risk.setAttribute('stroke-dasharray', `0 ${(at * 100).toFixed(1)} ${((then - at) * 100).toFixed(1)} 200`);
    const p = this.points[Math.round(at * (this.points.length - 1))]!;
    const flicker = trace > 0 ? 0.85 + Math.sin(time * 31) * 0.18 : 0;
    this.spark.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${(time * 200) % 360}) scale(${flicker.toFixed(2)})`);
  }
}
