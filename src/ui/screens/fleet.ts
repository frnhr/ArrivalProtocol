import { FILES, HULLS } from '../../sim/files';
import { rearrange, sendAhead, type Run, type Ship } from '../../sim/run';
import type { FileKind } from '../../sim/types';
import { icon } from '../icons';
import { hullSvg } from './hulls';
import { el, peopleTag, svg, type Screen } from './kit';

export type TileClass = 'you' | 'update' | 'part' | 'program' | 'tool';
export const tileClass = (kind: FileKind): TileClass => (kind === 'you' || kind === 'update' ? kind : FILES[kind].cls as TileClass);

/** A file as a chunky key. */
export function tile(kind: FileKind, tag: 'button' | 'span' = 'span'): HTMLElement {
  const name = FILES[kind].name;
  const dot = name.lastIndexOf('.');
  const e = el(tag, `tile tile-${tileClass(kind)}`, svg(icon(kind), 'tile-icon'), el('span', 'tile-name', kind === 'update' ? 'update' : name.slice(0, dot)));
  e.title = `${name} - ${FILES[kind].blurb}`;
  return e;
}

export interface FleetHooks {
  /** Something moved: whatever depends on the fleet is stale. */
  changed(): void;
  /** A follower left for Arrival from this place on screen. */
  sent(from: DOMRect, ship: Ship): void;
}

interface Held { ship: number; index: number }

/**
 * Your convoy as folder windows. A ship flies right, so its nose (the file that burns first) is the rightmost tile.
 * Drag tiles anywhere; `you` in another folder makes that ship yours.
 */
export class FleetEditor {
  readonly root = el('div', 'fleet');
  private readonly windows = new WeakMap<Ship, HTMLElement>();
  private held: Held | null = null;                 // keyboard carry

  constructor(private readonly screen: Screen, private readonly run: Run, private readonly hooks: FleetHooks) {
    this.render();
    screen.listen(window, 'resize', () => this.render());
  }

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
    const { run } = this;
    const before = new Map([...this.root.querySelectorAll<HTMLElement>('.folder')].map((w) => [w, w.getBoundingClientRect()]));
    const slots = run.fleet.reduce((n, s) => n + HULLS[s.hull].slots, 0);
    const room = Math.min(window.innerWidth - 40, 1400) - run.fleet.length * 42;
    this.root.style.setProperty('--tile', `${Math.max(34, Math.min(64, Math.floor(room / slots) - 5))}px`);
    this.root.classList.toggle('tight', room / slots < 60);
    this.root.replaceChildren(...run.fleet.map((ship, i) => this.folder(ship, i)));
    for (const ship of run.fleet) {
      const w = this.windows.get(ship), old = w && before.get(w);
      if (!w || !old || this.screen.reduced) continue;
      const now = w.getBoundingClientRect();
      if (Math.abs(old.x - now.x) > 2) w.animate([{ transform: `translateX(${old.x - now.x}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
    if (this.held) this.root.querySelector<HTMLElement>('.tile.held')?.focus();
  }

  private folder(ship: Ship, i: number): HTMLElement {
    let w = this.windows.get(ship);
    if (!w) { w = el('div'); this.windows.set(ship, w); }
    const mine = i === 0;
    w.className = `win folder ${mine ? 'mine' : 'freed'}`;
    const slots = HULLS[ship.hull].slots;
    const bar = el('header', 'win-bar', el('span', 'win-title', `${ship.name.toLowerCase()}/`), el('span', 'slots', `${ship.files.length}/${slots}`));
    if (ship.crew > 0 || !mine) bar.append(peopleTag(ship.crew));
    if (!mine) {
      const send = this.screen.button('Send ahead', 'send', () => {
        const from = w.getBoundingClientRect();
        if (!sendAhead(this.run, i)) throw new Error('only a follower can be sent ahead');
        this.screen.sound('snap');
        this.render();
        this.hooks.sent(from, ship);
        this.hooks.changed();
      });
      send.title = `${ship.crew} people safe. Its files go with them.`;
      bar.append(send);
    }
    const strip = el('div', 'strip');
    strip.dataset.ship = String(i);
    ship.files.forEach((kind, index) => strip.append(this.tileAt(kind, { ship: i, index })));
    for (let n = ship.files.length; n < slots; n++) strip.append(el('i', 'slot'));
    w.replaceChildren(svg(hullSvg(ship.hull, mine ? 'mine' : 'freed'), 'folder-hull'), bar, strip);
    return w;
  }

  private tileAt(kind: FileKind, at: Held): HTMLElement {
    const t = tile(kind, 'button') as HTMLButtonElement;
    t.type = 'button';
    if (at.index === 0) t.classList.add('nose');
    if (this.held?.ship === at.ship && this.held.index === at.index) t.classList.add('held');
    t.addEventListener('pointerenter', () => this.screen.sound('hover'));
    t.addEventListener('pointerdown', (e) => { if (e.button === 0) this.drag(e, t, at); });
    // detail 0 is a click the keyboard made; the pointer's clicks are drags.
    t.addEventListener('click', (e) => { if (e.detail === 0) { this.held = at; this.screen.sound('pick'); this.render(); } });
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
    const tilesOf = (s: HTMLElement): HTMLElement[] => [...s.querySelectorAll<HTMLElement>('.tile')].filter((t) => t !== source);

    const onMove = (e: PointerEvent): void => {
      if (!started) {
        if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 4) return;
        started = true;
        this.screen.root.append(ghost);
        source.classList.add('lifted');
        this.screen.sound('pick');
      }
      place(e);
      const strip = strips.find((s) => { const r = s.closest('.folder')!.getBoundingClientRect(); return e.clientX > r.x && e.clientX < r.right && e.clientY > r.y - 30 && e.clientY < r.bottom + 20; });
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
    const finish = (): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', finish);
      ghost.remove(); gap.remove();
      this.render();
    };
    const onUp = (): void => {
      const same = !to || (to.ship === from.ship && to.index === from.index);
      if (started && !same) this.move(from, to!);
      finish();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', finish);
  }

  /** Change the strips and let every tile slide to its new place. */
  private glide(strips: HTMLElement[], change: () => void): void {
    const tiles = strips.flatMap((s) => [...s.querySelectorAll<HTMLElement>('.tile')]);
    const old = tiles.map((t) => t.getBoundingClientRect().x);
    change();
    if (this.screen.reduced) return;
    tiles.forEach((t, i) => {
      const dx = old[i]! - t.getBoundingClientRect().x;
      if (Math.abs(dx) > 1) t.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 130, easing: 'ease-out' });
    });
  }
}
