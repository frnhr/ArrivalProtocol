import { button, h, Page, reveal, type Desk } from './dom';
import { W } from './words';

export function lost(desk: Desk): Promise<'again'> {
  return new Promise((resolve) => {
    const p = new Page(desk, 'lost'), c = desk.host.campaign();
    desk.host.space.hide();
    const go = button(W.lost.again, 'Enter', () => { desk.host.sound('confirm'); p.close(700); resolve('again'); }, 'is-main');
    p.primary = go;
    const names = h('ul', 'names', ...c.roster.map((r) => h('li', r.status === 'standing' ? 'is-harm' : '', h('span', '', r.name), h('span', '', r.status === 'standing' ? W.prepare.standing : W.prepare.dead), h('span', 'dim', r.since ?? ''))));
    p.el.append(h('div', 'mid', h('h1', '', W.prepare.roster), names, ...W.lost.lines.map((l) => h('p', '', l)), go));
    void reveal(p.run, [p.el.querySelector('h1')!, ...names.children, ...p.el.querySelectorAll('.mid > p'), go], 480).then(() => p.run.hurry());
    p.el.addEventListener('pointerdown', () => p.run.hurry());
  });
}
