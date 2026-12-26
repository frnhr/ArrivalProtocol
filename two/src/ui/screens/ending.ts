import { button, h, Page, pane, type Desk } from './dom';
import { empty, row } from './files';
import { bar } from './frame';
import { plan } from './plan';
import { endingLines, planState, STATION_DECK, W } from './words';

export const ending = (desk: Desk, which: 'black' | 'home'): Promise<'again'> => (which === 'black' ? black(desk) : home(desk));

const said = (line: string): HTMLElement => {
  const m = /^([A-Z][A-Z' -]*):(.*)$/.exec(line);
  return m ? h('p', 'said', h('span', 'dim', `${m[1]}:`), h('span', '', m[2]!.trim())) : h('p', 'said is-desk', line);
};
/** Time to read a line; an empty answer is given its full silence. */
const reading = (line: string): number => (/:$/.test(line) ? 3400 : 1500 + line.length * 48);

/** The desk as it stood, then without its panes, one by one, down to the officer's own folder and its free slot. */
function black(desk: Desk): Promise<'again'> {
  return new Promise((resolve) => {
    const p = new Page(desk, 'black'), c = desk.host.campaign(), top = bar(p, ''), O = W.outcome;
    p.slow = true;
    desk.host.space.hide();
    const people = pane('bl-people', W.prepare.roster, null, h('ul', 'names', ...c.roster.map((r) => h('li', r.status === 'ready' ? '' : 'is-dead', h('span', '', r.name), h('span', '', r.status === 'ready' ? W.prepare.ready : r.status === 'dead' ? W.prepare.dead : W.prepare.standing)))));
    const map = pane('bl-plan', W.prepare.plan, null, plan(STATION_DECK, (r) => (STATION_DECK.rooms.find((d) => d.id === r)?.kind === 'office' ? '' : planState(c)(r))));
    const log = pane('bl-log', O.log, null, h('ul', 'names', ...c.log.map((l) => h('li', '', h('span', '', l.ship), h('span', '', l.end === 'docked' ? O.docked : l.end === 'burned' ? O.burned : O.lost)))));
    const store = pane('bl-store', W.prepare.store, null, h('div', 'k', ...c.store.map((k) => row(k, { still: true }))));
    const own = h('section', 'k k-folder bl-own', h('header', 'k-folder-head', h('span', 'k-folder-name', W.black.folder)), h('div', 'k-rows', empty(), row('eye'), row('light')));
    const words = h('div', 'bl-words'), foot = h('div', 'bl-foot hid');
    p.el.append(top.el, people, map, log, store, own, words, foot);
    p.tick = () => top.tick();
    p.el.addEventListener('pointerdown', () => p.hurry());
    const lines = endingLines('black', c), panes = [store, map, log, people, top.el];
    void (async () => {
      await p.run.wait(2400);
      for (const [i, l] of lines.entries()) {
        const e = said(l);
        words.replaceChildren(e);
        await p.run.wait(reading(l));
        e.classList.add('hid');
        const gone = panes[i];
        if (gone) { gone.classList.add('off'); desk.host.sound('close'); }
        await p.run.wait(900);
      }
      for (const g of panes) g.classList.add('off');
      words.replaceChildren();
      own.classList.add('is-last');
      await p.run.wait(5200);
      const go = button(W.black.again, 'Enter', () => { desk.host.sound('confirm'); p.close(1500); resolve('again'); }, 'is-quiet');
      foot.append(go);
      foot.classList.remove('hid');
      await p.run.wait(1600);
      p.primary = go;
      p.run.hurry();
    })();
  });
}

/** Every line stays until the last two are the only ones left. */
function home(desk: Desk): Promise<'again'> {
  return new Promise((resolve) => {
    const p = new Page(desk, 'home'), lines = endingLines('home', desk.host.campaign()), all = lines.map(said);
    p.slow = true;
    void desk.host.space.shot('station', { ship: 'threshold' }).catch(() => undefined);
    const go = button(W.black.again, 'Enter', () => { desk.host.sound('confirm'); p.close(1500); resolve('again'); }, 'is-quiet hid');
    for (const e of all) e.classList.add('hid');
    p.el.append(h('div', 'hm', ...all, go));
    p.el.addEventListener('pointerdown', () => p.hurry());
    void (async () => {
      await p.run.wait(3000);
      for (const [i, e] of all.entries()) { e.classList.remove('hid'); await p.run.wait(reading(lines[i]!) + 300); }
      await p.run.wait(1600);
      for (const e of all.slice(0, -1)) e.classList.add('hid');
      await p.run.wait(4200);
      go.classList.remove('hid');
      await p.run.wait(1600);
      p.primary = go;
      p.run.hurry();
    })();
  });
}
