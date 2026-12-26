import type { Settings } from '../../game/save';
import type { FileKind } from '../../sim/types';
import { fileKey, tips } from './files';
import { count, el, folder, LOGO_20, peopleTag, onMuted, Screen, showMuted, svg, type ScreenOpts } from './kit';

export type PauseChoice = 'resume' | 'settings' | 'quit';

export interface PauseOpts extends ScreenOpts {
  /** What is going on underneath: "Gale / TIDEWATER", your folder, the people with you and safe, the bar. */
  place?: string;
  files?: readonly FileKind[];
  people?: number;
  install?: number;
  /** The game moved on without the menu: close it as if the player had resumed. */
  signal?: AbortSignal;
}

function asDialog(screen: Screen, name: string): void {
  screen.root.setAttribute('role', 'dialog');
  screen.root.setAttribute('aria-modal', 'true');
  screen.root.setAttribute('aria-label', name);
}

/** Your terminal, over a battle or the map: where you are, what you have, and three commands. Esc closes it again. */
export async function pauseMenu(host: HTMLElement, opts: PauseOpts = {}): Promise<PauseChoice> {
  const screen = new Screen(host, 'pause', opts);
  asDialog(screen, 'Paused');
  const w = folder('paused', 'mine', 'menu-win pause-win', opts.place ? [el('span', 'pm-place', opts.place)] : []);
  if (opts.files) w.body.append(el('div', 'pm-files', ...opts.files.map((k) => fileKey(k))));
  if (opts.people !== undefined || opts.install !== undefined) {
    const line = el('div', 'pm-line');
    if (opts.people !== undefined) line.append(peopleTag(opts.people));
    if (opts.install !== undefined) {
      const fill = el('i');
      fill.style.width = `${opts.install}%`;
      line.append(el('div', 'install dark', svg(LOGO_20, 'dlg-logo'), el('div', 'bar', fill), el('span', 'pct', `${count(opts.install)}%`)));
    }
    w.body.append(line);
  }
  const bar = el('i', 'pm-bar'), list = el('nav', 'pm-list', bar);
  w.body.append(list);
  screen.root.append(w.root);
  tips(screen);
  screen.sound('open');
  const choice = await new Promise<PauseChoice>((resolve) => {
    const rows: [string, PauseChoice][] = [['resume', 'resume'], ['settings', 'settings'], ['quit to title', 'quit']];
    for (const [label, value] of rows) {
      const b = screen.button(label, 'pm-row', () => resolve(value));
      // One bar for the mouse and the keyboard: pointing at a row focuses it.
      b.addEventListener('pointerenter', () => b.focus({ preventScroll: true }));
      b.addEventListener('focus', () => {
        for (const r of list.children) r.classList.toggle('lit', r === b);
        bar.style.transform = `translateY(${b.offsetTop}px)`;
      });
      list.append(b);
    }
    list.querySelector('button')!.focus({ preventScroll: true });
    screen.onKey = (e) => { if (e.key !== 'Escape') return false; resolve('resume'); return true; };
    if (opts.signal?.aborted) resolve('resume');
    opts.signal?.addEventListener('abort', () => resolve('resume'), { once: true });
  });
  await screen.leave(0.16);
  return choice;
}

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
  const setMuted = (muted: boolean): void => { change({ muted }); showMuted(muted); };

  const slider = (label: string, key: 'music' | 'effects'): HTMLElement => {
    const input = el('input');
    input.type = 'range'; input.min = '0'; input.max = '10'; input.step = '1';
    input.value = String(Math.round(s[key] * 10));
    const value = el('b', 'set-value');
    const paint = (): void => { input.style.setProperty('--v', `${Number(input.value) * 10}%`); value.textContent = input.value; };
    paint();
    input.addEventListener('input', () => {
      paint();
      change({ [key]: Number(input.value) / 10 });
      // Whoever turns the sound up wants to hear it.
      if (s.muted && s[key] > 0) { setMuted(false); sound.set(false); }
      screen.sound('count');
    });
    return el('label', 'set-row', el('span', '', label), el('span', 'set-slide', input, value));
  };
  const toggle = <T,>(label: string, options: [string, T][], now: T, act: (v: T) => void): { row: HTMLElement; set(v: T): void } => {
    const buttons = options.map(([name, value]) => screen.button(name, 'seg', () => { act(value); set(value); }));
    const set = (v: T): void => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i]![1] === v)));
    set(now);
    return { row: el('div', 'set-row', el('span', '', label), el('div', 'segs', ...buttons)), set };
  };
  const sound = toggle('Sound', [['On', false], ['Off', true]], s.muted, setMuted);

  // M works in here, too.
  const deaf = onMuted((muted) => { s = { ...s, muted }; sound.set(muted); });

  asDialog(screen, 'Settings');
  const w = folder('settings', 'mine', 'menu-win settings-win');
  screen.root.append(w.root);
  screen.sound('open');
  await new Promise<void>((resolve) => {
    w.body.append(
      sound.row, slider('Music', 'music'), slider('Effects', 'effects'),
      toggle('Motion', [['Full', false], ['Reduced', true]], s.reducedMotion, (v) => {
        screen.root.classList.toggle('reduced', v);
        change({ reducedMotion: v });
      }).row,
      toggle<Settings['quality']>('Quality', [['Auto', 'auto'], ['High', 'high'], ['Low', 'low']], s.quality, (v) => change({ quality: v })).row,
      el('div', 'set-row', el('span', '', 'Progress'), eraseButton(screen, opts.onEraseSave)),
      screen.button('Done', 'primary wide', resolve),
    );
    screen.onKey = (e) => { if (e.key !== 'Escape') return false; resolve(); return true; };
  });
  deaf();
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
