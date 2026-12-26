import type { Portrait, Sound } from '../../game/contracts';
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

const SPEAKER = '<path fill="currentColor" d="M2 8.5h5L13 3v18l-6-5.5H2z"/>';
const SOUND_ON = `<svg viewBox="0 0 24 24" aria-hidden="true">${SPEAKER}<path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M16.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>`;
const SOUND_OFF = `<svg viewBox="0 0 24 24" aria-hidden="true">${SPEAKER}<path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M16.5 9l6 6M22.5 9l-6 6"/></svg>`;

const speakers = new Set<(muted: boolean) => void>();
/** The sound went on or off somewhere else (settings, a key over a battle): every speaker button on a screen follows. */
export function showMuted(muted: boolean): void { for (const paint of speakers) paint(muted); }
/** Hear of it, until the returned function is called. */
export function onMuted(paint: (muted: boolean) => void): () => void {
  speakers.add(paint);
  return () => { speakers.delete(paint); };
}

/** Only the screen on top hears the keyboard: settings over pause over a battle. */
const stack: Screen[] = [];
window.addEventListener('keydown', (e) => {
  const top = stack[stack.length - 1];
  if (!top) return;
  if (top.key(e)) { e.preventDefault(); e.stopImmediatePropagation(); }
}, { capture: true });

/** What lies under the top screen takes no click, no Tab and no focus: a press there would play on behind the menu. */
function settle(): void { stack.forEach((s, i) => { s.root.inert = i < stack.length - 1; }); }

/** A phone held sideways: the map and the title have a layout of their own for it. The style sheets ask the same question. */
export const isShort = (): boolean => matchMedia('(max-height: 480px)').matches;

/** Take every screen down without waiting for an answer: after an error, when nobody is left to give one. */
export function closeScreens(): void { for (const s of [...stack]) s.destroy(); }

export class Screen {
  readonly root: HTMLElement;
  readonly time = new Timeline();
  /** Return true when the key was used. Runs before the default focus movement. */
  onKey: (e: KeyboardEvent) => boolean = () => false;
  private readonly listeners = new AbortController();
  private mute: HTMLButtonElement | null = null;
  private readonly focusBefore = document.activeElement;

  constructor(host: HTMLElement, name: string, readonly opts: ScreenOpts) {
    this.root = el('section', `ap-screen ap-${name}${opts.reducedMotion ? ' reduced' : ''}`);
    host.append(this.root);
    stack.push(this);
    settle();
  }

  get reduced(): boolean { return this.opts.reducedMotion ?? false; }

  sound(name: UiSound): void { this.opts.onSound?.(name); }

  listen<K extends keyof WindowEventMap>(target: Window | HTMLElement, type: K, fn: (e: WindowEventMap[K]) => void): void {
    target.addEventListener(type, fn as EventListener, { signal: this.listeners.signal });
  }

  /**
   * Follow the pointer of this press until it lets go. `end` is called exactly once: true for a release, false when the drag
   * was called off, by the browser, by the screen going away or by the function this returns.
   */
  track(down: PointerEvent, move: (e: PointerEvent) => void, end: (released: boolean) => void): () => void {
    const over = new AbortController(), { signal } = over;
    const finish = (released: boolean): void => { if (signal.aborted) return; over.abort(); end(released); };
    const mine = (fn: (e: PointerEvent) => void) => (e: PointerEvent): void => { if (e.pointerId === down.pointerId) fn(e); };
    window.addEventListener('pointermove', mine(move), { signal });
    window.addEventListener('pointerup', mine(() => finish(true)), { signal });
    window.addEventListener('pointercancel', mine(() => finish(false)), { signal });
    this.listeners.signal.addEventListener('abort', () => finish(false), { signal });
    return () => finish(false);
  }

  key(e: KeyboardEvent): boolean {
    // Reload, devtools, copy: the browser's own keys are never ours.
    if (e.ctrlKey || e.metaKey || e.altKey || /^F\d/.test(e.key)) return false;
    // Space is held down in battle. A key that is still down from the last screen must not decide anything on this one.
    if (e.repeat && (e.key.length === 1 || e.key === 'Enter' || e.key === 'Escape')) return true;
    if (this.onKey(e)) return true;
    if (e.code === 'KeyM' && this.mute) { this.mute.click(); return true; }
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
    const all = [...this.root.querySelectorAll<HTMLElement>('button:not(:disabled), input')].filter((b) => b.offsetParent !== null && b.tabIndex >= 0);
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
    b.addEventListener('click', (e) => {
      // A button clicked with the mouse lets go of the keyboard: the next Space means the screen's own key again.
      if (e.detail > 0) b.blur();
      this.sound('click');
      act();
    });
  }

  /** The speaker, as in battle. M presses it from anywhere on the screen. */
  speaker(muted: boolean, toggle: () => boolean): HTMLButtonElement {
    const b = this.button('', 'round', () => showMuted(toggle()));
    const paint = (off: boolean): void => {
      b.innerHTML = off ? SOUND_OFF : SOUND_ON;
      b.classList.toggle('off', off);
      b.setAttribute('aria-label', off ? 'Sound is off' : 'Sound is on');
    };
    b.dataset.tip = 'Sound'; b.dataset.key = 'M';
    paint(muted);
    speakers.add(paint);
    this.listeners.signal.addEventListener('abort', () => speakers.delete(paint));
    this.mute = b;
    return b;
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
    settle();
    // The keyboard goes back to where it was before this screen came up.
    if (i === stack.length && this.focusBefore instanceof HTMLElement && this.focusBefore.isConnected) this.focusBefore.focus({ preventScroll: true });
  }
}

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export interface Win { root: HTMLElement; bar: HTMLElement; body: HTMLElement }

/** Whose folder: the same four themes as the windows in battle. */
export type Theme = 'mine' | 'white' | 'freed' | 'plain';

/** A folder window as in battle: the name on the tab, the contents in the pocket. `extra` goes on the right of the tab. */
export function folder(name: string, theme: Theme, cls = '', extra: (Node | string)[] = []): Win {
  const head = el('header', 'fw-head', el('span', 'fw-tab', name), el('span', 'fw-gap'), ...extra);
  const body = el('div', 'fw-body');
  const root = el('div', `fw ${cls}`, head, body);
  root.dataset.theme = theme;
  return { root, bar: head, body };
}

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
