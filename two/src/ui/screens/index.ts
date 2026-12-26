import '../kit';
import '../screens.css';
import type { ScreenHost, Screens, Settings } from '../../app/types';
import type { Desk, Page } from './dom';
import { approach } from './approach';
import { ending } from './ending';
import { lost } from './lost';
import { menu } from './menu';
import { outcome } from './outcome';
import { prepare } from './prepare';
import { protocol } from './protocol';
import { readSettings, saveSettings } from './settings';
import { title } from './title';

export { readSettings } from './settings';
export { suitsPicture } from './suits3d';

/** One screen is open at a time, with the menu above it. Opening a screen closes the one before; its promise then stays open. */
export function createScreens(root: HTMLElement, host: ScreenHost): Screens {
  const pages: Page[] = [];
  let settings = readSettings();
  const desk: Desk = {
    host, root,
    settings: () => settings,
    top: () => pages[pages.length - 1] ?? null,
    push: (p) => { pages.push(p); },
    drop: (p) => { const i = pages.indexOf(p); if (i >= 0) pages.splice(i, 1); },
    menu: () => { if (host.menu) host.menu(); else void open(false); },
  };
  const change = (s: Settings): void => {
    settings = s;
    saveSettings(s);
    for (const p of pages) p.el.classList.toggle('calm', s.calm);
    host.settings?.(s);
  };
  const open = (inMission: boolean): Promise<'resume' | 'restart' | 'quit'> => menu(desk, inMission, change);
  const clear = (): void => { for (const p of [...pages]) p.close(0); };
  addEventListener('keydown', (e) => {
    const p = desk.top();
    if (!p) return;
    p.onKey(e);
    e.stopImmediatePropagation();
  }, true);
  host.settings?.(settings);
  return {
    title: (saved) => { clear(); return title(desk, saved); },
    approach: (b) => { clear(); return approach(desk, b); },
    prepare: (b) => { clear(); return prepare(desk, b); },
    outcome: (b, r, c) => { clear(); return outcome(desk, b, r, c); },
    protocol: (l, c) => { clear(); return protocol(desk, l, c); },
    ending: (w) => { clear(); return ending(desk, w); },
    lost: () => { clear(); return lost(desk); },
    menu: open,
  };
}
