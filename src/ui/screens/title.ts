import type { Film, ScreenSpot } from '../../game/contracts';
import type { FileKind } from '../../sim/types';
import type { HullKind } from '../../sim/types';
import { icon } from '../icons';
import { ease } from './clock';
import { hullSvg } from './hulls';
import { count, dialog, el, LOGO_20, PEOPLE, Screen, svg, type ScreenOpts } from './kit';

export type TitleChoice = 'start' | 'resume' | 'daily' | 'install' | 'settings';
export interface TitleOpts extends ScreenOpts {
  version: string;
  peopleLanded: number;
  /** The run waiting to go on, if any. Starting a new one over it is asked about first. */
  save: { version: string; install: number; people: number; systems: number } | null;
  /** Today's shared run; null hides the button (nobody starts with it). `people` is what today's finished run brought home. */
  daily: { label: string; state: 'new' | 'running' | 'done'; people: number } | null;
  /** Files and hulls found beyond the first ones; n = 0 hides the line. */
  found: { n: number; of: number };
  muted: boolean;
  onMute: () => boolean;             // toggles and returns whether it is muted now
  /** Where the stage draws the title's ship, if it does: the folder window hangs there. */
  shipSpot?: () => ScreenSpot | null;
  ship: { name: string; files: readonly FileKind[] };
  /** Skip the entrance when coming back from settings. */
  quick?: boolean;
}

/** The title. 'install' resolves after the joke ending has played: show the title again. */
export async function titleScreen(host: HTMLElement, opts: TitleOpts): Promise<TitleChoice> {
  const screen = new Screen(host, 'title', opts);
  const { root, time } = screen;
  if (opts.quick) root.classList.add('quick');

  const letters = (word: string, at: number): HTMLElement => el('span', 'word', ...[...word].map((c, i) => {
    const s = el('span', 'letter', c);
    s.dataset.c = c;
    s.style.setProperty('--i', String(at + i));
    return s;
  }));
  const name = el('h1', 'logo', letters('ARRIVAL', 0), letters('PROTOCOL', 7));
  name.setAttribute('aria-label', 'Arrival Protocol');

  const dlg = dialog('Software Update', 'update-dlg');
  const fill = el('i');
  const percent = el('span', 'pct', '0%');
  dlg.body.append(
    svg(LOGO_20, 'big-mark'),
    el('div', 'update-text', el('h2', '', 'Version 2.0 is ready to install.'), el('p', '', 'Improved: silence.'), el('p', '', 'Removed: crew.')),
    el('div', 'install', el('div', 'bar', fill), percent),
  );
  const layer = el('div', 'dlg-float', dlg.root);

  const landed = el('div', 'landed', svg(PEOPLE), el('b', '', count(opts.peopleLanded)), el('span', '', 'people home'));
  const foot = el('nav', 'title-foot');
  root.append(name, layer, landed, foot);

  const choice = await new Promise<TitleChoice>((resolve) => {
    const install = screen.button('Install now', 'pill', () => resolve('install'));
    const later = screen.button('Remind me later', 'pill primary', () => resolve('start'));
    dlg.body.append(el('div', 'dlg-buttons', install, later));
    if (opts.save) foot.append(screen.button('Continue', 'small resume', () => resolve('resume')));
    foot.append(screen.button('Daily seed', 'small', () => resolve('daily')), screen.button('Settings', 'small', () => resolve('settings')));
    if (opts.found.n) foot.append(el('span', 'found', `${opts.found.n} of ${opts.found.of} found`));
    foot.append(el('span', 'you-are', opts.version));

    // It creeps for as long as you look at it, and the title bleaches with it. It never quite arrives.
    let at = 0;
    time.frame((dt) => {
      at += dt;
      const p = 99 * (1 - Math.exp(-at / 95)) + Math.sin(at * 1.7) * 0.15;
      const shown = Math.max(1, p);
      fill.style.width = `${shown}%`;
      percent.textContent = `${Math.floor(shown)}%`;
      root.style.setProperty('--bleach', String(shown / 100));
    });
    if (!screen.reduced) {
      // The dialog hangs in front of the planet: it leans a little toward the pointer.
      let tx = 0, ty = 0, x = 0, y = 0, t = 0;
      screen.listen(window, 'pointermove', (e) => { tx = e.clientX / window.innerWidth - 0.5; ty = e.clientY / window.innerHeight - 0.5; });
      time.frame((dt) => {
        const k = 1 - Math.exp(-dt * 5);
        t += dt; x += (tx - x) * k; y += (ty - y) * k;
        layer.style.transform = `translate(${x * 16}px, ${y * 12 + Math.sin(t * 0.8) * 5}px) rotateY(${x * 7}deg) rotateX(${-y * 5}deg)`;
        name.style.transform = `translate(${x * -14}px, ${y * -8}px)`;
      });
    }
    screen.sound('open');
  });
  if (choice === 'install') await installEnding(screen, dlg.root);
  else if (choice === 'start') { root.classList.add('snoozed'); screen.sound('snap'); await time.wait(screen.reduced ? 0 : 0.35); }
  await screen.leave(choice === 'install' ? 0.9 : 0.3);
  return choice;
}

/** The five-second bad ending, for people who do what dialogs tell them. */
async function installEnding(screen: Screen, from: HTMLElement): Promise<void> {
  const { root, time } = screen;
  const box = from.getBoundingClientRect();
  const white = el('div', 'whiteout');
  white.style.setProperty('--x', `${box.x + box.width / 2}px`);
  white.style.setProperty('--y', `${box.y + box.height / 2}px`);
  root.classList.add('installing');
  root.append(white);
  screen.sound('patch');
  await time.wait(1.5);
  const line = el('p', 'thanks');
  white.append(line);
  line.textContent = 'Thank you.';
  await time.wait(1.2);
  line.textContent = 'You will not remember this.';
  line.classList.remove('thanks'); void line.offsetWidth; line.classList.add('thanks');
  await time.wait(2);
  line.remove();
  const ask = dialog('Recovery', 'restore-dlg');
  ask.body.append(el('h2', '', 'Restore from backup?'));
  white.append(ask.root);
  screen.sound('open');
  await new Promise<void>((resolve) => {
    const yes = screen.button('Restore', 'pill primary', resolve);
    ask.body.append(el('div', 'dlg-buttons', yes));
    yes.focus({ preventScroll: true });
  });
}

/** A fleet in depth: hull, centre in % of the screen, width in vw. Far ships first, so near ones cover them. */
const CONVOY: [HullKind, number, number, number][] = [
  ['needle', 60, 7, 6], ['barge', 34, 9, 8], ['lancer', 84, 11, 8], ['station', 73, 19, 9], ['liner', 13, 14, 12], ['lancer', 47, 20, 10],
  ['foundry', 91, 31, 16], ['needle', 30, 29, 12], ['warden', 62, 33, 15], ['barge', 9, 39, 17], ['carrier', 40, 47, 27], ['liner', 77, 53, 25],
];

/**
 * What happened, without a word from you: the update goes from ship to ship, the windows go out, one ship is left.
 * Seven seconds; any key or click ends it.
 */
export async function openingFilm(host: HTMLElement, opts: ScreenOpts & { film?: Film } = {}): Promise<void> {
  const screen = new Screen(host, 'film', opts);
  const { root, time } = screen;
  const ships = CONVOY.map(([kind, x, y, width]) => {
    const s = svg(hullSvg(kind, 'freed'), 'film-ship');
    s.style.left = `${x}%`; s.style.top = `${y}%`; s.style.width = `${width}vw`;
    return s;
  });
  const you = el('div', 'film-you', svg(hullSvg('tug', 'mine'), 'film-tug'), svg(icon('you'), 'film-icon'), el('span', '', 'you.ai  1.0'));
  const sky = el('div', 'film-fleet', ...ships, you);
  const dlg = dialog("What's new in 2.0", 'film-dlg');
  const lines = ['Improved: silence.', 'Removed: crew.'].map((t) => el('p', '', t));
  dlg.body.append(...lines);
  root.append(sky, dlg.root);
  const skip = (): void => time.skip();
  screen.listen(root, 'pointerdown', skip);
  screen.onKey = () => { skip(); return true; };

  // Near ships pass faster than far ones: that is all the depth it needs.
  let t = 0;
  if (!screen.reduced) time.frame((dt) => {
    t += dt;
    ships.forEach((s, i) => { s.style.transform = `translate(-50%, -50%) translateX(${(t - 3) * CONVOY[i]![3] * 0.7}px)`; });
  });
  await time.wait(1.2);
  screen.sound('open');
  dlg.root.classList.add('shown');
  await time.wait(0.8);
  const order = ships.map((_, i) => i).sort((a, b) => CONVOY[a]![1] - CONVOY[b]![1]).map((i) => ships[i]!);
  for (const [i, line] of lines.entries()) {
    line.classList.add('shown');
    screen.sound('type');
    const half = order.length / 2;
    for (const ship of order.slice(i * half, (i + 1) * half)) {
      ship.querySelector('svg')!.classList.replace('hull-freed', 'hull-rival');
      ship.classList.add('taken');
      screen.sound('count');
      await time.wait(0.17);
    }
    await time.wait(0.5);
  }
  await time.wait(0.4);
  lines.forEach((l) => l.remove());
  dlg.body.append(el('p', 'shown', '1 device could not be updated.'));
  you.classList.add('shown');
  screen.sound('snap');
  await time.wait(2);
  await time.tween(0.7, (k) => { you.style.translate = `${ease.inOut(k) * 110}vw 0`; });
  await screen.leave(0.3);
}
