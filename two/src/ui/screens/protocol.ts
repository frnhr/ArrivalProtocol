import type { UpgradeId } from '../../app/types';
import { button, h, Page, reveal, type, type Desk } from './dom';
import { row } from './files';
import { bar } from './frame';
import { upgradeText, W } from './words';

export function protocol(desk: Desk, lines: string[], choice: UpgradeId[]): Promise<UpgradeId | null> {
  return new Promise((resolve) => {
    const P = W.protocol, p = new Page(desk, 'protocol'), top = bar(p, P.reading);
    desk.host.space.hide();
    const paper = h('div', 'pt-text'), feet = h('div', 'pt-foot hid');
    const end = (v: UpgradeId | null): void => { desk.host.sound('confirm'); p.close(400); resolve(v); };
    const cage = h('aside', 'pt-side', h('section', 'k k-folder', h('header', 'k-folder-head', h('span', 'k-folder-name', P.cage)), h('div', 'k-rows', row('guest', { still: true, top: true }))),
      h('p', 'dim', P.line(lines.length)));
    const cards = choice.map((id, i) => {
      const [name, text] = upgradeText(id), b = h('button', 'pt-card', h('kbd', '', String(i + 1)), h('b', '', name), h('span', '', text));
      b.type = 'button';
      b.addEventListener('click', () => { for (const c of cards) c.disabled = true; b.classList.add('is-set'); setTimeout(() => end(id), desk.settings().calm ? 0 : 450); });
      return b;
    });
    if (cards.length) feet.append(h('p', 'pt-q', P.choice), h('div', 'pt-cards', ...cards));
    else { const b = button(P.close, 'Enter', () => end(null), 'is-main'); feet.append(b); p.primary = b; }
    p.el.append(top.el, h('div', 'pt', cage, h('main', 'pt-main', paper, feet)));
    p.key = (e) => { const c = p.run.done ? cards[Number(e.key) - 1] : undefined; c?.click(); return !!c; };
    p.tick = () => top.tick();
    p.el.addEventListener('pointerdown', () => p.run.hurry());
    void (async () => {
      await reveal(p.run, [cage], 200);
      await p.run.wait(500);
      // What was read before comes back at once; the new line arrives letter by letter.
      for (const [i, l] of lines.entries()) {
        const e = h('span', ''), last = i === lines.length - 1;
        paper.append(h('p', last ? 'is-new' : '', h('i', '', String(i + 1)), e));
        paper.scrollTop = 1e6;
        if (last) { await p.run.wait(900); await type(p.run, e, l, 34, () => desk.host.sound('key')); } else { e.textContent = l; await p.run.wait(180); }
      }
      await p.run.wait(600);
      feet.classList.remove('hid');
      p.run.hurry();
    })();
  });
}
