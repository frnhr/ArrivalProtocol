import type { Quality } from '../../game/contracts';
import type { FileKind } from '../../sim/types';
import { el, Screen, win, type ScreenOpts } from './kit';

export type PauseChoice = 'resume' | 'settings' | 'quit';

/** Over a battle or the map. Esc closes it again. */
export interface PauseOpts extends ScreenOpts {
  /** What is going on underneath: "Gale / TIDEWATER", your folder, the people with you and safe, the bar. */
  place?: string;
  files?: readonly FileKind[];
  people?: number;
  install?: number;
  /** The game moved on without the menu: close it as if the player had resumed. */
  signal?: AbortSignal;
}

export async function pauseMenu(host: HTMLElement, opts: PauseOpts = {}): Promise<PauseChoice> {
  const screen = new Screen(host, 'pause', opts);
  const w = win('paused', 'menu-win');
  screen.root.append(w.root);
  screen.sound('open');
  const choice = await new Promise<PauseChoice>((resolve) => {
    w.body.append(
      screen.button('Resume', 'primary wide', () => resolve('resume')),
      screen.button('Settings', 'wide', () => resolve('settings')),
      screen.button('Quit to title', 'wide', () => resolve('quit')),
    );
    screen.onKey = (e) => { if (e.key !== 'Escape') return false; resolve('resume'); return true; };
  });
  await screen.leave(0.16);
  return choice;
}

export interface Settings { music: number; effects: number; muted: boolean; reducedMotion: boolean; quality: Quality }
export interface SettingsOpts extends ScreenOpts {
  /** After every change, with a fresh object. */
  onChange: (s: Settings) => void;
  /** The button was held down long enough. */
  onEraseSave: () => void;
}

export async function settingsPanel(host: HTMLElement, current: Settings, opts: SettingsOpts): Promise<void> {
  const screen = new Screen(host, 'settings', opts);
  let s = { ...current };
  const change = (part: Partial<Settings>): void => { s = { ...s, ...part }; opts.onChange(s); };

  const slider = (label: string, key: 'music' | 'effects'): HTMLElement => {
    const input = el('input');
    input.type = 'range'; input.min = '0'; input.max = '10'; input.step = '1';
    input.value = String(Math.round(s[key] * 10));
    const paint = (): void => input.style.setProperty('--v', `${Number(input.value) * 10}%`);
    paint();
    input.addEventListener('input', () => { paint(); change({ [key]: Number(input.value) / 10 }); screen.sound('count'); });
    return el('label', 'set-row', el('span', '', label), input);
  };
  const toggle = <T,>(label: string, options: [string, T][], now: T, set: (v: T) => void): HTMLElement => {
    const buttons = options.map(([name, value]) => {
      const b = screen.button(name, 'seg', () => { set(value); buttons.forEach((q) => q.setAttribute('aria-pressed', String(q === b))); });
      b.setAttribute('aria-pressed', String(value === now));
      return b;
    });
    return el('div', 'set-row', el('span', '', label), el('div', 'segs', ...buttons));
  };

  const w = win('settings', 'menu-win settings-win');
  screen.root.append(w.root);
  screen.sound('open');
  await new Promise<void>((resolve) => {
    w.body.append(
      slider('Music', 'music'), slider('Effects', 'effects'),
      toggle('Motion', [['Full', false], ['Reduced', true]], s.reducedMotion, (v) => {
        screen.root.classList.toggle('reduced', v);
        change({ reducedMotion: v });
      }),
      toggle<Settings['quality']>('Quality', [['Low', 'low'], ['High', 'high']], s.quality, (v) => change({ quality: v })),
      el('div', 'set-row', el('span', '', 'Save'), eraseButton(screen, opts.onEraseSave)),
      screen.button('Done', 'primary wide', resolve),
    );
    screen.onKey = (e) => { if (e.key !== 'Escape') return false; resolve(); return true; };
  });
  await screen.leave(0.16);
}

/** Nobody erases a save by a stray click: press and hold for a second. */
function eraseButton(screen: Screen, erase: () => void): HTMLButtonElement {
  const b = el('button', 'btn erase', el('span', '', 'Hold to erase'));
  b.type = 'button';
  let stop: (() => void) | null = null;
  const release = (): void => { stop?.(); stop = null; if (!b.disabled) b.style.setProperty('--hold', '0'); };
  const press = (): void => {
    if (stop || b.disabled) return;
    let at = 0;
    stop = screen.time.frame((dt) => {
      at += dt;
      b.style.setProperty('--hold', String(Math.min(1, at)));
      if (at < 1) return;
      b.disabled = true;
      release();
      b.firstElementChild!.textContent = 'Erased';
      screen.sound('drop');
      erase();
    });
  };
  b.addEventListener('pointerdown', press);
  for (const type of ['pointerup', 'pointerleave', 'pointercancel', 'blur', 'keyup'] as const) b.addEventListener(type, release);
  b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') press(); });
  return b;
}
