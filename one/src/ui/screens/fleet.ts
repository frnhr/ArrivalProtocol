import { FILES, HULLS } from '../../sim/files';
import { canSendAhead, rearrange, sendAhead, type Run, type Ship } from '../../sim/run';
import type { FileKind } from '../../sim/types';
import { fileKey, ShipPicture } from './files';
import { el, folder, isShort, peopleTag, type Screen } from './kit';

export type TileClass = 'you' | 'update' | 'part' | 'program' | 'tool';
export const tileClass = (kind: FileKind): TileClass => (kind === 'you' || kind === 'update' ? kind : FILES[kind].cls as TileClass);

export interface FleetHooks {
  /** Something moved: whatever depends on the fleet is stale. */
  changed(): void;
  /** A follower left for Arrival from this place on screen. */
  sent(from: DOMRect, ship: Ship): void;
  /** ... and was called back in time. */
  back(ship: Ship): void;
}

interface Held { ship: number; index: number }

/** A ship sent ahead a moment ago: its place in the dock stays, so that a slip of the hand costs nothing. */
interface Gone { ship: Ship; at: number; root: HTMLElement; undo: HTMLButtonElement }
const UNDO = 5;                                      // seconds
const MIN_KEY = 20;                                  // px: three big ships on a phone

/**
 * Your convoy as folder windows. A ship flies right, so its nose (the file that burns first) is the rightmost tile.
 * Drag tiles anywhere; `you` in another folder makes that ship yours.
 */
export class FleetEditor {
  readonly root = el('div', 'fleet');
  private readonly windows = new WeakMap<Ship, { root: HTMLElement; picture: ShipPicture }>();
  private gone: Gone[] = [];
  private held: Held | null = null;                 // keyboard carry
  private carrying: (() => void) | null = null;     // a tile is under the pointer: this puts it back

  /** `aside` stands to the left of the ships: the choice of hulls before the first jump. Render once the root is on screen. */
  constructor(private readonly screen: Screen, private readonly run: Run, private readonly hooks: FleetHooks, private readonly aside: HTMLElement | null = null) {
    screen.listen(window, 'resize', () => this.render());
  }

  /** Put a tile that is being dragged back where it was: something else is about to change the fleet, or to end the screen. */
  letGo(): void { this.carrying?.(); }

  /** True when the arrow, Enter or Esc was used to move a held tile. */
  key(e: KeyboardEvent): boolean {
    const h = this.held;
    if (!h) return false;
    if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') { this.held = null; this.screen.sound('drop'); this.render(); return true; }
    const step = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0;
    const hop = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!step && !hop) return false;
    const files = this.run.fleet[h.ship]!.files;
    let to: Held;
    if (hop) {
      const ship = h.ship + hop;
      if (!this.run.fleet[ship]) return true;
      to = { ship, index: 0 };
    } else {
      to = { ship: h.ship, index: h.index + step };
      if (to.index < 0 || to.index >= files.length) return true;
    }
    const kind = files[h.index], target = this.run.fleet[to.ship]!;
    if (!this.move(h, to)) return true;
    this.held = { ship: this.run.fleet.indexOf(target), index: kind === target.files[to.index] ? to.index : target.files.indexOf(kind!) };
    this.render();
    return true;
  }

  render(): void {
    if (this.carrying) return;                       // the hand holds one of these tiles: letting go renders
    const { run } = this;
    const before = new Map([...this.root.querySelectorAll<HTMLElement>('.dock-ship')].map((w) => [w, w.getBoundingClientRect()]));
    const slots = run.fleet.reduce((n, s) => n + HULLS[s.hull].slots, 0);
    const room = Math.min(window.innerWidth - 40, 1400) - run.fleet.length * 34 - this.gone.length * 190 - (this.aside?.offsetWidth ?? 0);
    let key = Math.max(MIN_KEY, Math.min(isShort() ? 44 : 64, Math.floor(room / slots) - 4));
    this.root.style.setProperty('--key', `${key}px`);
    this.root.classList.toggle('tight', key < 52);
    const dock = run.fleet.map((ship, i) => this.folder(ship, i));
    for (const g of this.gone) dock.splice(Math.min(g.at, dock.length), 0, g.root);
    this.root.replaceChildren(...(this.aside ? [this.aside] : []), ...dock);
    // A short folder is as wide as what stands on its tab, so the sum above can be too kind.
    while (key > MIN_KEY && dock.at(-1)!.getBoundingClientRect().right > window.innerWidth - 8) this.root.style.setProperty('--key', `${--key}px`);
    for (const ship of run.fleet) {
      const w = this.windows.get(ship)?.root, old = w && before.get(w);
      if (!w || !old || this.screen.reduced) continue;
      const now = w.getBoundingClientRect();
      if (Math.abs(old.x - now.x) > 2) w.animate([{ transform: `translateX(${old.x - now.x}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
    if (this.held) this.root.querySelector<HTMLElement>('.fkey.held')?.focus();
  }

  private folder(ship: Ship, i: number): HTMLElement {
    let kept = this.windows.get(ship);
    if (!kept) { kept = { root: el('div'), picture: new ShipPicture('dock-pic', this.screen.opts.portrait) }; this.windows.set(ship, kept); }
    const { root, picture } = kept, mine = i === 0, slots = HULLS[ship.hull].slots;
    const extra: HTMLElement[] = [];
    if (ship.crew > 0) extra.push(peopleTag(ship.crew));
    if (!mine && canSendAhead(this.run)) {
      const send = this.screen.button(isShort() ? 'Send' : 'Send ahead', 'send', () => this.send(ship, i, root, document.activeElement === send));
      send.dataset.tip = ship.crew ? `${ship.crew} people safe at Arrival` : 'Straight to Arrival';
      if (ship.files.length) send.dataset.text = 'Its files go with it.';
      extra.push(send);
    }
    const w = folder(ship.name, mine ? 'mine' : 'freed', 'dock-ship', extra);
    const strip = el('div', 'strip');
    strip.dataset.ship = String(i);
    ship.files.forEach((kind, index) => strip.append(this.tileAt(kind, { ship: i, index })));
    for (let n = ship.files.length; n < slots; n++) strip.append(el('i', 'slot'));
    w.body.append(strip);
    root.className = w.root.className;
    root.dataset.theme = w.root.dataset.theme;
    root.replaceChildren(picture.show(ship.hull, ship.files, mine ? 'mine' : 'freed').root, w.bar, w.body);
    return root;
  }

  private send(ship: Ship, at: number, root: HTMLElement, byKey: boolean): void {
    this.letGo();
    const from = root.getBoundingClientRect();
    if (!sendAhead(this.run, at)) throw new Error('only a follower can be sent ahead');
    this.held = null;
    this.screen.sound('snap');
    if (ship.files.length) {
      const undo = this.screen.button('Undo', 'primary', () => this.callBack(g));
      const bar = el('i');
      const ghost = folder(ship.name, 'freed', 'dock-gone');
      ghost.body.append(undo, el('div', 'gone-bar', bar));
      const g: Gone = { ship, at, root: ghost.root, undo };
      this.gone.push(g);
      void this.screen.time.tween(UNDO, (t) => { bar.style.scale = `${1 - t} 1`; }).then(() => {
        if (!this.gone.includes(g)) return;
        this.gone = this.gone.filter((q) => q !== g);
        this.render();
      });
      this.render();
      if (byKey) undo.focus({ preventScroll: true });
    } else this.render();
    this.hooks.sent(from, ship);
    this.hooks.changed();
  }

  private callBack(g: Gone): void {
    this.letGo();
    this.gone = this.gone.filter((q) => q !== g);
    this.run.safe -= g.ship.crew;
    this.run.fleet = [...this.run.fleet.slice(0, g.at), g.ship, ...this.run.fleet.slice(g.at)];
    this.held = null;
    this.screen.sound('drop');
    this.render();
    this.hooks.back(g.ship);
    this.hooks.changed();
  }

  private tileAt(kind: FileKind, at: Held): HTMLElement {
    const t = fileKey(kind, 'button', 'to its left') as HTMLButtonElement;
    t.type = 'button';
    if (at.index === 0) t.classList.add('nose');
    if (this.held?.ship === at.ship && this.held.index === at.index) t.classList.add('held');
    t.addEventListener('pointerenter', () => this.screen.sound('hover'));
    t.addEventListener('pointerdown', (e) => { if (e.button === 0 && !this.carrying) this.drag(e, t, at); });
    // detail 0 is a click the keyboard made; the pointer's clicks are drags.
    t.addEventListener('click', (e) => { if (e.detail === 0 && !this.carrying) { this.held = at; this.screen.sound('pick'); this.render(); } });
    return t;
  }

  private move(from: Held, to: Held): boolean {
    const ok = rearrange(this.run, from, to);
    this.screen.sound(ok ? 'drop' : 'refuse');
    if (ok) this.hooks.changed();
    return ok;
  }

  private drag(down: PointerEvent, source: HTMLElement, from: Held): void {
    down.preventDefault();
    this.held = null;
    const box = source.getBoundingClientRect();
    const ghost = source.cloneNode(true) as HTMLElement;
    ghost.classList.add('ghost');
    ghost.style.width = `${box.width}px`; ghost.style.height = `${box.height}px`;
    const gap = el('i', 'slot gap');
    const strips = [...this.root.querySelectorAll<HTMLElement>('.strip')];
    let to: Held | null = null;
    let started = false;
    const place = (e: PointerEvent): void => { ghost.style.translate = `${e.clientX - box.width / 2}px ${e.clientY - box.height / 2}px`; };
    const tilesOf = (s: HTMLElement): HTMLElement[] => [...s.querySelectorAll<HTMLElement>('.fkey')].filter((t) => t !== source);

    const onMove = (e: PointerEvent): void => {
      if (!started) {
        if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 4) return;
        started = true;
        ghost.dataset.theme = source.closest<HTMLElement>('.fw')!.dataset.theme;
        this.screen.root.append(ghost);
        this.screen.root.classList.add('holding');
        source.classList.add('lifted');
        this.screen.sound('pick');
      }
      place(e);
      const strip = strips.find((s) => { const r = s.closest('.dock-ship')!.getBoundingClientRect(); return e.clientX > r.x && e.clientX < r.right && e.clientY > r.y - 30 && e.clientY < r.bottom + 20; });
      const ship = strip ? Number(strip.dataset.ship) : -1;
      const others = strip ? tilesOf(strip) : [];
      const index = others.filter((t) => { const r = t.getBoundingClientRect(); return r.x + r.width / 2 > e.clientX; }).length;
      if (to?.ship === ship && to.index === index) return;
      const full = strip && ship !== from.ship && others.length >= HULLS[this.run.fleet[ship]!.hull].slots;
      for (const s of strips) s.classList.toggle('full', s === strip && !!full);
      this.glide(strips, () => {
        for (const s of strips) s.querySelectorAll('.slot:not(.gap)').forEach((x) => x.classList.remove('taken'));
        if (!strip || full) { gap.remove(); return; }
        strip.insertBefore(gap, others[index] ?? strip.querySelector('.slot:not(.gap)'));
        if (ship !== from.ship) strip.querySelector('.slot:not(.gap)')?.classList.add('taken');
      });
      if (strip && !full) this.screen.sound('hover');
      to = strip ? { ship, index } : null;
    };
    this.carrying = this.screen.track(down, onMove, (released) => {
      this.carrying = null;
      this.screen.root.classList.remove('holding');
      ghost.remove(); gap.remove();
      if (released && started && to && (to.ship !== from.ship || to.index !== from.index)) this.move(from, to);
      this.render();
    });
  }

  /** Change the strips and let every tile slide to its new place. */
  private glide(strips: HTMLElement[], change: () => void): void {
    const tiles = strips.flatMap((s) => [...s.querySelectorAll<HTMLElement>('.fkey')]);
    const old = tiles.map((t) => t.getBoundingClientRect().x);
    change();
    if (this.screen.reduced) return;
    tiles.forEach((t, i) => {
      const dx = old[i]! - t.getBoundingClientRect().x;
      if (Math.abs(dx) > 1) t.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 130, easing: 'ease-out' });
    });
  }
}
