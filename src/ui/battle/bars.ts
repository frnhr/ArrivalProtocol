import type { Frame } from '../../game/contracts';
import { BEAT } from '../../sim/files';
import { isWhite } from '../../sim/step';
import type { State } from '../../sim/types';
import { SIGNS } from '../icons';
import { Clock } from './clock';
import { button, clamp, div, setText } from './dom';
import { Fuse } from './fuse';
import { Gate } from './gate';
import { People } from './people';
import type { Zone } from './tip';
import type { View } from './window';

/** Seconds between two readings of where the bars are. In between, hit tests use the numbers. */
const MEASURE = 0.5;
const PAIRS = 10, PAIRS_COMPACT = 5;

/** Everything fixed to the edges of the screen: install line, gate, people, buttons, clock, fuse. */
export class Bars {
  readonly mute: HTMLButtonElement;
  readonly pause: HTMLButtonElement;
  readonly gate: Gate;
  readonly clock: Clock;
  readonly people: People;
  private readonly fuse: Fuse;
  private readonly installFill: HTMLDivElement;
  private readonly installText: HTMLSpanElement;
  private readonly fixed: Zone[];
  private readonly zones: Zone[] = [];
  private install = 0;
  private installShown = -1;
  private measured = Infinity;                           // seconds since
  private gateVersion = -1;

  constructor(root: HTMLElement, private readonly view: View, terminal: Zone) {
    this.installFill = div('bt-install-fill', div('bt-install', root));
    const label = div('bt-install-label', root, 'INSTALLING 2.0 ');
    this.installText = document.createElement('span');
    label.append(this.installText);

    this.gate = new Gate(root);
    const corner = div('bt-corner', root);
    this.people = new People(corner);
    this.mute = button('bt-round', corner);
    this.mute.innerHTML = SIGNS.sound;
    this.mute.setAttribute('aria-label', 'Sound');
    this.pause = button('bt-round', corner);
    this.pause.innerHTML = SIGNS.pause;
    this.pause.setAttribute('aria-label', 'Pause');
    this.clock = new Clock(root);
    this.fuse = new Fuse(root);
    const box = (): Zone['box'] => ({ x: 0, y: 0, w: 0, h: 0 });
    this.fixed = [
      this.clock.zone, this.people.zone, this.fuse.zone, terminal,
      { press: true, el: this.mute, box: box(), tip: () => ({ title: 'SOUND', text: '', key: 'M' }) },
      { press: true, el: this.pause, box: box(), tip: () => ({ title: 'PAUSE', text: '', key: 'Esc' }) },
    ];
  }

  open(s: State): void {
    this.installShown = -1;                              // another run may have ended far from here: start at the truth
    this.gate.open();
    this.people.open(s);
    this.resized();
  }

  resized(): void {
    this.gate.setPairs(this.view.compact ? PAIRS_COMPACT : PAIRS);
    this.measured = Infinity;
  }

  /** Called every frame while the bar creeps: the line glides by itself in frame(). */
  setInstall(pct: number): void { this.install = clamp(pct, 0, 100); }

  setMuted(on: boolean): void {
    this.mute.innerHTML = on ? SIGNS.muted : SIGNS.sound;
    this.mute.classList.toggle('off', on);
  }

  /** `first`: a newcomer is not shown the trace before it runs. Returns true when a wave has just been announced. */
  frame(f: Frame, dockTop: number, first: boolean): boolean {
    const s = f.state;
    const gap = this.install - this.installShown;
    if (gap !== 0) {
      const from = this.installShown;
      this.installShown = from < 0 || Math.abs(gap) < 0.01 ? this.install : from + gap * Math.min(1, f.dt * 3);
      this.installFill.style.transform = `scaleX(${(this.installShown / 100).toFixed(5)})`;
      if (Math.floor(from) !== Math.floor(this.installShown)) setText(this.installText, `${Math.floor(this.installShown)}%`);
    }
    const announced = this.gate.frame(s);
    this.people.frame(s, f.dt);

    const p = f.preview, touched = p?.ok && p.touching !== null ? p.beats * BEAT : 0;
    const from = s.traceFrom === null ? undefined : s.bodies.find((b) => b.id === s.traceFrom);
    // With nothing white left there is nobody to trace you, and a burning fuse would be a false alarm.
    const shown = (s.trace > 0 || (touched > 0 && !first)) && s.bodies.some(isWhite);
    this.fuse.frame(shown, s.trace, touched, s.traceMax, dockTop - (this.view.compact ? 40 : 58), f.time,
      s.act !== null && s.act.touching !== null && from !== undefined && isWhite(from));

    this.measured += f.dt;
    if (this.measured > MEASURE || this.gateVersion !== this.gate.version) this.measure();
    this.clock.frame(f, this.over(f.pointer.x, f.pointer.y) === this.clock.zone);
    return announced;
  }

  private measure(): void {
    this.measured = 0;
    this.gateVersion = this.gate.version;
    this.zones.length = 0;
    for (const list of [this.gate.zones, this.fixed]) {
      for (const z of list) {
        const r = z.el.getBoundingClientRect();
        z.box.x = r.left; z.box.y = r.top; z.box.w = r.width; z.box.h = r.height;
        if (r.width > 0) this.zones.push(z);
      }
    }
  }

  /** The part of the bars under a point. */
  over(x: number, y: number): Zone | null {
    for (const z of this.zones) {
      const { box } = z;
      if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) return z;
    }
    return null;
  }

  dispose(): void { this.clock.dispose(); }
}
