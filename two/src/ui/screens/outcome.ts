import type { FileKind, Result, ShipBrief } from '../../app/types';
import { button, h, Page, pane, reveal, type Desk } from './dom';
import { row } from './files';
import { outcomeLines, W } from './words';

export interface Change { home: string[]; dead: string[]; joined: string[]; files: FileKind[] }

export function outcome(desk: Desk, brief: ShipBrief, result: Result, change: Change): Promise<void> {
  return new Promise((resolve) => {
    const O = W.outcome, p = new Page(desk, 'outcome'), space = desk.host.space, burn = result.end === 'burned';
    const go = button(O.on, 'Enter', () => { desk.host.sound('confirm'); p.close(500); resolve(); }, 'is-main is-wide');
    p.primary = go;

    const people = h('ul', 'names', ...change.home.map((n) => h('li', '', h('span', '', n), h('span', '', O.home), h('span', 'dim', change.joined.includes(n) ? O.joined : ''))),
      ...change.dead.map((n) => h('li', 'is-dead', h('span', '', n), h('span', '', O.dead), h('span', ''))), !change.home.length && !change.dead.length && h('li', '', h('span', '', O.noOne)));
    const kinds = [...new Set(change.files)].map((k) => [k, change.files.filter((f) => f === k).length] as const);
    const files = h('div', 'k out-files', ...(kinds.length ? kinds.map(([k, n]) => row(k, { still: true, note: `${n}` })) : [h('p', 'dim', O.noFiles)]));
    const head = h('div', 'out-h', h('h1', '', brief.ship), h('p', '', outcomeLines(brief, result, change)[0]!));
    const walked = result.docked.length;
    const guests = h('div', 'out-g', walked ? h('p', 'is-harm', O.walked) : h('p', 'dim', O.noGuests), ...result.docked.map((n) => h('p', 'is-harm', n)), result.caged > 0 && h('p', '', `${O.caged} ${result.caged}.`));

    const quiet = h('div', 'out-now'), say = (t: string): void => { quiet.textContent = t; };
    p.el.append(quiet);
    p.el.addEventListener('pointerdown', () => p.run.hurry());
    void (async () => {
      const shown = (): boolean => !space.playing();
      if (result.end === 'lost') space.hide(); else await Promise.race([space.shot(burn ? 'burn' : 'dock', { ship: brief.id }).catch(() => undefined), new Promise((r) => setTimeout(r, 6000))]);
      if (burn) {
        // Nothing is written until the flash has been and gone.
        await p.run.wait(1500);
        await p.run.until(shown, 40000);
        await p.run.wait(3200);
        p.el.append(h('div', 'out out-burn', head, people, pane('out-p', O.files, null, files), result.caged > 0 && pane('out-p', O.guests, null, h('p', '', `${O.caged} ${result.caged}.`)), go));
      } else if (result.end === 'docked') {
        say(`${O.docking} ${brief.ship}`);
        await p.run.wait(1200);
        await p.run.until(shown, 30000);
        say('');
        await p.run.wait(500);
        p.el.append(h('div', 'out out-dock', head, pane('out-p', O.people, String(change.home.length), people), pane('out-p', O.files, String(change.files.length), files), pane('out-p', O.guests, walked ? String(walked) : null, guests), go));
      } else {
        await p.run.wait(1800);
        p.el.append(h('div', 'out out-lost', head, people, go));
      }
      const again = p.run.done;
      const box = p.el.querySelector('.out')!;
      if (!again) await reveal(p.run, [head, ...people.children, ...[...box.children].filter((e) => e !== head && !e.contains(people) && e !== people && e !== go), go], burn ? 620 : 300);
      p.run.hurry();
    })();
  });
}
