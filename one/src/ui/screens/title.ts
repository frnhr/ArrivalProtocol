import type { Film, ScreenSpot } from '../../game/contracts';
import type { FileKind } from '../../sim/types';
import { fileRow, tips } from './files';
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
  let width = 0, height = 0, floor = 0, wall = 0, ceiling = 0, landed = { right: 0, top: 0 };
  const measure = (): void => {
    const { hidden } = w.root;
    w.root.hidden = false;                           // a hidden window has no size
    width = w.root.offsetWidth; height = w.root.offsetHeight;
    w.root.hidden = hidden;
    const logo = screen.root.querySelector<HTMLElement>('.logo')!, float = screen.root.querySelector<HTMLElement>('.dlg-float')!;
    const home = screen.root.querySelector<HTMLElement>('.landed');
    landed = home ? { right: home.offsetLeft + home.offsetWidth + 12, top: home.offsetTop - 10 } : { right: 0, top: 0 };
    ceiling = logo.offsetTop + logo.offsetHeight + 12;
    floor = screen.root.querySelector<HTMLElement>('.title-foot')!.offsetTop - 14;
    wall = float.offsetLeft - 24;
  };
  screen.listen(window, 'resize', measure);
  let x = NaN, y = NaN;
  screen.time.frame((dt) => {
    const s = spot();
    if (!width) measure();
    const toX = s ? Math.min(wall - width, s.x + s.r * 1.85) : 0, bottom = toX < landed.right ? Math.min(floor, landed.top) : floor;
    // On a small screen there may be no free place beside the ship. Then it goes without: never over the ship, the name or a
    // button. The slack keeps a ship that bobs at the limit from blinking its window on and off.
    const slack = w.root.hidden ? 0 : 16;
    const seen = s !== null && s.visible && toX >= Math.max(8, s.x + s.r * 1.4) - slack && bottom - height >= ceiling - slack;
    if (w.root.hidden === seen) { w.root.hidden = wire.hidden = !seen; if (!seen) x = NaN; }
    if (!s || !seen) return;
    const toY = Math.max(ceiling, Math.min(bottom - height, s.y - height * 0.2));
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

/**
 * What happened, without a word from you: the update goes from ship to ship, the windows go out, one ship is left.
 * Seven seconds; a click or a key ends it. The caller hands over the film's set; it is ended here. Without one (dev pages)
 * only 2.0's words are played.
 */
export async function openingFilm(host: HTMLElement, opts: ScreenOpts & { film?: Film } = {}): Promise<void> {
  const screen = new Screen(host, 'film', opts);
  const { root, time } = screen;
  const film = opts.film, ships = film?.ships ?? 0;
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
      for (const until = Math.ceil(ships * (i + 1) / lines.length); next < until; next++) {
        if (over) return;
        film?.take(next);
        screen.sound('count');
        await time.wait(TAKING / ships);
      }
      await time.wait(0.5);
    }
    await time.wait(0.4);
    if (over) return;
    lines.forEach((l) => l.remove());
    dlg.body.append(el('p', 'shown', '1 device could not be updated.'));
    film?.pushIn();
    screen.sound('snap');
    await time.wait(2);
  };
  await script();
  await screen.leave(0.3);
  film?.end();
}
const TAKING = 2.1;                                  // seconds the update needs for a whole convoy, however big
