import { BEAT, FILES, HULLS } from '../../sim/files';
import type { BodySeed, State, Wave } from '../../sim/types';
import { icon, SIGNS } from '../icons';
import { button, div, kick, setText } from './dom';
import type { Tip, Zone } from './tip';

/** Beats before a wave lands from which it is spelled out. */
const ANNOUNCE = 3;

const seedName = (b: BodySeed): string => b.name ?? HULLS[b.hull].name;

/** "DRONE x4, TWIN" */
function company(w: Wave): string {
  const names = new Map<string, number>();
  for (const b of w.bodies) names.set(seedName(b), (names.get(seedName(b)) ?? 0) + 1);
  return [...names].map(([name, n]) => (n > 1 ? `${name} x${n}` : name)).join(', ');
}

/**
 * The way out, at the top in the middle. Its lamps are the battle's clock: they light from the outside in, and a white
 * notch stands over the beat at which company arrives. Under it: the weather, and who is about to drop in.
 */
export class Gate {
  readonly button: HTMLButtonElement;
  readonly zones: Zone[] = [];
  /** Changes whenever something moved or grew, so the zones are measured again. */
  version = 0;
  private readonly el: HTMLDivElement;
  private readonly sides: [HTMLDivElement, HTMLDivElement];
  private readonly lamps: HTMLElement[] = [];            // pairs: even = left, odd = right
  private readonly label: HTMLSpanElement;
  private readonly under: HTMLDivElement;
  private readonly hazard: HTMLDivElement;
  private readonly hazardIcon: HTMLSpanElement;
  private readonly hazardName: HTMLSpanElement;
  private readonly hazardPips: HTMLSpanElement;
  private readonly arrivals: HTMLDivElement;
  private readonly fixed: Zone[];
  private pairs = 0;
  private lampsOn = -1;
  private notched: { waves: readonly Wave[]; pairs: number } | null = null;
  private listed: { wave: Wave; beats: number } | null = null;
  private lit = false;
  private left = 0;
  private now = 0;

  constructor(root: HTMLElement) {
    this.el = div('bt-gate', root);
    const left = div('bt-lamps', this.el);
    this.button = button('bt-jump', this.el);
    this.label = document.createElement('span');
    const cap = document.createElement('kbd');
    cap.textContent = 'J';
    this.button.append(this.label, cap);
    this.sides = [left, div('bt-lamps right', this.el)];

    this.under = div('bt-under', root);
    this.hazard = div('bt-hazard', this.under);
    this.hazardIcon = document.createElement('span');
    this.hazardName = document.createElement('span');
    this.hazardPips = document.createElement('span');
    this.hazardPips.className = 'bt-hazard-pips';
    this.hazard.append(this.hazardIcon, this.hazardName, this.hazardPips);
    this.arrivals = div('bt-arrivals', this.under);

    const zone = (el: HTMLElement, tip: () => Tip | null): Zone => ({ el, box: { x: 0, y: 0, w: 0, h: 0 }, tip });
    this.fixed = [
      { press: true, ...zone(this.button, () => (this.lit ? { title: 'JUMP', text: 'Leave now. Every freed ship comes along.', key: 'J' }
        : { title: 'GATE', text: 'Your way out. It lights as time runs.' })) },
      zone(this.hazard, () => (this.hazard.dataset['kind'] === 'sun' ? { title: 'FLARE', text: 'Burns every top file that is not in the shade.' }
        : { title: 'HEAT', text: 'Burns the top file off every ship.' })),
    ];
  }

  /** Beats until it lights. */
  get opensIn(): number { return this.left; }

  /** How much room the bars under the gate take. */
  get depth(): number { return (this.hazard.classList.contains('on') ? 32 : 0) + (this.listed ? 34 : 0); }

  setPairs(pairs: number): void {
    if (pairs === this.pairs) return;
    this.pairs = pairs;
    this.lamps.length = 0;
    this.lampsOn = -1;
    this.sides[0].replaceChildren(); this.sides[1].replaceChildren();
    for (let i = 0; i < pairs; i++) this.lamps.push(div('bt-lamp', this.sides[0]), div('bt-lamp', this.sides[1]));
    this.notched = null;
    this.version++;
  }

  open(): void {
    this.lit = false;
    this.el.classList.remove('lit');
    this.button.classList.remove('lit');
    this.notched = null;
    this.list(null, 0);
  }

  refuse(): void { kick(this.button, 'dark'); }

  setQueued(on: boolean): void { this.el.classList.toggle('queued', on); }

  /** True in the tick a wave is announced. */
  frame(s: State): boolean {
    this.now = s.tick;
    const lit = s.tick >= s.gateAt, on = lit ? this.lamps.length : Math.floor((s.tick / s.gateAt) * this.lamps.length);
    if (on !== this.lampsOn) { this.lampsOn = on; for (let i = 0; i < this.lamps.length; i++) this.lamps[i]!.classList.toggle('on', i < on); }
    this.left = Math.max(0, Math.ceil((s.gateAt - s.tick) / BEAT));
    setText(this.label, lit ? 'JUMP' : `GATE ${this.left}`);
    if (lit !== this.lit) {
      this.lit = lit;
      this.el.classList.toggle('lit', lit);
      if (lit) kick(this.button, 'lit');
      this.version++;
    }
    this.weather(s);
    if (this.notched?.waves !== s.waves || this.notched.pairs !== this.pairs) this.notch(s);
    const next = s.waves[0], beats = next ? Math.ceil((next.at - s.tick) / BEAT) : Infinity;
    return this.list(next && beats <= ANNOUNCE && !s.over ? next : null, beats);
  }

  private weather(s: State): void {
    const next = s.flare ? s.flare.next : s.entry ? s.entry.next : null;
    if (this.hazard.classList.contains('on') !== (next !== null)) { this.hazard.classList.toggle('on', next !== null); this.version++; }
    if (next === null) return;
    const beats = Math.max(0, Math.ceil((next - s.tick) / BEAT)), kind = s.flare ? 'sun' : 'heat';
    if (this.hazard.dataset['kind'] !== kind) {
      this.hazard.dataset['kind'] = kind;
      this.hazardIcon.innerHTML = SIGNS[kind];
      setText(this.hazardName, s.flare ? 'FLARE' : 'HEAT');
    }
    if (this.hazardPips.childElementCount !== beats) this.hazardPips.innerHTML = '<i></i>'.repeat(beats);
    this.hazard.classList.toggle('soon', beats <= 2);
  }

  /** The timeline: a notch over the pair of lamps that burns when a wave lands. */
  private notch(s: State): void {
    this.notched = { waves: s.waves, pairs: this.pairs };
    for (const l of this.lamps) l.replaceChildren();
    this.zones.splice(0, this.zones.length, ...this.fixed);
    for (const w of s.waves) {
      const pair = Math.floor((w.at / s.gateAt) * this.pairs);
      if (pair >= this.pairs) continue;                  // after the gate is lit: the list below says it in time
      for (const lamp of [this.lamps[pair * 2]!, this.lamps[pair * 2 + 1]!]) {
        const el = div('bt-notch', lamp);
        this.zones.push({ el, box: { x: 0, y: 0, w: 0, h: 0 }, tip: () => {
          const beats = Math.max(1, Math.ceil((w.at - this.now) / BEAT));
          return { title: company(w), text: `Arrives in ${beats} ${beats === 1 ? 'beat' : 'beats'}.` };
        } });
      }
    }
    this.version++;
  }

  private list(wave: Wave | null, beats: number): boolean {
    if (!wave) {
      if (this.listed) { this.listed = null; this.arrivals.classList.remove('on'); }
      return false;
    }
    const fresh = this.listed?.wave !== wave;
    if (fresh) {
      const groups = new Map<string, { n: number; files: BodySeed['files'] }>();
      for (const b of wave.bodies) {
        const key = `${seedName(b)}/${b.files.join()}`, g = groups.get(key);
        if (g) g.n++; else groups.set(key, { n: 1, files: b.files });
      }
      this.arrivals.innerHTML = '<span class="bt-arrive-in">arrives in <b></b></span>' + [...groups].map(([key, g]) => {
        const files = g.files.map((k) => `<i>${icon(k)}<span>${FILES[k].name.split('.')[0]!}</span></i>`).join('');
        return `<span class="bt-arrive"><b>${key.split('/')[0]!}${g.n > 1 ? ` x${g.n}` : ''}</b>${files}</span>`;
      }).join('');
      kick(this.arrivals, 'on');
    }
    if (fresh || this.listed?.beats !== beats) {
      setText(this.arrivals.querySelector('.bt-arrive-in b')!, String(Math.max(1, beats)));
      this.listed = { wave, beats };
    }
    return fresh;
  }
}
