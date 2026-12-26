import { STARTS, type Run } from '../../sim/run';
import { el, svg, type Screen } from './kit';
import { ShipPicture } from './files';

/** Before the first jump: the hulls you own as a row of cards. The ones still to be found are only shadows. */
export class StartPicker {
  readonly root = el('div', 'starts');
  private readonly cards = new Map<string, HTMLButtonElement>();
  private readonly owned: typeof STARTS;

  constructor(private readonly screen: Screen, private readonly run: Run, starts: { owned: string[]; locked: number }, private readonly chosen: (id: string) => void) {
    this.owned = STARTS.filter((s) => starts.owned.includes(s.id));
    for (const s of this.owned) {
      const b = el('button', 'start', new ShipPicture('start-ship', screen.opts.portrait).show(s.hull, s.files, 'mine').root, el('b', '', s.name));
      screen.arm(b, () => this.fly(s.id));
      this.cards.set(s.id, b);
      this.root.append(b);
    }
    for (const s of STARTS.filter((q) => !starts.owned.includes(q.id)).slice(0, starts.locked)) {
      const shadow = el('span', 'start locked', new ShipPicture('start-ship', screen.opts.portrait).show(s.hull, s.files, 'grey').root, svg('?', 'start-unknown'));
      shadow.dataset.tip = 'Not found yet';
      this.root.append(shadow);
    }
    this.paint();
  }

  private get current(): number { return this.owned.findIndex((s) => s.name === this.run.fleet[0]!.name); }

  /** The next hull that way: arrow keys. */
  step(by: number): void {
    const next = this.owned[(this.current + by + this.owned.length) % this.owned.length];
    if (next) this.fly(next.id);
  }

  private fly(id: string): void {
    const s = this.owned.find((q) => q.id === id);
    if (!s) throw new Error(`no starting hull ${id}`);
    if (this.owned[this.current] === s) return;
    const ship = (): Run['fleet'][number] => ({ hull: s.hull, name: s.name, files: s.files.slice(), crew: 0 });
    this.run.fleet = [ship()];
    this.run.scouted = [ship()];                     // nothing has been fought yet: this is what the first board is dealt for
    this.screen.sound('snap');
    this.paint();
    this.chosen(id);
  }

  private paint(): void {
    const now = this.owned[this.current]?.id;
    for (const [id, card] of this.cards) card.setAttribute('aria-pressed', String(id === now));
  }
}
