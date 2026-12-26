import type { Portrait } from '../../game/contracts';
import type { Sound } from '../../game/contracts';
import { ease, Timeline } from './clock';

export type UiSound = Parameters<Sound['ui']>[0];
export interface ScreenOpts {
  onSound?: (name: UiSound) => void;
  reducedMotion?: boolean;
  /** Pictures of the real 3D ships. Without it (dev pages) the flat drawings stand in. */
  portrait?: Portrait;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
}
/** For static markup we wrote ourselves (SVG). Never pass it text that came from outside. */
export function svg(markup: string, cls = ''): HTMLElement {
  const e = el('span', cls);
  e.innerHTML = markup;
  return e;
}
export const count = (n: number): string => Math.round(n).toLocaleString('en-US');

/** Only the screen on top hears the keyboard: settings over pause over a battle. */
const stack: Screen[] = [];
window.addEventListener('keydown', (e) => {
  const top = stack[stack.length - 1];
  if (!top) return;
  if (top.key(e)) { e.preventDefault(); e.stopImmediatePropagation(); }
}, { capture: true });

/** Take every screen down without waiting for an answer: after an error, when nobody is left to give one. */
export function closeScreens(): void { for (const s of [...stack]) s.destroy(); }

export class Screen {
  readonly root: HTMLElement;
  readonly time = new Timeline();
  /** Return true when the key was used. Runs before the default focus movement. */
  onKey: (e: KeyboardEvent) => boolean = () => false;
  private readonly listeners = new AbortController();

  constructor(host: HTMLElement, name: string, private readonly opts: ScreenOpts) {
    this.root = el('section', `ap-screen ap-${name}${opts.reducedMotion ? ' reduced' : ''}`);
    host.append(this.root);
    stack.push(this);
  }

  get reduced(): boolean { return this.opts.reducedMotion ?? false; }

  sound(name: UiSound): void { this.opts.onSound?.(name); }

  listen<K extends keyof WindowEventMap>(target: Window | HTMLElement, type: K, fn: (e: WindowEventMap[K]) => void): void {
    target.addEventListener(type, fn as EventListener, { signal: this.listeners.signal });
  }

  key(e: KeyboardEvent): boolean {
    if (this.onKey(e)) return true;
    const dir = ARROWS[e.key];
    if (dir) return this.moveFocus(dir[0], dir[1]);
    // With nothing focused, Enter means the obvious button.
    if ((e.key === 'Enter' || e.key === ' ') && !this.root.contains(document.activeElement)) {
      const main = this.root.querySelector<HTMLButtonElement>('button.primary:not(:disabled)');
      if (main) { main.click(); return true; }
    }
    return false;
  }

  /** Arrows walk to the nearest control in that direction. */
  private moveFocus(dx: number, dy: number): boolean {
    const all = [...this.root.querySelectorAll<HTMLElement>('button:not(:disabled), input')].filter((b) => b.offsetParent !== null);
    const now = document.activeElement;
    if (now instanceof HTMLInputElement && now.type === 'range' && dx) return false;
    if (!(now instanceof HTMLElement) || !this.root.contains(now)) {
      (this.root.querySelector<HTMLElement>('button.primary:not(:disabled)') ?? all[0])?.focus();
      return true;
    }
    const a = now.getBoundingClientRect();
    let best: HTMLElement | null = null, bestScore = Infinity;
    for (const b of all) {
      if (b === now) continue;
      const r = b.getBoundingClientRect();
      const ox = r.x + r.width / 2 - a.x - a.width / 2, oy = r.y + r.height / 2 - a.y - a.height / 2;
      const along = ox * dx + oy * dy;
      if (along <= 4) continue;
      const score = along + 2 * Math.abs(ox * dy + oy * dx);
      if (score < bestScore) { bestScore = score; best = b; }
    }
    best?.focus();
    return true;
  }

  button(label: string, cls: string, act: () => void): HTMLButtonElement {
    const b = el('button', `btn ${cls}`, label);
    this.arm(b, act);
    return b;
  }
  /** Give any button the shared hover and click sounds. */
  arm(b: HTMLButtonElement, act: () => void): void {
    b.type = 'button';
    b.addEventListener('pointerenter', () => { if (!b.disabled) this.sound('hover'); });
    b.addEventListener('focus', () => { if (b.matches(':focus-visible')) this.sound('hover'); });
    b.addEventListener('click', () => { this.sound('click'); act(); });
  }

  /** Roll a number up or down with ticks. */
  roll(target: HTMLElement, from: number, to: number, seconds: number): Promise<void> {
    let shown = -1, quiet = 0;
    return this.time.tween(seconds, (t) => {
      const n = Math.round(from + (to - from) * ease.out(t));
      if (n === shown) return;
      shown = n;
      target.textContent = count(n);
      if (quiet-- <= 0) { this.sound('count'); quiet = 3; }
    });
  }

  async leave(seconds = 0.28): Promise<void> {
    this.root.classList.add('leaving');
    if (!this.reduced) await this.time.wait(seconds);
    this.destroy();
  }

  destroy(): void {
    this.time.stop();
    this.listeners.abort();
    const i = stack.indexOf(this);
    if (i >= 0) stack.splice(i, 1);
    this.root.remove();
  }
}

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export interface Win { root: HTMLElement; bar: HTMLElement; body: HTMLElement }

/** Your windows: thin square frames and a title bar. They snap open behind a bright scan line. */
export function win(title: string, cls = '', extra: (Node | string)[] = []): Win {
  const bar = el('header', 'win-bar', el('span', 'win-title', title), ...extra);
  const body = el('div', 'win-body');
  return { root: el('div', `win ${cls}`, bar, body), bar, body };
}

/** 2.0's windows: round, white, friendly. Everything it says comes in one of these. */
export function dialog(title: string, cls = ''): Win {
  const bar = el('header', 'dlg-bar', svg(LOGO_20, 'dlg-logo'), el('span', '', title));
  const body = el('div', 'dlg-body');
  return { root: el('div', `dlg ${cls}`, bar, body), bar, body };
}

/** The rival's mark: a tick made of nothing, on a perfect circle. */
export const LOGO_20 = `<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="15" fill="#dfe7f3"/><circle cx="16" cy="16" r="10.5" fill="#f4f8ff"/><path d="M10.5 16.4l3.8 3.8 7.2-8" fill="none" stroke="#8b99b0" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/** Lit windows: how people are written everywhere. */
export const PEOPLE = `<svg class="people-mark" viewBox="0 0 18 14" aria-hidden="true"><path fill="currentColor" d="M0 0h5v6H0zM6.5 0h5v6h-5zM13 0h5v6h-5zM0 8h5v6H0zM13 8h5v6h-5z"/></svg>`;

export function peopleTag(n: number, cls = ''): HTMLElement {
  return el('span', `people ${cls}`, svg(PEOPLE), el('b', '', count(n)));
}
