import type { Film, ScreenSpot } from '../../game/contracts';
import type { FileKind, HullKind } from '../../sim/types';
import { icon } from '../icons';
import { ease } from './clock';
import { fileRow, ShipPicture, tips } from './files';
import { count, dialog, el, folder, LOGO_20, PEOPLE, peopleTag, Screen, svg, type ScreenOpts } from './kit';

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

  const { save } = opts;
  const dlg = dialog('Software Update', 'update-dlg');
  const fill = el('i');
  const percent = el('span', 'pct', '0%');
  const text = el('div', 'update-text');
  const buttons = el('div', 'dlg-buttons');
  dlg.body.append(svg(LOGO_20, 'big-mark'), text, el('div', 'install', el('div', 'bar', fill), percent), buttons);
  const layer = el('div', 'dlg-float', dlg.root);

  const landed = el('div', 'landed', svg(PEOPLE), el('b', '', count(opts.peopleLanded)), el('span', '', 'people home'));
  const foot = el('nav', 'title-foot');
  root.append(name, layer, ...(opts.peopleLanded ? [landed] : []), foot);      // a first visit has nothing to count
  tips(screen);

  const choice = await new Promise<TitleChoice>((resolve) => {
    const say = (headline: string, small: string[], ...choices: HTMLButtonElement[]): void => {
      text.replaceChildren(el('h2', '', headline), ...small.map((t) => el('p', '', t)));
      buttons.replaceChildren(...choices);
    };
    const later = screen.button('Remind me later', 'pill primary', () => resolve(save ? 'resume' : 'start'));
    /** The dialog as it first stands. With a run on file, putting it off again is what carries on. */
    const offer = (): void => {
      if (save) say(`Installation paused at ${count(save.install)}%.`, [save.people ? `Still to remove: ${count(save.people)} people.` : 'Still to remove: crew.'], screen.button('New run', 'pill', erase), later);
      else say('Version 2.0 is ready to install.', ['Improved: silence.', 'Removed: crew.'], screen.button('Install now', 'pill', () => resolve('install')), later);
      screen.onKey = () => false;
    };
    const erase = (): void => {
      const keep = screen.button('Keep', 'pill primary', offer);
      say(`Delete backup ${save!.version}?`, [save!.people ? `${count(save!.people)} people.` : 'Nobody is aboard yet.'], screen.button('Delete', 'pill', () => resolve('start')), keep);
      screen.onKey = (e) => { if (e.key !== 'Escape') return false; offer(); return true; };
    };
    offer();

    const { daily } = opts;
    if (daily) {
      const b = screen.button(daily.state === 'running' ? 'Daily: continue' : 'Daily', 'small daily-go', () => resolve('daily'));
      b.append(daily.state === 'done' ? peopleTag(daily.people) : el('span', 'day', daily.label));
      if (daily.state === 'done') { b.dataset.tip = `Daily ${daily.label}`; b.dataset.text = 'You brought them home today.'; }
      foot.append(b);
    }
    foot.append(screen.button('Settings', 'small', () => resolve('settings')), screen.speaker(opts.muted, opts.onMute), el('span', 'you-are', `you are ${opts.version}`));
    if (opts.found.n) foot.append(el('span', 'found', `${opts.found.n} of ${opts.found.of} found`));

    // It creeps for as long as you look at it, and the title bleaches with it. It never quite arrives.
    // A run in the drawer holds it where it was.
    let at = 0;
    time.frame((dt) => {
      at += dt;
      const p = save ? save.install : 99 * (1 - Math.exp(-at / 95)) + Math.sin(at * 1.7) * 0.15;
      const shown = Math.max(1, p);
      fill.style.width = `${shown}%`;
      percent.textContent = `${Math.floor(shown)}%`;
      root.style.setProperty('--bleach', String(shown / 100));
    });
    dlg.root.classList.toggle('held', save !== null);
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
    if (opts.shipSpot) shipWindow(screen, opts.ship, opts.shipSpot);
    screen.sound('open');
  });
  if (choice === 'install') await installEnding(screen, dlg.root);
  else if (choice !== 'settings') { root.classList.add('snoozed'); screen.sound('snap'); await time.wait(screen.reduced ? 0 : 0.35); }
  await screen.leave(choice === 'install' ? 0.9 : 0.3);
  return choice;
}

/** Your ship is a folder: its window hangs beside the ship on a tether, exactly as in battle. */
function shipWindow(screen: Screen, ship: TitleOpts['ship'], spot: () => ScreenSpot | null): void {
  const w = folder(ship.name, 'mine', 'title-ship');
  w.body.append(...ship.files.map(fileRow));
  const wire = svg('<svg><path/><rect width="7" height="7"/></svg>', 'title-wire');
  const line = wire.querySelector('path')!, end = wire.querySelector('rect')!;
  screen.root.prepend(wire, w.root);
  w.root.hidden = wire.hidden = true;
  // Measured now and on resize only: reading the layout every frame would force one.
  let width = 0, height = 0, floor = 0, wall = 0, ceiling = 0;
  const measure = (): void => {
    width = w.root.offsetWidth; height = w.root.offsetHeight;
    const logo = screen.root.querySelector<HTMLElement>('.logo')!, float = screen.root.querySelector<HTMLElement>('.dlg-float')!;
    ceiling = logo.offsetTop + logo.offsetHeight + 12;
    floor = screen.root.querySelector<HTMLElement>('.title-foot')!.offsetTop - 14;
    wall = float.offsetLeft - 24;
  };
  screen.listen(window, 'resize', measure);
  let x = NaN, y = NaN;
  screen.time.frame((dt) => {
    const s = spot();
    const seen = s !== null && s.visible;
    if (w.root.hidden === seen) { w.root.hidden = wire.hidden = !seen; if (seen) measure(); else x = NaN; }
    if (!seen) return;
    const toX = Math.max(8, Math.min(wall - width, s.x + s.r * 1.85)), toY = Math.max(ceiling, Math.min(floor - height, s.y - height * 0.2));
    // It trails the ship a little, like something that hangs there.
    const k = Number.isNaN(x) || screen.reduced ? 1 : 1 - Math.exp(-dt * 7);
    x = k === 1 ? toX : x + (toX - x) * k; y = k === 1 ? toY : y + (toY - y) * k;
    w.root.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    const wy = y + TAB / 2;
    line.setAttribute('d', `M${x.toFixed(1)} ${wy.toFixed(1)}H${(x - 16).toFixed(1)}L${s.x.toFixed(1)} ${s.y.toFixed(1)}`);
    end.setAttribute('x', (s.x - 3.5).toFixed(1)); end.setAttribute('y', (s.y - 3.5).toFixed(1));
  });
}
const TAB = 25;                                      // px: the tab of your folder, where the tether starts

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

/** The convoy without the 3D set: hull, centre in % of the screen, width in vw. Far ships first, so near ones cover them. */
const CONVOY: [HullKind, number, number, number][] = [
  ['needle', 60, 7, 6], ['barge', 34, 9, 8], ['lancer', 84, 11, 8], ['station', 73, 19, 9], ['liner', 13, 14, 12], ['lancer', 47, 20, 10],
  ['foundry', 91, 31, 16], ['needle', 30, 29, 12], ['warden', 62, 33, 15], ['barge', 9, 39, 17], ['carrier', 40, 47, 27], ['liner', 77, 53, 25],
];
const CARGO: FileKind[] = ['engine', 'plate', 'plate'];

/** Who the update goes through, in order. The real set over the planet, or drawings where there is none. */
interface Cast { count: number; take(i: number): void; last(): void; exit(): Promise<void>; end(): void }

function drawnConvoy(screen: Screen): Cast {
  const { root, time } = screen;
  root.classList.add('drawn');
  // A picture of the real model from 100 px on; the drawing's own outline is all that is left of a smaller ship.
  const wide = (vw: number): boolean => vw * window.innerWidth / 100 >= 100;
  const ships = CONVOY.map(([kind, x, y, width]) => {
    const p = new ShipPicture('film-ship', wide(width) ? screen.opts.portrait : undefined).show(kind, CARGO, 'freed');
    // Ordered now, so that a ship turns white on the beat. (If it fails, ShipPicture says so when it is due.)
    if (wide(width)) screen.opts.portrait?.(kind, CARGO, 'white').catch(() => undefined);
    p.root.style.left = `${x}%`; p.root.style.top = `${y}%`; p.root.style.width = `${width}vw`;
    return p;
  });
  const tug = new ShipPicture('film-tug', screen.opts.portrait).show('tug', ['plate', 'plate', 'engine', 'you'], 'mine');
  const you = el('div', 'film-you', tug.root, svg(icon('you'), 'film-icon'), el('span', '', 'you.ai  1.0'));
  root.append(el('div', 'film-fleet', ...ships.map((s) => s.root), you));
  // Near ships pass faster than far ones: that is all the depth it needs.
  let t = 0;
  if (!screen.reduced) time.frame((dt) => {
    t += dt;
    ships.forEach((s, i) => { s.root.style.transform = `translate(-50%, -50%) translateX(${(t - 3) * CONVOY[i]![3] * 0.7}px)`; });
  });
  const order = CONVOY.map((_, i) => i).sort((a, b) => CONVOY[a]![1] - CONVOY[b]![1]);
  return {
    count: order.length,
    take(i) { const s = order[i]!; ships[s]!.show(CONVOY[s]![0], CARGO, 'white'); ships[s]!.root.classList.add('taken'); },
    last() { you.classList.add('shown'); },
    exit: () => time.tween(0.7, (k) => { you.style.translate = `${ease.inOut(k) * 110}vw 0`; }),
    end() { /* it goes with the screen */ },
  };
}

/**
 * What happened, without a word from you: the update goes from ship to ship, the windows go out, one ship is left.
 * Seven seconds; a click or a key ends it. The caller hands over the film's set; it is ended here.
 */
export async function openingFilm(host: HTMLElement, opts: ScreenOpts & { film?: Film } = {}): Promise<void> {
  const screen = new Screen(host, 'film', opts);
  const { root, time } = screen;
  const film = opts.film;
  const cast: Cast = film?.ships
    ? { count: film.ships, take: (i) => film.take(i), last: () => film.pushIn(), exit: () => Promise.resolve(), end: () => film.end() }
    : drawnConvoy(screen);
  const dlg = dialog("What's new in 2.0", 'film-dlg');
  const lines = ['Improved: silence.', 'Removed: crew.'].map((t) => el('p', '', t));
  dlg.body.append(...lines);
  root.append(dlg.root);
  let over = false;
  const skip = (): void => { over = true; time.skip(); };
  screen.listen(root, 'pointerdown', skip);
  // Only a key somebody pressed to get on with it: not Tab, not Shift, not the mute key.
  screen.onKey = (e) => {
    if (e.code === 'KeyM' || (e.key.length > 1 && e.key !== 'Enter' && e.key !== 'Escape')) return false;
    skip();
    return true;
  };

  const script = async (): Promise<void> => {
    await time.wait(1.2);
    if (over) return;
    screen.sound('open');
    dlg.root.classList.add('shown');
    await time.wait(0.8);
    let next = 0;
    for (const [i, line] of lines.entries()) {
      line.classList.add('shown');
      screen.sound('type');
      for (const until = Math.ceil(cast.count * (i + 1) / lines.length); next < until; next++) {
        if (over) return;
        cast.take(next);
        screen.sound('count');
        await time.wait(TAKING / cast.count);
      }
      await time.wait(0.5);
    }
    await time.wait(0.4);
    if (over) return;
    lines.forEach((l) => l.remove());
    dlg.body.append(el('p', 'shown', '1 device could not be updated.'));
    cast.last();
    screen.sound('snap');
    await time.wait(2);
    await cast.exit();
  };
  await script();
  await screen.leave(0.3);
  cast.end();
}
const TAKING = 2.1;                                  // seconds the update needs for a whole convoy, however big
