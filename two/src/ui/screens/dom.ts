import type { ScreenHost, Settings, UiSound } from '../../app/types';

export type Child = Node | string | null | undefined | false;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const k of kids) if (k) e.append(k);
  return e;
}
const NS = 'http://www.w3.org/2000/svg';
export function svg(tag: string, a: Record<string, string | number>, ...kids: (Node | string)[]): SVGElement {
  const e = document.createElementNS(NS, tag);
  for (const k in a) e.setAttribute(k, String(a[k]));
  e.append(...kids);
  return e;
}

/** Waits in order; `hurry` makes the current and all later waits end at once. */
export class Run {
  private hurried = false;
  private dead = false;
  private open = new Set<() => void>();
  constructor(private paused: () => boolean, private calm: () => boolean) {}
  get done(): boolean { return this.hurried; }
  hurry(): void { this.hurried = true; for (const f of [...this.open]) f(); }
  /** The page is gone: whatever was waiting never goes on. */
  stop(): void { this.dead = true; }
  /** Ends only the wait that is running now. */
  step(): void { for (const f of [...this.open]) f(); }
  wait(ms: number): Promise<void> { return this.until(() => false, ms); }
  /** Ends when `test` is true, or after `max` ms of unpaused time. */
  until(test: () => boolean, max: number): Promise<void> {
    if (this.dead) return new Promise(() => undefined);
    if (this.hurried) return Promise.resolve();
    const limit = this.calm() ? Math.min(max, 60 + max * 0.5) : max;
    return new Promise((res) => {
      let t = 0, last = performance.now(), id = 0;
      const end = (): void => { cancelAnimationFrame(id); this.open.delete(end); res(); };
      const step = (now: number): void => {
        if (this.dead) return;
        if (!this.paused()) t += Math.min(200, now - last);
        last = now;
        if (t >= limit || test()) end(); else id = requestAnimationFrame(step);
      };
      this.open.add(end);
      id = requestAnimationFrame(step);
    });
  }
}

export interface Desk {
  host: ScreenHost;
  root: HTMLElement;
  settings(): Settings;
  /** The page that has the keyboard. */
  top(): Page | null;
  push(p: Page): void;
  drop(p: Page): void;
  menu(): void;
}

/** One screen: a layer over the picture, its keys and its clock. Only the topmost page hears keys. */
export class Page {
  readonly el: HTMLElement;
  readonly run: Run;
  key: (e: KeyboardEvent) => boolean = () => false;
  /** What Enter does when nothing is focused and nothing is still being shown. */
  primary: HTMLButtonElement | null = null;
  tick: ((t: number, dt: number) => void) | null = null;
  closed = false;
  /** Enter and a click move on by one step instead of showing everything at once. */
  slow = false;
  /** Runs once when the page closes, however it closes. */
  gone: (() => void) | null = null;
  private began = performance.now();
  private last = this.began;
  private raf = 0;

  constructor(readonly desk: Desk, name: string, private escape: () => void = () => desk.menu()) {
    this.el = h('section', `scr scr-${name}`);
    this.el.classList.toggle('calm', desk.settings().calm);
    this.run = new Run(() => desk.top() !== this, () => desk.settings().calm);
    desk.root.append(this.el);
    desk.push(this);
    const frame = (now: number): void => {
      if (this.closed) return;
      this.raf = requestAnimationFrame(frame);
      const dt = Math.min(0.2, (now - this.last) / 1000);
      this.last = now;
      if (desk.top() === this) this.tick?.((now - this.began) / 1000, dt);
    };
    this.raf = requestAnimationFrame(frame);
    this.el.addEventListener('pointerover', (e) => {
      const b = (e.target as HTMLElement).closest?.('button:not(:disabled)');
      if (b && !b.contains(e.relatedTarget as Node | null)) this.sound('hover');
    });
  }
  sound(n: UiSound): void { this.desk.host.sound(n); }

  hurry(): void { if (this.slow) this.run.step(); else this.run.hurry(); }

  onKey(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') { e.preventDefault(); this.escape(); return; }
    if (this.key(e)) { e.preventDefault(); return; }
    const go = e.key === 'Enter' || e.key === ' ';
    const focus = document.activeElement;
    if (go && !this.run.done && !(focus instanceof HTMLButtonElement && this.el.contains(focus))) { e.preventDefault(); if (!e.repeat) this.hurry(); return; }
    if (go && !(focus instanceof HTMLElement && this.el.contains(focus) && focus !== this.el)) {
      e.preventDefault();
      if (!e.repeat && this.primary && !this.primary.disabled && this.primary.isConnected) this.primary.click();
      return;
    }
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
    if (step && !(focus instanceof HTMLInputElement)) {
      const all = [...this.el.querySelectorAll<HTMLElement>('button:not(:disabled),input,[tabindex="0"]')].filter((x) => x.offsetParent !== null);
      if (!all.length) return;
      const i = all.indexOf(focus as HTMLElement);
      all[(i + step + (i < 0 && step < 0 ? 1 : 0) + all.length) % all.length]!.focus();
      e.preventDefault();
    }
  }

  close(ms = 260): void {
    if (this.closed) return;
    this.closed = true;
    this.run.stop();
    cancelAnimationFrame(this.raf);
    this.desk.drop(this);
    this.gone?.();
    if (ms <= 0 || this.desk.settings().calm) { this.el.remove(); return; }
    this.el.style.transition = `opacity ${ms}ms linear`;
    this.el.style.pointerEvents = 'none';
    this.el.style.opacity = '0';
    setTimeout(() => this.el.remove(), ms + 40);
  }
}

export function button(label: string, key: string | null, on: () => void, cls = ''): HTMLButtonElement {
  const b = h('button', `btn ${cls}`.trim(), h('span', 'btn-t', label), key && h('kbd', '', key));
  b.type = 'button';
  b.addEventListener('click', on);
  return b;
}
export function pane(cls: string, title: string, note: Child, ...kids: Child[]): HTMLElement {
  return h('section', `pane ${cls}`, h('header', 'pane-h', h('h2', '', title), note && h('span', 'pane-n', note)), h('div', 'pane-b', ...kids));
}
export function rows(...r: [string, Child][]): HTMLElement {
  return h('dl', 'rows', ...r.map(([k, v]) => h('div', '', h('dt', '', k), h('dd', '', v))));
}
/** Lets the pieces appear one after the other. */
export async function reveal(run: Run, els: Iterable<Element>, ms: number): Promise<void> {
  const all = [...els];
  for (const e of all) e.classList.add('hid');
  for (const e of all) { await run.wait(ms); e.classList.remove('hid'); }
}
/** Writes a line letter by letter, as the terminal receives it. */
export async function type(run: Run, el: HTMLElement, text: string, perChar: number, each?: () => void): Promise<void> {
  for (let i = 1; i <= text.length; i++) {
    if (run.done) break;
    el.textContent = text.slice(0, i);
    if (i % 3 === 1) each?.();
    await run.wait(perChar * (/[.:,]/.test(text[i - 1]!) ? 6 : 1));
  }
  el.textContent = text;
}
